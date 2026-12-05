import * as THREE from 'three';
import { CONFIG } from '../config';
import { hashKey, mulberry32 } from '../core/rng';
import { WALL_LENGTH } from '../core/wallBoxes';
import { BURROW_WALL_H, burrowCells, burrowWalls } from '../story/burrow';
import { kitRoute, perchOf, topOf } from '../story/climbRoute';
import { STACK } from '../story/stacks';
import { climbSite } from '../story/deepSites';
import { gardenPlan } from '../story/garden';
import { ENDING_LOOKS, ENDING_TRIS, SLEEPER_SQUARE, type EndingKind } from './endingLooks';
import { LIFT_LOOKS, LIFT_TRIS, type LiftKind } from './liftProps';
import { LOOP_LOOKS, LOOP_TRIS, type LoopKind } from './loopProps';
import { NOTE_LOOKS, NOTE_TRIS, type NoteKind } from './wallNoteLook';
import { PIECE_LOOKS, PIECE_TRIS, type PieceKind } from './pieceLook';
import { CAP_H, CAP_W } from './maze/shapes';
import { part, type Part } from './props';
import type { Glow, Look } from './storyProps';

// The deep props (stage 10, spec 5.7 and 10.3): the burrow's cave, a sleeping Husk, the heart of the roots, the maker's
// house, the garden seen from the wall's top, and the sap root. Each is a look as storyProps' own are: a few parts
// merged into one draw, in its own colours on the plain material (a program the props shown from the start already
// built, so none compiles mid-run), with a glow at most and never a light, a fire or a texture. Each keeps to its
// triangle cap (DEEP_TRIS), so the deep never burns a weak machine; the burrow and the garden cast no shadow.
//
// A prop's frame is storyProps': its origin on the floor at the view's (x, z), turned by its yaw.
//  - The burrow and the garden are whole places, in local metres: the burrow at BURROW_ORIGIN with yaw 0 stands on
//    burrowBoxes, and the garden at its spot with yaw 0 has its gate to the south (+z).
//  - A sleeper lies along x with its back to +z, inside 0.56 m of its origin each way, so it fits between its spot and
//    the wall (0.6 m) whichever way a right-angle yaw turns it.
//  - The house is built facing -z: the movies stand it at `exit` fwd 13, right 12 with a turn of -90 degrees, and a
//    scene's yaw is turned over on its way into the prop frame (story/scene, propYawFromScene), which puts -z toward
//    the door's axis. Its width (4 m) runs along x.

type DeepKind = 'burrow' | 'sleeper' | 'heart' | 'house' | 'garden' | 'sap' | 'route' | 'stack' | 'bench' | LiftKind | EndingKind | LoopKind | NoteKind | PieceKind;
type V3 = readonly [number, number, number];

/** Each look's triangle cap (Review Focus 3). */
export const DEEP_TRIS = {
  burrow: 4000, garden: 3000, house: 800, heart: 600, sleeper: 400, sap: 300, route: 400, stack: 600, bench: 120,
  ...LIFT_TRIS, // beta stage 07 (render/liftProps)
  ...ENDING_TRIS, // beta stage 11 (render/endingLooks)
  ...LOOP_TRIS, // beta 15d (render/loopProps)
  ...NOTE_TRIS, // beta 15e (render/wallNoteLook)
  ...PIECE_TRIS, // S20 (render/pieceLook)
} as const;

const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
/** A low ball: 36 triangles. */
const ball = (r: number): THREE.BufferGeometry => new THREE.SphereGeometry(r, 6, 4);
/** A faceted lump: 20 triangles, or 80 at detail 1. */
const lump = (r: number, detail = 0): THREE.BufferGeometry => new THREE.IcosahedronGeometry(r, detail);

/**
 * A tapered tube through `pts`, `sides` round, from radius `r0` at its first point to `r1` at its last: two triangles a
 * side a segment, no caps (its ends go into the ground or another part). Its normals point out from its line, so three
 * sides read as a round root, and every triangle is wound to face the way they point.
 */
