import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import { CELL_COUNT, EDGE_COUNT, N, YARD_CENTRE, cellIdx, edgeBetween } from '../../../src/core/grid';
import { FigureLight } from '../../../src/render/figure/probe';
import { MazeLightField } from '../../../src/render/maze/lightField';
import { IrradianceGrid, wallMask } from '../../../src/render/maze/pure/irradiance';

test('all boundaries are opaque, even on a completely open grid', () => {
  const world = new Uint8Array(EDGE_COUNT);
  expect(wallMask(0, world)).toBe(9);
  expect(wallMask(N - 1, world)).toBe(3);
  expect(wallMask(CELL_COUNT - 1, world)).toBe(6);
  expect(wallMask(CELL_COUNT - N, world)).toBe(12);
  expect(wallMask(YARD_CENTRE, world)).toBe(0);
});

test('a gate admits bounce only when open, and opening and closing equals a full rebuild', () => {
  const walls = new Uint8Array(EDGE_COUNT), c = YARD_CENTRE;
  for (const d of [1, -1, N, -N]) walls[edgeBetween(c, c + d)] = 1;
  const field = new MazeLightField();
  field.update(walls);
  const before = field.texture.version;
  field.update(walls.slice());
  expect(field.texture.version).toBe(before);
  expect(field.sample(0, 0)).toBe(0);
  const open = walls.slice();
  open[edgeBetween(c, c + 1)] = 0;
  field.update(open);
  expect(field.sample(0, 0)).toBeGreaterThan(0.2);
  expect(field.sample(1.99999, 0)).toBeCloseTo(field.sample(2.00001, 0), 4);
  expect(field.sample(0, 2.1)).toBeGreaterThan(field.sample(0, 1.9));
  for (const state of [open, walls]) {
    field.update(state);
    const fresh = new IrradianceGrid();
    fresh.update(state);
    expect(field.grid.bytes.every((b,i) => b === fresh.bytes[i])).toBe(true);
  }
  field.dispose();
});

test('several local shifts in a seeded pattern match a fresh light grid, including corners', () => {
  const walls = Uint8Array.from({length: EDGE_COUNT}, (_,i) => Number((i * 331 % 673) < 320));
  const g = new IrradianceGrid();
  g.update(walls);
  for (const c of [0, cellIdx(15, 15), cellIdx(149, 150), CELL_COUNT - 2]) {
    walls[edgeBetween(c, c+1)] ^= 1;
    g.update(walls);
    const fresh = new IrradianceGrid();
    fresh.update(walls);
    expect(g.bytes.every((b,i) => b === fresh.bytes[i])).toBe(true);
  }
});

test('character lighting uses the room probe at chest height and clears after leaving', () => {
  const field = new MazeLightField();
  const s = new FigureLight({ sampleLight: (_, y, __, rgb) => {
    expect(y).toBe(1.25);
    rgb.setRGB(0.91, 0.34, 0.08);
    return 0.9;
  } }, field);
  expect(s.sample(new Vector3()).toArray()).toEqual([0.91, 0.34, 0.08, 0.9]);
  expect(s.sample(new Vector3(0, -15, 0)).toArray()).toEqual([0,0,0,0]);
  field.dispose();
});
