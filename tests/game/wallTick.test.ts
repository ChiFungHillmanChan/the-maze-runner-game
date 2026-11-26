import { expect, test } from 'vitest';
import { openVaultsAt, vaultDoorPoseAt, wallsAt, DOOR_BLOCKS_ABOVE } from '../../src/core/timeline';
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
      if (tick.due(1 / 60, openVaultsAt(W, tp))) walls = wallsAt(W, tp, SHUT);
      const blocks = vaultDoorPoseAt(v, tp) > DOOR_BLOCKS_ABOVE;
      expect(walls[v.door], `t ${t.toFixed(3)} pose ${vaultDoorPoseAt(v, tp).toFixed(3)}`).toBe(blocks ? 1 : 0);
    }
  }
});

test('the tick still comes every 0.25 s with no door change, and at once after reset', () => {
  const tick = new WallTick(0.25);
  expect(tick.due(0.016, 0)).toBe(true);
  let n = 0;
  for (let i = 0; i < 8; i++) if (tick.due(0.125, 0)) n++; // 1 s in steps a float holds exactly
  expect(n).toBe(4);
  tick.reset();
  expect(tick.due(0.001, 0)).toBe(true);
  expect(tick.due(0.001, 0)).toBe(false);
});
