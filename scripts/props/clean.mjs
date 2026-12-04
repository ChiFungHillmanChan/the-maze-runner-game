// Clean the raw Tripo models with Blender (headless): join, cut to the triangle budget, stand tools upright, size in
// metres, origin at the base centre, textures shrunk to 512. Reads assets/props/raw/<id>.glb, writes
// assets/props/clean/<id>.glb for every prompts.json entry that has a raw file; the others are skipped.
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
const todo = entries.filter((e) => existsSync(join(rawDir, `${e.id}.glb`)));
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
  const argv = ['-b', '-P', join(here, 'clean.py'), '--', join(rawDir, `${e.id}.glb`), join(cleanDir, `${e.id}.glb`), String(e.tris), String(e.size), e.axis, '512'];
  if (e.upright) argv.push('--upright');
  if (e.turn) argv.push('--turn', String(e.turn));
  if (e.remesh) argv.push('--remesh', String(e.remesh));
  const run = spawnSync(blender, argv, { encoding: 'utf8' });
  const line = (run.stdout ?? '').split('\n').find((l) => l.startsWith('CLEAN '));
  if (run.status === 0 && line) console.log(line);
  else {
    failed++;
    console.error(`${e.id}: Blender failed (exit ${run.status})\n${(run.stderr ?? '').slice(-600)}`);
  }
}
process.exit(failed ? 1 : 0);
