import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import {
  EDGE_COUNT, MID, N, YARD_CENTRE, anchorOf, cellCenter, cellIdx, edgeBetween, edgeCells, edgeCenter, edgeIsVertical, worldToCell,
} from '../../src/core/grid';
import { planThrough } from '../../src/core/layout';
import { DOOR_BLOCKS_ABOVE, gatePoseAt, lockChanges, lockPoseAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { BASE_PROPS, BASE_SOLIDS, BEDROLL_ANCHOR, SPAWN, TREES, footprint } from '../../src/core/baseLayout';
import { landmarkSpot } from '../../src/core/placements';
import { boundaryBox, edgeBox } from '../../src/core/wallBoxes';
import { liveBoxSource, propBoxes, resolveCircle, staticBoxSource, type BoxSource, type WallBox } from '../../src/game/collision';
import { newPlayer, stepPlayer, type PlayerState } from '../../src/game/player';

/** The core door's pose while the run has it shut (coreDoorPoseAt). */
const SHUT_POSE = 1;

const r = CONFIG.PLAYER.radius;
/** The cell `dx` east and `dy` south of the grid's middle cell, whose centre is the world origin. */
const at = (dx: number, dy: number) => cellIdx(MID + dx, MID + dy);
/** Metres from the origin to the outer face of the grid. */
const HALF = (N * CONFIG.CELL) / 2;

describe('collision', () => {
  test('edgeBox dims', () => {
    const e = edgeBetween(at(0, 0), at(1, 0));
    const b = edgeBox(e);
    expect(b.maxX - b.minX).toBeCloseTo(0.6);
    expect(b.maxZ - b.minZ).toBeCloseTo(4.6);
    expect(b.line).toBe('z');
    expect(b.moving).toBe(false);
    expect((b.minX + b.maxX) / 2).toBeCloseTo(2);
  });

  test('horizontal edges run along x', () => {
    const b = edgeBox(edgeBetween(at(0, 0), at(0, 1)));
    expect(b.line).toBe('x');
    expect(b.maxX - b.minX).toBeCloseTo(4.6);
    expect(b.maxZ - b.minZ).toBeCloseTo(0.6);
    expect((b.minZ + b.maxZ) / 2).toBeCloseTo(2);
  });

  test('boundaryBox sits on the outer face, half the grid out from the origin', () => {
    const w = boundaryBox(cellIdx(0, MID), 'W');
    expect(w.line).toBe('z');
    expect((w.minX + w.maxX) / 2).toBeCloseTo(-HALF);
    expect(w.maxZ - w.minZ).toBeCloseTo(4.6);
    const s = boundaryBox(cellIdx(MID, N - 1), 'S');
    expect(s.line).toBe('x');
    expect((s.minZ + s.maxZ) / 2).toBeCloseTo(HALF);
    const n = boundaryBox(cellIdx(MID, 0), 'N');
    expect((n.minZ + n.maxZ) / 2).toBeCloseTo(-HALF);
    const e = boundaryBox(cellIdx(N - 1, MID), 'E');
    expect((e.minX + e.maxX) / 2).toBeCloseTo(HALF);
  });

  test('static push-out to the face', () => {
    const b = edgeBox(edgeBetween(at(0, 0), at(1, 0)));
    const p = resolveCircle(1.5, 0, r, [b]);
    expect(p.x).toBeCloseTo(b.minX - r);
    expect(p.z).toBeCloseTo(0);
  });

  test('a circle that does not touch is left alone', () => {
    const b = edgeBox(edgeBetween(at(0, 0), at(1, 0)));
    expect(resolveCircle(0, 0, r, [b])).toEqual({ x: 0, z: 0 });
    // diagonal clear of the box corner
    const q = resolveCircle(b.minX - 0.3, b.maxZ + 0.3, r, [b]);
    expect(q.x).toBeCloseTo(b.minX - 0.3);
    expect(q.z).toBeCloseTo(b.maxZ + 0.3);
  });

  test('moving box pushes perpendicular, never along (Review Focus 2)', () => {
    const b = { ...edgeBox(edgeBetween(at(0, 0), at(1, 0))), moving: true };
    const p = resolveCircle(2, 2.1, r, [b]); // centre inside the box, near its end
    expect(p.z).toBeCloseTo(2.1);
    expect(p.x).toBeCloseTo(b.maxX + r);
  });

  test('moving box pushes to the side the centre is on', () => {
    const b = { ...edgeBox(edgeBetween(at(0, 0), at(1, 0))), moving: true };
    const p = resolveCircle(1.9, -1, r, [b]);
    expect(p.x).toBeCloseTo(b.minX - r);
    expect(p.z).toBeCloseTo(-1);
  });

  test('moving horizontal box pushes along z only', () => {
    const b = { ...edgeBox(edgeBetween(at(0, 0), at(0, -1))), moving: true };
    const p = resolveCircle(1.5, -2.05, r, [b]);
    expect(p.x).toBeCloseTo(1.5);
    expect(p.z).toBeCloseTo(b.minZ - r);
  });

  test('staticBoxSource returns set walls near the point and boundaries', () => {
    const walls = new Uint8Array(EDGE_COUNT);
    const near = edgeBetween(at(0, 0), at(1, 0));
    const far = edgeBetween(at(-10, -10), at(-9, -10));
    walls[near] = 1;
    walls[far] = 1;
    const src = staticBoxSource(walls);
    const boxes = src(0, 0);
    expect(boxes).toHaveLength(1);
    expect((boxes[0].minX + boxes[0].maxX) / 2).toBeCloseTo(edgeCenter(near).x);
    // corner window (cells 0..1 x 0..1): four boundary sides (N,W of 0,0; N of 1,0; W of 0,1), no duplicates
    expect(src(-HALF + 2, -HALF + 2)).toHaveLength(4);
    // outside the grid clamps to the nearest cell
    expect(src(-HALF - 200, -HALF - 200)).toHaveLength(4);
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
    walls[edgeBetween(at(-1, -1), at(-2, -1))] = 1;
    expect(staticBoxSource(walls)(0, 0)).toHaveLength(1);
  });
});

describe('solid props (ruling R7)', () => {
  const W = createWorld(7);
  /** Seeds 1..30, built once for the tests that sweep seeds (60 and 80 seeds at the 31-cell grid). */
  const WORLDS = Array.from({ length: 30 }, (_, i) => createWorld(i + 1));
  const DAY: TimePoint = { day: 1, phase: 'day', t: 10 };
  const walk = (p: PlayerState, seconds: number, boxes: BoxSource) => {
    for (let t = 0; t < seconds; t += 1 / 60) stepPlayer(p, { forward: 1, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false }, boxes, 1 / 60);
  };
  const touches = (p: { x: number; z: number }, b: WallBox) => {
    const dx = p.x - Math.min(Math.max(p.x, b.minX), b.maxX), dz = p.z - Math.min(Math.max(p.z, b.minZ), b.maxZ);
    return Math.hypot(dx, dz) < r - 1e-9;
  };

  test('every landmark, then everything solid in the base (its props, the shelter walls, each trunk), is a static box', () => {
    const props = propBoxes(W);
    expect(W.landmarks).toHaveLength(18);
    expect(props).toHaveLength(W.landmarks.length + BASE_SOLIDS.length);
    for (const b of props) expect(b.moving).toBe(false);
    W.landmarks.forEach((l, i) => {
      const b = props[i];
      expect(worldToCell((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2)).toBe(l.cell);
    });
    BASE_SOLIDS.forEach((s, i) => expect(props[W.landmarks.length + i]).toEqual({ ...s, line: 'x', moving: false }));
  });

  test('props are looked up by cell: a query anywhere in the base gets exactly the props within a cell of it', () => {
    const props = propBoxes(W);
    const g = CONFIG.CELL;
    const key = (b: WallBox) => [b.minX, b.maxX, b.minZ, b.maxZ].map((v) => v.toFixed(4)).join();
    const src = liveBoxSource(W, DAY, SHUT_POSE);
    const lm = cellCenter(W.landmarks[0].cell);
    const points: [number, number][] = [[lm.x + 0.3, lm.z - 1.7]];
    for (let x = -71; x <= 71; x += 1.7) for (let z = -71; z <= 71; z += 1.9) points.push([x, z]);
    let met = 0;
    const fixedSrc = staticBoxSource(W.fixed);
    for (const [x, z] of points) {
      const near = props.filter((b) => x >= b.minX - g && x <= b.maxX + g && z >= b.minZ - g && z <= b.maxZ + g);
      const fixed = new Set(fixedSrc(x, z).map(key));
      const live = src(x, z).filter((b) => !b.moving).map(key).filter((k) => !fixed.has(k));
      expect(live.sort()).toEqual(near.map(key).filter((k) => !fixed.has(k)).sort());
      if (near.length > 0) met++;
    }
    expect(met).toBeGreaterThan(points.length / 4); // the sweep did meet props, at a good share of its points
  });

  test('walking at a landmark stops at its footprint, from the cell centre', () => {
    // Seed 7, and the first world with a landmark standing in a corner.
    const corner = WORLDS.find((w) => w.landmarks.some((l) => landmarkSpot(w, l.cell).length === 2));
    expect(corner).toBeDefined();
    for (const w of [W, corner!]) {
      const props = propBoxes(w);
      w.landmarks.forEach(({ cell }, i) => {
        const p = newPlayer(cell);
        const b = props[i];
        p.yaw = Math.atan2((b.minX + b.maxX) / 2 - p.x, -((b.minZ + b.maxZ) / 2 - p.z));
        walk(p, 2, liveBoxSource(w, DAY, SHUT_POSE));
        expect(touches(p, b)).toBe(false);
        expect(Math.hypot((b.minX + b.maxX) / 2 - p.x, (b.minZ + b.maxZ) / 2 - p.z)).toBeGreaterThan(r);
      });
    }
  });

  test('a trunk stops the player at its square; aimed off its edge, they slide past', () => {
    // A tree with nothing else within 3 m of the 4 m run south of it.
    const t = TREES.find((a) => TREES.every((o) => o === a || Math.hypot(o.x - a.x, o.z - (a.z + 1.5)) > 3.5))!;
    expect(t).toBeDefined();
    const trunk = { minX: t.x - t.r, maxX: t.x + t.r, minZ: t.z - t.r, maxZ: t.z + t.r, line: 'x' as const, moving: false };
    const boxes = liveBoxSource(W, DAY, SHUT_POSE);
    const run = (x: number) => {
      const p = { ...newPlayer(YARD_CENTRE), x, z: t.z + 2, yaw: 0 }; // facing north, at the trunk
      for (let s = 0; s < 1.5; s += 1 / 60) {
        stepPlayer(p, { forward: 1, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false }, boxes, 1 / 60);
        expect(touches(p, trunk)).toBe(false);
      }
      return p;
    };
    expect(run(t.x).z).toBeCloseTo(trunk.maxZ + r, 2); // held at the trunk's face
    expect(run(trunk.minX - 0.3).z).toBeLessThan(trunk.minZ); // brushed by and walked on
  });

  test('walking from SPAWN at the campfire stops at its ring', () => {
    const c = BASE_PROPS.find((b) => b.kind === 'campfire')!, ring = footprint(c);
    const p = { ...newPlayer(YARD_CENTRE), x: SPAWN.x, z: SPAWN.z };
    p.yaw = Math.atan2(c.x - p.x, -(c.z - p.z));
    const fire = propBoxes(W).find((b) => b.minX === ring.minX && b.minZ === ring.minZ && b.maxX === ring.maxX)!;
    const boxes = liveBoxSource(W, DAY, SHUT_POSE);
    let closest = Infinity;
    for (let t = 0; t < 6; t += 1 / 60) {
      stepPlayer(p, { forward: 1, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false }, boxes, 1 / 60);
      expect(touches(p, fire)).toBe(false);
      closest = Math.min(closest, Math.hypot(c.x - p.x, c.z - p.z));
    }
    expect(closest).toBeLessThan(c.w / 2 * Math.SQRT2 + r + 0.3); // it did reach the ring
  });

  test('a prop keeps every cell centre and every page, hide spot and exit anchor clear, so E still reaches them', () => {
    for (const w of WORLDS) {
      const spots = [
        ...w.landmarks.map((l) => cellCenter(l.cell)),
        ...[...w.pages.filter((p) => !p.held), ...w.hideSpots, w.exit].map((f) => anchorOf(f.cell, f.side)),
        BEDROLL_ANCHOR,
        SPAWN,
      ];
      // One expect per world: the props are many (the base's trunks among them), the spots are thousands.
      const bad: string[] = [];
      for (const b of propBoxes(w)) for (const s of spots) if (touches(s, b)) bad.push(`seed ${w.seed} (${s.x}, ${s.z})`);
      expect(bad).toEqual([]);
    }
  });

  test('a prop is never closer than a player width to anything that moves (ruling R23)', () => {
    const gap = (a: WallBox, b: WallBox) => Math.hypot(
      Math.max(0, a.minX - b.maxX, b.minX - a.maxX), Math.max(0, a.minZ - b.maxZ, b.minZ - a.maxZ));
    const sweep = (bs: WallBox[]): WallBox => ({
      minX: Math.min(...bs.map((b) => b.minX)), maxX: Math.max(...bs.map((b) => b.maxX)),
      minZ: Math.min(...bs.map((b) => b.minZ)), maxZ: Math.max(...bs.map((b) => b.maxZ)), line: bs[0].line, moving: true,
    });
    for (const w of WORLDS) {
      const movers = [
        ...w.shiftWalls.map((sw) => sweep(sw.edges.map(edgeBox))),
        // A gate leaf slides in from inside the next wall along: grow the gate edge by a whole wall length each way.
        ...Object.values(w.base.gateEdges).map((e) => {
          const b = edgeBox(e), along = CONFIG.CELL + CONFIG.WALL_T;
          return b.line === 'x' ? { ...b, minX: b.minX - along, maxX: b.maxX + along } : { ...b, minZ: b.minZ - along, maxZ: b.maxZ + along };
        }),
        ...w.vaults.map((v) => edgeBox(v.door)),
        // A lock may rise across any border passage.
        ...w.passages.map((p) => edgeBox(p.edge)),
      ];
      const bad: string[] = [];
      for (const b of propBoxes(w)) for (const m of movers) if (gap(b, m) < 2 * r) bad.push(`seed ${w.seed} prop (${b.minX}, ${b.minZ})`);
      expect(bad).toEqual([]);
    }
  });
});

describe('locks', () => {
  const D = CONFIG.SHIFT_DURATION;
  const still = { forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false };
  /** Seed 7 planned through night 4: each night's rising locks, with the night that raises them. */
  const LW = createWorld(7);
  planThrough(LW, 4);
  const rising = [1, 2, 3, 4].flatMap((night) => lockChanges(LW, night).rising.map((edge) => ({ night, edge })));
  /** The lock's own box among the live boxes at its edge's centre, if it is there. */
  const lockBoxAt = (edge: number, tp: TimePoint) => {
    const c = edgeCenter(edge);
    return liveBoxSource(LW, tp, SHUT_POSE)(c.x, c.z)
      .filter((b) => b.moving && Math.hypot((b.minX + b.maxX) / 2 - c.x, (b.minZ + b.maxZ) / 2 - c.z) < 1e-9);
  };
  /** The first 60 Hz frame of `night` on which the lock on `edge` stands above DOOR_BLOCKS_ABOVE. */
  const firstBlocking = (night: number, edge: number): number => {
    for (let k = 0; k <= 60 * D; k++) if (lockPoseAt(LW, edge, { day: night, phase: 'night', t: k / 60 }) > DOOR_BLOCKS_ABOVE) return k;
    throw new Error(`lock ${edge} never rises on night ${night}`);
  };

  test("with gates held, the gate's boxes are gone and the leaves stand open at night", () => {
    const night: TimePoint = { day: 3, phase: 'night', t: D / 2 };
    const gates = Object.values(LW.base.gateEdges).map(edgeCenter);
    /** Moving boxes sitting on a gate's centre: its two half-leaves, shut. */
    const leaves = (src: BoxSource, c: { x: number; z: number }) => src(c.x, c.z).filter((b) => b.moving && Math.abs((b.minX + b.maxX) / 2 - c.x) < 1.2 && Math.abs((b.minZ + b.maxZ) / 2 - c.z) < 1.2);
    expect(gatePoseAt(night)).toBe(1);
    for (const c of gates) {
      expect(leaves(liveBoxSource(LW, night, SHUT_POSE), c).length).toBeGreaterThan(0); // shut, as ever
      expect(leaves(liveBoxSource(LW, night, SHUT_POSE, true), c)).toEqual([]);
      expect(leaves(liveBoxSource(LW, { day: 3, phase: 'dusk', t: CONFIG.DUSK }, SHUT_POSE, true), c)).toEqual([]);
    }
    // And a player stands in the gate itself in the dark without being pushed out of it.
    const c = gates[0];
    expect(resolveCircle(c.x, c.z, r, liveBoxSource(LW, night, SHUT_POSE, true)(c.x, c.z))).toEqual({ x: c.x, z: c.z });
  });

  test('a lock above DOOR_BLOCKS_ABOVE blocks its passage; below it the player walks through', () => {
    expect(rising.length).toBeGreaterThan(0);
    for (const { night, edge } of rising) {
      const seen = new Set<boolean>();
      for (let i = 0; i <= 100; i++) {
        const tp: TimePoint = { day: night, phase: 'night', t: (D * i) / 100 };
        const above = lockPoseAt(LW, edge, tp) > DOOR_BLOCKS_ABOVE;
        expect(lockBoxAt(edge, tp)).toEqual(above ? [{ ...edgeBox(edge), moving: true }] : []);
        seen.add(above);
      }
      expect(seen.size).toBe(2);
    }
    // Walking from one of its cells toward the other: through by day before its night, held back the day after.
    const clear = rising.find(({ edge }) => !LW.landmarks.some((l) => edgeCells(edge).includes(l.cell)))!;
    const [from, to] = edgeCells(clear.edge);
    const walk = (tp: TimePoint) => {
      const p = newPlayer(from), goal = cellCenter(to);
      p.yaw = Math.atan2(goal.x - p.x, -(goal.z - p.z));
      const boxes = liveBoxSource(LW, tp, SHUT_POSE);
      for (let k = 0; k < 60; k++) stepPlayer(p, { ...still, forward: 1 }, boxes, 1 / 60); // a cell's walk
      return worldToCell(p.x, p.z);
    };
    expect(walk({ day: clear.night, phase: 'day', t: 300 })).toBe(to);
    expect(walk({ day: clear.night + 1, phase: 'day', t: 300 })).toBe(from);
  });

  test('a lock rising where the player stands pushes them into one of its two cells, never along it (Review Focus 3)', () => {
    expect(new Set(rising.map(({ edge }) => edgeIsVertical(edge))).size).toBe(2); // walls along x and along z
    for (const { night, edge } of rising) {
      const c = edgeCenter(edge), k = firstBlocking(night, edge);
      const p = { ...newPlayer(edgeCells(edge)[0]), x: c.x, z: c.z };
      // The frame before, the lock is still low enough to stand on: nothing moves the player.
      stepPlayer(p, still, liveBoxSource(LW, { day: night, phase: 'night', t: (k - 1) / 60 }, SHUT_POSE), 1 / 60);
      expect(p).toMatchObject({ x: c.x, z: c.z });
      stepPlayer(p, still, liveBoxSource(LW, { day: night, phase: 'night', t: k / 60 }, SHUT_POSE), 1 / 60);
      const [along, off] = edgeIsVertical(edge) ? [p.z - c.z, p.x - c.x] : [p.x - c.x, p.z - c.z];
      expect(along).toBe(0);
      expect(Math.abs(off)).toBeGreaterThanOrEqual(CONFIG.WALL_T / 2 + r - 1e-9);
      expect(edgeCells(edge)).toContain(worldToCell(p.x, p.z));
    }
  });
});
