import * as THREE from 'three';
import type { Palette } from '../../people/bodies';
import { FEATURE_COLOUR } from '../characters';
import type { LayeredMaps } from '../figure/bodyMaterial';
import { TERMINATOR_FUNCTION, TERMINATOR_UNIFORM, TERM_K, terminatorShadowmapVertex } from '../figure/terminator';
import type { ATTIRE_LAYERS } from '../gfx/paint/peopleSets';
import { sessionSurfaces } from '../gfx/surfaces';
import { HUMAN_ROLES, type HumanRole } from './prepare';

// Look B on a new person (the people mockup's variant B, docs/superpowers/specs/2026-11-30-people-gta): one
// MeshPhysicalMaterial per person, every one with the same onBeforeCompile text and program key, so all of them share
// one program and each person's LOD is one draw. The shader takes each vertex's look from its role part (prepare's
// `part`, HUMAN_ROLES order): skin, hair and the three cloths read the attire set's layer (its weave, twill and leather
// for the cloths) in the part's own UVs, in tiles of the set's metres; the features (brows and lash lines) and the eyes
// are painted in the shader. Nothing is a texture of its own: the mockup's fold map, sculpted hair and iris are painted
// in code here, and its face, which it painted from the rest-pose position of the pack's cube head, is painted in the
// head's UVs (MakeHuman's layout, the same on every body: FACE_UV). The blink and the jaw (prepare's deltas) and the
// eyes' gaze move the vertices in bind space before skinning, in the colour pass and the shadow pass alike.
// Per-person data are uniforms only (a define would key a program of its own); Low's one define is everyone's.

/** Every person's customProgramCacheKey: one program for all of them, keyed apart from every other material's. */
export const HUMAN_PROGRAM = 'humanBodyB';
/** Every person's depth material's key: one shadow program for all of them. */
export const HUMAN_DEPTH_PROGRAM = 'humanBodyBDepth';

/** A person's look beyond the palette, each 0..1, from people.json: its macros' age and its look fields. */
export interface HumanLook {
  readonly age: number;
  readonly stubble: number;
  readonly ageLines: number;
  readonly dirt: number;
  /** The skin's undertone: 0 olive (the mockup's Mara), 1 ruddy (its Bram). */
  readonly undertone: number;
}

/** The holders a person's face moves by: the blink and the jaw, 0..1, and the gaze, (yaw, pitch) in radians. */
export interface HumanUniforms {
  readonly blink: { value: number };
  readonly jaw: { value: number };
  /** x: yaw, + turns the eyes toward the body's +x (its own left); y: pitch, + looks up. Clamped to ±0.35 and ±0.25. */
  readonly gaze: { value: THREE.Vector2 };
}

const SLOTS = HUMAN_ROLES.length;
const PART = (r: HumanRole): number => HUMAN_ROLES.indexOf(r);
const SKIN = PART('skin');
const HAIR = PART('hair');
const EYES = PART('eyes');
const FEATURES = PART('features');
/**
 * The attire set's layer each layered role reads, by name (ATTIRE_LAYERS, gfx/paint/peopleSets.ts): skin and hair
 * their own, the three cloths the weave, twill and leather. The shader reads layer min(part, LAYERED - 1), so these
 * roles come first in HUMAN_ROLES, in ATTIRE_LAYERS's order; the parts after them read none of their own. The cloths
 * are the parts after hair, up to LAST_CLOTH. tests/render/human/lookB.test.ts pins both orders.
 */
export const HUMAN_ROLE_LAYERS = Object.freeze({
  skin: 'skin', hair: 'hair', shirt: 'weave', trousers: 'twill', accent: 'leather',
} as const satisfies Partial<Record<HumanRole, (typeof ATTIRE_LAYERS)[number]>>);
const LAYERED = Object.keys(HUMAN_ROLE_LAYERS).length;
const LAST_CLOTH = PART('accent');

/** The eyes' white (the mockup's B). */
export const EYE_WHITE = 0xe2dbd0;
/**
 * The iris's colour: people.json gives none yet, so every person has the mockup's default eye (0x3a2414, a dark brown,
 * the commonest iris), lifted by B's 1.35.
 */
export const IRIS_COLOUR = 0x3a2414;
const IRIS_LIFT = 1.35;
/** The iris's half-angle off the eye's ahead (+z in bind space): the recipe's `iris` (tools/people/people.json). */
export const IRIS_DEGREES = 30;
const PUPIL = 0x040302;
const DIRT_COLOUR = 0x5a4a36;
const SPARE_COLOUR = 0x808080;
/** The hair's anisotropy (the mockup's B hair): 0 on Low, where the program has none. */
const HAIR_ANISOTROPY = 0.6;

/** The eyes' glints' brightness, one holder for every person: the mockup's by time of day, day to start. */
export const HUMAN_GLINT: THREE.IUniform<number> = { value: 2.2 };
export const HUMAN_GLINT_BY_TIME = Object.freeze({ day: 2.2, dusk: 1.4, night: 0.6 });

/** The undertone's ends, multipliers of the palette's skin (linear): the mockup's Mara (olive) and Bram (ruddy). */
const OLIVE = [0.99, 1.01, 0.95] as const;
const RUDDY = [1.05, 0.97, 0.94] as const;
/** The colour light turns as it wraps past the terminator: the mockup's darkest skin's and lightest's. */
const SCATTER_DARK = [0.8, 0.34, 0.24] as const;
const SCATTER_LIGHT = [1.0, 0.4, 0.3] as const;

/**
 * A role's look: the mockup's naturalMat, as its realMat (B) changes it. `rough` times the attire map's (skin, hair,
 * cloth); `normal` the attire normal map's strength. The sheen colour is mix(part colour, sheenTo, sheenMix) · sheen
 * (linear); the specular is three's F0 0.04 · mix(part colour, white, specWhite) · spec, F90 spec. The cloth's fold
 * map's scale (over the attire tile) and strength, and its edge wear.
 */
