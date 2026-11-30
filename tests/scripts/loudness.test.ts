import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain Node ESM with no declaration file (a script helper, not game code)
import * as meter from '../../scripts/loudness.mjs';

type Filter = { b: number[]; a: number[] };
const { integratedLoudness, truePeak, samplePeak, kWeightingFilters } = meter as {
  integratedLoudness: (channels: Float32Array[], sampleRate: number) => number;
  truePeak: (channels: Float32Array[], sampleRate?: number) => number;
  samplePeak: (channels: Float32Array[]) => number;
  kWeightingFilters: (sampleRate: number) => Filter[];
};

/** A stereo sine (the same on both channels) of the given peak level in dBFS. */
function sine(freq: number, dbfs: number, seconds: number, rate: number, phase = 0): Float32Array[] {
  const n = Math.round(seconds * rate);
  const amp = 10 ** (dbfs / 20);
  const ch = new Float32Array(n);
  for (let i = 0; i < n; i++) ch[i] = amp * Math.sin(2 * Math.PI * freq * i / rate + phase);
  return [ch, Float32Array.from(ch)];
}

/** |H| in dB of a biquad ({b, a} with a[0] = 1) at f Hz for a sample rate. */
function biquadDb({ b, a }: Filter, f: number, rate: number): number {
  const w = 2 * Math.PI * f / rate;
  const ev = (c: number[]) => {
    let re = 0, im = 0;
    c.forEach((v, k) => { re += v * Math.cos(-w * k); im += v * Math.sin(-w * k); });
    return Math.hypot(re, im);
  };
  return 20 * Math.log10(ev(b) / ev(a));
}

/** The two analogue prototypes (BS.1770's shelf and RLB high-pass) at normalised frequency omega = f / f0, in dB. */
function shelfAnalogDb(omega: number): number {
  const Q = 0.7071752369554196, G = 3.999843853973347;
  const Vh = 10 ** (G / 20), Vb = Vh ** 0.4996667741545416;
  // H(s) = (Vh s^2 + Vb s / Q + 1) / (s^2 + s / Q + 1), s = j omega
  const num = Math.hypot(1 - Vh * omega * omega, Vb * omega / Q);
  const den = Math.hypot(1 - omega * omega, omega / Q);
  return 20 * Math.log10(num / den);
}
function rlbAnalogDb(omega: number): number {
  const Q = 0.5003270373238773;
  // H(s) = s^2 / (s^2 + s / Q + 1)
  return 20 * Math.log10((omega * omega) / Math.hypot(1 - omega * omega, omega / Q));
}

describe('K-weighting', () => {
  it('reproduces the BS.1770 48 kHz table', () => {
    const [shelf, rlb] = kWeightingFilters(48000);
    expect(shelf.b[0]).toBeCloseTo(1.53512485958697, 9);
    expect(shelf.b[1]).toBeCloseTo(-2.69169618940638, 9);
    expect(shelf.b[2]).toBeCloseTo(1.19839281085285, 9);
    expect(shelf.a[1]).toBeCloseTo(-1.69065929318241, 9);
    expect(shelf.a[2]).toBeCloseTo(0.73248077421585, 9);
    expect(rlb.a[1]).toBeCloseTo(-1.99004745483398, 9);
    expect(rlb.a[2]).toBeCloseTo(0.99007225036621, 9);
  });

  const freqs = [50, 100, 1000, 5000, 10000];
  const f0Shelf = 1681.974450955533, f0Rlb = 38.13547087602444;

  it.each([44100, 48000, 96000])('at %i Hz each stage is the analogue prototype at the pre-warped frequency (bilinear transform)', (rate) => {
    const [shelf, rlb] = kWeightingFilters(rate);
    for (const f of freqs) {
      const warp = (f0: number) => Math.tan(Math.PI * f / rate) / Math.tan(Math.PI * f0 / rate);
      expect(biquadDb(shelf, f, rate)).toBeCloseTo(shelfAnalogDb(warp(f0Shelf)), 6);
      // BS.1770 prints the high-pass's numerator as exactly 1, -2, 1 (not divided by a0), so it carries a gain of a0
      const K = Math.tan(Math.PI * f0Rlb / rate);
      const a0Db = 20 * Math.log10(1 + K / 0.5003270373238773 + K * K);
      expect(biquadDb(rlb, f, rate)).toBeCloseTo(rlbAnalogDb(warp(f0Rlb)) + a0Db, 6);
    }
  });

  it('44.1 and 48 kHz agree on the combined response to a few thousandths of a dB through 5 kHz, and 0.3 dB at 10 kHz (bilinear warping)', () => {
    const total = (rate: number, f: number) => kWeightingFilters(rate).reduce((s, flt) => s + biquadDb(flt, f, rate), 0);
    for (const f of freqs) {
      const diff = Math.abs(total(44100, f) - total(48000, f));
      expect(diff).toBeLessThan(f >= 10000 ? 0.3 : f >= 5000 ? 0.1 : 0.005);
    }
  });

  it('is +0.69 dB at 1 kHz and about -13 dB at 50 Hz, at both rates', () => {
    for (const rate of [44100, 48000]) {
      const total = (f: number) => kWeightingFilters(rate).reduce((s, flt) => s + biquadDb(flt, f, rate), 0);
      expect(total(1000)).toBeCloseTo(0.691, 1);
      expect(total(50)).toBeLessThan(-1);
      expect(total(10000)).toBeGreaterThan(3.5);
    }
  });
});

