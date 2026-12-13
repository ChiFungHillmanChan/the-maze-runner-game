import * as THREE from 'three';
import { BASE_PATHS } from '../../core/baseLayout';
import { mulberry32 } from '../../core/rng';
import { makeAware } from '../gfx/aware';
import { leafLight } from '../gfx/leafLight';
import { MASK_SPAN } from '../gfx/paint/baseMask';
import { PAINT_FLAT } from '../gfx/painters';
import type { GraphicsValues } from '../gfx/settings';
import { sessionSurfaces, type Surfaces } from '../gfx/surfaces';
import { WIND, WIND_GLSL } from '../gfx/wind';
import {
  BLADE, DRAW, FADE_FROM, FLOWER, FLOWER_COLOURS, FOOT_SHADE, FORWARD, MADE, MASK_CUT, NARROW, NEAR_WIDTH, PALETTE, SEED_HASH,
  TROD_CUT, TROD_HEIGHT, WORN_CUT, WORN_HEIGHT, WORN_THIN, grassDraw, grassInReach, type NearDetail,
} from './pure/grassField';
import { troddenMask } from './trodden';

// The yard's grass and its wildflowers (the mockup's buildGrass, keepNormals and windGrass, look C): one mesh on instanced
// geometry of MADE blades, made once, `instanceCount` of them drawn, in one draw. The vertex shader stands each blade in a
// tile round the eye (the first uNear in the near tier's, the rest in the main tile's) and grows it from the yard's mask
// (`basemask`), so no blade is placed on the CPU and nothing is done per frame but the count: the arithmetic is
// pure/grassField.ts's, step for step (each step below names its function there). A plain mesh, not an InstancedMesh, so
// there are no instance matrices to hold, upload or multiply (fix round 1). A cut, a respawn or a debug jump shows the
// grass round the new eye on the next frame (story rule 1). Out in the maze the count is 0 and the grass costs no draw.
// A setting sets the count, the draw range and uniforms: the same geometry, the same material, the same program.
// Where the guide trail's prints run (`uTrod`, the session's trodden mask: render/base/trodden), the blades lie down and
// no flower stands, so the prints show along a worn path; and where the yard's people walk, day after day (the same
// mask's base, under the trail's cut), the blades are shorter and fewer, a footpath's worth. One more fetch at each
// blade's foot, and a texture of 64 KB sent up only when the trail lays its prints afresh.

/** The grass material's program key: its own, as it is patched (P5). */
export const GRASS_KEY = 'baseGrass';

/**
 * Where the game says the eye stands on the ground this frame, or none: the camera's own place then. The game names
 * yours while its chase camera draws (game/Game), 3 m behind and over you: the tiles stand round the eye, FORWARD of
 * their radius ahead of it, so from the chase camera the near tier would lie behind your feet and mostly under the
 * frame. One place for the session's grass, as the trodden mask is the session's; only the base's own grass goes by it
 * (buildGrass's `follows`): the load test's and an exhibit's stand round their own cameras whatever a run has named.
 */
const eyeOn = { on: false, x: 0, z: 0 };
/** The tiles stand round (x, z) from the next draw on; `null`: round the camera again, exactly as before any was named. */
export function centreGrassOn(x: number | null, z = 0): void {
  eyeOn.on = x !== null;
  if (x !== null) {
    eyeOn.x = x;
    eyeOn.z = z;
  }
}

/** The uniforms the grass's shaders read, the same objects for good: the wind's time is WIND's. */
export interface GrassUniforms {
  readonly uTime: { value: number };
  /** The eye on the ground (x, z), set before each draw: the camera's own place, or the one centreGrassOn names. */
  readonly uEye: { value: THREE.Vector2 };
  /** The radius of the main tile round the eye (GRASS[density].radius). */
  readonly uRadius: { value: number };
  /** How many instances, from the first, stand in the near tier (NEAR[detail].blades), and its tile's radius. */
  readonly uNear: { value: number };
  readonly uNearRadius: { value: number };
  /** 1 while flowers show, 0 for none (`short`). */
  readonly uFlowers: { value: number };
  /** The yard's mask: the session's `basemask` texture, a stand-in of no grass until it is painted. */
  readonly uMask: { value: THREE.Texture };
  /** The trodden mask: the session's (troddenMask), from the build and for good: the yard's own wear once a base is built, and the trail's prints over it. */
  readonly uTrod: { value: THREE.Texture };
}

