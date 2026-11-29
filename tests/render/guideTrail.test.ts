import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test, vi } from 'vitest';
import { TROD_TEXELS, stampTrodden } from '../../src/render/base/pure/trodden';
import { treadPath, troddenMask } from '../../src/render/base/trodden';
import { awareIn } from '../../src/render/gfx/aware';
import { MainWarm, mainKind } from '../../src/render/gfx/mainWarm';
import { GuideTrail, type GuidePoint } from '../../src/render/guideTrail';
import { GLOW_PERIOD, PRINT_LIFT, TRAIL_PROGRAM_KEY } from '../../src/render/guideTrail/material';
import {
  PRINT_END_GAP, PRINT_MAX, PRINT_OFFSET, PRINT_SPACING, arcNearest, footOf, placePrints, printBuffer, type GroundPoint, type Print,
} from '../../src/render/guideTrail/place';
import { threeOnFakeGl } from './fakeThree';

// The trodden mask's writer, watched: it still writes the session's mask (lane trodden).
vi.mock('../../src/render/base/trodden', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/render/base/trodden')>();
  return { ...real, treadPath: vi.fn(real.treadPath) };
});
const treads = vi.mocked(treadPath);

// The guide's footprint trail (spec 2026-11-29-guide-design §5): where its prints go (pure), what setPath and update write,
// and that its one program is built by the run's compile with the trail hidden and pathless, so no frame links another.

/** A path from x, z pairs. */
const path = (...xz: number[]): GuidePoint[] => {
  const out: GuidePoint[] = [];
  for (let i = 0; i < xz.length; i += 2) out.push({ x: xz[i], z: xz[i + 1] });
  return out;
};

/** placePrints with the trail's numbers, as a list of the prints placed. */
const place = (p: readonly GroundPoint[], max = PRINT_MAX, out = printBuffer(max)): Print[] =>
  out.slice(0, placePrints(p, PRINT_SPACING, max, PRINT_END_GAP, out)).map((q) => ({ ...q }));

/** The point `s` m along `p`. */
function pointAt(p: readonly GroundPoint[], s: number): { x: number; z: number } {
  let at = 0;
  for (let i = 1; i < p.length; i++) {
    const dx = p[i].x - p[i - 1].x, dz = p[i].z - p[i - 1].z, len = Math.sqrt(dx * dx + dz * dz);
    if (len > 0 && s <= at + len + 1e-9) return { x: p[i - 1].x + (dx * (s - at)) / len, z: p[i - 1].z + (dz * (s - at)) / len };
    at += len;
  }
  return { ...p[p.length - 1] };
}

/** Which print back from the path's end `q` is (0 for the last, PRINT_END_GAP short of the end). */
const kOf = (q: Print): number => Math.round((q.end - PRINT_END_GAP) / PRINT_SPACING);

/** Two prints in the same place, turned the same way, on the same foot and as far short of the end, to 1e-9 m. */
function expectSamePrint(a: Print, b: Print, what = ''): void {
  expect([a.side, a.end], what).toEqual([b.side, b.end]);
  for (const k of ['x', 'z', 'yaw'] as const) expect(a[k], `${what} ${k}`).toBeCloseTo(b[k], 9);
}

/** Where a print's foot is measured from: its centre less its offset to its side (the line's right is (-cos yaw, sin yaw)). */
const onLine = (q: Print): { x: number; z: number } => ({
  x: q.x + q.side * PRINT_OFFSET * Math.cos(q.yaw),
  z: q.z - q.side * PRINT_OFFSET * Math.sin(q.yaw),
});

