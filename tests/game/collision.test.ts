import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { EDGE_COUNT, anchorOf, cellCenter, cellIdx, edgeBetween, edgeCenter, worldToCell } from '../../src/core/grid';
import { SECTORS } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import { BEDROLL_ANCHOR, CAMPFIRE, YARD_CRATES } from '../../src/core/placements';
import { boundaryBox, edgeBox } from '../../src/core/wallBoxes';
import { liveBoxSource, propBoxes, resolveCircle, staticBoxSource, type BoxSource, type WallBox } from '../../src/game/collision';
import { newPlayer, stepPlayer, type PlayerState } from '../../src/game/player';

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

describe('solid props (ruling R7)', () => {
  const W = createWorld(7);
  const DAY: TimePoint = { day: 1, phase: 'day', t: 10 };
  const walk = (p: PlayerState, seconds: number, boxes: BoxSource) => {
    for (let t = 0; t < seconds; t += 1 / 60) stepPlayer(p, { forward: 1, strafe: 0, sprint: false, lookDX: 0, lookDY: 0 }, boxes, 1 / 60);
  };
  const touches = (p: { x: number; z: number }, b: WallBox) => {
    const dx = p.x - Math.min(Math.max(p.x, b.minX), b.maxX), dz = p.z - Math.min(Math.max(p.z, b.minZ), b.maxZ);
    return Math.hypot(dx, dz) < r - 1e-9;
  };

  test('every landmark, the campfire and each crate is a static box', () => {
    const props = propBoxes(W);
    expect(props).toHaveLength(SECTORS.length + 1 + YARD_CRATES.length);
    for (const b of props) expect(b.moving).toBe(false);
    SECTORS.forEach((s, i) => {
      const b = props[i];
      expect(worldToCell((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2)).toBe(W.landmarks[s.id]);
    });
  });

  test('walking at a landmark stops at its footprint, from the cell centre', () => {
    for (const seed of [7, 1]) { // seed 1 has a landmark standing in a corner
      const w = createWorld(seed);
      const props = propBoxes(w);
      w.landmarks.forEach((cell, i) => {
        const p = newPlayer(cell);
        const b = props[i];
        p.yaw = Math.atan2((b.minX + b.maxX) / 2 - p.x, -((b.minZ + b.maxZ) / 2 - p.z));
        walk(p, 2, liveBoxSource(w, DAY));
        expect(touches(p, b)).toBe(false);
        expect(Math.hypot((b.minX + b.maxX) / 2 - p.x, (b.minZ + b.maxZ) / 2 - p.z)).toBeGreaterThan(r);
      });
    }
  });

  test('walking from the bedroll at the campfire stops at its ring, then slides past', () => {
    const p = { ...newPlayer(cellIdx(15, 15)), x: BEDROLL_ANCHOR.x, z: BEDROLL_ANCHOR.z };
    p.yaw = Math.atan2(CAMPFIRE.x - p.x, -(CAMPFIRE.z - p.z));
    const fire = propBoxes(W)[SECTORS.length], boxes = liveBoxSource(W, DAY);
    let closest = Infinity;
    for (let t = 0; t < 3; t += 1 / 60) {
      stepPlayer(p, { forward: 1, strafe: 0, sprint: false, lookDX: 0, lookDY: 0 }, boxes, 1 / 60);
      expect(touches(p, fire)).toBe(false);
      closest = Math.min(closest, Math.hypot(CAMPFIRE.x - p.x, CAMPFIRE.z - p.z));
    }
    expect(closest).toBeLessThan(CAMPFIRE.half + r + 0.3); // it did reach the ring
  });

  test('a prop keeps every cell centre and every page, hide spot and exit anchor clear, so E still reaches them', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const w = createWorld(seed);
      const spots = [
        ...w.landmarks.map((c) => cellCenter(c)),
        ...[...w.pages, ...w.hideSpots, w.exit].map((f) => anchorOf(f.cell, f.side)),
        BEDROLL_ANCHOR,
      ];
      for (const b of propBoxes(w)) for (const s of spots) expect(touches(s, b)).toBe(false);
    }
  });

  test('a prop is never closer than a player width to anything that moves (ruling R23)', () => {
    const gap = (a: WallBox, b: WallBox) => Math.hypot(
      Math.max(0, a.minX - b.maxX, b.minX - a.maxX), Math.max(0, a.minZ - b.maxZ, b.minZ - a.maxZ));
    const sweep = (bs: WallBox[]): WallBox => ({
      minX: Math.min(...bs.map((b) => b.minX)), maxX: Math.max(...bs.map((b) => b.maxX)),
      minZ: Math.min(...bs.map((b) => b.minZ)), maxZ: Math.max(...bs.map((b) => b.maxZ)), line: bs[0].line, moving: true,
    });
    for (let seed = 1; seed <= 80; seed++) {
      const w = createWorld(seed);
      const movers = [
        ...w.shiftWalls.map((sw) => sweep(sw.edges.map(edgeBox))),
        // A gate leaf slides in from inside the next wall along: grow the gate edge by a whole wall length each way.
        ...Object.values(w.base.gateEdges).map((e) => {
          const b = edgeBox(e), along = CONFIG.CELL + CONFIG.WALL_T;
          return b.line === 'x' ? { ...b, minX: b.minX - along, maxX: b.maxX + along } : { ...b, minZ: b.minZ - along, maxZ: b.maxZ + along };
        }),
        ...w.vaults.map((v) => edgeBox(v.door)),
      ];
      for (const b of propBoxes(w)) for (const m of movers) expect(gap(b, m)).toBeGreaterThanOrEqual(2 * r);
    }
  });
});
