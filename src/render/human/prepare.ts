import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { normaliseRig, type HumanContact, type HumanFoot, type HumanRig } from './rig';

// A new person made ready to clone (public/humans, tools/people/make_people.py): each of the two LODs is one skinned
// mesh, its primitives merged. A material's name is its role (HUMAN_ROLES), written per vertex as `part`; the blink and
// jaw morph targets, which a shader moves in bind space, become per-vertex deltas; and each eyeball vertex holds its
// eyeball's centre, which blink and gaze turn about. The GLB is indexed with exported normals and UVs, so none is welded
// or recomputed (ruling R5): a UV seam stays a seam. The morph targets themselves are dropped from the geometry. The
// material here is a placeholder: the people's material (Task 6) replaces it.

/** The roles a part of a human takes, in the order `part` holds them: a material's name is its role. `spare` is unused. */
export const HUMAN_ROLES = ['skin', 'hair', 'shirt', 'trousers', 'accent', 'features', 'eyes', 'spare'] as const;
export type HumanRole = (typeof HUMAN_ROLES)[number];

/** A human, prepared: its scene, its normalised rig, and its near and far LODs (one mesh each, named lod0 and lod1). */
export interface HumanTemplate {
  readonly root: THREE.Object3D;
  readonly rig: HumanRig;
  readonly lods: readonly [THREE.SkinnedMesh, THREE.SkinnedMesh];
}

const LOD_NAMES = ['lod0', 'lod1'] as const;
const EYES = HUMAN_ROLES.indexOf('eyes');

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

function skinnedUnder(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const out: THREE.SkinnedMesh[] = [];
  root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) out.push(o as THREE.SkinnedMesh); });
  return out;
}

/**
 * A primitive's morph target `name` as one delta per vertex, relative to its position (glTF's own, and three's when
 * morphTargetsRelative): zeros for a primitive without it.
 */
function morphDelta(m: THREE.SkinnedMesh, name: string): THREE.BufferAttribute {
  const g = m.geometry, position = g.getAttribute('position');
  const out = new Float32Array(3 * position.count);
  const at = m.morphTargetDictionary?.[name];
  const target = at === undefined ? undefined : g.morphAttributes.position?.[at];
  if (target) {
    for (let v = 0; v < position.count; v++) {
      out[3 * v] = target.getX(v) - (g.morphTargetsRelative ? 0 : position.getX(v));
      out[3 * v + 1] = target.getY(v) - (g.morphTargetsRelative ? 0 : position.getY(v));
      out[3 * v + 2] = target.getZ(v) - (g.morphTargetsRelative ? 0 : position.getZ(v));
    }
  }
  return new THREE.BufferAttribute(out, 3);
}

/** The centroid of each eyeball (left, then right: by the sign of x, at bind) of the `eyes` vertices of these geometries. */
function eyeballCentres(geometries: readonly THREE.BufferGeometry[]): [THREE.Vector3, THREE.Vector3] {
  const sum = [new THREE.Vector3(), new THREE.Vector3()], count = [0, 0];
  for (const g of geometries) {
    const position = g.getAttribute('position'), part = g.getAttribute('part');
    for (let v = 0; v < position.count; v++) {
      if (part.getX(v) !== EYES) continue;
      const side = position.getX(v) < 0 ? 0 : 1;
      sum[side].x += position.getX(v);
      sum[side].y += position.getY(v);
      sum[side].z += position.getZ(v);
      count[side]++;
    }
  }
  if (count[0] === 0 || count[1] === 0) throw new Error('prepareHuman: a LOD needs an eyeball on each side');
  return [sum[0].divideScalar(count[0]), sum[1].divideScalar(count[1])];
}

/**
 * One LOD's primitives as one SkinnedMesh on their skeleton, in the primitives' order, in place of the LOD's node. Its
 * jaw delta is zero unless `talks`: a far person does not talk.
 */
