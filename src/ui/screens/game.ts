import { getLevel, nextLevelId, ALL_LEVELS } from '../../levels.ts';
import {
  DIR_NAME, DX, DY, K_CRACK, ROLL, TOP, WORLD_CONF, compile, cssMatrix, decode, isWinKey, mirrorDir, oriMatrix, startKey, starsOf, stepKey, uprightTwist, worldIndexOf,
} from '../../logic.ts';
import { solvePath } from '../../solver.ts';
import { crackSvg, cubeHtml, arrowSvg, downSvg, flagSvg, ghostSvg, iceSvg, rockSvg, FACE } from '../art.ts';
import { iconBack, iconGear, iconHelp, iconHint, iconReset, iconUndo } from '../icons.ts';
import { openHelpSheet, openSettingsSheet } from '../sheets.ts';
import { sfx } from '../sfx.ts';
import type { Deps } from '../types.ts';


/** 画面の見出し用: 全ステージを通した番号（1 始まり） */
const stageNo = (id: string): number => ALL_LEVELS.findIndex((l) => l.id === id) + 1;
const stars = (n: number): string => [0, 1, 2].map((i) => `<span class="star${i < n ? ' on' : ''}">★</span>`).join('');

const PAD_WIDE = 8; // 盤のふち（px）。狭い画面では 4px まで詰めて、マスを 44px 以上に保つ
const PAD_TIGHT = 4;
const MIN_HIT = 44;
const SWIPE = 7; // スワイプとタップを分ける距離（px）
const reduced = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeOutBack = (t: number): number => {
  const c1 = 1.25;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

interface Step {
  from: number;
  to: number;
  o0: number;
  o1: number;
}
interface Plan {
  i: number;
  d: number;
  steps: Step[];
  cur: number;
}

export function renderGame(root: HTMLElement, levelId: string, deps: Deps): () => void {
  const def = getLevel(levelId);
  if (!def) {
    deps.go({ screen: 'home' });
    return () => {};
  }
  const level = def;
  const C = compile(level);
  const W = level.w;
  const wi = worldIndexOf(level.id);
  const conf = WORLD_CONF[wi]!;
  const nC = C.nCube;
  const next = nextLevelId(level.id);
  const crackCells: number[] = [];
  for (let p = 0; p < C.n; p++) if (C.crackIdx[p]! >= 0) crackCells[C.crackIdx[p]!] = p;

  let keys: number[] = [startKey(C)];
  let moves: number[] = [];
  let stash: number[] | null = null;
  let cleared = false;
  let busy = false;
  let disposed = false;
  let dead = false;
  let pending = -1;
  let hintOn = false;
  let bc = 60;
  let pad = PAD_WIDE;
  let cs = 44; // さいころの 1 辺（px）
  const timers = new Set<number>();
  let raf = 0;
  const later = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, ms);
    timers.add(id);
  };
  const cur = (): number => keys[keys.length - 1]!;

  // ---- DOM ----
  const tileHtml = (p: number): string => {
    const x = p % W;
    const y = Math.floor(p / W);
    const k = C.kind[p]!;
    const arg = C.arg[p]!;
    const kinds = ['floor', 'wall', 'paint', 'arrow', 'ice', 'crack'];
    let inner = '';
    let style = '';
    if (k === 1) inner = rockSvg();
    else if (k === 2) {
      style = ` style="--pb:${FACE[arg]!.bg};--pi:${FACE[arg]!.ink}"`;
      inner = `${ghostSvg(arg, 0.9)}<span class="dn">${downSvg()}</span>`;
    } else if (k === 3) inner = arrowSvg(arg);
    else if (k === 4) inner = iceSvg();
    else if (k === 5) inner = crackSvg();
    let goal = '';
    C.goalP.forEach((gp, gi) => {
      if (gp === p) goal = `<span class="goal-mark g${gi}">${ghostSvg(C.goalTop[gi]!, 0.85)}<span class="flag">${flagSvg()}</span>${nC > 1 ? `<span class="gnum">${gi + 1}</span>` : ''}</span>`;
    });
    const label = `${y + 1} 行 ${x + 1} 列`;
    return `<div class="tile k-${kinds[k]}${(x + y) % 2 ? ' alt' : ''}" data-i="${p}"${style} aria-label="${label}">${inner}${goal}</div>`;
  };
  root.innerHTML = `
    <div class="app game-screen">
      <header class="header">
        <div class="header-row">
          <div class="header-left"><button class="icon-btn back-btn" type="button" aria-label="戻る">${iconBack()}</button></div>
          <h1 class="title">ステージ ${stageNo(level.id)}</h1>
          <div class="header-actions">
            <button class="icon-btn help-btn" type="button" aria-label="遊びかた">${iconHelp()}</button>
            <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
          </div>
        </div>
        <div class="status-bar">
          <span class="stat"><span class="stat-label">手数</span><span class="stat-num moves">0</span><span class="stat-label">/ 最短 ${level.par}</span></span>
        </div>
      </header>
      <div class="board-wrap"><div class="board" style="--w:${W};--h:${level.h}">${Array.from({ length: C.n }, (_, p) => tileHtml(p)).join('')}${Array.from({ length: nC }, (_, i) => cubeHtml(i, nC > 1)).join('')}</div></div>
      <p class="msg" aria-live="polite"></p>
      <p class="sr-only" aria-live="polite"></p>
      <footer class="footer tools">
        <button class="tool undo-btn" type="button" aria-label="一つ戻す" disabled>${iconUndo()}</button>
        <button class="tool retry-btn" type="button" aria-label="やり直し">${iconReset()}</button>
        <button class="tool hint-btn" type="button" aria-label="ヒント">${iconHint()}</button>
      </footer>
      <div class="overlay game-message" hidden>
        <div class="sheet message-card">
          <p class="message-title">ゴール！</p>
          <p class="message-stars"></p>
          <p class="message-sub"></p>
          <div class="message-buttons">
            <button class="sheet-btn next-btn" type="button">次へ</button>
            <button class="sheet-btn quiet again-btn" type="button">もう一度</button>
            <button class="sheet-btn quiet select-btn" type="button">ステージへ</button>
          </div>
        </div>
      </div>
    </div>`;
  const q = <T extends HTMLElement>(s: string): T => root.querySelector<T>(s)!;
  const boardEl = q('.board');
  const boardWrap = q('.board-wrap');
  const msgEl = q('.msg');
  const undoBtn = q<HTMLButtonElement>('.undo-btn');
  const tiles = Array.from(boardEl.querySelectorAll<HTMLElement>('.tile'));
  const hosts = Array.from(boardEl.querySelectorAll<HTMLElement>('.cube-host'));
  const cubes = hosts.map((h) => h.querySelector<HTMLElement>('.cube')!);
  if (!next) q('.next-btn').setAttribute('hidden', '');

  // ---- レイアウト（盤は 1px も動かない。大きさは JS が決めて、行・列を両方明示したグリッドに置く）----
  const cellLeft = (p: number): number => pad + (p % W) * bc;
  const cellTop = (p: number): number => pad + Math.floor(p / W) * bc;
  const poseCube = (i: number, p: number, o: number): void => {
    hosts[i]!.style.left = `${cellLeft(p)}px`;
    hosts[i]!.style.top = `${cellTop(p)}px`;
    cubes[i]!.style.transform = cssMatrix(oriMatrix(o));
  };
  const paintHoles = (br: number): void => {
    crackCells.forEach((p, idx) => tiles[p]!.classList.toggle('hole', ((br >> idx) & 1) === 1));
  };
  /** 上の面の絵を 立て直す（着地のあと）。上以外の面は 元の向きへ すぐ戻す。settle = 着地の勢いで ぴょこっと回して立てる */
  const faceArts = cubes.map((c) => Array.from(c.querySelectorAll<SVGElement>('.face > svg')));
  const twistCube = (i: number, o: number, settle: boolean): void => {
    const top = TOP[o]!;
    faceArts[i]!.forEach((art, f) => {
      const deg = f === top ? uprightTwist(o) : 0;
      const motion = settle && f === top && !reduced();
      art.style.transition = motion ? 'transform 240ms cubic-bezier(0.34, 1.5, 0.5, 1)' : 'none';
      art.style.transform = `rotate(${deg}deg)`;
    });
  };
  /** いまの状態を そのまま 絵に（アニメなし。settle のときだけ 柄を回して立てる） */
  const snap = (settle = false): void => {
    const s = decode(C, cur());
    for (let i = 0; i < nC; i++) {
      poseCube(i, s.p[i]!, s.o[i]!);
      twistCube(i, s.o[i]!, settle);
    }
    paintHoles(s.br);
  };
  const layout = (): void => {
    const Wp = boardWrap.clientWidth;
    const Hp = boardWrap.clientHeight;
    const fit = (pd: number): number => Math.floor(Math.min((Wp - 2 * pd) / W, (Hp - 2 * pd) / level.h, 92));
    pad = PAD_WIDE;
    bc = fit(pad);
    if (bc < MIN_HIT) {
      pad = PAD_TIGHT;
      bc = Math.max(fit(pad), 20);
    }
    cs = Math.round(bc * 0.74);
    boardEl.style.setProperty('--bc', `${bc}px`);
    boardEl.style.setProperty('--pad', `${pad}px`);
    boardEl.style.setProperty('--s', `${cs}px`);
    boardEl.style.setProperty('--hs', `${cs / 2}px`);
    boardEl.style.width = `${W * bc + 2 * pad}px`;
    boardEl.style.height = `${level.h * bc + 2 * pad}px`;
    hosts.forEach((h, i) => {
      h.style.width = `${bc}px`;
      h.style.height = `${bc}px`;
      h.style.perspective = `${cs * 4}px`;
      const c = cubes[i]!;
      c.style.left = `${(bc - cs) / 2}px`;
      c.style.top = `${(bc - cs) / 2}px`;
    });
    if (!busy) snap();
  };

  // ---- 表示 ----
  const refresh = (): void => {
    q('.moves').textContent = String(moves.length);
    undoBtn.disabled = (moves.length === 0 && !stash) || cleared || busy;
  };
  const wrongTopAtGoal = (): boolean => {
    const s = decode(C, cur());
    return s.p.some((p, i) => p === C.goalP[i] && TOP[s.o[i]!] !== C.goalTop[i]);
  };
  const updateMsg = (): void => {
    let m = '';
    if (dead) m = 'もうゴールにつけない。戻すか、やり直してね';
    else if (wrongTopAtGoal()) m = 'ゴールの柄を上にして止めよう';
    else if (level.id.endsWith('-1')) m = conf.teach;
    msgEl.textContent = m;
    msgEl.classList.toggle('bad', dead);
    boardEl.classList.toggle('dead', dead);
  };
  const checkDead = (): void => {
    const was = dead;
    dead = !cleared && solvePath(C, cur()) === null;
    if (dead && !was) sfx.stuck();
  };
  const persist = (): void => {
    if (cleared) return;
    if (moves.length === 0) deps.store.dropSave(level.id);
    else deps.store.setProgress(level.id, { t: moves.slice() });
  };

  // ---- ヒント ----
  const clearHint = (): void => {
    if (!hintOn) return;
    hosts.forEach((h) => h.querySelectorAll('.harrow').forEach((a) => a.remove()));
    hintOn = false;
  };
  const dirOf = (i: number, d: number): number => (C.twin === 2 && i === 1 ? mirrorDir(d) : d);
  const doHint = (): void => {
    if (cleared || busy) return;
    clearHint();
    sfx.hint();
    const path = solvePath(C, cur());
    if (!path || !path.length) {
      updateMsg();
      return;
    }
    const d = path[0]!;
    const before = decode(C, cur());
    const after = decode(C, stepKey(C, cur(), d));
    hintOn = true;
    for (let i = 0; i < nC; i++) {
      if (before.p[i] === after.p[i]) continue;
      const di = dirOf(i, d);
      const a = document.createElement('span');
      a.className = `harrow h${di}`;
      a.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 L21 15 H15 V21 H9 V15 H3 Z" fill="#ff9d2e" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
      hosts[i]!.appendChild(a);
    }
    q('.sr-only').textContent = `ヒント: ${DIR_NAME[d]}へ転がす`;
  };

  // ---- ころがる（アニメ）----
  const stepSfx = (n: number, k: number): void => {
    if (n > 1 && k === 0) sfx.slide();
    sfx.roll(k);
  };
  const animate = (d: number, kb: number, ka: number, done: () => void): void => {
    const b = decode(C, kb);
    const a = decode(C, ka);
    const plans: Plan[] = [];
    for (let i = 0; i < nC; i++) {
      if (b.p[i] === a.p[i]) continue;
      const di = dirOf(i, d);
      const steps: Step[] = [];
      let p = b.p[i]!;
      let o = b.o[i]!;
      let guard = 0;
      while (p !== a.p[i] && guard++ < 12) {
        const np = p + DX[di]! + DY[di]! * W;
        const no = ROLL[o * 4 + di]!;
        steps.push({ from: p, to: np, o0: o, o1: no });
        p = np;
        o = no;
      }
      plans.push({ i, d: di, steps, cur: -1 });
    }
    const newHoles = a.br & ~b.br;
    if (reduced()) {
      snap();
      stepSfx(1, 0);
      if (newHoles) sfx.crack();
      done();
      return;
    }
    const dur = (n: number, k: number): number => (n === 1 ? 190 : k < n - 1 ? 95 : 175);
    const total = Math.max(...plans.map((pl) => pl.steps.reduce((t, _, k) => t + dur(pl.steps.length, k), 0)));
    const t0 = performance.now();
    const beginStep = (pl: Plan, k: number): void => {
      const st = pl.steps[k]!;
      hosts[pl.i]!.classList.add('moving');
      hosts[pl.i]!.style.left = `${cellLeft(st.from)}px`;
      hosts[pl.i]!.style.top = `${cellTop(st.from)}px`;
      cubes[pl.i]!.style.transform = cssMatrix(oriMatrix(st.o0));
      if (pl.i === 0) stepSfx(pl.steps.length, k);
    };
    const endStep = (pl: Plan, k: number): void => {
      const st = pl.steps[k]!;
      poseCube(pl.i, st.to, st.o1);
      const idx = C.crackIdx[st.from]!;
      if (C.kind[st.from] === K_CRACK && idx >= 0) {
        tiles[st.from]!.classList.add('hole');
        sfx.crack();
      }
    };
    const draw = (pl: Plan, k: number, local: number): void => {
      const st = pl.steps[k]!;
      const last = k === pl.steps.length - 1;
      const u = last ? easeOutBack(Math.min(1, local)) : local;
      const dx = DX[pl.d]!;
      const dy = DY[pl.d]!;
      const ax = pl.d % 2 === 0 ? (pl.d === 0 ? 1 : -1) : 0;
      const ay = pl.d % 2 === 1 ? (pl.d === 1 ? 1 : -1) : 0;
      const px = (dx * cs) / 2;
      const py = (dy * cs) / 2;
      const pz = -cs / 2;
      const ex = dx * (bc - cs) * Math.min(1, u);
      const ey = dy * (bc - cs) * Math.min(1, u);
      cubes[pl.i]!.style.transform =
        `translate3d(${ex}px,${ey}px,0) translate3d(${px}px,${py}px,${pz}px) rotate3d(${ax || 0},${ay || 0},0,${90 * u}deg) translate3d(${-px}px,${-py}px,${-pz}px) ${cssMatrix(oriMatrix(st.o0))}`;
    };
    const frame = (now: number): void => {
      raf = 0;
      if (disposed) return;
      const el = now - t0;
      for (const pl of plans) {
        let acc = 0;
        let idx = -1;
        let local = 0;
        const n = pl.steps.length;
        for (let k = 0; k < n; k++) {
          const dk = dur(n, k);
          if (el < acc + dk) {
            idx = k;
            local = (el - acc) / dk;
            break;
          }
          acc += dk;
        }
        const target = idx < 0 ? n : idx;
        while (pl.cur < target) {
          if (pl.cur >= 0) endStep(pl, pl.cur);
          pl.cur++;
          if (pl.cur < n) beginStep(pl, pl.cur);
        }
        if (idx >= 0) draw(pl, idx, local);
      }
      if (el < total) raf = requestAnimationFrame(frame);
      else finishAll();
    };
    let finished = false;
    const finishAll = (): void => {
      if (finished || disposed) return;
      finished = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      hosts.forEach((h) => h.classList.remove('moving'));
      snap(true);
      for (const pl of plans) {
        hosts[pl.i]!.classList.remove('land');
        void hosts[pl.i]!.offsetWidth;
        hosts[pl.i]!.classList.add('land');
        for (let k = Math.max(pl.cur, 0); k < pl.steps.length; k++) {
          const st = pl.steps[k]!;
          if (C.kind[st.from] === K_CRACK) tiles[st.from]!.classList.add('hole');
        }
      }
      done();
    };
    // タブが裏に回って フレームが来なくても、必ず 終わらせる
    later(finishAll, total + 300);
    raf = requestAnimationFrame(frame);
  };

  // ---- 1 手 ----
  const bump = (d: number): void => {
    sfx.bump();
    hosts.forEach((h, i) => {
      h.classList.remove('bump0', 'bump1', 'bump2', 'bump3');
      void h.offsetWidth;
      h.classList.add(`bump${dirOf(i, d)}`);
    });
    boardEl.classList.remove('shake');
    void boardEl.offsetWidth;
    boardEl.classList.add('shake');
  };
  /** ふたごで 片方だけ 動けなかったとき: 止まった側が ちいさく ゆれて、赤い輪が ひろがる（文字で説明しない） */
  const markStuck = (d: number, kb: number, ka: number): void => {
    const b = decode(C, kb);
    const a = decode(C, ka);
    for (let i = 0; i < nC; i++) {
      if (b.p[i] !== a.p[i]) continue;
      const h = hosts[i]!;
      h.classList.remove('bump0', 'bump1', 'bump2', 'bump3', 'stuck');
      void h.offsetWidth;
      h.classList.add(`bump${dirOf(i, d)}`, 'stuck');
      later(() => h.classList.remove('stuck'), 620);
    }
  };
  const doMove = (d: number): void => {
    if (cleared || disposed) return;
    if (busy) {
      pending = d;
      return;
    }
    clearHint();
    const k0 = cur();
    const k1 = stepKey(C, k0, d);
    if (k1 < 0) {
      bump(d);
      return;
    }
    if (nC > 1) markStuck(d, k0, k1);
    keys.push(k1);
    moves.push(d);
    stash = null;
    busy = true;
    refresh();
    persist();
    animate(d, k0, k1, () => {
      busy = false;
      after();
    });
  };
  const after = (): void => {
    if (isWinKey(C, cur())) {
      win();
      return;
    }
    checkDead();
    updateMsg();
    refresh();
    if (pending >= 0) {
      const d = pending;
      pending = -1;
      doMove(d);
    }
  };

  const win = (): void => {
    cleared = true;
    busy = true;
    dead = false;
    clearHint();
    updateMsg();
    const s = deps.store.record(level.id, moves.length, level.par);
    refresh();
    sfx.clear();
    boardEl.classList.add('win');
    hosts.forEach((h, i) => {
      h.style.setProperty('--w', `${i * 120}ms`);
      h.classList.add('cheer');
    });
    later(() => {
      q('.message-stars').innerHTML = stars(s);
      const m = moves.length;
      q('.message-sub').textContent = `${m} 手${m <= level.par ? '（最短！）' : `（最短 ${level.par} 手）`}`;
      q('.game-message').hidden = false;
    }, 1000);
  };

  const doUndo = (): void => {
    if (cleared || busy) return;
    clearHint();
    if (moves.length) {
      moves.pop();
      keys.pop();
    } else if (stash) {
      // やりなおしを取り消す: 前のようすを打ち直す
      const s = stash;
      stash = null;
      for (const d of s) {
        const k = stepKey(C, cur(), d);
        if (k < 0) break;
        keys.push(k);
        moves.push(d);
      }
    } else return;
    sfx.back();
    snap();
    hosts.forEach((h) => {
      h.classList.remove('land');
      void h.offsetWidth;
      h.classList.add('land');
    });
    checkDead();
    updateMsg();
    refresh();
    persist();
  };
  const doReset = (): void => {
    if (cleared || busy || moves.length === 0) return;
    clearHint();
    stash = moves.slice();
    moves = [];
    keys = [keys[0]!];
    sfx.back();
    snap();
    dead = false;
    updateMsg();
    refresh();
    persist();
  };

  // ---- 途中からの再開（ころがした向きを打ち直す）----
  const restore = (): void => {
    const saved = deps.store.progress(level.id);
    if (!saved) return;
    const t = saved.t;
    if (t.length > 200 || t.some((v) => !Number.isInteger(v) || v < 0 || v > 3)) return deps.store.dropSave(level.id);
    const ks = [keys[0]!];
    for (const d of t) {
      const k = stepKey(C, ks[ks.length - 1]!, d);
      if (k < 0) return deps.store.dropSave(level.id);
      ks.push(k);
    }
    if (isWinKey(C, ks[ks.length - 1]!)) return deps.store.dropSave(level.id);
    keys = ks;
    moves = t.slice();
  };

  restore();
  layout();
  checkDead();
  updateMsg();
  refresh();
  const ro = new ResizeObserver(() => layout());
  ro.observe(boardWrap);

  // ---- スワイプ（7px 以上で 向きが決まる）とタップ（さいころ 1 から そのマスの向き）----
  let gid = -1;
  let gx = 0;
  let gy = 0;
  let fired = false;
  const dirFromVec = (dx: number, dy: number): number => (Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0);
  const onDown = (ev: PointerEvent): void => {
    if (cleared || gid >= 0 || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
    if ((ev.target as HTMLElement).closest('.overlay')) return;
    gid = ev.pointerId;
    gx = ev.clientX;
    gy = ev.clientY;
    fired = false;
    try {
      boardWrap.setPointerCapture(ev.pointerId);
    } catch {
      /* 無視 */
    }
  };
  const onMove = (ev: PointerEvent): void => {
    if (ev.pointerId !== gid || fired) return;
    const dx = ev.clientX - gx;
    const dy = ev.clientY - gy;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
    fired = true;
    doMove(dirFromVec(dx, dy));
  };
  const onUp = (ev: PointerEvent): void => {
    if (ev.pointerId !== gid) return;
    gid = -1;
    if (fired || ev.type === 'pointercancel') return;
    // タップ: さいころ 1 の中心から 押した所への向き
    const r = hosts[0]!.getBoundingClientRect();
    const dx = ev.clientX - (r.left + r.width / 2);
    const dy = ev.clientY - (r.top + r.height / 2);
    if (Math.hypot(dx, dy) < bc * 0.3) return;
    doMove(dirFromVec(dx, dy));
  };
  boardWrap.addEventListener('pointerdown', onDown);
  boardWrap.addEventListener('pointermove', onMove);
  boardWrap.addEventListener('pointerup', onUp);
  boardWrap.addEventListener('pointercancel', onUp);
  boardWrap.addEventListener('contextmenu', (ev) => ev.preventDefault());

  // ---- ツール ----
  const onClick = (ev: Event): void => {
    const t = ev.target as HTMLElement;
    if (t.closest('.back-btn')) deps.go({ screen: 'select' });
    else if (t.closest('.help-btn')) openHelpSheet();
    else if (t.closest('.settings-btn')) openSettingsSheet();
    else if (t.closest('.undo-btn')) doUndo();
    else if (t.closest('.retry-btn')) doReset();
    else if (t.closest('.hint-btn')) doHint();
    else if (t.closest('.next-btn') && next) deps.go({ screen: 'play', levelId: next });
    else if (t.closest('.again-btn')) {
      deps.store.dropSave(level.id);
      deps.go({ screen: 'play', levelId: level.id });
    } else if (t.closest('.select-btn')) deps.go({ screen: 'select' });
  };
  root.addEventListener('click', onClick);

  const KEYS: Record<string, number> = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3, w: 0, d: 1, s: 2, a: 3 };
  const onKey = (ev: KeyboardEvent): void => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (document.querySelector('.overlay:not([hidden])')) return;
    if (ev.key in KEYS) {
      ev.preventDefault();
      doMove(KEYS[ev.key]!);
    } else if (ev.key === 'z') doUndo();
    else if (ev.key === 'h') doHint();
  };
  document.addEventListener('keydown', onKey);

  // 画面の確認用（?debug で盤の状態を読める）
  if (new URLSearchParams(location.search).has('debug')) {
    (window as unknown as Record<string, unknown>).__game = {
      level,
      state: () => ({ key: cur(), moves: moves.slice(), cleared, dead, busy, br: decode(C, cur()).br }),
      layout: () => ({ bc, pad, cs }),
      solve: () => solvePath(C, cur()),
      move: (d: number) => doMove(d),
      cubeRect: (i: number) => {
        const r = hosts[i]!.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      },
      stars: starsOf,
    };
  }

  return () => {
    disposed = true;
    if (raf) cancelAnimationFrame(raf);
    ro.disconnect();
    timers.forEach((t) => window.clearTimeout(t));
    root.removeEventListener('click', onClick);
    document.removeEventListener('keydown', onKey);
  };
}
