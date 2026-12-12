import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { WallBox } from '../../src/core/wallBoxes';
import { BACK_MARGIN, castLantern, holdBack, type LanternHeld } from '../../src/game/lanternClear';

// The lantern held back from the wall you face (fix/lantern-near-wall): a step from a wall at night, lantern lit, the
// screen went white, its inverse-square falloff giving the wall ~70 times the light it takes at 3 m.

const NEAR = CONFIG.LANTERN_NEAR;
/** A maze wall along x, its south face at z = 0 (it stands from z = -0.6 to 0); you face it looking north (-z). */
const AHEAD: WallBox = { minX: -2, maxX: 2, minZ: -0.6, maxZ: 0, line: 'x', moving: false };
/** The corridor's sides, 3.4 m apart (CONFIG.CELL less a wall): faces at x = ±1.7, running south from the wall ahead. */
const WEST: WallBox = { minX: -2.3, maxX: -1.7, minZ: 0, maxZ: 12, line: 'z', moving: false };
const EAST: WallBox = { minX: 1.7, maxX: 2.3, minZ: 0, maxZ: 12, line: 'z', moving: false };
const CORRIDOR = [AHEAD, WEST, EAST];
const out = (): LanternHeld => ({ x: NaN, y: NaN, z: NaN, scale: NaN });
const north = [0, -1] as const;
/** The light on the wall ahead, as a share of what it takes from NEAR: strength over distance squared (decay 2). */
const onWall = (h: LanternHeld): number => (h.scale / h.z ** 2) * NEAR ** 2;

test('LANTERN_NEAR is far enough that the wall ahead takes no more than the light it takes ~2-3 m off (was ~70x the 3 m light at 0.35 m)', () => {
  expect(NEAR).toBeGreaterThanOrEqual(2);
  expect((3 / 0.35) ** 2).toBeGreaterThan(70);
});

test('half a metre from the wall you face (the lantern 0.35 m from it): the light slides back to LANTERN_NEAR, at full strength', () => {
  const at = { x: 0.25, y: 1.35, z: 0.35 };
  const h = holdBack(at, ...north, CORRIDOR, NEAR, out());
  expect(h).toEqual({ x: 0.25, y: 1.35, z: expect.closeTo(NEAR, 9), scale: 1 });
  expect(at).toEqual({ x: 0.25, y: 1.35, z: 0.35 }); // its input untouched
});

test('at normal range nothing changes, to the bit: no wall within LANTERN_NEAR ahead, or the walls only beside you', () => {
  for (const z of [NEAR, NEAR + 0.01, 3, 6]) {
    expect(holdBack({ x: 0.25, y: 1, z }, ...north, CORRIDOR, NEAR, out())).toEqual({ x: 0.25, y: 1, z, scale: 1 });
  }
  // Walking down the corridor (facing south, away from the wall), its sides 1.45 m from the hand: as before.
  expect(holdBack({ x: 0.25, y: 1, z: 0.35 }, 0, 1, CORRIDOR, NEAR, out())).toEqual({ x: 0.25, y: 1, z: 0.35, scale: 1 });
  // Facing the side wall along its length: only what is ahead counts.
  expect(holdBack({ x: 1.45, y: 1, z: 6 }, ...north, CORRIDOR, NEAR, out())).toEqual({ x: 1.45, y: 1, z: 6, scale: 1 });
  expect(holdBack({ x: 9, y: 1, z: 9 }, ...north, [], NEAR, out())).toEqual({ x: 9, y: 1, z: 9, scale: 1 }); // no walls near
});

test('a dead end too short to step back from: the light stops short of the wall behind, and what it lacks comes off its strength', () => {
  const behind: WallBox = { minX: -2, maxX: 2, minZ: 1.2, maxZ: 1.8, line: 'x', moving: false }; // 1.2 m deep
  const h = holdBack({ x: 0, y: 1.35, z: 0.35 }, ...north, [AHEAD, behind], NEAR, out());
  expect(h.z).toBeCloseTo(1.2 - BACK_MARGIN, 9);
  expect(h.scale).toBeCloseTo(((1.2 - BACK_MARGIN) / NEAR) ** 2, 9);
  expect(onWall(h)).toBeCloseTo(1, 9); // the wall ahead lit exactly as from NEAR
});

test('whatever the distance, the wall ahead never takes more light than from LANTERN_NEAR; from further, the same as before', () => {
  const behind: WallBox = { minX: -2, maxX: 2, minZ: 2, maxZ: 2.6, line: 'x', moving: false };
  for (const [walls, depth] of [[CORRIDOR, 12], [[AHEAD, behind], 2]] as const) {
    for (let z = 0.05; z < depth - 0.05; z += 0.05) {
      const h = holdBack({ x: 0, y: 1, z }, ...north, walls, NEAR, out());
      expect(onWall(h)).toBeLessThanOrEqual(1 + 1e-9);
      if (z >= NEAR) expect(h).toEqual({ x: 0, y: 1, z, scale: 1 });
    }
  }
});

test("climbing the wall's face, the light stands out in the corridor; on the top of the walls, it is where it is", () => {
  expect(holdBack({ x: 0, y: 14, z: 0.1 }, ...north, CORRIDOR, NEAR, out())).toEqual({ x: 0, y: 14, z: expect.closeTo(NEAR, 9), scale: 1 });
  const top = { x: 0, y: CONFIG.WALL_H + 1, z: -0.3 };
  expect(holdBack(top, ...north, CORRIDOR, NEAR, out())).toEqual({ ...top, scale: 1 });
});

test("a walk-in house's furniture, low, is passed over", () => {
  const table: WallBox = { minX: -0.5, maxX: 0.5, minZ: -0.5, maxZ: 0, line: 'x', moving: false, furniture: true };
  expect(holdBack({ x: 0, y: 1.2, z: 0.4 }, ...north, [table], NEAR, out())).toEqual({ x: 0, y: 1.2, z: 0.4, scale: 1 });
});

test('a shielded third-person lamp casts its pool forward, preserving clearance as a wall approaches', () => {
  const hand = { x: 0.28, y: 1.2, z: 7 };
  const lit = castLantern(hand, ...north, CORRIDOR, out());
  expect(hand.z - lit.z).toBeGreaterThan(1);
  expect(lit.scale).toBeLessThan(0.7);
  expect(lit.y).toBeLessThan(hand.y);
  expect(castLantern({ ...hand, z: 2.9 }, ...north, CORRIDOR, out()).z).toBe(2.9);
  for (let z = 0.2; z < 6; z += 0.05) {
    const h = castLantern({ ...hand, z }, ...north, CORRIDOR, out());
    expect(onWall(h)).toBeLessThanOrEqual(1 + 1e-8);
    expect(h.z).toBeGreaterThan(0);
  }
});
