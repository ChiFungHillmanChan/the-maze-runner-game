import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config';
import { WALL_FACE } from '../core/grid';
import { hashKey, mulberry32 } from '../core/rng';
import type { PropView } from '../story/beat';
import { CHAIN_AT } from '../story/lift';
import { LiftEffects, type LiftImpact } from './liftEffects';
import { buildFireFx, setFireLit } from './base/fire';
import { PLINTH_FACE } from './base/houses';
import { labGeometry } from './burrow/lab';
import { labGlass, labMetal } from './burrow/materials';
import { propLooks } from './cutscene/propLooks';
import { DEEP_LOOKS } from './deepProps';
import { glowMaterial, mergeParts, part, partsMaterial, type Part } from './props';

// The props only the story puts in the world (spec §7): the stone over Ivo, the cache's slab, the fire trap, the Husk's
// core and its socket, the timber wedged in a gate, Ivo's map tube, the keepsakes (a memory lying in the maze, in one of
// four shapes, with a warm glow; stage 5), stage 6's root walls (grey roots grown over a wall face, or burnt to
// stumps) and the box chained by the Chart House door, and the truck's wheel and battery (stage 9). The story names
// them and their state each frame through
// `apply`; each is built the first time it is shown, from a few merged parts (one draw), and kept. A prop the story
// leaves out is hidden, so with no story props the world is exactly what it was. The shaft and cage (render/shaft)
// and the world beyond the exit (render/beyond) are not drawn here.
//
// A prop's frame: its origin on the floor at the view's (x, z), turned by its yaw about the vertical, +z its front.
// The wall props (the socket) stand with their back on the wall face and +z out into the corridor, as `placeOnWall`
// does; the slab and the timber run across the corridor along +x, so their yaw is the corridor's, and the way
// through is +z. The root walls stand as the socket does, on the face; the box has its back to the Chart House wall.

/** The props drawn from LOOKS: a geometry per look, shared. */
type LookKind = 'stone' | 'slab' | 'trap' | 'core' | 'socket' | 'timber' | 'tube' | 'keepsake' | 'part';
/** And stage 6's two built with the view: the root walls (a geometry per wall and state) and the box (a body and a lid). */
type Kind = LookKind | 'roots' | 'box' | DeepKind;

/**
 * A soft glow laid over a prop: a pair of crossed light planes `size` m across, `y` up, in `color` at `opacity`. With `x`
 * and `z` it stands that far across and forward of the body's origin (the house's window), else on it.
 */
export interface Glow {
  size: number;
  y: number;
  x?: number;
  z?: number;
  color: number;
  opacity: number;
}

/** How one state of one prop looks: its parts, how far up and forward its body sits, its glow, and its light. */
export interface Look {
  parts: () => Part[];
  y?: number;
  z?: number;
  glow?: Glow;
  /** The intensity of the prop's own point light; the light is orange. */
  light?: number;
  /** The base's fire burns on it, trimmed (the lit trap: TRAP_FIRE). */
  fire?: true;
  /** Its body casts no shadow (stage 10's burrow and garden: whole places, with nothing to cast one on). */
  shadow?: false;
}

const STONE = 0x706a60;
const STONE_DARK = 0x58524a;
const STONE_PALE = 0x8a8272;
const LOG = 0x6a4a2e;
const LOG_DARK = 0x4a3422;
const RESIN = 0xc59a3a;
const LOG_EMBER = 0x8a2a14;
const CHAR = 0x1c1814;
const ASH = 0x45403a;
const CORE_COLOR = 0xbfff9a;
/**
 * The core's crystal: its emissive green at 0.3 of its linear level, and its glow 0.9 (H13, the rendered story-core
 * check on the maze look page). A paler crystal at 1.3 went white: the loose core failed C4 at 10 m, and the carried one
 * read white under the lantern, whose warm light adds about as much red as green to a pale crystal.
 */
const CORE_CRYSTAL = new THREE.Color(CORE_COLOR).multiplyScalar(0.3).getHex();
const CORE_EMISSIVE = 0.9;
const FRAME_STONE = 0x5e5850;
const SOCKET_DARK = 0x14110e;
const CARVING = 0x9a8a70;
const BEAM = 0x7a5a3a;
const BEAM_DARK = 0x56402a;
const LEATHER = 0x6b4426;
const LEATHER_DARK = 0x3f2716;
const BUCKLE = 0x9a8250;

/** The trap's light: orange, and how far it reaches. */
const TRAP_LIGHT_COLOR = 0xff8a3a;
const TRAP_LIGHT_RANGE = 10;
const TRAP_LIGHT_Y = 1.0;
/**
 * The lit trap's fire: the base's (base/fire), trimmed to its flames, embers and sparks, so nothing drifts through the
 * maze's walls and no mist stands round the base's trees. Its flames stand a little taller than the campfire's, over a bed
 * spread across the 1.7 m stack, from the top of the stack's logs (TRAP_FIRE_Y). Where there is no bloom (Low, or a device
 * drawn direct) its stacked flame cards wash out to a flat yellow sheet, so they are lowered there to 0.35 of the glow: the
 * husk-burns shots on Low read as separate orange flames round a yellow core at 0.35, and still as a yellow mass at 0.55.
 */
const TRAP_FIRE = { trimmed: true, flameScale: 1.1, bed: 0.85, lowFlameGain: 0.35 } as const;
const TRAP_FIRE_Y = 0.54;
/** Where the core sits: on the floor, held at the chest, and in the socket (up the wall, a little proud of it). */
const CORE_Y = { loose: 0.24, carried: 1.0, socketed: 1.35 } as const;
const CORE_SOCKET_PROUD = 0.14;
const SLAB_W = 2.7;
const SLAB_H = 1.9;
const SLAB_D = 0.3;

const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
const rock = (r: number): THREE.BufferGeometry => new THREE.IcosahedronGeometry(r, 0);
/** A log of length `len` along x (alongZ: along z), centred at (x, y, z). */
const log = (len: number, r: number, color: number, x: number, y: number, z: number, alongZ = false): Part =>
  part(new THREE.CylinderGeometry(r, r, len, 7), color, [x, y, z], alongZ ? [Math.PI / 2, 0, 0] : [0, 0, Math.PI / 2]);

/** `parts` tilted about the x axis by `lean` (the top toward +z), turned about y by `yaw`, and moved by (x, z). */
function moved(parts: Part[], x: number, z: number, yaw: number, lean = 0): Part[] {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, yaw, 0, 'YXZ')), new THREE.Vector3(1, 1, 1),
  );
  for (const p of parts) p.geo.applyMatrix4(m);
  return parts;
}

