import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { Phase, TimePoint } from '../../src/core/clock';
import { YARD_CENTRE, worldToCell } from '../../src/core/grid';
import { isYard } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import { liveBoxSource } from '../../src/game/collision';
import { newPlayer, stepPlayer, type MoveInput, type PlayerState } from '../../src/game/player';
import { placeSpot } from '../../src/people/places';
import { COURSE } from '../../src/people/runnerPlaces';
import { AT_WALL, SlamWatch, TestRun, testOpen, type TestEvent } from '../../src/people/runnerTest';

// The runner test's rules, run with the real player: stepPlayer at 60 fps against the live walls of seed 1 at noon on
// the test's first day, starting a metre short of the line and facing east. Every run is unfed (sprintScale 1, ruling
// S9): a meal's longer bar passes on one burst (spec §6.7), which is its reward, not the test's.

const T = CONFIG.RUNNER_TEST, P = CONFIG.PLAYER;
const DT = 1 / 60;
const NOON: TimePoint = { day: T.day, phase: 'day', t: CONFIG.DAY / 2 };
const BOXES = liveBoxSource(createWorld(1), NOON, 1);
const EAST = Math.PI / 2;
/** Metres a full bar carries a sprint. */
const BURST = P.sprint * P.sprintSeconds;
/** The last burst starts when a bar's worth, less this share, carries the player into the wall. */
const BURST_MARGIN = 0.05;
/** A point past the east wall on the line: steering for it runs the course and pushes into the wall. */
const BEYOND = { x: COURSE.wallX + 1, z: COURSE.line };
/** The x from which TestRun counts the player as at the east wall. */
const AT_WALL_X = COURSE.wallX - AT_WALL;

/** This frame: head for (x, z), with Shift held or not. */
interface Order { x: number; z: number; sprint: boolean }
type Pilot = (p: PlayerState) => Order;

const stick = (v: number) => Math.max(-1, Math.min(1, v));
/** Facing east, forward runs +x and strafe +z: full stick toward the point when it is a metre or more off. */
const inputFor = (p: PlayerState, o: Order): MoveInput =>
  ({ forward: stick(o.x - p.x), strafe: stick(o.z - p.z), sprint: o.sprint, lookDX: 0, lookDY: 0, crouch: false });

const startPlayer = (x = COURSE.startX - 1, z = COURSE.line): PlayerState =>
  ({ ...newPlayer(YARD_CENTRE), x, z, yaw: EAST, sprintScale: 1 });

interface Logged { e: TestEvent; x: number; z: number; prevX: number; winded: boolean; sprinting: boolean }
interface Outcome { log: Logged[]; run: TestRun; p: PlayerState; slams: number }

interface Flight {
  /** Seconds to fly for at most. */
  seconds?: number;
  /** Keep the player going once the run is over. */
  pastOver?: boolean;
  /** Where the player sets off on the line. */
  fromX?: number;
  /** After every frame, a frame of dt 0 (a paused or zero-scaled one), fed to the player, the SlamWatch and the TestRun. */
  zeroFrames?: boolean;
}

/** Flies the pilot over the course, feeding a SlamWatch and a TestRun every frame; it stops once the run is over. */
function fly(
  pilot: Pilot, { seconds = T.armFor + T.limit, pastOver = false, fromX = COURSE.startX - 1, zeroFrames = false }: Flight = {},
): Outcome {
  const p = startPlayer(fromX), run = new TestRun(), watch = new SlamWatch(), log: Logged[] = [];
  let slams = 0;
  const frame = (input: MoveInput, dt: number) => {
    const prevX = p.x;
    stepPlayer(p, input, BOXES, dt);
    const slam = watch.step(p.x, p.z, p.noisy, dt);
    if (slam) slams++;
    const e = run.over ? null : run.step(p.x, p.z, slam, dt);
    if (e) log.push({ e, x: p.x, z: p.z, prevX, winded: p.winded, sprinting: p.noisy });
  };
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    const input = inputFor(p, pilot(p));
    frame(input, DT);
    if (zeroFrames) frame(input, 0);
    if (run.over && !pastOver) break;
  }
  return { log, run, p, slams };
}

const kinds = (o: Outcome) => o.log.map((l) => (l.e.kind === 'fail' ? `fail:${l.e.reason}` : l.e.kind));
const last = (o: Outcome) => o.log[o.log.length - 1];

