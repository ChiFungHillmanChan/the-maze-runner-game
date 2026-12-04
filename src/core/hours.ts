import { CONFIG } from '../config';
import { PHASE_LENGTH, type Phase, type TimePoint } from './clock';

// The dev's day on the maze's clock (beta spec §2): each phase keeps its length and maps onto its hours. Day 06:00–18:00,
// dusk 18:00–21:00, night 21:00–05:00, dawn 05:00–06:00. The night runs through the three builds (CONFIG.WAVE_TIMES), so
// a build always reads 21:00, 00:00 or 03:00 on the clock: the night is linear between those anchors. Pure.

/** A run is seven days: night 7 is the demo deadline (spec §2, §11). */
export const RUN_DAYS = 7;

/** Minutes in a day. */
const DAY_MINUTES = 24 * 60;

/** The clock at each phase's start, in minutes since midnight. */
const PHASE_START: Readonly<Record<Phase, number>> = { day: 6 * 60, dusk: 18 * 60, night: 21 * 60, dawn: 5 * 60 };
/** Each phase's span on the clock, in minutes. */
const PHASE_SPAN: Readonly<Record<Phase, number>> = { day: 12 * 60, dusk: 3 * 60, night: 8 * 60, dawn: 60 };

/** The three builds' clock times (21:00, 00:00, 03:00), in minutes since 21:00. */
const BUILD_OFFSETS = [0, 3 * 60, 6 * 60] as const;

/** The night's anchors: (night t, minutes since 21:00), from the builds to the dawn. */
function nightAnchors(): [number, number][] {
  const out: [number, number][] = CONFIG.WAVE_TIMES.map((t, i) => [t, BUILD_OFFSETS[i] ?? 0]);
  out.push([PHASE_LENGTH.night, PHASE_SPAN.night]);
  return out;
}

/** Minutes since 21:00 at night `t`: linear between the anchors. */
function nightMinutes(t: number): number {
  const a = nightAnchors();
  for (let i = 1; i < a.length; i++) {
    const [t0, m0] = a[i - 1]!, [t1, m1] = a[i]!;
    if (t <= t1 || i === a.length - 1) return m0 + ((t - t0) / (t1 - t0)) * (m1 - m0);
  }
  return 0;
}

/** Night t at `m` minutes since 21:00: the inverse of nightMinutes. */
function nightT(m: number): number {
  const a = nightAnchors();
  for (let i = 1; i < a.length; i++) {
    const [t0, m0] = a[i - 1]!, [t1, m1] = a[i]!;
    if (m <= m1 || i === a.length - 1) return t0 + ((m - m0) / (m1 - m0)) * (t1 - t0);
  }
  return 0;
}

/** The clock at `tp`, in minutes since midnight, 0 up to (not including) 1440. */
export function hourOf(tp: TimePoint): number {
  const into = tp.phase === 'night' ? nightMinutes(tp.t) : (tp.t / PHASE_LENGTH[tp.phase]) * PHASE_SPAN[tp.phase];
  return (((PHASE_START[tp.phase] + into) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** `minutes` since midnight as `HH:MM`, the minutes rounded down. */
export function formatClock(minutes: number): string {
  const m = Math.floor(minutes + 1e-6);
  return `${pad2(Math.floor(m / 60) % 24)}:${pad2(m % 60)}`;
}

/** The clock at `tp` as `HH:MM` (the HUD's, §17.2). */
export function clockLabel(tp: TimePoint): string {
  return formatClock(hourOf(tp));
}

/** `HH:MM` as minutes since midnight, or null when it is not a time of day. */
export function parseClock(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

/**
 * The time point of clock time `hhmm` in cycle `day`. A cycle runs 06:00 → 18:00 → 21:00 → 05:00 → 06:00, so 21:00 to
 * 05:00 are that day's night (after midnight too) and 05:00 to 06:00 its dawn, which comes after its night. Throws a
 * RangeError for a string that is not `HH:MM`.
 */
export function tpAt(day: number, hhmm: string): TimePoint {
  const m = parseClock(hhmm);
  if (m === null) throw new RangeError(`"${hhmm}" is not a time of day`);
  const rel = (p: Phase): number => (m - PHASE_START[p] + DAY_MINUTES) % DAY_MINUTES;
  for (const phase of ['day', 'dusk', 'dawn'] as const) {
    const r = rel(phase);
    if (r < PHASE_SPAN[phase]) return { day, phase, t: (r / PHASE_SPAN[phase]) * PHASE_LENGTH[phase] };
  }
  return { day, phase: 'night', t: nightT(rel('night')) };
}

/** A build: its night, its wave (1 at 21:00, 2 at 00:00, 3 at 03:00) and its clock time. */
export interface Build {
  day: number;
  wave: 1 | 2 | 3;
  /** The build's clock time, `HH:MM`. */
  label: string;
  /** Real seconds from the time point asked about to the build (the clock runs one second a second). */
  inSeconds: number;
}

/** Seconds from `tp` to the end of its phase, then through every phase after it up to (not including) `to`'s phase start. */
function secondsTo(tp: TimePoint, to: { day: number; t: number }): number {
  if (tp.phase === 'night' && tp.day === to.day) return to.t - tp.t;
  // To night `to.day` from earlier: the rest of this phase, then whole phases until that night.
  const order: Phase[] = ['day', 'dusk', 'night', 'dawn'];
  let s = PHASE_LENGTH[tp.phase] - tp.t;
  let day = tp.day, i = order.indexOf(tp.phase);
  for (;;) {
    if (order[i] === 'dawn') day += 1;
    i = (i + 1) % order.length;
    if (order[i] === 'night' && day === to.day) return s + to.t;
    s += PHASE_LENGTH[order[i]!];
  }
}

/**
 * The next build after `tp` (strictly later: a build at `tp` itself is under way, not next). From a day, a dusk or a
 * dawn it is a night's 21:00; within a night, the next of its three; after its 03:00, the next night's 21:00.
 */
export function nextBuild(tp: TimePoint): Build {
  const waves = CONFIG.WAVE_TIMES;
  let day = tp.day, wave: 1 | 2 | 3 = 1;
  if (tp.phase === 'night') {
    const i = waves.findIndex((at) => at > tp.t);
    if (i >= 0) wave = (i + 1) as 1 | 2 | 3;
    else day += 1;
  } else if (tp.phase === 'dawn') day += 1; // dawn ends its cycle: the next night is the next day's
  const t = waves[wave - 1]!;
  return { day, wave, label: formatClock((PHASE_START.night + BUILD_OFFSETS[wave - 1]!) % DAY_MINUTES), inSeconds: secondsTo(tp, { day, t }) };
}

/** The build under way at `tp` (its wall slide, CONFIG.SHIFT_DURATION s from its wave), or null. */
export function buildUnderWay(tp: TimePoint): 1 | 2 | 3 | null {
  if (tp.phase !== 'night') return null;
  const i = CONFIG.WAVE_TIMES.findIndex((at) => tp.t >= at && tp.t < at + CONFIG.SHIFT_DURATION);
  return i >= 0 ? ((i + 1) as 1 | 2 | 3) : null;
}
