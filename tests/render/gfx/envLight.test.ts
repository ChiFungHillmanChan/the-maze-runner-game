import * as THREE from 'three';
import { expect, test, vi } from 'vitest';
import { CONFIG } from '../../../src/config';
import type { Phase, TimePoint } from '../../../src/core/clock';
import { BAKE_WAIT_SLICES, EnvLight, envFixed, pmremBaker, warmEnv, type EnvBaker, type EnvReport } from '../../../src/render/gfx/envLight';
import { denyFloatTargets } from '../../../src/render/gfx/finish';
import {
  ENV_HEMI, ENV_JUMP, ENV_MIN_GAP_MS, HELD_DAY, HELD_NIGHT, envKey, envMoved, heldIntensity, heldMap, type EnvKey, type EnvMode,
} from '../../../src/render/gfx/envPolicy';
import { SkyDome } from '../../../src/render/gfx/skyDome';
import { skyLight } from '../../../src/render/gfx/skyLight';
import { skyAt, type Sky } from '../../../src/render/sky';

/** skyLight and envKey, counted (R5-13): each still the real one. */
const counts = vi.hoisted(() => ({ skyLight: 0, envKey: 0 }));
vi.mock('../../../src/render/gfx/skyLight', async (orig) => {
  const real = await orig<typeof import('../../../src/render/gfx/skyLight')>();
  return { ...real, skyLight: (sky: Sky) => (counts.skyLight++, real.skyLight(sky)) };
});
vi.mock('../../../src/render/gfx/envPolicy', async (orig) => {
  const real = await orig<typeof import('../../../src/render/gfx/envPolicy')>();
  return { ...real, envKey: (sky: Sky, out: EnvKey) => (counts.envKey++, real.envKey(sky, out)) };
});

/**
 * three's PMREMGenerator, as pmremBaker drives it: Node has no WebGL, so each one made is recorded, and fromScene draws
 * as three's does, each draw a renderer.render and a frame: the scene's six cube faces into its source target
 * (CubeCamera.update), then its box mesh's six levels into the map, the GGX filter for the sharp four and the
 * integration for the rough two (_applyPMREM), the target in use put back after. It hands back a target that counts its
 * disposes. While `real` is set, each one made is three's own instead (for what a bake changes and puts back), still
 * recorded, with each map it allocates and how often that map was disposed (`allocated`).
 */
const pmrem = vi.hoisted(() => ({
  made: [] as { renderer: unknown; scenes: unknown[]; gen: unknown }[], targets: [] as { disposed: number }[],
  real: false, allocated: [] as { target: unknown; disposed: number }[],
}));
vi.mock('three', async (orig) => {
  const real = await orig<typeof import('three')>();
  type Drawing = {
    render?: (s: unknown, c: unknown) => void; info: { render: { frame: number } };
    getRenderTarget?: () => unknown; setRenderTarget?: (t: unknown) => void;
  };
  class PMREMGenerator {
    private readonly record: { renderer: unknown; scenes: unknown[]; gen: unknown };
    readonly source = new real.WebGLRenderTarget(1, 1, { type: real.HalfFloatType, depthBuffer: true });
    readonly ggx = new real.ShaderMaterial();
    readonly integration = new real.ShaderMaterial();
    readonly box = new real.Mesh(new real.BoxGeometry(), this.ggx);
    readonly camera = new real.PerspectiveCamera();
    constructor(private readonly renderer: { info: { render: { frame: number } } }) {
      this.record = { renderer, scenes: [], gen: this };
      pmrem.made.push(this.record);
      if (!pmrem.real) return;
      type Own = {
        fromScene(scene: unknown, ...rest: unknown[]): unknown;
        _allocateTarget(): { addEventListener(type: 'dispose', on: () => void): void };
      };
      const own = new real.PMREMGenerator(renderer as never) as unknown as Own, record = this.record;
      const fromScene = own.fromScene.bind(own), allocate = own._allocateTarget.bind(own);
      own.fromScene = (scene, ...rest) => (record.scenes.push(scene), fromScene(scene, ...rest));
      own._allocateTarget = () => {
        const target = allocate(), one = { target, disposed: 0 };
        target.addEventListener('dispose', () => void one.disposed++);
        pmrem.allocated.push(one);
        return target;
      };
      record.gen = own;
      return own as unknown as PMREMGenerator;
    }
    fromScene(scene: unknown, sigma: number, near: number, far: number) {
      expect([sigma, near, far]).toEqual([0, 0.1, 1000]);
      this.record.scenes.push(scene);
      const r = this.renderer as unknown as Drawing;
      const map = new real.WebGLRenderTarget(1, 1, { type: real.HalfFloatType, depthBuffer: false });
      const before = r.getRenderTarget?.() ?? null;
      const draw = (o: unknown): void => (r.render ? r.render(o, this.camera) : void r.info.render.frame++);
      r.setRenderTarget?.(this.source);
      for (let face = 0; face < 6; face++) draw(scene);
      r.setRenderTarget?.(map);
      for (let lod = 0; lod < 6; lod++) {
        this.box.material = lod < 4 ? this.ggx : this.integration;
        draw(this.box);
      }
      r.setRenderTarget?.(before);
      const target = { texture: new real.Texture(), disposed: 0, dispose() { this.disposed++; } };
      pmrem.targets.push(target);
      return target;
    }
  }
  return { ...real, PMREMGenerator };
});

/**
 * The least renderer pmremBaker runs on: its frame count, its 1 x 1 reads, whether it can draw into half-float targets,
 * the target in use, its draws (render, each a frame, as three's: what, with which material, into which target) and its
 * compiles (compileAsync: what, into which target), which settle when told (`compiled()`). Its context can be lost
 * (`lose()`) and come back (`restore()`): lost, it draws nothing, as three's render, and a compile throws, as three's
 * (it has no guard for one: createShader gives null, and shaderSource(null) throws).
 */
