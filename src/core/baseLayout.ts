import { CONFIG } from '../config';
import type { Dir } from './grid';
import { HOUSE_FORMS, isWalkIn, roomBox, wallBoxes, type LocalBox, type WalkInKind } from './houseForm';
import { TALL, furnitureBoxes } from './houseRooms';
import { hashKey, mulberry32, rngFor } from './rng';

// The base (spec §5.3): what stands in it and where, in world metres from its centre, where the cage hatch is. North is
// -z. render/base.ts builds it; game/collision.ts collides with BASE_SOLIDS. The layout is the same in every world.

export type BaseKind =
  | 'cage' | 'cookhouse' | 'healer' | 'workshop' | 'chartHouse' | 'bellTower' | 'hut' | 'shelter' | 'field' | 'pen' | 'campfire'
  | 'board' | 'woodpile' | 'herbBed';

/**
 * One thing in the base, centred at (x, z): `w` m wide along its front and `d` m deep, unturned along x and z; `turn` 1
 * swaps them (w along z). A solid prop is solid in its whole footprint; the fields and the herb bed are walkable and the
 * shelter is walked into (its walls are solid instead, BASE_SOLIDS).
 */
export interface BaseProp {
  id: string;
  kind: BaseKind;
  x: number;
  z: number;
  w: number;
  d: number;
  turn: 0 | 1;
  solid: boolean;
}

/** An axis-aligned box on the ground, world metres. */
export interface BaseBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** A walk-in house's wall (part 6): it always cuts the chase camera's arm, however thin (game/chase isThin). */
  wall?: true;
  /** A walk-in house's furniture: it stops a body, but a camera or a look passes over it. */
  furniture?: true;
  /** Furniture as high as a face (houseRooms TALL: a hearth, a shelf of jars): a talk's camera is not put behind it. */
  tall?: true;
}

export interface Tree {
  x: number;
  z: number;
  /** The trunk's radius at the foot. */
  r: number;
}

/** Metres from the base centre to the middle of its walls. */
const BASE_HALF = ((CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1) * CONFIG.CELL) / 2;
/**
 * Metres from the base centre to the inner face of its walls (people/runnerPlaces lays the runner test's course out from
 * it). Not grid's WALL_FACE, which is from a cell's centre to its own walls.
 */
export const BASE_WALL_FACE = BASE_HALF - CONFIG.WALL_T / 2;
/** Everything stands this far in from the walls. */
const MARGIN = 6;
/** The outer limit of anything in the base, on either axis. */
const INNER = BASE_WALL_FACE - MARGIN;
/** Half the width of the two cross paths, gate to gate along x = 0 and z = 0. */
const PATH_HALF = 4;
/** Nothing solid (nor a field) comes nearer the base's centre lines than this on either axis (ruling R2). */
const CLEAR = PATH_HALF + 4;
/** Half the width of the path from a door to the cross path. */
const SPUR_HALF = 1;
/** Metres out from the middle of a building's front to where someone stands at its door. */
const DOOR_STEP = 1.2;
/** The shelter's walls are this thick. */
export const SHELTER_WALL = 0.25;
/** The shelter's roof: its underside's height at the back wall and at the open front (m), and how far it runs on past the front. */
export const SHELTER_ROOF = Object.freeze({ back: 2.3, front: 2.75, eave: 0.35 });
/** The bedroll lies this far from the shelter's back wall, and is used from `BED_REACH` m nearer its front. */
const BED_GAP = 0.1;
const BED_HALF_WIDTH = 0.4;
const BED_REACH = 0.45;

const prop = (id: string, kind: BaseKind, x: number, z: number, w: number, d: number, turn: 0 | 1 = 0, solid = true): BaseProp =>
  ({ id, kind, x, z, w, d, turn, solid });