interface PartLook {
  rough: number; normal: number; sheen: number; sheenRough: number; sheenTo: readonly [number, number, number]; sheenMix: number;
  spec: number; specWhite: number; foldScale: number; foldK: number; wear: number;
}
const PLAIN = { sheen: 0, sheenRough: 0, sheenTo: [0, 0, 0], sheenMix: 0, spec: 1, specWhite: 1, foldScale: 1, foldK: 0, wear: 0 } as const;
const WHITE = [1, 1, 1] as const;
const PART_LOOK: Readonly<Record<HumanRole, PartLook>> = Object.freeze({
  skin: { ...PLAIN, rough: 0.5, normal: 0.3, sheen: 0.25, sheenRough: 0.5, sheenTo: [0.9, 0.4, 0.3], sheenMix: 0.5, spec: 0.5 },
  hair: { ...PLAIN, rough: 1, normal: 1.1, sheen: 0.55, sheenRough: 0.32, sheenTo: WHITE, sheenMix: 0.35, spec: 0.85, specWhite: 0.55 },
  shirt: { ...PLAIN, rough: 1, normal: 1, sheen: 0.9, sheenRough: 0.7, sheenTo: WHITE, sheenMix: 0.45, spec: 0.3, foldScale: 0.32, foldK: 0.5, wear: 0.55 },
  trousers: { ...PLAIN, rough: 1, normal: 1, sheen: 0.6, sheenRough: 0.75, sheenTo: WHITE, sheenMix: 0.35, spec: 0.3, foldScale: 0.32, foldK: 0.6, wear: 0.55 },
  accent: { ...PLAIN, rough: 1, normal: 1, foldScale: 0.6, foldK: 0.15, wear: 0.9 }, // leather: its clearcoat dropped (F4)
  features: { ...PLAIN, rough: 0.35, normal: 0 },
  eyes: { ...PLAIN, rough: 0.22, normal: 0 }, // the white's; the iris 0.3, the pupil 0.2 (their clearcoats dropped)
  spare: { ...PLAIN, rough: 0.6, normal: 0 },
});
/**
 * The mockup's fold map as a height: its normal map is pbr(512, foldP(), 30) over one fold tile (the attire tile over
 * foldScale), so a unit of its height is 2 · 30 texels' worth of slope: 60 · 0.25 m / 512 / foldScale metres.
 */
const FOLD_METRES = (60 * 0.25) / 512;
/** The sculpted hair's clump ridges (hairBP's 0.9 · ridge, pbr strength 4, normalScale 1.1), metres of height. */
const HAIR_RIDGE = 0.9 * ((2 * 4 * 0.25) / 512) * 1.1;

// ---- The face, in the head's UVs ----------------------------------------------------------------------------------------

/**
 * The face's regions, in MakeHuman's UV layout (every body's), measured on Bram (public/humans/bram.glb, LOD0), each
 * the mockup's B region (its rest-pose cube head) put where the same feature is on his face. The head island holds the
 * face, chin to hairline, ear to ear: its frame is (across, down) = (|v − mid|, u), across growing out from the face's
 * midline both ways, down from the hairline to the chin. A region is [across, down, its radius across, down]; a span is
 * [from, to] in one of them; a gate [a, b, c, d] rises from a to b and falls from c to d. The lids are islands of their
 * own (one a side), put into the head's frame by an affine map (fitted on their outward vertices, 1.4 mm rms) and held
 * to the lids' own part of it; the mouth's inside is an island of its own, darkened (the right hand's island reaches into
 * its box: the rest-pose x tells them apart).
 */
export const FACE_UV = Object.freeze({
  island: { u0: 0.79, mid: 0.5168, half: 0.345 },
  lids: [
    { u0: 0.005, u1: 0.082, v0: 0.36, v1: 0.46, ax: [-1.98316, -0.11973, 0.16505], u: [-0.46834, 2.73117, -0.26582] }, // −x
    { u0: 0.082, u1: 0.16, v0: 0.36, v1: 0.46, ax: [1.98316, -0.11967, -0.15816], u: [0.46834, 2.73119, -0.34215] }, // +x
  ],
  /** Where a lid lies in the head's frame: [across from, to, down from, to]. */
  lidFrame: [0.012, 0.052, 0.82, 0.856],
  mouth: { u0: 0.758, u1: 0.924, v0: 0.864, v1: 0.988, rest: 0.2 },
  /** The face's front: full to the first, none past the second (the mockup's z gate). */
  front: [0.09, 0.14],
  /** The lower face's reach round the jaw, for stubble and the shade under the cheek. */
  side: [0.22, 0.3],
  socket: [0.0318, 0.8316, 0.0134, 0.0242],
  blush: [0.0328, 0.8796, 0.0152, 0.0133],
  hollow: [0.0512, 0.8947, 0.0255, 0.0103],
  lips: [0, 0.908, 0.026, 0.0125],
  /** The lower face's shade: none above the first, full below the second. */
  lower: [0.9214, 0.9575],
  /**
   * Stubble's top line: `top[0]` under the nose to `top[1]` at the cheek, between `knee`, then rising `back` an across
   * toward the ear; it fades in over `fade` below the line, and out between `chin` (under the chin).
   */
  stubble: { top: [0.8835, 0.8602], knee: [0.028, 0.075], back: 0.2, fade: 0.011, chin: [0.9439, 0.9929] },
  /** The laugh lines: from `u[0]` (by the nose) to `u[1]` (by the mouth), across `ax[0] + ax[1] · t^1.3`. */
  nasolabial: { u: [0.8782, 0.9164], ax: [0.0236, 0.0269], width: [0.0013, 0.0047], gate: [0.8757, 0.8824, 0.9124, 0.9244] },
  /** The frown line: across `ax + slope · (down − u0)`, between the brows. */
  frown: { ax: 0.0041, slope: -0.107, u0: 0.8312, width: [0.00034, 0.00135], gate: [0.8163, 0.82, 0.8278, 0.8312] },
  /** Two lines across the forehead, wobbling by `wobble` [height, and two frequencies], fading out across `fade`. */
  forehead: { u: [0.814, 0.8084], wobble: [0.00068, 92.6, 75.8], width: [0.00023, 0.0009], fade: [0.0216, 0.0374] },
  /** Three lines fanning from the eye's outer corner (`ax0`, `u0`), `slope` down an across, within the gate across. */
  crowsFeet: { gate: [0.046, 0.05, 0.06, 0.065], ax0: 0.045, u0: 0.833, slope: 0.64, width: [0.00058, 0.002] },
  /** The T-zone, a little glossier: [across, down, radii]. */
  tzone: [0, 0.8359, 0.0145, 0.067],
});

/** The brow cards (MakeHuman's eyebrow001): the +x brow's middle and half-width in v by u, polynomials fitted to the
 * texture's alpha; the −x brow is the +x one mirrored in u and moved up by `mirrorV` (0.010 at worst). */
const BROW = Object.freeze({
  centre: [0.4324, -0.3918, 0.5847, -0.4139, 0.317],
  halfWidth: [0.049, -0.1349, 0.1925, -0.1525, 0.0526],
  mirrorV: 0.268,
});
/**
 * The upper lash cards (MakeHuman's eyelashes01): their u runs from the inner corner (u0) to the outer (u1); look B's
 * lash line (the mockup's stroke along the lid, thicker to the outer corner, its tip thinned) keeps the card's rows from
 * the root (aLash 0) to `band(s)` of the way to the tip.
 */
