import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { GameClock, type ClockEvent } from '../../src/core/clock';

/** Vault 0 opens every second night, vault 1 every third. */
const VP = [{ period: 2 }, { period: 3 }];
const label = (e: ClockEvent) =>
  e.type === 'phase' ? `phase:${e.phase}:${e.day}` : e.type === 'wave' ? `wave:${e.wave}` : 'vault' in e ? `${e.type}:${e.vault}` : e.type;

const CYCLE = CONFIG.DAY + CONFIG.DUSK + CONFIG.NIGHT + CONFIG.DAWN;

test('the spec\'s clock: a 10-minute day, 1-minute dusk, 2:30 night and 15 s dawn; waves at t 0, 75 and 135', () => {
  expect([CONFIG.DAY, CONFIG.DUSK, CONFIG.NIGHT, CONFIG.DAWN, CONFIG.GATE_CLOSE]).toEqual([600, 60, 150, 15, 15]);
  expect(CONFIG.WAVE_TIMES).toEqual([0, 75, 135]);
  expect(CONFIG.SHIFT_DURATION).toBe(10);
  expect(CONFIG.NIGHTS).toEqual({ zonesMin: 2, zonesMax: 3, riseAt: 11, sleepAfter: 14 });
});

test('a night: the big wave at t 0, settling waves at 75 and 135', () => {
  const c = new GameClock(VP, { day: 1, phase: 'dusk', t: 59 });
  expect(c.advance(1).map(label)).toEqual(['phase:night:1', 'wave:1']); // the big shift opens the night
  expect(c.advance(74).map(label)).toEqual([]);
  expect(c.advance(1).map(label)).toEqual(['wave:2']);
  expect(c.t).toBe(75);
  expect(c.advance(60).map(label)).toEqual(['wave:3']);
  // No week: the gates close at dusk of day 30 as on day 1.
  const late = new GameClock(VP, { day: 30, phase: 'dusk', t: 0 });
  expect(late.advance(CONFIG.DUSK).map(label)).toEqual(['gatesClosing', 'phase:night:30', 'wave:1']);
});

test('huge dt emits every event in order (Review Focus 1)', () => {
  const c = new GameClock(VP);
  expect(c.advance(CYCLE + 1).map(label)).toEqual(
    ['phase:dusk:1', 'gatesClosing', 'phase:night:1', 'wave:1', 'wave:2', 'wave:3', 'phase:dawn:1', 'gatesOpening', 'phase:day:2']);
  expect(c.timePoint()).toEqual({ day: 2, phase: 'day', t: expect.closeTo(1, 5) });
});

test('vault events only on its nights', () => {
  const c = new GameClock(VP, { day: 2, phase: 'night', t: 0 });
  const ev = c.advance(150).map(label);
  expect(ev).toEqual(expect.arrayContaining(['vaultOpen:0', 'vaultWarn:0', 'vaultClosed:0']));
  expect(ev.some(l => l.endsWith(':1') && l.startsWith('vault'))).toBe(false);
});

test('vault events land at night t = 75, 120 and 138, in time order with the waves', () => {
  const c = new GameClock(VP, { day: 6, phase: 'dusk', t: 60 });
  expect(c.advance(150).map(label)).toEqual([
    'phase:night:6', 'wave:1', 'wave:2', 'vaultOpen:0', 'vaultOpen:1', 'vaultWarn:0', 'vaultWarn:1', 'wave:3',
    'vaultClosed:0', 'vaultClosed:1', 'phase:dawn:6', 'gatesOpening']);
  // vault 1 alone on night 3, with its own times
  const d = new GameClock(VP, { day: 3, phase: 'night', t: 74 });
  expect(d.advance(1).map(label)).toEqual(['wave:2', 'vaultOpen:1']);
  expect(d.advance(44.9).map(label)).toEqual([]);
  expect(d.advance(0.1).map(label)).toEqual(['vaultWarn:1']);
});

