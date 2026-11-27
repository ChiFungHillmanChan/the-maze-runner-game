import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { CELL_COUNT, YARD_CENTRE, anchorOf, cellCenter } from '../../src/core/grid';
import type { SaveData } from '../../src/core/save';
import { coreDoorSide } from '../../src/core/sealed';
import { sectorOfCell } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { CAST, type NpcId } from '../../src/people/cast';
import { isAlive } from '../../src/people/lives';
import { scriptFor } from '../../src/people/lines';
import { WHISPERERS } from '../../src/people/routine';
import { runnerStatusOn } from '../../src/people/runner';
import { SPECIALS, hasFlag, trustLevel } from '../../src/people/state';
import { offers, openTalk } from '../../src/people/talk';
import { ABANDON, cacheSpot, slabPose } from '../../src/story/beats/rescue';
import { F, MISSION_IDS, heard, type MissionId } from '../../src/story/ids';
import { MISSIONS, rescueOutcome } from '../../src/story/missions';
import { firstRunRoute, gatesShutIn, homeMetres, rescueSite, rescueWindow, trapCellOk } from '../../src/story/sites';
import { StoryRig, type Want } from './harness';

// The story played through (Phase 4, Task 33): the real beats, scripts and runner life, from the cage to the door, along
// each of the rescue's ways to end. Every playthrough is one rig on one world per seed (P4-PF18); the branches take up
// one run at the rescue's morning, from its dawn save, and each is played once and read by the tests that need it. The
// rig stands in for the game around the beats (tests/story/harness), the talk's act, rescue and name among it.

const SEED = 1;
const W = CONFIG.STORY.windows;
/** Breakfast: everyone is in the base and up, and nobody lies hurt yet (the hurt lie down from the first work stop). */
const MORNING = 50;
/** The runners are home through their gates (routine AT.home is 450) and supper has not begun. */
const EVENING = 460;
/** Late on a runner's day, past RESCUE.minT: the rescue can begin. */
const LATE = CONFIG.RESCUE.minT + 10;
/** The first day of Pell's forecast after a rescue that did not bring Ivo home: MAP.pellDay. */
const PELL_DAY = CONFIG.MAP.pellDay;
/** P4-X19: a freed Ivo nobody fetched walks home at the second dawn after the one that freed him. */
const OWN_WAY_DAWNS = 2;

/** The trust level Mara's route special unlocks at (P4-X15 has the guided run unlock it below that). */
const MARA_LEVEL = SPECIALS.mara!.level;
/** The level at which Dace and Wren hand their pages over (their scripts' `handOver` openers, C17). */
const HAND_OVER = 2;

const at = (day: number, t: number): TimePoint => ({ day, phase: 'day', t });

/** The people the player keeps company with every morning. */
const FRIENDS: readonly NpcId[] = ['rook', 'pell', 'kit', 'bram', 'ewan', 'juno', 'tamsin', 'fen'];
/** The duties worked with each, every day: their duty trust (people/tasks). */
const DUTIES: readonly NpcId[] = ['bram', 'ewan', 'juno', 'tamsin', 'fen'];

type Branch = 'home' | 'lost' | 'left' | 'alone';
/** How pages 1 and 2 are had: handed over at trust, or taken by confronting with what Sol told, or with all six fragments. */
type Pages = 'trust' | 'sol' | 'ears';

// ---- moving through the days ----

/** Sleeps on to day `d` (each night skipped to its dawn, as a bed does), then stands at `t` of its day, a frame in. */
function dayOf(r: StoryRig, d: number, t = MORNING): void {
  while (r.day < d || r.tp.phase !== 'day') {
    if (r.tp.phase === 'dawn') r.jump(at(r.day + 1, 0));
    else r.jump({ day: r.day, phase: 'dawn', t: 0 });
  }
  if (r.tp.t < t) r.jump(at(d, t));
  r.step([], 0); // a frame with the staging of the one before in place
}

/**
 * A plain morning: a word with each friend about (the first step of their story once they will tell it), the day's
 * duties, and on a runner's day Pell's mark for the run.
 */
function routine(r: StoryRig, also: readonly NpcId[]): void {
  for (const id of [...FRIENDS, ...also]) {
    if (!isAlive(r.people, id) || !r.canTalk(id)) continue;
    const first = `story.${id}.1`;
    r.talk(id, !hasFlag(r.people, first) && canGive(r, id, first) ? first : undefined);
  }
  for (const id of DUTIES) r.duty(id);
  if (runnerStatusOn(r.runner, r.day) !== 'none') r.duty('pell'); // RunnerSystem's mark at dusk for a run done
}

