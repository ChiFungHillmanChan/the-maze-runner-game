import * as THREE from 'three';
import { expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import {
  CELL_COUNT, DIRS, SIDE_UNIT, YARD_CENTRE, anchorOf, cellCenter, cellXY, edgeBetween, edgeCells, edgeCenter, neighbor, worldToCell,
} from '../../src/core/grid';
import { newAir } from '../../src/core/hiding';
import { isActive } from '../../src/core/husk';
import { segmentClear } from '../../src/core/los';
import { bfsDistances } from '../../src/core/pathfind';
import { inSealed } from '../../src/core/sealed';
import { isYard, ringDist, SECTORS } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { HuskMesh, SINK_SECONDS } from '../../src/render/husk';
import { NO_RAG } from '../../src/render/husk/herd';
import { liveBoxSource } from '../../src/game/collision';
import { FIRST_STARE, HUNT, HUSK_POOL, MEET, NightFlow, STARE_MAX, STARE_MORE, sightRange, spawnHusks } from '../../src/game/nightFlow';
import { newPlayer } from '../../src/game/player';
import type { NpcId } from '../../src/people/cast';
import { HUSK_COUNT, HUSK_LOOKS, MAX_HUSKS, NO_LOOK, OWN_HUSK, huskHomes, huskIdsOut, huskLook } from '../../src/people/husks';
import type { StoryCue } from '../../src/story/beat';
import { STAND_HUSKS, standLook } from '../../src/story/exitStand';
import { TWENTY_FIRST, TWENTY_FIRST_LOOK } from '../../src/story/husks';
import { FOLLOW_AFTER, homeStep, newHomeWatch } from '../../src/story/homing';
import { newPeople } from '../../src/people/state';

/** The run's own walls (RunState) with the core door never opened. */
const SHUT = { coreDoorOpen: false };
/** The core door's pose while the run has it shut (coreDoorPoseAt). */
const SHUT_POSE = 1;

const W = createWorld(7);
/** Every night's Husks when the flow is told nothing of who has come: the ten (beta §7.6). */
const ALL = HUSK_COUNT;
/**
 * Every id a run can have (MAX_HUSKS): the crowd the AI tests below were written for (the old twenty). A flow told to
 * raise them all steps them exactly as before the beta, which is what keeps the build's Husk AI pinned (nightHash).
 */
const CROWD: readonly number[] = [...Array(MAX_HUSKS).keys()];

test('the ten Husks, each on its own home burrow, every night; the world keeps its 90 burrows', () => {
  expect(W.burrows).toHaveLength(CONFIG.HUSKS.perZone * SECTORS.length);
  const homes = huskHomes(W);
  for (const n of [1, 4, 7, 9, 40]) {
    const husks = spawnHusks(W, n);
    expect(husks.map((h) => h.id)).toEqual([...Array(ALL).keys()]);
    husks.forEach((h, i) => expect({ x: h.x, z: h.z }).toEqual(cellCenter(homes[i])));
  }
  const two = spawnHusks(W, 3, [0, 13]);
  expect(two.map((h) => h.id)).toEqual([0, 13]);
  for (const h of two) expect({ x: h.x, z: h.z }).toEqual(cellCenter(homes[h.id]));
});

test('the pool: every Husk a run can have (twenty) and two for debug H; an idle figure wears no one\'s rag', () => {
  expect(HUSK_POOL).toBe(22);
  expect(NO_RAG).toBe(NO_LOOK.rag);
});

/** A flow told who walks, as Game tells it: huskIdsOut on `people` and the run's cut list `extra`, dressed by it too. */
const peopleFlow = (people = newPeople(), extra: NpcId[] = []) => {
  const scene = new THREE.Scene();
  const flow = new NightFlow(W, scene, new THREE.Group(), SHUT, CONFIG.HUSKS.lights, (d) => huskIdsOut(people, d, extra));
  flow.lookOf = (id) => huskLook(id, extra);
  return { scene, people, extra, flow };
};
/** The figure each of tonight's Husks wears: NightFlow keeps them by index. */
const figures = (flow: NightFlow): HuskMesh[] => (flow as unknown as { meshes: HuskMesh[] }).meshes;

test('the ten rise every night; a person cut this run rises as NPC_11 from the night they were cut, in their look', () => {
  const { people, extra, flow } = peopleFlow();
  flow.sync(night(3));
  expect(flow.husks.map((h) => h.id)).toEqual([...Array(10).keys()]);
  people.story.flags['dropped.tove'] = 4;
  extra.push('tove');
  flow.dawn();
  flow.sync(night(4));
  expect(flow.husks.map((h) => h.id)).toEqual([...Array(11).keys()]);
  flow.husks.forEach((h, i) => {
    expect(figures(flow)[i].rag).toBe(huskLook(h.id, extra).rag);
    expect(figures(flow)[i].size).toBe(huskLook(h.id, extra).size);
  });
  expect(figures(flow)[10].rag).toBe(HUSK_LOOKS.tove.rag);
});

test('debug H after a ten-Husk night: ids from 20, never an owner\'s, until the pool of 22 is full', () => {
  const { flow } = peopleFlow();
  flow.sync(night(3));
  const p = newPlayer(SPOT.cell);
  expect(flow.debugSpawn(p, night(3))).toBe('Husk 20 out of the nearest burrow');
  while (flow.husks.length < HUSK_POOL) expect(flow.debugSpawn(p, night(3))).toMatch(/^Husk \d+ out/);
  expect(flow.husks).toHaveLength(22);
  expect(flow.husks.slice(10).map((h) => h.id)).toEqual([...Array(12).keys()].map((i) => 20 + i));
  expect(flow.debugSpawn(p, night(3))).toBe('The Husk pool is full (22)');
});
test('sight range follows lantern', () => { expect(sightRange(true)).toBe(30); expect(sightRange(false)).toBe(8); });

/** Night `day` at `t`, by default once its Husks have risen (CONFIG.NIGHTS.riseAt). */
const night = (day: number, t = 20): TimePoint => ({ day, phase: 'night', t });
const dayTime = (day: number): TimePoint => ({ day, phase: 'day', t: 10 });
/** The hide spot nearest the Yard: far from every burrow, so no Husk reaches it within a few steps. */
const SPOT = [...W.hideSpots].sort((a, b) => ringDist(a.cell) - ringDist(b.cell))[0];
/** A flow raising the ten, or `ids` every night (CROWD: the old twenty the AI tests were written for). */
const make = (ids?: readonly number[]) => {
  const scene = new THREE.Scene();
  const veil = new THREE.Group();
  return { scene, veil, flow: new NightFlow(W, scene, veil, SHUT, CONFIG.HUSKS.lights, ids ? () => ids : undefined) };
};
/** How far `p` stands from the centre of SPOT's cell toward SPOT's wall. */
const towardWall = (p: { x: number; z: number }) => {
  const c = cellCenter(SPOT.cell), [nx, nz] = SIDE_UNIT[SPOT.side];
  return (p.x - c.x) * nx + (p.z - c.z) * nz;
};
const facingOut = (yaw: number) => {
  const [nx, nz] = SIDE_UNIT[SPOT.side];
  return Math.sin(yaw) * -nx + -Math.cos(yaw) * -nz;
};
const pointLights = (o: THREE.Object3D) => {
  const out: THREE.PointLight[] = [];
  o.traverse((c) => { if (c instanceof THREE.PointLight) out.push(c); });
  return out;
};
const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent));
/** Lets tonight's Husks finish rising out of their burrows. */
const risen = (flow: NightFlow, p: ReturnType<typeof newPlayer>, boxes: ReturnType<typeof liveBoxSource>) => {
  for (let t = 0; t < CONFIG.HUSK.emerge + 0.05; t += 0.1) flow.step(0.1, false, p, boxes);
};

test('sync spawns a night\'s Husks once, and clears them by day or dusk', () => {
  const { flow } = make();
  flow.sync(night(2));
  const first = flow.husks.map((h) => h.id);
  expect(first).toHaveLength(ALL);
  flow.sync(night(2, 80)); // same night: nothing new, even after a debug jump inside it
  expect(flow.husks.map((h) => h.id)).toEqual(first);
  flow.sync(night(3)); // a jump straight into the next night
  expect(flow.husks).toHaveLength(ALL);
  expect(flow.husks.map((h) => h.id)).toEqual(first);
  flow.sync({ day: 4, phase: 'dusk', t: 30 });
  expect(flow.husks).toHaveLength(0);
  flow.sync(night(4));
  flow.sync(dayTime(5));
  expect(flow.husks).toHaveLength(0);
});

test('Husks rise after the big wave', () => {
  expect(CONFIG.NIGHTS.riseAt).toBe(11);
  expect(CONFIG.NIGHTS.riseAt).toBeGreaterThan(CONFIG.WAVE_TIMES[0] + CONFIG.SHIFT_DURATION); // wave 1 is done
  const { flow } = make();
  flow.sync(night(1, 0)); // nightfall: the big shift starts, nothing rises
  flow.sync(night(1, 5));
  expect(flow.husks).toHaveLength(0);
  expect(flow.takeRisen()).toEqual([]); // no scream while the walls grind
  flow.sync(night(1, 10.99));
  expect(flow.takeRisen()).toEqual([]);
  flow.sync(night(1, CONFIG.NIGHTS.riseAt));
  expect(flow.husks).toHaveLength(ALL);
  expect(flow.takeRisen()).toEqual(spawnHusks(W, 1).map(({ x, z }) => ({ x, z })));
  expect(flow.takeRisen()).toEqual([]);
});

test('the Husks that rise after the big wave are taken once', () => {
  const { flow } = make();
  expect(flow.takeRisen()).toEqual([]); // nothing has risen by day
  flow.sync(night(1));
  const spots = flow.takeRisen();
  expect(spots).toHaveLength(ALL);
  expect(spots).toEqual(spawnHusks(W, 1).map(({ x, z }) => ({ x, z })));
  for (const s of spots) expect(W.burrows).toContain(worldToCell(s.x, s.z));
  expect(flow.takeRisen()).toEqual([]);
  flow.sync(night(1, 20.016)); // the next frame, the same night
  expect(flow.takeRisen()).toEqual([]);
  flow.sync(night(2)); // a debug jump into the next night: its Husks rise, and scream, too
  expect(flow.takeRisen()).toHaveLength(ALL);
});

