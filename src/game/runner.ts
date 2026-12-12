import type * as THREE from 'three';
import type { AudioEngine } from '../audio/audio';
import { CONFIG } from '../config';
import { chartedMemory } from '../core/chartMemory';
import type { ClockEvent, TimePoint } from '../core/clock';
import { worldToCell, type Walls } from '../core/grid';
import { MapMemory } from '../core/mapMemory';
import type { RunState } from '../core/rules';
import { nextNight } from '../core/schedule';
import { SECTORS, isYard } from '../core/sectors';
import { wallsAt } from '../core/timeline';
import type { World } from '../core/world';
import { boardView, type BoardView } from '../people/board';
import type { NpcId } from '../people/cast';
import { historyOf } from '../people/history';
import { absentAt, aliveOn } from '../people/lives';
import { chartIndexes, lastDusk, rotaOfDay, zoneOf, type Rota, type RunnerHistory } from '../people/rota';
import { becomeRunner, grantForecast, mapStage, pellForecastDue, runnerStatusOn, type RunnerSave } from '../people/runner';
import { CHART_BOARD, COURSE } from '../people/runnerPlaces';
import { mazePoseAt, runnerRoute, type MazeRoute } from '../people/runnerRoute';
import { SlamWatch, TestRun, testOpen, type TestEvent } from '../people/runnerTest';
import { NPC_RUNNERS, zoneLetter, type MapStage, type PlayerRun, type RunnerId } from '../people/runnerTypes';
import type { PeopleSim } from '../people/sim';
import { applyTrust, specialNews, type PeopleState } from '../people/state';
import { runnerProps } from '../render/runnerProps';
import { disposeObjects } from '../render/scene';
import type { Interaction, UseAnchor } from './interact';
import type { PlayerState } from './player';
import type { RunSystem, StepFrame } from './system';

// The runner test in play (spec §7 beat 5): Mara's course in the Yard, offered at its start post from RUNNER_TEST.day
// by day, run on the pure rules of people/runnerTest, and drawn with the Chart House board (render/runnerProps). A
// pass makes the player a runner (people/runner becomeRunner); every failure says what was missing (Review Focus 4).
// Then the runners' days (spec §8): the rota (people/rota), the NPC runners out in the maze on their routes
// (people/runnerRoute), the player's own run and Pell's mark on it at dusk, Pell's forecast, and what the map and the
// Chart House board know, all worked out from the time and the save, so a jump or a reload gives what living through
// the days would have (Review Focus 2).

const T = CONFIG.RUNNER_TEST;
const WAVES = CONFIG.WAVE_TIMES.length;

/**
 * The landmarks of the player's zone, seen with their own eyes that day, that make the day's run (ruling P3-X6): one on
 * the first run, the short tour (once with Mara; in the beta, where she is the healer, alone), and all three of the
 * zone's after it.
 */
const LANDMARKS_NEEDED: Readonly<Record<Exclude<PlayerRun, 'none'>, number>> = { first: 1, runs: 3 };
/** The second of the day phase whose walls the NPC runners' routes are made on: the day's walls, the gates open. */
const ROUTE_T = 300;
/** Rotas kept by day: today's, the last dusk's and the coming day's are the ones asked for; past this many, afresh. */
const ROTAS_KEPT = 8;
/** Days of routes kept: today's, and the coming day's that its dawn makes. */
const ROUTE_DAYS_KEPT = 2;

/** A number of nights in words, as the toasts say them. */
const NIGHTS_IN_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'] as const;
const PELL_FORECAST = 'Pell hands you a copy of the rota: the moves for the ' +
  `${NIGHTS_IN_WORDS[CONFIG.MAP.forecast.pell] ?? CONFIG.MAP.forecast.pell} nights after tonight, written down.`;
const RUN_MARKED = 'Pell ticks off your run.';

