import * as THREE from 'three';
import { expect, test } from 'vitest';
import { LOOK_DEVICE } from '../../src/dev/look';
import { awareIn } from '../../src/render/gfx/aware';
import { presetValues } from '../../src/render/gfx/settings';
import { CHIP_LIFE, CHIP_POOL, CHIP_REST, Debris, chipHeight } from '../../src/render/debris';

const toLow = (d: Debris): void => {
  for (const a of awareIn(d.mesh)) a.graphics?.(presetValues('low', LOOK_DEVICE));
};

/** The y of every alive chip's matrix. */
const heights = (d: Debris): number[] => {
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  const out: number[] = [];
  for (let i = 0; i < d.mesh.count; i++) {
    d.mesh.getMatrixAt(i, m);
    m.decompose(p, q, s);
    out.push(p.y);
  }
  return out;
};

test('chipHeight: a parabola, never below CHIP_REST', () => {
  expect(chipHeight(1, 2, 0)).toBe(1);
  expect(Math.abs(chipHeight(1, 2, 0.1) - 1.151)).toBeLessThan(1e-9);
  expect(chipHeight(0.5, 2, 2)).toBe(CHIP_REST);
});

test('a new Debris: hidden with count 0, no shadow, its colour buffer there from the start', () => {
  const d = new Debris();
  expect(d.mesh.name).toBe('breakDebris');
  expect(d.mesh.count).toBe(0);
  expect(d.mesh.visible).toBe(false);
  expect(d.mesh.castShadow).toBe(false);
  expect(d.mesh.receiveShadow).toBe(false);
  expect(d.mesh.frustumCulled).toBe(false);
  expect(d.mesh.instanceColor).not.toBeNull();
  expect(d.alive).toBe(0);
  expect(awareIn(d.mesh).length).toBeGreaterThan(0);
});

test('the mesh is drawn only while a chip is alive (RN-10): hidden with none, so a frame binds nothing for it', () => {
  const d = new Debris();
  d.update(0.1); // nothing alive: still hidden
  expect(d.mesh.visible).toBe(false);
  expect(d.burst(0, 1, 0, 0)).toBe(0); // a burst of none shows nothing
  expect(d.mesh.visible).toBe(false);
  d.burst(0, 1, 0, 4);
  expect([d.mesh.visible, d.mesh.count]).toEqual([true, 4]);
  d.update(CHIP_LIFE / 2);
  expect(d.mesh.visible).toBe(true);
  d.update(CHIP_LIFE); // the last chip dies
  expect([d.mesh.visible, d.mesh.count, d.alive]).toEqual([false, 0, 0]);
  d.burst(1, 1, 1, 2); // and it is back with the next burst
  expect([d.mesh.visible, d.mesh.count]).toEqual([true, 2]);
  d.dispose();
  expect(d.mesh.visible).toBe(false);
});

test("at fx 'high' a burst throws all it asks, never past the pool", () => {
  const d = new Debris();
  expect(d.burst(0, 1, 0, 16)).toBe(16);
  expect(d.alive).toBe(16);
  expect(d.mesh.count).toBe(16);
  const e = new Debris();
  for (let i = 0; i < 3; i++) e.burst(0, 1, 0, 20);
  expect(e.alive).toBe(CHIP_POOL);
  expect(e.mesh.count).toBe(48);
  expect(e.burst(0, 1, 0, 5)).toBe(0);
});

test("at fx 'low' a burst throws 35%, rounded up (Review Focus 1)", () => {
  const d = new Debris();
  toLow(d);
  expect(d.burst(0, 1, 0, 16)).toBe(6);
  expect(d.burst(0, 1, 0, 2)).toBe(1);
  expect(d.burst(0, 1, 0, 10, true)).toBe(4);
  expect(d.alive).toBe(11);
});

test('the chips die at CHIP_LIFE', () => {
  const d = new Debris();
  d.burst(0, 1, 0, 16);
  d.update(0.5);
  d.burst(2, 1, 2, 10, true); // a younger burst, mixed in the pool
  expect(d.alive).toBe(26);
  for (let t = 0; t < CHIP_LIFE + 0.1 - 0.5; t += 0.05) d.update(0.05);
  expect(d.alive).toBe(10); // the first burst is gone, the second still flies
  for (let t = 0; t < 0.6; t += 0.05) d.update(0.05);
  expect(d.alive).toBe(0);
  expect(d.mesh.count).toBe(0);
});

test('no chip is ever below CHIP_REST', () => {
  const d = new Debris();
  d.burst(0, 0.05, 0, 20);
  d.burst(1, 1.2, -1, 20, true);
  for (let t = 0; t < CHIP_LIFE + 0.1; t += 0.05) {
    for (const y of heights(d)) expect(y).toBeGreaterThanOrEqual(CHIP_REST - 1e-6);
    d.update(0.05);
  }
});

test('the same bursts make the same chips every run', () => {
  const a = new Debris(), b = new Debris();
  for (const d of [a, b]) {
    d.burst(0, 1, 0, 16);
    d.update(0.3);
    d.burst(3, 0.5, -2, 10, true);
    d.update(0.2);
  }
  expect(a.alive).toBe(b.alive);
  expect(Array.from(a.mesh.instanceMatrix.array.slice(0, a.alive * 16))).toEqual(Array.from(b.mesh.instanceMatrix.array.slice(0, b.alive * 16)));
  a.dispose();
  b.dispose();
});