test('Husks gone before they are taken never scream', () => {
  const { flow } = make();
  flow.sync(night(3));
  flow.sync(dayTime(4)); // cleared in the same frame, before anyone read them
  expect(flow.takeRisen()).toEqual([]);
  flow.sync(night(4));
  flow.dawn();
  expect(flow.takeRisen()).toEqual([]);
});

test("the night's pool makes the run's huskLights: Low's 3, lit on the nearest at night, the same lights all through", () => {
  const scene = new THREE.Scene();
  const flow = new NightFlow(W, scene, new THREE.Group(), SHUT, 3);
  const lights = pointLights(scene);
  expect(lights).toHaveLength(3);
  flow.sync(night(7));
  flow.animate(3);
  scene.updateMatrixWorld();
  expect(pointLights(scene)).toEqual(lights);
  expect(lights.filter((l) => l.intensity > 0)).toHaveLength(3);
});

test('R12: the Husk lights are pooled, always in the scene, and dark when idle', () => {
  const { scene, flow } = make();
  const lights = pointLights(scene);
  expect(lights).toHaveLength(CONFIG.HUSKS.lights); // R7: not one per figure
  expect(HUSK_POOL).toBe(20 + 2);
  expect(lights.every((l) => shown(l) && l.intensity === 0)).toBe(true);
  flow.sync(night(7));
  flow.animate(3); // fully out of the ground
  scene.updateMatrixWorld(); // the render's sync places the lights
  expect(pointLights(scene)).toEqual(lights);
  expect(lights.filter((l) => l.intensity > 0)).toHaveLength(CONFIG.HUSKS.lights); // the nearest of the twenty
  flow.sync(dayTime(8));
  expect(pointLights(scene)).toEqual(lights);
  expect(lights.every((l) => shown(l) && l.intensity === 0)).toBe(true);
});

test('dawn sinks the Husks over SINK_SECONDS (the motion\'s sink, buried), and ends a night caught', () => {
  const { scene, flow } = make();
  flow.sync(night(1));
  flow.animate(3);
  flow.dawn();
  expect(flow.husks).toHaveLength(0); // they no longer hunt while they sink
  flow.animate(1);
  scene.updateMatrixWorld(); // the render's sync places the lights
  expect(pointLights(scene).filter((l) => l.intensity > 0)).toHaveLength(CONFIG.HUSKS.lights); // the nearest sinking
  flow.animate(SINK_SECONDS - 1 - 0.05);
  scene.updateMatrixWorld();
  expect(pointLights(scene).filter((l) => l.intensity > 0)).toHaveLength(CONFIG.HUSKS.lights); // not yet buried
  flow.animate(0.1);
  scene.updateMatrixWorld();
  expect(pointLights(scene).every((l) => l.intensity === 0)).toBe(true);

  flow.sync(night(3));
  expect(flow.caughtTonight).toBe(false);
  flow.noteCaught();
  expect(flow.caughtTonight).toBe(true); // runFlow never counts this night as one survived outside
  flow.dawn();
  expect(flow.caughtTonight).toBe(false);
  flow.noteCaught();
  flow.sync(night(4)); // a debug jump into the next night starts it clean too
  expect(flow.caughtTonight).toBe(false);
});

test('hiding locks the player at the spot facing out; stepping out pushes them clear of the wall', () => {
  const { veil, flow } = make();
  const tp = night(1);
  flow.sync(tp);
  const p = newPlayer(SPOT.cell);
  flow.toggleLantern('night');
  expect(flow.lanternOn).toBe(true);
  flow.hide(SPOT.id, p);
  const a = anchorOf(SPOT.cell, SPOT.side);
  expect([p.x, p.z]).toEqual([a.x, a.z]);
  expect(facingOut(p.yaw)).toBeCloseTo(1);
  expect(flow.hiddenIn).toBe(SPOT.id);
  expect(flow.lanternOn).toBe(false);
  expect(veil.visible).toBe(true);
  expect(flow.hideMeter()).toEqual({ breathing: false, fill: 1, seconds: 12 });
  flow.toggleLantern('night'); // no lantern while hidden
  expect(flow.lanternOn).toBe(false);

  p.yaw += 2; p.pitch = 1.2; // the view stays on the gap in the vines
  flow.holdView(p);
  expect(facingOut(p.yaw)).toBeGreaterThan(0.7);
  expect(Math.abs(p.pitch)).toBeLessThan(0.5);

  flow.stepOut(p, liveBoxSource(W, tp, SHUT_POSE));
  expect(towardWall(p)).toBeCloseTo((CONFIG.CELL - CONFIG.WALL_T) / 2 - CONFIG.PLAYER.radius);
  expect(flow.hiddenIn).toBe(-1);
  expect(veil.visible).toBe(false);
  expect(flow.hideMeter()).toBeUndefined();
});

test('justHid is true for exactly one tick', () => {
  const { flow } = make();
  const tp = night(1);
  flow.sync(tp);
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, tp, SHUT_POSE);
  flow.hide(SPOT.id, p);
  flow.step(0.016, false, p, boxes);
  expect(flow.view.justHid).toBe(true);
  expect(flow.view.hiddenIn).toBe(SPOT.id);
  flow.step(0.016, false, p, boxes);
  expect(flow.view.justHid).toBe(false);
  expect(flow.view.hiddenIn).toBe(SPOT.id);
});

/**
 * The Husk of night 1 nearest SPOT: within range of a player there, so out of the ground and hunting once they have
 * risen (a frozen Husk moved into range would only wake into a patrol).
 */
const nearSpot = (flow: NightFlow) => {
  const c = cellCenter(SPOT.cell), d = (h: { x: number; z: number }) => Math.hypot(h.x - c.x, h.z - c.z);
  const h = flow.husks.reduce((a, b) => (d(b) < d(a) ? b : a));
  expect(flow.active).toContain(h);
  return h;
};
/** That Husk put right beside the player in SPOT's cell, the others left where they are. */
const huskBeside = (flow: NightFlow, mode: 'chase' | 'flush') => {
  const h = nearSpot(flow), a = anchorOf(SPOT.cell, SPOT.side), c = cellCenter(SPOT.cell);
  Object.assign(h, { mode, path: [], spot: SPOT.id, x: (a.x + c.x) / 2, z: (a.z + c.z) / 2, lastSeen: { x: a.x, z: a.z }, unseen: 0, repath: 0 });
  return h;
};

test('a flush ejects the player at the anchor, facing away from the wall, pushed clear of it', () => {
  const { veil, flow } = make();
  const tp = night(1);
  flow.sync(tp);
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, tp, SHUT_POSE);
  risen(flow, p, boxes);
  flow.hide(SPOT.id, p);
  flow.step(0.016, false, p, boxes);
  p.yaw += 0.5;
  huskBeside(flow, 'flush');
  let out = 'none';
  for (let i = 0; i < 20 && out === 'none'; i++) out = flow.step(0.05, false, p, boxes);
  expect(out).toBe('flush');
  expect(flow.hiddenIn).toBe(-1);
  expect(veil.visible).toBe(false);
  expect(facingOut(p.yaw)).toBeCloseTo(1);
  expect(towardWall(p)).toBeCloseTo((CONFIG.CELL - CONFIG.WALL_T) / 2 - CONFIG.PLAYER.radius);
});

test('caught in the open; god mode ignores caught and flush', () => {
  const { flow } = make();
  const tp = night(1);
  flow.sync(tp);
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, tp, SHUT_POSE);
  risen(flow, p, boxes);
  const a = anchorOf(SPOT.cell, SPOT.side);
  p.x = a.x; p.z = a.z;
  huskBeside(flow, 'chase');
  flow.god = true;
  for (let i = 0; i < 20; i++) expect(flow.step(0.05, false, p, boxes)).toBe('none');
  flow.hide(SPOT.id, p);
  huskBeside(flow, 'flush');
  for (let i = 0; i < 20; i++) expect(flow.step(0.05, false, p, boxes)).toBe('none');
  expect(flow.hiddenIn).toBe(SPOT.id);
  flow.stepOut(p, boxes);
  flow.god = false;
  huskBeside(flow, 'chase');
  let out = 'none';
  for (let i = 0; i < 20 && out === 'none'; i++) out = flow.step(0.05, false, p, boxes);
  expect(out).toBe('caught');
});

/** husks[i]'s figure: NightFlow keeps them by index. */
const figureOf = (flow: NightFlow, h: { id: number }): HuskMesh => {
  const i = flow.husks.findIndex((x) => x.id === h.id);
  expect(i).toBeGreaterThanOrEqual(0);
  return (flow as unknown as { meshes: HuskMesh[] }).meshes[i];
};

test('a Husk that spots the player is taken to scream once a hold, where it stands (takeSpotted)', () => {
  const { flow } = make();
  const tp = night(1);
  flow.sync(tp);
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, tp, SHUT_POSE);
  risen(flow, p, boxes);
  flow.god = true; // the hold ends in a chase: its catch is not what this test watches
  expect(flow.takeSpotted()).toEqual([]);
  const a = anchorOf(SPOT.cell, SPOT.side);
  p.x = a.x; p.z = a.z;
  const h = huskBeside(flow, 'chase');
  Object.assign(h, { mode: 'patrol', lastSeen: null }); // patrolling, within its close sense of the player
  flow.step(0.1, false, p, boxes);
  expect(h.mode).toBe('chase');
  expect(h.hold).toBeGreaterThan(0);
  expect(flow.takeSpotted()).toEqual([{ x: h.x, z: h.z }]);
  expect(flow.takeSpotted()).toEqual([]); // once each
  for (let i = 0; i < 5; i++) flow.step(0.1, false, p, boxes); // still in its hold
  expect(h.hold).toBeGreaterThan(0);
  expect(flow.takeSpotted()).toEqual([]);
  Object.assign(h, { mode: 'patrol', hold: 0 }); // it lost them, and comes on them again: a new hold, a new scream
  flow.step(0.1, false, p, boxes);
  expect(flow.takeSpotted()).toEqual([{ x: h.x, z: h.z }]);
});

