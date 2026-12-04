import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { GAPS_UI } from '../../src/story/script/s18gaps';

// Beta 15e: the rows this lane added to the script's S18 table, quoted exactly (roadmap rule 1).

const script = readFileSync(new URL('../../docs/superpowers/specs/2026-12-01-beta-build-script.md', import.meta.url), 'utf8');
const row = (id: string): string | undefined => script.split('\n').find((l) => l.startsWith(`| ${id} |`))?.split(' | ')[1]?.replace(/ \|$/, '');

test('S18 axe.swing is the script\'s row, added by gaps-husks', () => {
  expect(row('axe.swing')).toBe(`\`${GAPS_UI.swing.prompt}\` · verb \`${GAPS_UI.swing.verb}\` (added by gaps-husks)`);
});
