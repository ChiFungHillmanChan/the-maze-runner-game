import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { CELL_COUNT, DIRS, EDGE_COUNT, canPass, cellCenter, edgeCenter, neighbor, worldToCell, type Walls } from '../../src/core/grid';
import { segmentClear } from '../../src/core/los';
import { bfsDistances } from '../../src/core/pathfind';
import { inSealed } from '../../src/core/sealed';
import { SECTORS, isYard, sectorOfCell } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { createWorld, type World } from '../../src/core/world';
import {
  barredCells, cellsOut, crossedGate, firstRunRoute, firstRunSeconds, gateLines, gatesShutIn, homeMetres, insideGate, nearestGate, rescueSite,
  rescueWindow, trapCellOk,
} from '../../src/story/sites';

// The story's sites: the gates' trigger lines, the rescue's site and cache, the trap's dead ends and the first run.

const SHUT = { coreDoorOpen: false };
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const NOON = 300;
/** A day with locks standing, as the rescue sees the maze. */
const DAY = 3;
const { walk } = CONFIG.PLAYER;
const { ivoSteps, cacheSteps, pace, leaveSpare } = CONFIG.RESCUE;

const worlds = new Map<number, { world: World; walls: Walls }>();
function built(seed: number): { world: World; walls: Walls } {
  let w = worlds.get(seed);
  if (!w) {
    const world = createWorld(seed);
    w = { world, walls: wallsAt(world, { day: DAY, phase: 'day', t: NOON }, SHUT) };
    worlds.set(seed, w);
  }
  return w;
}

const steps = (walls: Walls, a: number, b: number): number => bfsDistances(walls, [a])[b];
const openSides = (walls: Walls, c: number): number => DIRS.filter((d) => canPass(walls, c, d)).length;

describe('the gates', () => {
  /** Walks along a gate's way from `from` m to `to` m (against its line), 0.25 m a step; the crossings it reports. */
  function crossings(g: ReturnType<typeof gateLines>[number], from: number, to: number): number {
    const at = (s: number) => ({ x: g.x + g.out.x * s, z: g.z + g.out.z * s });
    const dir = Math.sign(to - from);
    let hits = 0;
    for (let s = from; Math.abs(to - s) > 1e-9; s += dir * 0.25) {
      const hit = crossedGate(at(s), at(s + dir * 0.25));
      if (hit) { expect(hit.gate).toBe(g.gate); hits++; }
    }
    return hits;
  }

  test('a walk straight out of each gate crosses its line once; walking in does not', () => {
    for (const g of gateLines()) {
      expect(crossings(g, -3, 3), g.gate).toBe(1);
      expect(crossings(g, 3, -3), g.gate).toBe(0);
    }
  });

  test('a step past the side of the opening is no crossing', () => {
    for (const g of gateLines()) {
      const side = { x: -g.out.z, z: g.out.x }, off = g.half + 0.5;
      const prev = { x: g.x + side.x * off - g.out.x, z: g.z + side.z * off - g.out.z };
      const now = { x: g.x + side.x * off + g.out.x, z: g.z + side.z * off + g.out.z };
      expect(crossedGate(prev, now), g.gate).toBeNull();
    }
  });

  test('the four lines are N, E, S, W, each GATES.trigger m inside its opening', () => {
    expect(gateLines().map((g) => g.gate)).toEqual([...DIRS]);
    for (const g of gateLines()) {
      expect(Math.hypot(g.out.x, g.out.z)).toBeCloseTo(1);
      const spot = insideGate(g, CONFIG.GATES.trigger);
      expect(spot.x).toBeCloseTo(g.x);
      expect(spot.z).toBeCloseTo(g.z);
    }
  });

  test('the lines sit on the generated world\'s gate edges', () => {
    const { world } = built(1);
    for (const g of gateLines()) {
      const opening = edgeCenter(world.base.gateEdges[g.gate]);
      const at = insideGate(g, 0);
      expect(at.x, g.gate).toBeCloseTo(opening.x);
      expect(at.z, g.gate).toBeCloseTo(opening.z);
    }
  });

  test('insideGate stands `back` m in and faces in', () => {
    for (const g of gateLines()) {
      const a = insideGate(g, CONFIG.GATES.placeIn), b = insideGate(g, CONFIG.GATES.placeIn + 3);
      expect((a.x - b.x) * g.out.x + (a.z - b.z) * g.out.z).toBeCloseTo(3);
      // The yaw's forward is (sin yaw, -cos yaw): against the way out.
      expect(Math.sin(a.yaw)).toBeCloseTo(-g.out.x);
      expect(-Math.cos(a.yaw)).toBeCloseTo(-g.out.z);
    }
  });

  test('nearestGate finds a gate from the cell a few steps out along its way', () => {
    for (const g of gateLines()) {
      expect(nearestGate(worldToCell(g.x + g.out.x * 12, g.z + g.out.z * 12)).gate).toBe(g.gate);
    }
  });
});

