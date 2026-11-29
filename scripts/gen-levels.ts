// 面の生成。  node --experimental-strip-types scripts/gen-levels.ts <1..8>   ワールド 1 つを作る（levels-W<n>.tmp.json）
//             node --experimental-strip-types scripts/gen-levels.ts merge   8 つを src/levels.json にまとめる
//
// 面は「シード = hash(面番号, 試行)」から決まる乱数で 盤を作り（いわ・色ゆか・やじるし・こおり・ひびわれ・さいころ・ゴール）、
// ソルバー A の最少手数 par が 窓に入り、手筋（motifs）を満たす候補だけを残す。
// 窓は 面ごとに 上がっていく。難度は「盤の広さ・par・行ける状態の数」が ワールド内で 下がらないように、
// 前の面以上の候補を 8 つ集め、状態数が ほぼ最小（+10% 以内）のうち par が大きいものを選ぶ（先に 状態数の上限を使い切らない）。
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { N_ORI, ORIS, compile, worldIndexOf, startKey, type LevelDef } from '../src/logic.ts';
import { buildGraph, hash2, mulberry32, parOf } from '../src/solver.ts';

const here = dirname(fileURLToPath(import.meta.url));

interface Spec {
  w: number;
  h: number;
  walls: number;
  paint?: number;
  arrows?: number;
  ice?: number;
  crack?: number;
  twin?: 0 | 1 | 2;
  lo: number;
  hi: number;
}
const S = (w: number, h: number, walls: number, lo: number, hi: number, o: Partial<Spec> = {}): Spec => ({ w, h, walls, lo, hi, ...o });
export const PLAN: Spec[][] = [
  // W1 ころがす
  [S(3, 3, 1, 2, 3), S(3, 4, 2, 3, 4), S(4, 4, 3, 4, 5), S(4, 4, 2, 5, 6), S(4, 5, 4, 6, 7)],
  // W2 いろゆか
  [S(3, 4, 1, 3, 4, { paint: 2 }), S(4, 4, 2, 4, 6, { paint: 3 }), S(4, 4, 2, 5, 7, { paint: 4 }), S(4, 5, 3, 6, 8, { paint: 5 }), S(5, 5, 3, 7, 9, { paint: 6 })],
  // W3 こおり
  [S(4, 4, 1, 4, 5, { ice: 2 }), S(4, 4, 2, 5, 7, { ice: 3 }), S(4, 5, 2, 6, 8, { ice: 4 }), S(5, 5, 3, 7, 9, { ice: 6 }), S(5, 5, 3, 8, 11, { ice: 7 })],
  // W4 やじるし
  [S(4, 4, 1, 4, 5, { arrows: 2 }), S(4, 5, 1, 5, 6, { arrows: 3 }), S(4, 5, 2, 6, 8, { arrows: 4 }), S(5, 5, 2, 7, 9, { arrows: 5 }), S(5, 5, 3, 8, 10, { arrows: 6 })],
  // W5 ふたご
  [S(3, 4, 1, 4, 6, { twin: 1 }), S(4, 4, 2, 5, 7, { twin: 1 }), S(4, 4, 3, 6, 8, { twin: 1 }), S(4, 5, 3, 8, 10, { twin: 1 }), S(5, 5, 4, 9, 12, { twin: 1 })],
  // W6 かがみ
  [S(3, 4, 1, 5, 7, { twin: 2 }), S(4, 4, 2, 6, 8, { twin: 2 }), S(4, 4, 3, 7, 9, { twin: 2 }), S(4, 5, 3, 9, 11, { twin: 2 }), S(5, 5, 4, 10, 13, { twin: 2 })],
  // W7 われるゆか
  [S(4, 4, 4, 11, 13, { crack: 5 }), S(4, 5, 5, 11, 13, { crack: 5 }), S(5, 5, 6, 11, 13, { crack: 5 }), S(5, 5, 6, 12, 14, { crack: 5 }), S(5, 5, 6, 12, 15, { crack: 6 })],
  // W8 ミックス
  [
    S(5, 5, 2, 9, 12, { paint: 2, arrows: 2, ice: 2, crack: 1 }),
    S(5, 5, 3, 10, 13, { paint: 2, arrows: 2, ice: 3, crack: 2 }),
    S(5, 6, 3, 11, 14, { paint: 3, arrows: 3, ice: 3, crack: 2 }),
    S(5, 6, 4, 12, 15, { paint: 3, arrows: 3, ice: 4, crack: 2 }),
    S(5, 6, 4, 12, 16, { paint: 2, arrows: 2, ice: 3, crack: 2, twin: 1 }),
  ],
];
/** 手筋のタグ（k = 0..4 面目）。bite = しかけが あると最少手数が変わる。detourN = 最短の通り道より N 手 遠まわり */
export const TAGS: string[][] = [['bite'], ['bite', 'detour2'], ['bite', 'detour2'], ['bite', 'detour4'], ['bite', 'detour4']];

