import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_PROPS, WALKIN_HOUSES, roomAt, toWorld } from '../../src/core/baseLayout';
import { TOWER_CEILING } from '../../src/core/houseForm';
import { roomItems } from '../../src/core/houseRooms';
import { placeSpot } from '../../src/people/places';
import { carriedByPlayer, heldByPerson, heldByPlayer } from '../../src/people/held';
import { BODY_IDS } from '../../src/people/bodies';
import { CAST, type NpcId } from '../../src/people/cast';
import type { NpcPose } from '../../src/people/routine';
import type { TaskId } from '../../src/people/tasks';
import { PROPORTIONS, prepareBody, type CharacterKit, type Motion } from '../../src/render/characters';
import { awareIn, makeAware, type Aware } from '../../src/render/gfx/aware';
import { MainWarm } from '../../src/render/gfx/mainWarm';
import { presetValues } from '../../src/render/gfx/settings';
import { ShadowWarm } from '../../src/render/gfx/shadowWarm';
import { BELL_ROPE, CARRY_AT, GRIP, HAND, HeldThings, SHOULDER_OUT, SHOULDER_TOP, gripMatrix, planeGeometry, ropeGeometry } from '../../src/render/held';
import { PeopleView, type PersonHand } from '../../src/render/people';
import { PlayerFigure, type PlayerWork } from '../../src/render/playerFigure';
import { ATLAS_GRID, PROP_IDS, ROPE_CELL, TOOL_IDS, decodeProps, isTool, type PropId, type Props, type ToolId } from '../../src/render/propsFile';
import { PropsAtlas } from '../../src/render/propsLoad';
import { createScene } from '../../src/render/scene';
import { codeOnly } from '../codeOnly';
import { HIGH, LOW, drawCost, tell } from './drawCost';
import { fakeRenderer } from './fakeRenderer';
import { synthBody } from './synthBody';

// The tools in hand: one BatchedMesh for every hand, an instance a hand and one for the bell rope, each frame put at its
// fist. A tool shows only on a figure drawn and fully animated, standing at the step of work it belongs to; first person
// and a walk between strokes show none, and before the props file has come nobody holds anything.

afterEach(() => vi.restoreAllMocks());

const { draw: DRAW } = CONFIG.PEOPLE;
const file = readFileSync('src/render/baked/props.bin');
const props = (): Props => decodeProps(new Uint8Array(file.buffer, file.byteOffset, file.byteLength));
/** The committed props less `id`: a thing the file lacks, which no hand shows (R34). */
function lacking(id: PropId, p: Props = props()): Props {
  return { entries: p.entries.filter((e) => e.id !== id), geometry: new Map([...p.geometry].filter(([k]) => k !== id)), images: p.images };
}

/** Props with only the ids kept: what a file with fewer models gives. */
function only(p: Props, keep: readonly PropId[]): Props {
  return {
    entries: p.entries.filter((e) => keep.includes(e.id)),
    geometry: new Map([...p.geometry].filter(([id]) => keep.includes(id))),
    images: new Map([...p.images].filter(([id]) => keep.includes(id))),
  };
}

type Pose = NonNullable<PersonHand['pose']>;
const work = (task: NpcPose['task'], place: NpcPose['place'], over: Partial<Pose> = {}): Pose =>
  ({ task, place, activity: 'work', gait: 'still', ...over });
const RING: Pose = { task: 'ring', place: 'bellTower', activity: 'ring', gait: 'still' };

/**
 * The people's hands as the view leaves them, one per person in CAST order; the player's hand (and the figure it is on);
 * the duty's task and step, and what you carry.
 */
function sources() {
  const crowd = { hands: CAST.map((): PersonHand => ({ fist: null, pose: null })) };
  const you = { fist: null as THREE.Object3D | null, figure: null as THREE.Object3D | null, working: null as PlayerWork | null };
  const duty = { workTask: null as TaskId | null, workStep: 0, carried: null as ToolId | null };
  return { crowd, you, duty };
}

/** A fist bone at the proportions' scale under a turned, placed parent of scale `scale` (the kit's armature is about 0.6). */
function fist(scale = 1, at: [number, number, number] = [3, 1, -4]): THREE.Bone {
  const arm = new THREE.Group();
  arm.position.set(...at);
  arm.rotation.set(0.3, 1.1, -0.2);
  arm.scale.setScalar(scale);
  const f = new THREE.Bone();
  f.name = 'FistR';
  f.position.set(0.1, 0.2, 0.05);
  f.rotation.set(-0.4, 0.2, 0.9);
  f.scale.setScalar(PROPORTIONS.fist);
  arm.add(f);
  return f;
}

/** Held things over `s`, the props arrived (the committed file's unless given), with the atlas; `uploads` what the renderer was given to upload. */
function built(s = sources(), p: Props = props()) {
  const uploads: THREE.Texture[] = [];
  const held = new HeldThings(s.crowd, s.you, s.duty, { initTexture: (t) => void uploads.push(t) });
  const atlas = new PropsAtlas(p, 'high');
  expect(held.arrive(p, atlas)).toBe(true);
  return { held, atlas, mesh: held.mesh!, uploads, ...s };
}

const PLAYER = CAST.length, ROPE = CAST.length + 1, WARM = CAST.length + 2;
const m4 = (): THREE.Matrix4 => new THREE.Matrix4();

/** The held things' mesh in a scene under a casting sun, its depth warmed by the shadow warm, as a run's compile does on High. */
function warm(held: HeldThings): void {
  const scene = new THREE.Scene(), sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  scene.add(held.root, sun);
  let target: THREE.WebGLRenderTarget | null = null;
  const renderer = {
    shadowMap: { enabled: true, needsUpdate: false },
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => void (target = t),
    render() {},
  } as unknown as THREE.WebGLRenderer;
  new ShadowWarm().warm(renderer, scene, new THREE.PerspectiveCamera());
}

test('one draw, casting only where people cast (High), and nothing drawn while nobody holds anything', () => {
  const { held, crowd, you, duty } = built();
  tell(held.root, HIGH);
  warm(held);
  held.update();
  expect(drawCost(held.root)).toMatchObject({ draws: 0, casting: 0 }); // nobody holds anything
  crowd.hands[0].fist = fist();
  crowd.hands[0].pose = work('tend', 'fields');
  held.update();
  expect(drawCost(held.root)).toMatchObject({ draws: 1, casting: 1 });
  // More hands, and your own, are still the one draw.
  crowd.hands[5].fist = fist(1, [9, 1, 2]);
  crowd.hands[5].pose = work('tend', 'fields');
  you.fist = fist(1, [0, 1, 0]);
  you.working = 'tend';
  Object.assign(duty, { workTask: 'farm.till', workStep: 0 });
  held.update();
  expect(drawCost(held.root)).toMatchObject({ draws: 1, casting: 1 });
  tell(held.root, LOW);
  held.update();
  expect(drawCost(held.root)).toMatchObject({ draws: 1, casting: 0 });
  crowd.hands[0].fist = crowd.hands[5].fist = you.fist = null;
  held.update();
  expect(drawCost(held.root)).toMatchObject({ draws: 0, casting: 0 });
  expect(held.mesh!.visible).toBe(false);
});

