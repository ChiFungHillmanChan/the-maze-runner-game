import { tr } from '../core/i18n';
import { CONFIG } from '../config';
import { DaySleepVeil } from '../ui/daySleepVeil';
import { LOOP_UI } from '../story/script/s18loop';
import { PHASE_LENGTH, type Phase, type TimePoint } from '../core/clock';
import { chartedMemory } from '../core/chartMemory';
import { CELL_COUNT, MID, N, cellIdx } from '../core/grid';
import type { Stroke } from '../core/mapMarks';
import { MapMemory } from '../core/mapMemory';
import { newRun, type RunState } from '../core/rules';
import { loadSettings, type KV, type Settings, type SlotState } from '../core/save';
import { SECTORS } from '../core/sectors';
import { stateIndexAt } from '../core/timeline';
import { tpAt } from '../core/hours';
import { createWorld, type World } from '../core/world';
import { dutyLabel } from '../game/duties';
import { promptText, useLabel, type UseTarget } from '../game/gameUi';
import { guideFor, whereText, type GuideTask } from '../game/guide';
import { newPlayer, type PlayerState } from '../game/player';
import { DEATH_CAPTION } from '../game/runFlow';
import { controlsShown } from '../game/touch';
import type { PauseReason } from '../game/pause';
import { boardView, type BoardView } from '../people/board';
import { npcDef, type NpcId } from '../people/cast';
import { dropFromRoster, fillUnnamed, rosterOf } from '../people/roster';
import { plateOf, type HuskOwner } from '../people/husks';
import { lastDusk, rotaOfDay } from '../people/rota';
import type { MapStage } from '../people/runnerTypes';
import { livePeople, newPeople, setFlag, type PeopleState } from '../people/state';
import { stationSpot, type StationId } from '../people/duties';
import { TASKS, TaskRun, type StepAt, type TaskId } from '../people/tasks';
import { openTalk, type TalkView } from '../people/talk';
import { scriptFor } from '../people/lines';
import { GraphicsController } from '../render/gfx/controller';
import { loadGraphics, type Device } from '../render/gfx/settings';
import type { StoryHud } from '../story/beat';
import { overheard } from '../story/beats/whisper';
import type { EndingsBook } from '../story/book';
import { fxScreens, type FxActive, type FxOn } from '../story/endingFx';
import { S5 } from '../story/script/s5';
import { devHistory, duskLines, lunchLines, openLine, saidEntry, type DevLine, type LogRow, type VoiceCtx } from '../story/devLines';
import { NOTHING_HEARD } from '../story/heard';
import { absOf, appendEntry, buildTime, entryAt, newDev, type DevSave, type PatchNote } from '../story/devlog';
import { hudClock } from '../story/hudClock';
import { TODO_LINES } from '../story/script/s18';
import { defaultNameOf, patchLine } from '../story/patches';
import { LUNCH_REACTIONS } from '../story/script/s3';
import { DUSK_REACTIONS } from '../story/script/s4';
import { finalText } from '../story/typer';
import { BOOK_IDS } from '../story/ids';
import { heard, mission } from '../story/ids';
import { missionBoard, missionsTab } from '../story/missionBoard';
import { OBJECTIVES } from '../story/missions';
import { dutyBoardView, type BoardTab } from '../story/dutyBoard';
import { boardHeading } from '../ui/missionBoard';
import { DutyBoardPanel } from '../ui/dutyBoard';
import { huskName } from '../story/huskNames';
import { CALL_PROMPT, CALL_PROMPT_TOUCH, NAME_LEARNED, huskScript } from '../story/script/s10';
import { CallRing } from '../ui/callRing';
import { bedPlate, bedsOf, sleepLine } from '../story/cutBeds';
import { HUD_AXE } from '../story/script/s18lift';
import { terminalReply } from '../story/terminal';
import { CutPlate } from '../ui/cutPlate';
import { DevConsole } from '../ui/devConsole';
import { ScriptTerminal } from '../ui/scriptTerminal';
import { HuskPlates, type PlateText } from '../ui/huskPlates';
import { ChartBoardPanel, boardLines, boardLocks } from '../ui/chartBoard';
import { ENDINGS_B_GALLERY } from './galleryEndingsB';
import { CutsceneOverlay, letterboxPx, speakerName } from '../ui/cutscene';
import { DevCaption } from '../ui/devCaption';
import { DialoguePanel } from '../ui/dialogue';
import { ExitPanel, ExitPanelModel } from '../ui/exitPanel';
import { GraphicsCard, GraphicsOverlay, TESTING_LINE, cardLine } from '../ui/graphicsCard';
import { testedLine } from '../ui/graphicsMenu';
import { Hud, hudDay, type HudState } from '../ui/hud';
import { Journal, type JournalTab } from '../ui/journal';
import { MiniMap } from '../ui/miniMap';
import { EndingCard, endingCardView } from '../ui/endingCard';
import { EndingFxView } from '../ui/endingFx';
import { PauseMenu, SettingsPanel, TitleScreen, type SettingsTab } from '../ui/menus';
import { NameEntry } from '../ui/nameEntry';
import { PatchSlip } from '../ui/patchSlip';
import { Blackout, Fade, PageOverlay, pageCloseHint } from '../ui/overlays';
import { peopleRows } from '../ui/peopleTab';
import { ReportPanel } from '../ui/reportPanel';
import { RotateGate } from '../ui/rotateGate';
import { EnteringCover } from '../ui/runEntry';
import { StartPick } from '../ui/startPick';
import { TaskHud, taskPanel, type TaskPanelState } from '../ui/taskHud';
import { TouchSource } from '../ui/touchControls';
import { ToolHud } from '../ui/toolHud';
import { BoxKeypad } from '../ui/boxKeypad';
import { setDeleted } from '../ui/scrub';
import { TOOL_SHOTS, applyDeletions, deleteName, deletedNames, newTool, takeTool } from '../story/deleteTool';
import { credits, type CreditsView } from '../story/credits';
import type { BookPage } from '../story/endingsBook';
import type { EndingId } from '../story/ids';
import type { TitleLook } from '../story/titleLook';
import { EndingsBookLayer } from '../ui/endingsTab';
import { KeepsakeCloseUp } from '../ui/keepsakeCloseUp';

// The UI gallery's screens (dev only, uigallery.html): every screen of the game drawn by its own class from fixture
// data, with no WebGL and no run, so its pictures can be taken before and after a restyle. A screen inside a run is
// built as GameUi builds a run's layer (the same classes, in the same order, in a .game-ui box); a menu as main.ts
// builds it. Nothing here reads or writes the browser's storage: whatever wants a store gets an in-memory one.
// The fixtures carry the long strings (Review Focus 5 of the wave-1 plan): the longest objective, a 16-letter name, three
// toasts joined, and a slot that can't be read.

/** The still behind a screen: the base at dusk, the maze by day, or the maze at night by lantern. */
export type GalleryBg = 'base' | 'day' | 'night';

/** Where each still is, served by the dev server from the repo root. */
export const GALLERY_BACKGROUNDS: Readonly<Record<GalleryBg, string>> = {
  base: '/docs/superpowers/specs/2026-11-26-real-world-graphics/c-dusk.jpg',
  day: '/docs/superpowers/specs/2026-11-26-real-world-graphics/maze-afternoon.jpg',
  night: '/docs/superpowers/specs/2026-11-26-real-world-graphics/maze-night-lantern.jpg',
};

export interface GalleryScreen {
  id: string;
  /** Also shot in touch mode (?touch=1). */
  touchToo: boolean;
  /** Shot only in touch mode: the screen exists only there. */
  touchOnly?: boolean;
  /** The still drawn behind it. */
  bg: GalleryBg;
  /** Builds the screen into `root`. Touch mode is read from `doc`: <html> has touch-input, as main.ts keeps it. */
  mount(root: HTMLElement, doc: Document): void;
}

