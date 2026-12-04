import * as THREE from 'three';
import { CONFIG } from '../config';
import type { BaseBox } from '../core/baseLayout';
import { figureYaw } from './characters';
import { Shape, tube } from './cropPlants';
import { followMap } from './cropSway';
import { GoatRig, bonesTexture, skinnedBy, GRAZE_TIME, type GoatPoseIn } from './goatRig';
import { makeAware } from './gfx/aware';
import { legacyTier } from './gfx/settings';
import type { PropsAtlas } from './propsLoad';
import type { Props } from './propsFile';
import type { Tier } from './quality';

// The goats in the pen (spec §6.1, the herder's; base detail part 5, §5.3): five, built in code as one instanced draw
// (and its one shadow call), each ambling round a loop of its own. Where a goat is comes from goatSpot, a pure function
// of time, so they never need saving. The goat is one shape, horns, beard and hooves, in five coats; the grey one's
// left ear is torn.
//
// MOTION, in the vertex shader. Each vertex knows its part (aPart: the body, the neck, the head, the jaw, an ear, a leg,
// the tail), and each goat its pose for the frame (aGait, aLife: per-instance attributes, five of them written a frame):
//   - its legs swing at the pace of the ground: their phase runs on by the metres it goes (goatSpot's speed) over a stride
//     (STRIDE), so a goat slowing to graze slows its legs with it, and a still one stands;
//   - slow, it grazes or idles (goatMood): grazing puts its neck and head down and its jaw chewing; an idle goat holds its
//     head up and turns it about; any goat flicks its tail and its ears now and then;
//   - its facing is smoothed (smoothYaw), so it turns, never snaps.
// The pose's arithmetic is pure (goatMood, strideStep, smoothYaw, goatLife) and tested. A goat further from the eye than
// the people's animate distance (CONFIG.PEOPLE.draw.animate, by tier) holds its pose; it still goes where goatSpot says.
// Nothing is made per frame.
//
// Look C's material: a smooth, matte standard material over the coat's colour, the shape's normals averaged where its
// faces meet, so the light rolls over a goat's body and head.
//
// THE MODEL (base detail batch 2). Once the props file is in (useProps), the code-built goat gives way to the file's
// rigged goat, still one instanced draw and one shadow call: its joints posed in code each frame and skinned on the GPU
// (render/goatRig), its legs from the clip at the pace of the ground (a loop each rig.stride metres), its graze and idle
// in code; the coats become tints over its texture (MODEL_TINTS; the grey goat's torn ear is the code goat's alone). On
// the low tier the modelled goats cast no shadow (as the ripe crops do not).

export const GOAT_COUNT = 5;
/** A modelled goat's bounding sphere's radius (m), about its middle: it is 0.95 m tall and about 1.1 m long. */
const GOAT_SPHERE = 0.9;

/** Metres a goat's middle keeps inside the pen's fence: room for its body. */
const KEEP_IN = 1.1;

/**
 * Each goat's loop, in units of the pen's half-size inside KEEP_IN: an ellipse about (cu, cv), ru across and rv deep
 * (+v toward the gate), gone round at `w` rad/s (the sign the way round) from `phase`, its pace rising and falling
 * every 2π / PACE s, down to a tenth, when it stops to graze. Laid out for the base's pen: clear of the shed in its
 * back left corner, the trough at its back and the bales by its right side, and of one another.
 */
const LOOPS: readonly { cu: number; cv: number; ru: number; rv: number; w: number; phase: number }[] = [
  { cu: -0.7, cv: 0.45, ru: 0.25, rv: 0.35, w: 0.1, phase: 0 },
  { cu: -0.05, cv: 0.05, ru: 0.2, rv: 0.3, w: -0.12, phase: 1.3 },
  { cu: 0.05, cv: 0.75, ru: 0.25, rv: 0.2, w: 0.12, phase: 2.6 },
  { cu: -0.15, cv: -0.6, ru: 0.2, rv: 0.15, w: -0.14, phase: 4 },
  { cu: 0.68, cv: 0.75, ru: 0.25, rv: 0.2, w: 0.11, phase: 5.1 },
];
const PACE = 0.4;

/** Where a goat is: its middle on the ground and the way it faces. */
export interface GoatSpot {
  x: number;
  z: number;
  yaw: number;
}

