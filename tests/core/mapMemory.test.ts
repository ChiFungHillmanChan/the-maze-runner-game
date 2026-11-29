import { expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { CELL_COUNT, EDGE_COUNT, MID, N, cellIdx, cellXY, edgeBetween, edgeCells, neighbor } from '../../src/core/grid';
import { buildLayout, planThrough, type Layout } from '../../src/core/layout';
import { MapMemory, viewRange, visibleCells } from '../../src/core/mapMemory';
import { chartedMemory } from '../../src/core/chartMemory';
import { SECTORS, sectorOfCell } from '../../src/core/sectors';
import { lockChanges, locksOfNight } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';

/** The run's own walls (RunState) with the core door never opened. */
const SHUT = { coreDoorOpen: false };

const W = createWorld(7);
planThrough(W, 7); // a week of waves for the tests that look for one
const ALL = [...Array(CELL_COUNT).keys()];
const N_LAST = N - 1;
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

const WAVES = CONFIG.WAVE_TIMES.length;
const SIDES = ['N', 'E', 'S', 'W'] as const;
/** The state index of night n's wave 1, when its locks rise. */
const waveOne = (n: number): number => (n - 1) * WAVES + 1;
/** Every lock of nights 1..6 of a few worlds: its world, night, edge and which of the night's changes it is. */
const LOCKED = [1, 2, 3].map(buildLayout).flatMap((L) => {
  planThrough(L, 6);
  return [1, 2, 3, 4, 5, 6].flatMap((night) => {
    const tonight = locksOfNight(L, night), before = locksOfNight(L, night - 1);
    return tonight.map((edge) => ({ L, night, edge, rises: !before.includes(edge) }))
      .concat(before.filter((e) => !tonight.includes(e)).map((edge) => ({ L, night, edge, rises: false })));
  });
});
/** Whether wave k leaves the cell alone but for a lock: no moving zone and no changed shift wall touches it. */
const quietAt = (L: Layout, k: number, c: number): boolean =>
  !L.shiftedSectors[k].includes(sectorOfCell(c)) && !touchedAt(L, k).has(c);

test('a lock seen in force is a wall on the map; seen before it rose, it is not', () => {
  const rising = LOCKED.filter((l) => l.rises);
  expect(rising.length).toBeGreaterThan(0);
  for (const { L, night, edge } of rising.slice(0, 20)) {
    const [a, b] = edgeCells(edge);
    const side = SIDES.find((d) => neighbor(a, d) === b)!;
    const walls = (k: number): boolean => {
      const m = new MapMemory();
      m.markSeen([a], k);
      return m.wallsAsSeen(L, a, SHUT)[side];
    };
    expect(walls(waveOne(night) - 1)).toBe(false); // the day before, the passage stood open
    expect(walls(waveOne(night))).toBe(true); // wave 1 raised the lock
    expect(walls(night * WAVES)).toBe(true); // it holds through the night and the day after
    // As the drawn map has it, from either side
    const m = new MapMemory();
    m.markSeen([b], waveOne(night));
    expect(m.knownWalls(L, waveOne(night), SHUT).some((w) => w.cell === b && neighbor(b, w.side) === a)).toBe(true);
  }
});

test('the cells beside a lock read stale after the nightfall it rises or sinks at', () => {
  let rose = 0, sank = 0;
  for (const { L, night, edge, rises } of LOCKED) {
    const k = waveOne(night);
    const cells = edgeCells(edge);
    if (!cells.every((c) => quietAt(L, k, c))) continue; // only the lock can make these stale
    const sinks = !rises && !locksOfNight(L, night).includes(edge);
    for (const c of cells) {
      const m = new MapMemory();
      m.markSeen([c], k - 1);
      expect(m.isStale(L, c, k - 1)).toBe(false);
      expect(m.isStale(L, c, k)).toBe(true);
      m.markSeen([c], k);
      expect(m.isStale(L, c, k)).toBe(false);
    }
    if (rises) rose++; else if (sinks) sank++;
  }
  expect(rose).toBeGreaterThan(0);
  expect(sank).toBeGreaterThan(0);

  // A lock that stays up from one night to the next changes nothing at its nightfall.
  let held = 0;
  for (let seed = 1; seed <= 5; seed++) {
    const L = buildLayout(seed);
    planThrough(L, 24);
    for (let night = 2; night <= 24; night++) {
      for (const edge of lockChanges(L, night).held) {
        const cells = edgeCells(edge);
        if (!cells.every((c) => quietAt(L, waveOne(night), c))) continue;
        const m = new MapMemory();
        m.markSeen(cells, waveOne(night) - 1);
        expect(cells.some((c) => m.isStale(L, c, waveOne(night)))).toBe(false);
        held++;
      }
    }
  }
  expect(held).toBeGreaterThan(0);
}, 15_000);

test('knownWalls returns its cached list while nothing changed, and a fresh one after markSeen changes a cell; a markSeen that changes nothing keeps the version', () => {
  const m = new MapMemory();
  m.markSeen([cellIdx(0, 0), at(3, 3)], 0);
  const first = m.knownWalls(W, 0, SHUT);
  expect(m.knownWalls(W, 0, SHUT)).toBe(first);

  const v = m.version;
  m.markSeen([cellIdx(0, 0)], 0); // already seen at 0: no change
  expect(m.version).toBe(v);
  expect(m.knownWalls(W, 0, SHUT)).toBe(first);

  m.markSeen([cellIdx(0, 0)], 3);
  expect(m.version).toBe(v + 1);
  const second = m.knownWalls(W, 3, SHUT);
  expect(second).not.toBe(first);
  expect(m.knownWalls(W, 0, SHUT)).not.toBe(second); // another index is another answer

  // Another core door is answered apart.
  const open = m.knownWalls(W, 3, { coreDoorOpen: true });
  expect(open).not.toBe(second);
  expect(m.knownWalls(W, 3, { coreDoorOpen: true })).toBe(open);
});

test('knownWalls keeps two answers, so the whole map and an area of it do not evict each other', () => {
  const m = new MapMemory();
  m.markSeen(ALL, 0);
  const area = { x0: MID - 4, y0: MID - 4, x1: MID + 4, y1: MID + 4 };
  const whole = m.knownWalls(W, 0, SHUT);
  const part = m.knownWalls(W, 0, SHUT, area);
  expect(part).not.toBe(whole);
  expect(m.knownWalls(W, 0, SHUT)).toBe(whole);
  expect(m.knownWalls(W, 0, SHUT, { ...area })).toBe(part); // an equal area, not the same object
  expect(m.knownWalls(W, 0, SHUT, { ...area, x1: area.x1 + 1 })).not.toBe(part);
  expect(m.knownWalls(W, 0, SHUT)).not.toBe(whole); // a third answer pushed the oldest out
});

test('two memories at the same version never share a cached list', () => {
  const a = new MapMemory(), b = new MapMemory();
  a.markSeen([cellIdx(0, 0)], 0);
  b.markSeen([cellIdx(N_LAST, N_LAST)], 0);
  expect(a.version).toBe(b.version);
  expect(a.knownWalls(W, 0, SHUT)).not.toEqual(b.knownWalls(W, 0, SHUT));
  expect(b.knownWalls(W, 0, SHUT).every((w) => w.cell === cellIdx(N_LAST, N_LAST))).toBe(true);
});

test('knownWalls works the same from a memory that answered other areas before: its scratch is put back', () => {
  const seed = (m: MapMemory) => {
    m.markSeen(ALL.filter((c) => c % 3 !== 0), 0);
    m.markSeen(ALL.filter((c) => c % 3 === 0), 4);
  };
  const used = new MapMemory(), fresh = new MapMemory();
  seed(used); seed(fresh);
  const areas = [
    { x0: MID - 4, y0: MID - 4, x1: MID + 4, y1: MID + 4 },
    { x0: 0, y0: 0, x1: 5, y1: 5 },
    { x0: N - 6, y0: N - 6, x1: N - 1, y1: N - 1 },
  ];
  for (const area of areas) used.knownWalls(W, 4, SHUT, area);
  expect(used.knownWalls(W, 4, SHUT)).toEqual(fresh.knownWalls(W, 4, SHUT));
  for (const area of areas) expect(used.knownWalls(W, 6, SHUT, area)).toEqual(fresh.knownWalls(W, 6, SHUT, area));
});

test('knownWalls works the same from a memory whose cells went from seen back to unseen: its scratch is put back', () => {
  // markSeen never turns a seen cell back to unseen; chartedMemory refilling `into` from another own memory does.
  const none = SECTORS.map(() => -1);
  const wide = new MapMemory(), narrow = new MapMemory();
  wide.markSeen(ALL, 0);
  narrow.markSeen(ALL.filter((c) => c % 3 === 0), 0);
  const used = chartedMemory(W, wide, none);
  const whole = used.knownWalls(W, 0, SHUT);
  chartedMemory(W, narrow, none, used); // the cells off the third go back to -1
  const fresh = chartedMemory(W, narrow, none);
  expect(used.seen).toEqual(fresh.seen);
  expect(whole.length).toBeGreaterThan(fresh.knownWalls(W, 0, SHUT).length); // the refill changed what the map shows
  expect(used.knownWalls(W, 0, SHUT)).toEqual(fresh.knownWalls(W, 0, SHUT));
  const area = { x0: MID - 4, y0: MID - 4, x1: MID + 4, y1: MID + 4 };
  expect(used.knownWalls(W, 0, SHUT, area)).toEqual(fresh.knownWalls(W, 0, SHUT, area));
});

test('knownWalls never spreads the whole of `seen` into a call', () => {
  const m = new MapMemory();
  m.markSeen(ALL, 0);
  const max = vi.spyOn(Math, 'max');
  m.knownWalls(W, 0, SHUT, { x0: MID, y0: MID, x1: MID + 3, y1: MID + 3 });
  expect(max.mock.calls.every((args) => args.length < 100)).toBe(true);
  max.mockRestore();
});
