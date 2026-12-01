import * as THREE from 'three';
import { LESSON_POSTS } from '../core/truck';
import { OAK, baseMaterials, type BaseMaterials } from './base/materials';
import { Solid } from './base/solid';

// The old truck by the workshop (stage 9), in two looks: broken (on blocks, a wheel off, her bonnet up, a tarp over the
// bed, no glass) and fixed (four wheels, the bonnet shut, the bed bare, glass in). She is built with the base's solid
// kit on materials of the base's kind: the set her builder hands over, which in the game is a set of her own (game/truck,
// its glass never glowing), not the base's. The base's materials are unpatched, so her set shares the base's programs and
// textures, and she adds no light and no material program: at most three draws (wood, the pale set, and the
// windscreen's glass when it is in), under 1,500 triangles. The lesson's three posts are one more wood draw, shown only
// while a lesson runs.
//
// What takes a colour is on the pale set (`plaster`), as the base's cloth is: her paint, her metal and rubber, the
// blocks and the tarp. Her paint was on `wood` (BG-8): a vertex colour multiplies its set, and the timber's own albedo
// is a dark brown (about 0.10, 0.07, 0.04 in linear light), so her sage came out as black planks. Her metal was on
// `stone`: with her paint beside the tarp's plaster that would have made the fixed look four draws, so it moved with it
// (and her tyres lost the masonry's courses). Only her bed, its rails and her seat are wood.
//
// Her frame: her centre on the ground at the origin, her nose at local -z, x across her (+x her right). `place` turns
// her by -yaw about the vertical, so local -z is core/truck's forward (sin yaw, -cos yaw) and local +x its right. A
// point `along` her in core/truck's terms is at local z = -along.

export type TruckLook = 'broken' | 'fixed';

/** The painted body and its trim. */
const PAINT = 0x6f8571;
const PAINT_DARK = 0x56685a;
/** The bed's planks and its rails. */
const PLANK = 0x9a7a58;
const RAIL = 0x6a5038;
const SEAT = 0x5a3a28;
/** The canvas over the bed. */
const TARP = 0x857a5c;
const TARP_DARK = 0x6e6449;
/** The metal and rubber parts, and the blocks. */
const TYRE = 0x2b2926;
const HUB = 0x6a6058;
const IRON = 0x34302c;
const BUMPER = 0x4a4640;
const GRILLE = 0x3a3632;
const ENGINE = 0x3e3a36;
const LAMP = 0xb8b0a0;
const FRAME_DARK = 0x1e1c1a;
const BLOCK = 0x8a8478;
const BLOCK_DARK = 0x726c62;
/** The lesson posts' pale cloth. */
const CLOTH = 0xe8e0cc;

const WHEEL_R = 0.44;
const WHEEL_W = 0.28;
const WHEEL_X = 1.22;
/** The axles, in local z: the front under the bonnet's back, the rear under the bed. */
const FRONT_Z = -2.25;
const REAR_Z = 1.9;
/** How far up the blocks hold her when broken: her wheels just clear the ground. */
const LIFT = 0.1;
/** The cab's front (the windscreen's line) and back, and the bed's front, in local z: along +2.0, +0.8. */
const CAB_FRONT = -2.0;
const CAB_BACK = -0.8;
const NOSE = -3.0;
const TAIL = 3.0;
const CAB_HALF = 1.1;
const SILL = 1.5;
const ROOF = 2.12;
const ROOF_T = 0.08;
const BONNET_HALF = 0.86;
const BED_HALF = 1.25;
const BED_FLOOR = 0.95;
const BED_SIDE = 0.55;
/** The raised bonnet's lid: hinged at the windscreen, its front up by this much. */
const BONNET_OPEN = 0.87;
const LID_LEN = 0.88;
const LID_T = 0.05;

const SIDES = { wheel: 10, hub: 8, lamp: 8, post: 7 } as const;

