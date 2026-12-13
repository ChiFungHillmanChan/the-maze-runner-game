import * as THREE from 'three';
import { expect, test } from 'vitest';
import { StoryPropsView } from '../../src/render/storyProps';
import type { PropView } from '../../src/story/beat';
import { drawCost } from './drawCost';

const prop = (id: PropView['id'], state: string): PropView => ({ id, state, x: 0, z: 0, yaw: 0 });
const body = (scene: THREE.Scene, id: string) => scene.getObjectByName(`story-${id}`) as THREE.Mesh;

test('the crystal clears the recessed bed, soot, bevel and three retaining claws', () => {
  const scene = new THREE.Scene(), v = new StoryPropsView(scene);
  v.apply([prop('socket', 'filled'), prop('core', 'socketed')]);
  scene.updateMatrixWorld(true);
  const socket = body(scene, 'socket'), crystal = body(scene, 'core');
  const ray = new THREE.Raycaster();
  function depth(x: number, y: number): number {
    ray.set(new THREE.Vector3(x, y, 1), new THREE.Vector3(0, 0, -1));
    return ray.intersectObject(socket)[0].point.z;
  }
  const bed = depth(0.018, 1.35);
  expect(bed).toBeGreaterThan(0.02);
  expect(depth(0.35, 1.35)).toBeGreaterThan(bed + 0.1);
  const p = crystal.geometry.getAttribute('position'), at = new THREE.Vector3();
  let gap = Infinity;
  for (let i = 0; i < p.count; i++) {
    at.fromBufferAttribute(p, i).applyMatrix4(crystal.matrixWorld);
    gap = Math.min(gap, at.z - depth(at.x, at.y));
  }
  expect(gap).toBeGreaterThan(0.001);
  expect(gap).toBeLessThan(0.01);
  expect(drawCost(socket).triangles).toBeLessThan(260);
  v.dispose();
});

test('only the inner socket takes the green reflection, in the existing stone draw', () => {
  const scene = new THREE.Scene(), v = new StoryPropsView(scene);
  const show = (state: string) => {
    v.apply([prop('socket', state)]);
    expect(drawCost(scene).draws).toBe(1);
    return body(scene, 'socket').geometry;
  };
  const green = (g: THREE.BufferGeometry, inside: boolean) => {
    const p = g.getAttribute('position'), rgb = g.getAttribute('color');
    let sum = 0, count = 0;
    for (let i = 0; i < p.count; i++) {
      const r = Math.hypot(p.getX(i), p.getY(i) - 1.35);
      if (inside ? r < 0.35 : r > 0.59) {
        sum += rgb.getY(i) - rgb.getX(i);
        count++;
      }
    }
    return sum / count;
  };
  const empty = show('empty'), material = body(scene, 'socket').material;
  const filled = show('filled');
  expect(body(scene, 'socket').material).toBe(material);
  expect(green(filled, true)).toBeGreaterThan(green(empty, true) + 0.12);
  expect(green(filled, false)).toBeCloseTo(green(empty, false), 6);
  expect(show('empty')).toBe(empty);
  expect(show('filled')).toBe(filled);
  v.dispose();
});

test('each root wall has pale ridges, shaded folds and lighter ash at the cut tips', () => {
  const scene = new THREE.Scene(), v = new StoryPropsView(scene);
  for (let i = 0; i < 4; i++) {
    const key = 'root.' + i;
    v.apply([{ ...prop('roots', 'grown'), key }]);
    const wall = scene.getObjectByName(`storyProp-roots-${key}`)!.getObjectByName('story-roots') as THREE.Mesh;
    const colors = wall.geometry.getAttribute('color');
    let ridges = 0;
    for (let j = 0; j < colors.count; j += 3) {
      const a = colors.getX(j), b = colors.getX(j + 1), c = colors.getX(j + 2);
      if (Math.max(a, b, c) - Math.min(a, b, c) > 0.14) ridges++;
    }
    expect(ridges).toBeGreaterThan(120);
    v.apply([{ ...prop('roots', 'burnt'), key }]);
    const p = wall.geometry.getAttribute('position'), ash = wall.geometry.getAttribute('color');
    let base = 0, top = 0;
    for (let j = 0; j < p.count; j++) {
      if (ash.getW(j) < 1) continue; // the soot under the stumps
      if (p.getY(j) < 0.05) base = Math.max(base, ash.getX(j));
      if (p.getY(j) > 0.3) top = Math.max(top, ash.getX(j));
    }
    expect(top).toBeGreaterThan(base + 0.03);
  }
  v.dispose();
});
