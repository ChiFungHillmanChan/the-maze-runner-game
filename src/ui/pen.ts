import { CONFIG } from '../config';
import { N } from '../core/grid';
import { eraseAt, extendStroke, startStroke, type Stroke } from '../core/mapMarks';
import type { CellArea } from '../core/mapMemory';

// The journal map's pen and view, without the DOM: the window the map shows on the grid and how it zooms and pans,
// where a point on the map canvas falls in the maze, and what each press, drag, pinch, wheel and tool button does to
// the view and the marks. The journal feeds it pointer events and draws what it holds.

/** Map margin around the shown window, in CSS px. */
export const PAD = 16;

/** The journal map's window on the grid, in grid units: its centre and the width (and height) it shows. */
export interface MapView {
  cx: number;
  cy: number;
  span: number;
}

/** The map's zoom steps, as the width shown in cells: near, middle and the whole grid (N = 155). It opens on the first. */
export const MAP_SPANS = [40, 80, 155] as const;

/** Map canvas CSS px per grid unit at `view`, on a map `size` px square. */
export const mapScale = (size: number, view: MapView): number => (size - 2 * PAD) / view.span;

/** Map canvas CSS px to grid units, for a map `size` px square showing `view`: the canvas's middle is the view's centre. */
export function canvasToGrid(px: number, py: number, size: number, view: MapView): { x: number; y: number } {
  const s = mapScale(size, view);
  return { x: view.cx + (px - size / 2) / s, y: view.cy + (py - size / 2) / s };
}

/** Grid units to map canvas CSS px: the inverse of canvasToGrid. */
export function gridToCanvas(gx: number, gy: number, size: number, view: MapView): { x: number; y: number } {
  const s = mapScale(size, view);
  return { x: size / 2 + (gx - view.cx) * s, y: size / 2 + (gy - view.cy) * s };
}

/** One axis of clampView: the centre that keeps a window `span` wide on 0..N, or the grid's middle when it is wider. */
const clampAxis = (c: number, span: number): number => (span >= N ? N / 2 : Math.min(N - span / 2, Math.max(span / 2, c)));

/** The view moved as little as it takes to keep the shown window on the grid. A span of the whole grid is always centred. */
export function clampView(view: MapView): MapView {
  return { cx: clampAxis(view.cx, view.span), cy: clampAxis(view.cy, view.span), span: view.span };
}

/** The index in MAP_SPANS of the step nearest `span`. */
function spanIndex(span: number): number {
  let best = 0;
  MAP_SPANS.forEach((s, i) => {
    if (Math.abs(s - span) < Math.abs(MAP_SPANS[best] - span)) best = i;
  });
  return best;
}

/**
 * One zoom step in (a narrower span) or out, keeping the grid spot `at` (the view's centre when none is given) where it
 * is on the map, unless the window has to move to stay on the grid. At either end of MAP_SPANS it returns `view` itself.
 */
export function zoomView(view: MapView, dir: 'in' | 'out', at?: { x: number; y: number }): MapView {
  const i = spanIndex(view.span);
  const j = Math.min(MAP_SPANS.length - 1, Math.max(0, i + (dir === 'in' ? -1 : 1)));
  if (j === i) return view;
  const span = MAP_SPANS[j];
  const k = span / view.span;
  const ax = at?.x ?? view.cx;
  const ay = at?.y ?? view.cy;
  return clampView({ cx: ax - (ax - view.cx) * k, cy: ay - (ay - view.cy) * k, span });
}

/** The view dragged by (dx, dy) canvas px: the map follows the pointer. It returns `view` itself when it cannot move. */
function panView(view: MapView, dx: number, dy: number, size: number): MapView {
  const s = mapScale(size, view);
  const next = clampView({ cx: view.cx - dx / s, cy: view.cy - dy / s, span: view.span });
  return next.cx === view.cx && next.cy === view.cy ? view : next;
}

/**
 * The cells the map draws for `view`, as an inclusive column and row range on the grid: those inside the window, and a
 * ring of one more so a wall on the window's edge is drawn whichever cell it belongs to.
 */
export function viewCells(view: MapView): CellArea {
  const half = view.span / 2;
  const lo = (c: number): number => Math.max(0, Math.floor(c - half) - 1);
  const hi = (c: number): number => Math.min(N - 1, Math.ceil(c + half));
  return { x0: lo(view.cx), y0: lo(view.cy), x1: hi(view.cx), y1: hi(view.cy) };
}

/** The eraser's reach in grid units on a map `size` px square showing `view`: CONFIG.MARKS.erasePx on screen at every zoom. */
export const eraseRadiusAt = (size: number, view: MapView): number => CONFIG.MARKS.erasePx / mapScale(size, view);

export type PenTool = 'pen' | 'eraser';

/** How a pen session ended: the Done button, M, or Esc (which leaves the pointer free, so the run pauses). */
export type PenDone = 'button' | 'key' | 'esc';

/**
 * What ending a pen session does: Done and M close the journal and take the run back (the pointer lock, or in touch
 * mode engagement), straight back to the maze; Esc only leaves draw mode, and the run lands on its pause menu.
 */
