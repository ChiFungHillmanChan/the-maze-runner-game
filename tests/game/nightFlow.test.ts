import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { N, SIDE_UNIT, anchorOf, cellCenter, cellIdx, worldToCell } from '../../src/core/grid';
import { newRun } from '../../src/core/rules';
import { ringDist } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import { liveBoxSource } from '../../src/game/collision';
import { HUSK_POOL, NightFlow, sightRange, spawnHusks } from '../../src/game/nightFlow';
import { newPlayer } from '../../src/game/player';
import { EMERGE_SECONDS } from '../../src/render/husk';

const W = createWorld(7);

test('spawn counts per night', () => {
  [1, 4, 7].forEach(n => expect(spawnHusks(W, n)).toHaveLength(CONFIG.HUSKS_PER_NIGHT[n - 1]));
  spawnHusks(W, 7).forEach(h => expect(W.burrows).toContain(worldToCell(h.x, h.z)));
});
test('sight range follows lantern', () => { expect(sightRange(true)).toBe(30); expect(sightRange(false)).toBe(8); });

const YARD_CENTRE = cellIdx((N - 1) / 2, (N - 1) / 2);
const night = (day: number, t = 10): TimePoint => ({ day, phase: 'night', t });
const dayTime = (day: number): TimePoint => ({ day, phase: 'day', t: 10 });
/** The hide spot nearest the Yard: far from every burrow, so no Husk reaches it within a few steps. */
const SPOT = [...W.hideSpots].sort((a, b) => ringDist(a.cell) - ringDist(b.cell))[0];
const make = () => {
  const scene = new THREE.Scene();
  const veil = new THREE.Group();
  return { scene, veil, flow: new NightFlow(W, scene, veil) };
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
  for (let t = 0; t < EMERGE_SECONDS + 0.05; t += 0.1) flow.step(0.1, false, p, boxes);
};

test('sync spawns a night\'s Husks once, and clears them by day or dusk', () => {
  const { flow } = make();
  flow.sync(night(2));
  const first = flow.husks.map((h) => h.id);
  expect(first).toHaveLength(CONFIG.HUSKS_PER_NIGHT[1]);
  flow.sync(night(2, 80)); // same night: nothing new, even after a debug jump inside it
  expect(flow.husks.map((h) => h.id)).toEqual(first);
  flow.sync(night(3)); // a jump straight into the next night
  expect(flow.husks).toHaveLength(CONFIG.HUSKS_PER_NIGHT[2]);
  flow.sync({ day: 4, phase: 'dusk', t: 30 });
  expect(flow.husks).toHaveLength(0);
  flow.sync(night(4));
  flow.sync(dayTime(5));
  expect(flow.husks).toHaveLength(0);
});

test('R12: the Husk lights are pooled, always in the scene, and dark when idle', () => {
  const { scene, flow } = make();
  const lights = pointLights(scene);
  expect(lights).toHaveLength(HUSK_POOL);
  expect(HUSK_POOL).toBe(Math.max(...CONFIG.HUSKS_PER_NIGHT) + 2);
  expect(lights.every((l) => shown(l) && l.intensity === 0)).toBe(true);
  flow.sync(night(7));
  flow.animate(3); // fully out of the ground
  expect(pointLights(scene)).toEqual(lights);
  expect(lights.filter((l) => l.intensity > 0)).toHaveLength(CONFIG.HUSKS_PER_NIGHT[6]);
  flow.sync(dayTime(8));
  expect(pointLights(scene)).toEqual(lights);
  expect(lights.every((l) => shown(l) && l.intensity === 0)).toBe(true);
});

test('dawn sinks the Husks over 2 s and counts a night survived outside the Yard', () => {
  const { scene, flow } = make();
  const run = newRun();
  flow.sync(night(1));
  flow.animate(3);
  flow.dawn(run, SPOT.cell);
  expect(run.nightsOutside).toBe(1);
  expect(flow.husks).toHaveLength(0); // they no longer hunt while they sink
  flow.animate(1);
  expect(pointLights(scene).filter((l) => l.intensity > 0)).toHaveLength(CONFIG.HUSKS_PER_NIGHT[0]);
  flow.animate(1.05);
  expect(pointLights(scene).every((l) => l.intensity === 0)).toBe(true);

  flow.sync(night(2));
  flow.dawn(run, YARD_CENTRE); // slept, or woke in the Yard
  expect(run.nightsOutside).toBe(1);
  flow.sync(night(3));
  flow.noteCaught();
  flow.dawn(run, SPOT.cell); // a caught night never counts
  expect(run.nightsOutside).toBe(1);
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
  expect(flow.breathMeter()).toBe(1);
  flow.toggleLantern('night'); // no lantern while hidden
  expect(flow.lanternOn).toBe(false);

  p.yaw += 2; p.pitch = 1.2; // the view stays on the gap in the vines
  flow.holdView(p);
  expect(facingOut(p.yaw)).toBeGreaterThan(0.7);
  expect(Math.abs(p.pitch)).toBeLessThan(0.5);

  flow.stepOut(p, liveBoxSource(W, tp));
  expect(towardWall(p)).toBeCloseTo((CONFIG.CELL - CONFIG.WALL_T) / 2 - CONFIG.PLAYER.radius);
  expect(flow.hiddenIn).toBe(-1);
  expect(veil.visible).toBe(false);
  expect(flow.breathMeter()).toBeUndefined();
});