function fakeRenderer(float = true) {
  type Drawn = { what: unknown; material: unknown; into: unknown };
  const reads: unknown[][] = [], draws: Drawn[] = [], compiles: Drawn[] = [];
  let settle: () => void = () => {};
  let ready = new Promise<void>((done) => (settle = done));
  let target: unknown = null, lost = false;
  const seen = (what: unknown): Drawn => ({ what, material: (what as Partial<THREE.Mesh>).material, into: target });
  const renderer = {
    info: { render: { frame: 40 } },
    readRenderTargetPixels: (...args: unknown[]) => void reads.push(args),
    extensions: { has: (name: string) => float && name === 'EXT_color_buffer_float' },
    getContext: () => ({ isContextLost: () => lost }),
    getRenderTarget: () => target,
    setRenderTarget: (t: unknown) => void (target = t),
    render(what: unknown) {
      if (lost) return;
      draws.push(seen(what));
      this.info.render.frame++;
    },
    compileAsync: (what: unknown) => {
      if (lost) throw new TypeError(SHADER_SOURCE_NULL);
      compiles.push(seen(what));
      return ready;
    },
  };
  return {
    renderer: renderer as unknown as THREE.WebGLRenderer, reads, info: renderer.info, draws, compiles,
    compiled: () => settle(),
    /** Compiles that never settle (a lost context). */
    never: () => void (ready = new Promise<void>(() => {})),
    lose: () => void (lost = true),
    restore: () => void (lost = false),
  };
}

/** What three's compile throws on a context lost before it: Chrome's, for shaderSource(null). */
const SHADER_SOURCE_NULL = "Failed to execute 'shaderSource' on 'WebGL2RenderingContext': parameter 1 is not of type 'WebGLShader'.";

/**
 * A renderer three's own PMREMGenerator runs on (pmrem.real): what a bake changes and puts back (the target in use, with
 * its cube face and level; the four clears; XR, on here so its being put back shows), the clear colour, and its draws,
 * each with what it found: the target's, face and level, whether that target's mipmaps update after it, the clears, and
 * the scene's background. Its compiles throw (as three's on a context lost just then) while `fail(n)` has n left.
 */
function threeRenderer() {
  type Drawn = {
    what: unknown; material: unknown; into: THREE.WebGLRenderTarget | null; face: number; level: number;
    mips: boolean | undefined; clears: boolean[]; background: unknown;
  };
  const draws: Drawn[] = [];
  let into: THREE.WebGLRenderTarget | null = null, face = 0, level = 0, failing = 0;
  const renderer = {
    info: { render: { frame: 40 } },
    extensions: { has: (name: string) => name === 'EXT_color_buffer_float' },
    coordinateSystem: THREE.WebGLCoordinateSystem,
    xr: { enabled: true },
    autoClear: false, autoClearColor: false, autoClearDepth: true, autoClearStencil: false,
    getClearColor: (c: THREE.Color) => c.setRGB(0.25, 0.5, 0.75),
    getContext: () => ({ isContextLost: () => false }),
    getRenderTarget: () => into,
    getActiveCubeFace: () => face,
    getActiveMipmapLevel: () => level,
    setRenderTarget(t: THREE.WebGLRenderTarget | null, f = 0, l = 0) {
      into = t;
      face = f;
      level = l;
    },
    render(what: THREE.Object3D) {
      draws.push({
        what, material: (what as Partial<THREE.Mesh>).material, into, face, level, mips: into?.texture.mipmapsAutoUpdate,
        clears: this.clears(), background: (what as Partial<THREE.Scene>).background,
      });
      this.info.render.frame++;
    },
    clears(): boolean[] {
      return [this.autoClear, this.autoClearColor, this.autoClearDepth, this.autoClearStencil];
    },
    compileAsync: () => {
      if (failing > 0) {
        failing--;
        throw new TypeError(SHADER_SOURCE_NULL);
      }
      return Promise.resolve();
    },
  };
  return {
    renderer: renderer as unknown as THREE.WebGLRenderer, draws,
    fail: (n: number) => void (failing = n),
    /** What a bake puts back: the target in use, its face and level, the clears, XR. */
    state: () => ({ into, face, level, clears: renderer.clears(), xr: renderer.xr.enabled }),
  };
}

/** Three's own generator's parts, as a bake uses them. */
type OwnGenerator = {
  _sourceTarget: THREE.WebGLCubeRenderTarget; _boxMesh: THREE.Mesh; _ggxMaterial: THREE.Material; _integrationMaterial: THREE.Material;
};

/**
 * A bake's draws on three's own generator, each by what it is to that bake (the scene, or the generator's box; its
 * filter; its source target or the map it made) with the state it found, so two bakes on two generators compare.
 */
const asBaked = (gen: OwnGenerator, map: unknown, draws: ReturnType<typeof threeRenderer>['draws']): unknown[][] => draws.map((d) => [
  d.what === gen._boxMesh ? 'box' : (d.what as Partial<THREE.Scene>).isScene ? 'scene' : d.what,
  d.material === gen._ggxMaterial ? 'ggx' : d.material === gen._integrationMaterial ? 'integration' : d.material,
  d.into === gen._sourceTarget ? 'source' : d.into === map ? 'map' : d.into,
  d.face, d.level, d.mips, d.clears, d.background instanceof THREE.Color ? d.background.getHexString() : d.background,
]);

/** Lets the compiles' settling reach warmEnv. */
const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

test('pmremBaker: one PMREMGenerator per renderer for the session; a bake is no frame; the timing warms with one bake, read, then takes the median of three, each read, all freed (R5-9)', () => {
  const a = fakeRenderer(), b = fakeRenderer();
  const made = pmrem.made.length;
  const bakerA = pmremBaker(a.renderer), envScene = new THREE.Scene();
  pmremBaker(a.renderer);
  pmremBaker(b.renderer);
  expect(pmrem.made.slice(made).map((m) => m.renderer)).toEqual([a.renderer, b.renderer]);
  const map = bakerA.bake(envScene) as unknown as { texture: THREE.Texture; disposed: number };
  expect(pmrem.made[made].scenes).toEqual([envScene]);
  expect(a.info.render.frame).toBe(40); // its six draws are not frames
  expect(map.texture).toBeInstanceOf(THREE.Texture);
  const targets = pmrem.targets.length;
  // The clock: the three timed bakes take 10, 3 and 7 ms; their median is 7.
  const clock = [0, 10, 10, 13, 13, 20];
  const now = vi.spyOn(performance, 'now').mockImplementation(() => clock.shift() ?? 99);
  const ms = bakerA.timeBake(envScene);
  now.mockRestore();
  expect(ms).toBe(7);
  expect(clock).toEqual([]); // the clock ran round the timed bakes only
  // The warm bake (its read waits out every bake before it, the build's two), then the three timed ones, each read.
  const own = pmrem.targets.slice(targets);
  expect(own).toHaveLength(4);
  expect(a.reads.map((r) => r[0])).toEqual(own);
  for (const [, x, y, w, h, buffer, face] of a.reads) {
    expect([x, y, w, h, face]).toEqual([0, 0, 1, 1, 0]);
    expect(buffer).toBeInstanceOf(Uint16Array); // the map is half-float
  }
  expect(own.map((t) => t.disposed)).toEqual([1, 1, 1, 1]);
  expect(map.disposed).toBe(0); // the caller's map is not touched
  expect(a.info.render.frame).toBe(40);
});

