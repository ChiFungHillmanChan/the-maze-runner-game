import { SHELTER, SHELTER_WALL, frontOf, toWorld, type BaseProp } from '../core/baseLayout';
import type { PlacedItem } from '../core/keep';
import { ENDING_IDS, type EndingId } from './ids';

// Your room (beta spec §13, §17.13; beta stage 13): the shelter's shelves, where each keepsake has its own spot (the
// twenty, in the endings table's order, so a gap is an ending not found yet), what the look is on, and the room's 0.5 m
// grid for the things you put down in it. Where is all here: render/roomView draws it and game/roomSystem plays it. Pure.

/** The two shelf heights on each side wall (metres, the board's top), the board's depth and thickness. */
export const SHELF_HEIGHTS = [1.0, 1.45] as const;
export const SHELF_DEPTH = 0.24;
export const SHELF_THICK = 0.03;
/** Five keepsakes to a shelf, this far apart, the first this far out from the shelter's middle (its back is -d/2). */
export const SPOTS_PER_SHELF = 5;
export const SPOT_STEP = 0.6;
const FIRST_OUT = -0.9;
/** The shelter's walls' inner faces, from its middle along its front. */
const INNER = SHELTER.w / 2 - SHELTER_WALL;

/** A point in prop `p`'s own frame (toWorld's `along` and `out`) from the world's x and z. */
export function toLocal(p: BaseProp, x: number, z: number): { along: number; out: number } {
  switch (frontOf(p)) {
    case 'S': return { along: x - p.x, out: z - p.z };
    case 'N': return { along: p.x - x, out: p.z - z };
    case 'E': return { along: p.z - z, out: x - p.x };
    case 'W': return { along: z - p.z, out: p.x - x };
  }
}

/** The angle about the vertical (three's rotation.y) that turns a model's +z to face along (dx, dz). */
const facing = (dx: number, dz: number): number => Math.atan2(dx, dz);

/** One keepsake's spot: where it stands (its foot on the board) and the way it faces (into the room). */
export interface ShelfSpot {
  id: EndingId;
  x: number;
  y: number;
  z: number;
  /** rotation.y that turns a model's +z into the room. */
  ry: number;
}

/** One shelf board: its middle, its top's height, its length (along its local x) and its turn. */
export interface ShelfBoard {
  x: number;
  y: number;
  z: number;
  /** rotation.y that lays a box's local x along the wall. */
  ry: number;
  length: number;
}

/** The side (-1 the left wall seen from the front, 1 the right) and the height of shelf `s` (0..3). */
const shelfOf = (s: number): { side: -1 | 1; y: number } => ({ side: s < 2 ? -1 : 1, y: SHELF_HEIGHTS[s % 2] });

/** The direction into the room from side `side`'s wall, in the world. */
function inward(side: -1 | 1): { dx: number; dz: number } {
  const a = toWorld(SHELTER, 0, 0), b = toWorld(SHELTER, -side, 0);
  return { dx: b.x - a.x, dz: b.z - a.z };
}

/** The twenty spots, one per ending, in the endings table's order: five to a shelf, the two left shelves first. */
export const SHELF_SPOTS: readonly ShelfSpot[] = Object.freeze(ENDING_IDS.map((id, i): ShelfSpot => {
  const { side, y } = shelfOf(Math.floor(i / SPOTS_PER_SHELF));
  const at = toWorld(SHELTER, side * (INNER - SHELF_DEPTH / 2), FIRST_OUT + (i % SPOTS_PER_SHELF) * SPOT_STEP);
  const d = inward(side);
  return { id, x: at.x, y: y + SHELF_THICK, z: at.z, ry: facing(d.dx, d.dz) };
}));

/** The four boards the spots stand on. */
export const SHELF_BOARDS: readonly ShelfBoard[] = Object.freeze([0, 1, 2, 3].map((s): ShelfBoard => {
  const { side, y } = shelfOf(s);
  const mid = FIRST_OUT + ((SPOTS_PER_SHELF - 1) / 2) * SPOT_STEP;
  const at = toWorld(SHELTER, side * (INNER - SHELF_DEPTH / 2), mid);
  const a = toWorld(SHELTER, 0, 0), b = toWorld(SHELTER, 0, 1); // the wall runs along `out`
  return { x: at.x, y, z: at.z, ry: Math.atan2(-(b.z - a.z), b.x - a.x), length: SPOTS_PER_SHELF * SPOT_STEP };
}));

