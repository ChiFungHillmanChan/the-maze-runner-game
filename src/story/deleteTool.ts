import { CAST, type NpcId } from '../people/cast';
import { deletedFlag, isHuskOwner, type HuskOwner } from '../people/husks';
import { deleteFromRoster, rosterOf } from '../people/roster';
import { hasFlag, setFlag, type PeopleSave } from '../people/state';
import { huskName } from './huskNames';
import { BOARD_LINES } from './script/s18';
import { TOOL_UI } from './script/s18tools';

// The delete tool (beta spec §10.6): the dev had not made it yet, so a gun model stands in, labelled
// `delete_tool (placeholder model)`, locked in the box by the Chart House door. The board says the code is MICO (Mara,
// Ivo, Cass, Oren); it is LICO, because Mara was Lena in v0.1 when the box was set. A wrong code locks the box till
// tomorrow. Twenty shots; a hit deletes a name for good, for the rest of the run: from the roster, the night, the call
// ring, the names book, and every text that shows it (its letters blanked). Ten deleted is Nobody Left. The tool's
// state is the dev's memory, not the maze's: it rides on the story block in DAY1_CARRY (game/carry), so a rollback never
// brings a name back, and `applyDeletions` puts the deletions back on a people block a rollback restored. Pure.

/** The shots in the tool. */
export const TOOL_SHOTS = 20;
/** Names deleted that make Nobody Left. */
export const NOBODY_LEFT = 10;
/** The code the box opens to: Lena's L, then Ivo's, Cass's and Oren's letters. */
export const BOX_CODE = 'LICO';
/** The code the board gives (S18 box.board `Box code: MICO`): Mara's M. Wrong. */
export const BOARD_CODE = BOARD_LINES.box.slice(BOARD_LINES.box.lastIndexOf(' ') + 1);
/** Letters a code has. */
export const CODE_LENGTH = BOX_CODE.length;

/** A name deleted: whose (a Husk's owner key, `you` for NPC_10's Remy), and the day. */
export interface Deleted {
  who: HuskOwner;
  day: number;
}

export interface ToolSave {
  v: 1;
  /** Taken out of the box (the right code). */
  taken: boolean;
  /** Shots left, 0..TOOL_SHOTS. */
  shots: number;
  /** Every name deleted this run, oldest first. */
  deleted: Deleted[];
  /** The day a wrong code locked the box (till the next day), or null. */
  locked: number | null;
}

export function newTool(): ToolSave {
  return { v: 1, taken: false, shots: TOOL_SHOTS, deleted: [], locked: null };
}

