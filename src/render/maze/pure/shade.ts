import { CONFIG } from '../../../config';
import type { Sky } from '../../sky';

// The canyon's light, from the Sky: how much sky reaches down between 30 m walls, and the warm and cool balance, as
// pure functions of the Sky value and the place. Nothing here keeps a frame's state (story rule 1) or reads the clock or
// an exposure (story rule 2). Pure: no three, no DOM, no clock and no random. Every `out` is written and returned, and no function a frame calls makes an array or an object.

/** Linear light, 0..1 a channel (as three's Color holds it). */
export type Rgb = [number, number, number];

export interface Shade {
  /** The least of the stone's light the shader lets through in the deep shade, 0..1. */
  visMin: number;
  /** The light the ground and the opposite wall throw back into a corridor. */
  bounce: Rgb;
  /** How much the stone shines wet, 0..1. */
  wet: number;
  /** The mist's density a metre, and how high it hangs (its scale height, metres). */
  mist: number;
  mistHeight: number;
  mistColor: Rgb;
  /** The drifting sheets' strength, 0..1, and their colour. */
  sheets: number;
  sheetColor: Rgb;
}

/** An sRGB channel (0..1) in linear light, as three's Color.setHex makes it. */
const linear = (c: number): number => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));
/** One channel of a 0xRRGGBB (`shift` 16, 8 or 0) in linear light: a number, so the per-frame paths make no array. */
const lin8 = (hex: number, shift: number): number => linear(((hex >> shift) & 255) / 255);
/** A colour in linear light, made new: for constants built once at load, never for a per-frame path. */
const linearHex = (hex: number): Rgb => [lin8(hex, 16), lin8(hex, 8), lin8(hex, 0)];
/** The luminance of a linear colour. */
const luma = (c: readonly number[]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
/** `u` held in 0..1; NaN is 0. */
const clamp01 = (u: number): number => (u > 0 ? (u < 1 ? u : 1) : 0);
const mix = (a: number, b: number, u: number): number => a * (1 - u) + b * u;

const anchor = (visMin: number, bounce: number, wet: number, mist: number, mistHeight: number, mistColor: number, sheets: number, sheetColor: number): Readonly<Shade> =>
  Object.freeze({
    visMin, bounce: Object.freeze(linearHex(bounce)) as Rgb, wet, mist, mistHeight, mistColor: Object.freeze(linearHex(mistColor)) as Rgb, sheets,
    sheetColor: Object.freeze(linearHex(sheetColor)) as Rgb,
  });

/**
 * The afternoon's bounce: the mockup's 0x5c5a56 at 2.7 times in linear light, calibrated on the composed corridor (stage 3
 * Task 11). The mockup lit its canyon with a 1.1 hemisphere and a 0.6 environment; the game's afternoon Sky gives far less,
 * and the bounce is the canyon's own light that makes the difference up. At 2.7 the corridor view on High measures a mean
 * luma of 0.143 to 0.146 against the mockup's 0.156 (p50 0.141 to 0.143 against 0.145), the wall in deep shade 0.113 to
 * 0.117 against 0.117, and no part of the frame more than 8 % brighter than the mockup's. visMin stays the mockup's 0.3: a
 * higher floor moves light from the bounce to the Sky's weaker term, and the walls darken.
 */
export const DAY_BOUNCE = 0x928f89;

/** The three anchors are the mockup's `PH`: an afternoon, a dusk and a night (the afternoon's bounce calibrated, above). */
export const SHADE_DAY: Readonly<Shade> = anchor(0.3, DAY_BOUNCE, 0, 0, 3, 0xb4c2cc, 0, 0xb4c2cc);
export const SHADE_LOW: Readonly<Shade> = anchor(0.22, 0x1c1c2a, 0.35, 0.22, 0.8, 0x4a5068, 0.4, 0x4a5068);
export const SHADE_NIGHT: Readonly<Shade> = anchor(0.35, 0x06080e, 0.6, 0.025, 1.8, 0x121c2e, 0.18, 0x1c2638);

const LOW_FROM = 8, LOW_TO = 30;

/**
 * How low the sun is: 1 with it 8° up or lower, 0 at 30° or higher, smooth between. Under the moon, and for a Sky with no
 * light direction, 0.
 */
export function lowSun(sky: Sky): number {
  if (sky.isMoon) return 0;
  const { x, y, z } = sky.sunDir;
  const len = Math.sqrt(x * x + y * y + z * z);
  if (!(len > 0) || len === Infinity) return 0;
  const deg = (Math.asin(Math.max(-1, Math.min(1, y / len))) * 180) / Math.PI;
  const u = clamp01((LOW_TO - deg) / (LOW_TO - LOW_FROM));
  return u * u * (3 - 2 * u);
}

function mixRgb(a: Rgb, b: Rgb, u: number, out: Rgb): void {
  out[0] = mix(a[0], b[0], u); out[1] = mix(a[1], b[1], u); out[2] = mix(a[2], b[2], u);
}

/** The shade at this Sky, written into `out`: mix(mix(DAY, LOW, lowSun), NIGHT, sky.night), field by field. */
export function shadeOf(sky: Sky, out: Shade): Shade {
  const low = lowSun(sky), night = clamp01(sky.night);
  const D = SHADE_DAY, L = SHADE_LOW, N = SHADE_NIGHT;
  out.visMin = mix(mix(D.visMin, L.visMin, low), N.visMin, night);
  out.wet = mix(mix(D.wet, L.wet, low), N.wet, night);
  out.mist = mix(mix(D.mist, L.mist, low), N.mist, night);
  out.mistHeight = mix(mix(D.mistHeight, L.mistHeight, low), N.mistHeight, night);
  out.sheets = mix(mix(D.sheets, L.sheets, low), N.sheets, night);
  for (let c = 0; c < 3; c++) {
    out.bounce[c] = mix(mix(D.bounce[c], L.bounce[c], low), N.bounce[c], night);
    out.mistColor[c] = mix(mix(D.mistColor[c], L.mistColor[c], low), N.mistColor[c], night);
    out.sheetColor[c] = mix(mix(D.sheetColor[c], L.sheetColor[c], low), N.sheetColor[c], night);
  }
  return out;
}

/**
 * The share of the stone's colour the mist takes (0..1): the mist sum of the stone shader's fragment. The density falls off
 * with height as exp(-y / height); the share is 1 - exp(-density · dist · mean), the mean being the fall-off averaged along
 * the sight line from the eye (`eyeY`) to the stone (`y`), `dist` metres off.
 */
export function mistShare(density: number, height: number, eyeY: number, y: number, dist: number): number {
  if (!(density > 0) || !(dist > 0)) return 0;
  const hf = Math.max(height, 0.05);
  const ec = Math.exp(-eyeY / hf), ep = Math.exp(-y / hf), dy = y - eyeY;
  const mean = Math.abs(dy) < 0.02 ? ec : ((ec - ep) * hf) / dy;
  const share = 1 - Math.exp(-density * dist * mean);
  return share > 0 ? (share < 1 ? share : 1) : 0;
}

/** How much of a zone's own colour the grey stone takes (M11 as amended): a cast, not a paint. */
export const STONE_CAST = 0.4;
/**
 * The tinted stone's brightness against the untinted: the least gain, to two places, that keeps every zone's mean wall (the
 * wall set's mean colour times its tint) at 0.18 or more in linear luma. The cast moves hue only, so every zone is as bright.
 */
export const STONE_GAIN = 0.63;

/**
 * A zone's tint for the stone set's instance colour (M11, as amended in Task 7's review): grey stone with a partial cast of
 * the zone's colour. The colour, in linear light, is scaled to a luma of 1 (its hue and saturation kept, its brightness
 * dropped), mixed into white by STONE_CAST, and the whole scaled by STONE_GAIN: `g · mix(1, c / luma(c), s)`. A zone's
 * hue is exactly its colour's; its green, for Mossdeep, comes from the moss, not the stone. Black gives the grey at the
 * gain. Linear light, and a channel may pass 1.
 */
export function stoneTint(zoneColor: number, out: Rgb): Rgb {
  const r = lin8(zoneColor, 16), g = lin8(zoneColor, 8), b = lin8(zoneColor, 0);
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b, cast = l > 1e-6 ? STONE_CAST : 0, k = cast > 0 ? cast / l : 0;
  out[0] = STONE_GAIN * (1 - cast + k * r);
  out[1] = STONE_GAIN * (1 - cast + k * g);
  out[2] = STONE_GAIN * (1 - cast + k * b);
  return out;
}

/** At a low sun the corridors' fog turns to this hue, at this share of the Sky fog's luma. */
export const DUSK_FOG_LUMA = 0.55, SHADE_HUE = 0x3c3e58;
/** The metres over which the corridor's fog fades in at the Yard's edge and out at the outer wall. */
export const PLACE_BLEND = 12;

const HUE = linearHex(SHADE_HUE), HUE_LUMA = luma(HUE);

/** The Sky's fog turned by lowSun · (1 − night) to SHADE_HUE at DUSK_FOG_LUMA of the Sky fog's luma. */
export function corridorFog(sky: Sky, out: Rgb): Rgb {
  const hex = sky.fogColor;
  const r = lin8(hex, 16), g = lin8(hex, 8), b = lin8(hex, 0);
  const k = lowSun(sky) * (1 - clamp01(sky.night));
  const scale = (DUSK_FOG_LUMA * (0.2126 * r + 0.7152 * g + 0.0722 * b)) / HUE_LUMA;
  out[0] = mix(r, HUE[0] * scale, k); out[1] = mix(g, HUE[1] * scale, k); out[2] = mix(b, HUE[2] * scale, k);
  return out;
}

/** The Yard's edge (the square its cells make) and the outer wall, in metres from the middle, by the larger of |x| and |z|. */
const YARD_EDGE = ((CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1) * CONFIG.CELL) / 2;
const OUTER_WALL = (CONFIG.GRID * CONFIG.CELL) / 2;

/** 0 in the Yard and beyond the outer wall, 1 in the maze, ramping over PLACE_BLEND metres at each edge. */
export function placeShare(x: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;
  const m = Math.max(Math.abs(x), Math.abs(z));
  return Math.min(clamp01((m - YARD_EDGE) / PLACE_BLEND), clamp01((OUTER_WALL + PLACE_BLEND - m) / PLACE_BLEND));
}