function tube(pts: readonly V3[], r0: number, r1: number, sides = 3): THREE.BufferGeometry {
  const n = pts.length;
  const p = pts.map((q) => new THREE.Vector3(q[0], q[1], q[2]));
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  const t = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    t.subVectors(p[Math.min(n - 1, i + 1)], p[Math.max(0, i - 1)]).normalize();
    // The ring's own axes: the first from the world axis the tube runs least along, each next carried on from the last.
    if (i === 0) {
      const ax = Math.abs(t.x), ay = Math.abs(t.y), az = Math.abs(t.z);
      u.set(ax <= ay && ax <= az ? 1 : 0, ay < ax && ay <= az ? 1 : 0, az < ax && az < ay ? 1 : 0);
    }
    u.addScaledVector(t, -u.dot(t)).normalize();
    v.crossVectors(t, u);
    const r = r0 + ((r1 - r0) * i) / (n - 1);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      d.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
      pos.push(p[i].x + d.x * r, p[i].y + d.y * r, p[i].z + d.z * r);
      nrm.push(d.x, d.y, d.z);
    }
  }
  for (let i = 0; i + 1 < n; i++) {
    for (let k = 0; k < sides; k++) {
      const a = i * sides + k, b = i * sides + ((k + 1) % sides);
      idx.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

const Z_AXIS = new THREE.Vector3(0, 0, 1);
/** A box `w` by `h` in section, running from `a` to `b`. */
function beam(a: V3, b: V3, w: number, h: number, color: number): Part {
  const from = new THREE.Vector3(a[0], a[1], a[2]), dir = new THREE.Vector3(b[0], b[1], b[2]).sub(from);
  const len = dir.length();
  const m = new THREE.Matrix4().compose(
    from.addScaledVector(dir, 0.5), new THREE.Quaternion().setFromUnitVectors(Z_AXIS, dir.clone().normalize()), new THREE.Vector3(1, 1, 1),
  );
  return { geo: box(w, h, len).applyMatrix4(m), color };
}

/** One flat triangle a, b, c, facing the way its corners turn counter-clockwise. */
function triangle(a: V3, b: V3, c: V3): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c], 3));
  g.computeVertexNormals();
  return g;
}

// ---- the burrow ----

const BURROW_WALL = 0x3b2d21;
const BURROW_FLOOR = 0x2e231a;
const BURROW_ROOF = 0x261d15;
const BURROW_ROOTS = [0x6b5238, 0x5a4530, 0x7a6044, 0x4d3a28] as const;
/** A wall's roots: two a wall, each a three-sided tube in three segments (18 triangles) from under the floor into the roof. */
const WALL_ROOTS = 2;
const WALL_ROOT_SEGMENTS = 3;
/** The roots keep this near the wall's middle along it, so none stands in a corner's other wall. */
const WALL_ROOT_SPAN = 1.5;
const SLAB = 0.2;

/**
 * The cave: a wall box on every closed cell side (story/burrow's walls, so it stands on burrowBoxes), a floor and a roof
 * over its bounds, and two roots up each wall's inner face. The walls are one colour all through: where two meet end to
 * end their faces lie in one plane, and two colours there would flicker.
 */
function burrowParts(): Part[] {
  const cells = new Set(burrowCells().map((c) => `${c.cx},${c.cy}`));
  const half = CONFIG.CELL / 2, face = CONFIG.WALL_T / 2;
  const walls: Part[] = [], roots: Part[] = [];
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  burrowWalls().forEach((w, i) => {
    const alongX = w.line === 'x';
    const sx = alongX ? WALL_LENGTH : CONFIG.WALL_T, sz = alongX ? CONFIG.WALL_T : WALL_LENGTH;
    walls.push(part(box(sx, BURROW_WALL_H, sz), BURROW_WALL, [w.x, BURROW_WALL_H / 2, w.z]));
    minX = Math.min(minX, w.x - sx / 2);
    maxX = Math.max(maxX, w.x + sx / 2);
    minZ = Math.min(minZ, w.z - sz / 2);
    maxZ = Math.max(maxZ, w.z + sz / 2);
    // The sides of this wall a cell stands on: its roots grow there, where they are seen.
    const nx = alongX ? 0 : 1, nz = alongX ? 1 : 0;
    const inner = [1, -1].filter((s) => cells.has(`${Math.round((w.x + s * nx * half) / CONFIG.CELL)},${Math.round((w.z + s * nz * half) / CONFIG.CELL)}`));
    const rnd = mulberry32(hashKey('burrow', i));
    for (let k = 0; k < WALL_ROOTS; k++) {
      const s = inner.length === 0 ? (k ? -1 : 1) : inner[k % inner.length];
      const r = 0.07 + 0.05 * rnd();
      // Along the wall: the first root in its one half, the second in its other, leaning as it climbs.
      const a0 = (k ? 0.2 : -WALL_ROOT_SPAN) + rnd() * (WALL_ROOT_SPAN - 0.2);
      const a1 = Math.min(WALL_ROOT_SPAN, Math.max(-WALL_ROOT_SPAN, a0 + (rnd() - 0.5) * 1.6));
      const bow = 0.04 + 0.1 * rnd(), phase = rnd() * Math.PI * 2;
      const pts: V3[] = [];
      for (let j = 0; j <= WALL_ROOT_SEGMENTS; j++) {
        const t = j / WALL_ROOT_SEGMENTS;
        const along = a0 + (a1 - a0) * t + 0.18 * Math.sin(phase + t * Math.PI * 2) * Math.sin(Math.PI * t);
        const off = s * (face + r * 0.5 + bow * Math.sin(Math.PI * t));
        pts.push([w.x + (alongX ? along : off), -0.05 + (BURROW_WALL_H + 0.1) * t, w.z + (alongX ? off : along)]);
      }
      roots.push({ geo: tube(pts, r, r * 0.45), color: BURROW_ROOTS[(i + k) % BURROW_ROOTS.length] });
    }
  });
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  return [
    ...walls, ...roots,
    part(box(maxX - minX, SLAB, maxZ - minZ), BURROW_FLOOR, [cx, -SLAB / 2, cz]),
    part(box(maxX - minX, SLAB, maxZ - minZ), BURROW_ROOF, [cx, BURROW_WALL_H + SLAB / 2, cz]),
  ];
}

