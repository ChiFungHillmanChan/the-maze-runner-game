import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { NO_RESPONSE_AFTER, TestStart, touched } from '../../src/game/testStart';
import type { InputFrame } from '../../src/game/input';

// Day 1's start (beta stage 01, task 8): the clock waits for the first input; two still minutes are No Response.

const none: InputFrame = { forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false, pause: false, pen: false };

test('any move, look, press or hold is input; Esc (pause) alone is not', () => {
  expect(touched(none)).toBe(false);
  expect(touched({ ...none, pause: true })).toBe(false);
  for (const over of [{ forward: 1 }, { strafe: -1 }, { lookDX: 2 }, { lookDY: -1 }, { sprint: true }, { crouch: true }, { interact: true }, { useHeld: true }, { lantern: true }, { journal: true }, { pen: true }, { fire: true }, { orbitHeld: true }, { jump: true }]) {
    expect(touched({ ...none, ...over }), JSON.stringify(over)).toBe(true);
  }
});

test('day 1 waits until the first input, then runs for good', () => {
  const s = new TestStart();
  expect([s.begun, s.step(1, 10, false), s.step(1, 10, false), s.left]).toEqual([false, 'wait', 'wait', NO_RESPONSE_AFTER - 20]);
  expect(s.step(1, 1 / 60, true)).toBe('run');
  expect([s.begun, s.step(1, 500, false)]).toEqual([true, 'run']);
});

test("the wait day 1 had before the input that started it (the dev's open.moved, beta stage 03); none past day 1 or with no input", () => {
  const s = new TestStart();
  s.step(1, 3, false);
  s.step(1, 4.5, false);
  expect(s.waited).toBeNull();
  s.step(1, 1 / 60, true);
  expect(s.waited).toBe(7.5);
  s.step(1, 10, true);
  expect(s.waited).toBe(7.5);
  const late = new TestStart();
  late.step(2, 1, true);
  expect(late.waited).toBeNull();
  const free = new TestStart(true);
  free.step(1, 1, true);
  expect(free.waited).toBeNull();
  const idle = new TestStart();
  while (idle.step(1, 1, false) === 'wait');
  expect(idle.waited).toBeNull(); // No Response started it, not an input
});

test('two still minutes reach No Response, once', () => {
  expect(NO_RESPONSE_AFTER).toBe(120);
  const s = new TestStart();
  let steps = 0, last = s.step(1, 1, false);
  for (; last === 'wait'; last = s.step(1, 1, false)) steps++;
  expect([steps, last]).toEqual([NO_RESPONSE_AFTER - 1, 'idle']);
  expect(s.step(1, 1, false)).toBe('run');
});

test('a run woken past day 1, or one that never waits, runs at once', () => {
  expect(new TestStart().step(3, 1, false)).toBe('run');
  expect(new TestStart(true).step(1, 1, false)).toBe('run');
});

test("main.ts: a New Game opens on `Test #{n} started.`; day 1 waits in every run but a Continue (save, no reload)", () => {
  const main = readFileSync(new URL('../../src/main.ts', import.meta.url), 'utf8');
  expect(main).toContain("opening: save === null && reload === null ? spoken(S2['open.black'], loadTest(kv).n) : null, testStart: save === null || reload !== null,");
});
