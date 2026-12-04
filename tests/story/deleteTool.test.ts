import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { deletedFlag } from '../../src/people/husks';
import { newRoster, rosterOf } from '../../src/people/roster';
import { hasFlag, newPeople } from '../../src/people/state';
import {
  BOARD_CODE, BOX_CODE, CODE_LENGTH, NOBODY_LEFT, TOOL_SHOTS, applyDeletions, blankName, boxState, copyTool, deleteName, deletedCount,
  deletedNames, isDeleted, keyCode, lockBox, newTool, nobodyLeft, readTool, scrubNames, spendShot, takeTool,
} from '../../src/story/deleteTool';
import { TOOL_UI } from '../../src/story/script/s18tools';
import { BOARD_LINES } from '../../src/story/script/s18';

const SCRIPT = readFileSync('docs/superpowers/specs/2026-12-01-beta-build-script.md', 'utf8');
/** The script's S18 row for `id`: its text cell. */
const row = (id: string): string => {
  const m = SCRIPT.match(new RegExp(`^\\| ${id.replace(/\./g, '\\.')} \\| (.+) \\|$`, 'm'));
  if (!m) throw new Error(`no row ${id}`);
  return m[1];
};

describe('the tool\'s strings quote the script (roadmap rule 1)', () => {
  test('S18: the label and the board\'s code are the script\'s own; the rest were added by tools', () => {
    expect(row('gun.label')).toBe(`\`${TOOL_UI.label}\``);
    expect(row('box.board')).toBe(`\`${BOARD_LINES.box}\` (on the board, wrong)`);
    expect(row('box.key')).toBe(`\`${TOOL_UI.key.prompt}\` · verb \`${TOOL_UI.key.verb}\` (added by tools)`);
    expect(row('box.pad')).toMatch(new RegExp(`^\`${TOOL_UI.padTitle}\` · "${TOOL_UI.padHint}" \\(.*added by tools\\)$`));
    expect(row('box.wrong')).toMatch(new RegExp(`^"${TOOL_UI.wrong}" \\(.*added by tools\\)$`));
    expect(row('box.locked')).toMatch(new RegExp(`^"${TOOL_UI.locked}" \\(.*added by tools\\)$`));
    expect(row('tool.shots')).toMatch(new RegExp(`^\`${TOOL_UI.shots}\` \\(.*added by tools\\)$`));
    expect(row('tool.raise')).toBe(`\`${TOOL_UI.raise.hint}\` · touch \`${TOOL_UI.raise.touch}\` (added by tools)`);
    expect(row('tool.lower')).toBe(`\`${TOOL_UI.lower.hint}\` · touch \`${TOOL_UI.lower.touch}\` (added by tools)`);
    expect(row('tool.fire')).toBe(`\`${TOOL_UI.fire.hint}\` · touch \`${TOOL_UI.fire.touch}\` (added by tools)`);
    expect(row('tool.keys')).toMatch(new RegExp(`^\`${TOOL_UI.keys.raise}\` · \`${TOOL_UI.keys.fire}\` \\(.*added by tools\\)$`));
    expect(row('deleted.name')).toMatch(new RegExp(`^\`${TOOL_UI.blank}\` for each letter`));
  });
});

describe('the box (§10.6)', () => {
  test('LICO opens it; the board\'s MICO is wrong; anything else is wrong', () => {
    expect(BOX_CODE).toBe('LICO');
    expect(BOARD_CODE).toBe('MICO');
    expect(CODE_LENGTH).toBe(4);
    expect(keyCode('LICO')).toBe('right');
    expect(keyCode(' lico ')).toBe('right');
    expect(keyCode('MICO')).toBe('board');
    expect(keyCode('ALICO')).toBe('wrong');
    expect(keyCode('ABCD')).toBe('wrong');
    expect(keyCode('')).toBe('wrong');
  });

  test('a wrong code locks it till tomorrow; the right one empties it, with twenty shots', () => {
    const t = newTool();
    expect(boxState(t, 2)).toBe('shut');
    lockBox(t, 2);
    expect(boxState(t, 2)).toBe('locked');
    expect(boxState(t, 3)).toBe('shut');
    takeTool(t);
    expect(boxState(t, 3)).toBe('taken');
    expect(t.shots).toBe(TOOL_SHOTS);
    expect(TOOL_SHOTS).toBe(20);
  });

  test('a shot spends one; none without the tool, none past the last', () => {
    const t = newTool();
    expect(spendShot(t)).toBe(false);
    takeTool(t);
    for (let i = 0; i < TOOL_SHOTS; i++) expect(spendShot(t)).toBe(true);
    expect(t.shots).toBe(0);
    expect(spendShot(t)).toBe(false);
  });
});

