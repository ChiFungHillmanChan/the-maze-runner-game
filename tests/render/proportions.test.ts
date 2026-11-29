import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { KIT_PATH } from '../../scripts/bakeKit';
import { CONFIG } from '../../src/config';
import { BODY_IDS, type BodyId } from '../../src/people/bodies';
import {
  EYE_LINE, HOLD_LAST, applyProportions, makePerson, prepareBody, proportionBones,
  type BodyTemplate, type CharacterKit, type Motion, type ProportionBones,
} from '../../src/render/characters';
import { decodeKit } from '../../src/render/kitFile';
import { VIEW_FOV } from '../../src/render/scene';
import { synthBody } from './synthBody';

// The proportions (ruling F6): the Head bone at 0.68 and both Fist bones at 0.8, set after the mixer, on the committed
// kit's grown bodies. What they move is measured here and pinned: how tall a person stands, the eye line standing and
// sitting (EYE_LINE), where the eyes fall in the talk view, and the culling sphere.

const PALETTE = { skin: 0, hair: 0, shirt: 0, trousers: 0, accent: 0 };

let kit: CharacterKit;
beforeAll(() => {
  const b = readFileSync(KIT_PATH);
  kit = decodeKit(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, BODY_IDS);
}, 60_000);

const kitBodies = (): [BodyId, BodyTemplate][] => [...kit.bodies];

/** One person of a body, at the origin facing +z, with its mixer and the bones the proportions scale. */
interface Figure {
  person: THREE.Object3D;
  mesh: THREE.SkinnedMesh;
  parts: readonly string[];
  mixer: THREE.AnimationMixer;
  bones: ProportionBones;
}

function figure(t: BodyTemplate): Figure {
  const person = makePerson(t, PALETTE);
  let mesh!: THREE.SkinnedMesh;
  person.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh; });
  const bones = proportionBones(person);
  expect(bones).not.toBeNull();
  return { person, mesh, parts: t.parts, mixer: new THREE.AnimationMixer(person), bones: bones! };
}

/**
 * The figure playing `motion` from its start (held on its last frame, as HOLD_LAST motions are), the mixer stepped to
 * `time`, then the proportions set and the skeleton posed, as each frame does it.
 */
function pose(f: Figure, motion: Motion, time: number): Figure {
  f.mixer.stopAllAction();
  const action = f.mixer.clipAction(kit.clips.get(motion)!);
  if (HOLD_LAST.has(motion)) {
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
  }
  action.reset().play();
  f.mixer.setTime(time);
  applyProportions(f.bones);
  f.person.updateMatrixWorld(true);
  f.mesh.skeleton.update();
  return f;
}

/** Standing idle (the clip's first frame), or held on SitDown's last. */
const posed = (t: BodyTemplate, motion: 'idle' | 'sit'): Figure =>
  pose(figure(t), motion, motion === 'sit' ? kit.clips.get('sit')!.duration + 1 : 0);

/** Each skinned vertex of the figure as posed, in world space, with the name of its part. */
function* vertices(f: Figure): Generator<[THREE.Vector3, string]> {
  const v = new THREE.Vector3();
  const part = f.mesh.geometry.getAttribute('part');
  for (let i = 0; i < part.count; i++) yield [f.mesh.getVertexPosition(i, v).applyMatrix4(f.mesh.matrixWorld), f.parts[part.getX(i)]];
}

/** The top of the figure as posed: metres above its feet. */
function skinnedTop(f: Figure): number {
  let top = -Infinity;
  for (const [v] of vertices(f)) top = Math.max(top, v.y);
  return top;
}

/** The middle of the Face part's posed box. */
function faceCentre(f: Figure): THREE.Vector3 {
  const box = new THREE.Box3();
  for (const [v, part] of vertices(f)) if (part === 'Face') box.expandByPoint(v);
  expect(box.isEmpty()).toBe(false);
  return box.getCenter(new THREE.Vector3());
}

const IDLE_SAMPLES = 6;

test('every body has a Head and two fists, and the scales hold through a mixer step', () => {
  const expectScales = (b: ProportionBones, id: string) => {
    expect(b.head.scale.toArray(), id).toEqual([0.68, 0.68, 0.68]);
    for (const fist of b.fists) expect(fist.scale.toArray(), `${id} ${fist.name}`).toEqual([0.8, 0.8, 0.8]);
  };
  /** Head and fists at full size (the kit holds 1 as float32). */
  const fullSize = (b: ProportionBones, id: string) => {
    for (const bone of [b.head, ...b.fists]) for (const s of bone.scale.toArray()) expect(s, `${id} ${bone.name}`).toBeCloseTo(1, 6);
  };
  for (const [id, t] of kitBodies()) {
    const f = figure(t);
    expect(f.bones.head.name, id).toBe('Head');
    expect(f.bones.fists, id).toHaveLength(2);
    expect(new Set(f.bones.fists).size, id).toBe(2);
    // The kit's bones are unscaled: the proportions are the bones' to take each frame, not the kit's.
    fullSize(f.bones, id);
    f.mixer.clipAction(kit.clips.get('idle')!).play();
    for (let step = 0; step < 2; step++) {
      f.mixer.update(0.5);
      // The step puts them back to full size, even after the last apply (every clip has a scale track on them):
      // hence after the mixer.
      fullSize(f.bones, id);
      applyProportions(f.bones);
      expectScales(f.bones, id);
    }
    applyProportions(f.bones); // absolute: twice is once
    expectScales(f.bones, id);
  }
});

