import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { PHASE_LENGTH, type Phase } from '../../../src/core/clock';
import {
  FOG_FIRST_FOG, FOG_FIRST_TONEMAPPING, FOG_TAIL, STOCK_FOG, STOCK_TONEMAPPING, installFogFirst,
} from '../../../src/render/gfx/fogFirst';
import { fogDensity } from '../../../src/render/gfx/skyLook';
import { TWILIGHT_GLSL } from '../../../src/render/gfx/twilight';
import { viewFar } from '../../../src/render/scene';
import { skyAt } from '../../../src/render/sky';
import { acesFilmic, luma, srgbDecode, srgbEncode } from '../../../src/render/gfx/tone';

/** three's own chunks, as shipped: nothing in this file installs the patch on three's ShaderChunk. */
const { tonemapping_fragment, fog_fragment, fog_vertex, fog_pars_vertex, fog_pars_fragment } = THREE.ShaderChunk;
const SHIPPED = { tonemapping_fragment, fog_fragment, fog_vertex, fog_pars_vertex, fog_pars_fragment };

test('three 0.187\'s tone mapping and fog chunks are the stock texts the patch replaces', () => {
  expect(SHIPPED.tonemapping_fragment).toBe(STOCK_TONEMAPPING);
  expect(SHIPPED.fog_fragment).toBe(STOCK_FOG);
});

