import { describe, expect, test } from 'vitest';
import { YARD_CENTRE } from '../../src/core/grid';
import { CAST, type NpcId } from '../../src/people/cast';
import { trustLevel } from '../../src/people/state';
import { MEND_WORD } from '../../src/story/beats/feats';
import { ASK_LEVEL } from '../../src/story/beats/memories';
import { boxPassword, boxSite, knownPassword } from '../../src/story/box';
import { F, askFlag, mission, type MissionId } from '../../src/story/ids';
import { SELF_TALK } from '../../src/story/keypad';
import { GRAPH, missionStatus } from '../../src/story/missions';
import { rootWalls } from '../../src/story/rootWalls';
import { trustLow } from '../../src/story/warnings';
import {
  EVENING, PlayRig, board, burn, byDay, dayOf, mainCards, mainsOpen, neverStranded, newGame, nightOut, once,
  outCell, playDay, playOn, smashTrust, type Branch, type Plan,
} from './play';

// Every failure branch still reaches the exit door (spec 9.5 and 17; the roadmap's end-to-end test). A failure opens a
// mission, a hint or a warning instead of a dead end: Ivo hurt opens his map tube, and trust near the floor puts up
// Mend fences. Each is reached in a played run, what it opens is read, and the run is played on to the exit door, with a
// main mission standing open every morning on the way. (The council, the exit night, ending 9's false name, ending 15's
// hint and Rest are retired with the old line, beta stage 01: the run no longer goes past the door.)

const SEED = 1;
const ALL: readonly NpcId[] = CAST.map((d) => d.id);

const status = (r: PlayRig, id: MissionId) => missionStatus(id, r.people.story.flags, r.day, r.book);
const flagsOf = (r: PlayRig): Readonly<Record<string, number>> => r.people.story.flags;
const warnings = (r: PlayRig): string[] => board(r).warnings.map((c) => c.id);

/** The furthest the kept main line goes: the exit door reached (beats/fire). */
const atDoor = (r: PlayRig): boolean => r.done('exit');

/** The run reached the exit door. */
function allOut(r: PlayRig, label: string): void {
  expect(atDoor(r), label).toBe(true);
}

// ---- Ivo hurt: his map tube ----

describe("the rescue goes wrong and Ivo is hurt: Ivo's map tube (spec 9.5)", () => {
  test.each(['lost', 'left', 'alone'] as const)('%s: a New Game played on brings the tube home and reaches the exit with everyone, Ivo too', { timeout: 20_000 }, (way: Branch) => {
    const plan: Plan = { rescue: way };
    const r = newGame(SEED, plan);
    playOn(r, atDoor, plan, 40);
    neverStranded(r, way);
    expect(flagsOf(r)[mission('maptube')]).toBeGreaterThanOrEqual(flagsOf(r)[mission('rescue')]);
    // Pell reads it with you: the forecast, the morning after.
    expect(r.pellGrants).toEqual([flagsOf(r)[mission('maptube')] + 1]);
    allOut(r, way);
  });

  test('the tube left where it lies: its card heads the board every morning, nothing waits on it, and the run still reaches the exit', { timeout: 60_000 }, () => {
    const plan: Plan = { rescue: 'lost', leave: ['maptube'] };
    const r = newGame(SEED, plan);
    playOn(r, (q) => q.done('rescue'), plan);
    const hurtOn = flagsOf(r)[mission('rescue')];
    playOn(r, atDoor, plan, 40);
    expect(board(r).main?.id).toBe('maptube');
    neverStranded(r, 'the tube left');
    for (const m of r.mornings.filter((d) => d.day > hurtOn)) expect(m.open, `day ${m.day}`).toContain('maptube');
    expect(r.done('maptube')).toBe(false);
    expect(r.pellGrants).toEqual([]);
    allOut(r, 'the tube left');
  });
});

// ---- the first run missed on its day ----

