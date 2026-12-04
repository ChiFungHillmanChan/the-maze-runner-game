import { CONFIG } from '../config';
import { BASE_PROPS, TREES, doorStep, footprint, toWorld, type BaseBox, type BaseProp } from '../core/baseLayout';
import { SIDE_UNIT, cellCenter, cellIdx, type Dir } from '../core/grid';
import { isWalkIn } from '../core/houseForm';
import { MATTRESS_TOP, bedPlaces, roomItems } from '../core/houseRooms';
import baked from './baked/spots.json';

// Where people stand in the base (spec §6): each place is a few numbered slots, each a spot and the way it faces, in
// world metres from the base centre, where the hatch is; north is -z. They follow from the layout, so they are the same
// in every world. walkGraph.ts joins every spot to the paths. The game reads them from baked/spots.json (the bake,
// npm run bake:people, builds them from the functions below); buildSpotTable builds them again, for the bake and for
// the test that says the data is up to date.

export type PlaceId =
  | 'cookhouse' | 'campfire' | 'hut1' | 'hut2' | 'hut3' | 'hut4' | 'hut5' | 'hut6'
  | 'gateN' | 'gateE' | 'gateS' | 'gateW' | 'outN' | 'outE' | 'outS' | 'outW'
  | 'chartHouse' | 'bellTower' | 'healer' | 'workshop' | 'pen' | 'fields' | 'forestEdge' | 'cage'
  | 'meetForest' | 'meetWorkshop' | 'meetCrops'
  | 'hut1Beds' | 'hut2Beds' | 'hut3Beds' | 'hut4Beds' | 'hut5Beds' | 'hut6Beds' | 'workshopCot' | 'healerCots';

/** Where someone stands and the way they face: the player's yaw, 0 facing -z, forward (sin yaw, -cos yaw). */
export interface Spot {
  x: number;
  z: number;
  yaw: number;
}

type Pt = { x: number; z: number };

const prop = (id: string): BaseProp => {
  const p = BASE_PROPS.find((q) => q.id === id);
  if (!p) throw new Error(`the base has no ${id}`);
  return p;
};

/** The yaw that faces along (x, z). A yaw of -0 is 0 (`+ 0`): the baked data is JSON, which has no -0, and every reader of a yaw takes its sine and cosine or compares it. */
const yawAlong = (x: number, z: number): number => Math.atan2(x, -z) + 0;
const yawToward = (from: Pt, to: Pt): number => yawAlong(to.x - from.x, to.z - from.z);
const step = (p: Pt, u: Pt, k: number): Pt => ({ x: p.x + u.x * k, z: p.z + u.z * k });

/** A prop's unit vectors in world metres: `right` along its front, seen from outside facing it, and `out` of it. */
function frame(p: BaseProp): { right: Pt; out: Pt } {
  const c = toWorld(p, 0, 0), r = toWorld(p, 1, 0), o = toWorld(p, 0, 1);
  return { right: { x: r.x - c.x, z: r.z - c.z }, out: { x: o.x - c.x, z: o.z - c.z } };
}

/**
 * The cookhouse's eating arc: rows ARC_RADII m out from its door step, each at ARC_DEGREES either side of straight out,
 * all facing its door. Starting 3 m out leaves the door step to the hearth, and keeping within 50° of straight out keeps
 * them off the front corners. The fourth row, for twenty, goes behind the other three, so their slots stay put.
 */
const ARC_RADII = [3, 4.5, 6, 7.5];
const ARC_DEGREES = [-50, -30, -10, 10, 30, 50];
function eatingArc(): Spot[] {
  const p = prop('cookhouse'), { right, out } = frame(p), from = doorStep(p), door = toWorld(p, 0, p.d / 2);
  return ARC_RADII.flatMap((r) => ARC_DEGREES.map((deg) => {
    const a = (deg * Math.PI) / 180;
    const q = step(step(from, out, r * Math.cos(a)), right, r * Math.sin(a));
    return { ...q, yaw: yawToward(q, door) };
  }));
}

/** The ring round the campfire: FIRE_SEATS slots, every other one on the outer radius, all facing in. */
const FIRE_RADII = [2.6, 3.2];
const FIRE_SEATS = 20;
function fireRing(): Spot[] {
  const f = prop('campfire');
  return Array.from({ length: FIRE_SEATS }, (_, i) => {
    const a = (i / FIRE_SEATS) * Math.PI * 2, r = FIRE_RADII[i % 2];
    const q = { x: f.x + r * Math.cos(a), z: f.z + r * Math.sin(a) };
    return { ...q, yaw: yawToward(q, f) };
  });
}

