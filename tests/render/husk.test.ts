import * as THREE from 'three';
import { expect, test } from 'vitest';
import { cellIdx } from '../../src/core/grid';
import { newHusk } from '../../src/core/husk';
import { MAX_LAG, SINK_SECONDS, animateHusk, buildHuskMesh } from '../../src/render/husk';

const box = (o: THREE.Object3D) => {
  o.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(o, true);
};

test('a Husk is a 2.6 m figure with a small glowing core light', () => {
  const g = buildHuskMesh();
  const b = box(g.body);
  expect(b.max.y).toBeCloseTo(2.6, 1);
  expect(b.min.y).toBeGreaterThanOrEqual(-0.01);
  expect(b.max.x - b.min.x).toBeLessThan(1.2); // thin
  const lights: THREE.PointLight[] = [];
  g.traverse((o) => { if (o instanceof THREE.PointLight) lights.push(o); });
  expect(lights).toHaveLength(1);
  expect(lights[0].distance).toBe(6);
  expect(lights[0].castShadow).toBe(false);
});

test('Husks share geometry and materials', () => {
  const meshes = (g: THREE.Object3D) => {
    const out: THREE.Mesh[] = [];
    g.traverse((o) => { if (o instanceof THREE.Mesh) out.push(o); });
    return out;
  };
  const a = meshes(buildHuskMesh()), b = meshes(buildHuskMesh());
  expect(a.length).toBe(b.length);
  a.forEach((m, i) => {
    expect(m.geometry).toBe(b[i].geometry);
    expect(m.material).toBe(b[i].material);
  });
});

test('the figure follows its Husk in stop-start bursts, never far behind', () => {
  const g = buildHuskMesh(), h = newHusk(0, cellIdx(15, 15));
  g.emerge(h);
  const dt = 1 / 60;
  let still = 0, fast = 0;
  for (let i = 0; i < 360; i++) {
    h.x += 2.5 * dt; // patrol speed, due east
    h.heading = Math.PI / 2;
    const x0 = g.position.x;
    animateHusk(g, h, dt);
    const moved = g.position.x - x0;
    if (moved === 0) still++;
    if (moved > 2.5 * dt * 1.5) fast++;
    expect(h.x - g.position.x).toBeLessThanOrEqual(MAX_LAG + 2.5 * dt + 1e-9);
  }
  expect(still).toBeGreaterThan(60);
  expect(fast).toBeGreaterThan(30);
});

test('it rises out of the ground when it emerges and sinks back over 2 s', () => {
  const g = buildHuskMesh(), h = newHusk(0, cellIdx(15, 15));
  g.emerge(h);
  expect(box(g.body).max.y).toBeLessThanOrEqual(0.01);
  for (let i = 0; i < 180; i++) animateHusk(g, h, 1 / 60);
  expect(box(g.body).max.y).toBeCloseTo(2.6, 1);
  expect(g.light.intensity).toBeGreaterThan(0);
  g.sink();
  for (let t = 0; t < SINK_SECONDS - 0.1; t += 0.1) animateHusk(g, h, 0.1);
  expect(g.sunk).toBe(false);
  animateHusk(g, h, 0.2);
  expect(g.sunk).toBe(true);
  expect(box(g.body).max.y).toBeLessThanOrEqual(0.01);
  expect(g.light.intensity).toBe(0);
});
