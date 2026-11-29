// ソルバー B: src/logic.ts・src/solver.ts を見ずに、logic.ts の先頭に書いたルールの文章だけから 作り直したもの。
//   ・向きは 3×3 の回転行列（x=右・y=下・z=手前。上の面 = 法線が +z）。ころがる = 行列を かける。表・タプルは使わない。
//   ・状態は 文字列（さいころごとの 座標と行列 + あなの集まり）。層ごとの幅優先で、距離だけ数える。
//   ・面データは rows の文字を そのまま読む（compile を使わない）。
import type { LevelDef } from '../src/logic.ts';

type Mat = number[][];
export const mul = (a: Mat, b: Mat): Mat => a.map((_, i) => [0, 1, 2].map((j) => a[i]![0]! * b[0]![j]! + a[i]![1]! * b[1]![j]! + a[i]![2]! * b[2]![j]!));
const T = (a: Mat): Mat => [0, 1, 2].map((i) => [0, 1, 2].map((j) => a[j]![i]!));
const RX: Mat = [[1, 0, 0], [0, 0, -1], [0, 1, 0]]; // 北（上）へ
const RY: Mat = [[0, 0, 1], [0, 1, 0], [-1, 0, 0]]; // 東（右）へ
export const ROT: Mat[] = [RX, RY, T(RX), T(RY)]; // 方向 0=上 1=右 2=下 3=左
const NORMAL = [[0, 0, 1], [0, 0, -1], [0, -1, 0], [0, 1, 0], [1, 0, 0], [-1, 0, 0]]; // 面 0..5 の法線（上・下・北・南・東・西）
const apply = (m: Mat, v: number[]): number[] => [0, 1, 2].map((i) => m[i]![0]! * v[0]! + m[i]![1]! * v[1]! + m[i]![2]! * v[2]!);

/** 向きの文字列（'012345' = 位置 0..5 に どの面が あるか）から 回転行列 */
export function matOfTuple(s: string): Mat {
  const f = s.split('').map(Number); // f[slot] = 面
  const R: Mat = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const face of [0, 2, 4]) {
    const slot = f.indexOf(face);
    const m = NORMAL[slot]!;
    const n = NORMAL[face]!;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) R[i]![j] = R[i]![j]! + m[i]! * n[j]!;
  }
  return R;
}
const faceAt = (R: Mat, z: number): number => [0, 1, 2, 3, 4, 5].find((f) => apply(R, NORMAL[f]!)[2] === z)!;
const topOf = (R: Mat): number => faceAt(R, 1);
const bottomOf = (R: Mat): number => faceAt(R, -1);

export interface BState {
  c: { x: number; y: number; R: Mat }[];
  holes: string[]; // 'x,y' の並び（整列済み）
}

export class Game {
  private grid: string[][];
  lv: LevelDef;
  constructor(lv: LevelDef) {
    this.lv = lv;
    this.grid = lv.rows.map((r) => r.split(''));
  }
  start(): BState {
    return {
      c: this.lv.cubes.slice(0, this.lv.twin ? 2 : 1).map((q) => ({ x: q.p % this.lv.w, y: Math.floor(q.p / this.lv.w), R: matOfTuple(q.o) })),
      holes: [],
    };
  }
  key(s: BState): string {
    return s.c.map((q) => `${q.x},${q.y},${q.R.flat().join('')}`).join('|') + '#' + s.holes.join(';');
  }
  win(s: BState): boolean {
    return s.c.every((q, i) => {
      const g = this.lv.goals[i]!;
      return q.x === g.p % this.lv.w && q.y === Math.floor(g.p / this.lv.w) && topOf(q.R) === g.top;
    });
  }
  /** さいころ i を d へ。出来なければ null */
  private one(s: BState, i: number, d: number): BState | null {
    const dx = [0, 1, 0, -1][d]!;
    const dy = [-1, 0, 1, 0][d]!;
    let q = { ...s.c[i]!, R: s.c[i]!.R };
    const holes = s.holes.slice();
    let moved = false;
    for (;;) {
      const here = this.grid[q.y]![q.x]!;
      if ('^>v<'.includes(here) && '^>v<'.indexOf(here) !== d) break;
      const nx = q.x + dx;
      const ny = q.y + dy;
      if (ny < 0 || ny >= this.lv.h || nx < 0 || nx >= this.lv.w) break;
      const t = this.grid[ny]![nx]!;
      if (t === '#') break;
      if (s.c.some((o, j) => j !== i && o.x === nx && o.y === ny)) break;
      if (holes.includes(`${nx},${ny}`)) break;
      const R2 = mul(ROT[d]!, q.R);
      if (t >= '0' && t <= '5' && bottomOf(R2) !== Number(t)) break;
      if (here === 'x') holes.push(`${q.x},${q.y}`);
      q = { x: nx, y: ny, R: R2 };
      moved = true;
      if (t !== '~') break;
    }
    if (!moved) return null;
    const c = s.c.map((o, j) => (j === i ? q : o));
    return { c, holes: holes.sort() };
  }
  /** 1 回の操作 */
  step(s: BState, d: number): BState | null {
    let cur = s;
    let moved = false;
    for (let i = 0; i < s.c.length; i++) {
      const di = i === 1 && this.lv.twin === 2 ? [0, 3, 2, 1][d]! : d;
      const r = this.one(cur, i, di);
      if (r) {
        cur = r;
        moved = true;
      }
    }
    return moved ? cur : null;
  }
  /** 状態 s からの最少手数（-1 = 解けない）と、行ける状態の数（maxN を超えたら 打ち切って -2 ではなく数を返さない） */
  dist(s: BState, maxDepth = 60): number {
    if (this.win(s)) return 0;
    let layer = [s];
    const seen = new Set<string>([this.key(s)]);
    for (let depth = 1; depth <= maxDepth && layer.length; depth++) {
      const next: BState[] = [];
      for (const a of layer)
        for (let d = 0; d < 4; d++) {
          const b = this.step(a, d);
          if (!b) continue;
          const k = this.key(b);
          if (seen.has(k)) continue;
          seen.add(k);
          if (this.win(b)) return depth;
          next.push(b);
        }
      layer = next;
    }
    return -1;
  }
  /** 始まりから行ける状態の数（上限つき。超えたら -1） */
  reach(cap: number): number {
    const s0 = this.start();
    let layer = [s0];
    const seen = new Set<string>([this.key(s0)]);
    while (layer.length) {
      const next: BState[] = [];
      for (const a of layer)
        for (let d = 0; d < 4; d++) {
          const b = this.step(a, d);
          if (!b) continue;
          const k = this.key(b);
          if (seen.has(k)) continue;
          seen.add(k);
          if (seen.size > cap) return -1;
          next.push(b);
        }
      layer = next;
    }
    return seen.size;
  }
}

export const parB = (lv: LevelDef): number => {
  const g = new Game(lv);
  return g.dist(g.start());
};
