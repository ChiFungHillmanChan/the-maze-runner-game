import * as THREE from 'three';
import { BASE_PROPS, BEDROLL_ANCHOR, BED_OFFSET, SHELTER, type BaseProp } from '../../core/baseLayout';
import { PLACE_SLOTS, placeSpot } from '../../people/places';
import { SEAT } from '../characters';
import { OAK, PLANK_BAND } from './materials';
import { Solid, frameOf } from './solid';
import type { Quad, Vec3 } from './vec3';

// The yard's things in look C (the mockup's `props` and `campfire`), built with the solid kit: the pen, the campfire's ring and
// logs, the duty board, the woodpile, the herb bed, the fields' edging, the stores' landing, the fire's seats and
// the bedroll. Wood, stone and plaster only (cloth, paper, straw and soil take the plaster slot with a colour; iron and water
// the stone's). Everything is drawn on its existing footprint (the grass leaves them 0.25 m clear, 0.3 m round the pen).

/** The props this file draws. `cage` is the stores' landing (its dressed curb and its deck of planks): CageView holds the crates a wreck's stores come in (P2). */
export const YARD_KINDS = ['pen', 'campfire', 'board', 'woodpile', 'herbBed', 'field', 'cage'] as const;

/** A cheap hash in 0..1 for cosmetic jitter: the same numbers as render/base.ts's `jitter`, so the rows and turns are as they were. */
export const jitter = (a: number, b: number): number => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

// Copied from render/base.ts, each pinned to it by a test (P15); LOG_LENGTH is the old fire seats', which base.ts no longer
// holds (Task 13), pinned to their 0.85 m.
/** A fire seat's log is LOG_LENGTH long; its radius follows SEAT.height (seatRadius), so it is grounded whatever the seat's height. */
export const LOG_LENGTH = 0.85;
/** How far a seat log's flat bottom sinks into the ground, so it never floats. */
const SEAT_SINK = 0.01;
/** The landing's stone curb: CURB m wide and CURB_H tall round its deck. */
const CURB = 0.35;
const CURB_H = 0.45;
/** The top of the landing's deck of planks, just under the curb's, and the planks' thickness. */
const DECK_Y = 0.42;
const DECK_T = 0.08;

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
const CHAR = 0x806a5b;
const STONE_TINTS: readonly number[] = [0xd8d0c4, 0xc4bcb0, 0xe4ddd2, 0xb8b0a6];

const HALF_SIDE = Math.PI / 8;
const UP_LYING = Math.PI / 2;

/** A log lying along x with its centre `cy` up, `h` long and `r` thick, its axis then turned by `turn` about the vertical. */
function lying(s: Solid, x: number, cy: number, z: number, r: number, h: number, sides: number, o: { turnY?: number; color?: number; tilt?: number; spin?: number }): void {
  s.cyl('wood', x, cy - h / 2, z, r, h, sides, { rot: [o.spin ?? 0, 0, UP_LYING - (o.tilt ?? 0)], turnY: o.turnY, color: o.color });
}

/** The pen's gate, 2.4 m between its posts' middles (pinned to people/breakables' PEN_GATE by a test). */
export const PEN_GATE = 2.4;
/** The pen's fence stands this far inside its footprint (people/breakables' PEN_EDGE). */
const PEN_EDGE = 0.07;
/** The gate's slats, stiles and brace. */
const GATE_WOOD = 0xfff6e8;
/** The pen's wood colours, for the breakable pieces' broken looks (render/breakables): the rails' and the gate's. */
export const PEN_WOOD = { rail: RAIL, gate: GATE_WOOD } as const;

/** How far a tinted colour is mixed toward its tint: a burnt piece's colours, 70% of the way to char. */
export const TINT_MIX = 0.7;

/** Colour `c` mixed TINT_MIX of the way toward `tint`, channel by channel as written (0xRRGGBB); `c` itself with no tint. */
export function tinted(c: number, tint?: number): number {
  if (tint === undefined) return c;
  const mix = (shift: number): number => {
    const a = (c >> shift) & 0xff, b = (tint >> shift) & 0xff;
    return Math.round(a + (b - a) * TINT_MIX) << shift;
  };
  return mix(16) | mix(8) | mix(0);
}

/** The pen's half sizes to its fence: `hx` along its front, `hz` out to it, and `g` half its gate. */
function penHalf(p: BaseProp): { hx: number; hz: number; g: number } {
  return { hx: p.w / 2 - PEN_EDGE, hz: p.d / 2 - PEN_EDGE, g: PEN_GATE / 2 };
}

