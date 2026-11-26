import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { GameClock, clockJumped, type Phase, type TimePoint } from '../../src/core/clock';
import { CELL_COUNT, YARD_CENTRE, canPass, cellCenter, worldToCell } from '../../src/core/grid';
import { MapMemory } from '../../src/core/mapMemory';
import { newRun } from '../../src/core/rules';
import { isYard } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { liveBoxSource } from '../../src/game/collision';
import type { InputFrame } from '../../src/game/input';
import { findInteraction } from '../../src/game/interact';
import { newPlayer, stepPlayer, type PlayerState } from '../../src/game/player';
import { RunnerSystem, type RunnerHost } from '../../src/game/runner';
import type { StepFrame } from '../../src/game/system';
import { becomeRunner, hasMap, newRunner, runnerStatusOn, type RunnerSave } from '../../src/people/runner';
import { COURSE } from '../../src/people/runnerPlaces';
import type { TestEvent } from '../../src/people/runnerTest';
import { PeopleSim } from '../../src/people/sim';
import { livePeople, newPeople } from '../../src/people/state';

// The runner test in play: a RunnerSystem on seed 1, played the way Game plays it, a frame at a time: the clock
// advances, the real player moves (stepPlayer against the live walls), the use target is found among its anchors, E
// is used, then the step. Every run is unfed (sprintScale 1, ruling S9).

const T = CONFIG.RUNNER_TEST, P = CONFIG.PLAYER;
const DT = 1 / 60;
const WORLD = createWorld(1);
const EAST = Math.PI / 2;
/** Metres a full bar carries a sprint, and the share of it the last burst keeps in hand. */
const BURST = P.sprint * P.sprintSeconds;
const BURST_MARGIN = 0.05;
/** A point past the east wall on the line: steering for it runs the course and pushes into the wall. */
const BEYOND = { x: COURSE.wallX + 1, z: COURSE.line };

const RULES = "Mara's course: along the south wall, between each pair of posts, then into the east wall at a sprint. " +
  `Under ${T.limit} seconds. The clock starts at the line.`;
const DROPPED = 'The course will keep.';
const SLOW_TAIL = 'Save a sprint for the end; let go of Shift to get your breath back.';
const WINDED = 'You ran out of breath before the finish.';
const LINE = /^Runner test (\d+\.\d) s · posts (\d)\/(\d)$/;

const keys = (o: Partial<InputFrame> = {}): InputFrame => ({
  forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false,
  pause: false, pen: false, ...o,
});

/** This frame: head for (x, z), with Shift held or not. */
interface Order { x: number; z: number; sprint: boolean }
type Pilot = (p: PlayerState) => Order;
const stick = (v: number) => Math.max(-1, Math.min(1, v));

/**
 * A RunnerSystem on seed 1 at `t` s into day `day`'s day phase, with the player at the start post facing east. The
 * rig's first frame is a jump, as a run's first step is.
 */