test('warmEnv: its first part one bake of the day sky that draws nothing, its map freed; nothing once the renderer has baked', () => {
  const fresh = fakeRenderer();
  const targets = pmrem.targets.length;
  warmEnv(fresh.renderer);
  expect(pmrem.targets.length).toBe(targets + 1);
  expect(pmrem.targets.at(-1)!.disposed).toBe(1);
  expect(fresh.draws).toEqual([]);
  warmEnv(fresh.renderer);
  expect(pmrem.targets.length).toBe(targets + 1);
  const baked = fakeRenderer();
  pmremBaker(baked.renderer).bake(new THREE.Scene()); // a run built first
  expect(warmEnv(baked.renderer)).toBeUndefined();
  expect(pmrem.targets.length).toBe(targets + 2);
});

/** A bake's draws, as each was asked: what was drawn, the material (a mesh's), the target. */
const asDrawn = (d: { what: unknown; material: unknown; into: unknown }): unknown[] => [d.what, d.material, d.into];

test("warmEnv in parts, a slice each: it compiles each of the bake's draws once, drawing nothing; then, once they are ready, each alone, in the bake's order", async () => {
  const fake = fakeRenderer();
  const made = pmrem.made.length;
  const part = warmEnv(fake.renderer);
  expect(part).toBeTypeOf('function');
  const gen = pmrem.made[made].gen as { source: unknown; ggx: unknown; integration: unknown; box: THREE.Mesh };
  const envScene = pmrem.made[made].scenes[0];
  // The bake's three kinds of draw (the sky's faces into the source, the GGX filter and the integration into the map),
  // each compiled once, for its own target: nothing drawn, no frame counted, the target in use put back.
  expect(fake.compiles.map((c) => [c.what, c.material])).toEqual([[envScene, undefined], [gen.box, gen.ggx], [gen.box, gen.integration]]);
  expect(fake.compiles[0].into).toBe(gen.source);
  expect(fake.compiles[1].into).toBe(fake.compiles[2].into);
  expect(fake.compiles[1].into).not.toBe(gen.source);
  expect(fake.draws).toEqual([]);
  expect(fake.info.render.frame).toBe(40);
  expect(fake.renderer.getRenderTarget()).toBeNull();
  expect(warmEnv(fake.renderer)).toBe(part); // begun: asked again, the part to come
  // Asked before the programs are ready, it waits a slice more: the same part.
  expect(part!()).toBe(part);
  expect(fake.draws).toEqual([]);
  fake.compiled();
  await tick();
  const targets = pmrem.targets.length;
  const drawn: unknown[][][] = [];
  let next: unknown = part;
  while (typeof next === 'function') {
    const from = fake.draws.length;
    next = (next as () => unknown)();
    drawn.push(fake.draws.slice(from).map(asDrawn));
  }
  // One draw a slice, each the first of its kind, as compiled (the map a new one each bake, as three's); no frame
  // counted; each slice's map freed.
  expect(drawn.map((d) => d.map(([what, material]) => [what, material]))).toEqual(fake.compiles.map((c) => [[c.what, c.material]]));
  expect(drawn.map((d) => d[0][2] === gen.source)).toEqual([true, false, false]);
  expect(fake.info.render.frame).toBe(40);
  expect(pmrem.targets.slice(targets).map((t) => t.disposed)).toEqual([1, 1, 1]);
  expect(fake.renderer.getRenderTarget()).toBeNull();
  expect(warmEnv(fake.renderer)).toBeUndefined(); // warmed: nothing more
});

test(`warmEnv's draws go on after ${BAKE_WAIT_SLICES} slices whatever the compiles (a lost context never answers them)`, () => {
  const fake = fakeRenderer();
  fake.never();
  let part = warmEnv(fake.renderer);
  let asked = 0;
  while (typeof part === 'function') {
    part = part() ?? undefined;
    asked++;
  }
  // BAKE_WAIT_SLICES asks, the last of them drawing the first draw, then one ask each for the other two.
  expect(asked).toBe(BAKE_WAIT_SLICES + 2);
  expect(fake.draws).toHaveLength(3);
});

test("R5-14 between warmEnv's parts: a bake first (the graphics test's light) leaves nothing to draw, the dome kept for the first build; a build first frees the dome, once", async () => {
  const domes = vi.spyOn(SkyDome.prototype, 'dispose');
  try {
    const probe = fakeRenderer();
    const part = warmEnv(probe.renderer)!;
    probe.compiled();
    await tick();
    const first = part()!; // the first draw alone
    expect(probe.draws).toHaveLength(1);
    pmremBaker(probe.renderer).bake(new THREE.Scene()); // the test's held maps: its draws build what is left
    const drawn = probe.draws.length;
    domes.mockClear();
    expect(first()).toBeUndefined();
    expect(probe.draws.length).toBe(drawn); // nothing drawn again
    expect(domes).not.toHaveBeenCalled(); // the dome kept until the first build
    expect(warmEnv(probe.renderer)).toBeUndefined();
    const env = new EnvLight(new THREE.Scene(), new SkyDome(), pmremBaker(probe.renderer));
    env.setRoute('direct');
    build(env);
    expect(domes).toHaveBeenCalledOnce(); // its release: the warm dome

    const run = fakeRenderer();
    const later = warmEnv(run.renderer)!;
    domes.mockClear();
    const own = new EnvLight(new THREE.Scene(), new SkyDome(), pmremBaker(run.renderer));
    own.setRoute('direct');
    build(own); // a run's build before the draws: its release frees the compiled dome
    expect(domes).toHaveBeenCalledOnce();
    run.compiled();
    await tick();
    const before = run.draws.length;
    expect(later()).toBeUndefined();
    expect(run.draws.length).toBe(before); // nothing left to warm
    expect(domes).toHaveBeenCalledOnce();
  } finally {
    domes.mockRestore();
  }
});