/**
 * The layout. NW is the forest (TREES); NE the Chart House by the hatch, the pen, four fields and the bell tower by the
 * east gate; SE the campfire by the hatch, the shelter and six huts in two rows; SW the cookhouse, the healer's house
 * and the workshop, with the duty board on the way to them, the woodpile south of the workshop and the herb bed south of the
 * healer's. Every building faces the cross path its turn points at (frontOf), with a clear path to it.
 */
export const BASE_PROPS: readonly BaseProp[] = [
  prop('cage', 'cage', 0, 0, 3, 3),
  // NE
  prop('chartHouse', 'chartHouse', 15, -14, 10, 7),
  prop('pen', 'pen', 38, -17, 16, 9),
  prop('bellTower', 'bellTower', 59, -12, 4.5, 4.5),
  prop('field1', 'field', 26, -34, 16, 11, 0, false),
  prop('field2', 'field', 45, -34, 16, 11, 0, false),
  prop('field3', 'field', 26, -49, 16, 11, 0, false),
  prop('field4', 'field', 45, -49, 16, 11, 0, false),
  // SE
  prop('campfire', 'campfire', 12, 12, 2, 2),
  prop('shelter', 'shelter', 20, 12.5, 4.5, 4, 0, false),
  prop('hut1', 'hut', 20, 24, 5, 4.5, 1),
  prop('hut2', 'hut', 20, 36, 5, 4.5, 1),
  prop('hut3', 'hut', 20, 48, 5, 4.5, 1),
  prop('hut4', 'hut', 40, 30, 5, 4.5, 1),
  prop('hut5', 'hut', 40, 42, 5, 4.5, 1),
  prop('hut6', 'hut', 40, 54, 5, 4.5, 1),
  // SW
  prop('cookhouse', 'cookhouse', -20, 16, 12, 8),
  prop('healer', 'healer', -42, 16, 10, 7),
  prop('workshop', 'workshop', -18, 38, 12, 9, 1),
  // The duties' stations (ruling C12)
  prop('dutyBoard', 'board', -10, 10, 2.4, 0.3),
  prop('woodpile', 'woodpile', -12, 50, 3, 1.5, 1),
  prop('herbBed', 'herbBed', -42, 28, 8, 4, 0, false),
];

/** The ground a prop covers. */
export function footprint(p: BaseProp): BaseBox {
  const hx = (p.turn ? p.d : p.w) / 2, hz = (p.turn ? p.w : p.d) / 2;
  return { minX: p.x - hx, maxX: p.x + hx, minZ: p.z - hz, maxZ: p.z + hz };
}

const FRONT_KINDS: ReadonlySet<BaseKind> = new Set(['cookhouse', 'healer', 'workshop', 'chartHouse', 'bellTower', 'hut', 'shelter', 'pen']);

/** The kinds with a door (the pen's is its gate): the buildings people will stand at. */
export const hasFront = (kind: BaseKind): boolean => FRONT_KINDS.has(kind);

/** The side a prop's front faces: toward the cross path its turn points at, so turn 0 faces z = 0 and turn 1 faces x = 0. */
export function frontOf(p: BaseProp): Dir {
  if (p.turn === 0) return p.z < 0 ? 'S' : 'N';
  return p.x < 0 ? 'E' : 'W';
}

/**
 * A point in a prop's own frame to the world: `along` its front (to the right, seen from outside facing it) and `out`
 * of it (0 at the centre, d / 2 at the front face).
 */
export function toWorld(p: BaseProp, along: number, out: number): { x: number; z: number } {
  switch (frontOf(p)) {
    // A turn about the vertical: a front facing S is unturned, so `along` runs east there.
    case 'S': return { x: p.x + along, z: p.z + out };
    case 'N': return { x: p.x - along, z: p.z - out };
    case 'E': return { x: p.x + out, z: p.z - along };
    case 'W': return { x: p.x - out, z: p.z + along };
  }
}

/** The box spanning `along` a0..a1 and `out` o0..o1 in the prop's frame. */
function boxIn(p: BaseProp, a0: number, a1: number, o0: number, o1: number): BaseBox {
  const a = toWorld(p, a0, o0), b = toWorld(p, a1, o1);
  return { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) };
}

