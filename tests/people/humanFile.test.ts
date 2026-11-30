import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, test } from 'vitest';
import { readLock } from '../../tools/people/lock';

// The new people's bodies (tools/people/make_people.py, MakeHuman through MPFB in Blender) are a contract for the bake:
// the pack's 23-bone skeleton, each bone pointing the way the pack's does at rest (so the pack's clips retarget by
// matching world bone directions), two LODs within budget, a blink and a jaw, the part materials named by role, and no
// images. Bram is the first; this checks his file, public/humans/bram.glb (dev-only, never deployed).

const HUMAN = 'public/humans/bram.glb';
const PACK = 'public/characters/Casual_Male.glb';
const RECIPES = 'tools/people/people.json';

/** The pack's 23 joints, as the GLB spells them. */
const JOINTS = [
  'Bone', 'Body', 'Hips', 'Abdomen', 'Torso', 'Neck', 'Head',
  'Shoulder.L', 'UpperArm.L', 'LowerArm.L', 'Fist.L', 'Shoulder.R', 'UpperArm.R', 'LowerArm.R', 'Fist.R',
  'UpperLeg.L', 'LowerLeg.L', 'Foot.L', 'UpperLeg.R', 'LowerLeg.R', 'Foot.R', 'PoleTarget.L', 'PoleTarget.R',
];

/**
 * The joint each bone leads to: its rest direction is from its head to that joint's head. A bone not here has its
 * own axis (local +Y, along the bone) as its rest direction: the root, Body, the head, the fists, the feet and the
 * knee pole targets.
 */
const LEADS: Record<string, string> = {
  Hips: 'Abdomen', Abdomen: 'Torso', Torso: 'Neck', Neck: 'Head',
  'Shoulder.L': 'UpperArm.L', 'UpperArm.L': 'LowerArm.L', 'LowerArm.L': 'Fist.L',
  'Shoulder.R': 'UpperArm.R', 'UpperArm.R': 'LowerArm.R', 'LowerArm.R': 'Fist.R',
  'UpperLeg.L': 'LowerLeg.L', 'LowerLeg.L': 'Foot.L', 'UpperLeg.R': 'LowerLeg.R', 'LowerLeg.R': 'Foot.R',
};

const ROLES = ['skin', 'hair', 'shirt', 'trousers', 'accent', 'features', 'eyes', 'spare'];

/** three's GLTFLoader drops the dots from node names (PropertyBinding.sanitizeNodeName): Foot.L is FootL. */
const loaded = (name: string) => THREE.PropertyBinding.sanitizeNodeName(name);

interface GltfJson {
  nodes?: { name?: string; children?: number[] }[];
  skins?: { joints: number[] }[];
  images?: unknown[];
  textures?: unknown[];
  materials?: { name?: string; pbrMetallicRoughness?: Record<string, unknown> }[];
}

function readJson(file: string): GltfJson {
  const buf = readFileSync(file);
  expect(buf.toString('latin1', 0, 4)).toBe('glTF');
  return JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12))) as GltfJson;
}

function parseGlb(file: string): Promise<GLTF> {
  const buf = readFileSync(file);
  const data = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((resolve, reject) => new GLTFLoader().parse(data, '', resolve, reject));
}

function skinnedUnder(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const out: THREE.SkinnedMesh[] = [];
  root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) out.push(o as THREE.SkinnedMesh); });
  return out;
}

/** Each joint's bind (rest) world matrix, by its loaded name: the inverse of its inverse bind matrix. */
function bindPose(gltf: GLTF): Map<string, THREE.Matrix4> {
  const mesh = skinnedUnder(gltf.scene)[0];
  const out = new Map<string, THREE.Matrix4>();
  mesh.skeleton.bones.forEach((b, i) => out.set(b.name, mesh.skeleton.boneInverses[i].clone().invert()));
  return out;
}

function position(pose: Map<string, THREE.Matrix4>, joint: string): THREE.Vector3 {
  return new THREE.Vector3().setFromMatrixPosition(pose.get(loaded(joint))!);
}

