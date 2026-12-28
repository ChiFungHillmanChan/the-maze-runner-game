import { describe, expect, test } from 'vitest';
import { ASK_IDS, askOption, askedFlag } from '../../src/story/askLines';
import { decorateOpening, isAskPick } from '../../src/story/castLines';
import { S9 } from '../../src/story/script/s9';

// Beta 15d: S9's five question lines, asked in a talk.

describe('askOption', () => {
  test("each of the five is theirs: the question, S9's answer, the flag; Mara's only from trust 70", () => {
    expect(ASK_IDS).toEqual(['mara.lena', 'pell.todo', 'hollis.camp', 'lio.drive', 'sol.leaves']);
    expect(askOption('pell', 0, {})).toEqual({ id: 'pell.todo', text: "Where's the exit?", answer: S9['pell.todo'], flag: 'asked.pell' });
    expect(askOption('hollis', 0, {})?.answer).toBe("There's an old camp by the Duskmere wall. Older than us. There's a list of names there.");
    expect(askOption('lio', 0, {})).toBeNull(); // nothing to drive until she is mended
    expect(askOption('lio', 0, { 'm.truck': 4 })?.text).toBe('Can you teach me to drive?');
    expect(askOption('sol', 0, {})?.answer).toBe(S9['sol.leaves']);
    expect(askOption('mara', 69, {})).toBeNull();
    expect(askOption('mara', 70, {})?.answer).toBe(S9['mara.lena']);
    expect(askOption('rook', 100, {})).toBeNull();
  });

  test('asked once, gone for the run', () => {
    expect(askOption('pell', 0, { [askedFlag('pell.todo')]: 3 })).toBeNull();
  });

  test("the option sits after the name option, at index -4, while there is room", () => {
    const view = { npc: 'pell' as const, node: 'n', lines: ['Hm.'], replies: [{ text: 'a', index: 0 }] };
    const v = decorateOpening(view, null, false, null, "Where's the exit?");
    expect(v.replies).toEqual([{ text: 'a', index: 0 }, { text: "Where's the exit?", index: -4 }]);
    expect(isAskPick(v, 1)).toBe(true);
    const full = { ...view, replies: [0, 1, 2, 3].map((index) => ({ text: `${index}`, index })) };
    expect(decorateOpening(full, null, false, null, 'x')).toBe(full);
  });
});
