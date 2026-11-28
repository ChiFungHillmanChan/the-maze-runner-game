import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { smoothed } from '../../../src/render/base/smooth';

describe('smoothed: a low-poly shape with its vertices\' own normals', () => {
  const key = (g: THREE.BufferGeometry, i: number): string => {
    const p = g.getAttribute('position');
    return [p.getX(i), p.getY(i), p.getZ(i)].map((x) => x.toFixed(4)).join(',');
  };

  test('one normal where corners meet; the same triangles and positions; not indexed; a uv of zeros; the input untouched', () => {
    const src = new THREE.IcosahedronGeometry(1, 0);
    const before = Array.from(src.getAttribute('position').array);
    const g = smoothed(src);
    expect(g.index).toBeNull();
    expect(g.getAttribute('position').count).toBe(60);
    expect(Array.from(g.getAttribute('position').array)).toEqual(before);
    expect(Array.from(g.getAttribute('uv').array).every((x) => x === 0)).toBe(true);
    const seen = new Map<string, THREE.Vector3>();
    for (let i = 0; i < 60; i++) {
      const n = new THREE.Vector3().fromBufferAttribute(g.getAttribute('normal'), i);
      expect(n.length()).toBeCloseTo(1, 5);
      const was = seen.get(key(g, i));
      if (was) expect(was.distanceTo(n)).toBeLessThan(1e-4);
      else seen.set(key(g, i), n);
    }
    expect(seen.size).toBe(12);
    // A sphere's corner normal points out from its centre.
    for (let i = 0; i < 60; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(g.getAttribute('position'), i).normalize();
      expect(new THREE.Vector3().fromBufferAttribute(g.getAttribute('normal'), i).dot(p)).toBeGreaterThan(0.99);
    }
    expect(src.getAttribute('normal')).toBeDefined(); // the input still has its own facet normals
  });

  test('a box keeps its 12 triangles and gets 8 corner normals, each pointing out of its corner', () => {
    const g = smoothed(new THREE.BoxGeometry(2, 1, 3));
    expect(g.getAttribute('position').count).toBe(36);
    const corners = new Map<string, THREE.Vector3>();
    for (let i = 0; i < 36; i++) corners.set(key(g, i), new THREE.Vector3().fromBufferAttribute(g.getAttribute('normal'), i));
    expect(corners.size).toBe(8);
    for (const [k, n] of corners) {
      const [x, y, z] = k.split(',').map(Number);
      expect(Math.sign(n.x)).toBe(Math.sign(x));
      expect(Math.sign(n.y)).toBe(Math.sign(y));
      expect(Math.sign(n.z)).toBe(Math.sign(z));
    }
  });
});