/** A joint's rest direction: to the joint it leads to (LEADS), or along its own axis. */
function restDirection(pose: Map<string, THREE.Matrix4>, joint: string): THREE.Vector3 {
  if (LEADS[joint]) return position(pose, LEADS[joint]).sub(position(pose, joint)).normalize();
  return ownAxis(pose, joint);
}

function ownAxis(pose: Map<string, THREE.Matrix4>, joint: string): THREE.Vector3 {
  return new THREE.Vector3(0, 1, 0).transformDirection(pose.get(loaded(joint))!).normalize();
}

const degrees = (a: THREE.Vector3, b: THREE.Vector3) => THREE.MathUtils.radToDeg(a.angleTo(b));

function triangles(meshes: THREE.SkinnedMesh[]): number {
  return meshes.reduce((n, m) => n + (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3, 0);
}

function materialName(m: THREE.SkinnedMesh): string {
  return (m.material as THREE.Material).name;
}

/** A part's vertices at rest, in the skeleton's bind space. */
function bindPositions(m: THREE.SkinnedMesh): THREE.Vector3[] {
  const a = m.geometry.getAttribute('position');
  return Array.from({ length: a.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(a, i).applyMatrix4(m.bindMatrix));
}

/** Where a part's vertices are at rest, for those a morph moves (by more than 1e-4 m). None if it has no such morph. */
function movers(m: THREE.SkinnedMesh, key: string): THREE.Vector3[] {
  const k = m.morphTargetDictionary?.[key];
  if (k === undefined) return [];
  const d = m.geometry.morphAttributes.position![k];
  const at = bindPositions(m);
  return at.filter((_, i) => Math.hypot(d.getX(i), d.getY(i), d.getZ(i)) > 1e-4);
}

/** A part's triangles at rest, in bind space. */
function faces(m: THREE.SkinnedMesh): THREE.Triangle[] {
  const at = bindPositions(m), index = m.geometry.index!;
  return Array.from({ length: index.count / 3 }, (_, i) =>
    new THREE.Triangle(at[index.getX(3 * i)], at[index.getX(3 * i + 1)], at[index.getX(3 * i + 2)]));
}

/** The sphere through a set of points, least squares (centre and radius): an eyeball, from its part's vertices. */
function sphere(points: THREE.Vector3[]): { centre: THREE.Vector3; radius: number } {
  // |p|^2 = 2 p.c + (r^2 - |c|^2), linear in (c, r^2 - |c|^2): solve the 4x4 normal equations.
  const a = [0, 1, 2, 3].map(() => [0, 0, 0, 0]), b = [0, 0, 0, 0];
  for (const p of points) {
    const row = [2 * p.x, 2 * p.y, 2 * p.z, 1];
    for (let i = 0; i < 4; i++) {
      b[i] += row[i] * p.lengthSq();
      for (let j = 0; j < 4; j++) a[i][j] += row[i] * row[j];
    }
  }
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      const f = a[j][i] / a[i][i];
      for (let k = i; k < 4; k++) a[j][k] -= f * a[i][k];
      b[j] -= f * b[i];
    }
  }
  const x = [0, 0, 0, 0];
  for (let i = 3; i >= 0; i--) x[i] = (b[i] - [0, 1, 2, 3].reduce((s, j) => (j > i ? s + a[i][j] * x[j] : s), 0)) / a[i][i];
  const centre = new THREE.Vector3(x[0], x[1], x[2]);
  return { centre, radius: Math.sqrt(x[3] + centre.lengthSq()) };
}

interface Recipe {
  id: string;
  sex: string;
  macros: Record<string, number>;
  targets: { path: string; weight: number }[];
  clothes: string[];
  hair: string | { shell: Record<string, unknown> & { from?: string } };
  eyes: string;
  eyebrows: string;
  eyelashes: string;
  skin?: string;
  lod?: { lod1?: { proxy?: string } };
  look: { stubble: number; ageLines: number; dirt: number };
}

