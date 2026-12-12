import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { CELL_COUNT, N, cellCenter, cellIdx, edgeCells, toGrid, MID } from '../../src/core/grid';
import { MapMemory } from '../../src/core/mapMemory';
import { newRun } from '../../src/core/rules';
import { inSealed, placeSealed } from '../../src/core/sealed';
import { SECTORS, ringDist, sectorOfCell } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import { newPlayer } from '../../src/game/player';
import type { MapStage } from '../../src/people/runnerTypes';
import { PAPER_INKS } from '../../src/ui/glyphs';
import { lockedTabs, nextTab, type JournalTab } from '../../src/ui/journal';
import { ZONE_LABEL_RING, miniView, penRefusal, sketchMap, zoneLabelPoint, type SketchArgs, type SketchStyle } from '../../src/ui/mapSketch';
import { miniMapShown, miniMapTapOpens } from '../../src/ui/miniMap';
import { MAP_SPANS, PAD, clampView, viewCells, type MapView } from '../../src/ui/pen';

const STAGES: readonly MapStage[] = [0, 1, 2, 3];

/** How wide the stand-in context says a text is: LETTER px a letter. */
const LETTER = 5.5;

/** A 2D context that draws nothing and keeps the text it is asked to write, and where (`written`: each text's middle). */
function stubContext(size: number): { g: CanvasRenderingContext2D; texts: string[]; written: { text: string; x: number; y: number }[] } {
  const texts: string[] = [];
  const written: { text: string; x: number; y: number }[] = [];
  const target: Record<string | symbol, unknown> = {
    canvas: { width: size, height: size },
    fillText: (t: string, x: number, y: number) => {
      texts.push(t);
      written.push({ text: t, x, y });
    },
    measureText: (t: string) => ({ width: t.length * LETTER }),
  };
  const g = new Proxy(target, {
    get: (t, k) => (k in t ? t[k] : () => {}),
    set: (t, k, v) => {
      t[k] = v;
      return true;
    },
  });
  return { g: g as unknown as CanvasRenderingContext2D, texts, written };
}

/**
 * The sketch's args on a generated world with every cell seen at day 1 and the clock at day 10's morning, so most of
 * the maze is stale and every wall is drawn: the map's busiest case. The player stands in zone A, off the base.
 */
function busyArgs(): SketchArgs {
  const world = createWorld(1);
  const memory = new MapMemory(new Array<number>(CELL_COUNT).fill(0));
  return { world, memory, run: newRun(), player: newPlayer(cellIdx(MID, MID - 30)), stateIndex: (10 - 1) * 3 };
}

test("each zone's letter stands inside its own zone", () => {
  for (const s of SECTORS) {
    const p = zoneLabelPoint(s.id);
    const cell = cellIdx(Math.floor(p.x), Math.floor(p.y));
    expect(sectorOfCell(cell), `zone ${s.letter}`).toBe(s.id);
    expect(ringDist(cell), `zone ${s.letter}`).toBe(ZONE_LABEL_RING);
    // Clear of the sealed block, wherever a seed puts it.
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) expect(inSealed(placeSealed(seed), cell)).toBe(false);
  }
});

test("the mini map is centred on the player and spans MAP.mini.span cells, clamped at the grid's edge", () => {
  const span = CONFIG.MAP.mini.span;
  // In the open: centred on the player, to the fraction of a cell.
  const near = cellCenter(cellIdx(MID, MID - span));
  const at = { x: near.x + CONFIG.CELL * 0.3, z: near.z - CONFIG.CELL * 0.2 };
  expect(miniView(at.x, at.z)).toEqual({ cx: toGrid(at.x), cy: toGrid(at.z), span });
  // A narrower span is honoured.
  expect(miniView(at.x, at.z, span / 2).span).toBe(span / 2);
  // At the west edge and in the far south-east corner the window stops at the grid's edge.
  const west = cellCenter(cellIdx(0, MID));
  expect(miniView(west.x, west.z)).toEqual({ cx: span / 2, cy: toGrid(west.z), span });
  const corner = cellCenter(cellIdx(N - 1, N - 1));
  expect(miniView(corner.x, corner.z)).toEqual({ cx: N - span / 2, cy: N - span / 2, span });
  // Written into a kept view, so a tick makes none: the window clampView gives.
  const kept: MapView = { cx: 0, cy: 0, span: 0 };
  for (const p of [west, corner, at]) {
    expect(miniView(p.x, p.z, span, kept)).toBe(kept);
    expect(kept).toEqual(clampView({ cx: toGrid(p.x), cy: toGrid(p.z), span }));
  }
  // Every view keeps its cells on the grid.
  for (const p of [west, corner, at, cellCenter(cellIdx(0, 0))]) {
    const a = viewCells(miniView(p.x, p.z));
    expect(a.x0).toBeGreaterThanOrEqual(0);
    expect(a.y0).toBeGreaterThanOrEqual(0);
    expect(a.x1).toBeLessThanOrEqual(N - 1);
    expect(a.y1).toBeLessThanOrEqual(N - 1);
    expect(a.x1 - a.x0).toBeGreaterThanOrEqual(span);
  }
});

