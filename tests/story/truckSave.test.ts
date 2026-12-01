import { describe, expect, test } from 'vitest';
import { SPAWN } from '../../src/core/baseLayout';
import { FIT_POINT } from '../../src/core/truck';
import { startSave } from '../../src/game/runFlow';
import { becomeRunner } from '../../src/people/runner';
import { canSleep } from '../../src/game/interact';
import { missionStatus } from '../../src/story/missions';
import { RODE, partCell, truckFixed } from '../../src/story/truck';
import { StoryRig } from './harness';

// The truck's flags through a save (stage 9, Task 4; Review Focus 5): what is found, fitted and ridden is kept as
// flags in the people block, so a dawn save and a load keep it, and a death mid-carry puts the part back.

const SEED = 1;
const TRUCK_KEYS = ['m.truck', 'part.wheel', 'part.battery', 'held.wheel', 'held.battery', RODE, 'm.drivelesson'];

/** On from a dawn to the next morning. */
function toMorning(r: StoryRig): void {
  if (r.tp.phase === 'dawn') r.awake({ day: r.day + 1, phase: 'day', t: 0 }, 10);
}

/** Home to the base, asleep through the night to the dawn, whose save the rig keeps, and on to the next morning. */
function sleepThrough(r: StoryRig): void {
  r.at(SPAWN.x, SPAWN.z);
  r.jump({ day: r.day, phase: 'night', t: 0 });
  for (let i = 0; i < 400 && !canSleep(r.tp); i++) r.step([], 10);
  r.sleep();
  toMorning(r);
}

/** A New Game's save at the dawn of day 2, its runner a wayfinder since day 1 (as the old chapter 2 start had it). */
function wayfinderSave(): ReturnType<typeof startSave> {
  const save = startSave(SEED);
  becomeRunner(save.runner, 1, 60);
  save.cycle = 1;
  return save;
}

/** A rig at the dawn after Lio remembered: the truck mission opens on the day it wakes to. */
function opened(): StoryRig {
  const r = StoryRig.continueFrom(SEED, wayfinderSave());
  toMorning(r);
  r.people.story.flags['m.memlio'] = r.day;
  sleepThrough(r);
  return r;
}

describe('the truck in the save', () => {
  test('a part taken is kept by the dawn save, and a reload from before puts it back where it lay', () => {
    const r = opened();
    const before = r.snapshot();
    expect(missionStatus('truck', r.people.story.flags, r.day)).toBe('open');
    r.atCell(partCell(r.world, 'wheel')).use('partTake');
    const tookOn = r.day;
    expect(r.people.story.flags['held.wheel']).toBe(tookOn);
    sleepThrough(r);
    expect(r.snapshot().people.story.flags['held.wheel']).toBe(tookOn);
    r.restore(before);
    toMorning(r);
    expect(r.people.story.flags['held.wheel']).toBeUndefined();
    expect(r.step([], 0).props.some((p) => p.id === 'part' && p.key === 'wheel')).toBe(true);
  });

  test('the whole walk: both parts fitted, fixed the next morning, the lesson open after a ride, all through the real save code', () => {
    const r = opened();
    r.atCell(partCell(r.world, 'wheel')).use('partTake');
    r.atCell(partCell(r.world, 'battery')).use('partTake');
    r.at(FIT_POINT.x, FIT_POINT.z).use('partFit');
    expect(r.done('truck')).toBe(true);
    const fixedOn = r.day;
    sleepThrough(r);
    const flags = r.people.story.flags;
    expect(r.day).toBe(fixedOn + 1);
    expect(truckFixed(flags, r.day)).toBe(true);
    expect(missionStatus('drivelesson', flags, r.day)).not.toBe('open');
    flags[RODE] = r.day;
    expect(missionStatus('drivelesson', flags, r.day)).toBe('open');

    // The dawn's save holds the fix; the ride is added to it as a later dawn would save it.
    const snap = r.snapshot();
    snap.people.story.flags[RODE] = r.day;
    const back = StoryRig.continueFrom(SEED, snap);
    const saved = back.snapshot();
    expect(saved.v).toBe(4);
    for (const k of ['part.wheel', 'part.battery', 'm.truck', RODE]) expect(back.people.story.flags[k], k).toBe(snap.people.story.flags[k]);
    expect(back.people.story.flags['held.wheel']).toBeUndefined();
  });


});
