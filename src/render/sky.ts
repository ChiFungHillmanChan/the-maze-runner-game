import type { Scene } from 'three';
import { CONFIG } from '../config';
import { PHASE_LENGTH, type Phase, type TimePoint } from '../core/clock';
import type { SceneId } from '../story/ids';
import { skyHooks } from './gfx/skyHook';
import type { SceneLights } from './scene';

// skyAt is a pure function of time; three appears only in applySky, through objects passed in, so this module
// imports three for types alone.

export interface Sky {
  /** Unit vector toward the light: the sun by day, dusk and dawn, the moon at night. */
  sunDir: { x: number; y: number; z: number };
  sunColor: number;
  sunIntensity: number;
  /** Hemisphere (sky and ground bounce) light intensity. */
  ambient: number;
  fogColor: number;
  fogFar: number;
  background: number;
  /** The tone mapping's exposure: fixed for each moment of the sky, never measured from the frame (story rule 2). */
  exposure: number;
  /** The environment light's intensity (gfx, Task 5). */
  env: number;
  /** How much of a night sky this is: 0 a day sky, 1 a night sky (stars, the night dome). */
  night: number;
  isMoon: boolean;
  /** Sunset's held sun (heldSunset): the sky dome draws it in clear air, its disc tight and little halo round it (gfx/skyLook). */
  heldSun?: boolean;
}

/** The blendable part of a sky. */
type Look = Omit<Sky, 'sunDir' | 'isMoon' | 'heldSun'>;

const MORNING: Look = { sunColor: 0xffd8ae, sunIntensity: 3.4, ambient: 0.35, fogColor: 0xc4c8ca, background: 0xb6cbe0, fogFar: CONFIG.FOG_DAY, exposure: 0.85, env: 0.15, night: 0 };
const NOON: Look = { sunColor: 0xfff1dc, sunIntensity: 4.2, ambient: 0.33, fogColor: 0xb4c2cc, background: 0xa8c4de, fogFar: CONFIG.FOG_DAY, exposure: 0.78, env: 0.15, night: 0 };
const EVENING: Look = { sunColor: 0xffc690, sunIntensity: 3.7, ambient: 0.29, fogColor: 0xc8b49c, background: 0xb4c2cc, fogFar: CONFIG.FOG_DAY, exposure: 0.85, env: 0.16, night: 0 };
const DUSK: Look = { sunColor: 0xff9050, sunIntensity: 3.2, ambient: 1.55, fogColor: 0xc08a70, background: 0xb85e46, fogFar: 48, exposure: 0.48, env: 0.68, night: 0 };
/** The last red light, as the gates start to close. */
const EMBER: Look = { sunColor: 0xe8582e, sunIntensity: 1.7, ambient: 0.8, fogColor: 0x7a3c38, background: 0x5a2838, fogFar: 36, exposure: 1.15, env: 0.04, night: 0.35 };
/** Violet afterglow while the gates finish closing. */
const GLOAM: Look = { sunColor: 0xb07090, sunIntensity: 0.75, ambient: 0.86, fogColor: 0x2a2236, background: 0x201a32, fogFar: 28, exposure: 1.35, env: 0.03, night: 0.8 };
const NIGHT: Look = { sunColor: 0x9fb6ff, sunIntensity: 1.6, ambient: 0.68, fogColor: 0x1e2a48, background: 0x0a1428, fogFar: CONFIG.FOG_NIGHT, exposure: 0.97, env: 2.45, night: 1 };
/** Night's colours with almost no light: the sun hands over to the moon (and back) here, so the shadow flip goes unseen. */
const MOONSET: Look = { ...NIGHT, sunIntensity: 0.08, ambient: 1.33, env: 0.15 };
const DAWN: Look = { sunColor: 0xffa47e, sunIntensity: 1.6, ambient: 0.55, fogColor: 0x8c7c92, background: 0x7c7496, fogFar: 40, exposure: 1.1, env: 0.05, night: 0.5 };

/** Keyframes per phase as (share of the phase, look). */
const TRACKS: Record<Phase, readonly (readonly [number, Look])[]> = {
  dawn: [[0, MOONSET], [0.5, DAWN], [1, MORNING]],
  day: [[0, MORNING], [0.5, NOON], [1, EVENING]],
  dusk: [[0, EVENING], [1 / 3, DUSK], [(CONFIG.DUSK - CONFIG.GATE_CLOSE) / CONFIG.DUSK, EMBER], [0.92, GLOAM], [1, MOONSET]],
  night: [[0, MOONSET], [0.04, NIGHT], [0.96, NIGHT], [1, MOONSET]],
};

