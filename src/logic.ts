// ころころさいころ: ルールの本体（画面にも ソルバーにも 同じものを使う）。
//
// さいころは 6 つの面に 柄（ねこ・さかな・にくきゅう・ほし・ハート・すず）を持つ。盤の上を 上下左右に 1 マスずつ ころがす。
// 向き（24 通り）は「上・下・北・南・東・西 の 6 つの位置に どの面が来ているか」の並びで表す。
//
// ルール（ソルバー B は この文章だけから 別に実装してある）:
//  1. 方向 d は 0=上 1=右 2=下 3=左。1 回の操作で、さいころ 0 が d へ ころがる。ふたご（twin≠0）のときは
//     そのあと さいころ 1 が ころがる（twin=1: 同じ d、twin=2: かがみ = 右と左を入れ替えた d）。
//     1 つも動けなかった操作は無効（手数に数えない）。ふたごは 0 → 1 の順に動くので、1 は 0 の動いたあとの盤を見る。
//  2. 1 つのさいころが d へ ころがれない条件:
//       a. いまのマスが やじるし で、向きが d と違う（やじるしのマスからは その向きにしか出られない）
//       b. となりが 盤の外・いわ・あな（こわれたゆか）・もう 1 つのさいころ
//       c. となりが 色ゆか（柄つき）で、ころがったあとの「下の面」が その柄と違う
//  3. ころがれたら、出たマスが ひびわれ（x）なら あなになる。入ったマスが こおり（~）なら、同じ d へ さらに
//     ころがる（2 を満たす限り。ひびわれを出るのも同じ）。止まれなくなったら そこで止まる。
//  4. クリア = すべてのさいころが 自分のゴールに、決められた柄を 上にして乗っている。

export type Dir = 0 | 1 | 2 | 3;
export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];
export const DIR_NAME = ['うえ', 'みぎ', 'した', 'ひだり'];
export const mirrorDir = (d: number): number => (d === 1 ? 3 : d === 3 ? 1 : d);

/** 面の番号 0..5 = ねこ・さかな・にくきゅう・ほし・ハート・すず（上下・北南・東西 の組が 反対側） */
export const FACE_NAMES = ['ねこ', 'さかな', 'にくきゅう', 'ほし', 'ハート', 'すず'];

// ---- 向き ----
type Tuple = [number, number, number, number, number, number]; // [上, 下, 北, 南, 東, 西] にある面

const rollTuple = (t: Tuple, d: number): Tuple => {
  const [T, B, N, S, E, W] = t;
  if (d === 1) return [W, E, N, S, T, B]; // 右へ: 西の面が上に来る
  if (d === 3) return [E, W, N, S, B, T];
  if (d === 0) return [S, N, T, B, E, W]; // 上（北）へ: 南の面が上に来る
  return [N, S, B, T, E, W];
};

export const ORIS: string[] = [];
const ORI_IDX = new Map<string, number>();
{
  const q: Tuple[] = [[0, 1, 2, 3, 4, 5]];
  ORI_IDX.set('012345', 0);
  ORIS.push('012345');
  for (let h = 0; h < q.length; h++) {
    for (let d = 0; d < 4; d++) {
      const t = rollTuple(q[h]!, d);
      const s = t.join('');
      if (!ORI_IDX.has(s)) {
        ORI_IDX.set(s, ORIS.length);
        ORIS.push(s);
        q.push(t);
      }
    }
  }
}
export const N_ORI = ORIS.length; // 24
export const oriIdx = (s: string): number => ORI_IDX.get(s) ?? -1;
export const ROLL = new Uint8Array(N_ORI * 4);
export const TOP = new Uint8Array(N_ORI);
export const BOT = new Uint8Array(N_ORI);
for (let i = 0; i < N_ORI; i++) {
  const t = ORIS[i]!.split('').map(Number) as Tuple;
  TOP[i] = t[0];
  BOT[i] = t[1];
  for (let d = 0; d < 4; d++) ROLL[i * 4 + d] = ORI_IDX.get(rollTuple(t, d).join(''))!;
}

// ---- 面（データ）----
export interface LevelDef {
  id: string; // '3-2'
  w: number;
  h: number;
  /** 行ごとの文字。. ゆか  # いわ  0-5 色ゆか（その柄）  ^ > v < やじるし  ~ こおり  x ひびわれ */
  rows: string[];
  cubes: { p: number; o: string }[];
  goals: { p: number; top: number }[];
  twin: 0 | 1 | 2;
  par: number;
  /** 手筋のタグ（gen-levels が付け、audit が測り直す） */
  m: string[];
}

export const K_FLOOR = 0;
export const K_WALL = 1;
export const K_PAINT = 2;
export const K_ARROW = 3;
export const K_ICE = 4;
export const K_CRACK = 5;
const ARROW_CH = '^>v<';

