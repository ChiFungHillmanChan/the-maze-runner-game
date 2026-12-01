import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { SaveData } from '../../src/core/save';
import { CAST, type NpcId } from '../../src/people/cast';
import { cameFlag, isAlive } from '../../src/people/lives';
import { placeSpot } from '../../src/people/places';
import { hasFlag } from '../../src/people/state';
import { IVO_FOUND, PELL_TUBE } from '../../src/story/beats/maptube';
import { ABANDON } from '../../src/story/beats/rescue';
import { F, mission, outcomeFlag, type MissionId } from '../../src/story/ids';
import { MISSIONS, missionOutcome, missionStatus } from '../../src/story/missions';
import { NEWCOMERS, foundToast } from '../../src/story/newcomers';
import {
  LATE, PlayRig, beginRescue, board, bringTube, canGive, dayOf, endRescue, heardCount, mainsOpen, neverStranded, newGame, once,
  playOn, toIvo, type Branch, type Plan,
} from './play';

// Each outcome of each main mission, played (spec 9.2, 9.4 and 17; the roadmap's end-to-end test). Two main missions
// have more than one outcome in the graph: the rescue (`home`, `hurt`) and the whisperers (`trust`, `confront`). Each
// outcome is reached through the real beats and talks from a New Game, and what the spec says follows it is read: the
// flags, the trust, who is hurt, and which missions open. Every other main mission has the one outcome, done, and each
// run here walks all of them on its way to the door.

/** The furthest the kept main line goes: the exit door reached (the council and the exit night are retired, beta stage 01). */
const atDoor = (r: PlayRig): boolean => r.done('exit');
/** The old line's main missions past the door: their beats are retired, so no run does them now. */
const RETIRED: readonly MissionId[] = ['council', 'final', 'end'];

const SEED = 1;
const T = CONFIG.TRUST;
const TOVE = NEWCOMERS.find((n) => n.id === 'tove')!;

const status = (r: PlayRig, id: MissionId) => missionStatus(id, r.people.story.flags, r.day, r.book);
const trustOf = (r: PlayRig): Record<NpcId, number> => ({ ...r.people.trust });
const flagsOf = (r: PlayRig): Readonly<Record<string, number>> => r.people.story.flags;

/** A New Game under `plan`, played until the first run is done: the dawn save of the next morning, when the rescue opens. */
const rescueMorning = (plan: Plan): (() => SaveData) =>
  once(() => {
    const r = newGame(SEED, plan);
    playOn(r, (q) => q.done('firstrun'), plan);
    const day = r.day;
    dayOf(r, day + 1);
    expect(mainsOpen(r)).toEqual(['rescue']); // the morning after the one before it is done (spec 9.3)
    return r.saves.get(day)!;
  });

const plain = rescueMorning({});

// ---- the rescue ----

interface Rescued {
  r: PlayRig;
  /** Everyone's trust as Ivo was found, and as the rescue ended. */
  before: Record<NpcId, number>;
  after: Record<NpcId, number>;
  /** The day Ivo was found, where he lay and where his cache is. */
  foundOn: number;
  site: { ivo: number; cache: number };
  /** The forecast the map held as the rescue ended. */
  forecast: number;
}

/**
 * The rescue played one way, with nothing else done on its days (so the trust it moves is its own): out late in the
 * player's zone on each wayfinder's day until someone calls, to Ivo, and on to the rescue's end.
 */
function playRescue(branch: Branch): Rescued {
    const r = PlayRig.resume(SEED, plain());
    for (let tries = 0; ; tries++) {
      dayOf(r, r.day + 1, LATE);
      if (beginRescue(r)) break;
      if (tries > 8) throw new Error('the rescue never began');
    }
    toIvo(r);
    const before = trustOf(r), foundOn = r.day;
    const site = { ivo: r.story.rescue!.ivo, cache: r.story.rescue!.cache };
    endRescue(r, branch);
    // Alone: he waits out the next day at his cache, and walks in at the second dawn.
    for (let d = 0; !r.done('rescue') && d < 3; d++) dayOf(r, r.day + 1);
    expect(r.done('rescue')).toBe(true);
    expect(r.story.rescue).toBeNull();
    return { r, before, after: trustOf(r), foundOn, site, forecast: r.runner.forecast };
}

