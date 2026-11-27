import { writeFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { NpcId } from '../../src/people/cast';
import { SCRIPTS } from '../../src/people/lines';
import { checkScript, type Script } from '../../src/people/talk';
import { SEED_KINDS, seeded, seededRow } from './seeded';

// Run only by scripts/seeded-reference.mjs, which writes the walk before the memo and names it, and the file to write
// the rows to, in SEEDED_REFERENCE and SEEDED_OUT. Skipped in the suite: that walk takes minutes.

const reference = process.env.SEEDED_REFERENCE;

test.skipIf(!reference)("today's walk finds what the walk before the memo found, on every script and every seeded kind", async () => {
  const old = (await import(/* @vite-ignore */ reference!)) as { checkScript: (s: Script) => string[] };
  const rows: string[] = [];
  for (const [id, s] of Object.entries(SCRIPTS) as [NpcId, Script][]) {
    expect(checkScript(s), id).toEqual(old.checkScript(s));
    for (const k of SEED_KINDS) expect(checkScript(seeded(s, k)), `${id}: ${k}`).toEqual(old.checkScript(seeded(s, k)));
    const row = seededRow(checkScript, s);
    rows.push(`  ${id}: { ${SEED_KINDS.map((k) => `${k}: [${row[k][0]}, '${row[k][1]}']`).join(', ')} },`);
  }
  writeFileSync(process.env.SEEDED_OUT!, `${rows.join('\n')}\n`);
}, 1_800_000);