describe('placePrints', () => {
  test('along a straight path: one every 0.7 m back from 2 m short of its end to its start, from the start on, the last a left foot', () => {
    const q = place(path(0, 0, 0, 10));
    expect(q).toHaveLength(12); // 8 m short of... 2 m short of the end, then back by 0.7 m to 0.3 m in
    q.forEach((p, i) => {
      const k = q.length - 1 - i; // out[0] is the nearest the start
      expect(p.end).toBeCloseTo(PRINT_END_GAP + PRINT_SPACING * k, 9);
      expect(p.s).toBeCloseTo(10 - p.end, 9);
      expect(p.z).toBeCloseTo(p.s, 9);
      expect(p.side).toBe(footOf(k));
      // Facing +z, the left is +x.
      expect(p.x).toBeCloseTo(p.side === -1 ? PRINT_OFFSET : -PRINT_OFFSET, 9);
      expect(p.yaw).toBe(0);
    });
    expect([q[0].s, q.at(-1)!.s, q.at(-1)!.end, q.at(-1)!.side]).toEqual([expect.closeTo(0.3, 9), expect.closeTo(8, 9), PRINT_END_GAP, -1]);
  });

  test('along bends: spaced by arc length round the corners, each on its segment and turned along it', () => {
    const p = path(0, 0, 0, 5, 5, 5, 5, 0); // north 5, east 5, south 5: 15 m, so prints from 13 m back to 0.4 m
    const q = place(p);
    expect(q).toHaveLength(19);
    for (let i = 1; i < q.length; i++) expect(q[i].s - q[i - 1].s).toBeCloseTo(PRINT_SPACING, 9);
    for (const r of q) {
      const on = onLine(r), want = pointAt(p, r.s);
      expect(on.x).toBeCloseTo(want.x, 9);
      expect(on.z).toBeCloseTo(want.z, 9);
      expect(r.yaw).toBeCloseTo(r.s < 5 ? 0 : r.s < 10 ? Math.PI / 2 : Math.PI, 9);
    }
  });

  test('alternating feet, set by the count back from the end (the last a left): each PRINT_OFFSET from the line, the right foot to its right', () => {
    const q = place(path(0, 0, 3, 4, 3, 20));
    expect(q.length).toBeGreaterThan(10);
    q.forEach((r, i) => {
      expect(r.side).toBe(footOf(kOf(r)));
      if (i > 0) expect(r.side).toBe(-q[i - 1].side);
      const on = onLine(r), vx = r.x - on.x, vz = r.z - on.z, ux = Math.sin(r.yaw), uz = Math.cos(r.yaw);
      expect(Math.sqrt(vx * vx + vz * vz)).toBeCloseTo(PRINT_OFFSET, 9);
      expect(vx * -uz + vz * ux).toBeCloseTo(r.side * PRINT_OFFSET, 9); // along the right (-uz, ux)
    });
  });

  test('the cap: no more than 60 prints (about 42 m), nor more than the buffer holds: the ones nearest the start (the player)', () => {
    const long = path(0, 0, 0, 100);
    const q = place(long);
    expect(q).toHaveLength(60);
    expect(q[0].s).toBeCloseTo(0, 9); // 98 m back from the end's gap is a whole 140 spacings: one at the player's feet
    expect(q[59].s).toBeCloseTo(41.3, 9);
    for (let i = 1; i < 60; i++) expect(q[i].s - q[i - 1].s).toBeCloseTo(PRINT_SPACING, 9);
    expect(placePrints(long, PRINT_SPACING, PRINT_MAX, PRINT_END_GAP, printBuffer(100))).toBe(60);
    const seven = printBuffer(7);
    expect(placePrints(long, PRINT_SPACING, PRINT_MAX, PRINT_END_GAP, seven)).toBe(7);
    seven.forEach((r, i) => expectSamePrint(r, q[i], `print ${i}`));
  });

  test('the end gap: the last print exactly 2 m short of the end, none nearer it; none before the start, and one exactly at it is kept', () => {
    for (const len of [10, 9, 13.3, 2.7, 2.6, 2, 1]) {
      const q = place(path(0, 0, 0, len));
      const want = len < PRINT_END_GAP ? 0 : Math.floor((len - PRINT_END_GAP) / PRINT_SPACING + 1e-6) + 1;
      expect(q.length, `${len} m`).toBe(want);
      if (want > 0) expect(q.at(-1)!.end, `${len} m`).toBe(PRINT_END_GAP);
      for (const r of q) {
        expect(r.s).toBeLessThanOrEqual(len - PRINT_END_GAP + 1e-9);
        expect(r.s).toBeGreaterThanOrEqual(0);
        expect(r.z).toBeGreaterThan(-1e-9);
      }
    }
    expect(place(path(0, 0, 0, 9))[0].s).toBeCloseTo(0, 9); // 9 - 2 = 10 spacings: the furthest back is at the start
  });

  test('no path, one point, a point repeated: nothing, and a segment of no length is passed over', () => {
    expect(place([])).toEqual([]);
    expect(place(path(3, 4))).toEqual([]);
    expect(place(path(3, 4, 3, 4, 3, 4))).toEqual([]);
    const plain = place(path(0, 0, 0, 10));
    const repeated = place(path(0, 0, 0, 0, 0, 5, 0, 5, 0, 5, 0, 10, 0, 10));
    expect(repeated).toHaveLength(plain.length);
    repeated.forEach((r, i) => expectSamePrint(r, plain[i], `print ${i}`));
    for (const r of repeated) for (const v of [r.x, r.z, r.yaw, r.s]) expect(Number.isFinite(v)).toBe(true);
  });

  test("turns face along the segment: a turn of yaw about y takes the print's +z along it", () => {
    for (const [dx, dz] of [[3, 4], [-1, 0], [0, -1], [1, 0], [-2, 2]]) {
      const r = place(path(0, 0, dx * 10, dz * 10))[0];
      const fwd = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), r.yaw);
      const len = Math.sqrt(dx * dx + dz * dz);
      expect(fwd.x).toBeCloseTo(dx / len, 9);
      expect(fwd.z).toBeCloseTo(dz / len, 9);
    }
  });

  test('only the prints placed are written: the rest of the buffer is left as it was', () => {
    const out = printBuffer(PRINT_MAX);
    out[4].s = -7;
    expect(placePrints(path(0, 0, 0, 4.5), PRINT_SPACING, PRINT_MAX, PRINT_END_GAP, out)).toBe(4);
    expect(out[4].s).toBe(-7);
  });

  test('the same route cut afresh from 0.4 m further on (the player walked): every print the two share keeps its place, its turn and its foot', () => {
    // From where the player stands to the next cell's centre (8, 0), round two corners, on to a target: as guidePath lays it.
    // The later start is 0.4 m along the first leg: along x, then on a diagonal one (its direction (0.6, 0.8)).
    const route = [8, 0, 8, 8, 20, 8, 20, 30];
    for (const [from, to] of [[[0, 0], [0.4, 0]], [[2, -8], [2 + 0.4 * 0.6, -8 + 0.4 * 0.8]]]) {
      const a = place(path(from[0], from[1], ...route)), b = place(path(to[0], to[1], ...route));
      expect(a.length - b.length, `from ${from}`).toBeLessThanOrEqual(1); // no more lost than the 0.4 m walked holds
      const shared = b.filter((q) => a.some((r) => r.end === q.end));
      expect(shared.length).toBeGreaterThan(30);
      for (const q of shared) expectSamePrint(q, a.find((r) => r.end === q.end)!, `${q.end} m short of the end`);
    }
    // And with the cap: a long way, the 60 nearest each start; the ones both keep are the same prints.
    const long = [0, 60, 40, 60, 40, 120];
    const a = place(path(0, 0, ...long)), b = place(path(0, 0.4, ...long));
    expect([a.length, b.length]).toEqual([60, 60]);
    const shared = b.filter((q) => a.some((r) => r.end === q.end));
    expect(shared.length).toBeGreaterThanOrEqual(59);
    for (const q of shared) expectSamePrint(q, a.find((r) => r.end === q.end)!, `${q.end} m short of the end`);
  });
});

