import { CONFIG } from '../config';
import { BASE_PROPS, toWorld } from '../core/baseLayout';
import type { TimePoint } from '../core/clock';
import { N, cellXY } from '../core/grid';
import { rngFor } from '../core/rng';
import { SECTOR_OF_CELL } from '../core/sectors';
import type { World } from '../core/world';
import type { NpcId } from '../people/cast';
import { stationSpot } from '../people/duties';
import { isAlive } from '../people/lives';
import { CAGE_FLAG, MAX_STORE, applyTrust, setFlag, type PeopleState } from '../people/state';
import { MEMORY_PEOPLE, mission, personCardId } from './ids';
import { KEEPSAKE_PRIORITY, fragmentCell } from './memories';
import type { MissionDef } from './missions';
import { barredCells } from './sites';

// The old truck's story (stage 9): the two parts she needs and where they lie, the flags that keep what was found,
// fitted, ridden and learned, whether she runs and who may drive her, and the two mission rows. Pure data: the beat
// (beats/truck) and the run (game/truck) act on it. Imports only the MissionDef type from missions, which spreads the rows.
// And her job (SP-7): a wreck day's crates hauled from the yard to the store, as pure rules over the people's state.

export type PartId = 'wheel' | 'battery';
export const PARTS: readonly PartId[] = Object.freeze(['wheel', 'battery']);
/** Where each part lies: SECTORS index and landmark slot (zone E's dead tree, zone C's collapsed arch). */
export const PART_PLACE: Readonly<Record<PartId, { zone: number; slot: number }>> = Object.freeze({
  wheel: Object.freeze({ zone: 4, slot: 0 }),
  battery: Object.freeze({ zone: 2, slot: 1 }),
});
/** Set the day a part was picked up; cleared when it is fitted. */
export const heldPart = (p: PartId): string => `held.${p}`;
/** Set the day a part was fitted to her. */
export const fittedPart = (p: PartId): string => `part.${p}`;
/** Set the day of your first ride beside Lio: the lesson's card opens on it. */
export const RODE = 'rode.lio';
export const PART_REACH = 1.6;
export const FIT_REACH = 3.0;
/** A keepsake's. */
export const PART_PRIORITY = KEEPSAKE_PRIORITY;

export type Flags = Readonly<Record<string, number>>;

// ---- where the parts lie ----

/** How far a part lies from its landmark, in Chebyshev cells; with no cell there, PART_WIDE. */
const PART_NEAR = [2, 4] as const;
const PART_WIDE = [1, 8] as const;

const partsByWorld = new WeakMap<World, Readonly<Record<PartId, number>>>();

/** The cells of `zone` at a Chebyshev distance in [lo, hi] from `centre`, in cell order, that `ok` lets through. */
function ringCells(centre: number, zone: number, lo: number, hi: number, ok: (c: number) => boolean): number[] {
  const [cx, cy] = cellXY(centre);
  const out: number[] = [];
  for (let y = Math.max(0, cy - hi); y <= Math.min(N - 1, cy + hi); y++) {
    for (let x = Math.max(0, cx - hi); x <= Math.min(N - 1, cx + hi); x++) {
      const d = Math.max(Math.abs(x - cx), Math.abs(y - cy));
      const c = y * N + x;
      if (d >= lo && d <= hi && SECTOR_OF_CELL[c] === zone && ok(c)) out.push(c);
    }
  }
  return out;
}