// ---- a sleeper ----

const HUSK_GREYS = [0xa8a49b, 0x9c988e, 0xbab6ac] as const;
const HUSK_ROOT = 0x8a8375;

/**
 * A Husk asleep: curled on its side with its back to +z, knees drawn up and its arms folded in by its head, rooted to the
 * floor. Stirring, its head is up off the floor on its neck.
 */
function sleeperParts(stirring: boolean): Part[] {
  const [body, limb, pale] = HUSK_GREYS;
  const head: V3 = stirring ? [-0.38, 0.4, -0.02] : [-0.41, 0.14, -0.04];
  const parts: Part[] = [
    part(ball(1), body, [-0.04, 0.17, 0.18], [0, 0.25, 0], [0.33, 0.16, 0.2]), // the back and chest
    part(ball(1), body, [0.26, 0.15, 0.1], [0, -0.3, 0], [0.2, 0.15, 0.18]), // the hips
    part(ball(1), pale, head, [0, 0.2, 0], [0.13, 0.13, 0.15]), // the head, faceless
    // The legs, one over the other: thigh to knee by the chest, shin back to the foot.
    beam([0.3, 0.1, 0.02], [-0.02, 0.1, -0.3], 0.13, 0.13, limb),
    beam([-0.02, 0.1, -0.3], [0.42, 0.08, -0.4], 0.11, 0.11, limb),
    beam([0.28, 0.25, 0.0], [0.02, 0.24, -0.26], 0.12, 0.12, body),
    beam([0.02, 0.24, -0.26], [0.4, 0.2, -0.32], 0.1, 0.1, body),
    // The upper arm, and the forearm in under the head.
    beam([-0.2, 0.27, 0.1], [-0.08, 0.2, -0.2], 0.1, 0.1, limb),
    beam([-0.08, 0.2, -0.2], [-0.36, 0.08, -0.3], 0.09, 0.09, limb),
    // Where it is grown to the ground.
    { geo: tube([[0.1, 0.2, 0.3], [0.2, 0.08, 0.42], [0.34, -0.03, 0.5]], 0.05, 0.02), color: HUSK_ROOT },
    { geo: tube([[-0.2, 0.2, 0.3], [-0.34, 0.08, 0.4], [-0.5, -0.03, 0.44]], 0.05, 0.02), color: HUSK_ROOT },
    { geo: tube([[0.4, 0.14, 0.1], [0.48, 0.06, 0.2], [0.54, -0.03, 0.34]], 0.04, 0.02), color: HUSK_ROOT },
    { geo: tube([[0.1, 0.1, -0.34], [0.18, 0.04, -0.44], [0.3, -0.03, -0.5]], 0.035, 0.015), color: HUSK_ROOT },
  ];
  if (stirring) parts.push(beam([-0.26, 0.24, 0.1], [-0.36, 0.36, 0.0], 0.1, 0.1, body)); // the neck
  return parts;
}

// ---- the heart ----

/** How high the core hangs, and its radius. */
const HEART_Y = 1.25;
const HEART_CORE = 0.3;
const HEART_ROOTS = 8;
const HEART_SEGMENTS = 6;
const HEART_BROWNS = [0x6b5238, 0x7a6044, 0x5a4530, 0x8a6e4c] as const;
const HEART_GREYS = [0x7a766e, 0x88867e, 0x6a665f, 0x5c5952] as const;
const HEART_PALE = 0xfff1c4;
const HEART_ASH = 0x3a3632;
const HEART_GLOW: Glow = { size: 2.2, y: HEART_Y, color: 0xffe9a8, opacity: 0.7 };
const HEART_GLOW_DIM: Glow = { size: 2.2, y: HEART_Y, color: 0xffe9a8, opacity: 0.18 };

type HeartState = 'alive' | 'given' | 'dead';

/**
 * The heart of the roots: eight roots come up out of the floor, wind in tight about a pale core at chest height and climb
 * on into the roof, with four more spread across the floor. The same roots in every state (one seed): alive they hold
 * the pale core; given, the core is gone; dead, they are grey round a lump of ash.
 */
