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
  /** The milliseconds each animation frame takes, preset by preset (the last repeats). */
  setFrameMs(...ms: number[]): void;
  /** The milliseconds each compileAsync takes, preset by preset (the last repeats). */
  setCompileMs(ms: number[]): void;
  /** How long each preset's first frame takes (it compiles what compileAsync missed): the next frame comes that much later. */
  setFirstFrameMs(ms: number): void;
  /** Runs inside each preset's first frame. */
  onFirstDraw(act: () => void): void;
  /** What happened, in order: 'compile', 'first' (a preset's first frame drawn), 'draw' (any other), 'ask' (a frame asked for). */
  log: string[];
  /** The scene last drawn. */
  scene(): THREE.Object3D | null;
}

const APPLE = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M5, Unspecified Version)';

function rigProbe(): Rigged {
  let frames = [16];
  let compiles = [0];
  let firstMs: number | null = null;
  let firstAct: (() => void) | null = null;
  let compiled = 0;
  let drawnSince = 0; // frames drawn since the last compile
  let scene: THREE.Object3D | null = null;
  const log: string[] = [];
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
    render: (s: THREE.Object3D) => {
      scene = s;
      log.push(drawnSince === 0 ? 'first' : 'draw');
      if (drawnSince++ === 0) firstAct?.();
    },
    compileAsync: () => {
      log.push('compile');
      drawnSince = 0;
      return new Promise<void>((done) => setTimeout(done, compiles[Math.min(compiled++, compiles.length - 1)]));
    },
  } as unknown as THREE.WebGLRenderer;
  const doc = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1 });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => {
    log.push('ask');
    const ms = drawnSince === 1 && firstMs !== null ? firstMs : frames[Math.min(Math.max(compiled - 1, 0), frames.length - 1)];
    return setTimeout(() => cb(Date.now()), ms);
  });
  vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
  return {
    r,
    doc,
    setFrameMs: (...ms) => (frames = ms),
    setCompileMs: (ms) => (compiles = ms),
    setFirstFrameMs: (ms) => (firstMs = ms),
    onFirstDraw: (act) => (firstAct = act),
    log,
    scene: () => scene,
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

describe('runProbe ends with an answer (R15h, R15i, R15j)', () => {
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

  test('a slow compile of the second preset is not counted: it still measures, and fits', async () => {
    const rig = rigProbe();
    rig.setFrameMs(34, 16); // High measures slow (80 frames, 2.7 s) and does not fit; Medium's frames fit
    rig.setCompileMs([0, 7000]);
    const { out } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium']);
    expect(out[0].ms).toBeGreaterThan(FRAME_FIT_MS);
    expect(out[1].ms).toBeLessThanOrEqual(FRAME_FIT_MS);
    expect(out[1].ms).toBeCloseTo(16, 5); // measured, not the cut's 2 x the limit
  });

  test("a slow first frame of each preset is not counted: the test still walks to an answer", async () => {
    const rig = rigProbe();
    rig.setFrameMs(34, 34, 16); // High and Medium measure slow and do not fit; Low fits
    rig.setFirstFrameMs(3000); // each preset's first frame compiles what compileAsync missed
    const { out, ms } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium', 'low']);
    expect(out[0].ms).toBeGreaterThan(FRAME_FIT_MS);
    expect(out[1].ms).toBeGreaterThan(FRAME_FIT_MS);
    expect(out[1].ms).toBeLessThan(2 * FRAME_FIT_MS); // measured, not cut short
    expect(out[2].ms).toBeCloseTo(16, 5);
    expect(ms).toBeGreaterThan(9000 + 6000); // three 3 s first frames, and about 6.6 s of frames that measure
    expect(pickPreset('apple', { touch: false, shortSide: 900 }, out)).toBe('low');
  });

  test('frames of 200 ms still trip the 8 s of measuring: the preset in progress does not fit, with a finite time', async () => {
    const rig = rigProbe();
    rig.setFrameMs(200); // over twice the limit: each preset stops after 10 measured frames, 5.8 s counted
    const { out } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium']);
    expect(out[0].ms).toBeGreaterThan(FRAME_FIT_MS);
    expect(out[1]).toEqual({ preset: 'medium', ms: 2 * FRAME_FIT_MS, gpu: false }); // cut during its warm-up
    expect(Number.isFinite(out[0].ms)).toBe(true);
    expect(pickPreset('apple', { touch: false, shortSide: 900 }, out)).toBe('low'); // as when 34 ms frames trip it
  });

  test('a preset draws its first frame, then 20 warm-up frames, then 60 measured ones', async () => {
    const rig = rigProbe();
    const { out } = await probeFor(rig);
    expect(out).toEqual([{ preset: 'high', ms: 16, gpu: false }]);
    expect(rig.log.filter((e) => e === 'first')).toHaveLength(1);
    expect(rig.log.filter((e) => e === 'draw')).toHaveLength(20 + 60);
  });

  test("each preset's first frame ends its task: what it queued runs before the next frame is asked for", async () => {
    const rig = rigProbe();
    rig.setFrameMs(34, 34, 16);
    rig.onFirstDraw(() => setTimeout(() => rig.log.push('task'), 0)); // input, or the title's own work
    const { out } = await probeFor(rig);
    expect(out).toHaveLength(3);
    const after = rig.log.flatMap((e, i) => (e === 'first' ? [rig.log.slice(i + 1).find((x) => x === 'task' || x === 'ask')] : []));
    expect(after).toEqual(['task', 'task', 'task']);
  });

  test('the test meshes skip frustum culling: each is one draw, always in view', async () => {
    const rig = rigProbe();
    await probeFor(rig);
    const meshes: THREE.Mesh[] = [];
    rig.scene()!.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    expect(meshes).toHaveLength(2); // the slabs and the ground
    expect(meshes.map((m) => m.frustumCulled)).toEqual([false, false]);
  });
});
