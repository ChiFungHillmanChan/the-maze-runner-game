import * as THREE from 'three';
import { BASE_PROPS, SHELTER_WALL, type BaseProp } from '../../core/baseLayout';
import type { Aware } from '../gfx/aware';
import { OAK, PLANK_BAND, type BaseMaterials } from './materials';
import { windowGlow } from './pure/glow';
import { Solid, frameOf, type ShapeOpts, type Slot } from './solid';
import type { Quad, Vec3 } from './vec3';

// The base's houses in look C (the approved mockup's `cottage`): a stone plinth; walls of plaster set back between an oak
// frame (corner posts, sill and head beams, studs and a rail), or of planks for the workshop; plank doors on a stone
// threshold, framed windows of glass with a sill (and a box of flowers under the front ones), a lamp by each door; a
// pitched roof of tile or thatch with a ridge, barge boards and an overhang above head height; stone chimneys. The open
// shelter and the stone bell tower are their own. Each house keeps today's footprint, door side, role and (within 0.5 m)
// height, and its own roof rise (P17). All of it goes on one Solid, so the whole base's houses are one mesh per slot.
//
// Every house is built in its prop's frame (x along its front, +z out of it); each wall's things in a frame of that wall
// (x to the right seen from outside, z out of its plaster face), so a window or a stud is written once for any wall.

export const HOUSE_KINDS = ['cookhouse', 'healer', 'workshop', 'chartHouse', 'bellTower', 'hut', 'shelter'] as const;
export type HouseKind = (typeof HOUSE_KINDS)[number];

/** Height of the bell's hanging point: render/base.ts's own BELL_PIVOT (a test pins them together). */
export const BELL_PIVOT = 12.08;
/**
 * A door's leaf, and the stone threshold it stands on: 2.05 m clear, so the tallest of the people (about 1.80 m with the
 * walk's head bob, the re-baked 1.75 m on average) passes with a quarter metre to spare. The opening's head is 2.2 m up.
 */
export const DOOR_H = 2.05;
export const THRESHOLD = 0.15;
/** The Chart House's map, the healer's sign, and the flowers in the window boxes (vertex colours, sRGB as written). */
export const PARCHMENT = 0xd8c9a0;
export const SIGN_GREEN = 0x5f8a4a;
export const FLOWERS: readonly number[] = [0xff6b8b, 0xffd84a, 0xf4f0e8, 0xff8a3a];

/** The stone plinth's height, and how far it stands proud of the walls. */
export const PLINTH = 0.55;
const LEDGE = 0.12;
/** The walls' plaster face stands this far inside the footprint, so beams and the door stay within 0.12 m of it. */
const INSET = 0.1;
/** How far the plinth's face stands outside the footprint: what is fixed to a house's foot is placed from it (the box's staple). */
export const PLINTH_FACE = LEDGE - INSET;
/** Posts, sill and head beams; studs and the rail. Every member stands PROUD of the plaster and is sunk SUNK into it. */
const BEAM = 0.2;
const STUD = 0.16;
const PROUD = 0.04;
const SUNK = 0.08;
/** Studs stand about this far apart, and the rail runs at this height, under the windows. */
const BAY = 1.4;
const RAIL: Range = [1.05, 1.21];
/** A door's jambs and lintel, how far its leaf stands out of the wall, and the width of its planks. */
const JAMB = 0.14;
const LINTEL = 0.2;
const LEAF_OUT = 0.06;
const DOOR_PLANK = 0.2;
/** A window's frame, and its pane's distance out of the plaster. */
const FR = 0.09;
const PANE_Z = 0.02;
/** Open shutters, flat to the wall either side of a window (the mockup's windowAt): their thickness and how far out they stand. */
const SHUTTER_T = 0.05;
const SHUTTER_OUT = 0.015;
/** The lamp: a glass box LAMP a side, its middle LAMP_Y up and LAMP_OUT out, LAMP_SIDE beyond the door's jamb. */
const LAMP = 0.18;
const LAMP_Y = 2.36;
const LAMP_OUT = 0.24;
const LAMP_SIDE = 0.35;
/** The roof: its overhang past the eaves, its thickness as tile or thatch; the solid kit's overhang past the gables. */
const OVER = 0.5;
const TILE_T = 0.14;
const THATCH_T = 0.3;
const GABLE_OVER = 0.35;
/**
 * The chimney: its stack and cap, a side; how far its stack rises over the ridge (the mockup's stands 1.6 m over it, its
 * pots' tops 2.2 m); its cap's and pots' heights.
 */
const STACK = 0.9;
const CAP = 1.1;
const OVER_RIDGE = 1.5;
const CAP_H = 0.1;
const POT = 0.22;
/** The timber set's planks: 2 m a copy, five planks (render/gfx/paint/buildingSets.ts). */
const PLANK_PITCH = 0.4;

const IRON = 0x3a3c3e;
const SOIL = 0x4e3a28;
const PALE = 0xece6d6;
const DARK_OAK = 0x9c8068;
const DOOR = 0xf0e0d0;
/** The shutters' planks (the mockup's M.shutter). */
export const SHUTTER = 0x8a9e86;
const PLANKS = 0xf2ece4;
const LEAVES: readonly number[] = [0x4f7a3a, 0x5f8a45];
const HERBS: readonly number[] = [0x6f9a4a, 0x8a9a5a, 0x8a7aa8, 0xa89a5a];

type Range = readonly [number, number];
type Side = 'front' | 'back' | 'left' | 'right';
const SIDES: readonly Side[] = ['front', 'back', 'left', 'right'];

