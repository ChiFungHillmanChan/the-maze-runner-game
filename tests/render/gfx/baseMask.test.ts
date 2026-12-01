import { expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { BASE_PATHS, BASE_PROPS, BASE_WALL_FACE, TREES, footprint, winchBox, type BaseBox } from '../../../src/core/baseLayout';
import { MASK_SPAN, MASK_TEXELS, TRUNK_CLEAR, TRUNK_R, WALL_FOOT, YARD_HALF, grassGrows, grassShare } from '../../../src/render/gfx/paint/baseMask';
import { COURSE } from '../../../src/people/runnerPlaces';
import { SETS, setKey } from '../../../src/render/gfx/paint/sets';
import { paintAll, paintShape } from '../../../src/render/gfx/painters';
import { fnv } from '../texturePins';

const centreOf = (r: BaseBox): [number, number] => [(r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2];
const fire = BASE_PROPS.find((p) => p.kind === 'campfire')!;

test('no grass where people walk, build, farm or burn', () => {
  for (const r of BASE_PATHS) expect(grassShare(...centreOf(r))).toBe(0);
  for (const p of BASE_PROPS.filter((q) => q.solid || q.kind === 'field')) expect(grassShare(p.x, p.z), p.id).toBe(0);
  expect(grassShare(fire.x + 3, fire.z)).toBe(0);
});

test('none on any prop, solid or not, nor round it: its footprint grown by 0.25 m, the pen\'s by 0.3 m (P7)', () => {
  expect(BASE_PROPS.some((p) => !p.solid && p.kind !== 'field')).toBe(true); // the shelter and the herb bed
  for (const p of BASE_PROPS) {
    const b = footprint(p), grow = (p.kind === 'pen' ? 0.3 : 0.25) - 0.01;
    expect(grassShare(p.x, p.z), p.id).toBe(0);
    for (const x of [b.minX - grow, p.x, b.maxX + grow]) {
      for (const z of [b.minZ - grow, p.z, b.maxZ + grow]) expect(grassShare(x, z), `${p.id} at ${x}, ${z}`).toBe(0);
    }
  }
  // The hatch's winch, which stands beyond the hatch's footprint, is bare round it too.
  const w = winchBox(), wg = 0.25 - 0.01;
  for (const x of [w.minX - wg, (w.minX + w.maxX) / 2, w.maxX + wg]) {
    for (const z of [w.minZ - wg, (w.minZ + w.maxZ) / 2, w.maxZ + wg]) expect(grassShare(x, z), `winch at ${x}, ${z}`).toBe(0);
  }
  // Each path, end to end and side to side, less the 0.4 m its ragged edge may bite back.
  for (const r of BASE_PATHS) {
    for (const x of [r.minX + 0.41, (r.minX + r.maxX) / 2, r.maxX - 0.41]) {
      for (const z of [r.minZ + 0.41, (r.minZ + r.maxZ) / 2, r.maxZ - 0.41]) expect(grassShare(x, z)).toBe(0);
    }
  }
  for (let a = 0; a < 16; a++) {
    const t = (a / 16) * Math.PI * 2;
    expect(grassShare(fire.x + 3.49 * Math.cos(t), fire.z + 3.49 * Math.sin(t))).toBe(0);
  }
});

test('none outside the yard; plenty inside', () => {
  expect(grassShare(YARD_HALF + 1, 0)).toBe(0);
  expect(grassShare(0, -YARD_HALF - 1)).toBe(0);
  expect(grassShare(-YARD_HALF - 0.01, -30)).toBe(0);
  expect(grassShare(Number.NaN, 10)).toBe(0);
  let grown = 0, all = 0;
  for (let x = -YARD_HALF + 1; x < YARD_HALF; x += 2) {
    for (let z = -YARD_HALF + 1; z < YARD_HALF; z += 2) {
      all++;
      if (grassShare(x, z) >= 0.5) grown++;
    }
  }
  expect(grown / all).toBeGreaterThan(0.4);
  expect(MASK_SPAN).toBeGreaterThanOrEqual(2 * YARD_HALF);
});

test('the yard is the square maze.ts lays its grass on, out to the middle of the base\'s walls', () => {
  expect(YARD_HALF).toBe(((CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1) * CONFIG.CELL) / 2);
  expect(YARD_HALF).toBeCloseTo(BASE_WALL_FACE + CONFIG.WALL_T / 2, 9);
});

test("none at the foot of the base's walls: a ragged margin of 0.3 to 1.1 m, a texel or two of the mask, on all four sides", () => {
  expect(WALL_FOOT).toBe(0.7);
  // Clear of the paths (the cross paths run out through the gates) and of everything built: the open yard by each wall.
  // The runner test's start line lies across its course by one wall, and is bare for its own sake.
  const onStartLine = (x: number, z: number): boolean => Math.abs(x - COURSE.startX) <= 1.2 && Math.abs(z - COURSE.line) <= CONFIG.RUNNER_TEST.halfWidth + 1.2;
  const along: number[] = [];
  for (let a = 8; a <= BASE_WALL_FACE - 4; a += 0.37) along.push(a, -a);
  let bare = 0, grown = 0;
  for (const a of along) {
    for (const [x, z] of [[BASE_WALL_FACE, a], [-BASE_WALL_FACE, a], [a, BASE_WALL_FACE], [a, -BASE_WALL_FACE]] as const) {
      const inward = (d: number): [number, number] => [x - Math.sign(x) * (Math.abs(x) === BASE_WALL_FACE ? d : 0), z - Math.sign(z) * (Math.abs(z) === BASE_WALL_FACE ? d : 0)];
      // Never against the stone, nor within the least of the margin; always grown again past the most of it.
      for (const d of [0, 0.1, 0.29]) expect(grassShare(...inward(d)), `${d} m in from the wall at ${x}, ${z}`).toBe(0);
      const [mx, mz] = inward(0.7);
      if (grassShare(mx, mz) === 0) bare++;
      else grown++;
      const [fx, fz] = inward(1.11);
      if (!onStartLine(fx, fz) && !BASE_PATHS.some((r) => fx >= r.minX - 0.4 && fx <= r.maxX + 0.4 && fz >= r.minZ - 0.4 && fz <= r.maxZ + 0.4)) {
        expect(grassShare(fx, fz), `1.11 m in from the wall at ${x}, ${z}`).toBeGreaterThan(0);
      }
    }
  }
  // Ragged: at the margin's middle the foot is bare at some spots and grown at others.
  expect(bare).toBeGreaterThan(along.length / 2);
  expect(grown).toBeGreaterThan(along.length / 2);
  // In the mask's texels (0.625 m, the outermost centred 0.3125 m in from the wall's middle): the row against the wall is
  // always bare, the third never is for the wall's sake.
  const T = MASK_SPAN / MASK_TEXELS;
  for (const a of along) {
    expect(grassShare(YARD_HALF - T / 2, a)).toBe(0);
    expect(grassShare(a, -(YARD_HALF - T / 2))).toBe(0);
    if (!onStartLine(YARD_HALF - 2.5 * T, a)) expect(grassShare(YARD_HALF - 2.5 * T, a), `third texel in, east wall at ${a}`).toBeGreaterThan(0);
  }
});

test('grassGrows is grassShare over none, everywhere: the same answer without the patches', () => {
  let s = 20261201, grown = 0, none = 0;
  const rnd = (): number => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let k = 0; k < 60_000; k++) {
    const x = (rnd() - 0.5) * (MASK_SPAN - 10), z = (rnd() - 0.5) * (MASK_SPAN - 10), g = grassShare(x, z) > 0;
    expect(grassGrows(x, z)).toBe(g);
    if (g) grown++;
    else none++;
  }
  expect(grown).toBeGreaterThan(20_000);
  expect(none).toBeGreaterThan(10_000);
  expect(grassGrows(Number.NaN, 0)).toBe(false);
});

/** Whether the mask's texel (x, z) stands in comes within `r` of (cx, cz): the texel's square, MASK_SPAN / 256 a side. */
function texelWithin(x: number, z: number, cx: number, cz: number, r: number): boolean {
  const T = MASK_SPAN / MASK_TEXELS, x0 = Math.floor(x / T) * T, z0 = Math.floor(z / T) * T;
  return Math.hypot(Math.max(x0 - cx, 0, cx - x0 - T), Math.max(z0 - cz, 0, cz - z0 - T)) <= r;
}

test('half height by a trunk, none where its texel reaches the trunk\'s circle; elsewhere 0.55 to 1, in patches about 6 m across', () => {
  const near = TREES.filter((t) => TREES.every((o) => o === t || Math.hypot(o.x - t.x, o.z - t.z) > 3));
  expect(near.length).toBeGreaterThan(10);
  for (const t of near.slice(0, 10)) {
    const r = (TRUNK_CLEAR * t.r) / TRUNK_R;
    expect(grassShare(t.x, t.z)).toBe(0);
    for (const [dx, dz] of [[1.1, 0], [0, -0.5], [0, 0.9], [-0.7, 0.7]]) {
      expect(grassShare(t.x + dx, t.z + dz), `${dx}, ${dz} off a trunk`).toBe(texelWithin(t.x + dx, t.z + dz, t.x, t.z, r) ? 0 : 0.5);
    }
    expect(grassShare(t.x - 1.3, t.z)).toBeGreaterThanOrEqual(0.55);
  }
  // Away from everything: the open grass east of the bell tower's row is all patches.
  const seen: number[] = [];
  for (let x = -66; x <= -10; x += 0.5) {
    const s = grassShare(x, 66);
    if (s === 0) continue;
    expect(s).toBeGreaterThanOrEqual(0.55);
    expect(s).toBeLessThanOrEqual(1);
    seen.push(s);
  }
  expect(seen.length).toBeGreaterThan(80);
  expect(Math.max(...seen) - Math.min(...seen)).toBeGreaterThan(0.2); // patches, not one height
  // About 6 m across: neighbours half a metre apart differ little, and 6 m apart differ more.
  const step = (d: number) => {
    let sum = 0, n = 0;
    for (let x = -66; x + d <= -10; x += 0.5) {
      const a = grassShare(x, 66), b = grassShare(x + d, 66);
      if (a && b) { sum += Math.abs(a - b); n++; }
    }
    return sum / n;
  };
  expect(step(0.5)).toBeLessThan(0.04);
  expect(step(6)).toBeGreaterThan(2 * step(0.5));
});

test("a path's edge is ragged by up to 0.4 m: 0.3 m out the grass is sometimes gone, 0.3 m in it sometimes grows", () => {
  // Both long edges of the north-south cross path, north of the east-west one: nothing else stands within metres.
  const cross = BASE_PATHS[0];
  expect(cross.maxZ - cross.minZ).toBeGreaterThan(100);
  for (const [edge, out] of [[cross.minX, -1], [cross.maxX, 1]] as const) {
    const outside: number[] = [], inside: number[] = [];
    for (let z = -66; z <= -9; z += 0.5) {
      expect(grassShare(edge + out * 1, z), `${edge}, ${z}: clear of all else`).toBeGreaterThan(0);
      outside.push(grassShare(edge + out * 0.3, z));
      inside.push(grassShare(edge - out * 0.3, z));
    }
    for (const [side, shares] of [['outside', outside], ['inside', inside]] as const) {
      expect(shares.filter((s) => s === 0).length, `${edge} ${side}: none`).toBeGreaterThan(5);
      expect(shares.filter((s) => s > 0).length, `${edge} ${side}: some`).toBeGreaterThan(5);
    }
  }
});

test('the same share at the same spot, every time', () => {
  for (const [x, z] of [[3.3, -21.7], [-40, -40], [55.5, 10.25], [-12, 61]]) expect(grassShare(x, z)).toBe(grassShare(x, z));
});

test('the mask texture is grassShare, texel by texel', () => {
  const px = paintAll('basemask@256');
  const at = (x: number, z: number) =>
    px[(Math.floor((z / MASK_SPAN + 0.5) * 256) * 256 + Math.floor((x / MASK_SPAN + 0.5) * 256)) * 4];
  expect(setKey('basemask', 'low')).toBe('basemask@256');
  expect(setKey('basemask', 'high')).toBe('basemask@256');
  expect(paintShape('basemask@256')).toEqual({ w: 256, h: 256, maps: 1 });
  expect(at(YARD_HALF + 4, 0)).toBe(0);
  expect(at(fire.x, fire.z)).toBe(0);
  // Every texel is the share at its centre, in every channel, and opaque.
  for (let j = 0; j < 256; j += 7) {
    for (let i = 0; i < 256; i += 5) {
      const s = grassShare(((i + 0.5) / 256 - 0.5) * MASK_SPAN, ((j + 0.5) / 256 - 0.5) * MASK_SPAN), k = (j * 256 + i) * 4;
      const want = Math.round(s * 255);
      expect([px[k], px[k + 1], px[k + 2], px[k + 3]]).toEqual([want, want, want, 255]);
    }
  }
  // It holds numbers, so no colour space; and it stands in as no grass, so nothing grows on a path, a floor or out in
  // the maze before it is painted.
  expect(SETS.basemask).toMatchObject({ kind: 'texels', maps: 1, size: 256, fixed: true, data: true, metres: MASK_SPAN });
  expect([...SETS.basemask.flat]).toEqual([0, 0, 0]);
  // Its bytes, pinned: a browser keeps them under the key and PAINT_VERSION (paintCache), so moving this pin needs a
  // PAINT_VERSION bump, or a changed mask is served stale.
  expect(fnv(px)).toBe(BASEMASK_PIN);
});

/**
 * basemask@256's bytes. Re-pinned by Task 11 (the fire's clear raised to 3.8 m for its seats, and a clear circle round each
 * trunk) with PAINT_VERSION still 2, by the controller's ruling: nothing in the game asks for the mask yet. Re-pinned by
 * Task 13 with PAINT_VERSION 4 (the runner test's start line cleared): the game's base reads the mask now. Re-pinned by
 * the ground pass with PAINT_VERSION 5 (no grass at the foot of the base's walls, WALL_FOOT): the only texels that moved
 * are the two rows inside each wall (a scratch run compared the share with the one before at 465,000 spots: the same
 * everywhere further in).
 */
const BASEMASK_PIN = 1267615354;
