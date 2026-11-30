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

test('dig and chop loop', () => {
  const idle = synthIdleRig();
  /** How far a bone turns off Idle's pose over the clip, at most, in degrees. */
  const turned = (clip: THREE.AnimationClip, name: string): number => {
    const at = (c: THREE.AnimationClip, time: number) =>
      new THREE.Quaternion().fromArray((c.tracks.find((t) => t.name === name) as unknown as { createInterpolant(): THREE.Interpolant })
        .createInterpolant().evaluate(time));
    let most = 0;
    for (let k = 0; k <= 32; k++) {
      const time = (k / 32) * clip.duration;
      most = Math.max(most, at(clip, time).angleTo(at(idle, (time / clip.duration) * idle.duration)));
    }
    return THREE.MathUtils.radToDeg(most);
  };
  for (const name of ['dig', 'chop'] as const) {
    const clip = codeClip(name, { walk: synthWalk(), idle })!;
    expect(clip, name).not.toBeNull();
    expect(clip.name).toBe(name);
    expect(clip.duration).toBe(1.6);
    // Every Idle track, and nothing else.
    expect(clip.tracks.map((t) => t.name).sort()).toEqual(idle.tracks.map((t) => t.name).sort());
    // It loops: every track ends where it starts, over the whole 1.6 s.
    for (const t of clip.tracks) {
      const n = t.getValueSize();
      const first = Array.from(t.values.slice(0, n)), last = Array.from(t.values.slice(t.values.length - n));
      for (let i = 0; i < n; i++) expect(last[i], `${name} ${t.name}`).toBeCloseTo(first[i], 6);
      expect(t.times[0]).toBe(0);
      expect(t.times[t.times.length - 1]).toBeCloseTo(1.6, 6); // float32 key times
    }
    // Both arms work: each upper arm swings well off Idle's hang.
    expect(turned(clip, 'UpperArmR.quaternion'), name).toBeGreaterThan(15);
    expect(turned(clip, 'UpperArmL.quaternion'), name).toBeGreaterThan(15);
  }
  // A chop swings further than a dig: the axe goes up over the head.
  const chop = codeClip('chop', { walk: synthWalk(), idle })!, dig = codeClip('dig', { walk: synthWalk(), idle })!;
  expect(turned(chop, 'UpperArmR.quaternion')).toBeGreaterThan(turned(dig, 'UpperArmR.quaternion') + 40);
  // A rig without arms still digs and chops: Idle, stretched.
  expect(codeClip('dig', { walk: synthWalk(), idle: synthIdle() })!.tracks.map((t) => t.name)).toEqual(['Hips.position']);
});