const stoneParts = (): Part[] => [
  part(rock(0.8), STONE, [0, 0.66, 0], [0.3, 0.6, 0.2], [1.3, 0.8, 1]),
  part(rock(0.45), STONE_DARK, [0.95, 0.43, 0.35], [0.8, 0.1, 0.4]),
  part(rock(0.35), STONE_PALE, [-0.85, 0.34, -0.5], [0.1, 0.9, 0.3]),
  part(rock(0.16), STONE_DARK, [0.4, 0.16, 0.95], [0.5, 0.5, 0.1]),
  part(rock(0.13), STONE, [-0.5, 0.13, 0.8], [0.2, 0.7, 0.9]),
  part(rock(0.11), STONE_PALE, [1.3, 0.11, -0.4], [0.9, 0.2, 0.5]),
];

/** The slab standing across the way, with a groove cut along it and an iron ring to drag it by. */
const slabShut = (): Part[] => [
  part(box(SLAB_W, SLAB_H, SLAB_D), STONE_PALE, [0, SLAB_H / 2, 0]),
  part(box(SLAB_W - 0.3, 0.05, SLAB_D + 0.04), STONE_DARK, [0, SLAB_H * 0.8, 0]),
  part(box(SLAB_W - 0.3, 0.05, SLAB_D + 0.04), STONE_DARK, [0, SLAB_H * 0.25, 0]),
  part(new THREE.TorusGeometry(0.16, 0.03, 5, 12), CHAR, [0, SLAB_H * 0.55, SLAB_D / 2 + 0.03]),
];
/**
 * Dragged aside: standing along the corridor's +x side with its top rear edge resting on that wall, so the way in is
 * clear. It leans about its own width axis, so it stands on its foot and the whole length touches the floor.
 */
const SLAB_LEAN = 0.18;
const slabOpen = (): Part[] =>
  moved(slabShut(), WALL_FACE - (SLAB_D / 2) * Math.cos(SLAB_LEAN) - SLAB_H * Math.sin(SLAB_LEAN), 0, Math.PI / 2, SLAB_LEAN);

/** Six logs cross-stacked, in two shades of wood. */
const trapStack = (light: number, dark: number): Part[] => [
  log(1.7, 0.09, light, 0, 0.09, 0.45), log(1.7, 0.09, dark, 0, 0.09, -0.45),
  log(1.7, 0.09, dark, 0.4, 0.27, 0, true), log(1.7, 0.09, light, -0.4, 0.27, 0, true),
  log(1.5, 0.09, light, 0, 0.45, 0.25), log(1.5, 0.09, dark, 0, 0.45, -0.25),
];
/** The stack round a pot of resin. */
const trapSet = (): Part[] => [...trapStack(LOG, LOG_DARK), part(new THREE.CylinderGeometry(0.2, 0.16, 0.26, 10), RESIN, [0, 0.68, 0])];
/** The same stack burning: the logs gone dark red and black under the fire (TRAP_FIRE), which stands over them. */
const trapLit = (): Part[] => trapStack(LOG_EMBER, CHAR);
/** What is left: low black logs fallen in a heap on a spread of ash. */
const trapBurnt = (): Part[] => [
  part(new THREE.CylinderGeometry(0.95, 1.0, 0.03, 12), ASH, [0, 0.015, 0]),
  log(1.5, 0.08, CHAR, 0.1, 0.09, 0.3), log(1.3, 0.08, CHAR, -0.1, 0.09, -0.4),
  log(1.2, 0.07, CHAR, 0.5, 0.08, 0.1, true), log(0.8, 0.07, CHAR, -0.45, 0.1, -0.1, true),
  log(0.9, 0.07, CHAR, 0, 0.2, 0.05),
];

/** A husk's core: a long green crystal with two small ones against it, built round the origin. */
const coreParts = (): Part[] => [
  part(new THREE.OctahedronGeometry(0.15, 0), CORE_CRYSTAL, [0, 0, 0], [0, 0.4, 0], [0.8, 1.7, 0.8]),
  part(new THREE.OctahedronGeometry(0.07, 0), CORE_CRYSTAL, [0.13, -0.08, 0.04], [0.3, 0, 0.5], [0.8, 1.5, 0.8]),
  part(new THREE.OctahedronGeometry(0.06, 0), CORE_CRYSTAL, [-0.1, -0.1, -0.06], [0, 0, -0.6], [0.8, 1.5, 0.8]),
];

/** The core door's socket: a hexagonal plate on the wall with a hexagonal hollow in it, claws round the hollow, and notches. */
const socketParts = (): Part[] => {
  const hex = (r: number, d: number): THREE.BufferGeometry => new THREE.CylinderGeometry(r, r, d, 6).rotateX(Math.PI / 2);
  const parts: Part[] = [
    part(hex(0.66, 0.1), FRAME_STONE, [0, CORE_Y.socketed, 0.05]),
    part(hex(0.4, 0.06), SOCKET_DARK, [0, CORE_Y.socketed, 0.1]),
  ];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    parts.push(part(box(0.06, 0.2, 0.05), CARVING, [Math.cos(a) * 0.52, CORE_Y.socketed + Math.sin(a) * 0.52, 0.12], [0, 0, a - Math.PI / 2]));
  }
  for (const a of [Math.PI / 2, (Math.PI * 7) / 6, (Math.PI * 11) / 6]) {
    parts.push(part(box(0.07, 0.24, 0.08), FRAME_STONE, [Math.cos(a) * 0.4, CORE_Y.socketed + Math.sin(a) * 0.4, 0.16], [0, 0, a - Math.PI / 2]));
  }
  return parts;
};

/** Two beams jammed across the way, a brace wedged between them, and the chips knocked off where they went in. */
const timberParts = (): Part[] => {
  const half = (CONFIG.CELL - CONFIG.WALL_T) / 2 + 0.15; // driven a little into the walls on either side
  const len = half * 2;
  return [
    part(box(len, 0.28, 0.28), BEAM, [0, 0.95, 0.05]),
    part(box(len, 0.28, 0.28), BEAM_DARK, [0, 1.65, -0.05]),
    part(box(0.22, 0.85, 0.22), BEAM, [0.4, 1.3, 0], [0, 0, 0.3]),
    part(box(0.3, 0.1, 0.2), BEAM_DARK, [half - 0.25, 0.88, 0.2]),
    part(box(0.3, 0.1, 0.2), BEAM_DARK, [-half + 0.25, 1.72, 0.2]),
  ];
};

/** Ivo's map tube: a leather cylinder 0.6 m long and 0.07 m in radius, lying on its side along x, capped and banded, its strap loose beside it. */
const TUBE_LEN = 0.6;
const TUBE_R = 0.07;
const tubeParts = (): Part[] => {
  const along: [number, number, number] = [0, 0, Math.PI / 2];
  const ring = (x: number, r: number, w: number, color: number): Part =>
    part(new THREE.CylinderGeometry(r, r, w, 12), color, [x, TUBE_R, 0], along);
  return [
    ring(0, TUBE_R, TUBE_LEN, LEATHER),
    ring(TUBE_LEN / 2 - 0.02, TUBE_R + 0.008, 0.05, LEATHER_DARK),
    ring(-TUBE_LEN / 2 + 0.02, TUBE_R + 0.008, 0.05, LEATHER_DARK),
    ring(0.16, TUBE_R + 0.004, 0.03, LEATHER_DARK),
    ring(-0.16, TUBE_R + 0.004, 0.03, LEATHER_DARK),
    // The strap, fallen in a loose arc on the floor beside it, with its buckle.
    part(box(0.34, 0.008, 0.03), LEATHER_DARK, [0, 0.004, TUBE_R + 0.09]),
    part(box(0.16, 0.008, 0.03), LEATHER_DARK, [0.24, 0.004, TUBE_R + 0.05], [0, 0.5, 0]),
    part(box(0.16, 0.008, 0.03), LEATHER_DARK, [-0.24, 0.004, TUBE_R + 0.05], [0, -0.5, 0]),
    part(box(0.035, 0.012, 0.04), BUCKLE, [0.08, 0.008, TUBE_R + 0.09]),
  ];
};

