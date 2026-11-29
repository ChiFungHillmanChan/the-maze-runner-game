import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { N, cellCenter } from '../../../src/core/grid';
import { createWorld } from '../../../src/core/world';
import { spawnHusks } from '../../../src/game/nightFlow';
import { createBeyond } from '../../../src/render/beyond';
import { ACT34_SCENES } from '../../../src/story/scenes/act34';

test('B8: the slope lies outside the grid and every Husk stands on a grid cell at y = 0 (spill counts the eye over y = 0: herd.ts:362–365)', () => {
  const edge = (N / 2) * CONFIG.CELL; // the grid's outer edge, from its middle (grid.ts:60 and 74)
  for (const seed of [1, 7, 42, 2026]) {
    const w = createWorld(seed), b = createBeyond(w.exit);
    b.group.updateMatrixWorld(true);
    const slope = b.group.getObjectByName('slope') as THREE.Mesh, pos = slope.geometry.getAttribute('position'), v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(slope.matrixWorld);
      expect(Math.max(Math.abs(v.x), Math.abs(v.z)), `seed ${seed}, vertex ${i}`).toBeGreaterThanOrEqual(edge - 1e-6);
    }
    for (const h of spawnHusks(w, 1)) {
      const c = cellCenter(w.burrows[h.id]);
      expect([h.x, h.z], `seed ${seed}, husk ${h.id}`).toEqual([c.x, c.z]); // core/husk.ts:75–77
      expect(Math.max(Math.abs(h.x), Math.abs(h.z))).toBeLessThan(edge);
      expect('y' in h).toBe(false); // a Husk has no height, nor has the herd's figure (herd.ts:47–64): it stands on y = 0
    }
    b.dispose();
  }
  expect(ACT34_SCENES.ending!.cast).toEqual([]); // the ending's crowd are people, outside the herd's cull (act34.ts:255)
});
