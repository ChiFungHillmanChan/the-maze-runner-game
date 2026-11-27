import * as THREE from 'three';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import type { Phase, TimePoint } from '../../src/core/clock';
import { applyGraphics, createRenderer, createScene, setChosenSource, SHADOW_LEVELS, skyView, VIEW_FOV, viewFar } from '../../src/render/scene';
import { pixelRatioForBudget } from '../../src/render/gfx/budget';
import { Finish } from '../../src/render/gfx/finish';
import { FINISH_LOOK } from '../../src/render/gfx/finishPasses';
import { presetValues } from '../../src/render/gfx/settings';
import { skyAt } from '../../src/render/sky';
import { fakeRenderer } from './fakeRenderer';

/** What createRenderer asked of the WebGL context: Node has none, so the renderer is a stand-in that records it. */
const made = vi.hoisted(() => ({ params: [] as unknown[], fogPatched: [] as boolean[] }));
vi.mock('three', async (orig) => {
  const real = await orig<typeof import('three')>();
  class WebGLRenderer {
    domElement = {};
    debug = { checkShaderErrors: false };
    shadowMap = { enabled: true, type: 0 };
    outputColorSpace = '';
    constructor(params: unknown) {
      made.params.push(params);
      made.fogPatched.push(real.ShaderChunk.fog_fragment.includes('Fog parity'));
    }
  }
  return { ...real, WebGLRenderer };
});

describe('the camera\'s far plane follows the fog', () => {
  test('130 m by day as before, and about 10 m past the 25 m night fog', () => {
    expect(viewFar(CONFIG.FOG_DAY)).toBeCloseTo(130);
    expect(viewFar(CONFIG.FOG_NIGHT)).toBeCloseTo(CONFIG.FOG_NIGHT + 10);
  });

  test('at every moment it stands at least the margin past where the fog hides everything, and grows with the fog', () => {
    const lengths: Record<Phase, number> = { day: CONFIG.DAY, dusk: CONFIG.DUSK, night: CONFIG.NIGHT, dawn: CONFIG.DAWN };
    for (const phase of ['dawn', 'day', 'dusk', 'night'] as const) {
      for (let i = 0; i <= 40; i++) {
        const tp: TimePoint = { day: 3, phase, t: (lengths[phase] * i) / 40 };
        const fog = skyAt(tp).fogFar;
        expect(viewFar(fog)).toBeGreaterThanOrEqual(fog + CONFIG.FAR_PLANE.minMargin - 1e-9);
        expect(viewFar(fog)).toBeLessThanOrEqual(viewFar(CONFIG.FOG_DAY) + 1e-9);
      }
    }
    for (let f = CONFIG.FOG_NIGHT; f < CONFIG.FOG_DAY; f += 5) expect(viewFar(f + 5)).toBeGreaterThan(viewFar(f));
  });
});

describe('no seam where the far plane cuts (R17)', () => {
  const DAY_FAR = viewFar(CONFIG.FOG_DAY);

  test('no seam at dusk or dawn: whenever the far plane is shorter than the day\'s, the background is the fog colour', () => {
    let shortened = 0, blended = 0;
    for (const [phase, length] of [['dusk', CONFIG.DUSK], ['dawn', CONFIG.DAWN]] as const) {
      for (let t = 0; t <= length + 1e-9; t += 0.25) {
        const sky = skyAt({ day: 1, phase, t });
        const view = skyView(sky);
        // Nothing the fog leaves visible is ever cut.
        expect(view.far).toBeGreaterThanOrEqual(sky.fogFar + CONFIG.FAR_PLANE.minMargin - 1e-9);
        expect(view.far).toBeLessThanOrEqual(DAY_FAR + 1e-9);
        if (view.far < DAY_FAR - 1e-9) {
          shortened++;
          expect(view.background).toBe(sky.fogColor);
        } else if (view.background !== sky.background) blended++;
      }
    }
    expect(shortened).toBeGreaterThan(100); // most of dusk and dawn draws short: the check is not empty
    expect(blended).toBeGreaterThan(0); // the background blends toward the fog before the plane comes in
  });

  test('the night still draws only fog + 10 m', () => {
    const sky = skyAt({ day: 1, phase: 'night', t: 50 });
    expect(sky.fogFar).toBe(CONFIG.FOG_NIGHT);
    expect(skyView(sky).far).toBeCloseTo(CONFIG.FOG_NIGHT + 10);
    expect(skyView(sky).background).toBe(sky.fogColor);
  });

  test('by day nothing changes', () => {
    expect(CONFIG.FAR_PLANE.blend).toBe(20);
    const sky = skyAt({ day: 1, phase: 'day', t: CONFIG.DAY / 2 });
    expect(skyView(sky)).toEqual({ far: DAY_FAR, background: sky.background });
    expect(DAY_FAR).toBeCloseTo(130);
  });
});