test('on High it casts only once the shadow warm has built its depth, so no frame builds it', () => {
  const { held, crowd } = built();
  tell(held.root, HIGH);
  crowd.hands[0].fist = fist();
  crowd.hands[0].pose = work('tend', 'fields');
  held.update();
  expect(drawCost(held.root)).toMatchObject({ draws: 1, casting: 0 });
  warm(held);
  held.update();
  expect(drawCost(held.root)).toMatchObject({ draws: 1, casting: 1 });
});

// ---- the real figures

/** A clip of `seconds` that turns the synthetic rig's Hips: the work clips are long enough for the player's rounds. */
const clip = (name: string, seconds: number) =>
  new THREE.AnimationClip(name, seconds, [new THREE.NumberKeyframeTrack('Hips.rotation[y]', [0, seconds], [0, 1])]);
const MOTIONS: readonly Motion[] = ['idle', 'walk', 'jog', 'crouchWalk', 'talk', 'tend', 'gather', 'bench', 'pound', 'scan', 'ring', 'chart', 'sit', 'lie'];

/** A synthetic kit: every body rigged (a Head and both Fists), a clip for every motion. */
function rigKit(): CharacterKit {
  return {
    bodies: new Map(BODY_IDS.map((id) => [id, prepareBody(synthBody(['Skin', 'Shirt', 'Pants', 'Face'], { rig: true }))])),
    clips: new Map(MOTIONS.map((m) => [m, clip(m, 5)])),
  };
}

const standing = (id: NpcId, x: number, z: number, over: Partial<NpcPose> = {}): NpcPose =>
  ({ id, x, z, yaw: 0, gait: 'still', speed: 0, activity: 'work', place: 'fields', task: 'tend', since: 0, onStage: true, ...over });

function camera(): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 130);
  c.position.set(0, CONFIG.PLAYER.eye, 0);
  c.updateMatrixWorld(true);
  return c;
}

test('first person shows no tool; a hidden figure shows none; a figure beyond the animate distance shows none', () => {
  const k = rigKit();
  const view = new PeopleView();
  view.setKit(k);
  const fig = new PlayerFigure('man');
  fig.setKit(k);
  const duty = { workTask: 'farm.till' as TaskId | null, workStep: 0, carried: null as ToolId | null };
  const held = new HeldThings(view, fig, duty);
  held.arrive(lacking('seedBag'), new PropsAtlas(props(), 'high'));
  const mesh = held.mesh!, cam = camera();
  const rook = CAST.findIndex((d) => d.id === 'rook');
  const shows = (): boolean => {
    held.update();
    return mesh.getVisibleAt(rook);
  };

  // Near, in view, at the work: the hoe.
  view.update([standing('rook', 0, -10)], cam, 1 / 60, 'high');
  expect(shows()).toBe(true);
  expect(mesh.visible).toBe(true);
  // Walking between strokes, the same place and task named: none.
  view.update([standing('rook', 0.02, -10, { gait: 'walk', speed: 1.2 })], cam, 1 / 60, 'high');
  expect(shows()).toBe(false);
  // Beyond the animate distance (stepped now and then, not every frame), every frame of a few: none.
  for (let k = 0; k < DRAW.slowEvery + 1; k++) {
    view.update([standing('rook', 0, -(DRAW.animate.high + 5))], cam, 1 / 60, 'high');
    expect(view.figure('rook')!.root.visible).toBe(true);
    expect(shows(), `frame ${k}`).toBe(false);
  }
  // On Low the animate distance is shorter: the same 25 m is beyond it.
  view.update([standing('rook', 0, -25)], cam, 1 / 60, 'low');
  expect(shows()).toBe(false);
  view.update([standing('rook', 0, -25)], cam, 1 / 60, 'high');
  expect(shows()).toBe(true);
  // Hidden: off stage, behind the eye, or not in the poses at all.
  view.update([standing('rook', 0, -10, { onStage: false })], cam, 1 / 60, 'high');
  expect(shows()).toBe(false);
  view.update([standing('rook', 0, 10)], cam, 1 / 60, 'high');
  expect(shows()).toBe(false);
  view.update([], cam, 1 / 60, 'high');
  expect(shows()).toBe(false);
  // Talking to you: the talk plays, not the work, so the hands are empty.
  view.update([standing('rook', 0, -10)], cam, 1 / 60, 'high', { id: 'rook', x: 0, z: 0 });
  expect(shows()).toBe(false);
  // A scene that names the motion: none.
  view.update([{ ...standing('rook', 0, -10), motion: 'bench', staged: true }], cam, 1 / 60, 'high');
  expect(shows()).toBe(false);

  // You: first person (not shown) at the work shows nothing; shown at it, the hoe; walking, none; no task, none.
  const yours = (): boolean => {
    held.update();
    return mesh.getVisibleAt(PLAYER);
  };
  fig.update(0, 0, 0, 0, false, false, 1 / 60, 'tend', 0);
  expect(fig.fist).toBeNull();
  expect(yours()).toBe(false);
  fig.update(0, 0, 0, 0, false, true, 1 / 60, 'tend', 0);
  expect(fig.working).toBe('tend');
  expect(yours()).toBe(true);
  fig.update(0.05, 0, 0, 0, false, true, 1 / 60, 'tend', 0); // 3 m/s over the ground: the gait plays, not the work
  expect(fig.working).toBeNull();
  expect(yours()).toBe(false);
  fig.update(0.05, 0, 0, 0, false, true, 1 / 60, null, 0);
  expect(yours()).toBe(false);
  fig.update(0.05, 0, 0, 0, false, true, 1 / 60, 'tend', 0);
  duty.workTask = null;
  expect(yours()).toBe(false);
  duty.workTask = 'farm.plant'; // step 0 is a carry: no tool in hand, and nothing carried till it is taken up
  expect(yours()).toBe(false);
  duty.workStep = 1;
  expect(yours()).toBe(false); // the seed bag, left out of these props: skipped
  // Carrying a meal at that work: the work's tool (left out), not the bowl (R37). Not at work: the bowl,
  // shown in third person, and in first person nothing.
  duty.carried = 'bowl';
  expect(yours()).toBe(false);
  fig.update(0.05, 0, 0, 0, false, true, 1 / 60, null, 0);
  expect(fig.working).toBeNull();
  expect(yours()).toBe(true);
  fig.update(0.05, 0, 0, 0, false, false, 1 / 60, null, 0);
  expect(yours()).toBe(false);
});

