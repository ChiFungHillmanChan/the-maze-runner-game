import * as THREE from 'three';
import { FIGURE_DAY, PROBE_GLSL } from './probe';
import { meshSpace, roleOf, type BodyTemplate, type PartRole } from '../characters';
import { SCREEN_DOOR_GLSL } from './screenDoor';
import { TERMINATOR_FUNCTION, TERMINATOR_K, TERMINATOR_UNIFORM, TERM_K, terminatorShadowmapVertex } from './terminator';

// The people's body material (rulings F1, F3, F4, F12): one MeshPhysicalMaterial per person, every one with the same
// onBeforeCompile text and program key, so all of them share one program and each person is one draw. Its shader
// picks each vertex's look from the kit's per-vertex `part` (an index into the body's parts) through the body's own
// table of roles (uRoleOfPart): skin, hair, weave, twill and leather read the attire set's layer of the same index,
// the face's features and the parts that keep the pack's colour take constants. The cloth's coordinates are made in
// the fragment shader from the bind-pose position (there is no UV attribute): round the body, four tiles a turn, and
// up it in metres. The person's colour is the vertex colour makePerson paints. Per-person data are uniforms only: a
// define would key a program of its own.

/** Each role's index in the shader: roles 0-4 read the attire layer of the same index (the attire set's layer order). */
export const ROLE_INDEX: Readonly<Record<PartRole, number>> = Object.freeze({
  skin: 0, hair: 1, shirt: 2, trousers: 3, accent: 4, features: 5, keep: 6,
});

/** How many roles read a layer of the attire set: those whose index is below it. */
const LAYERED_ROLES = 5;

/**
 * A role's look, from the mockup's naturalMat. The albedo map multiplies the person's colour; roughness is `rough`
 * times the map's (roles 0-4), `normal` scales the normal map's slope. The sheen colour is
 * mix(person's colour, sheenTo, sheenMix) · sheen, its colours linear. `spec` is three's specular intensity: F0
 * 0.04 · spec, F90 spec.
 */
export interface RoleLook {
  albedo: boolean; rough: number; normal: number; sheen: number; sheenRough: number;
  sheenTo: readonly [number, number, number]; sheenMix: number; spec: number;
}

const NO_SHEEN = { sheen: 0, sheenRough: 0, sheenTo: [0, 0, 0], sheenMix: 0 } as const;

/** By ROLE_INDEX: the mockup's naturalMat (its clearcoat on leather dropped, F4). */
export const ROLE_LOOK: readonly RoleLook[] = Object.freeze([
  { albedo: false, rough: 0.55, normal: 0.3, sheen: 0.18, sheenRough: 0.5, sheenTo: [0.9, 0.4, 0.3], sheenMix: 0.5, spec: 0.45 }, // skin
  { albedo: true, rough: 1, normal: 1, sheen: 0.5, sheenRough: 0.35, sheenTo: [1, 1, 1], sheenMix: 0.3, spec: 0.7 }, // hair
  { albedo: true, rough: 1, normal: 1, sheen: 0.9, sheenRough: 0.7, sheenTo: [1, 1, 1], sheenMix: 0.45, spec: 0.3 }, // shirt: weave
  { albedo: true, rough: 1, normal: 1, sheen: 0.6, sheenRough: 0.75, sheenTo: [1, 1, 1], sheenMix: 0.35, spec: 0.3 }, // trousers: twill
  { albedo: true, rough: 1, normal: 1, ...NO_SHEEN, spec: 1 }, // accent: leather
  { albedo: false, rough: 0.35, normal: 0, ...NO_SHEEN, spec: 1 }, // features
  { albedo: false, rough: 0.6, normal: 0, ...NO_SHEEN, spec: 1 }, // keep
]);

/**
 * The three maps of a layered set, as uniform holders: each `.value` is one DataArrayTexture for good: the paint lands
 * in that texture's image (marked for upload), so every material holding them sees it with no new program. What the
 * shader expects of them (a DataArrayTexture's defaults are none of it):
 * - each `.value` a DataArrayTexture, RepeatWrapping on S and T, with mipmaps (generateMipmaps, LinearMipmapLinearFilter);
 * - the albedo sRGB (SRGB8_ALPHA8, decoded by the sampler), the normal and roughness maps NoColorSpace;
 * - roughness read from G, as three reads a roughness map; the normal map's green means +v, up the body (red, +u, is
 *   round it);
 * - the layers in ROLE_INDEX order: skin, hair, weave (shirt), twill (trousers), leather (accent);
 * - `metres`, the metres one tile spans.
 */
export interface LayeredMaps {
  readonly map: THREE.IUniform<THREE.Texture>;
  readonly normalMap: THREE.IUniform<THREE.Texture>;
  readonly roughnessMap: THREE.IUniform<THREE.Texture>;
  /** The metres one tile of the set spans. */
  readonly metres: number;
}

/** A body's frame, in the mesh's own space: the bind box's middle in x and z, its floor, and km, mesh units to metres. */
export interface BodyFrame { readonly cx: number; readonly cz: number; readonly y0: number; readonly km: number }

/** The kit's bodies have at most this many parts: the length of each table. */
const PART_SLOTS = 8;

/** The parts of the model's own face, which fold away while the face layer is fully in (F12): Face, and Eyes and Eyebrows on a body that has them. */
export const FACE_PARTS: readonly string[] = Object.freeze(['Face', 'Eyes', 'Eyebrows']);

