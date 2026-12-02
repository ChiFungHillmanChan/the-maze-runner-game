import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config';
import { BASE_PROPS, SHELTER_WALL, frontOf, type BaseProp } from '../core/baseLayout';
import type { Dir } from '../core/grid';
import type { DutyBoardWords } from '../people/dutyBoard';
import { composeBase, type BaseLook } from './base/compose';
import { PULLEY_Y, ROPE_R } from './base/lift';
import { LiftWheels } from './base/liftWheels';
import { OAK, PLANK_BAND, baseMaterials } from './base/materials';
import { fireFlicker } from './base/pure/flicker';
import { Solid } from './base/solid';
import { setWindTime } from './gfx/wind';
import { mergeParts, part, partsMaterial, partsMesh, type Part } from './props';
import { SHAFT_DEPTH } from './shaft';
import { TEXTURE_METRES, type Textures } from './textures';

// The base (spec §5.3). What buildBase draws is look C, composed from core/baseLayout in render/base (compose.ts): the
// houses, the yard things, the forest, the grass, the paths and the fire's flames and air; this file adds the bell and
// the campfire's light. It still holds today's prop parts (propParts: each building in its own frame, x along its front,
// +z out of it, y up, turned into place), which no longer reach the game's base. What grows in the fields changes with
// their beds, so it is drawn apart (render/crops); so is what moves at the hatch, its leaves, the cage, its rope and the
// crates it brings (CageView).

const TIMBER = 0x7a5a3a;
const TIMBER_DARK = 0x4e3826;
export const TIMBER_LIGHT = 0x9c7d57;
const DOOR = 0x5a3c24;
const WINDOW = 0x1c1915;
const THATCH = 0xb39457;
const SHINGLE = 0x6b4a36;
const TILE = 0x8a4c34;
const SLATE = 0x4d535c;
const PLASTER = 0xd9d0b9;
const IRON = 0x3a3c3e;
const ROPE = 0xa08a62;
/** The crates' boards over the `timber` set, which is dark in itself (the yard's rails and boards take the same). */
const CRATE = 0xfff0dc;
const SOIL = 0x4e3a28;
export const SOIL_RIDGE = 0x644a32;
const ASH = 0x1a1410;
const RING_STONE = 0x6b655c;

/** The turn about the vertical that faces a prop's frame (+z out of its front) its way; three.js turns counter-clockwise. */
const YAW: Record<Dir, number> = { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 };

/** The turn render/base.ts gives prop `p`: its frame's (x, z) is core's toWorld(p, along = x, out = z). */
export const propYaw = (p: BaseProp): number => YAW[frontOf(p)];

/** A prop's parts in the world, split by material: `stone` is textured with the maze stone, `plain` is flat colour. */
export interface PropParts {
  stone: Part[];
  plain: Part[];
}

const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);

/** A box with stone UVs in metres on every face, TEXTURE_METRES.stone to a repeat. */
function stoneBox(w: number, h: number, d: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute('uv');
  // BoxGeometry's faces, four vertices each: ±x (u along z, v up), ±y (u along x, v along z), ±z (u along x, v up).
  const span: readonly (readonly [number, number])[] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  const m = TEXTURE_METRES.stone;
  for (let i = 0; i < uv.count; i++) {
    const [su, sv] = span[Math.floor(i / 4)];
    uv.setXY(i, (uv.getX(i) * su) / m, (uv.getY(i) * sv) / m);
  }
  return g;
}

/** A cheap hash in 0..1 for cosmetic jitter (crop spacing, tree sizes): the same every build. */
export const jitter = (a: number, b: number): number => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

/** The parts of one prop in its own frame, `w` along its front and `d` deep. */
class Kit {
  readonly stone: Part[] = [];
  readonly plain: Part[] = [];
  constructor(readonly w: number, readonly d: number) {}

  add(geo: THREE.BufferGeometry, color: number, at: readonly [number, number, number], rot?: readonly [number, number, number]): void {
    this.plain.push(part(geo, color, at, rot));
  }

  addStone(w: number, h: number, d: number, tint: number, at: readonly [number, number, number]): void {
    this.stone.push(part(stoneBox(w, h, d), tint, at));
  }

  /**
   * A slab `fw` × `fh` on a face parallel to the front, centred `u` along it at height `y`, standing `proud` m out of
   * it. The face is the front itself unless `face` gives another, as for a board standing inside its footprint.
   */
  front(u: number, y: number, fw: number, fh: number, color: number, proud = 0.06, face = this.d / 2): void {
    this.add(box(fw, fh, proud), color, [u, y, face + proud / 2]);
  }

  /** The same on a side face: `side` -1 is the left end (x = -w/2), 1 the right; `u` runs toward the front. */
  side(side: -1 | 1, u: number, y: number, fw: number, fh: number, color: number, proud = 0.06): void {
    this.add(box(proud, fh, fw), color, [side * (this.w / 2 + proud / 2), y, u]);
  }

  /** A window on the front: dark glass with a sill under it and a shutter each side. */
  frontWindow(u: number, y: number, ww: number, wh: number, shutter = TIMBER): void {
    this.front(u, y, ww, wh, WINDOW, 0.05);
    this.front(u, y - wh / 2 - 0.05, ww + 0.2, 0.1, TIMBER_LIGHT, 0.1);
    for (const s of [-1, 1]) this.front(u + s * (ww / 2 + 0.24), y, 0.42, wh + 0.05, shutter, 0.07);
  }

  /** A door at the middle of the front, `dw` × `dh`, with a lintel over it. */
  door(dw: number, dh: number, color = DOOR, u = 0): void {
    this.front(u, dh / 2, dw, dh, color, 0.08);
    this.front(u, dh + 0.08, dw + 0.3, 0.16, TIMBER_DARK, 0.1);
  }

