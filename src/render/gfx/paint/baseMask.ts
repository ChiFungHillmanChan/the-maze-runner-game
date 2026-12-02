import { CONFIG } from '../../../config';
import { BASE_PATHS, BASE_PROPS, BASE_WALL_FACE, TREES, footprint, winchBox, type BaseBox } from '../../../core/baseLayout';
import { COURSE, COURSE_LINE_W } from '../../../people/runnerPlaces';
import { noise3, smooth } from './noise';

// Where the yard's grass grows, and how tall: a share at each spot of the base, 0 for none and 1 for full height, in the
// base's own metres (its centre at the cage hatch, north -z). The grass (Task 9) reads it from the `basemask` set
// (groundSets), painted from this over MASK_SPAN. Pure: no three.js, no DOM, no clock, no Math.random.

/** Metres across the mask, centred on the yard: the `basemask` set covers this square. */
export const MASK_SPAN = 160;
/** The mask's texels a side (the `basemask` set's size, groundSets): each MASK_SPAN / MASK_TEXELS m, 0.625 m. */
export const MASK_TEXELS = 256;

/** Half the yard's side in metres, as maze.ts's buildYardGrass lays it: out to the middle of the base's walls. */
export const YARD_HALF = ((CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1) * CONFIG.CELL) / 2;

/**
 * A path's edge wanders this far either way, so the grass does not stop along a ruled line. The noise is stretched
 * (its middle half onto the whole range), since value noise seldom strays far from a half: unstretched, the edge would
 * seldom wander more than a quarter metre.
 */
const PATH_RAGGED = 0.4;
/** How fast the path's edge wanders, per metre: a bend every two metres or so. */
const RAGGED_PER_M = 0.45;
/** Every prop's footprint is grown by this, so no blade stands against a wall, a fence or a field's edge (P7)... */
const PROP_GROW = 0.25;
/** ...and the pen's by this, for its fence posts. */
const PEN_GROW = 0.3;
/**
 * No grass this near the campfire, as the mask's texels see it (texelReaches): its ring of trodden earth. The fire's seats
 * (render/base/yard's addSeats, a log behind each of its ring's places) reach 3.64 m from its middle at the outer ring's
 * far corners, so no blade stands through a seat.
 */
export const FIRE_CLEAR = 3.8;
/**
 * No grass this near the inner face of the base's walls, give or take the paths' ragged edge (PATH_RAGGED): the foot of
 * a wall that high is bare, where the rain seldom reaches and the sun never does. A texel or two of the mask.
 */
export const WALL_FOOT = 0.7;
/** How far past the start line's edge the grass stays off: a blade's bend (0.16 m) and a little, so none leans over it. */
const START_LINE_LEAN = 0.175;
/**
 * No grass this near the runner test's start line, as the mask's texels see it: the line (COURSE_LINE_W wide, drawn by
 * render/runnerProps) lies across the course at COURSE.startX, halfWidth either side of its line, and is the player's
 * guide. Its half-width and START_LINE_LEAN: 0.25 m.
 */
export const START_LINE_CLEAR = COURSE_LINE_W / 2 + START_LINE_LEAN;
/** Half-height grass this near a trunk, where the shade is. */
const TRUNK_NEAR = 1.2;
const TRUNK_SHARE = 0.5;
/**
 * No grass within TRUNK_CLEAR × s of a trunk's middle, as the mask's texels see it, s being the tree's scale (its trunk's
 * radius over TRUNK_R): every texel that circle reaches is bare, so no blade grows through a trunk.
 */
export const TRUNK_CLEAR = 0.4;
/** A trunk's radius at its foot in the forest's shapes as built (render/base/trees' TRUNK_R, a test pins them together). */
export const TRUNK_R = 0.3;
/** Elsewhere the grass is this tall at least, in patches about PATCH_M across. */
const PATCH_LOW = 0.55;
const PATCH_M = 6;
const RAGGED_SEED = 3;
const PATCH_SEED = 5;