/** Keepsake `id`'s spot. */
export const spotOf = (id: EndingId): ShelfSpot => SHELF_SPOTS[ENDING_IDS.indexOf(id)];

/** Whether (x, z) is inside the shelter, between its three walls and its open front. */
export function inRoom(x: number, z: number): boolean {
  const l = toLocal(SHELTER, x, z);
  return Math.abs(l.along) <= INNER && l.out >= -SHELTER.d / 2 + SHELTER_WALL && l.out <= SHELTER.d / 2;
}

// ---- what the look is on ----

/** A keepsake is looked at within this angle of the look (radians), and from no further than this (metres, from the eye). */
export const LOOK_CONE = 0.3;
export const LOOK_REACH = 4.5;
/** A keepsake's middle, over its spot's foot. */
const KEEPSAKE_MID = 0.08;

/**
 * The keepsake on `shelf` the look is on: from `eye` along `yaw` (0 north, -z) and `pitch` (up positive), the one
 * nearest the look's line within LOOK_CONE, or null.
 */
export function lookedAt(eye: Readonly<{ x: number; y: number; z: number }>, yaw: number, pitch: number, shelf: readonly EndingId[]): EndingId | null {
  const fx = Math.sin(yaw) * Math.cos(pitch), fy = Math.sin(pitch), fz = -Math.cos(yaw) * Math.cos(pitch);
  let best: EndingId | null = null, bestAngle = LOOK_CONE;
  for (const id of shelf) {
    const s = spotOf(id);
    const dx = s.x - eye.x, dy = s.y + KEEPSAKE_MID - eye.y, dz = s.z - eye.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > LOOK_REACH || d < 1e-6) continue;
    const angle = Math.acos(Math.max(-1, Math.min(1, (dx * fx + dy * fy + dz * fz) / d)));
    if (angle < bestAngle) {
      best = id;
      bestAngle = angle;
    }
  }
  return best;
}

// ---- the room's grid ----

/** The room's grid step (§13: "furnishing on a 0.5 m grid"), and how far ahead of the player a thing is put down. */
export const ROOM_GRID = 0.5;
export const PUT_AHEAD = 0.9;
/** A thing put down keeps this far from the side walls' shelves and the front, and in front of the bedroll. */
const KEEP_IN = 0.25;
const BED_FRONT = -SHELTER.d / 2 + SHELTER_WALL + 0.1 + 0.8;

/** Grid cell (gx, gz) in the world: steps of ROOM_GRID from the shelter's middle. */
export const cellToWorld = (gx: number, gz: number): { x: number; z: number } => ({ x: SHELTER.x + gx * ROOM_GRID, z: SHELTER.z + gz * ROOM_GRID });

/** Whether a thing can stand in cell (gx, gz): inside the room, clear of the shelves, the bedroll and the front. */
export function cellFree(gx: number, gz: number, placed: readonly PlacedItem[]): boolean {
  const w = cellToWorld(gx, gz), l = toLocal(SHELTER, w.x, w.z);
  if (Math.abs(l.along) > INNER - SHELF_DEPTH - KEEP_IN) return false;
  if (l.out < BED_FRONT + KEEP_IN - 1e-9 || l.out > SHELTER.d / 2 - KEEP_IN) return false;
  return !placed.some((q) => q.gx === gx && q.gz === gz);
}

/** The quarter turn nearest `yaw`: 0 north, 1 east, 2 south, 3 west. */
export function quarterOf(yaw: number): PlacedItem['turn'] {
  return ((((Math.round(yaw / (Math.PI / 2)) % 4) + 4) % 4) as PlacedItem['turn']);
}

/** Where a thing carried would go down: the grid cell PUT_AHEAD ahead of (x, z) along `yaw`, turned to the look; null when that cell is not free. */
export function putCell(x: number, z: number, yaw: number, placed: readonly PlacedItem[]): { gx: number; gz: number; turn: PlacedItem['turn'] } | null {
  const gx = Math.round((x + Math.sin(yaw) * PUT_AHEAD - SHELTER.x) / ROOM_GRID);
  const gz = Math.round((z - Math.cos(yaw) * PUT_AHEAD - SHELTER.z) / ROOM_GRID);
  return cellFree(gx, gz, placed) ? { gx, gz, turn: quarterOf(yaw) } : null;
}