  /**
   * A pitched roof over walls `h` high: the ridge `rise` above them runs along the front, the gables (in `gable`) fill
   * the ends, and the two slabs (in `color`) overhang the eaves by `over` and the gable ends by 0.3.
   */
  roof(h: number, rise: number, over: number, color: number, gable: number): void {
    const { w, d } = this;
    const s = d / 2, hyp = Math.hypot(s, rise), a = Math.atan2(rise, s), t = 0.16;
    const tri = new THREE.Shape([new THREE.Vector2(-s, 0), new THREE.Vector2(s, 0), new THREE.Vector2(0, rise)]);
    // Extruded along +z, then turned so the extrusion runs along x: the triangle stands in the (z, y) plane.
    const prism = new THREE.ExtrudeGeometry(tri, { depth: w, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-w / 2, 0, 0);
    this.add(prism, gable, [0, h, 0]);
    const len = hyp + over;
    for (const sz of [1, -1]) {
      // Down the slope from the ridge by half the slab, then out by half its thickness so it rests on the slope.
      const cz = sz * ((len / 2) * (s / hyp) + (t / 2) * (rise / hyp));
      const cy = h + rise - (len / 2) * (rise / hyp) + (t / 2) * (s / hyp);
      this.add(box(w + 0.6, t, len), color, [0, cy, cz], [sz * a, 0, 0]);
    }
    this.add(box(w + 0.7, 0.2, 0.26), TIMBER_DARK, [0, h + rise + 0.08, 0]);
  }

  /** Corner posts standing a hair proud of plain walls `h` high, and a sill beam round the foot. */
  frame(h: number, color = TIMBER_DARK): void {
    const { w, d } = this;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.add(box(0.26, h, 0.26), color, [sx * (w / 2 - 0.11), h / 2, sz * (d / 2 - 0.11)]);
    this.add(box(w + 0.04, 0.22, d + 0.04), color, [0, 0.11, 0]);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The buildings, each in its own frame

function hut(k: Kit): void {
  const H = 2.6;
  k.add(box(k.w, H, k.d), TIMBER, [0, H / 2, 0]);
  k.frame(H + 0.04);
  k.door(0.95, 1.95);
  k.side(1, 0, 1.5, 0.7, 0.6, WINDOW);
  k.roof(H, 1.6, 0.35, THATCH, TIMBER_LIGHT);
}

function cookhouse(k: Kit): void {
  const H = 3.4, tint = 0xeadfcc;
  k.addStone(k.w, H, k.d, tint, [0, H / 2, 0]);
  k.door(1.3, 2.3);
  for (const u of [-3.2, 3.2]) k.frontWindow(u, 1.75, 1.0, 0.9);
  k.side(-1, 0, 1.75, 1.0, 0.9, WINDOW);
  k.roof(H, 2.4, 0.4, TILE, TIMBER_LIGHT);
  // The chimney rises out of the back slope at the right end, smoke-blackened at the top.
  const cx = k.w / 2 - 1.4, cz = -k.d / 4;
  k.addStone(1.2, 2.6, 1.2, tint, [cx, H - 0.2 + 1.3, cz]);
  k.add(box(1.4, 0.16, 1.4), 0x3a3430, [cx, H + 2.48, cz]);
}

function healer(k: Kit): void {
  const H = 3.0;
  k.add(box(k.w, H, k.d), PLASTER, [0, H / 2, 0]);
  k.frame(H + 0.04);
  // The timber frame over the white: a beam round the middle and two studs on the front.
  k.add(box(k.w + 0.06, 0.15, k.d + 0.06), TIMBER_DARK, [0, 1.5, 0]);
  for (const u of [-2.4, 2.4]) k.front(u, H / 2, 0.15, H, TIMBER_DARK, 0.03);
  k.door(1.1, 2.2, 0x4f6b3a);
  for (const u of [-3.4, 3.4]) {
    k.frontWindow(u, 1.95, 0.9, 0.8, 0x4f6b3a);
    // A shallow box of herbs under each window.
    k.front(u, 1.3, 1.0, 0.2, TIMBER, 0.12);
    for (let i = 0; i < 5; i++) k.add(new THREE.IcosahedronGeometry(0.06, 0), 0x6f9a4a, [u - 0.4 + i * 0.2, 1.44, k.d / 2 + 0.055]);
  }
  // A green sign on a bracket by the door, above head height.
  k.add(box(0.06, 0.06, 0.62), TIMBER_DARK, [1.0, 2.62, k.d / 2 + 0.31]);
  k.add(box(0.62, 0.42, 0.05), 0x5f8a4a, [1.0, 2.33, k.d / 2 + 0.52]);
  k.add(box(0.26, 0.12, 0.06), 0xd9d0b9, [1.0, 2.33, k.d / 2 + 0.53], [0, 0, 0.6]);
  k.roof(H, 2.0, 0.4, THATCH, PLASTER);
}

function workshop(k: Kit): void {
  const H = 3.6;
  k.add(box(k.w, H, k.d), TIMBER, [0, H / 2, 0]);
  k.frame(H + 0.04);
  // Battens down the front planking, then the big double door, braced.
  for (const u of [-5, -3.6, 3.6, 5]) k.front(u, H / 2, 0.08, H - 0.2, TIMBER_DARK, 0.04);
  for (const s of [-1, 1]) {
    k.front(s * 0.72, 1.4, 1.38, 2.8, DOOR, 0.06);
    k.add(box(0.12, 2.9, 0.04), TIMBER_LIGHT, [s * 0.72, 1.4, k.d / 2 + 0.08], [0, 0, s * 0.42]);
  }
  k.front(0, 2.95, 3.2, 0.18, TIMBER_DARK, 0.1);
  k.front(0, 3.25, 2.2, 0.42, TIMBER_LIGHT, 0.08); // the board over the door
  k.side(1, 0, 1.8, 1.2, 0.9, WINDOW);
  k.side(-1, 0, 1.8, 1.2, 0.9, WINDOW);
  k.roof(H, 2.4, 0.45, SHINGLE, TIMBER_LIGHT);
}

/** The runners' map board on the Chart House front: a maze of lines on parchment, in a dark frame. */
const MAP_LINES: readonly (readonly [number, number, number, number])[] = [
  // x0, y0, x1, y1 on a board 1.8 × 1.2, from its centre
  [-0.8, 0.5, 0.2, 0.5], [0.4, 0.5, 0.8, 0.5], [-0.8, -0.5, 0.8, -0.5], [-0.8, -0.5, -0.8, 0.5], [0.8, -0.5, 0.8, 0.5],
  [-0.5, 0.2, 0.5, 0.2], [-0.5, -0.2, -0.5, 0.2], [0.2, -0.2, 0.2, 0.2], [-0.2, -0.5, -0.2, -0.05], [0.5, -0.2, 0.5, 0.5],
];

function chartHouse(k: Kit): void {
  const H = 3.6, tint = 0xcfd3d6;
  k.addStone(k.w, H, k.d, tint, [0, H / 2, 0]);
  // An arched door: the leaf and a half-round head over it.
  k.front(0, 1.05, 1.2, 2.1, DOOR, 0.08);
  k.add(new THREE.CylinderGeometry(0.6, 0.6, 0.08, 14, 1, false, -Math.PI / 2, Math.PI), DOOR, [0, 2.1, k.d / 2 + 0.04], [Math.PI / 2, 0, 0]);
  k.front(0, 2.75, 1.6, 0.2, TIMBER_DARK, 0.1);
  // The map board, right of the door.
  k.front(2.6, 1.75, 2.1, 1.5, TIMBER_DARK, 0.06);
  k.front(2.6, 1.75, 1.9, 1.3, 0xd8c9a0, 0.09);
  for (const [x0, y0, x1, y1] of MAP_LINES) {
    const horizontal = y0 === y1;
    k.add(box(horizontal ? x1 - x0 + 0.04 : 0.04, horizontal ? 0.04 : y1 - y0 + 0.04, 0.02), 0x3a3026,
      [2.6 + (x0 + x1) / 2, 1.75 + (y0 + y1) / 2, k.d / 2 + 0.1]);
  }
  k.frontWindow(-2.8, 1.85, 1.0, 0.9);
  // A window on the left end only: the middle of the right end, the east face CHART_BOARD stands at, carries the
  // runners' board (render/runnerProps).
  k.side(-1, 0, 1.85, 1.0, 0.9, WINDOW);
  k.roof(H, 2.2, 0.4, SLATE, 0xbfc3c6);
}

/** Height of the bell's hanging point. */
const BELL_PIVOT = 12.08;

function bellTower(k: Kit): void {
  const { w, d } = k;
  const tint = 0xd9d1c2, SHAFT = 9.6;
  k.addStone(w, SHAFT, d, tint, [0, SHAFT / 2, 0]);
  k.addStone(w + 0.4, 0.3, d + 0.4, tint, [0, SHAFT + 0.15, 0]);
  const floor = SHAFT + 0.3;
  // The open bell chamber: four posts, a low rail between them, and the beam the bell hangs from.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.add(box(0.45, 2.5, 0.45), TIMBER_DARK, [sx * (w / 2 - 0.25), floor + 1.25, sz * (d / 2 - 0.25)]);
  for (const s of [-1, 1]) {
    k.add(box(w - 0.5, 0.12, 0.12), TIMBER, [0, floor + 0.9, s * (d / 2 - 0.25)]);
    k.add(box(0.12, 0.12, d - 0.5), TIMBER, [s * (w / 2 - 0.25), floor + 0.9, 0]);
  }
  k.add(box(w - 0.5, 0.25, 0.25), TIMBER_DARK, [0, BELL_PIVOT + 0.125, 0]);
  // The roof: a plate on the posts and a four-sided spire whose point is 14 m up.
  const plate = floor + 2.5;
  k.add(box(w + 0.6, 0.2, d + 0.6), SLATE, [0, plate + 0.1, 0]);
  const top = 14, rise = top - (plate + 0.2);
  k.add(new THREE.ConeGeometry(((w + 0.6) / 2) * Math.SQRT2, rise, 4).rotateY(Math.PI / 4), SLATE, [0, plate + 0.2 + rise / 2, 0]);
  k.door(1.1, 2.2);
  for (const y of [4.6, 7.4]) k.front(0, y, 0.26, 0.9, WINDOW, 0.05);
  k.side(1, 0, 6, 0.26, 0.9, WINDOW, 0.05);
}

function pen(k: Kit): void {
  const { w, d } = k;
  const hx = w / 2 - 0.07, hz = d / 2 - 0.07, GATE = 2.4;
  // Posts every 2 m or less round the edge, two rails between, a gate in the middle of the front.
  const along = (len: number) => Math.ceil(len / 2);
  for (let i = 0; i <= along(2 * hx); i++) for (const sz of [-1, 1]) k.add(box(0.14, 1.2, 0.14), TIMBER_DARK, [-hx + (i * 2 * hx) / along(2 * hx), 0.6, sz * hz]);
  for (let i = 1; i < along(2 * hz); i++) for (const sx of [-1, 1]) k.add(box(0.14, 1.2, 0.14), TIMBER_DARK, [sx * hx, 0.6, -hz + (i * 2 * hz) / along(2 * hz)]);
  for (const y of [0.5, 1.0]) {
    k.add(box(2 * hx, 0.09, 0.06), TIMBER, [0, y, -hz]);
    for (const sx of [-1, 1]) {
      k.add(box(0.06, 0.09, 2 * hz), TIMBER, [sx * hx, y, 0]);
      k.add(box(hx - GATE / 2, 0.09, 0.06), TIMBER, [sx * (GATE / 2 + (hx - GATE / 2) / 2), y, hz]);
    }
  }
  for (const y of [0.35, 0.7, 1.05]) k.add(box(GATE, 0.09, 0.06), TIMBER_LIGHT, [0, y, hz]);
  // The brace runs from the bottom rail at one side to the top rail at the other.
  const brace = Math.hypot(GATE - 0.1, 0.7);
  k.add(box(brace, 0.08, 0.06), TIMBER_LIGHT, [0, 0.7, hz + 0.01], [0, 0, Math.atan2(0.7, GATE - 0.1)]);
  // A shed at the back left, a trough and two bales. The goats that live here walk about it (render/animals).
  k.add(box(4, 1.9, 2.4), TIMBER, [-hx + 2.2, 0.95, -hz + 1.4]);
  k.add(box(4.4, 0.14, 2.9), SHINGLE, [-hx + 2.2, 2.0, -hz + 1.45], [0.12, 0, 0]);
  k.add(box(2.0, 0.45, 0.6), TIMBER, [2.5, 0.225, -hz + 1.0]);
  k.add(box(1.8, 0.02, 0.45), 0x5a6a72, [2.5, 0.44, -hz + 1.0]);
  for (const [x, z, turn] of [[4.8, -0.6, 0.3], [5.4, 0.7, -0.2]] as const) k.add(box(1.1, 0.6, 0.7), THATCH, [x, 0.3, z], [0, turn, 0]);
}

/** The hatch's stone curb: CURB m wide and CURB_H tall round a shaft SHAFT_HALF m either way of its middle. */
const CURB = 0.35;
const CURB_H = 0.45;
const SHAFT_HALF = 1.5 - CURB;

/** The hatch: the curb, the dark mouth of the shaft and the headframe. Its leaves, the cage and the rope move: CageView. */
function cage(k: Kit): void {
  const half = k.w / 2;
  // The stone curb round the shaft.
  for (const s of [-1, 1]) {
    k.addStone(k.w, CURB_H, CURB, 0xbdb6aa, [0, CURB_H / 2, s * (half - CURB / 2)]);
    k.addStone(CURB, CURB_H, k.d - 2 * CURB, 0xbdb6aa, [s * (half - CURB / 2), CURB_H / 2, 0]);
  }
  k.add(box(k.w - 2 * CURB, 0.02, k.d - 2 * CURB), 0x0b0a09, [0, 0.01, 0]);
  // The headframe: two posts on the curb, a beam and the pulley wheel.
  for (const s of [-1, 1]) k.add(box(0.25, 4.4, 0.25), TIMBER_DARK, [s * (half - 0.18), 2.2, 0]);
  k.add(box(k.w + 0.1, 0.3, 0.3), TIMBER_DARK, [0, 4.5, 0]);
  k.add(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 14), IRON, [0, PULLEY_Y, 0], [Math.PI / 2, 0, 0]);
}

function campfire(k: Kit): void {
  const ringR = 0.8;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    k.add(new THREE.DodecahedronGeometry(0.18), RING_STONE, [Math.cos(a) * ringR, 0.12, Math.sin(a) * ringR], [a, a * 2, 0]);
  }
  k.add(new THREE.CylinderGeometry(0.62, 0.7, 0.04, 14), ASH, [0, 0.02, 0]);
  // Three logs, each tipped over and then turned about the vertical, crossing over the embers.
  for (const a of [0, 2.1, 4.2]) k.add(new THREE.CylinderGeometry(0.07, 0.1, 1.1, 6).rotateX(Math.PI / 2 - 0.25).rotateY(a), 0x4a3423, [0, 0.16, 0]);
}

/** A field's plot of soil. What stands on it (ridges, sprouts, the crop, field3's bean poles) follows its bed: render/crops. */
function field(k: Kit): void {
  k.add(box(k.w, 0.08, k.d), SOIL, [0, 0.04, 0]);
}

/** The shelter: three walls open at the front, a roof sloping up toward the front on two posts, a plank floor. */
function shelter(k: Kit): void {
  const { w, d } = k;
  const t = SHELTER_WALL, back = 2.3, front = 2.75;
  k.add(box(w, back, t), TIMBER, [0, back / 2, -d / 2 + t / 2]);
  for (const s of [-1, 1]) {
    k.add(box(t, back, d - t), TIMBER, [s * (w / 2 - t / 2), back / 2, t / 2]);
    // The wall's top rises with the roof toward the front: a wedge on it, tallest at the front.
    const wedge = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(-d / 2, front - back)]);
    const g = new THREE.ExtrudeGeometry(wedge, { depth: t, bevelEnabled: false }).rotateY(Math.PI / 2);
    k.add(g, TIMBER, [s === -1 ? -w / 2 : w / 2 - t, back, 0]);
    k.add(box(0.2, front, 0.2), TIMBER_DARK, [s * (w / 2 - t / 2), front / 2, d / 2 - 0.09]);
  }
  const a = Math.atan2(front - back, d), len = Math.hypot(d, front - back) + 0.5;
  // Along the slope from the back eave (0.15 out) to the front one (0.35 out); resting on the walls.
  const mz = 0.1 * Math.cos(a) - 0.08 * Math.sin(a), my = (back + front) / 2 + 0.1 * Math.sin(a) + 0.08 * Math.cos(a);
  k.add(box(w + 0.4, 0.16, len), SHINGLE, [0, my, mz], [-a, 0, 0]);
  k.add(box(w - 2 * t, 0.04, d - t), TIMBER_LIGHT, [0, 0.02, t / 2]);
}

