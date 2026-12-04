import * as THREE from 'three';
import type { BodyId } from '../people/bodies';
import { CLIP_NAMES, figureMaterial, type BodyTemplate, type CharacterKit, type Motion } from './characters';
import { finish, type Steps } from './clips';

// The people's kit as one file (src/render/baked/kit.bin, which npm run bake:kit writes: scripts/bakeKit.ts): every
// body as prepareBody made it and every motion's clip, so the page rebuilds the very same three.js objects with no
// GLTFLoader, no merge and no code clips, in short steps.
//
// The file is a 20-byte header (little-endian u32s: KIT_MAGIC, KIT_VERSION, the index's length, the data's length, the
// FNV-1a 32 of the index), a JSON index padded with spaces to a multiple of 8, and the data: every array at an 8-aligned
// offset, zero-padded to a multiple of 8. The index holds only strings, integers, booleans and userData; every other
// number is in an f64 array. An array is stored once, by identity: a second use is the same ref, which is how a pack
// clip's shared times stay shared. The encoder checks that every own field it does not carry is the value a fresh
// object has, and throws if not, so nothing is lost without a word.

/** The bytes "SWKT", read as a little-endian u32. */
export const KIT_MAGIC = 0x544b5753;
export const KIT_VERSION = 1;
const HEADER = 20;

/** A kit file the page cannot use: why (`reason`), and the URL it came from if it was fetched. */
export class KitError extends Error {
  constructor(readonly reason: string, readonly url: string | null = null) {
    super(`kit${url ? ` ${url}` : ''}: ${reason} (npm run bake:kit makes it)`);
    this.name = 'KitError';
  }
}

const KINDS = { f32: Float32Array, f64: Float64Array, u8: Uint8Array, u16: Uint16Array, u32: Uint32Array } as const;
type Kind = keyof typeof KINDS;
type Stored = Float32Array | Float64Array | Uint8Array | Uint16Array | Uint32Array;
const KIND_OF = new Map<unknown, Kind>(Object.entries(KINDS).map(([k, C]) => [C, k as Kind]));

/** Where an array is: its kind, its byte offset in the data, its element count, and the sum of its padded bytes. */
interface Ref { k: Kind; o: number; n: number; s: number }

type NodeType = 'Group' | 'Object3D' | 'Bone' | 'SkinnedMesh';
/** A node: `t` is where its position, quaternion and scale start in its body's `transforms`, `q` whether its quaternion is set (the Euler rule). */
interface NodeEntry { type: NodeType; name: string; userData: unknown; t: number; q: boolean; children: number[] }
interface BodyEntry {
  id: string;
  parts: readonly string[];
  /** The body's tree in traversal order: the root is node 0. */
  nodes: NodeEntry[];
  /** Each node's position, quaternion and scale: 10 doubles a node. */
  transforms: Ref;
  /** The mesh's attributes in order, all but `part` and `color`, which come last and are stored as `runs`. */
  attributes: { name: string; array: Ref; itemSize: number }[];
  index: Ref;
  skeleton: { bones: number[]; inverses: Ref };
  bindMatrix: Ref;
  /** `part` and `color` as runs of one part and colour: each run's vertex count, part and three colour values. */
  runs: { counts: Ref; parts: Ref; colors: Ref };
}
interface TrackEntry { type: 'vector' | 'quaternion'; name: string; times: Ref; values: Ref; interpolation: number }
interface ClipEntry { motion: string; name: string; duration: Ref; blendMode: number; userData: unknown; tracks: TrackEntry[] }
interface KitIndex { bodies: BodyEntry[]; clips: ClipEntry[] }

const pad8 = (n: number): number => Math.ceil(n / 8) * 8;

/** FNV-1a 32 over bytes (the props file, render/propsFile, takes its checksums with it too). */
export function sumBytes(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193) >>> 0;
  return h;
}

/** FNV-1a 32 taken a u32 word at a time (an array's padded bytes, as the little-endian machines the page runs on read them). */
function sumWords(words: Uint32Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words[i], 0x01000193) >>> 0;
  return h;
}