/** The gallery's seed: its world, the board and the pages all come from it. */
export const GALLERY_SEED = 20261129;

/** The longest objective line in story/beats/rescue.ts (its OBJECTIVES.cached), word for word. */
export const LONG_OBJECTIVE = "Stay close to Ivo's cache and keep the Husks from it until morning. No sleep tonight.";
/** A name of CONFIG.NAME.max (16) letters and no space to break at: for the name plate and the name entry. */
export const LONG_NAME = 'Maximilianwright';
/** GameUi's join of the toasts raised in one frame (its TOAST_JOIN), and three real toasts joined by it. */
const TOAST_JOIN = ' · ';
export const TOASTS_JOINED = [
  "You eat with the others. Tomorrow you'll run further before you tire.",
  NAME_LEARNED.replace('{name}', 'Ivo'), // a Husk's name learned (huskSystem), in place of the old story's cage toast
  'The vault door is grinding shut.',
].join(TOAST_JOIN);
/** The title's slots: a dusk save, an empty slot, and one that can't be read ("Slot 3 · Can't be read"). */
export const GALLERY_SLOTS: readonly SlotState[] = [{ slot: 1, day: 14, seed: GALLERY_SEED, evening: true }, null, { slot: 3, unreadable: true }];

/** A store that lives only in memory, for whatever wants one: the gallery never touches the browser's. */
export class MemoryKV implements KV {
  private readonly map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

const noop = (): void => {};

/** Touch mode, as the page set it on <html>. */
export const isTouch = (doc: Document): boolean => doc.documentElement.classList.contains('touch-input');

/** The buttons under `el` that read `text`. */
function buttonsReading(el: HTMLElement, text: string): HTMLButtonElement[] {
  return [...el.querySelectorAll('button')].filter((b) => b.textContent === text);
}

// --- The run's world, map and people ----------------------------------------------------------------------------

let galleryWorld: World | null = null;
/** The world of GALLERY_SEED, made once: Game makes a run's the same way (createWorld). */
const world = (): World => (galleryWorld ??= createWorld(GALLERY_SEED));

/** A time point `share` of the way through `phase` of `day`. */
const at = (day: number, phase: Phase, share: number): TimePoint => ({ day, phase, t: PHASE_LENGTH[phase] * share });

/**
 * The days and times the run screens stand at: an afternoon of the first week, then a dusk and the night after it once
 * the rescue is open (from the morning after the first run, story/missions.ts), so the Missions tab has an open mission
 * to show.
 */
// Within the beta's seven days (15b: the dusk and the night were day 16's, past the build's last day).
const TIMES = { day: at(6, 'day', 0.62), dusk: at(6, 'dusk', 0.45), night: at(6, 'night', 0.3) } as const;
type When = keyof typeof TIMES;

/** The map's stage everywhere in the gallery: the forecast's (the Schedule tab reads ahead). */
const STAGE: MapStage = 2;

/** Everything a run screen draws from at one time. */
interface Scene {
  world: World;
  tp: TimePoint;
  /** The state index at tp. */
  k: number;
  run: RunState;
  player: PlayerState;
  /** The player's own sight. */
  own: MapMemory;
  /** What the map holds: own sight with the runners' chart over it. */
  memory: MapMemory;
  board: BoardView;
  people: PeopleState;
}

/** The pages held at each time: two by day, four by night (the exit panel's screen holds all six). */
const PAGES_HELD: Readonly<Record<When, readonly number[]>> = { day: [1, 3], dusk: [1, 2, 3], night: [1, 2, 3, 5] };

/**
 * The scene at `when`: the player out in the maze north of the base, the base and the walk out seen (the walk a few
 * waves ago, so some of it reads as stale), and the runners' chart over four zones, as the board's lines say.
 */
function scene(when: When, pages: readonly number[] = PAGES_HELD[when]): Scene {
  const w = world();
  const tp = TIMES[when];
  const k = stateIndexAt(tp);
  const run = newRun();
  for (const p of pages) run.pages[p - 1] = true;
  run.nightsOutside = 2;
  const px = MID + 6, py = MID - 24;
  const player = newPlayer(cellIdx(px, py));
  player.yaw = 0.35;
  player.stamina = when === 'day' ? 0.64 : 1;
  const own = new MapMemory();
  const base: number[] = [], walk: number[] = [];
  for (let c = 0; c < CELL_COUNT; c++) {
    const x = c % N, y = Math.floor(c / N);
    if (Math.max(Math.abs(x - MID), Math.abs(y - MID)) <= 12) base.push(c);
    else if ((Math.abs(x - px) <= 3 && y >= py && y <= MID) || Math.hypot(x - px, y - py) <= 7) walk.push(c);
  }
  own.markSeen(walk, Math.max(0, k - 4));
  own.markSeen(base, k);
  const history = { player: () => 'runs' as const, aliveOn: () => true, homeAtDusk: () => true };
  const zones = [0, 1, 3, 5];
  const chartedDay = lastDusk(tp);
  const chart = Array.from({ length: SECTORS.length }, (_, z) => (zones.includes(z) ? stateIndexAt({ day: Math.max(1, chartedDay), phase: 'dusk', t: 0 }) : -1));
  const memory = chartedMemory(w, own, chart);
  const board = boardView(w, tp, rotaOfDay(w, history, tp.day), CONFIG.MAP.forecast.pell, chartedDay === 0 ? null : { day: chartedDay, zones });
  return { world: w, tp, k, run, player, own, memory, board, people: galleryPeople(tp.day) };
}

/** Who the newcomer has met by `day`, and how far each trusts them: a spread of trust words and two specials reached. */
function galleryPeople(day: number): PeopleState {
  const s = livePeople(newPeople());
  const met: [NpcId, number][] = [['rook', 64], ['mara', 48], ['ivo', 30], ['bram', 72], ['tamsin', 41], ['ewan', 22], ['kit', 55], ['fen', 8], ['sol', 12]];
  for (const [id, trust] of met) {
    setFlag(s, `met.${id}`, 1);
    s.trust[id] = trust;
  }
  setFlag(s, 'special.bram', day);
  setFlag(s, 'special.tamsin', day);
  return s;
}

/** The story's flags behind the Missions tab and Overheard: Act 1 and the first run done (so the rescue is open), two fragments heard. */
function storyFlags(): Record<string, number> {
  const flags: Record<string, number> = {};
  for (const id of ['trailer', 'arrival', 'night1', 'place', 'test'] as const) flags[mission(id)] = 3;
  flags[mission('firstrun')] = 5;
  flags[heard(1)] = 7;
  flags[heard(2)] = 8;
  return flags;
}

/** The HUD's state at a scene, with what each screen adds over it. */
function hudState(s: Scene, extra: Partial<HudState>): HudState {
  const { tp, player, run } = s;
  return {
    yaw: player.yaw,
    stamina: player.stamina,
    day: hudDay(tp),
    phase: tp.phase,
    phaseProgress: tp.t / PHASE_LENGTH[tp.phase],
    pages: run.pages.filter(Boolean).length,
    prompt: null,
    toast: null,
    crouched: false,
    fed: false,
    duty: null,
    story: null,
    clock: hudClock(tp, false), // the beta's clock chip (15b), as GameUi gives it
    ...extra,
  };
}

/** The day's first TODO line (S18), as a beta run's Today card shows it when nothing else applies (15b). */
function galleryTodo(day: number): string | null {
  return day >= 1 && day <= 7 ? TODO_LINES[day as 1 | 2 | 3 | 4 | 5 | 6 | 7][0] : null;
}

/** One run's UI layer, as GameUi builds it: the same classes in the same order, in a .game-ui box. */
interface RunLayer {
  /** What the screen was mounted into (#ui): main.ts builds the menus and covers there, beside the run's box. */
  ui: HTMLElement;
  /** The run's box, .game-ui. */
  root: HTMLElement;
  touch: boolean;
  touchSource: TouchSource;
  hud: Hud;
  miniMap: MiniMap;
  taskHud: TaskHud;
  board: ChartBoardPanel;
  journal: Journal;
  pageOverlay: PageOverlay;
  exitPanel: ExitPanel;
  dialogue: DialoguePanel;
  fade: Fade;
}

function runLayer(uiRoot: HTMLElement, doc: Document, s: Scene): RunLayer {
  const touch = isTouch(doc);
  const root = uiRoot.appendChild(Object.assign(doc.createElement('div'), { className: 'game-ui' }));
  root.append(Object.assign(doc.createElement('div'), { className: 'crosshair' }));
  const touchSource = new TouchSource(root);
  const hud = new Hud(root);
  const miniMap = new MiniMap(root, noop);
  const taskHud = new TaskHud(root);
  const board = new ChartBoardPanel(root);
  const journal = new Journal(root);
  const pageOverlay = new PageOverlay(root);
  const exitPanel = new ExitPanel(root, new ExitPanelModel(s.world.code), noop, noop);
  const dialogue = new DialoguePanel(root);
  const fade = new Fade(root);
  // GameUi.setTouch
  root.classList.toggle('touch-mode', touch);
  journal.setTouch(touch);
  miniMap.setTouch(touch);
  return { ui: uiRoot, root, touch, touchSource, hud, miniMap, taskHud, board, journal, pageOverlay, exitPanel, dialogue, fade };
}

/**
 * Draws a run screen as a frame of play would: the touch controls as RunControl shows them for `reason` (controlsShown),
 * the HUD with `hud`, the Use button's verb and the crouch for `use`, and the mini map (from stage 1, while the journal,
 * the board and any scene leave it be) as GameUi.stepMap draws it. The Today card is the guide's for the story's lines
 * (no duty or task known, the gallery's flags) unless `hud` gives one, its where line as the crow flies.
 */
function drawRun(l: RunLayer, s: Scene, o: { reason?: PauseReason | null; hud?: Partial<HudState>; use?: UseTarget | null; mapHeld?: boolean } = {}): void {
  l.touchSource.show(controlsShown(l.touch, o.reason ?? null, l.journal.drawing));
  const use = o.use ?? null;
  const guide = o.hud && 'guide' in o.hud ? o.hud.guide ?? null : guideFor({
    tp: s.tp, player: s.player, story: o.hud?.story ?? null, held: false, duties: null, runLine: null, flags: storyFlags(), touch: l.touch, pin: null,
    beta: { todo: galleryTodo(s.tp.day) },
  });
  const where = guide?.target ? whereText(guide.target, s.player, s.player.yaw) : null;
  const state = hudState(s, { prompt: use && promptText(use, s.run.pages, l.touch), guide, where, ...o.hud });
  l.hud.update(state);
  l.touchSource.setUse(useLabel(use, s.run.pages));
  l.touchSource.setCrouched(state.crouched);
  l.journal.setStage(STAGE);
  l.journal.setBoard(s.board);
  const mini = STAGE > 0 && !(l.journal.isOpen || l.board.isOpen || o.mapHeld === true);
  l.miniMap.show(mini);
  if (mini) l.miniMap.render({ world: s.world, memory: s.memory, own: s.own, run: s.run, player: s.player, stateIndex: s.k, locks: boardLocks(s.board) }, false);
}

/** The modes a screen is shot in: desktop only, desktop and touch, or touch only. */
type Modes = 'desktop' | 'both' | 'touch';
const modes = (m: Modes): Pick<GalleryScreen, 'touchToo' | 'touchOnly'> => (m === 'touch' ? { touchToo: true, touchOnly: true } : { touchToo: m === 'both' });

/** A run screen at `when`, built and drawn; `then` adds what the screen shows over it. */
function runScreen(id: string, when: When, bg: GalleryBg, m: Modes, then: (l: RunLayer, s: Scene, doc: Document) => void): GalleryScreen {
  return {
    id, ...modes(m), bg,
    mount(root, doc) {
      const s = scene(when);
      then(runLayer(root, doc, s), s, doc);
    },
  };
}

/**
 * The duty board (beta stage 04) of a run five days in: the TODOs of days 1, 3 and 4 done, Kit cut by the rule on day 3
 * and the unnamed character in his slot, Juno back and waiting, two messages left, three nights of patch notes. On
 * `day` 6 the board is up for its cut; `asking` is night 6 after 21:00, with the dev knowing, and the question up.
 */
function galleryBoard(day: number, asking = false): { dev: DevSave; people: ReturnType<typeof newPeople> } {
  const dev = newDev(), people = newPeople();
  const at = (d: number, t: number) => ({ day: d, phase: 'day' as const, t });
  setFlag(people, 'came.tove', 2);
  for (const [d, id] of [[1, 'todo.1.a'], [1, 'todo.1.b'], [3, 'todo.3.a'], [4, 'todo.4.a']] as const) appendEntry(dev, entryAt(dev, at(d, 300), 'todo', id));
  appendEntry(dev, entryAt(dev, at(2, 120), 'message', 'who', 'b'));
  appendEntry(dev, entryAt(dev, at(4, 200), 'message', 'walls', 'b'));
  if (asking) for (let i = 0; i < 8; i++) appendEntry(dev, entryAt(dev, at(5, 100 + i), 'callright', `h${i}`));
  dropFromRoster(people, 'kit', 3, 'rule', buildTime(3, 1));
  fillUnnamed(rosterOf(people), 4);
  rosterOf(people).reserves.push('juno');
  dev.notes.push(
    { day: 2, build: 1, lines: [patchLine('patch.lines', { person: 'Mara', n: 21 }, { rule: 'P4' }), patchLine('patch.texture', { zone: 'zone C' }, { rule: 'P2' })] },
    { day: 3, build: 1, lines: [patchLine('patch.cut', { person: 'Kit' }, { rule: 'P5' }), patchLine('patch.unnamed', {})] },
    { day: 4, build: 1, lines: [patchLine('patch.shortcut', { zone: 'zone B' }, { rule: 'P3' }), patchLine('patch.husk_speed', {}, { rule: 'P6' }), patchLine('patch.known', {})] },
  );
  return { dev, people };
}

/** The duty board, open on `tab` at `t` of `day`'s `phase`; `then` presses what the screen shows pressed. */
function dutyBoardScreen(id: string, tab: BoardTab, day: number, o: { asking?: boolean; then?: (root: HTMLElement) => void } = {}): GalleryScreen {
  return runScreen(id, o.asking ? 'night' : 'day', o.asking ? 'night' : 'base', 'both', (l, s) => {
    const tp: TimePoint = o.asking ? { day, phase: 'night', t: CONFIG.WAVE_TIMES[0] + 5 } : { day, phase: 'day', t: 420 };
    drawRun(l, { ...s, tp }, { hud: { duty: DAY_DUTY, story: dayStory }, mapHeld: true }); // the board holds the mini map (GameUi); its day the HUD's
    const { dev, people } = galleryBoard(day, o.asking);
    const now = o.asking ? buildTime(day, 1) + 5 : absOf(day, 420);
    const panel = new DutyBoardPanel(l.root);
    panel.open(dutyBoardView({
      dev, people, day, now, nameOf: (who) => npcDef(who).name,
      today: 'Today: Farming with Sol. Fields by the east fence.', tonight: `Night ${day} (tonight): zone C moves. No new locks.`,
    }), boardHeading(tp), tab);
    o.then?.(l.root);
  });
}

/** The day's duty line and objective, as the duty and story systems give them. */
const DAY_DUTY = 'Duty: Farming with Sol';
const dayStory: StoryHud = { objective: null, meter: null, items: null }; // a beta day: no story objective, the card is the TODO (15b)

/**
 * A task part way through: the run stepped as the duty system steps it, `presses` presses at its stations (the start's
 * grace passed, each on the beat), then its panel as game/duties draws it.
 */
function taskAt(id: TaskId, presses: number): TaskPanelState {
  const bed = 1;
  const run = new TaskRun(TASKS[id], bed, 1, 0);
  const station = (a: StepAt): StationId => (a === 'bed' ? 'bed1' : a); // the task's bed is bed 1
  let now = Math.ceil((CONFIG.TALK.openGrace + 0.01) / CONFIG.DUTIES.beat) * CONFIG.DUTIES.beat;
  for (let i = 0; i < presses && !run.done; i++, now += CONFIG.DUTIES.beat) {
    const s = run.def.steps[run.stepIndex];
    const where = s.gesture === 'carry' && !run.carrying ? s.from! : s.at;
    run.step({ now, dt: CONFIG.DUTIES.beat, held: false, pressed: true, at: station(where) });
  }
  return taskPanel(run, now - CONFIG.DUTIES.beat);
}

/** Strokes the player drew near where they stand, in grid units: a route, a ring round a dead end, and a dot. */
function galleryMarks(): Stroke[] {
  const x = MID + 6, y = MID - 24;
  return [
    [x, y + 0.5, x, y + 4.5, x + 3, y + 4.5, x + 3, y + 8],
    [x - 5.5, y - 2, x - 4.5, y - 3, x - 3.5, y - 2, x - 4.5, y - 1, x - 5.5, y - 2],
    [x + 4.5, y - 3.5],
  ];
}

/** The endings book at its fullest, every ending found: more rows than the Endings tab shows at once, so it scrolls. */
const FULL_BOOK: EndingsBook = Object.fromEntries(BOOK_IDS.map((id, k) => [id, { firstDay: (k % 7) + 1, times: 1 + (k % 3), firstTest: k + 1 }]));

// --- The book, the room and the title after an ending (beta stage 13) ---------------------------------------------

/** A book part way: nine found, so the map shows lit links, dashed ones to what is next, and ??? for the rest. */
const PART_BOOK: EndingsBook = Object.fromEntries((['crash', 'nowall', 'white', 'write', 'idle', 'axed', 'sunset', 'stay', 'ship'] as const)
  .map((id, k) => [id, { firstDay: k + 1, times: 1 + (k % 2), firstTest: 1 + k }]));
/** The names page: four names learned, one of them deleted this run (a blank cell). */
const GALLERY_NAMES = { names: ['ivo', 'juno', 'fen', 'remy'], deleted: ['fen'] as HuskOwner[] };

/** The special credits of a run five days in (the board's), after Co-Developer: Kit cut, one deleted, two names on the last line. */
function galleryCredits(): CreditsView {
  const { dev, people } = galleryBoard(6);
  const roster = rosterOf(people);
  roster.deleted.push('dace');
  return credits({ dev, roster, test: 4, name: LONG_NAME, maraTrust: people.trust.mara, pageOneRead: false, coDeveloper: true });
}

/** An ending's card the first time, for each group: its colour, its keepsake settling on its shelf. */
function cardScreen(id: string, ending: EndingId, found: number): GalleryScreen {
  return { id, touchToo: true, bg: 'base', mount: (root) => new EndingCard(root).show(endingCardView({ id: ending, first: true }, found), noop) };
}

/** The title as the last ending left it (§17.14), with the test's number. */
function titleLookScreen(id: string, look: TitleLook): GalleryScreen {
  return { id, touchToo: true, bg: 'base', mount: (root, doc) => void titleScreen(root, doc).setLook(look, 4) };
}

/**
 * The journal open on `tab` over a run at dusk, drawn as GameUi.stepMap draws it; `pen` opens it in draw mode on the
 * map. The Endings tab is shown over the full book.
 */
// --- The dev's layer (beta stage 03) ------------------------------------------------------------------------------

/** The longest of the dev's lunch and dusk reactions at any stage, as typed (filled with the longest name): the caption's long string. */
export const longDevLine = (): string => [LUNCH_REACTIONS, DUSK_REACTIONS]
  .flatMap((t) => Object.values(t).flatMap((l) => Object.values(l as Record<string, string>)))
  .map((t) => finalText(tr(t), { person: LONG_NAME, n: 12, zone: 'North', husk: LONG_NAME }))
  .reduce((a, b) => (b.length > a.length ? b : a), '');
/** The same in English (the gallery's own language unless ?lang= asks for another). */
export const LONG_DEV_LINE: string = longDevLine();

/** A night's first build on day 3: a line of yours, a person's lines, a cut, the KNOWN line. */
export const GALLERY_NOTE: PatchNote = {
  day: 3, build: 1,
  lines: [
    patchLine('patch.climb.1', {}, { mine: true }),
    patchLine('patch.lines', { person: 'Kit', n: 4 }),
    patchLine('patch.cut', { person: LONG_NAME }),
    patchLine('patch.known', {}),
  ].map((l) => ({ id: l.id, text: l.text, mine: l.mine })),
};

/** Two days of the dev's lines as the Log tab lists them: day 1's (S2), day 2's lunch and dusk, said and logged. */
function galleryLog(): readonly LogRow[] {
  const dev = newDev();
  const c: VoiceCtx = { dev, seed: GALLERY_SEED, stage: 'o', nameOf: defaultNameOf, heard: NOTHING_HEARD };
  const say = (when: string, day: number, lines: readonly (DevLine | null)[]): void => {
    for (const l of lines) {
      if (!l) continue;
      const e = saidEntry(l);
      appendEntry(dev, entryAt(dev, tpAt(day, when), 'said', e.subject, e.place));
    }
  };
  say('06:00', 1, [openLine({ ...c, stage: 'b' }, 'open.black', { n: '004' })]);
  say('12:00', 1, [openLine({ ...c, stage: 'b' }, 'open.wake', { n: '004' })]);
  say('12:15', 1, [openLine({ ...c, stage: 'b' }, 'open.board_hint')]);
  say('12:30', 1, [openLine({ ...c, stage: 'b' }, 'open.backtowork')]);
  say('18:00', 1, duskLines({ ...c, stage: 'b' }, 1, 'North', {}));
  appendEntry(dev, entryAt(dev, tpAt(2, '09:00'), 'talk', 'kit'));
  appendEntry(dev, entryAt(dev, tpAt(2, '09:10'), 'talk', 'kit'));
  appendEntry(dev, entryAt(dev, tpAt(2, '10:00'), 'maze'));
  say('12:30', 2, lunchLines(c, 2));
  say('18:00', 2, duskLines(c, 2, 'East', {}));
  return devHistory(dev);
}

function journalScreen(id: string, tab: JournalTab, pen = false, page: { at: BookPage; book: EndingsBook } | null = null): GalleryScreen {
  return runScreen(id, 'dusk', 'day', 'both', (l, s) => {
    const flags = storyFlags();
    l.journal.setStage(STAGE);
    l.journal.setBoard(s.board);
    if (tab === 'endings') l.journal.setEndings(page?.book ?? FULL_BOOK);
    if (tab === 'endings') l.journal.bookExtras = () => GALLERY_NAMES;
    if (tab === 'log') l.journal.setLog(galleryLog());
    if (pen) l.journal.setMarks(galleryMarks());
    l.journal.render(s.world, s.memory, s.run, s.player, s.k, peopleRows(s.people, s.tp.day), s.tp, s.own, {
      missions: missionsTab(missionBoard({ flags, day: s.tp.day, book: {}, warnings: [], pin: null, today: null, tonight: null }), flags),
      overheard: overheard(flags),
    });
    if (pen) l.journal.openPen();
    else l.journal.open(tab);
    if (page) l.journal.showBookPage(page.at);
    drawRun(l, s, { reason: pen ? 'menu' : null, hud: { duty: 'Duty done', story: { objective: OBJECTIVES.rescue, meter: null, items: null } } });
  });
}

// --- The menus ------------------------------------------------------------------------------------------------

/**
 * The title, as main.ts builds it over `slots` (the GALLERY_SLOTS unless told); nothing it is asked to do does anything.
 * Its backdrop is the still, never the video: a picture of it must come out the same every time.
 */
function titleScreen(root: HTMLElement, doc: Document, slots: readonly SlotState[] = GALLERY_SLOTS): TitleScreen {
  const title = new TitleScreen(root, {
    newGame: noop, continueGame: noop, importFile: () => null, slots: () => [...slots], settings: noop, endings: noop, notice: noop, report: noop,
  }, 'still');
  title.setTouch(isTouch(doc));
  title.show(false);
  return title;
}

/** The device as graphics sees it: a laptop, or in touch mode a tablet. */
const galleryDevice = (doc: Document): Device => (isTouch(doc) ? { touch: true, shortSide: 820 } : { touch: false, shortSide: 982 });

/** A graphics controller on an in-memory store, its Auto measured on this computer, as after the load's test. */
function galleryGraphics(doc: Document): GraphicsController {
  const kv = new MemoryKV();
  const device = galleryDevice(doc);
  const g = new GraphicsController(kv, loadGraphics(kv, device, 'auto', 'high'), device, () => 'high', noop);
  g.setAuto({ renderer: 'Apple M5', preset: 'high', measured: [{ preset: 'ultra', ms: 19.4, gpu: true }, { preset: 'high', ms: 9.8, gpu: true }] });
  return g;
}

/** Settings open on `tab`, over the title, as the title's Settings button opens it. */
export function mountSettings(root: HTMLElement, doc: Document, tab: SettingsTab, onChange: (s: Settings) => void = noop): SettingsPanel {
  titleScreen(root, doc);
  const graphics = galleryGraphics(doc);
  const panel = new SettingsPanel(root, loadSettings(new MemoryKV()), onChange, graphics,
    () => ({ name: 'Apple M5 · 3024 × 1964', line: testedLine(graphics.settings.auto) }), () => Promise.resolve(), false, noop);
  panel.setTouch(isTouch(doc));
  panel.open(tab);
  return panel;
}

function settingsScreen(id: string, tab: SettingsTab): GalleryScreen {
  return { id, touchToo: true, bg: 'base', mount: (root, doc) => void mountSettings(root, doc, tab) };
}

/** The pause menu over a run by day, as main.ts builds it; `confirm` asks Quit to title's question. */
function pauseScreen(id: string, confirm: boolean): GalleryScreen {
  return runScreen(id, 'day', 'day', 'both', (l, s, doc) => {
    drawRun(l, s, { reason: 'focus', hud: { duty: DAY_DUTY, story: dayStory } });
    const pause = new PauseMenu(l.ui, { resume: noop, settings: noop, exportSave: noop, quit: noop });
    pause.setTouch(l.touch);
    pause.show(GALLERY_SEED);
    if (confirm) buttonsReading(pause.root, 'Quit to title')[0]?.click();
  });
}

// --- The screens ------------------------------------------------------------------------------------------------

/** Every screen, in the plan's order (Task 1's table). */
export const GALLERY_SCREENS: readonly GalleryScreen[] = [
  // Title and menus
  { id: 'title', touchToo: true, bg: 'base', mount: (root, doc) => void titleScreen(root, doc) },
  // A first visit: no run to continue, so New Game is the menu's first entry.
  { id: 'title-first', touchToo: true, bg: 'base', mount: (root, doc) => void titleScreen(root, doc, [null, null, null]) },
  {
    id: 'title-armed', touchToo: true, bg: 'base',
    mount(root, doc) {
      // The New Game pane, where a first tap on Start here over the slot with a run arms it ("Tap again to overwrite"),
      // with the test running and the old version's save noted.
      const title = titleScreen(root, doc);
      title.show(true);
      title.setStatus(TESTING_LINE);
      buttonsReading(title.root, 'New Game')[0]?.click();
      const first = title.root.querySelector<HTMLElement>('.title-new .menu-slot');
      if (first) buttonsReading(first, 'Start here')[0]?.click();
    },
  },
  {
    id: 'title-load', touchToo: true, bg: 'base',
    mount(root, doc) {
      buttonsReading(titleScreen(root, doc).root, 'Load Game')[0]?.click();
    },
  },
  {
    id: 'report', touchToo: true, bg: 'base',
    mount(root, doc) {
      titleScreen(root, doc);
      new ReportPanel(root, {
        facts: () => ({
          build: 'a1b2c3d', graphics: 'Apple M5 · Auto (High)', screen: '1440 × 900 at 2×', controls: isTouch(doc) ? 'Touch' : 'Keyboard and mouse',
          run: `Slot 1 · Day 14 · seed ${GALLERY_SEED}`,
          browser: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
        }),
        openLink: noop,
        copy: () => Promise.resolve(),
      }).open();
    },
  },
  pauseScreen('pause', false),
  pauseScreen('pause-confirm', true),
  settingsScreen('settings-game', 'game'),
  settingsScreen('settings-controls', 'controls'),
  settingsScreen('settings-graphics', 'graphics'),
  settingsScreen('settings-sound', 'sound'),
  {
    id: 'card', touchToo: true, bg: 'base',
    mount(root, doc) {
      titleScreen(root, doc);
      const card = new GraphicsCard(root);
      card.show(cardLine({ testing: false, measured: true, stopped: false, chip: 'Apple M5', preset: 'high', inForce: null, source: 'auto' }), noop, noop);
    },
  },
  {
    id: 'pick', touchToo: true, bg: 'base',
    mount(root, doc) {
      titleScreen(root, doc);
      new StartPick(root).show({ body: null, view: 'third' }, noop);
    },
  },
  {
    id: 'entering', touchToo: false, bg: 'base',
    mount(root, doc) {
      titleScreen(root, doc);
      new EnteringCover(root).show();
    },
  },
  runScreen('lost', 'day', 'day', 'desktop', (l, s, doc) => {
    drawRun(l, s, { hud: { duty: DAY_DUTY, story: dayStory } });
    const overlay = new GraphicsOverlay(l.ui);
    overlay.lost();
    overlay.gaveUp(noop); // the Reload button too: the cover once the guard has given up
  }),
  runScreen('name', 'day', 'base', 'both', (l, s, doc) => {
    drawRun(l, s, { reason: 'menu', hud: { story: { objective: OBJECTIVES.test, meter: null, items: null } } });
    new NameEntry(l.ui).open(LONG_NAME, noop);
  }),
  {
    // Beta stage 01: an ending's card the first time (its keepsake on the shelf), over the black.
    id: 'ending-card', touchToo: true, bg: 'base',
    mount(root) {
      new EndingCard(root).show(endingCardView({ id: 'sunset', first: true }, 7), noop);
    },
  },
  // Beta stage 13: a card per group, the special credits, the title's marks after an ending, the title's book.
  cardScreen('card-up', 'nowall', 3),
  cardScreen('card-down', 'write', 5),
  cardScreen('card-out', 'stay', 8),
  cardScreen('card-stay', 'all', 19),
  cardScreen('card-dev', 'axed', 11),
  { id: 'credits', touchToo: true, bg: 'base', mount: (root) => new EndingCard(root).show(endingCardView({ id: 'coop', first: true }, 12), noop, galleryCredits()) },
  titleLookScreen('title-v1', 'v1'),
  titleLookScreen('title-reinstalled', 'reinstalled'),
  titleLookScreen('title-grass', 'grass'),
  titleLookScreen('title-empty', 'empty'),
  titleLookScreen('title-folder', 'folder'),
  {
    id: 'title-book', touchToo: true, bg: 'base',
    mount(root, doc) {
      titleScreen(root, doc);
      const book = new EndingsBookLayer(root);
      book.setTouch(isTouch(doc));
      book.show(PART_BOOK, GALLERY_NAMES.names);
    },
  },

  // HUD
  runScreen('hud-day', 'day', 'day', 'both', (l, s) => {
    drawRun(l, s, { use: { kind: 'talk', npc: 'bram' }, hud: { duty: DAY_DUTY, story: dayStory, fed: true, toast: TOASTS_JOINED } });
  }),
  runScreen('hud-sprint', 'day', 'day', 'both', (l, s) => {
    drawRun(l, s, { hud: { compactGuide: true, jumpCells: CONFIG.JUMP.sprintCells } });
  }),
  runScreen('hud-winded', 'day', 'day', 'both', (l, s) => {
    drawRun(l, s, { use: { kind: 'page', page: 2 }, hud: { stamina: 0.09, winded: true, touch: l.touch } });
  }),
  runScreen('hud-dusk-task', 'dusk', 'day', 'both', (l, s) => {
    // Review Focus 1: a task running, the longest objective and the duty line, all in the top-left stack.
    l.taskHud.show(taskAt('farm.plant', 12));
    drawRun(l, s, {
      use: { kind: 'task', prompt: 'Sow the seed', verb: 'Sow' },
      hud: { duty: DAY_DUTY, story: { objective: LONG_OBJECTIVE, meter: { label: 'Listening', value: 0.42 }, items: 'Trap · Firebrand 3' } },
    });
  }),
  runScreen('hud-today-task', 'day', 'day', 'both', (l, s) => {
    // The Today card with a task: woodcutting, the trunk chopped and one load of logs of two in hand, so the card names
    // where the logs go and how far. The task panel steps aside for it, and the duty line too.
    const panel: TaskPanelState = {
      title: 'Felling a tree', step: 'Step 2 of 3', prompt: 'Carry it to the woodpile', count: '1 / 2', fill: 0.5, beat: null, inBeat: false, flash: null,
    };
    l.taskHud.show(panel);
    l.taskHud.absorb(true);
    const task: GuideTask = {
      def: TASKS['wood.fell'], title: dutyLabel('woodcutter'), stepIndex: 1, progress: 1, target: 2, carrying: true, repair: 'the repair',
      spot: (at) => stationSpot(at === 'bed' ? 'bed1' : at, s.tp.day, GALLERY_SEED, 0),
    };
    const guide = guideFor({
      tp: s.tp, player: s.player, story: null, held: false, runLine: null, flags: storyFlags(), touch: l.touch, pin: null,
      duties: { duty: 'woodcutter', label: task.title, known: true, done: false, runDay: false, task, start: null, board: stationSpot('board', s.tp.day, GALLERY_SEED, 0) },
    });
    drawRun(l, s, { hud: { guide, where: guide.target && whereText(guide.target, s.player, s.player.yaw), task: panel } });
  }),
  runScreen('hud-night-hide', 'night', 'night', 'both', (l, s) => {
    drawRun(l, s, {
      use: { kind: 'stepOut' },
      hud: { hide: { breathing: false, fill: 0.55, seconds: 7 }, crouched: true, story: { objective: OBJECTIVES.kill, meter: null, items: 'Core · Trap' } },
    });
  }),
  runScreen('hud-clock', 'dusk', 'day', 'both', (l, s) => {
    // Beta stage 03 (§17.2): the dev's clock at dusk on day 3, the night's first build 19 minutes off, in the warning colour.
    const tp = tpAt(3, '20:41');
    drawRun(l, s, { hud: { clock: hudClock(tp, false), phase: tp.phase, phaseProgress: tp.t / PHASE_LENGTH[tp.phase], story: dayStory } });
  }),

  // Talk and scenes
  runScreen('dialogue', 'day', 'day', 'both', (l, s) => {
    drawRun(l, s, { reason: 'talk', hud: { duty: DAY_DUTY, story: dayStory } });
    l.dialogue.open(LONG_NAME, galleryTalk(), l.touch);
  }),
  runScreen('cutscene', 'dusk', 'day', 'both', (l, s, doc) => {
    drawRun(l, s, { reason: 'scene', mapHeld: true });
    const overlay = new CutsceneOverlay(l.root);
    const frame = {
      letterbox: CONFIG.SCENES.letterbox, fade: 0, flash: 0, card: null, skip: 0.35, live: null, filming: true,
      line: { who: speakerName('mara', null), text: "Stay still. Don't talk. Wait until it stops." },
    };
    overlay.show(frame);
    sceneLengths(l.root, doc, frame.letterbox);
  }),

  // The dev (beta stage 03)
  runScreen('dev-caption', 'day', 'day', 'both', (l, s) => {
    // The dev's longest line, typed through, the lunch glyph; three toasts joined, pushed down out of its way.
    drawRun(l, s, { hud: { duty: DAY_DUTY, story: dayStory, toast: TOASTS_JOINED } });
    new DevCaption(l.root).show(longDevLine(), 'lunch', true);
  }),
  runScreen('dev-opening', 'day', 'day', 'desktop', (l, s) => {
    // A New Game's black, `Test #004 started.` typed in the middle of it.
    drawRun(l, s, { hud: { story: dayStory } });
    new Blackout(l.fade).start(0, noop, '');
    new DevCaption(l.root).showSystem(finalText(openLine({ dev: newDev(), seed: GALLERY_SEED, stage: 'b', nameOf: defaultNameOf, heard: NOTHING_HEARD }, 'open.black').text, { n: '004' }), true);
  }),
  runScreen('patch-slip', 'night', 'night', 'both', (l, s) => {
    // A build's slip, up: Patch 0.3.1 with a line of yours underlined in pink.
    drawRun(l, s, { hud: { story: { objective: OBJECTIVES.kill, meter: null, items: null } } });
    const slip = new PatchSlip(l.root);
    slip.show(GALLERY_NOTE);
    slip.step(1 / 60);
  }),

  // Journal
  journalScreen('journal-map', 'map'),
  journalScreen('journal-schedule', 'schedule'),
  journalScreen('journal-pages', 'pages'),
  journalScreen('journal-code', 'code'),
  journalScreen('journal-people', 'people'),
  journalScreen('journal-missions', 'missions'),
  journalScreen('journal-log', 'log'),
  journalScreen('journal-endings', 'endings'),
  journalScreen('book-map', 'endings', false, { at: { kind: 'map' }, book: PART_BOOK }),
  journalScreen('book-ending', 'endings', false, { at: { kind: 'ending', id: 'crash' }, book: FULL_BOOK }),
  journalScreen('book-names', 'endings', false, { at: { kind: 'names' }, book: PART_BOOK }),
  journalScreen('book-games', 'endings', false, { at: { kind: 'games' }, book: FULL_BOOK }),
  journalScreen('book-secret', 'endings', false, { at: { kind: 'secret' }, book: FULL_BOOK }),
  runScreen('keepsake-closeup', 'dusk', 'base', 'both', (l, s) => {
    // The panel alone: the keepsake turning over the dimmed room is the 3D view's (render/roomView), not the gallery's.
    drawRun(l, s, { hud: { duty: 'Duty done', story: dayStory } });
    const c = new KeepsakeCloseUp(l.ui, l.root);
    c.open('first', noop);
    c.tick(60_000);
  }),
  journalScreen('pen', 'map', true),

  // Panels
  runScreen('page', 'day', 'day', 'both', (l, s) => {
    drawRun(l, s, { hud: { duty: DAY_DUTY, story: dayStory } });
    const page = 3;
    l.pageOverlay.open(page, s.world.code[page - 1], s.world.pages[page - 1].hint, pageCloseHint(l.touch));
  }),
  runScreen('board', 'day', 'base', 'both', (l, s) => {
    l.board.open(boardLines(s.board, s.tp, s.world));
    drawRun(l, s, { hud: { duty: DAY_DUTY, story: { objective: OBJECTIVES.maptube, meter: null, items: null } } });
  }),
  dutyBoardScreen('board-today', 'today', 5),
  dutyBoardScreen('board-notes', 'notes', 5),
  dutyBoardScreen('board-roster', 'roster', 5),
  // Day 6's cut: Pell picked, the confirm up.
  dutyBoardScreen('board-cut', 'roster', 6, { then: (root) => root.querySelectorAll<HTMLElement>('.duty-card.cuttable')[2]?.click() }),
  dutyBoardScreen('board-message', 'message', 5),
  // Night 6's question, "Everyone, together." greyed for Kit's cut; "I want to help you finish it." selected.
  dutyBoardScreen('board-question', 'today', 6, { asking: true, then: (root) => root.querySelector<HTMLElement>('.duty-q-choice[data-choice="coop"]')?.click() }),
  {
    id: 'exit', touchToo: true, bg: 'night',
    mount(root, doc) {
      // Every page held (the panel is dark until then), and the first three glyphs pressed in.
      const s = scene('night', [1, 2, 3, 4, 5, 6]);
      const l = runLayer(root, doc, s);
      drawRun(l, s, { reason: 'menu', hud: { story: { objective: OBJECTIVES.exit, meter: null, items: null } } });
      l.exitPanel.open(s.run.pages);
      const keys = [...l.root.querySelectorAll<HTMLElement>('.exit-key')];
      for (const g of s.world.code.slice(0, 3)) keys.find((b) => b.dataset.glyph === String(g))?.click();
    },
  },
  // Beta stage 06: the Husks' plates over three Husks at night, and the call ring held open on one.
  runScreen('husk-plates', 'night', 'night', 'both', (l, s, d) => {
    drawRun(l, s, { hud: { story: { objective: OBJECTIVES.kill, meter: null, items: null } } });
    const plates = new HuskPlates(l.root), w = d.defaultView?.innerWidth ?? 1280, h = d.defaultView?.innerHeight ?? 820;
    // Juno's Husk saying its old line; Ivo's just called right (the name typed in, its reply under it); Fen's, farther,
    // flashed pink for a wrong name.
    const juno = huskScript('juno')!, ivo = huskScript('ivo')!;
    plates.place(3, { x: w * 0.3, y: h * 0.4, alpha: 1 }, plateText(plateOf(3), juno.old[0]));
    plates.place(0, { x: w * 0.6, y: h * 0.42, alpha: 1 }, { ...plateText(huskName('ivo'), ivo.reply), named: true });
    plates.place(6, { x: w * 0.78, y: h * 0.34, alpha: 0.7 }, { ...plateText(plateOf(6), null), flash: true });
    const ring = new CallRing(l.root);
    ring.hint(l.touch ? CALL_PROMPT_TOUCH : CALL_PROMPT);
    ring.showMouth(l.touch);
  }),
  runScreen('call-ring', 'night', 'night', 'both', (l, s, d) => {
    drawRun(l, s, { hud: { story: { objective: OBJECTIVES.kill, meter: null, items: null } } });
    const w = d.defaultView?.innerWidth ?? 1280, h = d.defaultView?.innerHeight ?? 820;
    new HuskPlates(l.root).place(1, { x: w * 0.52, y: h * 0.3, alpha: 0.8 }, plateText(plateOf(1), null));
    // Seven names learned, the oldest at the top; the look has gone down and to the right, to Bram.
    const learned: HuskOwner[] = ['ivo', 'cass', 'oren', 'juno', 'bram', 'ewan', 'you'];
    const ring = new CallRing(l.root);
    ring.show({ names: learned.map(huskName), pick: 3, plate: plateOf(1) });
    ring.showMouth(l.touch);
    ring.mouth.classList.add('down'); // the thumb is on it
  }),
  // Beta stage 10: the delete tool in hand, lowered, and raised with its ring on Kit; the box's keypad, two letters of
  // four keyed; and a deleted name blanked on the board's patch notes, under the build's own REMOVED line.
  runScreen('tool-lowered', 'day', 'day', 'both', (l, s) => {
    drawRun(l, s, { hud: { duty: DAY_DUTY, story: dayStory } });
    new ToolHud(l.root).show({ raised: false, shots: TOOL_SHOTS, aim: '', touch: l.touch });
  }),
  runScreen('tool-raised', 'day', 'day', 'both', (l, s) => {
    drawRun(l, s, { hud: { duty: DAY_DUTY, story: dayStory } });
    new ToolHud(l.root).show({ raised: true, shots: 7, aim: npcDef('kit').name, touch: l.touch });
  }),
  runScreen('box-keypad', 'day', 'base', 'both', (l, s) => {
    drawRun(l, s, { reason: 'menu', hud: { duty: DAY_DUTY, story: dayStory } });
    const pad = new BoxKeypad(l.ui);
    pad.open(noop);
    for (const letter of ['L', 'I']) buttonsReading(l.ui, letter)[0]?.click();
  }),
  runScreen('board-deleted', 'day', 'base', 'both', (l, s) => {
    drawRun(l, s, { hud: { duty: DAY_DUTY, story: dayStory }, mapHeld: true });
    const { dev, people } = galleryBoard(5);
    const tool = newTool();
    takeTool(tool);
    deleteName(tool, 'mara', 4);
    applyDeletions(people, tool);
    dev.notes.push({ day: 4, build: 2, lines: [patchLine('patch.deleted', { husk: 'Mara' }, { rule: 'P18', changed: ['deleted:mara'] })] });
    // The names are blanked as the panel draws them; the gallery's other screens show every name (ui/scrub is global).
    setDeleted(deletedNames(tool));
    try {
      new DutyBoardPanel(l.root).open(dutyBoardView({
        dev, people, day: 5, now: absOf(5, 420), nameOf: (who) => npcDef(who).name,
        today: 'Today: Farming with Sol. Fields by the east fence.', tonight: 'Night 5 (tonight): zone C moves. No new locks.',
      }), boardHeading({ day: 5, phase: 'day', t: 420 }), 'notes');
    } finally {
      setDeleted([]);
    }
  }),
  // Beta stage 07: the axe held (the HUD's items line), a bed's plate in `_cut/`, the script terminal (a name refused,
  // then page 7 printed) and the console at 03:00 offering Take over.
  runScreen('hud-axe', 'day', 'day', 'both', (l, s) => {
    drawRun(l, s, { hud: { duty: DAY_DUTY, story: { ...dayStory, items: HUD_AXE.bram } } });
  }),
  runScreen('cut-plate', 'night', 'night', 'both', (l, s) => {
    drawRun(l, s, { hud: { story: { objective: null, meter: { label: 'Oil', value: 0.7 }, items: null } } });
    const juno = bedsOf([]).find((b) => b.owner === 'juno')!;
    const plate = bedPlate(juno, {});
    new CutPlate(l.root).show({ ...plate, line: sleepLine('juno', 3) });
  }),
  runScreen('terminal', 'night', 'night', 'both', (l, s) => {
    drawRun(l, s, {});
    galleryTerminal(l.root, 'Rook');
  }),
  runScreen('terminal-page7', 'night', 'night', 'both', (l, s) => {
    drawRun(l, s, {});
    galleryTerminal(l.root, LONG_NAME, 'Grew up by the sea; came down the lift once, and stayed to see how it ends.');
  }),
  runScreen('console', 'night', 'night', 'both', (l, s) => {
    drawRun(l, s, {});
    new DevConsole(l.root).open('console.open', true, noop);
  }),
  // Beta stage 11: the endings' special screens over a filming scene: Not Responding's black, Sunset's camera with the
  // dev's line over the top bar, Swap's monitor, Stand-In's slip, Recycle Bin's bar half full of 11 items, MAZE!!'s
  // credits all up, and White's void at full.
  endFxScreen('endfx-crash', 'day', 'day', 'desktop', { crash: fxOn('on') }, 1),
  endFxScreen('endfx-camera', 'dusk', 'base', 'both', { camera: fxOn('on') }, 1, (l) => new DevCaption(l.root).show(finalText(S5.sunset.lines[0]!.text), null, true)),
  endFxScreen('endfx-monitor', 'day', 'day', 'both', { monitor: fxOn('on') }, 1),
  endFxScreen('endfx-slip', 'day', 'base', 'both', { slip: fxOn('double') }, 1),
  endFxScreen('endfx-bar', 'night', 'night', 'both', { bar: fxOn('on', 10) }, 5),
  endFxScreen('endfx-credits', 'night', 'night', 'desktop', { credits: fxOn('on', 8) }, 8),
  endFxScreen('endfx-white', 'day', 'day', 'desktop', { white: fxOn('on', 2) }, 2),
  runScreen('fade-caught', 'night', 'night', 'desktop', (l, s) => {
    drawRun(l, s, { hud: { story: { objective: OBJECTIVES.kill, meter: null, items: null } } });
    new Blackout(l.fade).start(0, noop, DEATH_CAPTION); // black at once with the caption, as a death's reload starts
  }),
  {
    id: 'rotate', ...modes('touch'), bg: 'base',
    mount(root) {
      const gate = new RotateGate(root, () => true, noop);
      // The card is up only while a touch device is held upright; the gallery shoots landscape sizes too, so it is put up
      // whichever way the window is.
      if (!gate.isOpen) root.querySelector<HTMLElement>('.rotate-gate')!.hidden = false;
    },
  },

  ...ENDINGS_B_GALLERY, // beta stage 12

  // Beta 15d: asleep by day (the veil over the world, the clock running fast above it).
  runScreen('day-sleep', 'day', 'day', 'both', (l, s) => {
    drawRun(l, s, { use: { kind: 'story', use: 'getUp', ...LOOP_UI.getUp }, hud: { duty: DAY_DUTY, story: dayStory } });
    new DaySleepVeil(l.root).show(true);
  }),

  // Touch
  runScreen('touch-play', 'day', 'day', 'touch', (l, s, d) => {
    drawRun(l, s, { use: { kind: 'page', page: 2 }, hud: { duty: DAY_DUTY, story: dayStory } });
    // The stick shows only while a thumb holds it: drawn here where a thumb pushing up and to the right would put it.
    const ring = l.root.querySelector<HTMLElement>('.touch-stick');
    const knob = l.root.querySelector<HTMLElement>('.touch-knob');
    if (ring && knob) {
      ring.hidden = false;
      const vh = d.defaultView?.innerHeight ?? 820;
      ring.style.transform = `translate(150px, ${Math.round(vh * 0.72)}px)`;
      knob.style.transform = `translate(${Math.round(CONFIG.TOUCH.stickRadius * 0.45)}px, ${-Math.round(CONFIG.TOUCH.stickRadius * 0.6)}px)`;
    }
  }),
];

/** The script terminal with every page held, `name` and `line` typed and [ PRINT ] pressed: refused, or page 7 printed. */
function galleryTerminal(root: HTMLElement, name: string, line = ''): void {
  const t = new ScriptTerminal(root);
  t.open({ reply: (n, b) => terminalReply(n, b, { pages: [true, true, true, true, true, true], extra: [] }) }, noop);
  const field = (cls: string): HTMLInputElement => root.querySelector<HTMLInputElement>(`.script-terminal .${cls} .dev-input`)!;
  field('dev-field-name').value = name;
  field('dev-field-line').value = line;
  field('dev-field-name').dispatchEvent?.(new Event('input'));
  root.querySelector<HTMLButtonElement>('.script-terminal .dev-primary')!.disabled = false;
  root.querySelector<HTMLButtonElement>('.script-terminal .dev-primary')!.click();
}

/** An effect's cue at scene time 0, changing over `over` seconds (0: at once). */
function fxOn(state: string, over = 0): FxOn {
  return { state, at: 0, over };
}

/**
 * An ending's special screen (beta stage 11) as a filming scene shows it: the run as a scene leaves it, the overlay's bars
 * in, and the screens the effects `active` show at scene time `t` (story/endingFx), Recycle Bin's count 11 items; `then`
 * adds what the scene shows over them.
 */
function endFxScreen(id: string, when: When, bg: GalleryBg, m: Modes, active: FxActive, t: number, then?: (l: RunLayer) => void): GalleryScreen {
  return runScreen(id, when, bg, m, (l, s, doc) => {
    drawRun(l, s, { reason: 'scene', mapHeld: true });
    const frame = { letterbox: CONFIG.SCENES.letterbox, fade: 0, flash: 0, card: null, skip: 0, live: null, line: null, filming: true };
    new CutsceneOverlay(l.root).show(frame);
    sceneLengths(l.root, doc, frame.letterbox);
    new EndingFxView(l.root).show(fxScreens(active, t, { items: 11 }));
    then?.(l);
  });
}

/** A plate's text with no flash, not named, at its usual pace. */
function plateText(plate: string, line: string | null): PlateText {
  return { plate, named: false, line, slow: false, flash: false };
}

/**
 * The lengths Game.showScene keeps on the run's layer beside the overlay: the bar's height, and how far up from the
 * bottom the subtitle rows reach. The touch Skip target and the skip ring sit over the higher of the two.
 */
function sceneLengths(root: HTMLElement, d: Document, letterbox: number): void {
  const height = d.defaultView?.innerHeight ?? 0;
  root.style.setProperty('--cutscene-bar', `${letterboxPx(height, letterbox)}px`);
  let top = height;
  for (const row of root.querySelectorAll<HTMLElement>('.cutscene-row')) if (!row.hidden) top = Math.min(top, row.getBoundingClientRect().top);
  root.style.setProperty('--cutscene-subs', `${Math.ceil(height - top)}px`);
}

/** Rook's first words to the newcomer, as people/talk opens them on day 1; a stand-in should the script say nothing then. */
function galleryTalk(): TalkView {
  const st = newPeople();
  const opened = openTalk(scriptFor('rook'), {
    npc: 'rook', trust: st.trust.rook, day: 1, act: 1, phase: 'day', flags: {}, carrying: null, meeting: true, dutyToday: false,
    name: null, rescue: 'none', stores: st.stores,
  });
  if (opened?.kind === 'talk' && opened.view.replies.length > 0) return opened.view;
  return {
    npc: 'rook', node: 'gallery', lines: ['You made it up. Good. Breathe for a moment; nobody here will rush you.'],
    replies: [{ text: 'Where am I?', index: 0 }, { text: 'Who are you?', index: 1 }, { text: 'I need to sit down.', index: 2 }],
  };
}
