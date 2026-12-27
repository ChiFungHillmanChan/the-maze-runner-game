import { expect, test } from 'vitest';
import { BASE_PROPS, toWorld } from '../../src/core/baseLayout';
import { CAST, npcDef, type NpcId } from '../../src/people/cast';
import type { DutyId } from '../../src/people/duties';
import {
  DUTY_BOARD_FACE, RUNNER_BOARD, STANDING_NOTICES, boardText, dutyBoardWords, dutyLabel, noticeLine, type DutyBoardWords,
} from '../../src/people/dutyBoard';
import { ROSTER_START, UNNAMED_ACTORS, arrive, deleteFromRoster, dropFromRoster, fillUnnamed, rosterOf, waitReserve } from '../../src/people/roster';
import { newPeople } from '../../src/people/state';
import { appendEntry, entryAt, newDev, type DevSave } from '../../src/story/devlog';
import { dutyBoardView, paintedRoster, paintedToday } from '../../src/story/dutyBoard';
import { NOTES } from '../../src/story/script/s8';
import { TODO_EXTRA, TODO_LINES } from '../../src/story/script/s18';

// The duty board's words, worded once: the board, its toast and the reading panel all read them from here. In the beta
// the painted board is the dev's board (beta spec §5, §17.4): today's TODO and the roster, as the mission board's
// Today and Roster tabs word them, and never main's duty list, whose leads are cut characters the player has to find.

const THE_TEN = ['Rook', 'Mara', 'Pell', 'Kit', 'Hollis', 'Lio', 'Tamsin', 'Sol', 'Dace', 'Tove'];
/** The cut characters asleep in `_cut/` at the start: the pool's unnamed actors, none of them in the base. */
const CUT_NAMES = UNNAMED_ACTORS.filter((id) => !ROSTER_START.includes(id)).map((id) => npcDef(id).name);
/** Every line the board paints. */
const allLines = (w: DutyBoardWords): string[] => [...w.notice, ...w.roster, ...w.standing.flat()];
/** The painted board of a run's `dev` and `people` on `day`, as game/duties tells it. */
const painted = (dev: DevSave, people = newPeople(), day = 1, idles = 0): DutyBoardWords =>
  dutyBoardWords(day, paintedToday(dev, day, idles), paintedRoster(people, day));

test("today's notice: the day, then today's lines", () => {
  expect(dutyBoardWords(7, ['One.', 'Two.'], []).notice).toEqual(['Day 7.', 'One.', 'Two.']);
  expect(dutyBoardWords(3, [], []).notice).toEqual(['Day 3.']);
  expect(dutyBoardWords(3, [], THE_TEN).roster).toEqual(THE_TEN);
});

test("day 1's painted board: the day's TODO as the Today tab has it, and the ten by name", () => {
  const w = painted(newDev());
  expect(w.notice).toEqual(['Day 1.', 'Say hello to Rook, Kit and Dace. (dialogue test)', 'Be back in your room by 18:00.']);
  expect(w.roster).toEqual(THE_TEN);
  expect(w.roster).toEqual(ROSTER_START.map((id) => npcDef(id).name));
});

test("no cut character's name is painted on day 1, nor on any day of the test with nobody cut", () => {
  expect(CUT_NAMES).toEqual(expect.arrayContaining(['Bram', 'Juno', 'Ewan', 'Fen']));
  expect(CUT_NAMES).toHaveLength(9);
  for (let day = 1; day <= 8; day++) {
    const text = allLines(painted(newDev(), newPeople(), day)).join('\n');
    for (const name of CUT_NAMES) expect(text, `day ${day}: ${name}`).not.toMatch(new RegExp(`\\b${name}\\b`, 'i'));
  }
});

test("today's lines are the Today tab's: today's card, the extras, the dev's note once they know", () => {
  const dev = newDev();
  expect(paintedToday(dev, 2)).toEqual([TODO_LINES[2][0], TODO_LINES[3][0]]);
  expect(paintedToday(dev, 6)).toEqual(['Cut one character on the roster. (testing the remove feature)']);
  expect(paintedToday(dev, 3, 3)).toEqual([TODO_LINES[2][1], TODO_EXTRA.getup]); // the third No Response
  // On a day with no TODO of its own, the latest card the tab still pins, under its head; then nothing.
  expect(paintedToday(dev, 9)).toEqual(['TODO · day 7', TODO_LINES[7][0]]);
  expect(paintedToday(dev, 10)).toEqual([]);
  // The tab's own words, on each day: its top card's lines, or its note.
  const view = (d: number) => dutyBoardView({ dev, people: newPeople(), day: d, now: 0, today: null, tonight: null, nameOf: (id) => npcDef(id).name });
  for (const d of [1, 2, 5, 7]) expect(paintedToday(dev, d)).toEqual(view(d).todo.cards[0].lines.map((l) => l.text));
  // Once the dev knows (Humanity 16 on day 3, as tests/story/todos has it), their note instead, and nothing required.
  for (let i = 0; i < 8; i++) appendEntry(dev, entryAt(dev, { day: i < 4 ? 1 : 3, phase: 'day', t: 10 + i }, 'callright', `husk${i}`));
  expect(paintedToday(dev, 3)).toEqual([NOTES.first]);
  expect(paintedToday(dev, 4)).toEqual([NOTES[4]]);
  expect(view(4).todo.note).toBe(NOTES[4]);
});

