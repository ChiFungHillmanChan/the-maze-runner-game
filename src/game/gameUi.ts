import { CONFIG } from '../config';
import { tr } from '../core/i18n';
import { PHASE_LENGTH, type TimePoint } from '../core/clock';
import { CELL_COUNT, worldToCell, type Walls } from '../core/grid';
import { MapMemory, viewRange, visibleCells } from '../core/mapMemory';
import { exitUnlocked, type RunState } from '../core/rules';
import { isYard } from '../core/sectors';
import { blockingKey, stateIndexAt, wallEpoch, wallsAt } from '../core/timeline';
import type { World } from '../core/world';
import type { BoardView } from '../people/board';
import { npcDef } from '../people/cast';
import { isAlive } from '../people/lives';
import { DUTY_BOARD_FACE, type DutyBoardWords } from '../people/dutyBoard';
import { CHART_BOARD } from '../people/runnerPlaces';
import type { MapStage } from '../people/runnerTypes';
import type { PeopleSave, PeopleState } from '../people/state';
import type { TaskRun } from '../people/tasks';
import type { GuidePoint, GuideTrail } from '../render/guideTrail';
import type { StoryHud } from '../story/beat';
import { hudClock } from '../story/hudClock';
import { EMPTY_TAB, pinLine, pinnedCard, pinTarget, type MissionBoardView, type MissionsTabView } from '../story/missionBoard';
import { ChartBoardPanel, boardLines, boardLocks } from '../ui/chartBoard';
import { DialoguePanel } from '../ui/dialogue';
import { EndingCard } from '../ui/endingCard';
import type { GlowView } from '../ui/glowMarks';
import { ExitPanel, ExitPanelModel } from '../ui/exitPanel';
import { GunHud } from '../ui/gunHud';
import { Hud, hudDay } from '../ui/hud';
import { Journal } from '../ui/journal';
import { penRefusal, type SketchArgs } from '../ui/mapSketch';
import { surveyChart } from '../ui/mapSurvey';
import { MiniMap, miniMapShown } from '../ui/miniMap';
import { DutyBoardPanel } from '../ui/dutyBoard';
import type { BoardTab, DutyBoardView } from '../story/dutyBoard';
import { S14 } from '../story/script/s14';
import { Blackout, Fade, PageOverlay, pageCloseHint } from '../ui/overlays';
import { peopleRows, type PeopleRow } from '../ui/peopleTab';
import { TaskHud } from '../ui/taskHud';
import { TouchSource } from '../ui/touchControls';
import type { DevSave } from '../story/devlog';
import { devNote, nextTodo, type TodoCard } from '../story/todos';
import { isBelow } from '../story/burrow';
import { buttonHere, lidShut } from '../story/lift';
import { LIFT_TOAST } from '../story/script/s18lift';
import { NO_CARD, apart, arrowIndex, guideFor, trailLeads, undergroundGuide, wayIn, whereAlong, whereMetres, whereText, type DutyGuideView, type Guide, type GuideTarget, type UndergroundView } from './guide';
import { withLost } from './lostCard';
import { NameTags } from '../ui/nameTags';
import { guidePath, pathLength, pointAhead } from './guidePath';
import type { InputFrame } from './input';
import type { Interaction } from './interact';
import type { NightFlow } from './nightFlow';
import type { PlayerState } from './player';
import { WallTick } from './wallTick';

/** Real seconds between map updates: what the player sees is taken in, and the journal or mini map redrawn, this often. */
const MAP_TICK = 0.25;

/** Real seconds between the Today card's guide being worked out afresh, when nothing it hangs on has changed. */
const GUIDE_TICK = 0.25;
/** Real seconds at least between two of the trail's paths (spec §5: at most twice a second). */
const PATH_EVERY = 0.5;
/** A target that moves this many metres (someone walking) is a new one for the trail. */
const TARGET_MOVE = 1;
/** Metres along the trail the card's arrow looks: past a step's wobble, short of the bend after next. */
const ARROW_AHEAD = 6;

/** Between the toasts raised in one frame, shown as one. */
const TOAST_JOIN = ' · ';

/** Whether two wall sets stand alike, edge for edge. */
function sameWalls(a: Walls, b: Walls): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** The Chart House board, and the duty board, are put away once the player is this many metres past their reach (MAP.boardReach, DUTIES.reach). */
const BOARD_WALK_OFF = 1;

/** What E or the Use button would do this frame: an Interaction in reach, or stepping out of the vines. */
export type UseTarget = Interaction | { kind: 'stepOut' };

/** The uses whose words never change. */
const USE: Record<Exclude<UseTarget['kind'], 'talk' | 'duty' | 'task' | 'cookhouse' | 'runnerTest' | 'story' | 'break' | 'truck'>, { prompt: string; verb: string }> = {
  page: { prompt: 'Take the page', verb: 'Take' },
  hide: { prompt: 'Hide', verb: 'Hide' },
  stepOut: { prompt: 'Step out', verb: 'Step out' },
  bedroll: { prompt: 'Sleep until dawn', verb: 'Sleep' },
  exit: { prompt: 'Use the panel', verb: 'Panel' },
  board: { prompt: 'Read the duty board', verb: 'Read' },
  chartBoard: { prompt: 'Read the Chart House board', verb: 'Read' },
};

