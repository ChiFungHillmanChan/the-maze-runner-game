import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { YARD_CENTRE, cellCenter, cellXY, worldToCell } from '../../src/core/grid';
import type { RunState } from '../../src/core/rules';
import { isYard, sectorOfCell } from '../../src/core/sectors';
import { FIT_POINT, TRUCK_HOME } from '../../src/core/truck';
import { createWorld } from '../../src/core/world';
import type { RunnerSave } from '../../src/people/runner';
import { livePeople, newPeople, type PeopleState } from '../../src/people/state';
import type { Beat, PropView, StoryCtx, StoryCue, StoryHud, StoryInput, StoryPlayer, StoryUse } from '../../src/story/beat';
import { PART_FITTED, PART_TAKEN, TRUCK_DONE, TRUCK_RUNNING, truckBeat } from '../../src/story/beats/truck';
import { MEMORY_PEOPLE, type MissionId } from '../../src/story/ids';
import { fragmentCell } from '../../src/story/memories';
import { barredCells } from '../../src/story/sites';
import { newStory, type StorySave } from '../../src/story/state';
import { PARTS, PART_PLACE, partCell } from '../../src/story/truck';

// The old truck's fix mission (stage 9, Task 4): where the wheel and the battery lie, taking them and fitting them at
// the truck, the morning toast and the guide's place.

const world = createWorld(1);
const yard = cellCenter(YARD_CENTRE);
const WHEEL = cellCenter(partCell(world, 'wheel'));
const BATTERY = cellCenter(partCell(world, 'battery'));
const toasts = (cues: readonly StoryCue[]): string[] => cues.flatMap((c) => (c.kind === 'toast' ? [c.text] : []));
const chebyshev = (a: number, b: number): number => {
  const [ax, ay] = cellXY(a), [bx, by] = cellXY(b);
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
};
const markCell = (w: typeof world, zone: number, slot: number): number => w.landmarks.find((l) => l.zone === zone && l.slot === slot)!.cell;

describe('partCell', () => {
  test.each([1, 2, 3, 4, 5])('seed %i: in its zone, 2–4 cells from its landmark, never barred or a fragment, distinct and fixed', (seed) => {
    const w = createWorld(seed);
    const barred = barredCells(w);
    const fragments = new Set([...MEMORY_PEOPLE.map((n) => fragmentCell(w, n)), fragmentCell(w, 'oldcamp')]);
    expect(fragments.size).toBe(20);
    for (const p of PARTS) {
      const c = partCell(w, p), { zone, slot } = PART_PLACE[p];
      expect(sectorOfCell(c), p).toBe(zone);
      const d = chebyshev(c, markCell(w, zone, slot));
      expect(d, p).toBeGreaterThanOrEqual(2);
      expect(d, p).toBeLessThanOrEqual(4);
      expect(barred(c), p).toBe(false);
      expect(fragments.has(c), p).toBe(false);
      expect(partCell(createWorld(seed), p), p).toBe(c);
    }
    expect(partCell(w, 'wheel')).not.toBe(partCell(w, 'battery'));
  });
});

interface Out {
  cues: StoryCue[];
  uses: readonly StoryUse[];
  props: readonly PropView[];
  hud: Partial<StoryHud>;
}

interface Rig {
  people: PeopleState;
  story: StorySave;
  beat: Beat;
  player: { x: number; z: number };
  day: number;
  flags: Record<string, number>;
  ctx(): StoryCtx;
  step(inputs?: StoryInput[]): Out;
}

