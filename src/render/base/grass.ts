import * as THREE from 'three';
import { mulberry32 } from '../../core/rng';
import { makeAware } from '../gfx/aware';
import { MASK_SPAN } from '../gfx/paint/baseMask';
import { PAINT_FLAT } from '../gfx/painters';
import type { GraphicsValues } from '../gfx/settings';
import { sessionSurfaces, type Surfaces } from '../gfx/surfaces';
import { WIND, WIND_GLSL } from '../gfx/wind';
import {
  BLADE, DRAW, FADE_FROM, FLOWER_COLOURS, FLOWER_EVERY, FLOWER_WIDE, FOOT_SHADE, FORWARD, GRASS, MASK_CUT, NARROW, PALETTE,
  grassInReach,
} from './pure/grassField';

// The yard's grass and its wildflowers (the mockup's buildGrass, keepNormals and windGrass, look C): one instanced mesh of
// GRASS.dense.blades blades, made once, `count` of them drawn. The vertex shader stands each blade in a tile round the eye
// and grows it from the yard's mask (`basemask`), so no blade is placed on the CPU and nothing is done per frame but the
// count: the arithmetic is pure/grassField.ts's, step for step (each step below names its function there). A cut, a
// respawn or a debug jump shows the grass round the new eye on the next frame (story rule 1). Out in the maze the count is
// 0 and the grass costs no draw. Lowering the Grass density sets the count, the draw range and two uniforms: the same
// geometry, the same material, the same program.

/** The grass material's program key: its own, as it is patched (P5). */
export const GRASS_KEY = 'baseGrass';

/** The uniforms the grass's shaders read, the same objects for good: the wind's time is WIND's. */
export interface GrassUniforms {
  readonly uTime: { value: number };
  /** The radius of the tile round the eye (GRASS[density].radius). */
  readonly uRadius: { value: number };
  /** 1 while flowers show, 0 for none (`short`). */
  readonly uFlowers: { value: number };
  /** The yard's mask: the session's `basemask` texture, a stand-in of no grass until it is painted. */
  readonly uMask: { value: THREE.Texture };
}

/** The blade's rows: at 0, ⅓ and ⅔ of its height a pair, and its tip. */
const ROWS = [0, 1 / 3, 2 / 3] as const;
/** The seed of the blades' order, places and colours: the same grass every time. */
const BLADE_SEED = 21;
/** A blade's seed is never quite 1, which a 32-bit float would round up to (its x and z, and its shade). */
const UNDER_ONE = 1 - 2 ** -20;

/**
 * One blade in its own frame, y its share of the height (0..1) and x, z in metres: across it, narrowing from BLADE.width,
 * and out along its bend. Indices 0–14 are the tall blade (two quads and the tip), 15–23 the short one (one quad to ⅔ and
 * the tip).
 */
function bladeGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const t of ROWS) {
    const w = BLADE.width * Math.pow(1 - t, NARROW), z = BLADE.bend * t * t;
    pos.push(-w / 2, t, z, w / 2, t, z);
  }
  pos.push(0, 1, BLADE.bend);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 7 }, () => BLADE.normal).flat(), 3));
  geo.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6, /* short: */ 0, 1, 4, 1, 5, 4, 4, 5, 6]);
  geo.setDrawRange(DRAW.tall.start, DRAW.tall.count);
  return geo;
}

/** A number as a GLSL float. */
const f = (x: number): string => (Number.isInteger(x) ? x.toFixed(1) : String(x));
/** An sRGB colour as a GLSL vec3 in the working (linear) space. */
const vec3Of = (hex: number): string => {
  const c = new THREE.Color(hex);
  return `vec3(${f(+c.r.toFixed(6))}, ${f(+c.g.toFixed(6))}, ${f(+c.b.toFixed(6))})`;
};

/** The legacy yard grass's mean, as a hex colour (sRGB). */
function groundHex(): number {
  const [r, g, b] = PAINT_FLAT.grass;
  return (r << 16) | (g << 8) | b;
}

/** In a patch whose mask share is under DRY_FROM, DRY_SHARE of the blades wear a dry tone (none over DRY_TO). */
const DRY_FROM = 0.6;
const DRY_TO = 0.75;
const DRY_SHARE = 0.7;

const VERTEX_HEAD = /* glsl */ `
uniform float uTime;
uniform float uRadius;
uniform float uFlowers;
uniform sampler2D uMask;
attribute vec4 aSeed;   // x and z of the blade's spot in the tile (0..1), its hash, its green + its shade
attribute float aFlower; // 0, or 1 + the flower's colour
varying vec3 vGrassColour;
varying vec3 vGrassFlower;
varying float vGrassT;
varying float vGrassShow;
varying float vGrassFade;
const float FORWARD = ${f(FORWARD)};
const float FADE_FROM = ${f(FADE_FROM)};
const float MASK_SPAN = ${f(MASK_SPAN)};
const float MASK_CUT0 = ${f(MASK_CUT[0])};
const float MASK_CUT1 = ${f(MASK_CUT[1])};
const float LEAST = ${f(BLADE.least)};
const float MORE = ${f(BLADE.more)};
const float LEAN = ${f(BLADE.lean)};
const float FLOWER_WIDE = ${f(FLOWER_WIDE)};
const float DRY_FROM = ${f(DRY_FROM)};
const float DRY_TO = ${f(DRY_TO)};
const float DRY_SHARE = ${f(DRY_SHARE)};
const vec3 PALETTE[6] = vec3[6](${PALETTE.map(vec3Of).join(', ')});
const vec3 FLOWERS[3] = vec3[3](${FLOWER_COLOURS.map(vec3Of).join(', ')});
${WIND_GLSL}
`;