/** Where someone stands at a building's door: DOOR_STEP out from the middle of its front. */
export function doorStep(p: BaseProp): { x: number; z: number } {
  return toWorld(p, 0, p.d / 2 + DOOR_STEP);
}

/** The player's shelter, where the bedroll is. */
export const SHELTER: BaseProp = BASE_PROPS.find((p) => p.kind === 'shelter')!;

/** The shelter's three walls: the back and both sides, the front left open. */
export function shelterWalls(p: BaseProp): BaseBox[] {
  const hw = p.w / 2, hd = p.d / 2, t = SHELTER_WALL;
  return [boxIn(p, -hw, hw, -hd, -hd + t), boxIn(p, -hw, -hw + t, -hd + t, hd), boxIn(p, hw - t, hw, -hd + t, hd)];
}

/**
 * Where the bedroll is used: inside the shelter, just in front of the bedroll, which lies across the shelter by its
 * back wall. game/interact.ts answers it only from inside the shelter.
 */
export const BEDROLL_ANCHOR: { readonly x: number; readonly z: number } =
  toWorld(SHELTER, 0, -SHELTER.d / 2 + SHELTER_WALL + BED_GAP + BED_HALF_WIDTH + BED_REACH);
/** Metres from the bedroll anchor back to the middle of the bedroll. */
export const BED_OFFSET = BED_REACH;

/** Where the alpha started a run: south of the hatch on the cross path, facing it (ruling R11). Kept for the dev bench and the shots. */
export const SPAWN = { x: 0, z: 6, yaw: 0 } as const;

/** Metres in from the shelter's open front where the player wakes: far enough from its back wall for the chase camera to sit behind them. */
const WAKE_IN = 0.7;

const SHELTER_FACES = frontOf(SHELTER);
/**
 * How high a camera at (x, z) may be for the shelter's roof: its underside there; past the front, higher by two metres a
 * metre, so a camera following you out rises clear of the thatch without a jump; Infinity anywhere else. Makes nothing.
 */
export function shelterRoof(x: number, z: number): number {
  const dx = x - SHELTER.x, dz = z - SHELTER.z, hd = SHELTER.d / 2, { back, front, eave } = SHELTER_ROOF;
  const across = SHELTER_FACES === 'N' || SHELTER_FACES === 'S';
  const out = across ? (SHELTER_FACES === 'S' ? dz : -dz) : SHELTER_FACES === 'E' ? dx : -dx;
  if (Math.abs(across ? dx : dz) > SHELTER.w / 2 || out < -hd) return Infinity;
  const edge = hd + eave;
  return back + (Math.min(out, edge) + hd) * ((front - back) / (2 * hd)) + 2 * Math.max(0, out - edge);
}

/**
 * Where the beta wakes the player (beta spec §3.1, §7.2, §16): in your room, just inside its open front with the
 * bedroll behind, facing out. Not by the bedroll itself: there the back wall leaves the third-person camera no room, so
 * the first frame would be in your head. A New Game starts here, a save with no spot resumes here, and every dawn save
 * holds it, so Continue and a rollback wake in the room.
 */
export const ROOM_WAKE: { readonly x: number; readonly z: number; readonly yaw: number } = Object.freeze({
  ...toWorld(SHELTER, 0, SHELTER.d / 2 - WAKE_IN),
  yaw: ({ N: 0, E: Math.PI / 2, S: Math.PI, W: -Math.PI / 2 } as const)[frontOf(SHELTER)], // forward is (sin yaw, -cos yaw)
});

/** About this many trees in the forest. */
const TREE_COUNT = 180;
/** Metres at least between two trunks' centres. */
const TREE_SPACING = 2.5;
const TREE_TRIES = 20000;

/**
 * The forest in the NW quadrant: TREE_COUNT trunks, each TREE_SPACING m or more from the next, kept INNER of the walls
 * and CLEAR of the cross paths. Seeded once (seed 1), so it is the same base in every world.
 */
