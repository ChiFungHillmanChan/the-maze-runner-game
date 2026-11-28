import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { DIRS } from '../../src/core/grid';
import { LOOK_DEVICE } from '../../src/dev/look';
import ivy from '../../src/dev/mazeExhibits/ivy';
import { presetValues } from '../../src/render/gfx/settings';
import { ivyReach } from '../../src/render/maze/farIvy';
import { fixtureLayout } from '../../src/render/maze/pure/layout';
import { drawCost } from '../render/drawCost';

// The maze look page's ivy exhibit (stage 3 Task 9), built in Node: the fixture's walls, its five ivied faces as curtains,
// and the mist sheets round the eye.

const build = (preset: 'high' | 'medium' | 'low') => {
  const root = ivy.build({ values: presetValues(preset, LOOK_DEVICE) }), meshes: THREE.Mesh[] = [];
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  return { root, named: (n: string) => meshes.find((m) => m.name === `ivy:${n}`) as THREE.InstancedMesh, meshes };
};

test('the mockup\'s corridor view: walls, flags, curtains and sheets, a draw each', () => {
  expect(ivy.name).toBe('ivy');
  expect(ivy.eye).toEqual([0.35, 1.7, 3.2]);
  const [x, y, z] = ivy.target;
  expect(z).toBeLessThan(-10); expect(y).toBeGreaterThan(ivy.eye[1]); expect(Math.abs(x - ivy.eye[0])).toBeLessThan(1); // down the corridor, up a little
  const { root, meshes } = build('high');
  expect(meshes.map((m) => m.name).sort()).toEqual(['ivy:curtains', 'ivy:floor', 'ivy:mist', 'ivy:walls']);
  expect(drawCost(root).draws).toBe(4);
});

test('each ivied face of the fixture is a curtain under its coping, or climbing from its foot, as far as its face reaches', () => {
  const { layout, ivy: faces } = fixtureLayout(), curtains = build('high').named('curtains'), m = new THREE.Matrix4();
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  expect(curtains.count).toBe(5);
  expect(curtains.castShadow).toBe(false);
  faces.forEach((f, i) => {
    curtains.getMatrixAt(i, m);
    m.decompose(p, q, s);
    const reach = ivyReach(f.cell * 4 + DIRS.indexOf(f.side), f.hanging, layout.seed);
    expect(s.x).toBeCloseTo(2.6 * f.scale, 5); expect(s.y).toBeCloseTo(reach, 5);
    // the card's top edge (y 0) and its foot (y −1) in the world: hanging from under the coping, or climbing from the floor
    const top = new THREE.Vector3(0, 0, 0).applyMatrix4(m), foot = new THREE.Vector3(0, -1, 0).applyMatrix4(m);
    if (f.hanging) { expect(top.y).toBeCloseTo(CONFIG.WALL_H - 0.38, 5); expect(foot.y).toBeCloseTo(CONFIG.WALL_H - 0.38 - reach, 4); }
    else { expect(top.y).toBeCloseTo(0, 5); expect(foot.y).toBeCloseTo(reach, 4); }
    // it faces into its cell
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(q), c = { N: [0, 1], S: [0, -1], E: [-1, 0], W: [1, 0] }[f.side];
    expect(n.x).toBeCloseTo(c[0], 5); expect(n.z).toBeCloseTo(c[1], 5);
  });
});

test('the sheets hang in the open cells round the eye, two a cell, as far out as Detail distance reaches; none at fx low', () => {
  const high = build('high').named('mist'), medium = build('medium').named('mist'), low = build('low').named('mist');
  expect(high.frustumCulled).toBe(false);
  expect(high.count).toBeGreaterThan(medium.count); expect(medium.count).toBeGreaterThan(0);
  expect(high.count % 2).toBe(0);
  expect(low.count).toBe(0); // Low draws the stone's own mist only: a count, the same program
  expect(low.material).toBeInstanceOf(THREE.ShaderMaterial); expect((low.material as THREE.Material).customProgramCacheKey()).toBe((high.material as THREE.Material).customProgramCacheKey());
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  for (let i = 0; i < high.count; i++) {
    high.getMatrixAt(i, m);
    m.decompose(p, q, s);
    expect(s.x).toBe(3); expect(s.y).toBeGreaterThanOrEqual(1.3); expect(s.y).toBeLessThanOrEqual(1.9);
    expect(p.y).toBeGreaterThanOrEqual(0.55); expect(p.y).toBeLessThanOrEqual(1.05);
    expect(Math.abs(p.z - ivy.eye[2])).toBeLessThan(3.5 * CONFIG.CELL); // within the far reach of the eye's cell
  }
});