// ——— The rules both sides keep ———

const NODE_TYPES: Record<NodeType, new () => THREE.Object3D> = {
  Group: THREE.Group, Object3D: THREE.Object3D, Bone: THREE.Bone, SkinnedMesh: THREE.SkinnedMesh,
};

/**
 * Sets a node's position, quaternion and scale from 10 doubles at `at`. The Euler rule: the quaternion is set only when
 * `q`, because setting it also sets the rotation from it, and setting (0, 0, 0, 1) gives rotation (-0, 0, -0): a mesh
 * whose matrix was decomposed has that, a fresh Group has (0, 0, 0).
 */
function setTransform(o: THREE.Object3D, tr: Float64Array, at: number, q: boolean): void {
  o.position.set(tr[at], tr[at + 1], tr[at + 2]);
  if (q) o.quaternion.set(tr[at + 3], tr[at + 4], tr[at + 5], tr[at + 6]);
  o.scale.set(tr[at + 7], tr[at + 8], tr[at + 9]);
}

/** Whether a node's quaternion or rotation is not exactly a fresh one's, -0 included: the Euler rule's `q`. */
function turned(o: THREE.Object3D): boolean {
  const { quaternion: q, rotation: r } = o;
  return ![q.x, q.y, q.z, r.x, r.y, r.z].every((v) => Object.is(v, 0)) || !Object.is(q.w, 1);
}

// ——— Writing ———

type Rec = Record<string, unknown>;

function sameBytes(a: ArrayBufferView, b: ArrayBufferView): boolean {
  if (a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), y = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

/** Whether two values are the same: the same bits, or objects of one class whose own keys hold the same (arrays by their bytes, functions by identity). */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (ArrayBuffer.isView(a)) return sameBytes(a, b as ArrayBufferView);
  const ka = Object.getOwnPropertyNames(a), kb = Object.getOwnPropertyNames(b);
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && same((a as Rec)[k], (b as Rec)[k]));
}

/** Throws unless every own key of `o` that the kit does not carry holds what it holds on `fresh`, an object built as the decoder builds it. */
function checkDefaults(path: string, o: object, fresh: object, carried: ReadonlySet<string>): void {
  for (const k of new Set([...Object.getOwnPropertyNames(o), ...Object.getOwnPropertyNames(fresh)])) {
    if (!carried.has(k) && !same((o as Rec)[k], (fresh as Rec)[k])) throw new Error(`kit: ${path} ${k} is not the default: carry it in kitFile.ts`);
  }
}

/** What each object carries in the file; every other own key is checked against a fresh one. */
const IDENTITY = ['id', 'uuid'];
/**
 * matrix and matrixWorld are not stored: root.updateMatrixWorld(true) makes them from the rest, as prepareBody's last
 * step does, and with them a mesh's bindMatrixInverse (in the attached bind mode, which is checked: the inverse of its
 * matrixWorld). The bake's round trip (scripts/bakeKit.ts) checks all three.
 */
const NODE_CARRIED = new Set([...IDENTITY, 'name', 'userData', 'parent', 'children', 'position', 'quaternion', 'rotation', 'scale', 'matrix', 'matrixWorld']);
const MESH_CARRIED = new Set([...NODE_CARRIED, 'geometry', 'material', 'skeleton', 'bindMatrix', 'bindMatrixInverse']);
const GEOMETRY_CARRIED = new Set([...IDENTITY, 'index', 'attributes']);
/** An attribute is checked against one made on its own array, so array, itemSize and what follows from them match. */
const ATTRIBUTE_CARRIED = new Set(IDENTITY);
const SKELETON_CARRIED = new Set([...IDENTITY, 'bones', 'boneInverses']);
const CLIP_CARRIED = new Set([...IDENTITY, 'name', 'tracks', 'duration', 'blendMode', 'userData']);
const TRACK_CARRIED = new Set(['name', 'times', 'values']);

const ATTRIBUTE_KINDS: readonly Kind[] = ['f32', 'u8', 'u16', 'u32'];
const INDEX_KINDS: readonly Kind[] = ['u16', 'u32'];