/** Each day after this one up to and including `last`, with the morning routine. */
function liveUntil(r: StoryRig, last: number, also: readonly NpcId[]): void {
  for (let d = r.day + 1; d <= last; d++) {
    dayOf(r, d);
    routine(r, also);
  }
}

/** Whether a talk with `npc` could give `want` now (the talk's offers, in the context the rig gives it). */
const canGive = (r: StoryRig, npc: NpcId, want: Want): boolean =>
  offers(scriptFor(npc), r.talkCtx(npc), typeof want === 'string' ? { flag: want } : want) !== null;

// ---- Act 1 ----

/** From the cage to the first run: the rules, a place among the duties, the first night, the test, the name, Mara's run. */
function actOne(r: StoryRig, also: readonly NpcId[]): void {
  r.step();
  r.settle();
  expect(r.scenes).toEqual(['trailer', 'arrival']);
  expect(r.asked).toBe('rook');
  r.talk('rook', F.rules);
  r.step();
  expect(r.done('arrival')).toBe(true);
  for (const id of [...FRIENDS, ...also]) if (id !== 'rook') r.talk(id, `met.${id}`);
  for (const id of ['bram', 'tamsin', 'juno'] as const) r.duty(id);
  r.step();
  expect(r.done('place')).toBe(true);
  dayOf(r, 1, EVENING);
  r.talk('mara', 'met.mara').talk('mara', 'mara.asked');
  r.talk('ivo', 'met.ivo');
  r.jump({ day: 1, phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 });
  r.settle();
  expect(r.done('night1')).toBe(true);

  liveUntil(r, CONFIG.RUNNER_TEST.day - 1, also);
  // The test's day: Mara sets it, and the pass brings back the name, then the welcome.
  dayOf(r, CONFIG.RUNNER_TEST.day, EVENING);
  routine(r, also);
  r.talk('mara', F.test);
  r.step();
  r.settle();
  expect(r.scenes.at(-1)).toBe('testIntro');
  r.passTest(CONFIG.STORY.fastTest - 1);
  r.settle();
  expect(r.story.name).not.toBeNull();
  expect(r.scenes.slice(-2)).toEqual(['nameFlash', 'welcome']);
  expect(r.done('test') && hasFlag(r.people, F.fast)).toBe(true);

  // The day after: Mara waits at the gate in the morning, and takes the player out to the first landmark and back.
  dayOf(r, CONFIG.RUNNER_TEST.day + 1);
  routine(r, also);
  expect(runnerStatusOn(r.runner, r.day)).toBe('first');
  const before = r.people.trust.mara;
  r.talk('mara', { signal: 'firstRun' });
  r.step();
  r.settle();
  expect(r.scenes.at(-1)).toBe('firstRun');
  const route = firstRunRoute(r.world, wallsAt(r.world, r.tp, r.run));
  r.atCell(route.cells.at(-1)!).step();
  expect(r.done('firstrun')).toBe(false);
  r.atCell(YARD_CENTRE).step();
  expect(r.done('firstrun')).toBe(true);
  // P4-X15: the guided run is the deed Mara's route names, so it unlocks with it, whatever her trust.
  expect(hasFlag(r.people, 'special.mara')).toBe(true);
  expect(trustLevel(before)).toBeLessThan(MARA_LEVEL);
}

// ---- the rescue ----

/** A cell of the player's zone where the rescue can begin now: the way home inside its window, and a site for Ivo. */
function rescueStart(r: StoryRig): number | null {
  const walls = wallsAt(r.world, r.tp, r.run), zone = r.zone;
  if (zone === null) return null;
  for (let cell = 0; cell < CELL_COUNT; cell += 7) {
    if (sectorOfCell(cell) !== zone || !rescueWindow(homeMetres(walls, cell), gatesShutIn(r.tp))) continue;
    if (rescueSite(r.world, walls, cell, zone, r.seed, r.day)) return cell;
  }
  return null;
}

/** Out in the player's zone late on each runner's day until someone calls; then to Ivo, found under the stone. */
function findIvo(r: StoryRig): void {
  for (;;) {
    dayOf(r, r.tp.phase === 'day' && r.tp.t <= LATE ? r.day : r.day + 1, LATE);
    const start = rescueStart(r);
    if (start !== null) r.atCell(start).step();
    if (r.story.rescue) break;
    if (r.day >= W.whisper) throw new Error('the rescue never began');
  }
  r.atCell(r.story.rescue!.ivo).step();
  expect(r.story.rescue!.phase).toBe('pinned');
  r.settle();
  expect(r.scenes.at(-1)).toBe('rescueFound');
  expect(r.asked).toBe('ivo');
}

