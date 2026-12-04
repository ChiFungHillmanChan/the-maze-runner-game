import { CAST, type NpcId } from './cast';
import type { PeopleSave } from './state';

// The roster (beta spec §7.5): the board's ten slots, one per character. The pool stays the build's nineteen people
// (people/cast); ten of them start on the roster and the nine cut before the test are not in the base at all. A slot
// holds a person, the unnamed character (a faceless stand-in who comes up the lift the morning after a cut), or nobody
// (the night of a cut, or a deletion). A cut leaves the pink CUT stamp on its slot, is kept in `cuts` and sets the flag
// `dropped.<id>` (the day). A rescued person (stage 07) takes a free slot, or waits for the board's choice (Cut… or
// Wait); one who waits sits with the reserves. It rides on the people block of every save, so a rollback restores it
// with the world, while the log that decides the cuts is kept. Pure.

/** The starting cast, in slot order. Tove's slot waits, dashed, until she has come (people/lives `came.tove`). */
export const ROSTER_START: readonly NpcId[] = Object.freeze(['rook', 'mara', 'pell', 'kit', 'hollis', 'lio', 'tamsin', 'sol', 'dace', 'tove']);
/** Ten slots; the player is not on it. Only the Everyone ending lifts the cap. */
export const ROSTER_CAP = 10;
/**
 * The pool ids that play the unnamed character, in the order they are cast: the nine cut before the test, who are
 * never in the base as themselves until a rescue brings one back. A k-th unnamed slot is played by the k-th of these
 * that is free (unnamedActors).
 */
export const UNNAMED_ACTORS: readonly NpcId[] = Object.freeze(['arlo', 'wren', 'fen', 'ewan', 'bram', 'juno', 'oren', 'cass', 'ivo']);
/** The flag a cut sets: `dropped.<id>`, the day. ("cut" names meetings and scenes already.) */
export const DROPPED_FLAG = 'dropped.';

/**
 * Someone the roster can hold by name: a person of the pool, or Remy (NPC_10, the v0.2 protagonist: no person of the
 * pool), brought back from `_cut/` (beta 15e). Remy is never cut, by the rule or on the board.
 */
export type RosterWho = NpcId | 'remy';
/** Remy's roster id. */
export const REMY = 'remy';
export const isRemy = (x: unknown): x is 'remy' => x === REMY;

export type SlotWho = RosterWho | 'unnamed' | null;

export interface RosterSlot {
  who: SlotWho;
  /** The day the one in it took it: 1 for the start, the morning an unnamed character came, the day of a rescue. */
  since: number;
  /** The last person cut from this slot, and the day: the card's pink stamp, until someone named takes the slot. */
  cut?: { id: NpcId; day: number };
}

/** A cut: by the rule at a 21:00 build (P5), or on the board (the day-6 TODO, or to make room for a waiting arrival). */
export interface RosterCut {
  id: NpcId;
  day: number;
  how: 'rule' | 'board';
  /** When, in the dev log's seconds (story/devlog absOf): the build's 21:00, or the moment on the board. */
  at?: number;
}

export interface RosterSave {
  v: 1;
  /** ROSTER_CAP of them, in the board's order (two rows of five). */
  slots: RosterSlot[];
  /** People back from `_cut/` who waited for a slot ("Wait"): they sit by the lift. */
  reserves: RosterWho[];
  /** Every cut this run, oldest first. */
  cuts: RosterCut[];
  /** Deleted for good (stage 10's delete tool): an empty pin on the board, a blank row in the credits. */
  deleted: NpcId[];
  /** Someone back from `_cut/` while the roster was full, waiting for the board's Cut… or Wait. */
  waiting: RosterWho | null;
}

const IDS: ReadonlySet<string> = new Set(CAST.map((c) => c.id));
const isId = (x: unknown): x is NpcId => typeof x === 'string' && IDS.has(x);
/** A person of the pool or Remy (beta 15e). */
const isWho = (x: unknown): x is RosterWho => isId(x) || isRemy(x);
const isDay = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 9999;
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** The roster a New Game starts with: the ten, Tove's slot waiting for her. */
export function newRoster(): RosterSave {
  return { v: 1, slots: ROSTER_START.map((who) => ({ who, since: 1 })), reserves: [], cuts: [], deleted: [], waiting: null };
}

export function copyRoster(r: RosterSave): RosterSave {
  return {
    v: 1,
    slots: r.slots.map((s) => (s.cut ? { who: s.who, since: s.since, cut: { ...s.cut } } : { who: s.who, since: s.since })),
    reserves: [...r.reserves],
    cuts: r.cuts.map((c) => ({ ...c })),
    deleted: [...r.deleted],
    waiting: r.waiting,
  };
}