function int(path: string, n: number): number {
  if (!Number.isInteger(n) || Object.is(n, -0)) throw new Error(`kit: ${path} is not an integer: carry it in kitFile.ts`);
  return n;
}

function json(path: string, v: unknown): unknown {
  if (!same(JSON.parse(JSON.stringify(v) ?? 'null'), v)) throw new Error(`kit: ${path} userData does not come back the same from JSON: carry it in kitFile.ts`);
  return v;
}

/** An array's kind; throws unless it is one of `kinds`. */
function kindOf(path: string, a: ArrayBufferView, kinds: readonly Kind[]): Kind {
  const k = KIND_OF.get(a.constructor);
  if (k === undefined || !kinds.includes(k)) throw new Error(`kit: ${path} is a ${a.constructor.name}: carry it in kitFile.ts`);
  return k;
}

/** The arrays of a kit being written: each stored once, by identity, at an 8-aligned offset and zero-padded. */
class ArrayWriter {
  private readonly refs = new Map<ArrayBufferView, Ref>();
  readonly chunks: Uint8Array[] = [];
  length = 0;

  store(path: string, a: ArrayBufferView, kinds: readonly Kind[]): Ref {
    const k = kindOf(path, a, kinds);
    const known = this.refs.get(a);
    if (known) return known;
    const padded = new Uint8Array(pad8(a.byteLength));
    padded.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
    const ref: Ref = { k, o: this.length, n: (a as Stored).length, s: sumWords(new Uint32Array(padded.buffer)) };
    this.refs.set(a, ref);
    this.chunks.push(padded);
    this.length += padded.length;
    return ref;
  }

  /** Numbers the index cannot hold exactly, as doubles. */
  f64(values: ArrayLike<number>): Ref {
    return this.store('', Float64Array.from(values), ['f64']);
  }
}

/** Throws unless `a` is a plain BufferAttribute over an array of one of `kinds`, its every other field the default. */
function checkAttribute(path: string, a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, kinds: readonly Kind[]): THREE.BufferAttribute {
  if (a.constructor !== THREE.BufferAttribute) throw new Error(`kit: ${path} is a ${a.constructor.name}: carry it in kitFile.ts`);
  const attribute = a as THREE.BufferAttribute;
  kindOf(`${path} array`, attribute.array, kinds);
  checkDefaults(path, attribute, new THREE.BufferAttribute(attribute.array, attribute.itemSize), ATTRIBUTE_CARRIED);
  return attribute;
}

/** `part` and `color` as runs of vertices with one part and one colour (the same bits), and the colour's bits copied as they are. */
function runsOf(part: Uint8Array, color: Float32Array): { counts: Uint32Array; parts: Uint8Array; colors: Float32Array } {
  const bits = new Uint32Array(color.buffer, color.byteOffset, color.length);
  const counts: number[] = [], parts: number[] = [], colors: number[] = [];
  for (let v = 0; v < part.length; v++) {
    const r = counts.length - 1, c = 3 * v;
    if (r >= 0 && parts[r] === part[v] && colors[3 * r] === bits[c] && colors[3 * r + 1] === bits[c + 1] && colors[3 * r + 2] === bits[c + 2]) {
      counts[r]++;
    } else {
      counts.push(1);
      parts.push(part[v]);
      colors.push(bits[c], bits[c + 1], bits[c + 2]);
    }
  }
  return { counts: Uint32Array.from(counts), parts: Uint8Array.from(parts), colors: new Float32Array(Uint32Array.from(colors).buffer) };
}

function nodeType(path: string, o: THREE.Object3D): NodeType {
  for (const [type, C] of Object.entries(NODE_TYPES)) if (o.constructor === C) return type as NodeType;
  throw new Error(`kit: ${path} is a ${o.constructor.name}: carry it in kitFile.ts`);
}

