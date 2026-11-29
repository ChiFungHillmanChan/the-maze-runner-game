import * as THREE from 'three';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Finish, SWAP_WAIT_MS } from '../../../src/render/gfx/finish';
import type { LightShare } from '../../../src/render/gfx/finishPasses';
import { finishPlan } from '../../../src/render/gfx/finishPlan';
import { MainWarm } from '../../../src/render/gfx/mainWarm';
import { presetValues, type GraphicsValues, type Preset } from '../../../src/render/gfx/settings';
import { STEP_ORDER, nextStep } from '../../../src/render/gfx/smooth';
import { fakeGl } from '../fakeGl';

// shadowswitch: turning the shadows on or off in play. three's own renderer on the fake GL (as tests/render/fakeThree's),
// so the programs are three's: chosen, keyed, linked and drawn as in the game. What a frame costs is read from the GL
// calls: a program linked (linkProgram), and a program drawn for the first time (its first useProgram: on Chrome's Metal
// backend its pipeline is built then), inside the frame's own scene draw or outside it.

const desk = { touch: false, shortSide: 1080 };
/** WebGLProgram.isReady's query (KHR_parallel_shader_compile), as three 0.187 sends it. */
const COMPLETION_STATUS_KHR = 0x91b1;

/** What the GL saw: links and first draws in the frame's scene draw (In) and outside it (Out); draws of a program still linking. */
interface Seen {
  linksIn: number;
  linksOut: number;
  firstIn: number;
  firstOut: number;
  /** useProgram of a program still linking: a draw that waits on its link (a stall, on a real driver). */
  waited: number;
}

/**
 * three's renderer on the fake GL. `float`: half-float targets (the passes route). `parallel`: KHR_parallel_shader_compile,
 * with a program linked while `slow` is set reporting itself linking (COMPLETION_STATUS_KHR false) until land().
 */
function onThree(opts: { float: boolean; parallel: boolean }) {
  const { gl, methods } = fakeGl(() => null, () => 0);
  methods.getContextAttributes = () => ({ alpha: false, antialias: false, depth: true, stencil: false, premultipliedAlpha: true });
  methods.getShaderPrecisionFormat = () => ({ precision: 23, rangeMin: 127, rangeMax: 127 });
  methods.getExtension = (name) => {
    if (name === 'EXT_color_buffer_float') return opts.float ? {} : null;
    if (name === 'KHR_parallel_shader_compile') return opts.parallel ? { COMPLETION_STATUS_KHR } : null;
    return null;
  };
  for (const make of ['createProgram', 'createShader', 'createBuffer', 'createVertexArray', 'createFramebuffer', 'createRenderbuffer']) methods[make] = () => ({});
  const seen: Seen = { linksIn: 0, linksOut: 0, firstIn: 0, firstOut: 0, waited: 0 };
  const io = { inFrame: false, slow: false, polls: 0 };
  const used = new Set<unknown>(), linking = new Set<unknown>();
  methods.linkProgram = (p) => {
    if (io.inFrame) seen.linksIn++;
    else seen.linksOut++;
    if (io.slow) linking.add(p);
    return undefined;
  };
  methods.useProgram = (p) => {
    if (p === null || p === undefined) return undefined;
    if (linking.has(p)) seen.waited++;
    if (!used.has(p)) {
      used.add(p);
      if (io.inFrame) seen.firstIn++;
      else seen.firstOut++;
    }
    return undefined;
  };
  methods.getProgramParameter = (p, name) => {
    if (name !== COMPLETION_STATUS_KHR) return undefined;
    io.polls++;
    return !linking.has(p);
  };
  const canvas = { addEventListener() {}, removeEventListener() {}, width: 300, height: 150, style: {} };
  const renderer = new THREE.WebGLRenderer({ canvas: canvas as unknown as HTMLCanvasElement, context: gl });
  renderer.debug.checkShaderErrors = false;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  return { renderer, seen, io, land: (): void => linking.clear(), linkingNow: (): number => linking.size };
}