test("the people's fists are the same bone objects every frame, and the view's hands are written in place", () => {
  const view = new PeopleView();
  view.setKit(rigKit());
  const hands = view.hands;
  expect(hands).toHaveLength(CAST.length);
  const rook = CAST.findIndex((d) => d.id === 'rook');
  const cam = camera();
  view.update([standing('rook', 0, -10)], cam, 1 / 60, 'high');
  const first = hands[rook].fist;
  const slot = hands[rook];
  expect(first).toBeInstanceOf(THREE.Bone);
  expect(first!.name).toMatch(/^Fist\.?R$/);
  for (let k = 0; k < 5; k++) view.update([standing('rook', 0, -10 - k * 0.01)], cam, 1 / 60, 'high');
  expect(view.hands).toBe(hands);
  expect(hands[rook]).toBe(slot);
  expect(hands[rook].fist).toBe(first);
  expect(hands[rook].pose).toMatchObject({ task: 'tend', place: 'fields' });
  view.dispose();
});

test('a tool follows the fist: its matrix is the fist\'s world matrix times the inverse fist scale times its grip', () => {
  const { held, mesh, crowd, you, duty } = built();
  const entry = props().entries.find((e) => e.id === 'hoe')!;
  const grip = gripMatrix(entry, m4());
  const f = fist();
  crowd.hands[3].fist = f;
  crowd.hands[3].pose = work('tend', 'fields');
  held.update();
  f.updateWorldMatrix(true, false);
  const want = f.matrixWorld.clone().multiply(m4().makeScale(1 / PROPORTIONS.fist, 1 / PROPORTIONS.fist, 1 / PROPORTIONS.fist)).multiply(grip);
  // The batch keeps its matrices in a float texture (32 bits), so they read back to about 7 digits.
  const got = mesh.getMatrixAt(3, m4());
  got.elements.forEach((x, i) => expect(x, `element ${i}`).toBeCloseTo(want.elements[i], 6));

  // It follows the fist as it moves, frame by frame.
  f.parent!.position.x += 1;
  f.rotation.z += 0.5;
  held.update();
  f.updateWorldMatrix(true, false);
  want.copy(f.matrixWorld).multiply(m4().makeScale(1 / PROPORTIONS.fist, 1 / PROPORTIONS.fist, 1 / PROPORTIONS.fist)).multiply(grip);
  mesh.getMatrixAt(3, got).elements.forEach((x, i) => expect(x, `moved, element ${i}`).toBeCloseTo(want.elements[i], 6));

  // In a figure whose bones are scaled (the kit's are about 0.6 m to the unit), the tool is still in metres: its scale is
  // taken out whole, and the grip point sits at HAND in the fist's frame.
  const small = fist(0.6, [1, 0.5, 2]);
  you.fist = small;
  you.working = 'tend';
  Object.assign(duty, { workTask: 'farm.till', workStep: 0 });
  held.update();
  const tool = mesh.getMatrixAt(PLAYER, m4());
  const s = new THREE.Vector3();
  tool.decompose(new THREE.Vector3(), new THREE.Quaternion(), s);
  expect(s.x).toBeCloseTo(1, 6);
  expect(s.y).toBeCloseTo(1, 6);
  expect(s.z).toBeCloseTo(1, 6);
  const h = entry.bounds.max[1] - entry.bounds.min[1];
  const gripAt = new THREE.Vector3(0, entry.bounds.min[1] + GRIP.hoe.at * h, 0).applyMatrix4(tool);
  small.updateWorldMatrix(true, false);
  const bone = small.matrixWorld.clone(), k = 1 / new THREE.Vector3().setFromMatrixColumn(bone, 0).length();
  const hand = new THREE.Vector3(HAND.x, HAND.y, HAND.z).applyMatrix4(bone.multiply(m4().makeScale(k, k, k)));
  expect(gripAt.distanceTo(hand)).toBeLessThan(1e-6);
});

test('a headed tool is held near the top of its haft, its head out of the thumb\'s side; the other long tools 30% up; a small thing at its middle', () => {
  const p = props();
  const hoe = p.entries.find((e) => e.id === 'hoe')!, bowl = p.entries.find((e) => e.id === 'bowl')!;
  // R13: the hoe, the axe and the hammer stand on their heads in the file (scripts/props), so the hand near the top of
  // the haft holds them far from the foot, and the foot's way (their own −Y) goes out of the thumb's side (the fist's +Z).
  // The website's sickle and ladle stand the same way (hook and bowl at the foot), so they are held so too.
  for (const id of ['hoe', 'axe', 'hammer', 'sickle', 'ladle'] as const) {
    expect(GRIP[id].at, id).toBeGreaterThanOrEqual(0.8);
    expect(GRIP[id].at, id).toBeLessThanOrEqual(0.95);
    expect(GRIP[id].turn, id).toEqual([-Math.PI / 2, 0, 0]);
  }
  for (const id of ['knife'] as const) {
    expect(GRIP[id].at, id).toBe(0.3);
    expect(GRIP[id].turn, id).toEqual([Math.PI / 2, 0, 0]);
  }
  for (const id of ['seedBag', 'wateringCan', 'bucket', 'mortar', 'bowl', 'basket', 'resinPot'] as const) expect(GRIP[id].at, id).toBe(0.5);
  for (const id of TOOL_IDS) expect(GRIP[id], id).toBeDefined();
  // The hoe's own −Y (from its haft to its blade) is the fist's +Z, and its point GRIP.hoe.at up is at HAND.
  const g = gripMatrix(hoe, m4());
  const down = new THREE.Vector3(0, -1, 0).transformDirection(g);
  expect(down.z).toBeCloseTo(1, 9);
  const h = hoe.bounds.max[1] - hoe.bounds.min[1];
  const at = new THREE.Vector3(0, hoe.bounds.min[1] + GRIP.hoe.at * h, 0).applyMatrix4(g);
  expect(at.distanceTo(new THREE.Vector3(HAND.x, HAND.y, HAND.z))).toBeLessThan(1e-9);
  // The bowl's middle is at HAND.
  const mid = new THREE.Vector3(
    (bowl.bounds.min[0] + bowl.bounds.max[0]) / 2, (bowl.bounds.min[1] + bowl.bounds.max[1]) / 2, (bowl.bounds.min[2] + bowl.bounds.max[2]) / 2,
  ).applyMatrix4(gripMatrix(bowl, m4()));
  expect(mid.distanceTo(new THREE.Vector3(HAND.x, HAND.y, HAND.z))).toBeLessThan(1e-9);
});

// ---- what you carry