function encodeBody(id: BodyId, t: BodyTemplate | undefined, arrays: ArrayWriter): BodyEntry {
  if (!t) throw new Error(`kit: the kit has no body ${id}`);
  if (t.root.parent !== null) throw new Error(`kit: ${id}'s root has a parent: carry it in kitFile.ts`);
  const nodes: THREE.Object3D[] = [];
  t.root.traverse((o) => { nodes.push(o); });
  const at = new Map(nodes.map((o, i) => [o, i]));
  const transforms = new Float64Array(10 * nodes.length);
  const entries = nodes.map((o, i): NodeEntry => {
    const path = `${id} node ${i} (${o.name})`;
    const type = nodeType(path, o);
    if (type === 'SkinnedMesh' && o !== t.mesh) throw new Error(`kit: ${path} is a second skinned mesh: carry it in kitFile.ts`);
    checkDefaults(path, o, new NODE_TYPES[type](), type === 'SkinnedMesh' ? MESH_CARRIED : NODE_CARRIED);
    o.position.toArray(transforms, 10 * i);
    o.quaternion.toArray(transforms, 10 * i + 3);
    o.scale.toArray(transforms, 10 * i + 7);
    // The Euler rule, replayed as the decoder plays it: what it gives must be the node's own rotation, to the bit.
    const q = turned(o), replay = new THREE.Object3D();
    setTransform(replay, transforms, 10 * i, q);
    const r = o.rotation, back = replay.rotation;
    if (r.order !== back.order) throw new Error(`kit: ${path} rotation order is not the default: carry it in kitFile.ts`);
    if (!Object.is(back.x, r.x) || !Object.is(back.y, r.y) || !Object.is(back.z, r.z)) {
      throw new Error(`kit: ${path} rotation is not the one its quaternion gives: carry it in kitFile.ts`);
    }
    return { type, name: o.name, userData: json(path, o.userData), t: 10 * i, q, children: o.children.map((c) => at.get(c)!) };
  });

  const mesh = t.mesh;
  if (!at.has(mesh)) throw new Error(`kit: ${id}'s mesh is not in its tree: carry it in kitFile.ts`);
  const material = (m: THREE.Material): unknown => ({ ...m.toJSON(), uuid: null });
  if (Array.isArray(mesh.material) || !same(material(mesh.material), material(figureMaterial()))) {
    throw new Error(`kit: ${id}'s material is not figureMaterial(): carry it in kitFile.ts`);
  }

  const g = mesh.geometry;
  if (g.constructor !== THREE.BufferGeometry) throw new Error(`kit: ${id}'s geometry is a ${g.constructor.name}: carry it in kitFile.ts`);
  checkDefaults(`${id} geometry`, g, new THREE.BufferGeometry(), GEOMETRY_CARRIED);
  const names = Object.keys(g.attributes);
  if (names.slice(-2).join(',') !== 'part,color') throw new Error(`kit: ${id}'s attributes do not end with part and color: carry them in kitFile.ts`);
  const attributes = names.slice(0, -2).map((name) => {
    const a = checkAttribute(`${id} attribute ${name}`, g.attributes[name], ATTRIBUTE_KINDS);
    return { name, array: arrays.store(`${id} attribute ${name} array`, a.array, ATTRIBUTE_KINDS), itemSize: int(`${id} attribute ${name} itemSize`, a.itemSize) };
  });
  if (!g.index || g.index.itemSize !== 1) throw new Error(`kit: ${id} has no index of one item a vertex: carry it in kitFile.ts`);
  const index = arrays.store(`${id} index array`, checkAttribute(`${id} index`, g.index, INDEX_KINDS).array, INDEX_KINDS);

  // part and color are checked as attributes, but stored as runs (a body's colour alone would be ~100 KB of repeats).
  const part = checkAttribute(`${id} attribute part`, g.attributes.part, ['u8']);
  const color = checkAttribute(`${id} attribute color`, g.attributes.color, ['f32']);
  if (part.itemSize !== 1 || color.itemSize !== 3 || color.count !== part.count) throw new Error(`kit: ${id}'s part and color are not one and three values a vertex: carry them in kitFile.ts`);
  const runs = runsOf(part.array as Uint8Array, color.array as Float32Array);

  const skeleton = mesh.skeleton;
  if (skeleton.constructor !== THREE.Skeleton) throw new Error(`kit: ${id}'s skeleton is a ${skeleton.constructor.name}: carry it in kitFile.ts`);
  const bones = skeleton.bones.map((b, j) => {
    const n = at.get(b);
    if (n === undefined) throw new Error(`kit: ${id}'s bone ${j} is not in its tree: carry it in kitFile.ts`);
    return n;
  });
  if (skeleton.boneInverses.length !== bones.length) throw new Error(`kit: ${id} has ${bones.length} bones and ${skeleton.boneInverses.length} inverses`);
  checkDefaults(`${id} skeleton`, skeleton, new THREE.Skeleton(skeleton.bones, skeleton.boneInverses), SKELETON_CARRIED);

  return {
    id,
    parts: t.parts,
    nodes: entries,
    transforms: arrays.store(`${id} transforms`, transforms, ['f64']),
    attributes,
    index,
    skeleton: { bones, inverses: arrays.f64(skeleton.boneInverses.flatMap((m) => m.elements)) },
    bindMatrix: arrays.f64(mesh.bindMatrix.elements),
    runs: { counts: arrays.store('', runs.counts, ['u32']), parts: arrays.store('', runs.parts, ['u8']), colors: arrays.store('', runs.colors, ['f32']) },
  };
}