/** The serving table's words: eating at a meal, or a bowl to give someone. */
const SERVE = { eat: { prompt: 'Eat a meal', verb: 'Eat' }, bowl: { prompt: 'Take a bowl to give someone', verb: 'Take a bowl' } } as const;

/**
 * A use's prompt, without its key hint, and its verb on the touch Use button: a talk names who it is with, a station
 * with work says what it begins, a running task's station says what its step does there, the serving table says
 * Eat or Take a bowl, and the story's uses say what the story wrote for them.
 */
export function useText(t: UseTarget): { prompt: string; verb: string } {
  if (t.kind === 'talk') return { prompt: `Talk to ${t.name ?? npcDef(t.npc).name}`, verb: 'Talk' };
  if (t.kind === 'duty') return { prompt: t.prompt, verb: 'Work' };
  if (t.kind === 'task' || t.kind === 'story' || t.kind === 'break' || t.kind === 'truck') return { prompt: t.prompt, verb: t.verb };
  if (t.kind === 'cookhouse') return t.eat ? SERVE.eat : SERVE.bowl;
  if (t.kind === 'runnerTest') return { prompt: t.again ? 'Run the course again' : 'Take the wayfinder trial', verb: 'Run' };
  return USE[t.kind];
}

/**
 * What the exit says while its panel does nothing, or null when it is there to use: its own line while the dial is cold
 * (C22: by day, or after dark before the final run), else dark until every page is held.
 */
function panelShut(t: UseTarget, pages: boolean[]): string | null {
  if (t.kind !== 'exit') return null;
  if (t.cold !== undefined) return t.cold;
  return exitUnlocked(pages) ? null : `The panel is dark (${pages.filter(Boolean).length}/${CONFIG.PAGES} pages)`;
}

/** The HUD prompt for `t`: 'E  Take the page' and so on. In touch mode the Use button carries the verb, so no key hint. */
export function promptText(t: UseTarget, pages: boolean[], touch: boolean): string {
  const shut = panelShut(t, pages);
  if (shut !== null) return shut;
  const text = useText(t).prompt;
  return touch ? text : `E  ${text}`;
}

/** The touch Use button's label for `t`, or null (dimmed) while nothing is in reach or the panel does nothing. */
export function useLabel(t: UseTarget | null, pages: boolean[]): string | null {
  return t === null || panelShut(t, pages) !== null ? null : useText(t).verb;
}

/**
 * What the map knows at a time: how far it has reached, the cells it holds (own sight, from stage 1 the chart), and
 * the Chart House board, which the Schedule tab reads and the map's locks come from.
 */
export interface MapKnowledge {
  stage: MapStage;
  memory: MapMemory;
  board?: BoardView;
}

/** Whether the board's lines call the coming night "tonight" at `tp` (chartBoard boardLines): by day and at dusk of its own day. */
const isTonight = (v: BoardView, tp: TimePoint): boolean => (tp.phase === 'day' || tp.phase === 'dusk') && v.next.night === tp.day;

/** Whether the player at (`x`, `z`) has walked off from the Chart House board: past its reach by BOARD_WALK_OFF. */
export const walkedOffBoard = (x: number, z: number): boolean =>
  Math.hypot(x - CHART_BOARD.x, z - CHART_BOARD.z) > CONFIG.MAP.boardReach + BOARD_WALK_OFF;

/** Whether the player at (`x`, `z`) has walked off from the duty board: past its reach by BOARD_WALK_OFF. */
export const walkedOffDutyBoard = (x: number, z: number): boolean =>
  Math.hypot(x - DUTY_BOARD_FACE.x, z - DUTY_BOARD_FACE.z) > CONFIG.DUTIES.reach + BOARD_WALK_OFF;

/**
 * E or Esc puts an open Chart House board away, and the E goes no further, so it neither reads the board again nor
 * uses anything else this frame. The board holds nobody still.
 */
export function boardKeys(board: { readonly isOpen: boolean; close(): void }, input: InputFrame): void {
  if (!board.isOpen || !(input.interact || input.pause)) return;
  board.close();
  input.interact = false;
}

/** The People tab's rows without the dead (C9): peopleTab is frozen, so they are left out here. */
export function livingRows(rows: readonly PeopleRow[], people: PeopleSave): PeopleRow[] {
  return rows.filter((r) => isAlive(people, r.id));
}

/** What the story gives the UI each step: see GameUi.storyView. */
export interface StoryView {
  hud: StoryHud | null;
  /** The mission board as it stands (StorySystem.boardView, with no Today or Tonight lines): the HUD pin reads it. */
  board: MissionBoardView;
  missions: MissionsTabView;
  overheard: readonly string[];
  /**
   * Where the person a pinned person's card is for stands now (SP-6: a story step or a daily ask), while they are about
   * in the Yard; null or left out otherwise. The HUD pin points there (pinTarget).
   */
  pinAt?: { x: number; z: number; label: string } | null;
}

/** A board with nothing on it: the story view's until the story's first step. */
export const EMPTY_BOARD: MissionBoardView = { warnings: [], main: null, requests: [], more: [], today: null, tonight: null, pinned: null };

/** The HUD pin's line (Hud's `pin`): the pinned card's stars and title, and where it is. */
export interface HudPin {
  text: string;
  where: string | null;
}

/**
 * A beta run's part in the HUD (beta stage 15b), which Game sets; null (the old story's run, the tests) keeps the old
 * story's HUD. In a beta run the old mission board's pin never shows (the missions graph is gone, spec §1).
 */
