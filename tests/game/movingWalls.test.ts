import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { DIRS, edgeCells, edgeCenter, edgeIsVertical, worldToCell } from '../../src/core/grid';
import { gatePoseAt, shiftPoseAt, vaultDoorPoseAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import {
  gateLeafCenter, liveBoxSource, resolveCircle, shiftWallCenter, staticBoxSource, type WallBox,
} from '../../src/game/collision';
import { WallDust, applyPoses, buildMazeMeshes } from '../../src/render/maze';
import { makeTextures } from '../../src/render/textures';

const inside = (p: { x: number; z: number }, b: WallBox) => p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ;
const centreOf = (b: WallBox) => ({ x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 });

test('gate close sequence never leaves the player inside a wall (Review Focus 2)', () => {
  const w = createWorld(7); const g = w.base.gateEdges.N; const c = edgeCenter(g);
  let pos = { x: c.x + 0.05, z: c.z };
  for (let t = 45; t <= 60; t += 0.5) {
    const boxes = liveBoxSource(w, { day: 1, phase: 'dusk', t })(pos.x, pos.z);
    pos = resolveCircle(pos.x, pos.z, CONFIG.PLAYER.radius, boxes);
  }
  const final = liveBoxSource(w, { day: 1, phase: 'night', t: 0 })(pos.x, pos.z);
  for (const b of final) expect(pos.x > b.minX && pos.x < b.maxX && pos.z > b.minZ && pos.z < b.maxZ).toBe(false);
  expect(worldToCell(pos.x, pos.z)).not.toBe(-1);
});

test('vault door blocks only above 0.1', () => {
  const w = createWorld(7); const v = w.vaults[0]; const dc = edgeCenter(v.door);
  const has = (tp: TimePoint) => liveBoxSource(w, tp)(dc.x, dc.z).some(b => Math.abs((b.minX + b.maxX) / 2 - dc.x) < 0.01 && Math.abs((b.minZ + b.maxZ) / 2 - dc.z) < 0.01);
  expect(has({ day: 2, phase: 'night', t: 100 })).toBe(false); expect(has({ day: 2, phase: 'day', t: 0 })).toBe(true);
});

const W = createWorld(7);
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
    const boxes = liveBoxSource(W, tp)(pos.x, pos.z);
    pos = resolveCircle(pos.x, pos.z, R, boxes);
    for (const b of liveBoxSource(W, tp)(pos.x, pos.z)) expect(inside(pos, b)).toBe(false);
  }
  return pos;
}

