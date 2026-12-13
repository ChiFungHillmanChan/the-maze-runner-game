import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { CELL_COUNT, MID, cellIdx, edgeOfSide } from '../../src/core/grid';
import { compassWord } from '../../src/core/pages';
import { isPermanentWall, spacedPicks } from '../../src/core/placements';
import { rngFor } from '../../src/core/rng';
import { inSealed } from '../../src/core/sealed';
import { isYard, nearestLandmark, ringDist, sectorOfCell, SECTORS } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { createWorld, type World } from '../../src/core/world';

/** The run's own walls (RunState) with the core door never opened. */
const SHUT = { coreDoorOpen: false };

const W = createWorld(7);
const vaultCells = new Set(W.vaults.map((v) => v.cell));
const OUTSIDE_YARD = [...Array(CELL_COUNT).keys()].filter((c) => !isYard(c)).length;
/** Hide spots number between 6.5% and 15.5% of the cells outside the Yard. */
const expectHideCount = (w: World) => {
  expect(w.hideSpots.length).toBeGreaterThanOrEqual(0.065 * OUTSIDE_YARD);
  expect(w.hideSpots.length).toBeLessThanOrEqual(0.155 * OUTSIDE_YARD);
};

test('hide spots', () => {
  expectHideCount(W);
  const cells = new Set<number>();
  for (const h of W.hideSpots) {
    expect(isPermanentWall(W, h.cell, h.side)).toBe(true);
    expect(isYard(h.cell)).toBe(false);
    expect(vaultCells.has(h.cell)).toBe(false);
    expect(h.cell).not.toBe(W.exit.cell);
    expect(cells.has(h.cell)).toBe(false);
    cells.add(h.cell);
  }
  const density = (pred: (c: number) => boolean) => {
    const all = [...Array(CELL_COUNT).keys()].filter((c) => !isYard(c) && pred(c));
    return W.hideSpots.filter((h) => pred(h.cell)).length / all.length;
  };
  expect(density((c) => ringDist(c) >= 45)).toBeGreaterThan(density((c) => ringDist(c) < 45));
});

test('exit, burrows, code', () => {
  expect(ringDist(W.exit.cell)).toBe(MID);
  expect(edgeOfSide(W.exit.cell, W.exit.side)).toBe(-1);
  W.vaults.forEach((v) => expect(W.exit.sector).not.toBe(v.sector));
  expect(new Set(W.burrows.map(sectorOfCell))).toEqual(new Set(SECTORS.map((s) => s.id)));
  W.burrows.forEach((b) => expect(ringDist(b)).toBeGreaterThanOrEqual(24));
  expect(new Set(W.code).size).toBe(6);
  W.code.forEach((g) => {
    expect(g).toBeGreaterThanOrEqual(0);
    expect(g).toBeLessThan(12);
  });
});

/** Chebyshev distance between two cells, in cells. */
const cheb = (a: number, b: number) => Math.max(Math.abs((a % CONFIG.GRID) - (b % CONFIG.GRID)), Math.abs(Math.floor(a / CONFIG.GRID) - Math.floor(b / CONFIG.GRID)));

