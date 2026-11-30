import { describe, expect, test } from 'vitest';
import { YARD_CENTRE } from '../../src/core/grid';
import { CAST, type NpcId } from '../../src/people/cast';
import { trustLevel } from '../../src/people/state';
import { MISSED_TOAST, REFUSED } from '../../src/story/beats/exit';
import { MEND_WORD } from '../../src/story/beats/feats';
import { ASK_LEVEL } from '../../src/story/beats/memories';
import { REST_ROW } from '../../src/story/beats/rest';
import { boxPassword, boxSite, knownPassword } from '../../src/story/box';
import {
  CALL_PAUSE, CALL_TEXT, FALSE_NAME_DEF, FIRST_CLUE, JACKET_AT, JACKET_TEXT, PAUSE_LINE, foundToast,
} from '../../src/story/falseName';
import { F, askFlag, mission, type MissionId } from '../../src/story/ids';
import { SELF_TALK } from '../../src/story/keypad';
import { GRAPH, missionStatus } from '../../src/story/missions';
import { rootWalls } from '../../src/story/rootWalls';
import { trustLow } from '../../src/story/warnings';
import {
  EVENING, PlayRig, afterEnding, board, burn, byDay, dayOf, ended, hitAll, mainCards, mainsOpen, neverStranded, newGame, nightOut, once,
  outCell, playDay, playOn, smashTrust, type Branch, type Plan,
} from './play';

// Every failure branch still reaches the exit (spec 9.5 and 17; the roadmap's end-to-end test). A failure opens a
// mission, a hint or a warning instead of a dead end: Ivo hurt opens his map tube, ending 9 opens Who has the false
// name?, ending 15 puts Wren's hint on the root wall's card, a night out puts up Rest, and trust near the floor puts up
// Mend fences. Each is reached in a played run, what it opens is read, and the run is played on through the council to
// the exit night, with a main mission standing open every morning on the way.

const SEED = 1;
const ALL: readonly NpcId[] = CAST.map((d) => d.id);

const status = (r: PlayRig, id: MissionId) => missionStatus(id, r.people.story.flags, r.day, r.book);
const flagsOf = (r: PlayRig): Readonly<Record<string, number>> => r.people.story.flags;
const warnings = (r: PlayRig): string[] => board(r).warnings.map((c) => c.id);

/** The run reached the door with everyone, and all walked out: ending 1, the roll call nineteen long. */
function allOut(r: PlayRig, label: string): void {
  expect(r.done('council'), label).toBe(true);
  expect(r.endNo, label).toBe(1);
  expect(r.ending!.out, label).toHaveLength(19);
  expect([...r.ending!.stayed, ...r.ending!.lost], label).toEqual([]);
}

// ---- Ivo hurt: his map tube ----

describe("the rescue goes wrong and Ivo is hurt: Ivo's map tube (spec 9.5)", () => {
  test.each(['lost', 'left', 'alone'] as const)('%s: a New Game played on brings the tube home and reaches the exit with everyone, Ivo too', { timeout: 20_000 }, (way: Branch) => {
    const plan: Plan = { rescue: way };
    const r = newGame(SEED, plan);
    playOn(r, ended, plan, 40);
    neverStranded(r, way);
    expect(flagsOf(r)[mission('maptube')]).toBeGreaterThanOrEqual(flagsOf(r)[mission('rescue')]);
    // Pell reads it with you: the forecast, the morning after.
    expect(r.pellGrants).toEqual([flagsOf(r)[mission('maptube')] + 1]);
    allOut(r, way);
    expect(r.ending!.out).toContain('ivo');
  });

  test('the tube left where it lies: its card heads the board every morning, nothing waits on it, and the run still reaches the exit', { timeout: 20_000 }, () => {
    const plan: Plan = { rescue: 'lost', leave: ['maptube'] };
    const r = newGame(SEED, plan);
    playOn(r, (q) => q.done('rescue'), plan);
    const hurtOn = flagsOf(r)[mission('rescue')];
    playOn(r, (q) => q.done('council'), plan, 40);
    expect(board(r).main?.id).toBe('maptube');
    expect(board(r).more.map((c) => c.id)).toContain('final');
    playOn(r, ended, plan);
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
    playOn(r, ended);
    neverStranded(r, 'the first run a day late');
    allOut(r, 'the first run a day late');
  });
});

