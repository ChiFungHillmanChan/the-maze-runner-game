import { describe, expect, test } from 'vitest';
import type { SaveData } from '../../src/core/save';
import { CAST, type NpcId } from '../../src/people/cast';
import { OWN_HUSK, huskOf } from '../../src/people/husks';
import { isAlive } from '../../src/people/lives';
import { AGREED, STAND_PROMPTS, YOU_FREE } from '../../src/story/beats/exit';
import { recordEnding, type EndingsBook } from '../../src/story/book';
import { allTrust } from '../../src/story/exitStand';
import { GUN_BULLETS } from '../../src/story/gun';
import { mission, type MissionId } from '../../src/story/ids';
import { MISSIONS } from '../../src/story/missions';
import {
  PlayRig, WAYFINDERS, dayOf, finalDusk, hitAll, miss, neverStranded, newGame, once, openDoor, playOn, resolve, standOf, type Plan,
} from './play';

// The exit arithmetic through the real exit beat (spec 8.1 and 17; the roadmap's end-to-end test): one New Game played
// from Found to the council, then, from the dawn save of the exit's day (an exit ending's retry, spec 10.1), one night
// for each of endings 1, 2, 3, 4 and 8's exit half. Each walks from the fire to the door with everyone, opens it, fires
// its shots through the beat, and reads the ending and the roll call. tests/story/exitStand.test.ts has the arithmetic
// alone, and exitBeat.test.ts the beat on a stood-up state; here the state is a played run's own.

const SEED = 1;
/**
 * The run's player has a word with the four wayfinders every evening, and carries each a bowl: ending 3 needs all four
 * to trust you (spec 10.3), and that trust is earned in play, not set.
 */
const FRIEND: Plan = { evening: WAYFINDERS };

/** A New Game played to the council, then slept on to the dawn of the exit's day: that dawn's save. */
const played = once((): { r: PlayRig; exitDawn: SaveData } => {
  const r = newGame(SEED, FRIEND);
  playOn(r, (q) => q.done('council'), FRIEND);
  dayOf(r, r.story.final!.day);
  return { r, exitDawn: r.snapshot() };
});

/** The exit night from that dawn's save, up to the stand: the column has walked, the door is open, the gun is in your hand. */
function atTheDoor(book: EndingsBook = {}): PlayRig {
  const e = PlayRig.resume(SEED, played().exitDawn, book);
  finalDusk(e);
  openDoor(e);
  return e;
}

/** Everyone alive and come, in cast order: who the roll call names. */
const everyone = (r: PlayRig): NpcId[] => CAST.filter((d) => isAlive(r.people, d.id)).map((d) => d.id);

/** The roll call names the column, each once, and you in none of its lists. */
function wholeRoll(e: PlayRig): void {
  const { out, stayed, lost } = e.ending!;
  expect([...out, ...stayed, ...lost].sort()).toEqual([...e.story.final!.column].sort());
}

/** Nothing of the night is saved: the slot still holds the dawn save of the exit's day, for the retry (spec 10.1). */
function retryKept(e: PlayRig): void {
  expect(e.latest.cycle).toBe(played().exitDawn.cycle);
  expect(e.latest.resume).toBeUndefined();
  expect(e.latest.story).toEqual(played().exitDawn.story);
}