/** Helps him to the cache and settles him in: the night is to be got through. */
function settleIvo(r: StoryRig): void {
  r.talk('ivo', F.help);
  r.step([], 0);
  expect(r.story.rescue!.phase).toBe('carried');
  const slab = slabPose(wallsAt(r.world, r.tp, r.run), r.story.rescue!.slab);
  r.at(slab.x, slab.z).use('cache');
  r.settle();
  expect(r.story.rescue!.phase).toBe('cached');
}

const cacheOf = (r: StoryRig): { x: number; z: number } => cacheSpot(wallsAt(r.world, r.tp, r.run), r.story.rescue!.cache);

/** The rescue from its call to its end, one way. */
function rescue(r: StoryRig, branch: Branch, also: readonly NpcId[]): void {
  findIvo(r);
  const day = r.day;
  if (branch === 'left') {
    r.talk('ivo', F.leave);
    r.atCell(YARD_CENTRE).step();
  } else if (branch === 'home') {
    settleIvo(r);
    // The night at his side, then the morning: he comes out to the player, follows and is brought in (P4-X19's home).
    const c = cacheOf(r);
    r.at(c.x, c.z).jump({ day, phase: 'night', t: 30 });
    r.step();
    r.jump({ day, phase: 'dawn', t: 0 });
    r.settle();
    expect(r.story.rescue!.phase).toBe('free');
    r.step();
    r.atCell(YARD_CENTRE).step();
  } else if (branch === 'lost') {
    settleIvo(r);
    // Home without him; a Husk at the cache in the night, with nobody to keep it off.
    const c = cacheOf(r);
    r.atCell(YARD_CENTRE).jump({ day, phase: 'night', t: 30 });
    r.huskAt(c.x, c.z);
    r.step();
    expect(r.story.rescue!.phase).toBe('lost');
    r.jump({ day, phase: 'dawn', t: 0 });
  } else {
    settleIvo(r);
    // Home, and never back for him: freed at the dawn, he waits out the next and walks in on his own at the second.
    r.atCell(YARD_CENTRE).jump({ day, phase: 'dawn', t: 0 });
    expect(r.story.rescue!.phase).toBe('free');
    for (let d = day + 1; r.story.rescue && d <= day + 3; d++) {
      dayOf(r, d);
      routine(r, also);
      r.jump({ day: d, phase: 'dawn', t: 0 });
    }
  }
  r.settle();
  expect(r.done('rescue')).toBe(true);
  expect(r.story.rescue).toBeNull();
}

// ---- Act 3 ----

/** The middle of the whisperers at their meeting now, or null while they are not all standing at it. */
function meeting(r: StoryRig): { x: number; z: number } | null {
  const at = r.staged.filter((p) => WHISPERERS.includes(p.id) && p.activity === 'meet' && p.gait === 'still');
  if (at.length < WHISPERERS.length) return null;
  return { x: at.reduce((s, p) => s + p.x, 0) / at.length, z: at.reduce((s, p) => s + p.z, 0) / at.length };
}

const heardCount = (r: StoryRig): number =>
  Array.from({ length: CONFIG.OVERHEAR.fragments }, (_, i) => heard(i + 1)).filter((f) => hasFlag(r.people, f)).length;

/** Crouched by today's meeting, unseen, long enough to catch the day's fragment. */
function overhear(r: StoryRig): void {
  for (let t = 300; t <= 420 && !meeting(r); t += 10) r.jump(at(r.day, t));
  const spot = meeting(r);
  if (!spot) throw new Error(`no meeting on day ${r.day}`);
  const before = heardCount(r);
  r.at(spot.x + 2, spot.z);
  r.player.crouched = true;
  for (let s = 0; s <= CONFIG.OVERHEAR.seconds; s++) r.step();
  r.player.crouched = false;
  expect(heardCount(r)).toBe(before + 1);
}

/** Sol's story, a step a day after the rescue: his first words, then what he saw. */
function solSpeaks(r: StoryRig, also: readonly NpcId[]): void {
  r.talk('sol', 'story.sol.2');
  dayOf(r, r.day + 1);
  routine(r, also);
  r.talk('sol', 'story.sol.3');
}

/** What the playthrough noted on the way, for the tests that read it. */
interface Notes {
  /** The day the rescue ended, and the trust the six had in the player before and after it. */
  rescuedOn: number;
  six: { before: number[]; after: number[] };
  /** The forecast the map held at the end of the day before Pell's day, and right after the rescue. */
  forecastBeforePellDay: number;
  forecastAfterRescue: number;
  /** In Act 3 with Sol's third step told but nothing overheard: whether his last step (and its scene) could be had. */
  solToldBeforeHeard: boolean | null;
  /** Each whisperer's trust level as their page was handed over or taken. */
  pageLevels: { dace: number; wren: number };
  /** The final run's dusk save. */
  dusk: SaveData;
}