/** The Chart House board, read at every phase and stage, at the spot before it. */
const BOARD_ANCHOR: UseAnchor = Object.freeze({
  x: CHART_BOARD.x, z: CHART_BOARD.z, reach: CONFIG.MAP.boardReach, priority: 0, target: Object.freeze({ kind: 'chartBoard' as const }),
});
const BOARD_ONLY: readonly UseAnchor[] = Object.freeze([BOARD_ANCHOR]);
/** The board and the start post, by whether the course has been passed before (the post's `again`), made once. */
const withPost = (again: boolean): readonly UseAnchor[] => Object.freeze([
  BOARD_ANCHOR,
  Object.freeze({
    x: COURSE.post.x, z: COURSE.post.z, reach: T.reach, priority: 0, target: Object.freeze({ kind: 'runnerTest' as const, again }),
  }),
]);
const BOARD_AND_POST: Readonly<Record<'first' | 'again', readonly UseAnchor[]>> = Object.freeze({
  first: withPost(false), again: withPost(true),
});

const isRunner = (id: NpcId): id is RunnerId => (NPC_RUNNERS as readonly NpcId[]).includes(id);
const sameChart = (a: Int32Array, b: Int32Array | null): boolean => b !== null && a.every((k, i) => k === b[i]);
const sameZones = (a: readonly number[] | null, b: readonly number[] | null): boolean =>
  a === b || (a !== null && b !== null && a.length === b.length && a.every((z, i) => z === b[i]));

/** What the map knows at a time (GameUi's MapKnowledge): its stage, the cells it holds, and the Chart House board. */
export interface RunnerKnowledge {
  stage: MapStage;
  memory: MapMemory;
  board: BoardView;
}

/**
 * The player's run on a day, worked out once for that day's rota and the player's status on it: their zone, whether Mara
 * runs it with them, the landmarks it needs, and the cells of the zone's landmarks.
 */
interface RunPlan {
  rota: Rota;
  status: PlayerRun;
  zone: number;
  withMara: boolean;
  needed: number;
  cells: readonly number[];
}

/** The run line last made: the plan and the landmarks seen it was made for. */
interface KeptLine {
  plan: RunPlan;
  seen: number;
  text: string;
}

/** A day's routes: the rota they follow, that day's walls once made, and each NPC runner's route (null with no zone). */
interface DayRoutes {
  rota: Rota;
  walls: Walls | null;
  routes: Map<RunnerId, MazeRoute | null>;
}

/** The board view last handed out, and what it was made from. */
interface KeptBoard {
  view: BoardView;
  night: number;
  rota: Rota;
  forecast: number;
  chartedDay: number;
  zones: readonly number[] | null;
}

/** The pairs of posts by number, as a missed one is named. */
const NTH = ['first', 'second', 'third'] as const;

const RULES =
  `Mara's course: along the south wall, between each pair of posts, then into the east wall at a sprint. Under ${T.limit} seconds. ` +
  'The clock starts at the line.';
const DROPPED = 'The course will keep.';
const NEVER_STARTED = 'You never crossed the start line. The clock starts there.';
/** The rule in short, on the run line while the test is armed and the line not yet crossed. */
const ARMED_LINE = 'Wayfinder trial · between the posts, then sprint into the east wall';
/**
 * How far (m) from the course (the stretch of its line from the start post's x to the east wall) the player walks before
 * the run line stops holding the reason a test failed.
 */
export const FAIL_LINE_AWAY = 6;

/** Slack for float error when a time is cut to the digits it is shown with. */
const EPS = 1e-6;
/** A time on the run line in whole tenths: cut down, as a stopwatch shows them running. */
const tenths = (s: number): number => Math.floor(s * 10 + EPS);
/**
 * A finished time in hundredths: cut down for a pass and up for a fail on time, so a pass never reads as the limit and
 * a slow run never reads as inside it.
 */
const hundredths = (s: number, up: boolean): string => ((up ? Math.ceil(s * 100 - EPS) : Math.floor(s * 100 + EPS)) / 100).toFixed(2);

/** What the run line says while a test runs, once the clock is going. */
const runLine = (tenthsRun: number, flags: number): string =>
  `Wayfinder trial ${(tenthsRun / 10).toFixed(1)} s · posts ${flags}/${COURSE.flags.length}`;

/** What a run was, for the words its fail is told in: whether it started, and whether the player sprinted in it. */
interface RunFacts {
  started: boolean;
  sprinted: boolean;
}

/**
 * The toast for an event of the test but a pass, or null for none (a pair passed only chimes). A slow fail with the
 * player winded (Shift held on an empty bar) says they ran out of breath, so holding Shift all the way teaches saving a
 * sprint for the end; one by a walker, who never sprinted, says to sprint. A drop of a run that never started says the
 * clock starts at the line; one of a run under way (a jump of the clock, or dusk) says the course will keep.
 */
