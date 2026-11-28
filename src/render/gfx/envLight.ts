import * as THREE from 'three';
import { skyAt, type Sky } from '../sky';
import {
  ENV_HEMI, ENV_JUMP, HELD_DAY, SKY_LIGHT_MS, envDue, envForced, envKey, envMode, envMovedSince, heldIntensity, heldMap,
  type EnvKey, type EnvMode,
} from './envPolicy';
import { floatTargets } from './finish';
import { targetKind } from './finishPasses';
import type { Route } from './finishPlan';
import { SkyDome } from './skyDome';
import { skyLight } from './skyLight';
import type { WarmStep } from './startup';

// The light from the sky (Task 5): the sky dome's env scene (SkyDome.envScene: the dome on the same uniforms, with no sun
// disc, moon or stars) baked into an environment map (three's PMREM), which lights every MeshStandardMaterial through
// scene.environment, at the Sky's env. Live where a bake is cheap, held where it is not (gfx/envPolicy): the day map and
// the night map are baked once, behind the loading, and on the passes route the bake is timed; live, the sky is baked
// again as it moves; held, the map is scaled to the sky's light (gfx/skyLight, R5-8). Weak machines never bake in play
// (R5-3), and a device that cannot draw into half-float targets never bakes at all: off, the hemisphere light carries
// the sky's share (R5-10). MeshBasicMaterial takes no environment, so the story's held pieces (gfx/unlit) are as they
// were.

/** The near and far planes of the cube camera a bake renders with: the dome is at infinity, so any will do. */
const BAKE_NEAR = 0.1;
const BAKE_FAR = 1000;

/** A baked map: its texture, and the call that frees it. */
export interface EnvMap {
  readonly texture: THREE.Texture;
  dispose(): void;
}

export interface EnvBaker {
  bake(envScene: THREE.Scene): EnvMap;
  /** What a bake costs, in ms, each timed to the end of the graphics chip's work: build only, on the passes route. */
  timeBake(envScene: THREE.Scene): number;
  /** The build's bakes are drawn: what warmEnv kept for them can go (R5-14). */
  release?(): void;
}

/** The timed bakes timeBake takes the median of, after its warm one (R5-9). */
const TIMED_BAKES = 3;

const generators = new WeakMap<THREE.WebGLRenderer, THREE.PMREMGenerator>();
/**
 * The renderers whose PMREM shaders have run once (a bake or warmEnv): warmEnv does nothing more on them. Each holds
 * the dome warmEnv baked, kept so its sky program is not freed before the first build draws its own (R5-14), or null.
 */
const warmed = new WeakMap<THREE.WebGLRenderer, SkyDome | null>();
/**
 * The renderers on which warmEnv has begun and its draws are still to come: the dome it compiled for, kept as `warmed`
 * keeps one (R5-14) and freed by the same release, and its part to come.
 */
const compiled = new WeakMap<THREE.WebGLRenderer, { dome: SkyDome; part: WarmStep }>();

/** The renderer's one PMREMGenerator, kept for the session (R9), so its shaders compile once. */
function generatorFor(renderer: THREE.WebGLRenderer): THREE.PMREMGenerator {
  let pmrem = generators.get(renderer);
  if (pmrem === undefined) {
    pmrem = new THREE.PMREMGenerator(renderer);
    generators.set(renderer, pmrem);
  }
  return pmrem;
}

/**
 * Bakes with the renderer's one PMREMGenerator, kept for the session (R9), so its shaders compile once. A bake's
 * draws are not frames: the renderer's frame count (info.render.frame, which the Finish numbers each frame by and the
 * texture uploads are paced by) is as it was after one.
 */
