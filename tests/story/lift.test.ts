import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { newRoster } from '../../src/people/roster';
import { newDev, type DevSave } from '../../src/story/devlog';
import {
  AXE_STRIKES, LIFT, LIFT_SPOT, TOVE_DAY, TRIP_AT, applyBuild, axeCuts, buttonHere, doorOpen, glassWhole, heldAxe,
  inCarTop, lidShut, liftHeight, newLift, newMotion, readLift, send, spawn, stepMotion, toveUp, tripsDue, upAt,
} from '../../src/story/lift';
import { patchLine } from '../../src/story/patches';
import { newStory, readStory } from '../../src/story/state';
import { failingNow } from '../../src/story/threeAm';

const day = (d: number, t: number): TimePoint => ({ day: d, phase: 'day', t });
const night = (d: number, t: number): TimePoint => ({ day: d, phase: 'night', t });
const THREE_AM = CONFIG.WAVE_TIMES[2];

/** A dev whose notes printed `rules` (each once, on day 1) and whose tonight (night `on`) changed `ids`. */
function devWith(rules: readonly ('P13' | 'P14' | 'P15' | 'P16')[], on: number, ids: readonly string[]): DevSave {
  const d = newDev();
  const ID = { P13: 'patch.chain', P14: 'patch.button', P15: 'patch.lid', P16: 'patch.glass' } as const;
  d.notes.push({ day: 1, build: 1, lines: rules.map((r) => patchLine(ID[r], {}, { rule: r })) });
  d.tonight = { day: on, ids: [...ids] };
  return d;
}

describe('the lift\'s save block', () => {
  test('a new story has the first chain on, the glass whole, no axe and no door', () => {
    expect(newStory().lift).toEqual(newLift());
    expect(newLift()).toEqual({ v: 1, chain: 'thin', thickCut: false, glassBroken: false, axes: [], background: null, door: false });
  });

  test('an old save without the block reads as new, and each damaged field takes its blank value', () => {
    expect(readStory({ name: null }).lift).toEqual(newLift());
    expect(readLift({ chain: 'gold', thickCut: 1, glassBroken: true, axes: ['cass', 'x', 'bram'], background: 'y'.repeat(200), door: 'yes' }))
      .toEqual({ v: 1, chain: 'thin', thickCut: false, glassBroken: true, axes: ['bram', 'cass'], background: 'y'.repeat(80), door: false });
  });
});

describe('the 03:00 rule and the patches (§7.1, §8.3)', () => {
  test('a thing patched tonight fails from 03:00 to 05:00 only (threeAm failingNow, the one 03:00 reader; beta 15a)', () => {
    const d = devWith([], 4, ['chain']);
    expect(failingNow(d, night(4, THREE_AM), 'chain')).toBe(true);
    expect(failingNow(d, night(4, THREE_AM - 1), 'chain')).toBe(false);
    expect(failingNow(d, night(5, THREE_AM), 'chain')).toBe(false);
    expect(failingNow(d, night(4, THREE_AM), 'button')).toBe(false);
    expect(failingNow(undefined, night(4, THREE_AM), 'chain')).toBe(false); // an old rig: no dev memory
  });

  test('the door: chained shut, open with no chain, and a thick chain open only while it fails', () => {
    const l = newLift();
    expect(doorOpen(l, newDev(), day(1, 0))).toBe(false);
    l.chain = 'none';
    expect(doorOpen(l, newDev(), day(1, 0))).toBe(true);
    l.chain = 'thick';
    const d = devWith(['P13'], 3, ['chain']);
    expect(doorOpen(l, d, day(3, 100))).toBe(false);
    expect(doorOpen(l, d, night(3, THREE_AM + 1))).toBe(true);
  });

  test('the button: there until P14, then back only while it fails (it is removed again every build)', () => {
    expect(buttonHere(newDev(), day(5, 0))).toBe(true);
    const d = devWith(['P14'], 5, ['button']);
    expect(buttonHere(d, day(5, 0))).toBe(false);
    expect(buttonHere(d, night(5, THREE_AM))).toBe(true);
  });

  test('the lid: none until P15; on it holds but on its own patch night 03:00–05:00', () => {
    expect(lidShut(newDev(), day(2, 0))).toBe(false);
    const d = devWith(['P15'], 2, ['lid']);
    expect(lidShut(d, day(3, 0))).toBe(true);
    expect(lidShut(d, night(2, THREE_AM))).toBe(false);
  });

  test('the build puts a thick chain on a cut door (P13) and new glass in the case (P16)', () => {
    const l = newLift();
    l.chain = 'none';
    l.glassBroken = true;
    expect(applyBuild(l, ['chain', 'glass'])).toEqual(['chain', 'glass']);
    expect(l).toMatchObject({ chain: 'thick', glassBroken: false });
    l.chain = 'none';
    l.thickCut = true;
    expect(applyBuild(l, ['chain'])).toEqual([]);
    expect(l.chain).toBe('none');
    expect(glassWhole(l, newDev(), day(1, 0))).toBe(true);
    l.glassBroken = true;
    expect(glassWhole(l, newDev(), day(1, 0))).toBe(false);
  });
});