/** A hut's three: at its door step and HUT_ALONG m either side of it. */
const HUT_ALONG = [0, -0.9, 0.9];
/** Spots level with a prop's door step, `along` m along its front, facing in. */
function atDoor(id: string, along: readonly number[]): Spot[] {
  const p = prop(id), { right, out } = frame(p), from = doorStep(p), yaw = yawAlong(-out.x, -out.z);
  return along.map((k) => ({ ...step(from, right, k), yaw }));
}

/**
 * People at work stand along a building's front, level with its door step and clear of the door: FRONT_FIRST m to one
 * side and the other, then FRONT_NEXT m further out each, so a duty station at the door step has room (Review Focus 5).
 */
const FRONT_FIRST = 3;
const FRONT_NEXT = 1.6;
const frontAlong = (n: number): number[] =>
  Array.from({ length: n }, (_, i) => (i % 2 === 0 ? -1 : 1) * (FRONT_FIRST + FRONT_NEXT * Math.floor(i / 2)));

/** The Yard's cell at each gate and the maze cell beyond it, the two the gate's edge joins (mazeGen gateEdges). */
const MID_CELL = (CONFIG.YARD_MIN + CONFIG.YARD_MAX) / 2;
const GATE_CELLS: Readonly<Record<Dir, readonly [number, number]>> = {
  N: [cellIdx(MID_CELL, CONFIG.YARD_MIN), cellIdx(MID_CELL, CONFIG.YARD_MIN - 1)],
  E: [cellIdx(CONFIG.YARD_MAX, MID_CELL), cellIdx(CONFIG.YARD_MAX + 1, MID_CELL)],
  S: [cellIdx(MID_CELL, CONFIG.YARD_MAX), cellIdx(MID_CELL, CONFIG.YARD_MAX + 1)],
  W: [cellIdx(CONFIG.YARD_MIN, MID_CELL), cellIdx(CONFIG.YARD_MIN - 1, MID_CELL)],
};
/** A gate's spots stand GATE_IN m inside it; its spots and those in the maze cell beyond stand GATE_ALONG m off the way through. */
const GATE_IN = 2;
const GATE_ALONG = [-0.8, 0.8];
/** Two spots facing out of gate `d`: GATE_IN m inside it, or in the maze cell just outside it. */
function byGate(d: Dir, inside: boolean): Spot[] {
  const [yard, maze] = GATE_CELLS[d].map(cellCenter);
  const [ux, uz] = SIDE_UNIT[d], side = { x: -uz, z: ux }, yaw = yawAlong(ux, uz);
  const gate = { x: (yard.x + maze.x) / 2, z: (yard.z + maze.z) / 2 };
  const at = inside ? { x: gate.x - ux * GATE_IN, z: gate.z - uz * GATE_IN } : maze;
  return GATE_ALONG.map((k) => ({ ...step(at, side, k), yaw }));
}

/**
 * Field1's edge nearest the hatch, the one it faces the cross path with: FIELD_IN m inside it, along it as a working
 * front is (leaving its middle to the bed), facing into the field.
 */
const FIELD_IN = 0.6;
function fieldEdge(n: number): Spot[] {
  const p = prop('field1'), { right, out } = frame(p), edge = toWorld(p, 0, p.d / 2 - FIELD_IN), yaw = yawAlong(-out.x, -out.z);
  return frontAlong(n).map((k) => ({ ...step(edge, right, k), yaw }));
}

/** The forest as one block: the box round every trunk (people/cover hides a crouched player in it). */
export const TREE_BLOCK: BaseBox = Object.freeze({
  minX: Math.min(...TREES.map((t) => t.x - t.r)), maxX: Math.max(...TREES.map((t) => t.x + t.r)),
  minZ: Math.min(...TREES.map((t) => t.z - t.r)), maxZ: Math.max(...TREES.map((t) => t.z + t.r)),
});
// The tree block's corner nearest the hatch, and the unit steps into it.
const HATCH = prop('cage');
const cornerOf = (lo: number, hi: number, c: number) => (Math.abs(lo - c) < Math.abs(hi - c) ? { at: lo, inward: 1 } : { at: hi, inward: -1 });
const CORNER_X = cornerOf(TREE_BLOCK.minX, TREE_BLOCK.maxX, HATCH.x);
const CORNER_Z = cornerOf(TREE_BLOCK.minZ, TREE_BLOCK.maxZ, HATCH.z);

/**
 * The forest's edge by the cross path: the side of the tree block that runs along x through its corner nearest the
 * hatch. EDGE_OUT m out of the tree line at the middle of that side, EDGE_ALONG m along it, facing the trees.
 */
