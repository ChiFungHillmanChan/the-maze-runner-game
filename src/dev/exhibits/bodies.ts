import * as THREE from 'three';
import { BODY_IDS } from '../../people/bodies';
import { CAST, paletteFor } from '../../people/cast';
import { KIT_URL } from '../../render/baked/kitUrl';
import { applyProportions, figureYaw, makePerson, proportionBones } from '../../render/characters';
import { dressPerson, setFaceHidden, type LayeredMaps } from '../../render/figure/bodyMaterial';
import { loadKit } from '../../render/kitLoad';
import type { Exhibit } from '../exhibit';

// The people's body material (render/figure/bodyMaterial): the sixteen bodies in a row, facing the eye, each in the
// colours of the first of the cast who wears it, held in the idle clip with the game's proportions. Every other one, from the second, has the
// model's own face folded away (setFaceHidden), as when the face layer is in. The attire set is a debug checker here,
// not the paint: a checker of its own size on each layer (skin 2 squares a tile, hair 8, weave 4, twill 6, leather 2),
// the light squares raised and smoother, so the cloth's coordinates, its seam at the back, the normal map's frame and
// which layer each part reads can be seen. The kit is fetched as the game fetches it; the figures join the row when it
// is in, and settled() holds the page's first shot until then. The page draws them with the shader-error check on, so a
// GLSL error shows in the console.

/** The checker's texels a side, its layers (the attire set's five), and each layer's squares a tile. */
const SIZE = 64;
const CHECKS = [2, 8, 4, 6, 2] as const;
/** A tile's metres, as the attire set's. */
const TILE = 0.25;
/** The slope of the checker's bumps at their steepest. */
const SLOPE = 0.5;
const SPACING = 0.85;

/** The debug checker as a layered set: albedo grey (light 240, dark 170), a bump a square, roughness 0.6 light, 1 dark. */
function checkerAttire(): LayeredMaps {
  const layers = CHECKS.length, n = 4 * SIZE * SIZE * layers;
  const albedo = new Uint8Array(n), normal = new Uint8Array(n), rough = new Uint8Array(n);
  CHECKS.forEach((c, l) => {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const u = (x + 0.5) / SIZE, v = (y + 0.5) / SIZE, i = 4 * ((l * SIZE + y) * SIZE + x);
        const light = (Math.floor(u * c) + Math.floor(v * c)) % 2 === 0;
        // h = sin(c·π·u) · sin(c·π·v), up on the light squares; the normal is (-dh/du, -dh/dv, 1), scaled to SLOPE.
        const su = Math.sin(c * Math.PI * u), sv = Math.sin(c * Math.PI * v);
        const nx = -SLOPE * Math.cos(c * Math.PI * u) * sv, ny = -SLOPE * su * Math.cos(c * Math.PI * v), len = Math.hypot(nx, ny, 1);
        albedo.set(light ? [240, 240, 240, 255] : [170, 170, 170, 255], i);
        normal.set([(nx / len) * 127.5 + 127.5, (ny / len) * 127.5 + 127.5, (1 / len) * 127.5 + 127.5, 255], i);
        rough.set(light ? [153, 153, 153, 255] : [255, 255, 255, 255], i);
      }
    }
  });
  const array = (data: Uint8Array, colorSpace: THREE.ColorSpace): THREE.DataArrayTexture => {
    const t = new THREE.DataArrayTexture(data, SIZE, SIZE, layers);
    t.colorSpace = colorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };
  return {
    map: { value: array(albedo, THREE.SRGBColorSpace) },
    normalMap: { value: array(normal, THREE.NoColorSpace) },
    roughnessMap: { value: array(rough, THREE.NoColorSpace) },
    metres: TILE,
  };
}

/** The last build's load: in, or failed (and said so). */
let loading: Promise<unknown> = Promise.resolve();

const exhibit: Exhibit = {
  name: 'bodies',
  eye: [0, 1.45, 6.6],
  target: [0, 0.95, 0],
  build() {
    const root = new THREE.Group();
    const maps = checkerAttire();
    loading = loadKit(KIT_URL, BODY_IDS).then((kit) => {
      const idle = kit.clips.get('idle');
      BODY_IDS.forEach((id, i) => {
        const t = kit.bodies.get(id)!;
        const wearer = CAST.find((d) => d.body === id) ?? CAST[i % CAST.length];
        const person = makePerson(t, paletteFor(wearer.id));
        setFaceHidden(dressPerson(person, t, maps), i % 2 === 1);
        person.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true; });
        person.position.set((i - (BODY_IDS.length - 1) / 2) * SPACING, 0, 0);
        person.rotation.y = figureYaw(Math.PI);
        if (idle) {
          // Held, out of step: the page draws them but never moves the clip on.
          const mixer = new THREE.AnimationMixer(person);
          mixer.clipAction(idle).play();
          mixer.setTime(0.4 + i * 0.137);
        }
        const bones = proportionBones(person);
        if (bones) applyProportions(bones);
        root.add(person);
      });
    }).catch((e: unknown) => console.error('[shiftwall] look: the bodies could not be loaded', e));
    return root;
  },
  settled: () => loading,
};
export default exhibit;