describe('the played run reaches the door through the council', () => {
  test('every main mission on its way is done, a mission stood open every morning, and the night is the day after the council', { timeout: 20_000 }, () => {
    const { r, exitDawn } = played();
    for (const id of ['trailer', 'arrival', 'night1', 'place', 'test', 'firstrun', 'rescue', 'whisper', 'ready', 'kill', 'code', 'exit', 'box', 'council'] as const) {
      expect(r.done(id), id).toBe(true);
    }
    expect(r.done('final')).toBe(false);
    neverStranded(r, 'to the council');
    expect(r.story.final).toEqual({ day: r.people.story.flags['m.council'] + 1, live: false, column: [], taken: [] });
    expect(exitDawn.cycle).toBe(r.story.final!.day - 1);
    expect(r.reached).toEqual([]);
  });

  // The game: The root wall, The six glyphs and The exit door open `now`, the moment the one before is done (the mission
  // graph plan's Decision 3), so this run does Get ready, The root wall and The exit door all in one day.
  test.fails('in chapters 2 and 3 each main mission is done on a later day than the one before it: it opens the morning after (spec 9.3)', () => {
    const flags = played().r.people.story.flags;
    const same: string[] = [];
    for (const m of MISSIONS) {
      if (m.kind !== 'main' || (m.chapter !== 2 && m.chapter !== 3) || flags[mission(m.id)] === undefined) continue;
      for (const need of m.needs) {
        const id = need.split(':')[0] as MissionId;
        if (flags[mission(id)] >= flags[mission(m.id)]) same.push(`${m.id} on the day of ${id}`);
      }
    }
    expect(same).toEqual([]);
  });

  test('at the door there are twenty: both newcomers have come, everyone follows, and each has a Husk standing (spec 5.1, 9.3)', () => {
    const e = atTheDoor();
    expect(e.story.final!.column).toEqual(everyone(e));
    expect(e.story.final!.column).toHaveLength(19);
    expect(e.story.final!.column).toEqual(expect.arrayContaining(['tove', 'arlo', 'hollis', 'ivo']));
    const stand = standOf(e);
    expect(stand.bullets).toBe(GUN_BULLETS);
    expect(stand.husks.map((h) => h.id).sort((a, b) => a - b)).toEqual([OWN_HUSK, ...e.story.final!.column.map((id) => huskOf(id))].sort((a, b) => a - b));
    expect(stand.husks).toHaveLength(20);
    expect(stand.people.map((p) => p.id).sort()).toEqual([...e.story.final!.column].sort());
  });
});

