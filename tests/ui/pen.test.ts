import { afterEach, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { N } from '../../src/core/grid';
import { inkMarks } from '../../src/ui/journal';
import { PAD, PenState, canvasToGrid, gridToCanvas, penExit } from '../../src/ui/pen';

test('canvas and grid map both ways', () => {
  const size = 600;
  expect(PAD).toBe(16);
  expect(canvasToGrid(16, 16, size)).toEqual({ x: 0, y: 0 });
  const far = canvasToGrid(size - PAD, size - PAD, size);
  expect(far.x).toBeCloseTo(N);
  expect(far.y).toBeCloseTo(N);
  for (const [px, py] of [[16, 16], [123.4, 377.9], [300, 300], [584, 20.5]]) {
    const g = canvasToGrid(px, py, size);
    const back = gridToCanvas(g.x, g.y, size);
    expect(back.x).toBeCloseTo(px);
    expect(back.y).toBeCloseTo(py);
  }
  const mid = gridToCanvas(N / 2, N / 2, 432);
  expect(mid).toEqual({ x: 216, y: 216 });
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
  inkMarks(g as unknown as CanvasRenderingContext2D, [[1, 1, 2, 2, 3, 1], [4, 4]], 600);
  expect(drawn).toEqual(['stroke #2a4d9c round round', 'fill #2a4d9c']); // in blue ink, round-ended
  for (const k of ['strokeStyle', 'fillStyle', 'lineWidth', 'lineCap', 'lineJoin'] as const) expect(g[k]).toBe(before[k]);
  expect(depth()).toBe(0);
});
