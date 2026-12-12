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

  test('two guide rails run down the ±x walls, clear of the car', () => {
    const shaft = createShaft();
    const pos = (shaft.group.getObjectByName('shaftWalls') as THREE.Mesh).geometry.getAttribute('position');
    const v = (i: number) => ({ x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) });
    for (const s of [-1, 1]) {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        const p = v(i);
        if (Math.sign(p.x) !== s || Math.abs(p.z) > 0.1 || Math.abs(p.x) < 1.08 || Math.abs(p.x) > 1.2) continue;
        lo = Math.min(lo, p.y);
        hi = Math.max(hi, p.y);
      }
      expect(lo, `rail at ${s}`).toBeLessThanOrEqual(-39.5);
      expect(hi, `rail at ${s}`).toBeGreaterThanOrEqual(-0.5);
    }
    // nothing above the floor stands inside the car's 1.08 m square (the car's bars are at ±1.035)
    for (let i = 0; i < pos.count; i++) {
      const p = v(i);
      if (p.y > -SHAFT_DEPTH + 0.01) expect(Math.abs(p.x) >= 1.08 || Math.abs(p.z) >= 1.08, `vertex ${i}`).toBe(true);
    }
    shaft.dispose();
  });

  test('the rails\' brackets reach the wall: every 2.5 m, each ends at the wall face (|x| = 2)', () => {
    const shaft = createShaft();
    const pos = (shaft.group.getObjectByName('shaftWalls') as THREE.Mesh).geometry.getAttribute('position');
    for (let k = 0; -1.25 - 2.5 * k > -SHAFT_DEPTH; k++) {
      const y = -1.25 - 2.5 * k;
      for (const s of [-1, 1]) {
        // Within 0.04 m of this height (the bracket is 0.06 tall; float32 rounds its faces a hair past 0.03) and 0.05 m of the wall's middle (z = 0): the ribs' bands (y = -0.625 - 1.25j, 0.12 m
        // tall) miss it, and the panels' corners are at the shaft's top and floor, so only the bracket has vertices here.
        let outer = 0, inner = 0;
        for (let i = 0; i < pos.count; i++) {
          if (Math.abs(pos.getY(i) - y) > 0.04 || Math.abs(pos.getZ(i)) > 0.05 || Math.sign(pos.getX(i)) !== s) continue;
          const ax = Math.abs(pos.getX(i));
          if (Math.abs(ax - 2) < 1e-3) outer++;
          if (Math.abs(ax - 1.16) < 1e-3) inner++;
        }
        expect(outer, `bracket k=${k} side ${s} meets the wall`).toBeGreaterThan(0);
        expect(inner, `bracket k=${k} side ${s} meets the flange`).toBeGreaterThan(0);
      }
    }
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

  test('the travelling front lamp clears the view and the inspection bay is a real recess', () => {
    const shaft = createShaft();
    const walls = shaft.group.getObjectByName('shaftWalls') as THREE.Mesh;
    const bulbs = (shaft.group.getObjectByName('shaftBulbs') as THREE.Mesh).geometry.getAttribute('position');
    const front = new THREE.Box3();
    for (let i = 0; i < bulbs.count; i++) {
      if (bulbs.getZ(i) > 0) front.expandByPoint(new THREE.Vector3().fromBufferAttribute(bulbs, i));
    }
    expect(front.getCenter(new THREE.Vector3()).x).toBeCloseTo(-1.42);
    const depth = (y: number) => new THREE.Raycaster(new THREE.Vector3(0, y, 0), new THREE.Vector3(0, 0, 1))
      .intersectObject(walls)[0]?.distance;
    expect(depth(-22.7)).toBeGreaterThan(2.4);
    expect(depth(-22.7)).toBeLessThan(4.5);
    for (const y of [-20, -25]) expect(depth(y)).toBeLessThanOrEqual(2.01);
    shaft.dispose();
  });

  test('the walls carry warm, cold and emergency fixtures with no extra draws', () => {
    const shaft = createShaft();
    const g = (shaft.group.getObjectByName('shaftWalls') as THREE.Mesh).geometry;
    const p = g.getAttribute('position'), c = g.getAttribute('color');
    let amber = false, cold = false, red = false;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y > -10 && c.getX(i) > 1 && c.getY(i) > c.getZ(i)) amber = true;
      if (y < -21 && y > -24.5 && c.getZ(i) > 1 && c.getZ(i) > c.getX(i)) cold = true;
      if (y < -25 && y > -31 && c.getX(i) > 1 && c.getY(i) < 0.15) red = true;
    }
    expect({ amber, cold, red }).toEqual({ amber: true, cold: true, red: true });
    expect(draws(shaft.group)).toBe(3);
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
