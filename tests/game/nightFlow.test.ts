import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { SIDE_UNIT, YARD_CENTRE, anchorOf, cellCenter, worldToCell } from '../../src/core/grid';
import { newAir } from '../../src/core/hiding';
import { husksOnNight } from '../../src/core/rules';
import { ringDist } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import { liveBoxSource } from '../../src/game/collision';
import { HUSK_POOL, NightFlow, sightRange, spawnHusks } from '../../src/game/nightFlow';
import { newPlayer } from '../../src/game/player';

const W = createWorld(7);

test('spawn counts per night', () => {
  [1, 4, 7].forEach(n => expect(spawnHusks(W, n)).toHaveLength(CONFIG.HUSKS_PER_NIGHT[n - 1]));
  expect(spawnHusks(W, 9)).toHaveLength(6); // late nights keep the last count
  spawnHusks(W, 7).forEach(h => expect(W.burrows).toContain(worldToCell(h.x, h.z)));
});
test('sight range follows lantern', () => { expect(sightRange(true)).toBe(30); expect(sightRange(false)).toBe(8); });

/** Night `day` at `t`, by default once its Husks have risen (CONFIG.NIGHTS.riseAt). */
const night = (day: number, t = 20): TimePoint => ({ day, phase: 'night', t });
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
  for (let t = 0; t < CONFIG.HUSK.emerge + 0.05; t += 0.1) flow.step(0.1, false, p, boxes);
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
  expect(flow.husks).toHaveLength(husksOnNight(1));
  expect(flow.takeRisen()).toEqual(spawnHusks(W, 1).map(({ x, z }) => ({ x, z })));
  expect(flow.takeRisen()).toEqual([]);
});

test('the Husks that rise after the big wave are taken once', () => {
  const { flow } = make();
  expect(flow.takeRisen()).toEqual([]); // nothing has risen by day
  flow.sync(night(1));
  const spots = flow.takeRisen();
  expect(spots).toHaveLength(husksOnNight(1));
  expect(spots).toEqual(spawnHusks(W, 1).map(({ x, z }) => ({ x, z })));
  for (const s of spots) expect(W.burrows).toContain(worldToCell(s.x, s.z));
  expect(flow.takeRisen()).toEqual([]);
  flow.sync(night(1, 20.016)); // the next frame, the same night
  expect(flow.takeRisen()).toEqual([]);
  flow.sync(night(2)); // a debug jump into the next night: its Husks rise, and scream, too
  expect(flow.takeRisen()).toHaveLength(husksOnNight(2));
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

test('dawn sinks the Husks over 2 s, and ends a night caught', () => {
  const { scene, flow } = make();
  flow.sync(night(1));
  flow.animate(3);
  flow.dawn();
  expect(flow.husks).toHaveLength(0); // they no longer hunt while they sink
  flow.animate(1);
  expect(pointLights(scene).filter((l) => l.intensity > 0)).toHaveLength(CONFIG.HUSKS_PER_NIGHT[0]);
  flow.animate(1.05);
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

  flow.stepOut(p, liveBoxSource(W, tp));
  expect(towardWall(p)).toBeCloseTo((CONFIG.CELL - CONFIG.WALL_T) / 2 - CONFIG.PLAYER.radius);
  expect(flow.hiddenIn).toBe(-1);
  expect(veil.visible).toBe(false);
  expect(flow.hideMeter()).toBeUndefined();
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

test('sprinting is noisy; hiding and breathing out are silent', () => {
  const { flow } = make();
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, night(1));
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
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, night(1));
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
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, night(1));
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
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, night(1));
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
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, tp);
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
  const p = newPlayer(SPOT.cell), boxes = liveBoxSource(W, tp);
  risen(flow, p, boxes);
  flow.hide(SPOT.id, p);
  for (let i = 0; i < 119; i++) expect(flow.step(0.1, false, p, boxes)).toBe('none');
  expect(flow.step(0.1, false, p, boxes)).toBe('none');
  expect(flow.airEvent).toBe('out');

  // A Husk stands 3 m straight out from the spot with its back to it, just beyond the 2.5 m close sense, so it cannot
  // see the breath. The sniff stands in for a Husk pausing on its round: it only holds it still until it turns. The
  // other Husk patrols on, out of sight of the spot.
  const a = anchorOf(SPOT.cell, SPOT.side), [nx, nz] = SIDE_UNIT[SPOT.side];
  const toSpot = Math.atan2(nx, -nz);
  const h = flow.husks[0];
  Object.assign(h, { mode: 'sniff', timer: CONFIG.HUSK.sniffTime, x: a.x - 3 * nx, z: a.z - 3 * nz, heading: toSpot + Math.PI });
  for (let i = 0; i < 12; i++) expect(flow.step(0.1, false, p, boxes)).toBe('none');
  expect(h.mode).toBe('sniff'); // 1.2 s into the breath and still unseen

  h.heading = toSpot; // it turns round
  expect(flow.step(0.1, false, p, boxes)).toBe('none');
  expect(h.mode).toBe('chase'); // it sees the breath, 0.2 s before the end
  expect(flow.breathingAt).toBe(SPOT.id);
  expect(flow.step(0.1, false, p, boxes)).toBe('none'); // closing in, but not within reach yet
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
  flow.step(3, false, p, liveBoxSource(W, night(2))); // 3 s of held air, hidden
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
  flow.dawn();
  expect(flow.lanternOn).toBe(false);
});
