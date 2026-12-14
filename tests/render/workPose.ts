import * as THREE from 'three';
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';
import type { BodyId } from '../../src/people/bodies';
import { faceGeometry } from '../../src/render/figure/faceGeometry';
import { faceAnchor } from '../../src/render/figure/faceLayer';
import { applyProportions, makePerson, proportionBones, type CharacterKit, type ProportionBones } from '../../src/render/characters';

// A real body posed in a clip and measured, for the work motions' gate (tests/render/workClips): one person of the kit
// at the origin facing +z, the people's proportions set after each mixer step as a frame sets them, and its skinned
// vertices read where the pose puts them. Lengths are metres; the figure's right is −x. For tests.

const PALETTE = { skin: 0, hair: 0, shirt: 0, trousers: 0, accent: 0 };

/** The bones whose vertices are the hands and forearms: what must stay out of the head and the trunk. */
export const ARM_BONES: readonly string[] = ['FistL', 'FistR', 'LowerArmL', 'LowerArmR'];
/**
 * The bones whose vertices are the trunk, from the pelvis (the pack's Body and Hips) to the neck. The Shoulder bones
 * are in it: on this rig they carry the flanks of the chest, not the arm.
 */
export const TRUNK_BONES: readonly string[] = ['Body', 'Hips', 'Abdomen', 'Torso', 'Neck', 'ShoulderL', 'ShoulderR'];
/** A head's clearance is not measured past this (m): further off, a reading says only "at least this". */
export const CLEAR_CAP = 0.25;
/** How thick each layer of a head's volume is (m): see headVolume. */
export const HEAD_LAYER = 0.04;

/** A convex hull as planes and triangles: each face's outward normal (3) and constant (the plane is n·p = c), and its corners (9). */
interface Hull {
  planes: Float64Array;
  corners: Float64Array;
  faces: number;
}

/** A body's head, rigid: its volume and box in the frame they were built in, and the Head bone's matrix in that frame. */
export interface HeadVolume {
  /** The layers' hulls, from the lowest up. */
  layers: Hull[];
  /** The Head bone's world matrix in the frame the volume was built in: with the bone's matrix in a later frame, it carries that frame's points back. */
  built: THREE.Matrix4;
  /** The middle of the head's own box, and half its diagonal, in the built frame. */
  centre: THREE.Vector3;
  radius: number;
  /** The layers' corners, for the head's top in a later frame. */
  points: THREE.Vector3[];
}

/** One person of a body, ready to pose. */
export interface Posed {
  person: THREE.Object3D;
  mesh: THREE.SkinnedMesh;
  mixer: THREE.AnimationMixer;
  proportions: ProportionBones;
  /** The indices of the vertices each bone moves most (its is their heaviest weight), by the bone's name. */
  by: ReadonlyMap<string, readonly number[]>;
  /** The least, over the head's vertices, of the Head bone's weight on them: 1 when the head is rigid. */
  headWeight: number;
  arm: readonly number[];
  trunk: readonly number[];
  head: HeadVolume;
}

function hullOf(points: THREE.Vector3[]): { hull: Hull; corners: THREE.Vector3[] } {
  const h = new ConvexHull().setFromPoints(points);
  const planes = new Float64Array(4 * h.faces.length), corners = new Float64Array(9 * h.faces.length);
  const used = new Set<THREE.Vector3>();
  h.faces.forEach((face, f) => {
    planes.set([face.normal.x, face.normal.y, face.normal.z, face.constant], 4 * f);
    let e = face.edge;
    for (let k = 0; k < 3; k++, e = e.next) {
      const p = e.head().point;
      used.add(p);
      corners.set([p.x, p.y, p.z], 9 * f + 3 * k);
    }
  });
  return { hull: { planes, corners, faces: h.faces.length }, corners: [...used] };
}

/** The most any face's plane stands behind `p`: positive outside the hull (never more than the distance to it), negative inside (the depth). */
function planeDistance(h: Hull, p: THREE.Vector3): number {
  let most = -Infinity;
  for (let f = 0; f < h.faces; f++) {
    const d = h.planes[4 * f] * p.x + h.planes[4 * f + 1] * p.y + h.planes[4 * f + 2] * p.z - h.planes[4 * f + 3];
    if (d > most) most = d;
  }
  return most;
}

