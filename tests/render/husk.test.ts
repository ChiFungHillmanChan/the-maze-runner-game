import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { cellIdx } from '../../src/core/grid';
import { newHusk } from '../../src/core/husk';
import { CATCH_LAG, CLOSE_RANGE, MAX_LAG, SINK_SECONDS, animateHusk, buildHuskMesh, lagLimit } from '../../src/render/husk';

afterEach(() => vi.restoreAllMocks());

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

test('the lag allowed shrinks from MAX_LAG at CLOSE_RANGE to CATCH_LAG at the catch distance', () => {
  expect(CLOSE_RANGE).toBe(4);
  expect(lagLimit(10)).toBe(MAX_LAG);
  expect(lagLimit(CLOSE_RANGE)).toBeCloseTo(MAX_LAG);
  expect(lagLimit(CONFIG.HUSK.catchDist)).toBeCloseTo(CATCH_LAG);
  expect(lagLimit(0)).toBeCloseTo(CATCH_LAG);
  expect(lagLimit(2.5)).toBeGreaterThan(CATCH_LAG);
  expect(lagLimit(2.5)).toBeLessThan(MAX_LAG);
  expect(CATCH_LAG).toBeLessThanOrEqual(0.15);
});

test('closing in at chase speed, the figure keeps up: at the catch it stands about a metre off, not 1.6', () => {
  const g = buildHuskMesh(), h = newHusk(0, cellIdx(15, 15));
  g.emerge(h);
  const dt = 1 / 60;
  for (let i = 0; i < 180; i++) animateHusk(g, h, dt); // out of the ground
  const player = { x: h.x + 8, z: h.z };
  h.heading = Math.PI / 2;
  while (player.x - h.x > CONFIG.HUSK.catchDist) {
    h.x += CONFIG.HUSK.chase * dt;
    animateHusk(g, h, dt, player);
    expect(h.x - g.position.x).toBeLessThanOrEqual(lagLimit(player.x - h.x) + CONFIG.HUSK.chase * dt + 1e-9);
  }
  expect(player.x - g.position.x).toBeLessThanOrEqual(CONFIG.HUSK.catchDist + CATCH_LAG + CONFIG.HUSK.chase * dt);
});

test('the arms swing the same over the same time at any frame rate', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const armAfter = (fps: number) => {
    const g = buildHuskMesh(), h = newHusk(0, cellIdx(15, 15));
    g.emerge(h);
    for (let i = 0; i < Math.round(0.1 * fps); i++) animateHusk(g, h, 1 / fps);
    return g.body.children[2].rotation.x;
  };
  const slow = armAfter(30), fast = armAfter(120);
  expect(slow).not.toBe(0);
  expect(fast).toBeCloseTo(slow, 2);
});