/** Both parts' places in `world`, worked out once: each by its own seeded draw, never barred, never a fragment's cell. */
function partsIn(world: World): Readonly<Record<PartId, number>> {
  const known = partsByWorld.get(world);
  if (known) return known;
  const barred = barredCells(world);
  const taken = new Set<number>([...MEMORY_PEOPLE.map((npc) => fragmentCell(world, npc)), fragmentCell(world, 'oldcamp')]);
  const ok = (c: number): boolean => !barred(c) && !taken.has(c);
  const places = {} as Record<PartId, number>;
  for (const p of PARTS) {
    const { zone, slot } = PART_PLACE[p];
    const mark = world.landmarks.find((l) => l.zone === zone && l.slot === slot);
    if (!mark) throw new RangeError(`no landmark ${zone}/${slot} for the ${p} in world ${world.seed}`);
    let near = ringCells(mark.cell, zone, PART_NEAR[0], PART_NEAR[1], ok);
    if (near.length === 0) near = ringCells(mark.cell, zone, PART_WIDE[0], PART_WIDE[1], ok);
    if (near.length === 0) throw new RangeError(`nowhere for the ${p} in world ${world.seed}`);
    const cell = rngFor(world.seed, `part.${p}`).pick(near);
    taken.add(cell);
    places[p] = cell;
  }
  const frozen = Object.freeze(places);
  partsByWorld.set(world, frozen);
  return frozen;
}

/** Where part `p` lies in `world`: fixed for the world, in its zone, 2–4 cells (Chebyshev) from its landmark, never barred, never a fragment's cell. */
export function partCell(world: World, p: PartId): number {
  return partsIn(world)[p];
}

const TRUCK_FLAG = mission('truck');
const LESSON_FLAG = mission('drivelesson');

/** Fixed from the morning after `truck` was done. */
export function truckFixed(flags: Flags, day: number): boolean {
  return Object.hasOwn(flags, TRUCK_FLAG) && day > flags[TRUCK_FLAG]!;
}

/** Whether you may drive her yourself: the lesson passed. */
export function canDrive(flags: Flags): boolean {
  return Object.hasOwn(flags, LESSON_FLAG);
}

/** Whether she runs on `day`: mended (from the morning after), or the lesson passed, which needs her mended. */
export const truckRuns = (flags: Flags, day: number): boolean => truckFixed(flags, day) || canDrive(flags);

// ---- her job: the wreck's haul (SP-7) ----
// Spec 11.2: "What it is for: hauling wrecks back to build with, carrying stores". On a wreck day (people/wrecks),
// from the hour its stores come in until dusk, the crates in the yard can be loaded onto her with a Use and set down at
// the store with another. Done so, the wreck's stores count for one more of each thing it brought, and Lio's and Rook's
// trust rises. Left alone, the crates come in by hand at dusk as they always did: nothing is lost. Two flags keep it,
// each the last day only (as the wreck's own CAGE_FLAG), so a save holds the job and the flags never grow.

/** The day the wreck's crates went onto her bed. */
export const HAUL_LOADED = 'haul.loaded';
/** The day the wreck's crates were got in: set down at the store from her bed, or carried in by hand at dusk. */
export const HAUL_IN = 'haul.in';
/** The haul's card on the board (story/peopleCards): Lio's ask. */
export const HAUL_CARD = personCardId('haul', 'lio');
/** Whose trust rises when the crates are set down: Lio, whose truck it is, and Rook, who carries them in otherwise. */
export const HAUL_THANKS: readonly NpcId[] = Object.freeze(['lio', 'rook']);

type Pt = { x: number; z: number };

/** Where a wreck's crates stand: the yard's corner by the stores' landing, as render/base draws them in its frame. */
export const HAUL_CRATES: Readonly<Pt> = Object.freeze(toWorld(BASE_PROPS.find((p) => p.kind === 'cage')!, -5.2, 4.8));
/** Where they go: the store off the cookhouse's east wall (people/duties' `store` station, the same on every day). */
export const HAUL_STORE: Readonly<Pt> = Object.freeze(stationSpot('store', 0, 0, 0));
/** She is at the crates, or at the store, with her centre within this many metres of them. */
export const HAUL_NEAR = 10;
/** On foot, a Use at the crates or the store reaches this far. */
export const HAUL_REACH = 2.5;

export type HaulStep = 'load' | 'unload';

/** Where the haul's `step` is done. */
export const haulPlace = (step: HaulStep): Readonly<Pt> => (step === 'load' ? HAUL_CRATES : HAUL_STORE);

/**
 * The haul's next step at `tp`, or null with nothing to haul: by day only, on a day whose wreck has come in (the
 * wreck's flag, set as its stores arrive), with a truck that runs, until the crates are in.
 */
