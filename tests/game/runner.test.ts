import * as THREE from 'three';
import { describe, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { GameClock, clockJumped, type Phase, type TimePoint } from '../../src/core/clock';
import { CELL_COUNT, YARD_CENTRE, canPass, cellCenter, worldToCell } from '../../src/core/grid';
import { MapMemory } from '../../src/core/mapMemory';
import { newRun } from '../../src/core/rules';
import { chartable } from '../../src/core/chartMemory';
import { inSealed } from '../../src/core/sealed';
import { SECTORS, SECTOR_OF_CELL, isYard } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { liveBoxSource } from '../../src/game/collision';
import type { InputFrame } from '../../src/game/input';
import { findInteraction } from '../../src/game/interact';
import { newPlayer, stepPlayer, type PlayerState } from '../../src/game/player';
import { FAIL_LINE_AWAY, RunnerSystem, type RunnerHost } from '../../src/game/runner';
import type { StepFrame } from '../../src/game/system';
import type { BoardView } from '../../src/people/board';
import { npcDef } from '../../src/people/cast';
import { historyOf } from '../../src/people/history';
import { aliveOn, keepOut, killNpc } from '../../src/people/lives';
import { chartIndexes, zoneOf } from '../../src/people/rota';
import { becomeRunner, grantForecast, hasMap, newRunner, runnerStatusOn, type RunnerSave } from '../../src/people/runner';
import { CHART_BOARD, COURSE } from '../../src/people/runnerPlaces';
import { mazePoseAt, runnerRoute } from '../../src/people/runnerRoute';
import type { TestEvent } from '../../src/people/runnerTest';
import { NPC_RUNNERS, zoneLetter } from '../../src/people/runnerTypes';
import { stopsFor } from '../../src/people/routine';
import { PeopleSim } from '../../src/people/sim';
import { livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';

// runnerRoute is the real one, wrapped so a test can count the routes made (the dawn makes the coming day's).
vi.mock('../../src/people/runnerRoute', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/people/runnerRoute')>();
  return { ...real, runnerRoute: vi.fn(real.runnerRoute) };
});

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
const NEVER_STARTED = 'You never crossed the start line. The clock starts there.';
const ARMED_LINE = 'Wayfinder trial · between the posts, then sprint into the east wall';
const NEVER_SPRINTED = 'You never sprinted. Sprint, and save a burst for the end.';
const SLOW_TAIL = 'Save a sprint for the end; let go of Shift to get your breath back.';
const WINDED = 'You ran out of breath before the finish.';
const LINE = /^Wayfinder trial (\d+\.\d) s · posts (\d)\/(\d)$/;

const keys = (o: Partial<InputFrame> = {}): InputFrame => ({
  forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false,
  pause: false, pen: false, ...o,
});

/** This frame: head for (x, z), with Shift held or not. */
interface Order { x: number; z: number; sprint: boolean }
type Pilot = (p: PlayerState) => Order;
const stick = (v: number) => Math.max(-1, Math.min(1, v));

/** What a rig starts from: the time, the player's runner block, the people, own sight, the core door, the frame's dt. */
interface RigOptions {
  day?: number;
  phase?: Phase;
  t?: number;
  runner?: RunnerSave;
  people?: PeopleState;
  memory?: MapMemory;
  coreDoorOpen?: boolean;
  dt?: number;
}

/**
 * A RunnerSystem on seed 1 at `t` s into day `day`'s `phase` (the day phase unless given), with the player at the start
 * post facing east. The rig's first frame is a jump, as a run's first step is. Each frame's clock events reach onClock.
 */
function rig({
  day = T.day, phase = 'day', t = 100, runner = newRunner(), people = livePeople(newPeople()), memory = new MapMemory(),
  coreDoorOpen = false, dt = DT,
}: RigOptions = {}) {
  const toasts: string[] = [], events: TestEvent[] = [], slams: boolean[] = [], lines: (string | null)[] = [], boards: BoardView[] = [];
  let line: string | null = null, journal = false, chimes = 0;
  const player: PlayerState = { ...newPlayer(YARD_CENTRE), x: COURSE.post.x, z: COURSE.post.z, yaw: EAST, sprintScale: 1 };
  const scene = new THREE.Group();
  const sim = new PeopleSim(1);
  const run = { ...newRun(), coreDoorOpen };
  const host: RunnerHost = {
    seed: 1, world: WORLD, memory, run, scene, runner, people, player,
    crowd: { sim }, notify: (text) => void toasts.push(text), setRunLine: (text) => void (line = text), timeScale: () => 1,
    journalOpen: () => journal, audio: { pickup: () => void chimes++ },
  };
  const sys = new RunnerSystem(host);
  sys.onSlam = (inBase) => void slams.push(inBase);
  sys.onTestResult = (e) => void events.push(e);
  sys.onBoard = (v) => void boards.push(v);
  const clock = new GameClock(WORLD.vaults, { day, phase, t });
  const boxes = liveBoxSource(WORLD, { day, phase: 'day', t: CONFIG.DAY / 2 }, 1);
  let last: TimePoint | null = null;

  /** One frame of `dt` as Game plays it: the clock (its events to onClock), the player, the target, E on it, the step. */
  const frame = (input: Partial<InputFrame> = {}): StepFrame => {
    for (const e of clock.advance(dt)) sys.onClock(e);
    const tp = clock.timePoint(), inp = keys(input);
    stepPlayer(player, inp, boxes, dt);
    const target = findInteraction(player, WORLD, run, tp, sys.anchors(tp));
    const f: StepFrame = { dt, tp, jumped: clockJumped(last, tp, dt), input: inp, player, target };
    last = tp;
    if (target && inp.interact) sys.use(target, f);
    sys.step(f);
    lines.push(line);
    return f;
  };
  /** A frame steering for the pilot's point (facing east, forward runs +x and strafe +z). */
  const steer = (o: Order): StepFrame => frame({ forward: stick(o.x - player.x), strafe: stick(o.z - player.z), sprint: o.sprint });
  /** Flies the pilot until the test ends (a pass or a fail) or `seconds` run out. */
  const fly = (pilot: Pilot, seconds = T.armFor + T.limit) => {
    const from = events.length;
    for (let i = 0; i < Math.round(seconds / dt); i++) {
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
    sys, host, runner, people, memory, run, sim, player, scene, toasts, events, slams, lines, boards, frame, steer, fly, walkTo, press,
    jumpTo, place, offered, line: () => line, chimes: () => chimes, tp: () => clock.timePoint(),
    setJournal: (open: boolean) => void (journal = open),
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
        const posts = r.sys.anchors(tp).filter((a) => a.target.kind === 'runnerTest');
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

  test('the anchors are made once: the same frozen list every frame, by whether the course was passed before', () => {
    const r = rig(), tp = r.tp();
    const first = r.sys.anchors(tp);
    expect(r.sys.anchors(tp)).toBe(first);
    expect(Object.isFrozen(first)).toBe(true);
    becomeRunner(r.runner, T.day, T.limit - 1);
    const again = r.sys.anchors(tp);
    expect(again).not.toBe(first);
    expect(r.sys.anchors(tp)).toBe(again);
    expect(again.map((a) => a.target)).toEqual([{ kind: 'chartBoard' }, { kind: 'runnerTest', again: true }]);
    r.setJournal(true); // nothing but the board offered, always the one list
    expect(r.sys.anchors(tp)).toBe(r.sys.anchors(tp));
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
    // Armed, the line carries the rule, in short, for as long as the player needs it.
    expect(r.line()).toBe(ARMED_LINE);
    // Waiting short of the line, the clock stands at 0, and the rule stays up.
    r.walkTo(COURSE.startX - 1, COURSE.line);
    for (let i = 0; i < 60; i++) r.frame();
    expect(r.line()).toBe(ARMED_LINE);
    expect(r.line()!.length).toBeLessThanOrEqual(70);
    expect(r.events).toEqual([]);
    // Over the line: Go!, and the clock runs from there.
    while (r.player.x < COURSE.startX) r.steer({ ...BEYOND, sprint: false });
    expect(r.events).toEqual([{ kind: 'go' }]);
    expect(r.line()).toMatch(LINE);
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
    const stray = east.frame({ interact: true });
    expect(east.sys.use({ kind: 'runnerTest', again: false }, stray)).toBe(true); // a stray press is taken, and does nothing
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
    const shown = secondsIn(r.toasts.at(-1), /^(\d+\.\d\d) s\. You're a wayfinder from tomorrow\. The wayfinders' map is yours\.$/);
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
    expect(r.line()).toBe('Wayfinder trial · the course will keep'); // held, a jump having ended a run that was under way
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
    expect(late.line()).toBeNull(); // the day is over: nothing is held into dusk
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
    expect(first.line()).toBe(ARMED_LINE);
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
      expect(r.line()).toBe(`Wayfinder trial · you missed the ${nth} pair of posts`);
    });

    // Off the course altogether.
    const strayed = rig();
    ready(strayed);
    strayed.fly((p) => (p.x > COURSE.flags[0] ? { x: p.x, z: COURSE.line - T.stray - 2, sprint: false } : { ...BEYOND, sprint: false }));
    expect(strayed.events.at(-1)).toMatchObject({ kind: 'fail', reason: 'strayed' });
    expect(strayed.toasts.at(-1)).toBe('You left the course.');
    expect(strayed.line()).toBe('Wayfinder trial · you left the course');

    // Walked all the way: the time, over the limit, to hundredths cut up, and how to make it.
    const walked = rig();
    ready(walked);
    walked.fly(walk);
    expect(walked.events.map(outcome)).toEqual(['go', 'flag', 'flag', 'flag', 'fail:slow']);
    const slow = walked.events.at(-1)!;
    const shown = secondsIn(walked.toasts.at(-1), new RegExp(`^Too slow: (\\d+\\.\\d\\d) s\\. ${NEVER_SPRINTED.replace(/[.;]/g, '\\$&')}$`));
    expect(shown).toBeGreaterThan(T.limit);
    expect(shown).toBeGreaterThanOrEqual((slow.kind === 'fail' ? slow.seconds : NaN) - 1e-9);
    expect(shown).toBeLessThan((slow.kind === 'fail' ? slow.seconds : NaN) + 0.01);
    expect(walked.player.winded).toBe(false);
    expect(walked.line()).toBe('Wayfinder trial · too slow. Sprint, and save a burst for the end');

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
    expect(held.line()).toBe('Wayfinder trial · too slow, out of breath. Save a sprint for the end');

    // A burst early, then walked: sprinted, so not told to start sprinting, nor winded, so the breath clause stays out.
    const burst = rig();
    ready(burst);
    burst.fly((p) => ({ ...BEYOND, sprint: p.x < COURSE.startX + 4 }));
    expect(burst.events.at(-1)).toMatchObject({ kind: 'fail', reason: 'slow' });
    expect(burst.player.winded).toBe(false);
    expect(burst.toasts.at(-1)).toMatch(new RegExp(`^Too slow: \\d+\\.\\d\\d s\\. ${SLOW_TAIL.replace(/[.;]/g, '\\$&')}$`));
    expect(burst.line()).toBe('Wayfinder trial · too slow. Save a sprint for the end');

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
    expect(idle.toasts).toEqual([RULES, NEVER_STARTED]);
    expect(idle.line()).toBe('Wayfinder trial · never crossed the start line; the clock starts there');
    expect(idle.offered()).toHaveLength(1);
  });
});