const TRACK_TYPES = { vector: THREE.VectorKeyframeTrack, quaternion: THREE.QuaternionKeyframeTrack } as const;

function encodeTrack(path: string, t: THREE.KeyframeTrack, arrays: ArrayWriter): TrackEntry {
  const type = (Object.keys(TRACK_TYPES) as (keyof typeof TRACK_TYPES)[]).find((k) => t.constructor === TRACK_TYPES[k]);
  if (type === undefined) throw new Error(`kit: ${path} is a ${t.constructor.name}: the kit carries only vector and quaternion tracks`);
  const interpolation = t.getInterpolation();
  // Made with the track's interpolation: a createInterpolant of its own (GLTFLoader's cubic spline) is then not the default.
  checkDefaults(path, t, new TRACK_TYPES[type](t.name, t.times, t.values, interpolation), TRACK_CARRIED);
  return {
    type,
    name: t.name,
    times: arrays.store(`${path} times`, t.times, ['f32']),
    values: arrays.store(`${path} values`, t.values, ['f32']),
    interpolation: int(`${path} interpolation`, interpolation),
  };
}

function encodeClip(motion: Motion, clip: THREE.AnimationClip, arrays: ArrayWriter): ClipEntry {
  const path = `clip ${motion}`;
  if (clip.constructor !== THREE.AnimationClip) throw new Error(`kit: ${path} is a ${clip.constructor.name}: carry it in kitFile.ts`);
  checkDefaults(path, clip, new THREE.AnimationClip(clip.name, clip.duration, clip.tracks, clip.blendMode), CLIP_CARRIED);
  return {
    motion,
    name: clip.name,
    duration: arrays.f64([clip.duration]),
    blendMode: int(`${path} blendMode`, clip.blendMode),
    userData: json(path, clip.userData),
    tracks: clip.tracks.map((t, i) => encodeTrack(`${path} track ${i} (${t.name})`, t, arrays)),
  };
}

/**
 * The kit as a file: `bodies`, in that order, and every clip the kit has, in its order. Throws, naming the field, if
 * the kit holds anything the file does not carry.
 */