/**
 * Where goat `i` is `seconds` into the run, in pen `pen` (its footprint): its middle on the ground and the way it
 * faces, as the player's yaw (0 faces -z), always the way it is going. Pure.
 */
export function goatSpot(i: number, seconds: number, pen: BaseBox): GoatSpot {
  return goatInto(i, seconds, pen, { x: 0, z: 0, yaw: 0 });
}

/** goatSpot, written into `out` and returned: it makes nothing, for what asks every frame (game/baseLife's hooves). */
export function goatInto(i: number, seconds: number, pen: BaseBox, out: GoatSpot): GoatSpot {
  const L = LOOPS[((i % LOOPS.length) + LOOPS.length) % LOOPS.length];
  const hx = Math.max(0, (pen.maxX - pen.minX) / 2 - KEEP_IN), hz = Math.max(0, (pen.maxZ - pen.minZ) / 2 - KEEP_IN);
  const th = L.w * seconds + L.phase + ((0.9 * L.w) / PACE) * Math.sin(PACE * seconds + L.phase);
  // Along the loop the way it is gone round: the pace never falls to nothing, so it never turns back.
  const way = Math.sign(L.w), dx = -hx * L.ru * Math.sin(th) * way, dz = hz * L.rv * Math.cos(th) * way;
  out.x = (pen.minX + pen.maxX) / 2 + hx * (L.cu + L.ru * Math.cos(th));
  out.z = (pen.minZ + pen.maxZ) / 2 + hz * (L.cv + L.rv * Math.sin(th));
  out.yaw = Math.atan2(dx, -dz);
  return out;
}

// ---- the pose's arithmetic (pure)

/** Metres a goat goes in one cycle of its legs (a walking stride, both pairs). */
export const STRIDE = 0.55;
/** Seconds over which goatSpeed measures the ground a goat covers (half before, half after). */
export const SPEED_SPAN = 0.2;
/** Below WALK_FROM m/s a goat has stopped (it grazes or idles); from WALK_TO it walks with its full stride. */
export const WALK_FROM = 0.06;
export const WALK_TO = 0.22;
/** How fast a goat's facing comes round to its way (1/s): 63% of the turn in 1 / TURN_RATE s. */
export const TURN_RATE = 3.5;

const sA: GoatSpot = { x: 0, z: 0, yaw: 0 };
const sB: GoatSpot = { x: 0, z: 0, yaw: 0 };