/** The x of the posts in the pen's back and front rows, every 2 m or less from -hx to hx (the front's stop short of the gate). */
function rowXs(hx: number): number[] {
  const n = Math.ceil((2 * hx) / 2);
  return Array.from({ length: n + 1 }, (_, i) => -hx + (i * 2 * hx) / n);
}

/** The x of the front posts on one side of the gate (-1 west, 1 east), in the pen's frame, from the gate's post outward to the corner's. */
export function penFrontPosts(p: BaseProp, side: -1 | 1): number[] {
  const { hx, g } = penHalf(p);
  return [side * g, ...rowXs(hx).filter((x) => Math.abs(x) > g + 0.2 && Math.sign(x) === side)].sort((a, b) => Math.abs(a) - Math.abs(b));
}

/** A rail of the pen: 0.06 thick and 0.09 high, its middle `y` up at (x, z), `len` long along x or along z. */
export function rail(s: Solid, y: number, x: number, z: number, len: number, alongX: boolean, color = RAIL): void {
  s.box('wood', x, y - 0.045, z, alongX ? len : 0.06, 0.09, alongX ? 0.06 : len, { color, band: PLANK_BAND });
}

/**
 * The pen: a post-and-rail fence round the footprint, posts either side of a gate in the middle of its front (+z), a shed,
 * a trough and two bales. The gate and the front's rails either side of it are the breakable pieces' (render/breakables,
 * penGate and penRails), so the composed base never draws them.
 */
