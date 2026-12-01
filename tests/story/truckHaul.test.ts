import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_PROPS, footprint } from '../../src/core/baseLayout';
import type { TimePoint } from '../../src/core/clock';
import { YARD_CENTRE, cellCenter, worldToCell } from '../../src/core/grid';
import type { RunState } from '../../src/core/rules';
import { isYard } from '../../src/core/sectors';
import { TRUCK_HOME, YARD_EDGE } from '../../src/core/truck';
import { createWorld } from '../../src/core/world';
import { CAST } from '../../src/people/cast';
import { stationSpot } from '../../src/people/duties';
import { killNpc } from '../../src/people/lives';
import type { RunnerSave } from '../../src/people/runner';
import { CAGE_FLAG, MAX_STORE, isFlagName, livePeople, newPeople, readPeople, snapshotPeople, type PeopleState } from '../../src/people/state';
import { WRECK_AT, wreckArrive } from '../../src/people/wrecks';
import type { StoryCtx, StoryCue, StoryPlayer } from '../../src/story/beat';
import { haulTarget, truckBeat } from '../../src/story/beats/truck';
import { isPinId, personCard } from '../../src/story/ids';
import { pinTarget, type MissionCard } from '../../src/story/missionBoard';
import { peopleCards } from '../../src/story/peopleCards';
import { newStory } from '../../src/story/state';
import { targetSlot } from '../../src/story/targets';
import {
  HAUL_CARD, HAUL_CRATES, HAUL_IN, HAUL_LOADED, HAUL_NEAR, HAUL_STORE, cratesGone, haul, haulPlace, haulStep, haulUse,
} from '../../src/story/truck';

// The truck's job (SP-7; spec 11.2, "hauling wrecks back to build with, carrying stores"): on a wreck day, once she
// runs, the wreck's crates are loaded onto her in the yard and set down at the store by the cookhouse. Done by truck the
// wreck's stores count for one more of each thing, and Lio's and Rook's trust rises. Left alone the crates come in by
// hand at dusk, as they always did.

const { supplies } = CONFIG.CAGE;
const WRECK = 7;
const at = (day: number, t = 100, phase: TimePoint['phase'] = 'day'): TimePoint => ({ day, phase, t });
const NOON = at(WRECK);
/** Her bay: nowhere near the crates or the store. */
const BAY = { x: TRUCK_HOME.x, z: TRUCK_HOME.z };

/** The base on a wreck day with her mended on day 5 (so she runs from day 6), the wreck's stores come in. */
function wreckDay(flags: Record<string, number> = { 'm.truck': 5 }): PeopleState {
  const st = livePeople(newPeople());
  Object.assign(st.story.flags, flags);
  expect(wreckArrive(st, WRECK)).toBe(true);
  return st;
}
const stores = (st: PeopleState) => ({ ...st.stores });
const trust = (st: PeopleState) => ({ ...st.trust });

describe('the places', () => {
  test('the crates stand in the yard by the landing, the store is off the cookhouse, and both are in the base and apart', () => {
    const landing = BASE_PROPS.find((p) => p.kind === 'cage')!;
    // Where render/base draws the three crates, in the landing's frame (tests/game/game.test.ts holds it to the drawing).
    expect(Math.hypot(HAUL_CRATES.x - landing.x, HAUL_CRATES.z - landing.z)).toBeLessThan(8);
    expect(HAUL_STORE).toEqual(stationSpot('store', WRECK, 1, 0));
    const cook = footprint(BASE_PROPS.find((p) => p.kind === 'cookhouse')!);
    expect(HAUL_STORE.x).toBeGreaterThan(cook.maxX);
    for (const p of [HAUL_CRATES, HAUL_STORE]) expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeLessThan(YARD_EDGE - HAUL_NEAR);
    // One stop never does for both: the drive between them is the job.
    expect(Math.hypot(HAUL_CRATES.x - HAUL_STORE.x, HAUL_CRATES.z - HAUL_STORE.z)).toBeGreaterThan(2 * HAUL_NEAR);
    expect(haulPlace('load')).toBe(HAUL_CRATES);
    expect(haulPlace('unload')).toBe(HAUL_STORE);
    for (const f of [HAUL_LOADED, HAUL_IN]) expect(isFlagName(f), f).toBe(true);
    expect(personCard(HAUL_CARD)).toEqual({ kind: 'haul', npc: 'lio' });
    expect(isPinId(HAUL_CARD)).toBe(true);
  });
});

