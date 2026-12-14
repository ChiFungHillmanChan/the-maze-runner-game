import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, test } from 'vitest';
import { KIT_PATH } from '../../../scripts/bakeKit';
import { BODY_IDS, type BodyId } from '../../../src/people/bodies';
import { PROPORTIONS, prepareBody, type BodyTemplate } from '../../../src/render/characters';
import { FACE_KIND, FACE_REF, faceBox, faceFit, faceGeometry } from '../../../src/render/figure/faceGeometry';
import { decodeKit } from '../../../src/render/kitFile';
import { synthBody } from '../synthBody';

// The face's shapes (the mockup's addFace, at fewer segments) and its fit to each body's head by the Face part's box.

let bodies: ReadonlyMap<BodyId, BodyTemplate> | null = null;
/** The committed kit's bodies (src/render/baked/kit.bin), decoded once for the file. */
function kitBodies(): ReadonlyMap<BodyId, BodyTemplate> {
  if (!bodies) {
    const b = readFileSync(new URL(`../../../${KIT_PATH}`, import.meta.url));
    bodies = decodeKit(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, BODY_IDS).bodies;
  }
  return bodies;
}

const attr = (name: string) => faceGeometry().getAttribute(name) as THREE.BufferAttribute;
const kinds = () => attr('faceKind').array as Uint8Array;
const v3 = (a: THREE.BufferAttribute, i: number) => new THREE.Vector3().fromBufferAttribute(a, i);

/** The mockup's eye on side `sd`: its centre, and the shut upper lid's ellipsoid (centre, radii, turn about z). */
const eye = (sd: number) => ({ ex: 0.16 * sd, ey: 2.55 });
const SHUT = (sd: number) => ({ c: new THREE.Vector3(eye(sd).ex, eye(sd).ey, 0.478), r: new THREE.Vector3(0.092, 0.06, 0.054), rz: 0.08 * sd });
const OPEN_LID = (sd: number) => ({ c: new THREE.Vector3(eye(sd).ex, eye(sd).ey + 0.044, 0.476), r: new THREE.Vector3(0.094, 0.034, 0.05), rz: 0.08 * sd });
/** |q|² of p in an ellipsoid's own unit-sphere space: 1 on its surface, under 1 inside. */
function inEllipsoid(p: THREE.Vector3, e: { c: THREE.Vector3; r: THREE.Vector3; rz: number }): number {
  const q = p.clone().sub(e.c).applyAxisAngle(new THREE.Vector3(0, 0, 1), -e.rz).divide(e.r);
  return q.lengthSq();
}

test('a face is at most 6,000 triangles, all finite, with unit normals, the same object every time', () => {
  const g = faceGeometry();
  expect(g.index).not.toBeNull();
  expect(g.index!.count % 3).toBe(0);
  expect(g.index!.count / 3).toBeLessThanOrEqual(6000);
  expect(faceGeometry()).toBe(g);
  expect(Object.keys(g.attributes).sort()).toEqual(['closed', 'faceDetail', 'faceKind', 'normal', 'position']);
  expect(attr('faceKind').array).toBeInstanceOf(Uint8Array);
  expect(attr('faceKind').itemSize).toBe(1);
  expect(attr('closed').array).toBeInstanceOf(Float32Array);
  expect(attr('closed').itemSize).toBe(3);
  const n = attr('position').count;
  for (const name of ['normal', 'faceKind', 'closed']) expect(attr(name).count, name).toBe(n);
  for (const name of ['position', 'normal', 'closed']) {
    const a = attr(name).array as Float32Array;
    let bad = 0;
    for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) bad++;
    expect(bad, name).toBe(0);
  }
  let worst = 0;
  for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs(v3(attr('normal'), i).length() - 1));
  expect(worst).toBeLessThan(1e-4);
  const index = g.index!.array;
  let outside = 0;
  for (let i = 0; i < index.length; i++) if (index[i] >= n) outside++;
  expect(outside).toBe(0);
});