function pen(s: Solid, p: BaseProp): void {
  const { hx, hz, g } = penHalf(p);
  const post = (x: number, z: number, h = 1.2): void => { s.box('wood', x, 0, z, 0.14, h, 0.14, { color: OAK, band: PLANK_BAND }); };
  const along = (len: number): number => Math.ceil(len / 2);
  // Posts every 2 m or less round the edge. The front row stops short of the gate, whose own posts stand at its sides.
  for (const x of rowXs(hx)) {
    post(x, -hz);
    if (Math.abs(x) > g + 0.2) post(x, hz);
  }
  for (const sx of [-1, 1]) post(sx * g, hz, 1.3);
  for (let i = 1; i < along(2 * hz); i++) for (const sx of [-1, 1]) post(sx * hx, -hz + (i * 2 * hz) / along(2 * hz));
  // Two rails between them round the back and sides. The front's, either side of the gate, are penRails.
  for (const y of [0.5, 1.0]) {
    rail(s, y, 0, -hz, 2 * hx, true);
    for (const sx of [-1, 1]) rail(s, y, sx * hx, 0, 2 * hz, false);
  }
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

/**
 * The pen's gate leaf: three slats between two stiles, and the brace from the bottom slat at one side to the top slat at
 * the other, in the pen's frame (the caller has called s.at(frameOf(p))). With a tint every colour is mixed toward it.
 */
export function penGate(s: Solid, p: BaseProp, o: { tint?: number } = {}): void {
  const { hz, g } = penHalf(p), color = tinted(GATE_WOOD, o.tint);
  for (const y of [0.35, 0.7, 1.05]) rail(s, y, 0, hz, PEN_GATE - 0.14, true, color);
  for (const sx of [-1, 1]) s.box('wood', sx * (g - 0.07), 0.25, hz + 0.01, 0.07, 0.95, 0.05, { color, band: PLANK_BAND });
  const run = PEN_GATE - 0.1, brace = Math.hypot(run, 0.7);
  s.box('wood', 0, 0.7 - 0.04, hz + 0.045, brace, 0.08, 0.04, { rot: [0, 0, Math.atan2(0.7, run)], color, band: PLANK_BAND });
}

/** The two front rails on one side of the gate (-1 west, 1 east), from its post to the corner's, in the pen's frame. */
export function penRails(s: Solid, p: BaseProp, side: -1 | 1, o: { tint?: number } = {}): void {
  const { hx, hz, g } = penHalf(p), color = tinted(RAIL, o.tint);
  for (const y of [0.5, 1.0]) rail(s, y, side * (g + (hx - g) / 2), hz, hx - g, true, color);
}

/** A fieldstone with a buried foot, broken shoulders and a chipped crown. u points out of the fire and v along its rim. */
function fireStone(s: Solid, i: number): void {
  const angle = i * Math.PI / 6 + (jitter(i, 7) - 0.5) * 0.04, c = Math.cos(angle), d = Math.sin(angle);
  const radius = 0.79 + 0.045 * (jitter(i, 5) - 0.5), height = 0.195 + 0.082 * jitter(i, 9);
  const tint = STONE_TINTS[i % STONE_TINTS.length];
  const base: Vec3[] = [], shoulder: Vec3[] = [], crown: Vec3[] = [];
  for (let j = 0; j < 6; j++) {
    const a = j * Math.PI / 3 + (jitter(i, 11 + j) - 0.5) * 0.22;
    const u = Math.cos(a) * (0.16 + 0.043 * jitter(i, j + 17));
    const v = Math.sin(a) * (0.205 + 0.03 * jitter(i, j + 23));
    const at = (k: number, y: number): Vec3 => ({
      x: c * (radius + u * k) - d * v * k, z: d * (radius + u * k) + c * v * k, y,
    });
    base.push(at(1, -0.008));
    shoulder.push(at(0.91 + 0.12 * jitter(i, j + 31), height * (0.45 + 0.31 * jitter(i, j + 37))));
    crown.push(at(0.55 + 0.19 * jitter(i, j + 43), height * (0.9 + 0.1 * jitter(i, j + 49))));
  }
  // The inner face catches soot; the lower seam stays darker even in direct sun.
  for (let j = 0; j < 6; j++) {
    const k = (j + 1) % 6, inward = j === 2 || j === 3;
    s.quad('stone', [base[k], base[j], shoulder[j], shoulder[k]], { color: shade(tint, inward ? 0.48 : 0.78) });
    s.quad('stone', [shoulder[k], shoulder[j], crown[j], crown[k]], { color: shade(tint, inward ? 0.69 : 0.92) });
  }
  s.quad('stone', [crown[0], crown[5], crown[4], crown[3]], { color: tint });
  s.quad('stone', [crown[0], crown[3], crown[2], crown[1]], { color: tint });
}

/** Twelve fieldstones around a bed of grey ash, black clinker and four crossed logs. */
function campfire(s: Solid): void {
  for (let i = 0; i < 12; i++) fireStone(s, i);
  s.cyl('stone', 0, 0, 0, 0.7, 0.04, 14, { top: 0.62, color: ASH });
  // Brittle flakes of ash gather on the cooler outer edge. The embers' glow comes from fireFx alone.
  const coal = [0x654945, 0x423635, 0x332727, 0x97583e];
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4, d = 0.14 + 0.3 * jitter(i, 38);
    s.cyl('stone', Math.cos(a) * d, 0.037, Math.sin(a) * d, 0.055 + jitter(i, 11) * 0.064,
      0.013 + 0.01 * jitter(i, 25), 4, { top: 0.021 + 0.03 * jitter(i, 14), color: coal[i % 4], turnY: a });
  }
  for (let i = 0; i < 34; i++) {
    const a = i * 2.4, d = 0.32 + 0.20 * jitter(i, 18), c = Math.cos(a), t = Math.sin(a);
    const at = (u: number, v: number, y: number): Vec3 => ({ x: (d + u) * c - v * t, z: (d + u) * t + v * c, y });
    s.quad('stone', [at(-0.03, -0.023, 0.039), at(-0.02, 0.045, 0.046), at(0.043, 0.032, 0.042), at(0.017, -0.05, 0.039)],
      { color: shade(0xc9bcaf, 0.45 + jitter(i, 10) * 0.54) });
  }
  // Two crossed pairs: each log rises toward one end, so the pair makes an X seen from the side.
  for (let k = 0; k < 4; k++) {
    const len = 1.05 + 0.08 * jitter(k, 60), tilt = 0.22 + 0.13 * (k % 2) + 0.04 * jitter(k, 61);
    const cy = 0.102 + Math.sin(tilt) * len / 2;
    lying(s, 0, cy, 0, 0.08, len, 7, { tilt, turnY: 0.3 + k * Math.PI / 2 + jitter(k, 63) * 0.27,
      color: shade(CHAR, 0.86 + jitter(k, 64) * 0.35) });
  }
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
    const gap = i === 4 ? 0 : 0.003 + 0.004 * jitter(i, 33);
    s.box('wood', 0, 0.95 + (i * 1.05) / 5, i % 2 ? -0.004 : 0, 2.04, 1.05 / 5 - gap, plank,
      { color: shade(BOARD, 0.76 + 0.24 * jitter(i, 41)), band: bands[i] });
  }
  // The header board above them, oak, its face painted over with the letters; a cap moulding on it (its front 5 mm proud of the posts' faces, so the two never z-fight), and a ledge rail at the foot.
  s.box('wood', 0, 2.0, 0, 2.04, 0.3, plank, { color: OAK, band: PLANK_BAND });
  s.box('wood', 0, 2.3, 0.01, 2.16, 0.06, 0.15, { color: OAK, band: PLANK_BAND });
  s.box('wood', 0, 0.92, 0.068, 2.12, 0.06, 0.23, { color: OAK, band: PLANK_BAND });
  // The ledge is polished where readers rest their hand below the day's paper.
  s.quad('wood', [
    { x: -0.98, y: 0.982, z: 0.17 }, { x: -0.24, y: 0.982, z: 0.177 },
    { x: -0.35, y: 0.982, z: 0.114 }, { x: -0.86, y: 0.982, z: 0.079 },
  ], { color: 0xffdda0, band: PLANK_BAND });
  for (const side of [-1, 1]) for (const y of [1.06, 2.22]) {
    s.cyl('stone', px * side, y - 0.012, 0.087, 0.025, 0.024, 6, { top: 0.019, rot: [Math.PI / 2, 0, 0], color: 0xbd9465 });
  }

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
  // Flattened straw bridges the gap below the octagonal logs. Keep the chips inside the stakes.
  s.box('wood', 0, 0, 0, w - 0.12, 0.013, d - 0.03, { color: 0x8a8851 });
  for (let i = 0; i < 12; i++) {
    const z = (i / 11 - 0.5) * (d - 0.44);
    s.box('wood', w / 2 - 0.064 - jitter(i, 28) * 0.12, 0.012, z, 0.061 + 0.04 * jitter(i, 23),
      0.012, 0.025, { color: 0xf5ce90, turnY: jitter(i, 19) * Math.PI });
  }
  for (let row = 0, y = r; row < 4; row++, y += r * 1.75) {
    const n = 5 - row;
    for (let i = 0; i < n; i++) {
      const z = (i - (n - 1) / 2) * ((d - 2 * r) / 4), x = (jitter(row, i) - 0.5) * 0.12, l = len - jitter(i, row + 3) * 0.2;
      lying(s, x, y, z, r, l, 8, { color: PILE_TINTS[(row + i) % PILE_TINTS.length], spin: HALF_SIDE });
      for (const e of [-1, 1]) lying(s, x + e * (l / 2 + 0.004), y, z, r * 0.97, 0.012, 8, { color: LOG_END, spin: HALF_SIDE });
    }
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.box('wood', sx * (w / 2 - 0.08), 0, sz * (d / 2 - 0.08), 0.1, 1.15, 0.1, { color: OAK, band: PLANK_BAND });
  // Tied kindling in the valley between the last two logs, cut to uneven lengths.
  const bx = -w / 6, by = r * (1 + 3 * 1.75) + 0.192;
  for (let i = 0; i < 7; i++) {
    const a = i * Math.PI / 3, y = i ? Math.cos(a) * 0.071 : 0, z = i ? Math.sin(a) * 0.071 : 0;
    lying(s, bx + (jitter(i, 3) - 0.5) * 0.11, by + y, z, 0.036, 1.03 + jitter(i, 50) * 0.36, 6,
      { color: LOG_TINTS[i % 3], spin: a });
  }
  for (const x of [bx - 0.34, bx + 0.34]) {
    for (let i = 0; i < 12; i++) {
      const onBand = (j: number, u: number) => ({ x: x + u, y: by + 0.108 * Math.cos(j * Math.PI / 6), z: 0.108 * Math.sin(j * Math.PI / 6) });
      s.quad('wood', [onBand(i, -0.02), onBand(i + 1, -0.02), onBand(i + 1, 0.02), onBand(i, 0.02)], { color: 0xe8c081 });
    }
  }
}