export function pmremBaker(renderer: THREE.WebGLRenderer): EnvBaker {
  const generator = generatorFor(renderer);
  const pixel = new Uint16Array(4);
  /** A 1 x 1 read of a map, which comes back only once the chip has drawn all of it: build only, never in play (R5-4). */
  const read = (target: THREE.WebGLCubeRenderTarget): void => renderer.readRenderTargetPixels(target, 0, 0, 1, 1, pixel, 0);
  const bake = (envScene: THREE.Scene): THREE.WebGLCubeRenderTarget => {
    const render = renderer.info.render, frame = render.frame;
    try {
      return generator.fromScene(envScene, 0, BAKE_NEAR, BAKE_FAR);
    } finally {
      render.frame = frame;
      if (!warmed.has(renderer)) warmed.set(renderer, null);
    }
  };
  return {
    bake,
    release() {
      warmed.get(renderer)?.dispose();
      warmed.set(renderer, null);
      compiled.get(renderer)?.dome.dispose(); // warmEnv's, its draws still to come: there is nothing left for them to warm
      compiled.delete(renderer);
    },
    timeBake(envScene) {
      // One warm bake, read: the chip is done with it and every bake before it (the build's day and night maps, some
      // 3 x a bake's time on a busy chip) before the clock starts. Then the median of three, each read (R5-9).
      const warm = bake(envScene);
      read(warm);
      warm.dispose();
      const times: number[] = [];
      for (let i = 0; i < TIMED_BAKES; i++) {
        const t0 = performance.now();
        const target = bake(envScene);
        read(target);
        times.push(performance.now() - t0);
        target.dispose();
      }
      return times.sort((a, b) => a - b)[TIMED_BAKES >> 1];
    },
  };
}

/**
 * The mode a run is held to whatever its route and timing: off on a device that cannot draw into half-float targets
 * (R5-10), else the dev server's ?env=live|held|off; undefined to let the run decide.
 */
export function envFixed(renderer: THREE.WebGLRenderer): EnvMode | undefined {
  if (!floatTargets(renderer)) return 'off';
  return import.meta.env.DEV && typeof location !== 'undefined' ? envForced(location.search) : undefined;
}

/** A draw's kind, as far as its first cost goes: what it draws, with which material (a mesh's), into which kind of target. */
function drawKind(renderer: THREE.WebGLRenderer, what: THREE.Object3D): string {
  const material = (what as Partial<THREE.Mesh>).material, into = renderer.getRenderTarget();
  return `${what.uuid} ${material instanceof THREE.Material ? material.uuid : ''} ${into ? targetKind(into) : 'canvas'}`;
}

/**
 * A bake of `envScene` on the renderer's generator whose every draw (the scene's six faces, then the PMREM filters' over
 * the map's levels) goes to `each` instead, with its kind (drawKind) and the draw itself, for the render target that
 * draw has. Its map is freed, and the frame count is as it was. Should `each` throw (a compile on a context lost just
 * then: three's compile has no guard for one), the bake's draws after it go nowhere and the bake runs to its end, since
 * three's fromScene puts back what it changed only there (the source's mipmaps, the target in use, the clears, the
 * scene's background); then that first error is thrown.
 */
function bakeThrough(
  renderer: THREE.WebGLRenderer, envScene: THREE.Scene, each: (kind: string, draw: () => void, what: THREE.Object3D, camera: THREE.Camera) => void,
): void {
  const render = renderer.render; // three's own, set on the renderer itself
  const info = renderer.info.render, frame = info.frame;
  const thrown: unknown[] = [];
  renderer.render = (what, camera) => {
    if (thrown.length > 0) return;
    try {
      each(drawKind(renderer, what), () => render.call(renderer, what, camera), what, camera);
    } catch (error) {
      thrown.push(error);
    }
  };
  try {
    generatorFor(renderer).fromScene(envScene, 0, BAKE_NEAR, BAKE_FAR).dispose();
  } finally {
    renderer.render = render;
    info.frame = frame;
  }
  if (thrown.length > 0) throw thrown[0];
}

/** The renderer's context is lost: a compile would throw (three's has no guard for one), and a draw does nothing. */
const lost = (renderer: THREE.WebGLRenderer): boolean => renderer.getContext().isContextLost();

/** The most slices warmEnv's draws wait for its programs before they go on anyway (a lost context never answers them). */
export const BAKE_WAIT_SLICES = 30;