/** A window on a wall: its pane's middle `u` along the wall and `y` up, `w` × `h`; a flower box and open shutters if asked. */
interface Win { readonly u: number; readonly y: number; readonly w: number; readonly h: number; readonly flowers?: boolean; readonly shutters?: boolean }
/** A part of a wall (u0..u1 along it, y0..y1 up it) the frame's studs and rail keep out of. */
interface Area { readonly u0: number; readonly u1: number; readonly y0: number; readonly y1: number }
/** One wall's windows, the areas kept clear, and anything else on it, built in the wall's frame. */
interface Face { readonly windows?: readonly Win[]; readonly keep?: readonly Area[]; readonly extra?: (s: Solid) => void }
/** The door in the middle of the front: its width (both leaves together), its leaves, height and colour. */
interface Door { readonly w: number; readonly leaves?: 1 | 2; readonly h?: number; readonly color?: number }
/** A cottage: its walls `wallH` over the plinth, its roof's rise, door, lamp side (1 right of the door), walls and chimney. */
interface Cottage {
  readonly wallH: number;
  readonly walls: 'plaster' | 'planks';
  readonly wallColor?: number;
  readonly roof: 'tile' | 'thatch';
  readonly roofColor?: number;
  readonly rise: number;
  readonly door: Door;
  readonly lamp: 1 | -1;
  readonly faces: Partial<Record<Side, Face>>;
  /** The rail through the walls (the plank-walled workshop has none). */
  readonly rails?: boolean;
  /** A chimney astride the ridge at this end (1 the right end, seen from the front). */
  readonly chimney?: 1 | -1;
}

/**
 * The runners' map board on the Chart House front (today's, base.ts): x0, y0, x1, y1 on the 1.9 × 1.3 m parchment, from its
 * middle. Exported so the painted map (render/base/words.ts) draws the same lines.
 */
export const MAP_LINES: readonly (readonly [number, number, number, number])[] = [
  [-0.8, 0.5, 0.2, 0.5], [0.4, 0.5, 0.8, 0.5], [-0.8, -0.5, 0.8, -0.5], [-0.8, -0.5, -0.8, 0.5], [0.8, -0.5, 0.8, 0.5],
  [-0.5, 0.2, 0.5, 0.2], [-0.5, -0.2, -0.5, 0.2], [0.2, -0.2, 0.2, 0.2], [-0.2, -0.5, -0.2, -0.05], [0.5, -0.2, 0.5, 0.5],
];
/** The map board: its middle on the front, right of the door. */
const MAP_U = 2.6;
const MAP_Y = 1.75;
/** The Chart House's parchment, in metres: the sheet the map is drawn on, and the size the painted chart (render/base/words.ts) scales by. */
export const MAP_SHEET = { w: 1.9, h: 1.3 } as const;
/** The runners' board on the Chart House's east end (render/runnerProps: 1.7 × 1.2, its middle 1.75 m up). */
const RUNNER_BOARD: Area = { u0: -0.95, u1: 0.95, y0: 1.05, y1: 2.45 };

// ---------------------------------------------------------------------------------------------------------------
// Small parts

/** A cheap hash in 0..1 for cosmetic jitter (the flowers): the same every build. */
const jitter = (a: number, b: number): number => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

/** A box spanning x0..x1, y0..y1 and z0..z1 in the current frame; nothing at all when it has no size. */
function span(s: Solid, slot: Slot, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, o: ShapeOpts = {}): void {
  if (x1 - x0 < 1e-6 || y1 - y0 < 1e-6 || z1 - z0 < 1e-6) return;
  s.box(slot, (x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, o);
}

/** The band of the timber's plank `k` (0..4): a beam cut from one plank, its grain along its length. */
const plank = (k: number): Range => {
  const i = ((Math.floor(k) % 5) + 5) % 5;
  return [PLANK_BAND[0] + PLANK_PITCH * i, PLANK_BAND[1] + PLANK_PITCH * i];
};

/** Oak cut from one plank, which plank by where it stands, so neighbouring beams' grain differs. */
const oak = (x: number, y: number, z: number, color = OAK): ShapeOpts => ({ band: plank(Math.abs(x * 3.7 + y * 1.3 + z * 2.9)), color });

/** An oak member spanning the box. */
function oakSpan(s: Solid, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color = OAK): void {
  span(s, 'wood', x0, x1, y0, y1, z0, z1, oak((x0 + x1) / 2, y0, (z0 + z1) / 2, color));
}

/** [a, b] less every cut, as the pieces left longer than `min`. */
function pieces(a: number, b: number, cuts: readonly Range[], min = 0.05): Range[] {
  let out: Range[] = [[a, b]];
  for (const [c0, c1] of cuts) {
    out = out.flatMap(([p0, p1]): Range[] => (c1 <= p0 || c0 >= p1 ? [[p0, p1]] : [[p0, Math.min(p1, c0)], [Math.max(p0, c1), p1]]));
  }
  return out.filter(([p0, p1]) => p1 - p0 > min);
}

/** The frame of one wall of a house `W` × `D` (half sizes of its plaster): x to the right seen from outside, z out of it. */
function faceFrame(F: THREE.Matrix4, side: Side, W: number, D: number): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  if (side === 'front') m.makeTranslation(0, 0, D);
  else if (side === 'back') m.makeRotationY(Math.PI).setPosition(0, 0, -D);
  else if (side === 'right') m.makeRotationY(Math.PI / 2).setPosition(W, 0, 0);
  else m.makeRotationY(-Math.PI / 2).setPosition(-W, 0, 0);
  return F.clone().multiply(m);
}