const EDGE_OUT = 1;
const EDGE_ALONG = [0, -1.6, 1.6];
function forestEdge(): Spot[] {
  const z = CORNER_Z.at - CORNER_Z.inward * EDGE_OUT, x = (TREE_BLOCK.minX + TREE_BLOCK.maxX) / 2;
  return EDGE_ALONG.map((k) => ({ x: x + k, z, yaw: yawAlong(0, CORNER_Z.inward) }));
}

/** Round the hatch rim, RIM_OUT m from it: slot 0, where an arrival stands, on its south side facing out; then west and east, facing in. */
const RIM_OUT = 0.7;
function hatchRim(): Spot[] {
  const rim = footprint(HATCH);
  return [
    { x: HATCH.x, z: rim.maxZ + RIM_OUT, yaw: yawAlong(0, 1) },
    { x: rim.minX - RIM_OUT, z: HATCH.z, yaw: yawAlong(1, 0) },
    { x: rim.maxX + RIM_OUT, z: HATCH.z, yaw: yawAlong(-1, 0) },
  ];
}

/**
 * Three huddled round `c`, facing in: on an ellipse `ra` m along `u` and `rb` across it (toward u's left, which is a
 * prop's `out` when u is its `right`), slot 0 across.
 */
const HUDDLE = 0.55;
function huddle(c: Pt, u: Pt, ra = HUDDLE, rb = HUDDLE): Spot[] {
  const v = { x: -u.z, z: u.x };
  return [90, 210, 330].map((deg) => {
    const a = (deg * Math.PI) / 180;
    const q = step(step(c, u, ra * Math.cos(a)), v, rb * Math.sin(a));
    return { ...q, yaw: yawToward(q, c) };
  });
}

/**
 * The forest meeting place: a deterministic grid search from the block's corner nearest the hatch, MEET_DEPTH m or more
 * in along both axes and outward by SEARCH_STEP, for the first point with every trunk's square TRUNK_CLEAR m or more away.
 */
const MEET_DEPTH = 5;
const TRUNK_CLEAR = 1;
const SEARCH_STEP = 0.5;
function forestClearing(): Pt {
  const span = Math.min(TREE_BLOCK.maxX - TREE_BLOCK.minX, TREE_BLOCK.maxZ - TREE_BLOCK.minZ) - MEET_DEPTH;
  const steps = Math.floor(span / SEARCH_STEP);
  const gap = (q: Pt, t: { x: number; z: number; r: number }) =>
    Math.hypot(Math.max(0, Math.abs(q.x - t.x) - t.r), Math.max(0, Math.abs(q.z - t.z) - t.r));
  // Diagonals of equal depth past MEET_DEPTH, nearest the corner first; along each, from x's side.
  for (let s = 0; s <= 2 * steps; s++) {
    for (let a = Math.max(0, s - steps); a <= Math.min(s, steps); a++) {
      const q = {
        x: CORNER_X.at + CORNER_X.inward * (MEET_DEPTH + a * SEARCH_STEP),
        z: CORNER_Z.at + CORNER_Z.inward * (MEET_DEPTH + (s - a) * SEARCH_STEP),
      };
      if (TREES.every((t) => gap(q, t) >= TRUNK_CLEAR)) return q;
    }
  }
  throw new Error('the forest has no clearing for a meeting place');
}

/** Metres behind the workshop's back wall its meeting place is. */
const BEHIND = 1.5;
function behindWorkshop(): Spot[] {
  const p = prop('workshop');
  return huddle(toWorld(p, 0, -(p.d / 2 + BEHIND)), frame(p).right);
}

/**
 * Among field3's bean poles: in the gap between its two middle rows, squashed along them. The rows lie 1 m apart across
 * the field, `Math.floor(d - 0.5)` of them centred on it (render/base.ts field), so with an even count a gap is at the
 * centre and with an odd one half a metre off it.
 */
function amongPoles(): Spot[] {
  const p = prop('field3'), rows = Math.floor(p.d - 0.5);
  return huddle(toWorld(p, 0, rows % 2 === 0 ? 0 : 0.5), frame(p).right, 0.65, 0.2);
}

/** A walk-in house's prop and its kind. */
function house(id: string): BaseProp & { kind: Parameters<typeof roomItems>[1] } {
  const p = prop(id);
  if (!isWalkIn(p.kind)) throw new Error(`${id} is not a walk-in house`);
  return p as BaseProp & { kind: Parameters<typeof roomItems>[1] };
}

/** A point in house `id`'s own frame (core/houseRooms: x along its front, z out of it) in world metres. */
const inHouse = (id: string, x: number, z: number): Pt => toWorld(prop(id), x, z);