describe('the axes (§8.2)', () => {
  test('the fire axe is held over Bram\'s; Bram\'s cuts only the first chain', () => {
    expect(heldAxe({ axes: [] })).toBeNull();
    expect(heldAxe({ axes: ['bram'] })).toBe('bram');
    expect(heldAxe({ axes: ['bram', 'cass'] })).toBe('cass');
    expect(axeCuts('bram', 'thin')).toBe(true);
    expect(axeCuts('bram', 'thick')).toBe(false);
    expect(axeCuts('cass', 'thick')).toBe(true);
    expect(axeCuts(null, 'thin')).toBe(false);
    expect(axeCuts('cass', 'none')).toBe(false);
  });

  test('an axe breaks fences, gates and wrecks, never houses or root walls', () => {
    expect(Object.keys(AXE_STRIKES).sort()).toEqual(['fence', 'gate', 'wreck']);
    expect(AXE_STRIKES.house).toBeUndefined();
    expect(AXE_STRIKES.root).toBeUndefined();
  });
});

describe('the car (§8.1)', () => {
  test('8 s down, a ride waits 60 s at the bottom, then 8 s up', () => {
    const m = newMotion();
    expect(liftHeight(m)).toBe(1);
    expect(inCarTop(LIFT_SPOT.x, LIFT_SPOT.z)).toBe(true);
    expect(inCarTop(LIFT_SPOT.x, LIFT_SPOT.z + 1.2)).toBe(false);
    expect(send(m, 'up')).toBe(false);
    expect(send(m, 'down')).toBe(true);
    expect(stepMotion(m, 4)).toBeNull();
    expect(liftHeight(m)).toBeCloseTo(0.5);
    expect(stepMotion(m, 4)).toEqual({ at: 'bottom' });
    expect(stepMotion(m, LIFT.back - 1)).toBeNull();
    expect(m.at).toBe('bottom');
    stepMotion(m, 1);
    expect(m.at).toBe('up');
    expect(stepMotion(m, LIFT.way)).toEqual({ at: 'top', cargo: null });
  });

  test('a spawn trip turns at the bottom after a short wait and comes up with its cargo; one due while away waits', () => {
    const m = newMotion();
    send(m, 'down');
    spawn(m, { kind: 'supplies' });
    expect(m.queue).toEqual([{ kind: 'supplies' }]);
    stepMotion(m, LIFT.way);
    stepMotion(m, LIFT.back);
    stepMotion(m, LIFT.way);
    expect(m.at).toBe('top');
    stepMotion(m, 0.1); // the waiting trip goes
    expect(m.at).toBe('down');
    stepMotion(m, LIFT.way);
    stepMotion(m, LIFT.dwell);
    expect(stepMotion(m, LIFT.way)).toEqual({ at: 'top', cargo: { kind: 'supplies' } });
  });

  test('↑ from the bottom goes up at once', () => {
    const m = newMotion();
    send(m, 'down');
    stepMotion(m, LIFT.way);
    expect(send(m, 'up')).toBe(true);
    expect(stepMotion(m, LIFT.way)).toEqual({ at: 'top', cargo: null });
  });
});

describe('the trips (§8.1)', () => {
  const roster = newRoster();
  test('Tove on day 2, the stores on a wreck day, each once as the clock passes its time', () => {
    expect(tripsDue(day(TOVE_DAY, TRIP_AT.tove - 1), day(TOVE_DAY, TRIP_AT.tove), roster, true)).toEqual([{ kind: 'tove' }]);
    expect(tripsDue(day(TOVE_DAY, TRIP_AT.tove), day(TOVE_DAY, TRIP_AT.tove + 1), roster, true)).toEqual([]);
    expect(tripsDue(day(TOVE_DAY, 0), day(TOVE_DAY, 100), roster, false)).toEqual([]);
    expect(tripsDue(day(3, 0), day(3, 100), roster, true)).toEqual([]);
    expect(tripsDue(day(7, 0), day(7, 100), roster, true)).toEqual([{ kind: 'supplies' }]);
    expect(upAt(TRIP_AT.supplies)).toBeLessThanOrEqual(CONFIG.CAGE.riseAt);
  });

  test('an unnamed character on the morning one took a slot; a jump of days brings none', () => {
    const r = newRoster();
    r.slots[2] = { who: 'unnamed', since: 5 };
    expect(tripsDue(day(5, 0), day(5, 100), r, false)).toEqual([{ kind: 'unnamed' }]);
    expect(tripsDue(day(6, 0), day(6, 100), r, false)).toEqual([]);
    expect(tripsDue(day(4, 0), day(5, 100), r, false)).toEqual([]);
  });

  test('Tove is up once her trip is, and on every later day', () => {
    expect(toveUp(day(1, 500))).toBe(false);
    expect(toveUp(day(TOVE_DAY, upAt(TRIP_AT.tove) - 1))).toBe(false);
    expect(toveUp(day(TOVE_DAY, upAt(TRIP_AT.tove)))).toBe(true);
    expect(toveUp(night(TOVE_DAY, 0))).toBe(true);
    expect(toveUp(day(3, 0))).toBe(true);
  });
});
