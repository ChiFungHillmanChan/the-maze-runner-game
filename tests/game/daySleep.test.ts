import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { BEDROLL_ANCHOR } from '../../src/core/baseLayout';
import { DAY_SLEEP_SCALE, DaySleep, wakes } from '../../src/game/daySleep';
import type { InputFrame } from '../../src/game/input';
import type { Interaction } from '../../src/game/interact';
import type { StepFrame } from '../../src/game/system';
import { newPlayer } from '../../src/game/player';

// Beta 15d: the bedroll by day.

const keys = (o: Partial<InputFrame> = {}): InputFrame => ({
  forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false,
  pause: false, pen: false, ...o,
});
const day = (t: number): TimePoint => ({ day: 2, phase: 'day', t });

function rig() {
  const player = newPlayer(0);
  Object.assign(player, { x: BEDROLL_ANCHOR.x, z: BEDROLL_ANCHOR.z });
  let scale = 1, sleep = true;
  const logged: [string, string | undefined, string | undefined, number | undefined][] = [];
  const veil = { on: false, show(on: boolean) { this.on = on; }, onTap: null as (() => void) | null };
  const sys = new DaySleep({
    player, rules: () => ({ sleep }), scale: { get: () => scale, set: (n) => void (scale = n) },
    log: (k, s, p, n) => void logged.push([k, s, p, n]), veil,
  });
  const frame = (tp: TimePoint, input = keys(), jumped = false): StepFrame => ({ dt: 1 / 60, tp, jumped, input, player, target: null });
  const lie = (tp: TimePoint): Interaction => {
    const a = sys.anchors(tp)[0]!.target;
    sys.use(a, frame(tp, keys({ interact: true })));
    return a;
  };
  return { sys, player, logged, veil, frame, lie, scale: () => scale, setSleep: (v: boolean) => void (sleep = v) };
}

describe('lying down by day', () => {
  test('the held key or finger that lay down is not a new press to get up', () => {
    const r = rig();
    r.lie(day(100));
    r.sys.step(r.frame(day(100), keys({ interact: true, useHeld: true })));
    for (let i = 1; i <= 60; i++) r.sys.step(r.frame(day(100 + i / 6), keys({ useHeld: true })));
    r.sys.step(r.frame(day(111)));
    expect(r.sys.sleeping).toBe(true);
    r.sys.step(r.frame(day(112), keys({ interact: true, useHeld: true })));
    expect(r.sys.sleeping).toBe(false);
  });

  test('offered by day and at dusk in your room; not at night (the night bedroll is Game\'s), not out of it, not where a beat forbids sleep', () => {
    const r = rig();
    expect(r.sys.anchors(day(100))).toEqual([expect.objectContaining({ x: BEDROLL_ANCHOR.x, z: BEDROLL_ANCHOR.z, target: { kind: 'story', use: 'daySleep', prompt: 'Lie down', verb: 'Lie down' } })]);
    expect(r.sys.anchors({ day: 2, phase: 'dusk', t: 10 })).toHaveLength(1);
    expect(r.sys.anchors({ day: 2, phase: 'night', t: 20 })).toEqual([]);
    r.setSleep(false);
    expect(r.sys.anchors(day(100))).toEqual([]);
    r.setSleep(true);
    Object.assign(r.player, { x: 0, z: 0 });
    expect(r.sys.anchors(day(100))).toEqual([]);
  });

  test('asleep: the clock 10x, the veil up, "Get up" offered; the lying-down press is not a waking one; a key gets you up', () => {
    const r = rig();
    r.lie(day(100));
    expect([r.sys.sleeping, r.scale(), r.veil.on]).toEqual([true, DAY_SLEEP_SCALE, true]);
    expect(r.sys.anchors(day(100))[0]!.target).toEqual({ kind: 'story', use: 'getUp', prompt: 'Get up', verb: 'Get up' });
    r.sys.step(r.frame(day(100.2), keys({ interact: true })));
    expect(r.sys.sleeping).toBe(true);
    r.sys.step(r.frame(day(100.4), keys({ lookDX: 5, lookDY: 2 }))); // the look is not a key
    expect(r.sys.sleeping).toBe(true);
    r.sys.step(r.frame(day(100.6), keys({ forward: 1 })));
    expect([r.sys.sleeping, r.scale(), r.veil.on]).toEqual([false, 1, false]);
  });

  test('a tap on the veil, Get up, 21:00 and a jump each get you up', () => {
    const r = rig();
    r.lie(day(100));
    r.veil.onTap!();
    expect(r.sys.sleeping).toBe(false);
    r.lie(day(100));
    r.sys.use({ kind: 'story', use: 'getUp', prompt: '', verb: '' }, r.frame(day(100)));
    expect(r.sys.sleeping).toBe(false);
    r.lie({ day: 2, phase: 'dusk', t: 50 });
    r.sys.step(r.frame({ day: 2, phase: 'night', t: 0.5 }));
    expect(r.sys.sleeping).toBe(false);
    r.lie(day(100));
    r.sys.step(r.frame(day(300), keys(), true));
    expect(r.sys.sleeping).toBe(false);
  });

  // "Lie down for a while" ran a follower's clock from noon past the whole evening: the fire's step was up for six seconds
  // of the night, and Dace's "Ask me at dusk" could not be kept (blind round 5).
  test('asleep from the day, the 18:00 bell gets you up; lying down again at dusk sleeps on to 21:00', () => {
    const r = rig();
    r.lie(day(500));
    r.sys.step(r.frame(day(599.9)));
    expect(r.sys.sleeping).toBe(true);
    r.sys.step(r.frame({ day: 2, phase: 'dusk', t: 0.1 }));
    expect([r.sys.sleeping, r.scale(), r.veil.on]).toEqual([false, 1, false]);
    r.lie({ day: 2, phase: 'dusk', t: 1 });
    r.sys.step(r.frame({ day: 2, phase: 'dusk', t: 30 }));
    expect(r.sys.sleeping).toBe(true);
  });

  test('each whole game second asleep is logged as sleep in the base', () => {
    const r = rig();
    r.lie(day(100));
    for (let i = 1; i <= 30; i++) r.sys.step(r.frame(day(100 + i * 0.25)));
    const total = r.logged.filter(([k, , p]) => k === 'sleep' && p === 'base').reduce((s, [, , , n]) => s + (n ?? 1), 0);
    expect(total).toBe(7); // 7.5 game seconds: 7 whole ones logged, the half kept for the next
  });

  test('wakes: any key or button but the look and the pause', () => {
    expect(wakes(keys())).toBe(false);
    expect(wakes(keys({ lookDX: 3, pause: true }))).toBe(false);
    for (const k of [{ strafe: -1 }, { sprint: true }, { crouch: true }, { lantern: true }, { journal: true }, { fire: true }, { tool: true }] as Partial<InputFrame>[]) {
      expect(wakes(keys(k)), JSON.stringify(k)).toBe(true);
    }
  });
});
