import * as THREE from 'three';
import type { BodyTemplate } from '../src/render/characters';

// The source combs each haircut into separate strips of quads. Stay on the
// mesh edges: two curls may touch, but never share a strand at that point.
function locks(t: BodyTemplate): number[][] {
  const g = t.mesh.geometry, part = g.getAttribute('part'), index = g.index!;
  const hair = t.parts.indexOf('Hair'), links = new Map<number, number[]>();
  const triangles: number[][] = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    if (part.getX(a) !== hair) continue;
    const face = [a, b, c];
    triangles.push(face);
    for (const v of face) {
      if (!links.has(v)) links.set(v, []);
      links.get(v)!.push(a, b, c);
    }
  }
  const island = new Map<number, number[]>(), result: number[][] = [];
  for (const [v] of links) {
    if (island.has(v)) continue;
    const faces: number[] = [];
    result.push(faces);
    const visit = new Set([v]);
    for (const i of visit) {
      island.set(i, faces);
      for (const j of links.get(i)!) visit.add(j);
    }
  }
  for (const face of triangles) island.get(face[0])!.push(...face);
  return result;
}

// Four quads per band. An end can be open, a two-triangle cap or a fan
// to a single tip. The mirrored nape has two runs meeting at the middle.
function spine(faces: number[]): number[][] {
  const trailingCap = faces.length % 24 === 6 && new Set(faces.slice(0, 24)).size === 8;
  const runs: Set<number>[][] = [[]];
  for (let j = trailingCap ? 0 : faces.length % 12; j + 24 <= faces.length; j += 24) {
    const band = new Set(faces.slice(j, j + 24));
    if (band.size !== 8) throw new Error('Expected four quads across a lock');
    const previous = runs.at(-1)!.at(-1);
    if (previous && ![...band].some(v => previous.has(v))) runs.push([]);
    runs.at(-1)!.push(band);
  }
  // Reverse the mirrored strip. Every adjacent pair now shares exactly
  // one ring, the four vertices at the join between the two bands.
  if (runs.length > 2 || runs[0].length < 2) throw new Error('Unrecognised lock topology');
  const bands = runs[0].concat(runs[1]?.reverse() ?? []);
  const rings = [[...bands[0]].filter(v => !bands[1].has(v))];
  for (let i = 1; i < bands.length; i++) {
    rings.push([...bands[i - 1]].filter(v => bands[i].has(v)));
  }
  rings.push([...bands.at(-1)!].filter(v => !bands.at(-2)!.has(v)));
  if (rings.some(r => r.length !== 4)) throw new Error('Incomplete lock cross section');
  return rings;
}

const ease = (x: number, a: number, b: number) => THREE.MathUtils.smoothstep(x, a, b);

// Signed distance to the head along a ray from its centre. Invert each
// triangle's three direction vectors once. The weights of a hit are
// positive and sum to one exactly where the strand meets the scalp.
function scalpDistance(t: BodyTemplate): (point: THREE.Vector3) => number {
  const g = t.mesh.geometry, p = g.getAttribute('position'), part = g.getAttribute('part');
  const skin = t.parts.indexOf('Skin'), index = g.index!, centre = new THREE.Vector3(0, 2.6, 0);
  const offset = (i: number) => new THREE.Vector3().fromBufferAttribute(p, index.getX(i)).sub(centre);
  const facets: { u: THREE.Vector3; v: THREE.Vector3; w: THREE.Vector3; determinant: number }[] = [];
  for (let j = 0; j < index.count; j += 3) {
    if (part.getX(index.getX(j)) !== skin || p.getY(index.getX(j)) < 2.1) continue;
    const a = offset(j), b = offset(j + 1), c = offset(j + 2);
    const u = b.clone().cross(c), v = c.clone().cross(a), w = a.clone().cross(b);
    const determinant = a.dot(u);
    if (determinant > 0) facets.push({ u, v, w, determinant });
  }
  return point => {
    const d = point.clone().sub(centre);
    for (const { u, v, w, determinant } of facets) {
      const x = u.dot(d), y = v.dot(d), z = w.dot(d);
      if (x >= 0 && y >= 0 && z >= 0) return d.length() * (1 - determinant / (x + y + z));
    }
    return 1; // loose ends below the nape
  };
}

