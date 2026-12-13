import * as THREE from 'three';
import { TREES } from '../../core/baseLayout';
import { mulberry32 } from '../../core/rng';
import { makeAware } from '../gfx/aware';
import { sessionSurfaces, type Surfaces } from '../gfx/surfaces';
import { WIND } from '../gfx/wind';
import type { Sky } from '../sky';
import { FLICKER_TERMS } from './pure/flicker';
import type { Vec3 } from './vec3';

// The fire and the air: the campfire's flames, embers and sparks, the smoke from the fire and the chimneys, the mist among
// the trees and the motes adrift in the yard's light, from look C's mockup (campfire, smokeColumn, motes). Three instanced
// meshes of camera-facing quads, each one draw, none casting a shadow, none writing depth (S13: quads, not Points, so a
// mesh of count 0 draws nothing and still compiles at load):
//   fireFlames  the flame cards, additive, over the fire;
//   fireSparks  additive dots: embers on the logs, then sparks rising off the fire, then motes adrift round the yard;
//   fireHaze    blended dots in the fog's colour (read from the scene's own fog, so it follows the story's dark, then
//               greyed a little so smoke reads): puffs of smoke from the fire and each chimney, then mist cards among the
//               trees (a seeded pick of their places, or the caller's own points).
// Every sprite is moved in its vertex shader from the session's one time uniform (WIND.uTime) and its own phase, so
// nothing is done per frame and nothing carries history: the picture at a time is the same however the time was reached
// (story rule 1). Each sprite's place and phase are baked at build from a seeded sequence, so the same place builds the
// same bytes. The sky and the graphics values are told to it through makeAware: `sky` writes into existing uniforms, `dim`
// scales the motes for a story scene's dark from the level the sky wrote, and `graphics` sets two instance counts and
// writes the flames' colour (FireOpts.lowFlameGain), so lowering never flips visible, rebuilds or compiles.

/** How many of each: sparks, embers and the rest. The motes are counted among the sparks' mesh, and the mist among the haze's. */
export const FX = { embers: 40, sparks: 60, motes: 300, puffs: 14, mist: 24 } as const;

/** How many flame cards stand over the fire. */
const FLAMES = 6;

/**
 * Where the embers lie, in metres from the fire's middle: within `radius` of it, between `low` and `high` above its
 * ground. This is the bed of the fire's logs and ash (Task 7's campfire, its four crossed logs inside the ring of
 * stones, in render/base/yard.ts): when the two are joined at the merge, this is the one number to tune to them.
 */
export const FIRE_BED = { radius: 0.4, low: 0.06, high: 0.2 } as const;

/**
 * How far and how fast things move, in metres and seconds. The shader's constants are written from these, so what is
 * tested is what is drawn.
 */
export const FIRE_MOTION = {
  /** Sparks rise this far and die. */
  sparkRise: 2.5,
  /** Smoke puffs rise this far, growing and fading. A puff lives `puffLife` seconds (the mockup's 9). */
  puffRise: 6,
  puffLife: 9,
  /** The fire's smoke starts this far above the fire's ground, over the flames' tops. */
  smokeFoot: 0.9,
  /** A mist card is this wide and its middle lies below `mistTop`; its soft top and bottom are `mistHeight` apart. */
  mistWidth: 5,
  mistHeight: 1.8,
  mistTop: 0.8,
  /** A card lies within this far, along and across, of the place it was picked at (a tree's). */
  mistJitter: 1.5,
  /** Motes are adrift within this far of the fire and below this high; each wanders `moteWanderXZ` along and across and bobs `moteBob` up and down. */
  moteReach: 30,
  moteTop: 4,
  moteWanderXZ: 1.2,
  moteBob: 0.5,
} as const;

/**
 * The flames' colour, 0xff5a10 times this: (4, 0.41, 0.02) in linear light, 1.14 in luminance. The bloom's high-pass reads
 * luminance against its threshold (2.5), so one card does not pass it, two do not (2.29), and where three or more of the
 * six overlap, the core does: the glow is in the middle of the flame, not round the fire.
 */
export const FIRE_GLOW = 4;

/** The motes' brightness at each time of day, from the mockup's LOOKS.c.*.motes (0.25 by day, 0.5 at dusk, 0 at night). */
export const MOTE_LEVEL = { day: 0.25, dusk: 0.5, night: 0 } as const;

