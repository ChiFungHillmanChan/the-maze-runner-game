import { CONFIG } from '../../../config';
import {
  DIRS, MID, N, SIDE_UNIT, cellCenter, cellIdx, cellXY, edgeCells, edgeIsVertical, gridIndex, inBounds, neighbor, type Dir,
} from '../../../core/grid';
import { isYard, sectorOfCell } from '../../../core/sectors';
import type { World } from '../../../core/world';

// The layout map: what the stone's shaders and the near detail know of a run's maze, cell by cell. Pure: no three, no DOM,
// no clock and no random. It is a few bytes a cell, written once at build from the run's world.

/** The wall bits of a cell's `cells` red byte; a bare face is the same bit shifted left four. */
export const WALL_BITS = { N: 1, E: 2, S: 4, W: 8 } as const;
const BARE_SHIFT = 4;
const ALL_BARE = 0xf0;

/** How far along a wall ivy may slide from its middle: the wall's face, less the corner squares (as `maze.ts` has it). */
export const IVY_REACH = (CONFIG.CELL - CONFIG.WALL_T) / 2;
/** The near detail keeps this far from the centre of every burrow cell: the mark reaches 1.3 to 1.84 m (F-16). */
export const BURROW_CLEAR = 1.9;

/** The farthest `wallDistance` reports, in metres. */
const DIST_CAP = 2;
/** From a cell's centre to its wall's face, and to the wall's outer face. */
const FACE = (CONFIG.CELL - CONFIG.WALL_T) / 2;
const OUTER = (CONFIG.CELL + CONFIG.WALL_T) / 2;

/**
 * One face's ivy, as `buildIvy` draws it. `scale` is not written to the map: the curtain's width comes from the face's own draws.
 * `yard` is true on a face whose cell is in the Yard: it looks into the base, and its curtain reaches further (YARD_IVY_DROP).
 */
export interface IvyFace {
  readonly cell: number; readonly side: Dir; readonly hanging: boolean; readonly slide: number; readonly scale: number; readonly yard?: boolean;
}

export interface MazeLayout {
  /** Cells a side. */
  readonly n: number;
  readonly seed: number;
  /**
   * n·n·4, row-major by cell: R the wall bits and the bare bits (<< 4); G 0 in the Yard, else the zone + 1; B the cell's own
   * byte, hashed from the seed. A stores the neighbours' wall ends at NW, NE, SW and SE (bits 0..3).
   */
  readonly cells: Uint8Array;
  /** n·n·4, a byte a side in N, E, S, W order: 0 none, else 128 | (hanging ? 64 : 0) | the slide in 0..63 over ±IVY_REACH. */
  readonly ivy: Uint8Array;
  /** n·n, 1 in a burrow cell. Not part of the texture: the near detail reads it (F-16). */
  readonly burrows: Uint8Array;
}

// ---- hashing -------------------------------------------------------------------------------------------------------

/** A 32-bit integer mix, the "lowbias32" shape: the same bits in on every machine. */
function mix(v: number): number {
  let h = v | 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15; h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}
/** Two numbers hashed to one, order mattering. */
const hash2 = (a: number, b: number): number => mix(mix(a ^ 0x9e3779b9) + (b | 0));

/** The face of a cell's side, as one number. */
const faceOf = (cell: number, side: Dir): number => cell * 4 + DIRS.indexOf(side);

/** The salts of a face's own draws: its hang reach and climb reach (today's), and the Yard's pick, scale, hang and slide. */
export const FACE_SALT = { hang: 1, climb: 2, yardPick: 3, yardScale: 4, yardHang: 5, yardSlide: 6 } as const;

/** A face's own draw, in [0, 1): a hash of the seed, the face (cell · 4 + side) and a salt. No stream: any order gives the same answer (M10). */
export function faceDraw(seed: number, cell: number, side: Dir, salt: number): number {
  return hash2(hash2(seed, faceOf(cell, side)), salt) / 4294967296;
}

