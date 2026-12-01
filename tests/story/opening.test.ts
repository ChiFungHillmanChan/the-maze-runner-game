import { expect, test } from 'vitest';
import * as THREE from 'three';
import { CONFIG } from '../../src/config';
import { ARM, ChaseRig, PIVOT_Y, talkClear } from '../../src/game/chase';
import { storyCage } from '../../src/game/cutscene';
import { CAR_H, CageView, YOKE_TOP, propParts } from '../../src/render/base';
import { ROPE_R, PULLEY_Y } from '../../src/render/base/lift';
import { Solid, type Slot } from '../../src/render/base/solid';
import { addYardThing } from '../../src/render/base/yard';
import { BASE_PROPS, BASE_SOLIDS, SPAWN } from '../../src/core/baseLayout';
import { buildLayout } from '../../src/core/layout';
import { edgeBox } from '../../src/core/wallBoxes';
import { CAST, type NpcId } from '../../src/people/cast';
import { PLAYER_BODY } from '../../src/render/playerFigure';
import { VIEW_FOV } from '../../src/render/scene';
import { SHAFT_DEPTH, SHAFT_SIDE } from '../../src/render/shaft';
import { headOf, loadKit, segmentToTriangles } from '../render/playerHead';
import { placeSpot } from '../../src/people/places';
import type { NpcPose } from '../../src/people/routine';
import { hasFlag, livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import { becomeRunner, newRunner } from '../../src/people/runner';
import type { StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { runBeats } from '../../src/story/beats';
import { TOUR_AGAIN_LINE, TOUR_AGAIN_REACH, TOUR_DONE, makeOpeningBeats } from '../../src/story/beats/opening';
import { F, mission } from '../../src/story/ids';
import { missionStatus } from '../../src/story/missions';
import { FACE_UP, checkScene, sceneEnd, sceneFrame, type AnchorCtx, type Scene, type SceneFrame, type SceneProbe } from '../../src/story/scene';
import { OPENING_SCENES } from '../../src/story/scenes/opening';
import { migrateStory, newStory } from '../../src/story/state';
import { TOUR_STOPS } from '../../src/story/tour';

const { ESCORT } = CONFIG;
const HATCH = BASE_PROPS.find((p) => p.id === 'cage')!;
const DEG = Math.PI / 180;

// The opening's beats read the day, the people block, the player and Rook's pose, so that is all the context holds.
const pose = (id: NpcId, x: number, z: number): NpcPose => ({ id, x, z, yaw: 0, gait: 'still', speed: 0, activity: 'idle', place: 'cage', onStage: true });
interface Rig {
  day: number;
  phase: 'day' | 'dusk' | 'night' | 'dawn';
  people: PeopleState;
  player: { x: number; z: number };
  rook: { x: number; z: number } | null;
  runner?: ReturnType<typeof newRunner>;
}
const rig = (over: Partial<Rig> = {}): Rig => ({ day: 1, phase: 'day', people: livePeople(newPeople()), player: { ...SPAWN }, rook: null, ...over });
const ctxOf = (r: Rig, dt = 1): StoryCtx =>
  ({
    tp: { day: r.day, phase: r.phase, t: 0 }, dt, people: r.people, story: newStory(),
    player: { ...r.player, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
    poses: r.rook ? [pose('rook', r.rook.x, r.rook.z)] : [], talking: null, runner: r.runner ?? newRunner(),
  }) as unknown as StoryCtx;
const step = (beats: ReturnType<typeof makeOpeningBeats>, r: Rig, inputs: StoryInput[] = [], dt = 1) => runBeats(beats, ctxOf(r, dt), inputs);
const kinds = (cues: readonly StoryCue[]) => cues.map((c) => (c.kind === 'scene' ? `scene:${c.id}` : c.kind === 'talk' ? `talk:${c.npc}` : c.kind));
const sceneDone = (id: 'trailer' | 'arrival', skipped = false): StoryInput => ({ kind: 'sceneDone', id, skipped });

test('a New Game plays the trailer, then arrival, then opens Rook\'s talk', () => {
  const beats = makeOpeningBeats();
  const r = rig();
  expect(kinds(step(beats, r).cues)).toEqual(['scene:trailer']);
  expect(kinds(step(beats, r).cues)).toEqual([]); // asked once, not every frame
  expect(hasFlag(r.people, mission('trailer'))).toBe(false);
  expect(kinds(step(beats, r, [sceneDone('trailer')]).cues)).toEqual(['scene:arrival']);
  expect(hasFlag(r.people, mission('trailer'))).toBe(true);
  expect(kinds(step(beats, r, [sceneDone('arrival')]).cues)).toEqual(['talk:rook']);
  // The arrival is done once Rook has given the rules, and not before.
  expect(hasFlag(r.people, mission('arrival'))).toBe(false);
  setFlag(r.people, F.rules, 1);
  step(beats, r);
  expect(hasFlag(r.people, mission('arrival'))).toBe(true);
  expect(missionStatus('place', r.people.story.flags, 1)).toBe('open');
});

test('the arrival names the people who watch: everyone who is in the base on day 1, and not Rook or the arrivals to come', () => {
  const r = rig();
  const arrival = step(makeOpeningBeats(), r, [sceneDone('trailer')]).cues[0];
  if (arrival.kind !== 'scene' || !arrival.site?.crowd) throw new Error('the arrival cue names no crowd');
  const crowd = arrival.site.crowd;
  expect(crowd.length).toBeGreaterThanOrEqual(8);
  expect(new Set(crowd).size).toBe(crowd.length);
  expect(crowd).not.toContain('rook');
  for (const d of CAST) if (d.arrivesOn !== undefined) expect(crowd, d.id).not.toContain(d.id);
  const scene = OPENING_SCENES.arrival!;
  for (const c of scene.cast) expect(crowd, `${c.who} is in the cast and the crowd`).not.toContain(c.who);
});

test('skipping the trailer gives the same state as watching it', () => {
  const run = (skipTrailer: boolean, skipArrival: boolean) => {
    const beats = makeOpeningBeats();
    const r = rig();
    const cues = [
      step(beats, r).cues, step(beats, r, [sceneDone('trailer', skipTrailer)]).cues, step(beats, r, [sceneDone('arrival', skipArrival)]).cues,
    ];
    return { flags: { ...r.people.story.flags }, cues: cues.map(kinds) };
  };
  // Watching it does the whole opening: the trailer is marked, the arrival follows, then Rook's talk.
  const watched = run(false, false);
  expect(watched).toEqual({ flags: { [mission('trailer')]: 1 }, cues: [['scene:trailer'], ['scene:arrival'], ['talk:rook']] });
  // And skipping either scene, or both, gives exactly that.
  for (const [skipTrailer, skipArrival] of [[true, false], [false, true], [true, true]]) expect(run(skipTrailer, skipArrival), `${skipTrailer} ${skipArrival}`).toEqual(watched);
});

test('a save past cycle 0 plays no opening', () => {
  const people = newPeople();
  migrateStory(people, 3, false, newRunner());
  const r = rig({ day: 4, people: livePeople(people) });
  const beats = makeOpeningBeats();
  expect(step(beats, r).cues).toEqual([]);
  expect(step(beats, r, [{ kind: 'dawn', cycle: 3 }]).cues).toEqual([]);
  // Nor does a later day with no marks at all: only day 1 opens the story.
  expect(step(makeOpeningBeats(), rig({ day: 2 })).cues).toEqual([]);
  // A day-1 save taken after the trailer (no trailer flag lost) does not replay it either.
  const watched = rig();
  setFlag(watched.people, mission('trailer'), 1);
  setFlag(watched.people, mission('arrival'), 1);
  expect(step(makeOpeningBeats(), watched).cues).toEqual([]);
});

test('the opening says the run opens on the trailer (opensOnScene) exactly where its first step cues it, from the save alone: never on a later day or past the trailer, and only one beat says it (R15)', () => {
  const past = rig();
  setFlag(past.people, mission('trailer'), 1);
  const later = livePeople(newPeople());
  migrateStory(later, 3, false, newRunner());
  for (const [name, r, opens] of [['new game', rig(), true], ['day 2', rig({ day: 2 }), false], ['past it', past, false], ['cycle 3', rig({ day: 4, people: later }), false]] as const) {
    const beats = makeOpeningBeats(), says = beats.filter((b) => b.opensOnScene?.(r.people, r.day) === true).map((b) => b.id);
    expect(says, name).toEqual(opens ? ['opening'] : []);
    expect(kinds(step(beats, r).cues).includes('scene:trailer'), name).toBe(opens);
  }
});

// --- The scenes ------------------------------------------------------------------------------------------------------

const crowdOf = (): readonly NpcId[] => {
  const cue = step(makeOpeningBeats(), rig(), [sceneDone('trailer')]).cues[0];
  if (cue.kind !== 'scene' || !cue.site?.crowd) throw new Error('no crowd');
  return cue.site.crowd;
};
const anchorsOf = (site: AnchorCtx['site'] = {}): AnchorCtx => ({
  player: { ...SPAWN }, npc: () => ({ ...SPAWN }), place: (p, slot) => placeSpot(p, slot), site,
});
const inside = (b: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
const probeFor = (seed: number, site: AnchorCtx['site']): SceneProbe => {
  const walls = Array.from(buildLayout(seed).fixed).flatMap((w, e) => (w ? [edgeBox(e)] : []));
  return { anchors: anchorsOf(site), blocked: (x, z) => BASE_SOLIDS.some((b) => inside(b, x, z)) || walls.some((b) => inside(b, x, z)) };
};
const trailer = OPENING_SCENES.trailer!, arrival = OPENING_SCENES.arrival!;

test('both scenes pass checkScene for the anchors of seeds 1..5', () => {
  const site = { crowd: [...crowdOf()] };
  for (const s of [trailer, arrival]) {
    expect(s.id === 'trailer' || s.id === 'arrival').toBe(true);
    expect(checkScene(s, [1, 2, 3, 4, 5].map((seed) => probeFor(seed, s.id === 'arrival' ? site : {})))).toEqual([]);
  }
});

test('the trailer is at most 10 s and its cage hatch is open at its end', () => {
  expect(trailer.length).toBeLessThanOrEqual(CONFIG.SCENES.trailerMax);
  expect(trailer.letterbox).toBe(true);
  const A = anchorsOf();
  const hatch = (t: number) => sceneFrame(trailer, t, A).props.find((p) => p.id === 'cage')?.state;
  expect(hatch(0)).toBe('shut');
  expect(hatch(trailer.length)).toBe('open');
  // It starts black, with the breathing and the chains heard on the way, and ends on black: the hand-back is under it.
  expect(sceneFrame(trailer, 0, A).fade).toBe(1);
  expect(sceneFrame(trailer, trailer.length, A).fade).toBe(1);
  const sounds = trailer.cues.flatMap((c) => (c.kind === 'sound' ? [c.id] : []));
  expect(sounds).toEqual(expect.arrayContaining(['chains', 'breath', 'cageLift']));
  // The camera's last frame is at the standing eye in the cage, in the light, before the black comes down.
  const cam = sceneFrame(trailer, trailer.length, A).cam;
  expect(cam.y).toBeCloseTo(CONFIG.PLAYER.eye);
  expect(Math.abs(cam.x - HATCH.x)).toBeLessThan(HATCH.w / 2);
  expect(Math.abs(cam.z - HATCH.z)).toBeLessThan(HATCH.d / 2);
  const dark = trailer.cues.filter((c) => c.kind === 'fade' && c.to === 1 && c.t > 0).map((c) => c.t);
  expect(dark.length).toBeGreaterThan(0);
  expect(sceneFrame(trailer, Math.min(...dark) - 0.1, A).fade).toBe(0);
  // The camera looks up from the cage floor, at the bottom of the shaft (render's depth), and the light flickers as it rises.
  const start = sceneFrame(trailer, 0, A).cam.y;
  expect(start).toBeGreaterThan(-SHAFT_DEPTH);
  expect(start).toBeLessThan(-SHAFT_DEPTH + CONFIG.PLAYER.eye);
  const levels = Array.from({ length: 80 }, (_, i) => sceneFrame(trailer, 1.8 + i * 0.07, A).lights);
  expect(Math.max(...levels) - Math.min(...levels)).toBeGreaterThan(0.3);
});

test('the trailer hands the player back outside every solid, the hatch\'s own box included', () => {
  const end = sceneEnd(trailer, anchorsOf());
  expect(BASE_SOLIDS.filter((b) => inside(b, end.x, end.z))).toEqual([]);
  // And not inside a wall of any of the first seeds' mazes either.
  for (const seed of [1, 2, 3, 4, 5]) expect(probeFor(seed, {}).blocked(end.x, end.z), `seed ${seed}`).toBe(false);
});

/** The height of the cage's floor at lift `lift`, from CageView itself (the hatch shut, as the trailer has it while the car rises). */
const carFloor = (() => {
  const v = new CageView();
  const car = v.getObjectByName('cageCar')!;
  return (lift: number): number => {
    v.storyPose(lift, 0);
    v.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(car).min.y;
  };
})();

test('the trailer\'s eye rides up with the car: from the moment it starts to rise it stays at least 1 m above the car\'s floor', () => {
  const A = anchorsOf();
  const rise = trailer.cues.find((c) => c.kind === 'prop' && c.id === 'cage' && c.state === 'rising')!.t;
  let lowest = Infinity;
  for (let t = rise; t <= trailer.length; t += 0.05) {
    const lift = storyCage(trailer, t)!.lift;
    lowest = Math.min(lowest, sceneFrame(trailer, t, A).cam.y - carFloor(lift));
  }
  expect(lowest).toBeGreaterThanOrEqual(1);
  // And the car is still while the eye stands up from the floor before it, so the eye never sinks under it.
  for (let t = 0; t < rise; t += 0.05) expect(storyCage(trailer, t)!.lift).toBe(0);
});

test('the trailer\'s car never rises into leaves that are not fully open: its top stays under them until the hatch has finished sliding', () => {
  const v = new CageView();
  const car = v.getObjectByName('cageCar')!, leaves = v.getObjectByName('cageLeaves')!;
  // The leaves' underside, read with them shut.
  v.storyPose(1, 0);
  v.updateMatrixWorld(true);
  const underside = new THREE.Box3().setFromObject(leaves, true).min.y;
  const carTop = (lift: number): number => {
    v.storyPose(lift, 0);
    v.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(car).max.y;
  };
  const openCue = trailer.cues.find((c) => c.kind === 'prop' && c.id === 'cage' && c.state === 'open')!;
  let reached = Infinity, parted = Infinity;
  for (let t = 0; t <= trailer.length; t += 0.05) {
    const { lift, hatch } = storyCage(trailer, t)!;
    if (carTop(lift) > underside) {
      reached = Math.min(reached, t);
      expect(hatch, `the car's top is above the leaves at t ${t.toFixed(2)} s with the hatch ${hatch.toFixed(2)} open`).toBe(1);
    }
    if (hatch >= 1) parted = Math.min(parted, t);
  }
  // The car does reach them in the trailer, and by then the hatch is open: that is not a vacuous pass.
  expect(reached).toBeLessThan(trailer.length);
  expect(parted).toBeLessThanOrEqual(reached);
  // The lamp's flicker never dims the sky once its light has come: no level below 1 is set after the leaves are apart.
  const apart = openCue.t + CONFIG.CAGE.hatch;
  expect(trailer.cues.filter((c) => c.kind === 'lights' && c.t > apart && c.level < 1)).toEqual([]);
  // And the hatch's open cue slides from its own time, the car still rising.
  expect(storyCage(trailer, openCue.t)!.lift).toBeLessThan(1);
  expect(storyCage(trailer, apart)!.hatch).toBe(1);
});

// --- The opening in third person ---------------------------------------------------------------------------------------

test('the trailer in third person: you stand on the car\'s floor all the way up', () => {
  const A = anchorsOf();
  const above: number[] = [];
  for (let t = 0; t <= trailer.length; t += 0.05) above.push(sceneFrame(trailer, t, A).you.y - carFloor(storyCage(trailer, t)!.lift));
  expect(Math.min(...above)).toBeGreaterThanOrEqual(-1e-6); // never under the car's bottom (carFloor is its Box3 min)
  expect(Math.max(...above)).toBeLessThan(0.1); // on the floor plate, not floating
  expect(Math.max(...above) - Math.min(...above)).toBeLessThan(1e-3); // riding it exactly: the same smoothstep as the lift
  // In the car's middle, standing still the whole way (never off the hatch's point, so your figure stands: R18).
  for (let t = 0; t <= trailer.length; t += 0.25) {
    const you = sceneFrame(trailer, t, A).you;
    expect(Math.hypot(you.x - HATCH.x, you.z - HATCH.z), `t ${t}`).toBeLessThan(1e-9);
  }
});

test('the trailer\'s third camera is above and behind you inside the shaft, looking down, and under the leaves until the hatch is open', () => {
  const A = anchorsOf();
  const v = new CageView();
  const leaves = v.getObjectByName('cageLeaves')!;
  v.storyPose(1, 0);
  v.updateMatrixWorld(true);
  const shut = new THREE.Box3().setFromObject(leaves, true);
  // The leaves shut span the hatch's opening, inside its curb: the camera rides up through it, never through the stone
  // round it, so it keeps the chase's clearance from the opening's edge.
  const opening = Math.min(shut.max.x - HATCH.x, HATCH.x - shut.min.x, shut.max.z - HATCH.z, HATCH.z - shut.min.z);
  expect(opening).toBeGreaterThan(1);
  let under = 0;
  for (let t = 0; t <= trailer.length; t += 0.05) {
    const f = sceneFrame(trailer, t, A), cam = f.third!, you = f.you;
    expect(cam.y - you.y, `t ${t}`).toBeCloseTo(2.6, 9);
    expect(cam.y - you.y).toBeGreaterThan(CONFIG.CHASE.headTop);
    expect(cam.lookY, `t ${t}`).toBeLessThan(cam.y);
    // Behind you: against the way you face.
    expect((cam.x - you.x) * Math.sin(you.yaw) - (cam.z - you.z) * Math.cos(you.yaw), `t ${t}`).toBeLessThan(-0.5);
    expect(Math.hypot(cam.x - HATCH.x, cam.z - HATCH.z), `t ${t}`).toBeLessThanOrEqual(SHAFT_SIDE / 2 - CONFIG.CHASE.clear);
    expect(Math.max(Math.abs(cam.x - HATCH.x), Math.abs(cam.z - HATCH.z)), `t ${t}`).toBeLessThanOrEqual(opening - CONFIG.CHASE.clear);
    if (storyCage(trailer, t)!.hatch < 1) {
      expect(cam.y, `t ${t}`).toBeLessThan(shut.min.y);
      under++;
    }
  }
  expect(under).toBeGreaterThan(0);
});

/** Every slot of the yard's solid kit as a plain double-sided material: the hatch as drawn is read for what is in its way, not how it is lit. */
const double = (): THREE.Material => new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
const DOUBLE: Record<Slot, THREE.Material> = { plaster: double(), wood: double(), tile: double(), thatch: double(), stone: double(), glass: double() };

/**
 * The hatch as the arrival films it (the car up, the hatch open), from render's own geometry: the car (its floor is its
 * first group, the timber; the rest is its iron: the cage, its gate, and the yoke and chains over it), the cage without its
 * yoke and chains (`body`), its floor's footprint and top, the hatch as drawn in look C (`look`, in the world, with the
 * turning sheave and drum as `wheels`) and every triangle of it (`tris`), and the legacy parts, for the ground only.
 */
const hatchAsArrival = (() => {
  let made: {
    car: THREE.Mesh; body: THREE.Box3; floor: THREE.Box3; iron: THREE.Box3[]; parts: THREE.Box3[];
    look: THREE.Mesh[]; wheels: THREE.Mesh; rope: THREE.Mesh; tris: THREE.Triangle[];
  } | null = null;
  return () => {
    if (made) return made;
    const v = new CageView();
    v.storyPose(1, 1);
    v.updateMatrixWorld(true);
    const car = v.getObjectByName('cageCar') as THREE.Mesh;
    const geo = car.geometry, pos = geo.getAttribute('position'), group = geo.groups[0];
    const floor = new THREE.Box3(), p = new THREE.Vector3();
    for (let i = group.start; i < group.start + group.count; i++) {
      floor.expandByPoint(p.fromBufferAttribute(pos, geo.index ? geo.index.getX(i) : i).applyMatrix4(car.matrixWorld));
    }
    // The iron: every part of it a box, merged unindexed, so each part is 36 vertices in a row (a box's 12 triangles).
    const ironGroup = geo.groups[1], iron: THREE.Box3[] = [];
    expect(geo.index).toBeNull();
    expect(ironGroup.count % 36).toBe(0);
    for (let at = ironGroup.start; at < ironGroup.start + ironGroup.count; at += 36) {
      const b = new THREE.Box3();
      for (let i = at; i < at + 36; i++) b.expandByPoint(p.fromBufferAttribute(pos, i).applyMatrix4(car.matrixWorld));
      iron.push(b);
    }
    // The cage without its yoke and chains: the floor and every iron part up to the top band (the old box round the car).
    const body = floor.clone();
    for (const b of iron) if (b.max.y <= floor.min.y + CAR_H + 1e-6) body.union(b);
    // The legacy curb has the drawn curb's footprint and top (CURB and CURB_H pinned in yard.test); the walkable tops are read from it.
    const { stone, plain } = propParts(HATCH);
    const parts = [...stone, ...plain].map(({ geo: g }) => {
      g.computeBoundingBox();
      return g.boundingBox!.clone();
    });
    // The hatch as drawn (part 3): already in world coordinates; the wheels are the view's own mesh, twinned where it stands.
    const kit = new Solid();
    addYardThing(kit, HATCH);
    const look = kit.meshes(DOUBLE);
    const real = v.getObjectByName('cageWheels') as THREE.Mesh;
    const wheels = new THREE.Mesh(real.geometry, DOUBLE.stone);
    wheels.matrixAutoUpdate = false;
    wheels.matrix.copy(real.matrixWorld);
    wheels.matrixWorld.copy(real.matrixWorld);
    // The rope hangs on the shaft's axis, the arrival camera's plane: its twin too, from the yoke's top to the sheave.
    const ropeReal = v.getObjectByName('cageRope') as THREE.Mesh;
    const rope = new THREE.Mesh(ropeReal.geometry, DOUBLE.stone);
    rope.matrixAutoUpdate = false;
    rope.matrix.copy(ropeReal.matrixWorld);
    rope.matrixWorld.copy(ropeReal.matrixWorld);
    const tris: THREE.Triangle[] = [];
    for (const m of [...look, wheels]) {
      const g = m.geometry, at = g.getAttribute('position'), index = g.index;
      const n = index ? index.count : at.count;
      const pt = (k: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(at, index ? index.getX(k) : k).applyMatrix4(m.matrixWorld);
      for (let k = 0; k + 2 < n; k += 3) tris.push(new THREE.Triangle(pt(k), pt(k + 1), pt(k + 2)));
    }
    made = { car, body, floor, iron, parts, look, wheels, rope, tris };
    return made;
  };
})();

/** What your feet would stand on at (x, z) in the arrival: the car's floor, the curb's top, the shaft's dark mouth (the hatch's parts under 1 m tall), or the grass at 0. */
const groundAt = (x: number, z: number): { top: number; what: 'floor' | 'curb' | 'mouth' | 'grass' } => {
  const { floor, parts } = hatchAsArrival();
  const over = (b: THREE.Box3) => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z;
  if (over(floor)) return { top: floor.max.y, what: 'floor' };
  let top = 0;
  for (const b of parts) if (b.max.y < 1 && over(b)) top = Math.max(top, b.max.y);
  return { top, what: top === 0 ? 'grass' : top < 0.1 ? 'mouth' : 'curb' };
};

test('the arrival in third person never walks your body through the car\'s iron: its way out is open, the waist rail too (R11)', () => {
  const A = anchorsOf({ crowd: [...crowdOf()] });
  const { iron } = hatchAsArrival();
  // You as a capsule standing on your feet: the player's radius round you, the chase's head top tall.
  const R = CONFIG.PLAYER.radius, H = CONFIG.CHASE.headTop;
  /** How far the capsule standing at (x, feet, z) is from the box `b`: under R, they meet. */
  const gap = (x: number, feet: number, z: number, b: THREE.Box3): number => {
    const dx = Math.max(b.min.x - x, 0, x - b.max.x), dz = Math.max(b.min.z - z, 0, z - b.max.z);
    const lo = feet + R, hi = feet + H - R, dy = Math.max(b.min.y - hi, 0, lo - b.max.y);
    return Math.hypot(dx, dy, dz);
  };
  expect(iron.length).toBeGreaterThan(20);
  let closest = Infinity, inCar = 0;
  for (let t = 0; t <= arrival.length + 1e-9; t += 0.02) {
    const you = sceneFrame(arrival, t, A).you;
    for (const b of iron) {
      const d = gap(you.x, you.y, you.z, b);
      expect(d, `t ${t.toFixed(2)}: your body through the iron at ${b.min.toArray().map((n) => n.toFixed(2))}`).toBeGreaterThan(R);
      closest = Math.min(closest, d - R);
    }
    if (Math.abs(you.x - HATCH.x) < 1 && Math.abs(you.z - HATCH.z) < 1) inCar++;
  }
  expect(inCar).toBeGreaterThan(0); // you do start in the car and step out of it: not a vacuous pass
  expect(closest).toBeLessThan(0.5);
});

/** Rook in the arrival: where his walk ends, and the first moment he stands there (read from the scene's own walk). */
const rookInArrival = (A: AnchorCtx): { end: SceneFrame['actors'][number]; arrives: number } => {
  const rook = (t: number) => sceneFrame(arrival, t, A).actors.find((a) => a.who === 'rook')!;
  const end = rook(arrival.length), there = (t: number) => Math.hypot(rook(t).x - end.x, rook(t).z - end.z) < 1e-9;
  // The first 0.01 s step that has him there, then halved down to the moment itself.
  let hi = 0;
  while (hi < arrival.length && !there(hi)) hi += 0.01;
  let lo = hi - 0.01;
  while (hi - lo > 1e-9) {
    const mid = (lo + hi) / 2;
    if (there(mid)) hi = mid;
    else lo = mid;
  }
  return { end, arrives: hi };
};

test('the arrival in third person: the chase behind you to the hand-back spot, then, as Rook reaches you, the talk\'s own framing to the end; you end on the spot facing its way (R12)', () => {
  const A = anchorsOf({ crowd: [...crowdOf()] });
  const third = arrival.third!, end = sceneEnd(arrival, A), { end: rook, arrives } = rookInArrival(A);
  // He does walk up, and reaches you a few seconds before the end, with his line to come.
  expect(arrives).toBeGreaterThan(15);
  expect(arrives).toBeLessThan(arrival.length - 2);
  expect(Math.hypot(rook.x - end.x, rook.z - end.z)).toBeCloseTo(2.2, 9);
  const rig = new ChaseRig(VIEW_FOV);
  let behind = 0, atPlay = 0, talk = 0;
  for (const { t } of third.camera) {
    const f = sceneFrame(arrival, t, A), cam = f.third!, you = f.you;
    if (t >= arrives - 1e-6) {
      // The talk's framing, exactly as ChaseRig.talk places it for you on the spot and Rook where he stops.
      expect(rig.talk({ x: you.x, z: you.z, yaw: you.yaw, pitch: 0 }, CONFIG.PLAYER.eye, rook.x, rook.z, [])).toBe(true);
      for (const k of ['x', 'y', 'z', 'lookX', 'lookY', 'lookZ', 'fov'] as const) expect(cam[k], `t ${t} ${k}`).toBeCloseTo(rig.cam[k], 9);
      talk++;
      continue;
    }
    // Before he reaches you: at the pivot over your feet, from the chase's arm away, straight behind you, 13° to 35° down.
    expect([cam.lookX, cam.lookY, cam.lookZ], `t ${t}`).toEqual([expect.closeTo(you.x, 9), expect.closeTo(you.y + PIVOT_Y, 6), expect.closeTo(you.z, 9)]);
    expect(Math.hypot(cam.x - cam.lookX, cam.y - cam.lookY, cam.z - cam.lookZ), `t ${t}`).toBeCloseTo(ARM, 6);
    const ahead = (cam.x - you.x) * Math.sin(you.yaw) - (cam.z - you.z) * Math.cos(you.yaw);
    const aside = (cam.x - you.x) * Math.cos(you.yaw) + (cam.z - you.z) * Math.sin(you.yaw);
    expect(ahead, `t ${t}`).toBeLessThan(0);
    expect(aside, `t ${t}`).toBeCloseTo(0, 6);
    const down = Math.asin((cam.y - cam.lookY) / ARM) / DEG;
    expect(down, `t ${t}`).toBeGreaterThanOrEqual(CONFIG.CHASE.down - 1e-6);
    expect(down, `t ${t}`).toBeLessThanOrEqual(35 + 1e-6);
    behind++;
    // On the hand-back spot (turned to the watchers, and waiting there for Rook) it is play's own chase.
    if (Math.hypot(you.x - end.x, you.z - end.z) <= CONFIG.SCENES.endEye) {
      expect(Math.abs(Math.hypot(cam.x - you.x, cam.z - you.z) - CONFIG.CHASE.back), `t ${t}`).toBeLessThanOrEqual(0.01);
      expect(ahead, `t ${t}`).toBeCloseTo(-CONFIG.CHASE.back, 6);
      expect(cam.y - you.y, `t ${t}`).toBeCloseTo(2.65, 6);
      atPlay++;
    }
  }
  expect(behind).toBeGreaterThanOrEqual(6);
  expect(atPlay).toBeGreaterThanOrEqual(3);
  expect(talk).toBeGreaterThanOrEqual(2);
  expect(third.camera.at(-1)!.t).toBe(arrival.length); // the last key is the talk's
  expect(third.camera.filter((k) => Math.abs(k.t - arrives) < 1e-6)).toHaveLength(1); // and it is there as he arrives
  // The talk's right-hand side is clear of the base's walls and props (no box meets the line from the midpoint between
  // you to the camera, grown by `clear`), so in play the talk takes that side too, as the scene's last frame does.
  const last = sceneFrame(arrival, arrival.length, A);
  expect(talkClear((last.you.x + rook.x) / 2, (last.you.z + rook.z) / 2, last.third!.x, last.third!.z, BASE_SOLIDS)).toBe(true);
  // You end on the hand-back spot, facing its way.
  expect(Math.hypot(last.you.x - end.x, last.you.y, last.you.z - end.z)).toBeLessThanOrEqual(CONFIG.SCENES.endEye);
  expect(last.you.yaw).toBeCloseTo(end.yaw, 9);
  expect(sceneFrame(arrival, third.you.at(-1)!.t, A).you).toEqual(last.you);
});

test('from the moment Rook reaches you to the end, the sight line to his eyes clears your real head by 0.1 m, and both heads are in the middle 80% of a 16:9 frame and its upper 60% (R12, R16)', () => {
  const A = anchorsOf({ crowd: [...crowdOf()] });
  const { arrives } = rookInArrival(A);
  // Your head: the kit's (each body a New Game offers), hair and all, the proportions on (tests/render/playerHead), placed
  // and turned as the scene has you. His eyes: FACE_UP.stand up, 0.2 m ahead of his feet (game/people FACE_AHEAD). His
  // head: his own body's from the chin up, as he stands.
  const kit = loadKit(), CLEAR = 0.1, FACE_AHEAD = 0.2;
  const yours = Object.values(PLAYER_BODY).map((id) => headOf(kit, id));
  const his = headOf(kit, CAST.find((d) => d.id === 'rook')!.body).framed;
  /** A figure's frame where it stands: a figure faces +z, turned to face `yaw` (a quarter turn of π − yaw about y). */
  const placed = (x: number, y: number, z: number, yaw: number) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI - yaw), new THREE.Vector3(1, 1, 1));
  let seen = 0;
  for (let t = arrives; t <= arrival.length + 1e-9; t += 0.25) {
    const f = sceneFrame(arrival, t, A), cam = f.third!, you = f.you, rook = f.actors.find((a) => a.who === 'rook')!;
    const eyes = new THREE.Vector3(rook.x + Math.sin(rook.yaw) * FACE_AHEAD, FACE_UP.stand, rook.z - Math.cos(rook.yaw) * FACE_AHEAD);
    const eye = new THREE.Vector3(cam.x, cam.y, cam.z), mine = placed(you.x, you.y, you.z, you.yaw), back = mine.clone().invert();
    for (const h of yours) {
      const pass = segmentToTriangles(eye.clone().applyMatrix4(back), eyes.clone().applyMatrix4(back), h.tris);
      expect(pass, `t ${t.toFixed(2)}: the sight line to his eyes past your head`).toBeGreaterThanOrEqual(CLEAR);
    }
    const camera = new THREE.PerspectiveCamera(cam.fov, 16 / 9, 0.1, 100);
    camera.position.copy(eye);
    camera.lookAt(cam.lookX, cam.lookY, cam.lookZ);
    camera.updateMatrixWorld();
    const heads = [['your head', yours.flatMap((h) => h.framed), mine], ['his head', his, placed(rook.x, 0, rook.z, rook.yaw)]] as const;
    for (const [who, points, at] of heads) {
      for (const p of points) {
        const ndc = p.clone().applyMatrix4(at).project(camera), where = `t ${t.toFixed(2)}: ${who} at ${ndc.x.toFixed(2)}, ${ndc.y.toFixed(2)}`;
        expect(Math.abs(ndc.x), where).toBeLessThanOrEqual(0.8);
        expect(ndc.y, where).toBeGreaterThanOrEqual(-0.2);
        expect(ndc.y, where).toBeLessThanOrEqual(1);
      }
    }
    seen++;
  }
  expect(seen).toBeGreaterThan(10); // the seconds of it
});

test('the arrival\'s third camera never looks through the car\'s rails or the headframe at a key, and its eye is never in a solid', () => {
  const A = anchorsOf({ crowd: [...crowdOf()] });
  const { car, body, look: drawn, wheels, rope, iron, floor, tris } = hatchAsArrival();
  // The car's way out is the side you step out of, toward the hand-back spot; its other three sides are barred.
  const out = sceneEnd(arrival, A).z > HATCH.z ? body.max.z : body.min.z;
  const rc = new THREE.Raycaster();
  let throughDoor = 0;
  for (const { t } of arrival.third!.camera) {
    const cam = sceneFrame(arrival, t, A).third!;
    const eye = new THREE.Vector3(cam.x, cam.y, cam.z), look = new THREE.Vector3(cam.lookX, cam.lookY, cam.lookZ);
    const dir = look.clone().sub(eye).normalize(), len = eye.distanceTo(look);
    // The line to you hits none of the car (its iron, its floor), nor any part of the hatch as drawn in look C (part 3): curb,
    // legs, beam, bearings, winch, rope run, bell, lamp, the turning sheave and drum, and the hanging rope; the legacy parts are no longer drawn.
    rc.set(eye, dir);
    rc.far = len;
    expect(rc.intersectObject(car, false).map((h) => h.point.toArray().map((n) => +n.toFixed(2))), `t ${t}`).toEqual([]);
    expect(rc.intersectObjects([...drawn, wheels, rope], false).map((h) => [h.object.name, ...h.point.toArray().map((n) => +n.toFixed(2))]), `t ${t}`).toEqual([]);
    // Where it passes one of the car's sides under the car's top, that side is the way out: never between the bars.
    for (const [axis, at] of [['x', body.min.x], ['x', body.max.x], ['z', body.min.z], ['z', body.max.z]] as const) {
      const s = (at - eye[axis]) / (look[axis] - eye[axis]);
      if (!(s >= 0 && s <= 1)) continue;
      const p = eye.clone().lerp(look, s), across = axis === 'x' ? p.z : p.x;
      if (across < body.min[axis === 'x' ? 'z' : 'x'] || across > body.max[axis === 'x' ? 'z' : 'x'] || p.y >= body.max.y) continue;
      expect([axis, at], `t ${t}: through the car's side at ${p.toArray().map((n) => n.toFixed(2))}`).toEqual(['z', out]);
      throughDoor++;
    }
  }
  expect(throughDoor).toBeGreaterThan(0); // some keys do look in at the way out: the check is not vacuous
  // No third camera eye stands in a solid, all the way through. The hatch's footprint is solid only to walk into (it is a
  // hole with no roof), so over it the eye must instead be clear of what stands there: the curb and the headframe
  // (propParts), and the car; each by the view camera's near plane (0.1 m).
  const NEAR = 0.1;
  // Each part of the car is read as itself, so the yoke and its chains are not a box over the whole car.
  // The cage's volume (`body`) stays too, so an eye inside the open cage fails, not only one inside a part of it.
  // The rope hangs on the shaft's axis, the camera's plane: a segment from the yoke's top to the sheave, as thick as the rope.
  const yokeTop = floor.min.y + CAR_H + YOKE_TOP;
  const ropeBox = new THREE.Box3(new THREE.Vector3(HATCH.x - ROPE_R, yokeTop, HATCH.z - ROPE_R), new THREE.Vector3(HATCH.x + ROPE_R, PULLEY_Y, HATCH.z + ROPE_R));
  const grown = [body, ...iron, floor, ropeBox].map((b) => b.clone().expandByScalar(NEAR));
  const onTriangle = new THREE.Vector3();
  const hatchBox = BASE_SOLIDS.find((b) => inside(b, HATCH.x, HATCH.z))!;
  const others = BASE_SOLIDS.filter((b) => b !== hatchBox);
  let overHatch = 0, sampled = 0, checked = 0;
  for (let t = 0; t <= arrival.length; t += 0.05) {
    const eye = sceneFrame(arrival, t, A).third!;
    expect(others.filter((b) => inside(b, eye.x, eye.z)), `t ${t}`).toEqual([]);
    const at = new THREE.Vector3(eye.x, eye.y, eye.z);
    expect(grown.findIndex((b) => b.containsPoint(at)), `t ${t}`).toBe(-1);
    if (inside(hatchBox, eye.x, eye.z)) overHatch++;
    // And every triangle of the hatch as drawn (the curb, the headframe, the winch, the wheels...) is the near plane away, within 4 m of it.
    if (Math.hypot(eye.x - HATCH.x, eye.z - HATCH.z) > 4) continue;
    sampled++;
    let nearest = Infinity;
    for (const tri of tris) {
      tri.closestPointToPoint(at, onTriangle);
      nearest = Math.min(nearest, onTriangle.distanceTo(at));
      checked++;
    }
    expect(nearest, `t ${t}: the eye is ${nearest.toFixed(3)} m from a triangle of the hatch`).toBeGreaterThanOrEqual(NEAR);
  }
  expect(overHatch).toBeGreaterThan(0); // the climb out does pass over the hatch: the check is not vacuous
  expect(sampled).toBeGreaterThan(0); // and the triangle check ran on samples, over triangles
  expect(checked).toBeGreaterThan(0);
});

test('the arrival in third person: your feet stand on the car\'s floor, the curb\'s top and the grass, stepping between them only at their edges (R9)', () => {
  const A = anchorsOf({ crowd: [...crowdOf()] });
  // Within TOL of what is under them, never sunk further into it; higher than that only within EDGE of a step edge (a
  // spot where what is underfoot stands more than TOL higher or lower), the step itself: no glide over a level.
  const TOL = 0.05, EDGE = 0.5;
  const nearEdge = (x: number, z: number): boolean => {
    const here = groundAt(x, z).top;
    for (let r = 0.05; r <= EDGE + 1e-9; r += 0.05) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * 2 * Math.PI;
        if (Math.abs(groundAt(x + r * Math.cos(a), z + r * Math.sin(a)).top - here) > TOL) return true;
      }
    }
    return false;
  };
  // Every key stands exactly on something real, never on the shaft's dark mouth (which pins opening.ts's CAR_FLOOR and
  // CURB_TOP to render's geometry).
  for (const { t } of arrival.third!.you) {
    const you = sceneFrame(arrival, t, A).you, under = groundAt(you.x, you.z);
    expect(Math.abs(you.y - under.top), `the key at ${t} s`).toBeLessThanOrEqual(1e-6);
    expect(under.what, `the key at ${t} s`).not.toBe('mouth');
  }
  const on = { floor: 0, curb: 0, mouth: 0, grass: 0 };
  let stepping = 0;
  for (let t = 0; t <= arrival.length + 1e-9; t += 0.02) {
    const you = sceneFrame(arrival, t, A).you, under = groundAt(you.x, you.z), above = you.y - under.top;
    const at = `t ${t.toFixed(2)}: feet ${above.toFixed(3)} m over the ${under.what} at (${you.x.toFixed(2)}, ${you.z.toFixed(2)})`;
    expect(above, at).toBeGreaterThanOrEqual(-TOL);
    if (above > TOL) {
      expect(nearEdge(you.x, you.z), `${at}, away from any step`).toBe(true);
      stepping++;
    } else {
      on[under.what]++;
    }
  }
  // You do stand on each of them, and never on the hole; the steps are short.
  expect(on.floor).toBeGreaterThan(0);
  expect(on.curb).toBeGreaterThan(0);
  expect(on.grass).toBeGreaterThan(0);
  expect(on.mouth).toBe(0);
  expect(stepping * 0.02).toBeLessThan(1);
});

test('the arrival is about 25 s, with no one at the rim: the hatch is open and the player is handed back south of it', () => {
  expect(arrival.length).toBeGreaterThanOrEqual(22);
  expect(arrival.length).toBeLessThanOrEqual(28);
  expect(arrival.letterbox).toBe(true);
  const A = anchorsOf({ crowd: [...crowdOf()] });
  expect(sceneFrame(arrival, 0, A).props.find((p) => p.id === 'cage')?.state).toBe('open');
  // The player is handed back at SPAWN, looking toward the crowd (west of the hatch), as the camera's last key says.
  const end = sceneEnd(arrival, A);
  expect(Math.hypot(end.x - SPAWN.x, end.z - SPAWN.z)).toBeLessThan(0.05);
  expect(Math.sin(end.yaw)).toBeLessThan(-0.9);
});

/** Who stands within 20 m of the cage while the hatch opens: the whole trailer, and the arrival until the camera has climbed clear of the cage. */
function facesAtHatch(s: Scene, A: AnchorCtx): { until: number; frames: number; faces: string[] } {
  let until = s.length;
  if (s.id === 'arrival') {
    for (let t = 0; t <= s.length; t += 0.25) {
      const cam = sceneFrame(s, t, A).cam;
      if (Math.hypot(cam.x - HATCH.x, cam.z - HATCH.z) > HATCH.w / 2 + 0.5) { until = t; break; }
    }
  }
  const faces: string[] = [];
  let frames = 0;
  for (let t = 0; t <= until; t += 0.25) {
    for (const a of sceneFrame(s, t, A).actors) {
      frames++;
      if (Math.hypot(a.x - HATCH.x, a.z - HATCH.z) < 20) faces.push(`${a.who} at ${t}`);
    }
  }
  return { until, frames, faces };
}

test('no faces at the hatch: while the hatch opens every actor is 20 m or more from the cage', () => {
  const A = anchorsOf({ crowd: [...crowdOf()] });
  const rimAt = { ref: { place: 'cage' as const, slot: 0 }, fwd: 1 };
  // The check is not vacuous: it sees the people (the arrival's watchers all stand through the climb) and the climb takes seconds.
  const seen = facesAtHatch(arrival, A);
  expect(seen.until).toBeGreaterThan(3);
  expect(seen.until).toBeLessThan(arrival.length / 2);
  expect(seen.frames).toBeGreaterThanOrEqual(crowdOf().length * 10);
  expect(seen.faces).toEqual([]);
  expect(facesAtHatch(trailer, A).faces).toEqual([]);
  // And it catches the defect it names: Rook or a crowd member at the rim, in either scene.
  const rookAtRim: Scene = { ...arrival, cast: arrival.cast.map((c) => (c.who === 'rook' ? { ...c, at: rimAt } : c)) };
  expect(facesAtHatch(rookAtRim, A).faces.length).toBeGreaterThan(0);
  const crowdAtRim: Scene = { ...arrival, crowd: { ...arrival.crowd!, at: rimAt } };
  expect(facesAtHatch(crowdAtRim, A).faces.length).toBeGreaterThan(0);
  const faceInTrailer: Scene = { ...trailer, cast: [{ who: 'rook', at: rimAt }] };
  expect(facesAtHatch(faceInTrailer, A).faces.length).toBeGreaterThan(0);
  // Rook is the one who comes: he starts among the watchers and ends beside the player, never at the rim.
  const rook = (t: number) => sceneFrame(arrival, t, A).actors.find((a) => a.who === 'rook')!;
  const from = rook(0), to = rook(arrival.length);
  expect(Math.hypot(from.x - HATCH.x, from.z - HATCH.z)).toBeGreaterThanOrEqual(20);
  const at = sceneEnd(arrival, A);
  expect(Math.hypot(to.x - at.x, to.z - at.z)).toBeLessThan(3);
  expect(Math.hypot(to.x - at.x, to.z - at.z)).toBeGreaterThan(1);
  // He has arrived, and is talking, by the time he speaks.
  const speaks = arrival.lines.find((l) => l.who === 'rook')!.t;
  expect(rook(speaks)).toMatchObject({ x: to.x, z: to.z, motion: 'talk' });
  // He puts his tool down before he walks, and the crowd stands still while he does.
  expect(rook(arrival.marks.find((m) => m.who === 'rook' && !m.to)!.t + 0.1).motion).toBe('pickUp');
  const mid = rook(arrival.length / 2 + 2);
  expect(mid.motion).toBe('walk');
  const crowdAt = (t: number) => sceneFrame(arrival, t, A).actors.filter((a) => crowdOf().includes(a.who));
  expect(crowdAt(4)).toEqual(crowdAt(20));
});

/** What is wrong with a scene's talk if it is a welcome speech: more than Rook's one line to the player, a long speech by anyone, or a welcome in the words. */
function welcomeFaults(s: Scene): string[] {
  const faults: string[] = [];
  const said = s.lines.filter((l) => l.who !== null && l.who !== 'you');
  const rook = said.filter((l) => l.who === 'rook'), others = said.filter((l) => l.who !== 'rook');
  if (rook.length > 1) faults.push('Rook speaks more than once');
  if (rook.some((l) => l.text.length >= 60)) faults.push('Rook makes a speech');
  if (others.length > 2) faults.push(`${others.length} watchers speak`);
  if (others.some((l) => l.text.length > 40)) faults.push('a watcher makes a speech');
  if (others.reduce((n, l) => n + l.text.length, 0) > 60) faults.push('the watchers say too much between them');
  if (s.lines.some((l) => l.text.length >= 70)) faults.push('a long line');
  const all = s.lines.map((l) => l.text).join(' ');
  if (/welcome|glad (you|to)|our home|everyone|all of us|rules?\b|maze|husk|safe here/i.test(all)) faults.push('the words of a welcome');
  return faults;
}

test('the arrival has no welcome speech: Rook is the only one who speaks to the player, in one short line', () => {
  expect(arrival.lines.filter((l) => l.who === 'rook')).toHaveLength(1);
  expect(welcomeFaults(arrival)).toEqual([]);
  expect(welcomeFaults(trailer)).toEqual([]);
  // The check catches each way to write one.
  const speech = (who: 'mara' | 'rook', text: string): Scene => ({ ...arrival, lines: [...arrival.lines, { t: 0, who, text }] });
  expect(welcomeFaults(speech('mara', 'Welcome to our home. We are all so glad you came, and we will look after you.'))).not.toEqual([]);
  expect(welcomeFaults(speech('rook', 'Hello.'))).not.toEqual([]);
  expect(welcomeFaults({ ...arrival, lines: arrival.lines.map((l) => (l.who === 'rook' ? { ...l, text: "Welcome. I'm Rook." } : l)) })).not.toEqual([]);
  expect(welcomeFaults({ ...arrival, lines: [...arrival.lines, { t: 0, who: 'kit', text: 'Look.' }, { t: 0, who: 'fen', text: 'Hush.' }] })).not.toEqual([]);
});

// --- The tour --------------------------------------------------------------------------------------------------------

const stopSpot = (i: number) => placeSpot(TOUR_STOPS[i].place, TOUR_STOPS[i].slot);
const toursOn = (): Rig => {
  const r = rig();
  setFlag(r.people, F.rules, 1);
  setFlag(r.people, F.tour, 1);
  return r;
};

test('the tour has the five stops of C33, in order, each with one short line', () => {
  expect(TOUR_STOPS.map((s) => s.place)).toEqual(['cookhouse', 'fields', 'healer', 'chartHouse', 'campfire']);
  for (const s of TOUR_STOPS) {
    expect(Number.isInteger(s.slot)).toBe(true);
    expect(() => placeSpot(s.place, s.slot)).not.toThrow();
    expect(s.line.length).toBeGreaterThan(10);
    expect(s.line.length).toBeLessThan(120);
  }
  // Nothing in the tour names the whisperers before Kit's tip, or the maze's secrets.
  const all = TOUR_STOPS.map((s) => s.line).join(' ');
  for (const who of ['dace', 'lio', 'wren']) expect(all.toLowerCase()).not.toContain(who);
});

test('the tour visits its stops in order and ends when you walk off', () => {
  const beats = makeOpeningBeats();
  const r = toursOn();
  const guide = (out: ReturnType<typeof step>) => out.stage.find((s) => s.id === 'rook');

  // Before the tour flag nothing is staged.
  const early = rig();
  setFlag(early.people, F.rules, 1);
  expect(guide(step(makeOpeningBeats(), early))).toBeUndefined();

  for (let i = 0; i < TOUR_STOPS.length; i++) {
    // Rook is guiding toward stop i: his route ends at it, and no line plays while you are away from it.
    r.player = { x: stopSpot(i).x + ESCORT.tourReach + 3, z: stopSpot(i).z };
    r.rook = { x: stopSpot(i).x + ESCORT.tourReach + 1, z: stopSpot(i).z };
    const going = step(beats, r);
    const call = guide(going);
    expect(call?.role.kind, `stop ${i}`).toBe('guide');
    if (call?.role.kind === 'guide') {
      const last = call.role.route[call.role.route.length - 1];
      expect(Math.hypot(last.x - stopSpot(i).x, last.z - stopSpot(i).z)).toBeLessThan(0.01);
    }
    expect(going.cues.filter((c) => c.kind === 'say')).toEqual([]);
    // You arrive, and so does he: his line plays, once.
    r.player = { x: stopSpot(i).x + ESCORT.tourReach - 0.5, z: stopSpot(i).z };
    r.rook = { ...stopSpot(i) };
    const at = step(beats, r);
    expect(at.cues.filter((c) => c.kind === 'say')).toEqual([{ kind: 'say', who: 'rook', text: TOUR_STOPS[i].line }]);
    expect(step(beats, r).cues.filter((c) => c.kind === 'say' && c.text === TOUR_STOPS[i].line)).toEqual([]);
  }
  // At the last stop the tour is over: Rook is let go.
  expect(guide(step(beats, r))).toBeUndefined();

  // Walking off: tourLeave m from Rook for 5 s ends it, and a short return in between does not.
  const b2 = makeOpeningBeats();
  const w = toursOn();
  w.rook = { ...placeSpot('cage', 0) };
  w.player = { x: w.rook.x + ESCORT.tourLeave + 2, z: w.rook.z };
  for (let s = 0; s < 4; s++) expect(guide(step(b2, w)), `second ${s}`).toBeDefined();
  w.player = { x: w.rook.x + 3, z: w.rook.z };
  step(b2, w); // back within reach: the count starts again
  w.player = { x: w.rook.x + ESCORT.tourLeave + 2, z: w.rook.z };
  for (let s = 0; s < 4; s++) expect(guide(step(b2, w)), `again ${s}`).toBeDefined();
  const gone = step(b2, w);
  expect(guide(gone)).toBeUndefined();
  expect(gone.cues.filter((c) => c.kind === 'say')).toHaveLength(1);
  expect(guide(step(b2, w))).toBeUndefined();
});

test('the tour needs Rook with you at a stop, and one flagged on an earlier day never restarts', () => {
  const beats = makeOpeningBeats();
  const r = toursOn();
  // You run ahead to the first stop while Rook is still far behind: no line, and he is still guiding.
  r.player = { ...stopSpot(0) };
  r.rook = { x: stopSpot(0).x + ESCORT.tourReach * 4, z: stopSpot(0).z };
  const early = step(beats, r);
  expect(early.cues.filter((c) => c.kind === 'say')).toEqual([]);
  expect(early.stage.find((s) => s.id === 'rook')).toBeDefined();
  // A tour begun on day 1 (a dawn save reloaded on day 2) is not begun again.
  const later = rig({ day: 2, people: r.people, rook: r.rook, player: r.player });
  expect(step(makeOpeningBeats(), later).stage).toEqual([]);
});

test('the tour ends at dusk and lets Rook go; a dusk save with the tour unfinished does not restart it', () => {
  const guide = (out: ReturnType<typeof step>) => out.stage.find((x) => x.id === 'rook');
  const beats = makeOpeningBeats();
  const r = toursOn();
  r.rook = { ...stopSpot(0) };
  r.player = { x: r.rook.x + 2, z: r.rook.z };
  // Daytime, mid-tour, you with him: he guides.
  expect(guide(step(beats, r))).toBeDefined();
  // Dusk comes with you still at his side: the tour is over, he is released, and it says nothing.
  r.phase = 'dusk';
  const dusk = step(beats, r);
  expect(guide(dusk)).toBeUndefined();
  expect(dusk.stage).toEqual([]);
  // Through the night and the next dawn, however close you stand, he stays released.
  for (const phase of ['night', 'dawn'] as const) {
    r.phase = phase;
    expect(guide(step(beats, r)), phase).toBeUndefined();
  }
  // The stop's line does not play at night either, though you stand at it.
  r.rook = { ...stopSpot(1) };
  r.player = { ...stopSpot(1) };
  expect(step(beats, r).cues.filter((c) => c.kind === 'say')).toEqual([]);

  // A dusk save restored with the tour flag set and nothing finished (fresh beats): still no tour.
  for (const phase of ['dusk', 'night'] as const) {
    const restored = toursOn();
    restored.phase = phase;
    restored.rook = { ...stopSpot(0) };
    restored.player = { ...stopSpot(0) };
    const out = step(makeOpeningBeats(), restored);
    expect(guide(out), phase).toBeUndefined();
    expect(out.cues.filter((c) => c.kind === 'say'), phase).toEqual([]);
  }
});

test('an unfinished tour is not lost: on a later day, by day, Rook offers it again once as you come up to him, and it runs afresh', () => {
  const guide = (out: ReturnType<typeof step>) => out.stage.find((x) => x.id === 'rook');
  const says = (out: ReturnType<typeof step>) => out.cues.flatMap((c) => (c.kind === 'say' ? [c.text] : []));
  const r = toursOn(); // begun on day 1, cut off by the dusk before its last stop
  r.day = 2;
  r.rook = { ...placeSpot('cage', 0) };
  r.player = { x: r.rook.x + TOUR_AGAIN_REACH + 1, z: r.rook.z };
  const beats = makeOpeningBeats();
  expect([guide(step(beats, r)), says(step(beats, r))]).toEqual([undefined, []]); // too far off: nothing
  r.player = { x: r.rook.x + TOUR_AGAIN_REACH - 1, z: r.rook.z };
  const offered = step(beats, r);
  expect(says(offered)).toEqual([TOUR_AGAIN_LINE]);
  expect(r.people.story.flags[F.tour]).toBe(2);
  expect(guide(step(beats, r))?.role.kind).toBe('guide'); // he leads again, toward the first stop
  // Walk away: it ends for today, and is not offered again today.
  r.player = { x: r.rook.x + ESCORT.tourLeave + 2, z: r.rook.z };
  for (let s = 0; s < 6; s++) step(beats, r);
  r.player = { x: r.rook.x + 1, z: r.rook.z };
  expect([guide(step(beats, r)), says(step(beats, r))]).toEqual([undefined, []]);
  // The next day, once more; at dusk, never.
  r.day = 3;
  r.phase = 'dusk';
  expect(says(step(beats, r))).toEqual([]);
  r.phase = 'day';
  expect(says(step(beats, r))).toEqual([TOUR_AGAIN_LINE]);
  // A tour that reached its last stop is done for good, and a runner is past it.
  const finished = toursOn();
  setFlag(finished.people, TOUR_DONE, 1);
  Object.assign(finished, { day: 2, rook: { ...placeSpot('cage', 0) }, player: { ...placeSpot('cage', 0) } });
  expect(says(step(makeOpeningBeats(), finished))).toEqual([]);
  const runner = newRunner();
  becomeRunner(runner, 2, 25);
  const past = toursOn();
  Object.assign(past, { day: 3, rook: { ...placeSpot('cage', 0) }, player: { ...placeSpot('cage', 0) }, runner });
  expect(says(step(makeOpeningBeats(), past))).toEqual([]);
});

test('the tour marks itself done at its last stop', () => {
  const beats = makeOpeningBeats();
  const r = toursOn();
  for (let i = 0; i < TOUR_STOPS.length; i++) {
    expect(hasFlag(r.people, TOUR_DONE), `before stop ${i}`).toBe(false);
    r.rook = { ...stopSpot(i) };
    r.player = { ...stopSpot(i) };
    step(beats, r);
  }
  expect(hasFlag(r.people, TOUR_DONE)).toBe(true);
});

test("the guide's place while the arrival is open is Rook where he stands, in the beat's own target, rewritten each step (guide review M6)", () => {
  const beats = makeOpeningBeats();
  const r = rig({ rook: { x: SPAWN.x + 4, z: SPAWN.z } });
  setFlag(r.people, mission('trailer'), 1);
  expect(missionStatus('arrival', r.people.story.flags, 1)).toBe('open');
  const first = step(beats, r).hud.target!;
  expect(first).toEqual({ x: SPAWN.x + 4, z: SPAWN.z, label: 'Rook', mission: 'arrival' });
  r.rook = { x: SPAWN.x + 6, z: SPAWN.z + 1 };
  const next = step(beats, r).hud.target!;
  expect(next).toBe(first); // no new target a step
  expect(next).toEqual({ x: SPAWN.x + 6, z: SPAWN.z + 1, label: 'Rook', mission: 'arrival' });
});
