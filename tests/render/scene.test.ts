import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import type { Phase, TimePoint } from '../../src/core/clock';
import { applyGraphics, createRenderer, createScene, setChosenSource, SHADOW_LEVELS, skyView, VIEW_FOV, viewFar } from '../../src/render/scene';
import { pixelRatioForBudget } from '../../src/render/gfx/budget';
import { Finish, SWAP_WAIT_FRAMES, denyFloatTargets, floatTargets } from '../../src/render/gfx/finish';
import { MainWarm } from '../../src/render/gfx/mainWarm';
import { ShadowWarm } from '../../src/render/gfx/shadowWarm';
import { FINISH_LOOK, vignetteFor } from '../../src/render/gfx/finishPasses';
import { FOG_FIRST_TONEMAPPING, STOCK_TONEMAPPING } from '../../src/render/gfx/fogFirst';
import { acesFilmic, acesFilmicInverse } from '../../src/render/gfx/tone';
import { presetValues } from '../../src/render/gfx/settings';
import { skyHooks } from '../../src/render/gfx/skyHook';
import { fogDensity } from '../../src/render/gfx/skyLook';
import { ENV_HEMI, HELD_DAY, HELD_NIGHT, heldIntensity } from '../../src/render/gfx/envPolicy';
import { skyLight } from '../../src/render/gfx/skyLight';
import { isHeld } from '../../src/render/gfx/unlit';
import { PAGE_GLOW_KEY, pageGlowGainOf } from '../../src/render/gfx/pageGlow';
import { buildPage } from '../../src/render/props';
import { makeTextures } from '../../src/render/textures';
import { createWorld } from '../../src/core/world';
import { SIDE_UNIT, cellCenter } from '../../src/core/grid';
import { createShaft } from '../../src/render/shaft';
import { applySky, skyAt, type Sky } from '../../src/render/sky';
import { makeAware, type GroundAhead } from '../../src/render/gfx/aware';
import { HuskHerd, VIEW_MARGIN, cullReach, shadowReach, type HerdFigure } from '../../src/render/husk/herd';
import { CANYON } from '../../src/render/maze/stone';
import { placedFog } from '../../src/render/gfx/placedFog';
import { Surfaces, sessionSurfaces } from '../../src/render/gfx/surfaces';
import { setKey } from '../../src/render/gfx/paint/sets';
import { ATTIRE_LAYERS } from '../../src/render/gfx/paint/peopleSets';
import { LEAF_SHARE, buildTree } from '../../src/render/base/trees';
import { BODY_IDS } from '../../src/people/bodies';
import { CAST } from '../../src/people/cast';
import type { NpcPose } from '../../src/people/routine';
import { prepareBody, type CharacterKit, type Motion } from '../../src/render/characters';
import { PeopleView } from '../../src/render/people';
import { fakeRenderer } from './fakeRenderer';
import { RIG_BONES, synthBody } from './synthBody';

/** What createRenderer asked of the WebGL context: Node has none, so the renderer is a stand-in that records it. */
const made = vi.hoisted(() => ({ params: [] as unknown[], fogFirst: [] as boolean[] }));
vi.mock('three', async (orig) => {
  const real = await orig<typeof import('three')>();
  class WebGLRenderer {
    domElement = {};
    debug = { checkShaderErrors: false };
    shadowMap = { enabled: true, type: 0 };
    outputColorSpace = '';
    constructor(params: unknown) {
      made.params.push(params);
      made.fogFirst.push(real.ShaderChunk.tonemapping_fragment.includes('Fog first'));
    }
  }
  return { ...real, WebGLRenderer };
});

/**
 * The light from the sky's baker (gfx/envLight's pmremBaker): Node has no WebGL to bake with, so each scene's baker
 * counts instead. Each bake is one map, with how often it was disposed; each timed bake takes `ms`.
 */
const envBakes = vi.hoisted(() => ({
  ms: 1,
  bakers: [] as { maps: { texture: unknown; disposed: number }[]; timed: number; during: (() => void) | null }[],
}));
vi.mock('../../src/render/gfx/envLight', async (orig) => {
  const real = await orig<typeof import('../../src/render/gfx/envLight')>();
  const THREE = await import('three');
  return {
    ...real,
    pmremBaker: () => {
      const baker = { maps: [] as { texture: unknown; disposed: number; dispose(): void }[], timed: 0, during: null as (() => void) | null };
      envBakes.bakers.push(baker);
      return {
        bake: () => {
          baker.during?.();
          const map = { texture: new THREE.Texture(), disposed: 0, dispose() { this.disposed++; } };
          baker.maps.push(map);
          return map;
        },
        timeBake: () => {
          baker.timed++;
          return envBakes.ms;
        },
      };
    },
  };
});

/**
 * The session's texture sets (gfx/surfaces) on a bank of this file's own: Node has no session bank, so the real
 * sessionSurfaces() would hold stand-ins and ask for nothing. Its worker answers at once with bytes of the key's size,
 * each answer recorded in `paints`, and the uploads wait for the frames a test runs (`frames`).
 */