describe('arcNearest', () => {
  const flat = (p: readonly GroundPoint[]): Float64Array => Float64Array.from(p.flatMap((q) => [q.x, q.z]));

  test('the arc length of the nearest point on the path: beside it, before its start, past its end, round a bend', () => {
    const straight = flat(path(0, 0, 0, 10));
    expect(arcNearest(straight, 2, Infinity, 0.3, 4)).toBeCloseTo(4, 9);
    expect(arcNearest(straight, 2, Infinity, -1, -3)).toBe(0);
    expect(arcNearest(straight, 2, Infinity, 0, 12)).toBeCloseTo(10, 9);
    expect(arcNearest(flat(path(0, 0, 0, 5, 5, 5)), 3, Infinity, 2, 5.5)).toBeCloseTo(7, 9);
    expect(arcNearest(flat(path(0, 0, 0, 0, 0, 10)), 3, Infinity, 0, 3)).toBeCloseTo(3, 9);
  });

  test('only within reach: a path that comes back by the player further on does not take their place', () => {
    const back = flat(path(0, 0, 0, 20, 1, 20, 1, 0));
    expect(arcNearest(back, 4, Infinity, 0.9, 1)).toBeCloseTo(40, 9); // the way back is nearer
    expect(arcNearest(back, 4, 10, 0.9, 1)).toBeCloseTo(1, 9);
  });

  test('a path of fewer than two points is 0', () => {
    expect(arcNearest(new Float64Array(8), 0, Infinity, 3, 3)).toBe(0);
    expect(arcNearest(Float64Array.of(1, 1), 1, Infinity, 3, 3)).toBe(0);
  });
});

