import * as THREE from 'three';
import { FIGURE_DAY, PROBE_GLSL } from './probe';
import type { Palette } from '../../people/bodies';
import type { BodyTemplate } from '../characters';
import { ATTIRE_LAYERS, attireStandIns } from '../gfx/paint/peopleSets';
import { ROLE_INDEX, ROLE_LOOK, SKIN_LIGHT, SKIN_ROUGHNESS_LIFT } from './bodyMaterial';
import { FACE_KIND, IRIS, faceFit, faceGeometry } from './faceGeometry';
import { faceProfile } from './features';
import { SCREEN_DOOR_GLSL } from './screenDoor';
import { TERMINATOR_PARS, TERM_K, terminatorShadowmapVertex } from './terminator';

// Every person's face as one instance of one InstancedMesh, so all the faces cost one draw (ruling F7). Each instance is
// put on its person's Head bone (faceAnchor), with that person's skin, hair and iris colours and their blink and fade
// as instance attributes. One MeshPhysicalMaterial draws every piece of the face (faceGeometry's FACE_KIND), each with
// its kind's look, chosen in the shader. The program is the same for every layer and every face: nothing per face is a
// define (one compile, at the kit's compileAll, before any face is drawn). A face fades in and out by a screen door, not
// by blending, so it stays opaque and needs no sort (ruling F10).

/** A person's face colours, in linear light: made once a person, read each frame. */
export interface FaceLook { readonly skin: THREE.Color; readonly hair: THREE.Color; readonly iris: THREE.Color; readonly profile: number }

/** Listener's eyes in world space, and the current speaker's mouth opening. */
export interface FaceTarget {
  x: number;
  y?: number;
  z: number;
  opening?: number;
}

/** A person's face colours from their palette and iris colour (sRGB hex), in linear light. */
export function faceLook(p: Palette, iris: number, name = 'you'): FaceLook {
  // THREE.Color takes sRGB hex into the linear working space.
  return { skin: new THREE.Color(p.skin), hair: new THREE.Color(p.hair), iris: new THREE.Color(iris), profile: faceProfile(name) };
}

/**
 * Face space to the Head bone's space: boneInverses[Head] × bindMatrix × faceFit(t), so the Head bone's matrixWorld
 * times it puts the face where the body's own Face part was at the bind pose, and the face then follows the head in
 * every clip. Null without a Head bone or a Face part. Set-up only: it makes a matrix.
 */
export function faceAnchor(mesh: THREE.SkinnedMesh, t: BodyTemplate): THREE.Matrix4 | null {
  const head = mesh.skeleton.bones.findIndex((b) => b.name === 'Head');
  const fit = faceFit(t);
  if (head < 0 || !fit) return null;
  return mesh.skeleton.boneInverses[head].clone().multiply(mesh.bindMatrix).multiply(fit);
}

/** The face material's program cache key: one program for every face layer. */
export const FACE_PROGRAM = 'peopleFace';

/**
 * How far a shut upper lid stands out along its normal, in the face's units: a hair, so the iris's lowest ring, which
 * sits about 0.0001 to 0.0006 proud of the faceted shut lid (Task 5's review), never shows through a shut eye. The
 * least that covers it from in front and half a radian off is about 0.001 (the tests); this is twice that.
 */
export const LID_LIFT = 0.002;

/**
 * How far a pupil sinks along the eye's axis (face space -z) with the eye shut, in the face's units; blink times it
 * part-way. A pupil stands 0.003 proud of its iris (faceGeometry: 0.527 against 0.524), and the closing lid passes it
 * nearly level with the iris, so a pupil left proud shows through the lid half-way shut. This is that 0.003 and a margin
 * of 0.001, the least (in steps of 0.0005) at which the sweep finds no pupil in front of the lid (the tests). The cost:
 * the pupil's rim, only 0.0003 proud, slips under the iris early in a blink, so a half-shut eye's pupil is drawn smaller.
 */
export const PUPIL_SINK = 0.004;

/** The attire set's painted stand-in of a layer (attireStandIns), by the layer's name: its mean roughness and flat albedo (sRGB, 0-255). */
const standIn = (layer: (typeof ATTIRE_LAYERS)[number]) => attireStandIns()[ATTIRE_LAYERS.indexOf(layer)];
/** The skin and hair layers' mean roughness and the hair's flat albedo (its grey's one channel), as the attire set paints them. */
const PAINTED = { skinRough: standIn('skin').rough, hairRough: standIn('hair').rough, hairFlat: standIn('hair').flat[0] } as const;

/**
 * A kind of the face's look, as the body's RoleLook takes it: roughness, three's specular intensity (F0 0.04 · spec, F90
 * spec), clearcoat and its roughness, and the sheen (mix(colour, sheenTo, sheenMix) · sheen, and its roughness).
 */