function heartParts(state: HeartState): Part[] {
  const rnd = mulberry32(hashKey('heart'));
  const colors = state === 'dead' ? HEART_GREYS : HEART_BROWNS;
  const top = BURROW_WALL_H + 0.05, at = HEART_Y / top;
  const ease = (x: number): number => x * x * (3 - 2 * x);
  const parts: Part[] = [];
  for (let i = 0; i < HEART_ROOTS; i++) {
    const a0 = ((i + 0.6 * rnd()) / HEART_ROOTS) * Math.PI * 2;
    const wind = (i % 2 ? 1 : -1) * (1.5 + rnd());
    const foot = 0.85 + 0.35 * rnd(), crown = 0.45 + 0.4 * rnd(), r = 0.085 + 0.04 * rnd();
    const pts: V3[] = [];
    for (let j = 0; j <= HEART_SEGMENTS; j++) {
      const t = j / HEART_SEGMENTS;
      const out = t < at ? foot + (HEART_CORE + 0.04 - foot) * ease(t / at) : HEART_CORE + 0.04 + (crown - HEART_CORE - 0.04) * ease((t - at) / (1 - at));
      const a = a0 + wind * t;
      pts.push([Math.cos(a) * out, -0.05 + (top + 0.05) * t, Math.sin(a) * out]);
    }
    parts.push({ geo: tube(pts, r, r * 0.5), color: colors[i % colors.length] });
  }
  for (let i = 0; i < 4; i++) {
    const a = ((i + 0.3 + 0.5 * rnd()) / 4) * Math.PI * 2, reach = 1.5 + 0.6 * rnd();
    const at2 = (f: number, y: number): V3 => [Math.cos(a + 0.25 * f) * reach * f, y, Math.sin(a + 0.25 * f) * reach * f];
    parts.push({ geo: tube([at2(0.3, 0.12), at2(0.65, 0.05), at2(1, -0.04)], 0.08, 0.03), color: colors[(i + 1) % colors.length] });
  }
  if (state === 'alive') parts.push(part(lump(HEART_CORE, 1), HEART_PALE, [0, HEART_Y, 0]));
  if (state === 'dead') parts.push(part(lump(HEART_CORE * 0.8), HEART_ASH, [0, HEART_Y - 0.03, 0], [0.3, 0.5, 0.1]));
  return parts;
}

// ---- the maker's house ----

/** 4 m wide along x and 2.4 m deep, its front wall on z = -0.8; the floor's step up, the walls' height, and the roof's rise and overhang. */
const HOUSE = { w: 4, d: 2.4, front: -0.8, floor: 0.15, wall: 2.2, rise: 1.05, eave: 0.25 } as const;
const HOUSE_Z = HOUSE.front + HOUSE.d / 2;
/** The door, 0.5 m left of the middle (where Hollis walks to, 0.7 m out from it), and the window right of it. */
const DOOR = { x: -0.5, w: 0.9, h: 1.95 } as const;
const WINDOW = { x: 0.95, y: 1.5, w: 0.8, h: 0.8 } as const;
const LIMEWASH = 0xb9ad98;
const FOOTING = 0x6f685e;
const THATCH = 0x4b3f35;
const HOUSE_TIMBER = 0x4a3826;
const DOOR_WOOD = 0x3d2b1f;
const LATCH = 0x2a2623;
const PANE_DARK = 0x1a1714;
const PANE_LIT = 0xffd08a;
const DOORWAY = 0xe9b56a;
const FIGURE = 0x1c1917;
/** The lit window's glow: warm, on the pane, a little off the wall. */
const WINDOW_GLOW: Glow = { size: 2, y: WINDOW.y, x: WINDOW.x, z: HOUSE.front - 0.06, color: 0xffb060, opacity: 0.55 };
/** The door open: turned out about its right edge by this much, clear of whoever walks up from the left. */
const DOOR_SWING = (100 * Math.PI) / 180;

type HouseState = 'dark' | 'lit' | 'door';

/**
 * A small cottage: limewashed walls on a stone footing, a timber frame, a thatched roof with a chimney, a door and one
 * window in its front. Dark, the door is shut and the window dark; lit, the window is warm; with the door open, its
 * doorway is warm too and a dark figure stands in it.
 */
