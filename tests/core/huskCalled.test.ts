import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { MID, cellCenter, cellIdx, worldToCell } from '../../src/core/grid';
import {
  FOLLOW_GAP, callHusk, lungeHusk, newHusk, openGates, raidHusk, stepHusk, type HuskEnv, type PlayerView,
} from '../../src/core/husk';
import { rngFor } from '../../src/core/rng';
import { isYard } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';

// Beta stage 06's two modes on the build's AI: a Husk called by its right name follows you (into the base, past the
// gate), never catching; a raiding one walks to its fence and stands; a speed multiplier on every move.

const W = createWorld(7);
const NIGHT = { day: 2, phase: 'night' as const, t: 30 };
const walls = wallsAt(W, NIGHT, { coreDoorOpen: false });
const gates = Object.values(W.base.gateEdges);
const env = (): HuskEnv => ({ walls, hideSpots: W.hideSpots, rng: rngFor(1, 'test'), open: openGates(walls, gates) });
const view = (x: number, z: number, o: Partial<PlayerView> = {}): PlayerView =>
  ({ x, z, hiddenIn: -1, lanternOn: true, noisy: true, justHid: false, crouched: false, ...o });

/** Just inside the north gate, and four cells out from it. */
const INSIDE = cellIdx(MID, CONFIG.YARD_MIN), OUTSIDE = cellIdx(MID, CONFIG.YARD_MIN - 4);

test('the gates are shut tonight on the real walls, and open on the walls a called Husk walks', () => {
  expect(gates.every((e) => walls[e] !== 0)).toBe(true);
  expect(gates.every((e) => env().open![e] === 0)).toBe(true);
  expect(walls.some((v, i) => v !== 0 && env().open![i] === 0 && !gates.includes(i))).toBe(false);
});

test('called: it follows you through the shut gate into the base, keeps its gap, and never catches, even on top of you', () => {
  const h = newHusk(3, OUTSIDE), e = env();
  callHusk(h);
  expect(h.mode).toBe('called');
  const at = cellCenter(INSIDE), p = view(at.x, at.z);
  for (let i = 0; i < 200; i++) expect(stepHusk(h, p, e, 0.1)).toBe('none');
  expect(isYard(worldToCell(h.x, h.z))).toBe(true);
  expect(Math.hypot(h.x - p.x, h.z - p.z)).toBeGreaterThanOrEqual(FOLLOW_GAP - 1e-9);
  expect(Math.hypot(h.x - p.x, h.z - p.z)).toBeLessThan(FOLLOW_GAP + 0.5);
  Object.assign(h, { x: p.x, z: p.z });
  expect(stepHusk(h, p, e, 0.1)).toBe('none');
  expect(h.mode).toBe('called');
});

test('led to the lift: it walks there, not to you, for as long as it is led; then it follows again', () => {
  const at = cellCenter(INSIDE), h = newHusk(3, INSIDE), e = env(), p = view(at.x, at.z), lift = { x: at.x + 4, z: at.z + 3 };
  callHusk(h);
  for (let i = 0; i < 40; i++) {
    h.lure = { ...lift };
    expect(stepHusk(h, p, e, 0.1)).toBe('none');
  }
  expect(Math.hypot(h.x - lift.x, h.z - lift.z)).toBeLessThan(1e-6);
  expect([h.mode, h.lure]).toEqual(['called', null]);
  for (let i = 0; i < 60; i++) stepHusk(h, p, e, 0.1);
  expect(Math.hypot(h.x - p.x, h.z - p.z)).toBeLessThan(FOLLOW_GAP + 0.5);
});

test('a wrong name: it lunges, chasing at once with no scream, the player where they stand', () => {
  const h = newHusk(3, OUTSIDE), at = cellCenter(OUTSIDE);
  lungeHusk(h, at.x + 3, at.z);
  expect([h.mode, h.hold, h.lastSeen]).toEqual(['chase', 0, { x: at.x + 3, z: at.z }]);
});

test('raid: it walks to its point on the walls as they stand, stands there counting, and never catches', () => {
  const h = newHusk(4, OUTSIDE), from = cellCenter(OUTSIDE), e = env();
  raidHusk(h, { x: from.x + 1.2, z: from.z });
  const p = view(h.x, h.z); // the player right on it: ignored
  for (let i = 0; i < 20; i++) expect(stepHusk(h, p, e, 0.1)).toBe('none');
  expect(Math.hypot(h.x - from.x - 1.2, h.z - from.z)).toBeLessThan(CONFIG.HUSK.arrive + 1e-9);
  expect(h.mode).toBe('raid');
  expect(h.timer).toBeGreaterThan(1);
});

test('speed: every move is that much longer; absent, as before', () => {
  const run = (speed?: number): number => {
    const h = newHusk(4, OUTSIDE), from = cellCenter(OUTSIDE);
    if (speed !== undefined) h.speed = speed;
    raidHusk(h, { x: from.x + 1.5, z: from.z });
    stepHusk(h, view(0, 0), env(), 0.1);
    return h.x - from.x;
  };
  expect(run()).toBeCloseTo(CONFIG.HUSK.investigate * 0.1, 9);
  expect(run(1)).toBe(run());
  expect(run(1.3)).toBeCloseTo(CONFIG.HUSK.investigate * 0.1 * 1.3, 9);
});
