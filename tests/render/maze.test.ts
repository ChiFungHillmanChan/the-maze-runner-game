import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { DIRS, cellIdx, cellXY, edgeBetween, edgeCells, edgeCenter, edgeIsVertical } from '../../src/core/grid';
import { SECTORS, isYard, sectorOfCell } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import { edgeBox, gateLeafCenter, type WallBox } from '../../src/core/wallBoxes';
import { applyVaultGlyphs, buildMazeMeshes, vaultGlyphGlow } from '../../src/render/maze';
import { vaultWarningAt } from '../../src/core/timeline';
import { cellCenter } from '../../src/core/grid';
import { makeTextures } from '../../src/render/textures';

const w = createWorld(7);
const m = buildMazeMeshes(w, makeTextures());
m.group.updateMatrixWorld(true);

const fixedEdges = [...w.fixed.keys()].filter((e) => w.fixed[e] === 1);
const boxOf = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);
const insideXZ = (b: THREE.Box3, wall: WallBox, eps = 1e-6) =>
  b.min.x >= wall.minX - eps && b.max.x <= wall.maxX + eps && b.min.z >= wall.minZ - eps && b.max.z <= wall.maxZ + eps;
const instancePos = (mesh: THREE.InstancedMesh, i: number) => {
  const mat = new THREE.Matrix4();
  mesh.getMatrixAt(i, mat);
  return new THREE.Vector3().setFromMatrixPosition(mat);
};

test('mesh counts match the world', () => {
  expect(m.fixed.count).toBe([...w.fixed].filter((v) => v === 1).length);
  expect(m.boundary.count).toBe(4 * CONFIG.GRID); // one wall per cell side on the grid's outer edge
  expect(m.shift).toHaveLength(w.shiftWalls.length);
  expect(m.grooves).toHaveLength(w.shiftWalls.length);
  expect(m.gateLeaves).toHaveLength(8);
  expect(m.vaultDoors).toHaveLength(2);
});

describe('maze meshes', () => {
  test('fixed walls sit on their edges, tinted by sector, the Yard neutral', () => {
    const c = new THREE.Color();
    fixedEdges.forEach((e, i) => {
      const p = instancePos(m.fixed, i);
      expect(p.x).toBeCloseTo(edgeCenter(e).x);
      expect(p.z).toBeCloseTo(edgeCenter(e).z);
      m.fixed.getColorAt(i, c);
      const [a, b] = edgeCells(e);
      if (isYard(a) || isYard(b)) expect(SECTORS.map((s) => s.wallColor)).not.toContain(c.getHex());
      else expect(c.getHex()).toBe(SECTORS[sectorOfCell(a)].wallColor);
    });
  });

  test('walls tower WALL_H', () => {
    const b = boxOf(m.fixed);
    expect(b.min.y).toBeCloseTo(0);
    expect(b.max.y).toBeCloseTo(CONFIG.WALL_H);
  });

  test('boundary walls ring the grid', () => {
    const half = (CONFIG.GRID * CONFIG.CELL) / 2;
    for (let i = 0; i < m.boundary.count; i++) {
      const p = instancePos(m.boundary, i);
      expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeCloseTo(half);
    }
  });

  test('shift walls stand on edges[0], their grooves span both edges', () => {
    w.shiftWalls.forEach((sw, i) => {
      const at = edgeCenter(sw.edges[0]);
      expect(m.shift[i].position.x).toBeCloseTo(at.x);
      expect(m.shift[i].position.z).toBeCloseTo(at.z);
      expect(insideXZ(boxOf(m.shift[i]), edgeBox(sw.edges[0]))).toBe(true);

      const g = boxOf(m.grooves[i]);
      const other = edgeCenter(sw.edges[1]);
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
    expect(at.y).toBeGreaterThan(CONFIG.WALL_H - 2);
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
    const geo = m.fixed.geometry;
    geo.computeBoundingBox();
    fixedEdges.forEach((e, i) => {
      const mat = new THREE.Matrix4();
      m.fixed.getMatrixAt(i, mat);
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

describe('R17: vault glyphs', () => {
  test('one glyph per vault, high over the door on its outer face, with its own shared material', () => {
    expect(m.vaultGlyphs).toHaveLength(w.vaults.length);
    w.vaults.forEach((v, i) => {
      const g = m.vaultGlyphs[i];
      const at = g.group.getWorldPosition(new THREE.Vector3());
      const door = edgeCenter(v.door), inside = cellCenter(v.cell);
      expect(at.y).toBeGreaterThan(CONFIG.WALL_H - 2);
      expect(at.y).toBeLessThan(CONFIG.WALL_H);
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
