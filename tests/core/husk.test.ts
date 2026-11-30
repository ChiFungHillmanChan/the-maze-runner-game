import { expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import {
  DIRS, EDGE_COUNT, MID, N, SIDE_UNIT, anchorOf, canPass, cellCenter, cellIdx, cellXY, edgeBetween, edgeCells, edgeOfSide, worldToCell,
  type Walls,
} from '../../src/core/grid';
import {
  canSee, isActive, isActiveNear, lureHusk, newHusk, offLimits, repelHusk, shutGates, stepHusk,
  wakeHusk, type Husk, type HuskEnv, type PlayerView,
} from '../../src/core/husk';
import { segmentClear } from '../../src/core/los';
import { bfsDistances } from '../../src/core/pathfind';
import { generateBaseMaze } from '../../src/core/mazeGen';
import type { HideSpot } from '../../src/core/placements';
import { rngFor } from '../../src/core/rng';
import { inSealed, placeSealed } from '../../src/core/sealed';
import { isYard } from '../../src/core/sectors';

// The real bfsDistances, watched: a flee must pick its goal once, not on every step.
vi.mock('../../src/core/pathfind', async (original) => {
  const m = await original<typeof import('../../src/core/pathfind')>();
  return { ...m, bfsDistances: vi.fn(m.bfsDistances) };
});

const open = new Uint8Array(EDGE_COUNT);
const env = (spots: HideSpot[] = []) => ({ walls: open, hideSpots: spots, rng: rngFor(1, 'h') });
const pv = (o: Partial<PlayerView>): PlayerView => ({ x: 0, z: 0, hiddenIn: -1, lanternOn: false, noisy: false, justHid: false, crouched: false, ...o });
/** The cell `dx` east and `dy` south of the grid's middle cell, whose centre is the world origin. */
const at = (dx: number, dy: number) => cellIdx(MID + dx, MID + dy);
/** A maze cell `k` cells diagonally out from the Yard's north-west corner. */
const mazeCell = (k: number) => cellIdx(CONFIG.YARD_MIN - k, CONFIG.YARD_MIN - k);
/** Cells from `c` to the nearest outer edge of the grid: 0 on a boundary cell. */
const toEdge = (c: number) => { const [x, y] = cellXY(c); return Math.min(x, y, N - 1 - x, N - 1 - y); };

test('sight ranges', () => {
  const h = newHusk(0, at(0, 0)); h.heading = 0; // facing north (-z)
  expect(canSee(h, pv({ z: -25, lanternOn: true }), open)).toBe(true);
  expect(canSee(h, pv({ z: -25 }), open)).toBe(false);
  expect(canSee(h, pv({ z: -6 }), open)).toBe(true);
  expect(canSee(h, pv({ z: 6 }), open)).toBe(false);
  expect(canSee(h, pv({ z: 2 }), open)).toBe(true);
  expect(canSee(h, pv({ z: -6, hiddenIn: 3 }), open)).toBe(false);
});
test('a crouched player is sensed only within 1.2 m behind a Husk', () => {
  expect([CONFIG.HUSK.proximity, CONFIG.CROUCH.huskProximity]).toEqual([2.5, 1.2]);
  const h = newHusk(0, at(0, 0)); h.heading = 0; // facing north (-z): +z is behind it
  expect(canSee(h, pv({ z: 2 }), open)).toBe(true);
  expect(canSee(h, pv({ z: 2, crouched: true }), open)).toBe(false);
  expect(canSee(h, pv({ z: 1 }), open)).toBe(true);
  expect(canSee(h, pv({ z: 1, crouched: true }), open)).toBe(true);
  // In front, in sight range, crouching hides nothing.
  expect(canSee(h, pv({ z: -6, crouched: true }), open)).toBe(true);
});
test('patrol → chase → caught', () => {
  const h = newHusk(0, at(0, 0)); h.heading = 0; const p = pv({ z: -6 });
  stepHusk(h, p, env(), 0.1); expect(h.mode).toBe('chase');
  let out = 'none'; for (let i = 0; i < 40 && out === 'none'; i++) out = stepHusk(h, p, env(), 0.1);
  expect(out).toBe('caught');
});
test('hiding while seen → flush → stunned 1 s → chase', () => {
  const spot: HideSpot = { id: 0, cell: at(0, -2), side: 'W' }; const h = newHusk(0, at(0, 0)); h.heading = 0;
  stepHusk(h, pv({ z: -7 }), env([spot]), 0.1); expect(h.mode).toBe('chase');
  stepHusk(h, pv({ z: -7, hiddenIn: 0, justHid: true }), env([spot]), 0.1); expect(h.mode).toBe('flush');
  let out = 'none'; for (let i = 0; i < 80 && out === 'none'; i++) out = stepHusk(h, pv({ z: -7, hiddenIn: 0 }), env([spot]), 0.1);
  expect(out).toBe('flush'); expect(h.mode).toBe('stunned');
  for (let i = 0; i < 11; i++) stepHusk(h, pv({ z: -8 }), env([spot]), 0.1); expect(h.mode).toBe('chase');
});
/** A husk sniffing hide spot 0 from its anchor, with the whole sniff still to go. */
const sniffing = (spot: HideSpot) => {
  const a = anchorOf(spot.cell, spot.side), h = newHusk(0, spot.cell);
  Object.assign(h, { mode: 'sniff', spot: spot.id, timer: CONFIG.HUSK.sniffTime, x: a.x, z: a.z });
  return h;
};
test('a sniff never finds a player hidden in that spot', () => {
  const spot: HideSpot = { id: 0, cell: at(0, 0), side: 'W' };
  const a = anchorOf(spot.cell, spot.side), h = sniffing(spot);
  const hidden = pv({ x: a.x, z: a.z, hiddenIn: 0 });
  for (let i = 0; i < 39; i++) { expect(stepHusk(h, hidden, env([spot]), 0.1)).toBe('none'); expect(h.mode).toBe('sniff'); }
  for (let i = 0; i < 6; i++) expect(stepHusk(h, hidden, env([spot]), 0.1)).toBe('none'); // past the 4 s, give or take float
  expect(h.mode).toBe('search');
});
test('a player breathing out beside a sniffing Husk is spotted', () => {
  const spot: HideSpot = { id: 0, cell: at(0, 0), side: 'W' };
  const a = anchorOf(spot.cell, spot.side), h = sniffing(spot);
  expect(stepHusk(h, pv({ x: a.x, z: a.z, hiddenIn: -1 }), env([spot]), 0.1)).toBe('none');
  expect(h.mode).toBe('chase');
  expect(h.lastSeen).toEqual({ x: a.x, z: a.z });
});
test('noise → investigate', () => { const h = newHusk(0, at(0, 0)); h.heading = Math.PI; stepHusk(h, pv({ z: -12, noisy: true }), env(), 0.1); expect(h.mode).toBe('investigate'); });
test('speeds', () => { const h = newHusk(0, at(-5, 0)); h.mode = 'chase'; h.heading = Math.PI / 2;
  const x0 = h.x; stepHusk(h, pv({ x: 0, lanternOn: true }), env(), 1); expect(h.x - x0).toBeCloseTo(5.5, 0); });

// ---- beyond the brief ----

/** A player far off in the south-west, unseen and unheard, for husks that should go about their business. */
const away = pv({ x: -50, z: 50 });
const envOn = (walls: Walls, spots: HideSpot[] = [], seed = 1): HuskEnv => ({ walls, hideSpots: spots, rng: rngFor(seed, 'h') });
const walled = (...pairs: [number, number][]): Walls => {
  const w = new Uint8Array(EDGE_COUNT);
  for (const [a, b] of pairs) w[edgeBetween(a, b)] = 1;
  return w;
};
const steps = (h: Husk, p: PlayerView, e: HuskEnv, n: number, dt = 0.1) => { for (let i = 0; i < n; i++) stepHusk(h, p, e, dt); };
/** The path leads out of the husk's cell and on through open edges only. */
const expectWalkable = (h: Husk, walls: Walls) => {
  let c = worldToCell(h.x, h.z);
  for (const n of h.path) { expect(walls[edgeBetween(c, n)]).toBe(0); c = n; }
};

test('patrol heads for a random cell within 8 cells', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const h = newHusk(0, at(0, 0));
    stepHusk(h, away, envOn(open, [], seed), 0.1);
    expect(h.mode).toBe('patrol');
    const [gx, gy] = cellXY(h.path[h.path.length - 1]);
    expect(Math.max(Math.abs(gx - MID), Math.abs(gy - MID))).toBeLessThanOrEqual(CONFIG.HUSK.patrolRadius);
    expectWalkable(h, open);
  }
});