/** Every prop's footprint, and the hatch's winch box, grown: the shelter and the herb bed too, though they are walked on. */
const BARE: readonly BaseBox[] = [
  ...BASE_PROPS.map((p) => {
    const b = footprint(p), g = p.kind === 'pen' ? PEN_GROW : PROP_GROW;
    return { minX: b.minX - g, maxX: b.maxX + g, minZ: b.minZ - g, maxZ: b.maxZ + g };
  }),
  // The hatch's winch, which stands beyond the hatch's own footprint.
  ((b) => ({ minX: b.minX - PROP_GROW, maxX: b.maxX + PROP_GROW, minZ: b.minZ - PROP_GROW, maxZ: b.maxZ + PROP_GROW }))(winchBox()),
];
const FIRE = BASE_PROPS.find((p) => p.kind === 'campfire')!;
/** The start line's middle: a box of no width across the course. */
const START_LINE: BaseBox = {
  minX: COURSE.startX, maxX: COURSE.startX,
  minZ: COURSE.line - CONFIG.RUNNER_TEST.halfWidth, maxZ: COURSE.line + CONFIG.RUNNER_TEST.halfWidth,
};
/** A texel's side, in metres. */
const TEXEL = MASK_SPAN / MASK_TEXELS;
/** Each trunk's clear circle's radius: TRUNK_CLEAR at the tree's scale. */
const TRUNK_CLEARS: readonly number[] = TREES.map((t) => (TRUNK_CLEAR * t.r) / TRUNK_R);
/** How far from a trunk its shade or its clear reaches a spot: the shade's TRUNK_NEAR, or its clear and a texel's diagonal. */
const TRUNK_REACH = Math.max(TRUNK_NEAR, Math.max(...TRUNK_CLEARS) + TEXEL * Math.SQRT2);
/** The box round every trunk's reach, so a spot outside the forest skips them all. */
const FOREST: BaseBox = TREES.reduce<BaseBox>(
  (b, t) => ({
    minX: Math.min(b.minX, t.x - TRUNK_REACH), maxX: Math.max(b.maxX, t.x + TRUNK_REACH),
    minZ: Math.min(b.minZ, t.z - TRUNK_REACH), maxZ: Math.max(b.maxZ, t.z + TRUNK_REACH),
  }),
  { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity },
);

const within = (b: BaseBox, x: number, z: number, grow: number): boolean =>
  x >= b.minX - grow && x <= b.maxX + grow && z >= b.minZ - grow && z <= b.maxZ + grow;

/** The near edge of the texel `x` stands in, along one axis: the mask's texel grid, from -MASK_SPAN / 2. */
const texelFrom = (x: number): number => (Math.floor(x / TEXEL + MASK_TEXELS / 2) - MASK_TEXELS / 2) * TEXEL;

/**
 * Whether the mask's texel the spot (x, z) stands in comes within `r` of (cx, cz). The mask is painted at its texels'
 * middles, and a blade grows only where its own texel is not bare (render/base/pure/grassField's grownShare): so a circle
 * is clear of blades only when every texel it reaches is bare, not just those whose middles it holds. A trunk's circle
 * is smaller than a texel.
 */
function texelReaches(x: number, z: number, cx: number, cz: number, r: number): boolean {
  const x0 = texelFrom(x), z0 = texelFrom(z);
  const dx = Math.max(x0 - cx, 0, cx - (x0 + TEXEL)), dz = Math.max(z0 - cz, 0, cz - (z0 + TEXEL));
  return dx * dx + dz * dz <= r * r;
}

/** Whether the mask's texel the spot (x, z) stands in comes within `r` of the box `b` (texelReaches, for a box). */
function texelReachesBox(x: number, z: number, b: BaseBox, r: number): boolean {
  const x0 = texelFrom(x), z0 = texelFrom(z);
  const dx = Math.max(b.minX - (x0 + TEXEL), 0, x0 - b.maxX), dz = Math.max(b.minZ - (z0 + TEXEL), 0, z0 - b.maxZ);
  return dx * dx + dz * dz <= r * r;
}