function houseParts(state: HouseState): Part[] {
  const { w, d, front, floor, wall, rise, eave } = HOUSE;
  const top = floor + wall, back = front + d, ridge: V3 = [0, top + rise + 0.06, HOUSE_Z];
  const pitch = rise / (d / 2);
  const face = front - 0.03; // the frames stand a little proud of the wall
  const parts: Part[] = [
    part(box(w + 0.2, 0.6, d + 0.2), FOOTING, [0, floor - 0.3, HOUSE_Z]), // into the ground, so a dip never shows under it
    part(box(w, wall, d), LIMEWASH, [0, floor + wall / 2, HOUSE_Z]),
    { geo: triangle([w / 2, top, front], [w / 2, top + rise, HOUSE_Z], [w / 2, top, back]), color: LIMEWASH },
    { geo: triangle([-w / 2, top, front], [-w / 2, top, back], [-w / 2, top + rise, HOUSE_Z]), color: LIMEWASH },
    beam(ridge, [0, top - eave * pitch + 0.06, front - eave], w + 0.5, 0.1, THATCH),
    beam(ridge, [0, top - eave * pitch + 0.06, back + eave], w + 0.5, 0.1, THATCH),
    part(box(w + 0.5, 0.1, 0.22), HOUSE_TIMBER, [0, top + rise + 0.1, HOUSE_Z]), // the ridge
    part(box(0.5, 1.2, 0.5), FOOTING, [1.25, top + 0.85, HOUSE_Z + 0.5]), // the chimney
    part(box(w + 0.04, 0.12, 0.1), HOUSE_TIMBER, [0, top - 0.06, face]), // the wall plate
    part(box(1.3, floor, 0.35), FOOTING, [DOOR.x, floor / 2, front - 0.175]), // the step
    // The door's frame.
    part(box(0.1, DOOR.h + 0.05, 0.12), HOUSE_TIMBER, [DOOR.x - DOOR.w / 2 - 0.05, floor + (DOOR.h + 0.05) / 2, face]),
    part(box(0.1, DOOR.h + 0.05, 0.12), HOUSE_TIMBER, [DOOR.x + DOOR.w / 2 + 0.05, floor + (DOOR.h + 0.05) / 2, face]),
    part(box(DOOR.w + 0.2, 0.1, 0.12), HOUSE_TIMBER, [DOOR.x, floor + DOOR.h + 0.1, face]),
    // The window: its frame, sill, pane and bars.
    part(box(WINDOW.w + 0.16, 0.08, 0.1), HOUSE_TIMBER, [WINDOW.x, WINDOW.y + WINDOW.h / 2 + 0.04, face]),
    part(box(WINDOW.w + 0.16, 0.08, 0.1), HOUSE_TIMBER, [WINDOW.x, WINDOW.y - WINDOW.h / 2 - 0.04, face]),
    part(box(0.08, WINDOW.h, 0.1), HOUSE_TIMBER, [WINDOW.x - WINDOW.w / 2 - 0.04, WINDOW.y, face]),
    part(box(0.08, WINDOW.h, 0.1), HOUSE_TIMBER, [WINDOW.x + WINDOW.w / 2 + 0.04, WINDOW.y, face]),
    part(box(WINDOW.w + 0.24, 0.06, 0.16), HOUSE_TIMBER, [WINDOW.x, WINDOW.y - WINDOW.h / 2 - 0.11, front - 0.06]),
    part(box(WINDOW.w, WINDOW.h, 0.02), state === 'dark' ? PANE_DARK : PANE_LIT, [WINDOW.x, WINDOW.y, front - 0.01]),
    part(box(0.05, WINDOW.h, 0.03), HOUSE_TIMBER, [WINDOW.x, WINDOW.y, face]),
    part(box(WINDOW.w, 0.05, 0.03), HOUSE_TIMBER, [WINDOW.x, WINDOW.y, face]),
  ];
  for (const x of [-w / 2, w / 2]) {
    for (const z of [front, back]) parts.push(part(box(0.14, wall, 0.14), HOUSE_TIMBER, [x, floor + wall / 2, z])); // the corner posts
  }
  const leaf = (): THREE.BufferGeometry => box(DOOR.w, DOOR.h, 0.06);
  const mid = floor + DOOR.h / 2;
  if (state !== 'door') {
    parts.push(part(leaf(), DOOR_WOOD, [DOOR.x, mid, face]), part(box(0.05, 0.12, 0.05), LATCH, [DOOR.x + 0.32, floor + 1.0, face - 0.05]));
    return parts;
  }
  // Open: the leaf turned out on its right edge, the doorway warm behind, and the maker standing on the threshold.
  const hinge = DOOR.x + DOOR.w / 2;
  parts.push({ geo: leaf().translate(-DOOR.w / 2, 0, 0).rotateY(-DOOR_SWING).translate(hinge, mid, face), color: DOOR_WOOD });
  parts.push(part(box(DOOR.w, DOOR.h, 0.02), DOORWAY, [DOOR.x, mid, front - 0.01]));
  const z = front - 0.14;
  parts.push(
    part(box(0.36, 0.9, 0.2), FIGURE, [DOOR.x, floor + 0.45, z]),
    part(box(0.4, 0.55, 0.2), FIGURE, [DOOR.x, floor + 1.175, z]),
    part(box(0.09, 0.55, 0.12), FIGURE, [DOOR.x - 0.245, floor + 1.15, z]),
    part(box(0.09, 0.55, 0.12), FIGURE, [DOOR.x + 0.245, floor + 1.15, z]),
    // Her head on a neck let into her shoulders (their top is at 1.45 m) and into her head (BG-6): its foot stood 1.5 cm
    // over them, with the lit doorway showing under it.
    part(box(0.11, 0.1, 0.1), FIGURE, [DOOR.x, floor + 1.47, z]),
    part(ball(0.115), FIGURE, [DOOR.x, floor + 1.585, z]),
  );
  return parts;
}

