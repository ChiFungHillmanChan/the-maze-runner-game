import { readFileSync, readdirSync } from 'node:fs';
import { beforeAll, expect, test } from 'vitest';
import { PROPS_PATH, assignCells, bakedProps, parseCleanGlb } from '../../scripts/bakeProps';
import { PROP_IDS, ROPE_CELL, TOOL_IDS, decodeProps, type Props } from '../../src/render/propsFile';
import prompts from '../../scripts/props/prompts.json';

// The committed props file (src/render/baked/props.bin) against the cleaned models (assets/props/clean): it is what they
// and the code make, and it fails the day one of them changes without a re-bake.

const repo = (path: string): URL => new URL(`../../${path}`, import.meta.url);
const committed = (): Uint8Array => new Uint8Array(readFileSync(repo(PROPS_PATH)));
const cleanIds = (): string[] => readdirSync(repo('assets/props/clean')).filter((f) => f.endsWith('.glb')).map((f) => f.replace(/\.glb$/, '')).sort();
const indexText = (file: Uint8Array): string => new TextDecoder().decode(file.subarray(20, 20 + new DataView(file.buffer, file.byteOffset).getUint32(8, true)));

let decoded: Props;
beforeAll(() => { decoded = decodeProps(committed()); });

test('the ids in prompts.json are the ids the file names', () => expect(prompts.map((p) => p.id)).toEqual([...PROP_IDS]));

test('the committed props file is the one the clean models and the code make', async () => {
  const { path, bytes } = await bakedProps();
  expect(path).toBe(PROPS_PATH);
  expect(Buffer.compare(Buffer.from(bytes), readFileSync(repo(path))) === 0, `${path} is stale: run npm run bake:props`).toBe(true);
}, 60_000);

test('it holds every clean model once, under its budget', () => {
  const ids = cleanIds();
  expect(ids.length).toBeGreaterThan(0);
  expect(decoded.entries.map((e) => e.id).sort()).toEqual(ids);
  for (const e of decoded.entries) {
    const want = prompts.find((p) => p.id === e.id)!;
    expect(e.tris, e.id).toBeGreaterThan(0);
    expect(e.tris, e.id).toBeLessThanOrEqual(want.tris);
    expect(e.cell[2], e.id).toBe(want.cell);
    const g = decoded.geometry.get(e.id)!;
    expect(g.getIndex()!.count / 3).toBe(e.tris);
    const jpeg = decoded.images.get(e.id)!;
    expect([jpeg[0], jpeg[1]], e.id).toEqual([0xff, 0xd8]);
    for (let a = 0; a < 3; a++) expect(e.bounds.max[a], e.id).toBeGreaterThan(e.bounds.min[a]);
  }
});

test('the farm handle is closed across the two grips, including the texture seam', () => {
  const g = decoded.geometry.get('hoe')!, p = g.getAttribute('position');
  const index = g.getIndex()!.array, edges = new Map<string, number>();
  const point = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].join(',');
  for (let i = 0; i < index.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = index[i + k], b = index[i + (k + 1) % 3];
      if (Math.min(p.getY(a), p.getY(b)) < .3) continue;
      const key = [point(a), point(b)].sort().join('/');
      edges.set(key, 1 + (edges.get(key) ?? 0));
      if (p.getY(a) > .9) expect(Math.hypot(p.getX(a), p.getZ(a))).toBeLessThan(.023);
    }
  }
  expect(edges.size).toBeGreaterThan(0);
  expect(new Set(edges.values())).toEqual(new Set([2]));
});

test('every object sits in its block, its UVs inside the block', () => {
  for (const e of decoded.entries) {
    const [col, row, span] = e.cell;
    const uv = decoded.geometry.get(e.id)!.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      expect(uv.getX(i), e.id).toBeGreaterThanOrEqual((col * 256 + 4) / 2048 - 1e-6);
      expect(uv.getX(i), e.id).toBeLessThanOrEqual(((col + span) * 256 - 4) / 2048 + 1e-6);
      expect(uv.getY(i), e.id).toBeGreaterThanOrEqual((row * 256 + 4) / 2048 - 1e-6);
      expect(uv.getY(i), e.id).toBeLessThanOrEqual(((row + span) * 256 - 4) / 2048 + 1e-6);
    }
  }
});