/** The duty board: two posts, a plank board with a cap and a few notices pinned to its front. */
function board(k: Kit): void {
  const { w } = k, post = 0.14, plank = 0.1;
  for (const s of [-1, 1]) k.add(box(post, 2.2, post), TIMBER_DARK, [s * (w / 2 - 0.1), 1.1, 0]);
  k.add(box(w, 1.1, plank), TIMBER_LIGHT, [0, 1.5, 0]);
  k.add(box(w + 0.2, 0.08, 0.3), TIMBER_DARK, [0, 2.12, 0]);
  k.add(box(w - 0.1, 0.06, 0.12), TIMBER_DARK, [0, 0.98, 0]);
  // Notices of different sizes on the plank's face (it stands inside the prop's 0.3 m depth), and the nails driven
  // through them into it, their heads just proud of the paper.
  const notes: readonly (readonly [number, number, number, number])[] = [[-0.8, 1.6, 0.5, 0.42], [-0.15, 1.52, 0.4, 0.5], [0.45, 1.62, 0.45, 0.36], [0.9, 1.45, 0.28, 0.4]];
  for (const [u, y, nw, nh] of notes) {
    k.front(u, y, nw, nh, PLASTER, 0.02, plank / 2);
    k.front(u, y + nh / 2 - 0.05, 0.05, 0.05, IRON, 0.035, plank / 2);
  }
}

