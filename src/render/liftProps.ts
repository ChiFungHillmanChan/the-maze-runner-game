import * as THREE from 'three';
import { FOLLOWER } from './burrow/cutHusk';
import { part, type Part } from './props';
import { BED_SQUARE } from './endingLooks';
import type { Glow, Look } from './storyProps';

// The lift's props (beta stage 07, spec §8): Bram's axe in its block by the woodpile, the kitchen's fire-axe case, the
// chain on the car's door, and `_cut/`'s beds, its sign, the terminal, the console and a Husk following you. Looks as
// the deep props' are (render/deepProps, which lists them in DEEP_LOOKS): a few parts merged into one draw in their own
// colours on the plain material, a glow at most, never a light, a fire or a texture, each within its triangle cap.
// The axe's head is the missing-texture checker, pink and black, in its parts' own colours (§8.2: the dev never gave it
// a texture). A prop's frame is storyProps': its origin on the floor at the view's (x, z), turned by its yaw.

export type LiftKind = 'axe' | 'fireCase' | 'chain' | 'bed' | 'sign' | 'terminal' | 'console' | 'follower';

/** Each look's triangle cap. */
export const LIFT_TRIS = { axe: 200, fireCase: 200, chain: 600, bed: 600, sign: 100, terminal: 480, console: 480, follower: 1200 } as const;

const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
const PINK = 0xff5cb4, BLACK = 0x111114;
const BARK = 0x5b4430, ENDGRAIN = 0xb08a5a, HANDLE = 0x7a5530;
const RED = 0xa8231c, GLASS = 0x9fb8c0, STEEL = 0x8a8d90, IRON = 0x3a3c3e;
const LINEN = 0x485957, FRAME = 0x576768, SHIRT = 0x4b5f7a;
const CRT = 0x88918b, SCREEN = 0x0d191b, PHOSPHOR = 0x69ebab, ORANGE = 0xf57732;

/** An axe head of `w` × `h` (thin along z), a 2 × 2 checker of pink and black, its blade toward +x, centred at `at`. */
function checkerHead(at: readonly [number, number, number], w: number, h: number): Part[] {
  const parts: Part[] = [];
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 2; j++) {
      const x = at[0] + (i - 0.5) * (w / 2), y = at[1] + (j - 0.5) * (h / 2);
      parts.push(part(box(w / 2, h / 2, 0.04), (i + j) % 2 === 0 ? PINK : BLACK, [x, y, at[2]]));
    }
  }
  return parts;
}

/** Bram's axe sunk in a chopping block: a stump, the haft leaning out of it, and the checker head in the wood. */
function axeParts(empty = false): Part[] {
  const stump = new THREE.CylinderGeometry(0.28, 0.32, 0.45, 8);
  const parts = [
    part(new THREE.RingGeometry(0.29, 0.356, 8), 0x3e3523, [0, 0.004, 0], [-Math.PI / 2, 0, 0]),
    part(stump, BARK, [0, 0.225, 0]),
    part(new THREE.CylinderGeometry(0.28, 0.28, 0.02, 8), ENDGRAIN, [0, 0.455, 0]),
    part(new THREE.RingGeometry(0.18, 0.193, 8), 0x825936, [0.013, 0.467, 0.017], [-Math.PI / 2, 0, 0]),
    part(new THREE.RingGeometry(0.09, 0.103, 8), 0x825936, [0.022, 0.467, 0.012], [-Math.PI / 2, 0, 0]),
  ];
  if (empty) {
    parts.push(part(box(0.17, 0.001, 0.013), 0x48311d, [0.06, 0.468, 0]));
  } else {
    parts.push(part(box(0.05, 0.75, 0.05), HANDLE, [-0.16, 0.78, 0], [0, 0, 0.55]),
      ...checkerHead([0.06, 0.5, 0], 0.24, 0.14));
  }
  // Streaks lie along the taper of the same eight bark facets as the stump.
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * Math.PI / 4, d = 0.3 * Math.cos(Math.PI / 8) + 0.003;
    const g = new THREE.PlaneGeometry(i % 3 === 0 ? 0.084 : 0.032, 0.41 - 0.025 * (i % 3));
    g.rotateX(-Math.atan(0.04 * Math.cos(Math.PI / 8) / 0.45));
    parts.push(part(g, i % 2 ? 0x79553c : 0x3b2b24, [Math.sin(a) * d, 0.225, Math.cos(a) * d], [0, a, 0]));
  }
  return parts;
}

