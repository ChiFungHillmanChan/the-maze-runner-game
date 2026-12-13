import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { loadKit } from './playerHead';
import { CONFIG } from '../../src/config';
import type { Phase, TimePoint } from '../../src/core/clock';
import { BODY_IDS, type BodyId } from '../../src/people/bodies';
import { CAST, npcDef, type NpcId } from '../../src/people/cast';
import { blinkAmount, blinkSeed } from '../../src/people/faces';
import { RUN_FROM } from '../../src/people/gait';
import { poseAt, stopsFor, type NpcPose } from '../../src/people/routine';
import { PROPORTIONS, figureYaw, prepareBody, type CharacterKit, type Motion } from '../../src/render/characters';
import { BODY_DEPTH_PROGRAM, BODY_PROGRAM, ROLE_INDEX } from '../../src/render/figure/bodyMaterial';
import { FACE_KIND } from '../../src/render/figure/faceGeometry';
import { FACE_KIND_LOOK, FACE_PROGRAM, PUPIL_SINK, faceAnchor } from '../../src/render/figure/faceLayer';
import { ATTIRE_LAYERS, PEOPLE_SETS } from '../../src/render/gfx/paint/peopleSets';
import type { TexelSet } from '../../src/render/gfx/paint/pbr';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';
import { ShadowWarm, depthKind } from '../../src/render/gfx/shadowWarm';
import {
  DEPTH_WAIT_S, FACES_BY_TIER, HEAD_TOP, HIDE_OVER_HEAD, PUT, PeopleView, SHADOW_CASTERS, TURN, animTier, castsOn, motionFor, tierCasts,
} from '../../src/render/people';
import { CLIP_SPEED, GAIT_HOLD, GAIT_HYSTERESIS, GAIT_SWITCH, RATE_MAX, RATE_MIN } from '../../src/render/playerFigure';
import type { Tier } from '../../src/render/quality';
import { HIGH, LOW, drawCost, tell } from './drawCost';
import { fakeGl } from './fakeGl';
import { RIG_BONES, synthBody } from './synthBody';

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

/**
 * The rigged bodies' clip: `clip`'s turn of the Hips, and the Head's and both Fists' scale, from 1 to 1.1 over the clip,
 * as a pack clip may set them. three's mixer writes a value only when it changes, so it changes all through: every step
 * writes them, and a step that the proportions did not follow would leave them at the clip's.
 */
const riggedClip = (name: string, seconds = 1) =>
  new THREE.AnimationClip(name, seconds, [
    new THREE.NumberKeyframeTrack('Hips.rotation[y]', [0, seconds], [0, 1]),
    ...RIG_BONES.map((b) => new THREE.VectorKeyframeTrack(`${b}.scale`, [0, seconds], [1, 1, 1, 1.1, 1.1, 1.1])),
  ]);

/**
 * A synthetic kit: every body the cast uses, and a clip for every motion but those left out. With `rig`, every body is
 * synthBody(['Skin', 'Shirt', 'Pants', 'Face'], { rig: true }): a Head bone with both Fists, and a Face part on the
 * Head, so everyone has a face; and its clips set the bones' scale (riggedClip).
 */
function kit(without: Motion[] = [], opts: { rig?: boolean } = {}): CharacterKit {
  const motions: Motion[] = [
    'idle', 'walk', 'jog', 'crouchWalk', 'talk', 'sit', 'lie', 'hurt', 'pickUp', 'tend', 'gather', 'bench', 'pound', 'scan', 'ring', 'chart',
  ];
  const parts = opts.rig ? ['Skin', 'Shirt', 'Pants', 'Face'] : ['Skin', 'Shirt', 'Pants'];
  return {
    bodies: new Map(BODY_IDS.map((id: BodyId) => [id, prepareBody(synthBody(parts, opts))])),
    clips: new Map(motions.filter((m) => !without.includes(m)).map((m) => [m, opts.rig ? riggedClip(m) : clip(m)])),
  };
}

const standing = (id: NpcId, x: number, z: number, over: Partial<NpcPose> = {}): NpcPose =>
  ({ id, x, z, yaw: 0, gait: 'still', speed: 0, activity: 'idle', place: 'campfire', onStage: true, ...over });

/** The player's eye at the base centre, looking north (-z), as the game's camera is. */
function camera(): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 130);
  c.position.set(0, CONFIG.PLAYER.eye, 0);
  c.updateMatrixWorld(true);
  return c;
}

test('the scene walk skips hidden rigs and refreshes the pose on their first visible frame', () => {
  const scene = new THREE.Scene(), view = new PeopleView(), cam = camera();
  view.setKit(kit([], { rig: true }));
  scene.add(view);
  const { root } = view.figure('rook')!;
  const walk = vi.spyOn(root, 'updateMatrixWorld');
  view.update([standing('rook', 0, 6)], cam, 0.016, 'high');
  scene.updateMatrixWorld(true);
  expect(walk).not.toHaveBeenCalled();
  view.position.x = 1;
  view.update([standing('rook', 2, -8)], cam, 0.016, 'high');
  scene.updateMatrixWorld();
  expect(walk).toHaveBeenCalled();
  expect(root.matrixWorld.elements[12]).toBeCloseTo(3);
  expect(root.matrixWorld.elements[14]).toBeCloseTo(-8);
});

/** A renderer as the shadow warm sees one: the shadow map on, and each draw's casters. */
function warmRenderer() {
  const draws: THREE.Object3D[][] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  const renderer = {
    shadowMap: { enabled: true, needsUpdate: false },
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => void (target = t),
    render(scene: THREE.Scene) {
      const cast: THREE.Object3D[] = [];
      scene.traverse((o) => void ((o as THREE.Mesh).isMesh && o.castShadow && cast.push(o)));
      draws.push(cast);
    },
  } as unknown as THREE.WebGLRenderer;
  return { renderer, draws };
}

/** `view` in a scene under a casting sun, as a run's is: what a ShadowWarm draws it in. */
function lit(view: PeopleView): THREE.Scene {
  const scene = new THREE.Scene(), sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  scene.add(view, sun);
  return scene;
}

/** `view` told High's values and its figures' body depth warmed, as a run's on High is from its build (jtidy item 9b). */
function onHigh(view: PeopleView): PeopleView {
  tell(view, HIGH);
  new ShadowWarm().warm(warmRenderer().renderer, lit(view), camera());
  return view;
}

const MEDIUM = { ...HIGH, shadows: 'medium' as const }; // Medium's shadows: the old tier Medium (legacyTier)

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
  /** What Rook's figure plays through the last minute of his stop at `place`. */
  const playedAt = (place: string): Set<Motion> => {
    const k = stops.findIndex((s) => s.place === place && s.activity === 'work');
    const played = new Set<Motion>();
    for (let t = stops[k + 1].from - 60; t < stops[k + 1].from; t += 0.5) {
      const p = poseAt(rook, at(day, t), seed);
      expect(p).toMatchObject({ place, activity: 'work', gait: 'still' });
      played.add(motionFor(p));
    }
    return played;
  };
  // The leader works nowhere: he looks each place over, and at the Chart House follows the map with a finger.
  expect(playedAt('fields')).toEqual(new Set(['scan', 'idle']));
  expect(playedAt('workshop')).toEqual(new Set(['scan', 'idle']));
  expect(playedAt('chartHouse')).toEqual(new Set(['chart', 'idle']));
  // At a step of work the figure plays the motion of the task the hands are at (people/work workMotion); a rest is the
  // idle. The hoe and the axe are swung standing, two-handed, as pound is (R14): tend at the fields or the forest's edge
  // plays pound, and tend anywhere else stays the crouched hands' work.
  for (const task of ['tend', 'gather', 'bench', 'pound', 'scan', 'ring', 'chart'] as const) {
    expect(motionFor(standing('bram', 0, 0, { activity: 'work', place: 'workshop', task }))).toBe(task);
  }
  expect(motionFor(standing('bram', 0, 0, { activity: 'work', place: 'fields', task: 'tend' }))).toBe('pound');
  expect(motionFor(standing('bram', 0, 0, { activity: 'work', place: 'forestEdge', task: 'tend' }))).toBe('pound');
  expect(motionFor(standing('bram', 0, 0, { activity: 'work', place: 'healer', task: 'tend' }))).toBe('tend');
  expect(motionFor(standing('bram', 0, 0, { activity: 'work', place: 'fields', task: 'rest' }))).toBe('idle');
  // Standing at work with no task to it (a place nobody works at, someone the story stood there): the idle. Nobody
  // swings an axe or a spade they do not hold.
  expect(motionFor(standing('sol', 0, 0, { activity: 'work', place: 'campfire' }))).toBe('idle');
  expect(motionFor(standing('bram', 0, 0, { activity: 'work', place: 'forestEdge' }))).toBe('idle');
  // The dusk bell: Kit pulls the rope through the three tolls, then turns and watches.
  const kit = npcDef('kit');
  expect(motionFor(poseAt(kit, { day, phase: 'dusk', t: 1 }, seed))).toBe('ring');
  expect(motionFor(poseAt(kit, { day, phase: 'dusk', t: 5.5 }, seed))).toBe('ring');
  expect(motionFor(poseAt(kit, { day, phase: 'dusk', t: 12 }, seed))).toBe('scan');
  // A runner stopped at a landmark out in the maze looks about them (people/sim gives the task).
  expect(motionFor(standing('cass', 0, 0, { activity: 'away', task: 'scan' }))).toBe('scan');
  expect(motionFor(standing('juno', 0, 0, { activity: 'hurt' }))).toBe('lie');
  expect(motionFor(standing('rook', 0, 0, { activity: 'fire' }))).toBe('sit');
  // A meeting is people talking: the talk clip, not the idle one.
  expect(motionFor(standing('rook', 0, 0, { activity: 'meet', place: 'campfire' }))).toBe('talk');
  expect(motionFor(standing('rook', 0, 0, { activity: 'meet', place: 'campfire', gait: 'walk' }))).toBe('walk');
  // On the way, the gait wins: walking to the fire is a walk, a runner coming in through their gate a run.
  expect(motionFor(standing('rook', 0, 0, { activity: 'fire', gait: 'walk' }))).toBe('walk');
  const cass = npcDef('cass'); // a wayfinder (Mara, who led them, is the beta's healer)
  const jog = poseAt(cass, at(day, CONFIG.RUNNERS.back + 0.3), seed);
  expect(jog.gait).toBe('jog');
  expect(motionFor(jog)).toBe('jog');
});