describe('integratedLoudness', () => {
  it('reads a 0 dBFS stereo 1 kHz sine as 0.0 LUFS (EBU Tech 3341)', () => {
    expect(integratedLoudness(sine(997, 0, 10, 48000), 48000)).toBeCloseTo(0, 1);
  });

  it('reads the same sine at -20 dBFS as -20.0 LUFS, at 48 and at 44.1 kHz', () => {
    expect(integratedLoudness(sine(997, -20, 10, 48000), 48000)).toBeCloseTo(-20, 1);
    expect(integratedLoudness(sine(997, -20, 10, 44100), 44100)).toBeCloseTo(-20, 1);
  });

  /** The loud tone (10 s) after `other` (10 s of it), on both channels. */
  const joined = (first: Float32Array[], second: Float32Array[]): Float32Array[] =>
    first.map((c, k) => { const o = new Float32Array(c.length + second[k].length); o.set(c, 0); o.set(second[k], c.length); return o; });
  const within = (v: number, want: number, tol = 0.1) => expect(Math.abs(v - want)).toBeLessThan(tol);

  it('gates digital silence out: 10 s of silence then 10 s of tone reads the tone, not 3 dB lower', () => {
    const rate = 48000;
    const silence = [new Float32Array(10 * rate), new Float32Array(10 * rate)];
    // the blocks that straddle the switch-on count (the standard keeps them), so a few hundredths of a dB over
    within(integratedLoudness(joined(silence, sine(997, -20, 10, rate)), rate), -20);
  });

  it('the -70 LUFS absolute gate stands on its own: a -75 dBFS tone alone is -Infinity, -72 too, -69 reads -69', () => {
    const rate = 48000;
    expect(integratedLoudness(sine(997, -75, 10, rate), rate)).toBe(-Infinity);
    expect(integratedLoudness(sine(997, -72, 10, rate), rate)).toBe(-Infinity);
    within(integratedLoudness(sine(997, -69, 10, rate), rate), -69);
  });

  it('a -75 dBFS tone plus a loud tone reads the loud tone', () => {
    const rate = 48000;
    within(integratedLoudness(joined(sine(997, -75, 10, rate), sine(997, -20, 10, rate)), rate), -20);
  });

  it('the relative gate takes the mean in the energy domain: a passage at -34 LUFS (under the -32.8 threshold) is dropped, one at -28 is kept at its energy mean', () => {
    const rate = 48000;
    const loud = sine(997, -20, 10, rate);
    // energy mean of -20 and -34 is -22.84 LUFS, so the threshold is -32.84: -34 falls under it. (A mean of the dB
    // values gives a threshold of -37, keeps the quiet part and reads -22.8.)
    within(integratedLoudness(joined(loud, sine(997, -34, 10, rate)), rate), -20);
    // -28 is over the threshold (-33.4): kept, and the energy mean of -20 and -28 is -22.37 (a dB mean would say -24)
    within(integratedLoudness(joined(loud, sine(997, -28, 10, rate)), rate), -22.37);
  });

  it('is -Infinity for silence', () => {
    expect(integratedLoudness([new Float32Array(48000), new Float32Array(48000)], 48000)).toBe(-Infinity);
  });
});

describe('truePeak', () => {
  it('matches the sample peak of a slow sine to a hair', () => {
    const x = sine(997, -6, 1, 48000);
    expect(truePeak(x, 48000)).toBeGreaterThanOrEqual(samplePeak(x) - 1e-6);
    expect(truePeak(x, 48000)).toBeLessThan(samplePeak(x) + 0.1);
  });

  it('finds the inter-sample peak of a fs/4 sine at 45 degrees (samples at 0.707, true peak 1.0)', () => {
    const rate = 48000;
    const x = sine(rate / 4, 0, 1, rate, Math.PI / 4);
    expect(samplePeak(x)).toBeCloseTo(-3.01, 1);
    expect(truePeak(x, rate)).toBeGreaterThan(samplePeak(x) + 2.5);
    expect(truePeak(x, rate)).toBeCloseTo(0, 1);
  });

  it('is -Infinity for silence', () => {
    expect(truePeak([new Float32Array(1000)], 48000)).toBe(-Infinity);
  });
});