/** Each way played once, for the tests that only read it. */
const RESCUED: Record<Branch, () => Rescued> = {
  home: once(() => playRescue('home')), lost: once(() => playRescue('lost')), left: once(() => playRescue('left')),
  alone: once(() => playRescue('alone')),
};
const rescued = (branch: Branch): (() => Rescued) => RESCUED[branch];

/** The morning after the rescue ended, on a run of its own, so each test plays on as it likes. */
function morningAfter(branch: Branch): PlayRig {
  const { r } = playRescue(branch);
  dayOf(r, flagsOf(r)[mission('rescue')] + 1);
  return r;
}

/** Whose trust the rescue moved, and by how much. */
const moved = ({ before, after }: Rescued): Partial<Record<NpcId, number>> =>
  Object.fromEntries(CAST.filter((d) => after[d.id] !== before[d.id]).map((d) => [d.id, after[d.id] - before[d.id]]));

describe("the rescue's outcome `home` (spec 9.2, mission 9)", () => {
  test('flags: the mission is done as `home` on the day he is brought in, and never as `hurt`', () => {
    const { r, foundOn } = rescued('home')();
    const flags = flagsOf(r);
    expect(missionOutcome(flags, 'rescue')).toBe('home');
    expect(flags[outcomeFlag('rescue', 'home')]).toBe(flags[mission('rescue')]);
    expect(flags[outcomeFlag('rescue', 'hurt')]).toBeUndefined();
    // The night at his side, and home at its dawn.
    expect(flags[mission('rescue')]).toBe(foundOn);
    expect(flags[F.home]).toBe(foundOn);
  });

  test('trust: Ivo and everyone in the base to see him home trust you more, and nobody less', () => {
    const run = rescued('home')();
    const change = moved(run);
    // His own talk at the stone is a talk like any other; the rest is the rescue's.
    expect(change.ivo).toBe(T.talk + T.rescue);
    const others = Object.entries(change).filter(([id]) => id !== 'ivo');
    expect(others.length).toBeGreaterThanOrEqual(10);
    for (const [id, by] of others) expect(by, id).toBe(Math.min(T.rescue, T.max - run.before[id as NpcId]));
  });

  test('nobody is hurt, and Ivo gives his forecast at once (map stage 2)', () => {
    const { r, forecast } = rescued('home')();
    expect(isAlive(r.people, 'ivo')).toBe(true);
    expect(flagsOf(r)[F.hurt]).toBeUndefined();
    expect(forecast).toBe(CONFIG.MAP.forecast.rescue);
    expect(r.said).not.toContain(IVO_FOUND);
  });

  test('what opens: the whisperers the morning after, and never his map tube', { timeout: 20_000 }, () => {
    const r = morningAfter('home');
    expect(mainsOpen(r)).toEqual(['whisper']);
    expect(board(r).main?.id).toBe('whisper');
    expect(status(r, 'maptube')).toBe('locked');
    // Played on to the door: no morning ever shows the map tube, and Pell's own forecast never comes.
    playOn(r, atDoor);
    expect([...r.dawns, ...r.mornings].filter((d) => d.open.includes('maptube'))).toEqual([]);
    expect(r.done('maptube')).toBe(false);
    expect(r.pellGrants).toEqual([]);
    neverStranded(r, 'home');
    expect(isAlive(r.people, 'ivo')).toBe(true);
  });
});

