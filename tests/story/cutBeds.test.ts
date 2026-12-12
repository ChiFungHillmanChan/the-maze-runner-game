import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { deletedFlag, rescuedFlag } from '../../src/people/husks';
import { STIR, isBelow, pathCentre } from '../../src/story/burrow';
import {
  BED_CELLS, BED_NIGHT, BOTTOM, CONSOLE_SPOT, EXTRA_BED_CELLS, SIGN_SPOT, TERMINAL_SPOT, bedNear, bedPlate, bedStirRadius, bedsOf, bedTime,
  crouchLine, inBed, sleepLine, stirBeds,
} from '../../src/story/cutBeds';
import { REMY_POOL, S10 } from '../../src/story/script/s10';

// `_cut/`'s beds (beta stage 07, spec §8.4, §8.5): where they are, whose, their plates, when they are slept in, the sleep
// talk, and the stir that a still crouch never raises.

const DAY = { day: 3, phase: 'day', t: 100 } as const;
const NIGHT = { day: 3, phase: 'night', t: 60 } as const;

describe('the beds', () => {
  test('ten at cells 3, 6, 9, 12, 15, 17, 21, 24, 27 and 31, NPC_01 to NPC_10; each person cut this run gets one more at 18, 29, 30', () => {
    const ten = bedsOf([]);
    expect(ten.map((b) => b.cell)).toEqual([...BED_CELLS]);
    expect(ten.map((b) => b.plate)).toEqual(Array.from({ length: 10 }, (_, i) => `NPC_${String(i + 1).padStart(2, '0')}`));
    expect(ten[9].owner).toBe('you');
    const more = bedsOf(['pell', 'kit']);
    expect(more.slice(10).map((b) => [b.owner, b.cell, b.plate])).toEqual([['pell', EXTRA_BED_CELLS[0], 'NPC_11'], ['kit', EXTRA_BED_CELLS[1], 'NPC_12']]);
    for (const b of more) expect(isBelow(b.spot.x, b.spot.z), b.plate).toBe(true);
  });

  test('a plate: before v0.3 for the ten, the day for one cut this run', () => {
    const [ivo] = bedsOf([]);
    expect(bedPlate(ivo, {})).toEqual({ name: 'NPC_01', removed: 'Removed: before v0.3' });
    const pell = bedsOf(['pell'])[10];
    expect(bedPlate(pell, { 'dropped.pell': 4 })).toEqual({ name: 'NPC_11', removed: 'Removed: day 4' });
  });

  test('slept in by day and all of night 7; empty by night; never once rescued or deleted; one cut only from their day', () => {
    const [ivo] = bedsOf([]);
    expect([bedTime(DAY), bedTime(NIGHT), bedTime({ day: BED_NIGHT, phase: 'night', t: 10 })]).toEqual([true, false, true]);
    expect(inBed(ivo, {}, DAY)).toBe(true);
    expect(inBed(ivo, {}, NIGHT)).toBe(false);
    expect(inBed(ivo, { [rescuedFlag('ivo')]: 2 }, DAY)).toBe(false);
    expect(inBed(ivo, { [deletedFlag('ivo')]: 2 }, DAY)).toBe(false);
    const pell = bedsOf(['pell'])[10];
    expect(inBed(pell, { 'dropped.pell': 4 }, DAY)).toBe(false);
    expect(inBed(pell, { 'dropped.pell': 3 }, DAY)).toBe(true);
  });

  test('the sleep talk: each one\'s old line, NPC_10\'s from the pool by day; Juno and Wren say more to a crouch', () => {
    expect(sleepLine('ivo', 3)).toBe(S10.ivo.old[0]);
    expect(sleepLine('you', 2)).toBe(REMY_POOL[2 % REMY_POOL.length]);
    expect(crouchLine('juno')).toBe(S10.juno.sleep[0]);
    expect(crouchLine('wren')).toBe(S10.wren.sleep[0]);
    expect(crouchLine('ivo')).toBeNull();
  });

  test('the plate read is the nearest bed\'s cell within reach', () => {
    const beds = bedsOf([]);
    const c = pathCentre(BED_CELLS[4]);
    expect(bedNear(beds, c.x, c.z)?.owner).toBe(beds[4].owner);
    expect(bedNear(beds, c.x + 100, c.z)).toBeNull();
  });
});

describe('the stir', () => {
  const p = { x: 0, z: 0, crouched: false, sprinting: false, lantern: false, still: false };

  test('crouched and still, nobody hears you; walking past a sleeper stirs it, and it settles once you go', () => {
    expect(bedStirRadius({ ...p, crouched: true, still: true })).toBe(0);
    expect(bedStirRadius(p)).toBeGreaterThan(0);
    const beds = bedsOf([]).slice(0, 1), at = beds[0].spot;
    const near = { ...p, x: at.x + 0.3, z: at.z };
    const up = stirBeds([0], beds, [true], near, 1);
    expect(up[0]).toBeCloseTo(STIR.rise);
    expect(stirBeds(up, beds, [false], near, 1)[0]).toBeLessThan(up[0]); // an empty bed stirs nobody
    expect(stirBeds(up, beds, [true], { ...near, crouched: true, still: true }, 1)[0]).toBeLessThan(up[0]);
  });

  test('stop in the dark and the sleeper settles; a light still gives you away until you crouch or put it out', () => {
    const beds = bedsOf([]).slice(0, 1);
    const still = { ...p, ...beds[0].spot, still: true };
    const lit = { ...still, lantern: true };
    expect(stirBeds([1], beds, [true], still, 1)[0]).toBeCloseTo(1 - STIR.fall);
    expect(stirBeds([1], beds, [true], lit, 1)[0]).toBeGreaterThan(STIR.wake);
    expect(stirBeds([1], beds, [true], { ...lit, crouched: true }, 1)[0]).toBeLessThan(1);
  });

  test('one pass along the middle of the first passage warns a walker, but a sprint or a lit lantern wakes the sleeper', () => {
    const beds = bedsOf([]).slice(0, 1);
    for (const dt of [1 / 60, 0.1]) {
      const peak = (sprinting: boolean, lantern: boolean) => {
        let levels = [0], max = 0;
        const speed = sprinting ? CONFIG.PLAYER.sprint : CONFIG.PLAYER.walk;
        for (let z = BOTTOM.z; z > BOTTOM.z - 4 * CONFIG.CELL; z -= dt * speed) {
          levels = stirBeds(levels, beds, [true], { ...p, x: BOTTOM.x, z, sprinting, lantern }, dt);
          max = Math.max(max, levels[0]);
        }
        return max;
      };
      expect(peak(false, false)).toBeGreaterThan(0.5);
      expect(peak(false, false)).toBeLessThan(STIR.wake);
      expect(peak(true, false)).toBeGreaterThanOrEqual(STIR.wake);
      expect(peak(false, true)).toBeGreaterThanOrEqual(STIR.wake);
    }
  });
});

test('the heart room\'s machines and the sign stand below; the lift\'s bottom is the burrow\'s start', () => {
  for (const s of [TERMINAL_SPOT, CONSOLE_SPOT, SIGN_SPOT, BOTTOM]) expect(isBelow(s.x, s.z)).toBe(true);
  expect(Math.hypot(TERMINAL_SPOT.x - CONSOLE_SPOT.x, TERMINAL_SPOT.z - CONSOLE_SPOT.z)).toBeCloseTo(2.8);
});
