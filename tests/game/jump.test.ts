import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { GRAVITY, flyStep, startJump, stepFlight, type Flight } from '../../src/game/jump';
import { newPlayer, type PlayerState } from '../../src/game/player';

// The jump's flight (game/jump): a parabola of CONFIG.JUMP.air s, carried 2 cells from a walk and 3 from a sprint on
// the wall tops, a hop at the speed you had on the ground.

const J = CONFIG.JUMP;
const at = (over: Partial<PlayerState> = {}): PlayerState => Object.assign(newPlayer(0), { x: 0, z: 0, yaw: 0 }, over);
const FWD = { forward: 1, strafe: 0 };
const STILL = { forward: 0, strafe: 0 };

/** The whole flight in steps of `dt`, with no walls: where it ends, and how far up it went. */
function fly(p: PlayerState, f: Flight, dt = 1 / 60): { top: number; steps: number } {
  let top = 0, steps = 0;
  for (;;) {
    const s = flyStep(p, f, null, dt);
    top = Math.max(top, s.h);
    steps++;
    if (s.landed) return { top, steps };
    if (steps > 10_000) throw new Error('never landed');
  }
}

describe('the jump (Space)', () => {
  test('CONFIG.JUMP holds the owner\'s numbers: 2 cells from a walk, 3 from a sprint, 1 s in the air', () => {
    expect(J).toEqual({ air: 1.0, walkCells: 2, sprintCells: 3, groundHop: true, landReach: 1, landBelow: 2.5, landAbove: 0.3 });
  });

  test('a walk jump on a top travels 8 m', () => {
    const p = at({ yaw: Math.PI / 2 }); // facing east (+x)
    const f = startJump(p, FWD, false, true);
    expect(f.long).toBe(true);
    fly(p, f);
    expect(p.x).toBeCloseTo(2 * CONFIG.CELL, 5);
    expect(p.z).toBeCloseTo(0, 5);
  });

  test('a sprint jump 12 m', () => {
    const p = at({ yaw: Math.PI }); // facing south (+z)
    fly(p, startJump(p, FWD, true, true), 1 / 30);
    expect(p.z).toBeCloseTo(3 * CONFIG.CELL, 5);
    expect(p.x).toBeCloseTo(0, 5);
  });

  test('a long jump goes the way you walk, at full length however lightly the stick leans', () => {
    const p = at({ yaw: 0 });
    fly(p, startJump(p, { forward: 0, strafe: 0.3 }, false, true)); // strafing right: east
    expect(p.x).toBeCloseTo(8, 5);
  });

  test('a standing jump goes nowhere', () => {
    for (const onTop of [true, false]) {
      const p = at();
      const f = startJump(p, STILL, true, onTop);
      expect([f.vx, f.vz]).toEqual([0, 0]);
      const { top } = fly(p, f);
      expect([p.x, p.z]).toEqual([0, 0]);
      expect(top).toBeGreaterThan(1);
    }
  });

  test('a ground jump keeps walk speed: a hop, no lunge', () => {
    const P = CONFIG.PLAYER;
    const walk = startJump(at({ yaw: Math.PI / 2 }), FWD, false, false);
    expect(walk.long).toBe(false);
    expect(walk.vx).toBeCloseTo(P.walk);
    expect(walk.vz).toBeCloseTo(0);
    expect(startJump(at({ yaw: Math.PI / 2 }), FWD, true, false).vx).toBeCloseTo(P.sprint);
    expect(startJump(at({ yaw: Math.PI / 2, crouched: true }), FWD, false, false).vx).toBeCloseTo(CONFIG.CROUCH.walk);
    expect(startJump(at({ yaw: Math.PI / 2, paceScale: 0.5 }), FWD, false, false).vx).toBeCloseTo(P.walk / 2);
    expect(startJump(at({ yaw: Math.PI / 2 }), { forward: 0.5, strafe: 0 }, false, false).vx).toBeCloseTo(P.walk / 2); // half a stick, half the speed
    const p = at({ yaw: Math.PI / 2 });
    fly(p, walk);
    expect(p.x).toBeCloseTo(P.walk * J.air, 5);
  });

  test('height is 0 at take-off and landing, peak ~1.23 m', () => {
    const f = startJump(at(), STILL, false, true);
    expect(f.peak).toBeCloseTo((GRAVITY * J.air ** 2) / 8, 6);
    expect(f.peak).toBeCloseTo(1.225, 3);
    expect(f.h).toBe(0);
    expect(stepFlight(f, J.air / 2)).toEqual({ h: expect.closeTo(f.peak, 6), landed: false });
    expect(stepFlight(f, J.air / 4)).toEqual({ h: expect.closeTo(f.peak * 0.75, 6), landed: false });
    expect(stepFlight(f, J.air)).toEqual({ h: 0, landed: true }); // never past the landing
    expect(f.t).toBe(J.air);
  });

  test('on the ground the walls stop the flight: a hop into a wall stands at it', () => {
    const p = at({ yaw: Math.PI / 2 });
    const f = startJump(p, FWD, true, false);
    const wall = [{ minX: 2, maxX: 3, minZ: -5, maxZ: 5, line: 'z' as const, moving: false }];
    for (let i = 0; i < 60; i++) flyStep(p, f, () => wall, 1 / 60);
    expect(p.x).toBeLessThanOrEqual(2 - CONFIG.PLAYER.radius + 1e-6);
  });
});
