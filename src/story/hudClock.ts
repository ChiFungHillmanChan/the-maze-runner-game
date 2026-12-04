import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { RUN_DAYS, buildUnderWay, clockLabel, hourOf, nextBuild } from '../core/hours';
import { tr } from '../core/i18n';
import { S18V } from './script/s18v';

// The HUD clock (beta spec §17.2): `DAY 3 · 19:42` with a thin bar across the day to the next build, and under it
// `next build 21:00 · 1:12` (real seconds). The three builds are ticks on the night part of the bar, 03:00's pink; night
// 7's 21:00 tick reads `release`. During a build the line reads `building…` and the bar runs the build's 10 s. Pure: the
// view a frame's clock time makes; ui/hud draws it, writing only what changed.

/** A tick on the bar: where (0 at 06:00 to 1 at the next 06:00), pink (03:00), and a label (night 7's `release`). */
export interface HudTick {
  at: number;
  pink: boolean;
  label: string | null;
}

export interface HudClockView {
  /** `DAY 3 · 19:42`: the HUD's day (a dawn reads as the coming day) and the clock. */
  head: string;
  /** `next build 21:00 · 1:12`, `building…`, or null while the story holds the night. */
  line: string | null;
  /** How far through the day the clock is (06:00 to 06:00), or how far through its 10 s the build under way is. */
  fill: number;
  /** True while a build is under way: the bar runs the build. */
  building: boolean;
  /** The three builds, 21:00, 00:00 and 03:00. */
  ticks: readonly HudTick[];
  /** The line in the warning colour: at dusk (the next build within three hours) and during a build. */
  warn: boolean;
}

const DAY_MIN = 24 * 60;
const MORNING = 6 * 60;
/** A clock time (minutes since midnight) as a place on the bar. */
const barAt = (minutes: number): number => (((minutes - MORNING) % DAY_MIN) + DAY_MIN) % DAY_MIN / DAY_MIN;
const BUILD_MINUTES = [21 * 60, 0, 3 * 60] as const;

/** Whole seconds as `M:SS`. */
export const mss = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

const fill = (template: string, values: Readonly<Record<string, string | number>>): string =>
  template.replace(/\{([a-z:]+)\}/g, (m, k: string) => (Object.hasOwn(values, k) ? String(values[k]) : m));

const ticksOf = (last: boolean): readonly HudTick[] =>
  Object.freeze(BUILD_MINUTES.map((m, i) => Object.freeze({ at: barAt(m), pink: i === 2, label: i === 0 && last ? tr(S18V['hud.release']) : null })));
const TICKS = ticksOf(false), LAST_TICKS = ticksOf(true);

/** The ticks of the HUD's day `day`: the release on the last night. */
export function hudTicks(day: number): readonly HudTick[] {
  return day === RUN_DAYS ? LAST_TICKS : TICKS;
}

/** The HUD clock at `tp`. `held`: the story holds the night (the line hides). */
export function hudClock(tp: TimePoint, held = false): HudClockView {
  const day = tp.phase === 'dawn' ? tp.day + 1 : tp.day;
  const head = fill(tr(S18V['hud.clock']), { day, time: clockLabel(tp) });
  const ticks = hudTicks(day);
  const wave = buildUnderWay(tp);
  if (wave !== null) {
    const p = (tp.t - CONFIG.WAVE_TIMES[wave - 1]!) / CONFIG.SHIFT_DURATION;
    return { head, line: tr(S18V['hud.building']), fill: Math.min(1, Math.max(0, p)), building: true, ticks, warn: true };
  }
  const at = barAt(hourOf(tp));
  if (held) return { head, line: null, fill: at, building: false, ticks, warn: false };
  const next = nextBuild(tp);
  // A hair under, so a whole second in floating point is not read as the next one up (ui/clockText's rule).
  const s = Math.max(0, Math.ceil(next.inSeconds - 1e-6));
  return { head, line: fill(tr(S18V['hud.next']), { time: next.label, 'mm:ss': mss(s) }), fill: at, building: false, ticks, warn: tp.phase === 'dusk' };
}