/** Sprint till the bar is dry, walk to get your breath back, then sprint the last stretch: a bar's worth into the wall. */
function twoBursts(): Pilot {
  let leg: 'first' | 'breath' | 'last' = 'first';
  return (p) => {
    if (leg === 'first' && p.stamina <= 0) leg = 'breath';
    if (leg === 'breath' && COURSE.wallX - p.x <= BURST * p.stamina * (1 - BURST_MARGIN)) leg = 'last';
    return { ...BEYOND, sprint: leg !== 'breath' };
  };
}

/** The same, but the second burst goes as soon as the bar is full, well short of a bar's worth from the wall. */
function earlySecondBurst(): Pilot {
  let leg: 'first' | 'breath' | 'last' = 'first';
  return (p) => {
    if (leg === 'first' && p.stamina <= 0) leg = 'breath';
    if (leg === 'breath' && p.stamina >= 1) leg = 'last';
    return { ...BEYOND, sprint: leg !== 'breath' };
  };
}

/** Walk, keeping the one full bar for the last stretch. */
function oneBurstAtTheEnd(): Pilot {
  let going = false;
  return (p) => {
    going ||= COURSE.wallX - p.x <= BURST * p.stamina * (1 - BURST_MARGIN);
    return { ...BEYOND, sprint: going };
  };
}

const holdShift: Pilot = () => ({ ...BEYOND, sprint: true });
const walk: Pilot = () => ({ ...BEYOND, sprint: false });

describe('testOpen', () => {
  test('the test is offered from RUNNER_TEST.day, by day only', () => {
    const phases: Phase[] = ['day', 'dusk', 'night', 'dawn'];
    for (let day = 1; day <= T.day + 3; day++) {
      for (const phase of phases) expect(testOpen(day, phase), `${day} ${phase}`).toBe(day >= T.day && phase === 'day');
    }
  });
});