test('no machine detail in the index', () => {
  const text = indexText(committed());
  expect(text).not.toMatch(/\/Users\/|\/home\/|\/tmp\/|\\\\|file:|[A-Za-z]:\\/);
  expect(text).not.toMatch(/\b(19|20)\d\d-\d\d-\d\d\b/); // no date
  expect(text).not.toMatch(/tripo/i);
});

test('it is no bigger than 8 MB', () => expect(committed().length).toBeLessThanOrEqual(8 * 1024 * 1024));

test('no two objects share an atlas cell', () => {
  const taken = new Set<string>();
  for (const e of decoded.entries) {
    const [col, row, span] = e.cell;
    expect(col + span).toBeLessThanOrEqual(8);
    expect(row + span).toBeLessThanOrEqual(8);
    for (let r = row; r < row + span; r++) for (let c = col; c < col + span; c++) {
      expect(taken.has(`${c},${r}`), `${e.id} at ${c},${r}`).toBe(false);
      taken.add(`${c},${r}`);
    }
  }
});

test('cells go to the 2-blocks first, then the 1-blocks, first free block, row by row', () => {
  // Part 4's tools as they were baked first: batch 2's objects take cells only as their models come.
  const all = prompts.slice(0, TOOL_IDS.length).map((p) => ({ id: p.id as (typeof PROP_IDS)[number], span: p.cell as 1 | 2 }));
  const cells = assignCells(all);
  // Every object listed, all present at once, still fits: 61 cells of the 63.
  expect(() => assignCells(prompts.map((p) => ({ id: p.id as (typeof PROP_IDS)[number], span: p.cell as 1 | 2 })))).not.toThrow();
  expect(cells.get('wateringCan')).toEqual([0, 0, 2]);
  expect(cells.get('log')).toEqual([2, 0, 2]);
  expect(cells.get('hoe')).toEqual([4, 0, 1]);
  expect(cells.get('bowl')).toEqual([5, 0, 1]);
  expect(cells.get('seedBag')).toEqual([6, 0, 1]);
  expect(cells.get('bucket')).toEqual([7, 0, 1]);
  expect(cells.get('sickle')).toEqual([4, 1, 1]); // row 1 beside the 2-blocks, which cover cols 0-3 of rows 0-1
  expect(cells.get('basket')).toEqual([5, 1, 1]);
  // only the cleaned ones present: the same rule on the present ones
  expect([...assignCells(all.filter((a) => a.id === 'hoe' || a.id === 'bowl')).values()]).toEqual([[0, 0, 1], [1, 0, 1]]);
  // a full atlas is a clear error
  expect(() => assignCells(Array.from({ length: 17 }, () => ({ id: 'hoe' as const, span: 2 as const })))).toThrow(/atlas/);
});

test("the packer never gives an object the rope's cell [7, 7]: 63 single cells fit, the 64th does not, and no 2-block covers it", () => {
  expect(ROPE_CELL).toEqual([7, 7, 1]);
  // The map is by id, so a long list repeats the ids; each item still takes a cell of its own as it is placed.
  const singles = (n: number) => () => assignCells(Array.from({ length: n }, (_, i) => ({ id: PROP_IDS[i % PROP_IDS.length], span: 1 as const })));
  expect(singles(63)).not.toThrow(); // every cell but [7, 7]
  expect(singles(64)).toThrow(/atlas/);
  // The last of 63 distinct placements, read one id at a time: the 63rd single cell is [6, 7], the one before the rope's.
  const last = (n: number) => assignCells(Array.from({ length: n }, (_, i) => ({ id: i === n - 1 ? 'log' as const : 'hoe' as const, span: 1 as const }))).get('log');
  expect(last(63)).toEqual([6, 7, 1]);
  expect(last(56)).toEqual([7, 6, 1]);
  // 2-blocks: 15 fit (rows 0-5, and the left six columns of rows 6-7), the 16th would cover [7, 7].
  const twos = (n: number) => () => assignCells(Array.from({ length: n }, () => ({ id: 'log' as const, span: 2 as const })));
  expect(twos(15)).not.toThrow();
  expect(twos(16)).toThrow(/atlas/);
  // And with the real objects, none is at [7, 7].
  const all = assignCells(prompts.map((p) => ({ id: p.id as (typeof PROP_IDS)[number], span: p.cell as 1 | 2 })));
  for (const [id, [col, row, span]] of all) {
    const covers = col <= ROPE_CELL[0] && ROPE_CELL[0] < col + span && row <= ROPE_CELL[1] && ROPE_CELL[1] < row + span;
    expect(covers, id).toBe(false);
  }
});

