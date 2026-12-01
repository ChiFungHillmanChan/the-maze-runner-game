import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { CELL_COUNT } from '../../src/core/grid';
import { CAST } from '../../src/people/cast';
import { becomeRunner, newRunner } from '../../src/people/runner';
import { hasFlag, newPeople, setFlag } from '../../src/people/state';
import { mission } from '../../src/story/ids';
import { copyStory, MAX_OUT_ROW, migrateOutcomes, migrateStory, newStory, readStory, type StorySave } from '../../src/story/state';

/** A story block with every field in use. */
const full = (): StorySave => ({
  name: 'Wren-Ash',
  gateBlocks: 3,
  rescue: { day: 15, ivo: 10, cache: 20, slab: 30, phase: 'cached' },
  trap: { cell: 40, lit: true },
  core: { cell: 50 },
  items: { traps: 2, swings: 5 },
  final: { day: 41, live: false, column: ['rook', 'mara'], taken: ['kit'] },
  pin: 'rescue',
  outRow: 2,
  tube: { cell: 60, carried: true },
  test: 4,
  idles: 2,
  opener: 'crash',
  climb: { up: { x: 4, z: -69.5, y: 32, sit: false }, stacks: [{ cell: 70, n: 12 }], carry: 'log', gloves: true },
  climbKept: { stackCap: true, nowallPass: 1, bench: { x: 4, z: -69.6, y: 32 } },
  husks: { extra: ['pell', 'kit'], catches: { you: 1, fen: 2 } },
  world: { sealed: [12], doors: ['e40', 'b400N'], tool: true, raid: { day: 4, said: true } },
  tool: { v: 1, taken: true, shots: 17, deleted: [{ who: 'you', day: 2 }, { who: 'ivo', day: 4 }], locked: 5 },
  grey: { seen: ['rally', 'untitled'], sat: true },
  lift: { v: 1, chain: 'none', thickCut: true, glassBroken: false, axes: ['bram', 'cass'], background: 'A line.', door: true },
});

