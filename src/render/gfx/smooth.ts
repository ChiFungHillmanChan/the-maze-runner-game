import { CONFIG } from '../../config';
import { RenderScale } from '../quality';
import { levelsOf, type GraphicsValues, type SettingKey } from './settings';

// Keeping it smooth while playing (design 6.5). Resolution goes first, by RenderScale; once it is at its floor and the
// game is still slow, effects come down one step at a time. Pure, so it runs in Node. The controller owns an instance,
// applies each step on top of the player's saved values for the session only, and tells the player.

/** The order effects come down: soft corner shadows, shadows, grass, detail distance, glow and colour, fog and smoke. */
export const STEP_ORDER: readonly SettingKey[] = ['ao', 'shadows', 'grass', 'detail', 'glow', 'fx'];

// At high callback cost prefer settings that reduce scene work over full-screen pixel effects.
const BUSY_ORDER: readonly SettingKey[] = ['detail', 'shadows', 'grass'];

/**
 * The level one below `key`'s now, by the settings' own order (settings.ts levelsOf), or undefined when it has none to
 * give: shadows stop at low (off is the player's to choose).
 */
function lowered(v: GraphicsValues, key: SettingKey): GraphicsValues[SettingKey] | undefined {
  const levels = levelsOf(key);
  if (levels === undefined) return undefined;
  const i = levels.indexOf(v[key]);
  return i > (key === 'shadows' ? 1 : 0) ? levels[i - 1] : undefined;
}

/** The next step down: the first setting in STEP_ORDER that is shown, not blocked and has a level below, one level. Null when none. */
export function nextStep(
  v: GraphicsValues,
  blocked: ReadonlySet<SettingKey>,
  available: ReadonlySet<SettingKey>,
  order = STEP_ORDER,
  failed?: ReadonlySet<SettingKey>,
): { key: SettingKey; to: GraphicsValues[SettingKey] } | null {
  for (const key of order) {
    if (blocked.has(key) || failed?.has(key) || !available.has(key)) continue;
    const to = lowered(v, key);
    if (to !== undefined) return { key, to };
  }
  return null;
}

/** How far dynamic resolution may lower the scale under the slider's: 0.3, so from 100 % it stops at 0.7 (design §6.5.1). */
const ROOM = 1 - CONFIG.QUALITY.minScale;
/** The slider's own bottom: no scale goes under 50 %. */
const LOWEST = 0.5;

/**
 * The lowest render scale for `v` (R17b). With dynamic resolution on, ROOM under the slider's scale, in 0.05 steps and
 * never under 50 %, so every slider setting but 50 % leaves it room; off, the slider's scale itself. The slider's scale
 * is always the top (R17a).
 */
export function scaleFloor(v: Pick<GraphicsValues, 'dynamicRes' | 'resScale'>): number {
  if (!v.dynamicRes) return v.resScale;
  return Math.min(v.resScale, Math.max(LOWEST, Math.round((v.resScale - ROOM) * 20) / 20));
}

/** Slow windows in a row at the floor that call for a step. */
const SLOW_WINDOWS = 2;

/** A frame longer than this many seconds is a tab switch, a debugger pause or a stall, not play: it is not counted at all. */
const STALL = 1;

/** A frame this many times the window's mean frame time is a hitch (a GC pause, a texture upload), not the pace. */
const HITCH = 4;

/**
 * Resolution first, then effects. A RenderScale does the resolution; this watches its windows. A step comes when the
 * scale is at its floor or held with high callback cost, and two windows in a row ran slow, with the setting on. The count then
 * starts again. The first window after a step settles and counts for nothing (it holds the step's own cost: a render
 * target made anew, shaders compiled); the second checks it: if that is not at least minGain faster than the slow
 * window behind the step, the game is at a cap lowering cannot beat (iOS Low Power, Energy Saver), so the step is
 * undone. A busy main thread can try a different setting next. A check window with a hitch in it (a frame over HITCH times its mean) is
 * skipped once per step, and the next window checks instead. A frame over a second is never counted (STALL). With dynamic resolution on, the scale's own hold usually finds such a cap before it reaches the floor.
 * Effects are never raised here.
 */