/** The woodpile: logs lying along its front in rows, 5, 4, 3 and 2, held at each end by two stakes. */
function woodpile(k: Kit): void {
  const { w, d } = k, r = 0.15, len = w - 0.3;
  const shades = [TIMBER, TIMBER_LIGHT, 0x6b4f33];
  for (let row = 0, y = r; row < 4; row++, y += r * 1.75) {
    const n = 5 - row;
    for (let i = 0; i < n; i++) {
      const z = (i - (n - 1) / 2) * ((d - 2 * r) / 4);
      const x = (jitter(row, i) - 0.5) * 0.12;
      k.add(new THREE.CylinderGeometry(r, r, len - jitter(i, row + 3) * 0.2, 7).rotateZ(Math.PI / 2), shades[(row + i) % shades.length], [x, y, z]);
    }
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.add(box(0.1, 1.15, 0.1), TIMBER_DARK, [sx * (w / 2 - 0.08), 0.575, sz * (d / 2 - 0.08)]);
}

/** The herb bed: a soil bed edged in boards, four rows of low herbs and a few in flower. Walkable, like a field. */
function herbBed(k: Kit): void {
  const { w, d } = k, edge = 0.12;
  k.add(box(w, 0.08, d), SOIL, [0, 0.04, 0]);
  for (const s of [-1, 1]) {
    k.add(box(w, 0.22, edge), TIMBER, [0, 0.11, s * (d / 2 - edge / 2)]);
    k.add(box(edge, 0.22, d - 2 * edge), TIMBER, [s * (w / 2 - edge / 2), 0.11, 0]);
  }
  const rows = 4, step = 0.5, n = Math.floor((w - 1) / step);
  for (let r = 0; r < rows; r++) {
    const z = (r - (rows - 1) / 2) * ((d - 0.8) / (rows - 1));
    k.add(box(w - 0.5, 0.1, 0.4), SOIL_RIDGE, [0, 0.1, z]);
    for (let i = 0; i <= n; i++) {
      const x = -(n * step) / 2 + i * step + (jitter(r, i) - 0.5) * 0.12;
      const zz = z + (jitter(i, r + 11) - 0.5) * 0.1;
      if (r % 2 === 0) k.add(new THREE.IcosahedronGeometry(0.17, 0).scale(1, 0.75, 1), r === 0 ? 0x5f8a45 : 0x7d9a6a, [x, 0.27, zz]);
      else {
        k.add(new THREE.ConeGeometry(0.07, 0.45, 5), 0x6a5a9a, [x, 0.36, zz]);
        k.add(new THREE.IcosahedronGeometry(0.1, 0).scale(1, 0.7, 1), 0x4f7a3a, [x, 0.17, zz]);
      }
    }
  }
}

const BUILDERS: Record<BaseProp['kind'], (k: Kit, p: BaseProp) => void> = {
  cage, cookhouse, healer, workshop, chartHouse, bellTower, hut, shelter, pen, campfire, board, woodpile, herbBed, field,
};

/** Prop `p`'s frame in the world: its (x, z) at its centre, turned to its front (propYaw). */
export const frameMatrix = (p: BaseProp): THREE.Matrix4 =>
  new THREE.Matrix4().compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), propYaw(p)), new THREE.Vector3(1, 1, 1));

