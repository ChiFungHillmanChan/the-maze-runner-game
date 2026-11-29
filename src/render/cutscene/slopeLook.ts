import * as THREE from 'three';
import { flatGain, projectUv } from '../gfx/projectUv';
import { sessionSurfaces, type Surfaces } from '../gfx/surfaces';

// The ending's grass slope in look C (task C6): short grass, the `meadow` set, projected from above (the slope's
// geometry carries no texture coordinates, and its normal points up: the box projection's top face, u along the wall,
// v back toward the door, in metres). The slope's own vertex colours, its green scatter and its far haze, stay under
// the meadow and carry the palette, with the meadow's own mean divided out (flatGain, near neutral: the meadow's mean is
// a near white leaning green) so the palette the slope was authored in is kept. The mockup's ground (`turf`) was its
// soil under grass blades the slope does not have (PC8): with its dark mean divided out it read as mud and white flecks.
// The beyond's file (beyond.ts) belongs to the story session; it asks for this material in one line.

/** The painted set the slope wears. */
export const SLOPE_SET = 'meadow';

/** The slope's material: meadow, projected, lit, on its front face (the slope's triangles face up). The caller owns it. */
export function slopeMaterial(s: Surfaces = sessionSurfaces()): THREE.MeshStandardMaterial {
  const set = s.set(SLOPE_SET);
  const mat = projectUv(new THREE.MeshStandardMaterial({
    map: set.map, normalMap: set.normalMap, roughness: set.rough, metalness: 0, vertexColors: true, side: THREE.FrontSide,
  }));
  mat.color.copy(flatGain(SLOPE_SET));
  return mat;
}