describe('the exit arithmetic, played (spec 8.1)', () => {
  test('ending 1, All Together: all twenty bullets hit Husks, and everyone walks out', () => {
    const e = atTheDoor();
    hitAll(e);
    expect(e.done('end')).toBe(false);
    resolve(e);
    expect(e.done('end')).toBe(true);
    expect(e.endNo).toBe(1);
    expect(e.ending).toEqual({ out: everyone(e), stayed: [], lost: [] });
    expect(e.said).toContain(YOU_FREE);
    wholeRoll(e);
    retryKept(e);
  });

  test('ending 2, Someone Missing: one miss leaves nineteen bullets for twenty Husks, and with yours down someone else is stranded', () => {
    const e = atTheDoor();
    miss(e);
    const { husks } = standOf(e);
    const others = husks.filter((h) => h.id !== OWN_HUSK);
    const stranded = others.at(-1)!;
    // Your own, then eighteen of the others: the nineteenth bullet is the last.
    const shots = [husks.find((q) => q.id === OWN_HUSK)!, ...others.slice(0, -1)];
    for (const h of shots.slice(0, -1)) e.fire(h.x, h.z);
    expect(standOf(e)).toMatchObject({ bullets: 1, husks: [{ id: shots.at(-1)!.id }, { id: stranded.id }] });
    e.fire(shots.at(-1)!.x, shots.at(-1)!.z);
    resolve(e);
    expect(e.endNo).toBe(2);
    const left = e.story.final!.column.filter((id) => huskOf(id) === stranded.id);
    expect(left).toHaveLength(1);
    expect(e.ending).toEqual({ out: everyone(e).filter((id) => id !== left[0]), stayed: left, lost: [] });
    wholeRoll(e);
    retryKept(e);
  });

  test('ending 2 again: a shot person is lost, their Husk gone with them, though every other Husk is freed', () => {
    const e = atTheDoor();
    const shot = standOf(e).people.find((p) => p.id === e.story.final!.column[0])!;
    e.fire(shot.x, shot.z);
    const after = standOf(e);
    expect(after.bullets).toBe(GUN_BULLETS - 1);
    expect(after.husks).toHaveLength(19);
    expect(after.husks.map((h) => h.id)).not.toContain(huskOf(shot.id));
    expect(after.people.map((p) => p.id)).not.toContain(shot.id);
    hitAll(e);
    resolve(e);
    expect(e.endNo).toBe(2);
    expect(e.ending).toEqual({ out: everyone(e).filter((id) => id !== shot.id), stayed: [], lost: [shot.id] });
    wholeRoll(e);
    // Nobody dies before the exit, and a death at it ends the night: the save the retry starts from has everyone alive.
    expect(CAST.filter((d) => !isAlive(e.latest.people as PlayRig['people'], d.id))).toEqual([]);
  });

  test('ending 3, Not One Shot: the four wayfinders trust you, you ask everyone not to fire, and all stay', () => {
    const e = atTheDoor();
    // Earned in the run: a word and a bowl each evening, and Ivo brought home.
    expect(allTrust(e.people), JSON.stringify(Object.fromEntries(WAYFINDERS.map((id) => [id, e.people.trust[id]])))).toBe(true);
    e.use('lowerGun');
    expect(e.said).toContain(AGREED);
    expect(e.step([], 0).uses.filter((u) => u.use in STAND_PROMPTS)).toEqual([]);
    resolve(e);
    expect(e.endNo).toBe(3);
    expect(e.ending).toEqual({ out: [], stayed: everyone(e), lost: [] });
    wholeRoll(e);
    retryKept(e);
  });

  test('ending 4, Staying Behind: after a miss the last bullet goes to someone else\'s Husk, and you are the one who stays', () => {
    const e = atTheDoor();
    miss(e);
    const others = standOf(e).husks.filter((h) => h.id !== OWN_HUSK);
    for (const h of others.slice(0, -1)) e.fire(h.x, h.z);
    // The last bullet, with two Husks standing: your own and someone else's.
    expect(standOf(e)).toMatchObject({ bullets: 1 });
    expect(standOf(e).husks.map((h) => h.id).sort((a, b) => a - b)).toEqual([OWN_HUSK, others.at(-1)!.id].sort((a, b) => a - b));
    e.fire(others.at(-1)!.x, others.at(-1)!.z);
    resolve(e);
    expect(e.endNo).toBe(4);
    expect(e.ending).toEqual({ out: everyone(e), stayed: [], lost: [] });
    expect(e.said).not.toContain(YOU_FREE);
    wholeRoll(e);
    retryKept(e);
  });

  test('ending 4 again: with no miss, every other Husk freed and your own bullet kept, you choose to stay behind', () => {
    const e = atTheDoor();
    for (const h of standOf(e).husks) if (h.id !== OWN_HUSK) e.fire(h.x, h.z);
    expect(standOf(e).bullets).toBe(1);
    e.use('stayBehind');
    resolve(e);
    expect(e.endNo).toBe(4);
    expect(e.ending).toEqual({ out: everyone(e), stayed: [], lost: [] });
  });

  test("ending 8's exit half: with 7 and 12 in the book, Husks are left unshot on purpose, their people stay, and you walk out with the bullets kept", () => {
    let book = recordEnding({}, 7, 3).book;
    book = recordEnding(book, 12, 4).book;
    const e = atTheDoor(book);
    const { husks } = standOf(e);
    const others = husks.filter((h) => h.id !== OWN_HUSK);
    const kept = others.slice(-2);
    for (const h of [husks.find((q) => q.id === OWN_HUSK)!, ...others.slice(0, -2)]) e.fire(h.x, h.z);
    expect(standOf(e).bullets).toBe(2);
    e.use('walkOut');
    resolve(e);
    expect(e.endNo).toBe(8);
    const stay = e.story.final!.column.filter((id) => kept.some((h) => h.id === huskOf(id)));
    expect(stay).toHaveLength(2);
    expect(e.ending).toEqual({ out: everyone(e).filter((id) => !stay.includes(id)), stayed: everyone(e).filter((id) => stay.includes(id)), lost: [] });
    wholeRoll(e);
    retryKept(e);
  });

  test('the same shots without 7 and 12 in the book are ending 2: the maker is not yet known (spec 10.4)', () => {
    const e = atTheDoor(recordEnding({}, 7, 3).book);
    const { husks } = standOf(e);
    const others = husks.filter((h) => h.id !== OWN_HUSK);
    for (const h of [husks.find((q) => q.id === OWN_HUSK)!, ...others.slice(0, -2)]) e.fire(h.x, h.z);
    e.use('walkOut');
    resolve(e);
    expect(e.endNo).toBe(2);
    expect(e.ending!.stayed).toHaveLength(2);
  });
});
