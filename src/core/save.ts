import { CONFIG } from '../config';
import { detectLang, isLang, type Lang } from './i18n';
// Deliberate: a save holds the people and runner blocks, so core/save reads them through people/state and
// people/runner (both are pure layers).
import { newRunner, readRunner, type RunnerSave } from '../people/runner';
import { isWhole, newPeople, readPeople, type PeopleSave } from '../people/state';
import { mergeBooks, readBook, type EndingsBook } from '../story/book';
import { readDev, type DevSave } from '../story/devlog';
import { readHeard, type HeardSave } from '../story/heard';
import { loadKeep, readKeep, type Keep } from './keep';
import { migrateOutcomes, readStory, type StorySave } from '../story/state';
import type { RunState } from './rules';
import { CELL_COUNT, N, worldToCell } from './grid';
import type { Stroke } from './mapMarks';

// The dawn autosaves, three slots of them, and the player's settings, kept in a key-value store (localStorage in the
// browser), plus a slot's save as a file to export and import. Nothing here throws: blocked or throwing storage, bad
// JSON and saves of the wrong shape all read as "nothing saved". A save is v4: the run, its people (people/state), the
// player's running (people/runner) and, optionally, the story (story/state) and a dusk resume. A v3 save, from before the runner block, still loads, as a v4 save with the
// runner block a new run starts with, so it has no map until its player passes the runner test; a v2 save, from before
// there were people, gets a new run's people as well (ruling C7). The slot keys keep their v2 names, and writes and
// exports are always v4.

/** How many runs can be kept at once, in slots 1..SLOTS. */
export const SLOTS = 3;
/** The one save of v1 (one slot, the 31-cell maze). It is never loaded, written or removed: the title only notes it. */
export const LEGACY_SAVE_KEY = 'shiftwall.save.v1';
export const SETTINGS_KEY = 'shiftwall.settings.v1';
/**
 * The endings book (spec 10.2): one per browser, beside the settings and never in a slot. No slot write or clear
 * touches it. v2 since the beta's endings (beta stage 01): keyed by ending id. The v1 book of the old twenty is left as
 * it was, and never read.
 */
export const ENDINGS_KEY = 'shiftwall.endings.v2';
/** Where slot `slot`'s run is kept. The key keeps its v2 name whatever version the save inside says (ruling C7). */
export const slotKey = (slot: number): string => `shiftwall.save.v2.slot${slot}`;
/** Where slot `slot`'s map marks are kept, beside its run. */
export const slotMarksKey = (slot: number): string => `shiftwall.marks.v2.slot${slot}`;
/** Where what was heard in slot `slot`'s game is kept (story/heard): written as each line is said, not at a dawn. */
export const slotHeardKey = (slot: number): string => `shiftwall.heard.v1.slot${slot}`;
/** What an exported file says it is. */
export const EXPORT_KIND = 'shiftwall-save';
/**
 * The longest file importSave reads, in characters: far past any real export (a full map and every mark the pen
 * allows come to under 9 MB), so a wrong file picked by mistake is refused before it is parsed.
 */
export const MAX_IMPORT_CHARS = 10_000_000;

/**
 * The latest cycle a save may name: about 190 hours of play, far past the 24 to 48 a run takes. A hand-edited huge one
 * would spend a long while planning walls on resume (some 55 s at 9999). Its morning is people/state's LAST_DAY.
 */
export const MAX_CYCLE = 1000;
/** The most catches or nights outside a save may count: far past any real run, short of what the end screen can't show. */
export const MAX_COUNT = 999_999;

/** Who the player is: the man or the woman picked at the start of a game (kept on the save). */
export type PlayerBody = 'man' | 'woman';
export const isBody = (v: unknown): v is PlayerBody => v === 'man' || v === 'woman';

/** The View setting: first person, or third (the default). */
export type ViewSetting = 'first' | 'third';
const isView = (x: unknown): x is ViewSetting => x === 'first' || x === 'third';

