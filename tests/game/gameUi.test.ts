import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { MapMemory } from '../../src/core/mapMemory';
import { newRun } from '../../src/core/rules';
import { CELL_COUNT, cellCenter, edgeCells, edgeCenter } from '../../src/core/grid';
import { isYard } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { nextNight } from '../../src/core/schedule';
import { createWorld } from '../../src/core/world';
import { EMPTY_BOARD, GameUi, useText, walkedOffDutyBoard, type MapKnowledge, type UiRun } from '../../src/game/gameUi';
import { EMPTY_DUTY_BOARD } from '../../src/story/dutyBoard';
import { whereText, type DutyGuideView, type Guide } from '../../src/game/guide';
import { guidePath } from '../../src/game/guidePath';
import { newPlayer } from '../../src/game/player';
import type { StoryHud } from '../../src/story/beat';
import { BURROW_ORIGIN } from '../../src/story/burrow';
import { newDev } from '../../src/story/devlog';
import { newLiftRun } from '../../src/story/lift';
import { patchLine } from '../../src/story/patches';
import { LIFT_UI, LIFT_TOAST } from '../../src/story/script/s18lift';
import { HUSK_OWNERS, rescuedFlag } from '../../src/people/husks';
import { EMPTY_TAB, missionBoard, pinLine, pinnedCard, pinTarget } from '../../src/story/missionBoard';
import { MISSION_IDS, mission } from '../../src/story/ids';
import { stationSpot } from '../../src/people/duties';
import { TASKS, type StepAt } from '../../src/people/tasks';
import type { GuidePoint } from '../../src/render/guideTrail';
import { boardView, type BoardView } from '../../src/people/board';
import { movedLastNight, rotaFor } from '../../src/people/rota';
import { livePeople, newPeople, setFlag } from '../../src/people/state';
import { CHART_BOARD } from '../../src/people/runnerPlaces';
import { DUTY_BOARD_FACE, dutyBoardWords, type DutyBoardWords } from '../../src/people/dutyBoard';
import { CONFIG } from '../../src/config';
import { boardLines } from '../../src/ui/chartBoard';
import { miniView, sketchMap, type SketchArgs } from '../../src/ui/mapSketch';

// GameUi's toasts, with the panels it builds stood in for: the HUD is watched for the toast each update hands it, the
// Chart House board for what it shows and when it is put away, and the journal for when it opens.

const fakes = vi.hoisted(() => {
  class Stub {
    constructor(..._args: unknown[]) {}
  }
  /** The HUD: the toast of every update, null for none. */
  class Hud {
    static last: Hud;
    readonly toasts: (string | null)[] = [];
    /** The last update's state. */
    state: Record<string, unknown> = {};
    constructor() {
      Hud.last = this;
    }
    update(s: { toast: string | null }): void {
      this.toasts.push(s.toast);
      this.state = s;
    }
  }
  class Touch {
    setUse(): void {}
    setCrouched(): void {}
  }
  /** The task panel: no task runs, and the Today card takes it or lets it go (each call recorded). */
  class Task {
    static last: Task;
    readonly state = null;
    readonly absorbed: boolean[] = [];
    constructor() {
      Task.last = this;
    }
    absorb(on: boolean): void {
      this.absorbed.push(on);
    }
  }
  /** The Chart House board's panel: the lines it was last opened on, and how often it was opened. */
  class Board {
    isOpen = false;
    lines: readonly string[] = [];
    opened = 0;
    /** The duty board's words it was last opened on, null when it was last opened on lines. */
    duty: DutyBoardWords | null = null;
    open(lines: readonly string[]): void {
      this.isOpen = true;
      this.lines = lines;
      this.duty = null;
      this.opened++;
    }
    openDuty(w: DutyBoardWords): void {
      this.isOpen = true;
      this.duty = w;
      this.opened++;
    }
    close(): void {
      this.isOpen = false;
    }
  }
  /** The journal: open or shut, with the map's stage and board it was given. */
  class Journal {
    isOpen = false;
    tab = 'map';
    stage = 1;
    constructor() {}
    open(tab: string): void {
      this.isOpen = true;
      this.tab = tab;
    }
    openPen(): boolean {
      this.isOpen = true;
      return true;
    }
    close(): void {
      this.isOpen = false;
    }
    /** The arguments of each redraw. */
    readonly renders: unknown[][] = [];
    /** Each setGlow and render, in order: the glow it was given, or 'render'. */
    readonly calls: unknown[] = [];
    setStage(): void {}
    setBoard(): void {}
    setTouch(): void {}
    setGlow(v: unknown): void {
      this.calls.push(v);
    }
    render(...args: unknown[]): void {
      this.renders.push(args);
      this.calls.push('render');
    }
  }
  /** The mini map, which hands its tap back to the test. */
  class Mini {
    static last: Mini;
    constructor(_root: unknown, readonly tap: () => void) {
      Mini.last = this;
    }
    /** Whether it was shown by each `show`, and the args of each `render`. */
    readonly shown: boolean[] = [];
    readonly renders: SketchArgs[] = [];
    show(on: boolean): void {
      this.shown.push(on);
    }
    render(args: SketchArgs): void {
      this.renders.push(args);
    }
    setTouch(): void {}
  }
  /** The duty board's panel (ui/dutyBoard, in the mission board's place), which needs a DOM: shut. */
  class MissionBoard {
    isOpen = false;
    onPin: (id: string) => void = () => {};
    onClose: () => void = () => {};
    constructor(_root: unknown) {}
    open(): void {
      this.isOpen = true;
    }
    close(): void {
      this.isOpen = false;
    }
  }
  return { Stub, Hud, Touch, Task, Board, Journal, Mini, MissionBoard };
});

vi.mock('../../src/ui/hud', async (orig) => ({ ...(await orig<object>()), Hud: fakes.Hud }));
vi.mock('../../src/ui/touchControls', async (orig) => ({ ...(await orig<object>()), TouchSource: fakes.Touch }));
vi.mock('../../src/ui/miniMap', async (orig) => ({ ...(await orig<object>()), MiniMap: fakes.Mini }));
vi.mock('../../src/ui/taskHud', async (orig) => ({ ...(await orig<object>()), TaskHud: fakes.Task }));
vi.mock('../../src/ui/gunHud', async (orig) => ({ ...(await orig<object>()), GunHud: fakes.Stub }));
// boardLines is the real one, counted, so a test can see when the board's lines are made.
vi.mock('../../src/ui/chartBoard', async (orig) => {
  const real = await orig<typeof import('../../src/ui/chartBoard')>();
  return { ...real, ChartBoardPanel: fakes.Board, boardLines: vi.fn(real.boardLines) };
});
vi.mock('../../src/ui/journal', async (orig) => ({ ...(await orig<object>()), Journal: fakes.Journal }));
vi.mock('../../src/ui/dutyBoard', async (orig) => ({ ...(await orig<object>()), DutyBoardPanel: fakes.MissionBoard }));
vi.mock('../../src/ui/exitPanel', async (orig) => ({ ...(await orig<object>()), ExitPanel: fakes.Stub }));
vi.mock('../../src/ui/dialogue', async (orig) => ({ ...(await orig<object>()), DialoguePanel: fakes.Stub }));
vi.mock('../../src/ui/endingCard', async (orig) => ({ ...(await orig<object>()), EndingCard: fakes.Stub }));
vi.mock('../../src/ui/nameTags', async (orig) => ({ ...(await orig<object>()), NameTags: fakes.Stub }));
vi.mock('../../src/ui/overlays', async (orig) => ({ ...(await orig<object>()), PageOverlay: fakes.Stub, Fade: fakes.Stub, Blackout: fakes.Stub }));