const tri = new THREE.Triangle(), near = new THREE.Vector3();

/** The distance from `p`, outside the hull, to its surface: to the nearest point of its nearest triangle. */
function surfaceDistance(h: Hull, p: THREE.Vector3): number {
  let least = Infinity;
  for (let f = 0; f < h.faces; f++) {
    tri.a.fromArray(h.corners, 9 * f);
    tri.b.fromArray(h.corners, 9 * f + 3);
    tri.c.fromArray(h.corners, 9 * f + 6);
    least = Math.min(least, tri.closestPointToPoint(p, near).distanceToSquared(p));
  }
  return Math.sqrt(least);
}

/** The part of a polygon on the kept side of the level `y`: above it (`above`) or below. */
function cut(polygon: THREE.Vector3[], y: number, above: boolean): THREE.Vector3[] {
  const out: THREE.Vector3[] = [], kept = (p: THREE.Vector3): boolean => (above ? p.y >= y : p.y <= y);
  polygon.forEach((a, n) => {
    const b = polygon[(n + 1) % polygon.length];
    if (kept(a)) out.push(a);
    if (kept(a) !== kept(b)) out.push(a.clone().lerp(b, (y - a.y) / (b.y - a.y)));
  });
  return out;
}

/**
 * A head's volume from its posed vertices (`at`, by vertex) and its triangles: the head is cut level into layers
 * HEAD_LAYER thick, and each layer is the convex hull of the part of every triangle that lies in it. So the volume
 * holds the whole of the head's surface, and is tighter than one hull or a sphere, which fill the hollow under the
 * chin and in front of the chest of a head with long hair or a hat's brim: a layer fills only the hollows of its own
 * level outline, never more than its own thickness up or down. A layer too thin to make a hull joins the next one up.
 */
function headLayers(at: ReadonlyMap<number, THREE.Vector3>, triangles: readonly number[][]): { layers: Hull[]; points: THREE.Vector3[] } {
  let low = Infinity, high = -Infinity;
  for (const p of at.values()) [low, high] = [Math.min(low, p.y), Math.max(high, p.y)];
  const count = Math.max(1, Math.ceil((high - low) / HEAD_LAYER));
  const sets: THREE.Vector3[][] = Array.from({ length: count }, () => []);
  const layerOf = (y: number): number => THREE.MathUtils.clamp(Math.floor((y - low) / HEAD_LAYER), 0, count - 1);
  for (const p of at.values()) sets[layerOf(p.y)].push(p);
  for (const t of triangles) {
    const corners = t.map((i) => at.get(i)!), ys = corners.map((p) => p.y);
    for (let k = layerOf(Math.min(...ys)); k <= layerOf(Math.max(...ys)); k++) {
      sets[k].push(...cut(cut(corners, low + k * HEAD_LAYER, true), low + (k + 1) * HEAD_LAYER, false));
    }
  }
  const layers: Hull[] = [], points: THREE.Vector3[] = [], size = new THREE.Vector3();
  let held: THREE.Vector3[] = [];
  sets.forEach((set, k) => {
    held = held.concat(set);
    const flat = held.length < 4 || Math.min(...new THREE.Box3().setFromPoints(held).getSize(size).toArray()) < 1e-3;
    if (flat && k < count - 1) return;
    const { hull, corners } = hullOf(held);
    layers.push(hull);
    points.push(...corners);
    held = [];
  });
  return { layers, points };
}

