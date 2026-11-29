// 全面の再検証（npm test）:
//   ・形: 8 ワールド × 5 面 = 40 面。文字・さいころ・ゴールの位置、ワールドのしかけが盤にあり、1 面目で 見せている。
//   ・ルール: 向きの表（A）と 回転行列（B）が 24 向き × 4 方向で一致。しかけごとの手書きの場面（A・B とも 同じ答え）。
//             ランダムな小さい盤での 1000 手の 差分テスト（A と B の 位置・上の面・クリア判定が 毎手 一致）。
//   ・par: ソルバー A（数の状態の幅優先）と B（回転行列・文字列の状態・層ごとの幅優先）が、全面で par と一致。
//          最短の手順を B で 1 手ずつ打つと、par 手目で はじめてクリア。行ける状態の数も（B が数えられる範囲で）一致。
//   ・手筋: bite（しかけを外すと par が変わる）・detour（最短の通り道より遠まわり）を 測り直し、計画のタグを満たす。
//   ・ヒント: 最初から従うと par 手。それた 1〜3 手のあとでも、ヒントの 1 手ごとに A の最少手数がちょうど 1 減り、
//             B で打った結果が クリアで、手数は B の最少手数と同じ。
//   ・難度: ワールド内で 盤の広さ・par・行ける状態の数が 下がらない。
//   ・再現: 生成器を もう一度 走らせると 同じ levels.json になる。
//   ・でたらめ操作（毎回 4 方向から 1 つ・動けなければ 1 回むだ）が 2×par+4 回までに クリアする確率（厳密）。ワールド平均が W1 → W8 で 単調に下がる。
import data from '../src/levels.json' with { type: 'json' };
import {
  BOT, N_ORI, ORIS, ROLL, TOP, compile, decode, isWinKey, mirrorDir, oriIdx, startKey, starsOf, stepKey, worldIndexOf, type LevelDef,
} from '../src/logic.ts';
import { buildGraph, hash2, hintDir, mulberry32, parOf, randomSuccess, solvePath } from '../src/solver.ts';
import { Game, ROT, matOfTuple, mul, parB } from './solver-b.ts';
import { PLAN, TAGS, generateWorld, layout, measure } from './gen-levels.ts';

let fails = 0;
const ok = (cond: boolean, msg: string): void => {
  if (!cond) {
    fails++;
    if (fails <= 40) console.error(`× ${msg}`);
  }
};
const t0 = Date.now();
const worlds = data as { name: string; levels: LevelDef[] }[];
const all = worlds.flatMap((w, wi) => w.levels.map((l, k) => ({ ...l, wi, k })));

