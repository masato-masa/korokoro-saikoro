// 効果音は WebAudio で合成する（音声ファイルを持たない）。URL に ?mute を付けると鳴らさない。
import { settings } from './storage.ts';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const forceMute = typeof location !== 'undefined' && new URLSearchParams(location.search).has('mute');
let on = !forceMute && settings.sfx();

export const isOn = (): boolean => on;
export function setOn(v: boolean): void {
  on = v && !forceMute;
  settings.setSfx(v);
}

function audio(): AudioContext | null {
  if (!on) return null;
  try {
    if (!ctx) {
      ctx = new AudioContext();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 20;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.15;
      master = ctx.createGain();
      master.gain.value = 0.85;
      master.connect(comp).connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

const last: Record<string, number> = {};
const gate = (k: string, ms: number): boolean => {
  const n = performance.now();
  if (n - (last[k] ?? -1e9) < ms) return false;
  last[k] = n;
  return true;
};

function tone(freq: number, dur: number, type: OscillatorType, vol: number, at = 0, slideTo?: number, lp = 0): void {
  const c = audio();
  if (!c || !master) return;
  const t0 = c.currentTime + at;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  if (lp) {
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = lp;
    o.connect(f).connect(g);
  } else o.connect(g);
  g.connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.03);
}

const buzz = (ms: number | number[]): void => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* 無視 */
  }
};

export const sfx = {
  /** ころがる（低い「ごろっ」と、着いた「こと」） */
  roll(k = 0): void {
    if (!gate('roll', 50)) return;
    tone(150 + k * 14, 0.11, 'sine', 0.12, 0, 80, 700);
    tone(520 + k * 40, 0.04, 'triangle', 0.04, 0.09, 380, 2600);
    buzz(8);
  },
  /** こおりを すべる（上がっていく「すーっ」） */
  slide(): void {
    tone(420, 0.2, 'sine', 0.05, 0.02, 1100, 3000);
  },
  /** ころがれない（ぶつかった「こつ」） */
  bump(): void {
    if (!gate('bump', 120)) return;
    tone(110, 0.09, 'square', 0.05, 0, 70, 500);
    buzz([12, 30, 12]);
  },
  /** ゆかが われて あなになる */
  crack(): void {
    tone(260, 0.2, 'sawtooth', 0.04, 0.06, 90, 900);
    tone(180, 0.12, 'square', 0.03, 0.12, 70, 700);
    buzz(14);
  },
  back(): void {
    if (!gate('back', 30)) return;
    tone(380, 0.06, 'sine', 0.04, 0, 250, 2400);
  },
  hint(): void {
    tone(880, 0.12, 'sine', 0.08, 0, 0, 3000);
    tone(1318.5, 0.2, 'sine', 0.07, 0.1, 0, 3000);
    buzz(10);
  },
  /** もう ゴールに行けない */
  stuck(): void {
    tone(330, 0.16, 'triangle', 0.05, 0.05, 220, 1600);
    tone(262, 0.22, 'triangle', 0.05, 0.2, 165, 1400);
  },
  /** ゴールに ぴたっ（ふたごは 1 つずつ） */
  clear(): void {
    [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => {
      const f = 523.25 * Math.pow(2, s / 12);
      tone(f, 0.5, 'triangle', 0.075, 0.1 + i * 0.1, 0, 3400);
      tone(f * 2, 0.3, 'sine', 0.025, 0.12 + i * 0.1);
    });
    buzz([30, 40, 60]);
  },
};
