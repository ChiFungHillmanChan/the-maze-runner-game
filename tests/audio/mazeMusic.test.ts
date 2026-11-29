import { afterEach, expect, test, vi } from 'vitest';
import { AudioEngine, HEART_LOOKAHEAD } from '../../src/audio/audio';
import { MazeVoice } from '../../src/audio/mazeMusic';
import { MUSIC } from '../../src/audio/musicCue';
import { ZONE_MUSIC, barSeconds, mazeLayers, mazeTempo } from '../../src/audio/zoneMusic';
import { FakeAudioContext, FakeParam, fakeNode, forbidValueWrites, lastCtx, made, resetFake, unlockNow, type FakeNode } from './fakeAudio';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetFake();
});

type Gain = FakeNode & { gain: FakeParam };
type Osc = FakeNode & { frequency: FakeParam };

/** The voice's private parts, as the tests read them. */
interface Inside {
  /** Its own output gain, into the music bus. */
  output: Gain;
  layers: Record<'drone' | 'pad' | 'pulse' | 'tick', Gain>;
  drone: Osc[];
  pad: Osc[];
  /** The pulse's tones, and the envelope its steps strike. */
  pulseTones: Osc[];
  pulseEnv: Gain;
  /** The ticking's two envelopes: the tick on the beat and the tock between. */
  tickEnvs: Gain[];
}

const inside = (v: MazeVoice): Inside => v as unknown as Inside;

/** A voice on a fresh fake context, into a bus of its own. */
function newVoice() {
  const ctx = new FakeAudioContext();
  const bus = fakeNode() as FakeNode;
  const noise = () => ctx.createBuffer(1, ctx.sampleRate) as unknown as AudioBuffer;
  const v = new MazeVoice(ctx as unknown as BaseAudioContext, bus as unknown as AudioNode, noise(), noise());
  return { v, bus, i: inside(v) };
}

/** The times an envelope is struck at: each rise to above 0. */
const strikes = (p: FakeParam): number[] => p.events.filter(([m, v]) => m === 'setTargetAtTime' && v > 0).map(([, , t]) => t);
const ticks = (i: Inside): number[] => i.tickEnvs.flatMap((e) => strikes(e.gain)).sort((a, b) => a - b);
/** Every step scheduled: a strike of the pulse or of the ticking. */
const steps = (i: Inside): number[] => [...new Set([...strikes(i.pulseEnv.gain), ...ticks(i)])].sort((a, b) => a - b);

/** `p`'s value at audio time `t`, worked out from its automation, starting from `from`. */
function valueAt(p: FakeParam, t: number, from = 0): number {
  let v = from, at = -Infinity, target: number | null = null, tau = 1;
  const now = (time: number) => (target === null ? v : target + (v - target) * Math.exp(-(time - at) / tau));
  for (const [method, x, time, tc] of [...p.events].sort((a, b) => a[2] - b[2])) {
    if (time > t) break;
    if (method === 'setTargetAtTime') [v, at, target, tau] = [now(time), time, x, tc!];
    else if (method === 'setValueAtTime') [v, at, target] = [x, time, null];
    else throw new Error(`valueAt does not follow ${method}`);
  }
  return now(t);
}

/** Calls play() every 1/60 s from `from` up to `to`; returns the last frame's time. */
function frames(v: MazeVoice, from: number, to: number, zone: number, urgency: number | ((now: number) => number)): number {
  let now = from;
  for (let f = 0; from + f / 60 < to; f++) {
    now = from + f / 60;
    v.play(now, zone, typeof urgency === 'number' ? urgency : urgency(now));
  }
  return now;
}

/** A pitch's place in the zone's key: semitones above its root, folded into one octave. */
const degree = (hz: number, root: number): number => (((Math.round(69 + 12 * Math.log2(hz / 440)) - root) % 12) + 12) % 12;
const degrees = (chord: readonly number[]): number[] => [...new Set(chord.map((n) => ((n % 12) + 12) % 12))].sort((a, b) => a - b);
/** The pad's chord as it was set at audio time `t`, as degrees of `root`. */
const padAt = (i: Inside, t: number, root: number): number[] =>
  [...new Set(i.pad.map((o) => degree(o.frequency.events.find((e) => Math.abs(e[2] - t) < 1e-9)![1], root)))].sort((a, b) => a - b);
/** The times the pad's chord was set at. */
const barLines = (i: Inside): number[] => i.pad[0].frequency.events.map((e) => e[2]);

