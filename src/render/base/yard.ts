import * as THREE from 'three';
import { BEDROLL_ANCHOR, BED_OFFSET, SHELTER, type BaseProp } from '../../core/baseLayout';
import { PLACE_SLOTS, placeSpot } from '../../people/places';
import { SEAT } from '../characters';
import { OAK, PLANK_BAND } from './materials';
import { Solid, frameOf } from './solid';

// The yard's things in look C (the mockup's `props` and `campfire`), built with the solid kit: the pen, the campfire's ring and
// logs, the duty board, the woodpile, the herb bed, the fields' edging, the stores' landing, the fire's seats and
// the bedroll. Wood, stone and plaster only (cloth, paper, straw and soil take the plaster slot with a colour; iron and water
// the stone's). Everything is drawn where today's base draws it, on the same footprints (the grass leaves them 0.25 m clear,
// 0.3 m round the pen: baseMask). Nothing here is added to the game yet; Task 13 swaps it in.

/** The props this file draws. `cage` is the stores' landing (its curb and its deck of planks): CageView holds the crates a wreck's stores come in (P2). */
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
const STRAW = 0xb39457;
const PAPER = 0xe9dfc2;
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

/** The duty board: two posts, a plank board with a cap and a rail, and three papers pinned to its face. */
function board(s: Solid, p: BaseProp): void {
  const { w } = p, post = 0.14, plank = 0.1;
  for (const sx of [-1, 1]) s.box('wood', sx * (w / 2 - 0.1), 0, 0, post, 2.2, post, { color: OAK, band: PLANK_BAND });
  s.box('wood', 0, 0.95, 0, w, 1.1, plank, { color: BOARD });
  s.box('wood', 0, 2.12 - 0.04, 0, w + 0.2, 0.08, 0.3, { color: OAK, band: PLANK_BAND });
  s.box('wood', 0, 0.98 - 0.03, 0, w - 0.1, 0.06, 0.12, { color: OAK, band: PLANK_BAND });
  // Papers of different sizes, their backs on the plank's face.
  const notes: readonly (readonly [number, number, number, number, number])[] = [[-0.7, 1.6, 0.5, 0.42, 0xe9dfc2], [0.0, 1.52, 0.4, 0.5, 0xdcd2b2], [0.7, 1.58, 0.45, 0.36, 0xf0e8d0]];
  for (const [u, y, nw, nh, c] of notes) s.box('plaster', u, y - nh / 2, plank / 2 + 0.01, nw, nh, 0.02, { color: c ?? PAPER });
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

/**
 * The stores' landing (SP-4; spec 5.2: "There is no cage.", 13: "Swallowed wrecks bring stores"): a low stone curb round
 * a deck of planks, where a wreck's stores are set down. Nothing stands on it, and nothing here says lift: no headframe,
 * no pulley, no dark mouth. The deck is timber from curb to curb, its UVs in metres, so the timber set's own planks show
 * at their size. The crates beside it on a wreck day are CageView's.
 */
function cage(s: Solid, p: BaseProp): void {
  const half = p.w / 2;
  for (const sg of [-1, 1]) {
    s.box('stone', 0, 0, sg * (half - CURB / 2), p.w, CURB_H, CURB, { color: 0xd8d1c5 });
    s.box('stone', sg * (half - CURB / 2), 0, 0, CURB, CURB_H, p.d - 2 * CURB, { color: 0xd8d1c5 });
  }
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