describe('the runner test, run with the real player', () => {
  test('a two-burst run passes under the limit: sprint, walk to get your breath back, sprint into the east wall', () => {
    const o = fly(twoBursts());
    expect(kinds(o)).toEqual(['go', 'flag', 'flag', 'flag', 'pass']);
    expect(o.log.filter((l) => l.e.kind === 'flag').map((l) => (l.e as { n: number }).n)).toEqual([1, 2, 3]);
    const end = last(o);
    expect(end.e.kind === 'pass' && end.e.seconds).toBeGreaterThan(21);
    expect(end.e.kind === 'pass' && end.e.seconds).toBeLessThan(26);
    expect(end.x).toBeGreaterThanOrEqual(AT_WALL_X);
    expect(end.sprinting).toBe(true);
    expect(o.run).toMatchObject({ over: true, started: true, flags: 3 });
  });

  test('a sprint meets the wall at any phase of the frame: a pass every time, never wallWalking first', () => {
    // A sprint's last free step lands at the wall a step before its slam; that is the run-up, not a walking arrival. A
    // frame of dt 0 after every frame, so one falls between the step that meets the wall and its slam, changes nothing.
    for (let k = 0; k < 20; k++) {
      const fromX = COURSE.startX - 1 - (k * P.sprint * DT) / 20;
      const o = fly(twoBursts(), { fromX }), paused = fly(twoBursts(), { fromX, zeroFrames: true });
      expect(kinds(o), `phase ${k}/20`).toEqual(['go', 'flag', 'flag', 'flag', 'pass']);
      expect(paused.log.map((l) => l.e), `phase ${k}/20, dt 0 frames`).toEqual(o.log.map((l) => l.e));
    }
  });

  test('a sprint that slides along the east wall and then turns into it slams, and passes inside the limit (ruling P3-X20)', () => {
    // Two bursts, the last one kept long enough for the slide; a few metres out it bears north-east into the wall, slides
    // north along it, and turns east into it.
    const slide = { out: 2, along: 3 };
    let leg: 'first' | 'breath' | 'last' = 'first', turned = false;
    const o = fly((p) => {
      if (leg === 'first' && p.stamina <= 0) leg = 'breath';
      const reach = COURSE.wallX - p.x + slide.out + slide.along;
      if (leg === 'breath' && reach <= BURST * p.stamina * (1 - BURST_MARGIN)) leg = 'last';
      const sprint = leg !== 'breath';
      if (p.x < COURSE.wallX - slide.out) return { ...BEYOND, sprint };
      turned ||= p.x >= COURSE.wallX - 1e-9 && COURSE.line - p.z >= slide.along;
      return turned ? { x: BEYOND.x, z: p.z, sprint } : { x: COURSE.wallX + 50, z: p.z - 50, sprint };
    });
    // The slide is held at the wall without a slam, so it says wallWalking once (ruling P3-X19); the turn is the slam.
    expect(kinds(o)).toEqual(['go', 'flag', 'flag', 'flag', 'wallWalking', 'pass']);
    const wall = o.log[4], end = last(o);
    expect(wall.sprinting).toBe(true);
    expect(end.e.kind === 'pass' && end.e.seconds).toBeLessThan(T.limit);
    expect(end.x).toBeGreaterThanOrEqual(AT_WALL_X);
    expect(COURSE.line - end.z).toBeGreaterThanOrEqual(slide.along); // north of the line: it slid first
    expect(Math.abs(end.z - COURSE.line)).toBeLessThanOrEqual(T.stray);
  });

  test('holding Shift all the way fails slow before the wall', () => {
    const o = fly(holdShift);
    expect(kinds(o)).toEqual(['go', 'flag', 'flag', 'flag', 'fail:slow']);
    const end = last(o);
    expect(end.e).toMatchObject({ kind: 'fail', reason: 'slow' });
    expect(end.e.kind === 'fail' && end.e.seconds).toBeGreaterThan(T.limit);
    expect(end.e.kind === 'fail' && end.e.seconds).toBeLessThanOrEqual(T.limit + DT + 1e-9);
    expect(end.x).toBeLessThan(AT_WALL_X); // short of the wall
    expect(end.winded).toBe(true); // the bar ran dry with Shift still held
  });

  test('a second burst started too early runs dry before the wall: wallWalking (winded), then slow', () => {
    const o = fly(earlySecondBurst());
    expect(kinds(o)).toEqual(['go', 'flag', 'flag', 'flag', 'wallWalking', 'fail:slow']);
    const wall = o.log[4], end = o.log[5];
    expect(wall.x).toBeGreaterThanOrEqual(AT_WALL_X);
    expect(wall.winded).toBe(true);
    expect(o.run.seconds).toBeGreaterThan(T.limit);
    expect(end.e).toMatchObject({ kind: 'fail', reason: 'slow' });
    expect(o.slams).toBe(0); // winded, the arrival is a walk
  });

  test('walking the whole course never slams and fails on time at RUNNER_TEST.limit', () => {
    // Walk on past the fail, into the east wall, and lean on it for a second.
    const o = fly(walk, { seconds: (COURSE.wallX - COURSE.startX + 1) / P.walk + 1, pastOver: true });
    expect(o.p.x).toBeCloseTo(COURSE.wallX, 6);
    expect(o.slams).toBe(0);
    expect(kinds(o)).toEqual(['go', 'flag', 'flag', 'flag', 'fail:slow']);
    const end = last(o);
    expect(end.e.kind === 'fail' && end.e.seconds).toBeGreaterThan(T.limit);
    expect(end.e.kind === 'fail' && end.e.seconds).toBeLessThanOrEqual(T.limit + DT + 1e-9);
  });

  test('one burst saved for the end is too slow', () => {
    const o = fly(oneBurstAtTheEnd());
    expect(kinds(o)).toEqual(['go', 'flag', 'flag', 'flag', 'fail:slow']);
    const end = last(o);
    expect(end.sprinting).toBe(true); // the burst was under way
    expect(end.x).toBeLessThan(AT_WALL_X);
  });

  test('a pair of posts passed outside halfWidth fails at once, naming it', () => {
    // On the line through the first pair, then off it: outside the posts but inside the course.
    const off = T.halfWidth + (T.stray - T.halfWidth) / 2;
    const o = fly((p) => ({ x: BEYOND.x, z: p.x > COURSE.flags[0] ? COURSE.line - off : COURSE.line, sprint: false }));
    expect(kinds(o)).toEqual(['go', 'flag', 'fail:flag']);
    expect(o.log[1].e).toEqual({ kind: 'flag', n: 1 });
    const end = last(o);
    expect(end.e).toMatchObject({ kind: 'fail', reason: 'flag', flag: 2 });
    // At once: on the step that crosses the second pair's x, off to the side by more than halfWidth.
    expect(end.prevX).toBeLessThan(COURSE.flags[1]);
    expect(end.x).toBeGreaterThanOrEqual(COURSE.flags[1]);
    expect(Math.abs(end.z - COURSE.line)).toBeGreaterThan(T.halfWidth);
    expect(Math.abs(end.z - COURSE.line)).toBeLessThanOrEqual(T.stray);
  });

  test('straying from the line or out of the Yard fails', () => {
    // North, off the line, after the first pair.
    const north = fly((p) => (p.x > COURSE.flags[0]
      ? { x: p.x, z: COURSE.line - T.stray - 2, sprint: false }
      : { ...BEYOND, sprint: false }));
    expect(kinds(north)).toEqual(['go', 'flag', 'fail:strayed']);
    expect(Math.abs(last(north).z - COURSE.line)).toBeGreaterThan(T.stray);
    expect(Math.abs(last(north).z - COURSE.line)).toBeLessThan(T.stray + P.walk * DT + 1e-9);

    // Back west, past the start.
    let turned = false;
    const west = fly((p) => {
      turned ||= p.x > COURSE.startX + 1;
      return { x: turned ? COURSE.startX - T.stray - 2 : BEYOND.x, z: COURSE.line, sprint: false };
    });
    expect(kinds(west)).toEqual(['go', 'fail:strayed']);
    expect(last(west).x).toBeLessThan(COURSE.startX - T.stray);

    // Out of the south gate after the middle pair, still within `stray` of the line: the Yard rule catches it. The pair
    // stands east of the gate, so the player doubles back to the gate's inside spot, then heads out past it.
    const inside = placeSpot('gateS', 0), outside = placeSpot('outS', 0);
    let leg: 'course' | 'toGate' | 'out' = 'course';
    const out = fly((p) => {
      if (leg === 'course' && p.x > COURSE.flags[1]) leg = 'toGate';
      if (leg === 'toGate' && Math.hypot(p.x - inside.x, p.z - inside.z) < 0.25) leg = 'out';
      const to = leg === 'course' ? BEYOND : leg === 'toGate' ? inside : outside;
      return { x: to.x, z: to.z, sprint: false };
    });
    expect(kinds(out)).toEqual(['go', 'flag', 'flag', 'fail:strayed']);
    const end = last(out);
    expect(isYard(worldToCell(end.x, end.z))).toBe(false);
    expect(Math.abs(end.z - COURSE.line)).toBeLessThanOrEqual(T.stray);
  });

  test('the clock starts when the start line is crossed, not when the test is armed', () => {
    // Armed and standing a metre short of the line: no clock.
    const run = new TestRun();
    for (let i = 0; i < 300; i++) expect(run.step(COURSE.startX - 1, COURSE.line, false, DT)).toBeNull();
    expect(run).toMatchObject({ started: false, over: false, seconds: 0, flags: 0 });
    expect(run.step(COURSE.startX, COURSE.line, false, DT)).toEqual({ kind: 'go' });
    expect(run).toMatchObject({ started: true, seconds: 0 });
    run.step(COURSE.startX + 0.1, COURSE.line, false, DT);
    expect(run.seconds).toBeCloseTo(DT, 12);

    // The same two-burst run, armed five seconds before it sets off, passes in the same time.
    const wait = Math.round(5 / DT);
    let frame = 0;
    const lateRun = twoBursts();
    const late = fly((p) => (frame++ < wait ? { x: p.x, z: p.z, sprint: false } : lateRun(p)));
    const now = fly(twoBursts());
    expect(last(late).e).toEqual(last(now).e);
    expect(last(late).e.kind).toBe('pass');
  });

  test('an armed test that never starts is dropped after armFor; drop() ends a run at once', () => {
    const idle = new TestRun();
    let e: TestEvent | null = null, n = 0;
    while (!idle.over && n < (T.armFor + 1) / DT) { e = idle.step(COURSE.post.x, COURSE.post.z, false, DT); n++; }
    expect(e).toEqual({ kind: 'fail', reason: 'dropped', seconds: 0 });
    expect(n * DT).toBeGreaterThanOrEqual(T.armFor - 1e-9);
    expect(n * DT).toBeLessThanOrEqual(T.armFor + DT + 1e-9);

    const run = new TestRun();
    run.step(COURSE.startX, COURSE.line, false, DT);
    for (let i = 0; i < 60; i++) run.step(COURSE.startX + i * 0.1, COURSE.line, false, DT);
    const dropped = run.drop();
    expect(dropped).toMatchObject({ kind: 'fail', reason: 'dropped' });
    expect(dropped.kind === 'fail' && dropped.seconds).toBeCloseTo(60 * DT, 9);
    expect(run.over).toBe(true);
    expect(run.step(COURSE.startX + 7, COURSE.line, false, DT)).toBeNull();
  });
});