/**
 * Warms the light from the sky's bake, for the idle warm steps (main.ts) and the graphics test, so neither the first run
 * nor the test pays the PMREM shaders' first costs. Nothing once the renderer has baked: a run started first has paid
 * them already; nothing off, where nothing ever bakes. In parts, each a slice of its own (a WarmStep), so no one slice
 * holds more than one draw's first cost (a program's link, or its pipeline, built on a cold driver at its first draw
 * into a target of that kind):
 * 1. This call: a bake of a noon sky whose draws compile instead (compileAsync: off the page where the browser can), a
 *    kind of draw once (drawKind), drawing nothing. It hands back the next part.
 * 2. That part waits, handing itself back, until those programs are ready, at most BAKE_WAIT_SLICES times.
 * 3. Then each kind of draw alone, in the bake's order, a part each: the bake again, with only that kind's first draw
 *    drawn. The rest's map is a throwaway, freed.
 * A part finding a bake on the renderer since (the graphics test's light: its draws built the rest) or a build's release
 * (EnvBaker.release: they are built) ends there. Asked again meanwhile, warmEnv hands back the part to come (a test that
 * stopped midway leaves the rest to the start-up warm). The dome is kept until the first build on the renderer has
 * baked with its own (EnvBaker.release), so the sky program it compiled is still there for it (R5-14). On a lost context
 * warmEnv and its parts do nothing (undefined); once it is back, a call of warmEnv begins, or hands back the part to come.
 * Only the graphics test calls it again (probe.ts); the start-up warm does not, so in play the first build pays the
 * rest. A draw that throws in a part's bake throws from that part once the bake has put all back (bakeThrough); in the
 * first, with its dome freed.
 */
export function warmEnv(renderer: THREE.WebGLRenderer): WarmStep | undefined {
  if (warmed.has(renderer) || envFixed(renderer) === 'off' || lost(renderer)) return undefined;
  const going = compiled.get(renderer);
  if (going !== undefined) return going.part;
  const dome = new SkyDome();
  dome.set(skyAt(HELD_DAY));
  const kinds: string[] = [], started: Promise<unknown>[] = [];
  try {
    bakeThrough(renderer, dome.envScene, (kind, _draw, what, camera) => {
      if (kinds.includes(kind)) return;
      kinds.push(kind);
      started.push(renderer.compileAsync(what, camera));
    });
  } catch (error) {
    // The compiles already started are heard here, so none rejects unheard later (a context lost just then): the
    // throw below is what the caller hears.
    void Promise.allSettled(started);
    dome.dispose();
    throw error;
  }
  let ready = false;
  const done = (): void => void (ready = true);
  Promise.all(started).then(done, done);
  let waits = 0, next = 0;
  const end = (): undefined => {
    compiled.delete(renderer);
    warmed.set(renderer, dome);
    return undefined;
  };
  const part = (): WarmStep | undefined => {
    if (compiled.get(renderer)?.dome !== dome) return undefined; // a build's release freed it: its bakes drew everything
    if (warmed.has(renderer)) return end(); // a bake since: its draws built the rest
    if (lost(renderer)) return undefined; // nothing to draw on: once it is back, a call of warmEnv hands this back
    if (!ready && ++waits < BAKE_WAIT_SLICES) return part;
    const kind = kinds[next++];
    let drawn = false;
    bakeThrough(renderer, dome.envScene, (k, draw) => {
      if (drawn || k !== kind) return;
      drawn = true;
      draw();
    });
    return next < kinds.length ? part : end();
  };
  compiled.set(renderer, { dome, part });
  return part;
}

/**
 * What the light tells the dev server (its ENV lines): each bake's mode and frame interval, and the build's cost, with
 * the timed bake's (null where none was timed: the direct route, or off).
 */
export type EnvReport = { mode: EnvMode; ms: number } | { build: number; timed: number | null; mode: EnvMode };

const tenths = (ms: number): number => Math.round(ms * 10) / 10;
const key = (): EnvKey => ({ x: 0, y: 0, z: 0, night: 0, r: 0, g: 0, b: 0 });
const copyKey = (from: EnvKey, to: EnvKey): void => {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
  to.night = from.night;
  to.r = from.r;
  to.g = from.g;
  to.b = from.b;
};

