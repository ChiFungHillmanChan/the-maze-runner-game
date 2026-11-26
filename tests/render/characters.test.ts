import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { Palette } from '../../src/people/bodies';
import {
  CLIP_NAMES, FEATURE_COLOUR, HOLD_LAST, PART_ROLE, figureYaw, makePerson, prepareBody, type Motion,
} from '../../src/render/characters';

const PACK_CLIPS = [
  'Idle', 'Walk', 'Run', 'Death', 'RecieveHit', 'PickUp', 'Walk_Carry', 'Run_Carry', 'Roll', 'Jump', 'SitDown', 'StandUp',
  'Victory', 'Defeat', 'Punch', 'SwordSlash', 'Shoot_OneHanded',
];
const CODE_CLIPS = ['crouchWalk', 'talk', 'chop', 'dig'];
const MOTIONS: Motion[] = ['idle', 'walk', 'jog', 'crouchWalk', 'talk', 'chop', 'dig', 'carry', 'sit', 'lie', 'hurt', 'pickUp'];

/** Vertices per synthetic part: a strip of triangles from y = 0 up to y = 2, two to a part. */
const PER_PART = 4;
const SOURCE = [0x804020, 0x204080, 0x408020, 0x202020, 0xe0e0d0];

/**
 * A loaded body as GLTFLoader gives it: a scene root holding the armature (two bones) and, beside it, a group of
 * skinned meshes on one skeleton, one per part, each with its own flat material named after the part.
 */
function synthBody(parts: string[]): THREE.Group {
  const root = new THREE.Group();
  const armature = new THREE.Object3D();
  armature.name = 'CharacterArmature';
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  const leg = new THREE.Bone();
  leg.name = 'LowerLegL';
  leg.position.y = 1;
  hips.add(leg);
  const group = new THREE.Group();
  armature.add(group, hips);
  root.add(armature);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([hips, leg]);
  parts.forEach((name, i) => {
    const geo = new THREE.BufferGeometry();
    const y0 = (2 * i) / parts.length, y1 = (2 * (i + 1)) / parts.length;
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, y0, 0, 0.3, y0, 0, 0, y1, 0, 0.3, y1, 0], 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(PER_PART * 3).fill(0).map((_, k) => (k % 3 === 2 ? 1 : 0)), 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    const mat = new THREE.MeshStandardMaterial({ name, color: SOURCE[i] });
    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.name = `part${i}`;
    group.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());
  });
  return root;
}

const skinnedMeshes = (o: THREE.Object3D) => {
  const out: THREE.SkinnedMesh[] = [];
  o.traverse((c) => { if ((c as THREE.SkinnedMesh).isSkinnedMesh) out.push(c as THREE.SkinnedMesh); });
  return out;
};

const PALETTE: Palette = { skin: 0xc68c64, hair: 0x3a2412, shirt: 0x5a7a4a, trousers: 0x40444c, accent: 0x7a5030 };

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
  expect(mat.flatShading).toBe(true);
  expect(t.mesh.skeleton.bones.map((b) => b.name)).toEqual(['Hips', 'LowerLegL']);
  // The bind pose, 2 units tall, is scaled to CONFIG.PEOPLE.height metres.
  t.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromBufferAttribute(t.mesh.geometry.getAttribute('position') as THREE.BufferAttribute);
  box.applyMatrix4(t.mesh.matrixWorld);
  expect(box.max.y - box.min.y).toBeCloseTo(CONFIG.PEOPLE.height, 6);
  expect(prepareBody(synthBody(['Skin']), 2).root.scale.y).toBeCloseTo(1, 6);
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