/** The stone plinth round walls W × D (half sizes), cut at the door (`door` either side of the middle) down to the threshold. */
function plinth(s: Solid, W: number, D: number, door: number): void {
  const X = W + LEDGE, Z = D + LEDGE, back = D - 0.1;
  span(s, 'stone', -X, X, 0, PLINTH, -Z, back);
  span(s, 'stone', -X, -door, 0, PLINTH, back, Z);
  span(s, 'stone', door, X, 0, PLINTH, back, Z);
  span(s, 'stone', -door, door, 0, THRESHOLD, back, Z);
}

/** Half the door's opening, jambs included. */
const doorHalf = (d: Door): number => d.w / 2 + JAMB;

/** The door in the middle of a wall (its frame): plank leaves on the threshold, jambs and a lintel; the area it fills. */
function doorAt(s: Solid, d: Door): Area {
  const dw = d.w, dh = d.h ?? DOOR_H, leaves = d.leaves ?? 1, foot = THRESHOLD, head = foot + dh, colour = d.color ?? DOOR;
  oakSpan(s, -dw / 2 - JAMB, -dw / 2, foot, head, -SUNK, 0.08);
  oakSpan(s, dw / 2, dw / 2 + JAMB, foot, head, -SUNK, 0.08);
  const reach = dw / 2 + JAMB + 0.1;
  oakSpan(s, -reach, reach, head, head + LINTEL, -SUNK, 0.08);
  for (let l = 0; l < leaves; l++) {
    const l0 = leaves === 1 || l === 0 ? -dw / 2 : 0.01, l1 = leaves === 1 || l === 1 ? dw / 2 : -0.01;
    const n = Math.max(2, Math.round((l1 - l0) / DOOR_PLANK)), pw = (l1 - l0) / n;
    // Upright planks, every other one a little less proud, so the joints read.
    for (let i = 0; i < n; i++) span(s, 'wood', l0 + i * pw, l0 + (i + 1) * pw, foot, head, -0.02, LEAF_OUT - (i % 2) * 0.008, { band: plank(i + 2 * l), color: colour });
    if (leaves === 2) {
      // A wide leaf: two ledges across it and a brace between, rising from the hinge side.
      const yb = foot + 0.35, yt = head - 0.45;
      for (const y of [yb, yt]) oakSpan(s, l0 + 0.06, l1 - 0.06, y, y + 0.14, LEAF_OUT, LEAF_OUT + 0.04);
      const hinge = l === 0 ? l0 : l1, latch = l === 0 ? l1 : l0, dir = Math.sign(latch - hinge);
      const x0 = hinge + dir * 0.12, x1 = latch - dir * 0.12, y0 = yb + 0.14, len = Math.hypot(x1 - x0, yt - y0);
      s.box('wood', (x0 + x1) / 2, (y0 + yt) / 2 - 0.07, LEAF_OUT + 0.0175, len, 0.14, 0.035, { ...oak(x0, y0, 1), rot: [0, 0, Math.atan2(yt - y0, x1 - x0)] });
      span(s, 'stone', latch - dir * 0.18 - 0.03, latch - dir * 0.18 + 0.03, foot + dh * 0.47, foot + dh * 0.47 + 0.1, LEAF_OUT + 0.04, LEAF_OUT + 0.07, { color: IRON });
    }
  }
  if (leaves === 1) {
    // Iron straps from the hinge side, and a ring to pull.
    for (const y of [foot + 0.45, head - 0.45]) span(s, 'stone', -dw / 2 + 0.03, -dw / 2 + 0.03 + dw * 0.72, y - 0.03, y + 0.03, LEAF_OUT - 0.002, LEAF_OUT + 0.012, { color: IRON });
    span(s, 'stone', dw * 0.3 - 0.03, dw * 0.3 + 0.03, foot + dh * 0.47, foot + dh * 0.47 + 0.1, LEAF_OUT, LEAF_OUT + 0.035, { color: IRON });
  }
  return { u0: -reach, u1: reach, y0: foot, y1: head + LINTEL };
}

/** A box of soil and flowers under a window, x0..x1, its top just under `under`; returns its foot. */
function flowerBox(s: Solid, x0: number, x1: number, under: number): number {
  const y1 = under - 0.02, y0 = y1 - 0.18;
  span(s, 'wood', x0, x1, y0, y1, 0.02, 0.18, oak(x0, y0, 0, 0xb08a68));
  span(s, 'plaster', x0 + 0.03, x1 - 0.03, y1, y1 + 0.012, 0.05, 0.15, { color: SOIL });
  // Tufts of leaves along it, and flower heads among and over them; all within 0.2 m of the wall, like the sill.
  const n = Math.max(3, Math.round((x1 - x0) / 0.17));
  for (let i = 0; i < n; i++) {
    const x = x0 + 0.08 + ((x1 - x0 - 0.16) * (i + 0.5)) / n + (jitter(x0, i) - 0.5) * 0.05;
    s.cyl('plaster', x, y1 + 0.012, 0.1 + (jitter(i, x0) - 0.5) * 0.03, 0.065 + 0.015 * jitter(i + 3, x0), 0.1 + 0.06 * jitter(x0, i + 7), 6, { top: 0.035, color: LEAVES[i % LEAVES.length] });
  }
  for (let i = 0, m = Math.round(n * 1.8); i < m; i++) {
    const k = 0.06 + 0.02 * jitter(x0, i + 11), x = x0 + 0.07 + (x1 - x0 - 0.14) * jitter(i * 1.7, x0 + 5);
    s.box('plaster', x, y1 + 0.08 + 0.08 * jitter(i, x0 + 9), 0.08 + 0.05 * jitter(x0 + 2, i), k, k, k, { color: FLOWERS[i % FLOWERS.length], rot: [jitter(i, 1) * 3, jitter(i, 2) * 3, 0] });
  }
  return y0;
}

/**
 * A window in a wall's frame: the pane, an oak frame with a cross, a sill, and a flower box and open shutters if asked;
 * the areas it fills (the window, and each shutter).
 */
