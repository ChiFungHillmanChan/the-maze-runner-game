import { RUN_DAYS } from '../core/hours';
import type { NpcId } from '../people/cast';
import { ROSTER_START, onRoster, type RosterSave } from '../people/roster';
import { strikeFlag } from './castLines';
import { absOf, buildTime, todayEvents, type DevSave, type NoteLine } from './devlog';
import { humanityOf, type HumanityStage } from './humanity';
import { tooSoonDue } from './messages';
import { NIGHT_SIX, asksOn, cutStillHas, pickedChoice, type NightSixChoice } from './nightSix';
import { COOP_CAP } from './script/s5';
import { SHIP_NOTES } from './script/s5b';
import { S7 } from './script/s7';
import { AFTER_CHOICE, AFTER_COOP_FIRST, NIGHT_TALK, lastNightLine, type TalkExchange } from './script/s7night';
import type { HeardView } from './heard';

// The last two nights (beta spec §11, beta stage 12), as rules: which builds are held (a held build prints nothing: "no
// build"), where night 6's NEXT line goes, what the dev says in place of the 20:59 build call, night 7's mode after the
// question, Release's first line, the Strike's stand and Shelved's three days. Game applies them (game/lastNights).
// Pure: no DOM, no three.

/** The demo's last night. */
export const NIGHT_SEVEN = RUN_DAYS;

/** Night 7's three ways: the default, and the two the question opens. "Let me go." is White, reached on night 6. */
export type LastMode = 'release' | 'all' | 'coop';

/** Night 7's mode, from the choice pinned on night 6. */
export function lastMode(flags: Readonly<Record<string, number>>): LastMode {
  const c = pickedChoice(flags);
  return c === 'all' || c === 'coop' ? c : 'release';
}

/** A line the dev says: its id (for the Log tab and the once-only check) and its text. */
export interface SaidLine {
  id: string;
  text: string;
}

/** What a build does instead of its usual run: held (no notes, no changes), NEXT moved here, a first line put on top. */
export interface BuildPlan {
  hold?: true;
  next?: boolean;
  first?: NoteLine;
}

/** What the plan is read from. */
export interface LastFacts {
  dev: DevSave;
  flags: Readonly<Record<string, number>>;
  roster: RosterSave;
  /** The v0.2 protagonist's Husk is back (stage 07: rescuedFlag('you')). */
  remyBack: boolean;
  /** Tonight's 21:00 build is stopped by the Strike's stand, or by Shelved's three days. */
  stopped: boolean;
}

/**
 * The plan for build `build` of `day`'s night, or null for the usual. The Strike and Shelved stop 21:00's. On night 6,
 * once the dev asks, 21:00 has no build and NEXT goes on 00:00's (§11.1: builds resume at 00:00). On night 7 after
 * "Everyone, together." or "I want to help you finish it." there is no build all night; otherwise 21:00's first line
 * is `_cut/` emptied, with the count actually in it.
 */
export function buildPlan(day: number, build: 1 | 2 | 3, f: LastFacts): BuildPlan | null {
  if (build === 1 && f.stopped) return { hold: true };
  if (day === NIGHT_SIX && asksOn(f.dev, day)) return build === 1 ? { hold: true } : build === 2 ? { next: true } : null;
  if (day !== NIGHT_SEVEN) return null;
  if (lastMode(f.flags) !== 'release') return { hold: true };
  if (build !== 1) return null;
  return { first: { id: 'ship.notes', text: SHIP_NOTES.replace('{n}', String(cutStillHas(f.roster, f.remyBack))), mine: false } };
}

/** How many items `_cut/` empties at night 7's 21:00 (Release's bar and its last notes). */
export const cutItems = (f: Pick<LastFacts, 'roster' | 'remyBack'>): number => cutStillHas(f.roster, f.remyBack);

/**
 * What the dev says at 20:59 in place of the build call, or null for the usual: night 6's question's intro once they
 * ask; night 7's S7.5 line by stage (k only after "You decide."), Co-Developer's teach (S5.1), or nothing before
 * Everyone's night (its talk opens at 21:00).
 */
export function lastCall(day: number, f: Pick<LastFacts, 'dev' | 'flags'>): SaidLine[] | null {
  if (day === NIGHT_SIX && asksOn(f.dev, day)) return [{ id: 'n6.intro', text: S7['n6.intro'] }];
  if (day !== NIGHT_SEVEN) return null;
  const mode = lastMode(f.flags);
  if (mode === 'all') return [];
  if (mode === 'coop') return [{ id: 'coop.cap', text: COOP_CAP }];
  const h = humanityOf(f.dev), decided = pickedChoice(f.flags) === 'ship';
  const stage: HumanityStage = decided && h.knows ? 'k' : h.stage === 'k' ? 's' : h.stage;
  return [{ id: `n7.${stage}`, text: lastNightLine(stage) }];
}

