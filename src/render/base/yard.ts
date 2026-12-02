import * as THREE from 'three';
import { BASE_PROPS, BEDROLL_ANCHOR, BED_OFFSET, SHELTER, type BaseProp } from '../../core/baseLayout';
import { PLACE_SLOTS, placeSpot } from '../../people/places';
import { SEAT } from '../characters';
import { BEAM_Y, COIL_R, DRUM_AT, DRUM_Y, PULLEY_Y, ROPE_R, SHEAVE_AT, ropeRun, turnedFrame } from './lift';
import { OAK, PLANK_BAND } from './materials';
import { Solid, frameOf, type ShapeOpts, type Slot } from './solid';
import type { Quad, Vec3 } from './vec3';

// The yard's things in look C (the mockup's `props` and `campfire`), built with the solid kit: the pen, the campfire's ring and
// logs, the duty board, the woodpile, the herb bed, the fields' edging, what stays still of the hatch, the fire's seats and
// the bedroll. Wood, stone and plaster, and the hatch lamp's glass (cloth, paper, straw, soil and rope take the plaster slot with a colour; iron and water
// the stone's). Everything is drawn where today's base draws it, on the same footprints (the grass leaves them 0.25 m clear,
// 0.3 m round the pen: baseMask). Nothing here is added to the game yet; Task 13 swaps it in.

/** The props this file draws. `cage` is the hatch's static half (the curb, the mouth, the headframe, the sheave's mounting, the winch, the rope's run, a bell and a lamp): CageView and LiftWheels hold the moving parts (P2, part 3). */
export const YARD_KINDS = ['pen', 'campfire', 'board', 'woodpile', 'herbBed', 'field', 'cage'] as const;

/** A cheap hash in 0..1 for cosmetic jitter: the same numbers as render/base.ts's `jitter`, so the rows and turns are as they were. */
export const jitter = (a: number, b: number): number => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

// Copied from render/base.ts, each pinned to it by a test (P15); LOG_LENGTH is the old fire seats', which base.ts no longer
// holds (Task 13), pinned to their 0.85 m.
/** A fire seat's log is LOG_LENGTH long; its radius follows SEAT.height (seatRadius), so it is grounded whatever the seat's height. */
const LOG_LENGTH = 0.85;
/** How far a seat log's flat bottom sinks into the ground, so it never floats. */
const SEAT_SINK = 0.01;
/** The hatch's stone curb: CURB m wide and CURB_H tall round the shaft. */
const CURB = 0.35;
const CURB_H = 0.45;

// Colours, 0xRRGGBB as written, as tints over the sets (their own colours are darker: the timber set's base is the oak's).
const SOIL = 0x4e3a28;
const SOIL_RIDGE = 0x644a32;
const ASH = 0x1a1410;
const IRON = 0x3a3c3e;
const STRAW = 0xb39457;
/** The sawn ends of a woodpile's logs. */
const LOG_END = 0xe8d2b0;
/** Tints for the seats' logs, and for the woodpile's, which stay under the sawn ends' 0xe8d2b0 so the ends read lighter (over the timber set, whose own colour is dark). */
const LOG_TINTS: readonly number[] = [0xf6e8d4, 0xffeed8, 0xe2d0b8];
const PILE_TINTS: readonly number[] = [0xd2b996, 0xdcc3a0, 0xc2a886];
const RAIL = 0xfff1de;
const BOARD = 0xfff4e4;
const SHED = 0xf3e0c6;
const SHED_ROOF = 0xd8bea0;
const CHAR = 0x9a8470;
const STONE_TINTS: readonly number[] = [0xd8d0c4, 0xc4bcb0, 0xe4ddd2, 0xb8b0a6];

const HALF_SIDE = Math.PI / 8;
const UP_LYING = Math.PI / 2;

/** A log lying along x with its centre `cy` up, `h` long and `r` thick, its axis then turned by `turn` about the vertical. */
function lying(s: Solid, x: number, cy: number, z: number, r: number, h: number, sides: number, o: { turnY?: number; color?: number; tilt?: number; spin?: number }): void {
  s.cyl('wood', x, cy - h / 2, z, r, h, sides, { rot: [o.spin ?? 0, 0, UP_LYING - (o.tilt ?? 0)], turnY: o.turnY, color: o.color });
}