// ---- the garden ----

// The garden's greens and its gravel are set far apart (BG-7): the eye is 42 m up, and that much air washes about four
// tenths of every colour out. Hedges on a lawn in a meadow were three greens that came out as one.
const MEADOW = 0x5d8a48;
const LAWN = 0x79a556;
const HEDGE = 0x18501e;
const GRAVEL = 0xe6dab8;
const EARTH = 0x5a3d28;
const BLOOMS = [0xd9706a, 0xe8c85a, 0xf2efe2, 0xb07acc] as const;
const BARK = 0x4a3826;
const LEAVES = [0x4f8a3a, 0x5f9a45, 0x458034] as const;
const GATE_STONE = 0x8a8272;
const HEDGE_H = 2;
const BED_H = 0.25;
/** The meadow the garden lies in: wide enough to fill the top view from 42 m on a wide screen. */
const MEADOW_SIZE = 160;
const BLOOM_GAP = 0.65;
/** The mown verge round the outer hedge, and the ground's layers: each 3 cm over the one under it, so none shimmers. */
const VERGE = 3;
const LAYER = 0.03;

/** A slab of ground `w` by `d` about (x, z), its top `layer` layers from the walks' (0): -2 the meadow, -1 the verge, 1 the court. */
const ground = (w: number, d: number, color: number, layer: number, x = 0, z = 0): Part => part(box(w, 0.2, d), color, [x, layer * LAYER - 0.1, z]);

/**
 * The garden from above, drawn from story/garden's plan: a hedge maze on pale gravel walks, the hedges 2 m high and dark,
 * the beds low and in flower, a lawn court round the tree at its heart, two stone posts at the gate and a path out from
 * it, and a mown verge round it all in a wide meadow. Seen only from the wall's top, by day (ending 14).
 */
function gardenParts(): Part[] {
  const g = gardenPlan();
  const rnd = mulberry32(hashKey('garden'));
  // The court is the square inside the innermost hedge: as far from the centre as the nearest hedge's near face.
  const court = 2 * Math.min(...g.hedges.map((h) => Math.max(h.x0, -h.x1, h.z0, -h.z1)));
  const edge = g.size / 2, out = MEADOW_SIZE / 2 - edge;
  const parts: Part[] = [
    ground(MEADOW_SIZE, MEADOW_SIZE, MEADOW, -2),
    ground(g.size + 2 * VERGE, g.size + 2 * VERGE, LAWN, -1),
    ground(g.size, g.size, GRAVEL, 0),
    ground(court + 0.2, court + 0.2, LAWN, 1), // its edge let into the hedge's foot, not in the plane of its face
    ground(g.gate.x1 - g.gate.x0, out, GRAVEL, 0, (g.gate.x0 + g.gate.x1) / 2, edge + out / 2),
  ];
  for (const h of g.hedges) parts.push(part(box(h.x1 - h.x0, HEDGE_H, h.z1 - h.z0), HEDGE, [(h.x0 + h.x1) / 2, HEDGE_H / 2, (h.z0 + h.z1) / 2]));
  for (const b of g.beds) {
    const w = b.x1 - b.x0, d = b.z1 - b.z0;
    parts.push(part(box(w, BED_H, d), EARTH, [(b.x0 + b.x1) / 2, BED_H / 2, (b.z0 + b.z1) / 2]));
    const cols = Math.floor(w / BLOOM_GAP), rows = Math.floor(d / BLOOM_GAP);
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const x = b.x0 + ((i + 0.5) * w) / cols, z = b.z0 + ((j + 0.5) * d) / rows;
        parts.push(part(box(0.3, 0.14, 0.3), BLOOMS[Math.floor(rnd() * BLOOMS.length)], [x, BED_H + 0.07, z]));
      }
    }
  }
  // The gate's posts stand in the gap, against the hedge's two ends.
  const gz = (g.gate.z0 + g.gate.z1) / 2;
  for (const x of [g.gate.x0 + 0.2, g.gate.x1 - 0.2]) parts.push(part(box(0.4, HEDGE_H + 0.5, 1.2), GATE_STONE, [x, (HEDGE_H + 0.5) / 2, gz]));
  // The tree: a trunk, and a crown of four lumps that reaches the plan's radius.
  const r = g.tree.r;
  parts.push(part(new THREE.CylinderGeometry(0.35, 0.45, 3.2, 6), BARK, [g.tree.x, 1.6, g.tree.z]));
  parts.push(part(lump(r * 0.8, 1), LEAVES[0], [g.tree.x, 4.4, g.tree.z]));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    parts.push(part(lump(r * 0.55, 1), LEAVES[(i % 2) + 1], [g.tree.x + Math.cos(a) * r * 0.45, 3.7, g.tree.z + Math.sin(a) * r * 0.45]));
  }
  return parts;
}