/** `body` of the kit as one person at the origin facing +z, standing in `rest` (Idle)'s first frame, its head's volume built there. */
export function posedBody(kit: CharacterKit, body: BodyId, rest: THREE.AnimationClip, includeFace = false): Posed {
  const person = makePerson(kit.bodies.get(body)!, PALETTE);
  let mesh!: THREE.SkinnedMesh;
  person.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh;
  });
  const si = mesh.geometry.getAttribute('skinIndex'), sw = mesh.geometry.getAttribute('skinWeight');
  const by = new Map<string, number[]>(), main: string[] = [];
  let headWeight = 1;
  for (let i = 0; i < si.count; i++) {
    let bone = -1, most = -1;
    for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > most) [most, bone] = [sw.getComponent(i, k), si.getComponent(i, k)];
    // Include the whole articulated hand in contact and clearance tests.
    let joint: THREE.Object3D = mesh.skeleton.bones[bone];
    while (joint.parent && /^(Finger|Curl|Tip|Thumb|Pad)[RL]$/.test(joint.name)) joint = joint.parent;
    const name = (main[i] = joint.name);
    if (!by.has(name)) by.set(name, []);
    by.get(name)!.push(i);
    if (name === 'Head') headWeight = Math.min(headWeight, most);
  }
  const of = (names: readonly string[]): number[] => names.flatMap((n) => by.get(n) ?? []);
  const f: Posed = {
    person, mesh, mixer: new THREE.AnimationMixer(person), proportions: proportionBones(person)!, by, headWeight,
    arm: of(ARM_BONES), trunk: of(TRUNK_BONES), head: undefined as unknown as HeadVolume,
  };
  play(f, rest);
  step(f, 0);
  const at = new Map(of(['Head']).map((i) => [i, vertex(f, i, new THREE.Vector3())]));
  const index = mesh.geometry.index!, triangles: number[][] = [];
  for (let t = 0; t < index.count; t += 3) {
    const corners = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    if (corners.every((i) => main[i] === 'Head')) triangles.push(corners);
  }
  if (includeFace) {
    // The close-up nose and ears are a separate instanced draw. Add their actual
    // triangles to the skinned head in the same frame before slicing the hull.
    const transform = f.proportions.head.matrixWorld.clone().multiply(faceAnchor(mesh, kit.bodies.get(body)!)!);
    const face = faceGeometry(), pos = face.getAttribute('position'), ix = face.index!;
    for (let i = 0; i < pos.count; i++) {
      at.set(si.count + i, new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(transform));
    }
    for (let t = 0; t < ix.count; t += 3) {
      triangles.push([si.count + ix.getX(t), si.count + ix.getX(t + 1), si.count + ix.getX(t + 2)]);
    }
  }
  const box = new THREE.Box3().setFromPoints([...at.values()]);
  f.head = {
    ...headLayers(at, triangles), built: f.proportions.head.matrixWorld.clone(),
    centre: box.getCenter(new THREE.Vector3()), radius: box.getSize(new THREE.Vector3()).length() / 2,
  };
  return f;
}

/** Starts `clip` on the figure, alone. */
export function play(f: Posed, clip: THREE.AnimationClip): void {
  f.mixer.stopAllAction();
  f.mixer.clipAction(clip).reset().play();
}

/** The playing clip at `time`, as a frame poses it: the mixer, then the proportions, then the bones. */
export function step(f: Posed, time: number): void {
  f.mixer.setTime(time);
  applyProportions(f.proportions);
  f.person.updateMatrixWorld(true);
  f.mesh.skeleton.update();
}

/** Vertex `i` where the pose puts it. */
export function vertex(f: Posed, i: number, out: THREE.Vector3): THREE.Vector3 {
  return f.mesh.getVertexPosition(i, out).applyMatrix4(f.mesh.matrixWorld);
}

const v = new THREE.Vector3(), back = new THREE.Matrix4(), forth = new THREE.Matrix4();

/** The middle of the vertices `bone` moves most: a fist's middle, for FistL or FistR. */
export function middle(f: Posed, bone: string, out: THREE.Vector3): THREE.Vector3 {
  const ids = f.by.get(bone)!;
  out.set(0, 0, 0);
  for (const i of ids) out.add(vertex(f, i, v));
  return out.divideScalar(ids.length);
}

/** The foremost (greatest z) of the vertices `bone` moves most: the chest's front, for Torso. */
export function front(f: Posed, bone: string): number {
  let most = -Infinity;
  for (const i of f.by.get(bone)!) most = Math.max(most, vertex(f, i, v).z);
  return most;
}

/** The head's centre in this pose: the middle of its own box, carried by the Head bone. */
export function headCentre(f: Posed, out: THREE.Vector3): THREE.Vector3 {
  forth.copy(f.head.built).invert().premultiply(f.proportions.head.matrixWorld);
  return out.copy(f.head.centre).applyMatrix4(forth);
}

/** The head's highest point in this pose. */
export function headTop(f: Posed): number {
  forth.copy(f.head.built).invert().premultiply(f.proportions.head.matrixWorld);
  let top = -Infinity;
  for (const p of f.head.points) top = Math.max(top, v.copy(p).applyMatrix4(forth).y);
  return top;
}

