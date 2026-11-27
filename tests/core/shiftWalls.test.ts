import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import {
  EDGE_COUNT, N, V_EDGES, YARD_CENTRE, cellIdx, edgeBetween, edgeCells, edgeIsVertical,
} from '../../src/core/grid';
import { buildLayout, planThrough, type Layout } from '../../src/core/layout';
import { bfsDistances } from '../../src/core/pathfind';
import { SECTORS, isYard, sectorOfCell } from '../../src/core/sectors';
import { extendNights, planNights, wallsForState, zonesForNight } from '../../src/core/shiftWalls';
import { cutOffCells } from './reach';

/** Nights the sweeping tests plan and check: the old week's worth. */
const NIGHTS = 7;
const planned = (seed: number): Layout => {
  const l = buildLayout(seed);
  planThrough(l, NIGHTS);
  return l;
};
const L = planned(7);
/** Seeds 1..30, built once for the tests that sweep seeds. */
const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);
const LAYOUTS = SEEDS.map(planned);

/** Grid corner (px, py), px and py in 0..N, is the north-west corner of cell (px, py). */
const corner = (px: number, py: number) => py * (N + 1) + px;

function edgeEnds(e: number): [number, number] {
  if (e < V_EDGES) {
    const x = e % (N - 1), y = Math.floor(e / (N - 1));
    return [corner(x + 1, y), corner(x + 1, y + 1)];
  }
  const k = e - V_EDGES, x = k % N, y = Math.floor(k / N);
  return [corner(x, y + 1), corner(x + 1, y + 1)];
}

test('shift walls are well-formed', () => {
  const used = new Set<number>();
  for (const sw of L.shiftWalls) {
    expect(L.base.walls[sw.edges[0]]).toBe(1); expect(L.base.walls[sw.edges[1]]).toBe(0);
    expect(L.fixed[sw.edges[0]]).toBe(0);
    sw.edges.forEach(e => { expect(used.has(e)).toBe(false); used.add(e); });
  }
  for (const { id } of SECTORS) expect(L.shiftWalls.filter(w => w.sector === id).length).toBeGreaterThanOrEqual(6);
});

test('every zone gets nearly an even share of the shift walls, seeds 1..30', () => {
  // Round-robin selection across zones: the measured minimum over these seeds is 99.5% of an even share.
  const failures: string[] = [];
  LAYOUTS.forEach((l, i) => {
    const share = l.shiftWalls.length / SECTORS.length;
    for (const { id } of SECTORS) {
      const n = l.shiftWalls.filter(w => w.sector === id).length;
      if (n < 0.95 * share) failures.push(`seed ${SEEDS[i]} zone ${id}: ${n} of an even ${share.toFixed(1)}`);
    }
  });
  expect(failures).toEqual([]);
});

test('ids match indices and the sector comes from the first cell of edges[0]', () => {
  L.shiftWalls.forEach((sw, i) => {
    expect(sw.id).toBe(i);
    expect(sw.sector).toBe(sectorOfCell(edgeCells(sw.edges[0])[0]));
  });
});

test('about SHIFT_WALL_FRACTION of the non-Yard interior walls shift', () => {
  let walls = 0;
  for (let e = 0; e < EDGE_COUNT; e++) {
    const [a, b] = edgeCells(e);
    if (L.base.walls[e] === 1 && !isYard(a) && !isYard(b)) walls++;
  }
  expect(L.shiftWalls.length).toBe(Math.round(CONFIG.SHIFT_WALL_FRACTION * walls));
});