// ---- the exit night missed ----

describe('the exit night missed (spec 8.1)', () => {
  test('out in the maze at the dusk the council chose: Rook keeps the night for the next dusk, The exit stands open the morning between, and it comes then', { timeout: 20_000 }, () => {
    const r = newGame(SEED);
    playOn(r, (q) => q.done('council'));
    const set = r.story.final!.day;
    dayOf(r, set);
    r.atCell(outCell(r)).jump({ day: set, phase: 'dusk', t: 1 });
    expect(r.said).toContain(MISSED_TOAST);
    expect(r.story.final).toMatchObject({ day: set + 1, live: false });
    expect(r.done('final')).toBe(false);
    r.atCell(YARD_CENTRE).step();
    playOn(r, ended);
    expect(r.mornings.at(-1)).toMatchObject({ day: set + 1 });
    expect(mainCards(r.mornings.at(-1)!.open)).toEqual(['final']);
    neverStranded(r, 'the exit night missed');
    expect(flagsOf(r)[mission('final')]).toBe(set + 1);
    allOut(r, 'the exit night missed');
  });
});

// ---- ending 9: Who has the false name? ----

describe('ending 9, the known password is wrong: Who has the false name? (spec 9.5, 8 and 10.1)', () => {
  /** A New Game played past the trial (the box is set that evening), and the known password keyed the next morning. */
  const keyed = once((): PlayRig => {
    const r = newGame(SEED);
    playOn(r, (q) => q.done('test'));
    dayOf(r, r.day + 1);
    expect(flagsOf(r)[F.boxSet]).toBe(flagsOf(r)[mission('test')]);
    expect(status(r, 'falsename')).toBe('locked');
    expect(board(r).requests.map((c) => c.id)).not.toContain('falsename');
    const { spot } = boxSite();
    r.at(spot.x, spot.z).use('keyBox');
    r.step([{ kind: 'keyed', code: knownPassword(r.story.name) }], 0);
    r.settle();
    return r;
  });

  /** Play gone on after ending 9, from the dawn before: the morning of the same day again, the ending in the book. */
  function after(): PlayRig {
    const r = afterEnding(keyed(), 9);
    dayOf(r, r.day + 1);
    return r;
  }

  test('keying the password the base knows at the box plays your own words and is ending 9; before it the card is nowhere', () => {
    const r = keyed();
    expect(r.scenes).toContain('wrongCode');
    expect(r.reached).toEqual([9]);
    expect(SELF_TALK).toBe("Wait, why isn't the password right? It should be.");
    expect(knownPassword(r.story.name)).not.toBe(boxPassword(r.story.name));
  });

  test('play goes on from the dawn before, with Who has the false name? on the board (four stars) and the main mission still open', () => {
    const r = after();
    expect(r.day).toBe(keyed().day);
    expect(status(r, 'falsename')).toBe('open');
    expect(board(r).requests).toContainEqual(expect.objectContaining({ id: 'falsename', title: 'Who has the false name?', stars: 4 }));
    expect(FALSE_NAME_DEF.stars).toBe(4);
    expect(mainsOpen(r)).toEqual(mainsOpen(keyed()));
    expect(mainsOpen(r)).not.toEqual([]);
  });

  test("two of the three clues do it: the jacket on Mara's step, then her pause at her real name; the card is done and the true password told", { timeout: 20_000 }, () => {
    const r = after();
    r.at(JACKET_AT.x, JACKET_AT.z).use('readJacket');
    expect(r.said).toEqual(expect.arrayContaining([JACKET_TEXT, FIRST_CLUE]));
    expect(flagsOf(r)[F.clueJacket]).toBe(r.day);
    expect(r.done('falsename')).toBe(false);
    // Mara is out in the maze by day: she is called once she is home.
    expect(byDay(r, EVENING)).toBe(true);
    const mara = r.staged.find((p) => p.id === 'mara' && p.onStage)!;
    r.at(mara.x + 1, mara.z).use('callLena');
    expect(r.said).toContain(CALL_TEXT);
    expect(r.done('falsename')).toBe(false);
    r.step([], CALL_PAUSE);
    expect(r.said).toContain(PAUSE_LINE);
    expect(flagsOf(r)[F.clueCall]).toBe(r.day);
    expect(r.done('falsename')).toBe(true);
    expect(r.said).toContain(foundToast(r.story.name));
    expect(foundToast(r.story.name)).toContain(boxPassword(r.story.name));
    expect(board(r).requests.map((c) => c.id)).not.toContain('falsename');
    // And on, the box left shut, to the exit.
    playDay(r);
    playOn(r, ended);
    neverStranded(r, 'ending 9, solved');
    expect(r.reached).toEqual([]);
    allOut(r, 'ending 9, solved');
  });

  test('left unsolved, the card stays open to the end and the run still reaches the exit', { timeout: 20_000 }, () => {
    const r = after();
    playDay(r);
    playOn(r, ended);
    neverStranded(r, 'ending 9, unsolved');
    expect(r.done('falsename')).toBe(false);
    expect(r.mornings.every((m) => m.open.includes('falsename'))).toBe(true);
    allOut(r, 'ending 9, unsolved');
  });
});