describe('deletion', () => {
  test('a name deleted once; ten is Nobody Left', () => {
    const t = newTool();
    expect(deleteName(t, 'kit', 2)).toBe(true);
    expect(deleteName(t, 'kit', 3)).toBe(false);
    expect(isDeleted(t, 'kit')).toBe(true);
    expect(isDeleted(t, 'you')).toBe(false);
    const more = ['you', 'ivo', 'cass', 'oren', 'juno', 'bram', 'ewan', 'fen'] as const;
    for (const who of more) deleteName(t, who, 3);
    expect(deletedCount(t)).toBe(9);
    expect(nobodyLeft(t)).toBe(false);
    deleteName(t, 'rook', 4);
    expect(NOBODY_LEFT).toBe(10);
    expect(nobodyLeft(t)).toBe(true);
  });

  test('a person deleted leaves the roster for an empty pin and is flagged; a Husk only flagged; NPC_10 is no roster id', () => {
    const people = newPeople();
    const t = newTool();
    deleteName(t, 'kit', 2);
    deleteName(t, 'ivo', 2);
    deleteName(t, 'you', 3);
    expect(applyDeletions(people, t)).toBe(true);
    const r = rosterOf(people);
    expect(r.slots.find((s) => s.who === 'kit')).toBeUndefined();
    expect(r.slots[3]).toEqual({ who: null, since: 2 }); // Kit's slot: an empty pin, no CUT stamp
    expect(r.deleted).toEqual(['kit', 'ivo']);
    for (const who of ['kit', 'ivo', 'you'] as const) expect(hasFlag(people, deletedFlag(who))).toBe(true);
    expect(people.story.flags['deleted.remy']).toBe(3);
    // Idempotent: nothing changes again.
    expect(applyDeletions(people, t)).toBe(false);
  });

  test('a rollback\'s people block, from before a deletion, has it put back', () => {
    const people = newPeople();
    people.roster = newRoster();
    const t = newTool();
    deleteName(t, 'tamsin', 4);
    applyDeletions(people, t);
    const dawn = newPeople(); // this morning's block, before the shot
    dawn.roster = newRoster();
    expect(applyDeletions(dawn, t)).toBe(true);
    expect(rosterOf(dawn).slots.some((s) => s.who === 'tamsin')).toBe(false);
    expect(hasFlag(dawn, deletedFlag('tamsin'))).toBe(true);
  });
});

describe('the reader', () => {
  test('round trip and copy', () => {
    const t = newTool();
    takeTool(t);
    spendShot(t);
    deleteName(t, 'you', 2);
    lockBox(t, 1);
    expect(readTool(JSON.parse(JSON.stringify(t)))).toEqual(t);
    const c = copyTool(t);
    c.deleted.push({ who: 'kit', day: 3 });
    expect(t.deleted).toHaveLength(1);
  });

  test('lenient: a bad block is a new tool; bad fields take their defaults on their own', () => {
    for (const raw of [null, undefined, 3, 'tool', [], true]) expect(readTool(raw)).toEqual(newTool());
    expect(readTool({ taken: 'yes', shots: 99, deleted: 'x', locked: 0 })).toEqual(newTool());
    expect(readTool({ taken: true, shots: -4 }).shots).toBe(0);
    expect(readTool({ taken: true, shots: 7.6 }).shots).toBe(8);
    expect(readTool({ deleted: [{ who: 'nobody', day: 1 }, { who: 'kit' }, { who: 'kit', day: 2 }, { who: 'kit', day: 5 }, { who: 'you', day: 3 }] }).deleted)
      .toEqual([{ who: 'kit', day: 2 }, { who: 'you', day: 3 }]);
  });
});

describe('blank names (S18 deleted.name)', () => {
  test('a square for each letter', () => {
    expect(blankName('Kit')).toBe('□□□');
    expect(blankName('Tamsin')).toBe('□□□□□□');
  });

  test('the names shown: Remy for NPC_10, and Mara\'s old name Lena with hers', () => {
    const t = newTool();
    deleteName(t, 'you', 1);
    deleteName(t, 'mara', 1);
    deleteName(t, 'kit', 1);
    expect(deletedNames(t)).toEqual(['Remy', 'Mara', 'Lena', 'Kit']);
  });

  test('whole words, case as written; the text keeps its length, so a {del:N} still deletes what it did', () => {
    const names = ['Kit', 'Sol', 'Mara', 'Lena'];
    expect(scrubNames('Kit rang the bell in the kitchen.', names)).toBe('□□□ rang the bell in the kitchen.');
    expect(scrubNames("Kit's chalk. Solo. Sol, Mara and Lena.", names)).toBe("□□□'s chalk. Solo. □□□, □□□□ and □□□□.");
    expect(scrubNames('REMOVED  Kit. (deleted)', names)).toBe('REMOVED  □□□. (deleted)');
    const line = 'It used the delete tool.{p} On Kit.{del:4}';
    expect(scrubNames(line, names)).toHaveLength(line.length);
    expect(scrubNames('{person} likes Kit', names)).toBe('{person} likes □□□');
    expect(scrubNames('Kit', [])).toBe('Kit');
    expect(scrubNames('', names)).toBe('');
  });
});