test('walkBack is Walk played backwards in time', () => {
  const walk = synthWalk();
  const back = codeClip('walkBack', { walk, idle: synthIdle() });
  expect(back.name).toBe('walkBack');
  expect(back.duration).toBe(walk.duration);
  expect(back.tracks.map((t) => t.name)).toEqual(walk.tracks.map((t) => t.name));
  const at = (clip: THREE.AnimationClip, name: string, time: number): number[] =>
    Array.from((clip.tracks.find((t) => t.name === name) as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant().evaluate(time));
  for (const t of back.tracks) {
    expect(t.times[0], t.name).toBe(0);
    expect(t.times[t.times.length - 1], t.name).toBeCloseTo(walk.duration, 6);
    for (let k = 0; k <= 20; k++) {
      const time = (k / 20) * walk.duration;
      const want = at(walk, t.name, walk.duration - time);
      at(back, t.name, time).forEach((v, i) => expect(v, `${t.name} at ${time}`).toBeCloseTo(want[i], 6));
    }
  }
  // Walk itself is left as it was.
  expect(walk.tracks.find((t) => t.name === 'Hips.position')!.values[1]).toBe(1);
});

test('lookAround, wave and point loop on the idle pose', () => {
  const idle = synthIdleRig();
  /** How far a bone turns off Idle's pose over the clip, at most, in degrees. */
  const turned = (clip: THREE.AnimationClip, name: string): number => {
    const at = (c: THREE.AnimationClip, time: number) =>
      new THREE.Quaternion().fromArray((c.tracks.find((t) => t.name === name) as unknown as { createInterpolant(): THREE.Interpolant })
        .createInterpolant().evaluate(time));
    let most = 0;
    for (let k = 0; k <= 60; k++) {
      const time = (k / 60) * clip.duration;
      most = Math.max(most, at(clip, time).angleTo(at(idle, (time / clip.duration) * idle.duration)));
    }
    return THREE.MathUtils.radToDeg(most);
  };
  const seconds = { lookAround: 6, wave: 2, point: 3 } as const;
  for (const name of ['lookAround', 'wave', 'point'] as const) {
    const clip = codeClip(name, { walk: synthWalk(), idle });
    expect(clip.name).toBe(name);
    expect(clip.duration).toBe(seconds[name]);
    // Every Idle track, and nothing else.
    expect(clip.tracks.map((t) => t.name).sort()).toEqual(idle.tracks.map((t) => t.name).sort());
    // It loops: every track ends where it starts.
    for (const t of clip.tracks) {
      const n = t.getValueSize();
      const first = Array.from(t.values.slice(0, n)), last = Array.from(t.values.slice(t.values.length - n));
      for (let i = 0; i < n; i++) expect(last[i], `${name} ${t.name}`).toBeCloseTo(first[i], 6);
      expect(t.times[0]).toBe(0);
      expect(t.times[t.times.length - 1]).toBeCloseTo(seconds[name], 6);
    }
    // A rig without those bones still plays: Idle, stretched.
    expect(codeClip(name, { walk: synthWalk(), idle: synthIdle() }).tracks.map((t) => t.name)).toEqual(['Hips.position']);
  }
  const look = codeClip('lookAround', { walk: synthWalk(), idle });
  expect(turned(look, 'Head.quaternion')).toBeGreaterThan(30);
  const wave = codeClip('wave', { walk: synthWalk(), idle }), point = codeClip('point', { walk: synthWalk(), idle });
  for (const clip of [wave, point]) {
    expect(turned(clip, 'UpperArmR.quaternion'), clip.name).toBeGreaterThan(60);
    // The right arm alone: the left hangs as Idle has it.
    expect(turned(clip, 'UpperArmL.quaternion'), clip.name).toBeLessThan(1e-3);
    expect(turned(clip, 'LowerArmL.quaternion'), clip.name).toBeLessThan(1e-3);
  }
  expect(turned(wave, 'LowerArmR.quaternion')).toBeGreaterThan(40);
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

test("on the pack's rig, chop lifts both fists over the head and strikes down in front; dig works both hands low in front", async () => {
  const [body, anims] = await Promise.all([parseGlb('Casual_Male.glb'), parseGlb('anims.glb')]);
  const clips = motionClips(anims.animations);
  const idle = clips.get('idle')!, chop = clips.get('chop')!, dig = clips.get('dig')!;
  expect(chop).toBeDefined();
  expect(dig).toBeDefined();
  const t = prepareBody(body.scene);
  const mixer = new THREE.AnimationMixer(t.root);
  const world = (name: string) => t.root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
  const pose = (clip: THREE.AnimationClip, time: number) => {
    mixer.stopAllAction();
    mixer.clipAction(clip).play();
    mixer.setTime(time);
    t.root.updateMatrixWorld(true);
  };
  pose(idle, 0);
  const rest = { head: world('Head'), torso: world('Torso'), fistR: world('FistR'), fistL: world('FistL') };
  const sweep = (clip: THREE.AnimationClip) => {
    const out = { top: -Infinity, low: Infinity, lowFront: -Infinity, front: Infinity, head: -Infinity, below: -Infinity };
    for (let k = 0; k < 32; k++) {
      pose(clip, (k / 32) * clip.duration);
      const r = world('FistR'), l = world('FistL'), y = Math.min(r.y, l.y);
      out.top = Math.max(out.top, Math.min(r.y, l.y));
      if (y < out.low) {
        out.low = y;
        out.lowFront = Math.min(r.z, l.z) - rest.fistR.z;
      }
      out.front = Math.min(out.front, Math.min(r.z - rest.fistR.z, l.z - rest.fistL.z));
      out.head = Math.max(out.head, world('Head').z - rest.head.z);
      out.below = Math.max(out.below, Math.max(r.y, l.y) - rest.torso.y);
      // The model faces +z: each fist stays on its own side, or meets the other in the middle on the axe's haft.
      expect(r.x, `${clip.name} at ${k}`).toBeLessThan(0.08);
      expect(l.x, `${clip.name} at ${k}`).toBeGreaterThan(-0.08);
    }
    return out;
  };
  const c = sweep(chop);
  expect(c.top).toBeGreaterThan(rest.head.y + 0.1); // both fists up over the head bone at the top of the swing
  expect(c.low).toBeLessThan(rest.torso.y - 0.1); // and down below the chest at the strike
  expect(c.lowFront).toBeGreaterThan(0.1); // in front of the body
  const d = sweep(dig);
  expect(d.front).toBeGreaterThan(0.05); // both hands always in front, on the spade
  expect(d.below).toBeLessThan(0); // and always below the chest
  expect(d.head).toBeGreaterThan(0.08); // bending over it
});

/** The pack's Casual_Male, grown as the game grows it, and a poser for its clips. */
async function packFigure() {
  const [body, anims] = await Promise.all([parseGlb('Casual_Male.glb'), parseGlb('anims.glb')]);
  const t = prepareBody(body.scene);
  const mixer = new THREE.AnimationMixer(t.root);
  const world = (name: string) => t.root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
  const pose = (clip: THREE.AnimationClip, time: number) => {
    mixer.stopAllAction();
    mixer.clipAction(clip).play();
    mixer.setTime(time);
    t.root.updateMatrixWorld(true);
  };
  const rig = { walk: anims.animations.find((c) => c.name === 'Walk')!, idle: anims.animations.find((c) => c.name === 'Idle')! };
  return { t, world, pose, rig };
}

test('on the pack\'s rig, lookAround turns the face to its left, then to its right, and back', async () => {
  const { t, pose, rig } = await packFigure();
  const look = codeClip('lookAround', rig);
  const head = t.root.getObjectByName('Head')!;
  /** The face's heading off Idle's, in degrees about the up axis: + to the figure's left (+x; it faces +z). */
  const heading = (time: number): { yaw: number; upright: number } => {
    pose(rig.idle, (time / look.duration) * rig.idle.duration);
    const q0 = head.getWorldQuaternion(new THREE.Quaternion());
    pose(look, time);
    const q = head.getWorldQuaternion(new THREE.Quaternion());
    const turn = q.clone().multiply(q0.clone().invert());
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(turn), up = new THREE.Vector3(0, 1, 0).applyQuaternion(turn);
    return { yaw: THREE.MathUtils.radToDeg(Math.atan2(fwd.x, fwd.z)), upright: THREE.MathUtils.radToDeg(up.angleTo(new THREE.Vector3(0, 1, 0))) };
  };
  let left = { yaw: 0, time: 0 }, right = { yaw: 0, time: 0 }, tilt = 0;
  for (let k = 0; k <= 60; k++) {
    const time = (k / 60) * look.duration, h = heading(time);
    if (h.yaw > left.yaw) left = { yaw: h.yaw, time };
    if (h.yaw < right.yaw) right = { yaw: h.yaw, time };
    tilt = Math.max(tilt, h.upright);
  }
  expect(left.yaw).toBeGreaterThan(45);
  expect(right.yaw).toBeLessThan(-45);
  expect(left.time).toBeLessThan(right.time); // left, then right
  expect(tilt).toBeLessThan(15); // a turn of the head, not a roll of it
  expect(Math.abs(heading(0).yaw)).toBeLessThan(1); // it starts, and so loops, facing ahead
});

test('on the pack\'s rig, wave raises the right hand over the head and swings it side to side', async () => {
  const { world, pose, rig } = await packFigure();
  const wave = codeClip('wave', rig);
  let low = Infinity, xs: number[] = [], leftMoved = 0;
  for (let k = 0; k <= 40; k++) {
    const time = (k / 40) * wave.duration;
    pose(rig.idle, (time / wave.duration) * rig.idle.duration);
    const idleLeft = world('FistL');
    pose(wave, time);
    const fist = world('FistR');
    low = Math.min(low, fist.y - world('Head').y);
    xs.push(fist.x);
    expect(fist.x, `at ${time}`).toBeLessThan(world('UpperArmR').x); // the model faces +z: out on its own (right, -x) side
    leftMoved = Math.max(leftMoved, world('FistL').distanceTo(idleLeft));
  }
  expect(low).toBeGreaterThan(0); // the hand above the head bone all through
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.1); // metres: side to side
  expect(leftMoved).toBeLessThan(1e-3); // the left hand hangs as Idle has it
});

test('on the pack\'s rig, point holds the right arm straight out in front at shoulder height', async () => {
  const { world, pose, rig } = await packFigure();
  const point = codeClip('point', rig);
  pose(rig.idle, 0);
  const reach = world('UpperArmR').distanceTo(world('LowerArmR')) + world('LowerArmR').distanceTo(world('FistR'));
  for (let k = 0; k <= 30; k++) {
    const time = (k / 30) * point.duration;
    pose(point, time);
    const shoulder = world('UpperArmR'), elbow = world('LowerArmR'), fist = world('FistR');
    const bend = THREE.MathUtils.radToDeg(elbow.clone().sub(shoulder).angleTo(fist.clone().sub(elbow)));
    expect(bend, `elbow at ${time}`).toBeLessThan(20); // near straight
    expect(fist.z - shoulder.z, `at ${time}`).toBeGreaterThan(0.8 * reach); // out in front (the model faces +z)
    expect(Math.abs(fist.y - shoulder.y), `at ${time}`).toBeLessThan(0.15 * reach); // at shoulder height
  }
});

// The code clips are pinned: every track's name, times and values, hashed (FNV-1a over the bytes) from the code before
// the clips were made cheaper, on the pack's real Walk and Idle, so any later change to how they are built shows here.

/** FNV-1a over a typed array's bytes. */
function fnv(a: ArrayBufferView): number {
  const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193) >>> 0;
  return h;
}

const PINNED_CLIPS: Record<string, { duration: number; tracks: number; names: number; times: number; values: number }> = {
  crouchWalk: {duration: 1.25, tracks: 69, names: 3150629060, times: 3865377283, values: 1554575387},
  talk: {duration: 3, tracks: 69, names: 3150629060, times: 3984169845, values: 3530736352},
  chop: {duration: 1.6, tracks: 69, names: 3150629060, times: 1098284724, values: 2169331737},
  dig: {duration: 1.6, tracks: 69, names: 3150629060, times: 1098284724, values: 3479460200},
};

test('the code clips on the pack\'s Walk and Idle are the tracks they always were', async () => {
  const anims = (await parseGlb('anims.glb')).animations;
  const rig = { walk: anims.find((c) => c.name === 'Walk')!, idle: anims.find((c) => c.name === 'Idle')! };
  const got: typeof PINNED_CLIPS = {};
  for (const name of ['crouchWalk', 'talk', 'chop', 'dig'] as const) {
    const clip = codeClip(name, rig);
    const sum = (f: (t: THREE.KeyframeTrack) => number) => clip.tracks.reduce((h, t) => (Math.imul(h, 31) + f(t)) >>> 0, 7);
    got[name] = {
      duration: clip.duration,
      tracks: clip.tracks.length,
      names: fnv(new TextEncoder().encode(clip.tracks.map((t) => t.name).join('|'))),
      times: sum((t) => fnv(t.times)),
      values: sum((t) => fnv(t.values)),
    };
  }
  expect(got).toEqual(PINNED_CLIPS);
});