/** S7.3: the dev's line(s) after `choice` is pinned; Co-Developer's second one only once The First Game was seen. */
export function afterPick(choice: NightSixChoice, firstSeen: boolean): SaidLine[] {
  const out = [{ id: `n6.after.${choice}`, text: AFTER_CHOICE[choice] }];
  if (choice === 'coop' && firstSeen) out.push({ id: 'n6.after.first', text: AFTER_COOP_FIRST });
  return out;
}

// ---- the Strike (§12.4) ----

/** At least this many of the ten, told "Don't move tonight." today, stand at the fire. */
export const STRIKE_NEED = 8;
/** You stand still this many real seconds at the fire once 21:00 comes. */
export const STRIKE_STILL = 3;
/** Within this many metres of the fire's middle counts as at the fire. */
export const STRIKE_REACH = 4.5;

/** Those of the ten on the roster told "Don't move tonight." today: they stand at the fire from dusk. */
export function strikers(flags: Readonly<Record<string, number>>, roster: RosterSave, day: number): NpcId[] {
  return ROSTER_START.filter((id) => onRoster(roster, id) && flags[strikeFlag(id)] === day);
}

/** Whether the Strike stands tonight: enough of the ten told today. */
export const strikeReady = (flags: Readonly<Record<string, number>>, roster: RosterSave, day: number): boolean =>
  strikers(flags, roster, day).length >= STRIKE_NEED;

// ---- Shelved (§12.5) ----

/** Days in a row with no TODO done, mostly in the base, that Shelved needs; the third ends at its 21:00. */
export const AXED_DAYS = 3;
/** "Mostly in the base": at least this share, in percent, of a day's 06:00–21:00. */
export const AXED_BASE_SHARE = 50;

/** The share of `day` spent in the base, as logged at its 21:00 (`inbase`), or null if none was logged. */
export function inBaseShare(d: DevSave, day: number): number | null {
  const e = todayEvents(d, day).filter((x) => x.kind === 'inbase');
  return e.length === 0 ? null : e[e.length - 1]!.n;
}

/**
 * Whether `day`'s 21:00 ends in Shelved: it and the two days before, no TODO done and mostly in the base. `today` is
 * `day`'s share so far when its 21:00 has not logged it yet (the 20:59 call asks; beta 15a).
 */
export function axedDue(d: DevSave, day: number, today: number | null = null): boolean {
  if (day < AXED_DAYS) return false;
  for (let k = day - AXED_DAYS + 1; k <= day; k++) {
    if (todayEvents(d, k).some((e) => e.kind === 'todo')) return false;
    if (((k === day ? today ?? inBaseShare(d, k) : inBaseShare(d, k)) ?? 0) < AXED_BASE_SHARE) return false;
  }
  return true;
}

/**
 * Whether `day`'s 21:00 has no build because the run ends at it, Shelved or Too Soon: the 20:59 build call is not said
 * then (beta 15a). `today` as axedDue's. The Strike is not foretold: it needs you at the fire at 21:00.
 */
export function endsAtBuild(d: DevSave, day: number, today: number | null): boolean {
  const at = buildTime(day, 1);
  return axedDue(d, day, today) || tooSoonDue(d, at - 1, at) !== null;
}

// ---- Everyone's night (§11.2, S7.4) ----

/** The six exchanges open through night 7, in cycle seconds (ctOf): 21:00, then every 80 minutes to 03:40. */
export const TALK_AT: readonly number[] = Object.freeze(NIGHT_TALK.map((_, i) => 660 + i * 25));

/** The last exchange open at `now` (absOf seconds) of night 7, or -1 before the first. */
export function talkOpen(now: number): number {
  let open = -1;
  TALK_AT.forEach((ct, i) => {
    if (now >= absOf(NIGHT_SEVEN, ct)) open = i;
  });
  return open;
}

/** The replies of exchange `x` still worth giving: those whose answer was not heard in this game (story/heard). */
export const openReplies = (x: TalkExchange, heard: HeardView): number[] => [0, 1, 2].filter((i) => !heard.has(x.answers[i]!));

/** The 21:00 of `day`, in absOf seconds. */
export const nightStart = (day: number): number => buildTime(day, 1);