/** The most the mist ever shows, at night and under a low sun. */
export const MIST_MAX = 0.25;

/**
 * How much of the fire's own light the smoke over it takes, in the dark: warm, strongest at its foot and gone by the time it
 * has risen a third of the way. It is added to the haze's colour (the fog's), which stays the fog's.
 */
const FIRE_LIT = 0.25;

/**
 * The haze is the scene's fog colour, greyed by `SMOKE_GREY` of the way to its own luminance and dimmed to `SMOKE_GAIN`: the
 * mockup's smoke (0xb8b4ae) is a little grey and a little under the fog's brightness, which is what lets it read against the
 * sky. It follows the fog, so it follows the story's dark and the night; the fire's light is added on top (FIRE_LIT).
 */
export const SMOKE_GREY = 0.6;
export const SMOKE_GAIN = 0.85;

/** The haze's colour for a fog colour (linear r, g, b): what HAZE_FRAG computes, for the tests to pin. */
export function smokeTint(fog: readonly [number, number, number]): [number, number, number] {
  const l = 0.2126 * fog[0] + 0.7152 * fog[1] + 0.0722 * fog[2];
  return [mix(fog[0], l, SMOKE_GREY) * SMOKE_GAIN, mix(fog[1], l, SMOKE_GREY) * SMOKE_GAIN, mix(fog[2], l, SMOKE_GREY) * SMOKE_GAIN];
}

/**
 * A mist card is clear at the ground and whole this high up its face (metres): its lower half is cut by the ground while it
 * is still opaque otherwise, a straight line. The ramp is `smoothstep( 0, MIST_FADE, height )` of a point's world height, which
 * on an upright card is exact; puffs are whole (their height is taken as 1).
 */
export const MIST_FADE = 0.5;

/** The share of a mist card's alpha at world height `h`: what HAZE_FRAG multiplies by, for the tests to pin. */
export function groundFade(h: number): number {
  return smoothstep(0, MIST_FADE, h);
}

/** A puff's most opaque (the mockup's smoke is 0.32 for C, from 22 puffs a column; here 14, so a little more). */
const PUFF_ALPHA = 0.4;

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** How low the sun is: 1 under a sun lower than 0.3 up the sky (dusk, dawn, the low days' ends), 0 over 0.6 (the day). */
const lowSun = (s: Sky): number => 1 - smoothstep(0.3, 0.6, s.sunDir.y);

/** The motes' brightness under `s`: 0.25 by day, 0.5 under a low sun, fading to none as the night comes. */
export function moteLevel(s: Sky): number {
  return mix(mix(MOTE_LEVEL.day, MOTE_LEVEL.dusk, lowSun(s)), MOTE_LEVEL.night, s.night);
}

/** How dark the world is under `s`, 0 by day to 1 at night and under a low sun: what the mist and the fire's own light on its smoke follow. */
export function darkness(s: Sky): number {
  return Math.max(s.night, lowSun(s));
}

/** The mist's alpha under `s`: a quarter of the larger of the night and the low sun, and none by day. */
export function mistLevel(s: Sky): number {
  return MIST_MAX * darkness(s);
}

export interface FireFx extends THREE.Group {}

/**
 * How a fire differs from the base's own: every field is optional and its default is the base's fire, so a call with none
 * (or `{}`) builds exactly the bytes it always did.
 */
export interface FireOpts {
  /**
   * Flames, embers and sparks only: no motes, no haze (so no smoke from the fire or a chimney, no mist cards, and the base's
   * trees are never read), no chimneys. The group holds two meshes, `fireFlames` and `fireSparks`, with the full set's own
   * programs (the same key, shader and uniforms), so it compiles nothing new. Default false.
   */
  trimmed?: boolean;
  /** Multiplies each flame card's `aScale` (0.5 to 1 as built), so its height (1.15 * aScale * k) and width. Default 1. */
  flameScale?: number;
  /**
   * The bed's size in metres: the embers lie within this far of the fire's middle (FIRE_BED.radius, 0.4, by default) and the
   * flame cards a square this wide round it (so within half of it along and across: 0.2 by default).
   */
  bed?: number;
  /**
   * The flames' colour where there is no bloom (Glow & colour off, as on Low) is the glow (0xff5a10 times FIRE_GLOW) times
   * this; where the bloom runs, the glow as built. Without the bloom each flame card is tone-mapped in its own shader and the
   * additive cards stack, so a big fire's flames wash out to a flat yellow; a gain under 1 keeps their orange. Written into
   * the flames' own uColor by graphics(v): uniforms only, nothing new compiled. Clamped to 0..1; NaN or anything not finite is
   * 1. Default 1 (the base's fire: the glow on every preset, the same bytes and values as before the option).
   */
  lowFlameGain?: number;
}

// --- The shaders ------------------------------------------------------------------------------------------------------

/** A number as a GLSL float literal. */
const f = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));