test("a draw that throws inside warmEnv's bake (a compile on a context lost just then) leaves three's generator, the renderer and the sky as they were, its map freed; it throws after", () => {
  const fake = threeRenderer();
  const made = pmrem.made.length, allocated = pmrem.allocated.length, domes = vi.spyOn(SkyDome.prototype, 'dispose');
  const before = fake.state(), render = fake.renderer.render;
  pmrem.real = true;
  try {
    fake.fail(1);
    expect(() => warmEnv(fake.renderer)).toThrow(SHADER_SOURCE_NULL);
    const gen = pmrem.made[made].gen as OwnGenerator, envScene = pmrem.made[made].scenes[0] as THREE.Scene;
    // CubeCamera.update turns the source's mipmaps off for its first five faces: they update again after the sixth.
    expect(gen._sourceTarget.texture.mipmapsAutoUpdate).toBe(true);
    expect(fake.state()).toEqual(before); // the target in use, its face and level, the four clears, XR
    expect(envScene.background).toBeNull(); // the clear colour three stood in for a sky with none, taken off again
    expect(pmrem.allocated.slice(allocated).map((a) => a.disposed)).toEqual([1]); // the bake's map, freed
    expect(fake.renderer.render).toBe(render);
    expect(fake.renderer.info.render.frame).toBe(40);
    expect(fake.draws).toEqual([]);
    expect(domes).toHaveBeenCalledOnce(); // the dome it made for the bake, freed with it
  } finally {
    pmrem.real = false;
    domes.mockRestore();
  }
});

test("1b final review Minor 4: a compile that throws inside warmEnv's first part leaves none it started to reject unheard", async () => {
  const fake = threeRenderer();
  let calls = 0, reject: ((e: unknown) => void) | null = null;
  (fake.renderer as unknown as { compileAsync: () => Promise<void> }).compileAsync = () => {
    if (calls++ === 0) return new Promise<void>((_ok, no) => (reject = no)); // started: it rejects later, the context lost
    throw new TypeError(SHADER_SOURCE_NULL); // the next throws, as three's on a context lost just then
  };
  const unheard: unknown[] = [];
  const hear = (e: unknown): void => void unheard.push(e);
  process.on('unhandledRejection', hear);
  pmrem.real = true;
  try {
    expect(() => warmEnv(fake.renderer)).toThrow(SHADER_SOURCE_NULL);
    expect(calls).toBeGreaterThan(1);
    reject!(new Error('the context was lost'));
    await new Promise((go) => setTimeout(go, 0)); // past the turn where an unheard rejection is reported
    expect(unheard).toEqual([]);
  } finally {
    pmrem.real = false;
    process.off('unhandledRejection', hear);
  }
});

test("after a draw threw inside warmEnv's bake, the session's generator bakes as a fresh one does: every draw alike, the source's mipmaps updated after the sixth face, and all put back after", () => {
  const thrown = threeRenderer(), fresh = threeRenderer();
  const made = pmrem.made.length;
  pmrem.real = true;
  try {
    thrown.fail(1);
    expect(() => warmEnv(thrown.renderer)).toThrow(TypeError);
    const afterThrow = pmremBaker(thrown.renderer).bake(new THREE.Scene()); // the build's day map, on the same generator
    const fromFresh = pmremBaker(fresh.renderer).bake(new THREE.Scene());
    const [throwGen, freshGen] = [pmrem.made[made].gen, pmrem.made[made + 1].gen] as OwnGenerator[];
    expect(pmrem.made[made + 1].renderer).toBe(fresh.renderer);
    const baked = asBaked(throwGen, afterThrow, thrown.draws);
    expect(baked).toEqual(asBaked(freshGen, fromFresh, fresh.draws));
    expect(baked.filter((d) => d[2] === 'source').map((d) => d[5])).toEqual([false, false, false, false, false, true]);
    expect(thrown.state()).toEqual(fresh.state());
    expect(thrown.state()).toEqual({ into: null, face: 0, level: 0, clears: [false, false, true, false], xr: true });
  } finally {
    pmrem.real = false;
  }
});

test("warmEnv on a lost context: nothing, and no throw (three's compile has no guard for one); a part asked while it is lost does nothing and ends; back, warmEnv hands back the part to come", async () => {
  const fake = fakeRenderer();
  const made = pmrem.made.length, targets = pmrem.targets.length;
  fake.lose();
  expect(warmEnv(fake.renderer)).toBeUndefined();
  expect([pmrem.made.length, pmrem.targets.length, fake.compiles.length]).toEqual([made, targets, 0]);
  fake.restore();
  const part = warmEnv(fake.renderer)!; // back: it begins
  expect(part).toBeTypeOf('function');
  expect(fake.compiles).toHaveLength(3);
  const begun = pmrem.targets.length;
  fake.lose();
  expect(part()).toBeUndefined(); // while it waits for its programs
  fake.compiled();
  await tick();
  expect(part()).toBeUndefined(); // and once they are ready: nothing drawn, no bake
  expect(warmEnv(fake.renderer)).toBeUndefined();
  expect([fake.draws.length, pmrem.targets.length]).toEqual([0, begun]);
  fake.restore();
  expect(warmEnv(fake.renderer)).toBe(part);
  let next: unknown = part, asked = 0;
  while (typeof next === 'function') {
    next = (next as () => unknown)();
    asked++;
  }
  expect(asked).toBe(3); // each kind of draw alone: no slice was spent waiting while it was lost
  expect(fake.draws).toHaveLength(3);
  expect(warmEnv(fake.renderer)).toBeUndefined();
});

test('R5-12: envFixed: off without half-float targets, and under ?float=0 (denyFloatTargets); else the dev server\'s ?env=', () => {
  expect(envFixed(fakeRenderer(false).renderer)).toBe('off');
  const denied = fakeRenderer();
  expect(envFixed(denied.renderer)).toBeUndefined();
  denyFloatTargets(denied.renderer);
  expect(envFixed(denied.renderer)).toBe('off');
  const made = pmrem.made.length, targets = pmrem.targets.length;
  warmEnv(denied.renderer);
  expect([pmrem.made.length, pmrem.targets.length]).toEqual([made, targets]);
  vi.stubGlobal('location', { search: '?env=live' });
  try {
    expect(envFixed(fakeRenderer().renderer)).toBe('live');
    expect(envFixed(denied.renderer)).toBe('off'); // no half-float targets wins over the dev server's ?env=
  } finally {
    vi.unstubAllGlobals();
  }
});

