import { CELL_COUNT, DIRS, SIDE_UNIT, WALL_FACE, anchorOf, cellCenter, cellXY, type Dir } from '../core/grid';
import { permanentSides } from '../core/placements';
import { rngFor } from '../core/rng';
import { coreDoorSide } from '../core/sealed';
import type { World } from '../core/world';
import { burntFlag, type Breakable, type Flags } from '../people/breakables';
import type { Spot } from '../people/places';
import type { Pt } from './beat';
import { socketSite } from './beats/fire';
import { barredCells } from './sites';

// The root walls (stage 6, spec 9.2; the plan's Decisions 3 and 4): grey root grows over four walls by the sealed zone.
// The right one, root.0, grows over the sealed door itself, on the core door's outside cell; three decoys grow on
// permanent wall faces 3 to 8 cells from it, picked by the seed. Each is a stage 8 piece of kind 'root', which only fire
// breaks: burning the right one opens the door, and a wrong one is ending 15. Pure.

export const RIGHT_ROOT = 'root.0';
export const ROOT_DECOYS = 3;
/** Manhattan cells from sealed.outside a decoy stands, at least. */
export const ROOT_NEAR = 3;
/** And at most. */
export const ROOT_FAR = 8;
/** Metres from a wall's use point its burn reaches. */
export const ROOT_REACH = 2.2;

export interface RootWall {
  /** 'root.0' .. 'root.3'. */
  id: string;
  right: boolean;
  cell: number;
  side: Dir;
  /** The use point: the cell's anchor toward the wall (anchorOf), as socketSite's. */
  at: Pt;
  /** At the use point, facing the wall: where a scene at it is filmed from. */
  spot: Spot;
  /** The face's centre, facing into the corridor: where the prop is drawn. */
  wall: Spot;
}

/** Half the thickness of a root wall's box, either side of the face. */
const BOX_HALF = 0.3;

/** The places on `side` of `cell`, built as socketSite builds them. */
function siteOf(cell: number, side: Dir): Pick<RootWall, 'at' | 'spot' | 'wall'> {
  const [ux, uz] = SIDE_UNIT[side];
  const mid = cellCenter(cell);
  const at = anchorOf(cell, side);
  return {
    at,
    spot: { x: at.x, z: at.z, yaw: Math.atan2(ux, -uz) },
    wall: { x: mid.x + ux * WALL_FACE, z: mid.z + uz * WALL_FACE, yaw: Math.atan2(-ux, -uz) },
  };
}

const manhattan = (a: number, b: number): number => {
  const [ax, ay] = cellXY(a), [bx, by] = cellXY(b);
  return Math.abs(ax - bx) + Math.abs(ay - by);
};

const byWorld = new WeakMap<World, readonly RootWall[]>();

/** [the right one, then the decoys], memoised per world. Throws, naming the seed, when too few walls can take a decoy. */
export function rootWalls(world: World): readonly RootWall[] {
  const known = byWorld.get(world);
  if (known) return known;
  const { sealed } = world.base;
  const right: RootWall = { id: RIGHT_ROOT, right: true, cell: sealed.outside, side: coreDoorSide(sealed), ...socketSite(world) };
  const barred = barredCells(world);
  const pageCells = new Set(world.pages.map((p) => p.cell));
  const candidates: { cell: number; side: Dir }[] = [];
  for (let c = 0; c < CELL_COUNT; c++) {
    const d = manhattan(c, sealed.outside);
    if (d < ROOT_NEAR || d > ROOT_FAR || barred(c) || pageCells.has(c)) continue;
    const sides = permanentSides(world, c);
    for (const side of DIRS) if (sides.includes(side)) candidates.push({ cell: c, side });
  }
  const rng = rngFor(world.seed, 'rootwalls');
  const decoys: RootWall[] = [];
  const used = new Set<number>();
  for (const { cell, side } of rng.shuffle(candidates)) {
    if (used.has(cell)) continue;
    used.add(cell);
    decoys.push({ id: `root.${decoys.length + 1}`, right: false, cell, side, ...siteOf(cell, side) });
    if (decoys.length === ROOT_DECOYS) break;
  }
  if (decoys.length < ROOT_DECOYS) throw new Error(`seed ${world.seed}: fewer than ${ROOT_DECOYS} cells near the sealed zone with a wall for a root`);
  const walls = Object.freeze([right, ...decoys]);
  byWorld.set(world, walls);
  return walls;
}

/** Each wall as a stage 8 piece: kind 'root', no prop, no owners, its burn's reach, and a 0.6 m slab on the face for its box. */
export function rootBreakables(world: World): readonly Breakable[] {
  return rootWalls(world).map((r): Breakable => {
    const [ux, uz] = SIDE_UNIT[r.side];
    // Along the face, half a cell's width either way; across it, BOX_HALF either side.
    const ax = Math.abs(uz) * WALL_FACE + Math.abs(ux) * BOX_HALF, az = Math.abs(ux) * WALL_FACE + Math.abs(uz) * BOX_HALF;
    return {
      id: r.id, kind: 'root', prop: '', name: 'the root wall', at: r.at, reach: ROOT_REACH, spot: r.spot,
      box: { minX: r.wall.x - ax, maxX: r.wall.x + ax, minZ: r.wall.z - az, maxZ: r.wall.z + az }, owners: [],
    };
  });
}

/** The right wall is burnt: its flag, or a core door already open (spec 15). */
export function rightBurnt(flags: Flags, coreDoorOpen: boolean): boolean {
  return coreDoorOpen || Object.hasOwn(flags, burntFlag(RIGHT_ROOT));
}