test('90 burrows, 15 per zone, spaced', () => {
  const { perZone, minRing, spacing } = CONFIG.HUSKS;
  expect(CONFIG.HUSKS).toEqual({ perZone: 15, minRing: 24, spacing: 8, activeRadius: 28, maxNodes: 4000, lights: 6 });
  for (let seed = 1; seed <= 10; seed++) {
    const w = createWorld(seed);
    expect(w.burrows).toHaveLength(90);
    const vaults = new Set(w.vaults.map((v) => v.cell));
    SECTORS.forEach((s, z) => {
      const zone = w.burrows.slice(z * perZone, (z + 1) * perZone); // zone-major
      zone.forEach((c) => expect(sectorOfCell(c)).toBe(s.id));
      for (let i = 0; i < zone.length; i++) for (let j = i + 1; j < zone.length; j++) expect(cheb(zone[i], zone[j])).toBeGreaterThanOrEqual(3);
    });
    for (const c of w.burrows) {
      expect(isYard(c)).toBe(false);
      expect(inSealed(w.base.sealed, c)).toBe(false);
      expect(vaults.has(c)).toBe(false);
      expect(c).not.toBe(w.exit.cell);
      expect(ringDist(c)).toBeGreaterThanOrEqual(minRing);
    }
    expect(new Set(w.burrows).size).toBe(w.burrows.length);
  }
  // A zone has room for its burrows at the full spacing.
  for (let z = 0; z < SECTORS.length; z++) {
    const zone = W.burrows.slice(z * perZone, (z + 1) * perZone);
    for (let i = 0; i < zone.length; i++) for (let j = i + 1; j < zone.length; j++) expect(cheb(zone[i], zone[j])).toBeGreaterThanOrEqual(spacing);
  }
}, 15_000);

test('burrow spacing relaxes by 1 until the picks fit, never below 3', () => {
  // A 7 x 7 block of cells: no two are 8 apart, any two picks fit at 3, and no more than 9 ever do.
  const block: number[] = [];
  for (let dy = 0; dy < 7; dy++) for (let dx = 0; dx < 7; dx++) block.push(cellIdx(MID + dx, MID + dy));
  for (let seed = 1; seed <= 10; seed++) {
    const two = spacedPicks(block, 2, 8, rngFor(seed, 'spaced'))!;
    expect(two).toHaveLength(2);
    expect(cheb(two[0], two[1])).toBeGreaterThanOrEqual(3);
    expect(cheb(two[0], two[1])).toBeLessThan(8);
  }
  expect(spacedPicks(block, 1, 8, rngFor(1, 'spaced'))).toHaveLength(1);
  expect(spacedPicks(block, 10, 8, rngFor(1, 'spaced'))).toBeNull();
});

