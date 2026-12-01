import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import type { SoundPos } from '../../src/audio/audio';
import { cookhouseLevel } from '../../src/audio/soundscape';
import { CONFIG } from '../../src/config';
import { PHASE_LENGTH, clockJumped, type TimePoint } from '../../src/core/clock';
import { BASE_PROPS } from '../../src/core/baseLayout';
import { newRun } from '../../src/core/rules';
import { BaseLife, WRECK_TOAST, bellSwing, storesAt, toolOf, workingNear, type BaseLifeHost } from '../../src/game/baseLife';
import type { InputFrame } from '../../src/game/input';
import type { Interaction } from '../../src/game/interact';
import { newPlayer } from '../../src/game/player';
import { dawnSave } from '../../src/game/runFlow';
import type { StepFrame } from '../../src/game/system';
import type { NpcId } from '../../src/people/cast';
import { FELL_ORDER, stationSpot } from '../../src/people/duties';
import { placeSpot, type PlaceId } from '../../src/people/places';
import { cycleSeconds, type NpcPose } from '../../src/people/routine';
import { TASK_BEATS, TASK_SECONDS } from '../../src/people/work';
import { newRunner } from '../../src/people/runner';
import { MEAL_TIMES, livePeople, newPeople, readPeople, type PeopleState } from '../../src/people/state';
import { WRECK_AT, wreckArrive } from '../../src/people/wrecks';
import { GOAT_COUNT } from '../../src/render/animals';
import { HAUL_IN, HAUL_LOADED } from '../../src/story/truck';

// Base life (game/baseLife): meals at the cookhouse, a wreck's stores every seventh day, the dusk bell, the goats and the
// stumps, and the base's tool and cookhouse sounds (ruling C9, C10).

const { supplies } = CONFIG.CAGE;
const DT = 0.1;
const SEED = 3;
const ORDER: readonly TimePoint['phase'][] = ['day', 'dusk', 'night', 'dawn'];
const at = (day: number, phase: TimePoint['phase'], t: number): TimePoint => ({ day, phase, t });
const keys = (o: Partial<InputFrame> = {}): InputFrame => ({
  forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false,
  pause: false, pen: false, ...o,
});
const working = (id: NpcId, place: PlaceId, slot = 0, o: Partial<NpcPose> = {}): NpcPose => {
  const s = placeSpot(place, slot);
  return { id, x: s.x, z: s.z, yaw: s.yaw, gait: 'still', speed: 0, activity: 'work', place, onStage: true, ...o };
};

