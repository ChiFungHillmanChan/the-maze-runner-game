import type { Sky } from '../sky';
import {
  CLOUD_COVERAGE, CLOUD_DENSITY, HAZE_FULL, HAZE_GONE, LOW_BAND, NIGHT_BELOW, NIGHT_HORIZON, NIGHT_TOP, SKY_MAX, hazeOf,
  skyParams, type SkyParams,
} from './skyLook';

// How bright the sky's light is (pure: no three, no DOM): a twin, in JS, of the env dome (SkyDome.envScene: three's
// Preetham sky with its clouds, scaled and gone at night, plus the night dome, the haze in the fog's colour, and the
// cap; no sun disc, moon or stars), averaged over the whole sphere as the luminance of its linear colour. The held maps
// (gfx/envLight) are each of one sky, noon's or mid-night's: scaled by skyLight(sky) / skyLight(the sky they are of),
// they give about the light a map of `sky` would, so held follows the sky's brightness with no bake and no readback
// (ruling R5-8). The sum runs on the shader's own numbers (skyParams, skyLook's colours) and its own day clouds (Sky.js's
// sinless noise, run here as there, in double where the GPU has float, so the same clouds to within their grain); the
// night dome's clouds, which cover under 0.1 % of it, are left out. Against the same sum over 16,384 directions it is
// within 2.5 % (fewer directions alias the clouds: 128 by some 6 %); it costs some 0.03 ms.

/** The directions the sphere is summed over: a Fibonacci sphere, even over the whole of it. */
export const SKY_LIGHT_SAMPLES = 256;

// three's Sky.js (Preetham), its constants as it has them.
const TOTAL_RAYLEIGH = [5.804542996261093e-6, 1.3562911419845635e-5, 3.0265902468824876e-5] as const;
const MIE_CONST = [1.8399918514433978e14, 2.7798023919660528e14, 4.0790479543861094e14] as const;
const CUTOFF_ANGLE = 1.6110731556870734;
const STEEPNESS = 1.5;
const EE = 1000;
const RAYLEIGH_ZENITH_LENGTH = 8.4e3;
const MIE_ZENITH_LENGTH = 1.25e3;
const THREE_OVER_SIXTEENPI = 0.05968310365946075;
const ONE_OVER_FOURPI = 0.07957747154594767;
const SKY_FLOOR = [0, 0.0003, 0.00075] as const;
/** Sky.js's cloud uniforms the dome leaves at their defaults (a test holds them to Sky.js's). */
export const SKY_JS_CLOUDS = { scale: 0.0002, speed: 0.00002, elevation: 0.5 } as const;
/** The clouds' plane: higher elevation, lower clouds (Sky.js). */
const CLOUD_PLANE = 1 + (0.1 - 1) * SKY_JS_CLOUDS.elevation;
/** The clouds fade in over this much height above the horizon (Sky.js). */
const CLOUD_FADE = 0.03 + 0.06 * SKY_JS_CLOUDS.elevation;
const clamp01 = (u: number): number => Math.min(1, Math.max(0, u));
const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
/** An sRGB channel (0..1) in linear light, as three's Color.setHex makes it. */
const linear = (c: number): number => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));
const channel = (hex: number, i: number): number => linear(((hex >> (16 - 8 * i)) & 255) / 255);
const LUMA = [0.2126, 0.7152, 0.0722] as const;