test('ear rims stand clear of the temples and a dark line follows the closed lids', () => {
  const p = attr('position'), c = attr('closed'), k = kinds(), tint = attr('faceDetail');
  for (const side of [-1, 1]) {
    const ear = new THREE.Box3();
    let crease = 0;
    for (let i = 0; i < p.count; i++) {
      if (k[i] !== FACE_KIND.skin || p.getX(i) * side <= 0) continue;
      if (p.getZ(i) < 0.2) ear.expandByPoint(v3(p, i));
      if (p.getY(i) > c.getY(i) && c.getY(i) < 2.55 && tint.getX(i) < 0.17) crease++;
    }
    expect(Math.max(Math.abs(ear.min.x), Math.abs(ear.max.x))).toBeGreaterThan(0.54);
    expect(ear.max.y - ear.min.y).toBeGreaterThan(0.22);
    expect(crease).toBeGreaterThan(2);
  }
});

test('the offset ear canal sits in shade between the forward flap and the inner ridge', () => {
  const p = attr('position'), d = attr('faceDetail'), k = kinds();
  for (const side of [-1, 1]) {
    const ear: number[] = [];
    for (let i = 0; i < p.count; i++) {
      if (k[i] === FACE_KIND.skin && side * p.getX(i) > 0.38 && p.getZ(i) < 0.2) ear.push(i);
    }
    const canal = ear.reduce((a, b) => d.getX(a) < d.getX(b) ? a : b);
    expect(p.getY(canal)).toBeLessThan(2.43);
    expect(p.getZ(canal)).toBeGreaterThan(0.08);
    for (const [y, z] of [[2.409, 0.117], [2.461, 0.032]]) {
      const ridge = ear.find(i => Math.hypot(p.getY(i) - y, p.getZ(i) - z) < 0.013 && side * p.getX(i) > 0.525);
      expect(ridge).toBeDefined();
      expect(d.getX(ridge!)).toBeGreaterThan(3 * d.getX(canal));
    }
  }
});

test('only the two dark arcs above each eye fade as the moving lid covers it', () => {
  const p = attr('position'), c = attr('closed'), k = kinds(), d = attr('faceDetail');
  const arcs = [0, 0];
  for (let i = 0; i < p.count; i++) {
    if (k[i] === FACE_KIND.lip || !d.getW(i)) continue;
    expect(k[i]).toBe(FACE_KIND.skin);
    expect(d.getW(i)).toBe(1);
    expect(v3(p, i)).toEqual(v3(c, i));
    const x = Math.abs(p.getX(i)) - 0.16;
    expect(Math.abs(x)).toBeLessThan(0.08);
    expect(p.getY(i)).toBeGreaterThan(2.548 + 0.08 * x);
    expect(p.getY(i)).toBeLessThan(2.58);
    expect(d.getX(i)).toBeLessThan(0.13);
    arcs[Number(p.getX(i) > 0)]++;
  }
  expect(arcs).toEqual([22, 22]);
});

test('the lip seam opens between two joined rims, leaving both corners fixed', () => {
  const p = attr('position'), k = kinds(), d = attr('faceDetail');
  expect(d.array).toBeInstanceOf(Uint8Array);
  expect(d.normalized).toBe(true);
  expect(d.itemSize).toBe(4);
  expect(d.count).toBe(p.count);
  const middle: number[] = [];
  let corners = 0;
  for (let i = 0; i < p.count; i++) {
    if (k[i] !== FACE_KIND.lip) continue;
    if (Math.abs(p.getX(i)) > 0.114) {
      expect(d.getW(i)).toBe(0);
      corners++;
    }
    if (Math.abs(p.getX(i)) < 0.001) middle.push(i);
  }
  expect(corners).toBeGreaterThan(0);
  expect(middle.length).toBeGreaterThanOrEqual(7);
  expect(d.getW(middle[0])).toBe(1);
  expect(d.getW(middle.at(-1)!)).toBe(0);
  // Both rims meet the skin in a paler edge than the coloured lip just inside it.
  expect(p.getY(middle.at(-1)!) - p.getY(middle[0])).toBeGreaterThan(0.044);
  for (const [edge, inside] of [[middle[0], middle[2]], [middle.at(-1)!, middle.at(-3)!]]) {
    expect(d.getY(edge) / d.getX(edge)).toBeGreaterThan(d.getY(inside) / d.getX(inside));
  }
  expect(Math.min(...middle.map(i => d.getX(i)))).toBeLessThan(0.1);
  for (let j = 1; j < middle.length; j++) {
    expect(p.getY(middle[j])).toBeGreaterThan(p.getY(middle[j - 1]));
    expect(d.getW(middle[j])).toBeLessThanOrEqual(d.getW(middle[j - 1]));
  }
});