/** The fire's flicker in GLSL: pure/flicker.ts's sines. */
const FLICKER_GLSL = `float fireFlicker( float t ) {
	float k = 1.0;
${FLICKER_TERMS.map((k) => `	k += ${f(k.amp)} * sin( ${f(2 * Math.PI * k.hz)} * t + ${f(k.phase)} );`).join('\n')}
	return k;
}`;

/** A hash of two numbers into 0..1: each cycle of a spark takes its own start from it. */
const HASH_GLSL = `float hash21( vec2 p ) {
	return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
}`;

/** The camera's right, flattened to the ground: what a flame or a mist card spreads along, so it stands upright. */
const GROUND_RIGHT_GLSL = `vec3 groundRight() {
	vec3 r = vec3( viewMatrix[ 0 ][ 0 ], 0.0, viewMatrix[ 2 ][ 0 ] );
	float l = length( r );
	return l > 1e-4 ? r / l : vec3( 1.0, 0.0, 0.0 );
}`;

/** Fades a sprite out as it nears the eye, over `a`..`b` metres from it. */
const NEAR_GLSL = `float nearFade( float depth, float a, float b ) {
	return smoothstep( a, b, depth );
}`;

const PARS = `uniform float uTime;
attribute vec4 aSeed;
varying vec2 vUv;
varying vec4 vTint;
#include <fog_pars_vertex>`;

const FLAMES_VERT = `${PARS}
uniform float uLit;
attribute float aScale;
${FLICKER_GLSL}
${GROUND_RIGHT_GLSL}
void main() {
	float ph = aSeed.w * 10.0;
	// The mockup's flicker of each card, and the fire's own (pure/flicker.ts) over all.
	float k = ( 0.75 + 0.25 * sin( uTime * 9.0 + ph ) + 0.12 * sin( uTime * 23.0 + ph * 2.0 ) ) * fireFlicker( uTime );
	// Keep some flame visible above the raised logs even as all six cards dip.
	float w = 0.56 * aScale * ( 0.9 + 0.2 * k ), h = aScale * ( 0.37 + 0.93 * k );
	vec3 base = ( modelMatrix * vec4( aSeed.xyz, 1.0 ) ).xyz;
	// The foot sways a little; the tip wavers more, the higher up the card.
	float tip = position.y;
	float sway = sin( uTime * 5.0 + ph ) * 0.04 + sin( uTime * 7.3 + ph * 1.7 + tip * 3.0 ) * 0.1 * tip * tip * aScale;
	vec3 world = base + groundRight() * ( position.x * w + sway ) + vec3( 0.0, ( tip - 0.05 ) * h, 0.0 );
	vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
	gl_Position = projectionMatrix * mvPosition;
	vUv = uv;
	// Pass three upwards-moving phases to this card. Higher frequencies travel faster.
	vTint = vec4( k, fract( uTime * vec3( 1.45, 2.57, 3.84 ) + ph * vec3( 0.27, 1.19, 0.83 ) ) );
	// An unlit fire (uLit 0) draws no flames.
	if ( uLit <= 0.0 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
	#include <fog_vertex>
}`;