test('R5-10: warmEnv bakes nothing on a device without half-float targets, nor under the dev server\'s ?env=off', () => {
  const made = pmrem.made.length, targets = pmrem.targets.length;
  warmEnv(fakeRenderer(false).renderer);
  vi.stubGlobal('location', { search: '?shots=1&env=off' });
  try {
    warmEnv(fakeRenderer().renderer);
  } finally {
    vi.unstubAllGlobals();
  }
  expect([pmrem.made.length, pmrem.targets.length]).toEqual([made, targets]);
});

/** One map a counting baker made: its texture, how often it was disposed, and the night the dome held as it was baked. */
interface Made {
  texture: THREE.Texture;
  disposed: number;
  night: number;
  dispose(): void;
}

/** An EnvBaker that counts: every map it makes, and each timed bake, which takes `ms`. */
function countingBaker(ms = 5) {
  const made: Made[] = [];
  let timed = 0;
  const bake = (envScene: THREE.Scene): Made => {
    const dome = envScene.getObjectByName('skyDomeEnv') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const m: Made = { texture: new THREE.Texture(), disposed: 0, night: dome.material.uniforms.night.value as number, dispose() { this.disposed++; } };
    made.push(m);
    return m;
  };
  const baker: EnvBaker = {
    bake,
    timeBake: () => {
      timed++;
      return ms;
    },
  };
  return { baker, made, timed: () => timed };
}

/** An EnvLight on a counting baker, on the passes route unless `route` says otherwise (applyGraphics sets it first). */
function rig(opts: { ms?: number; mode?: EnvMode; route?: 'direct' | 'passes' } = {}) {
  const scene = new THREE.Scene(), dome = new SkyDome(), counting = countingBaker(opts.ms);
  const env = new EnvLight(scene, dome, counting.baker, opts.mode);
  env.setRoute(opts.route ?? 'passes');
  return { scene, dome, env, ...counting };
}

const LENGTH: Record<Phase, number> = { dawn: CONFIG.DAWN, day: CONFIG.DAY, dusk: CONFIG.DUSK, night: CONFIG.NIGHT };
/** A whole day from dawn, a frame every `step` s of it: each moment and the real time it falls at, in ms. */
function* wholeDay(step = 0.25): Generator<{ tp: TimePoint; sky: Sky; nowMs: number }> {
  let nowMs = 0;
  for (const phase of ['dawn', 'day', 'dusk', 'night'] as const) {
    for (let t = 0; t < LENGTH[phase]; t += step) {
      const tp: TimePoint = { day: 2, phase, t };
      yield { tp, sky: skyAt(tp), nowMs };
      nowMs += step * 1000;
    }
  }
}

const build = (env: EnvLight): void => env.build(skyAt(HELD_DAY), skyAt(HELD_NIGHT));

test('build bakes the day map from the day sky and the night map from the night sky, times the bake, and sets the day map', () => {
  const { env, made, timed, scene } = rig();
  expect(env.built).toBe(false);
  build(env);
  expect(env.built).toBe(true);
  expect(made.map((m) => m.night)).toEqual([0, 1]);
  expect(timed()).toBe(1);
  expect(env.bakes).toBe(2);
  expect(scene.environment).toBe(made[0].texture); // on the scene before the lit materials compile
  build(env); // once only
  expect([made.length, timed(), env.bakes]).toEqual([2, 1, 2]);
});

test('R5-9: a direct plan times no bake (held is decided without one); a passes plan does', () => {
  const direct = rig({ route: 'direct', ms: 1 });
  const heard: EnvReport[] = [];
  direct.env.report = (line) => heard.push(line);
  build(direct.env);
  expect([direct.timed(), direct.made.length, direct.env.mode]).toEqual([0, 2, 'held']);
  expect(heard).toEqual([{ build: expect.any(Number), timed: null, mode: 'held' }]);
  const passes = rig({ route: 'passes', ms: 6 });
  build(passes.env);
  expect([passes.timed(), passes.env.mode]).toEqual([1, 'live']);
});

test('R5-9: a plan that turns to passes mid-run with no timing taken stays held for the run, and never times a bake', () => {
  const { env, timed, made } = rig({ route: 'direct', ms: 1 });
  build(env);
  env.setRoute('passes'); // a menu change to High, or keep-smooth stepping up
  expect(env.mode).toBe('held');
  for (const { sky, nowMs } of wholeDay(1)) env.update(sky, nowMs);
  env.setRoute('direct');
  env.setRoute('passes');
  expect([env.mode, timed(), made.length, env.bakes]).toEqual(['held', 0, 2, 2]);
});

test('held never bakes after build; live bakes when due and frees the map it replaces', () => {
  const held = rig({ mode: 'held' });
  build(held.env);
  for (const { sky, nowMs } of wholeDay()) {
    held.env.update(sky, nowMs);
    const want = held.made[heldMap(sky) === 'day' ? 0 : 1].texture;
    expect(held.scene.environment).toBe(want);
  }
  expect(held.env.bakes).toBe(2);
  expect(held.made).toHaveLength(2);
  expect(held.made.map((m) => m.disposed)).toEqual([0, 0]);

  const live = rig({ mode: 'live' });
  build(live.env);
  let never = 0;
  const baked: { sky: Sky; nowMs: number }[] = [{ sky: skyAt(HELD_DAY), nowMs: -Infinity }];
  for (const { sky, nowMs } of wholeDay()) {
    const before = live.env.bakes;
    live.env.update(sky, nowMs);
    if (live.scene.environment === null) never++;
    if (live.env.bakes > before) baked.push({ sky, nowMs });
  }
  expect(never).toBe(0);
  // Each bake was due: since the one before, a jump, or a move enough to show and the gap out.
  const k = (s: Sky): EnvKey => envKey(s, { x: 0, y: 0, z: 0, night: 0, r: 0, g: 0, b: 0 });
  for (let i = 1; i < baked.length; i++) {
    const moved = envMoved(k(baked[i - 1].sky), k(baked[i].sky)), since = baked[i].nowMs - baked[i - 1].nowMs;
    expect(moved >= ENV_JUMP || (moved >= 1 && since >= ENV_MIN_GAP_MS), `bake ${i}`).toBe(true);
  }
  expect(live.env.bakes).toBeGreaterThan(2);
  expect(live.made).toHaveLength(live.env.bakes);
  const bakedLive = live.made.slice(2);
  expect(live.scene.environment).toBe(bakedLive.at(-1)!.texture);
  expect(bakedLive.slice(0, -1).every((m) => m.disposed === 1)).toBe(true); // each replaced map freed once
  expect(bakedLive.at(-1)!.disposed).toBe(0); // the one on the scene is not
  expect(live.made.slice(0, 2).map((m) => m.disposed)).toEqual([0, 0]); // the held maps are kept for a plan change
  // A day of 825 s: fewer bakes than one every ENV_MIN_GAP_MS, for all of dusk and dawn's quick changes.
  expect(live.env.bakes - 2).toBeLessThan((825 * 1000) / ENV_MIN_GAP_MS);
});

