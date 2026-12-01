import * as THREE from 'three';
import { expect, test } from 'vitest';
import type { BodyId } from '../../src/people/bodies';
import { CLIP_NAMES, prepareBody, type BodyTemplate, type CharacterKit, type Motion } from '../../src/render/characters';
import { KitError, decodeKit, decodeKitSteps, encodeKit } from '../../src/render/kitFile';
import { PRINT_SKIPS, printKit } from '../../scripts/kitPrint';
import { synthBody } from './synthBody';

// The kit file (render/kitFile) on a small synthetic kit: it decodes to the kit it was made from, bit for bit, and a
// file that is not a whole kit of this version is a KitError saying why.

const ids: readonly BodyId[] = ['Casual_Male'];
const MOTIONS = Object.keys(CLIP_NAMES) as Motion[];

/**
 * idle: two tracks on one times array, as GLTFLoader gives a pack clip whose channels share their input (each of the
 * pack's clips has one times array for all its tracks).
 */
function idle(): THREE.AnimationClip {
  const times = new Float32Array([0, 0.4, 1.3]);
  return new THREE.AnimationClip('Idle', -1, [
    new THREE.VectorKeyframeTrack('Hips.position', times, [0, 1, 0, 0.01, 1.02, -0, 0, 1, 0]),
    new THREE.QuaternionKeyframeTrack('Hips.quaternion', times, [0, 0, 0, 1, 0, 0.0998, 0, 0.995, 0, 0, 0, 1]),
  ]);
}

/**
 * Every other motion: one track of its own, vector and quaternion by turns, a few with what a default would lose (a -0
 * value, a stepped track, userData, an additive blend).
 */
function oneTrack(motion: Motion, n: number): THREE.AnimationClip {
  const times = [0, 0.1 * n, 0.3 * n];
  const track = n % 2
    ? new THREE.VectorKeyframeTrack('LowerLegL.position', times, [0, 1, -0, 0.1 * n, 1, 0, 0, 1.5, 0])
    : new THREE.QuaternionKeyframeTrack('LowerLegL.quaternion', times, [0, 0, 0, 1, 0.1, 0, 0, 0.995, 0, 0, 0, 1],
      motion === 'sit' ? THREE.InterpolateDiscrete : undefined);
  const clip = new THREE.AnimationClip(CLIP_NAMES[motion].replace('code:', ''), -1, [track],
    motion === 'hurt' ? THREE.AdditiveAnimationBlendMode : THREE.NormalAnimationBlendMode);
  if (motion === 'talk') clip.userData = { gesture: 'nod', beats: 2 };
  return clip;
}

/** A body (synthBody through prepareBody, as Casual_Male) and all twelve motions. */
function makeKit(): { bodies: Map<BodyId, BodyTemplate>; clips: Map<Motion, THREE.AnimationClip> } {
  return {
    bodies: new Map([['Casual_Male', prepareBody(synthBody(['Body', 'Head']))]]),
    clips: new Map(MOTIONS.map((m, n) => [m, m === 'idle' ? idle() : oneTrack(m, n)])),
  };
}

const enc = (k: CharacterKit): Uint8Array => encodeKit(k, ids);
const buf = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer;
const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

const kit = makeKit();
const file = enc(kit);

/** Every array a figure draws or plays with: each attribute's, the index's, and each track's times and values. */
function allArrays(k: CharacterKit): ArrayBufferView[] {
  const out: ArrayBufferView[] = [];
  for (const t of k.bodies.values()) {
    const g = t.mesh.geometry;
    out.push(g.index!.array);
    for (const a of Object.values(g.attributes)) out.push(a.array as ArrayBufferView);
  }
  for (const c of k.clips.values()) for (const t of c.tracks) out.push(t.times, t.values);
  return out;
}

const HEADER = 20;
const flip = (f: Uint8Array, at: number): Uint8Array => {
  const out = f.slice();
  out[at] ^= 0xff;
  return out;
};
const withVersion = (f: Uint8Array, version: number): Uint8Array => {
  const out = f.slice();
  new DataView(out.buffer).setUint32(4, version, true);
  return out;
};

/** FNV-1a 32 over bytes, as the header sums the index. */
function fnv(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h;
}

/** The first array ref in the index, depth first. */
function firstRef(v: unknown): { o: number } {
  if (typeof v !== 'object' || v === null) throw new Error('no ref');
  if ('k' in v && 'o' in v) return v as { o: number };
  for (const x of Object.values(v)) {
    try { return firstRef(x); } catch { /* not under this one */ }
  }
  throw new Error('no ref');
}

/** The file with its first array's offset set to `o`, its index padded and summed again: only the range is wrong. */
function withRefOffset(f: Uint8Array, o: number): Uint8Array {
  const view = new DataView(f.buffer, f.byteOffset);
  const indexLength = view.getUint32(8, true), dataLength = view.getUint32(12, true);
  const index = JSON.parse(new TextDecoder().decode(f.subarray(HEADER, HEADER + indexLength)));
  firstRef(index).o = o;
  const text = utf8(JSON.stringify(index));
  const padded = Math.ceil(text.length / 8) * 8;
  const out = new Uint8Array(HEADER + padded + dataLength).fill(0x20, HEADER, HEADER + padded);
  out.set(f.subarray(0, HEADER));
  out.set(text, HEADER);
  out.set(f.subarray(HEADER + indexLength), HEADER + padded);
  const header = new DataView(out.buffer);
  header.setUint32(8, padded, true);
  header.setUint32(16, fnv(out.subarray(HEADER, HEADER + padded)), true);
  return out;
}

