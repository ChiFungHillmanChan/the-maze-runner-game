import { CONFIG } from '../../config';
import type { TimePoint } from '../../core/clock';
import type { Sky } from '../sky';
import type { Route } from './finishPlan';

// When the light from the sky is baked again (pure: no three, no DOM), for gfx/envLight. The sky is baked into an
// environment map, live where a bake is cheap, or held where it is not: two maps baked once, at the start, a day's and
// a night's, each scaled to the sky's brightness (gfx/skyLight). Live, a bake is due once the sky has moved enough to
// show, and not more often than every ENV_MIN_GAP_MS unless it jumped. Off, on a device that cannot draw into
// half-float targets, nothing is baked and the hemisphere light carries the sky's share. Nothing here reads a clock:
// the time since the last bake comes in.

/** A timed bake this long or less (in ms, to the end of the graphics chip's work) runs live; a dearer one is held. */
export const ENV_LIVE_MS = 8;
/**
 * A timed bake under this (ms) is not trusted, so the run holds (R5-15): no bake of six cube faces and their blur takes
 * so little, so the read synced nothing and the clock saw only the calls.
 */
export const ENV_TRUST_MS = 0.5;
/** The least time between two live bakes for a small move, in ms. */
export const ENV_MIN_GAP_MS = 4000;
/** The thresholds a move is measured in: degrees of the light's direction, and the night amount or a sun colour channel. */
export const ENV_SUN_DEG = 3;
export const ENV_LEVEL = 0.04;
/** A move of this many thresholds is a jump (a debug time key, sleeping to dawn, the ending's light): baked at once. */
export const ENV_JUMP = 4;
/**
 * Held and off work out the sky's light (gfx/skyLight, 256 directions) again once this many ms of the clock the sky
 * hook passes (real time) are out, and at once on a jump (R5-13). Over a day of 60 Hz frames, 47 in 49,500 are then
 * more than 5 % off, all in dawn's first seconds and at dusk's end, where the Sky's 8-bit fog colour steps up to 5.7 %
 * of the light a frame; the worst, 11 %, is 0.11 % of all the light (the sun's and the ambient's with it).
 */
export const SKY_LIGHT_MS = 100;

/** The moments the held maps are baked at: noon, and the middle of the night. */
export const HELD_DAY: TimePoint = { day: 1, phase: 'day', t: CONFIG.DAY / 2 };
export const HELD_NIGHT: TimePoint = { day: 1, phase: 'night', t: CONFIG.NIGHT / 2 };

/**
 * The hemisphere light's intensity, off, for each unit of the sky's light that held would give (its intensity times
 * skyLight of the sky its map is of: sky.env × skyLight(sky)). Set on the M5 with ?env=off, so Low's afternoon and dusk
 * views come within 5 % of Low held's (R5-10): at 7, base-afternoon +0.2 %, corridor-afternoon -0.3 %, base-dusk
 * -0.5 %, corridor-dusk -3.5 % (3.2 left the corridor 27 % dark).
 */
export const ENV_HEMI = 7;

/**
 * 'live': baked again as the sky moves. 'held': the day map or the night map, baked once, scaled to the sky. 'off': no
 * environment at all (no half-float targets, R5-10, or the dev server's ?env=off); the hemisphere light carries it.
 */
export type EnvMode = 'live' | 'held' | 'off';

/**
 * The mode for a timed bake of `bakeMs` on `route`: held on the direct route (Low, and every device without half-float
 * targets, R5-3), so a weak machine never bakes in play; otherwise live when the bake took ENV_TRUST_MS to ENV_LIVE_MS.
 * Every doubt holds (R5-15): no route given is the direct one, and a time too short to trust, or none (NaN), is held.
 */
export function envMode(bakeMs: number, route: Route = 'direct'): EnvMode {
  return route === 'passes' && bakeMs >= ENV_TRUST_MS && bakeMs <= ENV_LIVE_MS ? 'live' : 'held';
}

/** What a bake is of: the light's direction (a unit vector), the night amount, and the sun's colour, each channel 0..1. */
export interface EnvKey {
  x: number;
  y: number;
  z: number;
  night: number;
  r: number;
  g: number;
  b: number;
}

/** `sky`'s key, written into `out` (no allocation), which comes back. */
export function envKey(sky: Sky, out: EnvKey): EnvKey {
  out.x = sky.sunDir.x;
  out.y = sky.sunDir.y;
  out.z = sky.sunDir.z;
  out.night = sky.night;
  out.r = ((sky.sunColor >> 16) & 255) / 255;
  out.g = ((sky.sunColor >> 8) & 255) / 255;
  out.b = (sky.sunColor & 255) / 255;
  return out;
}

const DEG = 180 / Math.PI;

/**
 * How far the sky has moved, in thresholds: 1 is enough to show. The largest of the angle between the two directions
 * over ENV_SUN_DEG, and the night's difference and each sun colour channel's over ENV_LEVEL.
 */
export function envMoved(last: EnvKey, now: EnvKey): number {
  return moved(last, now.x, now.y, now.z, now.night, now.r, now.g, now.b);
}

/** envMoved from `last` to `sky`'s key, read off the Sky with no key written (R5-13: held and off write none a frame). */
export function envMovedSince(last: EnvKey, sky: Sky): number {
  const c = sky.sunColor, d = sky.sunDir;
  return moved(last, d.x, d.y, d.z, sky.night, ((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255);
}

function moved(last: EnvKey, x: number, y: number, z: number, night: number, r: number, g: number, b: number): number {
  // The angle as atan2(|a × b|, a · b): exact for small angles and at the far side alike.
  const cx = last.y * z - last.z * y, cy = last.z * x - last.x * z, cz = last.x * y - last.y * x;
  const dot = last.x * x + last.y * y + last.z * z;
  const degrees = Math.atan2(Math.hypot(cx, cy, cz), dot) * DEG;
  return Math.max(
    degrees / ENV_SUN_DEG,
    Math.abs(night - last.night) / ENV_LEVEL,
    Math.abs(r - last.r) / ENV_LEVEL,
    Math.abs(g - last.g) / ENV_LEVEL,
    Math.abs(b - last.b) / ENV_LEVEL,
  );
}

/** Whether a live bake is due, `sinceMs` after the last: a jump at once, a move enough to show once the gap is out. */
export function envDue(last: EnvKey, now: EnvKey, sinceMs: number): boolean {
  const moved = envMoved(last, now);
  return moved >= ENV_JUMP || (moved >= 1 && sinceMs >= ENV_MIN_GAP_MS);
}

/**
 * The held map for `sky`: the day's by the sun, the night's by the moon. The swap falls on the sun and moon hand-over;
 * each map is scaled to the sky's light (heldIntensity), so the light does not jump there.
 */
export function heldMap(sky: Sky): 'day' | 'night' {
  return sky.isMoon ? 'night' : 'day';
}

/**
 * Held's intensity: the Sky's env, times the sky's light now over the light of the sky the held map is of (`bakedFrom`,
 * skyLight of each), so the map gives about what a map of `sky` would (R5-8). Its light, intensity × bakedFrom, is
 * env × skyLight(sky) whichever map is held: no jump at the swap.
 */
export function heldIntensity(env: number, light: number, bakedFrom: number): number {
  return bakedFrom > 0 ? (env * light) / bakedFrom : 0;
}

/** The dev server's ?env=live|held|off: the mode forced for the run, or undefined to let the run decide. */
export function envForced(search: string): EnvMode | undefined {
  const v = new URLSearchParams(search).get('env');
  return v === 'live' || v === 'held' || v === 'off' ? v : undefined;
}
