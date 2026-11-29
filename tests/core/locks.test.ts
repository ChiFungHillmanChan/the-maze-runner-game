import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { YARD_CENTRE, edgeCells } from '../../src/core/grid';
import { buildLayout, planThrough, type Layout } from '../../src/core/layout';
import { borderPassages, planLocks } from '../../src/core/locks';
import { bfsDistances } from '../../src/core/pathfind';
import { inSealed } from '../../src/core/sealed';
import { SECTORS, isYard, sectorOfCell } from '../../src/core/sectors';
import { allReachable, wallsForState, type WallOptions } from '../../src/core/shiftWalls';
import { cutOffCells } from './reach';

const { LOCKS } = CONFIG;
const WAVES = CONFIG.WAVE_TIMES.length;
const ZONES = SECTORS.length;
/** Nights the sweeps below plan and check. */
const NIGHTS = 6;
const planned = (seed: number): Layout => {
  const l = buildLayout(seed);
  planThrough(l, NIGHTS);
  return l;
};
/** Seeds 1..10, planned through NIGHTS once for every sweep below. */
const LAYOUTS = Array.from({ length: 10 }, (_, i) => planned(i + 1));
const nights = Array.from({ length: NIGHTS }, (_, i) => i + 1);
/** The night's three wave states, wave 1 first. */
const waveStates = (l: Layout, night: number) => l.states.slice((night - 1) * WAVES + 1, night * WAVES + 1);
const dayWalls = (locks: number[]): WallOptions => ({ gatesClosed: false, openVaults: [], coreDoorOpen: true, locks });

test("border passages join two neighbouring zones through an open base edge, never the Yard, the sealed block, a vault or a shift wall's block", () => {
  const failures: string[] = [];
  for (const l of LAYOUTS.slice(0, 3)) {
    const passages = borderPassages(l);
    expect(passages.length).toBeGreaterThanOrEqual(60);
    expect(l.passages).toEqual(passages); // the layout keeps them
    const vaultCells = new Set(l.vaults.map((v) => v.cell));
    // A shift wall's two edges span the whole 2 × 2 block round its pivot.
    const shiftBlocks = new Set(l.shiftWalls.flatMap((sw) => sw.edges.flatMap((e) => edgeCells(e))));
    passages.forEach((p, i) => {
      const at = `seed ${l.seed} edge ${p.edge}`;
      if (i > 0 && p.edge <= passages[i - 1].edge) failures.push(`${at}: not in edge order`);
      if (l.base.walls[p.edge] !== 0) failures.push(`${at}: walled in the base maze`);
      const cells = edgeCells(p.edge);
      const [lo, hi] = cells.map(sectorOfCell).sort((a, b) => a - b);
      if (p.zones[0] !== lo || p.zones[1] !== hi) failures.push(`${at}: zones ${p.zones}, cells in ${lo} and ${hi}`);
      if (hi - lo !== 1 && hi - lo !== ZONES - 1) failures.push(`${at}: zones ${lo} and ${hi} are not neighbours`);
      for (const c of cells) {
        if (isYard(c)) failures.push(`${at}: cell ${c} in the Yard`);
        if (inSealed(l.base.sealed, c)) failures.push(`${at}: cell ${c} in the sealed block`);
        if (vaultCells.has(c)) failures.push(`${at}: cell ${c} is a vault`);
        if (shiftBlocks.has(c)) failures.push(`${at}: cell ${c} in a shift wall's block`);
      }
    });
  }
  expect(failures).toEqual([]);
});

test('a night locks LOCKS.min to LOCKS.max passages on distinct borders, the same for a seed', () => {
  const failures: string[] = [];
  for (const l of LAYOUTS.slice(0, 5)) {
    expect(l.locks).toHaveLength(NIGHTS + 1);
    expect(l.locks[0]).toEqual([]);
    const passageAt = new Map(l.passages.map((p) => [p.edge, p]));
    let fallbacks = 0;
    for (const night of nights) {
      const at = `seed ${l.seed} night ${night}`;
      const edges = l.locks[night];
      const again = planLocks(l.seed, night, l, waveStates(l, night));
      if (again.edges.join() !== edges.join()) failures.push(`${at}: planLocks gives ${again.edges}, the plan ${edges}`);
      if (again.fallback) fallbacks++;
      if (edges.length > LOCKS.max) failures.push(`${at}: ${edges.length} locks`);
      if (edges.length < LOCKS.min && !again.fallback) failures.push(`${at}: ${edges.length} locks and no fallback`);
      if (edges.some((e, i) => i > 0 && e <= edges[i - 1])) failures.push(`${at}: ${edges} not ascending`);
      if (edges.some((e) => !passageAt.has(e))) failures.push(`${at}: ${edges} not all border passages`);
      const borders = new Set(edges.map((e) => passageAt.get(e)?.zones.join()));
      if (borders.size !== edges.length) failures.push(`${at}: two locks on one border`);
    }
    if (fallbacks !== l.lockFallbacks) failures.push(`seed ${l.seed}: ${fallbacks} fallback nights, lockFallbacks ${l.lockFallbacks}`);
    const rebuilt = planned(l.seed);
    expect(rebuilt.passages).toEqual(l.passages);
    expect(rebuilt.locks).toEqual(l.locks);
    expect(rebuilt.lockFallbacks).toBe(l.lockFallbacks);
  }
  expect(failures).toEqual([]);
});