test('husks are deterministic: the same rng gives the same walk', () => {
  const walls = generateBaseMaze(5).walls;
  const a = newHusk(0, mazeCell(3)), b = newHusk(0, mazeCell(3));
  const ea = envOn(walls, [], 9), eb = envOn(walls, [], 9);
  for (let i = 0; i < 300; i++) { stepHusk(a, away, ea, 0.1); stepHusk(b, away, eb, 0.1); }
  expect(b).toEqual(a);
  expect([a.x, a.z]).not.toEqual([cellCenter(mazeCell(3)).x, cellCenter(mazeCell(3)).z]);
});

test('canSee: no sight through a wall between adjacent cells, near or far', () => {
  const w = walled([at(0, 0), at(0, -1)]);
  const h = newHusk(0, at(0, 0)); h.heading = 0;
  expect(canSee(h, pv({ z: -4, lanternOn: true }), open)).toBe(true);
  expect(canSee(h, pv({ z: -4, lanternOn: true }), w)).toBe(false);
  h.z = -1; // 1 m short of the wall: the player 2 m away on its far side is inside close-sense range
  expect(canSee(h, pv({ z: -3 }), open)).toBe(true);
  expect(canSee(h, pv({ z: -3 }), w)).toBe(false);
  h.heading = Math.PI; // close sense ignores facing, but not walls
  expect(canSee(h, pv({ z: -3 }), w)).toBe(false);
});

test('canSee along a grid line: a wall on either side of the line, or on it, blocks sight', () => {
  // Standing on the column line x = 2 between columns MID and MID + 1, looking north along it.
  const h = newHusk(0, at(0, 0)); h.x = 2; h.heading = 0;
  const p = pv({ x: 2, z: -5 });
  expect(canSee(h, p, open)).toBe(true);
  const west = walled([at(0, 0), at(0, -1)]);
  expect(segmentClear(west, 2, 0, 2, -5)).toBe(true); // zero-thickness DDA files the line under column MID + 1
  expect(canSee(h, p, west)).toBe(false);
  expect(canSee(h, p, walled([at(1, 0), at(1, -1)]))).toBe(false);
  expect(canSee(h, p, walled([at(0, -1), at(1, -1)]))).toBe(false); // the wall lies on the line itself

  // Standing on the row line z = 2 between rows MID and MID + 1, looking east along it.
  const g = newHusk(0, at(0, 0)); g.z = 2; g.heading = Math.PI / 2;
  const q = pv({ x: 5, z: 2 });
  expect(canSee(g, q, open)).toBe(true);
  const north = walled([at(0, 0), at(1, 0)]);
  expect(segmentClear(north, 0, 2, 5, 2)).toBe(true);
  expect(canSee(g, q, north)).toBe(false);
  expect(canSee(g, q, walled([at(0, 1), at(1, 1)]))).toBe(false);
});

