import { expect, test } from 'vitest';
import { finish } from '../../src/render/clips';
import {
  PROPS_MAGIC, PROPS_VERSION, PROP_IDS, PropsError, atlasUv, decodeProps, decodePropsSteps, encodeProps,
  TOOL_IDS, isTool, type BakedProp, type PropId,
} from '../../src/render/propsFile';

// The props file (render/propsFile) on two small synthetic objects: it decodes to the geometry, cells and image bytes it
// was made from, and a file that is not a whole props file of this version is a PropsError saying why.

/** A 4-vertex, 2-triangle quad with uvs spread over [0, 1] and one outside it, in the block `cell`. */
function quad(id: PropId, cell: readonly [number, number, 1 | 2], jpeg: number[]): BakedProp {
  const [col, row, span] = cell;
  const raw = [0, 0, 1, 0, 1, 1, -0.25, 1.5];
  const uvs = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i += 2) {
    uvs[i] = atlasUv(raw[i], col, span);
    uvs[i + 1] = atlasUv(raw[i + 1], row, span);
  }
  return {
    id, cell,
    positions: new Float32Array([-0.1, 0, 0.2, 0.3, 0, 0.2, 0.3, 1.25, -0.4, -0.1, 1.25, -0.4]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    uvs,
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
    jpeg: new Uint8Array([0xff, 0xd8, ...jpeg, 0xff, 0xd9]),
  };
}

const sample = (): BakedProp[] => [quad('hoe', [0, 0, 1], [1, 2, 3]), quad('wateringCan', [2, 0, 2], [9, 8, 7, 6, 5])];

test('encode then decode gives the same geometry, cells and image bytes', () => {
  const src = sample();
  const back = decodeProps(encodeProps(src));
  expect(back.entries.map((e) => [e.id, ...e.cell])).toEqual([['hoe', 0, 0, 1], ['wateringCan', 2, 0, 2]]);
  for (const p of src) {
    const g = back.geometry.get(p.id)!;
    expect(Array.from(g.getAttribute('position').array)).toEqual(Array.from(p.positions));
    expect(Array.from(g.getAttribute('normal').array)).toEqual(Array.from(p.normals));
    expect(Array.from(g.getAttribute('uv').array)).toEqual(Array.from(p.uvs));
    expect(Array.from(g.getIndex()!.array)).toEqual(Array.from(p.indices));
    expect(Array.from(back.images.get(p.id)!)).toEqual(Array.from(p.jpeg));
  }
  const hoe = back.entries[0];
  expect(hoe.tris).toBe(2);
  expect(hoe.bounds).toEqual({ min: [Math.fround(-0.1), 0, Math.fround(-0.4)], max: [Math.fround(0.3), 1.25, Math.fround(0.2)] });
});

test('encoding twice gives the same bytes, and the decoded arrays do not hold the file', () => {
  const a = encodeProps(sample()), b = encodeProps(sample());
  expect(Buffer.compare(Buffer.from(a), Buffer.from(b))).toBe(0);
  const back = decodeProps(a);
  a.fill(0);
  expect(back.images.get('hoe')![0]).toBe(0xff);
  expect(back.geometry.get('hoe')!.getAttribute('position').array[0]).toBeCloseTo(-0.1);
});

// Version 2: an object may carry a rig (the goat's skin, joints and clip, batch 2).
test('the file starts SWPR, version 2, and a bad checksum is a PropsError', () => {
  const bytes = encodeProps(sample());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(PROPS_MAGIC).toBe(0x52505753);
  expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe('SWPR');
  expect(PROPS_VERSION).toBe(2);
  expect(view.getUint32(4, true)).toBe(2);
  expect(20 + view.getUint32(8, true) + view.getUint32(12, true)).toBe(bytes.length);
  expect(view.getUint32(8, true) % 8).toBe(0);

  const flipped = bytes.slice();
  flipped[20] ^= 1; // a byte of the index
  expect(() => decodeProps(flipped)).toThrow(PropsError);
  expect(() => decodeProps(flipped)).toThrow(/index fails its checksum/);

  const data = bytes.slice();
  data[data.length - 20] ^= 1; // a byte of the data
  expect(() => decodeProps(data)).toThrow(/fails its checksum/);

  const other = bytes.slice();
  other[0] = 0x41;
  expect(() => decodeProps(other)).toThrow(/not a props file/);
  const v3 = bytes.slice();
  new DataView(v3.buffer).setUint32(4, 3, true);
  expect(() => decodeProps(v3)).toThrow(/version 3/);
  expect(() => decodeProps(bytes.slice(0, bytes.length - 8))).toThrow(/cut short/);
  expect(() => decodeProps(new Uint8Array(3))).toThrow(PropsError);
  expect(() => decodeProps(new Uint8Array(0))).toThrow(PropsError);
});

