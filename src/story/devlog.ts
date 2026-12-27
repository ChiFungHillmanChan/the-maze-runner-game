import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { LAST_DAY } from '../people/state';

// The dev log (beta spec §4): what the player did, as the dev reads it, half a day late. Every action of §4.2, §6, the
// S4.0 priority list and the S16 meta reactions appends an entry (day, time, kind, subject, place, n). The log is the
// dev's memory, not the maze's: a rollback never clears it (§7.2), Back to Day 1 keeps it (a new pass), and only a
// reinstall starts a new one. It rides on the run's save as one block, the DevSave, with the patch notes printed this
// pass and the night's "patched tonight" set (story/patches), and the Humanity base (story/humanity derives the rest
// from the log). Pure: time comes in as data.

/** Seconds of one cycle: day 600, dusk 60, night 150, dawn 15 (825). */
export const CYCLE = CONFIG.DAY + CONFIG.DUSK + CONFIG.NIGHT + CONFIG.DAWN;
/** Where each phase starts, in cycle seconds. */
export const PHASE_START: Readonly<Record<TimePoint['phase'], number>> = Object.freeze({
  day: 0, dusk: CONFIG.DAY, night: CONFIG.DAY + CONFIG.DUSK, dawn: CONFIG.DAY + CONFIG.DUSK + CONFIG.NIGHT,
});
/** 12:30, the start of lunch (§2: day s 325), in cycle seconds: the morning is 06:00 up to it. */
export const LUNCH_START = (CONFIG.DAY / 12) * 6.5;

/** The most entries a log keeps: far past a seven-day run. A full log takes no more (the dev stopped reading). */
export const MAX_LOG = 4000;
/** The most patch notes a pass keeps: three builds a night, far past a run's nights. */
export const MAX_NOTES = 300;
/** The largest count one entry holds. */
export const MAX_N = 1_000_000;
/** The most ids the tonight set holds. */
const MAX_TONIGHT = 64;
/** The most lines one patch note holds, and the longest a line's text may be. */
const MAX_LINES = 40;
const MAX_LINE_TEXT = 160;
/** A subject or a place: printable ASCII, 1 to 40 characters (an id, a zone's name, a cell). */
const LABEL = /^[\x20-\x7e]{1,40}$/;
/** A script id (S17) or a tonight id: lower-case letters, digits, dots, underscores, colons and dashes. */
const NOTE_ID = /^[a-z0-9_.:-]{1,60}$/;
/** A tonight id: a NOTE_ID that may hold capitals too, as an outer wall's top id does (`wall:b123N`, story/tops). */
const TONIGHT_ID = /^[a-zA-Z0-9_.:-]{1,60}$/;
const RULE_ID = /^P(?:[1-9]|1\d|2[0-6])$/;

/** Which table a kind serves: the patch table (§4.2), Humanity (§6), the dev's lines (S3, S4.0), the meta reactions (S16), the dev's own. */
export type LogGroup = 'patch' | 'humanity' | 'lines' | 'meta' | 'dev';

export interface KindDef {
  readonly group: LogGroup;
  /** Repeats in a row (same pass, day, part of day, subject and place) add to one entry's n instead of a new entry. */
  readonly merge?: true;
  /**
   * With `merge`: every one of the day (same pass and day, subject and place) adds to the day's one entry, whatever was
   * logged between and at whatever part of the day (the jumps: never one by one).
   */
  readonly daily?: true;
  /** What the entry means, with what its subject, place and n hold. */
  readonly about: string;
}

const kind = (group: LogGroup, about: string, merge: boolean | 'daily' = false): KindDef =>
  Object.freeze(merge === 'daily' ? { group, about, merge: true as const, daily: true as const } : merge ? { group, about, merge: true as const } : { group, about });

/**
 * Every kind of entry. The patch table's rows (P1–P20), §6's Humanity rows, the S4.0 and S3.2 reactions and the S16
 * meta reactions each read one or more of them; later stages log the ones their systems see (logEvent, game/betaLog).
 */
