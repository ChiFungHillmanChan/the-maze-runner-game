import * as THREE from 'three';
import { BASE_PROPS, SHELTER_ROOF, SHELTER_WALL, WALKIN_HOUSES, type BaseProp } from '../../core/baseLayout';
import { DOOR_HEAD, HOUSE_FORMS, PLINTH_H, SILL_Y, TOWER_CEILING, WALL_INSET, isWalkIn, type Side, type WalkInKind } from '../../core/houseForm';
import type { Aware } from '../gfx/aware';
import { OAK, PLANK_PITCH, oak, plank, type BaseMaterials } from './materials';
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
//
// The eleven walk-in houses are hollow (base detail part 6.2): their walls are core/houseForm's thickness, both faces,
// cut round the door and the windows so the jambs and reveals show; the plinth is a ring round a floor at 0.02 m, the
// threshold flush; the gables are thin ends under the roof. Outside they are the approved look C as before. Their
// rooms (floors, plaster between timber, ceilings, hearths, furniture) are render/base/rooms', their door leaves and
// shutters render/base/doors' (hinged, instanced), their glass a material of its own (render/base/glass). Every pane
// and lamp is tagged with its house's index (WALKIN_HOUSES) for the glass's glow.

export const HOUSE_KINDS = ['cookhouse', 'healer', 'workshop', 'chartHouse', 'bellTower', 'hut', 'shelter'] as const;
export type HouseKind = (typeof HOUSE_KINDS)[number];

/** Height of the bell's hanging point: render/base.ts's own BELL_PIVOT (a test pins them together). */
export const BELL_PIVOT = 12.08;
/**
 * A door's leaf, and the threshold it stands on: flush with the floor (part 6.2), and the opening's head 2.2 m up as
 * before, so the leaf is 2.17 m and the tallest of the people (about 1.80 m with the walk's head bob) passes with room.
 */
export const THRESHOLD = SILL_Y;
export const DOOR_H = DOOR_HEAD - SILL_Y;
/** The Chart House's map, the healer's sign, and the flowers in the window boxes (vertex colours, sRGB as written). */
export const PARCHMENT = 0xd8c9a0;
export const SIGN_GREEN = 0x5f8a4a;
export const FLOWERS: readonly number[] = [0xff6b8b, 0xffd84a, 0xf4f0e8, 0xff8a3a];

/** The stone plinth's height, and how far it stands proud of the walls. */
export const PLINTH = PLINTH_H;
const LEDGE = 0.12;
/** The walls' plaster face stands this far inside the footprint, so beams and the door stay within 0.12 m of it. */
const INSET = WALL_INSET;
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
/** A door's jambs and lintel, and how far its leaf stands out of the wall (render/base/doors hangs it there). */
const JAMB = 0.14;
const LINTEL = 0.2;
export const LEAF_OUT = 0.06;
/** A window's frame, and its pane's distance out of the plaster. */
const FR = 0.09;
const PANE_Z = 0.02;
/** Open shutters, flat to the wall either side of a window (the mockup's windowAt): their thickness and how far out they stand. */
export const SHUTTER_T = 0.05;
export const SHUTTER_OUT = 0.015;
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
const OVER_RIDGE = 1.41;
const CAP_H = 0.1;
const POT = 0.31;
export const IRON = 0x3a3c3e;
const SOIL = 0x4e3a28;
const PALE = 0xece6d6;
const DARK_OAK = 0x9c8068;
export const DOOR = 0xf0e0d0;
/** The shutters' planks (the mockup's M.shutter). */
export const SHUTTER = 0x8a9e86;
const PLANKS = 0xf2ece4;
const LEAVES: readonly number[] = [0x4f7a3a, 0x5f8a45];
const HERBS: readonly number[] = [0x6f9a4a, 0x8a9a5a, 0x8a7aa8, 0xa89a5a];

type Range = readonly [number, number];
const SIDES: readonly Side[] = ['front', 'back', 'left', 'right'];

