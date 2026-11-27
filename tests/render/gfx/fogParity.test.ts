import * as THREE from 'three';
import { expect, test } from 'vitest';
import { DISPLAY_FOG_MIX, PLAIN_FOG_MIX, fogParityChunk, installFogParity } from '../../../src/render/gfx/fogParity';

/** three's own fog_fragment, as shipped: nothing in this file installs the patch on three's ShaderChunk. */
const SHIPPED = THREE.ShaderChunk.fog_fragment;

const count = (text: string, part: string): number => text.split(part).length - 1;

test('three 0.187\'s fog chunk mixes in one line, the one the patch replaces', () => {
  expect(count(SHIPPED, PLAIN_FOG_MIX)).toBe(1);
});

test('patched: the plain mix for output to the canvas (sRGB), the display-space mix for linear output', () => {
  const patched = fogParityChunk(SHIPPED);
  expect(patched.replace(DISPLAY_FOG_MIX, PLAIN_FOG_MIX)).toBe(SHIPPED); // only the mix changed: the fog factor is three's
  // Linear output (a render target): linearToOutputTexel is the identity, and the mix is the canvas's, decoded.
  const [, linear, display] = /if \( linearToOutputTexel\( vec4\( 0\.5 \) \)\.r == 0\.5 \) \{([\s\S]*?)\} else \{([\s\S]*?)\}/.exec(patched) ?? [];
  expect(linear).toContain(
    'gl_FragColor.rgb = sRGBTransferEOTF( vec4( mix( sRGBTransferOETF( gl_FragColor ).rgb, sRGBTransferOETF( vec4( fogColor, 1.0 ) ).rgb, fogFactor ), 1.0 ) ).rgb;',
  );
  // sRGB output (the canvas): three's own mix, untouched.
  expect(display.trim()).toBe(PLAIN_FOG_MIX);
});

/** three's sRGB transfer functions (colorspace_pars_fragment), one channel. */
const oetf = (x: number): number => (x <= 0.0031308 ? x * 12.92 : x ** 0.41666 * 1.055 - 0.055);
const eotf = (x: number): number => (x <= 0.04045 ? x * 0.0773993808 : (x * 0.9478672986 + 0.0521327014) ** 2.4);

test('the branch: only linear output takes the display-space mix, and OutputPass\'s encode gives back the canvas\'s mix', () => {
  expect(oetf(0.5)).not.toBeCloseTo(0.5, 2); // sRGB output: linearToOutputTexel(0.5) is about 0.735, so the plain mix
  for (const c of [0, 0.002, 0.02, 0.1, 0.3, 0.7, 1]) {
    for (const fog of [0.05, 0.4, 0.9]) {
      for (const f of [0, 0.25, 0.5, 0.9, 1]) {
        const canvas = oetf(c) + (oetf(fog) - oetf(c)) * f;
        const target = eotf(oetf(c) + (oetf(fog) - oetf(c)) * f); // the patched mix, linear in the scene target
        expect(oetf(target)).toBeCloseTo(canvas, 3);
      }
    }
  }
});

test('installing twice is harmless, and a chunk without three 0.187\'s mix is left as it is', () => {
  const chunks = { fog_fragment: SHIPPED };
  installFogParity(chunks);
  const once = chunks.fog_fragment;
  expect(once).not.toBe(SHIPPED);
  installFogParity(chunks);
  expect(chunks.fog_fragment).toBe(once);
  expect(count(once, DISPLAY_FOG_MIX)).toBe(1);
  expect(fogParityChunk('gl_FragColor.rgb = fogColor;')).toBe('gl_FragColor.rgb = fogColor;');
});