test('an edge closing mid-crossing sends the husk back to its cell centre and repaths', () => {
  const a = at(0, 0), b = at(1, 0), goal = at(2, 0);
  const crossing = (x: number) => { const h = newHusk(0, a); h.x = x; h.heading = Math.PI / 2; h.path = [b, goal]; return h; };

  // Still in a, about to cross into b: back to a's centre, then around the closed edge.
  const shut = walled([a, b]);
  const out = crossing(1.9);
  stepHusk(out, away, envOn(shut), 0.1);
  expect([out.x, out.z]).toEqual([0, 0]);
  expect(out.path[out.path.length - 1]).toBe(goal);
  expectWalkable(out, shut);

  // Halfway to the edge, so nowhere near the wall yet: still back to a's centre rather than on through it.
  const half = crossing(1.0);
  stepHusk(half, away, envOn(shut), 0.1);
  expect([half.x, half.z]).toEqual([0, 0]);
  expectWalkable(half, shut);

  // Just over the line into b: on to b's centre, which is the cell it is in.
  const inb = crossing(2.1); inb.path = [b, goal];
  stepHusk(inb, away, envOn(shut), 0.1);
  expect([inb.x, inb.z]).toEqual([4, 0]);
  expect(inb.path).toEqual([goal]);

  // No way round: back to a's centre with an empty path.
  const sealed = shut.slice();
  for (const d of DIRS) sealed[edgeOfSide(goal, d)] = 1;
  const lost = crossing(1.9);
  stepHusk(lost, away, envOn(sealed), 0.1);
  expect([lost.x, lost.z]).toEqual([0, 0]);
  expect(lost.path).toEqual([]);
});

test('walls shifting under a patrolling husk never leave it in a closed edge, off the grid, or through a wall', () => {
  const base = generateBaseMaze(3).walls;
  const w = base.slice();
  const rng = rngFor(3, 'fuzz');
  // Five cells in from the grid's south-east corner, so the walk meets the outer boundary at the 2.0 m/s patrol.
  const h = newHusk(0, cellIdx(N - 6, N - 6));
  const e = envOn(w, [], 3);
  const slab = CONFIG.CELL / 2 - CONFIG.WALL_T / 2;
  let prev = worldToCell(h.x, h.z), crossings = 0, nearest = toEdge(prev);
  for (let i = 0; i < 3000; i++) {
    // Flip a wall around the husk's own cell now and then, plus some anywhere.
    if (rng.next() < 0.3) { const s = edgeOfSide(prev, rng.pick(DIRS)); if (s >= 0) w[s] = 1 - w[s]; }
    for (let k = 0; k < 5; k++) { const s = rng.int(EDGE_COUNT); w[s] = base[s]; }
    stepHusk(h, away, e, 0.02 + rng.next() * 0.4);
    const c = worldToCell(h.x, h.z);
    expect(c).toBeGreaterThanOrEqual(0);
    const ctr = cellCenter(c);
    for (const d of DIRS) {
      const [ux, uz] = SIDE_UNIT[d];
      if ((h.x - ctr.x) * ux + (h.z - ctr.z) * uz > slab) expect(canPass(w, c, d)).toBe(true);
    }
    if (c !== prev) { expect(w[edgeBetween(prev, c)]).toBe(0); crossings++; }
    prev = c;
    nearest = Math.min(nearest, toEdge(c));
  }
  expect(crossings).toBeGreaterThan(20);
  expect(nearest).toBe(0); // it walked a boundary cell
});

test('a husk leaving a doorway sideways never cuts into a closed wall of the next cell, near the middle or far out', () => {
  // A step that makes no progress would spin travel() forever, and a synchronous loop never lets the timeout fire, so
  // a watchdog on Math.hypot (stepToward calls it once a move) turns a hang into a failure.
  const hypot = Math.hypot;
  let calls = 0;
  const watchdog = vi.spyOn(Math, 'hypot').mockImplementation((...v: number[]) => {
    if (++calls > 100_000) throw new Error('a husk step made no progress');
    return hypot(...v);
  });
  try {
    // k = 20 puts the cells 80 m out, where (centre + STEER_MAX) - centre is not exactly STEER_MAX in floating point.
    for (const k of [0, 20]) {
      // a's south side is open and the husk stands in that gap, near a's west edge; b (west of a) is walled to the south.
      const a = at(k, k), b = at(k - 1, k);
      const w = walled([b, at(k - 1, k + 1)]);
      const ca = cellCenter(a), cb = cellCenter(b);
      const h = newHusk(0, a); h.x = ca.x - 1.95; h.z = ca.z + 1.9; h.path = [b];
      const slab = CONFIG.CELL / 2 - CONFIG.WALL_T / 2;
      for (let i = 0; i < 30 && h.path.length > 0; i++) {
        calls = 0;
        stepHusk(h, away, envOn(w), 0.1);
        if (worldToCell(h.x, h.z) === b) expect(h.z - cb.z).toBeLessThanOrEqual(slab);
      }
      expect([h.x, h.z]).toEqual([cb.x, cb.z]);
    }
  } finally {
    watchdog.mockRestore();
  }
}, 5_000);

test('a stale lastSeen in a doorway that shuts never pulls a chasing husk into the wall', () => {
  const a = at(0, 0), b = at(1, 0);
  const shut = walled([a, b]);
  const slab = CONFIG.CELL / 2 - CONFIG.WALL_T / 2;
  for (const dt of [0.1, 1]) {
    const h = newHusk(0, a); h.mode = 'chase'; h.lastSeen = { x: 1.9, z: 0 }; h.unseen = 0.05;
    let lastX = h.x;
    for (let i = 0; i < 30 && h.mode === 'chase'; i++) {
      stepHusk(h, away, envOn(shut), dt);
      expect(h.x).toBeLessThanOrEqual(slab); // stops short of the shut wall's face...
      expect(h.x).toBeGreaterThanOrEqual(lastX); // ...and never snaps back to walk in again
      lastX = h.x;
    }
    expect(h.x).toBeCloseTo(slab, 5);
    expect(h.mode).toBe('search');
  }
});