export const LOG_KINDS = Object.freeze({
  // §4.2, the patch table
  ignored: kind('patch', 'P21 (S19.2): the dev gave up on a TODO the bot ignored. subject: the TODO id.'),
  setpiece: kind('patch', 'P22–P26 (S20): an act at a set piece. subject: the piece; place: the act (right, press, lap3, landed, desk, …).'),
  climb: kind('patch', 'P1: climbed a finished wall and walked on its top or crossed it. subject: the stretch; place: its zone.'),
  texture: kind('patch', 'P2: climbed a white-model stretch. subject: the stretch; place: its zone.'),
  shortcut: kind('patch', 'P3: took a shortcut (three of the same in a day seal it). subject: the shortcut; place: its zone.'),
  talk: kind('patch', 'P4, P5, §6: an interaction with someone (a talk opened, a duty worked beside them). subject: their id.', true),
  hithusk: kind('patch', 'P6: hit or burned a Husk. subject: its owner; place: hit or burn.'),
  sleep: kind('patch', 'P7: asleep (the bedroll at night, or by day: beta 15d). n: the game seconds asleep; place: base or out.', true),
  door: kind('patch', 'P8: used the door tool. subject: the wall it opened.'),
  vault: kind('patch', 'P9: entered a vault. subject: the vault (0 or 1).'),
  breakdoor: kind('patch', "P10: broke someone's house door. subject: the owner; place: the piece."),
  truck: kind('patch', 'P11: drove the truck into a wall.', true),
  crash: kind('patch', 'P12: crashed the game by stacking the 50th item on one tile. place: the tile.'),
  chain1: kind('patch', 'P13: cut the lift chain.'),
  chain2: kind('patch', 'P14: cut the thick chain.'),
  shaft: kind('patch', 'P15: climbed the lift shaft.'),
  glass: kind('patch', 'P16: broke the fire-axe glass.'),
  rescue: kind('patch', 'P17: rescued a Husk. subject: its owner; place: roster or reserve.'),
  delete: kind('patch', 'P18: deleted a name with the delete tool. subject: whose.'),
  sunset: kind('patch', 'P19, §6: sat or stood still at sunset for 30 real seconds. subject: the spot; place: top or ground.'),
  stack: kind('patch', 'P20: stacked items on one tile. n: the items on it now; place: the tile.'),
  // §6, Humanity
  callright: kind('humanity', "§6: called a Husk by its right name. subject: its owner."),
  callwrong: kind('humanity', 'S4.0: called a Husk by a wrong name. subject: its owner.'),
  lead: kind('humanity', '§6: led a chasing Husk away from a person (story/lead). subject: the person.'),
  refuse_cut: kind('humanity', '§6: refused the day-6 cut ("Don\'t" on the roster).'),
  message: kind('humanity', '§5, §6: left a message on the board. subject: human, out, who, walls or thanks.'),
  strike: kind('humanity', '§6: organised a strike (the Strike ending).'),
  cutdown: kind('humanity', '§6, S4.0, S3.2: went down into _cut/.'),
  room: kind('humanity', '§6: placed something in your room. subject: the thing.'),
  awake: kind('humanity', '§6: stayed awake all night, 21:00 to 06:00 (logged at its dawn).'),
  walkback: kind('humanity', '§6: turned round in a corridor and walked back 3+ cells. n: the cells.'),
  todo_fast: kind('humanity', '§6: finished a TODO by the shortest route without stopping. subject: the TODO.'),
  // S4.0, the dev's dusk reactions
  todo: kind('lines', 'S4.0, §5: finished a TODO. subject: its id.'),
  caught: kind('lines', 'S4.0, §7.3: caught (rolled back). subject: the Husk\'s owner, or other (the truck\'s trap).'),
  fell: kind('lines', 'S4.0, §9.1: fell more than 10 m.'),
  gray: kind('lines', 'S4.0: came back from outside the outer wall.'),
  console: kind('lines', 'S4.0: stood at the console by day.'),
  inbase: kind('lines', "§12.5 Shelved: the day's share in the base, 06:00 to 21:00, logged at its 21:00 (beta stage 12). n: percent."),
  // The live dev (2026-12-05): the jump, on the ground or the tops; one entry a day, n the count.
  jump: kind('lines', 'Live: jumped (Space), on the ground or a top. n: the jumps that day.', 'daily'),
  jumpgap: kind('lines', 'Live: a jump on the tops landed on another top. n: the gaps that day.', 'daily'),
  // S3.2, the dev's lunch reactions
  maze: kind('lines', 'S3.2: went out of the base into the maze.'),
  walk: kind('lines', 'S4.2: walked in the maze. n: the cells walked that day.', 'daily'),
  wall: kind('lines', 'S3.2: started climbing a wall (any surface). subject: the site.'),
  note: kind('lines', "S22: read a note on a wall of the maze. subject: the note's id; place: the cell it hangs in, for good."),
  axe: kind('lines', 'S3.2: picked up an axe. subject: bram or cass.'),
  // S16, the meta reactions
  pause: kind('meta', 'S16: paused the game.', true),
  gfx_down: kind('meta', 'S16: lowered the graphics preset.'),
  gfx_up: kind('meta', 'S16: raised the graphics preset.'),
  view_first: kind('meta', 'S16: switched to first person.'),
  view_third: kind('meta', 'S16: switched to third person.'),
  journal: kind('meta', 'S16: opened the journal.', true),
  quit: kind('meta', 'S16: quit and came back (a Continue).'),
  map: kind('meta', 'S16: opened the map.', true),
  touch: kind('meta', 'S16: playing on a touch screen.'),
  fullscreen: kind('meta', 'S16: toggled fullscreen.', true),
  // the dev's own
  said: kind('dev', 'The dev said a line (stage 03): subject: its script id. For once-per-run lines and pools.'),
} satisfies Record<string, KindDef>);