/**
 * A keepsake: one person's memory lying in the maze (stage 5's fragments), in one of four shapes, each built round the
 * origin on the floor. Not twenty models: the prompt's text names the thing. Their own colours on the plain material, as
 * the tube's; all four share one glow, warm and low, so a memory reads at night without a light of its own.
 */
const KEEPSAKE_GLOW: Glow = { size: 0.9, y: 0.3, color: 0xffd98a, opacity: 0.45 };
const BRASS = 0xb08d3a;
const CLOTH = 0x5e5446;
const ROD = 0x8a7a5e;
const GRIP = 0x2e2620;
const BOARD = 0x8a3a2a;
const CANVAS = 0x7a6a4a;
/** Small: a brass lump 0.16 × 0.1 × 0.12 m on a folded cloth 0.36 × 0.02 × 0.3 m. */
const keepsakeSmall = (): Part[] => [
  part(box(0.36, 0.02, 0.3), CLOTH, [0, 0.01, 0], [0, 0.2, 0]),
  part(new THREE.IcosahedronGeometry(0.5, 1), BRASS, [0, 0.02 + 0.05, 0], [0, 0.4, 0], [0.16, 0.1, 0.12]),
];
/** Long: a rod 0.8 m long and 0.03 m in radius, lying along x, with a darker grip over its last 0.22 m; the grip rests on the floor. */
const KEEPSAKE_ROD = 0.8;
const KEEPSAKE_ROD_R = 0.03;
const KEEPSAKE_GRIP_R = 0.036;
const keepsakeLong = (): Part[] => [
  log(KEEPSAKE_ROD, KEEPSAKE_ROD_R, ROD, 0, KEEPSAKE_GRIP_R, 0),
  log(0.22, KEEPSAKE_GRIP_R, GRIP, KEEPSAKE_ROD / 2 - 0.11, KEEPSAKE_GRIP_R, 0),
];
/** Flat: a board 0.6 × 0.03 × 0.4 m, red-brown, lying flat. */
const keepsakeFlat = (): Part[] => [part(box(0.6, 0.03, 0.4), BOARD, [0, 0.015, 0])];
/** Bulky: a canvas box 0.38 × 0.28 × 0.26 m, with a strap over it from front to back, and its buckle. */
const keepsakeBulky = (): Part[] => [
  part(box(0.38, 0.28, 0.26), CANVAS, [0, 0.14, 0]),
  part(box(0.05, 0.012, 0.28), LEATHER_DARK, [0.08, 0.286, 0]),
  part(box(0.05, 0.28, 0.012), LEATHER_DARK, [0.08, 0.14, 0.136]),
  part(box(0.05, 0.28, 0.012), LEATHER_DARK, [0.08, 0.14, -0.136]),
  part(box(0.06, 0.04, 0.016), BUCKLE, [0.08, 0.2, 0.142]),
];

/**
 * The truck's two parts (stage 9), each lying in the maze where the fix mission sends you, with a keepsake's warm glow
 * so it reads at night. Their own colours on the plain material, as the keepsakes.
 */
const TYRE = 0x2b2926;
const RIM = 0x6a6058;
const HUB = 0x1e1c1a;
const CASE = 0x2a2a2c;
const LEAD = 0x9a9488;
const ROPE = 0xa08a5a;
/** A wheel lying flat: a tyre 0.42 m in radius and 0.24 m wide, its rim, and a dark hub. */
const PART_WHEEL_R = 0.42;
const PART_WHEEL_W = 0.24;
const partWheel = (): Part[] => [
  part(new THREE.CylinderGeometry(PART_WHEEL_R, PART_WHEEL_R, PART_WHEEL_W, 14), TYRE, [0, PART_WHEEL_W / 2, 0]),
  part(new THREE.CylinderGeometry(0.27, 0.27, PART_WHEEL_W + 0.01, 12), RIM, [0, (PART_WHEEL_W + 0.01) / 2, 0]),
  part(new THREE.CylinderGeometry(0.11, 0.11, PART_WHEEL_W + 0.03, 8), HUB, [0, (PART_WHEEL_W + 0.03) / 2, 0]),
];
/** A battery: a dark box 0.34 × 0.22 × 0.2 m, two terminals on top, and a rope handle arched across it. */
const partBattery = (): Part[] => [
  part(box(0.34, 0.22, 0.2), CASE, [0, 0.11, 0]),
  part(new THREE.CylinderGeometry(0.022, 0.026, 0.04, 6), LEAD, [0.11, 0.24, 0]),
  part(new THREE.CylinderGeometry(0.022, 0.026, 0.04, 6), LEAD, [-0.11, 0.24, 0]),
  part(new THREE.TorusGeometry(0.075, 0.012, 4, 8, Math.PI), ROPE, [0, 0.22, 0], [0, Math.PI / 2, 0]),
];

// ---- stage 6: the root walls and the box ----

/**
 * The four root walls' keys (story/rootWalls: the right one over the sealed door, then the three decoys). Their strands
 * are built with the view; a key not among them is built the first time it is shown.
 */
const ROOT_KEYS = ['root.0', 'root.1', 'root.2', 'root.3'] as const;
type RootState = 'grown' | 'burnt';
const isRootState = (s: string): s is RootState => s === 'grown' || s === 'burnt';
/**
 * A wall's roots, over a patch of the face 3 m along it and 5 m up, from the floor: a wall of them (BG-9; twelve thin
 * strands read as reeds with gaps to walk through). Twelve trunks stand shoulder to shoulder and close the patch to
 * over your head, and six thinner strands lean across them.
 */