test('every mode, any dt: no step ends inside a closed edge or off the grid, and no step crosses a closed edge', () => {
  const base = generateBaseMaze(4).walls;
  const slab = CONFIG.CELL / 2 - CONFIG.WALL_T / 2;
  /** The side of its cell whose closed wall the point stands inside, or null. */
  const inClosed = (x: number, z: number, w: Walls) => {
    const c = worldToCell(x, z), ctr = cellCenter(c);
    return DIRS.find((d) => (x - ctr.x) * SIDE_UNIT[d][0] + (z - ctr.z) * SIDE_UNIT[d][1] > slab && !canPass(w, c, d)) ?? null;
  };
  // The husk starts 15 cells in from the grid's south-east corner: the 31 x 31 block round it is all maze corridor and
  // reaches the outer boundary, as the block round the Yard did on the 31-cell grid.
  const start = cellIdx(N - 16, N - 16);
  const [sx, sy] = cellXY(start);
  /** Cell i of the 31 x 31 block centred on the start. */
  const near = (i: number) => cellIdx(sx + (i % 31) - 15, sy + Math.floor(i / 31) - 15);
  /** A metre short of the outer boundary. */
  const EDGE = (N * CONFIG.CELL) / 2 - 1;
  const modes = new Set<string>();
  let nearest = toEdge(start);
  for (let seed = 1; seed <= 20; seed++) {
    const w = base.slice();
    const rng = rngFor(seed, 'fuzz-all');
    const spots: HideSpot[] = [];
    // 40 spots among the 31 x 31 cells round the start, where the husk and the player roam.
    for (let i = 0; i < 40; i++) spots.push({ id: i, cell: near(rng.int(31 * 31)), side: rng.pick(DIRS) });
    const e = envOn(w, spots, seed);
    const h = newHusk(0, start);
    let hidden = -1;
    for (let i = 0; i < 1500; i++) {
      if (rng.next() < 0.3) { const s = edgeOfSide(worldToCell(h.x, h.z), rng.pick(DIRS)); if (s >= 0) w[s] = 1 - w[s]; }
      for (let k = 0; k < 5; k++) { const s = rng.int(EDGE_COUNT); w[s] = base[s]; }
      // The player roams near the husk, never inside a closed wall (the game pushes them out of those).
      let px = Math.max(-EDGE, Math.min(EDGE, h.x + (rng.next() - 0.5) * 16));
      let pz = Math.max(-EDGE, Math.min(EDGE, h.z + (rng.next() - 0.5) * 16));
      if (inClosed(px, pz, w)) { const ctr = cellCenter(worldToCell(px, pz)); px = ctr.x; pz = ctr.z; }
      const justHid = rng.next() < 0.05;
      if (justHid) hidden = rng.int(spots.length); else if (rng.next() < 0.1) hidden = -1;
      const p = pv({ x: px, z: pz, hiddenIn: hidden, justHid, noisy: rng.next() < 0.1, lanternOn: rng.next() < 0.5 });
      const dt = rng.next() < 0.2 ? 1 : 0.02 + rng.next() * 0.1;
      const before = worldToCell(h.x, h.z);
      stepHusk(h, p, e, dt);
      modes.add(h.mode);
      const after = worldToCell(h.x, h.z);
      expect(after).toBeGreaterThanOrEqual(0);
      nearest = Math.min(nearest, toEdge(after));
      expect(inClosed(h.x, h.z, w)).toBeNull();
      // A short step crosses at most one edge, so a cell change must have gone through an open one.
      if (dt < 0.2 && after !== before) expect(w[edgeBetween(before, after)]).toBe(0);
    }
  }
  expect([...modes].sort()).toEqual(['chase', 'flush', 'investigate', 'patrol', 'search', 'sniff', 'stunned']);
  expect(nearest).toBe(0); // some husk walked a boundary cell
});

test('patrol with nowhere to go stays put and tries again later', () => {
  const c = at(-10, -10);
  const w = new Uint8Array(EDGE_COUNT);
  for (const d of DIRS) w[edgeOfSide(c, d)] = 1;
  const h = newHusk(0, c);
  for (let i = 0; i < 5; i++) expect(stepHusk(h, away, envOn(w), 0.1)).toBe('none');
  expect(h.mode).toBe('patrol'); expect(h.path).toEqual([]);
  expect([h.x, h.z]).toEqual([cellCenter(c).x, cellCenter(c).z]);
  w[edgeOfSide(c, 'E')] = 0;
  const e = envOn(w);
  steps(h, away, e, 10);
  expect(h.x).toBeGreaterThan(cellCenter(c).x);
});

test('chase that loses sight for 1.5 s searches at lastSeen, checking the nearest hide spots first', () => {
  // lastSeen will be the centre of at(0, -2). Spots 1 and 0 are within 2 cells, 3 is at exactly 2, 2 is too far.
  const spots: HideSpot[] = [
    { id: 0, cell: at(0, -3), side: 'N' },
    { id: 1, cell: at(0, -2), side: 'E' },
    { id: 2, cell: at(0, 1), side: 'S' },
    { id: 3, cell: at(2, -2), side: 'S' },
  ];
  const e = envOn(open, spots);
  const h = newHusk(0, at(0, 0)); h.heading = 0;
  stepHusk(h, pv({ z: -8 }), e, 0.1);
  expect(h.mode).toBe('chase'); expect(h.lastSeen).toEqual({ x: 0, z: -8 });
  const hidden = pv({ z: -8, hiddenIn: 2 });
  let n = 0;
  while (h.mode === 'chase' && n < 45) { stepHusk(h, hidden, e, 0.1); n++; }
  expect(h.mode).toBe('search');
  // The 1.2 s spot hold, then 1.5 s unseen, in 0.1 s steps, give or take float: the loseSight clock waits for the hold.
  expect(n).toBeGreaterThanOrEqual(Math.round((CONFIG.HUSK.spotHold + CONFIG.HUSK.loseSight) / 0.1));
  expect(h.lastSeen).toEqual({ x: 0, z: -8 });
  expect(h.checkSpots).toEqual([1, 0, 3]);

  for (const want of [1, 0, 3]) {
    n = 0;
    while (h.mode !== 'sniff' && n < 100) { expect(stepHusk(h, hidden, e, 0.1)).toBe('none'); n++; }
    expect(h.spot).toBe(want);
    const a = anchorOf(spots[want].cell, spots[want].side);
    expect(Math.hypot(h.x - a.x, h.z - a.z)).toBeLessThanOrEqual(CONFIG.HUSK.arrive);
    expect(h.checkSpots).not.toContain(want);
    steps(h, hidden, e, 41);
    expect(h.mode).toBe('search');
  }
  expect(h.checkSpots).toEqual([]);
  // With the list empty it wanders near lastSeen until the search runs out, then patrols.
  for (let i = 0; i < 125 && h.mode === 'search'; i++) {
    stepHusk(h, hidden, e, 0.1);
    const [cx, cy] = cellXY(worldToCell(h.x, h.z));
    expect(Math.max(Math.abs(cx - MID), Math.abs(cy - (MID - 2)))).toBeLessThanOrEqual(CONFIG.HUSK.searchRadius);
  }
  expect(h.mode).toBe('patrol');
});

