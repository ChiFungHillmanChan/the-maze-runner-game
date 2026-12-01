import { describe, expect, test } from 'vitest';
import { SECTORS } from '../../../src/core/sectors';
import { DUTY_WITH, type DutyId } from '../../../src/people/duties';
import { STANDING_NOTICES, dutyBoardWords } from '../../../src/people/dutyBoard';
import { MAP_LINES } from '../../../src/render/base/houses';
import { BOARD_REGION, CHART_REGION, boardPage, chartPx } from '../../../src/render/base/words';
import type { Page, Sheet } from '../../../src/render/gfx/wordPainter';

// The duty board's and the Chart House map's page (base detail, part 2, Task 4): where each paper and word sits on the one
// canvas, and what each says. Laid out in design px; painted by the WordPainter.

const HEADER_BAND = 94;
const PX_PER_M = BOARD_REGION.w / 2.04;
const words = dutyBoardWords(7, 'farmer', false);
const page = boardPage(words);
const texts = (p: Page): string[] => [...p.sheets.flatMap((s) => s.lines.map((l) => l.text)), ...(p.marks ?? []).map((m) => m.text)];
/** The sheets that are papers: those in the board's region below the header band (the header and the parchment are not). */
const papers = (p: Page): Sheet[] => p.sheets.filter((s) => s.x < CHART_REGION.x && s.y >= HEADER_BAND);
const area = (s: Sheet): number => s.w * s.h;
const notice = (p: Page): Sheet => papers(p).find((s) => s.lines.some((l) => l.text.startsWith('Day ')))!;
const inside = (r: { x: number; y: number; w: number; h: number }, x: number, y: number): boolean =>
  x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const inEither = (x: number, y: number): boolean => inside(BOARD_REGION, x, y) || inside(CHART_REGION, x, y);