const TP: TimePoint = { day: 1, phase: 'day', t: 10 };

/** A GameUi on a run that is only what its HUD update reads, with `extra` (the duties, the trail) over it. */
function gameUi(extra: Partial<UiRun> = {}): GameUi {
  const el = { append() {}, classList: { toggle() {} } };
  const uiRoot = { ownerDocument: { createElement: () => ({ ...el }) }, appendChild: <T>(c: T) => c };
  const run = {
    world: { code: [] }, memory: new MapMemory(), run: newRun(), people: livePeople(newPeople()),
    player: { x: 0, z: 0, yaw: 0, stamina: 1, crouched: false, sprintScale: 1 }, night: { hideMeter: () => null }, ...extra,
  } as unknown as UiRun;
  return new GameUi(uiRoot as unknown as HTMLElement, run, () => {}, () => {});
}

test('the HUD sees the sprint latch, current input mode and available wall-top range', () => {
  const player = newPlayer(0);
  const ui = gameUi({ player }), hud = fakes.Hud.last;
  ui.updateHud(TP);
  expect(hud.state).toMatchObject({ winded: false, touch: false, jumpCells: 0 });
  ui.setTouch(true);
  player.winded = true;
  ui.jumpCells = 2;
  ui.updateHud(TP);
  expect(hud.state).toMatchObject({ winded: true, touch: true, jumpCells: 2 });
});

test('a sprint folds the guide at once and waits 600 ms after the last burst to restore it', () => {
  const player = newPlayer(0);
  const ui = gameUi({ player }), hud = fakes.Hud.last;
  const compact = (sprinting: boolean, dt: number): unknown => {
    player.noisy = sprinting;
    ui.updateHud(TP, dt);
    return hud.state.compactGuide;
  };
  expect(compact(false, 0)).toBe(false);
  expect(compact(true, 0.016)).toBe(true);
  expect(compact(false, 0.5)).toBe(true);
  expect(compact(true, 0.016)).toBe(true);
  expect(compact(false, 0.59)).toBe(true);
  expect(compact(false, 0.011)).toBe(false);
});

test('toasts raised in one frame all show, joined in the order raised; the next update has none', () => {
  const ui = gameUi(), hud = fakes.Hud.last;
  ui.notify('The vault door is grinding shut.');
  ui.notify('Wayfinder trial passed (debug)');
  ui.updateHud(TP);
  expect(hud.toasts).toEqual(['The vault door is grinding shut. · Wayfinder trial passed (debug)']);
  ui.updateHud(TP);
  expect(hud.toasts.at(-1)).toBeNull();
  // One toast alone reads as itself, and the same words raised twice in a frame are said once.
  ui.notify('Page 1/6');
  ui.updateHud(TP);
  ui.notify('Sound off');
  ui.notify('Sound off');
  ui.updateHud(TP);
  expect(hud.toasts.slice(-2)).toEqual(['Page 1/6', 'Sound off']);
});

test('the Today card: the HUD gets the guide and its where line, the trail its path; a task takes the panel and the duty line', () => {
  const board = stationSpot('board', TP.day, 1, 0), pile = stationSpot('woodpile', TP.day, 1, 0);
  const spot = (at: StepAt) => stationSpot(at === 'bed' ? 'bed1' : at, TP.day, 1, 0);
  const taskRun = { stepIndex: 1, progress: 0, carrying: true };
  let view: DutyGuideView = {
    duty: 'woodcutter', label: 'Woodcutting with Bram', known: true, done: false, runDay: false, task: null, start: null, board,
  };
  const duties = { runner: { run: null as unknown }, guideView: () => view };
  const paths: (readonly GuidePoint[] | null)[] = [];
  const ui = gameUi({ player: { x: board.x, z: board.z, yaw: 0, stamina: 1, crouched: false, sprintScale: 1 }, duties, trail: { setPath: (p: readonly GuidePoint[] | null) => paths.push(p) } } as unknown as Partial<UiRun>);
  const hud = fakes.Hud.last, panel = fakes.Task.last;
  ui.duty = 'Duty: Woodcutting with Bram';
  const guide = () => hud.state.guide as Guide;

  // The duty known and nothing of it to start: the missions' turn, and the duty line stays under the card.
  ui.updateHud(TP, 0.016);
  expect([guide().source, hud.state.duty, panel.absorbed.at(-1)]).toEqual(['free', 'Duty: Woodcutting with Bram', false]);
  expect([hud.state.where, paths]).toEqual([null, []]); // no place: no trail, nothing to put away

  // A task: the card takes the panel and the duty line; the where line and the trail lead to where the logs go.
  duties.runner.run = taskRun;
  view = { ...view, task: { def: TASKS['wood.fell'], title: 'Woodcutting with Bram', ...taskRun, target: 2, spot, repair: 'the repair' } };
  ui.updateHud(TP, 0.016);
  expect([guide().source, guide().target?.label, hud.state.duty, panel.absorbed.at(-1)]).toEqual(['task', 'woodpile', null, true]);
  expect(hud.state.where).toMatch(/^[↑↗→↘↓↙←↖] woodpile · \d+ m$/);
  expect(paths).toHaveLength(1);
  expect(paths[0]![0]).toEqual({ x: board.x, z: board.z });
  expect(paths[0]!.at(-1)).toEqual(pile);
  // The next frames: the same guide, no path laid again (the same target and cell).
  const first = guide();
  ui.updateHud(TP, 0.016);
  ui.updateHud(TP, 0.016);
  expect([guide(), paths.length]).toEqual([first, 1]);
  // A count lands: the card at once, not on its next tick.
  taskRun.progress = 1;
  view = { ...view, task: { ...view.task!, progress: 1 } };
  ui.updateHud(TP, 0.016);
  expect(guide().steps[1].count).toBe('1 / 2');

  // The task done and the duty with it: no place, so the trail is put away, and the panel let go.
  duties.runner.run = null;
  view = { ...view, task: null, done: true };
  ui.updateHud(TP, 0.016);
  expect([guide().source, paths.at(-1), panel.absorbed.at(-1), hud.state.duty]).toEqual(['free', null, false, 'Duty: Woodcutting with Bram']);
});