test('beats are scheduled a little ahead at the tempo of the urgency', () => {
  const { v, i } = newVoice();
  const step = barSeconds(mazeTempo(0)) / 16;
  v.play(1, 0, 0);
  const first = steps(i);
  expect(first.length).toBeGreaterThan(0);
  for (const t of first) {
    expect(t).toBeGreaterThanOrEqual(1);
    expect(t).toBeLessThanOrEqual(1 + HEART_LOOKAHEAD);
  }
  expect(v.state).toEqual({ zone: 0, tempo: mazeTempo(0), sounding: true });
  // Frame by frame for two bars: never further ahead than the lookahead, and every step on the tempo's grid.
  const t0 = first[0];
  let now = 1;
  for (let f = 1; f <= 2 * 16 * step * 60; f++) {
    now = 1 + f / 60;
    v.play(now, 0, 0);
    expect(steps(i).at(-1)!).toBeLessThanOrEqual(now + HEART_LOOKAHEAD);
  }
  const pulse = ZONE_MUSIC[0].pulse, want: number[] = [];
  for (let k = 0; t0 + k * step < now + HEART_LOOKAHEAD; k++) if (pulse[k % 16] > 0 || k % 2 === 0) want.push(t0 + k * step);
  const got = steps(i);
  expect(got).toHaveLength(want.length);
  got.forEach((t, k) => expect(t).toBeCloseTo(want[k], 9));
});

test('the tempo rises smoothly: one play per frame at rising urgency never jumps a step back', () => {
  const { v, i } = newVoice();
  frames(v, 1, 222, 0, (now) => Math.min(1, (now - 1) / 220)); // the last second at urgency 1
  const t = ticks(i);
  expect(t.length).toBeGreaterThan(500);
  for (let k = 1; k < t.length; k++) expect(t[k]).toBeGreaterThan(t[k - 1]);
  for (let k = 2; k < t.length; k++) {
    const gap = t[k] - t[k - 1], before = t[k - 1] - t[k - 2];
    expect(Math.abs(gap / before - 1)).toBeLessThanOrEqual(0.01);
  }
  // From about 80 bpm to about 130: the ticks fall on every second step.
  expect(t[1] - t[0]).toBeCloseTo((2 * barSeconds(mazeTempo(0))) / 16, 3);
  expect(t.at(-1)! - t.at(-2)!).toBeCloseTo((2 * barSeconds(mazeTempo(1))) / 16, 3);
  expect(v.state.tempo).toBe(mazeTempo(1));
});

test('after a stall the steps it missed are skipped, not burst out, and the grid holds', () => {
  const { v, i } = newVoice();
  const step = barSeconds(mazeTempo(0.5)) / 16;
  v.play(1, 0, 0.5);
  const t0 = steps(i)[0], before = steps(i).length;
  v.play(3.5, 0, 0.5); // 2.5 s with no frame
  const after = steps(i).slice(before);
  expect(after.length).toBeGreaterThan(0);
  for (const t of after) {
    expect(t).toBeGreaterThanOrEqual(3.5);
    expect(t).toBeLessThanOrEqual(3.5 + HEART_LOOKAHEAD);
    const k = (t - t0) / step;
    expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-6);
  }
});

test('a new zone takes over at the next bar, with tempo and urgency carried across', () => {
  const { v, i } = newVoice();
  const u = 0.5, bar = barSeconds(mazeTempo(u)), a = ZONE_MUSIC[0], d = ZONE_MUSIC[3];
  const now = frames(v, 1, 1.1, 0, u);
  const [t0] = barLines(i);
  expect(padAt(i, t0, a.root)).toEqual(degrees(a.chords[0]));
  const layers = Object.values(i.layers).map((l) => l.gain.events.length);
  const outputEvents = i.output.gain.events.length;
  frames(v, now + 1 / 60, t0 + bar + 1, 3, u);
  // Nothing of zone 3 before the bar line; at it, zone 3's first chord, its root in the drone and its key in the pulse.
  expect(barLines(i).filter((t) => t < t0 + bar - 1e-9)).toEqual([t0]);
  const t1 = barLines(i)[1];
  expect(t1).toBeCloseTo(t0 + bar, 9);
  expect(padAt(i, t1, d.root)).toEqual(degrees(d.chords[0]));
  for (const o of [...i.drone, ...i.pulseTones]) {
    const moves = o.frequency.events.filter((e) => e[2] > t0 + 1e-9);
    expect(moves.map((e) => e[2])).toEqual([t1]);
  }
  expect(degree(i.drone[0].frequency.events.at(-1)![1], d.root)).toBe(0);
  expect(degree(i.pulseTones[0].frequency.events.at(-1)![1], d.root)).toBe(0);
  expect(v.state.zone).toBe(3);
  // The tempo and the mix run straight on: the steps keep their spacing across the bar line, and nothing fades.
  expect(v.state.tempo).toBe(mazeTempo(u));
  const t = ticks(i);
  for (let k = 1; k < t.length; k++) expect(t[k] - t[k - 1]).toBeCloseTo((2 * bar) / 16, 9);
  expect(Object.values(i.layers).map((l) => l.gain.events.length)).toEqual(layers);
  expect(i.output.gain.events.length).toBe(outputEvents);
});

