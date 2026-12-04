import { CONFIG } from '../../config';
import { skyAt, type Sky } from '../sky';

// What the sky's graphics make of a Sky value (pure: no three, no DOM): the exponential fog's density, the haze that
// joins the sky dome to the fog, and the numbers the dome's shader takes. All of it is a function of the Sky alone, so a
// fixed moment of the day is a still sky, and nothing here reads a clock or a frame.

/**
 * The share of the light the fog lets through from `fogFar` m out (FogExp2, mixed in linear light): 5 % by day, and
 * through dusk, ember, gloam and dawn; 12 % at night (R8-3), where ACES's toe already hides what is far and dark, so the
 * night's fog leaves at 10 m and 20 m about what the old linear fog did (71 % and 26 %, against 75 % and 25 %).
 */
export const FOG_LEFT_AT_FAR = { day: 0.05, night: 0.12 } as const;
/** The night's share holds up to the night's fogFar, and the day's from gloam's (28 m) out; it blends straight between. */
export const NIGHT_FOG_TO = CONFIG.FOG_NIGHT;
export const DAY_FOG_FROM = 28;

/** The share of the light the fog lets through from `fogFar` m out: a function of fogFar alone, with no step. */
export function fogLeftAt(fogFar: number): number {
  const u = Math.min(1, Math.max(0, (fogFar - NIGHT_FOG_TO) / (DAY_FOG_FROM - NIGHT_FOG_TO)));
  return u === 0 ? FOG_LEFT_AT_FAR.night : u === 1 ? FOG_LEFT_AT_FAR.day : FOG_LEFT_AT_FAR.night + (FOG_LEFT_AT_FAR.day - FOG_LEFT_AT_FAR.night) * u;
}

/** FogExp2's density for fog that leaves fogLeftAt(fogFar) of a thing `fogFar` m out: exp(-(density × fogFar)²). */
export function fogDensity(fogFar: number): number {
  return Math.sqrt(-Math.log(fogLeftAt(fogFar))) / Math.max(1, fogFar);
}

const clamp01 = (u: number): number => Math.min(1, Math.max(0, u));

/**
 * How much of the sky low down is the fog's colour: 0 by day, 1 once the fog has come FAR_PLANE.blend m in from the
 * day's. The same blend as skyView's background (scene.ts, R17), so the far plane only ever cuts against the fog colour.
 */
export function hazeOf(fogFar: number): number {
  return clamp01((CONFIG.FOG_DAY - fogFar) / CONFIG.FAR_PLANE.blend);
}

const DEG = Math.PI / 180;
/** Below the horizon, and up to LOW_BAND (the sine of 4°), the sky is the fog's colour at every time of day. */
export const LOW_BAND = Math.sin(4 * DEG);
/** With full haze, the sky is the fog's colour up to 45° and none of it by 70° (sines of the view's height). */
export const HAZE_FULL = Math.sin(45 * DEG);
export const HAZE_GONE = Math.sin(70 * DEG);

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

/**
 * How much of the sky toward a view direction `y` high (its sine: 0 at the horizon, 1 straight up) is the fog's colour,
 * at `haze` (hazeOf). 1 at and below the horizon whatever the haze, so whatever the far plane cuts, it cuts against the
 * fog. The sky dome's shader runs the same sum (skyDome.ts).
 */
export function hazeMask(y: number, haze: number): number {
  return Math.max(1 - smoothstep(0, LOW_BAND, y), haze * (1 - smoothstep(HAZE_FULL, HAZE_GONE, y)));
}

/**
 * The mockup's night dome (look C): zenith, horizon, below the horizon and cloud colours, and its cloud cover. Here, with
 * the day dome's clouds (three's Sky), so the dome (skyDome) and its twin (skyLight) take the same numbers.
 */
export const NIGHT_TOP = 0x040a1c;
export const NIGHT_HORIZON = 0x121c34;
export const NIGHT_BELOW = 0x080a12;
export const NIGHT_CLOUD = 0x1a2236;
export const NIGHT_COVER = 0.25;
export const CLOUD_COVERAGE = 0.4;
export const CLOUD_DENSITY = 0.5;
/** The sky's linear colour is capped here: keeps the half-float scene target and bloom's mips finite (white either way). */
export const SKY_MAX = 64;

/** What the sky dome's shader takes: the Preetham sky's numbers, its scale, the clouds' time and the stars' strength. */
export interface SkyParams {
  turbidity: number;
  rayleigh: number;
  mieCoefficient: number;
  mieDirectionalG: number;
  /** The day sky's brightness: half of three's Sky, none of it in a night sky. */
  scale: number;
  /** The clouds' time: the light's angle along its arc, at the day's pace (CLOUD_SECONDS_PER_RADIAN). */
  cloudTime: number;
  /** The night dome's clouds' offset in its noise: round a circle once a whole cycle, so it never jumps (nightDrift). */
  nightDriftX: number;
  nightDriftY: number;
  /** How strong the stars are: the sky's night amount. */
  stars: number;
}

