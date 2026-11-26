import { expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { AVAILABLE, presetValues } from '../../../src/render/gfx/settings';
import type { Device, GraphicsValues, SettingKey } from '../../../src/render/gfx/settings';
import { KeepSmooth, STEP_ORDER, nextStep } from '../../../src/render/gfx/smooth';

const desk: Device = { touch: false, shortSide: 1080 };
const ALL: ReadonlySet<SettingKey> = new Set<SettingKey>(Object.keys(presetValues('high', desk)).filter((k) => k !== 'pixelBudget') as SettingKey[]);
const NONE: ReadonlySet<SettingKey> = new Set();

type Out = ReturnType<KeepSmooth['frame']>;

/** Plays `seconds` at a steady `fps`; returns every non-null result, with the time it came at. */
function playSteady(k: KeepSmooth, v: GraphicsValues, seconds: number, fps: number, blocked = NONE, avail = ALL): { t: number; e: NonNullable<Out> }[] {
  const out: { t: number; e: NonNullable<Out> }[] = [];
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    const e = k.frame(1 / fps, v, blocked, avail);
    if (e) out.push({ t: (i + 1) / fps, e });
  }
  return out;
}

test('the stepping order is the design\'s', () => {
  expect(STEP_ORDER).toEqual(['ao', 'shadows', 'grass', 'detail', 'glow', 'fx']);
});

test('nextStep takes the first lowerable setting in order, one level down', () => {
  const v = presetValues('ultra', desk); // ao, shadows ultra, grass dense, detail far, glow, fx high
  expect(nextStep(v, NONE, ALL)).toEqual({ key: 'ao', to: false });
  expect(nextStep({ ...v, ao: false }, NONE, ALL)).toEqual({ key: 'shadows', to: 'high' });
  expect(nextStep({ ...v, ao: false, shadows: 'low' }, NONE, ALL)).toEqual({ key: 'grass', to: 'normal' });
  expect(nextStep({ ...v, ao: false, shadows: 'low', grass: 'short' }, NONE, ALL)).toEqual({ key: 'detail', to: 'medium' });
  expect(nextStep({ ...v, ao: false, shadows: 'low', grass: 'short', detail: 'near' }, NONE, ALL)).toEqual({ key: 'glow', to: false });
  expect(nextStep({ ...v, ao: false, shadows: 'low', grass: 'short', detail: 'near', glow: false }, NONE, ALL)).toEqual({ key: 'fx', to: 'low' });
  expect(nextStep({ ...v, ao: false, shadows: 'low', grass: 'short', detail: 'near', glow: false, fx: 'low' }, NONE, ALL)).toBeNull();
});

test('shadows go ultra, high, medium, low and never to off', () => {
  let v: GraphicsValues = { ...presetValues('ultra', desk), ao: false };
  const only: ReadonlySet<SettingKey> = new Set<SettingKey>(['shadows']);
  const seen: unknown[] = [];
  for (let s = nextStep(v, NONE, only); s; s = nextStep(v, NONE, only)) {
    seen.push(s.to);
    v = { ...v, [s.key]: s.to };
  }
  expect(seen).toEqual(['high', 'medium', 'low']);
  expect(nextStep({ ...v, shadows: 'off' }, NONE, only)).toBeNull(); // off is the player's, not a step
});

test('unavailable or blocked settings are skipped', () => {
  const v = presetValues('high', desk);
  expect(nextStep(v, new Set<SettingKey>(['ao']), ALL)).toEqual({ key: 'shadows', to: 'medium' });
  expect(nextStep(v, new Set<SettingKey>(['ao', 'shadows']), ALL)).toEqual({ key: 'grass', to: 'short' });
  expect(nextStep(v, NONE, new Set<SettingKey>(['grass']))).toEqual({ key: 'grass', to: 'short' });
  expect(nextStep(v, NONE, NONE)).toBeNull();
  // Today (stage 0) only shadows is both a step and shown.
  expect(nextStep(v, NONE, AVAILABLE)).toEqual({ key: 'shadows', to: 'medium' });
});

/** A device whose frame rate rises with each effect step taken, as 1 / scale² for resolution. */
function device(fullScaleFps: number, gainPerStep: number): (scale: number, steps: number) => number {
  return (scale, steps) => (fullScaleFps / (scale * scale)) * gainPerStep ** steps;
}

