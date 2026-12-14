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
 * Two 288-triangle lids, two 288-triangle irises, two 144-triangle pupils and two 144-triangle whites,
 * two 288-triangle sockets, two 120-triangle brows, two 256-triangle ears,
 * a 448-triangle mouth and the 1,380-triangle skin surface cost 4,884 triangles.
 */
const EYE_X = 0.16;
export const IRIS = { x: EYE_X - 0.006, y: 2.546, radius: 0.04 } as const;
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

// Keep the whole lid as it swings over the eye. Spend the hidden halves of
// the iris and pupil on their visible arcs and the contours at the nose.
function unitSphere(kind: FaceKind = FACE_KIND.skin): THREE.BufferGeometry {
  if (kind === FACE_KIND.skin) return new THREE.SphereGeometry(1, SPHERE.width, SPHERE.height);
  const width = kind === FACE_KIND.iris ? SPHERE.width : SPHERE.width / 2;
  return new THREE.SphereGeometry(1, width, SPHERE.height, 0, Math.PI);
}

/** The mockup's blob: a unit sphere scaled, turned about z, then moved (one matrix, so its floats round once). */
const blobMatrix = (x: number, y: number, z: number, sx: number, sy: number, sz: number, rz: number): THREE.Matrix4 =>
  new THREE.Matrix4().makeTranslation(x, y, z)
    .multiply(new THREE.Matrix4().makeRotationZ(rz))
    .multiply(new THREE.Matrix4().makeScale(sx, sy, sz));

function blob(kind: FaceKind, x: number, y: number, z: number, sx: number, sy: number, sz: number, rz = 0): Piece {
  return { geometry: unitSphere(kind).applyMatrix4(blobMatrix(x, y, z, sx, sy, sz, rz)), kind, closed: null };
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
  const bone = 0.025 * lobe(0.188, 2.434, 0.115, 0.092) + 0.018 * lobe(EYE_X, 2.656, 0.132, 0.057)
    + 0.028 * lobe(0, 2.18, 0.106, 0.046) - 0.008 * lobe(0, 2.211, 0.082, 0.017);
  // Broaden towards the tip. The paired wings turn back into the cheeks and
  // a short central ridge separates the hollows of the nostrils.
  const bridge = 0.055 * lobe(0, 2.449, 0.051, 0.141) + 0.043 * lobe(0, 2.371, 0.05, 0.04);
  const wings = 0.032 * lobe(0.055, 2.353, 0.031, 0.029) - 0.01 * lobe(0.04, 2.333, 0.021, 0.013)
    + 0.006 * lobe(0, 2.334, 0.014, 0.018);
  const philtrum = 0.004 * lobe(0.025, 2.29, 0.016, 0.029) - 0.002 * lobe(0, 2.291, 0.015, 0.027);
  const mouth = 0.011 * lobe(0, 2.258, 0.095, 0.044) - 0.005 * lobe(0.112, 2.249, 0.019, 0.023);
  return base + bone + bridge + wings + philtrum + mouth;
}

// Three multiplies skinned normals by the head's scale but instanced normals by its inverse.
// Pre-compensate the shared surface once, leaving the sculpted nose's own normals intact.
const SKULL_X = (PROPORTIONS.head / PROPORTIONS.depth) ** 2;
const SKULL_Y = (PROPORTIONS.crown / PROPORTIONS.depth) ** 2;