describe('the run line teaches the test (game/runner)', () => {
  /** A rig armed at the post with the clock not yet started, and a way to take the player well away from the course. */
  const away = (r: ReturnType<typeof rig>) => {
    r.place(COURSE.post.x, COURSE.line - T.stray - FAIL_LINE_AWAY - 1);
    r.frame();
  };
  /** Fails a test each way it can, handing the rig after, with the line it should hold. */
  const fails: [string, () => ReturnType<typeof rig>, string][] = [
    ['slow, walked', () => {
      const r = rig();
      ready(r);
      r.fly(walk);
      return r;
    }, 'Wayfinder trial · too slow. Sprint, and save a burst for the end'],
    ['slow, winded', () => {
      const r = rig();
      ready(r);
      r.fly(holdShift);
      return r;
    }, 'Wayfinder trial · too slow, out of breath. Save a sprint for the end'],
    ['a pair of posts missed', () => {
      const r = rig();
      ready(r);
      r.fly((p) => ({ x: BEYOND.x, z: p.x > COURSE.startX ? COURSE.line - T.halfWidth - 1 : COURSE.line, sprint: false }));
      return r;
    }, 'Wayfinder trial · you missed the first pair of posts'],
    ['strayed', () => {
      const r = rig();
      ready(r);
      r.fly((p) => (p.x > COURSE.flags[0] ? { x: p.x, z: COURSE.line - T.stray - 2, sprint: false } : { ...BEYOND, sprint: false }));
      return r;
    }, 'Wayfinder trial · you left the course'],
    ['dropped on a jump', () => {
      const r = rig();
      ready(r);
      for (let i = 0; i < 120; i++) r.steer({ ...BEYOND, sprint: false });
      r.jumpTo({ ...r.tp(), t: r.tp().t + 90 });
      r.steer({ ...BEYOND, sprint: false });
      return r;
    }, 'Wayfinder trial · the course will keep'],
    ['armed and never started', () => {
      const r = rig();
      r.frame();
      r.press();
      for (let i = 0; i < Math.round((T.armFor + 1) / DT); i++) r.frame();
      return r;
    }, 'Wayfinder trial · never crossed the start line; the clock starts there'],
  ];

  test('while armed the line holds the rule in short, until the clock starts', () => {
    const r = rig();
    r.frame();
    expect(r.line()).toBeNull();
    r.press();
    expect(r.line()).toBe(ARMED_LINE);
    expect(ARMED_LINE.length).toBeLessThanOrEqual(70);
    for (let i = 0; i < 5 * 60; i++) r.frame(); // well past a toast's time on screen
    expect(r.line()).toBe(ARMED_LINE);
    r.walkTo(COURSE.startX - 0.5, COURSE.line);
    expect(r.line()).toBe(ARMED_LINE);
  });

  test.each(fails)('after a fail (%s) the line holds the reason, as long as the player stays by the course', (_, makeFail, text) => {
    const r = makeFail();
    expect(r.line()).toBe(text);
    expect(text.length).toBeLessThanOrEqual(70);
    for (let i = 0; i < 6 * 60; i++) r.frame(); // the toast is long gone
    expect(r.line()).toBe(text);
  });

  test.each(fails)('the held reason (%s) clears on a walk away from the course', (_, makeFail, text) => {
    const r = makeFail();
    expect(r.line()).toBe(text);
    away(r);
    expect(r.line()).toBeNull();
    // And it stays gone back at the course.
    r.place(COURSE.post.x, COURSE.post.z);
    r.frame();
    expect(r.line()).toBeNull();
  });

  test.each(fails)('the held reason (%s) clears when the test is armed again, and a pass leaves none', (_, makeFail, text) => {
    const r = makeFail();
    expect(r.line()).toBe(text);
    r.place(COURSE.post.x, COURSE.post.z);
    r.frame();
    r.press();
    expect(r.line()).toBe(ARMED_LINE);
    r.walkTo(COURSE.startX - 1, COURSE.line);
    r.fly(twoBursts());
    expect(r.events.at(-1)?.kind).toBe('pass');
    expect(r.line()).toBeNull();
  });
});