/** The page's idle slices given by hand (requestIdleCallback stood in), each with `left` ms of it left, 50 unless said. */
function idleByHand() {
  const asked: IdleRequestCallback[] = [];
  vi.stubGlobal('requestIdleCallback', (cb: IdleRequestCallback) => asked.push(cb));
  return {
    asked: (): number => asked.length,
    idle: async (left: () => number = () => 50): Promise<void> => {
      asked.shift()?.({ didTimeout: false, timeRemaining: left });
      await new Promise((go) => setTimeout(go, 0));
    },
  };
}

/** Long enough for three's compileAsync and the Finish's waits (each polls every 10 ms) to have looked again. */
const polled = (): Promise<void> => new Promise((go) => setTimeout(go, 40));

let ends: (() => void)[] = [];
afterEach(() => {
  for (const end of ends) end();
  ends = [];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The rig's unlit materials: four programs, each of a key of its own. */
const UNLIT: THREE.MeshBasicMaterialParameters[] = [{}, { alphaTest: 0.5 }, { side: THREE.DoubleSide }, { transparent: true, side: THREE.DoubleSide }];

/**
 * A run on `preset` on three's renderer, as the scene kit draws it: the Finish bound with the run's sun as its caster
 * (createScene's bind), the sun casting and the shadow map on as applyGraphics sets them (`shadows`: the preset's own
 * unless said), the plan finishPlan's. Its scene: the sun, a sky light, a casting stone wall, `walls` more of their own
 * materials (each a main kind, all one program), lit ground and four unlit things of four programs (UNLIT: as the
 * sky, the mist and the veil are, one see-through and two-sided, so three draws it twice and looks it up at each), all
 * unculled. `frame(ms)` is a frame
 * `ms` after the last on the Finish's clock, each recording the switch the scene was drawn with; `set(on, plan?)` is a Shadows
 * change as applyGraphics makes it, then the plan's apply where given, then the scene kit's warmAfterChange; `compile()` is Game's compileAll after it.
 */
function run(preset: Preset, opts: { float: boolean; parallel?: boolean; walls?: number; shadows?: boolean; caster?: boolean }) {
  const three = onThree({ float: opts.float, parallel: opts.parallel ?? false });
  const r = three.renderer;
  const f = Finish.for(r);
  const clock = { now: 1000 };
  f.now = () => clock.now;
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight();
  scene.add(sun, sun.target, new THREE.HemisphereLight());
  const mesh = <T extends THREE.Material>(m: T, cast: boolean): THREE.Mesh => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(), m);
    o.castShadow = cast;
    o.receiveShadow = true;
    o.frustumCulled = false;
    scene.add(o);
    return o;
  };
  mesh(new THREE.MeshStandardMaterial(), true);
  for (let i = 0; i < (opts.walls ?? 0); i++) mesh(new THREE.MeshStandardMaterial(), true);
  mesh(new THREE.MeshLambertMaterial(), false);
  for (const p of UNLIT) mesh(new THREE.MeshBasicMaterial(p), false);
  const camera = new THREE.PerspectiveCamera();
  const light: LightShare = { night: 0, dim: 1, sun: 1 };
  const v = presetValues(preset, desk);
  /** Each frame's scene draw: the shadow switch and the sun's castShadow it drew with. */
  const frames: { shadows: boolean; cast: boolean }[] = [];
  /** scene.ts applyGraphics's shadows (the map freed when off), then the Finish's plan, then applyGraphicsNow's warm in play. */
  const set = (on: boolean, plan?: ReturnType<typeof finishPlan>): void => {
    r.shadowMap.enabled = on;
    sun.castShadow = on;
    if (sun.shadow.map !== null && !on) {
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
    if (plan) f.apply(plan);
    void f.warmAfterChange();
  };
  const frame = (ms = 16): { shadows: boolean; cast: boolean } => {
    clock.now += ms;
    f.draw(() => {
      frames.push({ shadows: r.shadowMap.enabled, cast: sun.castShadow });
      three.io.inFrame = true;
      try {
        r.render(scene, camera);
      } finally {
        three.io.inFrame = false;
      }
    });
    return frames[frames.length - 1];
  };
  const compile = (): void => void (f.compile(() => r.compileAsync(scene, camera)) as Promise<unknown>).catch(() => {});
  const on = opts.shadows ?? v.shadows !== 'off';
  r.shadowMap.enabled = on;
  sun.castShadow = on;
  if (opts.caster === false) f.bind(scene, camera, light);
  else f.bind(scene, camera, light, sun);
  ends.push(() => {
    three.land();
    f.unbind();
  });
  f.apply(finishPlan(v, v, opts.float));
  f.setSize(64, 64);
  /** The run's build: its compile, the build's warms at the end of its task, then two frames of play. */
  const build = async (): Promise<void> => {
    await f.compile(() => r.compileAsync(scene, camera));
    await new Promise((go) => setTimeout(go, 0));
    frame();
    frame();
  };
  return { ...three, r, f, clock, scene, sun, camera, light, v, frames, set, frame, compile, build };
}

/** MainWarm's warm draws in play of one kind (a step), counted, the real draw run. */
function mainSteps(): { count: () => number } {
  const real = MainWarm.prototype.warm;
  let n = 0;
  vi.spyOn(MainWarm.prototype, 'warm').mockImplementation(function (this: MainWarm, ...a) {
    const drew = real.apply(this, a);
    if (drew && a[4] !== undefined) n++;
    return drew;
  });
  return { count: () => n };
}

describe('shadowswitch: the cause, on three\'s own renderer', () => {
  test("with no caster bound (scene.ts before its bind passes the sun), Shadows Off in play: the compile that follows links each program anew, and the very next frame's scene draw is their first draw (W-LK: 0 linked in the draw, 55 outside; the stall in view.draw)", async () => {
    const g = run('medium', { float: true, caster: false });
    await g.build();
    const before = { ...g.seen };
    g.set(false);
    g.compile(); // Game's compileAll, at the next frame drawn: keepQuality hears the toggle first
    expect(g.seen.linksOut).toBeGreaterThan(before.linksOut); // every new program linked by the compile
    expect(g.frame().shadows).toBe(false); // drawn with the new switch at once
    expect(g.seen.linksIn).toBe(0);
    expect(g.seen.firstIn).toBeGreaterThan(before.firstIn); // and the frame is their first draw
  });
});

describe('shadowswitch: a shadows change in play waits for its warm, as a target swap does', () => {
  test("Medium, Shadows Off with the paused menu up: the renderer and the sun hold the new switch at once (the menu shows it), while each held redraw draws the old; the new one's kinds warm in idle slices, and the swap comes in one, never a frame: no frame's scene draw links a program or draws one for the first time; the sun's map, which the held frames made again, is freed with it", async () => {
    const hand = idleByHand();
    const g = run('medium', { float: true, walls: 6 }); // 9 main kinds: 3 slices at 4 a slice
    await g.build();
    g.frame(16);
    g.frame(250); // the menu up: its held view redrawn every 250 ms
    const before = { ...g.seen };
    g.set(false);
    expect([g.r.shadowMap.enabled, g.sun.castShadow]).toEqual([false, false]); // as asked, at once
    g.compile();
    expect(g.frame(250)).toEqual({ shadows: true, cast: true }); // the held redraw draws the old switch
    expect([g.r.shadowMap.enabled, g.sun.castShadow]).toEqual([false, false]); // put back as asked after it
    let held = 1;
    for (let i = 0; i < 20 && g.frames[g.frames.length - 1].shadows; i++) {
      await polled();
      await hand.idle();
      if (g.frame(250).shadows) held++;
    }
    expect(held).toBe(3); // the held redraw after the change, then one after each slice but the last
    expect(g.frames[g.frames.length - 1]).toEqual({ shadows: false, cast: false });
    for (let i = 0; i < 3; i++) expect(g.frame(16).shadows).toBe(false); // Resume: the new switch from now on
    expect([g.seen.linksIn, g.seen.firstIn]).toEqual([before.linksIn, before.firstIn]);
    expect(g.sun.shadow.map).toBeNull();
  });

  test('a re-apply of the same values while it waits (keep-smooth\'s scale step: scaleAlone, no warm asked) keeps it waiting', async () => {
    const hand = idleByHand();
    const g = run('medium', { float: true });
    await g.build();
    g.set(false);
    expect(g.frame().shadows).toBe(true);
    g.r.shadowMap.enabled = false; // applyGraphics again, the same values at another render scale
    g.sun.castShadow = false;
    expect(g.frame().shadows).toBe(true);
    expect(hand.asked()).toBe(1);
  });

  test('a change back before the swap ends the wait: the frames draw on as they drew, and nothing more is warmed', async () => {
    const hand = idleByHand();
    const steps = mainSteps();
    const g = run('medium', { float: true });
    await g.build();
    const before = { ...g.seen };
    g.set(false);
    expect(g.frame().shadows).toBe(true);
    g.set(true);
    const warmed = steps.count();
    for (let i = 0; i < 4; i++) {
      await polled();
      await hand.idle();
      expect(g.frame().shadows).toBe(true);
    }
    expect(steps.count()).toBe(warmed);
    expect([g.seen.linksIn, g.seen.firstIn]).toEqual([before.linksIn, before.firstIn]);
  });

  test('Shadows On mid-run (a run built with them off): the frames draw no shadow pass till the swap; the depth kinds and then the main kinds warm under the switch on, so no frame after it links or first-draws the shadow pass\'s programs or the lit ones', async () => {
    const hand = idleByHand();
    const g = run('medium', { float: true, shadows: false });
    await g.build();
    const before = { ...g.seen };
    g.set(true);
    g.compile();
    expect(g.frame()).toEqual({ shadows: false, cast: false });
    for (let i = 0; i < 20 && !g.frames[g.frames.length - 1].shadows; i++) {
      await polled();
      await hand.idle();
      g.frame();
    }
    expect(g.frames[g.frames.length - 1]).toEqual({ shadows: true, cast: true });
    expect(g.sun.shadow.map).not.toBeNull(); // made in the shadow pass's warm draw
    g.frame();
    expect([g.seen.linksIn, g.seen.firstIn]).toEqual([before.linksIn, before.firstIn]);
  });

  test('Low (the direct route, shadows low), Shadows Off in play: a kind at each frame\'s start under the new switch, the frame\'s own draw under the old; the swap in an idle slice; no frame\'s scene draw links or first-draws a program', async () => {
    const hand = idleByHand();
    const steps = mainSteps();
    const g = run('low', { float: false });
    expect(g.f.plan.route).toBe('direct');
    await g.build();
    const before = { ...g.seen };
    g.set(false);
    g.compile();
    await polled();
    /** Each frame: the main kinds warmed at its start, and the switch its scene was drawn with. */
    const log: { stepped: number; shadows: boolean }[] = [];
    for (let i = 0; i < 20 && (log.length === 0 || log[log.length - 1].shadows); i++) {
      const was = steps.count();
      const { shadows } = g.frame();
      log.push({ stepped: steps.count() - was, shadows });
      await polled();
      await hand.idle();
    }
    const last = log.map((e) => e.stepped > 0).lastIndexOf(true);
    expect(log.filter((e) => e.stepped > 1)).toEqual([]); // a kind a frame
    expect(log[last].shadows).toBe(true); // the frame whose start warmed the last kind still draws the old switch
    expect(log.slice(last + 1).map((e) => e.shadows)).toEqual([false]); // the swap came in the slice after it
    expect([g.seen.linksIn, g.seen.firstIn]).toEqual([before.linksIn, before.firstIn]);
  });

  test('a change no warm was asked for (applyGraphics by itself) is found at the next frame\'s start, and waits all the same', async () => {
    const hand = idleByHand();
    const g = run('medium', { float: true });
    await g.build();
    const before = { ...g.seen };
    g.r.shadowMap.enabled = false;
    g.sun.castShadow = false;
    expect(g.frame().shadows).toBe(true);
    for (let i = 0; i < 20 && g.frames[g.frames.length - 1].shadows; i++) {
      await polled();
      await hand.idle();
      g.frame();
    }
    expect(g.frames[g.frames.length - 1].shadows).toBe(false);
    expect([g.seen.linksIn, g.seen.firstIn]).toEqual([before.linksIn, before.firstIn]);
  });

  test('the round trip, Off then back On, each swap done with the menu up and Resumed after: no frame\'s scene draw links a program or draws one for the first time, the unlit ones too (three looks an unlit material up for no lights change), with and without parallel links', async () => {
    for (const parallel of [false, true]) {
      const hand = idleByHand();
      const g = run('medium', { float: true, parallel });
      await g.build();
      g.frame(16);
      g.frame(250);
      const before = { ...g.seen };
      for (const on of [false, true]) {
        g.set(on);
        g.compile();
        for (let i = 0; i < 20 && g.frame(250).shadows !== on; i++) {
          await polled();
          await hand.idle();
        }
        expect(g.frames[g.frames.length - 1].shadows, `parallel ${parallel}, ${on ? 'on' : 'off'}`).toBe(on);
        for (let i = 0; i < 3; i++) g.frame(16); // Resume
        expect([g.seen.linksIn, g.seen.firstIn, g.seen.waited], `parallel ${parallel}, ${on ? 'on' : 'off'}`).toEqual([before.linksIn, before.firstIn, 0]);
        g.frame(250); // the menu up again
      }
      for (const end of ends) end();
      ends = [];
    }
  });

  test('a whole-scene compile in play after the swap (the people\'s kit landing late, keep-smooth\'s Glow step rerouting): the frame after it draws no program for the first time, the unlit ones too, with and without parallel links', async () => {
    for (const parallel of [false, true]) {
      const hand = idleByHand();
      const g = run('medium', { float: true, parallel });
      await g.build();
      g.frame(16);
      g.frame(250);
      g.set(false);
      g.compile();
      for (let i = 0; i < 20 && g.frame(250).shadows; i++) {
        await polled();
        await hand.idle();
      }
      expect(g.frames[g.frames.length - 1].shadows, `parallel ${parallel}`).toBe(false);
      for (let i = 0; i < 3; i++) g.frame(16); // Resume
      const before = { ...g.seen };
      g.compile(); // Game's compileAll, in the frame's own rAF task
      g.frame(16);
      expect([g.seen.linksIn, g.seen.firstIn, g.seen.waited], `parallel ${parallel}`).toEqual([before.linksIn, before.firstIn, 0]);
      for (const end of ends) end();
      ends = [];
    }
  });

  test('in play, a kind a slice: a step that looks an unlit draw up under the switch asked points no other draw at another program: an unlit child of its own program keeps the frames\' till its own step, so no frame between first-draws it', async () => {
    for (const parallel of [false, true]) {
      const hand = idleByHand();
      const g = run('medium', { float: true, parallel });
      const parent = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ color: 0x808080 }));
      const child = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ side: THREE.BackSide }));
      parent.frustumCulled = child.frustumCulled = false;
      parent.add(child);
      g.scene.add(parent);
      await g.build();
      g.frame(16);
      const before = { ...g.seen };
      g.set(false);
      g.compile();
      g.frame(16);
      await polled();
      for (let i = 0; i < 40 && g.frames[g.frames.length - 1].shadows; i++) {
        g.clock.now += 4; // a slice just after a frame of play
        await hand.idle();
        g.frame(16);
        await polled();
      }
      expect(g.frames[g.frames.length - 1].shadows, `parallel ${parallel}`).toBe(false);
      expect([g.seen.linksIn, g.seen.firstIn, g.seen.waited], `parallel ${parallel}`).toEqual([before.linksIn, before.firstIn, 0]);
      for (const end of ends) end();
      ends = [];
    }
  });

  test('a route change with it (Medium to Low with Custom Shadows Off: the passes to the direct): the frames draw on into the scene target with the shadows on while the canvas kinds warm under them off, a kind at each frame\'s start; both swap together in a slice; no frame\'s scene draw links or first-draws a program', async () => {
    for (const parallel of [false, true]) {
      const hand = idleByHand();
      const g = run('medium', { float: true, parallel });
      await g.build();
      const target = g.f.sceneTarget;
      expect(target).not.toBeNull();
      const before = { ...g.seen };
      const off = { ...presetValues('low', desk), shadows: 'off' as const };
      g.set(false, finishPlan(off, off, true));
      g.compile();
      await polled();
      const log: { into: THREE.WebGLRenderTarget | null; shadows: boolean }[] = [];
      for (let i = 0; i < 20 && (log.length === 0 || log[log.length - 1].shadows); i++) {
        const { shadows } = g.frame();
        log.push({ into: g.f.sceneTarget, shadows });
        await polled();
        await hand.idle();
      }
      expect(log.length, `parallel ${parallel}`).toBeGreaterThan(2);
      expect(log.slice(0, -1), `parallel ${parallel}`).toEqual(log.slice(0, -1).map(() => ({ into: target, shadows: true })));
      expect(log[log.length - 1], `parallel ${parallel}`).toEqual({ into: null, shadows: false });
      expect([g.seen.linksIn, g.seen.firstIn, g.seen.waited], `parallel ${parallel}`).toEqual([before.linksIn, before.firstIn, 0]);
      for (const end of ends) end();
      ends = [];
    }
  });

  test('ruling 4 holds for it: in play, one main kind an idle slice; with the menu up (no frame for 200 ms or more), up to 4', async () => {
    for (const menu of [false, true]) {
      const hand = idleByHand();
      const steps = mainSteps();
      const g = run('medium', { float: true, walls: 6 }); // 9 main kinds
      await g.build();
      g.frame(16);
      g.set(false);
      g.compile();
      g.frame(menu ? 250 : 16);
      await polled();
      const per: number[] = [];
      let held = 0;
      for (let i = 0; i < 12 && hand.asked() > 0; i++) {
        if (!menu) g.clock.now += 4; // a slice just after a frame of play
        const was = steps.count();
        await hand.idle();
        per.push(steps.count() - was);
        if (!menu && hand.asked() > 0 && g.frame(16).shadows) held++;
      }
      expect(Math.max(...per), `menu ${menu}`).toBe(menu ? 4 : 1);
      if (!menu) expect(held).toBe(per.length - 1); // every frame of play between the slices draws the old switch
      expect(g.frame(menu ? 250 : 16).shadows, `menu ${menu}`).toBe(false);
      for (const end of ends) end();
      ends = [];
      vi.restoreAllMocks();
    }
  });
});

