import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { toGrid } from '../core/grid';
import { tr } from '../core/i18n';
import { pinAt, type MapPin, type SurveyChart, type SurveyInput } from './mapSurvey';
import type { Layout } from '../core/layout';
import type { Stroke } from '../core/mapMarks';
import type { MapMemory } from '../core/mapMemory';
import type { RunState } from '../core/rules';
import type { World } from '../core/world';
import type { PlayerState } from '../game/player';
import type { BoardView } from '../people/board';
import type { MapStage } from '../people/runnerTypes';
import { boardLines, boardLocks } from './chartBoard';
import { drawGlowMarks, type GlowView } from './glowMarks';
import { PAPER_INKS, glyphCanvas } from './glyphs';
import { clipToWindow, sketchMap, type SketchArgs } from './mapSketch';
import {
  MAP_SPANS, MapGestures, PenState, WHEEL_QUIET_MS, clampView, gridToCanvas, mapScale, penExit, type MapView, type PenDone, type PenTool,
} from './pen';
import { reachedCount, type EndingsBook } from '../story/book';
import { ENDING_IDS } from '../story/ids';
import { isPinId, type PinId } from '../story/ids';
import type { LogRow } from '../story/devLines';
import { EMPTY_TAB, type MissionCard, type MissionsTabView } from '../story/missionBoard';
import { S14 } from '../story/script/s14';
import { S18V } from '../story/script/s18v';
import type { RouteStatus } from '../story/routeProgress';
import { BookPager } from './bookPager';
import type { BookPage } from '../story/endingsBook';
import type { HuskOwner } from '../people/husks';
import type { TodoCard } from '../story/todos';
import { markableIds, missionsHtml, overheardHtml } from './missionsTab';
import { peopleCards, type PeopleRow } from './peopleTab';
import { logHtml } from './logTab';

import type { FieldReport } from '../game/fieldGuide';
import { fieldNotes } from './fieldNotes';

export type JournalTab = 'map' | 'schedule' | 'pages' | 'code' | 'people' | 'missions' | 'log' | 'endings';
export const TABS: readonly JournalTab[] = ['map', 'schedule', 'pages', 'code', 'people', 'missions', 'log', 'endings'];
export const TAB_NAMES: Record<JournalTab, string> = {
  map: 'Map', schedule: 'Schedule', pages: 'Pages', code: 'Code', people: 'People', missions: 'Missions', log: S18V['log.tab'], endings: 'Endings',
};

/** The map's key: a mark as it is drawn, what it means, and how the key draws it (03-journal.css). */
export const MAP_KEY: readonly (readonly [mark: string, text: string, how: string])[] = [
  ['▲', 'You', 'you'],
  ['1', 'A vault. It opens at night.', 'dot'],
  ['?', 'Something odd. Go and look.', 'dot'],
  ['◇', 'A lost thing belongs here.', 'dot'],
  ['', 'Locked now', 'bar'],
  ['×', 'Locks tonight', 'cross'],
  ['', 'Seen before. It may have changed.', 'old'],
];

const NO_TABS: ReadonlySet<JournalTab> = new Set();
const NO_MAP: ReadonlySet<JournalTab> = new Set(['map', 'schedule']);

/**
 * The tabs locked at map stage `stage`: before the runner test (stage 0) there is no map, so the Map tab is locked,
 * and the Schedule tab with it.
 */
export const lockedTabs = (stage: MapStage): ReadonlySet<JournalTab> => (stage === 0 ? NO_MAP : NO_TABS);

/** The tab Q turns to from `tab`: the next one round that is not locked. Opening on a locked tab turns on so too. */
export function nextTab(tab: JournalTab, locked: ReadonlySet<JournalTab>): JournalTab {
  const at = TABS.indexOf(tab);
  for (let i = 1; i < TABS.length; i++) {
    const t = TABS[(at + i) % TABS.length];
    if (!locked.has(t)) return t;
  }
  return tab;
}

/**
 * Whether a card counts in the Missions tab's count, which is of missions: a warning is a state, and a person's card (a
 * story step or a daily ask, SP-6) a view of what the talks and the base hold.
 */
const isMissionCard = (c: MissionCard): boolean => c.kind !== 'warning' && c.kind !== 'story' && c.kind !== 'daily';

/**
 * What the tabs count: the pages held of all there are, the people met, the story's open missions, and the endings in
 * the browser's book.
 */
export interface TabCountsOf {
  pagesHeld: number;
  pagesTotal: number;
  peopleMet: number;
  missionsOpen: number;
  endingsReached: number;
}

/**
 * The small counts beside the tabs' names: Pages ("3/6") and Endings ("2/20") always, People and Missions only when
 * there are any.
 */
export function tabCounts(c: TabCountsOf): Partial<Record<JournalTab, string>> {
  const out: Partial<Record<JournalTab, string>> = { pages: `${c.pagesHeld}/${c.pagesTotal}`, endings: `${c.endingsReached}/${ENDING_IDS.length}` };
  if (c.peopleMet > 0) out.people = String(c.peopleMet);
  if (c.missionsOpen > 0) out.missions = String(c.missionsOpen);
  return out;
}

/** The locked Map and Schedule tabs' pane: there is no map before the runner test. */
const NO_MAP_YET = 'No map yet. Pell keeps the only one, at the Chart House.'; // the beta has no wayfinders (play-test 2026-12-02)

/** The Schedule tab at a stage with a map while no board has been given to read (setBoard). */
const NO_BOARD_YET = 'Nothing from the Chart House board yet.';

/** What the Schedule tab shows: the locked Map tab's line, the line for no board yet, or the board's lines. */
export type SchedulePane = { kind: 'locked' | 'noBoard'; line: string } | { kind: 'board'; lines: string[] };

/** The Schedule tab at map stage `stage` with `board` (or none) at `tp`: locked before the map, as the Map tab is. */
export function schedulePane(stage: MapStage, board: BoardView | null, tp: TimePoint, world: Layout, surveyVaults?: readonly string[]): SchedulePane {
  if (lockedTabs(stage).has('schedule')) return { kind: 'locked', line: NO_MAP_YET };
  return board ? { kind: 'board', lines: boardLines(board, tp, world, surveyVaults) } : { kind: 'noBoard', line: NO_BOARD_YET };
}

/** Page hint text size range in CSS px: it starts large and shrinks in steps until every held page fits. */
export const HINT_MAX = 13.5;
export const HINT_MIN = 8;
export const HINT_STEP = 0.5;

/** The smallest the hint text shrinks to. In touch mode the pages pane scrolls by finger, so it keeps its normal size. */
export const hintFloor = (touch: boolean): number => (touch ? HINT_MAX : HINT_MIN);

/**
 * The People tab's cards, as a scale on their text, gaps and column width (CSS --people-fit): they start whole and
 * shrink in steps until everyone met fits the pane.
 */
export const PEOPLE_FIT_MAX = 1;
export const PEOPLE_FIT_MIN = 0.6;
export const PEOPLE_FIT_STEP = 0.05;

/** The smallest the cards shrink to. In touch mode the people pane scrolls by finger, so they keep their full size. */
export const peopleFitFloor = (touch: boolean): number => (touch ? PEOPLE_FIT_MAX : PEOPLE_FIT_MIN);

/**
 * The Endings tab's rows shrink no further than this: a found ending is four lines or more of small text, and it has
 * to stay readable. A book too full to fit even so keeps its full size, and the wheel scrolls it (Journal.fitEndings).
 */
export const ENDINGS_FIT_MIN = 0.8;

/** The smallest the Endings tab's rows shrink to. In touch mode the pane scrolls by finger, so they keep their full size. */
export const endingsFitFloor = (touch: boolean): number => (touch ? PEOPLE_FIT_MAX : ENDINGS_FIT_MIN);

/** CSS px a wheel's line is worth, for a mouse that counts its wheel in lines. */
const WHEEL_LINE_PX = 16;

