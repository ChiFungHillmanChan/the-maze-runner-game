import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect, test } from 'vitest';
import { motionClips, prepareBody } from '../../src/render/characters';
import { codeClip } from '../../src/render/clips';

const q = (x: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), x).toArray();

/** A two-bone Walk, Hips and LowerLegL as GLTFLoader names them: the hips bob between 1 and 1.06, the knee swings. */
function synthWalk(): THREE.AnimationClip {
  const times = [0, 0.25, 0.5, 0.75, 1];
  const hips = new THREE.VectorKeyframeTrack('Hips.position', times, [0, 1, 0, 0, 1.06, 0.01, 0, 1, 0, 0, 1.06, -0.01, 0, 1, 0]);
  const tilt = new THREE.QuaternionKeyframeTrack('Hips.quaternion', times, [...q(0), ...q(0.05), ...q(0), ...q(-0.05), ...q(0)]);
  const knee = new THREE.QuaternionKeyframeTrack('LowerLegL.quaternion', times, [...q(0.1), ...q(0.4), ...q(0.1), ...q(0.2), ...q(0.1)]);
  return new THREE.AnimationClip('Walk', 1, [hips, tilt, knee]);
}

function synthIdle(): THREE.AnimationClip {
  return new THREE.AnimationClip('Idle', 2, [new THREE.VectorKeyframeTrack('Hips.position', [0, 2], [0, 1, 0, 0, 1, 0])]);
}

test('crouchWalk loops and crouches', () => {
  const walk = synthWalk();
  const crouch = codeClip('crouchWalk', { walk, idle: synthIdle() });
  expect(crouch).not.toBeNull();
  expect(crouch!.duration).toBe(walk.duration);
  expect(crouch!.tracks.length).toBeGreaterThanOrEqual(walk.tracks.length);
  for (const t of crouch!.tracks) {
    const n = t.getValueSize();
    const first = Array.from(t.values.slice(0, n));
    const last = Array.from(t.values.slice(t.values.length - n));
    for (let i = 0; i < n; i++) expect(last[i], t.name).toBeCloseTo(first[i], 9);
  }
  const hips = crouch!.tracks.find((t) => t.name === 'Hips.position')!;
  const walkHips = (walk.tracks.find((t) => t.name === 'Hips.position') as unknown as { createInterpolant(): THREE.Interpolant })
    .createInterpolant();
  for (let k = 0; k < hips.times.length; k++) {
    const walkY = walkHips.evaluate(hips.times[k])[1];
    expect(hips.values[3 * k + 1]).toBeLessThanOrEqual(0.7 * walkY + 1e-9);
  }
  // Walk itself is left as it was.
  expect(walk.tracks.find((t) => t.name === 'Hips.position')!.values[1]).toBe(1);
  // Task 10b builds chop and dig.
  expect(codeClip('dig', { walk, idle: synthIdle() })).toBeNull();
  expect(codeClip('chop', { walk, idle: synthIdle() })).toBeNull();
});

/** An Idle on the pack's upper body, as GLTFLoader names it: the hips breathe, the head and the arms hang still. */
function synthIdleRig(): THREE.AnimationClip {
  const times = [0, 1, 2];
  const still = (bone: string) => new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, [...q(0.1), ...q(0.1), ...q(0.1)]);
  const hips = new THREE.VectorKeyframeTrack('Hips.position', times, [0, 1, 0, 0, 1.02, 0, 0, 1, 0]);
  const head = new THREE.QuaternionKeyframeTrack('Head.quaternion', times, [...q(0), ...q(0.03), ...q(0)]);
  const scale = new THREE.VectorKeyframeTrack('Head.scale', times, [1, 1, 1, 1, 1, 1, 1, 1, 1]);
  return new THREE.AnimationClip('Idle', 2, [hips, head, scale, ...['UpperArmL', 'UpperArmR', 'LowerArmL', 'LowerArmR'].map(still)]);
}

test('talk loops on the idle pose', () => {
  const idle = synthIdleRig();
  const talk = codeClip('talk', { walk: synthWalk(), idle })!;
  expect(talk).not.toBeNull();
  expect(talk.name).toBe('talk');
  expect(talk.duration).toBe(3);
  // Every Idle track, and nothing else.
  expect(talk.tracks.map((t) => t.name).sort()).toEqual(idle.tracks.map((t) => t.name).sort());
  // It loops: every track ends where it starts.
  for (const t of talk.tracks) {
    const n = t.getValueSize();
    const first = Array.from(t.values.slice(0, n)), last = Array.from(t.values.slice(t.values.length - n));
    for (let i = 0; i < n; i++) expect(last[i], t.name).toBeCloseTo(first[i], 6);
    expect(t.times[0]).toBe(0);
    expect(t.times[t.times.length - 1]).toBeCloseTo(3, 9);
  }
  const at = (clip: THREE.AnimationClip, name: string, time: number): number[] => {
    const track = clip.tracks.find((t) => t.name === name) as unknown as { createInterpolant(): THREE.Interpolant };
    return Array.from(track.createInterpolant().evaluate(time));
  };
  // On the idle pose: the hips and the scale follow Idle, stretched to its 3 s.
  for (const time of [0, 0.4, 1.5, 2.2, 3]) {
    const u = (time / 3) * idle.duration;
    at(talk, 'Hips.position', time).forEach((v, i) => expect(v).toBeCloseTo(at(idle, 'Hips.position', u)[i], 6));
    at(talk, 'Head.scale', time).forEach((v) => expect(v).toBeCloseTo(1, 9));
  }
  // Over it, the head nods and the forearms gesture: each turns off Idle's pose by a few degrees at least.
  const turned = (name: string): number => {
    let most = 0;
    for (let k = 0; k <= 30; k++) {
      const time = (k / 30) * 3;
      const a = new THREE.Quaternion().fromArray(at(talk, name, time));
      const b = new THREE.Quaternion().fromArray(at(idle, name, (time / 3) * idle.duration));
      most = Math.max(most, a.angleTo(b));
    }
    return THREE.MathUtils.radToDeg(most);
  };
  expect(turned('Head.quaternion')).toBeGreaterThan(4);
  expect(turned('Head.quaternion')).toBeLessThan(20);
  expect(turned('LowerArmR.quaternion')).toBeGreaterThan(20);
  expect(turned('LowerArmL.quaternion')).toBeGreaterThan(5);
  // Idle itself is left as it was.
  expect(Array.from(idle.tracks[0].values)).toEqual(Array.from(Float32Array.from([0, 1, 0, 0, 1.02, 0, 0, 1, 0])));
  // A rig without those bones still talks: Idle, stretched.
  const bare = codeClip('talk', { walk: synthWalk(), idle: synthIdle() })!;
  expect(bare.duration).toBe(3);
  expect(bare.tracks.map((t) => t.name)).toEqual(['Hips.position']);
});