/** A wheel (tyre and hub) on its side across x, its centre at (x, y, z). */
function wheel(s: Solid, x: number, y: number, z: number): void {
  const spin: [number, number, number] = [0, 0, Math.PI / 2];
  s.cyl('plaster', x, y - WHEEL_W / 2, z, WHEEL_R, WHEEL_W, SIDES.wheel, { color: TYRE, rot: spin });
  const hubW = WHEEL_W + 0.03;
  s.cyl('plaster', x, y - hubW / 2, z, WHEEL_R * 0.45, hubW, SIDES.hub, { color: HUB, rot: spin });
}

/** A stack of two blocks standing on the ground, up to `top`, centred at (x, z). */
function blocks(s: Solid, x: number, z: number, top: number, w: number): void {
  const half = top / 2;
  s.box('plaster', x, 0, z, w, half, w, { color: BLOCK });
  s.box('plaster', x, half, z, w * 0.85, top - half, w * 0.85, { color: BLOCK_DARK, turnY: 0.25 });
}

/** Her parts on `s`, in her own frame: centre on the ground at the origin, nose at local -z, x across. */
export function addTruck(s: Solid, look: TruckLook): void {
  const broken = look === 'broken';
  const up = broken ? LIFT : 0;
  const hubY = WHEEL_R + up;

  // Wheels and axles. Broken, the front-left wheel is off: its axle end rests on blocks.
  for (const x of [-WHEEL_X, WHEEL_X]) for (const z of [FRONT_Z, REAR_Z]) {
    if (broken && x < 0 && z === FRONT_Z) continue;
    wheel(s, x, hubY, z);
  }
  if (broken) s.cyl('plaster', -WHEEL_X + 0.06, hubY - 0.08, FRONT_Z, 0.18, 0.16, SIDES.hub, { color: IRON, rot: [0, 0, Math.PI / 2] }); // the bare drum
  for (const z of [FRONT_Z, REAR_Z]) s.box('plaster', 0, hubY - 0.06, z, WHEEL_X * 2 - 0.2, 0.12, 0.12, { color: IRON });

  // The chassis: two rails nose to tail, and the bumpers.
  for (const x of [-0.65, 0.65]) s.box('plaster', x, 0.5 + up, 0, 0.14, 0.18, TAIL - NOSE - 0.2, { color: IRON });
  s.box('plaster', 0, 0.55 + up, NOSE + 0.05, 2.4, 0.2, 0.1, { color: BUMPER });
  s.box('plaster', 0, 0.55 + up, TAIL - 0.05, 2.4, 0.2, 0.1, { color: BUMPER });

  // On blocks: under each rail at both ends, and under the bare front-left axle.
  if (broken) {
    for (const x of [-0.65, 0.65]) for (const z of [NOSE + 0.45, TAIL - 0.45]) blocks(s, x, z, 0.5 + up, 0.36);
    blocks(s, -WHEEL_X + 0.15, FRONT_Z, hubY - 0.18, 0.4);
  }

  // The bonnet, along +2.0 to +3.0: its sides, the grille, the lamps and the front wings over the wheels.
  const bonnetFloor = 0.8 + up, bonnetTop = SILL + up, bonnetD = CAB_FRONT - (NOSE + 0.1);
  const bonnetZ = (CAB_FRONT + NOSE + 0.1) / 2;
  for (const x of [-BONNET_HALF, BONNET_HALF]) s.box('plaster', x, bonnetFloor, bonnetZ, 0.05, bonnetTop - bonnetFloor, bonnetD, { color: PAINT });
  s.box('plaster', 0, bonnetFloor, NOSE + 0.13, BONNET_HALF * 2 + 0.06, bonnetTop - bonnetFloor, 0.06, { color: GRILLE });
  for (const x of [-1.0, 1.0]) s.cyl('plaster', x, 1.05 + up - 0.09, NOSE + 0.2, 0.11, 0.18, SIDES.lamp, { color: LAMP, rot: [Math.PI / 2, 0, 0] });
  for (const x of [-WHEEL_X, WHEEL_X]) {
    s.box('plaster', x, 0.92 + up, FRONT_Z + 0.1, 0.32, 0.06, 0.9, { color: PAINT_DARK });
    s.box('plaster', x, 0.82 + up, FRONT_Z - 0.465, 0.32, 0.06, 0.3, { color: PAINT_DARK, rot: [-0.7, 0, 0] });
  }
  if (broken) {
    // The lid up, hinged at the windscreen; the engine bare beneath it.
    const cy = bonnetTop + (LID_LEN / 2) * Math.sin(BONNET_OPEN), cz = CAB_FRONT - (LID_LEN / 2) * Math.cos(BONNET_OPEN);
    s.box('plaster', 0, cy - LID_T / 2, cz, BONNET_HALF * 2 + 0.06, LID_T, LID_LEN, { color: PAINT, rot: [BONNET_OPEN, 0, 0] });
    s.box('plaster', 0, bonnetFloor, bonnetZ, 1.0, 0.55, 0.65, { color: ENGINE });
  } else {
    s.box('plaster', 0, bonnetTop, bonnetZ, BONNET_HALF * 2 + 0.06, LID_T, bonnetD, { color: PAINT });
  }

  // The cab, along +0.8 to +2.0: its body to the sills, the four pillars, the roof, its back wall, the seat and the steps.
  const cabD = CAB_BACK - CAB_FRONT, cabZ = (CAB_FRONT + CAB_BACK) / 2, floor = 0.8 + up, sill = SILL + up, roof = ROOF + up;
  s.box('plaster', 0, floor, cabZ, CAB_HALF * 2, sill - floor, cabD, { color: PAINT });
  for (const x of [-CAB_HALF + 0.05, CAB_HALF - 0.05]) for (const z of [CAB_FRONT + 0.05, CAB_BACK - 0.05]) {
    s.box('plaster', x, sill, z, 0.1, roof - sill, 0.1, { color: PAINT });
  }
  s.box('plaster', 0, sill, CAB_BACK - 0.04, CAB_HALF * 2, roof - sill, 0.08, { color: PAINT });
  s.box('plaster', 0, roof, cabZ, CAB_HALF * 2 + 0.06, ROOF_T, cabD + 0.04, { color: PAINT_DARK });
  s.box('wood', 0, sill, CAB_BACK - 0.3, CAB_HALF * 2 - 0.3, 0.08, 0.42, { color: SEAT });
  s.box('wood', 0, sill + 0.12, CAB_BACK - 0.14, CAB_HALF * 2 - 0.3, 0.45, 0.1, { color: SEAT });
  for (const x of [-CAB_HALF - 0.12, CAB_HALF + 0.12]) s.box('plaster', x, 0.58 + up, cabZ, 0.24, 0.05, cabD, { color: BUMPER });

  // The windscreen: glass when fixed; broken, an empty dark frame.
  const wsH = roof - sill - 0.06, wsW = CAB_HALF * 2 - 0.2;
  if (broken) {
    s.box('plaster', 0, sill, CAB_FRONT + 0.02, wsW, 0.04, 0.04, { color: FRAME_DARK });
    s.box('plaster', 0, roof - 0.07, CAB_FRONT + 0.02, wsW, 0.04, 0.04, { color: FRAME_DARK });
    for (const x of [-wsW / 2, wsW / 2]) s.box('plaster', x, sill, CAB_FRONT + 0.02, 0.04, roof - sill - 0.03, 0.04, { color: FRAME_DARK });
  } else {
    s.box('glass', 0, sill + 0.03, CAB_FRONT + 0.03, wsW, wsH, 0.03);
  }

  // The bed, along -3.0 to +0.8: its floor, its sides and boards, a rail along each side, and the stake posts.
  const bedD = TAIL - CAB_BACK - 0.08, bedZ = (CAB_BACK + 0.08 + TAIL) / 2, bedTop = BED_FLOOR + up + 0.1, sideTop = bedTop + BED_SIDE;
  s.box('wood', 0, BED_FLOOR + up, bedZ, BED_HALF * 2, 0.1, bedD, { color: PLANK });
  for (const x of [-BED_HALF + 0.03, BED_HALF - 0.03]) {
    s.box('wood', x, bedTop, bedZ, 0.06, BED_SIDE, bedD, { color: PLANK });
    s.box('wood', x + Math.sign(x) * 0.03, sideTop - 0.12, bedZ, 0.04, 0.08, bedD, { color: RAIL });
    for (const z of [bedZ - bedD / 2 + 0.1, bedZ, bedZ + bedD / 2 - 0.1]) s.box('wood', x + Math.sign(x) * 0.04, bedTop - 0.05, z, 0.05, BED_SIDE + 0.05, 0.08, { color: RAIL });
  }
  s.box('wood', 0, bedTop, CAB_BACK + 0.11, BED_HALF * 2, BED_SIDE, 0.06, { color: PLANK });
  s.box('wood', 0, bedTop, TAIL - 0.08, BED_HALF * 2, BED_SIDE, 0.06, { color: PLANK });
  for (const x of [-WHEEL_X, WHEEL_X]) s.box('plaster', x, 0.88 + up, REAR_Z, 0.32, 0.06, 1.05, { color: PAINT_DARK });

  // Broken, a tarp lies over the bed, draped over the sides and humped over what is under it.
  if (broken) {
    const over = BED_HALF * 2 + 0.06;
    s.box('plaster', 0, sideTop - 0.25, bedZ, over, 0.28, bedD - 0.02, { color: TARP });
    s.gable('plaster', 0, sideTop + 0.03, bedZ + 0.2, bedD - 0.6, 0.3, over - 0.2, { color: TARP_DARK, turnY: Math.PI / 2 });
  }
}

