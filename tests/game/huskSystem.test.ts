import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { CELL_COUNT, cellCenter } from '../../src/core/grid';
import { inSealed } from '../../src/core/sealed';
import { NAMES_KEY, loadNames } from '../../src/core/keep';
import type { KV } from '../../src/core/save';
import { isYard, ringDist } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import { liveBoxSource } from '../../src/game/collision';
import { HuskSystem, type HuskParts, pickHint } from '../../src/game/huskSystem';
import type { InputFrame } from '../../src/game/input';
import { NightFlow, SMASH_TIME, WRONG_SPEED } from '../../src/game/nightFlow';
import { newPlayer, type PlayerState } from '../../src/game/player';
import { runCue, type StoryParts } from '../../src/game/storyHost';
import type { StepFrame } from '../../src/game/system';
import { HUSK_LOOKS } from '../../src/people/husks';
import { newPeople, setFlag } from '../../src/people/state';
import { newDev, type DevSave } from '../../src/story/devlog';
import { CALL_RIGHT, CALL_WRONG } from '../../src/story/script/s10';
import { newStory } from '../../src/story/state';

export const mem = (): KV => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};

const W = createWorld(7);
const NIGHT = { day: 2, phase: 'night' as const, t: 30 };
/** A maze cell 50 rings out: far from every gate. */
const OUT = [...Array(CELL_COUNT).keys()].find((c) => !isYard(c) && !inSealed(W.base.sealed, c) && ringDist(c) === 50)!;

/** A Husk system on a fake night (the hooks it sets, nothing else), or on `night`, with a store and a log. */
export const huskRig = (over: Partial<HuskParts> = {}) => {
  const kv = mem(), notify = vi.fn(), logEvent = vi.fn();
  const night = { lookOf: () => HUSK_LOOKS.you, nightSpeed: () => 1, views: () => [] } as unknown as NightFlow;
  const dev: DevSave = newDev();
  const parts: HuskParts = {
    seed: 3, kv, story: newStory(), people: newPeople(), night, player: newPlayer(OUT), timePoint: () => ({ day: 4, phase: 'day', t: 10 }),
    notify, log: { logEvent }, dev: () => dev, uiRoot: {} as HTMLElement, touch: () => false, smash: vi.fn(() => true), ...over,
  };
  return { sys: new HuskSystem(parts), parts, kv, notify, logEvent, night: parts.night, dev };
};

/** One step's frame: `input` over nothing pressed. */
const frame = (player: PlayerState, input: Partial<InputFrame> = {}, dt = 0.1): StepFrame => ({
  dt, tp: NIGHT, jumped: false, player, target: null,
  input: { forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false, pause: false, pen: false, ...input },
});

/**
 * A night with Husks 0 (Ivo's) and 1 (Cass's) risen beside the player at OUT, awake: the system's own NightFlow, the
 * god flag on so no catch ends the test.
 */
const nightRig = () => {
  const flow = new NightFlow(W, new THREE.Scene(), new THREE.Group(), { coreDoorOpen: false }, CONFIG.HUSKS.lights, () => [0, 1, 2]);
  flow.god = true;
  flow.sync(NIGHT);
  const player = newPlayer(OUT), c = cellCenter(OUT);
  Object.assign(flow.husks[0], { x: c.x + 3, z: c.z });
  Object.assign(flow.husks[1], { x: c.x - 3, z: c.z });
  const boxes = liveBoxSource(W, NIGHT, 1);
  for (let t = 0; t < CONFIG.HUSK.emerge + 0.2; t += 0.1) flow.step(0.1, false, player, boxes);
  Object.assign(flow.husks[0], { x: c.x + 3, z: c.z }); // back beside the player, wherever they wandered
  Object.assign(flow.husks[1], { x: c.x + 30, z: c.z });
  const r = huskRig({ night: flow, player });
  return { ...r, flow, player, boxes };
};