/** The reach of ivy on a face that looks into the Yard: it drops (hanging) or climbs further than today's 14 to 29 m and 3 to 9 m. */
export const YARD_IVY_DROP = [22, 29] as const, YARD_IVY_CLIMB = [6, 12] as const;

/**
 * How far the ivy on a face drops from the wall's top (hanging, 14 to 29 m) or climbs from its foot (3 to 9 m): a hash of the
 * face (cell · 4 + side) and the seed. There is no stream, so asking for any face in any order gives the same answer (M10).
 * On a face that looks into the Yard (`yard`) the same draw maps into YARD_IVY_DROP (22 to 29 m) or YARD_IVY_CLIMB (6 to 12 m).
 */
export function ivyReach(seed: number, cell: number, side: Dir, hanging: boolean, yard = false): number {
  ivyReachInto(REACH_ONE, 0, seed, cell, side, hanging, yard);
  return REACH_ONE[0];
}
const REACH_ONE = new Float64Array(1);

/**
 * ivyReach, written into `out[i]`: a number handed back from a call V8 does not inline is boxed, made each time, and the
 * near detail's kit reads a reach for each face of each cell it fills (task alloc). This one hands back nothing, so it keeps
 * the hash written out (faceDraw's, with the hang or climb salt) rather than call it. The kit never fills a Yard cell.
 */
export function ivyReachInto(out: Float64Array, i: number, seed: number, cell: number, side: Dir, hanging: boolean, yard = false): void {
  const u = hash2(hash2(seed, faceOf(cell, side)), hanging ? FACE_SALT.hang : FACE_SALT.climb) / 4294967296; // [0, 1)
  if (yard) out[i] = hanging ? YARD_IVY_DROP[0] + u * (YARD_IVY_DROP[1] - YARD_IVY_DROP[0]) : YARD_IVY_CLIMB[0] + u * (YARD_IVY_CLIMB[1] - YARD_IVY_CLIMB[0]);
  else out[i] = hanging ? 14 + u * 15 : 3 + u * 6;
}

// ---- building ------------------------------------------------------------------------------------------------------

/** The slide is written in this many steps (0..63) over ±IVY_REACH. */
export const IVY_STEPS = 63;
const ivyByte = (f: IvyFace): number => {
  const t = Math.min(1, Math.max(0, (f.slide / IVY_REACH) * 0.5 + 0.5));
  return 128 | (f.hanging ? 64 : 0) | Math.round(t * IVY_STEPS);
};

/** The map from its parts: walls and bare bits per cell, the zone per cell, burrow cells and the ivy. */
function assemble(
  seed: number, rgb: Uint8Array, zoneOfCell: (c: number) => number, burrowCells: readonly number[], faces: readonly IvyFace[],
): MazeLayout {
  const cells = new Uint8Array(N * N * 4);
  const ivy = new Uint8Array(N * N * 4);
  const burrows = new Uint8Array(N * N);
  for (let c = 0; c < N * N; c++) {
    const i = c * 4;
    cells[i] = rgb[c];
    cells[i + 1] = zoneOfCell(c);
    cells[i + 2] = hash2(seed, c) & 255;
    // A neighbouring wall can extend half its thickness into our corner.
    // Record both possible ends here once, while the permanent sides are hot.
    const west = c % N ? rgb[c - 1] : 0, east = (c + 1) % N ? rgb[c + 1] : 0;
    const north = c >= N ? rgb[c - N] : 0, south = c < N * (N - 1) ? rgb[c + N] : 0;
    cells[i + 3] = ((west & WALL_BITS.N) || (north & WALL_BITS.W) ? 1 : 0)
      | ((east & WALL_BITS.N) || (north & WALL_BITS.E) ? 2 : 0)
      | ((west & WALL_BITS.S) || (south & WALL_BITS.W) ? 4 : 0)
      | ((east & WALL_BITS.S) || (south & WALL_BITS.E) ? 8 : 0);
  }
  for (const c of burrowCells) if (c >= 0 && c < N * N) burrows[c] = 1;
  for (const f of faces) if (f.cell >= 0 && f.cell < N * N) ivy[f.cell * 4 + DIRS.indexOf(f.side)] = ivyByte(f);
  return { n: N, seed, cells, ivy, burrows };
}

