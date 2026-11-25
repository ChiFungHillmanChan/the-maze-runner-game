import { expect, test } from 'vitest';
import { GATES_FAILED, GATES_LAST, GATES_OPEN, overtimeEntered, overtimeToast } from '../../src/game/overtime';

test('toasts: the last close at dusk of day 7, "stay open" from day 8, nothing else', () => {
  expect(GATES_LAST).toBe('The gates will close one last time.');
  expect(GATES_OPEN).toBe('The gates stay open.');
  expect(GATES_FAILED).toBe('The gates have failed. The Yard is no longer safe.');
  expect(overtimeToast({ type: 'phase', phase: 'dusk', day: 6 })).toBeNull();
  expect(overtimeToast({ type: 'phase', phase: 'dusk', day: 7 })).toBe(GATES_LAST);
  expect(overtimeToast({ type: 'phase', phase: 'dawn', day: 7 })).toBeNull(); // the crossing check shows that one
  expect(overtimeToast({ type: 'phase', phase: 'dusk', day: 8 })).toBe(GATES_OPEN);
  expect(overtimeToast({ type: 'phase', phase: 'dusk', day: 23 })).toBe(GATES_OPEN);
  expect(overtimeToast({ type: 'phase', phase: 'night', day: 8 })).toBeNull();
  expect(overtimeToast({ type: 'wave', day: 8, wave: 1 })).toBeNull();
});

test('overtimeEntered fires once, on any route across the last day', () => {
  expect(overtimeEntered(7, 8)).toBe(true); // the dawn after night 7
  expect(overtimeEntered(6, 8)).toBe(true); // caught on night 6: woken straight into day 8
  expect(overtimeEntered(0, 12)).toBe(true); // Continue into day 12
  expect(overtimeEntered(0, 5)).toBe(false); // Continue into day 5
  expect(overtimeEntered(8, 9)).toBe(false); // already in overtime: once only
  expect(overtimeEntered(7, 7)).toBe(false);
});
