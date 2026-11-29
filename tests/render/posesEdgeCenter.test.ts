import { afterEach, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { DIRS, cellCenter, edgeCells, edgeCenter, edgeIsVertical } from '../../src/core/grid';
import { planThrough } from '../../src/core/layout';
import { gatePoseAt, shiftPoseAt } from '../../src/core/timeline';
import { WALL_LENGTH, gateLeafCenter, shiftWallCenter } from '../../src/core/wallBoxes';
import { createWorld } from '../../src/core/world';
import { applyPoses, buildMazeMeshes } from '../../src/render/maze';
import { makeTextures } from '../../src/render/textures';

// The poses' per-frame path asks edgeCenter, which hands back a new object each call, for nothing: every importer of
// core/grid here gets it wrapped in a spy that counts its calls.
vi.mock('../../src/core/grid', async (actual) => {
  const grid = await actual<typeof import('../../src/core/grid')>();
  return { ...grid, edgeCenter: vi.fn(grid.edgeCenter) };
});

afterEach(() => vi.mocked(edgeCenter).mockClear());

/** An edge's world midpoint from edgeCells and cellCenter alone: the poses below are pinned to it. */
function midpoint(e: number): { x: number; z: number } {
  const [a, b] = edgeCells(e);
  const ca = cellCenter(a), cb = cellCenter(b);
  return { x: (ca.x + cb.x) / 2, z: (ca.z + cb.z) / 2 };
}

/** Night 1 and dusk and dawn about it: every wave slides walls, and the gates close and open. */
const FRAMES: TimePoint[] = [
  { day: 1, phase: 'day', t: 10 },
  ...[0.2, 0.5, 0.9].map((u): TimePoint => ({ day: 1, phase: 'dusk', t: CONFIG.DUSK - CONFIG.GATE_CLOSE * (1 - u) })),
  ...CONFIG.WAVE_TIMES.flatMap((t0) => [0.1, 0.5, 0.9].map((u): TimePoint => ({ day: 1, phase: 'night', t: t0 + CONFIG.SHIFT_DURATION * u }))),
  ...[0.3, 0.7].map((u): TimePoint => ({ day: 1, phase: 'dawn', t: CONFIG.GATE_CLOSE * u })),
];

test('applyPoses asks edgeCenter for nothing across frames, and every shift wall and gate leaf stands where it did', () => {
  const w = createWorld(7);
  planThrough(w, 1);
  const m = buildMazeMeshes(w, makeTextures());
  vi.mocked(edgeCenter).mockClear(); // the build's own calls are not the frame's
  let slid = 0, swung = 0;
  for (const tp of FRAMES) {
    applyPoses(m, w, tp, 1);
    expect(vi.mocked(edgeCenter), `${tp.phase} ${tp.t}`).not.toHaveBeenCalled();
    const shift = shiftPoseAt(w, tp);
    for (const sw of w.shiftWalls) {
      const a = midpoint(sw.edges[0]), b = midpoint(sw.edges[1]), u = shift[sw.id];
      if (u > 0 && u < 1) slid++;
      expect(m.pieces.shift[sw.id]).toMatchObject({ x: a.x + (b.x - a.x) * u, y: 0, z: a.z + (b.z - a.z) * u });
    }
    const gate = gatePoseAt(tp);
    if (gate > 0 && gate < 1) swung++;
    DIRS.forEach((d, i) => {
      const e = w.base.gateEdges[d], c = midpoint(e);
      ([-1, 1] as const).forEach((side, k) => {
        const offset = side * (WALL_LENGTH / 4 + (1 - gate) * (WALL_LENGTH / 2));
        const want = edgeIsVertical(e) ? { x: c.x, z: c.z + offset } : { x: c.x + offset, z: c.z };
        expect(m.pieces.gateLeaves[2 * i + k]).toMatchObject({ ...want, y: 0 });
        expect(m.gateLeaves[2 * i + k].position).toMatchObject({ ...want, y: 0 });
      });
    });
  }
  expect(slid).toBeGreaterThan(0); // the frames caught walls mid-slide
  expect(swung).toBeGreaterThan(0); // and the gates mid-swing
});

test('shiftWallCenter and gateLeafCenter, which collision also asks every step, ask edgeCenter for nothing, and each answer is an object of its own', () => {
  const w = createWorld(7);
  vi.mocked(edgeCenter).mockClear(); // the world's own calls are not these functions'
  const sw = w.shiftWalls[0], e = w.base.gateEdges.N;
  const first = shiftWallCenter(sw, 0.25), again = shiftWallCenter(sw, 0.75);
  const leafA = gateLeafCenter(e, -1, 0.5), leafB = gateLeafCenter(e, 1, 0.5);
  expect(vi.mocked(edgeCenter)).not.toHaveBeenCalled();
  // Nothing scratch leaks out: an earlier answer is not overwritten by a later call.
  expect(first).not.toBe(again);
  expect(first).toEqual(shiftWallCenter(sw, 0.25));
  expect(leafA).not.toBe(leafB);
  expect(leafA).toEqual(gateLeafCenter(e, -1, 0.5));
});
