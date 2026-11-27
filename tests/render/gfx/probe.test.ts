import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FRAME_FIT_MS, frameMs, pickPreset, type Measured } from '../../../src/render/gfx/auto';
import { presetVerdict, runProbe } from '../../../src/render/gfx/probe';

test('a preset stopped early by one huge hitch never gets a time under the limit', () => {
  const samples = [...Array<number>(9).fill(16.7), 220]; // mean 37 ms: over twice the limit
  expect(frameMs(samples)).toBeLessThan(FRAME_FIT_MS); // the trim alone would call it fitting
  expect(presetVerdict(samples, true)).toBeGreaterThan(FRAME_FIT_MS);
});

test('a preset that ran its frames is judged by the trimmed mean', () => {
  const samples = [...Array<number>(59).fill(16.7), 220];
  expect(presetVerdict(samples, false)).toBe(frameMs(samples));
  expect(presetVerdict(samples, false)).toBeLessThan(FRAME_FIT_MS);
});

test('no samples never fit', () => {
  expect(presetVerdict([], true)).toBe(Infinity);
  expect(presetVerdict([], false)).toBe(Infinity);
});

// runProbe end to end in Node: a stand-in renderer (it draws nothing, and has no GPU timer, so frames are timed by the
// clock), a window and a document, and animation frames on fake timers at a chosen frame time.

interface Rigged {
  r: THREE.WebGLRenderer;
  doc: EventTarget & { hidden: boolean };
  /** The milliseconds each animation frame takes. */
  setFrameMs(ms: number): void;
  /** The milliseconds each compileAsync takes, preset by preset (the last repeats). */
  setCompileMs(ms: number[]): void;
}

const APPLE = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M5, Unspecified Version)';

function rigProbe(): Rigged {
  let frameMsNow = 16;
  let compiles = [0];
  let compiled = 0;
  const gl = { RENDERER: 0x1f01, getExtension: () => null, getParameter: () => APPLE };
  const r = {
    getContext: () => gl,
    getSize: (v: THREE.Vector2) => v.set(300, 150),
    getPixelRatio: () => 1,
    setPixelRatio: () => {},
    setSize: () => {},
    shadowMap: { enabled: false, type: THREE.PCFShadowMap },
    getRenderTarget: () => null,
    setRenderTarget: () => {},
    getClearColor: (c: THREE.Color) => c,
    getClearAlpha: () => 1,
    setClearColor: () => {},
    renderLists: { dispose: () => {} },
    render: () => {},
    compileAsync: () => new Promise<void>((done) => setTimeout(done, compiles[Math.min(compiled++, compiles.length - 1)])),
  } as unknown as THREE.WebGLRenderer;
  const doc = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1 });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => setTimeout(() => cb(Date.now()), frameMsNow));
  vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
  return {
    r,
    doc,
    setFrameMs: (ms) => (frameMsNow = ms),
    setCompileMs: (ms) => (compiles = ms),
  };
}

/** Runs the test to its end on the fake clock; `after` lets something happen at `at` ms. */
async function probeFor(rig: Rigged, signal: AbortSignal = new AbortController().signal, at?: { ms: number; act: () => void }): Promise<{ out: Measured[]; ms: number }> {
  const start = Date.now();
  let out: Measured[] | null = null;
  void runProbe(rig.r, { touch: false, shortSide: 900 }, signal).then((m) => (out = m));
  if (at) {
    await vi.advanceTimersByTimeAsync(at.ms);
    at.act();
  }
  for (let i = 0; i < 400 && out === null; i++) await vi.advanceTimersByTimeAsync(100);
  if (out === null) throw new Error('the test never ended');
  return { out, ms: Date.now() - start };
}

describe('runProbe ends with an answer (R15h, R15i)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test('a slow first compile is not counted: fast frames after it still measure and fit', async () => {
    const rig = rigProbe();
    rig.setCompileMs([7500, 0]); // past the old 8 s from the call (the M5 spent about 5 s)
    const { out } = await probeFor(rig);
    expect(out).toHaveLength(1);
    expect(out[0].preset).toBe('high');
    expect(out[0].ms).toBeLessThanOrEqual(FRAME_FIT_MS);
  });

  test('frames too slow for 8 s of measuring: the preset in progress does not fit, with a finite time', async () => {
    const rig = rigProbe();
    rig.setFrameMs(34); // under twice the limit, so no preset stops early: each takes 80 frames, 2.7 s
    const { out, ms } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium', 'low']);
    const low = out[2];
    expect(Number.isFinite(low.ms)).toBe(true);
    expect(low.ms).toBeGreaterThan(FRAME_FIT_MS);
    expect(low.ms).toBeCloseTo(2 * FRAME_FIT_MS, 5);
    expect(ms).toBeLessThan(8500); // ended by the measuring deadline, not by running Low to its end
    expect(pickPreset('apple', { touch: false, shortSide: 900 }, out)).toBe('low');
  });

  test('a compile that never ends in time trips the 20 s cap: the first preset does not fit', async () => {
    const rig = rigProbe();
    rig.setCompileMs([25_000]);
    const { out, ms } = await probeFor(rig);
    expect(out).toEqual([{ preset: 'high', ms: 2 * FRAME_FIT_MS, gpu: false }]);
    expect(ms).toBeGreaterThanOrEqual(20_000);
    expect(ms).toBeLessThan(20_200);
  });

  test('an abort, or the page hidden, still ends with nothing measured', async () => {
    const stop = new AbortController();
    const aborted = await probeFor(rigProbe(), stop.signal, { ms: 1000, act: () => stop.abort() });
    expect(aborted.out).toEqual([]);
    vi.unstubAllGlobals();
    const rig = rigProbe();
    rig.setFrameMs(34);
    const hidden = await probeFor(rig, undefined, {
      ms: 4000, // High measured, Medium under way
      act: () => {
        rig.doc.hidden = true;
        rig.doc.dispatchEvent(new Event('visibilitychange'));
      },
    });
    expect(hidden.out).toEqual([]);
  });
});
