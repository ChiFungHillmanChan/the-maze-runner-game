import { CONFIG } from '../config';
import type { MapStage, PlayerRun } from './runnerTypes';
import { LAST_DAY, SPECIALS, hasFlag, isWhole, trustLevel, type PeopleSave } from './state';

// The player's own running (spec §7 beat 5, §8): the day the runner test was passed, the best time on it, and how
// many nights the Chart House map's forecast covers. Passing gives the map at once and makes the player a runner from
// the next day. All of it goes into every dawn save (save v4); a saved block is read leniently, as the people block
// is: a damaged one reads as safe values and never makes the save unreadable (Review Focus 1).

/** The longest test time a saved block keeps as a best, in seconds: ten minutes, far past the test's limit. */
const MAX_BEST = 600;

/** The runner block of a save. */
export interface RunnerSave {
  /** The day the runner test was first passed, null before then. */
  passedOn: number | null;
  /** The best time on the test, in seconds, null before a pass. */
  best: number | null;
  /** How many nights past the coming one the forecast covers: 0, MAP.forecast.pell or MAP.forecast.rescue. */
  forecast: number;
}

/** The runner block a New Game starts with, and a v2 or v3 save migrates to: no pass, no best time, no forecast. */
export function newRunner(): RunnerSave {
  return { passedOn: null, best: null, forecast: 0 };
}

/**
 * A saved runner block, field by field: `passedOn` a whole day 1..LAST_DAY, `best` a finite time in (0, MAX_BEST] s and
 * `forecast` a whole number of nights 0..MAP.forecast.rescue, each else its newRunner() value. Never throws.
 */
export function readRunner(raw: unknown): RunnerSave {
  const out = newRunner();
  if (typeof raw !== 'object' || raw === null) return out;
  const { passedOn, best, forecast } = raw as Partial<Record<keyof RunnerSave, unknown>>;
  if (isWhole(passedOn, 1, LAST_DAY)) out.passedOn = passedOn;
  if (typeof best === 'number' && Number.isFinite(best) && best > 0 && best <= MAX_BEST) out.best = best;
  if (isWhole(forecast, 0, CONFIG.MAP.forecast.rescue)) out.forecast = forecast;
  return out;
}

/** A copy, so a save never moves with the run that made it, and a run never moves the save it started from. */
export function copyRunner(r: RunnerSave): RunnerSave {
  return { passedOn: r.passedOn, best: r.best, forecast: r.forecast };
}

/** A pass on `day` in `seconds`: the first pass day is kept, and the best time is the lower one. */
export function becomeRunner(r: RunnerSave, day: number, seconds: number): void {
  r.passedOn = r.passedOn === null ? day : Math.min(r.passedOn, day);
  r.best = r.best === null ? seconds : Math.min(r.best, seconds);
}

/**
 * Whether the player runs on `day`: 'none' through the pass day, 'first' (Mara's run in zone A) the day after, and
 * 'runs' from then on.
 */
export function runnerStatusOn(r: RunnerSave, day: number): PlayerRun {
  if (r.passedOn === null || day <= r.passedOn) return 'none';
  return day === r.passedOn + 1 ? 'first' : 'runs';
}

/** Whether the player carries a map: from the pass on. */
export function hasMap(r: RunnerSave): boolean {
  return r.passedOn !== null;
}

/** The forecast from Pell or the rescue: the deeper of it and the one already held, so a grant never lowers it. */
export function grantForecast(r: RunnerSave, from: 'pell' | 'rescue'): void {
  r.forecast = Math.max(r.forecast, CONFIG.MAP.forecast[from]);
}

/**
 * The flags the story's rescue sets when it ends without the player bringing Ivo home (`rescue.left`, `rescue.lost`:
 * story/ids' F.left and F.lost, and `rescue.alone`, set when a freed Ivo nobody fetched made his own way back; named
 * here because people code does not import the story, and a test pins them together). Pell's forecast waits on one of
 * them (C15).
 */
const RESCUE_ENDED_WITHOUT_HIM: readonly string[] = ['rescue.left', 'rescue.lost', 'rescue.alone'];

/**
 * Whether Pell gives her forecast on `day`: the player has a map and no forecast as deep as hers, the rescue ended
 * without Ivo home on a day before this one (one he brought home had the rescue's own forecast, and hers never comes
 * ahead of a rescue still to happen; she gives it from the next morning), and Pell's trust is at her special's level.
 */
export function pellForecastDue(r: RunnerSave, people: PeopleSave, day: number): boolean {
  const pell = SPECIALS.pell;
  if (!hasMap(r) || r.forecast >= CONFIG.MAP.forecast.pell) return false;
  if (!RESCUE_ENDED_WITHOUT_HIM.some((flag) => hasFlag(people, flag) && day > people.story.flags[flag])) return false;
  return pell !== null && trustLevel(people.trust.pell) >= pell.level;
}

/** How far the map has reached: 0 without one, 3 once the core door is open, 2 with a forecast, else 1. */
export function mapStage(r: RunnerSave, coreDoorOpen: boolean): MapStage {
  if (!hasMap(r)) return 0;
  if (coreDoorOpen) return 3;
  return r.forecast > 0 ? 2 : 1;
}