export interface BetaHud {
  coach?(g: Guide, tp: TimePoint, touch: boolean, below: boolean, checklist: TodoCard | null): Guide;
  /** Today's first TODO line not done (story/todos nextTodo), or null with none: the Today card's free time and night. */
  todo(day: number): string | null;
  checklist?(tp: TimePoint): TodoCard | null;
  /** Only read while below the lift. */
  underground?(): UndergroundView;
  /** You are out in the grey zone: the Today card, its trail and the line under it are put away (nothing there is the base's). */
  inGrey(): boolean;
  /** Page 7 is printed (the terminal, StorySave.lift.door): the pages chip counts it, out of seven. */
  pageSeven(): boolean;
}

/**
 * The Today card's TODO in a beta run (BetaHud.todo): today's first line not done, or null with none, and null once the
 * dev knows you are human (the Today tab is then their note, and nothing on it is required: §5).
 */
export function betaTodo(dev: DevSave, day: number, idles: number): string | null {
  return devNote(dev, day) === null ? nextTodo(dev, day, idles) : null;
}

/** The parts of a run the in-game UI reads. They live as long as the run does. */
export interface UiRun {
  world: World;
  /** The player's own sight, marked at every map tick, map or no map. */
  memory: MapMemory;
  run: RunState;
  player: PlayerState;
  night: NightFlow;
  /** Who the newcomer has met and their trust: the journal's People tab. */
  people: PeopleState;
  /** What the map shows at `tp` (the runners'). Without it the map is own sight at stage 1, as before Phase 3. */
  knowledge?: (tp: TimePoint) => MapKnowledge;
  /** The guide's footprint trail in the run's scene, which the Today card's path is laid on. Without it, the card alone. */
  trail?: Pick<GuideTrail, 'setPath'>;
  /** The duties as the guide reads them (DutySystem). Without them the card knows no duty or task. */
  duties?: { readonly runner: { readonly run: TaskRun | null }; guideView(tp: TimePoint, from: GuidePoint): DutyGuideView };
}

/**
 * One run's in-game UI: the HUD, mini map, journal, page overlay, exit panel, Chart House board, talk panel, task
 * panel, fade and touch controls, all built into one layer of #ui that dispose() removes. Game drives it: the journal
 * toggle, the 4 Hz map tick, the HUD each frame, and toasts. The talk panel is the people's (PeopleSystem opens and
 * closes it), and the task panel and the duty line the duties' (DutySystem fills them), so closeOverlays leaves them be.
 */