test('a decoded file read from an offset into a larger buffer is the same', () => {
  const bytes = encodeProps(sample());
  const host = new Uint8Array(bytes.length + 5);
  host.set(bytes, 3);
  const back = decodeProps(host.subarray(3, 3 + bytes.length));
  expect(back.entries.length).toBe(2);
});

test('decoding is one step for the index, then one per object', () => {
  const steps = decodePropsSteps(encodeProps(sample()));
  let yields = 0;
  let r = steps.next();
  while (!r.done) { yields++; r = steps.next(); }
  expect(yields).toBe(1 + 2);
  expect(r.value.entries.length).toBe(2);
  expect(finish(decodePropsSteps(encodeProps([])))).toMatchObject({ entries: [] });
});

test('UVs land inside the object\'s cell, inset from its edges', () => {
  const back = decodeProps(encodeProps(sample()));
  for (const e of back.entries) {
    const [col, row, span] = e.cell;
    const uv = back.geometry.get(e.id)!.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i), v = uv.getY(i);
      expect(u).toBeGreaterThanOrEqual((col * 256 + 4) / 2048 - 1e-6);
      expect(u).toBeLessThanOrEqual(((col + span) * 256 - 4) / 2048 + 1e-6);
      expect(v).toBeGreaterThanOrEqual((row * 256 + 4) / 2048 - 1e-6);
      expect(v).toBeLessThanOrEqual(((row + span) * 256 - 4) / 2048 + 1e-6);
    }
  }
});

test('atlasUv clamps to [0, 1] and maps into the block, 4 px in', () => {
  expect(atlasUv(0, 0, 1)).toBeCloseTo(4 / 2048, 9);
  expect(atlasUv(1, 0, 1)).toBeCloseTo(252 / 2048, 9);
  expect(atlasUv(0.5, 3, 2)).toBeCloseTo((3 * 256 + 4 + 0.5 * 504) / 2048, 9);
  expect(atlasUv(-3, 7, 1)).toBe(atlasUv(0, 7, 1));
  expect(atlasUv(9, 7, 1)).toBe(atlasUv(1, 7, 1));
});

test('the encoder refuses what the format cannot hold', () => {
  const ok = sample();
  expect(() => encodeProps([ok[0], ok[0]])).toThrow(/twice/);
  expect(() => encodeProps([{ ...ok[0], cell: [7, 0, 2] }])).toThrow(/cell/);
  expect(() => encodeProps([{ ...ok[0], indices: new Uint16Array([0, 1, 9]) }])).toThrow(/index/);
  expect(() => encodeProps([{ ...ok[0], uvs: new Float32Array(4) }])).toThrow(/uvs/);
  expect(() => encodeProps([{ ...ok[0], id: 'nope' as PropId }])).toThrow(/unknown/);
  expect(() => encodeProps([{ ...ok[0], jpeg: new Uint8Array([1, 2, 3]) }])).toThrow(/JPEG/);
});

test('the ids are the 14 hand tools first, then batch 2\'s 35 objects, each once', () => {
  expect(TOOL_IDS.length).toBe(14);
  expect(PROP_IDS.slice(0, 14)).toEqual([...TOOL_IDS]);
  expect(PROP_IDS.length).toBe(49);
  expect(new Set(PROP_IDS).size).toBe(49);
  expect(PROP_IDS.filter(isTool)).toEqual([...TOOL_IDS]);
});

// ——— A file with a good header and index checksum but a bad entry ———

