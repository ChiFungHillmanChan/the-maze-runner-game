import { CONFIG } from '../config';
import type { QualitySetting } from '../core/save';

// How much the GPU draws: the graphics tier by device and setting, and the render scale that trims the resolution to
// hold the frame rate. Pure, so it runs in Node; scene.ts applies the result to the renderer.

export type Tier = keyof typeof CONFIG.QUALITY.tiers;

/** Slack on the window's length, so frame times that sum to a hair under it (1/60 s × 120) still close it. */
const WINDOW_SLACK = 1e-6;

/**
 * The tier to draw at. High and Low override; Auto gives high without touch mode (a desktop, as before), medium on a
 * touch screen whose short side is 700 CSS px or more (a tablet), and low on a smaller one (a phone).
 */
export function tierFor(env: { touch: boolean; shortSide: number }, setting: QualitySetting): Tier {
  if (setting !== 'auto') return setting;
  if (!env.touch) return 'high';
  return env.shortSide >= CONFIG.QUALITY.tabletShortSide ? 'medium' : 'low';
}

/** Device pixels per CSS pixel to draw: the screen's own (`dpr`) up to the tier's cap, times the render scale. */
export function pixelRatioFor(dpr: number, tier: Tier, scale: number): number {
  return Math.min(dpr, CONFIG.QUALITY.tiers[tier].cap) * scale;
}

/**
 * The adaptive render scale, minScale..1 of the tier's cap. Fed each played frame's length, it judges every 2 s
 * window by its average frame rate: a slow one (below 45 fps) lowers the scale a step at once, and it rises a step only
 * after two fast windows (above 55 fps) in a row, so a device that can't hold 45 settles rather than flaps.
 */
export class RenderScale {
  scale = 1;
  private seconds = 0;
  private frames = 0;
  /** Fast windows in a row since the last change or the last window that wasn't fast. */
  private fast = 0;

  /** Counts one frame `dt` seconds long; a frame of no time (a paused run) is not counted. True when the scale changed. */
  frame(dt: number): boolean {
    if (!(dt > 0)) return false;
    const Q = CONFIG.QUALITY;
    this.seconds += dt;
    this.frames++;
    if (this.seconds < Q.window - WINDOW_SLACK) return false;
    const fps = this.frames / this.seconds;
    this.seconds = this.frames = 0;
    if (fps < Q.lowFps) {
      this.fast = 0;
      return this.set(this.scale - Q.step);
    }
    if (fps <= Q.highFps) {
      this.fast = 0;
      return false;
    }
    if (++this.fast < 2) return false;
    this.fast = 0;
    return this.set(this.scale + Q.step);
  }

  /** Moves to `to` held to minScale..1, in hundredths (0.8 - 0.1 is 0.7, not 0.7000000000000001); true on a change. */
  private set(to: number): boolean {
    const next = Math.min(1, Math.max(CONFIG.QUALITY.minScale, Math.round(to * 100) / 100));
    if (next === this.scale) return false;
    this.scale = next;
    return true;
  }
}