export class GameUi {
  readonly root: HTMLElement;
  readonly journal: Journal;
  readonly pageOverlay: PageOverlay;
  readonly exitPanel: ExitPanel;
  /** The Chart House board, read where it hangs: it holds neither the player nor the clock. */
  readonly board: ChartBoardPanel;
  /** The mission board, read at the duty board (spec 9.8): Game holds the run under it and frees the mouse while it is open. */
  /** The duty board (beta stage 04, ui/dutyBoard), in the old mission board's shell and place. */
  readonly missionBoard: DutyBoardPanel;
  /** A conversation's lines and replies. */
  readonly dialogue: DialoguePanel;
  /** Each person's name over their head. */
  readonly nameTags: NameTags;
  /** The running duty task: what it asks, and how far along it is. */
  readonly taskHud: TaskHud;
  /** The gun's crosshair, count and label at the exit (stage 6): hidden until the gun is up. */
  readonly gun: GunHud;
  /** Sleeping and being caught: time stands still under it. */
  readonly blackout: Blackout;
  /** An ordinary ending's card the first time (spec 10.1), over the reload's black: the run is held while it is up. */
  readonly endingCard: EndingCard;
  /** The touch controls; hidden unless touch mode is on. */
  readonly touchSource: TouchSource;
  /** What E or Use would do this frame; the HUD prompt and the Use button follow it. */
  use: UseTarget | null = null;
  /** What the story shows the player, set by the story system each step: the HUD's lines, the Missions tab and Overheard. */
  storyView: StoryView = { hud: null, board: EMPTY_BOARD, missions: EMPTY_TAB, overheard: [] };
  /** True while the story holds the night (the final run): the clock stands still, so the HUD shows no countdown. */
  clockHeld = false;
  /** Range of a jump from the current wall top, or zero without a running or walking take-off. */
  jumpCells = 0;
  /** Today's duty line under the day, or null (DutySystem sets it). */
  duty: string | null = null;
  /**
   * The run line under the day, which wins over the duty line while set: a runner test running, or a runner day's run
   * (RunnerSystem sets it).
   */
  runLine: string | null = null;
  /**
   * Whether a tap on the mini map may open the journal now. RunControl sets the rule (miniMapTapOpens: only when the
   * Journal button would); until it does, taps do nothing.
   */
  miniMapTaps: () => boolean = () => false;
  /**
   * The glow (spec 7.2), or null for none (GlowFlow sets it): the HUD's line while its level is above 0, and the
   * Husks' footprints on the corner map and the journal's at each map tick.
   */
  glow: GlowView | null = null;
  /** A beta run's part in the HUD (BetaHud), or null for the old story's. */
  beta: BetaHud | null = null;
  /** Touch mode (setTouch). */
  private touch = false;
  private readonly hud: Hud;
  /** The corner map, from stage 1 while the journal is shut. */
  private readonly miniMap: MiniMap;
  /** What the map knows when the run gives no knowledge: own sight at stage 1, the map as it was before Phase 3. */
  private readonly ownSight: MapKnowledge;
  /** The mini map's sketch args, kept across ticks: each tick sets the memory and the state index in place. */
  private readonly miniArgs: SketchArgs;
  private readonly fade: Fade;
  /** The toasts raised since the last HUD update, in order, each once: it shows them as one, so none hides another. */
  private readonly toasts: string[] = [];
  /** One of them is something a person says. */
  private toastWords = false;
  /** Real seconds to the next map update. */
  private readonly mapTick = new WallTick(MAP_TICK);
  private lastEdits: RunState['edits'];
  private lastCore = false;
  /** Debug Alt+M: the journal draws every cell as seen. */
  private mapReveal = false;
  /**
   * The board as it was last opened: its view and whether it said "tonight" (the only thing of the time its lines
   * hold), to tell when it has turned over under a reader without making its lines again.
   */
  private boardShown: { view: BoardView; tonight: boolean } | null = null;
  /** Which board the panel was last opened on: the duty board's papers are never swapped for the Chart House board's at the map tick. */
  private reading: 'chart' | 'duty' = 'chart';
  /** Whether the board was open at the last map step: a change redraws the mini map that frame (it hides while the board is up). */
  private boardWasUp = false;
  /** A scene holds the map (holdMap): the mini map stays hidden and the board shut until it lets go. */
  private mapHeld = false;
  /** Set when a page opens: a movement key already held then must be let go before a press closes the page. */
  private pageMoveLatch = false;
  /**
   * The walls as the last map tick had them (stepMap's wallsAt): the trail's way through the maze. A new object only when
   * they stand otherwise than before (a wall moved, a gate shut), so a new one is what the trail's path is laid afresh for.
   */
  private walls: Walls | null = null;
  /** The Today card's guide (game/guide), and the real seconds until it is worked out afresh. */
  private guide: Guide | null = null;
  private guideIn = 0;
  /** Real seconds left in the sprint's shorter view of the Today card. */
  private compactFor = 0;
  /** What the guide was last worked out from that makes it due at once when it changes: a task's count, the story's lines. */
  private readonly guideKey = {
    run: null as TaskRun | null, step: -1, progress: -1, carrying: false, objective: null as string | null, target: null as string | null, touch: false,
    pin: null as string | null, held: false, below: false, stirring: false, lit: false, crouched: false, canRide: false,
    phase: null as TimePoint['phase'] | null, day: -1,
  };
  /** The trail's path now (null for none), its length from its second point on, and what it was laid for. */
  private path: GuidePoint[] | null = null;
  private pathTail = 0;
  private pathIn = 0;
  private pathCell = -2;
  private pathTarget: GuideTarget | null = null;
  private pathWalls: Walls | null = null;
  /** The player's cell at the last HUD update, and whether it is out in the maze (where the trail leads less: trailLeads). */
  private leadCell = -2;
  private inMaze = false;
  /** The where line as last made, and what it was made from, so an unchanged one is not made again. */
  private readonly whereShown = { label: '', arrow: -2, metres: -2, text: null as string | null };
  /** Where the trail leads next, for the where line's arrow: one object, written over each frame. */
  private readonly ahead = { x: 0, z: 0 };
  /** The HUD pin as last made, and what it was made from, likewise. */
  private readonly pinShown = { id: '', label: null as string | null, arrow: -2, metres: -2, pin: null as HudPin | null };

  constructor(uiRoot: HTMLElement, private readonly r: UiRun, onEscape: () => void, onWrongCode: () => void) {
    const doc = uiRoot.ownerDocument;
    this.root = uiRoot.appendChild(Object.assign(doc.createElement('div'), { className: 'game-ui' }));
    this.nameTags = new NameTags(this.root); // first, so every panel and overlay draws over the names
    this.root.append(Object.assign(doc.createElement('div'), { className: 'crosshair' }));
    this.touchSource = new TouchSource(this.root);
    this.hud = new Hud(this.root);
    this.miniMap = new MiniMap(this.root, this.tapMiniMap);
    this.taskHud = new TaskHud(this.root);
    this.gun = new GunHud(this.root);
    this.board = new ChartBoardPanel(this.root);
    this.missionBoard = new DutyBoardPanel(this.root);
    this.journal = new Journal(this.root);
    this.pageOverlay = new PageOverlay(this.root);
    this.exitPanel = new ExitPanel(this.root, new ExitPanelModel(r.world.code), onEscape, onWrongCode);
    this.dialogue = new DialoguePanel(this.root);
    this.fade = new Fade(this.root);
    this.blackout = new Blackout(this.fade);
    this.endingCard = new EndingCard(this.root); // a menu layer: over the fade
    this.ownSight = { stage: 1, memory: r.memory };
    this.miniArgs = { world: r.world, memory: r.memory, run: r.run, player: r.player, stateIndex: 0 };
  }

  /**
   * Touch mode on or off: prompts drop their key hints, a tap closes a page, the journal's pages scroll, and the mini
   * map shrinks and takes taps.
   */
  setTouch(on: boolean): void {
    this.touch = on;
    this.root.classList.toggle('touch-mode', on);
    this.journal.setTouch(on);
    this.miniMap.setTouch(on);
  }

