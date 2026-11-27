import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { N, cellCenter, cellXY } from '../../src/core/grid';
import * as escort from '../../src/story/escort';
import { Trail, followAt, newGuide, routePoints, stepGuide } from '../../src/story/escort';

const { ESCORT, PLAYER } = CONFIG;
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** A trail that runs east `east` m, then north `north` m, pushed in steps of 0.1 m. */
function cornerTrail(east: number, north: number): Trail {
  const t = new Trail();
  for (let k = 0; k <= Math.round(east * 10); k++) t.push(k / 10, 0);
  for (let k = 1; k <= Math.round(north * 10); k++) t.push(east, -k / 10);
  return t;
}

describe('Trail', () => {
  test("a follower 1.2 m back walks the player's path round a corner, not across it", () => {
    const t = cornerTrail(10, 0.5);
    const p = followAt(t, 0, ESCORT.spacing);
    expect(p).not.toBeNull();
    // 0.5 m of the way back is the northern leg, the other 0.7 m is along the eastern run.
    expect(p!.x).toBeCloseTo(10 - (ESCORT.spacing - 0.5), 1);
    expect(p!.z).toBeCloseTo(0, 1);
    // The straight line to the player is shorter than the path: the follower is not on it.
    expect(dist(p!, { x: 10, z: -0.5 })).toBeLessThan(ESCORT.spacing - 0.1);
  });

  test('column member i stands (i + 1) spacings back', () => {
    const t = new Trail();
    for (let k = 0; k <= 200; k++) t.push(k / 10, 3);
    for (let i = 0; i < 4; i++) {
      const p = followAt(t, i, ESCORT.columnSpacing)!;
      expect(p.x).toBeCloseTo(20 - (i + 1) * ESCORT.columnSpacing, 1);
      expect(p.z).toBeCloseTo(3, 5);
    }
  });

  test('a follower is null until the trail is long enough, and after clear', () => {
    const t = new Trail();
    expect(t.pointBehind(1)).toBeNull();
    t.push(0, 0);
    t.push(0.5, 0);
    expect(t.pointBehind(5)).toBeNull();
    expect(t.pointBehind(0.3)).not.toBeNull();
    t.clear();
    expect(t.length).toBe(0);
    expect(t.pointBehind(0.1)).toBeNull();
  });

  test('the trail keeps a point every trailStep, however big the jump', () => {
    const t = new Trail();
    t.push(0, 0);
    t.push(ESCORT.trailStep * 0.5, 0);
    expect(t.length).toBe(1);
    t.push(10, 0);
    expect(t.length).toBe(1 + Math.floor(10 / ESCORT.trailStep));
    expect(t.pointBehind(4)!.x).toBeCloseTo(6, 5);
  });

  test('the trail keeps at most ESCORT.trail points', () => {
    const t = new Trail();
    for (let i = 0; i < ESCORT.trail * 3; i++) t.push(i * ESCORT.trailStep, 0);
    expect(t.length).toBe(ESCORT.trail);
    // The newest points are the ones kept.
    const last = (ESCORT.trail * 3 - 1) * ESCORT.trailStep;
    expect(t.pointBehind(1)!.x).toBeCloseTo(last - 1, 5);
    expect(t.pointBehind((ESCORT.trail - 1) * ESCORT.trailStep + 1)).toBeNull();
  });

  test('a small custom max is honoured', () => {
    const t = new Trail(5);
    for (let i = 0; i < 50; i++) t.push(i, 0);
    expect(t.length).toBe(5);
  });
});

describe('Guide', () => {
  const route = [{ x: 0, z: 0 }, { x: 20, z: 0 }, { x: 20, z: 20 }];

  test('a guide waits while the player is 8 m or more behind and walks on when they close', () => {
    const g = newGuide(route, { x: 0, z: 0 });
    const far = { x: -ESCORT.guideWait, z: 0 };
    stepGuide(g, far, 1);
    expect(g.waiting).toBe(true);
    expect([g.x, g.z]).toEqual([0, 0]);
    stepGuide(g, { x: -(ESCORT.guideWait - 0.5), z: 0 }, 1);
    expect(g.waiting).toBe(false);
    expect(g.x).toBeCloseTo(PLAYER.walk, 5);
    expect(g.z).toBeCloseTo(0, 5);
  });

  test('a guide walks the whole route at the given speed and is then done', () => {
    const g = newGuide(route, route[0]);
    const near = { x: 0, z: 0 };
    let t = 0;
    while (!g.done && t < 100) {
      near.x = g.x;
      near.z = g.z;
      stepGuide(g, near, 0.1, 2);
      t += 0.1;
    }
    expect(g.done).toBe(true);
    expect(t).toBeCloseTo(40 / 2, 0);
    expect([g.x, g.z]).toEqual([20, 20]);
    const before = { x: g.x, z: g.z };
    stepGuide(g, near, 1);
    expect({ x: g.x, z: g.z }).toEqual(before);
  });

  test('a big step turns the corner and does not overshoot', () => {
    const g = newGuide(route, route[0]);
    stepGuide(g, { x: 0, z: 0 }, 6, 4);
    expect(g.x).toBeCloseTo(20, 5);
    expect(g.z).toBeCloseTo(4, 5);
  });

  test('an empty route is done at once', () => {
    expect(newGuide([], { x: 1, z: 2 }).done).toBe(true);
  });
});

describe('routes', () => {
  test('the escort walks no cells of its own: the first run takes its way from sites (firstRunRoute)', () => {
    // routeCells had no caller, and an out-of-range start would have looped for ever.
    expect(Object.keys(escort)).not.toContain('routeCells');
  });

  test('routePoints are the cell centres, in order', () => {
    const cells = [0, 1, 1 + N];
    const pts = routePoints(cells);
    expect(pts).toHaveLength(3);
    pts.forEach((p, i) => expect(p).toEqual(cellCenter(cells[i])));
    expect(cellXY(cells[2])[1]).toBe(1);
  });
});