test("at a step of work the motion's loop is where the routine's count of the step says, however the frames fall", () => {
  const view = new PeopleView(), seconds = 2.4;
  const k = kit();
  (k.clips as Map<Motion, THREE.AnimationClip>).set('pound', clip('pound', seconds));
  view.setKit(k);
  const cam = camera(), DT = 1 / 60, f = view.figure('ewan')!;
  const at = (since: number | undefined, over: Partial<NpcPose> = {}, dt = DT) =>
    view.update([standing('ewan', 0, -6, { activity: 'work', place: 'workshop', task: 'pound', since, ...over })], cam, dt, 'high');
  const time = () => f.mixer.clipAction(view.clipOf('ewan')!).time;
  // Taken up: the loop from its start, in step with the count.
  at(0);
  expect(view.clipOf('ewan')).toBe(k.clips.get('pound'));
  for (let i = 1; i <= 90; i++) {
    at(i * DT);
    expect(time()).toBeCloseTo(i * DT, 6);
  }
  // Go after go: the loop wraps with the count.
  at(2 * seconds + 0.7);
  expect(time()).toBeCloseTo(0.7, 6);
  // A frame that took long, a count that leapt (a hold-up made up), a figure stepped seldom: still where the count says.
  at(5 * seconds + 1.9, {}, 0.25);
  expect(time()).toBeCloseTo(1.9, 6);
  // A rest between steps, standing with no count, and a motion a scene gave are left to run on by themselves.
  at(33, { task: 'rest' });
  expect(view.clipOf('ewan')).toBe(k.clips.get('idle'));
  const was = time();
  at(34, { task: 'rest' });
  expect(time()).toBeCloseTo(was + DT, 6);
  at(undefined);
  expect(view.clipOf('ewan')).toBe(k.clips.get('pound'));
  const free = time();
  at(undefined);
  expect(time()).toBeCloseTo(free + DT, 6);
});

/** A sim pose on the way: at (x, z), going at `speed` m/s, a run over RUN_FROM as the routine has it. */
const going = (id: NpcId, x: number, z: number, speed: number, over: Partial<NpcPose> = {}): NpcPose =>
  standing(id, x, z, { gait: speed > RUN_FROM ? 'jog' : 'walk', speed, ...over });

test("on the way a figure's stride goes by its speed over the ground, at the rate that keeps its planted foot still", () => {
  const view = new PeopleView(), k = kit();
  view.setKit(k);
  const cam = camera(), DT = 1 / 60, f = view.figure('rook')!;
  const action = () => f.mixer.clipAction(view.clipOf('rook')!);
  let x = 0;
  const step = (speed: number, over: Partial<NpcPose> & { motion?: Motion; staged?: boolean } = {}) =>
    view.update([{ ...going('rook', (x += speed * DT), -10, speed), ...over }], cam, DT, 'high');
  // Standing: idle, at its own rate.
  view.update([standing('rook', x, -10)], cam, DT, 'high');
  expect(view.clipOf('rook')).toBe(k.clips.get('idle'));
  expect(action().timeScale).toBe(1);
  // A first step from a stand, hardly moving yet: the walk at once, never idle on the way, and no slower than RATE_MIN.
  step(0.05);
  expect(view.clipOf('rook')).toBe(k.clips.get('walk'));
  expect(action().timeScale).toBe(RATE_MIN);
  // At a walking pace: the walk, played as much faster than its own rate as the pace is over the clip's own speed.
  step(1.25);
  expect(view.clipOf('rook')).toBe(k.clips.get('walk'));
  expect(action().timeScale).toBeCloseTo(1.25 / CLIP_SPEED.walk, 12);
  const before = action().time;
  step(1.25);
  expect(action().time - before).toBeCloseTo((DT * 1.25) / CLIP_SPEED.walk, 12);
  // Over the line into a run: the run plays only once it has been the pick GAIT_HOLD frames running, and until then
  // the walk goes on at the rate it had.
  expect(GAIT_HOLD).toBeGreaterThan(1);
  for (let i = 1; i < GAIT_HOLD; i++) {
    step(3);
    expect(view.clipOf('rook')).toBe(k.clips.get('walk'));
    expect(action().timeScale).toBeCloseTo(1.25 / CLIP_SPEED.walk, 12);
  }
  step(3);
  expect(view.clipOf('rook')).toBe(k.clips.get('jog'));
  expect(action().timeScale).toBeCloseTo(3 / CLIP_SPEED.jog, 12);
  // One slow frame does not bring the walk back, nor change the run's rate.
  step(1.2);
  expect(view.clipOf('rook')).toBe(k.clips.get('jog'));
  expect(action().timeScale).toBeCloseTo(3 / CLIP_SPEED.jog, 12);
  step(3.2);
  expect(action().timeScale).toBeCloseTo(3.2 / CLIP_SPEED.jog, 12);
  // Slowing to a stand the run gives way to the walk, held the same frames; no faster than RATE_MAX at any speed.
  for (let i = 0; i < GAIT_HOLD; i++) step(1.2);
  expect(view.clipOf('rook')).toBe(k.clips.get('walk'));
  expect(action().timeScale).toBeCloseTo(1.2 / CLIP_SPEED.walk, 12);
  for (let i = 0; i < GAIT_HOLD; i++) step(9);
  expect(view.clipOf('rook')).toBe(k.clips.get('jog'));
  expect(action().timeScale).toBe(RATE_MAX);
  // Standing again: what they do there, at its own rate. From a stand straight into a run (a runner in through the
  // gate comes in at one): no walk first, no frames held.
  view.update([standing('rook', x, -10)], cam, DT, 'high');
  expect(view.clipOf('rook')).toBe(k.clips.get('idle'));
  expect(action().timeScale).toBe(1);
  step(3);
  expect(view.clipOf('rook')).toBe(k.clips.get('jog'));
  expect(action().timeScale).toBeCloseTo(3 / CLIP_SPEED.jog, 12);
  // A scene's walker names its motion and no speed: the walk at its own rate, as before.
  step(3, { motion: 'walk', speed: 0, staged: true });
  expect(view.clipOf('rook')).toBe(k.clips.get('walk'));
  expect(action().timeScale).toBe(1);
});

test("the people's paces sit where their clips look right, and the routine's line between walk and run is the figures'", () => {
  const { pace, hurry, run, sprint } = CONFIG.PEOPLE;
  // Everyone's own pace is a walk a little brisker than the clip's own: the Walk played between its rate and 1.4 times it.
  for (const p of pace) {
    expect(p / CLIP_SPEED.walk).toBeGreaterThanOrEqual(1);
    expect(p / CLIP_SPEED.walk).toBeLessThan(1.4);
  }
  // A runner's run, and the fastest anyone trots or sprints in the base or runs in the maze: the Run, never past RATE_MAX.
  expect(run / CLIP_SPEED.jog).toBeGreaterThan(1);
  expect(run / CLIP_SPEED.jog).toBeLessThan(1.4);
  for (const v of [hurry, sprint, CONFIG.RUNNERS.speed, CONFIG.RUNNERS.maxSpeed]) {
    expect(v).toBeGreaterThan(GAIT_SWITCH * (1 + GAIT_HYSTERESIS));
    expect(v / CLIP_SPEED.jog).toBeLessThan(RATE_MAX);
    expect(v / CLIP_SPEED.jog).toBeGreaterThan(RATE_MIN);
  }
  // A pose says `jog` from about the speed the figure changes clips at, inside the band it holds either in.
  expect(Math.abs(RUN_FROM - GAIT_SWITCH)).toBeLessThan(GAIT_SWITCH * GAIT_HYSTERESIS);
});

