import * as THREE from 'three';
import { BASE_PROPS, type BaseProp } from '../core/baseLayout';
import { cellCenter } from '../core/grid';
import { PEN_EDGE, breakable, type BreakLook, type Breakable } from '../people/breakables';
import { doorOf } from './base/houses';
import { OAK, PLANK_BAND, baseMaterials, type BaseMaterials } from './base/materials';
import { Solid, frameOf, type ShapeOpts, type Slot } from './base/solid';
import type { Vec3 } from './base/vec3';
import { PEN_GATE, PEN_WOOD, jitter, penFrontPosts, penGate, penRails, tinted } from './base/yard';

// The breakable pieces' looks (spec 11.1; the plan's Decisions 1-4): the pen's gate and its two front fences, each house's
// door, and the maze's latest wreck, each intact, broken or burnt. They are a layer of their own, on the base's materials
// when its builder hands them over and else on a set of its own (baseMaterials(): the game's break layer makes one,
// game/breaks). The base's materials are unpatched, so a second set shares the base's programs and textures: the composed
// base is never rebuilt and no new program is compiled. Two meshes for the base's pieces (wood and plaster) and two for
// the wreck, rebuilt only when what is shown changes. There is no physics: a piece swaps its look.

/** What a burnt piece's colours are mixed toward (by yard's TINT_MIX, 70%). */
export const CHAR = 0x2a2420;
/** The open doorway behind a smashed door. */
const DARK = 0x0e0c0a;
/** The soot a burnt door leaves over its lintel. */
const SOOT = 0x1a1410;

/** A base piece as the view shows it. */
export interface PieceShown { id: string; look: BreakLook }
/** The wreck as the view shows it: the maze cell it lies in. */
export interface WreckShown { cell: number; look: BreakLook }

/** The wreck's turn about the vertical in its cell: the golden angle a cell, so neighbouring wreck sites lie differently. */
export const wreckYaw = (cell: number): number => (cell * 2.39996) % (Math.PI * 2);

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
const PROPS: ReadonlyMap<string, BaseProp> = new Map(BASE_PROPS.map((p) => [p.id, p]));

/** The base prop `id`. */
function propOf(id: string): BaseProp {
  const p = PROPS.get(id);
  if (!p) throw new RangeError(`no base prop ${JSON.stringify(id)}`);
  return p;
}

type Paint = (c: number) => number;

/**
 * A box hanging askew from the middle of its top end at (x, top, z): `w` across, `len` long and `d` deep, turned `a`
 * radians about z, so its foot swings toward +x for a > 0.
 */
function hang(s: Solid, slot: Slot, x: number, top: number, z: number, w: number, len: number, d: number, a: number, o: ShapeOpts): void {
  const cx = x + (Math.sin(a) * len) / 2, cy = top - (Math.cos(a) * len) / 2;
  s.box(slot, cx, cy - len / 2, z, w, len, d, { ...o, rot: [0, 0, a] });
}

/** A tapering limb from `a` (radius r0) to `b` (radius r1), `sides` sided. */
function limb(s: Solid, slot: Slot, a: Vec3, b: Vec3, r0: number, r1: number, sides: number, color: number): void {
  const dir = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z), len = dir.length();
  dir.normalize();
  const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir), 'XYZ');
  s.cyl(slot, (a.x + b.x) / 2, (a.y + b.y) / 2 - len / 2, (a.z + b.z) / 2, r0, len, sides, { top: r1, rot: [e.x, e.y, e.z], color });
}

// ---------------------------------------------------------------------------------------------------------------
// The pen

/** The fallen gate leaf: how far it is turned on the ground, how far out its middle lies past where it fell, and its lift. */
const LEAF_TURN = 0.3;
const LEAF_OUT = 0.4;
const LEAF_MID = 0.72;
/** The brace stands 0.065 m proud of the leaf's middle: lying face down, the leaf is lifted that much so nothing sinks. */
const LEAF_LIFT = 0.066;
/** The stile still hanging from the west post, how far it swings. */
const STILE_HANG = 0.5;
/** A broken rail's stub, standing out of a post's face. */
const STUB = 0.3;