// The runners' days (Task 12): the rota, the NPC runners in the maze, the player's run and its line, Pell's marks and
// forecast, and what the map and the Chart House board know.

const M = CONFIG.MAP, R = CONFIG.RUNNERS;
const WAVES = CONFIG.WAVE_TIMES.length;
/** The day every runner-days rig's player passed the test. */
const PASSED = T.day;
/** A runner block that passed on PASSED, with `forecast` nights of forecast. */
const passed = (forecast = 0): RunnerSave => ({ passedOn: PASSED, best: T.limit - 1, forecast });
/** A day the player runs as one of the runners ('runs'), and the day of their first run ('first'). */
const RUNS = PASSED + 3, FIRST = PASSED + 1;
const DUSK_TOAST = 'Pell ticks off your run.';
const PELL_TOAST = 'Pell hands you a copy of the rota: the moves for the three nights after tonight, written down.';
/** Somewhere nobody walks: the player kept out of every walker's way. */
const FAR = { x: 1e6, z: 1e6 };
/** The cells of zone `zone`'s landmarks. */
const landmarksOf = (zone: number): number[] => WORLD.landmarks.filter((l) => l.zone === zone).map((l) => l.cell);
/** `cs` seconds into day `day`, by day. */
const byDay = (day: number, cs: number): TimePoint => ({ day, phase: 'day', t: cs });
/** One chartable cell of each zone, to read each zone's chart by (own sight never marks it in these rigs). */
const ZONE_CELLS: number[] = SECTORS.map((_, z) => {
  const marks = new Set(landmarksOf(z));
  return Array.from({ length: CELL_COUNT }, (_, c) => c).find((c) => SECTOR_OF_CELL[c] === z && chartable(WORLD, c) && !marks.has(c))!;
});
/** Per zone, the state index the map holds for it. */
const chartOf = (memory: MapMemory): number[] => ZONE_CELLS.map((c) => memory.seen[c]);
/** The zones of `day`'s NPC runners, ascending. */
const npcZones = (r: ReturnType<typeof rig>, day: number, skip: string[] = []): number[] =>
  r.sys.rotaOn(day).entries.filter((e) => e.who !== 'player' && !skip.includes(e.who)).map((e) => e.zone).sort((a, b) => a - b);

