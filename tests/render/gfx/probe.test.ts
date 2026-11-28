import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { CONFIG } from '../../../src/config';
import { FRAME_FIT_MS, GPU_FIT_MS, frameMs, medianMs, pickPreset, type Measured } from '../../../src/render/gfx/auto';
import { HELD_DAY, heldIntensity } from '../../../src/render/gfx/envPolicy';
import { Finish, type FinishHold } from '../../../src/render/gfx/finish';
import { finishPlan } from '../../../src/render/gfx/finishPlan';
import { buildProbeScene, presetVerdict, runProbe } from '../../../src/render/gfx/probe';
import { presetValues, type Device } from '../../../src/render/gfx/settings';
import { ShadowWarm, WARM_LAYER } from '../../../src/render/gfx/shadowWarm';
import { WARM_STEP_MIN_IDLE_MS } from '../../../src/render/gfx/startup';
import { SkyDome } from '../../../src/render/gfx/skyDome';
import { skyLight } from '../../../src/render/gfx/skyLight';
import { fogDensity } from '../../../src/render/gfx/skyLook';
import { skyAt } from '../../../src/render/sky';
import { fakeRenderer } from '../fakeRenderer';

const desk = { touch: false, shortSide: 1080 };

/**
 * The light from the sky's baker and its warm step (gfx/envLight): Node has no WebGL to bake with, so each bake is a
 * map that counts its disposes, and each bake, timed bake and warm step goes into `log` (the rig's, once one is made).
 * The warm step hands back `parts` parts to come (WarmStep), each logged as it runs: none unless a test says.
 */
const envMock = vi.hoisted(() => ({
  log: [] as string[],
  maps: [] as { texture: unknown; disposed: number }[],
  parts: 0,
}));
vi.mock('../../../src/render/gfx/envLight', async (orig) => {
  const real = await orig<typeof import('../../../src/render/gfx/envLight')>();
  const THREE = await import('three');
  return {
    ...real,
    warmEnv: () => {
      envMock.log.push('warmEnv');
      let left = envMock.parts;
      const part = (): unknown => (envMock.log.push('warmEnv part'), --left > 0 ? part : undefined);
      return left > 0 ? part : undefined;
    },
    pmremBaker: () => ({
      bake: () => {
        envMock.log.push('bake');
        const map = { texture: new THREE.Texture(), disposed: 0, dispose() { this.disposed++; } };
        envMock.maps.push(map);
        return map;
      },
      timeBake: () => (envMock.log.push('timed'), 1),
      release: () => void envMock.log.push('release'),
    }),
  };
});

/** The sky the test is drawn under: dusk, as the shots tool's dusk views (spec §6.4). */
const DUSK = skyAt({ day: 1, phase: 'dusk', t: CONFIG.DUSK / 3 });
/** The least renderer the test's light from the sky is built on: whether it can draw into half-float targets. */
const lightOn = (float: boolean): THREE.WebGLRenderer =>
  ({ extensions: { has: (name: string) => float && name === 'EXT_color_buffer_float' } }) as unknown as THREE.WebGLRenderer;

test('A9: the slabs and the ground come with bounding spheres that hold every instance, so three never computes them', () => {
  const kit = buildProbeScene(16 / 9);
  try {
    const meshes = kit.scene.children.filter((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh);
    expect(meshes.map((m) => m.count)).toEqual([2000, 1]); // the slabs, then the ground
    const m = new THREE.Matrix4();
    const at = new THREE.Vector3();
    const part = new THREE.Sphere();
    for (const mesh of meshes) {
      // Set before the first render: three's sort (projectObject) computes a missing one over every instance.
      const sphere = mesh.boundingSphere;
      expect(sphere).not.toBeNull();
      mesh.geometry.computeBoundingSphere();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        expect(sphere!.containsPoint(at.setFromMatrixPosition(m)), `instance ${i}'s position`).toBe(true);
        // The whole instance too, not only its centre: the geometry's own sphere, where the instance puts it.
        part.copy(mesh.geometry.boundingSphere!).applyMatrix4(m);
        expect(part.center.distanceTo(sphere!.center) + part.radius).toBeLessThanOrEqual(sphere!.radius + 1e-6);
      }
    }
  } finally {
    kit.dispose();
  }
});

/**
 * The layers of slab a pixel of the test's view is covered by, from the slab layout alone: a ray through each pixel's
 * centre on a `w` x `h` grid, and each slab whose front face it meets between the camera's near and far planes (each
 * slab, turned or not, is a box aligned with the axes, so a slab test suffices). The mean over the pixels (`mean`), the
 * share of the pixels any slab covers (`covered`), and the mean of the layers shaded (`shaded`): those that pass the
 * depth test as the one draw meets them, in the instances' order, each nearer than every one before it (three's
 * LessEqualDepth).
 */
function slabLayers(kit: ReturnType<typeof buildProbeScene>, w: number, h: number): { mean: number; covered: number; shaded: number } {
  const camera = kit.camera;
  camera.updateMatrixWorld();
  const slabs = kit.scene.children.find((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && o.castShadow)!;
  slabs.geometry.computeBoundingBox();
  const box = new THREE.Box3();
  const m = new THREE.Matrix4();
  const lo = new Float64Array(slabs.count * 3), hi = new Float64Array(slabs.count * 3);
  for (let i = 0; i < slabs.count; i++) {
    slabs.getMatrixAt(i, m);
    box.copy(slabs.geometry.boundingBox!).applyMatrix4(m);
    box.min.toArray(lo, i * 3);
    box.max.toArray(hi, i * 3);
  }
  const ahead = camera.getWorldDirection(new THREE.Vector3());
  const o = camera.position.toArray();
  const d = new THREE.Vector3();
  let layers = 0, covered = 0, shaded = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      d.set(((x + 0.5) / w) * 2 - 1, 1 - ((y + 0.5) / h) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
      const dir = d.toArray();
      const depthPer = d.dot(ahead); // view depth per unit along the ray
      let n = 0, nearest = Infinity;
      for (let i = 0; i < slabs.count; i++) {
        let near = -Infinity, far = Infinity;
        for (let k = 0; k < 3; k++) {
          const a = (lo[i * 3 + k] - o[k]) / dir[k], b = (hi[i * 3 + k] - o[k]) / dir[k];
          near = Math.max(near, Math.min(a, b));
          far = Math.min(far, Math.max(a, b));
        }
        const depth = near * depthPer;
        if (near <= far && near > 0 && depth >= camera.near && depth <= camera.far) {
          n++;
          if (depth <= nearest) {
            shaded++;
            nearest = depth;
          }
        }
      }
      layers += n;
      if (n > 0) covered++;
    }
  }
  return { mean: layers / (w * h), covered: covered / (w * h), shaded: shaded / (w * h) };
}