function partTable(parts: readonly string[], value: (part: string) => number, unused: number): Float32Array {
  if (parts.length > PART_SLOTS) throw new Error(`body material: ${parts.length} parts, more than the ${PART_SLOTS} its tables hold`);
  const table = new Float32Array(PART_SLOTS).fill(unused);
  parts.forEach((p, i) => { table[i] = value(p); });
  return table;
}

/** The boots keep the kit's different dyes (roleOf) but take the leather texture
 * of the accessories. All other parts are shaded according to their dye role. */
export function roleTable(parts: readonly string[]): Float32Array {
  return partTable(parts, (p) => ROLE_INDEX[p === 'Leather' ? 'accent' : roleOf(p)], ROLE_INDEX.keep);
}

/** 1 for each part of the model's face (FACE_PARTS), 0 for the rest, in `parts` order, in 8 slots; throws over 8 parts. */
export function faceTable(parts: readonly string[]): Float32Array {
  return partTable(parts, (p) => (FACE_PARTS.includes(p) ? 1 : 0), 0);
}

/** The bind box's middle in x and z and its floor, in the mesh's space; km: mesh units to metres, as makePerson's culling sphere measures them. */
export function bodyFrame(t: BodyTemplate): BodyFrame {
  const box = new THREE.Box3().setFromBufferAttribute(t.mesh.geometry.getAttribute('position') as THREE.BufferAttribute);
  return {
    cx: (box.min.x + box.max.x) / 2,
    cz: (box.min.z + box.max.z) / 2,
    y0: box.min.y,
    km: meshSpace(t.root, t.mesh).metres,
  };
}

// A single normalized byte per vertex, shared by everyone wearing this cut. Measured once in the bind pose, so the
// folded edge follows each sleeve or trouser leg through the animation. The full byte range spans 20 cm.
const HEMS = new WeakMap<BodyTemplate, THREE.BufferAttribute>();
function hems(t: BodyTemplate): THREE.BufferAttribute {
  const held = HEMS.get(t);
  if (held) return held;
  const g = t.mesh.geometry, p = g.getAttribute('position'), part = g.getAttribute('part');
  const bytes = new Uint8Array(p.count).fill(255);
  const roles = roleTable(t.parts);
  const index = g.index?.array;
  if (index) {
    const metres = meshSpace(t.root, t.mesh).metres;
    // Adjacent panels of the same fabric can have split normals (e.g. the shirt and vest on the workers). Join
    // matching points for the edge search only. The original triangles, normals and skinning weights stay intact.
    // A numeric key avoids building thousands of strings at startup. 16 bits per axis at 0.1 mm covers ±3.27 m
    // in the kit's bind pose. The three coordinates and role fit in a JavaScript safe integer.
    const points = new Map<number, number>(), weld = new Uint32Array(p.count), scale = metres * 10000;
    for (let i = 0; i < p.count; i++) {
      const role = roles[part.getX(i)];
      if (role !== ROLE_INDEX.shirt && role !== ROLE_INDEX.trousers) continue;
      const x = Math.round(p.getX(i) * scale), y = Math.round(p.getY(i) * scale), z = Math.round(p.getZ(i) * scale);
      const key = ((role * 65536 + x) * 65536 + y) * 65536 + z;
      const point = points.get(key) ?? i;
      weld[i] = point;
      points.set(key, point);
    }
    // Only the open edges occur once.
    const edges = new Set<number>();
    for (let i = 0; i < index.length; i += 3) {
      const role = roles[part.getX(index[i])];
      if (role !== ROLE_INDEX.shirt && role !== ROLE_INDEX.trousers) continue;
      for (let j = 0; j < 3; j++) {
        const a = weld[index[i + j]], b = weld[index[i + (j + 1) % 3]];
        const key = Math.min(a, b) * p.count + Math.max(a, b);
        if (!edges.delete(key)) edges.add(key);
      }
    }
    const cuts = ROLE_LOOK.map(() => new Set<number>());
    for (const key of edges) {
      const a = Math.floor(key / p.count), b = key % p.count;
      cuts[roles[part.getX(a)]].add(a).add(b);
    }
    // The kit has only a few dozen edge vertices per garment. Interpolate their nearest distances across the panel.
    for (let i = 0; i < p.count; i++) {
      const cut = cuts[roles[part.getX(i)]];
      if (!cut.size) continue;
      if (cut.has(weld[i])) { bytes[i] = 0; continue; }
      const px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
      let d2 = Infinity;
      for (const j of cut) {
        const x = px - p.getX(j), y = py - p.getY(j), z = pz - p.getZ(j);
        d2 = Math.min(d2, x * x + y * y + z * z);
      }
      bytes[i] = Math.min(255, Math.round(Math.sqrt(d2) * metres * (255 / 0.2)));
    }
  }
  const hem = new THREE.BufferAttribute(bytes, 1, true);
  HEMS.set(t, hem);
  return hem;
}

/** Every person's customProgramCacheKey: one program for all of them, keyed apart from every other material's. */
export const BODY_PROGRAM = 'peopleBody';
const bodyKey = (): string => BODY_PROGRAM;

// ---- The shader text: the same for everyone ------------------------------------------------------------------------

/** A number as a GLSL float literal. */
const glslFloat = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));
const floats = (name: string, values: readonly number[]): string =>
  `const float ${name}[ ${values.length} ] = float[ ${values.length} ]( ${values.map(glslFloat).join(', ')} );`;
