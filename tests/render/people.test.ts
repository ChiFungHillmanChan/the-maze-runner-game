import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { Phase, TimePoint } from '../../src/core/clock';
import { BODY_IDS, type BodyId } from '../../src/people/bodies';
import { CAST, npcDef, type NpcId } from '../../src/people/cast';
import { poseAt, stopsFor, type NpcPose } from '../../src/people/routine';
import { figureYaw, prepareBody, type CharacterKit, type Motion } from '../../src/render/characters';
import { PeopleView, animTier, motionFor } from '../../src/render/people';
import type { Tier } from '../../src/render/quality';
import { synthBody } from './synthBody';

const { draw: DRAW } = CONFIG.PEOPLE;
const TIERS: Tier[] = ['high', 'medium', 'low'];

const PHASES: [Phase, number][] = [['day', CONFIG.DAY], ['dusk', CONFIG.DUSK], ['night', CONFIG.NIGHT], ['dawn', CONFIG.DAWN]];
function at(day: number, cs: number): TimePoint {
  let t = cs;
  for (const [phase, len] of PHASES) {
    if (t < len || phase === 'dawn') return { day, phase, t };
    t -= len;
  }
  throw new Error('unreachable');
}

/** A clip of `seconds` that turns the synthetic rig's Hips about y, so a mixer's progress through it can be read. */
const clip = (name: string, seconds = 1) =>
  new THREE.AnimationClip(name, seconds, [new THREE.NumberKeyframeTrack('Hips.rotation[y]', [0, seconds], [0, 1])]);

/** A synthetic kit: every body the cast uses, and a clip for every motion but those left out. */
function kit(without: Motion[] = []): CharacterKit {
  const motions: Motion[] = ['idle', 'walk', 'jog', 'crouchWalk', 'talk', 'chop', 'dig', 'carry', 'sit', 'lie', 'hurt', 'pickUp'];
  return {
    bodies: new Map(BODY_IDS.map((id: BodyId) => [id, prepareBody(synthBody(['Skin', 'Shirt', 'Pants']))])),
    clips: new Map(motions.filter((m) => !without.includes(m)).map((m) => [m, clip(m)])),
  };
}

const standing = (id: NpcId, x: number, z: number, over: Partial<NpcPose> = {}): NpcPose =>
  ({ id, x, z, yaw: 0, gait: 'still', activity: 'idle', place: 'campfire', onStage: true, ...over });

/** The player's eye at the base centre, looking north (-z), as the game's camera is. */
function camera(): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 130);
  c.position.set(0, CONFIG.PLAYER.eye, 0);
  c.updateMatrixWorld(true);
  return c;
}

test('animTier', () => {
  for (const tier of TIERS) {
    expect(animTier(10, false, tier)).toBe('hidden');
    expect(animTier(DRAW.far + 1, true, tier)).toBe('hidden');
    expect(animTier(10, true, tier)).toBe('full');
    expect(animTier(DRAW.animate[tier], true, tier)).toBe('full');
    expect(animTier(DRAW.animate[tier] + 0.1, true, tier)).toBe('slow');
    expect(animTier(DRAW.far, true, tier)).toBe('slow');
  }
  expect(animTier(30, true, 'low')).toBe('slow');
  expect(animTier(30, true, 'high')).toBe('full');
});

test('eating at the cookhouse plays idle, not sit; the sit is for the fire only (ruling P2-R15)', () => {
  // The eating arc has no seats, so eaters stand; the fire ring has a log under every sitter (render/base).
  const bram = npcDef('bram'), seed = 3, day = 2;
  const stops = stopsFor(bram, day, seed);
  const restAt = (activity: 'eat' | 'fire'): NpcPose => {
    const k = stops.findIndex((s) => s.activity === activity);
    const p = poseAt(bram, at(day, stops[k + 1].from - 1), seed);
    expect(p).toMatchObject({ activity, gait: 'still', place: activity === 'eat' ? 'cookhouse' : 'campfire' });
    return p;
  };
  expect(motionFor(restAt('eat'))).toBe('idle');
  expect(motionFor(restAt('fire'))).toBe('sit');
});