test("BS-9: while the story holds the night or the gates the card offers no run or duty, nor is the line shown under it; with nothing to say it is put away", () => {
  const tp: TimePoint = { day: 41, phase: 'dusk', t: 10 };
  const people = livePeople(newPeople());
  const view: DutyGuideView = { duty: null, label: null, known: false, done: false, runDay: true, task: null, start: null, board: stationSpot('board', tp.day, 1, 0) };
  const state = newRun();
  const ui = gameUi({ people, run: state, duties: { runner: { run: null }, guideView: () => view } } as unknown as Partial<UiRun>), hud = fakes.Hud.last;
  ui.runLine = 'Run: zone E · landmarks 0/3';
  ui.duty = 'Duty: Woodcutting with Bram';
  // A run day, by day: the card is the run's, so the line is not said twice.
  const day: TimePoint = { day: 41, phase: 'day', t: 100 };
  ui.updateHud(day, 0.016);
  expect([(hud.state.guide as Guide).source, hud.state.duty]).toEqual(['run', null]);
  // At its dusk the gates are closing and the card is the evening's (SM2-2); the run's count is the chip under it.
  ui.updateHud(tp, 1);
  expect([(hud.state.guide as Guide).source, hud.state.duty]).toEqual(['free', 'Run: zone E · landmarks 0/3']);
  // The story holds the night (the exit night's stand, the gun's line, below the roots), no mission open: no card, and
  // the run's line does not come back as the chip under where the card was.
  ui.clockHeld = true;
  ui.updateHud(tp, 1);
  expect([hud.state.guide, hud.state.duty, hud.state.where]).toEqual([null, null, null]);
  // The gates held (the walk): the same.
  ui.clockHeld = false;
  state.gatesHeld = true;
  ui.updateHud(tp, 1);
  expect([hud.state.guide, hud.state.duty]).toEqual([null, null]);
  // The stand, its mission open: the card is Twenty bullets, and still no run line.
  for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('final') + 1)) setFlag(people, mission(id), 1);
  ui.updateHud(tp, 1);
  expect([(hud.state.guide as Guide).source, (hud.state.guide as Guide).title, hud.state.duty]).toEqual(['mission', 'Twenty bullets', null]);
  // Let go (a reload to the dawn before): the day is the day's again.
  state.gatesHeld = false;
  ui.updateHud(day, 1);
  expect([(hud.state.guide as Guide).source, hud.state.duty]).toEqual(['run', null]);
});

test("the story taking or letting go of the night turns the card on that very frame, not a guide tick later (the final browser pass, SM2-1)", () => {
  const tp: TimePoint = { day: 41, phase: 'day', t: 100 };
  const people = livePeople(newPeople());
  const view: DutyGuideView = { duty: null, label: null, known: false, done: false, runDay: true, task: null, start: null, board: stationSpot('board', tp.day, 1, 0) };
  const state = newRun();
  const ui = gameUi({ people, run: state, duties: { runner: { run: null }, guideView: () => view } } as unknown as Partial<UiRun>), hud = fakes.Hud.last;
  ui.runLine = 'Run: zone A · landmarks 0/3';
  for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('council') + 1)) setFlag(people, mission(id), 1);
  ui.updateHud(tp, 0.016);
  expect((hud.state.guide as Guide).source).toBe('run');
  // The story takes the gates (the stolen gun's line by day, as the exit night does at its dusk): one frame later the
  // card is the mission's, with no run on it.
  state.gatesHeld = true;
  ui.updateHud(tp, 0.016);
  expect([(hud.state.guide as Guide).source, (hud.state.guide as Guide).title]).toEqual(['mission', 'The exit']);
  // The stand: the clock is held and the gates let go in one step, and the card stays the story's.
  state.gatesHeld = false;
  ui.clockHeld = true;
  ui.updateHud(tp, 0.016);
  expect((hud.state.guide as Guide).source).toBe('mission');
  // Let go: the run's card is back on that frame too.
  ui.clockHeld = false;
  ui.updateHud(tp, 0.016);
  expect((hud.state.guide as Guide).source).toBe('run');
});

/**
 * A GameUi on a real world with the trail's paths recorded, for the trail in the maze: the player in the maze cell just
 * outside the north gate (`out`), the Yard's cell just inside it (`inside`), today's duty not yet read (its board the
 * card's place, in the Yard), and the walls as the map ticks work them out.
 */
function trailUi() {
  const el = { append() {}, classList: { toggle() {} } };
  const uiRoot = { ownerDocument: { createElement: () => ({ ...el }) }, appendChild: <T>(c: T) => c };
  const gate = WORLD.base.gateEdges.N, [a, b] = edgeCells(gate);
  const out = cellCenter(isYard(a) ? b : a), inside = cellCenter(isYard(a) ? a : b);
  const board = stationSpot('board', TP.day, 1, 0);
  const view: DutyGuideView = { duty: 'woodcutter', label: 'Woodcutting with Bram', known: false, done: false, runDay: false, task: null, start: null, board };
  const paths: (readonly GuidePoint[] | null)[] = [];
  const player = { x: out.x, z: out.z, yaw: 0, stamina: 1, crouched: false, sprintScale: 1 };
  const state = newRun();
  const run = {
    world: WORLD, memory: new MapMemory(), run: state, people: livePeople(newPeople()), player,
    night: { hideMeter: () => null, setWalls() {}, lanternOn: false, hiddenIn: -1 },
    duties: { runner: { run: null }, guideView: () => view },
    trail: { setPath: (p: readonly GuidePoint[] | null) => void paths.push(p) },
  } as unknown as UiRun;
  const ui = new GameUi(uiRoot as unknown as HTMLElement, run, () => {}, () => {});
  return { ui, hud: fakes.Hud.last, paths, player, state, gate, out, inside, board, night: run.night, people: run.people };
}

/** The story's lines with an objective and its place `at`, named `label`. */
const storyAt = (at: { x: number; z: number }, label: string): StoryHud => ({ objective: 'Find Mara at her gate.', meter: null, items: null, target: { x: at.x, z: at.z, label } });

test("out in the maze a Yard target gets the card's arrow and its distance as the crow flies, and no trail; the story's place gets one (guide review M5)", () => {
  const { ui, hud, paths, player, out, inside, board } = trailUi();
  ui.stepMap(0.3, TP); // the day's walls: the gates open, a way in for the trail
  ui.updateHud(TP, 0.6);
  const guide = hud.state.guide as Guide;
  expect([guide.source, guide.target?.label]).toEqual(['duty', 'duty board']);
  expect(guidePath(player, board, wallsAt(WORLD, TP, newRun()))).not.toBeNull(); // a way there there would be
  expect(paths).toEqual([]); // but none is laid
  expect(hud.state.where).toBe(whereText(guide.target!, player, player.yaw)); // as the crow flies
  // Back in the Yard, the same place: the trail leads, along the walk graph.
  Object.assign(player, inside);
  ui.updateHud(TP, 0.6);
  expect(paths).toHaveLength(1);
  expect(paths[0]!.at(-1)).toEqual({ x: board.x, z: board.z });
  // Out again: put away, the card's place still shown.
  Object.assign(player, out);
  ui.updateHud(TP, 0.6);
  expect(paths.at(-1)).toBeNull();
  expect(hud.state.where).toMatch(/^[↑↗→↘↓↙←↖] duty board · \d+ m$/);
  // A place the story names that stands in the Yard (someone just inside the gate): from the maze, no trail either, for
  // the route to it would show unexplored cells (guide review 2, M5); the card still points there.
  ui.storyView = { hud: storyAt(inside, 'Mara'), board: EMPTY_BOARD, missions: EMPTY_TAB, overheard: [] };
  ui.updateHud(TP, 0.6);
  expect((hud.state.guide as Guide).source).toBe('story');
  expect(paths).toHaveLength(2);
  expect(hud.state.where).toMatch(/^[↑↗→↘↓↙←↖] Mara · (\d+ m|here)$/);
  // A place the story names out in the maze: the trail leads there from the maze.
  const there = { x: out.x + 1.5, z: out.z };
  ui.storyView = { hud: storyAt(there, 'Ivo'), board: EMPTY_BOARD, missions: EMPTY_TAB, overheard: [] };
  ui.updateHud(TP, 0.6);
  expect(paths).toHaveLength(3);
  expect([paths[2]![0], paths[2]!.at(-1)]).toEqual([{ x: out.x, z: out.z }, there]);
});