// ——— The clean model reader on small synthetic models ———

/** A glTF binary of `json` and `bin`. */
function glbOf(json: unknown, bin: Uint8Array): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const jl = Math.ceil(text.length / 4) * 4, bl = Math.ceil(bin.length / 4) * 4;
  const out = new Uint8Array(12 + 8 + jl + 8 + bl).fill(0x20);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x46546c67, true); v.setUint32(4, 2, true); v.setUint32(8, out.length, true);
  v.setUint32(12, jl, true); v.setUint32(16, 0x4e4f534a, true); out.set(text, 20);
  v.setUint32(20 + jl, bl, true); v.setUint32(24 + jl, 0x004e4942, true);
  out.fill(0, 28 + jl); out.set(bin, 28 + jl);
  return out;
}

const JPEG = [0xff, 0xd8, 0x11, 0x22, 0x33, 0xff, 0xd9];
const POSITIONS = [0, 0, 0, 1, 0, 0, 0, 2, 0, 1, 2, 0.5];
const NORMALS = [0, 0, 1, 0, 0, 1, 0.6, 0, 0.8, 0, 1, 0];
const UVS = [0, 0, 1, 0, 0, 1, 1.5, -0.5]; // the last is outside [0, 1]: the bake clamps it later, the reader hands it over as it is
const STRIDE = 32;

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * A model laid out the awkward way: 16 junk bytes, then one interleaved bufferView of 4 vertices (position, normal and uv
 * 32 bytes apart, the bufferView at byteOffset 16 and the accessors at byteOffset 0, 12 and 24), then the indices
 * (a bufferView at its own offset, the accessor 6 bytes into it), then the JPEG. `edit` changes the JSON, `indices` the
 * index values (u32 if `wide`).
 */
function model(edit: (json: J) => void = () => {}, opts: { indices?: number[]; wide?: boolean } = {}): Uint8Array {
  const indices = opts.indices ?? [0, 1, 2, 2, 1, 3];
  const idxSize = opts.wide ? 4 : 2, idxLead = opts.wide ? 8 : 6;
  const verts = 4, vertAt = 16, vertLen = verts * STRIDE;
  const idxAt = vertAt + vertLen, idxLen = idxLead + indices.length * idxSize;
  const imgAt = Math.ceil((idxAt + idxLen) / 4) * 4;
  const bin = new Uint8Array(imgAt + JPEG.length).fill(0xee);
  const dv = new DataView(bin.buffer);
  for (let i = 0; i < verts; i++) {
    for (let c = 0; c < 3; c++) { dv.setFloat32(vertAt + i * STRIDE + c * 4, POSITIONS[i * 3 + c], true); dv.setFloat32(vertAt + i * STRIDE + 12 + c * 4, NORMALS[i * 3 + c], true); }
    for (let c = 0; c < 2; c++) dv.setFloat32(vertAt + i * STRIDE + 24 + c * 4, UVS[i * 2 + c], true);
  }
  indices.forEach((x, i) => (opts.wide ? dv.setUint32(idxAt + idxLead + i * 4, x, true) : dv.setUint16(idxAt + idxLead + i * 2, x, true)));
  bin.set(JPEG, imgAt);
  const json: J = {
    asset: { version: '2.0' },
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 1 } } }],
    textures: [{ source: 0 }, { source: 1 }],
    images: [{ bufferView: 2, mimeType: 'image/png' }, { bufferView: 2, mimeType: 'image/jpeg' }],
    accessors: [
      { bufferView: 0, byteOffset: 0, componentType: 5126, count: verts, type: 'VEC3' },
      { bufferView: 0, byteOffset: 12, componentType: 5126, count: verts, type: 'VEC3' },
      { bufferView: 0, byteOffset: 24, componentType: 5126, count: verts, type: 'VEC2' },
      { bufferView: 1, byteOffset: idxLead, componentType: opts.wide ? 5125 : 5123, count: indices.length, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: vertAt, byteLength: vertLen, byteStride: STRIDE },
      { buffer: 0, byteOffset: idxAt, byteLength: idxLen },
      { buffer: 0, byteOffset: imgAt, byteLength: JPEG.length },
    ],
  };
  edit(json);
  return glbOf(json, bin);
}

const f32 = (a: number[]): number[] => Array.from(new Float32Array(a));

