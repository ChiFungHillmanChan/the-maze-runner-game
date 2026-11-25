import { CONFIG } from '../config';
import type { RunState } from './rules';
import { CELL_COUNT, N, worldToCell } from './grid';
import type { Stroke } from './mapMarks';

// The dawn autosave and the player's settings, kept in a key-value store (localStorage in the browser). Nothing
// here throws: blocked or throwing storage, bad JSON and saves of the wrong shape all read as "nothing saved".

export const SAVE_KEY = 'shiftwall.save.v1';
export const SETTINGS_KEY = 'shiftwall.settings.v1';
export const MARKS_KEY = 'shiftwall.marks.v1';

/** The latest cycle a save may name: a hand-edited huge one would spend minutes planning walls on resume. */
const MAX_CYCLE = 9999;

/** A run as it stood at a dawn. The maze itself comes back from the seed and the cycle. */
export interface SaveData {
  v: 1;
  seed: number;
  /** The cycle whose dawn the run resumes at: any whole number from 1, overtime cycles included. */
  cycle: number;
  /** Indexed by page - 1. */
  pages: boolean[];
  caught: number;
  nightsOutside: number;
  /** MapMemory.toJSON(): per cell, the state index it was last seen at, -1 for never; at most cycle * WAVE_TIMES.length (3), that dawn's. */
  seen: number[];
  /** Where the player stood and faced at that dawn (world metres, radians). Older saves have none: the Yard centre. */
  pos?: SavedSpot;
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
}

const isWhole = (x: unknown, min: number, max = Infinity): x is number =>
  typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max;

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

/** Whether a dawn autosaves: while the run plays. Overtime dawns save too; the run has no last one. */
export function shouldAutosave(_day: number, status: RunState['status']): boolean {
  return status === 'playing';
}

/** False when there is no storage or it refused the write. */
export function saveGame(kv: KV | null, data: SaveData): boolean {
  return write(kv, SAVE_KEY, data);
}

/** The saved run, or null when there is none or it is not a save this version can resume (Review Focus 3). */
export function loadGame(kv: KV | null): SaveData | null {
  const s = read(kv, SAVE_KEY) as Partial<Record<keyof SaveData, unknown>> | null;
  if (typeof s !== 'object' || s === null || s.v !== 1) return null;
  const { seed, cycle, pages, caught, nightsOutside, seen, pos } = s;
  if (!isWhole(seed, 0, 2 ** 32 - 1) || !isWhole(cycle, 1, MAX_CYCLE)) return null;
  if (!isWhole(caught, 0) || !isWhole(nightsOutside, 0)) return null;
  if (!Array.isArray(pages) || pages.length !== CONFIG.PAGES || !pages.every((p) => typeof p === 'boolean')) return null;
  const dawnState = cycle * CONFIG.WAVE_TIMES.length; // stateIndexAt the dawn of `cycle`
  if (!Array.isArray(seen) || seen.length !== CELL_COUNT || !seen.every((k) => isWhole(k, -1, dawnState))) return null;
  const out: SaveData = { v: 1, seed, cycle, pages: [...pages], caught, nightsOutside, seen: [...seen] };
  if (pos === undefined) return out;
  const spot = readSpot(pos);
  return spot && { ...out, pos: spot };
}

export function clearSave(kv: KV | null): void {
  try {
    kv?.removeItem(SAVE_KEY);
  } catch {
    // Storage is blocked: there is nothing to clear.
  }
  clearMarks(kv); // the marks belong to the run's maze; a new run starts with a clean map
}

export function defaultSettings(): Settings {
  const d = CONFIG.SETTINGS;
  return { sensitivity: d.sensitivity, invertY: d.invertY, volume: d.volume, quality: d.quality };
}

/** The stored settings; any field missing or out of range takes its default, and so does everything on bad JSON. */
export function loadSettings(kv: KV | null): Settings {
  const s = read(kv, SETTINGS_KEY) as Partial<Record<keyof Settings, unknown>> | null;
  const out = defaultSettings();
  if (typeof s !== 'object' || s === null) return out;
  const [lo, hi] = CONFIG.SETTINGS.sensitivityRange;
  const inRange = (x: unknown, min: number, max: number): x is number => typeof x === 'number' && x >= min && x <= max;
  if (inRange(s.sensitivity, lo, hi)) out.sensitivity = s.sensitivity;
  if (typeof s.invertY === 'boolean') out.invertY = s.invertY;
  if (inRange(s.volume, 0, 1)) out.volume = s.volume;
  if (isQuality(s.quality)) out.quality = s.quality;
  return out;
}

export function saveSettings(kv: KV | null, s: Settings): boolean {
  return write(kv, SETTINGS_KEY, { sensitivity: s.sensitivity, invertY: s.invertY, volume: s.volume, quality: s.quality });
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

/**
 * The dawn autosave: the run, then its marks, so the marks store always follows the save. A New Game on a used seed
 * that drew nothing saves its own empty marks, and Continue brings back none of the old run's. The marks go second
 * and never throw, so a refused marks write (over quota) never stops the game save; after a game save that was
 * refused they are not written, as the save Continue loads is still the old one. False when the game save was refused.
 */
export function saveRun(kv: KV | null, data: SaveData, strokes: Stroke[]): boolean {
  if (!saveGame(kv, data)) return false;
  saveMarks(kv, data.seed, strokes);
  return true;
}

/** False when there is no storage or it refused the write; never throws. The marks are only good for this seed's maze. */
export function saveMarks(kv: KV | null, seed: number, strokes: Stroke[]): boolean {
  return write(kv, MARKS_KEY, { seed, strokes });
}

/** The stored strokes for this seed; none when absent, for another seed, or malformed. */
export function loadMarks(kv: KV | null, seed: number): Stroke[] {
  const m = read(kv, MARKS_KEY) as { seed?: unknown; strokes?: unknown } | null;
  if (typeof m !== 'object' || m === null || m.seed !== seed) return [];
  const { strokes } = m;
  if (!Array.isArray(strokes) || strokes.length > CONFIG.MARKS.maxStrokes || !strokes.every(isStroke)) return [];
  return strokes.map((s) => [...s]);
}

export function clearMarks(kv: KV | null): void {
  try {
    kv?.removeItem(MARKS_KEY);
  } catch {
    // Storage is blocked: there is nothing to clear.
  }
}