test("in `_cut/` the card keeps its place but no where line points up to it across the world's plan (the endings play-test's `duty board · 990 m`)", () => {
  const { ui, hud, player, out } = trailUi();
  ui.stepMap(0.3, TP);
  Object.assign(player, { x: BURROW_ORIGIN.x, z: BURROW_ORIGIN.z - 10 }); // below, a kilometre west of the maze in plan
  ui.updateHud(TP, 0.6);
  const guide = hud.state.guide as Guide;
  expect([guide.source, guide.target?.label]).toEqual(['duty', 'duty board']);
  expect(hud.state.where).toBeNull();
  // A place the story names below, the player below too: pointed at as ever.
  const near = { x: BURROW_ORIGIN.x + 3, z: BURROW_ORIGIN.z - 14 };
  ui.storyView = { hud: storyAt(near, 'the console'), board: EMPTY_BOARD, missions: EMPTY_TAB, overheard: [] };
  ui.updateHud(TP, 0.6);
  expect(hud.state.where).toMatch(/^[↑↗→↘↓↙←↖] the console · (\d+ m|here)$/);
  // That place below, the player back up in the maze: no line down to it either.
  Object.assign(player, out);
  ui.updateHud(TP, 0.6);
  expect(hud.state.where).toBeNull();
});

function undergroundUi() {
  const context = trailUi();
  const { ui, hud, player } = context;
  const lift = newLiftRun(), dev = newDev();
  lift.motion.at = 'bottom';
  ui.beta = { todo: () => null, inGrey: () => false, pageSeven: () => false, underground: () => ({ lift, dev, extra: [] }) };
  Object.assign(player, BURROW_ORIGIN);
  const guide = (tp = TP, dt = 0): Guide => {
    ui.updateHud(tp, dt);
    return hud.state.guide as Guide;
  };
  return { ...context, guide, lift, dev };
}

test('a beta descent replaces the surface task and its trail immediately, and restores the surface guide on return', () => {
  const { ui, player, inside, paths, guide, hud, night } = undergroundUi();
  Object.assign(player, inside);
  ui.stepMap(0.3, TP);
  expect(guide().source).toBe('duty');
  expect(paths.at(-1)).toBeTruthy();
  Object.assign(player, BURROW_ORIGIN);
  ui.duty = 'Woodcutting with Bram';
  night.lanternOn = true;
  const below = guide();
  expect(below).toMatchObject({ label: 'Now', title: 'People are asleep', target: null });
  expect(below.steps.map(s => s.text)).toEqual(['Press C to crouch.', 'Press F to turn off your lantern.', 'Read the bed plates', 'Press E in the lift to go up.']);
  expect(hud.state).toMatchObject({ pin: null, where: null, duty: null, task: null });
  expect(paths.at(-1)).toBeNull();
  expect(guide()).toBe(below);
  player.crouched = true;
  night.lanternOn = false;
  expect(guide().steps.map(s => s.text)).toEqual(['Read the bed plates', 'Press E in the lift to go up.']);
  Object.assign(player, inside);
  expect(guide().source).toBe('duty');
});

test('the first stir overrides the normal hint, even between guide ticks, until the oil meter returns', () => {
  const { ui, guide, night } = undergroundUi();
  night.lanternOn = true;
  ui.setTouch(true);
  expect(guide().steps.map(s => s.text)).toEqual(['Tap Crouch.', 'Tap Lantern to turn it off.', 'Read the bed plates', 'Tap ↑ in the lift to go up.']);
  const meter = { label: 'Stirring', value: 0.01 };
  ui.storyView = { hud: { objective: null, meter, items: null }, board: EMPTY_BOARD, missions: EMPTY_TAB, overheard: [] };
  expect(guide().steps.map(s => s.text)).toEqual(['Stop. Tap Lantern to turn it off.', 'Stay still until the meter empties.']);
  ui.setTouch(false);
  expect(guide().steps[0].text).toBe('Stop. Press F to turn off your lantern.');
  night.lanternOn = false;
  expect(guide().steps).toEqual([{ text: 'Stay still until the meter empties.', state: 'now' }]);
  meter.label = 'Oil';
  expect(guide().title).toBe('People are asleep');
});

test('the rollback caption never shares the screen with a hint that everyone is still asleep', () => {
  const { ui, guide } = undergroundUi();
  expect(guide().title).toBe('People are asleep');
  Object.assign(ui.blackout, { active: true });
  expect(guide()).toBeNull();
});

test('sleepers are away by night except night seven, and rescued or following people leave their beds empty', () => {
  const { guide, people, lift } = undergroundUi();
  const night = { ...TP, phase: 'night' as const };
  expect(guide(night).title).toBe('Read the bed plates');
  expect(guide({ ...night, day: 7 }).title).toBe('People are asleep');
  for (const owner of HUSK_OWNERS.slice(1)) setFlag(people, rescuedFlag(owner), 1);
  lift.followers.push(HUSK_OWNERS[0]);
  expect(guide().title).toBe('Read the bed plates');
});

test('a missing button or a closed shaft never offers a blocked use. Only the button affects the ride', () => {
  const { ui, guide, hud, dev, lift } = undergroundUi();
  dev.notes.push({ day: 1, build: 1, lines: [patchLine('patch.lid', {}, { rule: 'P15' })] });
  ui.use = { kind: 'story', use: 'shaftClimb', ...LIFT_UI.shaft };
  expect(guide().steps.at(-1)?.text).toBe('Press E in the lift to go up.');
  expect(hud.state.prompt).toBe(LIFT_TOAST.lid);
  dev.notes.push({ day: 1, build: 2, lines: [patchLine('patch.button', {}, { rule: 'P14' })] });
  ui.use = { kind: 'story', use: 'liftUp', ...LIFT_UI.up };
  expect(guide().steps.at(-1)?.text).toBe('Follow the side passage to climb out.');
  expect(hud.state.prompt).toBe(LIFT_TOAST.nobutton);
  dev.tonight = { day: 1, ids: ['button'] };
  const threeAM = { ...TP, phase: 'night' as const, t: CONFIG.WAVE_TIMES[2] };
  expect(guide(threeAM).steps.at(-1)?.text).toBe('Press E in the lift to go up.');
  expect(hud.state.prompt).toBe('E  Press ↑');
  lift.riding = 'up';
  expect(guide(threeAM)).toBeNull();
});