/** Three bytes in the shared kit. The first two follow the curls and
 * whiskers. The third holds occlusion on the scalp and under the chin. */
export function groom(t: BodyTemplate): void {
  const g = t.mesh.geometry, p = g.getAttribute('position'), joints = g.getAttribute('skinIndex');
  const part = g.getAttribute('part'), color = g.getAttribute('color'), skin = t.parts.indexOf('Skin');
  const bytes = new Uint8Array(p.count * 3);
  const point = (i: number) => new THREE.Vector3().fromBufferAttribute(p, i);
  const scalp: THREE.Vector3[] = [], distance = scalpDistance(t);
  const encode = (i: number, across: number, along: number, shade: number) => {
    bytes[3 * i] = THREE.MathUtils.clamp(128 + Math.round(across * 600), 1, 255);
    bytes[3 * i + 1] = Math.min(255, 1 + Math.round(along * 84));
    bytes[3 * i + 2] = Math.round(shade * 255);
  };
  for (const [k, faces] of locks(t).entries()) {
    const vertices = [...new Set(faces)];
    if (vertices.every(i => p.getY(i) < 2.45 && p.getZ(i) > 0.40)) {
      // Whiskers part at the philtrum, falling outwards and lifting at the tips.
      const span = Math.max(...vertices.map(i => Math.abs(p.getX(i))));
      for (const i of vertices) {
        const x = Math.abs(p.getX(i)) / span, bend = x - 0.58;
        encode(i, p.getY(i) - 2.32 - 0.18 * bend * bend, x * span, 0.15 + 0.23 * (1 - ease(x, 0, 0.6)));
      }
      continue;
    }
    const sections = spine(faces);
    const centres = sections.map(ring => ring.reduce((sum, i) => sum.add(point(i)), new THREE.Vector3()).multiplyScalar(0.25));
    // Close a pointed tip without dragging a texture seam back to its root.
    const used = new Set(sections.flat());
    if (vertices.length - used.size > 1) throw new Error('Incomplete lock spine');
    for (const v of vertices) if (!used.has(v)) {
      const a = point(v), last = centres.length - 1;
      sections[a.distanceToSquared(centres[0]) < a.distanceToSquared(centres[last]) ? 0 : last].push(v);
    }
    let length = 0;
    const previous = new THREE.Vector3();
    for (const [j, centre] of centres.entries()) {
      if (j) length += centre.distanceTo(centres[j - 1]);
      const tangent = centres[Math.min(j + 1, centres.length - 1)].clone().sub(centres[Math.max(j - 1, 0)]).normalize();
      const side = centre.clone().sub(new THREE.Vector3(0, 2.6, 0)).cross(tangent).normalize();
      if (side.dot(previous) < 0) side.negate();
      previous.copy(side);
      for (const i of sections[j]) {
        const a = point(i);
        scalp.push(a);
        const contact = THREE.MathUtils.clamp(0.5 - 3.4 * distance(a), 0, 0.8);
        const across = a.clone().sub(centre).dot(side) + 0.04 * Math.sin(k * 2.4);
        encode(i, across, length, contact);
      }
    }
  }
  for (let i = 0; i < p.count; i++) {
    if (part.getX(i) !== skin || p.getY(i) < 1.93 || Math.abs(p.getX(i)) > 0.6) continue;
    const a = point(i);
    if (t.mesh.skeleton.bones[joints.getX(i)].name !== 'Head') {
      // Retain bounced light at the collar and narrow the sky under the jaw.
      bytes[3 * i + 2] = Math.round(183 * ease(a.y, 1.87, 2.16) * (0.62 + 0.38 * ease(a.z, -0.13, 0.1)));
    } else if (a.y > 2.35) {
      let nearest = Infinity;
      for (const v of scalp) nearest = Math.min(nearest, a.distanceToSquared(v));
      bytes[3 * i + 2] = Math.round(140 * (1 - ease(Math.sqrt(nearest), 0.025, 0.18)));
    }
  }
  // The kit encoder run-length packs these two attributes last.
  g.deleteAttribute('part').deleteAttribute('color');
  g.setAttribute('groom', new THREE.BufferAttribute(bytes, 3));
  g.setAttribute('part', part).setAttribute('color', color);
}
