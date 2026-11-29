import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { beforeAll, expect, test } from 'vitest';
import { KIT_PATH, bakedKit, kitFromGlbs } from '../../scripts/bakeKit';
import { printKit } from '../../scripts/kitPrint';
import { BODY_IDS } from '../../src/people/bodies';
import { CLIP_NAMES, type CharacterKit } from '../../src/render/characters';
import { decodeKit } from '../../src/render/kitFile';

// The committed kit (src/render/baked/kit.bin) against the real GLBs: it is the kit the page used to build from them,
// bit for bit, and it fails the day a GLB, BODY_IDS, CLIP_NAMES or the code that builds a body or a clip changes
// without a re-bake (Review Focus 1 and 2).

const repo = (path: string): URL => new URL(`../../${path}`, import.meta.url);
const committed = (): ArrayBuffer => {
  const b = readFileSync(repo(KIT_PATH));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
/** The index's JSON, as the header bounds it. */
const indexText = (file: ArrayBuffer): string => new TextDecoder().decode(new Uint8Array(file, 20, new DataView(file).getUint32(8, true)));
const sum = (ns: number[]): number => ns.reduce((a, b) => a + b, 0);

let fromGlbs: CharacterKit;
let decoded: CharacterKit;
beforeAll(async () => {
  fromGlbs = await kitFromGlbs();
  decoded = decodeKit(committed(), BODY_IDS);
}, 60_000);

test('the committed kit is the one the GLBs and the code make', async () => {
  const { path, bytes } = await bakedKit();
  expect(path).toBe(KIT_PATH);
  expect(Buffer.compare(Buffer.from(bytes), readFileSync(repo(path))) === 0, `${path} is stale: run npm run bake:kit`).toBe(true);
}, 60_000);

test('the committed kit decodes to the kit built from the GLBs, bit for bit (Review Focus 2)', () =>
  expect(printKit(decoded)).toEqual(printKit(fromGlbs)));

test('it holds every body and every motion', () => {
  expect([...decoded.bodies.keys()]).toEqual(BODY_IDS);
  expect([...decoded.clips.keys()]).toEqual(Object.keys(CLIP_NAMES));
});

test('no machine detail in the index', () => expect(indexText(committed())).not.toMatch(/\/Users\/|\/tmp\/|\\\\|file:/));

test('it is no bigger than the GLBs it replaces, raw and gzipped', () => {
  const kit = new Uint8Array(committed());
  const glbs = readdirSync(repo('public/characters')).filter((f) => f.endsWith('.glb')).map((f) => readFileSync(repo(`public/characters/${f}`)));
  expect(glbs.length).toBe(BODY_IDS.length + 1); // the bodies and anims.glb
  expect(kit.length).toBeLessThanOrEqual(sum(glbs.map((b) => b.length)));
  expect(gzipSync(kit).length).toBeLessThanOrEqual(sum(glbs.map((b) => gzipSync(b).length)));
});