describe('the job, end to end', () => {
  test('load at the crates, carry, unload at the store: one more of each thing the wreck brought and trust with Lio and Rook, once', () => {
    const st = wreckDay();
    const came = stores(st), knew = trust(st);
    expect(haulStep(st, NOON)).toBe('load');
    // The Use is offered only with her at the crates.
    expect(haulUse(st, NOON, BAY)).toBeNull();
    expect(haulUse(st, NOON, HAUL_STORE)).toBeNull();
    expect(haulUse(st, NOON, { x: HAUL_CRATES.x + HAUL_NEAR, z: HAUL_CRATES.z })).toBe('load');
    expect(haulUse(st, NOON, { x: HAUL_CRATES.x + HAUL_NEAR + 0.1, z: HAUL_CRATES.z })).toBeNull();
    expect(haul(st, NOON, BAY)).toBeNull();
    expect(cratesGone(st.story.flags, WRECK)).toBe(false);

    expect(haul(st, NOON, HAUL_CRATES)).toBe('load');
    expect(st.story.flags[HAUL_LOADED]).toBe(WRECK);
    expect(cratesGone(st.story.flags, WRECK)).toBe(true); // off the yard's grass, on her bed
    expect([stores(st), trust(st)]).toEqual([came, knew]); // carrying gives nothing yet
    expect(haulStep(st, NOON)).toBe('unload');
    // Loaded, a second Use at the crates does nothing; the store is where they go.
    expect(haulUse(st, NOON, HAUL_CRATES)).toBeNull();
    expect(haul(st, NOON, HAUL_CRATES)).toBeNull();
    expect(haulUse(st, NOON, { x: HAUL_STORE.x, z: HAUL_STORE.z + HAUL_NEAR })).toBe('unload');

    expect(haul(st, at(WRECK, 300), HAUL_STORE)).toBe('unload');
    expect(st.story.flags[HAUL_IN]).toBe(WRECK);
    expect(stores(st)).toEqual({ ...came, seeds: came.seeds + 1, cloth: came.cloth + 1, herbs: came.herbs + 1 });
    expect(Object.keys(supplies).sort()).toEqual(['cloth', 'herbs', 'seeds']); // each thing the wreck brings, and no other
    const rise = CONFIG.TRUST.storyStep;
    expect(trust(st)).toEqual({ ...knew, lio: knew.lio + rise, rook: knew.rook + rise });
    for (const d of CAST) if (d.id !== 'lio' && d.id !== 'rook') expect(st.trust[d.id], d.id).toBe(knew[d.id]);

    // Once: the job is over for the day, wherever she stands.
    const after = [stores(st), trust(st)];
    expect(haulStep(st, at(WRECK, 320))).toBeNull();
    for (const p of [HAUL_CRATES, HAUL_STORE, BAY]) expect(haul(st, at(WRECK, 320), p)).toBeNull();
    expect([stores(st), trust(st)]).toEqual(after);
    expect(cratesGone(st.story.flags, WRECK)).toBe(true);
  });

  test('a full store holds no more: the extra is held to the most a store keeps', () => {
    const st = wreckDay();
    st.stores.seeds = MAX_STORE;
    const cloth = st.stores.cloth;
    haul(st, NOON, HAUL_CRATES);
    haul(st, NOON, HAUL_STORE);
    expect(st.stores.seeds).toBe(MAX_STORE);
    expect(st.stores.cloth).toBe(cloth + 1);
  });

  test('the thanks are the living\'s: with Lio dead and you at the wheel, the stores still count for more and Rook\'s trust alone rises', () => {
    const st = wreckDay({ 'm.truck': 3, 'm.drivelesson': 4 });
    killNpc(st, 'lio', WRECK);
    const came = stores(st), knew = trust(st);
    expect(haul(st, NOON, HAUL_CRATES)).toBe('load');
    expect(haul(st, NOON, HAUL_STORE)).toBe('unload');
    expect(st.stores.herbs).toBe(came.herbs + 1);
    expect(trust(st)).toEqual({ ...knew, rook: knew.rook + CONFIG.TRUST.storyStep });
  });

  test('the next wreck day is a new job: the flags keep the last day only', () => {
    const st = wreckDay();
    haul(st, NOON, HAUL_CRATES);
    haul(st, NOON, HAUL_STORE);
    expect(haulStep(st, at(WRECK + 1))).toBeNull();
    expect(wreckArrive(st, 2 * WRECK)).toBe(true);
    expect(cratesGone(st.story.flags, 2 * WRECK)).toBe(false);
    expect(haulStep(st, at(2 * WRECK))).toBe('load');
    const before = st.stores.herbs;
    haul(st, at(2 * WRECK), HAUL_CRATES);
    haul(st, at(2 * WRECK), HAUL_STORE);
    expect(st.stores.herbs).toBe(before + 1);
    expect(Object.keys(st.story.flags).filter((f) => f.startsWith('haul.')).sort()).toEqual([HAUL_IN, HAUL_LOADED]);
    expect(st.story.flags[HAUL_IN]).toBe(2 * WRECK);
  });
});

