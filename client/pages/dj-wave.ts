import { $, clock, cssVar, type Scope } from '../lib/dom';
import { player } from '../lib/player';

export type Mix = { id: string; no: string; title: string; audioUrl: string; wave?: string };

/** The stored waveform (migrations/0009, PublicSession.waveform): letters 1-9a-z → loudness 0…1. */
export const levels = (wave = '') => Array.from(wave, (c) => Math.min(1, Math.max(0, (parseInt(c, 36) - 1) / 34)));

/** `n` bars from `src`, each the loudest level in its stretch, so a short peak survives on a narrow screen. */
export function resample(src: number[], n: number) {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * src.length) / n);
    const b = Math.max(a + 1, Math.floor(((i + 1) * src.length) / n));
    let m = 0;
    for (let j = a; j < b && j < src.length; j++) m = Math.max(m, src[j]);
    out.push(m);
  }
  return out;
}

/**
 * The newest mix's real waveform under the console ([data-dj-wave]): it fills as the mix plays, and a click, a
 * drag or the arrow keys jump to that point. Jumping into a mix that isn't loaded yet starts it there.
 */
export function initWave(main: HTMLElement, scope: Scope, mixes: Mix[], start: (m: Mix) => void) {
  const root = $('[data-dj-wave]', main);
  const mix = mixes.find((m) => m.id === root?.dataset.djWave);
  const track = root && $('[data-wave-track]', root);
  const canvas = root && $<HTMLCanvasElement>('[data-wave-canvas]', root);
  const timeEl = root && $('[data-wave-time]', root);
  if (!root || !mix?.wave || !track || !canvas || !timeEl) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const data = levels(mix.wave);
  // the server's estimate (the session's duration) until the audio itself says
  const fallback = Number(track.getAttribute('aria-valuemax')) || 0;
  const size = { w: 0, h: 0 };
  let frac = 0; // played, 0…1
  let hover = -1; // mouse over the waveform, 0…1
  let drag: { id: number; at: number } | null = null;
  let pending: number | null = null; // where to jump once the mix has loaded
  let colors = { on: '', off: '', hover: '' };
  const recolor = () => (colors = { on: cssVar('--fg'), off: cssVar('--line-2'), hover: cssVar('--fg-3') });
  recolor();

  const draw = () => {
    const { w, h } = size;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    const pitch = w < 560 ? 3 : 4; // one bar + its gap, in CSS px
    const n = Math.max(24, Math.floor(w / pitch));
    const bars = resample(data, n);
    const shown = drag ? drag.at : frac;
    for (let i = 0; i < n; i++) {
      const at = (i + 0.5) / n;
      const bh = Math.max(2, Math.round((0.1 + bars[i] * 0.9) * h));
      ctx.fillStyle = at <= shown ? colors.on : hover >= 0 && at <= hover ? colors.hover : colors.off;
      ctx.fillRect(Math.round((i * w) / n), Math.round((h - bh) / 2), pitch - 1, bh);
    }
  };

  const ro = new ResizeObserver(() => {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(2, devicePixelRatio || 1);
    size.w = r.width;
    size.h = r.height;
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  });
  ro.observe(canvas);
  scope.add(() => ro.disconnect());
  scope.on(window, 'themechange', () => (recolor(), draw()));
  scope.on(matchMedia('(prefers-color-scheme: light)'), 'change', () => (recolor(), draw()));

  const mine = () => player.state().source?.id === mix.id;
  const duration = () => (mine() && player.state().duration) || fallback;
  const now = () => (mine() ? player.state().time : 0);

  const paintTime = (t: number) => {
    const d = duration();
    timeEl.textContent = clock(t);
    track.setAttribute('aria-valuemax', String(Math.round(d) || 100));
    track.setAttribute('aria-valuenow', String(Math.round(t)));
    track.setAttribute('aria-valuetext', d ? `${clock(t)} of ${clock(d)}` : clock(t));
  };

  scope.add(
    player.subscribe((ps) => {
      const on = ps.source?.id === mix.id;
      if (on && pending !== null && ps.duration) {
        player.seek(pending);
        pending = null;
      }
      root.dataset.state = on ? ps.status : 'idle';
      frac = on && ps.duration ? Math.min(1, ps.time / ps.duration) : 0;
      if (!drag) paintTime(on ? ps.time : 0);
      draw();
    }) as () => void,
  );

  /** Jumps to `f` (0…1). The mouse also plays (as on SoundCloud); the keyboard only moves, unless nothing is loaded. */
  const jump = (f: number, play: boolean) => {
    f = Math.min(0.995, Math.max(0, f));
    const ps = player.state();
    if (mine() && ps.status !== 'error' && ps.duration) {
      player.seek(f);
      if (play && ps.status === 'paused') player.toggle();
    } else {
      pending = f;
      start(mix);
    }
  };

  const at = (e: PointerEvent) => {
    const r = track.getBoundingClientRect();
    return r.width ? Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) : 0;
  };
  scope.on(track, 'pointerdown', (e: PointerEvent) => {
    if (e.button !== 0) return;
    drag = { id: e.pointerId, at: at(e) };
    track.setPointerCapture(e.pointerId);
    paintTime(drag.at * duration());
    draw();
  });
  scope.on(track, 'pointermove', (e: PointerEvent) => {
    if (drag?.id === e.pointerId) {
      drag.at = at(e);
      paintTime(drag.at * duration());
    } else if (e.pointerType === 'mouse') hover = at(e);
    draw();
  });
  scope.on(track, 'pointerup', (e: PointerEvent) => {
    if (drag?.id !== e.pointerId) return;
    const f = drag.at;
    drag = null;
    jump(f, true);
    draw();
  });
  scope.on(track, 'pointercancel', () => {
    drag = null;
    paintTime(now());
    draw();
  });
  scope.on(track, 'pointerleave', () => {
    hover = -1;
    draw();
  });

  const STEPS: Record<string, number> = { ArrowRight: 10, ArrowUp: 10, ArrowLeft: -10, ArrowDown: -10, PageUp: 60, PageDown: -60 };
  scope.on(track, 'keydown', (e: KeyboardEvent) => {
    const d = duration();
    let f: number | null = null;
    if (e.key in STEPS && d) f = (now() + STEPS[e.key]) / d;
    else if (e.key === 'Home') f = 0;
    else if (e.key === 'End') f = 1;
    else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      const ps = player.state();
      if (mine() && ps.status !== 'error') player.toggle();
      else start(mix);
      return;
    }
    if (f === null) return;
    e.preventDefault();
    jump(f, false);
  });
}
