#!/usr/bin/env node
// Repacks the Quaternius Ultimate Animated Character Pack (CC0 1.0, https://quaternius.com) for the game:
//
//   node scripts/pack-characters.mjs <srcDir> public/characters
//
// <srcDir> holds the pack's glTF files as the pack names them (SOURCES below). Each body becomes <BodyId>.glb with
// its mesh (less any part DROP_PARTS leaves out), skin and nodes and only the buffer bytes those use; the clips, the
// same on every body of the pack, are written once, from the first body, into anims.glb with the rig's nodes and no
// mesh. It aborts, writing nothing, if a body's rig (joints or bind pose) differs from the first's, if the first body
// lacks one of the 17 clips, if a body has a clip that is not one of them, or if a part to drop is missing. Node
// built-ins only.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * BodyId (src/people/bodies.ts BODY_IDS, in its order) → the pack's file. The pack has young and old doctors; the
 * game takes the young ones (OldClassy gives it its older people). tests/render/characterFiles checks the outputs.
 */
const SOURCES = {
  Casual_Male: 'Casual_Male.gltf', Casual_Female: 'Casual_Female.gltf',
  Casual2_Male: 'Casual2_Male.gltf', Casual2_Female: 'Casual2_Female.gltf',
  Casual3_Male: 'Casual3_Male.gltf', Casual3_Female: 'Casual3_Female.gltf',
  Worker_Male: 'Worker_Male.gltf', Worker_Female: 'Worker_Female.gltf',
  Doctor_Male: 'Doctor_Male_Young.gltf', Doctor_Female: 'Doctor_Female_Young.gltf',
  Chef_Male: 'Chef_Male.gltf', Chef_Female: 'Chef_Female.gltf',
  Suit_Male: 'Suit_Male.gltf', Suit_Female: 'Suit_Female.gltf',
  OldClassy_Male: 'OldClassy_Male.gltf', OldClassy_Female: 'OldClassy_Female.gltf',
};

/** The pack's 17 clips (ruling P2-R1). */
const CLIPS = [
  'Idle', 'Walk', 'Run', 'Death', 'RecieveHit', 'PickUp', 'Walk_Carry', 'Run_Carry', 'Roll', 'Jump', 'SitDown', 'StandUp',
  'Victory', 'Defeat', 'Punch', 'SwordSlash', 'Shoot_OneHanded',
];

/**
 * Parts left out of a body, by its part material's name (ruling P2-R7): a top hat reads as a costume, not as someone
 * living in the base. OldClassy's hat is its own part over a full head of hair; Suit has no hat. A listed part a body
 * does not have aborts the pack, so the list cannot quietly go stale.
 */
const DROP_PARTS = { OldClassy_Male: ['Hat'], OldClassy_Female: ['Hat'] };

/** Inverse bind matrices of two bodies count as one bind pose within this. */
const BIND_TOLERANCE = 1e-4;

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const COMPONENT_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

function fail(message) {
  console.error(`pack-characters: ${message}`);
  process.exit(1);
}

/** A .gltf with its one buffer embedded as a base64 data URI (as the pack ships them): the JSON and the bytes. */
function readGltf(path) {
  let json;
  try {
    json = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    fail(`${path}: not readable glTF JSON (${e.message})`);
  }
  if (json.asset?.version !== '2.0') fail(`${path}: not glTF 2.0`);
  if (json.buffers?.length !== 1) fail(`${path}: expected one buffer, found ${json.buffers?.length ?? 0}`);
  const uri = json.buffers[0].uri ?? '';
  const comma = uri.indexOf(',');
  if (!uri.startsWith('data:') || !uri.slice(0, comma).endsWith(';base64')) fail(`${path}: the buffer is not an embedded base64 data URI`);
  const bin = Buffer.from(uri.slice(comma + 1), 'base64');
  if (bin.length !== json.buffers[0].byteLength) fail(`${path}: the buffer holds ${bin.length} bytes, not ${json.buffers[0].byteLength}`);
  return { json, bin };
}

/** One accessor's bytes, tightly packed. Interleaved (strided) and sparse accessors are not needed for the pack. */
function accessorBytes(src, index) {
  const a = src.json.accessors[index];
  if (a.sparse) fail(`accessor ${index} is sparse`);
  const size = COMPONENTS[a.type] * COMPONENT_BYTES[a.componentType];
  const view = src.json.bufferViews[a.bufferView];
  if (view.byteStride && view.byteStride !== size) fail(`accessor ${index} is interleaved`);
  const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  return src.bin.subarray(start, start + size * a.count);
}