test('investigate walks to the noise cell, then searches there', () => {
  const h = newHusk(0, at(0, 0)); h.heading = Math.PI;
  stepHusk(h, pv({ z: -12, noisy: true }), env(), 0.1);
  expect(h.mode).toBe('investigate');
  const hidden = pv({ z: -12, hiddenIn: 5 });
  let n = 0;
  while (h.mode === 'investigate' && n < 100) { stepHusk(h, hidden, env(), 0.1); n++; }
  expect(h.mode).toBe('search');
  expect([h.x, h.z]).toEqual([0, -12]);
  expect(h.lastSeen).toEqual({ x: 0, z: -12 });
});

test('only patrol hears noise', () => {
  const h = newHusk(0, at(0, 0)); h.heading = Math.PI; h.mode = 'search'; h.timer = 12;
  stepHusk(h, pv({ z: -12, noisy: true }), env(), 0.1);
  expect(h.mode).toBe('search');
  const far = newHusk(0, at(0, 0)); far.heading = Math.PI;
  stepHusk(far, pv({ z: -15, noisy: true }), env(), 0.1);
  expect(far.mode).toBe('patrol');
});

test('a flush that finds the spot empty searches instead; a player who steps out in sight is chased', () => {
  const spot: HideSpot = { id: 0, cell: at(0, -2), side: 'W' };
  const empty = newHusk(0, at(0, 0)); empty.mode = 'flush'; empty.spot = 0;
  let out = 'none';
  for (let i = 0; i < 80 && empty.mode === 'flush'; i++) out = stepHusk(empty, away, env([spot]), 0.1);
  expect(out).toBe('none'); expect(empty.mode).toBe('search');
  expect(empty.lastSeen).toEqual(anchorOf(spot.cell, spot.side));

  const seen = newHusk(0, at(0, 0)); seen.heading = 0; seen.mode = 'flush'; seen.spot = 0;
  stepHusk(seen, pv({ z: -6 }), env([spot]), 0.1);
  expect(seen.mode).toBe('chase');
});

test('a sniffing husk chases a player it sees in the open', () => {
  const spot: HideSpot = { id: 0, cell: at(0, 0), side: 'W' };
  const h = newHusk(0, at(0, 0)); h.mode = 'sniff'; h.spot = 0; h.timer = 4;
  stepHusk(h, pv({ x: 2 }), env([spot]), 0.1);
  expect(h.mode).toBe('chase');
});

test('a husk that ends its stun without seeing the player does not flush a far hide', () => {
  const spot: HideSpot = { id: 0, cell: at(5, 5), side: 'W' };
  const h = newHusk(0, at(0, 0)); h.mode = 'stunned'; h.timer = 0.05; h.lastSeen = { x: 0, z: 0 };
  stepHusk(h, pv({ x: 20, z: 20, hiddenIn: 0 }), env([spot]), 0.1);
  expect(h.mode).toBe('chase');
  expect(h.unseen).toBeGreaterThan(0);
  stepHusk(h, pv({ x: 20, z: 20, hiddenIn: 0, justHid: true }), env([spot]), 0.1);
  expect(h.mode).toBe('chase');
  // One that sees the player as the stun ends does count as watching them.
  const g = newHusk(0, at(0, 0)); g.mode = 'stunned'; g.timer = 0.05;
  stepHusk(g, pv({ x: 1 }), env([{ id: 0, cell: at(0, 0), side: 'E' }]), 0.1);
  expect(g.unseen).toBe(0);
  stepHusk(g, pv({ x: 1, hiddenIn: 0, justHid: true }), env([{ id: 0, cell: at(0, 0), side: 'E' }]), 0.1);
  expect(g.mode).toBe('flush');
});

test('a stunned husk does not catch, then chases', () => {
  const h = newHusk(0, at(0, 0)); h.mode = 'stunned'; h.timer = CONFIG.HUSK.flushStun;
  const next = pv({ x: 0.5 });
  for (let i = 0; i < 9; i++) expect(stepHusk(h, next, env(), 0.1)).toBe('none');
  expect(h.mode).toBe('stunned');
  steps(h, next, env(), 2);
  expect(h.mode).toBe('chase');
  expect(stepHusk(h, next, env(), 0.1)).toBe('caught');
});

test('isActive: within activeRadius cells of the player, Chebyshev', () => {
  const r = CONFIG.HUSKS.activeRadius;
  expect(r).toBe(28);
  const p = cellCenter(at(0, 0));
  const near = (dx: number, dy: number) => isActive(cellCenter(at(dx, dy)), p.x, p.z);
  expect(near(0, 0)).toBe(true);
  expect(near(r, 0)).toBe(true);
  expect(near(-r, r)).toBe(true);
  expect(near(r + 1, 0)).toBe(false);
  expect(near(0, -(r + 1))).toBe(false);
  expect(near(r + 1, r + 1)).toBe(false);
  // Anywhere in the player's cell counts as that cell.
  const edge = cellCenter(at(r, 0));
  expect(isActive({ x: edge.x + 1.9, z: edge.z }, p.x - 1.9, p.z)).toBe(true);
});