/** CSS px one press of ↑ or ↓ scrolls a pane (Journal arrowKey): a browser's own step for an arrow key. */
const ARROW_PX = 40;

/**
 * Nothing in the journal can scroll under pointer lock, so a pane is fitted instead: from `max`, a size shrinks by
 * `step` until `fits` holds, and never below `floor`. `fits` sets the pane to the size it is asked about and measures
 * it, so the size returned, the one that fits or else the floor, is the last one set and stays in place.
 */
export function fitDown(fits: (size: number) => boolean, max: number, floor: number, step: number): number {
  let size = max;
  for (let i = 1; !fits(size) && size > floor; i++) size = Math.max(floor, Math.round((max - i * step) * 1e6) / 1e6);
  return size;
}

/** The player's own marks: blue ink (tokens.css --c-pen), apart from the map's graphite and red pencil. */
const INK = PAPER_INKS.pen;

/**
 * The journal's footer: its keys while reading or drawing, or in touch mode its buttons (no M, no Tab, no Q). `waits`: the
 * clock stands still for a reader (day 1, Game's clock hold), so no word of the walls moving on.
 */
export function journalFoot(drawing: boolean, touch: boolean, waits = false): string {
  if (drawing) return `Drawing: time stands still  ·  ${touch ? 'Done' : 'M or Done'}  back to the maze`;
  if (!touch && waits) return 'Tab  close  ·  Q  next tab';
  return touch ? 'Journal button  close  ·  tap a tab to turn' : 'Tab  close  ·  Q  next tab  ·  the walls keep moving while you read';
}

/** What the story gives the journal: the Missions tab's view (missionBoard missionsTab) and the Pages tab's Overheard lines. */
export interface JournalStory {
  /** Present in a beta run. A note in place of today's tests is null. */
  checklist?: TodoCard | null;
  missions: MissionsTabView;
  overheard: readonly string[];
}

/** The pages follow the terminal route in the beta story. The early campaign used the dial panel. */
export function scriptHint(held: number, printed: boolean): string {
  if (printed) return 'Take page 7 to the // TODO door in the sealed zone.';
  if (held >= CONFIG.PAGES) return 'Use the underground terminal to write your name and print page 7.';
  return 'Collect all six script pages. Look in the vault and the sealed zone.';
}

const NO_STORY: JournalStory = { missions: EMPTY_TAB, overheard: [] };

/** What the journal draws from: the map's sketch, the People tab's rows (peopleTab peopleRows), and the time. */
interface JournalArgs extends SketchArgs {
  people: readonly PeopleRow[];
  /** The Schedule tab's lines say "tonight" by it. */
  tp: TimePoint;
  story: JournalStory;
}

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/**
 * The journal (Tab or J): a pencil sketch of the maze as the player has seen it, the collected pages in full, the code
 * slots, and the people met with their trust. Reading it never pauses the game. Q (or a click while the pointer is
 * free) turns to the next tab.
 *
 * Draw mode (M, or Draw on the Map tab) puts a pen on the map; Game counts it as a menu, so time stands still until
 * Done, M or Esc. The marks are kept in grid units, so they stay put when the walls move and at every zoom.
 *
 * The map opens on its nearest zoom (MAP_SPANS) centred on the player, and draws only the cells in view. The wheel, a
 * pinch or the + and − buttons zoom it a step; R or Centre re-centres it on the player; a drag moves it when the pen
 * is off (with the pen on, two fingers or the right button do); MapGestures holds the rules.
 *
 * The ✕ in the corner closes it (while drawing, as Done does). Nothing scrolls under pointer lock, so the pages' hint
 * text and the people's cards shrink until they fit (fitDown), and are fitted again when a web font lands, since a pane
 * fitted in the fallback font may not fit in the real one; in touch mode those two panes scroll by finger instead.
 *
 * The Pages, People, Missions and Endings tabs carry counts beside their names (tabCounts), from what render is given
 * and the book setEndings last gave.
 *
 * The Endings tab, last, turns the browser's endings book page by page (setEndings, ui/bookPager). It is never locked. It
 * is fitted as the People tab is while its text stays readable, and past that the wheel scrolls it (fitEndings).
 *
 * The map follows its stage (setStage). Until it is told otherwise there is no map (stage 0): the Map tab is locked,
 * its pane says why, the Draw tool hides and M takes up no pen; Q passes the tab by, and opening on it opens Pages.
 * From stage 3 the sealed block's outline is drawn.
 *
 * The Schedule tab, after the Map, shows the Chart House board's lines (setBoard, chartBoard boardLines), and the map
 * draws the board's locks. It is locked with the Map tab, on the same line, and fitted as the People tab is.
 */
export class Journal {
  isOpen = false;
  tab: JournalTab = 'map';
  /** In draw mode: the map takes the pen and the run is paused. */
  drawing = false;
  /** The clock stands still for a reader: day 1 (journalFoot). */
  private waits = false;
  /** A stroke was finished or rubbed out, or the marks were undone or cleared. */
  onMarksChanged: (strokes: Stroke[]) => void = () => {};
  /** Draw mode ended from the journal itself. The journal closes on Done and M, and stays open on Esc. */
  onPenDone: (how: PenDone) => void = () => {};
  /** A Pin button on the Missions tab was pressed: pin that mission, or that person's card. */
  onPin: (id: PinId) => void = () => {};
  private readonly root: HTMLElement;
  private readonly tabButtons: Record<JournalTab, HTMLButtonElement>;
  /** Each tab's count (tabCounts), and the text it was last given: render writes one only when it changes. */
  private readonly tabCountEls: Record<JournalTab, HTMLElement>;
  private readonly tabCountText: Record<JournalTab, string>;
  /** The document's font set, where it has one: panes fitted in a fallback font are fitted again once a font lands. */
  private readonly fonts: FontFaceSet | null;
  private readonly panes: Record<JournalTab, HTMLElement>;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly foot: HTMLElement;
  private readonly penButtons: Record<'draw' | PenTool | 'undo' | 'clear' | 'done', HTMLButtonElement>;
  private readonly pen = new PenState();
  /** The map's view, and what presses, pinches and the wheel do to it and to the pen. */
  private readonly map = new MapGestures(this.pen);
  /** The canvas's box, and the zoom buttons' row beside the map (never over it): the wheel zooms over either. */
  private readonly mapWrap: HTMLElement;
  survey?: () => SurveyInput;
  chart?: SurveyChart;
  mapPin: MapPin | null = null;
  private mapPick = false;
  private chartIndex = 0;
  private chartPanel?: HTMLElement;
  private chartText?: HTMLElement;
  private chartToggle?: HTMLButtonElement;
  private chartPick?: HTMLButtonElement;
  private chartClear?: HTMLButtonElement;
  private readonly zoomRow: HTMLElement;
  private readonly zoomButtons: Record<'in' | 'out' | 'centre', HTMLButtonElement>;
  /** The journal opened: the next map drawn goes back to the nearest zoom, centred on the player. */
  private recentre = true;
  /** The view the sketch was drawn at. */
  private sketchView: MapView | null = null;
  /** While drawing: the map sketch, drawn once, that each repaint copies before inking the marks over it. */
  private sketch: HTMLCanvasElement | null = null;
  /** The sketch needs drawing again: new render args, or a fresh cache. */
  private sketchStale = true;
  /** A repaint queued for the next animation frame. */
  private paintRaf = 0;
  /** Puts the Clear button back once its second-tap window has passed. */
  private clearTimer = 0;
  private args: JournalArgs | null = null;
  /** run.pages as last drawn into the pages and code tabs. */
  private pagesKey = '';
  /** Page 7's lines (beta stage 07: the terminal's, setPageSeven), or null before it is printed. */
  private pageSeven: readonly string[] | null = null;
  /** The People tab's rows as last drawn. */
  private peopleKey = '';
  fieldReport?: () => FieldReport;
  /** The Missions tab's view as last drawn, with its mark; and that view, with the pane size, as last fitted. */
  private missionsKey = '';
  private missionsFitKey = '';
  /**
   * The Missions tab's mark (UI-2): the card T pins, by its id, since under pointer lock no Pin button can be clicked.
   * The wheel moves it. Null with no card to pin, and in touch mode, where the buttons are pressed.
   */
  private missionsAt: string | null = null;
  /** The cards the mark can stand on, as last drawn (missionsTab markableIds). */
  private missionsIds: readonly string[] = [];
  /** The last wheel event over the Missions tab (its timeStamp), and whether its gesture moved the mark. */
  private missionsWheelAt = -Infinity;
  private missionsStepped = false;
  /** The endings book the Endings tab draws (setEndings), and that book as last drawn and, with the pane size, fitted. */
  private book: EndingsBook = {};
  /** The Log tab's rows (setLog), and those rows as last drawn. */
  private logRows: readonly LogRow[] = [];
  private logDrawn: readonly LogRow[] | null = null;
  private endingsKey = '';
  private endingsFitKey = '';
  /** The Endings tab's book, page by page (beta stage 13: ui/bookPager). */
  private readonly bookPager: BookPager;
  /** The names book's ids and this run's deletions, for the book's names page (Game sets it; none: no names, none deleted). */
  bookExtras: (() => { names: readonly string[]; deleted: readonly HuskOwner[]; progress?: RouteStatus }) | null = null;
  /** Pages and pane size the hint text was last fitted to. */
  private fitKey = '';
  /** People and pane size the People tab's cards were last fitted to. */
  private peopleFitKey = '';
  /** The board the Schedule tab reads and the map's locks come from (setBoard), or null while there is none. */
  private board: BoardView | null = null;
  /** The board's lock marks for the map (chartBoard boardLocks), made when the board is set. */
  private boardMarks: SketchArgs['locks'] = undefined;
  /** The glow as last told (setGlow): its Husks' footprints go over the map's ink. Null while there is none. */
  private glow: GlowView | null = null;
  /** The Schedule tab's lines as last drawn, and with the pane size, as last fitted. */
  private scheduleKey = '';
  private scheduleFitKey = '';
  /** Touch mode (setTouch). */
  private touch = false;
  /** How far the map has reached (setStage), and the tabs that locks. */
  private mapStage: MapStage = 0;
  private locked = lockedTabs(0);
  /** The locked Map tab's line, in place of the map. */
  private readonly noMapLine: HTMLElement;