/** The pen: a post-and-rail fence round the footprint, a braced gate in the middle of its front (+z), a shed, a trough and two bales. */
function pen(s: Solid, p: BaseProp): void {
  const { w, d } = p, hx = w / 2 - 0.07, hz = d / 2 - 0.07, GATE = 2.4, g = GATE / 2;
  const post = (x: number, z: number, h = 1.2): void => { s.box('wood', x, 0, z, 0.14, h, 0.14, { color: OAK, band: PLANK_BAND }); };
  const rail = (y: number, x: number, z: number, len: number, alongX: boolean, color = RAIL): void => {
    s.box('wood', x, y - 0.045, z, alongX ? len : 0.06, 0.09, alongX ? 0.06 : len, { color, band: PLANK_BAND });
  };
  const along = (len: number): number => Math.ceil(len / 2);
  // Posts every 2 m or less round the edge. The front row stops short of the gate, whose own posts stand at its sides.
  for (let i = 0; i <= along(2 * hx); i++) {
    const x = -hx + (i * 2 * hx) / along(2 * hx);
    post(x, -hz);
    if (Math.abs(x) > g + 0.2) post(x, hz);
  }
  for (const sx of [-1, 1]) post(sx * g, hz, 1.3);
  for (let i = 1; i < along(2 * hz); i++) for (const sx of [-1, 1]) post(sx * hx, -hz + (i * 2 * hz) / along(2 * hz));
  // Two rails between them: round the back and sides, and along the front either side of the gate.
  for (const y of [0.5, 1.0]) {
    rail(y, 0, -hz, 2 * hx, true);
    for (const sx of [-1, 1]) {
      rail(y, sx * hx, 0, 2 * hz, false);
      rail(y, sx * (g + (hx - g) / 2), hz, hx - g, true);
    }
  }
  // The gate: three slats between two stiles, and the brace from the bottom slat at one side to the top slat at the other.
  for (const y of [0.35, 0.7, 1.05]) rail(y, 0, hz, GATE - 0.14, true, 0xfff6e8);
  for (const sx of [-1, 1]) s.box('wood', sx * (g - 0.07), 0.25, hz + 0.01, 0.07, 0.95, 0.05, { color: 0xfff6e8, band: PLANK_BAND });
  const run = GATE - 0.1, brace = Math.hypot(run, 0.7);
  s.box('wood', 0, 0.7 - 0.04, hz + 0.045, brace, 0.08, 0.04, { rot: [0, 0, Math.atan2(0.7, run)], color: 0xfff6e8, band: PLANK_BAND });
  // A shed at the back left, a trough and two bales: the goats that live here walk about them (render/animals).
  const sx0 = -hx + 2.2, sz0 = -hz + 1.4;
  s.box('wood', sx0, 0, sz0, 4, 1.9, 2.4, { color: SHED });
  s.box('wood', sx0, 2.0 - 0.07, -hz + 1.45, 4.4, 0.14, 2.9, { rot: [0.12, 0, 0], color: SHED_ROOF });
  const tx = 2.5, tz = -hz + 1.0;
  s.box('wood', tx, 0, tz, 2.0, 0.1, 0.6, { color: RAIL });
  for (const sz of [-1, 1]) s.box('wood', tx, 0.1, tz + sz * 0.27, 2.0, 0.35, 0.06, { color: RAIL, band: PLANK_BAND });
  for (const sx of [-1, 1]) s.box('wood', tx + sx * 0.97, 0.1, tz, 0.06, 0.35, 0.48, { color: RAIL });
  s.box('stone', tx, 0.1, tz, 1.88, 0.25, 0.48, { color: 0x5a6a72 }); // the water
  for (const [x, z, turn] of [[4.8, -0.6, 0.3], [5.4, 0.7, -0.2]] as const) s.box('plaster', x, 0, z, 1.1, 0.6, 0.7, { turnY: turn, color: STRAW });
}

/** The campfire: a ring of twelve stone blocks round a bed of ash, and four logs crossed over it. The flames are Task 10's. */
function campfire(s: Solid): void {
  const R = 0.8;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, j = jitter(i, 5), k = jitter(i, 9);
    s.box('stone', Math.cos(a) * R, 0.03, Math.sin(a) * R, 0.34 + 0.06 * j, 0.2 + 0.08 * k, 0.28, {
      rot: [(k - 0.5) * 0.25, 0, (j - 0.5) * 0.25], turnY: -a + (j - 0.5) * 0.5, color: STONE_TINTS[i % STONE_TINTS.length],
    });
  }
  s.cyl('stone', 0, 0, 0, 0.7, 0.04, 14, { top: 0.62, color: ASH });
  // Two crossed pairs: each log rises toward one end, so the pair makes an X seen from the side.
  for (let k = 0; k < 4; k++) lying(s, 0, 0.23 + 0.07 * (k % 2), 0, 0.08, 1.1, 7, { tilt: 0.25, turnY: 0.3 + (k * Math.PI) / 2, color: CHAR });
}