export function placeTrees(): Tree[] {
  const rng = rngFor(1, 'trees');
  const out: Tree[] = [];
  for (let i = 0; i < TREE_TRIES && out.length < TREE_COUNT; i++) {
    const r = 0.25 + 0.15 * rng.next();
    const span = INNER - CLEAR - 2 * r;
    const x = -CLEAR - r - span * rng.next();
    const z = -CLEAR - r - span * rng.next();
    if (out.every((t) => Math.hypot(t.x - x, t.z - z) >= TREE_SPACING)) out.push({ x, z, r });
  }
  return out;
}

export const TREES: readonly Tree[] = placeTrees();

export type TreeKind = 'pine' | 'broadleaf';
/** Tree `i`'s kind, seeded by its index: about half each. render/base/trees draws it; what must be seen keeps clear of the pines. */
export function treeKind(i: number): TreeKind {
  return mulberry32(hashKey('treeKind', i))() < 0.5 ? 'pine' : 'broadleaf';
}
/**
 * How far a pine's boughs reach from its trunk's middle, in metres for each metre of its trunk's radius, the wind's
 * sway in it: they hang to the ground, so what stands under them is not seen. A broadleaf's leaves are overhead. Both
 * are pinned to the trees as drawn (tests/render/base/trees).
 */
export const PINE_REACH = 16.5;

/**
 * Main's lift (base detail part 3, render/base/lift): the beta leaves its winch out (its landing is a plank deck, beta
 * stage 07), so nothing in the beta's world stands here; render/base/lift still reads these numbers.
 *
 * The hatch's winch, which stands on the hatch's winch side (its frame's +z, toward the way in from the north ring):
 * its middle `reach` m from the shaft's axis, along the direction turned `turn` from the hatch frame's +z toward its +x.
 * It is `w` m along its axle (its handles included) and `d` m deep.
 */
export const HATCH_WINCH = { reach: 2.29, turn: (25 * Math.PI) / 180, w: 1.1, d: 0.65 } as const;

/**
 * The world-axis box round the winch's turned w x d rectangle. The four corners go through the hatch's own frame
 * (`toWorld`), so the box follows the hatch whichever way it faces.
 */
export function winchBox(): BaseBox {
  const hatch = BASE_PROPS.find((p) => p.kind === 'cage')!;
  const { reach, turn, w, d } = HATCH_WINCH;
  const sin = Math.sin(turn), cos = Math.cos(turn);
  // In the hatch frame as (along, out): the middle, then the half-axle along (cos, -sin) and the half-depth along (sin, cos).
  const ca = reach * sin, co = reach * cos;
  const xs: number[] = [], zs: number[] = [];
  for (const sa of [-1, 1]) for (const sd of [-1, 1]) {
    const a = ca + sa * (w / 2) * cos + sd * (d / 2) * sin;
    const o = co - sa * (w / 2) * sin + sd * (d / 2) * cos;
    const q = toWorld(hatch, a, o);
    xs.push(q.x);
    zs.push(q.z);
  }
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

// ---- The walk-in houses (base detail part 6): hollow, their walls boxes with the door's gap, their rooms furnished.

/** The walk-in houses (core/houseForm WALKIN_KINDS), in BASE_PROPS order: a house's index is its place here. */
export const WALKIN_HOUSES: readonly (BaseProp & { kind: WalkInKind })[] = BASE_PROPS.filter((p): p is BaseProp & { kind: WalkInKind } => isWalkIn(p.kind));

/** A box in prop p's own frame (x along its front, z out of it) to the world. */
const worldBox = (p: BaseProp, b: LocalBox): BaseBox => boxIn(p, b.x0, b.x1, b.z0, b.z1);

/** House p's walls as world boxes, from the footprint's edge to the inner face, the door's gap left (and each window's, with `windows`). */
export function houseWalls(p: BaseProp & { kind: WalkInKind }, windows: boolean): BaseBox[] {
  return wallBoxes(p.kind, p.w, p.d, windows).map((b) => ({ ...worldBox(p, b), wall: true as const }));
}

/** What stops a look at the walk-in houses: their walls, less the doors and the windows (you see in through the glass). */
export const HOUSE_SIGHT_WALLS: readonly BaseBox[] = WALKIN_HOUSES.flatMap((p) => houseWalls(p, true));

/** A walk-in house's room: its prop, the floor inside its walls in the world, and its ceiling (the camera keeps under it). */
export interface HouseRoom {
  readonly prop: BaseProp & { kind: WalkInKind };
  readonly box: BaseBox;
  readonly ceiling: number;
}
export const HOUSE_ROOMS: readonly HouseRoom[] = WALKIN_HOUSES.map((p) => ({ prop: p, box: worldBox(p, roomBox(p.kind, p.w, p.d)), ceiling: HOUSE_FORMS[p.kind].ceiling }));

/** The index (in WALKIN_HOUSES) of the house whose room holds (x, z), or −1 outdoors. Makes nothing. */
export function roomAt(x: number, z: number): number {
  for (let i = 0; i < HOUSE_ROOMS.length; i++) {
    const b = HOUSE_ROOMS[i].box;
    if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) return i;
  }
  return -1;
}

