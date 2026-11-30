import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { toGrid } from '../core/grid';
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
  MAP_SPANS, MapGestures, PenState, clampView, gridToCanvas, mapScale, penExit, type MapView, type PenDone, type PenTool,
} from './pen';
import { reachedCount, type EndingsBook } from '../story/book';
import { ENDING_NOS } from '../story/endings';
import { isMissionId, type MissionId } from '../story/ids';
import { EMPTY_TAB, type MissionsTabView } from '../story/missionBoard';
import { bookRows, endingsHtml } from './endingsTab';
import { missionsHtml, overheardHtml } from './missionsTab';
import { peopleCards, type PeopleRow } from './peopleTab';

export type JournalTab = 'map' | 'schedule' | 'pages' | 'code' | 'people' | 'missions' | 'endings';
export const TABS: readonly JournalTab[] = ['map', 'schedule', 'pages', 'code', 'people', 'missions', 'endings'];
export const TAB_NAMES: Record<JournalTab, string> = {
  map: 'Map', schedule: 'Schedule', pages: 'Pages', code: 'Code', people: 'People', missions: 'Missions', endings: 'Endings',
};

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
  const out: Partial<Record<JournalTab, string>> = { pages: `${c.pagesHeld}/${c.pagesTotal}`, endings: `${c.endingsReached}/${ENDING_NOS.length}` };
  if (c.peopleMet > 0) out.people = String(c.peopleMet);
  if (c.missionsOpen > 0) out.missions = String(c.missionsOpen);
  return out;
}

/** The locked Map and Schedule tabs' pane: there is no map before the runner test. */
const NO_MAP_YET = 'No map yet. Only wayfinders carry one.';

/** The Schedule tab at a stage with a map while no board has been given to read (setBoard). */
const NO_BOARD_YET = 'Nothing from the Chart House board yet.';

/** What the Schedule tab shows: the locked Map tab's line, the line for no board yet, or the board's lines. */
export type SchedulePane = { kind: 'locked' | 'noBoard'; line: string } | { kind: 'board'; lines: string[] };

