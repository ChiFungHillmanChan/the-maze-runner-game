import { CAST, type NpcId } from '../people/cast';
import { DROPPED_PREFIX, HUSK_COUNT, MAX_HUSKS, OWN_HUSK, isHuskOwner, type HuskOwner } from '../people/husks';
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
  return { extra: [...r.extra], catches: { ...r.catches } };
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
  return { extra: run.extra.filter((id) => Object.hasOwn(flags, `${DROPPED_PREFIX}${id}`)), catches: { ...run.catches } };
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