const bit = (side: Dir): number => WALL_BITS[side];

/** Reads a run's world into its map. `ivy` is every face `buildIvy` clothes. */
export function mazeLayout(world: World, ivy: readonly IvyFace[]): MazeLayout {
  const rgb = new Uint8Array(N * N);
  // A wall that never moves stands on both cells it divides. `fixed` is already 0 on every gate, vault door and the core
  // door, and a shift wall's edges are 0 at the base and at every rest but the one it stands on; so `fixed[e] === 1` is
  // `isPermanentWall` (a test keeps the two equal on every side of every cell).
  for (let e = 0; e < world.fixed.length; e++) {
    if (world.fixed[e] !== 1) continue;
    const [a, b] = edgeCells(e);
    const vertical = edgeIsVertical(e);
    rgb[a] |= vertical ? WALL_BITS.E : WALL_BITS.S;
    rgb[b] |= vertical ? WALL_BITS.W : WALL_BITS.N;
  }
  for (let i = 0; i < N; i++) {
    rgb[cellIdx(i, 0)] |= WALL_BITS.N;
    rgb[cellIdx(i, N - 1)] |= WALL_BITS.S;
    rgb[cellIdx(0, i)] |= WALL_BITS.W;
    rgb[cellIdx(N - 1, i)] |= WALL_BITS.E;
  }
  // A face holding a page, a hide spot, a note or the exit stays bare; so does every side of a landmark's cell.
  for (const f of world.pages) if (f.cell >= 0 && f.cell < N * N) rgb[f.cell] |= bit(f.side) << BARE_SHIFT;
  for (const f of world.hideSpots) rgb[f.cell] |= bit(f.side) << BARE_SHIFT;
  for (const f of world.notes) rgb[f.cell] |= bit(f.side) << BARE_SHIFT;
  rgb[world.exit.cell] |= bit(world.exit.side) << BARE_SHIFT;
  for (const m of world.landmarks) rgb[m.cell] |= ALL_BARE;
  // Lock faces are bare (SR-6b): a lock may stand on any border passage on any night, so every passage's two facing sides are,
  // and no plinth step or rubble stands in front of the carved groove bars. The passage itself is open: it is no wall.
  for (const p of world.passages) {
    const [a, b] = edgeCells(p.edge);
    const vertical = edgeIsVertical(p.edge);
    rgb[a] |= (vertical ? WALL_BITS.E : WALL_BITS.S) << BARE_SHIFT;
    rgb[b] |= (vertical ? WALL_BITS.W : WALL_BITS.N) << BARE_SHIFT;
  }
  // A door's faces are bare too: a vault door or the core door shuts across its passage, so nothing of the kit stands in its
  // way, a plinth stone's end included (which, at an open side with walls either way, would run on to the cell's edge).
  for (const e of [...world.vaults.map((v) => v.door), world.base.sealed.door]) {
    const [a, b] = edgeCells(e);
    const vertical = edgeIsVertical(e);
    rgb[a] |= (vertical ? WALL_BITS.E : WALL_BITS.S) << BARE_SHIFT;
    rgb[b] |= (vertical ? WALL_BITS.W : WALL_BITS.N) << BARE_SHIFT;
  }
  const zone = (c: number) => (isYard(c) ? 0 : sectorOfCell(c) + 1);
  return assemble(world.seed, rgb, zone, world.burrows, ivy);
}

// ---- reading -------------------------------------------------------------------------------------------------------

const onGrid = (cx: number, cz: number): boolean => Number.isInteger(cx) && Number.isInteger(cz) && inBounds(cx, cz);

