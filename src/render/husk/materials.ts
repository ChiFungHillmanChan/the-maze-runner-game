import * as THREE from 'three';
import '../gfx/lightSkip'; // before any shader is built: the point lights skip their lighting out of reach
import type { Aware } from '../gfx/aware';
import { FOG_TAIL, STOCK_TONEMAPPING } from '../gfx/fogFirst';
import type { HUSK_SETS } from '../gfx/paint/huskSets';
import type { GraphicsValues } from '../gfx/settings';
import { sessionSurfaces, type SurfaceSet, type Surfaces } from '../gfx/surfaces';
import { CANYON } from '../maze/stone';
import { CORE_AT, CORE_COLOR, CORE_R, type V3 } from './pure/frame';
import { CORE_GONE, CORE_I, HALO, rootGlow, stoneGlow } from './pure/glow';
import { PART } from './pure/joints';

// The Husk's materials, look C ("Cracked monolith"): the approved Husk mockup's (mockup-husks.html: HUSK_VS_*, HUSK_FS_GLOW,
// coreMaterial, haloMaterial, huskMaterials) brought into the game. Nothing in the game draws them yet (Task 6's herd will).
//
// - The stone and the root are three's MeshStandardMaterial on their sets (gfx/paint/huskSets), each patched by
//   onBeforeCompile: the rig in the vertex stage, the core's light through the cracks and the canyon's mist in the fragment.
//   The core and the halo are ShaderMaterials; the shadow's depth material carries the rig, so the moon's shadow moves with it.
// - The rig (lane huskrig): the figure is 13 rigid parts (pure/joints.ts), each vertex marked with its part (aPart, the
//   shape's). Each figure's pose is its row of the herd's joint texture (uJoints, one per herd): its parts' transforms, three
//   RGBA texels of [R | t] rows each, fetched by the part and the instance's slot (gl_InstanceID), before three's instance
//   matrix. The pulse rides the instance's aCore (HUSK_ATTRS). The six materials share one uJoints uniform object
//   (HuskMaterials.joints), which each herd points at its own texture in its render-time sync.
// - Six programs (the rag's since stage 4), each keyed apart (HUSK_KEYS), the same every time. A setting (huskHears) writes uniforms only: never a
//   define, a texture, a material's visibility or anything that compiles. The textures are the sets' stand-ins until painted,
//   so a map never goes from none to some.
// - It composes with fog first (gfx/fogFirst.ts): the stone's and the root's fog chunks are never touched, and the mist is
//   mixed in linear light just before `#include <tonemapping_fragment>`, as stone.ts's is. The core takes three's chunks;
//   the halo is added, never fogged toward the fog's colour, so it tone-maps with three's stock chunk (STOCK_TONEMAPPING).
// - It throws, naming it, when a piece of three's shader it patches is not there: a three upgrade fails loudly, once.

/** The program keys: one each. */
export const HUSK_KEYS = {
  stone: 'husk:stone', root: 'husk:root', core: 'husk:core', halo: 'husk:halo', depth: 'husk:depth', rag: 'husk:rag',
} as const;

/** Look C's surfaces: the stone's and the root's tint, roughness and relief (the mockup's HUSK_LOOK.C and its root). */
export const HUSK_LOOK = { stone: { tint: 0xcfc8be, rough: 1, nScale: 2.2 }, root: { tint: 0xe6dccf, rough: 1, nScale: 1.3 } } as const;

/** The instance attributes every Husk program reads, a slot each: what the herd writes besides its joint texture. */
export const HUSK_ATTRS = { core: 'aCore' } as const;

export interface HuskMaterials {
  readonly stone: THREE.MeshStandardMaterial;
  readonly root: THREE.MeshStandardMaterial;
  readonly core: THREE.ShaderMaterial;
  readonly halo: THREE.ShaderMaterial;
  /** The stone's and the root's customDepthMaterial: the rig, so the moon's shadow walks with the figure. */
  readonly depth: THREE.MeshDepthMaterial;
  /**
   * The rag round the neck (stage 4): plain white cloth, tinted per Husk by three's instance colour (its person's), on
   * the rig (the torso's joint, by aPart). It casts nothing and takes no shadow.
   */
  readonly rag: THREE.MeshStandardMaterial;
  /**
   * uJoints, the one uniform object all six read: the joint texture of the herd being drawn. Each herd sets `value` to
   * its own in its render-time sync (exactly one herd is drawn a render: three uploads a material's uniforms at its first
   * draw in each render()). Null until a herd syncs.
   */
  readonly joints: { value: THREE.Texture | null };
}