const DEG = Math.PI / 180;
/**
 * Degrees along the light's arc over each phase: 0 rises due east (+x), 180 sets due west (-x). The sun rises over
 * dawn, crosses the sky by day and sinks through dusk, always a few degrees up so shadows stay a sane length.
 */
const ARC: Record<Phase, readonly [number, number]> = { dawn: [6, 20], day: [20, 160], dusk: [160, 174], night: [12, 168] };
/** How far each arc leans toward the south (+z): the sun stands 68° up at noon, the moon 50°. */
const SUN_TILT = 22 * DEG;
const MOON_TILT = 40 * DEG;

const clamp01 = (u: number): number => Math.min(1, Math.max(0, u));
const mix = (a: number, b: number, u: number): number => (a === b ? a : a * (1 - u) + b * u);

const CHANNELS = [16, 8, 0] as const;

/** Blends two 0xRRGGBB colours channel by channel; u = 0 gives a, 1 gives b. */
export function mixHex(a: number, b: number, u: number): number {
  let out = 0;
  for (const s of CHANNELS) {
    const ca = (a >> s) & 255, cb = (b >> s) & 255;
    out |= Math.round(ca + (cb - ca) * u) << s;
  }
  return out;
}

function mixLook(a: Look, b: Look, u: number): Look {
  return {
    sunColor: mixHex(a.sunColor, b.sunColor, u),
    sunIntensity: mix(a.sunIntensity, b.sunIntensity, u),
    ambient: mix(a.ambient, b.ambient, u),
    fogColor: mixHex(a.fogColor, b.fogColor, u),
    fogFar: mix(a.fogFar, b.fogFar, u),
    background: mixHex(a.background, b.background, u),
    exposure: mix(a.exposure, b.exposure, u),
    env: mix(a.env, b.env, u),
    night: mix(a.night, b.night, u),
  };
}

function lookAt(track: readonly (readonly [number, Look])[], u: number): Look {
  let i = 1;
  while (i < track.length - 1 && u > track[i][0]) i++;
  const [u0, a] = track[i - 1], [u1, b] = track[i];
  return mixLook(a, b, clamp01((u - u0) / (u1 - u0)));
}

/** The sky at `tp`: light direction, colours, fog. */
export function skyAt(tp: TimePoint): Sky {
  const u = clamp01(tp.t / PHASE_LENGTH[tp.phase]);
  const isMoon = tp.phase === 'night';
  const [from, to] = ARC[tp.phase];
  const angle = mix(from, to, u) * DEG;
  const tilt = isMoon ? MOON_TILT : SUN_TILT;
  const up = Math.sin(angle);
  const sunDir = { x: Math.cos(angle), y: up * Math.cos(tilt), z: up * Math.sin(tilt) };
  return { ...lookAt(TRACKS[tp.phase], u), sunDir, isMoon };
}

/** Degrees up Sunset's held sun stands: on the horizon, just over the low band that is the fog's colour at any hour (gfx/skyLook LOW_BAND, 4°). */
export const HELD_SUN_UP = 5;
/** The held sun's light: dusk's colour, a little stronger than the last of dusk's, so the top you sit on takes its gold. */
const HELD_SUN = { color: 0xff9050, intensity: 2.6, exposure: 0.16 } as const;

/**
 * Sunset's sky (beta spec §12.1: "The sun stops on the horizon and doesn't set"; beta 15c): `sky` with the sun held
 * HELD_SUN_UP° up in the west, at the end of dusk's arc, where the sitter faces, and the haze lifted (the day's fog
 * distance), so its disc and the low light are seen. At dusk proper the haze is full up to 45° (fogFar about 48 m), and
 * the sun was behind it. No night in it, whatever the hour the scene holds.
 */
