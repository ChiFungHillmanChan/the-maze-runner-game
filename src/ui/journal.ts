import { CONFIG } from '../config';
import { cellIdx, cellXY, edgeCells, toGrid, type Dir } from '../core/grid';
import type { Stroke } from '../core/mapMarks';
import type { MapMemory } from '../core/mapMemory';
import type { RunState } from '../core/rules';
import type { World } from '../core/world';
import type { PlayerState } from '../game/player';
import { glyphCanvas } from './glyphs';
import {
  MAP_SPANS, MapGestures, PAD, PenState, clampView, gridToCanvas, mapScale, penExit, viewCells, type MapView, type PenDone, type PenTool,
} from './pen';
import { peopleCards, type PeopleRow } from './peopleTab';

export type JournalTab = 'map' | 'pages' | 'code' | 'people';
const TABS: readonly JournalTab[] = ['map', 'pages', 'code', 'people'];
const TAB_NAMES: Record<JournalTab, string> = { map: 'Map', pages: 'Pages', code: 'Code', people: 'People' };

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

/** Stale cells: their walls and wash are drawn at this opacity, under diagonal hatching. */
const STALE_ALPHA = 0.4;
const GRAPHITE = '38, 33, 28';
const RED_PENCIL = '#a33a2c';
/** The player's own marks: blue ink, apart from the map's graphite and red pencil. */
const INK = '#2a4d9c';

/** The journal's footer: its keys while reading or drawing, or in touch mode its buttons (no M, no Tab, no Q). */
export function journalFoot(drawing: boolean, touch: boolean): string {
  if (drawing) return `Drawing: time stands still  ·  ${touch ? 'Done' : 'M or Done'}  back to the maze`;
  return touch ? 'Journal button  close  ·  tap a tab to turn' : 'Tab  close  ·  Q  next tab  ·  the walls keep moving while you read';
}