test('R6-8: the calibrated scene stays as calibrated: its draws, its triangles, the layers a pixel is covered by and shades, its material, its shadow and its ground', () => {
  // Calibrated against the game's own views timed as the test times its frames (R6-8): the test's High at 1.07 times
  // the game's, Medium at 0.86. A change to the slabs' count, size, height, spacing or order, their material or its
  // map, the sun's shadow box, the ground, or the view, moves its cost: it is calibrated again (the like-for-like table
  // in the task 6 report) and these numbers are pinned anew.
  const kit = buildProbeScene(16 / 9);
  try {
    const drawn = (cast: boolean): { name: string; triangles: number }[] => {
      const out: { name: string; triangles: number }[] = [];
      kit.scene.traverseVisible((o) => {
        if (!(o instanceof THREE.Mesh) || (cast && !o.castShadow)) return;
        const g = o.geometry as THREE.BufferGeometry;
        const each = (g.index !== null ? g.index.count : g.getAttribute('position').count) / 3;
        out.push({ name: o.name || (o instanceof THREE.InstancedMesh && o.count > 1 ? 'slabs' : 'ground'), triangles: each * (o instanceof THREE.InstancedMesh ? o.count : 1) });
      });
      return out;
    };
    // At dusk the stars and the moon are hidden: the dome, the slabs and the ground, three draws.
    expect(drawn(false)).toEqual([{ name: 'skyDome', triangles: 12 }, { name: 'slabs', triangles: 24_000 }, { name: 'ground', triangles: 2 }]);
    expect(drawn(true)).toEqual([{ name: 'slabs', triangles: 24_000 }]); // the shadow pass's one draw
    // The overdraw: the camera stands in a clear corridor four metres wide, which shows the sky and the ground far
    // off down its middle; either side, wall behind wall.
    const { mean, covered, shaded } = slabLayers(kit, 128, 72);
    expect(mean).toBeCloseTo(3.536, 2); // layers of slab, over every pixel
    expect(covered).toBeCloseTo(0.629, 2); // the pixels any slab covers
    expect(shaded).toBeCloseTo(0.629, 2); // the layers shaded: one where any, the near rows drawn first, so the rest fail the depth test
    // What each shaded layer costs: the slabs' one material and its map, and the ground's share of the same.
    const slabs = kit.scene.children.find((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && o.castShadow)!;
    const ground = kit.scene.children.find((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && !o.castShadow)!;
    const mat = slabs.material as THREE.MeshStandardMaterial;
    expect(mat.type).toBe('MeshStandardMaterial');
    expect(ground.material).toBe(mat);
    const map = (mat.map as THREE.DataTexture).image;
    expect([map.width, map.height]).toEqual([512, 512]);
    expect((ground.geometry as THREE.PlaneGeometry).parameters).toMatchObject({ width: 200, height: 200 });
    const at = new THREE.Matrix4();
    ground.getMatrixAt(0, at);
    expect(new THREE.Vector3().setFromMatrixPosition(at).toArray()).toEqual([4, 0, -60]);
    // The shadow pass's box: what of the slabs it draws, and at what texels to the metre.
    const box = kit.sun.shadow.camera;
    expect([box.left, box.right, box.bottom, box.top, box.near, box.far]).toEqual([-60, 60, -60, 60, 1, 250]);
  } finally {
    kit.dispose();
  }
});

test('each preset is measured with its own passes and its own smoothing', () => {
  const s = buildProbeScene(16 / 9);
  try {
    expect(s.finishFor(presetValues('high', desk), true)).toEqual({ route: 'passes', samples: 4, ao: true, glow: true, float: true });
    expect(s.finishFor(presetValues('medium', desk), true)).toEqual({ route: 'passes', samples: 0, ao: false, glow: true, float: true });
    expect(s.finishFor(presetValues('low', desk), true).route).toBe('direct');
  } finally {
    s.dispose();
  }
});

test('R6-3: without half-float targets every preset is measured straight to the screen, as the game draws it there (R4-A2)', () => {
  const s = buildProbeScene(16 / 9);
  try {
    for (const p of ['high', 'medium', 'low'] as const) expect(s.finishFor(presetValues(p, desk), false).route).toBe('direct');
  } finally {
    s.dispose();
  }
});

test('the test scene is lit as a run is: a sky dome, exponential fog, an environment', () => {
  envMock.log = [];
  envMock.maps = [];
  const s = buildProbeScene(16 / 9);
  try {
    expect(s.sky).toBeInstanceOf(SkyDome);
    expect(s.scene.children).toContain(s.sky.group); // the dome, its stars and its moon
    const sun = s.sky.dayMaterial.uniforms.sunPosition.value as THREE.Vector3;
    expect(sun.toArray()).toEqual([DUSK.sunDir.x, DUSK.sunDir.y, DUSK.sunDir.z]); // at dusk
    expect(s.scene.fog).toBeInstanceOf(THREE.FogExp2);
    const fog = s.scene.fog as THREE.FogExp2;
    expect(fog.color.getHex()).toBe(DUSK.fogColor);
    expect(fog.density).toBeCloseTo(fogDensity(DUSK.fogFar), 12);
    expect([s.sun.color.getHex(), s.sun.intensity]).toEqual([DUSK.sunColor, DUSK.sunIntensity]); // applySky's lights
    expect(s.scene.environment).toBeNull(); // the light from the sky is built later (prepare, R6-2)
    s.light(lightOn(true));
    // Held: the day map and the night map, and no timed bake; the dome the warm step kept is not let go here (R5-14).
    expect(envMock.log).toEqual(['bake', 'bake']);
    expect(s.scene.environment).toBe(envMock.maps[0].texture); // dusk holds the day's map, scaled to dusk's light
    expect(s.scene.environmentIntensity).toBeCloseTo(heldIntensity(DUSK.env, skyLight(DUSK), skyLight(skyAt(HELD_DAY))), 12);
    expect(sun.toArray()).toEqual([DUSK.sunDir.x, DUSK.sunDir.y, DUSK.sunDir.z]); // back at dusk after baking the night
    s.light(lightOn(true));
    expect(envMock.log).toHaveLength(2); // once
  } finally {
    s.dispose();
  }
  expect(envMock.maps.map((m) => m.disposed)).toEqual([1, 1]);
  expect(s.scene.environment).toBeNull();
});

test('R5-10: without half-float targets the test bakes nothing, as a run there does: the hemisphere carries the sky\'s share', () => {
  envMock.log = [];
  envMock.maps = [];
  const s = buildProbeScene(16 / 9);
  try {
    const hemi = s.scene.children.find((o): o is THREE.HemisphereLight => o instanceof THREE.HemisphereLight)!;
    const ambient = hemi.intensity;
    expect(ambient).toBe(DUSK.ambient);
    s.light(lightOn(false));
    expect(envMock.log).toEqual([]);
    expect(s.scene.environment).toBeNull();
    expect(hemi.intensity).toBeGreaterThan(ambient);
  } finally {
    s.dispose();
  }
});

test("the graphics chip's times: a preset stopped early by one huge time never gets a time under the limit", () => {
  const samples = [...Array<number>(9).fill(9), 220]; // mean 30 ms: over twice the 12 ms limit
  expect(frameMs(samples)).toBeLessThan(GPU_FIT_MS); // the trim alone would call it fitting
  expect(presetVerdict(samples, true, true)).toBeGreaterThan(GPU_FIT_MS);
  expect(presetVerdict(samples, false, true)).toBe(frameMs(samples)); // run to its end: the trimmed mean
});

test('R22b: frame times are judged by their median, so one hitch is not the pace', () => {
  const hitch = [...Array<number>(59).fill(16.7), 214];
  expect(presetVerdict(hitch, false, false)).toBe(16.7);
  expect(presetVerdict(hitch, true, false)).toBe(16.7);
  expect(medianMs([3, 1, 2])).toBe(2);
  expect(medianMs([4, 1, 3, 2])).toBe(2.5);
  expect(medianMs([...Array<number>(5).fill(17), ...Array<number>(5).fill(214)])).toBeCloseTo(115.5, 5); // half slow is slow
});

test('medianMs with a Float64Array scratch gives the same medians, however big the scratch', () => {
  const s = new Float64Array(4);
  expect(medianMs([3, 1, 2], s)).toBe(2);
  expect(medianMs([4, 1, 3, 2], s)).toBe(2.5);
  expect(medianMs([5, 4, 3, 2, 1, 0], s)).toBe(2.5); // bigger than the scratch
  expect(medianMs([], s)).toBe(Infinity);
  expect(medianMs([9, 7, 8], new Float64Array(90))).toBe(8); // the probe's: most of it spare
  expect(presetVerdict([...Array<number>(59).fill(16.7), 214], false, false, new Float64Array(90))).toBe(16.7);
});

test('no samples never fit', () => {
  for (const gpu of [true, false]) {
    expect(presetVerdict([], true, gpu)).toBe(Infinity);
    expect(presetVerdict([], false, gpu)).toBe(Infinity);
  }
  expect(medianMs([])).toBe(Infinity);
});

// runProbe end to end in Node: a stand-in renderer (the Finish's fake, which draws nothing, with no GPU timer unless
// asked, so frames are timed by the clock), a window and a document, and animation frames on fake timers at a chosen
// frame time. The test draws through the renderer's real Finish.

interface Rigged {
  r: THREE.WebGLRenderer;
  /** The stand-in under it: every draw it was asked for, the passes' too. */
  fake: ReturnType<typeof fakeRenderer>;
  /** The renderer's Finish, which the test draws through. */
  finish: Finish;
  /** In order: 'q+' and 'q-' (a GPU query opened and closed), 'S' (a frame's scene drawn), 'O' (the output pass on the canvas). */
  spans: string[];
  doc: EventTarget & { hidden: boolean };
  /** The milliseconds each animation frame takes, preset by preset (the last repeats). */
  setFrameMs(...ms: number[]): void;
  /** The milliseconds each compileAsync takes, preset by preset (the last repeats). */
  setCompileMs(ms: number[]): void;
  /** How long each preset's first frame takes (it compiles what compileAsync missed): the next frame comes that much later. */
  setFirstFrameMs(ms: number): void;
  /** Runs inside each preset's first frame. */
  onFirstDraw(act: () => void): void;
  /** The frame after the first preset's `afterDraws`-th draw comes `ms` later, once: a long task on the main thread. */
  setHitch(afterDraws: number, ms: number): void;
  /** The pixel ratio and size calls, in order. */
  sizes: string[];
  /**
   * What happened, in order: 'compile' (the scene's), 'quad' (a pass's program compiled ahead), 'warm' (a pass drawn
   * into a target before the preset's first frame: the warm-up), 'shadow' (the shadow pass's warm draw), 'first' (a
   * preset's first frame drawn), 'draw' (any other), 'ask' (a frame asked for), 'idle' (an idle slice asked for, when
   * the page has idle callbacks: idleSlices).
   */
  log: string[];
  /**
   * Gives the page idle callbacks, each logged as 'idle' and called back in a task of its own, with `slices`' deadlines
   * in turn (the ms left in the slice, whether its timeout fired, and `meanwhile`, called just before it), then 50 ms
   * left.
   */
  idleSlices(slices?: { left: number; timedOut?: boolean; meanwhile?: () => void }[]): void;
  /** Each idle callback's timeout, as asked. */
  idleTimeouts: number[];
  /** The scene of each shadow pass's warm draw, in order. */
  warmed: THREE.Object3D[];
  /** The scene last drawn. */
  scene(): THREE.Object3D | null;
}

const APPLE = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M5, Unspecified Version)';

/**
 * `gpuMs`: the context is WebGL2 with a GPU timer whose every query reads `gpuMs`, its results ready two looks after the
 * frame ends (they lag, as a real timer's do). Without it the context has no timer.
 */
function rigProbe(opts: { gpuMs?: number; float?: boolean } = {}): Rigged {
  const float = opts.float ?? true;
  let frames = [16];
  let hitch: { after: number; ms: number } | null = null;
  const sizes: string[] = [];
  let ratio = 2;
  let compiles = [0];
  let firstMs: number | null = null;
  let firstAct: (() => void) | null = null;
  let compiled = 0;
  let drawnSince = 0; // frames drawn since the last compile
  let scene: THREE.Object3D | null = null;
  const log: string[] = [];
  const idleTimeouts: number[] = [];
  const spans: string[] = [];
  const warmed: THREE.Object3D[] = [];
  envMock.log = log;
  envMock.maps = [];
  envMock.parts = 0;
  const TIMER = { TIME_ELAPSED_EXT: 0x88bf, GPU_DISJOINT_EXT: 0x8fbb };
  /** Each query: how many looks (getQueryParameter for availability) it has had since it ended; -1 while open. */
  const looks = new Map<object, number>();
  const timerGl = {
    QUERY_RESULT_AVAILABLE: 0x8867,
    QUERY_RESULT: 0x8866,
    createQuery: () => ({}),
    deleteQuery: () => {},
    beginQuery: (_t: number, q: object) => {
      looks.set(q, -1);
      spans.push('q+');
    },
    endQuery: () => {
      for (const [q, n] of looks) if (n === -1) looks.set(q, 0);
      spans.push('q-');
    },
    getQueryParameter: (q: object, p: number) => {
      if (p === 0x8866) return (opts.gpuMs as number) * 1e6;
      const n = looks.get(q) ?? -1;
      if (n < 0) return false;
      looks.set(q, n + 1);
      return n + 1 > 2;
    },
  };
  const gl: Record<string, unknown> = {
    RENDERER: 0x1f01,
    COLOR_BUFFER_BIT: 0x4000,
    colorMask: () => {}, // the Finish ends each frame with an alpha-only clear (finishOpaque.test.ts holds what it sends)
    clear: () => {},
    getExtension: (name: string) => (opts.gpuMs !== undefined && name === 'EXT_disjoint_timer_query_webgl2' ? TIMER : null),
    getParameter: (p: number) => (p === TIMER.GPU_DISJOINT_EXT ? false : APPLE),
  };
  if (opts.gpuMs !== undefined) {
    class WebGL2RenderingContext {}
    vi.stubGlobal('WebGL2RenderingContext', WebGL2RenderingContext);
    Object.setPrototypeOf(gl, WebGL2RenderingContext.prototype);
    Object.assign(gl, timerGl);
  }
  const fake = fakeRenderer({ float });
  const base = fake.renderer as unknown as {
    setPixelRatio(x: number): void;
    setSize(w: number, h: number): void;
    render(s: THREE.Object3D, c: THREE.Camera): void;
    compile(s: THREE.Object3D, c: THREE.Camera): Set<THREE.Material>;
  };
  base.setPixelRatio(ratio); // the ratio the test finds
  const baseRatio = base.setPixelRatio.bind(base), baseSize = base.setSize.bind(base), baseRender = base.render.bind(base);
  let width = 300, height = 150; // a canvas's size before anything sizes it
  const r = Object.assign(fake.renderer, {
    getContext: () => gl,
    getSize: (v: THREE.Vector2) => v.set(width, height),
    setPixelRatio: (x: number) => {
      ratio = x;
      baseRatio(x);
      sizes.push(`ratio ${x}`);
    },
    setSize: (w: number, h: number) => {
      width = w;
      height = h;
      baseSize(w, h);
      sizes.push(`size ${w}x${h}`);
    },
    shadowMap: { enabled: false, type: THREE.PCFShadowMap },
    renderLists: { dispose: () => {} },
    // A frame's scene is logged, and so are the shadow pass's warm draw (its camera on WARM_LAYER alone) and the
    // warm-up's pass draws (once a run of them); a frame's pass draws are not.
    render: (s: THREE.Object3D, c: THREE.Camera) => {
      if (s instanceof THREE.Scene && c.layers.mask !== 1 << WARM_LAYER) {
        scene = s;
        log.push(drawnSince === 0 ? 'first' : 'draw');
        spans.push('S');
        if (drawnSince++ === 0) firstAct?.();
      } else if (s instanceof THREE.Scene) {
        log.push('shadow');
        warmed.push(s);
      } else if (fake.renderer.getRenderTarget() === null && (s as Partial<THREE.Mesh>).material !== undefined) {
        spans.push('O');
      } else if (drawnSince === 0 && log.at(-1) !== 'warm') {
        log.push('warm');
      }
      baseRender(s, c);
    },
    compileAsync: (s: THREE.Object3D, c: THREE.Camera) => {
      if (!(s instanceof THREE.Scene)) { // a pass's quad, compiled ahead (compileQuads): at once, as three's with the program ready
        if (log.at(-1) !== 'quad') log.push('quad');
        base.compile(s, c);
        return Promise.resolve(s);
      }
      log.push('compile');
      drawnSince = 0;
      base.compile(s, c); // recorded with the target in use, as three compiles for it
      return new Promise<void>((done) => setTimeout(done, compiles[Math.min(compiled++, compiles.length - 1)]));
    },
  }) as unknown as THREE.WebGLRenderer;
  const doc = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1 });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => {
    log.push('ask');
    let ms = drawnSince === 1 && firstMs !== null ? firstMs : frames[Math.min(Math.max(compiled - 1, 0), frames.length - 1)];
    if (hitch && compiled === 1 && drawnSince === hitch.after) {
      ms = hitch.ms;
      hitch = null;
    }
    return setTimeout(() => cb(Date.now()), ms);
  });
  vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
  return {
    r,
    fake,
    finish: Finish.for(r),
    spans,
    doc,
    setFrameMs: (...ms) => (frames = ms),
    setCompileMs: (ms) => (compiles = ms),
    setFirstFrameMs: (ms) => (firstMs = ms),
    onFirstDraw: (act) => (firstAct = act),
    setHitch: (after, ms) => (hitch = { after, ms }),
    sizes,
    log,
    warmed,
    idleTimeouts,
    idleSlices: (slices = []) => vi.stubGlobal('requestIdleCallback', (cb: (d: IdleDeadline) => void, o?: IdleRequestOptions) => {
      log.push('idle');
      idleTimeouts.push(o?.timeout ?? Infinity);
      const { left, timedOut = false, meanwhile } = slices.shift() ?? { left: 50 };
      return setTimeout(() => {
        meanwhile?.();
        cb({ didTimeout: timedOut, timeRemaining: () => left });
      }, 0);
    }),
    scene: () => scene,
  };
}