/**
 * A saved roster, never null: anything not an object is the starting roster. Each slot is read on its own (a bad one
 * takes the starting roster's slot at its place, unless that person is already elsewhere); a person is in one place at
 * most (a later slot, reserve or wait naming them again is dropped); too few slots are padded the same way, too many cut
 * to ROSTER_CAP. Bad cuts, reserves and deletions are dropped. A save from before the roster reads as the start.
 */
export function readRoster(raw: unknown): RosterSave {
  if (!isObject(raw)) return newRoster();
  const seen = new Set<RosterWho>();
  const take = (id: RosterWho): boolean => (seen.has(id) ? false : (seen.add(id), true));
  const list = Array.isArray(raw.slots) ? raw.slots.slice(0, ROSTER_CAP) : [];
  const slots: (RosterSlot | null)[] = list.map((s) => {
    if (!isObject(s)) return null;
    const who = s.who === null || s.who === 'unnamed' ? s.who : isWho(s.who) && take(s.who) ? s.who : undefined;
    if (who === undefined) return null;
    const slot: RosterSlot = { who, since: isDay(s.since) ? s.since : 1 };
    if (isObject(s.cut) && isId(s.cut.id) && isDay(s.cut.day)) slot.cut = { id: s.cut.id, day: s.cut.day };
    return slot;
  });
  while (slots.length < ROSTER_CAP) slots.push(null);
  const out = slots.map((s, i): RosterSlot => s ?? { who: take(ROSTER_START[i]) ? ROSTER_START[i] : null, since: 1 });
  const ids = (x: unknown): NpcId[] => (Array.isArray(x) ? x.filter(isId) : []);
  const cuts = Array.isArray(raw.cuts)
    ? raw.cuts.flatMap((c): RosterCut[] => {
      if (!isObject(c) || !isId(c.id) || !isDay(c.day)) return [];
      const cut: RosterCut = { id: c.id, day: c.day, how: c.how === 'board' ? 'board' : 'rule' };
      if (typeof c.at === 'number' && Number.isFinite(c.at) && c.at >= 0) cut.at = c.at;
      return [cut];
    })
    : [];
  const reserves = (Array.isArray(raw.reserves) ? raw.reserves.filter(isWho) : []).filter(take);
  const waiting = isWho(raw.waiting) && take(raw.waiting) ? raw.waiting : null;
  return { v: 1, slots: out, reserves, cuts, deleted: [...new Set(ids(raw.deleted))], waiting };
}

/** The people block's roster, made the starting one if the block has none (a test's hand-made block). */
export function rosterOf(s: PeopleSave): RosterSave {
  return (s.roster ??= newRoster());
}

/** The named people in the slots, in slot order (Tove whether she has come or not). */
export function rosterPeople(r: RosterSave): NpcId[] {
  return r.slots.flatMap((s) => (s.who !== null && s.who !== 'unnamed' && !isRemy(s.who) ? [s.who] : []));
}

/** The pool's people among `list` (the reserves, a wait): Remy left out (beta 15e). */
export const poolOnly = (list: readonly (RosterWho | null)[]): NpcId[] => list.filter((w): w is NpcId => w !== null && !isRemy(w));

/** Where Remy is on the roster (beta 15e): in a slot, waiting for the board's choice, with the reserves, or nowhere. */
export function remyPlace(r: RosterSave): 'slot' | 'waiting' | 'reserve' | null {
  if (r.slots.some((s) => s.who === REMY)) return 'slot';
  if (r.waiting === REMY) return 'waiting';
  return r.reserves.includes(REMY) ? 'reserve' : null;
}

/** Whether `id` holds a slot. */
export function onRoster(r: RosterSave, id: RosterWho): boolean {
  return r.slots.some((s) => s.who === id);
}

/** The slot `id` holds, or -1. */
export function slotOf(r: RosterSave, id: RosterWho): number {
  return r.slots.findIndex((s) => s.who === id);
}

/**
 * Who plays each unnamed slot: slot index → pool id, the k-th unnamed slot by the k-th of UNNAMED_ACTORS that is in no
 * slot, no reserve, not waiting, never cut and not deleted. A slot with no actor left (all nine back) has none.
 */
export function unnamedActors(r: RosterSave): Map<number, NpcId> {
  const busy = new Set<NpcId>([...rosterPeople(r), ...poolOnly(r.reserves), ...r.deleted, ...r.cuts.map((c) => c.id)]);
  if (r.waiting && !isRemy(r.waiting)) busy.add(r.waiting);
  const free = UNNAMED_ACTORS.filter((id) => !busy.has(id));
  const out = new Map<number, NpcId>();
  r.slots.forEach((s, i) => {
    if (s.who === 'unnamed' && free.length > 0) out.set(i, free.shift()!);
  });
  return out;
}