  /** What the Today card speaks for now, or null before the first. */
  get cardSource(): Guide['source'] | null {
    return this.guide?.source ?? null;
  }

  /** The player is hidden in the vines, where the journal does not open. */
  get playerHidden(): boolean {
    return this.r.night.hiddenIn >= 0;
  }

  /** A toast on the next HUD update, with any others raised before it (TOAST_JOIN). */
  notify(text: string): void {
    if (!this.toasts.includes(text)) this.toasts.push(text);
  }

  /** A toast of what a person says, up long enough to be read as speech (ui/hud WORDS_MS). */
  notifyWords(text: string): void {
    this.notify(text);
    this.toastWords = true;
  }

  /** A person's words are up as a toast, or come up with the next HUD update: the dev waits for them (DevVoice). */
  get wordsUp(): boolean {
    return this.toastWords || this.hud.wordsUp;
  }

  /**
   * The Chart House board, open on its view of the night at `tp`. While it is open, the map tick shows it afresh when
   * what it says turns over (at nightfall), so a reader's lines are never a night old.
   */
  openBoard(view: BoardView, tp: TimePoint): void {
    this.reading = 'chart';
    this.boardShown = { view, tonight: isTonight(view, tp) };
    this.board.open(boardLines(view, tp, this.r.world));
    this.miniMap.show(false); // from this frame: the mini map's corner would cover the sheet's
  }

  /**
   * The duty board (beta stage 04, in the mission board's place), open on `view` under `heading`. The mini map goes from this frame, as it does for the
   * Chart House board: its corner covers the sheet's, and in touch mode it takes the taps meant for the sheet's Close.
   * The board holds the run, so the next map step, once it is shut, brings the mini map back.
   */
  openMissionBoard(view: DutyBoardView, heading: string, tab?: BoardTab): void {
    this.missionBoard.open(view, heading, tab);
    this.miniMap.show(false);
  }

  /**
   * The duty board's papers, open to read (main's base detail, part 2). Its words are the day's and do not turn over at
   * nightfall, so it keeps no view to refresh, and the map tick leaves it be; it is put away on a walk off from its own
   * face (walkedOffDutyBoard). In the beta nothing opens it: E at the board opens the mission board (openMissionBoard),
   * which wins there; the board's words are painted on it in the yard (BaseProps.showDutyBoard).
   */
  openDutyBoard(words: DutyBoardWords): void {
    this.reading = 'duty';
    this.boardShown = null;
    this.board.openDuty(words);
    this.miniMap.show(false); // as openBoard: the mini map's corner would cover the sheet's
  }

  /**
   * A scene is filmed (on) or over: on, the board is put away and the mini map hidden at once, and the map steps keep
   * it hidden while held; off, the next map step shows it again. Only a change does anything, so Game can say it every
   * frame.
   */
  holdMap(on: boolean): void {
    if (on === this.mapHeld) return;
    this.mapHeld = on;
    if (on) {
      this.board.close();
      this.miniMap.show(false);
    } else this.mapTick.reset(); // the mini map back on the next map step
  }

  /** Tab opens the journal on its last tab or closes it. The board is put away, as it is when the journal opens. Time runs on either way. */
  toggleJournal(hints = false): void {
    if (this.journal.isOpen && (!hints || this.journal.tab === 'endings')) this.journal.close();
    else {
      this.board.close();
      this.journal.open(hints ? 'endings' : this.journal.tab);
    }
    this.mapTick.reset(); // draw it, or the mini map back in its place, this frame
  }

  /**
   * M: the journal opens on the map in draw mode, sketched this frame, and Game pauses the run while it draws. With no
   * map yet it toasts why (penRefusal) and returns false.
   */
  openPen(): boolean {
    const refusal = penRefusal(this.journal.stage);
    if (refusal !== null) {
      this.notify(refusal);
      return false;
    }
    this.board.close();
    this.mapTick.reset(); // draw it this frame
    return this.journal.openPen();
  }

  /** A tap on the mini map (touch mode) opens the journal on the map, drawn this frame, when miniMapTaps allows. */
  private readonly tapMiniMap = (): void => {
    if (!this.miniMapTaps()) return;
    this.board.close();
    this.journal.open('map');
    this.mapTick.reset();
  };

  /** Debug Alt+M. */
  toggleMapReveal(): void {
    this.mapReveal = !this.mapReveal;
    this.mapTick.reset();
  }

