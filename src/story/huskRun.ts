import { CAST, type NpcId } from '../people/cast';
import { CONFIG } from '../config';
import { FOLLOW_GAP } from '../core/husk';
import { cellCenter, worldToCell } from '../core/grid';
import { DROPPED_PREFIX, HUSK_COUNT, MAX_HUSKS, OWN_HUSK, deletedFlag, huskOf, isHuskOwner, rescuedFlag, type HuskOwner } from '../people/husks';
import type { PeopleSave } from '../people/state';

// The run's Husks (beta spec §7.3, §7.5, §7.6): what a save keeps of them on its story block. Pure.
//  - `extra`: the id→owner map past the ten: the people cut this run, in the order they were cut (NPC_11 is extra[0]).
//    Read in from stage 04's `dropped.<id>` flags (rollIn), never reordered, so a Husk keeps its plate all run.
//  - `catches`: how many times each Husk has caught you this run, by owner. A rollback and Back to day 1 carry it
//    (game/carry DAY1_CARRY): the third catch by the same Husk, or NPC_10's touch while you are not sprinting, is
//    Stand-In (§7.3).

export interface HuskRun {
  extra: NpcId[];
  catches: Partial<Record<HuskOwner, number>>;
  /**
   * Beta 15e: the owners of the Husks following you (called by their names) at this dawn, oldest first; absent for none.
   * After a reload they sleep in `_cut/` by day and rise beside you, following, at the night (game/huskSystem). A
   * rollback keeps it; Back to day 1 drops it (game/carry).
   */
  called?: HuskOwner[];
}

/** Catches by the same Husk that make Stand-In (§7.3, S6.3: "Third time is Stand-In"). */
export const STAND_IN_CATCHES = 3;
/** The most catches a save counts for one Husk. */
const MAX_CATCHES = 99;
const NPC_IDS: ReadonlySet<string> = new Set(CAST.map((d) => d.id));

