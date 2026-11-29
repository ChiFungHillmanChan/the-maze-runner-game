import { afterEach, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { N } from '../../src/core/grid';
import { inkMarks } from '../../src/ui/journal';
import {
  MAP_SPANS, MapGestures, PAD, PenState, canvasToGrid, clampView, eraseRadiusAt, gridToCanvas, mapScale, penExit, viewCells, zoomView,
  type MapView,
} from '../../src/ui/pen';

/** The whole grid in one view: the map as it was drawn before it could zoom. */
const WHOLE: MapView = { cx: N / 2, cy: N / 2, span: N };

test('canvas and grid map both ways', () => {
  const size = 600;
  expect(PAD).toBe(16);
  expect(canvasToGrid(16, 16, size, WHOLE)).toEqual({ x: 0, y: 0 });
  const far = canvasToGrid(size - PAD, size - PAD, size, WHOLE);
  expect(far.x).toBeCloseTo(N);
  expect(far.y).toBeCloseTo(N);
  for (const [px, py] of [[16, 16], [123.4, 377.9], [300, 300], [584, 20.5]]) {
    const g = canvasToGrid(px, py, size, WHOLE);
    const back = gridToCanvas(g.x, g.y, size, WHOLE);
    expect(back.x).toBeCloseTo(px);
    expect(back.y).toBeCloseTo(py);
  }
  const mid = gridToCanvas(N / 2, N / 2, 432, WHOLE);
  expect(mid).toEqual({ x: 216, y: 216 });
});

/** Views at every zoom step: centred, pushed into each corner and off centre, each kept on the grid. */
const VIEWS: MapView[] = MAP_SPANS.flatMap((span) =>
  [[N / 2, N / 2], [0, 0], [N, N], [0, N], [N * 0.3, N * 0.7]].map(([cx, cy]) => clampView({ cx, cy, span })));

test('canvasToGrid inverts gridToCanvas at every span and pan', () => {
  const size = 600;
  for (const v of VIEWS) {
    // The map's inner square shows exactly the view's window.
    const tl = canvasToGrid(PAD, PAD, size, v);
    const br = canvasToGrid(size - PAD, size - PAD, size, v);
    expect(tl.x).toBeCloseTo(v.cx - v.span / 2, 9);
    expect(tl.y).toBeCloseTo(v.cy - v.span / 2, 9);
    expect(br.x).toBeCloseTo(v.cx + v.span / 2, 9);
    expect(br.y).toBeCloseTo(v.cy + v.span / 2, 9);
    for (const [px, py] of [[PAD, PAD], [123.4, 377.9], [size / 2, size / 2], [size - PAD, 20.5], [0, size]]) {
      const g = canvasToGrid(px, py, size, v);
      const back = gridToCanvas(g.x, g.y, size, v);
      expect(back.x).toBeCloseTo(px, 9);
      expect(back.y).toBeCloseTo(py, 9);
    }
  }
  // A mark put down at one zoom and pan is shown, and read back, on the same grid spot and cell at every other.
  const mark = canvasToGrid(211.5, 340.25, size, VIEWS[0]);
  for (const v of VIEWS) {
    const shown = gridToCanvas(mark.x, mark.y, size, v);
    const again = canvasToGrid(shown.x, shown.y, size, v);
    expect(again.x).toBeCloseTo(mark.x, 9);
    expect(again.y).toBeCloseTo(mark.y, 9);
    expect([Math.floor(again.x), Math.floor(again.y)]).toEqual([Math.floor(mark.x), Math.floor(mark.y)]);
  }
});

test('clampView keeps the window on the grid', () => {
  expect(MAP_SPANS).toEqual([40, 80, 155]);
  const [near, , wide] = MAP_SPANS;
  // A window centred near the north-west corner slides until it meets the grid's edge: (2, 2) span 40 → (20, 20).
  expect(clampView({ cx: 2, cy: 2, span: near })).toEqual({ cx: near / 2, cy: near / 2, span: near });
  expect(clampView({ cx: N - 1, cy: N + 9, span: near })).toEqual({ cx: N - near / 2, cy: N - near / 2, span: near });
  // One already on the grid stays where it is.
  expect(clampView({ cx: N / 2 + 3.25, cy: near / 2, span: near })).toEqual({ cx: N / 2 + 3.25, cy: near / 2, span: near });
  // The widest span: (2, 2) → (77.5, 77.5) for N = 155, where it shows the whole grid and is always centred.
  expect(clampView({ cx: 2, cy: 2, span: wide })).toEqual({ cx: Math.min(wide, N) / 2, cy: Math.min(wide, N) / 2, span: wide });
  for (const [cx, cy] of [[0, 0], [N, 3], [N / 3, N]]) expect(clampView({ cx, cy, span: N })).toEqual({ cx: N / 2, cy: N / 2, span: N });
  for (const v of VIEWS) {
    expect(v.cx - v.span / 2).toBeGreaterThanOrEqual(0);
    expect(v.cy + v.span / 2).toBeLessThanOrEqual(N);
  }
});

test('the map draws only the cells inside the view, and a ring of one more for the walls on its edge', () => {
  for (const v of VIEWS) {
    const r = viewCells(v);
    expect(r.x0).toBe(Math.max(0, Math.floor(v.cx - v.span / 2) - 1));
    expect(r.y1).toBe(Math.min(N - 1, Math.ceil(v.cy + v.span / 2)));
    expect(r.x1 - r.x0 + 1).toBeLessThanOrEqual(v.span + 3);
  }
  expect(viewCells(WHOLE)).toEqual({ x0: 0, y0: 0, x1: N - 1, y1: N - 1 });
});

test('zoom steps through the spans, keeps the spot under the pointer where it is, and stops at each end', () => {
  const size = 600;
  const near = clampView({ cx: N / 2, cy: N / 2, span: MAP_SPANS[0] });
  expect(zoomView(near, 'in')).toBe(near); // as near as it goes
  const mid = zoomView(near, 'out');
  expect(mid).toEqual({ cx: N / 2, cy: N / 2, span: MAP_SPANS[1] });
  const far = zoomView(mid, 'out');
  expect(far.span).toBe(MAP_SPANS[2]);
  expect(zoomView(far, 'out')).toBe(far);

  // In toward a spot: it stays under the pointer at each step.
  const [px, py] = [180, 420];
  const spot = canvasToGrid(px, py, size, far);
  let v = far;
  for (const span of [MAP_SPANS[1], MAP_SPANS[0]]) {
    v = zoomView(v, 'in', spot);
    expect(v.span).toBe(span);
    const back = gridToCanvas(spot.x, spot.y, size, v);
    expect(back.x).toBeCloseTo(px, 9);
    expect(back.y).toBeCloseTo(py, 9);
  }
  // Out again from a corner: the window is kept on the grid.
  const corner = clampView({ cx: 0, cy: 0, span: MAP_SPANS[0] });
  expect(zoomView(corner, 'out', { x: 0, y: 0 })).toEqual(clampView({ cx: 0, cy: 0, span: MAP_SPANS[1] }));
});

test('the eraser reaches the same distance on screen at every zoom', () => {
  for (const size of [300, 600]) {
    for (const v of VIEWS) expect(eraseRadiusAt(size, v) * mapScale(size, v)).toBeCloseTo(CONFIG.MARKS.erasePx, 9);
  }
  // At every zoom, the eraser pressed a little off a mark (in screen px) rubs it out; further off, it does not.
  const size = 600;
  for (const v of VIEWS) {
    const mark = { x: v.cx + v.span / 7, y: v.cy - v.span / 9 };
    const at = gridToCanvas(mark.x, mark.y, size, v);
    for (const [off, gone] of [[CONFIG.MARKS.erasePx - 2, true], [CONFIG.MARKS.erasePx + 3, false]] as const) {
      const pen = new PenState();
      pen.strokes = [[mark.x, mark.y]];
      pen.tool = 'eraser';
      const map = new MapGestures(pen);
      map.view = v;
      map.drawing = true;
      map.down(1, at.x + off, at.y, size, 0, 0);
      expect(map.up(1)).toBe(gone);
      expect(pen.strokes).toHaveLength(gone ? 0 : 1);
    }
  }
});

test('with the pen off a drag moves the map; with it on, a drag draws in grid units and the map stays put', () => {
  const size = 600;
  const pen = new PenState();
  const map = new MapGestures(pen);
  const start = clampView({ cx: N / 2, cy: N / 2, span: MAP_SPANS[0] });
  map.view = start;
  const s = mapScale(size, start);
  map.down(1, 300, 300, size, 0, 0);
  map.move(1, 250, 280, size);
  expect(map.up(1)).toBe(false);
  expect(pen.strokes).toEqual([]);
  // The map follows the finger: the spot pressed is under it still.
  expect(map.view.cx).toBeCloseTo(start.cx + 50 / s, 9);
  expect(map.view.cy).toBeCloseTo(start.cy + 20 / s, 9);
  const pressed = canvasToGrid(300, 300, size, start);
  const under = canvasToGrid(250, 280, size, map.view);
  expect(under.x).toBeCloseTo(pressed.x, 9);
  expect(under.y).toBeCloseTo(pressed.y, 9);

  map.drawing = true;
  const v = map.view;
  map.down(2, 100, 100, size, 0, 1000);
  map.move(2, 140, 100, size);
  expect(map.up(2)).toBe(true);
  expect(map.view).toBe(v);
  const a = canvasToGrid(100, 100, size, v);
  const b = canvasToGrid(140, 100, size, v);
  expect(pen.strokes).toHaveLength(1);
  pen.strokes[0].forEach((p, i) => expect(Math.abs(p - [a.x, a.y, b.x, b.y][i])).toBeLessThanOrEqual(0.005 + 1e-9));

  // While drawing, the right or middle button still moves the map, and draws nothing.
  for (const button of [2, 1]) {
    const before = map.view;
    map.down(3, 300, 300, size, button, 2000);
    map.move(3, 320, 300, size);
    expect(map.up(3)).toBe(false);
    expect(map.view.cx).toBeCloseTo(before.cx - 20 / s, 9);
  }
  expect(pen.strokes).toHaveLength(1);
});

test('a view change mid-stroke ends the stroke where it is, saved, and the rest of that press inks nothing', () => {
  const size = 600;
  // R or Centre (centreOn), + or − (zoom), a wheel step, or the view set outright (the journal re-centring).
  const changes: Record<string, (map: MapGestures) => void> = {
    zoom: (map) => expect(map.zoom('out', size)).toBe(true),
    wheel: (map) => expect(map.wheel(3, 1000, size)).toBe(true),
    centre: (map) => map.centreOn(N / 2 + 20, N / 2 - 15),
    set: (map) => (map.view = clampView({ cx: N / 2 - 30, cy: N / 2, span: MAP_SPANS[1] })),
  };
  for (const [name, change] of Object.entries(changes)) {
    const pen = new PenState();
    const map = new MapGestures(pen);
    let cuts = 0;
    map.onStrokeCut = () => cuts++;
    map.view = clampView({ cx: N / 2, cy: N / 2, span: MAP_SPANS[1] });
    map.drawing = true;
    map.down(1, 200, 200, size, 0, 0);
    map.move(1, 240, 200, size);
    const drawn = [...pen.strokes[0]];
    const before = map.view;
    change(map);
    expect(map.view, name).not.toEqual(before);
    expect(cuts, name).toBe(1); // the stroke so far is saved now
    // The same canvas spot now falls elsewhere on the grid: no straight line is inked across to it.
    map.move(1, 250, 210, size);
    map.move(1, 260, 220, size);
    expect(pen.strokes, name).toEqual([drawn]);
    expect(map.up(1), name).toBe(false); // nothing more to save
    expect(cuts, name).toBe(1);
    // The next press draws as ever.
    map.down(2, 100, 100, size, 0, 5000);
    map.move(2, 140, 100, size);
    expect(map.up(2), name).toBe(true);
    expect(pen.strokes, name).toHaveLength(2);
  }
});

test('the eraser\'s press ends likewise on a view change, keeping what it rubbed out; a step that moves nothing ends nothing', () => {
  const size = 600;
  const pen = new PenState();
  const map = new MapGestures(pen);
  let cuts = 0;
  map.onStrokeCut = () => cuts++;
  map.view = clampView({ cx: N / 2, cy: N / 2, span: MAP_SPANS[0] });
  map.drawing = true;
  // A wheel step in at the nearest zoom, or a re-centre on the centre already shown, changes nothing: drawing goes on.
  map.down(1, 200, 200, size, 0, 0);
  map.move(1, 240, 200, size);
  expect(map.wheel(-3, 1000, size)).toBe(false);
  expect(map.zoom('in', size)).toBe(false);
  map.centreOn(map.view.cx, map.view.cy);
  map.move(1, 280, 200, size);
  expect(cuts).toBe(0);
  expect(map.up(1)).toBe(true);
  expect(pen.strokes).toHaveLength(1);
  expect(pen.strokes[0].length).toBeGreaterThan(4);

  pen.tool = 'eraser';
  const at = gridToCanvas(pen.strokes[0][0], pen.strokes[0][1], size, map.view);
  map.down(2, at.x, at.y, size, 0, 2000);
  expect(pen.strokes).toEqual([]);
  expect(map.zoom('out', size)).toBe(true);
  expect(cuts).toBe(1);
  expect(map.up(2)).toBe(false);
});

test('two fingers always move or zoom the map; a second finger takes back the stroke the first one just began', () => {
  const size = 600;
  const pen = new PenState();
  const map = new MapGestures(pen);
  map.view = clampView({ cx: N / 2, cy: N / 2, span: MAP_SPANS[1] });
  map.drawing = true;
  map.down(1, 200, 300, size, 0, 0);
  map.move(1, 205, 300, size);
  expect(pen.strokes).toHaveLength(1);
  expect(map.down(2, 400, 300, size, 0, 100)).toBe(false); // a pinch, not a stroke: nothing to save
  expect(pen.strokes).toEqual([]);
  // Spread apart past the step: one step nearer, and no more until the spread grows by another step.
  map.move(2, 480, 300, size);
  expect(map.view.span).toBe(MAP_SPANS[0]);
  map.move(2, 500, 300, size);
  expect(map.view.span).toBe(MAP_SPANS[0]);
  // Pinched together: one step further out.
  map.move(2, 300, 300, size);
  expect(map.view.span).toBe(MAP_SPANS[1]);
  // The finger left over moves the map and never draws.
  expect(map.up(2)).toBe(false);
  const before = map.view;
  map.move(1, 180, 300, size);
  expect(map.view.cx).toBeGreaterThan(before.cx);
  expect(map.up(1)).toBe(false);
  expect(pen.strokes).toEqual([]);

  // A stroke well under way is kept when a second finger lands, and saved.
  map.down(1, 100, 100, size, 0, 5000);
  map.move(1, 150, 100, size);
  expect(map.down(2, 300, 300, size, 0, 5400)).toBe(true);
  expect(pen.strokes).toHaveLength(1);
  map.move(1, 160, 120, size);
  expect(pen.strokes[0]).toHaveLength(4); // the pinch adds nothing to it
  map.up(1);
  map.up(2);
});

test('a wheel gesture zooms one step, toward the pointer', () => {
  const size = 600;
  const map = new MapGestures(new PenState());
  map.view = clampView({ cx: N / 2, cy: N / 2, span: N });
  const at = { x: 180, y: 420 };
  const spot = canvasToGrid(at.x, at.y, size, map.view);
  expect(map.wheel(-3, 0, size, at)).toBe(true);
  expect(map.view.span).toBe(MAP_SPANS[1]);
  const back = gridToCanvas(spot.x, spot.y, size, map.view);
  expect(back.x).toBeCloseTo(at.x, 9);
  expect(back.y).toBeCloseTo(at.y, 9);
  expect(map.wheel(-40, 60, size, at)).toBe(false); // the same flick
  expect(map.wheel(-40, 230, size, at)).toBe(false); // still going
  expect(map.view.span).toBe(MAP_SPANS[1]);
  expect(map.wheel(-2, 500, size)).toBe(true); // a new one, about the centre
  expect(map.view.span).toBe(MAP_SPANS[0]);
  expect(map.wheel(-2, 900, size)).toBe(false); // as near as it goes
  expect(map.wheel(0, 1200, size)).toBe(false);
  expect(map.wheel(5, 1500, size)).toBe(true);
  expect(map.view.span).toBe(MAP_SPANS[1]);
});

test('re-centring keeps the zoom and keeps the window on the grid', () => {
  const map = new MapGestures(new PenState());
  map.view = clampView({ cx: N / 2, cy: N / 2, span: MAP_SPANS[1] });
  map.centreOn(N / 2 + 10.5, N / 2 - 4);
  expect(map.view).toEqual({ cx: N / 2 + 10.5, cy: N / 2 - 4, span: MAP_SPANS[1] });
  map.centreOn(0.5, N - 0.5);
  expect(map.view).toEqual(clampView({ cx: 0.5, cy: N - 0.5, span: MAP_SPANS[1] }));
});

test('a pinch\'s first finger can be taken back: cancel drops the stroke in progress, keeping what an eraser rubbed out', () => {
  const pen = new PenState();
  pen.strokes = [[1, 1]];
  pen.down(5, 5, 0);
  pen.move(6, 5);
  expect(pen.cancel()).toBe(false);
  expect(pen.strokes).toEqual([[1, 1]]);
  pen.tool = 'eraser';
  pen.down(1, 1, 10);
  expect(pen.cancel()).toBe(true);
  expect(pen.strokes).toEqual([]);
  expect(pen.cancel()).toBe(false); // nothing pressed
});

test('pen strokes and eraser', () => {
  const pen = new PenState();
  expect(pen.tool).toBe('pen');
  pen.down(2, 2, 0);
  pen.move(3, 2);
  pen.move(4, 2.5);
  expect(pen.up()).toBe(true);
  expect(pen.strokes).toEqual([[2, 2, 3, 2, 4, 2.5]]);
  expect(pen.up()).toBe(false); // nothing was down

  pen.down(9, 9, 10); // a tap is a one-point stroke: a dot
  expect(pen.up()).toBe(true);
  expect(pen.strokes).toHaveLength(2);

  pen.tool = 'eraser';
  pen.down(10, 10, 20); // touches neither
  expect(pen.up()).toBe(false);
  pen.down(3, 2.1, 30); // on the first stroke: the whole stroke goes
  expect(pen.strokes).toEqual([[9, 9]]);
  pen.move(9.2, 9); // a drag rubs out what it passes over too
  expect(pen.strokes).toEqual([]);
  expect(pen.up()).toBe(true);
});

test('a move with nothing down draws nothing, and a full map takes no new stroke', () => {
  const pen = new PenState();
  pen.move(1, 1);
  expect(pen.strokes).toEqual([]);
  pen.strokes = Array.from({ length: 300 }, () => [1, 1]);
  pen.down(5, 5, 0);
  pen.move(6, 6);
  expect(pen.up()).toBe(false);
  expect(pen.strokes).toHaveLength(300);
});

test('undo', () => {
  const pen = new PenState();
  pen.down(1, 1, 0);
  pen.up();
  pen.down(5, 5, 0);
  pen.move(6, 5);
  pen.up();
  expect(pen.undo()).toBe(true);
  expect(pen.strokes).toEqual([[1, 1]]);
  expect(pen.undo()).toBe(true);
  expect(pen.undo()).toBe(false);
  expect(pen.strokes).toEqual([]);
});

test('clear needs a second tap within 3 s', () => {
  expect(CONFIG.MARKS.clearWindowMs).toBe(3000);
  const pen = new PenState();
  pen.strokes = [[1, 1], [2, 2]];
  expect(pen.clear(0)).toBe(false);
  expect(pen.clearArmed(1000)).toBe(true);
  expect(pen.strokes).toHaveLength(2);
  expect(pen.clear(2999)).toBe(true);
  expect(pen.strokes).toEqual([]);
  expect(pen.clearArmed(3000)).toBe(false); // used up

  const late = new PenState();
  late.strokes = [[1, 1]];
  expect(late.clear(0)).toBe(false);
  expect(late.clearArmed(3001)).toBe(false);
  expect(late.clear(3001)).toBe(false); // too late: that tap arms it again
  expect(late.strokes).toHaveLength(1);
  expect(late.clear(4000)).toBe(true);
});

test('drawing between the two Clear taps disarms it', () => {
  const pen = new PenState();
  pen.strokes = [[1, 1]];
  pen.clear(0);
  pen.down(4, 4, 500);
  pen.up();
  expect(pen.clearArmed(600)).toBe(false);
  expect(pen.clear(700)).toBe(false);
  expect(pen.strokes).toHaveLength(2);
});

test('leaving the pen: Done and M close the journal and take the run back; Esc does neither, so the run pauses', () => {
  expect(penExit('button')).toEqual({ closeJournal: true, relock: true });
  expect(penExit('key')).toEqual({ closeJournal: true, relock: true });
  expect(penExit('esc')).toEqual({ closeJournal: false, relock: false });
});

afterEach(() => vi.unstubAllGlobals());

/** The drawing state a 2D context keeps, with save() and restore() as a stack, and what each stroke and fill drew with. */
function fakeContext() {
  type State = { strokeStyle: string; fillStyle: string; lineWidth: number; lineCap: string; lineJoin: string };
  const stack: State[] = [];
  const drawn: string[] = [];
  const g = {
    strokeStyle: '#000000', fillStyle: '#000000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter',
    save() { stack.push({ strokeStyle: g.strokeStyle, fillStyle: g.fillStyle, lineWidth: g.lineWidth, lineCap: g.lineCap, lineJoin: g.lineJoin }); },
    restore() { const s = stack.pop(); if (s) Object.assign(g, s); },
    stroke() { drawn.push(`stroke ${g.strokeStyle} ${g.lineJoin} ${g.lineCap}`); },
    fill() { drawn.push(`fill ${g.fillStyle}`); },
  };
  return { g, drawn, depth: () => stack.length };
}

test('the marks ink leaves the shared map context as it found it (the Yard\'s dashed corners stay square)', () => {
  vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} arc() {} });
  const { g, drawn, depth } = fakeContext();
  g.strokeStyle = g.fillStyle = 'rgba(38, 33, 28, 0.55)';
  g.lineWidth = 0.8;
  const before = { ...g };
  inkMarks(g as unknown as CanvasRenderingContext2D, [[1, 1, 2, 2, 3, 1], [4, 4]], 600, WHOLE);
  expect(drawn).toEqual(['stroke #2a4d9c round round', 'fill #2a4d9c']); // in blue ink, round-ended
  for (const k of ['strokeStyle', 'fillStyle', 'lineWidth', 'lineCap', 'lineJoin'] as const) expect(g[k]).toBe(before[k]);
  expect(depth()).toBe(0);
});