export type LogKind = keyof typeof LOG_KINDS;
export const isLogKind = (k: unknown): k is LogKind => typeof k === 'string' && Object.hasOwn(LOG_KINDS, k);

/** One entry of the dev log. */
export interface LogEntry {
  /** The pass of the run it was written in: 0, then one more at each Back to Day 1 (day1Dev). */
  p: number;
  /** The clock's day (tp.day: the dawn belongs to the cycle whose night it ends). */
  day: number;
  /** When in that day, in cycle seconds (ctOf): 0 at 06:00, 600 at 18:00, 660 at 21:00, 810 at 05:00. */
  tp: number;
  kind: LogKind;
  subject?: string;
  place?: string;
  /** How many (merged repeats), or what the kind measures (seconds asleep, items on a tile). At least 1. */
  n: number;
}

/** One line of printed patch notes (story/patches): its S17 id, its text as printed, its rule, and whether you caused it. */
export interface NoteLine {
  id: string;
  text: string;
  /** Caused by the player: the slip underlines it in pink (§17.3). */
  mine: boolean;
  rule?: string;
}

/** The patch notes of one build: `Patch 0.{day}.{build}`. */
export interface PatchNote {
  day: number;
  build: 1 | 2 | 3;
  lines: NoteLine[];
}

/** The ids of what the dev changed in one night's builds (story/patches): the 03:00 rule's list (§7.1). */
export interface Tonight {
  day: number;
  ids: string[];
}

/** The dev's memory, the save's `dev` block. */
export interface DevSave {
  v: 1;
  /** Back to Day 1 restarts so far: the log's entries carry it, and a day's selectors read only this pass's. */
  pass: number;
  /** Humanity's start: 0, or 5 in the run after Too Soon (story/humanity). */
  base: number;
  log: LogEntry[];
  /** This pass's patch notes, oldest first, one per (day, build). */
  notes: PatchNote[];
  tonight: Tonight | null;
}

/** A new memory: an empty log, Humanity from `base`. */
export function newDev(base = 0): DevSave {
  return { v: 1, pass: 0, base, log: [], notes: [], tonight: null };
}

/** A deep copy: the save never moves with the run that reads it. */
export function copyDev(d: DevSave): DevSave {
  return {
    v: 1, pass: d.pass, base: d.base,
    log: d.log.map((e) => ({ ...e })),
    notes: d.notes.map((n) => ({ day: n.day, build: n.build, lines: n.lines.map((l) => ({ ...l })) })),
    tonight: d.tonight && { day: d.tonight.day, ids: [...d.tonight.ids] },
  };
}

/** The memory Back to Day 1 hands on: the same log and Humanity, a new pass, no notes (the world starts again). */
export function day1Dev(d: DevSave): DevSave {
  return { ...copyDev(d), pass: d.pass + 1, notes: [], tonight: null };
}