const LASH = Object.freeze({ u0: 0.067, u1: 0.725 });

// ---- The shader text: the same for everyone ----------------------------------------------------------------------------

/** A number as a GLSL float literal. */
const f = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));
const v2 = (a: readonly number[]): string => `vec2( ${a.map(f).join(', ')} )`;
const v3 = (a: readonly number[]): string => `vec3( ${a.map(f).join(', ')} )`;
const v4 = (a: readonly number[]): string => `vec4( ${a.map(f).join(', ')} )`;
const linear = (hex: number): number[] => new THREE.Color(hex).toArray();
const looks = <K extends keyof PartLook>(key: K): PartLook[K][] => HUMAN_ROLES.map((r) => PART_LOOK[r][key]);
const floats = (name: string, values: readonly number[]): string =>
  `const float ${name}[ ${values.length} ] = float[ ${values.length} ]( ${values.map(f).join(', ')} );`;
const vec3s = (name: string, values: readonly (readonly number[])[]): string =>
  `const vec3 ${name}[ ${values.length} ] = vec3[ ${values.length} ]( ${values.map(v3).join(', ')} );`;
const poly = (x: string, k: readonly number[]): string =>
  `( ${f(k[0])} + ${x} * ( ${f(k[1])} + ${x} * ( ${f(k[2])} + ${x} * ( ${f(k[3])} + ${x} * ${f(k[4])} ) ) ) )`;

/** The gaze's turn, for the colour pass and the shadow pass: yaw about y, after pitch about x, each clamped. */
const GAZE_FUNCTION = /* glsl */ `
mat3 humanGazeMatrix( vec2 gaze ) {
	float yaw = clamp( gaze.x, -0.35, 0.35 );
	float pitch = clamp( gaze.y, -0.25, 0.25 );
	float cy = cos( yaw ), sy = sin( yaw ), cp = cos( pitch ), sp = sin( pitch );
	return mat3( cy, 0.0, - sy, 0.0, 1.0, 0.0, sy, 0.0, cy ) * mat3( 1.0, 0.0, 0.0, 0.0, cp, - sp, 0.0, sp, cp );
}`;

const MOTION_DECLARATIONS = /* glsl */ `
attribute float part;
attribute vec3 blinkDelta;
attribute vec3 jawDelta;
attribute vec3 eyeCentre;
uniform float uBlink;
uniform float uJaw;
uniform vec2 uGaze;
${GAZE_FUNCTION}`;

/** The part, rounded: an Uint8 attribute reaches the shader as a float. */
const PART_LINE = `int humanPart = clamp( int( part + 0.5 ), 0, ${SLOTS - 1} );`;

/** After begin_vertex, in bind space: the blink and jaw deltas, then the eyes turned about their centres. */
const MOTION = /* glsl */ `
transformed += blinkDelta * uBlink + jawDelta * uJaw;
if ( humanPart == ${EYES} ) {
	transformed = eyeCentre + humanGazeMatrix( uGaze ) * ( transformed - eyeCentre );
}`;

const VERTEX_DECLARATIONS = /* glsl */ `${MOTION_DECLARATIONS}
attribute float aHem;
attribute float aCard;
attribute float aLash;
varying float vPart;
varying float vHem;
varying float vCard;
varying float vLash;
varying vec3 vRest;
varying vec3 vEyeDir;
${TERMINATOR_UNIFORM}
${TERMINATOR_FUNCTION}`;

/** After beginnormal_vertex (before skinning): the part and the bind pose for the fragment; an eye's normal turned. */
const VERTEX_NORMAL = /* glsl */ `
${PART_LINE}
vPart = float( humanPart );
vHem = aHem;
vCard = aCard;
vLash = aLash;
vRest = position; // the bind pose: the paint stays on the body as it moves
vEyeDir = position - eyeCentre; // an eye's own direction, before the gaze turns it: the iris turns with the eye
if ( humanPart == ${EYES} ) {
	objectNormal = humanGazeMatrix( uGaze ) * objectNormal;
}`;

const F = FACE_UV;
const [LID_L, LID_R] = F.lids;
const box = (b: { u0: number; u1: number; v0: number; v1: number }): string => v4([b.u0, b.u1, b.v0, b.v1]);
/** A lid's place in the head's frame, held to its own part of it (the lid folds into the socket past its front). */
const LID_MIN = v2([F.lidFrame[0], F.lidFrame[2]]);
const LID_MAX = v2([F.lidFrame[1], F.lidFrame[3]]);

const FRAGMENT_DECLARATIONS = /* glsl */ `
uniform sampler2DArray uAttireMap;
uniform sampler2DArray uAttireNormal;
uniform sampler2DArray uAttireRough;
uniform vec3 uRole[ ${SLOTS} ];
uniform float uTile[ ${SLOTS} ];
uniform vec3 uIris;
uniform vec3 uScatter;
uniform vec3 uStubbleCol;
uniform vec3 uLip;
uniform float uStubble;
uniform float uAgeLines;
uniform float uBlush;
uniform float uDirt;
uniform float uGlint;
varying float vPart;
varying float vHem;
varying float vCard;
varying float vLash;
varying vec3 vRest;
varying vec3 vEyeDir;
// The skin's weight in the wrapped diffuse (RE_Direct_Physical reads it): set in main, 1 on skin.
float humanSkinW = 0.0;
${floats('PART_ROUGH', looks('rough'))}
${floats('PART_NORMAL', looks('normal'))}
${floats('PART_SHEEN', looks('sheen'))}
${floats('PART_SHEEN_ROUGH', looks('sheenRough'))}
${vec3s('PART_SHEEN_TO', looks('sheenTo'))}
${floats('PART_SHEEN_MIX', looks('sheenMix'))}
${floats('PART_SPEC', looks('spec'))}
${floats('PART_SPEC_WHITE', looks('specWhite'))}
${floats('PART_FOLD_SCALE', looks('foldScale'))}
${floats('PART_FOLD_K', looks('foldK'))}
${floats('PART_WEAR', looks('wear'))}
// The mockup's noise: a hash on a lattice, smoothly mixed.
float humanHash( vec3 p ) {
	p = fract( p * 0.1031 );
	p += dot( p, p.zyx + 31.32 );
	return fract( ( p.x + p.y ) * p.z );
}
float humanNoise( vec3 p ) {
	vec3 i = floor( p );
	vec3 q = fract( p );
	q = q * q * ( 3.0 - 2.0 * q );
	float a = mix( mix( humanHash( i ), humanHash( i + vec3( 1.0, 0.0, 0.0 ) ), q.x ), mix( humanHash( i + vec3( 0.0, 1.0, 0.0 ) ), humanHash( i + vec3( 1.0, 1.0, 0.0 ) ), q.x ), q.y );
	float b = mix( mix( humanHash( i + vec3( 0.0, 0.0, 1.0 ) ), humanHash( i + vec3( 1.0, 0.0, 1.0 ) ), q.x ), mix( humanHash( i + vec3( 0.0, 1.0, 1.0 ) ), humanHash( i + vec3( 1.0, 1.0, 1.0 ) ), q.x ), q.y );
	return mix( a, b, q.z );
}
// A height h (metres) bumped onto the view-space normal from its screen derivatives (the mockup's ppBump). Called at
// the top level only: its derivatives need every fragment of the quad.
vec3 humanBump( vec3 n, float h ) {
	vec3 p = - vViewPosition;
	vec3 sx = dFdx( p );
	vec3 sy = dFdy( p );
	vec3 r1 = cross( sy, n );
	vec3 r2 = cross( n, sx );
	float det = dot( sx, r1 );
	vec3 g = sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 );
	vec3 o = abs( det ) * n - g;
	return dot( o, o ) > 1e-24 ? normalize( o ) : n;
}
bool humanInBox( vec2 uv, vec4 b ) {
	return uv.x >= b.x && uv.x <= b.y && uv.y >= b.z && uv.y <= b.w;
}`;

