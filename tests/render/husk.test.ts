import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { YARD_CENTRE } from '../../src/core/grid';
import { newHusk } from '../../src/core/husk';
import { HUSK_POOL } from '../../src/game/nightFlow';
import {
  CATCH_LAG, CLOSE_RANGE, CORE_LIGHT, CORE_RANGE, HuskMesh, HuskPool, MAX_LAG, SINK_SECONDS, animateHusk, buildHuskMesh, lagLimit,
  nearestLit,
} from '../../src/render/husk';

afterEach(() => vi.restoreAllMocks());

const box = (o: THREE.Object3D) => {
  o.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(o, true);
};

/** Every point light under `o`. */
const pointLights = (o: THREE.Object3D) => {
  const out: THREE.PointLight[] = [];
  o.traverse((c) => { if ((c as THREE.PointLight).isPointLight) out.push(c as THREE.PointLight); });
  return out;
};

test('a Husk is a 2.6 m figure with a glowing core, and no light of its own', () => {
  const g = buildHuskMesh();
  const b = box(g.body);
  expect(b.max.y).toBeCloseTo(2.6, 1);
  expect(b.min.y).toBeGreaterThanOrEqual(-0.01);
  expect(b.max.x - b.min.x).toBeLessThan(1.2); // thin
  expect(pointLights(g)).toEqual([]);
  const glowing: THREE.Mesh[] = [];
  g.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (m?.emissiveIntensity && m.emissive.getHex() !== 0) glowing.push(o as THREE.Mesh);
  });
  expect(glowing).toHaveLength(1); // the core
});

test('the pooled Husk lights: HUSKS.lights of them, small, never casting shadows, however big the pool', () => {
  expect(CONFIG.HUSKS.lights).toBe(6);
  for (const size of [1, 10, HUSK_POOL]) {
    const scene = new THREE.Scene();
    scene.add(new THREE.PointLight(0xffffff, 1, 10)); // the scene's own light, as the lantern is
    new HuskPool(scene, size);
    const lights = pointLights(scene);
    expect(lights).toHaveLength(CONFIG.HUSKS.lights + 1);
    for (const l of lights.slice(1)) {
      expect(l.distance).toBe(CORE_RANGE);
      expect(l.castShadow).toBe(false);
      expect(l.intensity).toBe(0);
    }
  }
});

test('nearestLit: the n lit figures nearest the player, nearest first, the earlier on a tie', () => {
  const at = (x: number, lit = true) => ({ x, z: 0, lit });
  const figs = [at(9), at(-2), at(5, false), at(3), at(2), at(-9), at(1, false), at(4)];
  expect(nearestLit(figs, { x: 0, z: 0 }, 3)).toEqual([1, 4, 3]); // -2 and 2 tie: index 1 first
  expect(nearestLit(figs, { x: 0, z: 0 }, 6)).toEqual([1, 4, 3, 7, 0, 5]);
  expect(nearestLit(figs, { x: 0, z: 0 }, 20)).toEqual([1, 4, 3, 7, 0, 5]); // only the lit ones
  expect(nearestLit(figs, { x: 10, z: 0 }, 2)).toEqual([0, 7]);
  expect(nearestLit([], { x: 0, z: 0 }, 6)).toEqual([]);
  expect(nearestLit(figs, { x: 0, z: 0 }, 0)).toEqual([]);
});

/** A pool of `n` figures standing in a row east of the origin, every 3 m, fully out of the ground. */
const standingPool = (n: number) => {
  const scene = new THREE.Scene();
  const pool = new HuskPool(scene, n);
  const figs: HuskMesh[] = [];
  for (let i = 0; i < n; i++) {
    const g = pool.acquire()!, h = newHusk(i, YARD_CENTRE);
    h.x = 3 * (i + 1);
    h.heading = (i * Math.PI) / 5;
    g.emerge(h);
    for (let k = 0; k < 40; k++) animateHusk(g, h, 0.1); // fully out, settled on its Husk
    figs.push(g);
  }
  return { scene, pool, figs, lights: pointLights(scene) };
};