export interface Compiled {
  w: number;
  h: number;
  n: number;
  kind: Uint8Array;
  arg: Int8Array;
  crackIdx: Int8Array;
  nCrack: number;
  nCube: number;
  startP: number[];
  startO: number[];
  goalP: number[];
  goalTop: number[];
  twin: number;
  K: number; // 2 つめのさいころの c の個数（単独のときは 1）
  BRN: number; // 2^nCrack
  space: number; // キーの個数
}

export function compile(l: LevelDef): Compiled {
  const n = l.w * l.h;
  const kind = new Uint8Array(n);
  const arg = new Int8Array(n);
  const crackIdx = new Int8Array(n).fill(-1);
  let nCrack = 0;
  for (let y = 0; y < l.h; y++)
    for (let x = 0; x < l.w; x++) {
      const ch = l.rows[y]![x]!;
      const p = y * l.w + x;
      if (ch === '#') kind[p] = K_WALL;
      else if (ch >= '0' && ch <= '5') {
        kind[p] = K_PAINT;
        arg[p] = Number(ch);
      } else if (ARROW_CH.includes(ch)) {
        kind[p] = K_ARROW;
        arg[p] = ARROW_CH.indexOf(ch);
      } else if (ch === '~') kind[p] = K_ICE;
      else if (ch === 'x') {
        kind[p] = K_CRACK;
        crackIdx[p] = nCrack++;
      }
    }
  const nCube = l.twin ? 2 : 1;
  const K = nCube === 2 ? n * N_ORI : 1;
  const BRN = 1 << nCrack;
  return {
    w: l.w,
    h: l.h,
    n,
    kind,
    arg,
    crackIdx,
    nCrack,
    nCube,
    startP: l.cubes.slice(0, nCube).map((c) => c.p),
    startO: l.cubes.slice(0, nCube).map((c) => oriIdx(c.o)),
    goalP: l.goals.slice(0, nCube).map((g) => g.p),
    goalTop: l.goals.slice(0, nCube).map((g) => g.top),
    twin: l.twin,
    K,
    BRN,
    space: n * N_ORI * K * BRN,
  };
}

// ---- 状態（数 1 つ）----
// key = ((c0 * K) + c1) * BRN + broken    c = 位置 * 24 + 向き    broken = ひびわれが あなになった印（ビット）
export function startKey(C: Compiled): number {
  const c0 = C.startP[0]! * N_ORI + C.startO[0]!;
  const c1 = C.nCube === 2 ? C.startP[1]! * N_ORI + C.startO[1]! : 0;
  return (c0 * C.K + c1) * C.BRN;
}
export interface Decoded {
  p: number[];
  o: number[];
  br: number;
}
export function decode(C: Compiled, key: number): Decoded {
  const br = key % C.BRN;
  const cc = (key - br) / C.BRN;
  if (C.nCube === 1) return { p: [Math.floor(cc / N_ORI)], o: [cc % N_ORI], br };
  const c1 = cc % C.K;
  const c0 = (cc - c1) / C.K;
  return { p: [Math.floor(c0 / N_ORI), Math.floor(c1 / N_ORI)], o: [c0 % N_ORI, c1 % N_ORI], br };
}
export function encode(C: Compiled, s: Decoded): number {
  const c0 = s.p[0]! * N_ORI + s.o[0]!;
  const c1 = C.nCube === 2 ? s.p[1]! * N_ORI + s.o[1]! : 0;
  return (c0 * C.K + c1) * C.BRN + s.br;
}

let rp = 0;
let ro = 0;
let rbr = 0;
/** 1 つのさいころを d へ（ルール 2・3）。動けたら true、結果は rp・ro・rbr */
function roll1(C: Compiled, p: number, o: number, br: number, d: number, other: number): boolean {
  let moved = false;
  for (;;) {
    if (C.kind[p] === K_ARROW && C.arg[p] !== d) break;
    const x = p % C.w;
    const y = (p - x) / C.w;
    const nx = x + DX[d]!;
    const ny = y + DY[d]!;
    if (nx < 0 || ny < 0 || nx >= C.w || ny >= C.h) break;
    const q = ny * C.w + nx;
    const k = C.kind[q]!;
    if (k === K_WALL || q === other) break;
    const ci = C.crackIdx[q]!;
    if (ci >= 0 && (br >> ci) & 1) break;
    const no = ROLL[o * 4 + d]!;
    if (k === K_PAINT && BOT[no] !== C.arg[q]) break;
    const pc = C.crackIdx[p]!;
    if (pc >= 0) br |= 1 << pc;
    p = q;
    o = no;
    moved = true;
    if (k !== K_ICE) break;
  }
  rp = p;
  ro = o;
  rbr = br;
  return moved;
}