/** Whether the cell's side holds a wall that never moves. Off the grid: false. */
export function wallOn(l: MazeLayout, cx: number, cz: number, side: Dir): boolean {
  return onGrid(cx, cz) && (l.cells[(cz * l.n + cx) * 4] & bit(side)) !== 0;
}
/** Whether the cell's side is kept bare (a page, a hide spot, the exit, a landmark's cell, a lock's or a door's). Off the grid: true. */
export function bareOn(l: MazeLayout, cx: number, cz: number, side: Dir): boolean {
  return !onGrid(cx, cz) || (l.cells[(cz * l.n + cx) * 4] & (bit(side) << BARE_SHIFT)) !== 0;
}
/** 0 in the Yard and off the grid, else the zone + 1. */
export function zoneOf(l: MazeLayout, cx: number, cz: number): number {
  return onGrid(cx, cz) ? l.cells[(cz * l.n + cx) * 4 + 1] : 0;
}
/** Whether a Husk rises in this cell. Off the grid: false. */
export function burrowOn(l: MazeLayout, cx: number, cz: number): boolean {
  return onGrid(cx, cz) && l.burrows[cz * l.n + cx] === 1;
}
/** The ivy on the cell's side, or null. */
export function ivyOn(l: MazeLayout, cx: number, cz: number, side: Dir): { hanging: boolean; slide: number } | null {
  if (!onGrid(cx, cz)) return null;
  const v = l.ivy[(cz * l.n + cx) * 4 + DIRS.indexOf(side)];
  if (!(v & 128)) return null;
  return { hanging: (v & 64) !== 0, slide: ((v & IVY_STEPS) / IVY_STEPS - 0.5) * 2 * IVY_REACH };
}

/** Distance from (px, pz) to the axis-aligned box. */
const boxDist = (px: number, pz: number, x0: number, x1: number, z0: number, z1: number): number => {
  const dx = Math.max(x0 - px, px - x1, 0), dz = Math.max(z0 - pz, pz - z1, 0);
  return Math.sqrt(dx * dx + dz * dz);
};

/**
 * Metres to the nearest wall that never moves, at most 2 (the nearest of the cell's walled sides and of the corner squares where a
 * neighbour's wall ends). 2 anywhere the maze isn't: the Yard, outside the grid, and a point that is not a number.
 */
export function wallDistance(l: MazeLayout, x: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return DIST_CAP;
  const cx = gridIndex(x), cz = gridIndex(z);
  if (!onGrid(cx, cz)) return DIST_CAP;
  const c = cellCenter(cellIdx(cx, cz));
  const px = x - c.x, pz = z - c.z;
  let d = DIST_CAP;
  if (wallOn(l, cx, cz, 'N')) d = Math.min(d, boxDist(px, pz, -OUTER, OUTER, -OUTER, -FACE));
  if (wallOn(l, cx, cz, 'S')) d = Math.min(d, boxDist(px, pz, -OUTER, OUTER, FACE, OUTER));
  if (wallOn(l, cx, cz, 'W')) d = Math.min(d, boxDist(px, pz, -OUTER, -FACE, -OUTER, OUTER));
  if (wallOn(l, cx, cz, 'E')) d = Math.min(d, boxDist(px, pz, FACE, OUTER, -OUTER, OUTER));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    // The four walls at a corner: this cell's two sides (already counted) and the two neighbours' sides that reach it.
    const alongX = wallOn(l, cx + sx, cz, sz < 0 ? 'N' : 'S');
    const alongZ = wallOn(l, cx, cz + sz, sx < 0 ? 'W' : 'E');
    if (!alongX && !alongZ) continue;
    d = Math.min(d, boxDist(px, pz, sx < 0 ? -OUTER : FACE, sx < 0 ? -FACE : OUTER, sz < 0 ? -OUTER : FACE, sz < 0 ? -FACE : OUTER));
  }
  return d;
}

// ---- the shader ----------------------------------------------------------------------------------------------------

const f = (v: number): string => (Number.isInteger(v) ? `${v}.0` : String(v));