test('live: nothing moves, nothing bakes; a held still moment after the build bakes nothing at noon', () => {
  const { env } = rig({ mode: 'live' });
  build(env);
  const noon = skyAt(HELD_DAY);
  for (let i = 0; i < 100; i++) env.update(noon, i * 1000);
  expect(env.bakes).toBe(2); // the day map is noon's
  const dusk = skyAt({ day: 1, phase: 'dusk', t: 20 });
  env.update(dusk, 200_000);
  expect(env.bakes).toBe(3); // a jump: at once
  for (let i = 1; i < 100; i++) env.update(dusk, 200_000 + i * 1000);
  expect(env.bakes).toBe(3);
});

test('live bakes the sky it is given: the dome is set from it first', () => {
  const { env, made } = rig({ mode: 'live' });
  build(env);
  env.update(skyAt({ day: 1, phase: 'dusk', t: 50 }), 0);
  expect(made.at(-1)!.night).toBeCloseTo(skyAt({ day: 1, phase: 'dusk', t: 50 }).night, 9);
});

test('the intensity: the Sky\'s every frame before build and live; held, the Sky\'s scaled to the sky\'s light (R5-8); before build nothing is baked', () => {
  const dayLight = skyLight(skyAt(HELD_DAY)), nightLight = skyLight(skyAt(HELD_NIGHT));
  for (const mode of ['live', 'held', undefined] as const) {
    const { env, scene, made } = rig({ mode });
    for (const { sky, nowMs } of wholeDay(5)) {
      env.update(sky, nowMs);
      expect(scene.environmentIntensity).toBe(sky.env);
    }
    expect(made).toHaveLength(0);
    expect(env.bakes).toBe(0);
    expect(scene.environment).toBeNull();
    build(env);
    for (const { sky, nowMs } of wholeDay(5)) {
      env.update(sky, nowMs + 1e7);
      const want = env.mode === 'held' ? heldIntensity(sky.env, skyLight(sky), heldMap(sky) === 'day' ? dayLight : nightLight) : sky.env;
      expect(scene.environmentIntensity, `${mode}`).toBeCloseTo(want, 12);
      expect(env.hemi).toBe(0);
    }
  }
  const noon = rig({ mode: 'held' });
  build(noon.env);
  noon.env.update(skyAt(HELD_DAY), 0);
  expect(noon.scene.environmentIntensity).toBeCloseTo(skyAt(HELD_DAY).env, 12); // the day map's own sky: as it was
});

test('R5-8: held\'s light (its intensity times the light of the sky its map is of) is the sky\'s own, so the swap moves nothing', () => {
  const { env, scene } = rig({ mode: 'held' });
  build(env);
  const ofMap = (): number => (scene.environment === null ? NaN : scene.environment === env['held']!.day.texture ? skyLight(skyAt(HELD_DAY)) : skyLight(skyAt(HELD_NIGHT)));
  const light = (tp: TimePoint, nowMs: number): number => {
    env.update(skyAt(tp), nowMs);
    return scene.environmentIntensity * ofMap();
  };
  // Each hand-over, a millisecond either side (the sky itself moves some 3 % in a tenth of a second there): the map
  // changes, its light does not jump.
  for (const [before, after] of [
    [{ day: 1, phase: 'dusk', t: CONFIG.DUSK - 0.001 }, { day: 1, phase: 'night', t: 0.001 }],
    [{ day: 1, phase: 'night', t: CONFIG.NIGHT - 0.001 }, { day: 2, phase: 'dawn', t: 0.001 }],
  ] as [TimePoint, TimePoint][]) {
    const a = light(before, 0), shownA = scene.environment, b = light(after, 100), shownB = scene.environment;
    expect(shownA).not.toBe(shownB); // the swap
    expect(Math.abs(b / a - 1)).toBeLessThan(0.005);
    expect(a).toBeCloseTo(skyAt(before).env * skyLight(skyAt(before)), 12);
  }
});

test('R5-13: held and off work out the sky\'s light at most every 100 ms (11 in 1 s of 60 Hz), and at once on a jump; envKey only when live reads it', () => {
  for (const mode of ['held', 'off'] as const) {
    const { env, scene } = rig({ mode });
    build(env);
    const frame = (tp: TimePoint, nowMs: number): void => env.update(skyAt(tp), nowMs);
    frame({ day: 1, phase: 'dusk', t: 10 }, 0);
    const light = counts.skyLight, keys = counts.envKey;
    for (let i = 1; i <= 60; i++) frame({ day: 1, phase: 'dusk', t: 10 + i / 60 }, (i * 1000) / 60);
    expect(counts.skyLight - light, mode).toBeLessThanOrEqual(11);
    expect(counts.skyLight - light, mode).toBeGreaterThanOrEqual(9);
    expect(counts.envKey - keys, mode).toBeLessThanOrEqual(counts.skyLight - light); // only to note what it was worked out for
    // A hard cut (a jump, envDue's test): worked out on its own frame, 17 ms after the last.
    const cut = skyAt({ day: 1, phase: 'night', t: 40 }), light2 = skyLight(cut);
    const before = counts.skyLight;
    env.update(cut, 1017);
    expect(counts.skyLight, mode).toBe(before + 1);
    if (mode === 'off') expect(env.hemi).toBeCloseTo(ENV_HEMI * cut.env * light2, 12);
    else expect(scene.environmentIntensity).toBeCloseTo(heldIntensity(cut.env, light2, skyLight(skyAt(HELD_NIGHT))), 12);
    const after = counts.skyLight;
    frame({ day: 1, phase: 'night', t: 40.01 }, 1034);
    expect(counts.skyLight, mode).toBe(after); // no jump, 17 ms on: the light worked out at the cut
  }
  const live = rig({ mode: 'live' });
  build(live.env);
  const keys = counts.envKey, light = counts.skyLight;
  for (let i = 0; i < 30; i++) live.env.update(skyAt({ day: 1, phase: 'dusk', t: 10 + i / 60 }), (i * 1000) / 60);
  expect(counts.envKey - keys).toBe(30); // live reads its key every frame
  expect(counts.skyLight - light).toBe(0); // and never needs the sky's light
});

