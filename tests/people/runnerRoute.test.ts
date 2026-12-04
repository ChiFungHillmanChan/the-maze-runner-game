import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { EDGE_COUNT, MID, cellCenter, cellIdx, edgeBetween, worldToCell, type Walls } from '../../src/core/grid';
import { bfsDistances } from '../../src/core/pathfind';
import { isYard, type Landmark } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { createWorld, type World } from '../../src/core/world';
import { npcDef } from '../../src/people/cast';
import { placeSpot } from '../../src/people/places';
import { mazePoseAt, runnerRoute, type MazeRoute } from '../../src/people/runnerRoute';
import { GATE_ZONE, NPC_RUNNERS, type RunnerId } from '../../src/people/runnerTypes';
import { TASK_SECONDS } from '../../src/people/work';

// The NPC runners' routes through their zones (C4): out of a gate, past the zone's landmarks nearest-first, and home.

const { leave, back, speed, maxSpeed } = CONFIG.RUNNERS;
/** The seconds a runner is out, and the most they can cover in them, in metres. */
const OUT_FOR = back - leave;
const BUDGET = maxSpeed * OUT_FOR;
const NOON = 300;
const SHUT = { coreDoorOpen: false };

const gateOf = (id: RunnerId) => npcDef(id).gate!;
const outSpot = (id: RunnerId) => placeSpot(`out${gateOf(id)}`, npcDef(id).workSlot);
/** Zones round the ring are 0..5, so two are `ringGap` apart going the shorter way. */
const ringGap = (a: number, b: number) => Math.min(Math.abs(a - b), 6 - Math.abs(a - b));

interface Case { seed: number; day: number; id: RunnerId; zone: number; world: World; walls: Walls; route: MazeRoute }

/** Seeds 1-3, days 2-3, every runner, and the zones at most one place round the ring from their gate's own: 54 routes. */
const CASES: Case[] = [];
for (const seed of [1, 2, 3]) {
  const world = createWorld(seed);
  for (const day of [2, 3]) {
    const walls = wallsAt(world, { day, phase: 'day', t: NOON }, SHUT);
    for (const id of NPC_RUNNERS) {
      for (let zone = 0; zone < 6; zone++) {
        if (ringGap(zone, GATE_ZONE[gateOf(id)]) > 1) continue;
        CASES.push({ seed, day, id, zone, world, walls, route: runnerRoute(walls, world, id, zone) });
      }
    }
  }
}

/** `walls` with the four gates shut, which seals the Yard in. */
function sealedYard(walls: Walls, world: World): Walls {
  const sealed = walls.slice();
  for (const e of Object.values(world.base.gateEdges)) sealed[e] = 1;
  return sealed;
}

