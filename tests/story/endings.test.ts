import { expect, test } from 'vitest';
import { ENDING_NOS, ENDINGS, endingDef, endingTitle, isEndingNo, KIND_LABELS, opensFrom, type EndingNo } from '../../src/story/endings';

const ONE_TO = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);
const numbersWhere = (pick: (e: (typeof ENDINGS)[number]) => boolean): number[] => ENDINGS.filter(pick).map((e) => e.n);

test('numbers 1 to 20 in order', () => {
  expect(ENDINGS.map((e) => e.n)).toEqual(ONE_TO(20));
  expect(ENDING_NOS).toEqual(ONE_TO(20));
});

test('kinds by number', () => {
  expect(numbersWhere((e) => e.kind === 'hard')).toEqual([1, 8, 13, 14, 18]);
  expect(numbersWhere((e) => e.kind === 'standard')).toEqual([2, 4, 12, 16, 17]);
  expect(numbersWhere((e) => e.kind === 'bad')).toEqual([5, 6, 9, 10, 15]);
  expect(numbersWhere((e) => e.kind === 'hidden')).toEqual([3, 7, 11, 19]);
  expect(numbersWhere((e) => e.kind === 'true')).toEqual([20]);
});

test('after by number', () => {
  expect(numbersWhere((e) => e.after === 'exit')).toEqual([1, 2, 3, 4, 8]);
  expect(numbersWhere((e) => e.after === 'final')).toEqual([5, 6, 7, 20]);
  expect(numbersWhere((e) => e.after === 'ordinary')).toEqual(ONE_TO(19).slice(8));
});

test('needs follow the unlock chains', () => {
  const chains: Partial<Record<EndingNo, number[]>> = { 5: [9], 6: [9], 7: [9, 13], 8: [7, 12], 19: [11], 20: ONE_TO(19) };
  for (const e of ENDINGS) expect([...e.needs], `ending ${e.n}`).toEqual(chains[e.n] ?? []);
});

test('needs notes', () => {
  expect(endingDef(5).needsNote).toBe('finding the false name');
  expect(endingDef(6).needsNote).toBe('finding the false name');
  expect(endingDef(8).needsNote).toBe('someone stays at the exit');
  expect(numbersWhere((e) => e.needsNote !== undefined)).toEqual([5, 6, 8]);
});

test('names', () => {
  expect(ENDINGS.map((e) => e.name)).toEqual([
    'All Together', 'Someone Missing', 'Not One Shot', 'Staying Behind', 'Alone', 'The Last Bullet', 'The Heart', 'The Maker',
    'Nobody Remembers You', 'Died in the Maze', 'Your Own Husk', 'Where the Gun Came From', 'Following a Husk Home',
    'The Top of the Wall', 'The Wrong Wall', 'Forgetting', 'The Newcomer', "The Maze's Own", 'The Twenty-First', 'Giving It Back',
  ]);
});

test('opensFrom', () => {
  expect(opensFrom(9)).toEqual([5, 6, 7, 20]);
  expect(opensFrom(11)).toEqual([19, 20]);
  expect(opensFrom(20)).toEqual([]);
});

test('isEndingNo', () => {
  expect(isEndingNo(1)).toBe(true);
  expect(isEndingNo(20)).toBe(true);
  for (const x of [0, 21, 2.5, '3', null]) expect(isEndingNo(x), String(x)).toBe(false);
});

test('endingTitle', () => {
  expect(endingTitle(10)).toBe('Ending 10 · Died in the Maze');
});

test('KIND_LABELS', () => {
  expect(KIND_LABELS).toEqual({ standard: 'Standard', hard: 'Hard', bad: 'Bad', hidden: 'Hidden', true: 'True ending' });
});

// Spec 10.2: the book says how each ending was reached, and the secret it revealed.

const sentences = (text: string): number => (text.match(/[.!?](?=\s|$)/g) ?? []).length;

test('every ending says how it was reached, in one sentence, and tells its secret, in one or two', () => {
  for (const e of ENDINGS) {
    expect(e.how, `ending ${e.n}'s how`).toMatch(/^[A-Z].*\.$/);
    expect(sentences(e.how), `ending ${e.n}'s how`).toBe(1);
    expect(e.how.length, `ending ${e.n}'s how`).toBeLessThanOrEqual(100);
    expect(e.secret, `ending ${e.n}'s secret`).toMatch(/^[A-Z].*\.$/);
    expect(sentences(e.secret), `ending ${e.n}'s secret`).toBeGreaterThanOrEqual(1);
    expect(sentences(e.secret), `ending ${e.n}'s secret`).toBeLessThanOrEqual(2);
    expect(e.secret.length, `ending ${e.n}'s secret`).toBeLessThanOrEqual(200);
  }
  // No two endings share a line.
  expect(new Set(ENDINGS.flatMap((e) => [e.how, e.secret])).size).toBe(40);
});

test('the secret is told, not named: no secret line is the table\'s heading for it', () => {
  for (const e of ENDINGS) expect(e.secret.toLowerCase(), `ending ${e.n}`).not.toBe(`${e.reveals.toLowerCase()}.`);
  // The three the review named: who you were, the whole truth, and whom the maker remembers.
  expect(endingDef(11).secret).toContain('bicycle shop');
  expect(endingDef(20).secret).toMatch(/Hollis/);
  expect(endingDef(20).secret).toMatch(/child/);
  expect(endingDef(8).secret).toMatch(/mother/);
});

test("ending 6's how line tells nothing of the act (spec 10.6: it is never shown)", () => {
  expect(endingDef(6).how).not.toMatch(/\b(gun|shot|shoot|shots|fired?|bullets?|kill|killed|yourself|died?|dead|death|trigger)\b/i);
  expect(endingDef(6).secret).not.toMatch(/\b(gun|shot|shoot|shots|fired?|bullets?|kill|killed|yourself|trigger)\b/i);
});

test("ending 9's secret says someone uses a false name, and never whose or what it is", () => {
  expect(endingDef(9).secret).toMatch(/false name/);
  for (const e of ENDINGS) {
    expect(`${e.how} ${e.secret}`, `ending ${e.n}`).not.toMatch(/\b(Mara|Lena)\b/);
  }
});

test("a reveal that says he, his, she or her names the person first: ending 12's gun is Hollis's (UI-14)", () => {
  // The card shows the reveal under the ending's name alone, and the book's secret under its how line: each must say whose.
  expect(endingDef(12).reveals).toBe("the first people brought the gun, and it is Hollis's");
  expect(endingDef(12).secret).toMatch(/^The first people brought the gun in, and it is Hollis's\. He came/);
  const WHO = /\b(?:Hollis|Sol|Oren|Mara|maker|mother)\b/;
  for (const d of ENDINGS) {
    for (const text of [d.reveals, d.secret]) {
      const at = text.search(/\b(?:he|his|him|she|her|hers)\b/i);
      if (at >= 0) expect(text.slice(0, at), `ending ${d.n}: ${text}`).toMatch(WHO);
    }
  }
});

test("ending 16's reveal says what was drunk: the root sap, on the card as in the book", () => {
  // The card shows the reveal under the name "Forgetting" alone: "it" had nothing to stand for.
  expect(endingDef(16).reveals).toBe('the happiest people in the base have drunk the root sap');
  expect(endingDef(16).secret).toMatch(/have drunk the sap/);
  // No reveal ends on a word that only its movie could explain.
  for (const d of ENDINGS) expect(d.reveals, `ending ${d.n}`).not.toMatch(/\b(?:it|them|this|that|one)$/);
});