/** How far the head faces to the figure's left of straight ahead (+z), in degrees: the Head bone's own forward, on the ground. */
export function headYaw(f: Posed): number {
  const e = f.proportions.head.matrixWorld.elements;
  return THREE.MathUtils.radToDeg(Math.atan2(e[8], e[10]));
}

/**
 * The distance from `p`, a point of the frame the head's volume was built in, to the volume: negative inside it (the
 * depth in the layer it is deepest in), and never read past `cap`. A layer is HEAD_LAYER thick, so a depth reads half
 * of that at most: a negative reading says "inside", not how far in.
 */
export function headDistance(head: HeadVolume, p: THREE.Vector3, cap: number = CLEAR_CAP): number {
  let least = cap;
  if (p.distanceTo(head.centre) - head.radius >= least) return least;
  for (const layer of head.layers) {
    const d = planeDistance(layer, p);
    if (d >= least) continue;
    least = d < 0 ? d : Math.min(least, surfaceDistance(layer, p));
  }
  return least;
}

/**
 * The least distance from a hand or forearm vertex to the head's volume in this pose, negative for one inside it, and
 * never read past `cap`. The head is rigid, so this pose's vertices are carried back to the frame the volume was built
 * in by the Head bone's own motion, which keeps every distance.
 */
export function headClearance(f: Posed, cap: number = CLEAR_CAP): number {
  back.copy(f.proportions.head.matrixWorld).invert().premultiply(f.head.built);
  let least = cap;
  for (const i of f.arm) least = Math.min(least, headDistance(f.head, vertex(f, i, v).applyMatrix4(back), least));
  return least;
}

const box = new THREE.Box3();

/**
 * The deepest a hand or forearm vertex sits inside the trunk in this pose (0 if none does): the trunk is the convex
 * hull of its vertices where this pose puts them, and a vertex's depth is its distance to the nearest face.
 */
export function trunkDepth(f: Posed): number {
  const points = f.trunk.map((i) => vertex(f, i, new THREE.Vector3()));
  box.setFromPoints(points);
  const inside: THREE.Vector3[] = [];
  for (const i of f.arm) if (box.containsPoint(vertex(f, i, v))) inside.push(v.clone());
  if (inside.length === 0) return 0;
  const { hull } = hullOf(points);
  let deepest = 0;
  for (const p of inside) deepest = Math.max(deepest, -planeDistance(hull, p));
  return deepest;
}

/** One sampled frame of a clip, measured. */
export interface Sample {
  time: number;
  /** Each fist's middle. */
  fistL: THREE.Vector3;
  fistR: THREE.Vector3;
  /** The head's centre, its highest point, and how far it faces to the figure's left (degrees). */
  head: THREE.Vector3;
  top: number;
  yaw: number;
  /** The Hips bone, the foot of the spine: the hips' axis is the upright line through it. */
  hips: THREE.Vector3;
  /** The chest's foremost point (z). */
  chest: number;
  /** headClearance and trunkDepth. */
  clear: number;
  depth: number;
  /** The feet's vertices (the left's, then the right's), x, y and z each. */
  feet: Float32Array;
}

/** `clip` on the figure from its start, measured `rate` times a second over one loop (the last sample is short of its end). */
export function sweep(f: Posed, clip: THREE.AnimationClip, rate = 30): Sample[] {
  const hips = f.person.getObjectByName('Hips')!, feet = [...f.by.get('FootL')!, ...f.by.get('FootR')!];
  const out: Sample[] = [];
  play(f, clip);
  // A hair short of the last whole sample, so a clip a whole number of samples long does not wrap to its start.
  for (let k = 0; k / rate < clip.duration - 1e-6; k++) {
    step(f, k / rate);
    const at = new Float32Array(3 * feet.length);
    feet.forEach((i, n) => vertex(f, i, v).toArray(at, 3 * n));
    out.push({
      time: k / rate,
      fistL: middle(f, 'FistL', new THREE.Vector3()), fistR: middle(f, 'FistR', new THREE.Vector3()),
      head: headCentre(f, new THREE.Vector3()), top: headTop(f), yaw: headYaw(f),
      hips: hips.getWorldPosition(new THREE.Vector3()), chest: front(f, 'Torso'),
      clear: headClearance(f), depth: trunkDepth(f), feet: at,
    });
  }
  return out;
}
