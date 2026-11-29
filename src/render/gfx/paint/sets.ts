import type { PaintKey } from '../painters';
import { BUILDING_SETS } from './buildingSets';
import { FX_CARDS } from './fxCards';
import { GROUND_SETS } from './groundSets';
import { HUSK_SETS } from './huskSets';
import { MAZE_CARDS } from './mazeCards';
import { MAZE_SETS } from './mazeSets';
import type { SetSpec, TexelSet } from './pbr';
import { PEOPLE_SETS } from './peopleSets';
import { PLANT_CARDS } from './plantCards';
import { STORY_SETS } from './storySets';

// Every texture set, by name, and its key at each Texture quality: `${name}@${side}`, the set's width in texels. The
// bank paints, caches and hands out a set under its key, its maps back to back (pbr.ts). Pure: no three.js, no DOM, no
// clock, no Math.random.

/** Texture quality: High paints a set at its size; Low at half that a side, never under 32. */
export type Quality = 'low' | 'high';

const CHECK_LIGHT = [0.8, 0.78, 0.74], CHECK_DARK = [0.32, 0.3, 0.28];

/**
 * A debug checker, for the look page and the tests: four squares a side over a metre, the light squares raised and
 * smoother than the dark, so the normal and roughness maps show under the sun. The game never asks for it (setKeys).
 */
const check: TexelSet = {
  kind: 'texels', maps: 3, size: 64, metres: 1, strength: 3, rough: 0.8, flat: [143, 138, 130],
  paint: (u, v, o) => {
    const light = (Math.floor(u * 4) + Math.floor(v * 4)) % 2 === 0;
    const c = light ? CHECK_LIGHT : CHECK_DARK;
    o.r = c[0];
    o.g = c[1];
    o.b = c[2];
    o.h = light ? 1 : 0;
    o.ro = light ? 0.35 : 0.8;
  },
};

/** The checker and every family's sets. */
export const SETS: Readonly<Record<string, SetSpec>> = Object.freeze({
  check, ...BUILDING_SETS, ...GROUND_SETS, ...PLANT_CARDS, ...FX_CARDS, ...MAZE_SETS, ...MAZE_CARDS, ...PEOPLE_SETS, ...HUSK_SETS,
  ...STORY_SETS,
});

/** The set of that name, or null for a name no set has. */
export function setSpec(name: string): SetSpec | null {
  return Object.hasOwn(SETS, name) ? SETS[name] : null;
}

/** The side a set is painted at: its size at High, or when fixed; at Low half that, never under 32 nor over its size. */
export function setSide(spec: SetSpec, q: Quality): number {
  if (q === 'high' || spec.fixed) return spec.size;
  return Math.min(spec.size, Math.max(32, Math.floor(spec.size / 2)));
}

/** The set's key at that quality. Throws for a name no set has. */
export function setKey(name: string, q: Quality): PaintKey {
  const spec = setSpec(name);
  if (!spec) throw new Error(`no texture set is named ${name}`);
  return `${name}@${setSide(spec, q)}`;
}

/**
 * The sets the base in look C wears (render/base/compose, and the fields' beds, render/crops' BedsView), as a new run's first
 * view needs them: the houses' five slots, the ground (the grass's mask, the paths' dirt and edge), the trees' bark and cards,
 * the fire's two sprites, and the fields' soil.
 */
export const BASE_SETS: readonly string[] = Object.freeze([
  'plaster', 'timber', 'rooftile', 'thatch', 'masonry', 'basemask', 'dirt', 'pathedge', 'bark', 'needle', 'leaf', 'flame', 'softdot',
  'soil',
]);

/**
 * The sets the maze in look C wears (render/maze's buildMazeMeshes, through render/maze/compose's mazeLook, and its grinding
 * dust), as a run's first view of a corridor needs them: the wall's and the flags' stone, the rubble's, the weathering noise,
 * the ivy's curtain and leaf, the fern, and the dust's puff.
 */
export const MAZE_DRAWN_SETS: readonly string[] = Object.freeze([
  'mazewall', 'mazeflags', 'mazerock', 'mazenoise', 'mazeivycurtain', 'mazeivyleaf', 'mazefern', 'mazepuff',
]);

/**
 * The sets the story wears that page start paints: the shaft's plate, since the trailer's shaft is a new player's first
 * view. The ending's meadow is not one: the run's build asks for it, long before the ending.
 */
export const STORY_DRAWN_SETS: readonly string[] = Object.freeze(['shaftplate']);

/**
 * The sets the game draws, which page start paints: the shaft's plate first (stage 5 Part C), then the people's attire,
 * then the base's, then the maze's (stage 3 Task 14), then the Husk's stone and root, which every run's herd wears
 * (stage 5 Task 9).
 */
export const DRAWN_SETS: readonly string[] = Object.freeze([
  ...STORY_DRAWN_SETS, ...Object.keys(PEOPLE_SETS), ...BASE_SETS, ...MAZE_DRAWN_SETS, ...Object.keys(HUSK_SETS),
]);

/** Every set the game wears, keyed at that quality: all but the debug checker. */
export function setKeys(q: Quality): PaintKey[] {
  return Object.keys(SETS)
    .filter((name) => name !== 'check')
    .map((name) => setKey(name, q));
}
