import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { S7 } from '../../src/story/script/s7';
import { MESSAGES, MESSAGE_IDS, NOTES, REPLIES } from '../../src/story/script/s8';
import { S9, plainLine } from '../../src/story/script/s9';
import { JOBS, S15, V02 } from '../../src/story/script/s15';
import { BOARD_LINES, BOARD_TABS, TODO_EXTRA, TODO_LINES } from '../../src/story/script/s18';
import { CAST } from '../../src/people/cast';

// Beta stage 04 (cast), task 2: the lines the cast, the board and the credits say are the script's, word for word.

const SCRIPT = readFileSync('docs/superpowers/specs/2026-12-01-beta-build-script.md', 'utf8');

/** The script's section headed `## <head>` (or `### <head>`), up to the next heading of that depth or higher. */
function section(head: string): string {
  const at = SCRIPT.search(new RegExp(`^#{2,3} ${head.replace(/\./g, '\\.')}\\b`, 'm'));
  expect(at, head).toBeGreaterThanOrEqual(0);
  const rest = SCRIPT.slice(at + 3);
  const next = rest.search(/^## /m);
  return next < 0 ? rest : rest.slice(0, next);
}

/** The row of a table that starts with `| <id> |`. */
function row(text: string, id: string): string {
  const r = text.split('\n').find((l) => l.startsWith(`| ${id} |`));
  expect(r, id).toBeDefined();
  return r!;
}

/** Whether `s` is quoted in `text`, in double quotes or in backticks. */
const quotes = (text: string, s: string): boolean => text.includes(`"${s}"`) || text.includes(`\`${s}\``);

describe('the script as data', () => {
  test("S9: every person's line, and Tove's four copy lines", () => {
    const s9 = section('S9');
    for (const [id, text] of Object.entries(S9)) {
      const copy = /^tove\.copy\.(\w+)$/.exec(id);
      if (copy) expect(row(s9, 'tove.copy'), id).toContain(`${copy[1]}: "${text}"`);
      else expect(quotes(row(s9, id), text), id).toBe(true);
    }
    expect(Object.keys(S9).filter((k) => !k.startsWith('tove.copy.'))).toHaveLength(s9.split('\n').filter((l) => /^\| [a-z]+\.[a-z_0-9]+ \|/.test(l)).length - 1);
  });

  test("a person's line drops the dev's pause marks", () => {
    expect(plainLine(S9['tamsin.fen'])).toBe('…Fen? Where did you hear that?');
    expect(plainLine(S9['tamsin.tea'])).toBe(S9['tamsin.tea']);
  });

  test('S7.1 and S7.2: the question, the choices, the pin and the reasons', () => {
    const s7 = section('S7');
    for (const [id, text] of Object.entries(S7)) expect(quotes(row(s7, id), text), id).toBe(true);
  });

  test('S8: the five messages, the replies by stage (Too Soon where there is none), the notes', () => {
    const s8 = section('S8');
    for (const id of MESSAGE_IDS) expect(s8, id).toContain(`msg.${id} "${MESSAGES[id]}"`);
    for (const id of MESSAGE_IDS) {
      const cells = row(s8, id).split('|').slice(2, 6).map((c) => c.trim());
      (['b', 'o', 's', 'k'] as const).forEach((stage, i) => {
        const want = REPLIES[id][stage];
        if (want === null) expect(cells[i], `${id} ${stage}`).toMatch(/^\(.*Too Soon\)$/);
        else expect(cells[i], `${id} ${stage}`).toBe(`"${want}"${id === 'human' && stage === 's' ? ' (+5)' : ''}`);
      });
    }
    expect(quotes(row(s8, 'any first'), NOTES.first)).toBe(true);
    for (const day of [2, 3, 4, 5, 6, 7] as const) expect(quotes(row(s8, String(day)), NOTES[day]), String(day)).toBe(true);
  });

  test("S15: the credits' words, and each person's v0.2 relation and job", () => {
    const s15 = section('S15');
    for (const [id, text] of Object.entries(S15)) expect(s15, id).toContain(`\`${text}\``);
    for (const [id, rel] of Object.entries(V02)) expect(row(s15, 'cr.v02'), id).toContain(`${CAST.find((c) => c.id === id)!.name} \`${rel}\``);
    for (const [id, job] of Object.entries(JOBS)) expect(row(s15, 'cr.job'), id).toContain(`${CAST.find((c) => c.id === id)!.name} \`${job}\``);
  });

  test("S18: the TODOs, the extras, the roster's strings and the board's tags", () => {
    const s18 = section('S18');
    for (const [day, lines] of Object.entries(TODO_LINES)) for (const l of lines) expect(row(s18, `todo.${day}`), day).toContain(`"${l}"`);
    expect(quotes(row(s18, 'todo.getup'), TODO_EXTRA.getup)).toBe(true);
    expect(quotes(row(s18, 'todo.check'), TODO_EXTRA.check)).toBe(true);
    const ids: Record<keyof typeof BOARD_LINES, string> = {
      full: 'roster.full', cutButton: 'roster.full', waitButton: 'roster.full', cutConfirm: 'roster.cut_confirm', cut: 'roster.cut_confirm',
      dont: 'roster.cut_confirm', waiting: 'roster.waiting', unnamed: 'roster.unnamed', stamp: 'roster.stamp', pick: 'roster.pick', box: 'box.board',
      todo: 'board.todo',
    };
    for (const [k, text] of Object.entries(BOARD_LINES)) expect(quotes(row(s18, ids[k as keyof typeof BOARD_LINES]), text), k).toBe(true);
    for (const [k, text] of Object.entries(BOARD_TABS)) expect(quotes(row(s18, 'board.tabs'), text), k).toBe(true);
  });
});