/** Goat `i`'s speed over the ground (m/s) at `seconds`, from goatSpot either side of it. Pure; it makes nothing. */
export function goatSpeed(i: number, seconds: number, pen: BaseBox): number {
  goatInto(i, seconds - SPEED_SPAN / 2, pen, sA);
  goatInto(i, seconds + SPEED_SPAN / 2, pen, sB);
  return Math.hypot(sB.x - sA.x, sB.z - sA.z) / SPEED_SPAN;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How much a goat walks, grazes and idles: three weights that sum to 1. */
export interface GoatMood {
  walk: number;
  graze: number;
  idle: number;
}

/**
 * Goat `i`'s mood at `seconds` going at `speed` m/s, into `out`: it walks as fast as it goes (WALK_FROM to WALK_TO);
 * stopped, it grazes in long bouts and stands about between them, each goat on its own slow clock. Pure.
 */
export function goatMood(i: number, seconds: number, speed: number, out: GoatMood): GoatMood {
  const walk = smooth(WALK_FROM, WALK_TO, speed), rest = 1 - walk;
  const grazing = smooth(-0.35, 0.35, Math.sin(seconds * 0.09 + i * 2.3) + 0.25);
  out.walk = walk;
  out.graze = rest * grazing;
  out.idle = rest * (1 - grazing);
  return out;
}

/** The legs' phase (rad) after `dt` s at `speed` m/s from `phase`: a cycle a STRIDE of ground, kept in 0..2π. Pure. */
export function strideStep(phase: number, speed: number, dt: number): number {
  const p = phase + ((speed * dt) / STRIDE) * Math.PI * 2;
  return p - Math.floor(p / (Math.PI * 2)) * Math.PI * 2;
}

/** `a` − `b` brought into −π..π. */
export const turnBetween = (a: number, b: number): number => {
  const d = (a - b) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
};

/** A facing `yaw` turned toward `target` over `dt` s (TURN_RATE), the short way round. Pure. */
export function smoothYaw(yaw: number, target: number, dt: number): number {
  return yaw + turnBetween(target, yaw) * (1 - Math.exp(-TURN_RATE * dt));
}

/** The small life of a goat: its head's turn (rad, + to its left), its jaw's chew (0..1), its tail's and its ears' flicks (0..1). */
export interface GoatLife {
  turn: number;
  chew: number;
  tail: number;
  ears: number;
}

/**
 * Goat `i`'s small life at `seconds` in `mood`, into `out`: an idle goat looks about (a slow turn of its head, up to
 * 0.7 rad), a grazing one chews (and an idle one now and then); every goat flicks its tail and its ears in short
 * jerks, now and then, each on its own clock. Pure.
 */
export function goatLife(i: number, seconds: number, mood: Readonly<GoatMood>, out: GoatLife): GoatLife {
  out.turn = mood.idle * 0.7 * Math.sin(seconds * 0.43 + i * 1.9) * smooth(-0.2, 0.6, Math.sin(seconds * 0.17 + i));
  out.chew = (mood.graze + 0.4 * mood.idle) * (0.5 + 0.5 * Math.sin(seconds * 7.5 + i));
  out.tail = Math.pow(Math.max(0, Math.sin(seconds * 1.3 + i * 2.7)), 12);
  out.ears = Math.pow(Math.max(0, Math.sin(seconds * 0.8 + i * 4.1)), 16);
  return out;
}

// ---- the shape

/** The parts a goat's vertices belong to (aPart). */
export const PART = { body: 0, neck: 1, head: 2, jaw: 3, earL: 4, earR: 5, legFL: 6, legFR: 7, legBL: 8, legBR: 9, tail: 10 } as const;
/** The joints the parts turn about, facing +z, standing on y = 0. */
export const JOINT = {
  neck: [0, 0.64, 0.26], head: [0, 0.9, 0.44], jaw: [0, 0.86, 0.52], earL: [0.065, 0.97, 0.47], earR: [-0.065, 0.97, 0.47],
  hipF: 0.5, hipB: 0.52, legX: 0.1, legFZ: 0.22, legBZ: -0.24, tail: [0, 0.7, -0.36],
} as const;

const WHITE: [number, number, number] = [1, 1, 1];
const PALE: [number, number, number] = [1.08, 1.08, 1.06];
const SOCK: [number, number, number] = [0.72, 0.68, 0.64];
const MUZZLE: [number, number, number] = [0.62, 0.56, 0.52];
const HORN: [number, number, number] = [0.32, 0.27, 0.23];
const HOOF: [number, number, number] = [0.16, 0.14, 0.12];
const INNER_EAR: [number, number, number] = [0.85, 0.62, 0.58];

/** Each goat's coat, multiplied into the shape's colours: cream, brown, tan, dark, and the grey one (the torn ear). */
export const COATS = [0xe8e2d4, 0x8a6a4a, 0xd8c8a8, 0x5a4a40, 0xa9a59e] as const;
/** Which goat is the grey one, its left ear torn. */
export const GREY_GOAT = 4;
/**
 * The modelled goats' tints over its texture (light grey and white fur, lifted at the clean: scripts/props/pad.py): four
 * near white with a slight shift a goat (warm, cool, warmer, neutral) and one brown. Linear multipliers.
 */
export const MODEL_TINTS: readonly (readonly [number, number, number])[] = [
  [1, 0.96, 0.9], [0.93, 0.95, 0.98], [1, 0.92, 0.85], [0.74, 0.56, 0.4], [0.97, 0.96, 0.94],
];
/** Which modelled goat is the brown one. */
export const BROWN_GOAT = 3;

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const V = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);