/** A BaseLife on a run of seed SEED from `start`, played the way Game plays it: onClock, anchors, use, step and draw. */
function rig(start: TimePoint, people: PeopleState = livePeople(newPeople()), poses: NpcPose[] = [], inBase?: NpcId[]) {
  const sounds = { bell: [] as SoundPos[], lift: [] as unknown[], tool: [] as [string, SoundPos][], cookhouse: [] as number[] };
  const toasts: string[] = [];
  const felled: number[] = [];
  const scene = new THREE.Group();
  const bell = new THREE.Group();
  let tp = start, journal = false;
  const host: BaseLifeHost = {
    seed: SEED, scene, people, crowd: { sim: { poses } }, base: { bell, setFelled: (n) => void felled.push(n) }, timePoint: () => tp,
    audio: {
      bell: (pos) => void sounds.bell.push(pos),
      // Never called: there is no lift. Kept on the stub so a call to it would be seen.
      ...{ cageLift: (...a: unknown[]) => void sounds.lift.push(a) },
      tool: (kind, pos) => void sounds.tool.push([kind, pos]), cookhouse: (level) => void sounds.cookhouse.push(level),
    },
    notify: (text) => void toasts.push(text), journalOpen: () => journal,
    ...(inBase ? { inBase: (id: NpcId) => inBase.includes(id) } : {}),
  };
  const sys = new BaseLife(host);
  const player = newPlayer(0);
  /**
   * One frame: the clock moves DT on, its own advance, bringing each phase event it passes (onClock, as Game does,
   * before the step); or, given `to`, it jumps there, which brings none (a sleep, a reload, a debug key).
   */
  const frame = (to?: TimePoint, input: Partial<InputFrame> = {}, aim: Interaction | null = null): StepFrame => {
    const from = tp;
    if (to) tp = to;
    else {
      let { day, phase, t } = tp;
      t += DT;
      const events: TimePoint[] = [];
      while (t >= PHASE_LENGTH[phase] - 1e-9) {
        t = Math.max(0, t - PHASE_LENGTH[phase]);
        phase = ORDER[(ORDER.indexOf(phase) + 1) % ORDER.length];
        if (phase === 'day') day++;
        events.push({ day, phase, t: 0 });
      }
      tp = { day, phase, t };
      for (const e of events) sys.onClock({ type: 'phase', phase: e.phase, day: e.day });
    }
    const f: StepFrame = { dt: DT, tp, jumped: clockJumped(from, tp, DT), input: keys(input), player, target: aim };
    if (aim && f.input.interact) sys.use(aim, f);
    sys.step(f);
    sys.draw();
    return f;
  };
  /** The clock's own advance into a new phase: its event, then the step. */
  const enter = (phase: TimePoint['phase'], day = tp.day) => {
    tp = at(day, phase, 0);
    sys.onClock({ type: 'phase', phase, day });
    return frame(tp);
  };
  return { sys, people, sounds, toasts, felled, scene, bell, player, frame, enter, tp: () => tp, journal: (on: boolean) => void (journal = on) };
}