export function heldSunset(sky: Sky): Sky {
  const up = HELD_SUN_UP * DEG, angle = Math.PI - Math.asin(Math.sin(up) / Math.cos(SUN_TILT)); // on the sun's own tilted arc
  const sunDir = { x: Math.cos(angle), y: Math.sin(angle) * Math.cos(SUN_TILT), z: Math.sin(angle) * Math.sin(SUN_TILT) };
  return { ...sky, sunDir, sunColor: HELD_SUN.color, sunIntensity: HELD_SUN.intensity, exposure: HELD_SUN.exposure, fogFar: CONFIG.FOG_DAY, night: 0, isMoon: false, heldSun: true };
}

/** Seconds of the first build's clear air: the walls move for ten, and it closes in again after them. */
const FIRST_BUILD = { in: 1.2, until: 10, out: 2.5 } as const;
/** The air while it lasts: moonlit to the day's distance, so the walls stand out round the base. */
const CLEAR: Pick<Look, 'sunIntensity' | 'ambient' | 'fogColor' | 'background' | 'fogFar' | 'exposure'> =
  { sunIntensity: 3.6, ambient: 1.1, fogColor: 0x33456e, background: 0x1a2a4c, fogFar: CONFIG.FOG_DAY, exposure: 1.25 };

/**
 * Day 1's 21:00, the first time the walls move (design 2026-12-26, Design 3): the night's fog, which hides everything past
 * 25 m, lifts while they do. In the maze the moving walls are seen; in the yard, whose own walls never move, the high
 * walls and the shut gates the view turns to (game/buildLook). `sky` itself at any other time.
 */
export function firstBuildSky(sky: Sky, tp: TimePoint): Sky {
  const { in: rise, until, out } = FIRST_BUILD;
  if (tp.day !== 1 || tp.phase !== 'night' || tp.t >= until + out) return sky;
  const u = Math.min(1, tp.t / rise, (until + out - tp.t) / out);
  return {
    ...sky, sunIntensity: mix(sky.sunIntensity, CLEAR.sunIntensity, u), ambient: mix(sky.ambient, CLEAR.ambient, u), fogColor: mixHex(sky.fogColor, CLEAR.fogColor, u),
    background: mixHex(sky.background, CLEAR.background, u), fogFar: mix(sky.fogFar, CLEAR.fogFar, u), exposure: mix(sky.exposure, CLEAR.exposure, u),
  };
}

/** The sky a frame is drawn by while scene `id` plays (null: none, or play): Sunset's is the held sunset; every other's, the hour's own. */
export function sceneSky(id: SceneId | null, sky: Sky): Sky {
  return id === 'end.sunset' ? heldSunset(sky) : sky;
}

/** Fog starts this share of the way to fogFar (22 m of 110 by day). */
export const FOG_NEAR_SHARE = 0.2;
const GROUND = 0x6e6250;

/** `hex` scaled up until its brightest channel is full: the hue of a sky colour without its darkness. */
function hueOf(hex: number): number {
  const max = Math.max((hex >> 16) & 255, (hex >> 8) & 255, hex & 255);
  if (max === 0) return 0xffffff;
  let out = 0;
  for (const s of CHANNELS) out |= Math.round((((hex >> s) & 255) * 255) / max) << s;
  return out;
}

/**
 * Applies `sky` to the lights, fog and background. The light's direction is the caller's: copy sky.sunDir into
 * the SceneKit's sunDir, which followShadow uses. `background` is the colour behind everything; a run passes
 * skyView(sky).background (scene.ts), which turns to the fog colour before the far plane comes in. Last, the scene's
 * sky hook (gfx/skyHook), if it has one, takes the sky: the exposure, the fog and the sky dome are the graphics'.
 */
export function applySky(sky: Sky, lights: SceneLights, scene: Scene, background = sky.background): void {
  lights.sun.color.setHex(sky.sunColor);
  lights.sun.intensity = sky.sunIntensity;
  // Skylight takes the sky's hue; the ground bounce is earth tinted by the haze.
  lights.hemi.color.setHex(mixHex(hueOf(sky.background), 0xffffff, 0.45));
  lights.hemi.groundColor.setHex(mixHex(GROUND, sky.fogColor, 0.3));
  lights.hemi.intensity = sky.ambient;
  const fog = scene.fog;
  if (fog && 'far' in fog) {
    fog.color.setHex(sky.fogColor);
    fog.far = sky.fogFar;
    fog.near = sky.fogFar * FOG_NEAR_SHARE;
  }
  const bg = scene.background;
  if (bg && 'isColor' in bg) bg.setHex(background);
  skyHooks.get(scene)?.(sky);
}
