import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { LOOK_DEVICE } from '../../src/dev/look';
import near from '../../src/dev/mazeExhibits/near';
import { presetValues } from '../../src/render/gfx/settings';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';
import { NEAR_MESH, NearDetail } from '../../src/render/maze/nearDetail';
import { KIT_KINDS } from '../../src/render/maze/pure/kit';
import { fixtureLayout } from '../../src/render/maze/pure/layout';
import { disposeObjects } from '../../src/render/scene';
import { HIGH, LOW, drawCost, tell } from '../render/drawCost';

// The look page's near exhibit (stage 3 Task 8), built in Node: the mockup's corridor in dressed grey walls, and the near
// detail in it, its leaves on Task 6's ivy leaf card, the rest in stand-ins until Task 7's sets.

const build = () => near.build({ values: presetValues('high', LOOK_DEVICE) });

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

test('it builds the fixture\'s 32 dressed walls, a floor and the near detail on the fixture', () => {
  const root = build(), walls = root.children.filter((c) => c.name.startsWith('near:wall'));
  expect(walls).toHaveLength(fixtureLayout().walls.length);
  expect(walls).toHaveLength(32);
  for (const w of walls) expect(((w as THREE.Mesh).geometry.index?.count ?? (w as THREE.Mesh).geometry.getAttribute('position').count) / 3).toBe(36);
  expect(root.getObjectByName('near:floor')).toBeDefined();
  const detail = root.getObjectByName('nearDetail');
  expect(detail).toBeInstanceOf(NearDetail);
  // Told the preset and the eye, as the page tells it: every kind draws at High; three at Low.
  tell(root, HIGH); (detail as NearDetail).eye(near.eye[0], near.eye[2]);
  expect(drawCost(detail!)).toEqual({ draws: 6, casting: 2, triangles: 316_540 });
  tell(root, LOW); (detail as NearDetail).eye(near.eye[0], near.eye[2]);
  expect(drawCost(detail!)).toEqual({ draws: 3, casting: 1, triangles: 12_528 });
  disposeObjects(root);
});

test('the leaves wear the ivy leaf card, cut out; the sheets are clear; the rest stand in', () => {
  const root = build(), detail = root.getObjectByName('nearDetail')!;
  const mat = (k: (typeof KIT_KINDS)[number]) => (detail.getObjectByName(NEAR_MESH[k]) as THREE.Mesh).material as THREE.MeshStandardMaterial;
  expect(mat('leaves').map).toBe(sessionSurfaces().set('mazeivyleaf').map);
  expect(mat('leaves').alphaTest).toBeGreaterThan(0);
  expect(mat('leaves').side).toBe(THREE.DoubleSide);
  const mist = mat('mist') as unknown as THREE.MeshBasicMaterial;
  expect(mist).toBeInstanceOf(THREE.MeshBasicMaterial);
  expect(mist.transparent).toBe(true); expect(mist.opacity).toBe(0); expect(mist.depthWrite).toBe(false);
  expect(mat('tufts').vertexColors).toBe(true);
  expect(mat('plants').alphaMap ?? mat('plants').map).toBeInstanceOf(THREE.DataTexture);
  for (const k of KIT_KINDS) expect(mat(k), k).toBeDefined();
  disposeObjects(root);
});
