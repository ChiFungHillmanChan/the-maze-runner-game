import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_SOLIDS, PINE_REACH, TREES, treeKind } from '../../src/core/baseLayout';
import { edgeBetween, neighbor, worldToCell } from '../../src/core/grid';
import { isYard } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { placeSpot } from '../../src/people/places';
import { SAP_ARMED, SITE_REACH, climbSite, sapSite } from '../../src/story/deepSites';
import { gateLines, insideGate } from '../../src/story/sites';

// The deep's two fixed places in the base (stage 10): Kit's route by the north gate and the sap root at the forest's edge.

/** How far (x, z) is from the nearest solid of the base. */
const clearance = (x: number, z: number): number =>
  Math.min(...BASE_SOLIDS.map((b) => Math.hypot(Math.max(b.minX - x, 0, x - b.maxX), Math.max(b.minZ - z, 0, z - b.maxZ))));

test("Kit's route is one cell east of the north gate's opening, 1.2 m into the yard, facing the wall", () => {
  const o = insideGate(gateLines()[0], 0), at = climbSite();
  expect(gateLines()[0].gate).toBe('N');
  expect(at.x).toBeCloseTo(o.x + CONFIG.CELL, 9);
  expect(at.x).toBeCloseTo(o.x + 4, 9);
  expect(at.z).toBeCloseTo(o.z + 1.2, 9);
  expect(at.yaw).toBe(0);
  expect(isYard(worldToCell(at.x, at.z))).toBe(true);
  expect(clearance(at.x, at.z)).toBeGreaterThanOrEqual(0.5);
});

test("the wall north of Kit's route stands by day in every world", () => {
  const at = climbSite(), cell = worldToCell(at.x, at.z), north = neighbor(cell, 'N');
  expect(north).toBeGreaterThanOrEqual(0);
  for (const seed of [1, 2, 3]) {
    const walls = wallsAt(createWorld(seed), { day: 1, phase: 'day', t: 60 }, { coreDoorOpen: false, gatesHeld: false });
    expect(walls[edgeBetween(cell, north)], `seed ${seed}`).not.toBe(0);
  }
});

/** How far (x, z) is from the tips of the nearest pine's boughs: under 0 is under them. A broadleaf's crown is overhead. */
const boughs = (x: number, z: number): number =>
  Math.min(...TREES.map((t, i) => (treeKind(i) === 'pine' ? Math.hypot(t.x - x, t.z - z) - PINE_REACH * t.r : Infinity)));

test("the sap root stands on the forest's edge in the open: clear of every trunk and every pine's boughs, and so is the 3 m you come to it from (BG-1)", () => {
  const edge = placeSpot('forestEdge', 0), at = sapSite();
  expect(clearance(at.x, at.z)).toBeGreaterThanOrEqual(0.5);
  // Where it stood, 2 m in among the trunks, the wood's own boughs hung over it and between it and the eye.
  expect(boughs(edge.x + Math.sin(edge.yaw) * 2, edge.z - Math.cos(edge.yaw) * 2)).toBeLessThan(0);
  // The root is 1.1 m across: all of it is out from under the boughs, with room to see it.
  expect(boughs(at.x, at.z)).toBeGreaterThanOrEqual(1);
  // It faces as the people at the forest's edge do, into the trees: you come to it from the open ground behind that.
  expect(at.yaw).toBe(edge.yaw);
  const back = { x: -Math.sin(at.yaw), z: Math.cos(at.yaw) };
  for (let d = 0; d <= 3 + 1e-9; d += 0.25) {
    expect(boughs(at.x + back.x * d, at.z + back.z * d), `${d} m back`).toBeGreaterThanOrEqual(0);
    expect(clearance(at.x + back.x * d, at.z + back.z * d), `${d} m back`).toBeGreaterThan(0);
  }
  // On the edge's own line, to one side of the spot, and the nearest such place to it: 'The root by the forest edge.'
  const along = { x: Math.cos(edge.yaw), z: Math.sin(edge.yaw) };
  const off = { x: at.x - edge.x, z: at.z - edge.z }, d = Math.hypot(off.x, off.z);
  expect(off.x * back.x + off.z * back.z).toBeCloseTo(0, 9);
  expect(d).toBeGreaterThanOrEqual(2 - 1e-9);
  expect(d).toBeLessThanOrEqual(8);
  for (let n = 2; n < d - 1e-9; n += 0.5) for (const side of [1, -1]) {
    expect(boughs(edge.x + along.x * side * n, edge.z + along.z * side * n), `${side * n} m along`).toBeLessThan(1);
  }
  expect(sapSite()).toEqual(at);
  expect(sapSite()).not.toBe(at); // a fresh copy
});

test('the reach and the armed time', () => {
  expect([SITE_REACH, SAP_ARMED]).toEqual([1.6, 15]);
});
