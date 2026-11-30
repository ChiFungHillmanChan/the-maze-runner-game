#!/usr/bin/env node
// Packs the motions the people take from Quaternius' Universal Animation Library 1 and 2 (CC0 1.0, the free Standard
// downloads, https://quaternius.itch.io/universal-animation-library and -2) into one file:
//
//   node scripts/pack-motions.mjs [out]        (out: public/humans/motions/ual.glb)
//
// It reads each pack's GLB without root motion from .cache/ual/x-UAL1 and x-UAL2 (the zips unpacked there, once, by
// hand; see tools/people/README.md), checks each against its sha256 in tools/people/assets.lock.json, and checks the two
// are on one skeleton. The output holds that skeleton's nodes less the fingers, the toes and the mannequin, a skin that
// names the kept bones and no mesh (GLTFLoader makes a skin's joints Bones, which the retarget reads; with no mesh bound,
// the rest it reads is the nodes' own, which it checks is the bind), and the clips PACKS names, each from its pack,
// keyed at 30 a second at most (resampled if keyed faster). A channel whose every key is its node's rest is left out, since the
// rest stands for it. src/render/human/motions.ts retargets the clips onto our bodies. It aborts, writing nothing, on a
// missing file, a sha256 not the lock's, a skeleton that differs, or a clip a pack lacks. Node built-ins only.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Each pack: its GLB under .cache/ual, its lock entry's id (tools/people/assets.lock.json), and the clips taken from it. */
const PACKS = [
  {
    lock: 'UAL1_Standard:glb',
    dir: 'x-UAL1',
    clips: [
      'A_TPose', 'Idle_Loop', 'Idle_Talking_Loop', 'Sitting_Enter', 'Sitting_Idle_Loop', 'Sitting_Exit', 'Walk_Loop',
      'Jog_Fwd_Loop', 'Sprint_Loop', 'Crouch_Idle_Loop', 'Crouch_Fwd_Loop', 'Roll', 'Jump_Loop', 'Push_Loop', 'Death01',
    ],
  },
  {
    lock: 'UAL2_Standard:glb',
    dir: 'x-UAL2',
    clips: [
      'ClimbUp_1m', 'TreeChopping_Loop', 'Farm_PlantSeed', 'Farm_Harvest', 'Farm_Watering', 'Walk_Carry_Loop', 'Consume',
      'Hit_Knockback', 'LayToIdle',
    ],
  },
];

/**
 * The bones kept: the 21 our joints map to (motions.ts UAL_MAP), from the root down. The fingers, the toes (ball) and
 * their leaves are dropped; no joint of ours follows them.
 */
const BONES = [
  'root', 'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head',
  'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r',
  'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r',
];

/** The most keys a second a packed clip keeps. */
const KEY_RATE = 30;
/** A channel is its node's rest, and is left out, if every key is within this of it (metres, or quaternion units). */
const REST_TOLERANCE = 1e-6;
/** A node's rest is its bind if each of its world matrix's entries is within this of the bind's. */
const BIND_TOLERANCE = 1e-4;

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const PATH_SIZE = { translation: 3, rotation: 4, scale: 3 };
const PATH_TYPE = { translation: 'VEC3', rotation: 'VEC4', scale: 'VEC3' };

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache', 'ual');

function fail(message) {
  console.error(`pack-motions: ${message}`);
  process.exit(1);
}

/** The lock's entries by id. */
function lockEntries() {
  const path = join(ROOT, 'tools', 'people', 'assets.lock.json');
  let lock;
  try {
    lock = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    fail(`${path}: not readable (${e.message})`);
  }
  return new Map(lock.map((e) => [e.id, e]));
}

/** A GLB's JSON and BIN chunks. */
function readGlb(path) {
  const b = readFileSync(path);
  if (b.readUInt32LE(0) !== 0x46546c67 || b.readUInt32LE(4) !== 2) fail(`${path}: not a glTF 2.0 GLB`);
  const jsonLength = b.readUInt32LE(12);
  if (b.readUInt32LE(16) !== 0x4e4f534a) fail(`${path}: its first chunk is not JSON`);
  const json = JSON.parse(b.subarray(20, 20 + jsonLength).toString('utf8'));
  const at = 20 + jsonLength;
  if (b.readUInt32LE(at + 4) !== 0x004e4942) fail(`${path}: its second chunk is not BIN`);
  const bin = b.subarray(at + 8, at + 8 + b.readUInt32LE(at));
  if (json.buffers?.length !== 1 || json.buffers[0].uri !== undefined) fail(`${path}: expected one buffer, the BIN chunk`);
  return { json, bin, bytes: b };
}

