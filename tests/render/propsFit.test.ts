import * as THREE from 'three';
import { expect, test } from 'vitest';
import { fitModel, surfaceAt } from '../../src/render/propsFit';

// How a props-file model fills the box a layout gives it (render/propsFit): the rooms' furniture and the serving table.

/** A table: a 2 × 1 top, 0.1 thick, at 0.7 (its top face at 0.8), over one thin leg. */
function table(): THREE.BufferGeometry {
  const top = new THREE.BoxGeometry(2, 0.1, 1).translate(0, 0.75, 0).toNonIndexed();
  const leg = new THREE.BoxGeometry(0.1, 0.7, 0.1).translate(0, 0.35, 0).toNonIndexed();
  const pos = [...top.getAttribute('position').array, ...leg.getAttribute('position').array];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}
const box = (g: THREE.BufferGeometry): THREE.Box3 => (g.computeBoundingBox(), g.boundingBox!);

test('surfaceAt finds a table\'s top, not its height when something stands above it', () => {
  expect(surfaceAt(table())).toBeCloseTo(0.81, 1);
});

test('surface: its x and z to the box, its top at the box\'s height; footprint keeps its height by their mean', () => {
  const s = box(fitModel(table(), [2.4, 0.8, 0.78], 'surface'));
  expect(s.max.x - s.min.x).toBeCloseTo(2.4, 5);
  expect(s.max.z - s.min.z).toBeCloseTo(0.8, 5);
  expect(s.min.y).toBeCloseTo(0, 5);
  expect(surfaceAt(fitModel(table(), [2.4, 0.8, 0.78], 'surface'))).toBeCloseTo(0.78, 1);
  const f = box(fitModel(table(), [4, 0.25, 9], 'footprint'));
  expect(f.max.y - f.min.y).toBeCloseTo(0.8 * Math.sqrt(2 * 0.25), 5);
});

test('wall: one scale by width and height, its back on the box\'s back; hang: its top at the box\'s top; uniform: inside the box', () => {
  const w = box(fitModel(table(), [1, 5, 5], 'wall'));
  expect(w.max.x - w.min.x).toBeCloseTo(1, 5);
  expect(w.min.z).toBeCloseTo(-2.5, 5);
  const h = box(fitModel(table(), [1, 1, 2], 'hang'));
  expect(h.max.y).toBeCloseTo(2, 5);
  const u = box(fitModel(table(), [1, 1, 1], 'uniform'));
  expect(u.max.x - u.min.x).toBeLessThanOrEqual(1 + 1e-6);
  expect(u.max.z - u.min.z).toBeLessThanOrEqual(1 + 1e-6);
  expect(u.max.y - u.min.y).toBeLessThanOrEqual(1 + 1e-6);
  expect((u.min.x + u.max.x) / 2).toBeCloseTo(0, 5);
});
