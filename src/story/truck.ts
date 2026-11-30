import { N, cellXY } from '../core/grid';
import { rngFor } from '../core/rng';
import { SECTOR_OF_CELL } from '../core/sectors';
import type { World } from '../core/world';
import { MEMORY_PEOPLE, mission } from './ids';
import { KEEPSAKE_PRIORITY, fragmentCell } from './memories';
import type { MissionDef } from './missions';
import { barredCells } from './sites';

// The old truck's story (stage 9): the two parts she needs and where they lie, the flags that keep what was found,
// fitted, ridden and learned, whether she runs and who may drive her, and the two mission rows. Pure data: the beat
// (beats/truck) and the run (game/truck) act on it. Imports only the MissionDef type from missions, which spreads the rows.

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