test('a figure in sight turns to the way it faces as a person does, the short way round; one put there faces it at once', () => {
  const view = new PeopleView();
  view.setKit(kit());
  const cam = camera(), DT = 1 / 60, f = view.figure('rook')!;
  /** The way the figure faces, as a pose's yaw (figureYaw's inverse), and how far that is from `yaw`, the short way. */
  const off = (yaw: number): number => {
    const d = Math.PI - f.root.rotation.y - yaw;
    return Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
  };
  const pose = (x: number, yaw: number, over: Partial<NpcPose> = {}) => view.update([standing('rook', x, -10, { yaw, ...over })], cam, DT, 'high');
  // First sight: facing its way at once.
  pose(0, 0.2);
  expect(off(0.2)).toBeLessThan(1e-12);
  // A new way to face: TURN rad a second toward it, and there after the time that takes, no further.
  pose(0, 1.2);
  expect(off(0.2 + TURN * DT)).toBeLessThan(1e-12);
  for (let i = 0; i < Math.ceil(1 / (TURN * DT)); i++) pose(0, 1.2);
  expect(off(1.2)).toBeLessThan(1e-12);
  pose(0, 1.2);
  expect(off(1.2)).toBeLessThan(1e-12);
  // Walking on a little each frame, the turn goes on the same.
  pose(0.02, 0.7);
  expect(off(1.2 - TURN * DT)).toBeLessThan(1e-12);
  // Put somewhere else (a jump of the clock): facing its way at once.
  pose(0.02 + PUT + 0.1, 3);
  expect(off(3)).toBeLessThan(1e-12);
  // The short way round: from 3 to -3 is 0.28 rad on through the back, not six rad the other way.
  const x = 0.02 + PUT + 0.1;
  pose(x, -3);
  expect(off(3 + TURN * DT)).toBeLessThan(1e-12);
  for (let i = 0; i < 4; i++) pose(x, -3);
  expect(off(-3)).toBeLessThan(1e-12);
  // No time, no turn (the pause menu holds the frame).
  view.update([standing('rook', x, -10, { yaw: 0 })], cam, 0, 'high');
  expect(off(-3)).toBeLessThan(1e-12);
  // Off stage and back, or out of the poses and back: at once.
  pose(x, 0, { onStage: false });
  pose(x, 0.5);
  expect(off(0.5)).toBeLessThan(1e-12);
  view.update([], cam, DT, 'high');
  pose(x, 2.5);
  expect(off(2.5)).toBeLessThan(1e-12);
  // Someone a scene placed faces as the scene says, at once: it cuts and turns its people itself.
  view.update([{ ...standing('rook', x, -10, { yaw: -1 }), staged: true }], cam, DT, 'high');
  expect(off(-1)).toBeLessThan(1e-12);
  // Out of view (behind the eye) they turn all the same, so they are never caught mid-turn coming into it.
  const behind = (yaw: number) => view.update([standing('rook', x, 10, { yaw })], cam, DT, 'high');
  behind(0.5);
  expect(f.root.visible).toBe(false);
  expect(off(0.5)).toBeLessThan(1e-12);
  behind(1.5);
  expect(f.root.visible).toBe(false);
  expect(off(0.5 + TURN * DT)).toBeLessThan(1e-12);
});

test('nineteen people cost nineteen draws', () => {
  const k = kit(['talk']);
  const view = new PeopleView();
  view.setKit(k);
  let meshes = 0;
  // One figure a person; the view's one other mesh is the face layer (its own tests, below).
  view.traverse((o) => { if ((o as THREE.Mesh).isMesh && o !== view.faces.mesh) meshes++; });
  expect(meshes).toBe(CAST.length);
  expect(CAST).toHaveLength(19);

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
  // From the side, the turn follows the player, as fast as a person turns (TURN) and on real time.
  const turned = Math.ceil(Math.PI / TURN * 60) + 1;
  view.update([rook, pell], cam, 1 / 60, 'high', { id: 'rook', x: 3, z: -10 });
  expect(f.root.rotation.y).toBeCloseTo(figureYaw(Math.PI - TURN / 60), 9);
  for (let i = 0; i < turned; i++) view.update([rook, pell], cam, 1 / 60, 'high', { id: 'rook', x: 3, z: -10 });
  expect(f.root.rotation.y).toBeCloseTo(figureYaw(Math.PI / 2), 9);
  // The talk over, they go back to their own way and motion.
  view.update([rook, pell], cam, 1 / 60, 'high', null);
  expect(view.clipOf('rook')).toBe(k.clips.get('walk'));
  for (let i = 0; i < turned; i++) view.update([rook, pell], cam, 1 / 60, 'high', null);
  expect(f.root.rotation.y).toBeCloseTo(figureYaw(1), 9);
  // A partner who is not on stage is not drawn, talk or not.
  view.update([{ ...rook, onStage: false }], cam, 1 / 60, 'high', { id: 'rook', ...player });
  expect(f.root.visible).toBe(false);
});

test('shadows: only on High, only within draw.shadow', () => {
  const view = new PeopleView();
  view.setKit(kit());
  onHigh(view); // told High, the bodies' depth warmed (jtidy item 9b)
  const poses = [standing('rook', 0, -(DRAW.shadow - 1)), standing('pell', 0, -(DRAW.shadow + 2))];
  const mesh = (id: NpcId) => {
    let m!: THREE.Mesh;
    view.figure(id)!.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) m = o as THREE.Mesh; });
    return m;
  };
  view.update(poses, camera(), 1 / 60, 'high');
  expect(mesh('rook').castShadow).toBe(true);
  expect(mesh('pell').castShadow).toBe(false);
  for (const [tier, values] of [['medium', MEDIUM], ['low', LOW]] as const) {
    tell(view, values); // the tier the graphics values tell is the shadows' (jtidy item 9b)
    view.update(poses, camera(), 1 / 60, tier);
    expect(mesh('rook').castShadow).toBe(false);
  }
  expect(mesh('rook').receiveShadow).toBe(true);
});

test("jtidy item 9: each figure casts in turn: the shadow warm builds the body's depth on High alone, by the tier the graphics values tell (tierCasts, the frame's casters' own rule), casting nobody this frame; a switch up makes them new kinds, a switch down none", () => {
  expect(TIERS.map(tierCasts)).toEqual([true, false, false]); // High, Medium, Low
  expect(tierCasts(null)).toBe(false); // untold
  const view = new PeopleView();
  view.setKit(kit());
  const scene = new THREE.Scene(), sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  scene.add(view, sun);
  const renderer = { shadowMap: { enabled: true } } as unknown as THREE.WebGLRenderer;
  const warm = new ShadowWarm();
  const bodies = CAST.map((d) => view.figure(d.id)!.mesh);
  const people = new Set(bodies.map(depthKind));
  const peopleKinds = (): string[] => warm.kinds(renderer, scene).filter((k) => people.has(k));
  expect(peopleKinds()).toEqual([]); // untold: the view goes by no tier, and casts nobody
  tell(view, LOW);
  expect(peopleKinds()).toEqual([]);
  tell(view, MEDIUM);
  expect(peopleKinds()).toEqual([]);
  tell(view, HIGH);
  expect(peopleKinds()).toEqual(bodies.map(depthKind)); // each figure, in the cast's order: a body depth each
  expect(bodies.every((m) => !m.castShadow)).toBe(true); // nobody casts this frame: the frame's casters are update's
  tell(view, LOW);
  expect(peopleKinds()).toEqual([]); // a switch down: none
});

test("jtidy item 9b (e, f): a switch from Low to High, played on at once with a figure near: no frame lets the figure cast until the shadow warm has drawn its body depth, which so is built by the warm alone; on the next frame after, the nearest cast", () => {
  const view = new PeopleView();
  view.setKit(kit());
  const scene = lit(view);
  const { renderer, draws } = warmRenderer();
  const warm = new ShadowWarm();
  tell(view, LOW);
  warm.warm(renderer, scene, camera()); // Low's build: no person drawn
  const rook = view.figure('rook')!.mesh, pell = view.figure('pell')!.mesh;
  const poses = [standing('rook', 0, -5), standing('pell', 1, -5)];
  view.update(poses, camera(), 1 / 60, 'low');
  tell(view, HIGH); // the switch, told at once
  const frames: boolean[] = [];
  for (let i = 0; i < 10; i++) { // play goes on at once: frames before the warm's steps reach the people
    view.update(poses, camera(), 1 / 60, 'high');
    frames.push(rook.castShadow || pell.castShadow);
  }
  expect(frames.every((c) => !c)).toBe(true); // nobody casts: no frame's draw builds the body depth
  expect(draws.flat().filter((o) => o === rook || o === pell)).toEqual([]);
  expect(warm.warm(renderer, scene, camera(), depthKind(rook))).toBe(true); // the staged warm's step for rook
  expect(draws.at(-1)).toContain(rook); // built by the warm
  view.update(poses, camera(), 1 / 60, 'high');
  expect([rook.castShadow, pell.castShadow]).toEqual([true, false]); // (f) the next frame: rook casts; pell waits for its own step
  warm.warm(renderer, scene, camera(), depthKind(pell));
  view.update(poses, camera(), 1 / 60, 'high');
  expect([rook.castShadow, pell.castShadow]).toEqual([true, true]);
});

test("jtidy item 9b (desktop-3a): a switch down to Low or Medium turns casting off at once, with no wait; back up, a figure warmed before casts at once, warmed again by nothing", () => {
  for (const down of [LOW, MEDIUM]) {
    const view = new PeopleView();
    view.setKit(kit());
    onHigh(view);
    const rook = view.figure('rook')!.mesh, poses = [standing('rook', 0, -5)];
    view.update(poses, camera(), 1 / 60, 'high');
    expect(rook.castShadow).toBe(true);
    tell(view, down);
    view.update(poses, camera(), 1 / 60, 'high'); // the next frame: off, whatever the frame's own tier says
    expect(rook.castShadow, down.shadows).toBe(false);
    tell(view, HIGH);
    view.update(poses, camera(), 1 / 60, 'high');
    expect(rook.castShadow, down.shadows).toBe(true); // no wait: its depth stands
  }
});