describe('the board and the chart page', () => {
  test("the board's page: the header, today's notice, the duty list, the standing notices", () => {
    const t = texts(page);
    expect(t).toContain('DUTIES');
    expect(t).toContain('Day 7.');
    expect(t).toContain('Today: Farming with Bram.');
    expect(words.duties).toHaveLength(6);
    for (const row of words.duties) expect(t).toContain(row);
    for (const n of STANDING_NOTICES) for (const l of n.lines) expect(t).toContain(l);
    for (const n of words.standing) for (const l of n) expect(t).toContain(l);
    expect(Object.keys(DUTY_WITH)).toHaveLength(6);
    const ps = papers(page);
    expect(area(notice(page))).toBe(Math.max(...ps.map(area)));
    expect(ps.filter((s) => s.torn)).toHaveLength(1);
    for (const s of ps) expect(s.nails ?? 0).toBeGreaterThanOrEqual(1);
    expect(new Set(ps.map((s) => s.tone)).size).toBeGreaterThanOrEqual(3);
  });

  test('before the words are told, the notice is blank and the rest stands', () => {
    const p = boardPage(null);
    expect(notice(boardPage(words)).lines.length).toBeGreaterThan(0);
    const blank = papers(p).filter((s) => s.lines.length === 0 && s.tone === notice(page).tone);
    expect(blank).toHaveLength(1);
    expect(p.sheets.some((s) => s.lines.some((l) => l.text.startsWith('Day ')))).toBe(false);
    const t = texts(p);
    expect(t).toContain('DUTIES');
    expect(t).toContain('Duties');
    expect(t).toContain('THE CHART');
    for (const s of SECTORS) expect(t).toContain(s.letter);
  });

  test('everything stays in its region, and no paper overlaps another or the header', () => {
    const days: [DutyId | null, boolean][] = [['farmer', false], [null, false], ['farmer', true]];
    for (const [duty, runner] of days) {
      const p = boardPage(dutyBoardWords(3, duty, runner));
      for (const s of p.sheets) {
        const ok = (r: { x: number; y: number; w: number; h: number }): boolean => s.x >= r.x && s.y >= r.y && s.x + s.w <= r.x + r.w && s.y + s.h <= r.y + r.h;
        expect(ok(BOARD_REGION) || ok(CHART_REGION)).toBe(true);
      }
      for (const k of p.strokes ?? []) {
        expect(inEither(k.x0, k.y0)).toBe(true);
        expect(inEither(k.x1, k.y1)).toBe(true);
      }
      for (const m of p.marks ?? []) expect(inEither(m.x, m.y)).toBe(true);
      for (const r of p.roses ?? []) expect(inEither(r.x, r.y)).toBe(true);
      const ps = papers(p);
      const grow = 4;
      for (const a of ps) {
        expect(a.y - grow).toBeGreaterThanOrEqual(HEADER_BAND);
        for (const b of ps) {
          if (a === b) continue;
          const apart = a.x + a.w + grow <= b.x - grow || b.x + b.w + grow <= a.x - grow
            || a.y + a.h + grow <= b.y - grow || b.y + b.h + grow <= a.y - grow;
          expect(apart).toBe(true);
        }
      }
    }
  });

  test('readable sizes', () => {
    const body = notice(page).lines[1];
    expect(body.em / PX_PER_M).toBeGreaterThanOrEqual(0.085);
    const header = page.marks!.find((m) => m.text === 'DUTIES')!;
    expect(header.em / PX_PER_M).toBeGreaterThanOrEqual(0.25);
  });

  test('the chart: its title, the zone letters at their bearings, a compass, and the map\'s lines', () => {
    const marks = page.marks!;
    expect(marks.some((m) => m.text === 'THE CHART')).toBe(true);
    const at = new Map<string, { x: number; y: number }>();
    for (const s of SECTORS) {
      const m = marks.filter((k) => k.text === s.letter);
      expect(m).toHaveLength(1);
      const b = (s.id * 60 * Math.PI) / 180;
      // The letters sit at an x-radius of 0.70 so B, C, E and F clear the map's strokes at x = +-0.5.
      const want = chartPx(0.7 * Math.sin(b), 0.36 * Math.cos(b));
      expect(m[0].x).toBeCloseTo(want.x, 0);
      expect(m[0].y).toBeCloseTo(want.y, 0);
      expect(Math.abs(m[0].x - want.x)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(m[0].y - want.y)).toBeLessThanOrEqual(0.5);
      at.set(s.letter, m[0]);
    }
    const mid = chartPx(0, 0);
    const ys = [...at.values()].map((p) => p.y);
    expect(at.get('A')!.y).toBe(Math.min(...ys));
    expect(at.get('D')!.y).toBe(Math.max(...ys));
    for (const l of ['B', 'C']) expect(at.get(l)!.x).toBeGreaterThan(mid.x);
    for (const l of ['E', 'F']) expect(at.get(l)!.x).toBeLessThan(mid.x);
    // Clockwise: B above C, F above E.
    expect(at.get('B')!.y).toBeLessThan(at.get('C')!.y);
    expect(at.get('F')!.y).toBeLessThan(at.get('E')!.y);
    expect(page.roses).toHaveLength(1);
    expect(marks.some((m) => m.text === 'N')).toBe(true);
    const strokes = page.strokes!;
    expect(strokes).toHaveLength(MAP_LINES.length);
    MAP_LINES.forEach(([x0, y0, x1, y1], i) => {
      const a = chartPx(x0, y0), b = chartPx(x1, y1);
      expect(strokes[i]).toMatchObject({ x0: a.x, y0: a.y, x1: b.x, y1: b.y });
    });
    const parchment = page.sheets.filter((s) => s.x >= CHART_REGION.x);
    expect(parchment).toHaveLength(1);
    expect(parchment[0]).toMatchObject({ x: CHART_REGION.x, y: CHART_REGION.y, w: CHART_REGION.w, h: CHART_REGION.h });
    expect(parchment[0].tilt ?? 0).toBe(0);
  });

  test('chartPx maps the parchment: its middle, its corners', () => {
    const mid = chartPx(0, 0);
    expect(mid.x).toBeCloseTo(CHART_REGION.x + CHART_REGION.w / 2, 6);
    expect(mid.y).toBeCloseTo(CHART_REGION.y + CHART_REGION.h / 2, 6);
    const tl = chartPx(-0.95, 0.65);
    expect(tl.x).toBeCloseTo(CHART_REGION.x, 6);
    expect(tl.y).toBeCloseTo(CHART_REGION.y, 6);
    const br = chartPx(0.95, -0.65);
    expect(br.x).toBeCloseTo(CHART_REGION.x + CHART_REGION.w, 6);
    expect(br.y).toBeCloseTo(CHART_REGION.y + CHART_REGION.h, 6);
  });
});
