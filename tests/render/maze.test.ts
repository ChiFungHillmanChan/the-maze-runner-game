import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { DIRS, cellIdx, cellXY, edgeBetween, edgeCells, edgeCenter, edgeIsVertical } from '../../src/core/grid';
import { planThrough } from '../../src/core/layout';
import { SECTORS, isYard, sectorOfCell } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import { edgeBox, gateLeafCenter, shiftWallCenter, type WallBox } from '../../src/core/wallBoxes';
import { chunkOfPoint } from '../../src/render/chunks';
import { applyPoses, applyVaultGlyphs, buildMazeMeshes, openExitWall, vaultGlyphGlow, wallShade } from '../../src/render/maze';
import { EXIT_DOOR } from '../../src/render/props';
import { lockChanges, locksAt, shiftPoseAt, vaultWarningAt } from '../../src/core/timeline';
import { cellCenter } from '../../src/core/grid';
import { makeTextures } from '../../src/render/textures';
import { VIEW_FOV } from '../../src/render/scene';
import { MAX_PITCH } from '../../src/game/player';

/** The core door's pose while the run has it shut (coreDoorPoseAt). */
const SHUT_POSE = 1;

const w = createWorld(7);
const m = buildMazeMeshes(w, makeTextures());
m.group.updateMatrixWorld(true);

const fixedEdges = [...w.fixed.keys()].filter((e) => w.fixed[e] === 1);
const boxOf = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);
/** The box round every mesh of a chunked kind. */
const boxOfAll = (meshes: THREE.Object3D[]) => meshes.reduce((b, o) => b.union(boxOf(o)), new THREE.Box3());
const insideXZ = (b: THREE.Box3, wall: WallBox, eps = 1e-6) =>
  b.min.x >= wall.minX - eps && b.max.x <= wall.maxX + eps && b.min.z >= wall.minZ - eps && b.max.z <= wall.maxZ + eps;
const instancePos = (mesh: THREE.InstancedMesh, i: number) => {
  const mat = new THREE.Matrix4();
  mesh.getMatrixAt(i, mat);
  return new THREE.Vector3().setFromMatrixPosition(mat);
};
const total = (meshes: THREE.InstancedMesh[]) => meshes.reduce((n, mesh) => n + mesh.count, 0);
/** A world point to the centimetre, to find the instance standing on it. */
const spot = (x: number, z: number) => `${x.toFixed(2)},${z.toFixed(2)}`;
interface Found { mesh: THREE.InstancedMesh; index: number; pos: THREE.Vector3 }
/** Every instance of a chunked kind by where it stands; no two of a kind share a spot. */
function bySpot(meshes: THREE.InstancedMesh[]): Map<string, Found> {
  const out = new Map<string, Found>();
  for (const mesh of meshes) {
    for (let index = 0; index < mesh.count; index++) {
      const pos = instancePos(mesh, index);
      const key = spot(pos.x, pos.z);
      expect(out.has(key), key).toBe(false);
      out.set(key, { mesh, index, pos });
    }
  }
  return out;
}
const fixedAt = bySpot(m.fixed);
/** The fixed wall instance on edge `e`. */
const fixedOn = (e: number): Found => fixedAt.get(spot(edgeCenter(e).x, edgeCenter(e).z))!;
/** The matrix of shift wall `id`'s instance. */
const shiftMatrix = (id: number) => {
  const { chunk, index } = m.shift.at[id];
  const mat = new THREE.Matrix4();
  m.shift.meshes[chunk].getMatrixAt(index, mat);
  return mat;
};

test('mesh counts match the world', () => {
  expect(total(m.fixed)).toBe([...w.fixed].filter((v) => v === 1).length);
  expect(total(m.boundary)).toBe(4 * CONFIG.GRID); // one wall per cell side on the grid's outer edge
  expect(m.shift.at).toHaveLength(w.shiftWalls.length);
  expect(total(m.shift.meshes)).toBe(w.shiftWalls.length);
  expect(total(m.grooves)).toBe(w.shiftWalls.length);
  expect(m.gateLeaves).toHaveLength(8);
  expect(m.vaultDoors).toHaveLength(2);
});