/** In three's RE_Direct_Physical: its diffuse line, and for skin the light wrapped past the terminator and reddened. */
const THREE_DIFFUSE = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );';
const SKIN_DIFFUSE = /* glsl */ `float humanNdl = dot( geometryNormal, directLight.direction );
	float humanLit = saturate( humanNdl );
	float humanWrap = saturate( ( humanNdl + 0.5 ) / 1.5 );
	vec3 humanTint = mix( uScatter, vec3( 1.0 ), smoothstep( 0.0, 0.35, humanNdl ) );
	vec3 humanWrapped = directLight.color * ( humanLit * humanTint + ( humanWrap - humanLit ) * uScatter );
	reflectedLight.directDiffuse += mix( irradiance, humanWrapped, humanSkinW ) * diffuseBRDF * ( 1.0 - F );`;

/** The face (skin on the head's, a lid's or the mouth's island): the mockup's SKIN_ALBEDO and SKIN_ROUGH, in UVs. */
const FACE = /* glsl */ `
		// The face, in the head's frame: ( across from the midline, down from the hairline ).
		vec2 humanFa = vec2( -1.0 );
		if ( vUv.x > ${f(F.island.u0)} && abs( vUv.y - ${f(F.island.mid)} ) < ${f(F.island.half)} ) {
			humanFa = vec2( abs( vUv.y - ${f(F.island.mid)} ), vUv.x );
		} else if ( humanInBox( vUv, ${box(LID_L)} ) ) {
			humanFa = clamp( vec2( dot( vec3( vUv, 1.0 ), ${v3(LID_L.ax)} ), dot( vec3( vUv, 1.0 ), ${v3(LID_L.u)} ) ), ${LID_MIN}, ${LID_MAX} );
		} else if ( humanInBox( vUv, ${box(LID_R)} ) ) {
			humanFa = clamp( vec2( dot( vec3( vUv, 1.0 ), ${v3(LID_R.ax)} ), dot( vec3( vUv, 1.0 ), ${v3(LID_R.u)} ) ), ${LID_MIN}, ${LID_MAX} );
		} else if ( humanInBox( vUv, ${box(F.mouth)} ) && abs( vRest.x ) < ${f(F.mouth.rest)} ) {
			humanC *= vec3( 0.45, 0.22, 0.2 ); // the mouth's inside
			humanRough = 0.45;
		}
		if ( humanFa.x >= 0.0 ) {
			float ax = humanFa.x, fu = humanFa.y;
			float front = 1.0 - smoothstep( ${f(F.front[0])}, ${f(F.front[1])}, ax );
			float lowerFace = 1.0 - smoothstep( ${f(F.side[0])}, ${f(F.side[1])}, ax );
			vec3 c = humanC;
			vec2 so = ( humanFa - ${v2(F.socket.slice(0, 2))} ) / ${v2(F.socket.slice(2))};
			c *= mix( vec3( 1.0 ), vec3( 0.86, 0.8, 0.83 ), exp( - dot( so, so ) ) * front * 0.7 );
			vec2 ck = ( humanFa - ${v2(F.blush.slice(0, 2))} ) / ${v2(F.blush.slice(2))};
			c *= mix( vec3( 1.0 ), vec3( 1.08, 0.9, 0.88 ), exp( - dot( ck, ck ) ) * front * uBlush );
			vec2 hl = ( humanFa - ${v2(F.hollow.slice(0, 2))} ) / ${v2(F.hollow.slice(2))};
			c *= 1.0 - 0.1 * exp( - dot( hl, hl ) ) * front - 0.16 * smoothstep( ${f(F.lower[0])}, ${f(F.lower[1])}, fu ) * lowerFace;
			vec2 lp = ( humanFa - ${v2(F.lips.slice(0, 2))} ) / ${v2(F.lips.slice(2))};
			float lips = exp( - dot( lp, lp ) * 1.5 );
			float top = mix( ${f(F.stubble.top[0])}, ${f(F.stubble.top[1])}, smoothstep( ${f(F.stubble.knee[0])}, ${f(F.stubble.knee[1])}, ax ) ) - ${f(F.stubble.back)} * max( ax - ${f(F.stubble.knee[1])}, 0.0 );
			float chin = 1.0 - smoothstep( ${f(F.stubble.chin[0])}, ${f(F.stubble.chin[1])}, fu );
			float stub = uStubble * lowerFace * smoothstep( top, top + ${f(F.stubble.fade)}, fu ) * chin * ( 1.0 - lips );
			c = mix( c, uStubbleCol, stub * ( 0.28 + 0.4 * humanNoise( vRest * 700.0 ) ) );
			c = mix( c, uLip, lips * 0.8 );
			float lines = 0.0;
			float ty = clamp( ( fu - ${f(F.nasolabial.u[0])} ) / ${f(F.nasolabial.u[1] - F.nasolabial.u[0])}, 0.0, 1.0 );
			float xc = ${f(F.nasolabial.ax[0])} + ${f(F.nasolabial.ax[1])} * pow( ty, 1.3 );
			lines += ( 1.0 - smoothstep( ${f(F.nasolabial.width[0])}, ${f(F.nasolabial.width[1])}, abs( ax - xc ) ) ) * smoothstep( ${f(F.nasolabial.gate[0])}, ${f(F.nasolabial.gate[1])}, fu ) * ( 1.0 - smoothstep( ${f(F.nasolabial.gate[2])}, ${f(F.nasolabial.gate[3])}, fu ) ) * ( 0.3 + 0.7 * uAgeLines );
			lines += ( 1.0 - smoothstep( ${f(F.frown.width[0])}, ${f(F.frown.width[1])}, abs( ax - ${f(F.frown.ax)} - ${f(F.frown.slope)} * ( fu - ${f(F.frown.u0)} ) ) ) ) * smoothstep( ${f(F.frown.gate[0])}, ${f(F.frown.gate[1])}, fu ) * ( 1.0 - smoothstep( ${f(F.frown.gate[2])}, ${f(F.frown.gate[3])}, fu ) ) * uAgeLines;
			float sx = sign( vRest.x ) * ax;
			float fh = ( 1.0 - smoothstep( ${f(F.forehead.fade[0])}, ${f(F.forehead.fade[1])}, ax ) ) * uAgeLines * 0.8;
			lines += ( 1.0 - smoothstep( ${f(F.forehead.width[0])}, ${f(F.forehead.width[1])}, abs( fu - ${f(F.forehead.u[0])} + ${f(F.forehead.wobble[0])} * sin( sx * ${f(F.forehead.wobble[1])} ) ) ) ) * fh;
			lines += ( 1.0 - smoothstep( ${f(F.forehead.width[0])}, ${f(F.forehead.width[1])}, abs( fu - ${f(F.forehead.u[1])} + ${f(F.forehead.wobble[0])} * sin( sx * ${f(F.forehead.wobble[2])} + 1.0 ) ) ) ) * fh * 0.8;
			float cf = smoothstep( ${f(F.crowsFeet.gate[0])}, ${f(F.crowsFeet.gate[1])}, ax ) * ( 1.0 - smoothstep( ${f(F.crowsFeet.gate[2])}, ${f(F.crowsFeet.gate[3])}, ax ) ) * uAgeLines * 0.7;
			for ( int k = - 1; k <= 1; k ++ ) lines += ( 1.0 - smoothstep( ${f(F.crowsFeet.width[0])}, ${f(F.crowsFeet.width[1])}, abs( fu - ${f(F.crowsFeet.u0)} - float( k ) * ${f(F.crowsFeet.slope)} * ( ax - ${f(F.crowsFeet.ax0)} ) ) ) ) * cf;
			lines *= front;
			c *= 1.0 - 0.24 * lines;
			c = mix( c, c * vec3( 1.0, 0.86, 0.84 ), lines * 0.5 );
			humanC = c;
			humanH -= lines * 0.0006;
			vec2 tz = ( humanFa - ${v2(F.tzone.slice(0, 2))} ) / ${v2(F.tzone.slice(2))};
			humanRough *= 1.0 - 0.2 * exp( - dot( tz, tz ) ) * front * chin;
			humanRough = mix( humanRough, 0.85, stub );
			humanRough = mix( humanRough, 0.38, lips );
		}`;