describe('RunnerSystem: the runners\' days (game/runner)', () => {
  test("on a runner day the line names the player's zone and counts its landmarks, then says Run done", () => {
    const r = rig({ day: RUNS, runner: passed() });
    r.frame();
    const zone = zoneOf(r.sys.rotaOn(RUNS), 'player')!;
    expect(zone).not.toBeNull();
    const marks = landmarksOf(zone);
    expect(marks).toHaveLength(3);
    const head = `Run: zone ${zoneLetter(zone)} · landmarks`;
    expect(r.line()).toBe(`${head} 0/3`);
    // Seen on an earlier day counts for nothing; seen today with the player's own eyes counts, night or day.
    r.memory.markSeen([marks[0]], (RUNS - 2) * WAVES);
    r.frame();
    expect(r.line()).toBe(`${head} 0/3`);
    r.memory.markSeen([marks[0]], (RUNS - 1) * WAVES);
    r.frame();
    expect(r.line()).toBe(`${head} 1/3`);
    r.memory.markSeen([marks[1]], (RUNS - 1) * WAVES + 2);
    r.frame();
    expect(r.line()).toBe(`${head} 2/3`);
    r.memory.markSeen([marks[2]], (RUNS - 1) * WAVES);
    r.frame();
    expect(r.line()).toBe('Run done');
    // A running test's line wins.
    r.press();
    expect(r.line()).toBe(ARMED_LINE);
    // The line is the day's and the dusk's: at night and at dawn there is none, as there is no duty line.
    r.jumpTo({ day: RUNS, phase: 'dusk', t: 5 });
    r.frame();
    expect(r.line()).toBe('Run done');
    for (const phase of ['night', 'dawn'] as const) {
      r.jumpTo({ day: RUNS, phase, t: 5 });
      r.frame();
      expect(r.line(), phase).toBeNull();
    }

    // The first run, zone A, alone: Mara, who once took it with the player, is the beta's healer. One landmark is the run.
    const first = rig({ day: FIRST, runner: passed() });
    first.frame();
    expect(zoneOf(first.sys.rotaOn(FIRST), 'mara')).toBeNull();
    const a = zoneOf(first.sys.rotaOn(FIRST), 'player')!;
    expect(first.line()).toBe(`Run: zone ${zoneLetter(a)} · landmarks 0/1`);
    expect(zoneLetter(a)).toBe('A');
    first.memory.markSeen([landmarksOf(a)[2]], (FIRST - 1) * WAVES);
    first.frame();
    expect(first.line()).toBe('Run done');

    // One rig over the days: none on the pass day, the first run the next, then the player's own zone.
    const days = rig({ day: PASSED, runner: passed() });
    days.frame();
    expect(days.line()).toBeNull();
    days.jumpTo(byDay(FIRST, 10));
    days.frame();
    expect(days.line()).toBe('Run: zone A · landmarks 0/1');
    days.jumpTo(byDay(RUNS, 10));
    days.frame();
    expect(days.line()).toBe(`${head} 0/3`);

    // No run on the pass day, nor for a player who never passed.
    for (const none of [rig({ day: PASSED, runner: passed() }), rig({ day: RUNS })]) {
      none.frame();
      expect(none.line()).toBeNull();
    }
  });

  test('a run done and home at dusk gives Pell duty trust once; not done, or out in the maze, gives none', () => {
    /** The last second of day `day`'s day phase into dusk, with `seen` of the player's zone's landmarks seen today. */
    const atDusk = (seen: number, where: 'yard' | 'maze', day = RUNS, runner = passed()) => {
      const r = rig({ day, t: CONFIG.DAY - 1, runner });
      r.frame();
      const zone = zoneOf(r.sys.rotaOn(day), 'player');
      const marks = zone === null ? landmarksOf(0) : landmarksOf(zone);
      r.memory.markSeen(marks.slice(0, seen), (day - 1) * WAVES);
      if (where === 'maze') {
        const c = cellCenter(marks[0]);
        r.place(c.x, c.z);
      }
      const before = r.people.trust.pell;
      for (let i = 0; i < Math.round(3 / DT); i++) r.frame(); // into dusk, and on through it
      expect(r.tp().phase).toBe('dusk');
      expect(isYard(worldToCell(r.player.x, r.player.z))).toBe(where === 'yard');
      return { gained: r.people.trust.pell - before, told: r.toasts.filter((t) => t.includes(DUSK_TOAST)).length, r };
    };
    const done = atDusk(3, 'yard');
    expect(done).toMatchObject({ gained: CONFIG.TRUST.duty, told: 1 });
    expect(done.r.toasts).toContain(DUSK_TOAST);
    expect(atDusk(2, 'yard')).toMatchObject({ gained: 0, told: 0 });
    expect(atDusk(3, 'maze')).toMatchObject({ gained: 0, told: 0 });
    // The first run: one landmark of zone A.
    expect(atDusk(1, 'yard', FIRST)).toMatchObject({ gained: CONFIG.TRUST.duty, told: 1 });
    // The chart is not the player's sight (P3-PF13), nor the player's sight the chart: at dusk the wayfinders' zones are
    // charted today and still no run of theirs, and zone A, which only the player ran, is not.
    const unseen = atDusk(0, 'yard', FIRST);
    expect(unseen).toMatchObject({ gained: 0, told: 0 });
    const chart = unseen.r.sys.knowledge(unseen.r.tp()).memory, today = (FIRST - 1) * WAVES, firstRota = unseen.r.sys.rotaOn(FIRST);
    const theirs = firstRota.entries.filter((e) => e.who !== 'player');
    expect(theirs.length).toBeGreaterThan(0);
    for (const e of theirs) expect(landmarksOf(e.zone).every((c) => chart.seen[c] >= today), e.who).toBe(true);
    expect(landmarksOf(zoneOf(firstRota, 'player')!).some((c) => chart.seen[c] >= today)).toBe(false);
    // No runner day, no run to mark.
    expect(atDusk(3, 'yard', RUNS, newRunner())).toMatchObject({ gained: 0, told: 0 });
  });

  test("two of its toasts in one step come as one, never one over the other", () => {
    // A rerun of the test under way when dusk comes on a day whose run is done: Pell marks the run, and the course keeps.
    const r = rig({ day: RUNS, t: CONFIG.DAY - 6, runner: passed() });
    r.frame();
    r.memory.markSeen(landmarksOf(zoneOf(r.sys.rotaOn(RUNS), 'player')!), (RUNS - 1) * WAVES);
    r.press();
    r.walkTo(COURSE.startX - 1, COURSE.line);
    while (r.tp().phase === 'day') r.steer({ ...BEYOND, sprint: false });
    expect(r.events.map(outcome)).toEqual(['go', 'fail:dropped']);
    expect(r.toasts.at(-1)).toBe(`${DUSK_TOAST} ${DROPPED}`);
  });

  test('the NPC runners stand in the maze on their routes by day and are home by RUNNERS.back', () => {
    const r = rig({ day: RUNS, runner: passed() });
    const crew = r.sys.rotaOn(RUNS).entries.filter((e) => e.who !== 'player');
    expect(crew.map((e) => e.who)).toEqual([...NPC_RUNNERS]);
    const walls = wallsAt(WORLD, { day: RUNS, phase: 'day', t: 300 }, newRun());
    const routes = new Map(crew.map((e) => [e.who, runnerRoute(walls, WORLD, e.who as (typeof NPC_RUNNERS)[number], e.zone)]));
    const inZone = new Map(crew.map((e) => [e.who, 0]));
    let last: number = R.leave;
    r.sim.step(byDay(RUNS, last), 0, FAR);
    for (let cs = R.leave + 1; cs < R.back; cs += 3) {
      r.sim.step(byDay(RUNS, cs), cs - last, FAR);
      last = cs;
      for (const e of crew) {
        const p = r.sim.poses.find((q) => q.id === e.who)!, want = mazePoseAt(routes.get(e.who)!, cs);
        expect(p, `${e.who} at ${cs}`).toMatchObject({ x: want.x, z: want.z, yaw: want.yaw, onStage: true, gait: want.moving ? 'jog' : 'still' });
        if (SECTOR_OF_CELL[worldToCell(p.x, p.z)] === e.zone) inZone.set(e.who, inZone.get(e.who)! + 1);
      }
    }
    for (const e of crew) expect(inZone.get(e.who), e.who).toBeGreaterThan(0);
    // At RUNNERS.back each is at their out spot again, and comes in through their gate at the run they came home at.
    r.sim.step(byDay(RUNS, R.back), R.back - last, FAR);
    for (const e of crew) {
      const out = routes.get(e.who)!.out;
      expect(r.sim.poses.find((q) => q.id === e.who), e.who).toMatchObject({ x: out.x, z: out.z, gait: 'jog', activity: 'idle', onStage: true });
    }
    r.sim.step(byDay(RUNS, CONFIG.DAY - 50), CONFIG.DAY - 50 - R.back, FAR);
    for (const e of crew) {
      const p = r.sim.poses.find((q) => q.id === e.who)!;
      expect(isYard(worldToCell(p.x, p.z)), e.who).toBe(true);
    }
  });

  test("a dawn makes the coming day's routes, so none is made in play; a load makes each as it is first wanted", () => {
    const made = () => vi.mocked(runnerRoute).mock.calls.length;
    const r = rig({ day: RUNS, phase: 'dawn', t: 1, runner: passed() });
    r.frame();
    let from = made();
    r.sys.onDawn(RUNS);
    expect(made() - from).toBe(NPC_RUNNERS.length);
    // The day it begins: its first step and the runners' whole day out in the maze make none.
    from = made();
    r.jumpTo(byDay(RUNS + 1, 5));
    r.frame();
    let last = 0;
    for (let cs = 10; cs < R.back; cs += 10) {
      r.sim.step(byDay(RUNS + 1, cs), cs - last, FAR);
      last = cs;
    }
    expect(made()).toBe(from);
    r.sim.step(byDay(RUNS + 1, (R.leave + R.back) / 2), 0, FAR);
    expect(r.sim.poses.filter((p) => NPC_RUNNERS.includes(p.id as never) && p.onStage)).toHaveLength(NPC_RUNNERS.length);
    // A load in the middle of a day had no dawn: each route is made the first time its runner is out there.
    const load = rig({ day: RUNS + 1, t: 200, runner: passed() });
    from = made();
    load.sim.step(byDay(RUNS + 1, 200), 0, FAR);
    expect(made() - from).toBe(NPC_RUNNERS.length);
    load.sim.step(byDay(RUNS + 1, 210), 10, FAR);
    expect(made() - from).toBe(NPC_RUNNERS.length);
  });

  test("a loss after the dawn's work still reaches the day that dawn begins", () => {
    // The dawn worked out the coming day with Ivo on it; then, still at that dawn, he is lost (a debug key can do it).
    const r = rig({ day: RUNS, phase: 'dawn', t: 1, runner: passed() });
    r.frame();
    r.sys.onDawn(RUNS);
    expect(zoneOf(r.sys.rotaOn(RUNS + 1), 'ivo')).not.toBeNull();
    killNpc(r.people, 'ivo', RUNS);
    r.jumpTo(byDay(RUNS + 1, 5));
    r.frame();
    expect(r.sys.rotaOn(RUNS + 1).entries.map((e) => e.who)).toEqual(['player', 'cass', 'oren']);
    expect(r.sys.knowledge(r.tp()).board.rota.entries.some((e) => e.who === 'ivo')).toBe(false);
    // The others run the new rota's zones, on routes made for it.
    const walls = wallsAt(WORLD, { day: RUNS + 1, phase: 'day', t: 300 }, newRun());
    const cs = (R.leave + R.back) / 2;
    r.sim.step(byDay(RUNS + 1, cs), 0, FAR);
    for (const e of r.sys.rotaOn(RUNS + 1).entries) {
      if (e.who === 'player') continue;
      const want = mazePoseAt(runnerRoute(walls, WORLD, e.who, e.zone), cs);
      expect(r.sim.poses.find((p) => p.id === e.who), e.who).toMatchObject({ x: want.x, z: want.z });
    }
  });

  test('a lost runner is not in the poses, the rota or the chart from the next day', () => {
    const people = livePeople(newPeople());
    killNpc(people, 'ivo', RUNS);
    // The day he is lost he runs: on the rota, out in the maze, and gone from the poses from RUNNERS.back.
    const r = rig({ day: RUNS, runner: passed(), people });
    const lostZone = zoneOf(r.sys.rotaOn(RUNS), 'ivo');
    expect(lostZone).not.toBeNull();
    r.sim.step(byDay(RUNS, (R.leave + R.back) / 2), 0, FAR);
    expect(r.sim.poses.find((p) => p.id === 'ivo')?.onStage).toBe(true);
    r.sim.step(byDay(RUNS, R.back), 0, FAR);
    expect(r.sim.poses.some((p) => p.id === 'ivo')).toBe(false);

    // From the next day he is on no rota and in no pose, and his last run is not on the chart.
    const day = RUNS + 1;
    const next = rig({ day, runner: passed(), people });
    for (let d = day; d < day + 5; d++) expect(zoneOf(next.sys.rotaOn(d), 'ivo'), `day ${d}`).toBeNull();
    for (const cs of [10, (R.leave + R.back) / 2, R.back + 20, CONFIG.DAY - 50]) {
      next.sim.step(byDay(day, cs), 0, FAR);
      expect(next.sim.poses.some((p) => p.id === 'ivo'), `${cs}`).toBe(false);
    }
    const k = next.sys.knowledge(byDay(day, 100)), chart = chartOf(k.memory), lastRun = (RUNS - 1) * WAVES;
    expect(chart[lostZone!]).toBeLessThan(lastRun);
    for (const z of npcZones(next, RUNS, ['ivo'])) expect(chart[z], `zone ${z}`).toBe(lastRun);
    expect(k.board.charted).toEqual({ day: RUNS, zones: npcZones(next, RUNS, ['ivo']) });
    expect(k.board.rota.entries.map((e) => e.who)).toEqual(['player', 'cass', 'oren']);
  });

  /** A rig on RUNS with Ivo kept out at the dusk before it (the night out the rescue is, P3-X4). */
  const keptOutRig = () => {
    const people = livePeople(newPeople());
    keepOut(people, 'ivo', RUNS - 1);
    const r = rig({ day: RUNS, runner: passed(), people });
    r.frame();
    return r;
  };

  test("a runner kept out last night is not on today's board", () => {
    const r = keptOutRig();
    const board = r.sys.knowledge(r.tp()).board;
    expect(board.rota.entries.map((e) => e.who)).toEqual(['player', 'cass', 'oren']);
    expect(zoneOf(r.sys.rotaOn(RUNS), 'ivo')).toBeNull();
    // Not home at the last dusk, his zone of that day is not charted from it.
    const kept = zoneOf(r.sys.rotaOn(RUNS - 1), 'ivo');
    expect(kept).not.toBeNull();
    expect(chartOf(r.sys.knowledge(r.tp()).memory)[kept!]).toBeLessThan((RUNS - 2) * WAVES);
    expect(board.charted).toEqual({ day: RUNS - 1, zones: npcZones(r, RUNS - 1, ['ivo']) });
    // He runs again the day after.
    expect(zoneOf(r.sys.rotaOn(RUNS + 1), 'ivo')).not.toBeNull();
  });

  test('a runner kept out last night charts nothing today', () => {
    const r = keptOutRig();
    // At today's dusk only the two who ran today are charted today; had he run while resting, there would be three.
    const dusk: TimePoint = { day: RUNS, phase: 'dusk', t: 1 }, today = (RUNS - 1) * WAVES;
    expect(chartOf(r.sys.knowledge(dusk).memory).filter((k) => k === today)).toHaveLength(2);
    expect(r.sys.knowledge(dusk).board.charted).toEqual({ day: RUNS, zones: npcZones(r, RUNS) });
    const restless = chartIndexes(WORLD, dusk, { ...historyOf(r.runner, r.people), aliveOn: (id, d) => aliveOn(r.people, id, d) });
    expect([...restless].filter((k) => k === today)).toHaveLength(3);
  });

  test('a runner resting after a night out is out of the base until RUNNERS.back, then comes in with the others', () => {
    const r = keptOutRig();
    // No pose at all before the runners are due back: he is still being walked home.
    let last = 0;
    for (const cs of [0, 20, R.leave, (R.leave + R.back) / 2, R.back - 1]) {
      r.sim.step(byDay(RUNS, cs), cs - last, FAR);
      last = cs;
      expect(r.sim.poses.some((p) => p.id === 'ivo'), `${cs}`).toBe(false);
      expect(r.sim.poses.filter((p) => p.id !== 'ivo' && NPC_RUNNERS.includes(p.id as never)), `${cs}`).toHaveLength(NPC_RUNNERS.length - 1);
    }
    // From RUNNERS.back he is there, out past his gate as they are, and comes in through it when they do.
    r.sim.step(byDay(RUNS, R.back), R.back - last, FAR);
    expect(r.sim.poses.find((p) => p.id === 'ivo')).toMatchObject({ activity: 'idle', gait: 'jog', onStage: true, place: 'gateE' });
    const home = stopsFor(npcDef('ivo'), RUNS, 1).find((s) => s.activity === 'idle' && s.from >= R.back)!;
    r.sim.step(byDay(RUNS, home.from + 1), home.from + 1 - R.back, FAR);
    const coming = r.sim.poses.filter((p) => NPC_RUNNERS.includes(p.id as never));
    expect(coming).toHaveLength(NPC_RUNNERS.length);
    for (const p of coming) expect(p, p.id).toMatchObject({ activity: 'idle', onStage: true, place: `gate${npcDef(p.id).gate}` });
    r.sim.step(byDay(RUNS, CONFIG.DAY - 50), CONFIG.DAY - 51 - home.from, FAR);
    const ivo = r.sim.poses.find((p) => p.id === 'ivo')!;
    expect(isYard(worldToCell(ivo.x, ivo.z))).toBe(true);
    // The day after, he runs: out in the maze on his route.
    r.sim.step(byDay(RUNS + 1, (R.leave + R.back) / 2), 0, FAR);
    expect(zoneOf(r.sys.rotaOn(RUNS + 1), 'ivo')).not.toBeNull();
    expect(r.sim.poses.find((p) => p.id === 'ivo')).toMatchObject({ activity: 'away', onStage: true });
  });

  test("who is kept from the base in the morning is who the rota and the chart rest: one rule", () => {
    const people = livePeople(newPeople());
    keepOut(people, 'ivo', RUNS - 1);
    keepOut(people, 'cass', RUNS + 1);
    killNpc(people, 'oren', RUNS + 2);
    const r = rig({ day: RUNS, runner: passed(), people });
    const h = historyOf(r.runner, people);
    for (let day = RUNS - 1; day <= RUNS + 4; day++) {
      for (const id of NPC_RUNNERS) {
        r.sim.step(byDay(day, R.leave / 2), 0, FAR);
        const gone = !r.sim.poses.some((p) => p.id === id), canRun = h.aliveOn(id, day);
        expect(gone, `${id} on ${day}`).toBe(!canRun);
        expect(zoneOf(r.sys.rotaOn(day), id) !== null, `${id} on ${day}`).toBe(canRun);
      }
    }
  });

  test('a jump over dusk gives the same chart as living through it', () => {
    const start: RigOptions = { day: RUNS + 2, phase: 'day', t: 500, runner: passed(), dt: 0.25 };
    const end: TimePoint = { day: RUNS + 2, phase: 'night', t: 30 };
    const lived = rig(start);
    lived.frame();
    const morning = chartOf(lived.sys.knowledge(lived.tp()).memory);
    while (lived.tp().phase !== 'night' || lived.tp().t < end.t) {
      lived.frame();
      lived.sys.knowledge(lived.tp()); // a map tick a frame, as at 4 Hz with these steps
    }
    const jumped = rig(start);
    jumped.frame();
    jumped.jumpTo(end);
    jumped.frame();
    const livedSeen = lived.sys.knowledge(end).memory.seen, jumpedSeen = jumped.sys.knowledge(end).memory.seen;
    expect(Array.from(livedSeen)).toEqual(Array.from(jumpedSeen));
    // Dusk charted today's runs: the chart moved on from the morning's.
    expect(chartOf(lived.sys.knowledge(end).memory)).not.toEqual(morning);
    expect(chartOf(lived.sys.knowledge(end).memory).filter((k) => k === (RUNS + 1) * WAVES)).toHaveLength(NPC_RUNNERS.length);
  });

  test("Pell's forecast comes from the morning after Ivo's map tube reached her, even when that dawn was slept through", () => {
    /** The day Pell was given Ivo's map tube, and her first day for her forecast: the morning after. */
    const TUBE_DAY = 17, PELL_DAY = TUBE_DAY + 1;
    const told = (r: ReturnType<typeof rig>) => r.toasts.filter((t) => t.includes(PELL_TOAST)).length;
    // Hers comes only once she has his map tube (stage 3): the mission's done flag, set on the day she was given it.
    const settled = (): PeopleState => {
      const p = livePeople(newPeople());
      setFlag(p, 'm.maptube', TUBE_DAY);
      return p;
    };
    // The tube's own day: nothing, however long.
    const r = rig({ day: TUBE_DAY, runner: passed(), people: settled() });
    for (let i = 0; i < 10; i++) r.frame();
    expect(r.runner.forecast).toBe(0);
    // That dawn slept through, so no dawn work saw it: the first step of the next day gives it, once.
    r.jumpTo({ day: PELL_DAY, phase: 'day', t: 10 });
    r.frame();
    expect(r.runner.forecast).toBe(M.forecast.pell);
    expect(r.runner.forecast).toBe(3); // tomorrow and the two nights after
    expect(told(r)).toBe(1);
    for (let i = 0; i < 10; i++) r.frame();
    expect(told(r)).toBe(1);

    // At a dawn it comes in the dawn's work (before the dawn's save), for the day that dawn begins, told on the next step.
    const dawn = rig({ day: TUBE_DAY, runner: passed(), people: settled() });
    dawn.frame();
    expect(dawn.runner.forecast).toBe(0); // the tube's own day: too soon
    dawn.sys.onDawn(TUBE_DAY);
    expect(dawn.runner.forecast).toBe(M.forecast.pell);
    dawn.frame();
    expect(told(dawn)).toBe(1);

    // A load on a later day gives it on its first step, at any trust; with no map, or no map tube given, nothing.
    const load = rig({ day: PELL_DAY + 8, phase: 'dawn', t: 0, runner: passed(), people: settled() });
    load.frame();
    expect(load.runner.forecast).toBe(M.forecast.pell);
    expect(told(load)).toBe(1);
    const noMap = rig({ day: PELL_DAY + 8, runner: newRunner(), people: settled() });
    noMap.frame();
    noMap.sys.onDawn(PELL_DAY + 8);
    expect(noMap.runner.forecast).toBe(0);
    const noTube = livePeople(newPeople());
    setFlag(noTube, 'rescue.left', TUBE_DAY);
    const waiting = rig({ day: PELL_DAY + 8, runner: passed(), people: noTube });
    waiting.frame();
    waiting.sys.onDawn(PELL_DAY + 8);
    expect(waiting.runner.forecast).toBe(0);
    expect(told(noMap) + told(waiting)).toBe(0);

    // The rescue still to come, or Ivo came home (no map tube then): nothing, whatever the day and trust.
    for (const rescue of [null, 'rescue.home']) {
      const waiting = livePeople(newPeople());
      waiting.trust.pell = CONFIG.TRUST.max;
      if (rescue) setFlag(waiting, rescue, TUBE_DAY);
      const held = rig({ day: PELL_DAY + 8, runner: passed(), people: waiting });
      held.frame();
      held.sys.onDawn(PELL_DAY + 8);
      expect(held.runner.forecast, String(rescue)).toBe(0);
      expect(told(held), String(rescue)).toBe(0);
    }
  });

  test("before the test the knowledge is stage 0 with own sight only; after it, stage 1 with the runners' chart", () => {
    const day = RUNS + 4, own = new MapMemory();
    const mine = landmarksOf(0).concat(landmarksOf(3));
    own.markSeen(mine, (day - 1) * WAVES);
    const ownBefore = Array.from(own.seen);
    const r = rig({ day, memory: own });
    r.frame();
    const k0 = r.sys.knowledge(r.tp());
    expect(k0.stage).toBe(0);
    expect(k0.memory).toBe(own); // own sight, and nothing charted
    const sealed = Array.from({ length: CELL_COUNT }, (_, c) => c).filter((c) => inSealed(WORLD.base.sealed, c));
    expect(sealed.length).toBeGreaterThan(0);

    becomeRunner(r.runner, day - 2, T.limit - 1);
    const k1 = r.sys.knowledge(r.tp());
    expect(k1.stage).toBe(1);
    expect(k1.memory).not.toBe(own);
    for (let c = 0; c < CELL_COUNT; c++) {
      if (chartable(WORLD, c)) expect(k1.memory.seen[c], `cell ${c}`).toBeGreaterThanOrEqual(Math.max(0, own.seen[c]));
      else expect(k1.memory.seen[c], `cell ${c}`).toBe(own.seen[c]);
    }
    expect(Array.from(own.seen)).toEqual(ownBefore); // never charted into own sight

    // Stage 2 (a forecast) and 3 (the core door open) chart nothing of the sealed block either.
    grantForecast(r.runner, 'pell');
    expect(r.sys.knowledge(r.tp()).stage).toBe(2);
    r.run.coreDoorOpen = true;
    const k3 = r.sys.knowledge(r.tp());
    expect(k3.stage).toBe(3);
    for (const k of [k0, k1, k3]) expect(sealed.filter((c) => k.memory.seen[c] >= 0)).toEqual([]);
  });

  test('the board is readable from day 1, and its view carries a forecast only from stage 2', () => {
    const BOARD = { x: CHART_BOARD.x, z: CHART_BOARD.z, reach: M.boardReach, priority: 0, target: { kind: 'chartBoard' } };
    const r = rig({ day: 1 });
    for (const phase of ['day', 'dusk', 'night', 'dawn'] as const) expect(r.sys.anchors({ day: 1, phase, t: 5 }), phase).toContainEqual(BOARD);
    // Standing at the board, E reads it: onBoard has its view.
    r.place(CHART_BOARD.x, CHART_BOARD.z);
    r.player.yaw = CHART_BOARD.yaw;
    expect(r.frame({ interact: true }).target).toEqual({ kind: 'chartBoard' });
    expect(r.boards).toHaveLength(1);
    expect(r.boards[0]).toMatchObject({ rota: { day: 1 }, forecast: [], charted: null, next: { night: 1 } });

    const read = (runner: RunnerSave): BoardView => {
      const q = rig({ day: RUNS, runner });
      const f = q.frame();
      expect(q.sys.use({ kind: 'chartBoard' }, f)).toBe(true);
      return q.boards.at(-1)!;
    };
    expect(read(passed()).forecast).toEqual([]); // stage 1
    expect(read(passed(M.forecast.pell)).forecast.map((n) => n.night)).toEqual(Array.from({ length: M.forecast.pell }, (_, i) => RUNS + 1 + i));
    // A forecast held with no map (only a debug grant gives one) reads nothing ahead: the map is at stage 0.
    expect(read({ ...newRunner(), forecast: M.forecast.rescue }).forecast).toEqual([]);
  });

  test("a map tick's knowledge on day 40 costs under 2 ms once warm, and gives the same memory while nothing changed", () => {
    const day = 40;
    const r = rig({ day, runner: passed() });
    r.frame();
    const tp = r.tp(), first = r.sys.knowledge(tp), version = first.memory.version;
    for (let i = 0; i < 3; i++) r.sys.knowledge(tp);
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      const k = r.sys.knowledge(tp);
      times.push(performance.now() - t0);
      expect(k.memory).toBe(first.memory);
      expect(k.board).toBe(first.board);
    }
    expect(times.sort((a, b) => a - b)[10]).toBeLessThan(2);
    expect(first.memory.version).toBe(version);
    // A cell the player newly sees: the same memory, moved on once, with that cell.
    const cell = ZONE_CELLS[0];
    r.memory.markSeen([cell], (day - 1) * WAVES);
    const k = r.sys.knowledge(tp);
    expect(k.memory).toBe(first.memory);
    expect(k.memory.version).toBe(version + 1);
    expect(k.memory.seen[cell]).toBe((day - 1) * WAVES);
    expect(r.sys.knowledge(tp).memory.version).toBe(version + 1);
  });
});

test('beta chart starts from own sight and Pell adds a forecast on day two without a trial or rota', () => {
  const r = rig({ day: 1 });
  r.host.betaMap = true;
  r.frame();
  const k = r.sys.knowledge(r.tp());
  expect(k.stage).toBe(1);
  expect(k.memory).toBe(r.memory);
  expect(k.board.forecast).toHaveLength(0);
  r.jumpTo({ day: 2, phase: 'day', t: 1 });
  r.frame();
  expect(r.sys.knowledge(r.tp()).stage).toBe(2);
  expect(r.sys.knowledge(r.tp()).board.forecast).toHaveLength(CONFIG.MAP.forecast.pell);
  expect(r.toasts.some((s) => s.startsWith('Pell ·'))).toBe(true);
  expect(r.runner.passedOn).toBeNull();
  expect(r.sys.rotaOn(3).entries.some((e) => e.who === 'player')).toBe(false);
});
