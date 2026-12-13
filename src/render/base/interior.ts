import * as THREE from 'three';
import type { SurfaceSet } from '../gfx/surfaces';
import type { Sky } from '../sky';
import { roomContacts, WALL_BAND } from './contact';
import { PROBE_GRIDS } from './pure/probeGrid';
import { frameOf } from './solid';

// One program and one set of lighting uniforms for all rooms. The vertex shader relights
// the indirect bake. The fragment shader evaluates the two local sources and, on High FX,
// projects the live sun through each opening onto the surface and the air in front of it.
export const HOUSES = PROBE_GRIDS.length;
export const APERTURES = Math.max(...PROBE_GRIDS.map(g => g.openings.length));
/** Two warm lights per house, slot 0 its fire, slot 1 its lamp. */
export const LIGHTS_PER_HOUSE = 2;
export const LIFE_SLOTS = 28;

export interface InteriorShared {
  readonly uDayCol: { value: THREE.Color };
  readonly uSun: { value: THREE.Vector3 };
  readonly uSunCol: { value: THREE.Color };
  /** Centre and half width in world space. Face stores inward xz, half height and transmission. */
  readonly uPane: { value: THREE.Vector4[] };
  readonly uFace: { value: THREE.Vector4[] };
  readonly uDetail: { value: number };
  readonly uLamp: { value: THREE.Vector4[] };
  readonly uWarm: { value: THREE.Color };
  readonly uShow: { value: number[] };
  readonly uDrawn: { value: number[] };
  readonly uLife: { value: number[] };
}

export function interiorShared(): InteriorShared {
  const pane = Array.from({ length: HOUSES * APERTURES }, () => new THREE.Vector4(0, 0, 0, 0));
  const face = pane.map(v => v.clone());
  PROBE_GRIDS.forEach((g, h) => {
    const frame = frameOf(g.p);
    g.openings.forEach((o, k) => {
      const c = new THREE.Vector3(o.x, o.y, o.z).applyMatrix4(frame);
      const n = new THREE.Vector3(o.nx, 0, o.nz).transformDirection(frame);
      pane[h * APERTURES + k].set(c.x, c.y, c.z, o.w / 2);
      face[h * APERTURES + k].set(n.x, n.z, o.h / 2, o.door ? 0 : 1);
    });
  });
  return {
    uDayCol: { value: new THREE.Color(0, 0, 0) },
    uSun: { value: new THREE.Vector3(0, 1, 0) },
    uSunCol: { value: new THREE.Color(0, 0, 0) },
    uPane: { value: pane },
    uFace: { value: face },
    uDetail: { value: 0 },
    uLamp: { value: Array.from({ length: HOUSES * LIGHTS_PER_HOUSE }, () => new THREE.Vector4(0, -100, 0, 0)) },
    uWarm: { value: new THREE.Color(1, .58, .265) },
    uShow: { value: new Array<number>(HOUSES).fill(0) },
    uDrawn: { value: new Array<number>(HOUSES).fill(0) },
    uLife: { value: new Array<number>(LIFE_SLOTS).fill(0) },
  };
}

const COMMON = /* glsl */ `
#include <common>
uniform vec3 uDayCol;
uniform vec3 uWarm;
uniform vec4 uLamp[${HOUSES * LIGHTS_PER_HOUSE}];
varying vec2 vUv;
varying vec2 vContact;
varying vec3 vCol;
varying vec4 vNormalFire;
varying vec3 vW;
varying vec3 vLight;
varying vec3 vSky;
varying float vRough;
varying float vGlow;
varying float vTex;
varying float vHouse;
`;