/** A goat facing +z, standing on y = 0, as a geometry with `aPart` (which part each vertex is) and `aTip` (an ear's share out to its tip). */
export function goatGeometry(): THREE.BufferGeometry {
  const sh = new Shape(), parts: number[] = [], tips: number[] = [];
  /** Tags every vertex added since `from` as part `p` (an ear's tip share by `tip`). */
  let from = 0;
  const tag = (p: number, tip?: (i: number) => number): void => {
    const n = sh.vertexCount;
    for (let i = from; i < n; i++) {
      parts.push(p);
      tips.push(tip ? tip(i) : 0);
    }
    from = n;
  };
  const solid = (g: THREE.BufferGeometry, at: readonly number[], rot: readonly number[], col: readonly [number, number, number], paint?: (p: THREE.Vector3) => readonly [number, number, number]): void => {
    sh.at(M.compose(V.set(at[0], at[1], at[2]), Q.setFromEuler(E.set(rot[0], rot[1], rot[2])), ONE));
    sh.solid(g, col, paint);
  };
  // The body: a barrel, deeper at the chest, its belly paler.
  solid(new THREE.CapsuleGeometry(0.17, 0.42, 4, 10).rotateX(Math.PI / 2).scale(1, 1.12, 1), [0, 0.6, -0.01], [0, 0, 0], WHITE, (p) => (p.y < -0.1 ? PALE : WHITE));
  tag(PART.body);
  // The neck, from the shoulders up and forward to the head.
  sh.home();
  tube(sh, [new THREE.Vector3(0, 0.62, 0.2), new THREE.Vector3(0, 0.76, 0.33), new THREE.Vector3(0, 0.9, 0.42)], 0.1, 0.07, 8, WHITE, WHITE);
  tag(PART.neck);
  // The head: the skull, the muzzle, the beard, the horns swept back.
  solid(new THREE.CapsuleGeometry(0.065, 0.12, 3, 8).rotateX(Math.PI / 2 - 0.5), [0, 0.93, 0.5], [0, 0, 0], WHITE, (p) => (p.z > 0.06 ? MUZZLE : WHITE));
  sh.home();
  tube(sh, [new THREE.Vector3(0, 0.86, 0.56), new THREE.Vector3(0, 0.78, 0.57), new THREE.Vector3(0, 0.73, 0.555)], 0.025, 0.004, 4, MUZZLE, MUZZLE);
  for (const s of [-1, 1]) {
    tube(sh, [new THREE.Vector3(s * 0.035, 0.99, 0.48), new THREE.Vector3(s * 0.05, 1.06, 0.43), new THREE.Vector3(s * 0.06, 1.09, 0.35), new THREE.Vector3(s * 0.07, 1.07, 0.29)], 0.02, 0.005, 5, HORN, HORN);
  }
  tag(PART.head);
  // The jaw, under the muzzle.
  solid(new THREE.CapsuleGeometry(0.032, 0.08, 2, 6).rotateX(Math.PI / 2 - 0.55), [0, 0.875, 0.57], [0, 0, 0], MUZZLE);
  tag(PART.jaw);
  // The ears: leaves out to the sides, drooping a little, pink inside.
  sh.home();
  for (const [p, s] of [[PART.earL, 1], [PART.earR, -1]] as const) {
    const [ex, ey, ez] = s > 0 ? JOINT.earL : JOINT.earR, base = sh.vertexCount, rows = [0, 0.35, 0.7, 1], ids: number[][] = [];
    for (const t of rows) {
      const w = 0.035 * Math.sin(Math.PI * (0.15 + 0.85 * t)) + 0.004;
      const x = ex + s * t * 0.13, y = ey - t * 0.04, z = ez - t * 0.01;
      ids.push([sh.vert(x, y, z - w, t > 0.2 ? INNER_EAR : WHITE), sh.vert(x, y + 0.012, z, WHITE), sh.vert(x, y, z + w, t > 0.2 ? INNER_EAR : WHITE)]);
    }
    for (let k = 0; k + 1 < ids.length; k++) {
      sh.quad(ids[k][0], ids[k][1], ids[k + 1][1], ids[k + 1][0]);
      sh.quad(ids[k][1], ids[k][2], ids[k + 1][2], ids[k + 1][1]);
    }
    tag(p, (i) => rows[Math.floor((i - base) / 3)]);
  }
  // The legs: each from the hip down, thinner below the knee, a dark sock and a hoof.
  for (const [p, sx, z, hip] of [[PART.legFL, 1, JOINT.legFZ, JOINT.hipF], [PART.legFR, -1, JOINT.legFZ, JOINT.hipF], [PART.legBL, 1, JOINT.legBZ, JOINT.hipB], [PART.legBR, -1, JOINT.legBZ, JOINT.hipB]] as const) {
    const x = sx * JOINT.legX, back = z < 0 ? -0.03 : 0.01;
    sh.home();
    tube(sh, [new THREE.Vector3(x, hip + 0.06, z), new THREE.Vector3(x, hip * 0.55, z + back), new THREE.Vector3(x, 0.06, z)], 0.045, 0.022, 6, WHITE, SOCK);
    tube(sh, [new THREE.Vector3(x, 0.065, z + 0.005), new THREE.Vector3(x, 0.005, z + 0.015)], 0.026, 0.03, 6, HOOF, HOOF);
    tag(p);
  }
  // The tail: short and turned up.
  sh.home();
  tube(sh, [new THREE.Vector3(...JOINT.tail), new THREE.Vector3(0, 0.76, -0.41), new THREE.Vector3(0, 0.8, -0.43)], 0.03, 0.012, 5, WHITE, WHITE);
  tag(PART.tail);
  const g = sh.geometry(0);
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(parts, 1));
  g.setAttribute('aTip', new THREE.Float32BufferAttribute(tips, 1));
  return g;
}

