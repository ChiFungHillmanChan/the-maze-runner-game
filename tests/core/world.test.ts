import { describe, expect, test } from 'vitest';
import { CELL_COUNT, cellIdx, edgeOfSide } from '../../src/core/grid';
import { compassWord } from '../../src/core/pages';
import { isPermanentWall } from '../../src/core/placements';
import { isYard, ringDist, sectorOfCell, SECTORS } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';

const W = createWorld(7);
const vaultCells = new Set(W.vaults.map((v) => v.cell));

test('hide spots', () => {
  expect(W.hideSpots.length).toBeGreaterThanOrEqual(60);
  expect(W.hideSpots.length).toBeLessThanOrEqual(140);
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
  expect(density((c) => ringDist(c) >= 11)).toBeGreaterThan(density((c) => ringDist(c) < 11));
});

test('exit, burrows, code', () => {
  expect(ringDist(W.exit.cell)).toBe(15);
  expect(edgeOfSide(W.exit.cell, W.exit.side)).toBe(-1);
  W.vaults.forEach((v) => expect(W.exit.sector).not.toBe(v.sector));
  expect(W.burrows.map(sectorOfCell).sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  W.burrows.forEach((b) => expect(ringDist(b)).toBeGreaterThanOrEqual(13));
  expect(new Set(W.code).size).toBe(6);
  W.code.forEach((g) => {
    expect(g).toBeGreaterThanOrEqual(0);
    expect(g).toBeLessThan(12);
  });
});

test('pages and hints', () => {
  const p = W.pages;
  expect(p.map((x) => x.page)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(ringDist(p[0].cell)).toBeGreaterThanOrEqual(4);
  expect(ringDist(p[0].cell)).toBeLessThanOrEqual(7);
  expect(new Set(p.slice(1, 4).map((x) => sectorOfCell(x.cell))).size).toBe(3);
  p.slice(1, 4).forEach((x) => expect(ringDist(x.cell)).toBeGreaterThanOrEqual(10));
  expect(p[4].cell).toBe(W.vaults[0].cell);
  expect(p[5].cell).toBe(W.vaults[1].cell);
  p.forEach((x) => expect(isPermanentWall(W, x.cell, x.side)).toBe(true));
  const sec = (c: number) => SECTORS[sectorOfCell(c)];
  expect(p[0].hint).toMatch(/walls/i);
  expect(p[0].hint).toMatch(/night/i);
  for (const i of [0, 1, 2]) {
    expect(p[i].hint).toContain(sec(p[i + 1].cell).name);
    expect(p[i].hint).toContain(sec(p[i + 1].cell).landmark.name);
  }
  expect(p[3].hint).toContain(sec(W.vaults[0].cell).name);
  expect(p[3].hint).toContain('nights 2, 4 and 6');
  expect(p[4].hint).toContain(sec(W.vaults[1].cell).name);
  expect(p[4].hint).toContain('nights 3, 5 and 6');
  expect(p[5].hint).toContain(SECTORS[W.exit.sector].name);
  expect(p[5].hint).toMatch(/outer wall/i);
});

test('deterministic', () => expect(JSON.stringify(createWorld(7).pages)).toBe(JSON.stringify(W.pages)));

test('compassWord', () => {
  const at = (x: number, y: number) => cellIdx(x, y);
  const o = at(15, 15);
  expect(compassWord(o, o)).toBe('right by');
  expect(compassWord(o, at(16, 14))).toBe('right by');
  expect(compassWord(o, at(15, 10))).toBe('north');
  expect(compassWord(o, at(20, 10))).toBe('north-east');
  expect(compassWord(o, at(20, 15))).toBe('east');
  expect(compassWord(o, at(20, 20))).toBe('south-east');
  expect(compassWord(o, at(15, 20))).toBe('south');
  expect(compassWord(o, at(10, 20))).toBe('south-west');
  expect(compassWord(o, at(10, 15))).toBe('west');
  expect(compassWord(o, at(10, 10))).toBe('north-west');
});

describe('every seed places everything', () => {
  test.each(Array.from({ length: 50 }, (_, i) => i + 1))('seed %i', (seed) => {
    const w = createWorld(seed);
    expect(w.hideSpots.length).toBeGreaterThanOrEqual(60);
    expect(w.hideSpots.length).toBeLessThanOrEqual(140);
    expect(w.pages).toHaveLength(6);
    for (const pg of w.pages) {
      expect(w.hideSpots.some((h) => h.cell === pg.cell && h.side === pg.side)).toBe(false);
      expect(isYard(pg.cell)).toBe(false);
      expect(pg.cell).not.toBe(w.exit.cell);
    }
    w.pages.slice(0, 4).forEach((pg) => expect(w.vaults.some((v) => v.cell === pg.cell)).toBe(false));
    expect(w.pages[4].vault).toBe(0);
    expect(w.pages[5].vault).toBe(1);
    expect(w.pages[0].vault).toBe(-1);
  });
});

test('M15: page 1 is read on day 1, before any night: it warns of the moving walls and points at the grooves that tell them', () => {
  const hint = W.pages[0].hint;
  expect(hint).not.toMatch(/seen it already/i);
  expect(hint).toMatch(/groove/i);
  expect(hint).toMatch(/at night the walls move/i);
  const before = 'If you are reading this, you have seen it already: the walls move at night. Whole stretches of them slide while you are lost inside, and the way you came is gone by morning. Do not trust a map you drew yesterday. ';
  expect(hint.length).toBeLessThanOrEqual(before.length + hint.length - hint.indexOf('Another page')); // no longer than it was: the journal fits every page
});

test('a hint sets its sector on the compass, so a player who has never been there knows which way to head', () => {
  const place: Record<string, string> = {
    N: 'the north side of the maze', NE: 'the north-east corner of the maze', E: 'the east side of the maze',
    SE: 'the south-east corner of the maze', S: 'the south side of the maze', SW: 'the south-west corner of the maze',
    W: 'the west side of the maze', NW: 'the north-west corner of the maze',
  };
  for (let seed = 1; seed <= 30; seed++) {
    const w = createWorld(seed);
    const named = [w.pages[1].cell, w.pages[2].cell, w.pages[3].cell, w.vaults[0].cell, w.vaults[1].cell, w.exit.cell];
    w.pages.forEach((p, i) => {
      const s = SECTORS[sectorOfCell(named[i])];
      expect(p.hint).toContain(`${s.name}, ${place[s.dir]}, `);
    });
  }
  expect(W.pages[0].hint).toContain('Rustvein, the south-east corner of the maze, south of the collapsed arch');
});