test('each shift wall slides through a clear interior corner it owns alone', () => {
  const shiftEdges = new Set(L.shiftWalls.flatMap(w => w.edges));
  const gates = new Set(Object.values(L.base.gateEdges));
  const vaultCells = new Set(L.vaults.map(v => v.cell));
  const doors = new Set(L.vaults.map(v => v.door));
  const pivots = new Set<number>();
  for (const sw of L.shiftWalls) {
    const [e0, e1] = sw.edges;
    expect(edgeIsVertical(e0)).toBe(edgeIsVertical(e1)); // collinear
    const shared = edgeEnds(e0).filter(p => edgeEnds(e1).includes(p));
    expect(shared).toHaveLength(1); // adjacent, meeting at P
    const p = shared[0], px = p % (N + 1), py = Math.floor(p / (N + 1));
    expect(px > 0 && px < N && py > 0 && py < N).toBe(true); // P is not on the outer boundary
    expect(pivots.has(p)).toBe(false); pivots.add(p);

    const cNW = cellIdx(px - 1, py - 1), cNE = cellIdx(px, py - 1), cSW = cellIdx(px - 1, py), cSE = cellIdx(px, py);
    for (const c of [cNW, cNE, cSW, cSE]) { expect(isYard(c)).toBe(false); expect(vaultCells.has(c)).toBe(false); }
    const atP = [edgeBetween(cNW, cNE), edgeBetween(cSW, cSE), edgeBetween(cNW, cSW), edgeBetween(cNE, cSE)];
    expect(atP).toContain(e0); expect(atP).toContain(e1);
    for (const e of atP.filter(e => e !== e0 && e !== e1)) {
      expect(L.base.walls[e]).toBe(0); expect(L.fixed[e]).toBe(0);
      expect(shiftEdges.has(e)).toBe(false); expect(gates.has(e)).toBe(false); expect(doors.has(e)).toBe(false);
    }
  }
});

test('fixed is the base maze minus every shift-wall edge', () => {
  const shiftEdges = new Set(L.shiftWalls.flatMap(w => w.edges));
  const expected = L.base.walls.map((w, e) => (shiftEdges.has(e) ? 0 : w));
  expect(L.fixed).toEqual(expected);
});

test('wallsForState composes fixed walls, shift states, gates, vault doors and the core door', () => {
  const allOnes = new Uint8Array(L.shiftWalls.length).fill(1);
  const before = L.fixed.slice();
  const w = wallsForState(L, allOnes, { gatesClosed: true, openVaults: [1], coreDoorOpen: false, locks: [] });
  const expected = L.fixed.slice();
  for (const sw of L.shiftWalls) expected[sw.edges[1]] = 1;
  for (const g of Object.values(L.base.gateEdges)) expected[g] = 1;
  expected[L.vaults[0].door] = 1;
  expected[L.base.sealed.door] = 1;
  expect(w).toEqual(expected);
  expect(L.fixed).toEqual(before);
  expected[L.base.sealed.door] = 0;
  expect(wallsForState(L, allOnes, { gatesClosed: true, openVaults: [1], coreDoorOpen: true, locks: [] })).toEqual(expected);
});

test('wallsForState shuts every edge in opts.locks and nothing else', () => {
  const opts = { gatesClosed: false, openVaults: [], coreDoorOpen: true };
  const locks = L.passages.filter((_, i) => i % 7 === 0).map((p) => p.edge);
  expect(locks.length).toBeGreaterThan(CONFIG.LOCKS.max); // more than any night locks
  for (const st of [L.states[0], L.states[NIGHTS * 3]]) {
    const without = wallsForState(L, st, { ...opts, locks: [] });
    for (const e of locks) expect(without[e]).toBe(0); // a passage is open until it is locked
    const expected = without.slice();
    for (const e of locks) expected[e] = 1;
    expect(wallsForState(L, st, { ...opts, locks })).toEqual(expected);
  }
});

test('the base state with gates, vaults and the core door open is exactly the base maze', () => {
  expect(L.base.walls[L.base.sealed.door]).toBe(0);
  expect(L.fixed[L.base.sealed.door]).toBe(0);
  expect(wallsForState(L, L.states[0], { gatesClosed: false, openVaults: [0, 1], coreDoorOpen: true, locks: [] })).toEqual(L.base.walls);
});