/** A leaf's colour goes to this share of itself at the soil, where its neighbours shade it, and is its own LEAF_LIT m up. */
const LEAF_SHADE = 0.45;
const LEAF_LIT = 0.24;
const shaded = (at: Vec3, c: THREE.Color): void => {
  c.multiplyScalar(LEAF_SHADE + (1 - LEAF_SHADE) * Math.min(1, Math.max(0, (at.y - 0.12) / LEAF_LIT)));
};

/**
 * One leaf from (x, y, z): `len` long toward `yaw`, risen by `rise` rad, `w` across its middle, folded along its rib. One
 * that rises steeply is seen from below too; a thin one (a blade, a stalk) is a single flat face each way.
 */
function leafOf(s: Solid, x: number, y: number, z: number, yaw: number, rise: number, len: number, w: number, color: number): void {
  const along = Math.cos(rise) * len, dx = Math.sin(yaw), dz = Math.cos(yaw);
  const at = (t: number, side: number, lift: number): Vec3 => ({ x: x + dx * along * t + dz * side, y: y + Math.sin(rise) * len * t + lift, z: z + dz * along * t - dx * side });
  const o = { color, tint: shaded };
  if (w < 0.03) {
    const tip = at(1, 0, 0), l = at(0, -w / 2, 0), r = at(0, w / 2, 0);
    s.triangle('plaster', [l, tip, r], o).triangle('plaster', [l, r, tip], o);
    return;
  }
  const foot = at(0, 0, 0), tip = at(1, 0, -0.12 * len), l = at(0.5, -w / 2, 0.2 * w), r = at(0.5, w / 2, 0.2 * w);
  s.triangle('plaster', [foot, tip, r], o).triangle('plaster', [foot, l, tip], o);
  if (rise > 0.7) s.triangle('plaster', [foot, r, tip], o).triangle('plaster', [foot, tip, l], o);
}