function windowAt(s: Solid, w: Win): Area[] {
  const { u, y, w: ww, h: wh } = w, x0 = u - ww / 2, x1 = u + ww / 2, y0 = y - wh / 2, y1 = y + wh / 2;
  s.quad('glass', [{ x: x0, y: y0, z: PANE_Z }, { x: x1, y: y0, z: PANE_Z }, { x: x1, y: y1, z: PANE_Z }, { x: x0, y: y1, z: PANE_Z }]);
  oakSpan(s, x0 - FR, x1 + FR, y1, y1 + FR, -0.02, 0.12);
  oakSpan(s, x0 - FR, x1 + FR, y0 - FR, y0, -0.02, 0.12);
  oakSpan(s, x0 - FR, x0, y0, y1, -0.02, 0.12);
  oakSpan(s, x1, x1 + FR, y0, y1, -0.02, 0.12);
  const bar = 0.025, bz = PANE_Z + 0.005;
  oakSpan(s, u - bar, u + bar, y0, y1, bz, 0.1);
  oakSpan(s, x0, u - bar, y - bar, y + bar, bz, 0.1);
  oakSpan(s, u + bar, x1, y - bar, y + bar, bz, 0.1);
  const sill = y0 - FR, out = FR + 0.08;
  oakSpan(s, x0 - out, x1 + out, sill - 0.08, sill, -0.02, 0.2);
  const foot = w.flowers ? flowerBox(s, x0 - FR, x1 + FR, sill - 0.08) : sill - 0.08, areas: Area[] = [{ u0: x0 - out, u1: x1 + out, y0: foot, y1: y1 + FR }];
  if (w.shutters) {
    // Two shutters folded back flat to the wall, each half the window and a little more, a plank of the timber set.
    const half = ww / 4 + 0.025, off = ww / 2 + FR + ww / 4 + 0.05, sy0 = y - wh / 2 - 0.05, sy1 = y + wh / 2 + 0.05;
    for (const side of [-1, 1]) {
      const c = u + side * off;
      span(s, 'wood', c - half, c + half, sy0, sy1, SHUTTER_OUT, SHUTTER_OUT + SHUTTER_T, { band: plank(side > 0 ? 1 : 3), color: SHUTTER });
      areas.push({ u0: c - half, u1: c + half, y0: sy0, y1: sy1 });
    }
  }
  return areas;
}

/** The lamp by a door, `u` along the wall: a glass box on an iron (stone-slot) base, under a cap, hung from an arm. */
function lampAt(s: Solid, u: number): void {
  const y0 = LAMP_Y - LAMP / 2, y1 = LAMP_Y + LAMP / 2, z = LAMP_OUT, iron = { color: IRON };
  s.box('glass', u, y0, z, LAMP, LAMP, LAMP);
  span(s, 'stone', u - 0.1, u + 0.1, y0 - 0.03, y0, z - 0.1, z + 0.1, iron);
  span(s, 'stone', u - 0.12, u + 0.12, y1, y1 + 0.04, z - 0.12, z + 0.12, iron);
  span(s, 'stone', u - 0.02, u + 0.02, y1 + 0.04, y1 + 0.16, z - 0.02, z + 0.02, iron);
  span(s, 'stone', u - 0.02, u + 0.02, y1 + 0.16, y1 + 0.2, -0.04, z + 0.02, iron);
}

/**
 * The oak frame over one wall `len` long, `top` high, in its frame: the sill and head beams and the rail between the
 * corner posts, and studs about BAY apart; the studs and the rail keep out of `cut` (windows, the door, boards).
 */
function frameFace(s: Solid, len: number, top: number, cut: readonly Area[], rails: boolean): void {
  const inner = len / 2 - (BEAM - PROUD);
  const crossing = (y0: number, y1: number): Range[] => cut.filter((c) => c.y0 < y1 && c.y1 > y0).map((c): Range => [c.u0, c.u1]);
  for (const [a, b] of pieces(-inner, inner, crossing(PLINTH, PLINTH + BEAM))) oakSpan(s, a, b, PLINTH, PLINTH + BEAM, -SUNK, PROUD);
  for (const [a, b] of pieces(-inner, inner, crossing(top - BEAM, top))) oakSpan(s, a, b, top - BEAM, top, -SUNK, PROUD);
  const bays = Math.max(1, Math.round((2 * inner) / BAY)), studs: number[] = [];
  for (let i = 1; i < bays; i++) {
    const u = -inner + (i * 2 * inner) / bays;
    if (cut.every((c) => u + STUD / 2 < c.u0 - 0.15 || u - STUD / 2 > c.u1 + 0.15)) studs.push(u);
  }
  for (const u of studs) oakSpan(s, u - STUD / 2, u + STUD / 2, PLINTH + BEAM, top - BEAM, -SUNK, PROUD);
  if (!rails) return;
  const uprights = studs.map((u): Range => [u - STUD / 2, u + STUD / 2]);
  for (const [a, b] of pieces(-inner, inner, [...uprights, ...crossing(RAIL[0], RAIL[1])])) oakSpan(s, a, b, RAIL[0], RAIL[1], -SUNK, PROUD);
}

/** A gable end's timber, in its wall's frame: a king post up the middle and a collar across, inside the gable `D` half wide. */
function gableTimber(s: Solid, D: number, top: number, rise: number): void {
  oakSpan(s, -0.08, 0.08, top, top + rise - 0.3, -SUNK, PROUD);
  const y = top + rise * 0.35, half = D * (1 - (rise * 0.35 + 0.16) / rise) - 0.08;
  oakSpan(s, -half, -0.08, y, y + 0.16, -SUNK, PROUD);
  oakSpan(s, 0.08, half, y, y + 0.16, -SUNK, PROUD);
}