// The kit's normals spread more quickly towards the corners of the jaw than across the forehead.
// Match those slopes as the face recedes into the skull, including the outside of both eye sockets.
function skinNormal(n: THREE.Vector3, x: number, y: number): void {
  const a = Math.abs(x), jaw = Math.max(0, 2.39 - y);
  // The outer cheek turns towards the ear more sharply below the eye.
  // Ease off that extra slope before the socket and the mouth.
  const side = THREE.MathUtils.smoothstep(a, 0.205, 0.284);
  const arch = side * Math.exp(-(((y - 2.394) / 0.059) ** 2));
  const corner = side * Math.exp(-(((y - 2.32) / 0.053) ** 2));
  const nx = (1.35 + 5.4 * jaw) * x + Math.sign(x) * (1.44 * Math.max(0, a - 0.215 + 0.27 * jaw)
    + 0.087 * arch + 0.018 * corner);
  const ny = 0.61 * Math.max(0, y - 2.59) - (1.54 + 4.1 * a) * Math.max(0, 2.34 - y) - 0.021 * arch - 0.039 * corner
    - 4.0 * Math.max(0, 2.21 - y) - 1.56 * Math.max(0, a - 0.19) * Math.min(1, Math.max(0, (2.49 - y) / 0.11));
  const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
  // Use the sculpted normals across the nose and inside the cheeks. The edge turns back
  // through the skull, so a derivative out there would leave a line across the jaw.
  const h = 0.004;
  n.set(skinDepth(x - h, y) - skinDepth(x + h, y), skinDepth(x, y - h) - skinDepth(x, y + h), 2 * h).normalize();
  const bridge = Math.exp(-((a / 0.115) ** 4 + ((y - 2.411) / 0.161) ** 4));
  const cheek = 0.69 * Math.exp(-(((a - 0.158) / 0.068) ** 2 + ((y - 2.46) / 0.068) ** 2));
  const chin = 0.45 * Math.exp(-((a / 0.098) ** 4 + ((y - 2.225) / 0.048) ** 4));
  // A soft turn under the nose leaves the deep shadow to the nostrils.
  const underside = Math.exp(-((a / 0.079) ** 4 + ((y - 2.341) / 0.021) ** 2));
  const t = Math.min(0.92, bridge + cheek + chin) * (1 - 0.39 * underside);
  n.set(SKULL_X * nx * (1 - t) + n.x * t, SKULL_Y * ny * (1 - t) + n.y * t, nz * (1 - t) + n.z * t).normalize();
  // Follow the rounded mandible as the chin patch goes back under the skin.
  const blend = (1 - THREE.MathUtils.smoothstep(y - 0.53 * a, 2.17, 2.216))
    * (1 - THREE.MathUtils.smoothstep(y, 2.29, 2.347));
  if (blend) {
    const sx = (2.09 + 0.33 * Math.max(0, 1 - a / 0.12)) * x;
    const sy = -0.296 - 4.43 * Math.max(0, 2.246 - y) + 1.44 * Math.max(0, y - 2.297);
    const sz = Math.sqrt(Math.max(0, 1 - sx * sx - sy * sy));
    n.set(n.x * (1 - blend) + sx * (PROPORTIONS.head / PROPORTIONS.depth) * blend,
      n.y * (1 - blend) + sy * (PROPORTIONS.crown / PROPORTIONS.depth) * blend, n.z * (1 - blend) + sz * blend).normalize();
  }
}