const isWhole = (x: unknown, min: number, max: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max;
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function readEntry(raw: unknown): LogEntry | null {
  if (!isObject(raw)) return null;
  const { p, day, tp, kind: k, subject, place, n } = raw;
  if (!isWhole(p, 0, 999) || !isWhole(day, 1, LAST_DAY) || typeof tp !== 'number' || !(tp >= 0 && tp <= CYCLE) || !isLogKind(k)) return null;
  if (!isWhole(n, 1, MAX_N)) return null;
  const e: LogEntry = { p, day, tp, kind: k, n };
  if (subject !== undefined) {
    if (typeof subject !== 'string' || !LABEL.test(subject)) return null;
    e.subject = subject;
  }
  if (place !== undefined) {
    if (typeof place !== 'string' || !LABEL.test(place)) return null;
    e.place = place;
  }
  return e;
}

function readNote(raw: unknown): PatchNote | null {
  if (!isObject(raw)) return null;
  const { day, build, lines } = raw;
  if (!isWhole(day, 1, LAST_DAY) || (build !== 1 && build !== 2 && build !== 3) || !Array.isArray(lines) || lines.length > MAX_LINES) return null;
  const out: NoteLine[] = [];
  for (const l of lines) {
    if (!isObject(l)) return null;
    const { id, text, mine, rule } = l;
    if (typeof id !== 'string' || !NOTE_ID.test(id) || typeof text !== 'string' || text.length > MAX_LINE_TEXT || typeof mine !== 'boolean') return null;
    if (rule !== undefined && (typeof rule !== 'string' || !RULE_ID.test(rule))) return null;
    out.push(rule === undefined ? { id, text, mine } : { id, text, mine, rule });
  }
  return { day, build, lines: out };
}

function readTonight(raw: unknown): Tonight | null {
  if (!isObject(raw)) return null;
  const { day, ids } = raw;
  if (!isWhole(day, 1, LAST_DAY) || !Array.isArray(ids)) return null;
  return { day, ids: ids.filter((i): i is string => typeof i === 'string' && TONIGHT_ID.test(i)).slice(0, MAX_TONIGHT) };
}

/**
 * A saved memory, never null: anything that is not an object reads as newDev(). Each part that is damaged takes its
 * default on its own: a bad entry or note is dropped (an entry of a kind this version does not know too), at most
 * MAX_LOG entries and MAX_NOTES notes are read, the pass and the base are whole numbers (else 0), and the tonight set is
 * a day with good ids or nothing. Only named fields are read.
 */
export function readDev(raw: unknown): DevSave {
  const out = newDev();
  if (!isObject(raw)) return out;
  const { pass, base, log, notes, tonight } = raw;
  if (isWhole(pass, 0, 999)) out.pass = pass;
  if (isWhole(base, 0, 999)) out.base = base;
  if (Array.isArray(log)) {
    for (const r of log) {
      if (out.log.length >= MAX_LOG) break;
      const e = readEntry(r);
      if (e) out.log.push(e);
    }
  }
  if (Array.isArray(notes)) {
    for (const r of notes) {
      if (out.notes.length >= MAX_NOTES) break;
      const n = readNote(r);
      if (n) out.notes.push(n);
    }
  }
  out.tonight = readTonight(tonight);
  return out;
}

/**
 * Each log's change count (perf, 2026-12-17): appendEntry bumps it on every change it makes, a merge into an older entry's
 * n included, so a reader that walks the whole log every frame (story/humanity's humanityOf, story/messages'
 * messagesLeft: up to MAX_LOG entries, several times a frame) can keep its answer until the log changes. Kept beside
 * the log, not in it, so the save's JSON is unchanged; a log read back (readDev) or copied (copyDev) is a new array,
 * and starts from 0.
 */
const logRevs = new WeakMap<readonly LogEntry[], number>();

/** How many changes appendEntry has made to `log`: with its length, the key a cache of anything read off it keeps. */
export function logRev(log: readonly LogEntry[]): number {
  return logRevs.get(log) ?? 0;
}

const bumpRev = (log: readonly LogEntry[]): void => void logRevs.set(log, logRev(log) + 1);

/** `tp` in cycle seconds: 0 at the day's start (06:00), CYCLE at the end of its dawn. */
export function ctOf(tp: TimePoint): number {
  return PHASE_START[tp.phase] + tp.t;
}

/** Seconds from day 1's 06:00 to cycle second `ct` of `day`: one count across days, for windows. */
export function absOf(day: number, ct: number): number {
  return (day - 1) * CYCLE + ct;
}

/** When build `build` (1 at 21:00, 2 at 00:00, 3 at 03:00) of day `day`'s night comes, in absOf seconds. */
export function buildTime(day: number, build: 1 | 2 | 3): number {
  return absOf(day, PHASE_START.night + CONFIG.WAVE_TIMES[build - 1]);
}

/** Which part of the day cycle second `ct` is in, for merging: the morning, the afternoon, the dusk, the night and dawn. */
function partOf(ct: number): number {
  return ct < LUNCH_START ? 0 : ct < PHASE_START.dusk ? 1 : ct < PHASE_START.night ? 2 : 3;
}

/**
 * Appends `e` to the log: added to the last entry's n when its kind merges and that entry is the same pass, day, part
 * of the day, kind, subject and place (a `daily` kind's: any entry of its pass and day with that subject and place);
 * else a new entry, unless the log is full (MAX_LOG). False when nothing was kept. A subject or place that is not 1 to
 * 40 printable characters is a bug: it throws, as a bad flag name does.
 */
export function appendEntry(d: DevSave, e: LogEntry): boolean {
  if (e.subject !== undefined && !LABEL.test(e.subject)) throw new RangeError(`not a log subject: ${JSON.stringify(e.subject)}`);
  if (e.place !== undefined && !LABEL.test(e.place)) throw new RangeError(`not a log place: ${JSON.stringify(e.place)}`);
  const n = Math.max(1, Math.min(MAX_N, Math.round(e.n)));
  const def = LOG_KINDS[e.kind] as KindDef;
  if (def.daily === true) {
    // The day's one entry: back through this pass's day (the log is in time order) for one of the same subject and place.
    for (let i = d.log.length - 1; i >= 0; i--) {
      const x = d.log[i];
      if (x.p !== e.p || x.day !== e.day) break;
      if (x.kind === e.kind && x.subject === e.subject && x.place === e.place) {
        x.n = Math.min(MAX_N, x.n + n);
        bumpRev(d.log);
        return true;
      }
    }
  }
  const last = d.log[d.log.length - 1];
  const merges = def.merge === true;
  if (
    merges && last && last.p === e.p && last.day === e.day && last.kind === e.kind && last.subject === e.subject && last.place === e.place &&
    partOf(last.tp) === partOf(e.tp)
  ) {
    last.n = Math.min(MAX_N, last.n + n);
    bumpRev(d.log);
    return true;
  }
  if (d.log.length >= MAX_LOG) return false;
  const entry: LogEntry = { p: e.p, day: e.day, tp: e.tp, kind: e.kind, n };
  if (e.subject !== undefined) entry.subject = e.subject;
  if (e.place !== undefined) entry.place = e.place;
  d.log.push(entry);
  bumpRev(d.log);
  return true;
}

/** An entry of this pass at `tp`. */
export function entryAt(d: Pick<DevSave, 'pass'>, tp: TimePoint, k: LogKind, subject?: string, place?: string, n = 1): LogEntry {
  const e: LogEntry = { p: d.pass, day: tp.day, tp: ctOf(tp), kind: k, n };
  if (subject !== undefined) e.subject = subject;
  if (place !== undefined) e.place = place;
  return e;
}

/** This pass's entries from absOf second `from` up to (not at) `to`, in the order they were written. */
export function entriesBetween(d: DevSave, from: number, to: number): LogEntry[] {
  return d.log.filter((e) => e.p === d.pass && absOf(e.day, e.tp) >= from && absOf(e.day, e.tp) < to);
}

/** This pass's entries of day `day` (its morning to its dawn), in the order they were written. */
export function todayEvents(d: DevSave, day: number): LogEntry[] {
  return d.log.filter((e) => e.p === d.pass && e.day === day);
}

/** The n's of `entries` summed, of kind `k` (and of `subject`, when given). */
export function countKind(entries: readonly LogEntry[], k: LogKind, subject?: string): number {
  let s = 0;
  for (const e of entries) if (e.kind === k && (subject === undefined || e.subject === subject)) s += e.n;
  return s;
}

/** The n's of `entries` summed per kind: the kinds with none are absent. */
export function countsByKind(entries: readonly LogEntry[]): Partial<Record<LogKind, number>> {
  const out: Partial<Record<LogKind, number>> = {};
  for (const e of entries) out[e.kind] = (out[e.kind] ?? 0) + e.n;
  return out;
}

/** Counts per kind on day `day` of this pass. */
export function countsOn(d: DevSave, day: number): Partial<Record<LogKind, number>> {
  return countsByKind(todayEvents(d, day));
}

/** The n's of `entries` of kind `k` summed per subject (entries with none are left out). */
export function bySubject(entries: readonly LogEntry[], k: LogKind): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of entries) if (e.kind === k && e.subject !== undefined) out[e.subject] = (out[e.subject] ?? 0) + e.n;
  return out;
}

