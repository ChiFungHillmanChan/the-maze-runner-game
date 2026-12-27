import * as THREE from 'three';
import { expect, test } from 'vitest';
import { ARROW, ChalkTrailView, MAX_ARROWS } from '../../src/render/chalkTrail';
import type { Chalk } from '../../src/story/lostName';

// Kit's chalk on the floor (render/chalkTrail).

const chalk = (n: number): Chalk => ({ cells: [], arrows: Array.from({ length: n }, (_, i) => ({ x: 4 * i, z: 2, yaw: Math.PI / 2 })), ring: { x: 9, z: 8 } });

test('arrows lie on the floor and point along their yaw; none shown with no chalk; its room is made at once', () => {
  const scene = new THREE.Group(), v = new ChalkTrailView(scene, null);
  const arrows = v.group.children[0] as THREE.InstancedMesh, ring = v.group.children[1];
  expect(v.group.visible).toBe(false);
  expect(arrows.instanceMatrix.count).toBe(MAX_ARROWS);
  v.update(chalk(3), 0.5);
  expect([v.group.visible, arrows.count]).toEqual([true, 3]);
  const m = new THREE.Matrix4();
  arrows.getMatrixAt(2, m);
  const tip = new THREE.Vector3(0, 0, -ARROW.long / 2).applyMatrix4(m); // the drawing's top is its geometry's north
  expect(tip.x).toBeCloseTo(8 + ARROW.long / 2);
  expect(tip.z).toBeCloseTo(2);
  expect(tip.y).toBeGreaterThan(0);
  expect(tip.y).toBeLessThan(0.05);
  expect([ring.position.x, ring.position.z]).toEqual([9, 8]);
  expect((arrows.material as THREE.MeshBasicMaterial).color.r).toBeCloseTo(0.5);
  v.update(chalk(MAX_ARROWS + 5), 1);
  expect(arrows.count).toBe(MAX_ARROWS);
  v.update(null, 1);
  expect(v.group.visible).toBe(false);
  v.dispose();
  expect(scene.children).toEqual([]);
});