const vec3s = (name: string, values: readonly (readonly number[])[]): string =>
  `const vec3 ${name}[ ${values.length} ] = vec3[ ${values.length} ]( ${values.map((v) => `vec3( ${v.map(glslFloat).join(', ')} )`).join(', ')} );`;

/** The shadow terminator's constant: its pieces are terminator.ts's, shared with the face layer. */
export { TERMINATOR_K };

const VERTEX_DECLARATIONS = /* glsl */ `
attribute float part;
attribute float hem;
attribute vec3 groom;
varying float vHem;
varying vec4 vDrape;
uniform vec4 uFrame;
uniform float uRoleOfPart[ ${PART_SLOTS} ];
uniform float uFaceOfPart[ ${PART_SLOTS} ];
uniform float uFaceHidden;
${TERMINATOR_UNIFORM}
varying float vRole;
varying vec3 vBodyPos;
${TERMINATOR_FUNCTION}`;

const VERTEX_BEGIN = /* glsl */ `
int bodyPart = clamp( int( part + 0.5 ), 0, ${PART_SLOTS - 1} );
vRole = uRoleOfPart[ bodyPart ];
vHem = hem * 0.2;
vDrape = vec4( 0.0, 0.0, 0.0, 1.0 );
vBodyPos = position; // the bind pose: the cloth stays on the body as it moves
// The panel channel is spare on hair and skin. The light reaching the
// roots and neck stays clear of the seam and stitching at zero.
vDrape.w -= groom.z * ( 1.0 / 255.0 );
if ( vRole == 0.0 ) {
  // A tile wraps each forearm and calf separately. In the bind pose the
  // arms run along X. Warm the thinner skin at elbows, knees and knuckles.
  float x = abs( position.x );
  if ( position.y < 0.88 ) {
    vBodyPos.xz -= vec2( sign( position.x ) * 0.263, -0.015 ) - uFrame.xy;
    vDrape.x = 1.0;
    vDrape.y = 1.0 - smoothstep( 0.01, 0.14, abs( position.y - 0.546 ) );
  } else if ( x > 0.41 && position.y < 2.1 ) {
    vBodyPos.xz = uFrame.xy + vec2( sign( position.x ) * ( position.y - 1.87 ), position.z + 0.032 );
    vBodyPos.y = 2.52 - x;
    vDrape.x = 1.0;
    vDrape.y = 1.0 - smoothstep( 0.0, 0.14, abs( x - 0.85 ) );
    vDrape.y += 0.75 * smoothstep( 1.28, 1.45, x );
  }
}
if ( vRole == 4.0 && position.y < 0.24 ) {
  // Keep the back seam at the heel and the toe cap clear of the axis.
  vBodyPos.xz += uFrame.xy - vec2( sign( position.x ) * 0.264, 0.024 );
}
if ( vRole == 1.0 ) {
  vColor.rgb *= vDrape.w;
  if ( groom.y > 0.0 ) {
    // Across each lock, along its curve. Feed the same cylindrical lookup
    // a narrow front-facing strip so it never crosses the back seam.
    vBodyPos = uFrame.xzy + vec3( ( groom.x - 128.0 ) / 600.0, ( groom.y - 1.0 ) / 84.0, 0.24 );
  }
}
if ( vRole == 2.0 || vRole == 3.0 ) {
  // Project the fabric around each limb's own axis. Feed the length down the
  // sleeve and offset the weave for each dye, all in the unanimated T-pose.
  float x = abs( position.x ), y = position.y, z = position.z;
  float sleeve = smoothstep( 0.36, 0.57, x ) * smoothstep( 1.52, 1.69, y );
  float leg = 1.0 - smoothstep( 0.84, 1.15, y );
  float dye = dot( color.rgb, vec3( 0.71, 0.43, 0.19 ) );
  vBodyPos.x -= sign( position.x ) * ( 0.27 - 0.04 * y ) * leg;
  vBodyPos.z = mix( vBodyPos.z, uFrame.y + z + 0.034, leg );
  vBodyPos = mix( vBodyPos, vec3( uFrame.x + sign( position.x ) * ( y - 1.87 ), 2.37 - x, uFrame.y + z ), sleeve );
  vBodyPos.y += dye / uFrame.w;

  // Two compression lines converge where the cloth bunches at the waist,
  // knee and elbow. The other channels carry tension and the side seam.
  float slant = position.x * 0.14 + 0.08 * z;
  vec2 creases = vec2( y - 1.35 - 0.46 * x + slant, y - 1.77 + 0.43 * x - slant );
  // Count down the legs, up the body. Both distances are negative at the
  // hips, so interpolation can't draw a phantom pleat across the seat.
  creases = mix( creases, vec2( 0.56 - y + 0.4 * ( x - 0.25 ) - 0.21 * z,
    0.35 - y - 0.62 * ( x - 0.25 ) + 0.33 * z ) + slant, leg );
  creases = mix( creases, vec2( 0.87 - x + 0.46 * z, 0.72 - x - 0.34 * z )
    + vec2( -0.54, 0.49 ) * ( y - 1.87 ) + 0.05 * position.x, sleeve );
  float tension = smoothstep( 0.01, 0.25, x ) * ( 1.0 - smoothstep( 0.26, 0.4, x ) );
  tension += 0.85 * smoothstep( 0.52, 0.77, x );
  vDrape.xy = ( creases + vec2( 0.093, -0.064 ) * dye ) * uFrame.w;
  vDrape.z = mix( tension, -0.74, leg );
  // A set-in sleeve seam meets the side stitching under the arm.
  float join = smoothstep( 1.54, 1.73, y );
  vDrape.w = mix( z + 0.04, 0.35 - x - 0.57 * ( y - 1.82 ), join ) * uFrame.w;
}`;