/** The Husk's two sets (Task 1's names). */
const STONE_SET: keyof typeof HUSK_SETS = 'huskstone', ROOT_SET: keyof typeof HUSK_SETS = 'huskroot';

/** A GLSL float literal. */
export const glf = (v: number): string => (Number.isInteger(v) ? `${v}.0` : String(v));
const vec3Of = (a: V3): string => `vec3( ${a.map(glf).join(', ')} )`;

/** `src` with its first `needle` replaced by `by`; throws, naming it, when the needle is not there. */
function swap(src: string, needle: string, by: string): string {
  const at = src.indexOf(needle);
  if (at < 0) throw new Error(`husk: no ${needle} in the shader (three r${THREE.REVISION}); the Husk's patch cannot be applied`);
  return src.slice(0, at) + by + src.slice(at + needle.length);
}

/** three's chunk `name`, with every `needle` replaced by `by`; throws when it holds none. */
function chunkWith(name: string, needle: string, by: string): string {
  const chunk = (THREE.ShaderChunk as unknown as Record<string, string>)[name];
  if (!chunk?.includes(needle)) throw new Error(`husk: three's ${name} has no '${needle}' (three r${THREE.REVISION}); the Husk's patch cannot be applied`);
  return chunk.replaceAll(needle, by);
}

// ---- the rig, in the vertex stage -----------------------------------------------------------------------------------

/**
 * The joint fetch, word for word in every Husk program's vertex stage (after `#include <common>` in the patched three
 * ones): uJoints and huskJoint(), huskTurn() and huskMove(). Part p's transform for this instance is texels p * 3 + k of
 * the instance's row, gl_InstanceID: its slot in the herd's joint texture. No statement of main() is in it.
 */
export const HUSK_JOINTS = `uniform highp sampler2D uJoints;
// Part \`part\`'s transform for this instance: three rows of [R | t] (pure/joints.ts), texels part * 3 + k of row gl_InstanceID.
void huskJoint( int part, out vec4 j0, out vec4 j1, out vec4 j2 ) {
  int x = part * 3;
  j0 = texelFetch( uJoints, ivec2( x, gl_InstanceID ), 0 );
  j1 = texelFetch( uJoints, ivec2( x + 1, gl_InstanceID ), 0 );
  j2 = texelFetch( uJoints, ivec2( x + 2, gl_InstanceID ), 0 );
}
// v turned by the part (it is rigid: its normal turns by R too), and p moved by it: R p + t.
vec3 huskTurn( vec4 j0, vec4 j1, vec4 j2, vec3 v ) { return vec3( dot( j0.xyz, v ), dot( j1.xyz, v ), dot( j2.xyz, v ) ); }
vec3 huskMove( vec4 j0, vec4 j1, vec4 j2, vec3 p ) { return huskTurn( j0, j1, j2, p ) + vec3( j0.w, j1.w, j2.w ); }`;

/** The rag's attribute: the vertex's part (the shape's; every one the torso's). */
const RAG_ATTRS = 'attribute float aPart;';

/** The stone's, the root's and the depth's attributes: the vertex's part (the shape's) and the instance's pulse (the herd's). */
const SURFACE_ATTRS = `attribute float aPart; attribute float ${HUSK_ATTRS.core};`;

/** This vertex's part's joint, for this instance: fetched once, at the normal in the stone and the root, at the position in the depth. */
const FETCH = 'vec4 hJ0, hJ1, hJ2; huskJoint( int( aPart + 0.5 ), hJ0, hJ1, hJ2 );';

/** After beginnormal_vertex, in the stone and the root: the normal turns with its part. The rest normal is kept (hRestN). */
const NORMAL_BLOCK = `${FETCH}\nvec3 hRestN = objectNormal; objectNormal = huskTurn( hJ0, hJ1, hJ2, objectNormal );`;

/**
 * After begin_vertex: the vertex moves with its part, in the figure's frame; three's instancing applies instanceMatrix
 * after it (project_vertex). The depth's is this, so the shadow walks with the figure.
 */