test("the Husk that catches the player: its figure plays the catch", () => {
  const { flow } = make();
  const tp = night(1);
  flow.sync(tp);
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, tp, SHUT_POSE);
  risen(flow, p, boxes);
  flow.animate(3);
  const a = anchorOf(SPOT.cell, SPOT.side);
  p.x = a.x; p.z = a.z;
  const h = huskBeside(flow, 'chase');
  let out = 'none';
  for (let i = 0; i < 20 && out === 'none'; i++) {
    out = flow.step(0.05, false, p, boxes);
    if (out === 'none') expect(flow.catcher).toBeNull();
  }
  expect(out).toBe('caught');
  expect(flow.catcher).toBe(h.id); // whose catch it was: Game tells your own Husk's touch by it
  flow.animate(0.016);
  expect(figureOf(flow, h).motion.state).toBe('caught');
  flow.god = true; // the next step catches no one
  expect(flow.step(0.05, false, p, boxes)).toBe('none');
  expect(flow.catcher).toBeNull();
});

test('the Husk the story holds for the burn: its figure burns, on the scene\'s real seconds while the game\'s stand still', () => {
  const { flow } = make();
  flow.sync(night(1));
  flow.animate(3); // out of the ground
  const [held, other] = flow.husks, g = figureOf(flow, held), o = figureOf(flow, other);
  flow.burnHusk(held.id);
  const t0 = o.motion.t;
  for (let i = 0; i < 30; i++) flow.animate(0, 1 / 60); // a scene: no game time, real time on
  expect(g.motion.state).toBe('burn');
  expect(g.motion.t).toBeCloseTo(0.5, 9);
  expect(o.motion.t).toBe(t0); // the rest hold still, as the scene holds the night
  flow.hideHusk(held.id); // the flash
  flow.burnHusk(null);
  flow.burnHusk(9999); // a Husk not out tonight is ignored
  flow.remove(held.id);
  expect(flow.husks).not.toContain(held);
});

test('sprinting is noisy; hiding and breathing out are silent', () => {
  const { flow } = make();
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, night(1), SHUT_POSE);
  p.noisy = true;
  flow.step(0.1, false, p, boxes);
  expect(flow.view.noisy).toBe(true);
  p.noisy = false;
  flow.hide(SPOT.id, p);
  const heard: boolean[] = [];
  const events: string[] = [];
  for (let i = 0; i < 140; i++) { // 12 s held, the step out, the breath and the slip back in
    flow.step(0.1, false, p, boxes);
    heard.push(flow.view.noisy);
    if (flow.airEvent !== 'none') events.push(flow.airEvent);
  }
  expect(events).toEqual(['out', 'in']);
  expect(heard.some(Boolean)).toBe(false);
  expect(flow.view).not.toHaveProperty('holdingBreath');
});

/** `n` steps of 0.1 s; the air events they gave, in order. */
const wait = (flow: NightFlow, p: ReturnType<typeof newPlayer>, boxes: ReturnType<typeof liveBoxSource>, n: number) => {
  const events: string[] = [];
  for (let i = 0; i < n; i++) {
    flow.step(0.1, false, p, boxes);
    if (flow.airEvent !== 'none') events.push(flow.airEvent);
  }
  return events;
};

test('after 12 s hidden the player steps out to breathe, and 1.5 s later slips back into the same spot', () => {
  const { veil, flow } = make(); // no Husks out: the cycle alone
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, night(1), SHUT_POSE);
  flow.hide(SPOT.id, p);
  expect(flow.air).toEqual(newAir());
  expect(wait(flow, p, boxes, 119)).toEqual([]);
  expect(flow.hiddenIn).toBe(SPOT.id);
  expect(flow.hideMeter()?.fill).toBeCloseTo(0.1 / CONFIG.HIDE.air);
  expect(flow.hideMeter()?.seconds).toBe(1);

  flow.step(0.1, false, p, boxes);
  expect(flow.airEvent).toBe('out');
  expect(flow.breathingAt).toBe(SPOT.id);
  expect(flow.hiddenIn).toBe(-1);
  expect(flow.view.hiddenIn).toBe(-1); // the Husks see them on this very step
  expect(veil.visible).toBe(false);
  expect(towardWall(p)).toBeCloseTo((CONFIG.CELL - CONFIG.WALL_T) / 2 - CONFIG.PLAYER.radius); // at the anchor, clear of the wall
  expect(flow.hideMeter()).toEqual({ breathing: true, fill: 0, seconds: 2 });

  expect(wait(flow, p, boxes, 14)).toEqual([]);
  expect(flow.breathingAt).toBe(SPOT.id);
  expect(flow.hiddenIn).toBe(-1);
  expect(flow.hideMeter()?.breathing).toBe(true);
  expect(flow.hideMeter()?.fill).toBeCloseTo(1.4 / CONFIG.HIDE.breathe);

  flow.step(0.1, false, p, boxes);
  expect(flow.airEvent).toBe('in');
  expect(flow.breathingAt).toBe(-1);
  expect(flow.hiddenIn).toBe(SPOT.id);
  expect(flow.view.justHid).toBe(true); // so a Husk that just saw them tears the spot open
  expect(veil.visible).toBe(true);
  const a = anchorOf(SPOT.cell, SPOT.side);
  expect([p.x, p.z]).toEqual([a.x, a.z]);
  expect(flow.air).toEqual(newAir());
  expect(flow.hideMeter()).toEqual({ breathing: false, fill: 1, seconds: 12 });
  flow.step(0.1, false, p, boxes);
  expect(flow.airEvent).toBe('none'); // each event lasts the one step it happened on
});

test('moving while breathing out cancels the way back', () => {
  const { flow } = make();
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, night(1), SHUT_POSE);
  flow.hide(SPOT.id, p);
  expect(wait(flow, p, boxes, 120)).toEqual(['out']);
  flow.step(0.1, true, p, boxes);
  expect(flow.airEvent).toBe('none');
  expect(flow.breathingAt).toBe(-1);
  expect(flow.air).toEqual(newAir());
  expect(flow.hideMeter()).toBeUndefined();
  expect(wait(flow, p, boxes, 30)).toEqual([]); // 3 s more, standing still
  expect(flow.hiddenIn).toBe(-1);
});

test('E out and E back in restarts the 12 s', () => {
  const { flow } = make();
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, night(1), SHUT_POSE);
  flow.hide(SPOT.id, p);
  expect(wait(flow, p, boxes, 100)).toEqual([]);
  flow.stepOut(p, boxes);
  expect(flow.air).toEqual(newAir());
  expect(wait(flow, p, boxes, 30)).toEqual([]); // a step out by hand never slips back in
  expect(flow.hiddenIn).toBe(-1);
  flow.hide(SPOT.id, p);
  expect(wait(flow, p, boxes, 110)).toEqual([]);
  expect(flow.hiddenIn).toBe(SPOT.id);
  expect(flow.air.left).toBeCloseTo(1);

  // E back in during the breath restarts it too.
  expect(wait(flow, p, boxes, 15)).toEqual(['out']);
  flow.hide(SPOT.id, p);
  expect(flow.breathingAt).toBe(-1);
  expect(flow.airEvent).toBe('none');
  expect(flow.air).toEqual(newAir());
  expect(wait(flow, p, boxes, 119)).toEqual([]);
  expect(flow.hiddenIn).toBe(SPOT.id);
});

test('a reset during the breath, or a flush while hidden, clears it', () => {
  const { flow } = make();
  const tp = night(1);
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, tp, SHUT_POSE);
  flow.hide(SPOT.id, p);
  expect(wait(flow, p, boxes, 120)).toEqual(['out']);
  flow.reset();
  expect(flow.breathingAt).toBe(-1);
  expect(flow.airEvent).toBe('none');
  expect(flow.air).toEqual(newAir());
  expect(flow.hideMeter()).toBeUndefined();
  expect(wait(flow, p, boxes, 30)).toEqual([]);
  expect(flow.hiddenIn).toBe(-1);

  // A flush half way through the held air.
  flow.sync(tp);
  risen(flow, p, boxes);
  flow.hide(SPOT.id, p);
  expect(wait(flow, p, boxes, 60)).toEqual([]);
  expect(flow.air.left).toBeCloseTo(CONFIG.HIDE.air - 6);
  huskBeside(flow, 'flush');
  let out = 'none';
  for (let i = 0; i < 20 && out === 'none'; i++) out = flow.step(0.05, false, p, boxes);
  expect(out).toBe('flush');
  expect(flow.hiddenIn).toBe(-1);
  expect(flow.breathingAt).toBe(-1);
  expect(flow.airEvent).toBe('none');
  expect(flow.air).toEqual(newAir());
  expect(flow.hideMeter()).toBeUndefined();
});

test('a Husk that sees the breath tears the spot open when the player slips back in', () => {
  const { flow } = make();
  const tp = night(1);
  flow.sync(tp);
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, tp, SHUT_POSE);
  risen(flow, p, boxes);
  flow.hide(SPOT.id, p);
  for (let i = 0; i < 119; i++) expect(flow.step(0.1, false, p, boxes)).toBe('none');
  expect(flow.step(0.1, false, p, boxes)).toBe('none');
  expect(flow.airEvent).toBe('out');

  // A Husk stands 3 m straight out from the spot with its back to it, just beyond the 2.5 m close sense, so it cannot
  // see the breath. The sniff stands in for a Husk pausing on its round: it only holds it still until it turns. The
  // other Husks patrol on, out of sight of the spot.
  const a = anchorOf(SPOT.cell, SPOT.side), [nx, nz] = SIDE_UNIT[SPOT.side];
  const toSpot = Math.atan2(nx, -nz);
  const h = nearSpot(flow);
  Object.assign(h, { mode: 'sniff', timer: CONFIG.HUSK.sniffTime, x: a.x - 3 * nx, z: a.z - 3 * nz, heading: toSpot + Math.PI });
  for (let i = 0; i < 12; i++) expect(flow.step(0.1, false, p, boxes)).toBe('none');
  expect(h.mode).toBe('sniff'); // 1.2 s into the breath and still unseen

  h.heading = toSpot; // it turns round
  expect(flow.step(0.1, false, p, boxes)).toBe('none');
  expect(h.mode).toBe('chase'); // it sees the breath, 0.2 s before the end
  expect(flow.breathingAt).toBe(SPOT.id);
  expect(flow.step(0.1, false, p, boxes)).toBe('none'); // it stands to scream (the spot hold), out of reach
  expect(flow.airEvent).toBe('none');
  expect(flow.step(0.1, false, p, boxes)).toBe('none');
  expect(flow.airEvent).toBe('in');
  expect(flow.hiddenIn).toBe(SPOT.id);
  expect(h.mode).toBe('flush'); // it saw them slip back in

  let out = 'none';
  for (let i = 0; i < 30 && out === 'none'; i++) out = flow.step(0.1, false, p, boxes); // within 3 s
  expect(out).toBe('flush'); // never 'caught' on the way
  expect(flow.hiddenIn).toBe(-1);
});