/** The parts of prop `p`, built in its frame and turned into place in the world. */
export function propParts(p: BaseProp): PropParts {
  const k = new Kit(p.w, p.d);
  BUILDERS[p.kind](k, p);
  const m = frameMatrix(p);
  for (const q of [...k.stone, ...k.plain]) q.geo.applyMatrix4(m);
  return { stone: k.stone, plain: k.plain };
}

// ---------------------------------------------------------------------------------------------------------------
// The base

/**
 * The campfire light's mean intensity: fireFlicker swings it about 0.82..1.18 of this. 12, not 9 (B7): base-night's dark
 * tail (the backs and the benches round the fire) clears its p10 bound on Low, and the fire's scenes look as they did.
 */
export const FIRE_INTENSITY = 12;
const FIRE_RANGE = 11;

/** The bronze bell and its clapper, hung from its pivot in the bell tower; turn `rotation.x` to swing it. */
function bell(): THREE.Group {
  const profile = [[0, 0], [0.5, 0], [0.47, 0.1], [0.38, 0.34], [0.3, 0.6], [0.28, 0.74], [0.16, 0.82], [0, 0.84]]
    .map(([r, y]) => new THREE.Vector2(r, y - 0.84));
  const geo = mergeGeometries([
    new THREE.LatheGeometry(profile, 16),
    new THREE.SphereGeometry(0.09, 8, 6).translate(0, -0.7, 0),
  ].map((g) => g.toNonIndexed()))!;
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x8c6a2c, metalness: 0.6, roughness: 0.45, side: THREE.DoubleSide }));
  mesh.name = 'bellBody';
  mesh.castShadow = true;
  const tower = BASE_PROPS.find((p) => p.kind === 'bellTower')!;
  const g = new THREE.Group();
  g.name = 'bell';
  g.position.set(tower.x, BELL_PIVOT, tower.z);
  g.rotation.y = propYaw(tower);
  g.add(mesh);
  return g;
}

// ---------------------------------------------------------------------------------------------------------------
// The cage

/** Height the hatch's leaves lie at, inside the curb; the cage's floor stands there once it is up. */
const LEAF_Y = 0.3;
/** The cage: CAR_HALF m either way of the shaft's middle, CAR_H m tall from its floor. */
const CAR_HALF = 1.02;
export const CAR_H = 2.3;
/** The yoke's top over the cage's: the yoke and its chains stand this far above the top band, the rope's end at its socket. */
export const YOKE_TOP = 0.7;
/** The rope's twist pitch, metres: one turn of a strand along the rope. */
export const ROPE_LAY = 0.09;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
/** Eases in and out: 0 at 0, 1 at 1, 0.5 at 0.5. */
const ease = (x: number): number => {
  const k = clamp01(x);
  return k * k * (3 - 2 * k);
};

/**
 * The hatch `s` s after the cage began to rise (CONFIG.CAGE.riseAt): its leaves slide apart over CAGE.hatch s (`open`
 * 0..1), then the cage comes up the shaft over CAGE.liftSeconds (`lift` 0..1). Before then, and at rest (null), it is
 * shut and the cage is down. Each eases in and out.
 */
export function cagePose(s: number | null): { open: number; lift: number } {
  return poseInto(s, { open: 0, lift: 0 });
}

/** cagePose written into `out`, which it returns: the same numbers with no new object (CageView.pose runs every frame). */
function poseInto(s: number | null, out: { open: number; lift: number }): { open: number; lift: number } {
  if (s === null || !(s > 0)) {
    out.open = 0;
    out.lift = 0;
    return out;
  }
  const { hatch, liftSeconds } = CONFIG.CAGE;
  out.open = ease(s / hatch);
  out.lift = ease((s - hatch) / liftSeconds);
  return out;
}

/** One leaf, in its own frame: an iron plate running in from its outer edge at x = 0, with a lip along its inner one. */
function leafParts(): Part[] {
  // Each leaf runs a hair past the shaft's middle, so the shut pair overlap and no seam of sky shows between them from below.
  const len = SHAFT_HALF + 0.005, deep = 2 * SHAFT_HALF;
  const out = [
    part(box(len, 0.06, deep), IRON, [-len / 2, 0, 0]),
    part(box(0.07, 0.08, deep), 0x2a2b2c, [-len + 0.035, 0.01, 0]),
    part(new THREE.TorusGeometry(0.1, 0.02, 4, 10), 0x55585a, [-len + 0.3, 0.04, 0], [Math.PI / 2, 0, 0]),
  ];
  // Two iron straps laid along the plate (its top is y 0.03), each with a bolt head at both ends.
  for (const z of [-0.7, 0.7]) {
    out.push(part(box(len - 0.12, 0.015, 0.07), 0x44464a, [-len / 2, 0.0375, z]));
    for (const x of [-len + 0.1, -0.1]) out.push(part(box(0.03, 0.009, 0.03), 0x55585a, [x, 0.0495, z]));
  }
  return out;
}

/** A link of a chain, on its line (its long side along it), `turn` radians rolled about that line: an Euler for `part`. */
function linkTurn(dir: THREE.Vector3, turn: number): [number, number, number] {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), turn));
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
  return [e.x, e.y, e.z];
}

/**
 * The cage's iron, from its floor at y = 0, every part a box: corner posts, a top band, bars every 0.3 m, a waist rail,
 * kick plates, a wire grid and rivets on its closed sides, a gate standing open inside, and above it a yoke on four
 * chains. At -z there is a gap to step out of: no bars within 0.45 m of its middle there, and the waist rail, the kick
 * plates and the wire stop at the bars either side of it, so the way out is open from the floor to the top band (R11). The
 * gate stands open, folded inward on the gap's west bar, and never passes x = -0.70. Nothing of the cage goes beyond 1.035 m
 * of its middle. Iron: a plain smooth material.
 */