/** Closest spacing on the bridge and at the tip. Mirror the diagonals as well as the vertices. */
function contours(): Piece {
  const right = [0, 0.014, 0.027, 0.04, 0.047, 0.054, 0.069, 0.086, 0.11, 0.145, 0.178, 0.21, 0.24, 0.277, 0.314, 0.36];
  const rows = [2.14, 2.16, 2.18, 2.21, 2.236, 2.267, 2.29, 2.31, 2.319, 2.326, 2.333, 2.34, 2.348, 2.356, 2.373, 2.395,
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
  const rings = [0, 0.056, 0.135, 0.25, 0.41, 0.72, 1];
  for (let row = 0; row < rings.length; row++) {
    const t = rings[row];
    for (let i = 0; i < SOCKET_STEPS; i++) {
      const theta = 2 * Math.PI * i / SOCKET_STEPS;
      const u = Math.cos(theta), v = Math.sin(theta);
      const outer = u * Math.sign(ex);
      const dx = u * (0.075 + 0.049 * t);
      // The arch peaks a little inside the iris. Lower lid and inner corner
      // turn down gently, the outer corner turns up towards the temple.
      const arch = (v > 0 ? 0.015 - 0.005 * outer : 0.031 + 0.005 * outer) * (1 - 0.49 * u * u);
      // Cover the outer pole of the moving lid, including its upward tilt
      // towards the temple. Otherwise a corner peeks out below the eyebrow.
      const temple = t > 0.5 ? 0.028 * Math.max(0, outer) * Math.max(0, v) : 0;
      const dy = v * (arch + 0.082 * t) + 0.006 * outer - 0.002 * u * u + temple;
      const x = ex + dx, y = ey + dy;
      const surface = skinDepth(x, y);
      // Continue past the edge of the white even on the long outer triangles, where the arc is steep.
      const eyeSq = 1 - (dx / 0.092) ** 2 - (dy / 0.064) ** 2;
      const eye = eyeSq < 0 ? surface : 0.47 + 0.05 * Math.sqrt(eyeSq);
      const s = Math.sin(0.08) * Math.sign(ex), c = Math.cos(0.08);
      // A little wider than the moving lid to leave room between the two triangulated surfaces.
      const lidSq = 1 - ((c * dx + s * (dy - 0.044)) / 0.105) ** 2 - ((c * (dy - 0.044) - s * dx) / 0.043) ** 2;
      const lid = lidSq < 0 ? surface : 0.476 + 0.05 * Math.sqrt(lidSq);
      // The closing lid is deeper and rounder. Keep its corners under the
      // socket for the entire sweep, including the lift in the blink shader.
      const shutSq = 1 - ((c * dx + s * dy) / 0.096) ** 2 - ((c * dy - s * dx) / 0.064) ** 2;
      const shut = shutSq < 0 ? surface : 0.481 + 0.054 * Math.sqrt(shutSq);
      // Enclose the moving iris as well as the white. Its edge would otherwise poke through
      // the lower lid and turn the almond opening into a circle when looking down.
      const cornea = 0.529 - 4.8 * dx * dx - 0.055 * t;
      // Rounded free edge, tucked crease, then a return over the brow ridge.
      // Fold along the arch itself so it disappears gently at both corners.
      const fold = Math.max(0, v) * (row === 2 ? 0.003 : row === 3 ? -0.004 : 0);
      const z = Math.max(surface, eye, lid, shut, cornea) + (row === 0 ? 0.0015 : 0.006) + fold;
      positions.push(x, y, row === rings.length - 1 ? surface - 0.035 : z);
      const rim = (row === 0 ? -0.27 : row === 1 ? -0.10 : 0.14) * Math.max(0, 1 - 1.72 * t);
      skinNormal(normal, x, y);
      normal.set(normal.x + u * rim, normal.y + v * rim + 24 * fold, normal.z).normalize();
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

const browArch = (u: number) => 2.647 + 0.012 * u - 0.01 * u * u - 0.073 * Math.max(0, u - 0.35) ** 2;
const browHeight = (u: number) => (0.016 - 0.005 * u) * (1 - 0.75 * u ** 4);

/** A ribbon on the brow ridge. Spend the old ellipsoid's hidden triangles
 * on the changing direction of the hairs as they sweep out to the temple. */
function eyebrow(side: number): Piece {
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  const columns = 16, normal = new THREE.Vector3();
  for (let row = 0; row <= 4; row++) {
    const v = row / 2 - 1;
    for (let col = 0; col < columns; col++) {
      const t = 2 * col / (columns - 1) - 1;
      const u = t + 0.092 * v * (1 - t * t);
      const x = side * (EYE_X - 0.002 + 0.103 * u);
      const y = browArch(u) + browHeight(u) * v;
      const z = skinDepth(x, y) + 0.003 + 0.006 * (1 - t * t) * (1 - v * v);
      positions.push(x, y, z);
      skinNormal(normal, x, y);
      normal.y += 0.09 * v;
      normal.normalize();
      normals.push(normal.x, normal.y, normal.z);
      if (col === 0 || row === 0) continue;
      const i = row * columns + col;
      if (side > 0) indices.push(i - columns - 1, i - columns, i, i, i - 1, i - columns - 1);
      else indices.push(i - columns - 1, i, i - columns, i, i - columns - 1, i - 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return { geometry, kind: FACE_KIND.brow, closed: null };
}

// Cross section from the lower lip, across the dark seam, up to the bow.
// Height, depth, slope of the normal, tint, opening weight and optional enamel brightness.
const LIP_ROWS = [
  [-0.028, 0.001, -0.25, 1.05, 1],
  [-0.022, 0.009, -0.43, 0.97, 1],
  [-0.014, 0.016, 0.04, 1.16, 1],
  [-0.008, 0.015, 0.3, 1.15, 1],
  [-0.002, 0.009, 0.04, 0.58, 1],
  [-0.0014, 0.006, 0, 0.072, 0.90],
  [-0.0008, 0.005, 0, 0.042, 0.44],
  [-0.0002, 0.005, 0, 0.049, 0.32, 1.22],
  [0.0004, 0.006, 0, 0.055, 0.16, 0.95],
  [0.0011, 0.007, 0, 0.063, 0.07],
  [0.002, 0.008, -0.1, 0.36, 0],
  [0.006, 0.014, -0.38, 0.78, 0],
  [0.014, 0.016, -0.24, 0.93, 0],
  [0.019, 0.010, 0.12, 1.08, 0],
  [0.024, 0.001, 0.15, 1.14, 0],
] as const;
const LIP_COLUMNS = 17;

/** Both lips are one continuous surface, including the opening. The two corners stay on the cheeks. */
function mouth(): Piece {
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  const normal = new THREE.Vector3();
  for (let row = 0; row < LIP_ROWS.length; row++) {
    const [height, depth, slope] = LIP_ROWS[row];
    for (let i = 0; i < LIP_COLUMNS; i++) {
      const u = 2 * i / (LIP_COLUMNS - 1) - 1, x = MOUTH_HALF * u;
      const round = 1 - u * u;
      const bow = Math.exp(-(((Math.abs(u) - 0.28) / 0.19) ** 2));
      const seam = 2.247 + 0.003 * u * u + 0.003 * bow;
      const y = seam + height * (0.05 + 0.95 * round) * (height > 0 ? 0.8 + 0.33 * bow : 1);
      const z = skinDepth(x, y) + 0.002 + depth * round;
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

// Radius and distance from the centre of the head. The outer helix and the
// smaller antihelix meet at the lobe instead of forming two concentric hoops.
const EAR_RINGS = [
  [0.22, 0.507], [0.37, 0.518], [0.5, 0.527], [0.66, 0.524],
  [0.76, 0.542], [0.87, 0.55], [1, 0.526], [0.81, 0.464],
] as const;
const EAR_STEPS = 16;

/** Closed cartilage surface with an offset opening, raised front flap and soft lobe. */
function ear(side: number): Piece {
  const steps = EAR_STEPS;
  const positions = [side * 0.493, 2.421, 0.089], index: number[] = [];
  const pole = EAR_RINGS.length * steps + 1;
  function tri(a: number, b: number, c: number): void {
    if (side > 0) index.push(a, b, c);
    else index.push(a, c, b);
  }
  EAR_RINGS.forEach(([radius, x], row) => {
    for (let i = 0; i < steps; i++) {
      const t = i * Math.PI * 2 / steps;
      const y = radius * Math.cos(t), z = radius * Math.sin(t) * (1 + 0.21 * y);
      const inner = 1 - radius;
      const ridge = row === 2 ? 0.022 * Math.max(0, Math.cos(t + 1.05)) : 0;
      const tragus = row === 1 ? 0.029 * Math.max(0, Math.sin(t - 0.4)) ** 8 : 0;
      const lobe = Math.max(0, -Math.cos(t)) ** 5;
      const depth = x + ridge + tragus + 0.61 * lobe * (0.536 - x);
      positions.push(side * (depth - 0.038 * z + 0.013 * y), 2.437 + 0.129 * y - 0.016 * inner,
        0.074 + 0.091 * z - 0.022 * y + 0.015 * inner);
      const a = 1 + row * steps + i, b = 1 + row * steps + (i + 1) % steps;
      if (row === 0) tri(0, a, b);
      else {
        tri(a - steps, a, b);
        tri(b, b - steps, a - steps);
      }
      if (row === EAR_RINGS.length - 1) tri(b, a, pole);
    }
  });
  positions.push(side * 0.395, 2.437, 0.074);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return { geometry, kind: FACE_KIND.skin, closed: null, ear: true };
}

/** Linear colour multipliers, with the fourth byte storing lip travel on the
 * mouth and the resting upper lash mask on the sockets. */
function paint(detail: Uint8Array, offset: number, piece: Piece, i: number, x: number, y: number): void {
  const kind = piece.kind;
  const a = Math.abs(x);
  let r = 1, g = 1, b = 1, expression = 0;
  if (piece.ear) {
    const rim = Math.min(1, Math.max(0, (a - 0.504) / 0.05));
    const canal = i === 0 ? 0.27 : i <= EAR_STEPS ? 0.69 + 0.31 * rim : 1;
    r = (0.74 + 0.38 * rim) * canal;
    g = (0.51 + 0.41 * rim) * canal;
    b = (0.49 + 0.41 * rim) * canal;
  } else if (kind === FACE_KIND.skin) {
    const lobe = (cx: number, cy: number, rx: number, ry: number) =>
      Math.exp(-(((a - cx) / rx) ** 2 + ((y - cy) / ry) ** 2));
    const cheek = lobe(0.177, 2.428, 0.082, 0.077), nose = lobe(0, 2.361, 0.078, 0.052);
    const underEye = lobe(0.145, 2.502, 0.076, 0.016);
    const wing = lobe(0.078, 2.338, 0.018, 0.03), tip = lobe(0, 2.373, 0.043, 0.023);
    const nostril = lobe(0.042, 2.330, 0.014, 0.0075);
    const smile = lobe(0.105 + 0.45 * (2.289 - y), 2.289, 0.024, 0.059);
    // Keep the socket, the nose and the corners of the lips legible in
    // ambient light. The blend goes back to the kit's skin at the temples.
    const shade = 1 - 0.38 * lobe(EYE_X, 2.58, 0.085, 0.057) - 0.78 * nostril - 0.11 * wing + 0.065 * tip
      - 0.17 * lobe(0, 2.211, 0.067, 0.016) - 0.14 * underEye
      - 0.1 * lobe(0, 2.294, 0.014, 0.021) - 0.22 * lobe(0.109, 2.249, 0.018, 0.018) - 0.12 * smile;
    // The first latitude below the equator becomes the meeting line of the closed lids.
    // Tint the moving mesh itself so the line follows a blink, even seen from the side.
    let rim = 1;
    if (piece.socket) {
      const row = Math.floor(i / SOCKET_STEPS);
      const curve = Math.sin(i * 2 * Math.PI / SOCKET_STEPS);
      if (row === 0) rim = curve > 0.01 ? 0.027 : 0.33;
      if (row === 1) rim = curve > 0.01 ? 0.26 : 1.11;
      if (row <= 1 && curve > 0.01) expression = 1;
      if (row === 2) rim += 0.21 * Math.max(0, curve);
      if (row === 3) rim -= 0.58 * Math.max(0, curve);
    }
    if (piece.closed && Math.floor(i / (SPHERE.width + 1)) === SPHERE.height / 2 + 1) {
      rim *= 1 - 0.9 * Math.max(0, 1 - ((a - EYE_X) / 0.082) ** 4);
    }
    const warmth = cheek + 0.58 * nose + 0.75 * lobe(0.091, 2.543, 0.021, 0.018);
    r = shade * rim * (1 + 0.075 * warmth);
    g = shade * rim * (1 - 0.16 * warmth - 0.08 * underEye);
    b = shade * rim * (1 - 0.086 * warmth + 0.056 * underEye);
    // The colour must reach the kit's unpainted skin before the two
    // surfaces meet. Keep the moving eyelid and lash line independent.
    if (!piece.closed && (!piece.socket || i >= 3 * SOCKET_STEPS)) {
      const inside = (1 - THREE.MathUtils.smoothstep(a, 0.198, 0.255))
        * THREE.MathUtils.smoothstep(y - 0.38 * a, 2.19, 2.223)
        * (1 - THREE.MathUtils.smoothstep(y, 2.66, 2.72));
      r = 1 + (r - 1) * inside;
      g = 1 + (g - 1) * inside;
      b = 1 + (b - 1) * inside;
    }
  } else if (kind === FACE_KIND.white) {
    const edge = Math.min(1, Math.abs(a - EYE_X) / 0.082);
    const upper = Math.min(1, Math.max(0, (y - 2.529) / 0.039));
    r = 0.81 - 0.38 * upper - 0.2 * edge;
    g = b = r - 0.15 * edge ** 3;
  } else if (kind === FACE_KIND.iris) {
    const u = (a - IRIS.x) / IRIS.radius, v = (y - IRIS.y) / IRIS.radius;
    const radius = Math.hypot(u, v);
    const rim = Math.min(1, Math.max(0, (radius - 0.7) / 0.23));
    const spoke = Math.sin(9 * Math.atan2(v, u));
    const warmth = Math.max(0, 1 - ((radius - 0.55) / 0.23) ** 2);
    const ring = Math.max(0.06, Math.min(1.55, 1.02 - 0.93 * v + 0.22 * spoke)) * (1 - 0.85 * rim);
    r = ring * (1 + warmth * 0.19);
    g = ring;
    b = ring * (1 - warmth * 0.18);
  } else if (kind === FACE_KIND.brow) {
    // The fine outer hairs let the underlying skin show through. Use the same four bytes
    // as the rest of the face, with green carrying coverage and red the light along the arch.
    const outer = (a - EYE_X + 0.002) / 0.103;
    const edge = Math.abs(y - browArch(outer)) / browHeight(outer);
    r = b = 0.72 + 0.22 * outer;
    g = Math.max(0, 1 - 0.85 * edge ** 2 - 0.72 * outer ** 4);
  } else if (kind === FACE_KIND.lip) {
    const row = LIP_ROWS[Math.floor(i / LIP_COLUMNS)];
    const span = Math.max(0, 1 - (a / MOUTH_HALF) ** 2);
    r = row[3] * (0.73 + 0.32 * span);
    const softEdge = Math.abs(1 - 2 * Math.floor(i / LIP_COLUMNS) / (LIP_ROWS.length - 1)) ** 4;
    g = r * (0.79 + 0.38 * softEdge);
    b = r * (0.92 + 0.27 * softEdge);
    // Two closely spaced rows separate as the lower lip opens. The blue
    // channel marks the recessed upper teeth, red carries their brightness.
    if (row[5] !== undefined) {
      r = row[5] * ((i % LIP_COLUMNS) % 2 ? 1 : 0.85);
      g = 0;
      b = 255 / 128;
    }
    expression = row[4] * span;
  }
  detail[offset] = Math.round(r * 128);
  detail[offset + 1] = Math.round(g * 128);
  detail[offset + 2] = Math.round(b * 128);
  detail[offset + 3] = Math.round(expression * 255);
}

/** Keep the eyelids and blink targets in the original face space. */
function pieces(): Piece[] {
  const out: Piece[] = [];
  for (const sd of [-1, 1]) {
    const ex = EYE_X * sd, ey = 2.55;
    out.push(blob(FACE_KIND.white, ex, ey, 0.47, 0.082, 0.056, 0.05));
    out.push(blob(FACE_KIND.iris, IRIS.x * sd, IRIS.y, 0.512, IRIS.radius, IRIS.radius, 0.012));
    out.push(blob(FACE_KIND.pupil, IRIS.x * sd, IRIS.y, 0.523, 0.018, 0.018, 0.004));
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
      if (p.kind === FACE_KIND.iris || p.kind === FACE_KIND.pupil) {
        // One cornea over both surfaces. Give the same point the same normal
        // either side of the pupil rim, even when a blink sinks the pupil.
        const nx = (pos.getX(i) - IRIS.x * Math.sign(pos.getX(i))) * 12;
        const ny = (pos.getY(i) - IRIS.y) * 14;
        normal[o] = nx; normal[o + 1] = ny; normal[o + 2] = Math.sqrt(1 - nx * nx - ny * ny);
      } else {
        normal[o] = nrm.getX(i); normal[o + 1] = nrm.getY(i); normal[o + 2] = nrm.getZ(i);
      }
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
