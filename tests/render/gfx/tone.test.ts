import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, test } from 'vitest';
import {
  ACES_IN, ACES_IN_INV, ACES_OUT, ACES_OUT_INV, EXPOSURE_BASE, FIT, acesFilmic, acesFilmicInverse, glslMat3, srgbDecode, srgbEncode,
} from '../../../src/render/gfx/tone';

const EXPOSURES = [0.78, 1.0, 1.15, 1.35, 1.6];

test('the twin is three\'s ACES: pinned values', () => {
  const out: number[] = [];
  for (const x of acesFilmic([0.18, 0.18, 0.18], 1, out)) expect(x).toBeCloseTo(0.2131, 4);
  for (const x of acesFilmic([1, 1, 1], 1.6, out)) expect(x).toBeCloseTo(0.8556, 4);
  const c = acesFilmic([0.5, 0.2, 0.05], 0.78, out);
  expect(c[0]).toBeCloseTo(0.4714, 4);
  expect(c[1]).toBeCloseTo(0.1856, 4);
  expect(c[2]).toBeCloseTo(0.0356, 4);
  expect(acesFilmic([0, 0, 0], 1, out).every((x) => x === 0)).toBe(true); // below the fit's zero: black
});

test('the inverse undoes the forward to 1e-6, over a grid of colours at every exposure', () => {
  const scene: number[] = [], back: number[] = [];
  for (const e of EXPOSURES) {
    for (const r of [0.004, 0.05, 0.2, 0.5, 0.8, 0.97]) {
      for (const g of [0.004, 0.1, 0.45, 0.9]) {
        for (const b of [0.004, 0.3, 0.7, 0.95]) {
          acesFilmicInverse([r, g, b], e, scene);
          acesFilmic(scene, e, back);
          // Only colours ACES can make come back: the inverse's input matrix may ask for a negative scene colour.
          if (scene.some((x) => x < 0)) continue;
          expect(back[0]).toBeCloseTo(r, 6);
          expect(back[1]).toBeCloseTo(g, 6);
          expect(back[2]).toBeCloseTo(b, 6);
        }
      }
    }
  }
  // Greys, which every display colour of the held pieces is near, always come back.
  for (const e of EXPOSURES) {
    for (const v of [0.002, 0.01, 0.1, 0.5, 0.9, 0.99]) {
      acesFilmicInverse([v, v, v], e, scene);
      expect(scene.every((x) => x >= 0)).toBe(true);
      acesFilmic(scene, e, back);
      for (const x of back) expect(x).toBeCloseTo(v, 6);
    }
  }
});

test('the matrices\' inverses are inverses', () => {
  for (const [m, inv] of [[ACES_IN, ACES_IN_INV], [ACES_OUT, ACES_OUT_INV]] as const) {
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const dot = m[i][0] * inv[0][j] + m[i][1] * inv[1][j] + m[i][2] * inv[2][j];
        expect(dot).toBeCloseTo(i === j ? 1 : 0, 12);
      }
    }
  }
  expect(ACES_OUT_INV[0].map((x) => x.toFixed(4))).toEqual(['0.6430', '0.3112', '0.0458']); // the design's figures
});

test('the sRGB transfer is three\'s, and round-trips', () => {
  const chunk = THREE.ShaderChunk.colorspace_pars_fragment;
  for (const n of ['0.41666', '1.055', '0.055', '12.92', '0.0031308', '0.9478672986', '0.0521327014', '2.4', '0.0773993808', '0.04045']) {
    expect(chunk).toContain(n);
  }
  for (const x of [0, 0.002, 0.04, 0.2, 0.5, 1]) expect(srgbDecode(srgbEncode(x))).toBeCloseTo(x, 4);
  expect(srgbEncode(0.5)).toBeCloseTo(0.7354, 3);
});

test('every number in the twin is in three\'s ACES, so an upgrade that changes it fails here', () => {
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
  // The fit and the ACES function, up to the rec. 2020 matrices that follow (three's build strips the comments).
  const aces = chunk.slice(chunk.indexOf('vec3 RRTAndODTFit'), chunk.indexOf('LINEAR_REC2020_TO_LINEAR_SRGB'));
  expect(aces).toContain('ACESFilmicToneMapping');
  const numbers = (aces.match(/-?\d+\.\d+/g) ?? []).map(Number); // '- 0.000090537' is a subtraction: no sign
  const twin = [...ACES_IN.flat(), ...ACES_OUT.flat(), ...Object.values(FIT), EXPOSURE_BASE];
  for (const n of twin) expect(numbers).toContain(n);
  for (const n of numbers) if (n !== 1 && n !== 0) expect(twin).toContain(n); // and nothing in it the twin lacks
  // three writes each matrix transposed: its first column is the twin's first row's first entries down.
  expect(aces).toContain('vec3( 0.59719, 0.07600, 0.02840 )');
  expect(aces).toContain('vec3(  1.60475, -0.10208, -0.00327 )');
});

test('glslMat3 writes columns, as three does', () => {
  expect(glslMat3([[1, 2, 3], [4, 5, 6], [7, 8, 9]])).toBe(
    'mat3( vec3( 1.00000000, 4.00000000, 7.00000000 ), vec3( 2.00000000, 5.00000000, 8.00000000 ), vec3( 3.00000000, 6.00000000, 9.00000000 ) )',
  );
});

test('tone.ts stays pure: no three, no DOM', () => {
  const src = readFileSync('src/render/gfx/tone.ts', 'utf8');
  expect(src).not.toMatch(/from 'three'/);
  expect(src).not.toMatch(/\b(document|window)\b/);
});
