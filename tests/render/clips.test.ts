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
  // Task 8 builds talk.
  expect(codeClip('talk', { walk, idle: synthIdle() })).toBeNull();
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
