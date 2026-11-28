import { CONFIG } from '../../../config';
import { BASE_PATHS, BASE_PROPS, TREES, footprint, type BaseBox } from '../../../core/baseLayout';
import { noise3, smooth } from './noise';

// Where the yard's grass grows, and how tall: a share at each spot of the base, 0 for none and 1 for full height, in the
// base's own metres (its centre at the cage hatch, north -z). The grass (Task 9) reads it from the `basemask` set
// (groundSets), painted from this over MASK_SPAN. Pure: no three.js, no DOM, no clock, no Math.random.

/** Metres across the mask, centred on the yard: the `basemask` set covers this square. */
export const MASK_SPAN = 160;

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
/** No grass this near the campfire: its ring of trodden earth. */
const FIRE_CLEAR = 3.5;
/** Half-height grass this near a trunk, where the shade is. */
const TRUNK_NEAR = 1.2;
const TRUNK_SHARE = 0.5;
/** Elsewhere the grass is this tall at least, in patches about PATCH_M across. */
const PATCH_LOW = 0.55;
const PATCH_M = 6;
const RAGGED_SEED = 3;
const PATCH_SEED = 5;

/** Every prop's footprint, grown: the shelter and the herb bed too, though they are walked on. */
const BARE: readonly BaseBox[] = BASE_PROPS.map((p) => {
  const b = footprint(p), g = p.kind === 'pen' ? PEN_GROW : PROP_GROW;
  return { minX: b.minX - g, maxX: b.maxX + g, minZ: b.minZ - g, maxZ: b.maxZ + g };
});
const FIRE = BASE_PROPS.find((p) => p.kind === 'campfire')!;
/** The box round every trunk's reach, so a spot outside the forest skips them all. */
const FOREST: BaseBox = TREES.reduce<BaseBox>(
  (b, t) => ({
    minX: Math.min(b.minX, t.x - TRUNK_NEAR), maxX: Math.max(b.maxX, t.x + TRUNK_NEAR),
    minZ: Math.min(b.minZ, t.z - TRUNK_NEAR), maxZ: Math.max(b.maxZ, t.z + TRUNK_NEAR),
  }),
  { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity },
);

const within = (b: BaseBox, x: number, z: number, grow: number): boolean =>
  x >= b.minX - grow && x <= b.maxX + grow && z >= b.minZ - grow && z <= b.maxZ + grow;

/**
 * The grass's share at a spot of the base, 0 (none) to 1 (full height): 0 outside the yard square, on a path (its edge
 * ragged by PATH_RAGGED of noise), on any prop's footprint grown by PROP_GROW (the pen's by PEN_GROW) and within
 * FIRE_CLEAR of the campfire; TRUNK_SHARE within TRUNK_NEAR of a trunk; elsewhere PATCH_LOW to 1 in patches.
 */
export function grassShare(x: number, z: number): number {
  if (!(Math.abs(x) <= YARD_HALF && Math.abs(z) <= YARD_HALF)) return 0; // NaN too
  const rag = (smooth(0.25, 0.75, noise3(x * RAGGED_PER_M, 0.5, z * RAGGED_PER_M, RAGGED_SEED)) - 0.5) * 2 * PATH_RAGGED;
  for (const r of BASE_PATHS) if (within(r, x, z, rag)) return 0;
  for (const b of BARE) if (within(b, x, z, 0)) return 0;
  if (Math.hypot(x - FIRE.x, z - FIRE.z) <= FIRE_CLEAR) return 0;
  if (within(FOREST, x, z, 0)) {
    for (const t of TREES) {
      const dx = x - t.x, dz = z - t.z;
      if (dx * dx + dz * dz <= TRUNK_NEAR * TRUNK_NEAR) return TRUNK_SHARE;
    }
  }
  const n = noise3(x / PATCH_M, 1.5, z / PATCH_M, PATCH_SEED);
  return PATCH_LOW + (1 - PATCH_LOW) * smooth(0.25, 0.75, n);
}