/** The roof over walls W × D, `top` high: the solid kit's two slabs, a ridge over their notch, and barge boards on tile. */
function roofOf(s: Solid, c: Cottage, W: number, D: number, top: number): void {
  const thatch = c.roof === 'thatch', colour = { color: c.roofColor };
  s.roof(c.roof, 0, top, 0, 2 * W, 2 * D, c.rise, { overhang: OVER, thick: thatch ? THATCH_T : TILE_T, ...colour });
  // The ridge: a roll of thatch, or a run of round ridge tiles, lying along it over the slabs' notch.
  const r = thatch ? 0.24 : 0.12, len = 2 * (W + GABLE_OVER) + (thatch ? 0 : 0.05), y = top + c.rise + (thatch ? 0.12 : 0.07);
  s.cyl(c.roof, 0, y - len / 2, 0, r, len, thatch ? 12 : 10, { rot: [0, 0, Math.PI / 2], ...colour });
  if (thatch) return;
  const hyp = Math.hypot(D, c.rise), a = Math.atan2(c.rise, D), run = hyp + OVER;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const cz = sz * (run / 2) * (D / hyp), cy = top + c.rise - (run / 2) * (c.rise / hyp) + 0.02;
    s.box('wood', sx * (W + GABLE_OVER + 0.03), cy - 0.13, cz, 0.06, 0.26, run, { ...oak(sx, sz, 3), rot: [sz * a, 0, 0] });
  }
}

/**
 * Where a cottage's chimney stands in its frame, and the top of its pots (the smoke's start): astride the ridge near one
 * end, so it shows over the roof from either side, standing as tall over it as the mockup's. The house's mass and roof
 * stay within 0.5 m of today's height; a thin stack is not held to it.
 */
function chimneyOf(p: BaseProp, c: Cottage): Vec3 | null {
  if (!c.chimney) return null;
  const W = p.w / 2 - INSET, top = PLINTH + c.wallH;
  return { x: c.chimney * (W - 1.2), y: top + c.rise + OVER_RIDGE + CAP_H + POT, z: 0 };
}

/** The chimney whose pots' top is `at`: a stone stack from inside the walls up through the ridge, a cap and two pots. */
function chimneyAt(s: Solid, at: Vec3, top: number): void {
  const stack = at.y - POT - CAP_H;
  span(s, 'stone', at.x - STACK / 2, at.x + STACK / 2, top - 0.3, stack, at.z - STACK / 2, at.z + STACK / 2);
  span(s, 'stone', at.x - CAP / 2, at.x + CAP / 2, stack, stack + CAP_H, at.z - CAP / 2, at.z + CAP / 2, { color: 0x9a948c });
  for (const ox of [-0.2, 0.2]) s.cyl('tile', at.x + ox, stack + CAP_H, at.z, 0.11, POT, 10, { top: 0.095 });
}

// ---------------------------------------------------------------------------------------------------------------
// The cottages

/** The cottage of look C, for a house of footprint p.w × p.d in its frame F. */
function cottage(s: Solid, F: THREE.Matrix4, p: BaseProp, c: Cottage): void {
  const W = p.w / 2 - INSET, D = p.d / 2 - INSET, top = PLINTH + c.wallH, wall: Slot = c.walls === 'plaster' ? 'plaster' : 'wood';
  const walls = { color: c.wallColor };
  plinth(s, W, D, doorHalf(c.door));
  span(s, wall, -W, W, PLINTH, top, -D, D, walls);
  s.gable(wall, 0, top, 0, 2 * W, c.rise, 2 * D, walls);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x0 = sx > 0 ? W + PROUD - BEAM : -W - PROUD, z0 = sz > 0 ? D + PROUD - BEAM : -D - PROUD;
    oakSpan(s, x0, x0 + BEAM, PLINTH, top, z0, z0 + BEAM);
  }
  for (const side of SIDES) {
    s.at(faceFrame(F, side, W, D), true);
    const f = c.faces[side] ?? {}, cut: Area[] = [...(f.keep ?? [])];
    for (const w of f.windows ?? []) cut.push(...windowAt(s, w));
    if (side === 'front') {
      cut.push(doorAt(s, c.door));
      lampAt(s, c.lamp * (doorHalf(c.door) + LAMP_SIDE));
    }
    f.extra?.(s);
    frameFace(s, side === 'front' || side === 'back' ? 2 * W : 2 * D, top, cut, c.rails ?? true);
    if ((side === 'left' || side === 'right') && c.walls === 'plaster') gableTimber(s, D, top, c.rise);
  }
  s.at(F, true);
  roofOf(s, c, W, D, top);
  const chimney = chimneyOf(p, c);
  if (chimney) chimneyAt(s, chimney, top);
}

/** The healer's front: a green sign with a pale cross, hung out by the door, and a rack of herbs drying under the eave. */
function healerFront(s: Solid): void {
  const u = 1.25;
  oakSpan(s, u - 0.03, u + 0.03, 2.62, 2.68, -0.04, 0.66);
  for (const dx of [-0.25, 0.25]) span(s, 'stone', u + dx - 0.008, u + dx + 0.008, 2.54, 2.62, 0.512, 0.528, { color: IRON });
  span(s, 'wood', u - 0.31, u + 0.31, 2.12, 2.54, 0.495, 0.545, { band: plank(3), color: SIGN_GREEN });
  for (const [z0, z1] of [[0.545, 0.555], [0.485, 0.495]] as const) {
    span(s, 'plaster', u - 0.035, u + 0.035, 2.2, 2.46, z0, z1, { color: PALE });
    span(s, 'plaster', u - 0.13, u - 0.035, 2.295, 2.365, z0, z1, { color: PALE });
    span(s, 'plaster', u + 0.035, u + 0.13, 2.295, 2.365, z0, z1, { color: PALE });
  }
  const r = 2.8;
  for (const dx of [-0.6, 0.6]) oakSpan(s, r + dx - 0.03, r + dx + 0.03, 2.62, 2.68, -0.04, 0.34);
  s.cyl('wood', r, 2.6 - 0.7, 0.3, 0.025, 1.4, 6, { rot: [0, 0, Math.PI / 2], color: OAK });
  for (let i = 0; i < 6; i++) s.cyl('plaster', r - 0.55 + i * 0.22, 2.2, 0.3, 0.075, 0.36, 6, { top: 0.025, color: HERBS[i % HERBS.length] });
}