const MOVE = 'transformed = huskMove( hJ0, hJ1, hJ2, transformed );';

/** The stone's and the root's varyings, written after the move: rest space for the glow, the world's for the mist. */
const SURFACE_VARYINGS = 'varying vec3 vObj; varying vec3 vObjN; varying float vCore; varying vec3 vHW;';

/**
 * The rest position and normal for the glow (the cracks fall off from the core's rest place, the mockup's aCore, so they
 * ride the part instead of swimming through it); the posed one for the mist. The maps ride the part by their uv.
 */
const SURFACE_OUT = `vObj = hRest; vObjN = hRestN; vCore = aCore;
{ // the world position, for the mist
  mat4 hM = modelMatrix;
  #ifdef USE_INSTANCING
  hM = modelMatrix * instanceMatrix;
  #endif
  vHW = ( hM * vec4( transformed, 1.0 ) ).xyz;
}`;

function surfaceVertex(src: string): string {
  let vs = swap(src, '#include <common>', `#include <common>\n${SURFACE_ATTRS}\n${HUSK_JOINTS}\n${SURFACE_VARYINGS}`);
  vs = swap(vs, '#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${NORMAL_BLOCK}`);
  return swap(vs, '#include <begin_vertex>', `#include <begin_vertex>\nvec3 hRest = transformed; ${MOVE}\n${SURFACE_OUT}`);
}

/** The rag's vertex stage: the rig only (the stone's normal turn and move), no glow or mist. */
function ragVertex(src: string): string {
  let vs = swap(src, '#include <common>', `#include <common>\n${RAG_ATTRS}\n${HUSK_JOINTS}`);
  vs = swap(vs, '#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${NORMAL_BLOCK}`);
  return swap(vs, '#include <begin_vertex>', `#include <begin_vertex>\n${MOVE}`);
}

/** three's depth program, rigged: the fetch and the move only (its beginnormal_vertex sits inside `#ifdef USE_DISPLACEMENTMAP`). */
function depthVertex(src: string): string {
  const vs = swap(src, '#include <common>', `#include <common>\n${SURFACE_ATTRS}\n${HUSK_JOINTS}`);
  return swap(vs, '#include <begin_vertex>', `#include <begin_vertex>\n${FETCH}\n${MOVE}`);
}

// ---- the glow and the mist, in the fragment stage -------------------------------------------------------------------

const SURFACE_PARS = `uniform vec3 uCore; uniform vec3 uGlowCol; uniform float uCoreI; uniform vec4 uGlow;
uniform vec4 uMist; uniform vec3 uMistColor; uniform float uDim;
${SURFACE_VARYINGS}`;

/**
 * After emissivemap_fragment: the mockup's HUSK_FS_GLOW in shares of the core (H4). The core's light where the stone is split
 * (A = 0 in the painter's cracks), falling off from the core, and the core lighting whatever faces it from close by, summed
 * and clamped to 1 (glowShare's twin) in the core's own colour and intensity. Under the night's FogExp2 the sum takes the
 * core's own fade (CORE_FADE), as the core's light does, so the fog takes the cracks no later than the core (H4; Task 9 fix
 * round 1: fog first's tail alone left them glowing round a dark core from 34 to 34.85 m). No pow: exp and clamps only.
 */
const GLOW = `{ // the core's light through the cracks and on what faces it: a share of the core's own, never more (H4)
  float hd = distance( vObj, uCore );
  float crack = 1.0 - texture2D( map, vMapUv ).a;
  float hg = crack * ( uGlow.x * exp( - hd / max( uGlow.y, 0.01 ) ) + uGlow.w );
  vec3 toC = ( uCore - vObj ) / max( hd, 1e-3 );
  float hw = uGlow.z * exp( - hd / 0.1 ) * clamp( dot( normalize( vObjN ), toC ) * 0.6 + 0.4, 0.0, 1.0 );
  float hs = clamp( hg + hw, 0.0, 1.0 );
  #if defined( USE_FOG ) && defined( FOG_EXP2 )
  hs *= coreFade( fogDensity * vFogDepth );
  #endif
  totalEmissiveRadiance += uGlowCol * uCoreI * max( vCore, 0.0 ) * hs;
}`;

/**
 * Before tonemapping_fragment: stone.ts's mist block word for word (pure/shade.ts's mistShare), reading vHW for vWPos and
 * without its Yard (`* ( 1.0 - stoneOpen )`): the Husk stands in the canyon's mist, never in its shade (H7). No sky share, no bounce.
 */
const MIST = `{ // the mist (pure/shade.ts's mistShare; the floor is y 0), toward its colour in a scene's dark, in linear light
  float hf = max( uMist.y, 0.05 );
  float ec = exp( - cameraPosition.y / hf ), ep = exp( - vHW.y / hf ), dy = vHW.y - cameraPosition.y;
  float mean = abs( dy ) < 0.02 ? ec : ( ec - ep ) * hf / dy;
  float share = 1.0 - exp( - max( uMist.x, 0.0 ) * length( vHW - cameraPosition ) * mean );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, uMistColor * uDim, clamp( share, 0.0, 1.0 ) );
}
`;

function surfaceFragment(src: string): string {
  let fs = swap(src, '#include <common>', `#include <common>\n${SURFACE_PARS}\n${CORE_FADE}`);
  fs = swap(fs, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${GLOW}`);
  // A bumped face turned from a light gets none of it, whatever its normal map says (stone.ts's line).
  fs = swap(fs, '#include <lights_fragment_begin>', chunkWith('lights_fragment_begin', 'RE_Direct( directLight,',
    'directLight.color *= smoothstep( -0.03, 0.1, dot( nonPerturbedNormal, directLight.direction ) );\n\t\tRE_Direct( directLight,'));
  return swap(fs, '#include <tonemapping_fragment>', `${MIST}#include <tonemapping_fragment>`);
}

// ---- the core and the halo ------------------------------------------------------------------------------------------

/** The core and the halo ride the chest: the torso's joint (the waist's), for this instance. */
const CHEST = `vec4 hJ0, hJ1, hJ2; huskJoint( ${PART.torso}, hJ0, hJ1, hJ2 );`;

const CORE_VS = `#include <common>
#include <fog_pars_vertex>
attribute float ${HUSK_ATTRS.core};
${HUSK_JOINTS}
varying vec3 vN; varying vec3 vV; varying float vCore;
void main() {
  ${CHEST}
  vec3 transformed = huskMove( hJ0, hJ1, hJ2, position );
  vec3 objectNormal = huskTurn( hJ0, hJ1, hJ2, normal );
  vec4 mvPosition = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  objectNormal = mat3( instanceMatrix ) * objectNormal;
  #endif
  mvPosition = modelViewMatrix * mvPosition;
  vN = normalize( normalMatrix * objectNormal ); vV = normalize( - mvPosition.xyz ); vCore = aCore;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

/**
 * The core's own fade (glow.ts's coreFade), at x = density × view depth: 1 to FOG_TAIL.from, 0 from CORE_GONE, both written
 * in as constants (no uniform), so the core, its halo and the cracks it lights are gone by 34 m on the night, ahead of fog
 * first's tail (Task 9 round 2 and fix round 1). The core's fragment, the halo's vertex stage and the stone's and the
 * root's fragment (GLOW) each hold it once.
 */
export const CORE_FADE = `float coreFade( float x ) {
  return 1.0 - smoothstep( ${glf(FOG_TAIL.from)}, ${glf(CORE_GONE)}, x );
}`;

/**
 * The core: its own green, half at the rim, no white (H5), faded by coreFade under the night's FogExp2; fog first then
 * mixes the fog in its tonemapping_fragment.
 */
const CORE_FS = `#include <common>
#include <fog_pars_fragment>
uniform vec3 uCol; uniform float uI;
varying vec3 vN; varying vec3 vV; varying float vCore;
${CORE_FADE}
void main() {
  vec3 n = normalize( vN ), v = normalize( vV );
  float f = clamp( dot( n, v ), 0.0, 1.0 );
  vec3 c = mix( uCol * 0.5, uCol, f * f ) * uI * vCore;
  #if defined( USE_FOG ) && defined( FOG_EXP2 )
  c *= coreFade( fogDensity * vFogDepth );
  #endif
  gl_FragColor = vec4( c, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/**
 * The halo's fog: what three's FogExp2 leaves of it at view depth z, times fog first's tail (FOG_TAIL, written in as
 * constants), so the halo fades out as the core does, whose fog first's chunk takes the same two numbers (H6; glow.ts's
 * fogLeft, its twin), and times the core's own fade (CORE_FADE, glow.ts's coreFade), as the core's light is. No uniform
 * of its own.
 */
export const HALO_FOG = `float haloFog( float z ) {
  float x = fogDensity * z;
  return exp( - x * x ) * ( 1.0 - smoothstep( ${glf(FOG_TAIL.from)}, ${glf(FOG_TAIL.to)}, x ) ) * coreFade( x );
}`;

/**
 * The halo's card: the mockup's, at the core's centre on the moving chest, pulled toward the eye so the body never cuts it. The hole
 * and the fog read the core's view-space centre c before the pull: the hole is the core's own disc on the card, vHole (glow.ts's
 * holeAt: its silhouette, CORE_R / sqrt(d² − CORE_R²), where the card stands, d − pull out, over the card's half-size); off the
 * axis that disc is an ellipse, stretched by vStretch = d / −c.z along vDir, the way out from the axis (glow.ts's holeStretch);
 * and the fog is by the view depth −c.z, as three's fog is the core's.
 */
const HALO_VS = `#include <common>
uniform float uSize; uniform float fogDensity;
attribute float ${HUSK_ATTRS.core};
${HUSK_JOINTS}
varying vec2 vUv; varying float vAtt; varying float vCore; varying float vStretch; varying vec2 vDir; varying float vHole;
${CORE_FADE}
${HALO_FOG}
void main() {
  ${CHEST}
  vec3 at = huskMove( hJ0, hJ1, hJ2, ${vec3Of(CORE_AT)} );
  vec4 c = vec4( at, 1.0 );
  #ifdef USE_INSTANCING
  c = instanceMatrix * c;
  #endif
  c = modelViewMatrix * c;
  float d = length( c.xyz ), z = max( - c.z, 1e-3 );
  vStretch = d / z;
  vDir = c.xy / max( length( c.xy ), 1e-4 );
  vHole = ${glf(CORE_R)} * ( d - min( 0.4, d * 0.5 ) ) / ( sqrt( max( d * d - ${glf(CORE_R)} * ${glf(CORE_R)}, 1e-6 ) ) * uSize );
  vAtt = haloFog( z );
  vCore = aCore;
  c.xyz += normalize( - c.xyz ) * min( 0.4, d * 0.5 );
  vUv = uv * 2.0 - 1.0; c.xy += vUv * uSize;
  gl_Position = projectionMatrix * c;
}`;

/**
 * The halo: glow.ts's haloA, round the core's disc (H6, ruling 3): none of it inside HALO_EDGE of the disc, its whole at the
 * disc's rim. r is the card radius with its part along vDir un-stretched, so off the axis the core's ellipse is a circle of
 * radius vHole; the halo's own fall-off reads the card's true r². Additive, so three's stock tone mapping, no fog chunk.
 */
const HALO_FS = `uniform vec3 uCol; uniform float uI;
varying vec2 vUv; varying float vAtt; varying float vCore; varying float vStretch; varying vec2 vDir; varying float vHole;
const float HALO_EDGE = ${glf(HALO.edge)};
void main() {
  float r2 = dot( vUv, vUv );
  vec2 q = vUv - vDir * dot( vUv, vDir ) * ( 1.0 - 1.0 / vStretch );
  float r = length( q );
  float a = exp( - r2 * 6.0 ) * ( 1.0 - smoothstep( 0.55, 1.0, r2 ) ) * smoothstep( vHole * HALO_EDGE, vHole, r );
  gl_FragColor = vec4( uCol * uI * vCore * a * vAtt, 1.0 );
${STOCK_TONEMAPPING}
  #include <colorspace_fragment>
}`;

// ---- the materials ------------------------------------------------------------------------------------------------

/** The uniform holders a set of materials reads and its Aware writes: made once with it. */
interface Holders {
  readonly stoneGlow: { value: THREE.Vector4 };
  readonly rootGlow: { value: THREE.Vector4 };
  readonly haloI: { value: number };
}

const HOLDERS = new WeakMap<HuskMaterials, Holders>();
const MADE = new WeakMap<Surfaces, HuskMaterials>();

type Look = (typeof HUSK_LOOK)[keyof typeof HUSK_LOOK];

/** The stone or the root: its set's maps (the third as both roughness and cavity, as stone.ts's), its look, its patch. */
function surface(set: SurfaceSet, look: Look, key: string, uniforms: Readonly<Record<string, THREE.IUniform>>): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    map: set.map, normalMap: set.normalMap, normalScale: new THREE.Vector2(look.nScale, look.nScale),
    roughnessMap: set.roughnessMap, aoMap: set.roughnessMap, color: look.tint, roughness: look.rough, metalness: 0,
  });
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = surfaceVertex(shader.vertexShader);
    shader.fragmentShader = surfaceFragment(shader.fragmentShader);
  };
  return m;
}

function make(s: Surfaces): HuskMaterials {
  // One green and one intensity for the core, its cracks and its halo: the core's own objects.
  const uCol = { value: new THREE.Color(CORE_COLOR) }, uI = { value: CORE_I };
  const uCore = { value: new THREE.Vector3(...CORE_AT) };
  const joints: { value: THREE.Texture | null } = { value: null };
  const held: Holders = {
    stoneGlow: { value: new THREE.Vector4().fromArray(stoneGlow(false, [])) },
    rootGlow: { value: new THREE.Vector4().fromArray(rootGlow(false, [])) },
    haloI: { value: HALO.i },
  };
  const shared = { uCore, uGlowCol: uCol, uCoreI: uI, uMist: CANYON.uMist, uMistColor: CANYON.uMistColor, uDim: CANYON.uDim, uJoints: joints };
  const stone = surface(s.set(STONE_SET), HUSK_LOOK.stone, HUSK_KEYS.stone, { ...shared, uGlow: held.stoneGlow });
  const root = surface(s.set(ROOT_SET), HUSK_LOOK.root, HUSK_KEYS.root, { ...shared, uGlow: held.rootGlow });

  const core = new THREE.ShaderMaterial({
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uCol, uI, uJoints: joints },
    vertexShader: CORE_VS, fragmentShader: CORE_FS,
  });
  core.customProgramCacheKey = () => HUSK_KEYS.core;

  // fog: true for fogDensity; three's refreshFogUniforms writes fogColor on every such material, so all four are its own clones.
  const halo = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uCol, uI: held.haloI, uSize: { value: HALO.size }, uJoints: joints },
    vertexShader: HALO_VS, fragmentShader: HALO_FS,
  });
  halo.customProgramCacheKey = () => HUSK_KEYS.halo;

  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.customProgramCacheKey = () => HUSK_KEYS.depth;
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.uJoints = joints;
    shader.vertexShader = depthVertex(shader.vertexShader);
  };

  const rag = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  rag.customProgramCacheKey = () => HUSK_KEYS.rag;
  rag.onBeforeCompile = (shader) => {
    shader.uniforms.uJoints = joints;
    shader.vertexShader = ragVertex(shader.vertexShader);
  };

  const m: HuskMaterials = { stone, root, core, halo, depth, rag, joints };
  HOLDERS.set(m, held);
  return m;
}

/** One set of materials per Surfaces (the session's by default): the same objects on every call. */
export function huskMaterials(s: Surfaces = sessionSurfaces()): HuskMaterials {
  let m = MADE.get(s);
  if (!m) {
    m = make(s);
    MADE.set(s, m);
  }
  return m;
}

/** graphics(v): relief, wrap and halo by Detail distance and Glow. Uniforms only. */
export function huskHears(m: HuskMaterials): Aware {
  const held = HOLDERS.get(m);
  if (!held) throw new Error('husk: huskHears takes the materials huskMaterials made');
  const terms: number[] = [0, 0, 0, 0];
  return {
    graphics(v: Readonly<GraphicsValues>): void {
      const simple = v.detail === 'near';
      m.stone.normalScale.setScalar(simple ? 0 : HUSK_LOOK.stone.nScale);
      m.root.normalScale.setScalar(simple ? 0 : HUSK_LOOK.root.nScale);
      held.stoneGlow.value.fromArray(stoneGlow(simple, terms));
      held.rootGlow.value.fromArray(rootGlow(simple, terms));
      held.haloI.value = HALO.i * (v.glow ? 1 : HALO.noGlow);
    },
  };
}
