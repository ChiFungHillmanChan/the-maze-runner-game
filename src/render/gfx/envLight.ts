import * as THREE from 'three';
import { skyAt, type Sky } from '../sky';
import { HELD_DAY, envDue, envKey, envMode, heldMap, type EnvKey, type EnvMode } from './envPolicy';
import type { Route } from './finishPlan';
import { SkyDome } from './skyDome';

// The light from the sky (Task 5): the sky dome's env scene (SkyDome.envScene: the dome on the same uniforms, with no sun
// disc, moon or stars) baked into an environment map (three's PMREM), which lights every MeshStandardMaterial through
// scene.environment, at the Sky's env. Live where a bake is cheap, held where it is not (gfx/envPolicy): the day map and
// the night map are baked once, behind the loading, and a third bake is timed; live, the sky is baked again as it moves.
// Weak machines never bake in play (R5-3). MeshBasicMaterial takes no environment, so the story's held pieces
// (gfx/unlit) are as they were.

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
  /** One more bake, timed to the end of the graphics chip's work, in ms. */
  timeBake(envScene: THREE.Scene): number;
}

const generators = new WeakMap<THREE.WebGLRenderer, THREE.PMREMGenerator>();
/** The renderers whose PMREM shaders have run once (a bake or warmEnv): warmEnv does nothing more on them. */
const warmed = new WeakSet<THREE.WebGLRenderer>();

/**
 * Bakes with the renderer's one PMREMGenerator, kept for the session (R9), so its shaders compile once. A bake's
 * draws are not frames: the renderer's frame count (info.render.frame, which the Finish numbers each frame by and the
 * texture uploads are paced by) is as it was after one.
 */
export function pmremBaker(renderer: THREE.WebGLRenderer): EnvBaker {
  let pmrem = generators.get(renderer);
  if (pmrem === undefined) {
    pmrem = new THREE.PMREMGenerator(renderer);
    generators.set(renderer, pmrem);
  }
  const generator = pmrem;
  const pixel = new Uint16Array(4);
  /** The last map baked: timeBake reads it first, so the chip is done with it before the clock starts. */
  let last: THREE.WebGLCubeRenderTarget | null = null;
  /** A 1 x 1 read of a map, which comes back only once the chip has drawn all of it: build only, never in play (R5-4). */
  const read = (target: THREE.WebGLCubeRenderTarget): void => renderer.readRenderTargetPixels(target, 0, 0, 1, 1, pixel, 0);
  const bake = (envScene: THREE.Scene): THREE.WebGLCubeRenderTarget => {
    const render = renderer.info.render, frame = render.frame;
    try {
      last = generator.fromScene(envScene, 0, BAKE_NEAR, BAKE_FAR);
      return last;
    } finally {
      render.frame = frame;
      warmed.add(renderer);
    }
  };
  return {
    bake,
    timeBake(envScene) {
      // The bakes before it are done first (the build's day and night maps, some 3 x a bake's time on a busy chip), or
      // their work would be timed as this one's.
      if (last !== null) read(last);
      const t0 = performance.now();
      const target = bake(envScene);
      read(target);
      const ms = performance.now() - t0;
      target.dispose();
      last = null;
      return ms;
    },
  };
}

/**
 * One throwaway bake of a noon sky, for the idle warm steps (main.ts), so the first run does not pay the PMREM
 * shaders' compile. Nothing once the renderer has baked: a run started first has paid it already.
 */
export function warmEnv(renderer: THREE.WebGLRenderer): void {
  if (warmed.has(renderer)) return;
  const dome = new SkyDome();
  dome.set(skyAt(HELD_DAY));
  pmremBaker(renderer).bake(dome.envScene).dispose();
  dome.dispose();
}

/** What the light tells the dev server (its ENV lines): each bake's mode and frame interval, and the build's cost. */
export type EnvReport = { mode: EnvMode; ms: number } | { build: number; timed: number; mode: EnvMode };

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
  /** The skies the held maps are of, and their keys. */
  private daySky: Sky | null = null;
  private nightSky: Sky | null = null;
  private readonly dayKey = key();
  private readonly nightKey = key();
  /** Live, the last map baked, while it is the one on the scene. */
  private live: EnvMap | null = null;
  /** The key of the map on the scene, and when it was baked live (ms; -Infinity for a held map). */
  private readonly last = key();
  private lastAt = -Infinity;
  private readonly now = key();
  /** The timed bake (ms), and the draw route in force. */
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

  /** `mode`, when given, is the run's whatever the route and the timing (the dev server's ?env=live|held). */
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
   * Once, behind the loading (the kit's compile, before the lit materials compile): bakes the day map from `day` and
   * the night map from `night`, times a third bake, and picks the mode. The day map goes on the scene, which is never
   * without one again: a null would change every lit material's program. The dome is left at `night`; the next frame's
   * sky sets it.
   */
  build(day: Sky, night: Sky): void {
    if (this._built) return;
    const t0 = performance.now();
    this.daySky = day;
    this.nightSky = night;
    envKey(day, this.dayKey);
    envKey(night, this.nightKey);
    this.bakeHeld();
    this.timed = this.baker.timeBake(this.dome.envScene);
    this._built = true;
    this.decide();
    this.scene.environment = this.held!.day.texture;
    copyKey(this.dayKey, this.last);
    this.report?.({ build: tenths(performance.now() - t0), timed: tenths(this.timed), mode: this._mode });
  }

  /** The draw route in force (applyGraphics): the mode is decided again from the bake already timed, with no new bake. */
  setRoute(route: Route): void {
    this.route = route;
    if (this._built) this.decide();
  }

  /**
   * Each frame, from the sky hook: the environment's intensity is the Sky's, always; once built, the map: in held, the
   * day's or the night's (heldMap), in live, a bake when one is due. Allocates nothing unless it bakes.
   */
  update(sky: Sky, nowMs: number): void {
    this.scene.environmentIntensity = sky.env;
    if (this.bakedAt !== null) {
      this.report?.({ mode: this._mode, ms: tenths(nowMs - this.bakedAt) });
      this.bakedAt = null;
    }
    if (!this._built) return;
    envKey(sky, this.now);
    if (this._mode === 'held') {
      if (this.held === null) {
        this.bakeHeld();
        this.dome.set(sky); // the dome shares the frame's uniforms: put back the sky it was set to
        this.bakedAt = nowMs;
      }
      const night = heldMap(sky) === 'night';
      this.show(night ? this.held!.night : this.held!.day, night ? this.nightKey : this.dayKey);
    } else if (this.restored || envDue(this.last, this.now, nowMs - this.lastAt)) {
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
   * and the next update bakes again, in either mode.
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