export function penExit(how: PenDone): { closeJournal: boolean; relock: boolean } {
  const back = how !== 'esc';
  return { closeJournal: back, relock: back };
}

/** The marks and the tool in hand. Points are in grid units; times are ms on one clock. */
export class PenState {
  tool: PenTool = 'pen';
  strokes: Stroke[] = [];
  /** How close, in grid units, the eraser must pass to a stroke to take it. The map sets it from its zoom (eraseRadiusAt). */
  eraseRadius: number = CONFIG.MARKS.eraseRadius;
  /** When Clear was first tapped; -Infinity while it is not armed. */
  clearArmedAt = -Infinity;
  /** The stroke the pen is laying down, or null. */
  private stroke: Stroke | null = null;
  /** The eraser is pressed. */
  private erasing = false;
  /** This eraser press has rubbed something out. */
  private erased = false;

  /** A press at (x, y): the pen starts a stroke (a dot until it moves), the eraser rubs out what it touches. */
  down(x: number, y: number, now: number): void {
    this.up();
    if (this.clearArmed(now)) this.clearArmedAt = -Infinity; // drawing between the two taps cancels the Clear
    if (this.tool === 'pen') this.stroke = startStroke(this.strokes, x, y);
    else {
      this.erasing = true;
      this.rubOut(x, y);
    }
  }

  /** The press moved to (x, y). Nothing happens with nothing pressed, or past a limit. */
  move(x: number, y: number): void {
    if (this.stroke) extendStroke(this.stroke, x, y);
    else if (this.erasing) this.rubOut(x, y);
  }

  /** The press ended. True when it finished a stroke or rubbed one out, so the marks should be saved. */
  up(): boolean {
    const changed = this.stroke !== null || this.erased;
    this.stroke = null;
    this.erasing = this.erased = false;
    return changed;
  }

  /**
   * Ends the press, taking back the stroke it began: that finger was the first of a pinch. True when the marks changed
   * all the same, as an eraser press keeps what it has rubbed out.
   */
  cancel(): boolean {
    if (this.stroke) {
      const i = this.strokes.lastIndexOf(this.stroke);
      if (i >= 0) this.strokes.splice(i, 1);
      this.stroke = null;
    }
    return this.up();
  }

  /** Removes the last stroke. True when there was one. */
  undo(): boolean {
    this.up();
    return this.strokes.pop() !== undefined;
  }

  /** The first tap arms Clear; a second within CONFIG.MARKS.clearWindowMs wipes every stroke and returns true. */
  clear(now: number): boolean {
    if (!this.clearArmed(now)) {
      this.clearArmedAt = now;
      return false;
    }
    this.up();
    this.strokes = [];
    this.clearArmedAt = -Infinity;
    return true;
  }

  /** Whether a tap of Clear at `now` would wipe the marks. */
  clearArmed(now: number): boolean {
    return now - this.clearArmedAt < CONFIG.MARKS.clearWindowMs;
  }

  private rubOut(x: number, y: number): void {
    const left = eraseAt(this.strokes, x, y, this.eraseRadius);
    if (left.length === this.strokes.length) return;
    this.strokes = left;
    this.erased = true;
  }
}

/** A press is the first finger of a pinch, not a stroke, when a second finger lands this soon after it (ms). */
const PINCH_GRACE_MS = 250;
/** A pinch zooms one step each time the spread of the two fingers grows or shrinks by this factor. */
const PINCH_STEP = 1.35;
/** A wheel gesture zooms one step: wheel events count as the same gesture until a pause this long between them (ms). */
export const WHEEL_QUIET_MS = 200;

interface Press {
  id: number;
  x: number;
  y: number;
}

const spread = (a: Press, b: Press): number => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The map's view and what presses on it do, in canvas CSS px for a map `size` px square. A lone press pans the map, or
 * in draw mode draws (left button, a finger or a stylus; the right and middle buttons still pan). Two fingers always
 * pan and zoom, never draw: a stroke the first finger began a moment before is taken back, and the finger left over
 * after a pinch pans. The wheel zooms one step a gesture. Methods that can finish a stroke or rub one out return true
 * when the marks changed and should be saved. The view is replaced, never changed in place, so a new object is a new view.
 * A view change mid-stroke (R, Centre, + or −, the wheel) ends that stroke where it is, and onStrokeCut hears of it.
 */
export class MapGestures {
  /** Draw mode: the pen is on the map. */
  drawing = false;
  /**
   * A view change ended the stroke (or eraser press) under way: the marks changed and should be saved. The rest of
   * that press inks nothing, as the canvas spot under it now falls elsewhere on the grid.
   */
  onStrokeCut: () => void = () => {};
  private shown: MapView = clampView({ cx: N / 2, cy: N / 2, span: MAP_SPANS[0] });
  /** The presses on the map, two at most; the first is the oldest. */
  private presses: Press[] = [];
  /** 'held': a draw press whose stroke a view change ended; it inks nothing more until it lifts. */
  private mode: 'none' | 'draw' | 'held' | 'pan' | 'pinch' = 'none';
  /** When the draw press began. */
  private drawAt = 0;
  /** The pinch's spread at its last zoom step, in px. */
  private pinchSpread = 0;
  /** The last wheel event's time. */
  private wheelAt = -Infinity;