test('standing idle, everyone is 1.70 to 1.80 m tall', () => {
  const idle = kit.clips.get('idle')!;
  for (const [id, t] of kitBodies()) {
    const f = figure(t);
    for (let k = 0; k < IDLE_SAMPLES; k++) {
      const top = skinnedTop(pose(f, 'idle', (idle.duration * k) / IDLE_SAMPLES));
      expect(top, `${id} at ${k}/${IDLE_SAMPLES}`).toBeGreaterThan(1.7);
      expect(top, `${id} at ${k}/${IDLE_SAMPLES}`).toBeLessThan(1.8);
    }
  }
});

test('the eye line, standing and sitting, is within 8 cm of every body\'s', () => {
  // 8 cm (ruling F-5): Worker_Female's cap makes her the smallest body (prepareBody fits the whole bind box, cap and
  // all), her eye line about 8 cm under the mean.
  let stand = 0, sit = 0;
  for (const [id, t] of kitBodies()) {
    const s = faceCentre(posed(t, 'idle')).y, d = faceCentre(posed(t, 'sit')).y;
    expect(Math.abs(s - EYE_LINE.stand), `${id} standing`).toBeLessThan(0.08);
    expect(Math.abs(d - EYE_LINE.sit), `${id} sitting`).toBeLessThan(0.08);
    stand += s / kit.bodies.size;
    sit += d / kit.bodies.size;
  }
  // The mean of the bodies, to the centimetre.
  expect(Math.abs(EYE_LINE.stand - stand)).toBeLessThan(0.01);
  expect(Math.abs(EYE_LINE.sit - sit)).toBeLessThan(0.01);
  expect(Math.round(EYE_LINE.stand * 100) / 100).toBe(EYE_LINE.stand);
  expect(Math.round(EYE_LINE.sit * 100) / 100).toBe(EYE_LINE.sit);
});

/** Where a point `y` m up, over a person's feet at the origin, falls on the player's screen from `d` m away: NDC y. */
function ndcY(y: number, d: number): number {
  // At the standing eye, level, looking down −z at the person facing it (a figure faces +z), at VIEW_FOV on 16:9.
  const camera = new THREE.PerspectiveCamera(VIEW_FOV, 16 / 9, 0.1, 100);
  camera.position.set(0, CONFIG.PLAYER.eye, d);
  camera.updateMatrixWorld();
  return new THREE.Vector3(0, y, 0).project(camera).y;
}

test('talking, the eyes are just below the middle of the frame, at every distance the player can talk from', () => {
  // Above −0.5 (ruling F-6): close up, the player's level eye (CONFIG.PLAYER.eye) is 21 cm over the eye line.
  // As briefed, this projects EYE_LINE over the person's feet. The posed faces stand about 0.2 m nearer the camera, so
  // they fall lower on the screen close up; the close-talk framing of the real faces is judged in pictures (Task 11).
  for (const d of [0.8, 1.2, CONFIG.PEOPLE.talkReach]) {
    expect(ndcY(EYE_LINE.stand, d), `${d} m`).toBeGreaterThan(-0.5);
    expect(ndcY(EYE_LINE.stand, d), `${d} m`).toBeLessThan(0.05);
  }
});

test('the culling sphere holds every pose of every clip with the proportions on', () => {
  // As tests/render/characterFiles' sphere test, on the kit's bodies, with the head and fists scaled each step.
  const centre = new THREE.Vector3();
  let worst = 0;
  for (const [, t] of kitBodies()) {
    const f = figure(t);
    for (const [motion, clip] of kit.clips) {
      for (let k = 0; k <= 6; k++) {
        pose(f, motion, (clip.duration * k) / 6);
        const sphere = f.mesh.boundingSphere!.clone().applyMatrix4(f.mesh.matrixWorld);
        centre.copy(sphere.center);
        for (const [v] of vertices(f)) worst = Math.max(worst, v.distanceTo(centre) / sphere.radius);
      }
    }
  }
  expect(worst).toBeLessThan(1);
  expect(worst).toBeGreaterThan(0.8); // and it is not needlessly loose
});

test('a body with no Head bone has none to scale', () => {
  // The synthetic body's bones are Hips and LowerLegL.
  const person = makePerson(prepareBody(synthBody(['Skin', 'Shirt'])), PALETTE);
  expect(proportionBones(person)).toBeNull();
  // With a Head but no fists, the head alone.
  person.getObjectByName('Hips')!.name = 'Head';
  const b = proportionBones(person)!;
  expect(b.head.name).toBe('Head');
  expect(b.fists).toEqual([]);
  applyProportions(b);
  expect(b.head.scale.toArray()).toEqual([0.68, 0.68, 0.68]);
});