test(`jtidy item 9b (desktop-3a): a warm that never settles: on High a figure near casts once DEPTH_WAIT_S (${DEPTH_WAIT_S} s) of play have passed since the switch up, counted by update's dt alone (under the pause menu update runs at dt 0, so however long it is open nothing runs out); the warning is given once a run, however many cast; a switch down starts the wait again`, () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    expect(DEPTH_WAIT_S).toBe(2);
    const view = new PeopleView();
    view.setKit(kit());
    lit(view);
    tell(view, HIGH); // up, and no warm draw ever comes
    const rook = view.figure('rook')!.mesh, pell = view.figure('pell')!.mesh;
    const poses = [standing('rook', 0, -5), standing('pell', 1, -5)];
    const play = (seconds: number): void => {
      for (let t = 0; t < seconds - 1e-9; t += 0.25) view.update(poses, camera(), 0.25, 'high');
    };
    play(1.75);
    expect([rook.castShadow, pell.castShadow, warn.mock.calls.length]).toEqual([false, false, 0]);
    // The pause menu, open for 10 s: the frames drawn under it update the view with dt 0 (the view held, Game's realDt).
    vi.useFakeTimers();
    try {
      const opened = Date.now();
      for (let i = 0; i < 40; i++) {
        vi.advanceTimersByTime(250);
        view.update(poses, camera(), 0, 'high');
      }
      expect(Date.now() - opened).toBe(10_000);
    } finally {
      vi.useRealTimers();
    }
    expect([rook.castShadow, pell.castShadow, warn.mock.calls.length]).toEqual([false, false, 0]); // nothing ran out
    play(0.25); // 2 s of play
    expect([rook.castShadow, pell.castShadow]).toEqual([true, true]); // they cast without it
    expect(warn).toHaveBeenCalledOnce(); // once, for both
    expect(String(warn.mock.calls[0][0])).toContain('people:');
    play(1);
    expect(warn).toHaveBeenCalledOnce(); // and once a run
    tell(view, LOW);
    play(0.25);
    expect(rook.castShadow).toBe(false); // down: off at once
    tell(view, HIGH);
    play(1.75);
    expect(rook.castShadow).toBe(false); // up again: the wait starts again, its depth still not built
    play(0.25);
    expect(rook.castShadow).toBe(true);
    expect(warn).toHaveBeenCalledOnce();
    expect([castsOn('high', { warmed: true }, 0), castsOn('high', { warmed: false }, 1.99), castsOn('high', { warmed: false }, 2)])
      .toEqual([true, false, true]);
    expect([castsOn('medium', { warmed: true }, 9), castsOn(null, { warmed: true }, 9)]).toEqual([false, false]);
  } finally {
    warn.mockRestore();
  }
});

test(`jtidy fix round 2 (Minor 2): the wait starts again when a kit comes, so a kit landing late on High, long after the run began, and shown before its warm (the hold's own deadline, or its fallback), casts only once DEPTH_WAIT_S of play have passed since, or once warmed`, () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const view = new PeopleView();
    lit(view);
    tell(view, HIGH); // on High from the run's start
    const poses = [standing('rook', 0, -5)];
    const play = (seconds: number): void => {
      for (let t = 0; t < seconds - 1e-9; t += 0.25) view.update(poses, camera(), 0.25, 'high');
    };
    play(30); // no kit yet: the people's load takes its time
    view.setKit(kit()); // it lands, and no warm draw has come for it
    const rook = view.figure('rook')!.mesh;
    play(0.25);
    expect(rook.castShadow).toBe(false); // it waits, as after a switch up
    play(1.5);
    expect([rook.castShadow, warn.mock.calls.length]).toEqual([false, 0]);
    play(0.25);
    expect(rook.castShadow).toBe(true); // 2 s after it came
    view.setKit(kit()); // and a kit again: its own wait
    const next = view.figure('rook')!.mesh;
    play(0.25);
    expect(next.castShadow).toBe(false);
    new ShadowWarm().warm(warmRenderer().renderer, lit(view), camera()); // its warm comes
    play(0.25);
    expect(next.castShadow).toBe(true);
  } finally {
    warn.mockRestore();
  }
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

// ---- Stage 4: dressed, proportioned, faced and blinking ---------------------------------------------------------------

afterEach(() => vi.restoreAllMocks());

/** Everyone in CAST `dist` m from the eye, spread over the view ahead, standing. */
const arc = (dist: number): NpcPose[] =>
  CAST.map((d, i) => {
    const a = (i / (CAST.length - 1) - 0.5) * 1.0;
    return standing(d.id, Math.sin(a) * dist, -Math.cos(a) * dist);
  });

/** The player's eye `back` m south of the base centre (camera()'s, moved), looking north. */
function cameraAt(back: number): THREE.PerspectiveCamera {
  const c = camera();
  c.position.z = back;
  c.updateMatrixWorld(true);
  return c;
}

const attr = (v: PeopleView, name: string) => v.faces.mesh.geometry.getAttribute(name) as THREE.InstancedBufferAttribute;
const INSTANCED = ['aSkin', 'aHair', 'aIris', 'aBlinkFade'] as const;
const bodyOf = (v: PeopleView, id: NpcId) => v.figure(id)!.mesh.material as THREE.MeshPhysicalMaterial;

/** What three's onBeforeCompile makes of a MeshPhysicalMaterial: its shaders and the uniforms it hands the program. */
function compiled(m: THREE.Material): { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> } {
  const lib = THREE.ShaderLib.physical;
  const s = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: THREE.UniformsUtils.clone(lib.uniforms) };
  m.onBeforeCompile(s as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  return s;
}
/** A body material's uniforms: the holders themselves, so a later setFaceHidden shows in them. */
const uniformsOf = (m: THREE.Material) => compiled(m).uniforms;
const faceHidden = (v: PeopleView, id: NpcId): number => uniformsOf(bodyOf(v, id)).uFaceHidden.value as number;

/** The bones the proportions scale on `id`'s figure, their scale in RIG_BONES order. */
const scales = (v: PeopleView, id: NpcId): number[] => RIG_BONES.map((b) => v.figure(id)!.root.getObjectByName(b)!.scale.x);
const PROPORTIONED = [PROPORTIONS.head, PROPORTIONS.fist, PROPORTIONS.fist];

// ---- R19: the chase camera passes through people

/**
 * A chase camera (third person's) at `x`, `y`, `z`, looking north (-z) and a little down, as the chase does: the frame's
 * camera, and its place for update's `chaseAt`.
 */
function chaseCam(x: number, y: number, z: number): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 130);
  c.position.set(x, y, z);
  c.lookAt(x, y - 0.5, z - 3);
  c.updateMatrixWorld(true);
  return c;
}

test('a frame from the chase camera leaves out a person it stands within CHASE.hidePeople of, flat, with their face, and draws them again the frame it is clear (R19)', () => {
  expect(CONFIG.CHASE.hidePeople).toBe(0.6);
  expect(HIDE_OVER_HEAD).toBe(0.3);
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  // Rook ahead of the camera, Kit beside him: both in view.
  const poses = [standing('rook', 0, -3), standing('kit', 1.5, -4)];
  const shown = (id: NpcId) => v.figure(id)!.root.visible;
  const frame = (x: number, y: number, z: number, chase = true) => {
    const cam = chaseCam(x, y, z);
    v.update(poses, cam, 1 / 60, 'high', null, chase ? cam.position : null);
  };
  frame(0, 1.9, 0);
  expect([shown('rook'), shown('kit'), v.faces.mesh.count]).toEqual([true, true, 2]);
  const rookTime = v.figure('rook')!.mixer.time;
  // The camera drawn in to 0.5 m behind Rook's axis (a wall cut the arm): Rook is not drawn, nor his face; Kit is.
  frame(0, 1.9, -2.5);
  expect([shown('rook'), shown('kit'), v.faces.mesh.count]).toEqual([false, true, 1]);
  expect(drawCost(v.figure('rook')!.root).draws).toBe(0);
  // Through him and out of the side, flat: just inside the reach and just outside it.
  frame(0.59, 1.9, -3);
  expect(shown('rook')).toBe(false);
  frame(0.61, 1.9, -3);
  expect([shown('rook'), v.faces.mesh.count]).toEqual([true, 2]);
  // Coming back into sight he steps at once on the time he missed, as anyone coming into view does (no bind pose).
  expect(v.figure('rook')!.mixer.time).toBeCloseTo(rookTime + 3 / 60, 9);
  // Straight down his axis: hidden; moving off again, drawn the next frame.
  frame(0, 1.2, -3);
  expect(shown('rook')).toBe(false);
  frame(0, 1.2, -2);
  expect(shown('rook')).toBe(true);
});