describe('graphics values on the renderer', () => {
  afterEach(() => vi.unstubAllGlobals());
  const DEVICE = { touch: false, shortSide: 1080 };

  test('shadow levels', () => {
    expect(SHADOW_LEVELS).toEqual({
      off: { size: 0, radius: 1 }, low: { size: 1024, radius: 1 }, medium: { size: 2048, radius: 1 },
      high: { size: 2048, radius: 2 }, ultra: { size: 4096, radius: 2 },
    });
  });

  test('applyGraphics: budget ratio, shadow size and radius; true only when shadows toggle', () => {
    vi.stubGlobal('window', { devicePixelRatio: 2 });
    let ratio = 1;
    const sets: number[] = [];
    const renderer = {
      getPixelRatio: () => ratio,
      setPixelRatio: (r: number) => { ratio = r; sets.push(r); },
      shadowMap: { enabled: false },
    } as unknown as THREE.WebGLRenderer;
    const sun = new THREE.DirectionalLight();
    const high = presetValues('high', DEVICE);
    const medium = presetValues('medium', DEVICE);

    expect(applyGraphics(renderer, sun, high, 1, 1920, 1080)).toBe(true); // off -> on
    expect(ratio).toBeCloseTo(1.389, 3);
    expect(sun.shadow.mapSize.x).toBe(2048);
    expect(sun.shadow.radius).toBe(2);
    expect(renderer.shadowMap.enabled).toBe(true);
    expect(sun.castShadow).toBe(true);

    const dispose = vi.fn();
    sun.shadow.map = { width: 2048, dispose } as unknown as THREE.WebGLRenderTarget;
    expect(applyGraphics(renderer, sun, medium, 1, 1920, 1080)).toBe(false);
    expect(sun.shadow.radius).toBe(1);
    expect(sun.shadow.mapSize.x).toBe(2048);
    expect(dispose).not.toHaveBeenCalled(); // same size: the map stays

    const off = { ...medium, shadows: 'off' as const };
    expect(applyGraphics(renderer, sun, off, 1, 1920, 1080)).toBe(true); // on -> off
    expect(dispose).toHaveBeenCalledOnce();
    expect(sun.shadow.map).toBeNull();
    expect(renderer.shadowMap.enabled).toBe(false);
    expect(sun.castShadow).toBe(false);
  });

  test('an unchanged ratio is not set again, as setting it clears the canvas', () => {
    vi.stubGlobal('window', { devicePixelRatio: 2 });
    let ratio = 1;
    const setPixelRatio = vi.fn((r: number) => { ratio = r; });
    const renderer = { getPixelRatio: () => ratio, setPixelRatio, shadowMap: { enabled: false } } as unknown as THREE.WebGLRenderer;
    const sun = new THREE.DirectionalLight();
    const v = presetValues('high', DEVICE);
    applyGraphics(renderer, sun, v, 1, 1920, 1080);
    applyGraphics(renderer, sun, v, 1, 1920, 1080);
    expect(setPixelRatio).toHaveBeenCalledTimes(1);
  });
});