/** The goal cells of `n` fresh patrol picks by a husk standing at `cell`'s centre. */
const patrolGoals = (cell: number, e: HuskEnv, n: number): number[] => {
  const goals: number[] = [];
  const h = newHusk(0, cell);
  for (let i = 0; i < n; i++) {
    Object.assign(h, cellCenter(cell));
    h.path.length = 0;
    stepHusk(h, away, e, 0.1);
    if (h.path.length > 0) goals.push(h.path[h.path.length - 1]);
  }
  return goals;
};

test('patrol targets skip the Yard, and the sealed block while the core door is shut', () => {
  const sealed = placeSealed(7);
  const avoid = offLimits(sealed);
  // Just outside the Yard's north edge, on an open grid: a third of the patrol square is Yard, all of it reachable.
  const north = cellIdx(MID, CONFIG.YARD_MIN - 1);
  expect(patrolGoals(north, envOn(open), 200).some(isYard)).toBe(true); // without the rule it walks in
  const yardGoals = patrolGoals(north, { ...envOn(open), avoid }, 200);
  expect(yardGoals.length).toBeGreaterThan(100);
  expect(yardGoals.some(isYard)).toBe(false);
  // Beside the core door, every block cell still reachable round the shut door.
  const shut = new Uint8Array(EDGE_COUNT);
  shut[sealed.door] = 1;
  const shutGoals = patrolGoals(sealed.outside, { ...envOn(shut), avoid }, 200);
  expect(shutGoals.length).toBeGreaterThan(50);
  expect(shutGoals.some((c) => inSealed(sealed, c))).toBe(false);
  expect(patrolGoals(sealed.outside, envOn(shut), 200).some((c) => inSealed(sealed, c))).toBe(true);
  // With the door open the block is maze like any other.
  expect(patrolGoals(sealed.outside, { ...envOn(open), avoid }, 200).some((c) => inSealed(sealed, c))).toBe(true);
});

/** Steps h with the player far off and unseen until `done`, for at most `max` steps of 0.1 s. Returns the steps taken. */
const runUntil = (h: Husk, e: HuskEnv, done: () => boolean, max: number, p: PlayerView = away): number => {
  let n = 0;
  while (n < max && !done()) { stepHusk(h, p, e, 0.1); n++; }
  return n;
};

test('a lured Husk walks to the point', () => {
  const h = newHusk(0, at(0, 0));
  const point = cellCenter(at(4, 0));
  lureHusk(h, point.x, point.z);
  expect(h.mode).toBe('investigate');
  runUntil(h, envOn(open), () => h.mode !== 'investigate', 200);
  expect(h.mode).toBe('search');
  expect(Math.hypot(h.x - point.x, h.z - point.z)).toBeLessThanOrEqual(CONFIG.HUSK.arrive);
});
test('a lured Husk still turns on a player it sees, and a lure sent to a wall-off point searches where it stands', () => {
  const h = newHusk(0, at(0, 0)); h.heading = 0;
  const point = cellCenter(at(4, 0));
  lureHusk(h, point.x, point.z);
  stepHusk(h, pv({ z: -6 }), envOn(open), 0.1);
  expect(h.mode).toBe('chase');
  expect(h.lure).toBeNull();
  const sealedIn = new Uint8Array(EDGE_COUNT).fill(1);
  const g = newHusk(1, at(0, 0));
  lureHusk(g, point.x, point.z);
  stepHusk(g, away, envOn(sealedIn), 0.1);
  expect(g.mode).toBe('search');
});
test('a repelled Husk ends farther away and searches after', () => {
  const h = newHusk(0, at(0, 0));
  const from = { x: h.x - 1.5, z: h.z };
  const before = Math.hypot(h.x - from.x, h.z - from.z);
  repelHusk(h, from.x, from.z, 4);
  expect(h.mode).toBe('flee');
  // The player stands on top of it, and it is blind to them while it flees.
  const onTop = pv({ x: h.x, z: h.z });
  for (let i = 0; i < 39; i++) expect(stepHusk(h, onTop, envOn(open), 0.1)).toBe('none');
  expect(h.mode).toBe('flee');
  expect(Math.hypot(h.x - from.x, h.z - from.z)).toBeGreaterThan(before + 8);
  stepHusk(h, away, envOn(open), 0.1);
  stepHusk(h, away, envOn(open), 0.1);
  expect(h.mode).toBe('search');
});
test('a repelled Husk flees at chase speed and wakeHusk ends the flight', () => {
  const h = newHusk(0, at(0, 0));
  repelHusk(h, h.x - 1, h.z, 10);
  const e = envOn(open);
  stepHusk(h, away, e, 0.1);
  const x0 = h.x, z0 = h.z;
  stepHusk(h, away, e, 1);
  expect(Math.hypot(h.x - x0, h.z - z0)).toBeCloseTo(CONFIG.HUSK.chase, 5);
  wakeHusk(h);
  expect(h.mode).toBe('patrol');
});
test('isActiveNear is isActive for any one of the centres', () => {
  const r = CONFIG.HUSKS.activeRadius;
  const h = cellCenter(at(0, 0)), near = cellCenter(at(r, 0)), far = cellCenter(at(r + 1, 0));
  expect(isActiveNear(h, [far])).toBe(false);
  expect(isActiveNear(h, [far, near])).toBe(true);
  expect(isActiveNear(h, [])).toBe(false);
});

/** The base maze of seed 7, its four gates open: how the walls stand when the community holds the gates open. */
const BASE = generateBaseMaze(7);
const GATE_CELLS = Object.values(BASE.gateEdges).map((e) => {
  const [a, b] = edgeCells(e);
  return isYard(a) ? { inside: a, outside: b } : { inside: b, outside: a };
});
const gateEnv = (): HuskEnv => ({
  walls: BASE.walls, plan: shutGates(BASE.walls, Object.values(BASE.gateEdges)), hideSpots: [], rng: rngFor(1, 'gate'),
  avoid: offLimits(BASE.sealed),
});