test('a new zone whose bar line a stop took back still comes in once the music picks up', () => {
  const { v, i } = newVoice();
  const u = 0.5, d = ZONE_MUSIC[3];
  let now = frames(v, 1, 1.1, 0, u);
  const [t0] = barLines(i);
  while (!(barLines(i).at(-1)! > t0 && barLines(i).at(-1)! > now)) v.play((now += 1 / 60), 3, u); // zone 3's bar line, ahead
  v.stop(now, MUSIC.crossfade);
  expect(barLines(i)).toEqual([t0]);
  now = frames(v, now + 1 / 60, now + barSeconds(mazeTempo(u)) + 0.5, 3, u);
  expect(barLines(i).length).toBeGreaterThan(1);
  for (const o of [i.drone[0], i.pulseTones[0]]) expect(degree(o.frequency.events.at(-1)![1], d.root)).toBe(0);
  expect(d.chords.map(degrees)).toContainEqual(padAt(i, barLines(i).at(-1)!, d.root)); // one of zone 3's chords
});

test('resolve drops the pulse and ticking and holds a chord for about MUSIC.resolve seconds', () => {
  const { v, i } = newVoice();
  expect(mazeLayers(0.8).pulse).toBeGreaterThan(0);
  // Frames until a pulse strike is scheduled ahead; the resolve comes just after it lands, before its decay.
  let now = frames(v, 1, 8, 2, 0.8);
  while (!strikes(i.pulseEnv.gain).some((t) => t > now)) v.play((now += 1 / 60), 2, 0.8);
  const at = strikes(i.pulseEnv.gain).find((t) => t > now)! + 0.005;
  const level = valueAt(i.output.gain, at);
  v.resolve(at);
  expect(i.layers.pulse.gain.settles()).toBe(0);
  expect(i.layers.tick.gain.settles()).toBe(0);
  expect(steps(i).filter((t) => t > at)).toEqual([]);
  for (const env of [i.pulseEnv, ...i.tickEnvs]) expect(env.gain.settles()).toBe(0); // the strike cut off falls too
  // The pad holds the chord: still sounding, and no chord change after now.
  expect(i.layers.pad.gain.settles()).toBeGreaterThan(0);
  expect(barLines(i).filter((t) => t >= at)).toEqual([]);
  // The chord rings on, and is gone by about MUSIC.resolve s on.
  expect(valueAt(i.output.gain, at + MUSIC.resolve - 0.5)).toBeGreaterThan(0.02 * level);
  expect(valueAt(i.output.gain, at + MUSIC.resolve + 0.5)).toBeLessThan(0.02 * level);
  expect(i.output.gain.settles()).toBe(0);
  expect(v.state.sounding).toBe(false);
  // The gates closing during the held chord cut it short: a shorter fade overtakes it.
  v.stop(at + 0.5, MUSIC.closeFade);
  expect(valueAt(i.output.gain, at + 0.5 + MUSIC.closeFade)).toBeLessThanOrEqual(0.05 * level);
  // Back out into the maze at the same urgency: the whole mix again, the pulse and the ticking too.
  v.play(at + 2, 2, 0.8);
  for (const k of ['pulse', 'tick'] as const) expect(i.layers[k].gain.settles()).toBeGreaterThan(0);
});