/** `bytes` with its index edited by `edit` (and the header's index checksum recomputed), and its data length moved by `dataDelta` (zeros are added). */
function patched(bytes: Uint8Array, edit: (index: { entries: Record<string, unknown>[] }) => void, dataDelta = 0): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const indexLength = view.getUint32(8, true), dataLength = view.getUint32(12, true);
  const index = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + indexLength))) as { entries: Record<string, unknown>[] };
  edit(index);
  const text = new TextEncoder().encode(JSON.stringify(index));
  const newLength = Math.ceil(text.length / 8) * 8;
  const data = bytes.subarray(20 + indexLength, 20 + indexLength + dataLength);
  const out = new Uint8Array(20 + newLength + data.length + Math.max(0, dataDelta));
  out.set(bytes.subarray(0, 20));
  out.set(text, 20);
  out.fill(0x20, 20 + text.length, 20 + newLength);
  out.set(data, 20 + newLength);
  const v = new DataView(out.buffer);
  v.setUint32(8, newLength, true);
  v.setUint32(12, dataLength + dataDelta, true);
  let h = 0x811c9dc5; // FNV-1a 32 of the index, written here again so the test does not lean on the code it checks
  for (const b of out.subarray(20, 20 + newLength)) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  v.setUint32(16, h, true);
  return out;
}

test('a bad entry behind a good checksum is a PropsError, never a RangeError', () => {
  const good = encodeProps(sample());
  expect(() => decodeProps(patched(good, () => {}))).not.toThrow(); // the helper alone keeps a good file good
  const cases: [string, (i: { entries: Record<string, unknown>[] }) => void, number?][] = [
    ['a huge vertex count', (i) => { i.entries[0].verts = 2 ** 40; }],
    ['a vertex count past the data', (i) => { i.entries[1].verts = 1e6; }],
    ['a huge image length', (i) => { i.entries[0].jpeg = 2 ** 31; }],
    ['a huge triangle count', (i) => { i.entries[1].tris = 2 ** 40; }],
    ['one triangle too many', (i) => { i.entries[1].tris = 3; }],
    ['one vertex too few', (i) => { i.entries[0].verts = 3; }],
    ['an offset out of step', (i) => { i.entries[0].at = 8; }],
    ['an offset out of alignment', (i) => { i.entries[1].at = (i.entries[1].at as number) + 4; }],
    ['entries in the wrong order', (i) => { i.entries.reverse(); }],
    ['a duplicate id', (i) => { i.entries[1].id = 'hoe'; }],
    ['an unknown id', (i) => { i.entries[0].id = 'sword'; }],
    ['a negative count', (i) => { i.entries[0].verts = -4; }],
    ['a fractional count', (i) => { i.entries[0].tris = 1.5; }],
    ['a count that is text', (i) => { i.entries[0].verts = '4'; }],
    ['a zero count', (i) => { i.entries[0].tris = 0; }],
    ['a missing checksum', (i) => { delete i.entries[0].sum; }],
    ['a wrong checksum', (i) => { i.entries[0].sum = 1; }],
    ['a cell off the atlas', (i) => { i.entries[1].cell = [7, 7, 2]; }],
    ['a cell of a span of 3', (i) => { i.entries[1].cell = [0, 0, 3]; }],
    ['a cell that is text', (i) => { i.entries[0].cell = 'a1'; }],
    ['a cell of two numbers', (i) => { i.entries[0].cell = [0, 0]; }],
    ['a missing cell', (i) => { delete i.entries[0].cell; }],
    ['an entry that is null', (i) => { i.entries[0] = null as unknown as Record<string, unknown>; }],
    ['an entry that is a number', (i) => { i.entries[0] = 7 as unknown as Record<string, unknown>; }],
    ['entries that are not a list', (i) => { (i as { entries: unknown }).entries = {}; }],
    ['a data length bigger than the objects take', () => {}, 8],
  ];
  for (const [name, edit, delta] of cases) {
    let thrown: unknown;
    try { decodeProps(patched(good, edit, delta)); } catch (e) { thrown = e; }
    expect(thrown, name).toBeInstanceOf(PropsError);
  }
  expect(() => decodeProps(patched(good, () => {}, 8))).toThrow(/the data is \d+ bytes and the objects take \d+/);
  expect(() => decodeProps(patched(good, (i) => { i.entries[0].at = 8; }))).toThrow(/is not where the index says/);
});