test('no map, no pen: penRefusal at stage 0 only', () => {
  expect(penRefusal(0)).toBe('You have no map yet.');
  for (const s of STAGES.slice(1)) expect(penRefusal(s)).toBeNull();
});

test('Q skips locked tabs, and a locked tab opens on Pages', () => {
  // Stage 0 locks the Map tab and the Schedule tab after it, and only those; from stage 1 nothing is locked.
  expect([...lockedTabs(0)]).toEqual(['map', 'schedule']);
  for (const s of STAGES.slice(1)) expect(lockedTabs(s).size).toBe(0);

  const none = lockedTabs(1);
  const ring: JournalTab[] = ['map'];
  for (let i = 0; i < 8; i++) ring.push(nextTab(ring[ring.length - 1], none));
  expect(ring).toEqual(['map', 'schedule', 'pages', 'code', 'people', 'missions', 'log', 'endings', 'map']);

  const locked = lockedTabs(0);
  expect(nextTab('endings', locked)).toBe('pages'); // Q wraps round past the Map and Schedule tabs
  expect(nextTab('pages', locked)).toBe('code');
  expect(nextTab('code', locked)).toBe('people');
  expect(nextTab('people', locked)).toBe('missions');
  // Opening on a locked tab turns on to the next tab that is not: Pages.
  expect(nextTab('map', locked)).toBe('pages');
  expect(nextTab('schedule', locked)).toBe('pages');
});

test('the mini map shows from stage 1 while the journal is shut', () => {
  expect(miniMapShown(0, false)).toBe(false);
  for (const s of STAGES.slice(1)) {
    expect(miniMapShown(s, false)).toBe(true);
    expect(miniMapShown(s, true)).toBe(false); // the journal's own map is open
  }
});

test('a tap on the mini map opens the journal only when the Journal button would', () => {
  const free = { controlsUp: true, pageOpen: false, exitPanelOpen: false, escaping: false, hidden: false };
  expect(miniMapTapOpens(free)).toBe(true);
  // A desktop, a talk, a menu or a turned phone: the touch controls are away.
  expect(miniMapTapOpens({ ...free, controlsUp: false })).toBe(false);
  // The exit door sinking: the run is ending, and the controls are still up.
  expect(miniMapTapOpens({ ...free, escaping: true })).toBe(false);
  // A page being read, or the exit panel.
  expect(miniMapTapOpens({ ...free, pageOpen: true })).toBe(false);
  expect(miniMapTapOpens({ ...free, exitPanelOpen: true })).toBe(false);
  // Hidden in the vines, the journal never opens.
  expect(miniMapTapOpens({ ...free, hidden: true })).toBe(false);
});

test('the mini map writes no labels; the journal writes the six zone letters, and "Sealed" from stage 3', () => {
  const a = busyArgs();
  const size = CONFIG.MAP.mini.size;
  const mini = stubContext(size);
  sketchMap(mini.g, a, miniView(a.player.x, a.player.z), { size, dpr: 1, mini: true, sealedShown: true });
  expect(mini.texts).toEqual([]);
  for (const sealedShown of [false, true]) {
    const journal = stubContext(600);
    sketchMap(journal.g, a, clampView({ cx: N / 2, cy: N / 2, span: N }), { size: 600, dpr: 1, mini: false, sealedShown });
    for (const s of SECTORS) expect(journal.texts).toContain(s.letter);
    expect(journal.texts.includes('Sealed')).toBe(sealedShown);
  }
});