/** Whether `id` is playing the unnamed character now, and in which slot (-1: not). */
export function unnamedSlotOf(r: RosterSave, id: NpcId): number {
  for (const [slot, actor] of unnamedActors(r)) if (actor === id) return slot;
  return -1;
}

/**
 * Whether `id` is in the base on `day`, as the roster says: 'routine' for someone in a slot (the old rules still decide:
 * Tove before she has come, a death); 'in' for a reserve, or the actor of an unnamed slot taken by `day`; 'out' for
 * anyone else (the nine cut before the test, and whoever was cut this run, from the moment of the cut).
 */
export function presence(r: RosterSave, id: NpcId, day: number): 'routine' | 'in' | 'out' {
  if (onRoster(r, id)) return 'routine';
  if (r.reserves.includes(id)) return 'in';
  const slot = unnamedSlotOf(r, id);
  return slot >= 0 && r.slots[slot].since <= day ? 'in' : 'out';
}

/**
 * Cuts `id` from the roster on `day` (`how`: the rule at a build, or the board; `when`: the dev log's seconds): their
 * slot empties with the CUT stamp, the cut is kept, and the flag `dropped.<id>` is set on `s`. False (nothing changed)
 * for someone not in a slot.
 */
export function dropFromRoster(s: PeopleSave, id: NpcId, day: number, how: RosterCut['how'], when?: number): boolean {
  const r = rosterOf(s);
  const at = slotOf(r, id);
  if (at < 0) return false;
  r.slots[at] = { who: null, since: day, cut: { id, day } };
  r.cuts.push(when === undefined ? { id, day, how } : { id, day, how, at: when });
  s.story.flags[`${DROPPED_FLAG}${id}`] = Math.max(1, day);
  return true;
}

/** The morning after a cut (`day`): every slot emptied by a cut gets an unnamed character. How many came. */
export function fillUnnamed(r: RosterSave, day: number): number {
  let n = 0;
  for (const s of r.slots) {
    if (s.who === null && s.cut) {
      s.who = 'unnamed';
      s.since = day;
      n++;
    }
  }
  return n;
}

/** The first slot a newcomer can take: one held by the unnamed character, else an empty one; -1 for a full roster. */
export function freeSlot(r: RosterSave): number {
  const unnamed = r.slots.findIndex((s) => s.who === 'unnamed');
  return unnamed >= 0 ? unnamed : r.slots.findIndex((s) => s.who === null);
}

/**
 * Someone back from `_cut/` (stage 07's rescue) on `day`: they take a free slot (the unnamed character in it steps into
 * the lift and is gone) and 'slot' is said; with the roster full they wait for the board's Cut… or Wait ('full'), or,
 * with someone waiting already (two brought up at once), sit with the reserves, as Wait would have them (beta 15a).
 * Someone already on it, waiting or in reserve changes nothing ('slot').
 */
export function arrive(r: RosterSave, id: RosterWho, day: number): 'slot' | 'full' {
  if (onRoster(r, id) || r.reserves.includes(id) || r.waiting === id) return 'slot';
  const at = freeSlot(r);
  if (at < 0) {
    if (r.waiting === null) r.waiting = id;
    else r.reserves.push(id);
    return 'full';
  }
  r.slots[at] = { who: id, since: day };
  return 'slot';
}

/** "Wait": the one waiting sits with the reserves. */
export function waitReserve(r: RosterSave): void {
  if (r.waiting === null) return;
  r.reserves.push(r.waiting);
  r.waiting = null;
}

/** "Cut…" for the one waiting: `id` is cut on the board on `day` (at `when`) and the one waiting takes their slot at once. */
export function cutFor(s: PeopleSave, id: NpcId, day: number, when?: number): boolean {
  const r = rosterOf(s);
  const at = slotOf(r, id), next = r.waiting;
  if (at < 0 || next === null || !dropFromRoster(s, id, day, 'board', when)) return false;
  r.slots[at] = { who: next, since: day };
  r.waiting = null;
  return true;
}

/** Stage 10's delete: `id` is gone for good, from a slot (an empty pin, no stamp), the reserves or the wait. */
export function deleteFromRoster(r: RosterSave, id: NpcId, day: number): void {
  const at = slotOf(r, id);
  if (at >= 0) r.slots[at] = { who: null, since: day };
  r.reserves = r.reserves.filter((x) => x !== id);
  if (r.waiting === id) r.waiting = null;
  if (!r.deleted.includes(id)) r.deleted.push(id);
}