describe("the rescue's outcome `hurt` (spec 9.2 mission 9, 9.5 and 7.1)", () => {
  const WAYS = ['lost', 'left', 'alone'] as const;

  test.each(WAYS)('%s: the mission is done as `hurt`, never as `home`, and Ivo is alive', (way) => {
    const { r } = rescued(way)();
    const flags = flagsOf(r);
    expect(missionOutcome(flags, 'rescue')).toBe('hurt');
    expect(flags[outcomeFlag('rescue', 'hurt')]).toBe(flags[mission('rescue')]);
    expect(flags[outcomeFlag('rescue', 'home')]).toBeUndefined();
    expect(isAlive(r.people, 'ivo')).toBe(true);
    expect(Object.keys(flags).filter((f) => f.startsWith('dead.'))).toEqual([]);
  });

  test('lost and left: Ivo is the one hurt, on the day of his night out; found at his gate at dawn, he lies at the healer\'s the day after', () => {
    for (const way of ['lost', 'left'] as const) {
      const { r, foundOn } = rescued(way)();
      expect(flagsOf(r)[F.hurt], way).toBe(foundOn);
      const next = morningAfter(way);
      expect(next.said, way).toContain(IVO_FOUND);
      expect(next.day, way).toBe(foundOn + 1);
      const call = next.step([], 0).stage.find((c) => c.id === 'ivo');
      expect(call?.role, way).toEqual({ kind: 'hold', spot: placeSpot('healer', 2), motion: 'lie' });
    }
  });

  test('alone: nobody fetched him, so he walks in at the second dawn, unhurt, and the mission still ends `hurt`', () => {
    const { r, foundOn } = rescued('alone')();
    const flags = flagsOf(r);
    expect(flags['rescue.alone']).toBe(foundOn + 2);
    expect(flags[mission('rescue')]).toBe(foundOn + 2);
    expect(flags[F.hurt]).toBeUndefined();
  });

  test('trust: no jump. Lost and alone move nobody; leaving him costs the six who would have gone out for him', () => {
    for (const way of ['lost', 'alone'] as const) expect(moved(rescued(way)()), way).toEqual({ ivo: T.talk });
    const left = rescued('left')();
    const cost: Partial<Record<NpcId, number>> = { ivo: T.talk };
    for (const id of ABANDON) cost[id] = Math.max(-left.before[id], T.abandon);
    expect(moved(left)).toEqual(cost);
    expect(T.abandon).toBeLessThan(0);
  });

  test.each(WAYS)('%s: no forecast comes with it, and his map tube opens the morning after, beside the whisperers, where he fell', (way) => {
    const { forecast, site } = rescued(way)();
    expect(forecast).toBe(0);
    const r = morningAfter(way);
    expect(mainsOpen(r)).toEqual(['maptube', 'whisper']);
    const b = board(r);
    expect(b.main).toMatchObject({ id: 'maptube', title: "Ivo's map tube", stars: 3 });
    expect(b.more.map((c) => c.id)).toEqual(['whisper']);
    // Left under the stone it lies where he lay; settled in his cache first, it lies there.
    expect(r.story.tube).toEqual({ cell: way === 'left' ? site.ivo : site.cache, carried: false });
  });

  test.each(WAYS)('%s: the tube brought to Pell gives the forecast the morning after (map stage 2), with no trust jump', (way) => {
    const r = morningAfter(way);
    const before = trustOf(r);
    expect(bringTube(r)).toBe(true);
    expect(r.said).toContain(PELL_TUBE);
    expect(trustOf(r)).toEqual(before);
    expect(r.runner.forecast).toBe(0);
    expect(r.story.tube).toBeNull();
    const given = r.day;
    dayOf(r, given + 1);
    expect(r.pellGrants).toEqual([given + 1]);
    expect(r.runner.forecast).toBe(CONFIG.MAP.forecast.pell);
    expect(mainsOpen(r)).toEqual(['whisper']);
  });
});

describe('the newcomer the rescue brings (spec 9.3: Tove comes at the dawn chapter 3 opens; 5.2: a wayfinder finds her at a gate at dawn)', () => {
  /** The morning the whisperers open: Tove has come that day, and her card is up. */
  const come = (way: Branch): PlayRig => {
    const r = morningAfter(way);
    expect(flagsOf(r)[cameFlag('tove')]).toBe(flagsOf(r)[mission('rescue')] + 1);
    expect(board(r).requests.map((c) => c.id)).toContain('meettove');
    return r;
  };

  test.each(['home', 'lost', 'left', 'alone'] as const)('%s: Tove has come the morning the whisperers open, and her card is up', (way) => void come(way));

  test('you are the one who greets her: she waits inside her gate with her finder, and a word with her does The newcomer', () => {
    const r = come('home');
    const staged = r.step([], 0).stage;
    expect(staged.find((c) => c.id === 'tove')?.role).toMatchObject({ kind: 'hold', motion: 'idle' });
    expect(staged.find((c) => c.id === TOVE.finder)?.role).toMatchObject({ kind: 'hold' });
    expect(r.done('meettove')).toBe(false);
    r.talk('tove', 'met.tove');
    r.step([], 0);
    expect(flagsOf(r)[mission('meettove')]).toBe(r.day);
    expect(board(r).requests.map((c) => c.id)).not.toContain('meettove');
  });

  test.each(['lost', 'left', 'alone'] as const)('%s: the base is told a wayfinder found her at her gate at dawn', (way) => {
    expect(come(way).said).toContain(foundToast(TOVE));
  });

  // `home` ends as Ivo walks in, after that dawn's own work, so the newcomers' dawn never sees it: Tove comes on the day's
  // first frame by the beat's catch-up, which tells of one who comes that very morning as the dawn does (E2E-2).
  test('home: the base is told a wayfinder found her at her gate at dawn', () => {
    expect(come('home').said).toContain(foundToast(TOVE));
  });
});

