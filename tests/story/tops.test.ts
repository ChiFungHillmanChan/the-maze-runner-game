import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { EDGE_COUNT, MID, N, V_EDGES, cellIdx } from '../../src/core/grid';
import type { ShiftWall } from '../../src/core/shiftWalls';
import { RAISE } from '../../src/story/climbRoute';
import { WHITE_RING, faceAhead, isWhite, rideOf, stepTop, topAt, wallTopY, type TopWorld } from '../../src/story/tops';

const H = CONFIG.WALL_H, C = CONFIG.CELL;
/** The wall under row `y`'s cell `x` (between rows y and y + 1): its top runs along x at z = (y + 0.5 - MID) * C. */
const hEdge = (x: number, y: number): number => V_EDGES + y * N + x;
/** The wall east of cell (x, y): its top runs along z at x = (x + 0.5 - MID) * C. */
const vEdge = (x: number, y: number): number => y * (N - 1) + x;
const X = (gx: number): number => (gx - MID) * C, Z = X;

function world(edges: number[], over: Partial<TopWorld> = {}): TopWorld {
  const fixed = new Uint8Array(EDGE_COUNT);
  for (const e of edges) fixed[e] = 1;
  return { layout: { fixed, shiftWalls: [] }, pose: [], raised: false, pads: [], ...over };
}

describe('the tops are a second maze (spec §9.4)', () => {
  // Three walls in a row under row 70 at x = 70, 71, 72, and a gap at 73, then one at 74; a wall going south at 72's end.
  const w = world([hEdge(70, 70), hEdge(71, 70), hEdge(72, 70), hEdge(74, 70), vEdge(72, 71)]);
  const lineZ = Z(70.5);

  test('a top is 0.6 m wide: a step off its side is put back on it', () => {
    const p = { x: X(70), z: lineZ + 1 };
    expect(stepTop(w, p, H)?.id).toBe(`e${hEdge(70, 70)}`);
    expect(p.z).toBeCloseTo(lineZ + CONFIG.WALL_T / 2);
  });

  test('you walk along a run of walls, and stop at a gap: a junction with no wall is a 4 m gap', () => {
    const p = { x: X(70), z: lineZ };
    for (let i = 0; i < 200; i++) {
      p.x += 0.1;
      expect(stepTop(w, p, H)).not.toBeNull();
      expect(p.z).toBeCloseTo(lineZ);
    }
    // The run ends 0.3 m past the last wall's corner: the gap before x = 74 is never crossed.
    expect(p.x).toBeCloseTo(X(72) + 2.3);
  });

  test('a corner joins: you turn off the run onto the wall going south', () => {
    const p = { x: X(72.5), z: lineZ };
    for (let i = 0; i < 30; i++) {
      p.z += 0.1;
      stepTop(w, p, H);
    }
    expect(p.z).toBeCloseTo(lineZ + 3);
    expect(p.x).toBeCloseTo(X(72.5));
  });

  test('only a top of your height holds you: none here at another height, and none where no wall is', () => {
    expect(topAt(w, X(70), lineZ, H)).not.toBeNull();
    expect(topAt(w, X(70), lineZ, H + RAISE)).toBeNull();
    expect(stepTop(w, { x: X(60), z: Z(60) }, H)).toBeNull();
  });
});

describe('heights by ring (spec §3, §9.3)', () => {
  test('white-model walls are the ring from 54 out; finished walls stand 2 m higher once raised, white ones never', () => {
    const edge = cellIdx(MID, MID), outer = cellIdx(MID + WHITE_RING, MID);
    expect(isWhite(edge)).toBe(false);
    expect(isWhite(outer)).toBe(true);
    expect(isWhite(cellIdx(MID + WHITE_RING - 1, MID), outer)).toBe(true);
    expect(wallTopY(false, false)).toBe(H);
    expect(wallTopY(false, true)).toBe(H + RAISE);
    expect(wallTopY(true, true)).toBe(H);
  });

  test('raised, a finished wall\'s top is at 32 m and the outer wall\'s at 30 m', () => {
    const w = world([hEdge(70, 70)], { raised: true });
    expect(topAt(w, X(70), Z(70.5), H + RAISE)?.finished).toBe(true);
    // The outer wall north of row 0.
    const top = topAt(w, X(10), Z(-0.5), H);
    expect(top?.white).toBe(true);
    expect(top?.id).toBe(`b${cellIdx(10, 0)}N`);
  });
});

describe('a shift wall carries you as it slides (spec §9.4)', () => {
  const sw: ShiftWall = { id: 0, sector: 0, edges: [hEdge(70, 70), hEdge(71, 70)] };
  const w: TopWorld = { layout: { fixed: new Uint8Array(EDGE_COUNT), shiftWalls: [sw] }, pose: [0], raised: false, pads: [] };

  test('its top is where its pose puts it, and a pose change moves you by as much', () => {
    expect(topAt(w, X(70), Z(70.5), H)?.id).toBe('s0');
    expect(topAt({ ...w, pose: [1] }, X(70) - 2, Z(70.5), H)).toBeNull();
    const d = rideOf(w, X(70), Z(70.5), H, [0], [0.5], { x: 0, z: 0 });
    expect(d.x).toBeCloseTo(C / 2);
    expect(d.z).toBeCloseTo(0);
    expect(rideOf(w, X(60), Z(60), H, [0], [0.5], { x: 9, z: 9 })).toEqual({ x: 0, z: 0 });
  });
});

describe('a stack\'s top is a pad', () => {
  test('a pad holds you at its height, within its square', () => {
    const w = world([], { pads: [{ id: 'k1', x: 0, z: 0, half: 0.5, y: 10, cell: 1 }] });
    const p = { x: 2, z: 0 };
    expect(stepTop(w, p, 10)?.id).toBe('k1');
    expect(p.x).toBeCloseTo(0.5);
  });
});

describe('a wall in front of you on the ground', () => {
  test('within reach and faced: its normal points back at you; turned away, or too far, there is none', () => {
    const walls = new Uint8Array(EDGE_COUNT);
    walls[hEdge(70, 70)] = 1; // south of cell (70, 70)
    const x = X(70), z = Z(70.5) - CONFIG.WALL_T / 2 - 0.6;
    const f = faceAhead(walls, x, z, Math.PI); // facing south
    expect(f).toMatchObject({ side: 'S', edge: hEdge(70, 70), nx: -0, nz: -1, white: false });
    expect(f!.dist).toBeCloseTo(0.6);
    expect(faceAhead(walls, x, z, 0)).toBeNull();
    expect(faceAhead(walls, x, Z(70), Math.PI)).toBeNull();
  });
});