/** The broken gate: its leaf flat on the ground in front, turned, and one stile hanging from the west post. */
function brokenGate(s: Solid, F: THREE.Matrix4, p: BaseProp, tint: number | undefined): void {
  const hz = p.d / 2 - PEN_EDGE, g = PEN_GATE / 2;
  // The leaf falls outward about its foot (its top toward +z), face down, then lies turned about its own middle.
  const fall = new THREE.Matrix4().makeTranslation(0, LEAF_LIFT, hz + LEAF_MID + LEAF_OUT)
    .multiply(new THREE.Matrix4().makeRotationY(LEAF_TURN))
    .multiply(new THREE.Matrix4().makeTranslation(0, 0, -LEAF_MID))
    .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))
    .multiply(new THREE.Matrix4().makeTranslation(0, 0, -hz));
  s.at(F.clone().multiply(fall), true);
  penGate(s, p, { tint });
  s.at(F, true);
  hang(s, 'wood', -g + 0.07 + 0.035, 1.15, hz + 0.01, 0.07, 0.95, 0.05, STILE_HANG, { color: tinted(PEN_WOOD.gate, tint), band: PLANK_BAND });
}

/** A broken front run: a short stub out of each post's face along the run, and its two rails lying crossed on the ground before it. */
function brokenRun(s: Solid, p: BaseProp, side: -1 | 1, paint: Paint): void {
  const hx = p.w / 2 - PEN_EDGE, hz = p.d / 2 - PEN_EDGE, g = PEN_GATE / 2, color = paint(PEN_WOOD.rail), rail = { color, band: PLANK_BAND };
  penFrontPosts(p, side).forEach((x, k) => {
    for (const dir of [-1, 1]) {
      const end = Math.abs(x + dir * (0.07 + STUB));
      if (end < g - 1e-6 || end > hx + 1e-6) continue; // it would leave the run: into the gateway, or past the corner
      [0.5, 1.0].forEach((y, j) => {
        const sag = (jitter(k * 2 + j, dir + 3) - 0.5) * 0.3;
        s.box('wood', x + dir * (0.07 + STUB / 2), y - 0.045, hz, STUB, 0.09, 0.06, { ...rail, rot: [0, 0, sag] });
      });
    }
  });
  // The two rails, lying crossed: the second rests across the first's middle, one end on the ground.
  const c = (side * (g + hx)) / 2, len = (hx - g) * 0.8, out = hz + 0.75, cross = 0.15;
  s.box('wood', c, 0, out, len, 0.06, 0.09, { ...rail, turnY: cross });
  s.box('wood', c, 0.06, out, len, 0.06, 0.09, { ...rail, turnY: -cross, rot: [0, 0, Math.asin(0.06 / (len / 2))] });
}

// ---------------------------------------------------------------------------------------------------------------
// A house's door

/** The fallen leaf lies flat from DOOR_NEAR to DOOR_FAR out of the wall's face, in at most DOOR_PLANKS planks. */
const DOOR_NEAR = 0.3;
const DOOR_FAR = 2.2;
const DOOR_PLANKS = 6;
/** How far the smashed doorway's dark stands out of the wall's face (the leaf stands 0.06 out). */
const DOORWAY_OUT = 0.1;

type DoorAt = NonNullable<ReturnType<typeof doorOf>>;

/**
 * A smashed doorway over the house's own door (in the house's frame): a dark panel just proud of the leaf, three planks
 * hanging askew from the hinge side, the leaf lying flat on the ground in front, and six splinters.
 */
function brokenDoor(s: Solid, d: DoorAt, paint: Paint, seed: number): void {
  const { w, h, foot, face } = d, head = foot + h, wood = paint(d.color), board = { color: wood, band: PLANK_BAND };
  s.box('plaster', 0, foot + 0.01, face + DOORWAY_OUT, w - 0.02, h - 0.02, 0.02, { color: paint(DARK) });
  // Three planks still hung from the hinge side (-x), swung askew, in front of the dark.
  const lengths = [0.8, 0.6, 0.45];
  for (let k = 0; k < 3; k++) {
    hang(s, 'wood', -w / 2 + 0.1 + 0.12 * k, head - 0.08 - 0.12 * k, face + 0.13 + 0.015 * k, 0.2, (h - 0.3) * lengths[k], 0.03, 0.2 + 0.15 * k, board);
  }
  // The leaf, flat on the ground in front, in planks a little apart, two ledges across them.
  const n = Math.min(DOOR_PLANKS, Math.max(2, Math.round(w / 0.2))), pw = w / n, run = DOOR_FAR - DOOR_NEAR;
  for (let i = 0; i < n; i++) {
    const j = jitter(seed + i, 7), len = run * (0.9 + 0.1 * j);
    s.box('wood', -w / 2 + (i + 0.5) * pw, 0, face + DOOR_NEAR + len / 2, pw - 0.015, 0.05, len, { ...board, turnY: (j - 0.5) * 0.06 });
  }
  for (const t of [0.3, 0.75]) s.box('wood', 0, 0.05, face + DOOR_NEAR + t * run, w - 0.1, 0.035, 0.14, { color: paint(OAK), band: PLANK_BAND });
  // Six splinters: three torn from the latch side's jamb, askew, and three on the ground either side of the leaf.
  for (let k = 0; k < 6; k++) {
    const j = jitter(seed, k + 20), q = jitter(k + 20, seed);
    if (k < 3) {
      s.box('wood', w / 2 - 0.06, foot + 0.35 + (k * (h - 0.8)) / 2, face + 0.12, 0.04, 0.22 + 0.15 * j, 0.025, { color: wood, rot: [0, 0, 0.5 + 0.7 * q] });
    } else {
      const sx = k % 2 === 0 ? -1 : 1;
      s.box('wood', sx * (w / 2 + 0.15 + 0.3 * j), 0, face + 0.6 + 0.9 * q, 0.05, 0.025, 0.3 + 0.2 * j, { color: wood, turnY: q * Math.PI });
    }
  }
}

