import { afterEach, expect, test, vi } from 'vitest';
import { AudioEngine } from '../../src/audio/audio';
import { STUCK, TUNE, TUNE_BPM, TUNE_GAP, midiHz, playTune, startStuck, stuckBuffer, tuneLength } from '../../src/audio/endingSounds';
import { FakeAudioContext, FakeParam, fakeNode, lastCtx, made, resetFake, unlockNow, type FakeNode } from './fakeAudio';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetFake();
});

const asCtx = (c: FakeAudioContext): BaseAudioContext => c as unknown as BaseAudioContext;
const asNode = (n: object): AudioNode => n as unknown as AudioNode;
const param = (n: FakeNode, k: string): FakeParam => n[k] as FakeParam;
/** The times a node's method was called with first, in order. */
const whens = (n: FakeNode, method: string): number[] => n.calls.filter(([m]) => m === method).map(([, args]) => args[0] as number);
/** The node among `nodes` that connects to `to`. */
const feeding = (nodes: FakeNode[], to: unknown): FakeNode | undefined => nodes.find((n) => n.calls.some(([m, args]) => m === 'connect' && args[0] === to));
const isOsc = (n: FakeNode): boolean => n.type === 'square' || n.type === 'triangle';
const SOUNDING = TUNE.filter((n) => n.pitch !== null);
/** The engine's master gain at setMaster(1). */
const MASTER = 0.8;

test('midiHz: A4 (69) is 440 Hz, and an octave doubles it', () => {
  expect(midiHz(69)).toBe(440);
  expect(midiHz(81)).toBe(880);
  expect(midiHz(57)).toBe(220);
  expect(midiHz(60)).toBeCloseTo(261.63, 2);
});

test('the tune: 120-140 bpm and 10-14 s, sorted, each voice one note at a time, in its range and in C major, ending on C', () => {
  expect(TUNE_BPM).toBeGreaterThanOrEqual(120);
  expect(TUNE_BPM).toBeLessThanOrEqual(140);
  const length = tuneLength();
  expect(length).toBeGreaterThanOrEqual(10);
  expect(length).toBeLessThanOrEqual(14);
  for (let i = 1; i < TUNE.length; i++) expect(TUNE[i].at).toBeGreaterThanOrEqual(TUNE[i - 1].at);
  const range = { lead: [60, 96], bass: [36, 60] } as const;
  const cMajor = new Set([0, 2, 4, 5, 7, 9, 11]);
  for (const voice of ['lead', 'bass'] as const) {
    const notes = TUNE.filter((n) => n.voice === voice);
    expect(notes.length).toBeGreaterThan(10);
    let free = 0;
    for (const n of notes) {
      expect(n.beats).toBeGreaterThan(0);
      expect(n.at).toBeGreaterThanOrEqual(free); // one note at a time
      free = n.at + n.beats;
      if (n.pitch === null) continue;
      expect(Number.isInteger(n.pitch)).toBe(true);
      expect(n.pitch).toBeGreaterThanOrEqual(range[voice][0]);
      expect(n.pitch).toBeLessThanOrEqual(range[voice][1]);
      expect(cMajor.has(n.pitch % 12)).toBe(true);
    }
    const last = notes[notes.length - 1];
    expect(last.pitch! % 12).toBe(0);
    expect(((last.at + last.beats) * 60) / TUNE_BPM).toBeCloseTo(length); // both voices end together, on the tune's end
  }
});

test('the stuck buffer: 90-140 ms, loud but never past 1, its ends tapered, the same every time', () => {
  for (const rate of [8000, 44100, 48000]) {
    const ctx = new FakeAudioContext();
    ctx.sampleRate = rate;
    const buf = stuckBuffer(asCtx(ctx));
    expect(buf.duration).toBeGreaterThanOrEqual(0.09);
    expect(buf.duration).toBeLessThanOrEqual(0.14);
    const d = buf.getChannelData(0);
    let peak = 0;
    for (const x of d) {
      expect(Number.isFinite(x)).toBe(true);
      peak = Math.max(peak, Math.abs(x));
    }
    expect(peak).toBeLessThanOrEqual(1);
    expect(peak).toBeGreaterThan(0.5);
    expect(Math.abs(d[0])).toBe(0);
    expect(Math.abs(d[d.length - 1])).toBe(0);
    expect(Array.from(stuckBuffer(asCtx(ctx)).getChannelData(0))).toEqual(Array.from(d));
  }
});

test('startStuck loops the buffer into its destination from now; stop fades it out and stops it after the fade, once', () => {
  const ctx = new FakeAudioContext();
  ctx.currentTime = 3;
  const dest = fakeNode() as FakeNode;
  const from = made.length;
  const loop = startStuck(asCtx(ctx), asNode(dest), 0.5);
  const mine = made.slice(from);
  const src = mine.find((n) => n.loop === true)!;
  expect(src).toBeDefined();
  expect(whens(src, 'start')).toEqual([3]);
  const env = feeding(mine, dest)!;
  expect(param(env, 'gain').events[0]).toEqual(['setValueAtTime', 0, 3]); // from silence: no click on
  expect(param(env, 'gain').settles()).toBeCloseTo(STUCK.level * 0.5);
  loop.stop(4);
  expect(param(env, 'gain').settles()).toBe(0);
  expect(whens(src, 'stop')).toHaveLength(1);
  expect(whens(src, 'stop')[0]).toBeGreaterThan(4 + 3 * STUCK.release); // only once the fade is all but silent
  expect(whens(src, 'stop')[0]).toBeLessThan(4.2);
  loop.stop(5);
  expect(whens(src, 'stop')).toHaveLength(1);
});