test('effects step only after resolution is at its floor, two slow windows each, in order', () => {
  const fps = device(16, 1.12); // 16 → 19.8 → 25 → 32.7 over the scale; each step +12%: 36.6, 41.0, 45.9
  let v = presetValues('high', desk);
  const k = new KeepSmooth(v);
  const steps: { key: SettingKey; t: number; scale: number }[] = [];
  let t = 0;
  while (t < 120) {
    const dt = 1 / fps(k.scale, steps.length);
    t += dt;
    const e = k.frame(dt, v, NONE, ALL);
    if (e?.kind === 'step') {
      steps.push({ key: e.key, t, scale: k.scale });
      v = { ...v, [e.key]: e.to };
    } else if (e) expect(e.kind).toBe('scale');
  }
  expect(steps.map((s) => s.key)).toEqual(['ao', 'shadows', 'shadows']); // the third window pair is already 45.9 fps
  expect(steps.every((s) => s.scale === CONFIG.QUALITY.minScale)).toBe(true);
  // Resolution went first: 1 → 0.9 → 0.8 → 0.7 is three windows (6 s), then two slow windows at the floor: 4 s on.
  expect(steps[0].t).toBeGreaterThan(6 + 3.9);
  expect(steps[0].t).toBeLessThan(6 + 4.5);
  // Then two windows per step.
  expect(steps[1].t - steps[0].t).toBeGreaterThan(3.9);
  expect(steps[1].t - steps[0].t).toBeLessThan(4.5);
  expect(steps[2].t - steps[1].t).toBeGreaterThan(3.9);
  expect(steps[2].t - steps[1].t).toBeLessThan(4.5);
});

test('with every step gaining, it keeps lowering in order until nothing is left', () => {
  const fps = device(5, 1.12); // always slow (10 fps at the floor, 32 after ten steps), 0.2 s frames at most
  let v = presetValues('ultra', desk);
  v = { ...v, dynamicRes: true, autoSmooth: true }; // Ultra turns both off
  const k = new KeepSmooth(v);
  const keys: SettingKey[] = [];
  let t = 0;
  while (t < 600) {
    const dt = 1 / fps(k.scale, keys.length);
    t += dt;
    const e = k.frame(dt, v, NONE, ALL);
    if (e?.kind === 'step') {
      keys.push(e.key);
      v = { ...v, [e.key]: e.to };
    }
  }
  expect(keys).toEqual(['ao', 'shadows', 'shadows', 'shadows', 'grass', 'grass', 'detail', 'detail', 'glow', 'fx']);
});

test('autoSmooth off: resolution still adapts, effects never step', () => {
  const v = { ...presetValues('high', desk), autoSmooth: false };
  const k = new KeepSmooth(v);
  const fps = device(16, 1.12);
  const kinds: string[] = [];
  let t = 0;
  while (t < 60) {
    const dt = 1 / fps(k.scale, 0);
    t += dt;
    const e = k.frame(dt, v, NONE, ALL);
    if (e) kinds.push(e.kind);
  }
  expect(kinds).toEqual(['scale', 'scale', 'scale']);
  expect(k.scale).toBe(0.7);
});

test('dynamic resolution off: the scale is the player\'s, fixed, and effects still step', () => {
  const v = { ...presetValues('high', desk), dynamicRes: false, resScale: 0.8 };
  const k = new KeepSmooth(v);
  expect(k.scale).toBe(0.8);
  const out = playSteady(k, v, 5, 40); // 40 fps is slow: two windows at the floor, then the step awaits its check
  expect(out.map((o) => o.e.kind)).toEqual(['step']);
  expect(out[0].t).toBeGreaterThan(3.9);
  expect(k.scale).toBe(0.8);
});

test('the floor is 0.7, or the player\'s own scale when that is lower', () => {
  const v = { ...presetValues('high', desk), resScale: 0.5 };
  const k = new KeepSmooth(v);
  const fps = device(12, 1.12);
  const scales: number[] = [];
  let t = 0;
  while (t < 80) {
    const dt = 1 / fps(k.scale, 0);
    t += dt;
    const e = k.frame(dt, v, NONE, ALL);
    if (e?.kind === 'scale') scales.push(e.scale);
  }
  expect(scales.slice(0, 5)).toEqual([0.9, 0.8, 0.7, 0.6, 0.5]);
});