describe("HuskSystem: the run's Husks", () => {
  test("built, it rolls in the people already cut and dresses the night's Husks by the run's list", () => {
    const people = newPeople();
    setFlag(people, 'dropped.pell', 3);
    const r = huskRig({ people });
    expect(r.parts.story.husks.extra).toEqual(['pell']);
    expect(r.sys.ownerOf(10)).toBe('pell');
    expect(r.night.lookOf(10)).toBe(HUSK_LOOKS.pell);
    setFlag(people, 'dropped.kit', 4);
    r.sys.step(frame(r.parts.player));
    expect(r.parts.story.husks.extra).toEqual(['pell', 'kit']);
  });

  test("P6: each night's Husks rise at +10% a fix, to +30%", () => {
    const r = huskRig();
    expect(r.night.nightSpeed()).toBe(1);
    r.dev.notes.push({ day: 2, build: 1, lines: [{ rule: 'P6' }, { rule: 'P1' }] } as never, { day: 3, build: 2, lines: [{ rule: 'P6' }] } as never);
    expect(r.night.nightSpeed()).toBeCloseTo(1.2);
  });

  test("learn: the run's flag, the names book written through, and the toast once a run", () => {
    const r = huskRig();
    expect(r.sys.learn('cass.statue')).toBe(true);
    expect(r.parts.people.story.flags['learned.cass']).toBe(4);
    expect(loadNames(r.kv).learned).toEqual(['cass']);
    expect(r.notify).toHaveBeenLastCalledWith('A name, remembered: Cass');
    expect(r.sys.learn('cass.note')).toBe(false); // the same name from its other place
    expect(r.notify).toHaveBeenCalledTimes(1);
    expect(r.sys.learn('remy.standin')).toBe(true);
    expect(loadNames(r.kv).learned).toEqual(['cass', 'remy']);
    expect(r.notify).toHaveBeenLastCalledWith('A name, remembered: Remy');
    expect(r.sys.learn('nowhere' as never)).toBe(false);
    expect(r.sys.ring()).toEqual(['cass', 'you']);
  });

  test('the book survives the run: a new run starts with it, its ring too, and its flags clear', () => {
    const kv = mem();
    kv.setItem(NAMES_KEY, JSON.stringify({ learned: ['oren', 'remy'] }));
    const r = huskRig({ kv });
    expect(r.sys.learned).toEqual(['oren', 'remy']);
    expect(r.sys.ring()).toEqual(['oren', 'you']);
    expect(r.parts.people.story.flags['learned.oren']).toBeUndefined();
    expect(r.sys.learn('oren.fountain')).toBe(true); // the run's own first time: said again
    expect(loadNames(kv).learned).toEqual(['oren', 'remy']);
  });
});

describe('catches toward Stand-In (§7.3)', () => {
  test("each Husk's catches are its own; the third by the same one is Stand-In, and Remy's name is learned", () => {
    const r = huskRig();
    expect(r.sys.caught(0, false)).toBeNull();
    expect(r.sys.caught(1, false)).toBeNull();
    expect(r.sys.caught(0, true)).toBeNull();
    expect([r.sys.catchesBy('ivo'), r.sys.catchesBy('cass'), r.sys.catchesBy('oren')]).toEqual([2, 1, 0]);
    expect(r.sys.learned).toEqual([]);
    expect(r.sys.caught(0, true)).toBe('double'); // sprinting or not
    expect(r.sys.learned).toEqual(['remy']);
    expect(r.parts.story.husks.catches).toEqual({ ivo: 3, cass: 1 });
  });

  test("NPC_10's touch at a walk is Stand-In the first time; at a sprint it is one catch; the truck's trap is no Husk's", () => {
    const r = huskRig();
    expect(r.sys.caught(9, true)).toBeNull();
    expect(r.sys.catchesBy('you')).toBe(1);
    expect(r.sys.caught(null, false)).toBeNull();
    expect(r.sys.caught(9, false)).toBe('double');
    expect(r.sys.caught(20, false)).toBeNull(); // a debug Husk: no owner, no tally
    expect(r.parts.story.husks.catches).toEqual({ you: 2 });
  });
});

