import * as THREE from 'three';
import { PROPORTIONS, type BodyTemplate } from '../characters';

// A person's face: eye whites, irises, pupils, upper and lower lids, brows, a nose and a mouth, the mockup's addFace
// (docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-people.html) in its own numbers, in the body mesh's own
// space (front of the head at about z 0.5, eyes at y 2.55). One geometry serves every face; each body's head takes it
// through faceFit, which moves the mockup's face from where it sat on OldClassy_Male onto that body's Face part.

/** What each vertex of the face is, as its `faceKind` attribute holds it. */
export const FACE_KIND = { white: 0, iris: 1, pupil: 2, skin: 3, brow: 4, lip: 5 } as const;
type FaceKind = (typeof FACE_KIND)[keyof typeof FACE_KIND];

/**
 * Eight 288-triangle spheres, two 288-triangle sockets, two 120-triangle brows, two 144-triangle ears,
 * a 400-triangle mouth and the 1,120-triangle skin surface cost 4,928 triangles in all.
 */
const EYE_X = 0.16;
const MOUTH_HALF = 0.115;
const SPHERE = { width: 16, height: 10 } as const;

/** A shape of the face: its geometry (position, normal, index), its kind, and where its vertices go with the eyes shut. */
interface Piece {
  geometry: THREE.BufferGeometry;
  kind: FaceKind;
  /** The positions with the eyes shut; null where they are the open ones. */
  closed: THREE.BufferAttribute | null;
  socket?: boolean;
  ear?: boolean;
}

const unitSphere = (): THREE.BufferGeometry => new THREE.SphereGeometry(1, SPHERE.width, SPHERE.height);

/** The mockup's blob: a unit sphere scaled, turned about z, then moved (one matrix, so its floats round once). */
const blobMatrix = (x: number, y: number, z: number, sx: number, sy: number, sz: number, rz: number): THREE.Matrix4 =>
  new THREE.Matrix4().makeTranslation(x, y, z)
    .multiply(new THREE.Matrix4().makeRotationZ(rz))
    .multiply(new THREE.Matrix4().makeScale(sx, sy, sz));

function blob(kind: FaceKind, x: number, y: number, z: number, sx: number, sy: number, sz: number, rz = 0): Piece {
  return { geometry: unitSphere().applyMatrix4(blobMatrix(x, y, z, sx, sy, sz, rz)), kind, closed: null };
}

// All sixteen skulls share a shallow curve from z = 0.491 at the nose to z = 0.473 at x = ±0.20.
// Fold one sheet into that plane at the temples, forehead and under the chin. Raised cheeks flow into
// the bridge of the nose, with a hollow under each nostril. All this runs once on the shared mesh.
const widthAt = (y: number) => Math.min(1, (y - 2.1) / 0.26);
function skinDepth(x: number, y: number): number {
  const a = Math.abs(x);
  const lobe = (cx: number, cy: number, rx: number, ry: number) =>
    Math.exp(-(((a - cx) / rx) ** 2 + ((y - cy) / ry) ** 2));
  const jaw = Math.max(0, 2.25 - y);
  const base = 0.496 - 0.47 * a * a - 1.86 * Math.max(0, a - 0.16) ** 2 - 1.7 * Math.max(0, y - 2.64) ** 2
    - 8.0 * jaw * jaw - 1.8 * a * jaw - 0.036 * (a / (0.36 * widthAt(y))) ** 8;
  const bone = 0.018 * lobe(0.202, 2.431, 0.111, 0.086) + 0.016 * lobe(EYE_X, 2.655, 0.126, 0.06)
    + 0.018 * lobe(0, 2.18, 0.12, 0.04) - 0.01 * lobe(0, 2.225, 0.115, 0.03);
  const bridge = 0.048 * lobe(0, 2.448, 0.058, 0.145) + 0.048 * lobe(0, 2.369, 0.043, 0.041);
  const wings = 0.024 * lobe(0.055, 2.351, 0.03, 0.028) - 0.011 * lobe(0.039, 2.327, 0.018, 0.014);
  const philtrum = 0.002 * lobe(0.025, 2.291, 0.018, 0.038) - 0.001 * lobe(0, 2.289, 0.018, 0.032);
  return base + bone + bridge + wings + philtrum;
}

