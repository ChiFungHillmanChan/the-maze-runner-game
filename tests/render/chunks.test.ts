import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { CELL_COUNT, N, cellCenter, cellXY } from '../../src/core/grid';
import { CHUNK, chunkCount, chunkOfCell, chunkOfPoint, chunkedInstances } from '../../src/render/chunks';

describe('chunks', () => {
  test('every cell has one chunk, chunks tile the grid', () => {
    expect(CHUNK).toBe(16);
    expect(chunkCount).toBe(Math.ceil(N / CHUNK) ** 2);
    const cells = new Map<number, number[]>();
    for (let c = 0; c < CELL_COUNT; c++) {
      const k = chunkOfCell(c);
      expect(Number.isInteger(k)).toBe(true);
      expect(k).toBeGreaterThanOrEqual(0);
      expect(k).toBeLessThan(chunkCount);
      cells.set(k, [...(cells.get(k) ?? []), c]);
    }
    expect(cells.size).toBe(chunkCount); // none empty
    for (const list of cells.values()) {
      const xs = list.map((c) => cellXY(c)[0]), ys = list.map((c) => cellXY(c)[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      // A full square of cells, starting on a CHUNK boundary: CHUNK wide, or cut short by the grid's far edge.
      expect(list).toHaveLength((x1 - x0 + 1) * (y1 - y0 + 1));
      expect(x0 % CHUNK).toBe(0);
      expect(y0 % CHUNK).toBe(0);
      expect(x1 - x0 + 1).toBe(Math.min(CHUNK, N - x0));
      expect(y1 - y0 + 1).toBe(Math.min(CHUNK, N - y0));
    }
  });

  test('a point lies in the chunk of the cell under it; points just off the grid fall in the edge chunk', () => {
    for (let c = 0; c < CELL_COUNT; c += 97) {
      const p = cellCenter(c);
      expect(chunkOfPoint(p.x, p.z)).toBe(chunkOfCell(c));
      expect(chunkOfPoint(p.x + 1.9, p.z - 1.9)).toBe(chunkOfCell(c));
    }
    const half = (N * CONFIG.CELL) / 2;
    expect(chunkOfPoint(-half - 0.3, -half - 0.3)).toBe(chunkOfCell(0));
    expect(chunkOfPoint(half + 0.3, half + 0.3)).toBe(chunkOfCell(CELL_COUNT - 1));
  });
});

describe('chunkedInstances', () => {
  const geo = new THREE.BoxGeometry(1, 2, 1);
  const mat = new THREE.MeshStandardMaterial();
  /** One instance on every 37th cell centre, raised by its index, tinted by its index. */
  const cells = Array.from({ length: Math.ceil(CELL_COUNT / 37) }, (_, i) => i * 37);
  const built = chunkedInstances(geo, mat, cells.length, (i, o) => {
    const p = cellCenter(cells[i]);
    o.position.set(p.x, i * 0.01, p.z);
    return 0x010000 * (i % 200);
  }, { name: 'probe', castShadow: true });

  test('one mesh per chunk that holds any instance, each instance once, in the chunk under it', () => {
    const chunks = new Set(cells.map(chunkOfCell));
    expect(built.meshes).toHaveLength(chunks.size);
    expect(built.meshes.reduce((n, m) => n + m.count, 0)).toBe(cells.length);
    expect(built.at).toHaveLength(cells.length);
    const seen = new Set<string>();
    /** Per mesh, the chunks its instances lie in. */
    const chunksOf = new Map<number, Set<number>>();
    const mtx = new THREE.Matrix4(), p = new THREE.Vector3(), col = new THREE.Color();
    cells.forEach((cell, i) => {
      const { chunk, index } = built.at[i];
      seen.add(`${chunk}:${index}`);
      chunksOf.set(chunk, (chunksOf.get(chunk) ?? new Set<number>()).add(chunkOfCell(cell)));
      const mesh = built.meshes[chunk];
      mesh.getMatrixAt(index, mtx);
      p.setFromMatrixPosition(mtx);
      const c = cellCenter(cell);
      expect([p.x, p.y, p.z].map((v) => v.toFixed(3))).toEqual([c.x, i * 0.01, c.z].map((v) => v.toFixed(3)));
      mesh.getColorAt(index, col);
      expect(col.getHex()).toBe(0x010000 * (i % 200));
      expect(chunkOfPoint(p.x, p.z)).toBe(chunkOfCell(cell));
    });
    expect(seen.size).toBe(cells.length);
    // Every instance of a mesh is in that mesh's own chunk, and no two meshes share one.
    for (const s of chunksOf.values()) expect(s.size).toBe(1);
    expect(new Set([...chunksOf.values()].map((s) => [...s][0])).size).toBe(built.meshes.length);
  });

  test('each mesh shares the geometry and material, takes the flags, and has a bounding sphere round its instances', () => {
    const mtx = new THREE.Matrix4(), p = new THREE.Vector3();
    built.meshes.forEach((mesh) => {
      expect(mesh.geometry).toBe(geo);
      expect(mesh.material).toBe(mat);
      expect(mesh.castShadow).toBe(true);
      expect(mesh.receiveShadow).toBe(false);
      expect(mesh.name.startsWith('probe')).toBe(true);
      expect(mesh.boundingSphere).not.toBeNull();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, mtx);
        p.setFromMatrixPosition(mtx);
        expect(mesh.boundingSphere!.containsPoint(p)).toBe(true);
      }
      // A chunk's sphere stays about the size of a chunk, so the ones off screen are culled.
      expect(mesh.boundingSphere!.radius).toBeLessThan(CHUNK * CONFIG.CELL);
    });
  });

  test('no colour callback result leaves the meshes untinted', () => {
    const plain = chunkedInstances(geo, mat, 3, (i, o) => {
      o.position.set(i, 0, 0);
    }, { name: 'plain' });
    for (const m of plain.meshes) expect(m.instanceColor).toBeNull();
  });
});