/** The workshop's front: the board over its double door. */
function workshopFront(s: Solid): void {
  span(s, 'wood', -1.1, 1.1, 2.95, 3.35, -0.02, 0.08, { color: 0xe8d8c0 });
}

/**
 * The Chart House front's map board (today's, P2): a dark frame and a parchment sheet. The maze's lines, the zone letters and
 * the compass are not built: they are painted onto the parchment (render/base/words.ts, over `chartSheet()`).
 */
function mapBoard(s: Solid): void {
  span(s, 'wood', MAP_U - 1.05, MAP_U + 1.05, MAP_Y - 0.75, MAP_Y + 0.75, -0.02, 0.06, { color: DARK_OAK });
  span(s, 'plaster', MAP_U - MAP_SHEET.w / 2, MAP_U + MAP_SHEET.w / 2, MAP_Y - MAP_SHEET.h / 2, MAP_Y + MAP_SHEET.h / 2, 0.06, 0.09, { color: PARCHMENT });
}

/** How far out of the Chart House's front wall the painted map lies: 5 mm over the parchment's face (0.09). */
export const CHART_SHEET_Z = 0.095;

/** The painted map's corners in the world, bottom-left, bottom-right, top-right, top-left seen from the front. */
export function chartSheet(): Quad {
  const p = BASE_PROPS.find((q) => q.kind === 'chartHouse')!;
  const to = faceFrame(frameOf(p), 'front', p.w / 2 - INSET, p.d / 2 - INSET);
  const at = (u: number, y: number): Vec3 => { const v = new THREE.Vector3(u, y, CHART_SHEET_Z).applyMatrix4(to); return { x: v.x, y: v.y, z: v.z }; };
  const hw = MAP_SHEET.w / 2, hh = MAP_SHEET.h / 2;
  return [at(MAP_U - hw, MAP_Y - hh), at(MAP_U + hw, MAP_Y - hh), at(MAP_U + hw, MAP_Y + hh), at(MAP_U - hw, MAP_Y + hh)];
}

/**
 * The Chart House's east end, kept clear for the runners' board (render/runnerProps, which hangs it from the footprint's
 * face): only a dark backing, smaller than the board and flush with the footprint, so the board sits on the house.
 */
function runnerBacking(s: Solid): void {
  span(s, 'wood', -0.8, 0.8, 1.2, 2.3, -0.02, INSET, { color: DARK_OAK });
}

const COTTAGES: Readonly<Record<'cookhouse' | 'healer' | 'workshop' | 'chartHouse' | 'hut', Cottage>> = {
  // Today: stone walls 3.4 m, a tiled roof rising 2.4 m, two front windows and one on the left end, the chimney at the
  // right end (today on the back slope, here astride the ridge).
  cookhouse: {
    wallH: 2.85, walls: 'plaster', wallColor: 0xf6efe4, roof: 'tile', rise: 2.4, door: { w: 1.3 }, lamp: 1, chimney: 1,
    faces: {
      front: {
        windows: [{ u: -3.2, y: 1.75, w: 1.0, h: 0.9, flowers: true, shutters: true }, { u: 3.2, y: 1.75, w: 1.0, h: 0.9, flowers: true, shutters: true }],
      },
      left: { windows: [{ u: 0, y: 1.75, w: 1.0, h: 0.9 }] },
    },
  },
  // Today: walls 3.0 m, a roof rising 2.0 m, a green door and a sign by it.
  healer: {
    wallH: 2.45, walls: 'plaster', roof: 'tile', roofColor: 0xcfd3d6, rise: 2.0, door: { w: 1.1, color: 0xc8e0b0 }, lamp: -1,
    faces: { front: { windows: [{ u: -2.6, y: 1.75, w: 0.9, h: 0.9, flowers: true, shutters: true }], extra: healerFront } },
  },
  // Today: plank walls 3.6 m, a roof rising 2.4 m, a braced double door with a board over it, a window at each end. Its
  // footprint is solid, so it stays closed (P2).
  workshop: {
    wallH: 3.05, walls: 'planks', wallColor: PLANKS, roof: 'tile', roofColor: 0xe6d2c0, rise: 2.4, lamp: 1, rails: false,
    door: { w: 2.6, leaves: 2, h: 2.55, color: 0xf0e0d0 },
    faces: {
      front: { keep: [{ u0: -1.15, u1: 1.15, y0: 2.95, y1: 3.35 }], extra: workshopFront },
      left: { windows: [{ u: 0, y: 1.75, w: 1.2, h: 0.9 }] },
      right: { windows: [{ u: 0, y: 1.75, w: 1.2, h: 0.9 }] },
    },
  },
  // Today: walls 3.6 m, a roof rising 2.2 m, the map board right of the door, a window on the front and one on the west
  // end; the east end's middle carries the runners' board.
  chartHouse: {
    wallH: 3.05, walls: 'plaster', wallColor: 0xeef0ec, roof: 'tile', rise: 2.2, door: { w: 1.2 }, lamp: 1, chimney: -1,
    faces: {
      front: {
        windows: [{ u: -2.8, y: 1.75, w: 0.8, h: 1.5, shutters: true }], keep: [{ u0: MAP_U - 1.1, u1: MAP_U + 1.1, y0: MAP_Y - 0.75, y1: MAP_Y + 0.75 }], extra: mapBoard,
      },
      left: { windows: [{ u: 0, y: 1.75, w: 1.0, h: 0.9 }] },
      right: { keep: [RUNNER_BOARD], extra: runnerBacking },
    },
  },
  // Today: walls 2.6 m under thatch rising 1.6 m. The eave is 2.75 m here, so the door's lintel and the head beam fit over
  // a door people clear. No shutters: the window's would meet the corner post on one side and the door's jamb on the other.
  hut: {
    wallH: 2.2, walls: 'plaster', wallColor: 0xf2ead8, roof: 'thatch', rise: 1.6, door: { w: 0.95 }, lamp: -1,
    faces: { front: { windows: [{ u: 1.45, y: 1.75, w: 0.7, h: 0.7, flowers: true }] } },
  },
};