const withCastShadow = (() => {
  const k = makeKit();
  k.bodies.get('Casual_Male')!.root.children[0].castShadow = true;
  return k;
})();
const withF64Attribute = (() => {
  const k = makeKit();
  const g = k.bodies.get('Casual_Male')!.mesh.geometry;
  g.setAttribute('normal', new THREE.BufferAttribute(Float64Array.from(g.getAttribute('normal').array), 3));
  return k;
})();
const withNumberTrack = (() => {
  const k = makeKit();
  k.clips.set('walk', new THREE.AnimationClip('Walk', -1, [new THREE.NumberKeyframeTrack('figure.morphTargetInfluences[0]', [0, 1], [0, 1])]));
  return k;
})();
const withoutMotion = (motion: Motion) => {
  const k = makeKit();
  k.clips.delete(motion);
  return k;
};

test('a kit decodes to the kit it was made from', () =>
  expect(printKit(decodeKit(buf(file), ids))).toEqual(printKit(kit)));

test('a times array shared in the kit is shared after, and no other array is', () => {
  const decoded = decodeKit(buf(file), ids);
  const [a, b] = decoded.clips.get('idle')!.tracks;
  expect(a.times).toBe(b.times);
  expect(a.values).not.toBe(b.values);
  const arrays = allArrays(decoded);
  expect(new Set(arrays).size).toBe(arrays.length - 1);
});

test('the -0 rule: the mesh keeps rotation (-0, 0, -0), the root keeps (0, 0, 0)', () => {
  const t = decodeKit(buf(file), ids).bodies.get('Casual_Male')!;
  expect([t.mesh.rotation.x, t.mesh.rotation.y, t.mesh.rotation.z]).toEqual([-0, 0, -0]);
  expect([t.root.rotation.x, t.root.rotation.y, t.root.rotation.z]).toEqual([0, 0, 0]);
});

test("every array owns its buffer, as prepareBody's do", () => {
  for (const a of allArrays(decodeKit(buf(file), ids))) expect([a.byteOffset, a.buffer.byteLength]).toEqual([0, a.byteLength]);
});

test('the encoder refuses what it does not carry', () => {
  expect(() => enc(withCastShadow)).toThrow(/castShadow is not the default/);
  expect(() => enc(withF64Attribute)).toThrow(/Float64Array/);
  expect(() => enc(withNumberTrack)).toThrow(/track/);
});

test('the encoding is the same each time', () => {
  expect(enc(kit)).toEqual(enc(kit));
  expect(enc(makeKit())).toEqual(file); // a second build of the same kit: nothing of a build's own (ids, uuids) is written
});

test('decoding is a step for the header and the index, then one per body and one per motion', () => {
  const steps = decodeKitSteps(buf(file), ids);
  let n = 1;
  while (!steps.next().done) n++;
  expect(n).toBe(1 + ids.length + MOTIONS.length);
});

