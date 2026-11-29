import { expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { AVAILABLE, presetValues } from '../../../src/render/gfx/settings';
import type { Device, GraphicsValues, SettingKey } from '../../../src/render/gfx/settings';
import { KeepSmooth, STEP_ORDER, nextStep, scaleFloor } from '../../../src/render/gfx/smooth';

const desk: Device = { touch: false, shortSide: 1080 };
const ALL: ReadonlySet<SettingKey> = new Set<SettingKey>(Object.keys(presetValues('high', desk)).filter((k) => k !== 'pixelBudget' && k !== 'huskLights') as SettingKey[]);
const NONE: ReadonlySet<SettingKey> = new Set();
/** The settings stage 0 showed (R3-1), declared here so the test that pins its stepping keeps pinning it as AVAILABLE grows. */
const STAGE0: ReadonlySet<SettingKey> = new Set<SettingKey>(['dynamicRes', 'resScale', 'fpsLimit', 'shadows', 'smoothing', 'autoSmooth', 'showFps']);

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

/**
 * One 2 s window of steady `fps` frames, exactly as many as close it; `at` puts one odd frame (a stall, a hitch) of
 * those lengths in the middle of it. Returns what the frames said.
 */
function win(k: KeepSmooth, v: GraphicsValues, fps: number, ...at: number[]): NonNullable<Out>['kind'][] {
  const n = Math.ceil(2 * fps - 1e-9);
  const kinds: NonNullable<Out>['kind'][] = [];
  for (let i = 0; i < n; i++) {
    if (i === n >> 1) for (const odd of at) { const e = k.frame(odd, v, NONE, ALL); if (e) kinds.push(e.kind); }
    const e = k.frame(1 / fps, v, NONE, ALL);
    if (e) kinds.push(e.kind);
  }
  return kinds;
}

test('the stepping order is the design\'s', () => {
  expect(STEP_ORDER).toEqual(['ao', 'shadows', 'grass', 'detail', 'glow', 'fx']);
});

test('keep-smooth never steps the Husk lights (lightkey): not in its order, and every step from Ultra down to the last leaves them the preset\'s', () => {
  expect(STEP_ORDER as readonly string[]).not.toContain('huskLights');
  for (const p of ['ultra', 'high', 'medium', 'low'] as const) {
    let v = presetValues(p, desk);
    const lights = v.huskLights;
    for (let step = nextStep(v, NONE, ALL); step !== null; step = nextStep(v, NONE, ALL)) {
      v = { ...v, [step.key]: step.to };
      expect(v.huskLights, `${p}, after ${step.key}`).toBe(lights);
    }
  }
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
  // In stage 0 only shadows was both a step and shown.
  expect(nextStep(v, NONE, STAGE0)).toEqual({ key: 'shadows', to: 'medium' });
});

test('since stage 2 Grass, Detail distance and Fog, smoke & fireflies are shown too: AO, shadows, grass, detail, glow, then fx, as STEP_ORDER says', () => {
  const v = presetValues('high', desk);
  expect(nextStep(v, NONE, AVAILABLE)).toEqual({ key: 'ao', to: false });
  expect(nextStep({ ...v, ao: false }, NONE, AVAILABLE)).toEqual({ key: 'shadows', to: 'medium' });
  const lowShadows = { ...v, ao: false, shadows: 'low' as const };
  expect(nextStep(lowShadows, NONE, AVAILABLE)).toEqual({ key: 'grass', to: 'short' });
  expect(nextStep({ ...lowShadows, grass: 'short' }, NONE, AVAILABLE)).toEqual({ key: 'detail', to: 'medium' });
  expect(nextStep({ ...lowShadows, grass: 'short', detail: 'medium' }, NONE, AVAILABLE)).toEqual({ key: 'detail', to: 'near' });
  expect(nextStep({ ...lowShadows, grass: 'short', detail: 'near' }, NONE, AVAILABLE)).toEqual({ key: 'glow', to: false });
  expect(nextStep({ ...lowShadows, grass: 'short', detail: 'near', glow: false }, NONE, AVAILABLE)).toEqual({ key: 'fx', to: 'low' });
  expect(nextStep({ ...lowShadows, grass: 'short', detail: 'near', glow: false, fx: 'low' }, NONE, AVAILABLE)).toBeNull();
  // Texture quality is shown but never stepped: a change of it uploads, so keep-smooth leaves it to the player.
  expect(AVAILABLE.has('textures')).toBe(true);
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
  // Then three windows per step: one to settle, one to check the gain (it counts as the first slow one), one more.
  expect(steps[1].t - steps[0].t).toBeGreaterThan(5.9);
  expect(steps[1].t - steps[0].t).toBeLessThan(6.5);
  expect(steps[2].t - steps[1].t).toBeGreaterThan(5.9);
  expect(steps[2].t - steps[1].t).toBeLessThan(6.5);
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

test('R17b: the floor is 0.3 under the slider, in 0.05 steps, never under 0.5; with dynamic resolution off, the slider itself', () => {
  const on = (resScale: number) => scaleFloor({ dynamicRes: true, resScale });
  expect([1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.6, 0.55, 0.5].map(on)).toEqual([0.7, 0.65, 0.6, 0.55, 0.5, 0.5, 0.5, 0.5, 0.5]);
  expect(scaleFloor({ dynamicRes: false, resScale: 0.8 })).toBe(0.8);
});

test('the scale comes down to its floor and holds there, and then effects step; at 0.5 there is no room, so effects step at once', () => {
  const fps = device(8, 1.12); // slow at every scale: 16 fps at 0.7, 32 at 0.5
  for (const [resScale, scales] of [[1, [0.9, 0.8, 0.7]], [0.6, [0.5]], [0.5, []]] as const) {
    let v: GraphicsValues = { ...presetValues('high', desk), resScale };
    const k = new KeepSmooth(v);
    const seen: number[] = [];
    let steps = 0;
    let t = 0;
    while (t < 80) {
      const dt = 1 / fps(k.scale, steps);
      t += dt;
      const e = k.frame(dt, v, NONE, ALL);
      if (e?.kind === 'scale') seen.push(e.scale);
      if (e?.kind === 'step') { steps++; v = { ...v, [e.key]: e.to }; }
    }
    expect(seen).toEqual(scales);
    expect(k.scale).toBe(scaleFloor(v));
    expect(steps).toBeGreaterThan(0);
  }
});

test('R17a: dynamic resolution on, the slider is the most it draws: the scale starts there, never goes above it, and comes down to its floor', () => {
  const v = { ...presetValues('high', desk), resScale: 0.8 };
  const k = new KeepSmooth(v);
  expect(k.scale).toBe(0.8);
  let top = k.scale;
  for (let i = 0; i < 120 * 60; i++) { // a minute of fast windows, each asking for more
    k.frame(1 / 120, v, NONE, ALL);
    top = Math.max(top, k.scale);
  }
  expect(top).toBe(0.8);
  const seen = new Set<number>();
  let t = 0;
  while (t < 40) { // slow down to 0.6 (19, 24, 33 fps), fine at 0.5 (48 fps)
    const dt = (k.scale * k.scale) / 12;
    t += dt;
    k.frame(dt, v, NONE, ALL);
    seen.add(k.scale);
  }
  expect([...seen].sort()).toEqual([0.5, 0.6, 0.7, 0.8]); // R17b: 0.3 under 0.8
  expect(k.scale).toBe(0.5);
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
  expect(out[1].t - out[0].t).toBeCloseTo(4, 0); // one window to settle, the next judges it
  // And held for good, whatever comes later, even a different slow stretch.
  expect(playSteady(k, v, 60, 20)).toEqual([]);
});

test('a step that gains at least 10% is kept; one that gains less is undone and ends the steps', () => {
  const v = { ...presetValues('high', desk), dynamicRes: false };
  const k = new KeepSmooth(v);
  expect(win(k, v, 30)).toEqual([]);
  expect(win(k, v, 30)).toEqual(['step']); // two slow windows
  expect(win(k, v, 34)).toEqual([]); // the window after a step settles: it is not judged, not counted
  expect(win(k, v, 34)).toEqual([]); // 34 ≥ 33: gained, kept; it is the first slow window since the step
  expect(win(k, v, 34)).toEqual(['step']); // the second: another step
  expect(win(k, v, 20)).toEqual([]); // settling: whatever it is, it counts for nothing
  expect(win(k, v, 36)).toEqual(['undo']); // 36 < 34 × 1.1: not enough
  for (let i = 0; i < 10; i++) expect(win(k, v, 30)).toEqual([]);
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

test('a frame over a second is a stall, not play: it is not fed in, whatever the frame rate (probe E)', () => {
  const v = { ...presetValues('high', desk), dynamicRes: false };
  const k = new KeepSmooth(v);
  expect(win(k, v, 44)).toEqual([]); // one slow window
  expect(win(k, v, 49, 300)).toEqual([]); // 49 fps with a hidden-tab frame in it is still 49 fps, not slow
  expect(win(k, v, 49, 300, 1.5)).toEqual([]);
  expect(win(k, v, 49)).toEqual([]);
});

test('a stall in the window that checks a step does not undo a step that helped (probe C)', () => {
  for (const [settle, check] of [[[300], []], [[], [300]]] as const) {
    const v = { ...presetValues('high', desk), dynamicRes: false };
    const k = new KeepSmooth(v);
    expect(win(k, v, 42)).toEqual([]);
    expect(win(k, v, 42)).toEqual(['step']);
    expect(win(k, v, 48, ...settle)).toEqual([]); // 48 ≥ 42 × 1.1 = 46.2
    expect(win(k, v, 48, ...check)).toEqual([]);
    for (let i = 0; i < 5; i++) expect(win(k, v, 48)).toEqual([]);
  }
});

test('a 0.25 s hitch in the first window after a step that helped does not undo it: that window settles', () => {
  const v = { ...presetValues('high', desk), dynamicRes: false };
  const k = new KeepSmooth(v);
  expect(win(k, v, 42)).toEqual([]);
  expect(win(k, v, 42)).toEqual(['step']);
  expect(win(k, v, 48, 0.25)).toEqual([]); // the step's own cost (a render-target reallocation): not judged
  expect(win(k, v, 48)).toEqual([]); // the check passes: 48 ≥ 46.2
  for (let i = 0; i < 5; i++) expect(win(k, v, 48)).toEqual([]);
});

test('a hitch in the check window does not undo a step that helped: that window is skipped once (R10e)', () => {
  const v = { ...presetValues('high', desk), dynamicRes: false };
  for (const hitch of [0.1, 0.25, 0.9]) {
    const k = new KeepSmooth(v);
    expect(win(k, v, 42)).toEqual([]);
    expect(win(k, v, 42)).toEqual(['step']);
    expect(win(k, v, 48)).toEqual([]); // settles
    expect(win(k, v, 48, hitch)).toEqual([]); // marginal gain, a hitch in it: not used for the check
    expect(win(k, v, 48)).toEqual([]); // the next window checks it: 48 ≥ 46.2, kept
    for (let i = 0; i < 5; i++) expect(win(k, v, 48)).toEqual([]);
  }
});

test('two hitchy check windows in a row with no real gain: the second still undoes', () => {
  const v = { ...presetValues('high', desk), dynamicRes: false };
  const k = new KeepSmooth(v);
  expect(win(k, v, 30)).toEqual([]);
  expect(win(k, v, 30)).toEqual(['step']);
  expect(win(k, v, 30)).toEqual([]); // settles
  expect(win(k, v, 30, 0.25)).toEqual([]); // skipped, once
  expect(win(k, v, 30, 0.25)).toEqual(['undo']);
  for (let i = 0; i < 5; i++) expect(win(k, v, 30)).toEqual([]);
});

test('steady slow frames are not hitches: at 8 fps no frame is 4 x the mean, so the first check window counts', () => {
  const v = { ...presetValues('high', desk), dynamicRes: false };
  const k = new KeepSmooth(v);
  expect(win(k, v, 8)).toEqual([]);
  expect(win(k, v, 8)).toEqual(['step']);
  expect(win(k, v, 8)).toEqual([]); // settles
  expect(win(k, v, 8)).toEqual(['undo']); // no gain, and not skipped
});

test('a short last step down (a floor that is not a whole step off) is not undone, and effects still step (R10c)', () => {
  const v = { ...presetValues('high', desk), resScale: 0.65 }; // dynamic on: 0.65, 0.55, then the floor 0.5 (a short step)
  const k = new KeepSmooth(v);
  const gain = 1.12;
  let cur = v;
  const kinds: string[] = [];
  let steps = 0;
  let t = 0;
  while (t < 80) {
    const fps = (20 / (0.4 + 0.6 * k.scale * k.scale)) * gain ** steps;
    const dt = 1 / fps;
    t += dt;
    const e = k.frame(dt, cur, NONE, ALL);
    if (e) kinds.push(e.kind);
    if (e?.kind === 'step') { steps++; cur = { ...cur, [e.key]: e.to }; }
  }
  expect(kinds.slice(0, 3)).toEqual(['scale', 'scale', 'step']); // 0.55, 0.5, then an effect
  expect(kinds).not.toContain('undo');
  expect(k.scale).toBe(0.5);
});

test('slow windows away from the floor do not count, and a fast window breaks the run', () => {
  const v = { ...presetValues('high', desk), dynamicRes: false };
  const k = new KeepSmooth(v);
  expect(playSteady(k, v, 2, 40)).toEqual([]); // one slow window
  expect(playSteady(k, v, 2, 60)).toEqual([]); // a fast one: the run starts again
  expect(playSteady(k, v, 2, 40)).toEqual([]);
  expect(playSteady(k, v, 2.1, 40).map((o) => o.e.kind)).toEqual(['step']);
});

test('frame never writes to the values it is given', () => {
  // Dynamic resolution off, so the step and undo paths (which read the values) run on the frozen object.
  const v = Object.freeze({ ...presetValues('high', desk), dynamicRes: false });
  const k = new KeepSmooth(v);
  const out = playSteady(k, v, 30, 30); // pinned at 30: a step, then its undo
  expect(out.map((o) => o.e.kind)).toEqual(['step', 'undo']);
  expect(v).toEqual({ ...presetValues('high', desk), dynamicRes: false });
});

test('forget clears a pending step for its key without stopping: stepping goes on', () => {
  const v = { ...presetValues('high', desk), dynamicRes: false };
  const k = new KeepSmooth(v);
  expect(win(k, v, 30)).toEqual([]);
  expect(win(k, v, 30)).toEqual(['step']); // ao, the first in order
  k.forget('ao'); // the player undid it while it settled
  expect(win(k, v, 30)).toEqual([]); // nothing settles or is judged now: this is the first slow window
  expect(win(k, v, 30)).toEqual(['step']); // not an undo, and not stopped: the second slow window steps again
});

test('forget of another key leaves the pending step to be judged, and a stopped KeepSmooth stays stopped', () => {
  const v = { ...presetValues('high', desk), dynamicRes: false };
  const k = new KeepSmooth(v);
  win(k, v, 30);
  expect(win(k, v, 30)).toEqual(['step']);
  k.forget('grass'); // not the pending key
  expect(win(k, v, 30)).toEqual([]); // settles
  expect(win(k, v, 30)).toEqual(['undo']); // judged: no gain
  k.forget('ao'); // nothing pending any more
  for (let i = 0; i < 10; i++) expect(win(k, v, 30)).toEqual([]);
});

test('pending names the step still settling or being checked, and is null once it is judged, undone or forgotten', () => {
  const v = { ...presetValues('high', desk), dynamicRes: false };
  const k = new KeepSmooth(v);
  expect(k.pending).toBeNull();
  win(k, v, 30);
  expect(k.pending).toBeNull(); // a slow window is not a step
  expect(win(k, v, 30)).toEqual(['step']);
  expect(k.pending).toBe('ao');
  expect(win(k, v, 34)).toEqual([]); // settles
  expect(k.pending).toBe('ao'); // still to be checked
  expect(win(k, v, 34)).toEqual([]); // gained: kept
  expect(k.pending).toBeNull();
  expect(win(k, v, 34)).toEqual(['step']);
  expect(k.pending).toBe('ao');
  win(k, v, 20);
  expect(win(k, v, 36)).toEqual(['undo']); // not enough: undone
  expect(k.pending).toBeNull();

  const f = new KeepSmooth(v);
  win(f, v, 30);
  win(f, v, 30);
  expect(f.pending).toBe('ao');
  f.forget('grass');
  expect(f.pending).toBe('ao');
  f.forget('ao');
  expect(f.pending).toBeNull();
});
