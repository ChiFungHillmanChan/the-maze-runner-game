import * as THREE from 'three';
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
export const LIFT_TRIS = { axe: 200, fireCase: 200, chain: 600, bed: 120, sign: 60, terminal: 120, console: 120, follower: 160 } as const;

const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
const PINK = 0xff5cb4, BLACK = 0x111114;
const BARK = 0x5b4430, ENDGRAIN = 0xb08a5a, HANDLE = 0x7a5530;
const RED = 0xa8231c, GLASS = 0x9fb8c0, STEEL = 0x8a8d90, IRON = 0x3a3c3e;
const LINEN = 0xcfc6b2, FRAME = 0x6e6a64, SHIRT = 0x4b5f7a, PLATE = 0x2e2e30;
const DESK = 0x2b2b2e, CRT = 0x3a3a3e, SCREEN = 0x1b2a22;
const HUSK = [0xa8a49b, 0x9c988e, 0xbab6ac] as const;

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
function axeParts(): Part[] {
  const stump = new THREE.CylinderGeometry(0.28, 0.32, 0.45, 8);
  return [
    part(stump, BARK, [0, 0.225, 0]),
    part(new THREE.CylinderGeometry(0.28, 0.28, 0.02, 8), ENDGRAIN, [0, 0.455, 0]),
    part(box(0.05, 0.75, 0.05), HANDLE, [-0.16, 0.78, 0], [0, 0, 0.55]),
    ...checkerHead([0.06, 0.5, 0], 0.24, 0.14),
  ];
}

/** The kitchen's case on the wall: a red box, its glass whole or gone (shards at its foot), the fire axe in it or not. */
function caseParts(whole: boolean, axe: boolean): Part[] {
  const parts: Part[] = [
    part(box(0.7, 0.04, 0.14), RED, [0, 1.62, 0]), part(box(0.7, 0.04, 0.14), RED, [0, 0.98, 0]),
    part(box(0.04, 0.6, 0.14), RED, [-0.33, 1.3, 0]), part(box(0.04, 0.6, 0.14), RED, [0.33, 1.3, 0]),
    part(box(0.7, 0.68, 0.02), RED, [0, 1.3, -0.07]), // the back
  ];
  if (whole) parts.push(part(box(0.62, 0.6, 0.01), GLASS, [0, 1.3, 0.065]));
  else for (let i = 0; i < 3; i++) parts.push(part(box(0.12, 0.01, 0.08), GLASS, [-0.15 + i * 0.14, 0.005, 0.25 + (i % 2) * 0.08], [0, i * 0.7, 0]));
  if (axe) parts.push(part(box(0.04, 0.5, 0.04), RED, [0, 1.3, 0]), part(box(0.18, 0.1, 0.03), STEEL, [0.06, 1.52, 0]));
  return parts;
}

/** The chain across the car's door, post to post (2.6 m), with a padlock: thin, or the build's thick one. */
function chainParts(thick: boolean): Part[] {
  const links = 9, span = 2.6, r = thick ? 0.07 : 0.045, tube = thick ? 0.022 : 0.012;
  const parts: Part[] = [];
  for (const sx of [-1, 1]) parts.push(part(box(0.1, 0.9, 0.1), IRON, [sx * (span / 2 + 0.05), 0.45, 0]));
  for (let i = 0; i < links; i++) {
    const f = (i + 0.5) / links, x = -span / 2 + f * span, sag = 0.12 * Math.sin(Math.PI * f);
    const link = new THREE.TorusGeometry(r, tube, 4, 6);
    parts.push(part(link, IRON, [x, 0.72 - sag, 0], [0, i % 2 === 0 ? 0 : Math.PI / 2, 0], [1.5, 1, 1]));
  }
  parts.push(part(box(0.12, 0.14, 0.05), STEEL, [0.15, 0.52, 0.03]));
  return parts;
}

