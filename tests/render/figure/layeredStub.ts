import * as THREE from 'three';
import type { LayeredMaps } from '../../../src/render/figure/bodyMaterial';

// A layered set for tests: the shape of the attire set (render/figure/bodyMaterial's LayeredMaps) with nothing painted,
// so a body material can be made and compiled without the paint.

/** One texel a layer, `rgba` (bytes) in every layer. */
function plain(rgba: readonly [number, number, number, number], layers: number, colorSpace: THREE.ColorSpace): THREE.DataArrayTexture {
  const data = new Uint8Array(4 * layers);
  for (let i = 0; i < layers; i++) data.set(rgba, 4 * i);
  const t = new THREE.DataArrayTexture(data, 1, 1, layers);
  t.colorSpace = colorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/** 1 x 1 x `layers` DataArrayTextures: grey, a flat normal, roughness 1; a tile of 0.25 m. */
export function layeredStub(layers = 5): LayeredMaps {
  return {
    map: { value: plain([128, 128, 128, 255], layers, THREE.SRGBColorSpace) },
    normalMap: { value: plain([128, 128, 255, 255], layers, THREE.NoColorSpace) },
    roughnessMap: { value: plain([255, 255, 255, 255], layers, THREE.NoColorSpace) },
    metres: 0.25,
  };
}
