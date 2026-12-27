import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { worldToCell } from '../../src/core/grid';
import { isYard } from '../../src/core/sectors';
import { MAX_PITCH } from '../../src/game/player';
import {
  FOOT, ROUTE, TOP, aimAt, climbDown, fumble, kitWatch, lookAt, perchOf, reachUp, routeMarks, startClimb, stepClimb, type Climb, type ClimbEvent,
} from '../../src/story/climbRoute';
import { climbSite } from '../../src/story/deepSites';
import { gateLines, insideGate } from '../../src/story/sites';

// Kit's route up the north wall (ending 14, spec 10.3: "The climb itself is a short playable route that Kit shows you,
// at one fixed place on a wall."): the marks, the look that picks one, the reach, the grip and the ledges, the slip and
// the way down. Pure: the beat (beats/climb) steps it and the game only moves the eye.

const site = climbSite();
const EYE = CONFIG.PLAYER.eye;

/** Steps `c` in tenths of a second until its move is over; the events on the way. */
function arrive(c: Climb): ClimbEvent[] {
  const events: ClimbEvent[] = [];
  for (let i = 0; i < 100 && c.left > 0; i++) {
    const e = stepClimb(c, 0.1);
    if (e) events.push(e);
  }
  expect(c.left).toBe(0);
  return events;
}
/** On a ledge until the grip is full again. */
function rest(c: Climb): void {
  for (let i = 0; i < 100 && c.grip < 1; i++) stepClimb(c, 0.1);
  expect(c.grip).toBe(1);
}
/** A climb standing at mark `at`, with a full grip. */
function standingAt(at: number): Climb {
  const c = startClimb(site);
  arrive(c);
  while (c.at < at) {
    expect(reachUp(c)).toBe(true);
    arrive(c);
    if (ROUTE.ledges.includes(c.at)) rest(c);
  }
  c.grip = 1;
  return c;
}

describe("the route: eleven chalked marks and the wall's rim, at Kit's one place", () => {
  const marks = routeMarks();

  test("eleven marks and the rim, evenly up the 30 m wall from one in reach of the ground, zigzagging on the north wall's inner face beside the gate", () => {
    expect([marks.length, TOP, FOOT]).toEqual([12, 11, -1]);
    expect(CONFIG.WALL_H).toBe(30);
    expect(marks[0].y).toBeCloseTo(ROUTE.first);
    expect(ROUTE.first).toBeLessThan(EYE + 0.8); // touched from the ground
    expect(marks[TOP].y).toBeCloseTo(CONFIG.WALL_H); // the last reach is the rim
    const rise = marks[1].y - marks[0].y;
    for (let i = 1; i < marks.length; i++) expect(marks[i].y - marks[i - 1].y, `mark ${i}`).toBeCloseTo(rise);
    expect(rise).toBeGreaterThan(2);
    expect(rise).toBeLessThan(3);
    const face = insideGate(gateLines()[0], 0).z + CONFIG.WALL_T / 2;
    marks.forEach((m, i) => {
      expect(m.z, `mark ${i}`).toBeCloseTo(face);
      expect(m.x - site.x, `mark ${i}`).toBeCloseTo(i % 2 === 0 ? -ROUTE.zig : ROUTE.zig); // left, right, left
      expect(Math.abs(m.x - site.x)).toBeLessThan(CONFIG.CELL / 2 - CONFIG.WALL_T); // on the one wall segment, clear of the gate
    });
  });

  test('two ledges to rest on, a third and two thirds of the way up', () => {
    expect(marks.flatMap((m, i) => (m.ledge ? [i] : []))).toEqual([3, 7]);
    expect(ROUTE.ledges).toEqual([3, 7]);
    expect(marks[3].y / CONFIG.WALL_H).toBeCloseTo(1 / 3, 1);
    expect(marks[7].y / CONFIG.WALL_H).toBeCloseTo(2 / 3, 1);
  });

  test("a perch: straight up from Kit's spot, the eye a hand under the mark's height and the mark an arm's length to one side; the foot is her spot on the ground; the eye never tops the wall", () => {
    expect(perchOf(FOOT)).toEqual({ x: site.x, z: site.z, y: 0 });
    marks.forEach((m, i) => {
      const p = perchOf(i);
      expect([p.x, p.z], `mark ${i}`).toEqual([site.x, site.z]);
      expect(Math.hypot(m.x - p.x, m.y - (p.y + EYE), m.z - p.z), `mark ${i}`).toBeLessThan(1.2); // in arm's reach
      expect(p.y + EYE, `mark ${i}`).toBeCloseTo(m.y - ROUTE.eyeUnder);
      expect(isYard(worldToCell(p.x, p.z))).toBe(true);
    });
    expect(perchOf(0).y).toBeGreaterThan(0); // off the ground from the first mark
    expect(perchOf(TOP).y + EYE).toBeLessThan(CONFIG.WALL_H); // the live maze is never looked down on (spec 10.3)
  });

  test('Kit watches from the foot: a step east of the route and behind it, in the yard, facing the wall', () => {
    const k = kitWatch();
    expect(k.x - site.x).toBeCloseTo(1.6);
    expect(k.z - site.z).toBeCloseTo(1);
    expect(k.yaw).toBe(0);
    expect(isYard(worldToCell(k.x, k.z))).toBe(true);
  });
});