test("the trail is laid afresh when the walls change under a player standing still, and only then (guide review M4)", () => {
  const { ui, paths, state, out, inside, player } = trailUi();
  const night: TimePoint = { day: 41, phase: 'night', t: 60 };
  // The story's place out in the maze just past the north gate, the player inside it (from the Yard the trail always
  // leads; from the maze it would not to a Yard place: review 2, M5).
  Object.assign(player, inside);
  ui.storyView = { hud: storyAt(out, 'Ivo'), board: EMPTY_BOARD, missions: EMPTY_TAB, overheard: [] };
  state.gatesHeld = true; // the gates held open: a way out through the north gate
  ui.stepMap(0.3, night);
  ui.updateHud(night, 0.6);
  expect(paths).toHaveLength(1);
  const open = wallsAt(WORLD, night, state);
  expect(open[WORLD.base.gateEdges.N]).toBe(0);
  expect(paths[0]).toEqual(guidePath({ x: inside.x, z: inside.z }, { x: out.x, z: out.z }, open));
  expect(paths[0]).toContainEqual(edgeCenter(WORLD.base.gateEdges.N)); // out through the gate
  // The next map ticks work the walls out again, as they stood: the path is not laid again.
  for (let i = 0; i < 3; i++) {
    ui.stepMap(0.3, night);
    ui.updateHud(night, 0.6);
  }
  expect(paths).toHaveLength(1);
  // The gates let go and shut across the path, the player and the target where they were: laid afresh on the new walls.
  state.gatesHeld = false;
  ui.stepMap(0.01, night);
  ui.updateHud(night, 0.6);
  expect(paths).toHaveLength(2);
  const shut = wallsAt(WORLD, night, state);
  expect(shut[WORLD.base.gateEdges.N]).toBe(1);
  expect(paths[1]).toEqual(guidePath({ x: inside.x, z: inside.z }, { x: out.x, z: out.z }, shut));
  expect(paths[1]).not.toEqual(paths[0]);
});