describe('readStory', () => {
  test('a story block round-trips through readStory', () => {
    const s = full();
    expect(readStory(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(readStory({ ...s, core: 'carried', rescue: null, trap: null, final: null })).toEqual({ ...s, core: 'carried', rescue: null, trap: null, final: null });
    expect(readStory(JSON.parse(JSON.stringify(newStory())))).toEqual(newStory());
  });

  test('anything that is not an object reads as a new story', () => {
    for (const raw of [null, undefined, 7, 'story', [], true]) expect(readStory(raw)).toEqual(newStory());
  });

  test('a bad name becomes null; a good one is cleaned', () => {
    expect(readStory({ ...full(), name: '<b>' }).name).toBeNull();
    expect(readStory({ ...full(), name: 42 }).name).toBeNull();
    expect(readStory({ ...full(), name: 'x'.repeat(CONFIG.NAME.max + 1) }).name).toBeNull();
    expect(readStory({ ...full(), name: '  Ada   Lee ' }).name).toBe('Ada Lee');
  });

  test('cells outside the grid drop their block', () => {
    const s = full();
    expect(readStory({ ...s, rescue: { ...s.rescue, ivo: -7 } }).rescue).toBeNull();
    expect(readStory({ ...s, rescue: { ...s.rescue, cache: CELL_COUNT } }).rescue).toBeNull();
    expect(readStory({ ...s, rescue: { ...s.rescue, slab: 1.5 } }).rescue).toBeNull();
    expect(readStory({ ...s, trap: { cell: -1, lit: true } }).trap).toBeNull();
    expect(readStory({ ...s, core: { cell: CELL_COUNT } }).core).toBeNull();
    expect(readStory({ ...s, rescue: { ...s.rescue, ivo: CELL_COUNT - 1 } }).rescue).not.toBeNull();
    expect(readStory({ ...s, trap: { cell: 0, lit: false } }).trap).toEqual({ cell: 0, lit: false });
  });

  test('a rescue with an unknown phase or a bad day is dropped; a core is a cell or "carried"', () => {
    const s = full();
    expect(readStory({ ...s, rescue: { ...s.rescue, phase: 'dancing' } }).rescue).toBeNull();
    expect(readStory({ ...s, rescue: { ...s.rescue, day: 0 } }).rescue).toBeNull();
    expect(readStory({ ...s, core: 'dropped' }).core).toBeNull();
    expect(readStory({ ...s, core: 'carried' }).core).toBe('carried');
  });

  test('items clamp to 0..99 and gateBlocks to 0..1000', () => {
    const s = readStory({ ...full(), gateBlocks: 5000, items: { traps: 250, swings: -4 } });
    expect(s.gateBlocks).toBe(1000);
    expect(s.items).toEqual({ traps: 99, swings: 0 });
    expect(readStory({ ...full(), gateBlocks: -2, items: { traps: 'many' } }).gateBlocks).toBe(0);
    expect(readStory({ ...full(), items: { traps: 'many' } }).items).toEqual({ traps: 0, swings: 0 });
  });

  test('unknown people are left out of the column and the taken', () => {
    const s = readStory({ ...full(), final: { day: 41, live: false, column: ['rook', 'nobody', 7, 'mara', 'rook'], taken: ['ghost', 'kit'] } });
    expect(s.final).toEqual({ day: 41, live: false, column: ['rook', 'mara'], taken: ['kit'] });
    expect(readStory({ ...full(), final: { day: 41, live: false, column: 'rook', taken: null } }).final).toEqual({ day: 41, live: false, column: [], taken: [] });
    expect(readStory({ ...full(), final: { day: 'x', live: true, column: [], taken: [] } }).final).toBeNull();
  });

  // E2E-5. Spec 8.1: "At the exit you hold the gun and the 20 Husks come." 5.1: "at the exit there are always 20."
  test("a night read live is an old final run's dusk save (nothing saves one now): it reads as chosen and not begun, nobody picked (E2E-5)", () => {
    const old = { ...full(), final: { day: 41, live: true, column: ['rook', 'mara'], taken: ['kit'] } };
    expect(readStory(JSON.parse(JSON.stringify(old))).final).toEqual({ day: 41, live: false, column: [], taken: [] });
  });

  test("a pin is a mission id, a person's card (SP-6) or null", () => {
    expect(readStory({ ...full(), pin: 'rescue' }).pin).toBe('rescue');
    for (const pin of ['story.juno', 'bowl.any', 'herbs.juno', 'resin.ewan']) expect(readStory({ ...full(), pin }).pin, pin).toBe(pin);
    // A save of before NF-7, pinned on the bowl under its person's id, loads pinned on the bowl's one card.
    for (const pin of ['bowl.fen', 'bowl.oren']) expect(readStory({ ...full(), pin }).pin, pin).toBe('bowl.any');
    expect(readStory({ ...full(), pin: 'bowl.nobody' }).pin).toBeNull();
    for (const pin of ['story.nobody', 'story.', '.juno', 'truck.lio', 'rest']) expect(readStory({ ...full(), pin }).pin, pin).toBeNull();
    expect(readStory({ ...full(), pin: 'nope' }).pin).toBeNull();
    expect(readStory({ ...full(), pin: 5 }).pin).toBeNull();
    expect(readStory({ name: 'Ada' }).pin).toBeNull();
  });

  test('outRow is a whole count clamped to 0..99; a missing one is 0', () => {
    const outRow = (x: unknown): number => readStory({ ...full(), outRow: x }).outRow;
    expect(outRow(2)).toBe(2);
    expect(outRow(-1)).toBe(0);
    expect(outRow(1e9)).toBe(MAX_OUT_ROW);
    expect(MAX_OUT_ROW).toBe(99);
    expect(outRow(2.6)).toBe(3);
    expect(outRow('x')).toBe(0);
    expect(readStory({ name: 'Ada' }).outRow).toBe(0);
  });

  test('every cast member is a known person', () => {
    const ids = CAST.map((d) => d.id);
    expect(readStory({ ...full(), final: { day: 41, live: false, column: ids, taken: [] } }).final?.column).toEqual(ids);
  });
});

describe('copyStory', () => {
  test('is a deep copy: nothing is shared with the original', () => {
    const s = full();
    const c = copyStory(s);
    expect(c).toEqual(s);
    c.items.traps = 9;
    c.rescue!.phase = 'free';
    c.trap!.lit = false;
    c.final!.column.push('sol');
    c.final!.taken.push('sol');
    expect(s).toEqual(full());
    expect(copyStory({ ...s, core: { cell: 5 } }).core).not.toBe(s.core);
    expect(copyStory(newStory())).toEqual(newStory());
  });

  test('copies the pin and the nights out', () => {
    const c = copyStory({ ...newStory(), pin: 'whisper', outRow: 4 });
    expect(c.pin).toBe('whisper');
    expect(c.outRow).toBe(4);
  });

  test('copies the map tube, unshared', () => {
    const s = full();
    const c = copyStory(s);
    expect(c.tube).toEqual({ cell: 60, carried: true });
    expect(c.tube).not.toBe(s.tube);
    c.tube!.carried = false;
    expect(s.tube!.carried).toBe(true);
    expect(copyStory(newStory()).tube).toBeNull();
  });
});

describe('migrateOutcomes', () => {
  const peopleWith = (flags: Record<string, number>) => {
    const p = newPeople();
    for (const [name, day] of Object.entries(flags)) setFlag(p, name, day);
    return p;
  };

  test('a rescue done without Ivo home gains m.rescue.hurt on its day', () => {
    const p = peopleWith({ 'm.rescue': 16, 'rescue.lost': 16 });
    migrateOutcomes(p);
    expect(p.story.flags).toEqual({ 'm.rescue': 16, 'rescue.lost': 16, 'm.rescue.hurt': 16 });
  });

  test('a rescue done with Ivo home gains m.rescue.home on its day', () => {
    const p = peopleWith({ 'm.rescue': 16, 'rescue.home': 16 });
    migrateOutcomes(p);
    expect(p.story.flags).toEqual({ 'm.rescue': 16, 'rescue.home': 16, 'm.rescue.home': 16 });
  });

  test('SE-3: a rescue Ivo came back from alone (rescue.home with rescue.alone) gains m.rescue.hurt, as the new game records it; an old forecast is then his map tube', () => {
    const p = peopleWith({ 'm.rescue': 17, rescue: 17, 'rescue.home': 17, 'rescue.alone': 17 });
    migrateOutcomes(p);
    expect(p.story.flags).toEqual({ 'm.rescue': 17, rescue: 17, 'rescue.home': 17, 'rescue.alone': 17, 'm.rescue.hurt': 17 });
    const read = peopleWith({ 'm.rescue': 17, 'rescue.home': 17, 'rescue.alone': 17, 'm.forecast': 19 });
    migrateOutcomes(read);
    expect(read.story.flags).toEqual({ 'm.rescue': 17, 'rescue.home': 17, 'rescue.alone': 17, 'm.rescue.hurt': 17, 'm.maptube': 19 });
  });

  test('Ivo dead after a rescue lost or left is alive and hurt on that day; a dead Ivo with no such rescue stays dead', () => {
    for (const how of ['rescue.lost', 'rescue.left']) {
      const p = peopleWith({ 'm.rescue': 16, [how]: 16, 'dead.ivo': 16 });
      migrateOutcomes(p);
      expect(p.story.flags, how).toEqual({ 'm.rescue': 16, [how]: 16, 'm.rescue.hurt': 16, 'ivo.hurt': 16 });
    }
    const p = peopleWith({ 'dead.ivo': 30 });
    migrateOutcomes(p);
    expect(p.story.flags).toEqual({ 'dead.ivo': 30 });
  });

  test('m.forecast becomes m.maptube on its day after a hurt rescue, and goes in every case', () => {
    const hurt = peopleWith({ 'm.rescue': 16, 'rescue.left': 16, 'dead.ivo': 16, 'm.forecast': 18 });
    migrateOutcomes(hurt);
    expect(hurt.story.flags).toEqual({ 'm.rescue': 16, 'rescue.left': 16, 'm.rescue.hurt': 16, 'ivo.hurt': 16, 'm.maptube': 18 });
    const home = peopleWith({ 'm.rescue': 16, 'rescue.home': 16, 'm.forecast': 16 });
    migrateOutcomes(home);
    expect(home.story.flags).toEqual({ 'm.rescue': 16, 'rescue.home': 16, 'm.rescue.home': 16 });
    const stray = peopleWith({ 'm.forecast': 9 });
    migrateOutcomes(stray);
    expect(stray.story.flags).toEqual({});
  });

  test('stage 6: a done whisper gains its outcome on its day, confront when either page was confronted, else trust', () => {
    const confronted = peopleWith({ 'm.whisper': 24, 'confront.wren': 23 });
    migrateOutcomes(confronted);
    expect(confronted.story.flags).toEqual({ 'm.whisper': 24, 'confront.wren': 23, 'm.whisper.confront': 24 });
    const dace = peopleWith({ 'm.whisper': 24, 'confront.dace': 22 });
    migrateOutcomes(dace);
    expect(dace.story.flags['m.whisper.confront']).toBe(24);
    const trusted = peopleWith({ 'm.whisper': 24 });
    migrateOutcomes(trusted);
    expect(trusted.story.flags).toEqual({ 'm.whisper': 24, 'm.whisper.trust': 24 });
    // One with its outcome keeps it.
    const kept = peopleWith({ 'm.whisper': 24, 'm.whisper.trust': 24, 'confront.dace': 22 });
    migrateOutcomes(kept);
    expect(kept.story.flags).toEqual({ 'm.whisper': 24, 'm.whisper.trust': 24, 'confront.dace': 22 });
  });

  test('stage 6: a passed trial gains box.set on its day, and a done council m.box on its day; a flag set keeps its day', () => {
    const passed = peopleWith({ 'm.test': 6 });
    migrateOutcomes(passed);
    expect(passed.story.flags).toEqual({ 'm.test': 6, 'box.set': 6 });
    const council = peopleWith({ 'm.council': 41 });
    migrateOutcomes(council);
    expect(council.story.flags).toEqual({ 'm.council': 41, 'm.box': 41 });
    const set = peopleWith({ 'm.test': 6, 'box.set': 5, 'm.council': 41, 'm.box': 39 });
    migrateOutcomes(set);
    expect(set.story.flags).toEqual({ 'm.test': 6, 'box.set': 5, 'm.council': 41, 'm.box': 39 });
  });

  test('a rescue that has its outcome, no done rescue, and no flags are left as they are', () => {
    const cases: Record<string, number>[] = [{ 'm.rescue': 16, 'm.rescue.hurt': 16 }, { 'rescue.lost': 16 }, {}];
    for (const flags of cases) {
      const p = peopleWith(flags);
      migrateOutcomes(p);
      expect(p.story.flags).toEqual(flags);
    }
  });
});

describe('migrateStory', () => {
  test('a save past cycle 0 marks the opening done: trailer, arrival and the first night', () => {
    const people = newPeople();
    const story = migrateStory(people, 40, false, newRunner());
    for (const id of ['trailer', 'arrival', 'night1'] as const) expect(hasFlag(people, mission(id))).toBe(true);
    for (const id of ['place', 'test', 'ready', 'kill'] as const) expect(hasFlag(people, mission(id))).toBe(false);
    expect(story).toEqual(newStory());
  });

  test('a save at cycle 0 marks nothing', () => {
    const people = newPeople();
    migrateStory(people, 0, false, newRunner());
    expect(people.story.flags).toEqual({});
  });

  test('a runner block with a pass marks place and test done', () => {
    const people = newPeople();
    const runner = newRunner();
    becomeRunner(runner, 6, 25);
    migrateStory(people, 9, false, runner);
    expect(hasFlag(people, mission('place'))).toBe(true);
    expect(hasFlag(people, mission('test'))).toBe(true);
    expect(hasFlag(people, mission('ready'))).toBe(false);
  });

  test('SE-1: a pass it marks sets the box on that day too (it runs after migrateOutcomes), and a box already set keeps its day', () => {
    const people = newPeople();
    const runner = newRunner();
    becomeRunner(runner, 6, 25);
    migrateStory(people, 9, false, runner);
    expect(people.story.flags[mission('test')]).toBe(6);
    expect(people.story.flags['box.set']).toBe(6);
    const set = newPeople();
    setFlag(set, 'box.set', 4);
    migrateStory(set, 9, false, runner);
    expect(set.story.flags['box.set']).toBe(4);
    // No pass, no box.
    const none = newPeople();
    migrateStory(none, 9, false, newRunner());
    expect(none.story.flags['box.set']).toBeUndefined();
  });

  test('an open core door marks ready and kill done', () => {
    const people = newPeople();
    migrateStory(people, 30, true, newRunner());
    expect(hasFlag(people, mission('ready'))).toBe(true);
    expect(hasFlag(people, mission('kill'))).toBe(true);
    expect(hasFlag(people, mission('test'))).toBe(false);
  });

  test('a flag already set keeps its day', () => {
    const people = newPeople();
    setFlag(people, mission('arrival'), 1);
    migrateStory(people, 40, false, newRunner());
    expect(people.story.flags[mission('arrival')]).toBe(1);
  });
});
