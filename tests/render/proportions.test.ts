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
import { PLAYER_BODY } from '../../src/render/playerFigure';
import { HEAD_TOP } from '../../src/render/people';
import { FACE_UP } from '../../src/story/scene';
import { ChaseRig } from '../../src/game/chase';
import { VIEW_FOV } from '../../src/render/scene';
import { headOf, segmentToTriangles } from './playerHead';
import { synthBody } from './synthBody';

// The proportions (ruling F6): the narrower head, extended spine and both fists, set after the mixer, on the committed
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
    expect(b.head.scale.toArray(), id).toEqual([0.396, 0.48, 0.43]);
    for (const fist of b.fists) expect(fist.scale.toArray(), `${id} ${fist.name}`).toEqual([0.72, 0.72, 0.72]);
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

test('both boots clear the floor through the stride and the mattress as the sleeper turns', () => {
  const v = new THREE.Vector3();
  for (const [id, t] of kitBodies()) {
    const f = posed(t, 'idle'), part = f.mesh.geometry.getAttribute('part');
    const boots: number[] = [], bounds = [new THREE.Box3(), new THREE.Box3()];
    for (let i = 0; i < part.count; i++) {
      if (f.parts[part.getX(i)] !== 'Leather') continue;
      boots.push(i);
      f.mesh.getVertexPosition(i, v).applyMatrix4(f.mesh.matrixWorld);
      bounds[Number(v.x < 0)].expandByPoint(v);
    }
    for (const foot of bounds) {
      const length = foot.getSize(v).z;
      expect(length, id).toBeGreaterThan(.22);
      expect(length, id).toBeLessThan(.27);
      expect(Math.abs(foot.min.y), id).toBeLessThan(.002);
    }
    for (const motion of ['walk', 'jog', 'crouchWalk', 'sit', 'lie'] as const) {
      const clip = kit.clips.get(motion)!;
      const frames = Math.ceil(clip.duration * 48);
      let lowest = Infinity, highest = -Infinity;
      for (let sample = 0; sample <= frames; sample++) {
        pose(f, motion, sample * clip.duration / frames);
        let floor = Infinity;
        for (const i of boots) {
          f.mesh.getVertexPosition(i, v).applyMatrix4(f.mesh.matrixWorld);
          floor = Math.min(floor, v.y);
        }
        lowest = Math.min(lowest, floor);
        highest = Math.max(highest, floor);
      }
      expect(lowest, id + motion).toBeGreaterThan(-.002);
      if (motion === 'walk' || motion === 'crouchWalk') expect(highest, id + motion).toBeLessThan(.012);
      if (motion === 'jog') expect(highest, id).toBeGreaterThan(.08);
    }
  }
});

