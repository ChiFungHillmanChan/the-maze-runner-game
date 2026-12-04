import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { N, cellCenter } from '../../../src/core/grid';
import { createWorld } from '../../../src/core/world';
import { spawnHusks } from '../../../src/game/nightFlow';
import { CAST } from '../../../src/people/cast';
import { huskHomes } from '../../../src/people/husks';
import { createBeyond } from '../../../src/render/beyond';
import { SLOPE_SET, slopeKey, slopeMaterial } from '../../../src/render/cutscene/slopeLook';
import { flatGain, PROJECT_UV_KEY, projectedUv } from '../../../src/render/gfx/projectUv';
import { sessionSurfaces } from '../../../src/render/gfx/surfaces';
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
      const c = cellCenter(huskHomes(w)[h.id]);
      expect([h.x, h.z], `seed ${seed}, husk ${h.id}`).toEqual([c.x, c.z]); // core/husk.ts:75–77
      expect(Math.max(Math.abs(h.x), Math.abs(h.z))).toBeLessThan(edge);
      expect('y' in h).toBe(false); // a Husk has no height, nor has the herd's figure (herd.ts:47–64): it stands on y = 0
    }
    b.dispose();
  }
  // The ending's cast and crowd are people (Mara and Rook at the door since stage 6's re-cut), outside the herd's cull.
  const people = new Set<string>(CAST.map((d) => d.id));
  expect(ACT34_SCENES.ending!.cast.filter((c) => !people.has(c.who))).toEqual([]);
});

test('the slope\'s material: meadow, projected from above, faces up as the slope does, its palette kept', () => {
  expect(SLOPE_SET).toBe('meadow'); // short grass without blades (turf, the mockup's soil under its blades, read as mud and flecks)
  const m = slopeMaterial(0xf2d6b8);
  expect(m.map).toBe(sessionSurfaces().set(SLOPE_SET).map);
  expect(m.normalMap).toBe(sessionSurfaces().set(SLOPE_SET).normalMap);
  // Projected, with the haze its far ground ends in (BG-4): a key of its own, and another for another haze.
  expect(m.customProgramCacheKey()).toBe(slopeKey(0xf2d6b8));
  expect(slopeKey(0xf2d6b8)).toBe(`${PROJECT_UV_KEY}:haze:f2d6b8`);
  expect(slopeMaterial(0x102030).customProgramCacheKey()).toBe(`${PROJECT_UV_KEY}:haze:102030`);
  expect(slopeMaterial(0xf2d6b8).onBeforeCompile).toBe(m.onBeforeCompile); // one patch a haze, made once
  expect(m.side).toBe(THREE.FrontSide);
  expect(m.vertexColors).toBe(true); // Q5: the slope's own colours stay under the meadow
  expect(m.color.equals(flatGain(SLOPE_SET))).toBe(true);
});

test('on the slope, the projection is the top face\'s: u along the wall, v back toward the door, in metres', () => {
  const out: [number, number] = [0, 0];
  expect(projectedUv(12, -3.4, 40, 0.05, 0.99, -0.1, out)).toEqual([12, -40]);
});