describe('calling a name (§7.6, §17.8)', () => {
  test('hold Q near a Husk: the ring opens on it and takes the mouse; up picks the oldest; the release calls it right', () => {
    const r = nightRig();
    r.sys.learn('ivo.tube');
    r.sys.learn('cass.statue');
    r.sys.step(frame(r.player));
    expect(r.sys.ringOpen).toBe(false);
    r.sys.step(frame(r.player, { callHeld: true }));
    expect(r.sys.ringOpen).toBe(true);
    const look = frame(r.player, { callHeld: true, lookDX: 0, lookDY: -60 }).input;
    r.sys.steal(look);
    expect([look.lookDX, look.lookDY]).toEqual([0, 0]); // the view holds still
    r.sys.step(frame(r.player, { callHeld: true }));
    r.sys.step(frame(r.player)); // let go
    expect(r.sys.ringOpen).toBe(false);
    expect(r.flow.husks[0].mode).toBe('called');
    expect(r.sys.following()).toEqual([0]);
    expect(r.logEvent).toHaveBeenCalledWith('callright', 'ivo');
    expect(r.notify).toHaveBeenLastCalledWith(CALL_RIGHT); // a wall can hide the plate that answers
  });

  test('a wrong name on the ring is told in words too', () => {
    const r = nightRig();
    r.sys.learn('cass.statue');
    r.sys.step(frame(r.player));
    r.sys.step(frame(r.player, { callHeld: true }));
    r.sys.steal(frame(r.player, { callHeld: true, lookDX: 0, lookDY: -60 }).input);
    r.sys.step(frame(r.player, { callHeld: true }));
    r.sys.step(frame(r.player));
    expect(r.flow.husks[0].mode).toBe('chase');
    expect(r.notify).toHaveBeenLastCalledWith(CALL_WRONG);
  });

  test('the open ring says how a name is picked, until one is', () => {
    expect(pickHint(null, false)).toBe('Move the mouse to a name, then let go of Q');
    expect(pickHint(null, true)).toBe('Slide to a name, then let go');
    expect(pickHint(0, false)).toBeNull();
  });

  test("beta stage 07: the bedside in `_cut/` (no night's Husk near): the ring opens on the sleeper, and the call goes to the lift's hook", () => {
    const r = huskRig();
    const player = newPlayer(OUT);
    let bed: { husk: number; owner: 'ivo' | 'cass' } | null = { husk: 0, owner: 'ivo' };
    const calls: [number, string, boolean][] = [];
    r.sys.bedside = () => bed;
    r.sys.onBedCall = (husk, owner, right) => void calls.push([husk, owner, right]);
    r.sys.learn('ivo.tube');
    const call = (): void => {
      r.sys.step(frame(player));
      r.sys.step(frame(player, { callHeld: true }));
      expect(r.sys.ringOpen).toBe(true);
      const look = frame(player, { callHeld: true, lookDX: 0, lookDY: -60 }).input;
      r.sys.steal(look);
      r.sys.step(frame(player, { callHeld: true }));
      r.sys.step(frame(player)); // let go, on the first name: Ivo
    };
    call();
    expect(calls).toEqual([[0, 'ivo', true]]);
    expect(r.logEvent).toHaveBeenCalledWith('callright', 'ivo');
    bed = { husk: 1, owner: 'cass' };
    call();
    expect(calls[1]).toEqual([1, 'cass', false]);
    expect(r.logEvent).toHaveBeenCalledWith('callwrong', 'cass');
    // Stood up (no sleeper at your side any more) with the ring open: it closes, and nobody is called.
    r.sys.step(frame(player));
    r.sys.step(frame(player, { callHeld: true }));
    bed = null;
    r.sys.step(frame(player, { callHeld: true }));
    expect(r.sys.ringOpen).toBe(false);
    r.sys.step(frame(player));
    expect(calls).toHaveLength(2);
  });

  test('a release in the dead middle calls nobody; with no names known, the ring never opens', () => {
    const r = nightRig();
    r.sys.step(frame(r.player, { callHeld: true }));
    expect(r.sys.ringOpen).toBe(false); // no names yet
    r.sys.learn('ivo.tube');
    r.sys.step(frame(r.player));
    r.sys.step(frame(r.player, { callHeld: true }));
    expect(r.sys.ringOpen).toBe(true);
    r.sys.step(frame(r.player));
    expect(r.flow.husks[0].mode).not.toBe('called');
    expect(r.logEvent).not.toHaveBeenCalledWith('callright', expect.anything());
  });

  test("Q held with the journal open (or a scene, a pause) turns the journal's tabs: no ring, no call", () => {
    const r = nightRig();
    r.sys.learn('ivo.tube');
    r.sys.drawPlates(new THREE.PerspectiveCamera(), true);
    r.sys.step(frame(r.player, { callHeld: true }));
    expect(r.sys.ringOpen).toBe(false);
    r.sys.step(frame(r.player));
    r.sys.drawPlates(new THREE.PerspectiveCamera(), false);
    r.sys.step(frame(r.player, { callHeld: true }));
    expect(r.sys.ringOpen).toBe(true);
    r.sys.drawPlates(new THREE.PerspectiveCamera(), true); // a scene starts: the ring closes with no call
    r.sys.step(frame(r.player));
    expect([r.sys.ringOpen, r.flow.husks[0].mode]).toEqual([false, expect.not.stringMatching('called')]);
  });

  test("a wrong name: it lunges, 15% faster till dawn, and the log has it; a Husk out of earshot hears nothing", () => {
    const r = nightRig();
    expect(r.sys.callName(0, 'cass')).toBe('wrong');
    const h = r.flow.husks[0];
    expect(h.mode).toBe('chase');
    expect(h.speed).toBeCloseTo(WRONG_SPEED);
    expect(r.logEvent).toHaveBeenCalledWith('callwrong', 'ivo');
    expect(r.sys.callName(99, 'ivo')).toBeNull(); // not out
    expect(r.sys.callName(0, 'ivo')).toBe('right'); // the right one after all: it stops and follows
    expect(h.mode).toBe('called');
    expect(r.sys.callName(0, 'ivo')).toBeNull(); // following already
  });

  test('a called Husk follows on through dawn and the day, is never spawned twice, and the lift lets it go', () => {
    const r = nightRig();
    r.sys.callName(0, 'ivo');
    r.flow.dawn();
    expect(r.flow.husks.map((h) => h.id)).toEqual([0]);
    r.flow.sync({ day: 3, phase: 'day', t: 10 });
    expect(r.flow.husks.map((h) => h.id)).toEqual([0]);
    for (let i = 0; i < 20; i++) r.flow.step(0.1, false, r.player, r.boxes);
    expect(r.flow.husks[0].mode).toBe('called');
    r.flow.sync({ day: 3, phase: 'night', t: 30 });
    expect(r.flow.husks.map((h) => h.id).sort()).toEqual([0, 1, 2]);
    expect(r.flow.husks.filter((h) => h.id === 0)).toHaveLength(1);
    expect(r.sys.letGo(0)).toBe(true);
    expect(r.flow.husks.map((h) => h.id).sort()).toEqual([1, 2]);
    expect(r.sys.letGo(1)).toBe(false); // not following
  });
});

