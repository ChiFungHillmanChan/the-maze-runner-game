import { CELL_COUNT, SIDE_UNIT, WALL_FACE, anchorOf, cellCenter, type Dir } from '../core/grid';
import { permanentSides } from '../core/placements';
import { rngFor } from '../core/rng';
import { inSealed } from '../core/sealed';
import type { World } from '../core/world';
import type { Spot } from '../people/places';
import type { NameSource } from './huskNames';
import { S18W } from './script/s18w';

// Where the world's things are (beta spec §3.2, §10.2): Juno's note on vault 1's wall, the door tool on vault 2's floor,
// Arlo's note on a wall of the sealed zone's small maze, and the `// TODO` cell (the exit's place on the outer wall).
// Pure, the same for a world; the world beat uses them and render/worldLooks draws them.

/** A note on a wall: what learns a Husk's name (story/huskNames), its words, and where it hangs. */
export interface WallNote {
  source: NameSource;
  text: string;
  cell: number;
  side: Dir;
  /** The use point: the cell's anchor toward the wall. */
  at: { x: number; z: number };
  /** The face's centre, facing into the corridor: where the note is drawn. */
  wall: Spot;
}

export interface WorldSpots {
  juno: WallNote;
  arlo: WallNote;
  /** The door tool, lying in vault 2's cell. */
  tool: { cell: number; x: number; z: number };
  /** The `// TODO` cell: the exit's cell and side, its use point and its face. */
  todo: { cell: number; side: Dir; at: { x: number; z: number }; wall: Spot };
}

/** The centre of `cell`'s face on `side`, facing into the corridor (as story/rootWalls draws a root wall). */
export function faceSpot(cell: number, side: Dir): Spot {
  const [ux, uz] = SIDE_UNIT[side], mid = cellCenter(cell);
  return { x: mid.x + ux * WALL_FACE, z: mid.z + uz * WALL_FACE, yaw: Math.atan2(-ux, -uz) };
}

const note = (source: NameSource, text: string, cell: number, side: Dir): WallNote => ({
  source, text, cell, side, at: anchorOf(cell, side), wall: faceSpot(cell, side),
});

const byWorld = new WeakMap<World, WorldSpots>();

/** The world's spots, memoised. Throws, naming the seed, when the sealed zone has no wall free for Arlo's note. */
export function worldSpots(world: World): WorldSpots {
  const known = byWorld.get(world);
  if (known) return known;
  const rng = rngFor(world.seed, 'world.spots');
  const taken = (cell: number): Set<Dir> => new Set(world.pages.filter((p) => !p.held && p.cell === cell).map((p) => p.side));
  const v1 = world.vaults[0].cell;
  const v1Sides = permanentSides(world, v1).filter((d) => !taken(v1).has(d));
  const junoSide = v1Sides.length > 0 ? rng.pick(v1Sides) : permanentSides(world, v1)[0] ?? 'N';
  const pageCells = new Set(world.pages.map((p) => p.cell));
  const hideCells = new Set(world.hideSpots.map((h) => h.cell));
  const sealedCells: number[] = [];
  for (let c = 0; c < CELL_COUNT; c++) {
    if (!inSealed(world.base.sealed, c) || c === world.exit.cell || c === world.base.sealed.inside) continue;
    if (pageCells.has(c) || hideCells.has(c) || permanentSides(world, c).length === 0) continue;
    sealedCells.push(c);
  }
  if (sealedCells.length === 0) throw new Error(`seed ${world.seed}: no wall in the sealed zone for Arlo's note`);
  const arloCell = rng.pick(sealedCells);
  const v2 = cellCenter(world.vaults[1].cell);
  const spots: WorldSpots = {
    juno: note('juno.vault', S18W['world.juno'], v1, junoSide),
    arlo: note('arlo.sealed', S18W['world.arlo'], arloCell, rng.pick(permanentSides(world, arloCell))),
    tool: { cell: world.vaults[1].cell, x: v2.x, z: v2.z },
    todo: { cell: world.exit.cell, side: world.exit.side, at: anchorOf(world.exit.cell, world.exit.side), wall: faceSpot(world.exit.cell, world.exit.side) },
  };
  byWorld.set(world, spots);
  return spots;
}