function carIron(): Part[] {
  const h = CAR_HALF, e = h - 0.05, inner = e - 0.045, out: Part[] = [];
  const add = (w: number, hh: number, d: number, at: readonly [number, number, number]): void => { out.push(part(box(w, hh, d), IRON, at)); };
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(0.09, CAR_H, 0.09, [sx * e, CAR_H / 2, sz * e]);
  for (const s of [-1, 1]) {
    add(2 * h, 0.08, 0.08, [0, CAR_H - 0.04, s * e]);
    add(0.08, 0.08, 2 * h, [s * e, CAR_H - 0.04, 0]);
  }
  add(2 * h, 0.06, 0.06, [0, 1.0, e]); // the waist rail, whole on the closed side
  let gapFrom = -h, gapTo = h; // the bars either side of the way out
  const bars: number[] = [];
  for (let u = -h + 0.3; u < h - 0.2; u += 0.3) {
    bars.push(u);
    for (const s of [-1, 1]) add(0.03, CAR_H, 0.03, [s * e, CAR_H / 2, u]);
    add(0.03, CAR_H, 0.03, [u, CAR_H / 2, e]);
    if (Math.abs(u) <= 0.45) continue;
    add(0.03, CAR_H, 0.03, [u, CAR_H / 2, -e]); // the way out
    if (u < 0) gapFrom = Math.max(gapFrom, u);
    else gapTo = Math.min(gapTo, u);
  }
  // The way out's waist rail: from each corner to the bar at the gap's edge, never across it.
  for (const [a, b] of [[-h, gapFrom], [gapTo, h]]) add(b - a, 0.06, 0.06, [(a + b) / 2, 1.0, -e]);

  // The closed runs of each side, along its length: both ways on x = ±e and z = +e, and at z = -e from each post to the gap's bar.
  const runs: { side: 'x' | 'z'; at: number; from: number; to: number }[] = [
    { side: 'x', at: -e, from: -inner, to: inner }, { side: 'x', at: e, from: -inner, to: inner }, { side: 'z', at: e, from: -inner, to: inner },
    { side: 'z', at: -e, from: -inner, to: gapFrom }, { side: 'z', at: -e, from: gapTo, to: inner },
  ];
  const ups = [-e, ...bars, e]; // the uprights of a whole side, posts and bars
  const ups0 = [-e, gapFrom, ...bars.filter((u) => u >= gapTo), e]; // those of the -z side
  /** A box along a side's run, `len` long at `c`, across it `t` thick, at height `y`, `h` tall, on the side's plane `at + off`. */
  const onRun = (r: (typeof runs)[number], c: number, len: number, hh: number, y: number, t: number, off = 0): void => {
    const p = r.at + Math.sign(r.at) * off;
    if (r.side === 'x') add(t, hh, len, [p, y, c]);
    else add(len, hh, t, [c, y, p]);
  };
  for (const r of runs) {
    const mid = (r.from + r.to) / 2, len = r.to - r.from;
    onRun(r, mid, len, 0.12, 0.14, 0.02, 0.025); // the kick plate, on the bars' outer face
    for (const y of [0.4, 0.6, 0.8]) onRun(r, mid, len, 0.012, y, 0.012); // the wire's horizontals
    const set = r.side === 'z' && r.at < 0 ? ups0 : ups;
    for (let i = 0; i + 1 < set.length; i++) {
      const c = (set[i] + set[i + 1]) / 2;
      if (c < r.from || c > r.to) continue; // this run's own, and never across the gap
      onRun(r, c, 0.012, 0.8, 0.6, 0.012); // and the verticals, midway between the uprights
    }
  }
  // Rivets: on the posts' outer faces and the kick plates' (0.0325 m and less from the middle's 1.0, short of the 1.035 cap).
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0.14, 1.1, 2.1]) {
    add(0.025, 0.025, 0.025, [sx * 1.02, y, sz * e]);
    add(0.025, 0.025, 0.025, [sx * e, y, sz * 1.02]);
  }
  for (const c of [-0.6, 0, 0.6]) for (const sg of [-1, 1]) add(0.025, 0.025, 0.025, [sg * 1.01, 0.14, c]);
  for (const c of [-0.6, 0, 0.6]) add(0.025, 0.025, 0.025, [c, 0.14, 1.01]);
  for (const c of [(-inner + gapFrom) / 2, (gapTo + inner) / 2]) add(0.025, 0.025, 0.025, [c, 0.14, -1.01]);

  // The gate: open, folded inward on the gap's west bar, so it lies in that bar's line (x = gapFrom) from z -0.95 to 0.15.
  const gx = gapFrom, gz0 = -0.95, gz1 = 0.15;
  add(0.03, 1.9, 0.04, [gx, 1.1, gz0 + 0.02]); // the hinge stile
  add(0.03, 1.9, 0.04, [gx, 1.1, gz1 - 0.02]); // the free stile
  for (const y of [0.2, 1.1, 2.0]) add(0.03, 0.04, gz1 - gz0, [gx, y, (gz0 + gz1) / 2]);
  for (let z = gz0 + 0.22; z < gz1 - 0.04; z += 0.2) add(0.02, 1.8, 0.02, [gx, 1.1, z]);
  for (const y of [0.5, 1.7]) add(0.038, 0.1, 0.06, [gx - 0.0045, y, gz0]); // the hinges, on the bar's west side: never past its inner face (x -0.705), so none stands in the gap
  add(0.04, 0.06, 0.07, [gx - 0.002, 1.1, gz1 - 0.02]); // the latch on the free stile

  // The yoke over the cage, and the four chains from its ends to the top corners.
  const yokeBottom = CAR_H + YOKE_TOP - 0.08;
  add(0.8, 0.08, 0.08, [0, CAR_H + YOKE_TOP - 0.04, 0]);
  add(0.1, 0.08, 0.1, [0, CAR_H + YOKE_TOP - 0.04, 0]); // its socket, where the rope ends
  const from = new THREE.Vector3(), to = new THREE.Vector3(), dir = new THREE.Vector3();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    from.set(sx * 0.4, yokeBottom, 0);
    to.set(sx * e, CAR_H, sz * e);
    dir.subVectors(to, from);
    const len = dir.length(), n = Math.round(len / 0.08);
    dir.divideScalar(len);
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) * len) / n;
      out.push(part(box(0.05, 0.015, 0.09), IRON, [from.x + dir.x * t, from.y + dir.y * t, from.z + dir.z * t], linkTurn(dir, i % 2 ? Math.PI / 2 : 0)));
    }
  }
  return out;
}

/** The cage's floor in the hatch's frame: ten planks along x with hair gaps, each its own timber tint (the `wood` slot of the solid kit). */
function carFloor(): THREE.BufferGeometry {
  const h = CAR_HALF, n = 10, gap = 0.004, w = (2 * h - (n - 1) * gap) / n; // 0.2004 across, 0.004 between: ±h exactly
  const tints = [OAK, 0xc9b49c, 0xe2cfb8, 0xbfa88e];
  const s = new Solid().at(new THREE.Matrix4());
  for (let i = 0; i < n; i++) s.box('wood', 0, 0, -h + w / 2 + i * (w + gap), 2 * h, 0.08, w, { color: tints[i % tints.length], band: PLANK_BAND });
  return woodGeometry(s);
}