// ---- the sap root ----

const SAP_ROOT = 0x5a4630;
const SAP_ROOT_DARK = 0x4a3826;
const SAP_BEAD = 0xffe6a0;
const SAP_GLOW: Glow = { size: 0.8, y: 0.42, color: 0xffe8b0, opacity: 0.5 };

/** A root arching out of the ground and back into it, 1.1 m across and 0.6 m high, weeping three pale beads of sap under its crown. */
function sapParts(): Part[] {
  const arch = (a: number): V3 => [-0.55 * Math.cos(a), 0.62 * Math.sin(a) - 0.04, 0.07 * Math.sin(2 * a)];
  const pts: V3[] = [];
  for (let i = 0; i <= 8; i++) pts.push(arch((i / 8) * Math.PI));
  const parts: Part[] = [
    { geo: tube(pts, 0.085, 0.045, 4), color: SAP_ROOT },
    { geo: tube([[-0.5, 0.1, 0.02], [-0.72, 0.05, 0.16], [-0.9, -0.03, 0.2]], 0.045, 0.02), color: SAP_ROOT_DARK },
    { geo: tube([[0.48, 0.12, -0.02], [0.6, 0.06, -0.2], [0.66, -0.03, -0.4]], 0.035, 0.015), color: SAP_ROOT_DARK },
  ];
  [[0.4, 0.045, 0.03], [0.52, 0.055, 0.06], [0.63, 0.04, 0.04]].forEach(([f, r, drop]) => {
    const [x, y, z] = arch(f * Math.PI);
    parts.push(part(lump(r), SAP_BEAD, [x, y - 0.07 - drop, z]));
  });
  return parts;
}

// ---- Kit's route up the wall (ending 14's climb, spec 10.3) ----

/** The chalk: the pale of the course's start line (render/runnerProps), and a duller rub of it round each hold. */
const CHALK = 0xe4ddc8;
const CHALK_RUB = 0xb9b2a0;
const SHELF_STONE = 0x6e685e;
/** A hold: a block jutting `out` from what it is on, in a rubbed patch of chalk that reads from the ground. */
const HOLD = { w: 0.34, h: 0.1, out: 0.14 } as const;
const RUB = { w: 0.5, h: 0.3, out: 0.03 } as const;
/**
 * The lit mark (NG-1), the one to reach for next: its hold and its rub larger, prouder and whiter than the rest, so two
 * marks near the look are never taken for each other. The rim's rub is as high as the coping's face lets it be, and wider.
 */
const CHALK_LIT = 0xfffdf2;
const HOLD_LIT = { w: 0.52, h: 0.14, out: 0.2 } as const;
const RUB_LIT = { w: 0.95, h: 0.62, out: 0.05 } as const;
const RUB_LIT_RIM = { w: 1.2, h: CAP_H - 0.06, out: 0.05 } as const;
/** A ledge: a stone shelf on the route's line, its top where you stand to rest. */
const SHELF = { w: 0.7, h: 0.14, out: 0.5 } as const;
/** Every part is let this far into the stone, so no face of it lies in the wall's plane (it would shimmer). */
const LET_IN = 0.05;
/** The coping overhangs the wall's face by this: the rim's hold is on the coping. */
const COPING_OUT = (CAP_W - CONFIG.WALL_T) / 2;

/** A box on the wall: `w` wide and `h` high about (x, y), from LET_IN behind `face` to `out` in front of it. */
const onFace = (w: number, h: number, out: number, color: number, x: number, y: number, face = 0): Part =>
  part(box(w, h, out + LET_IN), color, [x, y, face + (out - LET_IN) / 2]);

/**
 * Kit's route (story/climbRoute): a chalked hold at each mark and at the rim, and a shelf under each ledge's perch,
 * with mark `lit` the lit one (none when it is no mark's number). Its frame: the origin on the ground under the route's
 * line, at the wall's face, +z out into the yard (yaw 0 on the north wall). Two boxes a mark and two a ledge: 28
 * boxes, 336 triangles, in one draw that casts no shadow, whichever mark is lit.
 */
function routeParts(lit: number, raised = false): Part[] {
  const site = climbSite(), route = kitRoute(raised), marks = route.marks, parts: Part[] = [];
  marks.forEach((m, i) => {
    const rim = i === marks.length - 1, x = m.x - site.x;
    const y = rim ? route.rim - CAP_H / 2 : m.y, face = rim ? COPING_OUT : 0;
    const rub = i !== lit ? RUB : rim ? RUB_LIT_RIM : RUB_LIT, hold = i === lit ? HOLD_LIT : HOLD;
    parts.push(
      onFace(rub.w, rub.h, rub.out, i === lit ? CHALK : CHALK_RUB, x, y, face),
      onFace(hold.w, hold.h, hold.out, i === lit ? CHALK_LIT : CHALK, x, y, face),
    );
    if (!m.ledge) return;
    const top = perchOf(i, route).y;
    parts.push(
      onFace(SHELF.w, SHELF.h, SHELF.out, SHELF_STONE, 0, top - SHELF.h / 2),
      part(box(SHELF.w, 0.03, 0.03), CHALK, [0, top - 0.035, SHELF.out + 0.015]), // a chalk line along its lip
    );
  });
  return parts;
}