/** 1 回の操作。動けなければ -1 */
export function stepKey(C: Compiled, key: number, d: number): number {
  const br0 = key % C.BRN;
  const cc = (key - br0) / C.BRN;
  if (C.nCube === 1) {
    const p = Math.floor(cc / N_ORI);
    if (!roll1(C, p, cc % N_ORI, br0, d, -1)) return -1;
    return (rp * N_ORI + ro) * C.BRN + rbr;
  }
  const c1 = cc % C.K;
  const c0 = (cc - c1) / C.K;
  const p0 = Math.floor(c0 / N_ORI);
  const p1 = Math.floor(c1 / N_ORI);
  let br = br0;
  let n0 = c0;
  let n1 = c1;
  let np0 = p0;
  let moved = false;
  if (roll1(C, p0, c0 % N_ORI, br, d, p1)) {
    moved = true;
    np0 = rp;
    n0 = rp * N_ORI + ro;
    br = rbr;
  }
  const d1 = C.twin === 2 ? mirrorDir(d) : d;
  if (roll1(C, p1, c1 % N_ORI, br, d1, np0)) {
    moved = true;
    n1 = rp * N_ORI + ro;
    br = rbr;
  }
  return moved ? (n0 * C.K + n1) * C.BRN + br : -1;
}

export function isWinKey(C: Compiled, key: number): boolean {
  const s = decode(C, key);
  for (let i = 0; i < C.nCube; i++) if (s.p[i] !== C.goalP[i] || TOP[s.o[i]!] !== C.goalTop[i]) return false;
  return true;
}

export const starsOf = (moves: number, par: number): number => (moves <= par ? 3 : moves <= par + 2 ? 2 : 1);

// ---- ワールドの設定 ----
export interface WorldConf {
  name: string;
  teach: string;
}
export const WORLD_CONF: WorldConf[] = [
  { name: 'ころがす', teach: 'スワイプで ころがす。ゴールの 柄を 上にして とめよう' },
  { name: 'いろゆか', teach: '色ゆかの 柄は、さいころの 下の面と おなじ ときだけ 入れる' },
  { name: 'こおり', teach: 'こおりに 入ると、とまれずに すべっていく' },
  { name: 'やじるし', teach: 'やじるしの マスからは、その むきにしか 出られない' },
  { name: 'ふたご', teach: 'ふたごは いっしょに 同じ むきへ ころがる' },
  { name: 'かがみ', teach: '2 つめは、右と左が ぎゃくに ころがる' },
  { name: 'われるゆか', teach: 'ひびの マスは、出ると あなに なる。もう もどれない' },
  { name: 'ミックス', teach: 'ぜんぶの しかけを つかって ゴールへ' },
];
export const worldIndexOf = (id: string): number => Number(id.split('-')[0]) - 1;

// ---- 画面用: 向き → 3×3 の回転行列（x=右・y=下・z=手前。面 f の法線 = 上・下・北・南・東・西）----
const NORMALS = [
  [0, 0, 1],
  [0, 0, -1],
  [0, -1, 0],
  [0, 1, 0],
  [1, 0, 0],
  [-1, 0, 0],
];
/** 向き o の 回転行列（R[行][列]）。面 f のローカルな法線 NORMALS[f] を、いま その面がある位置の法線に うつす */
export function oriMatrix(o: number): number[][] {
  const t = ORIS[o]!.split('').map(Number);
  const R = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (const f of [0, 2, 4]) {
    const m = NORMALS[t.indexOf(f)]!;
    const n = NORMALS[f]!;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) R[i]![j]! += m[i]! * n[j]!;
  }
  return R;
}
/** CSS の matrix3d（列優先） */
export const cssMatrix = (R: number[][]): string =>
  `matrix3d(${R[0]![0]},${R[1]![0]},${R[2]![0]},0,${R[0]![1]},${R[1]![1]},${R[2]![1]},0,${R[0]![2]},${R[1]![2]},${R[2]![2]},0,0,0,0,1)`;

/** 面 f の「右」（その面の CSS 上の x 軸）を、さいころのローカル座標で。cubeHtml の面の transform と対応する */
const FACE_RIGHT = [
  [1, 0, 0],
  [-1, 0, 0],
  [1, 0, 0],
  [1, 0, 0],
  [0, 0, -1],
  [0, 0, 1],
];
/** 向き o のとき、上の面の絵を 画面の「上」が 絵の上になるよう 立て直す回転（度。CSS の rotate にそのまま使う。0・±90・180） */
export function uprightTwist(o: number): number {
  const R = oriMatrix(o);
  const a = FACE_RIGHT[TOP[o]!]!;
  const vx = R[0]![0]! * a[0]! + R[0]![1]! * a[1]! + R[0]![2]! * a[2]!;
  const vy = R[1]![0]! * a[0]! + R[1]![1]! * a[1]! + R[1]![2]! * a[2]!;
  const deg = Math.round((Math.atan2(vy, vx) * 180) / Math.PI);
  return deg === 0 ? 0 : -deg;
}