const VERTEX = /* glsl */ `
${COMMON}
#include <fog_pars_vertex>
attribute float aHouse;
attribute float aDay;
attribute vec4 aIndirect;
attribute vec4 aFire;
attribute vec3 aLamp;
attribute vec2 aContact;
attribute float aGlow;
attribute float aTex;
attribute vec3 aPull;
attribute float aLife;
uniform float uShow[${HOUSES}];
uniform float uLife[${LIFE_SLOTS}];
uniform float uDrawn[${HOUSES}];
uniform float uTile;
uniform bool uShell;
void main() {
  int h = int(aHouse + 0.5);
  // Static shells pack their window direction in the curtain offset slot.
  vSky = uShell ? aPull : vec3(0.);
  vec3 p = uShell ? position : position + aPull * (1.0 - uDrawn[h]);
  vec4 w = modelMatrix * vec4(p, 1.0);
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  if (uShow[h] < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (aLife > 0.5 && uLife[int(aLife - 0.5)] < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vUv = uv * uTile;
  vContact = aContact;
  vCol = color;
  vNormalFire = vec4(normalize(mat3(modelMatrix) * normal), aFire.w);
  vW = w.xyz;
  int k = h * ${LIGHTS_PER_HOUSE};
  vLight = uDayCol * (aIndirect.rgb + aDay * vec3(.78, .96, 1.2))
         + uWarm * (aFire.rgb * uLamp[k].w + aLamp * uLamp[k + 1].w);
  vRough = aIndirect.w;
  vGlow = aGlow;
  vTex = aTex;
  vHouse = aHouse;
  #include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
${COMMON}
#include <fog_pars_fragment>
uniform sampler2D uMap;
uniform sampler2D uNormal;
uniform sampler2D uRoughness;
uniform sampler2D uContact;
uniform vec3 uPaint;
uniform vec3 uSun;
uniform vec3 uSunCol;
uniform vec4 uPane[${HOUSES * APERTURES}];
uniform vec4 uFace[${HOUSES * APERTURES}];
uniform float uDetail;
uniform float uDim;

// The painted shell UVs follow each beam. Derivatives give the grain direction
// even for rotated and mirrored faces without storing more vertex attributes.
vec3 relief(vec3 n) {
  vec3 dx = dFdx(vW), dy = dFdy(vW);
  vec2 x = dFdx(vUv), y = dFdy(vUv);
  vec3 a = cross(dy, n), b = cross(n, dx);
  vec3 t = a * x.x + b * y.x, s = a * x.y + b * y.y;
  float scale = inversesqrt(max(max(dot(t,t), dot(s,s)), 1e-12));
  vec2 bump = texture2D(uNormal, vUv).xy * 2.0 - 1.0;
  return normalize(n + .53 * vTex * scale * (t * bump.x + s * bump.y));
}

// Shear the view segment into a window's coordinates along the live sun.
// Clip it to the rectangular shaft. The length in the shaft controls haze,
// and the projection of the surface endpoint gives the pool of direct light.
vec2 sunlight(int house, float distanceToEye) {
  vec2 result = vec2(0.0);
  for (int k = 0; k < ${APERTURES}; k++) {
    int index = house * ${APERTURES} + k;
    vec4 face = uFace[index];
    float incidence = -dot(uSun.xz, face.xy);
    if (face.w <= 0.0 || incidence <= .12) continue;
    vec4 pane = uPane[index];
    vec2 across = vec2(face.y, -face.x);
    vec2 slope = vec2(dot(across, uSun.xz), uSun.y) / incidence;
    vec3 q = vW - pane.xyz, eye = cameraPosition - pane.xyz;
    float depth = dot(q.xz, face.xy), start = dot(eye.xz, face.xy);
    vec2 p = vec2(dot(across, q.xz), q.y) + slope * depth;
    vec2 cam = vec2(dot(across, eye.xz), eye.y) + slope * start;
    vec2 size = vec2(pane.w, face.z);
    float amount = smoothstep(.12, .42, incidence) * face.w;
    float penumbra = .045 + .032 * max(depth, 0.0);
    vec2 border = size - abs(p);
    float inside = smoothstep(-penumbra, penumbra, min(border.x, border.y));
    // The two 5 cm oak glazing bars soften into one pool with distance. Doors have no bars.
    if (face.z < 1.) {
      float bar = min(abs(p.x), abs(p.y));
      float blur = .012 + .033 * max(depth, 0.);
      inside *= 1. - min(.85, .025 / blur) * (1. - smoothstep(.025 - blur, .025 + blur, bar));
    }
    result.x += amount * inside * step(0.0, depth);
    vec3 origin = vec3(cam, start), ray = vec3(p, depth) - origin;
    vec3 inv = (step(vec3(0.), ray) * 2. - 1.) / max(abs(ray), vec3(1e-5));
    vec3 lo = (vec3(-size, 0.) - origin) * inv;
    vec3 hi = (vec3(size, 6.) - origin) * inv;
    vec3 enter = min(lo, hi), leave = max(lo, hi);
    float t0 = max(max(enter.x, enter.y), max(0., enter.z));
    float t1 = min(min(leave.x, leave.y), min(1., leave.z));
    float column = max(0., t1 - t0) * distanceToEye;
    float mid = mix(start, depth, .5 * (t0 + t1));
    result.y += amount * min(2.5, column) * (1. - smoothstep(0., 5., mid));
  }
  return result;
}

float sheen(vec3 n, vec3 v, vec3 l, float rough) {
  float smoothness = 1. - rough;
  float power = 6. + 112. * smoothness * smoothness;
  float facing = max(0., dot(n, l));
  return facing * (.012 + .16 * smoothness * smoothness)
    * pow(max(0., dot(n, normalize(v + l))), power);
}

void main() {
  vec3 albedo = vCol * mix(vec3(.82), texture2D(uMap, vUv).rgb, vTex);
  vec3 n = normalize(vNormalFire.xyz), toEye = cameraPosition - vW, v = normalize(toEye);
  float rough = uPaint.z;
  float receiver = max(smoothstep(.3, .85, n.y), step(${WALL_BAND}, vContact.y));
  float contact = mix(1., texture2D(uContact, vContact).r, receiver);
  vec3 light = vLight, specular = vec3(0.), air = vec3(0.);
  if (uDetail > .5 && uPaint.x > .5) {
    vec3 base = n;
    n = relief(n);
    if (uPaint.y > .5) rough = texture2D(uRoughness, vUv).g;
    // The vertex bake already lights the flat face. Add only the change in
    // facing from its relief, and a broad sky reflection on worn high spots.
    vec3 daylight = uDayCol * vec3(.78, .96, 1.2);
    light += daylight * (.8 * dot(n - base, vSky));
    float sky = max(0., dot(reflect(-v, n), vSky));
    specular += daylight * (.09 * (1. - rough) * sky * sky);
  }
  if (vRough > .01) rough = vRough;
  int house = int(vHouse + .5);
  int h = house * ${LIGHTS_PER_HOUSE};
  for (int k = 0; k < ${LIGHTS_PER_HOUSE}; k++) {
    vec4 source = uLamp[h + k];
    if (source.w <= .001) continue;
    vec3 d = source.xyz - vW;
    float r2 = max(dot(d, d), .01);
    vec3 l = d * inversesqrt(r2);
    vec3 radiance = uWarm * source.w / (1. + .55 * r2);
    if (k == 0) radiance *= vNormalFire.w;
    light += radiance * (.23 + .77 * max(dot(n, l), 0.));
    if (uDetail > .5) {
      specular += radiance * sheen(n, v, l, rough);
      if (k == 0) {
        // A little amber scattering around the firebox, clipped to the view segment
        // so a wall or table in front of the fire still screens it.
        vec3 off = d - v * clamp(dot(v, d), 0., length(toEye));
        float mist = max(0., 1. - 1.18 * dot(off, off));
        air += vec3(1., .26, .04) * (.095 * source.w * mist * mist * mist);
      }
    }
  }
  if (uDetail > .5 && uSunCol.r > .001) {
    vec2 beam = sunlight(house, length(toEye));
    light += uSunCol * beam.x * max(0., dot(n, uSun));
    specular += uSunCol * beam.x * sheen(n, v, uSun, rough);
    air += uSunCol * beam.y * .042;
  }
  float glow = vGlow > 0.0 ? vGlow * uLamp[h].w : -vGlow * uLamp[h + 1].w;
  vec3 emission = vGlow > 0.0 ? vec3(1.0, .25, .035) : uWarm;
  vec3 col = ((albedo * light + specular) * contact + emission * glow * 1.6 + air) * uDim;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export function interiorMaterial(shared: InteriorShared, map: THREE.Texture | null, metres: number,
  dim: { value: number }, paint?: SurfaceSet, shell = false): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      ...shared,
      uMap: { value: map },
      uNormal: { value: paint?.normalMap ?? null },
      uRoughness: { value: paint?.roughnessMap ?? null },
      uPaint: { value: new THREE.Vector3(paint?.normalMap ? 1 : 0, paint?.roughnessMap ? 1 : 0, paint?.rough ?? .8) },
      uContact: { value: roomContacts() },
      uTile: { value: 1 / metres },
      uShell: { value: shell },
      uDim: dim,
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    vertexColors: true,
    fog: true,
  });
  m.name = 'interior';
  return m;
}

/**
 * The day's light inside, from the sky (linear RGB, into `out`): the sun's share by its height and the sky's night,
 * tinted a little by its colour, and the sky's bounce; nothing at night but the moon's least. Makes nothing.
 */
export function interiorDay(sky: Pick<Sky, 'sunIntensity' | 'sunColor' | 'ambient' | 'night' | 'sunDir' | 'isMoon'>, out: THREE.Color): THREE.Color {
  const up = Math.min(1, Math.max(0, (sky.sunDir.y + 0.05) / 0.35));
  const sun = sky.isMoon ? 0.04 * sky.sunIntensity : sky.sunIntensity * up * (1 - sky.night);
  const level = 0.3 * sun + 0.08 * sky.ambient * (1 - 0.8 * sky.night);
  out.setHex(sky.sunColor);
  // Open shade sees the cool sky. Direct light retains the live sun colour, and
  // the bake adds the tint of the limewash, timber or stone that reflected it.
  out.lerp(WHITE, 0.65).lerp(OPEN_SKY, .82 * up * (1 - sky.night));
  return out.multiplyScalar(level);
}
const WHITE = new THREE.Color(1, 1, 1);
const OPEN_SKY = new THREE.Color(.8, 1.12, 1.72);
