import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { MID } from '../../src/core/grid';
import { SECTORS } from '../../src/core/sectors';
import { LOOK_DEVICE } from '../../src/dev/look';
import near from '../../src/dev/mazeExhibits/near';
import nearivy from '../../src/dev/mazeExhibits/nearivy';
import { presetValues } from '../../src/render/gfx/settings';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';
import { NEAR_MESH, NearDetail } from '../../src/render/maze/nearDetail';
import { KIT_KINDS } from '../../src/render/maze/pure/kit';
import { fixtureLayout, zoneOf } from '../../src/render/maze/pure/layout';
import { stoneTint } from '../../src/render/maze/pure/shade';
import { disposeObjects } from '../../src/render/scene';
import { HIGH, LOW, drawCost, tell } from '../render/drawCost';

// The look page's near exhibits (stage 3 Task 8), built in Node: the mockup's corridor in its dressed walls, on the flags, and
// the near detail in it, all in the maze's own materials (Task 7's mazeMaterials, Task 6's cards). nearivy is the same
// corridor, looked at the climbing ivy across it.

const build = () => near.build({ values: presetValues('high', LOOK_DEVICE) });
const detailOf = (root: THREE.Object3D) => root.getObjectByName('nearDetail') as NearDetail;
const mat = (root: THREE.Object3D, k: (typeof KIT_KINDS)[number]) => (detailOf(root).getObjectByName(NEAR_MESH[k]) as THREE.Mesh).material as THREE.MeshStandardMaterial;

test('it stands at the mockup\'s close view of the wall\'s foot, in the corridor at z = -16', () => {
  expect(near.name).toBe('near');
  expect(near.eye).toEqual([0.75, 1.15, -14.6]);
  const [x, y, z] = near.target, [ex, ey, ez] = near.eye;
  // The mockup's yaw 0.74 and pitch -0.3: toward the west wall, down to its foot.
  const d = new THREE.Vector3(x - ex, y - ey, z - ez).normalize();
  expect(Math.atan2(-d.x, -d.z)).toBeCloseTo(0.74, 2);
  expect(Math.asin(d.y)).toBeCloseTo(-0.3, 2);
  expect(y).toBeLessThan(0.5);
  expect(Math.abs(ex)).toBeLessThan(CONFIG.CELL / 2 - CONFIG.WALL_T / 2);
});

test('it builds the fixture\'s 32 dressed walls in one draw, each in its zone\'s tint, the flags, and the near detail, canyon-aware', () => {
  const root = build(), walls = root.getObjectByName('near:walls') as THREE.InstancedMesh;
  expect(walls.isInstancedMesh).toBe(true);
  expect(walls.count).toBe(fixtureLayout().walls.length); expect(walls.count).toBe(32);
  expect((walls.geometry.index?.count ?? walls.geometry.getAttribute('position').count) / 3).toBe(36);
  const want = stoneTint(SECTORS[zoneOf(fixtureLayout().layout, MID, MID) - 1].wallColor, [0, 0, 0]), c = new THREE.Color();
  for (let i = 0; i < walls.count; i++) { walls.getColorAt(i, c); expect([c.r, c.g, c.b].map((v, k) => v - want[k]).every((v) => Math.abs(v) < 1e-6)).toBe(true); }
  expect(root.getObjectByName('near:floor')).toBeDefined();
  expect(root.getObjectByName('canyon')).toBeDefined(); // the canyon hears through its own child (F-4)
  const detail = detailOf(root);
  expect(detail).toBeInstanceOf(NearDetail);
  // Told the preset and the eye, as the page tells it: every kind draws at High; three at Low.
  tell(root, HIGH); detail.eye(near.eye[0], near.eye[2]);
  expect(drawCost(detail)).toEqual({ draws: 6, casting: 2, triangles: 316_540 });
  tell(root, LOW); detail.eye(near.eye[0], near.eye[2]);
  expect(drawCost(detail)).toEqual({ draws: 3, casting: 1, triangles: 12_528 });
  disposeObjects(root);
});

test('the near detail wears the maze\'s materials: the rock set, the ivy leaf and fern cards, cut out; the sheets are clear', () => {
  const root = build(), s = sessionSurfaces();
  expect(mat(root, 'rocks').map).toBe(s.set('mazerock').map);
  expect(mat(root, 'stones').map).toBe(s.set('mazerock').map);
  expect(mat(root, 'leaves').map).toBe(s.set('mazeivyleaf').map);
  expect(mat(root, 'plants').map).toBe(s.set('mazefern').map);
  for (const k of ['leaves', 'plants'] as const) { expect(mat(root, k).alphaTest, k).toBeGreaterThan(0); expect(mat(root, k).side, k).toBe(THREE.DoubleSide); }
  expect(mat(root, 'tufts').vertexColors).toBe(true);
  for (const k of ['rocks', 'stones', 'tufts', 'plants', 'leaves'] as const) expect(mat(root, k).customProgramCacheKey(), k).toMatch(/^mz:/);
  const mist = mat(root, 'mist') as unknown as THREE.MeshBasicMaterial;
  expect(mist).toBeInstanceOf(THREE.MeshBasicMaterial);
  expect(mist.transparent).toBe(true); expect(mist.opacity).toBe(0); expect(mist.depthWrite).toBe(false);
  disposeObjects(root);
});

test('nearivy is the same build, its eye across the corridor from the climbing ivy at z = -16, the curtain in front of it', () => {
  expect(nearivy.name).toBe('nearivy');
  expect(nearivy.build).toBe(near.build);
  const face = fixtureLayout().ivy.find((f) => !f.hanging && f.side === 'E')!;
  expect(face.slide).toBe(0.45);
  const [x, , z] = nearivy.target, [ex, , ez] = nearivy.eye;
  expect(x).toBeCloseTo(CONFIG.CELL / 2 - CONFIG.WALL_T / 2, 1); // on the east face
  expect(z).toBeGreaterThan(-16.5); expect(z).toBeLessThan(-14.6); // inside the curtain, about its slide
  expect(ex).toBeLessThan(0); expect(Math.hypot(x - ex, z - ez)).toBeLessThan(6);
});