describe('NG-5: the route makes nothing as it is stepped', () => {
  test("each perch and Kit's watch is one object, kept and never written to; a move writes where it began in place", () => {
    for (let at = FOOT; at <= TOP; at++) {
      expect(perchOf(at), `perch ${at}`).toBe(perchOf(at));
      expect(Object.isFrozen(perchOf(at)), `perch ${at}`).toBe(true);
    }
    expect(new Set(Array.from({ length: TOP + 2 }, (_, i) => perchOf(i - 1))).size).toBe(TOP + 2); // thirteen, each its own
    expect(kitWatch()).toBe(kitWatch());
    expect(Object.isFrozen(kitWatch())).toBe(true);
    const c = startClimb(site), from = c.from, perch = c.perch;
    expect(from).not.toBe(perch);
    arrive(c);
    for (let at = 0; at < 3; at++) {
      const hung = { ...c.perch };
      expect(reachUp(c)).toBe(true);
      expect([c.from === from, c.perch === perch]).toEqual([true, true]);
      expect(c.from).toEqual(hung); // where the reach began, written into the climb's own
      arrive(c);
      expect(c.perch).toEqual(perchOf(at + 1));
      expect(c.perch).not.toBe(perchOf(at + 1)); // the climb's own perch is written to, never the route's
    }
    expect(climbDown(c)).toBe(true);
    expect([c.from === from, c.perch === perch]).toEqual([true, true]);
  });
});