test('with every gate open no Husk path enters the Yard', () => {
  expect(Object.values(BASE.gateEdges).every((e) => BASE.walls[e] === 0)).toBe(true);
  for (const { inside, outside } of GATE_CELLS) {
    const yardCentre = cellCenter(inside);
    const patrol = newHusk(0, outside), lured = newHusk(1, outside), hunter = newHusk(2, outside);
    const e = gateEnv();
    lureHusk(lured, yardCentre.x, yardCentre.z);
    hunter.heading = Math.atan2(yardCentre.x - hunter.x, -(yardCentre.z - hunter.z));
    const seen = pv({ x: yardCentre.x, z: yardCentre.z, lanternOn: true });
    for (let i = 0; i < 400; i++) {
      stepHusk(patrol, away, e, 0.1);
      stepHusk(lured, away, e, 0.1);
      stepHusk(hunter, seen, e, 0.1);
      for (const h of [patrol, lured, hunter]) {
        expect(isYard(worldToCell(h.x, h.z))).toBe(false);
        expect(h.path.some(isYard)).toBe(false);
      }
    }
  }
});
test('a chasing Husk stops at the gate line', () => {
  for (const { inside, outside } of GATE_CELLS) {
    const inCentre = cellCenter(inside), outCentre = cellCenter(outside);
    const h = newHusk(0, outside);
    // Facing the Yard, with the player in plain sight and the gate open between them.
    h.heading = Math.atan2(inCentre.x - outCentre.x, -(inCentre.z - outCentre.z));
    const seen = pv({ x: inCentre.x, z: inCentre.z, lanternOn: true });
    const e = gateEnv();
    expect(canSee(h, seen, e.walls)).toBe(true);
    for (let i = 0; i < 100; i++) expect(stepHusk(h, seen, e, 0.1)).toBe('none');
    expect(h.mode).toBe('chase');
    // It waits in the last cell before the gate, still far enough for the player not to be caught across the line.
    expect(worldToCell(h.x, h.z)).toBe(outside);
    expect(Math.hypot(h.x - inCentre.x, h.z - inCentre.z)).toBeGreaterThan(CONFIG.HUSK.catchDist);
  }
});

test('a flee picks its goal once, whether it arrives, is cornered or runs out of time', () => {
  const calls = () => vi.mocked(bfsDistances).mock.calls.length;
  // Runs to its goal and then waits there for the rest of the 10 s.
  const runner = newHusk(0, at(0, 0));
  repelHusk(runner, runner.x - 1, runner.z, 10);
  vi.mocked(bfsDistances).mockClear();
  const e = envOn(open);
  runUntil(runner, e, () => runner.mode !== 'flee', 200);
  expect(calls()).toBe(1);
  expect(runner.mode).toBe('search');
  // Cornered in a shut cell: nowhere to go, so it waits, and the search follows when the time is up.
  const cornered = newHusk(1, at(0, 0));
  repelHusk(cornered, cornered.x - 1, cornered.z, 2);
  vi.mocked(bfsDistances).mockClear();
  const x0 = cornered.x, z0 = cornered.z;
  runUntil(cornered, envOn(new Uint8Array(EDGE_COUNT).fill(1)), () => cornered.mode !== 'flee', 200);
  expect(calls()).toBe(1);
  expect([cornered.x, cornered.z]).toEqual([x0, z0]);
  expect(cornered.mode).toBe('search');
});

// ---- the 2.0 m/s patrol and the spot hold ----

test('patrol wanders at 2.0 m/s; walking to a lure or a noise, or round a search, goes at 2.5', () => {
  expect([CONFIG.HUSK.patrol, CONFIG.HUSK.investigate]).toEqual([2.0, 2.5]);
  /** Metres h goes in one 1 s step: each first leg runs straight to a neighbouring cell centre, 4 m off. */
  const stride = (h: Husk, e: HuskEnv) => { const x0 = h.x, z0 = h.z; stepHusk(h, away, e, 1); return Math.hypot(h.x - x0, h.z - z0); };
  // Patrol: its own random pick.
  const patrolling = newHusk(0, at(0, 0));
  expect(stride(patrolling, envOn(open))).toBeCloseTo(2.0, 9);
  expect(patrolling.mode).toBe('patrol');
  // Lured, and drawn by a noise.
  const lured = newHusk(0, at(0, 0)), far = cellCenter(at(4, 0));
  lureHusk(lured, far.x, far.z);
  expect(stride(lured, envOn(open))).toBeCloseTo(2.5, 9);
  expect(lured.mode).toBe('investigate');
  const heard = newHusk(0, at(0, 0)); heard.heading = Math.PI;
  stepHusk(heard, pv({ z: -12, noisy: true }), env(), 0.1);
  expect(heard.mode).toBe('investigate');
  expect(stride(heard, envOn(open))).toBeCloseTo(2.5, 9);
  // A search: on its way to a hide spot to sniff, and wandering round its centre once the spots are done.
  const spot: HideSpot = { id: 0, cell: at(2, 0), side: 'E' };
  const searching = newHusk(0, at(0, 0));
  Object.assign(searching, { mode: 'search', timer: CONFIG.HUSK.searchTime, checkSpots: [0], lastSeen: { x: 0, z: 0 } });
  expect(stride(searching, envOn(open, [spot]))).toBeCloseTo(2.5, 9);
  expect(searching.mode).toBe('search');
  const wandering = newHusk(0, at(0, 0));
  Object.assign(wandering, { mode: 'search', timer: CONFIG.HUSK.searchTime, lastSeen: { x: 0, z: 0 } });
  expect(stride(wandering, envOn(open))).toBeCloseTo(2.5, 9);
  expect(wandering.mode).toBe('search');
});