test('a closed-journal mini map tick sketches its window in under 4 ms once warm (median of 20)', () => {
  const a = busyArgs();
  const span = CONFIG.MAP.mini.span;
  const { g } = stubContext(CONFIG.MAP.mini.size);
  const style: SketchStyle = { size: CONFIG.MAP.mini.size, dpr: 1, mini: true, sealedShown: false };
  const view: MapView = { cx: 0, cy: 0, span };
  const tick = (): void => {
    miniView(a.player.x, a.player.z, span, view);
    sketchMap(g, a, view, style);
  };
  tick(); // cold: the nights are planned and the stale masks built
  const area = viewCells(view);
  expect(area.x1 - area.x0 + 1).toBeLessThanOrEqual(span + 3); // the window and its ring: about 26 x 26 cells
  const times = Array.from({ length: 20 }, () => {
    const t0 = performance.now();
    tick();
    return performance.now() - t0;
  }).sort((x, y) => x - y);
  expect(times[10]).toBeLessThan(4);
});

/** A 2D context that draws nothing and counts the path segments it is asked to add (lineTo). */
function countingContext(size: number): { g: CanvasRenderingContext2D; lines: () => number } {
  let n = 0;
  const { g } = stubContext(size);
  (g as unknown as { lineTo: () => void }).lineTo = () => void n++;
  return { g, lines: () => n };
}

test('a sliding wall keeps its departing edge on both maps only when personally seen this wave', () => {
  const world = createWorld(1);
  const moving = world.shiftWalls.filter(({ id }) => world.states[0][id] !== world.states[1][id]);
  const oldEdges = moving.map(({ edges }) => edges[0]);
  // One clear sample, with no second wall sliding away from the same cell.
  const edge = oldEdges.find((e) => edgeCells(e).every((c) => oldEdges.every((other) => other === e || !edgeCells(other).includes(c))))!;
  const [a, b] = edgeCells(edge);
  const player = newPlayer(a);
  const view = miniView(player.x, player.z);
  const memory = new MapMemory(), own = new MapMemory();
  const run = newRun();
  memory.markSeen([a, b], 1); // the chart is current, but only a personal sighting can add the temporary line
  const sketch = (mini: boolean, t: number): number => {
    const ctx = countingContext(400);
    sketchMap(ctx.g, { world, memory, own, run, player, stateIndex: 1, tp: { day: 1, phase: 'night', t } }, view,
      { size: 400, dpr: 1, mini, sealedShown: false });
    return ctx.lines();
  };
  for (const mini of [true, false]) {
    const end = CONFIG.WAVE_TIMES[0] + CONFIG.SHIFT_DURATION;
    run.edits = undefined;
    own.markSeen([a, b], 0);
    const normal = sketch(mini, end);
    expect(sketch(mini, 0)).toBe(normal);
    own.markSeen([b], 1);
    expect(sketch(mini, 0)).toBe(normal + 1);
    own.markSeen([a], 1);
    const version = own.version;
    expect(sketch(mini, end - 0.01)).toBe(normal + 1);
    expect(sketch(mini, end)).toBe(normal);
    expect(own.version).toBe(version);
    run.edits = { open: [edge], closed: [], sides: [] };
    expect(sketch(mini, 0)).toBe(normal);
  }
});

test("the board's locks are drawn on the map: a bar across a passage locked now, a cross on one the coming night newly locks", () => {
  const a = busyArgs();
  const edge = a.world.passages[0].edge;
  const cells = edgeCells(edge);
  const x = cells[0] % N, y = Math.floor(cells[0] / N);
  const onIt = clampView({ cx: x + 0.5, cy: y + 0.5, span: MAP_SPANS[0] });
  // The far corner of the grid from the passage, where its cells are out of view.
  const far = clampView({ cx: x < N / 2 ? N : 0, cy: y < N / 2 ? N : 0, span: MAP_SPANS[0] });
  const inView = (v: MapView, c: number): boolean => {
    const r = viewCells(v);
    return c % N >= r.x0 && c % N <= r.x1 && Math.floor(c / N) >= r.y0 && Math.floor(c / N) <= r.y1;
  };
  expect(cells.map((c) => inView(onIt, c))).toEqual([true, true]);
  expect(cells.map((c) => inView(far, c))).toEqual([false, false]);
  const lines = (view: MapView, locks?: SketchArgs['locks'], mini = false): number => {
    const k = countingContext(600);
    sketchMap(k.g, { ...a, locks }, view, { size: 600, dpr: 1, mini, sealedShown: false });
    return k.lines();
  };
  for (const mini of [false, true]) {
    const bare = lines(onIt, undefined, mini);
    expect(lines(onIt, { now: [], coming: [] }, mini)).toBe(bare);
    expect(lines(onIt, { now: [edge], coming: [] }, mini)).toBe(bare + 1); // one stroke along the edge
    expect(lines(onIt, { now: [], coming: [edge] }, mini)).toBe(bare + 2); // two crossing strokes
    expect(lines(onIt, { now: [edge], coming: [edge] }, mini)).toBe(bare + 3); // both marks given: both drawn
    // Out of view, nothing is drawn for it.
    expect(lines(far, { now: [edge], coming: [edge] }, mini)).toBe(lines(far, undefined, mini));
  }
});