function parseGlb(file: string): Promise<GLTF> {
  const buf = readFileSync(`public/characters/${file}`);
  return new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
}

test('on the pack\'s rig, crouchWalk keeps each shin on its foot, bends the knees forward and more, and sits low', async () => {
  const [body, anims] = await Promise.all([parseGlb('Casual_Male.glb'), parseGlb('anims.glb')]);
  const clips = motionClips(anims.animations);
  const walk = clips.get('walk')!, crouch = clips.get('crouchWalk')!;
  expect(crouch).toBeDefined();
  const t = prepareBody(body.scene);
  const bone = (name: string) => t.root.getObjectByName(name)!;
  const mixer = new THREE.AnimationMixer(t.root);
  const pose = (clip: THREE.AnimationClip, time: number) => {
    mixer.stopAllAction();
    mixer.clipAction(clip).play();
    mixer.setTime(time);
    t.root.updateMatrixWorld(true);
  };
  const world = (name: string) => bone(name).getWorldPosition(new THREE.Vector3());
  const kneeAngle = (side: string) => {
    const hip = world(`UpperLeg${side}`), knee = world(`LowerLeg${side}`), foot = world(`Foot${side}`);
    return { bend: Math.PI - hip.clone().sub(knee).angleTo(foot.clone().sub(knee)), hip, knee, foot };
  };
  for (let k = 0; k < 10; k++) {
    const time = (k / 10) * walk.duration;
    pose(walk, time);
    const walkPelvis = world('Body').y;
    const walkKnees = { L: kneeAngle('L').bend, R: kneeAngle('R').bend };
    // The ankle as Walk's shin holds it: the foot bone, in the shin's own space.
    const ankle = { L: bone('LowerLegL').worldToLocal(world('FootL')), R: bone('LowerLegR').worldToLocal(world('FootR')) };
    pose(crouch, time);
    expect(world('Body').y).toBeLessThanOrEqual(0.7 * walkPelvis);
    for (const side of ['L', 'R'] as const) {
      const shinEnd = bone(`LowerLeg${side}`).localToWorld(ankle[side].clone());
      expect(shinEnd.distanceTo(world(`Foot${side}`)), `${side} at ${time}`).toBeLessThan(0.002); // metres
      const { bend, hip, knee, foot } = kneeAngle(side);
      expect(bend).toBeGreaterThan(walkKnees[side]);
      const mid = hip.clone().add(foot).multiplyScalar(0.5);
      expect(knee.z - mid.z).toBeGreaterThan(0); // the model faces +z: the knee bends forward
    }
  }
});

test('on the pack\'s rig, talk nods the head forward and brings a hand up in front, on its own side', async () => {
  const [body, anims] = await Promise.all([parseGlb('Casual_Male.glb'), parseGlb('anims.glb')]);
  const clips = motionClips(anims.animations);
  const idle = clips.get('idle')!, talk = clips.get('talk')!;
  expect(talk).toBeDefined();
  const t = prepareBody(body.scene);
  const mixer = new THREE.AnimationMixer(t.root);
  const world = (name: string) => t.root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
  const pose = (clip: THREE.AnimationClip, time: number) => {
    mixer.stopAllAction();
    mixer.clipAction(clip).play();
    mixer.setTime(time);
    t.root.updateMatrixWorld(true);
  };
  // The head's top, a little above the Head bone in its own space.
  const head = t.root.getObjectByName('Head')!;
  const top = new THREE.Object3D();
  top.name = 'headTop';
  top.position.set(0, 0.2 / head.getWorldScale(new THREE.Vector3()).y, 0);
  head.add(top);
  let nod = 0, reach = 0;
  for (let k = 0; k < 30; k++) {
    const time = (k / 30) * talk.duration;
    pose(idle, (time / talk.duration) * idle.duration);
    const restTop = world('headTop'), restFist = world('FistR');
    pose(talk, time);
    nod = Math.max(nod, world('headTop').z - restTop.z);
    reach = Math.max(reach, world('FistR').z - restFist.z);
    // The model faces +z: each fist stays on its own side of the body.
    expect(world('FistR').x).toBeLessThan(-0.05);
    expect(world('FistL').x).toBeGreaterThan(0.05);
    expect(world('FistR').y).toBeGreaterThan(0.3);
  }
  expect(nod).toBeGreaterThan(0.01); // metres
  expect(reach).toBeGreaterThan(0.1);
});
