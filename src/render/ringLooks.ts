import * as THREE from 'three';
import { ringDist } from '../core/sectors';
import { WHITE_RING } from '../story/tops';

// The maze's rings as they look (beta spec §3, §17.9): the inner maze is finished stone (ring 0-36); past it the
// textures are missing (36-54: flat colours, with a seeded share of walls showing the missing-texture checker, pink
// and black); past that the white model (54 and out, the outer wall too: untextured white with its polygon edges
// drawn). A stretch climbed there is textured that night (P2): render/worldLooks lays the stone over it. Materials are
// the session's, made once, shared by every run: plain three materials, no maps of the run's.

export type RingLook = 'stone' | 'missing' | 'checker' | 'white';

/** The ring the textures go missing at. */
export const MISSING_RING = 36;
/** The share of the missing ring's walls that show the checker. */
export const CHECKER_SHARE = 0.12;
/** The dev's pink (§17): the checker's, the doors', the pink stretch's. */
export const DEV_PINK = 0xff5cb4;
/** The checker's squares, metres (the walls' UVs run in metres). */
const CHECK_M = 0.5;
/**
 * The white model's tint over its face (beta 15c): a hair warm, so the day's blue sky light in its shade leaves a
 * clay-white, not the grey-blue it read as.
 */
export const WHITE_WARM = 0xfff1e2;
/** The white model's polygon grid, metres a square. */
const POLY_M = 2;

/** A wall's look, by the farther of its cells (b -1: the outer wall) and, for the checker, a hash of the seed and `key`. */
export function ringLookOf(a: number, b: number, seed: number, key: number): RingLook {
  const ring = Math.max(ringDist(a), b >= 0 ? ringDist(b) : ringDist(a));
  if (b < 0 || ring >= WHITE_RING) return 'white';
  if (ring < MISSING_RING) return 'stone';
  return hash01(seed, key) < CHECKER_SHARE ? 'checker' : 'missing';
}

/** A number in [0, 1) from two integers (an integer mix): the same every run. */
export function hash01(seed: number, key: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(key + 0x632be5ab, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function dataTexture(size: number, paint: (x: number, y: number) => [number, number, number]): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b] = paint(x, y), i = (y * size + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** The missing-texture checker: 2 × 2 texels, pink and black, CHECK_M a square. */
export function checkerTexture(): THREE.DataTexture {
  const pink: [number, number, number] = [0xff, 0x5c, 0xb4];
  const t = dataTexture(2, (x, y) => ((x + y) % 2 === 0 ? pink : [8, 8, 10]));
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.repeat.set(1 / (2 * CHECK_M), 1 / (2 * CHECK_M));
  return t;
}

/** The white model's face: white, with the edges of its polygons (a square and its diagonal) in a soft grey. */
export function polygonTexture(): THREE.DataTexture {
  const S = 32;
  const t = dataTexture(S, (x, y) => (x === 0 || y === 0 || x === y ? [196, 199, 204] : [244, 244, 242]));
  t.repeat.set(1 / POLY_M, 1 / POLY_M);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  return t;
}

export interface RingMaterials {
  /** Flat colour, no relief: the instance tint is the zone's. */
  missing: THREE.MeshStandardMaterial;
  checker: THREE.MeshBasicMaterial;
  white: THREE.MeshStandardMaterial;
}

let shared: RingMaterials | null = null;

/** The session's ring materials, made on first use. */
export function ringMaterials(): RingMaterials {
  shared ??= {
    missing: Object.assign(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 }), { name: 'ringMissing' }),
    checker: Object.assign(new THREE.MeshBasicMaterial({ map: checkerTexture() }), { name: 'ringChecker' }),
    white: Object.assign(new THREE.MeshStandardMaterial({ color: WHITE_WARM, roughness: 0.9, metalness: 0, map: polygonTexture() }), { name: 'ringWhite' }),
  };
  return shared;
}