interface RenderArgs {
  world: World;
  memory: MapMemory;
  run: RunState;
  player: PlayerState;
  stateIndex: number;
  /** The People tab's rows (peopleTab peopleRows). */
  people: readonly PeopleRow[];
}

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/** A small, stable wobble in -1..1 per (wall, salt), so the pencil lines don't shimmer between redraws. */
function wobble(n: number, salt: number): number {
  let h = Math.imul(n ^ (salt * 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 0xffffffff) * 2 - 1;
}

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
 * text and the people's cards shrink until they fit (fitDown); in touch mode those two panes scroll by finger instead.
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
  private readonly root: HTMLElement;
  private readonly tabButtons: Record<JournalTab, HTMLButtonElement>;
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
  private args: RenderArgs | null = null;
  /** run.pages as last drawn into the pages and code tabs. */
  private pagesKey = '';
  /** The People tab's rows as last drawn. */
  private peopleKey = '';
  /** Pages and pane size the hint text was last fitted to. */
  private fitKey = '';
  /** People and pane size the People tab's cards were last fitted to. */
  private peopleFitKey = '';
  /** Touch mode (setTouch). */
  private touch = false;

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
    for (const t of TABS) {
      const b = Object.assign(doc.createElement('button'), { className: 'journal-tab', textContent: TAB_NAMES[t], type: 'button' });
      b.addEventListener('click', () => {
        this.show(t);
        b.blur(); // a focused button would take the next Space or Enter as another click
      });
      tabs.append((this.tabButtons[t] = b));
    }
    this.canvas = doc.createElement('canvas');
    this.canvas.className = 'journal-map';
    this.ctx = this.canvas.getContext('2d')!;
    this.panes = {
      map: div(doc, 'journal-pane journal-map-pane'), pages: div(doc, 'journal-pane journal-pages'), code: div(doc, 'journal-pane journal-code'),
      people: div(doc, 'journal-pane journal-people'),
    };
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
    this.foot = div(doc, 'journal-foot');
    book.append(...TABS.map((t) => this.panes[t]), this.foot);
    this.syncPen();
    uiRoot.append(this.root);
    doc.addEventListener('keydown', this.onKeyDown);
    doc.addEventListener('wheel', this.onWheel, { passive: false });
    doc.defaultView?.addEventListener('resize', this.onResize);
  }

  open(tab: JournalTab): void {
    this.isOpen = true;
    this.recentre = true;
    this.root.hidden = false;
    this.show(tab);
  }

  close(): void {
    this.closePen();
    this.isOpen = false;
    this.root.hidden = true;
  }

  /** Opens the journal on the map in draw mode. */
  openPen(): void {
    if (this.drawing) return;
    this.drawing = true;
    this.sketch = this.doc.createElement('canvas');
    this.sketchStale = true;
    this.syncPen();
    if (this.isOpen) this.show('map');
    else this.open('map');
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
    this.fitKey = this.peopleFitKey = ''; // re-fit the hint text and the cards to the new floor
    this.syncPen();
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
  render(world: World, memory: MapMemory, run: RunState, player: PlayerState, stateIndex: number, people: readonly PeopleRow[]): void {
    this.args = { world, memory, run, player, stateIndex, people };
    this.sketchStale = true;
    this.draw();
  }

  dispose(): void {
    this.doc.removeEventListener('keydown', this.onKeyDown);
    this.doc.removeEventListener('wheel', this.onWheel);
    this.doc.defaultView?.removeEventListener('resize', this.onResize);
    this.doc.defaultView?.cancelAnimationFrame(this.paintRaf);
    this.doc.defaultView?.clearTimeout(this.clearTimer);
    this.root.remove();
  }

  /**
   * The game loop is paused while drawing, so M and Esc are heard here. Q turns no tab: the pen needs the map. R
   * re-centres the map, drawing or not (the debug reveal is Alt+R, ruling R12).
   */
  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.isOpen || e.repeat) return;
    if (e.code === 'KeyR' && this.tab === 'map') {
      this.centre();
      return;
    }
    if (this.drawing) {
      if (e.code === 'KeyM') this.finishPen('key');
      else if (e.code === 'Escape') this.finishPen('esc');
      return;
    }
    if (e.code === 'KeyQ') this.show(TABS[(TABS.indexOf(this.tab) + 1) % TABS.length]);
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

  /** The toolbar, the map's presses and the footer follow draw mode. */
  private syncPen(): void {
    const b = this.penButtons;
    this.map.drawing = this.drawing;
    this.root.classList.toggle('drawing', this.drawing);
    b.draw.hidden = this.drawing;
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
    if (!this.isOpen || this.tab !== 'map') return;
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
    else if (this.tab === 'people') this.drawPeople(this.args.people);
    else this.drawPages(this.args);
    if (this.tab === 'pages') this.fitPages();
    if (this.tab === 'people') this.fitPeople();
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

  /** Pages and code change only when a page is taken, so they are rebuilt only then. */
  private drawPages({ world, run }: RenderArgs): void {
    const key = run.pages.join();
    if (key === this.pagesKey) return;
    this.pagesKey = key;
    const doc = this.doc;

    const held = world.pages.filter((p) => run.pages[p.page - 1]);
    this.panes.pages.replaceChildren(
      ...(held.length === 0 ? [div(doc, 'journal-empty', 'No pages yet. They are torn and pinned to the walls out there.')] : []),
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
   * The sketch, then the marks over it, at the map's view. While drawing, time stands still, so the sketch comes from
   * its cache until the view or the size changes.
   */
  private drawMap(args: RenderArgs): void {
    const size = this.size();
    if (size === 0) return;
    if (this.recentre) {
      this.recentre = false;
      this.map.view = clampView({ cx: toGrid(args.player.x), cy: toGrid(args.player.z), span: MAP_SPANS[0] });
    }
    const view = this.map.view;
    const dpr = this.doc.defaultView?.devicePixelRatio ?? 1;
    const backing = Math.round(size * dpr);
    if (this.canvas.width !== backing) this.canvas.width = this.canvas.height = backing;
    const g = this.ctx;
    const sketch = this.sketch;
    if (sketch) {
      if (this.sketchStale || sketch.width !== backing || this.sketchView !== view) {
        sketch.width = sketch.height = backing;
        this.sketchMap(sketch.getContext('2d')!, args, size, dpr, view);
        this.sketchStale = false;
        this.sketchView = view;
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, backing, backing);
      g.drawImage(sketch, 0, 0);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    } else this.sketchMap(g, args, size, dpr, view);
    g.save();
    clipToWindow(g, size);
    inkMarks(g, this.pen.strokes, size, view);
    g.restore();
    this.zoomButtons.in.disabled = view.span <= MAP_SPANS[0];
    this.zoomButtons.out.disabled = view.span >= MAP_SPANS[MAP_SPANS.length - 1];
  }

  /**
   * The pencil sketch of the maze as the player has seen it, onto a map canvas `size` CSS px square showing `view`.
   * Only the cells in view are drawn (viewCells), clipped to the window, so the cost follows the zoom, not the grid.
   */
  private sketchMap(
    g: CanvasRenderingContext2D, { world, memory, run, player, stateIndex }: RenderArgs, size: number, dpr: number, view: MapView,
  ): void {
    const backing = g.canvas.width;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, backing, backing);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    /** CSS px per cell, and where grid (0, 0) falls on the canvas. */
    const cell = mapScale(size, view);
    const ox = size / 2 - view.cx * cell;
    const oy = size / 2 - view.cy * cell;
    const cellX = (c: number): number => ox + cellXY(c)[0] * cell;
    const cellY = (c: number): number => oy + cellXY(c)[1] * cell;
    /** World metres to map px. North (-z) is up. */
    const mx = (x: number): number => ox + toGrid(x) * cell;
    const mz = (z: number): number => oy + toGrid(z) * cell;
    const area = viewCells(view);
    const { x0, y0, x1, y1 } = area;
    const inView = (c: number): boolean => {
      const [x, y] = cellXY(c);
      return x >= x0 && x <= x1 && y >= y0 && y <= y1;
    };
    g.save();
    clipToWindow(g, size);

    // Seen floor: a faint wash, fresh cells full strength, stale ones faded and hatched.
    const hatch = new Path2D();
    g.fillStyle = `rgba(${GRAPHITE}, 0.09)`;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const c = cellIdx(x, y);
        if (memory.seen[c] < 0) continue;
        const stale = memory.isStale(world, c, stateIndex);
        g.globalAlpha = stale ? STALE_ALPHA : 1;
        g.fillRect(cellX(c), cellY(c), cell, cell);
        if (stale) hatchCell(hatch, cellX(c), cellY(c), cell);
      }
    }
    g.globalAlpha = STALE_ALPHA;
    g.strokeStyle = `rgb(${GRAPHITE})`;
    g.lineWidth = 0.8;
    g.stroke(hatch);
    g.globalAlpha = 1;

    // The base's outline, always known: it is where every run starts. It is square, so one span serves both axes.
    const yardX = ox + CONFIG.YARD_MIN * cell, yardY = oy + CONFIG.YARD_MIN * cell;
    const yardW = (CONFIG.YARD_MAX + 1 - CONFIG.YARD_MIN) * cell;
    g.setLineDash([4, 4]);
    g.strokeStyle = `rgba(${GRAPHITE}, 0.55)`;
    g.lineWidth = 1;
    g.strokeRect(yardX - 3, yardY - 3, yardW + 6, yardW + 6);
    g.setLineDash([]);
    label(g, 'the base', yardX + yardW / 2, yardY + Math.max(10, cell * 0.6), 13, `rgba(${GRAPHITE}, 0.6)`);

    // Walls in pencil: a heavy stroke and a lighter second pass, both a little off true.
    // The core door is drawn open once the run has opened it; vault doors stay drawn shut, the gates open.
    const walls = memory.knownWalls(world, stateIndex, run, area);
    // Lines thin out as the cells shrink, or the whole-grid view is all graphite.
    const heavy = Math.min(2, Math.max(0.9, cell * 0.16));
    for (const pass of [0, 1]) {
      for (const isStale of [false, true]) {
        g.globalAlpha = isStale ? STALE_ALPHA : 1;
        g.strokeStyle = `rgba(${GRAPHITE}, ${pass === 0 ? 0.85 : 0.35})`;
        g.lineWidth = pass === 0 ? heavy : heavy / 2;
        g.lineCap = 'round';
        g.beginPath();
        for (const w of walls) {
          if (w.stale !== isStale) continue;
          sketchWall(g, cellX(w.cell), cellY(w.cell), cell, w.side, w.cell * 4 + 'NESW'.indexOf(w.side), pass);
        }
        g.stroke();
      }
    }
    g.globalAlpha = 1;

    // Landmarks, vaults and the exit, each once the player has laid eyes on it. Labels keep clear of their marks
    // however small the cells are drawn.
    for (const { cell: c, name } of world.landmarks) {
      if (memory.seen[c] < 0 || !inView(c)) continue;
      const x = cellX(c) + cell / 2, y = cellY(c) + cell / 2;
      g.strokeStyle = g.fillStyle = `rgb(${GRAPHITE})`;
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc(x, y, Math.max(4, cell * 0.28), 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(x, y, 1.6, 0, Math.PI * 2);
      g.fill();
      label(g, name, x, y + Math.max(12, cell * 0.8), 11, `rgb(${GRAPHITE})`);
    }
    for (const v of world.vaults) {
      // The door is a wall of the cell in front of it, so seeing that cell is seeing the vault.
      const [a, b] = edgeCells(v.door);
      if ((memory.seen[a] < 0 && memory.seen[b] < 0) || !(inView(a) || inView(b))) continue;
      const x = (cellX(a) + cellX(b)) / 2 + cell / 2, y = (cellY(a) + cellY(b)) / 2 + cell / 2;
      g.fillStyle = RED_PENCIL;
      g.fillRect(x - 3.5, y - 3.5, 7, 7);
      label(g, 'vault', x, y - Math.max(10, cell * 0.55), 11, RED_PENCIL);
    }
    const { cell: exitCell, side: exitSide } = world.exit;
    if (memory.seen[exitCell] >= 0 && inView(exitCell)) {
      g.strokeStyle = RED_PENCIL;
      g.lineWidth = 4;
      g.beginPath();
      sideLine(g, cellX(exitCell), cellY(exitCell), cell, exitSide, 0);
      g.stroke();
      // The label sits inside the maze, clear of the boundary wall the door is cut into.
      const [ix, iy] = { N: [0, 1], S: [0, -1], E: [-1.6, 0], W: [1.6, 0] }[exitSide];
      label(g, 'way out', cellX(exitCell) + (0.5 + ix) * cell, cellY(exitCell) + (0.5 + iy) * cell, 11, RED_PENCIL);
    }

    // The player: an arrow along their facing.
    const px = mx(player.x), pz = mz(player.z);
    const r = Math.max(5, cell * 0.38);
    g.save();
    g.translate(px, pz);
    g.rotate(player.yaw);
    g.fillStyle = RED_PENCIL;
    g.beginPath();
    g.moveTo(0, -r);
    g.lineTo(r * 0.65, r * 0.75);
    g.lineTo(0, r * 0.35);
    g.lineTo(-r * 0.65, r * 0.75);
    g.closePath();
    g.fill();
    g.restore();
    g.restore(); // the window's clip

    label(g, 'N', size - PAD, PAD / 2, 12, `rgba(${GRAPHITE}, 0.7)`);
  }
}