test('the lantern lights only at dusk and night, and goes out by day', () => {
  const { flow } = make();
  flow.toggleLantern('day');
  expect(flow.lanternOn).toBe(false);
  flow.toggleLantern('dusk');
  expect(flow.lanternOn).toBe(true);
  expect(flow.sight).toBe(30);
  flow.toggleLantern('night');
  expect(flow.lanternOn).toBe(false);
  flow.toggleLantern('night');
  flow.sync({ day: 1, phase: 'dawn', t: 1 });
  expect(flow.lanternOn).toBe(false);
  expect(flow.sight).toBe(8);
});

test('debug spawn: only at night, from the nearest burrow, refused once the pool is full', () => {
  const { flow } = make();
  const p = newPlayer(W.burrows[3]);
  expect(flow.debugSpawn(p, dayTime(1))).toMatch(/night/);
  expect(flow.husks).toHaveLength(0);
  flow.sync(night(7));
  const before = flow.husks.length;
  for (let i = before; i < HUSK_POOL; i++) flow.debugSpawn(p, night(7));
  expect(flow.husks).toHaveLength(HUSK_POOL);
  expect(worldToCell(flow.husks[HUSK_POOL - 1].x, flow.husks[HUSK_POOL - 1].z)).toBe(W.burrows[3]);
  expect(new Set(flow.husks.map((h) => h.id)).size).toBe(HUSK_POOL);
  expect(flow.debugSpawn(p, night(7))).toMatch(/full/);
  expect(flow.husks).toHaveLength(HUSK_POOL);
});

test('reset (a caught wake, a disposed run) leaves no hiding, fresh air, no veil and the lantern out', () => {
  const { flow, veil } = make();
  const p = newPlayer(YARD_CENTRE);
  flow.sync(night(2));
  flow.toggleLantern('night');
  expect(flow.lanternOn).toBe(true);
  flow.hide(SPOT.id, p);
  flow.step(3, false, p, liveBoxSource(W, night(2), SHUT_POSE)); // 3 s of held air, hidden
  expect(flow.hiddenIn).toBe(SPOT.id);
  expect(flow.air.left).toBeCloseTo(CONFIG.HIDE.air - 3);
  expect(veil.visible).toBe(true);
  flow.toggleLantern('night'); // no lantern while hidden, so light it again after a reset
  flow.reset();
  expect(flow.hiddenIn).toBe(-1);
  expect(flow.hideMeter()).toBeUndefined();
  expect(flow.air).toEqual(newAir());
  expect(veil.visible).toBe(false);
  expect(flow.lanternOn).toBe(false);
});

test('a Husk rising out of its burrow does not hunt until it is fully out', () => {
  const { flow } = make();
  const tp = night(1);
  flow.sync(tp);
  const h = flow.husks[0];
  const p = newPlayer(worldToCell(h.x, h.z)); // standing right on its burrow
  const boxes = liveBoxSource(W, tp, SHUT_POSE);
  const start = { x: h.x, z: h.z, mode: h.mode };
  for (let i = 0; i < 19; i++) expect(flow.step(0.1, false, p, boxes)).toBe('none');
  expect({ x: h.x, z: h.z, mode: h.mode }).toEqual(start);
  let out = 'none';
  for (let i = 0; i < 10 && out === 'none'; i++) out = flow.step(0.1, false, p, boxes);
  expect(out).toBe('caught');
});

test('a debug Husk rises before it hunts too', () => {
  const { flow } = make();
  flow.sync(night(1));
  const p = newPlayer(W.burrows[3]);
  flow.debugSpawn(p, night(1));
  const boxes = liveBoxSource(W, night(1), SHUT_POSE);
  for (let i = 0; i < 19; i++) expect(flow.step(0.1, false, p, boxes)).toBe('none');
});

test('dawn puts the lantern out, so a wake after sleeping fades in on daylight, not lantern light', () => {
  const { flow } = make();
  flow.sync(night(1));
  flow.toggleLantern('night');
  expect(flow.lanternOn).toBe(true);
  flow.dawn();
  expect(flow.lanternOn).toBe(false);
});

// ---- only the Husks near the player hunt ----

const vaultCells = new Set(W.vaults.map((v) => v.cell));
/** Out in the maze: not in the Yard, the sealed block or a vault. */
const inMaze = (c: number) => !isYard(c) && !inSealed(W.base.sealed, c) && !vaultCells.has(c);
const cheb = (a: number, b: number) => {
  const [ax, ay] = cellXY(a), [bx, by] = cellXY(b);
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
};
/** The first maze cell exactly `d` cells (Chebyshev) from `from`. */
const cellAt = (from: number, d: number) => [...Array(CELL_COUNT).keys()].find((c) => inMaze(c) && cheb(c, from) === d)!;
/** Where the player stands for these tests: a maze corridor well outside the base (ruling R1). */
const OUT = [...Array(CELL_COUNT).keys()].find((c) => inMaze(c) && ringDist(c) === 50)!;
/** The figures shown in `scene`. */
const shownFigures = (scene: THREE.Object3D) => scene.children.filter((o) => o instanceof HuskMesh && o.body.visible).length;
const inRange = (flow: NightFlow, p: { x: number; z: number }) => flow.husks.filter((h) => isActive(h, p.x, p.z)).length;

test('only Husks near the player step', () => {
  const { scene, flow } = make();
  flow.god = true; // tonight's other Husks may find the player; they are not what this test watches
  flow.sync(night(1));
  const p = newPlayer(OUT), boxes = liveBoxSource(W, night(1), SHUT_POSE);
  const [near, far] = flow.husks;
  Object.assign(near, cellCenter(cellAt(OUT, 10)));
  Object.assign(far, cellCenter(cellAt(OUT, 40)));
  risen(flow, p, boxes);
  const nearAt = { x: near.x, z: near.z }, farAt = { x: far.x, z: far.z };
  for (let i = 0; i < 20; i++) flow.step(0.1, false, p, boxes); // 2 s
  expect({ x: far.x, z: far.z }).toEqual(farAt);
  expect({ x: near.x, z: near.z }).not.toEqual(nearAt);
  // A frozen Husk's figure is hidden: the figures shown are the Husks in range, and most of the 90 are not.
  flow.animate(0.016);
  expect(shownFigures(scene)).toBe(inRange(flow, p));
  expect(inRange(flow, p)).toBeGreaterThan(0);
  expect(inRange(flow, p)).toBeLessThan(ALL / 2);
});

test('a Husk coming back into range patrols', () => {
  const { scene, flow } = make();
  flow.god = true;
  flow.sync(night(1));
  const p = newPlayer(OUT), boxes = liveBoxSource(W, night(1), SHUT_POSE);
  const h = flow.husks[0], far = cellAt(OUT, 40);
  Object.assign(h, cellCenter(far));
  risen(flow, p, boxes);
  Object.assign(h, { mode: 'chase', path: [far], lastSeen: { x: h.x, z: h.z }, unseen: 0, repath: 0 });
  flow.step(0.1, false, p, boxes);
  expect(h.mode).toBe('chase'); // frozen: nothing about it changes out of range
  expect(h.path).toEqual([far]);
  Object.assign(p, cellCenter(cellAt(far, 10))); // the player walks within range of it
  flow.step(0.1, false, p, boxes);
  expect(h.mode).toBe('patrol');
  expect(h.path).toHaveLength(0);
  expect(h.lastSeen).toBeNull();
  flow.animate(0.016);
  expect(shownFigures(scene)).toBe(inRange(flow, p));
});

test('at dawn the frozen Husks go at once, so every figure is back in the pool once the rest have sunk', () => {
  const { scene, flow } = make();
  flow.sync(night(1));
  const p = newPlayer(OUT), boxes = liveBoxSource(W, night(1), SHUT_POSE);
  flow.step(0.1, false, p, boxes);
  flow.animate(3); // the ones in range fully out of the ground
  const near = inRange(flow, p);
  expect(near).toBeGreaterThan(0);
  flow.dawn();
  flow.animate(1);
  expect(shownFigures(scene)).toBe(near); // only the ones in range sink; the frozen ones are gone already
  flow.animate(SINK_SECONDS - 1 + 0.05);
  expect(shownFigures(scene)).toBe(0);
  for (let i = 0; i < HUSK_POOL; i++) flow.debugSpawn(p, night(1));
  expect(flow.husks).toHaveLength(HUSK_POOL);
});

test('warmUp returns what compile returns, and the figures and veil are hidden again afterwards', () => {
  const { scene, veil, flow } = make();
  expect(shownFigures(scene)).toBe(0);
  expect(veil.visible).toBe(false);
  let during = { figures: 0, veil: false };
  const out = flow.warmUp(() => {
    during = { figures: shownFigures(scene), veil: veil.visible };
    return 'compiled';
  });
  expect(out).toBe('compiled');
  expect(during.figures).toBeGreaterThan(0);
  expect(during.veil).toBe(true);
  expect(shownFigures(scene)).toBe(0);
  expect(veil.visible).toBe(false);
});

