import * as THREE from 'three';
import type { Sky } from '../sky';

// The interior material family (base detail part 6.6): what the walk-in houses' rooms wear inside, their shells and their
// furniture. One shader, so every interior mesh shares one program: the light inside is the day's coming in at the door
// and the windows (each vertex's share of it, aDay, baked at build from how near and how open to them it stands, its
// corners' shade baked into its colour) and the warm light of the room's fire and lamp (two per house, uniforms; the fire
// flickers). No sun and no environment light reach in, so a room is never lit through its own roof. The light count never
// changes: a lamp lit or out is a number. Each house's room is drawn only when shown (uShow, by the view and the distance:
// render/base/houseLife), its vertices otherwise folded to a point off screen; a hut's curtains are drawn by uDrawn; and
// the things that come and go with the people's life (a sleeper's blanket, chopped vegetables) by uLife.

/** The walk-in houses, as many as core/baseLayout WALKIN_HOUSES holds. */
export const HOUSES = 11;
/** Warm lights per house: slot 0 its fire (or its lamp, with no fire), slot 1 its lamp. */
export const LIGHTS_PER_HOUSE = 2;
/** The rooms' things that come and go with the people's life (render/base/life): each drawn while its uLife is 1. */
export const LIFE_SLOTS = 28;

/** The uniforms every interior material shares (one object: each material's uniforms point at the same values). */
export interface InteriorShared {
  /** The day's light inside a room where it is fully open to the door and windows, linear RGB. */
  readonly uDayCol: { value: THREE.Color };
  /** Each warm light: xyz in the world, w its strength now (0 out). */
  readonly uLamp: { value: THREE.Vector4[] };
  /** The warm lights' colour, linear RGB. */
  readonly uWarm: { value: THREE.Color };
  /** Each house's room shown (1) or folded away (0). */
  readonly uShow: { value: number[] };
  /** Each house's curtains drawn (1) or open (0), or in between. */
  readonly uDrawn: { value: number[] };
  /** Each life slot's thing drawn (1) or folded away (0): a vertex's aLife is its slot + 1, 0 for one always drawn. */
  readonly uLife: { value: number[] };
}

export function interiorShared(): InteriorShared {
  return {
    uDayCol: { value: new THREE.Color(0, 0, 0) },
    uLamp: { value: Array.from({ length: HOUSES * LIGHTS_PER_HOUSE }, () => new THREE.Vector4(0, -100, 0, 0)) },
    uWarm: { value: new THREE.Color(1.0, 0.62, 0.32) },
    uShow: { value: new Array<number>(HOUSES).fill(0) },
    uDrawn: { value: new Array<number>(HOUSES).fill(0) },
    uLife: { value: new Array<number>(LIFE_SLOTS).fill(0) },
  };
}

const VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute float aHouse;
attribute float aDay;
attribute float aGlow;
attribute float aTex;
attribute vec3 aPull;
attribute float aLife;
uniform float uShow[${HOUSES}];
uniform float uLife[${LIFE_SLOTS}];
uniform float uDrawn[${HOUSES}];
uniform float uTile;
varying vec2 vUv;
varying vec3 vCol;
varying vec3 vN;
varying vec3 vW;
varying float vDay;
varying float vGlow;
varying float vTex;
varying float vHouse;
void main() {
  int h = int(aHouse + 0.5);
  vec3 p = position + aPull * (1.0 - uDrawn[h]);
  vec4 w = modelMatrix * vec4(p, 1.0);
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  if (uShow[h] < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (aLife > 0.5 && uLife[int(aLife - 0.5)] < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vUv = uv * uTile;
  vCol = color;
  vN = normalize(mat3(modelMatrix) * normal);
  vW = w.xyz;
  vDay = aDay;
  vGlow = aGlow;
  vTex = aTex;
  vHouse = aHouse;
  #include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform sampler2D uMap;
uniform vec3 uDayCol;
uniform vec4 uLamp[${HOUSES * LIGHTS_PER_HOUSE}];
uniform vec3 uWarm;
uniform float uDim;
varying vec2 vUv;
varying vec3 vCol;
varying vec3 vN;
varying vec3 vW;
varying float vDay;
varying float vGlow;
varying float vTex;
varying float vHouse;
void main() {
  vec3 albedo = vCol * mix(vec3(0.82), texture2D(uMap, vUv).rgb, vTex);
  vec3 n = normalize(vN);
  // The day's light: what comes in at the openings, a little of it everywhere (bounce).
  vec3 light = uDayCol * (vec3(0.12) + vec3(.83, .96, 1.14) * vDay);
  int h = int(vHouse + 0.5) * ${LIGHTS_PER_HOUSE};
  vec3 warm = vec3(0.0);
  for (int k = 0; k < ${LIGHTS_PER_HOUSE}; k++) {
    vec4 l = uLamp[h + k];
    vec3 d = l.xyz - vW;
    float r2 = max(dot(d, d), 0.04);
    float facing = 0.35 + 0.65 * max(dot(n, d * inversesqrt(r2)), 0.0);
    warm += l.w * facing / (1.0 + 0.55 * r2);
  }
  light += uWarm * warm;
  // Embers and a lit lamp glass glow by the strength of their light: aGlow positive for the fire (slot 0), negative for the lamp (slot 1).
  float glow = vGlow > 0.0 ? vGlow * uLamp[h].w : -vGlow * uLamp[h + 1].w;
  vec3 emission = vGlow > 0.0 ? vec3(1.0, .25, .035) : uWarm;
  vec3 col = albedo * light * uDim + emission * glow * 1.6 * uDim;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

/**
 * An interior material on `map` (a texture repeating every `metres` of uv; 1 for an atlas whose uvs are its own), its
 * uniforms the shared ones: every interior material is the same program.
 */
export function interiorMaterial(shared: InteriorShared, map: THREE.Texture | null, metres: number, dim: { value: number }): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      ...shared,
      uMap: { value: map },
      uTile: { value: 1 / metres },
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
  out.lerp(WHITE, 0.65);
  return out.multiplyScalar(level);
}
const WHITE = new THREE.Color(1, 1, 1);
