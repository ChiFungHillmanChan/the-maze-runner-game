import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { CELL_COUNT, YARD_CENTRE } from '../../src/core/grid';
import type { SaveData } from '../../src/core/save';
import { sectorOfCell } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { CAST, type NpcId } from '../../src/people/cast';
import { isAlive } from '../../src/people/lives';
import { scriptFor } from '../../src/people/lines';
import { WHISPERERS } from '../../src/people/routine';
import { becomeRunner, runnerStatusOn } from '../../src/people/runner';
import { SPECIALS, hasFlag, trustLevel } from '../../src/people/state';
import { TalkSession, offers, openTalk } from '../../src/people/talk';
import { ABANDON, cacheSpot, slabPose } from '../../src/story/beats/rescue';
import { boxSite } from '../../src/story/box';
import { rootWalls } from '../../src/story/rootWalls';
import { F, MISSION_IDS, heard, mission, type MissionId } from '../../src/story/ids';
import { MISSIONS, missionOutcome, missionStatus, rescueOutcome, type Flags, type MissionDef } from '../../src/story/missions';
import { sceneFor } from '../../src/story/scenes/index';
import { firstRunRoute, gatesShutIn, homeMetres, rescueSite, rescueWindow } from '../../src/story/sites';
import { StoryRig, type Want } from './harness';

// The story played through (Phase 4, Task 33): the real beats, scripts and runner life, from the cage to the door, along
// each of the rescue's ways to end. Every playthrough is one rig on one world per seed (P4-PF18); the branches take up
// one run at the rescue's morning, from its dawn save, and each is played once and read by the tests that need it. The
// rig stands in for the game around the beats (tests/story/harness), the talk's act, rescue and name among it.

const SEED = 1;
/**
 * The days the policy plays the rescue, the whisper and the council on. Missions open sooner now (by progress), but the
 * policy still walks these days, so each branch keeps its shape.
 */
const DAYS = { rescue: 15, whisper: 20, council: 40 } as const;
/** Breakfast: everyone is in the base and up, and nobody lies hurt yet (the hurt lie down from the first work stop). */
const MORNING = 50;
/** The runners are home through their gates (routine AT.home is 450) and supper has not begun. */
const EVENING = 460;
/** Late on a runner's day, past RESCUE.minT: the rescue can begin. */
const LATE = CONFIG.RESCUE.minT + 10;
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

/**
 * Sleeps on to day `d` (each night skipped to its dawn, as a bed does), then stands at `t` of its day, a frame in. A
 * night the story keeps the bed from the player (Ivo's) cannot be skipped: the rig refuses the jump.
 */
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
  if (runnerStatusOn(r.runner, r.day) !== 'none') r.runMark();
  // The box (stage 6): the morning after the door is found, open it with the others at the Chart House door.
  if (missionStatus('box', r.people.story.flags, r.day) === 'open') openBox(r);
}

