// The Husk's glow, as numbers: the crack, wrap and halo as shares of the core, and a model of the core's own pixel through
// fog and tone mapping on both ways a frame reaches the screen. Pure (tone.ts's twins, no three, no DOM). Task 5's shaders
// take their constants from here and its tests read their text against glowShare and haloA; Task 8 tunes CORE_I with it.

import { acesFilmic, srgbEncode } from '../../gfx/tone';
import { CORE_R } from './frame';

export type Rgb = [number, number, number];
/** The glow of one material, [near, fall (m), wrap, floor], by name. */
export type GlowTerms = Readonly<{ near: number; fall: number; wrap: number; floor: number }>;
/** Fog first's tail, in units of density × metres (FOG_TAIL, stage 1b Task 8). */
export type FogTail = Readonly<{ from: number; to: number }>;

/**
 * The core's radiance at the pulse's peak, as CORE_COLOR × CORE_I (H5, C4; Task 8): today's core emissive (render/husk.ts,
 * 1.3 since stage 1b Task 8), never above it, and the disc rule holds there on both routes at 10 m and 20 m on the night.
 */
export const CORE_I = 1.3;
/** The stone's glow, as shares of the core's radiance: look C's sGlow [2.4, 0.26, 2.0, 0.01] over its core's 2.8 (H4); fall is metres. */
export const CRACK = { near: 0.857, fall: 0.26, wrap: 0.714, floor: 0.0036 } as const;
/** The root's: look C's rGlow [0, 0.1, 0.8, 0]: no crack light, the core's wrap only. */
export const ROOT = { fall: 0.1, wrap: 0.286 } as const;
/**
 * The halo: the mockup's uI 0.16 and card half-size 0.6; with Glow off it is noGlow times as strong (H6).
 * hole: the hole over the core's disc, in the card's r (uv · 2 − 1): CORE_R / size = 0.125. The halo's weight is
 * × smoothstep(hole, 1.3 · hole, r), written into Task 5's halo shader as constants.
 */
export const HALO = { i: 0.16, size: 0.6, noGlow: 1.5, hole: 0.125 } as const;
/** Rings the core's disc is sampled in. */
export const DISC_N = 16;

/**
 * How a frame reaches the screen (finish.ts, finishPlan.ts):
 * - 'composed' (finishPlan's 'passes', Medium and up): the scene is drawn linear into a half-float target, the halo adds there,
 *   and OutputPass tone-maps the sum once;
 * - 'direct' (Low, and any device without half-float targets): each material tone-maps and encodes its own pixel, and the
 *   halo's additive blend adds on screen, clipped at 1.
 * (finishPlan.ts has its own `Route`, 'direct' | 'passes'. This one is named for what the halo does, so never import both unaliased.)
 */
export type Route = 'composed' | 'direct';

// Scratch for the tone mapping and the ring samples, made once: nothing below makes an array.
const SCRATCH: Rgb = [0, 0, 0], MAPPED: Rgb = [0, 0, 0], HALO_MAPPED: Rgb = [0, 0, 0], RING: Rgb = [0, 0, 0];

// ---- per call
/**
 * The materials' uGlow, as shares of the core (H4): [near, fall (m), wrap, floor]; `simple` (Detail distance near) drops the wrap.
 */
export function stoneGlow(simple: boolean, out: number[]): number[] {
  out[0] = CRACK.near;
  out[1] = CRACK.fall;
  out[2] = simple ? 0 : CRACK.wrap;
  out[3] = CRACK.floor;
  return out;
}

/** The root's uGlow: no crack, no floor; the wrap is dropped on `simple` as the stone's is. */
export function rootGlow(simple: boolean, out: number[]): number[] {
  out[0] = 0;
  out[1] = ROOT.fall;
  out[2] = simple ? 0 : ROOT.wrap;
  out[3] = 0;
  return out;
}

/**
 * The stone's summed glow at one pixel, as a share of the core's own: min(1, crack + wrap + floor), each term already weighted:
 * crack = mask · near · e^(−hd / fall), wrap = wrap · e^(−hd / 0.1) · facing, floor = mask · floor (H4).
 * Task 5's shader clamps its sum the same way: `clamp( hg + hw, 0.0, 1.0 )`.
 */
export function glowShare(crack: number, wrap: number, floor: number): number {
  return Math.min(1, Math.max(0, crack + wrap + floor));
}

/** The unclamped sum's peak over hd ≥ CORE_R, with mask and facing 1: at hd = CORE_R, as every term falls with hd. */
export function glowPeak(g: GlowTerms): number {
  return g.near * Math.exp(-CORE_R / g.fall) + g.floor + g.wrap * Math.exp(-CORE_R / 0.1);
}