const FLAMES_FRAG = `uniform sampler2D uMap;
uniform vec3 uColor;
varying vec2 vUv;
varying vec4 vTint;
#include <fog_pars_fragment>
void main() {
	// Rounded waves with different slopes break each tongue into smaller rising curls.
	// The UV displacement vanishes at the card edges, with one sample and no per-pixel trigonometry.
	float x = vUv.x - 0.5, h = vUv.y;
	vec3 p = fract( h * vec3( 1.6, 2.54, 3.18 ) + x * vec3( 0.17, -0.61, 1.42 ) - vTint.yzw );
	vec3 wave = 8.0 * p * ( 1.0 - p ) - 1.0;
	float bend = h * ( 1.0 - 4.0 * x * x ) * ( 0.24 * wave.x + 0.11 * wave.y );
	float lift = h * ( 1.0 - h ) * ( 0.48 * wave.y + 0.32 * wave.z );
	vec4 t = texture2D( uMap, vec2( clamp( vUv.x + bend, 0.0, 1.0 ), h + lift ) );
	// Narrow gaps above the core let small fragments of flame detach from the tips as they rise.
	float tongue = 1.0 - smoothstep( 0.32, 0.83, h ) * smoothstep( 0.23, 0.98, wave.z );
	// A yellow-white core low over the coals, cooling to orange at the edges.
	float hot = t.a * ( 1.0 - h );
	vec3 heat = vec3( 1.0, 1.0 + 1.8 * hot, 1.0 + 3.5 * hot );
	gl_FragColor = vec4( t.rgb * uColor * heat * ( 0.7 + 0.3 * vTint.x ), t.a * tongue );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`;

const SPARKS_VERT = `#define SPARK_RISE ${f(FIRE_MOTION.sparkRise)}
#define MOTE_WANDER ${f(FIRE_MOTION.moteWanderXZ)}
#define MOTE_BOB ${f(FIRE_MOTION.moteBob)}
${PARS}
uniform float uMote;
uniform float uLit;
attribute float aKind;
${HASH_GLSL}
void main() {
	float ph = aSeed.w;
	vec3 base = ( modelMatrix * vec4( aSeed.xyz, 1.0 ) ).xyz;
	vec3 world = base;
	float size = 0.1;
	vec3 rgb = vec3( 0.0 );
	float alpha = 1.0;
	if ( aKind < 0.5 ) {
		// An ember on the logs: it pulses, each at its own rate.
		float pulse = 0.5 + 0.5 * sin( uTime * ( 1.5 + fract( ph * 7.7 ) * 2.5 ) + ph * 40.0 );
		size = 0.07 + 0.07 * fract( ph * 13.7 );
		rgb = vec3( 2.6, 0.7, 0.12 ) * ( 0.3 + 0.7 * pulse );
	} else if ( aKind < 1.5 ) {
		// A spark: up off the fire and gone, each cycle from its own place, drifting on the wind.
		float life = 1.2 + 1.6 * fract( ph * 7.31 );
		float cycle = floor( uTime / life + ph );
		float a = fract( uTime / life + ph );
		vec2 j = vec2( hash21( vec2( cycle, ph * 91.0 ) ), hash21( vec2( cycle, ph * 57.0 ) ) ) - 0.5;
		float rise = 1.0 - ( 1.0 - a ) * ( 1.0 - a );
		world += vec3( j.x * 0.4 + ( sin( uTime * 1.3 + ph * 50.0 ) * 0.5 + 0.9 * a ) * a, SPARK_RISE * rise, j.y * 0.4 + cos( uTime * 1.7 + ph * 31.0 ) * 0.4 * a );
		size = 0.05 * ( 1.0 - 0.5 * a );
		float fade = pow( 1.0 - a, 1.4 ) * smoothstep( 0.0, 0.06, a );
		rgb = vec3( 3.0, 1.1, 0.25 ) * fade;
	} else {
		// A mote adrift in the yard's light, wandering slowly, its light the sky's (uMote) and twinkling a little.
		float p = ph * 10.0;
		world += vec3( sin( uTime * 0.13 + p ) * MOTE_WANDER, sin( uTime * 0.21 + p * 2.0 ) * MOTE_BOB, cos( uTime * 0.11 + p ) * MOTE_WANDER );
		size = 0.08;
		rgb = vec3( 2.2, 1.9, 1.3 ) * uMote * ( 0.75 + 0.25 * sin( uTime * 1.3 + ph * 60.0 ) );
	}
	vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
	mvPosition.xy += position.xy * size;
	gl_Position = projectionMatrix * mvPosition;
	vUv = uv;
	// Near the eye a dot fades, so none ever fills the view.
	vTint = vec4( rgb, alpha * smoothstep( 0.3, 1.5, - mvPosition.z ) );
	// Not drawn at all: motes of a night with no light, the embers and sparks of an unlit fire (uLit 0), and any dot too faint to see.
	if ( ( aKind > 1.5 && uMote <= 0.0 ) || ( aKind < 1.5 && uLit <= 0.0 ) || max( max( vTint.r, vTint.g ), vTint.b ) * vTint.a < 0.004 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
	#include <fog_vertex>
}`;

