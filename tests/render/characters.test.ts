import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { Palette } from '../../src/people/bodies';
import {
  CLIP_NAMES, FEATURE_COLOUR, FIGURE_BOUNDS, HOLD_LAST, PART_ROLE, PROPORTIONS, disposePerson, figureMaterial, figureYaw, makePerson, mergeParts,
  prepareBody, weldPart, type Motion,
} from '../../src/render/characters';
import { PER_PART, SOURCE, skinnedMeshes, synthBody } from './synthBody';

const PACK_CLIPS = [
  'Idle', 'Walk', 'Run', 'Death', 'RecieveHit', 'PickUp', 'Walk_Carry', 'Run_Carry', 'Roll', 'Jump', 'SitDown', 'StandUp',
  'Victory', 'Defeat', 'Punch', 'SwordSlash', 'Shoot_OneHanded',
];
const WORK_CLIPS = ['tend', 'gather', 'bench', 'pound', 'scan', 'ring', 'chart'] as const;
const CODE_CLIPS = ['crouchWalk', 'talk', 'chop', 'dig', ...WORK_CLIPS];
const MOTIONS: Motion[] = ['idle', 'walk', 'jog', 'crouchWalk', 'talk', 'chop', 'dig', 'sit', 'lie', 'hurt', 'pickUp', ...WORK_CLIPS];

const PALETTE: Palette = { skin: 0xc68c64, hair: 0x3a2412, shirt: 0x5a7a4a, trousers: 0x40444c, accent: 0x7a5030 };

test('prepareBody scales a body the same from its parts\' own boxes as from a pass over its vertices', () => {
  const walked = prepareBody(synthBody(['Skin', 'Shirt', 'Pants']));
  const boxed = synthBody(['Skin', 'Shirt', 'Pants']);
  for (const m of skinnedMeshes(boxed)) m.geometry.computeBoundingBox(); // what GLTFLoader gives each part
  const fast = prepareBody(boxed);
  expect(fast.root.scale.y).toBeCloseTo(walked.root.scale.y, 9);
  expect(fast.mesh.geometry.boundingBox).toBeNull(); // the template is as it was: no box added
});

test('prepareBody ignores a part box widened by morph targets, and scales from the bind pose\'s vertices', () => {
  const walked = prepareBody(synthBody(['Skin', 'Shirt', 'Pants']));
  const morphed = synthBody(['Skin', 'Shirt', 'Pants']);
  for (const m of skinnedMeshes(morphed)) {
    m.geometry.computeBoundingBox();
    m.geometry.boundingBox!.max.y += 5; // what a morph target that reaches higher does to GLTFLoader's box
    m.geometry.morphAttributes.position = [m.geometry.getAttribute('position')];
  }
  expect(prepareBody(morphed).root.scale.y).toBeCloseTo(walked.root.scale.y, 9);
});

test('prepareBody merges a body into one skinned draw', () => {
  const t = prepareBody(synthBody(['Skin', 'Shirt', 'Pants']));
  const meshes = skinnedMeshes(t.root);
  expect(meshes).toEqual([t.mesh]);
  expect(t.parts).toEqual(['Skin', 'Shirt', 'Pants']);
  const part = t.mesh.geometry.getAttribute('part');
  expect(part.count).toBe(3 * PER_PART);
  for (let v = 0; v < part.count; v++) expect(part.getX(v)).toBe(Math.floor(v / PER_PART));
  expect(t.mesh.geometry.index!.count).toBe(3 * 6);
  expect(t.mesh.geometry.groups).toEqual([]);
  const mat = t.mesh.material as THREE.MeshStandardMaterial;
  expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial);
  expect(mat.vertexColors).toBe(true);
  expect(t.mesh.skeleton.bones.map((b) => b.name)).toEqual(['Hips', 'LowerLegL']);
});