/** A night at `OUT` with the Husks risen and no Husk able to catch the player: the rig for the story's Husk hooks. */
const storyNight = (ids?: readonly number[]) => {
  const { flow } = make(ids);
  flow.god = true;
  flow.sync(night(2));
  const p = newPlayer(OUT), boxes = liveBoxSource(W, night(2), SHUT_POSE);
  risen(flow, p, boxes);
  flow.step(0.1, false, p, boxes);
  return { flow, p, boxes };
};
const hasLegs = (flow: NightFlow, p: { x: number; z: number }) => flow.husks.filter((h) => isActive(h, p.x, p.z));

test('a lure draws the Husks within its radius, or only the nearest', () => {
  const { flow, p } = storyNight();
  const [a] = hasLegs(flow, p);
  const near = { x: a.x, z: a.z };
  // Everyone in range of the player, so the point's radius is what picks.
  flow.lure(near.x, near.z, 0.5, true);
  expect(flow.husks.filter((h) => h.mode === 'investigate').map((h) => h.id)).toEqual([a.id]);
  for (const h of flow.husks) h.mode = 'patrol';
  const reach = 40;
  const inReach = hasLegs(flow, p).filter((h) => Math.hypot(h.x - near.x, h.z - near.z) <= reach);
  flow.lure(near.x, near.z, reach, false);
  expect(inReach.length).toBeGreaterThan(0);
  expect(flow.husks.filter((h) => h.mode === 'investigate').map((h) => h.id).sort()).toEqual(inReach.map((h) => h.id).sort());
  for (const h of flow.husks) h.mode = 'patrol';
  flow.lure(near.x, near.z, reach, true);
  expect(flow.husks.filter((h) => h.mode === 'investigate')).toHaveLength(1);
});
test('a nearest lure picks the nearest patrolling Husk, not a nearer one that is searching', () => {
  const { flow, p } = storyNight(CROWD);
  const [a, b] = hasLegs(flow, p);
  Object.assign(a, { mode: 'search' });
  Object.assign(b, { x: a.x + 3, z: a.z, mode: 'patrol' });
  flow.lure(a.x, a.z, 5, true);
  expect(b.mode).toBe('investigate');
  expect(a.mode).toBe('search');
});
test('a lure leaves a chasing Husk and one out of range alone', () => {
  const { flow, p } = storyNight();
  const [a] = hasLegs(flow, p);
  a.mode = 'chase';
  const far = flow.husks.find((h) => !isActive(h, p.x, p.z))!;
  flow.lure(a.x, a.z, 1e6, false);
  expect(a.mode).toBe('chase');
  expect(far.mode).toBe('patrol');
});
test('stage 10: send walks one Husk to a point, as a lure does; one on the player, driven back, out of range or not out is left alone', () => {
  const { flow, p } = storyNight(CROWD);
  const [a, b] = hasLegs(flow, p);
  a.mode = 'patrol';
  const P = { x: a.x + 12, z: a.z - 8 };
  flow.send(a.id, P);
  expect(a.mode).toBe('investigate');
  expect(a.lure).toEqual(P);
  for (const mode of ['chase', 'flush', 'stunned', 'flee'] as const) {
    b.mode = mode;
    b.lure = null;
    flow.send(b.id, P);
    expect(b.mode, mode).toBe(mode);
    expect(b.lure, mode).toBeNull();
  }
  const far = flow.husks.find((h) => !isActive(h, p.x, p.z))!;
  flow.send(far.id, P); // frozen out of range
  expect(far.mode).toBe('patrol');
  expect(far.lure).toBeNull();
  expect(() => flow.send(9999, P)).not.toThrow();
  // Sent again, it goes to the new point.
  flow.send(a.id, { x: P.x + 4, z: P.z });
  expect(a.lure).toEqual({ x: P.x + 4, z: P.z });
});

test("stage 10 Task 9: the sink wins at any frame time. One 0.5 s step carries a Husk sent home from 1.5 m out to its burrow, where the real Husk turns to 'search'; the story still sinks it unseen, and the follow counts", () => {
  const { flow, p, boxes } = storyNight();
  const [a] = hasLegs(flow, p);
  const homes = huskHomes(W).map(cellCenter), home = homes[a.id];
  // You, crouched in the dark 10 m from its burrow: out of its sight (8 m) and inside the follow's reach (14 m). The
  // Husk stands 1.5 m from its burrow's centre on the far side of it: outside HOME_REACH (1.2 m).
  Object.assign(p, { x: home.x + 10, z: home.z, crouched: true });
  Object.assign(a, { x: home.x - 1.5, z: home.z, mode: 'patrol' });
  expect(Math.hypot(p.x - a.x, p.z - a.z)).toBeGreaterThan(sightRange(false));
  const w = newHomeWatch(), tp = night(2, CONFIG.NIGHT - 20);
  /** The story's view of this one Husk, and of you. */
  const ctx = (dt: number) => ({
    tp, dt, husks: flow.views().filter((v) => v.id === a.id),
    player: { x: p.x, z: p.z, yaw: 0, cell: 0, crouched: true, sprinting: false, hidden: false, inBase: false },
  });
  const out: StoryCue[] = [];
  expect(homeStep(w, ctx(0.5), homes, out)).toBeNull();
  expect(out).toEqual([{ kind: 'home', id: a.id, at: home }]);
  flow.send(a.id, home); // what the run does with the cue
  expect(a.mode).toBe('investigate');
  flow.step(0.5, false, p, boxes); // one long step: 1.25 m at its 2.5 m/s walk
  expect(a.mode).toBe('search'); // arrived, within CONFIG.HUSK.arrive of the point: before the story ever saw it inside 1.2 m
  expect(Math.hypot(a.x - home.x, a.z - home.z)).toBeLessThanOrEqual(CONFIG.HUSK.arrive);
  out.length = 0;
  expect(homeStep(w, ctx(0.5), homes, out)).toBeNull();
  expect(out).toEqual([{ kind: 'sinkHusk', id: a.id }]);
  expect(w.seen.has(a.id)).toBe(false);
  expect(w.pending).toEqual({ x: home.x, z: home.z, left: FOLLOW_AFTER });
  flow.sinkAway(a.id);
  expect(flow.husks).not.toContain(a);
  // And 1.5 s on, with it gone from the night, the follow is given: ending 13's trigger.
  let got = null;
  for (let i = 0; i < 4 && !got; i++) got = homeStep(w, ctx(0.5), homes, []);
  expect(got).toEqual(home);
});

test('stage 10: sinkAway sinks one Husk where it stands, in sight, and it hunts no more; a frozen one goes at once', () => {
  const { scene, flow } = make();
  flow.god = true;
  flow.sync(night(2));
  const p = newPlayer(OUT), boxes = liveBoxSource(W, night(2), SHUT_POSE);
  risen(flow, p, boxes);
  flow.step(0.1, false, p, boxes);
  flow.animate(3);
  const sinking = (): unknown[] => (flow as unknown as { sinking: unknown[] }).sinking;
  const [a] = hasLegs(flow, p), far = flow.husks.find((h) => !isActive(h, p.x, p.z))!;
  const figure = figures(flow)[flow.husks.indexOf(a)];
  expect(figure.body.visible).toBe(true);
  flow.sinkAway(a.id);
  expect(flow.husks).toHaveLength(ALL - 1);
  expect(flow.husks).not.toContain(a);
  expect(figures(flow)).not.toContain(figure);
  expect(flow.views().some((v) => v.id === a.id)).toBe(false);
  expect(flow.active).not.toContain(a);
  expect(sinking()).toHaveLength(1);
  flow.animate(1);
  expect(figure.body.visible).toBe(true); // still in sight, going under
  expect(figure.sunk).toBe(false);
  flow.sinkAway(far.id); // out of range, unseen: nothing to watch
  expect(flow.husks).toHaveLength(ALL - 2);
  expect(sinking()).toHaveLength(1);
  flow.sinkAway(9999); // not out tonight
  flow.sinkAway(a.id); // gone already
  expect(flow.husks).toHaveLength(ALL - 2);
  expect(sinking()).toHaveLength(1);
  // The pool takes its figure back once it is under, and the others step on.
  flow.animate(SINK_SECONDS - 1 + 0.05);
  expect(sinking()).toHaveLength(0);
  expect(figure.body.visible).toBe(false);
  expect(shownFigures(scene)).toBe(hasLegs(flow, p).length);
  for (let i = 0; i < 5; i++) flow.step(0.1, false, p, boxes);
  expect(flow.husks.some((h) => h.id === a.id || h.id === far.id)).toBe(false);
  // The next night puts every Husk back.
  flow.dawn();
  flow.sync({ day: 3, phase: 'night', t: 20 });
  expect(flow.husks).toHaveLength(ALL);
});

test('stage 10: at any hour (below the roots) the lantern lights by day, and the clock does not put it out', () => {
  const { flow } = make();
  flow.toggleLantern('day');
  expect(flow.lanternOn).toBe(false);
  flow.toggleLantern('day', true);
  expect(flow.lanternOn).toBe(true);
  flow.sync(dayTime(1), true);
  expect(flow.lanternOn).toBe(true);
  flow.toggleLantern('day', true);
  expect(flow.lanternOn).toBe(false);
  flow.toggleLantern('dawn', true);
  flow.sync({ day: 1, phase: 'dawn', t: 1 }, true);
  expect(flow.lanternOn).toBe(true);
  flow.sync(dayTime(1)); // back above: the day puts it out, as ever
  expect(flow.lanternOn).toBe(false);
  // Hidden, it never lights, any hour or not.
  flow.hiddenIn = SPOT.id;
  flow.toggleLantern('night', true);
  expect(flow.lanternOn).toBe(false);
});

