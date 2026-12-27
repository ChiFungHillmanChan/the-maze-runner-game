import { expect, test } from 'vitest';
import { S2 } from '../../src/story/script/s2';
import { LUNCH_CLOSERS, LUNCH_OPENERS, LUNCH_REACTIONS } from '../../src/story/script/s3';
import { BUILD_CALLS, DUSK_OPENERS, DUSK_REACTIONS, EDIT_REMARKS, NIGHT_LINES } from '../../src/story/script/s4';
import { CAUGHT_DUSK, CAUGHT_LINES, CAUGHT_TWICE, NEXT_LINE, REPEAT_LINES } from '../../src/story/script/s6';
import { META_LINES } from '../../src/story/script/s16';
import {
  CAPTION_COLS, CAPTION_ROWS, CHAR_MS, COMMA_MS, DEL_MS, ELLIPSIS_MS, P2_MS, PAGE_MIN_MS, P_MS, captionPages, fillMarks, finalText, keysBetween, planLine, typedAt, wrapCaption,
} from '../../src/story/typer';

// The dev's typing (§17.1, S1's markup): characters at about 28 a second, pauses, deletions, fills.

test('a plain line types a character every CHAR_MS, the first at once', () => {
  const p = planLine('Bot.');
  expect(p.steps.map((s) => [Math.round(s.at), s.text])).toEqual([[0, 'B'], [36, 'Bo'], [71, 'Bot'], [107, 'Bot.']]);
  expect(p.length).toBeCloseTo(3 * CHAR_MS);
  expect(p.final).toBe('Bot.');
  expect(1000 / CHAR_MS).toBe(28);
});

test('pauses: "…" 300 ms, a comma 150, {p} 600, {p2} 1200; a pause shows nothing new', () => {
  const ell = planLine('…OK');
  expect(ell.steps[1]!.at).toBeCloseTo(CHAR_MS + ELLIPSIS_MS);
  const comma = planLine('a,b');
  expect(comma.steps[2]!.at - comma.steps[1]!.at).toBeCloseTo(CHAR_MS + COMMA_MS);
  const p = planLine('A.{p} B');
  expect(p.steps.map((s) => s.text)).toEqual(['A', 'A.', 'A. ', 'A. B']);
  expect(p.steps[2]!.at - p.steps[1]!.at).toBeCloseTo(CHAR_MS + P_MS);
  const p2 = planLine('A{p2}B');
  expect(p2.steps[1]!.at - p2.steps[0]!.at).toBeCloseTo(CHAR_MS + P2_MS);
  expect([P_MS, P2_MS, ELLIPSIS_MS, DEL_MS]).toEqual([600, 1200, 300, 40]);
});

test('{del:N} types the last N characters away, one every DEL_MS, then typing goes on', () => {
  const p = planLine('The bot is bro{del:3}…odd.');
  expect(p.final).toBe('The bot is …odd.');
  const backs = p.steps.filter((s) => s.key === 'back');
  expect(backs.map((s) => s.text)).toEqual(['The bot is br', 'The bot is b', 'The bot is ']);
  expect(backs[1]!.at - backs[0]!.at).toBeCloseTo(DEL_MS);
  expect(planLine('ab{del:9}c').final).toBe('c'); // never past the start
});

test('fills are typed as text; a mark with no fill stays as written', () => {
  expect(finalText('It talked to {person} {n} times.', { person: 'Kit', n: 12 })).toBe('It talked to Kit 12 times.');
  expect(finalText('{husk}. Twice now.', {})).toBe('{husk}. Twice now.');
  expect(fillMarks('It talked to {person} {n} times.{p} {person}')).toEqual(['person', 'n']);
  expect(fillMarks('…OK.{p} Bot, get up.{del:2}')).toEqual([]);
});