/** A window on a wall: its pane's middle `u` along the wall and `y` up, `w` × `h`; a flower box and open shutters if asked. */
interface Win { readonly u: number; readonly y: number; readonly w: number; readonly h: number; readonly flowers?: boolean; readonly shutters?: boolean }
/** A part of a wall (u0..u1 along it, y0..y1 up it) the frame's studs and rail keep out of. */
interface Area { readonly u0: number; readonly u1: number; readonly y0: number; readonly y1: number }
/** One wall's areas kept clear, and anything else on it, built in the wall's frame (its windows are core/houseForm's). */
interface Face { readonly keep?: readonly Area[]; readonly extra?: (s: Solid) => void }
/** The door in the middle of the front: its width (both leaves together), its leaves, height and colour. */
interface Door { readonly w: number; readonly leaves?: 1 | 2; readonly h?: number; readonly color?: number }
/** A cottage's own look: its walls, roof, door's colour, lamp side (1 right of the door), faces and chimney. Its sizes are core/houseForm's. */
interface CottageLook {
  readonly walls: 'plaster' | 'planks';
  readonly wallColor?: number;
  readonly roof: 'tile' | 'thatch';
  readonly roofColor?: number;
  readonly doorColor?: number;
  readonly lamp: 1 | -1;
  readonly faces: Partial<Record<Side, Face>>;
  /** The rail through the walls (the plank-walled workshop has none). */
  readonly rails?: boolean;
  /** A chimney astride the ridge at this end (1 the right end, seen from the front). */
  readonly chimney?: 1 | -1;
}
/** A cottage: its look, with core/houseForm's walls' height, roof's rise, door and windows. */
interface Cottage extends CottageLook {
  readonly wallH: number;
  readonly rise: number;
  readonly door: Door;
  readonly windows: Partial<Record<Side, readonly Win[]>>;
  readonly wallT: number;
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

/** An oak member spanning the box. */
function oakSpan(s: Solid, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, buried?: ShapeOpts['buried']): void {
  span(s, 'wood', x0, x1, y0, y1, z0, z1, { ...oak((x0 + x1) / 2, y0, (z0 + z1) / 2, OAK), buried });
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
export function faceFrame(F: THREE.Matrix4, side: Side, W: number, D: number): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  if (side === 'front') m.makeTranslation(0, 0, D);
  else if (side === 'back') m.makeRotationY(Math.PI).setPosition(0, 0, -D);
  else if (side === 'right') m.makeRotationY(Math.PI / 2).setPosition(W, 0, 0);
  else m.makeRotationY(-Math.PI / 2).setPosition(-W, 0, 0);
  return F.clone().multiply(m);
}

/**
 * The stone plinth round walls W × D (half sizes), cut at the door (`door` either side of the middle) down to the
 * threshold: a ring `t` deep from its outer face in to the walls' inner face, round the room's floor. Its back and ends
 * are pieces of the solid block it was (uvOf), so its stone reads as before from outside.
 */
function plinth(s: Solid, W: number, D: number, door: number, t: number, h = PLINTH): void {
  const X = W + LEDGE, Z = D + LEDGE, back = D - 0.1, ix = W - t, iz = D - t;
  // Rain splash and lichen darken the exposed foot of the masonry. The cap, threshold and room stay dry.
  const tint = ({ x, y, z }: Vec3, c: THREE.Color): void => {
    if (y > 0 || (Math.abs(x) < X - .001 && Math.abs(z) < Z - .001)) return;
    c.multiplyScalar(.46 + .16 * jitter(x, z));
    c.r *= .88;
    c.b *= .69;
  };
  const whole = { uvOf: [-X, X, 0, h, -Z, back] as const, tint };
  span(s, 'stone', -X, X, 0, h, -Z, -iz, whole);
  span(s, 'stone', ix, X, 0, h, -iz, back, whole);
  span(s, 'stone', -X, -ix, 0, h, -iz, back, whole);
  span(s, 'stone', -X, -door, 0, h, back, Z, { tint });
  span(s, 'stone', door, X, 0, h, back, Z, { tint });
  span(s, 'stone', -door, door, 0, THRESHOLD, back, Z);
  // Under the front wall, behind the outer pieces, to the room's face.
  span(s, 'stone', -ix, -door, 0, h, iz, back);
  span(s, 'stone', door, ix, 0, h, iz, back);
  span(s, 'stone', -door, door, 0, THRESHOLD, iz, back);
}

/**
 * One wall in its frame, `t` thick behind its face (z −t..0), u0..u1 along it and y0..y1 up, less each opening (an area
 * of u and y): the pieces left, each a box wearing the whole wall's texture (`whole`, the box the wall was cut from).
 */
function wallCut(s: Solid, slot: Slot, u0: number, u1: number, y0: number, y1: number, t: number, holes: readonly Area[], o: ShapeOpts, whole: readonly [number, number, number, number, number, number]): void {
  const cuts = holes.map((h): Area => ({ u0: Math.max(u0, h.u0), u1: Math.min(u1, h.u1), y0: Math.max(y0, h.y0), y1: Math.min(y1, h.y1) })).filter((h) => h.u1 > h.u0 && h.y1 > h.y0);
  const us = [...new Set([u0, u1, ...cuts.flatMap((h) => [h.u0, h.u1])])].sort((a, b) => a - b);
  // Interpolate shelter under the eaves, moisture over the footing and dirt in the corners
  // of each reveal. The same point always has the same colour where two cut pieces meet.
  const tint = ({ x, y, z }: Vec3, c: THREE.Color): void => {
    if (z < -.001) return;
    const damp = Math.max(0, 1 - (y - y0) / .62);
    const eave = Math.max(0, 1 - (y1 - y) / .72);
    const recess = cuts.some(h => x >= h.u0 - .001 && x <= h.u1 + .001 && y >= h.y0 - .001 && y <= h.y1 + .001);
    const patina = .93 + .07 * jitter(x, y);
    c.multiplyScalar((1 - .38 * damp - .54 * eave) * (recess ? .68 : 1) * patina);
    c.b *= 1 - .21 * damp;
    c.r *= 1 - .09 * damp;
  };
  const surface = { ...o, tint, uvOf: whole };
  const columns = us.slice(0, -1).map((a, i) => {
    const m = (a + us[i + 1]) / 2;
    return pieces(y0, y1, cuts.filter(h => h.u0 < m && h.u1 > m).map((h): Range => [h.y0, h.y1]), 1e-3);
  });
  for (let i = 0; i < columns.length; i++) {
    for (const [c, d] of columns[i]) {
      let low = c;
      for (const y of [y0 + .56, y1 - .65, d]) {
        if (y <= low || y > d) continue;
        // A partial neighbour still needs a reveal. Only drop a face enclosed over its full height.
        const covered = (j: number) => columns[j]?.some(([l, h]) => l <= low && h >= y);
        const buried = { bottom: low > c, top: y < d, left: covered(i - 1), right: covered(i + 1) };
        span(s, slot, us[i], us[i + 1], low, y, -t, 0, { ...surface, buried });
        low = y;
      }
    }
  }
}

/** Half the door's opening, jambs included. */
const doorHalf = (d: Door): number => d.w / 2 + JAMB;

/**
 * The door's frame in the middle of a wall (its frame): oak jambs from the flush threshold and a lintel over the head.
 * Its leaves hang in it from render/base/doors (hinged, instanced). The area it fills.
 */
function doorAt(s: Solid, d: Door): Area {
  const dw = d.w, dh = d.h ?? DOOR_H, foot = THRESHOLD, head = foot + dh;
  oakSpan(s, -dw / 2 - JAMB, -dw / 2, foot, head, -SUNK, 0.08);
  oakSpan(s, dw / 2, dw / 2 + JAMB, foot, head, -SUNK, 0.08);
  const reach = dw / 2 + JAMB + 0.1;
  oakSpan(s, -reach, reach, head, head + LINTEL, -SUNK, 0.08);
  // The rail and sill butt into the door posts. Only the lintel projects past them.
  return { u0: -doorHalf(d), u1: doorHalf(d), y0: foot, y1: head + LINTEL };
}

/** A box of soil and flowers under a window, x0..x1, its top just under `under`; returns its foot. */
function flowerBox(s: Solid, x0: number, x1: number, under: number): number {
  const y1 = under - 0.02, y0 = y1 - 0.18;
  span(s, 'wood', x0, x1, y0, y1, 0.02, 0.18, oak(x0, y0, 0, 0xb08a68));
  // Two cleats carry the planter, with iron straps wrapping around its outer corners.
  for (const x of [x0 + .1, x1 - .1]) {
    s.box('wood', x, y0 - .15, .073, .074, .183, .073, { ...oak(x, y0, 1), rot: [.73, 0, 0] });
    s.box('stone', x, y0 - .012, .106, .035, .19, .166, { color: 0x847361 });
  }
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
  // Jambs butt against the head and sill. The muntins touch the frame on their ends only.
  const jamb = { back: true, top: true, bottom: true };
  oakSpan(s, x0 - FR, x1 + FR, y1, y1 + FR, -0.02, 0.12, { back: true });
  oakSpan(s, x0 - FR, x1 + FR, y0 - FR, y0, -0.02, 0.12, { back: true, bottom: true });
  oakSpan(s, x0 - FR, x0, y0, y1, -0.02, 0.12, jamb);
  oakSpan(s, x1, x1 + FR, y0, y1, -0.02, 0.12, jamb);
  const bar = 0.025, bz = PANE_Z + 0.005;
  oakSpan(s, u - bar, u + bar, y0, y1, bz, 0.1, { top: true, bottom: true });
  oakSpan(s, x0, u - bar, y - bar, y + bar, bz, 0.1, { left: true, right: true });
  oakSpan(s, u + bar, x1, y - bar, y + bar, bz, 0.1, { left: true, right: true });
  const sill = y0 - FR, out = FR + 0.08;
  oakSpan(s, x0 - out, x1 + out, sill - 0.08, sill, -0.02, 0.2, { back: true });
  const foot = w.flowers ? flowerBox(s, x0 - FR, x1 + FR, sill - 0.08) : sill - 0.08, areas: Area[] = [{ u0: x0 - out, u1: x1 + out, y0: foot, y1: y1 + FR }];
  if (w.shutters) {
    // Two shutters folded back flat to the wall (hinged and drawn by render/base/doors): the studs keep out of them.
    for (const sh of shutterLeaves(w)) areas.push({ u0: sh.c - sh.half, u1: sh.c + sh.half, y0: sh.y0, y1: sh.y1 });
  }
  return areas;
}

/**
 * A window's two shutters, open flat to the wall either side of it (the mockup's windowAt), in the wall's frame: each
 * one's middle `c` along the wall, half its width, its foot and top, its hinge `hinge` at the window frame's outer
 * edge, and which side it stands (−1 left, 1 right). Each is half the window and a little more, a plank of the timber set.
 */
export function shutterLeaves(w: Win): { c: number; half: number; y0: number; y1: number; hinge: number; side: -1 | 1 }[] {
  const { u, y, w: ww, h: wh } = w, half = ww / 4 + 0.025, off = ww / 2 + FR + ww / 4 + 0.05, y0 = y - wh / 2 - 0.05, y1 = y + wh / 2 + 0.05;
  return ([-1, 1] as const).map((side) => ({ c: u + side * off, half, y0, y1, hinge: u + side * (ww / 2 + FR + 0.025), side }));
}

/** The lamp by a door, `u` along the wall: a glass box on an iron (stone-slot) base, under a cap, hung from an arm; a candle in it. */
function lampAt(s: Solid, u: number): void {
  const y0 = LAMP_Y - LAMP / 2, y1 = LAMP_Y + LAMP / 2, z = LAMP_OUT, iron = { color: IRON }, tag = s.tag;
  s.tag = -1; // a door's lamp glows by the sky's dark, not its room's
  s.box('glass', u, y0, z, LAMP, LAMP, LAMP);
  s.tag = tag;
  s.cyl('plaster', u, y0, z, 0.025, 0.09, 6, { color: 0xf4ecd8 });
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
  for (const [a, b] of pieces(-inner, inner, crossing(PLINTH, PLINTH + BEAM))) {
    oakSpan(s, a, b, PLINTH, PLINTH + BEAM, -SUNK, PROUD, { back: true, bottom: true, left: a === -inner, right: b === inner });
  }
  for (const [a, b] of pieces(-inner, inner, crossing(top - BEAM, top))) {
    oakSpan(s, a, b, top - BEAM, top, -SUNK, PROUD, { back: true, left: a === -inner, right: b === inner });
  }
  const bays = Math.max(1, Math.round((2 * inner) / BAY)), studs: number[] = [];
  for (let i = 1; i < bays; i++) {
    const u = -inner + (i * 2 * inner) / bays;
    if (cut.every((c) => u + STUD / 2 < c.u0 - 0.15 || u - STUD / 2 > c.u1 + 0.15)) studs.push(u);
  }
  for (const u of studs) oakSpan(s, u - STUD / 2, u + STUD / 2, PLINTH + BEAM, top - BEAM, -SUNK, PROUD,
    { top: true, bottom: true, back: true });
  // Knee braces slot into the outer posts, a little behind the faces of the oak frame.
  const run = Math.min(.91, inner * 2 / bays - .23), y = top - BEAM;
  for (const side of [-1, 1]) {
    if (cut.some(c => c.y1 > y - run - .1 && (side > 0 ? c.u1 : -c.u0) > inner - run - .1)) continue;
    const x = side * (inner - run / 2);
    s.box('wood', x, y - run / 2 - .064, 0, Math.SQRT2 * run + .132, .128, .064,
      { ...oak(x, y, side, 0xc7af96), rot: [0, 0, -side * Math.PI / 4], buried: { back: true } });
  }
  if (!rails) return;
  const uprights = studs.map((u): Range => [u - STUD / 2, u + STUD / 2]);
  for (const [a, b] of pieces(-inner, inner, [...uprights, ...crossing(RAIL[0], RAIL[1])])) {
    oakSpan(s, a, b, RAIL[0], RAIL[1], -SUNK, PROUD,
      { back: true, left: a === -inner || uprights.some(u => a === u[1]), right: b === inner || uprights.some(u => b === u[0]) });
  }
}

/** A gable end in its wall frame. The collar and braces sit inside the principal rafters. */
function gableTimber(s: Solid, D: number, top: number, rise: number): void {
  const pitch = Math.atan2(rise, D), span = Math.hypot(D, rise);
  const y = top + rise * .35, half = D * .65 - .12 / Math.sin(pitch);
  oakSpan(s, -.095, .095, top, top + rise - .09, -SUNK, PROUD);
  for (const sign of [-1, 1]) {
    const rot = -sign * pitch;
    s.box('wood', sign * D / 2, top + rise / 2 - .175, .01, span, .17, .106,
      { ...oak(D, top, sign), rot: [0, 0, rot] });
    const c = sign * (half + .095) / 2;
    s.box('wood', c, y, 0, half - .095, .155, .073, oak(c, y, 0));
    const run = half * .59, h = y - top;
    s.box('wood', sign * (.08 + run / 2), top + h / 2 - .059, -.004,
      Math.hypot(run, h), .118, .07, { ...oak(run, top, sign, 0xc6ad95), rot: [0, 0, sign * Math.atan2(h, run)] });
    // Timber purlins project past the wall to carry the verge. Lighter sawn end grain.
    const u = sign * half;
    oakSpan(s, u - .086, u + .086, y - .018, y + .152, -.04, GABLE_OVER - .024);
    const z = GABLE_OVER - .021;
    s.quad('wood', [{ x: u - .074, y, z }, { x: u + .074, y, z },
      { x: u + .074, y: y + .128, z }, { x: u - .074, y: y + .128, z }], oak(u, y, z, 0xffdfad));
  }
}

/** Fold the ridge over both roof faces, dipping it into the slabs. Every section shares its
 * narrower end with the next lip. View from either gable to see the overlap between courses. */
function ridge(s: Solid, slot: 'thatch' | 'tile', half: number, y: number, colour: ShapeOpts): void {
  const straw = slot === 'thatch', n = Math.round(half * 2 / (straw ? .74 : .56));
  const profile = straw
    ? [[-.51, -.073], [-.21, .35], [0, .43], [.21, .35], [.51, -.073]]
    : [[-.206, -.041], [-.112, .171], [0, .213], [.112, .171], [.206, -.041]];
  const cross = (x: number, k: number, lift: number): Vec3[] => profile.map(([z, h]) =>
    ({ x, z, y: y + h + lift * (h > 0 ? 1 : .22) + (jitter(k, z) - .5) * (straw ? .043 : .009) }));
  const connect = (a: Vec3[], b: Vec3[], o: ShapeOpts): void => {
    for (let j = 0; j < 4; j++) s.quad(slot, [a[j], a[j + 1], b[j + 1], b[j]], o);
  };
  const cap = (v: Vec3[]): void => {
    s.quad(slot, [v[0], v[1], v[3], v[4]], colour);
    s.triangle(slot, [v[1], v[2], v[3]], colour);
  };
  const lift = straw ? .047 : .021;
  let a = cross(-half, 0, lift);
  cap(a.slice().reverse());
  for (let i = 1; i <= n; i++) {
    const x = half * (2 * i / n - 1);
    const b = cross(x, i, 0);
    const value = .8 + .2 * jitter(i, half);
    connect(a, b, { color: colour.color, tint: (p, c) => c.multiplyScalar(value * (p.y < y ? .47 : 1)) });
    if (i === n) cap(b);
    else {
      a = cross(x + (straw ? .043 : .016), i, lift);
      connect(b, a, { color: straw ? 0x99734f : 0xa5897a });
    }
  }
}

/** A broken line of overlapping, gently bowed tile noses along the drip edge. A 30 cm
 * interval matches the four tiles per 1.2 m of the roof texture on both slopes. */
function tileEdge(s: Solid, half: number, y: number, z: number, pitch: number, colour: ShapeOpts): void {
  const sign = Math.sign(z), cos = Math.cos(pitch), sin = Math.sin(pitch);
  const p = (x: number, r: number, h: number): Vec3 =>
    ({ x: sign * x, y: y - sin * r + cos * h, z: z + sign * (cos * r + sin * h) });
  const line = (x: number) => [p(x, 0, .048), p(x, .029, .129), p(x, -.14, .124)];
  const edge = { color: 0xbd9583 };
  let a = line(-half);
  s.triangle('tile', [a[0], a[1], a[2]], edge);
  for (let i = 0; i * .3 < 2 * half - .001; i++) {
    const x = .3 * i - half, end = Math.min(x + .3, half);
    const mid = p((x + end) / 2, .077 + .032 * jitter(i, z), .17);
    const b = line(end);
    const value = .75 + .25 * jitter(i, 8);
    const glaze: ShapeOpts = { color: colour.color, tint: (_, c) => c.multiplyScalar(value) };
    s.triangle('tile', [a[0], b[0], mid], edge);
    s.triangle('tile', [a[0], mid, a[1]], edge);
    s.triangle('tile', [mid, b[0], b[1]], edge);
    s.triangle('tile', [a[1], mid, a[2]], glaze);
    s.triangle('tile', [mid, b[2], a[2]], glaze);
    s.triangle('tile', [mid, b[1], b[2]], glaze);
    a = b;
  }
  s.triangle('tile', [a[2], a[1], a[0]], edge);
}

/** Oak rafter tails under the overhang. The top and back are sunk into the roof and wall. */
function tails(s: Solid, w: number, d: number, top: number, pitch: number): void {
  const n = Math.round(2 * w / .96), cos = Math.cos(pitch), sin = Math.sin(pitch);
  for (const sign of [-1, 1]) for (let i = 0; i <= n; i++) {
    const x = -w + .07 + (2 * w - .14) * i / n;
    const point = (u: number, run: number, h: number): Vec3 =>
      ({ x: sign * (x + u), y: top - run * sin + h * cos, z: sign * (d + run * cos + h * sin) });
    const edge = (u: number): Quad =>
      [point(u, -.045, .008), point(u, -.045, -.132), point(u, .426, -.132), point(u, .483, .008)];
    const a = edge(-.073), b = edge(.073), timber = oak(x, d, sign, 0xb69878);
    s.quad('wood', a, timber);
    s.quad('wood', [b[3], b[2], b[1], b[0]], timber);
    s.quad('wood', [a[1], b[1], b[2], a[2]], timber);
    s.quad('wood', [a[2], b[2], b[3], a[3]], oak(x, d, sign, 0xffd7a3));
  }
}

/** The roof over walls W × D, `top` high. */
function roofOf(s: Solid, c: Cottage, W: number, D: number, top: number, straw?: number): void {
  const thatch = c.roof === 'thatch', colour: ShapeOpts = {
    color: straw === undefined ? c.roofColor : new THREE.Color(straw).lerp(new THREE.Color(0xffffff), .65).getHex(),
    tint: ({ x, y, z }, col) => {
      // The eave holds rain. Narrow streaks follow the fall line and soot washes down below a stack.
      const damp = Math.max(0, Math.min(1, 1 - (y - top + .12) / .92));
      const weather = jitter(Math.round(x * 100), 1 + (straw ?? W) + Math.sign(z));
      const soot = c.chimney ? Math.max(0, 1 - Math.abs(x - c.chimney * (W - 1.2)) / 1.65 - Math.abs(z) / 3) : 0;
      col.multiplyScalar((.78 + .24 * weather) * (1 - .61 * soot) * (1 - damp * (.38 - .19 * weather)));
      col.r *= 1 - .17 * damp;
    },
  };
  s.roof(c.roof, 0, top, 0, 2 * W, 2 * D, c.rise,
    { overhang: OVER, thick: thatch ? THATCH_T : TILE_T, topGrid: [Math.ceil(W), thatch ? 2 : 3], ...colour });
  const hyp = Math.hypot(D, c.rise), a = Math.atan2(c.rise, D), run = hyp + OVER;
  const half = W + GABLE_OVER;
  ridge(s, c.roof, half + (thatch ? .02 : .07), top + c.rise, colour);
  tails(s, W, D, top, a);
  if (thatch) return;
  for (const sign of [-1, 1]) tileEdge(s, half, top - OVER * Math.sin(a), sign * (D + OVER * Math.cos(a)), a, colour);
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

/** A fired-clay flue with a flared lip. Turn the profile inward to show a dark opening from the tower. */
function chimneyPot(s: Solid, x: number, y: number, z: number): void {
  const section = [[.163, -POT], [.123, -.094], [.166, -.067], [.166, 0], [.095, 0], [.095, .025 - POT]];
  const clay = [0xe8b296, 0x967169, 0xffccad, 0x795d55, 0x241c1b];
  const meridian = (angle: number) => section.map(([r, h]) =>
    ({ x: x + r * Math.cos(angle), y: y + h, z: z + r * Math.sin(angle) }));
  let a = meridian(0);
  for (let i = 1; i <= 8; i++) {
    const b = meridian(i * Math.PI / 4);
    for (let j = 0; j < clay.length; j++) {
      s.quad('tile', [a[j], a[j + 1], b[j + 1], b[j]], { color: clay[j] });
    }
    s.triangle('tile', [b[5], a[5], { x, y: y - POT + .025, z }], { color: 0x100d0b });
    a = b;
  }
}

/** The chimney whose pots' top is `at`: a stone stack from inside the walls up through the ridge, a cap and two pots. */
function chimneyAt(s: Solid, at: Vec3, top: number, pitch: number): void {
  const stack = at.y - POT - CAP_H;
  span(s, 'stone', at.x - STACK / 2, at.x + STACK / 2, top - 0.3, stack, at.z - STACK / 2, at.z + STACK / 2);
  s.box('stone', at.x, stack - .105, at.z, 1, .105, 1, { color: 0x837168 });
  span(s, 'stone', at.x - CAP / 2, at.x + CAP / 2, stack, stack + CAP_H, at.z - CAP / 2, at.z + CAP / 2, { color: 0x9a948c });
  for (const sign of [-1, 1]) {
    chimneyPot(s, at.x + sign * .265, at.y, at.z);
    // Lead flashing bedded just inside the tile and turned up against both faces of the masonry.
    const apron = { color: 0x717371 };
    const y = stack - OVER_RIDGE + TILE_T / Math.cos(pitch) - .456 * Math.tan(pitch);
    s.box('stone', at.x, y - .009, sign * .456, 1.09, .045, .52, { ...apron, rot: [sign * pitch, 0, 0] });
    s.box('stone', at.x, y, sign * .455, .964, .17, .042, apron);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The cottages

/**
 * The cottage of look C, for a house of footprint p.w × p.d in its frame F: hollow, its walls `wallT` thick with both
 * faces, cut round the door and the windows; thin gable ends under the roof.
 */
function cottage(s: Solid, F: THREE.Matrix4, p: BaseProp, c: Cottage): void {
  const W = p.w / 2 - INSET, D = p.d / 2 - INSET, top = PLINTH + c.wallH, wall: Slot = c.walls === 'plaster' ? 'plaster' : 'wood', t = c.wallT;
  const walls = { color: c.wallColor };
  plinth(s, W, D, doorHalf(c.door), t);
  // The gable ends: the walls' thickness, their outer faces where the whole gable's were.
  for (const sx of [-1, 1]) s.gable(wall, sx * (W - t / 2), top, 0, t, c.rise, 2 * D, walls);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x0 = sx > 0 ? W + PROUD - BEAM : -W - PROUD, z0 = sz > 0 ? D + PROUD - BEAM : -D - PROUD;
    oakSpan(s, x0, x0 + BEAM, PLINTH, top, z0, z0 + BEAM);
  }
  for (const side of SIDES) {
    s.at(faceFrame(F, side, W, D), true);
    const f = c.faces[side] ?? {}, cut: Area[] = [...(f.keep ?? [])], wins = c.windows[side] ?? [];
    // The wall: the front and back run the whole width, the ends between them; its openings the panes and the door.
    const ends = side === 'left' || side === 'right', whole = ends ? D : W, run = ends ? D - t : W;
    const holes = wins.map((w): Area => ({ u0: w.u - w.w / 2, u1: w.u + w.w / 2, y0: w.y - w.h / 2, y1: w.y + w.h / 2 }));
    if (side === 'front') holes.push({ u0: -c.door.w / 2, u1: c.door.w / 2, y0: 0, y1: THRESHOLD + (c.door.h ?? DOOR_H) });
    wallCut(s, wall, -run, run, PLINTH, top, t, holes, walls, [-whole, whole, PLINTH, top, -t, 0]);
    for (const w of wins) cut.push(...windowAt(s, w));
    if (side === 'front') {
      cut.push(doorAt(s, c.door));
      lampAt(s, c.lamp * (doorHalf(c.door) + LAMP_SIDE));
    }
    f.extra?.(s);
    frameFace(s, side === 'front' || side === 'back' ? 2 * W : 2 * D, top, cut, c.rails ?? true);
    for (const sign of [-1, 1]) {
      // Flush square pegs in the posts. Only the end of each tenon is exposed.
      const u = sign * (whole - .1), z = PROUD + .006;
      for (const y of [PLINTH + .12, top - .12]) {
        s.quad('wood', [{ x: u - .034, y: y - .034, z }, { x: u + .034, y: y - .034, z },
          { x: u + .034, y: y + .034, z }, { x: u - .034, y: y + .034, z }], oak(u, y, z, 0xf5c788));
      }
    }
    if (side === 'front') tradeFront(s, p, top);
    if ((side === 'left' || side === 'right') && c.walls === 'plaster') gableTimber(s, D, top, c.rise);
  }
  s.at(F, true);
  const straw = p.kind === 'hut' ? REPAIRS[Number(p.id.slice(3)) - 1][2] : undefined;
  roofOf(s, c, W, D, top, straw);
  if (p.kind === 'hut') mendThatch(s, p, top, W, D, c.rise);
  const chimney = chimneyOf(p, c);
  if (chimney) chimneyAt(s, chimney, top, Math.atan2(c.rise, D));
  if (chimney && p.kind === 'cookhouse') {
    const hi = chimney.y - POT - CAP_H;
    for (let j = 0; j < 4; j++) s.box('stone', chimney.x, hi - .24 * (j + 1), 0, STACK + .02, .228, STACK + .02,
      { color: [0x513932, 0x745844, 0x957a63, 0xccaf91][j] });
  }
}

// Patch centre, trim, and thatch stain run left-to-right across the two rows of homes.
const REPAIRS = [
  [-2, 0x789b9b, 0xe4bb82], [-1.14, 0xc3d1a4, 0xf8e7b5], [-.92, 0xb4a79b, 0xd9cfaf],
  [-1.8, 0xb96746, 0xe6c691], [-1.32, 0x8ea15d, 0xffe2a0], [-1.96, 0x775d53, 0xc69c68],
] as const;

/** Join the underside, weathered ends and top of the thatch along one uneven edge. Each bundle
 * shares its cut with the next, so the front is continuous and needs no hidden side walls. */
function strawEdge(s: Solid, half: number, y: number, z: number, slope: number, thick: number,
  seed: number, colour: number, patch = Infinity): void {
  const sign = Math.sign(z), cos = Math.cos(slope), sin = Math.sin(slope), bundles = 33;
  const cut = (i: number): Quad => {
    const x = sign * half * (2 * i / bundles - 1);
    const newStraw = Math.abs(x - patch) < .4;
    const length = .052 + jitter(seed, i) * .065 + (newStraw ? .024 : 0);
    const fall = .013 + .035 * jitter(i, seed + 10);
    const at = (run: number, h: number): Vec3 =>
      ({ x, y: y - run * sin + h * cos, z: z + sign * (run * cos + h * sin) });
    return [at(0, 0), at(length, -fall), at(length, thick - fall), at(0, thick)];
  };
  let a = cut(0);
  s.quad('thatch', a, { color: colour });
  for (let i = 1; i <= bundles; i++) {
    const b = cut(i), fresh = Math.abs((a[0].x + b[0].x) / 2 - patch) < .4;
    const straw = { color: fresh ? 0xffefbf : colour };
    s.quad('thatch', [a[0], b[0], b[1], a[1]], straw);
    s.quad('thatch', [a[1], b[1], b[2], a[2]], straw);
    s.quad('thatch', [a[2], b[2], b[3], a[3]], straw);
    a = b;
  }
  s.quad('thatch', [a[3], a[2], a[1], a[0]], { color: colour });
}

function mendThatch(s: Solid, p: BaseProp, top: number, w: number, d: number, rise: number): void {
  const id = Number(p.id.slice(3)) - 1, [patch, , tint] = REPAIRS[id];
  const a = Math.atan2(rise, d), cos = Math.cos(a), sin = Math.sin(a), half = w + GABLE_OVER;
  const y = top - OVER * sin, z = d + OVER * cos;
  strawEdge(s, half, y, z, a, THATCH_T, id, tint, patch);
  strawEdge(s, half, y, -z, a, THATCH_T, id + 6, tint);
  // Fresh straw packed between two battens. The strands taper back into the old roof uphill.
  const strand = (k: number, high: boolean): Vec3 => {
    const run = high ? -.56 - jitter(k, id) * .24 : .48;
    const h = high ? THATCH_T - .008 : THATCH_T + .016 + .03 * jitter(id, k);
    return { x: patch + .13 * (k - 2), y: top - run * sin + h * cos, z: d + run * cos + h * sin };
  };
  for (let k = 0; k < 4; k++) {
    s.quad('thatch', [strand(k, false), strand(k + 1, false), strand(k + 1, true), strand(k, true)],
      { color: k % 2 ? 0xffedbd : 0xfff4da });
    const butt = (i: number) => ({ x: patch + .13 * (i - 2), y: y + THATCH_T * cos, z: z + THATCH_T * sin });
    s.quad('thatch', [butt(k), butt(k + 1), strand(k + 1, false), strand(k, false)], { color: 0xffdf9a });
  }
  for (const sx of [-1, 1]) {
    const run = -.035;
    s.box('wood', patch + sx * .26, top - run * sin + THATCH_T * cos, d + run * cos + THATCH_T * sin,
      .062, .05, 1.01, { color: 0xa48258, rot: [a, 0, 0] });
  }
}

/** A cupboard shutter, wash-line or tool rack sits flat against a bay, never in the doorway. */
function tradeFront(s: Solid, p: BaseProp, top: number): void {
  if (p.kind === 'hut') {
    const [u, trim] = REPAIRS[Number(p.id.slice(3)) - 1];
    // Lime wash patched where plaster meets the oak. Each strip shares its cut with its neighbour.
    const patch = Math.min(-1.22, u), z = .006;
    const edge = (k: number, raised: boolean): Vec3 => {
      const height = (.12 + .22 * jitter(k, u)) * Math.sin(.2 + k * .39);
      return { x: patch + .08 * (k - 3.5), y: raised ? RAIL[1] + height : RAIL[1] - .01, z };
    };
    const wash = { color: p.id === 'hut2' ? 0xece0c8 : 0xdcc6a1 };
    for (let k = 0; k < 7; k++) s.quad('plaster', [edge(k, false), edge(k + 1, false), edge(k + 1, true), edge(k, true)], wash);
    s.box('wood', 0, DOOR_HEAD + .026, .068, 1.52, .135, .07, { color: trim });
    for (const side of [-1, 1]) {
      s.box('wood', side * .655, PLINTH, .062, .1, DOOR_HEAD - PLINTH, .055, { color: trim });
    }
    if (p.id === 'hut3') s.box('plaster', 0, DOOR_HEAD + .054, .109, .65, .068, .01, { color: 0xcfc09f });
    if (p.id === 'hut4') {
      // Spare shutter stored beside the window, away from the working leaf and its hinges.
      for (let i = 0; i < 4; i++) s.box('wood', 1.942 + i * .076, 1.41, .08, .07, .682, .045, { color: trim });
      for (const y of [1.5, 1.94]) s.box('wood', 2.05, y, .111, .32, .06, .034, { color: OAK });
    }
    if (p.id === 'hut6') s.box('wood', -1.88, PLINTH, .075, .105, top - PLINTH, .06, { color: trim });
  }
  if (p.kind === 'cookhouse') {
    const x = 1.66;
    s.box('wood', x, 2.35, .127, 1.62, .09, .11, { color: OAK });
    for (const side of [-1, 1]) s.box('wood', x + side * .75, 2.33, .055, .09, .13, .19, { color: OAK });
    for (let i = 0; i < 3; i++) {
      const u = x + (i - 1) * .46, h = i === 1 ? 1.72 : 1.87, radius = i === 1 ? .255 : .175;
      s.box('stone', u, h, .135, .045, 2.38 - h, .042, { color: IRON });
      s.cyl('stone', u, h - .036, .15, radius, .072, 16, { rot: [Math.PI / 2, 0, 0], color: 0xe59b53 });
      s.cyl('stone', u, h - .02, .19, radius * .85, .04, 16, { rot: [Math.PI / 2, 0, 0], color: 0x935736 });
    }
  }
  if (p.kind === 'healer') {
    const x = -1.67;
    s.box('wood', x, 2.32, .126, 1.48, .06, .08, { color: OAK });
    for (const side of [-1, 1]) s.box('wood', x + side * .66, 2.29, .067, .084, .11, .17);
    for (let i = 0; i < 3; i++) {
      const u = x + (i - 1) * .42, bottom = 1.54 - i * .115;
      s.box('plaster', u, bottom, .147, .375, 2.39 - bottom, .04, { color: [0xffecd7, 0xd2ead6, 0xfff6e6][i] });
      s.box('plaster', u, bottom + .053, .17, .37, .049, .008, { color: 0x538874 });
      s.box('wood', u - .085, 2.3, .15, .043, .133, .08, { color: 0xd4a673 });
    }
  }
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
  const u = 3.49;
  for (let i = 0; i < 8; i++) {
    const x = u - .1 * Math.cos(7 * i), y = .56 + i * .162, width = 3.02 + .25 * Math.sin(7 * i);
    s.box('wood', x, y, .106, width, .14, .18, { color: 0xffdfa6 });
    // Pale freshly planed sapwood stands out against the weathered wall even in afternoon shade.
    s.box('plaster', x, y + .048, .197, width - .012, .085, .009, { color: [0xe5bf86, 0xc99461, 0xffdfac][i % 3] });
  }
  for (const side of [-1, 1]) s.box('wood', u + side * 1.28, .43, .169, .139, 2.08, .096, { color: DARK_OAK });
  s.box('wood', u, .41, .11, 3.32, .15, .2, { color: OAK });
  s.box('tile', u, 2.44, .19, 3.69, .087, .63, { color: 0xbca696, rot: [.25, 0, 0] });
  span(s, 'wood', -1.1, 1.1, 2.95, 3.35, -0.02, 0.08, { color: 0xe8d8c0 });
}

/**
 * The Chart House front's map board (today's, P2): a dark frame and a parchment sheet. The maze's lines, the zone letters and
 * the compass are not built: they are painted onto the parchment (render/base/words.ts, over `chartSheet()`).
 */
function mapBoard(s: Solid): void {
  for (const side of [-1, 1]) {
    s.box('wood', MAP_U + side * 1.016, MAP_Y - .775, .094, .101, 1.55, .112, { color: OAK });
    s.box('wood', MAP_U, MAP_Y + side * .715 - .05, .104, 2.28, .103, .115, { color: 0xc59769 });
  }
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

/** Each cottage's own look; its walls' height, roof's rise, door and windows are core/houseForm's (HOUSE_FORMS). */
const LOOKS: Readonly<Record<'cookhouse' | 'healer' | 'workshop' | 'chartHouse' | 'hut', CottageLook>> = {
  // Today: stone walls 3.4 m, a tiled roof rising 2.4 m, two front windows and one on the left end, the chimney at the
  // right end (today on the back slope, here astride the ridge).
  cookhouse: { walls: 'plaster', wallColor: 0xf6efe4, roof: 'tile', lamp: 1, chimney: 1, faces: {} },
  // Today: walls 3.0 m, a roof rising 2.0 m, a green door and a sign by it.
  healer: { walls: 'plaster', roof: 'tile', roofColor: 0xcfd3d6, doorColor: 0xc8e0b0, lamp: -1, faces: { front: { extra: healerFront } } },
  // Today: plank walls 3.6 m, a roof rising 2.4 m, a braced double door with a board over it, a window at each end.
  workshop: {
    walls: 'planks', wallColor: PLANKS, roof: 'tile', roofColor: 0xe6d2c0, lamp: 1, rails: false, doorColor: 0xf0e0d0,
    faces: { front: { keep: [{ u0: -1.15, u1: 1.15, y0: 2.95, y1: 3.35 }], extra: workshopFront } },
  },
  // Today: walls 3.6 m, a roof rising 2.2 m, the map board right of the door, a window on the front and one on the west
  // end; the east end's middle carries the runners' board.
  chartHouse: {
    walls: 'plaster', wallColor: 0xeef0ec, roof: 'tile', lamp: 1, chimney: -1,
    faces: {
      front: { keep: [{ u0: MAP_U - 1.1, u1: MAP_U + 1.1, y0: MAP_Y - 0.75, y1: MAP_Y + 0.75 }], extra: mapBoard },
      right: { keep: [RUNNER_BOARD], extra: runnerBacking },
    },
  },
  // Today: walls 2.6 m under thatch rising 1.6 m. The eave is 2.75 m here, so the door's lintel and the head beam fit over
  // a door people clear. No shutters: the window's would meet the corner post on one side and the door's jamb on the
  // other; its curtains are inside (render/base/rooms). Its door is 1.1 m clear (part 6.2; it was 0.95 m).
  hut: { walls: 'plaster', wallColor: 0xf2ead8, roof: 'thatch', lamp: -1, faces: {} },
};

/** A cottage of `kind`: its look with core/houseForm's sizes, door and windows. */
function cottageOf(kind: keyof typeof LOOKS): Cottage {
  const f = HOUSE_FORMS[kind], look = LOOKS[kind], windows: Partial<Record<Side, Win[]>> = {};
  for (const w of f.windows) (windows[w.side] ??= []).push(w);
  return { ...look, wallH: f.wallH, rise: f.rise, wallT: f.wallT, windows, door: { w: f.door.w, leaves: f.door.leaves, h: f.door.head - THRESHOLD, color: look.doorColor } };
}
const COTTAGES: Readonly<Record<keyof typeof LOOKS, Cottage>> = {
  cookhouse: cottageOf('cookhouse'), healer: cottageOf('healer'), workshop: cottageOf('workshop'), chartHouse: cottageOf('chartHouse'), hut: cottageOf('hut'),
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
const BELL_DOOR: Door = { w: HOUSE_FORMS.bellTower.door.w, h: HOUSE_FORMS.bellTower.door.head - SILL_Y };
/** The bell tower's ground room's ceiling: a slab of the shaft's stone this thick over TOWER_CEILING (its boards are render/base/rooms'). */
const TOWER_SLAB = 0.25;

/**
 * The bell tower (today's): a stone shaft to 9.9 m with slits up it, an open belfry of four oak posts with a rail round
 * them and the beam at BELL_PIVOT the bell hangs from, a plate on the posts and a four-sided tile spire whose point is
 * 14 m up. No lamp and no glass.
 */
function bellTower(s: Solid, F: THREE.Matrix4, p: BaseProp): void {
  const W = p.w / 2 - INSET, D = p.d / 2 - INSET, shaft = 9.6, floor = 9.9, tint = { color: 0xf0e8dc }, door = BELL_DOOR, t = HOUSE_FORMS.bellTower.wallT;
  plinth(s, W, D, doorHalf(door), t);
  // The shaft: hollow walls round the ground room up to its ceiling's slab, solid stone over it; one stone throughout.
  const room = TOWER_CEILING + TOWER_SLAB, whole = [-W, W, PLINTH, shaft, -D, D] as const, stone = { ...tint, uvOf: whole };
  span(s, 'stone', -W, W, room, shaft, -D, D, stone);
  span(s, 'stone', -W, W, PLINTH, room, -D, -D + t, stone);
  span(s, 'stone', -W, -W + t, PLINTH, room, -D + t, D - t, stone);
  span(s, 'stone', W - t, W, PLINTH, room, -D + t, D - t, stone);
  const dw = door.w / 2, head = THRESHOLD + (door.h ?? DOOR_H);
  span(s, 'stone', -W, -dw, PLINTH, room, D - t, D, stone);
  span(s, 'stone', dw, W, PLINTH, room, D - t, D, stone);
  span(s, 'stone', -dw, dw, head, room, D - t, D, stone);
  // Dressed quoins turn each corner, alternating long and short returns. Keep the existing
  // mortar beds aligned across both faces, even where a block projects further out.
  for (let row = 0, low = PLINTH; low < shaft; row++, low += .8) {
    const high = Math.min(low + .8, shaft);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const proud = .034 + .022 * jitter(sx, row + sz);
      const w = row % 2 ? .38 : .66, d = row % 2 ? .66 : .38;
      s.box('stone', sx * (W + proud - w / 2), low, sz * (D + proud - d / 2), w, high - low, d,
        { uvOf: whole, color: row === 0 ? 0xb1ad94 : row % 2 ? 0xe2d6be : 0xfff9e9 });
    }
  }
  span(s, 'stone', -W - 0.2, W + 0.2, shaft, floor, -D - 0.2, D + 0.2, tint);
  s.at(faceFrame(F, 'front', W, D), true);
  doorAt(s, door);
  // Weather box around the bell line above the entrance.
  for (const side of [-1, 1]) s.box('wood', side * .36, 2.61, .125, .134, 1.12, .29, { color: OAK });
  s.box('wood', 0, 3.68, .168, 1.04, .107, .45, { color: DARK_OAK, rot: [.14, 0, 0] });
  s.cyl('wood', 0, 3.05, .124, .24, .14, 16, { rot: [Math.PI / 2, 0, 0], color: 0xc5a06b });
  s.box('wood', 0, 2.56, .13, .78, .08, .27, { color: OAK });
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
  const hw = p.w / 2, hd = p.d / 2, t = SHELTER_WALL, foot = 0.3, { back, front, eave } = SHELTER_ROOF, k = (front - back) / (2 * hd);
  /** The roof's underside over z. */
  const under = (z: number): number => back + (z + hd) * k;
  for (const sign of [-1, 1]) {
    const x = sign * (hw - .17);
    s.cyl('wood', x, .29, hd - .1, .135, 2.46, 10, { color: OAK });
    s.box('wood', x - sign * .26, 2.28, hd - .1, .77, .11, .12, { ...oak(x, 2, hd), rot: [0, 0, -sign * Math.PI / 4] });
    for (const y of [.59, 2.35]) for (let j = 0; j < 4; j++)
      s.cyl('plaster', x, y + j * .039, hd - .1, .153, .034, 10, { color: 0xb99a68, rot: [.043, 0, -.033] });
  }
  s.box('wood', hw - .41, 1.58, .52, .48, .075, 1.12, { color: DARK_OAK });
  for (let j = 0; j < 3; j++) s.box('plaster', hw - .41, 1.656 + j * .071, .52, .402, .07, .95 - .05 * j,
    { color: j === 1 ? 0x789993 : 0xdbcb9d, turnY: j * .04 });
  span(s, 'stone', -hw - 0.02, hw + 0.02, 0, foot, -hd - 0.02, -hd + t + 0.02);
  for (const sx of [-1, 1]) span(s, 'stone', sx > 0 ? hw - t - 0.02 : -hw - 0.02, sx > 0 ? hw + 0.02 : -hw + t + 0.02, 0, foot, -hd + t + 0.02, hd + 0.02);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x0 = sx > 0 ? hw - t : -hw, z0 = sz > 0 ? hd - t : -hd;
    oakSpan(s, x0, x0 + t, foot, under(z0 + t) + 0.01, z0, z0 + t);
  }
  const planks: ShapeOpts = {
    color: PLANKS,
    tint: (q, c) => {
      const damp = Math.max(0, 1 - (q.y - foot) / .65);
      c.multiplyScalar(1 - .4 * damp);
      c.b *= 1 - .24 * damp;
    },
  };
  // Boards cut from different stretches of the same timber, with a slight lap at the joints.
  const head = under(-hd + t) + .01, lining = -hd + .14;
  span(s, 'wood', -hw + t, hw - t, foot, head, lining, -hd + t, planks);
  for (let i = 0, y = foot; y < head; i++, y += PLANK_PITCH) {
    const offset = jitter(i, 17) * 1.8, inset = .023 * jitter(i, 3);
    span(s, 'wood', -hw + t, hw - t, y, Math.min(head, y + PLANK_PITCH), -hd - inset, lining, {
      ...planks, uvOf: [-hw - offset, hw + offset, foot, head, -hd, -hd + t],
    });
  }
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
  const T = 0.25, a = Math.atan(k), zb = -hd - 0.15, zf = hd + eave, zm = (zb + zf) / 2, len = (zf - zb) / Math.cos(a);
  const cy = under(zm) + (T / 2) * Math.cos(a), cz = zm - (T / 2) * Math.sin(a);
  s.box('thatch', 0, cy - T / 2, cz, 2 * hw + 0.4, T, len, { rot: [-a, Math.PI, 0] });
  strawEdge(s, hw + .2, under(zf), zf, -a, T, 12, 0xf2d19b);
}

// ---------------------------------------------------------------------------------------------------------------

/**
 * House `p`, built on `s` in its own frame (which this sets, so `s.bounds` then reads the house alone). Its glass is
 * tagged with its index among the walk-in houses (core/baseLayout WALKIN_HOUSES), its door's lamp with −1.
 */
export function addHouse(s: Solid, p: BaseProp): void {
  const F = frameOf(p), tag = s.tag;
  s.at(F);
  s.tag = WALKIN_HOUSES.findIndex((h) => h.id === p.id);
  if (p.kind === 'bellTower') bellTower(s, F, p);
  else if (p.kind === 'shelter') shelter(s, p);
  else if (isCottage(p.kind)) cottage(s, F, p, COTTAGES[p.kind]);
  else throw new Error(`addHouse: ${p.id} is a ${p.kind}, not a house`);
  s.tag = tag;
}

/** A walk-in house's door as it hangs: its leaves' total width, height and foot, the wall face's z, its colour, and its leaves. */
export interface DoorHang { w: number; h: number; foot: number; face: number; color: number; leaves: 1 | 2 }

/** The door of walk-in house `p` in its own frame (doorOf, with its leaves). */
export function doorHang(p: BaseProp & { kind: WalkInKind }): DoorHang {
  const d = p.kind === 'bellTower' ? BELL_DOOR : COTTAGES[p.kind].door;
  return { w: d.w, h: d.h ?? DOOR_H, foot: THRESHOLD, face: p.d / 2 - INSET, color: d.color ?? DOOR, leaves: d.leaves ?? 1 };
}

/**
 * Every shutter of walk-in house `p`, in its own frame: the wall it is on, the window's place, and its two leaves
 * (shutterLeaves). The houses that have shutters are today's: the cookhouse's and the healer's front windows and the
 * Chart House's front window.
 */
export function shuttersOf(p: BaseProp & { kind: WalkInKind }): { side: Side; W: number; D: number; win: Win }[] {
  const W = p.w / 2 - INSET, D = p.d / 2 - INSET;
  return HOUSE_FORMS[p.kind].windows.filter((w) => w.shutters).map((win) => ({ side: win.side, W, D, win }));
}

/** Whether `kind` is one of the walk-in houses (core/houseForm). */
export const walksIn = (kind: string): kind is WalkInKind => isWalkIn(kind);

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
 * The windows and lamps (the glass slot) of a standard glass material (the houses exhibit's; the base's own is
 * render/base/glass, lit by HouseLife) lit from the sky: dark by day, 9 at dusk, 12 at night (windowGlow); in a story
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
