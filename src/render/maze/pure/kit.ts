import { CONFIG } from '../../../config';
import { DIRS, MID } from '../../../core/grid';
import { SECTORS } from '../../../core/sectors';
import { IVY_LEAF_BOX } from '../../gfx/paint/mazeCards';
import { mix, smooth } from '../../gfx/paint/noise';
import { BURROW_CLEAR, IVY_REACH, IVY_STEPS, bareOn, burrowOn, ivyReachInto, wallOn, zoneOf, type MazeLayout } from './layout';
import { stoneTint, type Rgb } from './shade';

// The near detail's kit (stage 3 Task 8, ruling M1): what stands in a cell near the player, written as instance matrices into
// arrays the caller made. Rubble against the plinth (the mockup's `pile`), plinth stones on the plinth line (the plinth course of
// its `buildMaze`), grass tufts and plants at the wall's foot and in the floor (`tuft`, `rosette`, `fern`), ivy leaves on the
// face's own ivy under LEAF_TOP (`hang`, `climb`) and mist sheets in the cell's middle (`buildWisps`). Every number of an
// instance is `hash2` of the seed, the cell, the side and the instance's index, never a seeded stream: a cell is filled the same
// whenever and in whatever order it is filled, so a jump shows what a walk there shows (story rule 1).
//
// Ruling M12: nothing in a Yard cell, on a bare face (a page, a hide spot, the exit, a lock, a landmark's cell), or within
// OPEN_CLEAR of a side of the cell with no wall that never moves (a gate, a shift wall or a lock may stand or slide there); a
// bare face is kept as clear as an open side, and a cell bare all round (a landmark's) has no floor kinds either. The one
// exception is the plinth stones' ends (fix round 1's ruling): toward an open side they run on to the corner line, or to the
// cell's edge where nothing can stand or slide there (stoneEnd). F-16: in a burrow cell nothing within BURROW_CLEAR of the centre, measured in plan
// to the instance's edge. Pure: no three, no DOM, no clock, no random; the matrices are composed in plain arithmetic, in three's
// column-major order, as `Matrix4.compose` would.

export type KitKind = 'rocks' | 'stones' | 'tufts' | 'plants' | 'leaves' | 'mist';
export const KIT_KINDS: readonly KitKind[] = Object.freeze(['rocks', 'stones', 'tufts', 'plants', 'leaves', 'mist'] as const);
/** `reach`: cells out from the eye's cell; `per`: instances a cell of each kind. */
export interface KitLevel { readonly reach: number; readonly per: Readonly<Record<KitKind, number>> }

function level(reach: number, rocks: number, stones: number, tufts: number, plants: number, leaves: number, mist: number): KitLevel {
  return Object.freeze({ reach, per: Object.freeze({ rocks, stones, tufts, plants, leaves, mist }) });
}
/** Detail distance's three levels (Global Constraints, §6.1). */
export const KIT: Readonly<Record<'near' | 'medium' | 'far', KitLevel>> = Object.freeze({
  near: level(1, 12, 0, 8, 2, 0, 2),
  medium: level(2, 26, 8, 18, 5, 120, 2),
  far: level(3, 40, 12, 28, 8, 200, 2),
});

/** Rubble's centre lies within this of its face; a rock stands at most RUBBLE_MAX tall; OPEN_CLEAR is M12's; leaves stay under LEAF_TOP. */
export const RUBBLE_REACH = 0.8, RUBBLE_MAX = 0.5, OPEN_CLEAR = 0.6, LEAF_TOP = 9;

// ---- the shapes' numbers (shapes.ts imports three, so the kit keeps copies; tests/render/maze/nearDetail.test.ts pins each) ----

/** The plinth: PLINTH_OUT proud of each face, PLINTH_H high (shapes.ts). */
export const PLINTH_OUT = 0.07, PLINTH_H = 0.44;
/**
 * The rock the near detail draws is rockGeo(ROCK_SEED) (the mockup's middle rock, with no folded bed triangle). Unscaled: its bed
 * lies ROCK_BED under its origin and its top ROCK_TOP over it (rockBed and rockTop, read from the untransformed geometry), and no
 * vertex is further than ROCK_REACH from its vertical axis (within shapes.ts's ROCK_RADIUS, 1.22, for any seed). A rock is set
 * ROCK_SINK (unscaled) into the floor, so the floor hides its bed's rim and any sliver of it.
 */
export const ROCK_SEED = 18, ROCK_BED = 0.38583, ROCK_TOP = 0.67275, ROCK_REACH = 1.048, ROCK_SINK = 0.02;
/** Draws a rock gets before its instance is left empty. */
const ROCK_TRIES = 3;
/** A rock's scale at most, so it stands no taller than RUBBLE_MAX over the floor. */
const ROCK_S_MAX = RUBBLE_MAX / (ROCK_BED - ROCK_SINK + ROCK_TOP);
/** The plinth stone is chunkyBox(STONE_SEED), STONE_DEPTH deep, its front STONE_PROUD in front of the plinth's face. */
export const STONE_SEED = 3, STONE_DEPTH = 0.3, STONE_PROUD = 0.016;
const STONE_GAP = 0.008;
/** How far a tuft's blades (tuftGeo) and a plant's fronds (plantGeo) reach from their root, unscaled. */
export const TUFT_REACH = 0.18, PLANT_REACH = 0.737;
/** A plant's height, unscaled (plantGeo, 0.51). */
export const PLANT_TOP = 0.52;
/**
 * A plant by a wall is the near detail's fern (nearDetail.ts's fernGeo: plantGeo's six fronds spread over ±FERN_SPREAD about its
 * +z instead of all round, the mockup's fan), turned to the face's inward normal within ±FERN_JITTER, so no frond is further
 * than 80° from it (M-1). Its fronds' edges reach FERN_BACK (unscaled) behind its root, so its root stands that far, and a
 * centimetre, in front of the plinth.
 */
