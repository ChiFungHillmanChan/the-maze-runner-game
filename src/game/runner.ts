import type * as THREE from 'three';
import type { AudioEngine } from '../audio/audio';
import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { worldToCell } from '../core/grid';
import type { MapMemory } from '../core/mapMemory';
import type { RunState } from '../core/rules';
import { isYard } from '../core/sectors';
import type { World } from '../core/world';
import { becomeRunner, type RunnerSave } from '../people/runner';
import { COURSE } from '../people/runnerPlaces';
import { SlamWatch, TestRun, testOpen, type TestEvent } from '../people/runnerTest';
import type { PeopleSim } from '../people/sim';
import type { PeopleState } from '../people/state';
import { runnerProps } from '../render/runnerProps';
import { disposeObjects } from '../render/scene';
import type { Interaction, UseAnchor } from './interact';
import type { PlayerState } from './player';
import type { RunSystem, StepFrame } from './system';

// The runner test in play (spec §7 beat 5): Mara's course in the Yard, offered at its start post from RUNNER_TEST.day
// by day, run on the pure rules of people/runnerTest, and drawn with the Chart House board (render/runnerProps). A
// pass makes the player a runner (people/runner becomeRunner); every failure says what was missing (Review Focus 4).

const T = CONFIG.RUNNER_TEST;

/** The pairs of posts by number, as a missed one is named. */
const NTH = ['first', 'second', 'third'] as const;

const RULES =
  `Mara's course: along the south wall, between each pair of posts, then into the east wall at a sprint. Under ${T.limit} seconds. ` +
  'The clock starts at the line.';
const DROPPED = 'The course will keep.';

/** Slack for float error when a time is cut to the digits it is shown with. */
const EPS = 1e-6;
/** A time on the run line: tenths, cut down, as a stopwatch shows them running. */
const tenths = (s: number): string => (Math.floor(s * 10 + EPS) / 10).toFixed(1);
/**
 * A finished time in hundredths: cut down for a pass and up for a fail on time, so a pass never reads as the limit and
 * a slow run never reads as inside it.
 */
const hundredths = (s: number, up: boolean): string => ((up ? Math.ceil(s * 100 - EPS) : Math.floor(s * 100 + EPS)) / 100).toFixed(2);

/** What the run line says while a test runs, armed or under way. */
const runLine = (run: TestRun): string => `Runner test ${tenths(run.seconds)} s · posts ${run.flags}/${COURSE.flags.length}`;

/**
 * The toast for an event of the test but a pass, or null for none (a pair passed only chimes). A slow fail with the
 * player winded (Shift held on an empty bar) says they ran out of breath, so holding Shift all the way teaches saving a
 * sprint for the end.
 */
function eventText(e: Exclude<TestEvent, { kind: 'pass' }>, winded: boolean): string | null {
  switch (e.kind) {
    case 'go':
      return 'Go!';
    case 'flag':
      return null;
    case 'wallWalking':
      return "Into the wall at a sprint: that's the finish.";
    case 'fail':
      switch (e.reason) {
        case 'slow':
          return `Too slow: ${hundredths(e.seconds, true)} s.${winded ? ' You ran out of breath before the finish.' : ''} ` +
            'Save a sprint for the end; let go of Shift to get your breath back.';
        case 'flag':
          return `You missed the ${NTH[(e.flag ?? 1) - 1]} pair of posts.`;
        case 'strayed':
          return 'You left the course.';
        case 'dropped':
          return DROPPED;
      }
  }
}

/** What the runner test, and the runners' days after it (Task 12), need of a run (Game). */
export interface RunnerHost {
  readonly seed: number;
  readonly world: World;
  /** The player's own sight (Game.memory). */
  readonly memory: MapMemory;
  readonly run: Readonly<Pick<RunState, 'coreDoorOpen'>>;
  /** The run's scene, which the course and the board join. */
  readonly scene: THREE.Object3D;
  /** The player's pass, best time and forecast (Game.runner): a pass changes it. */
  readonly runner: RunnerSave;
  readonly people: PeopleState;
  readonly player: PlayerState;
  /** The people (PeopleSystem). */
  readonly crowd: { readonly sim: PeopleSim };
  /** A toast on the next HUD update. */
  notify(text: string): void;
  /** The HUD's run line under the day (GameUi.runLine), which wins over the duty line; null for none. */
  setRunLine(text: string | null): void;
  /** Game seconds per real second (Game.timeScale). */
  timeScale(): number;
  /** The journal is open: the post offers nothing until it closes. */
  journalOpen(): boolean;
  readonly audio: Pick<AudioEngine, 'pickup'>;
}

