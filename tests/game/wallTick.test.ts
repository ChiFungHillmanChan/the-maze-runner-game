import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { blockingKey, lockChanges, lockPoseAt, openVaultsAt, vaultDoorPoseAt, wallsAt, DOOR_BLOCKS_ABOVE } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { WallTick } from '../../src/game/wallTick';
import type { TimePoint } from '../../src/core/clock';

/** The run's own walls (RunState) with the core door never opened. */
const SHUT = { coreDoorOpen: false };

const W = createWorld(7);
const v = W.vaults[0];
const night = v.period; // its first night open

test('openVaultsAt: bit i is set exactly while vault i\'s door is down to DOOR_BLOCKS_ABOVE, as wallsAt opens it', () => {
  for (let t = 70; t < 140; t += 0.05) {
    const tp: TimePoint = { day: night, phase: 'night', t };
    const bits = openVaultsAt(W, tp);
    W.vaults.forEach((vault, i) => {
      const open = vaultDoorPoseAt(vault, tp) <= DOOR_BLOCKS_ABOVE;
      expect(((bits >> i) & 1) === 1).toBe(open);
      expect(wallsAt(W, tp, SHUT)[vault.door]).toBe(open ? 0 : 1);
    });
  }
});

test('M11: frame by frame, the Husks\' walls shut a vault door the same frame it starts to block the player, and open it no sooner', () => {
  // As GameUi.stepMap runs it: the shared walls are worked out again only when the tick says so (ruling R13).
  for (const [from, to] of [[134, 137], [76, 79]]) {
    const tick = new WallTick(0.25);
    let walls = wallsAt(W, { day: night, phase: 'night', t: from }, SHUT);
    for (let t = from; t < to; t += 1 / 60) {
      const tp: TimePoint = { day: night, phase: 'night', t };
      if (tick.due(1 / 60, blockingKey(W, tp))) walls = wallsAt(W, tp, SHUT);
      const blocks = vaultDoorPoseAt(v, tp) > DOOR_BLOCKS_ABOVE;
      expect(walls[v.door], `t ${t.toFixed(3)} pose ${vaultDoorPoseAt(v, tp).toFixed(3)}`).toBe(blocks ? 1 : 0);
    }
  }
});

test('the tick still comes every 0.25 s with no door change, and at once after reset', () => {
  const tick = new WallTick(0.25);
  const key = blockingKey(W, { day: 1, phase: 'day', t: 1 });
  expect(tick.due(0.016, key)).toBe(true);
  let n = 0;
  for (let i = 0; i < 8; i++) if (tick.due(0.125, key)) n++; // 1 s in steps a float holds exactly
  expect(n).toBe(4);
  tick.reset();
  expect(tick.due(0.001, key)).toBe(true);
  expect(tick.due(0.001, key)).toBe(false);
});

test("the tick is due on the frame a lock's blocking changes, with no door change (P3-PF17)", () => {
  // Night 1's locks rise with wave 1, long before any vault door moves at wave 2.
  const night1 = 1;
  const { rising } = lockChanges(W, night1);
  expect(rising.length).toBeGreaterThan(0);
  const edge = rising[0];
  const from = CONFIG.WAVE_TIMES[0], to = from + CONFIG.SHIFT_DURATION + 1;
  const at = (t: number): TimePoint => ({ day: night1, phase: 'night', t });
  const tick = new WallTick(1e9); // no timed tick in the window: only a key change makes one due
  expect(tick.due(0, blockingKey(W, at(from)))).toBe(true);
  const doors = openVaultsAt(W, at(from));
  let walls = wallsAt(W, at(from), SHUT);
  let crossed = 0;
  for (let t = from + 1 / 60; t < to; t += 1 / 60) {
    const tp = at(t);
    expect(openVaultsAt(W, tp)).toBe(doors); // no door moves
    const blocks = lockPoseAt(W, edge, tp) > DOOR_BLOCKS_ABOVE;
    const wasBlocking = walls[edge] === 1;
    const due = tick.due(1 / 60, blockingKey(W, tp));
    if (blocks !== wasBlocking) {
      expect(due, `t ${t.toFixed(3)}`).toBe(true);
      crossed++;
    }
    if (due) walls = wallsAt(W, tp, SHUT);
    expect(walls[edge], `t ${t.toFixed(3)}`).toBe(blocks ? 1 : 0);
  }
  expect(crossed).toBe(1);
});

test('the tick is due on the frame the gates are held or let go, so the map and the Husks never wait for it (Task 16)', () => {
  const tp: TimePoint = { day: 41, phase: 'night', t: 60 };
  const tick = new WallTick(1e9); // no timed tick in the window: only a key change makes one due
  expect(tick.due(0, blockingKey(W, tp))).toBe(true);
  expect(tick.due(1 / 60, blockingKey(W, tp))).toBe(false);
  expect(blockingKey(W, tp, true)).not.toBe(blockingKey(W, tp));
  expect(tick.due(1 / 60, blockingKey(W, tp, true))).toBe(true);
  expect(tick.due(1 / 60, blockingKey(W, tp, true))).toBe(false);
  expect(tick.due(1 / 60, blockingKey(W, tp))).toBe(true);
  // What that tick works out: every gate open while held, at night as by day; shut at night once let go.
  const gates = Object.values(W.base.gateEdges);
  expect(gates.map((e) => wallsAt(W, tp, { ...SHUT, gatesHeld: true })[e])).toEqual(gates.map(() => 0));
  expect(gates.map((e) => wallsAt(W, tp, SHUT)[e])).toEqual(gates.map(() => 1));
});