/** The one mesh of a solid kit that only holds wood: its geometry, non-indexed (the iron beside it in the car is). */
function woodGeometry(s: Solid): THREE.BufferGeometry {
  const mesh = s.meshes(baseMaterials()).find((m) => m.name === 'base:wood')!;
  return mesh.geometry.toNonIndexed();
}

/** Where the crates stand by the hatch, in its frame: the point the crates' geometry is built round. */
const CRATE_CORNER: readonly [number, number, number] = [-5.2, 0, 4.8];
/** Where the crates ride in the car, from the car's floor top: on the floor against the +z bars, the winch side, a metre clear of the way out. */
const LOAD_AT: readonly [number, number, number] = [0, 0.08, 0.6];

/**
 * Three crates in the yard's corner by the hatch, in its frame, on the side away from where an arrival steps out. They
 * are drawn, not solid (nothing in base life adds a box for a prop that comes and goes), so they stand off the worn
 * paths and everything people walk on, by a person's radius or more: in the quarter between the two cross paths, never
 * on them, and tucked into its corner, the grass nearest the hatch, so they read as the cage's load (ruling P2-R37).
 * (tests/render/base.test.ts pins both.) Built round CRATE_CORNER, which is the mesh's origin there; the same mesh rides
 * up in the car by day (CageView.pose), each crate lashed with rope: a strap across its lid's width and one along its depth.
 */
function crateGeometry(): THREE.BufferGeometry {
  const s = new Solid().at(new THREE.Matrix4());
  const [ox, oy, oz] = CRATE_CORNER;
  const crate = (w: number, h: number, d: number, at: readonly [number, number, number], turn: number) => {
    const x = at[0] - ox, y = at[1] - oy, z = at[2] - oz;
    s.box('wood', x, y - h / 2, z, w, h, d, { color: CRATE, turnY: turn });
    // A slat round its middle and its lid's edge, proud of the boards.
    for (const dy of [0, h / 2 - 0.04]) s.box('wood', x, y + dy - 0.03, z, w + 0.02, 0.06, d + 0.02, { color: OAK, band: PLANK_BAND, turnY: turn });
    // The lashings: a strap along the width and one along the depth over the lid, 0.015 proud of it, off the middle each way.
    const sin = Math.sin(turn), cos = Math.cos(turn), lid = y + h / 2 - 0.015;
    const strap = (alongX: boolean, off: number) => {
      const ex = alongX ? 0 : off, ez = alongX ? off : 0;
      s.box('wood', x + ex * cos + ez * sin, lid, z - ex * sin + ez * cos, alongX ? w + 0.02 : 0.03, 0.03, alongX ? 0.03 : d + 0.02, { color: ROPE, band: PLANK_BAND, turnY: turn });
    };
    strap(true, d * 0.25);
    strap(false, -w * 0.25);
  };
  crate(0.7, 0.6, 0.6, [-5.62, 0.3, 4.82], 0.05);
  crate(0.6, 0.55, 0.55, [-4.77, 0.275, 4.79], -0.18);
  crate(0.5, 0.4, 0.5, [-5.57, 0.8, 4.81], 0.32);
  return woodGeometry(s);
}

/** The two leaves: instance index and the side of the shaft it comes from (a constant: setLeaves runs every frame of a rise). */
const LEAF_SIDES: readonly (readonly [number, number])[] = [[0, 1], [1, -1]];

/** The car's depth under the mouth at lift 0: its floor at LEAF_Y - RISE puts the yoke's top 0.05 m below the ground. */
const RISE = LEAF_Y + CAR_H + YOKE_TOP + 0.05;