test('every non-vault cell stays reachable from the gates in all three wave states of a night with its locks shut, the core door open or shut', () => {
  const failures: string[] = [];
  for (const l of LAYOUTS.slice(0, 5)) {
    for (const night of nights) {
      const locks = l.locks[night];
      waveStates(l, night).forEach((st, i) => {
        const at = `seed ${l.seed} night ${night} wave ${i + 1}`;
        const open = wallsForState(l, st, dayWalls(locks));
        for (const e of locks) if (open[e] !== 1) failures.push(`${at}: lock ${e} not shut`);
        if (!allReachable(l, open)) failures.push(`${at}: a cell cut off with the core door open`);
        // With the door shut, every cell outside the sealed block (sealed.test.ts has the block itself).
        const shut = wallsForState(l, st, { ...dayWalls(locks), coreDoorOpen: false });
        const cutOff = cutOffCells(l, bfsDistances(shut, [YARD_CENTRE]), false);
        if (cutOff > 0) failures.push(`${at}: ${cutOff} cells cut off with the core door shut`);
      });
    }
  }
  expect(failures).toEqual([]);
});

test('with the gates shut too, every non-vault cell outside the Yard is reachable from the gates\' maze side, the core door open or shut', () => {
  // A player out at night cannot detour through the base: from the cells just outside the four gates, every cell must be reachable.
  const failures: string[] = [];
  let states = 0;
  for (const seed of [1, 2, 3]) {
    const l = buildLayout(seed);
    planThrough(l, 10);
    const outside = Object.values(l.base.gateEdges).map((e) => edgeCells(e).find((c) => !isYard(c))!);
    const vaultCells = new Set(l.vaults.map((v) => v.cell));
    for (let night = 1; night <= 10; night++) {
      for (const st of waveStates(l, night)) {
        for (const coreDoorOpen of [true, false]) {
          states++;
          const walls = wallsForState(l, st, { ...dayWalls(l.locks[night]), gatesClosed: true, coreDoorOpen });
          const dist = bfsDistances(walls, outside);
          for (let c = 0; c < dist.length; c++) {
            if (dist[c] < 0 && !isYard(c) && !vaultCells.has(c) && (coreDoorOpen || !inSealed(l.base.sealed, c))) {
              failures.push(`seed ${seed} night ${night} door ${coreDoorOpen ? 'open' : 'shut'}: cell ${c} cut off`);
            }
          }
        }
      }
    }
  }
  expect(states).toBe(3 * 10 * WAVES * 2);
  expect(failures).toEqual([]);
});

test('each lock forces a detour of at least LOCKS.minDetour cells in the state after the night', () => {
  const failures: string[] = [];
  let locks = 0;
  for (const l of LAYOUTS.slice(0, 3)) {
    for (const night of nights) {
      const walls = wallsForState(l, l.states[night * WAVES], dayWalls(l.locks[night]));
      for (const e of l.locks[night]) {
        locks++;
        const [a, b] = edgeCells(e);
        const steps = bfsDistances(walls, [a])[b];
        if (steps < LOCKS.minDetour) failures.push(`seed ${l.seed} night ${night} lock ${e}: ${steps} steps round`);
      }
    }
  }
  expect(failures).toEqual([]);
  expect(locks).toBeGreaterThan(0); // the sweep saw real locks
});

/** FNV-1a over every byte of every wall state. */
function hashStates(layouts: Layout[]): number {
  let h = 0x811c9dc5;
  for (const l of layouts) {
    for (const st of l.states) {
      for (const b of st) {
        h ^= b;
        h = Math.imul(h, 0x01000193);
      }
    }
  }
  return h >>> 0;
}

test('planning locks leaves the wave states as they were (Review Focus 1)', () => {
  // Seeds 1, 7 and 11 through night 10, hashed on the tree before locks existed: an old save keeps its maze.
  const through = 10;
  const layouts = [1, 7, 11].map((seed) => {
    const l = buildLayout(seed);
    planThrough(l, through);
    return l;
  });
  for (const l of layouts) expect(l.states).toHaveLength(through * WAVES + 1);
  expect(hashStates(layouts)).toBe(0x93b0dfa3);
});

test('fallbacks are rare: two or more locks on 95% of nights', () => {
  const counts = LAYOUTS.flatMap((l) => nights.map((night) => l.locks[night].length));
  expect(counts).toHaveLength(10 * NIGHTS);
  expect(counts.filter((n) => n >= LOCKS.min).length).toBeGreaterThanOrEqual(0.95 * counts.length);
});