test("the trail's per-frame steps do their sums without Math.hypot, which makes an array of its arguments (guide review M6)", () => {
  const src = readFileSync('src/game/gameUi.ts', 'utf8');
  const from = src.indexOf('  private stepTrail('), to = src.indexOf('  /** The prompt for what the player could interact with. */');
  expect(from).toBeGreaterThan(0);
  expect(to).toBeGreaterThan(from);
  const body = src.slice(from, to).replace(/\/\/.*$/gm, '');
  for (const name of ['stepTrail(', 'whereLine(']) expect(body).toContain(name);
  expect(body).not.toMatch(/Math\.hypot\(/);
});

// The Chart House board and the journal: never both, and the board never a night stale.

const WORLD = createWorld(1);
/** The board as the run reads it: nothing ahead of the coming night. */
const boardAt = (tp: TimePoint) =>
  boardView(WORLD, tp, rotaFor(WORLD.seed, tp.day, movedLastNight(WORLD, tp.day), 'none', () => true), 0, null);

/**
 * A GameUi on a real world, with the board and the journal faked, whose map knows the board at each time (the same view
 * through a night, as the runner system's is) and holds `charted` (a runners' chart; the player's own sight is `memory`).
 */
function boardUi(charted?: MapMemory) {
  const el = { append() {}, classList: { toggle() {} } };
  const uiRoot = { ownerDocument: { createElement: () => ({ ...el }) }, appendChild: <T>(c: T) => c };
  const memory = new MapMemory();
  const views = new Map<number, BoardView>();
  const viewAt = (tp: TimePoint): BoardView => {
    const night = nextNight(tp);
    if (!views.has(night)) views.set(night, boardAt(tp));
    return views.get(night)!;
  };
  const player = { x: CHART_BOARD.x, z: CHART_BOARD.z, yaw: 0, stamina: 1, crouched: false, sprintScale: 1 };
  const run = {
    world: WORLD, memory, run: newRun(), people: livePeople(newPeople()), player,
    night: { hideMeter: () => null, setWalls() {}, lanternOn: false, hiddenIn: -1 },
    knowledge: (tp: TimePoint): MapKnowledge => ({ stage: 1, memory: charted ?? memory, board: viewAt(tp) }),
  } as unknown as UiRun;
  const ui = new GameUi(uiRoot as unknown as HTMLElement, run, () => {}, () => {});
  const board = ui.board as unknown as InstanceType<typeof fakes.Board>;
  return { ui, board, memory, player, viewAt, journal: ui.journal as unknown as InstanceType<typeof fakes.Journal>, mini: fakes.Mini.last };
}

test('the gates held mid-run reach the Husks on the very next map step, not the next timed tick (Task 16)', () => {
  const el = { append() {}, classList: { toggle() {} } };
  const uiRoot = { ownerDocument: { createElement: () => ({ ...el }) }, appendChild: <T>(c: T) => c };
  const given: Uint8Array[] = [];
  const state = newRun();
  const run = {
    world: WORLD, memory: new MapMemory(), run: state, people: livePeople(newPeople()),
    player: { x: CHART_BOARD.x, z: CHART_BOARD.z, yaw: 0, stamina: 1, crouched: false, sprintScale: 1 },
    night: { hideMeter: () => null, setWalls: (w: Uint8Array) => void given.push(w), lanternOn: false, hiddenIn: -1 },
  } as unknown as UiRun;
  const ui = new GameUi(uiRoot as unknown as HTMLElement, run, () => {}, () => {});
  const tp: TimePoint = { day: 41, phase: 'night', t: 60 };
  const gates = Object.values(WORLD.base.gateEdges);
  const gateWalls = () => gates.map((e) => given.at(-1)![e]);
  ui.stepMap(0.3, tp);
  ui.stepMap(0.01, tp); // between ticks, nothing changed: no walls worked out
  expect(given).toHaveLength(1);
  expect(gateWalls()).toEqual(gates.map(() => 1)); // shut for the night
  state.gatesHeld = true;
  ui.stepMap(0.01, tp); // the very next step, long before the next tick
  expect(given).toHaveLength(2);
  expect(gateWalls()).toEqual(gates.map(() => 0));
  ui.stepMap(0.01, tp);
  expect(given).toHaveLength(2);
  state.gatesHeld = false;
  ui.stepMap(0.01, tp);
  expect(given).toHaveLength(3);
  expect(gateWalls()).toEqual(gates.map(() => 1));
  state.edits = { open: [gates[0]], closed: [], sides: [] };
  ui.stepMap(0.01, tp);
  expect(given).toHaveLength(4);
  expect(gateWalls()[0]).toBe(0);
  state.coreDoorOpen = true;
  ui.stepMap(0.01, tp);
  expect(given).toHaveLength(5);
  expect(given.at(-1)![WORLD.base.sealed.door]).toBe(0);
});

const DUSK: TimePoint = { day: 8, phase: 'dusk', t: 5 };
const NIGHTFALL: TimePoint = { day: 8, phase: 'night', t: 1 };

test('opening the journal (Tab, M, a tap on the mini map) puts the Chart House board away; shutting it opens nothing', () => {
  const opens: [string, (ui: GameUi) => void][] = [
    ['Tab', (ui) => ui.toggleJournal()],
    ['M', (ui) => void ui.openPen()],
    ['a tap on the mini map', (ui) => {
      ui.miniMapTaps = () => true;
      fakes.Mini.last.tap();
    }],
  ];
  for (const [how, open] of opens) {
    const { ui, board, journal, viewAt } = boardUi();
    ui.openBoard(viewAt(DUSK), DUSK);
    expect(board.isOpen).toBe(true);
    open(ui);
    expect(journal.isOpen, how).toBe(true);
    expect(board.isOpen, how).toBe(false);
  }
  // Tab again shuts the journal and leaves a board read since alone.
  const { ui, board, journal, viewAt } = boardUi();
  ui.toggleJournal();
  ui.openBoard(viewAt(DUSK), DUSK);
  ui.toggleJournal();
  expect(journal.isOpen).toBe(false);
  expect(board.isOpen).toBe(true);
  // A tap the journal's rule refuses leaves the board be.
  ui.miniMapTaps = () => false;
  fakes.Mini.last.tap();
  expect(board.isOpen).toBe(true);
});

test("an open board is read afresh when its night turns over: opened at dusk, past nightfall its lines are the new night's", () => {
  const { ui, board, viewAt } = boardUi();
  ui.openBoard(viewAt(DUSK), DUSK);
  const dusk = board.lines;
  expect(dusk).toEqual(boardLines(viewAt(DUSK), DUSK, WORLD));
  ui.stepMap(0.3, DUSK);
  expect(board.opened).toBe(1); // nothing turned over: the sheet is left as it is
  ui.stepMap(0.3, NIGHTFALL);
  expect(board.isOpen).toBe(true);
  expect(board.lines).toEqual(boardLines(viewAt(NIGHTFALL), NIGHTFALL, WORLD));
  expect(board.lines).not.toEqual(dusk);
  expect(board.opened).toBe(2);
  ui.stepMap(0.3, NIGHTFALL);
  expect(board.opened).toBe(2);
  // A board put away stays away.
  board.close();
  ui.stepMap(0.3, { ...NIGHTFALL, t: 30 });
  expect(board.isOpen).toBe(false);
});

test("the board's refresh check makes no lines on a tick where nothing it shows has turned over", () => {
  const { ui, board, viewAt } = boardUi();
  const made = vi.mocked(boardLines);
  ui.openBoard(viewAt(DUSK), DUSK);
  const before = made.mock.calls.length;
  for (let i = 0; i < 5; i++) ui.stepMap(0.3, { ...DUSK, t: DUSK.t + i }); // the same view, still tonight
  expect(made.mock.calls.length).toBe(before);
  expect(board.opened).toBe(1);
  // The view turns over at nightfall: made afresh, once, then left be again.
  ui.stepMap(0.3, NIGHTFALL);
  expect(made.mock.calls.length).toBe(before + 1);
  ui.stepMap(0.3, { ...NIGHTFALL, t: 20 });
  expect(made.mock.calls.length).toBe(before + 1);
  // The same view read at a time it is no longer "tonight" is a change too: its lines drop the word.
  const same = boardUi();
  same.ui.openBoard(same.viewAt(DUSK), DUSK);
  expect(same.board.lines[0]).toContain('(tonight)');
  const view = same.viewAt(DUSK);
  (same.ui as unknown as { r: UiRun }).r.knowledge = () => ({ stage: 1, memory: new MapMemory(), board: view });
  same.ui.stepMap(0.3, NIGHTFALL);
  expect(same.board.lines[0]).not.toContain('(tonight)');
  expect(same.board.lines).toEqual(boardLines(view, NIGHTFALL, WORLD));
});

test('walking off the duty board puts it away; standing at it keeps it', () => {
  const edge = CONFIG.DUTIES.reach + 1;
  for (const a of [0, 1, 2, 3, 4, 5].map((i) => (i * Math.PI) / 3)) {
    const at = (d: number) => walkedOffDutyBoard(DUTY_BOARD_FACE.x + d * Math.cos(a), DUTY_BOARD_FACE.z + d * Math.sin(a));
    expect(at(0)).toBe(false);
    expect(at(CONFIG.DUTIES.reach)).toBe(false);
    expect(at(edge - 0.01)).toBe(false);
    expect(at(edge + 0.01)).toBe(true);
  }
});

test('the duty board opens on its words, and a walk off closes it', () => {
  const { ui, board, player } = boardUi();
  const w = dutyBoardWords(7, ['After the 21:00 build, walk into the sealed zone.'], ['Rook']);
  Object.assign(player, { x: DUTY_BOARD_FACE.x, z: DUTY_BOARD_FACE.z });
  ui.openDutyBoard(w);
  expect(board.duty).toBe(w);
  expect(board.isOpen).toBe(true);
  ui.stepMap(0.3, DUSK);
  expect(board.isOpen).toBe(true); // standing at it
  Object.assign(player, { x: DUTY_BOARD_FACE.x + 4, z: DUTY_BOARD_FACE.z });
  ui.stepMap(0.01, { ...DUSK, t: 6 });
  expect(board.isOpen).toBe(false); // 4 m off
});

test("an open duty board is never swapped for the Chart House board at the map tick (Review Focus 4)", () => {
  const { ui, board, player } = boardUi();
  const w = dutyBoardWords(7, ['After the 21:00 build, walk into the sealed zone.'], ['Rook']);
  Object.assign(player, { x: DUTY_BOARD_FACE.x, z: DUTY_BOARD_FACE.z }); // no walk-off closes it
  ui.openDutyBoard(w);
  ui.stepMap(0.3, DUSK);
  ui.stepMap(0.3, NIGHTFALL); // the Chart House board's view turns over here
  expect(board.opened).toBe(1);
  expect(board.duty).toBe(w);
  expect(board.isOpen).toBe(true);
  // The Chart House board opened after it takes its place, and is then refreshed as before.
  ui.openBoard(boardAt(DUSK), DUSK);
  expect(board.duty).toBeNull();
});

test('the mini map hides on the frame the board opens, and comes back with the next map tick once it is shut', () => {
  const { ui, board, mini, viewAt } = boardUi();
  ui.stepMap(0.3, DUSK);
  expect(mini.shown.at(-1)).toBe(true);
  ui.openBoard(viewAt(DUSK), DUSK); // E on the board, after this frame's map step
  expect(mini.shown.at(-1)).toBe(false);
  ui.stepMap(0.3, { ...DUSK, t: 6 });
  expect(mini.shown.at(-1)).toBe(false);
  ui.stepMap(0.01, { ...DUSK, t: 7 }); // between ticks it stays hidden
  expect(mini.shown.at(-1)).toBe(false);
  board.close(); // E, Esc, a walk off, a tap...
  ui.stepMap(0.01, { ...DUSK, t: 8 }); // ...and the very next map step brings it back, off its tick
  expect(mini.shown.at(-1)).toBe(true);
});

test('the mini map hides as the mission board opens, stays hidden under it, and is back on a map tick once it is shut (UI-1)', () => {
  const { ui, mini } = boardUi();
  const board = ui.missionBoard as unknown as InstanceType<typeof fakes.MissionBoard>;
  ui.stepMap(0.3, DUSK);
  expect(mini.shown.at(-1)).toBe(true);
  // E on the duty board: in touch mode the mini map takes taps and would stand over the sheet's Close.
  ui.openMissionBoard(EMPTY_DUTY_BOARD, 'Day 8 · gates closing');
  expect(board.isOpen).toBe(true);
  expect(mini.shown.at(-1)).toBe(false);
  // The board holds the run, so no map step comes under it; one that did would not bring the mini map back.
  ui.stepMap(0.3, { ...DUSK, t: 6 });
  expect(mini.shown.at(-1)).toBe(false);
  board.close(); // Close, E, Esc, Pause or a tap beside the sheet
  ui.stepMap(0.3, { ...DUSK, t: 7 });
  expect(mini.shown.at(-1)).toBe(true);
});

test('a scene hides the mini map and closes the board at once, and the mini map is back on the next tick after it (holdMap)', () => {
  const { ui, board, mini, viewAt } = boardUi();
  ui.stepMap(0.3, DUSK);
  expect(mini.shown.at(-1)).toBe(true);
  ui.holdMap(true); // a scene, the board shut: the mini map goes at once, with no map step
  expect(mini.shown.at(-1)).toBe(false);
  ui.holdMap(false);
  ui.stepMap(0.01, { ...DUSK, t: 5.5 });
  expect(mini.shown.at(-1)).toBe(true);
  ui.openBoard(viewAt(DUSK), DUSK);
  expect(board.isOpen).toBe(true);
  // A scene starts: on that frame the board is put away and the mini map hidden, with no map step between.
  ui.holdMap(true);
  expect(board.isOpen).toBe(false);
  expect(mini.shown.at(-1)).toBe(false);
  ui.holdMap(true); // said every paused frame: nothing more happens
  expect(board.isOpen).toBe(false);
  // While held, the map steps keep it hidden, on the tick and off it.
  ui.stepMap(0.3, { ...DUSK, t: 7 });
  ui.stepMap(0.01, { ...DUSK, t: 8 });
  expect(mini.shown.at(-1)).toBe(false);
  // The scene is over: the next map step shows it again.
  ui.holdMap(false);
  ui.stepMap(0.01, { ...DUSK, t: 9 });
  expect(mini.shown.at(-1)).toBe(true);
});

/** A 2D context that draws nothing and counts the 7 px squares filled. */
function squareCounter(): { g: CanvasRenderingContext2D; squares: () => number } {
  let n = 0;
  const target: Record<string | symbol, unknown> = { canvas: { width: 132, height: 132 }, fillRect: (_x: number, _y: number, w: number, h: number) => void (w === 7 && h === 7 && n++) };
  const g = new Proxy(target, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) });
  return { g: g as unknown as CanvasRenderingContext2D, squares: () => n };
}