/** The deep props' looks, by state. None has a light; the burrow, the garden and the route cast no shadow. */
export const DEEP_LOOKS: Record<DeepKind, Record<string, Look>> = {
  burrow: { '*': { parts: burrowParts, shadow: false } },
  sleeper: { asleep: { parts: () => sleeperParts(false) }, stirring: { parts: () => sleeperParts(true) }, square: SLEEPER_SQUARE }, // square: beta stage 11's bin
  heart: {
    alive: { parts: () => heartParts('alive'), glow: HEART_GLOW },
    given: { parts: () => heartParts('given'), glow: HEART_GLOW_DIM },
    dead: { parts: () => heartParts('dead') },
  },
  house: {
    dark: { parts: () => houseParts('dark') },
    lit: { parts: () => houseParts('lit'), glow: WINDOW_GLOW },
    door: { parts: () => houseParts('door'), glow: WINDOW_GLOW },
  },
  garden: { '*': { parts: gardenParts, shadow: false } },
  sap: { weeping: { parts: sapParts, glow: SAP_GLOW } },
  // The route as Kit chalked it, and with each mark after the first lit in turn (`next1` to the rim's): the mesh is
  // the same one, its geometry changed for another as big, each built the first time it is shown.
  route: Object.fromEntries([
    ['chalked', { parts: () => routeParts(-1), shadow: false }],
    ...Array.from({ length: topOf(kitRoute()) }, (_, i): [string, Look] => [`next${i + 1}`, { parts: () => routeParts(i + 1), shadow: false }]),
    // Beta stage 05: the walls raised RAISE m by the ladder's first fix, and Kit's thirteen marks up them.
    ['raised', { parts: () => routeParts(-1, true), shadow: false }],
    ...Array.from({ length: topOf(kitRoute(true)) }, (_, i): [string, Look] => [`rnext${i + 1}`, { parts: () => routeParts(i + 1, true), shadow: false }]),
  ]),
  // Beta stage 05: a stack of logs, `n<items>`, each the first time it is shown; the dev's bench on a wall top.
  stack: Object.fromEntries(Array.from({ length: STACK.crash }, (_, i): [string, Look] => [`n${i + 1}`, { parts: () => stackParts(i + 1) }])),
  bench: { '*': { parts: benchParts } },
  ...LIFT_LOOKS, // beta stage 07: the axe, the case, the chain, and `_cut/`'s beds, sign, machines and followers (render/liftProps)
  ...ENDING_LOOKS, // beta stage 11: Keep Them Company's second sitter (render/endingLooks)
  ...LOOP_LOOKS, // beta 15d: the north gate's wheel (render/loopProps)
  ...NOTE_LOOKS, // beta 15e: the wall-top name note (render/wallNoteLook)
  ...PIECE_LOOKS, // S20: the set pieces (render/pieceLook)
};

// ---- beta stage 05: stacks and the bench ----

const LOG_BARK = 0x5b4430, LOG_END = 0xb08a5a;
/** A log: a squared length, one an item (STACK.item high), each turned a right angle from the one under it. */
const LOG = { len: 1.1, side: STACK.item * 0.92 } as const;

/** `n` logs, one on another, crosswise in turn: n * STACK.item high. One box a log. */
function stackParts(n: number): Part[] {
  const parts: Part[] = [];
  for (let i = 0; i < n; i++) {
    const across = i % 2 === 1, y = i * STACK.item + STACK.item / 2;
    parts.push(part(across ? box(LOG.side, LOG.side, LOG.len) : box(LOG.len, LOG.side, LOG.side), i % 5 === 0 ? LOG_END : LOG_BARK, [0, y, 0]));
  }
  return parts;
}

const BENCH_WOOD = 0x8a6a44;
/** The bench: a seat and a back for one, on two legs, inside the wall top's 0.6 m; built facing -z (the yaw turns it). */
function benchParts(): Part[] {
  return [
    part(box(0.5, 0.06, 0.4), BENCH_WOOD, [0, 0.42, 0]),
    part(box(0.5, 0.42, 0.05), BENCH_WOOD, [0, 0.66, 0.2]),
    part(box(0.06, 0.4, 0.36), BENCH_WOOD, [-0.21, 0.2, 0]),
    part(box(0.06, 0.4, 0.36), BENCH_WOOD, [0.21, 0.2, 0]),
  ];
}
