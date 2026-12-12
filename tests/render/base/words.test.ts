import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { SECTORS } from '../../../src/core/sectors';
import { STANDING_NOTICES, dutyBoardWords } from '../../../src/people/dutyBoard';
import { TODO_EXTRA, TODO_LINES } from '../../../src/story/script/s18';
import { MAP_LINES, MAP_SHEET, chartSheet } from '../../../src/render/base/houses';
import { BOARD_REGION, CHART_REGION, HEADER_PX, boardPage, buildBaseWords, chartPx } from '../../../src/render/base/words';
import { BOARD_SHEET, boardSheet } from '../../../src/render/base/yard';
import { DESIGN_H, DESIGN_W, pinPositions, sheetRows, type Page, type Sheet } from '../../../src/render/gfx/wordPainter';
import { HIGH, LOW, drawCost, tell } from '../drawCost';

// The duty board's and the Chart House map's page (base detail, part 2, Task 4): where each paper and word sits on the one
// canvas, and what each says. Laid out in design px; painted by the WordPainter.

const HEADER_BAND = 94;
const PX_PER_M = BOARD_REGION.w / 2.04;
/** The ten at the start, as the roster paints them; and a roster after cuts, one slot deleted. */
const TEN = ['Rook', 'Mara', 'Pell', 'Kit', 'Hollis', 'Lio', 'Tamsin', 'Sol', 'Dace', 'Tove'];
const CUT = ['Rook', 'Mara', 'Pell', 'Unnamed, CUT · day 3', 'Hollis', 'Lio', 'Tamsin', '', 'CUT · day 6', 'Tove'];
const words = dutyBoardWords(7, TODO_LINES[7], TEN);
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
  test("the board's page: the header, today's notice, the roster, the standing notices", () => {
    const t = texts(page);
    expect(t).toContain('DUTIES');
    expect(t).toContain('Day 7.');
    expect(t).toContain(TODO_LINES[7][0]);
    expect(t).toContain('Roster');
    expect(t).not.toContain('Duties');
    expect(words.roster).toHaveLength(10);
    for (const row of words.roster) expect(t).toContain(row);
    for (const n of STANDING_NOTICES) for (const l of n.lines) expect(t).toContain(l);
    for (const n of words.standing) for (const l of n) expect(t).toContain(l);
    const ps = papers(page);
    expect(area(notice(page))).toBe(Math.max(...ps.map(area)));
    expect(ps.filter((s) => s.torn)).toHaveLength(1);
    for (const s of ps) expect(s.nails ?? 0).toBeGreaterThanOrEqual(1);
    expect(new Set(ps.map((s) => s.tone)).size).toBeGreaterThanOrEqual(3);
  });

  test('before the words are told, the notice and the roster are blank and the rest stands', () => {
    const p = boardPage(null);
    expect(notice(boardPage(words)).lines.length).toBeGreaterThan(0);
    const blank = papers(p).filter((s) => s.lines.length === 0 && s.tone === notice(page).tone);
    expect(blank).toHaveLength(1);
    expect(p.sheets.some((s) => s.lines.some((l) => l.text.startsWith('Day ')))).toBe(false);
    const t = texts(p);
    expect(t).toContain('DUTIES');
    expect(t).toEqual(expect.arrayContaining(['Roster']));
    for (const name of TEN) expect(t).not.toContain(name); // the roster is the run's: nothing until told
    expect(t).toContain('THE CHART');
    for (const s of SECTORS) expect(t).toContain(s.letter);
  });

  test('everything stays in its region, and no paper overlaps another or the header', () => {
    // A day of two lines and both extras, a day with one, a day with none; the ten, and a roster after cuts.
    const days: [readonly string[], readonly string[]][] = [
      [[...TODO_LINES[2], TODO_EXTRA.getup, TODO_EXTRA.check], TEN], [TODO_LINES[3], CUT], [[], CUT],
    ];
    for (const [today, roster] of days) {
      const p = boardPage(dutyBoardWords(3, today, roster));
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

  test('a long translated task, pinned roster and standing notices leave their turned margins clear', () => {
    const long = '測試對話之後記得返到自己個房間，喺鐘聲響之前去過每一個地標。'.repeat(12);
    const translated = boardPage(dutyBoardWords(1, [long, 'X'.repeat(90)], TEN));
    const ctx = {
      font: '',
      measureText(t: string) {
        return { width: Array.from(t).length * Number(/([\d.]+)px/.exec(this.font)![1]) };
      },
    };
    for (const s of papers(translated)) {
      const rows = sheetRows(ctx, s);
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        ctx.font = row.font;
        expect(row.x).toBeGreaterThanOrEqual(s.pad!);
        expect(row.x + ctx.measureText(row.text).width).toBeLessThanOrEqual(s.w - s.pad! + 0.01);
        expect(row.y + row.em * 0.25).toBeLessThanOrEqual(s.h - s.pad! + 0.01);
        for (const [,y] of pinPositions(s)) expect(row.y - row.em).toBeGreaterThanOrEqual(y + 3.4);
      }
      expect(s.x + s.w + 8).toBeLessThanOrEqual(BOARD_REGION.w);
      expect(s.y + s.h + 8).toBeLessThanOrEqual(BOARD_REGION.h);
    }
    expect(sheetRows(ctx, notice(translated)).at(-1)?.text.endsWith('…')).toBe(true);
    const board = buildBaseWords();
    board.show(dutyBoardWords(1, [long], TEN));
    expect(board.painter.painted).toContain(long);
    expect(board.painter.painted).toContain('Kit');
    board.show(dutyBoardWords(2, TODO_LINES[2], CUT));
    expect(board.painter.painted).not.toContain('Kit');
    expect(board.painter.painted).not.toContain(long);
    expect(board.painter.painted).toContain(CUT[3]);
    expect(board.painter.painted).toContain(TODO_LINES[2][0]);
    board.dispose();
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

describe('the regions and the sizes they are made from', () => {
  test("the board's and the chart's regions are a 4 px gutter apart, so filtering at one edge never reads the other", () => {
    expect(CHART_REGION.x - (BOARD_REGION.x + BOARD_REGION.w)).toBeGreaterThanOrEqual(4);
    expect(CHART_REGION.x + CHART_REGION.w).toBeLessThanOrEqual(DESIGN_W);
    expect(CHART_REGION.y + CHART_REGION.h).toBeLessThanOrEqual(DESIGN_H);
    // The parchment keeps its 1.9 : 1.3 aspect (to the px).
    expect(Math.abs(CHART_REGION.w / CHART_REGION.h - MAP_SHEET.w / MAP_SHEET.h)).toBeLessThan(0.01);
  });

  test("the chart quad's UVs sit inside the chart region's pixel box", () => {
    const mesh = buildBaseWords();
    const uv = mesh.geometry.getAttribute('uv');
    for (let i = 4; i < 8; i++) {
      const x = uv.getX(i) * DESIGN_W, y = (1 - uv.getY(i)) * DESIGN_H;
      expect(x).toBeGreaterThanOrEqual(CHART_REGION.x - 1e-6);
      expect(x).toBeLessThanOrEqual(CHART_REGION.x + CHART_REGION.w + 1e-6);
      expect(y).toBeGreaterThanOrEqual(CHART_REGION.y - 1e-6);
      expect(y).toBeLessThanOrEqual(CHART_REGION.y + CHART_REGION.h + 1e-6);
    }
    mesh.dispose();
  });

  test("the chart's metres are the parchment's: MAP_SHEET is what the quad measures and what chartPx scales by", () => {
    const q = chartSheet();
    expect(Math.hypot(q[1].x - q[0].x, q[1].z - q[0].z)).toBeCloseTo(MAP_SHEET.w, 6);
    expect(q[3].y - q[0].y).toBeCloseTo(MAP_SHEET.h, 6);
    const tr = chartPx(MAP_SHEET.w / 2, MAP_SHEET.h / 2), bl = chartPx(-MAP_SHEET.w / 2, -MAP_SHEET.h / 2);
    expect([tr.x, tr.y]).toEqual([CHART_REGION.x + CHART_REGION.w, CHART_REGION.y]);
    expect([bl.x, bl.y]).toEqual([CHART_REGION.x, CHART_REGION.y + CHART_REGION.h]);
  });

  test("the header band's height is the sheet's header, in the board's own px a metre", () => {
    const pxPerM = BOARD_REGION.w / (BOARD_SHEET.x1 - BOARD_SHEET.x0);
    expect(HEADER_PX).toBe(Math.round(BOARD_SHEET.header * pxPerM));
    expect(HEADER_PX).toBe(HEADER_BAND);
    const band = boardPage(null).sheets[0];
    expect([band.x, band.y, band.w, band.h]).toEqual([BOARD_REGION.x, BOARD_REGION.y, BOARD_REGION.w, HEADER_PX]);
  });
});

describe('the base words, one mesh', () => {
  test("one mesh of two quads on the board's sheet and the Chart House's parchment, mapping their regions", () => {
    const mesh = buildBaseWords();
    expect(mesh.name).toBe('baseWords');
    const pos = mesh.geometry.getAttribute('position'), uv = mesh.geometry.getAttribute('uv');
    expect(pos.count).toBe(8);
    const want = [...boardSheet(), ...chartSheet()];
    want.forEach((c, i) => {
      expect([pos.getX(i), pos.getY(i), pos.getZ(i)]).toEqual([expect.closeTo(c.x, 5), expect.closeTo(c.y, 5), expect.closeTo(c.z, 5)]);
    });
    const range = (from: number, axis: 'getX' | 'getY'): [number, number] => {
      const v = [0, 1, 2, 3].map((i) => uv[axis](from + i));
      return [Math.min(...v), Math.max(...v)];
    };
    const [b0, b1] = range(0, 'getX'), [bv0, bv1] = range(0, 'getY');
    expect([b0, b1]).toEqual([BOARD_REGION.x / DESIGN_W, (BOARD_REGION.x + BOARD_REGION.w) / DESIGN_W]);
    expect(bv0).toBeCloseTo(1 - BOARD_REGION.h / DESIGN_H, 6);
    expect(bv1).toBe(1);
    const [c0, c1] = range(4, 'getX'), [cv0, cv1] = range(4, 'getY');
    expect(c0).toBeCloseTo(CHART_REGION.x / DESIGN_W, 6);
    expect(c1).toBeCloseTo((CHART_REGION.x + CHART_REGION.w) / DESIGN_W, 6);
    expect(cv0).toBeCloseTo(1 - (CHART_REGION.y + CHART_REGION.h) / DESIGN_H, 6);
    expect(cv1).toBeCloseTo(1 - CHART_REGION.y / DESIGN_H, 6);
    // The bottom-left corner of each quad is the bottom-left of its region.
    expect([uv.getX(0), uv.getY(0)]).toEqual([0, expect.closeTo(1 - BOARD_REGION.h / DESIGN_H, 6)]);
    expect([uv.getX(4), uv.getY(4)]).toEqual([expect.closeTo(CHART_REGION.x / DESIGN_W, 6), expect.closeTo(1 - (CHART_REGION.y + CHART_REGION.h) / DESIGN_H, 6)]);
    // Each quad faces out of its own wall: the normals are the quads' own.
    const nor = mesh.geometry.getAttribute('normal');
    for (const [a, q] of [[0, boardSheet()], [4, chartSheet()]] as const) {
      const e1 = new THREE.Vector3(q[1].x - q[0].x, q[1].y - q[0].y, q[1].z - q[0].z), e2 = new THREE.Vector3(q[3].x - q[0].x, q[3].y - q[0].y, q[3].z - q[0].z);
      const n = e1.cross(e2).normalize();
      for (let i = 0; i < 4; i++) expect([nor.getX(a + i), nor.getY(a + i), nor.getZ(a + i)]).toEqual([expect.closeTo(n.x, 5), expect.closeTo(n.y, 5), expect.closeTo(n.z, 5)]);
    }
    expect(Array.from(mesh.geometry.index!.array)).toEqual([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    expect(mesh.geometry.boundingBox).not.toBeNull();
    mesh.dispose();
  });

  test('one draw, no shadow cast, a lit material left unpatched', () => {
    const mesh = buildBaseWords();
    expect(drawCost(mesh)).toMatchObject({ draws: 1, casting: 0 });
    expect(mesh.castShadow).toBe(false);
    expect(mesh.receiveShadow).toBe(true);
    const m = mesh.material as THREE.MeshStandardMaterial;
    expect(m).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(m.alphaTest).toBe(0.5);
    expect(m.onBeforeCompile).toBe(THREE.Material.prototype.onBeforeCompile);
    expect(m.map).toBe(mesh.painter.texture);
    expect(m.emissiveMap).toBe(m.map);
    expect(m.emissiveIntensity).toBeGreaterThan(0);
    mesh.dispose();
  });

  test("it paints the header and the chart from its build, and today's words when shown, once", () => {
    const mesh = buildBaseWords();
    expect(mesh.painter.painted).toContain('DUTIES');
    expect(mesh.painter.painted).toContain('THE CHART');
    mesh.show(dutyBoardWords(3, TODO_LINES[3], TEN));
    expect(mesh.painter.painted).toContain('Day 3.');
    const n = mesh.painter.paints;
    mesh.show(dutyBoardWords(3, TODO_LINES[3], TEN));
    expect(mesh.painter.paints).toBe(n);
    mesh.dispose();
  });

  test('Texture quality low paints at 512 x 256, high at 1024 x 512, and compiles nothing', () => {
    const mesh = buildBaseWords(), m = mesh.material as THREE.MeshStandardMaterial;
    mesh.show(dutyBoardWords(2, TODO_LINES[2], TEN));
    const first = mesh.painter.texture, version = m.version;
    let freed = 0;
    first.addEventListener('dispose', () => { freed++; });
    tell(mesh, LOW);
    expect(mesh.painter.size).toEqual({ w: 512, h: 256 });
    expect(m.map).toBe(mesh.painter.texture);
    expect(mesh.painter.texture).not.toBe(first);
    expect(m.emissiveMap).toBe(m.map);
    expect(freed).toBe(1);
    expect(m.version).toBe(version);
    expect(mesh.painter.painted).toContain('Day 2.');
    const low = mesh.painter.texture;
    tell(mesh, HIGH);
    expect(mesh.painter.size).toEqual({ w: 1024, h: 512 });
    expect(m.map).toBe(mesh.painter.texture);
    expect(mesh.painter.texture).not.toBe(low);
    expect(m.emissiveMap).toBe(m.map);
    expect(m.version).toBe(version);
    mesh.dispose();
  });
});