/** A bed in `_cut/`: a mattress on the floor under where its sleeper lies, a pillow, a plate on a post at its foot, NPC_10's shirt. */
function bedParts(shirt: boolean): Part[] {
  const parts: Part[] = [
    part(box(1.5, 0.08, 1.2), FRAME, [0, 0.04, 0]),
    part(box(1.4, 0.06, 1.1), LINEN, [0, 0.11, 0]),
    part(box(0.34, 0.08, 0.5), LINEN, [-0.52, 0.18, 0]),
    part(box(0.05, 0.6, 0.05), FRAME, [0.82, 0.3, 0.45]),
    part(box(0.26, 0.14, 0.02), PLATE, [0.82, 0.62, 0.48]),
  ];
  if (shirt) parts.push(part(box(0.4, 0.04, 0.32), SHIRT, [0.1, 0.16, 0.1], [0, 0.3, 0]));
  return parts;
}

/** The sign the lift stops at (`/assets/characters/_cut/`): a grey board on two posts, a pink rule along its top. */
function signParts(): Part[] {
  return [
    part(box(0.06, 1.6, 0.06), FRAME, [-0.55, 0.8, 0]), part(box(0.06, 1.6, 0.06), FRAME, [0.55, 0.8, 0]),
    part(box(1.3, 0.4, 0.04), PLATE, [0, 1.45, 0.04]),
    part(box(1.3, 0.04, 0.045), PINK, [0, 1.63, 0.045]),
  ];
}

/** A desk and a box on it: the terminal's old screen (and its keyboard), or the console's flat panel and its keys. */
function deskParts(kind: 'terminal' | 'console'): Part[] {
  const parts: Part[] = [part(box(1.1, 0.06, 0.6), DESK, [0, 0.75, 0])];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(part(box(0.05, 0.75, 0.05), DESK, [sx * 0.5, 0.375, sz * 0.25]));
  if (kind === 'terminal') {
    parts.push(
      part(box(0.5, 0.42, 0.42), CRT, [0, 1.0, -0.06]),
      part(box(0.4, 0.3, 0.01), SCREEN, [0, 1.02, 0.155]),
      part(box(0.5, 0.03, 0.18), CRT, [0, 0.795, 0.18]),
    );
  } else {
    parts.push(
      part(box(0.8, 0.45, 0.05), CRT, [0, 1.05, -0.2]),
      part(box(0.72, 0.37, 0.01), SCREEN, [0, 1.05, -0.17]),
      part(box(0.9, 0.04, 0.28), CRT, [0, 0.8, 0.1]),
      part(box(0.14, 0.03, 0.08), PINK, [0.3, 0.83, 0.1]),
    );
  }
  return parts;
}

/** A Husk on its feet, following you out of `_cut/`: grey, faceless, a head and a body on two legs. */
function followerParts(): Part[] {
  const [body, limb, pale] = HUSK;
  const ball = (r: number) => new THREE.SphereGeometry(r, 6, 4);
  return [
    part(ball(1), body, [0, 1.15, 0], [0, 0, 0], [0.22, 0.34, 0.16]),
    part(ball(1), pale, [0, 1.62, 0.02], [0, 0, 0], [0.12, 0.14, 0.13]),
    part(box(0.12, 0.8, 0.12), limb, [-0.1, 0.4, 0]), part(box(0.12, 0.8, 0.12), limb, [0.1, 0.4, 0]),
    part(box(0.09, 0.62, 0.09), limb, [-0.27, 1.05, 0.04]), part(box(0.09, 0.62, 0.09), limb, [0.27, 1.05, 0.04]),
  ];
}

const TERMINAL_GLOW: Glow = { size: 0.7, y: 1.02, z: 0.2, color: 0xf1e7cf, opacity: 0.35 };
const CONSOLE_GLOW: Glow = { size: 0.9, y: 1.05, z: -0.12, color: 0xff5cb4, opacity: 0.22 };

/** The lift's looks, by state. */
export const LIFT_LOOKS: Record<LiftKind, Record<string, Look>> = {
  axe: { block: { parts: axeParts } },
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
  follower: { '*': { parts: followerParts } },
};