/** Where the blade stands and how far it is grown, then its normal: in place of beginnormal_vertex, before the position. */
const VERTEX_PLACE = /* glsl */ `
// tileCentre: the eye plus the view's forward on the ground (its height dropped, not made whole), times FORWARD x radius.
vec2 gFwd = -vec2(viewMatrix[0][2], viewMatrix[2][2]);
vec2 gCentre = cameraPosition.xz + gFwd * (FORWARD * uRadius);
// bladeSpot: the seed times the side, plus whole tiles, in the tile round the centre, twice the radius a side.
float gSide = 2.0 * uRadius;
vec2 gLo = gCentre - uRadius;
vec2 gSpot = gLo + mod(aSeed.xy * gSide - gLo, gSide);
// bladeFade: measured from the tile's centre (P10), so a blade is none at every edge, where it changes sides.
float gFade = 1.0 - smoothstep(FADE_FROM * uRadius, uRadius, distance(gSpot, gCentre));
// maskUv, maskTexel, grownShare: none where its own texel is bare, else the cut of the filtered share; none off the mask.
vec2 gUv = gSpot / MASK_SPAN + 0.5;
ivec2 gSize = textureSize(uMask, 0);
float gOwn = texelFetch(uMask, clamp(ivec2(floor(gUv * vec2(gSize))), ivec2(0), gSize - 1), 0).r;
float gSampled = textureLod(uMask, gUv, 0.0).r;
float gShare = step(0.5 / 255.0, gOwn) * gSampled * smoothstep(MASK_CUT0, MASK_CUT1, gSampled);
gShare *= step(max(abs(gSpot.x), abs(gSpot.y)), 0.5 * MASK_SPAN);
float gGrow = gShare * gFade;
// bladeHeight: (least + more x patch) x share x fade, patch the blade's own hash.
float gHeight = (LEAST + MORE * aSeed.z) * gGrow;
// Its own turn about the vertical, from its hash; the mockup's normal, turned with it.
float gYaw = 6.2831853 * fract(aSeed.z * 61.0 + aSeed.x * 7.0);
float gCos = cos(gYaw), gSin = sin(gYaw);
vec3 objectNormal = vec3(gSin * 0.34, 0.94, gCos * 0.34);
`;

/** The blade's vertex in the world (the mesh stands at the world's origin), and its colours: in place of begin_vertex. */
const VERTEX_SHAPE = /* glsl */ `
float gT = position.y;
float gFlower = step(0.5, aFlower) * uFlowers;
// A flower is FLOWER_WIDE times as wide at the foot of its top third (its tip is a point).
float gWide = mix(1.0, FLOWER_WIDE, gFlower * step(0.5, gT));
// Across it and along its bend (none on a blade of none), turned, at its spot; up by its height.
vec3 gLocal = vec3(position.x * gWide, gT * gHeight, position.z * gGrow);
vec3 transformed = vec3(gSpot.x + gCos * gLocal.x + gSin * gLocal.z, gLocal.y, gSpot.y - gSin * gLocal.x + gCos * gLocal.z);
// A tilt of its own, as the mockup turns each blade up to 0.17 rad about x and z.
transformed.xz += (vec2(fract(aSeed.z * 17.0), fract(aSeed.z * 29.0)) - 0.5) * (0.35 * gT * gHeight);
// The wind at its foot (windAt), toward +x and a little +z, weighted by the height squared (windGrass): none on a blade of none.
transformed.xz += vec2(1.0, 0.35) * (windAt(vec3(gSpot.x, 0.0, gSpot.y)) * LEAN * gT * gT * gGrow);
// One of the four greens at its shade; in a patch of shorter grass most likely one of the two dry tones.
float gIdx = floor(aSeed.w);
float gDry = DRY_SHARE * (1.0 - smoothstep(DRY_FROM, DRY_TO, gSampled));
gIdx = mix(gIdx, 4.0 + step(0.5, fract(aSeed.z * 113.0)), step(fract(aSeed.z * 37.0), gDry) * step(0.001, gDry));
vGrassColour = PALETTE[int(gIdx)] * (0.85 + 0.3 * fract(aSeed.w));
vGrassFlower = FLOWERS[int(clamp(aFlower - 1.0, 0.0, 2.0))];
vGrassShow = gFlower;
vGrassT = gT;
vGrassFade = gFade;
`;

