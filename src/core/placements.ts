import { CONFIG } from '../config';
import { CELL_COUNT, DIRS, MID, N, canPass, edgeOfSide, neighbor, type Dir } from './grid';
import type { Layout } from './layout';
import { rngFor, type Rng } from './rng';
import { inSealed } from './sealed';
import { isYard, ringDist, sectorOfCell, SECTORS } from './sectors';
import type { World } from './world';

// ---- what of each landmark is solid: where render/ builds them and game/ collides (the base's own props: baseLayout) ----

/** A landmark's solid base in its wall frame: from x0 to x1 along the face, and `depth` from the face into the cell. */
export interface Footprint {
  x0: number;
  x1: number;
  depth: number;
}

/**
 * What the player bumps into of each landmark that render/landmarks.ts builds: its parts below head height, cut to
 * PROP_REACH (game/collision.ts) along the face. Higher parts may overhang it, but the eye stays a player radius from
 * the box. tests/render/props.test.ts fails when a builder changes under these numbers.
 */
export const LANDMARK_FOOTPRINT: Readonly<Record<string, Footprint>> = {
  statue: { x0: -0.88, x1: 0.95, depth: 1.05 },
  fountain: { x0: -0.95, x1: 0.95, depth: 1.15 },
  sun: { x0: -0.68, x1: 0.68, depth: 0.8 },
  arch: { x0: -0.95, x1: 0.95, depth: 1.0 },
  stones: { x0: -0.95, x1: 0.95, depth: 1.0 },
  tree: { x0: -0.5, x1: 0.5, depth: 1.0 },
  bell: { x0: -0.95, x1: 0.95, depth: 0.85 },
  eye: { x0: -0.5, x1: 0.5, depth: 0.8 },
};

export interface HideSpot { id: number; cell: number; side: Dir }
export interface ExitPlacement { cell: number; side: Dir; sector: number }
/** A bare face a note can hang on, read from `cell`: the wall on its side `side` (what it says: story/mazeNotes). */
export interface NoteSpot { cell: number; side: Dir }

/** Ring distance that splits the inner maze from the outer one for hide-spot density. */
const OUTER_RING = 45;
/** One hide spot per this many non-Yard cells: inside / outside OUTER_RING. */
const HIDE_EVERY_INNER = 12;
const HIDE_EVERY_OUTER = 7;
/** The exit is cut into the outer boundary wall, the outermost ring, inside the sealed block. */
const EXIT_RING = MID;
/** Burrows in a crowded zone may stand closer than CONFIG.HUSKS.spacing, but never closer than this (Chebyshev). */
const BURROW_MIN_SPACING = 3;