/** The box opened with the other wayfinders: at its spot, the use, its scene played out, and `box` done. */
function openBox(r: StoryRig): void {
  const { x, z } = r.player;
  const spot = boxSite().spot;
  r.at(spot.x, spot.z).use('openBox');
  r.settle();
  expect(r.scenes.at(-1)).toBe('boxOpen');
  expect(r.done('box')).toBe(true);
  r.at(x, z);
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

/** Mara's test, the evening she sets it: run fast enough for her word of it. */
function takeTest(r: StoryRig): void {
  r.talk('mara', F.test);
  r.step();
  r.settle();
  expect(r.scenes.at(-1)).toBe('testIntro');
  r.passTest(CONFIG.STORY.fastTest - 1);
  r.settle();
}

/** Mara's first run, by day: out with her to the first landmark, and only done once home again. */
function firstRun(r: StoryRig): void {
  r.talk('mara', { signal: 'firstRun' });
  r.step();
  r.settle();
  const route = firstRunRoute(r.world, wallsAt(r.world, r.tp, r.run))!;
  r.atCell(route.cells.at(-1)!).step();
  expect(r.done('firstrun')).toBe(false);
  r.atCell(YARD_CENTRE).step();
}

/** From Found to the first run: the dusk count, a place among the duties, the first night, the test, the name, Mara's run. */
function actOne(r: StoryRig, also: readonly NpcId[]): void {
  r.step();
  r.settle();
  expect(r.scenes).toEqual(['found']);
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
  // The test's day: Mara sets it, and the pass brings back the name, then the welcome, then the five set the box.
  dayOf(r, CONFIG.RUNNER_TEST.day, EVENING);
  routine(r, also);
  takeTest(r);
  expect(r.story.name).not.toBeNull();
  expect(r.scenes.slice(-4)).toEqual(['testIntro', 'nameFlash', 'welcome', 'boxSet']);
  expect(r.done('test') && hasFlag(r.people, F.fast)).toBe(true);
  expect(r.people.story.flags[F.boxSet]).toBe(r.people.story.flags['m.test']);

  // The day after: Mara waits at the gate in the morning, and takes the player out to the first landmark and back.
  dayOf(r, CONFIG.RUNNER_TEST.day + 1);
  routine(r, also);
  expect(runnerStatusOn(r.runner, r.day)).toBe('first');
  const before = r.people.trust.mara;
  firstRun(r);
  expect(r.scenes.at(-1)).toBe('firstRun');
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

/** Out where the rescue can begin, late today: whether someone calls. */
function beginRescue(r: StoryRig): boolean {
  const start = rescueStart(r);
  if (start !== null) r.atCell(start).step();
  return r.story.rescue !== null;
}

/** To Ivo, found under the stone. */
function toIvo(r: StoryRig): void {
  r.atCell(r.story.rescue!.ivo).step();
  expect(r.story.rescue!.phase).toBe('pinned');
  r.settle();
  expect(r.scenes.at(-1)).toBe('rescueFound');
  expect(r.asked).toBe('ivo');
}

/** Out in the player's zone late on each runner's day until someone calls; then to Ivo. */
function findIvo(r: StoryRig): void {
  for (;;) {
    dayOf(r, r.tp.phase === 'day' && r.tp.t <= LATE ? r.day : r.day + 1, LATE);
    if (beginRescue(r)) break;
    if (r.day >= DAYS.whisper) throw new Error('the rescue never began');
  }
  toIvo(r);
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

/**
 * The night at his side, awake (no bed is offered while he is in the cache), then the morning: he comes out to the
 * player, follows and is brought in (P4-X19's home).
 */
function nightAtHisSide(r: StoryRig): void {
  const day = r.day, c = cacheOf(r);
  r.at(c.x, c.z).awake({ day, phase: 'dawn', t: 0 });
  r.settle();
  expect(r.story.rescue!.phase).toBe('free');
  r.step();
  r.atCell(YARD_CENTRE).step();
}

/** The rescue from its call to its end, one way. */
function rescue(r: StoryRig, branch: Branch, also: readonly NpcId[]): void {
  findIvo(r);
  const day = r.day;
  if (branch === 'left') {
    r.talk('ivo', F.leave);
    r.atCell(YARD_CENTRE).step();
  } else if (branch === 'home') {
    settleIvo(r);
    nightAtHisSide(r);
  } else if (branch === 'lost') {
    settleIvo(r);
    // Home without him, and awake: no bed is offered while he is out there, so the night cannot be slept away. A Husk
    // drawn to the cache in it finds nobody to keep it off; then the bed is offered again.
    const c = cacheOf(r);
    r.atCell(YARD_CENTRE).awake({ day, phase: 'night', t: CONFIG.NIGHTS.sleepAfter + 1 });
    expect(() => r.sleep()).toThrow(/no bed/);
    expect(() => r.jump({ day, phase: 'dawn', t: 0 })).toThrow(/sat out awake/);
    r.awake({ day, phase: 'night', t: CONFIG.RESCUE.drawEvery + 1 });
    expect(r.story.rescue!.phase).toBe('cached');
    r.huskAt(c.x, c.z);
    r.step();
    expect(r.story.rescue!.phase).toBe('lost');
    r.sleep();
  } else {
    settleIvo(r);
    // Home, awake through his night (no bed is offered while he is in the cache), and never back for him: freed at the
    // dawn, he waits out the next (the bed is the player's again) and walks in on his own at the second.
    r.atCell(YARD_CENTRE).awake({ day, phase: 'dawn', t: 0 });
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

/** Ivo's map tube, while its mission is open: out to where it lies, picked up, and home to Pell (beats/maptube). */
function bringTube(r: StoryRig): void {
  const pell = r.staged.find((p) => p.id === 'pell' && p.onStage);
  if (!r.story.tube || !pell) return;
  r.atCell(r.story.tube.cell).use('tubeTake');
  expect(r.story.tube.carried).toBe(true);
  r.at(pell.x, pell.z).use('tubeGive');
  expect(r.done('maptube')).toBe(true);
  expect(r.story.tube).toBeNull();
  r.atCell(YARD_CENTRE).step([], 0);
}

/** The morning after a rescue that left Ivo hurt (lost, left or alone): his map tube, fetched and given to Pell. */
function mapTube(r: StoryRig, also: readonly NpcId[]): void {
  dayOf(r, r.day + 1);
  routine(r, also);
  expect(missionStatus('maptube', r.people.story.flags, r.day)).toBe('open');
  bringTube(r);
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
  /** The forecast the map held right after the rescue. */
  forecastAfterRescue: number;
  /** In Act 3 with Sol's third step told but nothing overheard: whether his last step (and its scene) could be had. */
  solToldBeforeHeard: boolean | null;
  /** Each whisperer's trust level as their page was handed over or taken. */
  pageLevels: { dace: number; wren: number };
  /** The dawn save of the exit's day: no dusk save is written (stage 6). */
  exitDawn: SaveData;
}

/** The whisperers, the pages, the fire and the exit: Act 3 from Kit's tip to the core door and the way out. */
function actThree(r: StoryRig, pages: Pages, also: readonly NpcId[], notes: Pick<Notes, 'solToldBeforeHeard' | 'pageLevels'>): void {
  dayOf(r, DAYS.whisper);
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
  // The fragments alone no longer end it (stage 6): it ends once both held pages are back in your hand.
  expect(r.done('whisper')).toBe(false);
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
  expect(r.done('whisper')).toBe(true);
  expect(hasFlag(r.people, `m.whisper.${pages === 'trust' ? 'trust' : 'confront'}`)).toBe(true);
  // Ewan's work opens the morning after the whisperers (the graph's pacing): a branch done with them today waits a dawn.
  if (missionStatus('ready', r.people.story.flags, r.day) === 'locked') {
    dayOf(r, r.day + 1);
    routine(r, also);
  }
  // The fire: Ewan makes a brand from the stores, and the root wall over the sealed door burns open (stage 6).
  build(r);
  expect(r.done('ready')).toBe(true);
  burn(r);
  expect(r.run.coreDoorOpen && r.done('kill')).toBe(true);
  toExit(r);
  expect(r.done('exit')).toBe(true);
  lastPages(r);
  expect(r.done('code')).toBe(true);
}

/** Ewan makes the brand from the stores, once the woodcutter's resin is in them. */
function build(r: StoryRig): void {
  if (r.people.stores.resin < CONFIG.FIRE.resin) r.duty('bram', { resin: CONFIG.FIRE.resin });
  if (!canGive(r, 'ewan', { signal: 'makeBrand' })) return;
  r.talk('ewan', { signal: 'makeBrand' });
  r.step([], 0);
}

/** Crouched at the root wall over the sealed door with the brand: it burns (the harness burns it at once), and its scene opens the door. */
function burn(r: StoryRig): void {
  const right = rootWalls(r.world)[0];
  r.player.crouched = true;
  r.at(right.at.x, right.at.z).use('burnRoot');
  r.player.crouched = false;
  r.step([], 0); // the burn done, the next frame asks for the door's scene
  r.settle();
}

/** Through the open core door to the exit. */
const toExit = (r: StoryRig): void => void r.atCell(r.world.exit.cell).step();

/** Pages 3 to 6, as Phase 1's own pickups take them, brought home: the code. */
function lastPages(r: StoryRig): void {
  for (let p = 3; p <= CONFIG.PAGES; p++) r.run.pages[p - 1] = true;
  r.atCell(YARD_CENTRE).step([], 0);
}

// ---- Act 4 ----

/** The council on its first day, and tomorrow night chosen (the council picks tomorrow only). */
function council(r: StoryRig, also: readonly NpcId[]): void {
  liveUntil(r, DAYS.council, also);
  askCouncil(r);
  expect(r.done('council')).toBe(true);
  expect(r.story.final?.day).toBe(r.day + 1);
}

/** The evening fire: supper is over and everyone is at the fire or on the way to it (routine AT.fire is dusk's 10 s). */
const FIRE_T = 12;

/** At the evening fire Rook hears the code and the way out, the council sits with the wayfinders home, and he asks when: tomorrow night. */
function askCouncil(r: StoryRig): void {
  r.atCell(YARD_CENTRE).jump({ day: r.day, phase: 'dusk', t: FIRE_T });
  r.step([], 0);
  r.talk('rook', F.council);
  r.step([], 0);
  r.settle();
  expect(r.scenes.at(-1)).toBe('council');
  expect(r.asked).toBe('rook');
  r.talk('rook', F.tomorrow);
  r.step([], 0);
}

/** The final run's dusk: the column forms in the base. No dusk save: the latest is still the dawn save of its day. */
function finalDusk(r: StoryRig): void {
  const day = r.story.final!.day;
  if (r.day < day) dayOf(r, day); // its dawn first, so the dawn save of its day is the morning's, before the run is live
  r.atCell(YARD_CENTRE).jump({ day, phase: 'dusk', t: 1 });
  r.settle();
  expect(r.story.final?.live).toBe(true);
  expect(r.latest.resume).toBeUndefined();
  expect(r.latest.cycle).toBe(r.story.final!.day - 1);
}

/**
 * Through the door: the ending plays and hands you the gun on the stand's spot, every Husk standing there is hit, one
 * bullet each, and the story is over once each one's person has said what it held (StoryRig.resolveStand).
 */
function win(r: StoryRig): void {
  r.atCell(r.world.exit.cell).openExit();
  r.settle();
  expect(r.done('final')).toBe(true);
  const gun = r.step([], 0).hud.gun;
  expect(gun?.bullets).toBe(20);
  for (const t of gun!.targets) if (t.kind === 'husk') r.fire(t.x, t.z);
  expect(r.done('end')).toBe(false);
  r.resolveStand();
  expect(r.done('end')).toBe(true);
  expect(r.ending).not.toBeNull();
}

// ---- the policy: playing on from any morning ----

/**
 * The most days a Continue plays on before the first mission not yet done is done. Forks stand only where a mission is
 * open, and missions open by progress, so no day is waited out. The longest wait left is the whisper's: its fragments
 * come one a day (OVERHEAR.needed of them), and a page by confronting needs at most them all (OVERHEAR.fragments).
 * Everything else is done sooner: Ivo's map tube can be fetched the morning after a rescue that did not bring him home,
 * and a freed Ivo walks home at the second dawn.
 */
const PROGRESS_DAYS = CONFIG.OVERHEAR.fragments;

/** On to `t` of today's daylight, unless it has gone by: whether the clock stands there now. */
function byDay(r: StoryRig, t: number): boolean {
  if (r.tp.phase !== 'day' || r.tp.t > t) return false;
  if (r.tp.t < t) {
    r.jump(at(r.day, t));
    r.step([], 0);
  }
  return true;
}

/** Whether today's fragment has been heard. */
const heardToday = (r: StoryRig): boolean =>
  Array.from({ length: CONFIG.OVERHEAR.fragments }, (_, i) => r.people.story.flags[heard(i + 1)]).includes(r.day);

/** Sol's story, the next step of it whenever he will tell it: what he saw, then what he told. */
function solSteps(r: StoryRig): void {
  const next = ['story.sol.2', 'story.sol.3', F.told].find((f) => !hasFlag(r.people, f));
  if (next === undefined || !isAlive(r.people, 'sol') || !r.canTalk('sol') || !canGive(r, 'sol', next)) return;
  r.talk('sol', next);
  r.step([], 0);
  r.settle();
}

/**
 * Pages 1 and 2, each the way its whisperer's talk will give it now (handed over, or taken by confronting them), or the
 * next step of their story that stands in its way; then pages 3 to 6, home.
 */
function pagesGo(r: StoryRig): void {
  for (const [id, page] of [['dace', F.pageDace], ['wren', F.pageWren]] as const) {
    if (hasFlag(r.people, page) || !r.canTalk(id)) continue;
    if (!hasFlag(r.people, `met.${id}`)) r.talk(id, `met.${id}`);
    for (let tries = 0; tries < 2 && !hasFlag(r.people, page); tries++) {
      const want = [page, `story.${id}.2`].find((w) => canGive(r, id, w));
      if (want === undefined) break;
      r.talk(id, want);
    }
  }
  r.step([], 0);
  if (r.run.pages[0] && r.run.pages[1]) lastPages(r);
}

/**
 * Pages 1 and 2 while the whisperers' mission is open (stage 6: it ends once both are back in your hand), each only when
 * its whisperer's talk gives it now, handed over or taken by confronting them.
 */
function heldPages(r: StoryRig): void {
  for (const [id, page] of [['dace', F.pageDace], ['wren', F.pageWren]] as const) {
    if (hasFlag(r.people, page) || !r.canTalk(id)) continue;
    if (!hasFlag(r.people, `met.${id}`)) r.talk(id, `met.${id}`);
    if (canGive(r, id, page)) r.talk(id, page);
  }
  r.step([], 0);
}

/**
 * The rig's default policy for the day whose morning it stands at: the routine, then a go at each open mission at its
 * time of day, done as the playthroughs do it (a rescue is always helped home, the final run goes tomorrow). A go the day
 * cannot give waits for a later day.
 */
function playDay(r: StoryRig, also: readonly NpcId[]): void {
  const open = (id: MissionId): boolean => missionStatus(id, r.people.story.flags, r.day) === 'open';
  const day = r.day;
  r.atCell(YARD_CENTRE).step([], 0); // the day begins in the base: a player still out walks in, with Ivo if he follows
  routine(r, also);
  solSteps(r);
  if (open('firstrun') && canGive(r, 'mara', { signal: 'firstRun' })) firstRun(r);
  if (open('maptube')) bringTube(r);
  if (open('whisper') && canGive(r, 'kit', F.tip)) r.talk('kit', F.tip);
  if (open('ready')) build(r);
  if (open('code')) pagesGo(r);
  // The meeting: today's fragment, while the mission wants more, or a confrontation does; then the held pages, if the
  // day's talk gives them.
  const pagesWant = (open('whisper') || open('code')) && !(r.run.pages[0] && r.run.pages[1]);
  if (pagesWant && heardCount(r) < CONFIG.OVERHEAR.fragments && hasFlag(r.people, F.tip) && !heardToday(r) && byDay(r, 300)) overhear(r);
  if (open('whisper')) heldPages(r);
  if (open('rescue') && !r.story.rescue && byDay(r, LATE) && beginRescue(r)) {
    toIvo(r);
    settleIvo(r);
    nightAtHisSide(r);
  }
  if (open('test') && byDay(r, EVENING) && canGive(r, 'mara', F.test)) takeTest(r);
  if (r.tp.phase === 'dawn') return; // the rescue's night is had
  if (r.story.final?.day === day && (open('final') || open('end'))) {
    finalDusk(r);
    win(r);
  }
  if (open('kill') && r.story.items.swings > 0) burn(r);
  if (open('exit')) toExit(r);
  // The council is the evening fire's (SE-2), so it is the day's last go.
  if (open('council')) askCouncil(r);
}

/** A Continue played on with the policy until `target` is done: the days it took, or null once PROGRESS_DAYS go by. */
function daysTo(r: StoryRig, target: MissionId, also: readonly NpcId[]): number | null {
  const start = r.day; // a dawn save stands at the dawn that ends its cycle
  for (let d = start + 1; d <= start + PROGRESS_DAYS; d++) {
    dayOf(r, d);
    playDay(r, also);
    if (r.done(target)) return d - start;
  }
  return null;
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
  liveUntil(r, DAYS.rescue, also);
  return r;
}

const RESCUE_MORNING = DAYS.rescue - 1; // the cycle whose dawn save opens the rescue window's first day
/** Dace and Wren, kept company with from the first day: the run whose pages are handed over at trust. */
const WHISPERER_FRIENDS: readonly NpcId[] = ['dace', 'wren'];

/** The rest of a run from the rescue window's morning: the rescue, Act 3 and Act 4, through the door. */
function playOn(r: StoryRig, branch: Branch, pages: Pages, also: readonly NpcId[]): Notes {
  const six = { before: ABANDON.map((id) => r.people.trust[id]), after: [] as number[] };
  rescue(r, branch, also);
  const rescuedOn = r.day;
  six.after = ABANDON.map((id) => r.people.trust[id]);
  const forecastAfterRescue = r.runner.forecast;
  if (branch !== 'home') mapTube(r, also);
  if (pages === 'sol') solSpeaks(r, also);
  liveUntil(r, DAYS.whisper - 1, also);
  const notes = { solToldBeforeHeard: null, pageLevels: { dace: -1, wren: -1 } };
  actThree(r, pages, also, notes);
  council(r, also);
  finalDusk(r);
  const exitDawn = r.snapshot();
  win(r);
  return { rescuedOn, six, forecastAfterRescue, exitDawn, ...notes };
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
    dayOf(r, DAYS.rescue);
    routine(r, also);
    return { r, ...playOn(r, b, pages, also) };
  });
const lostRun = branch('lost', 'ears', () => home().r);
const leftRun = branch('left', 'trust', befriended);
const aloneRun = branch('alone', 'trust', befriended);

/** Every main mission is done, and each after every mission it needs (an outcome need names its mission first). */
/** A branch's mission on a branch not taken: one that needs an outcome of a mission done with another (Ivo's map tube, home). */
const offBranch = (m: MissionDef, flags: Flags): boolean =>
  m.needs.some((need) => {
    if (need.startsWith('ending:') || need.startsWith('flag:')) return false;
    const [id, outcome] = need.split(':') as [MissionId, string | undefined];
    if (outcome === undefined) return false;
    const got = missionOutcome(flags, id);
    return got !== null && got !== outcome;
  });

function inOrder(order: readonly MissionId[], flags: Flags): void {
  const main = MISSIONS.filter((m) => m.kind === 'main' && !offBranch(m, flags));
  expect([...order].filter((id) => main.some((m) => m.id === id)).sort()).toEqual(main.map((m) => m.id).sort());
  for (const m of main) {
    for (const need of m.needs) {
      if (need.startsWith('ending:')) continue;
      const id = need.split(':')[0] as MissionId;
      expect(order.indexOf(id), `${need} before ${m.id}`).toBeLessThan(order.indexOf(m.id));
    }
  }
}

/**
 * The ending's roll call is the column, once each, and you in none (stage 6): everyone alive who has come followed you,
 * and with every Husk hit, every one of them walked out.
 */
function consistentEnding(r: StoryRig): void {
  const e = r.ending!;
  const column = r.story.final!.column;
  expect([...e.out, ...e.stayed, ...e.lost].sort()).toEqual([...column].sort());
  expect(column).toEqual(expect.arrayContaining(CAST.filter((d) => d.arrivesOn === undefined).map((d) => d.id)));
  for (const id of column) expect(isAlive(r.people, id), id).toBe(true);
  expect(e.out).toEqual(column);
  expect(e.lost).toEqual([]);
}

describe("the rescue's branches, played to the door", () => {
  test('help, home: every mission is done in order, the forecast is the rescue\'s and Pell\'s never comes, and the ending is consistent', { timeout: 15_000 }, () => {
    const { r, rescuedOn, forecastAfterRescue } = home();
    inOrder(r.doneOrder, r.people.story.flags);
    expect(rescueOutcome(r.people.story.flags)).toBe('home');
    expect(hasFlag(r.people, 'rescue.alone')).toBe(false);
    expect(isAlive(r.people, 'ivo')).toBe(true);
    expect(forecastAfterRescue).toBe(CONFIG.MAP.forecast.rescue);
    expect(r.people.story.flags[mission('maptube')]).toBeUndefined();
    // Pell trusts the player enough to give it, and still never does: the rescue's came first.
    expect(trustLevel(r.people.trust.pell)).toBeGreaterThanOrEqual(SPECIALS.pell!.level);
    expect(r.pellGrants).toEqual([]);
    consistentEnding(r);
    expect(r.ending!.lost).toEqual([]);
    expect(r.ending!.out).toContain('ivo');
  });

  test('help, lost: Ivo comes home hurt, Sol talks, his map tube is fetched the morning after, Pell\'s forecast the morning after that, the run still ends', { timeout: 15_000 }, () => {
    const { r } = lostRun();
    const flags = r.people.story.flags;
    expect(rescueOutcome(flags)).toBe('lost');
    expect(isAlive(r.people, 'ivo')).toBe(true);
    expect(flags[F.hurt]).toBe(flags[F.lost]);
    expect(openTalk(scriptFor('sol'), r.talkCtx('sol'))?.kind).toBe('talk');
    // The map tube the morning after the loss; Pell reads it overnight, and her grant comes in that night's dawn work.
    expect(flags[mission('maptube')]).toBe(flags[F.lost] + 1);
    expect(r.pellGrants).toEqual([flags[mission('maptube')] + 1]);
    expect(r.runner.forecast).toBe(CONFIG.MAP.forecast.pell);
    expect(r.done('end')).toBe(true);
    consistentEnding(r);
    expect(r.ending!.lost).toEqual([]);
  });

  test('leave: Ivo comes home hurt, trust drops with the six, Sol stays silent, Pell\'s forecast after his map tube, pages 1–2 by trust, the run ends', { timeout: 15_000 }, () => {
    const { r, six, pageLevels } = leftRun();
    expect(rescueOutcome(r.people.story.flags)).toBe('left');
    expect(isAlive(r.people, 'ivo')).toBe(true);
    expect(r.people.story.flags[F.hurt]).toBe(r.people.story.flags[F.left]);
    expect(six.after).toEqual(six.before.map((v) => Math.max(0, v + CONFIG.TRUST.abandon)));
    expect(openTalk(scriptFor('sol'), r.talkCtx('sol'))?.kind).toBe('silent');
    // A frame on from the end: everyone who walked out was hidden while the lines at the stand were read, and is back where the day has them.
    r.step([], 0);
    expect(() => r.talk('sol', 'story.sol.2')).toThrow(/says nothing/);
    const d = r.people.story.flags[F.left];
    expect(r.people.story.flags[mission('maptube')]).toBe(d + 1);
    expect(r.pellGrants).toEqual([d + 2]);
    expect(pageLevels).toEqual({ dace: HAND_OVER, wren: HAND_OVER });
    expect(hasFlag(r.people, F.confrontDace) || hasFlag(r.people, F.confrontWren)).toBe(false);
    expect(r.done('end')).toBe(true);
    consistentEnding(r);
  });

  test('alone: a freed Ivo nobody fetched walks home at the second dawn, with no forecast of the rescue\'s; his map tube is fetched, and Pell\'s follows', { timeout: 15_000 }, () => {
    const { r, rescuedOn, forecastAfterRescue } = aloneRun();
    const flags = r.people.story.flags;
    expect(rescueOutcome(flags)).toBe('home');
    expect(flags['rescue.alone']).toBe(rescuedOn);
    expect(rescuedOn - flags['rescue.freed']).toBe(OWN_WAY_DAWNS);
    expect(isAlive(r.people, 'ivo')).toBe(true);
    // He left his map tube in the cache: fetched the morning after, Pell's forecast comes the morning after that. The
    // rescue's own never came, or hers would not have been due (pellForecastDue).
    const d = flags['rescue.alone'];
    expect(flags['ivo.hurt']).toBeUndefined();
    expect(flags[mission('maptube')]).toBe(d + 1);
    expect(r.pellGrants).toEqual([d + 2]);
    expect(forecastAfterRescue).toBe(0);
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

  test("nobody is taken on the way to the door, and an exit ending's retry is the dawn save of its day (stage 6)", () => {
    const { exitDawn } = home();
    const r = new StoryRig(SEED, exitDawn);
    finalDusk(r);
    const column = [...r.story.final!.column];
    expect(column.length).toBeGreaterThan(1);
    r.step();
    r.step(); // the column stands where the escort puts it
    const last = r.staged.find((q) => q.id === column.at(-1))!;
    r.huskAt(last.x, last.z);
    r.step();
    expect(r.story.final!.taken).toEqual([]);
    expect(CAST.filter((d) => !isAlive(r.people, d.id))).toEqual([]);
    win(r);
    expect(r.ending!.out).toEqual(column);
    // No dusk save: the slot holds the dawn save of the exit's day, and the retry starts there, the night not yet live.
    expect(r.latest.resume).toBeUndefined();
    expect(r.latest.cycle).toBe(exitDawn.cycle);
    expect(r.latest.story).toEqual(exitDawn.story);
    const retry = new StoryRig(SEED, r.snapshot());
    expect(retry.tp).toEqual({ day: exitDawn.cycle, phase: 'dawn', t: 0 });
    expect(retry.story.final).toEqual({ day: exitDawn.cycle + 1, live: false, column: [], taken: [] });
    finalDusk(retry);
    expect(retry.story.final!.column).toEqual(column);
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

  test("a befriended whisperer's next step hides the confrontation for that talk only, and the page still comes", () => {
    // Dace and Wren for friends, Ivo lost (Sol talks, and no rescue's trust lifts anyone): by the morning after the
    // fourth fragment Sol has told and four are heard, so either could be confronted. Each opens on the next step of
    // their own story instead (C17's `truth` and `sheets`), whose replies all lead to that step; once it is had, the page
    // is there on the next talk.
    const r = StoryRig.continueFrom(SEED, befriended().saves.get(RESCUE_MORNING)!);
    rescue(r, 'lost', WHISPERER_FRIENDS);
    while (heardCount(r) < CONFIG.OVERHEAR.needed) {
      if (r.day >= DAYS.whisper + CONFIG.OVERHEAR.fragments) throw new Error('four fragments were never heard');
      dayOf(r, r.day + 1);
      playDay(r, WHISPERER_FRIENDS);
    }
    dayOf(r, r.day + 1);
    expect(hasFlag(r.people, F.told) && heardCount(r) >= CONFIG.OVERHEAR.needed).toBe(true);
    for (const [id, node, page, confront] of [['dace', 'truth', F.pageDace, F.confrontDace], ['wren', 'sheets', F.pageWren, F.confrontWren]] as const) {
      expect(new TalkSession(scriptFor(id), r.talkCtx(id), 0).view?.node, id).toBe(node);
      expect(canGive(r, id, confront), id).toBe(false);
      r.talk(id, `story.${id}.2`);
      // The next talk gives the page: handed over at the trust the step brought, or taken by confronting them.
      expect(canGive(r, id, page), id).toBe(true);
      r.talk(id, page);
      expect(hasFlag(r.people, page), id).toBe(true);
    }
    // Both pages back in your hand end the whisperers (stage 6).
    r.step([], 0);
    expect(r.done('whisper')).toBe(true);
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
    const r = morningOf(home().r, DAYS.whisper - 1);
    for (let d = DAYS.whisper; d < DAYS.whisper + 2; d++) {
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
    const r = morningOf(home().r, DAYS.council - 1);
    council(r, []);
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
    // The next night, with the base asleep: it starts, and those asleep wake and join (stage 6: everyone follows).
    r.jump({ day: day + 1, phase: 'night', t: 60 });
    expect(r.story.final!.live).toBe(true);
    const asleep = r.staged.filter((p) => p.activity === 'sleep').map((p) => p.id);
    expect(asleep.length).toBeGreaterThan(0);
    for (const id of asleep) expect(r.story.final!.column).toContain(id);
    win(r);
  });
});

describe('the council', () => {
  test("SE-2: the council's morning strands nobody: by day Rook and the guide say to come to the evening fire, and that evening it sits with the four wayfinders and every speaker there", () => {
    const r = morningOf(home().r, DAYS.council - 1);
    dayOf(r, DAYS.council);
    expect(missionStatus('council', r.people.story.flags, r.day)).toBe('open');
    // By day the four are out past their gates: Rook calls nothing, and the guide's place is the fire, not a dead end.
    for (const id of ['mara', 'ivo', 'cass', 'oren'] as const) expect(r.staged.find((p) => p.id === id)?.activity, id).toBe('away');
    expect(canGive(r, 'rook', F.council)).toBe(false);
    const byDay = openTalk(scriptFor('rook'), r.talkCtx('rook'));
    expect(byDay?.kind === 'talk' && byDay.view.node).toBe('councilLater');
    expect(r.step([], 0).hud.target).toMatchObject({ label: 'evening fire', mission: 'council' });
    // That same evening at the fire he calls it, and nobody who speaks in it is missing: Mara's two lines are said.
    r.atCell(YARD_CENTRE).jump({ day: r.day, phase: 'dusk', t: FIRE_T });
    expect(r.step([], 0).hud.target).toMatchObject({ label: 'Rook', mission: 'council' });
    r.talk('rook', F.council);
    const cue = r.step([], 0).cues.find((c): c is Extract<typeof c, { kind: 'scene' }> => c.kind === 'scene' && c.id === 'council');
    const lines = sceneFor('council').lines;
    expect(lines.filter((l) => l.who === 'mara')).toHaveLength(2);
    for (const l of lines) expect(cue?.site?.crowd, l.text).toContain(l.who);
    r.settle();
    expect(r.asked).toBe('rook');
    r.talk('rook', F.tomorrow);
    r.step([], 0);
    expect(r.done('council')).toBe(true);
    expect(r.story.final?.day).toBe(DAYS.council + 1);
  });
});

describe('the name', () => {
  test('a sprint slam in the base before the test brings the name early, and the pass then plays its own scene, then the five set the box', () => {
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
    expect(r.scenes).toEqual(['nameFlash', 'testIntro', 'testPass', 'boxSet']);
    expect(hasFlag(r.people, F.fast)).toBe(false);
    // SE-1: the box is set that day in this session, so its keypad can be tried without a reload.
    expect(r.people.story.flags[F.boxSet]).toBe(CONFIG.RUNNER_TEST.day);
  });

  test('SE-1: a pass on the runner block alone, with no scene of its own, has the five set the box too: at once when named, else after the name', () => {
    // Named early: the pass plays nothing of its own, and the box's scene follows it.
    const named = morningOf(home().r, CONFIG.RUNNER_TEST.day - 1);
    dayOf(named, CONFIG.RUNNER_TEST.day, EVENING);
    named.slam(true);
    named.settle();
    becomeRunner(named.runner, named.day, CONFIG.RUNNER_TEST.limit - 1);
    named.step();
    named.settle();
    expect(named.done('test')).toBe(true);
    expect(named.scenes).toEqual(['nameFlash', 'boxSet']);
    expect(named.people.story.flags[F.boxSet]).toBe(CONFIG.RUNNER_TEST.day);
    // No name yet: the entry alone asks, and the box is set once the name is typed.
    const unnamed = morningOf(home().r, CONFIG.RUNNER_TEST.day - 1);
    dayOf(unnamed, CONFIG.RUNNER_TEST.day, EVENING);
    becomeRunner(unnamed.runner, unnamed.day, CONFIG.RUNNER_TEST.limit - 1);
    unnamed.step();
    unnamed.settle();
    expect(unnamed.story.name).not.toBeNull();
    expect(unnamed.scenes).toEqual(['boxSet']);
    expect(unnamed.people.story.flags[F.boxSet]).toBe(CONFIG.RUNNER_TEST.day);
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

  test(`no state strands the player: every morning on the played paths has a main mission open (spec 9.3), and from each of the main path's, and the first after each rescue choice, a Continue plays on to the next mission within ${PROGRESS_DAYS} days`, { timeout: 15_000 }, () => {
    const main = home().r;
    // Spec 9.3: "A main mission opens the morning after the one before it is done ... there is always one main card on
    // the board." Every dawn of every played path is asked, none left out (SE-8): a morning with no main mission open fails here.
    const mains = new Set(MISSIONS.filter((m) => m.kind === 'main').map((m) => m.id));
    const played: [string, StoryRig][] = [
      ['home', main], ['lost', lostRun().r], ['left', leftRun().r], ['alone', aloneRun().r], ...SEEDS.map((s): [string, StoryRig] => [`seed ${s().seed}`, s()]),
    ];
    for (const [label, r] of played) {
      expect(r.dawns.length, label).toBeGreaterThan(0);
      for (const d of r.dawns) expect(d.open.filter((id) => mains.has(id)), `${label}, the morning of day ${d.day}`).not.toEqual([]);
    }
    const forks: { label: string; save: SaveData; also: readonly NpcId[] }[] = main.dawns
      .map((d) => ({ label: `home, day ${d.day}`, save: main.saves.get(d.day - 1)!, also: [] }));
    // The help, home choice's first dawn is the main path's own (Ivo freed, the mission open).
    for (const [label, run, also] of [['lost', lostRun(), []], ['left', leftRun(), WHISPERER_FRIENDS], ['alone', aloneRun(), WHISPERER_FRIENDS]] as const) {
      const flags = run.r.people.story.flags, chose = flags[F.help] ?? flags[F.leave];
      forks.push({ label: `${label}, the dawn after the choice`, save: run.r.saves.get(chose)!, also });
    }
    for (const { label, save, also } of forks) {
      const r = StoryRig.continueFrom(SEED, save);
      const next = MISSIONS.find((m) => !r.done(m.id) && !offBranch(m, r.people.story.flags))!.id;
      expect(daysTo(r, next, also), `${label}: ${next}`).not.toBeNull();
    }
    expect(forks.length).toBeGreaterThan(MISSION_IDS.length / 2);
  });
});