function eventText(e: Exclude<TestEvent, { kind: 'pass' }>, winded: boolean, ran: RunFacts): string | null {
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
          if (!ran.sprinted) return `Too slow: ${hundredths(e.seconds, true)} s. You never sprinted. Sprint, and save a burst for the end.`;
          return `Too slow: ${hundredths(e.seconds, true)} s.${winded ? ' You ran out of breath before the finish.' : ''} ` +
            'Save a sprint for the end; let go of Shift to get your breath back.';
        case 'flag':
          return `You missed the ${NTH[(e.flag ?? 1) - 1]} pair of posts.`;
        case 'strayed':
          return 'You left the course.';
        case 'dropped':
          return ran.started ? DROPPED : NEVER_STARTED;
      }
  }
}

/**
 * A failed test's reason in short, for the run line, which holds it after the toast has gone: 'Wayfinder trial · too slow.
 * Save a sprint for the end'. Null for a pass or a pair passed, which leave nothing to hold.
 */
function failLine(e: TestEvent, winded: boolean, ran: RunFacts): string | null {
  if (e.kind !== 'fail') return null;
  switch (e.reason) {
    case 'slow':
      if (!ran.sprinted) return 'Wayfinder trial · too slow. Sprint, and save a burst for the end';
      return `Wayfinder trial · too slow${winded ? ', out of breath' : ''}. Save a sprint for the end`;
    case 'flag':
      return `Wayfinder trial · you missed the ${NTH[(e.flag ?? 1) - 1]} pair of posts`;
    case 'strayed':
      return 'Wayfinder trial · you left the course';
    case 'dropped':
      return ran.started ? 'Wayfinder trial · the course will keep' : 'Wayfinder trial · never crossed the start line; the clock starts there';
  }
}

/** Whether the player is more than FAIL_LINE_AWAY m from the course: its line, from the start post's x to the east wall. */
const awayFromCourse = (p: PlayerState): boolean =>
  Math.hypot(Math.max(COURSE.post.x - p.x, 0, p.x - COURSE.wallX), p.z - COURSE.line) > FAIL_LINE_AWAY;