test('all sixteen fitted skulls are narrower than tall, and the spine does not drift on repeated updates', () => {
  for (const [id, t] of kitBodies()) {
    const f = posed(t, 'idle'), g = f.mesh.geometry;
    const skull = new THREE.Box3(), n = g.getAttribute('normal');
    const head = f.mesh.skeleton.bones.indexOf(f.bones.head);
    const joints = g.getAttribute('skinIndex'), weights = g.getAttribute('skinWeight');
    let i = 0, worst = 0;
    const v = new THREE.Vector3();
    for (const [point, name] of vertices(f)) {
      worst = Math.max(worst, Math.abs(v.fromBufferAttribute(n, i).length() - 1));
      if (name === 'Skin' && joints.getX(i) === head && weights.getX(i) > 0.99) skull.expandByPoint(point);
      i++;
    }
    expect(worst, id).toBeLessThan(0.001);
    const { x, y } = skull.getSize(v);
    expect(x, id).toBeGreaterThan(0.21);
    expect(x, id).toBeLessThan(0.26);
    expect(y / x, id).toBeGreaterThan(1.2);
    expect(y, id).toBeLessThan(0.33);
    const pivot = f.bones.head.getWorldPosition(v).clone();
    for (let frame = 0; frame < 120; frame++) applyProportions(f.bones);
    expect(f.bones.head.getWorldPosition(v).distanceTo(pivot), id).toBeLessThan(1e-6);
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
  // Above −0.5 (ruling F-6): close up, the player's level eye (CONFIG.PLAYER.eye) is 13 cm over the eye line.
  // As briefed, this projects EYE_LINE over the person's feet. The posed faces stand about 0.15 m nearer the camera, so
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

test('the people\'s head tops by pose (render/people HEAD_TOP, the chase camera\'s height bound) are the tallest body\'s, to a centimetre', () => {
  const lie = kit.clips.get('lie')!.duration + 1, sit = kit.clips.get('sit')!.duration + 1;
  for (const [key, motion, time] of [['stand', 'idle', 0], ['sit', 'sit', sit], ['lie', 'lie', lie]] as const) {
    const tallest = Math.max(...kitBodies().map(([, t]) => skinnedTop(pose(figure(t), motion, time))));
    expect(Math.abs(tallest - HEAD_TOP[key]), key).toBeLessThanOrEqual(0.01);
  }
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
  expect(b.head.scale.toArray()).toEqual([0.396, 0.48, 0.43]);
});

// ---- The talk's two-shot from the side (R16): it sees past your real head, and holds both heads in the frame.

/** A wall box standing on the flat point (x, z), 0.2 m across: to block a talk's side in ChaseRig.talk. */
const blockAt = (x: number, z: number) => ({ minX: x - 0.1, maxX: x + 0.1, minZ: z - 0.1, maxZ: z + 0.1, line: 'x' as const, moving: false });
/** The talk's camera as ChaseRig places it: you at the origin facing +z (yaw π), the partner `d` m ahead; its right side, or its left with the right walled. */
function talkCam(d: number, side: 'right' | 'left'): THREE.PerspectiveCamera {
  const rig = new ChaseRig(VIEW_FOV), you = { x: 0, z: 0, yaw: Math.PI, pitch: 0 };
  expect(rig.talk(you, CONFIG.PLAYER.eye, 0, d, [])).toBe(true);
  if (side === 'left') expect(rig.talk(you, CONFIG.PLAYER.eye, 0, d, [blockAt(rig.cam.x, rig.cam.z)])).toBe(true);
  const c = rig.cam, camera = new THREE.PerspectiveCamera(c.fov, 16 / 9, 0.1, 100);
  camera.position.set(c.x, c.y, c.z);
  camera.lookAt(c.lookX, c.lookY, c.lookZ);
  camera.updateMatrixWorld();
  return camera;
}
/** Talk distances from the nearest (0.8 m: people.ts meetEyes, and this file's talk-view test) to a press's reach, every 0.1 m. */
const TALK_DS = Array.from({ length: Math.round((CONFIG.PEOPLE.talkReach - 0.8) / 0.1) + 1 }, (_, i) => Math.round((0.8 + i * 0.1) * 10) / 10);

test('the talk is a two-shot from the side: 2.0 m from the midpoint, talk.angle off your line on your right, at the eye, on the midpoint 1.2 m up (R16)', () => {
  const { dist, angle, lookUp } = CONFIG.CHASE.talk;
  expect([dist, lookUp]).toEqual([2.0, 1.2]);
  const a = (angle * Math.PI) / 180;
  for (const d of [0.8, 2.0]) {
    const rig = new ChaseRig(VIEW_FOV);
    expect(rig.talk({ x: 0, z: 0, yaw: Math.PI, pitch: 0 }, CONFIG.PLAYER.eye, 0, d, [])).toBe(true);
    // Facing +z, your right is −x: M − d·cos·dist + right·sin·dist.
    expect(rig.cam).toEqual({
      x: expect.closeTo(-Math.sin(a) * dist, 9), y: CONFIG.PLAYER.eye, z: expect.closeTo(d / 2 - Math.cos(a) * dist, 9),
      lookX: 0, lookY: lookUp, lookZ: d / 2, fov: VIEW_FOV,
    });
  }
});

test('talking in third person, the sight line to the partner\'s eyes clears your real head by 0.25 m, either side, both bodies, from the nearest talk to the farthest, at the smallest 5° angle that does (R16)', () => {
  // Your head: the kit's, hair and all, with the proportions on (playerHead). The partner's eyes: FACE_UP.stand up, 0.15 m
  // in front of their feet toward you (game/people FACE_AHEAD). The distance: segment to triangles.
  const CLEAR = 0.25, eyesAt = (d: number) => new THREE.Vector3(0, FACE_UP.stand, d - 0.15);
  const heads = Object.values(PLAYER_BODY).map((id) => [id, headOf(kit, id)] as const);
  for (const [id, h] of heads) {
    expect(h.tris.length, id).toBeGreaterThan(1000); // the head's mesh, not a stand-in
    expect(h.box.max.z - h.box.min.z, `${id}: hair and all, front to back`).toBeGreaterThan(0.30);
  }
  const clearance = (camera: THREE.Vector3, d: number): number => Math.min(...heads.map(([, h]) => segmentToTriangles(camera, eyesAt(d), h.tris)));
  for (const d of TALK_DS) {
    for (const side of ['right', 'left'] as const) expect(clearance(talkCam(d, side).position, d), `${d} m, ${side}`).toBeGreaterThanOrEqual(CLEAR);
  }
  // The smallest such: 5° less does not clear somewhere (the nearest talk, on the woman's long-haired side).
  const { dist, angle } = CONFIG.CHASE.talk;
  expect(angle % 5).toBe(0);
  const less = ((angle - 5) * Math.PI) / 180;
  const worst = Math.min(...TALK_DS.flatMap((d) => [1, -1].map((s) => clearance(new THREE.Vector3(-s * Math.sin(less) * dist, CONFIG.PLAYER.eye, d / 2 - Math.cos(less) * dist), d))));
  expect(worst).toBeLessThan(CLEAR);
});

test('the two-shot holds both heads in the middle 80% of a 16:9 frame\'s width and its upper 60%, either side, at every talk distance, with any body as the partner (R16)', () => {
  // The heads from the chin up (playerHead's `framed`): yours where you stand, the partner's turned to face you d m ahead.
  // The talk panel covers the lower middle of the screen, so nothing of either face may fall in the lower 40%.
  const yours = Object.values(PLAYER_BODY).map((id) => headOf(kit, id).framed);
  const theirs = [...kit.bodies.keys()].map((id) => headOf(kit, id).framed);
  const v = new THREE.Vector3();
  for (const d of TALK_DS) {
    for (const side of ['right', 'left'] as const) {
      const camera = talkCam(d, side);
      for (const [who, sets, at] of [['you', yours, (p: THREE.Vector3) => v.copy(p)], ['the partner', theirs, (p: THREE.Vector3) => v.set(-p.x, p.y, d - p.z)]] as const) {
        let x = 0, low = Infinity, high = -Infinity;
        for (const set of sets) for (const p of set) {
          at(p).project(camera);
          x = Math.max(x, Math.abs(v.x));
          low = Math.min(low, v.y);
          high = Math.max(high, v.y);
        }
        const where = `${who} at ${d} m, ${side}: |x| ${x.toFixed(2)}, y ${low.toFixed(2)}..${high.toFixed(2)}`;
        expect(x, where).toBeLessThanOrEqual(0.8);
        expect(low, where).toBeGreaterThanOrEqual(-0.2);
        expect(high, where).toBeLessThanOrEqual(1);
      }
    }
  }
});