test('the chase camera hides a person only up to HIDE_OVER_HEAD over their head top: 0.9 m over a head leaves them drawn (R19)', () => {
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  const rook = standing('rook', 0, -3), top = CONFIG.CHASE.headTop;
  const shownFrom = (y: number): boolean => {
    const cam = chaseCam(0.2, y, -3);
    v.update([rook], cam, 1 / 60, 'high', null, cam.position);
    return v.figure('rook')!.root.visible;
  };
  expect(shownFrom(top + HIDE_OVER_HEAD)).toBe(false);
  expect(shownFrom(top)).toBe(false);
  expect(shownFrom(0.5)).toBe(false);
  expect(shownFrom(top + HIDE_OVER_HEAD + 0.01)).toBe(true);
  expect(shownFrom(top + 0.9)).toBe(true); // the chase at full arm: 2.65 m up, 0.9 m over a 1.75 m head
});

test('the height bound follows the person\'s pose: a sitter\'s head top is lower, a lier\'s lower still (R19, round 4)', () => {
  expect(HEAD_TOP).toEqual({ stand: CONFIG.CHASE.headTop, sit: 1.54, lie: 0.41 });
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  // Sitting by the fire (motionFor: 'sit'), lying hurt ('lie'), and standing, each with the chase camera 0.2 m off their axis.
  const sitter = standing('rook', 0, -3, { activity: 'fire' }), lier = standing('rook', 0, -3, { activity: 'hurt' });
  const shownFrom = (pose: NpcPose, y: number): boolean => {
    const cam = chaseCam(0.2, y, -3);
    v.update([pose], cam, 1 / 60, 'high', null, cam.position);
    return v.figure('rook')!.root.visible;
  };
  expect(motionFor(sitter)).toBe('sit');
  expect(motionFor(lier)).toBe('lie');
  // Seated: a camera at 1.9 m is over the sitter's head by more than HIDE_OVER_HEAD (1.54 + 0.3 = 1.84), so they are
  // drawn; at 1.5 m it is inside them, so they are not. Standing, 1.9 m is inside the head: not drawn.
  expect(shownFrom(sitter, 1.9)).toBe(true);
  expect(shownFrom(sitter, 1.5)).toBe(false);
  expect(shownFrom(sitter, HEAD_TOP.sit + HIDE_OVER_HEAD)).toBe(false);
  expect(shownFrom(sitter, HEAD_TOP.sit + HIDE_OVER_HEAD + 0.01)).toBe(true);
  expect(shownFrom(standing('rook', 0, -3), 1.9)).toBe(false);
  // Lying: drawn from 0.8 m up, not from 0.5 m.
  expect(shownFrom(lier, HEAD_TOP.lie + HIDE_OVER_HEAD + 0.01)).toBe(true);
  expect(shownFrom(lier, 0.8)).toBe(true);
  expect(shownFrom(lier, 0.5)).toBe(false);
  // A scene's own say counts as the pose: a staged sitter (motion 'sit') is a sitter.
  expect(shownFrom({ ...standing('rook', 0, -3), motion: 'sit' } as NpcPose, 1.9)).toBe(true);
});

test('a first-person frame passes no chase place: with the eye inside a person they are drawn, face and all, as ever (R19)', () => {
  const v = new PeopleView(), twin = new PeopleView();
  v.setKit(kit([], { rig: true }));
  twin.setKit(kit([], { rig: true }));
  const rook = standing('rook', 0, -3);
  for (const [x, z] of [[0, -3], [0.2, -3.1], [0, -2.5]] as const) {
    const eye = camera();
    eye.position.set(x, CONFIG.PLAYER.eye, z);
    eye.updateMatrixWorld(true);
    v.update([rook], eye, 1 / 60, 'high', null, null);
    twin.update([rook], eye, 1 / 60, 'high'); // today's call, as first person makes it
    expect(v.figure('rook')!.root.visible, `${x}, ${z}`).toBe(true);
    expect(v.faces.mesh.count).toBe(twin.faces.mesh.count);
    expect(v.faces.mesh.count).toBe(1);
    expect(Array.from(v.faces.mesh.instanceMatrix.array)).toEqual(Array.from(twin.faces.mesh.instanceMatrix.array));
  }
});

test('the chase camera\'s pass makes nothing per frame either (R19)', () => {
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  const poses = arc(3), cam = chaseCam(0, 1.9, 0);
  v.update(poses, cam, 1 / 60, 'high', null, cam.position);
  const spies = [vi.spyOn(THREE.Vector3.prototype, 'clone'), vi.spyOn(THREE.Matrix4.prototype, 'clone'), vi.spyOn(Math, 'random')];
  for (let k = 0; k < 60; k++) {
    cam.position.set(Math.sin(k) * 0.5, 1.9, -3 + Math.cos(k) * 0.5); // through the arc's middle and out
    cam.updateMatrixWorld(true);
    v.update(poses, cam, 1 / 60, 'high', null, cam.position);
  }
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
});

test('the face layer is there before any kit, and setKit keeps it and its material', () => {
  const v = new PeopleView();
  const { mesh } = v.faces, mat = mesh.material;
  expect(mesh.parent).toBe(v);
  expect(mesh.count).toBe(0);
  v.setKit(kit([], { rig: true }));
  v.setKit(kit([], { rig: true }));
  expect(v.faces.mesh).toBe(mesh);
  expect(mesh.material).toBe(mat);
  expect(mesh.parent).toBe(v);
});

test('nineteen people near cost nineteen draws and one for their faces; far, nineteen', () => {
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  onHigh(v);
  v.update(arc(3), camera(), 1 / 60, 'high');
  expect(CAST.every((d) => v.figure(d.id)!.root.visible)).toBe(true);
  expect(v.faces.mesh.count).toBe(CAST.length);
  // Every one of them is within draw.shadow, and the cap is the whole cast, so all of them cast; the faces cast nothing.
  expect(drawCost(v)).toMatchObject({ draws: CAST.length + 1, casting: CAST.length });
  v.update(arc(40), camera(), 1 / 60, 'high');
  expect(CAST.every((d) => v.figure(d.id)!.root.visible)).toBe(true);
  expect(v.faces.mesh.count).toBe(0);
  expect(drawCost(v)).toMatchObject({ draws: CAST.length, casting: 0 });
});

test('bodies without a Head have no face and no scales', () => {
  const v = new PeopleView();
  v.setKit(kit());
  v.update(arc(3), camera(), 1 / 60, 'high');
  expect(v.faces.mesh.count).toBe(0);
  expect(drawCost(v).draws).toBe(CAST.length);
  for (const d of CAST) expect(faceHidden(v, d.id)).toBe(0);
});

test("the face distance is People detail's, told or by tier", () => {
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  /** Rook alone, `dist` m out: his face's fade, 0 with no face put. */
  const fadeAt = (dist: number, tier: Tier): number => {
    v.update([standing('rook', 0, -dist)], camera(), 1 / 60, tier);
    return v.faces.mesh.count === 0 ? 0 : attr(v, 'aBlinkFade').getY(0);
  };
  // Before any graphics values: the tier's distance (Low 8, Medium 15, High 25).
  expect(fadeAt(7.5, 'low')).toBe(0.5);
  expect(fadeAt(7.5, 'high')).toBe(1);
  expect(fadeAt(14.5, 'medium')).toBe(0.5);
  expect(fadeAt(8, 'low')).toBe(0);
  // Told, the values' People detail wins over the tier.
  tell(v, LOW);
  expect(fadeAt(7.5, 'high')).toBe(0.5);
  tell(v, HIGH);
  expect(fadeAt(24.5, 'low')).toBe(0.5);
  expect(fadeAt(25, 'low')).toBe(0);
  expect(fadeAt(20, 'low')).toBe(1);
});

test('a hard cut from far to near shows the face on its first frame (Review Focus 1)', () => {
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  const rook = standing('rook', 0, -3);
  v.update([rook], cameraAt(57), 1 / 60, 'high'); // 60 m off: drawn, slow, no face
  expect(v.figure('rook')!.root.visible).toBe(true);
  expect(v.faces.mesh.count).toBe(0);
  expect(faceHidden(v, 'rook')).toBe(0);
  v.update([rook], cameraAt(-1), 1 / 60, 'high'); // the cut: 2 m off
  expect(v.faces.mesh.count).toBe(1);
  expect(attr(v, 'aBlinkFade').getY(0)).toBe(1);
  expect(faceHidden(v, 'rook')).toBe(1);
});

test("the model's features hide only while the face is fully in", () => {
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  const at = (dist: number): [number, number] => {
    v.update([standing('rook', 0, -dist)], camera(), 1 / 60, 'high');
    return [v.faces.mesh.count === 0 ? 0 : attr(v, 'aBlinkFade').getY(0), faceHidden(v, 'rook')];
  };
  expect(at(10)).toEqual([1, 1]);
  expect(at(24)).toEqual([1, 1]);
  expect(at(24.5)).toEqual([0.5, 0]);
  expect(at(24.999)[1]).toBe(0);
  expect(at(30)).toEqual([0, 0]);
  expect(at(10)).toEqual([1, 1]); // and back, from the camera alone
});