  constructor(readonly pen: PenState) {}

  /** The window the map shows. */
  get view(): MapView {
    return this.shown;
  }

  /**
   * Shows `next`; one with the same centre and span changes nothing. A change while a draw press is down ends its stroke
   * there (kept, onStrokeCut), or the next move would ink a straight line from where the press was on the old view to
   * the same canvas spot on the new one.
   */
  set view(next: MapView) {
    const was = this.shown;
    if (next.cx === was.cx && next.cy === was.cy && next.span === was.span) return;
    this.shown = next;
    if (this.mode !== 'draw') return;
    this.mode = 'held';
    if (this.pen.up()) this.onStrokeCut();
  }

  /** The pointer ids pressed on the map now. */
  get pressing(): number[] {
    return this.presses.map((p) => p.id);
  }

  /** A press: `button` is the PointerEvent's (0 for a finger, a stylus or the left button). */
  down(id: number, px: number, py: number, size: number, button: number, now: number): boolean {
    if (this.presses.length >= 2 || this.presses.some((p) => p.id === id)) return false;
    this.presses.push({ id, x: px, y: py });
    if (this.presses.length === 2) return this.startPinch(now);
    if (this.drawing && button === 0) {
      this.mode = 'draw';
      this.drawAt = now;
      this.penAt(px, py, size, (x, y) => this.pen.down(x, y, now));
    } else this.mode = 'pan';
    return false;
  }

  move(id: number, px: number, py: number, size: number): void {
    const p = this.presses.find((q) => q.id === id);
    if (!p) return;
    const dx = px - p.x, dy = py - p.y;
    p.x = px;
    p.y = py;
    if (this.mode === 'draw') this.penAt(px, py, size, (x, y) => this.pen.move(x, y));
    else if (this.mode === 'pan') this.view = panView(this.view, dx, dy, size);
    else if (this.mode === 'pinch') {
      const [a, b] = this.presses;
      this.view = panView(this.view, dx / 2, dy / 2, size); // the midpoint moves half as far as one finger
      const d = spread(a, b);
      if (this.pinchSpread < 1) this.pinchSpread = d;
      else if (d >= this.pinchSpread * PINCH_STEP || d <= this.pinchSpread / PINCH_STEP) {
        this.view = zoomView(this.view, d > this.pinchSpread ? 'in' : 'out', canvasToGrid((a.x + b.x) / 2, (a.y + b.y) / 2, size, this.view));
        this.pinchSpread = d;
      }
    }
  }

  /** The press ended (or the browser took it: the stroke drawn so far is kept). */
  up(id: number): boolean {
    const i = this.presses.findIndex((q) => q.id === id);
    if (i < 0) return false;
    this.presses.splice(i, 1);
    const drew = this.mode === 'draw';
    if (this.presses.length === 0) this.mode = 'none';
    else if (this.mode === 'pinch') this.mode = 'pan'; // the finger left over pans, never draws
    return drew && this.pen.up();
  }

  /** Lets go of every press, keeping a stroke in progress (the pen is put away). */
  release(): boolean {
    const drew = this.mode === 'draw';
    this.presses = [];
    this.mode = 'none';
    return drew && this.pen.up();
  }

  /** A wheel event: up (deltaY < 0) zooms in. `at`, in canvas px, is the spot to keep still; none keeps the centre. */
  wheel(deltaY: number, now: number, size: number, at?: { x: number; y: number }): boolean {
    if (deltaY === 0) return false;
    const fresh = now - this.wheelAt >= WHEEL_QUIET_MS;
    this.wheelAt = now;
    return fresh && this.zoom(deltaY < 0 ? 'in' : 'out', size, at);
  }

  /** One zoom step, keeping the canvas spot `at` still (the centre when none is given). True when the view changed. */
  zoom(dir: 'in' | 'out', size: number, at?: { x: number; y: number }): boolean {
    const before = this.view;
    this.view = zoomView(before, dir, at && canvasToGrid(at.x, at.y, size, before));
    return this.view !== before;
  }

  /** Centres the view on grid spot (x, y) at its zoom, kept on the grid. */
  centreOn(x: number, y: number): void {
    this.view = clampView({ cx: x, cy: y, span: this.view.span });
  }

  /** The second finger landed: the press so far was the start of a pinch. */
  private startPinch(now: number): boolean {
    let changed = false;
    if (this.mode === 'draw') changed = now - this.drawAt < PINCH_GRACE_MS ? this.pen.cancel() : this.pen.up();
    this.mode = 'pinch';
    this.pinchSpread = spread(this.presses[0], this.presses[1]);
    return changed;
  }

  /** Hands the pen the grid spot under canvas (px, py), with the eraser's reach at this zoom. */
  private penAt(px: number, py: number, size: number, fn: (x: number, y: number) => void): void {
    this.pen.eraseRadius = eraseRadiusAt(size, this.view);
    const g = canvasToGrid(px, py, size, this.view);
    fn(g.x, g.y);
  }
}