/** The world metres of cell `c`'s centre. */
const cellCenterX = (edge: number): number => cellCenter(edgeCells(edge)[0]).x;
const cellCenterZ = (edge: number): number => cellCenter(edgeCells(edge)[0]).z;

/** A 2D context that draws nothing and records the text written and the 7 px squares filled in the vault red. */
function vaultContext(size: number): { g: CanvasRenderingContext2D; texts: string[]; squares: () => number } {
  const { g, texts } = stubContext(size);
  const ctx = g as unknown as { fillStyle: string; fillRect: (x: number, y: number, w: number, h: number) => void };
  let n = 0;
  ctx.fillRect = (_x, _y, w, h) => {
    if (w === 7 && h === 7 && ctx.fillStyle.startsWith('#a3')) n++;
  };
  return { g, texts, squares: () => n };
}

test("a vault is marked from the player's own sight, never from the runners' chart (C3)", () => {
  const a = busyArgs(); // every cell charted
  const door = a.world.vaults[0].door;
  const unseen = (): MapMemory => new MapMemory(new Array<number>(CELL_COUNT).fill(-1));
  const whole = clampView({ cx: N / 2, cy: N / 2, span: N });
  const draw = (args: SketchArgs, mini: boolean): ReturnType<typeof vaultContext> => {
    const v = vaultContext(600);
    sketchMap(v.g, args, mini ? miniView(cellCenterX(door), cellCenterZ(door)) : whole, { size: 600, dpr: 1, mini, sealedShown: false });
    return v;
  };
  // The chart has seen everything and the player nothing: no vault, in the journal or the mini map.
  const charted = draw({ ...a, own: unseen() }, false);
  expect(charted.texts).not.toContain('vault');
  expect(charted.squares()).toBe(0);
  expect(draw({ ...a, own: unseen() }, true).squares()).toBe(0);
  // The player has seen a cell of a door: that vault is marked, with its name on the journal and the square alone on the mini map.
  const own = unseen();
  own.seen[edgeCells(door)[0]] = 0;
  const seen = draw({ ...a, own }, false);
  expect(seen.texts.filter((t) => t === 'vault')).toHaveLength(1);
  expect(seen.squares()).toBe(1);
  const mini = draw({ ...a, own }, true);
  expect(mini.texts).toEqual([]);
  expect(mini.squares()).toBe(1);
  // With no own memory given, the memory stands for it, as before.
  expect(draw(a, false).squares()).toBe(a.world.vaults.length);
});

test("the canvas inks are look A's paper tokens: --c-ink, --c-pencil and --c-pen", () => {
  const tokens = readFileSync(new URL('../../src/ui/styles/tokens.css', import.meta.url), 'utf8');
  const token = (name: string): string | undefined => tokens.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))?.[1];
  expect(PAPER_INKS).toEqual({ ink: token('c-ink'), pencil: token('c-pencil'), pen: token('c-pen') });
  // Today's colours, kept.
  expect(PAPER_INKS).toEqual({ ink: '#2a1d12', pencil: '#a33a2c', pen: '#2a4d9c' });
});