test('it holds every kind, in its place', () => {
  const k = kinds(), p = attr('position');
  for (const [name, kind] of Object.entries(FACE_KIND)) expect(k.filter((x) => x === kind).length, name).toBeGreaterThan(0);
  const valid = new Set<number>(Object.values(FACE_KIND));
  expect(k.every((x) => valid.has(x))).toBe(true);
  const eyeKinds = new Set<number>([FACE_KIND.white, FACE_KIND.iris, FACE_KIND.pupil]);
  let checked = 0;
  for (let i = 0; i < p.count; i++) {
    if (!eyeKinds.has(k[i])) continue;
    checked++;
    expect(p.getZ(i), `vertex ${i}`).toBeGreaterThan(0.41);
    expect(Math.abs(p.getY(i) - 2.55), `vertex ${i}`).toBeLessThanOrEqual(0.07);
  }
  expect(checked).toBeGreaterThan(0);
});

function frontSurface(x: number, y: number, kind: number, fixedOnly = false): number {
  const p = attr('position'), index = faceGeometry().index!, k = kinds(), closed = attr('closed');
  const a = new THREE.Vector3(), b = a.clone(), c = a.clone(), hit = a.clone();
  const ray = new THREE.Ray(new THREE.Vector3(x, y, 1), new THREE.Vector3(0, 0, -1));
  let front = -Infinity;
  for (let i = 0; i < index.count; i += 3) {
    const j = index.getX(i);
    if (k[j] !== kind || (fixedOnly && p.getY(j) !== closed.getY(j))) continue;
    a.fromBufferAttribute(p, j);
    b.fromBufferAttribute(p, index.getX(i + 1));
    c.fromBufferAttribute(p, index.getX(i + 2));
    if (ray.intersectTriangle(a, b, c, true, hit)) front = Math.max(front, hit.z);
  }
  return front;
}

test('the lip seam clears the chin throughout speech and leaves skin above the bow', () => {
  const p = attr('position'), d = attr('faceDetail'), k = kinds();
  for (let i = 0; i < p.count; i++) {
    if (k[i] !== FACE_KIND.lip || Math.abs(p.getX(i)) > 0.1) continue;
    expect(p.getY(i)).toBeLessThan(2.28);
    for (const opening of [0, 0.5, 1]) {
      const jaw = opening * d.getW(i);
      const skin = frontSurface(p.getX(i), p.getY(i) - 0.028 * jaw, FACE_KIND.skin);
      expect(Number.isFinite(skin)).toBe(true);
      expect(p.getZ(i) + 0.012 * jaw - skin, `lip vertex ${i}, opening ${opening}`).toBeGreaterThan(0);
    }
  }
});

/** Approximate the tint on a patch without depending on the order of the pieces or their vertices. */
function tintAt(kind: number, x: number, y: number) {
  const p = attr('position'), k = kinds();
  let nearest = -1, distance = Infinity;
  for (let i = 0; i < p.count; i++) {
    if (k[i] !== kind) continue;
    const d = Math.hypot(x - p.getX(i), y - p.getY(i));
    if (d < distance) { nearest = i; distance = d; }
  }
  expect(distance).toBeLessThan(0.01);
  return v3(attr('faceDetail'), nearest);
}