describe('the wrecks (spec 5.2; ruling C9)', () => {
  test("in a beta run with Ewan a Husk the stores still come, with no toast naming him (the cage's trip brings them; beta 15a)", () => {
    const r = rig(at(7, 'day', WRECK_AT - 1), livePeople(newPeople()), [], ['rook']);
    const before = r.people.stores.seeds;
    for (let i = 0; i < 20; i++) r.frame();
    expect(r.toasts).toEqual([]);
    expect(r.people.stores.seeds).toBe(before + supplies.seeds);
  });

  test('a step over day 7\'s WRECK_AT brings the stores once, with one toast and no lift', () => {
    const r = rig(at(7, 'day', WRECK_AT - 1));
    const before = { ...r.people.stores };
    for (let i = 0; i < 20; i++) r.frame();
    expect(r.toasts).toEqual([WRECK_TOAST]);
    expect(r.people.stores).toEqual({ ...before, seeds: before.seeds + supplies.seeds, cloth: before.cloth + supplies.cloth, herbs: before.herbs + supplies.herbs });
    expect(r.people.story.flags.cage).toBe(7);
    expect(r.sounds.lift).toEqual([]);
    expect(r.scene.getObjectByName('cageCrates')!.visible).toBe(true);
    expect(r.scene.getObjectByName('cageCar')!.visible).toBe(false);
    r.frame(at(7, 'day', 300));
    r.frame(at(7, 'dusk', 10));
    expect(r.toasts).toHaveLength(1);
    expect(r.scene.getObjectByName('cageCrates')!.visible).toBe(false);
    // A jump from the night before to past day 14's WRECK_AT: the stores once more, still no lift.
    r.frame(at(13, 'night', 5));
    const mid = { ...r.people.stores };
    r.frame(at(14, 'day', 300));
    r.frame(at(14, 'day', 400));
    expect(r.people.stores.seeds).toBe(mid.seeds + supplies.seeds);
    expect(r.toasts).toEqual([WRECK_TOAST, WRECK_TOAST]);
    expect(r.sounds.lift).toEqual([]);
  });

  test('a reload from the dawn save gets the stores once', () => {
    // The dawn before day 7 saves the stores; a wreck's stores come on day 7 and its flag with them, so neither is in
    // that save, and a reload from it gets them again, once (Review Focus 2).
    const run = livePeople(newPeople());
    const save = JSON.parse(JSON.stringify(dawnSave(SEED, 6, newRun(), newPlayer(0), [], run, newRunner())));
    const st = livePeople(readPeople(save.people));
    const saved = { ...st.stores };
    expect(wreckArrive(st, 7)).toBe(true);
    const got = { ...saved, seeds: saved.seeds + supplies.seeds, cloth: saved.cloth + supplies.cloth, herbs: saved.herbs + supplies.herbs };
    expect(st.stores).toEqual(got);
    const flags = { ...st.story.flags };
    expect(wreckArrive(st, 7)).toBe(false);
    expect(st.stores).toEqual(got);
    expect(st.story.flags).toEqual(flags);
    const again = livePeople(readPeople(save.people));
    expect(again.stores).toEqual(saved);
    expect(wreckArrive(again, 7)).toBe(true);
    expect(again.stores).toEqual(got);
    expect(wreckArrive(again, 8)).toBe(false);
    expect(wreckArrive(again, 0)).toBe(false);
  });

  test('the wrecks keep one flag, the last day they came, however many there are', () => {
    const st = livePeople(newPeople());
    const days = Array.from({ length: 70 }, (_, i) => i + 1).filter((d) => wreckArrive(st, d));
    expect(days).toEqual([7, 14, 21, 28, 35, 42, 49, 56, 63, 70]); // a newcomer's day brings nothing
    expect(Object.keys(st.story.flags).filter((n) => n.startsWith('cage'))).toEqual(['cage']);
    expect(st.story.flags.cage).toBe(70);
    for (const d of [7, 63, 70]) expect(wreckArrive(st, d)).toBe(false);
    // A save from before kept a flag a day (cage.<day>): it reads as the one flag, the latest of them.
    const old = { ...newPeople(), story: { act: 1, flags: { 'cage.7': 7, 'met.kit': 2, 'cage.14': 14 } } };
    const back = livePeople(readPeople(JSON.parse(JSON.stringify(old))));
    expect(back.story.flags).toEqual({ cage: 14, 'met.kit': 2 });
    expect(wreckArrive(back, 14)).toBe(false);
    expect(wreckArrive(back, 21)).toBe(true);
  });

  test("a newcomer's old day brings no toast and leaves the stores as they were", () => {
    const r = rig(at(18, 'day', WRECK_AT - 0.5));
    const before = { ...r.people.stores };
    for (let i = 0; i < 10; i++) r.frame();
    expect(r.toasts).toEqual([]);
    expect(r.people.stores).toEqual(before);
  });

  test('the crates stand by the hatch on a wreck day, from WRECK_AT until dusk', () => {
    expect(storesAt(at(7, 'day', 59))).toBe(false);
    expect(storesAt(at(7, 'day', 60))).toBe(true);
    expect(storesAt(at(7, 'day', 500))).toBe(true);
    expect(storesAt(at(7, 'dusk', 0))).toBe(false);
    expect(storesAt(at(7, 'night', 5))).toBe(false);
    expect(storesAt(at(8, 'day', 300))).toBe(false);
    // The run draws them from the clock, even with no step since (a jump while paused), and the car never shows.
    const r = rig(at(7, 'day', 0));
    const car = r.scene.getObjectByName('cageCar')!, crates = r.scene.getObjectByName('cageCrates')!;
    const poses: [number | null, boolean][] = [];
    const pose = r.sys.cage.pose.bind(r.sys.cage);
    r.sys.cage.pose = (s, c) => {
      poses.push([s, c]);
      pose(s, c);
    };
    r.sys.draw();
    expect(crates.visible).toBe(false);
    r.frame(at(7, 'day', 200));
    expect(crates.visible).toBe(true);
    expect(car.visible).toBe(false);
    expect(poses).toContainEqual([null, true]);
    expect(poses.every(([s]) => s === null)).toBe(true);
    r.sys.dispose();
    expect(r.scene.getObjectByName('cageCar')).toBeUndefined();
  });

  test('loaded onto the truck they are gone from the yard (SP-7), that day only; left alone they stand until dusk as before', () => {
    const r = rig(at(7, 'day', 0));
    const crates = r.scene.getObjectByName('cageCrates')!;
    r.frame(at(7, 'day', 200));
    expect(crates.visible).toBe(true);
    r.people.story.flags[HAUL_LOADED] = 7;
    r.frame();
    expect(crates.visible).toBe(false);
    // Set down at the store, they stay gone.
    r.people.story.flags[HAUL_IN] = 7;
    r.frame();
    expect(crates.visible).toBe(false);
    // The next wreck's crates stand again: the marks are last week's.
    r.frame(at(14, 'day', 200));
    expect(crates.visible).toBe(true);
    r.frame(at(14, 'dusk', 1));
    expect(crates.visible).toBe(false);
  });
});