test('justHid is true for exactly one tick', () => {
  const { flow } = make();
  const tp = night(1);
  flow.sync(tp);
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, tp);
  flow.hide(SPOT.id, p);
  flow.step(0.016, false, p, boxes);
  expect(flow.view.justHid).toBe(true);
  expect(flow.view.hiddenIn).toBe(SPOT.id);
  flow.step(0.016, false, p, boxes);
  expect(flow.view.justHid).toBe(false);
  expect(flow.view.hiddenIn).toBe(SPOT.id);
});

test('Space drives the breath meter while hidden; sprinting and gasps are noisy', () => {
  const { flow } = make();
  const tp = night(1);
  flow.sync(tp);
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, tp);
  p.noisy = true;
  flow.step(0.1, false, p, boxes);
  expect(flow.view.noisy).toBe(true);
  p.noisy = false;
  flow.hide(SPOT.id, p);
  flow.step(1, true, p, boxes);
  expect(flow.view.holdingBreath).toBe(true);
  expect(flow.breathMeter()).toBeCloseTo((CONFIG.BREATH.seconds - 1) / CONFIG.BREATH.seconds);
  expect(flow.view.noisy).toBe(false);
  for (let i = 0; i < 5; i++) flow.step(1, true, p, boxes); // runs dry: a gasp
  expect(flow.view.noisy).toBe(true);
  expect(flow.view.holdingBreath).toBe(false);
});

test('gasped is set for the step the held breath runs out, and only that step (the gasp sound hangs on it)', () => {
  const { flow } = make();
  const tp = night(1);
  flow.sync(tp);
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, tp);
  flow.hide(SPOT.id, p);
  const seen: boolean[] = [];
  for (let i = 0; i < 8; i++) {
    flow.step(1, true, p, boxes);
    seen.push(flow.gasped);
  }
  expect(seen).toEqual([false, false, false, false, false, true, false, false]);
});

/** One Husk of night 1 put right beside the player in SPOT's cell, the other left in its burrow. */
const huskBeside = (flow: NightFlow, mode: 'chase' | 'flush') => {
  const h = flow.husks[0], a = anchorOf(SPOT.cell, SPOT.side), c = cellCenter(SPOT.cell);
  Object.assign(h, { mode, path: [], spot: SPOT.id, x: (a.x + c.x) / 2, z: (a.z + c.z) / 2, lastSeen: { x: a.x, z: a.z }, unseen: 0, repath: 0 });
  return h;
};

test('a flush ejects the player at the anchor, facing away from the wall, pushed clear of it', () => {
  const { veil, flow } = make();
  const tp = night(1);
  flow.sync(tp);
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, tp);
  risen(flow, p, boxes);
  flow.hide(SPOT.id, p);
  flow.step(0.016, false, p, boxes);
  p.yaw += 0.5;
  huskBeside(flow, 'flush');
  let out = 'none';
  for (let i = 0; i < 20 && out === 'none'; i++) out = flow.step(0.05, true, p, boxes);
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
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, tp);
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

test('reset (a caught wake, a disposed run) leaves no hiding, a full breath, no veil and the lantern out', () => {
  const { flow, veil } = make();
  const p = newPlayer(YARD_CENTRE);
  flow.sync(night(2));
  flow.toggleLantern('night');
  expect(flow.lanternOn).toBe(true);
  flow.hide(SPOT.id, p);
  flow.step(3, true, p, liveBoxSource(W, night(2))); // holding breath, hidden
  expect(flow.hiddenIn).toBe(SPOT.id);
  expect(flow.breath.breath).toBeLessThan(CONFIG.BREATH.seconds);
  expect(veil.visible).toBe(true);
  flow.toggleLantern('night'); // no lantern while hidden, so light it again after a reset
  flow.reset();
  expect(flow.hiddenIn).toBe(-1);
  expect(flow.breathMeter()).toBeUndefined();
  expect(flow.breath).toMatchObject({ breath: CONFIG.BREATH.seconds, holding: false });
  expect(veil.visible).toBe(false);
  expect(flow.lanternOn).toBe(false);
});

test('a Husk rising out of its burrow does not hunt until it is fully out', () => {
  const { flow } = make();
  const tp = night(1);
  flow.sync(tp);
  const h = flow.husks[0];
  const p = newPlayer(worldToCell(h.x, h.z)); // standing right on its burrow
  const boxes = liveBoxSource(W, tp);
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
  const boxes = liveBoxSource(W, night(1));
  for (let i = 0; i < 19; i++) expect(flow.step(0.1, false, p, boxes)).toBe('none');
});

test('dawn puts the lantern out, so a wake after sleeping fades in on daylight, not lantern light', () => {
  const { flow } = make();
  flow.sync(night(1));
  flow.toggleLantern('night');
  expect(flow.lanternOn).toBe(true);
  flow.dawn(newRun(), YARD_CENTRE);
  expect(flow.lanternOn).toBe(false);
});
