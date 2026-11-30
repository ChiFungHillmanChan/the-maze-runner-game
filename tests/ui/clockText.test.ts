import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { countdownText } from '../../src/ui/clockText';

// The clock chip's countdown (spec §5.4), with the phase lengths it was planned on: day 600 s, dusk 60 s with the
// gates closing over its last 15 s, night 150 s, dawn 15 s.

test('the plan holds for these phase lengths', () => {
  expect([CONFIG.DAY, CONFIG.DUSK, CONFIG.NIGHT, CONFIG.DAWN, CONFIG.GATE_CLOSE]).toEqual([600, 60, 150, 15, 15]);
});

test('countdownText: each phase, its boundaries, and nothing while the story holds the night', () => {
  expect(countdownText('day', 0)).toEqual({ text: 'Dusk in 10:00', warn: false });
  expect(countdownText('day', 410 / 600)?.text).toBe('Dusk in 3:10');
  expect(countdownText('day', 599.5 / 600)?.text).toBe('Dusk in 0:01'); // seconds round up
  expect(countdownText('dusk', 0)).toEqual({ text: 'Gates close in 0:45', warn: true });
  expect(countdownText('dusk', 18 / 60)?.text).toBe('Gates close in 0:27');
  expect(countdownText('dusk', 45 / 60)).toEqual({ text: 'Gates closing', warn: true });
  expect(countdownText('night', 0)?.text).toBe('Dawn in 2:30');
  expect(countdownText('night', 148 / 150)?.text).toBe('Dawn in 0:02');
  expect(countdownText('night', 148 / 150, true)).toBeNull();
  expect(countdownText('dawn', 0.5)).toEqual({ text: 'Gates opening', warn: false });
  expect(countdownText('dusk', 1.2)?.text).toBe('Gates closing'); // a progress over 1
});

test('countdownText: night is no warning, and the last second before the gates close still counts', () => {
  expect(countdownText('night', 0.5)).toEqual({ text: 'Dawn in 1:15', warn: false });
  expect(countdownText('dusk', 44.5 / 60)).toEqual({ text: 'Gates close in 0:01', warn: true });
  expect(countdownText('day', -0.2)?.text).toBe('Dusk in 10:00'); // a progress under 0
});