test('patched: the fog is mixed, in linear light, before the tone mapping; the fog chunk mixes nothing', () => {
  const t = FOG_FIRST_TONEMAPPING;
  expect(t.indexOf('mix( gl_FragColor.rgb, fogLinear, fogFactor )')).toBeGreaterThan(0);
  expect(t.indexOf('mix( gl_FragColor.rgb, fogLinear, fogFactor )')).toBeLessThan(t.indexOf('toneMapping('));
  expect(t).toContain(STOCK_TONEMAPPING); // three's own tone mapping, unchanged, after it
  expect(t).toContain('#ifdef FOG_EXP2'); // three's own fog factors
  expect(t).toContain('float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );');
  expect(t).toContain('float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );');
  // The fog colour comes in the output space: decoded only when that is not linear (the canvas).
  expect(t).toMatch(/if \( linearToOutputTexel\( vec4\( 0\.5 \) \)\.r != 0\.5 \) fogLinear = sRGBTransferEOTF\( vec4\( fogColor, 1\.0 \) \)\.rgb;/);
  expect(FOG_FIRST_FOG).not.toMatch(/mix\s*\(/);
  expect(FOG_FIRST_FOG.trim()).toMatch(/^\/\/ /); // a comment line, not an empty string
});

test('the fog\'s tail (F1-2): whole at or before the far plane at every moment of the cycle, the night\'s cores gone from 32 m to 35 m', () => {
  const t = FOG_FIRST_TONEMAPPING, exp2 = 'float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );';
  const tail = 'fogFactor = mix( fogFactor, 1.0, smoothstep( 1.85, 2.03, fogDensity * vFogDepth ) );';
  expect(FOG_TAIL).toEqual({ from: 1.85, to: 2.03 });
  // In the FOG_EXP2 branch, after three's own factor and before the mix; no uniform of its own.
  expect(t.indexOf(tail)).toBeGreaterThan(t.indexOf(exp2));
  expect(t.indexOf(tail)).toBeLessThan(t.indexOf('#else'));
  expect(t).not.toMatch(/uniform/);
  /** The fog factor as the patch works it out, at `depth` m under the fog that hides all `fogFar` m out. */
  const smooth = (a: number, b: number, x: number): number => {
    const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  const factor = (fogFar: number, depth: number): number => {
    const d = fogDensity(fogFar), f = 1 - Math.exp(-((d * depth) ** 2));
    return f + (1 - f) * smooth(FOG_TAIL.from, FOG_TAIL.to, d * depth);
  };
  // Every second of the cycle, in every phase: whole at the far plane, with room to spare for float rounding.
  let least = Infinity;
  for (const phase of ['day', 'dusk', 'night', 'dawn'] as Phase[]) {
    for (let s = 0; s <= PHASE_LENGTH[phase]; s += 1) {
      const { fogFar } = skyAt({ day: 2, phase, t: s });
      const far = viewFar(fogFar);
      least = Math.min(least, fogDensity(fogFar) * far);
      expect(factor(fogFar, far), `${phase} ${s}`).toBe(1);
    }
  }
  expect(least).toBeGreaterThan(FOG_TAIL.to + 0.005); // 2.0386 at night: 0.0086 over the tail's end
  expect(least).toBeCloseTo(2.0386, 4);
  // At night (fogFar 25, far plane 35 m): the tail starts at 31.76 m and is whole by 34.85 m, and leaves the 25 m fog alone.
  const night = CONFIG.FOG_NIGHT, dn = fogDensity(night);
  expect(FOG_TAIL.from / dn).toBeCloseTo(31.76, 2);
  expect(FOG_TAIL.to / dn).toBeCloseTo(34.85, 2);
  expect(factor(night, 25)).toBe(1 - Math.exp(-((dn * 25) ** 2)));
  expect(factor(night, 31.7)).toBe(1 - Math.exp(-((dn * 31.7) ** 2)));
  // What is left of a thing fades smoothly to none: 3.3 % at 31.76 m, under half that by 33.3 m, 0.4 % at 34 m.
  const left = (m: number): number => 1 - factor(night, m);
  expect(left(31.76)).toBeCloseTo(0.0326, 3);
  expect(left(33.3)).toBeLessThan(left(31.76) / 2);
  expect(left(34)).toBeLessThan(0.005);
  for (let m = 31; m < 35; m += 0.1) expect(left(m + 0.1), `${m.toFixed(1)} m`).toBeLessThanOrEqual(left(m));
});

test('installing twice changes nothing; a set with one chunk altered is left wholly alone', () => {
  const chunks = { ...SHIPPED };
  expect(installFogFirst(chunks)).toBe('patched');
  expect(chunks.tonemapping_fragment).toBe(FOG_FIRST_TONEMAPPING);
  expect(chunks.fog_fragment).toBe(FOG_FIRST_FOG);
  expect(chunks.fog_vertex).toContain('vAirRay = mvPosition.xyz * mat3( viewMatrix )');
  expect(chunks.fog_pars_vertex).toContain('varying vec3 vAirRay;');
  expect(chunks.fog_pars_fragment).toContain('varying vec3 vAirRay;');
  expect(chunks.fog_pars_fragment).toContain(TWILIGHT_GLSL);
  expect(chunks.tonemapping_fragment).toContain('daylightAir( fogLinear, normalize( vAirRay ).y, dayAir )');
  expect(chunks.tonemapping_fragment).toContain('twilightAir( fogLinear, normalize( vAirRay ), airStrength )');
  const first = { ...chunks };
  expect(installFogFirst(chunks)).toBe('already');
  expect(chunks).toEqual(first);
  for (const key of Object.keys(SHIPPED) as (keyof typeof SHIPPED)[]) {
    for (const changed of [chunks[key], SHIPPED[key] + '\n// another patch']) {
      const odd = { ...SHIPPED, [key]: changed }, before = { ...odd };
      expect(installFogFirst(odd)).toBe('left');
      expect(odd).toEqual(before);
    }
  }
});

test('every three material that fogs declares the fog and tone-maps, then encodes, then fogs (so the patch reaches it)', () => {
  let fogged = 0;
  for (const [name, shader] of Object.entries(THREE.ShaderLib)) {
    const f = shader.fragmentShader;
    const at = (chunk: string): number => f.indexOf(`#include <${chunk}>`);
    if (at('fog_fragment') < 0) continue;
    fogged++;
    expect(at('fog_pars_fragment'), name).toBeGreaterThan(-1);
    expect(at('fog_pars_fragment'), name).toBeLessThan(f.indexOf('void main'));
    expect(at('tonemapping_fragment'), name).toBeGreaterThan(-1);
    expect(at('tonemapping_fragment'), name).toBeLessThan(at('colorspace_fragment'));
    expect(at('colorspace_fragment'), name).toBeLessThan(at('fog_fragment'));
  }
  expect(fogged).toBeGreaterThanOrEqual(10); // basic, lambert, phong, standard, physical, toon, matcap, points, dashed, sprite, shadow
});

/** The fog colour (display hex) and the exposure at five moments of look C. */
const MOMENTS = [
  { fog: 0xb4c2cc, e: 0.78 }, { fog: 0xc08a70, e: 1.0 }, { fog: 0x7a3434, e: 1.15 }, { fog: 0x2c2238, e: 1.35 }, { fog: 0x0c1424, e: 1.6 },
];
const linearOf = (hex: number): number[] => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((c) => srgbDecode(c / 255));
const mix = (a: readonly number[], b: readonly number[], f: number): number[] => a.map((x, i) => x * (1 - f) + b[i] * f);
const encode = (c: readonly number[]): number[] => c.map(srgbEncode);

/** On the canvas (Low): three hands the fog colour over encoded; the patch decodes it, mixes, tone-maps; then the encode. */
function canvas(L: readonly number[], F: readonly number[], f: number, e: number): number[] {
  const handed = encode(F); // refreshFogUniforms, for the canvas's output space
  const fogLinear = handed.map(srgbDecode); // linearToOutputTexel is the encode here, so the branch decodes
  return encode(acesFilmic(mix(L, fogLinear, f), e, []));
}
/** In the scene target (Medium and up): linear in, mixed, no tone mapping in the material; then OutputPass. */
function target(L: readonly number[], F: readonly number[], f: number, e: number): number[] {
  const inTarget = mix(L, F, f); // linearToOutputTexel is the identity: no decode, no tone mapping, no encode
  return encode(acesFilmic(inTarget, e, [])); // OutputPass: the renderer's tone mapping and exposure, then the encode
}
/** three's own order on the canvas, before the patch: tone map, encode, then mix with the encoded fog colour. */
function stockCanvas(L: readonly number[], F: readonly number[], f: number, e: number): number[] {
  return mix(encode(acesFilmic(L, e, [])), encode(F), f);
}
/** The scene target as Task 2 left it (fogParity: mixed in display space, decoded), then OutputPass's ACES: doing nothing. */
function parityTarget(L: readonly number[], F: readonly number[], f: number, e: number): number[] {
  return encode(acesFilmic(mix(encode(L), encode(F), f).map(srgbDecode), e, []));
}

/** The largest channel gap between the two routes over L 0.002..2 (grey and two hues), f 0..1 and the five moments. */
function worstGap(canvasOf: typeof canvas): number {
  let worst = 0;
  for (const { fog, e } of MOMENTS) {
    const F = linearOf(fog);
    for (const g of [0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2]) {
      for (const L of [[g, g, g], [g, g * 0.6, g * 0.3], [g * 0.2, g * 0.5, g]]) {
        for (let f = 0; f <= 1.0001; f += 0.05) {
          const a = canvasOf(L, F, f, e), b = target(L, F, f, e);
          for (let i = 0; i < 3; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
        }
      }
    }
  }
  return worst;
}

test('with the twin: the canvas\'s arithmetic equals the scene target\'s, at every colour, fog amount and exposure', () => {
  // The scene target's sum, pinned at one point of the night (its fog and exposure, a warm dark, two thirds fogged), so
  // a change to the mix, the tone mapping or the encode shows here, not only as the two routes moving together.
  const night = MOMENTS[4], warmDark = [0.02, 0.012, 0.006];
  expect(night).toEqual({ fog: 0x0c1424, e: 1.6 });
  target(warmDark, linearOf(night.fog), 0.66, night.e).forEach((c, i) => expect(c).toBeCloseTo([0.0556016, 0.0520740, 0.0852054][i], 6));
  // As three runs it: the colour encoded in JS (exponent 0.41666) and decoded in GLSL (2.4) is not quite itself again,
  // by under 1e-5 of display range (a four-hundredth of an 8-bit step). That is all that parts the routes.
  expect(worstGap(canvas)).toBeLessThan(2e-5);
});

test('the test has teeth: three\'s stock order parts from the scene target in the night\'s darks', () => {
  const night = MOMENTS[4], F = linearOf(night.fog), L = [0.02, 0.02, 0.02];
  // Against fog first's target (what Medium and up draw now), and against Task 2's target under ACES (doing nothing).
  expect(Math.abs(luma(stockCanvas(L, F, 0.66, night.e)) - luma(target(L, F, 0.66, night.e)))).toBeGreaterThan(0.02);
  expect(Math.abs(luma(stockCanvas(L, F, 0.66, night.e)) - luma(parityTarget(L, F, 0.66, night.e)))).toBeGreaterThan(0.03);
  expect(worstGap(stockCanvas)).toBeGreaterThan(0.05);
});