/** What the herb bed grows, a row each: what stands at (x, z) on the ridge, `k` its number (its turns and sizes). */
const HERBS: readonly ((s: Solid, x: number, z: number, k: number) => void)[] = [
  // Sage: broad grey-green leaves in a loose rosette, the upper ones steeper.
  (s, x, z, k) => {
    for (let i = 0; i < 10; i++) {
      leafOf(s, x, 0.13 + 0.008 * i, z, i * 2.4 + jitter(k, i), 0.3 + 0.07 * i, 0.22 + 0.07 * jitter(i, k), 0.095, i % 3 === 0 ? 0x9db48a : 0x7f9c70);
    }
  },
  // Lavender: a tuft of thin leaves and a spray of stalks, each with its flower head.
  (s, x, z, k) => {
    for (let i = 0; i < 5; i++) leafOf(s, x, 0.12, z, i * 1.26 + jitter(k, i), 0.8 + 0.4 * jitter(i, k), 0.2, 0.028, 0x7d9476);
    for (let i = 0; i < 6; i++) {
      const yaw = i * 2.4 + jitter(k, i + 20), lean = i === 0 ? 0.04 : 0.16 + 0.3 * jitter(i, k + 5), len = 0.3 + 0.1 * jitter(k + 3, i);
      leafOf(s, x, 0.12, z, yaw, Math.PI / 2 - lean, len, 0.016, 0x6f8a5c);
      // The head: three narrow faces from just under the stalk's top to a point past it.
      const along = (t: number, turn: number, r: number): Vec3 => {
        const out = Math.sin(lean) * t;
        return { x: x + Math.sin(yaw) * out + Math.sin(turn) * r, y: 0.12 + Math.cos(lean) * t, z: z + Math.cos(yaw) * out + Math.cos(turn) * r };
      };
      for (let q = 0; q < 3; q++) {
        s.triangle('plaster', [along(len * 0.85, yaw + q * 2.094, 0.026), along(len * 0.85, yaw + (q + 1) * 2.094, 0.026), along(len + 0.1, 0, 0)],
          { color: i % 3 === 0 ? 0xa08fd0 : 0x7f6cb8 });
      }
    }
  },
  // Mint: upright stems of paired leaves.
  (s, x, z, k) => {
    for (let i = 0; i < 4; i++) {
      const a = i * 1.57 + jitter(k, i), sx = x + Math.sin(a) * 0.07, sz = z + Math.cos(a) * 0.07;
      for (let j = 0; j < 3; j++) for (const half of [0, Math.PI]) {
        leafOf(s, sx, 0.15 + 0.065 * j, sz, a + j * 1.57 + half, 0.25 + 0.2 * j, 0.13 - 0.02 * j, 0.065, j === 2 ? 0x86b35c : 0x5f9148);
      }
    }
  },
  // Chamomile: feathery green and small white flowers with yellow hearts.
  (s, x, z, k) => {
    for (let i = 0; i < 6; i++) leafOf(s, x, 0.12, z, i * 1.05 + jitter(k, i), 0.5 + 0.7 * jitter(i, k), 0.2, 0.024, 0x6f9a4a);
    for (let i = 0; i < 4; i++) {
      const yaw = i * 1.57 + jitter(k, i + 40), lean = 0.12 + 0.45 * jitter(i, k + 9), len = 0.2 + 0.09 * jitter(k + 7, i);
      const fx = x + Math.sin(yaw) * Math.sin(lean) * len, fz = z + Math.cos(yaw) * Math.sin(lean) * len, fy = 0.12 + Math.cos(lean) * len;
      leafOf(s, x, 0.12, z, yaw, Math.PI / 2 - lean, len, 0.014, 0x6f9a4a);
      const petal = (a: number, r: number, y: number): Vec3 => ({ x: fx + Math.sin(yaw + a) * r, y, z: fz + Math.cos(yaw + a) * r });
      for (const turn of [0, Math.PI / 4]) s.quad('plaster', [0, 1, 2, 3].map((q) => petal(turn + q * Math.PI / 2, 0.034, fy + turn * 0.004)) as unknown as Quad, { color: 0xf6f3ea });
      s.triangle('plaster', [petal(0, 0.016, fy + 0.008), petal(2.094, 0.016, fy + 0.008), petal(4.189, 0.016, fy + 0.008)], { color: 0xe2b13c });
    }
  },
];

