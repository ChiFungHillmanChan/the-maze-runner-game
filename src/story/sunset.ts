import type { TimePoint } from '../core/clock';
import type { DevSave, LogEntry, PatchNote } from './devlog';
import { patchLine, type PatchHandler } from './patches';

// The sunset (beta spec §9.4, Sunset §12): at dusk, still for 30 real seconds facing west, at one spot. On a wall top
// that is the Sunset route: the same high spot seven dusks in a row (days 1 to 7), with no walking on the tops that day
// (a walk is a `climb`, which gets patched), and the dev leaves a bench there from the third. Each sunset is P19 and
// +2 Humanity (story/humanity), on the ground too. Pure: the climb beat steps the watch and logs it.

export const SUNSET = Object.freeze({
  /** Real seconds still. */
  still: 30,
  /** Facing within this of due west. */
  cone: Math.PI / 4,
  /** A drift of this much from where the watch began starts it again. */
  drift: 0.35,
  /** The run of dusks the bench comes at, and Sunset's. */
  bench: 3,
  days: 7,
});

/** Due west, as a yaw (0 faces north, -z; west is -x). */
export const WEST = -Math.PI / 2;

/** A spot as the log keeps it: where, to 2 m. */
export function spotOf(x: number, z: number): string {
  return `${2 * Math.round(x / 2)},${2 * Math.round(z / 2)}`;
}

/** A spot's place again, from its subject. */
export function spotXZ(spot: string): { x: number; z: number } | null {
  const m = /^(-?\d+),(-?\d+)$/.exec(spot);
  return m ? { x: Number(m[1]), z: Number(m[2]) } : null;
}

export interface SunsetWatch {
  held: number;
  x: number;
  z: number;
  /** The day the last sunset was logged: one a day. */
  logged: number;
}

export const newWatch = (): SunsetWatch => ({ held: 0, x: 0, z: 0, logged: 0 });

const off = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/**
 * One step of the watch (`dt` real seconds): at dusk, facing west and still, the seconds add up; anything else starts
 * them again. True on the step they reach SUNSET.still (once a day): the caller logs the sunset at (x, z).
 */
export function watchSunset(w: SunsetWatch, tp: TimePoint, x: number, z: number, yaw: number, dt: number): boolean {
  if (tp.phase !== 'dusk' || w.logged === tp.day || off(yaw, WEST) > SUNSET.cone) {
    w.held = 0;
    return false;
  }
  if (w.held === 0 || Math.hypot(x - w.x, z - w.z) > SUNSET.drift) {
    w.x = x;
    w.z = z;
    w.held = 0;
  }
  w.held += dt;
  if (w.held < SUNSET.still) return false;
  w.logged = tp.day;
  w.held = 0;
  return true;
}

/** This pass's entries of day `day`. */
const ofDay = (dev: Pick<DevSave, 'log' | 'pass'>, day: number): LogEntry[] => dev.log.filter((e) => e.p === dev.pass && e.day === day);

/**
 * The run of dusks at `spot` up to day `day`: each day back from it with a sunset there on a top and no walk on the
 * tops (`climb`), until a day without. Days before day 1 do not count.
 */
export function sunsetRun(dev: Pick<DevSave, 'log' | 'pass'>, day: number, spot: string): number {
  let n = 0;
  for (let d = day; d >= 1; d--) {
    const es = ofDay(dev, d);
    if (es.some((e) => e.kind === 'climb') || !es.some((e) => e.kind === 'sunset' && e.place === 'top' && e.subject === spot)) break;
    n++;
  }
  return n;
}

/**
 * P19's handler (§4.2: "Sat on a wall top at sunset, no walking: nothing; day 3 on, a bench appears there"): at the
 * first build after a sunset on a top whose run has reached SUNSET.bench, the one line `patch.bench`, changing
 * `bench:<spot>`; never again this pass. Registered on the dev log's registry (game/betaLog) by Game.
 */
export const benchHandler: PatchHandler = (ctx) => {
  if (benchGiven(ctx)) return [];
  const e = ctx.span.filter((k) => k.kind === 'sunset' && k.place === 'top' && k.subject !== undefined).pop();
  if (!e || sunsetRun(ctx.dev, e.day, e.subject!) < SUNSET.bench) return [];
  return [patchLine('patch.bench', {}, { rule: 'P19', changed: [`bench:${e.subject}`] })];
};

/** Whether the bench has been given (a P19 line in the notes): once a pass. */
export function benchGiven(dev: { readonly notes: readonly PatchNote[] }): boolean {
  return dev.notes.some((n) => n.lines.some((l) => l.rule === 'P19'));
}

/**
 * Whether today's dusk says `dusk.sunset3` in place of `dusk.sunset` (DevVoice.duskExtra, S4): a sunset on a top today
 * whose run has reached SUNSET.bench, with no bench given yet this pass (no P19 line in the notes). The 18:00 reading
 * comes before a dusk's sunset is logged, so it is the climb beat that says it, as the third sunset is logged (beta
 * 15a); this stays for a sunset logged before the reading.
 */
export function sunsetThirdToday(dev: Pick<DevSave, 'log' | 'pass' | 'notes'>, day: number): boolean {
  if (benchGiven(dev)) return false;
  return ofDay(dev, day).some((e) => e.kind === 'sunset' && e.place === 'top' && e.subject !== undefined && sunsetRun(dev, day, e.subject) >= SUNSET.bench);
}

/** Where the bench went: the spot of this pass's last sunset on a top whose run reached SUNSET.bench, or null. */
export function benchSpot(dev: Pick<DevSave, 'log' | 'pass'>): { x: number; z: number } | null {
  for (let i = dev.log.length - 1; i >= 0; i--) {
    const e = dev.log[i];
    if (e.p === dev.pass && e.kind === 'sunset' && e.place === 'top' && e.subject && sunsetRun(dev, e.day, e.subject) >= SUNSET.bench) return spotXZ(e.subject);
  }
  return null;
}
