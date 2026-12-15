import { Triangle, Vector3 } from 'three';
import { expect, test, vi } from 'vitest';
import { kitFromGlbs } from '../../../scripts/bakeKit';
import { PROPORTIONS } from '../../../src/render/characters';
import { loadKit } from '../playerHead';

// The original control mesh, with the same jaw, hair, clothes and rig.
vi.mock('../../../scripts/skull', () => ({ roundSkull: () => {} }));

const kit = loadKit();

test('each curved edge shares one midpoint on a closed skull, preserving the existing bindings and normals', async () => {
  const control = await kitFromGlbs();
  for (const [id, t] of kit.bodies) {
    const before = control.bodies.get(id)!.mesh.geometry, g = t.mesh.geometry;
    const count = before.getAttribute('position').count, p = g.getAttribute('position');
    const added = p.count - count;
    expect(added, id).toBeGreaterThan(0);
    expect(added, id).toBeLessThanOrEqual(132);
    expect(g.index!.count - before.index!.count, id).toBe(6 * added);
    for (const [name, src] of Object.entries(before.attributes)) {
      const dst = g.getAttribute(name);
      expect(dst.count, id).toBe(p.count);
      expect(src.array.every((v, i) => dst.array[i] === v), id + name).toBe(true);
    }

    const parts = g.getAttribute('part'), skin = t.parts.indexOf('Skin');
    const joint = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight');
    const head = t.mesh.skeleton.bones.findIndex(b => b.name === 'Head');
    const skull = (i: number) => parts.getX(i) === skin && joint.getX(i) === head && weight.getX(i) === 1;
    const edges = new Set<number>(), points = new Set<number>();
    const indices = g.index!.array, centre = new Vector3(0, 2.6, 0);
    const point = (i: number) => new Vector3().fromBufferAttribute(p, i);
    let outward = 1;
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      if (a < count && b < count && c < count) continue;
      const tri = new Triangle(point(a), point(b), point(c));
      const normal = tri.getNormal(new Vector3());
      outward = Math.min(outward, normal.dot(tri.getMidpoint(new Vector3()).sub(centre).normalize()));
      for (const [u, v] of [[a, b], [b, c], [c, a]]) {
        points.add(u);
        if (u < count && v < count) continue;
        // Oppositely wound neighbours cancel. A crack leaves an unmatched edge.
        if (!edges.delete(v * p.count + u)) edges.add(u * p.count + v);
      }
    }
    expect(outward, id).toBeGreaterThan(0.7);
    expect([...points].every(skull), id).toBe(true);
    expect([...points].filter(i => i >= count), id).toHaveLength(added);
    expect(edges.size, id).toBe(0);
  }
}, 60_000);

// Sweep a tangent from under the chin to the cheek or nose in one-degree
// steps. The longer it balances on a single vertex, the sharper that corner.
function corner(points: Vector3[], axis: 'x' | 'z', side = 1): number {
  let previous: Vector3 | undefined, run = 0, longest = 0;
  for (let i = 0; i <= 90; i++) {
    const angle = i * Math.PI / 180, h = side * Math.sin(angle), v = Math.cos(angle);
    let far = -Infinity, support = points[0];
    for (const p of points) {
      const reach = p[axis] * h - p.y * v;
      if (reach > far) { far = reach; support = p; }
    }
    run = previous === support ? run + 1 : 1;
    previous = support;
    longest = Math.max(longest, run);
  }
  return longest;
}

test('the posed jaw rolls continuously from chin to cheek in front and profile', () => {
  const scale = new Vector3(PROPORTIONS.head, PROPORTIONS.crown, PROPORTIONS.depth);
  for (const [id, t] of kit.bodies) {
    const g = t.mesh.geometry, p = g.getAttribute('position'), parts = g.getAttribute('part');
    const joint = g.getAttribute('skinIndex'), head = t.mesh.skeleton.bones.findIndex(b => b.name === 'Head');
    const points: Vector3[] = [];
    for (let i = 0; i < p.count; i++) {
      if (joint.getX(i) === head && t.parts[parts.getX(i)] === 'Skin') points.push(new Vector3().fromBufferAttribute(p, i).multiply(scale));
    }
    for (const side of [-1, 1]) expect(corner(points, 'x', side), id).toBeLessThan(18);
    expect(corner(points, 'z'), id).toBeLessThan(30);
  }
});