  /**
   * Every frame, an open board is put away once the player has walked off from it. Then four times a second, and on
   * the frame a vault door or a lock starts or stops blocking (blockingKey): mark the cells in view as seen at the
   * current walls (at every stage), give the Husks those walls, then read what the map knows: its stage and board go
   * to the journal with the glow, an open journal is redrawn from them, and with the journal shut the mini map shows
   * them, and the glow's footprints, from stage 1.
   */
  stepMap(dt: number, tp: TimePoint): void {
    const { world, memory, run, player, night, people } = this.r;
    if (this.board.isOpen && (this.reading === 'duty' ? walkedOffDutyBoard : walkedOffBoard)(player.x, player.z)) this.board.close();
    if (this.board.isOpen !== this.boardWasUp) {
      this.boardWasUp = this.board.isOpen;
      this.mapTick.reset(); // the mini map hides with the board, and comes back with it, on this step
    }
    // The gates held or let go (the final run) change the walls at once: the tick is due on that frame (Task 16).
    if (this.lastEdits !== run.edits || this.lastCore !== run.coreDoorOpen) {
      this.lastEdits = run.edits;
      this.lastCore = run.coreDoorOpen;
      this.mapTick.reset();
    }
    if (!this.mapTick.due(dt, blockingKey(world, tp, run.gatesHeld === true), wallEpoch(tp, run.gatesHeld))) return;
    const k = stateIndexAt(tp);
    const walls = wallsAt(world, tp, run);
    // One topology identity for the trail, the Husks, camera visibility and indirect light. A map
    // refresh in an unchanged corridor must not rebuild the light field and visibility mask.
    if (this.walls === null || !sameWalls(this.walls, walls)) this.walls = walls;
    night.setWalls(this.walls);
    memory.markSeen(visibleCells(walls, player.x, player.z, viewRange(tp.phase, night.lanternOn)), k);
    const known = this.r.knowledge?.(tp) ?? this.ownSight;
    this.journal.setStage(known.stage);
    this.journal.setBoard(known.board ?? null);
    const shown = this.boardShown;
    if (this.board.isOpen && this.reading === 'chart' && known.board && (shown?.view !== known.board || shown.tonight !== isTonight(known.board, tp))) {
      this.openBoard(known.board, tp);
    }
    const seen = this.mapReveal ? new MapMemory(new Array<number>(CELL_COUNT).fill(k)) : known.memory;
    // A vault is marked from the player's own sight alone (P3-X33): what markSeen writes, or the whole map under the reveal.
    const own = this.mapReveal ? seen : memory;
    this.journal.setGlow(this.glow);
    const survey = this.journal.survey?.();
    if (survey) this.journal.setChart(surveyChart(world, memory, run, tp, survey, worldToCell(player.x, player.z), this.journal.mapPin));
    if (this.journal.isOpen) {
      const view = this.beta ? { ...this.storyView, checklist: this.beta.checklist?.(tp) ?? null } : this.storyView;
      this.journal.render(world, seen, run, player, k, livingRows(peopleRows(people, tp.day), people), tp, own, view);
    }
    const mini = miniMapShown(known.stage, this.journal.isOpen || this.board.isOpen || this.missionBoard.isOpen || this.mapHeld);
    this.miniMap.show(mini);
    if (mini) {
      const a = this.miniArgs;
      a.memory = seen;
      a.own = own;
      a.stateIndex = k;
      a.tp = tp;
      a.locks = known.board ? boardLocks(known.board) : undefined;
      a.glow = this.glow;
      a.chart = this.journal.chart;
      this.miniMap.render(a, known.stage === 3);
    }
  }

  /**
   * The HUD, every frame, `dt` real seconds after the last: the Today card's guide (worked out a few times a second, or
   * at once when a task's count or the story's lines change), its where line and the trail's path (stepTrail). While the
   * card shows a task the task panel hides, and while it shows the duty or the run the line under it does: nothing is
   * shown twice. While the story holds the gates or the night (storyHolds) the duty's and the run's line is not shown at
   * all, as the card offers neither (guideFor), and a guide with nothing to say (`none`) puts the card away.
   */
  updateHud(tp: TimePoint, dt = 0): void {
    const { player, run, night } = this.r, beta = this.beta;
    const grey = beta?.inGrey() === true, seven = beta?.pageSeven() === true;
    const below = isBelow(player.x, player.z) ? beta?.underground?.() : undefined;
    const button = below && buttonHere(below.dev, tp);
    // The wake clears the meter as the rollback begins. Don't switch back to the sleeping hint under the caption.
    const guide = grey || (below && this.blackout.active) ? NO_CARD : this.stepGuide(tp, dt, below, button && below?.lift.motion.at === 'bottom');
    // A patched use still returns an explanation when pressed. Don't advertise it as an exit.
    let blocked: string | null = null;
    if (below && this.use?.kind === 'story') {
      if (this.use.use === 'liftUp' && !button) blocked = LIFT_TOAST.nobutton;
      if (this.use.use === 'shaftClimb' && lidShut(below.dev, tp)) blocked = LIFT_TOAST.lid;
    }
    const task = guide.source === 'task';
    this.taskHud.absorb(task || !!below);
    const duty = this.runLine ?? this.duty;
    const lineInCard = guide.source === 'run' || ((task || guide.source === 'duty') && this.runLine === null);
    const where = this.whereLine(guide, this.stepTrail(guide, dt));
    // Brief breaks in a sprint should not make the card spring open at every turn.
    this.compactFor = player.noisy ? 0.6 : Math.max(0, this.compactFor - dt);
    this.hud.update({
      yaw: player.yaw,
      stamina: player.stamina,
      winded: player.winded,
      touch: this.touch,
      jumpCells: this.jumpCells,
      compactGuide: this.compactFor > 0,
      day: hudDay(tp),
      phase: tp.phase,
      phaseProgress: tp.t / PHASE_LENGTH[tp.phase],
      pages: run.pages.filter(Boolean).length + (seven ? 1 : 0),
      pagesOf: seven ? CONFIG.PAGES + 1 : CONFIG.PAGES,
      prompt: blocked ?? (this.use && this.promptFor(this.use)),
      toast: this.toasts.length > 0 ? this.toasts.join(TOAST_JOIN) : null, toastWords: this.toastWords,
      hide: night.hideMeter(),
      crouched: player.crouched,
      fed: player.sprintScale > 1,
      duty: lineInCard || below || grey || this.storyHolds() ? null : guide.source === 'todo' && duty ? [tr('Free time'), tr(duty)].join(' · ') : duty,
      story: this.storyView.hud,
      clockHeld: this.clockHeld,
      clock: hudClock(tp, this.clockHeld),
      guide: guide.source === 'none' ? null : guide,
      where,
      task: task ? this.taskHud.state : null,
      pin: beta ? null : this.hudPin(guide),
      glow: (this.glow?.level ?? 0) > 0,
    });
    this.toasts.length = 0;
    this.toastWords = false;
    this.touchSource.setUse(blocked ? null : useLabel(this.use, run.pages));
    this.touchSource.setCrouched(player.crouched);
  }