test('Review Focus 4: a frame cap it can\'t beat never steps effects (dynamic resolution on)', () => {
  const v = presetValues('high', desk);
  const k = new KeepSmooth(v);
  const out = playSteady(k, v, 120, 30); // pinned at 30 whatever the scale
  expect(out.filter((o) => o.e.kind === 'step')).toEqual([]);
  expect(out.filter((o) => o.e.kind === 'undo')).toEqual([]);
  expect(k.scale).toBe(1); // probed once, undone, held
});

test('a frame cap it can\'t beat with no resolution to probe: one step, one undo of it, then nothing', () => {
  const v = { ...presetValues('high', desk), dynamicRes: false };
  const k = new KeepSmooth(v);
  const out = playSteady(k, v, 120, 30);
  expect(out.map((o) => o.e.kind)).toEqual(['step', 'undo']);
  const [step, undo] = out.map((o) => o.e);
  expect(step.kind === 'step' && undo.kind === 'undo' && undo.key === step.key).toBe(true);
  expect(out[1].t - out[0].t).toBeCloseTo(2, 0); // the next window judges it
  // And held for good, whatever comes later, even a different slow stretch.
  expect(playSteady(k, v, 60, 20)).toEqual([]);
});

test('a step that gains at least 10% is kept; one that gains less is undone and ends the steps', () => {
  const v = { ...presetValues('high', desk), dynamicRes: false };
  const k = new KeepSmooth(v);
  const a = playSteady(k, v, 4.1, 30); // two windows at 30 → a step
  expect(a.map((o) => o.e.kind)).toEqual(['step']);
  const b = playSteady(k, v, 2, 34); // 34 ≥ 33: gained, kept; the window counts toward the next step
  expect(b).toEqual([]);
  const c = playSteady(k, v, 2.1, 34); // the second slow window since the step: another step
  expect(c.map((o) => o.e.kind)).toEqual(['step']);
  const d = playSteady(k, v, 2, 36); // 36 < 34 × 1.1: not enough, undone
  expect(d.map((o) => o.e.kind)).toEqual(['undo']);
  expect(playSteady(k, v, 30, 30)).toEqual([]);
});

test('Review Focus 4: the player\'s own 30 limit is not slowness', () => {
  const v = { ...presetValues('high', desk), fpsLimit: 30 as const };
  const k = new KeepSmooth(v);
  expect(playSteady(k, v, 60, 30)).toEqual([]);
});

test('at a 30 limit the thresholds are 25 and 28: 24 fps is slow, 26 is not', () => {
  const v = { ...presetValues('high', desk), fpsLimit: 30 as const, dynamicRes: false };
  expect(playSteady(new KeepSmooth(v), v, 20, 26)).toEqual([]);
  const out = playSteady(new KeepSmooth(v), v, 5, 24);
  expect(out.map((o) => o.e.kind)).toEqual(['step']);
});

test('Review Focus 5: one 300 s frame (a hidden tab) is one slow frame, not a step', () => {
  const v = { ...presetValues('high', desk), dynamicRes: false };
  const k = new KeepSmooth(v);
  expect(playSteady(k, v, 10, 60)).toEqual([]);
  expect(k.frame(300, v, NONE, ALL)).toBeNull();
  expect(playSteady(k, v, 30, 60)).toEqual([]);
});

test('slow windows away from the floor do not count, and a fast window breaks the run', () => {
  const v = { ...presetValues('high', desk), dynamicRes: false };
  const k = new KeepSmooth(v);
  expect(playSteady(k, v, 2, 40)).toEqual([]); // one slow window
  expect(playSteady(k, v, 2, 60)).toEqual([]); // a fast one: the run starts again
  expect(playSteady(k, v, 2, 40)).toEqual([]);
  expect(playSteady(k, v, 2.1, 40).map((o) => o.e.kind)).toEqual(['step']);
});

test('frame never allocates when it has nothing to say, and does not touch the values it is given', () => {
  const v = Object.freeze({ ...presetValues('high', desk) });
  const k = new KeepSmooth(v);
  playSteady(k, v, 10, 60); // warm up
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 200_000; i++) k.frame(1 / 60, v, NONE, ALL);
  expect(process.memoryUsage().heapUsed - before).toBeLessThan(2_000_000);
});