/**
 * GLSL for the map, as `wallDistance` and the readers above work it out. The texture is n wide and 2n high, nearest: row y of the
 * cells above row n + y of the ivy.
 *
 * It declares `uniform sampler2D tLayout` and `uniform float uLayoutN` itself: the caller adds those two uniforms to the material
 * and must not declare them again.
 *  - `vec4 mazeCell(vec2 xz)`: the cell under a world point, bytes over 255. Off the grid: every face bare, no wall, zone 0.
 *  - `vec4 mazeIvy(vec2 xz)`: its four ivy bytes over 255 (N, E, S, W); zero off the grid. An ivy byte is 128 | hanging 64 | the
 *    slide in 0..LAYOUT_IVY_STEPS over ±LAYOUT_IVY_REACH metres.
 *  - `float wallDist(vec2 xz)`: metres to the nearest wall that never moves, at most 2. One fetch, or pass the
 *    cell as a second argument when the shader has already read it.
 *  - the constants `LAYOUT_WALL_N/E/S/W` (1, 2, 4, 8; bare faces are the same << 4), `LAYOUT_IVY_REACH`, `LAYOUT_IVY_STEPS`,
 *    written from the TypeScript constants.
 */
export const LAYOUT_GLSL = /* glsl */ `
uniform sampler2D tLayout;
uniform float uLayoutN;
const float LAYOUT_CELL = ${f(CONFIG.CELL)};
const float LAYOUT_MID = ${f(MID)};
const float LAYOUT_FACE = ${f(FACE)};
const float LAYOUT_CAP = ${f(DIST_CAP)};
const float LAYOUT_WALL_N = ${f(WALL_BITS.N)};
const float LAYOUT_WALL_E = ${f(WALL_BITS.E)};
const float LAYOUT_WALL_S = ${f(WALL_BITS.S)};
const float LAYOUT_WALL_W = ${f(WALL_BITS.W)};
const float LAYOUT_IVY_REACH = ${f(IVY_REACH)};
const float LAYOUT_IVY_STEPS = ${f(IVY_STEPS)};
bool layoutOnGrid(vec2 g) {
  return g.x >= 0.0 && g.y >= 0.0 && g.x < uLayoutN && g.y < uLayoutN;
}
vec2 layoutGrid(vec2 xz) {
  return floor(xz / LAYOUT_CELL + 0.5) + LAYOUT_MID;
}
// The red byte of the cell at grid position g: the walls and bare bits, 0xF0 (all bare, no wall) off the grid.
float layoutRed(vec2 g) {
  if (!layoutOnGrid(g)) return ${f(ALL_BARE)};
  return floor(texture2D(tLayout, (g + 0.5) / vec2(uLayoutN, 2.0 * uLayoutN)).r * 255.0 + 0.5);
}
float layoutHas(float red, float b) {
  return mod(floor(red / b), 2.0);
}
vec4 mazeCell(vec2 xz) {
  vec2 g = layoutGrid(xz);
  if (!layoutOnGrid(g)) return vec4(${f(ALL_BARE)} / 255.0, 0.0, 0.0, 0.0);
  return texture2D(tLayout, (g + 0.5) / vec2(uLayoutN, 2.0 * uLayoutN));
}
vec4 mazeIvy(vec2 xz) {
  vec2 g = layoutGrid(xz);
  if (!layoutOnGrid(g)) return vec4(0.0);
  return texture2D(tLayout, (g + vec2(0.5, uLayoutN + 0.5)) / vec2(uLayoutN, 2.0 * uLayoutN));
}
float wallDist(vec2 xz, vec4 cell) {
  vec2 g = layoutGrid(xz);
  if (!layoutOnGrid(g)) return LAYOUT_CAP;
  // A point in this cell is always inside the outer edges of its four wall
  // boxes. Distance to an end is the hypotenuse of the two side distances.
  vec2 p = xz - (g - LAYOUT_MID) * LAYOUT_CELL;
  vec4 side = max(vec4(0.0), LAYOUT_FACE + vec4(p.y, -p.x, -p.y, p.x));
  float own = floor(cell.r * 255.0 + 0.5);
  float d = LAYOUT_CAP;
  if (layoutHas(own, LAYOUT_WALL_N) > 0.5) d = min(d, side.x);
  if (layoutHas(own, LAYOUT_WALL_E) > 0.5) d = min(d, side.y);
  if (layoutHas(own, LAYOUT_WALL_S) > 0.5) d = min(d, side.z);
  if (layoutHas(own, LAYOUT_WALL_W) > 0.5) d = min(d, side.w);
  int ends = int(cell.a * 255.0 + 0.5);
  vec4 sq = side * side;
  float d2 = d * d;
  if ((ends & 1) != 0) d2 = min(d2, sq.x + sq.w);
  if ((ends & 2) != 0) d2 = min(d2, sq.x + sq.y);
  if ((ends & 4) != 0) d2 = min(d2, sq.z + sq.w);
  if ((ends & 8) != 0) d2 = min(d2, sq.z + sq.y);
  return sqrt(d2);
}
float wallDist(vec2 xz) {
  return wallDist(xz, mazeCell(xz));
}
`;

