import { CONFIG } from '../config';
import { CELL_COUNT, DIRS, canPass, edgeOfSide, type Dir } from './grid';
import type { Layout } from './layout';
import { rngFor } from './rng';
import { isYard, ringDist, sectorOfCell, SECTORS } from './sectors';
import type { World } from './world';

export interface HideSpot { id: number; cell: number; side: Dir }
export interface ExitPlacement { cell: number; side: Dir; sector: number }

/** Ring distance that splits the inner maze from the outer one for hide-spot density. */
const OUTER_RING = 11;
/** One hide spot per this many non-Yard cells: inside / outside OUTER_RING. */
const HIDE_EVERY_INNER = 12;
const HIDE_EVERY_OUTER = 7;
const EXIT_RING = 15;
const BURROW_MIN_RING = 13;

/** The outer boundary, or a fixed wall that is not a gate or a vault door. */
export function isPermanentWall(layout: Layout, c: number, d: Dir): boolean {
  const e = edgeOfSide(c, d);
  if (e < 0) return true;
  if (Object.values(layout.base.gateEdges).includes(e)) return false;
  if (layout.vaults.some((v) => v.door === e)) return false;
  return layout.fixed[e] === 1;
}

export const permanentSides = (layout: Layout, c: number): Dir[] => DIRS.filter((d) => isPermanentWall(layout, c, d));

export type Corner = 'NE' | 'SE' | 'SW' | 'NW';
/** A wall side the landmark backs onto, or the corner it stands in when no wall is free. */
export type LandmarkSpot = Dir | Corner;

const OPPOSITE: Record<Dir, Dir> = { N: 'S', E: 'W', S: 'N', W: 'E' };
const CORNERS: readonly Corner[] = ['NE', 'SE', 'SW', 'NW'];

/**
 * Where the landmark of `cell` stands: a permanent wall that holds no page, hide spot or exit, preferring one seen
 * head-on through an opening across the cell, so it shows from down that corridor. With no such wall, the corner
 * whose two sides are most often walled.
 */
export function landmarkSpot(world: World, cell: number): LandmarkSpot {
  const taken = new Set([...world.pages, ...world.hideSpots, world.exit].filter((f) => f.cell === cell).map((f) => f.side));
  const free = permanentSides(world, cell).filter((d) => !taken.has(d));
  const wall = free.find((d) => canPass(world.base.walls, cell, OPPOSITE[d])) ?? free[0];
  if (wall) return wall;
  const walled = (c: Corner) => [c[0], c[1]].filter((d) => !canPass(world.base.walls, cell, d as Dir)).length;
  return CORNERS.reduce((best, c) => (walled(c) > walled(best) ? c : best));
}

/** Exit door on the outer boundary at ring 15, in a sector that holds neither vault. */
export function placeExit(layout: Layout): ExitPlacement {
  const vaultSectors = new Set(layout.vaults.map((v) => v.sector));
  const vaultCells = new Set(layout.vaults.map((v) => v.cell));
  const candidates: number[] = [];
  for (let c = 0; c < CELL_COUNT; c++) {
    if (ringDist(c) !== EXIT_RING || vaultCells.has(c) || vaultSectors.has(sectorOfCell(c))) continue;
    candidates.push(c);
  }
  if (candidates.length === 0) throw new Error(`seed ${layout.seed}: no exit cell at ring ${EXIT_RING} outside the vault sectors`);
  const cell = rngFor(layout.seed, 'exit').pick(candidates);
  // A corner cell has two boundary sides; the first in DIRS order wins.
  const side = DIRS.find((d) => edgeOfSide(cell, d) === -1)!;
  return { cell, side, sector: sectorOfCell(cell) };
}

/** Hide spots on permanent walls, at most one per cell, denser in the outer maze. */
export function placeHideSpots(layout: Layout, exitCell: number): HideSpot[] {
  const rng = rngFor(layout.seed, 'hide');
  const vaultCells = new Set(layout.vaults.map((v) => v.cell));
  const inner: number[] = [];
  const outer: number[] = [];
  let innerCells = 0;
  let outerCells = 0;
  for (let c = 0; c < CELL_COUNT; c++) {
    if (isYard(c)) continue;
    const isOuter = ringDist(c) >= OUTER_RING;
    if (isOuter) outerCells++; else innerCells++;
    if (vaultCells.has(c) || c === exitCell || permanentSides(layout, c).length === 0) continue;
    (isOuter ? outer : inner).push(c);
  }
  const targetInner = Math.round(innerCells / HIDE_EVERY_INNER);
  const targetOuter = Math.round(outerCells / HIDE_EVERY_OUTER);
  if (inner.length < targetInner || outer.length < targetOuter) {
    throw new Error(`seed ${layout.seed}: not enough permanent-wall cells for hide spots (inner ${inner.length}/${targetInner}, outer ${outer.length}/${targetOuter})`);
  }
  const cells = [...rng.shuffle(inner).slice(0, targetInner), ...rng.shuffle(outer).slice(0, targetOuter)].sort((a, b) => a - b);
  return cells.map((cell, id) => ({ id, cell, side: rng.pick(permanentSides(layout, cell)) }));
}

/** One burrow per sector, far from the Yard, never in a vault or the exit cell. */
export function placeBurrows(layout: Layout, exitCell: number): number[] {
  const rng = rngFor(layout.seed, 'burrow');
  const vaultCells = new Set(layout.vaults.map((v) => v.cell));
  const bySector: number[][] = SECTORS.map(() => []);
  for (let c = 0; c < CELL_COUNT; c++) {
    if (ringDist(c) < BURROW_MIN_RING || vaultCells.has(c) || c === exitCell) continue;
    bySector[sectorOfCell(c)].push(c);
  }
  return bySector.map((cells, s) => {
    if (cells.length === 0) throw new Error(`seed ${layout.seed}: no burrow cell in sector ${s} at ring >= ${BURROW_MIN_RING}`);
    return rng.pick(cells);
  });
}

/** The exit code: 6 distinct glyph ids drawn from the 12-glyph set. */
export function makeCode(seed: number): number[] {
  const ids = Array.from({ length: CONFIG.GLYPHS }, (_, i) => i);
  return rngFor(seed, 'code').shuffle(ids).slice(0, CONFIG.PAGES);
}