/** The whisperers, the pages, the fire and the exit: Act 3 from Kit's tip to the core door and the way out. */
function actThree(r: StoryRig, pages: Pages, also: readonly NpcId[], notes: Pick<Notes, 'solToldBeforeHeard' | 'pageLevels'>): void {
  dayOf(r, W.whisper);
  routine(r, also);
  notes.solToldBeforeHeard = hasFlag(r.people, 'story.sol.3') ? canGive(r, 'sol', F.told) : null;
  r.talk('kit', F.tip);
  const fragments = pages === 'ears' ? CONFIG.OVERHEAR.fragments : CONFIG.OVERHEAR.needed;
  for (;;) {
    overhear(r);
    if (heardCount(r) >= fragments) break;
    dayOf(r, r.day + 1);
    routine(r, also);
  }
  expect(r.done('whisper')).toBe(true);
  if (pages === 'sol') {
    dayOf(r, r.day + 1);
    routine(r, also);
    r.talk('sol', F.told);
    r.step([], 0);
    r.settle();
    expect(r.scenes.at(-1)).toBe('storySol');
  }
  for (const [id, page, confront] of [['dace', F.pageDace, F.confrontDace], ['wren', F.pageWren, F.confrontWren]] as const) {
    if (!hasFlag(r.people, `met.${id}`)) r.talk(id, `met.${id}`);
    if (pages === 'trust') {
      // Their trust earned, the next of their story's steps brings them to the level that hands the page over.
      while (trustLevel(r.people.trust[id]) < HAND_OVER) r.talk(id, `story.${id}.2`);
    }
    notes.pageLevels[id] = trustLevel(r.people.trust[id]);
    r.talk(id, pages === 'trust' ? page : confront);
  }
  r.step([], 0);
  expect([r.run.pages[0], r.run.pages[1]]).toEqual([true, true]);

  // The fire: Ewan builds from the stores, a trap set in a dead end is lit after dark, a Husk burns, its core opens the door.
  r.duty('bram', { resin: CONFIG.FIRE.resin }); // the woodcutter's resin
  r.talk('ewan', { signal: 'buildTrap' });
  r.step([], 0);
  expect(r.done('ready')).toBe(true);
  const walls = wallsAt(r.world, r.tp, r.run);
  let trap = -1;
  for (let c = 0; c < CELL_COUNT && trap < 0; c++) if (trapCellOk(r.world, walls, c)) trap = c;
  r.atCell(trap).use('trapSet');
  r.jump({ day: r.day, phase: 'night', t: 20 });
  r.use('trapLight');
  const centre = cellCenter(trap);
  r.huskAt(centre.x, centre.z);
  r.step();
  r.settle();
  expect(r.story.core).toEqual({ cell: trap });
  r.use('coreTake');
  const sealed = r.world.base.sealed;
  const socket = anchorOf(sealed.outside, coreDoorSide(sealed));
  r.at(socket.x, socket.z).use('socket');
  r.settle();
  expect(r.run.coreDoorOpen && r.done('kill')).toBe(true);
  r.atCell(r.world.exit.cell).step();
  expect(r.done('exit')).toBe(true);
  // Pages 3 to 6, as Phase 1's own pickups take them.
  for (let p = 3; p <= CONFIG.PAGES; p++) r.run.pages[p - 1] = true;
  r.atCell(YARD_CENTRE).step([], 0);
  expect(r.done('code')).toBe(true);
}

// ---- Act 4 ----

/** The council on its first day, and the choice of `when`. */
function council(r: StoryRig, also: readonly NpcId[], when: 'tonight' | 'tomorrow' = 'tonight'): void {
  liveUntil(r, W.council, also);
  r.talk('rook', F.council);
  r.step([], 0);
  r.settle();
  expect(r.scenes.at(-1)).toBe('council');
  expect(r.asked).toBe('rook');
  r.talk('rook', F[when]);
  r.step([], 0);
  expect(r.done('council')).toBe(true);
  expect(r.story.final?.day).toBe(when === 'tonight' ? r.day : r.day + 1);
}

/** The final run's dusk: the column forms in the base, and the run's save is taken. */
function finalDusk(r: StoryRig): void {
  r.atCell(YARD_CENTRE).jump({ day: r.story.final!.day, phase: 'dusk', t: 1 });
  r.settle();
  expect(r.story.final?.live).toBe(true);
  expect(r.latest.resume).toBe('dusk');
}