/** A run as it stood at a dawn, or at its start. The maze itself comes back from the seed and the cycle. */
export interface SaveData {
  /** Always 4 once read: a v2 or v3 save is read as v4 (readSave). */
  v: 4;
  seed: number;
  /**
   * The cycle whose dawn the run resumes at, any whole number from 0 to MAX_CYCLE (1000); 0 is the morning of day 1,
   * the save a New Game writes. The slot calls it day cycle + 1.
   */
  cycle: number;
  /** Indexed by page - 1. */
  pages: boolean[];
  caught: number;
  nightsOutside: number;
  /**
   * MapMemory.toJSON(): per cell, the state index it was last seen at, -1 for never; at most cycle * WAVE_TIMES.length
   * (3), that dawn's. Run-length encoded in storage and in an export (encodeRuns), one entry per cell here.
   */
  seen: number[];
  /** Where the player stood and faced at that dawn (world metres, radians). None at a New Game: the Yard centre. */
  pos?: SavedSpot;
  /** The core door into the sealed block was opened; it stays open on Continue. */
  coreDoorOpen: boolean;
  /** Trust, the story's flags, the stores and the fields, as they stood (people/state snapshotPeople). */
  people: PeopleSave;
  /** The runner test's pass and best time, and the map's forecast (people/runner copyRunner). */
  runner: RunnerSave;
  /**
   * The story: its name, the rescue, the trap, the core and the final run (story/state). Absent in a save from before
   * Phase 4, which the game gives migrateStory's marks (C26); no version bump.
   */
  story?: StorySave;
  /** The body the player picked at the start of the game. Absent in a save from before it, which the game reads as the man; no version bump. */
  body?: PlayerBody;
  /** 'dusk' for the chase's evening (game/carry eveningSave) and an old final run's save, which resume at the dusk of day `cycle` (a save at cycle 0 has no such dusk, so it reads without it); absent resumes at the dawn of `cycle`. */
  resume?: 'dusk';
  /**
   * The dev's memory (story/devlog): the log, Humanity's base, the patch notes and tonight's set. Absent in a save from
   * before the beta, which starts with an empty one; read leniently (readDev), so a damaged one never loses the run.
   */
  dev?: DevSave;
}

export interface SavedSpot {
  x: number;
  z: number;
  yaw: number;
}

/** The part of Storage the game uses. */
export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

/** The Graphics setting: Auto picks the tier by device; High and Low force one. */
export type QualitySetting = 'auto' | 'high' | 'low';
const isQuality = (x: unknown): x is QualitySetting => x === 'auto' || x === 'high' || x === 'low';