const ROOT_TRUNKS = 12;
const ROOT_LEANERS = 6;
const ROOT_PATCH = { w: 3, h: 5 } as const;
/** A strand's width at its foot: a trunk's (twelve of them are wider than the patch) and a leaner's. */
const TRUNK_WIDE = [0.3, 0.4] as const;
const LEANER_WIDE = [0.08, 0.16] as const;
/** A trunk keeps near its place: its tip this far along the face from its foot at most, and its sway; a leaner goes where it likes. */
const TRUNK_LEAN = 0.35;
const TRUNK_SWAY = [0.04, 0.1] as const;
/** A strand holds its width low down and narrows to this share of it at its tip, faster the higher it is. */
const ROOT_TIP = 0.15;
/** Its section: a triangle, its base on the face and its ridge out into the corridor, this deep for its width. */
const ROOT_DEEP = 0.42;
/** A leaner rides this far off the face at its foot, over the trunks, and half that at its tip. */
const LEANER_OFF = 0.15;
/**
 * Segments along a strand, and the points round it: its ridge and its base's two corners. Its two faces toward the
 * corridor are drawn and its base, against the stone, is not: 20 triangles a strand, 360 a wall, as twelve whole
 * tubes were.
 */
const ROOT_SEGMENTS = 5;
const ROOT_RING = 3;
/** Burnt, each strand is cut to its lowest 0.6 m at most, in two segments, charcoal, over a patch of soot on the face. */
export const ROOT_STUB = 0.6;
const ROOT_STUB_SEGMENTS = 2;
/** A stump's cut end is drawn in to this share of its width: burnt down to a point, not sawn off. */
const ROOT_STUB_END = 0.3;
/** The lowest a stump is burnt to, as a share of ROOT_STUB: they stand ragged, each at its own height (its strand's phase). */
const ROOT_STUB_LEAST = 0.5;
const ROOT_GREYS = [0xbab6ac, 0xa8a49b, 0xc9c5b9, 0x9c988e] as const;
const ROOT_CHARS = [0x1c1814, 0x2b2521] as const;
/**
 * The soot a burnt wall keeps (BG-5): a stain on the stone, not a hole in it. A warm dark grey, off black (0x221e1b on
 * the opaque material read as a black, hard-edged ten-sided hole in the lantern's light); thickest at its heart, nearly
 * as thick out to a body ring SOOT_BODY of the way to its outline, and thinned to nothing on the outline, by each
 * vertex's alpha. So the burnt wall wears the plain material's blended twin (sootMaterial), in its one draw.
 */
const SOOT = 0x403932;
const SOOT_SIDES = 14;
const SOOT_HEART = 0.85;
const SOOT_BODY = 0.55;
const SOOT_BODY_ALPHA = 0.7;
/** How far the soot stands off the face, so it never fights the wall's own surface. */
const SOOT_PROUD = 0.02;

/** One strand: its foot and tip along the face, how high it climbs, its foot's width, its sway, and how far off the face it rides. */
interface Strand {
  x0: number;
  x1: number;
  h: number;
  w: number;
  sway: number;
  phase: number;
  off: number;
}

const between = (band: readonly [number, number], f: number): number => band[0] + (band[1] - band[0]) * f;

/** The strands of the wall `key`: the same eighteen for the same key, every time (seeded by the key). The trunks first, then the leaners. */
function strandsOf(key: string): Strand[] {
  const rnd = mulberry32(hashKey('roots', key));
  const half = ROOT_PATCH.w / 2;
  const keep = (x: number, w: number): number => Math.min(half - w / 2, Math.max(w / 2 - half, x)); // all of it on the patch
  const trunks = Array.from({ length: ROOT_TRUNKS }, (_, i): Strand => {
    const w = between(TRUNK_WIDE, rnd());
    const x0 = keep(-half + ((i + 0.5) * ROOT_PATCH.w) / ROOT_TRUNKS + (rnd() - 0.5) * 0.06, w); // feet side by side along the face
    const x1 = keep(x0 + (rnd() - 0.5) * TRUNK_LEAN, w);
    const h = i === 0 ? ROOT_PATCH.h : ROOT_PATCH.h * (0.8 + 0.2 * rnd()); // the tallest reaches the patch's top
    return { x0, x1, h, w, sway: between(TRUNK_SWAY, rnd()), phase: rnd() * Math.PI * 2, off: 0 };
  });
  const leaners = Array.from({ length: ROOT_LEANERS }, (_, i): Strand => {
    const w = between(LEANER_WIDE, rnd());
    const x0 = keep(-half + ((i + 0.5) * ROOT_PATCH.w) / ROOT_LEANERS + (rnd() - 0.5) * 0.4, w);
    const x1 = keep(x0 + (rnd() < 0.5 ? -1 : 1) * (0.7 + 0.8 * rnd()), w); // across the trunks, one way or the other
    return { x0, x1, h: ROOT_PATCH.h * (0.55 + 0.4 * rnd()), w, sway: 0.06 + 0.14 * rnd(), phase: rnd() * Math.PI * 2, off: LEANER_OFF };
  });
  return [...trunks, ...leaners];
}

/** The strand's width at `t`: its foot's low down, narrowing to ROOT_TIP of it at its tip. */
const strandWidth = (s: Strand, t: number): number => s.w * (1 - (1 - ROOT_TIP) * t * t * t);

/** The middle of the strand's base at `t` (0 its foot, just under the floor; 1 its tip): rising steadily, swaying along the face, bowed a little off it. */
function strandAt(s: Strand, t: number, out: THREE.Vector3): THREE.Vector3 {
  const reach = ROOT_PATCH.w / 2 - strandWidth(s, t) / 2, e = t * t * (3 - 2 * t);
  const x = s.x0 + (s.x1 - s.x0) * e + s.sway * Math.sin(s.phase + t * Math.PI * 2) * t;
  return out.set(Math.min(reach, Math.max(-reach, x)), -0.02 + (s.h + 0.02) * t, 0.01 + s.off * (1 - t / 2) + 0.03 * Math.sin(Math.PI * t));
}

/** How high the strand's stump stands, burnt: ROOT_STUB at most, and its own share of it. */
const stubHeight = (s: Strand): number => ROOT_STUB * (ROOT_STUB_LEAST + (1 - ROOT_STUB_LEAST) * (s.phase / (Math.PI * 2)));

/** The `t` at which the strand reaches `y` (it rises steadily). */
const strandTAt = (s: Strand, y: number): number => Math.min(1, (y + 0.02) / (s.h + 0.02));

/**
 * The strand from its foot to `t1`, in `segments`: a tapered ridge, its base on the face and its two faces out into
 * the corridor, their normals out from it. `end` narrows it again toward `t1` (1 leaves it as it is): a burnt stump's
 * cut end, drawn in to a third, where a whole strand has its own tip.
 */
