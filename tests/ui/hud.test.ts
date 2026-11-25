import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { cycleFraction, dayLabel, headingDeg, hideMeterText, hudDay } from '../../src/ui/hud';

const CYCLE = CONFIG.DAY + CONFIG.DUSK + CONFIG.NIGHT + CONFIG.DAWN;

test('headingDeg: the compass bearing faced, clockwise from north, wrapped to [0, 360)', () => {
  expect(headingDeg(0)).toBeCloseTo(0);
  // Yaw π/2 faces +x, which is east: the strip centres on E.
  expect(headingDeg(Math.PI / 2)).toBeCloseTo(90);
  expect(headingDeg(Math.PI)).toBeCloseTo(180);
  // Yaw is never wrapped by the player code; the strip must cope with any number of turns either way.
  expect(headingDeg(4 * Math.PI + Math.PI / 4)).toBeCloseTo(45);
  expect(headingDeg(-Math.PI / 2)).toBeCloseTo(270);
  expect(headingDeg(-2 * Math.PI)).toBeCloseTo(0);
});

test('cycleFraction runs day, dusk, night, dawn around one dial', () => {
  expect(cycleFraction('day', 0)).toBe(0);
  expect(cycleFraction('day', 0.5)).toBeCloseTo(CONFIG.DAY / 2 / CYCLE);
  expect(cycleFraction('dusk', 0)).toBeCloseTo(CONFIG.DAY / CYCLE);
  expect(cycleFraction('night', 0)).toBeCloseTo((CONFIG.DAY + CONFIG.DUSK) / CYCLE);
  expect(cycleFraction('dawn', 1)).toBeCloseTo(1);
});

test('R15: dawn reads as the coming day, and past the last day it is overtime', () => {
  expect(hudDay({ day: 2, phase: 'day', t: 0 })).toBe(2);
  expect(hudDay({ day: 2, phase: 'night', t: 149 })).toBe(2);
  expect(hudDay({ day: 2, phase: 'dawn', t: 0 })).toBe(3);
  expect(hudDay({ day: CONFIG.DAYS, phase: 'dawn', t: 0 })).toBe(CONFIG.DAYS + 1);
  expect(hudDay({ day: 7, phase: 'dawn', t: 0 })).toBe(8);
  expect(hudDay({ day: 30, phase: 'night', t: 0 })).toBe(30);
});

test('dayLabel: "Day n / 7" up to the last day, then plain "Day n"', () => {
  expect([3, 7, 8, 12].map(dayLabel)).toEqual(['Day 3 / 7', 'Day 7 / 7', 'Day 8', 'Day 12']);
});

test('hideMeterText: the air left in whole seconds while holding, "breathing" while out', () => {
  expect(hideMeterText({ breathing: false, fill: 1, seconds: 12 })).toBe('air 12s');
  expect(hideMeterText({ breathing: false, fill: 0.5, seconds: 6 })).toBe('air 6s');
  expect(hideMeterText({ breathing: true, fill: 0.3, seconds: 2 })).toBe('breathing');
});