/** After skinning: the model's face features fold to the origin while the face layer is fully in, so their triangles have no area. */
const VERTEX_SKINNED = /* glsl */ `
transformed *= 1.0 - uFaceHidden * uFaceOfPart[ bodyPart ];`;

const FRAGMENT_DECLARATIONS = /* glsl */ `
${SCREEN_DOOR_GLSL}
uniform vec3 uScalp;
uniform vec4 personLight;
uniform float uFigureDay;
uniform sampler2DArray uAttireMap;
uniform sampler2DArray uAttireNormal;
uniform sampler2DArray uAttireRough;
uniform vec4 uFrame; // cx, cz, y0, km
uniform float uMetres;
varying float vHem;
varying vec4 vDrape;
varying float vRole;
varying vec3 vBodyPos;
${floats('ROLE_LAYERED', ROLE_LOOK.map((_, i) => (i < LAYERED_ROLES ? 1 : 0)))}
${floats('ROLE_ALBEDO', ROLE_LOOK.map((r) => (r.albedo ? 1 : 0)))}
${floats('ROLE_ROUGH', ROLE_LOOK.map((r) => r.rough))}
${floats('ROLE_NORMAL', ROLE_LOOK.map((r) => r.normal))}
${floats('ROLE_SHEEN', ROLE_LOOK.map((r) => r.sheen))}
${floats('ROLE_SHEEN_ROUGH', ROLE_LOOK.map((r) => r.sheenRough))}
${vec3s('ROLE_SHEEN_TO', ROLE_LOOK.map((r) => r.sheenTo))}
${floats('ROLE_SHEEN_MIX', ROLE_LOOK.map((r) => r.sheenMix))}
${floats('ROLE_SPEC', ROLE_LOOK.map((r) => r.spec))}`;

/**
 * In place of map_fragment: the cloth's coordinates and every derivative they need, before anything reads the role;
 * then the role, rounded, and the three attire reads, for every fragment (layer = role, clamped; roles 5 and 6 ignore
 * what they read).
 */
