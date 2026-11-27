import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config';
import {
  BASE_PATHS, BASE_PROPS, BEDROLL_ANCHOR, BED_OFFSET, SHELTER, SHELTER_WALL, TREES, frontOf, type BaseProp,
} from '../core/baseLayout';
import type { Dir } from '../core/grid';
import { FELL_ORDER } from '../people/duties';
import { PLACE_SLOTS, placeSpot } from '../people/places';
import { SEAT } from './characters';
import { mergeParts, part, partsMaterial, partsMesh, type Part } from './props';
import { SHAFT_DEPTH } from './shaft';
import { TEXTURE_METRES, type Textures } from './textures';

// The base (spec §5.3), built in code from core/baseLayout: stone and timber buildings with pitched roofs, the hatch
// and its headframe, the pen, the fields' soil, the bell tower, the campfire, the worn paths and the forest. Every
// building is drawn in its own frame (x along its front, +z out of it, y up) and turned into place; all of them merge
// into one stone mesh and one flat-coloured mesh, so the whole base is a handful of draws. What grows in the fields
// changes with their beds, so it is drawn apart (render/crops); so is what moves at the hatch, its leaves, the cage,
// its rope and the crates it brings (CageView).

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
const SOIL = 0x4e3a28;
export const SOIL_RIDGE = 0x644a32;
const DIRT = 0x7d6a4e;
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
/** The pulley's axle height, and the rope's line beside it (render/base CageView). */
const PULLEY_Y = 4.05;
const ROPE_X = 0.3;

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

const FIRE_INTENSITY = 9;
const FIRE_RANGE = 11;

/** The bedroll, laid across the shelter by its back wall, BED_OFFSET behind where it is used (BEDROLL_ANCHOR). */
function bedroll(): THREE.Mesh {
  const anchor = new THREE.Vector3(BEDROLL_ANCHOR.x, 0, BEDROLL_ANCHOR.z).applyMatrix4(frameMatrix(SHELTER).invert());
  const bz = anchor.z - BED_OFFSET;
  const parts = [
    part(box(1.9, 0.06, 0.8), 0x5d5242, [0, 0.03, bz]),
    part(box(1.25, 0.1, 0.82), 0x7a3b2e, [0.2, 0.09, bz]),
    part(box(0.42, 0.14, 0.58), 0xcfc3a5, [-0.68, 0.13, bz]),
    part(new THREE.CylinderGeometry(0.13, 0.13, 0.78, 10), 0x6a3226, [0.86, 0.15, bz], [Math.PI / 2, 0, 0]),
  ];
  const m = frameMatrix(SHELTER);
  for (const q of parts) q.geo.applyMatrix4(m);
  return partsMesh('bedroll', parts, partsMaterial());
}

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

/** A felled tree's stump: its trunk this tall, its foot the same. */
const STUMP = 0.4;

/**
 * The forest: one instanced trunk and one instanced canopy for every tree, its foot the trunk's collision circle.
 * `fell(count)` makes the first `count` trees of FELL_ORDER stumps (a trunk STUMP m tall, the canopy gone) and stands
 * the rest up again; a stump keeps its box in BASE_SOLIDS, so collision never changes.
 */