/** Soot over a burnt door: a quad 0.02 m proud of the wall, 1.2 × the door wide over its head, narrowing as it rises. */
function soot(s: Solid, d: DoorAt): void {
  const y0 = d.foot + d.h, y1 = y0 + 0.5, z = d.face + 0.02, b = 0.6 * d.w, t = 0.35 * d.w;
  s.quad('plaster', [{ x: -b, y: y0, z }, { x: b, y: y0, z }, { x: t, y: y1, z }, { x: -t, y: y1, z }], { color: SOOT });
}

// ---------------------------------------------------------------------------------------------------------------
// The pieces

/**
 * Adds base piece `piece` as `look` shows it, in its prop's frame (this sets it). An intact pen piece is penGate or
 * penRails; an intact door is nothing, since the house's own door shows. A burnt piece is its broken look with every colour
 * mixed toward CHAR, and a burnt door has soot over it.
 */
export function addPiece(s: Solid, piece: Breakable, look: BreakLook): void {
  const p = propOf(piece.prop), F = frameOf(p), tint = look === 'burnt' ? CHAR : undefined, paint: Paint = (c) => tinted(c, tint);
  s.at(F);
  switch (piece.kind) {
    case 'gate':
      if (look === 'intact') penGate(s, p);
      else brokenGate(s, F, p, tint);
      return;
    case 'fence': {
      const local = new THREE.Vector3(piece.at.x, 0, piece.at.z).applyMatrix4(F.clone().invert()), side = local.x < 0 ? -1 : 1;
      if (look === 'intact') penRails(s, p, side);
      else brokenRun(s, p, side, paint);
      return;
    }
    case 'house': {
      if (look === 'intact') return;
      const d = doorOf(p);
      if (!d) throw new Error(`addPiece: ${p.id} has no door`);
      brokenDoor(s, d, paint, BASE_PROPS.indexOf(p));
      if (look === 'burnt') soot(s, d);
      return;
    }
    case 'wreck':
      throw new Error('addPiece: the wreck is addWreck\'s');
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The wreck: a swallowed handcart, 1.6 × 1.0 × 0.9 m

const CART = 0xb49c7c;
const CART_DARK = 0x8a7258;
const IRON = 0x4a4744;
const CRATE = 0xc9ad84;
const CANVAS = 0x8f8a74;
const ROOT = 0x5a4632;
/** The two roots that hold it, each a line of points over it from ground to ground. */
const ROOTS: readonly (readonly Vec3[])[] = [
  [{ x: -0.5, y: -0.05, z: -1.0 }, { x: -0.42, y: 0.7, z: -0.78 }, { x: -0.36, y: 1.12, z: -0.3 }, { x: -0.3, y: 1.08, z: 0.22 }, { x: -0.24, y: 0.58, z: 0.66 }, { x: -0.2, y: -0.05, z: 0.86 }],
  [{ x: 0.62, y: -0.05, z: 0.9 }, { x: 0.66, y: 0.66, z: 0.62 }, { x: 0.7, y: 1.14, z: 0.1 }, { x: 0.72, y: 1.12, z: -0.42 }, { x: 0.76, y: 0.6, z: -0.84 }, { x: 0.8, y: -0.05, z: -1.02 }],
];

/** The wreck's frame: its cell's middle on the ground, turned wreckYaw. */
function wreckFrame(cell: number): THREE.Matrix4 {
  const c = cellCenter(cell);
  return new THREE.Matrix4().compose(new THREE.Vector3(c.x, 0, c.z), new THREE.Quaternion().setFromAxisAngle(UP, wreckYaw(cell)), ONE);
}

/** A cart wheel lying flat, `y` up: its rim and its hub. */
function wheel(s: Solid, x: number, y: number, z: number, paint: Paint, o: ShapeOpts = {}): void {
  s.cyl('wood', x, y, z, 0.34, 0.06, 12, { ...o, color: paint(CART_DARK) });
  s.cyl('wood', x, y - 0.02, z, 0.08, 0.1, 6, { ...o, color: paint(IRON) });
}

/** The cart on its side: its bed's floor standing, its sides top and bottom, its ends; a wheel up on its axle, the other leaning; the crate, the canvas. */
function wholeCart(s: Solid, paint: Paint): void {
  const wood = { color: paint(CART), band: PLANK_BAND };
  for (let i = 0; i < 3; i++) s.box('wood', 0, 0.02 + i * 0.3, -0.2, 1.6, 0.28, 0.05, wood);
  for (const y of [0, 0.87]) s.box('wood', 0, y, 0.015, 1.6, 0.05, 0.37, wood);
  for (const sx of [-1, 1]) s.box('wood', sx * 0.775, 0.05, 0.015, 0.05, 0.82, 0.37, wood);
  s.cyl('wood', 0.15, 0, -0.33, 0.035, 1.0, 6, { color: paint(IRON) });
  wheel(s, 0.15, 0.94, -0.33, paint);
  // The other wheel leans on the cart's west end, its top against the end board.
  s.cyl('wood', -0.95, 0.32, 0, 0.34, 0.06, 12, { rot: [0, 0, Math.PI / 2 - 0.35], color: paint(CART_DARK) });
  s.box('wood', 0.35, 0.05, 0.05, 0.42, 0.4, 0.38, { color: paint(CRATE), band: PLANK_BAND, turnY: 0.2 });
  // The canvas over the upper side, hanging down the open bed.
  s.box('plaster', -0.3, 0.92, 0.04, 0.9, 0.025, 0.46, { color: paint(CANVAS), rot: [0.06, 0, 0] });
  s.box('plaster', -0.3, 0.05, 0.33, 0.85, 0.9, 0.025, { color: paint(CANVAS), rot: [-0.28, 0, 0.04] });
}

/** The cart broken: its planks splayed on the ground, a wheel lying, its axle, the crate split open, the canvas in a heap. */
function brokenCart(s: Solid, paint: Paint, seed: number): void {
  const wood = { color: paint(CART), band: PLANK_BAND };
  for (let i = 0; i < 8; i++) {
    const j = jitter(seed, i), q = jitter(i, seed), a = (i * Math.PI * 2) / 8 + (j - 0.5) * 0.5, len = 0.7 + 0.5 * q, r = 0.2 + len / 2 + 0.15 * j;
    s.box('wood', Math.cos(a) * r, 0.008 * (i % 3), Math.sin(a) * r, len, 0.04, 0.16, { ...wood, turnY: -a });
  }
  wheel(s, 0.45, 0, -0.5, paint);
  limb(s, 'wood', { x: -0.3, y: 0.035, z: -0.55 }, { x: 0.25, y: 0.035, z: -0.1 }, 0.035, 0.035, 6, paint(IRON));
  // The crate, split: its bottom, one side still standing, one fallen flat, its lid leaning on the standing side.
  const crate = { color: paint(CRATE), band: PLANK_BAND }, cx = -0.45, cz = 0.4;
  s.box('wood', cx, 0, cz, 0.42, 0.04, 0.38, crate);
  s.box('wood', cx, 0.04, cz - 0.175, 0.42, 0.36, 0.03, crate);
  s.box('wood', cx + 0.42, 0, cz + 0.05, 0.36, 0.03, 0.42, { ...crate, turnY: 0.4 });
  s.box('wood', cx, 0.04, cz + 0.05, 0.42, 0.03, 0.4, { ...crate, rot: [-0.9, 0, 0] });
  s.box('plaster', 0.15, 0, 0.55, 0.8, 0.08, 0.5, { color: paint(CANVAS), turnY: 0.4 });
  s.box('plaster', 0.3, 0.06, 0.5, 0.45, 0.06, 0.3, { color: paint(CANVAS), turnY: -0.3 });
}

/**
 * Adds the wreck in maze cell `cell` as `look` shows it, in its own frame (this sets it): the swallowed handcart, whole or
 * broken (burnt is broken, charred), under the two roots that hold it.
 */
export function addWreck(s: Solid, cell: number, look: BreakLook): void {
  s.at(wreckFrame(cell));
  const tint = look === 'burnt' ? CHAR : undefined, paint: Paint = (c) => tinted(c, tint);
  if (look === 'intact') wholeCart(s, paint);
  else brokenCart(s, paint, cell);
  for (const pts of ROOTS) {
    for (let i = 0; i + 1 < pts.length; i++) limb(s, 'wood', pts[i], pts[i + 1], 0.07 - 0.008 * i, 0.07 - 0.008 * (i + 1), 6, paint(ROOT));
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The view

/** The two slots the pieces and the wreck are drawn in. */
const VIEW_SLOTS = ['wood', 'plaster'] as const;
type ViewSlot = (typeof VIEW_SLOTS)[number];
type Pair = Record<ViewSlot, THREE.Mesh>;

/**
 * The breakable pieces' layer, 'breakPieces': two meshes for the base's pieces and two for the wreck, each on a wood or
 * plaster material of the base's kind (the set it is given, or its own, which it then frees), casting and taking shadows
 * as the base's do. A mesh with nothing to draw is hidden. Every mesh is made here with its final material, so adding the
 * view to the scene compiles nothing the base has not.
 */
export class BreakablesView extends THREE.Group {
  private readonly materials: BaseMaterials;
  private readonly owned: boolean;
  private readonly pieces: Pair;
  private readonly wreck: Pair;
  private piecesKey: string | null = null;
  private wreckKey: string | null = null;

  constructor(materials?: BaseMaterials) {
    super();
    this.name = 'breakPieces';
    this.owned = !materials;
    this.materials = materials ?? baseMaterials();
    this.pieces = this.pair('breakPieces');
    this.wreck = this.pair('breakWreck');
  }

  /** Rebuilds the pieces' and the wreck's meshes when anything shown differs from the last call; true when it rebuilt. */
  apply(pieces: readonly PieceShown[], wreck: WreckShown | null): boolean {
    const pk = pieces.map((p) => `${p.id}=${p.look}`).sort().join(','), wk = wreck ? `${wreck.cell}=${wreck.look}` : '';
    let rebuilt = false;
    if (pk !== this.piecesKey) {
      const s = new Solid();
      for (const p of pieces) addPiece(s, breakable(p.id), p.look);
      this.fill(this.pieces, s);
      this.piecesKey = pk;
      rebuilt = true;
    }
    if (wk !== this.wreckKey) {
      const s = new Solid();
      if (wreck) addWreck(s, wreck.cell, wreck.look);
      this.fill(this.wreck, s);
      this.wreckKey = wk;
      rebuilt = true;
    }
    return rebuilt;
  }

  /** Frees the meshes' geometry, and the materials when the view made its own. */
  dispose(): void {
    for (const pair of [this.pieces, this.wreck]) for (const slot of VIEW_SLOTS) pair[slot].geometry.dispose();
    if (this.owned) for (const m of Object.values(this.materials)) m.dispose();
  }

  private pair(name: string): Pair {
    const make = (slot: ViewSlot): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.BufferGeometry(), this.materials[slot]);
      m.name = `${name}:${slot}`;
      m.castShadow = m.receiveShadow = true;
      m.visible = false;
      this.add(m);
      return m;
    };
    return { wood: make('wood'), plaster: make('plaster') };
  }

  /** Swaps `pair`'s geometry for what `s` holds, disposing the old; a slot with nothing is hidden. */
  private fill(pair: Pair, s: Solid): void {
    const built = new Map(s.meshes(this.materials).map((m) => [m.name, m.geometry]));
    for (const slot of VIEW_SLOTS) {
      const mesh = pair[slot], old = mesh.geometry, g = built.get(`base:${slot}`);
      built.delete(`base:${slot}`);
      mesh.geometry = g ?? new THREE.BufferGeometry();
      mesh.visible = g !== undefined;
      old.dispose();
    }
    if (built.size > 0) {
      for (const g of built.values()) g.dispose();
      throw new Error(`BreakablesView: ${[...built.keys()].join(', ')} is not a slot the pieces are drawn in`);
    }
  }
}
