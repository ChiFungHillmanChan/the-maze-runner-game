import * as THREE from 'three';
import { expect, test } from 'vitest';
import {
  FOG_FIRST_FOG, FOG_FIRST_TONEMAPPING, STOCK_FOG, STOCK_TONEMAPPING, installFogFirst,
} from '../../../src/render/gfx/fogFirst';
import { acesFilmic, luma, srgbDecode, srgbEncode } from '../../../src/render/gfx/tone';

/** three's own chunks, as shipped: nothing in this file installs the patch on three's ShaderChunk. */
const SHIPPED = { tonemapping_fragment: THREE.ShaderChunk.tonemapping_fragment, fog_fragment: THREE.ShaderChunk.fog_fragment };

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

test('installing twice changes nothing; a set with one chunk altered is left wholly alone', () => {
  const chunks = { ...SHIPPED };
  expect(installFogFirst(chunks)).toBe('patched');
  expect(chunks).toEqual({ tonemapping_fragment: FOG_FIRST_TONEMAPPING, fog_fragment: FOG_FIRST_FOG });
  expect(installFogFirst(chunks)).toBe('already');
  expect(chunks).toEqual({ tonemapping_fragment: FOG_FIRST_TONEMAPPING, fog_fragment: FOG_FIRST_FOG });
  const odd = { tonemapping_fragment: SHIPPED.tonemapping_fragment, fog_fragment: `${SHIPPED.fog_fragment}\n// another patch` };
  expect(installFogFirst(odd)).toBe('left');
  expect(odd.tonemapping_fragment).toBe(SHIPPED.tonemapping_fragment);
  const half = { tonemapping_fragment: FOG_FIRST_TONEMAPPING, fog_fragment: SHIPPED.fog_fragment };
  expect(installFogFirst(half)).toBe('left');
  expect(half).toEqual({ tonemapping_fragment: FOG_FIRST_TONEMAPPING, fog_fragment: SHIPPED.fog_fragment });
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
  // The order alone: with the fog colour handed over exactly, the two routes are one sum.
  const exact = (L: readonly number[], F: readonly number[], f: number, e: number): number[] => encode(acesFilmic(mix(L, F, f), e, []));
  expect(worstGap(exact)).toBeLessThan(1e-9);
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