/** A figure turned to `yaw` at `at`, with a right arm (ShoulderR, UpperArmR, LowerArmR, FistR) bent anyhow under it. */
function figureWithArm(yaw: number, at: [number, number, number]): { figure: THREE.Group; fist: THREE.Bone; upper: THREE.Bone } {
  const figure = new THREE.Group();
  figure.position.set(...at);
  figure.rotation.y = yaw;
  figure.scale.setScalar(1.05);
  const bone = (name: string, parent: THREE.Object3D, pos: [number, number, number], rot: [number, number, number]): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(...pos);
    b.rotation.set(...rot);
    parent.add(b);
    return b;
  };
  const hips = bone('Hips', figure, [0, 0.9, 0], [0.05, 0.1, 0]);
  const shoulder = bone('ShoulderR', hips, [-0.08, 0.45, 0], [0, 0, -0.3]);
  const upper = bone('UpperArmR', shoulder, [-0.12, 0.05, 0], [0.2, 0, 0.1]);
  const lower = bone('LowerArmR', upper, [0, -0.28, 0], [-0.9, 0, 0]);
  const fist = bone('FistR', lower, [0, -0.25, 0], [0.3, 0.4, 0]);
  fist.scale.setScalar(PROPORTIONS.fist);
  return { figure, fist, upper };
}

/** The committed props with their log swapped for one of `length` m (a box standing along +Y, 0.2 m thick). */
function withLog(length = 1.2): Props {
  const p = lacking('log');
  const log: Props['entries'][number] = { id: 'log', cell: [6, 7, 1], tris: 12, bounds: { min: [-0.1, 0, -0.1], max: [0.1, length, 0.1] } };
  return { entries: [...p.entries, log], geometry: new Map([...p.geometry, ['log', new THREE.BoxGeometry(0.2, length, 0.2).translate(0, length / 2, 0)]]), images: p.images };
}

test('what you carry is in your right fist in place of the tool, upright, turned with you; nothing else is held', () => {
  const { held, mesh, you, duty } = built(sources(), lacking('seedBag'));
  const { figure, fist: f } = figureWithArm(0.7, [4, 0, -3]);
  you.fist = f;
  you.figure = figure;
  you.working = 'tend';
  Object.assign(duty, { workTask: 'farm.till', workStep: 0 });
  held.update();
  const hoe = mesh.getMatrixAt(PLAYER, m4()).clone();
  // The meal in hand, the work over: the bowl takes the hoe's place, in the one instance of yours.
  duty.carried = 'bowl';
  you.working = null;
  held.update();
  expect(mesh.getVisibleAt(PLAYER)).toBe(true);
  expect(drawCost(held.root).draws).toBe(1);
  const bowl = mesh.getMatrixAt(PLAYER, m4());
  expect(bowl.equals(hoe)).toBe(false);
  // Upright and turned with your figure: its own +Y is the world's up, its +Z your figure's front.
  const up = new THREE.Vector3(0, 1, 0).transformDirection(bowl), front = new THREE.Vector3(0, 0, 1).transformDirection(bowl);
  expect(up.y).toBeCloseTo(1, 6);
  const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(figure.quaternion);
  expect(front.distanceTo(facing)).toBeLessThan(1e-6);
  // In metres (your figure's scale taken out), its point CARRY_AT of its height up, in its middle across, at HAND in the fist.
  const s = new THREE.Vector3();
  bowl.decompose(new THREE.Vector3(), new THREE.Quaternion(), s);
  expect(s.toArray().map((x) => +x.toFixed(6))).toEqual([1, 1, 1]);
  const e = props().entries.find((x) => x.id === 'bowl')!, { min, max } = e.bounds;
  const point = new THREE.Vector3((min[0] + max[0]) / 2, min[1] + CARRY_AT * (max[1] - min[1]), (min[2] + max[2]) / 2).applyMatrix4(bowl);
  f.updateWorldMatrix(true, false);
  const k = 1 / new THREE.Vector3().setFromMatrixColumn(f.matrixWorld, 0).length();
  const hand = new THREE.Vector3(HAND.x, HAND.y, HAND.z).applyMatrix4(f.matrixWorld.clone().multiply(m4().makeScale(k, k, k)));
  expect(point.distanceTo(hand)).toBeLessThan(1e-5);
  // Put down, at work: the tool again. A thing the file lacks (the seed bag, left out here): nothing, not the tool.
  duty.carried = null;
  you.working = 'tend';
  held.update();
  mesh.getMatrixAt(PLAYER, m4()).elements.forEach((x, i) => expect(x, `element ${i}`).toBeCloseTo(hoe.elements[i], 6));
  duty.carried = 'seedBag';
  you.working = null;
  held.update();
  expect(mesh.getVisibleAt(PLAYER)).toBe(false);
  // Carried in first person (no fist): nothing.
  duty.carried = 'bowl';
  you.fist = null;
  held.update();
  expect(mesh.getVisibleAt(PLAYER)).toBe(false);
  expect(mesh.visible).toBe(false);
});

test("while you work, the duty's tool is in your hand over a meal you hold; the meal shows only when you are not working (R37)", () => {
  const { held, mesh, you, duty } = built();
  const { figure, fist: f } = figureWithArm(0.7, [4, 0, -3]);
  you.fist = f;
  you.figure = figure;
  Object.assign(duty, { workTask: 'farm.till', workStep: 0, carried: null });
  you.working = 'tend';
  held.update();
  const hoe = mesh.getMatrixAt(PLAYER, m4()).clone();
  // A meal in hand, striking with the hoe: the hoe, not the bowl hanging from a striking fist.
  duty.carried = 'bowl';
  held.update();
  expect(mesh.getVisibleAt(PLAYER)).toBe(true);
  mesh.getMatrixAt(PLAYER, m4()).elements.forEach((x, i) => expect(x, `element ${i}`).toBeCloseTo(hoe.elements[i], 6));
  // The work over (walking, standing): the meal, upright.
  you.working = null;
  held.update();
  expect(mesh.getVisibleAt(PLAYER)).toBe(true);
  const bowl = mesh.getMatrixAt(PLAYER, m4());
  expect(bowl.equals(hoe)).toBe(false);
  expect(new THREE.Vector3(0, 1, 0).transformDirection(bowl).y).toBeCloseTo(1, 6);
  // At work again: the tool again.
  you.working = 'tend';
  held.update();
  mesh.getMatrixAt(PLAYER, m4()).elements.forEach((x, i) => expect(x, `element ${i}`).toBeCloseTo(hoe.elements[i], 6));
  expect(drawCost(held.root).draws).toBe(1);
});