test('a body is smooth-shaded, and its bind pose stands PROPORTIONS.grow times the people height', () => {
  expect(PROPORTIONS).toEqual({ head: 0.396, crown: 0.48, depth: 0.43, fist: 0.72, grow: 1.143 });
  expect(figureMaterial().flatShading).toBe(false);
  expect(figureMaterial().vertexColors).toBe(true);
  const t = prepareBody(synthBody(['Skin', 'Shirt', 'Pants']));
  expect((t.mesh.material as THREE.MeshStandardMaterial).flatShading).toBe(false);
  // The bind pose, 2 units tall, is scaled to PROPORTIONS.grow times CONFIG.PEOPLE.height metres.
  t.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromBufferAttribute(t.mesh.geometry.getAttribute('position') as THREE.BufferAttribute);
  box.applyMatrix4(t.mesh.matrixWorld);
  expect(box.max.y - box.min.y).toBeCloseTo(CONFIG.PEOPLE.height * PROPORTIONS.grow, 6);
  expect(prepareBody(synthBody(['Skin']), 2).root.scale.y).toBeCloseTo(1, 6);
});

// The weld (ruling F5), on two triangles meeting along an edge from P to Q, stored flat as a pack part is: six vertices,
// each triangle's three with its own face normal. One lies flat (P, R, Q: normal +z), the other rises from the edge at
// 53° (P, Q, S); both have area 1/2, so the normal they share is the plain mean of theirs.
const P = [0, 0, 0], Q = [1, 0, 0], R = [0, -1, 0], S = [0, 0.6, 0.8];
const FLAT = new THREE.Vector3(0, 0, 1), RISEN = new THREE.Vector3(0, -0.8, 0.6);