/** Copies the given accessors into fresh JSON: each gets its own 4-byte-aligned buffer view in one new buffer. */
class Packer {
  constructor(src) {
    this.src = src;
    this.accessors = [];
    this.views = [];
    this.chunks = [];
    this.length = 0;
    this.map = new Map();
  }

  accessor(index) {
    if (this.map.has(index)) return this.map.get(index);
    const bytes = accessorBytes(this.src, index);
    const pad = (4 - (this.length % 4)) % 4;
    if (pad) this.chunks.push(Buffer.alloc(pad));
    this.length += pad;
    const { bufferView, byteOffset, ...rest } = this.src.json.accessors[index];
    const target = this.src.json.bufferViews[bufferView].target;
    this.views.push({ buffer: 0, byteOffset: this.length, byteLength: bytes.length, ...(target ? { target } : {}) });
    this.chunks.push(bytes);
    this.length += bytes.length;
    this.accessors.push({ ...rest, bufferView: this.views.length - 1 });
    const out = this.accessors.length - 1;
    this.map.set(index, out);
    return out;
  }

  bin() {
    return Buffer.concat(this.chunks, this.length);
  }
}

/** A GLB file: the 12-byte header, the JSON chunk padded with spaces, the BIN chunk padded with zeros. */
function glb(json, bin) {
  const pad = (b, fill) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  const jsonChunk = pad(Buffer.from(JSON.stringify(json), 'utf8'), 0x20);
  const binChunk = pad(bin, 0);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + binChunk.length, 8);
  const chunkHeader = (length, type) => {
    const h = Buffer.alloc(8);
    h.writeUInt32LE(length, 0);
    h.writeUInt32LE(type, 4);
    return h;
  };
  return Buffer.concat([header, chunkHeader(jsonChunk.length, 0x4e4f534a), jsonChunk, chunkHeader(binChunk.length, 0x004e4942), binChunk]);
}

const jointNames = (src) => src.json.skins[0].joints.map((i) => src.json.nodes[i].name);
const clipNames = (src) => (src.json.animations ?? []).map((a) => a.name);

function inverseBinds(src) {
  const b = accessorBytes(src, src.json.skins[0].inverseBindMatrices);
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
}

/** Checks `src` has the first body's rig: the same joints, in order, in the same bind pose. */
function checkRig(id, src, first) {
  if (src.json.skins?.length !== 1) fail(`${id}: expected one skin, found ${src.json.skins?.length ?? 0}`);
  if (src.json.meshes?.length !== 1) fail(`${id}: expected one mesh, found ${src.json.meshes?.length ?? 0}`);
  if (!first) return;
  const a = jointNames(src).join(','), b = jointNames(first.src).join(',');
  if (a !== b) fail(`${id}: its joints differ from ${first.id}'s:\n  ${a}\n  ${b}`);
  const m = inverseBinds(src), n = inverseBinds(first.src);
  for (let i = 0; i < m.length; i++) {
    if (Math.abs(m[i] - n[i]) > BIND_TOLERANCE) fail(`${id}: its bind pose differs from ${first.id}'s, so ${first.id}'s clips would not fit it`);
  }
  const extra = clipNames(src).filter((c) => !CLIPS.includes(c));
  if (extra.length) fail(`${id}: clips ${extra.join(', ')} are not among the pack's 17`);
}

/**
 * A body: every node (the mesh's renamed so it never shares a bone's name), the skin, the mesh, less any DROP_PARTS,
 * and the materials its parts still use.
 */