const ARROWS = '^>v<';

/** しかけを 取り除いた面（bite の測定用）。W1 = いわ、W2・W3・W4・W7 = そのしかけ、W8 = いわ以外 ぜんぶ */
export function neutral(l: LevelDef): LevelDef {
  const wi = worldIndexOf(l.id);
  const f = (ch: string): string => {
    if (wi === 0) return ch === '#' ? '.' : ch;
    if (wi === 1) return ch >= '0' && ch <= '5' ? '.' : ch;
    if (wi === 2) return ch === '~' ? '.' : ch;
    if (wi === 3) return ARROWS.includes(ch) ? '.' : ch;
    if (wi === 6) return ch === 'x' ? '.' : ch;
    if (wi === 7) return ch === '#' ? ch : '.';
    return ch;
  };
  return { ...l, rows: l.rows.map((r) => r.split('').map(f).join('')) };
}

const manhattan = (l: LevelDef, i: number): number => {
  const a = l.cubes[i]!.p;
  const b = l.goals[i]!.p;
  return Math.abs((a % l.w) - (b % l.w)) + Math.abs(Math.floor(a / l.w) - Math.floor(b / l.w));
};

/** 手筋のタグを 測る（par は l.par を信用せず、ソルバー A で求め直す）。 */
export function measure(l: LevelDef): { par: number; tags: string[] } {
  const par = parOf(compile(l), 40);
  const tags: string[] = [];
  const wi = worldIndexOf(l.id);
  let bite = false;
  if (wi === 4 || wi === 5) {
    const solo = l.cubes.map((c, i) => parOf(compile({ ...l, cubes: [c], goals: [l.goals[i]!], twin: 0 }), 40));
    bite = solo.every((s) => s >= 0) && par > Math.max(...solo);
  } else {
    const r = parOf(compile(neutral(l)), par + 8);
    bite = r !== par;
  }
  if (bite) tags.push('bite');
  const dist = Math.max(...l.cubes.map((_, i) => manhattan(l, i)));
  if (par - dist >= 2) tags.push('detour2');
  if (par - dist >= 4) tags.push('detour4');
  return { par, tags };
}

export function layout(wi: number, k: number, attempt: number, sp: Spec): LevelDef {
  const rng = mulberry32(hash2((wi + 1) * 100 + k + 1, attempt));
  const n = sp.w * sp.h;
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [idx[i], idx[j]] = [idx[j]!, idx[i]!];
  }
  const nCube = sp.twin ? 2 : 1;
  let at = 0;
  const take = (): number => idx[at++]!;
  const cubes = Array.from({ length: nCube }, () => ({ p: take(), o: ORIS[Math.floor(rng() * N_ORI)]! }));
  const goals = Array.from({ length: nCube }, () => ({ p: take(), top: Math.floor(rng() * 6) }));
  const cell: string[] = new Array(n).fill('.');
  for (let i = 0; i < sp.walls; i++) cell[take()] = '#';
  for (let i = 0; i < (sp.paint ?? 0); i++) cell[take()] = String(Math.floor(rng() * 6));
  for (let i = 0; i < (sp.arrows ?? 0); i++) cell[take()] = ARROWS[Math.floor(rng() * 4)]!;
  for (let i = 0; i < (sp.ice ?? 0); i++) cell[take()] = '~';
  for (let i = 0; i < (sp.crack ?? 0); i++) cell[take()] = 'x';
  const rows = Array.from({ length: sp.h }, (_, y) => cell.slice(y * sp.w, (y + 1) * sp.w).join(''));
  return { id: `${wi + 1}-${k + 1}`, w: sp.w, h: sp.h, rows, cubes, goals, twin: sp.twin ?? 0, par: 0, m: [] };
}