// ---- the shader

const v3 = (a: readonly number[]): string => `vec3(${a.map((x) => x.toFixed(3)).join(', ')})`;

const GOAT_HEAD = /* glsl */ `
#include <common>
attribute float aPart;
attribute float aTip;
attribute vec4 aGait;  // phase of the legs (rad), walk, graze, idle
attribute vec4 aLife;  // the head turn (rad), chew, tail, ears
attribute float aTorn;
vec3 gtRotX(vec3 p, vec3 o, float a) {
  vec3 q = p - o;
  float c = cos(a), s = sin(a);
  return o + vec3(q.x, q.y * c - q.z * s, q.y * s + q.z * c);
}
vec3 gtRotY(vec3 p, vec3 o, float a) {
  vec3 q = p - o;
  float c = cos(a), s = sin(a);
  return o + vec3(q.x * c + q.z * s, q.y, -q.x * s + q.z * c);
}
vec3 gtRotZ(vec3 p, vec3 o, float a) {
  vec3 q = p - o;
  float c = cos(a), s = sin(a);
  return o + vec3(q.x * c - q.y * s, q.x * s + q.y * c, q.z);
}
// The pose of a goat: \`p\` a point of part \`part\` (and \`n\` its normal, turned about the origin alike).
void goatPose(inout vec3 p, inout vec3 n, float part, float tip) {
  vec3 zero = vec3(0.0);
  float walk = aGait.y, graze = aGait.z, idle = aGait.w;
  if (part > 5.5 && part < 9.5) {
    // A leg swings about its hip, the diagonal pairs together; its foot lifts as it swings through.
    bool front = part < 7.5;
    float off = (part == 6.0 || part == 9.0) ? 0.0 : 3.1415927;
    float ph = aGait.x + off;
    float swing = walk * 0.42 * sin(ph);
    vec3 hip = vec3(0.0, front ? ${JOINT.hipF.toFixed(3)} : ${JOINT.hipB.toFixed(3)}, front ? ${JOINT.legFZ.toFixed(3)} : ${JOINT.legBZ.toFixed(3)});
    float below = clamp((hip.y - p.y) / hip.y, 0.0, 1.0);
    p = gtRotX(p, hip, -swing);
    n = gtRotX(n, zero, -swing);
    p.y += walk * 0.05 * max(0.0, cos(ph)) * below;
    return;
  }
  if (part > 9.5) {
    // The tail: up, and flicked.
    float a = -0.2 - 0.6 * aLife.z + 0.15 * walk;
    p = gtRotX(p, ${v3(JOINT.tail)}, a);
    n = gtRotX(n, zero, a);
    return;
  }
  if (part < 0.5) return;
  if (3.5 < part) {
    // An ear: drooped, flicked up now and then; the left one of the grey goat torn short.
    float side = part < 4.5 ? 1.0 : -1.0;
    vec3 o = part < 4.5 ? ${v3(JOINT.earL)} : ${v3(JOINT.earR)};
    if (0.5 < aTorn && part < 4.5 && 0.6 < tip) p = mix(o, p, 0.62 / tip) + vec3(0.0, 0.0, 0.012);
    float a = side * (-0.35 + 0.7 * aLife.w);
    p = gtRotZ(p, o, a);
    n = gtRotZ(n, zero, a);
  }
  if (2.5 < part && part < 3.5) {
    // The jaw chews.
    float a = 0.14 * aLife.y;
    p = gtRotX(p, ${v3(JOINT.jaw)}, a);
    n = gtRotX(n, zero, a);
  }
  if (part > 1.5) {
    // The head nods down at its joint as it grazes, and a little as it walks.
    float a = graze * 0.55 + walk * 0.12 * sin(aGait.x * 2.0);
    p = gtRotX(p, ${v3(JOINT.head)}, a);
    n = gtRotX(n, zero, a);
  }
  // The neck (and all on it): down to the ground grazing, turned about idling.
  float down = graze * 1.15 - idle * 0.1 + walk * 0.12;
  p = gtRotX(p, ${v3(JOINT.neck)}, down);
  n = gtRotX(n, zero, down);
  p = gtRotY(p, ${v3(JOINT.neck)}, aLife.x);
  n = gtRotY(n, zero, aLife.x);
}
`;