const SPARKS_FRAG = `uniform sampler2D uMap;
varying vec2 vUv;
varying vec4 vTint;
#include <fog_pars_fragment>
void main() {
	vec4 t = texture2D( uMap, vUv );
	gl_FragColor = vec4( t.rgb * vTint.rgb, t.a * vTint.a );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`;

const HAZE_VERT = `#define PUFF_RISE ${f(FIRE_MOTION.puffRise)}
#define PUFF_LIFE ${f(FIRE_MOTION.puffLife)}
#define PUFF_ALPHA ${f(PUFF_ALPHA)}
#define FIRE_LIT ${f(FIRE_LIT)}
#define MIST_WIDTH ${f(FIRE_MOTION.mistWidth)}
#define MIST_HEIGHT ${f(FIRE_MOTION.mistHeight)}
${PARS}
varying float vH;
uniform float uMist;
uniform float uDark;
uniform float uLit;
attribute float aKind;
${GROUND_RIGHT_GLSL}
void main() {
	float ph = aSeed.w;
	vec3 origin = ( modelMatrix * vec4( aSeed.xyz, 1.0 ) ).xyz;
	vec4 mvPosition;
	float alpha;
	vec3 lift = vec3( 0.0 );
	vH = 1.0;
	bool mist = aKind > 0.5 && aKind < 1.5;
	if ( ! mist ) {
		// A puff of smoke: up from its source over its life, leaning off down the wind, growing, and fading in and out.
		float a = fract( uTime / PUFF_LIFE + ph );
		float age = a * PUFF_LIFE;
		vec3 world = origin + vec3( a * a * 3.5 + sin( age * 2.3 ) * 0.15, a * PUFF_RISE, a * 1.2 );
		float size = 0.6 + a * 3.2;
		mvPosition = viewMatrix * vec4( world, 1.0 );
		mvPosition.xy += position.xy * size;
		alpha = PUFF_ALPHA * smoothstep( 0.0, 0.08, a ) * ( 1.0 - smoothstep( 0.45, 1.0, a ) ) * smoothstep( 0.5, 3.0, - mvPosition.z );
		// The fire's own smoke (kind 2) is lit by the fire in the dark, warm and fading as it rises.
		if ( aKind > 1.5 ) lift = vec3( 1.0, 0.45, 0.15 ) * FIRE_LIT * uDark * pow( 1.0 - smoothstep( 0.0, 0.35, a ), 2.0 ) * uLit;
	} else {
		// A card of mist, lying low and wide, drifting a little; it keeps its feet on the ground and turns to the eye.
		float p = ph * 30.0;
		vec3 world = origin + vec3( sin( uTime * 0.05 + p ) * 0.6, 0.0, cos( uTime * 0.04 + p ) * 0.6 );
		world += groundRight() * position.x * MIST_WIDTH + vec3( 0.0, position.y * MIST_HEIGHT, 0.0 );
		vH = world.y; // the card's height at this corner: clear at the ground (HAZE_FRAG)
		mvPosition = viewMatrix * vec4( world, 1.0 );
		alpha = uMist * smoothstep( 1.0, 4.0, - mvPosition.z );
	}
	gl_Position = projectionMatrix * mvPosition;
	vUv = uv;
	vTint = vec4( lift, alpha );
	// Not drawn at all: mist of a day with none, and any puff or card too faint to see.
	if ( ( mist && uMist <= 0.0 ) || alpha < 0.004 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
	#include <fog_vertex>
}`;