test('night plan shape: a layout plans night 1 up front, and later nights on demand', () => {
  const fresh = buildLayout(7);
  expect(fresh.states).toHaveLength(4); expect(fresh.shiftedSectors).toHaveLength(4); expect(fresh.locks).toHaveLength(2);
  expect(L.states).toHaveLength(NIGHTS * 3 + 1); expect(L.shiftedSectors).toHaveLength(NIGHTS * 3 + 1); expect(L.locks).toHaveLength(NIGHTS + 1);
  expect([...L.states[0]].every(s => s === 0)).toBe(true); expect(L.shiftedSectors[0]).toEqual([]); expect(L.locks[0]).toEqual([]);
  for (const st of L.states) {
    expect(st).toHaveLength(L.shiftWalls.length);
    expect([...st].every(s => s === 0 || s === 1)).toBe(true);
  }
  expect(L.shiftedSectors.filter((s, k) => k > 0 && s.length === 0)).toHaveLength(L.fallbacks);
});

test('zonesForNight is 2 or 3 sorted zones, the same for a seed', () => {
  const failures: string[] = [];
  const sizes = new Set<number>();
  for (let seed = 1; seed <= 30; seed++) {
    for (let night = 1; night <= 20; night++) {
      const zones = zonesForNight(seed, night);
      sizes.add(zones.length);
      const sorted = zones.every((z, i) => i === 0 || zones[i - 1] < z);
      const known = zones.every((z) => SECTORS.some((s) => s.id === z));
      if (zones.length < CONFIG.NIGHTS.zonesMin || zones.length > CONFIG.NIGHTS.zonesMax || !sorted || !known) {
        failures.push(`seed ${seed} night ${night}: ${zones}`);
      }
      if (zonesForNight(seed, night).join() !== zones.join()) failures.push(`seed ${seed} night ${night}: not repeatable`);
    }
  }
  expect(failures).toEqual([]);
  expect([...sizes].sort()).toEqual([2, 3]); // both counts turn up
  expect(zonesForNight(1, 1)).not.toEqual(zonesForNight(1, 2)); // it changes night to night
});

test('wave 1 moves tonight\'s zones, waves 2 and 3 one zone each', () => {
  const l = buildLayout(11);
  planThrough(l, 4);
  const zones = zonesForNight(11, 4);
  const first = 3 * 3 + 1; // wave 1 of night 4
  const want = [zones, [zones[0]], [zones[1]]];
  const got = l.shiftedSectors.slice(first, first + 3);
  got.forEach((s, i) => expect(s).toEqual(s.length === 0 ? [] : want[i])); // [] only for a fallback
  expect(got.some((s) => s.length > 0)).toBe(true); // not three fallbacks: the check above saw real waves
});

test('planning 250 nights, a completionist\'s whole run, at the full grid takes under 8 s (Review Focus 1)', () => {
  // The spec's completionist pace runs 125 to 250 days; a Continue that late plans every night up to it.
  const nights = 250;
  const l = buildLayout(5);
  const start = performance.now();
  planThrough(l, nights);
  expect(performance.now() - start).toBeLessThan(8000); // about 2 s on the dev Mac, locks included
  expect(l.states).toHaveLength(nights * 3 + 1);
}, 10_000); // past the 8 s bound, so the bound fails the test rather than vitest's 5 s default