// ---- 形 ----
ok(worlds.length === 8, `ワールドが 8 つでない: ${worlds.length}`);
ok(all.length === 40, `面が 40 でない: ${all.length}`);
worlds.forEach((w, wi) => ok(w.levels.length === 5, `W${wi + 1} の面数 ${w.levels.length}`));
ok(new Set(all.map((l) => l.id)).size === all.length, 'ID が重複している');
ok(new Set(all.map((l) => JSON.stringify([l.rows, l.cubes, l.goals]))).size === all.length, '盤が重複している');
const FEATURE: ((ch: string) => boolean)[] = [
  (c) => c === '#',
  (c) => c >= '0' && c <= '5',
  (c) => c === '~',
  (c) => '^>v<'.includes(c),
  () => true,
  () => true,
  (c) => c === 'x',
  () => true,
];
for (const l of all) {
  const wi = l.wi;
  ok(l.id === `${wi + 1}-${l.k + 1}`, `${l.id}: ID`);
  ok(l.rows.length === l.h && l.rows.every((r) => r.length === l.w && /^[.#0-5^>v<~x]+$/.test(r)), `${l.id}: 盤の形・文字`);
  ok(l.w >= 3 && l.w <= 6 && l.h >= 3 && l.h <= 6, `${l.id}: 盤の大きさ`);
  const nCube = l.twin ? 2 : 1;
  ok(l.cubes.length === nCube && l.goals.length === nCube, `${l.id}: さいころ・ゴールの数`);
  ok(l.twin === (wi === 4 ? 1 : wi === 5 ? 2 : wi === 7 && l.k === 4 ? 1 : 0), `${l.id}: ふたごの種類`);
  const cell = (p: number): string => l.rows[Math.floor(p / l.w)]![p % l.w]!;
  const used = new Set<number>();
  for (const c of l.cubes) {
    ok(c.p >= 0 && c.p < l.w * l.h && cell(c.p) === '.' && !used.has(c.p) && oriIdx(c.o) >= 0, `${l.id}: さいころの置き場`);
    used.add(c.p);
  }
  for (const g of l.goals) {
    ok(g.p >= 0 && g.p < l.w * l.h && cell(g.p) === '.' && !used.has(g.p) && g.top >= 0 && g.top < 6, `${l.id}: ゴールの置き場`);
    used.add(g.p);
  }
  // 1 面目の しかけ（そのワールドの新要素）が盤に ある。2 面目以降は 増えるか同じ
  const count = l.rows.join('').split('').filter(FEATURE[wi]!).length;
  ok(count >= (wi === 0 ? 1 : 2) || wi === 4 || wi === 5 || wi === 7, `${l.id}: しかけが少ない ${count}`);
  ok(starsOf(l.par, l.par) === 3 && starsOf(l.par + 2, l.par) === 2 && starsOf(l.par + 3, l.par) === 1, `${l.id}: ★の境目`);
}

// ---- 向きの表: 24 向き × 4 方向。A の表と B の回転行列 ----
ok(N_ORI === 24 && new Set(ORIS).size === 24, '向きが 24 通りでない');
for (let o = 0; o < N_ORI; o++)
  for (let d = 0; d < 4; d++) {
    const R = mul(ROT[d]!, matOfTuple(ORIS[o]!));
    const R2 = matOfTuple(ORIS[ROLL[o * 4 + d]!]!);
    ok(JSON.stringify(R) === JSON.stringify(R2), `向き ${ORIS[o]} を ${d} へ: 表と行列が違う`);
    // 4 回 ころがすと もとの向き、反対へ ころがすと もどる
    let q = o;
    for (let i = 0; i < 4; i++) q = ROLL[q * 4 + d]!;
    ok(q === o && ROLL[ROLL[o * 4 + d]! * 4 + (d + 2) % 4] === o, `向き ${o} の 4 回・もどし`);
    ok(TOP[o] !== BOT[o], `上と下が同じ面`);
  }

// ---- しかけごとの手書きの場面（期待値は ルールの文章から 手で決めた）----
{
  const mk = (rows: string[], cubes: { p: number; o?: string }[], goals: { p: number; top: number }[], twin: 0 | 1 | 2 = 0): LevelDef => ({
    id: '1-1', w: rows[0]!.length, h: rows.length, rows,
    cubes: cubes.map((c) => ({ p: c.p, o: c.o ?? '012345' })), goals, twin, par: 0, m: [],
  });
  /** A と B で 方向の並びを 打って、(位置, 上の面) の並びを 返す。動けなかったら 'X' */
  const play = (l: LevelDef, dirs: number[]): { a: string; b: string } => {
    const C = compile(l);
    let k = startKey(C);
    const G = new Game(l);
    let s = G.start();
    const oa: string[] = [];
    const ob: string[] = [];
    for (const d of dirs) {
      const t = stepKey(C, k, d);
      const u = G.step(s, d);
      if (t >= 0) k = t;
      if (u) s = u;
      const dec = decode(C, k);
      oa.push(t < 0 ? 'X' : dec.p.map((p, i) => `${p}:${TOP[dec.o[i]!]}`).join('/'));
      ob.push(!u ? 'X' : u.c.map((c) => `${c.y * l.w + c.x}`).join('/'));
    }
    return { a: oa.join(' '), b: ob.join(' ') };
  };
  const place = (name: string, l: LevelDef, dirs: number[], want: string): void => {
    const { a, b } = play(l, dirs);
    ok(a === want, `場面 ${name}: A が ${a}（期待 ${want}）`);
    // B は 位置だけ 比べる（上の面は 向きの表の照合と 差分テストで 見る）
    const pos = (q: string): string => q.split(' ').map((z) => z.split('/').map((y) => y.split(':')[0]).join('/')).join(' ');
    ok(pos(a) === b, `場面 ${name}: A ${pos(a)} と B ${b} の位置が違う`);
  };
  // 上の面: 初期 [上0 下1 北2 南3 東4 西5]。右へ → 上 5。もう一度右へ → 上 1。左へ もどると 上 5。
  place('ころがる', mk(['...'], [{ p: 0 }], [{ p: 2, top: 1 }]), [1, 1, 1, 3], '1:5 2:1 X 1:5');
  // 色ゆか: 下の面が 柄と同じ ときだけ入れる。右へ ころがすと 下は 4（東の面）
  place('色ゆか 入れる', mk(['.4.'], [{ p: 0 }], [{ p: 2, top: 0 }]), [1], '1:5');
  place('色ゆか 入れない', mk(['.3.'], [{ p: 0 }], [{ p: 2, top: 0 }]), [1], 'X');
  // やじるし: > のマスからは 右にしか 出られない
  place('やじるし', mk(['.>..', '....'], [{ p: 0 }], [{ p: 3, top: 0 }]), [1, 2, 3, 1], '1:5 X X 2:1');
  // こおり: 入ると そのまま すべって、いわの手前で 止まる（2 回ころがった向き）
  place('こおり', mk(['.~~#.', '.....'], [{ p: 0 }], [{ p: 4, top: 0 }]), [1], '2:1');
  // ひびわれ: 出ると あなになって もう入れない
  place('ひびわれ', mk(['.x.'], [{ p: 0 }], [{ p: 2, top: 0 }]), [1, 1, 3, 3, 1], '1:5 2:1 X X X');
  // ふたご: 同じ向き。ふたつとも 右はしで 動けなくなったら 無効
  place('ふたご', mk(['...', '...'], [{ p: 0 }, { p: 3 }], [{ p: 2, top: 1 }, { p: 5, top: 1 }], 1), [1, 1, 1], '1:5/4:5 2:1/5:1 X');
  // かがみ: 2 つめは 右と左が 逆
  place('かがみ', mk(['...', '...'], [{ p: 0 }, { p: 5 }], [{ p: 2, top: 1 }, { p: 3, top: 1 }], 2), [1, 1, 1], '1:5/4:4 2:1/3:1 X');
}

// ---- ランダムな盤での 差分テスト（A と B）----
{
  let steps = 0;
  const rnd = mulberry32(12345);
  for (let t = 0; t < 120; t++) {
    const wi = t % 8;
    const sp = { ...PLAN[wi]![4]! };
    if (t % 3 === 0) sp.twin = ([0, 1, 2] as const)[Math.floor(rnd() * 3)]!;
    if (wi < 7 && t % 5 === 0) {
      sp.ice = 2;
      sp.crack = 2;
      sp.arrows = 2;
      sp.paint = 2;
    }
    const l = layout(wi, 4, 1000 + t, sp);
    const C = compile(l);
    const G = new Game(l);
    let k = startKey(C);
    let s = G.start();
    for (let m = 0; m < 1000 / 120 * 12; m++) {
      const d = Math.floor(rnd() * 4);
      const kk = stepKey(C, k, d);
      const ss = G.step(s, d);
      ok((kk < 0) === (ss === null), `差分 ${t}: 動けるかどうかが違う`);
      if (kk >= 0 && ss) {
        k = kk;
        s = ss;
        const dec = decode(C, k);
        const same = s.c.every((c, i) => c.y * l.w + c.x === dec.p[i]);
        ok(same, `差分 ${t}: 位置が違う`);
        ok(isWinKey(C, k) === G.win(s), `差分 ${t}: クリア判定が違う`);
      }
      steps++;
    }
  }
  ok(steps > 1000, '差分テストの手数');
  console.log(`差分テスト: ${steps} 手（A と B が 一致）`);
}

// ---- 面ごとの検証 ----
interface Row {
  id: string;
  par: number;
  area: number;
  states: number;
  rnd: number;
  hintMs: number;
}
const rows: Row[] = [];
let hintSteps = 0;
let devRuns = 0;
let deadRuns = 0;
let bChecked = 0;
for (const l of all) {
  const wi = l.wi;
  const C = compile(l);
  const start = startKey(C);
  ok(!isWinKey(C, start), `${l.id}: はじめからクリアしている`);

  // par: A と B
  const pa = parOf(C);
  ok(pa === l.par, `${l.id}: A の最少 ${pa} ≠ par ${l.par}`);
  const pb = parB(l);
  ok(pb === l.par, `${l.id}: B の最少 ${pb} ≠ par ${l.par}`);
  ok(l.par === parOf(C, l.par) && parOf(C, l.par - 1) === -1, `${l.id}: par 未満では解けない`);
  const sp = PLAN[wi]![l.k]!;
  ok(l.par >= sp.lo && l.par <= sp.hi, `${l.id}: par が計画の窓の外`);
  ok(l.w === sp.w && l.h === sp.h, `${l.id}: 盤が計画と違う`);

  // 状態の数（B が数えられる範囲）
  const g = buildGraph(C);
  if (g.n <= 100000) {
    const nb = new Game(l).reach(200000);
    ok(nb === g.n, `${l.id}: 行ける状態 A ${g.n} ≠ B ${nb}`);
    bChecked++;
  }

  // 手筋
  const m = measure(l);
  ok(m.par === l.par, `${l.id}: measure の par`);
  const need = wi === 0 && l.k === 0 ? [] : TAGS[l.k]!;
  ok(JSON.stringify(l.m) === JSON.stringify(need), `${l.id}: 手筋のタグ ${l.m} ≠ ${need}`);
  ok(need.every((t) => m.tags.includes(t)), `${l.id}: 手筋 ${need} を満たさない（測定 ${m.tags}）`);

  // 最短の手順を B で打つ（par 手目で はじめてクリア）
  const path = solvePath(C, start)!;
  {
    const G = new Game(l);
    let s = G.start();
    let first = -1;
    path.forEach((d, i) => {
      const u = G.step(s, d);
      ok(!!u, `${l.id}: B で ${i + 1} 手目が 動けない`);
      if (u) s = u;
      if (first < 0 && G.win(s)) first = i + 1;
    });
    ok(first === l.par, `${l.id}: B で打つと ${first} 手目にクリア（par ${l.par}）`);
  }

  // ヒント: 最初から従う → par 手。それた 1〜3 手のあとも 1 手ごとに 最少手数が 1 減る
  let hintMs = 0;
  const follow = (from: number, G: Game, bs: ReturnType<Game['start']>): { steps: number; good: boolean; bs: ReturnType<Game['start']> } => {
    let cur = from;
    let steps = 0;
    let good = true;
    let want = parOf(C) < 0 ? -1 : (solvePath(C, cur)?.length ?? -1);
    while (!isWinKey(C, cur) && steps < 60) {
      const ts = performance.now();
      const h = hintDir(C, cur);
      hintMs = Math.max(hintMs, performance.now() - ts);
      if (h < 0) return { steps, good: false, bs };
      const nk = stepKey(C, cur, h);
      const nb = G.step(bs, h);
      if (nk < 0 || !nb) return { steps, good: false, bs };
      cur = nk;
      bs = nb;
      steps++;
      const now = solvePath(C, cur)?.length ?? -1;
      if (now !== want - 1) good = false;
      want = now;
      hintSteps++;
    }
    return { steps, good: good && isWinKey(C, cur) && G.win(bs), bs };
  };
  {
    const G = new Game(l);
    const f0 = follow(start, G, G.start());
    ok(f0.good && f0.steps === l.par, `${l.id}: ヒントに従うと ${f0.steps} 手（par ${l.par}）good=${f0.good}`);
  }
  const rnd = mulberry32(hash2(wi * 100 + l.k, 7));
  for (let t = 0; t < 5; t++) {
    const G = new Game(l);
    let cur = start;
    let bs = G.start();
    const dev = 1 + (t % 3);
    for (let d = 0; d < dev; d++) {
      for (let tries = 0; tries < 8; tries++) {
        const dd = Math.floor(rnd() * 4);
        const nk = stepKey(C, cur, dd);
        const nb = G.step(bs, dd);
        if (nk >= 0 && nb) {
          cur = nk;
          bs = nb;
          break;
        }
      }
    }
    if (isWinKey(C, cur)) continue;
    const expB = G.dist(bs);
    if (expB < 0) {
      // もう解けない盤（やじるし・ひびわれ・こおりで 戻れない）。A も解けないと言い、ヒントは 何も出さない
      ok(hintDir(C, cur) < 0 && solvePath(C, cur) === null, `${l.id}: 解けない盤を A が 解ける`);
      deadRuns++;
      continue;
    }
    const f = follow(cur, G, bs);
    ok(f.good && f.steps === expB, `${l.id}: それたあとのヒント ${f.steps} 手（B の最少 ${expB}）good=${f.good}`);
    devRuns++;
  }

  // でたらめ
  const T = 2 * l.par + 4;
  const rndS = randomSuccess(g, T);
  rows.push({ id: l.id, par: l.par, area: l.w * l.h, states: g.n, rnd: rndS, hintMs });
}

// ---- 難度 ----
for (let wi = 0; wi < 8; wi++) {
  const rs = rows.filter((r) => r.id.startsWith(`${wi + 1}-`));
  for (let k = 1; k < 5; k++) {
    ok(rs[k]!.par >= rs[k - 1]!.par, `${rs[k]!.id}: par が下がる`);
    ok(rs[k]!.area >= rs[k - 1]!.area, `${rs[k]!.id}: 盤が小さくなる`);
    ok(rs[k]!.states >= rs[k - 1]!.states, `${rs[k]!.id}: 状態数が下がる`);
  }
}
const avg = (wi: number, f: (r: Row) => number): number => {
  const rs = rows.filter((r) => r.id.startsWith(`${wi + 1}-`));
  return rs.reduce((a, r) => a + f(r), 0) / rs.length;
};
const rndAvg = Array.from({ length: 8 }, (_, wi) => avg(wi, (r) => r.rnd));
for (let wi = 1; wi < 8; wi++) ok(rndAvg[wi]! < rndAvg[wi - 1]!, `でたらめ成功率が W${wi} → W${wi + 1} で下がらない: ${rndAvg[wi - 1]!.toFixed(4)} → ${rndAvg[wi]!.toFixed(4)}`);

// ---- 再現 ----
if (!process.argv.includes('--quick')) {
  for (let wi = 0; wi < 8; wi++) {
    const again = generateWorld(wi);
    ok(JSON.stringify(again) === JSON.stringify(worlds[wi]!.levels), `W${wi + 1}: 生成器を 走らせ直すと 違う面になる`);
  }
}

// ---- 表 ----
console.log('\n面    par  盤    状態数  でたらめ成功率  ヒント(ms)');
for (const r of rows) console.log(`${r.id.padEnd(5)} ${String(r.par).padStart(3)}  ${String(r.area).padStart(3)}  ${String(r.states).padStart(7)}  ${(r.rnd * 100).toFixed(2).padStart(8)}%  ${r.hintMs.toFixed(1).padStart(8)}`);
console.log('\nワールド  平均par  でたらめ成功率(平均)  最大状態数  最大ヒント(ms)');
for (let wi = 0; wi < 8; wi++) {
  const rs = rows.filter((r) => r.id.startsWith(`${wi + 1}-`));
  console.log(`W${wi + 1} ${worlds[wi]!.name.padEnd(6)} ${avg(wi, (r) => r.par).toFixed(1).padStart(5)}  ${(rndAvg[wi]! * 100).toFixed(3).padStart(10)}%  ${String(Math.max(...rs.map((r) => r.states))).padStart(10)}  ${Math.max(...rs.map((r) => r.hintMs)).toFixed(1).padStart(8)}`);
}
console.log(`\n面 ${all.length}・par ${Math.min(...rows.map((r) => r.par))}〜${Math.max(...rows.map((r) => r.par))}・ヒント ${hintSteps} 手・それた ${devRuns} 本・行き止まり ${deadRuns} 本・B で状態数も照合 ${bChecked} 面・${((Date.now() - t0) / 1000).toFixed(1)}s`);
void worldIndexOf;
void mirrorDir;
if (fails) {
  console.error(`\n失敗 ${fails} 件`);
  process.exit(1);
}
console.log('OK');