describe('chunked walls', () => {
  test('one instance per fixed wall across the chunks', () => {
    expect(total(m.fixed)).toBe(fixedEdges.length);
    expect(fixedAt.size).toBe(fixedEdges.length);
    for (const e of fixedEdges) expect(fixedOn(e)).toBeDefined();
  });

  test('every chunked mesh holds one chunk, inside its bounding sphere', () => {
    const kinds = { fixed: m.fixed, boundary: m.boundary, ivy: m.ivy, grooves: m.grooves, shift: m.shift.meshes };
    for (const [kind, meshes] of Object.entries(kinds)) {
      expect(meshes.length, kind).toBeGreaterThan(1);
      const chunks = new Set<number>();
      for (const mesh of meshes) {
        expect(mesh.isInstancedMesh).toBe(true);
        expect(mesh.count).toBeGreaterThan(0);
        expect(mesh.boundingSphere, `${kind} ${mesh.name}`).not.toBeNull();
        const own = new Set<number>();
        for (let i = 0; i < mesh.count; i++) {
          const p = instancePos(mesh, i);
          own.add(chunkOfPoint(p.x, p.z));
          expect(mesh.boundingSphere!.containsPoint(p)).toBe(true);
        }
        expect(own.size, `${kind} ${mesh.name}`).toBe(1);
        const [k] = own;
        expect(chunks.has(k), `${kind}: two meshes in chunk ${k}`).toBe(false);
        chunks.add(k);
      }
    }
  });

  test('a shift wall\'s sphere holds it at both rests, so it is never culled mid-slide', () => {
    const box = new THREE.Box3();
    w.shiftWalls.forEach((sw) => {
      const mesh = m.shift.meshes[m.shift.at[sw.id].chunk];
      for (const e of sw.edges) {
        const b = edgeBox(e);
        box.set(new THREE.Vector3(b.minX, 0, b.minZ), new THREE.Vector3(b.maxX, CONFIG.WALL_H, b.maxZ));
        // The sphere holds the box when it holds all eight corners.
        for (const x of [box.min.x, box.max.x]) for (const y of [0, CONFIG.WALL_H]) for (const z of [box.min.z, box.max.z]) {
          expect(mesh.boundingSphere!.distanceToPoint(new THREE.Vector3(x, y, z))).toBeLessThan(1e-3);
        }
      }
    });
  });
});