function rig({ day = T.day, t = 100, runner = newRunner() }: { day?: number; t?: number; runner?: RunnerSave } = {}) {
  const toasts: string[] = [], events: TestEvent[] = [], slams: boolean[] = [], lines: (string | null)[] = [];
  let line: string | null = null, journal = false, chimes = 0;
  const player: PlayerState = { ...newPlayer(YARD_CENTRE), x: COURSE.post.x, z: COURSE.post.z, yaw: EAST, sprintScale: 1 };
  const scene = new THREE.Group();
  const host: RunnerHost = {
    seed: 1, world: WORLD, memory: new MapMemory(), run: { coreDoorOpen: false }, scene, runner, people: livePeople(newPeople()), player,
    crowd: { sim: new PeopleSim(1) }, notify: (text) => void toasts.push(text), setRunLine: (text) => void (line = text), timeScale: () => 1,
    journalOpen: () => journal, audio: { pickup: () => void chimes++ },
  };
  const sys = new RunnerSystem(host);
  sys.onSlam = (inBase) => void slams.push(inBase);
  sys.onTestResult = (e) => void events.push(e);
  const run = newRun();
  const clock = new GameClock(WORLD.vaults, { day, phase: 'day', t });
  const boxes = liveBoxSource(WORLD, { day, phase: 'day', t: CONFIG.DAY / 2 }, 1);
  let last: TimePoint | null = null;

  /** One frame of DT as Game plays it: the clock, the player, the target, E on it, the step. */
  const frame = (input: Partial<InputFrame> = {}): StepFrame => {
    clock.advance(DT);
    const tp = clock.timePoint(), inp = keys(input);
    stepPlayer(player, inp, boxes, DT);
    const target = findInteraction(player, WORLD, run, tp, sys.anchors(tp));
    const f: StepFrame = { dt: DT, tp, jumped: clockJumped(last, tp, DT), input: inp, player, target };
    last = tp;
    if (target && inp.interact) sys.use(target);
    sys.step(f);
    lines.push(line);
    return f;
  };
  /** A frame steering for the pilot's point (facing east, forward runs +x and strafe +z). */
  const steer = (o: Order): StepFrame => frame({ forward: stick(o.x - player.x), strafe: stick(o.z - player.z), sprint: o.sprint });
  /** Flies the pilot until the test ends (a pass or a fail) or `seconds` run out. */
  const fly = (pilot: Pilot, seconds = T.armFor + T.limit) => {
    const from = events.length;
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      steer(pilot(player));
      if (events.slice(from).some((e) => e.kind === 'pass' || e.kind === 'fail')) return;
    }
  };
  /** Walks to (x, z), short of the line, without crossing it. */
  const walkTo = (x: number, z: number) => {
    for (let i = 0; i < 600 && Math.hypot(player.x - x, player.z - z) > 0.05; i++) steer({ x, z, sprint: false });
  };
  /** E at the start post, standing on it. */
  const press = (): StepFrame => {
    player.x = COURSE.post.x;
    player.z = COURSE.post.z;
    return frame({ interact: true });
  };
  /** The clock jumps to `tp`: the next frame is a jumped one. */
  const jumpTo = (tp: TimePoint) => clock.jumpTo(tp);
  /** Puts the player at (x, z) with a full bar, as only a new run does: its first frame is a jump. */
  const place = (x: number, z: number) => {
    Object.assign(player, { x, z, stamina: 1, winded: false });
    last = null;
  };
  const offered = () => sys.anchors(clock.timePoint()).filter((a) => a.target.kind === 'runnerTest');
  return {
    sys, host, runner, player, scene, toasts, events, slams, lines, frame, steer, fly, walkTo, press, jumpTo, place, offered,
    line: () => line, chimes: () => chimes, tp: () => clock.timePoint(), setJournal: (open: boolean) => void (journal = open),
  };
}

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

const holdShift: Pilot = () => ({ ...BEYOND, sprint: true });
const walk: Pilot = () => ({ ...BEYOND, sprint: false });

/** Armed at the post, then walked to a metre short of the line, on it: ready to set off. */
function ready(r: ReturnType<typeof rig>): void {
  r.frame(); // the run's first step, a jump
  r.press();
  r.walkTo(COURSE.startX - 1, COURSE.line);
}

/** The seconds a toast gives, read from `pattern`'s first group. */
function secondsIn(text: string | undefined, pattern: RegExp): number {
  const m = text === undefined ? null : pattern.exec(text);
  expect(m, `${text} against ${pattern}`).not.toBeNull();
  return Number(m![1]);
}

const outcome = (e: TestEvent | undefined) => (e?.kind === 'fail' ? `fail:${e.reason}` : e?.kind);