describe('the base raid (§7.1)', () => {
  test("HuskSystem.raid sends every Husk out not following you, at the pen's whole gate and fences", () => {
    const raid = vi.fn((_ids: readonly number[], _targets: readonly { id: string }[], _onSmash: (p: string, id: number) => void) => 2);
    const night = { lookOf: () => HUSK_LOOKS.you, views: () => [{ id: 0, mode: 'patrol' }, { id: 1, mode: 'called' }, { id: 4, mode: 'chase' }], raid } as unknown as NightFlow;
    const people = newPeople();
    setFlag(people, 'broke.pen.gate', 2);
    const r = huskRig({ night, people });
    expect(r.sys.raid()).toBe(2);
    const [ids, targets, onSmash] = raid.mock.calls[0]!;
    expect(ids).toEqual([0, 4]);
    expect(targets.map((t) => t.id)).toEqual(['pen.west', 'pen.east']);
    onSmash('pen.west', 0);
    expect(r.parts.smash).toHaveBeenCalledWith('pen.west');
    r.sys.raid([4]);
    expect(raid.mock.calls[1]![0]).toEqual([4]);
  });

  test('raiding Husks walk to each piece in turn, smash it after SMASH_TIME, ignore you on top of them, and sink at dawn', () => {
    const r = nightRig(), c = cellCenter(OUT);
    const smashed: [string, number][] = [];
    const targets = [{ id: 'a', x: c.x + 3.5, z: c.z }, { id: 'b', x: c.x + 2.5, z: c.z }];
    expect(r.flow.raid([0, 9], targets, (piece, id) => void smashed.push([piece, id]))).toBe(1); // 9 is not out
    const h = r.flow.husks[0];
    expect(h.mode).toBe('raid');
    Object.assign(r.player, { x: h.x, z: h.z });
    const at = { ...r.player };
    for (let t = 0; t < 2 * SMASH_TIME + 2; t += 0.1) expect(r.flow.step(0.1, false, at as PlayerState, r.boxes)).not.toBe('caught');
    expect(smashed).toEqual([['a', 0], ['b', 0]]);
    expect(h.mode).toBe('raid');
    expect(Math.hypot(h.x - c.x - 2.5, h.z - c.z)).toBeLessThan(CONFIG.HUSK.arrive + 1e-9);
    r.flow.dawn();
    expect(r.flow.husks).toHaveLength(0);
  });
});