test('heads and fists are scaled after every mixer step, full, slow and coming into sight', () => {
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  const cam = camera();
  // On Low, 10 m is full and 30 m slow (draw.animate.low 20); Bram stands behind the eye.
  const near = standing('rook', 0, -10), far = standing('pell', 1, -30), behind = standing('bram', 0, 10);
  const stepped = new Map<NpcId, number>();
  for (const id of ['rook', 'pell', 'bram'] as const) {
    const mixer = v.figure(id)!.mixer, step = mixer.update.bind(mixer);
    vi.spyOn(mixer, 'update').mockImplementation((dt: number) => {
      const out = step(dt);
      for (const x of scales(v, id)) expect(x).toBeGreaterThanOrEqual(1); // the clip has just set them, as a pack clip may
      stepped.set(id, (stepped.get(id) ?? 0) + 1);
      return out;
    });
  }
  const frames = 4 * DRAW.slowEvery;
  for (let k = 0; k < frames; k++) {
    v.update([near, far, behind], cam, 1 / 60, 'low');
    expect(scales(v, 'rook')).toEqual(PROPORTIONED);
    expect(scales(v, 'pell')).toEqual(PROPORTIONED); // stepped this frame or not: nothing else writes them
  }
  expect(stepped.get('rook')).toBe(frames);
  // The slow one steps at first sight (the view's first update) and on every slowEvery-th frame by its place in CAST.
  const pell = CAST.findIndex((d) => d.id === 'pell');
  const slowSteps = Array.from({ length: frames }, (_, k) => k + 1).filter((f) => f === 1 || (f + pell) % DRAW.slowEvery === 0).length;
  expect(stepped.get('pell')).toBe(slowSteps);
  expect(slowSteps).toBeLessThan(frames);
  expect(stepped.has('bram')).toBe(false);
  expect(scales(v, 'bram')).toEqual([1, 1, 1]);
  // Bram comes into sight: he steps at once, and is scaled in that same update.
  v.update([near, far, standing('bram', -1, -10)], cam, 1 / 60, 'low');
  expect(stepped.get('bram')).toBe(1);
  expect(scales(v, 'bram')).toEqual(PROPORTIONED);
});

test('only the current partner opens their mouth, and idle eyes settle between glances', () => {
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  const cam = camera(), poses = [standing('rook', 0, -2), standing('pell', 0.5, -3)];
  v.update(poses, cam, 1 / 60, 'high', { id: 'rook', x: 0, z: 0, y: 1.6, opening: 0.8 });
  const a = v.faces.mesh.geometry.getAttribute('aExpression');
  expect(a.getZ(0)).toBeCloseTo(0.8);
  expect(a.getZ(1)).toBe(0);
  const glances = new Set<number>();
  for (let i = 0; i < 300; i++) {
    v.update(poses, cam, 1 / 30, 'high');
    expect(a.getZ(0)).toBe(0);
    glances.add(a.getX(0));
    expect(Math.abs(a.getX(0))).toBeLessThanOrEqual(0.01);
  }
  expect(glances.has(0)).toBe(true);
  expect(glances.size).toBeGreaterThan(3);
});

test('the direct blend into and out of a settled bed keeps the whole boot above its support', () => {
  const view = new PeopleView(), cam = camera(), actual = loadKit();
  view.setKit(actual);
  const hero = view.figure('rook')!, mesh = hero.mesh, parts = mesh.geometry.getAttribute('part');
  const leather = actual.bodies.get(npcDef('rook').body)!.parts.indexOf('Leather');
  const boots = Array.from({ length: parts.count }, (_, i) => i).filter(i => parts.getX(i) === leather);
  expect(boots.length).toBeGreaterThan(0);
  const awake = standing('rook', 0, -3);
  const asleep = standing('rook', 0, -3, { onStage: false, asleep: true, lift: .34, activity: 'sleep' });
  const v = new THREE.Vector3();
  for (const pose of [awake, asleep, awake]) {
    let lowest = Infinity;
    for (let frame = 0; frame < 24; frame++) {
      view.update([pose], cam, 1 / 60, 'high');
      view.updateMatrixWorld(true);
      expect(hero.root.visible).toBe(true);
      for (const i of boots) {
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
        lowest = Math.min(lowest, v.y - (pose.lift ?? 0));
      }
    }
    expect(view.clipOf('rook')).toBe(actual.clips.get(pose.asleep ? 'lie' : 'idle'));
    expect(lowest).toBeGreaterThan(-.002);
    expect(lowest).toBeLessThan(.012);
  }
  view.dispose();
});

test('a sleeper keeps both eyes closed until waking, even if still lying down', () => {
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  const cam = camera(), bed = standing('rook', 0, -2, { onStage: false, asleep: true, activity: 'sleep' });
  const blink = attr(v, 'aBlinkFade'), gaze = attr(v, 'aExpression');
  for (let i = 0; i < 180; i++) {
    v.update([bed], cam, 1 / 30, 'high');
    expect(v.faces.mesh.count).toBe(1);
    expect(blink.getX(0)).toBe(1);
    expect(gaze.getX(0)).toBe(0);
  }
  const awake = standing('rook', 0, -2, { activity: 'hurt' });
  let eyesOpen = false;
  for (let i = 0; i < 30; i++) {
    v.update([awake], cam, 1 / 30, 'high');
    if (blink.getX(0) === 0) eyesOpen = true;
  }
  expect(eyesOpen).toBe(true);
});

test("the blink is the person's, on the view's own seconds", () => {
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  const cam = camera(), seed = blinkSeed('rook');
  // A walker who has not moved holds its step (time stands still), and blinks all the same.
  const rook = standing('rook', 0, -3, { gait: 'walk' });
  v.update([rook], cam, 0, 'high');
  const held = v.figure('rook')!.mixer.time;
  let seconds = 0, shut = 0;
  const dts = [0.0137, 0.021, 0.0083, 1 / 60, 0.033];
  for (let k = 0; k < 900; k++) {
    const dt = dts[k % dts.length];
    seconds += dt;
    v.update([rook], cam, dt, 'high');
    const want = Math.fround(blinkAmount(seed, seconds));
    expect(attr(v, 'aBlinkFade').getX(0)).toBe(want);
    if (want > 0) shut++;
  }
  expect(seconds).toBeGreaterThan(12); // two blinks at least: they start 2 to 6 s apart
  expect(shut).toBeGreaterThan(0);
  expect(v.figure('rook')!.mixer.time).toBe(held);
});

test("every person wears the attire set's shared maps, and one program", () => {
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  const attire = sessionSurfaces().layers('attire');
  const texts = new Set<string>();
  for (const d of CAST) {
    const m = bodyOf(v, d.id), s = compiled(m);
    expect(m.customProgramCacheKey()).toBe(BODY_PROGRAM);
    expect(s.uniforms.uAttireMap).toBe(attire.map);
    expect(s.uniforms.uAttireNormal).toBe(attire.normalMap);
    expect(s.uniforms.uAttireRough).toBe(attire.roughnessMap);
    texts.add(`${s.vertexShader}\n${s.fragmentShader}`);
  }
  expect(texts.size).toBe(1);
  // Role i reads the attire set's layer i: each role that reads a layer reads the one of its name.
  const layerOf = { skin: 'skin', hair: 'hair', shirt: 'weave', trousers: 'twill', accent: 'leather' } as const;
  for (const [role, layer] of Object.entries(layerOf)) expect(ATTIRE_LAYERS[ROLE_INDEX[role as keyof typeof layerOf]], role).toBe(layer);
  // and the arrays hold the layers in ATTIRE_LAYERS's order: layer i stands in at that layer's own means.
  const own = (PEOPLE_SETS.attire as TexelSet).layerStandIns!, data = attire.map.value.image.data as Uint8Array;
  ATTIRE_LAYERS.forEach((_, i) => expect([...data.slice(4 * i, 4 * i + 3)]).toEqual([...own[i].flat]));
});

test("dispose frees the people's materials and the face layer; setKit frees only the people's", async () => {
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  const attire = sessionSurfaces().layers('attire');
  const freed = new Set<THREE.Material>();
  const watch = (): THREE.Material[] => CAST.map((d) => {
    const m = bodyOf(v, d.id);
    m.addEventListener('dispose', () => freed.add(m));
    return m;
  });
  let faceMaterial = 0, faceGeometry = 0, arrays = 0;
  (v.faces.mesh.material as THREE.Material).addEventListener('dispose', () => faceMaterial++);
  v.faces.mesh.geometry.addEventListener('dispose', () => faceGeometry++);
  for (const h of [attire.map, attire.normalMap, attire.roughnessMap]) h.value.addEventListener('dispose', () => arrays++);

  // A new kit: the old figures come off at once and are freed when its compile settles, not before.
  const first = watch(), firstRoots = CAST.map((d) => v.figure(d.id)!.root);
  let compile!: () => void;
  const compiled = new Promise<void>((done) => (compile = done));
  v.setKit(kit([], { rig: true }));
  v.holdUntil(compiled);
  expect(firstRoots.some((r) => r.parent !== null)).toBe(false);
  v.update(arc(3), camera(), 1 / 60, 'high');
  expect(freed.size).toBe(0);
  compile();
  await compiled;
  expect(first.every((m) => freed.has(m))).toBe(true);
  // With no hold, a replaced kit's figures go at the second update: the first draws the new ones, so the program stays.
  const second = watch();
  v.setKit(kit([], { rig: true }));
  expect(second.some((m) => freed.has(m))).toBe(false);
  v.update(arc(3), camera(), 1 / 60, 'high');
  expect(second.some((m) => freed.has(m))).toBe(false);
  v.update(arc(3), camera(), 1 / 60, 'high');
  expect(second.every((m) => freed.has(m))).toBe(true);
  expect([faceMaterial, faceGeometry]).toEqual([0, 0]);

  const third = watch();
  v.dispose();
  expect(third.every((m) => freed.has(m))).toBe(true);
  expect([faceMaterial, faceGeometry]).toEqual([1, 1]);
  expect(v.children).toHaveLength(0);
  expect(arrays).toBe(0); // the attire arrays are the session's
});

