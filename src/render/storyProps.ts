import * as THREE from 'three';
import { CONFIG } from '../config';
import { WALL_FACE } from '../core/grid';
import type { PropView } from '../story/beat';
import { buildFireFx, setFireLit } from './base/fire';
import { propLooks } from './cutscene/propLooks';
import { glowMaterial, mergeParts, part, partsMaterial, type Part } from './props';

// The props only the story puts in the world (spec §7): the stone over Ivo, the cache's slab, the fire trap, the Husk's
// core and its socket, the timber wedged in a gate, Ivo's map tube, the keepsakes (a memory lying in the maze, in one of
// four shapes, with a warm glow; stage 5), and the truck's wheel and battery (stage 9). The story names them and their
// state each frame through `apply`; each is built the first time it is shown, from a few merged parts (one draw), and kept. A prop the story
// leaves out is hidden, so with no story props the world is exactly what it was. The shaft and cage (render/shaft)
// and the world beyond the exit (render/beyond) are not drawn here.
//
// A prop's frame: its origin on the floor at the view's (x, z), turned by its yaw about the vertical, +z its front.
// The wall props (the socket) stand with their back on the wall face and +z out into the corridor, as `placeOnWall`
// does; the slab and the timber run across the corridor along +x, so their yaw is the corridor's, and the way
// through is +z.

type Kind = 'stone' | 'slab' | 'trap' | 'core' | 'socket' | 'timber' | 'tube' | 'keepsake' | 'part';

/** A soft glow laid over a prop: a pair of crossed light planes `size` m across, `y` up, in `color` at `opacity`. */
interface Glow {
  size: number;
  y: number;
  color: number;
  opacity: number;
}

/** How one state of one prop looks: its parts, how far up and forward its body sits, its glow, and its light. */
interface Look {
  parts: () => Part[];
  y?: number;
  z?: number;
  glow?: Glow;
  /** The intensity of the prop's own point light; the light is orange. */
  light?: number;
  /** The base's fire burns on it, trimmed (the lit trap: TRAP_FIRE). */
  fire?: true;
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

/** Every look, by prop and state. A `*` serves any state the story names that has no look of its own; a prop with none shows nothing in an unknown state. */
const LOOKS: Record<Kind, Record<string, Look>> = {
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

const isKind = (id: string): id is Kind => Object.hasOwn(LOOKS, id);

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

/** One prop's meshes: kept for good once built, its body's geometry swapped per state. */
interface Entry {
  group: THREE.Group;
  body: THREE.Mesh;
  glow: THREE.Mesh | null;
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

  constructor(private readonly scene: THREE.Scene) {
    this.burnLight.name = 'storyLight';
    scene.add(this.burnLight);
    scene.add(this.looks.warm);
    this.glowWarm.name = 'storyGlowWarm';
    for (const looks of Object.values(LOOKS)) {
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

  /**
   * Shows exactly `props` (a prop the story names more than once, by its key or else its id, shows its last), and hides
   * every other story prop.
   */
  apply(props: readonly PropView[]): void {
    this.shown.clear();
    let burn = 0;
    let fireAt: PropView | null = null;
    for (const p of props) {
      if (!isKind(p.id)) continue; // the shaft, cage and beyond are drawn elsewhere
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
    e = { group: new THREE.Group(), body, glow: null };
    e.group.name = key === kind ? `storyProp-${kind}` : `storyProp-${kind}-${key}`;
    e.group.add(body);
    this.scene.add(e.group);
    this.entries.set(key, e);
    return e;
  }

  private show(e: Entry, look: Look, p: PropView, kind: Kind): void {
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
    e.glow.position.set(0, (look.y ?? 0) + look.glow.y, look.z ?? 0);
    e.glow.visible = true;
  }

  /** Takes every story prop out of the scene and frees what they hold. */
  dispose(): void {
    for (const e of this.entries.values()) e.group.removeFromParent();
    this.entries.clear();
    for (const g of this.geometries.values()) g.dispose();
    this.geometries.clear();
    this.blank.dispose();
    this.burnLight.removeFromParent();
    this.burnLight.dispose();
    this.looks.warm.removeFromParent();
    this.looks.dispose();
    this.glowWarm.removeFromParent();
    this.fire.removeFromParent();
    for (const m of this.fire.children as THREE.Mesh[]) { // its own geometry and materials; the session's textures stay
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.plain.dispose();
    this.coreMaterial.dispose();
    this.glowPlanes.dispose();
    for (const m of this.glowMaterials.values()) m.dispose();
    this.glowMaterials.clear();
  }
}
