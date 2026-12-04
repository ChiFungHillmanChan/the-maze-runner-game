// Clean the raw Tripo models with Blender (headless): join, cut to the triangle budget, stand tools upright, size in
// metres, origin at the base centre, textures shrunk to 512. Reads assets/props/raw/<id>.glb, writes
// assets/props/clean/<id>.glb for every prompts.json entry that has a raw file; the others are skipped. An entry with
// `rig` is cleaned from the rigged download raw/<rig>.glb by clean_rig.py, which keeps its skin, joints and clip.
//
//   node scripts/props/clean.mjs [id ...]
//
// Blender is found from the BLENDER environment variable, then `blender` on the PATH, then the macOS app bundle.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const rawDir = join(root, 'assets', 'props', 'raw');
const cleanDir = join(root, 'assets', 'props', 'clean');
const MAC_APP = '/Applications/Blender.app/Contents/MacOS/Blender';

function findBlender() {
  if (process.env.BLENDER) return process.env.BLENDER;
  const onPath = spawnSync('blender', ['--version'], { stdio: 'ignore' });
  if (onPath.status === 0) return 'blender';
  if (existsSync(MAC_APP)) return MAC_APP;
  return undefined;
}

const wanted = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const entries = JSON.parse(readFileSync(join(here, 'prompts.json'), 'utf8')).filter((e) => wanted.length === 0 || wanted.includes(e.id));
/** The raw model an entry is cleaned from: its own, or for a rigged one (`rig`) the rigged download, raw/<rig>.glb. */
const rawOf = (e) => join(rawDir, `${e.rig ?? e.id}.glb`);
const todo = entries.filter((e) => existsSync(rawOf(e)));
if (todo.length === 0) {
  console.log('No raw models in assets/props/raw to clean.');
  process.exit(0);
}

const blender = findBlender();
if (!blender) {
  console.error('Blender not found: set BLENDER to its executable, or put blender on the PATH.');
  process.exit(1);
}
mkdirSync(cleanDir, { recursive: true });
let failed = 0;
for (const e of todo) {
  // A rigged model keeps its skin, joints and clip (clean_rig.py); the bake stands, sizes and turns it.
  const argv = e.rig
    ? ['-b', '-P', join(here, 'clean_rig.py'), '--', rawOf(e), join(cleanDir, `${e.id}.glb`), String(e.tris), '512']
    : ['-b', '-P', join(here, 'clean.py'), '--', rawOf(e), join(cleanDir, `${e.id}.glb`), String(e.tris), String(e.size), e.axis, '512'];
  if (e.rig) {
    // nothing more: the turn and the size are the bake's
  } else if (e.upright) argv.push('--upright');
  if (e.turn && !e.rig) argv.push('--turn', String(e.turn));
  if (e.remesh && !e.rig) argv.push('--remesh', String(e.remesh));
  if (e.lift) argv.push('--lift', String(e.lift));
  const run = spawnSync(blender, argv, { encoding: 'utf8' });
  const line = (run.stdout ?? '').split('\n').find((l) => l.startsWith('CLEAN '));
  if (run.status === 0 && line) console.log(line);
  else {
    failed++;
    console.error(`${e.id}: Blender failed (exit ${run.status})\n${(run.stderr ?? '').slice(-600)}`);
  }
}
process.exit(failed ? 1 : 0);
