import { Ray, Vector3 } from 'three';
import { expect, test } from 'vitest';
import type { BodyTemplate } from '../../../src/render/characters';
import { loadKit } from '../playerHead';

const { bodies } = loadKit();

// Shoot the baked triangles in the bind pose, with the same back-face culling as the body.
// A mirrored shoe with uncorrected winding would expose the inside of the upper here.
function boot({ mesh, parts }: BodyTemplate, side: 'L' | 'R') {
  const g = mesh.geometry, pos = g.getAttribute('position'), part = g.getAttribute('part');
  const ankle = mesh.skeleton.bones.findIndex(b => b.name === 'Foot' + side);
  const at = new Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[ankle].clone().invert());
  const points = new Map<number, Vector3>();
  for (let i = 0; i < part.count; i++) {
    if (parts[part.getX(i)] === 'Leather' && pos.getX(i) * at.x > 0) {
      points.set(i, new Vector3().fromBufferAttribute(pos, i).sub(at));
    }
  }
  const index = g.index!.array, tris: [Vector3, Vector3, Vector3][] = [];
  for (let i = 0; i < index.length; i += 3) {
    const a = points.get(index[i]);
    if (a) tris.push([a, points.get(index[i + 1])!, points.get(index[i + 2])!]);
  }
  expect(tris.length).toBeLessThan(450);
  expect(points.size).toBeLessThan(280);
  return (x: number, z: number, fromAbove = false) => {
    const y = fromAbove ? 1 : -1;
    const ray = new Ray(new Vector3(x, y, z), new Vector3(0, -y, 0)), hit = new Vector3();
    const heights: number[] = [];
    for (const [a, b, c] of tris) if (ray.intersectTriangle(a, b, c, true, hit)) heights.push(hit.y);
    return heights.sort((a, b) => y * (b - a));
  };
}

test('every boot rests on its heel and ball with a raised arch and toe and a narrower inside waist', () => {
  for (const [id, body] of bodies) for (const side of ['L', 'R'] as const) {
    const sample = boot(body, side);
    for (const x of [-.034, .031]) {
      expect(sample(x, -.05)[0], id).toBeCloseTo(-.041, 5);
      expect(sample(x, .151)[0], id).toBeCloseTo(-.041, 5);
      expect(sample(x, .061)[0], id).toBeGreaterThan(-.031);
      expect(sample(x, .279)[0], id).toBeGreaterThan(-.033);
    }
    const outside = side === 'L' ? .078 : -.078;
    // Under the instep only the outside of this cross-section still intersects the sole.
    expect(sample(outside, .061)[0], id).toBeLessThan(0);
    expect(sample(-outside, .061)[0], id).toBeGreaterThan(0);
  }
});

test('both lace crossings clear the sloped tongue and each other on each boot', () => {
  for (const [id, body] of bodies) for (const side of ['L', 'R'] as const) {
    const sample = boot(body, side);
    for (const z of [.146, .178]) {
      const [over, under, tongue] = sample(.0005, z, true);
      expect(over - under, id).toBeGreaterThan(.002);
      expect(under - tongue, id).toBeGreaterThan(.002);
      expect(over - tongue, id).toBeLessThan(.012);
    }
  }
});