test("BS-13: a mark's name by the window's edge is written whole inside the map, moved no further than it takes", () => {
  const a = busyArgs(); // every cell seen: every landmark, vault and the way out are marked
  const size = 600, lo = PAD, hi = size - PAD;
  const names = new Set([...a.world.landmarks.map((l) => l.name), 'vault', 'way out']);
  /** Every mark's label as the sketch writes it at `view`, and whether it stands whole inside the window. */
  const labels = (view: MapView) => {
    const c = stubContext(size);
    sketchMap(c.g, a, view, { size, dpr: 1, mini: false, sealedShown: false });
    return c.written.filter((w) => names.has(w.text)).map((w) => {
      const half = (w.text.length * LETTER) / 2;
      return { ...w, whole: w.x - half >= lo && w.x + half <= hi && w.y - 5.5 >= lo && w.y + 5.5 <= hi };
    });
  };
  // The whole grid, as the journal opens zoomed out: the outer ring's marks stand at the window's very edge (the way
  // out is on the boundary wall, and a landmark may be a cell or two from it).
  const whole = labels(clampView({ cx: N / 2, cy: N / 2, span: N }));
  expect(whole.length).toBe(a.world.landmarks.length + a.world.vaults.length + 1);
  expect(whole.filter((l) => !l.whole).map((l) => l.text)).toEqual([]);
  // Zoomed in, each landmark in turn put by each edge of the window, half a cell inside it: its name is still whole,
  // and on the same side of its mark unless that would cross the top or the bottom.
  const span = MAP_SPANS[0], cell = (size - 2 * PAD) / span;
  let moved = 0;
  for (const { cell: at, name } of a.world.landmarks) {
    const col = at % N, row = Math.floor(at / N);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const view = { cx: col + 0.5 - dx * (span / 2 - 0.5), cy: row + 0.5 - dy * (span / 2 - 0.5), span };
      if (clampView(view).cx !== view.cx || clampView(view).cy !== view.cy) continue; // the grid ends before the mark reaches that edge
      const x = size / 2 + (col + 0.5 - view.cx) * cell, y = size / 2 + (row + 0.5 - view.cy) * cell;
      // A name may be given to more than one landmark: this one's label is the nearest to its mark.
      const l = labels(view).filter((w) => w.text === name).sort((p, q) => Math.hypot(p.x - x, p.y - y) - Math.hypot(q.x - x, q.y - y))[0];
      expect(l.whole, `${name} ${dx},${dy}: ${l.x},${l.y}`).toBe(true);
      if (dx !== 0) {
        expect(l.x).not.toBe(x); // it would have been cut
        expect(Math.abs(l.x - x)).toBeLessThanOrEqual((name.length * LETTER) / 2 + 4); // and is moved no further than to clear the edge
        moved++;
      } else expect(l.x).toBeCloseTo(x, 6);
      expect(l.y < y).toBe(dy === 1); // under its mark, but over it at the window's foot
    }
  }
  expect(moved).toBeGreaterThan(a.world.landmarks.length); // the test has teeth: most landmarks reach both sides
  // A mark half out of the window (its middle 2 px past the edge, its ring still showing) keeps its name whole too;
  // one wholly out (8 px past) keeps its name where it was, cut with it by the window's clip.
  for (const { cell: at, name } of a.world.landmarks) {
    const col = at % N, row = Math.floor(at / N);
    for (const [past, kept] of [[2, true], [8, false]] as const) {
      const view = { cx: col + 0.5 - (span / 2 + past / cell), cy: row + 0.5, span };
      if (clampView(view).cx !== view.cx || clampView(view).cy !== view.cy) continue;
      const x = size / 2 + (col + 0.5 - view.cx) * cell, y = size / 2 + (row + 0.5 - view.cy) * cell;
      expect(x).toBeCloseTo(hi + past, 6);
      const l = labels(view).filter((w) => w.text === name).sort((p, q) => Math.hypot(p.x - x, p.y - y) - Math.hypot(q.x - x, q.y - y))[0];
      expect([l.whole, Math.abs(l.x - x) < 1e-6], `${name} ${past}`).toEqual([kept, !kept]);
    }
  }
  // In the open nothing moves: the name stands centred under its mark, as before.
  const mark = a.world.landmarks[0], col = mark.cell % N, row = Math.floor(mark.cell / N);
  const mid = clampView({ cx: col + 0.5, cy: row + 0.5, span });
  if (mid.cx === col + 0.5 && mid.cy === row + 0.5) {
    expect(labels(mid)).toContainEqual({ text: mark.name, x: size / 2, y: size / 2 + Math.max(12, cell * 0.8), whole: true });
  }
});