test('R5-13: through a whole day of 60 Hz held frames, the light worked out last stays near the exact one, and the total light within 0.5 %', () => {
  const { env, scene } = rig({ mode: 'held' });
  build(env);
  const dayLight = skyLight(skyAt(HELD_DAY)), nightLight = skyLight(skyAt(HELD_NIGHT));
  let worst = 0, worstTotal = 0, over = 0, frames = 0;
  for (const phase of ['dawn', 'day', 'dusk', 'night'] as const) {
    for (let i = 0; i < LENGTH[phase] * 60; i++, frames++) {
      const sky = skyAt({ day: 2, phase, t: i / 60 });
      env.update(sky, (frames * 1000) / 60);
      if (sky.env === 0) continue;
      const light = skyLight(sky), bakedFrom = heldMap(sky) === 'night' ? nightLight : dayLight;
      const exact = heldIntensity(sky.env, light, bakedFrom), used = scene.environmentIntensity;
      const off = Math.abs(used / exact - 1);
      worst = Math.max(worst, off);
      if (off > 0.05) over++;
      // The light's error (held's light is intensity × bakedFrom), over all the light: the sun's, the ambient's and its own.
      worstTotal = Math.max(worstTotal, (Math.abs(used - exact) * bakedFrom) / (sky.sunIntensity + sky.ambient + sky.env * light));
    }
  }
  // The Sky's fog colour steps in 8 bits, up to 5.7 % of the light a frame in dawn's first seconds: there, and only
  // there and at dusk's end, a frame can be some 11 % off for at most 100 ms. Of all the light, never 0.5 %.
  expect(worst).toBeLessThan(0.12);
  expect(over / frames).toBeLessThan(0.002);
  expect(worstTotal).toBeLessThan(0.005);
}, 15_000); // a whole day of frames: load-bound (1.8 to 5.9 s alone on a busy machine), so not vitest's 5 s default

test('R5-14: warmEnv keeps its dome until the first build on that renderer, which frees it once, after its own bakes', () => {
  const fake = fakeRenderer();
  const disposals: { scene: unknown; bakesBefore: number }[] = [];
  const own = SkyDome.prototype.dispose;
  const spy = vi.spyOn(SkyDome.prototype, 'dispose').mockImplementation(function (this: SkyDome) {
    disposals.push({ scene: this.envScene, bakesBefore: pmrem.targets.length });
    own.call(this);
  });
  try {
    const targets = pmrem.targets.length;
    warmEnv(fake.renderer);
    const warmScene = pmrem.made.find((m) => m.renderer === fake.renderer)!.scenes[0];
    expect(disposals.filter((d) => d.scene === warmScene)).toHaveLength(0); // kept: its programs stay compiled
    const scene = new THREE.Scene(), dome = new SkyDome();
    const env = new EnvLight(scene, dome, pmremBaker(fake.renderer));
    env.setRoute('direct');
    build(env);
    const warm = disposals.filter((d) => d.scene === warmScene);
    expect(warm).toHaveLength(1);
    expect(warm[0].bakesBefore).toBe(targets + 1 + 2); // the warm bake, then the build's day and night maps
    const again = new EnvLight(new THREE.Scene(), new SkyDome(), pmremBaker(fake.renderer));
    build(again); // a later run's build: nothing more to free
    expect(disposals.filter((d) => d.scene === warmScene)).toHaveLength(1);
  } finally {
    spy.mockRestore();
  }
});

test('R5-16: once a run has built on a renderer (inside startRun, before its first frame), warmEnv on it bakes nothing: a warm step that lands mid-run is a no-op', () => {
  for (const route of ['direct', 'passes'] as const) {
    const fake = fakeRenderer();
    const env = new EnvLight(new THREE.Scene(), new SkyDome(), pmremBaker(fake.renderer));
    env.setRoute(route);
    build(env);
    const made = pmrem.made.length, targets = pmrem.targets.length, frame = fake.info.render.frame;
    const set = vi.spyOn(SkyDome.prototype, 'set');
    try {
      warmEnv(fake.renderer);
      expect([pmrem.made.length, pmrem.targets.length, fake.info.render.frame], route).toEqual([made, targets, frame]);
      expect(set, route).not.toHaveBeenCalled(); // no dome made, no sky set: it returned at its first line
    } finally {
      set.mockRestore();
    }
  }
});

test('R5-15: a timed median under 0.5 ms is not trusted (a read that synced nothing): held', () => {
  const quick = rig({ ms: 0.3 });
  build(quick.env);
  expect(quick.env.mode).toBe('held');
  const fair = rig({ ms: 0.5 });
  build(fair.env);
  expect(fair.env.mode).toBe('live');
});

test('R5-15: after a restored context in live, the restore frame bakes the held maps too, so a later direct plan holds with no bake in play', () => {
  const { env, scene, made } = rig({ mode: undefined, ms: 5 });
  build(env);
  expect(env.mode).toBe('live');
  env.update(skyAt({ day: 1, phase: 'dusk', t: 30 }), 0);
  env.contextRestored();
  env.update(skyAt({ day: 1, phase: 'dusk', t: 31 }), 100); // the restore frame
  const restoredMaps = made.slice(-3);
  expect(restoredMaps.map((m) => m.night)).toEqual([0, 1, skyAt({ day: 1, phase: 'dusk', t: 31 }).night]); // day, night, then the live map
  const bakes = env.bakes;
  env.setRoute('direct'); // Low chosen, or keep-smooth stepping down
  expect(env.mode).toBe('held');
  for (const { sky, nowMs } of wholeDay(1)) env.update(sky, 1e6 + nowMs);
  expect(env.bakes).toBe(bakes);
  expect([restoredMaps[0].texture, restoredMaps[1].texture]).toContain(scene.environment);
});