/** Through the door: the ending plays, and the story is over. */
function win(r: StoryRig): void {
  r.atCell(r.world.exit.cell).openExit();
  r.settle();
  expect(r.done('final') && r.done('end')).toBe(true);
  expect(r.ending).not.toBeNull();
}

// ---- the playthroughs ----

const once = <T>(f: () => T): (() => T) => {
  let v: T | undefined;
  return () => (v ??= f());
};

/** A New Game played to the rescue window's first morning. */
function toRescue(seed: number, also: readonly NpcId[]): StoryRig {
  const r = new StoryRig(seed);
  actOne(r, also);
  liveUntil(r, W.rescue, also);
  return r;
}

const RESCUE_MORNING = W.rescue - 1; // the cycle whose dawn save opens the rescue window's first day
/** Dace and Wren, kept company with from the first day: the run whose pages are handed over at trust. */
const WHISPERER_FRIENDS: readonly NpcId[] = ['dace', 'wren'];

/** The rest of a run from the rescue window's morning: the rescue, Act 3 and Act 4, through the door. */
function playOn(r: StoryRig, branch: Branch, pages: Pages, also: readonly NpcId[]): Notes {
  const six = { before: ABANDON.map((id) => r.people.trust[id]), after: [] as number[] };
  rescue(r, branch, also);
  const rescuedOn = r.day;
  six.after = ABANDON.map((id) => r.people.trust[id]);
  const forecastAfterRescue = r.runner.forecast;
  if (pages === 'sol') solSpeaks(r, also);
  liveUntil(r, PELL_DAY - 1, also);
  r.jump({ day: PELL_DAY - 1, phase: 'dusk', t: 1 });
  const forecastBeforePellDay = r.runner.forecast;
  const notes = { solToldBeforeHeard: null, pageLevels: { dace: -1, wren: -1 } };
  actThree(r, pages, also, notes);
  council(r, also);
  finalDusk(r);
  const dusk = r.snapshot();
  win(r);
  return { rescuedOn, six, forecastAfterRescue, forecastBeforePellDay, dusk, ...notes };
}

/**
 * Help, home: a New Game played through from the cage with no reload, so the order its missions were done in is its
 * own. Dace and Wren are only met: their pages are taken by confronting them with what Sol told.
 */
const home = once(() => {
  const r = toRescue(SEED, []);
  return { r, ...playOn(r, 'home', 'sol', []) };
});

/** A New Game with Dace and Wren for friends, to the rescue window's morning: the branches whose pages come by trust. */
const befriended = once(() => toRescue(SEED, WHISPERER_FRIENDS));

/** A branch taken up from a playthrough's rescue morning (its dawn save, as Continue would). */
const branch = (b: Branch, pages: Pages, from: () => StoryRig): (() => { r: StoryRig } & Notes) =>
  once(() => {
    const also = pages === 'trust' ? WHISPERER_FRIENDS : [];
    const r = new StoryRig(SEED, from().saves.get(RESCUE_MORNING)!);
    dayOf(r, W.rescue);
    routine(r, also);
    return { r, ...playOn(r, b, pages, also) };
  });
const lostRun = branch('lost', 'ears', () => home().r);
const leftRun = branch('left', 'trust', befriended);
const aloneRun = branch('alone', 'trust', befriended);

/** Every mission is done, and each after every one it needs. */
function inOrder(order: readonly MissionId[]): void {
  expect([...order].sort()).toEqual([...MISSION_IDS].sort());
  for (const m of MISSIONS) for (const need of m.needs) expect(order.indexOf(need), `${need} before ${m.id}`).toBeLessThan(order.indexOf(m.id));
}

/** The ending's roll call is the cast, once each: the column's living out, the dead lost, everyone else stayed. */
function consistentEnding(r: StoryRig): void {
  const e = r.ending!;
  expect([...e.out, ...e.stayed, ...e.lost].sort()).toEqual(CAST.map((d) => d.id).sort());
  expect(e.lost).toEqual(CAST.filter((d) => !isAlive(r.people, d.id)).map((d) => d.id));
  expect(e.out).toEqual(r.story.final!.column.filter((id) => isAlive(r.people, id)));
  for (const id of e.out) expect(trustLevel(r.people.trust[id])).toBeGreaterThanOrEqual(CONFIG.FINAL.trustLevel);
  expect(e.out.length).toBeGreaterThan(0);
}

