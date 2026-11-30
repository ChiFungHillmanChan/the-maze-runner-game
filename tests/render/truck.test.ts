import * as THREE from 'three';
import { describe, expect, test, vi } from 'vitest';
import { baseMaterials } from '../../src/render/base/materials';
import { Surfaces } from '../../src/render/gfx/surfaces';
import { TruckView } from '../../src/render/truck';
import { drawCost } from './drawCost';

const mats = (): ReturnType<typeof baseMaterials> => baseMaterials(new Surfaces('high', null));
const meshesOf = (o: THREE.Object3D): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  o.traverse((c) => { if ((c as THREE.Mesh).isMesh) out.push(c as THREE.Mesh); });
  return out;
};

describe('TruckView (Review Focus 1: Low stays light)', () => {
  test('parked, in either look, she is at most 3 draws and under 1,500 triangles, with the posts hidden', () => {
    const v = new TruckView(mats());
    for (const look of ['broken', 'fixed', 'broken'] as const) {
      v.setLook(look);
      const c = drawCost(v);
      expect(c.draws, look).toBeLessThanOrEqual(3);
      expect(c.triangles, look).toBeLessThan(1500);
      expect(c.triangles, look).toBeGreaterThan(200); // she is a truck, not a box
    }
  });

  test('the posts are exactly 1 more draw, and only while shown', () => {
    const v = new TruckView(mats());
    const parked = drawCost(v).draws;
    v.showPosts(true);
    expect(drawCost(v).draws).toBe(parked + 1);
    expect(v.posts.visible).toBe(true);
    v.showPosts(false);
    expect(drawCost(v).draws).toBe(parked);
  });

  test('the three posts stand at the lesson posts, 2.2 m tall', () => {
    const v = new TruckView(mats());
    v.showPosts(true);
    v.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(v.posts);
    expect(box.max.y).toBeCloseTo(2.2, 2);
    expect(box.min.y).toBeCloseTo(0, 5);
    for (const p of [{ x: 0, z: 30 }, { x: 30, z: 0 }, { x: 0, z: -30 }]) {
      expect(box.containsPoint(new THREE.Vector3(p.x, 1, p.z))).toBe(true);
    }
  });

  test('no light, and every mesh wears one of the base material instances passed in', () => {
    const m = mats();
    const v = new TruckView(m);
    const all = new Set<THREE.Material>(Object.values(m));
    for (const look of ['broken', 'fixed'] as const) {
      v.setLook(look);
      v.traverse((o) => expect((o as THREE.Light).isLight, o.name).toBeFalsy());
      for (const mesh of meshesOf(v)) expect(all.has(mesh.material as THREE.Material), mesh.name).toBe(true);
    }
  });

  test('broken wears wood, stone and the tarp; fixed wears wood, stone and glass', () => {
    const m = mats();
    const v = new TruckView(m);
    const worn = (): THREE.Material[] => meshesOf(v.body).map((x) => x.material as THREE.Material);
    expect(new Set(worn())).toEqual(new Set([m.wood, m.stone, m.plaster]));
    v.setLook('fixed');
    expect(new Set(worn())).toEqual(new Set([m.wood, m.stone, m.glass]));
  });

  test('setLook rebuilds only when the look changes, and disposes the old geometry', () => {
    const v = new TruckView(mats());
    expect(v.setLook('broken')).toBe(false);
    const old = meshesOf(v.body)[0];
    const spy = vi.spyOn(old.geometry, 'dispose');
    expect(v.setLook('fixed')).toBe(true);
    expect(spy).toHaveBeenCalled();
    expect(meshesOf(v.body)).not.toContain(old);
    expect(v.setLook('fixed')).toBe(false);
  });

  test('place moves only her body: centre at (x, 0, z), turned by -yaw', () => {
    const v = new TruckView(mats());
    v.place(-32, 44, 0.5);
    expect(v.body.position.toArray()).toEqual([-32, 0, 44]);
    expect(v.body.rotation.y).toBeCloseTo(-0.5, 12);
    expect(v.position.toArray()).toEqual([0, 0, 0]);
  });

  test('placed at yaw π/2, her nose points along core/truck forward (+x)', () => {
    const v = new TruckView(mats());
    v.setLook('fixed');
    v.place(0, 0, Math.PI / 2);
    v.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(v.body);
    expect(box.max.x).toBeGreaterThan(2.9);
    expect(box.max.x).toBeLessThanOrEqual(3.05);
    expect(box.max.z).toBeLessThanOrEqual(1.45);
  });

  test('her size: fixed, she lies within her 6.0 × 2.8 m rectangle, and her highest point is the cab, ahead of centre', () => {
    const v = new TruckView(mats());
    v.setLook('fixed');
    const box = new THREE.Box3();
    let top = -Infinity, topZ = NaN;
    for (const mesh of meshesOf(v.body)) {
      const pos = mesh.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const p = new THREE.Vector3().fromBufferAttribute(pos, i);
        box.expandByPoint(p);
        if (p.y > top) { top = p.y; topZ = p.z; }
      }
    }
    expect(box.min.x).toBeGreaterThanOrEqual(-1.45);
    expect(box.max.x).toBeLessThanOrEqual(1.45);
    expect(box.min.z).toBeGreaterThanOrEqual(-3.05);
    expect(box.max.z).toBeLessThanOrEqual(3.05);
    expect(box.min.y).toBeGreaterThanOrEqual(-1e-6);
    expect(topZ).toBeGreaterThanOrEqual(-2.05);
    expect(topZ).toBeLessThanOrEqual(-0.75);
    expect(top).toBeGreaterThan(2);
    expect(top).toBeLessThan(2.5);
  });

  test('broken, she stays within the same footprint', () => {
    const v = new TruckView(mats());
    const box = new THREE.Box3().setFromObject(v.body);
    expect(box.min.x).toBeGreaterThanOrEqual(-1.45);
    expect(box.max.x).toBeLessThanOrEqual(1.45);
    expect(box.min.z).toBeGreaterThanOrEqual(-3.05);
    expect(box.max.z).toBeLessThanOrEqual(3.05);
  });

  test('dispose frees her geometry and never the materials', () => {
    const m = mats();
    const v = new TruckView(m);
    const spies = Object.values(m).map((x) => vi.spyOn(x, 'dispose'));
    const geo = meshesOf(v).map((x) => vi.spyOn(x.geometry, 'dispose'));
    v.dispose();
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    for (const g of geo) expect(g).toHaveBeenCalled();
  });

  test('with no materials passed, she builds on baseMaterials()', () => {
    const v = new TruckView();
    expect(v.name).toBe('truck');
    expect(meshesOf(v.body).length).toBeGreaterThan(0);
    expect(v.posts.visible).toBe(false);
  });
});