function strandGeometry(s: Strand, t1: number, segments: number, end = 1): THREE.BufferGeometry {
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  const c = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const tan = new THREE.Vector3(), side = new THREE.Vector3(), out = new THREE.Vector3(), n = new THREE.Vector3();
  const face = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i <= segments; i++) {
    const f = i / segments, t = t1 * f, dt = t1 / segments / 2;
    strandAt(s, t, c);
    tan.subVectors(strandAt(s, Math.min(1, t + dt), a), strandAt(s, Math.max(0, t - dt), b)).normalize();
    side.crossVectors(face, tan).normalize(); // along the face, square to the strand
    out.crossVectors(tan, side).normalize(); // off the face, square to the strand
    const w = strandWidth(s, t) * (1 - (1 - end) * f * f), deep = w * ROOT_DEEP;
    // The ridge, then the base's two corners. A corner's normal leans out along the face, as a round root's side would.
    const ring: readonly (readonly [number, number])[] = [[deep, 0], [0, w / 2], [0, -w / 2]];
    for (const [o, along] of ring) {
      pos.push(c.x + out.x * o + side.x * along, c.y + out.y * o + side.y * along, c.z + out.z * o + side.z * along);
      n.copy(out).multiplyScalar(along === 0 ? 1 : 0.35).addScaledVector(side, Math.sign(along)).normalize();
      nrm.push(n.x, n.y, n.z);
    }
  }
  for (let i = 0; i < segments; i++) {
    for (const k of [0, 2]) { // from the ridge to a corner and from the other corner to the ridge; not the base between the corners
      const p = i * ROOT_RING + k, q = i * ROOT_RING + ((k + 1) % ROOT_RING);
      idx.push(p, q + ROOT_RING, q, p, p + ROOT_RING, q + ROOT_RING); // wound to face out, as its normals do
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

/**
 * The soot's patch on the face over the stumps, seeded by the key: a heart, a body ring and a ragged outline of
 * SOOT_SIDES, each vertex with its colour and its alpha (position, normal, RGBA colour; non-indexed, wound to face the corridor).
 */
function sootGeometry(key: string): THREE.BufferGeometry {
  const rnd = mulberry32(hashKey('soot', key));
  const cy = 1.5, c = new THREE.Color(SOOT);
  const ring = (share: number, a: number, f: number): [number, number] =>
    [Math.cos(a) * 1.45 * f * share, Math.max(0.05, cy + Math.sin(a) * 1.35 * f * share)];
  const body: [number, number][] = [], outline: [number, number][] = [];
  for (let k = 0; k < SOOT_SIDES; k++) {
    const a = (k / SOOT_SIDES) * Math.PI * 2, f = 0.75 + 0.35 * rnd();
    body.push(ring(SOOT_BODY, a, f));
    outline.push(ring(1, a, f));
  }
  const pos: number[] = [], col: number[] = [];
  const put = (p: readonly [number, number], alpha: number): void => {
    pos.push(p[0], p[1], SOOT_PROUD);
    col.push(c.r, c.g, c.b, alpha);
  };
  const heart: [number, number] = [0, cy];
  for (let k = 0; k < SOOT_SIDES; k++) {
    const n = (k + 1) % SOOT_SIDES; // counter-clockwise from the corridor
    put(heart, SOOT_HEART); put(body[k], SOOT_BODY_ALPHA); put(body[n], SOOT_BODY_ALPHA);
    put(body[k], SOOT_BODY_ALPHA); put(outline[k], 0); put(outline[n], 0);
    put(body[k], SOOT_BODY_ALPHA); put(outline[n], 0); put(body[n], SOOT_BODY_ALPHA);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array<number>(pos.length).fill(0).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  return g;
}

/** A grown root wall: its strands grey-white and whole. One geometry, one draw. */
function rootsParts(key: string): Part[] {
  return strandsOf(key).map((s, i) => ({ geo: strandGeometry(s, 1, ROOT_SEGMENTS), color: ROOT_GREYS[i % ROOT_GREYS.length] }));
}

/** A burnt root wall: its strands cut to stumps, charcoal and whole (alpha 1), over the soot. One geometry, one draw, RGBA colours. */
function burntGeometry(key: string): THREE.BufferGeometry {
  const stumps = mergeParts(strandsOf(key).map((s, i) => ({ geo: strandGeometry(s, strandTAt(s, stubHeight(s)), ROOT_STUB_SEGMENTS, ROOT_STUB_END), color: ROOT_CHARS[i % ROOT_CHARS.length] })));
  const rgb = stumps.getAttribute('color'), rgba = new Float32Array(rgb.count * 4);
  for (let i = 0; i < rgb.count; i++) rgba.set([rgb.getX(i), rgb.getY(i), rgb.getZ(i), 1], i * 4);
  stumps.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
  const soot = sootGeometry(key), merged = mergeGeometries([soot, stumps]); // the soot first: drawn under the stumps
  if (!merged) throw new Error('burntGeometry: the soot and the stumps do not share attributes');
  soot.dispose();
  stumps.dispose();
  return merged;
}

/** The burnt wall's material: the plain one's twin (partsMaterial), blended by its vertices' alpha, both faces in one pass. */
function sootMaterial(): THREE.MeshStandardMaterial {
  const m = partsMaterial();
  m.transparent = true;
  m.forceSinglePass = true;
  return m;
}

/** One triangle with a burnt wall's layout (position, normal, RGBA colour), for the warm to build the soot's program from. */
function sootTwinGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0.001, 0, 0, 0, 0.001, 0]), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12).fill(1), 4));
  return g;
}

/**
 * The box (stage 6): a strongbox 0.8 m along the wall, 0.5 m high and 0.5 m deep, dark timber banded in iron, a brass
 * lock plate on its front, chained by its back to a staple in the Chart House wall, whose footprint's edge is 0.45 m
 * behind its centre (story/box's BOX_OUT). Its lid (the top 0.12 m) is its own mesh, hinged on its back top edge, turned
 * back 100 degrees when open.
 */
const BOX = { w: 0.8, h: 0.5, d: 0.5, lid: 0.12 } as const;
const BOX_BODY_H = BOX.h - BOX.lid;
/** The lid open: turned back about its hinge by 100 degrees. */
export const BOX_LID_OPEN = (100 * Math.PI) / 180;
const BOX_WOOD = 0x4a3424;
const BOX_IRON = 0x2e2b28;
const BOX_BRASS = 0x9a8250;
const BOX_WALL = 0.45;
/** What the staple is fixed to: the face of the house's stone plinth, this far behind the box's centre (the plate is on it, 0.3 m up). */
const BOX_STONE = BOX_WALL - PLINTH_FACE;
/**
 * The staple's plate: 0.04 m thick, its face 0.03 m in front of the stone's and its back let into the stone, so no face
 * of it lies in the stone's plane (it would shimmer) and no gap shows behind it.
 */