/** `fn`'s text as it runs, its comments taken out. */
const codeOf = (fn: unknown): string => String(fn).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
/** What makes an object in a method's own text: a spy cannot see `new` or a literal, so the text is read for them. */
const ALLOCATES: readonly (readonly [string, RegExp])[] = [
  ['new', /\bnew\s/],
  ['an array literal', /(?:^|[=(,:?[!&|]|\breturn|\bconst|\blet)\s*\[/m],
  ['an object literal', /(?:[=(,:?[]|\breturn)\s*\{/],
  ['a closure', /=>|\bfunction\b/],
  ['a spread', /\.\.\./],
  ['a template string', /`/],
  ['an iterator', /\bfor\s*\([^;)]*\bof\b/],
  ['an allocating call', /\.(?:map|filter|slice|concat|forEach|reduce|flat|flatMap|entries|keys|values|sort)\(|\bArray\.from\b|\bObject\.(?:keys|values|entries|assign)\b/],
];

test('update makes nothing per frame', () => {
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  const poses = arc(3), cam = camera();
  v.update(poses, cam, 1 / 60, 'high'); // first sight
  const held = [v.faces.mesh.instanceMatrix.array, ...INSTANCED.map((n) => attr(v, n).array)];
  // What it calls: no three object cloned, no random number.
  const spies = [
    vi.spyOn(THREE.Matrix4.prototype, 'clone'), vi.spyOn(THREE.Color.prototype, 'clone'), vi.spyOn(THREE.Vector3.prototype, 'clone'),
    vi.spyOn(THREE.Quaternion.prototype, 'clone'), vi.spyOn(Math, 'random'),
  ];
  for (let k = 0; k < 100; k++) v.update(poses, cam, 1 / 60, 'high');
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  expect(v.faces.mesh.count).toBe(CAST.length);
  held.forEach((a, i) => expect([v.faces.mesh.instanceMatrix.array, ...INSTANCED.map((n) => attr(v, n).array)][i]).toBe(a));
  // What it does itself, in every method a frame runs: nothing made, by `new`, a literal, a closure or a copy.
  const proto = PeopleView.prototype as unknown as Record<string, unknown>;
  for (const name of ['update', 'rank', 'shadowsAndFaces', 'hide', 'turn', 'stride']) {
    const text = codeOf(proto[name]);
    expect(text.length, name).toBeGreaterThan(20);
    for (const [what, re] of ALLOCATES) expect(re.test(text), `${name} makes ${what}`).toBe(false);
  }
});

test('the reading for what makes an object finds each kind in a method', () => {
  const finds = (body: string): string[] => ALLOCATES.filter(([, re]) => re.test(codeOf(`m(a) { ${body} }`))).map(([what]) => what);
  expect(finds('const v = new THREE.Vector3();')).toEqual(['new']);
  expect(finds('const x = [a.dist];')).toEqual(['an array literal']);
  expect(finds('g([a]);')).toEqual(['an array literal']);
  expect(finds('this.put({ at: a });')).toEqual(['an object literal']);
  expect(finds('a.list.forEach((f) => f.go());')).toEqual(['a closure', 'an allocating call']);
  expect(finds('g(...a);')).toEqual(['a spread']);
  expect(finds('g(`${a}`);')).toEqual(['a template string']);
  expect(finds('for (const f of a) f.go();')).toEqual(['an iterator']);
  // What makes nothing: index reads and writes, destructuring an object, a loop by index, comments.
  expect(finds('const { head } = a.face; a.r[a.n++] = a.l[0]; for (let i = 0; i < a.n; i++) if (a.l[i]) g(a.l[i]); // [new] {x}')).toEqual([]);
});

test('a setKit and dispose leave no figure in the ranking', () => {
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  v.update(arc(3), camera(), 1 / 60, 'high');
  const ranked = (v as unknown as { ranked: unknown[] }).ranked;
  expect(ranked.filter((f) => f !== null)).toHaveLength(CAST.length);
  v.setKit(kit([], { rig: true }));
  expect(ranked.every((f) => f === null)).toBe(true);
  v.update(arc(3), camera(), 1 / 60, 'high');
  expect(ranked.filter((f) => f !== null)).toHaveLength(CAST.length);
  v.dispose();
  expect(ranked.every((f) => f === null)).toBe(true);
});

test("figures and faces stay hidden until the kit's compile settles (ruling (a))", async () => {
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  const rook = [standing('rook', 0, -3)];
  let compile!: () => void;
  const compiled = new Promise<void>((done) => (compile = done));
  v.holdUntil(compiled);
  v.update(rook, camera(), 1 / 60, 'high');
  expect(v.figure('rook')!.root.visible).toBe(false);
  expect(v.faces.mesh.count).toBe(0);
  expect(v.mixersStepped).toBe(0);
  compile();
  await compiled;
  v.update(rook, camera(), 1 / 60, 'high');
  expect(v.figure('rook')!.root.visible).toBe(true);
  expect(v.faces.mesh.count).toBe(1);
  // A later hold takes over: the earlier one settling (here, failing) does not let anyone show; a failed compile, the
  // latest, still lets them.
  let fail!: (e: Error) => void, pass!: () => void;
  const stale = new Promise<void>((_, no) => (fail = no)), latest = new Promise<void>((_, no) => (pass = () => no(new Error('compile'))));
  v.holdUntil(stale);
  v.holdUntil(latest);
  fail(new Error('stale'));
  await stale.catch(() => {});
  v.update(rook, camera(), 1 / 60, 'high');
  expect([v.figure('rook')!.root.visible, v.faces.mesh.count]).toEqual([false, 0]);
  pass();
  await latest.catch(() => {});
  v.update(rook, camera(), 1 / 60, 'high');
  expect([v.figure('rook')!.root.visible, v.faces.mesh.count]).toEqual([true, 1]);
});

/**
 * three 0.187's own WebGLRenderer on the fake GL (fakeGl), its shader checks off: enough for three's compile and render
 * to choose, key and build programs in Node, though nothing is drawn. `programs` are the keys it has built so far.
 */
function threeOnFakeGl() {
  const { gl, methods } = fakeGl(() => null, () => 0);
  methods.getContextAttributes = () => ({ alpha: false, antialias: false, depth: true, stencil: false, premultipliedAlpha: true });
  methods.getShaderPrecisionFormat = () => ({ precision: 23, rangeMin: 127, rangeMax: 127 });
  methods.getExtension = () => null;
  for (const make of ['createProgram', 'createShader', 'createBuffer', 'createVertexArray']) methods[make] = () => ({});
  const canvas = { addEventListener() {}, removeEventListener() {}, width: 300, height: 150, style: {} };
  const renderer = new THREE.WebGLRenderer({ canvas: canvas as unknown as HTMLCanvasElement, context: gl });
  renderer.debug.checkShaderErrors = false;
  return { renderer, programs: () => (renderer.info.programs ?? []).map((p) => p.cacheKey) };
}

test("the face program is built by the kit's compile, under the hold, with the empty face layer hidden; an empty layer is never drawn", async () => {
  const { renderer, programs } = threeOnFakeGl();
  const scene = new THREE.Scene(), cam = camera(), v = new PeopleView();
  scene.add(v);
  v.setKit(kit([], { rig: true }));
  let settle!: () => void;
  const compiled = new Promise<void>((done) => (settle = done));
  v.holdUntil(compiled);
  const rook = [standing('rook', 0, -3)];
  v.update(rook, cam, 1 / 60, 'high'); // held: no face
  expect([v.faces.mesh.count, v.faces.mesh.visible]).toEqual([0, false]);
  // The kit's compile (Game.compileAll, through the Finish, is three's compileAsync, which runs three's compile) builds
  // the face program though the layer is hidden: three's compile visits every mesh, shown or not.
  const keyed = (key: string) => programs().filter((k) => k.split(',').at(-1) === key);
  expect(keyed(FACE_PROGRAM)).toEqual([]);
  renderer.compile(scene, cam);
  expect(keyed(FACE_PROGRAM)).toHaveLength(1);
  expect(keyed(BODY_PROGRAM)).toHaveLength(1);
  // An empty layer is passed by: three calls a mesh's onBeforeRender just before its draw's setProgram.
  const drawn = vi.fn();
  v.faces.mesh.onBeforeRender = drawn;
  renderer.render(scene, cam);
  expect(drawn).not.toHaveBeenCalled();
  settle();
  await compiled;
  v.update(rook, cam, 1 / 60, 'high');
  expect([v.faces.mesh.count, v.faces.mesh.visible]).toEqual([1, true]);
  // Once a face is put the layer is drawn, on the program the compile built: no other face program is made at the draw.
  renderer.render(scene, cam);
  expect(drawn).toHaveBeenCalledTimes(1);
  expect(keyed(FACE_PROGRAM)).toHaveLength(1);
  v.dispose();
  renderer.dispose();
});

test("faces go on nearest first, each at its head as posed this frame", () => {
  const k = kit([], { rig: true });
  const v = new PeopleView();
  v.setKit(k);
  const anchorOf = (id: NpcId) => faceAnchor(v.figure(id)!.mesh, k.bodies.get(npcDef(id).body)!)!;
  /** Where `id`'s face should be now: their head's world matrix, brought up to date here, times their anchor. */
  const faceOf = (id: NpcId) => {
    const root = v.figure(id)!.root;
    root.updateMatrixWorld(true);
    return root.getObjectByName('Head')!.matrixWorld.clone().multiply(anchorOf(id));
  };
  const instance = (i: number) => new THREE.Matrix4().fromArray(v.faces.mesh.instanceMatrix.array, 16 * i);
  /** The instance matrices are float32: equal to that. */
  const same = (a: THREE.Matrix4, b: THREE.Matrix4): boolean => a.elements.every((x, i) => Math.abs(x - b.elements[i]) <= 1e-6 * Math.max(1, Math.abs(x)));
  const poses = [standing('rook', 0, -5), standing('pell', 1, -3), standing('mara', -1, -4)];
  v.update(poses, camera(), 1 / 60, 'high');
  expect(v.faces.mesh.count).toBe(3);
  // Nearest first: Pell (3.2 m), Mara (4.1 m), Rook (5 m).
  (['pell', 'mara', 'rook'] as const).forEach((id, i) => expect(same(instance(i), faceOf(id)), id).toBe(true));
  // Rook steps a metre east and turns: his face goes with him in the same update, not a frame late.
  const was = new THREE.Vector3().setFromMatrixPosition(instance(2));
  poses[0] = standing('rook', 1, -5, { yaw: 0.7 });
  v.update(poses, camera(), 1 / 60, 'high');
  const now = instance(2);
  expect(same(now, faceOf('rook'))).toBe(true);
  expect(new THREE.Vector3().setFromMatrixPosition(now).x - was.x).toBeGreaterThan(0.5);
});

test('the shadow cap is the whole cast (stage 4 Task 11): it never binds, so nobody swaps a shadow in a crowd', () => {
  expect(SHADOW_CASTERS).toBe(CAST.length);
  const v = new PeopleView();
  v.setKit(kit());
  onHigh(v);
  const ids = CAST.map((d) => d.id);
  // Everyone on one spot 5 m out, and then the last by id a metre nearer: everyone casts both times.
  const poses = ids.map((id) => standing(id, 0, -5));
  v.update(poses, camera(), 1 / 60, 'high');
  expect(ids.filter((id) => v.figure(id)!.mesh.castShadow)).toEqual(ids);
  v.update(poses.map((p, i) => (i === ids.length - 1 ? standing(p.id, 0, -4) : p)), camera(), 1 / 60, 'high');
  expect(ids.filter((id) => v.figure(id)!.mesh.castShadow)).toEqual(ids);
});

// The ranking is the lever (SHADOW_CASTERS' take-back): proved at 12, Task 10's cap.
test.each([12])('on High, with the cap at %i, the nearest cast a shadow, ties by id', (cap) => {
  const v = new PeopleView(cap);
  v.setKit(kit());
  onHigh(v);
  const ids = CAST.map((d) => d.id), byId = [...ids].sort();
  const casting = () => ids.filter((id) => v.figure(id)!.mesh.castShadow).sort();
  // Everyone on one spot 5 m out: all as near, so the ids decide.
  const poses = ids.map((id) => standing(id, 0, -5));
  v.update(poses, camera(), 1 / 60, 'high');
  expect(casting()).toEqual(byId.slice(0, cap));
  // The last by id steps a metre nearer: now the nearest, they cast, and the cap-th by id no longer does.
  const last = byId.at(-1)!;
  v.update(poses.map((p) => (p.id === last ? standing(last, 0, -4) : p)), camera(), 1 / 60, 'high');
  expect(casting()).toEqual([...byId.slice(0, cap - 1), last].sort());
  // Beyond draw.shadow nobody casts, nor anyone off High.
  v.update(ids.map((id) => standing(id, 0, -(DRAW.shadow + 1))), camera(), 1 / 60, 'high');
  expect(casting()).toEqual([]);
  tell(v, MEDIUM);
  v.update(poses, camera(), 1 / 60, 'medium');
  expect(casting()).toEqual([]);
});

test("the face layer's vertex shader sinks the pupil as the lid shuts (PUPIL_SINK), and only the pupil", () => {
  // Task 8 pins PUPIL_SINK through a CPU mirror of the vertex stage; this pins the shader's own line, so deleting it fails.
  const v = new PeopleView();
  const { vertexShader } = compiled(v.faces.mesh.material as THREE.Material);
  expect(vertexShader).toContain('transformed.z -= aBlinkFade.x * FACE_SINK[ faceKindAt ];');
  // The iris is not sunk: it stands only about 0.004 proud of the eye's white, so sunk with the pupil it would go behind
  // the white's front, and the white would show through it as the lid comes down.
  const sink = FACE_KIND_LOOK.map((_, k) => (k === FACE_KIND.pupil ? PUPIL_SINK : 0));
  expect(sink.filter((x) => x > 0)).toEqual([PUPIL_SINK]);
  expect(vertexShader).toContain(`const float FACE_SINK[ ${sink.length} ] = float[ ${sink.length} ]( ${sink.map((x) => (x === 0 ? '0.0' : String(x))).join(', ')} );`);
});

test('FACES_BY_TIER is the face distance on each tier, Low under Medium under High', () => {
  expect(FACES_BY_TIER).toEqual({ low: 8, medium: 15, high: 25 });
});

test("a figure's shadow folds its face with its colour pass, frame after frame, with nothing new made", () => {
  const v = new PeopleView();
  v.setKit(kit([], { rig: true }));
  const depth = v.figure('rook')!.mesh.customDepthMaterial as THREE.MeshDepthMaterial;
  expect(depth).toBeInstanceOf(THREE.MeshDepthMaterial);
  expect(depth.customProgramCacheKey()).toBe(BODY_DEPTH_PROGRAM);
  const lib = THREE.ShaderLib.depth;
  const sh = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: THREE.UniformsUtils.clone(lib.uniforms) };
  depth.onBeforeCompile(sh as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  const version = depth.version, seen: number[] = [];
  for (let k = 0; k < 40; k++) {
    v.update([standing('rook', 0, k % 4 < 2 ? -10 : -30)], camera(), 1 / 60, 'high'); // the face in, then out
    expect(v.figure('rook')!.mesh.customDepthMaterial).toBe(depth);
    expect(sh.uniforms.uFaceHidden.value).toBe(faceHidden(v, 'rook'));
    seen.push(sh.uniforms.uFaceHidden.value as number);
  }
  expect(new Set(seen)).toEqual(new Set([0, 1]));
  expect(depth.version).toBe(version); // a uniform each time: no program, no needsUpdate
  // A new kit retires the figure: its depth material is freed with it, at the second update, once.
  let freed = 0;
  depth.addEventListener('dispose', () => freed++);
  v.setKit(kit([], { rig: true }));
  v.update([], camera(), 1 / 60, 'high');
  v.update([], camera(), 1 / 60, 'high');
  v.update([], camera(), 1 / 60, 'high');
  expect(freed).toBe(1);
  expect(v.figure('rook')!.mesh.customDepthMaterial).not.toBe(depth);
  v.dispose();
});

test('idle phases vary by day and person, while staged people, dialogue and unnamed stand-ins take precedence', () => {
  const phases = (day: number) => {
    const view = new PeopleView(), cam = camera(), k = kit([], {rig: true});
    view.setKit(k);
    view.day = day;
    const pair = [standing('tamsin', .4, -3, {activity: 'eat'}), standing('tove', -.4, -3, {activity: 'eat'})];
    view.update(pair, cam, .1, 'high');
    const offsets = pair.map(p => view.figure(p.id)!.mixer.clipAction(k.clips.get('idle')!).time);
    const work = standing('tamsin', .4, -3, {activity: 'work', task:'bench', action: 'stir', place: 'cookhouse', since: 1});
    const hand = view.hands[CAST.findIndex(n => n.id === 'tamsin')];
    view.faceless.add(work.id);
    view.update([work], cam, .1, 'high');
    expect(hand.pose).toBeNull();
    expect(view.clipOf(work.id)).toBe(k.clips.get('idle'));
    view.faceless.clear();
    view.update([work], cam, .1, 'high', {id: work.id, x: 0, z: 0});
    expect(hand.pose).toBeNull();
    view.update([{...work, staged:true, motion:'sit'}], cam, .1, 'high');
    expect(hand.pose).toBeNull();
    view.update([work], cam, .1, 'high');
    expect(hand.pose?.action).toBe('stir');
    view.update([{...work, z:-100}], cam, .1, 'low');
    expect(hand.pose).toBeNull();
    view.update([work], cam, .1, 'high');
    expect(hand.pose?.action).toBe('stir');
    view.dispose();
    return offsets;
  };
  const today = phases(2);
  expect(today[0]).not.toBeCloseTo(today[1]);
  expect(phases(2)).toEqual(today);
  expect(phases(3)).not.toEqual(today);
});