describe('SlamWatch', () => {
  /** Runs the player from (x, z) toward `to` for `seconds`, feeding a SlamWatch; returns the slams and the player. */
  function push(
    x: number, z: number, to: { x: number; z: number }, sprint: (frame: number) => boolean, seconds: number, zeroFrames = false,
  ) {
    const p = startPlayer(x, z), watch = new SlamWatch();
    const slams: { x: number; z: number }[] = [];
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      const input = inputFor(p, { ...to, sprint: sprint(i) });
      stepPlayer(p, input, BOXES, DT);
      if (watch.step(p.x, p.z, p.noisy, DT)) slams.push({ x: p.x, z: p.z });
      if (zeroFrames) {
        stepPlayer(p, input, BOXES, 0);
        expect(watch.step(p.x, p.z, p.noisy, 0)).toBe(false);
      }
    }
    return { slams, p };
  }
  /** Start points a fraction of a sprint step apart, so the wall is met at every phase of the frame (preflight F1). */
  const OFFSETS = Array.from({ length: 40 }, (_, k) => COURSE.wallX - 3 - (k * P.sprint * DT) / 40);

  test('a free sprint into a wall is a slam; walking into one, sliding along one at 45°, a sprint\'s first step and a frame with dt 0 are not', () => {
    // A free sprint into the east wall: one slam, at the wall, whatever the phase of the frame.
    for (const x of OFFSETS) {
      const { slams } = push(x, COURSE.line, BEYOND, () => true, 1);
      expect(slams, `from ${x}`).toHaveLength(1);
      expect(slams[0].x).toBeGreaterThanOrEqual(AT_WALL_X);
    }
    // ...and the same with a frame of dt 0 after every frame: those are never slams, and they hide none.
    for (const x of OFFSETS.slice(0, 10)) expect(push(x, COURSE.line, BEYOND, () => true, 1, true).slams).toHaveLength(1);

    // Walking into it.
    for (const x of OFFSETS) expect(push(x, COURSE.line, BEYOND, () => false, 2).slams).toHaveLength(0);

    // Sprinting into it at 45°, sliding north along it.
    const from = COURSE.line - 1, ne = { x: COURSE.wallX + 50, z: from - 50 };
    for (const x of OFFSETS.slice(0, 10)) {
      const { slams, p } = push(x, from, ne, () => true, 1.5);
      expect(slams).toHaveLength(0);
      expect(p.x).toBeCloseTo(COURSE.wallX, 6);
      expect(from - p.z).toBeGreaterThan(COURSE.wallX - x + 2); // north past the approach: it slid along the wall
    }

    // Walked up to it, then Shift: a sprint's first step is blocked, but nothing free came before it.
    const lean = Math.round(1 / DT);
    expect(push(COURSE.wallX - 1, COURSE.line, BEYOND, (i) => i >= lean, 2).slams).toHaveLength(0);
  });

  test('a step is measured against a sprint\'s step; dt 0 is skipped and reset() forgets the last step', () => {
    // Along the line from the start, by hand: x0 + k × a sprint's step.
    const x0 = COURSE.startX, z = COURSE.line, free = P.sprint * DT;
    const w = new SlamWatch();
    expect(w.step(x0, z, true, DT)).toBe(false); // nothing to measure yet
    expect(w.step(x0 + free, z, true, DT)).toBe(false); // free
    expect(w.step(x0 + free, z, true, 0)).toBe(false); // dt 0: skipped, not a stop
    expect(w.step(x0 + free * (1 + T.slamShare * 0.9), z, true, DT)).toBe(true); // under slamShare, after a free step
    expect(w.step(x0 + free * 2, z, true, DT)).toBe(false); // after a slam, not free
    expect(w.step(x0 + free * 2, z, false, DT)).toBe(false);
    expect(w.step(x0 + free * 3, z, true, DT)).toBe(false); // a sprint's first step, free
    expect(w.step(x0 + free * 3, z, true, DT)).toBe(true); // then stopped dead

    const r = new SlamWatch();
    r.step(x0, z, true, DT);
    r.step(x0 + free, z, true, DT);
    r.reset();
    expect(r.step(x0 + free, z, true, DT)).toBe(false);
    expect(r.step(x0 + free, z, true, DT)).toBe(false); // the step before was not free
  });

  test('at the edge: a step of exactly slamShare is free, not a slam; one just under it after a free step is a slam', () => {
    // SlamWatch measures only steps, so these start at the origin, where a step of slamShare × a sprint's step is exact in
    // floating point: the step along z from (free, 0) to (free, edge) is edge, to the last bit.
    const free = P.sprint * DT, edge = T.slamShare * free;
    expect(Math.hypot(0, edge) / free).toBe(T.slamShare);
    const w = new SlamWatch();
    w.step(0, 0, true, DT);
    expect(w.step(free, 0, true, DT)).toBe(false); // free
    expect(w.step(free, edge, true, DT)).toBe(false); // exactly slamShare: free, not a slam
    expect(w.step(free + edge * (1 - 1e-9), edge, true, DT)).toBe(true); // just under, after a free step: a slam
  });
});