const HAZE_FRAG = `#define SMOKE_GREY ${f(SMOKE_GREY)}
#define SMOKE_GAIN ${f(SMOKE_GAIN)}
#define MIST_FADE ${f(MIST_FADE)}
uniform sampler2D uMap;
varying vec2 vUv;
varying vec4 vTint;
varying float vH;
#include <fog_pars_fragment>
void main() {
	// The scene fog colour, as three hands it over (in the output space: decoded when that is not linear, as fogFirst does),
	// so the haze follows the sky and the story's dark; greyed a little and dimmed, so smoke reads.
	// (three declares that uniform only where the scene has fog: with none, a plain grey.)
#ifdef USE_FOG
	vec3 haze = fogColor;
	if ( linearToOutputTexel( vec4( 0.5 ) ).r != 0.5 ) haze = sRGBTransferEOTF( vec4( fogColor, 1.0 ) ).rgb;
#else
	vec3 haze = vec3( 0.7 );
#endif
	haze = mix( haze, vec3( dot( haze, vec3( 0.2126, 0.7152, 0.0722 ) ) ), SMOKE_GREY ) * SMOKE_GAIN;
	gl_FragColor = vec4( haze + vTint.rgb, texture2D( uMap, vUv ).a * vTint.a * smoothstep( 0.0, MIST_FADE, vH ) );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`;

// --- The build --------------------------------------------------------------------------------------------------------

/** A quad of side 1: centred on its middle, or standing on its foot (its bottom edge at 0, its top at 1). */
function quad(foot: boolean): THREE.BufferGeometry {
  const y0 = foot ? 0 : -0.5, y1 = foot ? 1 : 0.5;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, y0, 0, 0.5, y0, 0, -0.5, y1, 0, 0.5, y1, 0], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  geo.setIndex([0, 1, 2, 2, 1, 3]);
  return geo;
}

/** Three's fog uniforms (copies), for a ShaderMaterial that fogs. */
const fogUniforms = (): Record<string, THREE.IUniform> => THREE.UniformsUtils.clone(THREE.UniformsLib.fog);

interface Parts {
  name: string;
  foot: boolean;
  count: number;
  vertexShader: string;
  fragmentShader: string;
  additive: boolean;
  uniforms: Record<string, THREE.IUniform>;
  order: number;
  attributes: Record<string, { itemSize: number; data: number[] }>;
}

/** One of the three meshes: its quad, its per-instance attributes and its shader, culled by nothing, casting nothing. */
function sprites(p: Parts): THREE.InstancedMesh {
  const geo = quad(p.foot);
  for (const [name, a] of Object.entries(p.attributes)) {
    geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(a.data), a.itemSize));
  }
  const material = new THREE.ShaderMaterial({
    uniforms: { ...fogUniforms(), ...p.uniforms },
    vertexShader: p.vertexShader,
    fragmentShader: p.fragmentShader,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    // Every quad faces the eye counter-clockwise; a transparent DoubleSide would be drawn twice (BackSide, then FrontSide).
    side: THREE.FrontSide,
    blending: p.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    fog: true,
  });
  // One program a kind of sprite, whatever the version of three does with a shader's text (P5).
  material.customProgramCacheKey = () => p.name;
  const mesh = new THREE.InstancedMesh(geo, material, p.count);
  mesh.name = p.name;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  // The sprites move in the shader, far from any box three would measure once (P4); and nothing picks them.
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.renderOrder = p.order;
  return mesh;
}

/**
 * The fire at `at.fire` and smoke from each of `at.chimneys` (the tops of their stacks), over `s`'s sprite sets (the
 * session's by default). `at.mist` is where mist may lie, as points on the ground: a seeded pick of FX.mist of them (a card
 * a little off each, none twice while there are enough points); the base's trees (core/baseLayout) if it is left out.
 * Everything is placed in the group's own frame, so keep the group at the origin. It draws as High until told the graphics
 * values, lit, and as the sky it was last told; it hears the first two through makeAware, and `setFireLit` is the third.
 * `opts` (FireOpts) trims and sizes it for a fire that is not the base's; the flames, embers and sparks of a trimmed set come
 * from the same seeded sequence as the full set's, so they are the same sprites.
 */
