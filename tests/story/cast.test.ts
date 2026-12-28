import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { npcDef, type NpcId } from '../../src/people/cast';
import { rescuedFlag } from '../../src/people/husks';
import { killNpc } from '../../src/people/lives';
import { arrive, dropFromRoster, fillUnnamed, newRoster, rosterOf } from '../../src/people/roster';
import { newPeople, setFlag, type PeopleSave } from '../../src/people/state';
import { CUT_FROM_DAY, LIFT_SPOT, atRiskTonight, boardCutsFor, cutHandler, cutTonight, markedCut, stayedBoth, wasCut, zeroToday } from '../../src/story/cast';
import { absOf, appendEntry, buildTime, entryAt, newDev, type DevSave } from '../../src/story/devlog';
import { PatchRegistry, recordBuild, runBuild } from '../../src/story/patches';
import { alongPath } from '../../src/story/beats/leaving';

// Beta stage 04 (cast), task 5: the nightly cut (rule P5, beta spec §7.4) and the walk to the lift.

const day = (d: number, t = 100): TimePoint => ({ day: d, phase: 'day', t });
const talk = (d: DevSave, tp: TimePoint, id: NpcId): void => void appendEntry(d, entryAt(d, tp, 'talk', id));
const TEN: NpcId[] = ['rook', 'mara', 'pell', 'kit', 'hollis', 'lio', 'tamsin', 'sol', 'dace', 'tove'];

/** A people block with Tove come on day 2. */
function base(): PeopleSave {
  const s = newPeople();
  setFlag(s, 'came.tove', 2);
  return s;
}

/** Everyone of the ten but `skip` talked to on each of `days`. */
function talkAllBut(d: DevSave, days: number[], ...skip: NpcId[]): void {
  for (const n of days) for (const id of TEN) if (!skip.includes(id)) talk(d, day(n), id);
}

describe('who is cut', () => {
  test('nobody before day 3; from day 3 someone with no word on two days in a row', () => {
    const s = base(), d = newDev();
    talkAllBut(d, [1, 2, 3], 'kit');
    const stayed = (id: NpcId) => stayedBoth(s, id, 2);
    expect(CUT_FROM_DAY).toBe(3);
    expect(cutTonight(d, rosterOf(s), 2, stayed)).toBeNull();
    expect(cutTonight(d, rosterOf(s), 3, (id) => stayedBoth(s, id, 3))).toBe('kit');
  });

  test('someone back from `_cut/` today is not cut tonight: their two days start on the roster (beta 15d)', () => {
    const s = base(), d = newDev(), r = rosterOf(s);
    talkAllBut(d, [3, 4, 5]);
    const slot = r.slots.find((x) => x.who === 'kit')!;
    Object.assign(slot, { who: 'cass', since: 4 }); // Cass rescued into Kit's slot on day 4
    expect(cutTonight(d, r, 4, () => true)).toBeNull();
    expect(cutTonight(d, r, 5, () => true)).toBe('cass'); // in two days running with no word: P5's
  });

  test('nobody who came home in the lift last night is cut the day after: there was no day to talk to them on (blind play, round 7)', () => {
    const s = base(), d = newDev(), r = rosterOf(s);
    talkAllBut(d, [3, 4, 5], 'kit');
    s.story.flags[rescuedFlag('kit')] = 3;
    expect(cutTonight(d, r, 4, (id) => stayedBoth(s, id, 4))).toBeNull();
    expect(cutTonight(d, r, 5, (id) => stayedBoth(s, id, 5))).toBe('kit');
  });

  test('all it could take are named, the one it takes first of them first', () => {
    const s = base(), d = newDev(), stayed = (id: NpcId) => stayedBoth(s, id, 3);
    expect(atRiskTonight(d, rosterOf(s), 2, stayed)).toEqual([]);
    const all = atRiskTonight(d, rosterOf(s), 3, stayed);
    expect(all.length).toBeGreaterThan(5);
    expect(all[0]).toBe(cutTonight(d, rosterOf(s), 3, stayed));
    talk(d, day(3, 100), all[0]!);
    expect(atRiskTonight(d, rosterOf(s), 3, stayed)).toEqual(all.slice(1));
  });

  test('one word on either day saves them', () => {
    const s = base(), d = newDev();
    talkAllBut(d, [2, 3], 'kit');
    talk(d, day(2, 500), 'kit');
    expect(cutTonight(d, rosterOf(s), 3, (id) => stayedBoth(s, id, 3))).toBeNull();
    talkAllBut(d, [4], 'kit');
    expect(cutTonight(d, rosterOf(s), 4, (id) => stayedBoth(s, id, 4))).toBe('kit'); // nothing on days 3 and 4
  });

  test('at most one: the fewest interactions this pass, the earlier slot on a tie', () => {
    const s = base(), d = newDev();
    talkAllBut(d, [1]);
    talkAllBut(d, [3, 4], 'pell', 'kit', 'sol');
    talk(d, day(1, 300), 'sol');
    expect(cutTonight(d, rosterOf(s), 4, (id) => stayedBoth(s, id, 4))).toBe('pell'); // Pell 1, Kit 1, Sol 2: Pell's slot is first
    talk(d, day(1, 400), 'pell');
    expect(cutTonight(d, rosterOf(s), 4, (id) => stayedBoth(s, id, 4))).toBe('kit');
  });

  test('fixed at 18:00: a talk after it moves the cut to nobody else', () => {
    const s = base(), d = newDev();
    talkAllBut(d, [1, 2, 3], 'pell', 'kit');
    const tonight = (): NpcId | null => cutTonight(d, rosterOf(s), 3, (id) => stayedBoth(s, id, 3));
    expect(tonight()).toBe('pell');
    talk(d, { day: 3, phase: 'dusk', t: 10 }, 'pell');
    expect([tonight(), markedCut(d, s, 3, buildTime(3, 1) - 5)]).toEqual(['pell', 'pell']);
  });

  test('Tove is not cut before she has been in two days; the dead never', () => {
    const s = base(), d = newDev();
    talkAllBut(d, [2, 3], 'tove');
    expect(stayedBoth(s, 'tove', 2)).toBe(false); // she came on day 2
    expect(cutTonight(d, rosterOf(s), 2, (id) => stayedBoth(s, id, 2))).toBeNull();
    expect(cutTonight(d, rosterOf(s), 3, (id) => stayedBoth(s, id, 3))).toBe('tove');
    killNpc(s, 'tove', 2);
    expect(cutTonight(d, rosterOf(s), 3, (id) => stayedBoth(s, id, 3))).toBeNull();
  });

  test('only someone named on the roster: not the unnamed character, nor one already cut', () => {
    const s = base(), d = newDev();
    talkAllBut(d, [3, 4], 'kit');
    dropFromRoster(s, 'kit', 3, 'rule', buildTime(3, 1));
    fillUnnamed(rosterOf(s), 4);
    expect(cutTonight(d, rosterOf(s), 4, (id) => stayedBoth(s, id, 4))).toBeNull();
    expect(wasCut(s, 'kit')).toBe(true);
  });
});