/** The cloth (shirt, trousers, accent): the mockup's CLOTH_ALBEDO, CLOTH_ROUGH and CLOTH_NORMAL, its fold map painted. */
const CLOTH = /* glsl */ `
		humanC *= humanAlbedo.rgb;
		humanRough *= humanMapR;
		float hemD = vHem;
		float hemBand = 1.0 - smoothstep( 0.011, 0.015, hemD );
		float stitch = ( 1.0 - smoothstep( 0.0006, 0.0013, abs( hemD - 0.0165 ) ) ) * step( 0.4, fract( dot( vRest, vec3( 1.0, 0.7, 1.3 ) ) * 260.0 ) );
		float nearFloor = 1.0 - smoothstep( 0.04, 0.5, vRest.y );
		vec3 c = humanC;
		c *= 1.0 - 0.09 * hemBand;
		float edge = 1.0 - smoothstep( 0.0, 0.007, hemD );
		float wear = PART_WEAR[ humanPart ] * saturate( edge * 0.85 + smoothstep( 0.6, 0.82, humanNoise( vRest * 14.3 ) ) * 0.4 );
		c = mix( c, vec3( dot( c, vec3( 0.3, 0.59, 0.11 ) ) ) * 1.3 + 0.015, wear * 0.45 );
		c = mix( c, c * 1.7 + 0.03, stitch * 0.65 );
		float splat = smoothstep( 0.5, 0.78, humanNoise( vRest * 20.6 ) + nearFloor * 0.3 );
		float dirt = uDirt * saturate( ( 1.0 - smoothstep( 0.0, 0.13, hemD ) ) * nearFloor * 1.5 + nearFloor * splat * 0.7 + ( 1.0 - smoothstep( 0.0, 0.04, hemD ) ) * 0.25 );
		c = mix( c, ${v3(linear(DIRT_COLOUR))} * ( 0.75 + 0.5 * humanNoise( vRest * 71.4 ) ), dirt * 0.75 );
		humanC = c;
		humanRough = mix( humanRough, 1.0, dirt * 0.8 );
		humanH += ( smoothstep( 0.002, 0.008, hemD ) * ( 1.0 - smoothstep( 0.012, 0.016, hemD ) ) - stitch * 0.4 ) * 0.0012;
#ifndef HUMAN_LOW
		// The folds: the mockup's fold map (soft drapes round the body, creases across it in patches), as a height.
		vec2 fold = humanSt * PART_FOLD_SCALE[ humanPart ];
		float w1 = humanNoise( vec3( fold * vec2( 3.0, 2.0 ), 7.0 ) );
		float w2 = humanNoise( vec3( fold * vec2( 2.0, 3.0 ), 13.0 ) );
		float drape = 0.5 + 0.5 * sin( 6.2831853 * ( fold.x * 3.0 + w1 * 1.3 ) );
		float crease = pow( 0.5 + 0.5 * sin( 6.2831853 * ( fold.y * 4.0 + w2 * 1.1 ) ), 3.0 ) * smoothstep( 0.42, 0.72, w1 );
		humanH += ( 0.75 * pow( drape, 1.4 ) + 0.45 * crease ) * PART_FOLD_K[ humanPart ] * ( ${f(FOLD_METRES)} / PART_FOLD_SCALE[ humanPart ] );
#endif`;

const IRIS_SIN = Math.sin((IRIS_DEGREES * Math.PI) / 180).toFixed(6);