/** The outer boundary, or a fixed wall that is not a gate, a vault door or the core door. */
export function isPermanentWall(layout: Layout, c: number, d: Dir): boolean {
  const e = edgeOfSide(c, d);
  if (e < 0) return true;
  if (Object.values(layout.base.gateEdges).includes(e)) return false;
  if (layout.vaults.some((v) => v.door === e) || e === layout.base.sealed.door) return false;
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

/**
 * Exit door in the outer boundary wall of the sealed block, on one of its grid-boundary cells, facing out. The block's
 * zone holds neither vault (placeVaults).
 */
export function placeExit(layout: Layout): ExitPlacement {
  const candidates: number[] = [];
  for (let c = 0; c < CELL_COUNT; c++) if (ringDist(c) === EXIT_RING && inSealed(layout.base.sealed, c)) candidates.push(c);
  if (candidates.length === 0) throw new Error(`seed ${layout.seed}: no exit cell at ring ${EXIT_RING} in the sealed block`);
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

const chebyshev = (a: number, b: number): number => {
  const ax = a % N, bx = b % N;
  return Math.max(Math.abs(ax - bx), Math.abs((a - ax) / N - (b - bx) / N));
};

/**
 * `count` of `cells`, each at least `spacing` cells (Chebyshev) from the others, taken greedily in a seeded order. When
 * they do not fit, the spacing drops by 1 and they are taken again, never below 3: null when not even 3 fits.
 */
export function spacedPicks(cells: readonly number[], count: number, spacing: number, rng: Rng): number[] | null {
  const order = rng.shuffle([...cells]);
  for (let gap = spacing; gap >= BURROW_MIN_SPACING; gap--) {
    const picks: number[] = [];
    for (const c of order) {
      if (picks.length === count) break;
      if (picks.every((p) => chebyshev(p, c) >= gap)) picks.push(c);
    }
    if (picks.length === count) return picks;
  }
  return null;
}

/**
 * CONFIG.HUSKS.perZone burrows in every zone, zone-major: at ring minRing or more, `spacing` apart where the zone has
 * room (spacedPicks), never in a vault, the sealed block or the exit cell (nor the Yard, well inside minRing).
 */
export function placeBurrows(layout: Layout, exitCell: number): number[] {
  const { perZone, minRing, spacing } = CONFIG.HUSKS;
  const rng = rngFor(layout.seed, 'burrow');
  const vaultCells = new Set(layout.vaults.map((v) => v.cell));
  const bySector: number[][] = SECTORS.map(() => []);
  for (let c = 0; c < CELL_COUNT; c++) {
    if (ringDist(c) < minRing || vaultCells.has(c) || c === exitCell || inSealed(layout.base.sealed, c)) continue;
    bySector[sectorOfCell(c)].push(c);
  }
  return bySector.flatMap((cells, s) => {
    const picks = spacedPicks(cells, perZone, spacing, rng);
    if (!picks) throw new Error(`seed ${layout.seed}: no room for ${perZone} burrows in zone ${SECTORS[s].letter} at ring >= ${minRing}`);
    return picks;
  });
}

/** The exit code: 6 distinct glyph ids drawn from the 12-glyph set. */
export function makeCode(seed: number): number[] {
  const ids = Array.from({ length: CONFIG.GLYPHS }, (_, i) => i);
  return rngFor(seed, 'code').shuffle(ids).slice(0, CONFIG.PAGES);
}

/** The least walk between two notes' places, in steps (a cell each). */
export const NOTE_APART = 7;

/**
 * Where notes can hang in the maze (docs/superpowers/specs/2026-12-27-maze-by-day-design.md): walls that never move, seen
 * head-on down two open cells or more. Dead ends first, since a path that ends owes you something, then the rest, each in
 * a seeded order, every one NOTE_APART steps' walk or more from the others. None is in the Yard or on its wall, in the
 * sealed block, a vault, a landmark's cell or a burrow, or on a wall that holds a page, a hide spot or the exit. The way
 * to each is open in every wall state: only edges that are always open count.
 */
export function placeNotes(layout: Layout, taken: readonly { cell: number; side: Dir }[], burrows: readonly number[]): NoteSpot[] {
  const shut = new Uint8Array(layout.fixed);
  for (const w of layout.shiftWalls) for (const e of w.edges) shut[e] = 1;
  for (const e of [...Object.values(layout.base.gateEdges), ...layout.vaults.map((v) => v.door), layout.base.sealed.door, ...layout.passages.map((p) => p.edge)]) shut[e] = 1;
  const opens = (c: number, d: Dir): boolean => {
    const e = edgeOfSide(c, d);
    return e >= 0 && shut[e] === 0;
  };
  const no = new Set<number>([...layout.vaults.map((v) => v.cell), ...layout.landmarks.map((l) => l.cell), ...burrows]);
  const held = new Set(taken.map((t) => `${t.cell}${t.side}`));
  const ends: NoteSpot[] = [], faces: NoteSpot[] = [];
  for (let c = 0; c < CELL_COUNT; c++) {
    if (isYard(c) || no.has(c) || inSealed(layout.base.sealed, c)) continue;
    for (const side of DIRS) {
      const e = edgeOfSide(c, side), back = OPPOSITE[side];
      if (e < 0 || !isPermanentWall(layout, c, side) || isYard(neighbor(c, side)) || held.has(`${c}${side}`)) continue;
      const before = neighbor(c, back);
      if (!opens(c, back) || isYard(before) || !opens(before, back)) continue;
      (DIRS.filter((d) => opens(c, d)).length === 1 ? ends : faces).push({ cell: c, side });
    }
  }
  const rng = rngFor(layout.seed, 'notes.maze'), near = new Uint8Array(CELL_COUNT), out: NoteSpot[] = [];
  for (const s of [...rng.shuffle(ends), ...rng.shuffle(faces)]) {
    if (near[s.cell] === 1) continue;
    out.push(s);
    // Every cell a shorter walk than NOTE_APART from here is spoken for, with every wall that can move out of the way.
    let ring = [s.cell];
    const seen = new Set(ring);
    for (let step = 0; step < NOTE_APART; step++) {
      const next: number[] = [];
      for (const c of ring) {
        near[c] = 1;
        for (const d of DIRS) {
          const e = edgeOfSide(c, d), n = e >= 0 && layout.fixed[e] === 0 ? neighbor(c, d) : -1;
          if (n >= 0 && !seen.has(n)) {
            seen.add(n);
            next.push(n);
          }
        }
      }
      ring = next;
    }
  }
  return out;
}