test('a log rests on your right shoulder, along your front, whatever the arm does', () => {
  const p = withLog();
  const s = sources();
  const held = new HeldThings(s.crowd, s.you, s.duty);
  expect(held.arrive(p, new PropsAtlas(props(), 'high'))).toBe(true);
  const mesh = held.mesh!;
  const { figure, fist: f, upper } = figureWithArm(-1.2, [10, 0.2, 6]);
  s.you.fist = f;
  s.you.figure = figure;
  s.duty.carried = 'log';
  const check = (): void => {
    held.update();
    expect(mesh.getVisibleAt(PLAYER)).toBe(true);
    const log = mesh.getMatrixAt(PLAYER, m4());
    // Its length (its own +Y here) along your front; its middle over the shoulder's joint, SHOULDER_TOP above it and half
    // its 0.2 m thickness more, so it lies on the shoulder, and SHOULDER_OUT to your right (the figure's −x), clear of the head.
    const along = new THREE.Vector3(0, 1, 0).transformDirection(log);
    const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(figure.quaternion);
    expect(Math.abs(along.dot(facing))).toBeCloseTo(1, 6);
    const middle = new THREE.Vector3(0, 0.6, 0).applyMatrix4(log);
    const joint = upper.getWorldPosition(new THREE.Vector3());
    const right = new THREE.Vector3(-1, 0, 0).applyQuaternion(figure.quaternion);
    expect(middle.distanceTo(joint.add(new THREE.Vector3(0, SHOULDER_TOP + 0.1, 0)).addScaledVector(right, SHOULDER_OUT))).toBeLessThan(1e-5);
  };
  check();
  // The forearm and the fist turn (a gait's swing): the log stays on the shoulder.
  f.parent!.rotation.x += 0.8;
  f.rotation.z -= 0.6;
  check();
});

test('nothing held before the props arrive, and a missing model id is skipped', () => {
  const s = sources();
  const held = new HeldThings(s.crowd, s.you, s.duty);
  s.crowd.hands[0].fist = fist();
  s.crowd.hands[0].pose = work('tend', 'fields');
  expect(() => held.update()).not.toThrow();
  expect(held.mesh).toBeNull();
  expect(held.root.children).toHaveLength(0);
  expect(drawCost(held.root)).toMatchObject({ draws: 0, casting: 0 });
  expect(awareIn(held.root)).toEqual([]);

  // The file holds the hoe alone: the hammer (pound @ workshop) is not drawn, nor does anything throw.
  const p = only(props(), ['hoe']);
  expect(held.arrive(p, new PropsAtlas(p, 'high'))).toBe(true);
  s.crowd.hands[0].pose = work('pound', 'workshop');
  expect(() => held.update()).not.toThrow();
  expect(held.mesh!.getVisibleAt(0)).toBe(false);
  expect(drawCost(held.root)).toMatchObject({ draws: 0 });
  s.crowd.hands[0].pose = work('tend', 'fields');
  held.update();
  expect(drawCost(held.root)).toMatchObject({ draws: 1 });
  // A second arrival changes nothing.
  expect(held.arrive(props(), new PropsAtlas(props(), 'high'))).toBe(false);
});

test('has(id) says whether a thing can be drawn in a hand: only once the props are in, and only for a model the file holds (R34)', () => {
  const s = sources();
  const held = new HeldThings(s.crowd, s.you, s.duty);
  for (const id of TOOL_IDS) expect(held.has(id), id).toBe(false); // before the props
  const p = only(props(), ['hoe']);
  expect(held.arrive(p, new PropsAtlas(p, 'high'))).toBe(true);
  expect(held.has('hoe')).toBe(true);
  expect(held.has('bowl')).toBe(false); // the file holds no bowl
  held.dispose();
  expect(held.has('hoe')).toBe(false); // freed: nothing is drawn
  // A file that fails to build (arrive gives false): nothing.
  const failed = new HeldThings(s.crowd, s.you, s.duty);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const broken: Props = { ...props(), geometry: new Map([['hoe', new THREE.BufferGeometry()]]) };
  expect(failed.arrive(broken, new PropsAtlas(props(), 'high'))).toBe(false);
  expect(failed.has('hoe')).toBe(false);
});

test('has(id) is false while the arrival\'s compile holds the tools back, as nothing shows then; true once it settles (R39)', async () => {
  const { held } = built();
  expect([held.has('bowl'), held.holding]).toEqual([true, false]);
  let settle!: () => void;
  held.holdUntil(new Promise<void>((done) => (settle = done)));
  expect([held.has('bowl'), held.holding]).toEqual([false, true]); // held: nothing shows, and the dev views can tell why
  settle();
  await Promise.resolve();
  await Promise.resolve();
  expect([held.has('bowl'), held.holding]).toEqual([true, false]);
  // A compile that never settles (compileAll throwing before its promise): held for good, so never shown.
  const { held: stuck } = built();
  stuck.holdUntil(new Promise<void>(() => {}));
  expect([stuck.has('bowl'), stuck.holding]).toEqual([false, true]);
});

test('its room is sized from the tools present when the props arrive, the rope and plane with them', () => {
  const p = props();
  const { mesh } = built(sources(), p);
  const rope = ropeGeometry(), plane = planeGeometry();
  let verts = rope.getAttribute('position').count + plane.getAttribute('position').count;
  let indices = rope.getIndex()!.count + plane.getIndex()!.count;
  // The tools alone: the file's other things (batch 2's crops, food, goat and furniture) are drawn by their own views.
  for (const [id, g] of p.geometry) {
    if (!isTool(id)) continue;
    verts += g.getAttribute('position').count;
    indices += g.getIndex()!.count;
  }
  expect(mesh.unusedVertexCount).toBe(0);
  expect(mesh.unusedIndexCount).toBe(0);
  expect(mesh.geometry.getAttribute('position').count).toBe(verts);
  expect(mesh.geometry.getIndex()!.count).toBe(indices);
  // A hand each, yours, the rope, and the warm draws' instance (WARM).
  expect(mesh.maxInstanceCount).toBe(CAST.length + 3);
  expect(mesh.instanceCount).toBe(CAST.length + 3);
  // While tools show, culled each by its own sphere: the batch's one bounding sphere would be stale as people move.
  // While none does (the mesh hidden), not culled: a warm draw then draws the warm instance wherever its camera looks.
  // Opaque: not sorted.
  expect(mesh.frustumCulled).toBe(false);
  expect(mesh.perObjectFrustumCulled).toBe(false);
  expect(mesh.sortObjects).toBe(false);
});

test('the atlas hears the graphics values through the root, which is aware of it once the props arrive', () => {
  const { held, atlas, mesh } = built();
  expect(mesh.material).toBe(atlas.material);
  expect(held.root.userData.aware).toBe(atlas);
  expect(awareIn(held.root)).toContain(atlas);
  tell(held.root, LOW);
  expect(atlas.size).toBe(1024);
  tell(held.root, HIGH);
  expect(atlas.size).toBe(2048);
});

test('nothing shows until the compile the arrival asked for settles', async () => {
  const { held, crowd } = built();
  crowd.hands[0].fist = fist();
  crowd.hands[0].pose = work('tend', 'fields');
  let done!: () => void;
  const compiled = new Promise<void>((r) => (done = r));
  held.holdUntil(compiled);
  held.update();
  expect(drawCost(held.root).draws).toBe(0);
  done();
  await compiled;
  held.update();
  expect(drawCost(held.root).draws).toBe(1);
});