function packBody(id, src) {
  const p = new Packer(src);
  const { json } = src;
  const drop = DROP_PARTS[id] ?? [];
  const partName = (pr) => json.materials[pr.material]?.name;
  for (const name of drop) {
    if (!json.meshes.some((m) => m.primitives.some((pr) => partName(pr) === name))) fail(`${id}: has no ${name} part to drop`);
  }
  const materials = [];
  const material = new Map();
  const meshes = json.meshes.map((m) => ({
    ...m,
    primitives: m.primitives.filter((pr) => !drop.includes(partName(pr))).map((pr) => {
      if (pr.material !== undefined && !material.has(pr.material)) material.set(pr.material, materials.push(json.materials[pr.material]) - 1);
      return {
        ...pr,
        attributes: Object.fromEntries(Object.entries(pr.attributes).map(([k, v]) => [k, p.accessor(v)])),
        ...(pr.indices !== undefined ? { indices: p.accessor(pr.indices) } : {}),
        ...(pr.material !== undefined ? { material: material.get(pr.material) } : {}),
      };
    }),
  }));
  const skins = json.skins.map((s) => ({ ...s, inverseBindMatrices: p.accessor(s.inverseBindMatrices) }));
  // GLTFLoader gives each node a unique name in load order, and the pack's mesh node is called "Body", like the
  // pelvis bone: loaded first, it would push that bone to "Body_1", where anims.glb's tracks would miss it.
  const nodes = json.nodes.map((n) => (n.mesh !== undefined ? { ...n, name: id } : n));
  const out = {
    asset: { version: '2.0', generator: 'shiftwall pack-characters' },
    scene: json.scene ?? 0,
    scenes: json.scenes,
    nodes,
    meshes,
    materials,
    skins,
    accessors: p.accessors,
    bufferViews: p.views,
    buffers: [{ byteLength: p.length }],
  };
  return glb(out, p.bin());
}

/** The clips: the rig's nodes (every node without a mesh), the 17 animations, no mesh, skin or material. */
function packAnims(src) {
  const p = new Packer(src);
  const { json } = src;
  const keep = json.nodes.map((n, i) => (n.mesh === undefined ? i : -1)).filter((i) => i >= 0);
  const index = new Map(keep.map((old, i) => [old, i]));
  const nodes = keep.map((old) => {
    const { skin, children, ...n } = json.nodes[old];
    const kids = (children ?? []).filter((c) => index.has(c)).map((c) => index.get(c));
    return kids.length ? { ...n, children: kids } : n;
  });
  const scenes = json.scenes.map((s) => ({ ...s, nodes: s.nodes.filter((n) => index.has(n)).map((n) => index.get(n)) }));
  const animations = json.animations.map((a) => {
    const samplers = a.samplers.map((s) => ({ ...s, input: p.accessor(s.input), output: p.accessor(s.output) }));
    const channels = a.channels.map((c) => {
      if (!index.has(c.target.node)) fail(`clip ${a.name} drives a mesh node`);
      return { ...c, target: { ...c.target, node: index.get(c.target.node) } };
    });
    return { ...a, samplers, channels };
  });
  const out = {
    asset: { version: '2.0', generator: 'shiftwall pack-characters' },
    scene: json.scene ?? 0,
    scenes,
    nodes,
    animations,
    accessors: p.accessors,
    bufferViews: p.views,
    buffers: [{ byteLength: p.length }],
  };
  return glb(out, p.bin());
}

const [srcDir, outDir] = process.argv.slice(2);
if (!srcDir || !outDir) fail('usage: node scripts/pack-characters.mjs <srcDir> <outDir>');

let first = null;
const outputs = [];
for (const [id, file] of Object.entries(SOURCES)) {
  const src = readGltf(join(srcDir, file));
  checkRig(id, src, first);
  if (!first) {
    first = { id, src };
    const missing = CLIPS.filter((c) => !clipNames(src).includes(c));
    if (missing.length) fail(`${id}, whose clips anims.glb takes, lacks ${missing.join(', ')}`);
    if (clipNames(src).length !== CLIPS.length) fail(`${id}: expected the 17 clips once each, found ${clipNames(src).length}`);
  }
  // A body's own clips are dropped, so one missing a clip the first body has (Suit_Male has no Punch) is fine.
  outputs.push([`${id}.glb`, packBody(id, src)]);
}
outputs.push(['anims.glb', packAnims(first.src)]);

mkdirSync(outDir, { recursive: true });
let total = 0;
for (const [name, bytes] of outputs) {
  writeFileSync(join(outDir, name), bytes);
  total += bytes.length;
  console.log(`${name.padEnd(22)} ${(bytes.length / 1024).toFixed(0).padStart(6)} KiB`);
}
console.log(`${'total'.padEnd(22)} ${(total / 1024).toFixed(0).padStart(6)} KiB (${(total / 1024 / 1024).toFixed(2)} MiB)`);