/**
 * Beside each of a house's beds (part 6b), named by their spots (`bed.0`, `cot.hollis`), facing it: where its sleeper
 * stands as they come to bed and as they get up, or the hurt before they lie down on the healer's cot.
 */
function besideBeds(id: string, spots: readonly string[]): Spot[] {
  const p = house(id);
  return spots.map((spot) => {
    const { stand } = bedPlaces(id, p.kind, spot), at = inHouse(id, stand.x, stand.z);
    return { ...at, yaw: yawToward(at, inHouse(id, stand.toward.x, stand.toward.z)) };
  });
}

/** How far from the bell rope's foot the ringer stands, inside the tower's ground room, facing it (part 6b). */
const AT_ROPE = 0.5;
/** The bell tower's one slot: by the rope in its ground room, where the lookout rings the dusk bell, facing it. */
function byRope(): Spot[] {
  const rope = roomItems('bellTower', 'bellTower').find((i) => i.spot === 'rope')!;
  const at = inHouse('bellTower', rope.x, rope.z + AT_ROPE);
  return [{ ...at, yaw: yawToward(at, inHouse('bellTower', rope.x, rope.z)) }];
}

const HUT_BEDS = ['bed.0', 'bed.1', 'bed.2'] as const;

/** Each place's spots, built from the layout by its own function: the bake's source. */
const BUILDERS: Readonly<Record<PlaceId, () => readonly Spot[]>> = {
  cookhouse: eatingArc,
  campfire: fireRing,
  hut1: () => atDoor('hut1', HUT_ALONG), hut2: () => atDoor('hut2', HUT_ALONG), hut3: () => atDoor('hut3', HUT_ALONG),
  hut4: () => atDoor('hut4', HUT_ALONG), hut5: () => atDoor('hut5', HUT_ALONG), hut6: () => atDoor('hut6', HUT_ALONG),
  gateN: () => byGate('N', true), gateE: () => byGate('E', true), gateS: () => byGate('S', true), gateW: () => byGate('W', true),
  outN: () => byGate('N', false), outE: () => byGate('E', false), outS: () => byGate('S', false), outW: () => byGate('W', false),
  chartHouse: () => atDoor('chartHouse', frontAlong(3)),
  bellTower: byRope,
  healer: () => atDoor('healer', frontAlong(3)),
  workshop: () => atDoor('workshop', frontAlong(4)),
  pen: () => atDoor('pen', frontAlong(3)),
  fields: () => fieldEdge(4),
  forestEdge,
  cage: hatchRim,
  meetForest: () => huddle(forestClearing(), { x: 1, z: 0 }),
  meetWorkshop: behindWorkshop,
  meetCrops: amongPoles,
  hut1Beds: () => besideBeds('hut1', HUT_BEDS), hut2Beds: () => besideBeds('hut2', HUT_BEDS), hut3Beds: () => besideBeds('hut3', HUT_BEDS),
  hut4Beds: () => besideBeds('hut4', HUT_BEDS), hut5Beds: () => besideBeds('hut5', HUT_BEDS), hut6Beds: () => besideBeds('hut6', HUT_BEDS),
  workshopCot: () => besideBeds('workshop', ['cot.hollis']),
  healerCots: () => besideBeds('healer', ['cot.0', 'cot.1']),
};

/** Every place's spots, built from the base's geometry now (what the bake writes down, and what the tests check the baked data against). */
export function buildSpotTable(): Record<PlaceId, Spot[]> {
  return Object.fromEntries((Object.keys(BUILDERS) as PlaceId[]).map((id) => [id, BUILDERS[id]().map((s) => ({ x: s.x, z: s.z, yaw: s.yaw }))])) as Record<PlaceId, Spot[]>;
}

/** Every place, as BUILDERS lists them (reading this builds nothing: PLACE_SLOTS' keys are the same, but reading a count builds that place). */
export const PLACE_IDS: readonly PlaceId[] = Object.keys(BUILDERS) as PlaceId[];

/**
 * The spots, a place at a time on first use, made from the baked data (a few objects each): the title's first paint
 * waits for every module's top-level code, and no one needs a spot until a world is on screen. A module that reads a
 * place when it loads makes that place and no other (people/duties reads two); the rest are warmed while the title
 * idles (people/warm.ts).
 */
const SPOTS = new Map<PlaceId, readonly Spot[]>();
const spotsOf = (id: PlaceId): readonly Spot[] => {
  let spots = SPOTS.get(id);
  if (!spots) SPOTS.set(id, (spots = Object.freeze(baked[id].map(([x, z, yaw]) => Object.freeze({ x, z, yaw }))))); // shared (sharedSpot): frozen
  return spots;
};

