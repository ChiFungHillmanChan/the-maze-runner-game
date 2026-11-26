import { expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { CELL_COUNT, EDGE_COUNT, MID, cellIdx, cellXY, edgeBetween, edgeCells, neighbor } from '../../src/core/grid';
import { planThrough, type Layout } from '../../src/core/layout';
import { MapMemory, viewRange, visibleCells } from '../../src/core/mapMemory';
import { sectorOfCell } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';

/** The run's own walls (RunState) with the core door never opened. */
const SHUT = { coreDoorOpen: false };

const W = createWorld(7);
planThrough(W, 7); // a week of waves for the tests that look for one
const ALL = [...Array(CELL_COUNT).keys()];
/** A cell `dx` east and `dy` south of the grid's middle cell, whose centre is the origin. */
const at = (dx: number, dy: number) => cellIdx(MID + dx, MID + dy);

/** Cells of both edges of every shift wall whose state changed at wave k (ruling R5's "touched" cells). */
function touchedAt(L: Layout, k: number): Set<number> {
  const out = new Set<number>();
  for (const sw of L.shiftWalls) {
    if (L.states[k][sw.id] !== L.states[k - 1][sw.id]) for (const e of sw.edges) for (const c of edgeCells(e)) out.add(c);
  }
  return out;
}

test('visibleCells respects walls and range', () => {
  const w = new Uint8Array(EDGE_COUNT); w[edgeBetween(at(0, 0), at(1, 0))] = 1;
  const v = visibleCells(w, 0, 0, 9); expect(v).toContain(at(0, -2)); expect(v).not.toContain(at(1, 0)); expect(v).not.toContain(at(0, -3));
});

test('visibleCells measures from the viewer, not from the centre of their cell', () => {
  const v = visibleCells(new Uint8Array(EDGE_COUNT), 1.9, 0, 3);
  expect(v).toContain(at(1, 0)); expect(v).not.toContain(at(-1, 0));
});

test('stale after own sector shifts, fresh after re-seen', () => {
  const m = new MapMemory();
  const k = W.shiftedSectors.findIndex(s => s.length > 0); const s = W.shiftedSectors[k][0];
  const cell = ALL.find(c => sectorOfCell(c) === s)!;
  // Ruling R5: `other` must also be untouched by a changed wall straddling into its sector.
  const touched = new Set(Array.from({ length: k }, (_, i) => [...touchedAt(W, i + 1)]).flat());
  const other = ALL.find(c => sectorOfCell(c) >= 0 && !W.shiftedSectors.slice(1, k + 1).flat().includes(sectorOfCell(c)) && !touched.has(c))!;
  expect(other).toBeDefined();
  m.markSeen([cell, other], 0);
  expect(m.isStale(W, cell, k)).toBe(true); expect(m.isStale(W, other, k)).toBe(false);
  m.markSeen([cell], k); expect(m.isStale(W, cell, k)).toBe(false);
  expect(new MapMemory(m.toJSON()).seen).toEqual(m.seen);
});

test('only waves after the sighting count, and a never-seen cell is not stale', () => {
  const k = W.shiftedSectors.findIndex(s => s.length > 0); const s = W.shiftedSectors[k][0];
  const cell = ALL.find(c => sectorOfCell(c) === s)!;
  const m = new MapMemory();
  expect(m.isStale(W, cell, k)).toBe(false);
  m.markSeen([cell], k - 1);
  expect(m.isStale(W, cell, k - 1)).toBe(false);
  expect(m.isStale(W, cell, k)).toBe(true);
});

test('R5: a changed wall straddling a sector boundary makes the cells it touches stale', () => {
  // A cell outside every sector shifted at wave k, touched by a wall that changed at k. Seed 7 has one.
  let hit: { k: number; c: number } | undefined;
  for (let k = 1; k < W.states.length && !hit; k++) {
    const c = [...touchedAt(W, k)].find(c => !W.shiftedSectors[k].includes(sectorOfCell(c)));
    if (c !== undefined) hit = { k, c };
  }
  expect(hit).toBeDefined();
  const { k, c } = hit!;
  const m = new MapMemory();
  m.markSeen([c], k - 1);
  expect(m.isStale(W, c, k)).toBe(true);
  m.markSeen([c], k);
  expect(m.isStale(W, c, k)).toBe(false);
});

test('wallsAsSeen shows the walls as they stood when the cell was last seen', () => {
  const k = W.shiftedSectors.findIndex(s => s.length > 0);
  const sw = W.shiftWalls.find(w => W.states[k][w.id] !== W.states[k - 1][w.id])!;
  const [a, b] = edgeCells(sw.edges[0]);
  const side = (['N', 'E', 'S', 'W'] as const).find(d => neighbor(a, d) === b)!;
  const m = new MapMemory();
  m.markSeen([a], k - 1);
  expect(m.wallsAsSeen(W, a, SHUT)[side]).toBe(W.states[k - 1][sw.id] === 0);
  m.markSeen([a], k);
  expect(m.wallsAsSeen(W, a, SHUT)[side]).toBe(W.states[k][sw.id] === 0);
});

test('knownWalls never comes from an unseen cell, takes a shared wall from the fresher side, and keeps the boundary', () => {
  const m = new MapMemory();
  expect(m.knownWalls(W, 0, SHUT)).toEqual([]);
  const corner = cellIdx(0, 0);
  m.markSeen([corner], 0);
  const walls = m.knownWalls(W, 0, SHUT);
  expect(walls.every(w => w.cell === corner)).toBe(true);
  expect(walls.map(w => w.side)).toEqual(expect.arrayContaining(['N', 'W']));

  // A stale cell next to a fresh one: their shared wall is drawn once, fresh.
  const k = W.shiftedSectors.findIndex(s => s.length > 0);
  const sw = W.shiftWalls.find(w => W.states[k][w.id] !== W.states[k - 1][w.id])!;
  const [a, b] = edgeCells(sw.edges[W.states[k][sw.id]]);
  const fresh = new MapMemory();
  fresh.markSeen([a], 0);
  fresh.markSeen([b], k);
  const shared = fresh.knownWalls(W, k, SHUT).filter(w => (w.cell === a && neighbor(a, w.side) === b) || (w.cell === b && neighbor(b, w.side) === a));
  expect(shared).toEqual([{ cell: b, side: (['N', 'E', 'S', 'W'] as const).find(d => neighbor(b, d) === a), stale: false }]);
  expect(fresh.isStale(W, a, k)).toBe(true);
  expect(fresh.knownWalls(W, k, SHUT).filter(w => w.cell === a).every(w => w.stale)).toBe(true);
});

test('a saved map survives a round trip; bad saved entries read as never seen', () => {
  const saved = Array(CELL_COUNT).fill(-1);
  saved[3] = 4; saved[4] = Number.NaN; saved[5] = -2; saved[6] = 2.5; saved[7] = 999; // 999: night 333, still valid
  const m = new MapMemory(saved);
  expect([m.seen[3], m.seen[4], m.seen[5], m.seen[6], m.seen[7]]).toEqual([4, -1, -1, -1, 999]);
  expect(new MapMemory(m.toJSON()).toJSON()).toEqual(m.toJSON());
  expect(new MapMemory([1, 2, 3]).seen.every(v => v === -1)).toBe(true);
});

test('viewRange: far by day, short in the dark unless the lantern is lit', () => {
  expect(viewRange('day', false)).toBe(20); expect(viewRange('dawn', false)).toBe(20);
  expect(viewRange('dusk', false)).toBe(6); expect(viewRange('night', false)).toBe(6);
  expect(viewRange('night', true)).toBe(CONFIG.LANTERN_RANGE); expect(viewRange('dusk', true)).toBe(15);
});

test('a cell seen at state 90 (night 30) is kept and judged against later waves', () => {
  const w = createWorld(7);
  const saved = new Array(CELL_COUNT).fill(-1); saved[100] = 90;
  const m = new MapMemory(saved);
  expect(m.seen[100]).toBe(90);
  expect(() => m.isStale(w, 100, 96)).not.toThrow();
  expect(() => m.knownWalls(w, 96, SHUT)).not.toThrow();
});

test('on a late night (night 8 on) a wave that shifts a sector the player saw makes its cells stale', () => {
  const w = createWorld(7);
  const first = 7 * CONFIG.WAVE_TIMES.length + 1; // the first state of night 8
  const m = new MapMemory();
  m.markSeen([0], 0);
  m.isStale(w, 0, first + 8); // grows the plan through the nights this test looks at
  const k = Array.from({ length: 9 }, (_, i) => first + i).find(i => w.shiftedSectors[i].length > 0);
  expect(k).toBeDefined(); // a late wave does shift something
  expect(k).toBeGreaterThan(7 * CONFIG.WAVE_TIMES.length);
  const cell = ALL.find(c => sectorOfCell(c) === w.shiftedSectors[k!][0])!;
  m.markSeen([cell], k! - 1);
  expect(m.isStale(w, cell, k! - 1)).toBe(false);
  expect(m.isStale(w, cell, k!)).toBe(true);
  expect(m.knownWalls(w, k!, SHUT).filter(x => x.cell === cell).every(x => x.stale)).toBe(true);
  m.markSeen([cell], k!);
  expect(m.isStale(w, cell, k!)).toBe(false);
});

test('the map draws the core door shut until the run opens it, then open; vault doors stay shut and gates open', () => {
  const door = W.base.sealed.door;
  const vault = W.vaults[0].door;
  const gate = W.base.gateEdges.N;
  const m = new MapMemory();
  m.markSeen([door, vault, gate].flatMap((e) => edgeCells(e)), 0);
  /** Whether the map draws a wall on edge e, with the run's core door open or not. */
  const drawn = (e: number, coreDoorOpen: boolean): boolean => {
    const [a, b] = edgeCells(e);
    return m.knownWalls(W, 0, { coreDoorOpen }).some((w) => (w.cell === a && neighbor(a, w.side) === b) || (w.cell === b && neighbor(b, w.side) === a));
  };
  expect(drawn(door, false)).toBe(true);
  expect(drawn(door, true)).toBe(false);
  expect(drawn(door, false)).toBe(true); // each answer is cached apart: the open walls never leak into the shut ones
  for (const open of [false, true]) {
    expect(drawn(vault, open)).toBe(true);
    expect(drawn(gate, open)).toBe(false);
  }
  const [a, b] = edgeCells(door);
  const side = (['N', 'E', 'S', 'W'] as const).find((d) => neighbor(a, d) === b)!;
  expect(m.wallsAsSeen(W, a, { coreDoorOpen: true })[side]).toBe(false);
  expect(m.wallsAsSeen(W, a, SHUT)[side]).toBe(true);
});

test('knownWalls for an area of cells gives just the walls of those cells that the whole map would draw', () => {
  const m = new MapMemory();
  const k = W.shiftedSectors.findIndex(s => s.length > 0);
  // Every cell seen, at mixed times, so ranks and staleness differ across the area's edge.
  m.markSeen(ALL.filter(c => c % 3 !== 0), 0);
  m.markSeen(ALL.filter(c => c % 3 === 0), k);
  // East of the Yard, which has no walls of its own.
  const area = { x0: CONFIG.YARD_MAX + 3, y0: MID - 4, x1: CONFIG.YARD_MAX + 24, y1: MID + 7 };
  const within = (c: number) => {
    const [x, y] = cellXY(c);
    return x >= area.x0 && x <= area.x1 && y >= area.y0 && y <= area.y1;
  };
  const part = m.knownWalls(W, k, SHUT, area);
  expect(part.length).toBeGreaterThan(0);
  expect(part).toEqual(m.knownWalls(W, k, SHUT).filter(w => within(w.cell)));
});

test('M2: the stale masks look each cell\'s zone up, never working it out again per cell per wave', () => {
  const w = createWorld(11);
  planThrough(w, 20);
  const m = new MapMemory();
  const cell = cellIdx(MID - 30, MID - 30);
  m.markSeen([cell], 0);
  const atan2 = vi.spyOn(Math, 'atan2');
  m.isStale(w, cell, 20 * CONFIG.WAVE_TIMES.length); // builds the masks of every wave up to night 20's dawn
  expect(atan2).not.toHaveBeenCalled();
  atan2.mockRestore();
});