export class KeepSmooth {
  private readonly rs: RenderScale;
  /** The scale at which no more resolution can be given up: scaleFloor. */
  private readonly floor: number;
  /** Below this frame rate a window is slow: 45, or 25 at a 30 fps limit. */
  private readonly lowFps: number;
  /** Slow windows in a row at the floor since the last step. */
  private slow = 0;
  /** The step taken last, until a window has judged it. */
  private stepKey: SettingKey | null = null;
  /** Whether the window that settles after that step is still to close. */
  private settling = false;
  /** Whether a check window with a hitch in it has been skipped for that step: only one is. */
  private skipped = false;
  /** The longest frame fed in since the window last closed, in seconds. */
  private longest = 0;
  /** The frame rate of the slow window behind that step. */
  private stepFrom = 0;
  /** A cap with low callback cost. No more trials unless the main thread becomes busy. */
  private stopped = false;
  private readonly failed = new Set<SettingKey>();

  constructor(v: GraphicsValues) {
    const limited = v.fpsLimit === 30;
    this.floor = scaleFloor(v);
    this.lowFps = limited ? 25 : CONFIG.QUALITY.lowFps;
    this.rs = new RenderScale({
      minScale: this.floor,
      maxScale: v.resScale, // the slider is the most it draws, with dynamic resolution on or off (R17a)
      lowFps: this.lowFps,
      highFps: limited ? 28 : CONFIG.QUALITY.highFps,
    });
  }

  /**
   * The player took `key`'s last step back (Undo, or a change by hand): if it is still unjudged, forget it, so no window
   * judges a step that is no longer there and nothing is stopped. Other keys' pending steps are left alone.
   */
  forget(key: SettingKey): void {
    if (this.stepKey !== key) return;
    this.stepKey = null;
    this.settling = false;
    this.skipped = false;
  }

  /** The key of the step still settling or being checked, or null: it is null again once the step is judged (kept or undone) or forgotten. */
  get pending(): SettingKey | null {
    return this.stepKey;
  }

  /** The render scale to draw at now. */
  get scale(): number {
    return this.rs.scale;
  }

  /**
   * Counts one played frame `dt` seconds long, `v` being the values in force now (steps already taken included; it is
   * not changed). A new scale, a step down, an undo of the last step, or null; null allocates nothing.
   */
  frame(
    dt: number,
    v: GraphicsValues,
    blocked: ReadonlySet<SettingKey>,
    available: ReadonlySet<SettingKey>,
    workMs?: number,
  ): { kind: 'scale'; scale: number } | { kind: 'step'; key: SettingKey; to: GraphicsValues[SettingKey] } | { kind: 'undo'; key: SettingKey } | null {
    if (dt > STALL) return null;
    const rs = this.rs;
    const windows = rs.windows;
    const atFloor = rs.scale <= this.floor; // where this window was judged, before it could move the scale
    if (dt > this.longest) this.longest = dt;
    const moved = rs.frame(dt, workMs);
    if (rs.windows === windows) return null; // no window closed
    const fps = rs.lastFps as number;
    const hitch = this.longest * fps > HITCH; // longest > HITCH × the mean frame time, 1 / fps
    this.longest = 0;

    const key = this.stepKey;
    if (key !== null) {
      if (this.settling) {
        this.settling = false;
        this.slow = 0;
        return moved ? { kind: 'scale', scale: rs.scale } : null;
      }
      if (hitch && !this.skipped) {
        this.skipped = true; // like the settle window: not judged, not counted
        this.slow = 0;
        return moved ? { kind: 'scale', scale: rs.scale } : null;
      }
      this.stepKey = null;
      if (fps < this.stepFrom * (1 + CONFIG.QUALITY.minGain)) {
        this.failed.add(key);
        this.stopped = true;
        this.slow = 0;
        return { kind: 'undo', key };
      }
    }
    if (moved) {
      this.slow = 0;
      return { kind: 'scale', scale: rs.scale };
    }
    if ((!atFloor && !rs.isHeld) || ((rs.isHeld || this.stopped) && !rs.lastBusy) || fps >= this.lowFps) {
      this.slow = 0;
      return null;
    }
    if (++this.slow < SLOW_WINDOWS || !v.autoSmooth) return null;
    const step = nextStep(v, blocked, available, rs.lastBusy ? BUSY_ORDER : STEP_ORDER, this.failed);
    if (step === null) {
      this.slow = SLOW_WINDOWS;
      return null;
    }
    this.slow = 0;
    this.stepKey = step.key;
    this.settling = true;
    this.skipped = false;
    this.stepFrom = fps;
    return { kind: 'step', key: step.key, to: step.to };
  }
}
