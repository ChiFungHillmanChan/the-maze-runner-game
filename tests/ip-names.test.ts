import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

function allFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...allFiles(p));
    else out.push(p);
  }
  return out;
}

test('no franchise names in src', () => {
  const bad = /\b(glade|gladers?|grievers?|wicked|wckd|thomas|minho|gally|newt|teresa|shuck|klunk)\b/i;
  const files = allFiles('src');
  expect(files.length).toBeGreaterThan(0);
  for (const f of files) expect(readFileSync(f, 'utf8')).not.toMatch(bad);
});