/**
 * In place of map_fragment: the part, its attire coordinates and every derivative they need, before any branch; the
 * three attire reads, for every fragment; then each part's look. Its colour, roughness, normal strength, height (a
 * bump, metres), glint and anisotropy are kept for the chunks after.
 */
const FRAGMENT_MAP = /* glsl */ `
// The part is an interpolated float, rounded (every triangle lies in one part): an int varying is emulated on ANGLE.
int humanPart = clamp( int( vPart + 0.5 ), 0, ${SLOTS - 1} );
int humanCard = clamp( int( vCard + 0.5 ), 0, 3 );
// The attire layer's coordinates, in tiles of the set's metres: the part's UVs. Hair's strands run along its u, the
// layer's along its v.
vec2 humanSt = ( humanPart == ${HAIR} ? vUv.yx : vUv ) * uTile[ humanPart ];
vec2 humanGx = dFdx( humanSt );
vec2 humanGy = dFdy( humanSt );
vec3 humanQ0 = dFdx( - vViewPosition );
vec3 humanQ1 = dFdy( - vViewPosition );
vec3 humanAt = vec3( humanSt, float( min( humanPart, ${LAYERED - 1} ) ) );
vec4 humanAlbedo = textureGrad( uAttireMap, humanAt, humanGx, humanGy );
vec3 humanMapN = textureGrad( uAttireNormal, humanAt, humanGx, humanGy ).xyz * 2.0 - 1.0;
float humanMapR = textureGrad( uAttireRough, humanAt, humanGx, humanGy ).g;
vec3 humanCol = uRole[ humanPart ];
vec3 humanC = humanCol;
float humanRough = PART_ROUGH[ humanPart ];
float humanNK = PART_NORMAL[ humanPart ];
float humanH = 0.0;
float humanGlint = 0.0;
float humanAniso = 0.0;
if ( humanPart == ${SKIN} ) {
	// Skin: the person's colour (its undertone in it), the skin layer's roughness and normal, the light wrapped.
	humanRough *= humanMapR;
	humanSkinW = 1.0;
	{${FACE}
	}
} else if ( humanPart == ${HAIR} ) {
	// Hair: the hair layer in strands, darker at its edges, sculpted into clumps, with an anisotropic sheen.
	humanC *= humanAlbedo.rgb * mix( 0.7, 1.0, smoothstep( 0.0, 0.03, vHem ) );
	humanRough *= humanMapR;
#ifndef HUMAN_LOW
	float ridge = 1.0 - abs( 2.0 * humanNoise( vec3( humanSt.x * 9.0, humanSt.y * 2.0, 17.0 ) ) - 1.0 );
	humanC *= 0.82 + 0.18 * ridge;
	humanH += ridge * ${f(HAIR_RIDGE)};
	humanAniso = ${f(HAIR_ANISOTROPY)};
#endif
} else if ( humanPart <= ${LAST_CLOTH} ) {${CLOTH}
} else if ( humanPart == ${FEATURES} ) {
	// The brows and the lash lines: MakeHuman's alpha cards, cut out. The lower lash lines go (look B has none).
	if ( humanCard == 1 ) {
		bool plusX = vRest.x > 0.0;
		float bu = plusX ? vUv.x : 1.0 - vUv.x;
		float bv = plusX ? vUv.y : vUv.y - ${f(BROW.mirrorV)};
		float browMid = ${poly('bu', BROW.centre)};
		float browHalf = ${poly('bu', BROW.halfWidth)};
		float across = abs( bv - browMid ) / max( browHalf, 1e-4 );
		float hairs = humanNoise( vec3( bu * 90.0, across * 2.0, 3.0 ) );
		if ( browHalf <= 0.0 || across > 0.8 + 0.35 * hairs ) discard;
		humanC *= 0.8 + 0.4 * hairs;
	} else if ( humanCard == 2 ) {
		float s = clamp( ( vUv.x - ${f(LASH.u0)} ) / ${f(LASH.u1 - LASH.u0)}, 0.0, 1.0 );
		float band = ( 0.18 + 0.32 * smoothstep( 0.1, 0.8, s ) ) * ( 1.0 - 0.7 * smoothstep( 0.9, 1.0, s ) );
		if ( vLash > band ) discard;
	} else {
		discard;
	}
} else if ( humanPart == ${EYES} ) {
	// The eye: the white; the iris within the recipe's angle of ahead, fibres out from the pupil, a lighter ring round
	// it and a dark ring at its rim (the mockup's iris texture, painted here); the pupil; the glint, lit.
	vec3 e = normalize( vEyeDir );
	float ahead = step( 0.0, e.z );
	float r = length( e.xy ) / ${IRIS_SIN};
	float iris = ( 1.0 - smoothstep( 0.94, 1.0, r ) ) * ahead;
	vec2 humanRound = e.xy / max( length( e.xy ), 1e-4 );
	float fib = 0.78 + 0.32 * ( humanNoise( vec3( humanRound * 9.0, r * 3.0 ) ) - 0.5 ) + 0.12 * ( humanNoise( vec3( humanRound * 22.0, r * 2.0 + 5.0 ) ) - 0.5 );
	float val = fib * ( 0.72 + 0.4 * ( 1.0 - smoothstep( 0.32, 0.6, r ) ) );
	val *= 1.0 - 0.62 * smoothstep( 0.74, 0.95, r );
	vec3 irisC = uIris * pow( vec3( val * 0.9 ), vec3( 2.2 ) );
	float pupil = ( 1.0 - smoothstep( 0.42, 0.47, r ) ) * ahead;
	humanC = mix( mix( humanC, irisC, iris ), ${v3(linear(PUPIL))}, pupil );
	humanRough = mix( mix( humanRough, 0.3, iris ), 0.2, pupil );
	humanGlint = ( 1.0 - smoothstep( 0.08, 0.106, length( e.xy - vec2( 0.1625 ) ) ) ) * ahead;
}
diffuseColor.rgb = humanC;`;

const FRAGMENT_ROUGHNESS = /* glsl */ `
float roughnessFactor = humanRough;`;

/**
 * In place of normal_fragment_maps: the attire normal map in the tangent frame of three's getTangentFrame, from the
 * part's coordinates' derivatives above; then the height, bumped (at the top level).
 */