/** How far a path's edge has wandered at (x, z): PATH_RAGGED either way. */
const raggedAt = (x: number, z: number): number =>
  (smooth(0.25, 0.75, noise3(x * RAGGED_PER_M, 0.5, z * RAGGED_PER_M, RAGGED_SEED)) - 0.5) * 2 * PATH_RAGGED;
/** The wall foot's line, from the yard's middle (the walls' inner face is BASE_WALL_FACE): bare from here out, give or take the ragged edge. */
const WALL_LINE = BASE_WALL_FACE - WALL_FOOT;

/**
 * grassShare before its patches: 0 where none grows, TRUNK_SHARE in a trunk's shade, 1 elsewhere. The ragged edge's
 * noise is asked for only where it can tell, within PATH_RAGGED of a path's side or of the wall foot's line: the answer
 * is the same as asking everywhere, and most of the yard asks nothing.
 */
function standing(x: number, z: number): number {
  if (!(Math.abs(x) <= YARD_HALF && Math.abs(z) <= YARD_HALF)) return 0; // NaN too
  let rag = 0, asked = false;
  for (let i = 0; i < BASE_PATHS.length; i++) {
    const r = BASE_PATHS[i];
    if (within(r, x, z, -PATH_RAGGED)) return 0;
    if (!within(r, x, z, PATH_RAGGED)) continue;
    if (!asked) { rag = raggedAt(x, z); asked = true; }
    if (within(r, x, z, rag)) return 0;
  }
  const wall = Math.max(Math.abs(x), Math.abs(z));
  if (wall > WALL_LINE + PATH_RAGGED) return 0;
  if (wall > WALL_LINE - PATH_RAGGED) {
    if (!asked) rag = raggedAt(x, z);
    if (wall > WALL_LINE - rag) return 0;
  }
  for (let i = 0; i < BARE.length; i++) if (within(BARE[i], x, z, 0)) return 0;
  if (texelReaches(x, z, FIRE.x, FIRE.z, FIRE_CLEAR)) return 0;
  if (texelReachesBox(x, z, START_LINE, START_LINE_CLEAR)) return 0;
  if (within(FOREST, x, z, 0)) {
    // Every trunk's clear first: a spot in one trunk's shade may stand in a texel that reaches the next trunk's clear.
    let shade = false;
    for (let i = 0; i < TREES.length; i++) {
      const t = TREES[i], dx = x - t.x, dz = z - t.z;
      if (Math.abs(dx) > TRUNK_REACH || Math.abs(dz) > TRUNK_REACH) continue;
      if (texelReaches(x, z, t.x, t.z, TRUNK_CLEARS[i])) return 0;
      if (dx * dx + dz * dz <= TRUNK_NEAR * TRUNK_NEAR) shade = true;
    }
    if (shade) return TRUNK_SHARE;
  }
  return 1;
}

/**
 * The grass's share at a spot of the base, 0 (none) to 1 (full height): 0 outside the yard square, on a path (its edge
 * ragged by PATH_RAGGED of noise), within WALL_FOOT of the base's walls (as ragged), on any prop's footprint grown by
 * PROP_GROW (the pen's by PEN_GROW), where its texel reaches within FIRE_CLEAR of the campfire, within START_LINE_CLEAR
 * of the runner test's start line or within TRUNK_CLEAR × s of a trunk (texelReaches); TRUNK_SHARE within TRUNK_NEAR of
 * a trunk; elsewhere PATCH_LOW to 1 in patches.
 */
export function grassShare(x: number, z: number): number {
  const s = standing(x, z);
  if (s !== 1) return s;
  const n = noise3(x / PATCH_M, 1.5, z / PATCH_M, PATCH_SEED);
  return PATCH_LOW + (1 - PATCH_LOW) * smooth(0.25, 0.75, n);
}

/** Whether any grass grows at (x, z): grassShare over none, told without its patches' noise. */
export function grassGrows(x: number, z: number): boolean {
  return standing(x, z) > 0;
}