describe('maze meshes', () => {
  test('fixed walls sit on their edges, tinted by sector, the Yard neutral', () => {
    const c = new THREE.Color();
    fixedEdges.forEach((e) => {
      const { mesh, index, pos: p } = fixedOn(e);
      expect(p.x).toBeCloseTo(edgeCenter(e).x);
      expect(p.z).toBeCloseTo(edgeCenter(e).z);
      mesh.getColorAt(index, c);
      const [a, b] = edgeCells(e);
      if (isYard(a) || isYard(b)) expect(SECTORS.map((s) => s.wallColor)).not.toContain(c.getHex());
      else expect(c.getHex()).toBe(SECTORS[sectorOfCell(a)].wallColor);
    });
  });

  test('walls tower WALL_H', () => {
    const b = boxOfAll(m.fixed);
    expect(b.min.y).toBeCloseTo(0);
    expect(b.max.y).toBeCloseTo(CONFIG.WALL_H);
  });

  test('a wall is darker at the foot and only a touch darker at its top, however tall it stands', () => {
    for (const h of [10, CONFIG.WALL_H]) {
      expect(wallShade(0, h)).toBeCloseTo(0.55);
      expect(wallShade(6, h)).toBeCloseTo(1);
      expect(wallShade(h, h)).toBeCloseTo(0.92);
      for (let y = 6; y < h; y += 0.5) expect(wallShade(y + 0.5, h)).toBeLessThanOrEqual(wallShade(y, h));
    }
    // The built walls carry it: the top of a fixed wall is the weathered 0.92, not as dark as its foot.
    const geo = m.fixed[0].geometry;
    const pos = geo.getAttribute('position'), color = geo.getAttribute('color');
    const top = Math.max(...Array.from({ length: pos.count }, (_, i) => pos.getY(i)));
    for (let i = 0; i < pos.count; i++) {
      expect(color.getX(i)).toBeCloseTo(wallShade(pos.getY(i), CONFIG.WALL_H));
      if (pos.getY(i) === top) expect(color.getX(i)).toBeGreaterThan(0.9);
    }
  });

  test('boundary walls ring the grid', () => {
    const half = (CONFIG.GRID * CONFIG.CELL) / 2;
    for (const { pos: p } of bySpot(m.boundary).values()) expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeCloseTo(half);
  });

  test('shift walls stand on edges[0], their grooves span both edges', () => {
    const grooves = bySpot(m.grooves);
    const shiftGeo = m.shift.meshes[0].geometry, grooveGeo = m.grooves[0].geometry;
    shiftGeo.computeBoundingBox();
    grooveGeo.computeBoundingBox();
    w.shiftWalls.forEach((sw) => {
      const at = edgeCenter(sw.edges[0]);
      const mat = shiftMatrix(sw.id);
      const p = new THREE.Vector3().setFromMatrixPosition(mat);
      expect(p.x).toBeCloseTo(at.x);
      expect(p.z).toBeCloseTo(at.z);
      expect(insideXZ(shiftGeo.boundingBox!.clone().applyMatrix4(mat), edgeBox(sw.edges[0]))).toBe(true);
      // Tinted with its zone's wall colour, like the fixed walls there.
      const { chunk, index } = m.shift.at[sw.id];
      expect(m.shift.meshes[chunk].getColorAt(index, new THREE.Color()).getHex()).toBe(SECTORS[sw.sector].wallColor);

      const other = edgeCenter(sw.edges[1]);
      const groove = grooves.get(spot((at.x + other.x) / 2, (at.z + other.z) / 2))!;
      expect(groove).toBeDefined();
      const gm = new THREE.Matrix4();
      groove.mesh.getMatrixAt(groove.index, gm);
      const g = grooveGeo.boundingBox!.clone().applyMatrix4(gm);
      expect((g.min.x + g.max.x) / 2).toBeCloseTo((at.x + other.x) / 2);
      expect((g.min.z + g.max.z) / 2).toBeCloseTo((at.z + other.z) / 2);
      const along = edgeIsVertical(sw.edges[0]) ? g.max.z - g.min.z : g.max.x - g.min.x;
      expect(along).toBeCloseTo(2 * CONFIG.CELL + CONFIG.WALL_T);
    });
  });

  test('open gate leaves hide inside the Yard-boundary walls beside the gate', () => {
    const boxes = fixedEdges.map(edgeBox);
    for (const leaf of m.gateLeaves) {
      const b = boxOf(leaf);
      expect(boxes.some((wall) => insideXZ(b, wall))).toBe(true);
      expect(b.max.y).toBeLessThanOrEqual(CONFIG.WALL_H);
    }
  });

  test('closed gate leaves fill the gate gap', () => {
    for (const d of DIRS) {
      const g = w.base.gateEdges[d];
      const gap = edgeBox(g);
      const lo = gateLeafCenter(g, -1, 1), hi = gateLeafCenter(g, 1, 1);
      const c = edgeCenter(g);
      // The two half-leaves sit symmetrically about the gate centre, a quarter of the gap out each way.
      expect((lo.x + hi.x) / 2).toBeCloseTo(c.x);
      expect((lo.z + hi.z) / 2).toBeCloseTo(c.z);
      const span = Math.hypot(hi.x - lo.x, hi.z - lo.z);
      const gapLen = Math.max(gap.maxX - gap.minX, gap.maxZ - gap.minZ);
      expect(span).toBeCloseTo(gapLen / 2);
    }
  });

  test('with gates held, the gate leaves stand open at night', () => {
    const night: TimePoint = { day: 1, phase: 'night', t: 10 };
    const open = buildMazeMeshes(w, makeTextures());
    applyPoses(open, w, night, SHUT_POSE, true);
    DIRS.forEach((d, i) => {
      ([-1, 1] as const).forEach((side, j) => {
        const want = gateLeafCenter(w.base.gateEdges[d], side, 0);
        expect(open.gateLeaves[i * 2 + j].position.x).toBeCloseTo(want.x);
        expect(open.gateLeaves[i * 2 + j].position.z).toBeCloseTo(want.z);
      });
    });
    // Shut, the same night puts them in the gap.
    applyPoses(open, w, night, SHUT_POSE);
    const shut = gateLeafCenter(w.base.gateEdges.N, -1, 1);
    expect(open.gateLeaves[0].position.x).toBeCloseTo(shut.x);
    expect(open.gateLeaves[0].position.z).toBeCloseTo(shut.z);
  });

  test('vault doors are closed and full height', () => {
    w.vaults.forEach((v, i) => {
      const b = boxOf(m.vaultDoors[i]);
      expect(insideXZ(b, edgeBox(v.door))).toBe(true);
      expect(b.min.y).toBeCloseTo(0);
      expect(b.max.y).toBeCloseTo(CONFIG.WALL_H);
    });
  });

  test('the core door is closed and full height on its edge, under a ring glyph on its outer face', () => {
    const s = w.base.sealed;
    const b = boxOf(m.coreDoor);
    expect(insideXZ(b, edgeBox(s.door))).toBe(true);
    expect(b.min.y).toBeCloseTo(0);
    expect(b.max.y).toBeCloseTo(CONFIG.WALL_H);
    expect((m.coreDoor.material as THREE.MeshStandardMaterial).color.getHex()).toBe(
      (m.vaultDoors[0].material as THREE.MeshStandardMaterial).color.getHex(),
    );
    const at = m.coreGlyph.group.getWorldPosition(new THREE.Vector3());
    const door = edgeCenter(s.door), outside = cellCenter(s.outside);
    const out = { x: outside.x - door.x, z: outside.z - door.z };
    const beyond = ((at.x - door.x) * out.x + (at.z - door.z) * out.z) / Math.hypot(out.x, out.z);
    expect(beyond).toBeGreaterThan(CONFIG.WALL_T / 2); // on the maze side of the wall line
    expect(beyond).toBeLessThan(CONFIG.WALL_T);
    expect(at.y).toBe(CONFIG.PLAQUES.markY);
    expect(m.coreGlyph.marks.length).toBeGreaterThan(0);
  });

  test('one floor plane over the grid, grass over the Yard', () => {
    const floor = boxOf(m.group.getObjectByName('floor')!);
    expect(floor.max.x - floor.min.x).toBeCloseTo(CONFIG.GRID * CONFIG.CELL);
    const yard = (CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1) * CONFIG.CELL;
    const grass = boxOf(m.group.getObjectByName('yardGrass')!);
    expect(grass.max.x - grass.min.x).toBeCloseTo(yard);
    expect(grass.max.z - grass.min.z).toBeCloseTo(yard);
  });

  test('collinear neighbours differ in thickness, so their overlapping faces never z-fight', () => {
    const thickness = new Map<number, number>();
    const geo = m.fixed[0].geometry;
    geo.computeBoundingBox();
    fixedEdges.forEach((e) => {
      const mat = new THREE.Matrix4();
      const { mesh, index } = fixedOn(e);
      mesh.getMatrixAt(index, mat);
      const b = geo.boundingBox!.clone().applyMatrix4(mat);
      thickness.set(e, Math.min(b.max.x - b.min.x, b.max.z - b.min.z));
    });
    let pairs = 0;
    for (const e of fixedEdges) {
      const [x, y] = cellXY(edgeCells(e)[0]);
      // The next edge on the same line: one row south for a vertical edge, one column east for a horizontal one.
      const next = edgeIsVertical(e)
        ? y + 1 < CONFIG.GRID ? edgeBetween(cellIdx(x, y + 1), cellIdx(x + 1, y + 1)) : -1
        : x + 1 < CONFIG.GRID ? edgeBetween(cellIdx(x + 1, y), cellIdx(x + 1, y + 1)) : -1;
      if (!thickness.has(next)) continue;
      expect(Math.abs(thickness.get(e)! - thickness.get(next)!)).toBeGreaterThan(0.004);
      pairs++;
    }
    expect(pairs).toBeGreaterThan(100);
  });
});