test('a repelled Husk ends farther away and searches after', () => {
  const { flow, p, boxes } = storyNight();
  const [a] = hasLegs(flow, p);
  // The player's swing, from just behind the Husk, looking at it.
  const yaw = 0, from = { x: a.x, z: a.z + 1 };
  const before = Math.hypot(a.x - from.x, a.z - from.z);
  a.mode = 'chase';
  flow.repel(from.x, from.z, yaw, 3.5, 2);
  expect(a.mode).toBe('flee');
  for (let i = 0; i < 15; i++) flow.step(0.1, false, p, boxes);
  expect(Math.hypot(a.x - from.x, a.z - from.z)).toBeGreaterThan(before);
  for (let i = 0; i < 10; i++) flow.step(0.1, false, p, boxes);
  expect(a.mode).toBe('search');
});
test('a swing reaches only the Husks ahead and within reach', () => {
  const { flow, p } = storyNight(CROWD);
  const [a, b] = hasLegs(flow, p);
  // Facing north (−z): `a` sits 2 m ahead, `b` 2 m behind, and a third is farther than the reach.
  Object.assign(b, { x: a.x, z: a.z + 4 });
  flow.repel(a.x, a.z + 2, 0, 3.5, 4);
  expect(a.mode).toBe('flee');
  expect(b.mode).not.toBe('flee');
  const c = hasLegs(flow, p).find((h) => h !== a && h !== b);
  if (c) { Object.assign(c, { x: a.x, z: a.z - 8 }); flow.repel(a.x, a.z + 2, 0, 3.5, 4); expect(c.mode).not.toBe('flee'); }
});
test('a Husk near a watch point steps while the player is far', () => {
  const { flow, p, boxes } = storyNight();
  const far = flow.husks.find((h) => !isActive(h, p.x, p.z))!;
  const at = { x: far.x, z: far.z };
  for (let i = 0; i < 30; i++) flow.step(0.1, false, p, boxes);
  expect({ x: far.x, z: far.z }).toEqual(at); // frozen: the player is far
  expect(flow.active).not.toContain(far);
  flow.watch(at);
  for (let i = 0; i < 30; i++) flow.step(0.1, false, p, boxes);
  expect(Math.hypot(far.x - at.x, far.z - at.z)).toBeGreaterThan(0);
  expect(flow.active).toContain(far);
  flow.watch(null);
  flow.step(0.1, false, p, boxes);
  expect(flow.active).not.toContain(far);
});
test('a removed Husk never comes back before dawn', () => {
  const { flow, p, boxes } = storyNight();
  const [a] = hasLegs(flow, p), id = a.id, far = flow.husks.find((h) => !isActive(h, p.x, p.z))!;
  flow.remove(id);
  flow.remove(far.id);
  flow.remove(9999); // an id that is not out is ignored
  expect(flow.husks).toHaveLength(ALL - 2);
  for (let i = 0; i < 50; i++) { flow.sync(night(2, 20 + i * 0.1)); flow.step(0.1, false, p, boxes); }
  flow.animate(0.016);
  expect(flow.husks.some((h) => h.id === id || h.id === far.id)).toBe(false);
  expect(flow.active).not.toContain(a);
  expect(flow.views().some((v) => v.id === id)).toBe(false);
  // The next night puts every Husk back.
  flow.dawn();
  flow.sync({ day: 3, phase: 'night', t: 20 });
  expect(flow.husks).toHaveLength(ALL);
});
test("the trap's burn hides its Husk's figure from the scene's first frame until it is removed, and only that one (P4-X36)", () => {
  const { scene, flow } = make(CROWD);
  flow.god = true;
  flow.sync(night(2));
  const p = newPlayer(OUT), boxes = liveBoxSource(W, night(2), SHUT_POSE);
  risen(flow, p, boxes);
  flow.step(0.1, false, p, boxes);
  const [a, b] = hasLegs(flow, p);
  const before = shownFigures(scene);
  expect(before).toBeGreaterThanOrEqual(2);
  flow.hideHusk(a.id);
  expect(shownFigures(scene)).toBe(before - 1); // at once, with no step between
  // It stays hidden through steps and the figures' animation, the others shown.
  for (let i = 0; i < 20; i++) flow.step(0.1, false, p, boxes);
  flow.animate(0.016);
  expect(shownFigures(scene)).toBe(before - 1);
  // A frozen one woken keeps hidden: out of range and back.
  const away = newPlayer(YARD_CENTRE);
  for (let i = 0; i < 3; i++) flow.step(0.1, false, away, boxes);
  for (let i = 0; i < 3; i++) flow.step(0.1, false, p, boxes);
  expect(shownFigures(scene)).toBe(before - 1);
  // Let go of (a scene that never burnt it), it shows again; another can be hidden in its place.
  flow.hideHusk(null);
  expect(shownFigures(scene)).toBe(before);
  flow.hideHusk(b.id);
  flow.hideHusk(a.id);
  expect(shownFigures(scene)).toBe(before - 1);
  // Burnt: removed, its figure released, and the next to be hidden is a fresh pick.
  flow.remove(a.id);
  expect(flow.husks.some((h) => h.id === a.id)).toBe(false);
  expect(shownFigures(scene)).toBe(before - 1);
  flow.hideHusk(9999); // not out tonight: nothing hidden
  expect(shownFigures(scene)).toBe(before - 1);
});

test('forceNoise makes every step noisy, and is off by default', () => {
  const { flow, p, boxes } = storyNight();
  expect(flow.forceNoise).toBe(false);
  expect(flow.view.noisy).toBe(false);
  flow.forceNoise = true;
  flow.step(0.1, false, p, boxes);
  expect(flow.view.noisy).toBe(true);
  flow.forceNoise = false;
  flow.step(0.1, false, p, boxes);
  expect(flow.view.noisy).toBe(false);
});
test('views gives the story each Husk\'s id, place and mode', () => {
  const { flow, p } = storyNight();
  const [a] = hasLegs(flow, p);
  a.mode = 'search';
  const views = flow.views();
  expect(views).toHaveLength(ALL);
  expect(views.find((v) => v.id === a.id)).toEqual({ id: a.id, x: a.x, z: a.z, mode: 'search' });
  flow.remove(a.id);
  expect(flow.views()).toHaveLength(ALL - 1);
});
test('with the gates held open a chasing Husk stops at the gate line', () => {
  const { flow, boxes } = storyNight();
  const [inside, outside] = [...Object.values(W.base.gateEdges)].map((e) => {
    const [a, b] = edgeCells(e);
    return isYard(a) ? [a, b] : [b, a];
  })[0];
  flow.setWalls(new Uint8Array(W.base.walls)); // every gate open, as held open by the community
  const p = newPlayer(inside);
  const h = flow.husks[0];
  Object.assign(h, cellCenter(outside));
  flow.step(0.1, false, p, boxes); // in range of the player again: it stands up
  Object.assign(h, { mode: 'chase', path: [], lastSeen: { x: p.x, z: p.z }, unseen: 0, repath: 0, heading: Math.atan2(p.x - h.x, -(p.z - h.z)) });
  for (let i = 0; i < 60; i++) {
    flow.step(0.1, false, p, boxes);
    expect(isYard(worldToCell(h.x, h.z))).toBe(false);
  }
  expect(h.mode).toBe('chase');
});

/**
 * A night on the run's walls `run` (the gates held, the final run's, unless it says otherwise): the first gate's Yard and
 * maze cells, a point `m` m out through its opening (in, for less than 0), and the player stood `at` m out through it.
 * Every Husk but one is put far off, at the burrow furthest from the gate, where it freezes; the one left is `h`.
 */
function gateNight(at: number, run: { coreDoorOpen: boolean; gatesHeld?: boolean } = { coreDoorOpen: false, gatesHeld: true }) {
  const flow = new NightFlow(W, new THREE.Scene(), new THREE.Group(), run);
  flow.sync(night(2));
  const edge = Object.values(W.base.gateEdges)[0];
  const [a, b] = edgeCells(edge);
  const [inside, outside] = isYard(a) ? [a, b] : [b, a];
  const line = edgeCenter(edge), co = cellCenter(outside), ci = cellCenter(inside);
  const out = { x: Math.sign(co.x - ci.x), z: Math.sign(co.z - ci.z) };
  const through = (m: number) => ({ x: line.x + out.x * m, z: line.z + out.z * m });
  const p = Object.assign(newPlayer(inside), through(at));
  const boxes = liveBoxSource(W, night(2), SHUT_POSE, run.gatesHeld === true);
  const far = [...W.burrows].sort((x, y) => {
    const d = (c: number) => Math.hypot(cellCenter(c).x - line.x, cellCenter(c).z - line.z);
    return d(y) - d(x);
  })[0];
  const [h, ...rest] = flow.husks;
  for (const o of rest) Object.assign(o, cellCenter(far));
  Object.assign(h, co);
  flow.god = true;
  risen(flow, p, boxes); // out of the ground, and in range of the player: it stands up
  flow.god = false;
  /** `h` chasing the player, who it has just seen. */
  const chasing = () => Object.assign(h, {
    mode: 'chase', path: [], lastSeen: { x: p.x, z: p.z }, unseen: 0, repath: 0, heading: Math.atan2(p.x - h.x, -(p.z - h.z)),
  });
  return { flow, run, p, h, boxes, inside, outside, through, chasing };
}

test('with the gates held, a Husk at the line cannot catch a player back over it in the Yard; on the maze side it can (Task 17)', () => {
  // The player stood a little out past the opening on the maze side, and the Husk came for them, up to the line.
  const { flow, p, h, boxes, outside, through, chasing } = gateNight(0.6);
  chasing();
  flow.god = true;
  for (let i = 0; i < 30; i++) flow.step(0.1, false, p, boxes);
  flow.god = false;
  expect(worldToCell(h.x, h.z)).toBe(outside);
  // They step back over the line into the Yard, still in its reach, with no wall between.
  Object.assign(p, through(-0.3));
  expect(isYard(worldToCell(p.x, p.z))).toBe(true);
  expect(Math.hypot(h.x - p.x, h.z - p.z)).toBeLessThanOrEqual(CONFIG.HUSK.catchDist);
  for (let i = 0; i < 60; i++) {
    expect(flow.step(0.1, false, p, boxes)).toBe('none');
    expect(isYard(worldToCell(h.x, h.z))).toBe(false);
  }
  expect(h.mode).toBe('chase'); // it waits at the line, watching
  // One step back over onto the maze side, and it has them.
  Object.assign(p, through(0.3));
  expect(flow.step(0.1, false, p, boxes)).toBe('caught');
});