describe('liveBoxSource', () => {
  test('keeps the fixed walls and the boundary as static boxes', () => {
    const fixed = staticBoxSource(W.fixed);
    for (const [x, z] of [[0, 0], [-60, -60], [30, -22], [-18, 41]]) {
      const live = liveBoxSource(W, { day: 3, phase: 'day', t: 10 })(x, z);
      const key = (b: WallBox) => `${b.line},${b.minX.toFixed(3)},${b.minZ.toFixed(3)}`;
      expect(live.filter((b) => !b.moving).map(key).sort()).toEqual(fixed(x, z).map(key).sort());
    }
  });

  test('a parked shift wall is a moving box on its current edge', () => {
    const sw = W.shiftWalls[0];
    const c = edgeCenter(sw.edges[0]);
    const boxes = liveBoxSource(W, { day: 1, phase: 'day', t: 0 })(c.x, c.z);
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
    const boxes = liveBoxSource(W, tp)(c.x, c.z);
    expect(boxes.some((b) => b.moving && Math.hypot(centreOf(b).x - c.x, centreOf(b).z - c.z) < 1e-6)).toBe(true);
  });

  test('gate leaves leave the gap open by day and fill it at night, as moving boxes', () => {
    for (const d of DIRS) {
      const g = W.base.gateEdges[d];
      const c = edgeCenter(g);
      expect(resolveCircle(c.x, c.z, R, liveBoxSource(W, { day: 1, phase: 'day', t: 100 })(c.x, c.z))).toEqual(c);
      const night = liveBoxSource(W, { day: 1, phase: 'night', t: 0 })(c.x, c.z);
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
    const door = liveBoxSource(W, { day: 1, phase: 'day', t: 0 })(dc.x, dc.z)
      .find((b) => Math.hypot(centreOf(b).x - dc.x, centreOf(b).z - dc.z) < 1e-6)!;
    expect(door.moving).toBe(true);
    expect(door.line).toBe(edgeIsVertical(v.door) ? 'z' : 'x');
  });

  test('a shift wall sliding over the player pushes them into a cell beside its edge (Review Focus 2)', () => {
    const { sw, night, t0, to } = firstSlide();
    const c = edgeCenter(to);
    const off = edgeIsVertical(to) ? { x: 0.05, z: 0 } : { x: 0, z: 0.05 };
    const tps: TimePoint[] = [];
    for (let t = t0 - 0.5; t <= t0 + CONFIG.SHIFT_DURATION + 0.5; t += 0.1) tps.push({ day: night, phase: 'night', t });
    const end = standInPath({ x: c.x + off.x, z: c.z + off.z }, tps);
    expect(edgeCells(to)).toContain(worldToCell(end.x, end.z));
    expect(shiftPoseAt(W, tps[tps.length - 1])[sw.id]).toBe(W.states[firstSlide().k][sw.id]);
  });

  test('a vault door closing on the player pushes them into the vault or the corridor (Review Focus 2)', () => {
    const v = W.vaults[0];
    const night = v.nights[0];
    const dc = edgeCenter(v.door);
    const off = edgeIsVertical(v.door) ? { x: -0.05, z: 0.3 } : { x: 0.3, z: -0.05 };
    const tps: TimePoint[] = [];
    for (let t = 133; t <= 140; t += 0.1) tps.push({ day: night, phase: 'night', t });
    expect(vaultDoorPoseAt(v, tps[0])).toBe(0);
    const end = standInPath({ x: dc.x + off.x, z: dc.z + off.z }, tps);
    expect(edgeCells(v.door)).toContain(worldToCell(end.x, end.z));
  });
});

describe('applyPoses', () => {
  const m = buildMazeMeshes(W, makeTextures());

  test('shift walls sit at lerp(edgeCenter(edges[0]), edgeCenter(edges[1]), pose)', () => {
    const { night, t0 } = firstSlide();
    const tp: TimePoint = { day: night, phase: 'night', t: t0 + 4 };
    applyPoses(m, W, tp);
    const pose = shiftPoseAt(W, tp);
    W.shiftWalls.forEach((sw, i) => {
      const a = edgeCenter(sw.edges[0]), b = edgeCenter(sw.edges[1]);
      expect(m.shift[i].position.x).toBeCloseTo(a.x + (b.x - a.x) * pose[i]);
      expect(m.shift[i].position.z).toBeCloseTo(a.z + (b.z - a.z) * pose[i]);
    });
  });

  test('gate half-leaves slide from inside the Yard wall into the gap', () => {
    for (const t of [40, 50, 55, 60]) {
      const tp: TimePoint = { day: 1, phase: 'dusk', t };
      applyPoses(m, W, tp);
      DIRS.forEach((d, i) => {
        ([-1, 1] as const).forEach((side, j) => {
          const want = gateLeafCenter(W.base.gateEdges[d], side, gatePoseAt(tp));
          expect(m.gateLeaves[i * 2 + j].position.x).toBeCloseTo(want.x);
          expect(m.gateLeaves[i * 2 + j].position.z).toBeCloseTo(want.z);
        });
      });
    }
  });

  test('vault doors rise from the floor: height = pose * 10 m', () => {
    const v = W.vaults[0];
    const night = v.nights[0];
    for (const t of [70, 75.75, 76.5, 77.25, 80]) {
      const tp: TimePoint = { day: night, phase: 'night', t };
      applyPoses(m, W, tp);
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

  test('moving lists exactly the pieces that moved since the last call', () => {
    applyPoses(m, W, { day: 1, phase: 'day', t: 100 });
    applyPoses(m, W, { day: 1, phase: 'day', t: 101 });
    expect(m.moving).toHaveLength(0);
    applyPoses(m, W, { day: 1, phase: 'dusk', t: 50 });
    applyPoses(m, W, { day: 1, phase: 'dusk', t: 50.1 });
    expect(new Set(m.moving)).toEqual(new Set(m.gateLeaves));
    applyPoses(m, W, { day: 1, phase: 'dusk', t: 50.1 }); // time stood still: nothing is moving
    expect(m.moving).toHaveLength(0);

    const { night, t0 } = firstSlide();
    applyPoses(m, W, { day: night, phase: 'night', t: t0 + 4 });
    applyPoses(m, W, { day: night, phase: 'night', t: t0 + 4.1 });
    const pose = shiftPoseAt(W, { day: night, phase: 'night', t: t0 + 4.1 });
    const sliding = m.shift.filter((_, i) => pose[i] > 0 && pose[i] < 1);
    expect(sliding.length).toBeGreaterThan(0);
    expect(new Set(m.moving)).toEqual(new Set(sliding));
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

    for (let i = 0; i < 10; i++) dust.update(1 / 60, [m.shift[0]], 0x808080);
    expect(alive(dust)).toBeGreaterThan(0);
    // Puffs start at the wall's base.
    const wall = m.shift[0].position;
    for (let i = 0; i < pos.count; i++) {
      if (dust.points.geometry.getAttribute('color').getW(i) === 0) continue;
      expect(Math.hypot(pos.getX(i) - wall.x, pos.getZ(i) - wall.z)).toBeLessThan(CONFIG.CELL);
      expect(pos.getY(i)).toBeLessThan(2);
    }
    // Many moving walls for a long time never grow the pool.
    for (let i = 0; i < 300; i++) dust.update(1 / 60, m.shift, 0x808080);
    expect(dust.points.geometry.getAttribute('position')).toBe(pos);
    expect(pos.count).toBe(512);
    for (let i = 0; i < 300; i++) dust.update(1 / 60, [], 0x808080);
    expect(alive(dust)).toBe(0);
  });
});