test('an index that is not JSON, or has no entries, is a PropsError', () => {
  const good = encodeProps(sample());
  const view = new DataView(good.buffer);
  const indexLength = view.getUint32(8, true);
  const junk = good.slice();
  junk.fill(0x7b, 20, 20 + indexLength); // "{{{{": the checksum is fixed up below
  let h = 0x811c9dc5;
  for (const b of junk.subarray(20, 20 + indexLength)) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  new DataView(junk.buffer).setUint32(16, h, true);
  expect(() => decodeProps(junk)).toThrow(/not JSON/);
  expect(() => decodeProps(patched(good, (i) => { (i as Record<string, unknown>).entries = undefined; }))).toThrow(PropsError);
});

test('a Node Buffer is read the same as a Uint8Array', () => {
  const bytes = encodeProps(sample());
  const back = decodeProps(Buffer.from(bytes));
  expect(Array.from(back.images.get('hoe')!)).toEqual(Array.from(sample()[0].jpeg));
  expect(back.geometry.get('hoe')!.getAttribute('position').array.length).toBe(12);
});

/** A 2-joint rig on quad(): its vertices split between the joints, a clip of three keys. */
function rigged(): BakedProp {
  const p = quad('goat', [4, 0, 2], [4, 4]);
  const J = 2, K = 3;
  p.rig = {
    names: ['Root', 'Neck'], parents: [-1, 0],
    rest: Float32Array.from([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0.5, 0, 0, 0, 0, 1, 1, 1, 1]),
    ibm: Float32Array.from({ length: J * 16 }, (_, i) => (i % 16 % 5 === 0 ? 1 : 0)),
    root: Float32Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 0.5 : 0)),
    times: Float32Array.from([0, 0.5, 1]),
    rotations: Float32Array.from({ length: K * J * 4 }, (_, i) => (i % 4 === 3 ? 1 : 0)),
    translations: Float32Array.from({ length: K * J * 3 }, (_, i) => i / 10),
    stride: 0.37,
    skinJoints: Uint8Array.from([0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
    skinWeights: Uint8Array.from([255, 0, 0, 0, 128, 127, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0]),
  };
  return p;
}

test('a rigged object comes back with its skin as attributes and its joints and clip as Props.rigs, exactly', () => {
  const src = rigged(), back = decodeProps(encodeProps([...sample(), src]));
  const g = back.geometry.get('goat')!, r = back.rigs!.get('goat')!, want = src.rig!;
  expect(Array.from(g.getAttribute('skinIndex').array)).toEqual(Array.from(want.skinJoints));
  expect(Array.from(g.getAttribute('skinWeight').array)).toEqual(Array.from(want.skinWeights));
  expect(g.getAttribute('skinWeight').normalized).toBe(true);
  expect([r.names, r.parents, r.stride]).toEqual([want.names, want.parents, 0.37]);
  for (const k of ['rest', 'ibm', 'root', 'times', 'rotations', 'translations'] as const) expect(Array.from(r[k]), k).toEqual(Array.from(want[k]));
  // the unrigged keep no skin, and no rig
  expect(back.geometry.get('hoe')!.getAttribute('skinIndex')).toBeUndefined();
  expect(back.rigs!.has('hoe')).toBe(false);
});

test('a rig that does not fit its object is refused as the file is made', () => {
  const bad = (edit: (r: NonNullable<BakedProp['rig']>) => void, why: RegExp): void => {
    const p = rigged();
    edit(p.rig!);
    expect(() => encodeProps([p]), String(why)).toThrow(why);
  };
  bad((r) => { r.parents = [1, 0]; }, /parents are not a tree/);
  bad((r) => { r.skinJoints[0] = 2; }, /skinned to joint 2 of 2/);
  bad((r) => { r.times = Float32Array.from([0, 1, 1]); }, /times do not rise/);
  bad((r) => { r.ibm = new Float32Array(16); }, /wrong size/);
  bad((r) => { r.skinWeights = new Uint8Array(4); }, /four joints a vertex/);
  bad((r) => { r.stride = 0; }, /stride/);
});
