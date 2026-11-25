import { CONFIG } from '../config';
import type { QualitySetting } from '../core/save';

// How much the GPU draws: the graphics tier by device and setting, and the render scale that trims the resolution to
// hold the frame rate. Pure, so it runs in Node; scene.ts applies the result to the renderer.

export type Tier = keyof typeof CONFIG.QUALITY.tiers;

/** Slack on the window's length, so frame times that sum to a hair under it (1/60 s × 120) still close it. */
const WINDOW_SLACK = 1e-6;

/**
 * The tier for a device and setting. High and Low override; Auto gives high without touch mode (a desktop, as before),
 * medium on a touch screen whose short side is 700 CSS px or more (a tablet), and low on a smaller one (a phone).
 */
export function tierFor(env: { touch: boolean; shortSide: number }, setting: QualitySetting): Tier {
  if (!env.touch) return settingTier('high', setting);
  return settingTier(env.shortSide >= CONFIG.QUALITY.tabletShortSide ? 'medium' : 'low', setting);
}

/**
 * The tier a run draws at: High and Low as set, and Auto the tier this device got at load (`auto`, tierFor's Auto
 * then). Touch mode coming on later turns on the touch controls but is no input here, so it never moves the tier.
 */
export function settingTier(auto: Tier, setting: QualitySetting): Tier {
  return setting === 'auto' ? auto : setting;
}

/** Device pixels per CSS pixel to draw: the screen's own (`dpr`) up to the tier's cap, times the render scale. */
export function pixelRatioFor(dpr: number, tier: Tier, scale: number): number {
  return Math.min(dpr, CONFIG.QUALITY.tiers[tier].cap) * scale;
}

/** A scale in whole hundredths (0.8 - 0.1 is 0.7, not 0.7000000000000001). */
const hundredths = (x: number): number => Math.round(x * 100) / 100;

/**
 * The adaptive render scale, minScale..1 of the tier's cap. Fed each played frame's length, it judges every 2 s
 * window by its average frame rate:
 * - a slow window (below 45 fps) lowers the scale a step at once;
 * - two fast windows in a row (above 55 fps) raise it a step, but never to a scale that was reached by a raise and
 *   then ran slow: that one is the ceiling for the rest of the run, so a vsync cliff costs one try, not a loop;
 * - a step down is checked on the next window: if that is not at least 10% faster than the slow one, lowering does
 *   not help (a frame-rate cap such as iOS Low Power's 30 fps), so the step is undone and the scale holds from then on.
 * A frame counts for at most CONFIG.QUALITY.maxFrame, so a hitch is one slow frame, not a slow window. What it learns
 * (the ceiling, the hold, a step awaiting its check) is about one tier: a change of tier starts it afresh (setTier).
 */
export class RenderScale {
  scale = 1;
  private seconds = 0;
  private frames = 0;
  /** Fast windows in a row since the last change or the last window that wasn't fast. */
  private fast = 0;
  /** No raise reaches this or above: a scale a raise led to that then ran slow. */
  private ceiling = Infinity;
  /** Whether the scale now came from a raise. */
  private raised = false;
  /** After a step down, the frame rate of the slow window behind it, until the next window is judged against it. */
  private stepFrom: number | null = null;
  /** A step down that did not help was undone: the scale holds for the rest of the run. */
  private held = false;
  /** The tier the scale trims, as setTier last named it; null before the first. */
  private tier: Tier | null = null;

  /**
   * Names the tier the run draws at; call it every frame. A change of tier mid-run (the Graphics setting) starts the
   * scale afresh, at 1 with nothing learnt, since a ceiling or a hold found at one tier says nothing about another.
   * True when it did; the first tier named is no change.
   */
  setTier(tier: Tier): boolean {
    const changed = this.tier !== null && tier !== this.tier;
    this.tier = tier;
    if (!changed) return false;
    this.scale = 1;
    this.seconds = this.frames = this.fast = 0;
    this.ceiling = Infinity;
    this.raised = this.held = false;
    this.stepFrom = null;
    return true;
  }

  /**
   * Counts one frame `dt` seconds long, but for no more than maxFrame; a frame of no time (a paused run) is not
   * counted. True when the scale changed.
   */
  frame(dt: number): boolean {
    if (this.held || !(dt > 0)) return false;
    this.seconds += Math.min(dt, CONFIG.QUALITY.maxFrame);
    this.frames++;
    if (this.seconds < CONFIG.QUALITY.window - WINDOW_SLACK) return false;
    const fps = this.frames / this.seconds;
    this.seconds = this.frames = 0;
    return this.judge(fps);
  }

  /** One window's verdict; true when the scale changed. */
  private judge(fps: number): boolean {
    const Q = CONFIG.QUALITY;
    const stepFrom = this.stepFrom;
    this.stepFrom = null;
    if (stepFrom !== null && fps < stepFrom * (1 + Q.minGain)) {
      this.held = true;
      return this.moveTo(this.scale + Q.step);
    }
    if (fps < Q.lowFps) {
      this.fast = 0;
      if (this.raised) this.ceiling = Math.min(this.ceiling, this.scale);
      if (!this.moveTo(this.scale - Q.step)) return false; // at the floor already
      this.raised = false;
      this.stepFrom = fps;
      return true;
    }
    if (fps <= Q.highFps) {
      this.fast = 0;
      return false;
    }
    if (++this.fast < 2) return false;
    this.fast = 0;
    if (hundredths(this.scale + Q.step) >= this.ceiling || !this.moveTo(this.scale + Q.step)) return false;
    this.raised = true;
    return true;
  }

  /** Moves to `to` held to minScale..1, in hundredths; true on a change. */
  private moveTo(to: number): boolean {
    const next = Math.min(1, Math.max(CONFIG.QUALITY.minScale, hundredths(to)));
    if (next === this.scale) return false;
    this.scale = next;
    return true;
  }
}
