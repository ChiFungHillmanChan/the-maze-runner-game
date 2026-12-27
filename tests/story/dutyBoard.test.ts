import { describe, expect, test } from 'vitest';
import { npcDef, type NpcId } from '../../src/people/cast';
import { ROSTER_START, dropFromRoster, fillUnnamed, rosterOf } from '../../src/people/roster';
import { newPeople, setFlag } from '../../src/people/state';
import { absOf, appendEntry, buildTime, entryAt, newDev } from '../../src/story/devlog';
import { CUT_DAY, EMPTY_DUTY_BOARD, OLD_SLIP, cutOpen, dutyBoardView, paintedRoster, rosterCards } from '../../src/story/dutyBoard';
import { S17 } from '../../src/story/script/s17';

// Beta stage 04 (cast), task 11: the duty board as data (story/dutyBoard).

const nameOf = (id: NpcId): string => npcDef(id).name;

describe('the duty board', () => {
  test('four tags; the TODO cards with their heads; the duty and Chart House lines kept', () => {
    const v = dutyBoardView({ dev: newDev(), people: newPeople(), day: 1, now: absOf(1, 10), today: 'Today: x.', tonight: 'Night: y.', nameOf });
    expect(v.tabs.map((t) => [t.id, t.label])).toEqual([['today', 'Today'], ['notes', 'Patch notes'], ['roster', 'Roster'], ['message', 'Message']]);
    expect(v.todo.cards.map((c) => c.head)).toEqual(['TODO · day 1']);
    expect([v.today, v.tonight, v.question]).toEqual(['Today: x.', 'Night: y.', null]);
    expect([v.scrap, EMPTY_DUTY_BOARD.scrap]).toEqual(['Box code: MICO', null]); // beta stage 10: the board's code, wrong
    expect(v.message.slips).toHaveLength(5);
    expect(EMPTY_DUTY_BOARD.tabs).toHaveLength(4);
  });

  test('a cut is open on day 6 until one is made there, or while someone waits', () => {
    const p = newPeople(), r = rosterOf(p);
    expect(cutOpen(r, 5)).toBe(false);
    expect(cutOpen(r, CUT_DAY)).toBe(true);
    dropFromRoster(p, 'kit', 6, 'board', absOf(6, 50));
    expect(cutOpen(r, CUT_DAY)).toBe(false);
    r.waiting = 'juno';
    expect(cutOpen(r, 5)).toBe(true);
  });

  test("the roster's cards: people with their duty, the unnamed grey and stamped, Tove pending, a deleted pin empty", () => {
    const p = newPeople();
    dropFromRoster(p, 'kit', 3, 'rule', buildTime(3, 1));
    fillUnnamed(rosterOf(p), 4);
    rosterOf(p).slots[5] = { who: null, since: 4 };
    const cards = rosterCards(p, 4, nameOf);
    expect(cards[0]).toEqual({ slot: 0, id: 'rook', kind: 'person', name: 'Rook', job: npcDef('rook').dutyLabel, stamp: null, cuttable: false });
    expect(cards[3]).toMatchObject({ kind: 'unnamed', name: 'Unnamed', stamp: 'CUT · day 3' });
    expect(cards[5]).toMatchObject({ kind: 'empty', name: null, stamp: null });
    expect(cards[9]).toMatchObject({ id: 'tove', kind: 'pending' });
    setFlag(p, 'came.tove', 2);
    expect(rosterCards(p, 6, nameOf)[9]).toMatchObject({ kind: 'person', cuttable: true });
  });

  test("from 18:00 the card of whom tonight's build cuts is stamped, on the tab and on the painted board", () => {
    const d = newDev(), p = newPeople();
    for (const day of [2, 3]) for (const id of ROSTER_START) if (id !== 'kit') appendEntry(d, entryAt(d, { day, phase: 'day', t: 100 }, 'talk', id));
    const kit = (now: number) => dutyBoardView({ dev: d, people: p, day: 3, now, today: null, tonight: null, nameOf }).roster.cards[3];
    expect(kit(absOf(3, 500))).toMatchObject({ name: 'Kit', stamp: null });
    expect(kit(absOf(3, 600))).toMatchObject({ name: 'Kit', kind: 'person', stamp: 'CUT · day 3' });
    expect(paintedRoster(p, 3, 'kit')[3]).toBe('Kit, CUT · day 3');
  });

  test("day 1's board: the old patch notes slip beside the TODO, REMOVED  9 characters. (§16.4, S17 patch.first_old; beta 15a)", () => {
    const v = dutyBoardView({ dev: newDev(), people: newPeople(), day: 1, now: absOf(1, 330), today: null, tonight: null, nameOf });
    expect(v.notes).toEqual([{ header: 'Patch 0.0.1', lines: [{ text: S17['patch.first_old'], mine: false }] }]);
    expect(OLD_SLIP).toEqual(v.notes[0]);
  });

  test('the notes newest first; the question on night 6 once the dev knows, until pinned', () => {
    const d = newDev(), p = newPeople();
    for (let i = 0; i < 8; i++) appendEntry(d, entryAt(d, { day: 5, phase: 'day', t: i }, 'callright', `h${i}`));
    d.notes.push({ day: 5, build: 1, lines: [] }, { day: 5, build: 2, lines: [] });
    const at = (now: number) => dutyBoardView({ dev: d, people: p, day: 6, now, today: null, tonight: null, nameOf });
    expect(at(absOf(6, 0)).notes.map((n) => n.header)).toEqual(['Patch 0.5.2', 'Patch 0.5.1', OLD_SLIP.header]);
    expect(at(absOf(6, 0)).question).toBeNull();
    expect(at(buildTime(6, 1)).question?.ask).toBe('What do you want?');
    setFlag(p, 'n6.white', 6);
    expect(at(buildTime(6, 1)).question).toBeNull();
  });
});

// Beta 15e: Remy (NPC_10) restored to a slot: his card says "Remy", with no duty, and is never cut.
test("Remy's card: his name, no duty, never cuttable; his name on the reserves strip and the wait's banner", () => {
  const p = newPeople(), r = rosterOf(p);
  r.slots[4] = { who: 'remy', since: 3 };
  expect(rosterCards(p, CUT_DAY, nameOf)[4]).toEqual({ slot: 4, id: null, kind: 'person', name: 'Remy', job: null, stamp: null, cuttable: false });
  r.slots[4] = { who: 'hollis', since: 1 };
  r.reserves.push('remy');
  r.waiting = 'remy';
  const view = dutyBoardView({ dev: newDev(), people: p, day: 4, now: absOf(4, 10), today: null, tonight: null, nameOf });
  expect([view.roster.reserves, view.roster.waiting]).toEqual([['Remy'], 'Remy']);
});