export interface FaceKindLook {
  readonly rough: number; readonly spec: number; readonly coat: number; readonly coatRough: number;
  readonly sheen: number; readonly sheenRough: number; readonly sheenTo: readonly [number, number, number]; readonly sheenMix: number;
}

const SKIN = ROLE_LOOK[ROLE_INDEX.skin], HAIR = ROLE_LOOK[ROLE_INDEX.hair];
/** No sheen: the wet parts of the eye have a clearcoat instead. */
const WET = { spec: 1, sheen: 0, sheenRough: 1, sheenTo: [0, 0, 0], sheenMix: 0 } as const;
/** The body's look of a role on its painted layer: its roughness times the layer's mean, its sheen and specular as they are. */
const asBody = (r: (typeof ROLE_LOOK)[number], paintedRough: number): FaceKindLook => ({
  rough: r.rough * paintedRough, spec: r.spec, coat: 0, coatRough: 1,
  sheen: r.sheen, sheenRough: r.sheenRough, sheenTo: r.sheenTo, sheenMix: r.sheenMix,
});

/**
 * Each kind's look, by FACE_KIND: the eye's wet parts the mockup's, the lids and nose the body's skin and the brows its
 * hair (so they match the head round them), the lips their own.
 */
export const FACE_KIND_LOOK: readonly FaceKindLook[] = Object.freeze([
  { rough: 0.25, coat: 1, coatRough: 0.05, ...WET }, // white
  { rough: 0.3, coat: 1, coatRough: 0.03, ...WET }, // iris
  { rough: 0.2, coat: 1, coatRough: 0.02, ...WET }, // pupil
  asBody(SKIN, PAINTED.skinRough), // skin: the lids and the nose
  asBody(HAIR, PAINTED.hairRough), // brow
  { rough: 0.4, spec: 1, coat: 0, coatRough: 1, sheen: 0.3, sheenRough: 1, sheenTo: [0, 0, 0], sheenMix: 0 }, // lip
]);

/**
 * A brow's colour is the person's hair times this: the mockup's 0.8, times the painted hair layer's flat albedo (in
 * linear light), which the body's hair is drawn with.
 */
export const BROW_TONE = 0.8 * new THREE.Color().setRGB(PAINTED.hairFlat / 255, 0, 0, THREE.SRGBColorSpace).r;

export { SCREEN_DOOR } from './screenDoor';

/** The looks' fixed colours (sRGB hex), handed to the shader in linear light. */
const FACE_UNIFORMS = {
  uFigureDay: FIGURE_DAY,
  uFaceWhite: { value: new THREE.Color(0xe6e0d6) },
  uFacePupil: { value: new THREE.Color(0x050403) },
  uFaceLip: { value: new THREE.Color(0x8a3a34) },
  uTermK: TERM_K, // the one holder the bodies share too (terminator.ts): the sun's map holds the skull's depth, which the lids and nose receive
};

const glslFloat = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));
const floats = (name: string, values: readonly number[]): string =>
  `const float ${name}[ ${values.length} ] = float[ ${values.length} ]( ${values.map(glslFloat).join(', ')} );`;
const vec3s = (name: string, values: readonly (readonly number[])[]): string =>
  `const vec3 ${name}[ ${values.length} ] = vec3[ ${values.length} ]( ${values.map((v) => `vec3( ${v.map(glslFloat).join(', ')} )`).join(', ')} );`;
const LAST_KIND = FACE_KIND_LOOK.length - 1;
/** A kind as an index: the attribute and varying are floats (never flat), so each stage rounds it, as the body's role. */
const kindAt = (of: string): string => `clamp( int( ${of} + 0.5 ), 0, ${LAST_KIND} )`;

/** A band over the cheeks and nose. Use the bind pose and the person's colours,
 * so the pattern stays put through a turn, a blink and a change of instance.
 * Its pixel footprint is measured before the screen door can discard a neighbour. */
