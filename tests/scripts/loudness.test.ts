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
});

describe('integratedLoudness', () => {
  it('reads a 0 dBFS stereo 1 kHz sine as 0.0 LUFS (EBU Tech 3341)', () => {
    expect(integratedLoudness(sine(997, 0, 10, 48000), 48000)).toBeCloseTo(0, 1);
  });

  it('reads the same sine at -20 dBFS as -20.0 LUFS, at 48 and at 44.1 kHz', () => {
    expect(integratedLoudness(sine(997, -20, 10, 48000), 48000)).toBeCloseTo(-20, 1);
    expect(integratedLoudness(sine(997, -20, 10, 44100), 44100)).toBeCloseTo(-20, 1);
  });

  it('gates silence out: 10 s of silence then 10 s of tone reads the tone, not 3 dB lower', () => {
    const rate = 48000;
    const tone = sine(997, -20, 10, rate);
    const n = tone[0].length;
    const both = [new Float32Array(2 * n), new Float32Array(2 * n)];
    both[0].set(tone[0], n);
    both[1].set(tone[1], n);
    // the blocks that straddle the switch-on count (the standard keeps them), so a few hundredths of a dB over
    expect(Math.abs(integratedLoudness(both, rate) + 20)).toBeLessThan(0.1);
  });

  it('gates a quiet passage 10 LU or more under the loud one (relative gate)', () => {
    const rate = 48000;
    const loud = sine(997, -20, 10, rate)[0];
    const quiet = sine(997, -40, 10, rate)[0];
    const both = [new Float32Array(2 * loud.length), new Float32Array(2 * loud.length)];
    for (const c of both) { c.set(loud, 0); c.set(quiet, loud.length); }
    expect(Math.abs(integratedLoudness(both, rate) + 20)).toBeLessThan(0.1);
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