export function copyTool(t: ToolSave): ToolSave {
  return { v: 1, taken: t.taken, shots: t.shots, deleted: t.deleted.map((d) => ({ ...d })), locked: t.locked };
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isDay = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 9999;

/**
 * A saved tool, never null: anything not an object is a new one (a save from before the tool). Shots are held to
 * 0..TOOL_SHOTS (a bad count is a full tool); a deletion with no owner or day is dropped, an owner named twice keeps its
 * first; a bad lock is none.
 */
export function readTool(raw: unknown): ToolSave {
  if (!isObject(raw)) return newTool();
  const shots = typeof raw.shots === 'number' && Number.isFinite(raw.shots) ? Math.min(TOOL_SHOTS, Math.max(0, Math.round(raw.shots))) : TOOL_SHOTS;
  const deleted: Deleted[] = [];
  if (Array.isArray(raw.deleted)) {
    for (const d of raw.deleted) {
      if (isObject(d) && isHuskOwner(d.who) && isDay(d.day) && !deleted.some((x) => x.who === d.who)) deleted.push({ who: d.who, day: d.day });
    }
  }
  return { v: 1, taken: raw.taken === true, shots, deleted, locked: isDay(raw.locked) ? raw.locked : null };
}

// ---- the box ----

export type CodeResult = 'right' | 'board' | 'wrong';

/** A keyed code, trimmed and upper-cased: LICO is right; MICO is the board's (wrong all the same); anything else wrong. */
export function keyCode(code: string): CodeResult {
  const k = code.trim().toUpperCase();
  return k === BOX_CODE ? 'right' : k === BOARD_CODE ? 'board' : 'wrong';
}

/** The box on `day`: shut (it can be keyed), locked (a wrong code today), or taken (empty, the lid up). */
export function boxState(t: ToolSave, day: number): 'shut' | 'locked' | 'taken' {
  if (t.taken) return 'taken';
  return t.locked === day ? 'locked' : 'shut';
}

/** A wrong code on `day`: the box locks till tomorrow. */
export function lockBox(t: ToolSave, day: number): void {
  t.locked = day;
}

/** The right code: the tool is taken, with all its shots. */
export function takeTool(t: ToolSave): void {
  t.taken = true;
  t.shots = TOOL_SHOTS;
  t.locked = null;
}

/** A shot fired: one spent. False (nothing spent) with no tool or none left. */
export function spendShot(t: ToolSave): boolean {
  if (!t.taken || t.shots <= 0) return false;
  t.shots--;
  return true;
}

// ---- deletion ----

export function isDeleted(t: ToolSave, who: HuskOwner): boolean {
  return t.deleted.some((d) => d.who === who);
}

/** `who` deleted on `day`. False when they were already. */
export function deleteName(t: ToolSave, who: HuskOwner, day: number): boolean {
  if (isDeleted(t, who)) return false;
  t.deleted.push({ who, day });
  return true;
}

export function deletedCount(t: ToolSave): number {
  return t.deleted.length;
}

/** Ten names deleted: Nobody Left (§12.4). */
export function nobodyLeft(t: ToolSave): boolean {
  return t.deleted.length >= NOBODY_LEFT;
}

/**
 * Puts the tool's deletions on a people block (each step: a rollback restores this morning's, which may predate one):
 * the `deleted.<name>` flag (no Husk walks, the ring leaves the name out) and, for a person, the roster's deletion (an
 * empty pin, out of the base, a blank credits row). True when anything changed.
 */
export function applyDeletions(people: PeopleSave, t: ToolSave): boolean {
  let changed = false;
  for (const d of t.deleted) {
    if (!hasFlag(people, deletedFlag(d.who))) {
      setFlag(people, deletedFlag(d.who), d.day);
      changed = true;
    }
    if (d.who === 'you') continue;
    const r = rosterOf(people);
    if (!r.deleted.includes(d.who) || r.slots.some((s) => s.who === d.who) || r.reserves.includes(d.who) || r.waiting === d.who) {
      deleteFromRoster(r, d.who, d.day);
      changed = true;
    }
  }
  return changed;
}

/** Other names a person has gone by, blanked with theirs: Mara was Lena in v0.1 (script page 1). */
const ALIASES: Readonly<Partial<Record<NpcId, readonly string[]>>> = { mara: ['Lena'] };

/** The names a deletion blanks, in deletion order: each one's name as it is shown (Remy for NPC_10), and any old name. */
export function deletedNames(t: ToolSave): string[] {
  return t.deleted.flatMap((d) => [huskName(d.who), ...(d.who === 'you' ? [] : ALIASES[d.who] ?? [])]);
}

/** A deleted name as it is shown: one blank square for each letter (S18 deleted.name). */
export function blankName(name: string): string {
  return TOOL_UI.blank.repeat([...name].length);
}

const reCache = new Map<string, RegExp>();
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * `text` with each of `names` blanked where it stands as a whole word, case as written (Kit, never kitchen), one square
 * a letter, so the text keeps its length (a dev line's `{del:N}` still deletes what it did).
 */
export function scrubNames(text: string, names: readonly string[]): string {
  if (names.length === 0 || text === '') return text;
  const key = names.join('\n');
  let re = reCache.get(key);
  if (!re) {
    re = new RegExp(`\\b(?:${[...new Set(names)].map(escape).join('|')})\\b`, 'g');
    if (reCache.size > 32) reCache.clear();
    reCache.set(key, re);
  }
  return text.replace(re, blankName);
}

/** Whether `id` is one of the cast (a person who can be in the base), not NPC_10. */
export const isPerson = (who: HuskOwner): who is NpcId => who !== 'you' && CAST.some((c) => c.id === who);