export function haulStep(st: PeopleState, tp: TimePoint): HaulStep | null {
  const flags = st.story.flags, day = tp.day;
  if (tp.phase !== 'day' || flags[CAGE_FLAG] !== day || flags[HAUL_IN] === day || !truckRuns(flags, day)) return null;
  return flags[HAUL_LOADED] === day ? 'unload' : 'load';
}

/** The step a Use does now with her standing at `truck`: the haul's next, when she is at its place. */
export function haulUse(st: PeopleState, tp: TimePoint, truck: Pt): HaulStep | null {
  const step = haulStep(st, tp);
  if (step === null) return null;
  const at = haulPlace(step);
  return Math.hypot(truck.x - at.x, truck.z - at.z) <= HAUL_NEAR ? step : null;
}

/**
 * Does the haul's next step with her at `truck`, and says which, or null with nothing done. Loading takes the crates
 * off the yard's grass. Unloading ends the job: one more of each thing the wreck brought goes to the stores (each held
 * to MAX_STORE), and the trust of each of HAUL_THANKS who is alive rises by a story step's worth. Once a wreck day.
 */
export function haul(st: PeopleState, tp: TimePoint, truck: Pt): HaulStep | null {
  const step = haulUse(st, tp, truck);
  if (step === null) return null;
  const day = tp.day;
  if (step === 'load') {
    setFlag(st, HAUL_LOADED, day);
    return step;
  }
  setFlag(st, HAUL_IN, day);
  for (const k of Object.keys(CONFIG.CAGE.supplies) as (keyof typeof CONFIG.CAGE.supplies)[]) st.stores[k] = Math.min(MAX_STORE, st.stores[k] + 1);
  for (const id of HAUL_THANKS) if (isAlive(st, id)) applyTrust(st, id, 'storyStep', day);
  return step;
}

/** Whether the wreck's crates are off the yard's grass on `day`: on her bed, or in. The crate view hides them (game/baseLife). */
export const cratesGone = (flags: Flags, day: number): boolean => flags[HAUL_LOADED] === day || flags[HAUL_IN] === day;

/**
 * The light going on a wreck day with the crates not in (still in the yard, or on her bed): they are carried in by
 * hand, as on any wreck day. Nothing is given and nothing is lost; only the mark that ends the day's job, so its card
 * clears. Nothing at all without a truck that runs: there was no job.
 */
export function haulDusk(st: PeopleState, tp: TimePoint): void {
  const flags = st.story.flags, day = tp.day;
  if (tp.phase === 'day' || flags[CAGE_FLAG] !== day || flags[HAUL_IN] === day || !truckRuns(flags, day)) return;
  setFlag(st, HAUL_IN, day);
}

/** The fix: from the morning after Lio remembers, the wheel and the battery. */
const TRUCK_DEF: MissionDef = {
  id: 'truck', kind: 'request', chapter: 2, beat: 11, title: 'Lio: the old truck',
  objective: 'Find a wheel near the dead tree in zone E and a battery near the collapsed arch in zone C, and bring them to the truck by the workshop.',
  stars: 3, where: { kind: 'zone', label: 'Zone E · the dead tree; zone C · the collapsed arch' }, when: 'By day', outcomes: [],
  needs: ['memlio'], opens: 'morning', who: 'lio', reward: 'Lio drives the truck',
};

/** The lesson: open once she runs and you have ridden beside Lio. */
const LESSON_DEF: MissionDef = {
  id: 'drivelesson', kind: 'request', chapter: 2, beat: 11, title: 'Lio: a driving lesson',
  objective: 'Ask Lio for a driving lesson: round the three posts, then back to her place by the workshop.', stars: 2,
  where: { kind: 'base', label: 'The truck, by the workshop', at: 'workshop' }, when: 'By day', outcomes: [],
  needs: ['truck', `flag:${RODE}`], opens: 'now', who: 'lio', reward: 'You can drive the truck',
};

/** The two rows, as chapter 2 requests from Lio: missions.ts spreads them right after Hollis's old camp. */
export const TRUCK_DEFS: readonly MissionDef[] = Object.freeze([TRUCK_DEF, LESSON_DEF]);