const setsBank = vi.hoisted(() => ({
  frames: [] as (() => void)[],
  paints: [] as string[],
  bank: null as null | import('../../src/render/gfx/textureBank').TextureBank,
}));
vi.mock('../../src/render/gfx/surfaces', async (orig) => {
  const real = await orig<typeof import('../../src/render/gfx/surfaces')>();
  const { TextureBank } = await import('../../src/render/gfx/textureBank');
  const { paintShape } = await import('../../src/render/gfx/painters');
  let t = 0;
  const bank = new TextureBank({
    worker: () => ({
      paint: async (key) => {
        setsBank.paints.push(key);
        const { w, h, maps } = paintShape(key);
        return { data: new Uint8Array(w * h * 4 * maps), cached: false };
      },
      close: () => {},
    }),
    now: () => (t += 1), rest: () => Promise.resolve(), frame: (fn) => setsBank.frames.push(fn),
  });
  setsBank.bank = bank;
  let session: InstanceType<typeof real.Surfaces> | null = null;
  return { ...real, sessionSurfaces: () => (session ??= new real.Surfaces('high', bank)) };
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
  /** `float`: whether the device draws into half-float targets; 'denied', the dev server's ?float=0 (main.ts denies them before createScene). */
  function rig(start: Parameters<typeof createScene>[1], w = 1920, h = 1080, dpr = 2, float: boolean | 'denied' = true) {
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
    const fake = fakeRenderer({ parent: container, float: float !== false });
    const { renderer, sets } = fake;
    if (float === 'denied') denyFloatTargets(renderer);
    /** The renderer's own draw and compile, before createScene. */
    const own = { render: renderer.render, compile: renderer.compile, compileAsync: renderer.compileAsync };
    const kit = createScene(renderer, start);
    return { kit, renderer, size, win, sets, ratio: fake.ratio, fake, own };
  }
  /** A wall of the maze's, casting and taking shadows as its walls do. */
  const aWall = (): THREE.Mesh => {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    wall.castShadow = wall.receiveShadow = true;
    return wall;
  };
  const ratioOf = (preset: 'low' | 'medium' | 'high', scale: number, w = 1920, h = 1080, dpr = 2) =>
    pixelRatioForBudget(w, h, dpr, presetValues(preset, DEVICE).pixelBudget, scale);

  test('createScene turns the shadows on before it returns', () => {
    const { kit, renderer } = rig('high');
    expect(renderer.shadowMap.enabled).toBe(true);
    expect(kit.lights.sun.castShadow).toBe(true);
    expect(kit.lights.sun.shadow.mapSize.x).toBe(2048);
    expect(kit.lights.sun.shadow.radius).toBe(2);
  });

  test('createScene binds the Finish with its sun as the run\'s shadow caster, so a Shadows change in play waits for its warm (shadowswitch)', () => {
    const { kit, renderer } = rig('high');
    expect(Finish.for(renderer).hold().bound?.caster).toBe(kit.lights.sun);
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

  test('fix 1: in dev, a three whose chunks fog first does not know is loud: one warning, however many renderers', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    createRenderer({ appendChild: () => {} } as unknown as HTMLElement); // fog first goes in (or is in): no word
    createRenderer({ appendChild: () => {} } as unknown as HTMLElement);
    expect(warn).not.toHaveBeenCalled();
    const keep = THREE.ShaderChunk.tonemapping_fragment;
    expect(keep).toBe(FOG_FIRST_TONEMAPPING);
    try {
      THREE.ShaderChunk.tonemapping_fragment = `${STOCK_TONEMAPPING}\n// another patch`; // as an upgrade might leave it
      createRenderer({ appendChild: () => {} } as unknown as HTMLElement);
      createRenderer({ appendChild: () => {} } as unknown as HTMLElement);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toMatch(/fog first/i);
      expect(THREE.ShaderChunk.tonemapping_fragment).toBe(`${STOCK_TONEMAPPING}\n// another patch`); // left alone
    } finally {
      THREE.ShaderChunk.tonemapping_fragment = keep;
      warn.mockRestore();
    }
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
    made.fogFirst.length = 0;
    const appended: unknown[] = [];
    const r = createRenderer({ appendChild: (c: unknown) => appended.push(c) } as unknown as HTMLElement);
    expect(made.params).toEqual([expect.objectContaining({ antialias: false })]);
    expect(made.fogFirst).toEqual([true]); // fog first is in before the renderer exists, so before any compile
    expect(THREE.ShaderChunk.tonemapping_fragment).toBe(FOG_FIRST_TONEMAPPING);
    expect(r.toneMapping).toBe(THREE.ACESFilmicToneMapping); // once, here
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
    const main = vi.spyOn(MainWarm.prototype, 'warm').mockReturnValue(false); // the main pass's warm draw: tests/render/gfx/finish
    onTestFinished(() => main.mockRestore());
    const { kit, fake } = rig('high');
    kit.scene.add(aWall()); // a caster: the sky dome and the moon cast nothing, so the warm draw passes over them (jtidy item 9)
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
    // and no pass, nor a shadow warm draw: every mesh was warmed by High's compile (R3-15, R3-20)
    expect(fake.draws).toHaveLength(warmed);
    expect(fake.draws.filter((d) => d.scene === kit.scene)).toHaveLength(1); // High's, offscreen
    expect(fake.draws.find((d) => d.scene === kit.scene)!.target).not.toBeNull();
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

  test('R12-8: every draw in a kit.draw has one frame number, the counts reset once, and each kit.draw is one frame more', async () => {
    const { kit, fake } = rig('high');
    const info = fake.renderer.info as unknown as { autoReset: boolean; resets: number; render: { frame: number } };
    kit.applyGraphics({ ...presetValues('high', DEVICE), ao: false, glow: false }, 1, presetValues('high', DEVICE)); // Smoothing alone
    // The run's build first, its warms at the end of its task: in play no kind is new, so no warm draw comes before a
    // frame's (the warm in play a graphics change starts, jtidy fix round 2, has nothing to draw).
    await kit.compile();
    await new Promise((go) => setTimeout(go, 0));
    const start = info.render.frame, resets = info.resets, from = fake.draws.length;
    kit.draw();
    expect(fake.draws.slice(from).map((d) => d.frame)).toEqual([start + 1, start + 1]); // the scene, then the output pass
    expect(info.resets).toBe(resets + 1);
    expect(info.render.frame).toBe(start + 1);
    expect(info.autoReset).toBe(true); // as it was, between frames
    kit.draw();
    expect(fake.draws.slice(from + 2).map((d) => d.frame)).toEqual([start + 2, start + 2]);
    expect(info.resets).toBe(resets + 2);
    const held = performance.now();
    Finish.for(fake.renderer).now = () => held; // the gap rule's clock held: no time of play, so only the frames count
    kit.applyGraphics(presetValues('low', DEVICE), 1); // the direct route, once its warm in play is done (switchfix)
    // Fewer frames than ruling 2's fallback takes (SWAP_WAIT_FRAMES): the swap must be the warm's, in a slice.
    let i = 0;
    for (; i < SWAP_WAIT_FRAMES && Finish.for(fake.renderer).sceneTarget !== null; i++) {
      kit.draw(); // each a main kind into the canvas at its start, on the passes route still
      await new Promise((go) => setTimeout(go, 0)); // an idle slice: the swap's
    }
    expect(i).toBeLessThan(SWAP_WAIT_FRAMES - 1); // the warm's swap, never the fallback's
    expect(Finish.for(fake.renderer).sceneTarget).toBeNull();
    const low = info.render.frame, lowResets = info.resets, lowFrom = fake.draws.length;
    kit.draw(); // one draw a frame, counted the same
    expect(fake.draws.slice(lowFrom).map((d) => d.frame)).toEqual([low + 1]);
    expect(info.render.frame).toBe(low + 1);
    expect(info.resets).toBe(lowResets + 1);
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

  describe('R3-17: the grade\'s vignette follows the Sky\'s night and the scene\'s dimming, never the lights\' intensities', () => {
    const noon = skyAt({ day: 1, phase: 'day', t: CONFIG.DAY / 2 });
    const night = skyAt({ day: 1, phase: 'night', t: CONFIG.NIGHT / 2 });
    const vignettes = (fake: ReturnType<typeof rig>['fake']): unknown[] =>
      fake.draws.filter((d) => d.uniforms?.vignette !== undefined).map((d) => d.uniforms?.vignette);
    const frame = (kit: ReturnType<typeof rig>['kit'], sky: typeof noon, ...levels: number[]): void => {
      applySky(sky, kit.lights, kit.scene, skyView(sky).background);
      for (const l of levels) kit.dimLights(l);
      kit.draw();
    };

    test('by day with no scene, the whole of it; at night, none; at a story scene\'s level 0, none', () => {
      const { kit, fake } = rig('high');
      expect([noon.night, night.night]).toEqual([0, 1]);
      frame(kit, noon);
      frame(kit, night);
      frame(kit, noon, 0);
      frame(kit, noon); // the next frame has no scene: the hook sets dim back to 1
      expect(vignettes(fake)).toEqual([FINISH_LOOK.grade.vignette, 0, 0, FINISH_LOOK.grade.vignette]);
    });

    test('two dimLights calls in a frame do not compound', () => {
      const { kit, fake } = rig('high');
      frame(kit, noon, 0.5, 0.5);
      frame(kit, noon, 0.5);
      const v = vignettes(fake);
      expect(v[0]).toBeCloseTo(vignetteFor({ night: 0, dim: 0.5, sun: 1 }), 12);
      expect(v[0]).toBe(v[1]);
    });

    test('the hemisphere light\'s intensity, the ambient, the environment light and the exposure leave it as it is', () => {
      const { kit, fake } = rig('high');
      frame(kit, noon);
      frame(kit, { ...noon, ambient: 0.33, env: 0.05, exposure: 2.4 }); // Task 5's fill-light day, say
      applySky(noon, kit.lights, kit.scene, skyView(noon).background);
      kit.lights.hemi.intensity = 0.1;
      kit.draw();
      expect(vignettes(fake)).toEqual([FINISH_LOOK.grade.vignette, FINISH_LOOK.grade.vignette, FINISH_LOOK.grade.vignette]);
    });

    test('the day keeps it all, from breakfast to the day\'s end; dusk and dawn have none, as the sun stands 15° up or lower', () => {
      const at = (phase: Phase, t: number): number => {
        const sky = skyAt({ day: 1, phase, t });
        return vignetteFor({ night: sky.night, dim: 1, sun: sky.sunDir.y });
      };
      for (const t of [0, 30, CONFIG.DAY * 0.5, CONFIG.DAY * 0.7, CONFIG.DAY]) expect(at('day', t)).toBeCloseTo(0.32, 12);
      expect(at('dusk', 0)).toBeCloseTo(0.32, 12); // the day's end: the sun 18.5° up
      expect(at('dusk', CONFIG.DUSK / 3)).toBe(0); // dusk: the DUSK keyframe, night 0, the sun 14° up
      expect(at('dusk', CONFIG.DUSK - CONFIG.GATE_CLOSE)).toBe(0); // ember: night 0.35
      expect(at('dusk', 0.92 * CONFIG.DUSK)).toBe(0); // gloam: night 0.8
      expect(at('dawn', CONFIG.DAWN / 2)).toBe(0); // dawn: night 0.5, the sun 12° up
      const dusk = [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3].map((u) => at('dusk', u * CONFIG.DUSK));
      expect(dusk).toEqual([...dusk].sort((a, b) => b - a)); // it goes as the sun sinks, over dusk's first quarter
      expect(dusk[3]).toBeGreaterThan(0);
      expect(dusk[3]).toBeLessThan(0.32);
    });

    test('the scene\'s sky hook writes the sun\'s height: a dusk frame has no vignette', () => {
      const { kit, fake } = rig('high');
      frame(kit, skyAt({ day: 1, phase: 'dusk', t: CONFIG.DUSK / 3 }));
      frame(kit, noon);
      expect(vignettes(fake)).toEqual([0, FINISH_LOOK.grade.vignette]);
    });
  });

  test('R3-15: shadows turned on later ask for a compile, and that compile warms the shadow pass, offscreen, once compileAsync resolves', async () => {
    const main = vi.spyOn(MainWarm.prototype, 'warm').mockReturnValue(false); // the main pass's warm draw: tests/render/gfx/finish
    onTestFinished(() => main.mockRestore());
    const off = { ...presetValues('high', DEVICE), shadows: 'off' as const };
    const { kit, fake } = rig(off);
    kit.scene.add(aWall()); // a caster (jtidy item 9: the sky alone casts nothing)
    expect(fake.renderer.shadowMap.enabled).toBe(false);
    void kit.compile();
    expect(fake.draws.some((d) => d.scene === kit.scene)).toBe(false); // shadows off: no warm draw
    expect(kit.applyGraphics(presetValues('high', DEVICE), 1)).toBe(true); // on: the caller compiles again
    const passes = fake.draws.length;
    const later = kit.compile();
    expect(fake.draws).toHaveLength(passes); // fix 2: not the run's first, so no pass warm-up, and the warm draw waits
    await later;
    const warm = fake.draws.filter((d) => d.scene === kit.scene);
    expect(warm).toHaveLength(1);
    expect(warm[0].target).not.toBeNull();
    expect([warm[0].target!.width, warm[0].target!.height]).toEqual([1, 1]);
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

  test('the fog is exponential, and the scene\'s sky hook sets the exposure, the fog and the dome from the Sky alone', () => {
    const { kit, fake } = rig('high');
    const fog = kit.scene.fog as THREE.FogExp2;
    expect(fog).toBeInstanceOf(THREE.FogExp2);
    expect(fog.density).toBe(fogDensity(CONFIG.FOG_DAY));
    const dome = kit.scene.getObjectByName('skyDome') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    expect(dome.parent?.parent).toBe(kit.scene);
    expect(skyHooks.has(kit.scene)).toBe(true);
    for (const [phase, t] of [['day', 300], ['dusk', 30], ['night', 75]] as const) {
      const sky = skyAt({ day: 2, phase, t });
      applySky(sky, kit.lights, kit.scene, skyView(sky).background);
      expect(fake.renderer.toneMappingExposure).toBe(sky.exposure);
      expect(fog.color.getHex()).toBe(sky.fogColor);
      expect(fog.density).toBe(fogDensity(sky.fogFar));
      expect((dome.material.uniforms.hazeColor.value as THREE.Color).equals(fog.color)).toBe(true); // the haze is the fog
      expect(dome.material.uniforms.night.value).toBe(sky.night);
      expect((kit.scene.background as THREE.Color).getHex()).toBe(skyView(sky).background); // still applySky's
    }
    kit.dispose();
    expect(skyHooks.has(kit.scene)).toBe(false);
  });

  test('Task 8 F1-1: the lit lantern is as strong on screen at any dusk exposure as at night (intensity × exposure is the night\'s)', () => {
    const { kit, fake } = rig('high');
    const lantern = kit.camera.getObjectByName('lantern') as THREE.PointLight;
    const lit = (at: TimePoint): { intensity: number; exposure: number } => {
      const sky = skyAt(at);
      applySky(sky, kit.lights, kit.scene, skyView(sky).background); // the sky hook sets the exposure, as Game's frame does
      kit.setLantern(true); // Game sets the lantern after applySky, every frame
      return { intensity: lantern.intensity, exposure: fake.renderer.toneMappingExposure };
    };
    const night = lit(HELD_NIGHT);
    expect(night.intensity).toBeCloseTo(44.7, 10); // the night's lantern is unchanged: LANTERN_INTENSITY, out to LANTERN_RANGE
    const nightProduct = night.intensity * night.exposure;
    for (const t of [0, 20, 45, 55.2]) { // EVENING, DUSK, EMBER and GLOAM: each its own exposure (MOONSET, at 60 s, has the night's)
      const dusk = lit({ day: 1, phase: 'dusk', t });
      expect(dusk.exposure).not.toBeCloseTo(night.exposure, 2);
      expect(dusk.intensity * dusk.exposure).toBeCloseTo(nightProduct, 10);
    }
    kit.setLantern(false);
    expect(lantern.intensity).toBe(0);
    kit.dispose();
  });

  test('the lantern (stage 5 Part C): look C\'s warm white, its decay and intensity as ruled, its reach the map memory\'s, and it never casts', () => {
    const RULED_DECAY = 2; // SR-3's decay as desktop-3a ruled it (d20, 2026-11-29)
    const { kit } = rig('high');
    const lantern = kit.camera.getObjectByName('lantern') as THREE.PointLight;
    expect(lantern.color.getHex()).toBe(0xffd3a2); // SR-3's target (desktop-3a, 2026-11-29)
    expect(lantern.decay).toBe(RULED_DECAY);
    expect(lantern.distance).toBe(CONFIG.LANTERN_RANGE); // the map memory's sight (mapMemory.ts:18): a gameplay number (PC7)
    expect(lantern.castShadow).toBe(false); // PC6: a cast flips every lit program's key (Appendix A)
    kit.dispose();
  });

  test("scaleLantern (fix/lantern-near-wall): a share of the lit lantern's strength, kept across setLantern; out is out at any share", () => {
    const { kit } = rig('high');
    const lantern = kit.camera.getObjectByName('lantern') as THREE.PointLight;
    applySky(skyAt(HELD_NIGHT), kit.lights, kit.scene, skyView(skyAt(HELD_NIGHT)).background);
    kit.setLantern(true);
    const full = lantern.intensity;
    expect(full).toBeCloseTo(44.7, 10);
    kit.scaleLantern(0.25); // a wall close ahead and no room to step the light back from it
    expect(lantern.intensity).toBeCloseTo(full * 0.25, 10);
    kit.setLantern(true); // Game's next frame lights it again: the share holds
    expect(lantern.intensity).toBeCloseTo(full * 0.25, 10);
    kit.setLantern(false);
    expect(lantern.intensity).toBe(0);
    kit.scaleLantern(0.5); // put out, a new share lights nothing
    expect(lantern.intensity).toBe(0);
    kit.scaleLantern(1);
    kit.setLantern(true);
    expect(lantern.intensity).toBeCloseTo(full, 10);
    kit.dispose();
  });

  test('lanternEye: the camera-held lantern (LANTERN_AT) in the world, as the camera stands', () => {
    const { kit } = rig('high');
    kit.camera.position.set(10, 1.6, -4);
    kit.camera.rotation.set(0, Math.PI / 2, 0); // turned to face west (-x)
    const p = kit.lanternEye({ x: 0, y: 0, z: 0 });
    expect(p.x).toBeCloseTo(10 - 0.15, 9); // LANTERN_AT's 0.15 ahead is west (-x) now
    expect(p.y).toBeCloseTo(1.6 - 0.35, 9);
    expect(p.z).toBeCloseTo(-4 - 0.25, 9); // its 0.25 to the right is -z (north) facing west
    kit.dispose();
  });

  test('mountLantern hangs the lantern in the scene at the hand, null puts it back on the camera at LANTERN_AT, and the light count never changes', () => {
    const { kit } = rig('high');
    const lantern = kit.camera.getObjectByName('lantern') as THREE.PointLight;
    const lights = (): number => {
      let n = 0;
      kit.scene.traverse((o) => void ((o as THREE.PointLight).isPointLight && n++));
      return n;
    };
    const count = lights();
    expect(count).toBeGreaterThan(0);
    const at = lantern.position.toArray();
    expect(at).toEqual([0.25, -0.35, -0.15]); // LANTERN_AT: low and to the right of the eye
    let added = 0;
    lantern.addEventListener('added', () => void added++);
    kit.mountLantern({ x: 3.25, y: 1, z: -4.15 }); // third person: at your right hand
    expect(lantern.parent).toBe(kit.scene);
    expect(lantern.position.toArray()).toEqual([3.25, 1, -4.15]);
    expect(lights()).toBe(count);
    expect(added).toBe(1);
    kit.mountLantern({ x: 3.5, y: 1, z: -4 }); // the next frame: moved, not re-parented
    expect(lantern.parent).toBe(kit.scene);
    expect(lantern.position.toArray()).toEqual([3.5, 1, -4]);
    expect(added).toBe(1);
    kit.mountLantern(null); // first person again: back on the camera
    expect(lantern.parent).toBe(kit.camera);
    expect(lantern.position.toArray()).toEqual(at);
    expect(lights()).toBe(count);
    expect(added).toBe(2);
    kit.mountLantern(null);
    expect(added).toBe(2);
    kit.dispose();
  });

  test('DisplayHold: a set that joins the scene is held, and one that joined deeper is held at the next compile, before the compile', () => {
    const { kit, fake } = rig('high');
    const shaft = createShaft();
    kit.scene.add(shaft.group);
    const cages = (shaft.group.getObjectByName('shaftLampCages') as THREE.Mesh).material as THREE.Material; // the walls are held at their build (cutscene/shaftLook)
    expect(isHeld(cages)).toBe(true);
    const deeper = createShaft();
    const holder = new THREE.Group();
    kit.scene.add(holder);
    holder.add(deeper.group); // into a group already in the scene: the scene hears nothing
    const deep = (deeper.group.getObjectByName('shaftLampCages') as THREE.Mesh).material as THREE.Material;
    expect(isHeld(deep)).toBe(false);
    const heldAtCompile: boolean[] = [];
    const own = fake.renderer.compile.bind(fake.renderer);
    (fake.renderer as unknown as { compile: typeof own }).compile = (s, c) => {
      heldAtCompile.push(isHeld(deep));
      return own(s, c);
    };
    void kit.compile();
    expect(heldAtCompile).toEqual([true]);
    kit.dispose();
    kit.scene.add(createShaft().group); // a disposed scene no longer listens
    expect(isHeld((kit.scene.children.at(-1)!.getObjectByName('shaftLampCages') as THREE.Mesh).material as THREE.Material)).toBe(false);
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

  test('R4-A3: dimLights dims the fog colour and the dome by the lights\' own k, written from the Sky: no compounding', () => {
    const { kit } = rig('high');
    const fog = kit.scene.fog as THREE.FogExp2;
    const dome = kit.scene.getObjectByName('skyDome') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const sky = skyAt({ day: 2, phase: 'dusk', t: 30 }), bg = skyView(sky).background;
    const frame = (level: number | null): void => {
      applySky(sky, kit.lights, kit.scene, bg);
      if (level !== null) kit.dimLights(level);
    };
    // No scene playing, or a scene at level 1: exactly the Sky's.
    for (const level of [null, 1]) {
      frame(level);
      expect(fog.color.equals(new THREE.Color(sky.fogColor)), String(level)).toBe(true);
      expect(dome.material.uniforms.skyDim.value).toBe(1);
      expect(kit.lights.sun.intensity).toBe(sky.sunIntensity);
    }
    // Level 0.3: the fog, the dome and the lights by one k (STORY_DARK_FLOOR in it).
    frame(0.3);
    const k = kit.lights.sun.intensity / sky.sunIntensity;
    expect(k).toBeCloseTo(0.05 + 0.95 * 0.3, 12);
    expect(kit.lights.hemi.intensity / sky.ambient).toBeCloseTo(k, 12);
    const once = fog.color.clone();
    expect(once.r).toBeCloseTo(new THREE.Color(sky.fogColor).r * k, 12);
    expect(dome.material.uniforms.skyDim.value).toBeCloseTo(k, 12);
    // Two frames at 0.3 give what one gave; so does a second call in the one frame.
    frame(0.3);
    expect(fog.color.equals(once)).toBe(true);
    kit.dimLights(0.3);
    expect(fog.color.equals(once)).toBe(true);
    expect(dome.material.uniforms.skyDim.value).toBeCloseTo(k, 12);
    // And the next frame with no scene is the Sky's again.
    frame(null);
    expect(fog.color.equals(new THREE.Color(sky.fogColor))).toBe(true);
    expect(dome.material.uniforms.skyDim.value).toBe(1);
  });

  test('stage 3 Task 12: the canyon\'s dim is the same k as the fog\'s and the dome\'s, written from the frame, never compounded', () => {
    const { kit } = rig('high');
    const dome = kit.scene.getObjectByName('skyDome') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const sky = skyAt({ day: 2, phase: 'dusk', t: 30 });
    const k = 0.05 + 0.95 * 0.4;
    applySky(sky, kit.lights, kit.scene);
    kit.dimLights(0.4);
    expect(CANYON.uDim.value).toBeCloseTo(k, 12);
    expect(CANYON.uDim.value).toBeCloseTo(dome.material.uniforms.skyDim.value, 12); // the dome's k
    expect(CANYON.uDim.value).toBeCloseTo(kit.lights.sun.intensity / sky.sunIntensity, 12); // the lights' k
    kit.dimLights(0.4); // a second call in the frame: unchanged
    expect(CANYON.uDim.value).toBeCloseTo(k, 12);
    applySky(sky, kit.lights, kit.scene); // the next frame's sky puts it back
    expect(CANYON.uDim.value).toBe(1);
    kit.dispose();
  });

  describe('stage 3 Task 15: the placed fog, written at the draw from the final camera (F-1, SR-1, SR-5)', () => {
    const DUSK = skyAt({ day: 1, phase: 'dusk', t: CONFIG.DUSK / 3 });
    const STORY_K = (level: number): number => 0.05 + 0.95 * level;
    const dome = (kit: ReturnType<typeof createScene>): THREE.ShaderMaterial =>
      (kit.scene.getObjectByName('skyDome') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material;
    /** One frame in the game's order (Game.draw): applySky, a scene's dark if any, the camera placed, then the draw. */
    const frame = (kit: ReturnType<typeof createScene>, x: number, z: number, o: { level?: number; cut?: boolean; sky?: Sky } = {}): THREE.Color => {
      const s = o.sky ?? DUSK;
      applySky(s, kit.lights, kit.scene, skyView(s).background);
      if (o.level !== undefined) kit.dimLights(o.level);
      if (o.cut) kit.placeCamera({ x, y: 1.7, z, lookX: x, lookY: 1.7, lookZ: z - 5, fov: 50 });
      else kit.placeEye({ x, z, yaw: 0, pitch: 0 }, 0, 0, 1.7);
      kit.draw();
      return (kit.scene.fog as THREE.FogExp2).color.clone();
    };
    const near = (a: THREE.Color, b: THREE.Color): boolean => [a.r - b.r, a.g - b.g, a.b - b.b].every((d) => Math.abs(d) < 1e-12);

    test('a hard cut from the Yard into the maze at dusk: the next frame\'s fog is the maze\'s, though the sky was applied before the cut (Review Focus 1)', () => {
      const { kit } = rig('high');
      const yard = frame(kit, 0, 0);
      expect(yard.getHex()).toBe(DUSK.fogColor);
      const maze = frame(kit, 0, 200, { cut: true }); // applySky with the camera still in the Yard, then the cut, then the draw
      expect(maze.getHex()).not.toBe(yard.getHex());
      expect(near(maze, placedFog(DUSK, 0, 200, new THREE.Color()))).toBe(true);
      expect(frame(kit, 0, 0, { cut: true }).getHex()).toBe(yard.getHex()); // and straight back
      kit.dispose();
    });

    test('SR-1(a): a placeCamera and a placeEye at one place give one colour, so the hand-off from a scene to the eye never pops', () => {
      const { kit } = rig('high');
      for (const [x, z] of [[0, -74], [0, -78], [150, -40]]) {
        const cut = frame(kit, x, z, { cut: true }), eye = frame(kit, x, z);
        expect(near(cut, eye), `${x}, ${z}`).toBe(true);
      }
      kit.dispose();
    });

    test('SR-1(b): the draw writes the placed fog times dimLights\' k; a second dimLights, a second draw, never compound', () => {
      const { kit } = rig('high');
      const fog = kit.scene.fog as THREE.FogExp2, placed = placedFog(DUSK, 0, 200, new THREE.Color());
      const dimmed = frame(kit, 0, 200, { level: 0.3 });
      const k = STORY_K(0.3);
      expect(near(dimmed, placed.clone().multiplyScalar(k))).toBe(true);
      kit.dimLights(0.3);
      kit.draw();
      kit.draw();
      expect(near(fog.color, dimmed)).toBe(true);
      expect(near(frame(kit, 0, 200, { level: 0.3 }), dimmed)).toBe(true); // the next frame alike
      expect(near(frame(kit, 0, 200), placed)).toBe(true); // and with no scene, the placed fog itself
      kit.dispose();
    });

    test('the fog\'s density is what the sky hook sets for the Sky, wherever the eye is (F-17: stage 3 never changes the fog\'s numbers)', () => {
      const { kit } = rig('high');
      for (const [x, z] of [[0, 0], [0, -76], [0, 200]]) {
        frame(kit, x, z, { level: 0.5 });
        expect((kit.scene.fog as THREE.FogExp2).density).toBe(fogDensity(DUSK.fogFar));
      }
      kit.dispose();
    });

    test('SR-1(d): the dome\'s low haze is the placed colour under the dome\'s own dark, so the fog meets it at the horizon without a seam', () => {
      const { kit } = rig('high');
      for (const level of [undefined, 0.3]) {
        for (const [x, z] of [[0, 0], [0, -76], [0, 200]]) {
          const fog = frame(kit, x, z, { level }), u = dome(kit).uniforms;
          const low = (u.hazeLow.value as THREE.Color).clone().multiplyScalar(u.skyDim.value as number);
          expect(near(low, fog), `${level} at ${x}, ${z}`).toBe(true);
          expect((u.hazeColor.value as THREE.Color).getHex()).toBe(DUSK.fogColor); // the haze above: the Sky's
        }
      }
      kit.dispose();
    });

    test('SR-5: placedFogColor(out) is the fog the draw will write, from the camera as it stands, before the draw; it writes `out` and makes nothing', () => {
      const { kit } = rig('high');
      applySky(DUSK, kit.lights, kit.scene);
      kit.dimLights(0.4);
      kit.placeCamera({ x: 0, y: 1.7, z: 200, lookX: 0, lookY: 1.7, lookZ: 190, fov: 50 });
      const out = new THREE.Color();
      expect(kit.placedFogColor(out)).toBe(out);
      expect(near(out, placedFog(DUSK, 0, 200, new THREE.Color()).multiplyScalar(STORY_K(0.4)))).toBe(true);
      const before = (kit.scene.fog as THREE.FogExp2).color.clone();
      expect(near(before, out)).toBe(false); // the scene's fog is still the sky hook's, the Sky's, until the draw
      kit.draw();
      expect(near((kit.scene.fog as THREE.FogExp2).color, out)).toBe(true);
      kit.dispose();
    });

    test('ledger 169: a scene\'s dark holds until the next applySky, the canyon\'s, the fog\'s and the lights\' alike; that applySky puts all back', () => {
      const { kit } = rig('high');
      const placed = placedFog(DUSK, 0, 200, new THREE.Color()), k = STORY_K(0.4);
      frame(kit, 0, 200, { level: 0.4 });
      kit.draw(); // a frame with no applySky: the dark holds
      expect(CANYON.uDim.value).toBeCloseTo(k, 12);
      expect(near((kit.scene.fog as THREE.FogExp2).color, placed.clone().multiplyScalar(k))).toBe(true);
      expect(kit.lights.sun.intensity).toBeCloseTo(DUSK.sunIntensity * k, 12);
      frame(kit, 0, 200);
      expect(CANYON.uDim.value).toBe(1);
      expect(near((kit.scene.fog as THREE.FogExp2).color, placed)).toBe(true);
      expect(kit.lights.sun.intensity).toBe(DUSK.sunIntensity);
      kit.dispose();
    });

    test('ledger 173: dispose puts the canyon\'s dim back to 1, so a scene disposed in the dark leaves no stone dimmed', () => {
      const { kit } = rig('high');
      frame(kit, 0, 200, { level: 0.2 });
      expect(CANYON.uDim.value).toBeCloseTo(STORY_K(0.2), 12);
      kit.dispose();
      expect(CANYON.uDim.value).toBe(1);
    });

    test('the draw\'s fog walk makes nothing: no object, array or closure', () => {
      const text = readFileSync('src/render/scene.ts', 'utf8');
      const at = text.indexOf('const placeFog = (): void => {');
      expect(at).toBeGreaterThan(-1);
      const body = text.slice(at, text.indexOf('\n  };\n', at));
      expect(body).not.toMatch(/new |=>.*=>|[=(,]\s*\[|[=(,]\s*\{ *\w+:/);
      const draw = text.slice(text.indexOf('const draw = (): void => {'), text.indexOf('\n  };\n', text.indexOf('const draw = (): void => {')));
      expect(draw.indexOf('placeFog();')).toBeGreaterThan(draw.indexOf('tellEye();'));
      expect(draw.indexOf('placeFog();')).toBeLessThan(draw.indexOf('finish.draw(drawScene);'));
    });

    describe('the ending keeps the Sky\'s fog (keepSkyFog, desktop-3a\'s ruling (b)): the slope beyond the exit in its own light', () => {
      const ENDING = skyAt({ day: 1, phase: 'day', t: 0 }); // Game's ENDING_LIGHT
      /** The exit door of a run's maze, and the slope beyond it: from the exit cell's middle out through the door (its side). */
      const exitWalk = (): [number, number][] => {
        const { cell, side } = createWorld(7).exit, c = cellCenter(cell), [ux, uz] = SIDE_UNIT[side];
        return [0, CONFIG.CELL / 2, CONFIG.CELL / 2 + 4, CONFIG.CELL / 2 + 8].map((m) => [c.x + ux * m, c.z + uz * m]);
      };
      const lowHaze = (kit: ReturnType<typeof createScene>): number => (dome(kit).uniforms.hazeLow.value as THREE.Color).getHex();

      test('on: the fog is the Sky\'s wherever the camera stands, even at the exit door, and the dome\'s low haze and placedFogColor with it', () => {
        const { kit } = rig('high');
        const door = exitWalk()[1];
        expect(placedFog(ENDING, door[0], door[1], new THREE.Color()).getHex()).not.toBe(ENDING.fogColor); // there is a change to keep off
        kit.keepSkyFog(true);
        for (const [x, z] of [...exitWalk(), [0, 0], [0, -76], [0, 200]]) {
          for (const cut of [false, true]) {
            expect(frame(kit, x, z, { sky: ENDING, cut }).getHex(), `${x}, ${z}`).toBe(ENDING.fogColor);
            expect(lowHaze(kit), `${x}, ${z}`).toBe(ENDING.fogColor);
            expect(kit.placedFogColor(new THREE.Color()).getHex(), `${x}, ${z}`).toBe(ENDING.fogColor);
          }
        }
        kit.dispose();
      });

      test('the held night\'s placed fog is the Sky\'s at the exit door, so the slope\'s first frame, drawn in that light before the switch, has the Sky\'s fog too', () => {
        for (const t of [0, CONFIG.FINAL.holdAt]) {
          const held = skyAt({ day: 41, phase: 'night', t });
          for (const [x, z] of exitWalk()) expect(placedFog(held, x, z, new THREE.Color()).getHex(), `${t}: ${x}, ${z}`).toBe(held.fogColor);
        }
      });

      test('off: the fog is placed as before, at the exit door too; the switch holds from frame to frame until it is changed', () => {
        const { kit } = rig('high');
        const walk = exitWalk();
        for (const [x, z] of walk) expect(near(frame(kit, x, z, { sky: ENDING }), placedFog(ENDING, x, z, new THREE.Color())), `${x}, ${z}`).toBe(true);
        kit.keepSkyFog(true);
        frame(kit, walk[1][0], walk[1][1], { sky: ENDING });
        expect(frame(kit, walk[1][0], walk[1][1], { sky: ENDING }).getHex()).toBe(ENDING.fogColor); // a second frame: still on
        kit.keepSkyFog(false);
        for (const [x, z] of walk) expect(near(frame(kit, x, z, { sky: ENDING }), placedFog(ENDING, x, z, new THREE.Color())), `${x}, ${z}`).toBe(true);
        for (const [x, z] of [[0, 200], [0, -76]]) expect(near(frame(kit, x, z), placedFog(DUSK, x, z, new THREE.Color()))).toBe(true);
        kit.dispose();
      });

      test('on, in a scene\'s dark: the Sky\'s colour times k, written after dimLights, never compounding (SR-1(b)); the dome\'s haze under its own dark meets it (SR-1(d)); placedFogColor gives it before the draw, for the dust (SR-5)', () => {
        const { kit } = rig('high');
        const [x, z] = exitWalk()[1], k = STORY_K(0.3), sky = new THREE.Color(ENDING.fogColor);
        kit.keepSkyFog(true);
        applySky(ENDING, kit.lights, kit.scene, skyView(ENDING).background);
        kit.dimLights(0.3);
        kit.placeCamera({ x, y: 1.7, z, lookX: x + 5, lookY: 1.7, lookZ: z, fov: 50 });
        const before = kit.placedFogColor(new THREE.Color());
        expect(near(before, sky.clone().multiplyScalar(k))).toBe(true);
        kit.draw();
        const fog = (kit.scene.fog as THREE.FogExp2).color;
        expect(near(fog, before)).toBe(true);
        const u = dome(kit).uniforms;
        expect(near((u.hazeLow.value as THREE.Color).clone().multiplyScalar(u.skyDim.value as number), fog)).toBe(true);
        kit.dimLights(0.3);
        kit.draw();
        kit.draw();
        expect(near(fog, before)).toBe(true); // a second dimLights, a second draw: the same
        expect(near(frame(kit, x, z, { sky: ENDING, level: 0.3, cut: true }), before)).toBe(true); // the next frame alike
        expect(frame(kit, x, z, { sky: ENDING, cut: true }).getHex()).toBe(ENDING.fogColor); // and with no scene, the Sky's itself
        kit.dispose();
      });

      test('the switch and the fog it picks make nothing: no object, array or closure', () => {
        const text = readFileSync('src/render/scene.ts', 'utf8');
        for (const head of ['const fogHere = ', 'const keepSkyFog = ', 'const placedFogColor = ']) {
          const at = text.indexOf(head);
          expect(at, head).toBeGreaterThan(-1);
          const body = text.slice(at, text.indexOf(';\n', at));
          expect(body, head).not.toMatch(/new |=>.*=>|[=(,?:]\s*\[|[=(,?:]\s*\{ *\w+:/);
        }
        const place = text.slice(text.indexOf('const placeFog = (): void => {'), text.indexOf('\n  };\n', text.indexOf('const placeFog = (): void => {')));
        expect(place).toMatch(/fogHere\(skyNow, placed\)/); // the draw's fog goes through the switch
      });
    });
  });

  test('R4-A14: the pages\' glows are gained as they join the scene; the sky hook sets the gain from the Sky', () => {
    const { kit } = rig('high');
    const world = createWorld(7), tex = makeTextures();
    const pages = world.pages.filter((pp) => pp.cell >= 0).map((pp) => buildPage(pp, tex));
    kit.scene.add(...pages); // as Game adds them: straight into the scene
    const glow = (o: THREE.Object3D): THREE.Material => (o.getObjectByName('pageGlow') as THREE.Mesh).material as THREE.Material;
    for (const p of pages) expect(glow(p).customProgramCacheKey()).toBe(PAGE_GLOW_KEY);
    const deeper = new THREE.Group();
    const late = buildPage(world.pages.find((pp) => pp.cell >= 0)!, tex);
    kit.scene.add(deeper);
    deeper.add(late); // into a group already in the scene: the scene hears nothing
    expect(glow(late).customProgramCacheKey()).not.toBe(PAGE_GLOW_KEY);
    void kit.compile();
    expect(glow(late).customProgramCacheKey()).toBe(PAGE_GLOW_KEY); // the compile's head finds it
    const shader = { fragmentShader: THREE.ShaderLib.basic.fragmentShader, vertexShader: '', uniforms: {} as Record<string, THREE.IUniform> };
    glow(late).onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
    const gain = shader.uniforms.pageGlowGain;
    for (const [phase, t] of [['day', 300], ['dusk', 100], ['night', 60]] as const) {
      const sky = skyAt({ day: 2, phase, t });
      applySky(sky, kit.lights, kit.scene, skyView(sky).background);
      kit.dimLights(0.2); // a scene's dark leaves the gain alone
      expect(gain.value).toBe(pageGlowGainOf(sky));
    }
  });

  test('R4-A3, "held" as the story session defines it: a held piece in a dimmed scene gives mix(held, k·F, f); at level 1 exactly mix(held, F, f)', () => {
    const { kit, fake } = rig('high');
    const shaft = createShaft();
    kit.scene.add(shaft.group);
    const walls = (shaft.group.getObjectByName('shaftWalls') as THREE.Mesh).material as THREE.MeshBasicMaterial;
    const fog = kit.scene.fog as THREE.FogExp2;
    const sky = skyAt({ day: 2, phase: 'day', t: 300 }), F = new THREE.Color(sky.fogColor);
    // The held program in the twin (unlit.ts, then fogFirst.ts): the colour through the inverse of ACES at the exposure
    // (displayHeld), then mixed toward the fog colour three hands it, then ACES. `c` is a wall panel's colour (linear):
    // the material's colour (setLamp's) times the panel's vertex colour.
    const panel = new THREE.Color(0x4a4c4f);
    const c = [walls.color.r * panel.r, walls.color.g * panel.g, walls.color.b * panel.b];
    // `program` is fed the fog colour the kit hands three (scene.fog.color); `want` is the story session's definition.
    const heldFogged = (fogColour: THREE.Color, f: number): number[] => {
      const e = fake.renderer.toneMappingExposure, held = acesFilmicInverse(c, e, []);
      return acesFilmic(held.map((h, i) => h * (1 - f) + [fogColour.r, fogColour.g, fogColour.b][i] * f), e, []);
    };
    const program = heldFogged, want = heldFogged;
    const frame = (level: number): void => {
      applySky(sky, kit.lights, kit.scene, skyView(sky).background);
      kit.dimLights(level);
    };
    const colourBefore = walls.color.getHex(), toneMappedBefore = walls.toneMapped;
    // Level 1: exactly mix(held, F, f).
    frame(1);
    expect(fog.color.equals(F)).toBe(true);
    for (const f of [0, 0.3, 1]) expect(program(fog.color, f)).toEqual(want(F, f));
    // Level 0.3: the fog the held piece mixes toward is k·F, the lights' own k; its held colour is as it was.
    frame(0.3);
    const k = 0.05 + 0.95 * 0.3, kF = F.clone().multiplyScalar(k);
    for (let i = 0; i < 3; i++) expect(fog.color.toArray()[i]).toBeCloseTo(kF.toArray()[i], 12);
    for (const f of [0.3, 1]) {
      const got = program(fog.color, f), exp = want(kF, f);
      for (let i = 0; i < 3; i++) expect(got[i]).toBeCloseTo(exp[i], 9);
    }
    const unfogged = program(fog.color, 0); // where the fog does not reach, the held colour shows as authored
    for (let i = 0; i < 3; i++) expect(unfogged[i]).toBeCloseTo(c[i], 5);
    // The fogged share dims with the scene: in the shaft the light cues are the lamps' flicker.
    expect(program(fog.color, 0.5)[0]).toBeLessThan(program(F, 0.5)[0]);
    // What "held" keeps: the colour, the tone mapping flag, setLamp's hold on the colour.
    expect([walls.color.getHex(), walls.toneMapped, isHeld(walls)]).toEqual([colourBefore, toneMappedBefore, true]);
  });

  test('R4-A3: the held pieces are not dimmed: the shaft\'s colours move only with setLamp', () => {
    const { kit } = rig('high');
    const shaft = createShaft();
    kit.scene.add(shaft.group);
    const sky = skyAt({ day: 2, phase: 'day', t: 300 });
    const colours = (): number[] => ['shaftWalls', 'shaftLampCages', 'shaftBulbs'].map(
      (n) => ((shaft.group.getObjectByName(n) as THREE.Mesh).material as THREE.MeshBasicMaterial).color.getHex(),
    );
    shaft.setLamp(0.6);
    const lit = colours();
    applySky(sky, kit.lights, kit.scene, skyView(sky).background);
    kit.dimLights(0.2);
    expect(colours()).toEqual(lit);
    expect(isHeld((shaft.group.getObjectByName('shaftWalls') as THREE.Mesh).material as THREE.Material)).toBe(true);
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

  describe('the light from the sky (Task 5)', () => {
    afterEach(() => {
      envBakes.ms = 1;
    });
    const latest = () => envBakes.bakers.at(-1)!;
    const NOON = skyAt({ day: 1, phase: 'day', t: CONFIG.DAY / 2 });
    const frame = (kit: ReturnType<typeof rig>['kit'], sky: Sky, level: number | null = null): void => {
      applySky(sky, kit.lights, kit.scene, skyView(sky).background);
      if (level !== null) kit.dimLights(level);
    };

    test('createScene bakes nothing; the kit\'s compile builds the light once, after DisplayHold and before the lit materials compile', () => {
      const { kit, fake } = rig('high');
      const baker = latest();
      expect(baker.maps).toHaveLength(0);
      expect(kit.scene.environment).toBeNull();
      const holder = new THREE.Group();
      kit.scene.add(holder);
      const shaft = createShaft();
      holder.add(shaft.group); // deeper than the scene hears: held at the compile's head
      const cages = (shaft.group.getObjectByName('shaftLampCages') as THREE.Mesh).material as THREE.Material; // the walls are held at their build
      const heldAtBake: boolean[] = [];
      baker.during = () => heldAtBake.push(isHeld(cages));
      const atCompile: unknown[] = [];
      const own = fake.renderer.compile.bind(fake.renderer);
      (fake.renderer as unknown as { compile: typeof own }).compile = (s, c) => {
        atCompile.push(kit.scene.environment);
        return own(s, c);
      };
      void kit.compile();
      expect(baker.maps).toHaveLength(2); // the day map and the night map
      expect(baker.timed).toBe(1);
      expect(heldAtBake).toEqual([true, true]);
      expect(atCompile).toEqual([baker.maps[0].texture]); // on the scene before the lit materials compile
      void kit.compile(); // the people's late compile, a menu change's: no build again
      expect([baker.maps.length, baker.timed]).toEqual([2, 1]);
    });

    test('the sky hook ends with the light: the environment\'s intensity is the Sky\'s, built or not', () => {
      const { kit } = rig('high');
      for (const [phase, t] of [['day', 300], ['dusk', 30], ['night', 75]] as const) {
        const sky = skyAt({ day: 2, phase, t });
        frame(kit, sky);
        expect(kit.scene.environmentIntensity).toBe(sky.env);
      }
      void kit.compile();
      frame(kit, NOON);
      expect(kit.scene.environmentIntensity).toBe(NOON.env);
    });

    test('R5-2: a story scene\'s dark dims the sky\'s light too, by the lights\' own k, with no compounding', () => {
      const { kit } = rig('high');
      void kit.compile();
      const sky = skyAt({ day: 2, phase: 'day', t: 300 });
      frame(kit, sky, 0);
      expect(kit.scene.environmentIntensity).toBeCloseTo(sky.env * 0.05, 6); // STORY_DARK_FLOOR
      frame(kit, sky, 0.3);
      const once = kit.scene.environmentIntensity;
      expect(once).toBeCloseTo(sky.env * (0.05 + 0.95 * 0.3), 12);
      expect(once / sky.env).toBeCloseTo(kit.lights.sun.intensity / sky.sunIntensity, 12);
      frame(kit, sky, 0.3);
      expect(kit.scene.environmentIntensity).toBe(once); // two frames at 0.3 give what one gave
      frame(kit, sky, 1);
      expect(kit.scene.environmentIntensity).toBe(sky.env); // level 1: exactly the Sky's
    });

    test('R5-3: High bakes live as the sky moves, Low holds; a change of route decides again without a bake', () => {
      const { kit } = rig('high');
      void kit.compile();
      const baker = latest();
      frame(kit, NOON);
      expect(baker.maps).toHaveLength(2); // the day map is noon's: nothing has moved
      frame(kit, skyAt({ day: 1, phase: 'dusk', t: 30 }));
      expect(baker.maps).toHaveLength(3); // a jump: baked at once
      expect(kit.scene.environment).toBe(baker.maps[2].texture);
      kit.applyGraphics(presetValues('low', DEVICE), 1); // the direct route
      frame(kit, skyAt({ day: 1, phase: 'night', t: 30 }));
      expect(baker.maps).toHaveLength(3);
      expect(kit.scene.environment).toBe(baker.maps[1].texture); // the night map
      expect(baker.maps[2].disposed).toBe(1);
      kit.applyGraphics(presetValues('high', DEVICE), 1);
      frame(kit, skyAt({ day: 1, phase: 'night', t: 30 }));
      expect(baker.maps).toHaveLength(4);
      expect(baker.timed).toBe(1); // never timed again
    });

    test('R5-3, R5-9: Low never bakes in play however cheap the bake, and times no bake at all; held follows the sky (R5-8)', () => {
      const low = rig('low');
      void low.kit.compile();
      expect(latest().timed).toBe(0); // the direct route: no timing, no readback
      for (const t of [0, 20, 40, 59]) {
        const sky = skyAt({ day: 1, phase: 'dusk', t });
        frame(low.kit, sky);
        expect(low.kit.scene.environmentIntensity).toBeCloseTo(heldIntensity(sky.env, skyLight(sky), skyLight(skyAt(HELD_DAY))), 12);
        expect(low.kit.lights.hemi.intensity).toBe(sky.ambient); // the map carries the sky's light, not the hemisphere
      }
      expect(latest().maps).toHaveLength(2);
      low.kit.applyGraphics(presetValues('high', DEVICE), 1); // to the passes route mid-run, with no timing taken
      for (const t of [0, 20, 40, 59]) frame(low.kit, skyAt({ day: 1, phase: 'dusk', t }));
      expect([latest().maps.length, latest().timed]).toEqual([2, 0]); // held for the run
    });

    test('R5-10: a device without half-float targets has no environment and bakes nothing; the hemisphere carries the sky\'s light, dimmed with it, with no compounding', () => {
      const { kit, fake } = rig('high', 1920, 1080, 2, false);
      void kit.compile();
      const baker = latest();
      for (const [phase, t] of [['day', 300], ['dusk', 30], ['dusk', 59], ['night', 75], ['dawn', 5]] as const) {
        const sky = skyAt({ day: 1, phase, t });
        const share = ENV_HEMI * sky.env * skyLight(sky);
        applySky(sky, kit.lights, kit.scene);
        expect(kit.scene.environment).toBeNull();
        expect(kit.lights.hemi.intensity).toBeCloseTo(sky.ambient + share, 12);
        applySky(sky, kit.lights, kit.scene); // two frames give what one gave
        expect(kit.lights.hemi.intensity).toBeCloseTo(sky.ambient + share, 12);
        kit.dimLights(0.3);
        expect(kit.lights.hemi.intensity).toBeCloseTo((sky.ambient + share) * (0.05 + 0.95 * 0.3), 12);
      }
      expect(share0(kit)).toBeGreaterThan(0);
      fake.fire('webglcontextrestored');
      applySky(NOON, kit.lights, kit.scene);
      expect([baker.maps.length, baker.timed]).toEqual([0, 0]);
      expect(kit.scene.environment).toBeNull();
      kit.dispose();
    });
    test('R5-12: the dev server\'s ?float=0 (denyFloatTargets before the scene, as main.ts does) is such a device: no environment for the session, nothing baked', () => {
      const { kit, renderer, fake } = rig('high', 1920, 1080, 2, 'denied');
      expect(renderer.extensions.has('EXT_color_buffer_float')).toBe(true); // the chip could; the run is told it cannot
      expect(floatTargets(renderer)).toBe(false);
      void kit.compile();
      const baker = latest();
      for (const [phase, t] of [['day', 300], ['dusk', 30], ['night', 75], ['dawn', 5]] as const) {
        const sky = skyAt({ day: 1, phase, t });
        applySky(sky, kit.lights, kit.scene);
        expect(kit.scene.environment).toBeNull();
        expect(kit.lights.hemi.intensity).toBeGreaterThan(sky.ambient); // the hemisphere carries the share
      }
      kit.applyGraphics(presetValues('low', DEVICE), 1);
      fake.fire('webglcontextrestored');
      applySky(NOON, kit.lights, kit.scene);
      expect([baker.maps.length, baker.timed]).toEqual([0, 0]);
      expect(kit.scene.environment).toBeNull();
      kit.dispose();
    });
    /** The hemisphere's share at noon, over the Sky's own ambient. */
    const share0 = (kit: ReturnType<typeof rig>['kit']): number => {
      applySky(NOON, kit.lights, kit.scene);
      return kit.lights.hemi.intensity - NOON.ambient;
    };

    test('a timed bake dearer than ENV_LIVE_MS holds on High too', () => {
      envBakes.ms = 9;
      const { kit } = rig('high');
      void kit.compile();
      for (const t of [0, 20, 40, 59]) frame(kit, skyAt({ day: 1, phase: 'dusk', t }));
      expect(latest().maps).toHaveLength(2);
    });

    test('Review Focus 2: the context-restored listener tells the light, and the next frame bakes again', () => {
      const { kit, fake } = rig('low');
      void kit.compile();
      frame(kit, NOON);
      const baker = latest(), shown = kit.scene.environment;
      expect(fake.fire('webglcontextrestored')).toBe(1); // the one listener, the Finish's and the light's
      frame(kit, NOON);
      expect(baker.maps).toHaveLength(4); // held: both maps again
      expect(kit.scene.environment).not.toBe(shown);
      expect(kit.scene.environment).toBe(baker.maps[2].texture);
    });

    test('dispose frees the light\'s maps, once each', () => {
      const { kit } = rig('high');
      void kit.compile();
      frame(kit, skyAt({ day: 1, phase: 'dusk', t: 30 }));
      const baker = latest();
      kit.dispose();
      expect(baker.maps.map((m) => m.disposed)).toEqual([1, 1, 1]);
      expect(kit.scene.environment).toBeNull();
    });
  });

  describe('the scene hooks: what the scene draws hears the graphics values and the sky (stage 2 Task 12)', () => {
    const DESKTOP = DEVICE;
    const NIGHT = skyAt({ day: 1, phase: 'night', t: 60 });
    /** The scene's own listeners of each kind, as three's EventDispatcher holds them. */
    const listeners = (o: THREE.Object3D): Record<string, number> =>
      Object.fromEntries(Object.entries((o as unknown as { _listeners?: Record<string, unknown[]> })._listeners ?? {}).map(([k, v]) => [k, v.length]));

    test('an aware thing hears the graphics values when it is added and when they change, and the sky at each applySky', () => {
      const { kit } = rig(presetValues('high', DESKTOP)), heard: string[] = [];
      const thing = makeAware(new THREE.Group(), { graphics: (v) => heard.push(`g:${v.grass}`), sky: (s) => heard.push(`s:${s.night}`) });
      kit.scene.add(new THREE.Group().add(thing));
      expect(heard).toEqual(['g:normal']);
      applySky(skyAt({ day: 1, phase: 'night', t: 60 }), kit.lights, kit.scene); expect(heard.at(-1)).toMatch(/^s:/);
      kit.applyGraphics(presetValues('low', DESKTOP), 1); expect(heard.at(-1)).toBe('g:short');
      // The legacy row's way in is applyGraphics too, and the sky is the one applySky was given.
      kit.setQuality('medium', 1); expect(heard.at(-1)).toBe('g:normal');
      applySky(NIGHT, kit.lights, kit.scene); expect(heard.at(-1)).toBe(`s:${NIGHT.night}`);
      kit.dispose();
    });

    test('an aware thing hears the values as drawn: with no half-float targets there is no bloom, so Medium\'s glow is heard false; with them, true', () => {
      const medium = presetValues('medium', DESKTOP), high = presetValues('high', DESKTOP);
      expect(medium.glow).toBe(true);
      for (const [float, bloom] of [[false, false], ['denied', false], [true, true]] as const) {
        const { kit } = rig(medium, 1920, 1080, 2, float), heard: Readonly<typeof medium>[] = [];
        kit.scene.add(makeAware(new THREE.Group(), { graphics: (v) => void heard.push(v) }));
        expect(heard.map((v) => v.glow), `float ${float}: on joining`).toEqual([bloom]);
        kit.applyGraphics(high, 1);
        expect(heard.at(-1)!.glow, `float ${float}: High applied`).toBe(bloom);
        // Only the glow is changed; with bloom the very values applied are heard (nothing made).
        expect({ ...heard.at(-1)!, glow: high.glow }, `float ${float}`).toEqual(high);
        if (bloom) expect(heard.at(-1)).toBe(high);
        kit.applyGraphics(presetValues('low', DESKTOP), 1);
        expect(heard.at(-1)!.glow, `float ${float}: Low`).toBe(false);
        kit.applyGraphics(medium, 1);
        kit.scene.add(makeAware(new THREE.Group(), { graphics: (v) => void heard.push(v) })); // a late joiner hears the same
        expect(heard.slice(-2).map((v) => v.glow), `float ${float}: Medium again, and a late joiner`).toEqual([bloom, bloom]);
        kit.dispose();
      }
    });

    test('a thing taken out of the scene hears no more; a second scene keeps its own list', () => {
      const a = rig(presetValues('high', DESKTOP)).kit, b = rig(presetValues('low', DESKTOP)).kit;
      const heard: string[] = [], hear = (who: string) => ({
        graphics: (v: Readonly<{ grass: string }>) => heard.push(`${who} g:${v.grass}`),
        sky: (s: Sky) => heard.push(`${who} s:${s.night}`),
      });
      const one = new THREE.Group().add(makeAware(new THREE.Group(), hear('one')));
      const two = makeAware(new THREE.Group(), hear('two'));
      a.scene.add(one);
      b.scene.add(two);
      expect(heard.splice(0)).toEqual(['one g:normal', 'two g:short']); // each hears its own scene's values
      applySky(NIGHT, a.lights, a.scene);
      b.applyGraphics(presetValues('high', DESKTOP), 1);
      expect(heard.splice(0)).toEqual([`one s:${NIGHT.night}`, 'two g:normal']);
      a.scene.remove(one);
      applySky(NIGHT, a.lights, a.scene);
      a.applyGraphics(presetValues('low', DESKTOP), 1);
      expect(heard).toEqual([]); // out of the scene: nothing
      a.scene.add(one); // back: the values in force at once, and the sky again
      applySky(NIGHT, a.lights, a.scene);
      expect(heard.splice(0)).toEqual(['one g:short', `one s:${NIGHT.night}`]);
      b.scene.add(one); // moved to the second scene: three takes it out of the first, which hears it go
      expect(heard.splice(0)).toEqual(['one g:normal']);
      applySky(NIGHT, a.lights, a.scene);
      expect(heard).toEqual([]);
      applySky(NIGHT, b.lights, b.scene);
      expect(heard.splice(0)).toEqual([`two s:${NIGHT.night}`, `one s:${NIGHT.night}`]);
      // Disposed, a scene hears nothing come or go, and tells nothing.
      a.dispose();
      a.scene.add(new THREE.Group().add(makeAware(new THREE.Group(), hear('late'))));
      expect(heard).toEqual([]);
      b.dispose();
    });

    test('dimLights tells every aware thing its share after the sky, the lights\' own k; a frame with no scene tells none', () => {
      const { kit } = rig(presetValues('high', DESKTOP)), heard: string[] = [];
      const thing = makeAware(new THREE.Group(), { sky: (s) => heard.push(`s:${s.night}`), dim: (k) => heard.push(`d:${k}`) });
      const plain = makeAware(new THREE.Group(), { sky: () => heard.push('plain s') }); // no dim: dimLights passes it by
      kit.scene.add(new THREE.Group().add(thing, plain));
      applySky(NIGHT, kit.lights, kit.scene);
      expect(heard.splice(0)).toEqual([`s:${NIGHT.night}`, 'plain s']); // applySky alone: no dim
      applySky(NIGHT, kit.lights, kit.scene);
      kit.dimLights(0.5);
      kit.dimLights(0.5); // twice: each told the same k, which the thing writes from its sky, so nothing compounds
      const k = 0.05 + (1 - 0.05) * 0.5; // STORY_DARK_FLOOR's share at level 0.5, the lights' own, as dimLights works it
      expect(heard.splice(0)).toEqual([`s:${NIGHT.night}`, 'plain s', `d:${k}`, `d:${k}`]);
      kit.dimLights(-1); // clamped as the lights are: the floor
      kit.dimLights(2);
      expect(heard.splice(0)).toEqual(['d:0.05', 'd:1']);
      kit.dispose();
    });

    test('the contract, pinned: a thing added under a group already in the scene is never heard, until its root joins again', () => {
      const { kit } = rig(presetValues('high', DESKTOP)), heard: string[] = [];
      const root = new THREE.Group();
      kit.scene.add(root);
      root.add(makeAware(new THREE.Group(), { graphics: (v) => heard.push(`g:${v.grass}`), sky: (s) => heard.push(`s:${s.night}`) }));
      kit.applyGraphics(presetValues('low', DESKTOP), 1);
      applySky(NIGHT, kit.lights, kit.scene);
      // Deliberate: three tells only the direct parent, so only the scene's own children are walked (gfx/aware's contract).
      expect(heard).toEqual([]);
      kit.scene.add(root); // the root joining again (three takes it out first) is what brings it in
      expect(heard).toEqual(['g:short']);
      kit.dispose();
    });

    test('a thing is told once per applySky however many times it is called: nothing stacks', () => {
      const { kit } = rig(presetValues('high', DESKTOP)), n = { sky: 0, graphics: 0 };
      const group = new THREE.Group().add(makeAware(new THREE.Group(), { graphics: () => void n.graphics++, sky: () => void n.sky++ }));
      kit.scene.add(group);
      expect(n).toEqual({ sky: 0, graphics: 1 });
      const before = listeners(kit.scene);
      const low = presetValues('low', DESKTOP), high = presetValues('high', DESKTOP);
      for (let i = 0; i < 1000; i++) applySky(NIGHT, kit.lights, kit.scene);
      for (let i = 0; i < 1000; i++) kit.applyGraphics(i % 2 === 0 ? low : high, 1);
      expect(n).toEqual({ sky: 1000, graphics: 1001 });
      expect(listeners(kit.scene)).toEqual(before); // no listener added by a call
      // Taken out and put back, again and again: told once a call, never twice.
      for (let i = 0; i < 50; i++) {
        kit.scene.remove(group);
        kit.scene.add(group);
      }
      kit.scene.add(group); // added again where it is: three takes it out first
      n.sky = n.graphics = 0;
      applySky(NIGHT, kit.lights, kit.scene);
      kit.applyGraphics(low, 1);
      expect(n).toEqual({ sky: 1, graphics: 1 });
      expect(listeners(kit.scene)).toEqual(before);
      kit.dispose();
    });

    test('an aware thing hears the eye before each draw, from the camera as it stands then (stage 3 Task 12)', () => {
      const { kit, fake } = rig(presetValues('high', DESKTOP)), eyes: number[][] = [], drawn: number[] = [];
      kit.scene.add(makeAware(new THREE.Group(), { eye: (x, z) => void (eyes.push([x, z]), drawn.push(fake.draws.length)) }));
      kit.camera.position.set(3, 1.7, -9);
      kit.draw();
      kit.placeCamera({ x: 40, y: 2, z: 80, lookX: 0, lookY: 0, lookZ: 0, fov: 50 });
      kit.draw();
      expect(eyes).toEqual([[3, -9], [40, 80]]);
      expect(drawn[0]).toBe(0); // told before the first frame was drawn, not after
      expect(drawn[1]).toBeGreaterThan(0);
      kit.placeEye({ x: -7, z: 12, yaw: 0, pitch: 0 }, 0, 0, 1.7);
      kit.draw();
      expect(eyes.at(-1)).toEqual([-7, 12]);
      kit.dispose();
    });

    test('the Husks\' herd hears the eye from draw(), and packs only the figures within cullReach of it at the next render (stage 5 Task 9 round 2)', () => {
      const { kit } = rig(presetValues('low', DESKTOP));
      applySky(NIGHT, kit.lights, kit.scene);
      const R = cullReach(kit.scene.fog);
      expect(R).toBeLessThan(120); // the night's fog is one the cull reads
      const at = (x: number): HerdFigure => ({ shown: true, x, z: 0, yaw: 0, bodyY: 0, armL: 0, armR: 0, core: 0.5, clock: 0 });
      const figs = [at(5), at(R + 10)], herd = new HuskHerd(4, () => figs);
      kit.scene.add(herd.root);
      kit.scene.updateMatrixWorld(); // no draw yet, so no eye heard: both
      expect(herd.count).toBe(2);
      kit.camera.position.set(0, 1.7, 0);
      kit.camera.lookAt(1, 1.7, 0); // facing +x, both ahead: only the reach can drop the far one (Part B's cone keeps it)
      kit.draw();
      kit.scene.updateMatrixWorld(); // the render's sync, as three's render() runs it
      expect(herd.count).toBe(1);
      kit.camera.position.set(R / 2 + 5, 1.7, R / 2); // both within reach of it, and in its view cone facing −z (Part B)
      kit.camera.lookAt(R / 2 + 5, 1.7, R / 2 - 1);
      kit.draw();
      kit.scene.updateMatrixWorld();
      expect(herd.count).toBe(2);
      kit.scene.remove(herd.root);
      herd.dispose();
      kit.dispose();
    });

    /** An aware thing that records what it hears with each eye: the ahead's numbers then, and the holder itself. */
    const listen = (kit: ReturnType<typeof createScene>) => {
      const heard = { x: NaN, z: NaN, halfTan: NaN, eyeY: NaN, ref: undefined as Readonly<GroundAhead> | undefined };
      kit.scene.add(makeAware(new THREE.Group(), {
        eye: (_x, _z, a) => {
          heard.ref = a;
          if (a) [heard.x, heard.z, heard.halfTan, heard.eyeY] = [a.x, a.z, a.halfTan, a.eyeY];
        },
      }));
      return heard;
    };

    test('BR1: the herd hears the ground forward and half-width of the camera that draws: the player\'s eye, then a story camera (stage 5 Part B)', () => {
      const { kit } = rig(presetValues('high', DESKTOP)), heard = listen(kit), θ = 2.2, close = (v: number) => expect.closeTo(v, 9);
      const aspect = kit.camera.aspect;
      expect(aspect).toBeCloseTo(1920 / 1080, 12);
      kit.placeEye({ x: 0, z: 0, yaw: θ, pitch: 0.3 }, 0, 0, 1.7);
      kit.draw();
      expect([heard.x, heard.z]).toEqual([close(Math.sin(θ)), close(-Math.cos(θ))]); // rotation (pitch, −yaw, 0), order YXZ
      expect(heard.halfTan).toBeCloseTo(Math.tan(THREE.MathUtils.degToRad(VIEW_FOV / 2)) * aspect, 6);
      expect(heard.eyeY).toBe(1.7); // its height over the floor, which sets its spill
      // A story camera at the burn, up and looking down the other way, at 90°: its own forward and width, not the player's.
      const storyCam = { x: 4, y: 3.2, z: -6, lookX: -1, lookY: 0.4, lookZ: 6, fov: 90 };
      kit.placeCamera(storyCam);
      kit.draw();
      const gx = storyCam.lookX - storyCam.x, gz = storyCam.lookZ - storyCam.z, gl = Math.hypot(gx, gz);
      expect([heard.x, heard.z]).toEqual([close(gx / gl), close(gz / gl)]);
      expect(heard.halfTan).toBeCloseTo(Math.tan(THREE.MathUtils.degToRad(90 / 2)) * aspect, 6);
      expect(heard.eyeY).toBe(storyCam.y);
      // The camera's quaternion is its world rotation: its parent is the scene, which never turns.
      expect(kit.camera.parent).toBe(kit.scene);
      const world = kit.camera.getWorldQuaternion(new THREE.Quaternion());
      expect(world.angleTo(kit.camera.quaternion)).toBeLessThan(1e-9);
      kit.dispose();
    });

    test('BR3: one holder, made once: the ahead the herd hears is the same object on every draw (stage 5 Part B)', () => {
      const { kit } = rig(presetValues('high', DESKTOP)), heard = listen(kit);
      kit.draw();
      const first = heard.ref;
      expect(first).toBeDefined();
      kit.placeCamera({ x: 40, y: 2, z: 80, lookX: 0, lookY: 0, lookZ: 0, fov: 50 });
      kit.draw();
      expect(heard.ref).toBe(first);
      kit.placeEye({ x: -7, z: 12, yaw: 1, pitch: 0 }, 0, 0, 1.7);
      kit.draw();
      expect(heard.ref).toBe(first);
      kit.dispose();
    });

    test('BR5: a hard cut to a story camera facing a Husk: that draw\'s render packs it (stage 5 Part B)', () => {
      const { kit } = rig(presetValues('high', DESKTOP));
      applySky(NIGHT, kit.lights, kit.scene);
      const figs: HerdFigure[] = [{ shown: true, x: 0, z: VIEW_MARGIN + 10, yaw: 0, bodyY: 0, armL: 0, armR: 0, core: 0.5, clock: 0 }];
      const herd = new HuskHerd(4, () => figs);
      kit.scene.add(herd.root);
      kit.placeEye({ x: 0, z: 0, yaw: 0, pitch: 0 }, 0, 0, 1.7);
      kit.draw();
      kit.scene.updateMatrixWorld(); // the render's sync, as three's render() runs it
      expect(herd.count).toBe(0); // behind the player's eye, past the margin
      kit.placeCamera({ x: 0, y: 1.7, z: 0, lookX: 0, lookY: 1.7, lookZ: 1, fov: 60 });
      kit.draw();
      kit.scene.updateMatrixWorld();
      expect(herd.count).toBe(1); // the cut's own draw: no frame late
      kit.scene.remove(herd.root);
      herd.dispose();
      kit.dispose();
    });

    test('the camera looking straight down gives no ground forward: the herd culls by reach alone (stage 5 Part B)', () => {
      const { kit } = rig(presetValues('high', DESKTOP)), heard = listen(kit);
      applySky(NIGHT, kit.lights, kit.scene);
      const figs: HerdFigure[] = [{ shown: true, x: 0, z: VIEW_MARGIN + 10, yaw: 0, bodyY: 0, armL: 0, armR: 0, core: 0.5, clock: 0 }];
      const herd = new HuskHerd(4, () => figs);
      kit.scene.add(herd.root);
      kit.placeEye({ x: 0, z: 0, yaw: 0, pitch: 0 }, 0, 0, 1.7);
      kit.draw();
      kit.scene.updateMatrixWorld();
      expect(herd.count).toBe(0); // level, facing −z: behind, past the margin
      kit.placeEye({ x: 0, z: 0, yaw: 0, pitch: -Math.PI / 2 }, 0, 0, 1.7);
      kit.draw();
      expect([heard.x, heard.z]).toEqual([0, 0]);
      kit.scene.updateMatrixWorld();
      expect(herd.count).toBe(1); // within reach: kept
      kit.scene.remove(herd.root);
      herd.dispose();
      kit.dispose();
    });

    test('a camera under the floor (the trailer\'s shaft) tells no ground forward: the herd culls by reach alone (stage 5 Part B)', () => {
      const { kit } = rig(presetValues('high', DESKTOP)), heard = listen(kit);
      applySky(NIGHT, kit.lights, kit.scene);
      const figs: HerdFigure[] = [{ shown: true, x: 0, z: VIEW_MARGIN + 10, yaw: 0, bodyY: 0, armL: 0, armR: 0, core: 0.5, clock: 0 }];
      const herd = new HuskHerd(4, () => figs);
      kit.scene.add(herd.root);
      // Looking up the shaft as the trailer does (7 m up for 0.5 m on), away from the figure: from the trailer's two key
      // depths and from just under the floor.
      for (const y of [-39.65, -38.3, -0.5]) {
        kit.placeCamera({ x: 0, y, z: 0, lookX: 0, lookY: y + 7, lookZ: -0.5, fov: 70 });
        kit.draw();
        expect([heard.x, heard.z], `${y} m`).toEqual([0, 0]);
        kit.scene.updateMatrixWorld();
        expect(herd.count, `${y} m`).toBe(1);
      }
      // The same shot from just over the floor tells its forward, and the cone drops the figure behind it.
      kit.placeCamera({ x: 0, y: 0.05, z: 0, lookX: 0, lookY: 7.05, lookZ: -0.5, fov: 70 });
      kit.draw();
      expect([heard.x, heard.z]).toEqual([expect.closeTo(0, 9), expect.closeTo(-1, 9)]);
      kit.scene.updateMatrixWorld();
      expect(herd.count).toBe(0);
      kit.scene.remove(herd.root);
      herd.dispose();
      kit.dispose();
    });

    test('the herd\'s shadow cap is the sun\'s shadow camera as createScene fits it: the scene\'s one directional light, its own child (stage 5 Part B)', () => {
      const { kit } = rig(presetValues('high', DESKTOP));
      const lights = kit.scene.children.filter((c) => (c as THREE.DirectionalLight).isDirectionalLight);
      expect(lights).toHaveLength(1);
      expect(lights[0]).toBe(kit.lights.sun);
      // Its depth is past the longest shadow the sky casts while Husks are out (the dawn's first light): the cap never cuts one.
      const cam = kit.lights.sun.shadow.camera, dawn = skyAt({ day: 2, phase: 'dawn', t: 0 }).sunDir;
      expect(cam.far - cam.near).toBeGreaterThan(shadowReach(dawn, Infinity));
      expect(shadowReach(dawn, cam.far - cam.near)).toBe(shadowReach(dawn, Infinity));
      kit.dispose();
    });

    test('a thing taken out of the scene hears no more eyes; 1,000 draws make 1,000 calls to each thing', () => {
      const { kit } = rig(presetValues('low', DESKTOP)), n = { a: 0, b: 0, none: 0 };
      const a = makeAware(new THREE.Group(), { eye: () => void n.a++ });
      const b = makeAware(new THREE.Group(), { eye: () => void n.b++ });
      kit.scene.add(a, b, makeAware(new THREE.Group(), { sky: () => void n.none++ })); // no eye hook: skipped, no throw
      for (let i = 0; i < 1000; i++) kit.draw();
      expect(n).toEqual({ a: 1000, b: 1000, none: 0 });
      kit.scene.remove(a);
      for (let i = 0; i < 10; i++) kit.draw();
      expect(n).toEqual({ a: 1000, b: 1010, none: 0 });
      kit.dispose();
      kit.draw(); // a disposed scene tells nothing
      expect(n.b).toBe(1010);
    });

    test('the eye walk makes no object, array or closure: it is an index loop over the scene\'s own list', () => {
      const src = readFileSync('src/render/scene.ts', 'utf8');
      const from = src.indexOf('// ---- the eye walk'), to = src.indexOf('// ---- end of the eye walk');
      expect(from).toBeGreaterThan(0); expect(to).toBeGreaterThan(from);
      const code = src.slice(from, to).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect(code).toContain('.eye?.(');
      expect(code).toMatch(/for \(let i = 0; i < aware\.length; i\+\+\)/);
      expect(code).not.toMatch(/\bnew\s|=>|\bfunction\s*\(|\bArray\s*[.(]|\.(?:slice|map|filter|concat|from|assign|push|splice|reduce|forEach|bind)\(|\.\.\.|\bObject\.|`|\bof\b/);
      expect(code).not.toMatch(/[=(,:?]\s*[[{]/);
      expect(code).not.toMatch(/\breturn\s*[[{]/);
    });

    test('a scene\'s dark dims the canyon, and the next sky puts it back (stage 3 Task 12)', () => {
      const { kit } = rig(presetValues('high', DESKTOP));
      const sky = skyAt({ day: 1, phase: 'night', t: 60 });
      applySky(sky, kit.lights, kit.scene);
      expect(CANYON.uDim.value).toBe(1);
      kit.dimLights(0);
      expect(CANYON.uDim.value).toBeLessThan(0.3);
      expect(CANYON.uDim.value).toBeCloseTo(0.05, 12);
      kit.dimLights(0); // written, not multiplied in
      expect(CANYON.uDim.value).toBeCloseTo(0.05, 12);
      kit.dimLights(0.5);
      expect(CANYON.uDim.value).toBeCloseTo(0.05 + 0.95 * 0.5, 12);
      applySky(sky, kit.lights, kit.scene);
      expect(CANYON.uDim.value).toBe(1);
      kit.dimLights(1);
      expect(CANYON.uDim.value).toBe(1);
      kit.dispose();
    });

    /**
     * Runs the sets' frames until the session's surfaces settle (the fake worker answers at once). Up to 2000: the shafts
     * this file's earlier tests build ask the session's surfaces for their plate (cutscene/shaftLook), and each rig's
     * quality change since lands it again on the pacer with no frame run, a backlog the first settle drains (521 frames).
     */
    const settleSets = async (): Promise<void> => {
      let done = false;
      void sessionSurfaces().settled().then(() => { done = true; });
      for (let i = 0; i < 2000 && !done; i++) {
        for (const fn of setsBank.frames.splice(0)) fn();
        await new Promise<void>((go) => setImmediate(go));
      }
      expect(done, 'the sets settled').toBe(true);
    };

    test('Texture quality reaches the session\'s surfaces', async () => {
      const surfaces = sessionSurfaces(), bank = setsBank.bank!;
      surfaces.useRenderer({ initTexture: (t) => t.onUpdate?.(t) }); // uploaded as they take their bytes, as three does
      try {
        const { kit } = rig(presetValues('high', DESKTOP)); // High first, whatever the session's surfaces were left at, so the attire is asked at High
        const attire = surfaces.layers('attire'), side = (q: 'low' | 'high') => Number(setKey('attire', q).split('@')[1]);
        await settleSets();
        expect(side('high')).toBe(512);
        expect(attire.map.value.image).toMatchObject({ width: 512, height: 512, depth: ATTIRE_LAYERS.length });
        expect(bank.ready('attire@512')!.length).toBe(512 * 2560 * 4 * 3); // 15.7 MB in the bank at High
        setsBank.paints.length = 0;
        kit.applyGraphics(presetValues('low', DESKTOP), 1);
        await settleSets();
        // Low's size, asked for and shown: 256 a side, five layers, a map's data Low's texel count.
        expect(side('low')).toBe(256);
        expect(setsBank.paints).toContain('attire@256');
        expect(bank.ready('attire@256')!.length).toBe(256 * 1280 * 4 * 3);
        for (const tex of [attire.map.value, attire.normalMap.value, attire.roughnessMap.value]) {
          expect(tex.image).toMatchObject({ width: 256, height: 256, depth: ATTIRE_LAYERS.length });
          expect(tex.image.data!.length).toBe(256 * 256 * ATTIRE_LAYERS.length * 4);
        }
        expect(bank.ready('attire@512')).toBeNull(); // High's bytes let go once Low's are in (P18)
        // A set asked for from now on is asked for at Low's size too: the session's surfaces are at Low.
        surfaces.set('bark');
        await settleSets();
        expect(setsBank.paints).toContain(setKey('bark', 'low'));
        expect(setsBank.paints).not.toContain(setKey('bark', 'high'));
        kit.dispose();
      } finally {
        surfaces.useRenderer(null);
      }
    });

    /** The synthetic kit people.test uses: every body rigged with a face, and a clip for every motion. */
    function peopleKit(): CharacterKit {
      const motions: Motion[] = ['idle', 'walk', 'jog', 'crouchWalk', 'talk', 'chop', 'dig', 'sit', 'lie', 'hurt', 'pickUp'];
      const clip = (name: string) => new THREE.AnimationClip(name, 1, [
        new THREE.NumberKeyframeTrack('Hips.rotation[y]', [0, 1], [0, 1]),
        ...RIG_BONES.map((b) => new THREE.VectorKeyframeTrack(`${b}.scale`, [0, 1], [1, 1, 1, 1.1, 1.1, 1.1])),
      ]);
      return {
        bodies: new Map(BODY_IDS.map((id) => [id, prepareBody(synthBody(['Skin', 'Shirt', 'Pants', 'Face'], { rig: true }))])),
        clips: new Map(motions.map((m) => [m, clip(m)])),
      };
    }

    test('a preset change during a run reaches the people\'s face distance', () => {
      const { kit } = rig(presetValues('high', DESKTOP));
      const people = new PeopleView();
      people.setKit(peopleKit());
      kit.scene.add(people);
      const eye = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 130);
      eye.position.set(0, CONFIG.PLAYER.eye, 0);
      eye.updateMatrixWorld(true);
      /** Rook alone, `dist` m ahead: his face's fade (0 with no face put), the old tier held at Medium's 15 m throughout. */
      const fadeAt = (dist: number): number => {
        const rook: NpcPose = { id: 'rook', x: 0, z: -dist, yaw: 0, gait: 'still', speed: 0, activity: 'idle', place: 'campfire', onStage: true };
        people.update([rook], eye, 1 / 60, 'medium');
        if (people.faces.mesh.count === 0) return 0;
        return (people.faces.mesh.geometry.getAttribute('aBlinkFade') as THREE.InstancedBufferAttribute).getY(0);
      };
      const faces = (['low', 'high', 'low'] as const).map((p) => presetValues(p, DESKTOP).faces);
      expect(faces).toEqual([8, 25, 8]);
      expect([fadeAt(24.5), fadeAt(25)]).toEqual([0.5, 0]); // told High's 25 m on joining the scene, not the tier's
      for (const [i, p] of (['low', 'high', 'low'] as const).entries()) {
        kit.applyGraphics(presetValues(p, DESKTOP), 1);
        expect([fadeAt(faces[i] - 0.5), fadeAt(faces[i]), fadeAt(faces[i] - 1)]).toEqual([0.5, 0, 1]);
      }
      kit.dispose();
    });

    test("jtidy item 9: the people's kit in a run's scene: no person's body depth is built on Low or Medium, at the build; on High each is; a switch from Low to High warms them in the compile after it, in its staged steps, and a switch back down warms nothing new", async () => {
      const main = vi.spyOn(MainWarm.prototype, 'warm').mockReturnValue(false); // the main pass's: tests/render/gfx/finish
      const mainKinds = vi.spyOn(MainWarm.prototype, 'kinds').mockReturnValue([]); // so a warm in play is the shadow pass's alone
      const real = ShadowWarm.prototype.warm;
      /** Each mesh a shadow warm draw drew as new: cast and unculled for it (ShadowWarm unculls only the new). */
      const cast: THREE.Object3D[] = [];
      const depth = vi.spyOn(ShadowWarm.prototype, 'warm').mockImplementation(function (this: ShadowWarm, ...a) {
        const [r] = a, render = r.render;
        r.render = function (this: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera) {
          scene.traverse((o) => void ((o as THREE.Mesh).isMesh && o.castShadow && !o.frustumCulled && cast.push(o)));
          return render.call(this, scene, camera);
        };
        try {
          return real.apply(this, a);
        } finally {
          r.render = render;
        }
      });
      onTestFinished(() => {
        main.mockRestore();
        mainKinds.mockRestore();
        depth.mockRestore();
      });
      const slices = async (n: number): Promise<void> => {
        for (let i = 0; i < n; i++) await new Promise((go) => setTimeout(go, 0)); // idleSlice without requestIdleCallback
      };
      const run = async (tier: 'low' | 'medium' | 'high') => {
        const { kit } = rig(presetValues(tier, DESKTOP));
        const people = new PeopleView();
        people.setKit(peopleKit());
        kit.scene.add(people, aWall()); // the people told the values in force as they join; a wall of the maze's casting
        const bodies = new Set<THREE.Object3D>(CAST.map((d) => people.figure(d.id)!.mesh));
        const castPeople = (): number => cast.filter((o) => bodies.has(o)).length;
        cast.length = 0;
        await kit.compile(); // the build's: within the call, and at the end of its task
        await slices(1);
        return { kit, castPeople };
      };
      for (const tier of ['low', 'medium', 'high'] as const) {
        const { kit, castPeople } = await run(tier);
        expect(castPeople(), tier).toBe(tier === 'high' ? CAST.length : 0);
        expect(cast.length, tier).toBeGreaterThan(0); // the build's other casters, on every tier
        kit.dispose();
      }
      const { kit, castPeople } = await run('low');
      kit.draw(); // the run's first frame: play
      kit.applyGraphics(presetValues('high', DESKTOP), 1); // the menu's switch: the people told High at once
      const later = kit.compile();
      for (let i = 0; i < 5; i++) await Promise.resolve(); // the rest of the switch's task: its microtasks
      expect(castPeople()).toBe(0); // in play the warm is staged: none within the switch's own task
      await slices(CAST.length + 2); // a person's body depth an idle slice
      await later; // the people's hold would settle here, after the last
      expect(castPeople()).toBe(CAST.length);
      cast.length = 0;
      kit.applyGraphics(presetValues('low', DESKTOP), 1); // and back down
      void kit.compile();
      await slices(1);
      kit.draw(); // Low's direct route: a step at the frame's start
      await slices(2);
      expect(castPeople()).toBe(0);
      kit.dispose();
    });

    test("jtidy item 9b in a run's scene (e, f, g): on High from the build the people cast from the first frame; after a switch from Low to High, played on at once with them near, no frame lets a figure cast before the staged warm has drawn its body depth, and the frame after it has, it casts", async () => {
      const main = vi.spyOn(MainWarm.prototype, 'warm').mockReturnValue(false); // the main pass's: tests/render/gfx/finish
      const mainKinds = vi.spyOn(MainWarm.prototype, 'kinds').mockReturnValue([]);
      const real = ShadowWarm.prototype.warm;
      /** Every mesh a shadow warm draw has drawn as new, so far. */
      const warmed = new Set<THREE.Object3D>();
      const depth = vi.spyOn(ShadowWarm.prototype, 'warm').mockImplementation(function (this: ShadowWarm, ...a) {
        const [r] = a, render = r.render;
        r.render = function (this: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera) {
          scene.traverse((o) => void ((o as THREE.Mesh).isMesh && o.castShadow && !o.frustumCulled && warmed.add(o)));
          return render.call(this, scene, camera);
        };
        try {
          return real.apply(this, a);
        } finally {
          r.render = render;
        }
      });
      onTestFinished(() => {
        main.mockRestore();
        mainKinds.mockRestore();
        depth.mockRestore();
      });
      const eye = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 130);
      eye.position.set(0, CONFIG.PLAYER.eye, 0);
      eye.updateMatrixWorld(true);
      const near = (id: NpcPose['id'], x: number): NpcPose => ({ id, x, z: -5, yaw: 0, gait: 'still', speed: 0, activity: 'idle', place: 'campfire', onStage: true });
      const poses = [near('rook', 0), near('mara', 1)];
      const start = async (preset: 'low' | 'high') => {
        const { kit } = rig(presetValues(preset, DESKTOP));
        const people = new PeopleView();
        people.setKit(peopleKit());
        kit.scene.add(people, aWall());
        await kit.compile(); // the build's
        await new Promise((go) => setTimeout(go, 0));
        return { kit, people, rook: people.figure('rook')!.mesh, mara: people.figure('mara')!.mesh };
      };
      { // (g)
        const { kit, people, rook, mara } = await start('high');
        expect([warmed.has(rook), warmed.has(mara)]).toEqual([true, true]); // the build's warm
        people.update(poses, eye, 1 / 60, 'high'); // the first frame
        expect([rook.castShadow, mara.castShadow]).toEqual([true, true]);
        kit.draw();
        kit.dispose();
      }
      // (e, f)
      warmed.clear();
      const { kit, people, rook, mara } = await start('low');
      people.update(poses, eye, 1 / 60, 'low');
      kit.draw(); // the run's first frame, on Low
      expect(warmed.has(rook)).toBe(false);
      kit.applyGraphics(presetValues('high', DESKTOP), 1); // the switch up, then play at once
      void kit.compile();
      /** Each frame: whether rook cast in it, and whether the warm had drawn rook before it. */
      const frames: { casts: boolean; warm: boolean }[] = [];
      for (let i = 0; i < 12; i++) {
        const warm = warmed.has(rook);
        people.update(poses, eye, 1 / 60, 'high');
        frames.push({ casts: rook.castShadow, warm });
        kit.draw();
        await new Promise((go) => setTimeout(go, 0)); // an idle slice (idleSlice without requestIdleCallback)
      }
      expect(frames.some((f) => !f.warm)).toBe(true); // frames came before the warm's step for rook
      expect(frames.filter((f) => f.casts && !f.warm)).toEqual([]); // and in none did rook cast: no draw built its depth
      const first = frames.findIndex((f) => f.warm);
      expect(first).toBeGreaterThan(0);
      expect(frames[first].casts).toBe(true); // (f) the frame after the warm drew rook, rook casts
      expect(mara.castShadow).toBe(warmed.has(mara));
      kit.dispose();
    });

    test('a preset change reaches the trees\' detail', () => {
      const { kit } = rig(presetValues('high', DESKTOP));
      const tree = buildTree('pine', new Surfaces('high', null)), heard: string[] = [];
      const leaves = tree.getObjectByName('trees:pine:leaves') as THREE.InstancedMesh;
      const cards = leaves.geometry.index!.count / 6;
      kit.scene.add(tree, makeAware(new THREE.Group(), { graphics: (v) => heard.push(v.detail) }));
      const shown = (): number => leaves.geometry.drawRange.count / 6;
      expect(shown()).toBe(Math.round(LEAF_SHARE.far[0] * cards)); // High's detail on joining the scene
      for (const p of ['low', 'medium', 'high', 'low'] as const) {
        const { detail } = presetValues(p, DESKTOP);
        kit.applyGraphics(presetValues(p, DESKTOP), 1);
        expect(heard.at(-1)).toBe(detail);
        expect(shown()).toBe(Math.round(LEAF_SHARE[detail][0] * cards));
      }
      expect(heard).toEqual(['far', 'near', 'medium', 'far', 'near']);
      kit.dispose();
    });
  });
});
