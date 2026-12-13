import * as THREE from 'three';
import { leafLight } from './gfx/leafLight';
import { WIND, WIND_GLSL } from './gfx/wind';

// The wheat (base detail part 5), drawn by a shader as the yard's grass is (render/base/grass): one instanced geometry
// of stalks, each placed, bent and coloured in the vertex shader from its own attributes, with no matrix per stalk. A
// stalk is a narrow tapering strip up to its height, a leaf arching off it a third of the way up, and, when ripe, an ear
// on its top that nods over and droops: two crossed strips, a spindle. One program serves every stage (green shoots
// when sown, the golden crop, the stubble after the harvest); a stage is its own stalks and its own uniforms.
//
// Its place in the world comes from its attributes (the mesh stands at the world's origin): aSpot (x, z, yaw, height),
// aLook (lean x, lean z: metres its top leans; tone; and a share for its leaf's turn), so the frustum takes the field's
// own sphere (set by its builder). The wind bends it by its height squared, as the grass's, at its foot.

/** The wheat material's program key: its own, as it is patched. */
export const WHEAT_KEY = 'cropWheat';

/** A stage's look: its strips' width and taper, its leaf and its ear, its colours. */
export interface WheatLook {
  /** The stalk's width at its foot (m) and the share of that it narrows by at its top (1: a point). */
  width: number;
  taper: number;
  /** The leaf's length (m); 0 for none. */
  leaf: number;
  /** The ear's length and width (m); 0 for none. How far it nods over by its tip (rad from the stalk's line). */
  ear: number;
  earWidth: number;
  droop: number;
  /** Colours: the stalk's foot, its top, the ear's, the leaf's tip. */
  foot: number;
  top: number;
  earColour: number;
  leafTip: number;
}

export const WHEAT_LOOKS = {
  /** Green shoots, pointed blades a hand high. */
  sown: { width: 0.014, taper: 1, leaf: 0.11, ear: 0, earWidth: 0, droop: 0, foot: 0x3c6a28, top: 0x8cc05a, earColour: 0x8cc05a, leafTip: 0x86b850 },
  /** The ripe crop: golden stalks with drooping ears. */
  ripe: { width: 0.011, taper: 0.4, leaf: 0.2, ear: 0.1, earWidth: 0.03, droop: 1.3, foot: 0x9c8a48, top: 0xe6cc7a, earColour: 0xdcb45c, leafTip: 0xd0b666 },
  /** Stubble: the cut straw, square at the top. */
  cut: { width: 0.009, taper: 0, leaf: 0, ear: 0, earWidth: 0, droop: 0, foot: 0x8a7a4e, top: 0xd8c690, earColour: 0xd8c690, leafTip: 0xd8c690 },
} as const satisfies Record<string, WheatLook>;

/** The ear's rise over its stalk's top at most (m), whatever its droop: what a stalk's top adds to its height. */
export function earRise(look: WheatLook): number {
  if (look.ear <= 0) return 0;
  // Its line starts up the stalk and turns over by `droop`: its height gained is L·sin(droop)/droop at most (droop ≤ π).
  const d = Math.max(look.droop, 1e-3);
  return (look.ear * Math.sin(d)) / d;
}

// The stalk's template: the stalk's rows (t = 0..1 up it), the leaf's (s along it), the ear's two crossed strips.
const STALK_ROWS = [0, 0.55, 1];
const LEAF_ROWS = [0, 0.5, 1];
const EAR_ROWS = [0, 0.33, 0.66, 1];
/** Where up the stalk its leaf comes off. */
const LEAF_AT = 0.3;

/**
 * The template every stalk is drawn from: `position` holds (across, along, strip) and `aKind` which part it is (0 the
 * stalk, 1 the leaf, 2 the ear). Across is a share of the part's width (−0.5..0.5); along its share of its length.
 */