test('the cheek and nasal wings project from the face, with warmth over the cheek and shade inside the nostril', () => {
  const skin = (x: number, y: number) => frontSurface(x, y, FACE_KIND.skin);
  expect(skin(0.17, 2.438)).toBeGreaterThan(skin(0.17, 2.365) + 0.006);
  expect(skin(0.055, 2.35)).toBeGreaterThan(skin(0.055, 2.326) + 0.02);
  expect(skin(0.001, 2.34)).toBeGreaterThan(skin(0.04, 2.34));
  const cheek = tintAt(FACE_KIND.skin, 0.175, 2.43);
  expect(cheek.x).toBeGreaterThan(1.25 * cheek.y);
  expect(tintAt(FACE_KIND.skin, 0.04, 2.328).x).toBeLessThan(0.5 * tintAt(FACE_KIND.skin, 0, 2.374).x);
});

test('enamel stays behind the lip rims, with a narrow strip revealed by speech', () => {
  const p = attr('position'), d = attr('faceDetail'), k = kinds();
  const enamel: number[] = [];
  for (let i = 0; i < p.count; i++) {
    if (k[i] !== FACE_KIND.lip || d.getZ(i) <= 0.9 || Math.abs(p.getX(i)) > .001) continue;
    enamel.push(i);
  }
  expect(enamel.length).toBe(2);
  const [bottom, top] = enamel;
  const shut = p.getY(top) - p.getY(bottom);
  const open = shut + .028 * (d.getW(bottom) - d.getW(top));
  expect(shut).toBeLessThan(.001);
  expect(open).toBeGreaterThan(.004);
  expect(open).toBeLessThan(.008);
  expect(d.getY(bottom)).toBe(0);
  expect(d.getY(top)).toBe(0);
});

test('the iris and pupil share the same curved optical surface, including at the pupil edge', () => {
  const p = attr('position'), n = attr('normal'), k = kinds();
  for (const side of [-1, 1]) {
    for (const kind of [FACE_KIND.iris, FACE_KIND.pupil]) {
      let samples = 0;
      for (let i = 0; i < p.count; i++) {
        if (k[i] !== kind || p.getX(i) * side < 0 || p.getZ(i) < 0.512) continue;
        // On either mesh, normals follow the same curve in projected eye space.
        expect(n.getX(i)).toBeCloseTo(12 * (p.getX(i) - side * 0.154), 5);
        expect(n.getY(i)).toBeCloseTo(14 * (p.getY(i) - 2.546), 5);
        expect(n.getZ(i)).toBeGreaterThan(0.8);
        samples++;
      }
      expect(samples).toBeGreaterThan(60);
    }
  }
});

test('the iris has a dark rim, a warm inner ring and shade under the upper eyelid on both eyes', () => {
  for (const side of [-1, 1]) {
    const upper = tintAt(FACE_KIND.iris, side * 0.154, 2.569);
    const lower = tintAt(FACE_KIND.iris, side * 0.154, 2.522);
    const rim = tintAt(FACE_KIND.iris, side * 0.185, 2.523);
    expect(lower.x).toBeGreaterThan(lower.z);
    expect(lower.y).toBeGreaterThan(1.5 * upper.y);
    expect(rim.y).toBeLessThan(0.5 * lower.y);
  }
  // Even the darkest spoke under the upper lid must fit in the unsigned tint.
  const p = attr('position'), k = kinds(), d = attr('faceDetail');
  for (let i = 0; i < p.count; i++) {
    if (k[i] === FACE_KIND.iris && p.getY(i) > 2.58) expect(d.getX(i)).toBeLessThan(0.2);
  }
});

test('both brows follow the skin, face forward and taper off towards the temples', () => {
  for (const side of [-1, 1]) {
    const x = side * 0.16;
    const depth = frontSurface(x, 2.647, FACE_KIND.brow) - frontSurface(x, 2.647, FACE_KIND.skin);
    expect(depth).toBeGreaterThan(0);
    expect(depth).toBeLessThan(0.012);
    const crest = tintAt(FACE_KIND.brow, x, 2.647);
    const tail = tintAt(FACE_KIND.brow, side * 0.26, 2.62);
    expect(tail.y).toBeLessThan(0.5 * crest.y);
  }
});