  /**
   * The guide, worked out afresh GUIDE_TICK s after the last time, or at once when what the card counts or quotes has
   * changed: the task running, its step, count or load, the story's objective or the place it points at, touch mode, the
   * board's pin, the story taking or letting go of the night or the gates (else the day's run stays on the card for a
   * tick as the exit night begins), and on a run day the run line it shows. Else the last one, so nothing is made on
   * most frames.
   */
  private stepGuide(tp: TimePoint, dt: number, below?: UndergroundView, canRide = false): Guide {
    const { player, people, night } = this.r, story = this.storyView.hud, k = this.guideKey;
    this.guideIn -= dt;
    if (below) {
      const stirring = story?.meter?.label === 'Stirring', lit = night.lanternOn, crouched = player.crouched;
      if (k.below && this.guide && this.guideIn > 0 && k.stirring === stirring && k.lit === lit && k.crouched === crouched
        && k.touch === this.touch && k.canRide === canRide && k.phase === tp.phase && k.day === tp.day
        && (this.guide === NO_CARD) === (below.lift.riding !== null)) return this.guide;
      this.guideIn = GUIDE_TICK;
      Object.assign(k, { below: true, stirring, lit, crouched, canRide, touch: this.touch, phase: tp.phase, day: tp.day });
      const g = undergroundGuide(below, tp, people.story.flags, k);
      return (this.guide = this.beta?.coach?.(g, tp, this.touch, true, null) ?? g);
    }
    const task = this.r.duties?.runner.run ?? null, objective = story?.objective ?? null, target = story?.target?.label ?? null;
    const pin = this.storyView.board.pinned, held = this.storyHolds();
    const due = k.below || this.guide === null || this.guideIn <= 0 || task !== k.run || objective !== k.objective || target !== k.target || this.touch !== k.touch
      || pin !== k.pin || held !== k.held
      || (task !== null && (task.stepIndex !== k.step || task.progress !== k.progress || task.carrying !== k.carrying))
      || (this.guide.source === 'run' && this.guide.steps[0]?.text !== this.runLine);
    if (!due) return this.guide!;
    this.guideIn = GUIDE_TICK;
    k.below = false;
    k.run = task;
    k.step = task?.stepIndex ?? -1;
    k.progress = task?.progress ?? -1;
    k.carrying = task?.carrying ?? false;
    k.objective = objective;
    k.target = target;
    k.touch = this.touch;
    k.pin = pin;
    k.held = held;
    const checklist = this.beta?.checklist?.(tp) ?? null;
    const g = withLost(guideFor({
      tp, player, story, held, duties: this.r.duties?.guideView(tp, player) ?? null,
      runLine: this.runLine, flags: people.story.flags, touch: this.touch, pin,
      beta: this.beta ? { todo: this.beta.todo(tp.day), checklist } : null,
    }), story?.lost, tp, player);
    return (this.guide = wayIn(this.beta?.coach?.(g, tp, this.touch, false, checklist) ?? g, worldToCell(player.x, player.z), tp.phase));
  }

  /** The story holds the night or the gates: the exit night from its dusk, the stolen gun's line, below the roots. The day's routine is over. */
  private storyHolds(): boolean {
    return this.clockHeld || this.r.run.gatesHeld === true;
  }

  /**
   * The trail's path to the guide's target: laid afresh when the target changes (another place, or one that walked
   * TARGET_MOVE m), when the player enters another cell, or when the walls stand otherwise than when it was laid (a wall
   * moved or a gate shut across it, or a way opened), at most every PATH_EVERY s; none, and the trail put away, without
   * a target, or out in the maze for a Yard target (trailLeads). Returns the metres along it from the player (to its
   * second point, then on along it), or null for none, when the where line goes as the crow flies.
   */
  private stepTrail(g: Guide, dt: number): number | null {
    const { player } = this.r;
    const cell = worldToCell(player.x, player.z);
    if (cell !== this.leadCell) {
      this.leadCell = cell;
      this.inMaze = cell >= 0 && !isYard(cell);
    }
    const t = trailLeads(g, this.inMaze) ? g.target : null;
    this.pathIn -= dt;
    if (t === null) {
      if (this.pathTarget !== null) {
        this.pathTarget = this.path = null;
        this.r.trail?.setPath(null);
      }
      return null;
    }
    const p = this.pathTarget;
    let moved = p === null || p.label !== t.label;
    if (p !== null && !moved) {
      const dx = p.x - t.x, dz = p.z - t.z;
      moved = Math.sqrt(dx * dx + dz * dz) > TARGET_MOVE;
    }
    if ((moved || this.walls !== this.pathWalls || cell !== this.pathCell) && this.pathIn <= 0) {
      this.pathIn = PATH_EVERY;
      this.pathCell = cell;
      this.pathTarget = t;
      this.pathWalls = this.walls;
      this.path = guidePath(player, t, this.walls);
      this.pathTail = this.path && this.path.length >= 2 ? pathLength(this.path, 1) : 0;
      this.r.trail?.setPath(this.path);
    } else if (moved) return null; // the path is still the old target's
    const path = this.path;
    if (!path || path.length < 2) return null;
    const dx = path[1].x - player.x, dz = path[1].z - player.z;
    return Math.sqrt(dx * dx + dz * dz) + this.pathTail;
  }