// The near tier is keyed on the Detail distance: its keys are GraphicsValues' (a type error here if they part).
const NEAR_KEYS: Record<GraphicsValues['detail'], NearDetail> = { near: 'near', medium: 'medium', far: 'far' };

/** The blade's rows: at 0, ⅓ and ⅔ of its height a pair, and its tip. */
const ROWS = [0, 1 / 3, 2 / 3] as const;
/** The seed of the blades' order, places and colours: the same grass every time. */
const BLADE_SEED = 21;
/** A blade's seed is never quite 1, which a 32-bit float would round up to (its x and z, and its shade). */
const UNDER_ONE = 1 - 2 ** -20;

/**
 * One blade in its own frame, y its share of the height (0..1) and x, z in metres: across it, narrowing from BLADE.width,
 * and out along its bend. Indices 0–14 are the tall blade (two quads and the tip), 15–23 the short one (one quad to ⅔ and
 * the tip). A flower moves the same seven vertices into a stem and a head (flowerShape).
 */
function bladeGeometry(): THREE.InstancedBufferGeometry {
  const pos: number[] = [];
  for (const t of ROWS) {
    const w = BLADE.width * Math.pow(1 - t, NARROW), z = BLADE.bend * t * t;
    pos.push(-w / 2, t, z, w / 2, t, z);
  }
  pos.push(0, 1, BLADE.bend);
  const geo = new THREE.InstancedBufferGeometry();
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
/** A seed's draw `key` (seedHash) in GLSL. */
const seedHash = (key: keyof typeof SEED_HASH): string => `gHash(aSeed.xy * 4096.0 + vec2(${SEED_HASH[key].map(f).join(', ')}))`;

/** The legacy yard grass's mean, as a hex colour (sRGB). */
function groundHex(): number {
  const [r, g, b] = PAINT_FLAT.grass;
  return (r << 16) | (g << 8) | b;
}

/** In a patch whose mask share is under DRY_FROM, DRY_SHARE of the blades wear a dry tone (none over DRY_TO). */
const DRY_FROM = 0.6;
const DRY_TO = 0.75;
const DRY_SHARE = 0.7;

/** Each path for pathDistance: its middle and half its size. */
const PATHS = BASE_PATHS.map((b) => `vec4(${[(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, (b.maxX - b.minX) / 2, (b.maxZ - b.minZ) / 2].map(f).join(', ')})`);

// Close blades and flower stems can be narrower than a pixel. Sample their
// colours and folds inside the covered portion of an MSAA pixel.
const GRASS_VARYINGS = /* glsl */ `
centroid varying vec2 vFold;
centroid varying vec3 vGrassColour;
centroid varying vec3 vGrassFlower;
centroid varying float vGrassT;
centroid varying float vGrassShow;
centroid varying float vGrassFade;
`;

const VERTEX_HEAD = /* glsl */ `
uniform float uTime;
uniform float uRadius;
uniform vec2 uEye;
uniform float uNear;
uniform float uNearRadius;
uniform float uFlowers;
uniform sampler2D uMask;
uniform sampler2D uTrod;
attribute vec4 aSeed;   // x and z of the blade's spot in its tile (0..1), its height's hash, its green + its shade
attribute float aFlower; // 0, or 1 + the flower's colour: a flower candidate
${GRASS_VARYINGS}
const float FORWARD = ${f(FORWARD)};
const float FADE_FROM = ${f(FADE_FROM)};
const float MASK_SPAN = ${f(MASK_SPAN)};
const float MASK_CUT0 = ${f(MASK_CUT[0])};
const float MASK_CUT1 = ${f(MASK_CUT[1])};
const float LEAST = ${f(BLADE.least)};
const float MORE = ${f(BLADE.more)};
const float LEAN = ${f(BLADE.lean)};
const float NEAR_WIDTH = ${f(NEAR_WIDTH / BLADE.width)};
const float FLOWER_PATCH = ${f(FLOWER.patch)};
const float FLOWER_NOISE = ${f(FLOWER.noise)};
const float FLOWER_CLEAR = ${f(FLOWER.clear)};
const float FLOWER_HEAD = ${f(FLOWER.head)};
const float FLOWER_STEM = ${f(FLOWER.stem)};
const float FLOWER_LEAST = ${f(FLOWER.least)};
const float FLOWER_MORE = ${f(FLOWER.more)};
const float DRY_FROM = ${f(DRY_FROM)};
const float DRY_TO = ${f(DRY_TO)};
const float DRY_SHARE = ${f(DRY_SHARE)};
const float TROD_CUT0 = ${f(TROD_CUT[0])};
const float TROD_CUT1 = ${f(TROD_CUT[1])};
const float TROD_HEIGHT = ${f(TROD_HEIGHT)};
const float WORN_CUT0 = ${f(WORN_CUT[0])};
const float WORN_CUT1 = ${f(WORN_CUT[1])};
const float WORN_HEIGHT = ${f(WORN_HEIGHT)};
const float WORN_THIN = ${f(WORN_THIN)};
const vec3 PALETTE[${PALETTE.length}] = vec3[${PALETTE.length}](${PALETTE.map(vec3Of).join(', ')});
const vec3 FLOWERS[${FLOWER_COLOURS.length}] = vec3[${FLOWER_COLOURS.length}](${FLOWER_COLOURS.map(vec3Of).join(', ')});
const vec4 PATHS[${PATHS.length}] = vec4[${PATHS.length}](${PATHS.join(', ')});
${WIND_GLSL}
// hash12 (Dave Hoskins'), no sine.
float gHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
// flowerPatch: value noise of gHash on a lattice FLOWER_NOISE a metre, smoothed.
float flowerPatch(vec2 p) {
  vec2 q = p * FLOWER_NOISE;
  vec2 i = floor(q);
  vec2 s = q - i;
  s = s * s * (3.0 - 2.0 * s);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), s.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0)), s.x), s.y);
}
// pathDistance: from the nearest path's box, 0 on one.
float pathDistance(vec2 p) {
  float d = 1e9;
  for (int k = 0; k < ${PATHS.length}; k++) {
    vec2 q = abs(p - PATHS[k].xy) - PATHS[k].zw;
    d = min(d, length(max(q, 0.0)));
  }
  return d;
}
`;

/** Where the blade stands and how far it is grown, whether it flowers, then its normal: in place of beginnormal_vertex. */
const VERTEX_PLACE = /* glsl */ `
// bladeAt: the first uNear instances stand in the near tier's tile, the rest in the main tile's; each tile round its own
// centre (tileCentre: the eye on the ground, uEye, plus the view's forward on the ground, its height dropped, times
// FORWARD x its radius). uEye is the camera's own xz but while the chase camera draws, when it is where you stand.
float gNear = step(float(gl_InstanceID) + 0.5, uNear);
float gRadius = mix(uRadius, uNearRadius, gNear);
vec2 gFwd = -vec2(viewMatrix[0][2], viewMatrix[2][2]);
vec2 gCentre = uEye + gFwd * (FORWARD * gRadius);
// bladeSpot: the seed times the side, plus whole tiles, in its tile, twice its radius a side.
float gSide = 2.0 * gRadius;
vec2 gLo = gCentre - gRadius;
vec2 gSpot = gLo + mod(aSeed.xy * gSide - gLo, gSide);
// bladeFade: measured from its own tile's centre (P10), so a blade is none at every edge of its tile, where it changes sides.
float gFade = 1.0 - smoothstep(FADE_FROM * gRadius, gRadius, distance(gSpot, gCentre));
// maskUv, maskTexel, grownShare: none where its own texel is bare, else the cut of the filtered share; none off the mask.
vec2 gUv = gSpot / MASK_SPAN + 0.5;
ivec2 gSize = textureSize(uMask, 0);
float gOwn = texelFetch(uMask, clamp(ivec2(floor(gUv * vec2(gSize))), ivec2(0), gSize - 1), 0).r;
float gSampled = textureLod(uMask, gUv, 0.0).r;
float gShare = step(0.5 / 255.0, gOwn) * gSampled * smoothstep(MASK_CUT0, MASK_CUT1, gSampled);
gShare *= step(max(abs(gSpot.x), abs(gSpot.y)), 0.5 * MASK_SPAN);
// The trodden mask at its foot, at the yard mask's uv, read once. troddenShare: how trodden it is, the cut of the trail's
// prints; wornShare: how worn, the lower cut, of the people's own ways (and of the trail's shoulder).
float gTrodden = textureLod(uTrod, gUv, 0.0).r;
float gTrod = smoothstep(TROD_CUT0, TROD_CUT1, gTrodden);
float gWorn = smoothstep(WORN_CUT0, WORN_CUT1, gTrodden);
// wornStands: on worn ground it is one of fewer, the darkest of them gone; under the trail's press they all lie there.
gShare *= step(WORN_THIN * gWorn * (1.0 - gTrod), fract(aSeed.w));
float gGrow = gShare * gFade;
// trodPress: what it keeps of its height and its sway, WORN_HEIGHT on a well-worn way, TROD_HEIGHT where trodden.
float gPress = mix(mix(1.0, WORN_HEIGHT, gWorn), TROD_HEIGHT, gTrod);
// flowerShows: a candidate of the main tier, flowers on, where grass grows on ground not worn at all, in a patch, clear
// of the paths.
float gFlower = 0.0;
if (aFlower > 0.5 && uFlowers > 0.5 && gNear < 0.5 && gShare > 0.0 && gWorn <= 0.0) {
  gFlower = step(FLOWER_PATCH, flowerPatch(gSpot)) * step(FLOWER_CLEAR, pathDistance(gSpot));
}
// bladeHeight: (least + more x its height's hash) x share x fade x press; a flower's head's middle (flower least + more x
// it) x fade.
float gHeight = mix((LEAST + MORE * aSeed.z) * gGrow * gPress, (FLOWER_LEAST + FLOWER_MORE * aSeed.z) * gFade, gFlower);
// Its own turn about the vertical, from its seed's x and z; a flower's across is square to the line from the eye.
float gYaw = 6.2831853 * ${seedHash('yaw')};
vec2 gToSpot = normalize(gSpot - cameraPosition.xz + vec2(1e-4, 0.0));
float gCos = mix(cos(gYaw), -gToSpot.y, gFlower);
float gSin = mix(sin(gYaw), -gToSpot.x, gFlower);
// Twist the edges of a folded blade toward and away from the sun. The same
// small rotation curls its silhouette. The seed is stable as the camera turns.
float gTwist = (fract(aSeed.w) - 0.5) * (1.0 - gFlower);
float gRoll = (sign(position.x) * 0.25 + gTwist * position.y * 0.78) * (1.0 - gFlower);
vec3 objectNormal = vec3(gSin * 0.34, 0.94, gCos * 0.34);
objectNormal.xz += vec2(gCos, -gSin) * gRoll;
`;

/** The blade's (or flower's) vertex in the world (the mesh stands at the world's origin), and its colours: in place of begin_vertex. */
const VERTEX_SHAPE = /* glsl */ `
float gT = position.y;
float gAcross = sign(position.x);
vec3 gLocal;
if (gFlower > 0.5) {
  // flowerShape: a stem from the foot (0, 1) to the head's foot (2, 3), then a diamond head (3, 4, 5, 6), FLOWER_HEAD
  // across 0.7 to 1.3 times, smaller as it fades; its share of the flower's height for the wind and the colour.
  float gHead = FLOWER_HEAD * (0.7 + 0.6 * ${seedHash('size')}) * gFade;
  float gStem = FLOWER_STEM * gHead / FLOWER_HEAD;
  gLocal = gT < 0.1 ? vec3(gAcross * 0.5 * gStem, 0.0, 0.0)
    : gT < 0.5 ? vec3(0.0, gHeight - 0.5 * gHead, 0.0)
    : gT < 0.9 ? vec3(gAcross * 0.5 * gHead, gHeight, 0.0)
    : vec3(0.0, gHeight + 0.5 * gHead, 0.0);
  // Reuse the two head triangles for a golden centre surrounded by cooler petals.
  vFold = gT < 0.5 ? vec2(0.0, -1.0) : gT < 0.9 ? vec2(gAcross, 0.0) : vec2(0.0, 1.0);
  // Let the head nod to one side, about the stem's end.
  gLocal.x += (fract(aSeed.w) - 0.5) * gHead * (vFold.y + 1.0) * 0.36;
  gLocal.y -= gLocal.x * (fract(aSeed.w) - 0.5) * 0.62 * step(0.5, gT);
  gT = gLocal.y / max(gHeight + 0.5 * gHead, 1e-4);
} else {
  // Across it (narrower in the near tier) and along its bend (none on a blade of none); up by its height. A trodden blade
  // keeps its bend as it is pressed down, so it lies over, slanting out its own way: grass trampled flat.
  gLocal = vec3(position.x * mix(1.0, NEAR_WIDTH, gNear), gT * gHeight, position.z * gGrow);
  // A slender sheath opens into the blade. Short shoots on bare path edges
  // narrow with their growth so they don't become broad triangular stumps.
  float gSheath = 0.33 + 0.58 * smoothstep(0.0, 0.36, gT);
  gLocal.x *= gSheath * (0.33 + 0.67 * gGrow) * (0.92 + 0.32 * gTwist);
  gLocal.x += gTwist * gGrow * (0.18 * gT * gT);
  gLocal.z *= 0.86 + 0.98 * gTwist;
  vFold = vec2(gAcross, 0.0);
}
vec3 transformed = vec3(gSpot.x + gCos * gLocal.x + gSin * gLocal.z, gLocal.y, gSpot.y - gSin * gLocal.x + gCos * gLocal.z);
// A blade's tilt of its own, as the mockup turns each blade up to 0.17 rad about x and z (a flower stands straight).
vec2 gTilt = vec2(${seedHash('tiltX')}, ${seedHash('tiltZ')}) - 0.5;
transformed.xz += gTilt * (0.35 * gT * gHeight * (1.0 - gFlower));
// The wind at its foot (windAt), toward +x and a little +z, weighted by the height squared (windGrass): none on a blade of
// none, and a trodden blade's pressed with its height, so a blade lying down does not sweep the ground.
vec2 gStill = transformed.xz;
transformed.xz += vec2(1.0, 0.35) * (windAt(vec3(gSpot.x, 0.0, gSpot.y)) * LEAN * gT * gT * mix(gGrow * gPress, gFade, gFlower));
// Each blade yields differently to a shared gust. As it leans, its tip
// drops a little instead of stretching, while a flower keeps its shape.
vec2 gPush = transformed.xz - gStill;
transformed.xz += gPush * (vec2(0.42, 0.94) * gTwist - 0.13 * (1.0 - gFlower));
transformed.y -= min(0.24 * transformed.y, dot(gPush, gPush)) * (1.0 - gFlower);
// One of the four greens at its shade; in a patch of shorter grass most likely one of the two dry tones.
float gIdx = floor(aSeed.w);
float gDry = DRY_SHARE * (1.0 - smoothstep(DRY_FROM, DRY_TO, gSampled));
float gTone = 4.0 + step(0.5, ${seedHash('tone')});
gIdx = mix(gIdx, gTone, step(${seedHash('dry')}, gDry) * step(0.001, gDry));
vGrassColour = PALETTE[int(gIdx)] * (0.85 + 0.3 * fract(aSeed.w));
// Grasses growing in the same patch share a little of its colour. The
// shorter patches dry first. Warm the translucent tips above the root shade.
vGrassColour *= mix(vec3(1.20, 0.89, 0.76), vec3(0.92, 0.87, 1.17), gSampled);
vGrassColour *= mix(vec3(0.57, 0.63, 0.64), vec3(1.34, 1.14, 0.95), gT * gT);
vGrassFlower = FLOWERS[int(clamp(aFlower - 1.0, 0.0, 2.0))];
// A flower's head is its vertices 3 to 6: the head's foot on the right (3), its sides and its top.
vGrassShow = gFlower * step(0.1, position.y) * max(step(0.5, position.y), step(0.0, position.x));
vGrassT = gT;
vGrassFade = gFade;
`;

const FRAGMENT_HEAD = /* glsl */ `
${GRASS_VARYINGS}
// The yard's ground, far off: its grass texture's mean (PAINT_FLAT.grass), which a fading blade turns to.
const vec3 GROUND = ${vec3Of(groundHex())};
const float FOOT_SHADE = ${f(FOOT_SHADE)};
`;

/**
 * The ground's colour at the foot, a little shaded (FOOT_SHADE), rising to the blade's; a flower's head in its colour. As a
 * blade fades toward its tile's edge it takes the ground's colour as it shrinks, so the grass meets the far ground without
 * a line.
 */
const FRAGMENT_COLOUR = /* glsl */ `
#include <color_fragment>
vec3 gBlade = mix(GROUND * FOOT_SHADE, vGrassColour, pow(clamp(vGrassT, 0.0, 1.0), 0.8));
// Fade the vein away as the blade narrows to a single point at its tip.
float gRib = (1.0 - smoothstep(0.0, 0.23, abs(vFold.x))) * (1.0 - smoothstep(0.64, 1.0, vGrassT));
gBlade *= 0.94 + 0.32 * gRib + 0.13 * clamp(vFold.x, -1.0, 1.0);
if (vGrassShow > 0.0) {
  float radius2 = dot(vFold, vFold);
  float pollen = 1.0 - smoothstep(0.02, 0.13, radius2);
  float crease = 1.0 - smoothstep(0.0, 0.22, abs(abs(vFold.x) - abs(vFold.y)));
  vec3 petal = vGrassFlower * (0.87 + 0.20 * vFold.y - 0.33 * crease);
  petal = mix(petal, vec3(0.69, 0.28, 0.035), pollen);
  petal = mix(petal, gBlade, 0.86 * smoothstep(0.44, 1.0, -vFold.y));
  gBlade = mix(gBlade, petal, vGrassShow);
}
diffuseColor.rgb *= mix(GROUND, gBlade, vGrassFade);
`;

/** Replaces `chunk` in `src`, which must hold it: a three.js that has moved its chunks fails here, not silently. */
function patch(src: string, chunk: string, by: string): string {
  if (!src.includes(chunk)) throw new Error(`the grass's shader patch found no ${chunk}`);
  return src.replace(chunk, by);
}

/**
 * The yard's grass, 'baseGrass': one draw, casting no shadow, taking them, never frustum-culled (its blades are placed in
 * the shader; P4). It stands at the world's origin. Aware: graphics(v) applies grassDraw(v.grass, v.detail). Before each
 * draw, onBeforeRender sets uEye (the camera's place on the ground, or the one centreGrassOn names) and the geometry's
 * instanceCount (the count three draws: tests read it): 0 while that eye is out of reach of the yard (grassInReach),
 * else the setting's blades. It reads the camera's matrix and makes nothing. Callable on
 * its own at any setting, for Auto's load test (P9). `follows`: the base's own grass, which stands round the place
 * centreGrassOn names; any other (the load test's, an exhibit's) always stands round the camera that draws it.
 */
export function buildGrass(s: Surfaces = sessionSurfaces(), follows = false): THREE.Mesh {
  const geo = bladeGeometry();
  const seeds = new Float32Array(MADE * 4), flowers = new Float32Array(MADE), rng = mulberry32(BLADE_SEED);
  for (let i = 0; i < MADE; i++) {
    seeds[i * 4] = Math.min(rng(), UNDER_ONE);
    seeds[i * 4 + 1] = Math.min(rng(), UNDER_ONE);
    seeds[i * 4 + 2] = Math.min(rng(), UNDER_ONE);
    seeds[i * 4 + 3] = Math.floor(rng() * 4) + Math.min(rng(), UNDER_ONE) * 0.999;
    flowers[i] = i % FLOWER.every === 0 ? 1 + Math.floor(rng() * FLOWER_COLOURS.length) : 0;
  }
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  geo.setAttribute('aFlower', new THREE.InstancedBufferAttribute(flowers, 1));

  // Until told, High's grass (the builders' rule): normal, with a Far near tier.
  let d = grassDraw('normal', 'far');
  const uniforms: GrassUniforms = {
    uTime: WIND.uTime,
    uEye: { value: new THREE.Vector2() },
    uRadius: { value: d.radius },
    uNear: { value: d.near },
    uNearRadius: { value: d.nearRadius },
    uFlowers: { value: d.flowers ? 1 : 0 },
    uMask: { value: s.set('basemask').map },
    uTrod: { value: troddenMask() },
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
    shader.fragmentShader = leafLight(patch(fr, '#include <color_fragment>', FRAGMENT_COLOUR), 'vGrassT * vGrassFade');
  };
  mat.customProgramCacheKey = () => GRASS_KEY;
  mat.userData.grass = uniforms;

  // A plain mesh: no instance matrices, no instance colour (P5); each blade's place is the shader's.
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'baseGrass';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  geo.instanceCount = d.blades;
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    const e = camera.matrixWorld.elements, named = follows && eyeOn.on, x = named ? eyeOn.x : e[12], z = named ? eyeOn.z : e[14];
    uniforms.uEye.value.set(x, z);
    geo.instanceCount = grassInReach(x, z, d.radius) ? d.blades : 0;
  };
  // What the last tell set the draw by: the controller re-tells the same values on a scale-only move, which changes nothing here.
  let heardGrass: GraphicsValues['grass'] | null = null, heardDetail: GraphicsValues['detail'] | null = null;
  return makeAware(mesh, {
    graphics(v: Readonly<GraphicsValues>) {
      if (v.grass === heardGrass && v.detail === heardDetail) return; // a re-tell: no new draw sizes made
      heardGrass = v.grass;
      heardDetail = v.detail;
      d = grassDraw(v.grass, NEAR_KEYS[v.detail]);
      geo.instanceCount = d.blades;
      uniforms.uRadius.value = d.radius;
      uniforms.uNear.value = d.near;
      uniforms.uNearRadius.value = d.nearRadius;
      uniforms.uFlowers.value = d.flowers ? 1 : 0;
      const range = d.short ? DRAW.short : DRAW.tall;
      geo.setDrawRange(range.start, range.count);
    },
  });
}
