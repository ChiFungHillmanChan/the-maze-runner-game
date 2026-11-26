import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { CELL_COUNT, cellCenter, cellIdx } from '../../src/core/grid';
import { BEDROLL_ANCHOR, CAMPFIRE, YARD_CRATES } from '../../src/core/placements';
import { isYard } from '../../src/core/sectors';

/** How far a Husk's body reaches from the line it walks (its limbs trail about this far; there is no config for it). */
const HUSK_REACH = 0.5;

/** Shortest distance from the point (px, pz) to the segment a-b. */
function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

/** Shortest distance from the campfire's solid square to the segment a-b (0 when they touch). */
function fireToSegment(ax: number, az: number, bx: number, bz: number): number {
  const { x, z, half } = CAMPFIRE;
  // The square is convex and so is the segment: sample the segment, and the nearest point of the square to each sample.
  let best = Infinity;
  for (let i = 0; i <= 200; i++) {
    const px = ax + ((bx - ax) * i) / 200, pz = az + ((bz - az) * i) / 200;
    best = Math.min(best, Math.hypot(px - Math.min(Math.max(px, x - half), x + half), pz - Math.min(Math.max(pz, z - half), z + half)));
  }
  return best;
}

describe('the Yard campfire (Husks ignore props)', () => {
  test('its box clears every cell-centre line of the Yard by a Husk body', () => {
    let lines = 0;
    for (let c = 0; c < CELL_COUNT; c++) {
      if (!isYard(c)) continue;
      const a = cellCenter(c);
      for (const n of [c + 1, c + CONFIG.GRID]) {
        if (n >= CELL_COUNT || !isYard(n) || (n === c + 1 && n % CONFIG.GRID === 0)) continue;
        const b = cellCenter(n);
        lines++;
        expect(fireToSegment(a.x, a.z, b.x, b.z)).toBeGreaterThan(HUSK_REACH);
      }
    }
    const side = CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1;
    expect(lines).toBe(2 * side * (side - 1)); // the whole Yard was walked
  });

  test('it stands inside the Yard and clear of the bedroll, the crates and the spawn point', () => {
    const edge = (CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1) / 2 * CONFIG.CELL;
    expect(Math.abs(CAMPFIRE.x) + CAMPFIRE.half).toBeLessThan(edge);
    expect(Math.abs(CAMPFIRE.z) + CAMPFIRE.half).toBeLessThan(edge);
    const gap = (x: number, z: number) => Math.hypot(
      Math.max(0, Math.abs(x - CAMPFIRE.x) - CAMPFIRE.half), Math.max(0, Math.abs(z - CAMPFIRE.z) - CAMPFIRE.half));
    expect(gap(0, 0)).toBeGreaterThan(CONFIG.PLAYER.radius);
    expect(gap(BEDROLL_ANCHOR.x, BEDROLL_ANCHOR.z)).toBeGreaterThan(CONFIG.PLAYER.radius);
    const mid = (CONFIG.YARD_MIN + CONFIG.YARD_MAX) / 2; // the spawn point (0, 0) is the Yard's centre
    expect(cellCenter(cellIdx(mid, mid))).toEqual({ x: 0, z: 0 });
    for (const k of YARD_CRATES) expect(gap(k.x, k.z)).toBeGreaterThan(k.size / 2 * Math.SQRT2 + 0.2);
  });
});