/**
 * The herb bed: soil edged in a wood frame 0.25 m high, and a ridge each of sage, lavender, mint and chamomile. It was
 * rows of cones and lumps, which players took for things not yet drawn (blind play, 2026-12-27). Walkable, like a field.
 */
function herbBed(s: Solid, p: BaseProp): void {
  const { w, d } = p, edge = 0.12, H = 0.25;
  for (const sz of [-1, 1]) {
    s.box('wood', 0, 0, sz * (d / 2 - edge / 2), w, H, edge, { color: RAIL, band: PLANK_BAND });
    s.box('wood', sz * (w / 2 - edge / 2), 0, 0, edge, H, d - 2 * edge, { color: RAIL, band: PLANK_BAND });
  }
  s.box('plaster', 0, 0, 0, w - 2 * edge, 0.08, d - 2 * edge, { color: SOIL, buried: { bottom: true, back: true, left: true, right: true } });
  const rows = HERBS.length, step = 0.5, n = Math.floor((w - 1) / step);
  for (let r = 0; r < rows; r++) {
    const z = (r - (rows - 1) / 2) * ((d - 0.8) / (rows - 1));
    s.box('plaster', 0, 0.05, z, w - 0.5, 0.1, 0.4, { color: SOIL_RIDGE, buried: { bottom: true } });
    for (let i = 0; i <= n; i++) {
      HERBS[r](s, -(n * step) / 2 + i * step + (jitter(r, i) - 0.5) * 0.14, z + (jitter(i, r + 11) - 0.5) * 0.12, r * 31 + i);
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

/** A joint between two blocks of the curb. */
const JOINT = 0.01;
/** The iron lip's width, from the inner face of the curb outward, and its height (it ends flush with the curb's top). */
const LIP = 0.05;
const LIP_H = 0.03;

/** The curb: blocks about 0.75 m long with joints, an iron-capped liner round the deck, the same outer extents and top as ever. */
function curb(s: Solid, p: BaseProp): void {
  const half = p.w / 2, inner = half - CURB, from = inner + LIP;
  const blocks = (lo: number, hi: number, put: (u: number, len: number, i: number) => void): void => {
    const n = Math.max(1, Math.round((hi - lo) / 0.75)), len = (hi - lo - (n - 1) * JOINT) / n;
    for (let i = 0; i < n; i++) put(lo + i * (len + JOINT) + len / 2, len, i);
  };
  const tint = (i: number, k: number): number => STONE_TINTS[(i + k) % STONE_TINTS.length];
  for (const sg of [-1, 1]) {
    const k = sg < 0 ? 0 : 2;
    // The sides along x run the full width; the sides along z fit between them, both starting LIP out from the deck.
    blocks(-half, half, (u, len, i) => { s.box('stone', u, 0, sg * (from + (half - from) / 2), len, CURB_H, half - from, { color: tint(i, k) }); });
    blocks(-from, from, (u, len, i) => { s.box('stone', sg * (from + (half - from) / 2), 0, u, half - from, CURB_H, len, { color: tint(i, k + 1) }); });
    // The liner under the lip, and the lip: 0.05 wide, ending exactly at the curb's top so nothing overhangs the deck.
    s.box('stone', 0, 0, sg * (inner + LIP / 2), 2 * from, CURB_H - LIP_H, LIP, { color: STONE_TINTS[0] });
    s.box('stone', sg * (inner + LIP / 2), 0, 0, LIP, CURB_H - LIP_H, 2 * inner, { color: STONE_TINTS[0] });
    s.box('stone', 0, CURB_H - LIP_H, sg * (inner + LIP / 2), 2 * from, LIP_H, LIP, { color: IRON });
    s.box('stone', sg * (inner + LIP / 2), CURB_H - LIP_H, 0, LIP, LIP_H, 2 * inner, { color: IRON });
  }
}

/**
 * The stores' landing (SP-4; spec 5.2: "There is no cage.", 13: "Swallowed wrecks bring stores"): a low stone curb round
 * a deck of planks, where a wreck's stores are set down. Nothing stands on it, and nothing here says lift: no headframe,
 * no pulley, no dark mouth (main's headframe, winch, rope, bell and lamp, base detail part 3, are left out here: the
 * beta's lift is its deck and its scenes, beta stage 07). The curb is main's dressed one (part 3): blocks with joints
 * and an iron-capped liner, on the same footprint. The deck is timber from curb to curb, its UVs in metres, so the
 * timber set's own planks show at their size. The crates beside it on a wreck day are CageView's.
 */
function cage(s: Solid, p: BaseProp): void {
  curb(s, p);
  s.box('wood', 0, DECK_Y - DECK_T, 0, p.w - 2 * CURB, DECK_T, p.d - 2 * CURB, { color: OAK });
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

/** Position on the actual sitter's axis, shared by the log and the dirt that takes its contact shadow. */
export function fireSeat(i: number): { x: number; z: number; turn: number } {
  const sp = placeSpot('campfire', i);
  return {
    x: sp.x - Math.sin(sp.yaw) * SEAT.behind, z: sp.z + Math.cos(sp.yaw) * SEAT.behind,
    turn: -sp.yaw + (jitter(i, 17) - 0.5) * 0.12,
  };
}

/** A log cut flat on top and below. Keep the bark inside the sitter's eight-sided collision envelope. */
function seatLog(s: Solid, i: number, r: number): void {
  const end = LOG_LENGTH / 2, tint = LOG_TINTS[i % LOG_TINTS.length];
  const section = (j: number, side: number): Vec3 => {
    const a = (j + 0.5) * Math.PI / 4;
    const shrink = 0.93 - 0.074 * jitter(3 * i + side, j % 8);
    const lip = j === 0 || j === 7 ? 0.0047 : 0.002;
    return { x: side * (end - lip), y: r * Math.cos(a), z: r * Math.sin(a) * shrink };
  };
  // Each strip has a single UV chart from end to end. Vary the grain across the eight facets.
  const left = Array.from({ length: 8 }, (_, j) => section(j, -1));
  const right = Array.from({ length: 8 }, (_, j) => section(j, 1));
  for (let j = 0; j < 8; j++) {
    const k = (j + 1) % 8;
    const tone = j === 7 ? 0xfff3de : shade(tint, j === 3 ? 0.54 : 0.76 + 0.24 * jitter(i, j + 34));
    // Keep the bark clear of the timber atlas's plank gaps.
    const band = 0.037 + 0.4 * ((i + j) % 5) + 0.105 * jitter(i, j + 44);
    const width = (j === 7 ? 0.095 : 0.15) + 0.046 * jitter(i, j + 45);
    s.quad('wood', [left[k], right[k], right[j], left[j]], {
      color: tone, band: [band, band + width],
      // Bleached on the rubbed seat, darker near the damp soil.
      tint: (p, c) => c.multiplyScalar(j === 7 ? 1.55 : 1.08 + 0.43 * p.y / r),
    });
    // Broken bark ridges on the two flanks. The upper face stays smooth at sitting height.
    if (j === 0 || j === 1 || j === 5 || j === 6) {
      const a = (j + 1) * Math.PI / 4;
      // Stagger the two sides towards opposite ends of the trunk.
      const offset = 0.04 + 0.14 * jitter(i, 54 + Math.min(j, 6 - j));
      const len = 0.17 + 0.19 * jitter(i, j + 23);
      const start = 0.5 + (j < 3 ? offset : -offset) - 0.32 * len;
      const bark = (u: number, v: number, lift: number): Vec3 => {
        const z = (p: Vec3, q: Vec3): number => p.z * (1 - v) + q.z * v;
        return { x: (2 * u - 1) * (end - 0.005), y: left[k].y * (1 - v) + left[j].y * v,
          z: z(left[k], left[j]) * (1 - u) + z(right[k], right[j]) * u + Math.sin(a) * lift };
      };
      s.quad('wood', [bark(start, 0.38, 0.004), bark(start + len, 0.21, 0.005),
        bark(start + len * 0.72, 0.41, 0.007), bark(start + len * 0.19, 0.68, 0.006)],
        { color: shade(tone, 0.64 + 0.25 * jitter(i, j + 66)), band: PLANK_BAND });
      // A short curl breaking away from the ridge catches grazing light.
      s.quad('wood', [bark(start, 0.38, 0.004), bark(start + len * 0.19, 0.68, 0.006),
        bark(start + len * 0.15, 0.75, 0.004), bark(start + len * 0.02, 0.48, 0.002)],
        { color: 0xf5d7ab, band: PLANK_BAND });
    }
  }
  for (const e of [-1, 1]) {
    const rim = e > 0 ? right : left.slice().reverse();
    const cap = rim.slice();
    // Chamfer the worn upper edge, tapering back to the original shoulders.
    for (const j of [0, 7]) {
      const drop = 0.004 + 0.009 * jitter(i + e, 70 + j);
      cap[j] = { x: e * (end - 0.002), y: rim[j].y - drop, z: rim[j].z * 0.93 };
    }
    const edge = { color: 0xffe1ba, band: PLANK_BAND };
    s.triangle('wood', [rim[6], rim[7], cap[7]], edge);
    s.quad('wood', [rim[7], rim[0], cap[0], cap[7]], edge);
    s.triangle('wood', [rim[0], rim[1], cap[0]], edge);
    const face = shade(0xffedcb, 0.91 + 0.09 * jitter(i, e + 28));
    for (let j = 1; j < 7; j += 2) {
      // Exposed sapwood is paler than the dark base map. Preserve directional
      // shading by applying the correction to the albedo in linear light.
      s.quad('wood', [cap[0], cap[j], cap[j + 1], cap[j + 2]], {
        color: face, band: PLANK_BAND, tint: (p, c) => c.multiplyScalar(2.8 + 0.82 * p.y / r),
      });
    }
    // The growth rings drift off centre with the pith. A tapered radial check runs in towards it from one edge.
    const pith = (jitter(i, 57) - 0.5) * 0.12;
    const grain = (j: number, k: number, x = end - 0.001): Vec3 => {
      const a = j * Math.PI / 4 + i * 0.39, radius = r * k * (0.9 + jitter(i, (j % 8) + 4) * 0.16);
      return { x: e * x, y: radius * Math.cos(a), z: e * (radius * Math.sin(a) + r * pith) };
    };
    for (const k of [0.25 + 0.12 * jitter(i, 58), 0.58 + 0.09 * jitter(i, 59)]) for (let j = 0; j < 8; j++) {
      const w = 0.016 + 0.016 * jitter(i, j + 60);
      s.quad('wood', [grain(j, k), grain(j + 1, k), grain(j + 1, k - w), grain(j, k - w)], { color: 0xac7046 });
    }
    const cut = Math.floor(jitter(i, e + 7) * 8);
    const check = (j: number, k: number): Vec3 => {
      const a = (cut + j) * Math.PI / 4;
      return { x: e * end, y: r * k * Math.cos(a), z: e * r * k * Math.sin(a) };
    };
    s.quad('wood', [check(0, 0.82), check(0.1, 0.82), check(0.21, 0.27), check(0.17, 0.27)], { color: 0x51372c });
  }
}

/** The fire ring's seats (P2-R15), across each sitter's back. Collision and the walk graph never hear of them. */
export function addSeats(s: Solid): void {
  s.at(new THREE.Matrix4());
  const r = (SEAT.height + SEAT_SINK) / (2 * Math.cos(HALF_SIDE)), cy = SEAT.height - r * Math.cos(HALF_SIDE);
  for (let i = 0; i < PLACE_SLOTS.campfire; i++) {
    const { x, z, turn } = fireSeat(i);
    s.at(new THREE.Matrix4().makeRotationY(turn).setPosition(x, cy, z), true);
    seatLog(s, i, r);
  }
  s.at(new THREE.Matrix4(), true);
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
