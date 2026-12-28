import { describe, expect, test } from 'vitest';
import { ASK_IDS, CHALK_SEEN, askOption, askedFlag, nameTold, saidFlag } from '../../src/story/askLines';
import { decorateOpening, isAskPick } from '../../src/story/castLines';
import { rescuedFlag } from '../../src/people/husks';
import { S9 } from '../../src/story/script/s9';

// Beta 15d: S9's five question lines, asked in a talk.

describe('askOption', () => {
  test("each of the five is theirs: the question, S9's answer, the flag; Mara's only from trust 70", () => {
    expect(ASK_IDS).toEqual(['mara.lena', 'pell.todo', 'hollis.camp', 'lio.drive', 'sol.leaves', 'kit.arrows']);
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

describe('what the player knows and can tell (blind play, round 7)', () => {
  const none = { cuts: [] }, cut = { cuts: [{ id: 'tamsin' as const, day: 4, how: 'rule' as const }] };

  test('Kit is asked about her chalk once the player has stood by it', () => {
    expect(askOption('kit', 0, {})).toBeNull();
    expect(askOption('kit', 0, { [CHALK_SEEN]: 3 })?.answer).toBe(S9['kit.arrows']);
  });

  test('Kit hears that the first of them is back, once', () => {
    expect(nameTold('kit', { 'learned.fen': 3 }, none)).toBeNull();
    const o = nameTold('kit', { 'learned.fen': 3, [rescuedFlag('fen')]: 4 }, none)!;
    expect([o.text, o.answer]).toEqual(['Fen is back.', S9['kit.back']]);
    expect(nameTold('kit', { [rescuedFlag('fen')]: 4, [o.flag]: 4 }, none)).toBeNull();
  });

  test('Rook says a missing name once: whoever was cut, then a name learned; never one who is home, or to anyone else', () => {
    const flags = { 'learned.fen': 3 };
    expect(nameTold('rook', flags, cut)?.text).toBe('There was somebody called Tamsin.');
    const next = nameTold('rook', { ...flags, [saidFlag('tamsin')]: 5 }, cut)!;
    expect(next.answer).toBe("Fen? I don't know that one. I should. …Fen. There, said aloud, once. We keep the place.");
    expect(nameTold('rook', { ...flags, [saidFlag('tamsin')]: 5, [next.flag]: 5 }, cut)).toBeNull();
    expect(nameTold('rook', { ...flags, [rescuedFlag('fen')]: 4 }, none)).toBeNull();
    expect(nameTold('mara', flags, cut)).toBeNull();
  });
});
