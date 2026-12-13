import * as THREE from 'three';
import { expect, test } from 'vitest';
import { archStones, menhir, patina, pedestal, statue } from '../../src/render/landmarkCarving';

test('the carving has sound triangles and normals, including the breaks and bevels', () => {
  const figure = statue();
  expect(figure.getAttribute('position').count / 3).toBeLessThan(2000);
  for (const geometry of [figure, archStones(), menhir(.8, 3, .55, -.12), pedestal(0, 1.35, 1.12, .8, 0x9a7a52)]) {
    const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal');
    expect(geometry.index).toBeNull();
    expect(n.count).toBe(p.count);
    const t = new THREE.Triangle(), flat = new THREE.Vector3(), normal = new THREE.Vector3();
    let minArea = Infinity, minAlignment = Infinity, maxError = 0;
    for (let i = 0; i < p.count; i += 3) {
      t.a.fromBufferAttribute(p, i);
      t.b.fromBufferAttribute(p, i + 1);
      t.c.fromBufferAttribute(p, i + 2);
      minArea = Math.min(minArea, t.getArea());
      t.getNormal(flat);
      for (let j = 0; j < 3; j++) {
        normal.fromBufferAttribute(n, i + j);
        minAlignment = Math.min(minAlignment, normal.dot(flat));
        maxError = Math.max(maxError, Math.abs(1 - normal.lengthSq()));
      }
    }
    expect(minArea).toBeGreaterThan(1e-6);
    expect(minAlignment).toBeGreaterThan(0);
    expect(maxError).toBeLessThan(1e-5);
  }
});

test('the fallen head rests on the paving and has recessed lids, brows and a projecting nose', () => {
  const mesh = new THREE.Mesh(statue());
  const p = mesh.geometry.getAttribute('position');
  const nose = new THREE.Vector3();
  let floor = Infinity;
  for (let i = 0; i < p.count; i++) {
    if (p.getX(i) < .5 || p.getY(i) > 1) continue;
    floor = Math.min(floor, p.getY(i));
    if (p.getZ(i) > nose.z) nose.fromBufferAttribute(p, i);
  }
  expect(floor).toBeCloseTo(0, 3);
  // Measure along the tilted face normal. Use the tip of the nose as the origin.
  const pose = new THREE.Euler(-.23, -.16, -.49);
  const depth = (x: number, y: number) => {
    const from = new THREE.Vector3(x, y, .35).applyEuler(pose).add(nose);
    const ray = new THREE.Raycaster(from, new THREE.Vector3(0, 0, -1).applyEuler(pose));
    return ray.intersectObject(mesh, false)[0].distance;
  };
  for (const x of [-.17, .17]) {
    expect(depth(x, 0) - depth(0, 0)).toBeGreaterThan(.11);
    expect(depth(x, .12) - depth(x, .22)).toBeGreaterThan(.05);
    expect(depth(x, .12) - depth(x, .14)).toBeGreaterThan(.01);
  }
});

test('the stone darkens at the foot without changing the carving or its normals', () => {
  const base = pedestal(0, 1.35, 1.12, .8, 0x9a7a52), reference = base.clone();
  patina(base);
  for (const key of ['position', 'normal']) {
    expect(base.getAttribute(key).array).toEqual(reference.getAttribute(key).array);
  }
  const p = base.getAttribute('position'), c = base.getAttribute('color'), original = reference.getAttribute('color');
  let baseGain = 0, rimGain = 0;
  for (let i = 0; i < p.count; i++) {
    const gain = c.getX(i) / original.getX(i);
    if (p.getY(i) === 0) baseGain = Math.max(baseGain, gain);
    if (p.getY(i) > 1) rimGain = Math.max(rimGain, gain);
  }
  expect(baseGain).toBeGreaterThan(0);
  expect(baseGain).toBeLessThan(.85);
  expect(rimGain).toBeGreaterThan(1);
});