test('the iris stays inside the lids during a glance and the pupil stays visible', () => {
  // The expression shader moves iris and pupil by up to 0.01 across and 0.005 up or down.
  for (const side of [-1, 1]) for (const dx of [-0.01, 0, 0.01]) for (const dy of [-0.005, 0.005]) {
    const centre = side * 0.154 + dx;
    expect(frontSurface(centre, 2.546 + dy, FACE_KIND.skin)).toBeLessThan(frontSurface(centre - dx, 2.546, FACE_KIND.pupil));
    const y = dy < 0 ? 2.513 : 2.578;
    for (const x of [centre - 0.019, centre, centre + 0.019]) {
      const iris = frontSurface(x - dx, y - dy, FACE_KIND.iris);
      expect(iris).toBeGreaterThan(0.51);
      expect(frontSurface(x, y, FACE_KIND.skin)).toBeGreaterThan(iris);
    }
  }
});

test('the upper lid overlaps the iris at rest, with no buried back half of the white', () => {
  const p = attr('position'), k = kinds();
  for (const side of [-1, 1]) {
    const x = side * 0.154;
    const overlap = (y: number) => frontSurface(x, y, FACE_KIND.skin) - frontSurface(x, y, FACE_KIND.iris);
    expect(overlap(2.559)).toBeLessThan(0);
    expect(overlap(2.568)).toBeGreaterThan(0);
  }
  for (let i = 0; i < p.count; i++) if (k[i] === FACE_KIND.white) expect(p.getZ(i)).toBeGreaterThan(0.4699);
  expect(faceGeometry().index!.count / 3).toBeLessThanOrEqual(4928);
});

test('the tilted outer corner of each upper lid tucks under the socket when open', () => {
  for (const side of [-1, 1]) for (const x of [0.218, 0.226, 0.234, 0.242, 0.248]) {
    for (const y of [2.59, 2.597, 2.604, 2.611, 2.618]) {
      const fixed = frontSurface(x * side, y, FACE_KIND.skin, true);
      expect(fixed).toBeGreaterThan(0.43);
      expect(frontSurface(x * side, y, FACE_KIND.skin)).toBe(fixed);
    }
  }
});

test('the instanced temple and cheek meet the skinned head under the same light after scaling', () => {
  const t = kitBodies().get('OldClassy_Male')!, head = t.mesh.geometry;
  const scale = new THREE.Vector3(PROPORTIONS.head, PROPORTIONS.crown, PROPORTIONS.depth);
  const nearestNormal = (point: THREE.Vector3, g: THREE.BufferGeometry, part: string, skin: number) => {
    const position = g.getAttribute('position'), kind = g.getAttribute(part);
    const p = new THREE.Vector3();
    let nearest = -1, distance = Infinity;
    for (let i = 0; i < position.count; i++) {
      if (kind.getX(i) !== skin) continue;
      const d = p.fromBufferAttribute(position, i).distanceTo(point);
      if (d < distance) { nearest = i; distance = d; }
    }
    expect(distance).toBeLessThan(0.02);
    return new THREE.Vector3().fromBufferAttribute(g.getAttribute('normal'), nearest);
  };
  for (const point of [new THREE.Vector3(0.21, 2.6, 0.473), new THREE.Vector3(0.205, 2.347, 0.473)]) {
    const skull = nearestNormal(point, head, 'part', t.parts.indexOf('Skin')).multiply(scale);
    const face = nearestNormal(point, faceGeometry(), 'faceKind', FACE_KIND.skin).divide(scale);
    expect(face.angleTo(skull)).toBeLessThan(0.025);
  }
});