describe("Bram's body (public/humans/bram.glb)", () => {
  let human: GLTF;
  let pack: GLTF;
  let lod0: THREE.SkinnedMesh[];
  let lod1: THREE.SkinnedMesh[];

  beforeAll(async () => {
    human = await parseGlb(HUMAN);
    pack = await parseGlb(PACK);
    lod0 = skinnedUnder(human.scene.getObjectByName('lod0')!);
    lod1 = skinnedUnder(human.scene.getObjectByName('lod1')!);
  });

  test("has the pack's 23 joints, dotted as the pack spells them, under CharacterArmature", () => {
    const json = readJson(HUMAN);
    expect(json.skins!.length).toBeGreaterThan(0);
    for (const skin of json.skins!) expect(skin.joints.map((i) => json.nodes![i].name).sort()).toEqual([...JOINTS].sort());
    const packJson = readJson(PACK);
    expect(packJson.skins![0].joints.map((i) => packJson.nodes![i].name).sort()).toEqual([...JOINTS].sort());
    const bones: string[] = [];
    human.scene.traverse((o) => { if ((o as THREE.Bone).isBone) bones.push(o.name); });
    expect(bones.sort()).toEqual(JOINTS.map(loaded).sort());
    const root = human.scene.getObjectByName('CharacterArmature')!;
    expect(root.getObjectByName('Bone')!.parent).toBe(root);
  });

  test('hangs each foot from its lower leg, and keeps the rest of the pack hierarchy', () => {
    const byName = (n: string) => human.scene.getObjectByName(loaded(n))!;
    expect(byName('Foot.L').parent!.name).toBe('LowerLegL');
    expect(byName('Foot.R').parent!.name).toBe('LowerLegR');
    for (const joint of JOINTS.filter((j) => !j.startsWith('Foot.') && j !== 'Bone')) {
      const inPack = pack.scene.getObjectByName(loaded(joint))!.parent!.name;
      expect(byName(joint).parent!.name, joint).toBe(inPack);
    }
  });

  test("points every bone, at rest, within 3 degrees of the pack's", () => {
    const ours = bindPose(human), theirs = bindPose(pack);
    let worst = 0, at = '';
    for (const joint of JOINTS) {
      const off = degrees(restDirection(ours, joint), restDirection(theirs, joint));
      // A bone that leads to another also lies along its own axis, as the pack's do.
      const axis = degrees(ownAxis(ours, joint), restDirection(theirs, joint));
      if (Math.max(off, axis) > worst) [worst, at] = [Math.max(off, axis), joint];
    }
    expect(worst, `worst is ${at}`).toBeLessThanOrEqual(3);
  });

  test('keeps LOD0 within 20,000 triangles and LOD1 within 5,000, every part counted', () => {
    expect(lod0.length).toBeGreaterThan(0);
    expect(lod1.length).toBeGreaterThan(0);
    expect(triangles(lod0)).toBeLessThanOrEqual(20_000);
    expect(triangles(lod1)).toBeLessThanOrEqual(5_000);
    expect(triangles(lod1)).toBeLessThan(triangles(lod0));
  });

  test('names every part by its role, carries UVs on every part, and holds no image', () => {
    for (const m of [...lod0, ...lod1]) {
      expect(ROLES, m.name).toContain(materialName(m));
      expect(m.geometry.getAttribute('uv'), m.name).toBeDefined();
      expect(m.geometry.getAttribute('skinIndex'), m.name).toBeDefined();
    }
    // Each LOD draws one part per role at most.
    for (const lod of [lod0, lod1]) expect(new Set(lod.map(materialName)).size).toBe(lod.length);
    for (const role of ['skin', 'hair', 'shirt', 'trousers', 'eyes', 'features']) {
      expect(lod0.map(materialName), role).toContain(role);
    }
    const json = readJson(HUMAN);
    expect(json.images ?? []).toEqual([]);
    expect(json.textures ?? []).toEqual([]);
  });

  test('blinks and opens the jaw on LOD0, and blinks on LOD1, on every part', () => {
    for (const m of lod0) {
      expect(Object.keys(m.morphTargetDictionary ?? {}).sort(), m.name).toEqual(['blink', 'jaw']);
    }
    for (const m of lod1) expect(Object.keys(m.morphTargetDictionary ?? {}), m.name).toEqual(['blink']);
    // At rest the eyes are open and the jaw shut: every morph's default weight is 0.
    for (const m of [...lod0, ...lod1]) expect(m.morphTargetInfluences!.every((w) => w === 0), m.name).toBe(true);
    // The blink moves the lids of the skin, and the jaw moves the skin too: neither is an empty target.
    const moved = (m: THREE.SkinnedMesh, key: string) => {
      const d = m.geometry.morphAttributes.position![m.morphTargetDictionary![key]];
      let most = 0;
      for (let i = 0; i < d.count; i++) most = Math.max(most, Math.hypot(d.getX(i), d.getY(i), d.getZ(i)));
      return most;
    };
    const skin0 = lod0.find((m) => materialName(m) === 'skin')!, skin1 = lod1.find((m) => materialName(m) === 'skin')!;
    expect(moved(skin0, 'blink')).toBeGreaterThan(0.004);
    expect(moved(skin0, 'jaw')).toBeGreaterThan(0.01);
    expect(moved(skin1, 'blink')).toBeGreaterThan(0.004);
  });

  /** Each eyeball (left, right), fitted to LOD0's eyes part: the eyes are one part, so the game can turn them. */
  const eyeballs = () => {
    const at = bindPositions(lod0.find((m) => materialName(m) === 'eyes')!);
    return [at.filter((p) => p.x > 0), at.filter((p) => p.x < 0)].map(sphere);
  };

  test('keeps each whole eyeball in the eyes part: no features vertex lies on either eyeball', () => {
    const balls = eyeballs();
    for (const b of balls) expect(b.radius).toBeGreaterThan(0.008), expect(b.radius).toBeLessThan(0.025);
    for (const lod of [lod0, lod1]) {
      const eyes = faces(lod.find((m) => materialName(m) === 'eyes')!);
      const features = lod.find((m) => materialName(m) === 'features')!;
      // A face of the eyeball given to features (an iris painted in) leaves its vertices on the eyeball's surface. The
      // lashes' roots come near it (0.05 mm at the closest) but are not of it.
      const q = new THREE.Vector3();
      const on = bindPositions(features).filter((p) => eyes.some((t) => t.closestPointToPoint(p, q).distanceTo(p) < 2e-5));
      expect(on.length, `${features.name}: features vertices on an eyeball`).toBe(0);
      // Straight ahead into each eyeball, the first thing met is the eyes part: its front (the iris) turns with it.
      for (const { centre } of balls) {
        const ray = new THREE.Ray(centre.clone().setZ(centre.z + 1), new THREE.Vector3(0, 0, -1));
        const first = (m: THREE.SkinnedMesh) => Math.min(...faces(m).map((t) => {
          const hit = ray.intersectTriangle(t.a, t.b, t.c, false, new THREE.Vector3());
          return hit ? hit.distanceTo(ray.origin) : Infinity;
        }));
        const eyesPart = lod.find((m) => materialName(m) === 'eyes')!;
        expect(first(eyesPart)).toBeLessThan(first(features));
      }
    }
  });

  test('moves the jaw only below the eyes and near the head, the lids only near the eyes, and never the hair', () => {
    const [left, right] = eyeballs().map((b) => b.centre);
    const eyeLevel = (left.y + right.y) / 2;
    const head = position(bindPose(human), 'Head');
    for (const lod of [lod0, lod1]) {
      for (const m of lod) {
        const jaw = movers(m, 'jaw'), blink = movers(m, 'blink');
        expect(jaw.filter((p) => p.y >= eyeLevel).length, `${m.name} (${materialName(m)}): jaw above the eyes`).toBe(0);
        expect(jaw.filter((p) => p.distanceTo(head) > 0.18).length, `${m.name} (${materialName(m)}): jaw far from Head`).toBe(0);
        const far = blink.filter((p) => Math.min(p.distanceTo(left), p.distanceTo(right)) > 0.08);
        expect(far.length, `${m.name} (${materialName(m)}): blink far from the eyes`).toBe(0);
        if (materialName(m) === 'hair') expect(jaw.length + blink.length, `${m.name}: the hair moves`).toBe(0);
      }
      // Both morphs still do their work: the lids and the chin move.
      const skin = lod.find((m) => materialName(m) === 'skin')!;
      expect(movers(skin, 'blink').length).toBeGreaterThan(0);
      if (lod === lod0) expect(movers(skin, 'jaw').length).toBeGreaterThan(0);
    }
  });

  test('stands 1.70-1.80 m in metres, feet on y = 0, facing +z, his eyes 1.55-1.70 m up', () => {
    const box = new THREE.Box3();
    for (const m of lod0) box.union(new THREE.Box3().setFromBufferAttribute(m.geometry.getAttribute('position') as THREE.BufferAttribute));
    expect(box.min.y).toBeCloseTo(0, 2);
    expect(box.max.y - box.min.y).toBeGreaterThanOrEqual(1.7);
    expect(box.max.y - box.min.y).toBeLessThanOrEqual(1.8);
    const eyes = lod0.find((m) => materialName(m) === 'eyes')!;
    const centre = new THREE.Box3().setFromBufferAttribute(eyes.geometry.getAttribute('position') as THREE.BufferAttribute).getCenter(new THREE.Vector3());
    const head = position(bindPose(human), 'Head');
    expect(centre.z).toBeGreaterThan(head.z); // he faces +z: his eyes are in front of his head joint
    expect(centre.y).toBeGreaterThanOrEqual(1.55);
    expect(centre.y).toBeLessThanOrEqual(1.7);
    // Both LODs are the same man: the same height, to a centimetre.
    const far = new THREE.Box3();
    for (const m of lod1) far.union(new THREE.Box3().setFromBufferAttribute(m.geometry.getAttribute('position') as THREE.BufferAttribute));
    expect(Math.abs(far.max.y - box.max.y)).toBeLessThan(0.01);
  });
});