export const COMPLEXION = {
  varying: 'varying vec3 vComplexion;\n',
  vertex: /* glsl */ `
	vec2 cheek = position.xy - vec2( 0.0, 2.44 );
	vec2 patchFade = 1.0 - smoothstep( vec2( 0.15, 0.022 ), vec2( 0.24, 0.084 ), abs( cheek ) );
	vec2 pigmentOffset = 39.0 * aSkin.rg + 23.0 * aHair.gb + 31.0 * aIris.br;
	float strength = 0.35 + 0.65 * fract( pigmentOffset.x + pigmentOffset.y );
	// Curve the rows over the cheekbones to break up straight lines.
	vec2 cells = cheek * vec2( 42.0, 50.0 ) + vec2( 12.0 * cheek.y, 24.0 * cheek.x * cheek.x );
	// Only the ears reach this far sideways, well past the cheek pigment.
	// Use negative weights for light coming through the thin outer fold.
	vec2 fold = ( position.yz - vec2( 2.437, 0.074 ) ) * vec2( 7.75, 10.99 );
	fold.y += 0.24 * fold.x;
	float pinna = smoothstep( 0.43, 0.51, abs( position.x ) ) * smoothstep( 0.26, 0.81, dot( fold, fold ) );
	vComplexion = vec3( cells + pigmentOffset, strength * patchFade.x * patchFade.y - pinna );
	// Reuse the same channels on disjoint pieces. The radial pattern rides
	// the iris through a glance. The brow grain sweeps up towards each arch.
	if ( faceKindAt <= ${FACE_KIND.pupil} ) {
		vec2 centre = vec2( sign( position.x ) * ${IRIS.x}, ${IRIS.y} );
		// The tear film stays against the lower lid as the iris slides.
		// Match the inner curve of faceGeometry's socket in the final pose.
		float outer = clamp( ( abs( transformed.x ) - 0.16 ) / 0.075, -1.0, 1.0 );
		float arch = ( 0.031 + 0.005 * outer ) * ( 1.0 - 0.49 * outer * outer );
		float sill = 2.55 + 0.006 * outer - 0.002 * outer * outer - arch * sqrt( max( 0.0, 1.0 - outer * outer ) );
		vComplexion = vec3( position.xy - centre, transformed.y - sill ) / ${IRIS.radius};
	} else if ( faceKindAt == ${FACE_KIND.brow} ) {
		float along = ( abs( position.x ) - 0.16 ) * 10.0;
		float arch = ( position.y - 2.647 ) + 0.02 * along * along - 0.005 * along;
		vComplexion = vec3( 195.0 * arch - 5.5 * along, along, faceDetail.g * ( 255.0 / 128.0 ) );
	} else if ( faceKindAt == ${FACE_KIND.lip} ) {
		vComplexion = vec3( position.x * 124.0, position.y * 29.0, faceDetail.w );
	}`,
  pixel: /* glsl */ `
	vec2 pigmentPixel = fwidth( vComplexion.xy );`,
  fragment: /* glsl */ `
	float thinSkin = skinMask * max( -vComplexion.z, 0.0 );
	float footprint = max( pigmentPixel.x, pigmentPixel.y );
	if ( faceKindAt == ${FACE_KIND.iris} && footprint < 0.22 ) {
		// Fine radial fibres around a paler collarette and a deep limbal ring.
		vec2 eye = vComplexion.xy;
		float r = length( eye );
		// The same thread count is denser close to the pupil. Filter in
		// radians per pixel, so a moving close-up doesn't shimmer there.
		float angular = footprint / max( r, 0.35 );
		float fibre = 0.0;
		if ( angular < 0.20 ) {
			// Turn the fibres by iris hue, independent of the moving lid.
			float hue = vFaceColour.r / max( 0.001, vFaceColour.r + vFaceColour.g + vFaceColour.b );
			float a = atan( eye.y, eye.x + step( r, 0.00001 ) ) + hue;
			float grain = sin( 14.0 * a - 5.0 * r );
			float threads = sin( 31.0 * a + 3.0 * r ) * grain;
			float fine = 1.0 - smoothstep( 0.032, 0.061, angular );
			fibre = 0.20 * grain * ( 1.0 - smoothstep( 0.11, 0.20, angular ) )
				+ fine * ( 0.42 * threads + 0.15 * sin( 51.0 * a + 4.0 * r ) );
		}
		float ridge = 1.0 - smoothstep( 0.00, 0.13, abs( r - 0.59 - 0.07 * fibre ) );
		float edge = smoothstep( 0.74, 0.94, r );
		float gain = 1.0 - smoothstep( 0.1, 0.22, footprint );
		float lift = 0.38 - 0.54 * smoothstep( 0.05, 0.16, max( vFaceColour.g, vFaceColour.b ) );
		diffuseColor.rgb *= 1.0 + gain * ( ( lift + fibre + ridge * vec3( 0.53, 0.36, 0.17 ) )
			* ( 1.0 - edge ) - 0.46 * edge );
		// The iris sits behind the cornea. Shade the pupil rim and upper
		// arc, leaving the coloured lower crescent in the light.
		float crescent = smoothstep( 0.04, 0.6, -eye.y ) * ( 1.0 - edge );
		float rim = 1.0 - smoothstep( 0.43, 0.54, r );
		diffuseColor.rgb *= 1.0 + gain * ( 0.28 * crescent - 0.36 * rim - 0.18 );
	} else if ( faceKindAt == ${FACE_KIND.brow} && footprint < 0.31 ) {
		float grain = sin( vComplexion.x * 6.28 + sin( 13.0 * vComplexion.y ) )
			* sin( vComplexion.x * 3.8 + vComplexion.y * 19.0 );
		diffuseColor.rgb *= 1.0 + ( 0.29 * grain - 0.12 ) * vComplexion.z
			* ( 1.0 - smoothstep( 0.12, 0.31, footprint ) );
	} else if ( faceKindAt == ${FACE_KIND.lip} && footprint < 0.44 ) {
		float furrow = sin( 6.28 * vComplexion.x + 1.6 * sin( vComplexion.x + 3.0 * vComplexion.y ) );
		float band = ( 1.0 - smoothstep( 0.18, 0.44, footprint ) ) * vComplexion.z;
		diffuseColor.rgb *= 1.0 + 0.086 * furrow * band;
		roughnessFactor -= ( 0.07 + 0.05 * furrow ) * band;
	} else if ( skinMask > 0.0 && footprint < 0.16 ) {
		// Keep the grain of the skinned head through the forehead, cheeks
		// and jaw. Coarser pigment and freckles fade more slowly below.
		vec2 cell = vComplexion.xy * 4.8;
		vec3 p = fract( floor( cell.xyx ) * vec3( 0.113, 0.0973, 0.1031 ) );
		p += dot( p, p.yzx + 31.32 );
		vec2 d = fract( cell ) - 0.5;
		float grain = ( fract( ( p.x + p.y ) * p.z ) - 0.5 ) * max( 0.0, 1.0 - 4.0 * dot( d, d ) )
			* ( 1.0 - smoothstep( 0.065, 0.16, footprint ) );
		diffuseColor.rgb *= 1.0 + 0.15 * grain;
		roughnessFactor += 0.19 * grain;
	}
	float detail = vComplexion.z * ( 1.0 - smoothstep( 0.15, 0.32, footprint ) );
	if ( skinMask * detail > 0.0 ) {
		// One jittered spot per cell. Keep its soft edge inside the cell so
		// the pigment and the roughness both join smoothly at its boundary.
		vec3 q = fract( floor( vComplexion.xyx ) * vec3( 0.1031, 0.103, 0.0973 ) );
		q += dot( q, q.yzx + 33.33 );
		vec3 seed = fract( ( q.xxy + q.yzz ) * q.zyx );
		vec2 local = fract( vComplexion.xy ) - 0.5;
		vec2 offset = local - 0.48 * ( seed.xy - 0.5 );
		float radius = 0.06 + 0.095 * seed.z;
		float aa = clamp( 0.55 * footprint, 0.012, 0.10 );
		float spot = 1.0 - smoothstep( max( 0.0, radius - aa ), radius + aa, length( offset ) );
		vec2 envelope = 1.0 - 4.0 * local * local;
		float grain = envelope.x * envelope.y * ( seed.y - 0.5 );
		float pigment = spot * seed.z * seed.z;
		diffuseColor.rgb *= 1.0 - detail * ( grain * 0.085 + pigment * vec3( 0.35, 0.48, 0.52 ) );
		roughnessFactor += detail * ( 0.11 * grain + 0.065 * pigment );
	}`,
} as const;