/** Every preset's frames take `ms`. */
const rigFrames = (rig: Rigged, ms: number): void => rig.setFrameMs(ms);

/** Runs the test to its end on the fake clock; `after` lets something happen at `at` ms. */
async function probeFor(
  rig: Rigged, signal: AbortSignal = new AbortController().signal, at?: { ms: number; act: () => void }, d: Device = { touch: false, shortSide: 900 },
): Promise<{ out: Measured[]; ms: number }> {
  const start = Date.now();
  let out: Measured[] | null = null;
  void runProbe(rig.r, d, signal).then((m) => (out = m));
  if (at) {
    await vi.advanceTimersByTimeAsync(at.ms);
    at.act();
  }
  for (let i = 0; i < 400 && out === null; i++) await vi.advanceTimersByTimeAsync(100);
  if (out === null) throw new Error('the test never ended');
  return { out, ms: Date.now() - start };
}

describe('runProbe ends with an answer (R15h, R15i, R15j)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test('a slow first compile is not counted: fast frames after it still measure and fit', async () => {
    const rig = rigProbe();
    rig.setCompileMs([7500, 0]); // past the old 8 s from the call (the M5 spent about 5 s)
    const { out } = await probeFor(rig);
    expect(out).toHaveLength(1);
    expect(out[0].preset).toBe('high');
    expect(out[0].ms).toBeLessThanOrEqual(FRAME_FIT_MS);
  });

  test('frames too slow for 8 s of measuring: the preset in progress does not fit, with a finite time', async () => {
    const rig = rigProbe();
    rig.setFrameMs(34); // under twice the limit, so no preset stops early: each takes 80 frames, 2.7 s
    const { out, ms } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium', 'low']);
    const low = out[2];
    expect(Number.isFinite(low.ms)).toBe(true);
    expect(low.ms).toBeGreaterThan(FRAME_FIT_MS);
    expect(low.ms).toBeCloseTo(2 * FRAME_FIT_MS, 5);
    expect(low.cut).toBe(true); // so the answer is confirmed on the next load (R22d)
    expect(out[0]).not.toHaveProperty('cut');
    expect(ms).toBeLessThan(8500); // ended by the measuring deadline, not by running Low to its end
    expect(pickPreset('apple', { touch: false, shortSide: 900 }, out)).toBe('low');
  });

  test('a compile that never ends in time trips the 20 s cap: the first preset does not fit', async () => {
    const rig = rigProbe();
    rig.setCompileMs([25_000]);
    const { out, ms } = await probeFor(rig);
    expect(out).toEqual([{ preset: 'high', ms: 2 * FRAME_FIT_MS, gpu: false, cut: true }]);
    expect(ms).toBeGreaterThanOrEqual(20_000);
    expect(ms).toBeLessThan(20_200);
  });

  test('an abort, or the page hidden, still ends with nothing measured, and the renderer as it was found (M12)', async () => {
    const stop = new AbortController();
    const first = rigProbe();
    const aborted = await probeFor(first, stop.signal, { ms: 1000, act: () => stop.abort() });
    expect(aborted.out).toEqual([]);
    // The test drew at the window's size (1280 x 720, at the preset's ratio); it puts back the ratio of 2 and the
    // 300 x 150 it found, last of all.
    expect(first.sizes).toContain('size 1280x720');
    expect(first.sizes.slice(-2)).toEqual(['ratio 2', 'size 300x150']);
    vi.unstubAllGlobals();
    const rig = rigProbe();
    rig.setFrameMs(34);
    const hidden = await probeFor(rig, undefined, {
      ms: 4000, // High measured, Medium under way
      act: () => {
        rig.doc.hidden = true;
        rig.doc.dispatchEvent(new Event('visibilitychange'));
      },
    });
    expect(hidden.out).toEqual([]);
    expect(rig.sizes.slice(-2)).toEqual(['ratio 2', 'size 300x150']);
  });

  test('a slow compile of the second preset is not counted: it still measures, and fits', async () => {
    const rig = rigProbe();
    rig.setFrameMs(34, 16); // High measures slow (80 frames, 2.7 s) and does not fit; Medium's frames fit
    rig.setCompileMs([0, 7000]);
    const { out } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium']);
    expect(out[0].ms).toBeGreaterThan(FRAME_FIT_MS);
    expect(out[1].ms).toBeLessThanOrEqual(FRAME_FIT_MS);
    expect(out[1].ms).toBeCloseTo(16, 5); // measured, not the cut's 2 x the limit
  });

  test("a slow first frame of each preset is not counted: the test still walks to an answer", async () => {
    const rig = rigProbe();
    rig.setFrameMs(34, 34, 16); // High and Medium measure slow and do not fit; Low fits
    rig.setFirstFrameMs(3000); // each preset's first frame compiles what compileAsync missed
    const { out, ms } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium', 'low']);
    expect(out[0].ms).toBeGreaterThan(FRAME_FIT_MS);
    expect(out[1].ms).toBeGreaterThan(FRAME_FIT_MS);
    expect(out[1].ms).toBeLessThan(2 * FRAME_FIT_MS); // measured, not cut short
    expect(out[2].ms).toBeCloseTo(16, 5);
    expect(ms).toBeGreaterThan(9000 + 6000); // three 3 s first frames, and about 6.6 s of frames that measure
    expect(pickPreset('apple', { touch: false, shortSide: 900 }, out)).toBe('low');
  });

  test('frames of 200 ms still trip the 8 s of measuring: the preset in progress does not fit, with a finite time', async () => {
    const rig = rigProbe();
    rig.setFrameMs(200); // over twice the limit: each preset stops after 10 measured frames, 5.8 s counted
    const { out } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium']);
    expect(out[0].ms).toBeGreaterThan(FRAME_FIT_MS);
    expect(out[1]).toEqual({ preset: 'medium', ms: 2 * FRAME_FIT_MS, gpu: false, cut: true }); // cut during its warm-up
    expect(Number.isFinite(out[0].ms)).toBe(true);
    expect(pickPreset('apple', { touch: false, shortSide: 900 }, out)).toBe('low'); // as when 34 ms frames trip it
  });

  test('a preset draws its first frame, then 20 warm-up frames, then 60 measured ones', async () => {
    const rig = rigProbe();
    const { out } = await probeFor(rig);
    expect(out).toEqual([{ preset: 'high', ms: 16, gpu: false }]);
    expect(rig.log.filter((e) => e === 'first')).toHaveLength(1);
    expect(rig.log.filter((e) => e === 'draw')).toHaveLength(20 + 60);
  });

  test("each preset's first frame ends its task: what it queued runs before the next frame is asked for", async () => {
    const rig = rigProbe();
    rig.setFrameMs(34, 34, 16);
    rig.onFirstDraw(() => setTimeout(() => rig.log.push('task'), 0)); // input, or the title's own work
    const { out } = await probeFor(rig);
    expect(out).toHaveLength(3);
    const after = rig.log.flatMap((e, i) => (e === 'first' ? [rig.log.slice(i + 1).find((x) => x === 'task' || x === 'ask')] : []));
    expect(after).toEqual(['task', 'task', 'task']);
  });

  test('the test meshes skip frustum culling: each is one draw, always in view; the sky\'s are at infinity, unculled too', async () => {
    const rig = rigProbe();
    await probeFor(rig);
    const meshes: THREE.Mesh[] = [];
    rig.scene()!.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    const own = meshes.filter((m): m is THREE.InstancedMesh => m instanceof THREE.InstancedMesh);
    expect(own.map((m) => m.count)).toEqual([2000, 1]); // the slabs and the ground, as before the new look (R6-5)
    expect(meshes.map((m) => m.name).filter(Boolean)).toEqual(['skyDome', 'skyMoon']);
    expect(meshes).toHaveLength(4);
    expect(meshes.map((m) => m.frustumCulled)).toEqual([false, false, false, false]);
  });

  test('R6-2: the light from the sky is built after the first task break, once the warm step has run, before the first compile', async () => {
    const rig = rigProbe();
    let out: Measured[] | null = null;
    void runProbe(rig.r, { touch: false, shortSide: 900 }, new AbortController().signal).then((m) => (out = m));
    expect(rig.log).toEqual([]); // nothing in the call's own task: the title paints first
    for (let i = 0; i < 400 && out === null; i++) await vi.advanceTimersByTimeAsync(100);
    expect(out).toHaveLength(1);
    // The warm step first, so the PMREM shaders compile once (warmWhenIdle holds it while the test runs); held, two
    // bakes and no timed one; then the scene's compile.
    expect(rig.log.slice(0, 4)).toEqual(['warmEnv', 'bake', 'bake', 'compile']);
    expect(rig.log.filter((e) => e === 'bake' || e === 'timed' || e === 'release')).toEqual(['bake', 'bake']);
  });

  test("the warm step's parts to come (its staged draws), each in an idle slice of its own, before the light's bakes", async () => {
    const rig = rigProbe();
    envMock.parts = 2;
    rig.idleSlices();
    const { out } = await probeFor(rig);
    expect(out).toHaveLength(1);
    expect(rig.log.slice(0, rig.log.indexOf('compile') + 1)).toEqual([
      'idle', 'warmEnv', 'idle', 'warmEnv part', 'idle', 'warmEnv part', 'idle', 'bake', 'bake', 'idle', 'compile',
    ]);
  });

  test('R6-7: before its first frame the test builds its programs a step per idle slice: the scene\'s, the passes\' ahead, their warm draws, the shadow warm draw', async () => {
    const rig = rigProbe();
    rig.idleSlices();
    rig.setFrameMs(40, 16); // High does not fit: Medium too, whose passes are warmed already
    const { out } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium']);
    const firstPreset = rig.log.slice(0, rig.log.indexOf('first'));
    const head = [
      'idle', 'warmEnv', // applied, and the title has painted
      'idle', 'bake', 'bake',
      'idle', 'compile', // the scene's, off the page
      'idle', 'quad', // every pass's program, off the page
    ];
    expect(firstPreset.slice(0, head.length)).toEqual(head);
    expect(firstPreset.at(-1)).toBe('ask');
    // Each pass's draw alone (its pipeline), a slice each, then the warm-up's draws in a slice of their own; then the
    // shadow pass's depth programs, a kind a slice (its slabs and ground, its sky's meshes).
    const rest = firstPreset.slice(head.length, -1);
    const warms = rest.slice(0, rest.indexOf('shadow') - 1), shadows = rest.slice(warms.length);
    expect(warms.length / 2).toBeGreaterThan(2);
    expect(warms).toEqual(warms.map((_, i) => (i % 2 === 0 ? 'idle' : 'warm')));
    const shadowsOn = { shadowMap: { enabled: true } } as unknown as THREE.WebGLRenderer;
    expect(shadows.length / 2).toBe(new ShadowWarm().kinds(shadowsOn, rig.scene()!).length);
    expect(shadows.length / 2).toBeGreaterThan(1);
    expect(shadows).toEqual(shadows.map((_, i) => (i % 2 === 0 ? 'idle' : 'shadow')));
    const second = rig.log.slice(rig.log.lastIndexOf('compile') - 2);
    expect(second.slice(0, second.indexOf('first'))).toEqual(['idle', 'idle', 'compile', 'idle', 'idle', 'idle', 'ask']); // nothing left to warm
  });

  test('fix round 1, M-2: a step waits for an idle slice with WARM_STEP_MIN_IDLE_MS left, or for the slice\'s timeout', async () => {
    const rig = rigProbe();
    let ahead = 0; // the page's clock, moved on by the waits for the slices
    const now = performance.now.bind(performance);
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now() + ahead);
    const waited = (ms: number) => (): void => void (ahead += ms);
    // the first two slices are nearly spent, the third has timed out though spent: the first step runs in the third
    rig.idleSlices([
      { left: WARM_STEP_MIN_IDLE_MS - 2, meanwhile: waited(60) },
      { left: 0, meanwhile: waited(60) },
      { left: 0, timedOut: true, meanwhile: waited(80) },
    ]);
    const { out } = await probeFor(rig).finally(() => clock.mockRestore());
    expect(out).toHaveLength(1);
    expect(rig.log.slice(0, rig.log.indexOf('warmEnv') + 1)).toEqual(['idle', 'idle', 'idle', 'warmEnv']);
    expect(rig.log.slice(rig.log.indexOf('warmEnv'), rig.log.indexOf('compile') + 1)).toEqual(['warmEnv', 'idle', 'bake', 'bake', 'idle', 'compile']);
    // the waits for one step never add up past IDLE_WAIT_MS (200 ms): a page never idle long still gets its test
    const [a, b, c, d] = rig.idleTimeouts;
    expect(a).toBeLessThanOrEqual(200);
    expect(a).toBeGreaterThan(190);
    expect(b).toBeLessThanOrEqual(140); // the 60 ms the first slice came after are off it
    expect(b).toBeGreaterThan(130);
    expect(c).toBeLessThanOrEqual(80);
    expect(c).toBeGreaterThan(70);
    expect(d).toBeGreaterThan(190); // the next step's wait starts afresh
  });

  test('R6-7: a run\'s kit compiling during Test again compiles for the run and warms the run\'s scene, never the test\'s', async () => {
    const rig = rigProbe();
    rig.r.shadowMap.enabled = true; // the run's shadows are on
    const run = runOn(rig.finish);
    const figures = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    let into: unknown = 'none';
    const warmsOf = (s: THREE.Object3D): number => rig.warmed.filter((w) => w === s).length;
    const { out } = await probeFor(rig, undefined, {
      ms: 1000,
      act: () => {
        run.scene.add(figures); // the people's kit arrives mid-test, and compiles
        void rig.finish.compile(() => {
          into = rig.r.getRenderTarget();
          return Promise.resolve();
        });
      },
    });
    expect(out).toHaveLength(1);
    expect(into).not.toBeNull(); // the run's High draws into a scene target: so its kit compiled
    expect(into).not.toBe('none');
    const testScene = rig.scene()!;
    // The test's own warm draws alone, one a kind of depth program (its slabs and ground, its sky's meshes).
    const testKinds = new ShadowWarm().kinds(rig.r, testScene).length;
    expect(testKinds).toBeGreaterThan(1);
    expect(warmsOf(testScene)).toBe(testKinds);
    expect(warmsOf(run.scene)).toBe(1); // the run's kit, warmed for the run once it had it back
    expect(rig.finish.hold().bound!.scene).toBe(run.scene);
  });

  test('R6-2: the light from the sky and the sky dome are freed on every way out', async () => {
    const domes = vi.spyOn(SkyDome.prototype, 'dispose');
    const done = rigProbe();
    await probeFor(done);
    expect(envMock.maps.map((m) => m.disposed)).toEqual([1, 1]);
    expect(domes).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
    const stop = new AbortController();
    const aborted = rigProbe();
    rigFrames(aborted, 34);
    await probeFor(aborted, stop.signal, { ms: 1000, act: () => stop.abort() });
    expect(envMock.maps.map((m) => m.disposed)).toEqual([1, 1]);
    expect(domes).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
    const thrown = rigProbe();
    thrown.onFirstDraw(() => {
      throw new Error('a lost draw');
    });
    expect((await probeFor(thrown)).out).toEqual([]);
    expect(envMock.maps.map((m) => m.disposed)).toEqual([1, 1]);
    expect(domes).toHaveBeenCalledTimes(3);
    domes.mockRestore();
  });

  test('R22b: one 214 ms hitch among fast frames no longer fails a preset', async () => {
    const rig = rigProbe();
    rig.setFrameMs(17); // fits: 17 ms is under 18.2
    rig.setHitch(25, 214); // the fifth measured frame: a long task on the main thread, in the first ten
    const { out } = await probeFor(rig);
    expect(out).toEqual([{ preset: 'high', ms: 17, gpu: false }]);
  });

  test('R22b: uniformly slow frames still fail, and stop their preset early', async () => {
    const rig = rigProbe();
    rig.setFrameMs(40, 40, 17); // over twice the limit at High and Medium
    const { out } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium', 'low']);
    expect(out[0].ms).toBe(40);
    expect(out[1].ms).toBe(40);
    expect(out[2].ms).toBe(17);
    expect(rig.log.filter((e) => e === 'draw')).toHaveLength(2 * (20 + 10) + 20 + 60); // ten measured frames each, then Low's sixty
  });

  test("R22b: with a GPU timer, the early stop waits for the chip's own times, so a hitch in the frame times before they come in fails nothing", async () => {
    const rig = rigProbe({ gpuMs: 5 });
    rig.setFrameMs(17);
    rig.setHitch(23, 214); // the second measured frame, while no GPU result has come in yet
    const { out } = await probeFor(rig);
    expect(out).toEqual([{ preset: 'high', ms: 5, gpu: true }]);
  });

  test("R22b: with a GPU timer, a chip that is slow on its own times still stops early", async () => {
    const rig = rigProbe({ gpuMs: 30 }); // over twice the 12 ms limit
    rig.setFrameMs(17);
    const { out } = await probeFor(rig);
    expect(out.map((m) => [m.preset, m.ms, m.gpu])).toEqual([['high', 30, true], ['medium', 30, true], ['low', 30, true]]);
    expect(rig.log.filter((e) => e === 'draw').length).toBeLessThan(3 * (20 + 20)); // each stopped near its tenth GPU time
  });

  test('each preset draws through its own plan: the scene into the scene target at its smoothing, its passes, then the output on the canvas', async () => {
    const rig = rigProbe();
    rig.setFrameMs(34, 34, 16); // High and Medium do not fit: all three are drawn
    const seen: { plan: object; into: boolean; size: number[] | null }[] = [];
    rig.onFirstDraw(() => {
      const t = rig.finish.sceneTarget;
      seen.push({ plan: { ...rig.finish.plan }, into: rig.r.getRenderTarget() === t && t !== null, size: t && [t.width, t.height] });
    });
    const { out } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium', 'low']);
    // At the window's size (1280 x 720 at a ratio of 1): what the drawing buffer is.
    expect(seen).toEqual([
      { plan: { route: 'passes', samples: 4, ao: true, glow: true, float: true }, into: true, size: [1280, 720] },
      { plan: { route: 'passes', samples: 0, ao: false, glow: true, float: true }, into: true, size: [1280, 720] },
      { plan: { route: 'direct', samples: 0, ao: false, glow: false, float: false }, into: false, size: null },
    ]);
    // Bound with all the light, so High's frames take its soft corner shadows too: at dusk a run's share asks none
    // (aoFor), but the test is of the preset's whole cost, "at dusk with all finishing passes" (spec §6.4).
    const gtao = rig.fake.draws.filter((d) => (d.material as THREE.ShaderMaterial | undefined)?.defines?.PERSPECTIVE_CAMERA !== undefined);
    expect(gtao.length).toBeGreaterThan(80); // in every High frame, and the compile's warm-up
  });

  test('R6-3: without half-float targets every preset is drawn straight to the screen, with no scene target', async () => {
    const rig = rigProbe({ float: false });
    rig.setFrameMs(34, 34, 16);
    const routes: string[] = [];
    rig.onFirstDraw(() => routes.push(`${rig.finish.plan.route} ${rig.finish.sceneTarget === null}`));
    const { out } = await probeFor(rig);
    expect(out).toHaveLength(3);
    expect(routes).toEqual(['direct true', 'direct true', 'direct true']);
  });

  test('with a GPU timer, a measured frame is timed whole: its scene, its passes and the output pass on the canvas', async () => {
    const rig = rigProbe({ gpuMs: 5 });
    const { out } = await probeFor(rig);
    expect(out).toEqual([{ preset: 'high', ms: 5, gpu: true }]);
    const timed = rig.spans.join(' ').match(/q\+ [^q]*q-/g) ?? [];
    expect(timed.length).toBeGreaterThanOrEqual(60);
    for (const span of timed) expect(span).toBe('q+ S O q-');
  });

  /** A run bound to the Finish and drawing through it on High, compiled: what Test again finds (R6-1). */
  function runOn(f: Finish): { scene: THREE.Scene; camera: THREE.PerspectiveCamera; light: { night: number; dim: number; sun: number }; held: FinishHold } {
    const run = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), light: { night: 0, dim: 1, sun: 1 } };
    f.bind(run.scene, run.camera, run.light);
    f.setSize(2560, 1440);
    f.apply(finishPlan(presetValues('high', desk), presetValues('high', desk), true));
    f.compile(() => new Set<THREE.Material>());
    return { ...run, held: f.hold() };
  }

  test('R6-1: a scene bound and routed before the test still is after it: finished, aborted and thrown', async () => {
    for (const way of ['finished', 'aborted', 'thrown'] as const) {
      const rig = rigProbe();
      const run = runOn(rig.finish);
      expect([run.held.runCompiled, run.held.passesDue]).toEqual([true, false]);
      const during: (THREE.Scene | undefined)[] = [];
      rig.onFirstDraw(() => {
        during.push(rig.finish.hold().bound?.scene);
        if (way === 'thrown') throw new Error('a lost draw');
      });
      const stop = new AbortController();
      if (way === 'aborted') rig.setFrameMs(34);
      const { out } = await probeFor(rig, stop.signal, way === 'aborted' ? { ms: 1000, act: () => stop.abort() } : undefined);
      expect(out.length > 0, way).toBe(way === 'finished');
      expect(during[0], way).toBe(rig.scene()); // the test drew bound to its own scene
      const back = rig.finish.hold();
      expect(back.bound!.scene, way).toBe(run.scene);
      expect(back.bound!.camera, way).toBe(run.camera);
      expect(back.bound!.light, way).toBe(run.light);
      expect(back.plan, way).toBe(run.held.plan);
      expect([back.width, back.height, back.runCompiled, back.passesDue], way).toEqual([2560, 1440, true, false]);
      expect(rig.finish.sceneTarget!.samples, way).toBe(4);
      expect([rig.finish.sceneTarget!.width, rig.finish.sceneTarget!.height], way).toEqual([2560, 1440]);
      vi.unstubAllGlobals();
    }
  });

  test('fix round 1, M-4: a run that lets the Finish go during the test leaves it unbound, the test\'s targets freed; one that takes it keeps it', async () => {
    for (const meanwhile of ['unbind', 'bind'] as const) {
      const rig = rigProbe();
      runOn(rig.finish);
      const next = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), light: { night: 0, dim: 1, sun: 1 } };
      const { out } = await probeFor(rig, undefined, {
        ms: 1000,
        act: () => (meanwhile === 'unbind' ? rig.finish.unbind() : rig.finish.bind(next.scene, next.camera, next.light)),
      });
      expect(out, meanwhile).toHaveLength(1);
      if (meanwhile === 'unbind') {
        expect(rig.finish.hold().bound, meanwhile).toBeNull();
        expect(rig.finish.sceneTarget, meanwhile).toBeNull(); // the targets the test's later frames made are freed
      } else {
        expect(rig.finish.hold().bound!.scene, meanwhile).toBe(next.scene); // the run that took it keeps it
      }
      vi.unstubAllGlobals();
    }
  });

  test('R6-1: with nothing bound before, the test leaves the Finish unbound and its targets freed', async () => {
    const rig = rigProbe();
    const plan = rig.finish.plan;
    expect(rig.finish.hold().bound).toBeNull();
    let target: THREE.WebGLRenderTarget | null = null;
    const freed = vi.fn();
    rig.onFirstDraw(() => {
      target = rig.finish.sceneTarget;
      target?.addEventListener('dispose', freed);
    });
    const { out } = await probeFor(rig);
    expect(out).toEqual([{ preset: 'high', ms: 16, gpu: false }]);
    expect(target).not.toBeNull(); // High drew into a scene target
    expect(freed).toHaveBeenCalled();
    expect(rig.finish.hold().bound).toBeNull();
    expect(rig.finish.sceneTarget).toBeNull();
    expect(rig.finish.plan).toBe(plan);
  });

  test('R22a: on a phone the test measures Low only, and on a tablet it starts at Medium', async () => {
    const phone = await probeFor(rigProbe(), undefined, undefined, { touch: true, shortSide: 390 });
    expect(phone.out.map((m) => m.preset)).toEqual(['low']);
    vi.unstubAllGlobals();
    const rig = rigProbe();
    rig.setFrameMs(40, 17);
    const tablet = await probeFor(rig, undefined, undefined, { touch: true, shortSide: 820 });
    expect(tablet.out.map((m) => m.preset)).toEqual(['medium', 'low']);
  });
});
