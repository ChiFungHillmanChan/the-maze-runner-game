import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { CELL_COUNT, MID, N, YARD_CENTRE, cellXY, edgeCells, edgeIsVertical, edgeOfSide } from '../../src/core/grid';
import { planThrough } from '../../src/core/layout';
import { bfsDistances } from '../../src/core/pathfind';
import { placeBurrows } from '../../src/core/placements';
import { inSealed, placeSealed } from '../../src/core/sealed';
import { isYard, ringDist, sectorOfCell } from '../../src/core/sectors';
import { wallsForState } from '../../src/core/shiftWalls';
import { createWorld } from '../../src/core/world';
import { cutOffCells } from './reach';

const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);
/** A few whole worlds, built once for the tests that need placements and wall states. */
const WORLDS = [1, 2, 3, 4, 7].map(createWorld);
for (const w of WORLDS) planThrough(w, 7); // a week of wall states for the sweep below
const SIZE = CONFIG.SEALED.size;

test('the block is 20 × 20 in a corner, seeded', () => {
  expect(SIZE).toBe(20);
  const corners = new Set<string>();
  for (const seed of SEEDS) {
    const s = placeSealed(seed);
    expect(s.x1 - s.x0).toBe(19);
    expect(s.y1 - s.y0).toBe(19);
    // It touches exactly one east-west grid edge and one north-south grid edge: a corner.
    expect([s.x0 === 0, s.x1 === N - 1].filter(Boolean)).toHaveLength(1);
    expect([s.y0 === 0, s.y1 === N - 1].filter(Boolean)).toHaveLength(1);
    expect(placeSealed(seed)).toEqual(s);
    corners.add(`${s.y0 === 0 ? 'N' : 'S'}${s.x0 === 0 ? 'W' : 'E'}`);
  }
  expect([...corners].sort()).toEqual(['NE', 'NW', 'SE', 'SW']);
});

test("the block and its door's outer cell lie in one zone, so the exit's zone is the door's", () => {
  const seen = new Set<number>();
  for (const seed of SEEDS) {
    const s = placeSealed(seed);
    if (seen.has(s.door)) continue; // one sweep per corner and door side
    seen.add(s.door);
    const zone = sectorOfCell(s.inside);
    expect(sectorOfCell(s.outside)).toBe(zone);
    for (let c = 0; c < CELL_COUNT; c++) if (inSealed(s, c)) expect(sectorOfCell(c)).toBe(zone);
  }
  expect(seen.size).toBe(8);
});

test("the door joins the block's inner cell to a maze cell", () => {
  const sides = new Set<boolean>();
  for (const seed of SEEDS) {
    const s = placeSealed(seed);
    expect([...edgeCells(s.door)].sort((a, b) => a - b)).toEqual([s.inside, s.outside].sort((a, b) => a - b));
    expect(inSealed(s, s.inside)).toBe(true);
    expect(inSealed(s, s.outside)).toBe(false);
    expect(isYard(s.outside)).toBe(false);
    // The middle edge of an inner side: half the block's size along that side from its first cell.
    const [ix, iy] = cellXY(s.inside);
    const vertical = edgeIsVertical(s.door);
    expect(vertical ? iy - s.y0 : ix - s.x0).toBe(Math.floor(SIZE / 2));
    sides.add(vertical);
  }
  expect(sides.size).toBe(2); // both inner sides turn up
});

test('closed, the block is walled off; open, all of it is reachable', () => {
  const failures: string[] = [];
  for (const w of WORLDS) {
    const s = w.base.sealed;
    // Every planned wall state: no shift wall touches the block, so its inside never changes either.
    w.states.forEach((st, k) => {
      const shut = { gatesClosed: false, openVaults: [], coreDoorOpen: false, locks: [] };
      const closedWalls = wallsForState(w, st, shut);
      const closed = bfsDistances(closedWalls, [YARD_CENTRE]);
      const fromDoor = bfsDistances(closedWalls, [s.inside]);
      const open = bfsDistances(wallsForState(w, st, { ...shut, coreDoorOpen: true }), [YARD_CENTRE]);
      let leaked = 0, unreachedInside = 0;
      for (let c = 0; c < CELL_COUNT; c++) {
        if (!inSealed(s, c)) continue;
        if (closed[c] >= 0) leaked++;
        if (fromDoor[c] < 0) unreachedInside++;
      }
      const cutOff = cutOffCells(w, closed, false), closedAfterOpening = cutOffCells(w, open, true);
      if (leaked + cutOff + unreachedInside + closedAfterOpening > 0) {
        failures.push(`seed ${w.seed} k ${k}: leaked ${leaked}, cut off ${cutOff}, inside unreached ${unreachedInside}, unreached open ${closedAfterOpening}`);
      }
    });
  }
  expect(failures).toEqual([]);
});

test('nothing placed inside', () => {
  for (const w of WORLDS) {
    const s = w.base.sealed;
    const sealed = (c: number) => inSealed(s, c);
    // A shift wall's two edges span the whole 2 × 2 block round its pivot.
    for (const sw of w.shiftWalls) for (const e of sw.edges) expect(edgeCells(e).some(sealed)).toBe(false);
    for (const v of w.vaults) {
      expect(sealed(v.cell)).toBe(false);
      expect(edgeCells(v.door).some(sealed)).toBe(false);
      expect(v.sector).not.toBe(w.exit.sector); // the exit's zone holds neither vault
    }
    expect(w.burrows.some(sealed)).toBe(false);
    // Pages 5 and 6 lie inside, the others outside (the held pages have no cell at all).
    expect(w.pages.slice(0, 4).some((p) => sealed(p.cell))).toBe(false);
    expect(w.pages.slice(4).every((p) => sealed(p.cell))).toBe(true);
    expect(w.landmarks.some((l) => sealed(l.cell))).toBe(false);
    expect(sealed(w.exit.cell)).toBe(true);
    expect(ringDist(w.exit.cell)).toBe(MID); // a grid-boundary cell
    expect(edgeOfSide(w.exit.cell, w.exit.side)).toBe(-1); // facing out
  }
});

test('no burrow in the sealed block, wherever it lies (seeds 1..200)', () => {
  // placeBurrows reads the seed, the vaults and the block, so one real world with each seed's own block stands in.
  const w = WORLDS[0];
  for (let seed = 1; seed <= 200; seed++) {
    const sealed = placeSealed(seed);
    expect(placeBurrows({ ...w, seed, base: { ...w.base, sealed } }, -1).some((c) => inSealed(sealed, c))).toBe(false);
  }
});