function template(look: WheatLook): THREE.InstancedBufferGeometry {
  const pos: number[] = [], kind: number[] = [], idx: number[] = [];
  const strip = (rows: readonly number[], k: number, s: number): void => {
    const base = pos.length / 3;
    for (const t of rows) {
      pos.push(-0.5, t, s, 0.5, t, s);
      kind.push(k, k);
    }
    for (let i = 0; i + 1 < rows.length; i++) {
      const a = base + i * 2;
      idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  };
  strip(STALK_ROWS, 0, 0);
  // Don't submit zero-area ears for shoots or leaves for cut stubble.
  if (look.leaf > 0) strip(LEAF_ROWS, 1, 0);
  if (look.ear > 0) {
    strip(EAR_ROWS, 2, 0);
    strip(EAR_ROWS, 2, 1);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  g.setIndex(idx);
  return g;
}

/** Triangles in a full ripe stalk. */
export const STALK_TRIANGLES = (STALK_ROWS.length - 1) * 2 + (LEAF_ROWS.length - 1) * 2 + (EAR_ROWS.length - 1) * 4;

const f = (x: number): string => (Number.isInteger(x) ? x.toFixed(1) : String(x));

// A very thin stalk can cover a sample but miss the pixel centre. Interpolate
// inside the strip to avoid extrapolated colours and sparkling edges on MSAA.
const WHEAT_VARYINGS = /* glsl */ `
centroid varying vec3 vWheat;
centroid varying float vWheatUp;
centroid varying vec3 vStrip;
`;

const VERTEX_HEAD = /* glsl */ `
uniform float uTime;
uniform float uWheatLean;
uniform float uFootY;  // the ground the stalks stand on
uniform vec4 uShape;   // width, taper, leaf length, ear length
uniform vec2 uEar;     // ear width, droop
uniform vec3 uFoot;
uniform vec3 uTop;
uniform vec3 uEarColour;
uniform vec3 uLeafTip;
attribute vec4 aSpot;  // x, z, yaw, height
attribute vec4 aLook;  // lean x, lean z, tone, leaf turn
attribute float aKind;
${WHEAT_VARYINGS}
${WIND_GLSL}
// Integrate a tangent (cos(a), sin(a)) with elevation a above the ground. A negative turn bends the tip down.
vec3 wheatArc(vec3 start, vec2 dir, float a0, float d, float len, float s) {
  float dd = abs(d) < 1e-3 ? 1e-3 : d;
  float outward = len * (sin(a0 + dd * s) - sin(a0)) / dd;
  float up = len * (cos(a0) - cos(a0 + dd * s)) / dd;
  return start + vec3(dir.x * outward, up, dir.y * outward);
}
// The stalk's bend at share t up it: its lean and the wind's, by t squared.
vec3 wheatStalk(float t, vec2 bend) {
  return vec3(aSpot.x + bend.x * t * t, uFootY + t * aSpot.w, aSpot.y + bend.y * t * t);
}
`;

/** The stalk's normal, its own turn's (the grass's): in place of beginnormal_vertex. */
const VERTEX_NORMAL = /* glsl */ `
float whYaw = aSpot.z;
vec3 objectNormal = vec3(sin(whYaw) * 0.34, 0.94, cos(whYaw) * 0.34);
// Turn the normal across a stem or folded leaf, and along the nodding ear.
objectNormal.xz += vec2(cos(whYaw), -sin(whYaw)) * position.x * 0.56;
objectNormal.xz += vec2(sin(whYaw), cos(whYaw)) * (step(1.5, aKind) * (0.28 - position.y * 0.48));
`;

/** The vertex in the world (the mesh stands at the origin), and its colour: in place of begin_vertex. */
const VERTEX_SHAPE = /* glsl */ `
float whC = cos(aSpot.z), whS = sin(aSpot.z);
vec2 whAcross = vec2(whC, -whS);  // the stalk's face, across
vec2 whFacing = vec2(whS, whC);   // the way it faces: its ear nods and its leaf arches this way
float whFlex = 0.79 + 0.31 * aLook.w;
vec2 whBend = aLook.xy + vec2(1.0, 0.35) * (windAt(vec3(aSpot.x, 0.0, aSpot.y)) * uWheatLean * aSpot.w * aSpot.w * whFlex);
vec3 transformed;
float whUp;
vec3 whColour;
if (aKind < 0.5) {
  // The stalk: up its height, narrowing by its taper.
  float t = position.y;
  float w = uShape.x * (1.0 - uShape.y * t);
  transformed = wheatStalk(t, whBend) + vec3(whAcross.x, 0.0, whAcross.y) * (position.x * w);
  whUp = t;
  whColour = mix(uFoot, uTop, t);
} else if (aKind < 1.5) {
  // The leaf: off the stalk at LEAF_AT, arching out on its own turn and down, a blade narrowing to its tip.
  float s = position.y;
  float turn = aSpot.z + 6.2831853 * aLook.w;
  vec2 dir = vec2(sin(turn), cos(turn));
  vec3 at = wheatArc(wheatStalk(${f(LEAF_AT)}, whBend), dir, 1.15, -1.6, uShape.z, s);
  vec2 across = vec2(dir.y, -dir.x);
  transformed = at + vec3(across.x, 0.0, across.y) * (position.x * uShape.x * 1.4 * (1.0 - 0.9 * s));
  whUp = ${f(LEAF_AT)} + 0.3 * s;
  whColour = mix(uFoot, uLeafTip, s);
} else {
  // The ear: from the stalk's top, along its line and nodding over by the droop, toward the way it faces; two strips
  // crossed (across, and up its bend), a spindle narrowing at both ends.
  float s = position.y;
  vec3 top = wheatStalk(1.0, whBend);
  vec2 lean = whBend / max(aSpot.w, 0.05);
  vec2 dir = normalize(whFacing * 0.6 + lean + vec2(1e-4, 0.0));
  float a0 = 1.5707963 - min(length(lean) * 1.5, 0.6);
  // A fuller head nods further. The lightest follows the arc used by earRise().
  float droop = uEar.y * (1.0 + 0.18 * aLook.w);
  vec3 at = wheatArc(top, dir, a0, -droop, uShape.w, s);
  float a = a0 - droop * s;
  float w = uEar.x * (0.59 + 0.26 * aLook.w) * sin(3.1415927 * (0.09 + 0.89 * s)) * step(0.001, uShape.w);
  vec3 side = position.z < 0.5 ? vec3(dir.y, 0.0, -dir.x) : vec3(dir.x * sin(a), -cos(a), dir.y * sin(a));
  transformed = at + side * (position.x * w);
  whUp = 1.0;
  // Shade the base under the grains, with a pale tip and a lighter edge on the folded husk.
  whColour = mix(uEarColour * vec3(0.58, 0.50, 0.39), uTop * vec3(1.04, 1.02, 0.96), s);
  whColour *= 1.0 + 0.18 * position.x - 0.06 * position.z;
}
vStrip = vec3(position.x * 2.0, position.y, aKind);
vWheat = whColour * (0.76 + 0.32 * aLook.z);
vWheatUp = whUp;
`;

/** The stalk's colour, darker at its foot where the crop shades itself. */
const FRAGMENT_COLOUR = /* glsl */ `
#include <color_fragment>
float whAcross = min(1.0, abs(vStrip.x));
float whAlong = vStrip.y * 6.0;
// Fade the staggered rows of grain before they become subpixel flicker.
float whDetail = 1.0 - smoothstep(0.22, 0.70, fwidth(whAlong));
float whFold = 1.08 - 0.31 * whAcross * whAcross;
if (vStrip.z > 1.5) {
  float course = abs(fract(whAlong - 0.38 * whAcross + 0.24 * vStrip.x) - 0.5);
  float grain = smoothstep(0.0, 0.19, whAcross) * (1.0 - smoothstep(0.22, 0.48, course));
  whFold *= 1.0 + whDetail * (0.44 * grain - 0.23);
}
diffuseColor.rgb *= vWheat * whFold * mix(0.63, 1.0, smoothstep(0.0, 0.50, vWheatUp));
`;

function patch(src: string, chunk: string, by: string): string {
  if (!src.includes(chunk)) throw new Error(`the wheat's shader patch found no ${chunk}`);
  return src.replace(chunk, by);
}

/** Metres a wheat stalk's top 1 m up leans at the wind's mean (0.35): its height squared, like the grass. */
export const WHEAT_LEAN = 0.16;

/** A stage's uniforms: the wind's time (WIND's) and its look. */
function uniformsOf(look: WheatLook, footY: number): Record<string, { value: unknown }> {
  return {
    uTime: WIND.uTime,
    uWheatLean: { value: WHEAT_LEAN },
    uFootY: { value: footY },
    uShape: { value: new THREE.Vector4(look.width, look.taper, look.leaf, look.ear) },
    uEar: { value: new THREE.Vector2(look.earWidth, look.droop) },
    uFoot: { value: new THREE.Color(look.foot) },
    uTop: { value: new THREE.Color(look.top) },
    uEarColour: { value: new THREE.Color(look.earColour) },
    uLeafTip: { value: new THREE.Color(look.leafTip) },
  };
}

/**
 * A stage's material: matte, both faces, patched, its stalks standing on the ground `footY` m up (the ridges' tops); and
 * its depth material, the same stalks for the shadow.
 */
export function wheatMaterials(look: WheatLook, footY: number): { material: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial } {
  const uniforms = uniformsOf(look, footY);
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.86, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    let v = patch(shader.vertexShader, '#include <common>', `#include <common>\n${VERTEX_HEAD}`);
    v = patch(v, '#include <beginnormal_vertex>', VERTEX_NORMAL);
    shader.vertexShader = patch(v, '#include <begin_vertex>', VERTEX_SHAPE);
    let fr = patch(shader.fragmentShader, '#include <common>', `#include <common>\n${WHEAT_VARYINGS}`);
    // Both faces keep the stalk's normal (the grass's keepNormals): a crop, not a lit and a dark side.
    fr = patch(fr, '#include <normal_fragment_begin>', patch(THREE.ShaderChunk.normal_fragment_begin, 'gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
    shader.fragmentShader = leafLight(patch(fr, '#include <color_fragment>', FRAGMENT_COLOUR), '0.58 * vWheatUp');
  };
  material.customProgramCacheKey = () => WHEAT_KEY;
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const v = patch(shader.vertexShader, '#include <common>', `#include <common>\n${VERTEX_HEAD}`);
    shader.vertexShader = patch(v, '#include <begin_vertex>', VERTEX_SHAPE);
  };
  depth.customProgramCacheKey = () => `${WHEAT_KEY}:depth`;
  return { material, depth };
}

/** One stalk as the builder lays it: its foot (x, z), its turn, its height; its lean (m at its top), tone and leaf's turn. */
export interface Stalk {
  x: number;
  z: number;
  yaw: number;
  height: number;
  leanX: number;
  leanZ: number;
  tone: number;
  leafTurn: number;
}

/**
 * The stalks as a mesh: the template instanced once a stalk, in the order given (so the first `n` are what a thinner
 * density draws: geometry.instanceCount), on `material`. `sphere` is the field's, in the world: its frustum's.
 */
export function wheatMesh(name: string, stalks: readonly Stalk[], material: THREE.Material, sphere: THREE.Sphere, stageLook: WheatLook): THREE.Mesh {
  const g = template(stageLook);
  const spot = new Float32Array(stalks.length * 4), look = new Float32Array(stalks.length * 4);
  stalks.forEach((s, i) => {
    spot.set([s.x, s.z, s.yaw, s.height], i * 4);
    look.set([s.leanX, s.leanZ, s.tone, s.leafTurn], i * 4);
  });
  g.setAttribute('aSpot', new THREE.InstancedBufferAttribute(spot, 4));
  g.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 4));
  g.instanceCount = stalks.length;
  g.boundingSphere = sphere.clone();
  g.boundingBox = new THREE.Box3().setFromCenterAndSize(sphere.center, new THREE.Vector3(1, 1, 1).multiplyScalar(sphere.radius * 2));
  const mesh = new THREE.Mesh(g, material);
  mesh.name = name;
  return mesh;
}