describe('shadowswitch: with parallel links (KHR_parallel_shader_compile), the new switch\'s programs are linked at the change, off the page\'s thread', () => {
  test('the change itself links them, before any frame or slice; no main kind is drawn while any is still linking (a draw would wait on it); once they land, the kinds warm and the swap comes; no warm step and no frame links, and nothing draws a program still linking', async () => {
    const hand = idleByHand();
    const steps = mainSteps();
    const g = run('medium', { float: true, parallel: true });
    await g.build();
    g.io.slow = true; // the driver takes its time from now on
    const before = { ...g.seen };
    g.set(false);
    const linked = g.seen.linksOut;
    expect(linked).toBeGreaterThan(before.linksOut); // at the change
    g.compile();
    for (let i = 0; i < 4; i++) {
      await polled();
      await hand.idle(() => 50);
      expect(g.frame(250).shadows).toBe(true);
    }
    expect(steps.count()).toBe(0); // parked while they link
    g.land();
    for (let i = 0; i < 20 && g.frames[g.frames.length - 1].shadows; i++) {
      await polled();
      await hand.idle();
      g.frame(250);
    }
    expect(g.frames[g.frames.length - 1].shadows).toBe(false);
    expect(steps.count()).toBeGreaterThan(0);
    expect(g.seen.linksOut).toBe(linked); // none in a warm step
    expect([g.seen.linksIn, g.seen.firstIn, g.seen.waited]).toEqual([before.linksIn, before.firstIn, 0]);
  });

  test('ruling 2: a wait whose programs never land still swaps, at the start of the first frame after SWAP_WAIT_MS of play; that frame draws the new switch', async () => {
    idleByHand();
    const g = run('medium', { float: true, parallel: true });
    await g.build();
    g.io.slow = true;
    g.set(false);
    let n = 0;
    while (g.frame(20).shadows && n < 400) n++;
    expect(n + 1).toBe(SWAP_WAIT_MS / 20 + 1);
  });

  test("ruling 2 after a change back: the wait the change back ended counts for nothing, so the next change waits SWAP_WAIT_MS of play anew", async () => {
    idleByHand();
    const g = run('medium', { float: true, parallel: true });
    await g.build();
    g.io.slow = true;
    g.set(false);
    for (let i = 0; i < 150; i++) g.frame(20); // 3 s of play
    g.set(true);
    for (let i = 0; i < 25; i++) expect(g.frame(20).shadows).toBe(true);
    g.set(false);
    let n = 0;
    while (g.frame(20).shadows && n < 400) n++;
    expect(n + 1).toBe(SWAP_WAIT_MS / 20 + 1);
  });

  test("the Finish's wait for the programs stops once its run is over: no poll after unbind", async () => {
    idleByHand();
    const g = run('medium', { float: true, parallel: true });
    await g.build();
    g.io.slow = true;
    const was = g.io.polls;
    g.set(false); // no compileAsync after it: what polls is the Finish's wait alone
    await polled();
    expect(g.io.polls).toBeGreaterThan(was);
    g.f.unbind();
    await polled();
    const polls = g.io.polls;
    await polled();
    expect(g.io.polls).toBe(polls);
  });
});