/** One accessor's floats, a copy. Only tightly packed float accessors are needed here. */
function floats(src, index) {
  const a = src.json.accessors[index];
  if (a.sparse || a.componentType !== 5126) fail(`accessor ${index} is not plain float`);
  const view = src.json.bufferViews[a.bufferView];
  const size = COMPONENTS[a.type];
  if (view.byteStride && view.byteStride !== 4 * size) fail(`accessor ${index} is interleaved`);
  const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out = new Float32Array(size * a.count);
  for (let i = 0; i < out.length; i++) out[i] = src.bin.readFloatLE(start + 4 * i);
  return out;
}

/** A node's rest, as glTF gives it (a missing part is the identity's). */
const restOf = (node) => ({
  translation: node.translation ?? [0, 0, 0],
  rotation: node.rotation ?? [0, 0, 0, 1],
  scale: node.scale ?? [1, 1, 1],
});

/** 4x4 column-major products, enough to walk a node tree. */
function compose({ translation: t, rotation: [x, y, z, w], scale: s }) {
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [
    (1 - 2 * (yy + zz)) * s[0], 2 * (xy + wz) * s[0], 2 * (xz - wy) * s[0], 0,
    2 * (xy - wz) * s[1], (1 - 2 * (xx + zz)) * s[1], 2 * (yz + wx) * s[1], 0,
    2 * (xz + wy) * s[2], 2 * (yz - wx) * s[2], (1 - 2 * (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}
function multiply(a, b) {
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[4 * c + r] += a[4 * k + r] * b[4 * c + k];
  return out;
}

/** Each node's world matrix at rest, and its parent's index. */
function worlds(json) {
  const parent = new Map();
  json.nodes.forEach((n, i) => (n.children ?? []).forEach((c) => parent.set(c, i)));
  const world = new Map();
  const of = (i) => {
    if (!world.has(i)) {
      const local = compose(restOf(json.nodes[i]));
      world.set(i, parent.has(i) ? multiply(of(parent.get(i)), local) : local);
    }
    return world.get(i);
  };
  json.nodes.forEach((_, i) => of(i));
  return { world, parent };
}

/** The skin's joints by name, each with its node and its inverse bind matrix. */
function skeleton(src) {
  if (src.json.skins?.length !== 1) fail(`${src.name}: expected one skin, found ${src.json.skins?.length ?? 0}`);
  const skin = src.json.skins[0];
  const ibm = floats(src, skin.inverseBindMatrices);
  return new Map(skin.joints.map((node, j) => [src.json.nodes[node].name, { node, ibm: Array.from(ibm.subarray(16 * j, 16 * j + 16)) }]));
}

/** Checks the second pack's skeleton is the first's: the same joints, hierarchy, rest and bind. */
function checkSameSkeleton(a, b) {
  const ja = skeleton(a), jb = skeleton(b);
  if ([...ja.keys()].join(',') !== [...jb.keys()].join(',')) fail(`${b.name}'s joints differ from ${a.name}'s`);
  const pa = worlds(a.json).parent, pb = worlds(b.json).parent;
  for (const [name, { node, ibm }] of ja) {
    const other = jb.get(name);
    const parentName = (src, parents, i) => (parents.has(i) ? src.json.nodes[parents.get(i)].name : null);
    if (parentName(a, pa, node) !== parentName(b, pb, other.node)) fail(`${name} hangs from another bone in ${b.name}`);
    const ra = restOf(a.json.nodes[node]), rb = restOf(b.json.nodes[other.node]);
    for (const path of ['translation', 'rotation', 'scale']) {
      if (ra[path].some((v, i) => v !== rb[path][i])) fail(`${name}'s rest ${path} differs in ${b.name}`);
    }
    if (ibm.some((v, i) => v !== other.ibm[i])) fail(`${name}'s bind differs in ${b.name}`);
  }
}

/** Checks each kept bone's rest is its bind, so the packed file, which has no skin, keeps the rest the retarget reads. */
function checkRestIsBind(src) {
  const joints = skeleton(src);
  const { world } = worlds(src.json);
  for (const name of BONES) {
    const joint = joints.get(name);
    if (!joint) fail(`${src.name} has no bone ${name}`);
    const m = multiply(world.get(joint.node), joint.ibm); // the identity, if the rest is the bind
    m.forEach((v, i) => {
      if (Math.abs(v - (i % 5 === 0 ? 1 : 0)) > BIND_TOLERANCE) fail(`${src.name}: ${name}'s rest is not its bind`);
    });
  }
}

/** The kept nodes, from the scene's root down: the armature, then BONES, each with only its kept children. */
function keptNodes(src) {
  const { json } = src;
  const sceneRoots = json.scenes[json.scene ?? 0].nodes;
  const keep = [];
  const visit = (i) => {
    const n = json.nodes[i];
    if (n.mesh !== undefined) return; // the mannequin
    const isRoot = sceneRoots.includes(i);
    if (!isRoot && !BONES.includes(n.name)) return;
    keep.push(i);
    for (const c of n.children ?? []) visit(c);
  };
  for (const i of sceneRoots) visit(i);
  for (const name of BONES) if (!keep.some((i) => json.nodes[i].name === name)) fail(`${src.name}: ${name} is not under the scene`);
  const index = new Map(keep.map((old, i) => [old, i]));
  const nodes = keep.map((old) => {
    const { children, skin, mesh, ...n } = json.nodes[old];
    const kids = (children ?? []).filter((c) => index.has(c)).map((c) => index.get(c));
    return kids.length ? { ...n, children: kids } : n;
  });
  return { nodes, index, roots: sceneRoots.filter((i) => index.has(i)).map((i) => index.get(i)) };
}

/** A quaternion's distance from another, as the same turn (q and -q are one). */
function quatApart(a, b) {
  let plus = 0, minus = 0;
  for (let i = 0; i < 4; i++) {
    plus = Math.max(plus, Math.abs(a[i] - b[i]));
    minus = Math.max(minus, Math.abs(a[i] + b[i]));
  }
  return Math.min(plus, minus);
}

/** Whether every key of a channel's values is its node's rest. */
function atRest(values, path, rest) {
  const size = PATH_SIZE[path];
  for (let k = 0; k < values.length; k += size) {
    const key = Array.from(values.subarray(k, k + size));
    const off = path === 'rotation' ? quatApart(key, rest) : Math.max(...key.map((v, i) => Math.abs(v - rest[i])));
    if (off > REST_TOLERANCE) return false;
  }
  return true;
}

/** Linear (or, for rotations, shortest-way spherical) interpolation of a channel's keys, at `t`. */
function sample(times, values, size, path, t) {
  let k = 0;
  while (k < times.length - 2 && times[k + 1] < t) k++;
  const span = times[k + 1] - times[k];
  const u = span > 0 ? Math.min(1, Math.max(0, (t - times[k]) / span)) : 0;
  const a = Array.from(values.subarray(size * k, size * k + size)), b = Array.from(values.subarray(size * (k + 1), size * (k + 2)));
  if (path !== 'rotation') return a.map((v, i) => v + (b[i] - v) * u);
  let dot = a.reduce((s, v, i) => s + v * b[i], 0);
  if (dot < 0) {
    for (let i = 0; i < 4; i++) b[i] = -b[i];
    dot = -dot;
  }
  if (dot > 0.9995) {
    const q = a.map((v, i) => v + (b[i] - v) * u);
    const n = Math.hypot(...q);
    return q.map((v) => v / n);
  }
  const theta = Math.acos(dot), sin = Math.sin(theta);
  const wa = Math.sin((1 - u) * theta) / sin, wb = Math.sin(u * theta) / sin;
  return a.map((v, i) => wa * v + wb * b[i]);
}

/** A clip's keys: its own, or KEY_RATE a second over its length if it is keyed faster. */
function keyTimes(times) {
  const span = times[times.length - 1] - times[0];
  if (times.length < 2 || (times.length - 1) / span <= KEY_RATE + 1e-3) return { times, resampled: false };
  const n = Math.max(1, Math.round(span * KEY_RATE));
  return { times: Float32Array.from({ length: n + 1 }, (_, k) => times[0] + (k * span) / n), resampled: true };
}

/** Writes accessors into one new buffer, each in its own 4-byte-aligned view. */
class Writer {
  constructor() {
    this.accessors = [];
    this.views = [];
    this.chunks = [];
    this.length = 0;
  }

  floats(values, type, minMax) {
    const bytes = Buffer.alloc(4 * values.length);
    values.forEach((v, i) => bytes.writeFloatLE(v, 4 * i));
    this.views.push({ buffer: 0, byteOffset: this.length, byteLength: bytes.length });
    this.chunks.push(bytes);
    this.length += bytes.length; // floats keep the length a multiple of 4
    const count = values.length / COMPONENTS[type];
    this.accessors.push({ bufferView: this.views.length - 1, componentType: 5126, count, type, ...(minMax ? minMax : {}) });
    return this.accessors.length - 1;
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
  header.writeUInt32LE(0x46546c67, 0);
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

const out = process.argv[2] ?? join(ROOT, 'public', 'humans', 'motions', 'ual.glb');
const locks = lockEntries();

const sources = PACKS.map((pack) => {
  const entry = locks.get(pack.lock);
  if (!entry) fail(`tools/people/assets.lock.json has no ${pack.lock}`);
  const path = join(CACHE, pack.dir, entry.file);
  if (!existsSync(path)) {
    fail(`${path} is missing. Download Universal Animation Library ${pack.dir.slice(-1)} (the free Standard download, CC0) once ` +
      `from quaternius.itch.io, check the zip's sha256 against tools/people/assets.lock.json, and unzip it into .cache/ual/${pack.dir}.`);
  }
  const src = { ...readGlb(path), name: pack.lock, clips: pack.clips };
  const sha = createHash('sha256').update(src.bytes).digest('hex');
  if (sha !== entry.sha256) fail(`${path}: sha256 ${sha} is not the locked ${entry.sha256}`);
  return src;
});
for (const src of sources.slice(1)) checkSameSkeleton(sources[0], src);
for (const src of sources) checkRestIsBind(src);

const { nodes, index, roots } = keptNodes(sources[0]);
const keptName = new Map([...index].map(([old, i]) => [sources[0].json.nodes[old].name, i]));
const writer = new Writer();
const animations = [];
const report = [];
const taken = new Set();
for (const src of sources) {
  const byName = new Map((src.json.animations ?? []).map((a) => [a.name, a]));
  for (const name of src.clips) {
    if (taken.has(name)) fail(`${name} is taken twice`);
    taken.add(name);
    const anim = byName.get(name);
    if (!anim) fail(`${src.name} has no clip ${name}`);
    const samplers = [], channels = [];
    const inputs = new Map(); // source input accessor -> [our input accessor, its times, whether resampled]
    let kept = 0, dropped = 0, keys = 0, resampled = false;
    for (const c of anim.channels) {
      const node = src.json.nodes[c.target.node];
      if (!keptName.has(node.name)) continue; // a finger, a toe or a leaf
      const s = anim.samplers[c.sampler];
      if ((s.interpolation ?? 'LINEAR') !== 'LINEAR') fail(`${name}: ${node.name}'s ${c.target.path} is not linear`);
      const values = floats(src, s.output);
      if (atRest(values, c.target.path, restOf(node)[c.target.path])) {
        dropped++;
        continue;
      }
      if (!inputs.has(s.input)) {
        const source = floats(src, s.input);
        const k = keyTimes(source);
        const accessor = writer.floats(k.times, 'SCALAR', { min: [k.times[0]], max: [k.times[k.times.length - 1]] });
        inputs.set(s.input, { accessor, source, times: k.times, resampled: k.resampled });
      }
      const input = inputs.get(s.input);
      const size = PATH_SIZE[c.target.path];
      const output = input.resampled
        ? Float32Array.from(Array.from(input.times).flatMap((t) => sample(input.source, values, size, c.target.path, t)))
        : values;
      samplers.push({ input: input.accessor, output: writer.floats(output, PATH_TYPE[c.target.path]), interpolation: 'LINEAR' });
      channels.push({ sampler: samplers.length - 1, target: { node: keptName.get(node.name), path: c.target.path } });
      kept++;
      keys = Math.max(keys, input.times.length);
      resampled ||= input.resampled;
    }
    if (channels.length === 0) fail(`${name} moves none of the kept bones`);
    animations.push({ name, samplers, channels });
    report.push(`${name.padEnd(20)} ${String(keys).padStart(4)} keys ${String(kept).padStart(3)} channels (${dropped} at rest, left out)${resampled ? ', resampled to 30/s' : ''}`);
  }
}

const json = {
  asset: { version: '2.0', generator: 'shiftwall pack-motions (Universal Animation Library 1 and 2 by Quaternius, CC0 1.0)' },
  scene: 0,
  scenes: [{ nodes: roots }],
  nodes,
  skins: [{ joints: BONES.map((name) => keptName.get(name)) }],
  animations,
  accessors: writer.accessors,
  bufferViews: writer.views,
  buffers: [{ byteLength: writer.length }],
};
const bytes = glb(json, writer.bin());
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, bytes);
for (const line of report) console.log(line);
console.log(`${nodes.length} nodes, ${animations.length} clips, ${(bytes.length / 1024).toFixed(0)} KiB`);
