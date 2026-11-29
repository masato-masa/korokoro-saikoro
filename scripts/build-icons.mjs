// アプリアイコン: 木の盤に、ほしの面を上にした さいころ。  node --experimental-strip-types scripts/build-icons.mjs
import { createRequire } from 'node:module';
import { faceInner } from '../src/ui/art.ts';
const sharp = createRequire(import.meta.url)('sharp');

const svg = (size) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><rect width="100" height="100" fill="#f6f5ef"/>` +
  `<rect x="8" y="8" width="84" height="84" rx="16" fill="#8a7660"/>` +
  `<rect x="14" y="14" width="72" height="72" rx="12" fill="#fbf6ea"/>` +
  `<rect x="14" y="14" width="36" height="36" rx="12" fill="#f1e9d4"/><rect x="50" y="50" width="36" height="36" rx="12" fill="#f1e9d4"/>` +
  `<rect x="24" y="28" width="54" height="54" rx="11" fill="#5d4329"/>` +
  `<g transform="translate(24 22) scale(0.54)"><clipPath id="c"><rect width="100" height="100" rx="18"/></clipPath><g clip-path="url(#c)">${faceInner(3)}</g>` +
  `<rect width="100" height="100" rx="18" fill="none" stroke="#7a5a3a" stroke-width="7"/></g></svg>`;
for (const [size, name] of [[192, 'icon-192.png'], [512, 'icon-512.png'], [180, 'apple-touch-icon.png'], [64, 'favicon.png']]) {
  await sharp(Buffer.from(svg(size))).png({ compressionLevel: 9 }).toFile(`public/${name}`);
}
console.log('icons done');