test('each wave moves only its zones and changes at least 30% of their walls (seeds 1..20)', () => {
  const failures: string[] = [];
  for (const [i, l] of LAYOUTS.slice(0, 20).entries()) {
    const seed = SEEDS[i];
    for (let k = 1; k < l.states.length; k++) {
      const night = Math.floor((k - 1) / 3) + 1, wave = ((k - 1) % 3) + 1, sectors = l.shiftedSectors[k];
      const moved = (id: number) => l.states[k][id] !== l.states[k - 1][id];
      if (sectors.length === 0) {
        if (l.shiftWalls.some(w => moved(w.id))) failures.push(`seed ${seed} k ${k}: fallback changed walls`);
        continue;
      }
      const zones = zonesForNight(seed, night);
      const want = wave === 1 ? zones : [zones[wave - 2]];
      if (sectors.join() !== want.join()) failures.push(`seed ${seed} k ${k}: sectors ${sectors}, want ${want}`);
      const movers = l.shiftWalls.filter(w => sectors.includes(w.sector));
      const changed = movers.filter(w => moved(w.id)).length;
      if (changed < 0.3 * movers.length) failures.push(`seed ${seed} k ${k}: ${changed}/${movers.length} changed`);
      if (l.shiftWalls.some(w => !sectors.includes(w.sector) && moved(w.id))) {
        failures.push(`seed ${seed} k ${k}: a wall outside the shifting sectors moved`);
      }
    }
  }
  expect(failures).toEqual([]);
}, 15_000);

test('connectivity holds after every wave, seeds 1..30', () => {
  let waves = 0, fallbacks = 0;
  const failures: string[] = [];
  for (const [i, l] of LAYOUTS.entries()) {
    const seed = SEEDS[i];
    fallbacks += l.fallbacks; waves += l.states.length - 1;
    // The rule holds for every cell outside the vaults and the sealed block, with the core door shut (sealed.test.ts has the block).
    l.states.forEach((st, k) => {
      const d = bfsDistances(wallsForState(l, st, { gatesClosed: false, openVaults: [], coreDoorOpen: false, locks: [] }), [YARD_CENTRE]);
      const unreachable = cutOffCells(l, d, false);
      if (unreachable > 0) failures.push(`seed ${seed} k ${k}: ${unreachable} unreachable cells`);
    });
  }
  expect(failures).toEqual([]);
  expect(fallbacks / waves).toBeLessThan(0.05);
}, 15_000);

test('buildLayout is deterministic', () => {
  const again = planned(7);
  expect(again.shiftWalls).toEqual(L.shiftWalls);
  expect(again.states).toEqual(L.states);
  expect(again.shiftedSectors).toEqual(L.shiftedSectors);
  expect(again.fallbacks).toBe(L.fallbacks);
  expect(again.passages).toEqual(L.passages);
  expect(again.locks).toEqual(L.locks);
  expect(again.lockFallbacks).toBe(L.lockFallbacks);
});

test('planning nights on demand gives exactly the states planned up front', () => {
  const upFront = planNights(7, L, 12);
  const lazy = planNights(7, L); // night 1 only
  expect(lazy.states).toHaveLength(4);
  extendNights(7, L, lazy, 7);
  expect(lazy.states).toHaveLength(22);
  extendNights(7, L, lazy, 9);
  extendNights(7, L, lazy, 12);
  extendNights(7, L, lazy, 10); // already planned: no change
  expect(upFront.states).toHaveLength(12 * 3 + 1);
  expect(lazy.states).toEqual(upFront.states);
  expect(lazy.shiftedSectors).toEqual(upFront.shiftedSectors);
  expect(lazy.fallbacks).toBe(upFront.fallbacks);
  expect(lazy.locks).toHaveLength(12 + 1);
  expect(lazy.locks).toEqual(upFront.locks);
  expect(lazy.lockFallbacks).toBe(upFront.lockFallbacks);
});

test('every late wall state (nights 8..15) keeps every non-vault cell reachable from the Yard', () => {
  const failures: string[] = [];
  for (const seed of [1, 2]) {
    const l = buildLayout(seed);
    const plan = planNights(seed, l, 15);
    for (let k = 7 * 3 + 1; k <= 15 * 3; k++) {
      const d = bfsDistances(wallsForState(l, plan.states[k], { gatesClosed: false, openVaults: [], coreDoorOpen: false, locks: [] }), [YARD_CENTRE]);
      const unreachable = cutOffCells(l, d, false);
      if (unreachable > 0) failures.push(`seed ${seed} k ${k}: ${unreachable} unreachable cells`);
    }
  }
  expect(failures).toEqual([]);
});