/** The trail's one mesh. */
const meshOf = (t: GuideTrail): THREE.InstancedMesh => t.root.getObjectByName('guideTrailPrints') as THREE.InstancedMesh;
const dataOf = (t: GuideTrail): THREE.InstancedBufferAttribute => meshOf(t).geometry.getAttribute('aPrint') as THREE.InstancedBufferAttribute;
const uniformsOf = (t: GuideTrail): Record<string, THREE.IUniform> => (meshOf(t).material as THREE.ShaderMaterial).uniforms;
const versions = (t: GuideTrail): [number, number] => [meshOf(t).instanceMatrix.version, dataOf(t).version];
/** The trail's own print buffer, which it lays its prints in. */
const printsOf = (t: GuideTrail): Print[] => (t as unknown as { prints: Print[] }).prints;

describe('GuideTrail', () => {
  test('one InstancedMesh with room for 60 prints and none shown; one material, no defines, no texture; no shadows', () => {
    const t = new GuideTrail();
    const m = meshOf(t);
    expect(t.root.name).toBe('guideTrail');
    expect(t.root.children).toEqual([m]);
    expect(m.isInstancedMesh).toBe(true);
    expect(m.instanceMatrix.count).toBe(PRINT_MAX); // room: never "roomless" to the main warm
    expect([m.count, m.visible]).toEqual([0, false]);
    expect([m.castShadow, m.receiveShadow]).toEqual([false, false]);
    expect(m.instanceColor).toBeNull();
    const mat = m.material as THREE.ShaderMaterial;
    expect(mat.isShaderMaterial).toBe(true);
    expect(Object.keys(mat.defines ?? {})).toEqual([]);
    expect(mat.customProgramCacheKey()).toBe(TRAIL_PROGRAM_KEY);
    expect(Object.values(mat.uniforms).some((u) => u.value instanceof THREE.Texture)).toBe(false);
    expect([mat.transparent, mat.depthWrite, mat.polygonOffset]).toEqual([true, false, true]);
    expect(mat.polygonOffsetFactor).toBeLessThan(-3); // over the burrows' -3 and the paths' -2
    expect(Object.keys(m.geometry.attributes).sort()).toEqual(['aPrint', 'position']);
    expect(dataOf(t).count).toBe(PRINT_MAX);
  });

  test('setPath writes each print: at PRINT_LIFT, turned along the path, how far short of its end, its foot and full share; and shows the mesh', () => {
    const t = new GuideTrail(), p = path(0, 0, 0, 5, 5, 5, 5, 0);
    t.setPath(p);
    const want = place(p), m = meshOf(t), d = dataOf(t);
    expect(m.count).toBe(want.length);
    expect(m.visible).toBe(true);
    const mat = new THREE.Matrix4(), at = new THREE.Vector3(), fwd = new THREE.Vector3();
    want.forEach((r, i) => {
      m.getMatrixAt(i, mat);
      at.setFromMatrixPosition(mat);
      expect([at.x, at.y, at.z].map((v) => +v.toFixed(5))).toEqual([r.x, PRINT_LIFT, r.z].map((v) => +v.toFixed(5)));
      fwd.set(0, 0, 1).transformDirection(mat);
      expect(fwd.x).toBeCloseTo(Math.sin(r.yaw), 6);
      expect(fwd.y).toBeCloseTo(0, 6);
      expect(fwd.z).toBeCloseTo(Math.cos(r.yaw), 6);
      expect(mat.determinant()).toBeCloseTo(1, 6); // a turn, never a mirror: the left foot is mirrored in the shader
      expect([d.getX(i), d.getY(i), d.getZ(i)]).toEqual([Math.fround(r.end), r.side, 1]);
    });
    const sphere = m.boundingSphere!;
    expect(sphere.isEmpty()).toBe(false);
    for (const r of want) expect(sphere.containsPoint(new THREE.Vector3(r.x, PRINT_LIFT, r.z))).toBe(true);
  });

  test('the same points again (a new array) rewrite nothing; another path rewrites both arrays once; the points are copied', () => {
    const t = new GuideTrail(), p = path(0, 0, 0, 12, 6, 12);
    t.setPath(p);
    const v0 = versions(t), count = meshOf(t).count, bytes = Float32Array.from(meshOf(t).instanceMatrix.array);
    t.setPath(path(0, 0, 0, 12, 6, 12));
    t.setPath(p);
    expect(versions(t)).toEqual(v0);
    expect(meshOf(t).count).toBe(count);
    expect(Float32Array.from(meshOf(t).instanceMatrix.array)).toEqual(bytes);
    p[2] = { x: 6, z: 20 }; // the caller's array changed: it is another path now
    t.setPath(p);
    expect(versions(t)).toEqual([v0[0] + 1, v0[1] + 1]);
    t.setPath(path(0, 0, 0, 12, 6, 20));
    expect(versions(t)).toEqual([v0[0] + 1, v0[1] + 1]);
  });

  test('null shows nothing (count 0, the mesh hidden), writing nothing; so do no points and one; null again does nothing', () => {
    const t = new GuideTrail();
    t.setPath(null);
    expect(versions(t)).toEqual([0, 0]);
    t.setPath(path(0, 0, 0, 10));
    const v = versions(t);
    for (const p of [null, [], path(1, 1), null]) {
      t.setPath(p);
      expect([meshOf(t).count, meshOf(t).visible]).toEqual([0, false]);
      expect(versions(t)).toEqual(v);
    }
    expect(meshOf(t).parent).toBe(t.root); // never taken out: the warm-up walks it
  });

  test('a trail cut by the cap fades out over its last four prints; one ending at its gap does not', () => {
    const t = new GuideTrail(), d = dataOf(t);
    t.setPath(path(0, 0, 0, 100));
    expect(meshOf(t).count).toBe(60);
    const shares = Array.from({ length: 60 }, (_, i) => d.getZ(i));
    expect(shares.slice(0, 56).every((s) => s === 1)).toBe(true);
    expect(shares.slice(56)).toEqual([1, 0.75, 0.5, 0.25]);
    t.setPath(path(0, 0, 0, 20));
    expect(Array.from({ length: meshOf(t).count }, (_, i) => d.getZ(i)).every((s) => s === 1)).toBe(true);
  });

  test('update writes uniforms alone: the clock, wrapped to the glow period, and how far short of the path\'s end the player is; never the instances', () => {
    const t = new GuideTrail(), u = uniformsOf(t);
    t.setPath(path(0, 0, 0, 30));
    const v = versions(t), bytes = Float32Array.from(meshOf(t).instanceMatrix.array), data = Float32Array.from(dataOf(t).array);
    t.update(0.5, { x: 0.1, z: 3 });
    expect(u.uTime.value).toBeCloseTo(0.5, 9);
    expect(u.uPlayer.value).toBeCloseTo(27, 9);
    t.update(1.2, { x: -0.2, z: 7.5 });
    expect(u.uTime.value).toBeCloseTo(1.7 - GLOW_PERIOD, 9);
    expect(u.uPlayer.value).toBeCloseTo(22.5, 9);
    for (const dt of [0, -1, Number.NaN]) {
      t.update(dt, { x: 0, z: 7.5 });
      expect(u.uTime.value).toBeCloseTo(1.7 - GLOW_PERIOD, 9); // a paused or bad frame leaves the clock
    }
    for (let i = 0; i < 1000; i++) t.update(0.016, { x: 0, z: 8 });
    expect(u.uTime.value).toBeGreaterThanOrEqual(0);
    expect(u.uTime.value).toBeLessThan(GLOW_PERIOD);
    expect(versions(t)).toEqual(v);
    expect(Float32Array.from(meshOf(t).instanceMatrix.array)).toEqual(bytes);
    expect(Float32Array.from(dataOf(t).array)).toEqual(data);
  });

  test('a path set after the player was heard takes their place on it at once, whichever comes first in a frame; before, its start', () => {
    const early = new GuideTrail();
    early.setPath(path(0, 0, 0, 30)); // never heard: the player stands at the path's start, so no print is behind them
    expect(uniformsOf(early).uPlayer.value).toBe(30);
    const t = new GuideTrail(), u = uniformsOf(t);
    t.update(0.016, { x: 0, z: 5 }); // no path yet: nothing to measure
    expect(u.uPlayer.value).toBe(0);
    t.setPath(path(0, 0, 0, 30));
    expect(u.uPlayer.value).toBeCloseTo(25, 9);
    t.setPath(path(0, 4, 0, 30)); // the next path, from where the player is now: as far short of the same end
    expect(u.uPlayer.value).toBeCloseTo(25, 9);
  });

  test('a path cut afresh from 0.4 m further on keeps every print it shares with the last: the same place, turn, foot and glow', () => {
    const t = new GuideTrail(), m = meshOf(t), d = dataOf(t), mat = new THREE.Matrix4();
    /** Each print shown, by how far short of the end it is (aPrint.x): its matrix and foot. */
    const shown = (): Map<number, number[]> => {
      const out = new Map<number, number[]>();
      for (let i = 0; i < m.count; i++) out.set(d.getX(i), [...m.getMatrixAt(i, mat).elements, d.getY(i)]);
      return out;
    };
    const route = [8, 0, 8, 8, 20, 8, 20, 30];
    t.setPath(path(0, 0, ...route));
    const before = shown();
    t.setPath(path(0.4, 0, ...route));
    const after = shown();
    expect(after.size).toBeGreaterThan(30);
    for (const [end, look] of after) {
      expect(before.has(end), `${end} m short of the end`).toBe(true);
      look.forEach((v, j) => expect(v, `${end} m short of the end, ${j}`).toBeCloseTo(before.get(end)![j], 5));
    }
  });

  test('the fade looks for the player only along the trail: a path that comes back by them further on leaves the trail shown', () => {
    const t = new GuideTrail(), u = uniformsOf(t);
    t.setPath(path(0, 0, 0, 60, 1, 60, 1, 0));
    t.update(0.016, { x: 0.9, z: 1 }); // nearer the way back (s 120) than the way out (s 1)
    expect(u.uPlayer.value).toBeCloseTo(121 - 1, 9); // 1 m along the way out, of 121
  });

  test('setEnabled hides the root alone: the mesh stays under it with its prints', () => {
    const t = new GuideTrail();
    t.setPath(path(0, 0, 0, 10));
    t.setEnabled(false);
    expect(t.root.visible).toBe(false);
    expect([meshOf(t).parent, meshOf(t).count, meshOf(t).visible]).toEqual([t.root, 12, true]);
    t.setEnabled(true);
    expect(t.root.visible).toBe(true);
  });

  test("a scene's dark dims the prints and each sky sets them back (the Aware on the mesh)", () => {
    const t = new GuideTrail(), u = uniformsOf(t), aware = awareIn(t.root);
    expect(aware).toHaveLength(1);
    aware[0].dim!(0.3);
    expect(u.uDim.value).toBe(0.3);
    aware[0].sky!(undefined as never);
    expect(u.uDim.value).toBe(1);
  });

  test('dispose frees the geometry and the material, once; a path after it is not written', () => {
    const t = new GuideTrail(), m = meshOf(t);
    t.setPath(path(0, 0, 0, 10));
    const geo = vi.fn(), mat = vi.fn();
    m.geometry.addEventListener('dispose', geo);
    (m.material as THREE.Material).addEventListener('dispose', mat);
    t.dispose();
    t.dispose();
    expect([geo.mock.calls.length, mat.mock.calls.length]).toEqual([1, 1]);
    expect([m.count, m.visible]).toEqual([0, false]);
    const v = versions(t);
    t.setPath(path(0, 0, 0, 20));
    expect(versions(t)).toEqual(v);
  });
});