/** What the runner test, and the runners' days after it (Task 12), need of a run (Game). */
export interface RunnerHost {
  /** In the seven-day build the old wayfinder course is retired. Chart access never enrolls the player in its rota. */
  betaMap?: boolean;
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
  /** The people (PeopleSystem): who is out of the base, and where the runners are in the maze, are this system's to say. */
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
 * The runner test, and the runners' days, as a run system.
 *
 * The test: the start post is a use target (RUNNER_TEST.reach, priority 0) while the test is open (people/runnerTest
 * testOpen: from RUNNER_TEST.day, by day), while canOfferTest says so, while no test runs and the journal is shut, and
 * only from behind the start line, so the clock always starts at it. A press arms a TestRun on that frame's step, with
 * the rules; from then each step feeds it the player and the step's slam (SlamWatch), turns what it brings into a
 * toast, a chime for each pair of posts and the pass, and onTestResult, and keeps the run line on it. A pass makes the
 * player a runner (becomeRunner). A jump of the clock (StepFrame.jumped) or the end of the day drops a running test,
 * saying so. Every step, armed or not, a sprint slam into any wall is told to onSlam.
 *
 * The days: the people's sim leaves out whoever lives.ts absentAt says is out of the base, and a runner resting after a
 * night out (off the rota by its own rule) until the runners are due back, when he comes in through his gate with them;
 * it stands each NPC runner on the day's rota in the maze on their route through their zone, made once a day on the
 * day's walls (by the dawn before it, or when first wanted after a load or a jump). On a runner day the
 * run line names the player's zone and counts its landmarks seen that day, by own sight only (ruling P3-PF13), until
 * the run is done; at dusk a run done with the player home in the Yard earns Pell's duty trust. The first step of each
 * day, and each dawn's work for the day it begins, give Pell's forecast once it is due. The Chart House board answers
 * at every phase and stage (onBoard). Toasts made in one step go out as one, so none hides another.
 */
export class RunnerSystem implements RunSystem {
  /** A sprint slam into any wall (Phase 4's name flash): `inBase` when the player stood in the Yard. */
  onSlam: (inBase: boolean) => void = () => {};
  /**
   * Every event of a test, as it happens: the start, each pair of posts, the wall, then its pass or fail, including a
   * `fail` with reason `dropped` for a test a jump of the clock or dusk ended, or one armed and never started.
   */
  onTestResult: (e: TestEvent) => void = () => {};
  /** Whether the post may offer the test at `tp` (Phase 4 may hold it back); asked only while testOpen. */
  canOfferTest: (tp: TimePoint) => boolean = () => true;
  /** The Chart House board was read: its view now (knowledge's board), for the board's panel. */
  onBoard: (v: BoardView) => void = () => {};
  /** The course's posts, its start line, the band at its finish and the Chart House board (render/runnerProps). */
  readonly props: THREE.Mesh;
  private readonly slams = new SlamWatch();
  /** The test armed or under way, or null. */
  private test: TestRun | null = null;
  /** The post was pressed this frame: the step arms the test (after any jump this step drops what ran before it). */
  private pressed = false;
  /** The days behind the chart, read live from the run's runner block and flags. */
  private readonly history: RunnerHistory;
  /** Per zone, its landmarks' cells. */
  private readonly landmarks: readonly (readonly number[])[];
  private readonly rotas = new Map<number, Rota>();
  /** The routes of the last ROUTE_DAYS_KEPT days, by day. */
  private readonly routeDays = new Map<number, DayRoutes>();
  /** The runners resting on a day (alive, but off its rota), worked out once for that day's rota. */
  private resting: { rota: Rota; ids: readonly RunnerId[] } | null = null;
  private plan: RunPlan | null = null;
  private line: KeptLine | null = null;
  /** The charted map from stage 1 (never own sight itself), and the own-sight version and chart it was made from. */
  private readonly kept = new MapMemory();
  private keptVersion = -1;
  private keptChart: Int32Array | null = null;
  private board: KeptBoard | null = null;
  /** The day of the last step: a step on another day is that day's first. */
  private stepDay = 0;
  /** This step's toasts so far, told as one at its end. */
  private readonly toasts: string[] = [];
  /** Whether the player sprinted since the start line, in the test armed or under way. */
  private sprinted = false;
  /** The last test's reason for failing in short, which the run line holds until a re-arm or a walk away from the course. */
  private failed: string | null = null;
  /** The run line made for a test under way: the tenths of a second and the pairs of posts it was made for. */
  private clockLine: { tenths: number; flags: number; text: string } | null = null;

  constructor(private readonly host: RunnerHost) {
    this.props = runnerProps();
    host.scene.add(this.props);
    this.history = historyOf(host.runner, host.people);
    this.landmarks = SECTORS.map((_, z) => host.world.landmarks.filter((l) => l.zone === z).map((l) => l.cell));
    const sim = host.crowd.sim;
    sim.absent = (id, day, cs) => absentAt(host.people, id, day, cs) || this.restingAt(id, day, cs);
    sim.mazePose = (id, day, cs) => {
      const route = this.routeOf(id, day);
      return route && mazePoseAt(route, cs);
    };
  }

  /**
   * Day `day`'s rota, memoised by day: who can run is read from the history (alive, and not kept out the dusk before),
   * and the player runs from the day after the pass. Each of those is settled before its day begins (a death or a
   * keep-out counts from the next day), so today's rota and every one before it stand. The coming day's, asked for by
   * its dawn, is worked out again on that day's first step, which hands back the same rota when nothing changed.
   */
  rotaOn(day: number): Rota {
    let rota = this.rotas.get(day);
    if (!rota) {
      if (this.rotas.size >= ROTAS_KEPT) this.rotas.clear();
      rota = rotaOfDay(this.host.world, this.history, day);
      this.rotas.set(day, rota);
    }
    return rota;
  }