/** The player's interactions with `id` on day `day` of this pass (§7.5: each talk counts 1). */
export function interactionsOn(d: DevSave, id: string, day: number): number {
  return countKind(todayEvents(d, day), 'talk', id);
}

/** The player's interactions on day `day` of this pass, per person (only those with any). */
export function interactionsByPerson(d: DevSave, day: number): Record<string, number> {
  return bySubject(todayEvents(d, day), 'talk');
}

/** The player's interactions with `id` this pass, all days. */
export function interactionsTotal(d: DevSave, id: string): number {
  return countKind(d.log.filter((e) => e.p === d.pass), 'talk', id);
}

/** The days from 1 up to (not including) `before` on which this pass logged no TODO done (Shelved, dusk.todo_none). */
export function zeroTodoDays(d: DevSave, before: number): number[] {
  const done = new Set(d.log.filter((e) => e.p === d.pass && e.kind === 'todo').map((e) => e.day));
  const out: number[] = [];
  for (let day = 1; day < before; day++) if (!done.has(day)) out.push(day);
  return out;
}

/** Whether the dev has said line `id` this run (a `said` entry, any pass). */
export function saidBefore(d: DevSave, id: string): boolean {
  return d.log.some((e) => e.kind === 'said' && e.subject === id);
}

/** The share of a cycle asleep in the base that counts as "most of the day" (P7, dusk.sleep). */
export const SLEEP_SHARE = 0.6;
/** The interactions with one person in a day that count as "many" (P4, dusk.talkmany). */
export const TALK_MANY = 10;
/** The same shortcut this many times in a window seals it (P3, dusk.shortcut). */
export const SHORTCUT_SEALS = 3;
/** Items on one tile that the dev notices (P20, dusk.stack). */
export const STACK_NOTICED = 10;
/** A day with nothing on the list done, and what it was spent on instead (dusk.talks, .longwalk, .jumps): the people talked to, the maze's cells walked, the jumps. */
export const TALKS_ROUND = 3;
export const LONG_WALK = 150;
export const JUMPS_NOTICED = 15;