test('motionFor', () => {
  // Day 1: nobody is hurt (routine hurtToday), so Rook works his round.
  const rook = npcDef('rook'), seed = 3, day = 1;
  const stops = stopsFor(rook, day, seed);
  /** Rook standing at his stop at `place`, just before the next one begins. */
  const there = (place: string): NpcPose => {
    const k = stops.findIndex((s) => s.place === place && s.activity === 'work');
    const p = poseAt(rook, at(day, stops[k + 1].from - 1), seed);
    expect(p).toMatchObject({ place, activity: 'work', gait: 'still' });
    return p;
  };
  expect(motionFor(there('fields'))).toBe('dig');
  expect(motionFor(there('workshop'))).toBe('chop');
  expect(motionFor(there('chartHouse'))).toBe('idle');
  expect(motionFor(standing('juno', 0, 0, { activity: 'hurt' }))).toBe('lie');
  expect(motionFor(standing('rook', 0, 0, { activity: 'fire' }))).toBe('sit');
  expect(motionFor(standing('kit', 0, 0, { activity: 'ring', place: 'bellTower' }))).toBe('chop');
  expect(motionFor(standing('juno', 0, 0, { activity: 'work', place: 'healer' }))).toBe('pickUp');
  expect(motionFor(standing('fen', 0, 0, { activity: 'work', place: 'pen' }))).toBe('pickUp');
  expect(motionFor(standing('bram', 0, 0, { activity: 'work', place: 'forestEdge' }))).toBe('chop');
  expect(motionFor(standing('tamsin', 0, 0, { activity: 'work', place: 'cookhouse' }))).toBe('chop');
  expect(motionFor(standing('kit', 0, 0, { activity: 'watch', place: 'bellTower' }))).toBe('idle');
  // A meeting is people talking: the talk clip, not the idle one.
  expect(motionFor(standing('rook', 0, 0, { activity: 'meet', place: 'campfire' }))).toBe('talk');
  expect(motionFor(standing('rook', 0, 0, { activity: 'meet', place: 'campfire', gait: 'walk' }))).toBe('walk');
  // On the way, the gait wins: walking to the fire is a walk, a runner's every walk a jog.
  expect(motionFor(standing('rook', 0, 0, { activity: 'fire', gait: 'walk' }))).toBe('walk');
  const mara = npcDef('mara');
  const jog = poseAt(mara, at(day, 450.5), seed);
  expect(jog.gait).toBe('jog');
  expect(motionFor(jog)).toBe('jog');
});

test('eighteen people cost eighteen draws', () => {
  const k = kit(['talk']);
  const view = new PeopleView();
  view.setKit(k);
  let meshes = 0;
  view.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes++; });
  expect(meshes).toBe(CAST.length);
  expect(CAST).toHaveLength(18);

  // Rook 10 m ahead, Bram 10 m behind the eye, Mara past draw.far ahead; the rest are not in the list (not present).
  const poses = [standing('rook', 0, -10), standing('bram', 0, 10), standing('mara', 0, -(DRAW.far + 5))];
  view.update(poses, camera(), 1 / 60, 'high');
  expect(view.figure('rook')!.root.visible).toBe(true);
  expect(view.figure('bram')!.root.visible).toBe(false);
  expect(view.figure('mara')!.root.visible).toBe(false);
  for (const d of CAST.filter((q) => !['rook', 'bram', 'mara'].includes(q.id))) expect(view.figure(d.id)!.root.visible).toBe(false);
  // Off stage (asleep, out past the gate) is hidden too.
  view.update([standing('rook', 0, -10, { onStage: false })], camera(), 1 / 60, 'high');
  expect(view.figure('rook')!.root.visible).toBe(false);

  // Placed where the pose says, facing its way; a kit without talk plays idle for it.
  view.update([standing('rook', 2, -10, { yaw: 1 })], camera(), 1 / 60, 'high');
  const rook = view.figure('rook')!;
  expect(rook.root.position.toArray()).toEqual([2, 0, -10]);
  expect(rook.root.rotation.y).toBeCloseTo(Math.PI - 1, 9);
  expect(view.clipOf('rook')).toBe(k.clips.get('idle'));
  view.setMotion('rook', 'talk');
  expect(view.clipOf('rook')).toBe(k.clips.get('idle'));
  view.setMotion('rook', 'walk');
  expect(view.clipOf('rook')).toBe(k.clips.get('walk'));
});