/** The resting lash line belongs to the socket. Fade it as the darker edge
 * of the moving lid comes down, so a sleeping face has only one lash line. */
export const LASH_FADE = /* glsl */ `
	if ( faceKindAt == ${FACE_KIND.skin} && faceDetail.w > 0.0 ) {
		vFaceColour = mix( vFaceColour, aSkin * 0.74, smoothstep( 0.0, 0.48, aBlinkFade.x ) );
	}`;

const VERTEX_PARS = /* glsl */ `
attribute vec3 closed;
attribute float faceKind;
attribute vec3 aSkin;
attribute vec3 aHair;
attribute vec3 aIris;
attribute vec2 aBlinkFade;
attribute highp vec4 aExpression;
attribute vec4 faceDetail;
attribute vec4 aProbe;
varying vec4 personLight;
uniform vec3 uFaceWhite;
uniform vec3 uFacePupil;
uniform vec3 uFaceLip;
${COMPLEXION.varying}varying vec3 vFaceColour;
varying float vFaceKind;
varying float vFaceFade;
${floats('FACE_SINK', FACE_KIND_LOOK.map((_, k) => (k === FACE_KIND.pupil ? PUPIL_SINK : 0)))}`;

const VERTEX_BLINK = /* glsl */ `
	// The blink: each vertex toward where it is with the eyes shut (only the upper lids' differ), a shut lid a hair out
	// along its normal, so no iris shows through it (faceLayer LID_LIFT), and a pupil sunk toward its iris as the lid
	// comes over it (PUPIL_SINK).
	int faceKindAt = ${kindAt('faceKind')};
	float faceLid = float( any( notEqual( closed, position ) ) );
	transformed = mix( position, closed, aBlinkFade.x ) + normal * ( ${LID_LIFT.toFixed(4)} * aBlinkFade.x * faceLid );
	transformed.z -= aBlinkFade.x * FACE_SINK[ faceKindAt ];
	// The head, sockets and eyes keep the common fit. Fade each sculpt
	// before the shared seam and shape the lips with the skin underneath.
	vec4 traits = mod( floor( aExpression.wwww / vec4( 1.0, 8.0, 64.0, 512.0 ) ), 8.0 ) - 2.0;
	float side = abs( position.x );
	if ( faceKindAt == ${FACE_KIND.brow} ) {
		float along = clamp( ( side - 0.158 ) / 0.103, -1.0, 1.0 );
		float lift = 1.0 - along * along;
		// The lowest arch already sits on the socket. Lift away from it.
		float arch = traits.y + 2.0;
		transformed.y += ( 0.004 * arch + 0.0025 * aExpression.z ) * lift + 0.0015 * arch * along;
		// Clear both the socket and the skull beneath the outer tips.
		transformed.z += 0.00225;
	} else if ( faceKindAt == ${FACE_KIND.skin} && side < 0.103 && position.y > 2.29 && position.y < 2.51 ) {
		float ridge = ( 1.0 - smoothstep( 0.012, 0.096, side ) )
			* smoothstep( 2.30, 2.369, position.y ) * ( 1.0 - smoothstep( 2.395, 2.509, position.y ) );
		transformed.z += 0.010 * traits.x * ridge;
	}
	if ( side < 0.19 && position.y < 2.31 ) {
		float region = ( 1.0 - smoothstep( 0.112, 0.188, side ) )
			* smoothstep( 2.177, 2.22, position.y ) * ( 1.0 - smoothstep( 2.271, 2.31, position.y ) );
		transformed.x *= 1.0 + ( 0.079 * traits.z - 0.045 * aExpression.z ) * region;
		transformed.y += ( position.y - 2.247 ) * 0.087 * traits.w * region;
	}
	if ( faceKindAt == ${FACE_KIND.iris} || faceKindAt == ${FACE_KIND.pupil} ) {
		transformed.xy += aExpression.xy;
	} else if ( faceKindAt == ${FACE_KIND.lip} ) {
		float jaw = faceDetail.w * aExpression.z;
		transformed.y -= 0.028 * jaw;
		transformed.z += 0.0016 + 0.012 * jaw;
	}
	// The kind's colour, chosen here so one colour goes to the fragment stage.
	vec3 faceColour = aSkin;
	if ( faceKindAt == ${FACE_KIND.white} ) faceColour = uFaceWhite;
	else if ( faceKindAt == ${FACE_KIND.iris} ) faceColour = aIris;
	else if ( faceKindAt == ${FACE_KIND.pupil} ) faceColour = uFacePupil;
	else if ( faceKindAt == ${FACE_KIND.brow} ) faceColour = aHair * ${BROW_TONE.toFixed(4)};
	else if ( faceKindAt == ${FACE_KIND.lip} ) faceColour = mix( aSkin, uFaceLip, 0.45 ) * 0.85;
	vFaceColour = faceColour * faceDetail.rgb * ( 255.0 / 128.0 );
	if ( faceKindAt == ${FACE_KIND.brow} ) {
		vec2 brow = faceDetail.rg * ( 255.0 / 128.0 );
		vFaceColour = mix( aSkin * 0.82, faceColour * brow.r, brow.g );
	}
	// A thin band of upper enamel comes into view only on open vowels.
	// The adjacent inner lip rows stay dark and roll back into the mouth.
	if ( faceKindAt == ${FACE_KIND.lip} && faceDetail.b > 0.9 ) {
		float show = smoothstep( 0.27, 0.83, aExpression.z ) * ( 1.0 - smoothstep( 0.043, 0.083, side ) );
		vFaceColour = mix( aSkin * 0.03, vec3( 0.38, 0.32, 0.26 ) * faceDetail.r, show );
	}
	vFaceKind = faceKind;
	personLight = aProbe;
	vFaceFade = aBlinkFade.y;`;