describe('shadowswitch: what else meets the wait', () => {
  test('a lend while it waits swaps at once (as a route swap does), and the graphics test finds the new switch; after restore the frames draw it, and the run\'s caster comes back with it: a change after holds again', async () => {
    idleByHand();
    const g = run('medium', { float: true });
    await g.build();
    g.set(false);
    expect(g.frame().shadows).toBe(true);
    const held = g.f.lend(new THREE.Scene(), new THREE.PerspectiveCamera(), g.light);
    expect(held.shadows).toBe(false);
    g.f.restore(held);
    expect(g.frame().shadows).toBe(false);
    g.set(true);
    expect(g.frame().shadows).toBe(false);
  });

  test('a run that ends while it waits takes nothing on: its sun\'s map, made again by the held frames, is freed, and the next run, bound with its own sun, draws as asked', async () => {
    idleByHand();
    const g = run('medium', { float: true });
    await g.build();
    g.set(false);
    expect(g.frame().shadows).toBe(true);
    expect(g.sun.shadow.map).not.toBeNull();
    g.f.unbind();
    expect(g.sun.shadow.map).toBeNull();
    const scene = new THREE.Scene(), sun = new THREE.DirectionalLight(), seen: boolean[] = [];
    scene.add(sun);
    g.f.bind(scene, g.camera, g.light, sun);
    g.f.draw(() => void seen.push(g.r.shadowMap.enabled));
    expect(seen).toEqual([false]);
  });

  test('a restored context while it waits takes the new switch at once: every program went with the context', async () => {
    idleByHand();
    const g = run('medium', { float: true });
    await g.build();
    g.set(false);
    expect(g.frame().shadows).toBe(true);
    g.f.contextRestored();
    expect(g.frame().shadows).toBe(false);
  });

  test("keep-smooth's steps are unaffected: from Ultra, High and Medium (Low has none to take) each step it takes (nextStep, till none is left: the shadows stop at low) and its undo applies at once, the shadows on throughout, nothing held", async () => {
    for (const preset of ['ultra', 'high', 'medium'] as const) {
      idleByHand();
      const g = run(preset, { float: true });
      await g.build();
      const all = new Set(STEP_ORDER);
      let v: GraphicsValues = g.v;
      let steps = 0;
      for (let s = nextStep(v, new Set(), all); s !== null; s = nextStep(v, new Set(), all)) {
        const down = { ...v, [s.key]: s.to } as GraphicsValues;
        for (const values of [down, v, down]) { // the step, its undo, the step again
          g.r.shadowMap.enabled = g.sun.castShadow = values.shadows !== 'off'; // applyGraphics's switch
          g.f.apply(finishPlan(values, g.v, true));
          void g.f.warmAfterChange();
          expect(g.frame(), `${preset} ${s.key}`).toEqual({ shadows: true, cast: true });
        }
        v = down;
        steps++;
      }
      expect(steps, preset).toBeGreaterThan(2);
      for (const end of ends) end();
      ends = [];
    }
  });
});