/**
 * Everything solid in the base, in BASE_PROPS order: each walk-in house's walls (the door's gap left) and its big
 * furniture, each other solid prop's footprint and the shelter's walls, then each trunk as the square around its
 * circle (the collision is all boxes; the square keeps the bark outside the player). The beta draws no winch by its
 * landing (render/base/yard's cage), so winchBox() is not solid here.
 */
export const BASE_SOLIDS: readonly BaseBox[] = [
  ...BASE_PROPS.flatMap((p): BaseBox[] => {
    if (isWalkIn(p.kind)) {
      const h = p as BaseProp & { kind: WalkInKind };
      return [...houseWalls(h, false), ...furnitureBoxes(p.id, h.kind).map((b) => ({ ...worldBox(p, b), furniture: true as const, ...(b.h >= TALL ? { tall: true as const } : {}) }))];
    }
    return p.solid ? [footprint(p)] : p.kind === 'shelter' ? shelterWalls(p) : [];
  }),
  ...TREES.map((t) => ({ minX: t.x - t.r, maxX: t.x + t.r, minZ: t.z - t.r, maxZ: t.z + t.r })),
];

/** The path from a building's front straight to the cross path it faces, SPUR_HALF either side of its middle. */
function spur(p: BaseProp): BaseBox {
  const b = footprint(p);
  switch (frontOf(p)) {
    case 'S': return { minX: p.x - SPUR_HALF, maxX: p.x + SPUR_HALF, minZ: b.maxZ, maxZ: -PATH_HALF };
    case 'N': return { minX: p.x - SPUR_HALF, maxX: p.x + SPUR_HALF, minZ: PATH_HALF, maxZ: b.minZ };
    case 'E': return { minX: b.maxX, maxX: -PATH_HALF, minZ: p.z - SPUR_HALF, maxZ: p.z + SPUR_HALF };
    case 'W': return { minX: PATH_HALF, maxX: b.minX, minZ: p.z - SPUR_HALF, maxZ: p.z + SPUR_HALF };
  }
}

/** The worn paths: the two cross paths, gate to gate (north-south first), then one from each building's door. */
export const BASE_PATHS: readonly BaseBox[] = [
  { minX: -PATH_HALF, maxX: PATH_HALF, minZ: -BASE_WALL_FACE, maxZ: BASE_WALL_FACE },
  { minX: -BASE_WALL_FACE, maxX: BASE_WALL_FACE, minZ: -PATH_HALF, maxZ: PATH_HALF },
  ...BASE_PROPS.filter((p) => hasFront(p.kind)).map(spur),
];
