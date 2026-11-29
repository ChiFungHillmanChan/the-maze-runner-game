#!/usr/bin/env node
// Re-derives the SEEDED digests in tests/people/scripts.test.ts from the talk checker as it was before its memo:
//
//   node scripts/seeded-reference.mjs           print the rows
//   node scripts/seeded-reference.mjs --write   and put them into scripts.test.ts
//
// The reference is src/people/talk.ts at 4f02c83 (the walk of every combination), taught what the checker has gained
// since that does not change how it walks: Cond.noFlags (in holds, the flags a script names, and the extras' readers)
// and today's flag cap (TALK_LIMITS.flags). It is written to a folder of its own in the system's temp directory, never
// under src/ (so a run cut short leaves nothing for tsc to check or for git to pick up), with its relative imports
// pointed back at src/people, and that folder is removed after. tests/people/seededReference.test.ts then checks that
// today's checkScript finds exactly the faults the reference finds, on every script and every seeded kind
// (tests/people/seeded.ts), and writes the rows. Nothing is written to scripts.test.ts unless every check passes. The
// reference walk takes a few minutes. Node built-ins only.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = '4f02c83';
// Real paths, both: the temp directory may sit behind a link (macOS's /var), and the reference's imports are read from
// where it really is.
const root = realpathSync(join(dirname(fileURLToPath(import.meta.url)), '..'));
const people = join(root, 'src', 'people');
const talkPath = join(people, 'talk.ts');
const testPath = join(root, 'tests', 'people', 'scripts.test.ts');

const cap = /flags: (\d+) \}\);/.exec(readFileSync(talkPath, 'utf8'))?.[1];
if (!cap) throw new Error('TALK_LIMITS.flags not found in src/people/talk.ts');

/** Each change to the base, as [what it says, what it says now]; each must apply exactly once. */
const PATCHES = [
  ['  notFlag?: string;\n  since?:', '  notFlag?: string;\n  noFlags?: string[];\n  since?:'],
  ['  if (c.notFlag !== undefined && has(c.notFlag)) return false;\n',
    '  if (c.notFlag !== undefined && has(c.notFlag)) return false;\n  if (c.noFlags && c.noFlags.some(has)) return false;\n'],
  ['...(c.allFlags ?? [])]) if (f !== undefined) names.add(f);', '...(c.allFlags ?? []), ...(c.noFlags ?? [])]) if (f !== undefined) names.add(f);'],
  ['    const { flag, notFlag, allFlags, since, within, carrying, ...fixed } = c;\n    void [flag, notFlag, allFlags, since, within, carrying];',
    '    const { flag, notFlag, noFlags, allFlags, since, within, carrying, ...fixed } = c;\n    void [flag, notFlag, noFlags, allFlags, since, within, carrying];'],
  ['maxReplies: 4, flags: 8 });', `maxReplies: 4, flags: ${cap} });`],
];

let ref = execFileSync('git', ['show', `${BASE}:src/people/talk.ts`], { cwd: root, encoding: 'utf8' });
for (const [from, to] of PATCHES) {
  if (ref.split(from).length !== 2) throw new Error(`the base does not say, once: ${JSON.stringify(from.slice(0, 60))}`);
  ref = ref.replace(from, to);
}

// Outside the checkout: the reference and the rows it writes live in one temp folder, and its imports reach back into src.
// The folder goes when the run ends, however it ends: done, failed, or stopped by a signal (a Ctrl-C reaches the vitest
// child too; the handler runs once the child has gone).
const work = realpathSync(mkdtempSync(join(tmpdir(), 'seeded-')));
const cleanUp = () => rmSync(work, { recursive: true, force: true });
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    cleanUp();
    process.exit(130);
  });
}
const refPath = join(work, 'talk.reference.gen.ts');
const out = join(work, 'rows.txt');
if (relative(root, refPath).split(sep)[0] !== '..') {
  cleanUp();
  throw new Error(`${refPath} is inside the checkout: set TMPDIR outside it`);
}
const toSrc = (spec) => {
  const to = relative(work, join(people, spec)).split(sep).join('/');
  return to.startsWith('.') ? to : `./${to}`;
};
let imports = 0;
ref = ref.replace(/(from ')(\.\.?\/[^']+)(')/g, (_, open, spec, close) => {
  imports++;
  return `${open}${toSrc(spec)}${close}`;
});
if (imports === 0) throw new Error('the base imports nothing relative: the reference would not resolve');

let rows;
try {
  writeFileSync(refPath, ref);
  const run = spawnSync('npx', ['vitest', 'run', 'tests/people/seededReference.test.ts'], {
    cwd: root, stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, SEEDED_REFERENCE: refPath, SEEDED_OUT: out },
  });
  if (run.status !== 0 || !existsSync(out)) throw new Error('the reference check failed: nothing written');
  rows = readFileSync(out, 'utf8');
  if (!/^(?: {2}\w+: \{.*\},\n)+$/.test(rows)) throw new Error('the reference check wrote something other than rows');
} finally {
  cleanUp();
}

process.stdout.write(rows);
if (process.argv.includes('--write')) {
  // The block runs from its opening line to the first line that is `};` alone, and holds rows and nothing else.
  const test = readFileSync(testPath, 'utf8');
  const block = /^(const SEEDED: Record<NpcId, SeededRow> = \{\n)((?: {2}\w+: \{.*\},\n)*)(\};)$/m;
  if (!block.test(test)) throw new Error('the SEEDED block (rows and nothing else) was not found in tests/people/scripts.test.ts');
  writeFileSync(testPath, test.replace(block, (_, open, _rows, close) => `${open}${rows}${close}`));
  process.stdout.write('written to tests/people/scripts.test.ts\n');
}