/** Whether `entries` hold SLEEP_SHARE of a cycle asleep in the base (P7). */
export function sleptMost(entries: readonly LogEntry[]): boolean {
  let s = 0;
  for (const e of entries) if (e.kind === 'sleep' && e.place === 'base') s += e.n;
  return s >= SLEEP_SHARE * CYCLE;
}

/** The subject of `entries`' kind `k` with the largest count, at least `atLeast`: the first written wins a tie. */
export function topSubject(entries: readonly LogEntry[], k: LogKind, atLeast: number): { subject: string; n: number } | null {
  let best: { subject: string; n: number } | null = null;
  for (const [subject, n] of Object.entries(bySubject(entries, k))) if (n >= atLeast && (!best || n > best.n)) best = { subject, n };
  return best;
}

/** The S4.0 priority (highest first): which event the dev's dusk lines react to (stage 03). Script ids are `dusk.<id>`. */
export const DUSK_PRIORITY = [
  'rescue', 'delete', 'cutdown_first', 'swap_console_seen', 'chain2', 'chain1', 'glass', 'shaft', 'door', 'gray_return', 'climb',
  'sunset', 'stack', 'callright', 'callwrong', 'caught', 'fell', 'vault', 'breakdoor', 'truck', 'hithusk', 'shortcut', 'texture',
  'talkmany', 'room', 'walkback', 'sleep', 'todo_fast', 'talks', 'longwalk', 'jumps', 'todo_none', 'none',
] as const;
export type DuskReaction = (typeof DUSK_PRIORITY)[number];

/** A reaction that applies, with what its line fills in: {person} or {husk} (subject), {n}. */
export interface Reaction<Id extends string> {
  id: Id;
  subject?: string;
  n?: number;
}

/** The last entry of kind `k` in `entries` as a reaction `id`, with the kind's count as n; null with none. */
function lastOf<Id extends string>(entries: readonly LogEntry[], k: LogKind, id: Id): Reaction<Id> | null {
  let last: LogEntry | null = null;
  for (const e of entries) if (e.kind === k) last = e;
  if (!last) return null;
  const r: Reaction<Id> = { id, n: countKind(entries, k) };
  if (last.subject !== undefined) r.subject = last.subject;
  return r;
}