/** The kitchen's case on the wall: a red box, its glass whole or gone (shards at its foot), the fire axe in it or not. */
function caseParts(whole: boolean, axe: boolean): Part[] {
  const parts: Part[] = [
    // Timber rails tied into the window uprights behind the case.
    part(box(1.9, 0.09, 0.13), 0x553b2a, [0, 1.55, -0.145]),
    part(box(1.9, 0.09, 0.13), 0x473023, [0, 1.05, -0.145]),
    part(box(0.7, 0.04, 0.14), RED, [0, 1.62, 0]), part(box(0.7, 0.04, 0.14), RED, [0, 0.98, 0]),
    part(box(0.04, 0.6, 0.14), RED, [-0.33, 1.3, 0]), part(box(0.04, 0.6, 0.14), RED, [0.33, 1.3, 0]),
    part(box(0.7, 0.68, 0.02), 0x641b16, [0, 1.3, -0.07]),
  ];
  const rim = 0xefad78;
  for (const sign of [-1, 1]) {
    parts.push(line(rim, 0, 1.3 + sign * 0.314, 0.073, 0.66, 0.012));
    parts.push(line(rim, sign * 0.324, 1.3, 0.073, 0.012, 0.616));
    parts.push(line(0xce4531, sign * 0.342, 1.3, 0.073, 0.009, 0.43));
    parts.push(line(0x5e382a, sign * 0.324, 1.58, 0.076, 0.009, 0.009));
  }
  // The shared opaque material cannot draw through glass. Put the tinted reflection behind
  // the contents and two narrow glints across the front, leaving the middle readable.
  if (whole) {
    parts.push(line(0x51696f, 0, 1.3, -0.056, 0.62, 0.6));
    parts.push(line(0xd5edeb, -0.22, 1.448, 0.065, 0.023, 0.312, -0.44));
    parts.push(line(0xd5edeb, -0.168, 1.49, 0.065, 0.008, 0.21, -0.44));
    parts.push(line(GLASS, 0.238, 1.115, 0.065, 0.014, 0.215, -0.44));
  }
  else for (let i = 0; i < 3; i++) parts.push(part(box(0.12, 0.01, 0.08), GLASS, [-0.15 + i * 0.14, 0.005, 0.25 + (i % 2) * 0.08], [0, i * 0.7, 0]));
  if (axe) parts.push(part(box(0.04, 0.5, 0.04), RED, [0, 1.3, 0]), part(box(0.18, 0.1, 0.03), STEEL, [0.06, 1.52, 0]));
  return parts;
}

// The two halves meet at the lock. Share the centreline and rigid parts with the moving chain.
export const LINKS_PER_SIDE = 5;
export const CHAIN_JOINTS = Array.from({ length: LINKS_PER_SIDE * 2 + 1 }, (_, i) => {
  const u = i / LINKS_PER_SIDE - 1;
  return new THREE.Vector3(1.3 * u, 0.6 + 0.18 * u * u, 0);
});