test('mixers step only for people near and in view: every frame near, every slowEvery-th frame on the summed time further out', () => {
  const view = new PeopleView();
  view.setKit(kit());
  const near = standing('rook', 0, -10), far = standing('pell', 1, -30), behind = standing('bram', 0, 10);
  const dt = 1 / 60;
  const cam = camera();
  view.update([near, far, behind], cam, dt, 'low');
  expect(view.mixersStepped).toBe(2); // first sight steps at once, so nobody shows in the bind pose
  const t0 = { near: view.figure('rook')!.mixer.time, far: view.figure('pell')!.mixer.time, behind: view.figure('bram')!.mixer.time };
  const steps: number[] = [];
  const frames = 4 * DRAW.slowEvery;
  for (let k = 0; k < frames; k++) {
    view.update([near, far, behind], cam, dt, 'low');
    steps.push(view.mixersStepped);
  }
  expect(steps.reduce((a, b) => a + b, 0)).toBe(frames + frames / DRAW.slowEvery);
  expect(view.figure('rook')!.mixer.time - t0.near).toBeCloseTo(frames * dt, 9);
  expect(view.figure('bram')!.mixer.time).toBe(t0.behind);
  // The slow one is never more than slowEvery - 1 frames behind, and catches up on its steps.
  const lag = view.figure('rook')!.mixer.time - t0.near - (view.figure('pell')!.mixer.time - t0.far);
  expect(lag).toBeGreaterThanOrEqual(-1e-9);
  expect(lag).toBeLessThan(DRAW.slowEvery * dt);
  // On High, 30 m is near.
  view.update([near, far, behind], cam, dt, 'high');
  expect(view.mixersStepped).toBe(2);
});

test('a walker who did not move holds its step; one who stands keeps breathing', () => {
  const view = new PeopleView();
  view.setKit(kit());
  const cam = camera();
  const walker = standing('rook', 0, -10, { gait: 'walk' }), idler = standing('pell', 2, -10);
  view.update([walker, idler], cam, 1 / 60, 'high');
  const w = view.figure('rook')!.mixer.time, i = view.figure('pell')!.mixer.time;
  // Time stands still (a pause, a conversation): the same poses, drawn with real time.
  for (let k = 0; k < 10; k++) view.update([walker, idler], cam, 1 / 60, 'high');
  expect(view.figure('rook')!.mixer.time).toBe(w);
  expect(view.figure('pell')!.mixer.time).toBeCloseTo(i + 10 / 60, 9);
  view.update([{ ...walker, z: -10.03 }, idler], cam, 1 / 60, 'high');
  expect(view.figure('rook')!.mixer.time).toBeCloseTo(w + 1 / 60, 9);
});

