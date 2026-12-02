import { expect, test } from 'vitest';
import { finish } from '../../src/render/clips';
import {
  PROPS_MAGIC, PROPS_VERSION, PROP_IDS, PropsError, atlasUv, decodeProps, decodePropsSteps, encodeProps,
  type BakedProp, type PropId,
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

test('the file starts SWPR, version 1, and a bad checksum is a PropsError', () => {
  const bytes = encodeProps(sample());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(PROPS_MAGIC).toBe(0x52505753);
  expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe('SWPR');
  expect(PROPS_VERSION).toBe(1);
  expect(view.getUint32(4, true)).toBe(1);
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
  const v2 = bytes.slice();
  new DataView(v2.buffer).setUint32(4, 2, true);
  expect(() => decodeProps(v2)).toThrow(/version 2/);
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

test('the ids are the 14 hand tools', () => {
  expect(PROP_IDS.length).toBe(14);
  expect(new Set(PROP_IDS).size).toBe(14);
});