export class EnvLight {
  /** The day map and the night map: baked at build, kept until dispose; null before build, and after a lost context. */
  private held: { day: EnvMap; night: EnvMap } | null = null;
  /** The skies the held maps are of, their keys, and their light (skyLight). */
  private daySky: Sky | null = null;
  private nightSky: Sky | null = null;
  private dayLight = 0;
  private nightLight = 0;
  private _hemi = 0;
  /** Held and off: the sky's light, the key of the sky it is of, and when (nowMs) it was worked out (R5-13). */
  private light = 0;
  private readonly lightKey = key();
  private lightAt = -Infinity;
  private readonly dayKey = key();
  private readonly nightKey = key();
  /** Live, the last map baked, while it is the one on the scene. */
  private live: EnvMap | null = null;
  /** The key of the map on the scene, and when it was baked live (ms; -Infinity for a held map). */
  private readonly last = key();
  private lastAt = -Infinity;
  private readonly now = key();
  /** The timed bake (ms; Infinity until one is timed, so passes holds), and the draw route in force. */
  private timed = Infinity;
  private route: Route = 'direct';
  /** The context came back: live, the next update bakes whatever the sky. */
  private restored = false;
  /** When the last update baked (its nowMs), for the report at the next; null when it did not. */
  private bakedAt: number | null = null;
  private _built = false;
  private _mode: EnvMode;
  private _bakes = 0;
  /**
   * Hears the build's cost (its two bakes and the timed one, in ms, the timed bake alone, and the mode picked), and at
   * the update after each bake, the mode and the baking frame's interval in ms: the dev server's ENV lines.
   */
  report: ((line: EnvReport) => void) | null = null;

  /** `mode`, when given, is the run's whatever the route and the timing (envFixed: off, or the dev server's ?env=). */
  constructor(
    private readonly scene: THREE.Scene,
    private readonly dome: SkyDome,
    private readonly baker: EnvBaker,
    private readonly forced?: EnvMode,
  ) {
    this._mode = forced ?? 'held';
  }

  get built(): boolean {
    return this._built;
  }

  get mode(): EnvMode {
    return this._mode;
  }

  /** How many bakes since build: the build's two, and each one after. */
  get bakes(): number {
    return this._bakes;
  }

  /**
   * What the hemisphere light adds this frame (the sky hook adds it to the Sky's ambient, before dimLights): off,
   * ENV_HEMI for each unit of the light held would give, its intensity times its map's sky's light, which is
   * sky.env × skyLight(sky) for either map, so it does not jump at the swap (R5-10); 0 in the other modes.
   */
  get hemi(): number {
    return this._hemi;
  }

  /**
   * Once, behind the loading (the kit's compile, before the lit materials compile): bakes the day map from `day` and
   * the night map from `night`, on the passes route times the bake (R5-9), and picks the mode. The day map goes on the
   * scene, which is never without one again: a null would change every lit material's program. The dome is left at
   * `night`; the next frame's sky sets it. Off, nothing is baked and the scene never has a map.
   */
  build(day: Sky, night: Sky): void {
    if (this._built) return;
    const t0 = performance.now();
    this.daySky = day;
    this.nightSky = night;
    this.dayLight = skyLight(day);
    this.nightLight = skyLight(night);
    envKey(day, this.dayKey);
    envKey(night, this.nightKey);
    this._built = true;
    if (this._mode !== 'off') {
      this.bakeHeld();
      // A direct plan holds whatever a bake costs, so it times none: no readback (R5-9). A plan that turns to passes
      // later has no timing, so it holds for the run.
      if (this.route === 'passes') this.timed = this.baker.timeBake(this.dome.envScene);
      this.decide();
      this.scene.environment = this.held!.day.texture;
      copyKey(this.dayKey, this.last);
    }
    this.baker.release?.(); // the warm dome, now this one has drawn (R5-14)
    const timed = Number.isFinite(this.timed) ? tenths(this.timed) : null;
    this.report?.({ build: tenths(performance.now() - t0), timed, mode: this._mode });
  }

