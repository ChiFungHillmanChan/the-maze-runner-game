import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { EDGE_COUNT, cellIdx, edgeBetween, edgeCells } from '../../src/core/grid';
import { ringDist } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import { buildMazeMeshes } from '../../src/render/maze';
import { CHECKER_SHARE, MISSING_RING, WHITE_WARM, checkerTexture, hash01, polygonTexture, ringLookOf, ringMaterials } from '../../src/render/ringLooks';
import { makeTextures } from '../../src/render/textures';
import { WHITE_RING } from '../../src/story/tops';

const MID = 77;
const wallAt = (ring: number): [number, number] => [cellIdx(MID + ring, MID), cellIdx(MID + ring, MID + 1)];

describe('the ring looks (render/ringLooks)', () => {
  test('stone inside 36, missing (or the checker) to 54, the white model past it and on the outer wall', () => {
    expect(ringLookOf(...wallAt(10), 7, 1)).toBe('stone');
    expect(ringLookOf(...wallAt(MISSING_RING - 1), 7, 1)).toBe('stone');
    expect(['missing', 'checker']).toContain(ringLookOf(...wallAt(MISSING_RING), 7, 1));
    expect(ringLookOf(...wallAt(WHITE_RING), 7, 1)).toBe('white');
    expect(ringLookOf(cellIdx(MID, MID), -1, 7, 1)).toBe('white');
    expect(ringDist(wallAt(MISSING_RING)[0])).toBe(MISSING_RING);
  });

  test('about CHECKER_SHARE of the missing ring shows the checker, the same every run', () => {
    let n = 0, checker = 0;
    for (let e = 0; e < EDGE_COUNT; e += 3) {
      const [a, b] = edgeCells(e), r = Math.max(ringDist(a), ringDist(b));
      if (r < MISSING_RING || r >= WHITE_RING) continue;
      n++;
      if (ringLookOf(a, b, 7, e) === 'checker') checker++;
    }
    expect(checker / n).toBeGreaterThan(CHECKER_SHARE * 0.7);
    expect(checker / n).toBeLessThan(CHECKER_SHARE * 1.3);
    expect(hash01(7, 123)).toBe(hash01(7, 123));
    expect(hash01(7, 123)).not.toBe(hash01(8, 123));
  });

  test('the textures: pink and black squares; white with grey polygon edges; the materials made once', () => {
    const c = checkerTexture(), d = c.image.data as Uint8Array;
    expect([d[0], d[1], d[2]]).toEqual([0xff, 0x5c, 0xb4]);
    expect(d[4]).toBeLessThan(20);
    expect(c.magFilter).toBe(THREE.NearestFilter);
    const p = polygonTexture(), q = p.image.data as Uint8Array;
    expect(q[0]).toBeLessThan(200); // a corner sits on an edge
    expect(q[(5 * 32 + 9) * 4]).toBeGreaterThan(230); // inside a polygon
    expect(ringMaterials()).toBe(ringMaterials());
    expect(ringMaterials().checker.map).not.toBeNull();
  });

  // Beta 15c: the white model read grey-blue in its shade (the day's sky light on a pure white); a hair warm, it reads clay-white.
  test("the white model's tint is a hair warm: red over green over blue, all near full", () => {
    const c = ringMaterials().white.color.getHex(THREE.SRGBColorSpace);
    expect(c).toBe(WHITE_WARM);
    const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(0xd8);
  });

  test('the maze lays each wall in its look, and lists every instance by edge and outer side', () => {
    const w = createWorld(7), m = buildMazeMeshes(w, makeTextures()), mats = ringMaterials();
    const fixed = [...w.fixed.keys()].filter((e) => w.fixed[e] === 1);
    expect(m.walls.edge.size).toBe(fixed.length);
    expect(m.walls.side.size).toBe(4 * 155);
    const seen = new Set<string>();
    for (const e of fixed) {
      const r = m.walls.edge.get(e)!, [a, b] = edgeCells(e);
      expect(r.look).toBe(ringLookOf(a, b, w.seed, e));
      const want = r.look === 'missing' ? mats.missing : r.look === 'checker' ? mats.checker : r.look === 'white' ? mats.white : m.fixed[0].material;
      expect(r.mesh.material).toBe(want);
      const pos = new THREE.Vector3().setFromMatrixPosition(r.matrix);
      const key = `${pos.x.toFixed(2)},${pos.z.toFixed(2)}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
    for (const r of m.walls.side.values()) expect(r.look).toBe('white');
    expect(m.walls.edge.get(edgeBetween(...wallAt(5)))?.look ?? 'stone').toBe('stone');
  });
});
