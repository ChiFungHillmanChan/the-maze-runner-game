import { describe, expect, test } from 'vitest';
import { CAST, type NpcId } from '../../src/people/cast';
import {
  ROSTER_CAP, ROSTER_START, UNNAMED_ACTORS, arrive, copyRoster, cutFor, deleteFromRoster, dropFromRoster, fillUnnamed, freeSlot, newRoster,
  onRoster, presence, readRoster, rosterOf, rosterPeople, slotOf, unnamedActors, unnamedSlotOf, waitReserve, REMY, poolOnly, remyPlace,
} from '../../src/people/roster';
import { newPeople, readPeople, type PeopleSave } from '../../src/people/state';

// Beta stage 04 (cast), task 3: the board's roster of ten over the pool of nineteen (beta spec §7.5).

const people = (): PeopleSave => newPeople();

describe('the start', () => {
  test('ten slots: the ten of §7.5 in order, Tove last; nobody in reserve or waiting', () => {
    const r = newRoster();
    expect(r.slots).toHaveLength(ROSTER_CAP);
    expect(rosterPeople(r)).toEqual(['rook', 'mara', 'pell', 'kit', 'hollis', 'lio', 'tamsin', 'sol', 'dace', 'tove']);
    expect([r.reserves, r.cuts, r.deleted, r.waiting]).toEqual([[], [], [], null]);
  });

  test('the nine not on it are the nine cut before the test, and they play the unnamed character', () => {
    const off = CAST.map((c) => c.id).filter((id) => !ROSTER_START.includes(id));
    expect([...off].sort()).toEqual([...UNNAMED_ACTORS].sort());
  });

  test('a New Game\'s people block holds it, and a copy is its own', () => {
    const s = people();
    expect(s.roster).toEqual(newRoster());
    const c = copyRoster(s.roster!);
    c.slots[0].who = null;
    expect(s.roster!.slots[0].who).toBe('rook');
  });
});

describe('presence', () => {
  test('a slot holder follows the old rules; the nine are out; a reserve is in', () => {
    const r = newRoster();
    expect(presence(r, 'rook', 1)).toBe('routine');
    expect(presence(r, 'tove', 1)).toBe('routine'); // her coming (came.tove) still decides
    for (const id of UNNAMED_ACTORS) expect(presence(r, id, 1), id).toBe('out');
    r.reserves.push('juno');
    expect(presence(r, 'juno', 1)).toBe('in');
  });

  test('the unnamed character is played by the first free actor, from the morning it came', () => {
    const s = people(), r = rosterOf(s);
    dropFromRoster(s, 'pell', 3, 'rule');
    expect(presence(r, 'pell', 3)).toBe('out'); // gone from the moment of the cut
    expect(unnamedActors(r).size).toBe(0); // nobody until the morning
    expect(fillUnnamed(r, 4)).toBe(1);
    expect([...unnamedActors(r)]).toEqual([[2, 'arlo']]);
    expect(unnamedSlotOf(r, 'arlo')).toBe(2);
    expect(presence(r, 'arlo', 3)).toBe('out');
    expect(presence(r, 'arlo', 4)).toBe('in');
  });

  test('an actor brought back as themselves hands the part to the next free one', () => {
    const s = people(), r = rosterOf(s);
    dropFromRoster(s, 'pell', 3, 'rule');
    dropFromRoster(s, 'kit', 4, 'board');
    fillUnnamed(r, 5);
    expect([...unnamedActors(r).values()]).toEqual(['arlo', 'wren']);
    r.reserves.push('arlo');
    expect([...unnamedActors(r).values()]).toEqual(['wren', 'fen']);
  });
});