const FRAGMENT_HEAD = /* glsl */ `
varying vec3 vGrassColour;
varying vec3 vGrassFlower;
varying float vGrassT;
varying float vGrassShow;
varying float vGrassFade;
// The yard's ground, far off: its grass texture's mean (PAINT_FLAT.grass), which a fading blade turns to.
const vec3 GROUND = ${vec3Of(groundHex())};
`;

/**
 * The ground's colour at the foot, a little shaded (FOOT_SHADE), rising to the blade's; a flower's top third in its
 * colour. As a blade fades toward the tile's edge it takes the ground's colour as it shrinks, so the grass meets the far
 * ground without a line.
 */
const FRAGMENT_COLOUR = /* glsl */ `
#include <color_fragment>
vec3 gBlade = mix(GROUND * ${f(FOOT_SHADE)}, vGrassColour, pow(clamp(vGrassT, 0.0, 1.0), 0.8));
gBlade = mix(gBlade, vGrassFlower, vGrassShow * step(0.664, vGrassT));
diffuseColor.rgb *= mix(GROUND, gBlade, vGrassFade);
`;

/** Replaces `chunk` in `src`, which must hold it: a three.js that has moved its chunks fails here, not silently. */
function patch(src: string, chunk: string, by: string): string {
  if (!src.includes(chunk)) throw new Error(`the grass's shader patch found no ${chunk}`);
  return src.replace(chunk, by);
}

/**
 * The yard's grass, 'baseGrass': one draw, casting no shadow, taking them, never frustum-culled (its blades are placed
 * in the shader; P4). It stands at the world's origin. Aware: graphics(v) applies GRASS[v.grass]. Before each draw,
 * onBeforeRender sets the count to 0 while the eye is out of reach of the yard (grassInReach), else the density's blades,
 * reading the camera's matrix and making nothing. Callable on its own at any density, for Auto's load test (P9).
 */
export function buildGrass(s: Surfaces = sessionSurfaces()): THREE.InstancedMesh {
  const geo = bladeGeometry(), most = GRASS.dense.blades;
  const seeds = new Float32Array(most * 4), flowers = new Float32Array(most), rng = mulberry32(BLADE_SEED);
  for (let i = 0; i < most; i++) {
    seeds[i * 4] = Math.min(rng(), UNDER_ONE);
    seeds[i * 4 + 1] = Math.min(rng(), UNDER_ONE);
    seeds[i * 4 + 2] = Math.min(rng(), UNDER_ONE);
    seeds[i * 4 + 3] = Math.floor(rng() * 4) + Math.min(rng(), UNDER_ONE) * 0.999;
    flowers[i] = i % FLOWER_EVERY === 0 ? 1 + Math.floor(rng() * FLOWER_COLOURS.length) : 0;
  }
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  geo.setAttribute('aFlower', new THREE.InstancedBufferAttribute(flowers, 1));

  const uniforms: GrassUniforms = {
    uTime: WIND.uTime,
    uRadius: { value: GRASS.normal.radius },
    uFlowers: { value: 1 },
    uMask: { value: s.set('basemask').map },
  };
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.82 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    let v = patch(shader.vertexShader, '#include <common>', `#include <common>\n${VERTEX_HEAD}`);
    v = patch(v, '#include <beginnormal_vertex>', VERTEX_PLACE);
    shader.vertexShader = patch(v, '#include <begin_vertex>', VERTEX_SHAPE);
    let fr = patch(shader.fragmentShader, '#include <common>', `#include <common>\n${FRAGMENT_HEAD}`);
    // Both faces keep the blade's normal (the mockup's keepNormals): it reads as a soft sward, not a lit and a dark side.
    fr = patch(fr, '#include <normal_fragment_begin>', patch(THREE.ShaderChunk.normal_fragment_begin, 'gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
    shader.fragmentShader = patch(fr, '#include <color_fragment>', FRAGMENT_COLOUR);
  };
  mat.customProgramCacheKey = () => GRASS_KEY;
  mat.userData.grass = uniforms;

  // The instance matrices stay as made, the identity: each blade's place is the shader's. No instance colour (P5).
  const mesh = new THREE.InstancedMesh(geo, mat, most);
  mesh.name = 'baseGrass';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  // Until told, normal grass (the builders' rule).
  let blades: number = GRASS.normal.blades, radius: number = GRASS.normal.radius;
  mesh.count = blades;
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    const e = camera.matrixWorld.elements;
    mesh.count = grassInReach(e[12], e[14], radius) ? blades : 0;
  };
  return makeAware(mesh, {
    graphics(v: Readonly<GraphicsValues>) {
      const g = GRASS[v.grass], range = v.grass === 'short' ? DRAW.short : DRAW.tall;
      blades = g.blades;
      radius = g.radius;
      mesh.count = blades;
      uniforms.uRadius.value = g.radius;
      uniforms.uFlowers.value = g.flowers ? 1 : 0;
      geo.setDrawRange(range.start, range.count);
    },
  });
}