/** BatchedMesh's draw list as its last onBeforeRender or onBeforeShadow left it: how many instances three draws. */
const drawnOf = (b: THREE.BatchedMesh): number => (b as unknown as { _multiDrawCount: number })._multiDrawCount;

/**
 * A renderer for the warm draws (gfx/shadowWarm, gfx/mainWarm) that does what three's does with a BatchedMesh at a draw:
 * the shadow pass, when its map is due, asks each shown caster's onBeforeShadow, and the main pass each shown mesh on a
 * layer the camera sees its onBeforeRender, each making its draw list. `drawn` gets each pass's count for the batch.
 */
function warmRenderer(drawn: [string, number][]): THREE.WebGLRenderer {
  let target: THREE.WebGLRenderTarget | null = null, scissorTest = false;
  const shadowCamera = new THREE.OrthographicCamera(), depth = new THREE.MeshDepthMaterial();
  const renderer = {
    shadowMap: { enabled: true, autoUpdate: true, needsUpdate: false },
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => void (target = t),
    getScissorTest: () => scissorTest,
    setScissorTest: (on: boolean) => void (scissorTest = on),
    getScissor: (v: THREE.Vector4) => v,
    setScissor: () => {},
    getContext: () => ({ getError: () => 0 }),
    render(scene: THREE.Scene, camera: THREE.Camera) {
      const shadows = renderer.shadowMap.needsUpdate;
      scene.traverseVisible((o) => {
        const b = o as THREE.BatchedMesh;
        if (!b.isBatchedMesh) return;
        if (shadows && b.castShadow) {
          b.onBeforeShadow(renderer as unknown as THREE.WebGLRenderer, b as unknown as THREE.Scene, camera, shadowCamera, b.geometry, depth, null as never);
          drawn.push(['shadow', drawnOf(b)]);
        }
        if (b.layers.test(camera.layers)) {
          b.onBeforeRender(renderer as unknown as THREE.WebGLRenderer, scene, camera, b.geometry, b.material as THREE.Material, null as never);
          drawn.push(['main', drawnOf(b)]);
        }
      });
    },
  };
  return renderer as unknown as THREE.WebGLRenderer;
}

test('inside the hold the warm draws draw the batch with one instance, at no size, and no frame draws it; out of it, the warm instance is in the list only while no tool shows', async () => {
  const { held, mesh, crowd } = built();
  const scene = new THREE.Scene(), sun = new THREE.DirectionalLight(), camera = new THREE.PerspectiveCamera();
  sun.castShadow = true;
  // The camera looks away from where the tools and the warm instance are: the warm draws draw it unculled all the same.
  camera.position.set(500, 1, 500);
  camera.lookAt(1000, 1, 1000);
  camera.updateMatrixWorld();
  scene.add(held.root, sun);
  tell(held.root, HIGH); // the people cast: the depth is warmed too
  let release!: () => void;
  held.holdUntil(new Promise<void>((go) => (release = go)));
  crowd.hands[0].fist = fist();
  crowd.hands[0].pose = work('tend', 'fields');
  held.update();
  expect(mesh.visible).toBe(false); // no frame draws it while held
  expect(drawCost(held.root).draws).toBe(0);
  for (let i = 0; i < WARM; i++) expect(mesh.getVisibleAt(i), `instance ${i}`).toBe(false);
  expect(mesh.getVisibleAt(WARM)).toBe(true);
  expect(new THREE.Vector3().setFromMatrixColumn(mesh.getMatrixAt(WARM, m4()), 1).length()).toBe(0); // at no size: nothing shows

  const drawn: [string, number][] = [];
  const renderer = warmRenderer(drawn);
  expect(new ShadowWarm().warm(renderer, scene, camera)).toBe(true);
  expect(new MainWarm().warm(renderer, scene, camera, null)).toBe(true);
  expect(drawn).toEqual([['shadow', 1], ['main', 1]]); // a real draw in each pass: each builds its pipeline
  expect(mesh.visible).toBe(false); // the warm draws put it back
  expect(mesh.castShadow).toBe(false);

  release();
  await flushHold();
  held.update();
  expect(drawCost(held.root)).toMatchObject({ draws: 1, casting: 1 }); // warmed: it casts at once
  expect(mesh.getVisibleAt(0)).toBe(true);
  // R15: never culled per instance (the warm instance's draw stays real wherever a warm's camera looks); while tools
  // show, the warm instance is out of the list, so a frame draws only the tools.
  expect(mesh.perObjectFrustumCulled).toBe(false);
  expect(mesh.getVisibleAt(WARM)).toBe(false);
  crowd.hands[0].fist = null;
  held.update();
  expect(mesh.visible).toBe(false);
  expect(mesh.perObjectFrustumCulled).toBe(false);
  expect(mesh.getVisibleAt(WARM)).toBe(true); // none: a later warm draw (a graphics change) still draws one
});

/** Lets a settled hold's release run (holdUntil hears its promise a microtask or two later). */
const flushHold = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};

test("the atlas's texture is uploaded at the arrival, before the hold lets the tools show, so no tool's first frame uploads it", async () => {
  const { held, atlas, uploads } = built();
  expect(uploads).toEqual([atlas.material.map]);
  let release!: () => void;
  held.holdUntil(new Promise<void>((go) => (release = go)));
  release();
  await flushHold();
  expect(uploads).toEqual([atlas.material.map]); // the release uploads nothing more: it was done before
  // Without a renderer to upload with, nothing is uploaded and nothing throws.
  const bare = new HeldThings(sources().crowd, sources().you, sources().duty);
  expect(bare.arrive(props(), new PropsAtlas(props(), 'high'))).toBe(true);
});

test('props that come after the scene has told its first values: the root joins late, and the atlas and the batch hear each change after', () => {
  const DEVICE = { touch: false, shortSide: 1080 };
  vi.stubGlobal('window', { devicePixelRatio: 2, innerWidth: 800, innerHeight: 600, addEventListener: () => {}, removeEventListener: () => {} });
  try {
    const { renderer } = fakeRenderer({ parent: { clientWidth: 1920, clientHeight: 1080 } });
    const kit = createScene(renderer, presetValues('high', DEVICE));
    // The scene has walked its first aware thing and told it the values: the props have not come yet.
    const first: string[] = [];
    kit.scene.add(makeAware(new THREE.Group(), { graphics: (v) => void first.push(v.textures) }));
    expect(first).toEqual(['high']);
    const { held, atlas, mesh } = built();
    const batch = mesh.userData.aware as Aware;
    const heard = vi.spyOn(batch, 'graphics');
    kit.scene.add(held.root);
    expect(heard).toHaveBeenCalledTimes(1); // told the values in force as it joins
    expect(atlas.size).toBe(2048);
    kit.applyGraphics(presetValues('low', DEVICE), 1);
    expect(atlas.size).toBe(1024);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(heard.mock.calls[1][0].textures).toBe('low');
    kit.applyGraphics(presetValues('high', DEVICE), 1);
    expect(atlas.size).toBe(2048);
    expect(heard).toHaveBeenCalledTimes(3);
    held.root.removeFromParent();
    held.dispose();
    kit.dispose();
  } finally {
    vi.unstubAllGlobals();
  }
});