const where = (c: Case) => `seed ${c.seed} day ${c.day} ${c.id} zone ${c.zone}`;
const near = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe("the runners' routes (C4)", () => {
  test('the sample covers every runner, and both a route that fits and one that does not', () => {
    expect(CASES).toHaveLength(54);
    expect(new Set(CASES.map((c) => c.id)).size).toBe(3); // Ivo, Cass and Oren: Mara runs no more (beta §7.8)
    expect(CASES.some((c) => c.route.landmarks > 0)).toBe(true);
    expect(CASES.some((c) => c.route.landmarks === 0)).toBe(true);
  });

  test("a route starts and ends on the runner's out spot, and stands there before RUNNERS.leave and after RUNNERS.back", () => {
    for (const c of CASES) {
      const spot = outSpot(c.id), outCell = worldToCell(spot.x, spot.z);
      expect(c.route.cells[0], where(c)).toBe(outCell);
      expect(c.route.cells[c.route.cells.length - 1], where(c)).toBe(outCell);
      for (const cs of [0, leave - 1, leave, back, back + 1, 600]) {
        const p = mazePoseAt(c.route, cs);
        expect(near(p, spot), `${where(c)} at ${cs}`).toBeLessThan(1e-6);
      }
      for (const cs of [0, leave - 1, back + 1, 600]) {
        const p = mazePoseAt(c.route, cs);
        expect(p.moving).toBe(false);
        expect(p.yaw).toBeCloseTo(spot.yaw, 9);
      }
      // Between the two they are somewhere else (a route that goes nowhere stands on the spot all day).
      if (c.route.length > 0) expect(near(mazePoseAt(c.route, (leave + back) / 2), spot), where(c)).toBeGreaterThan(1);
    }
  });

  test("every step of a route crosses an open edge of that day's walls", () => {
    for (const c of CASES) {
      const { cells } = c.route;
      for (let k = 1; k < cells.length; k++) expect(c.walls[edgeBetween(cells[k - 1], cells[k])], `${where(c)} step ${k}`).toBe(0);
    }
  });

  test('it keeps out of the Yard when the zone can be reached without it', () => {
    for (const c of CASES) {
      const sealed = bfsDistances(sealedYard(c.walls, c.world), [c.route.cells[0]]);
      const mine = c.world.landmarks.filter((l) => l.zone === c.zone);
      expect(mine.every((l) => sealed[l.cell] >= 0), `${where(c)}: a zone the sealed Yard shuts off`).toBe(true);
      expect(c.route.cells.some(isYard), where(c)).toBe(false);
    }
  });

  test('it lets the Yard in when there is no other way', () => {
    // Open ground, but for a wall down the grid's middle column that only the Yard's rows leave a gap in.
    const walls = new Uint8Array(EDGE_COUNT);
    for (let y = 0; y < CONFIG.GRID; y++) if (y < CONFIG.YARD_MIN || y > CONFIG.YARD_MAX) walls[edgeBetween(cellIdx(MID, y), cellIdx(MID + 1, y))] = 1;
    const id = NPC_RUNNERS.find((r) => gateOf(r) === 'S')!;
    const outCell = worldToCell(outSpot(id).x, outSpot(id).z);
    expect(isYard(outCell)).toBe(false);
    const landmark: Landmark = { zone: GATE_ZONE.S, slot: 0, kind: 'statue', name: 'fallen statue', cell: cellIdx(MID + 8, CONFIG.YARD_MAX + 1) };
    const route = runnerRoute(walls, { landmarks: [landmark] }, id, landmark.zone);
    expect(route.landmarks).toBe(1);
    expect(route.cells.some(isYard)).toBe(true);
    for (let k = 1; k < route.cells.length; k++) expect(walls[edgeBetween(route.cells[k - 1], route.cells[k])]).toBe(0);
  });

  test("it stops by each landmark it reaches, nearest first, and its speed stays within RUNNERS.speed..maxSpeed", () => {
    let held = 0;
    for (const c of CASES) {
      const { route } = c;
      expect(route.speed, where(c)).toBeGreaterThanOrEqual(speed);
      expect(route.speed, where(c)).toBeLessThanOrEqual(maxSpeed + 1e-9);
      expect(route.landmarks, where(c)).toBeLessThanOrEqual(3);

      // The landmarks it reaches are the zone's nearest by BFS distance from the out cell, in that order.
      const from = bfsDistances(sealedYard(c.walls, c.world), [route.cells[0]]);
      const nearest = c.world.landmarks.filter((l) => l.zone === c.zone).sort((a, b) => from[a.cell] - from[b.cell]);
      const reached = route.stops.slice(0, route.landmarks).map((s) => s.cell); // the first round's: later rounds stand again
      expect(reached, where(c)).toEqual(nearest.slice(0, route.landmarks).map((l) => l.cell));
      if (route.landmarks === 0) continue;

      // It is still at each of them, for the same time at each, and visits them in the order of the route.
      const holds = route.stops.map((s) => s.hold);
      // A route that uses all its time has no spare to stop in.
      if (holds[0] === 0) continue;
      expect(new Set(holds.map((h) => h.toFixed(6))).size, where(c)).toBe(1);
      let last = -Infinity;
      for (const stop of route.stops) {
        const mid = leave + stop.arrive + stop.hold / 2;
        expect(stop.arrive, where(c)).toBeGreaterThan(last);
        last = stop.arrive;
        const p = mazePoseAt(route, mid);
        const lm = cellCenter(stop.cell);
        expect(near(p, lm), `${where(c)} at the stop`).toBeLessThan(1e-6);
        expect(p.moving).toBe(false);
        held++;
      }
    }
    // A route with time to spare really stops, a stop at a time.
    expect(held).toBeGreaterThan(0);
  });

  test('at every landmark they reach a runner has time to stand and look round once, running faster or reaching one fewer to make it', () => {
    const ease = CONFIG.PEOPLE.ease;
    let checked = 0;
    for (const c of CASES.filter((q) => q.route.landmarks > 0)) {
      const { route } = c, hold = route.stops[0].hold;
      // The stand itself: the stop less the slowing into it and the getting away (half the change of speed each).
      const stand = hold - route.speed / ease;
      // And they are home in time, the run and the stops together.
      expect(route.length / route.speed + route.stops.length * hold, where(c)).toBeLessThanOrEqual(OUT_FOR + 1e-6);
      if (route.landmarks === 1 && stand < TASK_SECONDS.scan - 1e-6) {
        // The one landmark a run reaches is kept though it leaves no time to stand there: then they are flat out.
        expect(route.speed, where(c)).toBeCloseTo(maxSpeed, 9);
        continue;
      }
      expect(stand, where(c)).toBeGreaterThanOrEqual(TASK_SECONDS.scan - 1e-6);
      expect(mazePoseAt(route, leave + route.stops[0].arrive + hold / 2), where(c)).toMatchObject({ moving: false, speed: 0 });
      checked++;
    }
    // Most routes that reach a landmark check it.
    expect(checked).toBeGreaterThan(CASES.filter((q) => q.route.landmarks > 0).length * 0.8);
  });

  test('with time in hand they run the round again, and part of it, so no stand is much longer than a look', () => {
    const ease = CONFIG.PEOPLE.ease;
    let again = 0, longest = 0;
    for (const c of CASES.filter((q) => q.route.landmarks > 0)) {
      const { route } = c, k = route.landmarks, home = route.cells[0];
      const stand = route.stops[0].hold - route.speed / ease;
      longest = Math.max(longest, stand);
      // Never the minutes a short round used to leave: at most five looks (a part round under three cells is stood out).
      expect(stand, where(c)).toBeLessThanOrEqual(5 * TASK_SECONDS.scan);
      if (route.stops.length === k) continue;
      again++;
      // Going round again is done at their jog, never faster to fit it in.
      expect(route.speed, where(c)).toBeCloseTo(speed, 9);
      // The later stands: first the out cell, where the round ends and the next begins; then that, a landmark of the
      // round, or (the last of all) where a part round turns back.
      const marks = route.stops.slice(0, k).map((s) => s.cell), later = route.stops.slice(k);
      expect(later[0].cell, where(c)).toBe(home);
      later.forEach((s, i) => expect(s.cell === home || marks.includes(s.cell) || i === later.length - 1, `${where(c)} stand ${k + i}`).toBe(true));
      // And they are home at the end of it.
      expect(route.cells[route.cells.length - 1], where(c)).toBe(home);
    }
    expect(again).toBeGreaterThan(0);
    expect(longest).toBeGreaterThanOrEqual(TASK_SECONDS.scan - 1e-6);
  });

  test('a zone too far for one run drops landmarks until the route fits', () => {
    let dropped = 0, noFit = 0;
    for (const c of CASES) {
      expect(c.route.length, where(c)).toBeLessThanOrEqual(BUDGET + 1e-9);
      // The nearest landmark's round trip, in metres, with a cell's width for each end's step to the spot.
      const from = bfsDistances(sealedYard(c.walls, c.world), [c.route.cells[0]]);
      const nearest = Math.min(...c.world.landmarks.filter((l) => l.zone === c.zone).map((l) => from[l.cell]));
      const roundTrip = 2 * nearest * CONFIG.CELL + 2 * CONFIG.CELL;
      if (roundTrip <= BUDGET) expect(c.route.landmarks, where(c)).toBeGreaterThanOrEqual(1);
      if (c.route.landmarks < 3) dropped++;
      if (c.route.landmarks === 0) {
        noFit++;
        // It heads for the nearest landmark and turns back at half the budget, going flat out.
        expect(c.route.length, where(c)).toBeGreaterThan(BUDGET - 2 * CONFIG.CELL);
        expect(c.route.speed, where(c)).toBeGreaterThan(maxSpeed - 0.1);
      }
    }
    expect(dropped).toBeGreaterThan(0);
    expect(noFit).toBeGreaterThan(0);
  });

  test('mazePoseAt is still at the stops and the ends, moving between, and the same on every call', () => {
    for (const c of CASES.filter((q) => q.route.landmarks > 0).slice(0, 12)) {
      const { route } = c;
      let moving = 0, still = 0;
      for (let cs = leave; cs <= back; cs += 0.5) {
        const p = mazePoseAt(route, cs);
        expect(mazePoseAt(route, cs)).toEqual(p);
        expect(Number.isFinite(p.x) && Number.isFinite(p.z) && Number.isFinite(p.yaw), where(c)).toBe(true);
        if (p.moving) moving++; else still++;
      }
      expect(moving, where(c)).toBeGreaterThan(0);
      expect(still, where(c)).toBeGreaterThan(0);
      // Moving, they cover ground at the route's speed.
      const a = mazePoseAt(route, leave + 0.25), b = mazePoseAt(route, leave + 0.75);
      expect(near(a, b), where(c)).toBeLessThanOrEqual(0.5 * route.speed + 1e-9);
    }
  });

  test('with time to stand at a landmark a runner slows to a stand there and gets away again; through the gate they run', () => {
    const { ease } = CONFIG.PEOPLE, DT = 0.05;
    let stood = 0, sidesSeen = 0;
    for (const c of CASES.filter((q) => q.route.landmarks > 0)) {
      const { route } = c, hold = route.stops[0].hold, soft = hold >= route.speed / ease + 1;
      if (soft) stood++;
      let last = mazePoseAt(route, leave);
      for (let cs = leave + DT; cs <= back + 1e-9; cs += DT) {
        const p = mazePoseAt(route, cs);
        // No jump anywhere, and never over the route's speed.
        expect(near(p, last), `${where(c)} at ${cs.toFixed(2)}`).toBeLessThanOrEqual(route.speed * DT + 1e-6);
        expect(p.speed, `${where(c)} at ${cs.toFixed(2)}`).toBeLessThanOrEqual(route.speed + 1e-9);
        if (!p.moving) expect(p.speed, `${where(c)} at ${cs.toFixed(2)}`).toBe(0);
        last = p;
      }
      // Out through the gate at a run from the first step, and at a run until home.
      expect(mazePoseAt(route, leave + 0.1).speed, where(c)).toBeCloseTo(route.speed, 9);
      for (const [j, s] of route.stops.entries()) {
        const at = leave + s.arrive, there = cellCenter(s.cell);
        // Through the middle of the stop they stand on the landmark's cell.
        for (const f of [0.5, 0.25, 0.75]) {
          // (A route with no time to spare has no stand at all, and one with too little to slow down in stands only briefly.)
          if (s.hold === 0 || (f !== 0.5 && !soft)) continue;
          const p = mazePoseAt(route, at + s.hold * f);
          expect(p, `${where(c)} stop ${j}`).toMatchObject({ moving: false, speed: 0 });
          expect(near(p, there), `${where(c)} stop ${j}`).toBeLessThan(1e-6);
        }
        if (!soft) continue;
        // A stand of a second or more; half a second before they reach it they are still coming, slower than their
        // run, and half a second after they leave it they are under way but not yet at it.
        const lost = route.speed / (2 * ease);
        expect(s.hold - 2 * lost, `${where(c)} stop ${j}`).toBeGreaterThanOrEqual(1 - 1e-9);
        // (A run too short to reach their pace on is over sooner than that: those are left to the no-jump check above.)
        const metres = (k: number): number => (k < 0 ? 0 : k < route.stops.length ? (route.stops[k].arrive - k * s.hold) * route.speed : route.length);
        const full = route.speed ** 2 / ease;
        const sides = [
          ...(metres(j) - metres(j - 1) >= full ? [mazePoseAt(route, at + lost - 0.5)] : []),
          ...(metres(j + 1) - metres(j) >= full ? [mazePoseAt(route, at + s.hold - lost + 0.5)] : []),
        ];
        sidesSeen += sides.length;
        for (const p of sides) {
          expect(p.moving, `${where(c)} stop ${j}`).toBe(true);
          expect(p.speed, `${where(c)} stop ${j}`).toBeGreaterThan(0);
          expect(p.speed, `${where(c)} stop ${j}`).toBeLessThan(route.speed);
          expect(near(p, there), `${where(c)} stop ${j}`).toBeLessThan(route.speed * 0.5);
        }
      }
    }
    // The sample has routes with time in hand, and runs long enough to see the slowing and the getting away on.
    expect(stood).toBeGreaterThan(0);
    expect(sidesSeen).toBeGreaterThan(0);
  });
});