const FRAGMENT_PARS = /* glsl */ `
varying vec4 personLight;
uniform float uFigureDay;
${COMPLEXION.varying}varying vec3 vFaceColour;
varying float vFaceKind;
varying float vFaceFade;
${floats('FACE_ROUGH', FACE_KIND_LOOK.map((l) => l.rough))}
${floats('FACE_SPEC', FACE_KIND_LOOK.map((l) => l.spec))}
${floats('FACE_COAT', FACE_KIND_LOOK.map((l) => l.coat))}
${floats('FACE_COAT_ROUGH', FACE_KIND_LOOK.map((l) => l.coatRough))}
${floats('FACE_SHEEN', FACE_KIND_LOOK.map((l) => l.sheen))}
${floats('FACE_SHEEN_ROUGH', FACE_KIND_LOOK.map((l) => l.sheenRough))}
${vec3s('FACE_SHEEN_TO', FACE_KIND_LOOK.map((l) => l.sheenTo))}
${floats('FACE_SHEEN_MIX', FACE_KIND_LOOK.map((l) => l.sheenMix))}
${SCREEN_DOOR_GLSL}`;

const FRAGMENT_FADE = /* glsl */ `
	// The fade: a screen door, so a face comes and goes with no blending (ruling F10).
	if ( vFaceFade < 1.0 && vFaceFade < faceDoor( gl_FragCoord.xy ) ) discard;`;