test('the lights go to the nearest shown figures, where each figure\'s light sat, as bright as its glow', () => {
  const { pool, figs, lights } = standingPool(10);
  figs[1].body.visible = false; // frozen out of range: hidden, so never lit
  pool.updateLights({ x: 0, z: 0 });
  const lit = [0, 2, 3, 4, 5, 6];
  const at = new THREE.Vector3();
  lit.forEach((f, i) => {
    const g = figs[f];
    expect(g.lightLevel).toBeGreaterThan(0);
    expect(lights[i].intensity).toBe(g.lightLevel);
    expect(lights[i].position).toEqual(g.lightPosition(at));
    // Above and ahead of the head: 0.7 m out along the way it faces, 2.5 m up once standing.
    const heading = -g.rotation.y;
    expect(lights[i].position.x).toBeCloseTo(g.position.x + 0.7 * Math.sin(heading));
    expect(lights[i].position.z).toBeCloseTo(g.position.z - 0.7 * Math.cos(heading));
    expect(lights[i].position.y).toBeCloseTo(2.5);
  });
  expect(figs[1].lightLevel).toBe(0);
  expect(lights.every((l) => l.intensity <= CORE_LIGHT)).toBe(true);

  // With fewer figures out than lights, the spare lights are dark; with none out, all of them.
  for (const g of figs.slice(3)) pool.release(g);
  expect(lights.filter((l) => l.intensity > 0)).toHaveLength(2); // a figure's light goes dark the moment it is released
  pool.updateLights({ x: 0, z: 0 });
  expect(lights.filter((l) => l.intensity > 0)).toHaveLength(2);
  for (const g of figs.slice(0, 3)) pool.release(g);
  pool.updateLights({ x: 0, z: 0 });
  expect(lights.every((l) => l.intensity === 0)).toBe(true);
});

test('a light follows its figure out of the ground', () => {
  const { pool, figs, lights } = standingPool(1);
  const h = newHusk(0, YARD_CENTRE);
  figs[0].emerge(h);
  animateHusk(figs[0], h, 0.5); // a quarter of the way up
  pool.updateLights({ x: 0, z: 0 });
  expect(lights[0].position.y).toBeLessThan(2.5 - 1);
  expect(lights[0].intensity).toBeLessThan(CORE_LIGHT * 0.5);
  expect(lights[0].intensity).toBeGreaterThan(0);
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
  const g = buildHuskMesh(), h = newHusk(0, YARD_CENTRE);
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
  const g = buildHuskMesh(), h = newHusk(0, YARD_CENTRE);
  g.emerge(h);
  expect(box(g.body).max.y).toBeLessThanOrEqual(0.01);
  for (let i = 0; i < 180; i++) animateHusk(g, h, 1 / 60);
  expect(box(g.body).max.y).toBeCloseTo(2.6, 1);
  expect(g.lightLevel).toBeGreaterThan(0);
  g.sink();
  for (let t = 0; t < SINK_SECONDS - 0.1; t += 0.1) animateHusk(g, h, 0.1);
  expect(g.sunk).toBe(false);
  animateHusk(g, h, 0.2);
  expect(g.sunk).toBe(true);
  expect(box(g.body).max.y).toBeLessThanOrEqual(0.01);
  expect(g.lightLevel).toBe(0);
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
  const g = buildHuskMesh(), h = newHusk(0, YARD_CENTRE);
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
    const g = buildHuskMesh(), h = newHusk(0, YARD_CENTRE);
    g.emerge(h);
    for (let i = 0; i < Math.round(0.1 * fps); i++) animateHusk(g, h, 1 / fps);
    return g.body.children[2].rotation.x;
  };
  const slow = armAfter(30), fast = armAfter(120);
  expect(slow).not.toBe(0);
  expect(fast).toBeCloseTo(slow, 2);
});