// Three multiplies skinned normals by the head's scale but instanced normals by its inverse.
// Pre-compensate the shared surface once, leaving the sculpted nose's own normals intact.
const SKULL_X = (PROPORTIONS.head / PROPORTIONS.depth) ** 2;
const SKULL_Y = (PROPORTIONS.crown / PROPORTIONS.depth) ** 2;

// The kit's normals spread more quickly towards the corners of the jaw than across the forehead.
// Match those slopes as the face recedes into the skull, including the outside of both eye sockets.
function skinNormal(n: THREE.Vector3, x: number, y: number): void {
  const a = Math.abs(x), jaw = Math.max(0, 2.39 - y);
  const nx = (1.35 + 5.4 * jaw) * x + Math.sign(x) * 1.44 * Math.max(0, a - 0.215 + 0.27 * jaw);
  const ny = 0.61 * Math.max(0, y - 2.59) - (1.54 + 4.1 * a) * Math.max(0, 2.34 - y)
    - 4.0 * Math.max(0, 2.21 - y) - 1.56 * Math.max(0, a - 0.19) * Math.min(1, Math.max(0, (2.49 - y) / 0.11));
  const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
  // Use the sculpted normals across the nose and inside the cheeks. The edge turns back
  // through the skull, so a derivative out there would leave a line across the jaw.
  const h = 0.004;
  n.set(skinDepth(x - h, y) - skinDepth(x + h, y), skinDepth(x, y - h) - skinDepth(x, y + h), 2 * h).normalize();
  const bridge = Math.exp(-((a / 0.119) ** 4 + ((y - 2.427) / 0.151) ** 4));
  const cheek = 0.42 * Math.exp(-(((a - 0.153) / 0.061) ** 2 + ((y - 2.453) / 0.077) ** 2));
  const t = Math.min(1, bridge + cheek);
  n.set(SKULL_X * nx * (1 - t) + n.x * t, SKULL_Y * ny * (1 - t) + n.y * t, nz * (1 - t) + n.z * t).normalize();
}

/** Closest spacing on the bridge and at the tip. Mirror the diagonals as well as the vertices. */
function contours(): Piece {
  const right = [0, 0.014, 0.027, 0.04, 0.054, 0.069, 0.086, 0.11, 0.145, 0.178, 0.21, 0.24, 0.277, 0.314, 0.36];
  const rows = [2.14, 2.16, 2.18, 2.21, 2.236, 2.267, 2.29, 2.31, 2.326, 2.34, 2.356, 2.373, 2.395,
    2.427, 2.46, 2.495, 2.55, 2.6, 2.635, 2.667, 2.742];
  const half = right.length - 1, width = 2 * half + 1;
  const position = new Float32Array(3 * width * rows.length), normal = new Float32Array(position.length);
  const index: number[] = [], n = new THREE.Vector3();
  for (let row = 0; row < rows.length; row++) {
    for (let col = -half; col <= half; col++) {
      const i = row * width + col + half, y = rows[row], x = Math.sign(col) * right[Math.abs(col)] * widthAt(y);
      position.set([x, y, skinDepth(x, y)], 3 * i);
      skinNormal(n, x, y);
      n.toArray(normal, 3 * i);
      if (row === 0 || col === -half) continue;
      const lowerLeft = i - width - 1, lowerRight = i - width, upperLeft = i - 1;
      if (col > 0) index.push(lowerLeft, lowerRight, i, i, upperLeft, lowerLeft);
      else index.push(lowerLeft, lowerRight, upperLeft, lowerRight, i, upperLeft);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(index), 1));
  return { geometry, kind: FACE_KIND.skin, closed: null };
}