describe("P5's note", () => {
  /** Day `n`'s 21:00 build with the cast's handler, recorded; the printed lines. */
  function night(s: PeopleSave, d: DevSave, n: number): string[] {
    const registry = new PatchRegistry();
    registry.set('P5', cutHandler({ people: () => s, cut: (id, day) => void dropFromRoster(s, id, day, 'rule', buildTime(day, 1)), nameOf: (id) => npcDef(id).name }));
    const { note, changed } = runBuild(d, { seed: 1, day: n, build: 1, registry });
    recordBuild(d, note, changed);
    return note.lines.map((l) => l.text);
  }

  test('a cut prints REMOVED and the unnamed character it brings; the slot is stamped; the morning fills it', () => {
    const s = base(), d = newDev();
    talkAllBut(d, [2, 3], 'kit');
    const lines = night(s, d, 3);
    expect(lines.slice(0, 2)).toEqual(['REMOVED  Kit. (0 interactions, 2 days)', 'ADDED    Unnamed character ×1']);
    const r = rosterOf(s);
    expect(r.slots[3]).toEqual({ who: null, since: 3, cut: { id: 'kit', day: 3 } });
    expect(r.cuts).toEqual([{ id: 'kit', day: 3, how: 'rule', at: buildTime(3, 1) }]);
    expect(s.story.flags['dropped.kit']).toBe(3);
    expect(fillUnnamed(r, 4)).toBe(1);
  });

  test('the cut is fixed at 18:00, said or not: a talk before 21:00 no longer saves them', () => {
    const dusk = (n: number, t: number): TimePoint => ({ day: n, phase: 'dusk', t });
    // Said at dusk: Kit, talked to at 19:00, is still cut.
    const s = base(), d = newDev();
    talkAllBut(d, [2, 3], 'kit');
    appendEntry(d, entryAt(d, dusk(3, 2), 'said', 'dusk.cut', 'o:Kit'));
    talk(d, dusk(3, 20), 'kit');
    expect(night(s, d, 3)[0]).toBe('REMOVED  Kit. (0 interactions by 18:00, 2 days)'); // and the note does not deny the talk (blind play, round 7)
    // Not said (the dev has no new words for it): cut all the same, and the board has stamped the card since 18:00.
    const s2 = base(), d2 = newDev();
    talkAllBut(d2, [2, 3], 'kit');
    talk(d2, dusk(3, 20), 'kit');
    expect(markedCut(d2, s2, 3, absOf(3, 599))).toBeNull();
    expect(markedCut(d2, s2, 3, absOf(3, 600))).toBe('kit');
    expect(markedCut(d2, s2, 3, absOf(3, 659))).toBe('kit');
    expect(night(s2, d2, 3)[0]).toBe('REMOVED  Kit. (0 interactions by 18:00, 2 days)');
    expect(markedCut(d2, s2, 3, buildTime(3, 1))).toBeNull(); // the build has cut them: the slot has its own stamp
    // A talk before 18:00 still counts.
    const s3 = base(), d3 = newDev();
    talkAllBut(d3, [2, 3], 'kit');
    talk(d3, day(3, 500), 'kit');
    appendEntry(d3, entryAt(d3, dusk(3, 2), 'said', 'dusk.cut', 'o:Kit'));
    expect(night(s3, d3, 3).some((l) => l.startsWith('REMOVED'))).toBe(false);
  });

  test('builds 2 and 3 never cut; a night with nobody due prints no cut', () => {
    const s = base(), d = newDev();
    talkAllBut(d, [2, 3]);
    expect(night(s, d, 3).some((l) => l.startsWith('REMOVED'))).toBe(false);
    const registry = new PatchRegistry();
    registry.set('P5', cutHandler({ people: () => s, cut: () => { throw new Error('no cut'); }, nameOf: (id) => npcDef(id).name }));
    expect(runBuild(newDev(), { seed: 1, day: 5, build: 2, registry }).note.lines.some((l) => l.rule === 'P5')).toBe(false);
  });

  test("the board's cut is printed at the next build, and that night the rule cuts nobody", () => {
    const s = base(), d = newDev();
    talkAllBut(d, [5, 6], 'kit', 'pell');
    dropFromRoster(s, 'pell', 6, 'board', absOf(6, 200));
    expect(boardCutsFor(rosterOf(s), 6).map((c) => c.id)).toEqual(['pell']);
    expect(markedCut(d, s, 6, absOf(6, 610))).toBeNull(); // the board's cut is tonight's: nobody else is marked
    expect(night(s, d, 6).slice(0, 2)).toEqual(['REMOVED  Pell. (cut from the roster)', 'ADDED    Unnamed character ×1']);
    expect(rosterOf(s).cuts.map((c) => c.id)).toEqual(['pell']); // not Kit too
  });

  test('a cut for someone waiting brings no unnamed character: they took the slot', () => {
    const s = base(), d = newDev();
    talkAllBut(d, [4, 5]);
    const r = rosterOf(s);
    arrive(r, 'juno', 5);
    dropFromRoster(s, 'lio', 5, 'board', absOf(5, 100)); // as cutFor does, then the slot is taken
    r.slots[5] = { who: 'juno', since: 5 };
    r.waiting = null;
    const lines = night(s, d, 5);
    expect(lines[0]).toBe('REMOVED  Lio. (cut from the roster)');
    expect(lines).not.toContain('ADDED    Unnamed character ×1');
  });
});

