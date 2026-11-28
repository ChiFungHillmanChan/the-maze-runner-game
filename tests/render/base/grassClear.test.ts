import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { BASE_PROPS, TREES } from '../../../src/core/baseLayout';
import { COURSE } from '../../../src/people/runnerPlaces';
import { PLACE_SLOTS, placeSpot } from '../../../src/people/places';
import { SEAT } from '../../../src/render/characters';
import { BLADE, grownShare, maskTexel, maskUv } from '../../../src/render/base/pure/grassField';
import { Solid } from '../../../src/render/base/solid';
import { TRUNK_R as TREES_TRUNK_R } from '../../../src/render/base/trees';
import { addSeats } from '../../../src/render/base/yard';
import { FIRE_CLEAR, MASK_TEXELS, TRUNK_CLEAR, TRUNK_R, grassShare } from '../../../src/render/gfx/paint/baseMask';
import { SETS } from '../../../src/render/gfx/paint/sets';
import { paintAll } from '../../../src/render/gfx/painters';
import { LINE_W } from '../../../src/render/runnerProps';

// Where the composed base's grass must not stand (Task 11's carried fixes): through the fire's seats, or through a trunk.
// Read from the painted mask as the grass's vertex shader reads it (grassField's grownShare: none where its own texel is
// bare, else the cut of the filtered share), so what is tested is what is drawn.

const N = MASK_TEXELS;
const MASK = paintAll(`basemask@${N}`);
const texel = (i: number, j: number): number => MASK[(((j % N) + N) % N * N + (((i % N) + N) % N)) * 4] / 255;
/** The mask's share at (x, z), filtered (bilinear at LOD 0, between texel middles). */
function sampled(x: number, z: number): number {
  const { u, v } = maskUv(x, z), su = u * N - 0.5, sv = v * N - 0.5, i = Math.floor(su), j = Math.floor(sv), fu = su - i, fv = sv - j;
  const top = texel(i, j) * (1 - fu) + texel(i + 1, j) * fu, bottom = texel(i, j + 1) * (1 - fu) + texel(i + 1, j + 1) * fu;
  return top * (1 - fv) + bottom * fv;
}
/** The share a blade standing at (x, z) grows at: 0 is no blade. */
const grows = (x: number, z: number): number => {
  const t = maskTexel(x, z, N);
  return grownShare(texel(t.i, t.j), sampled(x, z));
};

/** One seat log in plan: its middle, its long axis (a unit vector), and its half length and half width along and across it. */
interface Log { cx: number; cz: number; ax: number; az: number; half: number; across: number }

/** The fire's seat logs as addSeats builds them, each read from its own vertices: grouped by the nearest seat's middle. */
function seatLogs(): Log[] {
  const s = new Solid();
  addSeats(s);
  const [mesh] = s.meshes({ plaster: null!, wood: new THREE.MeshBasicMaterial(), tile: null!, thatch: null!, stone: null!, glass: null! });
  expect(mesh.name).toBe('base:wood');
  const middles = Array.from({ length: PLACE_SLOTS.campfire }, (_, i) => {
    const sp = placeSpot('campfire', i);
    return { x: sp.x - Math.sin(sp.yaw) * SEAT.behind, z: sp.z + Math.cos(sp.yaw) * SEAT.behind };
  });
  const groups: [number, number][][] = middles.map(() => []);
  const pos = mesh.geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    let best = 0;
    middles.forEach((m, k) => { if (Math.hypot(x - m.x, z - m.z) < Math.hypot(x - middles[best].x, z - middles[best].z)) best = k; });
    groups[best].push([x, z]);
  }
  return groups.map((g) => {
    const cx = g.reduce((a, p) => a + p[0], 0) / g.length, cz = g.reduce((a, p) => a + p[1], 0) / g.length;
    let sxx = 0, szz = 0, sxz = 0;
    for (const [x, z] of g) { sxx += (x - cx) ** 2; szz += (z - cz) ** 2; sxz += (x - cx) * (z - cz); }
    const angle = 0.5 * Math.atan2(2 * sxz, sxx - szz), ax = Math.cos(angle), az = Math.sin(angle);
    let half = 0, across = 0;
    for (const [x, z] of g) {
      half = Math.max(half, Math.abs((x - cx) * ax + (z - cz) * az));
      across = Math.max(across, Math.abs(-(x - cx) * az + (z - cz) * ax));
    }
    return { cx, cz, ax, az, half, across };
  });
}

