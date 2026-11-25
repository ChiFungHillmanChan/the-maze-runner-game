import { expect, test } from 'vitest';
import { GameClock, type ClockEvent } from '../../src/core/clock';

const VN = [[2, 4, 6], [3, 5, 6]];
const label = (e: ClockEvent) =>
  e.type === 'phase' ? `phase:${e.phase}:${e.day}` : e.type === 'wave' ? `wave:${e.wave}` : 'vault' in e ? `${e.type}:${e.vault}` : e.type;

test('huge dt emits every event in order (Review Focus 1)', () => {
  const c = new GameClock(VN);
  expect(c.advance(240 + 60 + 150 + 15 + 1).map(label)).toEqual(
    ['phase:dusk:1', 'gatesClosing', 'phase:night:1', 'wave:1', 'wave:2', 'wave:3', 'phase:dawn:1', 'gatesOpening', 'phase:day:2']);
  expect(c.timePoint()).toEqual({ day: 2, phase: 'day', t: expect.closeTo(1, 5) });
});

test('vault events only on its nights', () => {
  const c = new GameClock(VN, { day: 2, phase: 'night', t: 0 });
  const ev = c.advance(150).map(label);
  expect(ev).toEqual(expect.arrayContaining(['vaultOpen:0', 'vaultWarn:0', 'vaultClosed:0']));
  expect(ev.some(l => l.endsWith(':1') && l.startsWith('vault'))).toBe(false);
});

test('vault events land at night t = 75, 120 and 138, in time order with the waves', () => {
  const c = new GameClock(VN, { day: 6, phase: 'night', t: 0 });
  expect(c.advance(150).map(label)).toEqual([
    'wave:1', 'wave:2', 'vaultOpen:0', 'vaultOpen:1', 'vaultWarn:0', 'vaultWarn:1', 'wave:3',
    'vaultClosed:0', 'vaultClosed:1', 'phase:dawn:6', 'gatesOpening']);
  // vault 1 alone on night 3, with its own times
  const d = new GameClock(VN, { day: 3, phase: 'night', t: 74 });
  expect(d.advance(1).map(label)).toEqual(['wave:2', 'vaultOpen:1']);
  expect(d.advance(44.9).map(label)).toEqual([]);
  expect(d.advance(0.1).map(label)).toEqual(['vaultWarn:1']);
});

test('gatesClosing fires at dusk t = 45', () => {
  const c = new GameClock(VN, { day: 1, phase: 'dusk', t: 0 });
  expect(c.advance(44.9)).toEqual([]);
  expect(c.advance(0.2).map(label)).toEqual(['gatesClosing']);
});

test('an event fires when the advance reaches it exactly (t_before < T <= t_after)', () => {
  const c = new GameClock(VN);
  expect(c.advance(240).map(label)).toEqual(['phase:dusk:1']);
  expect(c.timePoint()).toEqual({ day: 1, phase: 'dusk', t: 0 });
  const n = new GameClock(VN, { day: 1, phase: 'night', t: 0 });
  expect(n.advance(5).map(label)).toEqual(['wave:1']);
  expect(n.advance(0).map(label)).toEqual([]);
  expect(n.advance(0.001).map(label)).toEqual([]);
});

test('a single day has exactly one of each event, however it is stepped', () => {
  const big = new GameClock(VN).advance(240 + 60 + 150 + 15).map(label);
  const small = new GameClock(VN);
  const got: string[] = [];
  for (let i = 0; i < 465 * 4; i++) got.push(...small.advance(0.25).map(label));
  expect(got).toEqual(big);
});

test('read-only accessors follow the state', () => {
  const c = new GameClock(VN);
  c.advance(250);
  expect([c.day, c.phase, c.t]).toEqual([1, 'dusk', expect.closeTo(10, 5)]);
});

test('timeUp at dawn of cycle 7, then frozen', () => {
  const c = new GameClock(VN, { day: 7, phase: 'night', t: 149 });
  expect(c.advance(2).map(label)).toContain('timeUp');
  expect(c.advance(10)).toEqual([]);
});

test('timeUp comes once, right after the cycle-7 dawn events', () => {
  const c = new GameClock(VN, { day: 7, phase: 'night', t: 149 });
  expect(c.advance(2).map(label)).toEqual(['phase:dawn:7', 'gatesOpening', 'timeUp']);
  expect(c.advance(1000)).toEqual([]);
  expect(c.phase).toBe('dawn');
  expect(c.day).toBe(7);
});