const STAPLE = { t: 0.04, proud: 0.03 } as const;
const boxBodyParts = (): Part[] => {
  const parts: Part[] = [
    part(box(BOX.w, BOX_BODY_H, BOX.d), BOX_WOOD, [0, BOX_BODY_H / 2, 0]),
    part(box(BOX.w + 0.02, 0.06, BOX.d + 0.02), BOX_IRON, [0, BOX_BODY_H * 0.45, 0]), // the band
    part(box(0.14, 0.14, 0.02), BOX_BRASS, [0, BOX_BODY_H - 0.09, BOX.d / 2 + 0.01]), // the lock plate
    part(box(0.1, 0.1, STAPLE.t), BOX_IRON, [0, 0.3, -BOX_STONE + STAPLE.proud - STAPLE.t / 2]), // the staple's plate on the stone
  ];
  // The chain: three links from the box's back to the plate's face, each long along the way and turned square to the
  // last (a torus rings the z axis: stretched along x, then turned so x runs along z, standing, or lying for every
  // other). The last link's far end is inside the plate: it never reaches the stone past it.
  const from = -BOX.d / 2, to = -BOX_STONE + STAPLE.proud;
  for (let i = 0; i < 3; i++) {
    const z = from + ((i + 0.5) / 3) * (to - from), y = 0.22 + ((i + 0.5) / 3) * 0.08;
    const rot: [number, number, number] = i % 2 ? [Math.PI / 2, 0, Math.PI / 2] : [0, Math.PI / 2, 0];
    parts.push(part(new THREE.TorusGeometry(0.035, 0.01, 3, 6), BOX_IRON, [0, y, z], rot, [1.4, 1, 1]));
  }
  return parts;
};
/** The lid, built about its hinge (the body's back top edge): forward along +z, up along +y. */
const boxLidParts = (): Part[] => [
  part(box(BOX.w, BOX.lid, BOX.d), BOX_WOOD, [0, BOX.lid / 2, BOX.d / 2]),
  part(box(0.06, BOX.lid + 0.02, BOX.d + 0.02), BOX_IRON, [-0.25, BOX.lid / 2, BOX.d / 2]), // two straps over it
  part(box(0.06, BOX.lid + 0.02, BOX.d + 0.02), BOX_IRON, [0.25, BOX.lid / 2, BOX.d / 2]),
  part(box(0.08, 0.1, 0.02), BOX_IRON, [0, 0, BOX.d + 0.025]), // the hasp, down over the lock plate
];

/** Every look, by prop and state. A `*` serves any state the story names that has no look of its own; a prop with none shows nothing in an unknown state. */
const LOOKS: Record<LookKind, Record<string, Look>> = {
  stone: { '*': { parts: stoneParts } },
  slab: { shut: { parts: slabShut }, open: { parts: slabOpen } },
  trap: {
    set: { parts: trapSet },
    lit: { parts: trapLit, glow: { size: 2.4, y: 0.8, color: 0xff9a3a, opacity: 0.8 }, light: 6, fire: true },
    burnt: { parts: trapBurnt },
  },
  core: {
    loose: { parts: coreParts, y: CORE_Y.loose, glow: { size: 1.1, y: 0, color: CORE_COLOR, opacity: 0.5 } },
    carried: { parts: coreParts, y: CORE_Y.carried, glow: { size: 1.4, y: 0, color: CORE_COLOR, opacity: 0.7 } },
    socketed: { parts: coreParts, y: CORE_Y.socketed, z: CORE_SOCKET_PROUD, glow: { size: 1.6, y: 0, color: CORE_COLOR, opacity: 0.8 } },
  },
  socket: { '*': { parts: socketParts } },
  timber: { '*': { parts: timberParts } },
  tube: { lying: { parts: tubeParts } },
  keepsake: {
    small: { parts: keepsakeSmall, glow: KEEPSAKE_GLOW },
    long: { parts: keepsakeLong, glow: KEEPSAKE_GLOW },
    flat: { parts: keepsakeFlat, glow: KEEPSAKE_GLOW },
    bulky: { parts: keepsakeBulky, glow: KEEPSAKE_GLOW },
  },
  part: {
    wheel: { parts: partWheel, glow: KEEPSAKE_GLOW },
    battery: { parts: partBattery, glow: KEEPSAKE_GLOW },
  },
};

const isLookKind = (id: string): id is LookKind => Object.hasOwn(LOOKS, id);

// ---- stage 10: the deep props ----

/**
 * Stage 10's six deep props (render/deepProps): the burrow's cave, a sleeper, the heart, the maker's house, the garden
 * from above and the sap root. Looks as LOOKS' own are, shown by `showDeep`: a geometry per look, built the first time it
 * is shown, in its own colours on the plain material, with a glow at most and never a light.
 */
type DeepKind = keyof typeof DEEP_LOOKS;
const LAB_PROPS = new Set<DeepKind>(['burrow', 'bed', 'sleeper', 'terminal', 'console', 'sign', 'follower']);
const isDeepKind = (id: string): id is DeepKind => Object.hasOwn(DEEP_LOOKS, id);

/** Two light planes crossed at right angles, so a glow reads from any side without turning to the camera. */
function crossedPlanes(): THREE.BufferGeometry {
  const a = new THREE.PlaneGeometry(1, 1);
  const b = new THREE.PlaneGeometry(1, 1).rotateY(Math.PI / 2);
  const merged = new THREE.BufferGeometry();
  const pos = new Float32Array([...a.getAttribute('position').array, ...b.getAttribute('position').array]);
  const uv = new Float32Array([...a.getAttribute('uv').array, ...b.getAttribute('uv').array]);
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.setIndex([...Array.from(a.getIndex()!.array), ...Array.from(b.getIndex()!.array).map((i) => i + 4)]);
  a.dispose();
  b.dispose();
  return merged;
}

/** One prop's meshes: kept for good once built, its body's geometry swapped per state. The box alone has a lid. */
interface Entry {
  group: THREE.Group;
  body: THREE.Mesh;
  glow: THREE.Mesh | null;
  lid: THREE.Mesh | null;
}

/**
 * Draws the story's props, a mesh or two each, in `scene`. A prop is one entry per PropView.key, or per id when it has
 * no key: the final run's four beams are four timbers at once (P4-X35).
 */