describe('when there is nothing to haul', () => {
  test('not on a day no wreck came, and not before the day\'s wreck has come in', () => {
    const st = livePeople(newPeople());
    st.story.flags['m.truck'] = 5;
    expect(wreckArrive(st, WRECK + 1)).toBe(false);
    expect(haulStep(st, at(WRECK + 1))).toBeNull();
    expect(haul(st, at(WRECK + 1), HAUL_CRATES)).toBeNull();
    // A wreck day's morning, before WRECK_AT: base life has not brought the stores in, and no crates stand.
    expect(haulStep(st, at(WRECK, WRECK_AT - 1))).toBeNull();
    expect(st.story.flags[CAGE_FLAG]).toBeUndefined();
    // The day after a wreck: yesterday's crates are long in.
    const late = wreckDay();
    expect(haulStep(late, at(WRECK + 1))).toBeNull();
    expect(haul(late, at(WRECK + 1), HAUL_CRATES)).toBeNull();
  });

  test.each(['dusk', 'night', 'dawn'] as const)('by day only: not at %s', (phase) => {
    const st = wreckDay();
    const before = [stores(st), trust(st), { ...st.story.flags }];
    expect(haulStep(st, at(WRECK, 5, phase))).toBeNull();
    expect(haulUse(st, at(WRECK, 5, phase), HAUL_CRATES)).toBeNull();
    expect(haul(st, at(WRECK, 5, phase), HAUL_CRATES)).toBeNull();
    expect([stores(st), trust(st), { ...st.story.flags }]).toEqual(before);
    // Loaded by day and still aboard when the light goes: no Use at the store at night either.
    haul(st, NOON, HAUL_CRATES);
    expect(haul(st, at(WRECK, 5, phase), HAUL_STORE)).toBeNull();
    expect(st.story.flags[HAUL_IN]).toBeUndefined();
  });

  test('not until she runs: unmended, or mended only today; once you can drive her yourself, yes', () => {
    expect(haulStep(wreckDay({}), NOON)).toBeNull();
    expect(haulStep(wreckDay({ 'm.truck': WRECK }), NOON)).toBeNull(); // Lio and Ewan have her running by morning
    expect(haulStep(wreckDay({ 'm.truck': WRECK - 1 }), NOON)).toBe('load');
    expect(haulStep(wreckDay({ 'm.truck': 3, 'm.drivelesson': 4 }), NOON)).toBe('load');
  });
});