describe("the rescue's branches, played to the door", () => {
  test('help, home: every mission is done in order, the forecast is the rescue\'s and Pell\'s never comes, and the ending is consistent', { timeout: 15_000 }, () => {
    const { r, forecastAfterRescue } = home();
    inOrder(r.doneOrder);
    expect(rescueOutcome(r.people.story.flags)).toBe('home');
    expect(hasFlag(r.people, 'rescue.alone')).toBe(false);
    expect(isAlive(r.people, 'ivo')).toBe(true);
    expect(forecastAfterRescue).toBe(CONFIG.MAP.forecast.rescue);
    // Pell trusts the player enough to give it, and still never does: the rescue's came first.
    expect(trustLevel(r.people.trust.pell)).toBeGreaterThanOrEqual(SPECIALS.pell!.level);
    expect(r.pellGrants).toEqual([]);
    consistentEnding(r);
    expect(r.ending!.lost).toEqual([]);
    expect(r.ending!.out).toContain('ivo');
  });

  test('help, lost: Ivo is not alive, Sol talks, Pell gives the forecast from day 22, the run still ends', { timeout: 15_000 }, () => {
    const { r, forecastBeforePellDay } = lostRun();
    expect(rescueOutcome(r.people.story.flags)).toBe('lost');
    expect(isAlive(r.people, 'ivo')).toBe(false);
    expect(openTalk(scriptFor('sol'), r.talkCtx('sol'))?.kind).toBe('talk');
    expect(forecastBeforePellDay).toBe(0);
    expect(r.pellGrants).toEqual([PELL_DAY]);
    expect(r.runner.forecast).toBe(CONFIG.MAP.forecast.pell);
    expect(r.done('end')).toBe(true);
    consistentEnding(r);
    expect(r.ending!.lost).toEqual(['ivo']);
  });

  test('leave: Ivo is not alive, trust drops with the six, Sol stays silent, Pell\'s forecast from day 22, pages 1–2 by trust, the run ends', { timeout: 15_000 }, () => {
    const { r, six, forecastBeforePellDay, pageLevels } = leftRun();
    expect(rescueOutcome(r.people.story.flags)).toBe('left');
    expect(isAlive(r.people, 'ivo')).toBe(false);
    expect(six.after).toEqual(six.before.map((v) => Math.max(0, v + CONFIG.TRUST.abandon)));
    expect(openTalk(scriptFor('sol'), r.talkCtx('sol'))?.kind).toBe('silent');
    expect(() => r.talk('sol', 'story.sol.2')).toThrow(/says nothing/);
    expect(forecastBeforePellDay).toBe(0);
    expect(r.pellGrants).toEqual([PELL_DAY]);
    expect(pageLevels).toEqual({ dace: HAND_OVER, wren: HAND_OVER });
    expect(hasFlag(r.people, F.confrontDace) || hasFlag(r.people, F.confrontWren)).toBe(false);
    expect(r.done('end')).toBe(true);
    consistentEnding(r);
  });

  test('alone: a freed Ivo nobody fetched walks home at the second dawn, with no forecast of the rescue\'s; Pell\'s follows from day 22', { timeout: 15_000 }, () => {
    const { r, rescuedOn, forecastAfterRescue, forecastBeforePellDay } = aloneRun();
    const flags = r.people.story.flags;
    expect(rescueOutcome(flags)).toBe('home');
    expect(flags['rescue.alone']).toBe(rescuedOn);
    expect(rescuedOn - flags['rescue.freed']).toBe(OWN_WAY_DAWNS);
    expect(isAlive(r.people, 'ivo')).toBe(true);
    expect(forecastAfterRescue).toBe(0);
    expect(forecastBeforePellDay).toBe(0);
    expect(r.pellGrants).toEqual([PELL_DAY]);
    consistentEnding(r);
  });
});

/** A New Game on `seed` played to its end along the help, home branch: one more world for the council's reach. */
const playSeed = (seed: number): (() => StoryRig) =>
  once(() => {
    const r = toRescue(seed, []);
    playOn(r, 'home', 'sol', []);
    return r;
  });
const SEEDS = [playSeed(2), playSeed(3)];

/** A rig taken up from `from`'s dawn save of `cycle`, the morning of day cycle + 1. */
const morningOf = (from: StoryRig, cycle: number): StoryRig => new StoryRig(from.seed, from.saves.get(cycle)!);

/** The final run's last follower now, where they stand, and a Husk on them. */
function takeLast(r: StoryRig): NpcId {
  r.step();
  r.step(); // the column stands where the escort puts it
  const f = r.story.final!;
  const last = f.column.filter((id) => !f.taken.includes(id)).at(-1)!;
  const p = r.staged.find((q) => q.id === last)!;
  r.huskAt(p.x, p.z);
  r.step();
  return last;
}