  /**
   * What the map knows at `tp`: its stage (people/runner mapStage); the cells it holds, own sight alone before stage 1
   * and from it the runners' chart laid over own sight (core/chartMemory), kept in one memory that is worked out again
   * only when own sight or the chart moves, so a result kept from it holds between changes; and the Chart House board's
   * view, with the nights ahead only from stage 2 and the zones charted at the last dusk, the same view until one of
   * those changes.
   */
  knowledge(tp: TimePoint): RunnerKnowledge {
    const { betaMap, runner, run } = this.host;
    const stage = betaMap ? (run.coreDoorOpen ? 3 : tp.day >= 2 || runner.forecast > 0 ? 2 : 1) : mapStage(runner, run.coreDoorOpen);
    // The beta's sleepers cannot chart the maze. Only reveal corridors the player has walked or seen.
    return { stage, memory: betaMap || stage === 0 ? this.host.memory : this.charted(tp), board: this.boardAt(tp, stage) };
  }

  anchors(tp: TimePoint): readonly UseAnchor[] {
    if (!this.offered(tp)) return BOARD_ONLY;
    return BOARD_AND_POST[this.host.runner.passedOn !== null ? 'again' : 'first'];
  }

  /** The Chart House board: read now (onBoard). The post: the test is armed on this frame's step. */
  use(t: Interaction, f: StepFrame): boolean {
    if (t.kind === 'chartBoard') {
      this.onBoard(this.knowledge(f.tp).board);
      return true;
    }
    if (t.kind !== 'runnerTest') return false;
    this.pressed = true;
    return true;
  }

  step(f: StepFrame): void {
    const p = f.player;
    if (f.tp.day !== this.stepDay) {
      // The day's first step: its rota is settled now the day has begun, and a dawn slept through, a load or a jump
      // brings what that dawn's work would have.
      this.stepDay = f.tp.day;
      this.rotas.delete(f.tp.day);
      this.dawnWork(f.tp.day);
    }
    if (f.jumped) {
      this.slams.reset();
      this.drop(f);
    }
    const slam = f.sprintImpact ?? this.slams.step(p.x, p.z, p.noisy, f.dt);
    if (slam) {
      const cell = worldToCell(p.x, p.z);
      this.onSlam(cell >= 0 && isYard(cell));
    }
    if (!testOpen(f.tp.day, f.tp.phase)) {
      this.drop(f); // the day is over
      this.failed = null;
    }
    if (this.pressed) this.arm(f);
    else if (this.test) this.feed(this.test, slam, f);
    if (this.failed !== null && awayFromCourse(p)) this.failed = null;
    this.host.setRunLine(this.test ? this.testLine(this.test) : this.failed ?? this.dayLine(f.tp));
    this.tell();
  }

  /** Dusk (the clock's own): a run done that day, with the player home in the Yard, is marked by Pell, for duty trust. */
  onClock(e: ClockEvent): void {
    if (e.type !== 'phase' || e.phase !== 'dusk') return;
    const plan = this.planOn(e.day), p = this.host.player, cell = worldToCell(p.x, p.z);
    if (plan === null || this.seenOn(plan, e.day) < plan.needed || cell < 0 || !isYard(cell)) return;
    const change = applyTrust(this.host.people, 'pell', 'duty', e.day);
    this.say([RUN_MARKED, ...specialNews([change])].join(' '));
  }

  /**
   * The dawn that ends `cycle` does the work of the day it begins, before the dawn's save, and makes that day's routes,
   * so their cost falls at the dawn (under the black after a sleep) and not in play.
   */
  onDawn(cycle: number): void {
    this.dawnWork(cycle + 1);
    for (const id of NPC_RUNNERS) this.routeOf(id, cycle + 1);
  }

  dispose(): void {
    this.test = null;
    this.toasts.length = 0;
    this.host.setRunLine(null);
    // Out of the scene first, so the scene's own disposal never meets the props' freed buffers.
    this.props.removeFromParent();
    disposeObjects(this.props);
  }

  /** The work of day `day`'s start: Pell hands over her forecast once it is due (pellForecastDue). */
  private dawnWork(day: number): void {
    if (this.host.betaMap && day >= 2 && this.host.runner.forecast < CONFIG.MAP.forecast.pell) {
      grantForecast(this.host.runner, 'pell');
      if (day === 2) this.say('Pell · Check the Schedule. Hatched paths may have changed. Pin a destination on the map.');
      return;
    }
    const { runner, people } = this.host;
    if (!pellForecastDue(runner, people, day)) return;
    grantForecast(runner, 'pell');
    this.say(PELL_FORECAST);
  }