/** The kind's colour (the vertex stage's) and, from here on, its look (FACE_KIND_LOOK). */
const FRAGMENT_LOOK = /* glsl */ `
	int faceKindAt = ${kindAt('vFaceKind')};
	diffuseColor.rgb = vFaceColour;`;

const FRAGMENT_ROUGH = /* glsl */ `
	float skinMask = float( faceKindAt == ${FACE_KIND.skin} );
	roughnessFactor = FACE_ROUGH[ faceKindAt ] + ${SKIN_ROUGHNESS_LIFT} * skinMask;`;

/** The iris and pupil share a curved cornea. Reflect a strip of sky with a
 * brighter opening fixed in the world, so pitching the camera moves the
 * reflection. The room probe replaces the sky indoors. */
export const EYE_GLINT = /* glsl */ `
	if ( faceKindAt <= ${FACE_KIND.pupil} ) {
		// A narrow meniscus at the lid crosses the white and the iris.
		float aa = clamp( 0.55 * footprint, 0.015, 0.18 );
		float tear = 1.0 - smoothstep( 0.012, 0.056 + aa, abs( vComplexion.z - 0.04 ) );
		float glint = 0.31 * tear * ( 1.0 - smoothstep( 0.04, 0.14, footprint ) );
		if ( faceKindAt == ${FACE_KIND.pupil} || faceKindAt == ${FACE_KIND.iris} ) {
			vec3 ray = reflect( -geometryViewDir, normal );
			float elevation = dot( ray, viewMatrix[1].xyz );
			float across = dot( ray, 0.96 * viewMatrix[0].xyz + 0.28 * viewMatrix[2].xyz );
			float sky = smoothstep( -0.055 - aa, 0.24 + aa, elevation + 0.045 * across ) * ( 1.0 - smoothstep( 0.31, 0.66, elevation ) );
			float radius = length( vec2( 0.71 * across, elevation - 0.27 ) );
			// A brighter centre and a soft lower edge on the sky reflection.
			float opening = 1.0 - smoothstep( 0.016, 0.119 + aa, radius );
			float edge = 1.0 - smoothstep( 0.02, 0.057 + aa, abs( elevation - 0.14 + 0.04 * across ) );
			float halo = 1.0 - smoothstep( 0.06, 0.31, radius );
			glint += 0.15 * sky + ( 4.4 * opening + ( 0.24 + 0.42 * edge ) * halo ) * ( 1.0 - smoothstep( 0.10, 0.4, footprint ) );
			reflectedLight.indirectDiffuse *= 1.0 + 0.31 * openDay;
		}
		reflectedLight.indirectSpecular += openDay * glint * irradiance;
		reflectedLight.indirectSpecular += 0.09 * ( 1.0 - uFigureDay ) * ( 1.0 - personLight.a ) * glint * irradiance;
		reflectedLight.indirectSpecular += 0.48 * glint * personLight.rgb * personLight.a;
	}`;

/** After three's own: the kind's clearcoat, sheen and specular, with three 0.187's clamps (lights_physical_fragment). */
const FRAGMENT_LAYERS = /* glsl */ `
	material.clearcoat = FACE_COAT[ faceKindAt ];
	material.clearcoatRoughness = min( max( FACE_COAT_ROUGH[ faceKindAt ], 0.045 ) + geometryRoughness, 1.0 );
	material.sheenColor = mix( vFaceColour, FACE_SHEEN_TO[ faceKindAt ], FACE_SHEEN_MIX[ faceKindAt ] ) * FACE_SHEEN[ faceKindAt ];
	material.sheenRoughness = clamp( FACE_SHEEN_ROUGH[ faceKindAt ], 0.0001, 1.0 );
	float faceSpec = FACE_SPEC[ faceKindAt ];
	material.specularColor = vec3( 0.04 * faceSpec );
	material.specularColorBlended = mix( material.specularColor, diffuseColor.rgb, metalnessFactor );
	material.specularF90 = faceSpec;`;