// ---- ending 15: the wrong root wall ----

describe("ending 15, the wrong root wall: Wren's hint on The root wall's card (spec 9.5)", () => {
  const HINT = GRAPH.def('kill').bookHint!;
  /** The player comes to the root walls with a firebrand in hand and burns none yet. */
  const HOLD: Plan = { leave: ['kill'] };
  const atWalls = (q: PlayRig): boolean => status(q, 'kill') === 'open' && q.story.items.swings > 0;

  /** A New Game played to the day the root wall opens: that day's dawn save. */
  const killDawn = once(() => {
    const r = newGame(SEED);
    playOn(r, atWalls, HOLD);
    expect(rootWalls(r.world).map((w) => w.right)).toEqual([true, false, false, false]);
    return r.snapshot();
  });

  /** That day played with wall `n` set alight. */
  function burnt(n: number): PlayRig {
    const r = PlayRig.resume(SEED, killDawn());
    playOn(r, (q) => q.reached.length > 0 || q.done('kill'), { wall: n }, 3);
    return r;
  }

  test('before it, the card carries no hint and the HUD points at no wall', () => {
    const r = PlayRig.resume(SEED, killDawn());
    playOn(r, atWalls, HOLD, 3);
    expect(HINT.ending).toBe(15);
    expect(board(r).main).toMatchObject({ id: 'kill', what: GRAPH.def('kill').objective });
    expect(r.step([], 0).hud.target).toBeUndefined();
  });

  test.each([1, 2, 3])('wrong wall %i set alight is ending 15: the door stays sealed and the mission open', (n) => {
    const r = burnt(n);
    expect(r.reached).toEqual([15]);
    expect(r.done('kill')).toBe(false);
    expect(r.run.coreDoorOpen).toBe(false);
    expect(r.scenes).not.toContain('coreDoor');
  });

  test('after it, play goes on from the dawn before: the card adds what Wren says, the HUD points at the right wall, and the run reaches the exit', { timeout: 20_000 }, () => {
    const r = afterEnding(burnt(1), 15);
    playOn(r, atWalls, HOLD, 3);
    // The dawn's save took the burn back: every wall is grown again.
    expect(Object.keys(flagsOf(r)).filter((f) => f.startsWith('burnt.'))).toEqual([]);
    expect(board(r).main).toMatchObject({ id: 'kill', what: `${GRAPH.def('kill').objective} ${HINT.text}` });
    expect(HINT.text).toContain('Wren');
    const right = rootWalls(r.world)[0];
    expect(r.step([], 0).hud.target).toMatchObject({ x: right.at.x, z: right.at.z, label: 'The root wall over the sealed door' });
    burn(r);
    expect(r.scenes).toContain('coreDoor');
    expect(r.done('kill')).toBe(true);
    expect(r.run.coreDoorOpen).toBe(true);
    playDay(r);
    playOn(r, ended);
    neverStranded(r, 'ending 15');
    expect(r.reached).toEqual([]);
    allOut(r, 'ending 15');
  });
});

// ---- a night out: Rest ----