// ---- the whisperers ----

const DACE_WREN: readonly NpcId[] = ['dace', 'wren'];
/** Dace and Wren kept company with and worked beside from the first day: by chapter 3 they trust you. */
const BEFRIENDED: Plan = { also: DACE_WREN, duties: DACE_WREN };
/** The same for Dace alone. */
const DACE_ONLY: Plan = { also: ['dace'], duties: ['dace'] };
/** The trust level at which Dace and Wren hand their pages over (their scripts' `handOver` openers). */
const HAND_OVER_AT = T.levels[1];

/** A New Game under `plan` played to the morning the whisperers open (Ivo brought home), nothing yet done that day. */
function whisperMorning(plan: Plan): PlayRig {
  const r = newGame(SEED, plan);
  playOn(r, (q) => q.done('rescue'), plan);
  dayOf(r, r.day + 1);
  expect(mainsOpen(r)).toEqual(['whisper']);
  return r;
}

/** Played on, the two pages left with their holders, until the morning Wren can be confronted. */
function untilConfront(r: PlayRig, plan: Plan): void {
  const hold: Plan = { ...plan, pages: false };
  playOn(r, (q) => q.tp.phase === 'day' && canGive(q, 'wren', F.confrontWren), hold);
}

describe("the whisperers' outcome `trust` (spec 9.2, mission 12)", () => {
  const run = once(() => {
    const r = whisperMorning(BEFRIENDED);
    const before = trustOf(r), day = r.day;
    for (const id of DACE_WREN) expect(before[id], id).toBeGreaterThanOrEqual(HAND_OVER_AT);
    r.talk('dace', F.pageDace).talk('wren', F.pageWren);
    r.step([], 0);
    return { r, before, after: trustOf(r), day };
  });

  test('flags: both pages are given, nobody is confronted, and the mission is done as `trust`', () => {
    const { r, day } = run();
    const flags = flagsOf(r);
    expect(missionOutcome(flags, 'whisper')).toBe('trust');
    expect(flags[outcomeFlag('whisper', 'trust')]).toBe(day);
    expect(flags[outcomeFlag('whisper', 'confront')]).toBeUndefined();
    for (const f of [F.pageDace, F.pageWren]) expect(flags[f], f).toBe(day);
    for (const f of [F.confrontDace, F.confrontWren]) expect(flags[f], f).toBeUndefined();
    expect([r.run.pages[0], r.run.pages[1]]).toEqual([true, true]);
  });

  test('trust: it costs none (a talk each, as any talk)', () => {
    const { before, after } = run();
    for (const id of DACE_WREN) expect(after[id] - before[id], id).toBe(Math.min(T.talk, T.max - before[id]));
    for (const d of CAST) if (!DACE_WREN.includes(d.id)) expect(after[d.id], d.id).toBe(before[d.id]);
  });

  test('what opens: the six glyphs at once, and Get ready the morning after', { timeout: 20_000 }, () => {
    const { r, day } = run();
    expect(status(r, 'code')).toBe('open');
    expect(status(r, 'ready')).toBe('locked');
    expect(board(r).main?.id).toBe('code');
    const next = PlayRig.resume(SEED, (dayOf(r, day + 1), r.saves.get(day)!));
    dayOf(next, day + 1);
    expect(mainsOpen(next)).toEqual(['ready', 'code']);
    playOn(next, atDoor);
    neverStranded(next, 'trust');
  });
});