const FRAGMENT_MAP = /* glsl */ `
// Round the body, four tiles a turn so the back seam meets itself; up it, in metres. A point on the body's axis is
// moved off it first: atan( 0, 0 ) has no value.
vec2 bodyAround = vBodyPos.xz - uFrame.xy;
bodyAround.y += 1e-6 * step( dot( bodyAround, bodyAround ), 1e-12 );
float bodyA = atan( bodyAround.x, bodyAround.y ) * ( 4.0 / 6.2831853 );
vec2 bodyUv = vec2( bodyA, ( vBodyPos.y - uFrame.z ) * uFrame.w / uMetres );
// At the seam a jumps by 4 (whole tiles, so the texel is right) but its derivative jumps too: take it modulo 4.
vec2 bodyDa = vec2( dFdx( bodyA ), dFdy( bodyA ) );
bodyDa -= 4.0 * floor( bodyDa / 4.0 + 0.5 );
vec2 bodyGx = vec2( bodyDa.x, dFdx( bodyUv.y ) );
vec2 bodyGy = vec2( bodyDa.y, dFdy( bodyUv.y ) );
vec3 bodyQ0 = dFdx( - vViewPosition );
vec3 bodyQ1 = dFdy( - vViewPosition );
float hemPixel = fwidth( vHem );
vec3 panelPixel = fwidth( vDrape.xyw );
// Only a short chase arm fades the player. Keep the face's pixels and opaque depth.
if ( opacity < 1.0 && opacity < faceDoor( gl_FragCoord.xy ) ) discard;
// The look, by role: no branch, every map read with the derivatives above. The role is an interpolated float, not an
// int varying, which ANGLE emulates with a geometry shader on D3D11 and rebuilt index buffers on Metal: every triangle
// lies in one part, so the role is the same at its three corners, and rounding takes off what interpolation adds. The
// clamp keeps every index in range.
int bodyRole = clamp( int( vRole + 0.5 ), 0, ${ROLE_LOOK.length - 1} );
float bodyLayered = ROLE_LAYERED[ bodyRole ];
vec3 bodyAt = vec3( bodyUv, float( min( bodyRole, ${LAYERED_ROLES - 1} ) ) );
vec4 bodyAlbedo = textureGrad( uAttireMap, bodyAt, bodyGx, bodyGy );
vec3 bodyMapN = mix( vec3( 0.0, 0.0, 1.0 ), textureGrad( uAttireNormal, bodyAt, bodyGx, bodyGy ).xyz * 2.0 - 1.0, bodyLayered );
float bodyRough = mix( 1.0, textureGrad( uAttireRough, bodyAt, bodyGx, bodyGy ).g, bodyLayered );
diffuseColor.rgb *= mix( vec3( 1.0 ), bodyAlbedo.rgb, ROLE_ALBEDO[ bodyRole ] );
// Pick out the raised, smooth strands using the same filtered samples as the rest of the hair.
float skinMask = float( bodyRole == ${ROLE_INDEX.skin} );
float limb = skinMask * vDrape.x;
float flush = skinMask * vDrape.y;
float thinSkin = 0.54 * flush;
diffuseColor.rgb *= 1.0 + limb * 0.95 * ( bodyAlbedo.r - 0.865 ) - flush * vec3( 0.02, 0.18, 0.15 );
bodyRough += 0.105 * limb + 0.055 * flush;
bodyMapN.xy *= 1.0 + 0.44 * limb;
float hairMask = float( bodyRole == ${ROLE_INDEX.hair} );
float strand = clamp( 0.48 + 3.15 * ( 0.5 - bodyRough ) + 1.1 * ( bodyAlbedo.r - 0.9 ), 0.0, 1.0 );
// Fade the scalp shadow clear of the shared facial surface, including
// the temples. Evaluate here so a coarse skull triangle cannot cross it.
vec2 border = smoothstep( vec2( 2.727, 0.332 ), vec2( 2.84, 0.414 ), vBodyPos.yz );
float frontSkin = skinMask * border.y * ( 1.0 - border.x );
diffuseColor.rgb *= 1.0 - ( skinMask - frontSkin ) * ( 1.0 - vDrape.w );
// Let the skin grain cross the cheek without a sudden change from the
// head's strong normal map to the fine pigment of the face layer.
bodyMapN.xy *= 1.0 - 0.72 * frontSkin;
float hairLight = hairMask * vDrape.w;
// Fine fibres follow the lock coordinates. Fade them out when their
// spacing drops below two pixels to prevent shimmer.
float fibrePixel = 154.0 * ( abs( bodyGx.x ) + abs( bodyGy.x ) );
if ( hairMask > 0.0 && fibrePixel < 0.5 ) {
  float lane = bodyUv.x * 154.0;
  float seed = fract( floor( lane ) * 0.1031 );
  seed = fract( seed * ( seed + 33.33 ) * ( seed + 3.17 ) );
  float arc = 2.0 * fract( lane ) - 1.0;
  float trace = ( seed - 0.5 ) * ( 1.0 - arc * arc ) * ( 1.0 - smoothstep( 0.15, 0.5, fibrePixel ) );
  strand = clamp( strand + 0.45 * trace, 0.0, 1.0 );
}
diffuseColor.rgb *= 1.0 + hairMask * ( 1.26 * strand - 0.46 );
bodyRough += hairMask * 0.14 - hairLight * 0.07;
bodyMapN.xy *= 1.0 - 0.28 * hairMask;
// Turned edge, a pinched seam and its raised thread. Fade the narrow details when they shrink below a pixel.
float hemBand = 1.0 - smoothstep( 0.012, 0.023, vHem );
float hemDetail = 1.0 - smoothstep( 0.003, 0.022, hemPixel );
float hemSeam = 1.0 - smoothstep( 0.001, 0.006, abs( vHem - 0.021 ) );
float hemThread = 1.0 - smoothstep( 0.001, 0.004, abs( vHem - 0.014 ) );
diffuseColor.rgb *= 1.0 - 0.165 * hemBand + hemDetail * ( 0.275 * hemThread - 0.32 * hemSeam );
bodyRough -= 0.065 * hemBand;

// The sewn panel presses down the weave where the grain changes direction.
float seam = abs( vDrape.w );
bodyMapN.xy *= 0.36 + 0.64 * smoothstep( 0.0, 0.075, seam );
// Taper the trough and lifted shoulder of each fold. The slopes act in the
// weave's tangent frame, under the same light as the large baked folds.
vec2 pinch = vDrape.xy * vec2( 27.0, 34.0 );
vec2 fold = max( 1.0 - pinch * pinch, 0.0 );
vec2 ease = ( 1.0 - smoothstep( vec2( 0.01 ), vec2( 0.055 ), panelPixel.xy ) ) * abs( vDrape.z );
vec2 raised = max( 1.0 - ( pinch - 0.92 ) * ( pinch - 0.92 ), 0.0 );
float crease = dot( ease, fold * fold );
float exposed = dot( ease, raised * raised );
bodyMapN.y += sign( vDrape.z ) * dot( ease, 0.57 * pinch * fold - 0.34 * ( pinch - 0.92 ) * raised );
float stitch = 1.0 - smoothstep( 0.001, 0.006, abs( seam - 0.008 ) );
float welt = ( 1.0 - smoothstep( 0.002, 0.012, panelPixel.z ) )
  * ( 0.17 * stitch - 0.29 * ( 1.0 - smoothstep( 0.001, 0.007, seam ) ) );
// A little dye wears off the proud fibres. Reuse the filtered weave so the
// wear follows its grain and disappears with the relief in the distance.
float worn = exposed * clamp( 1.0 + 2.0 * ( bodyAlbedo.g - 0.9 ), 0.3, 1.2 );
diffuseColor.rgb *= 1.0 - 0.19 * crease + 0.11 * worn + welt;
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.4, 0.36, 0.31 ), 0.024 * worn );
bodyRough += 0.035 * crease - 0.05 * worn;`;

/** Spread the skin highlight equally on the lit face and the surrounding skull. */
export const SKIN_ROUGHNESS_LIFT = 0.14;

/** In place of roughnessmap_fragment: the role's roughness, times the map's green as three reads it. */
const FRAGMENT_ROUGHNESS = /* glsl */ `
// Let the scalp show between fine strands as they emerge from the skin.
float root = 1.0 - smoothstep( 0.49, 0.625, vDrape.w + 0.19 * ( strand - 0.5 ) );
diffuseColor.rgb = mix( diffuseColor.rgb, 0.54 * uScalp, 0.45 * hairMask * root );
float roughnessFactor = ROLE_ROUGH[ bodyRole ] * bodyRough + ${SKIN_ROUGHNESS_LIFT} * skinMask;`;