// ---- the bell rope

test('the bell rope runs from the ringer\'s fist up to the rope point while she rings, and is gone otherwise', () => {
  const { held, mesh, crowd } = built();
  const f = fist(0.6, [59, 1.5, -9]);
  crowd.hands[7].fist = f;
  crowd.hands[7].pose = RING;
  held.update();
  expect(mesh.getVisibleAt(ROPE)).toBe(true);
  expect(mesh.getVisibleAt(7)).toBe(false); // her hand holds the rope, nothing else
  expect(drawCost(held.root).draws).toBe(1);
  const rope = mesh.getMatrixAt(ROPE, m4());
  f.updateWorldMatrix(true, false);
  const bone = f.matrixWorld.clone(), k = 1 / new THREE.Vector3().setFromMatrixColumn(bone, 0).length();
  const hand = new THREE.Vector3(HAND.x, HAND.y, HAND.z).applyMatrix4(bone.multiply(m4().makeScale(k, k, k)));
  // Read back from the batch's float texture (32 bits): to a hundredth of a millimetre over the rope's 9 m.
  expect(new THREE.Vector3(0, 0, 0).applyMatrix4(rope).distanceTo(hand)).toBeLessThan(1e-5);
  expect(new THREE.Vector3(0, 1, 0).applyMatrix4(rope).distanceTo(new THREE.Vector3(BELL_ROPE.x, BELL_ROPE.y, BELL_ROPE.z))).toBeLessThan(1e-5);
  // Thin: its width is the geometry's own, not stretched with its length.
  expect(new THREE.Vector3().setFromMatrixColumn(rope, 0).length()).toBeCloseTo(1, 6);
  expect(new THREE.Vector3().setFromMatrixColumn(rope, 2).length()).toBeCloseTo(1, 6);
  // She turns to watch the dusk (scan): the rope is gone.
  crowd.hands[7].pose = { ...RING, task: 'scan' };
  held.update();
  expect(mesh.getVisibleAt(ROPE)).toBe(false);
  expect(drawCost(held.root).draws).toBe(0);
  // On her way (a pose a scene or the sim moves while the task still reads ring): no rope.
  crowd.hands[7].pose = { ...RING, gait: 'walk' };
  held.update();
  expect(mesh.getVisibleAt(ROPE)).toBe(false);
  // Not fully animated (no fist): no rope.
  crowd.hands[7].pose = RING;
  crowd.hands[7].fist = null;
  held.update();
  expect(mesh.getVisibleAt(ROPE)).toBe(false);
});

test("the rope is a thin cylinder a metre long up +Y from its foot, and every uv points at the atlas's rope cell", () => {
  const g = ropeGeometry();
  g.computeBoundingBox();
  expect(g.boundingBox!.min.y).toBeCloseTo(0, 9);
  expect(g.boundingBox!.max.y).toBeCloseTo(1, 9);
  expect(g.boundingBox!.max.x).toBeLessThanOrEqual(0.02);
  expect(Object.keys(g.attributes).sort()).toEqual(['normal', 'position', 'uv']);
  const uv = g.getAttribute('uv');
  const u = (ROPE_CELL[0] + 0.5) / ATLAS_GRID, v = (ROPE_CELL[1] + 0.5) / ATLAS_GRID;
  for (let i = 0; i < uv.count; i++) {
    expect(uv.getX(i)).toBeCloseTo(u, 6);
    expect(uv.getY(i)).toBeCloseTo(v, 6);
  }
  expect(ROPE_CELL).toEqual([7, 7, 1]);
});

test("the rope point is the hole in the bell tower's ground-room ceiling, over the rope, and the ringer stands inside by it", () => {
  // Part 6b: the ringer moved inside, to the rope (people/places byRope); it hangs from the ground room's ceiling.
  const tower = BASE_PROPS.find((p) => p.kind === 'bellTower')!;
  const rope = roomItems(tower.id, 'bellTower').find((i) => i.spot === 'rope')!;
  const at = toWorld(tower, rope.x, rope.z);
  expect(BELL_ROPE.x).toBeCloseTo(at.x, 9);
  expect(BELL_ROPE.z).toBeCloseTo(at.z, 9);
  expect(BELL_ROPE.y).toBeCloseTo(TOWER_CEILING, 9);
  expect(roomAt(BELL_ROPE.x, BELL_ROPE.z)).toBe(WALKIN_HOUSES.findIndex((h) => h.id === tower.id));
  // She stands half a metre off it, inside the same room: the rope comes down to her near straight.
  const ring = placeSpot('bellTower', 0);
  expect(Math.hypot(ring.x - BELL_ROPE.x, ring.z - BELL_ROPE.z)).toBeCloseTo(0.5, 6);
  expect(roomAt(ring.x, ring.z)).toBe(roomAt(BELL_ROPE.x, BELL_ROPE.z));
});

// ---- per frame

