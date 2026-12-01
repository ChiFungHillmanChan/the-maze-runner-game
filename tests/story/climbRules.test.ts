import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { day1Save, rollbackSave } from '../../src/game/carry';
import { startSave } from '../../src/game/runFlow';
import { CONFIG } from '../../src/config';
import { appendEntry, entryAt, newDev, type DevSave, type LogKind } from '../../src/story/devlog';
import { hasAirWall, hasSpikes, isRaised, kitChalked, kitLine, ladderStep, noWallsDue, rimRule } from '../../src/story/ladder';
import { PatchRegistry, recordBuild, runBuild } from '../../src/story/patches';
import { readClimb, readClimbKept, newClimb, newClimbKept } from '../../src/story/climbSave';
import { STACK, placeItem, stackHeight, stackPad, type Stack } from '../../src/story/stacks';
import { SUNSET, WEST, newWatch, spotOf, spotXZ, sunsetRun, sunsetThirdToday, watchSunset } from '../../src/story/sunset';

const day = (d: number, t = 100): TimePoint => ({ day: d, phase: 'day', t });
const dusk = (d: number, t = 620): TimePoint => ({ day: d, phase: 'dusk', t });
const night = (d: number, t: number): TimePoint => ({ day: d, phase: 'night', t });
const log = (dev: DevSave, tp: TimePoint, k: LogKind, subject?: string, place?: string): void => {
  appendEntry(dev, entryAt(dev, tp, k, subject, place, 1));
};
/** Night `d`'s first build over `dev`, recorded as the game does. */
const build = (dev: DevSave, d: number): void => {
  const { note, changed } = runBuild(dev, { seed: 1, day: d, build: 1, registry: new PatchRegistry() });
  recordBuild(dev, note, changed);
};

/** Day `d`'s climb for the next step: a finished top walked on days 1 to 4; from day 5 a white-model wall (§9.3 step 5). */
const rung = (dev: DevSave, d: number): void => (d >= 5 ? log(dev, day(d), 'wall', 'white') : log(dev, day(d), 'climb', 'e1'));

describe('the climb ladder (spec §9.3)', () => {
  test('a step for each P1 fix, one a night: raised, spikes, the air wall, the chalk wiped, no walls', () => {
    const dev = newDev();
    expect(ladderStep(dev)).toBe(0);
    for (let d = 1; d <= 6; d++) {
      rung(dev, d);
      build(dev, d);
      expect(ladderStep(dev)).toBe(Math.min(5, d));
    }
    expect([0, 1, 2, 3, 4, 5].map((s) => [isRaised(s), hasSpikes(s), hasAirWall(s), kitChalked(s)])).toEqual([
      [false, false, false, true], [true, false, false, true], [true, true, false, true], [true, true, true, true], [true, true, true, false], [true, true, true, false],
    ]);
    expect([0, 1, 2, 3, 4, 5].map(kitLine)).toEqual(['kit.chalk1', 'kit.chalk2', 'kit.spikes', 'kit.air', 'kit.smooth', null]);
  });

  test('the rim: spikes take the grip without gloves; the air wall holds you under it except from 03:00 to 05:00', () => {
    expect(rimRule(1, false, day(2))).toBe('over');
    expect(rimRule(2, false, day(3))).toBe('spikes');
    expect(rimRule(2, true, day(3))).toBe('over');
    expect(rimRule(3, true, day(4))).toBe('air');
    expect(rimRule(3, true, night(4, CONFIG.WAVE_TIMES[2] - 1))).toBe('air');
    expect(rimRule(3, true, night(4, CONFIG.WAVE_TIMES[2]))).toBe('over');
    expect(rimRule(3, false, night(4, CONFIG.WAVE_TIMES[2] + 5))).toBe('spikes');
  });

  test('No Walls is due the morning after the fifth fix, once a pass', () => {
    const dev = newDev();
    for (let d = 1; d <= 5; d++) {
      rung(dev, d);
      build(dev, d);
    }
    expect(noWallsDue(dev, night(5, 100), -1)).toBe(false);
    expect(noWallsDue(dev, day(6), -1)).toBe(true);
    expect(noWallsDue(dev, day(6), dev.pass)).toBe(false);
  });
});

describe('stacking (spec §9.2)', () => {
  test('0.5 m an item; the 50th crashes with no cap and is the last with one', () => {
    const stacks: Stack[] = [];
    for (let i = 1; i < STACK.crash; i++) expect(placeItem(stacks, 7, false)).toEqual({ result: 'placed', n: i });
    expect(stackHeight(49)).toBe(24.5);
    expect(placeItem(stacks, 7, false)).toEqual({ result: 'crash', n: 49 });
    expect(stacks[0].n).toBe(49);
    expect(placeItem(stacks, 7, true)).toEqual({ result: 'placed', n: 50 });
    expect(placeItem(stacks, 7, true)).toEqual({ result: 'full', n: 50 });
    expect(stackHeight(50)).toBeLessThan(CONFIG.WALL_H);
    expect(stackPad(stacks[0])).toMatchObject({ id: 'k7', y: 25, half: STACK.half, cell: 7 });
  });

  test('a new stack on each cell, the oldest let go past the most kept', () => {
    const stacks: Stack[] = [];
    for (let c = 0; c <= STACK.kept; c++) placeItem(stacks, c, false);
    expect(stacks).toHaveLength(STACK.kept);
    expect(stacks[0].cell).toBe(1);
  });
});