describe('a night spent out in the maze: Rest (spec 9.5)', () => {
  /** The rescue is left alone on these days: its own night at Ivo's side is a night out of another kind. */
  const DAYS: Plan = { leave: ['rescue'] };
  /** A New Game's second morning, from its dawn save. */
  const second = once(() => {
    const r = newGame(SEED);
    dayOf(r, 2);
    return r.snapshot();
  });
  /** Today played, then its night spent out in the maze. */
  function dayAndNightOut(r: PlayRig): void {
    dayOf(r, r.day + 1);
    playDay(r, DAYS);
    nightOut(r);
  }

  test('after one, Rest stands at the top of the board; a night in the shelter takes it down, and the run reaches the exit', { timeout: 20_000 }, () => {
    const r = PlayRig.resume(SEED, second());
    expect(warnings(r)).toEqual([]);
    dayAndNightOut(r);
    expect(r.story.outRow).toBe(1);
    dayOf(r, r.day + 1);
    expect(board(r).warnings).toEqual([
      expect.objectContaining({ id: 'rest', title: 'Rest', what: 'You spent last night outside. Sleep in the shelter tonight.', where: 'The shelter' }),
    ]);
    expect(mainsOpen(r)).not.toEqual([]);
    playDay(r);
    dayOf(r, r.day + 1);
    expect(r.story.outRow).toBe(0);
    expect(warnings(r)).toEqual([]);
    playDay(r);
    playOn(r, ended);
    neverStranded(r, 'one night out');
    expect(r.reached).toEqual([]);
    allOut(r, 'one night out');
  });

  test('ignored two more nights in a row it is ending 18; play goes on from that dawn, and the run reaches the exit', { timeout: 20_000 }, () => {
    const r = PlayRig.resume(SEED, second());
    dayAndNightOut(r);
    dayAndNightOut(r);
    expect(r.story.outRow).toBe(2);
    expect(r.reached).toEqual([]);
    dayOf(r, r.day + 1, 0);
    expect(board(r).warnings[0]).toMatchObject({ id: 'rest', what: 'Two nights outside in a row. Sleep in the shelter tonight.' });
    playDay(r, DAYS);
    nightOut(r);
    expect(r.story.outRow).toBe(REST_ROW);
    expect(r.reached).toEqual([18]);

    const on = afterEnding(r, 18);
    expect(mainsOpen(on)).not.toEqual([]);
    playOn(on, ended);
    neverStranded(on, 'three nights out');
    // The nights in the shelter since took the count down, and the ending did not come again.
    expect(on.story.outRow).toBe(0);
    expect(on.reached).toEqual([]);
    allOut(on, 'three nights out');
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

  test('mended by working beside people: the warning comes down, memory missions are offered again, and the run reaches the exit', { timeout: 20_000 }, () => {
    const r = morning();
    floor(r);
    r.step([], 0);
    expect(warnings(r)).toEqual(['mend']);
    const days = playOn(r, (q) => !trustLow(q.people), {}, 10);
    expect(days).toBeGreaterThan(0);
    expect(warnings(r)).not.toContain('mend');
    playOn(r, ended);
    expect(Object.keys(flagsOf(r)).filter((f) => f.startsWith('ask.')).length).toBeGreaterThan(0);
    neverStranded(r, 'mended');
    allOut(r, 'mended');
  });

  test('never mended: the warning is up every morning, the main line still runs to the exit, and at the door ending 3 is out of reach', { timeout: 20_000 }, () => {
    const r = morning();
    let refused = false;
    const plan: Plan = {
      loner: true,
      rescue: 'left',
      morning: (q) => {
        floor(q);
        q.step([], 0);
        expect(warnings(q), `day ${q.day}`).toContain('mend');
      },
      stand: (q) => {
        q.use('lowerGun');
        refused = q.said.includes(REFUSED);
        hitAll(q);
      },
    };
    plan.morning!(r);
    playDay(r, plan);
    playOn(r, ended, plan, 40);
    neverStranded(r, 'never mended');
    expect(Object.keys(flagsOf(r)).filter((f) => f.startsWith('ask.'))).toEqual([]);
    expect(refused).toBe(true);
    allOut(r, 'never mended');
  });
});