// The body only: a function's own `function name(` header is not a closure it makes.
const codeOf = (fn: unknown): string => {
  const text = String(fn);
  return text.slice(text.indexOf('{')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
};
const ALLOCATES: readonly (readonly [string, RegExp])[] = [
  ['new', /\bnew\s/],
  ['an array literal', /(?:^|[=(,:?[!&|]|\breturn|\bconst|\blet)\s*\[/m],
  ['an object literal', /(?:[=(,:?[]|\breturn)\s*\{/],
  ['a closure', /=>|\bfunction\b/],
  ['a spread', /\.\.\./],
  ['a template string', /`/],
  ['an iterator', /\bfor\s*\([^;)]*\bof\b/],
  ['an allocating call', /\.(?:map|filter|slice|concat|forEach|reduce|flat|flatMap|entries|keys|values|sort|clone)\(|\bArray\.from\b|\bObject\.(?:keys|values|entries|assign)\b/],
];

test('update allocates nothing', () => {
  const { held, mesh, crowd, you, duty } = built();
  tell(held.root, HIGH);
  const f = [fist(), fist(0.6, [5, 1, 5]), fist(1, [59, 1.5, -9]), fist(1, [0, 1, 0])];
  // Every kind of frame once before counting: a tool, a missing one, the rope, yours.
  const frame = (k: number): void => {
    crowd.hands[0].fist = k % 3 === 0 ? null : f[0];
    crowd.hands[0].pose = k % 2 === 0 ? work('tend', 'fields') : work('pound', 'workshop');
    crowd.hands[1].fist = f[1];
    crowd.hands[1].pose = k % 4 < 2 ? work('tend', 'forestEdge') : work('bench', 'healer');
    crowd.hands[2].fist = f[2];
    crowd.hands[2].pose = k % 5 < 3 ? RING : null;
    you.fist = k % 7 === 0 ? null : f[3];
    you.figure = f[3].parent;
    you.working = k % 6 === 0 ? null : 'tend';
    duty.workTask = 'farm.till';
    duty.carried = k % 9 < 3 ? 'bowl' : k % 9 < 5 ? 'log' : null; // the log is not in the file: skipped
    f[0].rotation.y = k * 0.1;
    f[3].parent!.position.x = k * 0.01;
  };
  const poses = Array.from({ length: 140 }, (_, k) => k);
  for (let k = 0; k < 10; k++) {
    frame(k);
    held.update();
  }
  const spies = [
    vi.spyOn(THREE.Matrix4.prototype, 'clone'), vi.spyOn(THREE.Vector3.prototype, 'clone'), vi.spyOn(THREE.Quaternion.prototype, 'clone'),
    vi.spyOn(THREE.Color.prototype, 'clone'), vi.spyOn(Math, 'random'),
  ];
  let shown = 0;
  for (const k of poses) {
    frame(k);
    held.update();
    if (mesh.visible) shown++;
  }
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  expect(shown).toBeGreaterThan(100);
  // What it does itself, in every method a frame runs, and the tables it reads: nothing made.
  const proto = HeldThings.prototype as unknown as Record<string, unknown>;
  for (const [name, fn] of [
    ['update', proto.update], ['place', proto.place], ['placeRope', proto.placeRope], ['metres', proto.metres], ['idle', proto.idle],
    ['carry', proto.carry], ['shoulderOf', proto.shoulderOf], ['has', proto.has], ['heldByPerson', heldByPerson], ['heldByPlayer', heldByPlayer],
    ['carriedByPlayer', carriedByPlayer],
  ] as const) {
    const text = codeOf(fn);
    expect(text.length, name).toBeGreaterThan(20);
    for (const [what, re] of ALLOCATES) expect(re.test(text), `${name} makes ${what}`).toBe(false);
  }
});

// ---- the run

test("the run makes the held things, adds them to the scene only once they are aware of the atlas, and updates them after both figures' mixers", () => {
  const game = codeOnly(readFileSync('src/game/Game.ts', 'utf8'), true);
  expect(game).toContain('new HeldThings(');
  // The arrival: aware first (arrive marks the root), then into the scene, whose join tells it the values in force.
  const arrive = game.indexOf('.arrive(');
  expect(arrive).toBeGreaterThan(0);
  const join = game.indexOf('scene.add(this.heldThings.root)');
  expect(join).toBeGreaterThan(arrive);
  // Held before it joins: a compile that throws leaves it held, so nothing shows that no compile built.
  const hold = game.indexOf('this.heldThings.holdUntil(');
  expect(hold).toBeGreaterThan(arrive);
  expect(hold).toBeLessThan(join);
  // The renderer uploads the atlas (TextureUploader).
  expect(game).toMatch(/new HeldThings\(this\.peopleSystem\.view, this\.you, this\.duties, this\.view\.renderer\)/);
  expect(game.indexOf('onProps(')).toBeGreaterThan(0);
  expect(game.indexOf('onProps(')).toBeLessThan(arrive);
  // The frame: your figure, then the systems' draws (the people's mixers), then the held things, then the draw.
  const you = game.indexOf('this.you.update(p.x');
  const systems = game.indexOf('s.draw?.(dt, realDt)');
  const update = game.indexOf('this.heldThings.update(held !== null)');
  const draw = game.indexOf('this.view.draw()');
  expect(you).toBeGreaterThan(0);
  expect(systems).toBeGreaterThan(you);
  expect(update).toBeGreaterThan(systems);
  expect(draw).toBeGreaterThan(update);
  // Out of the scene before the scene is freed (it would free the shared atlas), in dispose.
  expect(game).toMatch(/this\.heldThings\.root\.removeFromParent\(\);\s*this\.heldThings\.dispose\(\);/);
});

test("a gesture occupies the hand temporarily, without clearing the carried item", () => {
  const { held, mesh, you, duty } = built();
  const { figure, fist } = figureWithArm(0.3, [2, 0, 1]);
  Object.assign(you, { fist, figure, working: null });
  Object.assign(duty, { carried: 'bowl' });
  held.update();
  expect(mesh.getVisibleAt(PLAYER)).toBe(true);
  held.update(true);
  expect(mesh.getVisibleAt(PLAYER)).toBe(false);
  held.update();
  expect(mesh.getVisibleAt(PLAYER)).toBe(true);
});

test("the axe you swing at a Husk (beta 15e) is in your fist while it swings and your body plays its stroke; not otherwise", () => {
  const { held, mesh, you, duty } = built();
  const { figure, fist: f } = figureWithArm(0.3, [2, 0, 1]);
  you.fist = f;
  you.figure = figure;
  Object.assign(duty, { workTask: null, workStep: 0, carried: null });
  you.working = 'pound';
  held.update();
  expect(mesh.getVisibleAt(PLAYER)).toBe(false); // no duty's task, no swing: nothing
  const swing = { swinging: true };
  held.axeSwing = swing;
  held.update();
  expect(mesh.getVisibleAt(PLAYER)).toBe(true);
  const axe = mesh.getMatrixAt(PLAYER, m4()).clone();
  swing.swinging = false;
  held.update();
  expect(mesh.getVisibleAt(PLAYER)).toBe(false);
  // Swinging, but your body not at the stroke (first person: no fist; or walking): nothing.
  swing.swinging = true;
  you.working = null;
  held.update();
  expect(mesh.getVisibleAt(PLAYER)).toBe(false);
  you.working = 'pound';
  held.update();
  mesh.getMatrixAt(PLAYER, m4()).elements.forEach((x, i) => expect(x, `element ${i}`).toBeCloseTo(axe.elements[i], 6));
});

test('the fitted plane follows the hand at the sawhorse only, reusing the one tool draw', () => {
  const { held, crowd } = built();
  const hand = crowd.hands[0];
  hand.fist = fist();
  hand.pose = work('pound', 'workshop', { action: 'saw' });
  held.update();
  expect(held.showing(0)).toBe(true);
  expect(drawCost(held.root).draws).toBe(1);
  hand.pose = work('pound', 'workshop', { action: 'saw', gait: 'walk' });
  held.update();
  expect(held.showing(0)).toBe(false);
  hand.pose = work('bench', 'workshop', { action: 'wheel' });
  held.update();
  expect(held.showing(0)).toBe(false);
});
