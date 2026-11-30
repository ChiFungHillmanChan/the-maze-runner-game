import { expect, test } from 'vitest';
import type { GlowFigure } from '../../src/core/glow';
import { toGrid } from '../../src/core/grid';
import { GLOW_LINE, MARK_MIN_PX, drawGlowMarks, markSize, type GlowView } from '../../src/ui/glowMarks';
import { gridToCanvas, mapScale, type MapView } from '../../src/ui/pen';

// The glow's map marks (spec 7.2): each Husk's footprint at the map's scale, on a recording stub context.

/** One ellipse as drawn: centre, radii, rotation, and the globalAlpha at the fill after it. */
interface Drawn { x: number; y: number; rx: number; ry: number; rot: number; alpha: number }

/** A 2D context that draws nothing and logs each ellipse with the globalAlpha its fill had. */
function recorder(size: number): { g: CanvasRenderingContext2D; drawn: Drawn[] } {
  const drawn: Drawn[] = [];
  let pending: Omit<Drawn, 'alpha'>[] = [];
  const target: Record<string | symbol, unknown> = {
    canvas: { width: size, height: size },
    globalAlpha: 1,
    beginPath: () => void (pending = []),
    ellipse: (x: number, y: number, rx: number, ry: number, rot: number) => void pending.push({ x, y, rx, ry, rot }),
    fill: () => {
      for (const p of pending) drawn.push({ ...p, alpha: target.globalAlpha as number });
      pending = [];
    },
  };
  const g = new Proxy(target, {
    get: (t, k) => (k in t ? t[k] : () => {}),
    set: (t, k, v) => ((t[k] = v), true),
  });
  return { g: g as unknown as CanvasRenderingContext2D, drawn };
}

const mark = (x: number, z: number, heading = 0, size = 1): GlowFigure => ({ x, z, heading, size });
const glow = (marks: GlowFigure[], level = 1, onMap = true): GlowView => ({ level, marks, onMap });

test('the line reads as the spec has it', () => {
  expect(GLOW_LINE).toBe('The roots are glowing.');
});

test("a mark is a Husk's footprint at the map's scale, never under 1.5 px (Review Focus 5)", () => {
  expect(markSize(1, 15)).toEqual({ w: 3, d: 1.875 });
  const big = markSize(1.04, 15);
  expect(big.w).toBeCloseTo(3.12, 10);
  expect(big.d).toBeCloseTo(1.95, 10);
  expect(markSize(1, 3)).toEqual({ w: MARK_MIN_PX, d: MARK_MIN_PX });
  expect(MARK_MIN_PX).toBe(1.5);
});

test("on the journal's map a mark stands where the grid puts it, sized by mapScale, turned by its heading, at the glow's level", () => {
  const view: MapView = { cx: toGrid(0), cy: toGrid(0), span: 40 };
  const size = 600;
  const at = gridToCanvas(toGrid(0), toGrid(0), size, view);
  const foot = markSize(1, mapScale(size, view));
  const { g, drawn } = recorder(size);
  drawGlowMarks(g, glow([mark(0, 0, 0.3)]), size, view, false);
  expect(drawn).toHaveLength(1);
  const [d] = drawn;
  expect(d.x).toBeCloseTo(at.x, 10);
  expect(d.y).toBeCloseTo(at.y, 10);
  expect(d.rx).toBeCloseTo(foot.w / 2, 10);
  expect(d.ry).toBeCloseTo(foot.d / 2, 10);
  expect(d.rot).toBe(0.3);
  expect(d.alpha).toBe(1);

  const faint = recorder(size);
  drawGlowMarks(faint.g, glow([mark(0, 0, 0.3)], 0.4), size, view, false);
  expect(faint.drawn.map((e) => e.alpha)).toEqual([0.4]);
});

test("on the corner map the px per cell is size / span, with no margin: a mark at the view's centre stands at the middle", () => {
  const size = 132;
  const view: MapView = { cx: toGrid(10), cy: toGrid(-6), span: 22 };
  const { g, drawn } = recorder(size);
  drawGlowMarks(g, glow([mark(10, -6, 1.1, 1.02)]), size, view, true);
  expect(drawn).toHaveLength(1);
  const foot = markSize(1.02, size / view.span);
  expect(drawn[0].x).toBeCloseTo(size / 2, 10);
  expect(drawn[0].y).toBeCloseTo(size / 2, 10);
  expect(drawn[0].rx).toBeCloseTo(foot.w / 2, 10);
  expect(drawn[0].ry).toBeCloseTo(foot.d / 2, 10);
  expect(drawn[0].rot).toBe(1.1);
});

test('nothing shows at level 0 or without a map carried; two marks draw two', () => {
  const view: MapView = { cx: toGrid(0), cy: toGrid(0), span: 40 };
  for (const v of [glow([mark(0, 0)], 0), glow([mark(0, 0)], 1, false), glow([])]) {
    const { g, drawn } = recorder(600);
    drawGlowMarks(g, v, 600, view, false);
    expect(drawn).toEqual([]);
  }
  const { g, drawn } = recorder(600);
  drawGlowMarks(g, glow([mark(0, 0), mark(8, -12, 2)]), 600, view, false);
  expect(drawn).toHaveLength(2);
  expect(drawn[1].x - drawn[0].x).toBeCloseTo((8 / 4) * mapScale(600, view), 10);
});