function trees(): { meshes: THREE.InstancedMesh[]; fell: (count: number) => void } {
  // Eight sides: the foot reaches its radius along x and z, so it fills the trunk's square box at the middle of each side.
  const trunkGeo = new THREE.CylinderGeometry(0.6, 1, 1, 8).translate(0, 0.5, 0);
  // A pine of three cones, in units of the tree's height (y) and its canopy's radius (x, z); the lowest boughs at 0.3.
  const canopyGeo = mergeGeometries([
    new THREE.ConeGeometry(1, 0.4, 7).translate(0, 0.5, 0),
    new THREE.ConeGeometry(0.76, 0.36, 7).translate(0, 0.68, 0),
    new THREE.ConeGeometry(0.5, 0.32, 7).translate(0, 0.84, 0),
  ].map((g) => g.toNonIndexed()))!;
  const n = TREES.length;
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }), n);
  const canopies = new THREE.InstancedMesh(canopyGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), n);
  trunks.name = 'treeTrunks';
  canopies.name = 'treeCanopies';
  const o = new THREE.Object3D(), c = new THREE.Color();
  const greens = [0x3d5e34, 0x4a6b3a, 0x36552f, 0x557544];
  /** Tree `i`'s trunk `tall` m high (its own height, or a stump's), and its canopy `canopy` times its own size. */
  const place = (i: number, tall: number | null, canopy: number) => {
    const t = TREES[i], h = 9 + 5 * jitter(i, 3) + (t.r - 0.25) * 12;
    o.position.set(t.x, 0, t.z);
    o.rotation.set(0, jitter(i, 5) * Math.PI * 2, 0);
    o.scale.set(t.r, tall ?? h * 0.5, t.r);
    o.updateMatrix();
    trunks.setMatrixAt(i, o.matrix);
    const cr = (2.2 + 1.3 * jitter(i, 11)) * canopy;
    o.scale.set(cr, h * canopy, cr);
    o.updateMatrix();
    canopies.setMatrixAt(i, o.matrix);
  };
  TREES.forEach((_, i) => {
    place(i, null, 1);
    trunks.setColorAt(i, c.setHex(0x5a4330).offsetHSL(0, 0, (jitter(i, 9) - 0.5) * 0.06));
    canopies.setColorAt(i, c.setHex(greens[Math.floor(jitter(i, 13) * greens.length)]));
  });
  for (const m of [trunks, canopies]) {
    m.receiveShadow = true;
    m.computeBoundingSphere();
  }
  canopies.castShadow = true;
  let down = 0;
  const fell = (count: number) => {
    const to = Math.max(0, Math.min(FELL_ORDER.length, Math.floor(count)));
    if (to === down) return;
    for (let k = Math.min(down, to); k < Math.max(down, to); k++) {
      if (k < to) place(FELL_ORDER[k], STUMP, 0);
      else place(FELL_ORDER[k], null, 1);
    }
    down = to;
    trunks.instanceMatrix.needsUpdate = canopies.instanceMatrix.needsUpdate = true;
  };
  return { meshes: [trunks, canopies], fell };
}

/** A fire seat's log: LOG_RADIUS round, LOG_LENGTH long, its flat top SEAT.height up. */
const LOG_RADIUS = 0.13;
const LOG_LENGTH = 0.85;

/**
 * The fire ring's seats (ruling P2-R15): a log under every campfire slot's sitter, SEAT.behind back from their feet and
 * across their back, so the held sit pose rests on it. One instanced draw; it casts no shadow and is not solid (not in
 * BASE_SOLIDS), so it never touches collision or the walk graph.
 */
function fireSeats(): THREE.InstancedMesh {
  // Eight sides turned half a side, so a face lies flat on top; the log's length along x, its top at SEAT.height.
  const geo = new THREE.CylinderGeometry(LOG_RADIUS, LOG_RADIUS, LOG_LENGTH, 8, 1, false, Math.PI / 8).rotateZ(Math.PI / 2);
  geo.computeBoundingBox();
  geo.translate(0, SEAT.height - geo.boundingBox!.max.y, 0);
  const n = PLACE_SLOTS.campfire;
  const seats = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: TIMBER, roughness: 0.95, flatShading: true }), n);
  seats.name = 'fireSeats';
  const o = new THREE.Object3D();
  for (let i = 0; i < n; i++) {
    const s = placeSpot('campfire', i);
    // Their facing is (sin yaw, -cos yaw); the log lies across it, turned a little either way so the ring looks laid by hand.
    o.position.set(s.x - Math.sin(s.yaw) * SEAT.behind, 0, s.z + Math.cos(s.yaw) * SEAT.behind);
    o.rotation.set(0, -s.yaw + (jitter(i, 17) - 0.5) * 0.12, 0);
    o.updateMatrix();
    seats.setMatrixAt(i, o.matrix);
  }
  seats.receiveShadow = true;
  seats.computeBoundingSphere();
  return seats;
}

/** The worn paths (BASE_PATHS) as one flat mesh just above the grass. */
function paths(): THREE.Mesh {
  const geo = mergeGeometries(BASE_PATHS.map((b) => new THREE.PlaneGeometry(b.maxX - b.minX, b.maxZ - b.minZ)
    .rotateX(-Math.PI / 2).translate((b.minX + b.maxX) / 2, 0, (b.minZ + b.maxZ) / 2)))!;
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    color: DIRT, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  mesh.name = 'basePaths';
  mesh.position.y = 0.006;
  mesh.receiveShadow = true;
  return mesh;
}

// ---------------------------------------------------------------------------------------------------------------
// The cage

/** Height the hatch's leaves lie at, inside the curb; the cage's floor stands there once it is up. */
const LEAF_Y = 0.3;
/** The cage: CAR_HALF m either way of the shaft's middle, CAR_H m tall from its floor. */
const CAR_HALF = 1.02;
const CAR_H = 2.3;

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
  if (s === null || !(s > 0)) return { open: 0, lift: 0 };
  const { hatch, liftSeconds } = CONFIG.CAGE;
  return { open: ease(s / hatch), lift: ease((s - hatch) / liftSeconds) };
}