describe('the walk to the lift', () => {
  test('a point along the path, facing along it; past the end, done at the end', () => {
    const path = [{ x: 0, z: 10 }, { x: 0, z: 0 }, { x: 5, z: 0 }];
    expect(alongPath(path, 4)).toMatchObject({ x: 0, z: 6, done: false });
    expect(alongPath(path, 4).yaw).toBeCloseTo(0, 9); // walking -z
    expect(alongPath(path, 12)).toMatchObject({ x: 2, z: 0, done: false });
    expect(alongPath(path, 12).yaw).toBeCloseTo(Math.PI / 2, 9); // walking +x
    expect(alongPath(path, 99)).toMatchObject({ x: 5, z: 0, done: true });
  });

  test('the lift is the base centre', () => {
    expect(LIFT_SPOT).toEqual({ x: 0, z: 0 });
    expect(newRoster().cuts).toEqual([]);
  });
});

test("zeroToday: the dev's dusk warning, from day 2, of someone at no word today who is not cut tonight", () => {
  const s = base(), d = newDev();
  talkAllBut(d, [1], 'kit');
  talkAllBut(d, [2], 'kit', 'pell');
  const stayed = (id: NpcId) => stayedBoth(s, id, 2);
  expect(zeroToday(d, rosterOf(s), 1, stayed)).toBeNull();
  expect(zeroToday(d, rosterOf(s), 2, stayed)).toBe('kit'); // fewest overall (none), before cuts start
  talkAllBut(d, [3], 'kit', 'pell');
  const third = (id: NpcId) => stayedBoth(s, id, 3);
  expect(cutTonight(d, rosterOf(s), 3, third)).toBe('kit');
  expect(zeroToday(d, rosterOf(s), 3, third)).toBe('pell'); // Kit is cut tonight: the warning is Pell's
});