export function newHuskRun(): HuskRun {
  return { extra: [], catches: {} };
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/**
 * A saved block, never a reason to refuse a save: `extra` keeps the cast ids it lists, each once, in order, at most
 * MAX_HUSKS − HUSK_COUNT; `catches` keeps owners with a whole count 1..99 (clamped). Anything else reads as new.
 */
export function readHuskRun(raw: unknown): HuskRun {
  const out = newHuskRun();
  if (!isObject(raw)) return out;
  if (Array.isArray(raw.extra)) {
    for (const id of raw.extra) {
      if (typeof id === 'string' && NPC_IDS.has(id) && !out.extra.includes(id as NpcId)) out.extra.push(id as NpcId);
      if (out.extra.length >= MAX_HUSKS - HUSK_COUNT) break;
    }
  }
  if (Array.isArray(raw.called)) {
    const called: HuskOwner[] = [];
    for (const o of raw.called) if (isHuskOwner(o) && !called.includes(o) && called.length < MAX_HUSKS) called.push(o);
    if (called.length > 0) out.called = called;
  }
  if (isObject(raw.catches)) {
    for (const [o, n] of Object.entries(raw.catches)) {
      if (!isHuskOwner(o) || typeof n !== 'number' || !Number.isFinite(n)) continue;
      const c = Math.min(MAX_CATCHES, Math.round(n));
      if (c >= 1) out.catches[o] = c;
    }
  }
  return out;
}

export function copyHuskRun(r: HuskRun): HuskRun {
  const out: HuskRun = { extra: [...r.extra], catches: { ...r.catches } };
  if (r.called) out.called = [...r.called];
  return out;
}

/**
 * The people stage 04 has cut (`dropped.<id>`) and `run` has no Husk for yet, added to `extra` by the day they were
 * cut, then cast order. True when any was added. Room for MAX_HUSKS − HUSK_COUNT at most; past that a cut has no Husk.
 */
/**
 * The people cut this run whom `people` (the save a rollback or Back to day 1 goes to) still has cut: a rollback to before
 * a cut undoes its Husk, while the catches stay (beta 15d). A new block; NPC_11+'s order is kept.
 */
export function keepCut(run: HuskRun, people: PeopleSave): HuskRun {
  const flags = people.story.flags;
  const extra = run.extra.filter((id) => Object.hasOwn(flags, `${DROPPED_PREFIX}${id}`));
  // Who follows you goes on too (beta 15e), less anyone whose cut this undoes: they are a person again, not a Husk.
  const undone = new Set<string>(run.extra.filter((id) => !extra.includes(id)));
  const called = run.called?.filter((id) => !undone.has(id));
  return { extra, catches: { ...run.catches }, ...(called && called.length > 0 ? { called } : {}) };
}

export function rollIn(run: HuskRun, people: PeopleSave): boolean {
  const flags = people.story.flags;
  const fresh: { id: NpcId; day: number; at: number }[] = [];
  CAST.forEach((d, at) => {
    const day = flags[`${DROPPED_PREFIX}${d.id}`];
    if (day !== undefined && !run.extra.includes(d.id)) fresh.push({ id: d.id, day, at });
  });
  fresh.sort((a, b) => a.day - b.day || a.at - b.at);
  let added = false;
  for (const f of fresh) {
    if (run.extra.length >= MAX_HUSKS - HUSK_COUNT) break;
    run.extra.push(f.id);
    added = true;
  }
  return added;
}

/** One more catch by `owner`'s Husk: the count now. */
export function noteCatch(run: HuskRun, owner: HuskOwner): number {
  const n = Math.min(MAX_CATCHES, (run.catches[owner] ?? 0) + 1);
  run.catches[owner] = n;
  return n;
}

/**
 * What a Husk's catch is (§7.3): Stand-In (`double`) when it was NPC_10 (`OWN_HUSK`) and you were not sprinting, or when
 * this was the third catch (`count`, this one included) by the same Husk; else null, a rollback to this morning.
 */
export function catchOutcome(id: number | null, sprinting: boolean, count: number): 'double' | null {
  if (id === null) return null;
  if (id === OWN_HUSK && !sprinting) return 'double';
  return count >= STAND_IN_CATCHES ? 'double' : null;
}

/** P6 (§4.2): each fix makes every Husk 10% faster, three at most (+30%). */
export const P6_STEP = 0.1;
export const P6_MAX = 3;
/** The Husks' speed after `fixes` P6 patches: 1, 1.1, 1.2, 1.3 and no more. */
export function p6Speed(fixes: number): number {
  return 1 + P6_STEP * Math.max(0, Math.min(P6_MAX, Math.floor(fixes)));
}

/**
 * Beta 15e: the Husks a reload brings back following you (`called`, as the dawn save kept them), by their ids this run
 * (`extra`: story.husks.extra), leaving out anyone rescued or deleted since (`flags`, the run's).
 */
export function calledBack(called: readonly HuskOwner[] | undefined, flags: Readonly<Record<string, number>>, extra: readonly NpcId[]): number[] {
  if (!called) return [];
  return called.filter((o) => !Object.hasOwn(flags, rescuedFlag(o)) && !Object.hasOwn(flags, deletedFlag(o))).map((o) => huskOf(o, extra));
}

/** How near a risen follower is kept to your cell's sides. */
const RISE_MARGIN = 0.5;

/** Where a Husk brought back rises: FOLLOW_GAP behind (x, z) looking along `yaw`, kept inside your cell (never in a wall). */
export function riseBehind(x: number, z: number, yaw: number): { x: number; z: number } {
  const c = cellCenter(worldToCell(x, z)), lim = CONFIG.CELL / 2 - RISE_MARGIN;
  return {
    x: Math.min(c.x + lim, Math.max(c.x - lim, x - Math.sin(yaw) * FOLLOW_GAP)),
    z: Math.min(c.z + lim, Math.max(c.z - lim, z + Math.cos(yaw) * FOLLOW_GAP)),
  };
}