describe('cuts and arrivals', () => {
  test('a cut empties the slot with the stamp, is kept, and sets dropped.<id>; only someone in a slot can be cut', () => {
    const s = people(), r = rosterOf(s);
    expect(dropFromRoster(s, 'kit', 3, 'rule')).toBe(true);
    expect(r.slots[3]).toEqual({ who: null, since: 3, cut: { id: 'kit', day: 3 } });
    expect(r.cuts).toEqual([{ id: 'kit', day: 3, how: 'rule' }]);
    expect(s.story.flags['dropped.kit']).toBe(3);
    expect(onRoster(r, 'kit')).toBe(false);
    expect(dropFromRoster(s, 'kit', 4, 'rule')).toBe(false);
    expect(dropFromRoster(s, 'ivo', 4, 'rule')).toBe(false);
  });

  test('the morning after, the unnamed character takes the slot under the stamp', () => {
    const s = people(), r = rosterOf(s);
    dropFromRoster(s, 'kit', 3, 'rule');
    fillUnnamed(r, 4);
    expect(r.slots[3]).toEqual({ who: 'unnamed', since: 4, cut: { id: 'kit', day: 3 } });
    expect(fillUnnamed(r, 5)).toBe(0);
  });

  test('someone back takes the unnamed slot first, then an empty one; a full roster makes them wait', () => {
    const s = people(), r = rosterOf(s);
    expect(freeSlot(r)).toBe(-1);
    expect(arrive(r, 'juno', 4)).toBe('full');
    expect(r.waiting).toBe('juno');
    waitReserve(r);
    expect([r.reserves, r.waiting]).toEqual([['juno'], null]);
    dropFromRoster(s, 'pell', 4, 'rule');
    dropFromRoster(s, 'sol', 4, 'rule');
    fillUnnamed(r, 5);
    deleteFromRoster(r, 'rook', 5);
    expect(arrive(r, 'bram', 5)).toBe('slot');
    expect(slotOf(r, 'bram')).toBe(2); // the first unnamed slot
    expect(arrive(r, 'ivo', 5)).toBe('slot');
    expect(slotOf(r, 'ivo')).toBe(7); // the next unnamed one
    expect(arrive(r, 'cass', 5)).toBe('slot');
    expect(slotOf(r, 'cass')).toBe(0); // then the empty pin
    expect(arrive(r, 'cass', 6)).toBe('slot'); // already in: nothing
    expect(r.deleted).toEqual(['rook']);
  });

  test('two back in one ride with the roster full: the first waits for Cut… or Wait, the next sits with the reserves (none lost)', () => {
    const s = people(), r = rosterOf(s);
    expect(arrive(r, 'juno', 4)).toBe('full');
    expect(arrive(r, 'bram', 4)).toBe('full');
    expect([r.waiting, r.reserves]).toEqual(['juno', ['bram']]);
    expect(arrive(r, 'bram', 4)).toBe('slot'); // already back: nothing
    waitReserve(r);
    expect([r.waiting, r.reserves]).toEqual([null, ['bram', 'juno']]);
  });

  test('Cut… for the one waiting: the cut person goes and the waiting one takes the slot at once', () => {
    const s = people(), r = rosterOf(s);
    arrive(r, 'juno', 4);
    expect(cutFor(s, 'lio', 4)).toBe(true);
    expect(r.slots[5]).toEqual({ who: 'juno', since: 4 });
    expect(r.cuts).toEqual([{ id: 'lio', day: 4, how: 'board' }]);
    expect([r.waiting, s.story.flags['dropped.lio']]).toEqual([null, 4]);
    expect(cutFor(s, 'mara', 4)).toBe(false); // nobody waits now
  });
});

