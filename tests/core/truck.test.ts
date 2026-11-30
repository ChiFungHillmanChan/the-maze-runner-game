import { describe, expect, test } from 'vitest';
import { DIRS, cellCenter, edgeCells } from '../../src/core/grid';
import {
  FIT_POINT, GATE_MOUTHS, LESSON_POSTS, TRUCK_HOME, TRUCK_JOIN, TRUCK_RULES, YARD_EDGE, doorSpot, gateOuter, jamPose, nearestGate,
  outOfYard, seatOf, shutOutSpot, truckCorners, truckPoint, wrapAngle,
} from '../../src/core/truck';
import { createWorld } from '../../src/core/world';

const E = 9;
const near = (a: { x: number; z: number }, b: { x: number; z: number }): void => {
  expect(a.x).toBeCloseTo(b.x, E);
  expect(a.z).toBeCloseTo(b.z, E);
};
const pose = (a: { x: number; z: number; yaw: number }, b: { x: number; z: number; yaw: number }): void => {
  near(a, b);
  expect(a.yaw).toBeCloseTo(b.yaw, E);
};

describe('her shape', () => {
  test('points along and across her', () => {
    near(truckPoint(TRUCK_HOME, 3), { x: -32, z: 41 });
    near(truckPoint({ x: 0, z: 0, yaw: Math.PI / 2 }, 3, 1), { x: 3, z: 1 });
  });

  test('her corners: front-left, front-right, rear-right, rear-left', () => {
    const want = [{ x: -33.4, z: 41 }, { x: -30.6, z: 41 }, { x: -30.6, z: 47 }, { x: -33.4, z: 47 }];
    truckCorners(TRUCK_HOME).forEach((c, i) => near(c, want[i]!));
  });

  test('the seats, the doors, the bonnet and the posts', () => {
    near(seatOf(TRUCK_HOME, 'driver'), { x: -32.5, z: 42.6 });
    near(seatOf(TRUCK_HOME, 'passenger'), { x: -31.5, z: 42.6 });
    near(doorSpot(TRUCK_HOME, 'driver'), { x: -34, z: 42.6 });
    near(doorSpot(TRUCK_HOME, 'passenger'), { x: -30, z: 42.6 });
    near(FIT_POINT, { x: -32, z: 40.4 });
    expect(LESSON_POSTS).toEqual([{ x: 0, z: 30 }, { x: 30, z: 0 }, { x: 0, z: -30 }]);
  });
});

describe("the base's edge and its gates", () => {
  test('the edge', () => {
    expect(YARD_EDGE).toBe(70);
    expect(outOfYard(69.9, 0)).toBe(false);
    expect(outOfYard(70.1, 0)).toBe(true);
    expect(outOfYard(0, -70.1)).toBe(true);
  });

  test('the four mouths, each on its gate edge', () => {
    const want = {
      N: { x: 0, z: -70, ox: 0, oz: -1, yaw: 0 },
      E: { x: 70, z: 0, ox: 1, oz: 0, yaw: Math.PI / 2 },
      S: { x: 0, z: 70, ox: 0, oz: 1, yaw: Math.PI },
      W: { x: -70, z: 0, ox: -1, oz: 0, yaw: -Math.PI / 2 },
    };
    const world = createWorld(1);
    for (const d of DIRS) {
      const g = GATE_MOUTHS[d], w = want[d];
      pose(g, w);
      expect([g.ox, g.oz], d).toEqual([w.ox, w.oz]);
      const [a, b] = edgeCells(world.base.gateEdges[d]).map(cellCenter);
      near(g, { x: (a!.x + b!.x) / 2, z: (a!.z + b!.z) / 2 });
    }
  });

  test('the nearest gate', () => {
    expect(nearestGate(-32, 44)).toBe('S');
    expect(nearestGate(5, -60)).toBe('N');
  });

  test("the jam's places", () => {
    pose(jamPose('N'), { x: 0, z: -69.2, yaw: 0 });
    pose(jamPose('E'), { x: 69.2, z: 0, yaw: Math.PI / 2 });
    pose(shutOutSpot('N'), { x: 0, z: -73, yaw: Math.PI });
    pose(shutOutSpot('W'), { x: -73, z: 0, yaw: Math.PI / 2 });
    near(gateOuter('S'), { x: 0, z: 72 });
    for (const d of DIRS) near(truckPoint(jamPose(d), TRUCK_JOIN), GATE_MOUTHS[d]);
  });
});

test('wrapAngle lands in (-π, π]', () => {
  expect(wrapAngle((3 * Math.PI) / 2)).toBeCloseTo(-Math.PI / 2, E);
  expect(wrapAngle(-Math.PI)).toBeCloseTo(Math.PI, E);
  expect(wrapAngle(0.5)).toBeCloseTo(0.5, E);
});

test("the gate trap's numbers", () => {
  expect(TRUCK_RULES).toEqual({
    shutOutAt: 20, lureEvery: 6, lureRadius: 60, lioReach: 25, lioLook: 8, ramSpeed: 2.5, ramLead: 1.6, ramR: 1.6, gateClear: 8,
    personGrow: 0.4, jumpEnds: 2, lioSpeed: 5, lioReverse: 2,
  });
});