describe('deaths and reloads', () => {
  test("death on the rescue night reloads the morning and Ivo's choice is offered again", () => {
    const r = morningOf(home().r, RESCUE_MORNING);
    findIvo(r);
    const day = r.day;
    settleIvo(r);
    r.jump({ day, phase: 'night', t: 30 });
    expect(r.story.rescue?.phase).toBe('cached');
    const caught = r.run.caught;
    r.restore(r.snapshot()); // the maze takes the player at Ivo's cache
    // The morning of the rescue's day, from its dawn save: nothing of the rescue happened.
    expect(r.tp).toEqual({ day: RESCUE_MORNING, phase: 'dawn', t: 0 });
    expect(r.run.caught).toBe(caught + 1);
    expect(r.story.rescue).toBeNull();
    for (const flag of [F.found, F.help, F.leave, 'rescue.tried']) expect(hasFlag(r.people, flag), flag).toBe(false);
    expect(isAlive(r.people, 'ivo')).toBe(true);
    // The same day calls again, and he puts the same choice.
    findIvo(r);
    expect(r.day).toBe(day);
    expect(canGive(r, 'ivo', F.help) && canGive(r, 'ivo', F.leave)).toBe(true);
    settleIvo(r);
  });

  test('dying in the final run reloads the dusk save and the column is whole again', () => {
    const { dusk } = home();
    const r = new StoryRig(SEED, dusk);
    const column = [...r.story.final!.column];
    expect(column.length).toBeGreaterThan(1);
    const last = takeLast(r);
    expect(r.story.final!.taken).toEqual([last]);
    expect(isAlive(r.people, last)).toBe(false);
    r.restore(r.snapshot()); // caught in the run
    // The death's save keeps the story block and the dusk resume (Task 2): the run takes up at its dusk, its column whole.
    expect(r.latest.resume).toBe('dusk');
    expect(r.latest.story).toEqual(dusk.story);
    expect(r.latest.caught).toBe(dusk.caught + 1);
    expect(r.tp).toEqual({ day: dusk.cycle, phase: 'dusk', t: 0 });
    expect(r.story.final).toEqual({ day: dusk.cycle, live: true, column, taken: [] });
    expect(isAlive(r.people, last)).toBe(true);
    win(r);
    expect(r.ending!.out).toEqual(column);
  });

  test('a taken follower is lost in the ending', () => {
    const r = new StoryRig(SEED, home().dusk);
    const column = [...r.story.final!.column];
    const last = takeLast(r);
    win(r);
    expect(r.ending!.lost).toContain(last);
    expect(r.ending!.out).toEqual(column.filter((id) => id !== last));
    consistentEnding(r);
  });
});

describe('the pages, and what Sol knows', () => {
  test('the confront route gives both pages without level 2', () => {
    // With what Sol told and four fragments (help, home), and with all six and no word from Sol (help, lost).
    for (const [{ r, pageLevels }, fragments, sol] of [[home(), CONFIG.OVERHEAR.needed, true], [lostRun(), CONFIG.OVERHEAR.fragments, false]] as const) {
      expect(pageLevels.dace).toBeLessThan(HAND_OVER);
      expect(pageLevels.wren).toBeLessThan(HAND_OVER);
      for (const flag of [F.confrontDace, F.confrontWren, F.pageDace, F.pageWren]) expect(hasFlag(r.people, flag), flag).toBe(true);
      expect(heardCount(r)).toBe(fragments);
      expect(hasFlag(r.people, F.told)).toBe(sol);
      expect([r.run.pages[0], r.run.pages[1]]).toEqual([true, true]);
    }
  });

  test("Sol's last step, and his scene, wait on the first fragment heard (kept for Task 12)", () => {
    const { r, solToldBeforeHeard } = home();
    expect(solToldBeforeHeard).toBe(false);
    const flags = r.people.story.flags;
    expect(flags[F.told]).toBeGreaterThanOrEqual(flags[heard(1)]);
    expect(r.scenes.filter((id) => id === 'storySol')).toHaveLength(1);
  });
});

