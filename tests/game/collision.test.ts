import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { EDGE_COUNT, cellIdx, edgeBetween, edgeCenter } from '../../src/core/grid';
import { boundaryBox, edgeBox, resolveCircle, staticBoxSource } from '../../src/game/collision';

const r = CONFIG.PLAYER.radius;

describe('collision', () => {
  test('edgeBox dims', () => {
    const e = edgeBetween(cellIdx(15, 15), cellIdx(16, 15));
    const b = edgeBox(e);
    expect(b.maxX - b.minX).toBeCloseTo(0.6);
    expect(b.maxZ - b.minZ).toBeCloseTo(4.6);
    expect(b.line).toBe('z');
    expect(b.moving).toBe(false);
    expect((b.minX + b.maxX) / 2).toBeCloseTo(2);
  });

  test('horizontal edges run along x', () => {
    const b = edgeBox(edgeBetween(cellIdx(15, 15), cellIdx(15, 16)));
    expect(b.line).toBe('x');
    expect(b.maxX - b.minX).toBeCloseTo(4.6);
    expect(b.maxZ - b.minZ).toBeCloseTo(0.6);
    expect((b.minZ + b.maxZ) / 2).toBeCloseTo(2);
  });

  test('boundaryBox sits on the outer face at +-62 m', () => {
    const w = boundaryBox(cellIdx(0, 15), 'W');
    expect(w.line).toBe('z');
    expect((w.minX + w.maxX) / 2).toBeCloseTo(-62);
    expect(w.maxZ - w.minZ).toBeCloseTo(4.6);
    const s = boundaryBox(cellIdx(15, 30), 'S');
    expect(s.line).toBe('x');
    expect((s.minZ + s.maxZ) / 2).toBeCloseTo(62);
    const n = boundaryBox(cellIdx(15, 0), 'N');
    expect((n.minZ + n.maxZ) / 2).toBeCloseTo(-62);
    const e = boundaryBox(cellIdx(30, 15), 'E');
    expect((e.minX + e.maxX) / 2).toBeCloseTo(62);
  });

  test('static push-out to the face', () => {
    const b = edgeBox(edgeBetween(cellIdx(15, 15), cellIdx(16, 15)));
    const p = resolveCircle(1.5, 0, r, [b]);
    expect(p.x).toBeCloseTo(b.minX - r);
    expect(p.z).toBeCloseTo(0);
  });

  test('a circle that does not touch is left alone', () => {
    const b = edgeBox(edgeBetween(cellIdx(15, 15), cellIdx(16, 15)));
    expect(resolveCircle(0, 0, r, [b])).toEqual({ x: 0, z: 0 });
    // diagonal clear of the box corner
    const q = resolveCircle(b.minX - 0.3, b.maxZ + 0.3, r, [b]);
    expect(q.x).toBeCloseTo(b.minX - 0.3);
    expect(q.z).toBeCloseTo(b.maxZ + 0.3);
  });

  test('moving box pushes perpendicular, never along (Review Focus 2)', () => {
    const b = { ...edgeBox(edgeBetween(cellIdx(15, 15), cellIdx(16, 15))), moving: true };
    const p = resolveCircle(2, 2.1, r, [b]); // centre inside the box, near its end
    expect(p.z).toBeCloseTo(2.1);
    expect(p.x).toBeCloseTo(b.maxX + r);
  });

  test('moving box pushes to the side the centre is on', () => {
    const b = { ...edgeBox(edgeBetween(cellIdx(15, 15), cellIdx(16, 15))), moving: true };
    const p = resolveCircle(1.9, -1, r, [b]);
    expect(p.x).toBeCloseTo(b.minX - r);
    expect(p.z).toBeCloseTo(-1);
  });

  test('moving horizontal box pushes along z only', () => {
    const b = { ...edgeBox(edgeBetween(cellIdx(15, 15), cellIdx(15, 14))), moving: true };
    const p = resolveCircle(1.5, -2.05, r, [b]);
    expect(p.x).toBeCloseTo(1.5);
    expect(p.z).toBeCloseTo(b.minZ - r);
  });

  test('staticBoxSource returns set walls near the point and boundaries', () => {
    const walls = new Uint8Array(EDGE_COUNT);
    const near = edgeBetween(cellIdx(15, 15), cellIdx(16, 15));
    const far = edgeBetween(cellIdx(5, 5), cellIdx(6, 5));
    walls[near] = 1;
    walls[far] = 1;
    const src = staticBoxSource(walls);
    const boxes = src(0, 0);
    expect(boxes).toHaveLength(1);
    expect((boxes[0].minX + boxes[0].maxX) / 2).toBeCloseTo(edgeCenter(near).x);
    // corner window (cells 0..1 x 0..1): four boundary sides (N,W of 0,0; N of 1,0; W of 0,1), no duplicates
    expect(src(-60, -60)).toHaveLength(4);
    // outside the grid clamps to the nearest cell
    expect(src(-500, -500)).toHaveLength(4);
  });

  test('staticBoxSource has no duplicate boxes in a fully walled window', () => {
    const walls = new Uint8Array(EDGE_COUNT).fill(1);
    const boxes = staticBoxSource(walls)(0, 0);
    // 3x3 cells: 12 internal edges + 12 outer-ring edges touching the window = 24
    expect(new Set(boxes).size).toBe(boxes.length);
    const keys = new Set(boxes.map((b) => `${b.line},${b.minX},${b.minZ}`));
    expect(keys.size).toBe(boxes.length);
    expect(boxes).toHaveLength(24);
  });

  test('staticBoxSource sees a wall on the window edge', () => {
    const walls = new Uint8Array(EDGE_COUNT);
    walls[edgeBetween(cellIdx(14, 14), cellIdx(13, 14))] = 1;
    expect(staticBoxSource(walls)(0, 0)).toHaveLength(1);
  });
});
