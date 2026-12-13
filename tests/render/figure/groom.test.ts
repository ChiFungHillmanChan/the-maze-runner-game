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