test('Review Focus 2: after a restored context the next update bakes again, in both modes', () => {
  for (const mode of ['live', 'held'] as const) {
    const { env, scene, made } = rig({ mode });
    build(env);
    const sky = skyAt({ day: 1, phase: 'day', t: 400 });
    env.update(sky, 0);
    env.update(sky, 100);
    const before = env.bakes, shown = scene.environment;
    env.contextRestored();
    expect(env.bakes).toBe(before); // not in the listener: at the next update
    env.update(sky, 200);
    expect(env.bakes, mode).toBeGreaterThan(before);
    expect(scene.environment).not.toBe(shown);
    expect(scene.environment).toBe(made.at(-1 - (mode === 'held' ? 1 : 0))!.texture); // held: the day map, baked again
    // The maps the lost context took are dropped, not disposed: their GL objects went with it.
    expect(made.slice(0, -1 - (mode === 'held' ? 1 : 0)).every((m) => m.disposed === 0)).toBe(true);
    const after = env.bakes;
    env.update(sky, 300);
    expect(env.bakes).toBe(after); // once
  }
});

test('held after a restored context: both maps again, the dome back on the frame\'s sky', () => {
  const { env, dome, made } = rig({ mode: 'held' });
  build(env);
  env.contextRestored();
  const sky = skyAt({ day: 1, phase: 'dusk', t: 50 }); // a night amount neither map's
  expect(sky.night).toBeGreaterThan(0.35);
  expect(sky.night).toBeLessThan(0.8);
  dome.set(sky); // as the sky hook does, before env.update
  env.update(sky, 0);
  expect(made.slice(2).map((m) => m.night)).toEqual([0, 1]);
  expect(dome.dayMaterial.uniforms.night.value).toBe(sky.night); // the frame's sky again, not the night map's
  expect(env.bakes).toBe(4);
});

test('R5-3: the mode: a direct plan holds whatever the timed bake; the passes route by it; a plan change re-decides without a bake', () => {
  const direct = rig({ ms: 1, route: 'direct' });
  build(direct.env);
  expect(direct.env.mode).toBe('held');

  const cheap = rig({ ms: 6 });
  build(cheap.env);
  expect(cheap.env.mode).toBe('live');
  const dear = rig({ ms: 9 });
  build(dear.env);
  expect(dear.env.mode).toBe('held');

  const { env, timed, scene, made } = cheap;
  const bakes = env.bakes;
  env.setRoute('direct'); // Low chosen mid-run
  expect(env.mode).toBe('held');
  env.setRoute('passes');
  expect(env.mode).toBe('live');
  expect([env.bakes, timed(), made.length]).toEqual([bakes, 1, bakes]); // decided again from the bake already timed
  // live -> held keeps the build's maps; held -> live bakes when due; never a null environment.
  env.update(skyAt({ day: 1, phase: 'dusk', t: 30 }), 0);
  const liveMap = made.at(-1)!;
  expect(scene.environment).toBe(liveMap.texture);
  env.setRoute('direct');
  env.update(skyAt({ day: 1, phase: 'dusk', t: 31 }), 1000);
  expect(scene.environment).toBe(made[0].texture);
  expect(liveMap.disposed).toBe(1); // replaced by the held day map, so freed
  env.update(skyAt({ day: 1, phase: 'night', t: 31 }), 2000);
  expect(scene.environment).toBe(made[1].texture);
  env.setRoute('passes');
  const n = env.bakes;
  env.update(skyAt({ day: 1, phase: 'night', t: 31 }), 3000); // the night map is the moon at mid-night: it has moved
  expect(env.bakes).toBe(n + 1);
  expect(made.slice(0, 2).map((m) => m.disposed)).toEqual([0, 0]);
});

test('the constructor\'s mode (the dev server\'s ?env=) wins over the route and the timing', () => {
  const live = rig({ ms: 50, mode: 'live', route: 'direct' });
  build(live.env);
  expect(live.env.mode).toBe('live');
  const held = rig({ ms: 1, mode: 'held' });
  build(held.env);
  held.env.setRoute('passes');
  expect(held.env.mode).toBe('held');
});

test('R5-10: off (no half-float targets, or ?env=off): nothing bakes, no environment ever, and the hemisphere carries held\'s light', () => {
  const { env, scene, made, timed } = rig({ mode: 'off' });
  const heard: EnvReport[] = [];
  env.report = (line) => heard.push(line);
  build(env);
  expect(env.built).toBe(true);
  expect(env.mode).toBe('off');
  expect(heard).toEqual([{ build: expect.any(Number), timed: null, mode: 'off' }]);
  env.setRoute('direct');
  env.setRoute('passes');
  for (const { sky, nowMs } of wholeDay(2)) {
    env.update(sky, nowMs);
    expect(scene.environment).toBeNull();
    // held's light: its intensity times the light of its map's sky, which is the sky's own (R5-8)
    expect(env.hemi).toBeCloseTo(ENV_HEMI * sky.env * skyLight(sky), 12);
  }
  env.contextRestored();
  env.update(skyAt(HELD_DAY), 1e9);
  expect([made.length, timed(), env.bakes]).toEqual([0, 0, 0]);
  expect(scene.environment).toBeNull();
  env.dispose();
  expect(scene.environment).toBeNull();
});

test('the report: the build\'s cost and mode, then at the frame after each bake its mode and the baking frame\'s interval', () => {
  const { env } = rig({ ms: 6.04 });
  const heard: EnvReport[] = [];
  env.report = (line) => heard.push(line);
  build(env);
  expect(heard).toEqual([{ build: expect.any(Number), timed: 6, mode: 'live' }]);
  env.update(skyAt({ day: 1, phase: 'dusk', t: 30 }), 1000);
  expect(heard).toHaveLength(1);
  env.update(skyAt({ day: 1, phase: 'dusk', t: 30 }), 1017.54);
  expect(heard[1]).toEqual({ mode: 'live', ms: 17.5 });
  env.update(skyAt({ day: 1, phase: 'dusk', t: 30 }), 1034);
  expect(heard).toHaveLength(2);
});

test('dispose frees every map once and leaves the scene without one', () => {
  const { env, made, scene } = rig({ mode: 'live' });
  build(env);
  env.update(skyAt({ day: 1, phase: 'dusk', t: 30 }), 0);
  env.dispose();
  expect(made.map((m) => m.disposed)).toEqual([1, 1, 1]);
  expect(scene.environment).toBeNull();
  env.dispose();
  expect(made.map((m) => m.disposed)).toEqual([1, 1, 1]);
});