export const FERN_SPREAD = (75 * Math.PI) / 180, FERN_JITTER = (5 * Math.PI) / 180, FERN_BACK = 0.17;
/** A tuft or a fern is tilted at most TILT about x and about z, so its top leans at most LEAN of its height (sin 0.24 < 0.25). */
const TILT = 0.12, LEAN = 0.25;

/**
 * The ivy leaf's blade on its 256 card (Task 6's IVY_LEAF_BOX, `mazeivyleaf`): columns x0 to x1 and rows y0 (the tip) to y1
 * (the blade's base), far edges excluded, with `w` and `h` its share of the card, so a leaf of card size s is a quad w·s
 * wide and h·s high and the alpha test discards little. The petiole, a thread four texels wide from row 164 down, is left
 * out: it would add 64 % to each quad's fill for a line the strand's own stem stands in for.
 */
export const LEAF_BOX = Object.freeze({
  ...IVY_LEAF_BOX, side: 256, w: (IVY_LEAF_BOX.x1 - IVY_LEAF_BOX.x0) / 256, h: (IVY_LEAF_BOX.y1 - IVY_LEAF_BOX.y0) / 256,
});
/**
 * The leaves are the mockup's card sizes times this. The mockup's leaf texture drew a blob over 0.37 of its card (its rAt's
 * wrap, Task 6); the real five-lobed leaf covers 0.15, so a leaf of the mockup's card size would cover 0.4 times the wall.
 * √(0.37 / 0.15) gives each leaf the wall the mockup's did; the count is the budget's (200 a cell at `far`), not the mockup's.
 */
export const LEAF_SCALE = Math.sqrt(0.37 / 0.15);
/** Half the narrowest curtain: today's IVY_W (2.6 m, maze.ts) at its least scale, 0.7 (F-5). The leaves keep inside it. */
export const IVY_HALF = (0.7 * 2.6) / 2;
/** Strands a face's leaves hang or climb along: few, so each reads as a strand of leaves over the curtain, not a scatter. */
const LEAF_STRANDS = 5;
/** Draws a leaf gets before its instance is left empty. */
const LEAF_TRIES = 3;
/**
 * The most a hanging leaf reaches from its origin under LEAF_TOP (its size grows with its height: the mockup's mix(0.1, 0.24,
 * smooth(3, 18, y)), at most 1.25 of it and 1.15 of that across), and so the highest a hanging strand may end with a leaf of
 * any size still under LEAF_TOP. A hanging face whose ivy cannot reach below it holds no leaves.
 */
const HANG_SIZE_MAX = mix(0.1, 0.24, smooth(3, 18, LEAF_TOP)) * 1.25 * LEAF_SCALE;
export const HANG_R_MAX = (HANG_SIZE_MAX * 1.15 * LEAF_BOX.w) / 2 + HANG_SIZE_MAX * LEAF_BOX.h;
export const HANG_END_MAX = LEAF_TOP - 2 * HANG_R_MAX;
/** The mockup's shortest hanging strand, as a share of the shortening it can have: 1 − 0.35 · (1 − 0.45). */
const HANG_SHORTEST = 1 - 0.35 * (1 - 0.45);

/**
 * Each zone's tint for the rubble and the plinth stones, by zoneOf's byte (the zone + 1; 0 is the Yard and off the grid, left
 * grey): stoneTint of the zone's wall colour (M11 as amended in Task 7: a partial cast on grey stone), the instance colour the
 * walls take, so the rubble sits in the wall's colour.
 */
export const ZONE_TINT: readonly Readonly<Rgb>[] = Object.freeze([
  Object.freeze([1, 1, 1] as Rgb),
  ...SECTORS.map((z) => Object.freeze(stoneTint(z.wallColor, [0, 0, 0]))),
]);

// The cell's frame: u east, v south, from its centre. A side's index is its place in DIRS (N, E, S, W).
const FACE = (CONFIG.CELL - CONFIG.WALL_T) / 2;
const HALF = CONFIG.CELL / 2;
/** How far from the centre a footprint may reach toward a side: to the plinth's face on a dressed wall, else OPEN_CLEAR short of the edge. */
const WALL_LIM = FACE - PLINTH_OUT, OPEN_LIM = HALF - OPEN_CLEAR;
const TAU = Math.PI * 2;
/** A side's inward normal (into the cell), the direction along its face, the sides at the face's low and high ends, its yaw. */
const INX = Object.freeze([0, -1, 0, 1]), INZ = Object.freeze([1, 0, -1, 0]);
const ALX = Object.freeze([1, 0, 1, 0]), ALZ = Object.freeze([0, 1, 0, 1]);
const LO_SIDE = Object.freeze([3, 0, 3, 0]), HI_SIDE = Object.freeze([1, 2, 1, 2]);
const FACE_YAW = Object.freeze([0, Math.PI / 2, 0, Math.PI / 2]);
/** The yaw that turns an instance's +z to a side's inward normal (Ry maps +z to (sin, 0, cos)). */
const NORMAL_YAW = Object.freeze([0, -Math.PI / 2, Math.PI, Math.PI / 2]);
/** The grid step across each side, to the next cell. */
const STEP_X = Object.freeze([0, 1, 0, -1]), STEP_Z = Object.freeze([-1, 0, 1, 0]);
/** Each kind's own salt in the hash. */
const K_ROCK = 1, K_STONE = 2, K_TUFT = 3, K_PLANT = 4, K_LEAF = 5, K_MIST = 6;
/** The hash's side codes: 0..3 an instance on that side's face, 4 + side the face's own draws, CELL_CODE the cell's. */
const CELL_CODE = 8;