test('gatesClosing fires at dusk t = 45', () => {
  const c = new GameClock(VP, { day: 1, phase: 'dusk', t: 0 });
  expect(c.advance(44.9)).toEqual([]);
  expect(c.advance(0.2).map(label)).toEqual(['gatesClosing']);
});

test('an event fires when the advance reaches it exactly (t_before < T <= t_after)', () => {
  const c = new GameClock(VP);
  expect(c.advance(CONFIG.DAY).map(label)).toEqual(['phase:dusk:1']);
  expect(c.timePoint()).toEqual({ day: 1, phase: 'dusk', t: 0 });
  const n = new GameClock(VP, { day: 1, phase: 'night', t: 0 });
  expect(n.advance(75).map(label)).toEqual(['wave:2']);
  expect(n.advance(0).map(label)).toEqual([]);
  expect(n.advance(0.001).map(label)).toEqual([]);
});

test('a single day has exactly one of each event, however it is stepped', () => {
  const big = new GameClock(VP).advance(CYCLE).map(label);
  const small = new GameClock(VP);
  const got: string[] = [];
  for (let i = 0; i < CYCLE * 4; i++) got.push(...small.advance(0.25).map(label));
  expect(got).toEqual(big);
});

test('read-only accessors follow the state', () => {
  const c = new GameClock(VP);
  c.advance(CONFIG.DAY + 10);
  expect([c.day, c.phase, c.t]).toEqual([1, 'dusk', expect.closeTo(10, 5)]);
});

/** Advances in 1 s steps, recording each event with the clock's day after the step (gate and vault events carry none). */
function run(c: GameClock, seconds: number): Array<[ClockEvent, number]> {
  const out: Array<[ClockEvent, number]> = [];
  for (let i = 0; i < seconds; i++) for (const e of c.advance(1)) out.push([e, c.day]);
  return out;
}

test('the clock runs on past day 7 and never ends the run; the gates close every dusk and open every dawn', () => {
  const c = new GameClock(VP, { day: 7, phase: 'dusk', t: 0 });
  const ev = run(c, 3 * CYCLE);
  expect(c.day).toBe(10);
  expect(ev.some(([e]) => (e.type as string) === 'timeUp')).toBe(false);
  const gates = ev.filter(([e]) => e.type === 'gatesClosing' || e.type === 'gatesOpening').map(([e, d]) => [e.type, d]);
  expect(gates).toEqual([
    ['gatesClosing', 7], ['gatesOpening', 7], ['gatesClosing', 8], ['gatesOpening', 8], ['gatesClosing', 9], ['gatesOpening', 9],
  ]);
  // Each vault keeps its rota: vault 0 on night 8, vault 1 on night 9, neither on night 7.
  const vaults = (day: number) => ev.filter(([e, d]) => 'vault' in e && d === day).map(([e]) => [e.type, 'vault' in e ? e.vault : -1]);
  expect(vaults(8)).toEqual([['vaultOpen', 0], ['vaultWarn', 0], ['vaultClosed', 0]]);
  expect(vaults(9)).toEqual([['vaultOpen', 1], ['vaultWarn', 1], ['vaultClosed', 1]]);
  expect(vaults(7)).toEqual([]);
});

test('a clock in dawn of cycle 7 rolls into day 8 with no end', () => {
  const c = new GameClock(VP, { day: 7, phase: 'night', t: 149 });
  expect(c.advance(2).map(label)).toEqual(['phase:dawn:7', 'gatesOpening']);
  expect(c.advance(15).map(label)).toEqual(['phase:day:8']);
  c.wakeAtDawn(7);
  expect(c.advance(15).map(label)).toEqual(['phase:day:8']);
});

test('the dawn after night 6 rolls into day 7 like any dawn', () => {
  const c = new GameClock(VP, { day: 6, phase: 'night', t: 149 });
  expect(c.advance(20).map(label)).toEqual(['phase:dawn:6', 'gatesOpening', 'phase:day:7']);
});

test('wakeAtDawn', () => {
  const c = new GameClock(VP);
  c.wakeAtDawn(3);
  expect(c.timePoint()).toEqual({ day: 3, phase: 'dawn', t: 0 });
});