/** In place of normal_fragment_maps: the tangent frame of three's getTangentFrame, from the cloth's derivatives above. */
const FRAGMENT_NORMAL = /* glsl */ `
vec3 bodyQ1p = cross( bodyQ1, normal ), bodyQ0p = cross( normal, bodyQ0 );
vec3 bodyT = bodyQ1p * bodyGx.x + bodyQ0p * bodyGy.x;
vec3 bodyB = bodyQ1p * bodyGx.y + bodyQ0p * bodyGy.y;
float bodyS = inversesqrt( max( max( dot( bodyT, bodyT ), dot( bodyB, bodyB ) ), 1e-20 ) );
normal = normalize( mat3( bodyT * bodyS, bodyB * bodyS, normal ) * vec3( bodyMapN.xy * ROLE_NORMAL[ bodyRole ], bodyMapN.z ) );`;

/** After lights_physical_fragment: the role's sheen and specular, as three's chunk would set them from the material's. */
const FRAGMENT_LIGHTS = /* glsl */ `
float bodySpec = ROLE_SPEC[ bodyRole ];
material.sheenColor = mix( vColor.rgb, ROLE_SHEEN_TO[ bodyRole ], ROLE_SHEEN_MIX[ bodyRole ] ) * ROLE_SHEEN[ bodyRole ];
material.sheenRoughness = clamp( ROLE_SHEEN_ROUGH[ bodyRole ], 0.0001, 1.0 );
material.specularColor = vec3( 0.04 * bodySpec );
material.specularColorBlended = mix( material.specularColor, diffuseColor.rgb, metalnessFactor );
material.specularF90 = bodySpec;
material.sheenColor *= 1.0 - hairMask + hairLight * ( 0.16 + 1.05 * strand );`;

/** Warm bounce across the shadow side and a broad sky reflection. Match the face to the head,
 * neck and fingers. Both terms use light arriving here, including the story fade to black. */
export const SKIN_LIGHT = /* glsl */ `
vec3 skyHalf = normalize( geometryViewDir + 0.92 * viewMatrix[1].xyz );
if ( skinMask > 0.0 ) {
  float skinDay = skinMask * openDay;
  float skinShade = 1.0;
  #if NUM_DIR_LIGHTS > 0
    float skinSun = dot( normal, directionalLights[ 0 ].direction );
    skinShade -= smoothstep( -0.25, 0.54, skinSun );
    // The transition from light into shade is warmer than the core shadow.
    // Use the sampled fill so this can never shine through a dark scene.
    float scatter = max( 0.0, 1.0 - 4.0 * skinSun * skinSun );
    float rim = 1.0 - saturate( dot( normal, geometryViewDir ) );
    float back = smoothstep( -0.12, 0.76, -skinSun );
    // Red travels further through skin. Broaden the boundary and let
    // ambient light reach the outer ear even when the head blocks the sun.
    float wrap = scatter * scatter + back * ( 0.34 * rim + 0.78 * thinSkin );
    reflectedLight.indirectDiffuse *= 1.0 + skinDay * wrap * vec3( 0.59, 0.19, 0.092 );
    #if NUM_DIR_LIGHTS == 1 && defined( RE_Direct )
      // Reuse the shadowed sun for the translucent fringe. Do not illuminate
      // the far side of a wall or expose skin in a darkened cutscene.
      float through = skinDay * thinSkin * back * ( 0.35 + 0.65 * rim );
      reflectedLight.directDiffuse += through * diffuseColor.rgb * vec3( 0.063, 0.023, 0.013 ) * directLight.color;
    #endif
  #endif
  reflectedLight.indirectDiffuse *= 1.0 + skinDay * skinShade * ( 0.42 + fillAmount ) * vec3( 0.49, 0.42, 0.38 );
  // The sky is above the world, including in close-ups and pitched views.
  float skyFacing = max( 0.0, dot( normal, skyHalf ) );
  float skySheen = pow4( skyFacing );
  reflectedLight.indirectSpecular += skinDay * ( 0.052 + 0.081 * skySheen ) * skySheen * irradiance;
  // Under a dim sky the broad reflection still traces the brow, nose and
  // cheek. Use incoming sky light, with less fill on high-albedo surfaces
  // and none where a room probe takes over. A story blackout stays black.
  float nightSkin = skinMask * ( 1.0 - uFigureDay ) * ( 1.0 - personLight.a ) * fillAmount;
  reflectedLight.indirectDiffuse *= 1.0 + nightSkin * vec3( 2.1, 1.75, 1.49 );
  reflectedLight.indirectSpecular += nightSkin * ( 0.005 + 0.091 * skySheen ) * irradiance * vec3( 1.18, 0.97, 0.82 );
}`;

const FLOOR_LIGHT = /* glsl */ `
// The floor blocks the lowest part of the light field on the boots.
// Reconstruct height in metres after skinning, including a lifted foot.
float floorHeight = cameraPosition.y - dot( vViewPosition, viewMatrix[1].xyz );
float nearFloor = 1.0 - smoothstep( 0.028, 0.195, abs( floorHeight ) );
reflectedLight.indirectDiffuse *= 1.0 - nearFloor * ( 0.19 - 0.13 * figureUp );`;

