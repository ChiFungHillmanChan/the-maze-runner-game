import { expect, test } from 'vitest';
import { SHELTER, SHELTER_WALL, shelterWalls } from '../../src/core/baseLayout';
import { ENDING_IDS } from '../../src/story/ids';
import {
  LOOK_CONE, ROOM_GRID, SHELF_BOARDS, SHELF_HEIGHTS, SHELF_SPOTS, SPOT_STEP, cellFree, cellToWorld, inRoom, lookedAt, putCell, quarterOf,
  spotOf, toLocal,
} from '../../src/story/room';

// Beta stage 13: your room's shelves (a spot for each of the twenty keepsakes), what the look is on, and the 0.5 m grid
// things are put down on (beta spec §13).

const INNER = SHELTER.w / 2 - SHELTER_WALL;

test('twenty spots, one per ending in the table\'s order, on four shelves along the two side walls, apart and inside', () => {
  expect(SHELF_SPOTS.map((s) => s.id)).toEqual([...ENDING_IDS]);
  for (const s of SHELF_SPOTS) {
    const l = toLocal(SHELTER, s.x, s.z);
    expect(Math.abs(l.along), s.id).toBeLessThan(INNER);
    expect(Math.abs(l.along), s.id).toBeGreaterThan(INNER - 0.25); // against a side wall
    expect(l.out, s.id).toBeGreaterThan(-SHELTER.d / 2 + SHELTER_WALL);
    expect(l.out, s.id).toBeLessThan(SHELTER.d / 2);
    expect(SHELF_HEIGHTS.some((h) => Math.abs(s.y - h) < 0.05), s.id).toBe(true);
    // Each faces into the room: its +z (rotation.y) points away from its wall.
    const into = { x: Math.sin(s.ry), z: Math.cos(s.ry) };
    const mid = toLocal(SHELTER, s.x + into.x, s.z + into.z);
    expect(Math.abs(mid.along), s.id).toBeLessThan(Math.abs(l.along));
  }
  for (let i = 0; i < 20; i++) for (let j = i + 1; j < 20; j++) {
    const a = SHELF_SPOTS[i], b = SHELF_SPOTS[j];
    expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), `${a.id}–${b.id}`).toBeGreaterThanOrEqual(SPOT_STEP * 0.75);
  }
  expect(spotOf('dc')).toBe(SHELF_SPOTS[19]);
  expect(SHELF_BOARDS).toHaveLength(4);
});

test('the shelves stand clear of the walls\' boxes and of the bedroll', () => {
  const walls = shelterWalls(SHELTER);
  for (const s of SHELF_SPOTS) for (const w of walls) {
    expect(s.x > w.minX && s.x < w.maxX && s.z > w.minZ && s.z < w.maxZ, s.id).toBe(false);
  }
});

test('inRoom: inside the three walls and the open front only', () => {
  expect(inRoom(SHELTER.x, SHELTER.z)).toBe(true);
  expect(inRoom(SHELTER.x + 5, SHELTER.z)).toBe(false);
  expect(inRoom(SHELTER.x, SHELTER.z + 2.5)).toBe(false);
  expect(inRoom(SHELTER.x, SHELTER.z - 2.5)).toBe(false);
});

test('lookedAt: the keepsake on the look\'s line within the cone, nearest the line; none on an empty shelf or looking away', () => {
  const s = spotOf('sunset');
  const eye = { x: SHELTER.x, y: 1.6, z: s.z };
  const toward = (t: { x: number; y: number; z: number }) => {
    const dx = t.x - eye.x, dy = t.y + 0.08 - eye.y, dz = t.z - eye.z;
    return { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
  };
  const look = toward(s);
  expect(lookedAt(eye, look.yaw, look.pitch, ['sunset', 'nowall', 'crash'])).toBe('sunset');
  expect(lookedAt(eye, look.yaw, look.pitch, [])).toBeNull();
  expect(lookedAt(eye, look.yaw + Math.PI, look.pitch, ['sunset'])).toBeNull();
  expect(lookedAt(eye, look.yaw + LOOK_CONE * 1.2, look.pitch, ['sunset'])).toBeNull();
  // The other shelf, at the same spot along the wall, is picked when looked at instead.
  const other = SHELF_SPOTS.find((q) => Math.abs(q.x - s.x) < 1e-9 && Math.abs(q.z - s.z) < 1e-9 && q.y !== s.y)!;
  const at = toward(other);
  expect(lookedAt(eye, at.yaw, at.pitch, ['sunset', other.id])).toBe(other.id);
  expect(lookedAt(eye, look.yaw, look.pitch, ['sunset', other.id])).toBe('sunset');
});

test('the grid: cells 0.5 m apart from the shelter\'s middle, free inside the room only, clear of the shelves, the bed and what is there', () => {
  expect(cellToWorld(2, -1)).toEqual({ x: SHELTER.x + 2 * ROOM_GRID, z: SHELTER.z - ROOM_GRID });
  expect(cellFree(0, 0, [])).toBe(true);
  expect(cellFree(0, 0, [{ item: 'log', gx: 0, gz: 0, turn: 0 }])).toBe(false);
  expect(cellFree(4, 0, [])).toBe(false); // in the side wall's shelves
  expect(cellFree(0, 3, [])).toBe(false); // the bedroll, by the back wall (+z: the shelter faces north)
  expect(cellFree(0, -6, [])).toBe(false); // outside
});

test('putCell: the cell ahead of the player, turned to the look; none where it is not free', () => {
  // Facing out of the shelter (north, -z) from its middle: the cell 0.9 m ahead, rounded to the grid.
  expect(putCell(SHELTER.x, SHELTER.z, 0, [])).toEqual({ gx: 0, gz: -2, turn: 0 });
  expect(putCell(SHELTER.x, SHELTER.z, Math.PI / 2, [])).toEqual({ gx: 2, gz: 0, turn: 1 });
  expect(putCell(SHELTER.x, SHELTER.z, 0, [{ item: 'log', gx: 0, gz: -2, turn: 0 }])).toBeNull();
  expect(putCell(SHELTER.x, SHELTER.z, Math.PI, [])).toBeNull(); // toward the bedroll
  expect([quarterOf(0), quarterOf(Math.PI / 2), quarterOf(Math.PI), quarterOf(-Math.PI / 2), quarterOf(0.7)]).toEqual([0, 1, 2, 3, 0]);
});
