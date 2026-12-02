import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

// The sources of the props: the prompts, the budget-capped generator, the ignored raw downloads, and the cleaned models.

const ROOT = join(__dirname, '..', '..');
const PROPS = join(ROOT, 'scripts', 'props');
const CLEAN = join(ROOT, 'assets', 'props', 'clean');

interface Entry { id: string; prompt: string; negative?: string; size: number; axis: 'long' | 'height'; tris: number; upright?: boolean; cell: 1 | 2 }
const entries: Entry[] = JSON.parse(readFileSync(join(PROPS, 'prompts.json'), 'utf8'));

const PART_4 = ['hoe', 'bowl', 'seedBag', 'wateringCan', 'bucket', 'sickle', 'basket', 'axe', 'knife', 'resinPot', 'ladle', 'mortar', 'hammer', 'log'];

test('every prompt names a part-4 object once, within its budget', () => {
  expect(entries.map((e) => e.id).sort()).toEqual([...PART_4].sort());
  for (const e of entries) {
    expect(e.tris, `${e.id} tris`).toBeLessThanOrEqual(1500);
    expect(e.tris, `${e.id} tris`).toBeGreaterThan(0);
    expect(e.size, `${e.id} size`).toBeGreaterThanOrEqual(0.05);
    expect(e.size, `${e.id} size`).toBeLessThanOrEqual(2.5);
    expect(['long', 'height'], `${e.id} axis`).toContain(e.axis);
    expect([1, 2], `${e.id} cell`).toContain(e.cell);
    expect(e.prompt, `${e.id} prompt`).toContain('grounded realistic');
  }
});

test('the generator reads the key from the environment and never prints it', () => {
  const src = readFileSync(join(PROPS, 'generate.mjs'), 'utf8');
  expect(src).toContain('process.env.TRIPO_API_KEY');
  // No console call whose arguments mention the key, by any name that holds it.
  for (const line of src.split('\n').filter((l) => /console\.\w+\(/.test(l))) expect(line, line).not.toMatch(/KEY|apiKey|headers|Authorization/);
  // It refuses to run without a spending cap.
  expect(src).toContain('--max-credits');
  expect(src).toMatch(/Refusing to run without --max-credits/);
  // The balance is read and logged before and after each task.
  expect(src).toMatch(/balance before \$\{before\.balance\} after \$\{after\.balance\}/);
  expect(src).toMatch(/const before = await balance\(\)/);
  expect(src).toMatch(/const after = await balance\(\)/);
});

test('no user path is named in the scripts', () => {
  for (const f of ['generate.mjs', 'clean.mjs', 'clean.py', 'prompts.json']) {
    expect(readFileSync(join(PROPS, f), 'utf8'), f).not.toMatch(/\/Users\/|\/home\/|C:\\Users/);
  }
});

test('the raw downloads are ignored', () => {
  const lines = readFileSync(join(ROOT, '.gitignore'), 'utf8').split('\n').map((l) => l.trim());
  expect(lines).toContain('assets/props/raw/');
});

/** The glTF JSON chunk of a GLB. */
function glbJson(file: string): { accessors: { count: number }[]; meshes: { primitives: { indices?: number }[] }[] } {
  const buf = readFileSync(file);
  expect(buf.readUInt32LE(0), 'glTF magic').toBe(0x46546c67);
  const len = buf.readUInt32LE(12);
  expect(buf.readUInt32LE(16), 'first chunk is JSON').toBe(0x4e4f534a);
  return JSON.parse(buf.subarray(20, 20 + len).toString('utf8'));
}

test('every cleaned file that exists is a GLB under its budget', () => {
  const files = existsSync(CLEAN) ? readdirSync(CLEAN).filter((f) => f.endsWith('.glb')) : [];
  expect(files).toContain('hoe.glb');
  expect(files).toContain('bowl.glb');
  for (const f of files) {
    const entry = entries.find((e) => `${e.id}.glb` === f);
    expect(entry, `${f} has a prompts.json entry`).toBeDefined();
    const json = glbJson(join(CLEAN, f));
    let tris = 0;
    for (const m of json.meshes) for (const p of m.primitives) tris += (json.accessors[p.indices ?? -1]?.count ?? 0) / 3;
    expect(tris, `${f} triangles`).toBeGreaterThan(0);
    expect(tris, `${f} triangles`).toBeLessThanOrEqual(entry!.tris);
    expect(statSync(join(CLEAN, f)).size, `${f} bytes`).toBeLessThan(600 * 1024);
  }
});