/** A broad reflection of the sky and a narrower one of the sun. Along a fibre the
 * incoming and outgoing slopes cancel at the highlight, even on mirrored locks. */
const HAIR_LIGHT = /* glsl */ `
if ( hairMask > 0.0 ) {
  // Groom v runs from root to tip. Ignore collapsed gradients on end caps
  // and attenuate twice at the roots, on the way in and on the way out.
  vec3 lockSlope = bodyB * bodyS;
  float slope2 = dot( lockSlope, lockSlope );
  vec3 lockAxis = lockSlope * inversesqrt( max( slope2, 0.004 ) );
  float fibre = hairLight * vDrape.w * min( 1.0, 250.0 * slope2 ) * ( 0.16 + 0.84 * strand * strand );
  float skySlope = dot( lockAxis, skyHalf );
  float silk = max( 0.0, 1.0 - 3.6 * skySlope * skySlope );
  float hairSky = openDay + 0.07 * ( 1.0 - uFigureDay ) * ( 1.0 - personLight.a );
  reflectedLight.indirectSpecular += fibre * hairSky * ( 0.022 + 0.20 * silk * silk )
    * ( 0.62 + 0.38 * figureUp ) * irradiance;
  #if NUM_DIR_LIGHTS == 1 && defined( RE_Direct )
    // The directional light runs last. Use its shadowed colour for
    // the narrow band and leave the lantern and fire highlights intact.
    float sunSlope = dot( lockAxis, geometryViewDir + directLight.direction );
    float ribbon = max( 0.0, 1.0 - 4.6 * sunSlope * sunSlope );
    float litFibre = fibre * max( 0.0, dot( normal, directLight.direction ) );
    reflectedLight.directSpecular += 0.021 * litFibre * ribbon * ribbon * directLight.color;
  #endif
}`;

/** `src` with `chunk`, which must be there exactly once, put in place of (`after` false) or followed by `text`. */
function edit(src: string, chunk: string, text: string, after: boolean): string {
  const at = src.indexOf(chunk);
  if (at < 0 || src.indexOf(chunk, at + 1) >= 0) throw new Error(`body material: three's shader has ${at < 0 ? 'no' : 'more than one'} ${chunk}`);
  return src.slice(0, at) + (after ? `${chunk}\n${text}` : text) + src.slice(at + chunk.length);
}

function bodyVertex(src: string): string {
  let s = edit(src, '#include <common>', VERTEX_DECLARATIONS, true);
  s = edit(s, '#include <begin_vertex>', VERTEX_BEGIN, true);
  s = edit(s, '#include <skinning_vertex>', VERTEX_SKINNED, true);
  // three's shadowmap_vertex, its directional offset scaled; the point and spot lines (the fire, the lantern) are three's.
  return edit(s, '#include <shadowmap_vertex>', terminatorShadowmapVertex(), false);
}

function bodyFragment(src: string): string {
  let s = edit(src, '#include <common>', FRAGMENT_DECLARATIONS, true);
  s = edit(s, '#include <map_fragment>', FRAGMENT_MAP, false);
  s = edit(s, '#include <roughnessmap_fragment>', FRAGMENT_ROUGHNESS, false);
  s = edit(s, '#include <normal_fragment_maps>', FRAGMENT_NORMAL, false);
  s = edit(s, '#include <lights_physical_fragment>', FRAGMENT_LIGHTS, true);
  return edit(s, '#include <aomap_fragment>', PROBE_GLSL + SKIN_LIGHT + FLOOR_LIGHT + HAIR_LIGHT, true);
}

// ---- The materials ----------------------------------------------------------------------------------------------------

interface BodyUniforms {
  uScalp: THREE.IUniform<THREE.Vector3>;
  personLight: THREE.IUniform<THREE.Vector4>;
  uFigureDay: THREE.IUniform<number>;
  uRoleOfPart: THREE.IUniform<Float32Array>;
  uFaceOfPart: THREE.IUniform<Float32Array>;
  uFrame: THREE.IUniform<THREE.Vector4>;
  uFaceHidden: THREE.IUniform<number>;
  uAttireMap: THREE.IUniform<THREE.Texture>;
  uAttireNormal: THREE.IUniform<THREE.Texture>;
  uAttireRough: THREE.IUniform<THREE.Texture>;
  uMetres: THREE.IUniform<number>;
  uTermK: THREE.IUniform<number>;
}

/** Each material's uniforms, for setFaceHidden. */
const UNIFORMS = new WeakMap<THREE.Material, BodyUniforms>();
/** One uMetres holder for each layered set, shared like its maps. */
const METRES = new WeakMap<LayeredMaps, THREE.IUniform<number>>();

function metresOf(maps: LayeredMaps): THREE.IUniform<number> {
  let held = METRES.get(maps);
  if (!held) METRES.set(maps, (held = { value: maps.metres }));
  return held;
}