/**
 * Where the duty board's painted page lies, in the board prop's frame (x along its front, +z out): the papers, the header's letters
 * and the nails are painted onto it (render/base/words.ts), not built. 2.04 x 1.275 m, aspect 1.6, its top `header` m being the
 * header board; it floats 6 mm before the backing's face (z 0.05) and between the posts.
 */
export const BOARD_SHEET = { x0: -1.02, x1: 1.02, y0: 1.025, y1: 2.3, z: 0.056, header: 0.3 } as const;

/** The painted page's corners in the world, bottom-left, bottom-right, top-right, top-left seen from the front. */
export function boardSheet(): Quad {
  const to = frameOf(BASE_PROPS.find((p) => p.id === 'dutyBoard')!), { x0, x1, y0, y1, z } = BOARD_SHEET;
  const at = (x: number, y: number): Vec3 => { const v = new THREE.Vector3(x, y, z).applyMatrix4(to); return { x: v.x, y: v.y, z: v.z }; };
  return [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
}

/** A colour with each channel scaled by `k` (below 1 darkens it), for a plank's or a shingle's own tint. */
function shade(c: number, k: number): number {
  const ch = (shift: number): number => Math.min(255, Math.round(((c >> shift) & 255) * k));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** A mix of two colours, `t` of the way from `a` to `b`. */
function mix(a: number, b: number, t: number): number {
  const ch = (shift: number): number => Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** The pent roof's pitch, from the back edge at height 2.78 (z -0.2) down to the front edge at 2.58 (z 0.42). */
const ROOF_BACK = { y: 2.78, z: -0.2 }, ROOF_FRONT = { y: 2.58, z: 0.42 };
const ROOF_RUN = ROOF_FRONT.z - ROOF_BACK.z, ROOF_FALL = ROOF_BACK.y - ROOF_FRONT.y;
const ROOF_SLOPE = Math.hypot(ROOF_RUN, ROOF_FALL), ROOF_TILT = Math.atan2(ROOF_FALL, ROOF_RUN);
/** The roof board's thickness, and how far its top follows the pitch line (the underside is that much lower). */
const ROOF_BOARD = 0.05;
/** The posts' top: 2.64 m, where the roof board's underside meets the posts' front face, so no post pokes through the roof (a taller one did, by 3 cm). */
const POST_TOP = 2.64;

/**
 * The duty board, a village notice board: two oak posts under a small shingled pent roof (a roof board with four rows of wood
 * shingles, braced from each post), between them a backing of five planks under a header board with a cap moulding, a ledge
 * rail at its foot, and an iron lantern hook on the right post's front (the stone slot: no lantern, no glass, no light). The
 * papers, the header's letters and the nails that hold them are not built: they are painted onto `BOARD_SHEET` (render/base/words.ts).
 */
function board(s: Solid): void {
  const post = 0.16, px = 1.1, plank = 0.1, rows = 4;
  // The posts: oak, from the ground up under the roof.
  for (const sx of [-1, 1]) s.box('wood', sx * px, 0, 0, post, POST_TOP, post, { color: OAK, band: PLANK_BAND });
  // The backing: five planks stacked from 0.95 to 2.0, each its own tint and its own strip of the timber set, so the seams read.
  const bands: readonly (readonly [number, number])[] = [[0.03, 0.17], [0.23, 0.37], [0.43, 0.57], [0.63, 0.77], [0.83, 0.97]];
  for (let i = 0; i < 5; i++) {
    s.box('wood', 0, 0.95 + (i * 1.05) / 5, 0, 2.04, 1.05 / 5, plank, { color: shade(BOARD, 0.94 + 0.06 * jitter(i, 41)), band: bands[i] });
  }
  // The header board above them, oak, its face painted over with the letters; a cap moulding on it (its front 5 mm proud of the posts' faces, so the two never z-fight), and a ledge rail at the foot.
  s.box('wood', 0, 2.0, 0, 2.04, 0.3, plank, { color: OAK, band: PLANK_BAND });
  s.box('wood', 0, 2.3, 0.01, 2.16, 0.06, 0.15, { color: OAK, band: PLANK_BAND });
  s.box('wood', 0, 0.92, 0.025, 2.12, 0.06, 0.17, { color: OAK, band: PLANK_BAND });

  // The roof, in its own frame: `u` m down the slope from the back edge, `h` m along its normal from the roof board's top.
  // A box turned about x by the tilt lies along the slope with its top facing out and up.
  const yAt = (u: number, h: number): number => ROOF_BACK.y - u * Math.sin(ROOF_TILT) + h * Math.cos(ROOF_TILT);
  const zAt = (u: number, h: number): number => ROOF_BACK.z + u * Math.cos(ROOF_TILT) + h * Math.sin(ROOF_TILT);
  const onRoof = (x: number, u0: number, len: number, h0: number, h1: number, wide: number, color: number): void => {
    const uc = u0 + len / 2, hc = (h0 + h1) / 2;
    s.box('wood', x, yAt(uc, hc) - (h1 - h0) / 2, zAt(uc, hc), wide, h1 - h0, len, { rot: [ROOF_TILT, 0, 0], color });
  };
  onRoof(0, 0, ROOF_SLOPE, -ROOF_BOARD, 0, 2.7, shade(OAK, 0.9));
  // A wedge on each post's top fills the gap the pitch leaves under the roof board, flush with the post's front and back.
  const wedge = post / Math.cos(ROOF_TILT), wedgeU = (0.2 + 0.09 * Math.sin(ROOF_TILT)) / Math.cos(ROOF_TILT) - wedge / 2; // centred on the post's z = 0 at h = -0.09
  for (const sx of [-1, 1]) onRoof(sx * px, wedgeU, wedge, -0.14, -0.04, post - 0.01, OAK);
  // Four rows of shingles, the back row highest and lapping the next, staggered by half a shingle row on row, each its own length and tint.
  const SH = 0.225, cols = Math.round(2.7 / SH), lap = (ROOF_SLOPE - 0.26) / (rows - 1);
  for (let r = 0; r < rows; r++) {
    const thick = 0.025 + 0.012 * (rows - 1 - r), off = (r % 2) * (SH / 2);
    for (let c = 0; c <= cols; c++) {
      const x0 = Math.max(-1.35, -1.35 + c * SH - off), x1 = Math.min(1.35, -1.35 + (c + 1) * SH - off);
      if (x1 - x0 < 0.05) continue;
      const len = 0.26 + (jitter(r * 7 + c, 3) - 0.5) * 0.06, tint = mix(0x9a8670, 0xb09a80, jitter(c, r + 17));
      onRoof((x0 + x1) / 2, Math.min(r * lap, ROOF_SLOPE - len), len, 0, thick, x1 - x0 - 0.006, tint);
    }
  }
  // A brace from each post's front, at the header's top, up and out to the roof's front underside.
  const braceX = 1.15, y0 = 2.3, z0 = 0.06, zEnd = 0.38;
  const yEnd = ROOF_BACK.y - (zEnd - ROOF_BACK.z) * (ROOF_FALL / ROOF_RUN) - ROOF_BOARD / Math.cos(ROOF_TILT) + 0.01;
  const rise = Math.atan2(yEnd - y0, zEnd - z0), blen = Math.hypot(zEnd - z0, yEnd - y0);
  for (const sx of [-1, 1]) {
    s.box('wood', sx * braceX, (y0 + yEnd) / 2 - 0.02, (z0 + zEnd) / 2, 0.04, 0.04, blen, { rot: [-rise, 0, 0], color: OAK, band: PLANK_BAND });
  }

  // The lantern hook, iron: an arm out from the right post's front, and a hook hanging from its end with its tip turned back.
  s.box('stone', 1.06, 2.42, 0.2, 0.03, 0.02, 0.24, { color: IRON });
  s.box('stone', 1.06, 2.32, 0.305, 0.02, 0.12, 0.02, { color: IRON });
  s.box('stone', 1.06, 2.32, 0.27, 0.02, 0.02, 0.055, { color: IRON });
}

/** The woodpile: logs lying along its front in rows of 5, 4, 3 and 2, held at each end by two stakes, their sawn ends lighter. */
function woodpile(s: Solid, p: BaseProp): void {
  const { w, d } = p, r = 0.15, len = w - 0.3;
  for (let row = 0, y = r; row < 4; row++, y += r * 1.75) {
    const n = 5 - row;
    for (let i = 0; i < n; i++) {
      const z = (i - (n - 1) / 2) * ((d - 2 * r) / 4), x = (jitter(row, i) - 0.5) * 0.12, l = len - jitter(i, row + 3) * 0.2;
      lying(s, x, y, z, r, l, 8, { color: PILE_TINTS[(row + i) % PILE_TINTS.length], spin: HALF_SIDE });
      for (const e of [-1, 1]) lying(s, x + e * (l / 2 + 0.004), y, z, r * 0.97, 0.012, 8, { color: LOG_END, spin: HALF_SIDE });
    }
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.box('wood', sx * (w / 2 - 0.08), 0, sz * (d / 2 - 0.08), 0.1, 1.15, 0.1, { color: OAK, band: PLANK_BAND });
}

/** The herb bed: soil edged in a wood frame 0.25 m high, four rows of low herbs, a few in flower. Walkable, like a field. */
function herbBed(s: Solid, p: BaseProp): void {
  const { w, d } = p, edge = 0.12, H = 0.25;
  for (const sz of [-1, 1]) {
    s.box('wood', 0, 0, sz * (d / 2 - edge / 2), w, H, edge, { color: RAIL, band: PLANK_BAND });
    s.box('wood', sz * (w / 2 - edge / 2), 0, 0, edge, H, d - 2 * edge, { color: RAIL, band: PLANK_BAND });
  }
  s.box('plaster', 0, 0, 0, w - 2 * edge, 0.08, d - 2 * edge, { color: SOIL });
  const rows = 4, step = 0.5, n = Math.floor((w - 1) / step);
  for (let r = 0; r < rows; r++) {
    const z = (r - (rows - 1) / 2) * ((d - 0.8) / (rows - 1));
    s.box('plaster', 0, 0.05, z, w - 0.5, 0.1, 0.4, { color: SOIL_RIDGE });
    for (let i = 0; i <= n; i++) {
      const x = -(n * step) / 2 + i * step + (jitter(r, i) - 0.5) * 0.12, zz = z + (jitter(i, r + 11) - 0.5) * 0.1;
      if (r % 2 === 0) s.cyl('plaster', x, 0.12, zz, 0.17, 0.2, 6, { top: 0.08, color: r === 0 ? 0x5f8a45 : 0x7d9a6a });
      else {
        s.cyl('plaster', x, 0.14, zz, 0.07, 0.45, 5, { top: 0, color: 0x6a5a9a });
        s.cyl('plaster', x, 0.1, zz, 0.1, 0.14, 5, { top: 0.04, color: 0x4f7a3a });
      }
    }
  }
}

/** A field: four edging boards 0.12 m high and nothing inside. What grows there follows its bed (render/crops); the dirt under it is the path mesh's. */
function field(s: Solid, p: BaseProp): void {
  const { w, d } = p, edge = 0.12;
  for (const sz of [-1, 1]) {
    s.box('wood', 0, 0, sz * (d / 2 - edge / 2), w, edge, edge, { color: RAIL, band: PLANK_BAND });
    s.box('wood', sz * (w / 2 - edge / 2), 0, 0, edge, edge, d - 2 * edge, { color: RAIL, band: PLANK_BAND });
  }
}

/** A rope's colour: base.ts's ROPE, as a tint over the plaster slot. */
const ROPE_TINT = 0xa08a62;
/** The bell's bronze. */
const BRONZE = 0x8c6b3c;
/** A joint between two blocks of the curb. */
const JOINT = 0.01;
/** The iron lip's width, from the inner face of the curb outward, and its height (it ends flush with the curb's top). */
const LIP = 0.05;
const LIP_H = 0.03;

type V3 = THREE.Vector3;
const v3 = (x: number, y: number, z: number): V3 => new THREE.Vector3(x, y, z);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** A shape standing on y turned to run from `a` to `b`: its middle, its length and the XYZ Euler that takes ŷ onto the direction. */
function axisOf(a: V3, b: V3): { mid: V3; len: number; rot: readonly [number, number, number] } {
  const d = b.clone().sub(a), len = d.length();
  const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(Y_AXIS, d.divideScalar(len)), 'XYZ');
  return { mid: a.clone().add(b).multiplyScalar(0.5), len, rot: [e.x, e.y, e.z] };
}

/** A square-sectioned bar, `t` thick, whose long axis runs from `a` to `b`. */
function strut(s: Solid, slot: Slot, a: V3, b: V3, t: number, o: ShapeOpts): void {
  const { mid, len, rot } = axisOf(a, b);
  s.box(slot, mid.x, mid.y - len / 2, mid.z, t, len, t, { ...o, rot });
}

/** A round bar of radius `r` from `a` to `b`. */
function rod(s: Solid, slot: Slot, a: V3, b: V3, r: number, sides: number, o: ShapeOpts): void {
  const { mid, len, rot } = axisOf(a, b);
  s.cyl(slot, mid.x, mid.y - len / 2, mid.z, r, len, sides, { ...o, rot });
}

/** A flat strap plate on a timber's outer face (its normal x), `h` along `dir` and `d` across, with two bolt heads on it. */
function strap(s: Solid, at: V3, dir: V3, rot: readonly [number, number, number], sg: number, h: number, d: number): void {
  const outer = at.clone().add(v3(sg * 0.006, 0, 0));
  s.box('stone', outer.x, outer.y - h / 2, outer.z, 0.012, h, d, { color: IRON, rot });
  for (const k of [-1, 1]) {
    const bolt = at.clone().addScaledVector(dir, k * h * 0.27).add(v3(sg * 0.03, 0, 0));
    s.box('stone', bolt.x, bolt.y - 0.02, bolt.z, 0.04, 0.04, 0.04, { color: IRON, rot });
  }
}

/** The curb: blocks about 0.75 m long with joints, an iron-capped liner round the opening, the same outer extents and top as ever. */
function curb(s: Solid, p: BaseProp): void {
  const half = p.w / 2, inner = half - CURB, from = inner + LIP;
  const blocks = (lo: number, hi: number, put: (u: number, len: number, i: number) => void): void => {
    const n = Math.max(1, Math.round((hi - lo) / 0.75)), len = (hi - lo - (n - 1) * JOINT) / n;
    for (let i = 0; i < n; i++) put(lo + i * (len + JOINT) + len / 2, len, i);
  };
  const tint = (i: number, k: number): number => STONE_TINTS[(i + k) % STONE_TINTS.length];
  for (const sg of [-1, 1]) {
    const k = sg < 0 ? 0 : 2;
    // The sides along x run the full width; the sides along z fit between them, both starting LIP out from the opening.
    blocks(-half, half, (u, len, i) => { s.box('stone', u, 0, sg * (from + (half - from) / 2), len, CURB_H, half - from, { color: tint(i, k) }); });
    blocks(-from, from, (u, len, i) => { s.box('stone', sg * (from + (half - from) / 2), 0, u, half - from, CURB_H, len, { color: tint(i, k + 1) }); });
    // The liner under the lip, and the lip: 0.05 wide, ending exactly at the curb's top so nothing overhangs the opening.
    s.box('stone', 0, 0, sg * (inner + LIP / 2), 2 * from, CURB_H - LIP_H, LIP, { color: STONE_TINTS[0] });
    s.box('stone', sg * (inner + LIP / 2), 0, 0, LIP, CURB_H - LIP_H, 2 * inner, { color: STONE_TINTS[0] });
    s.box('stone', 0, CURB_H - LIP_H, sg * (inner + LIP / 2), 2 * from, LIP_H, LIP, { color: IRON });
    s.box('stone', sg * (inner + LIP / 2), CURB_H - LIP_H, 0, LIP, LIP_H, 2 * inner, { color: IRON });
  }
}

/** The leg's centre line in x (a leg's two timbers share it) and the timbers' thickness. */
const LEG_X = 1.32;
const TIMBER = 0.2;

/** The two timbers of the leg at x = `x`, front (toward the way out) then back, each from its sole plate to the beam's underside. */
function timbersAt(x: number): readonly (readonly [V3, V3])[] {
  return [[v3(x, CURB_H, -0.8), v3(x, BEAM_Y, 0.26)], [v3(x, CURB_H, 1.25), v3(x, BEAM_Y, 0.46)]];
}

/** The point on timber `i` of the leg at x = `x` (0 front, 1 back) at height `y`, on its axis. */
function onAxis(x: number, i: number, y: number): V3 {
  const [a, b] = timbersAt(x)[i];
  return a.clone().lerp(b, (y - a.y) / (b.y - a.y));
}

/** The braced legs and the capping beam over the shaft, with their strap plates and bolts. */
function headframe(s: Solid): void {
  const wood = { color: OAK, band: PLANK_BAND } as const;
  const T = TIMBER;
  for (const sg of [-1, 1]) {
    const x = sg * LEG_X;
    const timbers = timbersAt(x);
    const at = (i: number, y: number): V3 => onAxis(x, i, y);
    for (const [a, b] of timbers) {
      s.box('wood', a.x, a.y, a.z, 0.3, 0.08, 0.3, wood); // its sole plate on the curb
      strut(s, 'wood', a, b, T, wood);
      const { rot } = axisOf(a, b), dir = b.clone().sub(a).normalize();
      strap(s, b.clone().addScaledVector(dir, -0.2).add(v3(sg * (T / 2), 0, 0)), dir, rot, sg, 0.3, 0.22);
    }
    // The tie at y 2.2 and the brace from the front timber at y 1.0 up to the back one at y 2.2.
    strut(s, 'wood', at(0, 2.2), at(1, 2.2), 0.15, wood);
    strut(s, 'wood', at(0, 1.0), at(1, 2.2), 0.12, wood);
    for (const i of [0, 1]) {
      const e = at(i, 2.2).add(v3(sg * (T / 2), 0, 0));
      s.box('stone', e.x + sg * 0.006, e.y - 0.11, e.z, 0.012, 0.22, 0.3, { color: IRON });
      for (const k of [-1, 1]) s.box('stone', e.x + sg * 0.03, e.y - 0.02, e.z + k * 0.08, 0.04, 0.04, 0.04, { color: IRON });
    }
  }
  s.box('wood', 0, BEAM_Y, 0.36, 3.2, 0.3, 0.3, wood);
}

/** The sheave's axle, two bearing blocks and two hanger straps up to the beam, in the sheave's own frame (its axle along x). */
function sheaveMount(s: Solid): void {
  rod(s, 'stone', v3(-0.17, 0, 0), v3(0.17, 0, 0), 0.03, 10, { color: IRON });
  for (const sx of [-1, 1]) {
    s.box('stone', sx * 0.13, -0.06, 0, 0.08, 0.12, 0.12, { color: IRON });
    s.box('stone', sx * 0.13, 0.06, 0, 0.06, BEAM_Y - PULLEY_Y - 0.06, 0.03, { color: IRON });
  }
}

/**
 * The winch, in its own frame (local x along its axle, local z along the run away from the shaft, y up, the origin at its
 * foot): two timber side frames, ground sills, bearing blocks, the axle, the coil of rope wound on the drum, and the pawl. The
 * drum's flanges, the ratchet gear and the handle arms turn, so they are the wheels' (render/base/liftWheels).
 */
function winch(s: Solid): void {
  const wood = { color: OAK, band: PLANK_BAND } as const;
  const FRAME_X = 0.33, FOOT = 0.27, T = 0.1;
  for (const sg of [-1, 1]) {
    const x = sg * FRAME_X, top = v3(x, DRUM_Y, 0);
    for (const sz of [-1, 1]) strut(s, 'wood', v3(x, 0, sz * FOOT), top, T, wood);
    s.box('wood', x, 0, 0, T, T, 2 * FOOT - T, wood); // the ground sill along z, butting the sills along x (no shared faces)
    const tz = FOOT * (1 - 0.3 / DRUM_Y); // where the legs stand at y 0.3, for the tie
    strut(s, 'wood', v3(x, 0.3, -tz), v3(x, 0.3, tz), 0.08, wood);
    s.box('stone', x, DRUM_Y - 0.06, 0, T, 0.12, 0.14, { color: IRON }); // the bearing block on its top
    s.box('wood', 0, 0, sg * FOOT, 2 * FRAME_X + T, T, T, wood); // the sill along x joining the two frames
  }
  rod(s, 'stone', v3(-0.42, DRUM_Y, 0), v3(0.42, DRUM_Y, 0), 0.03, 10, { color: IRON });
  // The coil: rope wound on the drum, static because a coil looks the same at any turn. Five ridges show the windings.
  const rc = COIL_R + ROPE_R;
  rod(s, 'plaster', v3(-0.22, DRUM_Y, 0), v3(0.22, DRUM_Y, 0), rc, 14, { color: ROPE_TINT });
  for (let i = 0; i < 5; i++) {
    const x = -0.16 + i * 0.08;
    rod(s, 'plaster', v3(x - 0.01, DRUM_Y, 0), v3(x + 0.01, DRUM_Y, 0), rc + 0.005, 14, { color: ROPE_TINT });
  }
  // The pawl pivots on the +x frame's top and slopes down onto the back of the ratchet gear (x +0.267, between the drum's flange and the frame).
  strut(s, 'stone', v3(0.267, 0.825, 0.05), v3(0.267, 0.775, 0.202), 0.03, { color: IRON });
}

/** The rope's static run: a bar between each pair of points of ropeRun(), from the drum's coil over the sheave to the shaft's axis. */
function ropeBars(s: Solid): void {
  const pts = ropeRun();
  for (let i = 0; i + 1 < pts.length; i++) rod(s, 'plaster', pts[i], pts[i + 1], ROPE_R, 8, { color: ROPE_TINT });
}

/**
 * The bell on its bracket over the west leg, and the oil lamp on its hook over the east one. Each mount is bolted to the outer
 * face of its leg's front timber (|x| 1.42) at the height it hangs from, so its z follows that timber's axis there.
 */
function trimmings(s: Solid): void {
  const BELL_Y = 2.6, LAMP_Y = 2.75;
  const bz = onAxis(-LEG_X, 0, BELL_Y).z, lz = onAxis(LEG_X, 0, LAMP_Y).z;
  s.box('stone', -1.57, BELL_Y - 0.02, bz, 0.3, 0.04, 0.04, { color: IRON });
  s.box('stone', -1.6, 2.48, bz, 0.02, 0.1, 0.02, { color: IRON });
  s.cyl('stone', -1.6, 2.3, bz, 0.12, 0.18, 12, { top: 0.05, color: BRONZE });
  s.box('stone', 1.55, LAMP_Y - 0.02, lz, 0.26, 0.04, 0.04, { color: IRON });
  s.box('stone', 1.6, 2.61, lz, 0.015, 0.14, 0.015, { color: IRON });
  s.cyl('stone', 1.6, 2.57, lz, 0.07, 0.04, 8, { color: IRON });
  s.box('glass', 1.6, 2.43, lz, 0.1, 0.14, 0.1, { color: 0xffe2a8 });
  s.box('stone', 1.6, 2.41, lz, 0.12, 0.02, 0.12, { color: IRON });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.box('stone', 1.6 + sx * 0.05, 2.43, lz + sz * 0.05, 0.012, 0.14, 0.012, { color: IRON });
}

/**
 * The hatch's static half: the dressed stone curb with its iron lip and the dark mouth; the braced legs and the capping beam
 * with their strap plates; the sheave's axle, bearings and hangers; the winch beside the curb; the rope's run from the coil
 * over the sheave to the shaft; a bell and an oil lamp. CageView holds the moving parts and the turning wheels (part 3).
 */
function cage(s: Solid, p: BaseProp): void {
  curb(s, p);
  s.box('stone', 0, 0, 0, p.w - 2 * CURB, 0.02, p.d - 2 * CURB, { color: 0x0b0a09 });
  headframe(s);
  s.at(frameOf(p).clone().multiply(turnedFrame(SHEAVE_AT)), true);
  sheaveMount(s);
  s.at(frameOf(p).clone().multiply(turnedFrame([DRUM_AT[0], 0, DRUM_AT[2]])), true);
  winch(s);
  s.at(frameOf(p), true);
  ropeBars(s);
  trimmings(s);
}

const BUILDERS: Readonly<Record<(typeof YARD_KINDS)[number], (s: Solid, p: BaseProp) => void>> = {
  pen, campfire, board, woodpile, herbBed, field, cage,
};

/** Adds yard prop `p`, in its own frame and turned into place. Any kind but the yard's is an error, so a house is never half drawn. */
export function addYardThing(s: Solid, p: BaseProp): void {
  const build = (BUILDERS as Readonly<Record<string, ((s: Solid, p: BaseProp) => void) | undefined>>)[p.kind];
  if (!build) throw new Error(`addYardThing: '${p.kind}' is not a yard thing`);
  s.at(frameOf(p));
  build(s, p);
}

/**
 * The fire ring's seats (ruling P2-R15): a log under every campfire slot's sitter, SEAT.behind back from their feet and across
 * their back, so the held sit pose rests on it, its flat top SEAT.height up. Not solid: collision and the walk graph never hear of them.
 */
export function addSeats(s: Solid): void {
  s.at(new THREE.Matrix4());
  // An eight-sided log turned half a side about its axis lies flat on top and flat below, 2 r cos(pi/8) apart. Its top is the
  // seat; its radius is such that its bottom sinks SEAT_SINK into the ground, so it is grounded at any SEAT (0.22 or 0.251).
  const r = (SEAT.height + SEAT_SINK) / (2 * Math.cos(HALF_SIDE)), cy = SEAT.height - r * Math.cos(HALF_SIDE);
  for (let i = 0; i < PLACE_SLOTS.campfire; i++) {
    const sp = placeSpot('campfire', i);
    // Their facing is (sin yaw, -cos yaw); the log lies across it, turned a little either way so the ring looks laid by hand.
    lying(s, sp.x - Math.sin(sp.yaw) * SEAT.behind, cy, sp.z + Math.cos(sp.yaw) * SEAT.behind, r, LOG_LENGTH, 8, {
      turnY: -sp.yaw + (jitter(i, 17) - 0.5) * 0.12, color: LOG_TINTS[i % LOG_TINTS.length], spin: HALF_SIDE,
    });
  }
}

/** The bedroll, laid across the shelter by its back wall, BED_OFFSET behind where it is used (BEDROLL_ANCHOR): a mat, a blanket, a pillow and a roll, in the plaster slot. */
export function addBedroll(s: Solid): void {
  const frame = frameOf(SHELTER);
  s.at(frame);
  const bz = new THREE.Vector3(BEDROLL_ANCHOR.x, 0, BEDROLL_ANCHOR.z).applyMatrix4(frame.clone().invert()).z - BED_OFFSET;
  s.box('plaster', 0, 0, bz, 1.9, 0.06, 0.8, { color: 0x5d5242 });
  s.box('plaster', 0.2, 0.04, bz, 1.25, 0.1, 0.82, { color: 0x7a3b2e });
  s.box('plaster', -0.68, 0.06, bz, 0.42, 0.14, 0.58, { color: 0xcfc3a5 });
  s.cyl('plaster', 0.86, 0.15 - 0.39, bz, 0.13, 0.78, 10, { rot: [Math.PI / 2, 0, 0], color: 0x6a3226 });
}