test('typedAt reads the plan by the milliseconds since the line began; keysBetween gives the clicks of a frame', () => {
  const p = planLine('Hi you');
  expect(typedAt(p, -1)).toEqual({ text: '', done: false });
  expect(typedAt(p, 0)).toEqual({ text: 'H', done: false });
  expect(typedAt(p, CHAR_MS * 2.5)).toEqual({ text: 'Hi ', done: false });
  expect(typedAt(p, p.length)).toEqual({ text: 'Hi you', done: true });
  expect(typedAt(planLine(''), 0)).toEqual({ text: '', done: true });
  expect(keysBetween(p, -1, 0)).toEqual(['key']);
  expect(keysBetween(p, 0, CHAR_MS * 3)).toEqual(['key', 'space', 'key']);
  expect(keysBetween(planLine('ab{del:1}'), -1, 1e9)).toEqual(['key', 'key', 'back']);
});

test('wrapCaption breaks at spaces within the columns', () => {
  expect(wrapCaption('a b c', 3)).toEqual(['a b', 'c']);
  expect(wrapCaption('', 3)).toEqual(['']);
  expect(wrapCaption('abcdef gh', 3)).toEqual(['abcdef', 'gh']);
});

test('every dev line of S2, S3, S4, S6 and S16, filled with long names, reads in two caption lines of 56', () => {
  const fills = { person: 'Tamsin', husk: 'NPC_10', n: 99, zone: 'Ashen Reach', day: 7 };
  const all: string[] = [
    ...Object.values(S2).filter((t) => !t.startsWith('Test #')),
    ...Object.values(LUNCH_OPENERS).flat(), ...Object.values(LUNCH_CLOSERS).flat(), ...Object.values(LUNCH_REACTIONS).flatMap((r) => Object.values(r)),
    ...Object.values(DUSK_OPENERS).flat(), ...Object.values(BUILD_CALLS).flat(), ...Object.values(DUSK_REACTIONS).flatMap((r) => Object.values(r)),
    ...EDIT_REMARKS, ...Object.values(NIGHT_LINES),
    ...Object.values(NEXT_LINE).map((t) => t!), ...Object.values(REPEAT_LINES).flat(), ...Object.values(CAUGHT_LINES).flat(), ...CAUGHT_DUSK, CAUGHT_TWICE,
    ...Object.values(META_LINES).flatMap((r) => Object.values(r)),
  ];
  expect(all.length).toBeGreaterThan(250);
  for (const line of all) {
    const text = finalText(line, fills);
    expect(text, line).not.toMatch(/\{(p2?|del:\d+)\}/);
    expect(wrapCaption(text, CAPTION_COLS).length, text).toBeLessThanOrEqual(CAPTION_ROWS);
  }
});

// Caption pages (owner 2026-12-05, the storybook rewrite): `{next}` ends a page; after its reading time the caption
// clears and the next page types. The line reads, and is voiced, as all its pages in order.
test('{next}: the first page types, is read, then clears; the second types from blank', () => {
  const plan = planLine('Ab.{next}Cd.');
  const cleared = plan.steps.findIndex((s) => s.text === '');
  expect(cleared).toBeGreaterThan(0);
  expect(plan.steps[cleared - 1]!.text).toBe('Ab.');
  expect(plan.steps[cleared]!.at - plan.steps[cleared - 1]!.at).toBeGreaterThanOrEqual(PAGE_MIN_MS);
  expect(plan.steps.at(-1)!.text).toBe('Cd.');
  expect(plan.final).toBe('Ab. Cd.');
  expect(plan.last).toBe('Cd.');
});

test('captionPages: each page as it reads, fills in; a line with no {next} is one page', () => {
  expect(captionPages('Hi {person}.{p}{next}Bye.', { person: 'Mara' })).toEqual(['Hi Mara.', 'Bye.']);
  expect(captionPages('One.')).toEqual(['One.']);
  expect(fillMarks('A {person}.{next}B.')).toEqual(['person']);
  expect(finalText('A.{next}B.')).toBe('A. B.');
});