function mergeLod(scene: THREE.Object3D, name: (typeof LOD_NAMES)[number], talks: boolean): THREE.SkinnedMesh {
  const node = scene.getObjectByName(name);
  if (!node) throw new Error(`prepareHuman: no ${name} node`);
  const prims = skinnedUnder(node);
  if (prims.length === 0) throw new Error(`prepareHuman: ${name} has no skinned mesh`);
  const first = prims[0];
  const geometries = prims.map((m): THREE.BufferGeometry => {
    if (m.skeleton !== first.skeleton || m.parent !== first.parent) throw new Error(`prepareHuman: the parts of ${name} are not on one skeleton`);
    const role = HUMAN_ROLES.indexOf((m.material as THREE.Material).name as HumanRole);
    if (role < 0) throw new Error(`prepareHuman: ${name} has a part, ${(m.material as THREE.Material).name}, that is no role`);
    const source = m.geometry, n = source.getAttribute('position').count;
    const g = new THREE.BufferGeometry();
    for (const a of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) {
      const attribute = source.getAttribute(a);
      if (!attribute) throw new Error(`prepareHuman: a part of ${name} has no ${a}`);
      g.setAttribute(a, attribute);
    }
    g.setIndex(source.index ?? [...Array(n).keys()]);
    g.setAttribute('part', new THREE.BufferAttribute(new Uint8Array(n).fill(role), 1));
    g.setAttribute('blinkDelta', morphDelta(m, 'blink'));
    g.setAttribute('jawDelta', talks ? morphDelta(m, 'jaw') : new THREE.BufferAttribute(new Float32Array(3 * n), 3));
    g.setAttribute('eyeCentre', new THREE.BufferAttribute(new Float32Array(3 * n), 3)); // the eyes' own, below
    return g;
  });

  // Each eye vertex's own eyeball's centre.
  const [left, right] = eyeballCentres(geometries);
  for (const g of geometries) {
    const position = g.getAttribute('position'), part = g.getAttribute('part'), centre = g.getAttribute('eyeCentre') as THREE.BufferAttribute;
    for (let v = 0; v < position.count; v++) {
      if (part.getX(v) === EYES) centre.setXYZ(v, ...(position.getX(v) < 0 ? left : right).toArray() as [number, number, number]);
    }
  }

  const merged = mergeGeometries(geometries, false);
  if (!merged) throw new Error(`prepareHuman: the parts of ${name} would not merge`);
  for (const g of geometries) g.dispose();
  for (const m of prims) m.geometry.dispose();

  const mesh = new THREE.SkinnedMesh(merged, new THREE.MeshStandardMaterial({ name: 'human' }));
  mesh.name = name;
  const parent = node.parent!;
  node.updateMatrix();
  first.updateMatrix();
  new THREE.Matrix4().multiplyMatrices(node.matrix, first.matrix).decompose(mesh.position, mesh.quaternion, mesh.scale);
  node.removeFromParent();
  parent.add(mesh);
  mesh.bind(first.skeleton, first.bindMatrix);
  return mesh;
}

/**
 * Makes a loaded human (GLTFLoader's scene, rebuilt in place) a template: each LOD one SkinnedMesh with the attributes
 * position, normal, uv, skinIndex, skinWeight, `part` (the index of the vertex's material's name in HUMAN_ROLES, Uint8),
 * `blinkDelta` and `jawDelta` (the morph targets of those names, relative, in the geometry's own space, three floats a
 * vertex) and `eyeCentre` (an eye vertex's own eyeball's centroid, left or right by the sign of x; zero on every other
 * vertex). LOD1's jawDelta is all zero. The morph targets are not kept. The rig is normalised on the merged meshes.
 */
export function prepareHuman(gltfScene: THREE.Object3D): HumanTemplate {
  gltfScene.updateMatrixWorld(true);
  const lods: [THREE.SkinnedMesh, THREE.SkinnedMesh] = [mergeLod(gltfScene, 'lod0', true), mergeLod(gltfScene, 'lod1', false)];
  gltfScene.updateMatrixWorld(true);
  return { root: gltfScene, rig: normaliseRig(gltfScene, lods), lods };
}

/**
 * One person: a SkeletonUtils clone of the template with its own bones and a rig of its own (the template's hip height
 * and contact points, which need no new measuring, on the clone's bones). Every geometry is the template's, shared; the
 * materials are shared too, until the people's material (Task 6) gives each person its own.
 */
export function makeHuman(t: HumanTemplate): { person: THREE.Object3D; rig: HumanRig; lods: readonly [THREE.SkinnedMesh, THREE.SkinnedMesh] } {
  const person = cloneSkinned(t.root);
  const own = (b: THREE.Bone): THREE.Bone => {
    const found = person.getObjectByName(b.name);
    if (!found || !(found as THREE.Bone).isBone) throw new Error(`makeHuman: no bone ${b.name}`);
    return found as THREE.Bone;
  };
  const bones = new Map([...t.rig.bones].map(([joint, b]) => [joint, own(b)]));
  const feet = t.rig.feet.map((f): HumanFoot => ({ upper: own(f.upper), lower: own(f.lower), foot: own(f.foot), contacts: f.contacts, heel: f.heel }));
  const body = t.rig.body.map((c): HumanContact => ({ bone: own(c.bone), points: c.points }));
  const lods = LOD_NAMES.map((name) => person.getObjectByName(name) as THREE.SkinnedMesh) as [THREE.SkinnedMesh, THREE.SkinnedMesh];
  return { person, rig: { root: person, bones, hipHeight: t.rig.hipHeight, feet, body }, lods };
}

/** Shows one LOD of a person and hides the other. */
export function setHumanLod(lods: readonly [THREE.SkinnedMesh, THREE.SkinnedMesh], lod: 0 | 1): void {
  lods[0].visible = lod === 0;
  lods[1].visible = lod === 1;
}