export function buildFireFx(at: { fire: Vec3; chimneys: readonly Vec3[]; mist?: readonly Vec3[] }, s: Surfaces = sessionSurfaces(), opts: FireOpts = {}): FireFx {
  const R = mulberry32(0x0f1e), { fire } = at, M = FIRE_MOTION;
  const { trimmed = false, flameScale = 1, bed = FIRE_BED.radius, lowFlameGain = 1 } = opts;
  const lowGain = Number.isFinite(lowFlameGain) ? Math.min(1, Math.max(0, lowFlameGain)) : 1;
  const flame = s.set('flame').map, dot = s.set('softdot').map;

  // The flames: six cards a little round the fire's middle, each its own size and phase.
  const flames = { seed: [] as number[], scale: [] as number[] };
  for (let i = 0; i < FLAMES; i++) {
    flames.seed.push(fire.x + (R() - 0.5) * bed, fire.y + 0.06, fire.z + (R() - 0.5) * bed, R());
    flames.scale.push((0.5 + R() * 0.5) * flameScale);
  }

  // The sparks' mesh: embers on the logs, then sparks off the flames, then motes round the yard.
  const sparks = { seed: [] as number[], kind: [] as number[] };
  for (let i = 0; i < FX.embers; i++) {
    const a = R() * Math.PI * 2, r = bed * Math.sqrt(R());
    sparks.seed.push(fire.x + Math.cos(a) * r, fire.y + FIRE_BED.low + R() * (FIRE_BED.high - FIRE_BED.low), fire.z + Math.sin(a) * r, R());
    sparks.kind.push(0);
  }
  for (let i = 0; i < FX.sparks; i++) {
    sparks.seed.push(fire.x, fire.y + 0.3, fire.z, R());
    sparks.kind.push(1);
  }
  const reach = M.moteReach - M.moteWanderXZ * Math.SQRT2;
  for (let i = 0; i < (trimmed ? 0 : FX.motes); i++) {
    const a = R() * Math.PI * 2, r = reach * Math.sqrt(R());
    sparks.seed.push(fire.x + Math.cos(a) * r, fire.y + M.moteBob + R() * (M.moteTop - 2 * M.moteBob), fire.z + Math.sin(a) * r, R());
    sparks.kind.push(2);
  }

  // The haze: puffs from the fire (over the flames) and each chimney, their phases spread over a life, then mist cards. A
  // trimmed set has none: no puffs, no chimneys, no mist, and the places below (the base's trees) are never read.
  const haze = { seed: [] as number[], kind: [] as number[] };
  const sources: Vec3[] = trimmed ? [] : [{ x: fire.x, y: fire.y + M.smokeFoot, z: fire.z }, ...at.chimneys];
  sources.forEach((o, k) => {
    for (let i = 0; i < FX.puffs; i++) {
      haze.seed.push(o.x, o.y, o.z, ((i + R() * 0.3) / FX.puffs + k * 0.37) % 1);
      haze.kind.push(k === 0 ? 2 : 0); // the fire's smoke is kind 2: the fire lights it
    }
  });
  // The mist: a partial shuffle of the candidate places (the trees', or the caller's) takes FX.mist of them, a card lying a
  // little off each; with fewer places than cards the shuffle goes round again.
  const places: readonly Vec3[] = trimmed ? [] : at.mist && at.mist.length > 0 ? at.mist : TREES.length > 0 ? TREES.map((t) => ({ x: t.x, y: 0, z: t.z })) : [fire];
  const order = places.map((_, i) => i);
  for (let i = 0; i < (trimmed ? 0 : FX.mist); i++) {
    const k = i % order.length;
    if (k === 0) for (let j = order.length - 1; j > 0; j--) { const m = Math.floor(R() * (j + 1)); [order[j], order[m]] = [order[m], order[j]]; }
    const o = places[order[k]];
    haze.seed.push(o.x + (R() * 2 - 1) * M.mistJitter, o.y + 0.25 + R() * (M.mistTop - 0.25 - 0.01), o.z + (R() * 2 - 1) * M.mistJitter, R());
    haze.kind.push(1);
  }
  const hazeTotal = haze.kind.length, sparksTotal = sparks.kind.length;

  // The glow: the flames' colour in linear light, 0xff5a10 times FIRE_GLOW (FIRE_GLOW's note says what the bloom makes of it).
  // Kept apart from the uniform's own Color, which graphics(v) writes from it (lowFlameGain).
  const glow = new THREE.Color(0xff5a10).multiplyScalar(FIRE_GLOW);
  const flamesMesh = sprites({
    name: 'fireFlames', foot: true, count: FLAMES, vertexShader: FLAMES_VERT, fragmentShader: FLAMES_FRAG, additive: true, order: 2,
    uniforms: { uTime: WIND.uTime, uMap: { value: flame }, uColor: { value: glow.clone() }, uLit: { value: 1 } },
    attributes: { aSeed: { itemSize: 4, data: flames.seed }, aScale: { itemSize: 1, data: flames.scale } },
  });
  const sparksMesh = sprites({
    name: 'fireSparks', foot: false, count: sparksTotal, vertexShader: SPARKS_VERT, fragmentShader: SPARKS_FRAG, additive: true, order: 3,
    uniforms: { uTime: WIND.uTime, uMap: { value: dot }, uMote: { value: MOTE_LEVEL.day }, uLit: { value: 1 } },
    attributes: { aSeed: { itemSize: 4, data: sparks.seed }, aKind: { itemSize: 1, data: sparks.kind } },
  });
  const hazeMesh = trimmed ? null : sprites({
    name: 'fireHaze', foot: false, count: hazeTotal, vertexShader: HAZE_VERT, fragmentShader: HAZE_FRAG, additive: false, order: 1,
    uniforms: { uTime: WIND.uTime, uMap: { value: dot }, uMist: { value: 0 }, uDark: { value: 0 }, uLit: { value: 1 } },
    attributes: { aSeed: { itemSize: 4, data: haze.seed }, aKind: { itemSize: 1, data: haze.kind } },
  });
  const flameColor = (flamesMesh.material as THREE.ShaderMaterial).uniforms.uColor.value as THREE.Color;
  const uSparks = (sparksMesh.material as THREE.ShaderMaterial).uniforms, uHaze = hazeMesh ? (hazeMesh.material as THREE.ShaderMaterial).uniforms : null;

  const g = new THREE.Group() as FireFx;
  g.name = 'fireFx';
  if (hazeMesh) g.add(hazeMesh);
  g.add(flamesMesh, sparksMesh);
  let mote: number = MOTE_LEVEL.day; // the motes' level the sky last wrote: what a story scene's dim scales
  return makeAware(g, {
    // Runs every frame the sky changes: it writes into numbers that are there already, and makes nothing. (The haze's colour is
    // the scene's fog colour, which three hands the shader itself.)
    sky(sky) {
      if (uHaze) {
        uHaze.uMist.value = mistLevel(sky);
        uHaze.uDark.value = darkness(sky);
      }
      mote = moteLevel(sky);
      uSparks.uMote.value = mote;
    },
    // A story scene's dark, after the sky on the same frame: the motes' own glow goes down with the scene's lights. Written from
    // the sky's level, never multiplied in, so it cannot compound. The smoke and the mist need nothing: their colour is the
    // fog's, which the scene dims itself. The fire's flames, embers and sparks are its own light, as the campfire's lamp is.
    dim(k) {
      uSparks.uMote.value = mote * k;
    },
    // Low draws the flames and the embers; High everything. Counts and one colour: the same meshes and materials, always shown.
    // The flames are the glow where the bloom runs and the glow times lowFlameGain where it does not. The bloom is Glow &
    // colour: gfx/finishPlan's `finishPlan` hands the plan `glow: v.glow`, and `Finish.apply` turns the bloom pass on or off
    // by it. The scene's `applyGraphicsNow` tells the aware things the values as drawn, their glow the plan's, so a device
    // with no half-float targets (drawn direct, no bloom, whatever was chosen) is heard with glow false and lowers them too.
    // Copied from the glow each time, never multiplied in, so it cannot compound; with the default 1 it is the glow, exactly.
    graphics(v) {
      const high = v.fx === 'high';
      sparksMesh.count = high ? sparksTotal : FX.embers;
      if (hazeMesh) hazeMesh.count = high ? hazeTotal : 0;
      flameColor.copy(glow).multiplyScalar(v.glow ? 1 : lowGain);
    },
  });
}

/**
 * Lights or darkens the fire: 1 (as built) draws it all; 0 draws no flames, embers or sparks, and the fire's smoke takes
 * no light from it. The motes, the mist and the smoke itself are the sky's. It writes one number into each mesh the set has
 * (three in the full set, two in a trimmed one, which has no smoke), already there, and makes nothing, and every program holds
 * the uniform from the start, so no program is built later. Task 13 says when.
 * `graphics()` owns `fireSparks.count`, which the motes share; nothing else sets it.
 */
export function setFireLit(fx: FireFx, lit: number): void {
  for (let i = 0; i < fx.children.length; i++) ((fx.children[i] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.uLit.value = lit;
}