const FRAGMENT_NORMAL = /* glsl */ `
vec3 humanQ1p = cross( humanQ1, normal ), humanQ0p = cross( normal, humanQ0 );
vec3 humanT = humanQ1p * humanGx.x + humanQ0p * humanGy.x;
vec3 humanB = humanQ1p * humanGx.y + humanQ0p * humanGy.y;
float humanS = inversesqrt( max( max( dot( humanT, humanT ), dot( humanB, humanB ) ), 1e-20 ) );
normal = normalize( mat3( humanT * humanS, humanB * humanS, normal ) * vec3( humanMapN.xy * humanNK, humanMapN.z ) );
normal = humanBump( normal, humanH );`;

const FRAGMENT_EMISSIVE = /* glsl */ `
totalEmissiveRadiance += uGlint * humanGlint;`;

/** After lights_physical_fragment: the part's sheen and specular, and the hair's anisotropy across its strands. */
const FRAGMENT_LIGHTS = /* glsl */ `
#ifdef USE_SHEEN
	material.sheenColor = mix( humanCol, PART_SHEEN_TO[ humanPart ], PART_SHEEN_MIX[ humanPart ] ) * PART_SHEEN[ humanPart ];
	material.sheenRoughness = clamp( PART_SHEEN_ROUGH[ humanPart ], 0.0001, 1.0 );
#endif
float humanSpec = PART_SPEC[ humanPart ];
material.specularColor = 0.04 * mix( humanCol, vec3( 1.0 ), PART_SPEC_WHITE[ humanPart ] ) * humanSpec;
material.specularColorBlended = mix( material.specularColor, diffuseColor.rgb, metalnessFactor );
material.specularF90 = humanSpec;
#ifdef USE_ANISOTROPY
	vec3 humanAcross = humanT - normal * dot( normal, humanT );
	humanAcross = dot( humanAcross, humanAcross ) > 1e-12 ? normalize( humanAcross ) : vec3( 1.0, 0.0, 0.0 );
	material.anisotropy = humanAniso;
	material.alphaT = mix( pow2( material.roughness ), 1.0, pow2( humanAniso ) );
	material.anisotropyT = humanAcross;
	material.anisotropyB = cross( normal, humanAcross );
#endif`;

/** `src` with `chunk`, which must be there exactly once, put in place of (`after` false) or followed by `text`. */
function edit(src: string, chunk: string, text: string, after: boolean): string {
  const at = src.indexOf(chunk);
  if (at < 0 || src.indexOf(chunk, at + 1) >= 0) throw new Error(`human look: three's shader has ${at < 0 ? 'no' : 'more than one'} ${chunk}`);
  return src.slice(0, at) + (after ? `${chunk}\n${text}` : text) + src.slice(at + chunk.length);
}

function humanVertex(src: string): string {
  let s = edit(src, '#include <common>', VERTEX_DECLARATIONS, true);
  s = edit(s, '#include <beginnormal_vertex>', VERTEX_NORMAL, true);
  s = edit(s, '#include <begin_vertex>', MOTION, true);
  return edit(s, '#include <shadowmap_vertex>', terminatorShadowmapVertex(), false);
}

function humanFragment(src: string): string {
  let s = edit(src, '#include <common>', FRAGMENT_DECLARATIONS, true);
  s = edit(s, '#include <lights_physical_pars_fragment>', edit(THREE.ShaderChunk.lights_physical_pars_fragment, THREE_DIFFUSE, SKIN_DIFFUSE, false), false);
  s = edit(s, '#include <map_fragment>', FRAGMENT_MAP, false);
  s = edit(s, '#include <roughnessmap_fragment>', FRAGMENT_ROUGHNESS, false);
  s = edit(s, '#include <normal_fragment_maps>', FRAGMENT_NORMAL, false);
  s = edit(s, '#include <emissivemap_fragment>', FRAGMENT_EMISSIVE, true);
  return edit(s, '#include <lights_physical_fragment>', FRAGMENT_LIGHTS, true);
}

// ---- The person's colours and numbers -------------------------------------------------------------------------------

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** The palette's skin with the person's undertone (0 olive, 1 ruddy), linear: the mockup's realSkinColour. */
export function humanSkinColour(skin: number, undertone: number): THREE.Color {
  const t = clamp01(undertone);
  return new THREE.Color(skin).multiply(new THREE.Color(lerp(OLIVE[0], RUDDY[0], t), lerp(OLIVE[1], RUDDY[1], t), lerp(OLIVE[2], RUDDY[2], t)));
}

/**
 * The colour light turns past the terminator, by how light the skin is: the mockup gave its five each their own, the
 * darkest (Cook) [0.8, 0.34, 0.24] to the lightest (Rook) [1, 0.4, 0.3]; here it follows the root of the skin's luminance
 * between theirs.
 */
function scatterOf(skin: THREE.Color): THREE.Color {
  const t = clamp01((Math.sqrt(0.2126 * skin.r + 0.7152 * skin.g + 0.0722 * skin.b) - 0.27) / 0.45);
  return new THREE.Color(lerp(SCATTER_DARK[0], SCATTER_LIGHT[0], t), lerp(SCATTER_DARK[1], SCATTER_LIGHT[1], t), lerp(SCATTER_DARK[2], SCATTER_LIGHT[2], t));
}

/** Blush: the mockup's youngest's (0.85) to a 90-year-old's 0.5, from MakeHuman's age (0.5 is 25 years, 1 is 90). */
const blushOf = (age: number): number => 0.85 - 0.35 * clamp01((age - 0.5) / 0.5);

/** Each part's attire tiles a UV: its metres a UV (the root of its area over its UVs' area) over the set's tile. */
const TILES = new WeakMap<THREE.BufferGeometry, Float32Array>();
function tilesOf(g: THREE.BufferGeometry, metres: number): Float32Array {
  const held = TILES.get(g);
  if (held) return held;
  const p = g.getAttribute('position'), uv = g.getAttribute('uv'), part = g.getAttribute('part'), index = g.index;
  const area = new Float64Array(SLOTS), uvArea = new Float64Array(SLOTS);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const count = index ? index.count : p.count;
  for (let i = 0; i < count; i += 3) {
    const [x, y, z] = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k));
    const r = part.getX(x);
    a.fromBufferAttribute(p, x);
    b.fromBufferAttribute(p, y).sub(a);
    c.fromBufferAttribute(p, z).sub(a);
    area[r] += b.cross(c).length() / 2;
    const du1 = uv.getX(y) - uv.getX(x), dv1 = uv.getY(y) - uv.getY(x), du2 = uv.getX(z) - uv.getX(x), dv2 = uv.getY(z) - uv.getY(x);
    uvArea[r] += Math.abs(du1 * dv2 - du2 * dv1) / 2;
  }
  const out = new Float32Array(SLOTS);
  for (let r = 0; r < SLOTS; r++) out[r] = (uvArea[r] > 0 ? Math.sqrt(area[r] / uvArea[r]) : 1) / metres;
  TILES.set(g, out);
  return out;
}

