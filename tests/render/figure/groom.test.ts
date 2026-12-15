import { Ray, Vector3 } from 'three';
import { expect, test, vi } from 'vitest';
import { kitFromGlbs } from '../../../scripts/bakeKit';
import { locks } from '../../../scripts/groom';
import { loadKit } from '../playerHead';

// Compare the shipped cut with the same fitted kit before the hair pass.
vi.mock('../../../scripts/groom', async importOriginal => ({
  ...await importOriginal<typeof import('../../../scripts/groom')>(), groom: () => {},
}));

test('the haircut reuses the rig and vertices, saves triangles and only moves hair', async () => {
  const source = await kitFromGlbs(), kit = loadKit();
  for (const [id, t] of source.bodies) {
    const before = t.mesh.geometry, after = kit.bodies.get(id)!.mesh.geometry;
    const p = before.getAttribute('position'), q = after.getAttribute('position');
    expect(q.count, id).toBe(p.count);
    for (const name of ['skinIndex', 'skinWeight', 'part']) {
      expect(after.getAttribute(name).array, id).toEqual(before.getAttribute(name).array);
    }
    const saved = before.index!.count - after.index!.count;
    if (t.parts.includes('Hair')) expect(saved, id).toBeGreaterThan(0);
    else expect(saved, id).toBe(0);
    const hair = t.parts.indexOf('Hair'), parts = before.getAttribute('part');
    let moved = 0, fringe = 0;
    for (let i = 0; i < p.count; i++) {
      const a = new Vector3().fromBufferAttribute(p, i), b = new Vector3().fromBufferAttribute(q, i);
      if (parts.getX(i) !== hair) moved = Math.max(moved, a.distanceTo(b));
      else fringe = Math.max(fringe, b.z);
    }
    expect(moved, id).toBe(0);
    expect(fringe, id).toBeLessThan(0.65);
  }
});

test('each wisp tapers and grows from inside a lock on the same head bone', () => {
  for (const [id, t] of loadKit().bodies) {
    const g = t.mesh.geometry, groom = g.getAttribute('groom'), p = g.getAttribute('position');
    const index = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight');
    const point = (i: number) => new Vector3().fromBufferAttribute(p, i);
    const all = locks(t), wisps = all.filter(f => f.length === 42 * 3), main = all.filter(f => f.length > 42 * 3);
    expect(wisps.length > 0, id).toBe(t.parts.includes('Hair'));
    const head = t.mesh.skeleton.bones.findIndex(b => b.name === 'Head');
    const vertices = new Set(all.flat());
    expect([...vertices].every(v => index.getX(v) === head && weight.getX(v) === 1), id).toBe(true);
    for (const f of wisps) {
      const strand = [...new Set(f)].sort((a, b) => groom.getY(a) - groom.getY(b));
      const root = strand.slice(0, 3).map(point), tip = strand.slice(-3).map(point);
      expect(tip[0].distanceTo(tip[1]), id).toBeLessThan(0.2 * root[0].distanceTo(root[1]));
      // From inside a lock the ray crosses its surface an odd number of times.
      const centre = root[0].add(root[1]).add(root[2]).multiplyScalar(1 / 3);
      const ray = new Ray(centre, centre.clone().sub(new Vector3(0, 2.6, 0)).normalize()), hit = new Vector3();
      const inside = main.some(lock => {
        let count = 0;
        for (let j = 0; j < lock.length; j += 3) {
          if (ray.intersectTriangle(point(lock[j]), point(lock[j + 1]), point(lock[j + 2]), false, hit)) count++;
        }
        return count % 2 === 1;
      });
      expect(inside, id).toBe(true);
    }
  }
});

test('the swept hair follows the brow, covers the temples and tucks under the brim', () => {
  const ray = new Ray(), hit = new Vector3();
  const outer = (triangles: Vector3[][]) => {
    let distance = 0;
    for (const [a, b, c] of triangles) {
      if (ray.intersectTriangle(a, b, c, false, hit)) distance = Math.max(distance, ray.origin.distanceTo(hit));
    }
    return distance;
  };
  for (const [id, t] of loadKit().bodies) {
    if (!t.parts.includes('Hair')) continue;
    const g = t.mesh.geometry, p = g.getAttribute('position'), part = g.getAttribute('part'), index = g.index!;
    const points = Array.from({ length: p.count }, (_, i) => new Vector3().fromBufferAttribute(p, i));
    const upper = (name: string) => {
      const triangles: Vector3[][] = [];
      for (let i = 0; i < index.count; i += 3) {
        if (t.parts[part.getX(index.getX(i))] !== name) continue;
        const tri = [0, 1, 2].map(k => points[index.getX(i + k)]);
        if (tri.some(v => v.y > 2.72)) triangles.push(tri);
      }
      return triangles;
    };
    const hair = upper('Hair'), skin = upper('Skin'), hat = upper('Hat');
    // Sample the actual boundary on three exposed foreheads. Avoid the
    // long, loose bangs that deliberately sweep in front of the brow.
    if (id === 'Casual2_Female' || id === 'OldClassy_Male' || id === 'Casual_Male') {
      ray.direction.set(0, 0, 1);
      let previous = 0;
      for (let i = -20; i <= 20; i++) {
        let lo = 2.73, hi = 2.99;
        for (let j = 0; j < 9; j++) {
          const y = (lo + hi) / 2;
          ray.origin.set(i * 0.01, y, 0);
          if (outer(hair) > outer(skin)) hi = y;
          else lo = y;
        }
        expect(hi, id).toBeGreaterThan(2.8);
        expect(hi, id).toBeLessThan(2.96);
        if (previous) expect(Math.abs(hi - previous), id).toBeLessThan(0.012);
        previous = hi;
      }
    }
    ray.origin.set(0, 2.6, 0);
    // The cropped sides of the crest are intentionally bare.
    if (id !== 'Casual2_Male') {
      for (const side of [-1, 1]) for (const azimuth of [1.04, 1.08, 1.12, 1.55, 1.57, 1.6]) {
        for (const tilt of [0.64, 0.66, 0.68, 0.72, 0.74]) {
          ray.direction.set(side * Math.sin(azimuth), Math.tan(tilt), Math.cos(azimuth)).normalize();
          expect(outer(hair), id).toBeGreaterThan(outer(skin));
        }
      }
    }
    if (hat.length) for (const v of new Set(hair.flat())) {
      ray.direction.subVectors(v, ray.origin).normalize();
      const brim = outer(hat);
      if (brim > 0) expect(v.distanceTo(ray.origin), id).toBeLessThan(brim - 0.005);
    }
  }
});
