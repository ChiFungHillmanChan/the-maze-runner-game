import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { SHAFT_SET } from '../../src/render/cutscene/shaftLook';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';
import { holdDisplaySets, isHeld } from '../../src/render/gfx/unlit';
import { SHAFT_DEPTH, SHAFT_SIDE, createShaft, flickerAt } from '../../src/render/shaft';

/** The draw calls a group makes: one per visible-able mesh (an InstancedMesh is one too). */
function draws(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) n++; });
  return n;
}

describe('the lift shaft', () => {
  test('the shaft draws at most 6 times and starts hidden', () => {
    const shaft = createShaft();
    expect(draws(shaft.group)).toBeGreaterThan(0);
    expect(draws(shaft.group)).toBeLessThanOrEqual(6);
    expect(shaft.group.visible).toBe(false);
    shaft.dispose();
  });

  test('it is a 4 m square, 40 m deep under the ground', () => {
    const shaft = createShaft();
    shaft.group.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(shaft.group);
    expect(SHAFT_SIDE).toBe(4);
    expect(SHAFT_DEPTH).toBe(40);
    expect(b.max.y).toBeLessThanOrEqual(0.5);
    expect(b.min.y).toBeCloseTo(-SHAFT_DEPTH, 0);
    expect(b.max.x - b.min.x).toBeGreaterThanOrEqual(SHAFT_SIDE);
    expect(b.max.x - b.min.x).toBeLessThan(SHAFT_SIDE + 1);
    shaft.dispose();
  });

  test('the lamps ride with the lift: at lift 0 they are near the bottom, at lift 1 near the ground', () => {
    const shaft = createShaft();
    const lamps = shaft.group.getObjectByName('shaftLamps')!;
    shaft.setLift(0);
    const low = lamps.position.y;
    shaft.setLift(1);
    const high = lamps.position.y;
    const top = () => { shaft.group.updateMatrixWorld(true); return new THREE.Box3().setFromObject(lamps); };
    shaft.setLift(0);
    expect(low).toBeLessThan(-SHAFT_DEPTH + 10);
    expect(top().min.y).toBeGreaterThan(-SHAFT_DEPTH);
    shaft.setLift(1);
    expect(high).toBeGreaterThan(-10);
    expect(top().max.y).toBeLessThanOrEqual(0); // never above the shaft's top
    shaft.dispose();
  });

  test('setLamp dims the lamps and the walls they light', () => {
    const shaft = createShaft();
    const bulbs = shaft.group.getObjectByName('shaftBulbs') as THREE.Mesh;
    const walls = shaft.group.getObjectByName('shaftWalls') as THREE.Mesh;
    const light = (m: THREE.Mesh) => (m.material as THREE.MeshBasicMaterial).color.getHSL({ h: 0, s: 0, l: 0 }).l;
    shaft.setLamp(1);
    const on = [light(bulbs), light(walls)];
    shaft.setLamp(0);
    const off = [light(bulbs), light(walls)];
    expect(off[0]).toBeLessThan(on[0]);
    expect(off[1]).toBeLessThan(on[1]);
    shaft.dispose();
  });

  test('look C: the walls wear the shaft\'s plate, held at build; the cages and bulbs stay as they were, held at the compile', () => {
    const shaft = createShaft();
    const mat = (name: string) => (shaft.group.getObjectByName(name) as THREE.Mesh).material as THREE.MeshBasicMaterial;
    expect(isHeld(mat('shaftWalls'))).toBe(true);
    expect(mat('shaftWalls').map).toBe(sessionSurfaces().set(SHAFT_SET).map);
    for (const name of ['shaftLampCages', 'shaftBulbs']) {
      expect(isHeld(mat(name)), name).toBe(false); // held by their group's name at the kit's compile, as today (unlit.ts:79)
      expect(mat(name).map, name).toBeNull();
    }
    const scene = new THREE.Scene();
    scene.add(shaft.group);
    expect(holdDisplaySets(scene)).toBe(2); // the cages and the bulbs; the walls already are
    let meshes = 0;
    shaft.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes++; }); // every mesh, hidden or not: compile links each, MainWarm draws each (desktop-3a final read, F1)
    expect(meshes).toBe(3); // no new draw (PC5)
    shaft.dispose();
  });
});

describe('flickerAt', () => {
  test('it stays in 0..1 and is the same for the same t', () => {
    let min = 1, max = 0;
    for (let seed = 0; seed < 6; seed++) {
      for (let t = -3; t < 200; t += 0.037) {
        const v = flickerAt(t, seed);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
        expect(flickerAt(t, seed)).toBe(v);
        min = Math.min(min, v);
        max = Math.max(max, v);
      }
    }
    expect(max - min).toBeGreaterThan(0.3); // it does flicker
  });

  test('two seeds do not flicker in step', () => {
    let apart = 0;
    for (let t = 0; t < 20; t += 0.1) if (Math.abs(flickerAt(t, 1) - flickerAt(t, 2)) > 0.05) apart++;
    expect(apart).toBeGreaterThan(20);
  });
});