/** A clear sky (the sun this high or higher, in degrees) and a dusk sky (this low or lower), the Preetham numbers between. */
const CLEAR_FROM = 30;
const DUSKY_BELOW = 8;
const CLEAR = { turbidity: 4, rayleigh: 1.3, mieCoefficient: 0.004, mieDirectionalG: 0.8 } as const;
const DUSKY = { turbidity: 9, rayleigh: 3, mieCoefficient: 0.008, mieDirectionalG: 0.9 } as const;
/**
 * Sunset's held sun (render/sky heldSunset, beta 15c): clear air, so its disc reads on the horizon with a tight glow
 * and the low sky goes red, where the dusky numbers' halo filled half the frame (and High's bloom the rest).
 */
export const HELD_AIR = { turbidity: 2.5, rayleigh: 2.6, mieCoefficient: 0.0015, mieDirectionalG: 0.97 } as const;
/** The day's sun crosses 140° of its arc in CONFIG.DAY s: about 246 s a radian. The clouds drift at that pace. */
export const CLOUD_SECONDS_PER_RADIAN = 246;
/** The day sky at three's Sky's brightness times this. */
const DAY_SCALE = 0.5;

/** The night dome's clouds drift this many noise units a cloud second (a CLOUD_SECONDS_PER_RADIAN-th of a radian of arc). */
export const NIGHT_DRIFT = 0.01;

/** Degrees along the light's arc: 0 where it rises (+x), 180 where it sets, whatever the arc's tilt. */
const arcOf = (d: { x: number; y: number; z: number }): number => Math.atan2(Math.hypot(d.y, d.z), d.x) / DEG;
// The cycle, end to end: the sun's arc (dawn, day, dusk) and then the moon's (night). Each restarts where the other ends
// (dusk's 174° to the night's 12°, the night's 168° to dawn's 6°), and night = 1 at both, so the night's clouds take
// their place from where along the whole cycle the light is: no jump at either hand-over. Read off skyAt, so they
// follow sky.ts's arcs.
const SUN_FROM = arcOf(skyAt({ day: 1, phase: 'dawn', t: 0 }).sunDir);
const SUN_SPAN = arcOf(skyAt({ day: 1, phase: 'dusk', t: CONFIG.DUSK }).sunDir) - SUN_FROM;
const MOON_FROM = arcOf(skyAt({ day: 1, phase: 'night', t: 0 }).sunDir);
const MOON_SPAN = arcOf(skyAt({ day: 1, phase: 'night', t: CONFIG.NIGHT }).sunDir) - MOON_FROM;
const CYCLE = SUN_SPAN + MOON_SPAN;
/** Round a circle in the noise once a cycle, at NIGHT_DRIFT units a cloud second along it. */
const DRIFT_RADIUS = (NIGHT_DRIFT * CLOUD_SECONDS_PER_RADIAN * CYCLE * DEG) / (2 * Math.PI);

const mix = (a: number, b: number, u: number): number => (u <= 0 ? a : u >= 1 ? b : a * (1 - u) + b * u);

/**
 * The sky dome's numbers for `sky`, written into `out` (and returned): no allocation. The Preetham sky goes from dusky
 * to clear as the light climbs from 8° to 30°; a night sky has no day sky in it. A Sky with no light direction or no
 * fog distance still gives finite numbers.
 */
export function skyParams(sky: Sky, out: SkyParams): SkyParams {
  const { x, y, z } = sky.sunDir;
  const len = Math.hypot(x, y, z);
  const up = len > 0 ? Math.asin(Math.min(1, Math.max(-1, y / len))) / DEG : 0;
  const u = clamp01((up - DUSKY_BELOW) / (CLEAR_FROM - DUSKY_BELOW));
  const air = sky.heldSun === true ? null : u;
  out.turbidity = air === null ? HELD_AIR.turbidity : mix(DUSKY.turbidity, CLEAR.turbidity, air);
  out.rayleigh = air === null ? HELD_AIR.rayleigh : mix(DUSKY.rayleigh, CLEAR.rayleigh, air);
  out.mieCoefficient = air === null ? HELD_AIR.mieCoefficient : mix(DUSKY.mieCoefficient, CLEAR.mieCoefficient, air);
  out.mieDirectionalG = air === null ? HELD_AIR.mieDirectionalG : mix(DUSKY.mieDirectionalG, CLEAR.mieDirectionalG, air);
  const night = clamp01(sky.night);
  out.scale = DAY_SCALE * (1 - night);
  // 0 where the light rises (+x), π where it sets: the angle along its arc, whatever the arc's tilt.
  out.cloudTime = Math.atan2(Math.hypot(y, z), x) * CLOUD_SECONDS_PER_RADIAN;
  const along = sky.isMoon ? SUN_SPAN + arcOf(sky.sunDir) - MOON_FROM : arcOf(sky.sunDir) - SUN_FROM;
  const turn = (2 * Math.PI * along) / CYCLE;
  out.nightDriftX = DRIFT_RADIUS * Math.cos(turn);
  out.nightDriftY = DRIFT_RADIUS * Math.sin(turn);
  out.stars = night;
  return out;
}