describe('nothing is allocated on the update path', () => {
  /** A file's update path: every stretch between the markers, comments out. */
  const updatePath = (file: string): string => {
    const src = readFileSync(file, 'utf8'), parts: string[] = [];
    for (let from = src.indexOf('// ---- the update path'); from >= 0; from = src.indexOf('// ---- the update path', from + 1)) {
      const to = src.indexOf('// ---- end of the update path', from);
      expect(to).toBeGreaterThan(from);
      parts.push(src.slice(from, to));
    }
    return parts.join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  };
  const noAlloc = (code: string): void => {
    expect(code).not.toMatch(/\bnew\s|=>|\bfunction\s*\(|\bArray\s*[.(]|\.(?:slice|map|filter|concat|from|assign|push|splice|reduce|forEach|bind)\(|\.\.\.|\bObject\.|`|Math\.hypot\(/);
    expect(code).not.toMatch(/\breturn\s*[[{]/);
    expect(code).not.toMatch(/[=(,:?]\s*\[/);
    expect(code).not.toMatch(/[=(,:?]\s*\{/);
  };

  test('update, and the Aware the scene calls each frame, make no array, object, closure or string', () => {
    const code = updatePath('src/render/guideTrail.ts');
    for (const name of ['update(', 'sky(', 'dim(', 'arcNearest(']) expect(code, name).toContain(name);
    noAlloc(code);
  });

  test('arcNearest, which update calls, makes none either', () => {
    const src = readFileSync('src/render/guideTrail/place.ts', 'utf8');
    const from = src.indexOf('export function arcNearest('), to = src.indexOf('\n}\n', from);
    expect(from).toBeGreaterThan(0);
    noAlloc(src.slice(src.indexOf('{', from), to).replace(/\/\/.*$/gm, ''));
  });
});

describe('the warm-up builds its one program, hidden and pathless (no program linked mid-run)', () => {
  test('the main warm draws its kind with the trail switched off and no path: hidden, count 0, but room for its prints', () => {
    const t = new GuideTrail(), scene = new THREE.Scene();
    t.setEnabled(false);
    t.setPath(null);
    scene.add(t.root);
    const renderer = { shadowMap: { enabled: true } } as THREE.WebGLRenderer; // all kinds reads of it (lightsState)
    expect(new MainWarm().kinds(renderer, scene, new THREE.PerspectiveCamera(), null)).toContain(mainKind(meshOf(t)));
  });

  test("the cause, pinned on three's own renderer: with no compile while it is hidden, the first frame that shows it links its program", () => {
    const renderer = threeOnFakeGl(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(70, 2, 0.1, 200);
    scene.fog = new THREE.FogExp2(0x1e2a48, 0.06);
    camera.position.set(0, 1.7, -1);
    camera.lookAt(0, 0, 8);
    const t = new GuideTrail();
    scene.add(t.root);
    renderer.render(scene, camera); // no path: hidden, nothing drawn, nothing linked
    expect(renderer.info.programs!.length).toBe(0);
    t.setPath(path(0, 0, 0, 30));
    renderer.render(scene, camera);
    expect(renderer.info.programs!.length).toBe(1); // mid-run, had the run's compile not walked it
  });

  /** The scene target of the passes route, small: what setProgram reads of it is the same at any size. */
  const passesTarget = (): THREE.WebGLRenderTarget =>
    new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType, samples: 0, depthBuffer: true, colorSpace: THREE.NoColorSpace });

  test.each(['canvas', 'scene target'] as const)("on three's own renderer, into the %s: the run's compile and warm build it, and no frame after links a program, shown, given paths, updated, switched", (route) => {
    const renderer = threeOnFakeGl();
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const into = route === 'canvas' ? null : passesTarget();
    renderer.setRenderTarget(into);
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x1e2a48, 0.06);
    const camera = new THREE.PerspectiveCamera(70, 2, 0.1, 200);
    camera.position.set(0, 1.7, -1);
    camera.lookAt(0, 0, 8);
    const t = new GuideTrail();
    t.setEnabled(false);
    scene.add(t.root);
    const programs = (): number => renderer.info.programs!.length;
    renderer.compile(scene, camera); // the run's compile: SceneKit.compile, which walks hidden meshes too
    const built = programs();
    expect(built).toBe(1);
    expect(new MainWarm().warm(renderer, scene, camera, into)).toBe(true); // the build's warm draw
    expect(programs()).toBe(built);
    renderer.setRenderTarget(into);
    t.setEnabled(true);
    const frame = (): void => {
      renderer.render(scene, camera);
      expect(programs()).toBe(built);
    };
    t.setPath(path(0, 0, 0, 30));
    for (let i = 0; i < 5; i++) {
      t.update(0.016, { x: 0, z: i * 0.3 });
      frame();
      expect(renderer.info.render.calls).toBe(1); // the prints, one draw
    }
    t.setPath(null);
    frame();
    expect(renderer.info.render.calls).toBe(0);
    t.setPath(path(0, 0, 4, 4, 4, 40));
    frame();
    t.setEnabled(false);
    frame();
    t.setEnabled(true);
    frame();
    expect(renderer.info.render.calls).toBe(1);
  });
});

describe("the trodden path: the prints the trail shows tread the yard's grass (lane trodden)", () => {
  const mask = (): Uint8Array => troddenMask().image.data as Uint8Array;
  /** What the mask holds for the prints `t` shows. */
  const stampOf = (t: GuideTrail): Uint8Array => {
    const out = new Uint8Array(TROD_TEXELS * TROD_TEXELS);
    stampTrodden(out, printsOf(t), meshOf(t).count);
    return out;
  };
  const cleared = (): boolean => mask().every((v) => v === 0);

  test('a re-lay treads the prints it lays, its own buffer handed over; nothing else calls the writer: no frame, not the same path again', () => {
    const t = new GuideTrail();
    treads.mockClear();
    t.setPath(path(0, 0, 0, 10));
    expect(treads).toHaveBeenCalledTimes(1);
    expect(treads.mock.lastCall![0]).toBe(printsOf(t)); // no copy: the buffer the prints are laid in
    expect(treads.mock.lastCall![1]).toBe(12);
    expect(mask()).toEqual(stampOf(t));
    expect(cleared()).toBe(false);
    for (let i = 0; i < 30; i++) t.update(0.016, { x: 0, z: i * 0.1 }); // frames: never
    t.setPath(path(0, 0, 0, 10)); // the same points again, a new array: no re-lay, no tread
    expect(treads).toHaveBeenCalledTimes(1);
    t.setPath(path(0, 0.4, 0, 10)); // the player walked on: a re-lay
    expect(treads).toHaveBeenCalledTimes(2);
    expect(mask()).toEqual(stampOf(t));
    t.dispose();
  });

  test('hidden (the setting off, a scene) or pathless, the mask is cleared once, not each frame or re-lay; shown again, its prints tread it again', () => {
    const t = new GuideTrail();
    t.setPath(path(0, 0, 0, 10));
    treads.mockClear();
    t.setEnabled(false);
    expect(treads).toHaveBeenCalledTimes(1);
    expect(treads.mock.lastCall![1]).toBe(0);
    expect(cleared()).toBe(true);
    const v = troddenMask().version;
    t.setEnabled(false); // told again: nothing
    for (let i = 0; i < 30; i++) t.update(0.016, { x: 0, z: i * 0.1 });
    t.setPath(path(0, 0, 10, 0)); // a re-lay while hidden: the prints are laid, nothing is trodden
    expect(treads).toHaveBeenCalledTimes(1);
    expect(troddenMask().version).toBe(v); // nothing sent up
    t.setEnabled(true); // shown again: the path laid while hidden treads the grass
    expect(treads).toHaveBeenCalledTimes(2);
    expect(meshOf(t).count).toBe(12);
    expect(mask()).toEqual(stampOf(t));
    expect(cleared()).toBe(false);
    t.setEnabled(true);
    expect(treads).toHaveBeenCalledTimes(2);
    t.setPath(null); // no path: cleared, once
    expect(treads).toHaveBeenCalledTimes(3);
    expect(treads.mock.lastCall![1]).toBe(0);
    expect(cleared()).toBe(true);
    t.setPath(null);
    t.setPath([]);
    expect(treads).toHaveBeenCalledTimes(3);
    t.dispose();
  });

  test("freed (the run's end), it clears the mask once, so the next run's yard starts untrodden; a path after it treads nothing", () => {
    const t = new GuideTrail();
    t.setPath(path(0, 0, 0, 10));
    expect(cleared()).toBe(false);
    treads.mockClear();
    t.dispose();
    t.dispose();
    expect(treads).toHaveBeenCalledTimes(1);
    expect(treads.mock.lastCall![1]).toBe(0);
    expect(cleared()).toBe(true);
    t.setPath(path(0, 0, 0, 20));
    t.setEnabled(false);
    t.setEnabled(true);
    expect(treads).toHaveBeenCalledTimes(1);
    expect(cleared()).toBe(true);
  });
});