test('a shift wall\'s pose moves its instance', () => {
  const pw = createWorld(7);
  planThrough(pw, 1);
  const pm = buildMazeMeshes(pw, makeTextures());
  const k = pw.shiftedSectors.findIndex((s) => s.length > 0); // the first wave that moved a wall
  const sw = pw.shiftWalls.find((s) => pw.states[k][s.id] !== pw.states[k - 1][s.id])!;
  const night = Math.floor((k - 1) / 3) + 1, t0 = CONFIG.WAVE_TIMES[(k - 1) % 3];
  const tp: TimePoint = { day: night, phase: 'night', t: t0 + CONFIG.SHIFT_DURATION / 2 };
  applyPoses(pm, pw, { ...tp, t: tp.t - 0.1 }, SHUT_POSE);
  applyPoses(pm, pw, tp, SHUT_POSE);
  const pose = shiftPoseAt(pw, tp)[sw.id];
  expect(pose).toBeGreaterThan(0);
  expect(pose).toBeLessThan(1);
  const want = shiftWallCenter(sw, pose);
  const { chunk, index } = pm.shift.at[sw.id];
  const mat = new THREE.Matrix4();
  pm.shift.meshes[chunk].getMatrixAt(index, mat);
  const p = new THREE.Vector3().setFromMatrixPosition(mat);
  expect(p.x).toBeCloseTo(want.x, 4);
  expect(p.z).toBeCloseTo(want.z, 4);
  expect(p.y).toBe(0);
  expect(pm.moving.some((q) => Math.abs(q.x - want.x) < 1e-9 && Math.abs(q.z - want.z) < 1e-9)).toBe(true);
  // Every moving entry is a position the instance of a sliding wall stands at, or a lock on its way up or down.
  const sliding = pw.shiftWalls.filter((s) => {
    const u = shiftPoseAt(pw, tp)[s.id];
    return u > 0 && u < 1;
  });
  const locksMoving = locksAt(pw, tp).filter((lk) => lk.pose < 1);
  expect(pm.moving).toHaveLength(sliding.length + locksMoving.length);
});