/** `src` with `add` on the line after `anchor`, which must be there exactly once. */
function after(src: string, anchor: string, add: string): string {
  const parts = src.split(anchor);
  if (parts.length !== 2) throw new Error(`faceLayer: the shader has ${parts.length - 1} of ${anchor}, not one`);
  return `${parts[0]}${anchor}\n${add}${parts[1]}`;
}

/** `src` with `anchor`, which must be there exactly once, put in place of by `text`. */
function instead(src: string, anchor: string, text: string): string {
  const parts = src.split(anchor);
  if (parts.length !== 2) throw new Error(`faceLayer: the shader has ${parts.length - 1} of ${anchor}, not one`);
  return `${parts[0]}${text}${parts[1]}`;
}

/** The face material's onBeforeCompile: one function for every layer, so every layer's program is the same. */
function compileFace(shader: THREE.WebGLProgramParametersWithUniforms): void {
  Object.assign(shader.uniforms, FACE_UNIFORMS);
  let v = shader.vertexShader;
  v = after(v, '#include <common>', VERTEX_PARS);
  v = after(v, '#include <common>', TERMINATOR_PARS);
  // Let the moving lid meet the socket under the same light. Keep the actual normal for blink clearance.
  v = after(v, '#include <beginnormal_vertex>', `
    if ( any( notEqual( closed, position ) ) ) {
      vec3 browPlane = vec3( 1.35 * position.x, 0.0, 1.0 );
      objectNormal = normalize( mix( browPlane, normal, 0.12 ) );
    }`);
  v = after(v, '#include <begin_vertex>', VERTEX_BLINK + LASH_FADE + COMPLEXION.vertex);
  // three's shadowmap_vertex with its directional offset scaled as the body's is; the point and spot lines (the fire, the lantern) are three's.
  v = instead(v, '#include <shadowmap_vertex>', terminatorShadowmapVertex());
  let f = shader.fragmentShader;
  f = after(f, '#include <common>', FRAGMENT_PARS);
  f = after(f, '#include <clipping_planes_fragment>', COMPLEXION.pixel + FRAGMENT_FADE);
  f = after(f, '#include <color_fragment>', FRAGMENT_LOOK);
  f = after(f, '#include <roughnessmap_fragment>', FRAGMENT_ROUGH + COMPLEXION.fragment);
  f = after(f, '#include <lights_physical_fragment>', FRAGMENT_LAYERS);
  f = after(f, '#include <aomap_fragment>', PROBE_GLSL + SKIN_LIGHT + EYE_GLINT);
  shader.vertexShader = v;
  shader.fragmentShader = f;
}

const programKey = (): string => FACE_PROGRAM;

/** One layer's material: clearcoat and sheen on (so the shader has both to write), each kind's look in the shader. */
function faceMaterial(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ clearcoat: 1, sheen: 1 });
  m.name = 'faces';
  m.onBeforeCompile = compileFace;
  m.customProgramCacheKey = programKey;
  return m;
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Project the listener onto the posed head's axes. Iris and pupil return to centre before a lid reaches them. */
function expression(
  out: THREE.InstancedBufferAttribute, i: number, matrix: THREE.Matrix4, blink: number, target: FaceTarget | undefined,
  glance: number, profile: number,
): void {
  let x = glance, y = 0;
  if (target) {
    const m = matrix.elements;
    const dx = target.x - (m[12] + 2.55 * m[4] + 0.47 * m[8]);
    const dy = target.y === undefined ? 0 : target.y - (m[13] + 2.55 * m[5] + 0.47 * m[9]);
    const dz = target.z - (m[14] + 2.55 * m[6] + 0.47 * m[10]);
    const forward = m[8] * dx + m[9] * dy + m[10] * dz;
    if (forward > 0.001) {
      x = (m[0] * dx + m[1] * dy + m[2] * dz) * 0.048 / forward + 0.25 * glance;
      y = (m[4] * dx + m[5] * dy + m[6] * dz) * 0.045 / forward;
    }
  }
  const visible = clamp01(1 - 5 * blink);
  out.setXYZW(i, Math.max(-0.01, Math.min(0.01, x)) * visible,
    Math.max(-0.005, Math.min(0.005, y)) * visible, clamp01(target?.opening ?? 0), profile);
}

/**
 * The faces of everyone near enough, one InstancedMesh. Each frame: begin, a put for each face, end. Its geometry is
 * its own, holding faceGeometry()'s attributes and index (shared, never freed here) and its own instance attributes,
 * made once at its capacity.
 */