describe('meals at the cookhouse (ruling C10)', () => {
  const serve = (day: number) => stationSpot('serve', day, SEED, 0);

  test('the serving spot offers Eat at a meal, then Take a bowl; eating sprints longer the next day', () => {
    const [breakfast] = MEAL_TIMES;
    const people = livePeople(newPeople());
    people.stores.meals = 4;
    const r = rig(at(4, 'day', breakfast[0] + 10), people);
    const offered = () => r.sys.anchors(r.tp());
    expect(offered()).toHaveLength(1);
    const a = offered()[0];
    expect({ x: a.x, z: a.z }).toEqual(serve(4));
    expect(a.priority).toBe(0);
    expect(a.target).toEqual({ kind: 'cookhouse', eat: true });
    const meals = r.people.stores.meals;
    r.frame(undefined, { interact: true }, a.target);
    expect(r.people.stores.meals).toBe(meals - 1);
    expect(r.people.fedFor).toBe(5);
    expect(r.player.sprintScale).toBe(1); // not today
    // Eaten today: the spot offers a bowl instead, and takes one.
    expect(offered()[0].target).toEqual({ kind: 'cookhouse', eat: false });
    r.frame(undefined, { interact: true }, offered()[0].target);
    expect(r.people.hands).toBe('meal');
    expect(r.people.stores.meals).toBe(meals - 2);
    expect(offered()).toEqual([]); // hands full, eaten: nothing more here
    // Out of a meal's hours with empty hands, only a bowl; with the journal open, nothing.
    r.people.hands = null;
    r.frame(at(4, 'day', 300));
    expect(offered().map((o) => o.target)).toEqual([{ kind: 'cookhouse', eat: false }]);
    r.journal(true);
    expect(offered()).toEqual([]);
    r.journal(false);
    // The next day the bonus holds: the player's bar lasts MEALS.sprintBonus times as long.
    r.frame(at(5, 'day', 0));
    expect(r.player.sprintScale).toBe(CONFIG.MEALS.sprintBonus);
    r.frame(at(6, 'day', 0));
    expect(r.player.sprintScale).toBe(1);
    // A press on someone else's target is not the cookhouse's.
    expect(r.sys.use({ kind: 'board' }, r.frame())).toBe(false);
  });
});

