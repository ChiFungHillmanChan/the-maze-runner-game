import { describe, expect, test } from 'vitest';
import { ROOM_WAKE } from '../../src/core/baseLayout';
import type { TimePoint } from '../../src/core/clock';
import { tpAt } from '../../src/core/hours';
import { BuildLook, LATE_SECS, TURN_SECS } from '../../src/game/buildLook';
import type { InputFrame } from '../../src/game/input';

const STILL = { forward: 0, strafe: 0, lookDX: 0, lookDY: 0 } as InputFrame;
const after = (tp: TimePoint, s: number): TimePoint => ({ ...tp, t: tp.t + s });

function rig(day = 1, at = { x: 0, z: 40, yaw: Math.PI }) {
  const look = new BuildLook(), player = { ...at, pitch: 0 };
  const start = tpAt(day, '21:00');
  let s = -1;
  const step = (o: { secs?: number; input?: Partial<InputFrame>; free?: boolean; jumped?: boolean } = {}): void => {
    for (let i = 0; i < Math.round((o.secs ?? 0.1) * 10); i++) {
      s += 0.1;
      look.step(s < 0 ? after(tpAt(day, '20:59'), 1 + s) : after(start, s), 0.1, { ...STILL, ...o.input }, player, o.free ?? true, o.jumped ?? false);
    }
  };
  return { player, step };
}

describe('the view at the first build (game/buildLook)', () => {
  test('turns to the nearest gate as day 1 comes to 21:00, and is then the player\'s again', () => {
    const r = rig(1, { x: 0, z: 40, yaw: 0 });
    r.step();
    expect(r.player.yaw).toBe(0);
    r.step({ secs: 1 + TURN_SECS + 0.2 });
    expect(Math.abs(r.player.yaw)).toBeCloseTo(Math.PI, 5); // the south gate, behind them
    expect(r.player.pitch).toBeGreaterThan(0);
    r.player.yaw = 1;
    r.step({ secs: 2 });
    expect(r.player.yaw).toBe(1);
  });

  test('from your room, out of its open front', () => {
    const r = rig(1, { ...ROOM_WAKE, yaw: 2 });
    r.step({ secs: 1 + TURN_SECS + 0.3 });
    expect(Math.sin(r.player.yaw)).toBeLessThan(0);
    expect(Math.cos(r.player.yaw)).toBeGreaterThan(0.9);
  });

  test('a step or a look of the player\'s ends it', () => {
    for (const input of [{ forward: 1 }, { lookDX: 5 }]) {
      const r = rig(1, { x: 0, z: 40, yaw: 0 });
      r.step({ secs: 1.4 });
      const yaw = r.player.yaw;
      expect(yaw).not.toBe(0);
      r.step({ input });
      r.step({ secs: 3 });
      expect(r.player.yaw).toBe(yaw);
    }
  });

  test('an orbit of the camera ends it, though the player has not the view then', () => {
    const r = rig(1, { x: 0, z: 40, yaw: 0 });
    r.step({ secs: 2.5, free: false, input: { orbitHeld: true, lookDX: 5 } });
    r.step({ secs: 3 });
    expect(r.player.yaw).toBe(0);
  });

  test('waits while a page is up, and gives up once the walls have nearly stopped', () => {
    const soon = rig(1, { x: 0, z: 40, yaw: 0 }), late = rig(1, { x: 0, z: 40, yaw: 0 });
    soon.step({ secs: 1 + LATE_SECS - 2, free: false });
    expect(soon.player.yaw).toBe(0);
    soon.step({ secs: 2 });
    expect(Math.abs(soon.player.yaw)).toBeCloseTo(Math.PI, 5);
    late.step({ secs: 1 + LATE_SECS + 1, free: false });
    late.step({ secs: 3 });
    expect(late.player.yaw).toBe(0);
  });

  test('no other day, out in the maze, in a house, or with the clock jumping there', () => {
    const still = (r: ReturnType<typeof rig>, yaw: number): void => {
      r.step({ secs: 4 });
      expect(r.player.yaw).toBe(yaw);
    };
    still(rig(2, { x: 0, z: 40, yaw: 0 }), 0);
    still(rig(1, { x: 0, z: 90, yaw: 0 }), 0);
    const slept = rig(1, { x: 0, z: 40, yaw: 0 });
    slept.step({ secs: 1.2, jumped: true });
    still(slept, 0);
  });
});