export function encodeKit(kit: CharacterKit, bodies: readonly BodyId[]): Uint8Array {
  const arrays = new ArrayWriter();
  const index: KitIndex = {
    bodies: bodies.map((id) => encodeBody(id, kit.bodies.get(id), arrays)),
    clips: [...kit.clips].map(([motion, clip]) => encodeClip(motion, clip, arrays)),
  };
  const text = new TextEncoder().encode(JSON.stringify(index));
  const indexLength = pad8(text.length);
  const out = new Uint8Array(HEADER + indexLength + arrays.length);
  out.set(text, HEADER);
  out.fill(0x20, HEADER + text.length, HEADER + indexLength);
  let at = HEADER + indexLength;
  for (const chunk of arrays.chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  const header = new DataView(out.buffer);
  header.setUint32(0, KIT_MAGIC, true);
  header.setUint32(4, KIT_VERSION, true);
  header.setUint32(8, indexLength, true);
  header.setUint32(12, arrays.length, true);
  header.setUint32(16, sumBytes(out.subarray(HEADER, HEADER + indexLength)), true);
  return out;
}

// ——— Reading ———

/** The file's arrays: each copied out of the file once (so it owns its buffer, as prepareBody's do), after its sum is checked. */
class ArrayReader {
  private readonly cache = new Map<string, Stored>();

  constructor(private readonly file: ArrayBuffer, private readonly start: number, private readonly length: number) {}

  /** The array `r` names; `array N` in an error is its offset in the data, as in its ref. */
  get(r: Ref): Stored {
    const key = `${r.k}:${r.o}:${r.n}:${r.s}`;
    const known = this.cache.get(key);
    if (known) return known;
    const Ctor = Object.hasOwn(KINDS, r.k) ? KINDS[r.k] : undefined;
    const bytes = Ctor ? r.n * Ctor.BYTES_PER_ELEMENT : NaN;
    if (!Ctor || !Number.isSafeInteger(r.o) || r.o < 0 || r.o % 8 !== 0 || !Number.isSafeInteger(r.n) || r.n < 0 || r.o + pad8(bytes) > this.length) {
      throw new KitError(`array ${r.o} is out of range`);
    }
    // The data starts 4 bytes past an 8-aligned offset (a 20-byte header, an index a multiple of 8), so its words are aligned.
    const at = this.start + r.o;
    if (sumWords(new Uint32Array(this.file, at, pad8(bytes) / 4)) !== r.s) throw new KitError(`array ${r.o} fails its checksum`);
    const a = new Ctor(this.file.slice(at, at + bytes));
    this.cache.set(key, a);
    return a;
  }
}

/** The opening as text, for saying what a file that is not a kit is instead. */
function opening(bytes: Uint8Array): string {
  return JSON.stringify(Array.from(new TextDecoder().decode(bytes.subarray(0, 16))).slice(0, 16).join(''));
}

/** Step 0: the header and the index, checked; the kit must hold `bodies` and every motion, in order. */
function readIndex(file: ArrayBuffer, bodies: readonly BodyId[]): { index: KitIndex; arrays: ArrayReader } {
  const bytes = new Uint8Array(file), view = new DataView(file);
  if (bytes.length < 4 || view.getUint32(0, true) !== KIT_MAGIC) throw new KitError(`not a kit file (it starts ${opening(bytes)})`);
  if (bytes.length < HEADER) throw new KitError(`cut short (${bytes.length} of ${HEADER} bytes)`);
  const version = view.getUint32(4, true);
  if (version !== KIT_VERSION) throw new KitError(`version ${version}; this page reads version ${KIT_VERSION}`);
  const indexLength = view.getUint32(8, true), dataLength = view.getUint32(12, true);
  const total = HEADER + indexLength + dataLength;
  if (bytes.length < total) throw new KitError(`cut short (${bytes.length} of ${total} bytes)`);
  if (bytes.length > total) throw new KitError(`too long (${bytes.length} of ${total} bytes)`);
  const text = bytes.subarray(HEADER, HEADER + indexLength);
  if (sumBytes(text) !== view.getUint32(16, true)) throw new KitError('the index fails its checksum');
  const index = JSON.parse(new TextDecoder().decode(text)) as KitIndex;

  const held = index.bodies.map((b) => b.id).join(','), wanted = bodies.join(',');
  if (held !== wanted) throw new KitError(`holds bodies ${held}; this page wants ${wanted}`);
  const motions = index.clips.map((c) => c.motion).join(','), wantedMotions = Object.keys(CLIP_NAMES).join(',');
  if (motions !== wantedMotions) throw new KitError(`holds motions ${motions}; this page wants ${wantedMotions}`);
  return { index, arrays: new ArrayReader(file, HEADER + indexLength, dataLength) };
}

/** `part` and `color` from their runs: each run's part filled, and its colour repeated by doubling (each copy a native move). */
function refill(counts: Uint32Array, parts: Uint8Array, colors: Float32Array): { part: Uint8Array; color: Float32Array } {
  let total = 0;
  for (const n of counts) total += n;
  const part = new Uint8Array(total), color = new Float32Array(3 * total);
  for (let r = 0, at = 0; r < counts.length; at += counts[r], r++) {
    part.fill(parts[r], at, at + counts[r]);
    const start = 3 * at, length = 3 * counts[r];
    color.set(colors.subarray(3 * r, 3 * r + 3), start);
    for (let filled = 3; filled < length; filled *= 2) color.copyWithin(start + filled, start, start + Math.min(filled, length - filled));
  }
  return { part, color };
}

function decodeBody(b: BodyEntry, arrays: ArrayReader): BodyTemplate {
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(new THREE.BufferAttribute(arrays.get(b.index), 1));
  for (const a of b.attributes) geometry.setAttribute(a.name, new THREE.BufferAttribute(arrays.get(a.array), a.itemSize));
  const { part, color } = refill(arrays.get(b.runs.counts) as Uint32Array, arrays.get(b.runs.parts) as Uint8Array, arrays.get(b.runs.colors) as Float32Array);
  geometry.setAttribute('part', new THREE.BufferAttribute(part, 1));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));

  const transforms = arrays.get(b.transforms) as Float64Array;
  const nodes = b.nodes.map((n) => {
    const o = n.type === 'SkinnedMesh' ? new THREE.SkinnedMesh(geometry, figureMaterial()) : new NODE_TYPES[n.type]();
    o.name = n.name;
    o.userData = n.userData as Rec;
    setTransform(o, transforms, n.t, n.q);
    return o;
  });
  b.nodes.forEach((n, i) => { for (const c of n.children) nodes[i].add(nodes[c]); });

  const mesh = nodes.find((o) => (o as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh;
  const inverses = arrays.get(b.skeleton.inverses);
  const bones = b.skeleton.bones.map((n) => nodes[n] as THREE.Bone);
  mesh.bind(new THREE.Skeleton(bones, bones.map((_, j) => new THREE.Matrix4().fromArray(inverses, 16 * j))), new THREE.Matrix4().fromArray(arrays.get(b.bindMatrix)));
  const root = nodes[0];
  root.updateMatrixWorld(true);
  return { root, mesh, parts: b.parts };
}

function decodeClip(c: ClipEntry, arrays: ArrayReader): THREE.AnimationClip {
  const tracks = c.tracks.map((t) => new TRACK_TYPES[t.type](t.name, arrays.get(t.times), arrays.get(t.values), t.interpolation as THREE.InterpolationModes));
  const clip = new THREE.AnimationClip(c.name, arrays.get(c.duration)[0], tracks, c.blendMode as THREE.AnimationBlendMode);
  clip.userData = c.userData as Rec;
  return clip;
}

/**
 * The kit in `file`, in steps: step 0 reads the header and the index, then one step makes each body (in `bodies`
 * order) and one each motion's clip (in CLIP_NAMES order). Each step copies out the arrays it uses, checking their
 * sums; an array two steps share is copied once. Anything wrong with the file is a KitError.
 */
export function* decodeKitSteps(file: ArrayBuffer, bodies: readonly BodyId[]): Steps<CharacterKit> {
  const { index, arrays } = readIndex(file, bodies);
  const templates = new Map<BodyId, BodyTemplate>();
  for (const b of index.bodies) {
    yield;
    templates.set(b.id as BodyId, decodeBody(b, arrays));
  }
  const clips = new Map<Motion, THREE.AnimationClip>();
  for (const c of index.clips) {
    yield;
    clips.set(c.motion as Motion, decodeClip(c, arrays));
  }
  return { bodies: templates, clips };
}

/** The kit in `file`, all at once. */
export function decodeKit(file: ArrayBuffer, bodies: readonly BodyId[]): CharacterKit {
  return finish(decodeKitSteps(file, bodies));
}
