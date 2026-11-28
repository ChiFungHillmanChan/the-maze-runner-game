import * as THREE from 'three';
import type { BodyTemplate } from '../characters';

// A person's face: eye whites, irises, pupils, upper and lower lids, brows, a nose and a mouth, the mockup's addFace
// (docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-people.html) in its own numbers, in the body mesh's own
// space (front of the head at about z 0.5, eyes at y 2.55). One geometry serves every face; each body's head takes it
// through faceFit, which moves the mockup's face from where it sat on OldClassy_Male onto that body's Face part.

/** What each vertex of the face is, as its `faceKind` attribute holds it. */
export const FACE_KIND = { white: 0, iris: 1, pupil: 2, skin: 3, brow: 4, lip: 5 } as const;
type FaceKind = (typeof FACE_KIND)[keyof typeof FACE_KIND];

/**
 * Each blob's sphere: 16 × 10 segments, 288 triangles, where the mockup's 28 × 18 make 952 (ruling F8). Seventeen
 * blobs and the lip tube make 5,152 triangles a face.
 */
const SPHERE = { width: 16, height: 10 } as const;
/** The upper lip: a tube on a Bezier, as the mockup's. */
const LIP_TUBE = { segments: 16, radius: 0.009, round: 8 } as const;

/** A shape of the face: its geometry (position, normal, index), its kind, and where its vertices go with the eyes shut. */
interface Piece {
  geometry: THREE.BufferGeometry;
  kind: FaceKind;
  /** The positions with the eyes shut; null where they are the open ones. */
  closed: THREE.BufferAttribute | null;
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

/** The face's shapes, each side's from `sd = ±1`, in addFace's order and numbers. */
function pieces(): Piece[] {
  const out: Piece[] = [];
  for (const sd of [-1, 1]) {
    const ex = 0.235 * sd, ey = 2.55;
    out.push(blob(FACE_KIND.white, ex, ey, 0.47, 0.082, 0.056, 0.05));
    out.push(blob(FACE_KIND.iris, ex - 0.006 * sd, ey - 0.004, 0.512, 0.04, 0.04, 0.012));
    out.push(blob(FACE_KIND.pupil, ex - 0.006 * sd, ey - 0.004, 0.523, 0.018, 0.018, 0.004));
    // The upper lid, and where each of its vertices goes when the eye shuts: the same sphere vertex on a fuller, lower
    // ellipsoid in front of the eye, which covers its white, iris and pupil.
    const upper = blob(FACE_KIND.skin, ex, ey + 0.044, 0.476, 0.094, 0.034, 0.05, 0.08 * sd);
    upper.closed = unitSphere().applyMatrix4(blobMatrix(ex, ey, 0.478, 0.092, 0.06, 0.054, 0.08 * sd)).getAttribute('position') as THREE.BufferAttribute;
    out.push(upper);
    out.push(blob(FACE_KIND.skin, ex, ey - 0.05, 0.474, 0.088, 0.018, 0.04, -0.05 * sd)); // the lower lid
    out.push(blob(FACE_KIND.brow, 0.245 * sd, 2.665, 0.5, 0.085, 0.017, 0.016, -0.12 * sd));
  }
  // The nose: its ridge, its tip and the two nostrils.
  out.push(blob(FACE_KIND.skin, 0, 2.43, 0.494, 0.046, 0.115, 0.05));
  out.push(blob(FACE_KIND.skin, 0, 2.345, 0.518, 0.05, 0.035, 0.04));
  for (const sd of [-1, 1]) out.push(blob(FACE_KIND.skin, 0.042 * sd, 2.352, 0.5, 0.028, 0.024, 0.03));
  // The mouth: the upper lip's tube and the lower lip.
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-0.078, 2.248, 0.494), new THREE.Vector3(0, 2.236, 0.505), new THREE.Vector3(0.078, 2.248, 0.494));
  out.push({ geometry: new THREE.TubeGeometry(curve, LIP_TUBE.segments, LIP_TUBE.radius, LIP_TUBE.round, false), kind: FACE_KIND.lip, closed: null });
  out.push(blob(FACE_KIND.lip, 0, 2.222, 0.492, 0.055, 0.016, 0.014));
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
  let v = 0, at = 0;
  for (const p of parts) {
    const pos = p.geometry.getAttribute('position'), nrm = p.geometry.getAttribute('normal'), src = p.geometry.index!;
    const shut = p.closed ?? pos;
    for (let i = 0; i < pos.count; i++) {
      const o = 3 * (v + i);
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
