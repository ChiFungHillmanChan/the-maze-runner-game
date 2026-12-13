import { fill } from '../core/i18n';
import type { GraphicsController } from '../render/gfx/controller';
import { downloadText } from './menus';

export const profileRequested = (search: string): boolean => new URLSearchParams(search).get('profile') === '1';

export interface FrameReading {
  seconds: number;
  callbacks: number;
  draws: number;
  callbackHz: number;
  fps: number;
  p95Ms: number;
  p99Ms: number;
  worstMs: number;
  slow50: number;
  busyPercent: number;
  drawMs: number;
  otherMs: number;
  calls: number;
  triangles: number;
}

const round = (value: number): number => Math.round(value * 100) / 100;

/** Equal intervals of active play. Only completed draws count as frames or contribute WebGL counters.
 * A small histogram gives nearest-rank percentiles in whole ms, bounded at 1 second. Worst is uncapped. */
export class FrameStats {
  private readonly intervals = new Uint32Array(1001);
  private last = -1;
  private elapsed = 0;
  private callbacks = 0;
  private pendingCallbacks = 0;
  private pendingWork = 0;
  private draws = 0;
  private work = 0;
  private drawing = 0;
  private calls = 0;
  private triangles = 0;
  private worst = 0;
  private slow = 0;

  constructor(private readonly periodMs: number) {}

  /** Discard the gap across a pause, tab switch or context loss. Resume at the first new draw. */
  pause(): void {
    this.last = -1;
    this.pendingCallbacks = this.pendingWork = 0;
  }

  /** One animation callback. drawMs is null on a skipped draw, workMs includes simulation and rendering. */
  record(now: number, workMs: number, drawMs: number | null, render: { calls: number; triangles: number }): FrameReading | null {
    if (this.last < 0) {
      if (drawMs !== null) this.last = now;
      return null;
    }
    this.pendingCallbacks++;
    this.pendingWork += workMs;
    if (drawMs === null) return null;
    this.callbacks += this.pendingCallbacks;
    this.work += this.pendingWork;
    this.pendingCallbacks = this.pendingWork = 0;
    const dt = now - this.last;
    this.last = now;
    this.elapsed += dt;
    this.draws++;
    this.drawing += drawMs;
    this.calls += render.calls;
    this.triangles += render.triangles;
    this.intervals[Math.min(1000, Math.round(dt))]++;
    this.worst = Math.max(this.worst, dt);
    if (dt >= 50 - 1e-6) this.slow++;
    if (this.elapsed < this.periodMs - 1e-6) return null;
    const seconds = this.elapsed / 1000;
    const result = {
      seconds: round(seconds), draws: this.draws, callbacks: this.callbacks,
      fps: round(this.draws / seconds), callbackHz: round(this.callbacks / seconds),
      p95Ms: this.percentile(0.95), p99Ms: this.percentile(0.99), worstMs: round(this.worst), slow50: this.slow,
      busyPercent: round(100 * this.work / this.elapsed),
      drawMs: round(this.drawing / this.draws), otherMs: round((this.work - this.drawing) / this.draws),
      calls: Math.round(this.calls / this.draws), triangles: Math.round(this.triangles / this.draws),
    };
    this.intervals.fill(0);
    this.elapsed = this.callbacks = this.draws = this.work = this.drawing = 0;
    this.calls = this.triangles = this.worst = this.slow = 0;
    return result;
  }

  private percentile(p: number): number {
    let left = Math.ceil(this.draws * p);
    for (let ms = 0; ms < this.intervals.length; ms++) {
      left -= this.intervals[ms];
      if (left <= 0) return ms;
    }
    return 0;
  }
}

const HISTORY = 360; // 30 minutes at five seconds per sample

/** Opt-in only. No polling loop, network requests, player identifiers or access to saved games. */
export class ProfilePanel {
  private readonly text: HTMLElement;
  private readonly save: HTMLButtonElement;
  private readonly samples: FrameReading[] = [];
  private seconds = 0;
  private firstFps: number | null = null;

  constructor(root: HTMLElement, private readonly stats: FrameStats) {
    const doc = root.ownerDocument;
    this.text = Object.assign(doc.createElement('div'), { className: 'frame-profile', textContent: 'Measuring…' });
    this.save = Object.assign(doc.createElement('button'), {
      className: 'frame-profile-save menu-button', type: 'button', hidden: true, textContent: 'Download profile',
    });
    this.save.addEventListener('click', () => {
      downloadText(doc, 'unsupervised-performance.json', JSON.stringify({
        version: 1, seconds: round(this.seconds), firstFps: this.firstFps, samples: this.samples,
      }, null, 2));
    });
    root.append(this.text, this.save);
    doc.addEventListener('visibilitychange', this.interrupt);
  }

  private readonly interrupt = (): void => this.stats.pause();

  /** Only the pause screen has a free pointer, and the button must never intercept play. */
  paused(open: boolean): void {
    this.save.hidden = !open || this.samples.length === 0;
  }

  sample(s: FrameReading, graphics: GraphicsController, canvas: HTMLCanvasElement, touch: boolean, phase: string): void {
    this.seconds += s.seconds;
    this.firstFps ??= s.fps;
    const scale = Math.round(graphics.scale * 100);
    const delta = round(s.fps - this.firstFps);
    const row = {
      ...s, atSeconds: round(this.seconds), deltaFps: delta, phase, touch, width: canvas.width, height: canvas.height,
      preset: graphics.presetInForce(), choice: graphics.settings.choice, scalePercent: scale,
      fpsLimit: graphics.effective().fpsLimit, lowered: graphics.lowered(),
    };
    if (this.samples.length >= HISTORY) this.samples.shift();
    this.samples.push(row);
    // The page translator retains the English text so it can switch language even while sampling is paused.
    this.text.textContent = fill(
      '{seconds}s · {fps} fps ({change}) · {hz} rAF/s\np95 {ms} ms · {busy}% busy · {scale}% res',
      {
        seconds: Math.round(this.seconds), fps: s.fps.toFixed(1), change: (delta > 0 ? '+' : '') + delta.toFixed(1),
        hz: Math.round(s.callbackHz), ms: s.p95Ms, busy: Math.round(s.busyPercent), scale,
      },
    );
  }

  dispose(): void {
    this.text.ownerDocument.removeEventListener('visibilitychange', this.interrupt);
    this.text.remove();
    this.save.remove();
  }
}