describe('the sunset (spec §9.4, Sunset)', () => {
  test('dusk, facing west and still for 30 real s: logged once a day; a turn, a drift or the day starts it again', () => {
    const w = newWatch();
    const run = (tp: TimePoint, yaw: number, secs: number, x = 0): boolean => {
      let hit = false;
      for (let t = 0; t < secs; t += 0.5) hit = watchSunset(w, tp, x, 0, yaw, 0.5) || hit;
      return hit;
    };
    expect(run(day(1), WEST, 40)).toBe(false);
    expect(run(dusk(1), 0, 40)).toBe(false);
    expect(run(dusk(1), WEST + 0.5, SUNSET.still - 1)).toBe(false);
    expect(run(dusk(1), WEST, 2, 1)).toBe(false); // a drift starts the count again
    expect(run(dusk(1), WEST, SUNSET.still + 0.5)).toBe(true);
    expect(run(dusk(1), WEST, 40)).toBe(false); // once a day
    expect(run(dusk(2), WEST, 31)).toBe(true);
  });

  test('the run of dusks at one high spot; a walk on the tops that day, another spot or a missed day breaks it', () => {
    const dev = newDev(), spot = spotOf(4.2, -69.4);
    expect(spotXZ(spot)).toEqual({ x: 4, z: -70 });
    for (let d = 1; d <= 3; d++) log(dev, dusk(d), 'sunset', spot, 'top');
    expect(sunsetRun(dev, 3, spot)).toBe(3);
    expect(sunsetRun(dev, 3, spotOf(20, 20))).toBe(0);
    log(dev, dusk(4), 'sunset', spot, 'ground');
    expect(sunsetRun(dev, 4, spot)).toBe(0);
    log(dev, dusk(5), 'sunset', spot, 'top');
    log(dev, day(5), 'climb', 'e1');
    expect(sunsetRun(dev, 5, spot)).toBe(0);
  });
});

describe("dusk.sunset3: the dev's line at the dusk the bench is earned (DevVoice.duskExtra)", () => {
  test('said on the day a run at one high spot reaches the bench, not before, not on the ground, never after the bench is given', () => {
    const dev = newDev(), spot = spotOf(4, -70);
    log(dev, dusk(1), 'sunset', spot, 'top');
    log(dev, dusk(2), 'sunset', spot, 'top');
    expect([sunsetThirdToday(dev, 1), sunsetThirdToday(dev, 2)]).toEqual([false, false]);
    log(dev, dusk(3), 'sunset', spot, 'top');
    expect(SUNSET.bench).toBe(3);
    expect(sunsetThirdToday(dev, 3)).toBe(true);
    const ground = newDev();
    for (let d = 1; d <= 3; d++) log(ground, dusk(d), 'sunset', spot, 'ground');
    expect(sunsetThirdToday(ground, 3)).toBe(false);
    // The build after it gives the bench (P19): from then on, plain dusk.sunset.
    dev.notes.push({ day: 3, build: 1, lines: [{ text: 'ADDED    Bench, north wall top.', tag: 'ADDED', rule: 'P19' } as never] });
    log(dev, dusk(4), 'sunset', spot, 'top');
    expect(sunsetThirdToday(dev, 4)).toBe(false);
  });
});

describe('the climb in the save', () => {
  test('the kept block outlives a rollback and Back to day 1, and is a copy', () => {
    const live = startSave(3);
    live.story!.climbKept = { stackCap: true, nowallPass: 0, bench: { x: 1, z: 2, y: 32 } };
    live.story!.climb.gloves = true;
    const back = rollbackSave(startSave(3), live, 'crash').story!;
    expect(back.climbKept).toEqual(live.story!.climbKept);
    expect(back.climbKept.bench).not.toBe(live.story!.climbKept.bench);
    expect(back.climb.gloves).toBe(false);
    expect(day1Save(live, 'crash').story!.climbKept.stackCap).toBe(true);
  });

  test('lenient: bad fields take their blanks on their own', () => {
    expect(readClimb(null)).toEqual(newClimb());
    expect(readClimb({ up: { x: 1, z: 2, y: 30, sit: 1 }, stacks: [{ cell: 3, n: 2 }, { cell: 3, n: 5 }, { cell: -1, n: 2 }, { cell: 4, n: 99 }], carry: 'rock', gloves: 'yes' }))
      .toEqual({ up: { x: 1, z: 2, y: 30, sit: false }, stacks: [{ cell: 3, n: 2 }], carry: null, gloves: false });
    expect(readClimb({ up: { x: 1e9, z: 0, y: 0 } }).up).toBeNull();
    expect(readClimbKept({ stackCap: true, nowallPass: 2.5, bench: { x: 1, z: 2 } })).toEqual({ ...newClimbKept(), stackCap: true });
  });
});