describe('the reader', () => {
  test('a save from before the roster, or a damaged one, reads as the start', () => {
    for (const raw of [undefined, null, 3, 'x', [], {}]) expect(readRoster(raw), JSON.stringify(raw)).toEqual(newRoster());
    expect(readPeople({}).roster).toEqual(newRoster());
  });

  test('a good roster round-trips through the people block', () => {
    const s = people(), r = rosterOf(s);
    dropFromRoster(s, 'kit', 3, 'rule');
    fillUnnamed(r, 4);
    arrive(r, 'juno', 4);
    r.reserves.push('ivo');
    arrive(rosterOf(s), 'cass', 5);
    const back = readPeople(JSON.parse(JSON.stringify(s)));
    expect(back.roster).toEqual(r);
    expect(back.story.flags['dropped.kit']).toBe(3);
  });

  test('bad slots take the start\'s place; a person is in one place at most; too few are padded, too many cut', () => {
    const raw = {
      slots: [{ who: 'rook', since: 1 }, { who: 'nobody' }, { who: 'rook', since: 2 }, 7, { who: 'unnamed', since: 0, cut: { id: 'kit', day: 'x' } }],
      reserves: ['mara', 'juno', 'juno', 'zz'], cuts: [{ id: 'kit', day: 3, how: 'board' }, { id: 'kit' }, { id: 'pell', day: 2 }],
      deleted: ['ivo', 'ivo', 9], waiting: 'juno',
    };
    const r = readRoster(raw);
    expect(r.slots.map((s) => s.who)).toEqual(['rook', 'mara', 'pell', 'kit', 'unnamed', 'lio', 'tamsin', 'sol', 'dace', 'tove']);
    expect(r.slots[4]).toEqual({ who: 'unnamed', since: 1 });
    expect(r.reserves).toEqual(['juno']); // Mara is in a slot already
    expect(r.cuts).toEqual([{ id: 'kit', day: 3, how: 'board' }, { id: 'pell', day: 2, how: 'rule' }]);
    expect([r.deleted, r.waiting]).toEqual([['ivo'], null]); // Juno is a reserve already
    const long = readRoster({ slots: [...newRoster().slots, { who: 'ivo', since: 1 }] });
    expect(long.slots).toHaveLength(ROSTER_CAP);
  });

  test('the flag cap keeps a cut before anything else', () => {
    const flags: Record<string, number> = {};
    for (let i = 0; i < 2100; i++) flags[`f.${i}`] = 1;
    flags['dropped.kit'] = 3;
    expect(readPeople({ story: { act: 1, flags } }).story.flags['dropped.kit']).toBe(3);
  });

  test('every id the roster names is in the pool', () => {
    const pool = new Set<NpcId>(CAST.map((c) => c.id));
    for (const id of [...ROSTER_START, ...UNNAMED_ACTORS]) expect(pool.has(id), id).toBe(true);
  });
});

// Beta 15e: Remy (NPC_10) restored has a place on the roster by the same rules as anyone brought back.
describe('Remy on the roster', () => {
  test('arrive: a free slot, else the wait, else the reserves; once only', () => {
    const r = newRoster();
    r.slots[2] = { who: null, since: 2 };
    expect(arrive(r, REMY, 3)).toBe('slot');
    expect(r.slots[2]).toEqual({ who: 'remy', since: 3 });
    expect(remyPlace(r)).toBe('slot');
    expect(arrive(r, REMY, 4)).toBe('slot'); // already on it
    const full = newRoster();
    expect(arrive(full, REMY, 3)).toBe('full');
    expect([full.waiting, remyPlace(full)]).toEqual(['remy', 'waiting']);
    waitReserve(full);
    expect([full.reserves, remyPlace(full)]).toEqual([['remy'], 'reserve']);
    expect(remyPlace(newRoster())).toBeNull();
  });

  test('he is no person of the pool: never in rosterPeople, never an unnamed actor taken; kept by a save, once', () => {
    const r = newRoster();
    r.slots[2] = { who: 'remy', since: 3 };
    expect(rosterPeople(r)).not.toContain('remy');
    expect(poolOnly(['remy', 'kit', null])).toEqual(['kit']);
    const back = readRoster(JSON.parse(JSON.stringify({ ...r, reserves: ['remy'], waiting: 'remy' })));
    expect(back.slots[2].who).toBe('remy');
    expect([back.reserves, back.waiting]).toEqual([[], null]); // in one place at most
    expect(readRoster({ ...newRoster(), slots: [{ who: 'remyy', since: 1 }] }).slots[0].who).toBe('rook');
  });
});