describe("Bram's recipe (tools/people/people.json)", () => {
  let bram: Recipe;
  beforeAll(() => {
    bram = (JSON.parse(readFileSync(RECIPES, 'utf8')) as Recipe[]).find((r) => r.id === 'bram')!;
  });

  test('has the recipe shape: macros, targets, clothes, hair, eyes, brows, lashes and look', () => {
    expect(bram).toBeDefined();
    expect(bram.sex).toBe('male');
    expect(Object.keys(bram.macros).sort()).toEqual(
      ['african', 'age', 'asian', 'caucasian', 'gender', 'height', 'muscle', 'proportions', 'weight'],
    );
    for (const v of Object.values(bram.macros)) expect(v).toBeGreaterThanOrEqual(0), expect(v).toBeLessThanOrEqual(1);
    expect(bram.macros.african + bram.macros.asian + bram.macros.caucasian).toBeCloseTo(1, 5);
    for (const t of bram.targets) expect(typeof t.path).toBe('string'), expect(typeof t.weight).toBe('number');
    expect(bram.clothes.length).toBeGreaterThan(0);
    for (const k of ['stubble', 'ageLines', 'dirt'] as const) {
      expect(bram.look[k]).toBeGreaterThanOrEqual(0);
      expect(bram.look[k]).toBeLessThanOrEqual(1);
    }
    expect(bram.look.stubble).toBeGreaterThan(0); // Bram has stubble
  });

  test('names only assets the lock holds, every one of them CC0', () => {
    const locked = new Map(readLock().map((a) => [a.id, a]));
    const hair = typeof bram.hair === 'string' ? [bram.hair] : bram.hair.shell.from ? [bram.hair.shell.from] : [];
    const ids = [...bram.clothes, ...hair, bram.eyes, bram.eyebrows, bram.eyelashes, ...(bram.skin ? [bram.skin] : []),
      ...(bram.lod?.lod1?.proxy ? [bram.lod.lod1.proxy] : [])];
    for (const id of ids) expect(locked.has(id), id).toBe(true);
    for (const t of bram.targets) expect(locked.has(`target:${t.path}`), t.path).toBe(true);
    for (const a of locked.values()) expect(a.licence).toBe('CC0');
  });
});

test('the deploy leaves public/humans out: public/.assetsignore has a line `humans` (ruling R2)', () => {
  // The new people's GLBs are dev-only sources until a later stage bakes them into the kit; this line keeps them off
  // the deploy (Cloudflare's assets upload reads public/.assetsignore, which the build copies into dist).
  expect(HUMAN.startsWith('public/humans/')).toBe(true);
  const lines = readFileSync('public/.assetsignore', 'utf8').split(/\r?\n/).map((line) => line.trim());
  expect(lines).toContain('humans');
});