  constructor(private readonly uiRoot: HTMLElement, private readonly doc: Document = uiRoot.ownerDocument) {
    this.root = div(doc, 'journal');
    this.root.hidden = true;
    const book = this.root.appendChild(div(doc, 'journal-book'));
    const close = Object.assign(doc.createElement('button'), { className: 'journal-close', textContent: '✕', type: 'button' });
    close.setAttribute('aria-label', 'Close the journal');
    close.addEventListener('click', () => {
      close.blur();
      if (this.drawing) this.finishPen('button');
      else this.close();
    });
    book.append(close);
    const tabs = book.appendChild(div(doc, 'journal-tabs'));
    this.tabButtons = {} as Record<JournalTab, HTMLButtonElement>;
    this.tabCountEls = {} as Record<JournalTab, HTMLElement>;
    this.tabCountText = {} as Record<JournalTab, string>;
    for (const t of TABS) {
      const b = Object.assign(doc.createElement('button'), { className: 'journal-tab', textContent: TAB_NAMES[t], type: 'button' });
      b.addEventListener('click', () => {
        this.show(t);
        b.blur(); // a focused button would take the next Space or Enter as another click
      });
      const count = Object.assign(doc.createElement('b'), { className: 'journal-tab-count', hidden: true });
      b.append(count);
      this.tabCountEls[t] = count;
      this.tabCountText[t] = '';
      tabs.append((this.tabButtons[t] = b));
    }
    this.canvas = doc.createElement('canvas');
    this.canvas.className = 'journal-map';
    this.ctx = this.canvas.getContext('2d')!;
    this.panes = {
      map: div(doc, 'journal-pane journal-map-pane'), schedule: div(doc, 'journal-pane journal-schedule'),
      pages: div(doc, 'journal-pane journal-pages'), code: div(doc, 'journal-pane journal-code'), people: div(doc, 'journal-pane journal-people'),
      missions: div(doc, 'journal-pane journal-missions'), log: div(doc, 'journal-pane journal-log'), endings: div(doc, 'journal-pane journal-endings'),
    };
    // The Missions tab's Pin buttons are drawn as HTML text, so one listener on the pane hears them all.
    this.panes.missions.addEventListener('click', this.onMissionsClick);
    this.bookPager = new BookPager(this.panes.endings, () => this.isOpen && this.tab === 'endings');
    this.bookPager.onChange = () => void (this.endingsFitKey = ''); // a page turned: fitted again
    this.mapWrap = this.panes.map.appendChild(div(doc, 'journal-map-wrap'));
    this.mapWrap.append(this.canvas);
    // Beside the map, not in its box: over the map it would hide the grid's south-east corner at every zoom.
    const zoom = (this.zoomRow = this.panes.map.appendChild(div(doc, 'journal-zoom')));
    const zoomButton = (text: string, label: string, fn: () => void): HTMLButtonElement => {
      const b = Object.assign(doc.createElement('button'), { className: 'journal-zoom-button', textContent: text, type: 'button' });
      b.setAttribute('aria-label', label);
      b.addEventListener('click', () => {
        fn();
        b.blur();
      });
      zoom.append(b);
      return b;
    };
    this.zoomButtons = {
      in: zoomButton('+', 'Zoom in', () => this.zoom('in')),
      out: zoomButton('−', 'Zoom out', () => this.zoom('out')),
      centre: zoomButton('Centre', 'Centre the map on you', () => this.centre()),
    };
    const bar = this.panes.map.appendChild(div(doc, 'journal-pen-bar'));
    const tool = (text: string, fn: () => void): HTMLButtonElement => {
      const b = Object.assign(doc.createElement('button'), { className: 'journal-tab journal-tool', textContent: text, type: 'button' });
      b.addEventListener('click', () => {
        fn();
        b.blur();
      });
      bar.append(b);
      return b;
    };
    this.penButtons = {
      draw: tool('Draw', () => this.openPen()),
      pen: tool('Pen', () => this.setTool('pen')),
      eraser: tool('Eraser', () => this.setTool('eraser')),
      undo: tool('Undo', () => {
        if (this.pen.undo()) this.marksChanged();
      }),
      clear: tool('Clear', () => this.tapClear()),
      done: tool('Done', () => this.finishPen('button')),
    };
    this.map.onStrokeCut = () => this.marksChanged(); // R, Centre, + or − or the wheel mid-stroke: it is saved where it ended
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerCancel);
    this.canvas.addEventListener('lostpointercapture', this.onPointerCancel);
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault()); // the right button pans while drawing
    this.noMapLine = this.panes.map.appendChild(div(doc, 'journal-empty journal-no-map', NO_MAP_YET));
    this.foot = div(doc, 'journal-foot');
    book.append(...TABS.map((t) => this.panes[t]), this.foot);
    this.syncLocks();
    this.syncPen();
    uiRoot.append(this.root);
    doc.addEventListener('keydown', this.onKeyDown);
    doc.addEventListener('wheel', this.onWheel, { passive: false });
    doc.defaultView?.addEventListener('resize', this.onResize);
    const fonts = (doc as { fonts?: FontFaceSet }).fonts;
    this.fonts = fonts && typeof fonts.addEventListener === 'function' ? fonts : null;
    this.fonts?.addEventListener('loadingdone', this.onFontsLoaded);
  }

  /** Opens on `tab`, or on the next tab round when it is locked (nextTab): on Pages when the Map tab is. */
  open(tab: JournalTab): void {
    this.isOpen = true;
    this.recentre = true;
    this.root.hidden = false;
    this.show(this.locked.has(tab) ? nextTab(tab, this.locked) : tab);
  }

  close(): void {
    this.mapPick = false;
    this.closePen();
    this.isOpen = false;
    this.root.hidden = true;
  }

  /** Opens the journal on the map in draw mode. False, and nothing opens, while there is no map to draw on. */
  openPen(): boolean {
    if (this.locked.has('map')) return false;
    if (this.drawing) return true;
    this.drawing = true;
    this.sketch = this.doc.createElement('canvas');
    this.sketchStale = true;
    this.syncPen();
    if (this.isOpen) this.show('map');
    else this.open('map');
    return true;
  }

  /** Leaves draw mode; the journal stays open. A stroke in progress is kept. */
  closePen(): void {
    if (!this.drawing) return;
    this.releaseAll();
    this.drawing = false;
    this.sketch = null;
    this.pen.clearArmedAt = -Infinity; // an armed Clear does not outlast the session
    this.doc.defaultView?.clearTimeout(this.clearTimer);
    this.syncPen();
    this.draw();
  }

  /** Touch mode: the footer names buttons, and the pages and people panes scroll (their text keeps its normal size). */
  setTouch(on: boolean): void {
    if (on === this.touch) return;
    this.touch = on;
    this.bookPager.touch = on;
    this.fitKey = this.peopleFitKey = this.scheduleFitKey = this.endingsFitKey = this.missionsFitKey = ''; // re-fit the hint text, the cards and the lines to the new floor
    this.syncPen();
    this.draw();
  }

  /** How far the map has reached: see the class comment. */
  setStage(stage: MapStage): void {
    if (stage === this.mapStage) return;
    this.mapStage = stage;
    this.locked = lockedTabs(stage);
    this.sketchStale = true;
    this.syncLocks();
    this.syncPen();
    this.draw();
  }

  /** The map stage last set. */
  get stage(): MapStage {
    return this.mapStage;
  }

  /** The Chart House board as the map knows it now, or null. The Schedule tab and the map's locks show it at the next render. */
  setBoard(v: BoardView | null): void {
    if (v === this.board) return;
    this.board = v;
    this.boardMarks = v ? boardLocks(v) : undefined;
    if (this.args) this.args.locks = this.boardMarks;
    this.sketchStale = true;
  }

  /** Also called while the journal is shut. Refresh a named pin when a door opens or an objective moves. */
  setChart(chart: SurveyChart): void {
    const focus = this.chart?.focus?.id;
    this.chartIndex = Math.max(0, chart.marks.findIndex((m) => m.id === focus));
    chart.focus = chart.marks[this.chartIndex];
    const id = this.mapPin?.id;
    if (id) {
      this.mapPin = chart.marks.find((m) => m.id === id) ?? null;
    }
    chart.pin = this.mapPin;
    this.chart = chart;
    if (this.args) this.args.chart = chart;
    if (!this.chartPanel) this.buildChart();
  }

  private buildChart(): void {
    const doc = this.doc;
    this.panes.map.classList.toggle('survey', true);
    const panel = this.chartPanel = this.panes.map.appendChild(div(doc, 'journal-survey'));
    const row = panel.appendChild(div(doc, 'journal-survey-row'));
    const button = (parent: HTMLElement, label: string, act: () => void): HTMLButtonElement => {
      const b = Object.assign(doc.createElement('button'), { type: 'button', textContent: label });
      b.addEventListener('click', () => { act(); b.blur(); });
      parent.append(b);
      return b;
    };
    button(row, '←', () => this.browse(-1));
    this.chartToggle = button(row, 'Pin', () => this.choose(this.chart?.focus));
    button(row, '→', () => this.browse(1));
    this.chartText = panel.appendChild(div(doc, 'journal-survey-text'));
    this.chartText.translate = false;
    this.chartPick = button(panel, 'Pin on map', () => { this.mapPick = !this.mapPick; this.draw(); });
    this.chartClear = button(panel, 'Clear pin', () => this.choose(null));
    const key = panel.appendChild(div(doc, 'journal-key'));
    for (const [mark, text, how] of MAP_KEY) {
      const line = key.appendChild(div(doc, 'journal-key-line'));
      const m = line.appendChild(div(doc, `journal-key-mark ${how}`, mark));
      m.translate = false;
      m.setAttribute('aria-hidden', 'true');
      line.append(div(doc, 'journal-key-text', text));
    }
  }

  private choose(point?: MapPin | null): void {
    if (!this.chart) return;
    this.mapPick = false;
    this.chart.pin = this.mapPin = point && point.cell !== this.mapPin?.cell ? point : null;
    if (point?.id) {
      this.chartIndex = this.chart.marks.findIndex((m) => m.id === point.id);
      this.chart.focus = this.chart.marks[this.chartIndex];
    }
    this.sketchStale = true;
    this.draw();
  }

  private browse(d: number): void {
    const c = this.chart;
    if (!c || !c.marks.length) return;
    this.chartIndex = (this.chartIndex + d + c.marks.length) % c.marks.length;
    const focus = c.focus = c.marks[this.chartIndex]!;
    this.map.centreOn(toGrid(focus.x), toGrid(focus.z));
    this.sketchStale = true;
    this.draw();
  }

  private drawChart(): void {
    const chart = this.chart, f = chart?.focus;
    if (!chart || !f || !this.chartText) return;
    const z = chart.zones[f.zone];
    const tick = (v: boolean): string => v ? '✓ ' : '○ ';
    const lines = [f.symbol + '  ' + f.label, f.detail];
    if (z) {
      lines.push(tick(z.landmarks > 0) + tr('Landmarks') + ' ' + z.landmarks + '/3',
        tick(z.memory) + tr('Put the memento back'));
      if (z.of === 4) lines.push(tick(z.investigated) + tr('Anomaly'), tick(z.secret) + tr('Developer secret'));
    }
    if (this.mapPin) lines.push('◆ ' + this.mapPin.label);
    if (!this.touch) lines.push(['← →', 'T', tr('Pin')].join('  '));
    const text = lines.filter(Boolean).join('\n');
    if (this.chartText.textContent !== text) this.chartText.textContent = text;
    this.chartClear!.hidden = !this.mapPin;
    this.chartToggle!.textContent = tr(this.mapPin?.cell === f.cell ? 'Pinned' : 'Pin');
    this.chartPick!.classList.toggle('active', this.mapPick);
    this.mapWrap.classList.toggle('picking', this.mapPick);
  }

  /** The glow now, or null: the map draws its footprints at the next drawing. The journal holds time still, so they keep still. */
  setGlow(v: GlowView | null): void {
    this.glow = v;
  }

  /** The dev's captions so far (beta §17.1, story/devLines devHistory): the Log tab shows them, newest at the foot. */
  setLog(rows: readonly LogRow[]): void {
    this.logRows = rows;
    if (this.tab === 'log') this.draw();
  }

  /** Page 7's three lines once the terminal printed it (beta stage 07: story/script/s14 pageSeven), or null; drawn at the next render. */
  setPageSeven(lines: readonly string[] | null): void {
    if ((lines?.join('\n') ?? null) === (this.pageSeven?.join('\n') ?? null)) return;
    this.pageSeven = lines;
    if (this.tab === 'pages') this.draw();
  }

  /** The browser's endings book: the Endings tab and its count show it at the next render, or at once if it is open. */
  setEndings(book: EndingsBook): void {
    this.book = book;
    this.draw();
  }

  /** The marks on the map now, as the dawn save writes them. */
  get marks(): Stroke[] {
    return this.pen.strokes;
  }

  /** The run's marks, as saved; a new run has none. */
  setMarks(strokes: Stroke[]): void {
    this.pen.strokes = strokes;
    this.draw();
  }

  /** Redraws the open tab. Call when the journal opens and a few times a second while it stays open. */
  render(
    world: World, memory: MapMemory, run: RunState, player: PlayerState, stateIndex: number, people: readonly PeopleRow[], tp: TimePoint,
    own?: MapMemory, story: JournalStory = NO_STORY,
  ): void {
    this.args = { world, memory, own, run, player, stateIndex, people, tp, story, locks: this.boardMarks, chart: this.chart };
    this.sketchStale = true;
    if (this.waits !== (tp.day === 1)) {
      this.waits = tp.day === 1;
      this.foot.textContent = journalFoot(this.drawing, this.touch, this.waits);
    }
    let held = 0, open = 0;
    for (const p of run.pages) if (p) held++;
    if (this.pageSeven) held++; // beta 15b: page 7, once printed, counts, out of seven
    if (story.checklist) open += story.checklist.lines.filter((l) => !l.done && !l.expired).length;
    for (const c of story.missions.cards) if (isMissionCard(c)) open++;
    for (const c of story.missions.more) if (isMissionCard(c)) open++;
    this.syncCounts(tabCounts({
      pagesHeld: held, pagesTotal: CONFIG.PAGES + (this.pageSeven ? 1 : 0), peopleMet: people.length, missionsOpen: open, endingsReached: reachedCount(this.book),
    }));
    this.draw();
  }

  dispose(): void {
    this.doc.removeEventListener('keydown', this.onKeyDown);
    this.doc.removeEventListener('wheel', this.onWheel);
    this.doc.defaultView?.removeEventListener('resize', this.onResize);
    this.fonts?.removeEventListener('loadingdone', this.onFontsLoaded);
    this.doc.defaultView?.cancelAnimationFrame(this.paintRaf);
    this.doc.defaultView?.clearTimeout(this.clearTimer);
    this.root.remove();
  }

  /**
   * The game loop is paused while drawing, so M and Esc are heard here. Q turns no tab: the pen needs the map. R
   * re-centres the map, drawing or not (the debug reveal is Alt+R, ruling R12). The arrows are heard first, and held
   * down too (arrowKey); every other key acts once a press.
   */
  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.isOpen || this.arrowKey(e) || e.repeat) return;
    if (this.tab === 'map' && this.chart && !e.altKey && !e.ctrlKey && !e.metaKey && this.ours(e)) {
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
        return this.browse(e.code === 'ArrowLeft' ? -1 : 1);
      }
      if (e.code === 'KeyT') return this.choose(this.chart.focus);
      if (e.code === 'Delete' || e.code === 'Backspace') return this.choose(null);
    }
    if (e.code === 'KeyR' && this.tab === 'map') {
      this.centre();
      return;
    }
    if (this.drawing) {
      if (e.code === 'KeyM') this.finishPen('key');
      else if (e.code === 'Escape') this.finishPen('esc');
      return;
    }
    if (this.tab === 'endings' && this.bookPager.keydown(e)) return this.draw(); // ← → turn the book's page
    if (e.code === 'KeyQ') this.show(nextTab(this.tab, this.locked));
    else if (e.code === 'KeyT' && this.tab === 'missions' && !e.altKey && !e.ctrlKey && !e.metaKey) this.pinMarked();
  };

  /**
   * While drawing the run is paused, so no map tick redraws the journal: a phone turned or a window resized would
   * leave the map stretched. The sketch is redrawn at the new size.
   */
  private readonly onResize = (): void => {
    if (!this.drawing) return;
    this.sketchStale = true;
    this.queuePaint();
  };

  /**
   * A web font landed (EB Garamond in place of Georgia): the text fitted to the panes was measured in the font before it,
   * and under pointer lock nothing scrolls, so every pane is fitted again, the open one now and the rest when shown.
   */
  private readonly onFontsLoaded = (): void => {
    this.fitKey = this.peopleFitKey = this.scheduleFitKey = this.endingsFitKey = this.missionsFitKey = '';
    this.draw();
  };

  /** The tabs' counts, each written only when its text changes; a tab with none hides its count. */
  private syncCounts(counts: Partial<Record<JournalTab, string>>): void {
    for (const t of TABS) {
      const text = counts[t] ?? '';
      if (text === this.tabCountText[t]) continue;
      this.tabCountText[t] = text;
      const el = this.tabCountEls[t];
      el.textContent = text;
      el.hidden = text === '';
    }
  }

  /** Done and M go back to the maze, closing the journal; Esc only leaves draw mode, and the run pauses (penExit). */
  private finishPen(how: PenDone): void {
    this.closePen();
    if (penExit(how).closeJournal) this.close();
    this.onPenDone(how);
  }

  private setTool(tool: PenTool): void {
    this.pen.tool = tool;
    this.syncPen();
  }

  /** The first tap arms Clear and the button asks; a second within CONFIG.MARKS.clearWindowMs wipes the marks. */
  private tapClear(): void {
    const win = this.doc.defaultView;
    const now = performance.now();
    if (this.pen.clear(now)) this.marksChanged();
    win?.clearTimeout(this.clearTimer);
    if (this.pen.clearArmed(now)) this.clearTimer = win?.setTimeout(() => this.syncPen(), CONFIG.MARKS.clearWindowMs) ?? 0;
    this.syncPen();
  }

  private marksChanged(): void {
    this.onMarksChanged(this.pen.strokes);
    this.queuePaint();
  }

  /** A locked tab is marked; the locked Map tab's pane shows its line in place of the map and its zoom buttons. */
  private syncLocks(): void {
    for (const t of TABS) this.tabButtons[t].classList.toggle('locked', this.locked.has(t));
    const noMap = this.locked.has('map');
    this.mapWrap.hidden = this.zoomRow.hidden = noMap;
    this.noMapLine.hidden = !noMap;
  }

  /** The toolbar, the map's presses and the footer follow draw mode. */
  private syncPen(): void {
    const b = this.penButtons;
    this.map.drawing = this.drawing;
    this.root.classList.toggle('drawing', this.drawing);
    b.draw.hidden = this.drawing || this.locked.has('map');
    for (const k of ['pen', 'eraser', 'undo', 'clear', 'done'] as const) b[k].hidden = !this.drawing;
    b.pen.classList.toggle('active', this.pen.tool === 'pen');
    b.eraser.classList.toggle('active', this.pen.tool === 'eraser');
    const armed = this.pen.clearArmed(performance.now());
    b.clear.textContent = armed ? 'Clear all?' : 'Clear';
    b.clear.classList.toggle('armed', armed);
    for (const t of TABS) this.tabButtons[t].disabled = this.drawing && t !== 'map';
    this.foot.textContent = journalFoot(this.drawing, this.touch, this.waits);
  }

  /** The map canvas's size in CSS px: it is square. */
  private size(): number {
    return this.canvas.clientWidth;
  }

  /** Every press on the map goes to MapGestures: it pans, pinches, zooms or draws. A third finger is ignored. */
  private readonly onPointerDown = (e: PointerEvent): void => {
    if (e.button > 2) return; // the back and forward buttons
    e.preventDefault();
    if (this.chart && this.mapPick && e.button === 0) {
      const point = pinAt(e.offsetX, e.offsetY, this.size(), this.map.view, this.chart);
      if (point) this.choose(point);
      return;
    }
    if (this.map.down(e.pointerId, e.offsetX, e.offsetY, this.size(), e.button, performance.now())) this.marksChanged();
    if (!this.map.pressing.includes(e.pointerId)) return;
    this.canvas.setPointerCapture(e.pointerId);
    if (this.drawing) this.syncPen(); // a press cancels an armed Clear
    this.queuePaint();
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (!this.map.pressing.includes(e.pointerId)) return;
    this.map.move(e.pointerId, e.offsetX, e.offsetY, this.size());
    this.queuePaint();
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (!this.map.pressing.includes(e.pointerId)) return;
    this.onPointerMove(e);
    this.endPress(e.pointerId);
  };

  /** A finger the browser takes, or a lost capture, keeps the stroke drawn so far and frees the pen for the next press. */
  private readonly onPointerCancel = (e: PointerEvent): void => {
    if (this.map.pressing.includes(e.pointerId)) this.endPress(e.pointerId);
  };

  /** Ends one press, keeping its stroke. */
  private endPress(id: number): void {
    if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
    if (this.map.up(id)) this.marksChanged();
    this.queuePaint();
  }

  /** Lets go of every press on the map, keeping a stroke in progress. */
  private releaseAll(): void {
    for (const id of this.map.pressing) if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
    if (this.map.release()) this.marksChanged();
  }

  /**
   * The wheel zooms the map one step a gesture: over the map, toward the pointer; under pointer lock, where the wheel
   * reaches no element of the journal, about the map's centre. Anywhere else it is left alone. On the Endings tab it
   * scrolls the book (scrollPane), and on the Missions tab it moves the mark and scrolls (wheelMissions).
   */
  private readonly onWheel = (e: WheelEvent): void => {
    if (this.isOpen && (this.tab === 'endings' || this.tab === 'people' || this.tab === 'log')) return this.scrollPane(this.panes[this.tab], e);
    if (this.isOpen && this.tab === 'missions') return this.wheelMissions(e);
    if (!this.isOpen || this.tab !== 'map' || this.locked.has('map')) return;
    const onMap = this.mapWrap.contains(e.target as Node | null) || this.zoomRow.contains(e.target as Node | null);
    if (!onMap && !this.doc.pointerLockElement) return;
    e.preventDefault(); // no page zoom from a trackpad pinch
    const at = e.target === this.canvas ? { x: e.offsetX, y: e.offsetY } : undefined;
    if (this.map.wheel(e.deltaY, performance.now(), this.size(), at)) this.queuePaint();
  };

  /** + and −: one step about the map's centre. */
  private zoom(dir: 'in' | 'out'): void {
    if (this.map.zoom(dir, this.size())) this.queuePaint();
  }

  /** R and Centre: the map centred on the player, at its zoom. */
  private centre(): void {
    const p = this.args?.player;
    if (!p) return;
    this.map.centreOn(toGrid(p.x), toGrid(p.z));
    this.queuePaint();
  }

  /** Repaints the map at most once per animation frame. */
  private queuePaint(): void {
    const win = this.doc.defaultView;
    if (this.paintRaf || !win) return;
    this.paintRaf = win.requestAnimationFrame(() => {
      this.paintRaf = 0;
      this.draw();
    });
  }

  private show(tab: JournalTab): void {
    if (this.drawing && tab !== 'map') return;
    this.tab = tab;
    for (const t of TABS) {
      this.tabButtons[t].classList.toggle('active', t === tab);
      this.panes[t].hidden = t !== tab;
    }
    this.draw();
    // A live test offers its route tracker first. A standalone book opens on the link map.
    if (tab === 'endings' && this.bookExtras) this.bookPager.showTracker();
  }

  private draw(): void {
    if (!this.isOpen || !this.args) return;
    if (this.tab === 'map') this.drawMap(this.args);
    else if (this.tab === 'schedule') this.drawSchedule(this.args);
    else if (this.tab === 'people') this.drawPeople(this.args.people);
    else if (this.tab === 'missions') this.drawMissions(this.args.story.missions);
    else if (this.tab === 'endings') this.drawEndings();
    else if (this.tab === 'log') this.drawLog();
    else this.drawPages(this.args);
    if (this.tab === 'pages') this.fitPages();
    if (this.tab === 'people' && !this.fieldReport) this.fitPeople();
    if (this.tab === 'schedule') this.fitSchedule();
    if (this.tab === 'endings') this.fitEndings();
    if (this.tab === 'missions') this.fitMissions();
  }

  /** The Log tab, rebuilt only when its rows change, scrolled to the newest. */
  private drawLog(): void {
    if (this.logRows === this.logDrawn) return;
    const pane = this.panes.log;
    pane.innerHTML = logHtml((this.logDrawn = this.logRows));
    pane.scrollTop = pane.scrollHeight;
  }

  /** Turns the Endings tab's book to page `p` (beta stage 13: the UI gallery's book pages). */
  showBookPage(p: BookPage): void {
    this.drawEndings();
    this.bookPager.goTo(p);
  }

  /** The Endings tab: the book, page by page (ui/bookPager), written only when the page or the book changes. */
  private drawEndings(): void {
    const extras = this.bookExtras?.();
    this.bookPager.set({ book: this.book, names: extras?.names ?? [], deleted: extras?.deleted ?? [], progress: extras?.progress });
    this.endingsKey = this.bookPager.key;
  }

  /**
   * The rows shrink (--endings-fit) as the People tab's cards do until all twenty are on show, but no smaller than
   * stays readable (endingsFitFloor). A book too full for that goes back to full size and scrolls instead: by the wheel
   * (onWheel), which is heard under pointer lock too, or by finger in touch mode. The pane says so (`scrolls`, which
   * shows the head's "Scroll for more").
   */
  private fitEndings(): void {
    const pane = this.panes.endings;
    const key = `${this.endingsKey}|${pane.offsetWidth}x${pane.offsetHeight}|${this.touch}`;
    if (key === this.endingsFitKey) return;
    this.endingsFitKey = key;
    this.fitOrScroll(pane, '--endings-fit');
  }

  /**
   * Fits `pane` by its scale `prop`, or lets it scroll (the Endings and the Missions tabs): the scale shrinks in the
   * People tab's steps while the text stays readable (endingsFitFloor), and a pane too full for that goes back to full
   * size and is marked `scrolls`, which shows its "Scroll for more". Measured with `scrolls` off, so the words it shows
   * never count against the fit.
   */
  private fitOrScroll(pane: HTMLElement, prop: string): void {
    pane.classList.toggle('scrolls', false);
    const fits = (scale: number): boolean => {
      pane.style.setProperty(prop, String(scale));
      return pane.scrollHeight <= pane.clientHeight;
    };
    const scrolls = !fits(fitDown(fits, PEOPLE_FIT_MAX, endingsFitFloor(this.touch), PEOPLE_FIT_STEP));
    if (scrolls) fits(PEOPLE_FIT_MAX);
    pane.classList.toggle('scrolls', scrolls);
  }

  /**
   * Whether the document's wheel `e` is `pane`'s to take. Under pointer lock the wheel reaches no element of the
   * journal, and with the pointer free the pane lets every press through to the view, so the document's wheel is
   * taken: all but one over another layer of the UI (a menu's own list), or over the pane itself where it takes the
   * pointer (touch mode), which the browser scrolls.
   */
  private takesWheel(pane: HTMLElement, e: WheelEvent): boolean {
    return !pane.contains(e.target as Node | null) && this.ours(e);
  }

  /** Whether the document's event `e` is the journal's, and no other layer's of the UI (a menu's slider or its list). */
  private ours(e: Event): boolean {
    const target = e.target as Node | null;
    return !!this.doc.pointerLockElement || !this.uiRoot.contains(target) || this.root.contains(target);
  }

  /** The wheel scrolls a pane too full to show at once (fitOrScroll): the Endings tab's book, the Missions tab's lists. */
  private scrollPane(pane: HTMLElement, e: WheelEvent): void {
    if (pane.scrollHeight <= pane.clientHeight || !this.takesWheel(pane, e)) return;
    e.preventDefault();
    this.scrollBy(pane, e.deltaMode === 1 ? e.deltaY * WHEEL_LINE_PX : e.deltaMode === 2 ? e.deltaY * pane.clientHeight : e.deltaY);
  }

  /** Scrolls `pane` by `px`, no further than its top or its foot. */
  private scrollBy(pane: HTMLElement, px: number): void {
    pane.scrollTop = Math.max(0, Math.min(pane.scrollHeight - pane.clientHeight, pane.scrollTop + px));
  }

  /**
   * ↑ and ↓ with the journal open (NF-10): the wheel's work, for a player with no wheel. On the Missions tab a press
   * moves the mark one card, and with no card that way it scrolls the pane a step, on to Done and the hidden missions
   * and back (stepMark's own rule, as the wheel has it); on the Endings tab, and in touch mode where there is no mark,
   * it scrolls a step. A held key repeats. True when the key was the journal's: not on another tab, nor with Alt, Ctrl
   * or the command key held, nor pressed in another layer of the UI (a menu's slider takes its own arrows), nor with
   * nothing to step to or scroll. The arrows are free: the game moves on W A S D.
   */
  private arrowKey(e: KeyboardEvent): boolean {
    const dir = e.code === 'ArrowDown' ? 1 : e.code === 'ArrowUp' ? -1 : 0;
    if (dir === 0 || e.altKey || e.ctrlKey || e.metaKey || (this.tab !== 'missions' && this.tab !== 'endings' && this.tab !== 'people' && this.tab !== 'log') || !this.ours(e)) return false;
    if (this.tab === 'endings' && this.bookPager.select(e)) return true;
    const pane = this.panes[this.tab];
    if (this.tab !== 'missions' || this.touch || !this.stepMark(dir)) {
      if (pane.scrollHeight <= pane.clientHeight) return false;
      this.scrollBy(pane, dir * ARROW_PX);
    }
    e.preventDefault(); // the page under the journal is not scrolled as well
    return true;
  }

  /**
   * The Schedule tab: the board's lines, rebuilt only when one changes. Locked, it says why, as the Map tab does; with
   * a map but no board, that there is nothing to read yet.
   */
  private drawSchedule({ world, tp }: JournalArgs): void {
    const doc = this.doc;
    const pane = schedulePane(this.mapStage, this.board, tp, world, this.chart?.vaults);
    const key = pane.kind === 'board' ? pane.lines.join('\n') : pane.line;
    if (key === this.scheduleKey) return;
    this.scheduleKey = key;
    const into = this.panes.schedule;
    // The board's lines are made in the language on (chartBoard.ts): the page translator leaves them be.
    if (pane.kind === 'board') into.replaceChildren(...pane.lines.map((l) => Object.assign(div(doc, 'journal-schedule-line', l), { translate: false })));
    else into.replaceChildren(div(doc, pane.kind === 'locked' ? 'journal-empty journal-no-map' : 'journal-empty', pane.line));
  }

  /**
   * The board's lines must all be read, and nothing scrolls under pointer lock, so their text shrinks (--schedule-fit)
   * on the People tab's scale until they fit the pane. Re-fitted only when the lines or the pane's size change. In
   * touch mode the pane scrolls instead (peopleFitFloor).
   */
  private fitSchedule(): void {
    const pane = this.panes.schedule;
    const key = `${this.scheduleKey}|${pane.offsetWidth}x${pane.offsetHeight}`;
    if (key === this.scheduleFitKey) return;
    this.scheduleFitKey = key;
    fitDown((scale) => {
      pane.style.setProperty('--schedule-fit', String(scale));
      return pane.scrollHeight <= pane.clientHeight;
    }, PEOPLE_FIT_MAX, peopleFitFloor(this.touch), PEOPLE_FIT_STEP);
  }

  /**
   * The People tab, rebuilt only when a row changes (someone met, trust moved, a special reached) or the book says
   * another Husk was shot at the exit: its person's card then shows what it held.
   */
  private drawPeople(rows: readonly PeopleRow[]): void {
    const freed = this.book.freed ?? [];
    const report = this.fieldReport?.();
    const key = JSON.stringify([rows, freed, report]);
    if (key === this.peopleKey) return;
    this.peopleKey = key;
    const pane = this.panes.people;
    pane.classList.toggle('field-open', !!report);
    const top = pane.scrollTop;
    pane.replaceChildren(...(report ? [fieldNotes(this.doc, report, this.touch)] : []), ...peopleCards(this.doc, rows, freed, report));
    pane.scrollTop = top;
  }

  /**
   * Every held page must be readable in full, and nothing can scroll under pointer lock, so the hint text shrinks
   * until the pages fit the pane. Re-fitted only when the pages or the pane size change. In touch mode the pane
   * scrolls instead, so the text stays at its normal size (hintFloor).
   */
  private fitPages(): void {
    const pane = this.panes.pages;
    const key = `${this.pagesKey}|${pane.clientWidth}x${pane.clientHeight}`;
    if (key === this.fitKey) return;
    this.fitKey = key;
    fitDown((size) => {
      pane.style.setProperty('--hint-size', `${size}px`);
      return pane.scrollHeight <= pane.clientHeight;
    }, HINT_MAX, hintFloor(this.touch), HINT_STEP);
  }

  /**
   * Everyone met must be on show, and nothing scrolls under pointer lock, so the cards shrink (--people-fit) until
   * they fit the pane, as the pages' hint text does. Re-fitted only when the rows or the pane's size change; the size
   * is the pane's box, scrollbar and all, so a scrollbar coming or going is no change. In touch mode the pane scrolls
   * instead, so the cards stay whole (peopleFitFloor).
   */
  private fitPeople(): void {
    const pane = this.panes.people;
    const key = `${this.peopleKey}|${pane.offsetWidth}x${pane.offsetHeight}`;
    if (key === this.peopleFitKey) return;
    this.peopleFitKey = key;
    fitDown((scale) => {
      pane.style.setProperty('--people-fit', String(scale));
      return pane.scrollHeight <= pane.clientHeight;
    }, PEOPLE_FIT_MAX, peopleFitFloor(this.touch), PEOPLE_FIT_STEP);
  }

  /**
   * The Missions tab, rebuilt only when its view or its mark changes. The mark keeps to its card while that card is
   * open, and goes to the first card a pin can go on when it is not; touch mode has none.
   */
  private drawMissions(view: MissionsTabView): void {
    const ids = (this.missionsIds = markableIds(view));
    if (this.touch || ids.length === 0) this.missionsAt = null;
    else if (this.missionsAt === null || !ids.includes(this.missionsAt)) this.missionsAt = ids[0];
    const checklist = this.args?.story.checklist;
    const key = `${JSON.stringify(view)}|${this.missionsAt}|${JSON.stringify(checklist)}`;
    if (key === this.missionsKey) return;
    this.missionsKey = key;
    this.panes.missions.innerHTML = missionsHtml(view, this.missionsAt, checklist);
  }

  /**
   * Open missions, the ones left off the board, Done and the hidden missions must all be reached (spec 9.8), so the
   * pane is fitted as the Endings tab is (fitOrScroll): its text shrinks while it stays readable, and past that it
   * scrolls, by the wheel under pointer lock (wheelMissions) or by finger in touch mode. Re-fitted only when the cards
   * or the pane's size change: the mark changes no size.
   */
  private fitMissions(): void {
    const pane = this.panes.missions;
    const key = `${this.missionsKey.slice(0, this.missionsKey.lastIndexOf('|'))}|${pane.offsetWidth}x${pane.offsetHeight}|${this.touch}`;
    if (key === this.missionsFitKey) return;
    this.missionsFitKey = key;
    this.fitOrScroll(pane, '--missions-fit');
  }

  /**
   * The wheel on the Missions tab (UI-2). A gesture (the map's rule: wheel events with no pause of WHEEL_QUIET_MS
   * between them) moves the mark one card, and the pane follows the mark; the rest of that gesture moves nothing more.
   * A gesture with no card to move to scrolls the pane instead (scrollPane), all of it: down past the last card to
   * Done and the hidden missions, and back up until the marked card is on the page again. Touch mode has no mark, so
   * there the wheel only scrolls.
   */
  private wheelMissions(e: WheelEvent): void {
    const pane = this.panes.missions;
    if (this.touch) return this.scrollPane(pane, e);
    if (e.deltaY === 0 || !this.takesWheel(pane, e)) return;
    const fresh = e.timeStamp - this.missionsWheelAt >= WHEEL_QUIET_MS;
    this.missionsWheelAt = e.timeStamp;
    if (fresh) this.missionsStepped = this.stepMark(e.deltaY > 0 ? 1 : -1);
    if (this.missionsStepped) e.preventDefault();
    else this.scrollPane(pane, e);
  }

  /** The marked card's box and the pane's, top and bottom on the screen; null with no mark drawn. */
  private markBox(): { card: { top: number; bottom: number }; pane: { top: number; bottom: number } } | null {
    const pane = this.panes.missions;
    const el = pane.querySelector?.('.journal-mission.current');
    return el ? { card: el.getBoundingClientRect(), pane: pane.getBoundingClientRect() } : null;
  }

  /**
   * Moves the mark one card down (1) or up (-1) and brings its card whole onto the page; the first card brings the top
   * of the page with it. False, and nothing moves, with no card that way, or going up while the marked card is off the
   * page (the pane was scrolled on past the cards: it scrolls back first).
   */
  private stepMark(dir: 1 | -1): boolean {
    const ids = this.missionsIds, to = (this.missionsAt === null ? -1 : ids.indexOf(this.missionsAt)) + dir;
    if (this.missionsAt === null || to < 0 || to >= ids.length) return false;
    const before = this.markBox();
    if (dir < 0 && before && (before.card.bottom <= before.pane.top || before.card.top >= before.pane.bottom)) return false;
    this.missionsAt = ids[to];
    this.draw();
    const pane = this.panes.missions, box = this.markBox();
    if (to === 0) pane.scrollTop = 0;
    else if (box && box.card.top < box.pane.top) pane.scrollTop -= box.pane.top - box.card.top;
    else if (box && box.card.bottom > box.pane.bottom) pane.scrollTop += box.card.bottom - box.pane.bottom;
    return true;
  }

  /**
   * T on the Missions tab: pins the marked card, unless it is the pinned one already. T and not P, which is the debug
   * overlay's (controls DEBUG_CONTROLS): no plain debug key takes a letter the game uses.
   */
  private pinMarked(): void {
    const id = this.missionsAt;
    if (!isPinId(id) || id === this.args?.story.missions.pinned) return;
    this.onPin(id);
  }

  /** A click on the Missions tab: a Pin button's `data-pin` names the mission or the person's card to pin. */
  private readonly onMissionsClick = (e: Event): void => {
    const b = (e.target as Element | null)?.closest?.('[data-pin]') as HTMLElement | null | undefined;
    const id = b?.getAttribute('data-pin');
    if (!b || !isPinId(id)) return;
    b.blur(); // a focused button would take the next Space or Enter as another click
    this.onPin(id);
  };

  /** Pages and code change only when a page is taken or a fragment heard, so they are rebuilt only then. */
  private drawPages({ world, run, story }: JournalArgs): void {
    const key = `${run.pages.join()}|${story.overheard.join('\n')}|${this.pageSeven?.join('\n') ?? ''}`;
    if (key === this.pagesKey) return;
    this.pagesKey = key;
    const doc = this.doc;

    const held = world.pages.filter((p) => run.pages[p.page - 1]);
    this.panes.pages.replaceChildren(
      ...(held.length === 0 && !this.pageSeven ? [div(doc, 'journal-empty', 'No pages yet. You wrote them on the road in, and left them behind you.')] : []),
      ...held.map((p) => {
        const card = div(doc, 'journal-page');
        const mark = div(doc, 'journal-page-glyph');
        mark.append(glyphCanvas(world.code[p.page - 1], 96)!);
        const text = div(doc, 'journal-page-text');
        const script = S14[p.page - 1]; // beta stage 07: the build's words on it
        text.append(
          div(doc, 'journal-page-title', `Page ${p.page}`),
          ...(script ? [div(doc, 'journal-page-script-title', `"${script.title}"`), div(doc, 'journal-page-script', script.text)] : []),
          div(doc, 'journal-page-hint', p.hint),
        );
        card.append(mark, text);
        return card;
      }),
    );
    if (this.pageSeven) {
      // Page 7 (beta stage 07): printed by the terminal, the typed words and the dev's footer. No glyph: it opens nothing.
      const [name, line, footer] = this.pageSeven;
      const card = div(doc, 'journal-page journal-page-seven');
      const text = div(doc, 'journal-page-text');
      const typed = [div(doc, 'journal-page-script', name), div(doc, 'journal-page-script', line)];
      for (const t of typed) t.setAttribute('translate', 'no'); // the player's own words
      text.append(div(doc, 'journal-page-title', 'Page 7'), ...typed,
        div(doc, 'journal-page-footer', footer));
      card.append(text);
      this.panes.pages.append(card);
    }
    const heard = overheardHtml(story.overheard);
    if (heard) {
      const overheard = div(doc, 'journal-overheard');
      overheard.innerHTML = heard;
      this.panes.pages.append(overheard);
    }

    const slots = div(doc, 'journal-slots');
    for (let i = 0; i < CONFIG.PAGES; i++) {
      const slot = div(doc, 'journal-slot');
      if (run.pages[i]) slot.append(glyphCanvas(world.code[i], 96)!);
      slot.append(div(doc, 'journal-slot-n', String(i + 1)));
      slots.append(slot);
    }
    const beta = story.checklist !== undefined;
    this.panes.code.replaceChildren(
      div(doc, 'journal-code-title', beta ? 'Script pages' : 'The way out'),
      slots,
      div(doc, 'journal-empty', beta ? scriptHint(held.length, !!this.pageSeven)
        : `Each page gives the glyph for its place. The door's panel stays dark until all ${CONFIG.PAGES} are held.`),
    );
  }

  /**
   * The sketch, then the marks over it, then the glow's footprints, at the map's view. While drawing, time stands still, so the sketch comes from
   * its cache until the view or the size changes.
   */
  private drawMap(args: JournalArgs): void {
    const size = this.size();
    if (size === 0 || this.locked.has('map')) return;
    this.drawChart();
    if (this.recentre) {
      this.recentre = false;
      this.map.view = clampView({ cx: toGrid(args.player.x), cy: toGrid(args.player.z), span: this.chart ? MAP_SPANS[2] : MAP_SPANS[0] });
    }
    const view = this.map.view;
    const dpr = this.doc.defaultView?.devicePixelRatio ?? 1;
    const backing = Math.round(size * dpr);
    if (this.canvas.width !== backing) this.canvas.width = this.canvas.height = backing;
    const g = this.ctx;
    const style = { size, dpr, mini: false, sealedShown: this.mapStage === 3 };
    const sketch = this.sketch;
    if (sketch) {
      if (this.sketchStale || sketch.width !== backing || this.sketchView !== view) {
        sketch.width = sketch.height = backing;
        sketchMap(sketch.getContext('2d')!, args, view, style);
        this.sketchStale = false;
        this.sketchView = view;
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, backing, backing);
      g.drawImage(sketch, 0, 0);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    } else sketchMap(g, args, view, style);
    g.save();
    clipToWindow(g, size);
    inkMarks(g, this.pen.strokes, size, view);
    if (this.glow) drawGlowMarks(g, this.glow, size, view, false);
    g.restore();
    this.zoomButtons.in.disabled = view.span <= MAP_SPANS[0];
    this.zoomButtons.out.disabled = view.span >= MAP_SPANS[MAP_SPANS.length - 1];
  }
}

/**
 * The player's marks in ink at `view`: round-ended lines, and a dot for a one-point stroke. The context is the map's
 * own, which the next sketch draws on: its ink, widths and round joins are put back after (or the Yard's dashed box
 * rounds off).
 */
export function inkMarks(g: CanvasRenderingContext2D, strokes: readonly Stroke[], size: number, view: MapView): void {
  if (strokes.length === 0) return;
  const w = Math.max(2, mapScale(size, view) * 0.14);
  const lines = new Path2D();
  const dots = new Path2D();
  for (const s of strokes) {
    const a = gridToCanvas(s[0], s[1], size, view);
    if (s.length === 2) {
      dots.moveTo(a.x + w / 2, a.y);
      dots.arc(a.x, a.y, w / 2, 0, Math.PI * 2);
      continue;
    }
    lines.moveTo(a.x, a.y);
    for (let i = 2; i < s.length; i += 2) {
      const p = gridToCanvas(s[i], s[i + 1], size, view);
      lines.lineTo(p.x, p.y);
    }
  }
  g.save();
  g.strokeStyle = g.fillStyle = INK;
  g.lineWidth = w;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.stroke(lines);
  g.fill(dots);
  g.restore();
}