// ---- the beat: dusk, and the pinned card's place ----

const world = createWorld(1);
const yard = cellCenter(YARD_CENTRE);

function beatRig(st: PeopleState, pin: string | null = HAUL_CARD) {
  const story = newStory();
  story.pin = pin as typeof story.pin;
  const beat = truckBeat();
  const runner: RunnerSave = { passedOn: 6, best: 24, forecast: 0 };
  const ctx = (tp: TimePoint): StoryCtx => {
    const cell = worldToCell(yard.x, yard.z);
    const player: StoryPlayer = { ...yard, yaw: 0, cell, crouched: false, sprinting: false, hidden: false, inBase: isYard(cell) };
    return {
      seed: 1, world, tp, dt: 1, people: st, runner, zone: null, story, run: {} as RunState, walls: {} as StoryCtx['walls'],
      player, poses: [], husks: [], seenBy: () => false, talking: null, book: {},
    };
  };
  const step = (tp: TimePoint) => {
    const c = ctx(tp), cues: StoryCue[] = [];
    beat.step(c, [], cues);
    return { cues, uses: beat.uses!(c), hud: beat.hud!(c) };
  };
  return { story, step };
}

describe('left alone, the crates come in by hand at dusk, as on any wreck day', () => {
  test('nothing is given and nothing is lost: the stores are the wreck\'s own, no trust moves, nobody says a word', () => {
    const st = wreckDay();
    const came = stores(st), knew = trust(st);
    const r = beatRig(st);
    expect(r.step(at(WRECK, 400)).cues).toEqual([]);
    expect(st.story.flags[HAUL_IN]).toBeUndefined(); // the day is not over: the job still stands
    expect(haulStep(st, at(WRECK, 400))).toBe('load');
    expect(r.step(at(WRECK, 0, 'dusk')).cues).toEqual([]);
    expect(st.story.flags[HAUL_IN]).toBe(WRECK); // in, by hand
    expect(st.story.flags[HAUL_LOADED]).toBeUndefined();
    expect([stores(st), trust(st)]).toEqual([came, knew]);
    // Exactly what a base with no truck at all has that evening.
    const plain = wreckDay({});
    expect([stores(st), trust(st)]).toEqual([stores(plain), trust(plain)]);
    expect(haulStep(st, at(WRECK, 0, 'dusk'))).toBeNull();
    expect(r.step(at(WRECK, 30, 'night')).cues).toEqual([]);
  });

  test('loaded and never set down: they are carried in from her bed at dusk the same way, with no extra and no trust', () => {
    const st = wreckDay();
    const came = stores(st), knew = trust(st);
    haul(st, NOON, HAUL_CRATES);
    const r = beatRig(st);
    expect(r.step(at(WRECK, 0, 'dusk')).cues).toEqual([]);
    expect(st.story.flags[HAUL_IN]).toBe(WRECK);
    expect([stores(st), trust(st)]).toEqual([came, knew]);
    expect(haul(st, at(WRECK, 1, 'dusk'), HAUL_STORE)).toBeNull();
  });

  test('with no truck to haul with, a wreck day\'s dusk leaves the flags as they were', () => {
    const st = wreckDay({});
    const before = { ...st.story.flags };
    beatRig(st).step(at(WRECK, 0, 'dusk'));
    expect(st.story.flags).toEqual(before);
  });
});