test("the maps' vaults come from the player's own sight: a runner's chart marks none, seeing a door does (P3-X33)", () => {
  const charted = new MapMemory(new Array<number>(CELL_COUNT).fill(0)); // a stage-1 runner's chart: every zone, no sight of a door
  const { ui, journal, memory, player, mini } = boardUi(charted);
  const door = WORLD.vaults[0].door, [a] = edgeCells(door), at = cellCenter(a);
  /** The vault squares the mini map would draw, around the door, from the args it was last handed. */
  const marks = (): number => {
    const args = mini.renders.at(-1)!, ctx = squareCounter();
    sketchMap(ctx.g, args, miniView(at.x, at.z), { size: 132, dpr: 1, mini: true, sealedShown: false });
    return ctx.squares();
  };
  ui.stepMap(0.3, DUSK); // the player at the board, in the base: the door is not in sight
  expect(mini.renders.at(-1)!.own).toBe(memory);
  const far = marks();
  // Walk to the door: own sight takes it, and the vault is marked, by one square.
  Object.assign(player, { x: at.x, z: at.z });
  ui.stepMap(0.3, { ...DUSK, t: 6 });
  expect(memory.seen[a]).toBeGreaterThanOrEqual(0);
  expect(marks()).toBe(far + 1);
  // The open journal is given it too.
  journal.open('map');
  ui.stepMap(0.3, { ...DUSK, t: 7 });
  expect(journal.renders.at(-1)![7]).toBe(memory);
  // Alt+M's reveal shows the whole map, so its own is the whole map too.
  ui.toggleMapReveal();
  ui.stepMap(0.3, { ...DUSK, t: 8 });
  const [, whole, , , , , , wholeOwn] = journal.renders.at(-1)!;
  expect(wholeOwn).toBe(whole);
  expect(whole).not.toBe(memory);
  journal.close(); // the mini map is back, and it is given the same
  ui.stepMap(0.3, { ...DUSK, t: 9 });
  const reveal = mini.renders.at(-1)!;
  expect(reveal.own).toBe(reveal.memory);
  expect(reveal.memory).not.toBe(memory);
});

test("the HUD pin (stage 2, Task 9): the pinned card's line and where it is, hidden while the Today card speaks for that mission", () => {
  const tp: TimePoint = { day: 5, phase: 'day', t: 10 };
  const people = livePeople(newPeople());
  const player = { x: 0, z: 0, yaw: 0, stamina: 1, crouched: false, sprintScale: 1 };
  const view: DutyGuideView = {
    duty: 'woodcutter', label: 'Woodcutting with Bram', known: false, done: false, runDay: false, task: null, start: null,
    board: stationSpot('board', tp.day, 1, 0),
  };
  const duties = { runner: { run: null }, guideView: () => view };
  const ui = gameUi({ people, player, duties } as unknown as Partial<UiRun>), hud = fakes.Hud.last;
  const flags: Record<string, number> = {};
  for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('whisper') + 1)) flags[mission(id)] = 1; // ready and code open
  const board = missionBoard({ flags, day: tp.day, book: {}, warnings: [], pin: null, today: null, tonight: null });
  const card = pinnedCard(board)!;
  expect([card.id, card.at]).toEqual(['ready', 'workshop']); // the main card, pinned by default, at a base prop
  ui.storyView = { hud: null, board, missions: EMPTY_TAB, overheard: [] };
  // The card reads the duty board: the pin shows the main card, with the where line to the workshop.
  ui.updateHud(tp, 0.016);
  expect([(hud.state.guide as Guide).source, (hud.state.guide as Guide).mission]).toEqual(['duty', null]);
  const target = pinTarget(card, null)!;
  expect(target.label).toBe('Ewan, at the workshop');
  expect(hud.state.pin).toEqual({ text: pinLine(card), where: whereText(target, player, player.yaw) });
  expect(hud.state.pin).toEqual({ text: '★★★ Get ready', where: expect.stringMatching(/^[↑↗→↘↓↙←↖] Ewan, at the workshop · \d+ m$/) });
  // The duty done and the same missions open: the card speaks for the pinned mission, so the pin hides.
  view.duty = null;
  for (const [flag, day] of Object.entries(flags)) setFlag(people, flag, day);
  ui.updateHud(tp, 1);
  expect([(hud.state.guide as Guide).source, (hud.state.guide as Guide).mission]).toEqual(['mission', 'ready']);
  expect(hud.state.pin).toBeNull();
  // Pinned elsewhere: the card follows the pin, so the pin still hides; a card on another mission shows it again.
  const code = missionBoard({ flags, day: tp.day, book: {}, warnings: [], pin: 'code', today: null, tonight: null });
  ui.storyView = { hud: null, board: code, missions: EMPTY_TAB, overheard: [] };
  ui.updateHud(tp, 0.016);
  expect([(hud.state.guide as Guide).mission, hud.state.pin]).toEqual(['code', null]);
  const mara = { x: 10, z: -60, label: 'Mara', mission: 'ready' as const };
  ui.storyView = { hud: { objective: null, meter: null, items: null, target: mara }, board: code, missions: EMPTY_TAB, overheard: [] };
  ui.updateHud(tp, 1);
  expect((hud.state.guide as Guide).mission).toBe('ready'); // the story's place for an open mission comes first
  expect(hud.state.pin).toEqual({ text: '★★★ The six glyphs', where: null }); // the glyphs have no one place
});