test('a Husk that spots the player stands 1.2 s to scream, turned on them, then chases at 5.5 m/s', () => {
  expect(CONFIG.HUSK.spotHold).toBe(1.2);
  // Patrolling, facing north-east; the player, lantern lit, 16 m off just west of due north, inside its field of view.
  const h = newHusk(0, at(0, 0)); h.heading = Math.PI / 4;
  const e = env();
  expect(stepHusk(h, pv({ x: 1, z: -16, lanternOn: true }), e, 0.1)).toBe('none');
  expect(h.mode).toBe('chase');
  expect(h.hold).toBe(CONFIG.HUSK.spotHold);
  // The player sidesteps through the scream: it stands, keeps them in view and turns with them.
  const p = pv({ x: -1, z: -16, lanternOn: true });
  let held = 0;
  while (h.hold > 0 && held < 3) {
    expect(stepHusk(h, p, e, 0.1)).toBe('none');
    held += 0.1;
    expect(h.mode).toBe('chase');
    expect([h.x, h.z]).toEqual([0, 0]);
    expect(h.lastSeen).toEqual({ x: -1, z: -16 });
    expect(h.heading).toBeCloseTo(Math.atan2(-1, 16), 12);
  }
  // 1.2 s, or one step more where the float sum falls a hair short.
  expect(held).toBeGreaterThanOrEqual(CONFIG.HUSK.spotHold - 1e-9);
  expect(held).toBeLessThanOrEqual(CONFIG.HUSK.spotHold + 0.1 + 1e-9);
  // Then the chase, as it always was: straight up the column at chase speed.
  expect(stepHusk(h, p, e, 1)).toBe('none');
  expect(h.x).toBe(0);
  expect(h.z).toBeCloseTo(-CONFIG.HUSK.chase, 9);
});

test('a player who walks into a screaming Husk is caught', () => {
  const h = newHusk(0, at(0, 0)); h.heading = 0;
  stepHusk(h, pv({ z: -6 }), env(), 0.1);
  expect(h.hold).toBe(CONFIG.HUSK.spotHold);
  expect(stepHusk(h, pv({ z: -3 }), env(), 0.1)).toBe('none');
  expect(stepHusk(h, pv({ z: -0.5 }), env(), 0.1)).toBe('caught');
  expect(h.hold).toBeGreaterThan(0); // mid-scream, where it stood
  expect([h.x, h.z]).toEqual([0, 0]);
});

test('no spot hold for a chase out of a stun, a flush that sees the player step back out, or a chase that never stopped', () => {
  const p = pv({ z: -16, lanternOn: true });
  /** Metres h goes in one 1 s step, the player straight north up its column. */
  const stride = (h: Husk, e: HuskEnv) => { const x0 = h.x, z0 = h.z; stepHusk(h, p, e, 1); return Math.hypot(h.x - x0, h.z - z0); };
  // The stun was its pause: the chase runs from the step after.
  const stunned = newHusk(0, at(0, 0)); Object.assign(stunned, { mode: 'stunned', timer: 0.05, lastSeen: { x: 0, z: 0 } });
  stepHusk(stunned, p, env(), 0.1);
  expect(stunned.mode).toBe('chase');
  expect(stunned.hold).toBe(0);
  expect(stride(stunned, env())).toBeCloseTo(CONFIG.HUSK.chase, 9);
  // On its way to tear a spot open, it sees them out in the open again: the pursuit goes on.
  const spot: HideSpot = { id: 0, cell: at(0, 2), side: 'W' };
  const flushing = newHusk(0, at(0, 0)); Object.assign(flushing, { mode: 'flush', spot: 0 });
  stepHusk(flushing, p, env([spot]), 0.1);
  expect(flushing.mode).toBe('chase');
  expect(flushing.hold).toBe(0);
  expect(stride(flushing, env([spot]))).toBeCloseTo(CONFIG.HUSK.chase, 9);
  // A chase that lost them for a second and sees them again keeps going.
  const chasing = newHusk(0, at(0, 0)); Object.assign(chasing, { mode: 'chase', lastSeen: { x: 0, z: -12 }, unseen: 1 });
  expect(stride(chasing, env())).toBeCloseTo(CONFIG.HUSK.chase, 9);
  expect(chasing.hold).toBe(0);
  expect(chasing.unseen).toBe(0);
});

test('a Husk that spots the player again from a search, a sniff or a lure screams again', () => {
  const spots: HideSpot[] = [{ id: 0, cell: at(0, 0), side: 'W' }, { id: 1, cell: at(5, 5), side: 'S' }];
  const e = envOn(open, spots);
  /** Steps h once with the player 1.5 m east of it, inside its close sense: true when that starts a spot hold. */
  const screams = (h: Husk) => {
    const x0 = h.x, z0 = h.z, p = pv({ x: h.x + 1.5, z: h.z });
    stepHusk(h, p, e, 0.1);
    if (h.mode !== 'chase' || h.hold !== CONFIG.HUSK.spotHold) return false;
    stepHusk(h, p, e, 0.1); // it stands, and turns east to face them
    return h.x === x0 && h.z === z0 && Math.abs(h.heading - Math.PI / 2) < 1e-12;
  };
  // The whole round: spotted, the player hides out of its sight, the chase loses them and searches, and they show again.
  const h = newHusk(0, at(0, 0)); h.heading = 0;
  stepHusk(h, pv({ z: -8 }), e, 0.1);
  expect(h.hold).toBe(CONFIG.HUSK.spotHold);
  const hidden = pv({ z: -8, hiddenIn: 1 });
  for (let i = 0; i < 60 && h.mode === 'chase'; i++) stepHusk(h, hidden, e, 0.1);
  expect(h.mode).toBe('search');
  expect(h.hold).toBe(0);
  steps(h, hidden, e, 3);
  expect(h.mode).toBe('search');
  expect(screams(h)).toBe(true);
  // From a sniff, and from a lure.
  expect(screams(sniffing(spots[0]))).toBe(true);
  const lured = newHusk(0, at(0, 0)), point = cellCenter(at(4, 0));
  lureHusk(lured, point.x, point.z);
  steps(lured, away, e, 3);
  expect(lured.mode).toBe('investigate');
  expect(screams(lured)).toBe(true);
});
