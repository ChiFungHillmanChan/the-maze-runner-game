import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import {
  FOOT, HANG_OFF, RAISE, RAISED_MARKS, ROUTE, SHAFT, aimAt, climbDown, columnRoute, kitRoute, lookAt, perchOf, reachUp, shaftRoute, startAtRim,
  startClimb, stepClimb, topOf, type Climb, type Route,
} from '../../src/story/climbRoute';

/** Climbs `r` cleanly from its foot to its rim: each reach run out, resting on each ledge. The events, in order. */
function climbAll(r: Route): { c: Climb; events: string[] } {
  const c = startClimb(r.foot, r), events: string[] = [];
  const run = (): void => {
    for (let i = 0; i < 20; i++) {
      const e = stepClimb(c, 0.05);
      if (e) events.push(e);
    }
  };
  run();
  while (c.at < topOf(r)) {
    if (r.ledges.includes(c.at)) for (let i = 0; i < 80; i++) stepClimb(c, 0.05);
    const { yaw, pitch } = lookAt(c.at, c.at + 1, r);
    expect(aimAt(c.at, yaw, pitch, false, r)).toBe('reach');
    expect(reachUp(c)).toBe(true);
    run();
  }
  return { c, events };
}

describe('Kit\'s route by the ladder (spec §9.3)', () => {
  test('first eleven marks to the 30 m rim; once the walls are raised, thirteen to 32 m, with two ledges', () => {
    expect(kitRoute()).toBe(kitRoute(false));
    expect(topOf(kitRoute())).toBe(ROUTE.marks);
    const r = kitRoute(true);
    expect(topOf(r)).toBe(RAISED_MARKS);
    expect(r.rim).toBe(CONFIG.WALL_H + RAISE);
    expect(r.marks.at(-1)!.y).toBeCloseTo(CONFIG.WALL_H + RAISE);
    expect(r.ledges).toEqual([4, 9]);
    expect(r.foot).toBe(kitRoute().foot);
  });

  test('the raised route climbs clean, ledge by ledge, to the top', () => {
    const { c, events } = climbAll(kitRoute(true));
    expect(events).toEqual(['ledge', 'ledge', 'top']);
    expect(c.grip).toBeGreaterThan(0);
    expect(c.perch.y).toBeCloseTo(kitRoute(true).marks.at(-1)!.y - ROUTE.eyeUnder - CONFIG.PLAYER.eye);
  });
});

describe('a column of holds wherever you face a climbable face (spec §9.2)', () => {
  // A face 1 m north of (10, 10): its outward normal points south (+z), back at you.
  const r = columnRoute('col', { x: 10, z: 10 }, 0, 1, -1, CONFIG.WALL_H);

  test('you hang HANG_OFF off the face, facing it; the holds go up the face to the rim, a ledge a third and two thirds up', () => {
    expect(r.foot.x).toBeCloseTo(10);
    expect(r.foot.z).toBeCloseTo(9 + HANG_OFF);
    expect(r.foot.yaw).toBeCloseTo(Math.atan2(-0, 1)); // north
    for (const m of r.marks) expect(m.z).toBeCloseTo(9);
    expect(r.marks[0].y).toBeCloseTo(ROUTE.first);
    expect(r.marks.at(-1)!.y).toBeCloseTo(CONFIG.WALL_H);
    expect(topOf(r)).toBe(11);
    expect(r.ledges).toEqual([4, 7]);
  });

  test('it climbs clean as Kit\'s does', () => {
    const { events } = climbAll(r);
    expect(events).toEqual(['ledge', 'ledge', 'top']);
  });

  test('a short stack has one hold and the rim, and no ledge', () => {
    const s = columnRoute('stack', { x: 0, z: 0 }, 1, 0, -0.5, 4);
    expect(topOf(s)).toBe(1);
    expect(s.ledges).toEqual([]);
    expect(s.marks[0].y).toBeCloseTo(2);
  });

  test('from the rim, the way down goes a hold at a time to the ground', () => {
    const c = startAtRim(r);
    expect(c.at).toBe(topOf(r));
    for (let at = topOf(r); at >= 0; at--) {
      const { yaw, pitch } = lookAt(c.at, c.at - 1, r);
      expect(aimAt(c.at, yaw, pitch, false, r)).toBe('down');
      expect(climbDown(c)).toBe(true);
      let e = null;
      for (let i = 0; i < 20 && !e; i++) e = stepClimb(c, 0.05);
      if (at === 0) expect(e).toBe('foot');
    }
    expect(c.at).toBe(FOOT);
    expect(c.perch.y).toBe(0);
  });
});

describe('the shaft (stage 07\'s, spec §9.2)', () => {
  test('32 rungs from its floor to the ground, ledges at the two lamps', () => {
    const r = shaftRoute({ x: 0, z: 0, yaw: 0 }, 0, 1, 40);
    expect(r.marks).toHaveLength(SHAFT.rungs);
    expect(r.ledges).toEqual([...SHAFT.lamps]);
    expect(perchOf(FOOT, r).y).toBe(-40);
    expect(r.marks.at(-1)!.y).toBe(0);
    const { events } = climbAll(r);
    expect(events).toEqual(['ledge', 'ledge', 'top']);
  });
});