describe('RunnerSystem (game/runner)', () => {
  test('the post offers the test from day 6 by day, not before it, not at dusk, and not while canOfferTest says no', () => {
    const phases: Phase[] = ['day', 'dusk', 'night', 'dawn'];
    for (let day = 1; day <= T.day + 2; day++) {
      const r = rig({ day });
      for (const phase of phases) {
        const tp = { day, phase, t: 10 };
        const posts = r.sys.anchors(tp);
        if (day < T.day || phase !== 'day') {
          expect(posts, `${day} ${phase}`).toEqual([]);
          continue;
        }
        expect(posts).toEqual([
          { x: COURSE.post.x, z: COURSE.post.z, reach: T.reach, priority: 0, target: { kind: 'runnerTest', again: false } },
        ]);
      }
    }
    // canOfferTest is asked with the time, and a no takes the post away.
    const r = rig(), asked: TimePoint[] = [];
    r.sys.canOfferTest = (tp) => {
      asked.push(tp);
      return false;
    };
    expect(r.offered()).toEqual([]);
    expect(asked).toEqual([r.tp()]);
    r.sys.canOfferTest = () => true;
    expect(r.offered()).toHaveLength(1);
    // Nor while the journal is open, as no duty is.
    r.setJournal(true);
    expect(r.offered()).toEqual([]);
    r.setJournal(false);
    // Once passed, the post offers the course again.
    becomeRunner(r.runner, T.day, T.limit - 1);
    expect(r.offered().map((a) => a.target)).toEqual([{ kind: 'runnerTest', again: true }]);
  });

  test('the course and the board join the run\'s scene, and leave it, freed, at dispose', () => {
    const r = rig();
    expect(r.scene.children).toEqual([r.sys.props]);
    r.press();
    expect(r.line()).not.toBeNull();
    let freed = 0;
    r.sys.props.geometry.addEventListener('dispose', () => void freed++);
    r.sys.dispose();
    expect(r.scene.children).toEqual([]);
    expect(freed).toBe(1);
    expect(r.line()).toBeNull();
  });

  test('a press arms the test; crossing the line starts the clock; the run line counts seconds and posts', () => {
    const r = rig();
    r.frame();
    expect(r.line()).toBeNull();
    r.press();
    expect(r.toasts).toEqual([RULES]);
    expect(r.offered()).toEqual([]); // one test at a time
    expect(r.line()).toBe(`Runner test 0.0 s · posts 0/${COURSE.flags.length}`);
    // Waiting short of the line, the clock stands at 0.
    r.walkTo(COURSE.startX - 1, COURSE.line);
    for (let i = 0; i < 60; i++) r.frame();
    expect(r.line()).toBe(`Runner test 0.0 s · posts 0/${COURSE.flags.length}`);
    expect(r.events).toEqual([]);
    // Over the line: Go!, and the clock runs from there.
    while (r.player.x < COURSE.startX) r.steer({ ...BEYOND, sprint: false });
    expect(r.events).toEqual([{ kind: 'go' }]);
    expect(r.toasts.at(-1)).toBe('Go!');
    let frames = 0;
    while (r.events.length === 1) {
      r.steer({ ...BEYOND, sprint: false });
      frames++;
      const [, s, posts, of] = LINE.exec(r.line() ?? '') ?? [];
      expect(Number(s)).toBeLessThanOrEqual(frames * DT + 1e-9); // tenths, cut down, as a stopwatch shows them
      expect(Number(s)).toBeGreaterThan(frames * DT - 0.1);
      expect([posts, of]).toEqual([String(r.events.filter((e) => e.kind === 'flag').length), String(COURSE.flags.length)]);
    }
    // The first pair passed: the line counts it, and it chimes.
    expect(r.events.at(-1)).toEqual({ kind: 'flag', n: 1 });
    expect(r.line()).toMatch(new RegExp(`· posts 1/${COURSE.flags.length}$`));
    expect(r.chimes()).toBe(1);
    expect(r.toasts.at(-1)).toBe('Go!'); // a pair passed says nothing

    // A press from over the line, where the post is still in reach, arms nothing: there is no post to press there.
    const east = rig();
    east.frame();
    east.place(COURSE.startX + 0.1, COURSE.post.z);
    east.frame();
    expect(Math.hypot(east.player.x - COURSE.post.x, east.player.z - COURSE.post.z)).toBeLessThan(T.reach);
    expect(east.offered()).toEqual([]);
    east.frame({ interact: true });
    expect(east.sys.use({ kind: 'runnerTest', again: false })).toBe(true); // a stray press is taken, and does nothing
    east.frame();
    expect(east.toasts).toEqual([]);
    expect(east.line()).toBeNull();
  });

  test("a pass makes the player a runner: a map at once, 'first' tomorrow, the best time kept, and onTestResult hears it", () => {
    const r = rig();
    ready(r);
    expect(hasMap(r.runner)).toBe(false);
    r.fly(twoBursts());
    expect(r.events.map(outcome)).toEqual(['go', 'flag', 'flag', 'flag', 'pass']);
    const pass = r.events.at(-1)!;
    const seconds = pass.kind === 'pass' ? pass.seconds : NaN;
    expect(seconds).toBeLessThan(T.limit);
    // The time to hundredths, cut down: a pass never reads as the limit.
    const shown = secondsIn(r.toasts.at(-1), /^(\d+\.\d\d) s\. You're a runner from tomorrow\. The runners' map is yours\.$/);
    expect(shown).toBeLessThanOrEqual(seconds + 1e-9);
    expect(shown).toBeGreaterThan(seconds - 0.01);
    expect(r.runner).toEqual({ passedOn: T.day, best: seconds, forecast: 0 });
    expect(hasMap(r.runner)).toBe(true);
    expect(runnerStatusOn(r.runner, T.day)).toBe('none');
    expect(runnerStatusOn(r.runner, T.day + 1)).toBe('first');
    expect(r.slams).toEqual([true]); // the finish was a slam, in the Yard
    expect(r.chimes()).toBe(COURSE.flags.length + 1); // each pair, and the pass
    expect(r.line()).toBeNull();
    // The post offers the course again, from behind the line; a jump now drops nothing, for nothing runs.
    r.place(COURSE.post.x, COURSE.post.z);
    r.frame();
    expect(r.offered().map((a) => a.target)).toEqual([{ kind: 'runnerTest', again: true }]);
    const told = r.toasts.length;
    r.jumpTo({ ...r.tp(), t: r.tp().t + 60 });
    r.frame();
    expect(r.toasts).toHaveLength(told);
    expect(r.events).toHaveLength(5);
  });

  test("a rerun after a pass keeps the pass day and says when it's the best yet", () => {
    const day = T.day + 3;
    // A best of the limit itself: any pass beats it.
    const slower = rig({ day, runner: { passedOn: T.day, best: T.limit, forecast: 0 } });
    ready(slower);
    slower.fly(twoBursts());
    const pass = slower.events.at(-1)!;
    expect(pass.kind).toBe('pass');
    const seconds = pass.kind === 'pass' ? pass.seconds : NaN;
    const shown = secondsIn(slower.toasts.at(-1), /^(\d+\.\d\d) s\. Your best yet\.$/);
    expect(shown).toBeCloseTo(seconds, 1);
    expect(slower.runner).toEqual({ passedOn: T.day, best: seconds, forecast: 0 });
    expect(runnerStatusOn(slower.runner, day)).toBe('runs');

    // A best no run could beat: the time, and nothing more.
    const faster = rig({ day, runner: { passedOn: T.day, best: 1, forecast: 0 } });
    ready(faster);
    faster.fly(twoBursts());
    expect(faster.events.at(-1)?.kind).toBe('pass');
    secondsIn(faster.toasts.at(-1), /^(\d+\.\d\d) s\.$/);
    expect(faster.runner).toEqual({ passedOn: T.day, best: 1, forecast: 0 });
  });

  test('a clock jump or dusk drops a running test with a line, and the post offers it again', () => {
    // A jump (a sleep, a debug jump...) mid-run.
    const r = rig();
    ready(r);
    for (let i = 0; i < 120; i++) r.steer({ ...BEYOND, sprint: false });
    expect(r.events).toEqual([{ kind: 'go' }]);
    expect(r.line()).toMatch(LINE);
    r.jumpTo({ ...r.tp(), t: r.tp().t + 90 });
    r.steer({ ...BEYOND, sprint: false });
    expect(r.events.at(-1)).toMatchObject({ kind: 'fail', reason: 'dropped' });
    expect(r.toasts.at(-1)).toBe(DROPPED);
    expect(r.line()).toBeNull();
    for (let i = 0; i < 60; i++) r.steer({ ...BEYOND, sprint: false });
    expect(r.events).toHaveLength(2); // dropped, and over: the run walks on as nobody's
    r.place(COURSE.post.x, COURSE.post.z);
    r.frame();
    expect(r.offered()).toHaveLength(1);

    // Dusk comes mid-run: dropped at the end of the day, and offered again the next morning.
    const late = rig({ t: CONFIG.DAY - 6 });
    ready(late);
    while (late.tp().phase === 'day') late.steer({ ...BEYOND, sprint: false });
    expect(late.events.map(outcome)).toEqual(['go', 'fail:dropped']);
    expect(late.toasts.at(-1)).toBe(DROPPED);
    expect(late.line()).toBeNull();
    late.place(COURSE.post.x, COURSE.post.z);
    late.frame();
    expect(late.offered()).toEqual([]); // not at dusk
    late.jumpTo({ day: T.day + 1, phase: 'day', t: 10 });
    late.frame();
    expect(late.offered()).toHaveLength(1);

    // A press on a jumped frame (here a run's first step) arms all the same: the jump drops only what ran before it.
    const first = rig();
    first.press();
    expect(first.toasts).toEqual([RULES]);
    for (let i = 0; i < 30; i++) first.frame();
    expect(first.line()).toBe(`Runner test 0.0 s · posts 0/${COURSE.flags.length}`);
    expect(first.events).toEqual([]);
  });

  test('a sprint into any wall calls onSlam: inBase true in the Yard, false in the maze', () => {
    // In the Yard, with no test armed: a sprint into the east wall slams once; a walk into it never does.
    const yard = rig();
    yard.place(COURSE.wallX - 8, COURSE.line);
    for (let i = 0; i < 150; i++) yard.steer({ ...BEYOND, sprint: false });
    expect(yard.player.x).toBeCloseTo(COURSE.wallX, 6);
    expect(yard.slams).toEqual([]);
    yard.place(COURSE.wallX - 8, COURSE.line);
    for (let i = 0; i < 120; i++) yard.steer({ ...BEYOND, sprint: true });
    expect(yard.player.x).toBeCloseTo(COURSE.wallX, 6);
    expect(yard.slams).toEqual([true]);
    expect(yard.events).toEqual([]);
    // A jump forgets the last step: a sprinter the jump finds against the wall (put there, as only a new run puts
    // anyone) never ran into it, so pushing on into it at a sprint slams nothing.
    for (let i = 0; i < 30; i++) yard.steer({ x: COURSE.wallX - 20, z: COURSE.line, sprint: true }); // free, west
    yard.place(COURSE.wallX, COURSE.line);
    for (let i = 0; i < 30; i++) yard.steer({ ...BEYOND, sprint: true });
    expect(yard.slams).toEqual([true]);

    // In the maze: from the middle of a cell outside the Yard with a wall on its east side, a sprint east into it.
    const walls = wallsAt(WORLD, { day: T.day, phase: 'day', t: CONFIG.DAY / 2 }, newRun());
    const cell = Array.from({ length: CELL_COUNT }, (_, c) => c)
      .find((c) => !isYard(c) && !canPass(walls, c, 'E') && canPass(walls, c, 'W'));
    expect(cell).toBeDefined();
    const maze = rig(), at = cellCenter(cell!);
    maze.place(at.x, at.z);
    for (let i = 0; i < 90; i++) maze.frame({ forward: 1, sprint: true });
    expect(maze.slams).toEqual([false]);
    expect(worldToCell(maze.player.x, maze.player.z)).toBe(cell);
  });

  test('each failure says what was missing: the pair of posts by number, the sprint at the wall, the time', () => {
    // A pair passed outside halfWidth, named by number: off the line (but on the course) once past the one before it.
    const off = T.halfWidth + (T.stray - T.halfWidth) / 2;
    ['first', 'second', 'third'].forEach((nth, i) => {
      const r = rig();
      ready(r);
      const from = i === 0 ? COURSE.startX : COURSE.flags[i - 1];
      r.fly((p) => ({ x: BEYOND.x, z: p.x > from ? COURSE.line - off : COURSE.line, sprint: false }));
      expect(r.events.at(-1)).toMatchObject({ kind: 'fail', reason: 'flag', flag: i + 1 });
      expect(r.toasts.at(-1)).toBe(`You missed the ${nth} pair of posts.`);
      expect(r.line()).toBeNull();
    });

    // Off the course altogether.
    const strayed = rig();
    ready(strayed);
    strayed.fly((p) => (p.x > COURSE.flags[0] ? { x: p.x, z: COURSE.line - T.stray - 2, sprint: false } : { ...BEYOND, sprint: false }));
    expect(strayed.events.at(-1)).toMatchObject({ kind: 'fail', reason: 'strayed' });
    expect(strayed.toasts.at(-1)).toBe('You left the course.');

    // Walked all the way: the time, over the limit, to hundredths cut up, and how to make it.
    const walked = rig();
    ready(walked);
    walked.fly(walk);
    expect(walked.events.map(outcome)).toEqual(['go', 'flag', 'flag', 'flag', 'fail:slow']);
    const slow = walked.events.at(-1)!;
    const shown = secondsIn(walked.toasts.at(-1), new RegExp(`^Too slow: (\\d+\\.\\d\\d) s\\. ${SLOW_TAIL.replace(/[.;]/g, '\\$&')}$`));
    expect(shown).toBeGreaterThan(T.limit);
    expect(shown).toBeGreaterThanOrEqual((slow.kind === 'fail' ? slow.seconds : NaN) - 1e-9);
    expect(shown).toBeLessThan((slow.kind === 'fail' ? slow.seconds : NaN) + 0.01);
    expect(walked.player.winded).toBe(false);

    // Shift held all the way: winded before the wall, and told so (Review Focus 4).
    const held = rig();
    ready(held);
    held.fly(holdShift);
    expect(held.events.map(outcome)).toEqual(['go', 'flag', 'flag', 'flag', 'fail:slow']);
    expect(held.player.winded).toBe(true);
    expect(held.player.x).toBeLessThan(COURSE.wallX - 1);
    const heldText = held.toasts.at(-1)!;
    expect(secondsIn(heldText, /^Too slow: (\d+\.\d\d) s\. /)).toBeGreaterThan(T.limit);
    expect(heldText.endsWith(` s. ${WINDED} ${SLOW_TAIL}`)).toBe(true);

    // A second burst gone too early runs dry: at the wall without a sprint, said at once, then winded and slow.
    const early = rig();
    ready(early);
    early.fly(earlySecondBurst());
    expect(early.events.map(outcome)).toEqual(['go', 'flag', 'flag', 'flag', 'wallWalking', 'fail:slow']);
    expect(early.toasts.slice(-2, -1)).toEqual(["Into the wall at a sprint: that's the finish."]);
    expect(early.toasts.at(-1)!.endsWith(` s. ${WINDED} ${SLOW_TAIL}`)).toBe(true);
    expect(early.slams).toEqual([]);

    // Armed and never started: dropped after armFor, and the post is offered again.
    const idle = rig();
    idle.frame();
    idle.press();
    for (let i = 0; i < Math.round((T.armFor + 1) / DT); i++) idle.frame();
    expect(idle.events).toEqual([{ kind: 'fail', reason: 'dropped', seconds: 0 }]);
    expect(idle.toasts).toEqual([RULES, DROPPED]);
    expect(idle.offered()).toHaveLength(1);
  });
});
