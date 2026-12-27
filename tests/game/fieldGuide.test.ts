import { expect, test } from 'vitest';
import { newDev } from '../../src/story/devlog';
import { applyTrust, livePeople, newPeople, setFlag } from '../../src/people/state';
import { arrive, rosterOf, waitReserve } from '../../src/people/roster';
import { rescuedFlag } from '../../src/people/husks';
import { learnedFlag } from '../../src/story/huskNames';
import { strikeFlag } from '../../src/story/castLines';
import { fieldReport, nextLesson, vaultApproach } from '../../src/game/fieldGuide';
import { cellCenter, edgeCells } from '../../src/core/grid';
import { createWorld } from '../../src/core/world';

const day = { day: 3, phase: 'day', t: 60 } as const;
test('names, followers and a seat awaiting a decision are not yet a rescue, reserves count', () => {
  const people = livePeople(newPeople()), roster = rosterOf(people), dev = newDev();
  const report = () => fieldReport(people, dev, day, ['ivo'], false);
  setFlag(people, learnedFlag('ivo'), 1);
  expect(report().beds[0]).toMatchObject({ name: 'Ivo', state: 'following' });
  expect(report().beds[1].name).toBeNull();
  expect(report().known).toBe(1);
  setFlag(people, rescuedFlag('you'), 2);
  arrive(roster, 'remy', 2);
  expect(report().beds[9].state).toBe('waiting');
  expect(report().safe).toBe(0);
  waitReserve(roster);
  expect(report().beds[9].state).toBe('safe');
  expect(report().safe).toBe(1);
});
test('trust activities reset daily, strike support is the actual invitation rather than trust alone', () => {
  const people = livePeople(newPeople()), dev = newDev(15);
  applyTrust(people, 'mara', 'meal', 3);
  people.trust.mara = 70;
  const first = fieldReport(people, dev, day, [], false);
  expect(first.humanity).toBeNull();
  expect(first.stage).toBe('k');
  expect(first.contacts.mara).toMatchObject({ meal: true, trust: 70, eligible: true });
  expect(first.supporters).toBe(0);
  setFlag(people, strikeFlag('mara'), 3);
  expect(fieldReport(people, dev, day, [], true)).toMatchObject({ supporters: 1, humanity: 15 });
  const next = fieldReport(people, dev, { ...day, day: 4 }, [], true);
  expect(next.supporters).toBe(0);
  expect(next.contacts.mara.meal).toBe(false);
});
test('onboarding follows observed actions, yields at the bell and is optional on a replay', () => {
  const state = { day: 1, replay: false, inside: true, talked: false, listed: false, board: false, journal: false, lift: false, gate: false, urgent: false };
  expect(nextLesson(state)).toBe('leave');
  expect(nextLesson({ ...state, inside: false })).toBe('rook');
  expect(nextLesson({ ...state, inside: false, talked: true })).toBeNull(); // the day's own list, on the card
  expect(nextLesson({ ...state, inside: false, talked: true, listed: true })).toBe('board');
  expect(nextLesson({ ...state, inside: false, talked: true, listed: true, board: true })).toBe('journal');
  expect(nextLesson({ ...state, replay: true })).toBeNull();
  expect(nextLesson({ ...state, urgent: true })).toBeNull();
  expect(nextLesson({ ...state, day: 2 })).toBeNull();
});
test('day 5 ends navigation outside the farther vault, even when the door is shut', () => {
  const w = createWorld(1234);
  const far = w.vaults[1];
  expect(vaultApproach(w)).toEqual(cellCenter(edgeCells(far.door).find(c => c !== far.cell)!));
});