test('stop fades within fade, and a second play after it starts fresh with one voice', () => {
  const { v, i, bus } = newVoice();
  // Frames until the next bar line is scheduled ahead: the stop takes it back with the steps.
  let now = frames(v, 1, 4, 1, 0.6);
  while (!(barLines(i).at(-1)! > now)) v.play((now += 1 / 60), 1, 0.6);
  const level = valueAt(i.output.gain, now);
  forbidValueWrites(i.output.gain);
  v.stop(now, 1);
  expect(i.output.gain.settles()).toBe(0);
  expect(valueAt(i.output.gain, now + 1)).toBeLessThanOrEqual(0.05 * level);
  expect(steps(i).filter((t) => t > now)).toEqual([]);
  expect(barLines(i).filter((t) => t > now)).toEqual([]);
  expect(v.state.sounding).toBe(false);
  // A stop asked again every frame (night) adds nothing.
  const events = i.output.gain.events.length;
  for (let f = 1; f <= 60; f++) v.stop(now + f / 60, 1);
  expect(i.output.gain.events.length).toBe(events);
  // Played again once the fade is over: one voice, fading back in, on a fresh bar with the zone's first chord.
  const again = now + 1.1;
  v.play(again, 1, 0.6);
  expect(v.state.sounding).toBe(true);
  const outs = made.filter((n) => n.calls.some(([m, args]) => m === 'connect' && args[0] === bus)) as Gain[];
  expect(outs).toHaveLength(1); // the fake's nodes are proxies: compared by identity
  expect(outs[0]).toBe(i.output);
  expect(outs.filter((o) => o.gain.settles() > 0)).toHaveLength(1);
  const fresh = steps(i).filter((t) => t > now);
  expect(fresh[0]).toBeGreaterThanOrEqual(again);
  expect(fresh[0]).toBeLessThanOrEqual(again + HEART_LOOKAHEAD);
  const line = barLines(i).at(-1)!;
  expect(line).toBe(fresh[0]);
  expect(padAt(i, line, ZONE_MUSIC[1].root)).toEqual(degrees(ZONE_MUSIC[1].chords[0]));
});

test('back in while the fade still sounds, it picks up where it was: flickering at the gate never restarts the bar', () => {
  const { v, i, bus } = newVoice();
  const u = 0.6, step = barSeconds(mazeTempo(u)) / 16;
  let now = frames(v, 1, 4, 1, u);
  const t0 = steps(i)[0];
  // On the gate line for 10 s: out and in on alternate frames, home by a stop or (in the speed-up) a resolve.
  for (let f = 1; f <= 600; f++) {
    now += 1 / 60;
    if (f % 2 === 0) v.play(now, 1, u);
    else if (f % 4 === 1) v.stop(now, MUSIC.crossfade);
    else v.resolve(now);
  }
  now = frames(v, now + 1 / 60, now + 3, 1, u);
  expect(v.state.sounding).toBe(true);
  const outs = made.filter((n) => n.calls.some(([m, args]) => m === 'connect' && args[0] === bus)) as Gain[];
  expect(outs).toHaveLength(1);
  expect(outs[0]).toBe(i.output);
  expect(i.output.gain.settles()).toBeGreaterThan(0);
  // Every strike and every chord on the one grid, never struck again off it, and the music back after.
  const all = steps(i);
  for (const t of all) {
    const k = (t - t0) / step;
    expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-6);
  }
  for (let k = 1; k < all.length; k++) expect(all[k] - all[k - 1]).toBeGreaterThan(step - 1e-6);
  for (const t of barLines(i)) {
    const k = (t - t0) / (16 * step);
    expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-6);
  }
  expect(all.filter((t) => t > now - 2).length).toBeGreaterThanOrEqual(Math.floor(2 / (2 * step)) - 1); // a tick every second step
});

test('the pulse sits apart from the heartbeat', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const heart = (a as unknown as { g: { heart: { env: FakeNode; pitch: FakeParam } } }).g.heart;
  // heartVoice's band: the lowpass its envelope sounds through. Its pitch: the body's sweeps on each beat.
  const lowpass = heart.env.calls.find(([m]) => m === 'connect')![1][0] as FakeNode;
  expect(lowpass.type).toBe('lowpass');
  const band = (lowpass.frequency as FakeParam).value;
  a.heartbeat(100);
  const sweep = heart.pitch.events.map((e) => e[1]);
  const [lo, hi] = [Math.min(...sweep), Math.max(...sweep)];
  // The maze voice, every zone at full urgency for a few bars: every pitch any of its oscillators takes.
  const from = made.length;
  const { v, i } = newVoice();
  const oscillators = made.slice(from).filter((n) => ['sine', 'triangle', 'sawtooth', 'square'].includes(n.type as string)) as Osc[];
  const pitches = new Map(oscillators.map((o) => [o, [o.frequency.value]]));
  let now = 1;
  for (let zone = 0; zone < ZONE_MUSIC.length; zone++) now = frames(v, now, now + 3 * barSeconds(mazeTempo(1)), zone, 1);
  for (const o of oscillators) pitches.get(o)!.push(...o.frequency.events.map((e) => e[1]));
  for (const o of i.pulseTones) for (const hz of pitches.get(o)!) expect(hz).toBeGreaterThan(band);
  const audible = [...pitches.values()].flat().filter((hz) => hz >= 20); // the LFOs are not pitches
  expect(audible.length).toBeGreaterThan(oscillators.length);
  for (const hz of audible) expect(hz < lo || hz > hi, `${hz} Hz is at the heartbeat's pitch`).toBe(true);
});

