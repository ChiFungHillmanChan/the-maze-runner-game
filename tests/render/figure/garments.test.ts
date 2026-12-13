import { Triangle, Vector3 } from 'three';
import { expect, test, vi } from 'vitest';
import { kitFromGlbs } from '../../../scripts/bakeKit';
import { meshSpace, roleOf } from '../../../src/render/characters';
import { loadKit } from '../playerHead';

// Rebuild the fitted kit without the cloth pass. Compare that reference to the
// shipped mesh, so this test also catches a missing drape step in the bake.
vi.mock('../../../scripts/garments', () => ({ drape: () => {} }));

test('the cloth bends at ribs, elbows and knees without tearing joins or moving the body', async () => {
  const reference = await kitFromGlbs(), kit = loadKit();
  for (const [id, t] of reference.bodies) {
    const g = t.mesh.geometry, after = kit.bodies.get(id)!.mesh.geometry;
    const p = g.getAttribute('position'), q = after.getAttribute('position'), part = g.getAttribute('part');
    expect(q.count, id).toBe(p.count);
    expect(after.index!.array, id).toEqual(g.index!.array);
    const scale = meshSpace(t.root, t.mesh).metres;
    const joins = new Map<string, Vector3>(), old: Vector3[] = [], now: Vector3[] = [];
    let still = 0, tear = 0, ribs = 0, knee = 0, elbow = 0, peak = 0, sleeves = false;
    for (let i = 0; i < p.count; i++) {
      const a = new Vector3().fromBufferAttribute(p, i), b = new Vector3().fromBufferAttribute(q, i);
      old.push(a);
      now.push(b);
      const key = a.toArray().join(',');
      if (joins.has(key)) tear = Math.max(tear, joins.get(key)!.distanceTo(b));
      joins.set(key, b);
      const role = roleOf(t.parts[part.getX(i)]), distance = a.distanceTo(b) * scale;
      peak = Math.max(peak, distance);
      if (!['shirt', 'trousers', 'accent'].includes(role) || a.y > 2.01 || a.y < 0.23 || Math.abs(a.x) > 1.15) {
        still = Math.max(still, distance);
      } else if (a.y < 0.75) {
        knee = Math.max(knee, distance);
      } else if (Math.abs(a.x) > 0.63) {
        sleeves = true;
        elbow = Math.max(elbow, distance);
      } else if (a.y > 1.4) {
        ribs = Math.max(ribs, distance);
      }
    }
    expect(still, id).toBe(0);
    expect(tear, id).toBe(0);
    expect(peak, id).toBeLessThan(0.025);
    expect(knee, id).toBeGreaterThan(0.005);
    expect(ribs, id).toBeGreaterThan(0.01);
    if (sleeves) expect(elbow, id).toBeGreaterThan(0.01);

    // Every non-degenerate triangle must still face outwards.
    const indices = g.index!.array, a = new Vector3(), b = new Vector3();
    let least = 1;
    for (let i = 0; i < indices.length; i += 3) {
      const x = indices[i], y = indices[i + 1], z = indices[i + 2];
      Triangle.getNormal(old[x], old[y], old[z], a);
      Triangle.getNormal(now[x], now[y], now[z], b);
      if (a.lengthSq() > 0) least = Math.min(least, a.dot(b));
    }
    expect(least, id).toBeGreaterThan(0.8);
  }
}, 60_000);