// Each direction's own numbers, worked out once: where it points, its optical lengths (Sky.js), its cloud fade, its
// two haze bands (skyLook's hazeMask without the haze), and the night dome's colour there.
const N = SKY_LIGHT_SAMPLES;
const DX = new Float64Array(N), DY = new Float64Array(N), DZ = new Float64Array(N);
const SR = new Float64Array(N), SM = new Float64Array(N);
const FADE = new Float64Array(N), LOW = new Float64Array(N), HIGH = new Float64Array(N);
/** Where each direction meets the clouds' plane, in Sky.js's cloud units (before the clouds' drift). */
const CU = new Float64Array(N), CV = new Float64Array(N);
const NIGHT_RGB = new Float64Array(N * 3);
{
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * i + 1) / N, r = Math.sqrt(1 - y * y), a = golden * i;
    DX[i] = r * Math.cos(a);
    DY[i] = y;
    DZ[i] = r * Math.sin(a);
    const zenith = Math.acos(Math.max(0, y));
    const inverse = 1 / (Math.cos(zenith) + 0.15 * Math.pow(93.885 - (zenith * 180) / Math.PI, -1.253));
    SR[i] = RAYLEIGH_ZENITH_LENGTH * inverse;
    SM[i] = MIE_ZENITH_LENGTH * inverse;
    FADE[i] = y > 0 && CLOUD_COVERAGE > 0 ? smoothstep(0, CLOUD_FADE, y) : 0;
    if (y > 0) {
      CU[i] = (DX[i] / (y * CLOUD_PLANE)) * SKY_JS_CLOUDS.scale;
      CV[i] = (DZ[i] / (y * CLOUD_PLANE)) * SKY_JS_CLOUDS.scale;
    }
    LOW[i] = 1 - smoothstep(0, LOW_BAND, y);
    HIGH[i] = 1 - smoothstep(HAZE_FULL, HAZE_GONE, y);
    for (let c = 0; c < 3; c++) {
      const top = channel(NIGHT_TOP, c), horizon = channel(NIGHT_HORIZON, c), below = channel(NIGHT_BELOW, c);
      NIGHT_RGB[i * 3 + c] = y > 0 ? horizon + (top - horizon) * Math.pow(y, 0.55) : horizon + (below - horizon) * Math.pow(-y, 0.4);
    }
  }
}

// Sky.js's cloud noise, as its shader runs it: a sinless hash (every GPU makes the same clouds), gradient noise, fbm.
const fract = (x: number): number => x - Math.floor(x);
let gx = 0, gy = 0;
/** The gradient at a lattice corner, into gx, gy. */
function gradient(ix: number, iy: number): void {
  let px = fract(ix * 0.1031), py = fract(iy * 0.103), pz = fract(ix * 0.0973);
  const d = px * (py + 33.33) + py * (pz + 33.33) + pz * (px + 33.33);
  px += d;
  py += d;
  pz += d;
  gx = fract((px + py) * pz) * 2 - 1;
  gy = fract((px + pz) * py) * 2 - 1;
}
function noise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  gradient(ix, iy);
  const a = gx * fx + gy * fy;
  gradient(ix + 1, iy);
  const b = gx * (fx - 1) + gy * fy;
  gradient(ix, iy + 1);
  const c = gx * fx + gy * (fy - 1);
  gradient(ix + 1, iy + 1);
  const d = gx * (fx - 1) + gy * (fy - 1);
  const ab = a + (b - a) * ux, cd = c + (d - c) * ux;
  return (ab + (cd - ab) * uy) * 1.6;
}
function fbm(x: number, y: number, drift: number): number {
  let result = 0, amplitude = 1;
  for (let i = 0; i < 4; i++) {
    result += amplitude * noise(x, y);
    amplitude *= 0.5;
    x = x * 2 + drift;
    y = y * 2 + drift;
  }
  return result;
}

const params: SkyParams = {
  turbidity: 0, rayleigh: 0, mieCoefficient: 0, mieDirectionalG: 0, scale: 0, cloudTime: 0, nightDriftX: 0, nightDriftY: 0, stars: 0,
};
const betaR = new Float64Array(3), betaM = new Float64Array(3), fog = new Float64Array(3);

/**
 * The sky's light at `sky`: the env dome's mean luminance over the sphere, in the dome's linear units. A function of
 * the Sky alone, continuous as the Sky is (its fog colour, which is the haze's, steps a level of 8 bits at a time, as
 * the dome's does), and it allocates nothing.
 */