// ---- The materials ----------------------------------------------------------------------------------------------------

interface Uniforms {
  [name: string]: THREE.IUniform;
  uBlink: THREE.IUniform<number>;
  uJaw: THREE.IUniform<number>;
  uGaze: THREE.IUniform<THREE.Vector2>;
}

/** Each human material's uniforms, for the depth material. */
const UNIFORMS = new WeakMap<THREE.Material, Uniforms>();

function roleColours(p: Palette, look: HumanLook): Float32Array {
  const out = new Float32Array(3 * SLOTS);
  const put = (r: HumanRole, c: THREE.Color): void => { c.toArray(out, 3 * PART(r)); };
  put('skin', humanSkinColour(p.skin, look.undertone));
  for (const r of ['hair', 'shirt', 'trousers', 'accent'] as const) put(r, new THREE.Color(p[r]));
  put('features', new THREE.Color(FEATURE_COLOUR));
  put('eyes', new THREE.Color(EYE_WHITE));
  put('spare', new THREE.Color(SPARE_COLOUR));
  return out;
}

/** One person's material: its own colours, look and motion holders; the attire set's and the glint's shared. */
function humanMaterial(g: THREE.BufferGeometry, p: Palette, look: HumanLook, maps: LayeredMaps): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 1, metalness: 0, sheen: 1, anisotropy: HAIR_ANISOTROPY });
  m.name = 'humanB';
  m.defines = { USE_UV: '' };
  const skin = humanSkinColour(p.skin, look.undertone);
  const stubble = skin.clone().multiplyScalar(0.55).lerp(new THREE.Color(p.hair), 0.4).multiply(new THREE.Color(0.92, 0.95, 1.04));
  const lip = new THREE.Color(p.skin).lerp(new THREE.Color(0x8a3a34), 0.45).multiplyScalar(0.85);
  const uniforms: Uniforms = {
    uBlink: { value: 0 },
    uJaw: { value: 0 },
    uGaze: { value: new THREE.Vector2() },
    uRole: { value: roleColours(p, look) },
    uTile: { value: tilesOf(g, maps.metres) },
    uIris: { value: new THREE.Color(IRIS_COLOUR).multiplyScalar(IRIS_LIFT) },
    uScatter: { value: scatterOf(skin) },
    uStubbleCol: { value: stubble },
    uLip: { value: lip },
    uStubble: { value: look.stubble },
    uAgeLines: { value: look.ageLines },
    uBlush: { value: blushOf(look.age) },
    uDirt: { value: look.dirt },
    uGlint: HUMAN_GLINT,
    uAttireMap: maps.map,
    uAttireNormal: maps.normalMap,
    uAttireRough: maps.roughnessMap,
    uTermK: TERM_K,
  };
  UNIFORMS.set(m, uniforms);
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = humanVertex(shader.vertexShader);
    shader.fragmentShader = humanFragment(shader.fragmentShader);
  };
  m.customProgramCacheKey = humanKey;
  return m;
}
const humanKey = (): string => HUMAN_PROGRAM;

/**
 * Gives `person` (makeHuman's) look B: one material for its LODs, and one depth material for the shadow pass, so the
 * shadows move with the face. `p` gives each role's colour (the features FEATURE_COLOUR, the eyes white with a painted
 * iris); `maps` is the session's attire set. Returns the holders its blink, jaw and gaze are set by: they are the
 * shader's own, so nothing is made a frame.
 */
export function dressHuman(person: THREE.Object3D, p: Palette, look: HumanLook, maps: LayeredMaps = sessionSurfaces().layers('attire')): HumanUniforms {
  const meshes: THREE.SkinnedMesh[] = [];
  person.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh && mesh.geometry.getAttribute('part')) meshes.push(mesh);
  });
  if (meshes.length === 0) throw new Error('dressHuman: the person has no prepared mesh');
  const m = humanMaterial(meshes[0].geometry, p, look, maps);
  const depth = humanDepthMaterial(m);
  for (const mesh of meshes) {
    mesh.material = m;
    mesh.customDepthMaterial = depth;
  }
  const u = UNIFORMS.get(m)!;
  return { blink: u.uBlink, jaw: u.uJaw, gaze: u.uGaze };
}

/**
 * Low's look, for every person at once (its define and anisotropy are in the program's key): no fold normal, no hair
 * clumps and no anisotropic BRDF. The program is built again for the change.
 */
export function setHumanLow(m: THREE.MeshPhysicalMaterial, low: boolean): void {
  const defines = { ...(m.defines ?? {}) } as Record<string, string>;
  if (low) defines.HUMAN_LOW = '';
  else delete defines.HUMAN_LOW;
  m.defines = defines;
  m.anisotropy = low ? 0 : HAIR_ANISOTROPY;
  m.needsUpdate = true;
}

// ---- The person's depth, for the shadow pass ----------------------------------------------------------------------------

const DEPTH_MOTION = /* glsl */ `
${PART_LINE}${MOTION}`;
/** After skinning: the features (cards cut out in colour) cast nothing, folded to the origin. */
const DEPTH_SKINNED = /* glsl */ `
if ( humanPart == ${FEATURES} ) transformed = vec3( 0.0 );`;

function humanDepthVertex(src: string): string {
  let s = edit(src, '#include <common>', MOTION_DECLARATIONS, true);
  s = edit(s, '#include <begin_vertex>', DEPTH_MOTION, true);
  return edit(s, '#include <skinning_vertex>', DEPTH_SKINNED, true);
}
const humanDepthKey = (): string => HUMAN_DEPTH_PROGRAM;

/**
 * `m`'s depth material for the shadow pass (a mesh's customDepthMaterial): three's MeshDepthMaterial, skinned as the
 * mesh is, with `m`'s own blink, jaw and gaze holders, so a shadow moves with the face. Every one has the same text and
 * key, so all share one program. Throws for a material dressHuman did not make.
 */
export function humanDepthMaterial(m: THREE.MeshPhysicalMaterial): THREE.MeshDepthMaterial {
  const u = UNIFORMS.get(m);
  if (!u) throw new Error('humanDepthMaterial: not a human material');
  const d = new THREE.MeshDepthMaterial();
  d.name = 'humanBDepth';
  const uniforms = { uBlink: u.uBlink, uJaw: u.uJaw, uGaze: u.uGaze };
  d.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = humanDepthVertex(shader.vertexShader);
  };
  d.customProgramCacheKey = humanDepthKey;
  return d;
}
