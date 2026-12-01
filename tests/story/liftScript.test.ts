import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { S13 } from '../../src/story/script/s13';
import { PAGE_SEVEN, S14, pageSeven } from '../../src/story/script/s14';
import { AXE_LABEL, BED_PLATE, CASE_LABEL, CUT_SIGN, HUD_AXE, LIFT_TOAST, LIFT_UI } from '../../src/story/script/s18lift';
import { S9 } from '../../src/story/script/s9';

const SCRIPT = readFileSync('docs/superpowers/specs/2026-12-01-beta-build-script.md', 'utf8');
/** The script's table row for `id`: its last cell. */
const row = (id: string): string => {
  const m = SCRIPT.match(new RegExp(`^\\| ${id.replace(/\./g, '\\.')} \\| (.+) \\|$`, 'm'));
  if (!m) throw new Error(`no row ${id}`);
  return m[1];
};
/** Every `quoted` part of a row, in order. */
const ticks = (r: string): string[] => [...r.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

describe('the lift quotes the script exactly (roadmap rule 1)', () => {
  test('S13: every row of the terminal and the console, part by part', () => {
    for (const [id, parts] of Object.entries(S13)) expect(ticks(row(id)), id).toEqual([...parts]);
    const ids = [...SCRIPT.matchAll(/^\| ((?:term|console)\.[a-z]+) \|/gm)].map((m) => m[1]);
    expect(ids.sort()).toEqual(Object.keys(S13).sort());
  });

  test('S14: pages 1 to 6, each title and text as the script words them, and page 7', () => {
    S14.forEach((page, i) => {
      const line = SCRIPT.split('\n').find((l) => l.startsWith(`${i + 1}. **Page ${i + 1} `))!;
      expect(line, `page ${i + 1}`).toContain(`"${page.title}"`);
      expect(line.endsWith(page.text.startsWith('twenty') ? page.text : `"${page.text}"`), `page ${i + 1}`).toBe(true);
    });
    const seven = SCRIPT.split('\n').find((l) => l.startsWith('7. **Page 7 '))!;
    for (const part of Object.values(PAGE_SEVEN)) expect(seven).toContain(`"${part}"`);
    expect(pageSeven('Ada', 'Grew up here.')).toEqual(['Name: Ada', 'Background: Grew up here.', '(not mine)']);
  });

  test('S18: the lift\'s prompts and toasts are rows added by lift, and the plates and the sign are the script\'s', () => {
    for (const [k, v] of Object.entries(LIFT_UI)) expect(row(`lift.${k}`)).toBe(`\`${v.prompt}\` · verb \`${v.verb}\` (added by lift)`);
    for (const [k, v] of Object.entries(LIFT_TOAST)) expect(row(`lift.${k}`)).toBe(`"${v}" (toast; added by lift)`);
    expect(ticks(row('lift.case'))).toEqual([CASE_LABEL]);
    expect(ticks(row('hud.axe'))).toEqual([HUD_AXE.bram, HUD_AXE.cass]);
    expect(ticks(row('axe.label'))).toEqual([AXE_LABEL]);
    expect(ticks(row('sign.cut'))).toEqual([CUT_SIGN]);
    expect(ticks(row('bed.plate'))).toEqual([BED_PLATE.name, BED_PLATE.removed, BED_PLATE.before]);
  });

  test('S9: the lift\'s lines are in the cast script', () => {
    for (const id of ['rook.chain', 'tamsin.glass', 'bram.wood', 'tove.arrive', 'rook.unnamed'] as const) expect(S9[id], id).toBeTruthy();
  });
});