describe("the whisperers' outcome `confront` (spec 9.2, mission 12)", () => {
  const run = once(() => {
    const r = whisperMorning({});
    untilConfront(r, {});
    const before = trustOf(r), day = r.day;
    for (const id of DACE_WREN) expect(before[id], id).toBeLessThan(HAND_OVER_AT);
    r.talk('dace', F.confrontDace).talk('wren', F.confrontWren);
    r.step([], 0);
    return { r, before, after: trustOf(r), day };
  });

  test('flags: both pages are taken by confronting their holders, and the mission is done as `confront`', () => {
    const { r, day } = run();
    const flags = flagsOf(r);
    expect(missionOutcome(flags, 'whisper')).toBe('confront');
    expect(flags[outcomeFlag('whisper', 'confront')]).toBe(day);
    expect(flags[outcomeFlag('whisper', 'trust')]).toBeUndefined();
    for (const f of [F.confrontDace, F.confrontWren, F.pageDace, F.pageWren]) expect(flags[f], f).toBe(day);
    expect([r.run.pages[0], r.run.pages[1]]).toEqual([true, true]);
    // What it took: what Sol told and four fragments, or all six.
    expect(heardCount(r)).toBeGreaterThanOrEqual(hasFlag(r.people, F.told) ? CONFIG.OVERHEAR.needed : CONFIG.OVERHEAR.fragments);
  });

  test('trust: each of the two trusts you less for it, and nobody else changes', () => {
    const { before, after } = run();
    expect(T.confront).toBeLessThan(0);
    for (const id of DACE_WREN) expect(after[id] - before[id], id).toBe(T.talk + T.confront);
    for (const d of CAST) if (!DACE_WREN.includes(d.id)) expect(after[d.id], d.id).toBe(before[d.id]);
  });

  test('what opens: the six glyphs at once, Get ready the morning after, and the pages are true ones: the run reaches the door', { timeout: 20_000 }, () => {
    const { r, day } = run();
    expect(status(r, 'code')).toBe('open');
    expect(status(r, 'ready')).toBe('locked');
    const next = PlayRig.resume(SEED, (dayOf(r, day + 1), r.saves.get(day)!));
    dayOf(next, day + 1);
    expect(mainsOpen(next)).toEqual(['ready', 'code']);
    playOn(next, atDoor);
    neverStranded(next, 'confront');
  });
});

describe('the whisperers, one page each way', () => {
  test('Dace hands his over and Wren is confronted for hers: the outcome is `confront`', { timeout: 20_000 }, () => {
    const r = whisperMorning(DACE_ONLY);
    expect(r.people.trust.dace).toBeGreaterThanOrEqual(HAND_OVER_AT);
    expect(r.people.trust.wren).toBeLessThan(HAND_OVER_AT);
    r.talk('dace', F.pageDace);
    r.step([], 0);
    expect(r.run.pages[0]).toBe(true);
    // One page is not the mission: it stays open until both are back in your hand.
    expect(status(r, 'whisper')).toBe('open');
    untilConfront(r, DACE_ONLY);
    r.talk('wren', F.confrontWren);
    r.step([], 0);
    const flags = flagsOf(r);
    expect(missionOutcome(flags, 'whisper')).toBe('confront');
    expect(flags[outcomeFlag('whisper', 'trust')]).toBeUndefined();
    expect(flags[F.confrontDace]).toBeUndefined();
    expect(flags[F.confrontWren]).toBe(r.day);
  });
});

describe('every main mission to the exit door is walked on each outcome', () => {
  test('a run on each rescue outcome does every main mission of its branch, each after what it needs', { timeout: 30_000 }, () => {
    for (const way of ['home', 'lost', 'left', 'alone'] as const) {
      const r = morningAfter(way);
      playOn(r, atDoor, {}, 40);
      neverStranded(r, way);
      const flags = flagsOf(r);
      // The mains as far as the door, which the run stops at: the box opens the morning after it, and the rest are retired.
      const mains = MISSIONS.filter((m) => m.kind === 'main' && (m.id !== 'maptube' || way !== 'home') && !RETIRED.includes(m.id) && m.id !== 'box');
      for (const m of mains) {
        expect(flags[mission(m.id)], `${way}: ${m.id}`).toBeDefined();
        for (const need of m.needs) {
          const id = need.split(':')[0] as MissionId;
          expect(flags[mission(id)], `${way}: ${need} before ${m.id}`).toBeLessThanOrEqual(flags[mission(m.id)]);
        }
      }
      expect(flags[mission('maptube')] === undefined, way).toBe(way === 'home');
      expect(r.reached, way).toEqual([]);
    }
  });
});