/** One person's body material: its own tables, frame and face switch; the layered set's holders shared with everyone. */
export function bodyMaterial(t: BodyTemplate, maps: LayeredMaps): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, sheen: 1 });
  m.name = 'body';
  const f = bodyFrame(t);
  const uniforms: BodyUniforms = {
    uScalp: { value: new THREE.Vector3() },
    personLight: { value: new THREE.Vector4(0, 0, 0, 0) },
    uFigureDay: FIGURE_DAY,
    uRoleOfPart: { value: roleTable(t.parts) },
    uFaceOfPart: { value: faceTable(t.parts) },
    uFrame: { value: new THREE.Vector4(f.cx, f.cz, f.y0, f.km) },
    uFaceHidden: { value: 0 },
    uAttireMap: maps.map,
    uAttireNormal: maps.normalMap,
    uAttireRough: maps.roughnessMap,
    uMetres: metresOf(maps),
    uTermK: TERM_K,
  };
  UNIFORMS.set(m, uniforms);
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = bodyVertex(shader.vertexShader);
    shader.fragmentShader = bodyFragment(shader.fragmentShader);
  };
  m.customProgramCacheKey = bodyKey;
  return m;
}

export function setFigureLight(m: THREE.Material, sample?: THREE.Vector4): void {
  const u = UNIFORMS.get(m)?.personLight.value;
  if (sample) u?.copy(sample);
  else u?.set(0, 0, 0, 0);
}

/** Folds the model's own face features away (hidden) or shows them: a uniform; nothing else. */
export function setFaceHidden(m: THREE.MeshPhysicalMaterial, hidden: boolean): void {
  const u = UNIFORMS.get(m);
  if (!u) throw new Error('setFaceHidden: not a body material');
  u.uFaceHidden.value = hidden ? 1 : 0;
}

/**
 * Gives `person` (makePerson's) its own body material, and the body's depth material for the shadow pass
 * (bodyDepthMaterial), keeping its geometry; returns the body material.
 */
export function dressPerson(person: THREE.Object3D, t: BodyTemplate, maps: LayeredMaps): THREE.MeshPhysicalMaterial {
  const mesh = person.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh | undefined;
  if (!mesh) throw new Error('dressPerson: the person has no skinned mesh');
  const m = bodyMaterial(t, maps);
  const skin = mesh.geometry.getAttribute('part').array.indexOf(t.parts.indexOf('Skin'));
  if (skin >= 0) UNIFORMS.get(m)!.uScalp.value.fromBufferAttribute(mesh.geometry.getAttribute('color'), skin);
  mesh.geometry.setAttribute('hem', hems(t));
  mesh.material = m;
  mesh.customDepthMaterial = bodyDepthMaterial(m);
  return m;
}

// ---- The body's depth, for the shadow pass ------------------------------------------------------------------------------

/**
 * Every person's depth customProgramCacheKey: one depth program for all of them, keyed apart from three's own. A part
 * the colour pass folds away casts nothing either: three's own depth material would still draw the model's eyes and
 * brows into the shadow map while the face layer stands in for them.
 */
export const BODY_DEPTH_PROGRAM = 'peopleBodyDepth';
const bodyDepthKey = (): string => BODY_DEPTH_PROGRAM;

const DEPTH_DECLARATIONS = /* glsl */ `
attribute float part;
uniform float uFaceOfPart[ ${PART_SLOTS} ];
uniform float uFaceHidden;`;

/** After skinning: the colour pass's own fold (VERTEX_SKINNED), on the same part table and switch. */
const DEPTH_SKINNED = /* glsl */ `
int bodyPart = clamp( int( part + 0.5 ), 0, ${PART_SLOTS - 1} );${VERTEX_SKINNED}`;

function bodyDepthVertex(src: string): string {
  return edit(edit(src, '#include <common>', DEPTH_DECLARATIONS, true), '#include <skinning_vertex>', DEPTH_SKINNED, true);
}

/** Every depth material bodyDepthMaterial made, until it is freed. */
const DEPTHS = new WeakSet<THREE.Material>();

/**
 * `body`'s depth material for the shadow pass (the mesh's customDepthMaterial): three's MeshDepthMaterial, skinned as
 * the mesh is, with the face features folded on `body`'s own switch (setFaceHidden), so a hidden part never casts. A
 * material each, since each body's switch is its own, but every one has the same text and key, so all of them share one
 * program, which the run's compile builds in its warm draw (gfx/shadowWarm draws each new mesh with its own depth
 * material), as it builds the body program.
 */
export function bodyDepthMaterial(body: THREE.MeshPhysicalMaterial): THREE.MeshDepthMaterial {
  const u = UNIFORMS.get(body);
  if (!u) throw new Error('bodyDepthMaterial: not a body material');
  const m = new THREE.MeshDepthMaterial();
  m.name = 'bodyDepth';
  const uniforms = { uFaceOfPart: u.uFaceOfPart, uFaceHidden: u.uFaceHidden };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = bodyDepthVertex(shader.vertexShader);
  };
  m.customProgramCacheKey = bodyDepthKey;
  DEPTHS.add(m);
  return m;
}

/**
 * Frees `person`'s body material and its depth material (dressPerson's), if it wears them: the renderer lets go of its
 * use of each one program.
 * Never the attire textures, which are the session's, and never a material that is not a body material (an undressed
 * person's is the template's, shared). A second call does nothing.
 */
export function disposeBodyMaterial(person: THREE.Object3D): void {
  const mesh = person.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh | undefined;
  const depth = mesh?.customDepthMaterial;
  if (mesh && depth && DEPTHS.has(depth)) {
    DEPTHS.delete(depth);
    depth.dispose();
    mesh.customDepthMaterial = undefined;
  }
  const m = mesh?.material;
  if (!(m instanceof THREE.Material) || !UNIFORMS.has(m)) return;
  UNIFORMS.delete(m);
  m.dispose();
}