function rig(flags: Record<string, number> = {}, day = 3, pin: MissionId | null = 'truck'): Rig {
  const people = livePeople(newPeople());
  Object.assign(people.story.flags, flags);
  const runner: RunnerSave = { passedOn: 6, best: 24, forecast: 0 };
  const story = newStory();
  story.pin = pin;
  const r: Rig = {
    people, story, beat: truckBeat(), player: { ...yard }, day,
    get flags() { return people.story.flags; },
    ctx() {
      const cell = worldToCell(r.player.x, r.player.z);
      const tp: TimePoint = { day: r.day, phase: 'day', t: 100 };
      const player: StoryPlayer = { ...r.player, yaw: 0, cell, crouched: false, sprinting: false, hidden: false, inBase: cell >= 0 && isYard(cell) };
      return {
        seed: 1, world, tp, dt: 1, people, runner, zone: null, story: r.story, run: {} as RunState, walls: {} as StoryCtx['walls'],
        player, poses: [], husks: [], seenBy: () => false, talking: null, book: {},
      };
    },
    step(inputs = []) {
      const c = r.ctx();
      const cues: StoryCue[] = [];
      r.beat.step(c, inputs, cues);
      return { cues, uses: r.beat.uses!(c), props: r.beat.props!(c), hud: r.beat.hud!(c) };
    },
  };
  return r;
}

const TAKE: StoryInput[] = [{ kind: 'use', use: 'partTake' }];
const FIT: StoryInput[] = [{ kind: 'use', use: 'partFit' }];
const OPEN = { 'm.memlio': 2 };

/** Taken where it lies, then carried to the truck. */
function takeAt(r: Rig, at: { x: number; z: number }): Out {
  r.player = { ...at };
  return r.step(TAKE);
}
function fitAt(r: Rig): Out {
  r.player = { ...FIT_POINT };
  return r.step(FIT);
}

