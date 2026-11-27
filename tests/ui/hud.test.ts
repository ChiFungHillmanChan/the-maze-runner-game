import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { TOAST_MAX_MS, TOAST_MS, TOAST_MS_PER_CHAR, cycleFraction, dayLabel, headingDeg, hideMeterText, hudDay, toastMs } from '../../src/ui/hud';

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

test('R15: dawn reads as the coming day, with no last day', () => {
  expect(hudDay({ day: 2, phase: 'day', t: 0 })).toBe(2);
  expect(hudDay({ day: 2, phase: 'night', t: 149 })).toBe(2);
  expect(hudDay({ day: 2, phase: 'dawn', t: 0 })).toBe(3);
  expect(hudDay({ day: 7, phase: 'dawn', t: 0 })).toBe(8);
  expect(hudDay({ day: 30, phase: 'night', t: 0 })).toBe(30);
});

test('dayLabel reads "Day N": no week to count towards', () => {
  expect(dayLabel(12)).toBe('Day 12');
  expect([1, 3, 7, 8, 60].map(dayLabel)).toEqual(['Day 1', 'Day 3', 'Day 7', 'Day 8', 'Day 60']);
});

test('hideMeterText: the air left in whole seconds while holding, "breathing" while out', () => {
  expect(hideMeterText({ breathing: false, fill: 1, seconds: 12 })).toBe('air 12s');
  expect(hideMeterText({ breathing: false, fill: 0.5, seconds: 6 })).toBe('air 6s');
  expect(hideMeterText({ breathing: true, fill: 0.3, seconds: 2 })).toBe('breathing');
});

test('toastMs: a short toast keeps its 2.5 s, a long one stays to be read, and none passes the cap', () => {
  expect(toastMs('Page 3 of 12')).toBe(TOAST_MS);
  expect(toastMs('')).toBe(TOAST_MS);
  expect(toastMs('x'.repeat(100))).toBe(100 * TOAST_MS_PER_CHAR);
  expect(toastMs('x'.repeat(100))).toBeGreaterThan(TOAST_MS);
  expect(toastMs('x'.repeat(200))).toBe(TOAST_MAX_MS); // 200 characters would be 13 s: the cap holds
  expect(toastMs('x'.repeat(10_000))).toBe(TOAST_MAX_MS);
  // Never shorter for a longer text.
  expect(toastMs('x'.repeat(120))).toBeGreaterThanOrEqual(toastMs('x'.repeat(60)));
});