test("the story's learn cue reaches the Husk system through the host (Game: learn → HuskSystem.learn)", () => {
  const learn = vi.fn();
  runCue({ learn } as unknown as StoryParts, { kind: 'learn', source: 'bram.sheet' });
  expect(learn).toHaveBeenCalledWith('bram.sheet');
  const game = readFileSync(new URL('../../src/game/Game.ts', import.meta.url), 'utf8');
  expect(game).toContain('learn: (source) => void this.husks.learn(source),');
  expect(game).toContain('this.husks.steal(input);');
  expect(game).toContain('this.husks.drawPlates(this.view.camera, paused || shot !== null || this.ui.journal.isOpen);');
});

// Beta 15e: a called Husk across a reload. Each dawn records who follows you; a run loaded with them has them rise
// beside you at the night, following, and none of them by day.
describe('a called Husk across a reload', () => {
  test('onDawn writes the owners following you on the story block, and none once nobody follows', () => {
    const r = nightRig();
    expect(r.sys.callName(0, 'ivo')).toBe('right');
    r.flow.dawn();
    r.sys.onDawn!(2);
    expect(r.parts.story.husks.called).toEqual(['ivo']);
    r.flow.letGo(0);
    r.sys.onDawn!(3);
    expect(r.parts.story.husks.called).toBeUndefined();
  });

  test('loaded with one called: nothing by day; at the night it rises beside you, following; never one rescued since', () => {
    const flow = new NightFlow(W, new THREE.Scene(), new THREE.Group(), { coreDoorOpen: false }, CONFIG.HUSKS.lights, () => [0, 1, 2]);
    flow.god = true;
    const story = newStory(), people = newPeople();
    story.husks.called = ['cass', 'oren'];
    setFlag(people, 'rescued.oren', 1);
    const player = newPlayer(OUT);
    const r = huskRig({ night: flow, player, story, people });
    const DAY = { day: 2, phase: 'day' as const, t: 30 };
    r.sys.step({ ...frame(player), tp: DAY });
    expect(flow.following()).toEqual([]);
    flow.sync(NIGHT);
    r.sys.step(frame(player));
    expect(flow.following()).toEqual([1]);
    const h = flow.husks.find((x) => x.id === 1)!;
    expect(Math.hypot(h.x - player.x, h.z - player.z)).toBeLessThan(CONFIG.CELL);
    r.sys.step(frame(player)); // once only: let go later, it is not brought back again
    flow.letGo(1);
    r.sys.step(frame(player));
    expect(flow.following()).toEqual([]);
  });
});