/** The kind each plain S4.0 reaction reads: its last entry in the window. */
const DUSK_KIND: Partial<Record<DuskReaction, LogKind>> = {
  rescue: 'rescue', delete: 'delete', swap_console_seen: 'console', chain2: 'chain2', chain1: 'chain1', glass: 'glass', shaft: 'shaft',
  door: 'door', gray_return: 'gray', climb: 'climb', sunset: 'sunset', callright: 'callright', callwrong: 'callwrong', caught: 'caught',
  fell: 'fell', vault: 'vault', breakdoor: 'breakdoor', truck: 'truck', hithusk: 'hithusk', texture: 'texture', room: 'room',
  walkback: 'walkback', todo_fast: 'todo_fast',
};

const atLeast = (id: DuskReaction, n: number, least: number): Reaction<DuskReaction> | null => (n >= least ? { id, n } : null);

/** What the log holds that the player did not do: the dev's own, the settings', and the day's sums. */
const isDeed = (e: LogEntry): boolean => {
  const { group } = LOG_KINDS[e.kind];
  return group !== 'dev' && group !== 'meta' && e.kind !== 'ignored' && e.kind !== 'inbase' && e.kind !== 'awake';
};

/**
 * Every S4.0 reaction this pass's log from absOf `from` up to `to` supports, highest priority first, each with its
 * fills; `none` alone when nothing does. The dev's dusk plays up to two (stage 03). cutdown_first is the first time
 * ever in `_cut/` (any pass); stack wants STACK_NOTICED on a tile; shortcut the same one SHORTCUT_SEALS times; talkmany
 * TALK_MANY with one person (the most); sleep SLEEP_SHARE of a cycle asleep in the base. With no TODO done: talks,
 * longwalk and jumps name what the day went on, and todo_none is only for a day the player did nothing at all.
 */
export function duskReactions(d: DevSave, from: number, to: number): Reaction<DuskReaction>[] {
  const w = entriesBetween(d, from, to);
  const out: Reaction<DuskReaction>[] = [];
  for (const id of DUSK_PRIORITY) {
    const k = DUSK_KIND[id];
    let r: Reaction<DuskReaction> | null = null;
    if (k) r = lastOf(w, k, id);
    else if (id === 'cutdown_first') {
      const first = d.log.find((e) => e.kind === 'cutdown');
      r = first && w.includes(first) ? { id } : null;
    } else if (id === 'stack') {
      const top = w.filter((e) => e.kind === 'stack').reduce<LogEntry | null>((a, e) => (!a || e.n > a.n ? e : a), null);
      r = top && top.n >= STACK_NOTICED ? { id, n: top.n, ...(top.place === undefined ? {} : { subject: top.place }) } : null;
    } else if (id === 'shortcut') {
      const top = topSubject(w, 'shortcut', SHORTCUT_SEALS);
      r = top && { id, subject: top.subject, n: top.n };
    } else if (id === 'talkmany') {
      const top = topSubject(w, 'talk', TALK_MANY);
      r = top && { id, subject: top.subject, n: top.n };
    } else if (id === 'sleep') r = sleptMost(w) ? { id } : null;
    else if (countKind(w, 'todo') > 0) r = null;
    else if (id === 'talks') r = atLeast(id, Object.keys(bySubject(w, 'talk')).length, TALKS_ROUND);
    else if (id === 'longwalk') r = atLeast(id, countKind(w, 'walk'), LONG_WALK);
    else if (id === 'jumps') r = atLeast(id, countKind(w, 'jump'), JUMPS_NOTICED);
    else if (id === 'todo_none') r = w.some(isDeed) ? null : { id };
    if (r) out.push(r);
  }
  return out.length > 0 ? out : [{ id: 'none' }];
}

/** The S3.2 morning reactions, highest first (the S4.0 order of what each reads). Script ids are `lunch.<id>`. */
export const LUNCH_PRIORITY = ['cut', 'axe', 'wall', 'talk', 'room', 'sleep', 'out', 'base', 'none'] as const;
export type LunchReaction = (typeof LUNCH_PRIORITY)[number];
/** Interactions with one person in a morning that the dev's lunch notices (lunch.talk). */
export const TALK_MORNING = 3;