  /**
   * Whether `id` is a runner resting at `cs` into `day` after a night out: alive, but not able to run by the rota's own
   * rule (historyOf aliveOn), and so still out of the base, being walked home, until the runners are due back.
   */
  private restingAt(id: NpcId, day: number, cs: number): boolean {
    return cs < CONFIG.RUNNERS.back && isRunner(id) && this.restingOn(day).includes(id);
  }

  /** The runners resting on `day`: alive at its start, but not able to run it (historyOf), so off its rota. */
  private restingOn(day: number): readonly RunnerId[] {
    const rota = this.rotaOn(day);
    if (this.resting?.rota !== rota) {
      const ids = NPC_RUNNERS.filter((id) => aliveOn(this.host.people, id, day) && !this.history.aliveOn(id, day));
      this.resting = { rota, ids };
    }
    return this.resting.ids;
  }

  /** `id`'s route through their zone on `day`, made once for the day's rota; null for anyone not on it. */
  private routeOf(id: NpcId, day: number): MazeRoute | null {
    if (!isRunner(id)) return null;
    const d = this.routesOn(day);
    let route = d.routes.get(id);
    if (route === undefined) {
      const zone = zoneOf(d.rota, id);
      if (zone === null) route = null;
      else {
        d.walls ??= wallsAt(this.host.world, { day, phase: 'day', t: ROUTE_T }, this.host.run);
        route = runnerRoute(d.walls, this.host.world, id, zone);
      }
      d.routes.set(id, route);
    }
    return route;
  }

  /** `day`'s routes so far, started afresh for a rota they were not made for; the last ROUTE_DAYS_KEPT days are kept. */
  private routesOn(day: number): DayRoutes {
    const rota = this.rotaOn(day);
    let d = this.routeDays.get(day);
    if (!d || d.rota !== rota) {
      d = { rota, walls: null, routes: new Map() };
      this.routeDays.delete(day);
      if (this.routeDays.size >= ROUTE_DAYS_KEPT) this.routeDays.delete(this.routeDays.keys().next().value!);
      this.routeDays.set(day, d);
    }
    return d;
  }

  /** The charted map at `tp`, worked out again into `kept` only when own sight or the chart has moved. */
  private charted(tp: TimePoint): MapMemory {
    const own = this.host.memory, chart = chartIndexes(this.host.world, tp, this.history);
    if (own.version !== this.keptVersion || !sameChart(chart, this.keptChart)) {
      chartedMemory(this.host.world, own, chart, this.kept);
      this.keptVersion = own.version;
      this.keptChart = chart;
    }
    return this.kept;
  }

  /** The board's view at `tp` at map stage `stage`: the last one handed out while nothing it shows has changed. */
  private boardAt(tp: TimePoint, stage: MapStage): BoardView {
    const rota = this.rotaOn(tp.day), forecast = stage >= 2 ? this.host.runner.forecast : 0;
    const night = nextNight(tp), chartedDay = lastDusk(tp), zones = chartedDay === 0 ? null : this.homeZones(chartedDay);
    const b = this.board;
    if (b && b.night === night && b.rota === rota && b.forecast === forecast && b.chartedDay === chartedDay && sameZones(b.zones, zones)) {
      return b.view;
    }
    const view = boardView(this.host.world, tp, rota, forecast, zones && { day: chartedDay, zones });
    this.board = { view, night, rota, forecast, chartedDay, zones };
    return view;
  }

  /** The zones of `day`'s NPC runners who came home at its dusk, ascending: the ones charted then. */
  private homeZones(day: number): number[] {
    return this.rotaOn(day).entries
      .filter((e) => e.who !== 'player' && this.history.homeAtDusk(e.who, day)).map((e) => e.zone).sort((a, b) => a - b);
  }

  /** The player's run on `day`, or null on a day they do not run: the last plan while its rota and status hold. */
  private planOn(day: number): RunPlan | null {
    const status = runnerStatusOn(this.host.runner, day);
    if (status === 'none') return null;
    const rota = this.rotaOn(day), p = this.plan;
    if (p !== null && p.rota === rota && p.status === status) return p;
    const zone = zoneOf(rota, 'player');
    if (zone === null) return null;
    const withMara = status === 'first' && zoneOf(rota, 'mara') === zone;
    return (this.plan = { rota, status, zone, withMara, needed: LANDMARKS_NEEDED[status], cells: this.landmarks[zone] });
  }