const isCottage = (k: BaseProp['kind']): k is keyof typeof COTTAGES => Object.hasOwn(COTTAGES, k);

// ---------------------------------------------------------------------------------------------------------------
// The tower and the shelter

/** A slit in the tower's stone, in a wall's frame, its middle `y` up: dark louvres under a stone lintel, over a sill. */
function slit(s: Solid, y: number): void {
  span(s, 'wood', -0.13, 0.13, y - 0.45, y + 0.45, -0.02, 0.02, { color: 0x2b2219 });
  span(s, 'stone', -0.24, 0.24, y + 0.45, y + 0.57, -0.02, 0.07, { color: 0xd8d0c4 });
  span(s, 'stone', -0.22, 0.22, y - 0.53, y - 0.45, -0.02, 0.09, { color: 0xd8d0c4 });
}

/** The bell tower's door. */
const BELL_DOOR: Door = { w: 1.1 };

/**
 * The bell tower (today's): a stone shaft to 9.9 m with slits up it, an open belfry of four oak posts with a rail round
 * them and the beam at BELL_PIVOT the bell hangs from, a plate on the posts and a four-sided tile spire whose point is
 * 14 m up. No lamp and no glass.
 */
function bellTower(s: Solid, F: THREE.Matrix4, p: BaseProp): void {
  const W = p.w / 2 - INSET, D = p.d / 2 - INSET, shaft = 9.6, floor = 9.9, tint = { color: 0xf0e8dc }, door = BELL_DOOR;
  plinth(s, W, D, doorHalf(door));
  span(s, 'stone', -W, W, PLINTH, shaft, -D, D, tint);
  span(s, 'stone', -W - 0.2, W + 0.2, shaft, floor, -D - 0.2, D + 0.2, tint);
  s.at(faceFrame(F, 'front', W, D), true);
  doorAt(s, door);
  for (const y of [4.6, 7.4]) slit(s, y);
  s.at(faceFrame(F, 'right', W, D), true);
  slit(s, 6);
  s.at(F, true);
  const post = 0.45, c = p.w / 2 - 0.25, plate = floor + 2.5, rail = floor + 0.9, inner = c - post / 2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) oakSpan(s, sx * c - post / 2, sx * c + post / 2, floor, plate, sz * c - post / 2, sz * c + post / 2);
  for (const k of [-1, 1]) {
    oakSpan(s, -inner, inner, rail - 0.06, rail + 0.06, k * c - 0.06, k * c + 0.06);
    oakSpan(s, k * c - 0.06, k * c + 0.06, rail - 0.06, rail + 0.06, -inner, inner);
    // The cross beams the bell's beam rests on.
    oakSpan(s, k * c - 0.1, k * c + 0.1, BELL_PIVOT, BELL_PIVOT + 0.25, -inner, inner);
  }
  oakSpan(s, -c + 0.1, c - 0.1, BELL_PIVOT, BELL_PIVOT + 0.25, -0.125, 0.125);
  const B = (p.w + 0.6) / 2, y0 = plate + 0.2, tip = 14, e = 0.01;
  span(s, 'wood', -B, B, plate, y0, -B, B, { color: OAK });
  // The spire: four faces from the plate's edge to the point, each counter-clockwise seen from outside, v up its slope.
  const spire = { color: 0xd6cfc8 };
  s.quad('tile', [{ x: -B, y: y0, z: B }, { x: B, y: y0, z: B }, { x: e, y: tip, z: e }, { x: -e, y: tip, z: e }], spire);
  s.quad('tile', [{ x: B, y: y0, z: B }, { x: B, y: y0, z: -B }, { x: e, y: tip, z: -e }, { x: e, y: tip, z: e }], spire);
  s.quad('tile', [{ x: B, y: y0, z: -B }, { x: -B, y: y0, z: -B }, { x: -e, y: tip, z: -e }, { x: e, y: tip, z: -e }], spire);
  s.quad('tile', [{ x: -B, y: y0, z: -B }, { x: -B, y: y0, z: B }, { x: -e, y: tip, z: e }, { x: -e, y: tip, z: -e }], spire);
}

/**
 * The player's shelter (today's): plank walls on a stone footing at the back and both sides, filling the collision's
 * wall boxes (shelterWalls), open at the front; oak posts at the corners and a beam over the front; a plank floor; a
 * thatch roof of one slope rising toward the front, 2.3 m at the back and 2.75 m at the front.
 */
