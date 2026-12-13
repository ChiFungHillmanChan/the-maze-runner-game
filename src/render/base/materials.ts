import * as THREE from 'three';
import { sessionSurfaces, type SurfaceSet, type Surfaces } from '../gfx/surfaces';
import type { ShapeOpts, Slot } from './solid';

// The materials the base's houses and yard things wear, one per solid-kit slot: look C's (the mockup's materialsBC('c')).
// Each textured slot wears a building set (render/gfx/paint/buildingSets.ts) from the session's Surfaces: its albedo,
// normal and, where the set has one, roughness, as real textures from the start (stand-ins until painted), so a
// material's program is the same before and after its paint lands. Colour comes in as vertex colour (the solid kit's
// `color`), as the mockup tints one set many ways. None is patched (no onBeforeCompile), so every one shares three's
// standard programs (P5).

export type BaseMaterials = Readonly<Record<Slot, THREE.MeshStandardMaterial>>;

/** The texture set each textured slot wears. Cloth, paper and rope take plaster with a colour; metal takes stone (S1). */
export const SLOT_SETS: Readonly<Record<Exclude<Slot, 'glass'>, string>> = {
  plaster: 'plaster', wood: 'timber', tile: 'rooftile', thatch: 'thatch', stone: 'masonry',
};

/** The mockup's darker oak, for beams and posts: a vertex colour over the `timber` set (its oak's base over its planks'). */
export const OAK = 0xd9c4ae;

/** A beam's or a post's band in the `timber` set: inside its first plank, clear of the gaps (the solid kit's `band`). */
export const PLANK_BAND: readonly [number, number] = [0.03, 0.17];

/** The timber set's planks: 2 m a copy, five planks (render/gfx/paint/buildingSets.ts). */
export const PLANK_PITCH = 0.4;

/** The band of the timber's plank `k` (0..4): a beam cut from one plank, its grain along its length. */
export const plank = (k: number): readonly [number, number] => {
  const i = ((Math.floor(k) % 5) + 5) % 5;
  return [PLANK_BAND[0] + PLANK_PITCH * i, PLANK_BAND[1] + PLANK_PITCH * i];
};

/** Oak cut from one plank, which plank by where it stands, so neighbouring beams' grain differs. */
export const oak = (x: number, y: number, z: number, color = OAK): ShapeOpts => ({ band: plank(Math.abs(x * 3.7 + y * 1.3 + z * 2.9)), color });

/** A textured slot's material: the set's maps; its roughness map if it has one, else the set's roughness. */
function wear(set: SurfaceSet): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: set.map,
    normalMap: set.normalMap,
    roughnessMap: set.roughnessMap,
    roughness: set.roughnessMap ? 1 : set.rough,
    metalness: 0,
    vertexColors: true,
  });
}

/**
 * New materials for every slot, on `s`'s textures (the session's by default): two calls give different materials that
 * share the same textures. Glass is dark, and glows only when its emissiveIntensity is raised (Task 6's glassAware).
 */
export function baseMaterials(s: Surfaces = sessionSurfaces()): BaseMaterials {
  return {
    plaster: wear(s.set(SLOT_SETS.plaster)),
    wood: wear(s.set(SLOT_SETS.wood)),
    tile: wear(s.set(SLOT_SETS.tile)),
    thatch: wear(s.set(SLOT_SETS.thatch)),
    stone: wear(s.set(SLOT_SETS.stone)),
    glass: new THREE.MeshStandardMaterial({ color: 0x10161c, emissive: 0xffa040, emissiveIntensity: 0, roughness: 0.25, metalness: 0 }),
  };
}