  /** The plan's landmarks seen with the player's own eyes on `day` (own sight only, P3-PF13), up to what it needs. */
  private seenOn(plan: RunPlan, day: number): number {
    const since = (day - 1) * WAVES, seen = this.host.memory.seen;
    let count = 0;
    for (const c of plan.cells) if (seen[c] >= since) count++;
    return Math.min(count, plan.needed);
  }

  /**
   * The run line with no test running, by day and at dusk (as the duty line it stands in for): on a runner day
   * `Run: zone C · landmarks 1/3` (`Run: zone A · landmarks 0/1` on the first; `… with Mara …` when she ran it with
 * the player, which in the beta she never does), then `Run done`. It is made
   * again only when the plan or the landmarks seen change.
   */
  private dayLine(tp: TimePoint): string | null {
    if (tp.phase !== 'day' && tp.phase !== 'dusk') return null;
    const plan = this.planOn(tp.day);
    if (plan === null) return null;
    const seen = this.seenOn(plan, tp.day), l = this.line;
    if (l !== null && l.plan === plan && l.seen === seen) return l.text;
    const text = seen >= plan.needed ? 'Run done'
      : plan.withMara ? `Run: zone ${zoneLetter(plan.zone)} with Mara · landmarks ${seen}/${plan.needed}`
      : `Run: zone ${zoneLetter(plan.zone)} · landmarks ${seen}/${plan.needed}`;
    this.line = { plan, seen, text };
    return text;
  }

  /** A toast of this step's, told with the others at its end. */
  private say(text: string): void {
    this.toasts.push(text);
  }

  /** This step's toasts, as one (GameUi joins the toasts of a frame, but one toast says it all). */
  private tell(): void {
    if (this.toasts.length === 0) return;
    this.host.notify(this.toasts.join(' '));
    this.toasts.length = 0;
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
    this.sprinted = false;
    this.failed = null;
    this.clockLine = null;
    this.say(RULES);
  }

  /** One step of the running test. */
  private feed(run: TestRun, slam: boolean, f: StepFrame): void {
    const e = run.step(f.player.x, f.player.z, slam, f.dt);
    if (run.over) this.test = null;
    if (run.started && f.player.noisy) this.sprinted = true;
    if (e) this.heard(e, f, run);
  }

  /** The run line of a test armed (the rule, in short) or under way (its seconds and posts, made again only when they change). */
  private testLine(run: TestRun): string {
    if (!run.started) return ARMED_LINE;
    const tenthsRun = tenths(run.seconds), k = this.clockLine;
    if (k !== null && k.tenths === tenthsRun && k.flags === run.flags) return k.text;
    const text = runLine(tenthsRun, run.flags);
    this.clockLine = { tenths: tenthsRun, flags: run.flags, text };
    return text;
  }

  /** Ends a test that is still running, saying so; a test already over (a pass) is left be. */
  private drop(f: StepFrame): void {
    const run = this.test;
    if (!run) return;
    this.test = null;
    if (!run.over) this.heard(run.drop(), f, run);
  }

  /** An event of the test: a pass makes a runner of the player; each says what it is, and onTestResult hears it. */
  private heard(e: TestEvent, f: StepFrame, run: TestRun): void {
    if (e.kind === 'pass') this.passed(e.seconds, f.tp.day);
    else {
      const ran: RunFacts = { started: run.started, sprinted: this.sprinted };
      const text = eventText(e, f.player.winded, ran);
      if (text !== null) this.say(text);
      this.failed = failLine(e, f.player.winded, ran);
    }
    if (e.kind === 'flag' || e.kind === 'pass') this.host.audio.pickup();
    this.onTestResult(e);
  }

  /** A pass on `day`: the first makes a runner of the player and gives the map; a rerun says when it is the best yet. */
  private passed(seconds: number, day: number): void {
    const r = this.host.runner, first = r.passedOn === null, best = r.best !== null && seconds < r.best;
    becomeRunner(r, day, seconds);
    const time = `${hundredths(seconds, false)} s.`;
    if (first) this.say(`${time} You're a wayfinder from tomorrow. The wayfinders' map is yours.`);
    else this.say(best ? `${time} Your best yet.` : time);
  }
}