export function chainPieces(thick: boolean): { posts: Part[]; links: Part[]; lock: Part[] } {
  const posts: Part[] = [];
  for (const side of [-1, 1]) {
    const x = 1.35 * side;
    posts.push(
      part(box(0.1, 0.9, 0.1), IRON, [x, 0.45, 0]),
      part(box(0.18, 0.07, 0.18), 0x292727, [x, 0.035, 0]),
      part(box(0.128, 0.045, 0.128), 0x73675a, [x, 0.9, 0]),
    );
  }
  const r = thick ? 0.078 : 0.059;
  const links = CHAIN_JOINTS.slice(1).map((b, i) => {
    const a = CHAIN_JOINTS[i], link = new THREE.TorusGeometry(r, thick ? 0.023 : 0.014, 3, 8);
    // Extend the straight sides without stretching the metal at either end. Twist about the
    // length, not the vertical, so each loop passes through the next even on the sloping ends.
    const p = link.getAttribute('position'), extension = a.distanceTo(b) / 2 + 0.027 - r;
    for (let j = 0; j < p.count; j++) {
      const x = p.getX(j);
      if (Math.abs(x) > 1e-5) p.setX(j, x + Math.sign(x) * extension);
    }
    link.rotateX(i % 2 ? Math.PI / 2 - 0.34 : -0.34);
    return part(link, i % 2 ? 0x787873 : 0x514e48, [(a.x + b.x) / 2, (a.y + b.y) / 2, 0],
      [0, 0, Math.atan2(b.y - a.y, b.x - a.x)]);
  });
  const lock = [
    part(new THREE.TorusGeometry(0.055, 0.014, 3, 4, Math.PI), STEEL, [0, 0.548, 0.046]),
    part(box(0.154, 0.13, 0.085), 0xb58243, [0, 0.49, 0.046]),
    part(new THREE.PlaneGeometry(0.024, 0.041), 0x302826, [0, 0.49, 0.09]),
  ];
  return { posts, links, lock };
}

function chainParts(thick: boolean): Part[] {
  const { posts, links, lock } = chainPieces(thick);
  return [...posts, ...links, ...lock];
}

type Point = readonly [number, number, number];
/** The instruments' small painted or luminous details. The plain prop material shows both sides. */
function line(color: number, x: number, y: number, z: number, w: number, h: number, tilt = 0): Part {
  return part(new THREE.PlaneGeometry(w, h), color, [x, y, z], [0, 0, tilt]);
}

function cable(color: number, r: number, ...points: Point[]): Part {
  const curve = new THREE.CatmullRomCurve3(points.map((v) => new THREE.Vector3(...v)));
  return { geo: new THREE.TubeGeometry(curve, 8, r, 4, false), color };
}

/**
 * A restraint cradle in _cut/. The plate and light strips face -z into the aisle. The back stays within the
 * half metre between the bed position and the wall. Keep the pad low so the same sleeper pose fits the bare floor.
 */
function bedParts(shirt: boolean): Part[] {
  const parts: Part[] = [
    part(box(1.57, 0.055, 0.92), IRON, [0, 0.028, -0.015]),
    part(box(1.69, 0.055, 1.02), FRAME, [0, 0.076, -0.025]),
    part(box(1.43, 0.023, 0.96), LINEN, [0, 0.114, -0.028]),
    part(box(0.34, 0.052, 0.48), 0x627471, [-0.495, 0.148, -0.014]),
    part(box(1.45, 0.067, 0.045), IRON, [0, 0.125, -0.51]),
    line(PHOSPHOR, 0, 0.127, -0.535, 1.38, 0.012),
    // An ID plate at the foot, bar code and signal lamps. The HUD decodes the specific bed.
    part(box(0.085, 0.6, 0.076), STEEL, [0.717, 0.34, 0.346]),
    part(box(0.476, 0.288, 0.092), FRAME, [0.644, 0.65, 0.282]),
    part(box(0.415, 0.222, 0.034), SCREEN, [0.644, 0.65, 0.225]),
    line(PHOSPHOR, 0.65, 0.589, 0.205, 0.33, 0.011),
    line(PINK, 0.479, 0.582, 0.205, 0.022, 0.025),
    // Two umbilicals feed into the bed's couplings behind the head and feet.
    cable(0x863f2c, 0.021, [-0.72, 0.245, 0.22], [-0.672, 0.46, 0.19], [-0.55, 0.448, 0.159], [-0.485, 0.14, 0.198]),
    cable(IRON, 0.025, [0.615, 0.55, 0.248], [0.41, 0.464, 0.254], [0.303, 0.322, 0.202], [0.217, 0.114, 0.305]),
  ];
  for (let i = 0; i < 13; i++) {
    parts.push(line(i % 4 === 0 ? PHOSPHOR : STEEL, 0.49 + i * 0.025, 0.678, 0.205, i % 3 ? 0.007 : 0.017, 0.097));
  }
  // Raised ribs, edge catches, and paired fluid columns.
  for (const side of [-1, 1]) {
    const x = side * 0.747;
    parts.push(
      part(box(0.091, 0.16, 0.942), IRON, [x, 0.156, -0.015]),
      part(box(0.048, 0.025, 0.909), STEEL, [x, 0.237, -0.015]),
      part(box(0.156, 0.23, 0.145), FRAME, [x, 0.2, 0.285]),
      part(box(0.105, 0.141, 0.109), 0x404d4b, [x, 0.158, -0.426]),
      part(box(0.095, 0.144, 0.084), STEEL, [side * 0.554, 0.136, -0.514]),
      part(box(0.037, 0.074, 0.01), ORANGE, [side * 0.554, 0.15, -0.559]),
      part(box(0.075, 0.023, 0.159), IRON, [side * 0.552, 0.135, -0.417]),
      part(box(0.081, 0.014, 0.029), STEEL, [side * 0.552, 0.153, -0.406]),
      part(new THREE.CylinderGeometry(0.035, 0.035, 0.125, 6), PHOSPHOR, [x, 0.292, -0.375]),
      part(box(0.085, 0.032, 0.084), IRON, [x, 0.369, -0.375]),
    );
    for (let i = 0; i < 5; i++) parts.push(line(ORANGE, side * (0.218 + i * 0.053), 0.074, -0.537, 0.023, 0.051, 0.48));
  }
  if (shirt) parts.push(
    part(box(0.43, 0.046, 0.31), SHIRT, [0.03, 0.147, -0.05], [0, 0.22, 0]),
    part(box(0.125, 0.023, 0.33), 0x34465e, [0.157, 0.182, -0.083], [0, 0.22, 0]),
    part(box(0.084, 0.016, 0.065), 0xc0baa6, [-0.111, 0.172, -0.02], [0, 0.22, 0]),
  );
  return parts;
}

