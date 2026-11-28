import * as THREE from 'three';
import { BODY_IDS, type BodyId, type Palette } from '../../people/bodies';
import { KIT_URL } from '../../render/baked/kitUrl';
import { EYE_LINE, applyProportions, makePerson, proportionBones, type CharacterKit } from '../../render/characters';
import { dressPerson, setFaceHidden, type LayeredMaps } from '../../render/figure/bodyMaterial';
import { FaceLayer, faceAnchor, faceLook } from '../../render/figure/faceLayer';
import { loadKit } from '../../render/kitLoad';
import type { Exhibit } from '../exhibit';

// The face layer (render/figure/faceLayer): five people in a row, the middle one's face 1.2 m from the eye and each
// turned to it, in the mockup's crew's bodies, colours and five eye colours (mockup-people.html, CREW). The fourth has
// their eyes shut (blink 1); every face is faded fully in. The kit comes as the game's does, so the people appear a few
// frames in, and settled() holds the page's first shot until then; the face layer is there from the start (count 0), so
// the page's compile builds its program first. Each body stands in the idle clip's first frame with the proportions on
// (applyProportions: the kit's bodies are baked grown), in the body material on the painted layers' stand-ins, with its
// own face folded away (setFaceHidden), as the people view draws them under a face (ruling F12).

/** The mockup's crew: body, palette and eye colour, as its CREW has them. */
const CREW: readonly { body: BodyId; pal: Palette; eyes: number }[] = [
  { body: 'OldClassy_Male', pal: { skin: 0xe0b896, hair: 0x9a9a94, shirt: 0x6b7a4a, trousers: 0x3e3a34, accent: 0x5a3a22 }, eyes: 0x4a6878 },
  { body: 'Doctor_Female', pal: { skin: 0x8a5a3a, hair: 0x1c1410, shirt: 0xc8b898, trousers: 0x4a4e58, accent: 0x3a2a1e }, eyes: 0x2a1a10 },
  { body: 'Casual2_Female', pal: { skin: 0xa87650, hair: 0x8e4a22, shirt: 0x4e6070, trousers: 0x5a4a38, accent: 0x7a6a50 }, eyes: 0x5a6a3a },
  { body: 'Worker_Male', pal: { skin: 0xc89a72, hair: 0x3b2616, shirt: 0x9a5a3a, trousers: 0x36404a, accent: 0x8a6a3a }, eyes: 0x5a3a20 },
  { body: 'Chef_Male', pal: { skin: 0x6b4128, hair: 0x2a1a10, shirt: 0xd9d2c4, trousers: 0x2e2e30, accent: 0x7a3a34 }, eyes: 0x3a2414 },
];
/** Which of them has their eyes shut. */
const SHUT = 3;
/** Metres between them along the row. */
const SPACING = 0.5;
/**
 * The eye: at the faces' height (EYE_LINE.stand, feet to the middle of the face), 1.2 m from the middle one's face,
 * which stands 0.25 m in front of its feet (the kit's Casual2_Female, idle, proportions on: eyes at 1.491, 0.246).
 */
const EYE = [0, EYE_LINE.stand, 0.25 + 1.2] as const;

/**
 * Task 2's painted stand-ins (its layerStandIns), the attire set before the paint lands, as a set of one texel a layer:
 * each layer's flat albedo (sRGB) and mean roughness (in G), and a flat normal. In ROLE_INDEX order: skin, hair, weave,
 * twill, leather.
 */
const STAND_INS: readonly { flat: readonly [number, number, number]; rough: number }[] = [
  { flat: [241, 238, 236], rough: 0.5548 },
  { flat: [244, 244, 244], rough: 0.5012 },
  { flat: [223, 223, 223], rough: 0.8889 },
  { flat: [234, 234, 234], rough: 0.8887 },
  { flat: [240, 240, 240], rough: 0.6282 },
];

/** The stand-ins as a layered set (LayeredMaps' terms: repeating, mipmapped, the albedo sRGB, the others not). */
function standInAttire(): LayeredMaps {
  const layers = STAND_INS.length;
  const albedo = new Uint8Array(4 * layers), normal = new Uint8Array(4 * layers), rough = new Uint8Array(4 * layers);
  STAND_INS.forEach((l, i) => {
    albedo.set([...l.flat, 255], 4 * i);
    normal.set([128, 128, 255, 255], 4 * i);
    const g = Math.round(l.rough * 255);
    rough.set([g, g, g, 255], 4 * i);
  });
  const array = (data: Uint8Array, colorSpace: THREE.ColorSpace): THREE.DataArrayTexture => {
    const t = new THREE.DataArrayTexture(data, 1, 1, layers);
    t.colorSpace = colorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    return t;
  };
  return {
    map: { value: array(albedo, THREE.SRGBColorSpace) },
    normalMap: { value: array(normal, THREE.NoColorSpace) },
    roughnessMap: { value: array(rough, THREE.NoColorSpace) },
    metres: 0.25,
  };
}

/** Stands the crew in `root`, from the loaded kit, and puts each face in `layer`. */
function stand(kit: CharacterKit, root: THREE.Group, layer: FaceLayer): void {
  const maps = standInAttire();
  const placed = CREW.map((c, i) => {
    const t = kit.bodies.get(c.body)!;
    const person = makePerson(t, c.pal);
    const [mesh] = person.getObjectsByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh[];
    setFaceHidden(dressPerson(person, t, maps), true);
    person.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true; });
    const x = (i - (CREW.length - 1) / 2) * SPACING;
    person.position.set(x, 0, 0);
    person.rotation.y = Math.atan2(EYE[0] - x, EYE[2]); // the model faces +z (figureYaw(π) is 0)
    const mixer = new THREE.AnimationMixer(person);
    mixer.clipAction(kit.clips.get('idle')!).play();
    mixer.setTime(0);
    // After the mixer, as the people view does each frame (ruling F6): the head and fists scaled.
    const bones = proportionBones(person)!;
    applyProportions(bones);
    root.add(person);
    return { head: bones.head, anchor: faceAnchor(mesh, t)!, look: faceLook(c.pal, c.eyes), blink: i === SHUT ? 1 : 0 };
  });
  root.updateMatrixWorld(true);
  layer.begin();
  for (const p of placed) layer.put(p.head.matrixWorld, p.anchor, p.look, p.blink, 1);
  layer.end();
}

/** The last build's load: in and stood, or failed (and said so). */
let loading: Promise<unknown> = Promise.resolve();

const exhibit: Exhibit = {
  name: 'faces',
  eye: EYE,
  target: [0, EYE_LINE.stand, 0],
  build() {
    const root = new THREE.Group();
    const layer = new FaceLayer(CREW.length);
    root.add(layer.mesh);
    loading = loadKit(KIT_URL, BODY_IDS).then(
      (kit) => stand(kit, root, layer),
      (e: unknown) => console.error('[shiftwall] look: faces: the kit did not load', e),
    );
    return root;
  },
  settled: () => loading,
};
export default exhibit;
