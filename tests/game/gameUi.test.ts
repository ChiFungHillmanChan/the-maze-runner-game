import { expect, test, vi } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { MapMemory } from '../../src/core/mapMemory';
import { newRun } from '../../src/core/rules';
import { createWorld } from '../../src/core/world';
import { GameUi, type MapKnowledge, type UiRun } from '../../src/game/gameUi';
import { boardView } from '../../src/people/board';
import { movedLastNight, rotaFor } from '../../src/people/rota';
import { livePeople, newPeople } from '../../src/people/state';
import { CHART_BOARD } from '../../src/people/runnerPlaces';
import { boardLines } from '../../src/ui/chartBoard';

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
    constructor() {
      Hud.last = this;
    }
    update(s: { toast: string | null }): void {
      this.toasts.push(s.toast);
    }
  }
  class Touch {
    setUse(): void {}
    setCrouched(): void {}
  }
  /** The Chart House board's panel: the lines it was last opened on, and how often it was opened. */
  class Board {
    isOpen = false;
    lines: readonly string[] = [];
    opened = 0;
    open(lines: readonly string[]): void {
      this.isOpen = true;
      this.lines = lines;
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
    setStage(): void {}
    setBoard(): void {}
    setTouch(): void {}
    render(): void {}
  }
  /** The mini map, which hands its tap back to the test. */
  class Mini {
    static last: Mini;
    constructor(_root: unknown, readonly tap: () => void) {
      Mini.last = this;
    }
    show(): void {}
    render(): void {}
    setTouch(): void {}
  }
  return { Stub, Hud, Touch, Board, Journal, Mini };
});

vi.mock('../../src/ui/hud', async (orig) => ({ ...(await orig<object>()), Hud: fakes.Hud }));
vi.mock('../../src/ui/touchControls', async (orig) => ({ ...(await orig<object>()), TouchSource: fakes.Touch }));
vi.mock('../../src/ui/miniMap', async (orig) => ({ ...(await orig<object>()), MiniMap: fakes.Mini }));
vi.mock('../../src/ui/taskHud', async (orig) => ({ ...(await orig<object>()), TaskHud: fakes.Stub }));
vi.mock('../../src/ui/chartBoard', async (orig) => ({ ...(await orig<object>()), ChartBoardPanel: fakes.Board }));
vi.mock('../../src/ui/journal', async (orig) => ({ ...(await orig<object>()), Journal: fakes.Journal }));
vi.mock('../../src/ui/exitPanel', async (orig) => ({ ...(await orig<object>()), ExitPanel: fakes.Stub }));
vi.mock('../../src/ui/dialogue', async (orig) => ({ ...(await orig<object>()), DialoguePanel: fakes.Stub }));
vi.mock('../../src/ui/overlays', async (orig) => ({ ...(await orig<object>()), PageOverlay: fakes.Stub, Fade: fakes.Stub, Blackout: fakes.Stub }));

const TP: TimePoint = { day: 1, phase: 'day', t: 10 };

/** A GameUi on a run that is only what its HUD update reads. */
function gameUi(): GameUi {
  const el = { append() {} };
  const uiRoot = { ownerDocument: { createElement: () => ({ ...el }) }, appendChild: <T>(c: T) => c };
  const run = {
    world: { code: [] }, memory: new MapMemory(), run: newRun(), people: livePeople(newPeople()),
    player: { yaw: 0, stamina: 1, crouched: false, sprintScale: 1 }, night: { hideMeter: () => null },
  } as unknown as UiRun;
  return new GameUi(uiRoot as unknown as HTMLElement, run, () => {}, () => {});
}

test('toasts raised in one frame all show, joined in the order raised; the next update has none', () => {
  const ui = gameUi(), hud = fakes.Hud.last;
  ui.notify('The vault door is grinding shut.');
  ui.notify('Runner test passed (debug)');
  ui.updateHud(TP);
  expect(hud.toasts).toEqual(['The vault door is grinding shut. · Runner test passed (debug)']);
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

// The Chart House board and the journal: never both, and the board never a night stale.

const WORLD = createWorld(1);
/** The board as the run reads it: nothing ahead of the coming night. */
const boardAt = (tp: TimePoint) =>
  boardView(WORLD, tp, rotaFor(WORLD.seed, tp.day, movedLastNight(WORLD, tp.day), 'none', () => true), 0, null);

/** A GameUi on a real world, with the board and the journal faked, whose map knows the board at each time. */
function boardUi() {
  const el = { append() {}, classList: { toggle() {} } };
  const uiRoot = { ownerDocument: { createElement: () => ({ ...el }) }, appendChild: <T>(c: T) => c };
  const memory = new MapMemory();
  const run = {
    world: WORLD, memory, run: newRun(), people: livePeople(newPeople()),
    player: { x: CHART_BOARD.x, z: CHART_BOARD.z, yaw: 0, stamina: 1, crouched: false, sprintScale: 1 },
    night: { hideMeter: () => null, setWalls() {}, lanternOn: false, hiddenIn: -1 },
    knowledge: (tp: TimePoint): MapKnowledge => ({ stage: 1, memory, board: boardAt(tp) }),
  } as unknown as UiRun;
  const ui = new GameUi(uiRoot as unknown as HTMLElement, run, () => {}, () => {});
  const board = ui.board as unknown as InstanceType<typeof fakes.Board>;
  return { ui, board, journal: ui.journal as unknown as InstanceType<typeof fakes.Journal> };
}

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
    const { ui, board, journal } = boardUi();
    ui.openBoard(boardAt(DUSK), DUSK);
    expect(board.isOpen).toBe(true);
    open(ui);
    expect(journal.isOpen, how).toBe(true);
    expect(board.isOpen, how).toBe(false);
  }
  // Tab again shuts the journal and leaves a board read since alone.
  const { ui, board, journal } = boardUi();
  ui.toggleJournal();
  ui.openBoard(boardAt(DUSK), DUSK);
  ui.toggleJournal();
  expect(journal.isOpen).toBe(false);
  expect(board.isOpen).toBe(true);
  // A tap the journal's rule refuses leaves the board be.
  ui.miniMapTaps = () => false;
  fakes.Mini.last.tap();
  expect(board.isOpen).toBe(true);
});

test("an open board is read afresh when its night turns over: opened at dusk, past nightfall its lines are the new night's", () => {
  const { ui, board } = boardUi();
  ui.openBoard(boardAt(DUSK), DUSK);
  const dusk = board.lines;
  expect(dusk).toEqual(boardLines(boardAt(DUSK), DUSK, WORLD));
  ui.stepMap(0.3, DUSK);
  expect(board.opened).toBe(1); // nothing turned over: the sheet is left as it is
  ui.stepMap(0.3, NIGHTFALL);
  expect(board.isOpen).toBe(true);
  expect(board.lines).toEqual(boardLines(boardAt(NIGHTFALL), NIGHTFALL, WORLD));
  expect(board.lines).not.toEqual(dusk);
  expect(board.opened).toBe(2);
  ui.stepMap(0.3, NIGHTFALL);
  expect(board.opened).toBe(2);
  // A board put away stays away.
  board.close();
  ui.stepMap(0.3, { ...NIGHTFALL, t: 30 });
  expect(board.isOpen).toBe(false);
});