test("a catch the held gates' line refuses lets the Husks after it step on that frame", () => {
  const { flow, p, h, boxes, outside, through, chasing } = gateNight(0.6);
  chasing();
  flow.god = true;
  for (let i = 0; i < 30; i++) flow.step(0.1, false, p, boxes);
  flow.god = false;
  Object.assign(p, through(-0.3));
  // A second Husk by the gate on the maze side, patrolling: it still steps in the frames the first stands refused at
  // the line, and sees the player through the open gate.
  const other = flow.husks[1];
  Object.assign(other, cellCenter(outside), { mode: 'patrol', path: [] });
  // It was far off and frozen in its rise: it stands up and finishes rising first.
  for (let t = 0; t < CONFIG.HUSK.emerge + 1; t += 0.1) expect(flow.step(0.1, false, p, boxes)).toBe('none');
  expect(other.mode).toBe('chase');
  expect(h.mode).toBe('chase');
});

test('the gates held mid-night and fed through setWalls: a chase routes up to the open gate on the next step (Task 16, Task 17)', () => {
  const run: { coreDoorOpen: boolean; gatesHeld?: boolean } = { coreDoorOpen: false };
  const { flow, p, h, boxes, inside, outside, chasing } = gateNight(-1.5, run);
  // Two cells out from the Yard: a cell of the maze open to the one by the gate.
  const held = wallsAt(W, night(2), { ...run, gatesHeld: true });
  const twoOut = DIRS.map((d) => neighbor(outside, d)).find((c) => c >= 0 && c !== inside && !isYard(c) && held[edgeBetween(outside, c)] === 0)!;
  expect(twoOut).toBeDefined();
  Object.assign(h, cellCenter(twoOut));
  chasing();
  // The gates shut for the night: no way to the player in the Yard, so no route at all.
  flow.step(0.1, false, p, boxes);
  expect(h.path).toEqual([]);
  // Held, and the walls given (GameUi's map step does it on the frame they are held): a route up to the line, no further.
  run.gatesHeld = true;
  flow.setWalls(wallsAt(W, night(2), run));
  h.repath = 0; // its own repath is due: what it plans on is what this checks
  flow.step(0.1, false, p, boxes);
  expect(h.path).toEqual([outside]);
});

/** A fixed night's Husk steps with none of the story's hooks on, folded into one number (FNV-1a over rounded values). */
const nightHash = (ids: readonly number[] = CROWD): number => {
  const { flow } = make(ids);
  flow.god = true;
  flow.sync(night(2));
  const p = newPlayer(OUT), boxes = liveBoxSource(W, night(2), SHUT_POSE);
  risen(flow, p, boxes);
  const lead = flow.husks.find((h) => isActive(h, p.x, p.z))!;
  // Stands the player a few metres from a Husk with the lantern lit and sprinting: it hears, sees, chases and searches.
  Object.assign(p, { x: lead.x, z: lead.z + 6 });
  flow.toggleLantern('night');
  let hash = 2166136261;
  const mix = (v: string) => { for (let i = 0; i < v.length; i++) hash = Math.imul(hash ^ v.charCodeAt(i), 16777619) >>> 0; };
  for (let i = 0; i < 400; i++) {
    p.noisy = i % 40 < 10;
    if (i === 200) Object.assign(p, cellCenter(OUT));
    flow.step(0.1, false, p, boxes);
    if (i % 10 === 9) for (const h of flow.husks) mix(`${h.id}:${h.mode}:${h.x.toFixed(3)}:${h.z.toFixed(3)};`);
  }
  return hash;
};

test('with no story hook on, a night\'s Husk steps are what they were before Phase 4', () => {
  // Pinned again for the 2.0 m/s patrol and the 1.2 s spot hold (394731742 over the 90 burrows' Husks), and again for
  // stage 4's night: the people's twenty on their homes, and the hunt's draw every 15 s. With HUSK.patrol back at 2.5,
  // spotHold at 0, one Husk per burrow and no hunt, the steps give the hash from before Phase 4, 646516516.
  // Beta stage 06: the run raises ten (and the people cut this run); raised as the old twenty (CROWD), the steps are
  // still exactly these: the AI is unchanged.
  expect(nightHash()).toBe(1985601119);
  expect(nightHash()).toBe(1985601119); // the same steps every time
  const ten = [...Array(ALL).keys()];
  expect(nightHash(ten)).toBe(nightHash(ten)); // the ten's steps the same every time too
});

test('the hunt: every 15 s, out of the Yard and not hidden, the nearest patrolling Husk within 112 m is drawn to the player\'s cell', () => {
  expect(HUNT).toEqual({ every: 15, reach: 112 });
  const { flow } = make();
  flow.god = true; // a Husk that finds the player is not what this test watches
  flow.sync(night(2));
  const p = newPlayer(OUT), boxes = liveBoxSource(W, night(2), SHUT_POSE);
  const lure = vi.spyOn(flow, 'lure');
  for (let i = 0; i < 29; i++) flow.step(0.5, false, p, boxes);
  expect(lure).not.toHaveBeenCalled();
  flow.step(0.5, false, p, boxes);
  const c = cellCenter(worldToCell(p.x, p.z));
  expect(lure).toHaveBeenCalledTimes(1);
  expect(lure).toHaveBeenCalledWith(c.x, c.z, 112, true);
  expect(flow.husks.some((h) => h.mode === 'investigate' && h.lure !== null)).toBe(true); // one is on its way
});

test('meet: a Husk rises a short walk off, out of sight, past the player from home, and comes to them; NPC_10 never does', () => {
  // Seeds' own burrows are 224 to 836 m of walk from the gate: on the chase's night two of two blind players met nobody.
  for (const seed of [1, 7, 12, 4242]) {
    const world = createWorld(seed);
    const flow = new NightFlow(world, new THREE.Scene(), new THREE.Group(), SHUT, CONFIG.HUSKS.lights);
    flow.god = true;
    flow.sync(night(2));
    const walls = wallsAt(world, night(2), SHUT);
    const home = bfsDistances(walls, Object.values(world.base.gateEdges).flatMap((e) => edgeCells(e)));
    const out = home.findIndex((d, c) => d === 4 && !isYard(c)), at = cellCenter(out);
    const p = newPlayer(out), boxes = liveBoxSource(world, night(2), SHUT_POSE);
    for (let s = 0; s < CONFIG.HUSK.emerge + 1; s += 0.1) flow.step(0.1, false, p, boxes);
    expect(flow.meet({ x: 0, z: 0 }), 'in the Yard').toBe(false);
    expect(flow.meet(at), `seed ${seed}`).toBe(true);
    const from = bfsDistances(walls, [out]);
    const come = flow.husks.filter((h) => h.mode === 'investigate');
    expect(come).toHaveLength(1);
    const c = worldToCell(come[0].x, come[0].z);
    expect(come[0].id).not.toBe(OWN_HUSK);
    expect(from[c]).toBeGreaterThanOrEqual(MEET.near);
    expect(from[c]).toBeLessThanOrEqual(MEET.far);
    expect(home[c], 'further from home than the player').toBeGreaterThan(home[out]);
    expect(segmentClear(walls, at.x, at.z, come[0].x, come[0].z)).toBe(false);
    expect(come[0].lure).toEqual(at);
    // It gets to them: near enough to see a lantern within half a minute. Asked again, no second one comes.
    let near = Infinity;
    for (let s = 0; s < 40; s += 0.1) {
      flow.step(0.1, false, p, boxes);
      near = Math.min(near, Math.hypot(come[0].x - p.x, come[0].z - p.z));
    }
    expect(near, `seed ${seed}`).toBeLessThan(CONFIG.HUSK.sightDark);
    const ids = flow.husks.length;
    flow.meet(at);
    expect(flow.husks).toHaveLength(ids);
  }
});

const inWorld = (seed: number) => {
  const world = createWorld(seed);
  return { world, flow: new NightFlow(world, new THREE.Scene(), new THREE.Group(), SHUT, CONFIG.HUSKS.lights) };
};

test('meet with an id: that Husk and no other, wherever it was; the hunt sends nobody else until it has seen the player', () => {
  for (const id of [0, 2, 6]) {
    const { flow, world } = inWorld(3);
    flow.sync(night(3));
    const walls = wallsAt(world, night(3), SHUT);
    const home = bfsDistances(walls, Object.values(world.base.gateEdges).flatMap((e) => edgeCells(e)));
    const out = home.findIndex((d, c) => d === 4 && !isYard(c)), at = cellCenter(out);
    const p = newPlayer(out), boxes = liveBoxSource(world, night(3), SHUT_POSE);
    for (let s = 0; s < CONFIG.HUSK.emerge + 1; s += 0.1) flow.step(0.1, false, p, boxes);
    expect(flow.meet(at, id)).toBe(true);
    const come = flow.husks.filter((h) => h.mode === 'investigate');
    expect(come.map((h) => h.id)).toEqual([id]);
    const lure = vi.spyOn(flow, 'lure');
    flow.god = true;
    for (let s = 0; s < HUNT.every + 1 && come[0].hold <= 0 && come[0].mode !== 'chase'; s += 0.1) flow.step(0.1, false, p, boxes);
    expect(lure).not.toHaveBeenCalled();
    Object.assign(come[0], { x: at.x, z: at.z });
    flow.lanternOn = true;
    for (let s = 0; s < 2 * HUNT.every; s += 0.1) flow.step(0.1, false, p, boxes);
    expect(lure).toHaveBeenCalled(); // met: the night goes on as it does
  }
});

test('meet with the id of one not out tonight: the nearest, as with none', () => {
  const { flow, world } = inWorld(3);
  flow.sync(night(3));
  flow.remove(0);
  const walls = wallsAt(world, night(3), SHUT), home = bfsDistances(walls, Object.values(world.base.gateEdges).flatMap((e) => edgeCells(e)));
  const out = home.findIndex((d, c) => d === 4 && !isYard(c)), p = newPlayer(out), boxes = liveBoxSource(world, night(3), SHUT_POSE);
  for (let s = 0; s < CONFIG.HUSK.emerge + 1; s += 0.1) flow.step(0.1, false, p, boxes);
  expect(flow.meet(cellCenter(out), 0)).toBe(true);
});