/** One leaf, in its own frame: an iron plate running in from its outer edge at x = 0, with a lip along its inner one. */
function leafParts(): Part[] {
  // Each leaf runs a hair past the shaft's middle, so the shut pair overlap and no seam of sky shows between them from below.
  const len = SHAFT_HALF + 0.005, deep = 2 * SHAFT_HALF;
  return [
    part(box(len, 0.06, deep), IRON, [-len / 2, 0, 0]),
    part(box(0.07, 0.08, deep), 0x2a2b2c, [-len + 0.035, 0.01, 0]),
    part(new THREE.TorusGeometry(0.1, 0.02, 4, 10), 0x55585a, [-len + 0.3, 0.04, 0], [Math.PI / 2, 0, 0]),
  ];
}

/** The cage, from its floor at y = 0: a plank floor, corner posts, a top frame and bars, with a gap to step out of at -z. */
function carParts(): Part[] {
  const h = CAR_HALF, out: Part[] = [part(box(2 * h, 0.08, 2 * h), TIMBER_DARK, [0, 0.04, 0])];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(part(box(0.09, CAR_H, 0.09), IRON, [sx * (h - 0.05), CAR_H / 2, sz * (h - 0.05)]));
  for (const s of [-1, 1]) {
    out.push(part(box(2 * h, 0.08, 0.08), IRON, [0, CAR_H - 0.04, s * (h - 0.05)]));
    out.push(part(box(0.08, 0.08, 2 * h), IRON, [s * (h - 0.05), CAR_H - 0.04, 0]));
    out.push(part(box(2 * h, 0.06, 0.06), IRON, [0, 1.0, s * (h - 0.05)]));
  }
  out.push(part(box(0.08, 0.08, 2 * h), IRON, [ROPE_X, CAR_H - 0.04, 0])); // the beam the rope is hooked to
  for (let u = -h + 0.3; u < h - 0.2; u += 0.3) {
    for (const s of [-1, 1]) out.push(part(box(0.03, CAR_H, 0.03), IRON, [s * (h - 0.05), CAR_H / 2, u]));
    out.push(part(box(0.03, CAR_H, 0.03), IRON, [u, CAR_H / 2, h - 0.05]));
    if (Math.abs(u) > 0.45) out.push(part(box(0.03, CAR_H, 0.03), IRON, [u, CAR_H / 2, -(h - 0.05)])); // the way out
  }
  return out;
}

/**
 * Three crates in the yard's corner by the hatch, in its frame, on the side away from where an arrival steps out. They
 * are drawn, not solid (nothing in base life adds a box for a prop that comes and goes), so they stand off the worn
 * paths and everything people walk on, by a person's radius or more: in the quarter between the two cross paths, never
 * on them, and tucked into its corner, the grass nearest the hatch, so they read as the cage's load (ruling P2-R37).
 * (tests/render/base.test.ts pins both.)
 */