test.each([
  ['an HTML page', utf8('<!doctype html><html><head><title>The Maze of Forgotten Names</title>'), /not a kit file \(it starts "<!doctype html>/],
  ['a Git LFS pointer', utf8('version https://git-lfs.github.com/spec/v1\noid sha256:4d7a214614ab2935c943f9e0ff69d22eadbb8f32b1258daaa5e2ca24d17e2393\n'), /not a kit file/],
  ['an empty file', new Uint8Array(0), /not a kit file/],
  ['a cut-off file', file.slice(0, file.length - 1), new RegExp(`cut short \\(${file.length - 1} of ${file.length} bytes\\)`)],
  ['a file with bytes past its end', Uint8Array.from([...file, 0, 0, 0, 0, 0, 0, 0, 0]), new RegExp(`too long \\(${file.length + 8} of ${file.length} bytes\\)`)],
  ['another version', withVersion(file, 2), /version 2; this page reads version 1/], // Review Focus 5
  ['a ref past the end', withRefOffset(file, 1e9), /array 1000000000 is out of range/],
  ['a flipped data byte', flip(file, file.length - 8), /array \d+ fails its checksum/],
  ['a flipped index byte', flip(file, 24), /the index fails its checksum/],
])('%s is a KitError', (_, bytes, msg) => {
  expect(() => decodeKit(buf(bytes), ids)).toThrow(KitError);
  expect(() => decodeKit(buf(bytes), ids)).toThrow(msg);
  expect(() => decodeKit(buf(bytes), ids)).toThrow(/\(npm run bake:kit makes it\)$/);
});

test('a kit of other bodies, or other motions, is a KitError (Review Focus 1)', () => {
  expect(() => decodeKit(buf(file), ['Casual_Male', 'Chef_Female'])).toThrow(/holds bodies Casual_Male; this page wants Casual_Male,Chef_Female/);
  const noTalk = MOTIONS.filter((m) => m !== 'talk').join(',');
  expect(() => decodeKit(buf(encodeKit(withoutMotion('talk'), ids)), ids)).toThrow(KitError);
  expect(() => decodeKit(buf(encodeKit(withoutMotion('talk'), ids)), ids)).toThrow(`holds motions ${noTalk}; this page wants ${MOTIONS.join(',')}`);
});

test('a KitError names the URL it came from, when it has one', () => {
  expect(new KitError('cut short (3 of 20 bytes)').message).toBe('kit: cut short (3 of 20 bytes) (npm run bake:kit makes it)');
  const e = new KitError('cut short (3 of 20 bytes)', '/assets/kit-1a2b.bin');
  expect([e.message, e.reason, e.url]).toEqual(['kit /assets/kit-1a2b.bin: cut short (3 of 20 bytes) (npm run bake:kit makes it)', 'cut short (3 of 20 bytes)', '/assets/kit-1a2b.bin']);
});

/**
 * A fresh object of each class a kit is made of, and its own keys in three.js 0.187. The day three.js adds a field,
 * this list is out of date and the guard below fails: print the new field or skip it (PRINT_SKIPS, with why), see that
 * render/kitFile carries it or checks it is the default, then bring the list up to date.
 */
const OBJECT3D = ['isObject3D', 'id', 'uuid', 'name', 'type', 'parent', 'children', 'up', 'position', 'rotation', 'quaternion', 'scale',
  'modelViewMatrix', 'normalMatrix', 'matrix', 'matrixWorld', 'matrixAutoUpdate', 'matrixWorldAutoUpdate', 'matrixWorldNeedsUpdate',
  'layers', 'visible', 'castShadow', 'receiveShadow', 'frustumCulled', 'renderOrder', 'animations', 'customDepthMaterial',
  'customDistanceMaterial', 'static', 'userData', 'pivot'];
const TRACK = ['name', 'times', 'values', 'createInterpolant'];
const FRESH: [object, string[]][] = [
  [new THREE.Object3D(), OBJECT3D],
  [new THREE.Group(), [...OBJECT3D, 'isGroup']],
  [new THREE.Bone(), [...OBJECT3D, 'isBone']],
  [new THREE.SkinnedMesh(), [...OBJECT3D, 'isMesh', 'geometry', 'material', 'morphTargetDictionary', 'morphTargetInfluences', 'count',
    'isSkinnedMesh', 'bindMode', 'bindMatrix', 'bindMatrixInverse', 'boundingBox', 'boundingSphere']],
  [new THREE.BufferGeometry(), ['isBufferGeometry', 'id', 'uuid', 'name', 'type', 'index', 'indirect', 'indirectOffset', 'attributes',
    'morphAttributes', 'morphTargetsRelative', 'groups', 'boundingBox', 'boundingSphere', 'drawRange', 'userData', '_transformed']],
  [new THREE.BufferAttribute(new Float32Array(3), 3), ['isBufferAttribute', 'id', 'name', 'array', 'itemSize', 'count', 'normalized',
    'usage', 'updateRanges', 'gpuType', 'version', '_normalizationScale']],
  [new THREE.Skeleton(), ['uuid', 'bones', 'boneInverses', 'boneMatrices', 'previousBoneMatrices', 'boneTexture', 'previousBoneTexture']],
  [new THREE.AnimationClip(), ['name', 'tracks', 'duration', 'blendMode', 'uuid', 'userData']],
  [new THREE.VectorKeyframeTrack('a.position', [0], [0, 0, 0]), TRACK],
  [new THREE.QuaternionKeyframeTrack('a.quaternion', [0], [0, 0, 0, 1]), TRACK],
];

interface ObjectPrint { class: string; keys: string[]; own: Record<string, ObjectPrint> }

/** printKit's print of one object, put in an otherwise empty kit as its idle clip. */
const printOne = (o: object): ObjectPrint =>
  (printKit({ bodies: new Map(), clips: new Map([['idle', o]]) } as unknown as CharacterKit) as ObjectPrint).own.clips.own.idle;

/** The keys PRINT_SKIPS names for an object's class and the classes above it. */
function skipped(o: object): string[] {
  const out: string[] = [];
  for (let p = Object.getPrototypeOf(o); p !== Object.prototype; p = Object.getPrototypeOf(p)) out.push(...(PRINT_SKIPS[p.constructor.name] ?? []));
  return out;
}

test('printKit prints every own key of a fresh object of each class a kit is made of, or PRINT_SKIPS names it', () => {
  for (const [o, keys] of FRESH) {
    const name = o.constructor.name;
    expect(Object.getOwnPropertyNames(o), `${name}'s own keys have changed: see FRESH`).toEqual(keys);
    const print = printOne(o);
    expect(print.class, name).toBe(name);
    expect([...print.keys, ...skipped(o)].sort(), name).toEqual([...keys].sort());
  }
});