describe('the look picks a mark', () => {
  test('looked at within the aim: the next mark up is a reach, the one below (or the ground, from the first) the way down, a mark two away a stray; anything else is nothing', () => {
    for (let at = 0; at < TOP; at++) {
      const up = lookAt(at, at + 1), down = lookAt(at, at - 1);
      expect(aimAt(at, up.yaw, up.pitch), `up from ${at}`).toBe('reach');
      expect(aimAt(at, down.yaw, down.pitch), `down from ${at}`).toBe('down');
      expect(aimAt(at, up.yaw + ROUTE.aim * 0.6, up.pitch), `near the next from ${at}`).toBe('reach');
      if (at + 2 <= TOP) {
        const over = lookAt(at, at + 2);
        expect(aimAt(at, over.yaw, Math.min(over.pitch, MAX_PITCH)), `two up from ${at}`).toBe('stray');
      }
      if (at - 2 >= 0) {
        const under = lookAt(at, at - 2);
        expect(aimAt(at, under.yaw, Math.max(under.pitch, -MAX_PITCH)), `two down from ${at}`).toBe('stray');
      }
      expect(aimAt(at, 0, 0), `at the wall from ${at}`).toBeNull(); // the mark held, straight ahead: nothing to reach for
      expect(aimAt(at, Math.PI, 0), `at the yard from ${at}`).toBeNull();
    }
    expect(aimAt(1, lookAt(1, FOOT).yaw, lookAt(1, FOOT).pitch)).not.toBe('stray'); // the ground is no mark
    expect(aimAt(TOP, 0, 1)).toBeNull(); // over the rim there is nothing more
  });

  /** The angle between two looks, radians. */
  const between = (a: { yaw: number; pitch: number }, b: { yaw: number; pitch: number }): number => {
    const dir = (l: { yaw: number; pitch: number }) => [Math.sin(l.yaw) * Math.cos(l.pitch), Math.sin(l.pitch), -Math.cos(l.yaw) * Math.cos(l.pitch)];
    const p = dir(a), q = dir(b);
    return Math.acos(Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]));
  };

  test('NG-1: a reach does not turn the look, and the look left where the last reach put it is never a reach: it rests 10 degrees from the mark two up and 27 from the next, by mouse and by thumb', () => {
    for (let k = 1; k < TOP; k++) {
      const rested = lookAt(k - 1, k); // aimed at mark k from below, and now hanging at k
      expect(between(rested, lookAt(k, k + 1)), `at ${k}`).toBeGreaterThan(ROUTE.wide + 0.05);
      for (const coarse of [false, true]) expect(aimAt(k, rested.yaw, rested.pitch, coarse), `at ${k}, coarse ${coarse}`).not.toBe('reach');
      if (k + 2 <= TOP) {
        expect(between(rested, lookAt(k, k + 2)), `at ${k}`).toBeLessThan(ROUTE.aim); // it is on the wrong mark: what is done about it is the beat's
        expect(aimAt(k, rested.yaw, rested.pitch), `at ${k}`).toBe('stray');
      }
    }
  });

  test('NG-1: the next mark wins: a look within its aim is a reach however near a wrong mark it is; a thumb (a coarse look) gets a wider aim for the next mark alone', () => {
    expect([ROUTE.aim, ROUTE.wide]).toEqual([0.3, 0.4]);
    for (let at = 0; at + 2 <= TOP; at++) {
      const up = lookAt(at, at + 1), over = lookAt(at, at + 2);
      // Between the two, nearer the wrong one, still inside the next mark's aim: a reach.
      const f = (ROUTE.aim - 0.02) / between(up, over);
      const mid = { yaw: up.yaw + (over.yaw - up.yaw) * f, pitch: up.pitch + (over.pitch - up.pitch) * f };
      if (between(mid, up) < ROUTE.aim) expect(aimAt(at, mid.yaw, mid.pitch), `between, from ${at}`).toBe('reach');
      // Just outside the mouse's aim and inside the thumb's.
      const off = { yaw: up.yaw, pitch: up.pitch - (ROUTE.aim + ROUTE.wide) / 2 };
      expect(between(off, up)).toBeCloseTo((ROUTE.aim + ROUTE.wide) / 2, 6);
      expect([aimAt(at, off.yaw, off.pitch), aimAt(at, off.yaw, off.pitch, true)], `below the next, from ${at}`).toEqual([null, 'reach']);
      // The way down and a wrong mark keep the mouse's aim under a thumb.
      const down = lookAt(at, at - 1), under = { yaw: down.yaw, pitch: down.pitch + (ROUTE.aim + ROUTE.wide) / 2 };
      expect([aimAt(at, under.yaw, under.pitch), aimAt(at, under.yaw, under.pitch, true)], `above the way down, from ${at}`).toEqual([null, null]);
    }
  });

  test('every look the route needs is one the player can give: inside the pitch limit, and the next mark well apart from the one after it', () => {
    for (let at = 0; at < TOP; at++) {
      const up = lookAt(at, at + 1), down = lookAt(at, at - 1);
      expect(Math.abs(up.pitch), `up from ${at}`).toBeLessThan(MAX_PITCH - ROUTE.aim / 2);
      expect(Math.abs(down.pitch), `down from ${at}`).toBeLessThan(MAX_PITCH - ROUTE.aim / 2);
      if (at + 2 > TOP) continue;
      const over = lookAt(at, at + 2);
      const dir = (l: { yaw: number; pitch: number }) => [Math.sin(l.yaw) * Math.cos(l.pitch), Math.sin(l.pitch), -Math.cos(l.yaw) * Math.cos(l.pitch)];
      const a = dir(up), b = dir(over);
      const apart = Math.acos(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);
      expect(apart, `from ${at}`).toBeGreaterThan(0.38); // 22 degrees: a look on the next mark is 11 degrees clear of the wrong one
      // A reach turns the look from one side of the line to the other: a drag of the thumb, not a turn of the head.
      if (at > 0) expect(Math.abs(up.yaw - lookAt(at - 1, at).yaw), `the turn at ${at}`).toBeLessThan(1.4);
    }
    expect(ROUTE.aim).toBeGreaterThanOrEqual(0.25); // 14 degrees and more: a thumb's drag finds it
  });
});

