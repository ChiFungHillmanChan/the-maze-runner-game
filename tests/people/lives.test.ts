import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { CAST } from '../../src/people/cast';
import {
  absentAt, aliveOn, arrived, cameFlag, diedOn, homeAtDusk, isAlive, keepOut, keptOut, killNpc, lost,
} from '../../src/people/lives';
import { newPeople, readPeople, setFlag, snapshotPeople, livePeople } from '../../src/people/state';

const BACK = CONFIG.RUNNERS.back;
const RUNNER = CAST.find((d) => d.gate !== undefined)!.id;
const HOMEBODY = CAST.find((d) => d.gate === undefined)!.id;

describe('lives', () => {
  test('a death keeps its first day, and the dead are lost in cast order', () => {
    const s = newPeople();
    expect(lost(s)).toEqual([]);
    expect(diedOn(s, RUNNER)).toBeNull();
    killNpc(s, HOMEBODY, 9);
    killNpc(s, RUNNER, 4);
    killNpc(s, RUNNER, 12);
    expect(diedOn(s, RUNNER)).toBe(4);
    expect(isAlive(s, RUNNER)).toBe(false);
    expect(lost(s)).toEqual(CAST.map((d) => d.id).filter((id) => id === RUNNER || id === HOMEBODY));
  });

  test('on the day they die they were alive at dawn; from the next day they are not', () => {
    const s = newPeople();
    expect(aliveOn(s, RUNNER, 99)).toBe(true);
    killNpc(s, RUNNER, 6);
    expect(aliveOn(s, RUNNER, 5)).toBe(true);
    expect(aliveOn(s, RUNNER, 6)).toBe(true);
    expect(aliveOn(s, RUNNER, 7)).toBe(false);
  });

  test('kept out on a day: not home at that dusk, home the next', () => {
    const s = newPeople();
    expect(homeAtDusk(s, RUNNER, 8)).toBe(true);
    keepOut(s, RUNNER, 8);
    expect(keptOut(s, RUNNER, 8)).toBe(true);
    expect(keptOut(s, RUNNER, 9)).toBe(false);
    expect(homeAtDusk(s, RUNNER, 8)).toBe(false);
    expect(homeAtDusk(s, RUNNER, 9)).toBe(true);
    // A death on a day also means not home at its dusk, and never again.
    killNpc(s, HOMEBODY, 3);
    expect(homeAtDusk(s, HOMEBODY, 2)).toBe(true);
    expect(homeAtDusk(s, HOMEBODY, 3)).toBe(false);
    expect(homeAtDusk(s, HOMEBODY, 4)).toBe(false);
  });

  test('a runner lost on day d is gone from RUNNERS.back that day and all of every later day; anyone else from day d + 1', () => {
    const s = newPeople();
    killNpc(s, RUNNER, 5);
    killNpc(s, HOMEBODY, 5);
    expect(absentAt(s, RUNNER, 4, BACK + 1)).toBe(false);
    expect(absentAt(s, RUNNER, 5, 0)).toBe(false);
    expect(absentAt(s, RUNNER, 5, BACK - 1)).toBe(false);
    expect(absentAt(s, RUNNER, 5, BACK)).toBe(true);
    expect(absentAt(s, RUNNER, 6, 0)).toBe(true);
    expect(absentAt(s, HOMEBODY, 5, BACK + 100)).toBe(false);
    expect(absentAt(s, HOMEBODY, 6, 0)).toBe(true);
    expect(absentAt(s, HOMEBODY, 40, 0)).toBe(true);
  });

  test('a runner kept out is gone from RUNNERS.back that day only', () => {
    const s = newPeople();
    keepOut(s, RUNNER, 7);
    expect(absentAt(s, RUNNER, 7, BACK - 1)).toBe(false);
    expect(absentAt(s, RUNNER, 7, BACK)).toBe(true);
    expect(absentAt(s, RUNNER, 8, 0)).toBe(false);
    expect(absentAt(newPeople(), RUNNER, 7, BACK + 1)).toBe(false);
  });

  test('the flags are story flags: they survive a save and a read', () => {
    const s = newPeople();
    killNpc(s, 'ivo', 12);
    keepOut(s, 'ivo', 15);
    const back = readPeople(JSON.parse(JSON.stringify(snapshotPeople(livePeople(s)))));
    expect(back.story.flags['dead.ivo']).toBe(12);
    expect(back.story.flags['out.ivo.15']).toBe(15);
    expect(diedOn(back, 'ivo')).toBe(12);
    expect(keptOut(back, 'ivo', 15)).toBe(true);
    expect(lost(back)).toEqual(['ivo']);
  });
});

describe('arrived: a newcomer is in the base once they have come', () => {
  test('cameFlag names the flag', () => {
    expect(cameFlag('tove')).toBe('came.tove');
    expect(cameFlag('arlo')).toBe('came.arlo');
  });

  test('one there from the start has always arrived; a newcomer only from their came day', () => {
    const p = newPeople();
    expect(arrived(p, 'rook', 1)).toBe(true);
    expect(arrived(p, 'tove', 30)).toBe(false);
    setFlag(p, cameFlag('tove'), 12);
    expect(arrived(p, 'tove', 11)).toBe(false);
    expect(arrived(p, 'tove', 12)).toBe(true);
    expect(arrived(p, 'tove', 40)).toBe(true);
    expect(arrived(p, 'arlo', 40)).toBe(false);
  });

  test('absentAt: a newcomer is out of the base all day until they have come', () => {
    const p = newPeople();
    expect(absentAt(p, 'tove', 18, 0)).toBe(true);
    setFlag(p, cameFlag('tove'), 12);
    expect(absentAt(p, 'tove', 12, 0)).toBe(false);
    expect(absentAt(p, 'tove', 11, 700)).toBe(true);
    expect(absentAt(p, 'rook', 3, 0)).toBe(false);
  });
});