  /**
   * The where line for the guide's target (whereText), made again only when its arrow, metres or place change. None
   * while the player and the target are on different floors (one in `_cut/`, the other up top): `_cut/` lies a kilometre
   * off the maze in the world's plan, so the line would point across it (`→ duty board · 990 m`, the endings play-test).
   */
  private whereLine(g: Guide, along: number | null): string | null {
    const t = g.target;
    if (t === null) return null;
    const { player } = this.r, w = this.whereShown;
    if (isBelow(player.x, player.z) !== isBelow(t.x, t.z)) return null;
    const dx = t.x - player.x, dz = t.z - player.z;
    const crow = Math.sqrt(dx * dx + dz * dz), m = whereAlong(along, crow, !this.inMaze && isYard(worldToCell(t.x, t.z)));
    // With footprints laid the arrow says what they say: it pointed through the walls, and straight on where the way bent.
    const toward = along !== null && this.path ? pointAhead(this.path, player, ARROW_AHEAD, this.ahead) : t;
    const metres = whereMetres(t, m, crow, apart(t, player)) ?? -1, arrow = metres < 0 ? -1 : arrowIndex(toward, player, player.yaw);
    if (w.text !== null && w.label === t.label && w.arrow === arrow && w.metres === metres) return w.text;
    w.label = t.label;
    w.arrow = arrow;
    w.metres = metres;
    return (w.text = whereText(t, player, player.yaw, m, toward));
  }

  /**
   * The HUD pin (spec 9.8): the pinned card's line (pinLine) and the where line to its place (pinTarget: for a person's
   * card, the person), as the crow flies; none while the Today card already speaks for that mission, or with no card
   * pinned. Made again only when the card, its place's arrow or its metres change.
   */
  private hudPin(g: Guide): HudPin | null {
    const card = pinnedCard(this.storyView.board);
    if (card === null || g.mission === card.id) return null;
    const t = pinTarget(card, this.storyView.hud?.target, this.storyView.pinAt), { player } = this.r, p = this.pinShown;
    const dx = t === null ? 0 : t.x - player.x, dz = t === null ? 0 : t.z - player.z;
    const crow = Math.sqrt(dx * dx + dz * dz), metres = t === null ? -1 : whereMetres(t, crow, crow) ?? -1;
    const arrow = t === null || metres < 0 ? -1 : arrowIndex(t, player, player.yaw);
    const label = t?.label ?? null, text = pinLine(card);
    if (p.pin !== null && p.id === card.id && p.pin.text === text && p.label === label && p.arrow === arrow && p.metres === metres) return p.pin;
    Object.assign(p, { id: card.id, label, arrow, metres });
    return (p.pin = { text, where: t === null ? null : whereText(t, player, player.yaw) });
  }

  /** The prompt for what the player could interact with. */
  promptFor(t: UseTarget): string {
    return promptText(t, this.r.run.pages, this.touch);
  }

  /** Shows a page just taken, with its glyph and hint. */
  openPage(page: number): void {
    const { world } = this.r;
    this.pageOverlay.open(page, world.code[page - 1], world.pages[page - 1].hint, pageCloseHint(this.touch), S14[page - 1]); // beta 07: the script's words
    this.pageMoveLatch = true;
  }

  /**
   * An open page closes on E (or Use) or a fresh move, and in touch mode on a tap on it (PageOverlay's own); the exit
   * panel closes on E or Esc. Both swallow the E. The Chart House board closes on E or Esc too, swallowing the E, and
   * in touch mode on a tap on it (its own); it holds nobody still.
   * Returns false while an overlay holds the player still.
   */
  overlayKeys(input: InputFrame): boolean {
    if (this.pageOverlay.isOpen) {
      const moving = input.forward !== 0 || input.strafe !== 0;
      if (!moving) this.pageMoveLatch = false;
      if (!input.interact && (!moving || this.pageMoveLatch)) return false;
      this.pageOverlay.close();
      input.interact = false;
      return true;
    }
    if (this.exitPanel.isOpen) {
      if (input.interact || input.pause) this.exitPanel.close();
      input.interact = false;
      return false;
    }
    boardKeys(this.board, input);
    return true;
  }

  closeOverlays(): void {
    this.pageOverlay.close();
    this.exitPanel.close();
    this.board.close();
    this.missionBoard.close();
    this.journal.close();
  }

  /** The run is over: overlays close, and a caught caption left under a black that never lifts goes. */
  endRun(): void {
    this.closeOverlays();
    this.fade.caption(null);
  }

  dispose(): void {
    this.journal.dispose();
    this.exitPanel.dispose();
    this.dialogue.dispose();
    this.root.remove();
  }
}