function crateParts(): Part[] {
  const out: Part[] = [];
  const crate = (w: number, h: number, d: number, at: readonly [number, number, number], turn: number) => {
    out.push(part(box(w, h, d), TIMBER_LIGHT, at, [0, turn, 0]));
    // A slat round its middle and its lid's edge, proud of the boards.
    for (const y of [0, h / 2 - 0.04]) out.push(part(box(w + 0.02, 0.06, d + 0.02), TIMBER, [at[0], at[1] + y, at[2]], [0, turn, 0]));
  };
  crate(0.7, 0.6, 0.6, [-5.62, 0.3, 4.82], 0.05);
  crate(0.6, 0.55, 0.55, [-4.77, 0.275, 4.79], -0.18);
  crate(0.5, 0.4, 0.5, [-5.57, 0.8, 4.81], 0.32);
  return out;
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
  private readonly o = new THREE.Object3D();
  /** The pose last drawn, so an unchanged one sends nothing to the GPU. */
  private shown = { open: -1, lift: -1, crates: false };

  constructor() {
    super();
    this.name = 'cage';
    const hatch = BASE_PROPS.find((p) => p.kind === 'cage')!;
    this.position.set(hatch.x, 0, hatch.z);
    this.rotation.y = propYaw(hatch);
    const material = partsMaterial();
    this.leaves = new THREE.InstancedMesh(mergeParts(leafParts()), material, 2);
    this.leaves.name = 'cageLeaves';
    this.car = partsMesh('cageCar', carParts(), material);
    this.crates = partsMesh('cageCrates', crateParts(), material);
    this.rope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1, 5).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: ROPE, roughness: 1 }));
    this.rope.name = 'cageRope';
    this.rope.position.x = ROPE_X;
    this.leaves.castShadow = this.leaves.receiveShadow = true;
    this.add(this.leaves, this.car, this.rope, this.crates);
    this.pose(null, false);
    this.leaves.computeBoundingSphere(); // shut, so it holds them however far they open
  }

  /** The hatch `s` s into its rise (cagePose; null at rest), and whether the crates stand by it. */
  pose(s: number | null, crates: boolean): void {
    const { open, lift } = cagePose(s), shown = this.shown;
    if (open !== shown.open) this.setLeaves(open);
    if (open !== shown.open || lift !== shown.lift) {
      this.car.visible = lift > 0;
      this.setCar(LEAF_Y - (LEAF_Y + CAR_H + 0.05) * (1 - lift), open < 1, 0.02);
    }
    this.crates.visible = crates;
    this.shown = { open, lift, crates };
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
    this.shown = { open: -1, lift: -1, crates: this.shown.crates };
  }

  /** The leaves `open` (0..1) of the way apart. */
  private setLeaves(open: number): void {
    const o = this.o;
    for (const [i, side] of [[0, 1], [1, -1]] as const) {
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
   * The cage's floor at `y`, and the rope from the pulley down to its top (but no lower than `ropeFloor`): with the
   * cage out of sight, to the leaves or into the dark.
   */
  private setCar(y: number, leavesShut: boolean, ropeFloor: number): void {
    this.car.position.y = y;
    const bottom = this.car.visible ? Math.max(ropeFloor, y + CAR_H) : leavesShut ? LEAF_Y + 0.03 : 0.02;
    this.rope.position.y = bottom;
    this.rope.scale.y = PULLEY_Y - bottom;
  }

  /** Frees its geometries and materials. */
  dispose(): void {
    for (const m of [this.leaves, this.car, this.rope, this.crates]) m.geometry.dispose();
    (this.leaves.material as THREE.Material).dispose();
    (this.rope.material as THREE.Material).dispose();
    this.leaves.dispose();
  }
}

/** Everything in the base. update() makes the campfire flicker. */
export class BaseProps extends THREE.Group {
  readonly fire: THREE.PointLight;
  /** The bell, hung from its pivot (Phase 2 rings it at dusk). */
  readonly bell: THREE.Group;
  private readonly flames: THREE.Mesh;
  private readonly fell: (count: number) => void;

  constructor(tex: Textures) {
    super();
    this.name = 'base';
    const stone: Part[] = [], plain: Part[] = [];
    for (const p of BASE_PROPS) {
      const parts = propParts(p);
      stone.push(...parts.stone);
      plain.push(...parts.plain);
    }
    const stoneMesh = partsMesh('baseStone', stone, new THREE.MeshStandardMaterial({ map: tex.stone, vertexColors: true, roughness: 0.92 }), true);
    const plainMesh = partsMesh('baseTimber', plain, partsMaterial());

    const fire = BASE_PROPS.find((p) => p.kind === 'campfire')!;
    this.flames = new THREE.Mesh(
      mergeGeometries([
        new THREE.ConeGeometry(0.3, 0.95, 7).translate(0, 0.47, 0),
        new THREE.ConeGeometry(0.2, 0.65, 7).translate(0.16, 0.32, 0.1),
        new THREE.ConeGeometry(0.18, 0.6, 7).translate(-0.14, 0.3, -0.1),
      ])!,
      new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.flames.name = 'flames';
    this.flames.position.set(fire.x, 0.1, fire.z);
    this.fire = new THREE.PointLight(0xff9a4a, FIRE_INTENSITY, FIRE_RANGE, 2);
    this.fire.name = 'campfireLight';
    this.fire.castShadow = false;
    this.fire.position.set(fire.x, 0.9, fire.z);

    this.bell = bell();
    const forest = trees();
    this.fell = forest.fell;
    this.add(paths(), stoneMesh, plainMesh, bedroll(), this.bell, ...forest.meshes, fireSeats(), this.flames, this.fire);
  }

  /**
   * The first `count` trees of FELL_ORDER stand as stumps, the rest as trees (the people block's `felled`; a count
   * past them all fells them all). Their boxes stay in BASE_SOLIDS either way.
   */
  setFelled(count: number): void {
    this.fell(count);
  }

  /** Flicker for the fire at `seconds` of real time. Cosmetic, so Math.random is allowed. */
  update(seconds: number): void {
    const f = 0.5 + 0.22 * Math.sin(seconds * 11.3) + 0.14 * Math.sin(seconds * 23.7 + 1.1) + 0.14 * Math.random();
    this.fire.intensity = FIRE_INTENSITY * (0.75 + 0.4 * f);
    this.flames.scale.set(1, 0.75 + 0.5 * f, 1);
  }
}

export function buildBase(tex: Textures): BaseProps {
  return new BaseProps(tex);
}