test("the roster is the Roster tab's ten: a cut's stamp, the unnamed, an arrival, a deletion's blank", () => {
  const people = newPeople(), r = rosterOf(people);
  const names = (day: number) => dutyBoardView({ dev: newDev(), people, day, now: 0, today: null, tonight: null, nameOf: (id) => npcDef(id).name })
    .roster.cards.map((c) => c.name);
  dropFromRoster(people, 'kit', 3, 'rule'); // the 21:00 build cuts Kit
  expect(paintedRoster(people, 3)[3]).toBe('CUT · day 3');
  fillUnnamed(r, 4); // and the unnamed character comes at dawn
  expect(paintedRoster(people, 4)[3]).toBe('Unnamed, CUT · day 3');
  expect(names(4)[3]).toBe('Unnamed');
  arrive(r, 'bram', 5); // brought back: Bram takes the unnamed slot, by name, and the stamp goes
  const full = paintedRoster(people, 5);
  expect(full[3]).toBe('Bram');
  // A full roster's newcomer waits, then sits with the reserves: off the ten, so nothing painted changes.
  expect(arrive(r, 'juno', 5)).toBe('full');
  expect(paintedRoster(people, 5)).toEqual(full);
  waitReserve(r);
  expect(paintedRoster(people, 5)).toEqual(full);
  deleteFromRoster(r, 'sol', 6); // an empty pin
  const lines = paintedRoster(people, 6);
  expect(lines[7]).toBe('');
  expect(lines).toHaveLength(10);
  // Every slot's line starts with the tab's name for it.
  lines.forEach((l, i) => expect(l.startsWith(names(6)[i] ?? '')).toBe(true));
});

test('the standing notices: short, signed by people of the cast', () => {
  expect(STANDING_NOTICES.length).toBeGreaterThanOrEqual(2);
  expect(STANDING_NOTICES.length).toBeLessThanOrEqual(3);
  const standing = dutyBoardWords(1, [], []).standing;
  STANDING_NOTICES.forEach((n, i) => {
    const words = [...n.lines, npcDef(n.by).name].join(' ').match(/[A-Za-z']+/g) ?? [];
    expect(words.length).toBeLessThanOrEqual(12);
    expect(() => npcDef(n.by)).not.toThrow();
    expect(standing[i]).toEqual([...n.lines, '— ' + npcDef(n.by).name]);
  });
});

test("the mission board's Today line (E at the board) names the duty and its person in the base", () => {
  expect(noticeLine('farmer', false)).toBe('Today: Farming with Sol.');
  expect(noticeLine('cook', false)).toBe('Today: Cooking with Tamsin.');
  expect(noticeLine('healer', false)).toBe('Today: Healing with Mara.');
  expect(noticeLine('builder', false)).toBe('Today: Building with Hollis.');
  expect(noticeLine(null, false)).toBe('No duty today.');
  expect(noticeLine('cook', true)).toBe(RUNNER_BOARD);
});

test('no duty line names anyone outside the ten the base starts with', () => {
  const ten = new Set(ROSTER_START.map((id) => npcDef(id).name));
  const others = CAST.filter((d) => !ROSTER_START.includes(d.id)).map((d) => d.name);
  const ALL: readonly DutyId[] = ['farmer', 'woodcutter', 'cook', 'healer', 'builder', 'herder'];
  for (const d of ALL) {
    for (const line of [dutyLabel(d), boardText(d), noticeLine(d, false), `Duty: ${dutyLabel(d)}`]) {
      for (const name of others) expect(line, `${d}: ${line}`).not.toMatch(new RegExp(`\\b${name}\\b`));
      const named = / with (\w+)/.exec(line)?.[1];
      if (named !== undefined) expect(ten.has(named), `${d}: ${line}`).toBe(true);
    }
  }
  // Woodcutting and herding have nobody (Bram and Fen were cut): the work alone.
  expect(dutyLabel('woodcutter')).toBe('Woodcutting');
  expect(dutyLabel('herder')).toBe('Herding');
});

test("a duty whose person is not in the base (cut from the roster) names the work alone", () => {
  const solOut = (id: NpcId): boolean => id !== 'sol';
  expect(dutyLabel('farmer', solOut)).toBe('Farming');
  expect(boardText('farmer', solOut)).toBe('Today: Farming.');
  expect(noticeLine('farmer', false, solOut)).toBe('Today: Farming.');
  expect(dutyLabel('cook', solOut)).toBe('Cooking with Tamsin');
});

test("E answers at the board's face", () => {
  const board = BASE_PROPS.find((p) => p.id === 'dutyBoard')!;
  expect(DUTY_BOARD_FACE).toEqual(toWorld(board, 0, 0.15));
});