export class FaceLayer {
  /**
   * Named 'faces'; `capacity` instances, count 0 until a face is put, and hidden while its count is 0; never culled;
   * casts no shadow, takes them. Hidden, it is passed by at the draw (three reaches no setProgram for it), yet three's
   * compile, which visits every mesh shown or not, still builds its program: an empty layer costs nothing a frame.
   */
  readonly mesh: THREE.InstancedMesh;
  private readonly capacity: number;
  private readonly shared: readonly string[];
  private readonly skin: THREE.InstancedBufferAttribute;
  private readonly hair: THREE.InstancedBufferAttribute;
  private readonly iris: THREE.InstancedBufferAttribute;
  private readonly blinkFade: THREE.InstancedBufferAttribute;
  private readonly probe: THREE.InstancedBufferAttribute;
  private readonly expression: THREE.InstancedBufferAttribute;
  private readonly perFace: readonly THREE.BufferAttribute[];
  /** head × anchor, for each put. */
  private readonly scratch = new THREE.Matrix4();

  constructor(capacity: number) {
    this.capacity = capacity;
    const face = faceGeometry();
    const geo = new THREE.BufferGeometry();
    geo.setIndex(face.index);
    this.shared = Object.keys(face.attributes);
    for (const name of this.shared) geo.setAttribute(name, face.getAttribute(name));
    const instanced = (size: number): THREE.InstancedBufferAttribute =>
      new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage);
    this.skin = instanced(3);
    this.hair = instanced(3);
    this.iris = instanced(3);
    this.blinkFade = instanced(2);
    this.probe = instanced(4);
    this.expression = instanced(4);
    geo.setAttribute('aExpression', this.expression);
    geo.setAttribute('aProbe', this.probe);
    geo.setAttribute('aSkin', this.skin);
    geo.setAttribute('aHair', this.hair);
    geo.setAttribute('aIris', this.iris);
    geo.setAttribute('aBlinkFade', this.blinkFade);
    const mesh = new THREE.InstancedMesh(geo, faceMaterial(), capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.visible = false;
    mesh.name = 'faces';
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    this.mesh = mesh;
    this.perFace = [mesh.instanceMatrix, this.skin, this.hair, this.iris, this.blinkFade, this.probe, this.expression];
  }

  /** A frame's faces start: none yet, so hidden. */
  begin(): void {
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /**
   * One face: at `head` (the Head bone's matrix in the layer mesh's parent space, its matrixWorld with the layer at the
   * world's origin) × `anchor` (faceAnchor), in `look`'s colours, its eyes `blink` shut (0 open, 1 shut) and `fade` in
   * (0 gone, 1 whole), each held to 0..1. A face faded out (or a fade that is not a number) takes no instance; past
   * capacity a face is dropped.
   *
   * `head` must be this frame's: read after the person's mixer has posed them and applyProportions has scaled their head
   * and fists, and after `head.updateWorldMatrix(true, false)`, or the face sits where the head was.
   */
  put(head: THREE.Matrix4, anchor: THREE.Matrix4, look: FaceLook, blink: number, fade: number, sample?: THREE.Vector4,
    target?: FaceTarget, glance = 0): void {
    if (!(fade > 0)) return;
    const i = this.mesh.count;
    if (i >= this.capacity) return;
    this.scratch.multiplyMatrices(head, anchor).toArray(this.mesh.instanceMatrix.array, 16 * i);
    expression(this.expression, i, this.scratch, blink, target, glance, look.profile);
    look.skin.toArray(this.skin.array, 3 * i);
    look.hair.toArray(this.hair.array, 3 * i);
    look.iris.toArray(this.iris.array, 3 * i);
    if (sample) sample.toArray(this.probe.array, 4 * i);
    else this.probe.setXYZW(i, 0, 0, 0, 0);
    const bf = this.blinkFade.array;
    bf[2 * i] = clamp01(blink);
    bf[2 * i + 1] = clamp01(fade);
    this.mesh.count = i + 1;
    this.mesh.visible = true;
  }

  /** The frame's faces are written: what was put goes up with the next draw. With none put, nothing needs to. */
  end(): void {
    if (this.mesh.count === 0) return;
    for (let k = 0; k < this.perFace.length; k++) this.perFace[k].needsUpdate = true;
  }

  /**
   * Frees the layer's material, its instance matrix and attributes and its own geometry. faceGeometry()'s attributes and
   * index are let go of first, so the renderer, which frees all a geometry still holds when it is disposed
   * (WebGLGeometries), leaves them for every other layer.
   */
  dispose(): void {
    const geo = this.mesh.geometry;
    for (const name of this.shared) geo.deleteAttribute(name);
    geo.setIndex(null);
    geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