test('wakeAtDawn on a late cycle plays on like any dawn', () => {
  const c = new GameClock(VP);
  c.wakeAtDawn(9);
  expect(c.timePoint()).toEqual({ day: 9, phase: 'dawn', t: 0 });
  expect(c.advance(15).map(label)).toEqual(['phase:day:10']);
});

test('wakeAtDawn(3) plays the dawn out into day 4', () => {
  const c = new GameClock(VP);
  c.wakeAtDawn(3);
  expect(c.advance(15).map(label)).toEqual(['phase:day:4']);
});

test('non-positive or NaN dt does nothing', () => {
  const c = new GameClock(VP);
  expect(c.advance(0)).toEqual([]);
  expect(c.advance(-5)).toEqual([]);
  expect(c.advance(Number.NaN)).toEqual([]);
  expect(c.timePoint()).toEqual({ day: 1, phase: 'day', t: 0 });
});

test('jumpTo sets the time without emitting, and later events still fire from there', () => {
  const c = new GameClock(VP);
  c.jumpTo({ day: 2, phase: 'dusk', t: 59.9 });
  expect(c.timePoint()).toEqual({ day: 2, phase: 'dusk', t: 59.9 });
  // Everything between day 1 t = 0 and the jump target is skipped, nightfall and wave 1 of night 2 are not.
  expect(c.advance(0.2).map(label)).toEqual(['phase:night:2', 'wave:1']);
  c.jumpTo({ day: 1, phase: 'dusk', t: 0 });
  expect(c.advance(46).map(label)).toEqual(['gatesClosing']);
});

test('jumpTo a late day moves the clock and emits nothing; its dusk closes the gates as on any day', () => {
  const c = new GameClock(VP);
  c.jumpTo({ day: 9, phase: 'dusk', t: 0 });
  expect(c.advance(60).map(label)).toEqual(['gatesClosing', 'phase:night:9', 'wave:1']);
  expect(c.advance(150).map(label)).toEqual([
    'wave:2', 'vaultOpen:1', 'vaultWarn:1', 'wave:3', 'vaultClosed:1', 'phase:dawn:9', 'gatesOpening']);
});

test('a time point outside the run throws: day below 1 or not whole, t not finite or outside its phase', () => {
  const bad = [
    { day: 0, phase: 'day', t: 0 }, { day: -3, phase: 'day', t: 0 }, { day: 2.5, phase: 'day', t: 0 }, { day: Number.NaN, phase: 'day', t: 0 },
    { day: 1, phase: 'day', t: -0.1 }, { day: 1, phase: 'dawn', t: 15.1 }, { day: 1, phase: 'night', t: Number.NaN },
    { day: 1, phase: 'day', t: Infinity }, { day: 1, phase: 'noon', t: 0 },
  ] as const;
  for (const tp of bad) {
    expect(() => new GameClock(VP, tp as never)).toThrow(RangeError);
    expect(() => new GameClock(VP).jumpTo(tp as never)).toThrow(RangeError);
  }
  for (const cycle of [0, -1, 1.5]) expect(() => new GameClock(VP).wakeAtDawn(cycle)).toThrow(RangeError);
  // The ends of the ranges are fine.
  expect(() => new GameClock(VP, { day: 7, phase: 'night', t: 150 })).not.toThrow();
  expect(() => new GameClock(VP, { day: 1, phase: 'dawn', t: 15 })).not.toThrow();
  expect(() => new GameClock(VP).wakeAtDawn(7)).not.toThrow();
  expect(() => new GameClock(VP, { day: 8, phase: 'day', t: 0 })).not.toThrow();
  expect(() => new GameClock(VP).wakeAtDawn(40)).not.toThrow();
  // A failed jump leaves the clock where it was.
  const c = new GameClock(VP, { day: 3, phase: 'dusk', t: 10 });
  expect(() => c.jumpTo({ day: 0, phase: 'day', t: 0 })).toThrow(RangeError);
  expect(c.timePoint()).toEqual({ day: 3, phase: 'dusk', t: 10 });
});
