#!/usr/bin/env node
// Prints, as Markdown tables, how the committed kit (src/render/baked/kit.bin) compares with the kit built from the
// GLBs the way the page built it before the bake (scripts/bakeKit.ts kitFromGlbs): each body, each motion's clip, and
// the download's size. "same" means their prints (scripts/kitPrint.ts) are equal: every own field of every object, the
// class of each, and every array's bytes. Otherwise the column names the first place the prints differ.
//
//   node scripts/kit-identity.mjs
//
// For the identity summary (docs/superpowers/plans/2026-11-27-graphics-stage1a-kit-identity.md). It runs the game's
// own code in Vite's module runner, as the bake does, so no dependency is added.

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { gzipSync } from 'node:zlib';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const load = async (path) => (await runnerImport(resolve(root, path), { configFile: false, root })).module;
const { KIT_PATH, kitFromGlbs } = await load('scripts/bakeKit.ts');
const { decodeKit } = await load('src/render/kitFile.ts');
const { printKit } = await load('scripts/kitPrint.ts');
const { BODY_IDS } = await load('src/people/bodies.ts');

const file = readFileSync(resolve(root, KIT_PATH));
const kit = decodeKit(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), BODY_IDS);
const glb = await kitFromGlbs();

/** The path, in two prints, of the first place they differ. */
function firstDifference(a, b, path) {
  if (typeof a === 'object' && typeof b === 'object' && a !== null && b !== null && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!isDeepStrictEqual(a[k], b[k])) return firstDifference(a[k], b[k], `${path}/${k}`);
    }
  }
  return path;
}
/** "same", or where a kit holding only this body (or only this clip) prints differently from the GLBs' one. */
function same(part) {
  const got = printKit(part(kit)), want = printKit(part(glb));
  return isDeepStrictEqual(got, want) ? 'same' : `differs at ${firstDifference(got, want, 'kit')}`;
}
const n = (v) => v.toLocaleString('en-US');
const KINDS = { Float32Array: 'f32', Float64Array: 'f64', Uint8Array: 'u8', Uint16Array: 'u16', Uint32Array: 'u32', Int8Array: 'i8', Int16Array: 'i16' };
const kind = (a) => KINDS[a.constructor.name] ?? a.constructor.name;
const row = (cells) => `| ${cells.join(' | ')} |`;

const out = [];
out.push('### Bodies', '');
out.push(row(['Body', 'vertices', 'indices', 'attributes (type × item size)', 'bones', 'parts', 'root.scale', 'against the GLBs']));
out.push(row(Array(8).fill('---')));
for (const id of BODY_IDS) {
  const b = kit.bodies.get(id), g = b.mesh.geometry;
  const attributes = Object.entries(g.attributes).map(([name, a]) => `${name} ${kind(a.array)}×${a.itemSize}`).join(', ');
  const s = b.root.scale;
  const scale = s.x === s.y && s.y === s.z ? String(s.x) : `${s.x}, ${s.y}, ${s.z}`;
  out.push(row([id, n(g.getAttribute('position').count), `${n(g.index.count)} (${kind(g.index.array)})`, attributes, b.mesh.skeleton.bones.length,
    b.parts.length, scale, same((k) => ({ bodies: new Map([[id, k.bodies.get(id)]]), clips: new Map() }))]));
}

out.push('', '### Motions', '');
out.push(row(['Motion', 'clip', 'tracks', 'keys', 'duration (s)', 'against the GLBs']));
out.push(row(Array(6).fill('---')));
for (const [motion, clip] of kit.clips) {
  const keys = clip.tracks.reduce((sum, t) => sum + t.times.length, 0);
  out.push(row([motion, clip.name, clip.tracks.length, n(keys), String(clip.duration),
    same((k) => ({ bodies: new Map(), clips: new Map([[motion, k.clips.get(motion)]]) }))]));
}
out.push('', `The whole kit: ${isDeepStrictEqual(printKit(kit), printKit(glb)) ? 'same' : `differs at ${firstDifference(printKit(kit), printKit(glb), 'kit')}`}.`);

const dir = resolve(root, 'public/characters');
const glbs = readdirSync(dir).filter((f) => f.endsWith('.glb')).map((f) => readFileSync(resolve(dir, f)));
const raw = glbs.reduce((s, b) => s + b.length, 0), gz = glbs.reduce((s, b) => s + gzipSync(b).length, 0);
const kitGz = gzipSync(file).length;
const pct = (a, b) => `${((100 * (b - a)) / b).toFixed(1)} %`;
out.push('', '### Download', '');
out.push(row(['', 'raw bytes', 'gzip bytes']), row(['---', '---', '---']));
out.push(row([`the ${glbs.length} GLBs (gzipped one by one)`, n(raw), n(gz)]));
out.push(row([KIT_PATH, n(file.length), n(kitGz)]));
out.push(row(['margin', `${n(raw - file.length)} (${pct(file.length, raw)})`, `${n(gz - kitGz)} (${pct(kitGz, gz)})`]));
console.log(out.join('\n'));