test('dawn of cycle 6 is not the end', () => {
  const c = new GameClock(VN, { day: 6, phase: 'night', t: 149 });
  expect(c.advance(20).map(label)).toEqual(['phase:dawn:6', 'gatesOpening', 'phase:day:7']);
});

test('wakeAtDawn', () => {
  const c = new GameClock(VN);
  c.wakeAtDawn(3);
  expect(c.timePoint()).toEqual({ day: 3, phase: 'dawn', t: 0 });
});

test('wakeAtDawn(7) makes the next advance emit timeUp, once', () => {
  const c = new GameClock(VN);
  c.wakeAtDawn(7);
  expect(c.advance(0.1).map(label)).toEqual(['timeUp']);
  expect(c.advance(0.1)).toEqual([]);
});

test('a clock constructed into dawn of cycle 7 emits timeUp on its first advance', () => {
  const c = new GameClock(VN, { day: 7, phase: 'dawn', t: 0 });
  expect(c.advance(1).map(label)).toEqual(['timeUp']);
  expect(c.advance(1)).toEqual([]);
});

test('wakeAtDawn before cycle 7 plays out normally into the next day', () => {
  const c = new GameClock(VN);
  c.wakeAtDawn(3);
  expect(c.advance(15).map(label)).toEqual(['phase:day:4']);
});

test('non-positive or NaN dt does nothing', () => {
  const c = new GameClock(VN);
  expect(c.advance(0)).toEqual([]);
  expect(c.advance(-5)).toEqual([]);
  expect(c.advance(Number.NaN)).toEqual([]);
  expect(c.timePoint()).toEqual({ day: 1, phase: 'day', t: 0 });
});

test('jumpTo sets the time without emitting, and later events still fire from there', () => {
  const c = new GameClock(VN);
  c.jumpTo({ day: 2, phase: 'night', t: 4.9 });
  expect(c.timePoint()).toEqual({ day: 2, phase: 'night', t: 4.9 });
  // Everything between day 1 t = 0 and the jump target is skipped, wave 1 of night 2 is not.
  expect(c.advance(0.2).map(label)).toEqual(['wave:1']);
  c.jumpTo({ day: 1, phase: 'dusk', t: 0 });
  expect(c.advance(46).map(label)).toEqual(['gatesClosing']);
});

test('jumpTo into dawn of cycle 7 ends the run on the next advance, like the constructor', () => {
  const c = new GameClock(VN);
  c.jumpTo({ day: 7, phase: 'dawn', t: 0 });
  expect(c.advance(1).map(label)).toEqual(['timeUp']);
  expect(c.advance(1)).toEqual([]);
  // A finished clock moves again after a jump back into the run.
  c.jumpTo({ day: 6, phase: 'night', t: 149 });
  expect(c.advance(2).map(label)).toEqual(['phase:dawn:6', 'gatesOpening']);
});

test('a time point outside the run throws: day outside 1..DAYS or not whole, t not finite or outside its phase', () => {
  const bad = [
    { day: 0, phase: 'day', t: 0 }, { day: 8, phase: 'day', t: 0 }, { day: 2.5, phase: 'day', t: 0 }, { day: Number.NaN, phase: 'day', t: 0 },
    { day: 1, phase: 'day', t: -0.1 }, { day: 1, phase: 'dawn', t: 15.1 }, { day: 1, phase: 'night', t: Number.NaN },
    { day: 1, phase: 'day', t: Infinity }, { day: 1, phase: 'noon', t: 0 },
  ] as const;
  for (const tp of bad) {
    expect(() => new GameClock(VN, tp as never)).toThrow(RangeError);
    expect(() => new GameClock(VN).jumpTo(tp as never)).toThrow(RangeError);
  }
  for (const cycle of [0, 8, 1.5]) expect(() => new GameClock(VN).wakeAtDawn(cycle)).toThrow(RangeError);
  // The ends of the ranges are fine.
  expect(() => new GameClock(VN, { day: 7, phase: 'night', t: 150 })).not.toThrow();
  expect(() => new GameClock(VN, { day: 1, phase: 'dawn', t: 15 })).not.toThrow();
  expect(() => new GameClock(VN).wakeAtDawn(7)).not.toThrow();
  // A failed jump leaves the clock where it was.
  const c = new GameClock(VN, { day: 3, phase: 'dusk', t: 10 });
  expect(() => c.jumpTo({ day: 9, phase: 'day', t: 0 })).toThrow(RangeError);
  expect(c.timePoint()).toEqual({ day: 3, phase: 'dusk', t: 10 });
});
