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

/** The voice's nodes while it sounds (its private bank), as the tests read them. */
interface Inside {
  /** Its own output gain, into the music bus. */
  output: Gain;
  layers: Record<'drone' | 'pad' | 'pulse' | 'tick', Gain>;
  /** The pad and the pulse go through it: a zone change eases it down and up. */
  shift: Gain;
  drone: Osc[];
  pad: Osc[];
  /** The pulse's tones, and the envelope its steps strike. */
  pulseTones: Osc[];
  pulseEnv: Gain;
  /** The ticking's two envelopes: the tick on the beat and the tock between. */
  tickEnvs: Gain[];
}

/** The voice's bank now: null before its first play and once let go. */
const bankOf = (v: MazeVoice): Inside | null => (v as unknown as { bank: Inside | null }).bank;
const bank = (v: MazeVoice): Inside => bankOf(v)!;

/** A voice on a fresh fake context, into a bus of its own; `clock` stamps its builds (performance.now() without one). */
function newVoice(clock?: () => number) {
  const ctx = new FakeAudioContext();
  const bus = fakeNode() as FakeNode;
  const noise = () => ctx.createBuffer(1, ctx.sampleRate) as unknown as AudioBuffer;
  const v = new MazeVoice(ctx as unknown as BaseAudioContext, bus as unknown as AudioNode, noise(), noise(), clock);
  return { v, bus, ctx };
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

const called = (n: FakeNode, method: string): boolean => n.calls.some(([m]) => m === method);
/** The nodes connected into `to` and not disconnected since. */
function liveInto(to: unknown): Gain[] {
  return made.filter((n) => {
    let k = -1;
    n.calls.forEach(([m, args], j) => {
      if (m === 'connect' && args[0] === to) k = j;
    });
    return k >= 0 && !n.calls.slice(k).some(([m]) => m === 'disconnect');
  }) as Gain[];
}
/** How many nodes `ctx` has made so far (its buffers aside). */
const madeBy = (ctx: FakeAudioContext): number => ctx.created.filter((k) => k !== 'createBuffer').length;
/** The sources (oscillators and buffer sources) `ctx` has made since it had made `from` nodes. */
function sourcesSince(ctx: FakeAudioContext, from: number): FakeNode[] {
  const kinds = ctx.created.filter((k) => k !== 'createBuffer'), nodes = made.slice(made.length - kinds.length);
  return nodes.filter((_, j) => j >= from && (kinds[j] === 'createOscillator' || kinds[j] === 'createBufferSource'));
}

test('beats are scheduled a little ahead at the tempo of the urgency', () => {
  const { v } = newVoice();
  const step = barSeconds(mazeTempo(0)) / 16;
  v.play(1, 0, 0);
  const i = bank(v);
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
  // At urgency 0 the soft pulse and the pad sound with the drone (R14); the ticking waits for the speed-up.
  for (const k of ['drone', 'pad', 'pulse'] as const) expect(i.layers[k].gain.settles()).toBeGreaterThan(0);
  expect(i.layers.tick.gain.settles()).toBe(0);
});

test('the tempo rises smoothly: one play per frame at rising urgency never jumps a step back', () => {
  const { v } = newVoice();
  frames(v, 1, 222, 0, (now) => Math.min(1, (now - 1) / 220)); // the last second at urgency 1
  const t = ticks(bank(v));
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
  const { v } = newVoice();
  const step = barSeconds(mazeTempo(0.5)) / 16;
  v.play(1, 0, 0.5);
  const i = bank(v);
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

test('a stall over a bar line counts it towards a zone change, which still lands on its own bar line', () => {
  const { v } = newVoice();
  const bar = barSeconds(mazeTempo(1));
  v.play(1, 0, 1);
  const i = bank(v);
  const [t0] = barLines(i);
  v.play(t0 + bar - 0.9, 5, 1); // too near the next bar line: zone 5 is due at the one after
  v.play(t0 + bar + 0.5, 5, 1); // a stall over the nearer one
  frames(v, t0 + bar + 0.5 + 1 / 60, t0 + 2 * bar + 0.5, 5, 1);
  const due = barLines(i).find((t) => Math.abs(t - (t0 + 2 * bar)) < 1e-6)!;
  expect(due).toBeDefined();
  expect(padAt(i, due, ZONE_MUSIC[5].root)).toEqual(degrees(ZONE_MUSIC[5].chords[0]));
  expect(v.state.zone).toBe(5);
});

test('a new zone takes over at the next bar, with tempo and urgency carried across', () => {
  const { v } = newVoice();
  const u = 0.5, bar = barSeconds(mazeTempo(u)), a = ZONE_MUSIC[0], d = ZONE_MUSIC[3];
  const now = frames(v, 1, 1.1, 0, u);
  const i = bank(v);
  const [t0] = barLines(i);
  expect(padAt(i, t0, a.root)).toEqual(degrees(a.chords[0]));
  const layers = Object.values(i.layers).map((l) => l.gain.events.length);
  const outputEvents = i.output.gain.events.length;
  expect(t0 + bar - now).toBeGreaterThan(2); // room for the ease before the next bar line
  frames(v, now + 1 / 60, t0 + bar + 2, 3, u);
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
  // A crossfade through the bar line (R15): the pad and the pulse ease down over about 1.5 s before it, and up over
  // about 1.5 s after it.
  const shift = i.shift.gain;
  const [down, up] = shift.events;
  expect(shift.events).toHaveLength(2);
  expect([down[0], down[1]]).toEqual(['setTargetAtTime', 0]);
  expect(t1 - down[2]).toBeGreaterThanOrEqual(1.2);
  expect(t1 - down[2]).toBeLessThanOrEqual(1.8);
  expect(up.slice(0, 3)).toEqual(['setTargetAtTime', 1, t1]);
  expect(valueAt(shift, down[2], 1)).toBe(1); // full until the ease begins
  const easing = valueAt(shift, (down[2] + t1) / 2, 1);
  expect(easing).toBeGreaterThan(0.1); // an ease, not a cut
  expect(easing).toBeLessThan(0.9);
  expect(valueAt(shift, t1, 1)).toBeLessThan(0.1);
  const rising = valueAt(shift, t1 + 0.75, 1);
  expect(rising).toBeGreaterThan(0.1);
  expect(rising).toBeLessThan(0.9);
  expect(valueAt(shift, t1 + 1.5, 1)).toBeGreaterThan(0.9);
  // The drone and the ticking go straight through: the drone layer and the ticking are not on the ease.
  expect(i.layers.drone.calls.some(([m, args]) => m === 'connect' && args[0] === i.shift)).toBe(false);
  expect(i.layers.tick.calls.some(([m, args]) => m === 'connect' && args[0] === i.shift)).toBe(false);
  for (const k of ['pad', 'pulse'] as const) expect(i.layers[k].calls.some(([m, args]) => m === 'connect' && args[0] === i.shift)).toBe(true);
  // The tempo and the mix run straight on: the steps keep their spacing across the bar line, and nothing else fades.
  expect(v.state.tempo).toBe(mazeTempo(u));
  const t = ticks(i);
  for (let k = 1; k < t.length; k++) expect(t[k] - t[k - 1]).toBeCloseTo((2 * bar) / 16, 9);
  expect(Object.values(i.layers).map((l) => l.gain.events.length)).toEqual(layers);
  expect(i.output.gain.events.length).toBe(outputEvents);
});

test('a new zone asked for too near a bar line takes the one after, so the ease has its time; asked back, it is off', () => {
  const { v } = newVoice();
  const u = 1, bar = barSeconds(mazeTempo(u));
  let now = frames(v, 1, 1.1, 0, u);
  const i = bank(v);
  const [t0] = barLines(i);
  // Up to under a second before the next bar line, then zone 5.
  now = frames(v, now + 1 / 60, t0 + bar - 0.9, 0, u);
  now = frames(v, now + 1 / 60, t0 + 3 * bar + 0.5, 5, u);
  const lines = barLines(i);
  expect(lines[1]).toBeCloseTo(t0 + bar, 9);
  expect(padAt(i, lines[1], ZONE_MUSIC[0].root)).toEqual(degrees(ZONE_MUSIC[0].chords[1])); // zone 0 still
  expect(padAt(i, lines[2], ZONE_MUSIC[5].root)).toEqual(degrees(ZONE_MUSIC[5].chords[0])); // zone 5 a bar on
  const [down] = i.shift.gain.events;
  expect(lines[2] - down[2]).toBeGreaterThanOrEqual(1.2);
  // A step over into zone 2 and straight back, before its bar line: the change is called off, and nothing dips.
  const events = i.shift.gain.events.length;
  now = frames(v, now + 1 / 60, now + 0.2, 2, u);
  const end = frames(v, now + 1 / 60, now + 3 * bar, 5, u);
  expect(i.shift.gain.events.slice(events).map((e) => e[1])).toEqual([1]); // the ease down taken back
  for (let t = now; t < end; t += 0.1) expect(valueAt(i.shift.gain, t, 1)).toBeGreaterThan(0.9);
  expect(v.state.zone).toBe(5);
});

test('a jump in urgency while a zone change waits still brings the pad and the pulse back up after it', () => {
  // At 80 bpm, zone 3 asked for 1.4 s before a bar line: it is due at the one after, its ease down planned 2.9 s on.
  // Urgency then jumps to 1 (a time jump): at 130 bpm both bar lines come sooner, the second before that ease down.
  const { v } = newVoice();
  v.play(1, 0, 0);
  const i = bank(v);
  const [t0] = barLines(i);
  const asked = frames(v, 1 + 1 / 60, t0 + barSeconds(mazeTempo(0)) - 1.4, 0, 0) + 1 / 60;
  v.play(asked, 3, 0);
  const [down] = i.shift.gain.events;
  expect(down[2]).toBeCloseTo(asked + 2.9, 1);
  const end = frames(v, asked + 1 / 60, asked + 8, 3, 1);
  const flip = barLines(i).filter((t) => t > asked)[1];
  expect(flip).toBeLessThan(down[2]); // the bar line the change was due at came before its planned ease down
  expect(padAt(i, flip, ZONE_MUSIC[3].root)).toEqual(degrees(ZONE_MUSIC[3].chords[0]));
  expect(v.state.zone).toBe(3);
  expect(i.shift.gain.settles()).toBe(1);
  expect(valueAt(i.shift.gain, end, 1)).toBeGreaterThan(0.9);
});

test('a new zone whose bar line a stop took back still comes in once the music picks up', () => {
  const { v } = newVoice();
  const u = 0.5, d = ZONE_MUSIC[3];
  let now = frames(v, 1, 1.1, 0, u);
  const i = bank(v);
  const [t0] = barLines(i);
  while (!(barLines(i).at(-1)! > t0 && barLines(i).at(-1)! > now)) v.play((now += 1 / 60), 3, u); // zone 3's bar line, ahead
  v.stop(now, MUSIC.crossfade);
  expect(barLines(i)).toEqual([t0]);
  now = frames(v, now + 1 / 60, now + barSeconds(mazeTempo(u)) + 0.5, 3, u);
  expect(bank(v)).toBe(i); // picked up, not built again
  expect(barLines(i).length).toBeGreaterThan(1);
  for (const o of [i.drone[0], i.pulseTones[0]]) expect(degree(o.frequency.events.at(-1)![1], d.root)).toBe(0);
  expect(d.chords.map(degrees)).toContainEqual(padAt(i, barLines(i).at(-1)!, d.root)); // one of zone 3's chords
  expect(valueAt(i.shift.gain, now, 1)).toBeGreaterThan(0.9); // the pad and the pulse back up
});

test('resolve drops the pulse and ticking and holds a chord for about MUSIC.resolve seconds', () => {
  const { v } = newVoice();
  expect(mazeLayers(0.8).pulse).toBeGreaterThan(0);
  // Frames until a pulse strike is scheduled ahead; the resolve comes just after it lands, before its decay.
  let now = frames(v, 1, 8, 2, 0.8);
  const i = bank(v);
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
  // Back out into the maze at the same urgency, the fade still under way: the whole mix again, pulse and ticking too.
  v.play(at + 1, 2, 0.8);
  expect(bank(v)).toBe(i);
  for (const k of ['pulse', 'tick'] as const) expect(i.layers[k].gain.settles()).toBeGreaterThan(0);
});

test('stop fades within fade, and a second play after it starts fresh with one voice', () => {
  const { v, bus } = newVoice();
  // Frames until the next bar line is scheduled ahead: the stop takes it back with the steps.
  let now = frames(v, 1, 4, 1, 0.6);
  const i = bank(v);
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
  // Played again once the fade has fully ended: one voice, on new nodes, fading in on a fresh bar with the zone's first
  // chord.
  const again = now + 2.1;
  v.play(again, 1, 0.6);
  expect(v.state.sounding).toBe(true);
  const j = bank(v);
  expect(j).not.toBe(i);
  const outs = liveInto(bus);
  expect(outs).toHaveLength(1); // the fake's nodes are proxies: compared by identity
  expect(outs[0]).toBe(j.output);
  expect(outs[0].gain.settles()).toBeGreaterThan(0);
  const fresh = steps(j);
  expect(fresh[0]).toBeGreaterThanOrEqual(again);
  expect(fresh[0]).toBeLessThanOrEqual(again + HEART_LOOKAHEAD);
  const line = barLines(j)[0];
  expect(line).toBe(fresh[0]);
  expect(padAt(j, line, ZONE_MUSIC[1].root)).toEqual(degrees(ZONE_MUSIC[1].chords[0]));
});

test('back in while the fade still sounds, it picks up where it was: flickering at the gate never restarts the bar', () => {
  const { v, bus } = newVoice();
  const u = 0.6, step = barSeconds(mazeTempo(u)) / 16;
  let now = frames(v, 1, 4, 1, u);
  const i = bank(v);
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
  expect(bank(v)).toBe(i);
  const outs = liveInto(bus);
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

test('new nodes after a release take the mix again, at the same urgency as before', () => {
  // Played, stopped, the release over (a play after it lets the old nodes go), then played at the same urgency.
  const { v } = newVoice();
  const now = frames(v, 1, 2, 2, 0.5);
  const first = bank(v);
  v.stop(now, 1);
  v.play(now + 2.5, 2, 0.5);
  const again = bank(v);
  expect(again).not.toBe(first);
  for (const k of ['drone', 'pad', 'pulse', 'tick'] as const) expect(again.layers[k].gain.settles()).toBeGreaterThan(0);
  // Let go at once, mid-play (dispose), with no stop before it: the next nodes still take the mix.
  v.dispose();
  v.play(now + 3, 2, 0.5);
  const third = bank(v);
  expect(third).not.toBe(again);
  for (const k of ['drone', 'pad', 'pulse', 'tick'] as const) expect(third.layers[k].gain.settles()).toBeGreaterThan(0);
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
  const { v } = newVoice();
  v.play(1, 0, 1);
  const i = bank(v);
  const oscillators = made.slice(from).filter((n) => ['sine', 'triangle', 'sawtooth', 'square'].includes(n.type as string)) as Osc[];
  const pitches = new Map(oscillators.map((o) => [o, [o.frequency.value, ...o.frequency.events.map((e) => e[1])]]));
  let now = 1 + 1 / 60;
  for (let zone = 0; zone < ZONE_MUSIC.length; zone++) now = frames(v, now, now + 3 * barSeconds(mazeTempo(1)), zone, 1);
  expect(v.state.zone).toBe(ZONE_MUSIC.length - 1);
  for (const o of oscillators) pitches.get(o)!.push(...o.frequency.events.map((e) => e[1]));
  for (const o of i.pulseTones) for (const hz of pitches.get(o)!) expect(hz).toBeGreaterThan(band);
  const audible = [...pitches.values()].flat().filter((hz) => hz >= 20); // the LFOs are not pitches
  expect(audible.length).toBeGreaterThan(oscillators.length);
  for (const hz of audible) expect(hz < lo || hz > hi, `${hz} Hz is at the heartbeat's pitch`).toBe(true);
});

test('the maze voice runs nothing until it plays, and lets every source go once a fade has fully ended', () => {
  // No maze source before the first play.
  const { v, ctx } = newVoice();
  expect(ctx.created.filter((k) => k !== 'createBuffer')).toEqual([]);
  expect(bankOf(v)).toBeNull();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const g = (a as unknown as { g: { maze: MazeVoice } }).g;
  expect(bankOf(g.maze)).toBeNull();
  // Played: its sources start; stopped: they run on through the fade, then every one is stopped and let go.
  const mark = madeBy(lastCtx);
  lastCtx.currentTime = 2;
  a.mazeMusic(1, 0.5);
  const i = bank(g.maze), mine = sourcesSince(lastCtx, mark);
  expect(mine.length).toBeGreaterThanOrEqual(10);
  lastCtx.currentTime = 3;
  a.mazeMusic(1, 0.5);
  a.mazeStop(1);
  expect(mine.some((s) => called(s, 'stop'))).toBe(false);
  const clocks = sourcesSince(lastCtx, mark).filter((s) => typeof s.onended === 'function');
  expect(clocks).toHaveLength(1); // the fade's end, on the audio clock
  const [, [end]] = clocks[0].calls.filter(([m]) => m === 'start' || m === 'stop').map(([, args]) => args);
  expect(end).toBeGreaterThanOrEqual(3 + 1);
  expect(end).toBeLessThanOrEqual(3 + 2 * 1 + 1e-9);
  lastCtx.currentTime = end as number;
  (clocks[0].onended as () => void)(); // nothing else is called meanwhile: night
  expect(bankOf(g.maze)).toBeNull();
  for (const s of sourcesSince(lastCtx, mark)) {
    expect(called(s, 'stop')).toBe(true);
    expect(called(s, 'disconnect')).toBe(true);
  }
  expect(called(i.output, 'disconnect')).toBe(true);
  expect(a.probe().music!.maze).toBeNull();
  // The next play builds them again.
  const again = madeBy(lastCtx);
  lastCtx.currentTime = 10;
  a.mazeMusic(4, 0.5);
  expect(sourcesSince(lastCtx, again).length).toBe(mine.length);
  expect(bank(g.maze)).not.toBe(i);
  expect(a.probe().music!.maze).toMatchObject({ zone: 4 });
});

test('a play during the fade reuses the sounding nodes; silence() and dispose() let them go too', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const g = (a as unknown as { g: { maze: MazeVoice } }).g;
  const mark = madeBy(lastCtx);
  lastCtx.currentTime = 2;
  a.mazeMusic(1, 0.5);
  const i = bank(g.maze), mine = sourcesSince(lastCtx, mark);
  lastCtx.currentTime = 3;
  a.mazeStop(1);
  const clock = sourcesSince(lastCtx, mark).find((s) => typeof s.onended === 'function')!;
  const during = madeBy(lastCtx);
  lastCtx.currentTime = 3.3;
  a.mazeMusic(1, 0.5);
  expect(bank(g.maze)).toBe(i);
  expect(sourcesSince(lastCtx, during)).toEqual([]);
  for (const s of mine) expect(called(s, 'stop')).toBe(false);
  expect(called(clock, 'disconnect')).toBe(true); // its end no longer lets them go
  expect(clock.onended).toBeNull();
  // silence(): a short fade, and then they go.
  lastCtx.currentTime = 4;
  a.silence();
  const short = sourcesSince(lastCtx, during).find((s) => typeof s.onended === 'function')!;
  const [, [end]] = short.calls.filter(([m]) => m === 'start' || m === 'stop').map(([, args]) => args);
  expect(end).toBeLessThanOrEqual(4 + 1);
  lastCtx.currentTime = end as number;
  (short.onended as () => void)();
  expect(bankOf(g.maze)).toBeNull();
  for (const s of mine) expect(called(s, 'stop') && called(s, 'disconnect')).toBe(true);
  // dispose(): at once, mid-play.
  const last = madeBy(lastCtx);
  lastCtx.currentTime = 6;
  a.mazeMusic(2, 0.5);
  const playing = sourcesSince(lastCtx, last);
  expect(playing.length).toBe(mine.length);
  a.dispose();
  for (const s of playing) expect(called(s, 'stop') && called(s, 'disconnect')).toBe(true);
});

test('the engine plays the maze voice on the music bus; mazeStop, mazeResolve and silence() end it', () => {
  // No WebAudio, and before unlock: nothing throws, and nothing is queued for the build.
  const none = new AudioEngine();
  expect(() => { none.mazeMusic(2, 0.5); none.mazeStop(1); none.mazeResolve(); none.silence(); none.dispose(); }).not.toThrow();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  a.mazeMusic(2, 0.5);
  unlockNow(a);
  expect(a.probe().music!.maze).toBeNull();
  const g = (a as unknown as { g: { music: FakeNode; maze: MazeVoice } }).g;
  expect(bankOf(g.maze)).toBeNull();
  lastCtx.currentTime = 2;
  a.mazeMusic(2, 0.3);
  const i = bank(g.maze);
  const into = i.output.calls.filter(([m]) => m === 'connect').map(([, args]) => args[0]);
  expect(into).toHaveLength(1);
  expect(into[0]).toBe(g.music);
  const envs = [i.pulseEnv, ...i.tickEnvs, i.output, i.shift, ...Object.values(i.layers)].map((n) => n.gain);
  for (const p of [...envs, ...[...i.drone, ...i.pad, ...i.pulseTones].map((o) => o.frequency)]) forbidValueWrites(p);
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
  // Resolve, then back out during the held chord; then the gates' close; then silence() ends it in a moment.
  a.mazeResolve();
  expect(a.probe().music!.maze).toBeNull();
  expect(i.output.gain.settles()).toBe(0);
  lastCtx.currentTime = 4;
  a.mazeMusic(2, 2); // urgency clamped; the held chord no longer fades it out
  expect(a.probe().music!.maze).toEqual({ zone: 2, urgency: 1, tempo: mazeTempo(1) });
  expect(i.output.gain.settles()).toBeGreaterThan(0);
  lastCtx.currentTime = 5;
  a.mazeStop(MUSIC.closeFade);
  expect(i.output.gain.settles()).toBe(0);
  expect(i.output.gain.events.at(-1)![3]! * 3).toBeLessThanOrEqual(MUSIC.closeFade + 1e-9);
  lastCtx.currentTime = 5 + 2 * MUSIC.closeFade + 0.5; // the next day's maze, afresh
  a.mazeMusic(4, 1);
  expect(a.probe().music!.maze).toEqual({ zone: 4, urgency: 1, tempo: mazeTempo(1) });
  const j = bank(g.maze);
  lastCtx.currentTime = 8.5;
  a.silence();
  expect(a.probe().music!.maze).toBeNull();
  expect(j.output.gain.settles()).toBe(0);
  expect(j.output.gain.events.at(-1)![3]!).toBeLessThanOrEqual(0.2);
  expect(steps(j).filter((t) => t > 8.5)).toEqual([]);
});

test('W-MU: the voice counts the nodes its bank holds, 0 with none, and stamps each build; 0 again once the bank is let go', () => {
  let clock = 10;
  const { v, ctx } = newVoice(() => clock);
  expect(v.nodes).toBe(0);
  expect(v.builtAt).toBeNull();
  // The first play builds the bank: every node the build made is counted, and only those.
  const before = madeBy(ctx);
  clock = 1234.5;
  v.play(2, 1, 0);
  const n = madeBy(ctx) - before;
  expect(n).toBeGreaterThanOrEqual(40);
  expect(v.nodes).toBe(n);
  expect(v.builtAt).toBe(1234.5);
  // Frames of play reuse it: no new node, no new stamp.
  clock = 2000;
  const now = frames(v, 2, 4, 2, 0.3);
  expect(madeBy(ctx) - before).toBe(n);
  expect([v.nodes, v.builtAt]).toEqual([n, 1234.5]);
  // A stop's fade still holds the bank (its release clock is not the bank's); a play during it picks it up, unbuilt.
  v.stop(now, 1);
  expect(v.nodes).toBe(n);
  v.play(now + 0.3, 2, 0.3);
  expect([v.nodes, v.builtAt]).toEqual([n, 1234.5]);
  // Stopped again, its fade ends and it is let go: 0 nodes; the stamp is still the last build's.
  const mark = madeBy(ctx);
  v.stop(now + 0.5, 1);
  const clockNode = sourcesSince(ctx, mark).find((s) => typeof s.onended === 'function')!;
  (clockNode.onended as () => void)();
  expect(bankOf(v)).toBeNull();
  expect(v.nodes).toBe(0);
  expect(v.builtAt).toBe(1234.5);
  // The next play builds afresh, as many nodes, stamped anew; dispose() lets them go at once.
  clock = 5000;
  v.play(now + 10, 4, 0);
  expect([v.nodes, v.builtAt]).toEqual([n, 5000]);
  v.dispose();
  expect(v.nodes).toBe(0);
});

test('W-MU: the engine reads the maze bank and the music setting for the dev hook: none before the graph, the voice\'s own after', () => {
  const none = new AudioEngine(); // no WebAudio
  expect([none.mazeNodes, none.mazeBuiltAt, none.musicEnabled]).toEqual([0, null, true]);
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  a.setMusic(false, 0.5);
  expect(a.musicEnabled).toBe(false); // kept for the build, as the engine holds it
  a.setMusic(true, 0.5);
  expect(a.musicEnabled).toBe(true);
  expect([a.mazeNodes, a.mazeBuiltAt]).toEqual([0, null]); // before the graph
  unlockNow(a);
  expect([a.mazeNodes, a.mazeBuiltAt]).toEqual([0, null]); // the graph, but no bank before the first play
  const from = performance.now();
  lastCtx.currentTime = 2;
  a.mazeMusic(1, 0);
  const g = (a as unknown as { g: { maze: MazeVoice } }).g;
  expect(a.mazeNodes).toBe(g.maze.nodes);
  expect(a.mazeNodes).toBeGreaterThanOrEqual(40);
  expect(a.mazeBuiltAt).toBe(g.maze.builtAt);
  expect(a.mazeBuiltAt).toBeGreaterThanOrEqual(from); // performance.now() ms
  expect(a.mazeBuiltAt).toBeLessThanOrEqual(performance.now());
  a.setMusic(false, 0.5);
  expect(a.musicEnabled).toBe(false);
  expect(a.probe().music!.on).toBe(false); // the probe's own field, unchanged
});
