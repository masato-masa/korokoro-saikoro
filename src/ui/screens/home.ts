import { oriMatrix, cssMatrix, ORIS, ROLL } from '../../logic.ts';
import { cubeHtml, flagSvg, ghostSvg } from '../art.ts';
import { iconGear } from '../icons.ts';
import { openDevSheet, openSettingsSheet } from '../sheets.ts';
import type { Deps } from '../types.ts';

/** ホームの絵: 3×3 の盤のふちを さいころが ぐるっと ころがる（コード製の CSS 3D） */
const LOOP = [1, 1, 2, 2, 3, 3, 0, 0]; // 右 右 下 下 左 左 上 上
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const BC = 64;
const PAD = 8;
const CS = Math.round(BC * 0.74);

const heroHtml = (): string => {
  let tiles = '';
  for (let i = 0; i < 9; i++) {
    const x = i % 3;
    const y = Math.floor(i / 3);
    const goal = i === 8 ? `<span class="goal-mark g0">${ghostSvg(3, 0.85)}<span class="flag">${flagSvg()}</span></span>` : '';
    tiles += `<div class="tile k-floor${(x + y) % 2 ? ' alt' : ''}">${goal}</div>`;
  }
  return `<div class="board hero-board" style="--w:3;--h:3;--bc:${BC}px;--pad:${PAD}px;--s:${CS}px;--hs:${CS / 2}px;width:${3 * BC + 2 * PAD}px;height:${3 * BC + 2 * PAD}px">${tiles}${cubeHtml(0, false)}</div>`;
};

export function renderHome(root: HTMLElement, deps: Deps): () => void {
  const { store } = deps;
  let timer = 0;
  const draw = (): void => {
    const total = store.total();
    root.innerHTML = `
      <div class="app app-home home-screen">
        <div class="home-top">
          <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
        </div>
        <div class="home">
          <div class="home-hero" aria-hidden="true">${heroHtml()}</div>
          <h1 class="home-title">ころころさいころ</h1>
          <div class="home-buttons">
            <button class="home-btn primary resume-btn" type="button">${total > 0 ? 'つづきから' : 'はじめる'}</button>
            <button class="home-btn select-btn" type="button">ステージをえらぶ</button>
          </div>
        </div>
        <button class="dev-pill" type="button">テスト用</button>
      </div>`;
    startDemo();
  };

  const startDemo = (): void => {
    window.clearInterval(timer);
    const host = root.querySelector<HTMLElement>('.hero-board .cube-host');
    const cube = root.querySelector<HTMLElement>('.hero-board .cube');
    if (!host || !cube) return;
    host.style.width = `${BC}px`;
    host.style.height = `${BC}px`;
    host.style.perspective = `${CS * 4}px`;
    cube.style.left = `${(BC - CS) / 2}px`;
    cube.style.top = `${(BC - CS) / 2}px`;
    let x = 0;
    let y = 0;
    let o = 0;
    let step = 0;
    const put = (): void => {
      host.style.left = `${PAD + x * BC}px`;
      host.style.top = `${PAD + y * BC}px`;
      cube.style.transform = cssMatrix(oriMatrix(o));
    };
    host.style.transition = 'none';
    cube.style.transition = 'none';
    put();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    window.setTimeout(() => {
      host.style.transition = 'left 0.5s cubic-bezier(.34,1.3,.5,1), top 0.5s cubic-bezier(.34,1.3,.5,1)';
      cube.style.transition = 'transform 0.5s cubic-bezier(.34,1.3,.5,1)';
    }, 30);
    timer = window.setInterval(() => {
      const d = LOOP[step++ % LOOP.length]!;
      x += DX[d]!;
      y += DY[d]!;
      o = ROLL[o * 4 + d]!;
      put();
    }, 900);
  };
  void ORIS;

  draw();
  const onClick = (ev: Event): void => {
    const t = ev.target as HTMLElement;
    if (t.closest('.resume-btn')) deps.go({ screen: 'play', levelId: store.firstUncleared() });
    else if (t.closest('.select-btn')) deps.go({ screen: 'select' });
    else if (t.closest('.settings-btn')) openSettingsSheet();
    else if (t.closest('.dev-pill')) openDevSheet(store, draw);
  };
  root.addEventListener('click', onClick);
  return () => {
    window.clearInterval(timer);
    root.removeEventListener('click', onClick);
  };
}