/** The rope's strands: 8 x 8 diagonal stripes, light and dark, tiling both ways. */
function ropeTwist(): THREE.DataTexture {
  const n = 8, data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const at = (j * n + i) * 4, v = (i + j) % n < n / 2 ? 255 : 215; // the dark strand is only a little darker: it meets the static rope run (render/base/yard) at the sheave
      data[at] = data[at + 1] = data[at + 2] = v;
      data[at + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter; // the repeat runs to hundreds along the rope: mipmaps keep the strands from shimmering
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * What moves at the hatch, drawn in the hatch's frame: its two leaves (one instanced draw), the cage in the shaft, the
 * rope from the pulley down to it, and the crates it brings. pose() sets them for a time; base life (game/baseLife)
 * says which. A leaf slides open by drawing less of itself, from its inner edge, as if it ran in under the curb.
 */
export class CageView extends THREE.Group {
  private readonly leaves: THREE.InstancedMesh;
  private readonly car: THREE.Mesh;
  private readonly rope: THREE.Mesh;
  private readonly crates: THREE.Mesh;
  /** The sheave and the winch's drum, turned with the rope: one mesh in the iron. */
  private readonly wheels: LiftWheels;
  private readonly o = new THREE.Object3D();
  private readonly wood: THREE.MeshStandardMaterial;
  private readonly iron: THREE.MeshStandardMaterial;
  /** The rope's twist (the strands), which rides the car: its repeat follows the rope's length. */
  private readonly ropeMap: THREE.DataTexture;
  /** The pose last drawn, so an unchanged one sends nothing to the GPU. Written in place. */
  private readonly shown = { open: -1, lift: -1, crates: false, load: false };
  /** The pose being drawn: cagePose's numbers, written in place each frame. */
  private readonly now = { open: 0, lift: 0 };

  constructor() {
    super();
    this.name = 'cage';
    const hatch = BASE_PROPS.find((p) => p.kind === 'cage')!;
    this.position.set(hatch.x, 0, hatch.z);
    this.rotation.y = propYaw(hatch);
    // Look C: the timber (the crates, the car's floor) wears the `timber` set, the iron is a plain smooth standard material.
    this.wood = baseMaterials().wood;
    this.iron = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 });
    this.leaves = new THREE.InstancedMesh(mergeParts(leafParts()), this.iron, 2);
    this.leaves.name = 'cageLeaves';
    // The car is one mesh of two groups: its floor (group 0, timber) and its frame (group 1, iron).
    const carGeo = mergeGeometries([carFloor(), mergeParts(carIron(), true)], true);
    this.car = new THREE.Mesh(carGeo, [this.wood, this.iron]);
    this.car.name = 'cageCar';
    this.crates = new THREE.Mesh(crateGeometry(), this.wood);
    this.crates.name = 'cageCrates';
    this.crates.visible = false;
    this.crates.position.set(...CRATE_CORNER); // hidden at the yard's corner from the start, where the clearance tests read it
    this.car.castShadow = this.car.receiveShadow = this.crates.castShadow = this.crates.receiveShadow = true;
    // The rope hangs on the shaft's axis, from the sheave's hanging side down to the yoke's socket; its twisted strands are a map.
    this.ropeMap = ropeTwist();
    this.rope = new THREE.Mesh(new THREE.CylinderGeometry(ROPE_R, ROPE_R, 1, 8).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: ROPE, roughness: 1, map: this.ropeMap }));
    this.rope.name = 'cageRope';
    this.leaves.castShadow = this.leaves.receiveShadow = true;
    this.wheels = new LiftWheels(this.iron);
    this.add(this.leaves, this.car, this.rope, this.crates, this.wheels);
    this.pose(null, false);
    this.leaves.computeBoundingSphere(); // shut, so it holds them however far they open
  }

  /**
   * The hatch `s` s into its rise (cagePose; null at rest), whether the crates stand by it, and whether they ride in the
   * car (the load, `load`: by day, while it rises). They are one mesh: with `crates` it is at the corner by the hatch and
   * that wins over the load; with only `load`, it is on the car's floor against the +z bars and moves with the car, and
   * only while the car is drawn; otherwise it is hidden. Writes in place and sends nothing for an unchanged pose.
   */
  pose(s: number | null, crates: boolean, load = false): void {
    const { open, lift } = poseInto(s, this.now), shown = this.shown;
    const riding = !crates && load && lift > 0;
    if (open !== shown.open) this.setLeaves(open);
    if (open !== shown.open || lift !== shown.lift) {
      this.car.visible = lift > 0;
      // The rise starts the whole car, its yoke too, under the mouth: nothing shows above the dark before the car would.
      this.setCar(LEAF_Y - RISE * (1 - lift), open <= 0, 0.02); // the rope reaches the dark as soon as the leaves part, car or none
    }
    if (crates !== shown.crates || riding !== shown.load || (riding && lift !== shown.lift)) {
      if (crates) this.crates.position.set(...CRATE_CORNER);
      else this.crates.position.set(LOAD_AT[0], this.car.position.y + LOAD_AT[1], LOAD_AT[2]);
    }
    this.crates.visible = crates || riding;
    shown.open = open;
    shown.lift = lift;
    shown.crates = crates;
    shown.load = riding;
  }

  /**
   * The cage as a story scene films it: `lift` 0 has its floor SHAFT_DEPTH m down the shaft and 1 has it up at the
   * ground, rising evenly; `hatch` 0 is the leaves shut and 1 is them open. The cage is always drawn (the shaft's own
   * walls, render/shaft, are what the camera sees it in). The crates are left as they are. The next pose() redraws.
   */
  storyPose(lift: number, hatch: number): void {
    const l = clamp01(lift), h = clamp01(hatch);
    this.setLeaves(h);
    this.car.visible = true;
    this.setCar(LEAF_Y - SHAFT_DEPTH * (1 - l), h < 1, -Infinity); // the rope runs down the shaft to it
    this.shown.open = -1;
    this.shown.lift = -1;
  }

  /** The leaves `open` (0..1) of the way apart. */
  private setLeaves(open: number): void {
    const o = this.o;
    for (const [i, side] of LEAF_SIDES) {
      o.position.set(side * SHAFT_HALF, LEAF_Y, 0);
      o.rotation.set(0, side === 1 ? 0 : Math.PI, 0);
      o.scale.set(Math.max(1e-3, 1 - open), 1, 1);
      o.updateMatrix();
      this.leaves.setMatrixAt(i, o.matrix);
    }
    this.leaves.instanceMatrix.needsUpdate = true;
    this.leaves.visible = open < 1;
  }

  /**
   * The cage's floor at `y`, and the rope from the sheave down to its yoke's top (but no lower than `ropeFloor`): with the
   * cage out of sight, to the leaves or into the dark.
   */
  private setCar(y: number, leavesShut: boolean, ropeFloor: number): void {
    this.car.position.y = y;
    const bottom = this.car.visible ? Math.max(ropeFloor, y + CAR_H + YOKE_TOP) : leavesShut ? LEAF_Y + 0.03 : 0.02;
    this.rope.position.y = bottom;
    this.rope.scale.y = PULLEY_Y - bottom;
    this.ropeMap.repeat.set(3, (PULLEY_Y - bottom) / ROPE_LAY); // the strands ride with the car
    this.wheels.turn(LEAF_Y - y); // the rope paid out past the car's top stop
  }

  /** Frees its geometries and materials. */
  dispose(): void {
    for (const m of [this.leaves, this.car, this.rope, this.crates]) m.geometry.dispose();
    this.wheels.dispose();
    this.wood.dispose();
    this.iron.dispose();
    (this.rope.material as THREE.Material).dispose();
    this.ropeMap.dispose();
    this.leaves.dispose();
  }
}

/**
 * Everything in the base: look C composed (render/base/compose: the houses, the yard things, the forest, the grass, the
 * paths and the fire's flames and air), the bell, and the campfire's light, the base's only light. update() moves the
 * wind and makes the fire flicker. What moves at the hatch (CageView), the crops and the goats are drawn apart.
 */
export class BaseProps extends THREE.Group {
  readonly fire: THREE.PointLight;
  /** The bell, hung from its pivot (Phase 2 rings it at dusk). */
  readonly bell: THREE.Group;
  private readonly look: BaseLook;

  // The legacy textures are no longer worn here: look C wears the session's texture sets (gfx/surfaces).
  constructor(_tex: Textures) {
    super();
    this.name = 'base';
    const fire = BASE_PROPS.find((p) => p.kind === 'campfire')!;
    this.fire = new THREE.PointLight(0xff9a4a, FIRE_INTENSITY, FIRE_RANGE, 2);
    this.fire.name = 'campfireLight';
    this.fire.castShadow = false;
    this.fire.position.set(fire.x, 0.9, fire.z);

    this.bell = bell();
    this.look = composeBase();
    this.add(this.look, this.bell, this.fire);
  }

  /**
   * The first `count` trees of FELL_ORDER stand as stumps, the rest as trees (the people block's `felled`; a count
   * past them all fells them all). Their boxes stay in BASE_SOLIDS either way.
   */
  setFelled(count: number): void {
    this.look.forest.fell(count);
  }

  /** Paints the day's words on the duty board (and leaves the Chart House map's as it is); the same words twice paint nothing. */
  showDutyBoard(words: DutyBoardWords): void {
    this.look.words.show(words);
  }

  /**
   * The wind and the fire at `seconds` of real time: the same second always looks the same (no chance in it), and the
   * light breathes with the flames, which read the same time from the wind's uniform. Writes two numbers; makes nothing.
   */
  update(seconds: number): void {
    setWindTime(seconds);
    this.fire.intensity = FIRE_INTENSITY * fireFlicker(seconds);
  }
}

export function buildBase(tex: Textures): BaseProps {
  return new BaseProps(tex);
}
