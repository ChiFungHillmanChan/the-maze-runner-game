import * as THREE from 'three';
import { meshSpace, roleOf, type BodyTemplate, type PartRole } from '../characters';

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

/** Each part's ROLE_INDEX, in `parts` order, in 8 slots (the rest keep); throws over 8 parts. */
export function roleTable(parts: readonly string[]): Float32Array {
  return partTable(parts, (p) => ROLE_INDEX[roleOf(p)], ROLE_INDEX.keep);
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

/** uTermK: the least that clears the woven hatch a face casts on itself where it turns side-on to the sun (1 m, High). */
export const TERMINATOR_K = 5;

/**
 * Every body's one uTermK holder, set here once. The shadow terminator: smooth normals on a coarse head meet the sun
 * side-on, where a push along the light moves the depth not at all, so the body's sun lookup moves out along its normal
 * further as it turns from the sun, to 1 + TERMINATOR_K times three's normalBias side-on and turned away.
 */
const TERM_K: THREE.IUniform<number> = { value: TERMINATOR_K };

const VERTEX_DECLARATIONS = /* glsl */ `
attribute float part;
uniform float uRoleOfPart[ ${PART_SLOTS} ];
uniform float uFaceOfPart[ ${PART_SLOTS} ];
uniform float uFaceHidden;
uniform float uTermK;
varying float vRole;
varying vec3 vBodyPos;
// The sun's normal offset's scale: 1 facing the sun, the most side-on and turned away. The way to the sun is the shadow
// camera's +z, minus its shadow matrix's depth row (three's box, its depth growing away from the light).
float bodyTerminator( vec3 n, mat4 shadowMatrix ) {
	vec3 toSun = - normalize( vec3( shadowMatrix[ 0 ].z, shadowMatrix[ 1 ].z, shadowMatrix[ 2 ].z ) );
	return 1.0 + uTermK * ( 1.0 - saturate( dot( n, toSun ) ) );
}`;

/** three's directional normal offset in shadowmap_vertex, and the body's, scaled; each [ i ] on its one line, as three unrolls it. */
const THREE_DIR_OFFSET = 'shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 );';
const BODY_DIR_OFFSET =
  'shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * ( directionalLightShadows[ i ].shadowNormalBias * bodyTerminator( shadowWorldNormal, directionalShadowMatrix[ i ] ) ), 0 );';

const VERTEX_BEGIN = /* glsl */ `
int bodyPart = clamp( int( part + 0.5 ), 0, ${PART_SLOTS - 1} );
vRole = uRoleOfPart[ bodyPart ];
vBodyPos = position; // the bind pose: the cloth stays on the body as it moves`;

/** After skinning: the model's face features fold to the origin while the face layer is fully in, so their triangles have no area. */
const VERTEX_SKINNED = /* glsl */ `
transformed *= 1.0 - uFaceHidden * uFaceOfPart[ bodyPart ];`;

const FRAGMENT_DECLARATIONS = /* glsl */ `
uniform sampler2DArray uAttireMap;
uniform sampler2DArray uAttireNormal;
uniform sampler2DArray uAttireRough;
uniform vec4 uFrame; // cx, cz, y0, km
uniform float uMetres;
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
diffuseColor.rgb *= mix( vec3( 1.0 ), bodyAlbedo.rgb, ROLE_ALBEDO[ bodyRole ] );`;

/** In place of roughnessmap_fragment: the role's roughness, times the map's green as three reads it. */
const FRAGMENT_ROUGHNESS = /* glsl */ `
float roughnessFactor = ROLE_ROUGH[ bodyRole ] * bodyRough;`;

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
material.specularF90 = bodySpec;`;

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
  return edit(s, '#include <shadowmap_vertex>', edit(THREE.ShaderChunk.shadowmap_vertex, THREE_DIR_OFFSET, BODY_DIR_OFFSET, false), false);
}

function bodyFragment(src: string): string {
  let s = edit(src, '#include <common>', FRAGMENT_DECLARATIONS, true);
  s = edit(s, '#include <map_fragment>', FRAGMENT_MAP, false);
  s = edit(s, '#include <roughnessmap_fragment>', FRAGMENT_ROUGHNESS, false);
  s = edit(s, '#include <normal_fragment_maps>', FRAGMENT_NORMAL, false);
  return edit(s, '#include <lights_physical_fragment>', FRAGMENT_LIGHTS, true);
}

// ---- The materials ----------------------------------------------------------------------------------------------------

interface BodyUniforms {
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