export class StoryPropsView {
  private readonly entries = new Map<string, Entry>();
  private readonly shown = new Set<string>();
  /** One geometry per look, built the first time that look is shown, and shared by every entry that shows it. */
  private readonly geometries = new Map<Look, THREE.BufferGeometry>();
  /** The empty geometry an entry starts on, before its first look. */
  private readonly blank = new THREE.BufferGeometry();
  /**
   * The trap's light: made with the view, kept visible and at intensity 0 when nothing burns. three.js skips invisible
   * lights, so a light that came and went would change the light count, and every lit material would recompile.
   */
  private readonly burnLight = new THREE.PointLight(TRAP_LIGHT_COLOR, 0, TRAP_LIGHT_RANGE, 2);
  private readonly plain = partsMaterial();
  private readonly liftFx: LiftEffects;
  private heldChain: PropView | null = null;
  private holdingGlass = false;
  private cabinet: PropView | null = null;
  // Tiny hidden meshes warm both materials at startup. Only the first descent builds the lab.
  private readonly fixtures = new THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>(new THREE.BoxGeometry(), labMetal());
  private readonly glazing = new THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>(new THREE.PlaneGeometry(), labGlass());
  /**
   * Look C's materials for the props' bodies (graphics' cutscene/propLooks: the maze's dressed stone, the base's
   * timber, the yard's bark), and their hidden twins, in the scene from construction so the run's compile and both
   * warms build every program a prop will wear. The core and the lit trap keep their own (`body` is null for them).
   */
  private readonly looks = propLooks();
  /**
   * Made as partsMaterial is (smooth, DoubleSide), so it keys the program the props shown from the start already built:
   * the core is first drawn mid-scene (the burn's drop), past the run's compile. Its crystals carry face normals, so
   * they stay faceted. Roughness and the emissive are uniforms.
   */
  private readonly coreMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.35, emissive: CORE_COLOR, emissiveIntensity: CORE_EMISSIVE, side: THREE.DoubleSide,
  });
  private readonly glowPlanes = crossedPlanes();
  /** One material per glow in LOOKS, all made with the view, so setGlow never makes one mid-scene. */
  private readonly glowMaterials = new Map<Glow, THREE.MeshBasicMaterial>();
  /**
   * A hidden twin on the glow planes for each glow material, in the scene from construction: the core's glow first
   * shows at a beat (the core door's socket), past the run's compile, and its program linked there (W-C1's
   * story-programs). With its twin in, the run's compile and the main warm build it at the start.
   */
  private readonly glowWarm = new THREE.Group();
  /**
   * The lit trap's fire, made once with the view at its own origin and moved to the trap (its shaders place each sprite
   * through the group's matrix). In the scene from construction as its own root, so the scene tells it the graphics values
   * and the sky as it joins (gfx/aware's contract) and the run's compile and the main warm reach its materials; hidden and
   * dark until the trap is lit. Its programs are the base fire's, compiled already. burnLight stays its light.
   */
  private readonly fire = buildFireFx({ fire: { x: 0, y: TRAP_FIRE_Y, z: 0 }, chimneys: [] }, undefined, TRAP_FIRE);
  private fireOn = false;
  /**
   * The root walls' geometries, by key and then state: the four walls' built with the view (stage 6), so a burn shows no
   * build mid-scene. They wear `plain`, as the box does: a program the props shown from the start already built.
   */
  private readonly roots = new Map<string, Record<RootState, THREE.BufferGeometry>>();
  /**
   * A burnt wall's material (sootMaterial), and its hidden twin: in the scene from the first compile, so the program
   * is built with the run's and a burn compiles nothing.
   */
  private readonly soot = sootMaterial();
  private readonly sootWarm = new THREE.Mesh(sootTwinGeometry(), this.soot);
  /** The box's body and lid, built with the view. */
  private readonly boxBody = mergeParts(boxBodyParts());
  private readonly boxLid = mergeParts(boxLidParts());

  constructor(private readonly scene: THREE.Scene) {
    this.liftFx = new LiftEffects(scene, this.plain);
    this.fixtures.name = 'labFixtures';
    this.glazing.name = 'labGlazing';
    this.fixtures.visible = this.glazing.visible = false;
    scene.add(this.fixtures, this.glazing);
    for (const key of ROOT_KEYS) this.rootGeometry(key, 'grown');
    this.burnLight.name = 'storyLight';
    scene.add(this.burnLight);
    scene.add(this.looks.warm);
    this.sootWarm.name = 'storySootWarm';
    this.sootWarm.visible = false;
    scene.add(this.sootWarm);
    this.glowWarm.name = 'storyGlowWarm';
    for (const looks of [...Object.values(LOOKS), ...Object.values(DEEP_LOOKS)]) {
      for (const look of Object.values(looks)) {
        if (!look.glow || this.glowMaterials.has(look.glow)) continue;
        const mat = glowMaterial(look.glow.color, look.glow.opacity);
        this.glowMaterials.set(look.glow, mat);
        const twin = new THREE.Mesh(this.glowPlanes, mat);
        twin.visible = false;
        this.glowWarm.add(twin);
      }
    }
    scene.add(this.glowWarm);
    this.fire.name = 'storyTrapFire';
    this.fire.visible = false;
    setFireLit(this.fire, 0);
    scene.add(this.fire);
  }

  /** The story commits on Use. Keep only the old appearance through the short wind-up. */
  holdLift(action: 'release' | 'glass', thick: boolean): void {
    this.heldChain = action === 'release' ? { id: 'chain', state: thick ? 'thick' : 'thin', ...CHAIN_AT, yaw: 0 } : null;
    this.holdingGlass = action === 'glass';
    if (this.heldChain) this.showDeep(this.heldChain);
    if (this.cabinet) this.showCabinet(this.cabinet);
  }

  private showCabinet(p: PropView): void {
    this.showDeep(this.holdingGlass ? { ...p, state: p.state.endsWith('empty') ? 'whole.empty' : 'whole.axe' } : p);
  }

  liftImpact(action: LiftImpact, thick: boolean, reduced: boolean): void {
    this.heldChain = null;
    this.holdingGlass = false;
    if (action === 'release') this.shown.delete('chain');
    if (this.cabinet) this.showDeep(this.cabinet);
    this.liftFx.impact(action, thick, reduced, this.entries.get('fireCase')?.group);
    this.syncLift();
  }

  updateLift(dt: number): void {
    if (dt > 0) this.liftFx.step(dt);
    this.syncLift();
  }

  private syncLift(): void {
    this.liftFx.sync(this.entries.get('chain')?.group, this.shown.has('chain'), this.cabinet !== null);
  }

  /**
   * Shows exactly `props` (a prop the story names more than once, by its key or else its id, shows its last), and hides
   * every other story prop.
   */
  apply(props: readonly PropView[]): void {
    this.shown.clear();
    this.cabinet = null;
    let burn = 0;
    let fireAt: PropView | null = null;
    for (const p of props) {
      if (p.id === 'roots' || p.id === 'box') {
        this.showBuilt(p);
        continue;
      }
      if (p.id === 'fireCase') {
        this.cabinet = p;
        this.showCabinet(p);
        continue;
      }
      if (isDeepKind(p.id)) {
        this.showDeep(p);
        continue;
      }
      if (!isLookKind(p.id)) continue; // the shaft, cage and beyond are drawn elsewhere
      const looks = LOOKS[p.id];
      const look = Object.hasOwn(looks, p.state) ? looks[p.state] : looks['*'];
      if (!look) continue;
      const key = p.key ?? p.id;
      this.shown.add(key);
      this.show(this.entry(key, p.id), look, p, p.id);
      if (look.light !== undefined) {
        burn = look.light;
        this.burnLight.position.set(p.x, TRAP_LIGHT_Y, p.z);
      }
      if (look.fire) fireAt = p;
    }
    if (this.heldChain) this.showDeep(this.heldChain);
    this.syncLift();
    this.burnLight.intensity = burn;
    if (fireAt) this.fire.position.set(fireAt.x, 0, fireAt.z);
    if ((fireAt !== null) !== this.fireOn) {
      this.fireOn = fireAt !== null;
      this.fire.visible = this.fireOn;
      setFireLit(this.fire, this.fireOn ? 1 : 0);
    }
    for (const [key, e] of this.entries) if (!this.shown.has(key)) e.group.visible = false;
  }

  private entry(key: string, kind: Kind): Entry {
    let e = this.entries.get(key);
    if (e) return e;
    const body = new THREE.Mesh(this.blank, kind === 'core' ? this.coreMaterial : this.plain);
    body.name = `story-${kind}`;
    body.castShadow = body.receiveShadow = true;
    if (kind === 'roots') body.castShadow = false; // flat on the face: a shadow there would cost a draw and show nothing
    e = { group: new THREE.Group(), body, glow: null, lid: null };
    e.group.name = key === kind ? `storyProp-${kind}` : `storyProp-${kind}-${key}`;
    e.group.add(body);
    if (kind === 'box') {
      e.lid = new THREE.Mesh(this.boxLid, this.plain);
      e.lid.name = 'story-box-lid';
      e.lid.castShadow = e.lid.receiveShadow = true;
      e.lid.position.set(0, BOX_BODY_H, -BOX.d / 2); // on its hinge
      e.group.add(e.lid);
    }
    this.scene.add(e.group);
    this.entries.set(key, e);
    return e;
  }

  /**
   * Stage 6's props, built with the view: a root wall (`grown` or `burnt`, one mesh per key) or the box (`shut` or
   * `open`: its body and its lid). Another state shows nothing.
   */
  private showBuilt(p: PropView): void {
    const kind = p.id as 'roots' | 'box';
    let geo: THREE.BufferGeometry;
    if (kind === 'roots') {
      if (!isRootState(p.state)) return;
      geo = this.rootGeometry(p.key ?? p.id, p.state);
    } else {
      if (p.state !== 'shut' && p.state !== 'open') return;
      geo = this.boxBody;
    }
    const key = p.key ?? p.id;
    this.shown.add(key);
    const e = this.entry(key, kind);
    e.body.geometry = geo;
    e.body.material = kind === 'roots' && p.state === 'burnt' ? this.soot : this.plain; // burnt, its soot is blended (BG-5)
    e.body.position.set(0, 0, 0);
    if (e.lid) e.lid.rotation.x = p.state === 'open' ? -BOX_LID_OPEN : 0; // the front lifts and goes back over the hinge
    e.group.position.set(p.x, 0, p.z);
    e.group.rotation.y = p.yaw;
    e.group.visible = true;
    if (e.glow) e.glow.visible = false;
  }

  /** The root wall `key`'s geometry in `state`; both states are built together, once. */
  private rootGeometry(key: string, state: RootState): THREE.BufferGeometry {
    let g = this.roots.get(key);
    if (!g) this.roots.set(key, (g = { grown: mergeParts(rootsParts(key)), burnt: burntGeometry(key) }));
    return g[state];
  }

  /**
   * Deep props keep their colours. The observation bays share the shell's metal and move
   * with it for both gameplay and the ending cameras. A state with no look shows nothing.
   */
  private showDeep(p: PropView): void {
    const kind = p.id as DeepKind;
    const looks = DEEP_LOOKS[kind];
    const look = Object.hasOwn(looks, p.state) ? looks[p.state] : looks['*'];
    if (!look) return;
    // A bed and its occupant carry the same plate for Recycle Bin, but draw independently.
    const key = kind === 'sleeper' && p.key ? `sleeper:${p.key}` : p.key ?? p.id;
    this.shown.add(key);
    const e = this.entry(key, kind);
    let geo = this.geometries.get(look);
    if (!geo) {
      geo = mergeParts(look.parts());
      this.geometries.set(look, geo);
      if (kind === 'burrow') {
        this.fixtures.geometry.dispose();
        this.glazing.geometry.dispose();
        [this.fixtures.geometry, this.glazing.geometry] = labGeometry();
        this.fixtures.visible = this.glazing.visible = true;
        e.group.add(this.fixtures, this.glazing);
      }
    }
    e.body.geometry = geo;
    e.body.material = LAB_PROPS.has(kind) && p.state !== 'square' ? this.fixtures.material : this.plain;
    e.body.castShadow = look.shadow !== false;
    e.body.position.set(0, look.y ?? 0, look.z ?? 0);
    e.group.position.set(p.x, p.y ?? 0, p.z); // the bench is up on a wall top (beta stage 05)
    e.group.rotation.y = p.yaw;
    e.group.visible = true;
    this.setGlow(e, look);
  }

  private show(e: Entry, look: Look, p: PropView, kind: LookKind): void {
    let geo = this.geometries.get(look);
    if (!geo) {
      geo = mergeParts(look.parts());
      this.geometries.set(look, geo);
    }
    e.body.geometry = geo;
    // Each show, from the state: one entry runs the trap set, lit, burnt (bark, its parts, bark). A swap between
    // programs the build compiled compiles nothing.
    // The tube's leather, the keepsakes and the truck's parts are their own colours on the plain material: they wear none
    // of look C's sets.
    e.body.material = (kind === 'tube' || kind === 'keepsake' || kind === 'part' ? null : this.looks.body(kind, p.state)) ?? (kind === 'core' ? this.coreMaterial : this.plain);
    e.body.position.set(0, look.y ?? 0, look.z ?? 0);
    e.group.position.set(p.x, 0, p.z);
    e.group.rotation.y = p.yaw;
    e.group.visible = true;
    this.setGlow(e, look);
  }

  private setGlow(e: Entry, look: Look): void {
    if (!look.glow) {
      if (e.glow) e.glow.visible = false;
      return;
    }
    const mat = this.glowMaterials.get(look.glow)!; // every glow's material is made with the view
    if (!e.glow) {
      e.glow = new THREE.Mesh(this.glowPlanes, mat);
      e.glow.name = 'storyGlow';
      e.group.add(e.glow);
    }
    e.glow.material = mat;
    e.glow.scale.setScalar(look.glow.size);
    e.glow.position.set(look.glow.x ?? 0, (look.y ?? 0) + look.glow.y, (look.z ?? 0) + (look.glow.z ?? 0));
    e.glow.visible = true;
  }

  /** Takes every story prop out of the scene and frees what they hold. */
  dispose(): void {
    for (const e of this.entries.values()) e.group.removeFromParent();
    this.entries.clear();
    for (const g of this.geometries.values()) g.dispose();
    this.geometries.clear();
    for (const g of this.roots.values()) for (const geo of Object.values(g)) geo.dispose();
    this.roots.clear();
    this.boxBody.dispose();
    this.boxLid.dispose();
    this.blank.dispose();
    this.burnLight.removeFromParent();
    this.burnLight.dispose();
    this.looks.warm.removeFromParent();
    this.looks.dispose();
    this.sootWarm.removeFromParent();
    this.sootWarm.geometry.dispose();
    this.soot.dispose();
    this.glowWarm.removeFromParent();
    this.fire.removeFromParent();
    for (const m of this.fire.children as THREE.Mesh[]) { // its own geometry and materials; the session's textures stay
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.liftFx.dispose();
    this.plain.dispose();
    for (const mesh of [this.fixtures, this.glazing]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.coreMaterial.dispose();
    this.glowPlanes.dispose();
    for (const m of this.glowMaterials.values()) m.dispose();
    this.glowMaterials.clear();
  }
}