/** What three's FogExp2 leaves of a thing `metres` out, times fog first's tail when one is given (stage 1b Task 8). */
export function fogLeft(metres: number, density: number, tail: FogTail | null): number {
  const x = density * metres;
  let left = Math.exp(-x * x);
  if (tail !== null) left *= 1 - smooth(tail.from, tail.to, x);
  return left;
}

/** GLSL's smoothstep. */
function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * One pixel on screen (display sRGB 0..1): the core at radiance `core`, with the halo's radiance `halo` over it (both in units
 * of `colour`, linear), `left` of each through the fog (`fog` is linear too).
 * - composed: srgbEncode(acesFilmic(colour · (core + halo) · left + fog · (1 − left), exposure));
 * - direct: min(1, srgbEncode(acesFilmic(colour · core · left + fog · (1 − left))) + srgbEncode(acesFilmic(colour · halo · left))).
 */
export function pixelOnScreen(route: Route, core: number, halo: number, left: number, colour: Readonly<Rgb>, fog: Readonly<Rgb>, exposure: number, out: Rgb): Rgb {
  const gone = 1 - left;
  if (route === 'composed') {
    for (let c = 0; c < 3; c++) SCRATCH[c] = colour[c] * (core + halo) * left + fog[c] * gone;
    acesFilmic(SCRATCH, exposure, MAPPED);
    for (let c = 0; c < 3; c++) out[c] = srgbEncode(MAPPED[c]);
    return out;
  }
  for (let c = 0; c < 3; c++) SCRATCH[c] = colour[c] * core * left + fog[c] * gone;
  acesFilmic(SCRATCH, exposure, MAPPED);
  for (let c = 0; c < 3; c++) SCRATCH[c] = colour[c] * halo * left;
  acesFilmic(SCRATCH, exposure, HALO_MAPPED);
  for (let c = 0; c < 3; c++) out[c] = Math.min(1, srgbEncode(MAPPED[c]) + srgbEncode(HALO_MAPPED[c]));
  return out;
}

/** The halo's weight at card radius r (1 is the card's edge): the twin of Task 5's halo, exp(−r² · 6) · (1 − smoothstep(0.55, 1, r²)) · the hole. */
export function haloA(r: number): number {
  const r2 = r * r;
  return Math.exp(-r2 * 6) * (1 - smooth(0.55, 1, r2)) * smooth(HALO.hole, 1.3 * HALO.hole, r);
}

/**
 * How far the halo's hole is stretched for a core whose view-space centre is (x, y, z), z < 0 ahead of the eye: d / −z, 1 on
 * the view axis (Task 5's halo vertex, its twin). The card faces the image plane, and off the axis the core's sphere projects
 * as an ellipse stretched outward by 1 / cos θ = d / −z, so the hole is HALO.hole times this. haloA is the weight on the axis.
 * The halo's fog reads the same −z: three's FogExp2 is by view depth, not distance, so it is fogLeft(−z, …), as the core's.
 */
export function holeStretch(x: number, y: number, z: number): number {
  return Math.sqrt(x * x + y * y + z * z) / Math.max(-z, 1e-3);
}

/** The core's centre pixel: pixelOnScreen(route, radiance, halo · haloA(0), …). The hole leaves it the core's alone. */
export function coreOnScreen(route: Route, radiance: number, halo: number, left: number, colour: Readonly<Rgb>, fog: Readonly<Rgb>, exposure: number, out: Rgb): Rgb {
  return pixelOnScreen(route, radiance, halo * haloA(0), left, colour, fog, exposure, out);
}

/**
 * The core's disc on screen, averaged (C4's green rule), from `metres` out.
 * - Over the disc, the sphere's shading mix(0.5, 1, f²) is uniform in [0.5, 1] by area. DISC_N rings sample it, each ring a pixel of
 *   pixelOnScreen with the halo's weight at that ring's card radius: ρ · CORE_R · (m − min(0.4, m / 2)) / (m · HALO.size).
 * - Allocates nothing a call: the rings use one module scratch, made once, and the mean goes into out.
 */
export function coreDisc(route: Route, radiance: number, halo: number, metres: number, left: number, colour: Readonly<Rgb>, fog: Readonly<Rgb>, exposure: number, out: Rgb): Rgb {
  const reach = CORE_R * (metres - Math.min(0.4, metres / 2)) / (metres * HALO.size);
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < DISC_N; i++) {
    const f2 = (i + 0.5) / DISC_N;
    // The ring at f² has screen radius ρ = sqrt(1 − f²), and the shading 0.5 + 0.5 f².
    const rho = Math.sqrt(1 - f2);
    pixelOnScreen(route, radiance * (0.5 + 0.5 * f2), halo * haloA(rho * reach), left, colour, fog, exposure, RING);
    r += RING[0];
    g += RING[1];
    b += RING[2];
  }
  out[0] = r / DISC_N;
  out[1] = g / DISC_N;
  out[2] = b / DISC_N;
  return out;
}
// ---- end of per call