/**
 * The runner test as a run system. The start post is a use target (RUNNER_TEST.reach, priority 0) while the test is
 * open (people/runnerTest testOpen: from RUNNER_TEST.day, by day), while canOfferTest says so, while no test runs and the
 * journal is shut, and only from behind the start line, so the clock always starts at it. A press arms a TestRun on
 * that frame's step, with the rules; from then each step feeds it the player and the step's slam (SlamWatch), turns what
 * it brings into a toast, a chime for each pair of posts and the pass, and onTestResult, and keeps the run line on it. A
 * pass makes the player a runner (becomeRunner). A jump of the clock (StepFrame.jumped) or the end of the day drops a
 * running test, saying so. Every step, armed or not, a sprint slam into any wall is told to onSlam.
 */
export class RunnerSystem implements RunSystem {
  /** A sprint slam into any wall (Phase 4's name flash): `inBase` when the player stood in the Yard. */
  onSlam: (inBase: boolean) => void = () => {};
  /** Every event of a test, as it happens: the start, each pair of posts, the wall, then its pass or fail. */
  onTestResult: (e: TestEvent) => void = () => {};
  /** Whether the post may offer the test at `tp` (Phase 4 may hold it back); asked only while testOpen. */
  canOfferTest: (tp: TimePoint) => boolean = () => true;
  /** The course's posts, its start line, the band at its finish and the Chart House board (render/runnerProps). */
  readonly props: THREE.Mesh;
  private readonly slams = new SlamWatch();
  /** The test armed or under way, or null. */
  private test: TestRun | null = null;
  /** The post was pressed this frame: the step arms the test (after any jump this step drops what ran before it). */
  private pressed = false;

  constructor(private readonly host: RunnerHost) {
    this.props = runnerProps();
    host.scene.add(this.props);
  }

  anchors(tp: TimePoint): readonly UseAnchor[] {
    if (!this.offered(tp)) return [];
    const target: Interaction = { kind: 'runnerTest', again: this.host.runner.passedOn !== null };
    return [{ x: COURSE.post.x, z: COURSE.post.z, reach: T.reach, priority: 0, target }];
  }

  /** The post: the test is armed on this frame's step. */
  use(t: Interaction): boolean {
    if (t.kind !== 'runnerTest') return false;
    this.pressed = true;
    return true;
  }

  step(f: StepFrame): void {
    const p = f.player;
    if (f.jumped) {
      this.slams.reset();
      this.drop(f);
    }
    const slam = this.slams.step(p.x, p.z, p.noisy, f.dt);
    if (slam) {
      const cell = worldToCell(p.x, p.z);
      this.onSlam(cell >= 0 && isYard(cell));
    }
    if (!testOpen(f.tp.day, f.tp.phase)) this.drop(f); // the day is over
    if (this.pressed) this.arm(f);
    else if (this.test) this.feed(this.test, slam, f);
    this.host.setRunLine(this.test && runLine(this.test));
  }

  dispose(): void {
    this.test = null;
    this.host.setRunLine(null);
    // Out of the scene first, so the scene's own disposal never meets the props' freed buffers.
    this.props.removeFromParent();
    disposeObjects(this.props);
  }

  /** Whether the post offers the test now (see the class). */
  private offered(tp: TimePoint): boolean {
    if (this.test || this.host.journalOpen() || !testOpen(tp.day, tp.phase)) return false;
    return this.host.player.x < COURSE.startX && this.canOfferTest(tp);
  }

  /** Arms the test pressed for, with the rules, if the post still offers it. */
  private arm(f: StepFrame): void {
    this.pressed = false;
    if (!this.offered(f.tp)) return;
    this.test = new TestRun();
    this.host.notify(RULES);
  }

  /** One step of the running test. */
  private feed(run: TestRun, slam: boolean, f: StepFrame): void {
    const e = run.step(f.player.x, f.player.z, slam, f.dt);
    if (run.over) this.test = null;
    if (e) this.heard(e, f);
  }

  /** Ends a test that is still running, saying so; a test already over (a pass) is left be. */
  private drop(f: StepFrame): void {
    const run = this.test;
    if (!run) return;
    this.test = null;
    if (!run.over) this.heard(run.drop(), f);
  }

  /** An event of the test: a pass makes a runner of the player; each says what it is, and onTestResult hears it. */
  private heard(e: TestEvent, f: StepFrame): void {
    if (e.kind === 'pass') this.passed(e.seconds, f.tp.day);
    else {
      const text = eventText(e, f.player.winded);
      if (text !== null) this.host.notify(text);
    }
    if (e.kind === 'flag' || e.kind === 'pass') this.host.audio.pickup();
    this.onTestResult(e);
  }

  /** A pass on `day`: the first makes a runner of the player and gives the map; a rerun says when it is the best yet. */
  private passed(seconds: number, day: number): void {
    const r = this.host.runner, first = r.passedOn === null, best = r.best !== null && seconds < r.best;
    becomeRunner(r, day, seconds);
    const time = `${hundredths(seconds, false)} s.`;
    if (first) this.host.notify(`${time} You're a runner from tomorrow. The runners' map is yours.`);
    else this.host.notify(best ? `${time} Your best yet.` : time);
  }
}