  /** The draw route in force (applyGraphics): the mode is decided again from the bake already timed, with no new bake. */
  setRoute(route: Route): void {
    this.route = route;
    if (this._built) this.decide();
  }

  /**
   * Each frame, from the sky hook: the environment's intensity is the Sky's (before build, and live); once built, the
   * map: in held, the day's or the night's (heldMap), its intensity scaled to the sky's light (R5-8), in live, a bake
   * when one is due. Off, the hemisphere's share. Held and off work the sky's light out at most every SKY_LIGHT_MS,
   * and at once on a jump (R5-13). Allocates nothing unless it bakes.
   */
  update(sky: Sky, nowMs: number): void {
    this.scene.environmentIntensity = sky.env;
    this._hemi = 0;
    if (this.bakedAt !== null) {
      this.report?.({ mode: this._mode, ms: tenths(nowMs - this.bakedAt) });
      this.bakedAt = null;
    }
    if (this._mode === 'off') {
      this._hemi = ENV_HEMI * sky.env * this.lightOf(sky, nowMs);
      return;
    }
    if (!this._built) return;
    if (this._mode === 'held') {
      if (this.held === null) {
        this.bakeHeld();
        this.dome.set(sky); // the dome shares the frame's uniforms: put back the sky it was set to
        this.bakedAt = nowMs;
      }
      const night = heldMap(sky) === 'night';
      this.show(night ? this.held!.night : this.held!.day, night ? this.nightKey : this.dayKey);
      this.scene.environmentIntensity = heldIntensity(sky.env, this.lightOf(sky, nowMs), night ? this.nightLight : this.dayLight);
    } else if (this.restored || envDue(this.last, envKey(sky, this.now), nowMs - this.lastAt)) {
      // A restored context lost the held maps too: baked again in this frame, so a later direct plan (Low chosen, or
      // keep-smooth stepping down) holds with no bake in play (R5-15).
      if (this.held === null) this.bakeHeld();
      this.dome.set(sky);
      const next = this.baker.bake(this.dome.envScene);
      this.scene.environment = next.texture;
      this.live?.dispose(); // the map it replaces, now that the new one is on the scene
      this.live = next;
      copyKey(this.now, this.last);
      this.lastAt = nowMs;
      this._bakes++;
      this.restored = false;
      this.bakedAt = nowMs;
    }
  }

  /**
   * The graphics context came back: every map went with it. They are dropped, not disposed (their GL objects are gone),
   * and the next update bakes again, in either mode; live bakes the held maps with its own, in that one frame (R5-15).
   */
  contextRestored(): void {
    this.held = null;
    this.live = null;
    this.restored = true;
  }

  dispose(): void {
    this.held?.day.dispose();
    this.held?.night.dispose();
    this.live?.dispose();
    this.held = null;
    this.live = null;
    this.scene.environment = null;
  }

  /**
   * skyLight(sky), worked out again once SKY_LIGHT_MS has passed since the last, at once if the sky jumped, and if
   * the clock went back (a clock that is not the sky hook's).
   */
  private lightOf(sky: Sky, nowMs: number): number {
    if (nowMs - this.lightAt >= SKY_LIGHT_MS || nowMs < this.lightAt || envMovedSince(this.lightKey, sky) >= ENV_JUMP) {
      this.light = skyLight(sky);
      envKey(sky, this.lightKey);
      this.lightAt = nowMs;
    }
    return this.light;
  }

  private decide(): void {
    this._mode = this.forced ?? envMode(this.timed, this.route);
  }

  private bakeHeld(): void {
    this.dome.set(this.daySky!);
    const day = this.baker.bake(this.dome.envScene);
    this.dome.set(this.nightSky!);
    const night = this.baker.bake(this.dome.envScene);
    this.held = { day, night };
    this._bakes += 2;
    this.restored = false;
  }

  /** A held map on the scene, if it is not already; a live map it replaces is freed. */
  private show(map: EnvMap, mapKey: EnvKey): void {
    if (this.scene.environment === map.texture) return;
    this.scene.environment = map.texture;
    copyKey(mapKey, this.last);
    this.lastAt = -Infinity;
    this.live?.dispose();
    this.live = null;
  }
}