test('the clean model reader reads an interleaved, strided buffer at non-zero offsets, exactly', () => {
  const m = parseCleanGlb(model(), 'syn');
  expect(Array.from(m.positions)).toEqual(f32(POSITIONS));
  expect(Array.from(m.normals)).toEqual(f32(NORMALS));
  expect(Array.from(m.uvs)).toEqual(f32(UVS));
  expect(Array.from(m.indices)).toEqual([0, 1, 2, 2, 1, 3]);
  expect(Array.from(m.jpeg)).toEqual(JPEG); // the colour image (texture 1), not the first image
  // u32 indices that fit u16 are read, and a Node Buffer holding the model somewhere in a larger pool is too
  expect(Array.from(parseCleanGlb(model(() => {}, { wide: true, indices: [3, 2, 1] }), 'syn').indices)).toEqual([3, 2, 1]);
  const pool = new Uint8Array(model().length + 7);
  pool.set(model(), 7);
  expect(Array.from(parseCleanGlb(pool.subarray(7), 'syn').positions)).toEqual(f32(POSITIONS));
});

test('the clean model reader refuses, naming the model, what it cannot read', () => {
  const refuses = (what: string, glb: Uint8Array, why: RegExp): void => {
    let e: unknown;
    try { parseCleanGlb(glb, 'syn'); } catch (x) { e = x; }
    expect(e, what).toBeInstanceOf(Error);
    expect((e as Error).message, what).toMatch(/^syn: /);
    expect((e as Error).message, what).toMatch(why);
  };
  refuses('not a glTF binary', new Uint8Array(4), /glTF/);
  refuses('a cut-short file', model().subarray(0, 40), /cut short|glTF/);
  refuses('two primitives', glbOf({ asset: { version: '2.0' }, meshes: [{ primitives: [{}, {}] }] }, new Uint8Array(8)), /one primitive/);
  refuses('two meshes', model((j) => { j.meshes.push(j.meshes[0]); }), /2 meshes/);
  refuses('no POSITION', model((j) => { delete j.meshes[0].primitives[0].attributes.POSITION; }), /no POSITION/);
  refuses('no NORMAL', model((j) => { delete j.meshes[0].primitives[0].attributes.NORMAL; }), /no NORMAL/);
  refuses('no TEXCOORD_0', model((j) => { delete j.meshes[0].primitives[0].attributes.TEXCOORD_0; }), /no TEXCOORD_0/);
  refuses('uvs that are not float', model((j) => { j.accessors[2].componentType = 5123; }), /TEXCOORD_0 has component type 5123/);
  refuses('normalised bytes for positions', model((j) => { j.accessors[0].componentType = 5121; }), /POSITION has component type 5121/);
  refuses('a sparse accessor', model((j) => { j.accessors[1].sparse = { count: 1 }; }), /NORMAL is sparse/);
  refuses('the wrong accessor type', model((j) => { j.accessors[2].type = 'VEC3'; }), /TEXCOORD_0 is VEC3, not VEC2/);
  refuses('an index over u16', model(() => {}, { wide: true, indices: [0, 1, 70000] }), /70000 does not fit u16/);
  refuses('indices that are not triangles', model(() => {}, { indices: [0, 1, 2, 3] }), /not whole triangles/);
  refuses('a non-JPEG colour image', model((j) => { j.images[1].mimeType = 'image/png'; }), /image\/png, not image\/jpeg/);
  refuses('no material', model((j) => { delete j.meshes[0].primitives[0].material; }), /no base-colour image/);
  refuses('a stride that runs past the bufferView', model((j) => { j.bufferViews[0].byteStride = 4000; }), /runs past its bufferView/);
  refuses('an accessor offset that runs past', model((j) => { j.accessors[2].byteOffset = 4000; }), /runs past its bufferView/);
  refuses('a bufferView that runs past the BIN chunk', model((j) => { j.bufferViews[2].byteLength = 4000; }), /runs past the BIN chunk/);
  refuses('a bufferView in another buffer', model((j) => { j.bufferViews[0].buffer = 1; }), /other than the first/);
  refuses('a missing bufferView', model((j) => { delete j.accessors[0].bufferView; }), /no bufferView/);
  refuses('a node with a transform', model((j) => { j.nodes[0].translation = [0, 1, 0]; }), /transform/);
  refuses('lines, not triangles', model((j) => { j.meshes[0].primitives[0].mode = 1; }), /not triangles/);
});