/** The pair as a part: positions, face normals, one bone and weight a vertex (`skinIndex` and `skinWeight` per triangle). */
function flatPair(skinIndex: [number[], number[]] = [[0, 0, 0, 0], [0, 0, 0, 0]], skinWeight: [number[], number[]] = [[1, 0, 0, 0], [1, 0, 0, 0]]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const three = <T>(x: T): T[] => [x, x, x];
  g.setAttribute('position', new THREE.Float32BufferAttribute([...P, ...R, ...Q, ...P, ...Q, ...S], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([...three(FLAT.toArray()), ...three(RISEN.toArray())].flat(), 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([...three(skinIndex[0]), ...three(skinIndex[1])].flat(), 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute([...three(skinWeight[0]), ...three(skinWeight[1])].flat(), 4));
  g.setIndex([0, 1, 2, 3, 4, 5]);
  return g;
}

/** Each welded vertex's normal, by its position. */
function normalsByPosition(g: THREE.BufferGeometry): Map<string, THREE.Vector3[]> {
  const position = g.getAttribute('position'), normal = g.getAttribute('normal');
  const out = new Map<string, THREE.Vector3[]>();
  for (let v = 0; v < position.count; v++) {
    const key = [position.getX(v), position.getY(v), position.getZ(v)].map((x) => x.toFixed(3)).join(',');
    out.set(key, [...(out.get(key) ?? []), new THREE.Vector3().fromBufferAttribute(normal, v)]);
  }
  return out;
}
const at = (p: number[]): string => p.map((x) => x.toFixed(3)).join(',');

test('a part is welded: the vertices two flat triangles share become one, with the mean of their normals', () => {
  const w = weldPart(flatPair());
  expect(w.getAttribute('position').count).toBe(4);
  expect(Object.keys(w.attributes)).toEqual(['position', 'normal', 'skinIndex', 'skinWeight']);
  expect(w.index!.count).toBe(6); // the same two triangles
  const normals = normalsByPosition(w);
  const mean = FLAT.clone().add(RISEN).normalize();
  for (const corner of [P, Q]) {
    const [n, ...more] = normals.get(at(corner))!;
    expect(more).toEqual([]);
    expect(n.length()).toBeCloseTo(1, 6);
    expect(n.distanceTo(mean), at(corner)).toBeLessThan(1e-6);
    // Between the faces' normals: in their plane, nearer each than they are to each other.
    expect(n.angleTo(FLAT) + n.angleTo(RISEN)).toBeCloseTo(FLAT.angleTo(RISEN), 6);
  }
  expect(normals.get(at(R))![0].distanceTo(FLAT)).toBeLessThan(1e-6);
  expect(normals.get(at(S))![0].distanceTo(RISEN)).toBeLessThan(1e-6);
  // Its bone and weight are the part's, and the triangles are the same three corners each.
  const skinIndex = w.getAttribute('skinIndex'), skinWeight = w.getAttribute('skinWeight');
  for (let v = 0; v < 4; v++) {
    expect([skinIndex.getX(v), skinIndex.getY(v), skinIndex.getZ(v), skinIndex.getW(v)]).toEqual([0, 0, 0, 0]);
    expect([skinWeight.getX(v), skinWeight.getY(v), skinWeight.getZ(v), skinWeight.getW(v)]).toEqual([1, 0, 0, 0]);
  }
  const position = w.getAttribute('position');
  const corner = (i: number) => at([position.getX(w.index!.getX(i)), position.getY(w.index!.getX(i)), position.getZ(w.index!.getX(i))]);
  expect([0, 1, 2, 3, 4, 5].map(corner)).toEqual([P, R, Q, P, Q, S].map(at));
  // The part it was made from is as it was.
  const source = flatPair();
  weldPart(source);
  expect(source.getAttribute('position').count).toBe(6);
  expect(Object.keys(source.attributes)).toEqual(['position', 'normal', 'skinIndex', 'skinWeight']);
});

test('vertices at one place on different bones stay apart', () => {
  // The same corners, the risen triangle on another bone, or on the same bones weighted otherwise: nothing is welded,
  // and each corner keeps its own face's normal.
  for (const w of [
    weldPart(flatPair([[0, 0, 0, 0], [1, 0, 0, 0]])),
    weldPart(flatPair([[0, 1, 0, 0], [0, 1, 0, 0]], [[1, 0, 0, 0], [0.5, 0.5, 0, 0]])),
  ]) {
    expect(w.getAttribute('position').count).toBe(6);
    const normals = normalsByPosition(w);
    for (const corner of [P, Q]) {
      const ns = normals.get(at(corner))!;
      expect(ns).toHaveLength(2);
      expect(ns.some((n) => n.distanceTo(FLAT) < 1e-6) && ns.some((n) => n.distanceTo(RISEN) < 1e-6), at(corner)).toBe(true);
    }
  }
});

test('makePerson tints by part and shares the rest', () => {
  const t = prepareBody(synthBody(['Skin', 'Shirt', 'Pants', 'Mystery']));
  expect(Object.hasOwn(PART_ROLE, 'Mystery')).toBe(false);
  const person = makePerson(t, PALETTE);
  const [mesh] = skinnedMeshes(person);
  expect(skinnedMeshes(person)).toHaveLength(1);
  const color = mesh.geometry.getAttribute('color');
  expect(color).not.toBe(t.mesh.geometry.getAttribute('color'));
  const linear = (hex: number) => new THREE.Color(hex);
  const expectVertex = (v: number, c: THREE.Color) => {
    expect(color.getX(v)).toBeCloseTo(c.r, 6);
    expect(color.getY(v)).toBeCloseTo(c.g, 6);
    expect(color.getZ(v)).toBeCloseTo(c.b, 6);
  };
  for (let k = 0; k < PER_PART; k++) {
    expectVertex(0 * PER_PART + k, linear(PALETTE.skin));
    expectVertex(1 * PER_PART + k, linear(PALETTE.shirt));
    expectVertex(2 * PER_PART + k, linear(PALETTE.trousers));
    expectVertex(3 * PER_PART + k, linear(SOURCE[3])); // a part PART_ROLE does not name keeps the source colour
  }
  // sRGB hex comes in as linear values, not as the hex's own bytes.
  expect(color.getX(PER_PART)).toBeCloseTo(Math.pow(0x5a / 255, 2.2), 1);
  expect(color.getX(PER_PART)).not.toBeCloseTo(0x5a / 255, 2);
  for (const name of ['position', 'normal', 'skinIndex', 'skinWeight', 'part']) {
    expect(mesh.geometry.getAttribute(name)).toBe(t.mesh.geometry.getAttribute(name));
  }
  expect(mesh.geometry.index).toBe(t.mesh.geometry.index);
  expect(mesh.material).toBe(t.mesh.material);
  expect(mesh.skeleton).not.toBe(t.mesh.skeleton);
  for (const bone of mesh.skeleton.bones) {
    expect(t.mesh.skeleton.bones).not.toContain(bone);
    let top: THREE.Object3D = bone;
    while (top.parent) top = top.parent;
    expect(top).toBe(person);
  }
  // A second person is tinted on its own.
  const other = skinnedMeshes(makePerson(t, { ...PALETTE, shirt: 0xff0000 }))[0];
  expect(other.geometry.getAttribute('color').getX(PER_PART)).toBeCloseTo(1, 6);
  expect(color.getX(PER_PART)).toBeCloseTo(linear(PALETTE.shirt).r, 6);
});

test('the face (eyes and brows) is painted FEATURE_COLOUR, near-black, whatever the palette', () => {
  expect(FEATURE_COLOUR).toBe(0x1e1612);
  const t = prepareBody(synthBody(['Skin', 'Shirt', 'Pants', 'Belt', 'Face']));
  const want = new THREE.Color(FEATURE_COLOUR);
  for (const p of [PALETTE, { skin: 0x2a1a10, hair: 0xf0e0c0, shirt: 0xffffff, trousers: 0, accent: 0x808080 }]) {
    const color = skinnedMeshes(makePerson(t, p))[0].geometry.getAttribute('color');
    for (let k = 0; k < PER_PART; k++) {
      const v = 4 * PER_PART + k;
      expect(color.getX(v)).toBeCloseTo(want.r, 6);
      expect(color.getY(v)).toBeCloseTo(want.g, 6);
      expect(color.getZ(v)).toBeCloseTo(want.b, 6);
    }
  }
});

test('disposing a person frees only its own colour, geometry and bones, never what it shares', () => {
  const t = prepareBody(synthBody(['Skin', 'Shirt', 'Pants']));
  const a = makePerson(t, PALETTE), b = makePerson(t, PALETTE);
  const [ma] = skinnedMeshes(a), [mb] = skinnedMeshes(b);
  // What the renderer frees on a geometry's dispose event is its index and every attribute it holds then
  // (WebGLGeometries); a shared buffer freed there would leave the other figures drawing from a deleted one.
  const freed: { attributes: string[]; index: boolean }[] = [];
  ma.geometry.addEventListener('dispose', () => freed.push({ attributes: Object.keys(ma.geometry.attributes), index: ma.geometry.index !== null }));
  let shared = 0;
  t.mesh.geometry.addEventListener('dispose', () => shared++);
  mb.geometry.addEventListener('dispose', () => shared++);
  (t.mesh.material as THREE.Material).addEventListener('dispose', () => shared++);
  ma.skeleton.computeBoneTexture();
  const bones = ma.skeleton.boneTexture!;
  let bonesFreed = 0;
  bones.addEventListener('dispose', () => bonesFreed++);
  const before = Object.fromEntries(Object.entries(t.mesh.geometry.attributes).map(([k, v]) => [k, v]));
  disposePerson(a);
  expect(freed).toEqual([{ attributes: ['color'], index: false }]);
  expect(shared).toBe(0);
  expect(bonesFreed).toBe(1);
  expect(t.mesh.geometry.attributes).toEqual(before);
  for (const [name, attr] of Object.entries(t.mesh.geometry.attributes)) {
    if (name !== 'color') expect(mb.geometry.getAttribute(name)).toBe(attr);
  }
  expect(mb.geometry.index).toBe(t.mesh.geometry.index);
});

test('a figure culls by a fixed sphere round its feet, which moves and turns with it', () => {
  const t = prepareBody(synthBody(['Skin', 'Shirt', 'Pants']));
  const person = makePerson(t, PALETTE);
  const [mesh] = skinnedMeshes(person);
  person.position.set(5, 0, -3);
  person.rotation.y = 1.1;
  person.updateMatrixWorld(true);
  const sphere = mesh.boundingSphere!.clone().applyMatrix4(mesh.matrixWorld);
  expect(sphere.center.x).toBeCloseTo(5, 6);
  expect(sphere.center.y).toBeCloseTo(FIGURE_BOUNDS.y, 6);
  expect(sphere.center.z).toBeCloseTo(-3, 6);
  expect(sphere.radius).toBeCloseTo(FIGURE_BOUNDS.radius, 6);
  // Culling never replaces it with one fitted to the pose of the moment (three computes one only when there is none).
  const kept = mesh.boundingSphere;
  new THREE.Frustum().intersectsObject(mesh);
  expect(mesh.boundingSphere).toBe(kept);
});

test('a figure at yaw 0 faces −z', () => {
  const up = new THREE.Vector3(0, 1, 0);
  const facing = (yaw: number) => new THREE.Vector3(0, 0, 1).applyAxisAngle(up, figureYaw(yaw)); // the model faces +z
  const f0 = facing(0);
  expect(f0.x).toBeCloseTo(0, 9);
  expect(f0.z).toBeCloseTo(-1, 9);
  // At every yaw the figure faces where the camera of a player with that yaw looks (rotation.y = -yaw, looking -z).
  for (const yaw of [0.5, Math.PI / 2, 2, -1.2]) {
    const look = new THREE.Vector3(0, 0, -1).applyAxisAngle(up, -yaw);
    const f = facing(yaw);
    expect(f.x).toBeCloseTo(look.x, 9);
    expect(f.z).toBeCloseTo(look.z, 9);
  }
});

test('CLIP_NAMES covers every Motion', () => {
  expect(Object.keys(CLIP_NAMES).sort()).toEqual([...MOTIONS].sort());
  for (const m of MOTIONS) {
    const name = CLIP_NAMES[m];
    if (name.startsWith('code:')) expect(CODE_CLIPS).toContain(name.slice('code:'.length));
    else expect(PACK_CLIPS).toContain(name);
  }
  expect(CLIP_NAMES.crouchWalk).toBe('code:crouchWalk');
  expect([...HOLD_LAST].sort()).toEqual(['lie', 'sit']);
});

// The merge is cut into stops, so it is checked on its own against three's mergeGeometries, on parts big enough to need
// 32-bit indices as well as small ones.
function part(vertices: number, triangles: number, tag: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: 3 * vertices }, (_, i) => i + tag), 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(Uint16Array.from({ length: 4 * vertices }, (_, i) => i % 7), 4));
  g.setAttribute('part', new THREE.BufferAttribute(new Uint8Array(vertices).fill(tag), 1));
  g.setIndex(Array.from({ length: 3 * triangles }, (_, i) => (i * 7 + tag) % vertices));
  return g;
}

test.each([['small parts', [30, 50, 20]], ['parts past 65535 vertices', [40000, 30000, 100]]])('the merge in stops is three\'s mergeGeometries on %s', (_, sizes) => {
  const make = () => sizes.map((n, i) => part(n, n, i + 1));
  const want = mergeGeometries(make(), false)!;
  let stops = 0;
  const steps = mergeParts(make());
  let r = steps.next();
  while (!r.done) { stops++; r = steps.next(); }
  const got = r.value!;
  expect(got.index!.array.constructor).toBe(want.index!.array.constructor);
  expect(Array.from(got.index!.array)).toEqual(Array.from(want.index!.array));
  expect(Object.keys(got.attributes)).toEqual(Object.keys(want.attributes));
  for (const name of Object.keys(want.attributes)) {
    expect(got.getAttribute(name).array.constructor, name).toBe(want.getAttribute(name).array.constructor);
    expect(Array.from(got.getAttribute(name).array), name).toEqual(Array.from(want.getAttribute(name).array));
  }
  expect(stops).toBe(sizes.length + Object.keys(want.attributes).length);
});
