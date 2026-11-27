// The people's kit as the file the page ships (npm run bake:kit writes it, scripts/bake-kit.mjs;
// tests/render/kitBake.test.ts checks it is up to date). The kit is built as the page built it before the bake: each
// GLB in public/characters parsed by GLTFLoader, each body made one draw by prepareBody, each motion's clip by
// motionClips. Then it is written by render/kitFile, which leaves out nothing of a build's own (no ids, uuids or paths),
// so baking unchanged GLBs and code again gives the same bytes.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BODY_IDS, type BodyId } from '../src/people/bodies';
import { motionClips, prepareBody, type BodyTemplate, type CharacterKit } from '../src/render/characters';
import { decodeKit, encodeKit } from '../src/render/kitFile';
import { printKit } from './kitPrint';

/** The kit's path from the repository root. */
export const KIT_PATH = 'src/render/baked/kit.bin';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** A GLB parsed in Node. The people's GLBs hold no images, so GLTFLoader needs nothing of a browser; one that gains a texture fails here. */
function parseGlb(path: string): Promise<GLTF> {
  const b = readFileSync(path);
  return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, '');
}

/** The kit as the page built it from `dir` (from the repository root): `<BodyId>.glb` for each of `bodies`, and anims.glb. */
export async function kitFromGlbs(dir = 'public/characters', bodies: readonly BodyId[] = BODY_IDS): Promise<CharacterKit> {
  const glb = (name: string): string => resolve(ROOT, dir, `${name}.glb`);
  const anims = await parseGlb(glb('anims'));
  const templates = new Map<BodyId, BodyTemplate>();
  for (const id of bodies) templates.set(id, prepareBody((await parseGlb(glb(id))).scene));
  return { bodies: templates, clips: motionClips(anims.animations) };
}

/** The path, in the prints of two kits, of the first place they differ. */
function firstDifference(a: unknown, b: unknown, path: string): string {
  if (typeof a === 'object' && typeof b === 'object' && a !== null && b !== null && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const x = (a as Record<string, unknown>)[k], y = (b as Record<string, unknown>)[k];
      if (!isDeepStrictEqual(x, y)) return firstDifference(x, y, `${path}/${k}`);
    }
  }
  return path;
}

/**
 * The kit file baked from the GLBs, and its path. It is decoded again before it is handed back, and if the kit it
 * decodes to is not the kit it was made from, bit for bit, this throws, naming where: a kit that fails the round trip
 * is never written.
 */
export async function bakedKit(): Promise<{ path: string; bytes: Uint8Array }> {
  const kit = await kitFromGlbs();
  const bytes = encodeKit(kit, BODY_IDS);
  const back = decodeKit(bytes.slice().buffer, BODY_IDS);
  const want = printKit(kit), got = printKit(back);
  if (!isDeepStrictEqual(got, want)) throw new Error(`kit: the decoded kit differs at ${firstDifference(got, want, 'kit')}`);
  return { path: KIT_PATH, bytes };
}