test('light crosses the chin, cheek and outer socket without a normal or pigment step', () => {
  const t = kitBodies().get('OldClassy_Male')!;
  const scale = new THREE.Vector3(PROPORTIONS.head, PROPORTIONS.crown, PROPORTIONS.depth);
  // Sample the actual triangles where the two surfaces intersect. The head
  // uses bone scaling and the instanced patch uses its inverse transpose.
  function sample(x: number, y: number, patch: boolean) {
    const g = patch ? faceGeometry() : t.mesh.geometry, index = g.index!;
    const part = g.getAttribute(patch ? 'faceKind' : 'part');
    const skin = patch ? FACE_KIND.skin : t.parts.indexOf('Skin');
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    let z = -Infinity;
    const normal = new THREE.Vector3(), pigment = new THREE.Vector3();
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
      if (part.getX(a) !== skin) continue;
      const ax = p.getX(a), ay = p.getY(a);
      const bx = p.getX(b) - ax, by = p.getY(b) - ay, cx = p.getX(c) - ax, cy = p.getY(c) - ay;
      const area = bx * cy - by * cx;
      if (area <= 0) continue;
      const u = ((x - ax) * cy - (y - ay) * cx) / area;
      const v = ((y - ay) * bx - (x - ax) * by) / area;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const depth = (1 - u - v) * p.getZ(a) + u * p.getZ(b) + v * p.getZ(c);
      if (depth <= z) continue;
      z = depth;
      normal.set(0, 0, 0);
      pigment.set(0, 0, 0);
      for (const [j, w] of [[a, 1 - u - v], [b, u], [c, v]]) {
        const dir = new THREE.Vector3().fromBufferAttribute(n, j);
        normal.addScaledVector((patch ? dir.divide(scale) : dir.multiply(scale)).normalize(), w);
        if (patch) pigment.addScaledVector(v3(attr('faceDetail'), j), w * 255 / 128);
      }
    }
    return { z, normal, pigment };
  }
  for (const [x, y] of [[.03, 2.165], [.09, 2.193], [.134, 2.221], [.165, 2.249], [.25, 2.305],
    [.283, 2.361], [.288, 2.389], [.287, 2.417], [.263, 2.494], [.266, 2.585]]) {
    const head = sample(x, y, false), patch = sample(x, y, true);
    expect(Math.abs(head.z - patch.z)).toBeLessThan(.006);
    expect(head.normal.angleTo(patch.normal), String(y)).toBeLessThan(.055);
    for (const channel of patch.pigment.toArray()) expect(Math.abs(1 - channel), String(y)).toBeLessThan(.025);
  }
});

test('one continuous profile models the bridge, cheeks and chin within the original triangle budget', () => {
  const index = faceGeometry().index!;
  const skin = (x: number, y: number) => frontSurface(x, y, FACE_KIND.skin);
  // The kit's cheekbones reach z = 0.476. New contours must sit above them.
  expect(skin(0.182, 2.43)).toBeGreaterThan(0.48);
  expect(skin(0.01, 2.19)).toBeGreaterThan(skin(0.158, 2.19));
  expect(skin(0.005, 2.36)).toBeGreaterThan(skin(0.005, 2.46));
  expect(skin(0.005, 2.46)).toBeGreaterThan(skin(0.11, 2.46));
  for (const y of [2.34, 2.4, 2.44, 2.48]) {
    let last = skin(0.001, y);
    for (let i = 1; i <= 50; i++) {
      const z = skin(0.001 + 0.005 * i, y);
      expect(Math.abs(last - z), `x=${0.005 * i} y=${y}`).toBeLessThan(0.013);
      last = z;
    }
  }
  expect(index.count / 3).toBeLessThanOrEqual(5152);
});

test('it is the same either side', () => {
  const p = attr('position'), nrm = attr('normal'), c = attr('closed'), k = kinds(), n = p.count;
  const near = (a: THREE.BufferAttribute, i: number, x: number, y: number, z: number, tol: number) =>
    Math.abs(a.getX(i) - x) < tol && Math.abs(a.getY(i) - y) < tol && Math.abs(a.getZ(i) - z) < tol;
  const unmatched: number[] = [];
  for (let i = 0; i < n; i++) {
    let found = false;
    for (let j = 0; j < n && !found; j++) {
      found = k[j] === k[i]
        && near(p, j, -p.getX(i), p.getY(i), p.getZ(i), 1e-5)
        && near(c, j, -c.getX(i), c.getY(i), c.getZ(i), 1e-5)
        && near(nrm, j, -nrm.getX(i), nrm.getY(i), nrm.getZ(i), 1e-4);
    }
    if (!found) unmatched.push(i);
  }
  expect(unmatched).toEqual([]);
});