test('pages and hints', () => {
  const p = W.pages;
  expect(p.map((x) => x.page)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(p.map((x) => x.cell < 0)).toEqual([true, true, false, false, false, false]); // 1 and 2 are held
  expect(p[2].cell).toBe(W.vaults[0].cell);
  expect(p[3].cell).toBe(W.vaults[0].cell); // pages 3 and 4 share the first vault (beta spec §3, S14)
  p.slice(4).forEach((x) => expect(inSealed(W.base.sealed, x.cell)).toBe(true));
  p.slice(2).forEach((x) => expect(isPermanentWall(W, x.cell, x.side)).toBe(true));
  const sec = (c: number) => SECTORS[sectorOfCell(c)];
  expect(p[0].hint).toMatch(/other half/i);
  expect(p[0].hint).toMatch(/page 2 and check the map/);
  // Page 2 names the vault holding pages 3 and 4; page 3 sends you to its other wall; page 4 names the sealed door.
  const next: [number, number][] = [[1, W.vaults[0].cell], [3, W.base.sealed.outside]];
  next.forEach(([i, c]) => {
    expect(p[i].hint).toContain(`zone ${sec(c).letter} (${sec(c).name})`);
    expect(p[i].hint).toContain(nearestLandmark(W, c).name);
  });
  expect(p[1].hint).toContain('every second night');
  expect(p[2].hint).toContain('another wall of this dead end');
  expect(p[3].hint).toMatch(/sealed door/i);
  expect(p[3].hint).toMatch(/3 seconds to cross either way/i);
  expect(p[5].hint).toMatch(/Print page 7 at the west terminal past bed 10/);
  expect(p[5].hint).toContain('Return via bed 08');
});

test('wallsAt honours coreDoorOpen', () => {
  const noon: TimePoint = { day: 3, phase: 'day', t: CONFIG.DAY / 2 };
  const door = W.base.sealed.door;
  expect(wallsAt(W, noon, SHUT)[door]).toBe(1);
  expect(wallsAt(W, noon, { coreDoorOpen: true })[door]).toBe(0);
});

test('deterministic', () => expect(JSON.stringify(createWorld(7).pages)).toBe(JSON.stringify(W.pages)));

test('compassWord', () => {
  const at = (dx: number, dy: number) => cellIdx(MID + dx, MID + dy);
  const o = at(0, 0);
  expect(compassWord(o, o)).toBe('right by');
  expect(compassWord(o, at(1, -1))).toBe('right by');
  expect(compassWord(o, at(0, -5))).toBe('north');
  expect(compassWord(o, at(5, -5))).toBe('north-east');
  expect(compassWord(o, at(5, 0))).toBe('east');
  expect(compassWord(o, at(5, 5))).toBe('south-east');
  expect(compassWord(o, at(0, 5))).toBe('south');
  expect(compassWord(o, at(-5, 5))).toBe('south-west');
  expect(compassWord(o, at(-5, 0))).toBe('west');
  expect(compassWord(o, at(-5, -5))).toBe('north-west');
});

describe('every seed places everything', () => {
  test.each(Array.from({ length: 50 }, (_, i) => i + 1))('seed %i', (seed) => {
    const w = createWorld(seed);
    expectHideCount(w);
    expect(w.pages).toHaveLength(6);
    for (const pg of w.pages.filter((x) => !x.held)) {
      expect(w.hideSpots.some((h) => h.cell === pg.cell && h.side === pg.side)).toBe(false);
      expect(isYard(pg.cell)).toBe(false);
      expect(pg.cell).not.toBe(w.exit.cell);
    }
    w.pages.slice(4).forEach((pg) => expect(w.vaults.some((v) => v.cell === pg.cell)).toBe(false));
    expect(w.pages.map((x) => x.vault)).toEqual([-1, -1, 0, 0, -1, -1]); // pages 3 and 4 in the first vault (beta spec §3, S14)
    expect(w.pages[3].side).not.toBe(w.pages[2].side);
  });
});

test('M15: page 3, the first page a runner can find, warns of the moving walls and points at the grooves that tell them', () => {
  const hint = W.pages[2].hint;
  expect(hint).not.toMatch(/seen it already/i);
  expect(hint).toMatch(/groove/i);
  expect(hint).toMatch(/at night the walls move/i);
  const before = 'If you are reading this, you have seen it already: the walls move at night. Whole stretches of them slide while you are lost inside, and the way you came is gone by morning. Do not trust a map you drew yesterday. ';
  expect(hint.length).toBeLessThanOrEqual(before.length + hint.length - hint.indexOf('I left another page')); // no longer than it was: the journal fits every page
});

test('a hint sets its zone on the compass, so a player who has never been there knows which way to head', () => {
  const place = ['the north of the maze', 'the north-east of the maze', 'the south-east of the maze', 'the south of the maze', 'the south-west of the maze', 'the north-west of the maze'];
  for (let seed = 1; seed <= 30; seed++) {
    const w = createWorld(seed);
    const named: [number, number][] = [[1, w.vaults[0].cell], [3, w.base.sealed.outside]]; // page 2 names the vault of pages 3 and 4, page 4 the sealed door
    named.forEach(([page, c]) => {
      const s = SECTORS[sectorOfCell(c)];
      expect(w.pages[page].hint).toContain(`zone ${s.letter} (${s.name}), ${place[s.id]}, `);
    });
  }
  const landmark = '(fallen statue|dry fountain|carved sun|collapsed arch|standing stones|dead tree|broken bell|stone eye)';
  const way = '(north|north-east|east|south-east|south|south-west|west|north-west)';
  expect(W.pages[1].hint).toMatch(new RegExp(`Vault 1 is in zone [A-F] \\([A-Z][a-z]+( [A-Z][a-z]+)?\\), the ${way} of the maze, (right by|${way} of) the ${landmark}\\. Its door opens every( [a-z]+)? night`));
}, 15_000);