const SOCKET_STEPS = 24;
/** The lower lid continues around the eye and tucks the moving upper lid into the brow. */
function socket(ex: number, ey: number): Piece {
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  const normal = new THREE.Vector3();
  const rings = [0, 0.052, 0.14, 0.31, 0.55, 0.78, 1];
  for (let row = 0; row < rings.length; row++) {
    const t = rings[row];
    for (let i = 0; i < SOCKET_STEPS; i++) {
      const theta = 2 * Math.PI * i / SOCKET_STEPS;
      const u = Math.cos(theta), v = Math.sin(theta);
      const dx = u * (0.077 + 0.047 * t);
      const dy = v * ((v > 0 ? 0.022 : 0.031) * (1 - 0.36 * u * u) + 0.082 * t) + 0.005 * u * Math.sign(ex);
      const x = ex + dx, y = ey + dy;
      const surface = skinDepth(x, y);
      // Continue past the edge of the white even on the long outer triangles, where the arc is steep.
      const eyeSq = 1 - (dx / 0.092) ** 2 - (dy / 0.064) ** 2;
      const eye = eyeSq < 0 ? surface : 0.47 + 0.05 * Math.sqrt(eyeSq);
      const s = Math.sin(0.08) * Math.sign(ex), c = Math.cos(0.08);
      // A little wider than the moving lid to leave room between the two triangulated surfaces.
      const lidSq = 1 - ((c * dx + s * (dy - 0.044)) / 0.101) ** 2 - ((c * (dy - 0.044) - s * dx) / 0.040) ** 2;
      const lid = lidSq < 0 ? surface : 0.476 + 0.05 * Math.sqrt(lidSq);
      // Enclose the moving iris as well as the white. Its edge would otherwise poke through
      // the lower lid and turn the almond opening into a circle when looking down.
      const cornea = 0.529 - 4.8 * dx * dx - 0.055 * t;
      const z = Math.max(surface, eye, lid, cornea) + (row === 0 ? 0.0015 : 0.006);
      positions.push(x, y, row === rings.length - 1 ? surface - 0.025 : z);
      const rim = (row === 0 ? -0.27 : row === 1 ? -0.10 : 0.14) * Math.max(0, 1 - 1.72 * t);
      skinNormal(normal, x, y);
      normal.set(normal.x + u * rim, normal.y + v * rim, normal.z).normalize();
      normals.push(normal.x, normal.y, normal.z);
      if (row === 0) continue;
      const a = row * SOCKET_STEPS + i, b = row * SOCKET_STEPS + (i + 1) % SOCKET_STEPS;
      indices.push(a - SOCKET_STEPS, a, b, b, b - SOCKET_STEPS, a - SOCKET_STEPS);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return { geometry, kind: FACE_KIND.skin, closed: null, socket: true };
}

const browArch = (u: number) => 2.648 + 0.010 * u - 0.013 * u * u - 0.049 * Math.max(0, u - 0.38) ** 2;
const browHeight = (u: number) => 0.014 - 0.006 * u;

/** Narrow the outer brow and arch it back round the temples. */
function eyebrow(side: number): Piece {
  const geometry = new THREE.SphereGeometry(1, 12, 6);
  const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal');
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * side, x = side * (EYE_X - 0.002 + 0.103 * u);
    const y = browArch(u) + browHeight(u) * p.getY(i);
    const z = skinDepth(x, y) + 0.003 + 0.006 * p.getZ(i);
    // The hairs lie along the forehead. A rounded highlight on the top would read as a solid rim.
    skinNormal(v, x, y);
    v.y += 0.16 * p.getY(i);
    v.normalize();
    n.setXYZ(i, v.x, v.y, v.z);
    p.setXYZ(i, x, y, z);
  }
  return { geometry, kind: FACE_KIND.brow, closed: null };
}

// Cross section from the lower lip, across the dark seam, up to the bow.
// Height, depth, slope of the normal, tint and share of the opening carried by the vertex.
const LIP_ROWS = [
  [-0.022, 0.001, -0.25, 0.80, 1],
  [-0.017, 0.010, -0.47, 0.89, 1],
  [-0.010, 0.015, 0.14, 1.14, 1],
  [-0.005, 0.012, 0.34, 0.90, 1],
  [-0.002, 0.007, 0.01, 0.13, 1],
  [0, 0.005, 0, 0.045, 0.5],
  [0.002, 0.007, -0.1, 0.11, 0],
  [0.005, 0.012, -0.54, 0.63, 0],
  [0.010, 0.014, -0.18, 0.83, 0],
  [0.015, 0.009, 0.21, 0.91, 0],
  [0.018, 0.001, 0.15, 0.86, 0],
] as const;
const LIP_COLUMNS = 21;

/** Both lips are one continuous surface, including the opening. The two corners stay on the cheeks. */
function mouth(): Piece {
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  const normal = new THREE.Vector3();
  for (let row = 0; row < LIP_ROWS.length; row++) {
    const [height, depth, slope] = LIP_ROWS[row];
    for (let i = 0; i < LIP_COLUMNS; i++) {
      const u = (i - 10) / 10, x = MOUTH_HALF * u;
      const round = 1 - u * u;
      const bow = Math.exp(-(((Math.abs(u) - 0.28) / 0.19) ** 2));
      const seam = 2.236 + 0.006 * u * u - 0.002 * bow;
      const y = seam + height * (0.05 + 0.95 * round) * (height > 0 ? 0.83 + 0.46 * bow : 1);
      const z = skinDepth(x, seam) + 0.004 + depth * round;
      positions.push(x, y, z);
      normal.set(0.33 * u, slope * round - 0.12, 1).normalize();
      normals.push(normal.x, normal.y, normal.z);
      if (!i || !row) continue;
      const b = row * LIP_COLUMNS + i;
      indices.push(b - LIP_COLUMNS - 1, b - LIP_COLUMNS, b, b, b - 1, b - LIP_COLUMNS - 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return { geometry, kind: FACE_KIND.lip, closed: null };
}

/** A recessed bowl, raised rim, then a return into the skull. Weld across the back of the ear too. */
function ear(side: number): Piece {
  const steps = 12;
  const rings = [[0.31, 0.515], [0.53, 0.537], [0.68, 0.531], [0.85, 0.558], [1, 0.526], [0.84, 0.469]];
  const positions = [side * 0.506, 2.437, 0.074], index: number[] = [];
  const pole = rings.length * steps + 1;
  function tri(a: number, b: number, c: number): void {
    if (side > 0) index.push(a, b, c);
    else index.push(a, c, b);
  }
  rings.forEach(([radius, x], row) => {
    for (let i = 0; i < steps; i++) {
      const t = i * Math.PI * 2 / steps;
      const y = radius * Math.cos(t), z = radius * Math.sin(t) * (1 + 0.21 * y);
      positions.push(side * (x - 0.037 * z + 0.011 * y), 2.437 + 0.129 * y, 0.074 + 0.088 * z - 0.022 * y);
      const a = 1 + row * steps + i, b = 1 + row * steps + (i + 1) % steps;
      if (row === 0) tri(0, a, b);
      else {
        tri(a - steps, a, b);
        tri(b, b - steps, a - steps);
      }
      if (row === rings.length - 1) tri(b, a, pole);
    }
  });
  positions.push(side * 0.43, 2.437, 0.074);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return { geometry, kind: FACE_KIND.skin, closed: null, ear: true };
}

/** Linear colour multipliers and lower lip travel, baked once into four bytes per shared vertex. */
function paint(detail: Uint8Array, offset: number, piece: Piece, i: number, x: number, y: number): void {
  const kind = piece.kind;
  const a = Math.abs(x);
  let r = 1, g = 1, b = 1, open = 0;
  if (piece.ear) {
    const tint = Math.min(1, Math.max(0, (a - 0.508) / 0.046));
    r = 0.62 + 0.55 * tint;
    g = 0.32 + 0.56 * tint;
    b = 0.29 + 0.53 * tint;
  } else if (kind === FACE_KIND.skin) {
    const lobe = (cx: number, cy: number, rx: number, ry: number) =>
      Math.exp(-(((a - cx) / rx) ** 2 + ((y - cy) / ry) ** 2));
    const cheek = lobe(0.166, 2.435, 0.075, 0.076), nose = lobe(0, 2.36, 0.071, 0.051);
    const fold = lobe(EYE_X, 2.599, 0.078, 0.012), underEye = lobe(EYE_X, 2.498, 0.072, 0.014);
    const shade = 1 - 0.28 * lobe(EYE_X, 2.576, 0.088, 0.062) - 0.65 * lobe(0.041, 2.328, 0.022, 0.012)
      - 0.24 * lobe(0, 2.204, 0.067, 0.015) - 0.25 * fold - 0.085 * underEye
      - 0.11 * lobe(0, 2.289, 0.016, 0.032) - 0.13 * lobe(0.109, 2.244, 0.018, 0.018);
    // The first latitude below the equator becomes the meeting line of the closed lids.
    // Tint the moving mesh itself so the line follows a blink, even seen from the side.
    let rim = piece.socket && i < SOCKET_STEPS ? (y > 2.55 ? 0.075 : 0.47) : 1;
    if (piece.socket && i < 2 * SOCKET_STEPS && y > 2.55) rim *= 0.49;
    if (piece.closed && Math.floor(i / (SPHERE.width + 1)) === SPHERE.height / 2 + 1) {
      rim *= 1 - 0.9 * Math.max(0, 1 - ((a - EYE_X) / 0.082) ** 4);
    }
    r = shade * rim * (1 + 0.075 * cheek + 0.06 * nose);
    g = shade * rim * (1 - 0.133 * cheek - 0.12 * nose - 0.08 * underEye);
    b = shade * rim * (1 - 0.088 * cheek - 0.09 * nose);
  } else if (kind === FACE_KIND.white) {
    const edge = Math.min(1, Math.abs(a - EYE_X) / 0.082);
    const upper = Math.min(1, Math.max(0, (y - 2.521) / 0.046));
    r = 1.06 - 0.39 * upper - 0.12 * edge;
    g = b = r - 0.19 * edge ** 3;
  } else if (kind === FACE_KIND.iris) {
    const radius = Math.hypot(a - EYE_X + 0.006, y - 2.546) / 0.04;
    const rim = Math.min(1, Math.max(0, (radius - 0.75) / 0.19));
    r = g = b = Math.min(1.98, 1.58 + 0.81 * (2.546 - y) / 0.04) * (1 - 0.88 * rim);
  } else if (kind === FACE_KIND.brow) {
    // The fine outer hairs let the underlying skin show through. Use the same four bytes
    // as the rest of the face, with green carrying coverage and red the light along the arch.
    const outer = (a - EYE_X + 0.002) / 0.103;
    const edge = Math.abs(y - browArch(outer)) / browHeight(outer);
    r = b = 0.84 + 0.29 * outer;
    g = Math.max(0, 1 - 0.72 * edge ** 2 - 0.44 * outer ** 4);
  } else if (kind === FACE_KIND.lip) {
    const row = LIP_ROWS[Math.floor(i / LIP_COLUMNS)];
    const span = Math.max(0, 1 - (a / MOUTH_HALF) ** 2);
    r = row[3] * (0.73 + 0.32 * span);
    g = r * 0.67;
    b = r * 0.74;
    open = row[4] * span;
  }
  detail[offset] = Math.round(r * 128);
  detail[offset + 1] = Math.round(g * 128);
  detail[offset + 2] = Math.round(b * 128);
  detail[offset + 3] = Math.round(open * 255);
}

/** Keep the eyelids and blink targets in the original face space. */
function pieces(): Piece[] {
  const out: Piece[] = [];
  for (const sd of [-1, 1]) {
    const ex = EYE_X * sd, ey = 2.55;
    out.push(blob(FACE_KIND.white, ex, ey, 0.47, 0.082, 0.056, 0.05));
    out.push(blob(FACE_KIND.iris, ex - 0.006 * sd, ey - 0.004, 0.512, 0.04, 0.04, 0.012));
    out.push(blob(FACE_KIND.pupil, ex - 0.006 * sd, ey - 0.004, 0.523, 0.018, 0.018, 0.004));
    // The upper lid, and where each of its vertices goes when the eye shuts: the same sphere vertex on a fuller, lower
    // ellipsoid in front of the eye, which covers its white, iris and pupil.
    const upper = blob(FACE_KIND.skin, ex, ey + 0.044, 0.476, 0.094, 0.034, 0.05, 0.08 * sd);
    upper.closed = unitSphere().applyMatrix4(blobMatrix(ex, ey, 0.478, 0.092, 0.06, 0.054, 0.08 * sd)).getAttribute('position') as THREE.BufferAttribute;
    out.push(upper);
    out.push(socket(ex, ey));
    out.push(eyebrow(sd));
    out.push(ear(sd));
  }
  out.push(contours());
  out.push(mouth());
  return out;
}

/** The pieces as one indexed geometry: position, normal, faceKind and closed. */
function merge(parts: readonly Piece[]): THREE.BufferGeometry {
  let vertices = 0, indices = 0;
  for (const p of parts) {
    vertices += p.geometry.getAttribute('position').count;
    indices += p.geometry.index!.count;
  }
  if (vertices > 65535) throw new Error(`faceGeometry: ${vertices} vertices do not fit a 16-bit index`);
  const position = new Float32Array(3 * vertices), normal = new Float32Array(3 * vertices), closed = new Float32Array(3 * vertices);
  const kind = new Uint8Array(vertices), index = new Uint16Array(indices);
  const detail = new Uint8Array(vertices * 4);
  let v = 0, at = 0;
  for (const p of parts) {
    const pos = p.geometry.getAttribute('position'), nrm = p.geometry.getAttribute('normal'), src = p.geometry.index!;
    const shut = p.closed ?? pos;
    for (let i = 0; i < pos.count; i++) {
      const o = 3 * (v + i);
      paint(detail, 4 * (v + i), p, i, pos.getX(i), pos.getY(i));
      position[o] = pos.getX(i); position[o + 1] = pos.getY(i); position[o + 2] = pos.getZ(i);
      normal[o] = nrm.getX(i); normal[o + 1] = nrm.getY(i); normal[o + 2] = nrm.getZ(i);
      closed[o] = shut.getX(i); closed[o + 1] = shut.getY(i); closed[o + 2] = shut.getZ(i);
    }
    kind.fill(p.kind, v, v + pos.count);
    for (let i = 0; i < src.count; i++) index[at++] = src.getX(i) + v;
    v += pos.count;
    p.geometry.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('faceKind', new THREE.BufferAttribute(kind, 1));
  g.setAttribute('faceDetail', new THREE.BufferAttribute(detail, 4, true));
  g.setAttribute('closed', new THREE.BufferAttribute(closed, 3));
  return g;
}

let face: THREE.BufferGeometry | null = null;

/** One geometry for the session: indexed; position, normal, faceKind (Uint8, 1) and closed (Float32, 3: where each vertex is with the eyes shut). */
export function faceGeometry(): THREE.BufferGeometry {
  return (face ??= merge(pieces()));
}

/**
 * The mockup's face's home: OldClassy_Male's Face part's bind box, measured once in its mesh's space (the committed kit,
 * src/render/baked/kit.bin, decoded): the box's centre in x and y, its front (its greatest z) and its width in x. The
 * mockup's numbers were made on that body, so faceFit on it is the identity.
 */
export const FACE_REF = {
  x: 0,
  y: 2.6142948865890503,
  front: 0.5015114545822144,
  width: 0.7375134229660034,
} as const;

/** Each template's Face box, or null for one with no Face part: read from its vertices once. */
const boxes = new WeakMap<BodyTemplate, THREE.Box3 | null>();

function faceBoxOf(t: BodyTemplate): THREE.Box3 | null {
  const known = boxes.get(t);
  if (known !== undefined) return known;
  let box: THREE.Box3 | null = null;
  const face = t.parts.indexOf('Face');
  if (face >= 0) {
    const g = t.mesh.geometry, part = g.getAttribute('part'), pos = g.getAttribute('position');
    if (!part) throw new Error('faceBox: the body has no part attribute');
    const b = new THREE.Box3(), p = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) if (part.getX(i) === face) b.expandByPoint(p.fromBufferAttribute(pos, i));
    if (!b.isEmpty()) box = b;
  }
  boxes.set(t, box);
  return box;
}

/** The Face part's bind box in the mesh's space (a copy, the caller's to change); null with no Face part. */
export function faceBox(t: BodyTemplate): THREE.Box3 | null {
  return faceBoxOf(t)?.clone() ?? null;
}

/**
 * FACE_REF onto faceBox(t): scaled by the box's width over FACE_REF's about FACE_REF's centre and front, then moved to
 * the box's: a face in the mockup's numbers, so multiplied, lands where this body's own features were. Null with no
 * Face part.
 */
export function faceFit(t: BodyTemplate): THREE.Matrix4 | null {
  const box = faceBoxOf(t);
  if (!box) return null;
  const s = (box.max.x - box.min.x) / FACE_REF.width;
  const x = (box.min.x + box.max.x) / 2, y = (box.min.y + box.max.y) / 2, front = box.max.z;
  return new THREE.Matrix4().set(
    s, 0, 0, x - s * FACE_REF.x,
    0, s, 0, y - s * FACE_REF.y,
    0, 0, s, front - s * FACE_REF.front,
    0, 0, 0, 1,
  );
}