test('the lower lids rise towards both ends of the eye', () => {
  const p = attr('position'), k = kinds();
  // A ridge of skin in front of the whites at the corners, but not across the iris.
  const front = (x: number) => {
    let z = -Infinity;
    for (let i = 0; i < p.count; i++) {
      if (k[i] !== FACE_KIND.skin || Math.abs(p.getX(i) - x) > 0.009 || Math.abs(p.getY(i) - 2.526) > 0.006) continue;
      z = Math.max(z, p.getZ(i));
    }
    return z;
  };
  expect(front(0.097)).toBeGreaterThan(0.49);
  expect(front(0.223)).toBeGreaterThan(0.49);
  expect(front(0.16)).toBeLessThan(0.51);
});

test('the face surface folds inside the kit cheeks and chin on every edge', () => {
  const t = kitBodies().get('OldClassy_Male')!, g = t.mesh.geometry;
  const skin = t.parts.indexOf('Skin'), pos = g.getAttribute('position'), part = g.getAttribute('part');
  const triangles: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [];
  const at = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, g.index!.getX(i));
  for (let i = 0; i < g.index!.count; i += 3) {
    if (part.getX(g.index!.getX(i)) === skin) triangles.push([at(i), at(i + 1), at(i + 2)]);
  }
  const p = attr('position'), k = kinds(), indices = faceGeometry().index!;
  const outside = new Set<number>();
  for (let i = 0; i < indices.count; i += 3) {
    const a = indices.getX(i), b = indices.getX(i + 1), c = indices.getX(i + 2);
    if (k[a] !== FACE_KIND.skin) continue;
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const key = Math.min(u, v) * p.count + Math.max(u, v);
      if (!outside.delete(key)) outside.add(key);
    }
  }
  const hit = new THREE.Vector3(), ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, 0, 1));
  let checked = 0;
  for (const key of outside) {
    const i = key % p.count;
    if (Math.abs(p.getX(i)) < 0.34 && p.getY(i) > 2.47 && p.getY(i) < 2.64) continue; // seams of the lid spheres
    ray.origin.fromBufferAttribute(p, i);
    expect(triangles.some(([a, b, c]) => ray.intersectTriangle(a, b, c, false, hit)), `vertex ${ray.origin.toArray()}`).toBe(true);
    checked++;
  }
  expect(checked).toBeGreaterThan(60);
});

test('shut, the upper lids hide the whole eye; open, only the upper lids differ from where they are shut', () => {
  const p = attr('position'), c = attr('closed'), k = kinds();
  // The sclera stops at its equator (z 0.47). All eye vertices at and in front of it fit inside a shut lid.
  const eyeKinds = new Set<number>([FACE_KIND.white, FACE_KIND.iris, FACE_KIND.pupil]);
  let worst = 0, checked = 0;
  for (let i = 0; i < p.count; i++) {
    if (!eyeKinds.has(k[i]) || p.getZ(i) < 0.47 - 1e-6) continue;
    checked++;
    const v = v3(p, i);
    worst = Math.max(worst, Math.min(inEllipsoid(v, SHUT(-1)), inEllipsoid(v, SHUT(1))));
  }
  expect(checked).toBeGreaterThan(0);
  expect(worst).toBeLessThan(1);
  // Open: the vertices whose shut place differs are exactly the skin vertices on the open upper lids, some on each
  // side, and shut each lies on its side's shut ellipsoid.
  let lidL = 0, lidR = 0;
  for (let i = 0; i < p.count; i++) {
    const open = v3(p, i), shut = v3(c, i), sd = open.x < 0 ? -1 : 1;
    const onLid = k[i] === FACE_KIND.skin && Math.abs(inEllipsoid(open, OPEN_LID(sd)) - 1) < 1e-3;
    if (!onLid) {
      expect(shut.equals(open), `vertex ${i} moves when shut`).toBe(true);
      continue;
    }
    if (sd < 0) lidL++; else lidR++;
    expect(shut.distanceTo(open), `lid vertex ${i}`).toBeGreaterThan(1e-3);
    expect(Math.abs(inEllipsoid(shut, SHUT(sd)) - 1), `lid vertex ${i} shut`).toBeLessThan(1e-3);
  }
  expect(lidL).toBeGreaterThan(0);
  expect(lidL).toBe(lidR);
});