describe('a reload mid-carry', () => {
  test('the dawn save knows nothing of the haul: the wreck comes again, the crates stand again, and the job pays once in that run', () => {
    const st = livePeople(newPeople());
    st.story.flags['m.truck'] = 5;
    const dawn = JSON.stringify(snapshotPeople(st)); // the day's dawn save, before the wreck
    wreckArrive(st, WRECK);
    haul(st, NOON, HAUL_CRATES);
    expect(cratesGone(st.story.flags, WRECK)).toBe(true);
    // A death on the way to the store: the run starts again from the dawn's save, the truck back in her bay.
    const back = livePeople(readPeople(JSON.parse(dawn)));
    expect(back.story.flags[HAUL_LOADED]).toBeUndefined();
    expect(haulStep(back, NOON)).toBeNull(); // until the wreck's stores come in again, as base life brings them
    expect(wreckArrive(back, WRECK)).toBe(true);
    expect(cratesGone(back.story.flags, WRECK)).toBe(false);
    expect(haulStep(back, NOON)).toBe('load');
    const came = stores(back);
    expect(haul(back, NOON, HAUL_CRATES)).toBe('load');
    expect(haul(back, NOON, HAUL_STORE)).toBe('unload');
    expect(stores(back)).toEqual({ ...came, seeds: came.seeds + 1, cloth: came.cloth + 1, herbs: came.herbs + 1 });
    expect(haul(back, NOON, HAUL_STORE)).toBeNull();
    // A save taken after the job (the next dawn's) keeps it done: the flags are the story's.
    const next = livePeople(readPeople(JSON.parse(JSON.stringify(snapshotPeople(back)))));
    expect(next.story.flags[HAUL_IN]).toBe(WRECK);
    expect(next.story.flags[HAUL_LOADED]).toBe(WRECK);
  });
});

describe("the pinned card's place", () => {
  test('the crates, then the store, then nothing; it is the pin\'s own place, never Lio\'s and never lost to another objective (NG-8)', () => {
    const st = wreckDay({ 'm.truck': 5, 'met.lio': 1 });
    const r = beatRig(st);
    const card = (): MissionCard => peopleCards(st, WRECK).find((c) => c.id === HAUL_CARD)!;
    const slot = targetSlot();
    /** Where the card leads now (game/story hands this to the HUD as the pin's place). */
    const leads = (tp: TimePoint = NOON, people: PeopleState = st) => haulTarget({ people, tp }, slot);
    const CRATES = { x: HAUL_CRATES.x, z: HAUL_CRATES.z, label: "the wreck's crates" };
    const STORE = { x: HAUL_STORE.x, z: HAUL_STORE.z, label: 'the store' };
    expect(leads()).toEqual(CRATES);
    expect(leads()).toBe(slot); // written in place: nothing is made a frame
    // The beat gives the story no place for it (the HUD's target is an objective's), and no Use: those are the truck's own.
    expect(r.step(NOON).hud.target).toBeUndefined();
    expect(r.step(NOON).uses).toEqual([]);
    // The HUD pin: the haul's place with no story target, and with another mission's objective holding it.
    const main = { x: 9, z: 9, label: 'north gate', mission: 'firstrun' } as const;
    expect(pinTarget(card(), undefined, leads())).toEqual(CRATES);
    expect(pinTarget(card(), main, leads())).toEqual(CRATES);
    haul(st, NOON, HAUL_CRATES);
    expect(leads()).toEqual(STORE);
    expect(pinTarget(card(), main, leads())).toEqual(STORE);
    haul(st, NOON, HAUL_STORE);
    expect(leads()).toBeNull();
    // Nothing to haul: no place, on a day with no wreck, at dusk, or with the truck unmended.
    const other = wreckDay();
    expect(leads(NOON, other)).toEqual(CRATES);
    expect(leads(at(WRECK + 1), other)).toBeNull();
    expect(leads(at(WRECK, 5, 'dusk'), other)).toBeNull();
    expect(leads(NOON, wreckDay({ 'm.truck': WRECK }))).toBeNull();
  });
});
