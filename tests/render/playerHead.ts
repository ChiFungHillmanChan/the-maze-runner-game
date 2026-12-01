import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { KIT_PATH } from '../../scripts/bakeKit';
import { BODY_IDS, type BodyId } from '../../src/people/bodies';
import { applyProportions, makePerson, proportionBones, type CharacterKit } from '../../src/render/characters';
import { decodeKit } from '../../src/render/kitFile';

// A person's real head, as a talk's framing must see past it and frame it (R16): the committed kit's body, standing idle
// (the clip's first frame) at the origin facing +z, with the people's proportions on. Its head is every vertex the Head
// bone (or a bone under it) moves most: the skull, the face, the hair and a hat, and the neck's top. For tests.

/** The committed kit (scripts/bakeKit's file), decoded. */
export function loadKit(): CharacterKit {
  const b = readFileSync(KIT_PATH);
  return decodeKit(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, BODY_IDS);
}

export interface Head {
  /** Every triangle with a head vertex in it, posed: what a sight line must clear. */
  tris: THREE.Triangle[];
  /** The head's vertices from the chin (the Face part's lowest point) up: what a frame must hold. Long hair below the chin is not. */
  framed: THREE.Vector3[];
  /** The bounds of all its vertices. */
  box: THREE.Box3;
}

const PALETTE = { skin: 0, hair: 0, shirt: 0, trousers: 0, accent: 0 };

/** `body`'s head, standing idle at the origin facing +z, the proportions on. */
export function headOf(kit: CharacterKit, body: BodyId): Head {
  const t = kit.bodies.get(body)!;
  const person = makePerson(t, PALETTE);
  let mesh!: THREE.SkinnedMesh;
  person.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh;
  });
  const bones = proportionBones(person)!;
  const mixer = new THREE.AnimationMixer(person);
  mixer.clipAction(kit.clips.get('idle')!).reset().play();
  mixer.setTime(0);
  applyProportions(bones);
  person.updateMatrixWorld(true);
  mesh.skeleton.update();
  const all = mesh.skeleton.bones, ids = new Set<number>();
  bones.head.traverse((o) => {
    const i = all.indexOf(o as THREE.Bone);
    if (i >= 0) ids.add(i);
  });
  const g = mesh.geometry, si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), part = g.getAttribute('part');
  const pos: THREE.Vector3[] = [], inHead: boolean[] = [], box = new THREE.Box3();
  let chin = Infinity;
  for (let i = 0; i < si.count; i++) {
    let bone = -1, most = -1;
    for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > most) [most, bone] = [sw.getComponent(i, k), si.getComponent(i, k)];
    pos[i] = mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
    inHead[i] = ids.has(bone);
    if (!inHead[i]) continue;
    box.expandByPoint(pos[i]);
    if (t.parts[part.getX(i)] === 'Face') chin = Math.min(chin, pos[i].y);
  }
  const index = g.index, count = index ? index.count : si.count, tris: THREE.Triangle[] = [];
  for (let k = 0; k < count; k += 3) {
    const [a, b, c] = [k, k + 1, k + 2].map((j) => (index ? index.getX(j) : j));
    if (inHead[a] || inHead[b] || inHead[c]) tris.push(new THREE.Triangle(pos[a], pos[b], pos[c]));
  }
  return { tris, framed: pos.filter((v, i) => inHead[i] && v.y >= chin), box };
}

/** The closest the segments p1–q1 and p2–q2 come (Ericson, Real-Time Collision Detection 5.1.9). */
function segmentToSegment(p1: THREE.Vector3, q1: THREE.Vector3, p2: THREE.Vector3, q2: THREE.Vector3): number {
  const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2);
  const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r), clamp = (x: number) => Math.min(1, Math.max(0, x));
  let s = 0, t = 0;
  if (a > 1e-12 || e > 1e-12) {
    if (a <= 1e-12) t = clamp(f / e);
    else {
      const c = d1.dot(r);
      if (e <= 1e-12) s = clamp(-c / a);
      else {
        const b = d1.dot(d2), denom = a * e - b * b;
        s = denom !== 0 ? clamp((b * f - c * e) / denom) : 0;
        t = (b * s + f) / e;
        if (t < 0) [t, s] = [0, clamp(-c / a)];
        else if (t > 1) [t, s] = [1, clamp((b - c) / a)];
      }
    }
  }
  return p1.clone().addScaledVector(d1, s).distanceTo(p2.clone().addScaledVector(d2, t));
}

/** The closest the segment a–b comes to any of `tris`: 0 where it passes through one. */
export function segmentToTriangles(a: THREE.Vector3, b: THREE.Vector3, tris: readonly THREE.Triangle[]): number {
  const ray = new THREE.Ray(a.clone(), b.clone().sub(a).normalize()), len = a.distanceTo(b), hit = new THREE.Vector3(), near = new THREE.Vector3();
  let best = Infinity;
  for (const t of tris) {
    if (ray.intersectTriangle(t.a, t.b, t.c, false, hit) && hit.distanceTo(a) <= len) return 0;
    best = Math.min(
      best, t.closestPointToPoint(a, near).distanceTo(a), t.closestPointToPoint(b, near).distanceTo(b),
      segmentToSegment(a, b, t.a, t.b), segmentToSegment(a, b, t.b, t.c), segmentToSegment(a, b, t.c, t.a),
    );
  }
  return best;
}
