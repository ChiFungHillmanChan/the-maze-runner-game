import { readFileSync, readdirSync } from 'node:fs';
import { beforeAll, expect, test } from 'vitest';
import { PROPS_PATH, assignCells, bakedProps, parseCleanGlb } from '../../scripts/bakeProps';
import { PROP_IDS, decodeProps, type Props } from '../../src/render/propsFile';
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
  const all = prompts.map((p) => ({ id: p.id as (typeof PROP_IDS)[number], span: p.cell as 1 | 2 }));
  const cells = assignCells(all);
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

test('the clean model reader names what it cannot read', () => {
  const glb = (json: unknown, bin = new Uint8Array(8)): Uint8Array => {
    const text = new TextEncoder().encode(JSON.stringify(json));
    const jl = Math.ceil(text.length / 4) * 4, bl = Math.ceil(bin.length / 4) * 4;
    const out = new Uint8Array(12 + 8 + jl + 8 + bl).fill(0x20);
    const v = new DataView(out.buffer);
    v.setUint32(0, 0x46546c67, true); v.setUint32(4, 2, true); v.setUint32(8, out.length, true);
    v.setUint32(12, jl, true); v.setUint32(16, 0x4e4f534a, true); out.set(text, 20);
    v.setUint32(20 + jl, bl, true); v.setUint32(24 + jl, 0x004e4942, true);
    out.fill(0, 28 + jl); out.set(bin, 28 + jl);
    return out;
  };
  expect(() => parseCleanGlb(new Uint8Array(4), 'x')).toThrow(/x: .*glTF/);
  expect(() => parseCleanGlb(glb({ asset: { version: '2.0' }, meshes: [{ primitives: [{}, {}] }] }), 'x')).toThrow(/x: .*one primitive/);
  expect(() => parseCleanGlb(glb({ asset: { version: '2.0' }, meshes: [{ primitives: [{ attributes: {} }] }] }), 'x')).toThrow(/x: /);
});