const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
/** The mockup's grass palette in linear light: four greens, then two dry. */
const GRASS = Float64Array.from([0x5a7a2c, 0x6b8a34, 0x4d6a28, 0x7a8f3e, 0x8f9450, 0x9a9558].flatMap((h) => [
  lin(((h >> 16) & 255) / 255), lin(((h >> 8) & 255) / 255), lin((h & 255) / 255),
]));

// The cell being filled: written by `open`, read by the kinds. Made once; nothing on the update path makes another.
const LIM = new Float64Array(4);
const WALL = new Uint8Array(4);
const DRESSED = new Uint8Array(4);
const IVIED = new Uint8Array(4);
/** Each side's ivy reach (layout's ivyReach, hanging or climbing as its byte says), read as the cell is opened. */
const REACH = new Float64Array(4);
const EMPTY = new Uint8Array(0);
let cellX = 0, cellZ = 0, cell = 0, seed = 0, burrow = false, dressedCount = 0, iviedCount = 0;
/** The cell's grid place and layout (the stones look at the next cell's face), and whether every side of it is bare (a landmark's). */
let gridX = 0, gridZ = 0, allBare = false;
let lay: MazeLayout | null = null;
/** The cell's zone tint (ZONE_TINT), for the rubble and the stones: r, g, b. */
const ZONE = new Float64Array(3);
let ivyBytes: Uint8Array = EMPTY;

// The scratch the kinds pass their numbers through (task alloc). A number that is not a small integer, handed to a call
// V8 does not inline or handed back from one, is boxed: a heap number made each time (W1's `rnd` and `leaves`, every
// cell crossing). So no call on the update path takes or returns one: each instance's draws are read into a table
// (draws), and what a matrix or a stone's end is made from goes in a Float64Array, both made once here.
/** One instance's draws, R[k] its draw k: a face's or a clump's or a strand's (RF), the instance's (RI), the cell's (RC). */
const RF = new Float64Array(8);
const RI = new Float64Array(16);
const RC = new Float64Array(16);
/** What upright, trs and card make a matrix from, in their arguments' order; and stoneEnd's answer. */
const ARG = new Float64Array(11);
const END = new Float64Array(1);
/**
 * The cell's side and the wall's height (CONFIG) and the leaf's share of its card (LEAF_BOX), read once here into plain
 * numbers, so the update path reads no field of an object (lane kit-alloc, the house pattern of husk/pure/joints.ts). In
 * Chrome, joints.ts' per-frame functions fell out of optimised code at their first field read of an imported object
 * ("Insufficient type feedback for generic named access"), about 40 times a minute, and unoptimised code boxes every
 * double; `leaves` was the one kind that read such fields, and the one the heap chase still sampled (about 10 MB a minute).
 */
const CELL = CONFIG.CELL, WALL_H = CONFIG.WALL_H, LEAF_W = LEAF_BOX.w, LEAF_H = LEAF_BOX.h;

/** The slot of cell (cx, cz) among the (2·reach + 1)² round the eye: toroidal, so a cell keeps its slot while it is in reach. */
export function slotOf(cx: number, cz: number, reach: number): number {
  const w = 2 * reach + 1;
  return (((cz % w) + w) % w) * w + (((cx % w) + w) % w);
}

// ---- the update path: fillCell and everything it calls. It makes no object, array, closure, string or heap number. -------

/**
 * Writes `per` instances of `kind` for cell (cx, cz) into `matrices` from instance `at` (16 numbers each, three's order) and, when
 * `tints` is given, their colours (3 each, linear). An instance past what the cell holds, and every one in a Yard cell, off the
 * grid or at a cell that is not a whole number, is sixteen zeros and a black tint.
 */
export function fillCell(
  kind: KitKind, l: MazeLayout, cx: number, cz: number, per: number, matrices: Float32Array, at: number, tints: Float32Array | null,
): void {
  if (per <= 0) return;
  matrices.fill(0, at * 16, (at + per) * 16);
  if (tints !== null) tints.fill(0, at * 3, (at + per) * 3);
  if (zoneOf(l, cx, cz) === 0) return;
  open(l, cx, cz);
  switch (kind) {
    case 'rocks': rocks(per, matrices, at, tints); break;
    case 'stones': stones(per, matrices, at, tints); break;
    case 'tufts': tufts(per, matrices, at, tints); break;
    case 'plants': plants(per, matrices, at, tints); break;
    case 'leaves': leaves(per, matrices, at, tints); break;
    case 'mist': mist(per, matrices, at, tints); break;
  }
}

/** Reads cell (cx, cz) of `l` into the scratch above: its centre, its sides' walls and limits, its ivy, whether a Husk rises there. */
function open(l: MazeLayout, cx: number, cz: number): void {
  cellX = (cx - MID) * CELL;
  cellZ = (cz - MID) * CELL;
  cell = cz * l.n + cx;
  seed = l.seed;
  burrow = burrowOn(l, cx, cz);
  const zt = ZONE_TINT[zoneOf(l, cx, cz)];
  ZONE[0] = zt[0];
  ZONE[1] = zt[1];
  ZONE[2] = zt[2];
  ivyBytes = l.ivy;
  lay = l;
  gridX = cx;
  gridZ = cz;
  allBare = bareOn(l, cx, cz, 'N') && bareOn(l, cx, cz, 'E') && bareOn(l, cx, cz, 'S') && bareOn(l, cx, cz, 'W');
  dressedCount = 0;
  iviedCount = 0;
  for (let s = 0; s < 4; s++) {
    const wall = wallOn(l, cx, cz, DIRS[s]), dressed = wall && !bareOn(l, cx, cz, DIRS[s]);
    WALL[s] = wall ? 1 : 0;
    DRESSED[s] = dressed ? 1 : 0;
    LIM[s] = dressed ? WALL_LIM : OPEN_LIM;
    dressedCount += DRESSED[s];
    const ivy = l.ivy[cell * 4 + s], hangs = (ivy & 64) !== 0;
    ivyReachInto(REACH, s, l.seed, cell, DIRS[s], hangs);
    // A hanging face whose ivy ends above where any leaf could show holds none: its budget goes to the cell's other ivy.
    const shows = !hangs || WALL_H - REACH[s] <= HANG_END_MAX;
    IVIED[s] = dressed && (ivy & 128) !== 0 && shows ? 1 : 0;
    iviedCount += IVIED[s];
  }
}