export function generateWorld(wi: number, log: (s: string) => void = () => {}): LevelDef[] {
  /** k 面目の候補（前の面 prev 以上）を 状態数がほぼ最小のもの・par が大きいもの の順に並べる */
  const collect = (k: number, prevPar: number, prevArea: number, prevStates: number): { l: LevelDef; states: number }[] => {
    const sp = PLAN[wi]![k]!;
    const need = wi === 0 && k === 0 ? [] : TAGS[k]!;
    const cands: { l: LevelDef; states: number }[] = [];
    const area = sp.w * sp.h;
    if (area < prevArea) throw new Error(`W${wi + 1}-${k + 1}: 盤が前の面より小さい`);
    for (let attempt = 0; attempt < 30000 && cands.length < 8; attempt++) {
      const l = layout(wi, k, attempt, sp);
      const C = compile(l);
      const par = parOf(C, sp.hi);
      if (par < Math.max(sp.lo, prevPar)) continue;
      l.par = par;
      const m = measure(l);
      if (m.par !== par || !need.every((t) => m.tags.includes(t))) continue;
      l.m = need.slice();
      const states = buildGraph(C).n;
      if (states < prevStates) continue;
      cands.push({ l, states });
    }
    const minStates = Math.min(...cands.map((c) => c.states));
    const near = (c: { states: number }): number => Number(c.states <= minStates * 1.1);
    return cands.sort((a, b) => near(b) - near(a) || b.l.par - a.l.par || a.states - b.states);
  };
  const memo = new Map<string, { l: LevelDef; states: number }[]>();
  const solve = (k: number, prevPar: number, prevArea: number, prevStates: number): LevelDef[] | null => {
    if (k === 5) return [];
    const key = `${k}:${prevPar}:${prevArea}:${prevStates}`;
    let cands = memo.get(key);
    if (!cands) {
      cands = collect(k, prevPar, prevArea, prevStates);
      memo.set(key, cands);
    }
    for (const c of cands) {
      const rest = solve(k + 1, c.l.par, c.l.w * c.l.h, c.states);
      if (rest) {
        log(`W${wi + 1}-${k + 1} par ${c.l.par} 盤 ${c.l.w}×${c.l.h} 状態 ${c.states}`);
        return [c.l, ...rest];
      }
    }
    return null;
  };
  const res = solve(0, 0, 0, 0);
  if (!res) throw new Error(`W${wi + 1}: 5 面そろわない`);
  return res;
}

const NAMES = ['ころがす', 'いろゆか', 'こおり', 'やじるし', 'ふたご', 'かがみ', 'われるゆか', 'ミックス'];
const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const arg = process.argv[2];
  if (arg === 'merge') {
    const worlds = NAMES.map((name, i) => {
      const f = join(here, `levels-W${i + 1}.tmp.json`);
      if (!existsSync(f)) throw new Error(`${f} が無い`);
      return { name, levels: JSON.parse(readFileSync(f, 'utf8')) as LevelDef[] };
    });
    writeFileSync(join(here, '..', 'src', 'levels.json'), JSON.stringify(worlds));
    console.log('src/levels.json を書きました');
  } else {
    const wi = Number(arg) - 1;
    const levels = generateWorld(wi, (s) => console.log(s));
    writeFileSync(join(here, `levels-W${wi + 1}.tmp.json`), JSON.stringify(levels));
    void startKey;
  }
}
