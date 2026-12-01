import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { S11 } from '../../src/story/script/s11';
import { CLIMB_UI } from '../../src/story/script/s18';
import { S9_CLIMB } from '../../src/story/script/s9climb';

const SCRIPT = readFileSync('docs/superpowers/specs/2026-12-01-beta-build-script.md', 'utf8');
/** The script's table row for `id`: its last cell. */
const row = (id: string): string => {
  const m = SCRIPT.match(new RegExp(`^\\| ${id.replace(/\./g, '\\.')} \\|.*\\| (.+) \\|$`, 'm'));
  if (!m) throw new Error(`no row ${id}`);
  return m[1];
};

describe('the climb quotes the script exactly (roadmap rule 1)', () => {
  test('S9: Kit, Mara and Bram, each line the row\'s quoted line', () => {
    for (const [id, text] of Object.entries(S9_CLIMB)) expect(row(id)).toBe(`"${text}"`);
  });

  test('S11: every floating note, and every note in the script is here', () => {
    for (const [id, text] of Object.entries(S11)) expect(row(id)).toBe(`\`${text}\``);
    const ids = [...SCRIPT.matchAll(/^\| (note\.[a-z]+) \|/gm)].map((m) => m[1]);
    expect(ids.sort()).toEqual(Object.keys(S11).sort());
  });

  test('S18: the climb\'s prompts are rows added by climb, and the fall\'s flash is the script\'s own', () => {
    for (const k of ['wall', 'stack', 'sit', 'stand', 'take', 'place', 'gloves'] as const) {
      const r = SCRIPT.match(new RegExp(`^\\| climb\\.${k} \\| (.+) \\|$`, 'm'))![1];
      expect(r).toBe(`\`${CLIMB_UI[k].prompt}\` · verb \`${CLIMB_UI[k].verb}\` (added by climb)`);
    }
    expect(SCRIPT).toMatch(new RegExp(`^\\| oob \\| \`${CLIMB_UI.oob}\` \\|$`, 'm'));
  });
});
