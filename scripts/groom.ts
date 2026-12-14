import * as THREE from 'three';
import type { BodyTemplate } from '../src/render/characters';

// The source combs each haircut into separate strips of quads. Stay on the
// mesh edges: two curls may touch, but never share a strand at that point.
export function locks(t: BodyTemplate): number[][] {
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
const skull = new THREE.Vector3(0, 2.6, 0);

// Lay the fringe closer to the brow. Lift the embedded roots out of the
// hairline, and vary the fall of the ends rather than mirroring each side.
function shape(a: THREE.Vector3, phase: number, swept: boolean): THREE.Vector3 {
  // Bring the rough roots towards one hairline, lower at the temples.
  // Rotate about the head so the scalp still covers the foot of the lock.
  a.sub(skull);
  const radius = a.length(), ring = Math.hypot(a.x, a.z);
  if (swept && ring > 0) {
    const azimuth = Math.atan2(Math.abs(a.x), a.z), angle = Math.atan2(a.y, ring);
    const roots = ease(angle, 0.08, 0.31) * (1 - ease(angle, 0.67, 1.32));
    const delta = 0.61 - 0.29 * ease(azimuth, 0.09, 1.0) - angle;
    const tilt = angle + 0.71 * ease(a.z, -0.06, 0.4) * roots * delta / (1 + 35 * delta * delta);
    const arc = Math.cos(tilt) * radius / ring;
    a.set(a.x * arc, Math.sin(tilt) * radius, a.z * arc);
    // Keep the swept sides together. Leave tall crests at their original
    // height, which defines where a chase camera clears the head.
    const cap = ease(a.y, -0.05, 0.19) * (1 - ease(a.z, 0.36, 0.56)) * ease(radius, 0.46, 0.57);
    // Give the swept locks a little loft where the parietal ridge
    // otherwise breaks through the hair above each temple.
    const lift = 0.02 * ease(azimuth, 0.66, 1.14) * ease(angle, 0.41, 0.61) * (1 - ease(angle, 0.86, 1.18));
    const crown = 0.568 + 0.008 * ease(a.y, 0.16, 0.58) + lift;
    a.multiplyScalar(1 + 0.46 * cap * (1 - ease(a.y, 0.58, 0.70)) * (crown / radius - 1));
  }
  a.add(skull);
  const loose = (1 - ease(a.y, 2.12, 2.61)) * ease(Math.abs(a.x), 0.22, 0.43);
  a.x += loose * 0.028 * Math.sin(phase + 11 * (a.y - 2.12));
  a.y += loose * 0.042 * Math.cos(phase);
  if (swept) a.z -= 0.028 * ease(a.z, 0.21, 0.39) * (1 - ease(a.y, 2.71, 2.80));
  a.z -= 0.47 * Math.max(a.z - 0.49, 0);
  return a;
}

// A square lock meeting the forehead at an angle leaves a staircase.
// Bend just the emerging section around a shallow, off-centre peak. Let
// the outer fibres rise first and keep each fringe's free end untouched.
function hairline(a: THREE.Vector3, phase: number, distance: (p: THREE.Vector3) => number): void {
  const x = a.x;
  if (a.z <= 0.2 || a.y < 2.58 || a.y > 3.08 || Math.abs(x) >= 0.38) return;
  const depth = distance(a);
  const peak = (x - 0.012) / 0.112;
  const line = 2.925 - 1.23 * x * x - 0.064 * Math.exp(-peak * peak) + 0.004 * Math.sin(13 * x + 0.7);
  const rise = line - a.y;
  const weight = 0.95 * (1 - ease(Math.abs(depth), 0.012, 0.115)) * (1 - ease(Math.abs(rise), 0.055, 0.145))
    * (1 - ease(Math.abs(x), 0.24, 0.38)) * ease(a.z, 0.2, 0.32);
  if (!weight) return;
  a.y += weight * (rise + 0.25 * depth + 0.002 * Math.sin(phase + 9 * x));
  // Project the change in radial clearance onto the forward axis so
  // the root stays buried without opening gaps between adjacent locks.
  a.z -= (distance(a) - depth) * a.distanceTo(skull) / a.z;
}

type Encode = (i: number, across: number, along: number, shade: number) => void;

// Trade six almost straight sections of a lock for one loose, tapering
// wisp. The original vertices all move with the Head bone. Leave the ends
// (caps, tips and winding changes) alone. The main strip costs 48 fewer
// triangles and its wisp needs 42. Both use the same shader and draw.
function feather(
  k: number, rings: number[][], path: THREE.Vector3[], p: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  collapse: Map<number, number>, fibres: number[], encode: Encode,
): void {
  const points = rings.map(ring => ring.slice(0, 4).map(v => new THREE.Vector3().fromBufferAttribute(p, v)));
  const candidates: { j: number; error: number }[] = [];
  for (let j = 2; j < path.length - 2; j++) {
    const a = path[j].distanceTo(path[j - 1]), b = path[j].distanceTo(path[j + 1]);
    if (a + b > 0.18) continue; // keep the strand texture sampling continuous
    const error = Math.max(...points[j].map((v, i) =>
      v.distanceTo(points[j - 1][i].clone().lerp(points[j + 1][i], a / (a + b)))));
    if (error < 0.009) candidates.push({ j, error });
  }
  const picked = new Set<number>();
  for (const { j } of candidates.sort((a, b) => a.error - b.error)) {
    if (!picked.has(j - 1) && !picked.has(j + 1)) picked.add(j);
    if (picked.size === 6) break;
  }
  if (picked.size !== 6) return;
  const free: number[] = [];
  for (const j of picked) rings[j].forEach((v, i) => {
    collapse.set(v, rings[j - 1][i]);
    free.push(v);
  });

  // Follow an exposed ridge. Start inside the parent, lift a few mm off
  // its surface and narrow almost to a point. A different starting ring
  // on each lock breaks up the silhouette at the crown, temples and nape.
  const first = 2 + (k * 11 + 3) % (path.length - 9), mid = first + 4;
  const out = path[mid].clone().sub(skull);
  const edge = points[mid].reduce((best, p, i) => p.dot(out) > points[mid][best].dot(out) ? i : best, 0);
  const strand = path.slice(first, first + 8).map((c, i) => {
    const ridge = points[first + i][edge].clone().sub(c);
    const lift = -0.018 + 0.034 * ease(i, 0, 4) + 0.012 * Math.sin(i * Math.PI / 7);
    return c.clone().addScaledVector(ridge, 1 + lift / ridge.length());
  });
  let length = 0;
  for (const [i, c] of strand.entries()) {
    if (i) length += c.distanceTo(strand[i - 1]);
    const tangent = strand[Math.min(i + 1, 7)].clone().sub(strand[Math.max(i - 1, 0)]).normalize();
    const side = tangent.clone().cross(c.clone().sub(path[first + i])).normalize();
    const normal = side.clone().cross(tangent);
    const r = 0.007 - 0.006 * ease(i, 1, 7);
    for (let j = 0; j < 3; j++) {
      const v = free[3 * i + j], theta = j * 2 * Math.PI / 3, u = r * Math.sin(theta);
      const a = c.clone().addScaledVector(normal, r * Math.cos(theta)).addScaledVector(side, u);
      p.setXYZ(v, a.x, a.y, a.z);
      encode(v, u + 0.075 * Math.cos(k), length, 0.16 * (1 - ease(i, 0, 5)));
      if (!i) continue;
      const b = 3 * i + j, d = 3 * i + (j + 1) % 3;
      fibres.push(free[b - 3], free[d - 3], free[b], free[b], free[d - 3], free[d]);
    }
  }
}

// Signed distance to the head along a ray from its centre. Invert each
// triangle's three direction vectors once. The weights of a hit are
// positive and sum to one exactly where the strand meets the scalp.
function scalpDistance(t: BodyTemplate): (point: THREE.Vector3) => number {
  const g = t.mesh.geometry, p = g.getAttribute('position'), part = g.getAttribute('part');
  const skin = t.parts.indexOf('Skin'), index = g.index!;
  const offset = (i: number) => new THREE.Vector3().fromBufferAttribute(p, index.getX(i)).sub(skull);
  const facets: { u: THREE.Vector3; v: THREE.Vector3; w: THREE.Vector3; determinant: number }[] = [];
  for (let j = 0; j < index.count; j += 3) {
    if (part.getX(index.getX(j)) !== skin || p.getY(index.getX(j)) < 2.1) continue;
    const a = offset(j), b = offset(j + 1), c = offset(j + 2);
    const u = b.clone().cross(c), v = c.clone().cross(a), w = a.clone().cross(b);
    const determinant = a.dot(u);
    if (determinant > 0) facets.push({ u, v, w, determinant });
  }
  return point => {
    const d = point.clone().sub(skull);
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
  const covered = t.parts.includes('Hat');
  const point = (i: number) => new THREE.Vector3().fromBufferAttribute(p, i);
  const scalp: THREE.Vector3[] = [], distance = scalpDistance(t);
  const collapse = new Map<number, number>(), fibres: number[] = [];
  const encode: Encode = (i, across, along, shade) => {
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
        // Comb the long moustache down, following the cheek at each end.
        if (span > 0.25) {
          const lip = 2.355 + 0.095 * bend * bend;
          p.setXYZ(i, p.getX(i) * 0.87, lip + 0.66 * (p.getY(i) - lip),
            0.492 + 0.68 * (p.getZ(i) - 0.492) - 0.032 * ease(x, 0.38, 1));
        }
        encode(i, p.getY(i) - 2.32 - 0.18 * bend * bend, Math.abs(p.getX(i)), 0.15 + 0.23 * (1 - ease(x, 0, 0.6)));
      }
      continue;
    }
    const phase = k * 2.4, swept = vertices.some(i => p.getZ(i) < 0);
    for (const i of vertices) {
      const a = shape(point(i), phase, swept);
      hairline(a, phase, distance);
      // Press down the front of the comb only beneath the hat's brim.
      if (covered) a.z -= 0.022 * ease(a.y, 2.79, 2.93) * ease(a.z, 0.31, 0.47);
      p.setXYZ(i, a.x, a.y, a.z);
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
      const side = centre.clone().sub(skull).cross(tangent).normalize();
      if (side.dot(previous) < 0) side.negate();
      previous.copy(side);
      for (const i of sections[j]) {
        const a = point(i);
        scalp.push(a);
        // Broad locks catch less light in the troughs between ridges.
        const trough = 0.13 - 0.055 * Math.cos(phase + length * 4);
        const contact = THREE.MathUtils.clamp(0.5 - 3.4 * distance(a), trough, 0.8);
        const across = a.clone().sub(centre).dot(side) + 0.04 * Math.sin(phase);
        encode(i, across, length, contact);
      }
    }
    feather(k, sections, centres, p, collapse, fibres, encode);
  }
  if (collapse.size) {
    const index = g.index!, faces: number[] = [];
    const mapped = (i: number) => collapse.get(index.getX(i)) ?? index.getX(i);
    for (let i = 0; i < index.count; i += 3) {
      const a = mapped(i), b = mapped(i + 1), c = mapped(i + 2);
      if (a !== b && a !== c && b !== c) faces.push(a, b, c);
    }
    const packed = index.array.slice(0, faces.length + fibres.length);
    packed.set(faces);
    packed.set(fibres, faces.length);
    g.setIndex(new THREE.BufferAttribute(packed, 1));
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
