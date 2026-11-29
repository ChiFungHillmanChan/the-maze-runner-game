import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import {
  EDGE_COUNT, MID, N, SIDE_UNIT, V_EDGES, WALL_FACE, YARD_CENTRE, anchorOf, cellCenter, cellIdx, edgeBetween, edgeCells, edgeCenter,
  edgeCenterInto, edgeIsVertical, edgeOfSide, gridIndex, neighbor, toGrid, worldToCell,
} from '../../src/core/grid';

/** Half the grid's width in metres: the outer boundary lies this far from the origin. */
const HALF = (N * CONFIG.CELL) / 2;

test('edge count and round trip', () => {
  expect(EDGE_COUNT).toBe(2 * N * (N - 1));
  for (let e = 0; e < EDGE_COUNT; e++) { const [a, b] = edgeCells(e); expect(edgeBetween(a, b)).toBe(e); }
});

test('sides and boundary', () => {
  expect(edgeOfSide(cellIdx(0, MID), 'W')).toBe(-1);
  expect(edgeOfSide(cellIdx(N - 1, MID), 'E')).toBe(-1);
  expect(edgeOfSide(cellIdx(MID, MID), 'E')).toBe(edgeBetween(cellIdx(MID, MID), cellIdx(MID + 1, MID)));
  expect(neighbor(cellIdx(MID, 0), 'N')).toBe(-1);
  expect(neighbor(cellIdx(MID, N - 1), 'S')).toBe(-1);
});

test('world mapping: (MID, MID) is origin, north is -z', () => {
  expect(cellCenter(cellIdx(MID, MID))).toEqual({ x: 0, z: 0 });
  expect(cellCenter(cellIdx(MID, MID - 1)).z).toBe(-CONFIG.CELL);
  expect(worldToCell(0, -CONFIG.CELL)).toBe(cellIdx(MID, MID - 1));
  expect(worldToCell(HALF - 0.01, 0)).toBe(cellIdx(N - 1, MID));
  expect(worldToCell(HALF + 1, 0)).toBe(-1);
});

test('anchorOf is the cell centre moved 1.5 m toward the side', () => {
  const c = cellIdx(MID, MID);
  expect(anchorOf(c, 'N')).toEqual({ x: 0, z: -1.5 });
  expect(anchorOf(c, 'E')).toEqual({ x: 1.5, z: 0 });
  expect(anchorOf(c, 'S')).toEqual({ x: 0, z: 1.5 });
  expect(anchorOf(c, 'W')).toEqual({ x: -1.5, z: 0 });
  for (const d of ['N', 'E', 'S', 'W'] as const) expect(worldToCell(cellCenter(c).x + SIDE_UNIT[d][0] * 4, cellCenter(c).z + SIDE_UNIT[d][1] * 4)).toBe(neighbor(c, d));
});

test('M12: the shared geometry: grid middle, Yard centre, wall face, and the one world-to-grid mapping', () => {
  expect(MID).toBe((CONFIG.GRID - 1) / 2);
  expect(Number.isInteger(MID)).toBe(true);
  expect(YARD_CENTRE).toBe(cellIdx(MID, MID));
  expect(YARD_CENTRE).toBe(cellIdx((CONFIG.YARD_MIN + CONFIG.YARD_MAX) / 2, (CONFIG.YARD_MIN + CONFIG.YARD_MAX) / 2));
  expect(cellCenter(YARD_CENTRE)).toEqual({ x: 0, z: 0 });
  expect(WALL_FACE).toBeCloseTo((CONFIG.CELL - CONFIG.WALL_T) / 2);
  for (const m of [-HALF, -HALF + 0.1, -2.0001, -2, 0, 1.9999, 2, 33.3, HALF - 0.01]) {
    expect(gridIndex(m)).toBe(Math.floor(toGrid(m)));
    expect(toGrid(m)).toBeCloseTo((m + (CONFIG.GRID * CONFIG.CELL) / 2) / CONFIG.CELL);
  }
  expect(worldToCell(-2.0001, 2)).toBe(cellIdx(gridIndex(-2.0001), gridIndex(2)));
  expect(gridIndex(-HALF - 0.1)).toBe(-1); // off the grid
});

test('edgeCenterInto writes the midpoint of the edge\'s two cell centres into its `out` and returns it, as edgeCenter gives', () => {
  const out = { x: NaN, z: NaN };
  let vertical = 0, horizontal = 0;
  for (let e = 0; e < EDGE_COUNT; e++) {
    // The midpoint worked out from edgeCells and cellCenter alone, as edgeCenter worked it out before edgeCenterInto.
    const [a, b] = edgeCells(e);
    const ca = cellCenter(a), cb = cellCenter(b);
    const want = { x: (ca.x + cb.x) / 2, z: (ca.z + cb.z) / 2 };
    expect(edgeCenterInto(e, out)).toBe(out); // the same object, written in place
    expect(out).toEqual(want);
    expect(edgeCenter(e)).toEqual(want);
    if (edgeIsVertical(e)) vertical++;
    else horizontal++;
  }
  expect(vertical).toBe(V_EDGES); // every vertical edge, and every horizontal one
  expect(horizontal).toBe(EDGE_COUNT - V_EDGES);
  expect(edgeCenter(0)).not.toBe(edgeCenter(0)); // edgeCenter still hands back an object of its own each call
});
