import { describe, expect, test } from 'vitest';
import {
  MAX_CONTACTS, MAX_FLAGS, SEEN_FLAG, applyTrust, livePeople, newPeople, readPeople, setFlag, snapshotPeople, takeContacts, type PeopleState,
} from '../../src/people/state';

// Every interaction (a talk opened, a duty done) reaches the dev log, counted or not by the once-a-day trust rule: a
// `seen.<id>` flag with the last day, and a contact queued for game/betaLog to take. The queue is never saved.

const fresh = (): PeopleState => livePeople(newPeople());

describe('interactions', () => {
  test('every talk and duty is a contact, the once-a-day rule or not', () => {
    const s = fresh();
    applyTrust(s, 'rook', 'talk', 2);
    expect(applyTrust(s, 'rook', 'talk', 2)).toBeNull(); // trust counted once
    applyTrust(s, 'pell', 'duty', 2);
    applyTrust(s, 'mara', 'meal', 2); // a meal is no interaction of its own
    applyTrust(s, 'kit', 'storyStep', 2);
    expect(takeContacts(s)).toEqual([{ npc: 'rook', day: 2, e: 'talk' }, { npc: 'rook', day: 2, e: 'talk' }, { npc: 'pell', day: 2, e: 'duty' }]);
    expect(takeContacts(s)).toEqual([]);
  });

  test('seen.<id> holds the last day the player talked to them or did their duty', () => {
    const s = fresh();
    applyTrust(s, 'rook', 'talk', 2);
    applyTrust(s, 'rook', 'talk', 5);
    applyTrust(s, 'pell', 'duty', 3);
    expect(s.story.flags[`${SEEN_FLAG}rook`]).toBe(5);
    expect(s.story.flags[`${SEEN_FLAG}pell`]).toBe(3);
    expect(s.story.flags[`${SEEN_FLAG}mara`]).toBeUndefined();
  });

  test('the queue holds the newest MAX_CONTACTS, and is never saved', () => {
    const s = fresh();
    for (let i = 0; i < MAX_CONTACTS + 5; i++) applyTrust(s, 'kit', 'talk', 1 + i);
    const q = takeContacts(s);
    expect(q).toHaveLength(MAX_CONTACTS);
    expect(q[0].day).toBe(6);
    applyTrust(s, 'kit', 'talk', 90);
    expect('contacts' in snapshotPeople(s)).toBe(false);
    expect(livePeople(snapshotPeople(s)).contacts).toEqual([]);
  });

  test('a state from before the queue still takes and gives', () => {
    const s = fresh() as Partial<PeopleState> & PeopleState;
    delete (s as Partial<PeopleState>).contacts;
    expect(takeContacts(s)).toEqual([]);
    applyTrust(s, 'rook', 'talk', 1);
    expect(takeContacts(s)).toEqual([{ npc: 'rook', day: 1, e: 'talk' }]);
  });

  test('the flag cap keeps the seen flags before the rest', () => {
    const p = newPeople();
    for (let i = 0; i < MAX_FLAGS + 10; i++) setFlag(p, `story.${i}`, 1);
    setFlag(p, `${SEEN_FLAG}rook`, 4);
    const back = readPeople(JSON.parse(JSON.stringify(p)));
    expect(back.story.flags[`${SEEN_FLAG}rook`]).toBe(4);
    expect(Object.keys(back.story.flags)).toHaveLength(MAX_FLAGS);
  });
});