describe('the climb', () => {
  test("a ledge's shelf is the ledge: a look at it from the mark below is the reach up, not a slip", () => {
    // Blind play, 2026-12-27: the shelf fills the view from under it, and four presses on it were all "Not that one".
    for (const ledge of ROUTE.ledges) {
      const from = perchOf(ledge - 1), shelf = perchOf(ledge);
      const look = Math.atan2(shelf.y - (from.y + CONFIG.PLAYER.eye), from.z - routeMarks()[ledge].z);
      expect(aimAt(ledge - 1, 0, look), `under ledge ${ledge}`).toBe('reach');
    }
  });

  test('a clean climb: twelve reaches, each a lift of under a second to the next perch, a ledge named as it is gained, and the rim the top', () => {
    const c = startClimb({ x: site.x + 0.5, z: site.z + 0.8 });
    expect([c.at, c.grip, c.left]).toEqual([0, 1, ROUTE.reach]); // the first reach is the start itself
    expect(c.perch).toEqual({ x: site.x + 0.5, z: site.z + 0.8, y: 0 }); // from where you stood: no jump
    const events: ClimbEvent[] = [];
    let reaches = 1, last = 0;
    events.push(...arrive(c));
    expect(c.perch).toEqual(perchOf(0));
    while (c.at < TOP) {
      expect(reachUp(c)).toBe(true);
      expect(reachUp(c)).toBe(false); // no second reach while one is under way
      expect(climbDown(c)).toBe(false);
      reaches++;
      for (let i = 0; i < 100 && c.left > 0; i++) {
        const e = stepClimb(c, 0.1);
        if (e) events.push(e);
        expect(c.perch.y).toBeGreaterThanOrEqual(last); // the eye only rises on the way up
        last = c.perch.y;
      }
      expect(c.perch).toEqual(perchOf(c.at));
      if (ROUTE.ledges.includes(c.at)) rest(c);
    }
    expect(reaches).toBe(12);
    expect(events).toEqual(['ledge', 'ledge', 'top']);
    expect(reachUp(c)).toBe(false); // over the rim: nothing more
    expect(stepClimb(c, 5)).toBeNull(); // and the top is said once, with no grip to lose there
    expect(ROUTE.reach).toBeLessThan(1);
  });

  test('the grip: it drains while you hang or reach, and a ledge fills it; four unhurried reaches fit between two rests', () => {
    const c = startClimb(site);
    arrive(c);
    const hung = c.grip;
    expect(hung).toBeCloseTo(1 - ROUTE.reach / ROUTE.grip);
    stepClimb(c, 3);
    expect(c.grip).toBeCloseTo(hung - 3 / ROUTE.grip);
    // To the first ledge at three seconds a mark: there is grip to spare, and not a second ledge's worth of it.
    const d = standingAt(0);
    for (let at = 0; at < ROUTE.ledges[0]; at++) {
      stepClimb(d, 3 - ROUTE.reach);
      reachUp(d);
      arrive(d);
    }
    expect(d.at).toBe(ROUTE.ledges[0]);
    expect(d.grip).toBeGreaterThan(0.15);
    expect(d.grip).toBeLessThan(0.7);
    const low = d.grip;
    stepClimb(d, 0.2);
    expect(d.grip).toBeCloseTo(low + 0.2 / ROUTE.rest); // resting
    stepClimb(d, ROUTE.rest);
    expect(d.grip).toBe(1);
    expect([ROUTE.grip, ROUTE.rest]).toEqual([20, 1]);
    // Kit says to shake your arms out as you gain the ledge: whoever goes on in half a second, with a sixth of their grip,
    // and rests at the next mark instead, still hangs there after six (blind play, round 5: they fell, doing as told).
    const e = standingAt(ROUTE.ledges[0]);
    e.grip = 0.17;
    stepClimb(e, 0.6);
    reachUp(e);
    arrive(e);
    expect(stepClimb(e, 6)).toBeNull();
    expect(ROUTE.grip / 4).toBeGreaterThanOrEqual(5); // five seconds a reach between two rests: time for a thumb on a phone
  });

  test('an empty grip is a fall, wherever you hang: on a mark, or in a reach', () => {
    const c = standingAt(5);
    let fell: ClimbEvent = null, seconds = 0;
    for (; seconds < 60 && fell === null; seconds += 0.5) fell = stepClimb(c, 0.5);
    expect([fell, c.grip]).toEqual(['fell', 0]);
    expect(seconds).toBeCloseTo(ROUTE.grip, 0);
    const d = standingAt(5);
    d.grip = 0.02;
    reachUp(d);
    expect(stepClimb(d, 0.5)).toBe('fell');
    // Gained in the very step the grip would have gone, a ledge holds you.
    const e = standingAt(ROUTE.ledges[1] - 1);
    e.grip = 0.01;
    reachUp(e);
    expect(stepClimb(e, ROUTE.reach)).toBe('ledge');
    expect(e.grip).toBeGreaterThan(0);
  });

  test('NG-1: a fumble (a reach for a wrong mark) never moves you: it costs two seconds of grip where you hang, and the grip is the one way to fall', () => {
    const c = standingAt(6);
    const before = c.grip, perch = { ...c.perch };
    expect(fumble(c)).toBe(true);
    expect([c.at, c.left, c.move, c.perch]).toEqual([6, 0, null, perch]);
    expect(c.grip).toBeCloseTo(before - ROUTE.fumble / ROUTE.grip);
    expect(ROUTE.fumble).toBe(2);
    expect(stepClimb(c, 0.1)).toBeNull(); // and you hang on
    // Fumbled until the arms give: the fall is the grip's, at the next step.
    let n = 0;
    while (c.grip > 0 && n < 20) {
      fumble(c);
      n++;
    }
    expect([n, c.grip]).toEqual([9, 0]);
    expect(stepClimb(c, 0.1)).toBe('fell');
    // Not in a reach, not on the ground, not over the rim.
    const moving = standingAt(2);
    reachUp(moving);
    expect([fumble(moving), moving.grip]).toEqual([false, 1]);
    const down = standingAt(0);
    climbDown(down);
    arrive(down);
    expect(fumble(down)).toBe(false);
    expect(fumble(standingAt(TOP))).toBe(false);
  });

  test('the way down: a mark at a time, the ground from the first; a ledge passed on the way down is a rest all the same', () => {
    const c = standingAt(4);
    expect(climbDown(c)).toBe(true);
    expect([c.at, c.left]).toEqual([3, ROUTE.reach]);
    expect(arrive(c)).toEqual([]); // come down to: not gained
    c.grip = 0.5;
    stepClimb(c, 1);
    expect(c.grip).toBeGreaterThan(0.5);
    for (let at = 3; at > 0; at--) {
      climbDown(c);
      arrive(c);
    }
    expect(c.at).toBe(0);
    expect(climbDown(c)).toBe(true);
    expect(arrive(c)).toEqual(['foot']);
    expect(c.perch).toEqual(perchOf(FOOT));
    expect(climbDown(c)).toBe(false); // on the ground: no further
    expect(stepClimb(c, 30)).toBeNull(); // and nothing to fall from
  });
});
