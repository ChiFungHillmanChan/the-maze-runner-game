import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { MID, cellCenter, cellIdx, worldToCell } from '../../src/core/grid';
import { STRIKE, newHusk, reachHusk, stepHusk, strikeHusk, type HuskEnv, type PlayerView } from '../../src/core/husk';
import { rngFor } from '../../src/core/rng';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';

// Beta stage 15e: the axe on a Husk (§8.2). Struck, it is knocked straight back from the swing, never out of its own
// cell (so never through a wall), staggers, then chases. Bram's Husk (NPC_05) is never struck: it stops and reaches out.

const W = createWorld(7);
const walls = wallsAt(W, { day: 2, phase: 'night', t: 30 }, { coreDoorOpen: false });
const env = (): HuskEnv => ({ walls, hideSpots: W.hideSpots, rng: rngFor(1, 'test') });
const view = (x: number, z: number): PlayerView => ({ x, z, hiddenIn: -1, lanternOn: true, noisy: false, justHid: false, crouched: false });
const CELL = cellIdx(MID - 20, MID - 20);

test('struck: knocked STRIKE.knock m straight back over STRIKE.knockTime s, staggering, then it chases', () => {
  const c = cellCenter(CELL), h = newHusk(2, CELL), e = env();
  const p = view(c.x, c.z + 1.5); // the player south of it: it is knocked north
  strikeHusk(h, p.x, p.z);
  expect(h.mode).toBe('struck');
  let t = 0;
  while (t < STRIKE.knockTime + 1e-6) {
    expect(stepHusk(h, p, e, 0.05)).toBe('none');
    t += 0.05;
  }
  expect(h.x).toBeCloseTo(c.x, 6);
  expect(c.z - h.z).toBeCloseTo(STRIKE.knock, 1);
  const stood = { x: h.x, z: h.z };
  for (let i = 0; i < 10; i++) stepHusk(h, p, e, 0.05); // the stagger stands
  expect([h.x, h.z]).toEqual([stood.x, stood.z]);
  expect(h.mode).toBe('struck');
  for (let i = 0; i < 40; i++) stepHusk(h, p, e, 0.05);
  expect(h.mode).toBe('chase');
});

test('struck by a wall: the knock-back stops inside its own cell', () => {
  const c = cellCenter(CELL), h = newHusk(2, CELL), e = env();
  h.z = c.z - CONFIG.CELL / 2 + 0.6; // near its north side already
  const p = view(c.x, h.z + 1);
  strikeHusk(h, p.x, p.z);
  for (let i = 0; i < 10; i++) stepHusk(h, p, e, 0.05);
  expect(worldToCell(h.x, h.z)).toBe(CELL);
  expect(h.z).toBeGreaterThan(c.z - CONFIG.CELL / 2);
});

test('reach (NPC_05): it stops, faces the swing and holds still STRIKE.reach s, then patrols; it never chases for it', () => {
  const c = cellCenter(CELL), h = newHusk(4, CELL), e = env();
  const p = view(c.x + 1.5, c.z);
  reachHusk(h, p.x, p.z);
  expect(h.mode).toBe('reach');
  expect(h.heading).toBeCloseTo(Math.atan2(1.5, 0), 6);
  for (let t = 0; t < STRIKE.reach - 0.1; t += 0.1) {
    stepHusk(h, p, e, 0.1);
    expect([h.x, h.z, h.mode]).toEqual([c.x, c.z, 'reach']);
  }
  stepHusk(h, p, e, 0.2);
  expect(h.mode).toBe('patrol');
});
