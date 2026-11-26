import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { AnimationClip, Object3D } from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect, test } from 'vitest';
import { BODY_IDS } from '../../src/people/bodies';
import { PART_ROLE } from '../../src/render/characters';

const DIR = 'public/characters';
/** The pack's 17 clips (P2-R1), spelt as the pack spells them. */
const PACK_CLIPS = [
  'Idle', 'Walk', 'Run', 'Death', 'RecieveHit', 'PickUp', 'Walk_Carry', 'Run_Carry', 'Roll', 'Jump', 'SitDown', 'StandUp',
  'Victory', 'Defeat', 'Punch', 'SwordSlash', 'Shoot_OneHanded',
];

interface GltfJson {
  asset: { version: string };
  nodes?: { name?: string; mesh?: number; skin?: number }[];
  skins?: { joints: number[] }[];
  meshes?: { primitives: { material?: number }[] }[];
  materials?: { name?: string }[];
  animations?: { name?: string; channels: { target: { node: number } }[] }[];
}

/** A GLB's header and JSON chunk: magic, version and length, then the first chunk, which must be JSON. */
function readGlb(file: string): { version: number; length: number; size: number; json: GltfJson } {
  const buf = readFileSync(join(DIR, file));
  expect(buf.toString('latin1', 0, 4)).toBe('glTF');
  const chunkLength = buf.readUInt32LE(12);
  expect(buf.readUInt32LE(16)).toBe(0x4e4f534a); // 'JSON'
  const json = JSON.parse(buf.toString('utf8', 20, 20 + chunkLength)) as GltfJson;
  return { version: buf.readUInt32LE(4), length: buf.readUInt32LE(8), size: buf.length, json };
}

function jointNames(json: GltfJson): string[] {
  return json.skins![0].joints.map((i) => json.nodes![i].name ?? '');
}

function parseGlb(file: string): Promise<GLTF> {
  const buf = readFileSync(join(DIR, file));
  const data = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((resolve, reject) => new GLTFLoader().parse(data, '', resolve, reject));
}

test('packed characters stay under 10 MB', () => {
  const total = readdirSync(DIR).reduce((sum, f) => sum + statSync(join(DIR, f)).size, 0);
  expect(total).toBeGreaterThan(0);
  expect(total).toBeLessThanOrEqual(10 * 1024 * 1024);
});

test('every body is a glTF 2 binary with one 23-joint skin and no animations', () => {
  expect(readdirSync(DIR).sort()).toEqual([...BODY_IDS.map((id) => `${id}.glb`), 'anims.glb'].sort());
  const first = jointNames(readGlb(`${BODY_IDS[0]}.glb`).json);
  expect(first).toHaveLength(23);
  for (const id of BODY_IDS) {
    const glb = readGlb(`${id}.glb`);
    expect(glb.version).toBe(2);
    expect(glb.json.asset.version).toBe('2.0');
    expect(glb.length).toBe(glb.size);
    expect(glb.json.skins).toHaveLength(1);
    expect(jointNames(glb.json)).toEqual(first);
    expect(glb.json.animations ?? []).toEqual([]);
  }
});

/** The names of the part materials a body's mesh draws with. */
function partNames(json: GltfJson): string[] {
  return json.meshes!.flatMap((m) => m.primitives.map((p) => json.materials![p.material!].name ?? ''));
}

test('every part of every body has a PART_ROLE entry, a role or an explicit keep', () => {
  for (const id of BODY_IDS) {
    const { json } = readGlb(`${id}.glb`);
    const parts = partNames(json);
    expect(parts.length).toBeGreaterThan(3);
    for (const name of parts) expect(Object.hasOwn(PART_ROLE, name), `${id}: ${name}`).toBe(true);
    // Every material the file carries is one a part draws with.
    expect(json.materials!.map((m) => m.name).sort()).toEqual([...new Set(parts)].sort());
  }
});

test('the top hats are left out: no Suit or OldClassy body has a Hat part, and the Worker keeps its cap', () => {
  for (const id of BODY_IDS.filter((b) => b.startsWith('Suit') || b.startsWith('OldClassy'))) {
    expect(partNames(readGlb(`${id}.glb`).json), id).not.toContain('Hat');
  }
  expect(partNames(readGlb('Worker_Male.glb').json)).toContain('Hat');
});

test('anims.glb holds the 17 clips once and no mesh', () => {
  const glb = readGlb('anims.glb');
  expect(glb.version).toBe(2);
  expect(glb.length).toBe(glb.size);
  expect(glb.json.meshes ?? []).toEqual([]);
  expect(glb.json.skins ?? []).toEqual([]);
  const names = (glb.json.animations ?? []).map((a) => a.name);
  expect(names).toHaveLength(PACK_CLIPS.length);
  expect([...names].sort()).toEqual([...PACK_CLIPS].sort());
  // Every channel drives one of the bodies' joints, by name.
  const joints = new Set(jointNames(readGlb(`${BODY_IDS[0]}.glb`).json));
  for (const a of glb.json.animations!) {
    for (const c of a.channels) expect(joints).toContain(glb.json.nodes![c.target.node].name);
  }
});

test('each body parses with GLTFLoader, and its bones answer every track of the clips', async () => {
  const anims = await parseGlb('anims.glb');
  expect(anims.animations).toHaveLength(PACK_CLIPS.length);
  // Tracks bind by the loaded (sanitised) node name, so the body's loaded bones must carry those same names.
  const targets = new Set(anims.animations.flatMap((c: AnimationClip) => c.tracks.map((t) => t.name.split('.')[0])));
  for (const id of BODY_IDS) {
    const gltf = await parseGlb(`${id}.glb`);
    const bones: string[] = [];
    let skinned = 0;
    gltf.scene.traverse((o: Object3D) => {
      if ((o as { isBone?: boolean }).isBone) bones.push(o.name);
      if ((o as { isSkinnedMesh?: boolean }).isSkinnedMesh) skinned++;
    });
    expect(skinned).toBeGreaterThan(0);
    for (const t of targets) expect(bones, `${id} lacks ${t}`).toContain(t);
  }
});
