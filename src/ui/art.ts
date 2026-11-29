// 絵はぜんぶ コード製の SVG / CSS（画像ファイルなし）。viewBox は 0 0 100 100。
// 面の柄 6 種（ねこ・さかな・にくきゅう・ほし・ハート・すず）は、色だけに頼らず 形でも分かるようにしてある。

export interface FaceStyle {
  bg: string;
  ink: string;
}
export const FACE: FaceStyle[] = [
  { bg: '#ffd9a0', ink: '#c9712a' }, // ねこ
  { bg: '#bfe3fb', ink: '#2f7fb8' }, // さかな
  { bg: '#e6d6fa', ink: '#7a55b8' }, // にくきゅう
  { bg: '#fff0a0', ink: '#b88700' }, // ほし
  { bg: '#ffc9d2', ink: '#d6384f' }, // ハート
  { bg: '#c9ecc8', ink: '#3b8f44' }, // すず
];

const star = (): string => {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 33 : 14;
    const a = (-90 + i * 36) * (Math.PI / 180);
    pts.push(`${(50 + r * Math.cos(a)).toFixed(1)},${(54 + r * Math.sin(a)).toFixed(1)}`);
  }
  return `<polygon points="${pts.join(' ')}" stroke-linejoin="round"/>`;
};

/** 柄の形（fill = currentColor ではなく ink を渡す）。目や はなの 抜きは bg の色で描く */
function shape(f: number, ink: string, bg: string): string {
  switch (f) {
    case 0:
      return (
        `<g fill="${ink}"><path d="M22 48 L25 18 L45 33 Z M78 48 L75 18 L55 33 Z" stroke="${ink}" stroke-width="3" stroke-linejoin="round"/>` +
        `<ellipse cx="50" cy="58" rx="29" ry="25"/></g>` +
        `<g fill="${bg}"><ellipse cx="39" cy="55" rx="3.6" ry="4.6"/><ellipse cx="61" cy="55" rx="3.6" ry="4.6"/><path d="M46 64 h8 l-4 4.4 Z"/></g>`
      );
    case 1:
      return (
        `<g fill="${ink}"><ellipse cx="44" cy="50" rx="27" ry="19"/><path d="M64 50 L88 31 Q84 50 88 69 Z" stroke="${ink}" stroke-width="3" stroke-linejoin="round"/></g>` +
        `<circle cx="31" cy="45" r="3.6" fill="${bg}"/><path d="M50 36 q6 14 0 28" fill="none" stroke="${bg}" stroke-width="3" stroke-linecap="round"/>`
      );
    case 2:
      return (
        `<g fill="${ink}"><ellipse cx="50" cy="65" rx="19" ry="15"/><ellipse cx="25" cy="48" rx="7.5" ry="9.5" transform="rotate(-18 25 48)"/>` +
        `<ellipse cx="40" cy="32" rx="7.5" ry="10"/><ellipse cx="60" cy="32" rx="7.5" ry="10"/><ellipse cx="75" cy="48" rx="7.5" ry="9.5" transform="rotate(18 75 48)"/></g>`
      );
    case 3:
      return `<g fill="${ink}" stroke="${ink}" stroke-width="3">${star()}</g>`;
    case 4:
      return `<path d="M50 79 C16 55 20 26 39 26 C45 26 50 30 50 36 C50 30 55 26 61 26 C80 26 84 55 50 79 Z" fill="${ink}" stroke="${ink}" stroke-width="3" stroke-linejoin="round"/>`;
    default:
      return (
        `<g fill="${ink}"><circle cx="50" cy="17" r="4.5"/><path d="M50 22 C36 22 30 36 30 50 L30 60 L21 71 L79 71 L70 60 L70 50 C70 36 64 22 50 22 Z" stroke="${ink}" stroke-width="3" stroke-linejoin="round"/><circle cx="50" cy="80" r="7"/></g>` +
        `<path d="M36 52 q3 -12 11 -15" fill="none" stroke="${bg}" stroke-width="3.2" stroke-linecap="round"/>`
      );
  }
}