describe('the scene kit keeps the old Graphics row working', () => {
  afterEach(() => vi.unstubAllGlobals());
  const DEVICE = { touch: false, shortSide: 1080 };

  /**
   * The smallest fake createScene runs on: a renderer (fakeRenderer.ts) with a canvas whose parent is a sized
   * container, and a window that records its resize listener. What createScene touches of the window:
   * devicePixelRatio / innerWidth / innerHeight / add- and removeEventListener.
   */
  function rig(start: Parameters<typeof createScene>[1], w = 1920, h = 1080, dpr = 2) {
    const size = { w, h, reads: 0 };
    const container = {
      get clientWidth() { size.reads++; return size.w; },
      get clientHeight() { size.reads++; return size.h; },
    };
    const win = { devicePixelRatio: dpr, innerWidth: 800, innerHeight: 600, onResize: null as null | (() => void) };
    vi.stubGlobal('window', {
      get devicePixelRatio() { return win.devicePixelRatio; },
      innerWidth: 800, innerHeight: 600,
      addEventListener: (_: string, f: () => void) => { win.onResize = f; },
      removeEventListener: () => {},
    });
    const fake = fakeRenderer({ parent: container });
    const { renderer, sets } = fake;
    /** The renderer's own draw and compile, before createScene. */
    const own = { render: renderer.render, compile: renderer.compile, compileAsync: renderer.compileAsync };
    const kit = createScene(renderer, start);
    return { kit, renderer, size, win, sets, ratio: fake.ratio, fake, own };
  }
  const ratioOf = (preset: 'low' | 'medium' | 'high', scale: number, w = 1920, h = 1080, dpr = 2) =>
    pixelRatioForBudget(w, h, dpr, presetValues(preset, DEVICE).pixelBudget, scale);

  test('createScene turns the shadows on before it returns', () => {
    const { kit, renderer } = rig('high');
    expect(renderer.shadowMap.enabled).toBe(true);
    expect(kit.lights.sun.castShadow).toBe(true);
    expect(kit.lights.sun.shadow.mapSize.x).toBe(2048);
    expect(kit.lights.sun.shadow.radius).toBe(2);
  });

  test('setQuality to another tier applies that tier\'s preset', () => {
    const { kit, renderer, ratio } = rig('high');
    expect(kit.setQuality('low', 1)).toBe(true); // high -> low keeps shadows on (1024), but draws straight to the screen
    expect(kit.lights.sun.shadow.mapSize.x).toBe(1024);
    expect(kit.lights.sun.shadow.radius).toBe(1);
    expect(ratio()).toBeCloseTo(ratioOf('low', 1));
    expect(renderer.shadowMap.enabled).toBe(true);
    expect(kit.quality.tier).toBe('low');
  });

  test('the same tier and scale again does nothing: no ratio set, no size read', () => {
    const { kit, sets, size } = rig('high');
    expect(kit.setQuality('low', 1)).toBe(true); // the route changed
    const setsBefore = sets.length, readsBefore = size.reads;
    expect(kit.setQuality('low', 1)).toBe(false);
    expect(kit.setQuality('low', 1)).toBe(false);
    expect(sets.length).toBe(setsBefore);
    expect(size.reads).toBe(readsBefore);
  });

  test('a new scale reapplies the last values at that scale', () => {
    const { kit, ratio } = rig('high');
    kit.setQuality('high', 0.8);
    expect(ratio()).toBeCloseTo(ratioOf('high', 0.8));
    expect(kit.quality).toEqual({ tier: 'high', scale: 0.8 });
    expect(kit.lights.sun.shadow.mapSize.x).toBe(2048);
  });

  test('custom values from applyGraphics survive a setQuality at the tier asked for', () => {
    const { kit } = rig('high');
    const custom = { ...presetValues('high', DEVICE), shadows: 'ultra' as const };
    kit.applyGraphics(custom, 1);
    expect(kit.lights.sun.shadow.mapSize.x).toBe(4096);
    kit.setQuality('high', 0.9);
    expect(kit.lights.sun.shadow.mapSize.x).toBe(4096);
    expect(kit.lights.sun.shadow.radius).toBe(2);
  });

  test('resize works the ratio out afresh from the new size, screen ratio, last values and last scale', () => {
    const { kit, size, win, ratio } = rig('high');
    kit.setQuality('high', 0.9);
    expect(ratio()).toBeCloseTo(ratioOf('high', 0.9));
    size.w = 1280; size.h = 720; win.devicePixelRatio = 1; // a monitor change
    kit.resize();
    expect(ratio()).toBeCloseTo(ratioOf('high', 0.9, 1280, 720, 1));
    expect(ratio()).toBeCloseTo(0.9);
    win.onResize?.(); // and the window's own listener does the same
    expect(ratio()).toBeCloseTo(0.9);
  });
  test('a change of screen ratio re-sizes the view and leaves the fov alone; dispose stops the watch (M11)', () => {
    const handlers: Array<{ fn: () => void; removed: boolean }> = [];
    let dpr = 2;
    vi.stubGlobal('window', {
      get devicePixelRatio() { return dpr; },
      innerWidth: 800, innerHeight: 600,
      addEventListener: () => {},
      removeEventListener: () => {},
      matchMedia: () => ({
        addEventListener: (_t: string, fn: () => void) => { handlers.push({ fn, removed: false }); },
        removeEventListener: (_t: string, fn: () => void) => { for (const h of handlers) if (h.fn === fn) h.removed = true; },
      }),
    });
    const { renderer, sizes, ratio } = fakeRenderer({ parent: { clientWidth: 1920, clientHeight: 1080 } });
    const kit = createScene(renderer, 'high');
    kit.camera.fov = 35; // a cutscene's own
    expect(ratio()).toBeCloseTo(ratioOf('high', 1));
    const sizesBefore = sizes.length;

    dpr = 1;
    const first = handlers[handlers.length - 1]!;
    first.removed = true;
    first.fn();
    expect(ratio()).toBeCloseTo(ratioOf('high', 1, 1920, 1080, 1));
    expect(sizes.length).toBe(sizesBefore + 1);
    expect(kit.camera.fov).toBe(35);
    expect(handlers).toHaveLength(2); // re-armed for the new ratio

    kit.dispose();
    expect(handlers[1]!.removed).toBe(true);
  });

  test('applyGraphics answers true when the route changes, and the context is made without antialiasing', () => {
    const { kit, fake } = rig('low');
    const high = presetValues('high', DEVICE);
    expect(kit.applyGraphics(high, 1)).toBe(true); // low -> high: the shadows stay on, the route goes to the passes
    expect(kit.applyGraphics({ ...high, ao: false }, 1, high)).toBe(false); // a step: the same route
    expect(Finish.for(fake.renderer).plan).toMatchObject({ route: 'passes', samples: 4, ao: false });
    expect(kit.applyGraphics(presetValues('low', DEVICE), 1)).toBe(true); // back to the screen
    expect(Finish.for(fake.renderer).sceneTarget).toBeNull();

    made.params.length = 0;
    made.fogPatched.length = 0;
    const appended: unknown[] = [];
    createRenderer({ appendChild: (c: unknown) => appended.push(c) } as unknown as HTMLElement);
    expect(made.params).toEqual([expect.objectContaining({ antialias: false })]);
    expect(made.fogPatched).toEqual([true]); // fog parity is in before the renderer exists, so before any compile
    expect(appended).toHaveLength(1);
  });

  test('kit.draw draws the scene with its camera through the Finish, Low straight to the canvas, High into the scene target; the renderer is its own', () => {
    const { kit, fake, own } = rig('low');
    expect([fake.renderer.render, fake.renderer.compile, fake.renderer.compileAsync]).toEqual([own.render, own.compile, own.compileAsync]);
    kit.draw();
    expect(fake.draws).toHaveLength(1);
    expect(fake.draws[0].scene).toBe(kit.scene);
    expect(fake.draws[0].camera).toBe(kit.camera); // the very camera placeEye and placeCamera place
    expect(fake.draws[0].target).toBeNull();
    expect(Finish.for(fake.renderer).sceneTarget).toBeNull(); // Low never makes a render target
    kit.applyGraphics(presetValues('high', DEVICE), 1);
    const before = fake.draws.length;
    kit.draw();
    const frame = fake.draws.slice(before);
    const drawn = frame[0], output = frame.at(-1)!;
    expect([drawn.scene, drawn.camera, drawn.target]).toEqual([kit.scene, kit.camera, Finish.for(fake.renderer).sceneTarget]);
    expect(frame.filter((d) => d.scene === kit.scene)).toEqual([drawn]); // the scene once: AO reads its depth (R3-2)
    expect(output.target).toBeNull(); // the output pass, on the canvas
    expect(frame.filter((d) => d.target === null)).toEqual([output]);
    expect(fake.renderer.getRenderTarget()).toBeNull();
    expect(fake.compiles).toHaveLength(0);
    expect([fake.renderer.render, fake.renderer.compile]).toEqual([own.render, own.compile]); // still nothing wraps them
    fake.renderer.render(kit.scene, kit.camera); // the renderer's own draw is its own: to the canvas, no output pass
    expect(fake.draws.at(-1)?.target).toBeNull();
    expect(fake.draws).toHaveLength(before + frame.length + 1);
  });

  test('kit.compile compiles within the call, through the Finish, for the target the scene is drawn into, and resolves', async () => {
    const { kit, fake } = rig('high');
    const finish = Finish.for(fake.renderer);
    const done = kit.compile();
    // All of it before compile returns: NightFlow.warmUp shows the hidden pool and the veil only meanwhile.
    expect(fake.compileAsyncs).toEqual([finish.sceneTarget]);
    expect(fake.compiles).toEqual([finish.sceneTarget]);
    // The finishing passes' programs, then the output pass's into the 1 x 1 scratch: nothing on the canvas
    expect(fake.draws.length).toBeGreaterThan(1);
    expect(fake.draws.every((d) => d.target !== null)).toBe(true);
    const scratch = fake.draws.at(-1)!.target!;
    expect([scratch.width, scratch.height]).toEqual([1, 1]);
    expect(fake.renderer.getRenderTarget()).toBeNull(); // as it was
    await expect(done).resolves.toBe(kit.scene); // what three's compileAsync resolves with
    const warmed = fake.draws.length;
    kit.applyGraphics(presetValues('low', DEVICE), 1);
    void kit.compile();
    expect(fake.compiles.at(-1)).toBeNull(); // Low: for the canvas
    expect(fake.draws).toHaveLength(warmed); // and no pass
  });

  test('kit.compile falls back to a plain compile through the Finish should compileAsync reject; a throw from the compile escapes', async () => {
    const { kit, fake } = rig('high');
    const finish = Finish.for(fake.renderer);
    const r = fake.renderer as unknown as {
      compileAsync(s: THREE.Object3D, c: THREE.Camera): Promise<unknown>;
      compile(s: THREE.Object3D, c: THREE.Camera): Set<THREE.Material>;
    };
    const ownAsync = r.compileAsync;
    r.compileAsync = function (this: typeof r, s, c) {
      this.compile(s, c);
      return Promise.reject(new Error('compile lost'));
    };
    await expect(kit.compile()).resolves.toBeInstanceOf(Set); // the plain compile's materials
    expect(fake.compiles).toEqual([finish.sceneTarget, finish.sceneTarget]);
    expect(fake.renderer.getRenderTarget()).toBeNull();

    r.compileAsync = ownAsync; // the fake's own, which compiles through this.compile at once
    r.compile = () => { throw new Error('bad shader'); };
    expect(() => kit.compile()).toThrow('bad shader'); // not swallowed, as before: it escapes compileAsync first
    expect(fake.renderer.getRenderTarget()).toBeNull();
  });

  test('R12-5: after a resize or a new scale, kit.draw draws into a scene target of the new drawing buffer\'s size', () => {
    const { kit, fake, size } = rig('high');
    const buffer = new THREE.Vector2();
    const drawnInto = (): number[] => {
      kit.draw();
      const t = [...fake.draws].reverse().find((d) => d.scene === kit.scene)!.target!;
      expect(t).toBe(Finish.for(fake.renderer).sceneTarget);
      return [t.width, t.height];
    };
    expect(drawnInto()).toEqual(fake.renderer.getDrawingBufferSize(buffer).toArray());
    size.w = 1280; size.h = 720;
    kit.resize();
    fake.renderer.getDrawingBufferSize(buffer);
    expect(buffer.x).toBe(Math.floor(1280 * fake.ratio()));
    expect(drawnInto()).toEqual(buffer.toArray());
    kit.applyGraphics(presetValues('high', DEVICE), 0.8); // dynamic resolution: a new ratio, a new drawing buffer
    expect(drawnInto()).toEqual(fake.renderer.getDrawingBufferSize(buffer).toArray());
  });

  test('R12-8: every draw in a kit.draw has one frame number, the counts reset once, and each kit.draw is one frame more', () => {
    const { kit, fake } = rig('high');
    const info = fake.renderer.info as unknown as { autoReset: boolean; resets: number; render: { frame: number } };
    kit.applyGraphics({ ...presetValues('high', DEVICE), ao: false, glow: false }, 1, presetValues('high', DEVICE)); // Smoothing alone
    const start = info.render.frame, resets = info.resets;
    kit.draw();
    expect(fake.draws.map((d) => d.frame)).toEqual([start + 1, start + 1]); // the scene, then the output pass
    expect(info.resets).toBe(resets + 1);
    expect(info.render.frame).toBe(start + 1);
    expect(info.autoReset).toBe(true); // as it was, between frames
    kit.draw();
    expect(fake.draws.slice(2).map((d) => d.frame)).toEqual([start + 2, start + 2]);
    expect(info.resets).toBe(resets + 2);
    kit.applyGraphics(presetValues('low', DEVICE), 1); // one draw a frame, counted the same
    kit.draw();
    expect(fake.draws.slice(4).map((d) => d.frame)).toEqual([start + 3]);
    expect(info.render.frame).toBe(start + 3);
    expect(info.resets).toBe(resets + 3);
  });

  test('R3-12: with AO and Glow & colour on, GTAO\'s draws, the combine, bloom\'s mips and the grade share the frame\'s number too', () => {
    const { kit, fake } = rig('high'); // High: ao and glow on
    const info = fake.renderer.info as unknown as { resets: number; render: { frame: number } };
    const start = info.render.frame, resets = info.resets;
    kit.draw();
    const first = fake.draws.slice();
    expect(first.length).toBeGreaterThan(10); // the scene, GTAO's two, the combine, bloom's 13, the grade, the output
    expect(new Set(first.map((d) => d.frame))).toEqual(new Set([start + 1]));
    expect(info.resets).toBe(resets + 1);
    expect(info.render.frame).toBe(start + 1);
    kit.draw();
    const second = fake.draws.slice(first.length);
    expect(second).toHaveLength(first.length);
    expect(new Set(second.map((d) => d.frame))).toEqual(new Set([start + 2])); // the next kit.draw is one more
    expect(info.render.frame).toBe(start + 2);
  });

  test('R3-4: the grade\'s vignette follows the hemisphere light the Sky and dimLights set: none in the story\'s dark', () => {
    const { kit, fake } = rig('high');
    kit.lights.hemi.intensity = 1.3; // noon's ambient
    kit.draw();
    kit.dimLights(0);
    kit.draw();
    const vignettes = fake.draws.filter((d) => d.uniforms?.vignette !== undefined).map((d) => d.uniforms?.vignette);
    expect(vignettes).toEqual([FINISH_LOOK.grade.vignette, 0]);
  });

  test('R3-7: a registered source of the chosen values picks the start\'s route, so attaching them later recompiles nothing', () => {
    const medium = presetValues('medium', DEVICE);
    const stepped = { ...medium, glow: false }; // a keep-smooth step took Glow & colour: drawn direct, if it chose
    const stop = setChosenSource(() => medium);
    try {
      const { kit, fake } = rig(stepped);
      expect(Finish.for(fake.renderer).plan).toMatchObject({ route: 'passes', glow: false }); // the chosen route, from the start
      expect(kit.applyGraphics(stepped, 1, medium)).toBe(false); // GraphicsView.attach's apply: no new route, no recompile
    } finally {
      stop();
    }
    const { fake } = rig(stepped); // with none registered, the values given are the chosen ones, as before
    expect(Finish.for(fake.renderer).plan.route).toBe('direct');
  });

  test('the scene target follows the drawing buffer through applyGraphics, resize and a restored context', () => {
    const { kit, fake, size } = rig('high');
    const finish = Finish.for(fake.renderer);
    const buffer = fake.renderer.getDrawingBufferSize(new THREE.Vector2());
    expect([finish.sceneTarget!.width, finish.sceneTarget!.height]).toEqual([buffer.x, buffer.y]);
    size.w = 1280; size.h = 720;
    kit.resize();
    fake.renderer.getDrawingBufferSize(buffer);
    expect(buffer.x).toBe(Math.floor(1280 * fake.ratio()));
    expect([finish.sceneTarget!.width, finish.sceneTarget!.height]).toEqual([buffer.x, buffer.y]);
    kit.applyGraphics(presetValues('high', DEVICE), 0.8); // a new scale: a new ratio, a new drawing buffer
    fake.renderer.getDrawingBufferSize(buffer);
    expect([finish.sceneTarget!.width, finish.sceneTarget!.height]).toEqual([buffer.x, buffer.y]);
    const old = finish.sceneTarget;
    expect(fake.fire('webglcontextrestored')).toBe(1);
    expect(finish.sceneTarget).toBeNull();
    kit.draw(); // the next frame makes it again
    expect(finish.sceneTarget).not.toBeNull();
    expect(finish.sceneTarget).not.toBe(old);
    expect([...fake.draws].reverse().find((d) => d.scene === kit.scene)?.target).toBe(finish.sceneTarget);
  });

  test('dispose stops listening for the context and frees the scene target; the renderer was never wrapped', () => {
    vi.stubGlobal('window', { devicePixelRatio: 2, innerWidth: 800, innerHeight: 600, addEventListener: () => {}, removeEventListener: () => {} });
    const fake = fakeRenderer({ parent: { clientWidth: 1920, clientHeight: 1080 } });
    const own = fake.renderer.render, ownCompile = fake.renderer.compile;
    const kit = createScene(fake.renderer, 'high');
    expect(fake.renderer.render).toBe(own);
    expect(Finish.for(fake.renderer).sceneTarget).not.toBeNull();
    kit.dispose();
    expect(fake.renderer.render).toBe(own);
    expect(fake.renderer.compile).toBe(ownCompile);
    expect(fake.fire('webglcontextrestored')).toBe(0);
    expect(Finish.for(fake.renderer).sceneTarget).toBeNull();
  });

  const SHOT = { x: 3, y: 1.7, z: -4, lookX: 3, lookY: 1.7, lookZ: -10, fov: 70 };

  test('placeCamera puts the camera at the eye looking at the target', () => {
    const { kit } = rig('high');
    kit.placeCamera({ ...SHOT, lookX: 10, lookY: 5, lookZ: 6 });
    kit.camera.updateMatrixWorld(true);
    expect(kit.camera.position.toArray()).toEqual([3, 1.7, -4]);
    const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(kit.camera.quaternion);
    const want = new THREE.Vector3(10 - 3, 5 - 1.7, 6 + 4).normalize();
    expect(ahead.distanceTo(want)).toBeLessThan(1e-6);
  });

  test('a new fov updates the projection; the same fov does not', () => {
    const { kit } = rig('high');
    const update = vi.spyOn(kit.camera, 'updateProjectionMatrix');
    kit.placeCamera({ ...SHOT, fov: 50 });
    expect(update).toHaveBeenCalledTimes(1);
    expect(kit.camera.fov).toBe(50);
    kit.placeCamera({ ...SHOT, fov: 50, x: 1 });
    expect(update).toHaveBeenCalledTimes(1);
    kit.placeCamera({ ...SHOT, fov: 70 });
    expect(update).toHaveBeenCalledTimes(2);
    expect(kit.camera.fov).toBe(70);
  });

  test('dimLights(0) leaves the lights at 10% or less, and dimLights(1) leaves them as they are', () => {
    const { kit } = rig('high');
    const { hemi, sun } = kit.lights;
    hemi.intensity = 1.3;
    sun.intensity = 2.6;
    kit.dimLights(1);
    expect([hemi.intensity, sun.intensity]).toEqual([1.3, 2.6]);
    kit.dimLights(0);
    expect(hemi.intensity).toBeLessThanOrEqual(0.13);
    expect(sun.intensity).toBeLessThanOrEqual(0.26);
    hemi.intensity = 1.3; // applySky sets them afresh each frame, then dimLights scales them
    kit.dimLights(0.5);
    expect(hemi.intensity).toBeGreaterThan(0.13);
    expect(hemi.intensity).toBeLessThan(1.3);
  });

  test('placeEye restores the player\'s fov after a scene, updating the projection once and only then', () => {
    const { kit } = rig('high');
    const eye = { x: 1, z: 2, yaw: 0.3, pitch: 0 };
    kit.placeEye(eye, 0, 0, 1.7);
    expect(kit.camera.fov).toBe(VIEW_FOV);
    const update = vi.spyOn(kit.camera, 'updateProjectionMatrix');
    kit.placeEye(eye, 0, 0, 1.7);
    expect(update).not.toHaveBeenCalled(); // a play frame at VIEW_FOV leaves the projection alone
    kit.placeCamera({ ...SHOT, fov: 40 });
    expect(update).toHaveBeenCalledTimes(1);
    kit.placeEye(eye, 0, 0, 1.7);
    expect(kit.camera.fov).toBe(VIEW_FOV);
    expect(update).toHaveBeenCalledTimes(2);
    kit.placeEye(eye, 0, 0, 1.7);
    expect(update).toHaveBeenCalledTimes(2);
  });
});