test('once a meeting is called, the first Husk to see the player stands FIRST_STARE s; after it, the usual hold', () => {
  const { flow } = make();
  const tp = night(2);
  flow.sync(tp);
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, tp, SHUT_POSE);
  risen(flow, p, boxes);
  flow.god = true;
  const a = anchorOf(SPOT.cell, SPOT.side);
  Object.assign(p, { x: a.x, z: a.z });
  const h = huskBeside(flow, 'chase');
  expect(flow.meet(p)).toBe(true); // one this near is only drawn
  const spot = (): number => {
    Object.assign(h, { mode: 'patrol', hold: 0, lastSeen: null });
    flow.step(0.1, false, p, boxes);
    return h.hold;
  };
  expect(spot()).toBe(FIRST_STARE);
  expect(FIRST_STARE).toBeGreaterThan(2 * CONFIG.HUSK.spotHold);
  expect(spot()).toBe(CONFIG.HUSK.spotHold);
  // Caught already tonight: longer each time, to a limit.
  for (const [catches, secs] of [[1, FIRST_STARE + STARE_MORE], [2, STARE_MAX], [9, STARE_MAX]] as const) {
    flow.catches = catches;
    expect(flow.meet(p)).toBe(true);
    expect(spot()).toBe(secs);
  }
});

test('the hunt leaves a player in the Yard, or hidden in a spot, alone', () => {
  for (const where of ['yard', 'hidden'] as const) {
    const { flow } = make();
    flow.god = true;
    flow.sync(night(2));
    const p = newPlayer(where === 'yard' ? YARD_CENTRE : SPOT.cell), boxes = liveBoxSource(W, night(2), SHUT_POSE);
    if (where === 'hidden') flow.hide(SPOT.id, p);
    const lure = vi.spyOn(flow, 'lure');
    for (let i = 0; i < 60; i++) flow.step(0.5, false, p, boxes);
    expect(lure, where).not.toHaveBeenCalled();
  }
});

test("the twenty-first's figure: one more pool figure in Sol's look, never one of tonight's Husks; null sinks it back into the pool", () => {
  const { scene, flow } = make();
  flow.sync(night(2));
  flow.animate(3);
  const ids = flow.husks.map((h) => h.id), views = flow.views().length;
  const shownList = () => scene.children.filter((o): o is HuskMesh => o instanceof HuskMesh && o.body.visible);
  const was = new Set(shownList());
  const at = { x: 10, z: -6, yaw: 0.7 };
  flow.stand(TWENTY_FIRST, at, TWENTY_FIRST_LOOK);
  const added = shownList().filter((m) => !was.has(m));
  expect(added).toHaveLength(1);
  const fig = added[0];
  expect(fig.rag).toBe(HUSK_LOOKS.sol.rag);
  expect(fig.size).toBe(HUSK_LOOKS.sol.size);
  expect([fig.x, fig.z]).toEqual([at.x, at.z]);
  expect(fig.yaw).toBeCloseTo(-at.yaw); // a figure turns by −heading: it faces along (sin yaw, −cos yaw)
  expect(fig.bodyY).toBe(0); // risen at once
  expect(flow.husks.map((h) => h.id)).toEqual(ids);
  expect(flow.views()).toHaveLength(views);
  flow.animate(0.5);
  expect([fig.x, fig.z, fig.bodyY]).toEqual([at.x, at.z, 0]); // standing still
  const pool = (flow as unknown as { pool: { acquire: () => unknown; free: HuskMesh[] } }).pool;
  const acquire = vi.spyOn(pool, 'acquire');
  flow.stand(TWENTY_FIRST, { ...at });
  expect(acquire).not.toHaveBeenCalled();
  flow.stand(TWENTY_FIRST, { x: 12, z: -6, yaw: 0.7 }); // a new spot moves it
  expect(acquire).not.toHaveBeenCalled();
  expect([fig.x, fig.z]).toEqual([12, -6]);
  flow.clear();
  expect(shownList()).toEqual([fig]);
  flow.sync(night(3));
  flow.dawn();
  expect(fig.body.visible).toBe(true);
  expect(flow.husks).toHaveLength(0);
  flow.stand(TWENTY_FIRST, null);
  for (let t = 0; t < SINK_SECONDS + 0.1; t += 0.1) flow.animate(0.1);
  expect(fig.body.visible).toBe(false);
  expect(pool.free).toContain(fig);
  expect(fig.rag).toBe(NO_RAG);
});

test("the exit's twenty (stage 6): standAll stands twenty pool figures at once, each in its person's rag and build; stand(id, null) sinks one; standAll([]) sinks all", () => {
  const { scene, flow } = make();
  flow.sync(night(2));
  flow.animate(3);
  flow.clear();
  const shownList = () => scene.children.filter((o): o is HuskMesh => o instanceof HuskMesh && o.body.visible);
  const pool = (flow as unknown as { pool: { free: HuskMesh[] } }).pool;
  expect(shownList()).toHaveLength(0);
  const twenty = Array.from({ length: STAND_HUSKS.length }, (_, id) => ({ id, x: 30 + id, z: -12 - (id % 2) * 4, yaw: 0.1 * id }));
  flow.standAll(twenty, standLook);
  const shown = shownList();
  expect(shown).toHaveLength(20);
  expect(flow.standingCount).toBe(20);
  expect(flow.husks).toHaveLength(0);
  expect(flow.views()).toHaveLength(0);
  for (const h of twenty) {
    const fig = shown.find((m) => m.x === h.x && m.z === h.z)!;
    expect(fig, `Husk ${h.id}`).toBeDefined();
    expect(fig.rag, `Husk ${h.id}`).toBe(standLook(h.id).rag);
    expect(fig.size, `Husk ${h.id}`).toBe(standLook(h.id).size);
    expect(fig.bodyY, `Husk ${h.id}`).toBe(0); // risen at once
  }
  expect(pool.free).toHaveLength(HUSK_POOL - 20);
  // The same list again acquires nothing and moves nothing.
  flow.standAll(twenty, standLook);
  expect(shownList()).toEqual(shown);
  expect(pool.free).toHaveLength(HUSK_POOL - 20);
  // One hit: Husk 4 sinks, the pool takes its figure back once it is under, and the nineteen stand on.
  const four = shown.find((m) => m.x === twenty[4].x)!;
  flow.stand(4, null);
  expect(flow.standingCount).toBe(19);
  for (let t = 0; t < SINK_SECONDS + 0.1; t += 0.1) flow.animate(0.1);
  expect(shownList()).toHaveLength(19);
  expect(shownList()).not.toContain(four);
  expect(pool.free).toHaveLength(HUSK_POOL - 19);
  // clear() and dawn() leave them; the twenty-first's null (another id) leaves them too.
  flow.clear();
  flow.dawn();
  flow.stand(99, null);
  expect(shownList()).toHaveLength(19);
  // A list without some sinks those only.
  flow.standAll(twenty.filter((h) => h.id !== 4 && h.id !== 7), standLook);
  expect(flow.standingCount).toBe(18);
  flow.standAll([]);
  expect(flow.standingCount).toBe(0);
  for (let t = 0; t < SINK_SECONDS + 0.1; t += 0.1) flow.animate(0.1);
  expect(shownList()).toHaveLength(0);
  expect(pool.free).toHaveLength(HUSK_POOL);
});

test("GM-6: while the exit's figures stand, a night that reaches its rise fills no pool around them; let go, the night's Husks rise as on any night", () => {
  const { flow } = make();
  // The door opened before the rise (the gun line's flight reaches it by day or dusk): the story's `husks` cue clears
  // the night and stands its figures (Game), and the clock runs on to NIGHTS.riseAt under the held night.
  flow.sync(night(5, CONFIG.NIGHTS.riseAt - 1));
  flow.clear();
  flow.standAll([{ id: 3, x: 30, z: -12, yaw: 0 }]);
  flow.sync(night(5, CONFIG.NIGHTS.riseAt));
  flow.sync(night(5, 60));
  expect([flow.husks.length, flow.views().length, flow.takeRisen().length, flow.standingCount]).toEqual([0, 0, 0, 1]);
  // The twenty-first stands only at dusk, and is let go as the night begins: no night is lost to a figure that stood.
  flow.standAll([]);
  flow.sync(night(5, 61));
  expect([flow.husks.length, flow.takeRisen().length, flow.standingCount]).toEqual([ALL, ALL, 0]);
});

test('beta stage 05: up a wall or on a top, no Husk catches you; they wait below', () => {
  const { flow } = make();
  const tp = night(1);
  flow.sync(tp);
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, tp, SHUT_POSE);
  risen(flow, p, boxes);
  huskBeside(flow, 'chase');
  flow.up = true;
  for (let i = 0; i < 20; i++) expect(flow.step(0.05, false, p, boxes)).toBe('none');
  flow.up = false;
  let out = 'none';
  for (let i = 0; i < 20 && out === 'none'; i++) out = flow.step(0.05, false, p, boxes);
  expect(out).toBe('caught');
});

// Beta 15e: the axe (§8.2). A struck Husk reels back and staggers, and the night hears the hurt (P6); NPC_05 reaches out
// instead, with no hurt; neither touches one following you.
test('the axe: strike knocks a Husk back staggering and reports the hit; reach stops one with no hurt', () => {
  const { flow, p, boxes } = storyNight(CROWD);
  const [a, b] = hasLegs(flow, p);
  const hurts: [number, string][] = [];
  flow.onHurt = (id, how) => void hurts.push([id, how]);
  const from = { x: a.x, z: a.z + 1 }, before = Math.hypot(a.x - from.x, a.z - from.z);
  expect(flow.strike(a.id, from.x, from.z)).toBe(true);
  expect(a.mode).toBe('struck');
  for (let i = 0; i < 4; i++) flow.step(0.1, false, p, boxes);
  expect(Math.hypot(a.x - from.x, a.z - from.z)).toBeGreaterThan(before);
  expect(hurts).toEqual([[a.id, 'hit']]);
  expect(flow.reach(b.id, b.x + 1, b.z)).toBe(true);
  expect(b.mode).toBe('reach');
  expect(hurts.length).toBe(1);
  b.mode = 'called';
  expect(flow.strike(b.id, b.x, b.z + 1)).toBe(false);
  expect(flow.reach(b.id, b.x, b.z + 1)).toBe(false);
  expect(flow.strike(999, 0, 0)).toBe(false);
});
