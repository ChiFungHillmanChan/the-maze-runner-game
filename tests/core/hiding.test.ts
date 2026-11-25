import { expect, test } from 'vitest';
import { newBreath, stepBreath } from '../../src/core/hiding';

test('breath', () => {
  const s = newBreath(); for (let i = 0; i < 59; i++) stepBreath(s, true, 0.1); expect(s.breath).toBeCloseTo(0.1, 1);
  expect(stepBreath(s, true, 0.2).gasped).toBe(true); expect(s.holding).toBe(false);
  stepBreath(s, false, 2); expect(s.breath).toBeCloseTo(3);
});

test('breath starts full, holds only while the key is down, and refills to the cap', () => {
  expect(newBreath()).toEqual({ breath: 6, holding: false, mustRelease: false });
  const s = newBreath();
  expect(stepBreath(s, true, 1)).toEqual({ gasped: false });
  expect(s.holding).toBe(true); expect(s.breath).toBeCloseTo(5);
  stepBreath(s, false, 0.1);
  expect(s.holding).toBe(false); expect(s.breath).toBeCloseTo(5.15);
  stepBreath(s, false, 10);
  expect(s.breath).toBe(6);
});

test('an empty meter cannot hold', () => {
  const s = { breath: 0, holding: false, mustRelease: false };
  expect(stepBreath(s, true, 0.1).gasped).toBe(false);
  expect(s.holding).toBe(false); expect(s.breath).toBeCloseTo(0.15);
});

test('holding the key through a gasp gasps once, then needs one release to hold again', () => {
  const s = newBreath();
  let gasps = 0;
  for (let i = 0; i < 60; i++) if (stepBreath(s, true, 0.1).gasped) gasps++;
  expect(gasps).toBe(0);
  if (stepBreath(s, true, 0.1).gasped) gasps++;
  expect(gasps).toBe(1);
  for (let i = 0; i < 20; i++) { // 2 s more with the key still down
    if (stepBreath(s, true, 0.1).gasped) gasps++;
    expect(s.holding).toBe(false);
  }
  expect(gasps).toBe(1);
  expect(s.breath).toBeCloseTo(3); // it refilled meanwhile
  stepBreath(s, false, 0.1);
  expect(stepBreath(s, true, 0.1)).toEqual({ gasped: false });
  expect(s.holding).toBe(true);
});