describe('the first run missed on its day (spec 9.2, mission 8)', () => {
  /** Mara's word when there is no time left to go out and back (beats/act1 keeps it to itself). */
  const MARA_TOO_LATE = 'Too late to take you out and back before the gates close. Go out on your own tomorrow, and I will hear how it went.';

  test('asked too late in the day, Mara turns it down; a day late your own return from the maze counts, and the run goes on to the exit', { timeout: 20_000 }, () => {
    const r = newGame(SEED);
    playOn(r, (q) => q.done('test'));
    dayOf(r, r.day + 1, EVENING);
    expect(mainsOpen(r)).toEqual(['firstrun']);
    playDay(r);
    expect(r.said).toContain(MARA_TOO_LATE);
    expect(r.done('firstrun')).toBe(false);
    dayOf(r, r.day + 1);
    expect(mainsOpen(r)).toEqual(['firstrun']);
    playDay(r);
    expect(flagsOf(r)[mission('firstrun')]).toBe(r.day);
    playOn(r, atDoor);
    neverStranded(r, 'the first run a day late');
    allOut(r, 'the first run a day late');
  });
});

// ---- trust near the floor: Mend fences ----

describe("the base's trust in you near the floor: Mend fences (spec 9.5)", () => {
  /** Someone worked beside every day: by the first run they know you well enough to ask for their memory. */
  const FRIEND: NpcId = 'bram';
  /** A New Game played to the first run: the dawn save of the morning after. */
  const base = once(() => {
    const r = newGame(SEED);
    playOn(r, (q) => q.done('firstrun'));
    dayOf(r, r.day + 1);
    return r.snapshot();
  });
  const morning = (): PlayRig => {
    const r = PlayRig.resume(SEED, base());
    dayOf(r, r.day + 1);
    return r;
  };
  /** What breaking their things does (people/state's `smash`), until nobody trusts you at all. */
  const floor = (r: PlayRig, but: readonly NpcId[] = []): void => smashTrust(r, ALL.filter((id) => !but.includes(id)));

  test('a plain run is nowhere near it: no warning, and a friend asks for their memory', () => {
    const r = morning();
    expect(trustLow(r.people)).toBe(false);
    expect(warnings(r)).toEqual([]);
    expect(trustLevel(r.people.trust[FRIEND])).toBeGreaterThanOrEqual(ASK_LEVEL);
    r.talk(FRIEND);
    r.step([], 0);
    expect(flagsOf(r)[askFlag(FRIEND)]).toBe(r.day);
  });

  test('at the floor Rook warns you, Mend fences goes up on the board, and nobody offers a new memory mission', () => {
    const r = morning();
    floor(r, [FRIEND]);
    r.step([], 0);
    expect(trustLow(r.people)).toBe(true);
    expect(r.said).toContain(MEND_WORD);
    expect(board(r).warnings).toEqual([
      expect.objectContaining({ id: 'mend', title: 'Mend fences', what: 'Work beside people, bring them meals, help them remember.' }),
    ]);
    // The friend still trusts you as before; it is the base's trust that stops the asking.
    expect(trustLevel(r.people.trust[FRIEND])).toBeGreaterThanOrEqual(ASK_LEVEL);
    r.talk(FRIEND);
    r.step([], 0);
    expect(Object.keys(flagsOf(r)).filter((f) => f.startsWith('ask.'))).toEqual([]);
    expect(mainsOpen(r)).not.toEqual([]);
  });

  test('mended by working beside people: the warning comes down, memory missions are offered again, and the run reaches the exit', { timeout: 60_000 }, () => {
    const r = morning();
    floor(r);
    r.step([], 0);
    expect(warnings(r)).toEqual(['mend']);
    const days = playOn(r, (q) => !trustLow(q.people), {}, 10);
    expect(days).toBeGreaterThan(0);
    expect(warnings(r)).not.toContain('mend');
    playOn(r, atDoor);
    expect(Object.keys(flagsOf(r)).filter((f) => f.startsWith('ask.')).length).toBeGreaterThan(0);
    neverStranded(r, 'mended');
    allOut(r, 'mended');
  });

  test('never mended: the warning is up every morning, and the main line still runs to the exit door', { timeout: 20_000 }, () => {
    const r = morning();
    const plan: Plan = {
      loner: true,
      rescue: 'left',
      morning: (q) => {
        floor(q);
        q.step([], 0);
        expect(warnings(q), `day ${q.day}`).toContain('mend');
      },
    };
    plan.morning!(r);
    playDay(r, plan);
    playOn(r, atDoor, plan, 40);
    neverStranded(r, 'never mended');
    expect(Object.keys(flagsOf(r)).filter((f) => f.startsWith('ask.'))).toEqual([]);
    allOut(r, 'never mended');
  });
});