/**
 * Draws 0 to n − 1 of instance `i` of the kind `kind` on side code `side` into `out`: `out[k]` the number in [0, 1) for
 * draw k, the seed's, the cell's, nobody else's (hash2 of the cell, the instance, the side and the draw, salted by the
 * seed and the kind).
 */
function draws(out: Float64Array, kind: number, side: number, i: number, n: number): void {
  const at = (i << 9) | (side << 5), salt = (seed * 8 + kind) | 0;
  for (let k = 0; k < n; k++) {
    // hash2(cell, at | k, salt) (gfx/paint/noise.ts), its operations written out: hash2 hands back a double, boxed
    // wherever V8 does not inline it into this loop (Maglev, past its inlining depth: 3.5 kB a cell of tufts).
    let h = (Math.imul(cell | 0, 0x27d4eb2d) ^ Math.imul((at | k) | 0, 0x165667b1) ^ Math.imul(salt | 0, 0x9e3779b9)) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    out[k] = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
}

/** The side of the `j`-th flagged side in `flags`. */
function nth(flags: Uint8Array, j: number): number {
  for (let s = 0; s < 4; s++) {
    if (flags[s] !== 1) continue;
    if (j === 0) return s;
    j--;
  }
  return 0;
}

/** T · Ry(yaw) · S at instance offset `o`, from ARG: x, y, z, yaw, sx, sy, sz. */
function upright(m: Float32Array, o: number): void {
  const x = ARG[0], y = ARG[1], z = ARG[2], yaw = ARG[3], sx = ARG[4], sy = ARG[5], sz = ARG[6];
  const c = Math.cos(yaw), s = Math.sin(yaw);
  m[o] = c * sx; m[o + 1] = 0; m[o + 2] = -s * sx; m[o + 3] = 0;
  m[o + 4] = 0; m[o + 5] = sy; m[o + 6] = 0; m[o + 7] = 0;
  m[o + 8] = s * sz; m[o + 9] = 0; m[o + 10] = c * sz; m[o + 11] = 0;
  m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
}

/**
 * T · R · S at instance offset `o`, R the Euler angles (rx, ry, rz) in XYZ order, as three's Matrix4.compose writes it; from
 * ARG: x, y, z, rx, ry, rz, sx, sy, sz.
 */
function trs(m: Float32Array, o: number): void {
  const x = ARG[0], y = ARG[1], z = ARG[2], rx = ARG[3], ry = ARG[4], rz = ARG[5], sx = ARG[6], sy = ARG[7], sz = ARG[8];
  const a = Math.cos(rx), b = Math.sin(rx), c = Math.cos(ry), d = Math.sin(ry), e = Math.cos(rz), f = Math.sin(rz);
  const ae = a * e, af = a * f, be = b * e, bf = b * f;
  m[o] = c * e * sx; m[o + 1] = (af + be * d) * sx; m[o + 2] = (bf - ae * d) * sx; m[o + 3] = 0;
  m[o + 4] = -c * f * sy; m[o + 5] = (ae - bf * d) * sy; m[o + 6] = (be + af * d) * sy; m[o + 7] = 0;
  m[o + 8] = d * sz; m[o + 9] = -b * c * sz; m[o + 10] = a * c * sz; m[o + 11] = 0;
  m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
}

/**
 * A card at (x, y, z), its face toward (nx, ny, nz) and its +y toward (tx, ty, tz) as far as the face allows, scaled (sx, sy):
 * the mockup's cardMatrix. From ARG: x, y, z, nx, ny, nz, tx, ty, tz, sx, sy.
 */
function card(m: Float32Array, o: number): void {
  const x = ARG[0], y = ARG[1], z = ARG[2], tx = ARG[6], ty = ARG[7], tz = ARG[8], sx = ARG[9], sy = ARG[10];
  let nx = ARG[3], ny = ARG[4], nz = ARG[5];
  let l = Math.sqrt(nx * nx + ny * ny + nz * nz);
  if (l < 1e-9) { nx = 0; ny = 0; nz = 1; l = 1; }
  nx /= l; ny /= l; nz /= l;
  const d = tx * nx + ty * ny + tz * nz;
  let yx = tx - d * nx, yy = ty - d * ny, yz = tz - d * nz, yl = Math.sqrt(yx * yx + yy * yy + yz * yz);
  if (yl < 1e-6) { yx = -nx * ny; yy = 1 - ny * ny; yz = -nz * ny; yl = Math.sqrt(yx * yx + yy * yy + yz * yz); }
  if (yl < 1e-6) { yx = 1 - nx * nx; yy = -ny * nx; yz = -nz * nx; yl = Math.sqrt(yx * yx + yy * yy + yz * yz); }
  yx /= yl; yy /= yl; yz /= yl;
  const xx = yy * nz - yz * ny, xy = yz * nx - yx * nz, xz = yx * ny - yy * nx;
  m[o] = xx * sx; m[o + 1] = xy * sx; m[o + 2] = xz * sx; m[o + 3] = 0;
  m[o + 4] = yx * sy; m[o + 5] = yy * sy; m[o + 6] = yz * sy; m[o + 7] = 0;
  m[o + 8] = nx; m[o + 9] = ny; m[o + 10] = nz; m[o + 11] = 0;
  m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
}

/** Rubble: two talus piles a dressed face, one often in a corner, against the plinth (the mockup's `pile`). */
function rocks(per: number, m: Float32Array, at: number, t: Float32Array | null): void {
  if (dressedCount === 0) return;
  for (let i = 0; i < per; i++) {
    const s = nth(DRESSED, i % dressedCount), p = ((i / dressedCount) | 0) & 1;
    const lo = -LIM[LO_SIDE[s]], hi = LIM[HI_SIDE[s]];
    draws(RF, K_ROCK, 4 + s, p, 4);
    let c = lo + 0.3 + (hi - lo - 0.6) * RF[0];
    if (p === 0 && RF[1] < 0.6) { // debris collects in the corners
      const cLo = LIM[LO_SIDE[s]] > OPEN_LIM, cHi = LIM[HI_SIDE[s]] > OPEN_LIM;
      if (cHi && (!cLo || RF[2] < 0.5)) c = hi - 0.35;
      else if (cLo) c = lo + 0.35;
    }
    const spread = 0.25 + 0.75 * RF[3];
    // A rock that would stand past what the face holds, or on a burrow's mark, is drawn again, up to ROCK_TRIES times: the
    // budget's rocks go where they may, not to waste. Draw `a` of instance i is the hash's instance i + 256·a; its gauss
    // draws are the mockup's, three draws about −1 to 1 (0 to 2 along, 3 to 5 out).
    for (let a = 0; a < ROCK_TRIES; a++) {
      const j = i + 256 * a;
      draws(RI, K_ROCK, s, j, 11);
      const extra = Math.abs((RI[3] + RI[4] + RI[5] - 1.5) / 1.5) * spread * 0.75;
      const along = c + ((RI[0] + RI[1] + RI[2] - 1.5) / 1.5) * spread * 1.3;
      const lean = extra / spread, held = lean <= 0 ? 0 : lean >= 1 ? 1 : lean; // Math.min(1, Math.max(0, lean)), written out
      const size = (0.03 + 0.3 * Math.pow(RI[6], 2.4)) * (1.2 - 0.6 * held);
      const sy = size < ROCK_S_MAX ? size : ROCK_S_MAX;
      const sx = sy * (0.8 + 0.5 * RI[7]), sz = sy * (0.8 + 0.5 * RI[8]);
      const r = ROCK_REACH * (sx > sz ? sx : sz);
      if (along - r < lo || along + r > hi) continue; // past what the face holds
      const out0 = PLINTH_OUT + r + extra, out = out0 < RUBBLE_REACH ? out0 : RUBBLE_REACH;
      const u = (out - FACE) * INX[s] + along * ALX[s], v = (out - FACE) * INZ[s] + along * ALZ[s];
      if (burrow && !(Math.sqrt(u * u + v * v) - r >= BURROW_CLEAR)) continue; // on a burrow's mark (F-16)
      ARG[0] = cellX + u; ARG[1] = sy * (ROCK_BED - ROCK_SINK); ARG[2] = cellZ + v; ARG[3] = TAU * RI[9];
      ARG[4] = sx; ARG[5] = sy; ARG[6] = sz;
      upright(m, (at + i) * 16);
      if (t !== null) {
        const g = 0.78 + 0.27 * RI[10], o = (at + i) * 3;
        t[o] = g * ZONE[0]; t[o + 1] = g * ZONE[1]; t[o + 2] = g * ZONE[2];
      }
      break;
    }
  }
}

/**
 * How far from the centre face `s`'s plinth stones run toward its end at side `e` (the ruling on their ends, fix round 1),
 * two millimetres short, into END[0]:
 *  - `e` has a wall: to the corner, its plinth face, where it is dressed; OPEN_CLEAR short of a bare one (M12).
 *  - `e` is open and bare (a lock's passage, SR-6b): OPEN_CLEAR short, nothing before its groove bars.
 *  - `e` is open, the next cell's same face is dressed, and the far side (`s`'s opposite, in this cell or the next) has a
 *    wall: to the cell's edge, so a straight run's stones meet the next cell's (the wall's piece is CELL + WALL_T long, so its
 *    plinth runs past the edge). Nothing moves there: a shift wall slides through a corner with only its own wall
 *    (core/shiftWalls), and both of this edge's corners have two; the gates stand on the Yard's edge, with no wall beyond.
 *  - else: to the corner line, where a wall that moves would stand.
 */
function stoneEnd(s: number, e: number): void {
  if (WALL[e] === 1) {
    END[0] = (DRESSED[e] === 1 ? WALL_LIM : OPEN_LIM) - 0.002;
    return;
  }
  const l = lay!, nx = gridX + STEP_X[e], nz = gridZ + STEP_Z[e], far = DIRS[(s + 2) & 3];
  if (bareOn(l, gridX, gridZ, DIRS[e])) {
    END[0] = OPEN_LIM - 0.002;
    return;
  }
  const runs = wallOn(l, nx, nz, DIRS[s]) && !bareOn(l, nx, nz, DIRS[s]), held = wallOn(l, gridX, gridZ, far) || wallOn(l, nx, nz, far);
  END[0] = (runs && held ? HALF : WALL_LIM) - 0.002;
}

/**
 * Plinth stones: each dressed face's plinth laid end to end in stones 0.9 to 1.7 m long (shared out so a face holds its part of
 * `per`), each a little taller than the plinth and STONE_PROUD in front of it, so the stones are what shows of it.
 */
function stones(per: number, m: Float32Array, at: number, t: Float32Array | null): void {
  if (dressedCount === 0) return;
  let first = 0;
  for (let q = 0; q < dressedCount; q++) {
    const s = nth(DRESSED, q), budget = ((per / dressedCount) | 0) + (q < per % dressedCount ? 1 : 0);
    stoneEnd(s, LO_SIDE[s]);
    const lo = -END[0];
    stoneEnd(s, HI_SIDE[s]);
    const hi = END[0], run = hi - lo;
    const n0 = Math.round(run / 1.25), n = n0 < 1 ? 1 : n0 > budget ? budget : n0;
    let total = 0;
    for (let k = 0; k < n; k++) {
      draws(RI, K_STONE, s, k, 1);
      total += 0.9 + 0.8 * RI[0];
    }
    let a = lo;
    for (let k = 0; k < n; k++) {
      draws(RI, K_STONE, s, k, 6);
      const L = (run * (0.9 + 0.8 * RI[0])) / total, mid = a + L / 2;
      a += L;
      const front = FACE - PLINTH_OUT - STONE_PROUD; // from the centre
      const a0 = mid - L / 2, a1 = mid + L / 2, near = a0 <= 0 && a1 >= 0 ? 0 : a0 > 0 ? a0 : -a1;
      if (burrow && Math.sqrt(front * front + near * near) < BURROW_CLEAR) continue;
      const h = PLINTH_H * (1 + 0.07 * RI[1]) + 0.004;
      const out = PLINTH_OUT + STONE_PROUD - STONE_DEPTH / 2;
      const u = (out - FACE) * INX[s] + mid * ALX[s], v = (out - FACE) * INZ[s] + mid * ALZ[s];
      ARG[0] = cellX + u; ARG[1] = h / 2 - 0.004; ARG[2] = cellZ + v;
      ARG[3] = (RI[2] - 0.5) * 0.01; ARG[4] = FACE_YAW[s] + (RI[3] - 0.5) * 0.008; ARG[5] = (RI[4] - 0.5) * 0.01;
      ARG[6] = L - STONE_GAP; ARG[7] = h; ARG[8] = STONE_DEPTH;
      trs(m, (at + first + k) * 16);
      if (t !== null) {
        const g = 0.9 + 0.18 * RI[5], o = (at + first + k) * 3;
        t[o] = g * ZONE[0]; t[o + 1] = g * ZONE[1]; t[o + 2] = g * ZONE[2];
      }
    }
    first += budget;
  }
}

/**
 * Grass tufts: most in clumps at a dressed wall's foot (the mockup's wall-foot `tuft`), the rest small, in the floor, fewer in the
 * middle of the way (its joint tufts). Each is six blades from one root.
 */
function tufts(per: number, m: Float32Array, at: number, t: Float32Array | null): void {
  if (allBare) return; // a landmark's cell stays bare, floor and all (M12's why)
  for (let i = 0; i < per; i++) {
    draws(RC, K_TUFT, CELL_CODE, i, 12); // the cell's: whether it stands by a wall, and a floor tuft's every draw
    const onWall = dressedCount > 0 && RC[0] >= 0.3;
    let u = 0, v = 0, w = 0, height = 0, dry = 0, r = 0;
    let T = RC; // the draws of its own side code: its face's by a wall, the cell's in the floor
    if (onWall) {
      const s = nth(DRESSED, i % dressedCount), clump = ((i / dressedCount) | 0) % 3;
      const lo = -LIM[LO_SIDE[s]], hi = LIM[HI_SIDE[s]];
      draws(RF, K_TUFT, 4 + s, clump, 2);
      draws(RI, K_TUFT, s, i, 12);
      T = RI;
      const dens = RF[1];
      w = 0.8 + 0.5 * RI[1];
      height = 0.1 + (0.25 + 0.25 * dens) * RI[4];
      r = TUFT_REACH * w + LEAN * height;
      const along = lo + (hi - lo) * RF[0] + (RI[2] - 0.5) * 0.5;
      if (along - r < lo || along + r > hi) continue;
      const out = PLINTH_OUT + 0.02 + 0.12 * RI[3];
      u = (out - FACE) * INX[s] + along * ALX[s];
      v = (out - FACE) * INZ[s] + along * ALZ[s];
      dry = 0.25;
    } else {
      w = 0.5 + 0.3 * RC[1];
      height = 0.05 + 0.14 * RC[5];
      r = TUFT_REACH * w + LEAN * height;
      const spanU = LIM[3] + LIM[1] - 2 * r, spanV = LIM[0] + LIM[2] - 2 * r;
      if (spanU < 0 || spanV < 0) continue;
      u = -LIM[3] + r + spanU * RC[2];
      v = -LIM[0] + r + spanV * RC[3];
      if (u > -0.9 && u < 0.9 && v > -0.9 && v < 0.9 && RC[4] > 0.4) continue; // the middle of the way is trodden
      dry = 0.35;
    }
    if (burrow && !(Math.sqrt(u * u + v * v) - r >= BURROW_CLEAR)) continue; // on a burrow's mark (F-16)
    ARG[0] = cellX + u; ARG[1] = 0; ARG[2] = cellZ + v;
    ARG[3] = (T[6] - 0.5) * 2 * TILT; ARG[4] = TAU * T[7]; ARG[5] = (T[8] - 0.5) * 2 * TILT;
    ARG[6] = w; ARG[7] = height; ARG[8] = w;
    trs(m, (at + i) * 16);
    if (t !== null) {
      const pal = T[9] < dry ? 4 + ((T[10] * 2) | 0) : (T[10] * 4) | 0;
      const k = 0.8 + 0.3 * T[11], o = (at + i) * 3;
      t[o] = GRASS[pal * 3] * k; t[o + 1] = GRASS[pal * 3 + 1] * k; t[o + 2] = GRASS[pal * 3 + 2] * k;
    }
  }
}

/**
 * Plants: every other one a fern at a dressed wall's foot (the mockup's `fern`), the rest low rosettes by a wall or in the floor.
 * One by a wall faces out of it (M-1): its fan turned to the face's normal, its root FERN_BACK of its size in front of the plinth.
 */
function plants(per: number, m: Float32Array, at: number, t: Float32Array | null): void {
  if (allBare) return; // a landmark's cell stays bare, floor and all (M12's why)
  for (let i = 0; i < per; i++) {
    const fern = (i & 1) === 0 && dressedCount > 0;
    draws(RC, K_PLANT, CELL_CODE, i, 8); // the cell's: whether a rosette stands by a wall, and a floor one's every draw
    let u = 0, v = 0, size = 0, sy = 0, r = 0, tilt = 0, yaw = 0;
    let T = RC; // the draws of its own side code: its face's by a wall, the cell's in the floor
    if (fern || (dressedCount > 0 && RC[0] < 0.6)) {
      const s = nth(DRESSED, (fern ? i >> 1 : i) % dressedCount), lo = -LIM[LO_SIDE[s]], hi = LIM[HI_SIDE[s]];
      draws(RI, K_PLANT, s, i, 8);
      T = RI;
      size = fern ? 0.45 + 0.35 * RI[1] : 0.13 + 0.1 * RI[1];
      sy = fern ? size * (0.85 + 0.25 * RI[2]) : size * 0.4;
      tilt = fern ? (RI[3] - 0.5) * 2 * TILT : 0;
      r = PLANT_REACH * size + (fern ? LEAN * PLANT_TOP * sy : 0);
      if (hi - lo < 2 * r) continue;
      const along = lo + r + (hi - lo - 2 * r) * RI[4];
      const out = PLINTH_OUT + FERN_BACK * size + 0.01 + (fern ? 0.03 : 0.1) * RI[5];
      u = (out - FACE) * INX[s] + along * ALX[s];
      v = (out - FACE) * INZ[s] + along * ALZ[s];
      yaw = NORMAL_YAW[s] + (RI[6] - 0.5) * 2 * FERN_JITTER;
    } else {
      size = 0.13 + 0.1 * RC[1];
      sy = size * 0.4;
      r = PLANT_REACH * size;
      const spanU = LIM[3] + LIM[1] - 2 * r, spanV = LIM[0] + LIM[2] - 2 * r;
      if (spanU < 0 || spanV < 0) continue;
      u = -LIM[3] + r + spanU * RC[4];
      v = -LIM[0] + r + spanV * RC[5];
      yaw = TAU * RC[6];
    }
    if (burrow && !(Math.sqrt(u * u + v * v) - r >= BURROW_CLEAR)) continue; // on a burrow's mark (F-16)
    ARG[0] = cellX + u; ARG[1] = 0; ARG[2] = cellZ + v; ARG[3] = tilt; ARG[4] = yaw; ARG[5] = 0;
    ARG[6] = size; ARG[7] = sy; ARG[8] = size;
    trs(m, (at + i) * 16);
    if (t !== null) {
      const g = 0.78 + 0.32 * T[7], o = (at + i) * 3;
      t[o] = g; t[o + 1] = g; t[o + 2] = g;
    }
  }
}

/**
 * Ivy leaves on the face's own ivy, leaf by leaf, under LEAF_TOP: along LEAF_STRANDS strands that hang from the wall's top down
 * the face's drop (the mockup's `hang`) or climb from its foot up its climb (`climb`), each inside the narrowest curtain about
 * the slide, shorter toward the curtain's edges. A leaf is the cropped quad of LEAF_BOX, its origin the blade's base.
 *
 * The budget goes where a leaf can show (fix round 1): a hanging face whose ivy cannot reach under LEAF_TOP holds none (it is
 * left out of IVIED); a hanging strand ends between the face's lowest reach and HANG_END_MAX, so some of it is always under
 * LEAF_TOP; the strands start spread across the part of the curtain the face holds; each strand's leaves are stratified up its
 * height, one to each equal step; and a leaf that would stand past the curtain's edge is drawn again, up to LEAF_TRIES times.
 */
function leaves(per: number, m: Float32Array, at: number, t: Float32Array | null): void {
  if (iviedCount === 0) return;
  for (let i = 0; i < per; i++) {
    const fi = i % iviedCount, s = nth(IVIED, fi), within = (i / iviedCount) | 0, k = within % LEAF_STRANDS, f = 4 + s;
    // This leaf is number `q` of its strand's `nq`, so the strand's leaves take one equal step of its height each.
    const onFace = (((per - 1 - fi) / iviedCount) | 0) + 1, q = (within / LEAF_STRANDS) | 0;
    const nq = (((onFace - 1 - k) / LEAF_STRANDS) | 0) + 1;
    const byte = ivyBytes[cell * 4 + s], hanging = (byte & 64) !== 0;
    const slide = ((byte & IVY_STEPS) / IVY_STEPS - 0.5) * 2 * IVY_REACH;
    const reach = REACH[s];
    draws(RF, K_LEAF, f, k, 6); // the strand's
    // The part of the curtain the face holds, and the strands spread across it.
    const cLo = slide - IVY_HALF > -LIM[LO_SIDE[s]] ? slide - IVY_HALF : -LIM[LO_SIDE[s]];
    const cHi = slide + IVY_HALF < LIM[HI_SIDE[s]] ? slide + IVY_HALF : LIM[HI_SIDE[s]];
    const span = cHi - cLo, inset = span * 0.12;
    const s0 = cLo + inset + (span - 2 * inset) * ((k + 0.15 + 0.7 * RF[0]) / LEAF_STRANDS);
    const e = Math.abs(s0 - slide) / IVY_HALF, taper = 1 - 0.45 * (e < 1 ? e * e : 1);
    const ph = TAU * RF[3], amp = 0.04 + 0.08 * RF[4], drift = (RF[5] - 0.5) * IVY_HALF * 0.4;
    let yBot = 0.3, yTop = LEAF_TOP, end = 0;
    if (hanging) {
      // The mockup's lengths, longer ones likelier, shorter toward the curtain's edges, mapped onto the ends a leaf can show at.
      const lo = WALL_H - reach > 0.3 ? WALL_H - reach : 0.3;
      const short = (1 - (0.35 + 0.65 * Math.pow(RF[2], 0.4)) * taper) / HANG_SHORTEST;
      end = lo + (HANG_END_MAX - lo) * (short < 1 ? short : 1);
      yBot = end;
    } else {
      end = reach * (0.35 + 0.65 * Math.sqrt(RF[2])) * taper;
      yTop = end < LEAF_TOP ? end : LEAF_TOP;
    }
    for (let a = 0; a < LEAF_TRIES; a++) {
      const j = i + 256 * a;
      draws(RI, K_LEAF, s, j, 13);
      // The leaf: the mockup's size for its height, times LEAF_SCALE; R is how far it reaches from its origin, however it turns.
      // Its mix(0.1, 0.24, smooth(3, 18, y0)) is written out, operation for operation, so no call takes a number.
      const y0 = yBot + ((yTop - yBot) * (q + RI[0])) / nq;
      const rise = (y0 - 3) / (18 - 3), up = rise <= 0 ? 0 : rise >= 1 ? 1 : rise; // clamped as clamp01 does, written out
      let size = hanging
        ? (0.1 + (0.24 - 0.1) * (up * up * (3 - 2 * up))) * (0.75 + 0.5 * RI[1]) * (y0 - yBot < 1.2 ? 0.75 : 1)
        : 0.08 + 0.07 * RI[1];
      size *= LEAF_SCALE;
      const sx = size * (0.85 + 0.3 * RI[2]), R = (sx * LEAF_W) / 2 + size * LEAF_H;
      if (yTop - yBot < 2 * R) continue;
      const y = y0 < yBot + R ? yBot + R : y0 > yTop - R ? yTop - R : y0;
      const sign = RI[3] < 0.5 ? -1 : 1;
      const along = (hanging
        ? s0 + Math.sin(y * 0.45 + ph) * amp + Math.sin(y * 1.3 + ph * 2) * 0.03
        : s0 + drift * (y / end) + Math.sin(y * 1.7 + k) * 0.05) + sign * size * 0.15;
      if (along - R < cLo || along + R > cHi) continue; // past the curtain's edge: drawn again
      const sw = Math.sin(y * 0.7 + ph);
      const fall = (y - 0.5) / (0.3 - 0.5), foot = fall <= 0 ? 0 : fall >= 1 ? 1 : fall; // smooth(0.5, 0.3, y), written out
      const out = hanging ? 0.055 + 0.04 * sw * sw + 0.03 * RI[4] : PLINTH_OUT * (foot * foot * (3 - 2 * foot)) + 0.045 + 0.03 * RI[4];
      const u = (out - FACE) * INX[s] + along * ALX[s], v = (out - FACE) * INZ[s] + along * ALZ[s];
      if (burrow && !(Math.sqrt(u * u + v * v) - R >= BURROW_CLEAR)) continue; // on a burrow's mark (F-16)
      const q5 = RI[5] - 0.5, q6 = RI[6], q7 = RI[7] - 0.5;
      const q8 = RI[8], q9 = RI[9], q10 = RI[10] - 0.5;
      ARG[0] = cellX + u; ARG[1] = y; ARG[2] = cellZ + v; ARG[9] = sx; ARG[10] = size;
      if (hanging) {
        ARG[3] = INX[s] * 1.1 + q5; ARG[4] = 0.6 * q6 - 0.1; ARG[5] = INZ[s] * 1.1 + q7;
        ARG[6] = ALX[s] * sign * (0.3 + 0.7 * q8); ARG[7] = -0.6 + 0.9 * q9; ARG[8] = ALZ[s] * sign * (0.3 + 0.7 * q8);
      } else {
        ARG[3] = INX[s] + q5 * 0.9; ARG[4] = 0.45 * q6; ARG[5] = INZ[s] + q7 * 0.9;
        ARG[6] = q8 - 0.5; ARG[7] = q9; ARG[8] = q10;
      }
      card(m, (at + i) * 16);
      if (t !== null) {
        const o = (at + i) * 3;
        if (RI[11] < 0.18) { t[o] = 1.2; t[o + 1] = 1.25; t[o + 2] = 0.85; } // a young leaf
        else { const g = 0.7 + 0.42 * RI[12]; t[o] = g; t[o + 1] = g; t[o + 2] = g; }
      }
      break;
    }
  }
}

/**
 * Mist sheets (the mockup's `buildWisps`): `per` a cell, spaced along the way the cell runs, near its middle, 3 m wide and
 * 1.3 to 1.9 m high, their centres under 1.2 m. The matrix carries the place and the size; the sheet's material turns it to the eye.
 */
function mist(per: number, m: Float32Array, at: number, t: Float32Array | null): void {
  if (burrow) return; // a sheet 3 m wide would hang over the mark
  const alongZ = WALL[0] === 0 || WALL[2] === 0;
  for (let i = 0; i < per; i++) {
    draws(RC, K_MIST, CELL_CODE, i, 4);
    const along = (per === 1 ? 0 : (i / (per - 1)) * 2 - 1) * 0.95 + (RC[0] - 0.5) * 0.4;
    const across = (RC[1] - 0.5) * 0.6;
    ARG[0] = cellX + (alongZ ? across : along); ARG[1] = 0.55 + 0.5 * RC[2]; ARG[2] = cellZ + (alongZ ? along : across);
    ARG[3] = 0; ARG[4] = 3; ARG[5] = 1.3 + 0.6 * RC[3]; ARG[6] = 1;
    upright(m, (at + i) * 16);
    if (t !== null) {
      const o = (at + i) * 3;
      t[o] = 1; t[o + 1] = 1; t[o + 2] = 1;
    }
  }
}

// ---- end of the update path ---------------------------------------------------------------------------------------------