describe('cellsOut: a cell some steps out from a gate', () => {
  /** The maze cell just outside gate `d`, past its trigger line. */
  const outsideCell = (d: 'N' | 'E' | 'S' | 'W'): number => {
    const g = gateLines().find((l) => l.gate === d)!;
    const out = CONFIG.GATES.trigger + CONFIG.CELL / 2 + 1;
    return worldToCell(g.x + g.out.x * out, g.z + g.out.z * out);
  };

  test('a cell 8–16 steps out of the south gate, not in the Yard nor the sealed block, the same each time', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const { world, walls } = built(seed);
      const cell = cellsOut(world, walls, 'S', [8, 16], seed, 'tove', 10);
      expect(cell, `seed ${seed}`).not.toBeNull();
      const away = steps(walls, outsideCell('S'), cell!);
      expect(away, `seed ${seed}`).toBeGreaterThanOrEqual(8);
      expect(away, `seed ${seed}`).toBeLessThanOrEqual(16);
      expect(isYard(cell!), `seed ${seed}`).toBe(false);
      expect(inSealed(world.base.sealed, cell!), `seed ${seed}`).toBe(false);
      expect(cellsOut(world, walls, 'S', [8, 16], seed, 'tove', 10), `seed ${seed}`).toBe(cell);
    }
  });

  test('null when no cell lies that far', () => {
    const { world, walls } = built(1);
    expect(cellsOut(world, walls, 'S', [500, 600], 1, 'tove', 10)).toBeNull();
  });

  test("SE-6: it never picks a cell no site stands in: a Husk's burrow, a vault, a hide spot or the exit (barredCells)", () => {
    // The three bands the story asks for: a newcomer's, the fallback map tube's and the wreck's.
    const bands = [[8, 16], [10, 14], [6, 12]] as const;
    let picks = 0, barredInBand = 0;
    for (const seed of SEEDS) {
      const { world, walls } = built(seed);
      const barred = barredCells(world);
      for (const gate of ['N', 'E', 'S', 'W'] as const) {
        for (const band of bands) {
          const away = bfsDistances(walls, [outsideCell(gate)], band[1]);
          barredInBand += away.filter((d, c) => d >= band[0] && d <= band[1] && !isYard(c) && barred(c)).length;
          for (let k = 0; k < 40; k++) {
            const cell = cellsOut(world, walls, gate, band, seed, 'probe', k);
            if (cell === null) continue;
            picks++;
            expect(barred(cell), `seed ${seed}, gate ${gate}, ${band[0]}–${band[1]} steps, pick ${k}: cell ${cell}`).toBe(false);
          }
        }
      }
    }
    // The sweep is a real one: picks were made, and barred cells did lie in the bands they were made from.
    expect(picks).toBeGreaterThan(1000);
    expect(barredInBand).toBeGreaterThan(0);
  });
});