describe('the dusk bell and the base', () => {
  test('on the dusk event the bell tolls three times and swings for 6 s, by the clock', () => {
    expect(bellSwing(-1)).toBe(0);
    expect(bellSwing(6)).toBe(0);
    expect(Math.abs(bellSwing(3))).toBeGreaterThan(0.2);
    const r = rig(at(7, 'day', PHASE_LENGTH.day - 1));
    const tower = BASE_PROPS.find((p) => p.kind === 'bellTower')!;
    const angles: number[] = [];
    for (let i = 0; i < 9 / DT; i++) {
      r.frame();
      angles.push(r.bell.rotation.x);
    }
    expect(r.tp().phase).toBe('dusk');
    expect(r.sounds.bell).toHaveLength(3);
    for (const p of r.sounds.bell) expect(p).toMatchObject({ x: tower.x, z: tower.z });
    expect(Math.max(...angles.map(Math.abs))).toBeGreaterThan(0.2);
    expect(r.bell.rotation.x).toBe(0); // still again after 6 s
    // The swing is the clock's: drawn at dusk t 3 with no step since, it stands where bellSwing says.
    const again = rig(at(9, 'day', 500));
    again.enter('dusk');
    again.frame(at(9, 'dusk', 2.9));
    again.sys.draw();
    expect(again.bell.rotation.x).toBeCloseTo(bellSwing(2.9), 6);
    // A jump into dusk is no dusk event: no toll, no swing.
    const jumped = rig(at(9, 'day', 500));
    jumped.frame(at(9, 'dusk', 1));
    jumped.frame(at(9, 'dusk', 3));
    expect(jumped.sounds.bell).toEqual([]);
    expect(jumped.bell.rotation.x).toBe(0);
  });

  test('the goats join the scene and amble on', () => {
    const r = rig(at(1, 'day', 100));
    const goats = r.scene.getObjectByName('goats') as THREE.InstancedMesh;
    expect(goats).toBeInstanceOf(THREE.InstancedMesh);
    expect(goats.count).toBe(GOAT_COUNT);
    const m = new THREE.Matrix4();
    r.frame();
    goats.getMatrixAt(0, m);
    const before = m.elements.slice();
    for (let i = 0; i < 20; i++) r.frame();
    goats.getMatrixAt(0, m);
    expect(m.elements).not.toEqual(before);
    r.sys.dispose();
    expect(r.scene.getObjectByName('goats')).toBeUndefined();
  });

  test('the felled trees stand as stumps: the forest follows the people state', () => {
    const r = rig(at(2, 'day', 100));
    r.sys.draw();
    expect(r.felled).toEqual([0]); // as the save has it
    r.people.felled = 2;
    r.frame();
    r.frame();
    expect(r.felled).toEqual([0, 2]); // told again only when it changes
    expect(FELL_ORDER.length).toBeGreaterThan(2);
  });

  test('the two nearest people at work within 20 m are heard at what their hands are at', () => {
    expect(toolOf({ task: 'tend', place: 'fields' })).toBe('till');
    expect(toolOf({ task: 'pound', place: 'workshop' })).toBe('hammer');
    expect(toolOf({ task: 'pound', place: 'pen' })).toBe('hammer');
    expect(toolOf({ task: 'bench', place: 'cookhouse' })).toBe('stir');
    // Quiet: wood gathered by hand (no axe is swung), a look round, a rest, a board written on, and nothing to do at all.
    expect(toolOf({ task: 'gather', place: 'forestEdge' })).toBeNull();
    expect(toolOf({ task: 'scan', place: 'fields' })).toBeNull();
    expect(toolOf({ task: 'rest', place: 'fields' })).toBeNull();
    expect(toolOf({ task: 'chart', place: 'chartHouse' })).toBeNull();
    expect(toolOf({ place: 'fields' })).toBeNull();
    const fields = placeSpot('fields', 0);
    const crowd = [
      working('bram', 'fields', 0, { task: 'tend', since: 0 }), working('wren', 'fields', 1, { task: 'tend', since: 2 }),
      working('tamsin', 'fields', 2, { task: 'tend', since: 0 }),
      working('pell', 'chartHouse', 0, { task: 'chart', since: 0 }), // quiet work
      working('ewan', 'fields', 3, { gait: 'walk' }), // on the way, not working yet
      working('juno', 'fields', 2, { activity: 'eat' }),
    ];
    const player = { x: fields.x, z: fields.z + 1 };
    const near = workingNear(crowd, player);
    expect(near.map((p) => p.id)).toHaveLength(2);
    const dist = (p: NpcPose) => Math.hypot(p.x - player.x, p.z - player.z);
    const ranked = crowd.filter((p) => p.gait === 'still' && p.activity === 'work' && toolOf(p)).sort((a, b) => dist(a) - dist(b));
    expect(near.map((p) => p.id)).toEqual(ranked.slice(0, 2).map((p) => p.id));
    expect(workingNear(crowd, { x: fields.x + 30, z: fields.z })).toEqual([]); // nobody within 20 m
    // In the game: over six seconds both of them are heard at their places, and nobody else; each once at every beat
    // of their task they pass (people/work TASK_BEATS), which is when their figure's hands land.
    const r = rig(at(2, 'day', 150), livePeople(newPeople()), crowd);
    r.player.x = player.x;
    r.player.z = player.z;
    const from = new Map(crowd.map((p) => [p.id, p.since ?? 0]));
    const heard: [string, number][] = [];
    for (let i = 0; i < 60; i++) {
      for (const p of crowd) if (p.since !== undefined) p.since += DT;
      const before = r.sounds.tool.length;
      r.frame();
      for (const [, pos] of r.sounds.tool.slice(before)) heard.push([crowd.find((p) => p.x === pos.x && p.z === pos.z)!.id, i]);
    }
    const heardAt = new Set(r.sounds.tool.map(([, p]) => `${p.x},${p.z}`));
    expect(heardAt).toEqual(new Set(near.map((p) => `${p.x},${p.z}`)));
    expect(new Set(r.sounds.tool.map(([k]) => k))).toEqual(new Set(['till']));
    for (const p of near) {
      // The frames in which a beat fell: frame i takes their count from (from + i DT) to (from + (i + 1) DT); the first frame only begins the count.
      const start = from.get(p.id)!, loop = TASK_SECONDS.tend, want: number[] = [];
      for (let go = 0; go < 3; go++) for (const b of TASK_BEATS.tend) {
        const i = Math.ceil((go * loop + b - start) / DT - 1e-9) - 1;
        if (i >= 1 && i < 60) want.push(i);
      }
      expect(heard.filter(([id]) => id === p.id).map(([, i]) => i), p.id).toEqual(want);
      expect(want.length).toBeGreaterThanOrEqual(5);
    }
    // Standing at the step with the count not moving (the clock held), nothing more is heard.
    const still = r.sounds.tool.length;
    for (let i = 0; i < 30; i++) r.frame();
    expect(r.sounds.tool).toHaveLength(still);
  });

  test('the cookhouse murmurs while people eat there, louder nearer', () => {
    expect(cookhouseLevel(0, 0)).toBe(0);
    expect(cookhouseLevel(2, 12)).toBe(1);
    expect(cookhouseLevel(2, 2)).toBeGreaterThan(0);
    expect(cookhouseLevel(2, 2)).toBeLessThan(cookhouseLevel(2, 8));
    expect(cookhouseLevel(20, 8)).toBeLessThan(cookhouseLevel(5, 8));
    expect(cookhouseLevel(100, 8)).toBe(0);
    const eaters = (['rook', 'pell', 'juno', 'bram', 'tamsin', 'ewan'] as const).map((id, i) => working(id, 'cookhouse', i, { activity: 'eat' }));
    const r = rig(at(3, 'day', 20), livePeople(newPeople()), eaters);
    const by = placeSpot('cookhouse', 0);
    r.player.x = by.x;
    r.player.z = by.z + 2;
    r.frame();
    expect(r.sounds.cookhouse.at(-1)).toBeGreaterThan(0.5);
    r.player.x = 1e4;
    r.frame();
    expect(r.sounds.cookhouse.at(-1)).toBe(0);
    r.sys.dispose();
    expect(r.sounds.cookhouse.at(-1)).toBe(0);
    expect(cycleSeconds(r.tp())).toBeGreaterThan(0);
  });
});