function shelter(s: Solid, p: BaseProp): void {
  const hw = p.w / 2, hd = p.d / 2, t = SHELTER_WALL, foot = 0.3, back = 2.3, front = 2.75, k = (front - back) / (2 * hd);
  /** The roof's underside over z. */
  const under = (z: number): number => back + (z + hd) * k;
  span(s, 'stone', -hw - 0.02, hw + 0.02, 0, foot, -hd - 0.02, -hd + t + 0.02);
  for (const sx of [-1, 1]) span(s, 'stone', sx > 0 ? hw - t - 0.02 : -hw - 0.02, sx > 0 ? hw + 0.02 : -hw + t + 0.02, 0, foot, -hd + t + 0.02, hd + 0.02);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x0 = sx > 0 ? hw - t : -hw, z0 = sz > 0 ? hd - t : -hd;
    oakSpan(s, x0, x0 + t, foot, under(z0 + t) + 0.01, z0, z0 + t);
  }
  const planks = { color: PLANKS };
  span(s, 'wood', -hw + t, hw - t, foot, under(-hd + t) + 0.01, -hd, -hd + t, planks);
  // The side walls, their tops rising with the roof: each a prism of quads, counter-clockwise from outside, u along the foot.
  const z0 = -hd + t, z1 = hd - t, y0 = foot, h0 = under(z0) + 0.01, h1 = under(z1) + 0.01, V = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
  for (const sx of [-1, 1]) {
    const xo = sx * hw, xi = sx * (hw - t);
    if (sx > 0) {
      s.quad('wood', [V(xo, y0, z1), V(xo, y0, z0), V(xo, h0, z0), V(xo, h1, z1)], planks);
      s.quad('wood', [V(xi, y0, z0), V(xi, y0, z1), V(xi, h1, z1), V(xi, h0, z0)], planks);
      s.quad('wood', [V(xi, h0, z0), V(xi, h1, z1), V(xo, h1, z1), V(xo, h0, z0)], planks);
    } else {
      s.quad('wood', [V(xo, y0, z0), V(xo, y0, z1), V(xo, h1, z1), V(xo, h0, z0)], planks);
      s.quad('wood', [V(xi, y0, z1), V(xi, y0, z0), V(xi, h0, z0), V(xi, h1, z1)], planks);
      s.quad('wood', [V(xo, h0, z0), V(xo, h1, z1), V(xi, h1, z1), V(xi, h0, z0)], planks);
    }
  }
  oakSpan(s, -hw + t, hw - t, 2.5, under(hd - 0.2) + 0.01, hd - 0.2, hd);
  span(s, 'wood', -hw + t, hw - t, 0, 0.04, -hd + t, hd, { color: 0xe2d3bc });
  // The thatch: its underside on the walls' tops, 0.15 m past the back and 0.35 m past the front, turned half round first
  // so its v runs up the slope (from the back to the front).
  const T = 0.25, a = Math.atan(k), zb = -hd - 0.15, zf = hd + 0.35, zm = (zb + zf) / 2, len = (zf - zb) / Math.cos(a);
  const cy = under(zm) + (T / 2) * Math.cos(a), cz = zm - (T / 2) * Math.sin(a);
  s.box('thatch', 0, cy - T / 2, cz, 2 * hw + 0.4, T, len, { rot: [-a, Math.PI, 0] });
}

// ---------------------------------------------------------------------------------------------------------------

/** House `p`, built on `s` in its own frame (which this sets, so `s.bounds` then reads the house alone). */
export function addHouse(s: Solid, p: BaseProp): void {
  const F = frameOf(p);
  s.at(F);
  if (p.kind === 'bellTower') bellTower(s, F, p);
  else if (p.kind === 'shelter') shelter(s, p);
  else if (isCottage(p.kind)) cottage(s, F, p, COTTAGES[p.kind]);
  else throw new Error(`addHouse: ${p.id} is a ${p.kind}, not a house`);
}

/**
 * The door on p's front in its own frame (x along the front, +z out): its width (both leaves together) and height, its
 * foot (the threshold's top), the wall face's z it stands in, and its leaf's colour. Null with no door: the open shelter
 * and the yard's things. The breakable pieces' smashed doorways (render/breakables) are drawn over it.
 */
export function doorOf(p: BaseProp): { w: number; h: number; foot: number; face: number; color: number } | null {
  const d = p.kind === 'bellTower' ? BELL_DOOR : isCottage(p.kind) ? COTTAGES[p.kind].door : null;
  if (!d) return null;
  return { w: d.w, h: d.h ?? DOOR_H, foot: THRESHOLD, face: p.d / 2 - INSET, color: d.color ?? DOOR };
}

/** The top of every chimney's pots in the world, one per house with a chimney: where its smoke starts. */
export function chimneyTops(): readonly Vec3[] {
  const out: Vec3[] = [];
  for (const p of BASE_PROPS) {
    if (!isCottage(p.kind)) continue;
    const at = chimneyOf(p, COTTAGES[p.kind]);
    if (!at) continue;
    const w = new THREE.Vector3(at.x, at.y, at.z).applyMatrix4(frameOf(p));
    out.push({ x: w.x, y: w.y, z: w.z });
  }
  return out;
}

/**
 * The windows and lamps (the glass slot) lit from the sky: dark by day, 9 at dusk, 12 at night (windowGlow); in a story
 * scene's dark, that glow × the scene's k (dim, after the sky on the same frame), written from the sky's glow, never
 * multiplied in, so two calls never compound and a frame with no scene is the sky's alone. Writes one number; makes nothing.
 */
export function glassAware(m: BaseMaterials): Aware {
  let glow = 0; // the sky's glow, as the sky last wrote it
  return {
    sky: (sky) => {
      glow = windowGlow(sky);
      m.glass.emissiveIntensity = glow;
    },
    dim: (k) => {
      m.glass.emissiveIntensity = glow * k;
    },
  };
}