/**
 * The S3.2 reactions day `day`'s morning (06:00 to 12:30, this pass) supports, highest first: cut (in `_cut/`), axe,
 * wall (a climb begun or done, a sunset on a top), talk (TALK_MORNING with one person, the most), room, sleep (half the
 * morning asleep), out (into the maze), base (a morning with entries, none of them out); `none` alone for a morning
 * with no entries at all.
 */
export function lunchReactions(d: DevSave, day: number): Reaction<LunchReaction>[] {
  const w = entriesBetween(d, absOf(day, 0), absOf(day, LUNCH_START));
  if (w.length === 0) return [{ id: 'none' }];
  const out: Reaction<LunchReaction>[] = [];
  const has = (...ks: LogKind[]): boolean => w.some((e) => ks.includes(e.kind));
  if (has('cutdown')) out.push({ id: 'cut' });
  const axe = lastOf(w, 'axe', 'axe' as const);
  if (axe) out.push(axe);
  if (w.some(onWall)) out.push({ id: 'wall' });
  const talk = topSubject(w, 'talk', TALK_MORNING);
  if (talk) out.push({ id: 'talk', subject: talk.subject, n: talk.n });
  if (has('room')) out.push({ id: 'room' });
  if (countKind(w, 'sleep') >= LUNCH_START / 2) out.push({ id: 'sleep' });
  out.push(has('maze') ? { id: 'out' } : { id: 'base' });
  return out;
}

/** An entry made at a wall or on top of one. */
const onWall = (e: LogEntry): boolean => e.kind === 'wall' || e.kind === 'climb' || e.kind === 'texture' || e.kind === 'shaft' || (e.kind === 'sunset' && e.place === 'top');
/** An hour of the day on the clock, in seconds. */
const HOUR = CONFIG.DAY / 12;
/** Whether the player was at a wall in the hour before lunch: only then is "It's at the wall again" so (lunchLines). */
export const wallAtLunch = (d: DevSave, day: number): boolean => entriesBetween(d, absOf(day, LUNCH_START - HOUR), absOf(day, LUNCH_START)).some(onWall);

/** How a meta reaction is counted: on the day, or over the pass. */
export interface MetaTrigger {
  kind: LogKind;
  atLeast: number;
  per: 'day' | 'run';
}

/** S16 as data: what each meta reaction (script id) needs. Each is said once a run (stage 03 logs `said`). */
export const META_TRIGGERS: Readonly<Record<string, MetaTrigger>> = Object.freeze({
  'meta.pause': { kind: 'pause', atLeast: 5, per: 'day' },
  'meta.gfx_down': { kind: 'gfx_down', atLeast: 1, per: 'day' },
  'meta.gfx_up': { kind: 'gfx_up', atLeast: 1, per: 'day' },
  'meta.view_first': { kind: 'view_first', atLeast: 1, per: 'day' },
  'meta.view_third': { kind: 'view_third', atLeast: 1, per: 'day' },
  'meta.journal': { kind: 'journal', atLeast: 20, per: 'day' },
  'meta.quit': { kind: 'quit', atLeast: 1, per: 'day' },
  'meta.map': { kind: 'map', atLeast: 30, per: 'run' },
  'meta.touch': { kind: 'touch', atLeast: 1, per: 'run' },
  'meta.fullscreen': { kind: 'fullscreen', atLeast: 3, per: 'run' },
} satisfies Record<string, MetaTrigger>);

/** The S16 reactions due on day `day`: their trigger met (that day, or this pass), and not said yet this run. */
export function metaReactions(d: DevSave, day: number): string[] {
  const today = todayEvents(d, day), pass = d.log.filter((e) => e.p === d.pass);
  return Object.entries(META_TRIGGERS)
    .filter(([id, t]) => countKind(t.per === 'day' ? today : pass, t.kind) >= t.atLeast && !saidBefore(d, id))
    .map(([id]) => id);
}

/**
 * The memory a run resumed at `tp` goes on with: the notes of builds after `tp` and a tonight set from a night not
 * under way at `tp` are dropped, since the world they patched went back too; the log and the base are never touched.
 */
export function pruneFrom(d: DevSave, tp: TimePoint): void {
  const at = absOf(tp.day, ctOf(tp));
  d.notes = d.notes.filter((n) => buildTime(n.day, n.build) <= at);
  const t = d.tonight;
  if (t && !(buildTime(t.day, 1) <= at && at < absOf(t.day, CYCLE))) d.tonight = null;
}