/**
 * The lift sign. Its anchor is in the east wall, so pull the plate and both brackets out over the wall face.
 * "_cut/" in luminous strokes (read from -z, with x increasing to the left).
 */
function signParts(): Part[] {
  const parts: Part[] = [
    part(box(1.42, 0.5, 0.08), FRAME, [0, 1.46, -0.295]),
    part(box(1.34, 0.414, 0.012), SCREEN, [0, 1.46, -0.34]),
    line(PINK, 0, 1.65, -0.351, 1.334, 0.03),
    line(PHOSPHOR, 0.461, 1.342, -0.35, 0.19, 0.033),
    line(PHOSPHOR, -0.234, 1.451, -0.35, 0.034, 0.265),
    line(PHOSPHOR, -0.234, 1.489, -0.351, 0.166, 0.032),
    line(PHOSPHOR, -0.46, 1.463, -0.35, 0.039, 0.302, 0.39),
  ];
  for (const side of [-1, 1]) {
    parts.push(
      part(box(0.065, 0.665, 0.21), STEEL, [side * 0.603, 1.465, -0.164]),
      line(ORANGE, side * 0.603, 1.448, -0.35, 0.028, 0.214),
      line(PHOSPHOR, 0.245, 1.436 + side * 0.077, -0.35, 0.157, 0.032), // C
      line(PHOSPHOR, 0.005 + side * 0.068, 1.436, -0.35, 0.033, 0.186), // U
    );
  }
  parts.push(line(PHOSPHOR, 0.311, 1.439, -0.351, 0.032, 0.177), line(PHOSPHOR, 0.005, 1.359, -0.351, 0.145, 0.032));
  return parts;
}

