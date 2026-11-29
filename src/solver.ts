// ソルバー A: 状態（数 1 つ）の幅優先探索。最少手数・ヒント（最短の次の 1 手）・全状態の表・でたらめ操作の成功率。
// 独立な実装 B（scripts/solver-b.ts: 回転行列と文字列の状態）と、audit で全面の par を突き合わせる。
import { type Compiled, isWinKey, startKey, stepKey } from './logic.ts';

export function mulberry32(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash2(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return h >>> 0;
}

/** 最短の手順（方向の並び）。無ければ null。maxDepth を超える深さは探さない。 */
export function solvePath(C: Compiled, from: number, maxDepth = 99): number[] | null {
  if (isWinKey(C, from)) return [];
  const parent = new Int32Array(C.space).fill(-1);
  const pdir = new Uint8Array(C.space);
  let cur = new Int32Array(1024);
  let nxt = new Int32Array(1024);
  let nc = 1;
  cur[0] = from;
  parent[from] = from;
  for (let depth = 1; depth <= maxDepth && nc > 0; depth++) {
    let nn = 0;
    for (let i = 0; i < nc; i++) {
      const k = cur[i]!;
      for (let d = 0; d < 4; d++) {
        const t = stepKey(C, k, d);
        if (t < 0 || parent[t]! >= 0) continue;
        parent[t] = k;
        pdir[t] = d;
        if (isWinKey(C, t)) {
          const path: number[] = [];
          for (let c = t; c !== from; c = parent[c]!) path.push(pdir[c]!);
          return path.reverse();
        }
        if (nn === nxt.length) {
          const g = new Int32Array(nn * 2);
          g.set(nxt);
          nxt = g;
        }
        nxt[nn++] = t;
      }
    }
    [cur, nxt] = [nxt, cur];
    nc = nn;
  }
  return null;
}

export const parOf = (C: Compiled, maxDepth = 99): number => solvePath(C, startKey(C), maxDepth)?.length ?? -1;

/** ヒント: いまの状態から ゴールへの最短の次の 1 手（-1 = もう解けない）。 */
export function hintDir(C: Compiled, key: number): number {
  const p = solvePath(C, key);
  return p && p.length ? p[0]! : -1;
}

export interface Graph {
  n: number;
  keys: Int32Array;
  nxt: Int32Array; // 4 * n。動けない = 自分自身
  win: Uint8Array;
}

/** 始まりから行ける全状態（あなの印つき）と、4 方向の行き先。 */
export function buildGraph(C: Compiled, from: number = startKey(C)): Graph {
  const id = new Int32Array(C.space).fill(-1);
  let keys = new Int32Array(4096);
  let n = 0;
  keys[n] = from;
  id[from] = n++;
  const trans: number[] = [];
  for (let h = 0; h < n; h++) {
    const k = keys[h]!;
    for (let d = 0; d < 4; d++) {
      const t = stepKey(C, k, d);
      if (t < 0) {
        trans.push(h);
        continue;
      }
      let j = id[t]!;
      if (j < 0) {
        j = n;
        id[t] = n++;
        if (n > keys.length) {
          const g = new Int32Array(keys.length * 2);
          g.set(keys);
          keys = g;
        }
        keys[j] = t;
      }
      trans.push(j);
    }
  }
  const win = new Uint8Array(n);
  for (let i = 0; i < n; i++) win[i] = isWinKey(C, keys[i]!) ? 1 : 0;
  return { n, keys: keys.subarray(0, n), nxt: Int32Array.from(trans), win };
}

/** でたらめ操作（毎回 4 方向から 1 つを一様に選ぶ。動けない方向は何も起きずに 1 回使う）で、T 回までに クリアに着く確率（厳密）。 */
export function randomSuccess(g: Graph, T: number): number {
  let cur = new Float64Array(g.n);
  let nxt = new Float64Array(g.n);
  cur[0] = 1;
  let done = g.win[0] ? 1 : 0;
  if (done) return 1;
  for (let t = 0; t < T; t++) {
    nxt.fill(0);
    for (let i = 0; i < g.n; i++) {
      const m = cur[i]!;
      if (m === 0) continue;
      const q = m / 4;
      for (let d = 0; d < 4; d++) {
        const j = g.nxt[i * 4 + d]!;
        if (g.win[j]) done += q;
        else nxt[j] = nxt[j]! + q;
      }
    }
    [cur, nxt] = [nxt, cur];
  }
  return done;
}