test("a pinned person's card (SP-6): the HUD pin's line points at the person, and the Today card keeps to the missions", () => {
  const tp: TimePoint = { day: 5, phase: 'day', t: 10 };
  const people = livePeople(newPeople());
  const player = { x: 0, z: 0, yaw: 0, stamina: 1, crouched: false, sprintScale: 1 };
  const view: DutyGuideView = {
    duty: null, label: null, known: false, done: false, runDay: false, task: null, start: null, board: stationSpot('board', tp.day, 1, 0),
  };
  const ui = gameUi({ people, player, duties: { runner: { run: null }, guideView: () => view } } as unknown as Partial<UiRun>), hud = fakes.Hud.last;
  for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('whisper') + 1)) setFlag(people, mission(id), 1); // ready and code open
  const juno = {
    id: 'story.juno', kind: 'story' as const, stars: 1, title: "Juno's story", what: 'Juno has more to tell you. Go and talk.',
    where: 'Juno, in the base', when: 'By day', who: 'Juno', reward: 'Trust', at: null,
  };
  const board = missionBoard({ flags: people.story.flags, day: tp.day, book: {}, warnings: [], people: [juno], pin: 'story.juno', today: null, tonight: null });
  expect(board.pinned).toBe('story.juno');
  // Juno about in the Yard: the pin's where line leads to her, and the Today card speaks for the first open mission.
  ui.storyView = { hud: null, board, missions: EMPTY_TAB, overheard: [], pinAt: { x: -40, z: 20, label: 'Juno' } };
  ui.updateHud(tp, 0.016);
  expect([(hud.state.guide as Guide).source, (hud.state.guide as Guide).mission]).toEqual(['mission', 'ready']);
  expect(hud.state.pin).toEqual({ text: "★ Juno's story", where: expect.stringMatching(/^[↑↗→↘↓↙←↖] Juno · \d+ m$/) });
  // Out of the Yard or asleep: the line alone.
  ui.storyView = { hud: null, board, missions: EMPTY_TAB, overheard: [], pinAt: null };
  ui.updateHud(tp, 1);
  expect(hud.state.pin).toEqual({ text: "★ Juno's story", where: null });
});

test("the glow (spec 7.2): the HUD's line while its level is up, and the same view to the mini map and, before it renders, the journal", () => {
  const { ui, journal, mini } = boardUi();
  const hud = fakes.Hud.last;
  ui.updateHud(DUSK);
  expect(hud.state.glow).toBe(false); // none set
  const glow = { level: 1, marks: [], onMap: false };
  ui.glow = glow;
  ui.updateHud(DUSK);
  expect(hud.state.glow).toBe(true);
  ui.glow = { ...glow, level: 0 };
  ui.updateHud(DUSK);
  expect(hud.state.glow).toBe(false);
  ui.glow = null;
  ui.updateHud(DUSK);
  expect(hud.state.glow).toBe(false);

  // The next map tick hands the mini map the very object.
  ui.glow = glow;
  ui.stepMap(0.3, DUSK);
  expect(mini.renders.at(-1)!.glow).toBe(glow);
  // The open journal hears it before it renders.
  journal.open('map');
  journal.calls.length = 0;
  ui.stepMap(0.3, { ...DUSK, t: 6 });
  expect(journal.calls).toEqual([glow, 'render']);
  ui.glow = null;
  journal.calls.length = 0;
  ui.stepMap(0.3, { ...DUSK, t: 7 });
  expect(journal.calls).toEqual([null, 'render']);
});

test("a breakable piece's use reads its own prompt and verb", () => {
  expect(useText({ kind: 'break', id: 'pen.gate', act: 'strike', prompt: 'Break the pen gate', verb: 'Break' }))
    .toEqual({ prompt: 'Break the pen gate', verb: 'Break' });
});

test("the truck's use reads its own prompt and verb", () => {
  expect(useText({ kind: 'truck', act: 'drive', prompt: 'Drive the truck', verb: 'Drive' })).toEqual({ prompt: 'Drive the truck', verb: 'Drive' });
});

test("a beta run (15b): no old mission pin, the night's card is the TODO, page 7 counts once printed, the grey puts the card away", () => {
  const tp: TimePoint = { day: 3, phase: 'night', t: 40 };
  const people = livePeople(newPeople());
  const player = { x: 0, z: 0, yaw: 0, stamina: 1, crouched: false, sprintScale: 1 };
  const board = stationSpot('board', tp.day, 1, 0);
  let view: DutyGuideView = { duty: null, label: null, known: false, done: false, runDay: false, task: null, start: null, board };
  const duties = { runner: { run: null }, guideView: () => view };
  const paths: (readonly GuidePoint[] | null)[] = [];
  const state = newRun();
  const ui = gameUi({ people, player, duties, run: state, trail: { setPath: (p: readonly GuidePoint[] | null) => paths.push(p) } } as unknown as Partial<UiRun>);
  const hud = fakes.Hud.last;
  const flags: Record<string, number> = {};
  for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('whisper') + 1)) flags[mission(id)] = 1;
  for (const [flag, day] of Object.entries(flags)) setFlag(people, flag, day);
  ui.storyView = { hud: null, board: missionBoard({ flags, day: tp.day, book: {}, warnings: [], pin: null, today: null, tonight: null }), missions: EMPTY_TAB, overheard: [] };
  // The old story's run, as before: by day with the duty board unread, the pinned mission shows beside the card.
  view = { ...view, duty: 'woodcutter', label: 'Woodcutting with Bram' };
  ui.updateHud({ day: 3, phase: 'day', t: 10 }, 1);
  expect(hud.state.pin).not.toBeNull();
  view = { ...view, duty: null, label: null };
  let todo: string | null = 'At night: leave the base, get seen by a Husk, run back.', grey = false, seven = false;
  ui.beta = { todo: () => todo, inGrey: () => grey, pageSeven: () => seven };
  ui.updateHud(tp, 1);
  const guide = () => hud.state.guide as Guide | null;
  expect([hud.state.pin, guide()?.source, guide()?.title, guide()?.steps[0].text]).toEqual([null, 'todo', 'TODO · day 3', todo]);
  expect([hud.state.pages, hud.state.pagesOf]).toEqual([0, 6]);
  // Every line done: no card by night (never the old bedroll line).
  todo = null;
  ui.updateHud(tp, 1);
  expect(guide()).toBeNull();
  // By day, the board until it is read, and its trail; out in the grey, no card and no trail.
  view = { ...view, duty: 'woodcutter', label: 'Woodcutting with Bram' };
  ui.updateHud({ day: 3, phase: 'day', t: 10 }, 1);
  expect([guide()?.steps[0].text, hud.state.where]).toEqual(['Read the duty board', expect.stringMatching(/duty board/)]);
  grey = true;
  ui.updateHud({ day: 3, phase: 'day', t: 10 }, 1);
  expect([guide(), hud.state.where, hud.state.duty, paths.at(-1)]).toEqual([null, null, null, null]);
  // Page 7 printed: counted, out of seven.
  seven = true;
  state.pages.fill(true);
  ui.updateHud(tp, 1);
  expect([hud.state.pages, hud.state.pagesOf]).toEqual([7, 7]);
});