test('the mask is the size the grass reads it at, and the trunks are the forest\'s', () => {
  expect(SETS.basemask).toMatchObject({ size: MASK_TEXELS });
  expect(TRUNK_R).toBe(TREES_TRUNK_R);
  expect(TRUNK_CLEAR).toBe(0.4);
});

test('no blade stands through a seat of the fire: the seats reach past the old 3.5 m clear, and FIRE_CLEAR holds them', () => {
  const logs = seatLogs(), fire = BASE_PROPS.find((p) => p.kind === 'campfire')!;
  expect(logs).toHaveLength(PLACE_SLOTS.campfire);
  for (const l of logs) {
    expect(l.half).toBeGreaterThan(0.4); // an 0.85 m log, lying across the sitter's back
    expect(l.across).toBeLessThan(0.16);
  }
  // The outer ring's logs reach past 3.5 m (where the grass stopped before), and within FIRE_CLEAR.
  let reach = 0;
  for (const l of logs) {
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const x = l.cx + a * l.half * l.ax - b * l.across * l.az, z = l.cz + a * l.half * l.az + b * l.across * l.ax;
      reach = Math.max(reach, Math.hypot(x - fire.x, z - fire.z));
    }
  }
  expect(reach).toBeGreaterThan(3.5);
  expect(reach).toBeLessThan(FIRE_CLEAR - 0.1);
  // Every 1 cm over every log's footprint, its edges included: no blade.
  let worst = 0, n = 0;
  for (const l of logs) {
    for (let a = -l.half; a <= l.half + 1e-9; a += 0.01) {
      for (let b = -l.across; b <= l.across + 1e-9; b += 0.01) {
        worst = Math.max(worst, grows(l.cx + a * l.ax - b * l.az, l.cz + a * l.az + b * l.ax));
        n++;
      }
    }
  }
  expect(n).toBeGreaterThan(18 * 80 * 25);
  expect(worst).toBe(0);
});

test('no blade stands inside any trunk\'s circle: TRUNK_CLEAR × its scale, though a texel is wider than the circle', () => {
  let worst = 0, n = 0;
  for (const t of TREES) {
    const r = (TRUNK_CLEAR * t.r) / TRUNK_R;
    expect(r).toBeGreaterThan(t.r); // past the bark
    for (let x = -r; x <= r; x += 0.02) {
      for (let z = -r; z <= r; z += 0.02) {
        if (x * x + z * z > r * r) continue;
        worst = Math.max(worst, grows(t.x + x, t.z + z));
        n++;
      }
    }
    // And grassShare says so where it is painted: at the middle of the texel each trunk stands in.
    expect(grassShare(t.x, t.z)).toBe(0);
  }
  expect(n).toBeGreaterThan(TREES.length * 1000);
  expect(worst).toBe(0);
});

test('the forest keeps its grass: half height in the trunks\' shade, where the texel is clear of the trunk', () => {
  let shaded = 0, grown = 0;
  for (const t of TREES) {
    for (const [dx, dz] of [[1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1]]) {
      shaded++;
      if (grows(t.x + dx, t.z + dz) > 0) grown++;
    }
  }
  // Most spots 1.1 m from a trunk still grow (the rest stand in a texel that reaches a trunk's circle).
  expect(grown / shaded).toBeGreaterThan(0.5);
});

test('no blade stands on the runner test\'s start line: within its half-width and a blade\'s bend of it (the player\'s guide)', () => {
  // The line lies across the course at startX, halfWidth either side of the course's line (render/runnerProps).
  const { startX, line } = COURSE, half = CONFIG.RUNNER_TEST.halfWidth, r = LINE_W / 2 + BLADE.bend;
  let worst = 0, n = 0;
  for (let z = line - half - r; z <= line + half + r + 1e-9; z += 0.02) {
    for (let x = startX - r; x <= startX + r + 1e-9; x += 0.02) {
      const dx = x - startX, dz = Math.max(0, line - half - z, z - (line + half));
      if (dx * dx + dz * dz > r * r) continue; // within r of the line's segment
      worst = Math.max(worst, grows(x, z));
      n++;
    }
  }
  expect(n).toBeGreaterThan(5000);
  expect(worst).toBe(0);
  // Only the line: the course a couple of metres either side of it keeps its grass.
  let spots = 0, grown = 0;
  for (let z = line - half; z <= line + half + 1e-9; z += 0.5) {
    for (const dx of [-2.5, 2.5]) {
      spots++;
      if (grows(startX + dx, z) > 0) grown++;
    }
  }
  expect(grown / spots).toBeGreaterThan(0.5);
});
