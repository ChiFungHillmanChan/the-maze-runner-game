import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_SOLIDS } from '../../src/core/baseLayout';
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

test('the sap root stands clear of every trunk, within 4 m of the forest edge, the same at every ask', () => {
  const edge = placeSpot('forestEdge', 0), at = sapSite();
  expect(clearance(at.x, at.z)).toBeGreaterThanOrEqual(0.5);
  const d = Math.hypot(at.x - edge.x, at.z - edge.z);
  expect(d).toBeGreaterThanOrEqual(2 - 1e-9);
  expect(d).toBeLessThanOrEqual(4);
  expect(sapSite()).toEqual(at);
  expect(sapSite()).not.toBe(at); // a fresh copy
});

test('the reach and the armed time', () => {
  expect([SITE_REACH, SAP_ARMED]).toEqual([1.6, 15]);
});