const GOAT_NORMAL = /* glsl */ `
#include <beginnormal_vertex>
{
  vec3 gtP = position;
  goatPose(gtP, objectNormal, aPart, aTip);
}
`;
const GOAT_VERTEX = /* glsl */ `
#include <begin_vertex>
{
  vec3 gtN = vec3(0.0, 1.0, 0.0);
  goatPose(transformed, gtN, aPart, aTip);
}
`;

function patch(src: string, chunk: string, by: string): string {
  if (!src.includes(chunk)) throw new Error(`the goats' shader patch found no ${chunk}`);
  return src.replace(chunk, by);
}

/** The goats' program key. */
export const GOAT_KEY = 'goatPose';

/** The goats' material (posed, smooth and matte over the coat) and their depth material (the same pose, for the shadow). */
export function goatMaterials(): { material: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial } {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    let v = patch(shader.vertexShader, '#include <common>', GOAT_HEAD);
    v = patch(v, '#include <beginnormal_vertex>', GOAT_NORMAL);
    shader.vertexShader = patch(v, '#include <begin_vertex>', GOAT_VERTEX);
  };
  material.customProgramCacheKey = () => GOAT_KEY;
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (shader) => {
    const v = patch(shader.vertexShader, '#include <common>', GOAT_HEAD);
    shader.vertexShader = patch(v, '#include <begin_vertex>', GOAT_VERTEX);
  };
  depth.customProgramCacheKey = () => `${GOAT_KEY}:depth`;
  return { material, depth };
}

/**
 * The goats as one instanced mesh of GOAT_COUNT: update() stands each where goatSpot says, turned by its smoothed
 * facing, and poses it (aGait, aLife). Its bounds are the pen's, so it is culled with the pen however the goats wander.
 * Aware: the graphics values set the animate distance's tier. The eye it measures that distance from is the last
 * perspective camera that drew it.
 */
