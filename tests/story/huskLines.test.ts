import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CAST } from '../../src/people/cast';
import { HUSK_OWNERS } from '../../src/people/husks';
import {
  LINE_COOLDOWN, LINE_RANGE, LINE_SHOW, POOL_MEMORY, cutLine, lineNow, newHuskLines, oldLine, pickPool,
} from '../../src/story/huskLines';
import {
  CALL_NONE, CALL_PICK, CALL_PICK_TOUCH, CALL_PROMPT, CALL_PROMPT_TOUCH, NAME_LEARNED, REMY_POOL, S10, WHISPER, huskScript,
} from '../../src/story/script/s10';

const MD = readFileSync('docs/superpowers/specs/2026-12-01-beta-build-script.md', 'utf8');
const S10_MD = MD.slice(MD.indexOf('## S10 Husks'), MD.indexOf('## S11'));
const quotes = (cell: string): string[] => [...cell.matchAll(/"([^"]*)"/g)].map((m) => m[1]);

describe('S10, exactly as the script has it', () => {
  test('each of the ten plates: the old line and the sleep talk', () => {
    const rows = S10_MD.split('\n').filter((l) => /^\| NPC_(0\d|10) /.test(l));
    expect(rows).toHaveLength(10);
    rows.forEach((row, i) => {
      const [plate, old, sleep] = row.split(' | ').map((c) => c.replace(/^\| /, ''));
      const owner = HUSK_OWNERS[i] as keyof typeof S10;
      expect(plate, owner).toMatch(new RegExp(`^NPC_${String(i + 1).padStart(2, '0')} `));
      expect(S10[owner].sleep, owner).toEqual(quotes(sleep));
      if (owner === 'you') expect(S10.you.old).toEqual(quotes(sleep)); // in your voice: the same six
      else if (owner === 'wren') {
        expect(old).toContain('`(…)`');
        expect(S10.wren.old).toEqual([WHISPER]);
      } else expect(S10[owner].old, owner).toEqual(quotes(old));
    });
    expect(S10.you.old).toBe(REMY_POOL);
    expect(S10.juno.crouch).toBe('ten');
    expect(S10.wren.crouch).toBe('cut');
  });

  test('called right: "…Yes.", Juno and Remy their own', () => {
    const said = S10_MD.split('\n').find((l) => l.startsWith('Called right'))!;
    expect(quotes(said)).toEqual(['…Yes.', "I'm here.", 'Took you long enough.']);
    for (const o of HUSK_OWNERS) {
      const want = o === 'juno' ? "I'm here." : o === 'you' ? 'Took you long enough.' : '…Yes.';
      expect(huskScript(o)!.reply, o).toBe(want);
    }
    expect(huskScript('pell')).toBeNull();
  });

  test('the S18 strings this stage shows', () => {
    expect(MD).toContain(`| call.prompt | \`${CALL_PROMPT}\` |`);
    expect(MD).toContain(`| call.none | "${CALL_NONE}" |`);
    expect(MD).toContain(`| call.prompt.touch | \`${CALL_PROMPT_TOUCH}\` (added by husks) |`);
    expect(MD).toContain(`| call.pick | \`${CALL_PICK}\``);
    expect(MD).toContain(`| call.pick.touch | \`${CALL_PICK_TOUCH}\``);
    expect(MD).toContain(`| name.learned | \`${NAME_LEARNED}\` (added by husks) |`);
  });
});

describe('lines at night', () => {
  const at = (id: number, x: number) => ({ id, x, z: 0 });

  test('the nearest Husk in range whose cooldown is over says its line, one at a time, for LINE_SHOW s', () => {
    const lines = newHuskLines();
    const husks = [at(1, 6), at(0, 3), at(4, LINE_RANGE + 1)];
    expect(lineNow(lines, husks, 0, 0, 100, [], 1)).toEqual({ id: 0, text: "This map's wrong…", slow: false, until: 100 + LINE_SHOW });
    expect(lineNow(lines, husks, 0, 0, 100, [], 1)).toEqual({ id: 1, text: 'What number am I?', slow: false, until: 100 + LINE_SHOW });
    expect(lineNow(lines, husks, 0, 0, 101, [], 1)).toBeNull(); // both on their cooldown; Bram's is out of range
    expect(lineNow(lines, husks, 0, 0, 100 + LINE_COOLDOWN, [], 1)?.id).toBe(0);
  });

  test("NPC_10 picks from its pool, never one of its last three; the same run, the same picks", () => {
    const draw = (seed: number): number[] => {
      const lines = newHuskLines();
      return Array.from({ length: 40 }, () => REMY_POOL.indexOf(oldLine(lines, 9, [], seed).text));
    };
    const a = draw(7);
    expect(draw(7)).toEqual(a);
    a.forEach((i, k) => {
      expect(i).toBeGreaterThanOrEqual(0);
      expect(a.slice(Math.max(0, k - POOL_MEMORY), k)).not.toContain(i);
    });
    expect(new Set(a).size).toBe(REMY_POOL.length);
    expect(pickPool(2, [0, 1], 3, 0)).toBe(0); // all recent: any but the newest
  });

  test('a person cut this run says their own last line, slowed; an id with no owner whispers', () => {
    for (const d of CAST) expect(cutLine(d.id), d.id).not.toContain('{');
    expect(oldLine(newHuskLines(), 10, ['pell'], 1)).toEqual({ text: cutLine('pell'), slow: true });
    expect(oldLine(newHuskLines(), 10, [], 1)).toEqual({ text: WHISPER, slow: false });
    expect(oldLine(newHuskLines(), 7, [], 1)).toEqual({ text: WHISPER, slow: false }); // NPC_08, too quiet to read
  });
});