test('playTune: a square lead and a triangle bass from t0, a note an oscillator; stop silences it fast and stops every note left', () => {
  const ctx = new FakeAudioContext();
  const dest = fakeNode() as FakeNode;
  const from = made.length;
  const t0 = 2, spb = 60 / TUNE_BPM;
  const tune = playTune(asCtx(ctx), asNode(dest), t0);
  const mine = made.slice(from);
  const oscs = mine.filter(isOsc);
  expect(oscs).toHaveLength(SOUNDING.length);
  oscs.forEach((o, i) => {
    const n = SOUNDING[i];
    expect(o.type).toBe(n.voice === 'lead' ? 'square' : 'triangle');
    expect(param(o, 'frequency').value).toBeCloseTo(midiHz(n.pitch!));
    expect(whens(o, 'start')).toEqual([t0 + n.at * spb]);
    const [end] = whens(o, 'stop');
    expect(end).toBeGreaterThan(t0 + n.at * spb);
    expect(end).toBeLessThanOrEqual(t0 + (n.at + n.beats) * spb + 0.1);
  });
  const bus = feeding(mine, dest)!;
  expect(param(bus, 'gain').settles()).toBe(1);
  const at = t0 + 3;
  tune.stop(at);
  expect(param(bus, 'gain').settles()).toBe(0);
  for (const o of oscs) expect(whens(o, 'stop').at(-1)!).toBeLessThanOrEqual(at + 0.1 + 1e-9);
  expect(() => tune.stop(at + 1)).not.toThrow();
});

test('with no AudioContext, still locked, suspended or disposed, stuck and tune do nothing and never throw', () => {
  expect(globalThis.AudioContext).toBeUndefined(); // Node has none
  const none = new AudioEngine();
  const all = (a: AudioEngine) => {
    a.stuck(true);
    a.stuck(true);
    a.tune(true);
    a.tune(true);
    a.stuck(false);
    a.tune(false);
    a.stuck(false);
    a.silence();
  };
  expect(() => all(none)).not.toThrow();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const locked = new AudioEngine();
  expect(() => all(locked)).not.toThrow();
  expect(made).toHaveLength(0); // no context was ever made
  const paused = new AudioEngine();
  unlockNow(paused);
  lastCtx.state = 'suspended';
  const before = made.length;
  expect(() => {
    paused.stuck(true);
    paused.tune(true);
  }).not.toThrow();
  expect(made).toHaveLength(before);
  const gone = new AudioEngine();
  unlockNow(gone);
  gone.dispose();
  const after = made.length;
  expect(() => all(gone)).not.toThrow();
  expect(made).toHaveLength(after);
});

type Inside = { g: { master: FakeNode } };

test('stuck: the master goes under and one buffer loops to the speakers at its level; on twice adds nothing; off brings the master back', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  a.setMaster(0.5);
  const master = param((a as unknown as Inside).g.master, 'gain');
  lastCtx.currentTime = 4;
  const from = made.length;
  a.stuck(true);
  expect(master.settles()).toBe(0);
  const mine = made.slice(from);
  const loop = mine.find((n) => n.loop === true)!;
  expect(loop).toBeDefined();
  const out = feeding(mine, lastCtx.destination)!; // past the hushed master
  expect(param(out, 'gain').settles()).toBeCloseTo(STUCK.level * 0.5 * MASTER);
  const count = made.length;
  a.stuck(true);
  expect(made).toHaveLength(count);
  expect(master.settles()).toBe(0);
  lastCtx.currentTime = 6;
  a.stuck(false);
  expect(master.settles()).toBeCloseTo(0.5 * MASTER);
  expect(param(out, 'gain').settles()).toBe(0);
  expect(whens(loop, 'stop')).toHaveLength(1);
  a.stuck(false);
  expect(whens(loop, 'stop')).toHaveLength(1);
  // On again loops again, and silence() ends it as it ends every long-lived voice, the master back for what follows.
  a.stuck(true);
  expect(master.settles()).toBe(0);
  a.silence();
  expect(master.settles()).toBeCloseTo(0.5 * MASTER);
});

test('tune: through the master from now; on again fades the first out and starts over just after; off and silence() stop it', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const master = (a as unknown as Inside).g.master;
  const play = (at: number) => {
    lastCtx.currentTime = at;
    const from = made.length;
    a.tune(true);
    const mine = made.slice(from);
    return { bus: feeding(mine, master)!, oscs: mine.filter(isOsc) };
  };
  const first = play(2);
  expect(first.bus).toBeDefined();
  expect(first.oscs).toHaveLength(SOUNDING.length);
  expect(whens(first.oscs[0], 'start')).toEqual([2]);
  const second = play(3);
  expect(param(first.bus, 'gain').settles()).toBe(0);
  expect(whens(second.oscs[0], 'start')).toEqual([3 + TUNE_GAP]);
  a.tune(false);
  expect(param(second.bus, 'gain').settles()).toBe(0);
  const third = play(4);
  expect(whens(third.oscs[0], 'start')).toEqual([4]); // nothing playing to fade first
  a.silence();
  expect(param(third.bus, 'gain').settles()).toBe(0);
});