test('the talk partner turns to the player and talks', () => {
  const view = new PeopleView();
  const k = kit();
  view.setKit(k);
  const cam = camera();
  // Rook stopped mid-walk (time stands still in a talk), Pell standing by.
  const rook = standing('rook', 0, -10, { gait: 'walk', yaw: 1 }), pell = standing('pell', 2, -10, { yaw: 0.5 });
  const player = { x: 0, z: -8 };
  view.update([rook, pell], cam, 1 / 60, 'high', { id: 'rook', ...player });
  const f = view.figure('rook')!;
  expect(f.root.position.toArray()).toEqual([0, 0, -10]); // turned where they stand
  expect(f.root.rotation.y).toBeCloseTo(figureYaw(Math.atan2(player.x - rook.x, -(player.z - rook.z))), 9);
  expect(view.clipOf('rook')).toBe(k.clips.get('talk'));
  expect(view.clipOf('pell')).toBe(k.clips.get('idle'));
  expect(view.figure('pell')!.root.rotation.y).toBeCloseTo(figureYaw(0.5), 9);
  // The talk plays on real time even though the walker has not moved.
  const t0 = f.mixer.time;
  for (let i = 0; i < 6; i++) view.update([rook, pell], cam, 1 / 60, 'high', { id: 'rook', ...player });
  expect(f.mixer.time).toBeCloseTo(t0 + 6 / 60, 9);
  // From the side, the turn follows the player.
  view.update([rook, pell], cam, 1 / 60, 'high', { id: 'rook', x: 3, z: -10 });
  expect(f.root.rotation.y).toBeCloseTo(figureYaw(Math.PI / 2), 9);
  // The talk over, they go back to their own way and motion.
  view.update([rook, pell], cam, 1 / 60, 'high', null);
  expect(f.root.rotation.y).toBeCloseTo(figureYaw(1), 9);
  expect(view.clipOf('rook')).toBe(k.clips.get('walk'));
  // A partner who is not on stage is not drawn, talk or not.
  view.update([{ ...rook, onStage: false }], cam, 1 / 60, 'high', { id: 'rook', ...player });
  expect(f.root.visible).toBe(false);
});

test('shadows: only on High, only within draw.shadow', () => {
  const view = new PeopleView();
  view.setKit(kit());
  const poses = [standing('rook', 0, -(DRAW.shadow - 1)), standing('pell', 0, -(DRAW.shadow + 2))];
  const mesh = (id: NpcId) => {
    let m!: THREE.Mesh;
    view.figure(id)!.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) m = o as THREE.Mesh; });
    return m;
  };
  view.update(poses, camera(), 1 / 60, 'high');
  expect(mesh('rook').castShadow).toBe(true);
  expect(mesh('pell').castShadow).toBe(false);
  for (const tier of ['medium', 'low'] as const) {
    view.update(poses, camera(), 1 / 60, tier);
    expect(mesh('rook').castShadow).toBe(false);
  }
  expect(mesh('rook').receiveShadow).toBe(true);
});

test('a motion change crossfades; sit and lie play once and hold', () => {
  const view = new PeopleView();
  const k = kit();
  view.setKit(k);
  const cam = camera();
  view.update([standing('rook', 0, -10)], cam, 1 / 60, 'high');
  view.update([standing('rook', 0, -10, { activity: 'fire' })], cam, 1 / 60, 'high');
  const mixer = view.figure('rook')!.mixer;
  const idle = mixer.existingAction(k.clips.get('idle')!)!, sit = mixer.existingAction(k.clips.get('sit')!)!;
  expect(view.clipOf('rook')).toBe(k.clips.get('sit'));
  expect(sit.loop).toBe(THREE.LoopOnce);
  expect(sit.clampWhenFinished).toBe(true);
  // Halfway through the 0.25 s fade both play; after it only the new one.
  view.update([standing('rook', 0, -10, { activity: 'fire' })], cam, 0.125 - 1 / 60, 'high');
  expect(idle.getEffectiveWeight()).toBeGreaterThan(0.2);
  expect(sit.getEffectiveWeight()).toBeGreaterThan(0.2);
  view.update([standing('rook', 0, -10, { activity: 'fire' })], cam, 3, 'high');
  expect(idle.isRunning() && idle.getEffectiveWeight() > 0).toBe(false);
  expect(sit.getEffectiveWeight()).toBe(1);
  expect(sit.time).toBeCloseTo(k.clips.get('sit')!.duration, 9); // held on its last frame
});

test('dispose frees each figure and leaves the kit whole', () => {
  const view = new PeopleView();
  const k = kit();
  view.setKit(k);
  const template = k.bodies.get('Casual_Male')!.mesh.geometry;
  let freed = 0;
  template.addEventListener('dispose', () => freed++);
  view.dispose();
  expect(view.children).toHaveLength(0);
  expect(freed).toBe(0);
  expect(template.getAttribute('position')).toBeDefined();
});