/** Makes place `id`'s spots now if they are not made yet. Throws for a place there is not. */
export function warmPlace(id: PlaceId): void {
  if (!Object.hasOwn(BUILDERS, id)) throw new RangeError(`there is no place ${id}`);
  spotsOf(id);
}

/** How many places have had their spots made from the baked data: all of them once everything has read them, 0 before any. */
export const placeBuilds = (): number => SPOTS.size;
/** How many times every place's spots have been made: 1 once they all are, 0 before. */
export const placesBuilds = (): number => Math.floor(SPOTS.size / PLACE_IDS.length);

/** How many slots each place has: a plain table to read, whose numbers are read off a place's spots on first read of each. */
export const PLACE_SLOTS: Readonly<Record<PlaceId, number>> = Object.defineProperties(
  {} as Record<PlaceId, number>,
  Object.fromEntries(PLACE_IDS.map((id) => [id, { enumerable: true, get: () => spotsOf(id).length }])),
);

/** Where the whisperers meet (routine meetingPlace picks one a day): three huddled slots each, near cover. */
export const MEETING_PLACES: readonly PlaceId[] = ['meetForest', 'meetWorkshop', 'meetCrops'];

/** Slot `slot` of `place`, a fresh copy; throws for a slot the place does not have. */
export function placeSpot(place: PlaceId, slot: number): Spot {
  const s = sharedSpot(place, slot);
  return { x: s.x, z: s.z, yaw: s.yaw };
}

/**
 * placeSpot's spot without the copy: the one shared spot itself, frozen, for a reader every frame that takes what it
 * needs from it (people/routine). Throws as placeSpot does.
 */
export function sharedSpot(place: PlaceId, slot: number): Readonly<Spot> {
  const all = Object.hasOwn(BUILDERS, place) ? spotsOf(place) : NO_SPOTS;
  if (!Number.isInteger(slot) || slot < 0 || slot >= all.length) throw new RangeError(`${place} has no slot ${slot}`);
  return all[slot];
}
const NO_SPOTS: readonly Spot[] = [];

/** Where someone lies in a bed: their feet (the figure's root) at (x, z), facing the pillow along `yaw`, `y` m up on its mattress. */
export interface Lie extends Spot {
  y: number;
}

/** The houses and bed spots of the places beside beds, slot by slot. */
const BEDS_OF: Partial<Readonly<Record<PlaceId, readonly [house: string, spots: readonly string[]]>>> = {
  hut1Beds: ['hut1', HUT_BEDS], hut2Beds: ['hut2', HUT_BEDS], hut3Beds: ['hut3', HUT_BEDS], hut4Beds: ['hut4', HUT_BEDS],
  hut5Beds: ['hut5', HUT_BEDS], hut6Beds: ['hut6', HUT_BEDS], workshopCot: ['workshop', ['cot.hollis']], healerCots: ['healer', ['cot.0', 'cot.1']],
};
const LIES = new Map<PlaceId, readonly Readonly<Lie>[]>();

/**
 * Where whoever comes to slot `slot` of a place beside beds (hut1Beds, workshopCot, healerCots) lies down: on the bed
 * the slot stands beside (part 6b), the same frozen object every call; null for any other place. Made on first use
 * from the rooms' layout (a few numbers), not baked: people/routine reads it for everyone asleep or hurt, every frame.
 */
export function lieSpot(place: PlaceId, slot: number): Readonly<Lie> | null {
  const of = BEDS_OF[place];
  if (of === undefined) return null;
  let lies = LIES.get(place);
  if (!lies) {
    const [id, spots] = of, p = house(id);
    LIES.set(place, (lies = Object.freeze(spots.map((spot) => {
      const { lie } = bedPlaces(id, p.kind, spot), at = inHouse(id, lie.x, lie.z);
      return Object.freeze({ ...at, yaw: yawToward(at, inHouse(id, lie.toward.x, lie.toward.z)), y: MATTRESS_TOP });
    }))));
  }
  return lies[slot] ?? null;
}

/**
 * Where `hut` and `hutSlot` (people/cast) sleep: the place beside their bed in that hut, and its slot. Hollis's hut is
 * the workshop's cot itself, beside which he gets up.
 */
export function bedOf(hut: PlaceId, hutSlot: number): { place: PlaceId; slot: number } {
  if (hut === 'workshopCot') return { place: 'workshopCot', slot: hutSlot };
  if (!/^hut[1-6]$/.test(hut)) throw new RangeError(`nobody sleeps at ${hut}`);
  return { place: `${hut as 'hut1'}Beds`, slot: hutSlot };
}