// ---- the mockup's corridor -----------------------------------------------------------------------------------------

/**
 * The approved mockup's corridor in the game's grid, in zone 1 with no Yard: cells centred on x = 0 from z = 8 to z = -28, open
 * to the west at z = -12 into a dead end two cells deep, open to the east at z = -28 into a branch three cells long, 32 walls,
 * and five ivy curtains. Its zone is stored 2 (zone + 1) in every cell. Meant for pictures and tests; no world stands behind it.
 */
export function fixtureLayout(): { layout: MazeLayout; walls: { x: number; z: number; alongX: boolean }[]; ivy: IvyFace[] } {
  const open = new Set<number>();
  const add = (x: number, y: number) => open.add(cellIdx(x, y));
  for (let y = MID - 7; y <= MID + 2; y++) add(MID, y); // the corridor, z = -28 to 8
  add(MID - 1, MID - 3); add(MID - 2, MID - 3);          // the dead end, open to the west at z = -12
  add(MID + 1, MID - 7); add(MID + 2, MID - 7); add(MID + 3, MID - 7); // the branch, open to the east at z = -28
  const rgb = new Uint8Array(N * N);
  const walls: { x: number; z: number; alongX: boolean }[] = [];
  const wall = (cell: number, side: Dir) => {
    rgb[cell] |= bit(side);
    const nb = neighbor(cell, side);
    if (nb >= 0) rgb[nb] |= bit(DIRS[(DIRS.indexOf(side) + 2) % 4]);
    const o = cellCenter(cell), [ux, uz] = SIDE_UNIT[side];
    walls.push({ x: o.x + ux * (CONFIG.CELL / 2), z: o.z + uz * (CONFIG.CELL / 2), alongX: side === 'N' || side === 'S' });
  };
  for (const cell of [...open].sort((a, b) => a - b)) for (const side of DIRS) {
    const nb = neighbor(cell, side);
    if (nb < 0 || !open.has(nb)) wall(cell, side);
  }
  const at = (z: number) => MID + z / CONFIG.CELL;
  const ivy: IvyFace[] = [
    { cell: cellIdx(MID, at(-4)), side: 'E', hanging: true, slide: 0.35, scale: 1 },
    { cell: cellIdx(MID, at(-20)), side: 'W', hanging: true, slide: -0.5, scale: 0.9 },
    { cell: cellIdx(MID, at(-28)), side: 'N', hanging: true, slide: 0.1, scale: 1.1 },
    { cell: cellIdx(MID, at(4)), side: 'W', hanging: false, slide: -0.2, scale: 1 },
    { cell: cellIdx(MID, at(-16)), side: 'E', hanging: false, slide: 0.45, scale: 0.8 },
  ];
  return { layout: assemble(1, rgb, () => 2, [], ivy), walls, ivy };
}
