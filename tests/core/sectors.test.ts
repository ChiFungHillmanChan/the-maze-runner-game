import { describe, expect, test } from 'vitest';
import { CELL_COUNT, cellIdx } from '../../src/core/grid';
import { SECTORS, isYard, placeLandmarks, ringDist, sectorOfCell } from '../../src/core/sectors';

describe('sectors', () => {
  test('sector compass', () => {
    expect(sectorOfCell(cellIdx(15, 0))).toBe(0);
    expect(sectorOfCell(cellIdx(30, 15))).toBe(2);
    expect(sectorOfCell(cellIdx(15, 30))).toBe(4);
    expect(sectorOfCell(cellIdx(0, 15))).toBe(6);
    expect(sectorOfCell(cellIdx(30, 0))).toBe(1);
    expect(sectorOfCell(cellIdx(30, 30))).toBe(3);
    expect(sectorOfCell(cellIdx(0, 30))).toBe(5);
    expect(sectorOfCell(cellIdx(0, 0))).toBe(7);
    expect(sectorOfCell(cellIdx(15, 15))).toBe(-1);
    const counts = Array(8).fill(0);
    for (let c = 0; c < CELL_COUNT; c++) if (!isYard(c)) counts[sectorOfCell(c)]++;
    counts.forEach((n) => expect(n).toBeGreaterThanOrEqual(80));
  });

  test('ringDist', () => {
    expect(ringDist(cellIdx(15, 15))).toBe(0);
    expect(ringDist(cellIdx(0, 5))).toBe(15);
    expect(ringDist(cellIdx(20, 11))).toBe(5);
  });

  test('sector table is complete with distinct colours', () => {
    expect(SECTORS.map((s) => s.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(SECTORS.map((s) => s.dir)).toEqual(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);
    expect(new Set(SECTORS.map((s) => s.wallColor)).size).toBe(8);
    expect(new Set(SECTORS.map((s) => s.name)).size).toBe(8);
  });

  test('landmarks', () => {
    const lm = placeLandmarks(7);
    expect(lm).toHaveLength(8);
    lm.forEach((c, i) => {
      expect(sectorOfCell(c)).toBe(i);
      expect(ringDist(c)).toBeGreaterThanOrEqual(6);
      expect(ringDist(c)).toBeLessThanOrEqual(11);
    });
    expect(placeLandmarks(7)).toEqual(lm);
    expect(placeLandmarks(8)).not.toEqual(lm);
  });
});