describe('heldbatch: with the paused menu up, a held redraw on the direct route warms a batch of canvas kinds', () => {
  /**
   * `g`'s held redraws (250 ms apart on the Finish's clock, no word of play: a held view never asks the frame-rate limit),
   * each then its idle slice, until `done()`: the main kinds each redraw's start warmed (`per`), and the scene target
   * drawn after each (`targets`).
   */
  async function heldTill(g: ReturnType<typeof run>, hand: ReturnType<typeof idleByHand>, steps: { count: () => number }, done: () => boolean) {
    const per: number[] = [], targets: (THREE.WebGLRenderTarget | null)[] = [];
    for (let i = 0; i < 20 && !done(); i++) {
      const was = steps.count();
      g.frame(250);
      per.push(steps.count() - was);
      targets.push(g.f.sceneTarget);
      await polled();
      await hand.idle();
    }
    expect(done()).toBe(true);
    return { per, targets };
  }

  test("High to Low on three's own renderer (26 canvas kinds): a held redraw's start warms 16, then the rest; the frames draw on into the scene target till the swap, in a slice; no frame's scene draw links a program or draws one for the first time, held or after Resume, with and without parallel links", async () => {
    for (const parallel of [false, true]) {
      const hand = idleByHand();
      const steps = mainSteps();
      const g = run('high', { float: true, parallel, walls: 20 });
      await g.build();
      const target = g.f.sceneTarget;
      expect(target).not.toBeNull();
      g.frame(16);
      g.frame(250); // the menu up
      const before = { ...g.seen };
      const low = presetValues('low', desk);
      expect(low.shadows).not.toBe('off'); // a desk's Low: no shadow switch with it
      g.set(true, finishPlan(low, low, true));
      g.compile();
      await polled();
      const { per, targets } = await heldTill(g, hand, steps, () => g.f.sceneTarget === null);
      expect(per, `parallel ${parallel}`).toEqual([16, 10]);
      expect(targets, `parallel ${parallel}`).toEqual([target, target]); // drawn on into the target: the swap in the slice after
      g.frame(250); // the menu's next redraw: direct
      for (let i = 0; i < 3; i++) g.frame(16); // Resume
      expect([g.seen.linksIn, g.seen.firstIn, g.seen.waited], `parallel ${parallel}`).toEqual([before.linksIn, before.firstIn, 0]);
      for (const end of ends) end();
      ends = [];
      vi.restoreAllMocks();
    }
  });

  test("Low (the direct route), Shadows Off with the paused menu up: a held redraw's start warms a batch under the new switch, each unlit draw looked up under it, the frame's own draw under the old; the swap in a slice; no frame's scene draw links or first-draws a program, the unlit ones too, held or after Resume", async () => {
    for (const parallel of [false, true]) {
      const hand = idleByHand();
      const steps = mainSteps();
      const g = run('low', { float: false, parallel, walls: 20 });
      expect(g.f.plan.route).toBe('direct');
      await g.build();
      g.frame(16);
      g.frame(250); // the menu up
      const before = { ...g.seen };
      g.set(false);
      g.compile();
      await polled();
      const { per } = await heldTill(g, hand, steps, () => !g.frames[g.frames.length - 1].shadows);
      expect(per, `parallel ${parallel}`).toEqual([16, 10, 0]); // the last: the first redraw after the swap, the new switch
      g.frame(250);
      for (let i = 0; i < 3; i++) expect(g.frame(16).shadows).toBe(false); // Resume
      expect([g.seen.linksIn, g.seen.firstIn, g.seen.waited], `parallel ${parallel}`).toEqual([before.linksIn, before.firstIn, 0]);
      for (const end of ends) end();
      ends = [];
      vi.restoreAllMocks();
    }
  });
});