describe('the beat', () => {
  test('not open yet: no props, no uses and no target', () => {
    for (const r of [rig({}, 3), rig(OPEN, 2)]) {
      const out = r.step();
      expect(out.props).toEqual([]);
      expect(out.uses).toEqual([]);
      expect(out.hud.target).toBeUndefined();
    }
  });

  test('the props: the wheel and then the battery, at their cell centres', () => {
    expect(rig(OPEN).step().props).toEqual([
      { id: 'part', key: 'wheel', state: 'wheel', x: WHEEL.x, z: WHEEL.z, yaw: 0 },
      { id: 'part', key: 'battery', state: 'battery', x: BATTERY.x, z: BATTERY.z, yaw: 0 },
    ]);
  });

  test('taking the wheel: held, the toast, gone from the props, and the fit use at the truck', () => {
    const r = rig(OPEN);
    r.player = { ...WHEEL };
    expect(r.step().uses).toContainEqual({
      use: 'partTake', x: WHEEL.x, z: WHEEL.z, reach: 1.6, priority: 2, prompt: 'Pick up the wheel', verb: 'Pick up',
    });
    const { cues, props, uses } = r.step(TAKE);
    expect(r.flags['held.wheel']).toBe(3);
    expect(toasts(cues)).toEqual([PART_TAKEN.wheel]);
    expect(PART_TAKEN.wheel).toBe('You have the wheel. Take it to the truck by the workshop.');
    expect(PART_TAKEN.battery).toBe('You have the battery. Take it to the truck by the workshop.');
    expect(props.map((p) => p.key)).toEqual(['battery']);
    expect(uses).toContainEqual({
      use: 'partFit', x: FIT_POINT.x, z: FIT_POINT.z, reach: 3.0, priority: 2, prompt: 'Fit the wheel to the truck', verb: 'Fit',
    });
  });

  test('out of reach: a take 5 m from both parts changes nothing', () => {
    const r = rig(OPEN);
    r.player = { x: WHEEL.x + 5, z: WHEEL.z };
    expect(Math.hypot(r.player.x - BATTERY.x, r.player.z - BATTERY.z)).toBeGreaterThan(5);
    const before = { ...r.flags };
    expect(r.step(TAKE).cues).toEqual([]);
    expect(r.flags).toEqual(before);
  });

  test('fitting one: fitted, no longer held, its toast, and the mission not done', () => {
    const r = rig(OPEN);
    takeAt(r, WHEEL);
    const { cues } = fitAt(r);
    expect(r.flags['part.wheel']).toBe(3);
    expect(r.flags['held.wheel']).toBeUndefined();
    expect(toasts(cues)).toEqual([PART_FITTED.wheel]);
    expect(PART_FITTED).toEqual({ wheel: 'You fit the wheel. Now the battery.', battery: 'You fit the battery. Now the wheel.' });
    expect(r.flags['m.truck']).toBeUndefined();
  });

  test('fitting both, one at a time: the mission done, Lio and Ewan up a story step', () => {
    const r = rig(OPEN);
    const lio = r.people.trust.lio, ewan = r.people.trust.ewan;
    takeAt(r, WHEEL);
    fitAt(r);
    takeAt(r, BATTERY);
    const { cues } = fitAt(r);
    expect(r.flags['m.truck']).toBe(3);
    expect(r.people.trust.lio).toBe(lio + CONFIG.TRUST.storyStep);
    expect(r.people.trust.ewan).toBe(ewan + CONFIG.TRUST.storyStep);
    expect(toasts(cues)).toEqual([TRUCK_DONE]);
    expect(TRUCK_DONE).toBe("That's both parts. Lio and Ewan will have the truck running by morning.");
  });

  test('fitting both at once: one use for both, and it completes the truck', () => {
    const r = rig(OPEN);
    takeAt(r, WHEEL);
    takeAt(r, BATTERY);
    r.player = { ...FIT_POINT };
    const fits = r.step().uses.filter((u) => u.use === 'partFit');
    expect(fits.map((u) => u.prompt)).toEqual(['Fit the wheel and the battery to the truck']);
    const { cues } = r.step(FIT);
    expect(r.flags['m.truck']).toBe(3);
    expect(toasts(cues)).toEqual([TRUCK_DONE]);
  });

  test('the target: the dead tree, then the collapsed arch, and the truck while carrying', () => {
    const tree = cellCenter(markCell(world, PART_PLACE.wheel.zone, PART_PLACE.wheel.slot));
    const arch = cellCenter(markCell(world, PART_PLACE.battery.zone, PART_PLACE.battery.slot));
    expect(rig(OPEN).step().hud.target).toEqual({ x: tree.x, z: tree.z, label: 'the dead tree', mission: 'truck' });
    expect(rig({ ...OPEN, 'part.wheel': 3 }).step().hud.target).toEqual({ x: arch.x, z: arch.z, label: 'the collapsed arch', mission: 'truck' });
    expect(rig({ ...OPEN, 'held.battery': 3 }).step().hud.target).toEqual({ x: FIT_POINT.x, z: FIT_POINT.z, label: 'the truck', mission: 'truck' });
    // Only while the card is pinned, as the memory and old camp cards.
    expect(rig(OPEN, 3, null).step().hud.target).toBeUndefined();
  });

  test('when she is fixed: the morning toast, no parts, and the lesson points at her bay', () => {
    const done = { ...OPEN, 'm.truck': 4, 'part.wheel': 4, 'part.battery': 4 };
    const r = rig(done, 4);
    expect(toasts(r.step([{ kind: 'dawn', cycle: 4 }]).cues)).toEqual([TRUCK_RUNNING]);
    expect(TRUCK_RUNNING).toBe('Lio and Ewan have the old truck running. Ask Lio to take you for a drive.');
    expect(toasts(r.step([{ kind: 'dawn', cycle: 3 }]).cues)).toEqual([]);
    r.day = 5;
    const out = r.step();
    expect(out.props).toEqual([]);
    expect(out.uses).toEqual([]);
    const lesson = rig({ ...done, 'rode.lio': 5 }, 5, 'drivelesson');
    expect(lesson.step().hud.target).toEqual({ x: TRUCK_HOME.x, z: TRUCK_HOME.z, label: 'the truck', mission: 'drivelesson' });
  });
});