test('the face fits every body\'s head: where its own features were, no more than a tenth bigger or smaller', () => {
  // Each eye white's centre in the face's own space: the middle of its box (a sphere's vertices are even about it).
  const p = attr('position'), k = kinds();
  const whites = [new THREE.Box3(), new THREE.Box3()];
  for (let i = 0; i < p.count; i++) if (k[i] === FACE_KIND.white) whites[p.getX(i) < 0 ? 0 : 1].expandByPoint(v3(p, i));
  const centres = whites.map((b) => b.getCenter(new THREE.Vector3()));
  expect(centres[0].x).toBeCloseTo(-0.16, 6);
  expect(centres[1].x).toBeCloseTo(0.16, 6);
  expect(kitBodies().size).toBe(BODY_IDS.length);
  for (const [id, t] of kitBodies()) {
    const fit = faceFit(t)!, box = faceBox(t)!;
    expect(fit, id).not.toBeNull();
    expect(box, id).not.toBeNull();
    const s = new THREE.Vector3().setFromMatrixScale(fit).x;
    expect(s, id).toBeGreaterThan(0.9);
    expect(s, id).toBeLessThan(1.1);
    const grown = box.clone().expandByScalar(0.03);
    for (const c of centres) expect(grown.containsPoint(c.clone().applyMatrix4(fit)), `${id}: an eye at ${c.x}`).toBe(true);
  }
  expect(faceFit(kitBodies().get('OldClassy_Male')!)!.equals(new THREE.Matrix4())).toBe(true); // measured on it
}, 60_000);

test('the fit takes FACE_REF to the Face box: its centre and front, scaled by its width', () => {
  const t = kitBodies().get('Casual_Female')!, box = faceBox(t)!, fit = faceFit(t)!;
  const ref = new THREE.Vector3(FACE_REF.x, FACE_REF.y, FACE_REF.front).applyMatrix4(fit);
  const centre = box.getCenter(new THREE.Vector3());
  expect(ref.x).toBeCloseTo(centre.x, 9);
  expect(ref.y).toBeCloseTo(centre.y, 9);
  expect(ref.z).toBeCloseTo(box.max.z, 9);
  const s = new THREE.Vector3().setFromMatrixScale(fit);
  expect(s.x).toBeCloseTo((box.max.x - box.min.x) / FACE_REF.width, 9);
  expect(s.y).toBeCloseTo(s.x, 12);
  expect(s.z).toBeCloseTo(s.x, 12);
  // Only a scale and a move: no turn.
  const q = new THREE.Quaternion();
  fit.decompose(new THREE.Vector3(), q, new THREE.Vector3());
  expect(q.angleTo(new THREE.Quaternion())).toBeCloseTo(0, 9);
}, 60_000);

test('the Face box is the Face part\'s vertices in the mesh\'s space, the same box every time', () => {
  const t = kitBodies().get('OldClassy_Male')!, g = t.mesh.geometry;
  const part = g.getAttribute('part'), pos = g.getAttribute('position'), face = t.parts.indexOf('Face');
  const expected = new THREE.Box3();
  for (let i = 0; i < pos.count; i++) if (part.getX(i) === face) expected.expandByPoint(new THREE.Vector3().fromBufferAttribute(pos, i));
  const box = faceBox(t)!;
  expect(box.equals(expected)).toBe(true);
  box.expandByScalar(1); // a caller's change to its copy does not reach the next
  expect(faceBox(t)!.equals(expected)).toBe(true);
}, 60_000);

test('a body with no Face part has no fit', () => {
  const t = prepareBody(synthBody(['Skin', 'Shirt']));
  expect(t.parts).not.toContain('Face');
  expect(faceBox(t)).toBeNull();
  expect(faceFit(t)).toBeNull();
});