/** Clips what follows to the map's window: the canvas inside its margin. */
function clipToWindow(g: CanvasRenderingContext2D, size: number): void {
  g.beginPath();
  g.rect(PAD, PAD, size - 2 * PAD, size - 2 * PAD);
  g.clip();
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

/** Diagonal lines across a cell, spaced so that neighbouring hatched cells join up. */
function hatchCell(p: Path2D, x: number, y: number, s: number): void {
  for (const k of [0.5, 1, 1.5]) {
    const c = k * s;
    p.moveTo(x + Math.max(0, c - s), y + Math.min(s, c));
    p.lineTo(x + Math.min(s, c), y + Math.max(0, c - s));
  }
}

/** Adds one side of the cell at (x, y) to the path, nudged off true by `jitter` px at each end. */
function sideLine(g: CanvasRenderingContext2D, x: number, y: number, s: number, side: Dir, jitter: number, seed = 0): void {
  const j = (salt: number): number => wobble(seed, salt) * jitter;
  const over = 0.6 + j(5); // pencil overshoots the corners a little
  switch (side) {
    case 'N': g.moveTo(x - over, y + j(1)); g.lineTo(x + s + over, y + j(2)); break;
    case 'S': g.moveTo(x - over, y + s + j(1)); g.lineTo(x + s + over, y + s + j(2)); break;
    case 'W': g.moveTo(x + j(1), y - over); g.lineTo(x + j(2), y + s + over); break;
    case 'E': g.moveTo(x + s + j(1), y - over); g.lineTo(x + s + j(2), y + s + over); break;
  }
}

function sketchWall(g: CanvasRenderingContext2D, x: number, y: number, s: number, side: Dir, id: number, pass: number): void {
  sideLine(g, x, y, s, side, pass === 0 ? 0.5 : 1.1, id * 2 + pass);
}

function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, color: string): void {
  g.font = `italic ${px}px Georgia, 'Times New Roman', serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(text, x, y);
}