describe('lock slabs', () => {
  /**
   * Seed 7 planned through a night n that locks two or more passages, the first of them new that night, with night
   * n + 1 set by hand to lock again only the second: on night n the first rises, on night n + 1 it sinks and the
   * second holds.
   */
  const lw = createWorld(7);
  const { n, sinks, holds } = (() => {
    for (let n = 2; n <= 20; n++) {
      planThrough(lw, n + 1);
      const [sinks, holds] = lw.locks[n];
      if (holds === undefined || lw.locks[n - 1].includes(sinks)) continue;
      lw.locks[n + 1] = [holds];
      return { n, sinks, holds };
    }
    throw new Error('no night from 2 to 20 locks two passages with the first new');
  })();
  const lm = buildMazeMeshes(lw, makeTextures());
  const D = CONFIG.SHIFT_DURATION;
  const pieceOf = (edge: number) => lm.pieces.locks.get(edge)!;
  const lockPieces = () => lm.moving.filter((p) => [...lm.pieces.locks.values()].includes(p));
  /** The poses at `tp`, after a frame a tenth of a second before it, as the game steps them. */
  const frame = (tp: TimePoint) => {
    applyPoses(lm, lw, { ...tp, t: tp.t - 0.1 }, SHUT_POSE);
    applyPoses(lm, lw, tp, SHUT_POSE);
  };

  test('built with the maze, one piece per border passage, each with an id of its own, in neutral stone', () => {
    expect(lm.locks.mesh.parent).toBe(lm.group);
    expect(lm.pieces.locks.size).toBe(lw.passages.length);
    for (const p of lw.passages) expect(pieceOf(p.edge)).toMatchObject({ x: edgeCenter(p.edge).x, z: edgeCenter(p.edge).z });
    const { shift, gateLeaves, vaultDoors, coreDoor, locks } = lm.pieces;
    const all = [...shift, ...gateLeaves, ...vaultDoors, coreDoor, ...locks.values()];
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    // The tint of no zone: one stone colour, not set per instance.
    const color = (lm.locks.mesh.material as THREE.MeshStandardMaterial).color.getHex();
    expect(SECTORS.map((s) => s.wallColor)).not.toContain(color);
    expect(lm.locks.mesh.instanceColor).toBeNull();
  });

  test("every vertex of a slab has a stone shade, its foot too: none is black", () => {
    // A box built round its middle and moved up keeps its foot a hair under the floor in float32 (the slab's lowest box
    // is 1.1 m tall), which must shade as the floor line does.
    expect(wallShade(-1e-7, CONFIG.WALL_H)).toBeCloseTo(wallShade(0, CONFIG.WALL_H));
    const geo = lm.locks.mesh.geometry, pos = geo.getAttribute('position'), color = geo.getAttribute('color');
    for (let i = 0; i < color.count; i++) {
      expect(color.getX(i), `vertex ${i}, ${pos.getY(i)} m up`).toBeGreaterThanOrEqual(wallShade(0, CONFIG.WALL_H) - 1e-6);
    }
  });

  test('applyPoses stands a slab on each lock, its top pose × WALL_H up', () => {
    const geo = lm.locks.mesh.geometry;
    geo.computeBoundingBox();
    for (const tp of [{ day: n, phase: 'night', t: D / 2 }, { day: n + 1, phase: 'night', t: D / 3 }, { day: n + 1, phase: 'day', t: 300 }] as TimePoint[]) {
      frame(tp);
      const locks = locksAt(lw, tp);
      expect(locks.length).toBeGreaterThan(0);
      const tops = new Map<string, number>();
      for (let i = 0; i < lm.locks.mesh.count; i++) {
        const mat = new THREE.Matrix4();
        lm.locks.mesh.getMatrixAt(i, mat);
        if (new THREE.Vector3().setFromMatrixScale(mat).length() === 0) continue;
        const b = geo.boundingBox!.clone().applyMatrix4(mat);
        tops.set(spot((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2), b.max.y);
      }
      expect(tops.size).toBe(locks.length);
      for (const { edge, pose } of locks) {
        const c = edgeCenter(edge);
        expect(tops.get(spot(c.x, c.z))).toBeCloseTo(pose * CONFIG.WALL_H, 6);
        expect(pieceOf(edge).y).toBeCloseTo((pose - 1) * CONFIG.WALL_H, 9);
      }
    }
  });

  test('a rising or sinking lock is in m.moving; a lock at rest is not', () => {
    // Night n: the first rises, with the rest of tonight's new locks, while last night's that it lets go sink.
    const { rising, sinking } = lockChanges(lw, n);
    expect(rising).toContain(sinks);
    frame({ day: n, phase: 'night', t: D / 2 });
    expect(new Set(lockPieces())).toEqual(new Set([...rising, ...sinking].map(pieceOf)));
    // Night n + 1: the first sinks, the second holds.
    frame({ day: n + 1, phase: 'night', t: D / 2 });
    expect(lm.moving).toContain(pieceOf(sinks));
    expect(lm.moving).not.toContain(pieceOf(holds));
    expect(new Set(lockPieces())).toEqual(new Set(lockChanges(lw, n + 1).sinking.map(pieceOf)));
    // At rest: risen or sunk, by night and by day; and with time standing still mid-rise.
    for (const tp of [{ day: n + 1, phase: 'night', t: D + 1 }, { day: n + 2, phase: 'day', t: 300 }] as TimePoint[]) {
      frame(tp);
      expect(lockPieces()).toEqual([]);
    }
    applyPoses(lm, lw, { day: n, phase: 'night', t: D / 2 }, SHUT_POSE);
    applyPoses(lm, lw, { day: n, phase: 'night', t: D / 2 }, SHUT_POSE);
    expect(lockPieces()).toEqual([]);
  });

  test('a still frame uploads no slab matrix and draws exactly the locks standing', () => {
    const tp: TimePoint = { day: n, phase: 'night', t: D / 2 };
    frame(tp);
    expect(lm.locks.mesh.count).toBe(locksAt(lw, tp).length);
    const version = lm.locks.mesh.instanceMatrix.version;
    applyPoses(lm, lw, tp, SHUT_POSE);
    applyPoses(lm, lw, tp, SHUT_POSE);
    expect(lm.locks.mesh.instanceMatrix.version).toBe(version);
    // Time moving on does mark it, and the count follows the locks.
    const later: TimePoint = { day: n + 1, phase: 'day', t: 300 };
    applyPoses(lm, lw, later, SHUT_POSE);
    expect(lm.locks.mesh.count).toBe(locksAt(lw, later).length);
  });
});

describe('I1: the plaques hang at a lintel, where the player can see them', () => {
  const eye = CONFIG.PLAYER.eye;
  const halfFov = THREE.MathUtils.degToRad(VIEW_FOV / 2);
  /** Radians above level from the eye at `from` (a floor point) to `to`. */
  const elevation = (from: { x: number; z: number }, to: THREE.Vector3) => Math.atan2(to.y - eye, Math.hypot(to.x - from.x, to.z - from.z));
  /** The floor point `cells` cells out from the door's centre, along the line from `inside` through the door. */
  const outFrom = (door: { x: number; z: number }, inside: { x: number; z: number }, cells: number) => {
    const ux = Math.sign(door.x - inside.x), uz = Math.sign(door.z - inside.z);
    return { x: door.x + ux * cells * CONFIG.CELL, z: door.z + uz * cells * CONFIG.CELL };
  };
  const doorways = () => [
    ...w.vaults.map((v, i) => ({ name: `vault ${i}`, glyph: m.vaultGlyphs[i], door: v.door, inside: v.cell })),
    { name: 'core door', glyph: m.coreGlyph, door: w.base.sealed.door, inside: w.base.sealed.inside },
  ];

  test('every plaque is clear above head height and well below the wall top', () => {
    for (const d of doorways()) {
      for (const face of [d.glyph.group, d.glyph.inner]) {
        const b = boxOf(face);
        expect(b.min.y, d.name).toBeGreaterThan(eye + 1);
        expect(b.max.y, d.name).toBeLessThan(CONFIG.WALL_H / 2);
      }
    }
  });

  test('the outer mark is in view looking level from a cell out, and long before the night fog hides it', () => {
    for (const d of doorways()) {
      const door = edgeCenter(d.door), inside = cellCenter(d.inside);
      const mark = d.glyph.group.getWorldPosition(new THREE.Vector3());
      // The middle of the next cell out beyond the doorway's own: a cell and a half from the door line.
      expect(elevation(outFrom(door, inside, 1.5), mark), d.name).toBeLessThan(halfFov);
      // Looking level it comes into view this far out, well inside the night fog.
      expect((mark.y - eye) / Math.tan(halfFov), d.name).toBeLessThan(CONFIG.FOG_NIGHT / 2);
      // In the doorway's own cell, a look up (inside the pitch limit) finds it.
      expect(elevation(outFrom(door, inside, 0.5), mark), d.name).toBeLessThan(MAX_PITCH);
    }
  });

  test('the inner mark can be looked at from the middle of the vault (or the block\'s door cell)', () => {
    for (const d of doorways()) {
      const mark = d.glyph.inner.getWorldPosition(new THREE.Vector3());
      expect(elevation(cellCenter(d.inside), mark), d.name).toBeLessThan(MAX_PITCH - THREE.MathUtils.degToRad(10));
    }
  });
});

describe('R17: vault glyphs', () => {
  test('one glyph per vault, over the door on its outer face, with its own shared material', () => {
    expect(m.vaultGlyphs).toHaveLength(w.vaults.length);
    w.vaults.forEach((v, i) => {
      const g = m.vaultGlyphs[i];
      const at = g.group.getWorldPosition(new THREE.Vector3());
      const door = edgeCenter(v.door), inside = cellCenter(v.cell);
      expect(at.y).toBe(CONFIG.PLAQUES.markY);
      // Outside the wall line, on the far side from the vault, centred on the doorway.
      const out = { x: door.x - inside.x, z: door.z - inside.z };
      const beyond = ((at.x - door.x) * out.x + (at.z - door.z) * out.z) / Math.hypot(out.x, out.z);
      expect(beyond).toBeGreaterThan(CONFIG.WALL_T / 2);
      expect(beyond).toBeLessThan(CONFIG.WALL_T);
      expect(Math.hypot(at.x - door.x, at.z - door.z) - beyond).toBeCloseTo(0, 6);
      // R18: mirrored on the inner face, facing into the vault, for the player inside.
      const inner = g.inner.getWorldPosition(new THREE.Vector3());
      const within = ((inner.x - door.x) * out.x + (inner.z - door.z) * out.z) / Math.hypot(out.x, out.z);
      expect(within).toBeLessThan(-CONFIG.WALL_T / 2);
      expect(within).toBeGreaterThan(-CONFIG.WALL_T);
      expect(inner.y).toBeCloseTo(at.y);
      const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(g.inner.getWorldQuaternion(new THREE.Quaternion()));
      expect(facing.x * (inside.x - door.x) + facing.z * (inside.z - door.z)).toBeGreaterThan(0);
      expect(g.marks).toHaveLength(2);
      g.marks.forEach((mesh) => expect(mesh.material).toBe(g.material));
      expect(g.material.emissive.getHex()).not.toBe(0);
    });
    expect(m.vaultGlyphs[0].material).not.toBe(m.vaultGlyphs[1].material);
  });

  test('the glyph pulses at about 2 Hz while vaultWarningAt, and holds a steady glow otherwise', () => {
    const v = w.vaults[0];
    const night = v.period; // its first night open
    const glowAt = (t: number, s: number) => {
      applyVaultGlyphs(m, w, { day: night, phase: 'night', t }, s);
      return m.vaultGlyphs[0].material.emissiveIntensity;
    };
    for (const t of [100, 119.9, 120, 128, 137.9, 138, 145]) {
      const tp = { day: night, phase: 'night', t } as const;
      const glows = [0, 0.125, 0.25, 0.375].map((s) => glowAt(t, s));
      expect(m.vaultGlyphs[0].pulsing).toBe(vaultWarningAt(v, tp));
      if (vaultWarningAt(v, tp)) expect(Math.max(...glows) - Math.min(...glows)).toBeGreaterThan(1);
      else expect(new Set(glows).size).toBe(1);
    }
    // Period 0.5 s: the same phase half a second on.
    expect(vaultGlyphGlow(true, 0.1)).toBeCloseTo(vaultGlyphGlow(true, 0.6));
    expect(vaultGlyphGlow(true, 0.1)).not.toBeCloseTo(vaultGlyphGlow(true, 0.35));
    expect(glowAt(10, 0)).toBe(vaultGlyphGlow(false, 0)); // by day too
  });
});

describe("the exit's doorway through the outer wall (Task 18)", () => {
  const { cell, side } = w.exit;
  const c = cellCenter(cell);
  const [ux, uz] = side === 'N' ? [0, -1] : side === 'S' ? [0, 1] : side === 'E' ? [1, 0] : [-1, 0];
  /** What a look out of the exit cell at the door, `across` m to its right and `up` m high, meets within a cell's length. */
  const hits = (mm: ReturnType<typeof buildMazeMeshes>, across: number, up: number) => {
    mm.group.updateMatrixWorld(true);
    const from = new THREE.Vector3(c.x - uz * across, up, c.z + ux * across);
    const ray = new THREE.Raycaster(from, new THREE.Vector3(ux, 0, uz), 0, CONFIG.CELL);
    const shown = [...mm.boundary, ...(mm.exitDoorway.visible ? [mm.exitDoorway] : [])];
    return ray.intersectObjects(shown, true).length > 0;
  };

  test('the wall behind the exit door opens on a door-sized hole for the world beyond it, and shuts again', () => {
    const mm = buildMazeMeshes(w, makeTextures());
    const mid = EXIT_DOOR.h / 2, beside = EXIT_DOOR.w / 2 + 0.3, above = EXIT_DOOR.h + 1;
    // Shut, as every run has it: the outer wall stands whole behind the door.
    expect(mm.exitDoorway.visible).toBe(false);
    expect([hits(mm, 0, mid), hits(mm, beside, mid), hits(mm, -beside, mid), hits(mm, 0, above)]).toEqual([true, true, true, true]);
    // Open: through the doorway nothing stands; beside it and above it the wall still does.
    openExitWall(mm, true);
    expect(mm.exitDoorway.visible).toBe(true);
    expect(hits(mm, 0, mid)).toBe(false);
    expect(hits(mm, EXIT_DOOR.w / 2 - 0.1, 1)).toBe(false);
    expect([hits(mm, beside, mid), hits(mm, -beside, mid), hits(mm, 0, above)]).toEqual([true, true, true]);
    // Shut again: whole.
    openExitWall(mm, false);
    expect(mm.exitDoorway.visible).toBe(false);
    expect(hits(mm, 0, mid)).toBe(true);
  });
});
