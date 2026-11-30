import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { huskOf } from '../../src/people/husks';
import { GUN_BULLETS, GUN_RANGE, HUSK_R, aimAt, aimLabel, aimRay, type ShotTarget } from '../../src/story/gun';

const husk = (id: number, x: number, z: number, size: number): ShotTarget => ({ kind: 'husk', id, x, z, size });
const person = (id: 'mara' | 'cass', x: number, z: number): ShotTarget => ({ kind: 'person', id, x, z });

test('the gun holds twenty bullets and carries twenty metres', () => {
  expect([GUN_BULLETS, GUN_RANGE]).toEqual([20, 20]);
});

test('aimRay starts at the eye and points along the look', () => {
  const r = aimRay(1, 2, 0, 0);
  expect(r.y).toBe(CONFIG.PLAYER.eye);
  expect([r.x, r.z, r.dx, r.dy]).toEqual([1, 2, 0, 0]);
  expect(r.dz).toBeCloseTo(-1);
  const up = aimRay(0, 0, 0.7, 0.3, 1);
  expect(Math.hypot(up.dx, up.dy, up.dz)).toBeCloseTo(1);
  expect(up.y).toBe(1);
});

test('aimAt hits a Husk straight ahead, and misses beside it, over it, or out of range', () => {
  const r = aimRay(0, 0, 0, 0); // eye 1.7, facing -z
  const h = husk(4, 0, -10, 1);
  expect(aimAt(r, [h])).toBe(h);
  expect(aimAt(r, [husk(4, 0.4, -10, 1)])).toBeNull(); // 0.4 m off is past its 0.35 m
  expect(aimAt(aimRay(0, 0, 0, 0.05), [h])).toBeNull(); // the ray is over its 1.9 m there
  expect(aimAt(aimRay(0, 0, 0, -0.1), [h])).toBe(h);
  expect(aimAt(r, [husk(4, 0, -25, 1)])).toBeNull(); // past GUN_RANGE
  expect(aimAt(r, [husk(4, 0, -25, 1)], 30)).not.toBeNull();
});

test('aimAt takes the nearest: a person in front of a Husk is the one hit', () => {
  const r = aimRay(0, 0, 0, 0);
  const h = husk(4, 0, -10, 1), mara = person('mara', 0, -5);
  expect(aimAt(r, [h, mara])).toBe(mara);
  expect(aimAt(r, [mara, h])).toBe(mara);
  expect(aimAt(r, [])).toBeNull();
});

test('aimAt follows the yaw, and a Husk is as wide as its size', () => {
  const h = husk(7, 10, 0, 1);
  expect(aimAt(aimRay(0, 0, Math.PI / 2, 0), [h])).toBe(h); // turned to face +x
  expect(aimAt(aimRay(0, 0, 0, 0), [h])).toBeNull();
  // 0.355 m off: inside a size 1.02 Husk's 0.357 m, outside a size 1 Husk's 0.35 m. (The plan's 0.36 is past 0.357.)
  const big = husk(3, 0.355, -10, 1.02);
  expect(HUSK_R * 1.02).toBeCloseTo(0.357);
  expect(aimAt(aimRay(0, 0, 0, 0), [big])).toBe(big);
  expect(aimAt(aimRay(0, 0, 0, 0), [husk(3, 0.355, -10, 1)])).toBeNull();
});

test('aimLabel names whose Husk it is, or the person', () => {
  expect(huskOf('cass')).toBe(4);
  expect(aimLabel(husk(4, 0, 0, 1))).toBe("Cass's Husk");
  expect(aimLabel(husk(0, 0, 0, 1))).toBe('Your own Husk');
  expect(aimLabel(husk(20, 0, 0, 1))).toBe('A Husk');
  expect(aimLabel(person('mara', 0, 0))).toBe('Mara');
  expect(aimLabel(null)).toBe('');
});