export class Goats extends THREE.InstancedMesh {
  private readonly o = new THREE.Object3D();
  private readonly depth: THREE.MeshDepthMaterial;
  private readonly gait: THREE.InstancedBufferAttribute;
  private readonly life: THREE.InstancedBufferAttribute;
  /** Each goat's smoothed facing, its legs' phase; the time last updated (NaN before the first). */
  private readonly yaw = new Float64Array(GOAT_COUNT);
  private readonly phase = new Float64Array(GOAT_COUNT);
  private last = NaN;
  private tier: Tier = 'high';
  /** Where the eye was at the last draw (x, z); NaN for none yet: every goat animates. */
  private eyeX = NaN;
  /** The eye's frustum as last drawn (onBeforeRender), and a goat's sphere for the test against it (inView). */
  private readonly view = new THREE.Frustum();
  private readonly viewM = new THREE.Matrix4();
  private viewKnown = false;
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), GOAT_SPHERE);
  private eyeZ = NaN;
  private readonly at: GoatSpot = { x: 0, z: 0, yaw: 0 };
  private readonly mood: GoatMood = { walk: 0, graze: 0, idle: 0 };
  private readonly lives: GoatLife = { turn: 0, chew: 0, tail: 0, ears: 0 };
  /** The model, once the props file is in (useProps): its rig, its bones' texture, each goat's clip time and how far its head is down. */
  private model: { rig: GoatRig; bones: THREE.DataTexture; depth: THREE.MeshDepthMaterial } | null = null;
  private readonly clip = new Float64Array(GOAT_COUNT);
  private readonly down = new Float64Array(GOAT_COUNT);
  private readonly poseIn: GoatPoseIn = { clip: 0, walk: 0, down: 0, turn: 0, chew: 0, seconds: 0 };
  /** The dev views' clock: when set, update() poses the goats at it, whatever it is given (src/dev/shots: the goat series). */
  devClock: number | null = null;

  constructor(private readonly pen: BaseBox) {
    const { material, depth } = goatMaterials();
    const g = goatGeometry();
    const gait = new THREE.InstancedBufferAttribute(new Float32Array(GOAT_COUNT * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const life = new THREE.InstancedBufferAttribute(new Float32Array(GOAT_COUNT * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const torn = new Float32Array(GOAT_COUNT);
    torn[GREY_GOAT] = 1;
    g.setAttribute('aGait', gait);
    g.setAttribute('aLife', life);
    g.setAttribute('aTorn', new THREE.InstancedBufferAttribute(torn, 1));
    super(g, material, GOAT_COUNT);
    this.gait = gait;
    this.life = life;
    this.depth = depth;
    this.customDepthMaterial = depth;
    this.name = 'goats';
    this.castShadow = this.receiveShadow = true;
    const c = new THREE.Color();
    for (let i = 0; i < GOAT_COUNT; i++) this.setColorAt(i, c.setHex(COATS[i % COATS.length]));
    const mid = new THREE.Vector3((pen.minX + pen.maxX) / 2, 0.6, (pen.minZ + pen.maxZ) / 2);
    this.boundingSphere = new THREE.Sphere(mid, Math.hypot(pen.maxX - pen.minX, pen.maxZ - pen.minZ) / 2 + 1);
    this.onBeforeRender = (_r, _s, camera) => {
      if (!(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return; // a shadow's camera is no eye
      const e = camera.matrixWorld.elements;
      this.eyeX = e[12];
      this.eyeZ = e[14];
      this.view.setFromProjectionMatrix(this.viewM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      this.viewKnown = true;
    };
    makeAware(this, {
      graphics: (v) => {
        this.tier = legacyTier(v);
        if (this.model) this.castShadow = this.tier !== 'low';
      },
    });
    this.update(0);
  }

  /** Whether the props file's goat is drawn (useProps found it), not the code-built one. */
  get modelled(): boolean {
    return this.model !== null;
  }

  /** The model's rig, once modelled (for the dev view and tests). */
  get rig(): GoatRig | null {
    return this.model?.rig ?? null;
  }

  /** The bones' texture, once modelled: a row a goat (for tests). */
  get bones(): THREE.DataTexture | null {
    return this.model?.bones ?? null;
  }

  /**
   * The props file is in: the goats become its rigged goat, if it has one (and not already), on the atlas's texture.
   * Its geometry is a copy, with each goat's row (aRow) for the bones' texture.
   */
  useProps(props: Props, atlas: PropsAtlas): void {
    const g = props.geometry.get('goat'), rig = props.rigs?.get('goat');
    if (!g || !rig || this.model) return;
    const r = new GoatRig(rig), bones = bonesTexture(r.joints, GOAT_COUNT);
    const geo = g.clone();
    geo.setAttribute('aRow', new THREE.InstancedBufferAttribute(Float32Array.from({ length: GOAT_COUNT }, (_, i) => i), 1));
    const material = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
    followMap(material, atlas.material);
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    this.geometry.dispose();
    (this.material as THREE.Material).dispose();
    this.depth.dispose();
    this.geometry = geo;
    this.material = skinnedBy(material, bones, false);
    this.customDepthMaterial = skinnedBy(depth, bones, true);
    this.model = { rig: r, bones, depth };
    this.castShadow = this.tier !== 'low';
    const c = new THREE.Color();
    for (let i = 0; i < GOAT_COUNT; i++) {
      const t = MODEL_TINTS[i % MODEL_TINTS.length];
      this.setColorAt(i, c.setRGB(t[0], t[1], t[2], THREE.LinearSRGBColorSpace));
    }
    this.instanceColor!.needsUpdate = true;
    const now = Number.isNaN(this.last) ? 0 : this.last;
    this.last = NaN; // posed afresh: every goat's row written, in view or not
    this.eyeAt(NaN, NaN);
    this.viewKnown = false;
    this.update(now);
  }

  /** Whether a goat standing at (x, z) is in the eye's frustum as last drawn (true till the first draw). */
  private inView(x: number, z: number): boolean {
    if (!this.viewKnown) return true;
    this.sphere.center.set(x, GOAT_SPHERE * 0.6, z);
    return this.view.intersectsSphere(this.sphere);
  }

  /** Sets where the eye is (NaN: none, every goat animates). */
  private eyeAt(x: number, z: number): void {
    this.eyeX = x;
    this.eyeZ = z;
  }

  /** Whether goat `i` is posed this frame: within the people's animate distance of the eye (or no eye yet). */
  animates(i: number): boolean {
    if (Number.isNaN(this.eyeX)) return true;
    goatInto(i, Number.isNaN(this.last) ? 0 : this.last, this.pen, this.at);
    return Math.hypot(this.at.x - this.eyeX, this.at.z - this.eyeZ) <= CONFIG.PEOPLE.draw.animate[this.tier];
  }

  /** Goat `i`'s mood as last posed (for the dev view and tests): walk, graze, idle (its aGait's). */
  moodOf(i: number): GoatMood {
    return { walk: this.gait.getY(i), graze: this.gait.getZ(i), idle: this.gait.getW(i) };
  }

  /**
   * Every goat where it is `seconds` into the run, turned toward its way (smoothYaw from its last facing), posed for its
   * speed and mood unless it stands beyond the animate distance (it then holds its pose). A jump of the clock (back, or
   * more than a second on) snaps the facing. It makes nothing.
   */
  update(at: number): void {
    const seconds = this.devClock ?? at;
    const o = this.o, dt = seconds - this.last, snap = !(dt >= 0 && dt <= 1);
    const animate = CONFIG.PEOPLE.draw.animate[this.tier];
    let posed = false;
    for (let i = 0; i < GOAT_COUNT; i++) {
      const g = goatInto(i, seconds, this.pen, this.at);
      const yaw = (this.yaw[i] = snap ? g.yaw : smoothYaw(this.yaw[i], g.yaw, dt));
      o.position.set(g.x, 0, g.z);
      o.rotation.set(0, figureYaw(yaw), 0);
      o.updateMatrix();
      this.setMatrixAt(i, o.matrix);
      const near = Number.isNaN(this.eyeX) || Math.hypot(g.x - this.eyeX, g.z - this.eyeZ) <= animate;
      if (!near) continue; // held: its pose stays as it was
      const speed = goatSpeed(i, seconds, this.pen);
      if (!snap) this.phase[i] = strideStep(this.phase[i], speed, dt);
      const mood = goatMood(i, seconds, speed, this.mood), life = goatLife(i, seconds, mood, this.lives);
      this.gait.setXYZW(i, this.phase[i], mood.walk, mood.graze, mood.idle);
      this.life.setXYZW(i, life.turn, life.chew, life.tail, life.ears);
      const m = this.model;
      if (!m) continue;
      // The model: its clip runs on a loop each stride of ground; its head goes down over GRAZE_TIME s once it grazes more than it does anything else.
      if (!snap) {
        this.clip[i] = (this.clip[i] + (speed * dt * m.rig.length) / m.rig.stride) % m.rig.length;
        const want = mood.graze > 0.5 ? 1 : 0;
        this.down[i] += Math.sign(want - this.down[i]) * Math.min(Math.abs(want - this.down[i]), dt / GRAZE_TIME);
      } else this.down[i] = mood.graze > 0.5 ? 1 : 0;
      const p = this.poseIn;
      p.clip = this.clip[i];
      p.walk = mood.walk;
      p.down = this.down[i];
      p.turn = life.turn;
      p.chew = life.chew;
      p.seconds = seconds + i * 1.3;
      // A goat out of the eye's view keeps its bones' pose, when no goat casts a shadow (low), so a view with none in
      // it uploads no bones (the texture's upload costs about 0.09 ms a frame on Low). One frame late at most.
      if (!this.castShadow && !this.inView(g.x, g.z)) continue;
      m.rig.pose(p, m.bones.image.data as Float32Array, i * m.rig.joints * 16);
      posed = true;
    }
    this.last = seconds;
    this.instanceMatrix.needsUpdate = true;
    this.gait.needsUpdate = true;
    this.life.needsUpdate = true;
    if (posed) this.model!.bones.needsUpdate = true; // uploaded only when a goat's pose changed
  }

  /** Frees its own geometry, materials and instance buffers. */
  dispose(): void {
    this.geometry.dispose();
    (this.material as THREE.Material).dispose();
    this.depth.dispose();
    if (this.model) {
      this.model.depth.dispose();
      this.model.bones.dispose();
    }
    super.dispose();
  }
}