describe('the clock and the way home', () => {
  test('gatesShutIn counts to the start of the closing, and is 0 from then to the dawn', () => {
    expect(gatesShutIn({ day: 3, phase: 'day', t: CONFIG.DAY })).toBe(CONFIG.DUSK - CONFIG.GATE_CLOSE);
    expect(gatesShutIn({ day: 3, phase: 'day', t: 0 })).toBe(CONFIG.DAY + CONFIG.DUSK - CONFIG.GATE_CLOSE);
    expect(gatesShutIn({ day: 3, phase: 'dusk', t: CONFIG.DUSK - CONFIG.GATE_CLOSE - 10 })).toBe(10);
    expect(gatesShutIn({ day: 3, phase: 'dusk', t: CONFIG.DUSK - 1 })).toBe(0);
    expect(gatesShutIn({ day: 3, phase: 'night', t: 5 })).toBe(0);
    expect(gatesShutIn({ day: 3, phase: 'dawn', t: 5 })).toBe(0);
  });

  test('homeMetres is 0 in the Yard and one cell a step farther for each step out', () => {
    const { walls } = built(1);
    const yard = worldToCell(0, 0);
    expect(isYard(yard)).toBe(true);
    expect(homeMetres(walls, yard)).toBe(0);
    // The cell just outside a gate is one step from the Yard's gate cell.
    for (const g of gateLines()) {
      const beyond = worldToCell(g.x + g.out.x * (CONFIG.GATES.trigger + CONFIG.CELL / 2 + 1), g.z + g.out.z * (CONFIG.GATES.trigger + CONFIG.CELL / 2 + 1));
      expect(homeMetres(walls, beyond), g.gate).toBe(CONFIG.CELL);
    }
  });

  test('homeMetres grows with the path, not the crow-flies distance', () => {
    const { walls } = built(1);
    for (let c = 0; c < CELL_COUNT; c += 997) {
      if (isYard(c)) continue;
      const m = homeMetres(walls, c);
      expect(m === Infinity || m % CONFIG.CELL === 0).toBe(true);
    }
  });

  test('rescueWindow: the home path is too far to share and near enough to leave', () => {
    const left = 120;
    const share = left * walk * pace, leave = (left - leaveSpare) * walk;
    expect(share).toBeLessThan(leave);
    expect(rescueWindow(share, left)).toBe(false); // home that Ivo can share at half pace
    expect(rescueWindow(share + 1, left)).toBe(true);
    expect(rescueWindow(leave, left)).toBe(true);
    expect(rescueWindow(leave + 1, left)).toBe(false); // too far even alone
    expect(rescueWindow(1, 10)).toBe(false); // too little time for any path
  });
});

describe('the first run and the trap', () => {
  test('every seed 1..10 has a first-run route and trap dead ends in every zone', () => {
    for (const seed of SEEDS) {
      const { world, walls } = built(seed);
      const route = firstRunRoute(world, walls)!;
      expect(route, `seed ${seed}`).not.toBeNull();
      const landmark = world.landmarks.find((l) => l.zone === 0 && l.slot === 0)!;
      expect(route.cells.at(-1), `seed ${seed}`).toBe(landmark.cell);
      expect(route.gate.gate).toBe(nearestGate(landmark.cell).gate);
      expect(isYard(route.cells[0])).toBe(true);
      route.cells.forEach((c, i) => { if (i > 0) expect(DIRS.some((d) => canPass(walls, route.cells[i - 1], d) && neighbor(route.cells[i - 1], d) === c), `seed ${seed} step ${i}`).toBe(true); });
      const found = new Set<number>();
      for (let c = 0; c < CELL_COUNT; c++) if (trapCellOk(world, walls, c)) found.add(sectorOfCell(c));
      expect([...found].sort((a, b) => a - b), `seed ${seed}`).toEqual(SECTORS.map((s) => s.id));
    }
  });

  test('a trap cell is none of: a vault, the sealed block, the exit, a hide spot, a Husk burrow, the Yard, or open on two sides', () => {
    for (const seed of [1]) {
      const { world, walls } = built(seed);
      const barred = new Set([...world.vaults.map((v) => v.cell), ...world.hideSpots.map((h) => h.cell), world.exit.cell, ...world.burrows]);
      for (let c = 0; c < CELL_COUNT; c++) {
        if (barred.has(c) || isYard(c)) expect(trapCellOk(world, walls, c)).toBe(false);
        if (trapCellOk(world, walls, c)) {
          expect(openSides(walls, c)).toBe(1);
          expect(sectorOfCell(c)).toBeGreaterThanOrEqual(0);
        }
      }
      for (const c of [world.base.sealed.inside]) expect(trapCellOk(world, walls, c)).toBe(false);
    }
  });

  test('firstRunRoute is null, never a throw, when no way joins the gate to the landmark or the world has none', () => {
    const { world, walls } = built(1);
    expect(firstRunRoute(world, new Uint8Array(EDGE_COUNT).fill(1))).toBeNull();
    const zoneA = SECTORS.findIndex((s) => s.letter === 'A');
    const bare: World = { ...world, landmarks: world.landmarks.filter((l) => !(l.zone === zoneA && l.slot === 0)) };
    expect(firstRunRoute(bare, walls)).toBeNull();
  });

  test('firstRunSeconds is the walked round trip at the player\'s pace', () => {
    const { world, walls } = built(1);
    const route = firstRunRoute(world, walls)!;
    expect(firstRunSeconds(route)).toBeCloseTo((2 * route.cells.length * CONFIG.CELL) / walk);
    expect(firstRunSeconds({ cells: [] })).toBe(0);
  });
});

