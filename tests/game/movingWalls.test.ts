import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { DIRS, N, cellCenter, edgeCells, edgeCenter, edgeIsVertical, neighbor, worldToCell } from '../../src/core/grid';
import { planThrough } from '../../src/core/layout';
import { DOOR_BLOCKS_ABOVE, gatePoseAt, locksAt, shiftPoseAt, vaultDoorPoseAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { gateLeafCenter, shiftWallCenter } from '../../src/core/wallBoxes';
import { liveBoxSource, propBoxes, resolveCircle, staticBoxSource, type WallBox } from '../../src/game/collision';
import { awareIn } from '../../src/render/gfx/aware';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';
import { WallDust, applyPoses, buildMazeMeshes } from '../../src/render/maze';
import { makeTextures } from '../../src/render/textures';
import { HIGH, LOW } from '../render/drawCost';

/** The core door's pose while the run has it shut (coreDoorPoseAt). */
const SHUT_POSE = 1;

const inside = (p: { x: number; z: number }, b: WallBox) => p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ;
const centreOf = (b: WallBox) => ({ x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 });

test('gate close sequence never leaves the player inside a wall (Review Focus 2)', () => {
  const w = createWorld(7); const g = w.base.gateEdges.N; const c = edgeCenter(g);
  let pos = { x: c.x + 0.05, z: c.z };
  for (let t = 45; t <= 60; t += 0.5) {
    const boxes = liveBoxSource(w, { day: 1, phase: 'dusk', t }, SHUT_POSE)(pos.x, pos.z);
    pos = resolveCircle(pos.x, pos.z, CONFIG.PLAYER.radius, boxes);
  }
  const final = liveBoxSource(w, { day: 1, phase: 'night', t: 0 }, SHUT_POSE)(pos.x, pos.z);
  for (const b of final) expect(pos.x > b.minX && pos.x < b.maxX && pos.z > b.minZ && pos.z < b.maxZ).toBe(false);
  expect(worldToCell(pos.x, pos.z)).not.toBe(-1);
});

test('vault door blocks only above 0.1', () => {
  const w = createWorld(7); const v = w.vaults[0]; const dc = edgeCenter(v.door);
  const has = (tp: TimePoint) => liveBoxSource(w, tp, SHUT_POSE)(dc.x, dc.z).some(b => Math.abs((b.minX + b.maxX) / 2 - dc.x) < 0.01 && Math.abs((b.minZ + b.maxZ) / 2 - dc.z) < 0.01);
  expect(has({ day: 2, phase: 'night', t: 100 })).toBe(false); expect(has({ day: 2, phase: 'day', t: 0 })).toBe(true);
});

test('the core door blocks until its pose is down to DOOR_BLOCKS_ABOVE, by day or night', () => {
  const w = createWorld(7); const dc = edgeCenter(w.base.sealed.door);
  const has = (tp: TimePoint, pose: number) => liveBoxSource(w, tp, pose)(dc.x, dc.z)
    .some(b => Math.abs((b.minX + b.maxX) / 2 - dc.x) < 0.01 && Math.abs((b.minZ + b.maxZ) / 2 - dc.z) < 0.01);
  for (const tp of [{ day: 1, phase: 'day', t: 0 }, { day: 3, phase: 'night', t: 100 }] as TimePoint[]) {
    expect(has(tp, 1)).toBe(true);
    expect(has(tp, DOOR_BLOCKS_ABOVE + 0.01)).toBe(true);
    expect(has(tp, DOOR_BLOCKS_ABOVE)).toBe(false);
    expect(has(tp, 0)).toBe(false);
    // M1, in metres: the door's top stands pose * WALL_H up. It blocks until that is down to a metre.
    expect(has(tp, 3 / CONFIG.WALL_H)).toBe(true);
    expect(has(tp, 1.1 / CONFIG.WALL_H)).toBe(true);
    expect(has(tp, 0.9 / CONFIG.WALL_H)).toBe(false);
  }
});

const W = createWorld(7);
planThrough(W, 7); // a week of waves, so the sweeps below see every zone's walls move
const R = CONFIG.PLAYER.radius;

/** The first wave that moved a shift wall, and that wall. */
function firstSlide() {
  const k = W.shiftedSectors.findIndex((s) => s.length > 0);
  const sw = W.shiftWalls.find((s) => W.states[k][s.id] !== W.states[k - 1][s.id])!;
  const night = Math.floor((k - 1) / 3) + 1;
  const t0 = CONFIG.WAVE_TIMES[(k - 1) % 3];
  return { k, sw, night, t0, to: sw.edges[W.states[k][sw.id]] };
}

/**
 * Stands the player in a closing wall's path and steps time like the game does, resolving against the live
 * boxes each step. Returns where the player ends up; fails if they are ever left inside a box.
 */
function standInPath(start: { x: number; z: number }, tps: TimePoint[]): { x: number; z: number } {
  let pos = start;
  for (const tp of tps) {
    const boxes = liveBoxSource(W, tp, SHUT_POSE)(pos.x, pos.z);
    pos = resolveCircle(pos.x, pos.z, R, boxes);
    for (const b of liveBoxSource(W, tp, SHUT_POSE)(pos.x, pos.z)) expect(inside(pos, b)).toBe(false);
  }
  return pos;
}

describe('liveBoxSource', () => {
  test('keeps the fixed walls, the boundary and the nearby props as static boxes', () => {
    const fixed = staticBoxSource(W.fixed);
    const props = propBoxes(W);
    const key = (b: WallBox) => `${b.line},${b.minX.toFixed(3)},${b.minZ.toFixed(3)}`;
    // The base centre (the hatch rim), the grid's north-west corner (the boundary), a landmark and a hide spot.
    const corner = -(N * CONFIG.CELL) / 2 + 2;
    const lm = cellCenter(W.landmarks[0].cell), hide = cellCenter(W.hideSpots[0].cell);
    for (const [x, z] of [[0, 0], [corner, corner], [lm.x + 1, lm.z - 0.5], [hide.x - 0.7, hide.z + 1.2]]) {
      const live = liveBoxSource(W, { day: 3, phase: 'day', t: 10 }, SHUT_POSE)(x, z);
      const near = props.filter((b) => x >= b.minX - 4 && x <= b.maxX + 4 && z >= b.minZ - 4 && z <= b.maxZ + 4);
      expect(live.filter((b) => !b.moving).map(key).sort()).toEqual([...fixed(x, z), ...near].map(key).sort());
    }
    expect(liveBoxSource(W, { day: 1, phase: 'day', t: 0 }, SHUT_POSE)(0, 0).filter((b) => props.some((p) => key(p) === key(b)))).not.toEqual([]);
  });

  test('every moving piece in the maze is in the walls at each corner of its box', () => {
    const { night, t0 } = firstSlide();
    const tp: TimePoint = { day: night, phase: 'night', t: t0 + 4 }; // some walls mid-slide, the gates and vault doors shut
    const src = liveBoxSource(W, tp, SHUT_POSE);
    const pose = shiftPoseAt(W, tp);
    const centres = [
      ...W.shiftWalls.map((sw) => shiftWallCenter(sw, pose[sw.id])),
      ...DIRS.flatMap((d) => ([-1, 1] as const).map((s) => gateLeafCenter(W.base.gateEdges[d], s, gatePoseAt(tp)))),
      ...W.vaults.map((v) => edgeCenter(v.door)),
    ];
    const key = (b: WallBox) => [b.minX, b.maxX, b.minZ, b.maxZ].map((v) => v.toFixed(4)).join();
    for (const c of centres) {
      const own = src(c.x, c.z).filter((b) => b.moving && Math.hypot(centreOf(b).x - c.x, centreOf(b).z - c.z) < 1e-6);
      expect(own).toHaveLength(1);
      const b = own[0];
      for (const [x, z] of [[b.minX, b.minZ], [b.minX, b.maxZ], [b.maxX, b.minZ], [b.maxX, b.maxZ]]) {
        expect(src(x, z).filter((o) => o.moving).map(key)).toContain(key(b));
      }
    }
  });

  test('a parked shift wall is a moving box on its current edge', () => {
    const sw = W.shiftWalls[0];
    const c = edgeCenter(sw.edges[0]);
    const boxes = liveBoxSource(W, { day: 1, phase: 'day', t: 0 }, SHUT_POSE)(c.x, c.z);
    const own = boxes.filter((b) => b.moving && Math.hypot(centreOf(b).x - c.x, centreOf(b).z - c.z) < 1e-6);
    expect(own).toHaveLength(1);
    expect(own[0].line).toBe(edgeIsVertical(sw.edges[0]) ? 'z' : 'x');
  });

  test('a sliding shift wall box follows its pose', () => {
    const { sw, night, t0 } = firstSlide();
    const tp: TimePoint = { day: night, phase: 'night', t: t0 + 3 };
    const pose = shiftPoseAt(W, tp)[sw.id];
    expect(pose).toBeGreaterThan(0);
    expect(pose).toBeLessThan(1);
    const c = shiftWallCenter(sw, pose);
    const boxes = liveBoxSource(W, tp, SHUT_POSE)(c.x, c.z);
    expect(boxes.some((b) => b.moving && Math.hypot(centreOf(b).x - c.x, centreOf(b).z - c.z) < 1e-6)).toBe(true);
  });

  test('gate leaves leave the gap open by day and fill it at night, as moving boxes', () => {
    for (const d of DIRS) {
      const g = W.base.gateEdges[d];
      const c = edgeCenter(g);
      expect(resolveCircle(c.x, c.z, R, liveBoxSource(W, { day: 1, phase: 'day', t: 100 }, SHUT_POSE)(c.x, c.z))).toEqual(c);
      const night = liveBoxSource(W, { day: 1, phase: 'night', t: 0 }, SHUT_POSE)(c.x, c.z);
      const leaves = night.filter((b) => b.moving && ([-1, 1] as const).some((s) => {
        const lc = gateLeafCenter(g, s, 1);
        return Math.hypot(centreOf(b).x - lc.x, centreOf(b).z - lc.z) < 1e-6;
      }));
      expect(leaves).toHaveLength(2);
      const span = leaves.map((b) => (edgeIsVertical(g) ? [b.minZ, b.maxZ] : [b.minX, b.maxX])).flat();
      const half = (CONFIG.CELL + CONFIG.WALL_T) / 2;
      const along = edgeIsVertical(g) ? c.z : c.x;
      expect(Math.min(...span)).toBeCloseTo(along - half);
      expect(Math.max(...span)).toBeCloseTo(along + half);
    }
  });

  test('a vault door box runs along its door edge', () => {
    const v = W.vaults[1];
    const dc = edgeCenter(v.door);
    const door = liveBoxSource(W, { day: 1, phase: 'day', t: 0 }, SHUT_POSE)(dc.x, dc.z)
      .find((b) => Math.hypot(centreOf(b).x - dc.x, centreOf(b).z - dc.z) < 1e-6)!;
    expect(door.moving).toBe(true);
    expect(door.line).toBe(edgeIsVertical(v.door) ? 'z' : 'x');
  });

  test('a shift wall sliding over the player pushes them into a cell beside its edge (Review Focus 2)', () => {
    const { sw, night, t0, to } = firstSlide();
    const c = edgeCenter(to);
    const off = edgeIsVertical(to) ? { x: 0.05, z: 0 } : { x: 0, z: 0.05 };
    const tps: TimePoint[] = [];
    for (let t = Math.max(0, t0 - 0.5); t <= t0 + CONFIG.SHIFT_DURATION + 0.5; t += 0.1) tps.push({ day: night, phase: 'night', t });
    const end = standInPath({ x: c.x + off.x, z: c.z + off.z }, tps);
    expect(edgeCells(to)).toContain(worldToCell(end.x, end.z));
    expect(shiftPoseAt(W, tps[tps.length - 1])[sw.id]).toBe(W.states[firstSlide().k][sw.id]);
  });

  test('a vault door closing on the player pushes them into the vault or the corridor (Review Focus 2)', () => {
    const v = W.vaults[0];
    const night = v.period; // its first night open
    const dc = edgeCenter(v.door);
    const off = edgeIsVertical(v.door) ? { x: -0.05, z: 0.3 } : { x: 0.3, z: -0.05 };
    const tps: TimePoint[] = [];
    for (let t = 133; t <= 140; t += 0.1) tps.push({ day: night, phase: 'night', t });
    expect(vaultDoorPoseAt(v, tps[0])).toBe(0);
    const end = standInPath({ x: dc.x + off.x, z: dc.z + off.z }, tps);
    expect(edgeCells(v.door)).toContain(worldToCell(end.x, end.z));
  });
});

describe('closing walls next to props (ruling R23)', () => {
  /** How deep a player circle at p sinks into b. */
  const depth = (p: { x: number; z: number }, b: WallBox) => {
    const dx = p.x - Math.min(Math.max(p.x, b.minX), b.maxX), dz = p.z - Math.min(Math.max(p.z, b.minZ), b.maxZ);
    return Math.max(0, R - Math.hypot(dx, dz));
  };
  const props = propBoxes(W);
  /**
   * Every way a wall piece moves in the run: each shift wall sliding each way (its first wave doing so), each gate
   * sweep, each vault door opening and closing. With the cells beside the piece.
   */
  function motions(): { label: string; tps: TimePoint[]; cells: number[] }[] {
    const span = (day: number, phase: TimePoint['phase'], t0: number, t1: number): TimePoint[] => {
      const out: TimePoint[] = [];
      for (let t = t0; t <= t1 + 1e-9; t += 0.1) out.push({ day, phase, t });
      return out;
    };
    const out: { label: string; tps: TimePoint[]; cells: number[] }[] = [];
    const seen = new Set<string>();
    for (let k = 1; k < W.states.length; k++) {
      const night = Math.floor((k - 1) / 3) + 1, t0 = CONFIG.WAVE_TIMES[(k - 1) % 3];
      for (const sw of W.shiftWalls) {
        const to = W.states[k][sw.id];
        if (to === W.states[k - 1][sw.id] || seen.has(`${sw.id}:${to}`)) continue;
        seen.add(`${sw.id}:${to}`);
        out.push({ label: `wave ${k} wall ${sw.id}`, tps: span(night, 'night', Math.max(0, t0 - 0.1), t0 + CONFIG.SHIFT_DURATION + 0.1), cells: sw.edges.flatMap(edgeCells) });
      }
    }
    const gates = Object.values(W.base.gateEdges).flatMap(edgeCells);
    out.push({ label: 'gates close', tps: span(1, 'dusk', 44.9, 60), cells: gates });
    out.push({ label: 'gates open', tps: span(1, 'dawn', 0, 15), cells: gates });
    W.vaults.forEach((v, i) => {
      const night = v.period; // its first night open
      out.push({ label: `vault ${i} opens`, tps: span(night, 'night', 74.9, 78.2), cells: edgeCells(v.door) });
      out.push({ label: `vault ${i} closes`, tps: span(night, 'night', 134.9, 138.2), cells: edgeCells(v.door) });
    });
    return out;
  }

  test('a wall closing beside a prop never pins the player against it or leaves them in a wall (seed 7 fuzz)', () => {
    const propCells = props.map((b) => worldToCell((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2));
    /** A cell and its four neighbours. */
    const around = (c: number) => [c, ...DIRS.map((d) => neighbor(c, d)).filter((n) => n >= 0)];
    let runs = 0;
    for (const m of motions()) {
      // Start points every 0.2 m within 1.6 m of each prop whose cell the piece borders or comes next to.
      const starts: { x: number; z: number }[] = [];
      props.forEach((b, i) => {
        if (!around(propCells[i]).some((c) => m.cells.includes(c))) return;
        for (let x = b.minX - 1.6; x <= b.maxX + 1.6; x += 0.2) for (let z = b.minZ - 1.6; z <= b.maxZ + 1.6; z += 0.2) starts.push({ x, z });
      });
      if (starts.length === 0) continue;
      // Standing still, the player is resolved against the live boxes every step, as the game does.
      const first = liveBoxSource(W, m.tps[0], SHUT_POSE);
      let pos = starts.map((p) => resolveCircle(p.x, p.z, R, first(p.x, p.z)));
      for (const tp of m.tps) {
        const src = liveBoxSource(W, tp, SHUT_POSE);
        pos = pos.map((p, i) => {
          const q = resolveCircle(p.x, p.z, R, src(p.x, p.z));
          // Without props the player always ends flush against what pushed them; a prop must not change that.
          for (const b of src(q.x, q.z)) {
            const d = depth(q, b);
            if (d > 1e-6) throw new Error(`${m.label} t ${tp.t.toFixed(2)}: start ${JSON.stringify(starts[i])} pinned ${d.toFixed(3)} m into a ${props.includes(b) ? 'prop' : 'wall'}`);
          }
          return q;
        });
      }
      runs++;
    }
    expect(runs).toBeGreaterThan(0);
    // The limit is for a hang, not a speed: the fuzz is a fixed amount of work that takes 7 s on a desk machine and
    // 17 to 28 s on the check's runner as its load goes, so 30 s cut it off on a slow one.
  }, 120_000);
});

describe('applyPoses', () => {
  const m = buildMazeMeshes(W, makeTextures());

  test('shift walls sit at lerp(edgeCenter(edges[0]), edgeCenter(edges[1]), pose)', () => {
    const { night, t0 } = firstSlide();
    const tp: TimePoint = { day: night, phase: 'night', t: t0 + 4 };
    applyPoses(m, W, tp, SHUT_POSE);
    const pose = shiftPoseAt(W, tp);
    const mat = new THREE.Matrix4(), p = new THREE.Vector3();
    W.shiftWalls.forEach((sw, i) => {
      const a = edgeCenter(sw.edges[0]), b = edgeCenter(sw.edges[1]);
      const { chunk, index } = m.shift.at[i];
      m.shift.meshes[chunk].getMatrixAt(index, mat);
      p.setFromMatrixPosition(mat);
      expect(p.x).toBeCloseTo(a.x + (b.x - a.x) * pose[i]);
      expect(p.z).toBeCloseTo(a.z + (b.z - a.z) * pose[i]);
      expect(m.pieces.shift[i].x).toBe(a.x + (b.x - a.x) * pose[i]);
      expect(m.pieces.shift[i].z).toBe(a.z + (b.z - a.z) * pose[i]);
    });
  });

  test('gate half-leaves slide from inside the Yard wall into the gap', () => {
    for (const t of [40, 50, 55, 60]) {
      const tp: TimePoint = { day: 1, phase: 'dusk', t };
      applyPoses(m, W, tp, SHUT_POSE);
      DIRS.forEach((d, i) => {
        ([-1, 1] as const).forEach((side, j) => {
          const want = gateLeafCenter(W.base.gateEdges[d], side, gatePoseAt(tp));
          expect(m.gateLeaves[i * 2 + j].position.x).toBeCloseTo(want.x);
          expect(m.gateLeaves[i * 2 + j].position.z).toBeCloseTo(want.z);
        });
      });
    }
  });

  test('vault doors rise from the floor: height = pose * WALL_H', () => {
    const v = W.vaults[0];
    const night = v.period; // its first night open
    for (const t of [70, 75.75, 76.5, 77.25, 80]) {
      const tp: TimePoint = { day: night, phase: 'night', t };
      applyPoses(m, W, tp, SHUT_POSE);
      const pose = vaultDoorPoseAt(v, tp);
      const door = m.vaultDoors[0];
      if (pose === 0) {
        expect(door.visible).toBe(false);
        continue;
      }
      expect(door.visible).toBe(true);
      const box = new THREE.Box3().setFromObject(door);
      expect(box.max.y).toBeCloseTo(pose * CONFIG.WALL_H);
    }
  });

  test('the core door sinks into the floor as its pose falls, and is moving while it does', () => {
    const tp: TimePoint = { day: 1, phase: 'day', t: 100 };
    const door = m.coreDoor;
    applyPoses(m, W, tp, SHUT_POSE);
    expect(door.visible).toBe(true);
    expect(new THREE.Box3().setFromObject(door).max.y).toBeCloseTo(CONFIG.WALL_H); // shut while the run has it shut
    for (const pose of [1, 0.75, 0.5, 0.25]) {
      applyPoses(m, W, tp, pose);
      expect(door.visible).toBe(true);
      expect(new THREE.Box3().setFromObject(door).max.y).toBeCloseTo(pose * CONFIG.WALL_H);
      expect(m.moving.includes(m.pieces.coreDoor)).toBe(pose < 1);
    }
    applyPoses(m, W, tp, 0);
    expect(door.visible).toBe(false);
    expect(m.moving.includes(m.pieces.coreDoor)).toBe(false);
    applyPoses(m, W, tp, 1);
  });

  test('moving lists exactly the pieces that moved since the last call', () => {
    applyPoses(m, W, { day: 1, phase: 'day', t: 100 }, SHUT_POSE);
    applyPoses(m, W, { day: 1, phase: 'day', t: 101 }, SHUT_POSE);
    expect(m.moving).toHaveLength(0);
    applyPoses(m, W, { day: 1, phase: 'dusk', t: 50 }, SHUT_POSE);
    applyPoses(m, W, { day: 1, phase: 'dusk', t: 50.1 }, SHUT_POSE);
    expect(new Set(m.moving)).toEqual(new Set(m.pieces.gateLeaves));
    DIRS.forEach((d, i) => ([-1, 1] as const).forEach((side, j) => {
      const at = gateLeafCenter(W.base.gateEdges[d], side, gatePoseAt({ day: 1, phase: 'dusk', t: 50.1 }));
      expect(m.pieces.gateLeaves[2 * i + j]).toMatchObject({ x: at.x, z: at.z });
    }));
    applyPoses(m, W, { day: 1, phase: 'dusk', t: 50.1 }, SHUT_POSE); // time stood still: nothing is moving
    expect(m.moving).toHaveLength(0);

    const { night, t0 } = firstSlide();
    applyPoses(m, W, { day: night, phase: 'night', t: t0 + 4 }, SHUT_POSE);
    applyPoses(m, W, { day: night, phase: 'night', t: t0 + 4.1 }, SHUT_POSE);
    const pose = shiftPoseAt(W, { day: night, phase: 'night', t: t0 + 4.1 });
    const sliding = m.pieces.shift.filter((_, i) => pose[i] > 0 && pose[i] < 1);
    expect(sliding.length).toBeGreaterThan(0);
    // The locks rise and sink with wave 1, as the shift walls slide.
    const locks = locksAt(W, { day: night, phase: 'night', t: t0 + 4.1 }).filter((lk) => lk.pose < 1).map((lk) => m.pieces.locks.get(lk.edge)!);
    expect(new Set(m.moving)).toEqual(new Set([...sliding, ...locks]));
  });
});

describe('WallDust', () => {
  const alive = (d: WallDust) => {
    const c = d.points.geometry.getAttribute('color');
    let n = 0;
    for (let i = 0; i < c.count; i++) if (c.getW(i) > 0) n++;
    return n;
  };

  test('one Points object with a fixed pool of 512, puffing at moving walls and fading out', () => {
    const m = buildMazeMeshes(W, makeTextures());
    const dust = new WallDust();
    expect(dust.points).toBeInstanceOf(THREE.Points);
    const pos = dust.points.geometry.getAttribute('position');
    expect(pos.count).toBe(512);
    dust.update(0.1, [], 0x808080);
    expect(alive(dust)).toBe(0);

    for (let i = 0; i < 10; i++) dust.update(1 / 60, [m.pieces.shift[0]], 0x808080);
    expect(alive(dust)).toBeGreaterThan(0);
    // Puffs start at the wall's base.
    const wall = m.pieces.shift[0];
    for (let i = 0; i < pos.count; i++) {
      if (dust.points.geometry.getAttribute('color').getW(i) === 0) continue;
      expect(Math.hypot(pos.getX(i) - wall.x, pos.getZ(i) - wall.z)).toBeLessThan(CONFIG.CELL);
      expect(pos.getY(i)).toBeLessThan(2);
    }
    // Many moving walls for a long time never grow the pool.
    for (let i = 0; i < 300; i++) dust.update(1 / 60, m.pieces.shift, 0x808080);
    expect(dust.points.geometry.getAttribute('position')).toBe(pos);
    expect(pos.count).toBe(512);
    for (let i = 0; i < 300; i++) dust.update(1 / 60, [], 0x808080);
    expect(alive(dust)).toBe(0);
  });

  test('its puff is the session\'s mazepuff sprite, and at Fog, smoke & fireflies low it puffs 35 % as often', () => {
    const dust = new WallDust(), material = dust.points.material as THREE.PointsMaterial;
    expect(material.map).toBe(sessionSurfaces().set('mazepuff').map);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    // It hears the graphics values as the scene tells them (gfx/aware), on its points, which the scene holds.
    const [aware] = awareIn(dust.points);
    expect(aware?.graphics).toBeTypeOf('function');
    const m = buildMazeMeshes(W, makeTextures()), wall = [m.pieces.shift[0]];
    const puffs = (v: typeof HIGH) => {
      const d = new WallDust();
      awareIn(d.points)[0].graphics!(v);
      for (let i = 0; i < 60; i++) d.update(1 / 60, wall, 0x808080);
      return alive(d);
    };
    const high = puffs(HIGH), low = puffs(LOW);
    expect(high).toBeGreaterThanOrEqual(23); // DUST_RATE (24) a second at one moving wall, give or take the float sum
    expect(high).toBeLessThanOrEqual(24);
    expect(low).toBeGreaterThanOrEqual(Math.floor(0.35 * high) - 1);
    expect(low).toBeLessThanOrEqual(Math.ceil(0.35 * high) + 1);
    // Told High again, it puffs at the full rate; nothing about it is built again.
    const d = new WallDust(), mat = d.points.material, geo = d.points.geometry;
    awareIn(d.points)[0].graphics!(LOW);
    awareIn(d.points)[0].graphics!(HIGH);
    for (let i = 0; i < 60; i++) d.update(1 / 60, wall, 0x808080);
    expect(alive(d)).toBeGreaterThanOrEqual(23);
    expect([d.points.material, d.points.geometry]).toEqual([mat, geo]);
    m.near.dispose();
  });

  test('a big wave thins the puffs instead of recycling live ones, so none pops out mid-air', () => {
    const m = buildMazeMeshes(W, makeTextures());
    const dust = new WallDust();
    const color = dust.points.geometry.getAttribute('color');
    const movers = m.pieces.shift.slice(0, 30);
    expect(movers).toHaveLength(30);
    let prev = new Float32Array(color.count);
    let pops = 0;
    for (let i = 0; i < 300; i++) {
      dust.update(1 / 60, movers, 0x808080);
      const now = new Float32Array(color.count);
      for (let k = 0; k < color.count; k++) {
        now[k] = color.getW(k);
        if (prev[k] - now[k] > 0.05) pops++; // a fade loses under 0.01 a frame; a reused puff drops at once
      }
      prev = now;
    }
    expect(alive(dust)).toBeGreaterThan(300);
    expect(pops).toBe(0);
  });
});