/** Two industrial consoles in the heart room. The CRT carries a cursor, the wide screen a bank of channels. */
function deskParts(kind: 'terminal' | 'console'): Part[] {
  const crt = kind === 'terminal', w = crt ? 0.68 : 1.02, d = crt ? 0.392 : 0.156;
  const parts: Part[] = [
    part(box(1.17, 0.078, 0.76), FRAME, [0, 0.765, 0]),
    part(box(1.1, 0.115, 0.62), IRON, [0, 0.676, 0]),
    part(box(0.4, 0.126, 0.244), IRON, [0, 0.851, -0.16]),
    part(box(w, 0.506, d), crt ? CRT : FRAME, [0, 1.135, 0.032 - d / 2]),
    part(box(w - 0.068, 0.418, 0.038), IRON, [0, 1.135, 0.042]),
    part(box(w - 0.118, 0.357, 0.014), SCREEN, [0, 1.142, 0.062]),
    part(box(0.938, 0.06, 0.24), IRON, [0, 0.834, 0.205]),
    cable(IRON, 0.026, [-0.17, 1.076, 0.08 - d], [-0.288, 0.934, -0.475], [-0.254, 0.369, -0.365], [-0.429, 0.246, -0.185]),
    cable(0x964629, 0.017, [0.12, 1.076, 0.08 - d], [0.047, 0.834, -0.519], [0.145, 0.629, -0.452], [0.417, 0.53, -0.16]),
  ];
  for (const side of [-1, 1]) {
    const x = side * 0.459;
    parts.push(
      part(box(0.182, 0.632, 0.57), FRAME, [x, 0.318, 0]),
      part(box(0.205, 0.089, 0.618), IRON, [x, 0.048, 0]),
      part(box(0.119, 0.309, 0.017), IRON, [x, 0.34, 0.289]),
      part(box(0.073, 0.023, 0.014), side > 0 ? PHOSPHOR : ORANGE, [x, 0.56, 0.287]),
      line(PHOSPHOR, side * (w / 2 - 0.058), 1.074, 0.029 - d, 0.021, 0.239),
    );
    for (let i = 0; i < 5; i++) parts.push(line(STEEL, x, 0.235 + i * 0.053, 0.299, 0.098, 0.01));
  }
  for (let i = 0; i < 6; i++) parts.push(line(IRON, 0, 1.06 + 0.032 * i, 0.029 - d, w * 0.48, 0.011));
  for (let i = 0; i < 3; i++) {
    parts.push(part(box(0.586, 0.016, 0.048), i % 2 ? 0x7a8385 : STEEL, [-0.104, 0.872, 0.142 + 0.066 * i]));
  }
  if (crt) {
    for (let i = 0; i < 6; i++) {
      const len = [0.24, 0.12, 0.32, 0.195, 0.26, 0.08][i];
      parts.push(line(i === 3 ? STEEL : PHOSPHOR, -0.179 + len / 2, 1.276 - i * 0.044, 0.071, len, 0.011));
    }
    parts.push(line(PHOSPHOR, -0.067, 1.056, 0.071, 0.025, 0.031));
  } else {
    for (let i = 0; i < 20; i++) {
      const h = 0.055 + Math.abs(Math.cos(i * 0.75)) * 0.215;
      parts.push(line(i % 4 ? PHOSPHOR : PINK, -0.38 + i * 0.04, 0.996 + h / 2, 0.071, 0.021, h));
    }
    parts.push(part(box(0.143, 0.042, 0.106), PINK, [0.33, 0.873, 0.209]));
  }
  return parts;
}

const TERMINAL_GLOW: Glow = { size: 0.7, y: 1.14, z: 0.1, color: PHOSPHOR, opacity: 0.27 };
const CONSOLE_GLOW: Glow = { size: 0.94, y: 1.14, z: 0.1, color: PINK, opacity: 0.17 };

/** The lift's looks, by state. */
export const LIFT_LOOKS: Record<LiftKind, Record<string, Look>> = {
  axe: { block: { parts: () => axeParts() }, empty: { parts: () => axeParts(true) } },
  fireCase: {
    'whole.axe': { parts: () => caseParts(true, true) },
    'broken.axe': { parts: () => caseParts(false, true) },
    'whole.empty': { parts: () => caseParts(true, false) },
    'broken.empty': { parts: () => caseParts(false, false) },
  },
  chain: { thin: { parts: () => chainParts(false) }, thick: { parts: () => chainParts(true) } },
  bed: { made: { parts: () => bedParts(false) }, shirt: { parts: () => bedParts(true) }, square: BED_SQUARE }, // square: beta stage 11's bin
  sign: { '*': { parts: signParts } },
  terminal: { '*': { parts: () => deskParts('terminal'), glow: TERMINAL_GLOW } },
  console: { '*': { parts: () => deskParts('console'), glow: CONSOLE_GLOW } },
  follower: { '*': FOLLOWER },
};