export interface Settings {
  /** Look speed (mouse or finger), a multiple of the base turn rate, within CONFIG.SETTINGS.sensitivityRange. */
  sensitivity: number;
  invertY: boolean;
  /** Master volume, 0..1. */
  volume: number;
  quality: QualitySetting;
  /** The guide's footprint trail on the ground (the Today card shows either way). */
  guideTrail: boolean;
  /** The music: on or off, and its own volume, 0..1, under the master volume. */
  musicOn: boolean;
  music: number;
  /** The dev's spoken lines' own volume, 0..1, under the master volume: 0 is typed captions only. */
  devVoice: number;
  /** First person, or third (the default): where the camera stands. */
  view: ViewSetting;
  /** Keep the camera steady through sprints, landings and shakes. */
  reducedMotion: boolean;
  /** The dev's captions shown whole at once, not typed (beta §17.1, accessibility). Off by default. */
  instantText: boolean;
  /** The language the game shows: English, 繁體中文 or 简体中文. */
  language: Lang;
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** The spot as saved, or null unless it is three finite numbers standing on the grid. */
function readSpot(p: unknown): SavedSpot | null {
  if (typeof p !== 'object' || p === null) return null;
  const { x, z, yaw } = p as Partial<Record<keyof SavedSpot, unknown>>;
  if (!isNum(x) || !isNum(z) || !isNum(yaw) || worldToCell(x, z) < 0) return null;
  return { x, z, yaw };
}

function read(kv: KV | null, key: string): unknown {
  try {
    const raw = kv?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(kv: KV | null, key: string, value: unknown): boolean {
  if (!kv) return false;
  try {
    kv.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Whether a dawn autosaves: while the run plays. Every dawn saves; the run has no last one. */
export function shouldAutosave(_day: number, status: RunState['status']): boolean {
  return status === 'playing';
}

const isSlot = (slot: number): boolean => isWhole(slot, 1, SLOTS);

/** `a` as [value, count, value, count, ...], each run as long as it goes: a map is mostly long runs of one value. */
export function encodeRuns(a: readonly number[]): number[] {
  const out: number[] = [];
  for (const v of a) {
    if (out.length > 0 && out[out.length - 2] === v) out[out.length - 1]++;
    else out.push(v, 1);
  }
  return out;
}

/**
 * The array encodeRuns gave `r` for, or null unless `r` is pairs whose counts are whole numbers from 1 that add up to
 * exactly `length`. The values are not checked: the caller knows what they may be.
 */
export function decodeRuns(r: readonly number[], length: number): number[] | null {
  if (!Array.isArray(r) || r.length % 2 !== 0) return null;
  const out: number[] = [];
  for (let i = 0; i < r.length; i += 2) {
    const n = r[i + 1];
    if (!isWhole(n, 1, length - out.length)) return null; // also stops a huge count before it is laid out
    for (let k = 0; k < n; k++) out.push(r[i]);
  }
  return out.length === length ? out : null;
}

/** The run in the form it is stored and exported in: `seen` run-length encoded. */
const storedForm = (data: SaveData): SaveData => ({ ...data, seen: encodeRuns(data.seen) });

/**
 * A stored or exported run, checked field by field; null unless it is a save this version can resume (Review Focus 3).
 * The run's fields are as strict in v2, v3 and v4. A v2 save gets newPeople() (any people it holds are not its own),
 * and a v2 or v3 save gets newRunner() (likewise). The blocks a save has from its own version are read leniently
 * (readPeople from v3, readRunner from v4), so a damaged one reads as safe values and never makes the save unreadable
 * (Review Focus 1). Any other version is unreadable. Every save read gets the outcome flags it lacks (migrateOutcomes),
 * so slots, imports and death reloads all land on the right mission.
 */
function readSave(raw: unknown): SaveData | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const s = raw as Partial<Record<keyof SaveData, unknown>>;
  if (s.v !== 2 && s.v !== 3 && s.v !== 4) return null;
  const { seed, cycle, pages, caught, nightsOutside, pos, coreDoorOpen } = s;
  if (!isWhole(seed, 0, 2 ** 32 - 1) || !isWhole(cycle, 0, MAX_CYCLE)) return null;
  if (!isWhole(caught, 0, MAX_COUNT) || !isWhole(nightsOutside, 0, MAX_COUNT) || typeof coreDoorOpen !== 'boolean') return null;
  if (!Array.isArray(pages) || pages.length !== CONFIG.PAGES || !pages.every((p) => typeof p === 'boolean')) return null;
  const seen = decodeRuns(s.seen as number[], CELL_COUNT);
  const dawnState = cycle * CONFIG.WAVE_TIMES.length; // stateIndexAt the dawn of `cycle`
  if (!seen || !seen.every((k) => isWhole(k, -1, dawnState))) return null;
  const people = s.v === 2 ? newPeople() : readPeople(s.people);
  migrateOutcomes(people); // a save from before the mission graph gets its outcome flags
  const runner = s.v === 4 ? readRunner(s.runner) : newRunner();
  const out: SaveData = { v: 4, seed, cycle, pages: [...pages], caught, nightsOutside, seen, coreDoorOpen, people, runner };
  if (s.story !== undefined) out.story = readStory(s.story);
  if (isBody(s.body)) out.body = s.body;
  if (s.resume === 'dusk' && cycle > 0) out.resume = 'dusk';
  if (s.dev !== undefined) out.dev = readDev(s.dev);
  if (pos === undefined) return out;
  const spot = readSpot(pos);
  return spot && { ...out, pos: spot };
}

/** Strokes as this version drew them, copied; null when they are not (too many, too long, off the map, not numbers). */
function readStrokes(strokes: unknown): Stroke[] | null {
  if (!Array.isArray(strokes) || strokes.length > CONFIG.MARKS.maxStrokes || !strokes.every(isStroke)) return null;
  return strokes.map((s) => [...s]);
}

/**
 * The dawn autosave into `slot`: the run, then its marks, so the marks store always follows the save. A New Game on a
 * used seed that drew nothing saves its own empty marks, and Continue brings back none of the old run's. The marks go
 * second and never throw, so a refused marks write (over quota) never stops the game save; after a game save that was
 * refused they are not written, as the save Continue loads is still the old one. False when the game save was refused
 * or there is no such slot.
 */
export function saveSlot(kv: KV | null, slot: number, data: SaveData, strokes: Stroke[]): boolean {
  if (!isSlot(slot) || !write(kv, slotKey(slot), storedForm(data))) return false;
  saveSlotMarks(kv, slot, data.seed, strokes);
  return true;
}

/**
 * `save` with the player's `body`, written to `slot` with its own marks kept (a body picked after the start). The save
 * comes back with the body whatever the write did, so the run holds it even when storage refused.
 */
export function saveBody(kv: KV | null, slot: number, save: SaveData, body: PlayerBody): SaveData {
  const next: SaveData = { ...save, body };
  saveSlot(kv, slot, next, loadSlotMarks(kv, slot, save.seed));
  return next;
}

/** The run saved in `slot`, or null when there is none or it is not a save this version can resume. */
export function loadSlot(kv: KV | null, slot: number): SaveData | null {
  return isSlot(slot) ? readSave(read(kv, slotKey(slot))) : null;
}

/** What was heard in `slot`'s game, or null when nothing (or nothing readable) is kept: a save from before it was. */
export function loadHeard(kv: KV | null, slot: number): HeardSave | null {
  return isSlot(slot) ? readHeard(read(kv, slotHeardKey(slot))) : null;
}

/** Keeps `heard` for `slot`'s game; false when there is no storage, no such slot, or the write was refused. */
export function saveHeard(kv: KV | null, slot: number, heard: HeardSave): boolean {
  return isSlot(slot) && write(kv, slotHeardKey(slot), heard);
}

/** Forgets what was heard in `slot`'s game. */
export function clearHeard(kv: KV | null, slot: number): void {
  if (!isSlot(slot)) return;
  try {
    kv?.removeItem(slotHeardKey(slot));
  } catch {
    // Storage is blocked: there is nothing to clear.
  }
}

/** Empties `slot`: its run, its marks, which belong to that run's maze, and what was heard in its game. */
export function clearSlot(kv: KV | null, slot: number): void {
  if (!isSlot(slot)) return;
  for (const key of [slotKey(slot), slotMarksKey(slot), slotHeardKey(slot)]) {
    try {
      kv?.removeItem(key);
    } catch {
      // Storage is blocked: there is nothing to clear.
    }
  }
}

/**
 * What the title shows of a slot. `day` is the day its run resumes in: cycle + 1 at a dawn, and `cycle` itself at the
 * dusk of the final run's save, where `evening` is true (it is absent at a dawn).
 */
export interface SlotSummary {
  slot: number;
  day: number;
  seed: number;
  evening?: boolean;
}

/**
 * A slot holding something this version can't resume: a damaged save, another version's, a hand-edit gone wrong (M4).
 * It is not empty: New Game and Import ask before they replace it, and nothing clears it on its own.
 */
export interface UnreadableSlot {
  slot: number;
  unreadable: true;
}

/** A slot as the title shows it: a run it can resume, something it can't read, or nothing at all (null). */
export type SlotState = SlotSummary | UnreadableSlot | null;

/** What the title (or an export's name) shows of `save` in `slot`. */
export const slotSummary = (slot: number, save: SaveData): SlotSummary =>
  save.resume === 'dusk' ? { slot, day: save.cycle, seed: save.seed, evening: true } : { slot, day: save.cycle + 1, seed: save.seed };

/** Whether anything at all is stored under `key`; storage that can't be read holds nothing. */
function holds(kv: KV | null, key: string): boolean {
  try {
    return Boolean(kv?.getItem(key));
  } catch {
    return false;
  }
}

/** Slots 1..SLOTS in order: each one's run, unreadable where it holds something that is not a resumable save, else null. */
export function slotSummaries(kv: KV | null): SlotState[] {
  return Array.from({ length: SLOTS }, (_, i): SlotState => {
    const slot = i + 1;
    const save = loadSlot(kv, slot);
    if (save) return slotSummary(slot, save);
    return holds(kv, slotKey(slot)) ? { slot, unreadable: true } : null;
  });
}

/**
 * Death (spec §9): the run starts again from its own last save, the one the run holds in memory (its last dawn's, or
 * the New Game's), with one more catch (none when `counted` is false: an ordinary ending that was no catch, runFlow
 * countsCatch); the slot is written to match as a best effort. Storage is never trusted for
 * it: after a refused dawn write, with a slot that no longer reads back, or with storage blocked, a death still costs
 * at most the day since that dawn, and the count carries on in the save returned, which the next run holds. `stored`
 * says whether storage took it: the next run warns of a refusal as a dawn's would (R18).
 */
export function deathSave(kv: KV | null, slot: number, last: SaveData, strokes: Stroke[], counted = true): { save: SaveData; stored: boolean } {
  const save: SaveData = { ...last, caught: last.caught + (counted ? 1 : 0) };
  return { save, stored: saveSlot(kv, slot, save, strokes) };
}

/** Whether the v1 save key holds anything: the title says that save can't be continued. */
export function hasLegacySave(kv: KV | null): boolean {
  return holds(kv, LEGACY_SAVE_KEY);
}

/**
 * A save and its marks as an export file's text: `{ kind: 'shiftwall-save', v: 4, save, marks }`, `seen` run-length
 * encoded, plus the browser's endings book as `book` when one is given (spec 10.2), and what else survives a Reinstall
 * (core/keep: the names book, the room, the test record, the last time played) as `keep` when given, and what was heard
 * in the game as `heard`.
 */
export function exportText(save: SaveData, strokes: Stroke[], book?: EndingsBook, keep?: Keep, heard?: HeardSave | null): string {
  const file: Record<string, unknown> = { kind: EXPORT_KIND, v: 4, save: storedForm(save), marks: strokes };
  if (book) file.book = book;
  if (keep) file.keep = keep;
  if (heard) file.heard = heard;
  return JSON.stringify(file);
}

/** `slot`'s save, its marks, the endings book and the rest kept in `kv` as a file's text, or null when the slot holds nothing resumable. */
export function exportSlot(kv: KV | null, slot: number): string | null {
  const save = loadSlot(kv, slot);
  return save && exportText(save, loadSlotMarks(kv, slot, save.seed), loadBook(kv), loadKeep(kv), loadHeard(kv, slot));
}

/**
 * An exported file's save, marks and endings book, or null for anything else (Review Focus 3): not JSON, another game's
 * file, another version, a save that would not load from a slot, or marks this version's pen could not have drawn. A
 * file says v 2, 3 or 4, and its save the same: a v2 or v3 export migrates as a slot of its version does. `book` is null
 * when the file has none (an older export), and is read leniently otherwise: a damaged book never refuses the save.
 * `keep` and `heard` likewise (core/keep readKeep, story/heard readHeard): null when the file has none.
 */
export function importSave(text: string): { save: SaveData; marks: Stroke[]; book: EndingsBook | null; keep: Keep | null; heard: HeardSave | null } | null {
  if (text.length > MAX_IMPORT_CHARS) return null;
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof file !== 'object' || file === null) return null;
  const f = file as { kind?: unknown; v?: unknown; save?: unknown; marks?: unknown; book?: unknown; keep?: unknown; heard?: unknown };
  if (f.kind !== EXPORT_KIND || (f.v !== 2 && f.v !== 3 && f.v !== 4)) return null;
  if (typeof f.save !== 'object' || f.save === null || (f.save as { v?: unknown }).v !== f.v) return null;
  const save = readSave(f.save);
  const marks = readStrokes(f.marks);
  return save && marks && { save, marks, book: f.book === undefined ? null : readBook(f.book), keep: f.keep === undefined ? null : readKeep(f.keep), heard: readHeard(f.heard) };
}

export function defaultSettings(reducedMotion: boolean = CONFIG.SETTINGS.reducedMotion): Settings {
  const d = CONFIG.SETTINGS;
  return {
    sensitivity: d.sensitivity, invertY: d.invertY, volume: d.volume, quality: d.quality, guideTrail: d.guideTrail,
    musicOn: d.musicOn, music: d.music, devVoice: d.devVoice, view: d.view, reducedMotion, instantText: d.instantText, language: d.language,
  };
}

/**
 * The stored settings; any field missing or out of range takes its default, and so does everything on bad JSON. With
 * no language stored (a first start, or settings from before languages), the language is the first of the browser's
 * `languages` (navigator.languages) the game has, else English. Camera motion likewise defaults to the system preference.
 */
export function loadSettings(kv: KV | null, languages: readonly string[] = [], prefersReducedMotion?: boolean): Settings {
  const s = read(kv, SETTINGS_KEY) as Partial<Record<keyof Settings, unknown>> | null;
  const out = defaultSettings(prefersReducedMotion);
  if (languages.length > 0) out.language = detectLang(languages);
  if (typeof s !== 'object' || s === null) return out;
  if (isLang(s.language)) out.language = s.language;
  const [lo, hi] = CONFIG.SETTINGS.sensitivityRange;
  const inRange = (x: unknown, min: number, max: number): x is number => typeof x === 'number' && x >= min && x <= max;
  if (inRange(s.sensitivity, lo, hi)) out.sensitivity = s.sensitivity;
  if (typeof s.invertY === 'boolean') out.invertY = s.invertY;
  if (inRange(s.volume, 0, 1)) out.volume = s.volume;
  if (isQuality(s.quality)) out.quality = s.quality;
  if (typeof s.guideTrail === 'boolean') out.guideTrail = s.guideTrail;
  if (typeof s.musicOn === 'boolean') out.musicOn = s.musicOn;
  if (inRange(s.music, 0, 1)) out.music = s.music;
  if (inRange(s.devVoice, 0, 1)) out.devVoice = s.devVoice;
  if (isView(s.view)) out.view = s.view;
  if (typeof s.reducedMotion === 'boolean') out.reducedMotion = s.reducedMotion;
  if (typeof s.instantText === 'boolean') out.instantText = s.instantText;
  return out;
}

export function saveSettings(kv: KV | null, s: Settings): boolean {
  return write(kv, SETTINGS_KEY, {
    sensitivity: s.sensitivity, invertY: s.invertY, volume: s.volume, quality: s.quality, guideTrail: s.guideTrail,
    musicOn: s.musicOn, music: s.music, devVoice: s.devVoice, view: s.view, reducedMotion: s.reducedMotion, instantText: s.instantText, language: s.language,
  });
}

/** The stored endings book, read leniently (readBook); empty with no storage, blocked storage or bad JSON. */
export function loadBook(kv: KV | null): EndingsBook {
  return readBook(read(kv, ENDINGS_KEY));
}

/**
 * Writes `book` merged with the book already stored, so an ending another tab recorded since is never wiped (Review
 * Focus 4). False when there is no storage or the write was refused; never throws.
 */
export function saveBook(kv: KV | null, book: EndingsBook): boolean {
  return write(kv, ENDINGS_KEY, mergeBooks(loadBook(kv), book));
}

/** Whether `s` is a stroke this version drew: an even count of 2..2*maxPoints numbers, all finite and on the map. */
function isStroke(s: unknown): s is Stroke {
  return (
    Array.isArray(s) &&
    s.length >= 2 &&
    s.length <= CONFIG.MARKS.maxPoints * 2 &&
    s.length % 2 === 0 &&
    s.every((v) => isNum(v) && v >= 0 && v <= N)
  );
}

/** False when there is no storage, no such slot, or the write was refused; never throws. Only good for this seed's maze. */
export function saveSlotMarks(kv: KV | null, slot: number, seed: number, strokes: Stroke[]): boolean {
  return isSlot(slot) && write(kv, slotMarksKey(slot), { seed, strokes });
}

/** `slot`'s strokes for this seed; none when absent, for another seed, or malformed. */
export function loadSlotMarks(kv: KV | null, slot: number, seed: number): Stroke[] {
  if (!isSlot(slot)) return [];
  const m = read(kv, slotMarksKey(slot)) as { seed?: unknown; strokes?: unknown } | null;
  if (typeof m !== 'object' || m === null || m.seed !== seed) return [];
  return readStrokes(m.strokes) ?? [];
}
