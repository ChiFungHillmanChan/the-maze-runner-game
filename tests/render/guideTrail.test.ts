import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test, vi } from 'vitest';
import { awareIn } from '../../src/render/gfx/aware';
import { MainWarm, mainKind } from '../../src/render/gfx/mainWarm';
import { GuideTrail, type GuidePoint } from '../../src/render/guideTrail';
import { GLOW_PERIOD, PRINT_LIFT, TRAIL_PROGRAM_KEY } from '../../src/render/guideTrail/material';
import {
  PRINT_END_GAP, PRINT_MAX, PRINT_OFFSET, PRINT_SPACING, arcNearest, placePrints, printBuffer, type GroundPoint, type Print,
} from '../../src/render/guideTrail/place';
import { threeOnFakeGl } from './fakeThree';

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

/** Where a print's foot is measured from: its centre less its offset to its side (the line's right is (-cos yaw, sin yaw)). */
const onLine = (q: Print): { x: number; z: number } => ({
  x: q.x + q.side * PRINT_OFFSET * Math.cos(q.yaw),
  z: q.z - q.side * PRINT_OFFSET * Math.sin(q.yaw),
});

describe('placePrints', () => {
  test('along a straight path: one every 0.7 m of it, the first 0.7 m in, left of the line first', () => {
    const q = place(path(0, 0, 0, 10));
    expect(q).toHaveLength(11); // 0.7 to 7.7: none within 2 m of the end
    q.forEach((p, i) => {
      expect(p.s).toBeCloseTo(PRINT_SPACING * (i + 1), 9);
      expect(p.z).toBeCloseTo(p.s, 9);
      // Facing +z, the left is +x.
      expect(p.x).toBeCloseTo(i % 2 === 0 ? PRINT_OFFSET : -PRINT_OFFSET, 9);
      expect(p.yaw).toBe(0);
    });
  });

  test('along bends: spaced by arc length round the corners, each on its segment and turned along it', () => {
    const p = path(0, 0, 0, 5, 5, 5, 5, 0); // north 5, east 5, south 5: 15 m, so prints to 13 m
    const q = place(p);
    expect(q).toHaveLength(18);
    for (let i = 1; i < q.length; i++) expect(q[i].s - q[i - 1].s).toBeCloseTo(PRINT_SPACING, 9);
    for (const r of q) {
      const on = onLine(r), want = pointAt(p, r.s);
      expect(on.x).toBeCloseTo(want.x, 9);
      expect(on.z).toBeCloseTo(want.z, 9);
      expect(r.yaw).toBeCloseTo(r.s < 5 ? 0 : r.s < 10 ? Math.PI / 2 : Math.PI, 9);
    }
  });

  test('alternating feet: left, right, left..., each PRINT_OFFSET from the line, the right foot to its right', () => {
    const q = place(path(0, 0, 3, 4, 3, 20));
    expect(q.length).toBeGreaterThan(10);
    q.forEach((r, i) => {
      expect(r.side).toBe(i % 2 === 0 ? -1 : 1);
      const on = onLine(r), vx = r.x - on.x, vz = r.z - on.z, ux = Math.sin(r.yaw), uz = Math.cos(r.yaw);
      expect(Math.sqrt(vx * vx + vz * vz)).toBeCloseTo(PRINT_OFFSET, 9);
      expect(vx * -uz + vz * ux).toBeCloseTo(r.side * PRINT_OFFSET, 9); // along the right (-uz, ux)
    });
  });

  test('the cap: no more than 60 prints (42 m), nor more than the buffer holds', () => {
    const long = path(0, 0, 0, 100);
    const q = place(long);
    expect(q).toHaveLength(60);
    expect(q[59].s).toBeCloseTo(42, 9);
    expect(placePrints(long, PRINT_SPACING, PRINT_MAX, PRINT_END_GAP, printBuffer(100))).toBe(60);
    expect(placePrints(long, PRINT_SPACING, PRINT_MAX, PRINT_END_GAP, printBuffer(7))).toBe(7);
  });

  test('the end gap: none within 2 m of the end; one exactly at the limit is kept', () => {
    for (const len of [10, 9, 13.3, 2.7, 2.6, 2, 1]) {
      const q = place(path(0, 0, 0, len));
      expect(q.length, `${len} m`).toBe(Math.max(0, Math.floor((len - PRINT_END_GAP) / PRINT_SPACING + 1e-6)));
      for (const r of q) expect(r.s).toBeLessThanOrEqual(len - PRINT_END_GAP + 1e-6);
    }
    expect(place(path(0, 0, 0, 9)).at(-1)!.s).toBeCloseTo(7, 9); // 9 - 2 = 10 spacings
  });

  test('no path, one point, a point repeated: nothing, and a segment of no length is passed over', () => {
    expect(place([])).toEqual([]);
    expect(place(path(3, 4))).toEqual([]);
    expect(place(path(3, 4, 3, 4, 3, 4))).toEqual([]);
    const plain = place(path(0, 0, 0, 10));
    const repeated = place(path(0, 0, 0, 0, 0, 5, 0, 5, 0, 5, 0, 10, 0, 10));
    expect(repeated).toEqual(plain);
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
    out[3].s = -7;
    expect(placePrints(path(0, 0, 0, 4.5), PRINT_SPACING, PRINT_MAX, PRINT_END_GAP, out)).toBe(3);
    expect(out[3].s).toBe(-7);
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

  test('setPath writes each print: at PRINT_LIFT, turned along the path, its arc length, foot and full share; and shows the mesh', () => {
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
      expect([d.getX(i), d.getY(i), d.getZ(i)]).toEqual([Math.fround(r.s), r.side, 1]);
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

  test('update writes uniforms alone: the clock, wrapped to the glow period, and the player\'s arc position; never the instances', () => {
    const t = new GuideTrail(), u = uniformsOf(t);
    t.setPath(path(0, 0, 0, 30));
    const v = versions(t), bytes = Float32Array.from(meshOf(t).instanceMatrix.array), data = Float32Array.from(dataOf(t).array);
    t.update(0.5, { x: 0.1, z: 3 });
    expect(u.uTime.value).toBeCloseTo(0.5, 9);
    expect(u.uPlayer.value).toBeCloseTo(3, 9);
    t.update(1.2, { x: -0.2, z: 7.5 });
    expect(u.uTime.value).toBeCloseTo(1.7 - GLOW_PERIOD, 9);
    expect(u.uPlayer.value).toBeCloseTo(7.5, 9);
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

  test('a path set after the player was heard takes their place along it at once, whichever comes first in a frame', () => {
    const t = new GuideTrail(), u = uniformsOf(t);
    t.update(0.016, { x: 0, z: 5 }); // no path yet: nothing to measure
    expect(u.uPlayer.value).toBe(0);
    t.setPath(path(0, 0, 0, 30));
    expect(u.uPlayer.value).toBeCloseTo(5, 9);
    t.setPath(path(0, 4, 0, 30)); // the next path, from where the player is now
    expect(u.uPlayer.value).toBeCloseTo(1, 9);
  });

  test('the fade looks for the player only along the trail: a path that comes back by them further on leaves the trail shown', () => {
    const t = new GuideTrail(), u = uniformsOf(t);
    t.setPath(path(0, 0, 0, 60, 1, 60, 1, 0));
    t.update(0.016, { x: 0.9, z: 1 }); // nearer the way back (s 120) than the way out (s 1)
    expect(u.uPlayer.value).toBeCloseTo(1, 9);
  });

  test('setEnabled hides the root alone: the mesh stays under it with its prints', () => {
    const t = new GuideTrail();
    t.setPath(path(0, 0, 0, 10));
    t.setEnabled(false);
    expect(t.root.visible).toBe(false);
    expect([meshOf(t).parent, meshOf(t).count, meshOf(t).visible]).toEqual([t.root, 11, true]);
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