export function skyLight(sky: Sky): number {
  const p = skyParams(sky, params);
  const len = Math.hypot(sky.sunDir.x, sky.sunDir.y, sky.sunDir.z) || 1;
  const sx = sky.sunDir.x / len, sy = sky.sunDir.y / len, sz = sky.sunDir.z / len;
  // Sky.js's vertex shader: the sun's strength and the two scatterings' coefficients.
  const sunE = EE * Math.max(0, 1 - Math.exp(-(CUTOFF_ANGLE - Math.acos(Math.min(1, Math.max(-1, sy)))) / STEEPNESS));
  const sunfade = 1 - clamp01(1 - Math.exp(sy / 450000));
  const rayleigh = p.rayleigh - (1 - sunfade);
  const mie = 0.434 * (0.2 * p.turbidity * 1e-17) * p.mieCoefficient;
  for (let c = 0; c < 3; c++) {
    betaR[c] = TOTAL_RAYLEIGH[c] * rayleigh;
    betaM[c] = MIE_CONST[c] * mie;
    fog[c] = channel(sky.fogColor, c);
  }
  const g = p.mieDirectionalG, g2 = g * g;
  const twilight = clamp01(Math.pow(1 - sy, 5));
  const dayFactor = Math.max(smoothstep(-0.08, 0.3, sy), 0.03);
  const haze = hazeOf(sky.fogFar), scale = p.scale, night = sky.night;
  const drift = p.cloudTime * SKY_JS_CLOUDS.speed, evolve = drift * 300;
  const fogLuma = LUMA[0] * Math.min(fog[0], SKY_MAX) + LUMA[1] * Math.min(fog[1], SKY_MAX) + LUMA[2] * Math.min(fog[2], SKY_MAX);
  let sum = 0;
  for (let i = 0; i < N; i++) {
    const mask = Math.max(LOW[i], haze * HIGH[i]);
    if (mask >= 1) {
      sum += fogLuma; // all haze: at and below the horizon, the whole lower half
      continue;
    }
    const cos = DX[i] * sx + DY[i] * sy + DZ[i] * sz;
    const rPhase = THREE_OVER_SIXTEENPI * (1 + (cos * 0.5 + 0.5) ** 2);
    const mPhase = (ONE_OVER_FOURPI * (1 - g2)) / Math.pow(1 - 2 * g * cos + g2, 1.5);
    const fade = scale > 0 ? FADE[i] : 0;
    // This direction's cloud (Sky.js): its opacity, self-shadow and rim, the same for each channel.
    let alpha = 0, shade = 0, rim = 0;
    if (fade > 0) {
      const u = CU[i] + drift, v = CV[i] + drift;
      const cloudNoise = clamp01(fbm(u * 1000, v * 1000, evolve) * 0.7 + 0.5);
      const region = noise(u * 300, v * 300) * 0.37 + 0.5;
      const threshold = 1 - clamp01(CLOUD_COVERAGE + (region - 0.5) * 0.6);
      const cloudMask = smoothstep(threshold, threshold + 0.3, cloudNoise) * fade;
      const depth = Math.max(0, cloudNoise - threshold);
      const beer = Math.exp(depth * -4);
      shade = 0.45 + 0.55 * clamp01(beer * (1 - beer * beer) * 2.6);
      const silver = Math.min(3, Math.max(0, 0.51 / Math.pow(1.49 - cos * 1.4, 1.5)));
      rim = silver * cloudMask * (1 - cloudMask) * 4 * 0.6;
      alpha = (1 - Math.exp(depth * CLOUD_DENSITY * -12)) * fade;
    }
    let luma = 0;
    for (let c = 0; c < 3; c++) {
      let day = 0;
      if (scale > 0) {
        const fex = Math.exp(-(betaR[c] * SR[i] + betaM[c] * SM[i]));
        const ratio = (betaR[c] * rPhase + betaM[c] * mPhase) / (betaR[c] + betaM[c]);
        let lin = Math.pow(sunE * ratio * (1 - fex), 1.5);
        if (twilight > 0) lin *= 1 + (Math.sqrt(sunE * ratio * fex) - 1) * twilight;
        const l0 = 0.1 * fex;
        day = (lin + l0) * 0.04 + SKY_FLOOR[c];
        if (alpha > 0) {
          // The cloud, lit by the sky and the sun, through the atmosphere, over what it hides (Sky.js).
          const sun = sunE * fex * 0.0088;
          const cloud = (lin * 0.04 + SKY_FLOOR[c] + sun * shade + sun * rim) * dayFactor;
          const hidden = day - l0 * 0.04 * alpha;
          day = hidden + alpha * fex * (cloud - hidden);
        }
      }
      let v = day * scale + NIGHT_RGB[i * 3 + c] * night;
      v += (fog[c] - v) * mask;
      luma += LUMA[c] * Math.min(v, SKY_MAX);
    }
    sum += luma;
  }
  return sum / N;
}