describe('the rescue site', () => {
  /** A cell in `zone` for the player to stand in: the zone's middle landmark. */
  const standing = (world: World, zone: number): number => world.landmarks.find((l) => l.zone === zone && l.slot === 1)!.cell;

  test('a rescue site keeps Ivo out of sight with a cache 3–8 steps away', () => {
    let found = 0;
    for (const seed of SEEDS) {
      const { world, walls } = built(seed);
      for (const zone of SECTORS.map((s) => s.id)) {
        const from = standing(world, zone);
        const site = rescueSite(world, walls, from, zone, seed, DAY);
        if (!site) continue;
        found++;
        const label = `seed ${seed} zone ${zone}`;
        expect(sectorOfCell(site.ivo), label).toBe(zone);
        expect(steps(walls, from, site.ivo), label).toBeGreaterThanOrEqual(ivoSteps[0]);
        expect(steps(walls, from, site.ivo), label).toBeLessThanOrEqual(ivoSteps[1]);
        const a = cellCenter(from), b = cellCenter(site.ivo);
        expect(segmentClear(walls, a.x, a.z, b.x, b.z), label).toBe(false);
        expect(steps(walls, site.ivo, site.cache), label).toBeGreaterThanOrEqual(cacheSteps[0]);
        expect(steps(walls, site.ivo, site.cache), label).toBeLessThanOrEqual(cacheSteps[1]);
        expect(openSides(walls, site.cache), label).toBe(1);
        const barred = new Set([...world.vaults.map((v) => v.cell), ...world.hideSpots.map((h) => h.cell), world.exit.cell, ...world.burrows]);
        for (const c of [site.ivo, site.cache]) {
          expect(barred.has(c), label).toBe(false);
          expect(isYard(c), label).toBe(false);
          expect(inSealed(world.base.sealed, c), label).toBe(false);
        }
      }
    }
    expect(found).toBeGreaterThan(SEEDS.length);
  });

  test('the site is chosen by the seed and the day: the same ones give the same site', () => {
    const { world, walls } = built(2);
    const from = standing(world, 0);
    expect(rescueSite(world, walls, from, 0, 2, DAY)).toEqual(rescueSite(world, walls, from, 0, 2, DAY));
    const sites = new Set([DAY, DAY + 1, DAY + 2, DAY + 3, DAY + 4, DAY + 5].map((d) => JSON.stringify(rescueSite(world, walls, from, 0, 2, d))));
    expect(sites.size).toBeGreaterThan(1);
  });

  test('no site stands in a Husk burrow: one would put a Husk rising beside Ivo, or burn one in the trap with no lure', () => {
    for (const seed of SEEDS) {
      const { world, walls } = built(seed);
      for (const b of world.burrows) expect(trapCellOk(world, walls, b), `seed ${seed} burrow ${b}`).toBe(false);
    }
    // A site and a trap cell found on a world, then the same world with burrows in them: neither is chosen again.
    let checked = 0;
    for (const seed of SEEDS) {
      const { world, walls } = built(seed);
      for (const zone of SECTORS.map((s) => s.id)) {
        const from = standing(world, zone);
        const site = rescueSite(world, walls, from, zone, seed, DAY);
        if (!site) continue;
        const trap = Array.from({ length: CELL_COUNT }, (_, c) => c).find((c) => trapCellOk(world, walls, c))!;
        const burrowed: World = { ...world, burrows: [...world.burrows, site.ivo, site.cache, trap] };
        const again = rescueSite(burrowed, walls, from, zone, seed, DAY);
        const label = `seed ${seed} zone ${zone}`;
        if (again) for (const c of [again.ivo, again.cache]) expect(burrowed.burrows, label).not.toContain(c);
        expect(trapCellOk(burrowed, walls, trap), label).toBe(false);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(SEEDS.length);
  });

  test('a seed with no rescue site returns null (a retry), never throws', () => {
    const { world } = built(1);
    const shut: Walls = new Uint8Array(EDGE_COUNT).fill(1);
    for (const zone of SECTORS.map((s) => s.id)) {
      expect(rescueSite(world, shut, standing(world, zone), zone, 1, DAY)).toBeNull();
    }
    // A zone with no such cell: the Yard's "zone" is -1.
    expect(rescueSite(world, built(1).walls, standing(world, 0), -1, 1, DAY)).toBeNull();
  });
});