/** The lesson's three posts, in world coordinates: each a 2.2 m wooden post with a pale cloth strip near the top. */
export function addPosts(s: Solid, posts: readonly { x: number; z: number }[]): void {
  for (const p of posts) {
    s.cyl('wood', p.x, 0, p.z, 0.09, 2.2, SIDES.post, { color: OAK, top: 0.08 });
    s.cyl('wood', p.x, 1.78, p.z, 0.1, 0.16, SIDES.post, { color: CLOTH });
    s.box('wood', p.x + 0.1, 1.38, p.z, 0.03, 0.48, 0.14, { color: CLOTH, rot: [0, 0, 0.08] });
  }
}

/**
 * The truck in the run: her body (moved by `place`, rebuilt only when her look changes) and the lesson's posts (fixed in
 * the world, hidden unless a lesson runs). Every mesh wears one of the base's material instances.
 */
export class TruckView extends THREE.Group {
  /** Moves with her. */
  readonly body = new THREE.Group();
  /** Fixed in the world; hidden unless a lesson runs. */
  readonly posts = new THREE.Group();
  private readonly materials: BaseMaterials;
  private current: TruckLook = 'broken';

  constructor(materials: BaseMaterials = baseMaterials()) {
    super();
    this.name = 'truck';
    this.body.name = 'truckBody';
    this.posts.name = 'truckPosts';
    this.materials = materials;
    this.build(this.current);
    const s = new Solid();
    addPosts(s, LESSON_POSTS);
    for (const m of s.meshes(materials)) this.posts.add(m);
    this.posts.visible = false;
    this.add(this.body, this.posts);
  }

  /** Rebuilds the body's meshes when `look` differs from the last; true when it rebuilt. The old geometry is disposed. */
  setLook(look: TruckLook): boolean {
    if (look === this.current) return false;
    this.current = look;
    this.build(look);
    return true;
  }

  /** Puts her centre at (x, z), facing yaw (core/truck's: 0 faces -z). */
  place(x: number, z: number, yaw: number): void {
    this.body.position.set(x, 0, z);
    this.body.rotation.y = -yaw;
  }

  showPosts(on: boolean): void {
    this.posts.visible = on;
  }

  /** Frees its geometries only: the materials are its builder's to free (game/truck frees the set it made). */
  dispose(): void {
    for (const g of [this.body, this.posts]) {
      for (const m of g.children as THREE.Mesh[]) m.geometry.dispose();
      g.clear();
    }
    this.removeFromParent();
  }

  private build(look: TruckLook): void {
    for (const m of this.body.children as THREE.Mesh[]) m.geometry.dispose();
    this.body.clear();
    const s = new Solid();
    addTruck(s, look);
    for (const m of s.meshes(this.materials)) {
      m.name = `truck:${m.name.slice('base:'.length)}`;
      this.body.add(m);
    }
  }
}