/** The Schedule tab at map stage `stage` with `board` (or none) at `tp`: locked before the map, as the Map tab is. */
export function schedulePane(stage: MapStage, board: BoardView | null, tp: TimePoint, world: Layout): SchedulePane {
  if (lockedTabs(stage).has('schedule')) return { kind: 'locked', line: NO_MAP_YET };
  return board ? { kind: 'board', lines: boardLines(board, tp, world) } : { kind: 'noBoard', line: NO_BOARD_YET };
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
 * Nothing in the journal can scroll under pointer lock, so a pane is fitted instead: from `max`, a size shrinks by
 * `step` until `fits` holds, and never below `floor`. `fits` sets the pane to the size it is asked about and measures
 * it, so the size returned, the one that fits or else the floor, is the last one set and stays in place.
 */
export function fitDown(fits: (size: number) => boolean, max: number, floor: number, step: number): number {
  let size = max;
  for (let i = 1; !fits(size) && size > floor; i++) size = Math.max(floor, Math.round((max - i * step) * 1e6) / 1e6);
  return size;
}

/**
 * A pane of `rows` rows that cannot scroll and does not fit even at its smallest size is laid on pages: one page first,
 * shrunk as fitDown shrinks it, and only when that fails at the floor two pages from the top size again, then three,
 * and so on. `fits(pages, size)` sets the pane to both and measures every page. A count that would split the rows as a
 * smaller one does is passed over (twenty rows on six pages are four a page, which is five pages). Returns the pages
 * and the size last set: the first that fit, or a row a page at the floor.
 */
export function fitPaged(
  fits: (pages: number, size: number) => boolean, rows: number, max: number, floor: number, step: number,
): { pages: number; size: number } {
  let out = { pages: 1, size: floor };
  for (let pages = 1; pages <= Math.max(1, rows); pages++) {
    if (pages > 1 && Math.ceil(rows / Math.ceil(rows / pages)) !== pages) continue;
    let fitted = false;
    out = { pages, size: fitDown((size) => (fitted = fits(pages, size)), max, floor, step) };
    if (fitted) break;
  }
  return out;
}

/** The page row `i` of `rows` is on, of `pages`: the rows in order, evenly, the last page the short one. */
export const pageOfRow = (i: number, rows: number, pages: number): number => Math.floor(i / Math.max(1, Math.ceil(rows / pages)));

/** The Endings tab's page line, where it is on more than one page: which page, and the key that turns it. */
export const endingsPageLine = (page: number, pages: number): string => `Page ${page + 1}/${pages}  ·  R  next page`;

/** The player's own marks: blue ink (tokens.css --c-pen), apart from the map's graphite and red pencil. */
const INK = PAPER_INKS.pen;

/** The journal's footer: its keys while reading or drawing, or in touch mode its buttons (no M, no Tab, no Q). */
export function journalFoot(drawing: boolean, touch: boolean): string {
  if (drawing) return `Drawing: time stands still  ·  ${touch ? 'Done' : 'M or Done'}  back to the maze`;
  return touch ? 'Journal button  close  ·  tap a tab to turn' : 'Tab  close  ·  Q  next tab  ·  the walls keep moving while you read';
}

/** What the story gives the journal: the Missions tab's view (missionBoard missionsTab) and the Pages tab's Overheard lines. */
export interface JournalStory {
  missions: MissionsTabView;
  overheard: readonly string[];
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
 * The Endings tab, last, draws the browser's endings book (setEndings, endingsTab endingsHtml). It is never locked, and
 * it is fitted as the People tab is.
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
  /** A stroke was finished or rubbed out, or the marks were undone or cleared. */
  onMarksChanged: (strokes: Stroke[]) => void = () => {};
  /** Draw mode ended from the journal itself. The journal closes on Done and M, and stays open on Esc. */
  onPenDone: (how: PenDone) => void = () => {};
  /** A Pin button on the Missions tab was pressed: pin that mission. */
  onPin: (id: MissionId) => void = () => {};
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
  /** The People tab's rows as last drawn. */
  private peopleKey = '';
  /** The Missions tab's view as last drawn. */
  private missionsKey = '';
  /** The endings book the Endings tab draws (setEndings), and that book as last drawn and, with the pane size, fitted. */
  private book: EndingsBook = {};
  private endingsKey = '';
  private endingsFitKey = '';
  /** The Endings tab's rows as drawn, the pages they are laid on (fitEndings), the page on show, and its line. */
  private endingRows: HTMLElement[] = [];
  private endingsPages = 1;
  private endingsPage = 0;
  private readonly endingsPager: HTMLElement;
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

  constructor(uiRoot: HTMLElement, private readonly doc: Document = uiRoot.ownerDocument) {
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
      missions: div(doc, 'journal-pane journal-missions'), endings: div(doc, 'journal-pane journal-endings'),
    };
    // The Missions tab's Pin buttons are drawn as HTML text, so one listener on the pane hears them all.
    this.panes.missions.addEventListener('click', this.onMissionsClick);
    this.endingsPager = div(doc, 'endings-pager');
    this.endingsPager.hidden = true;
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
    this.fitKey = this.peopleFitKey = this.scheduleFitKey = this.endingsFitKey = ''; // re-fit the hint text, the cards and the lines to the new floor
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

  /** The glow now, or null: the map draws its footprints at the next drawing. The journal holds time still, so they keep still. */
  setGlow(v: GlowView | null): void {
    this.glow = v;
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
    this.args = { world, memory, own, run, player, stateIndex, people, tp, story, locks: this.boardMarks };
    this.sketchStale = true;
    let held = 0, open = 0;
    for (const p of run.pages) if (p) held++;
    for (const c of story.missions.cards) if (c.kind !== 'warning') open++; // a warning is a state, not a mission
    open += story.missions.more.length;
    this.syncCounts(tabCounts({
      pagesHeld: held, pagesTotal: CONFIG.PAGES, peopleMet: people.length, missionsOpen: open, endingsReached: reachedCount(this.book),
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
   * re-centres the map, drawing or not (the debug reveal is Alt+R, ruling R12); on the Endings tab R turns its page,
   * where the rows are on more than one.
   */
  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.isOpen || e.repeat) return;
    if (e.code === 'KeyR' && this.tab === 'map') {
      this.centre();
      return;
    }
    if (e.code === 'KeyR' && this.tab === 'endings') {
      if (this.endingsPages > 1) this.showEndingsPage((this.endingsPage + 1) % this.endingsPages, this.endingsPages);
      return;
    }
    if (this.drawing) {
      if (e.code === 'KeyM') this.finishPen('key');
      else if (e.code === 'Escape') this.finishPen('esc');
      return;
    }
    if (e.code === 'KeyQ') this.show(nextTab(this.tab, this.locked));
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
    this.fitKey = this.peopleFitKey = this.scheduleFitKey = this.endingsFitKey = '';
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
    this.foot.textContent = journalFoot(this.drawing, this.touch);
  }

  /** The map canvas's size in CSS px: it is square. */
  private size(): number {
    return this.canvas.clientWidth;
  }

  /** Every press on the map goes to MapGestures: it pans, pinches, zooms or draws. A third finger is ignored. */
  private readonly onPointerDown = (e: PointerEvent): void => {
    if (e.button > 2) return; // the back and forward buttons
    e.preventDefault();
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
   * reaches no element of the journal, about the map's centre. Anywhere else it is left alone.
   */
  private readonly onWheel = (e: WheelEvent): void => {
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
  }

  private draw(): void {
    if (!this.isOpen || !this.args) return;
    if (this.tab === 'map') this.drawMap(this.args);
    else if (this.tab === 'schedule') this.drawSchedule(this.args);
    else if (this.tab === 'people') this.drawPeople(this.args.people);
    else if (this.tab === 'missions') this.drawMissions(this.args.story.missions);
    else if (this.tab === 'endings') this.drawEndings();
    else this.drawPages(this.args);
    if (this.tab === 'pages') this.fitPages();
    if (this.tab === 'people') this.fitPeople();
    if (this.tab === 'schedule') this.fitSchedule();
    if (this.tab === 'endings') this.fitEndings();
  }

  /** The Endings tab, rebuilt only when the book changes; its page line stands in the pane with the rows. */
  private drawEndings(): void {
    const key = JSON.stringify(this.book);
    if (key === this.endingsKey) return;
    this.endingsKey = key;
    const pane = this.panes.endings;
    pane.innerHTML = endingsHtml(bookRows(this.book));
    this.endingRows = Array.from(pane.querySelectorAll<HTMLElement>('.endings-row'));
    pane.append(this.endingsPager);
  }

  /**
   * Every row must be readable under pointer lock, where nothing scrolls, so the rows shrink (--endings-fit) as the
   * People tab's cards do. Where all twenty do not fit even at the smallest size they go on pages (fitPaged), each
   * fitted, with a page line and R to turn. A found row is about seven lines, 140 px at full size: at 640x360 the pane
   * is 516 x 296 px, three columns of the smallest type, and twenty such rows would need about 620 px; at 800x600
   * (720 x 450) about 453. In touch mode the pane scrolls by finger: one page, at full size.
   */
  private fitEndings(): void {
    const pane = this.panes.endings;
    const key = `${this.endingsKey}|${pane.offsetWidth}x${pane.offsetHeight}`;
    if (key === this.endingsFitKey) return;
    this.endingsFitKey = key;
    const onShow = this.endingsPage; // measuring shows each page in turn; the reader's page comes back after
    const fits = (pages: number, scale: number): boolean => {
      pane.style.setProperty('--endings-fit', String(scale));
      for (let page = 0; page < pages; page++) {
        this.showEndingsPage(page, pages);
        if (pane.scrollHeight > pane.clientHeight) return false;
      }
      return true;
    };
    if (this.touch) fits(1, PEOPLE_FIT_MAX);
    const pages = this.touch ? 1 : fitPaged(fits, this.endingRows.length, PEOPLE_FIT_MAX, PEOPLE_FIT_MIN, PEOPLE_FIT_STEP).pages;
    this.showEndingsPage(Math.min(onShow, pages - 1), pages);
  }

  /** Shows the rows of `page` of `pages`, the others hidden, and the page line when there is more than one page. */
  private showEndingsPage(page: number, pages: number): void {
    this.endingsPage = page;
    this.endingsPages = pages;
    const rows = this.endingRows;
    rows.forEach((row, i) => (row.hidden = pageOfRow(i, rows.length, pages) !== page));
    this.endingsPager.hidden = pages === 1;
    this.endingsPager.textContent = endingsPageLine(page, pages);
  }

  /**
   * The Schedule tab: the board's lines, rebuilt only when one changes. Locked, it says why, as the Map tab does; with
   * a map but no board, that there is nothing to read yet.
   */
  private drawSchedule({ world, tp }: JournalArgs): void {
    const doc = this.doc;
    const pane = schedulePane(this.mapStage, this.board, tp, world);
    const key = pane.kind === 'board' ? pane.lines.join('\n') : pane.line;
    if (key === this.scheduleKey) return;
    this.scheduleKey = key;
    const into = this.panes.schedule;
    if (pane.kind === 'board') into.replaceChildren(...pane.lines.map((l) => div(doc, 'journal-schedule-line', l)));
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

  /** The People tab, rebuilt only when a row changes: someone met, trust moved, a special reached. */
  private drawPeople(rows: readonly PeopleRow[]): void {
    const key = JSON.stringify(rows);
    if (key === this.peopleKey) return;
    this.peopleKey = key;
    this.panes.people.replaceChildren(...peopleCards(this.doc, rows));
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

  /** The Missions tab, rebuilt only when its view changes. */
  private drawMissions(view: MissionsTabView): void {
    const key = JSON.stringify(view);
    if (key === this.missionsKey) return;
    this.missionsKey = key;
    this.panes.missions.innerHTML = missionsHtml(view);
  }

  /** A click on the Missions tab: a Pin button's `data-pin` names the mission to pin. */
  private readonly onMissionsClick = (e: Event): void => {
    const b = (e.target as Element | null)?.closest?.('[data-pin]') as HTMLElement | null | undefined;
    const id = b?.getAttribute('data-pin');
    if (!b || !isMissionId(id)) return;
    b.blur(); // a focused button would take the next Space or Enter as another click
    this.onPin(id);
  };

  /** Pages and code change only when a page is taken or a fragment heard, so they are rebuilt only then. */
  private drawPages({ world, run, story }: JournalArgs): void {
    const key = `${run.pages.join()}|${story.overheard.join('\n')}`;
    if (key === this.pagesKey) return;
    this.pagesKey = key;
    const doc = this.doc;

    const held = world.pages.filter((p) => run.pages[p.page - 1]);
    this.panes.pages.replaceChildren(
      ...(held.length === 0 ? [div(doc, 'journal-empty', 'No pages yet. You wrote them on the road in, and left them behind you.')] : []),
      ...held.map((p) => {
        const card = div(doc, 'journal-page');
        const mark = div(doc, 'journal-page-glyph');
        mark.append(glyphCanvas(world.code[p.page - 1], 96)!);
        const text = div(doc, 'journal-page-text');
        text.append(div(doc, 'journal-page-title', `Page ${p.page}`), div(doc, 'journal-page-hint', p.hint));
        card.append(mark, text);
        return card;
      }),
    );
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
    this.panes.code.replaceChildren(
      div(doc, 'journal-code-title', 'The way out'),
      slots,
      div(doc, 'journal-empty', `Each page gives the glyph for its place. The door's panel stays dark until all ${CONFIG.PAGES} are held.`),
    );
  }

  /**
   * The sketch, then the marks over it, then the glow's footprints, at the map's view. While drawing, time stands still, so the sketch comes from
   * its cache until the view or the size changes.
   */
  private drawMap(args: JournalArgs): void {
    const size = this.size();
    if (size === 0 || this.locked.has('map')) return;
    if (this.recentre) {
      this.recentre = false;
      this.map.view = clampView({ cx: toGrid(args.player.x), cy: toGrid(args.player.z), span: MAP_SPANS[0] });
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