/** さいころの面（地つき） */
export function faceSvg(f: number): string {
  const st = FACE[f]!;
  return `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><rect width="100" height="100" fill="${st.bg}"/>${shape(f, st.ink, st.bg)}</svg>`;
}

/** 色ゆか・ゴールの図（地なし。輪郭だけ・うすく）。ゴールは 点線、色ゆかは 実線の ふち */
export function ghostSvg(f: number, op = 0.62): string {
  const st = FACE[f]!;
  return `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><g opacity="${op}">${shape(f, st.ink, st.bg)}</g></svg>`;
}

/** ホーム・アイコン用: 面をまるごと 1 まいの絵に */
export const faceInner = (f: number): string => faceSvg(f).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');

/** いわ */
export const rockSvg = (): string =>
  `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">` +
  `<path d="M14 78 Q8 56 22 40 Q30 22 52 20 Q74 20 82 40 Q94 56 86 78 Q80 88 50 88 Q20 88 14 78 Z" fill="#9a9aa8"/>` +
  `<path d="M22 42 Q32 26 52 24 Q72 24 80 42 Q60 36 22 42 Z" fill="#c4c4d0"/>` +
  `<path d="M34 62 q6 -4 12 0 M58 52 q6 -3 11 1" fill="none" stroke="#7b7b8a" stroke-width="3" stroke-linecap="round"/>` +
  `<path d="M14 78 Q20 88 50 88 Q80 88 86 78" fill="none" stroke="#7b7b8a" stroke-width="3"/></svg>`;

/** やじるし（d = 0 上 1 右 2 下 3 左） */
export const arrowSvg = (d: number): string =>
  `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><g transform="rotate(${d * 90} 50 50)">` +
  `<path d="M50 16 L76 46 L60 46 L60 82 L40 82 L40 46 L24 46 Z" fill="#e9a23b" stroke="#b9741a" stroke-width="3" stroke-linejoin="round"/></g></svg>`;

/** こおりの きらめき */
export const iceSvg = (): string =>
  `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><g fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity="0.9"><path d="M24 34 L40 18"/><path d="M24 54 L58 20"/><path d="M62 82 L82 62"/></g>` +
  `<path d="M70 30 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3 Z" fill="#fff" opacity="0.95"/></svg>`;

/** ひびわれ */
export const crackSvg = (): string =>
  `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><path d="M20 20 L42 44 L34 56 L58 70 L52 84 M42 44 L66 38 L80 22 M58 70 L82 74" fill="none" stroke="#7a5a3c" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** ゴールの はた */
export const flagSvg = (): string =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 21 V4" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M6 4.5 L19 8.5 L6 13 Z" fill="currentColor"/></svg>`;

/** 色ゆかの「下の面」の しるし（さいころの 下から 見上げる 三角） */
export const downSvg = (): string =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7 H20 L12 19 Z" fill="currentColor"/></svg>`;

/** さいころ 1 つ（CSS 3D）。--hs（1 辺の半分）は 盤が決める。面 f の ローカルな向きは oriMatrix と同じ（0 上・1 下・2 北・3 南・4 東・5 西） */
export function cubeHtml(ci: number, badge: boolean): string {
  const t = [
    'translateZ(var(--hs))',
    'rotateY(180deg) translateZ(var(--hs))',
    'rotateX(90deg) translateZ(var(--hs))',
    'rotateX(-90deg) translateZ(var(--hs))',
    'rotateY(90deg) translateZ(var(--hs))',
    'rotateY(-90deg) translateZ(var(--hs))',
  ];
  const faces = t.map((tr, f) => `<div class="face" style="transform:${tr}">${faceSvg(f)}</div>`).join('');
  return `<div class="cube-host c${ci}"><span class="shadow"></span><div class="cube">${faces}</div>${badge ? `<span class="badge">${ci + 1}</span>` : ''}</div>`;
}