describe('the rulings the beats keep', () => {
  test("P4-X15: Mara's route unlocks at the guided first run, below her special's trust", () => {
    const { r } = home();
    const flags = r.people.story.flags;
    expect(flags['special.mara']).toBe(flags['m.firstrun']);
    expect(trustLevel(r.people.trust.mara)).toBeLessThan(MARA_LEVEL);
  });

  test("P4-X37: Mara's first run is offered by day only", () => {
    const r = morningOf(home().r, CONFIG.RUNNER_TEST.day);
    dayOf(r, CONFIG.RUNNER_TEST.day + 1);
    expect(canGive(r, 'mara', { signal: 'firstRun' })).toBe(true);
    r.jump({ day: r.day, phase: 'dusk', t: 5 });
    r.step([], 0);
    expect(r.canTalk('mara')).toBe(true);
    expect(canGive(r, 'mara', { signal: 'firstRun' })).toBe(false);
    // A signal that comes after dark all the same is turned down, with her word for it, and no run.
    const out = r.step([{ kind: 'signal', signal: 'firstRun', npc: 'mara' }], 0);
    expect(out.cues.some((c) => c.kind === 'say' && c.who === 'mara')).toBe(true);
    r.settle();
    expect(r.scenes).not.toContain('firstRun');
  });

  test('P4-X32: the whisperers meet by day, from t 300 to 420', () => {
    const r = morningOf(home().r, W.whisper - 1);
    for (let d = W.whisper; d < W.whisper + 2; d++) {
      dayOf(r, d, 0);
      const met: number[] = [];
      for (let t = 200; t <= 500; t += 10) {
        r.jump(at(d, t));
        if (meeting(r)) met.push(t);
      }
      expect(met.length).toBeGreaterThan(0);
      expect(Math.min(...met)).toBeGreaterThanOrEqual(300);
      expect(Math.max(...met)).toBeLessThan(420);
      r.jump({ day: d, phase: 'dusk', t: 30 });
      expect(meeting(r)).toBeNull();
    }
  });

  test('P4-X18 and P4-X20: the final run starts only at dusk or night, and the sleepers are in its column', () => {
    const r = morningOf(home().r, W.council - 1);
    council(r, [], 'tomorrow');
    const day = r.story.final!.day;
    // Tonight is not its night; nor its own day by daylight; nor its dawn, after a wake that slept the night through.
    r.atCell(YARD_CENTRE).jump({ day: day - 1, phase: 'dusk', t: 30 });
    expect(r.story.final!.live).toBe(false);
    dayOf(r, day, 300);
    expect(r.story.final!.live).toBe(false);
    r.jump({ day, phase: 'dawn', t: 5 });
    expect(r.story.final!.live).toBe(false);
    dayOf(r, day + 1, 300);
    expect(r.story.final!.live).toBe(false);
    // The next night, with the base asleep: it starts, and those asleep who trust the player wake and join.
    r.jump({ day: day + 1, phase: 'night', t: 60 });
    expect(r.story.final!.live).toBe(true);
    const asleep = r.staged.filter((p) => p.activity === 'sleep').map((p) => p.id);
    const trusted = asleep.filter((id) => trustLevel(r.people.trust[id]) >= CONFIG.FINAL.trustLevel);
    expect(trusted.length).toBeGreaterThan(0);
    for (const id of trusted) expect(r.story.final!.column).toContain(id);
    win(r);
  });
});

describe('the name', () => {
  test('a sprint slam in the base before the test brings the name early, and the pass then plays its own scene', () => {
    const r = morningOf(home().r, CONFIG.RUNNER_TEST.day - 1);
    dayOf(r, CONFIG.RUNNER_TEST.day, EVENING);
    expect(r.story.name).toBeNull();
    expect(hasFlag(r.people, F.test)).toBe(false);
    // Before the test is even set: the slam brings the flash, then the entry, and no welcome.
    r.slam(true);
    r.settle();
    expect(r.scenes).toEqual(['nameFlash']);
    expect(r.story.name).not.toBeNull();
    r.talk('mara', F.test);
    r.step();
    r.settle();
    r.passTest(CONFIG.RUNNER_TEST.limit - 1);
    r.settle();
    expect(r.scenes).toEqual(['nameFlash', 'testIntro', 'testPass']);
    expect(hasFlag(r.people, F.fast)).toBe(false);
  });
});

describe('every way through', () => {
  test('seeds 1..3 reach the council', { timeout: 15_000 }, () => {
    for (const r of [home().r, ...SEEDS.map((s) => s())]) {
      expect(r.done('council'), `seed ${r.seed}`).toBe(true);
      expect(r.scenes, `seed ${r.seed}`).toContain('council');
      expect(r.done('end'), `seed ${r.seed}`).toBe(true);
    }
  });

  test('no state strands the player: at every dawn of every branch some mission is open or opens on a later day', { timeout: 15_000 }, () => {
    const rigs = [home().r, lostRun().r, leftRun().r, aloneRun().r, befriended(), ...SEEDS.map((s) => s())];
    let dawns = 0;
    for (const r of rigs) {
      for (const d of r.dawns) {
        expect(d.open.length + d.later.length, `seed ${r.seed}, day ${d.day}`).toBeGreaterThan(0);
        dawns++;
      }
    }
    expect(dawns).toBeGreaterThan(4 * W.council);
  });
});