test('the engine plays the maze voice on the music bus; mazeStop, mazeResolve and silence() end it', () => {
  // No WebAudio, and before unlock: nothing throws, and nothing is queued for the build.
  const none = new AudioEngine();
  expect(() => { none.mazeMusic(2, 0.5); none.mazeStop(1); none.mazeResolve(); none.silence(); }).not.toThrow();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  a.mazeMusic(2, 0.5);
  unlockNow(a);
  expect(a.probe().music!.maze).toBeNull();
  const g = (a as unknown as { g: { music: FakeNode; maze: MazeVoice } }).g, i = inside(g.maze);
  const into = i.output.calls.filter(([m]) => m === 'connect').map(([, args]) => args[0]);
  expect(into).toHaveLength(1);
  expect(into[0]).toBe(g.music);
  const envs = [i.pulseEnv, ...i.tickEnvs, i.output, ...Object.values(i.layers)].map((n) => n.gain);
  for (const p of [...envs, ...[...i.drone, ...i.pad, ...i.pulseTones].map((o) => o.frequency)]) forbidValueWrites(p);
  lastCtx.currentTime = 2;
  a.mazeMusic(2, 0.3);
  expect(a.probe().music!.maze).toEqual({ zone: 2, urgency: 0.3, tempo: mazeTempo(0.3) });
  // Fades in over the gate's crossfade.
  const [method, value, at, tau] = i.output.gain.events.at(-1)!;
  expect([method, at]).toEqual(['setTargetAtTime', 2]);
  expect(value).toBeGreaterThan(0);
  expect(tau! * 3).toBeCloseTo(MUSIC.crossfade, 9);
  // A paused context's clock stands still: frames schedule nothing more, so nothing bursts out on resume.
  lastCtx.currentTime = 3;
  a.mazeMusic(2, 0.3);
  lastCtx.state = 'suspended';
  const scheduled = steps(i).length;
  for (let f = 0; f < 300; f++) a.mazeMusic(2, 0.3);
  expect(steps(i)).toHaveLength(scheduled);
  lastCtx.state = 'running';
  // Resolve, then back into the maze; then the gates' close; then silence() ends it in a moment.
  a.mazeResolve();
  expect(a.probe().music!.maze).toBeNull();
  expect(i.output.gain.settles()).toBe(0);
  lastCtx.currentTime = 4;
  a.mazeMusic(2, 2); // urgency clamped; back out during the held chord, which no longer fades it out
  expect(a.probe().music!.maze).toEqual({ zone: 2, urgency: 1, tempo: mazeTempo(1) });
  expect(i.output.gain.settles()).toBeGreaterThan(0);
  lastCtx.currentTime = 5;
  a.mazeStop(MUSIC.closeFade);
  expect(i.output.gain.settles()).toBe(0);
  expect(i.output.gain.events.at(-1)![3]! * 3).toBeLessThanOrEqual(MUSIC.closeFade + 1e-9);
  lastCtx.currentTime = 5 + MUSIC.closeFade + 0.5; // the next day's maze, afresh
  a.mazeMusic(4, 1);
  expect(a.probe().music!.maze).toEqual({ zone: 4, urgency: 1, tempo: mazeTempo(1) });
  lastCtx.currentTime = 8;
  a.silence();
  expect(a.probe().music!.maze).toBeNull();
  expect(i.output.gain.settles()).toBe(0);
  expect(i.output.gain.events.at(-1)![3]!).toBeLessThanOrEqual(0.2);
  expect(steps(i).filter((t) => t > 8)).toEqual([]);
});
