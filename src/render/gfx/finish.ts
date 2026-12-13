import * as THREE from 'three';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SimplexNoise } from 'three/examples/jsm/math/SimplexNoise.js';
import { mulberry32 } from '../../core/rng';
import {
  FINISH_LOOK, FULL_LIGHT, aoFor, combinePass, compileQuads, gradePass, numberDraws, targetKind, vignetteFor, warmQuad, type LightShare,
  type QuadDraw, type QuadPass,
} from './finishPasses';
import { DIRECT_PLAN, type FinishPlan, type Route } from './finishPlan';
import { markInPlay, tookPlayFrame } from './inPlay';
import { MainWarm } from './mainWarm';
import { ShadowWarm } from './shadowWarm';
import { IDLE_SLICE_WAIT_MS, WARM_STEP_MIN_IDLE_MS, idleSlice, type IdleSlice } from './startup';

// The frame's finish (ruling R1): our own pass runner, not EffectComposer, which multisamples both of its buffers. One
// per renderer, for the session (R9): its pass materials compile once, and a run's end frees only its render targets.
// The scene kit draws and compiles its scene through it (SceneKit.draw and compile). On the direct route (Low) it makes
// no render target at all, and the scene is drawn straight to the canvas. On the passes route the scene is drawn into
// the scene target, which alone is multisampled, with Smoothing's samples (R6: the WebGL context never is), and
// OutputPass then draws it to the canvas. Between the two, on half-float plans, the finishing passes (gfx/finishPasses)
// run on two single-sample targets made here: soft corner shadows (GTAO, from the scene target's own depth: no second
// scene draw, R3-2) multiplied in by the combine pass, then Glow & colour (bloom, then the grade). The passes are made the
// first time a half-float passes plan is applied (R3-18), so Low and an 8-bit device make none. The plan turns each on
// or off without remaking anything (R5); while AO is off its buffers are freed, and made again (an allocation, no
// recompile) when it runs once more. A frame whose light share asks no AO (night, dusk, a story's dark) runs neither
// GTAO nor the depth resolve, flags only. Nothing is made in a frame but a target that is missing (after a restored
// context, or AO's turned on), and nothing carries over from one frame to the next (story rule 1). In play, a plan of
// another route or another kind of scene target (Smoothing's samples) waits for the warm in play to warm what it draws
// before the frames take it, so no frame builds a pipeline (switchfix): see apply. So does a change of the shadow map's
// switch, with the run's caster bound (shadowswitch): see holdShadows.

/** C30: the seed of the soft corner shadows' denoise noise, so a picture repeats from one page load to the next. */
export const SEED = 1;

/**
 * C30: `gtao`'s denoise noise (64 x 64, RGBA) rebuilt in place from `seed`, by GTAOPass._generateNoise's own formula
 * but from mulberry32(seed) rather than Math.random, then uploaded again (m18). The same seed gives the same bytes.
 */
export function seedPdNoise(gtao: GTAOPass, seed: number): void {
  const tex = gtao.pdNoiseTexture;
  const { data, width: size } = tex.image as { data: Uint8Array; width: number };
  const simplex = new SimplexNoise({ random: mulberry32(seed) });
  for (let i = 0; i < size; i++) {
    for (let j = 0; j < size; j++) {
      const k = (i * size + j) * 4;
      data[k] = (simplex.noise(i, j) * 0.5 + 0.5) * 255;
      data[k + 1] = (simplex.noise(i + size, j) * 0.5 + 0.5) * 255;
      data[k + 2] = (simplex.noise(i, j + size) * 0.5 + 0.5) * 255;
      data[k + 3] = (simplex.noise(i + size, j + size) * 0.5 + 0.5) * 255;
    }
  }
  tex.needsUpdate = true;
}

/** Renderers the dev override (?float=0, dev/float.ts) says have no half-float targets. */
const floatDenied = new WeakSet<THREE.WebGLRenderer>();

/** Dev only: `renderer` reports no half-float targets from now on, as a device without them does. */
export function denyFloatTargets(renderer: THREE.WebGLRenderer): void {
  floatDenied.add(renderer);
}

/** Whether the device can draw into half-float targets: EXT_color_buffer_float or EXT_color_buffer_half_float. */
export function floatTargets(renderer: THREE.WebGLRenderer): boolean {
  if (floatDenied.has(renderer)) return false;
  return renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
}

const finishes = new WeakMap<THREE.WebGLRenderer, Finish>();

/**
 * Ruling 2 (switchfix): the longest a swap waits for its warm (apply), in ms of play frames, or SWAP_WAIT_FRAMES frames
 * drawn, whichever comes first. Then the next frame's start swaps anyway, its pipelines built in that frame, as the
 * people cast without their warm after DEPTH_WAIT_S of play (render/people): a warm that never ends (a compile that
 * never settles) must not hold the plan off for good.
 */
export const SWAP_WAIT_MS = 5000;

/** Ruling 2: frames drawn since the change, held or played, after which a swap waits no longer: a page drawing under 5 a second counts no ms of play. */
export const SWAP_WAIT_FRAMES = 300;

/**
 * A gap between two frames this long or longer is no play, and counts nothing towards SWAP_WAIT_MS: a held view's
 * redraw (every 250 ms, game/pause's HELD_REDRAW_MS: the paused menu), a hidden tab, a stall. Frames of play come
 * faster than 5 a second.
 */
const NO_PLAY_GAP_MS = 200;

/** Ruling 4 (switchfix): kinds the warm in play draws an idle slice in play: each builds a pipeline, so a slice holds the next frame back by one at most. */
const PLAY_KINDS_A_SLICE = 1;

/** Ruling 4: kinds an idle slice draws while no frame is in play (the paused menu): a change's 97 kinds in about 25 slices, the swap done before Resume. */
const IDLE_KINDS_A_SLICE = 4;

/** Ruling 4: a slice draws no further kind once less than this is left of it (timeRemaining): one more pipeline would run past its end. */
const SLICE_LEFT_MS = 2;

/** heldbatch (follow-up #83): the most kinds a held redraw's start takes on the direct route: a fast chip builds no long frame. */
export const HELD_KINDS_A_FRAME = 16;

/** heldbatch: a held redraw's start takes no further kind once its warm has run this long: a menu click's worst delay stays well under ~100 ms. */
export const HELD_FRAME_BUDGET_MS = 24;

/**
 * compilehole (review 1, I1): on the direct route, how long after a slice first finds no frame begun for NO_PLAY_GAP_MS
 * a later slice must find none begun still before the watch works (quietOnDirect). One long frame or long task in play
 * opens the gap; the next frame begins within this, at a 30 a second frame rate too. A page that draws none waits this
 * much more.
 */
const QUIET_CONFIRM_MS = 50;

/** compilehole (review 1, M2): the watch's next slice, where the browser has no idle callbacks, at the soonest this long after the last: no busy poll. */
const WATCH_POLL_MS = 20;

/** shadowswitch: how often programsReady asks three's programs whether they are linked, as compileAsync's own wait does. */
const PROGRAM_POLL_MS = 10;

/** A program of three's as programsReady asks it (WebGLProgram.isReady: KHR_parallel_shader_compile's completion status, true at once without it). */
type Linked = { isReady(): boolean | null };

/** Whether three's program `p` is linked: isReady's answer, which on a lost context is null, not true. */
const linked = (p: Linked): boolean => p.isReady() === true;

/** A light that casts a shadow map (the run's sun): what Finish.bind is given as the run's caster (shadowswitch). */
export type Caster = THREE.Light & { readonly shadow: THREE.LightShadow };

/**
 * What another drawer of the Finish (the graphics test, R6-1) finds it holding, and puts back with restore: the run
 * bound, the plan in force, the size, and how far the run's compiles have got.
 */
export interface FinishHold {
  /** bind's scene, camera, light share and shadow caster; null while nothing is bound. */
  readonly bound: {
    readonly scene: THREE.Scene; readonly camera: THREE.PerspectiveCamera; readonly light: Readonly<LightShare>; readonly caster: Caster | null;
  } | null;
  readonly plan: FinishPlan;
  /** The drawing buffer's size the targets follow. */
  readonly width: number;
  readonly height: number;
  /** The bound run has compiled: a compile now is a later one (see compile). */
  readonly runCompiled: boolean;
  /** The next compile on the passes route warms the passes (see compile). */
  readonly passesDue: boolean;
  /** The renderer's shadow map switch, which the run's programs are built for (a lent compile builds them so, R6-7). */
  readonly shadows: boolean;
  /** The bound run has drawn a frame: a compile now is in play, not in its build (see compile). */
  readonly runDrawn: boolean;
}

/** Whether `v` is a promise: compileAsync's, as against the plain compile's set of materials. */
function isPromise(v: unknown): v is PromiseLike<unknown> {
  return typeof (v as { then?: unknown } | null)?.then === 'function';
}

/**
 * What compile returns for `compiled`: when it is a promise and `warmed` is given, a promise of its value that settles
 * only once `warmed` has too, and rejects as `compiled` does; else `compiled` itself.
 */
function heldFor<T>(compiled: T, warmed: PromiseLike<unknown> | undefined): T {
  if (warmed === undefined || !isPromise(compiled)) return compiled;
  return Promise.resolve(compiled).then((v) => Promise.resolve(warmed).then(() => v)) as T;
}

/**
 * What a compile's promise rejects with when the graphics context is lost before it settles, or was lost when it was
 * called (compilehole item 3): three 0.187's compileAsync never settles then (its isReady keeps the null the lost
 * context answers, and asks no more), so the compile is raced against the canvas's webglcontextlost (Finish.compile).
 * A rejection, not a resolve: the promise says its programs are built and warm, and on a lost context none is.
 */
export class ContextLost extends Error {
  constructor() {
    super('the graphics context was lost: no program was built');
    this.name = 'ContextLost';
  }
}

/** A promise, and the call that settles it. */
interface Deferred {
  readonly settle: () => void;
  readonly settled: Promise<void>;
}

function deferred(): Deferred {
  let settle!: () => void;
  const settled = new Promise<void>((go) => (settle = go));
  return { settle, settled };
}

/**
 * The warm draws in play (Finish.afterInPlay), the shadow pass's and the main pass's, a kind a step: its run, whether
 * an idle slice is asked for its next step, and what its waiters wait on (done).
 */
interface PlayWarm {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  sliceAsked: boolean;
  /**
   * What settles once its last kind is warm, or it is dropped; or, on the direct route once the frames have stopped
   * (compilehole item 1: quietOnDirect), once only the canvas's main kinds are left, which a frame's start alone may draw
   * (letGo): then a new one stands for whatever joins after.
   */
  done: Deferred;
  /**
   * Whether a compile waits on `done` (compile's promise, held; restore's for the run's compiles while lent). On the
   * direct route an idle slice is kept asked for it meanwhile, which takes nothing while the frames come, so a page that
   * draws no frame still lets it go (askSlice: compilehole item 1).
   */
  waited: boolean;
  /**
   * On the direct route, when a slice first found no frame begun for NO_PLAY_GAP_MS (`at`, on the Finish's clock) and
   * the last frame's start then (`from`: drawnAt); null while frames come (quietOnDirect).
   */
  quiet: { at: number; from: number } | null;
  /**
   * Whether it waits for the compiles in play still in flight (Finish.compiling), its depth kinds done and a main kind
   * new: no step is asked meanwhile, and none is taken at a frame's start; the last to settle carries it on (jtidy
   * item 10).
   */
  parked: boolean;
  /**
   * How far it has got with the passes' warm-up, on the passes route while they are due (switchfix Fix 3): 0 not begun,
   * 1 their programs' compile started (compilePasses), 2 their staged draws started (warmPassesStaged). Each is taken
   * once a job: one that stopped (a lend) or threw leaves the passes due for the next compile, and the job goes on.
   */
  passes: 0 | 1 | 2;
  /** compileQuads' draws, noted at stage 1 for stage 2 to draw. */
  readonly quads: QuadDraw[];
}

/** The finishing passes, made together the first time a half-float passes plan is applied, and kept for the session. */
interface Chain {
  /** GTAO: the scene target's depth in, the denoised AO out (its gtaoMap). It never draws the scene (R3-2). */
  readonly gtao: GTAOPass;
  /** The picture times the AO, NaN-guarded and held to 0..64: it runs whenever AO or bloom does. */
  readonly combine: QuadPass;
  readonly bloom: UnrealBloomPass;
  readonly grade: QuadPass;
  /** 1 x 1 white: what the combine samples for the AO while AO is off, never a freed map (R3-18). */
  readonly white: THREE.DataTexture;
  /** The passes as `passes` shows them. */
  readonly shown: { readonly ao: Pass; readonly bloom: Pass; readonly grade: Pass };
}

export class Finish {
  /** The renderer's Finish: one per renderer, for the session. */
  static for(renderer: THREE.WebGLRenderer): Finish {
    let f = finishes.get(renderer);
    if (f === undefined) {
      f = new Finish(renderer);
      finishes.set(renderer, f);
    }
    return f;
  }

  private current: FinishPlan = { ...DIRECT_PLAN };
  /** The route the frames draw on: the plan's, but while a swap waits (pending) the one drawn before it. */
  private route: Route = 'direct';
  /** The scene target the frames draw into, on the passes route (route); while a swap waits, the one drawn before it. */
  private target: THREE.WebGLRenderTarget | null = null;
  /**
   * Whether, in play, the plan in force waits for its warm before the frames take it (apply, switchfix Fix 2): a plan
   * of another route or another kind of scene target than the frames draw. Its other values apply at once. The warm in
   * play warms for it, and swaps at its end (adopt), in an idle slice; or ruling 2's frame start (swapOverdue).
   */
  private pending = false;
  /** While a swap to the passes route waits: the scene target to come, a three object only till its first bind (adopt). */
  private next: THREE.WebGLRenderTarget | null = null;
  /** The ms of play frames, and the frames, drawn since the swap began to wait (ruling 2: swapOverdue). */
  private pendingMs = 0;
  private pendingFrames = 0;
  /**
   * The bound run's shadow caster (the sun), whose castShadow scene.ts switches with the renderer's shadow map
   * (applyGraphics): what holdShadows holds as the frames drew it. Null with none bound: a change of the switch is drawn
   * at once, as before shadowswitch.
   */
  private caster: Caster | null = null;
  /** The renderer's shadow map switch the last frame drew with, kept while a caster is bound: holdShadows tells a change by it. */
  private drawnShadows = false;
  /**
   * shadowswitch: while a change of the shadow switch waits for its warm in play (holdShadows), the switch the frames
   * draw with, the renderer's and the caster's, as they drew before it; null while none waits.
   */
  private heldShadows: boolean | null = null;
  /**
   * When the last frame began (now), and the gap before it: whether the frames are in play by the gap rule
   * (NO_PLAY_GAP_MS: framesInPlay), for ruling 2's count, ruling 4's kinds a slice and a held redraw's batch (heldbatch).
   */
  private drawnAt = -Infinity;
  private frameGap = Infinity;
  /**
   * The clock the gap rule reads, in ms (drawnAt, frameGap: rulings 2 and 4): performance.now. A test sets its own, so
   * no stall of the machine under it reads as a gap.
   */
  now: () => number = () => performance.now();
  /**
   * Whether the output pass's first draw to the canvas is due at the next frame's start: the first frame on the passes
   * route after a swap from the direct (adopt), as warmBuild draws it at a build's end.
   */
  private outputDue = false;
  /** The passes' two single-sample half-float targets to ping-pong on: on the passes route, half-float only. */
  private swap: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] | null = null;
  /** 1 x 1: compile draws the output pass into it, so a compile never touches the canvas. */
  private scratch: THREE.WebGLRenderTarget | null = null;
  /** Made the first time the passes route is taken, and kept for the session (R9). */
  private output: OutputPass | null = null;
  /** The drawing buffer's size in pixels, never under 1 x 1. */
  private width = 1;
  private height = 1;
  /** The frame being drawn's number (info.render.frame), which every draw in it is numbered as: see draw. */
  private frame = 0;
  /** The run's light share, which the grade's vignette follows (vignetteFor, R3-17); null while unbound. */
  private light: Readonly<LightShare> | null = null;
  /** What GTAO holds while no run is bound, so a run that ended is not kept. */
  private readonly standIn = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() };
  /** The run's scene and camera, which compile's shadow warm draw draws (R3-15); null while unbound. */
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private readonly shadowWarm = new ShadowWarm();
  private readonly mainWarm = new MainWarm();
  /** The finishing passes: null until a half-float passes plan is first applied (make), then kept for the session. */
  private chain: Chain | null = null;
  /** Whether GTAO has drawn into its buffers since they were last freed: they are freed while AO is off (R3-18). */
  private aoHeld = false;
  /** Whether the bound run has compiled yet: its first compile warms the shadow pass within the call (fix 2). */
  private runCompiled = false;
  /** Whether the bound run has drawn a frame: until then its compiles are its build's, and end it with the warms (jank-yard). */
  private runDrawn = false;
  /** Whether the build's warms are asked for at the end of the task in progress (warmBuild): one ask a task. */
  private buildWarmAsked = false;
  /** The warm draws in play under way, a kind a step (afterInPlay); null when none is. */
  private playWarm: PlayWarm | null = null;
  /**
   * The compiles in play whose promise has yet to settle (compileAsync's: their programs may still be compiling), the
   * run's while lent too. While any is, the warm in play draws no main kind: such a draw would wait on its program
   * (jtidy item 10). One of a run that has ended counts till it settles too, so it can only hold the next run's main
   * kinds back that long, never draw one early.
   */
  private compiling = 0;
  /**
   * The graphics context's era: one more at each restore (contextRestored). A compile in flight across a loss may
   * never settle (three's isReady), or settle having built nothing; one counted in an era gone counts out of nothing.
   */
  private era = 0;
  /** Whether the graphics context is lost now: from the canvas's webglcontextlost till its webglcontextrestored. */
  private lost = false;
  /** What rejects each compile's promise in flight with ContextLost, should the context be lost first (raced). */
  private readonly losing = new Set<(e: ContextLost) => void>();
  /**
   * What the run's compiles while lent wait on (compileLent): settled at restore once the run's warm in play is done,
   * or at once when the lending ends otherwise (a bind, or a restore to nothing bound).
   */
  private lentHold: Deferred | null = null;
  /**
   * Whether compile warms the passes: at a run's first compile, the first after a restored context and the first after
   * the passes or the output pass are made. Their programs are built then, so later compiles skip the warm-up (fix 2).
   */
  private passesDue = true;
  /** What the Finish held when lend gave it to another drawer, till restore; null while it is not lent (R6-7). */
  private lent: FinishHold | null = null;
  /**
   * The run's compiles to warm for it at restore: what each compile made while lent returned (compileAsync's promise,
   * say), and `true` for one in flight at the lend that resolved while lent (warmShadowsAfter).
   */
  private lentCompiles: unknown[] = [];

  private constructor(private readonly renderer: THREE.WebGLRenderer) {
    // For the session, as the Finish is: a loss rejects every compile in flight (raced). The restore is heard only
    // while lost, once: the scene kit's own listener tells contextRestored the rest.
    const canvas = renderer.domElement as Partial<EventTarget> | undefined;
    const back = (): void => {
      this.lost = false;
      canvas?.removeEventListener?.('webglcontextrestored', back);
    };
    canvas?.addEventListener?.('webglcontextlost', () => {
      if (this.lost) return;
      this.lost = true;
      canvas?.addEventListener?.('webglcontextrestored', back);
      const losing = [...this.losing];
      this.losing.clear();
      for (const no of losing) no(new ContextLost());
    });
  }

  /**
   * The finishing passes, `enabled` as the plan says (apply); Glow & colour is bloom and the grade together. Null until
   * a half-float passes plan is first applied: Low and an 8-bit device never make them (R3-18).
   */
  get passes(): Chain['shown'] | null {
    return this.chain?.shown ?? null;
  }

  /** The plan in force: what apply was last handed. */
  get plan(): FinishPlan {
    return this.current;
  }

  /** The target the scene is drawn into; null on the direct route. */
  get sceneTarget(): THREE.WebGLRenderTarget | null {
    return this.target;
  }

  /**
   * A run's scene and camera are drawn from now on (createScene): GTAO reads the camera's projection at each draw, and
   * the grade's vignette `light`, the light share the scene's sky hook and dimLights write each frame (R3-17). `caster`:
   * the run's light whose castShadow switches with the renderer's shadow map (the sun, scene.ts applyGraphics), so a
   * change of the switch in play waits for its warm (holdShadows); without one it is drawn at once.
   */
  bind(scene: THREE.Scene, camera: THREE.PerspectiveCamera, light: Readonly<LightShare>, caster?: Caster): void {
    this.adopt(); // a swap waiting comes at once: the drawer's or the next run's frames are not this run's (a lend too)
    this.scene = scene;
    this.camera = camera;
    this.caster = caster ?? null;
    this.drawnShadows = caster !== undefined && this.renderer.shadowMap.enabled; // looked at only with a caster
    if (this.chain !== null) {
      this.chain.gtao.scene = scene;
      this.chain.gtao.camera = camera;
    }
    this.light = light;
    this.runCompiled = false;
    this.runDrawn = false;
    this.passesDue = true;
    this.lent = null; // bound for good: no longer lent
    this.lentCompiles = [];
    this.endLentHold();
    markInPlay(this, true); // the texture bank paints nothing on the page's thread while a scene is bound (ledger 168)
  }

  /** The run is over: frees every render target, the passes' own too, and keeps the passes and the plan for the next run. */
  unbind(): void {
    this.free();
    this.dropNext();
    this.releaseShadows(); // a shadow switch's wait ends with the run: the switch asked stands, the held frames' map freed
    this.caster = null;
    this.route = this.current.route;
    this.outputDue = false;
    this.shadowWarm.free();
    this.mainWarm.free();
    this.scene = null;
    this.camera = null;
    if (this.chain !== null) {
      this.chain.gtao.scene = this.standIn.scene;
      this.chain.gtao.camera = this.standIn.camera;
    }
    this.light = null;
    this.lent = null;
    this.lentCompiles = [];
    this.endPlayWarm();
    this.endLentHold();
    markInPlay(this, false);
  }

  /** What the Finish holds now, for restore to put back (R6-1). Not for the frame loop: it allocates. */
  hold(): FinishHold {
    const { scene, camera, light, caster } = this;
    return {
      bound: scene !== null && camera !== null && light !== null ? { scene, camera, light, caster } : null,
      plan: this.current, width: this.width, height: this.height, runCompiled: this.runCompiled, passesDue: this.passesDue,
      shadows: this.renderer.shadowMap.enabled, runDrawn: this.runDrawn,
    };
  }

  /**
   * Lends the Finish to another drawer (the graphics test, R6-1) for its own `scene`, bound as bind binds it: returns
   * what it held, for restore to put back. Till then a compile is the run's, not the drawer's (compile, R6-7): the
   * drawer compiles through compileSteps. A bind meanwhile (a run taking it) ends the lending.
   */
  lend(scene: THREE.Scene, camera: THREE.PerspectiveCamera, light: Readonly<LightShare>): FinishHold {
    const held = this.hold();
    this.bind(scene, camera, light);
    this.lent = held;
    return held;
  }

  /** Whether the Finish is still lent with `held` (lend's): no bind or unbind since. */
  isLent(held: FinishHold): boolean {
    return this.lent === held;
  }

  /**
   * Puts back what `held` found (R6-1): its plan and size, then its run, bound again, or nothing bound (unbind: every
   * target freed). The run gets back how far its compiles had got, so a later compile of it is a later one, as before,
   * and the passes are not warmed again for it; but passes due a warm-up now (made meanwhile and not yet warmed, or a
   * restored context) are still due one. A compile of the run's while it was lent (its people's kit, say) is a later
   * one of the run's: its shadow warm draw of the run's scene comes now, once that compile has resolved (R6-7).
   */
  restore(held: FinishHold): void {
    const compiled = this.lentCompiles, hold = this.lentHold;
    this.lent = null;
    this.lentCompiles = [];
    this.lentHold = null; // settled below, once the run's warms are done
    this.take(held.plan, false); // at once: the drawer's frames drew its own scene
    this.switchPasses();
    this.setSize(held.width, held.height);
    if (held.bound === null) {
      // runCompiled and passesDue stay as the drawer left them: nothing reads them while nothing is bound, and the next
      // run's bind resets both.
      this.unbind();
      hold?.settle();
      return;
    }
    const due = this.passesDue;
    this.bind(held.bound.scene, held.bound.camera, held.bound.light, held.bound.caster ?? undefined);
    this.runCompiled = held.runCompiled || compiled.length > 0;
    this.runDrawn = held.runDrawn;
    this.passesDue = held.passesDue || due;
    const warmed = compiled.map((c) => this.warmShadowsAfter(c, false));
    if (hold !== null) void Promise.all(warmed).then(hold.settle); // the people's hold, through the lend (compileLent)
    // A warm in play the lend held still goes on now, in a slice: the run may draw no frame for a while (compilehole).
    if (this.playWarm !== null) this.carryOn(this.playWarm);
  }

  /**
   * Takes `plan` from now on, making or freeing what it needs, and turning each pass on or off as it says, which remakes
   * nothing. True when the route changed, so the shaders must be recompiled.
   *
   * In play (the bound run has drawn, and the Finish is not lent), a plan of another route, or of another kind of scene
   * target (Smoothing's samples: a pipeline is built for them), than the frames draw waits for its warm (switchfix Fix 2,
   * ruling 1): the frames go on drawing into the target they draw into, or straight to the canvas, whose pipelines
   * stand, with the plan's other values at once (its passes on or off, the depth resolve). The warm in play warms what
   * the plan draws, a kind an idle slice in play, up to 4 out of it (afterInPlay, askSlice: ruling 4), and its end swaps
   * (adopt) in a slice, never a frame; or ruling 2's frame start, after SWAP_WAIT_MS of play frames or SWAP_WAIT_FRAMES
   * frames. A change back to the kind drawn before then cancels it. Before
   * the run's first frame, or lent, the swap is at once: the build's warms, or the drawer's, cover it.
   */
  apply(plan: FinishPlan): boolean {
    const rerouted = this.take(plan, this.runDrawn && this.scene !== null && this.lent === null);
    this.switchPasses();
    return rerouted;
  }

  /** apply's work but the passes' switches: `inPlay`, whether a plan of another kind than the frames draw waits (stage). */
  private take(plan: FinishPlan, inPlay: boolean): boolean {
    const rerouted = plan.route !== this.current.route;
    this.current = plan;
    const t = this.target;
    const drawn = plan.route === this.route && (plan.route === 'direct' || t === null || t.samples === plan.samples);
    if (inPlay && !drawn) {
      this.stage();
      return rerouted;
    }
    this.dropNext();
    this.route = plan.route;
    if (plan.route === 'direct') this.free();
    else this.make();
    return rerouted;
  }

  /**
   * In play, a plan of another route or kind of scene target than the frames draw (take): the frames go on as they draw,
   * and the warm in play warms for it (afterInPlay), its end swapping (adopt). On the passes route the scene target to
   * come (next) is made, a three object only till its first bind, and the passes, their two targets and the output pass
   * where missing; the target drawn is kept. From the direct route GTAO reads the target to come's depth at once, as no
   * frame runs it meanwhile and the passes' warm-up does. Ruling 2's count of play frames starts with the first wait.
   */
  private stage(): void {
    const plan = this.current;
    this.beginWait();
    this.pending = true;
    if (plan.route === 'direct') {
      this.next?.dispose();
      this.next = null;
    } else {
      this.make(); // a swap waits: the target drawn is kept
      let next = this.next;
      if (next === null || next.samples !== plan.samples) {
        next?.dispose();
        next = this.next = this.sceneTargetOf(plan);
      }
      if (this.route === 'direct') this.chain!.gtao.setGBuffer(next.depthTexture!);
    }
    this.afterInPlay(this.scene!, this.camera!);
  }

  /**
   * The swap a waiting plan waited for (take): from now on the frames draw on its route, into its scene target, bound
   * once here so its storage is made now, not in a frame. Freed: the target drawn till now; on a swap to the direct
   * route, every target (free). GTAO reads the new target's depth, resolved as the plan says (switchPasses). From the
   * direct route, the first frame on the passes route draws the output pass's pixel on the canvas first (outputDue).
   * A change of the shadow switch waiting (holdShadows) comes with it, or alone (releaseShadows). Nothing when no swap
   * waits.
   */
  private adopt(): void {
    this.releaseShadows();
    if (!this.pending) return;
    this.pending = false;
    const next = this.next;
    this.next = null;
    if (this.current.route === 'direct') {
      this.route = 'direct';
      this.free();
      return;
    }
    if (next !== null) {
      this.target?.dispose();
      this.target = next;
      this.chain!.gtao.setGBuffer(next.depthTexture!);
      const r = this.renderer, before = r.getRenderTarget();
      r.setRenderTarget(next);
      r.setRenderTarget(before);
    }
    if (this.route === 'direct') this.outputDue = true;
    this.route = 'passes';
    this.make();
    this.switchPasses();
  }

  /** No swap waits any more (a change back to the kind drawn, a run's end): the target to come, if any, is freed. */
  private dropNext(): void {
    this.next?.dispose();
    this.next = null;
    this.pending = false;
  }

  /** Whether a swap waits for the warm in play: of route or kind of scene target (pending), or of the shadow switch (heldShadows). */
  private waits(): boolean {
    return this.pending || this.heldShadows !== null;
  }

  /** Ruling 2's count starts again with a wait that begins while none waits: counted from the first frame after the change. */
  private beginWait(): void {
    if (this.waits()) return;
    this.pendingMs = 0;
    this.pendingFrames = 0;
  }

  /**
   * shadowswitch: whether, in play, a change of the shadow switch waits for its warm, as a swap of target does (apply):
   * the frames go on drawing with the switch they drew with (heldShadows), the renderer's and the caster's set to it for
   * their scene draw alone (draw), while the renderer and the caster hold the switch asked (applyGraphics' in scene.ts)
   * at all other times: the warm in play warms under it (afterInPlay), the menu reads it, and a re-apply of the same
   * values (keep-smooth's scale step) changes nothing. A change flips every program's key (lightsState: the sun's
   * castShadow and the shadow map's switch), so drawn at once, a frame would link and first-draw each (the 1.4 s
   * freeze). Its end swaps in an idle slice, never a frame, or at ruling 2's frame start (adopt, releaseShadows). A
   * change back ends the wait. Asked at a change (warmAfterChange), a compile and each frame's start: a change that
   * reaches none of them first (applyGraphics called by itself) is found at the next frame's start. In play only, with a
   * caster bound and the Finish not lent. A wait that begins links the asked switch's programs at once where the
   * browser links in parallel (compileAhead), and starts the warm in play. Nothing is made unless a wait begins.
   */
  private holdShadows(): boolean {
    const scene = this.scene, camera = this.camera;
    if (this.caster === null || scene === null || camera === null || !this.runDrawn || this.lent !== null) return false;
    const asked = this.renderer.shadowMap.enabled, held = this.heldShadows;
    if (held !== null) {
      if (asked !== held) return true;
      this.heldShadows = null; // a change back: the frames' switch is the one asked again
      return false;
    }
    if (asked === this.drawnShadows) return false;
    this.beginWait();
    this.heldShadows = this.drawnShadows;
    this.compileAhead();
    this.afterInPlay(scene, camera);
    return true;
  }

  /**
   * The end of a shadow switch's wait (adopt; a run's end, a restored context): the frames draw the switch asked from
   * the next on. Asked off, the caster's map, which the held frames' shadow pass made again after applyGraphics freed
   * it, is freed as it freed it. Nothing while none waits.
   */
  private releaseShadows(): void {
    if (this.heldShadows === null) return;
    this.heldShadows = null;
    const on = this.renderer.shadowMap.enabled;
    this.drawnShadows = on;
    const shadow = this.caster?.shadow;
    if (on || shadow === undefined || shadow.map === null) return;
    shadow.map.dispose();
    shadow.map = null;
  }

  /**
   * `f()` with the shadow switch the frames draw with while a change waits (heldShadows): the renderer's and the
   * caster's, put back as asked after, whatever happens. `f()` itself with none waiting.
   */
  private withHeldShadows<T>(f: () => T): T {
    const held = this.heldShadows, c = this.caster;
    if (held === null || c === null) return f();
    const r = this.renderer, asked = r.shadowMap.enabled, cast = c.castShadow;
    r.shadowMap.enabled = held;
    c.castShadow = held;
    try {
      return f();
    } finally {
      r.shadowMap.enabled = asked;
      c.castShadow = cast;
    }
  }

  /** Whether the browser links programs in parallel, off the page's thread, and says when each is done (KHR_parallel_shader_compile). */
  private parallelLinks(): boolean {
    return this.renderer.extensions.has('KHR_parallel_shader_compile');
  }

  /**
   * A shadow switch's wait begins (holdShadows): where the browser links in parallel, every program of the bound scene
   * for the switch asked is linked now (compileHeld, through three's own compile, the scene's materials all, each link
   * built off the page's thread), so the warm in play draws each kind's only once it is ready. Without, nothing: a link
   * would be built on the GPU process's own thread ahead of every draw after it, so the warm links a kind's in each step.
   * A throw (a context lost) is the warm's to meet: its steps link what they draw, as ever.
   */
  private compileAhead(): void {
    const scene = this.scene, camera = this.camera;
    if (scene === null || camera === null || !this.parallelLinks()) return;
    try {
      this.compileHeld(() => this.renderer.compile(scene, camera), false);
    } catch (e) {
      if (import.meta.env.DEV) console.warn('[shiftwall] the new shadow switch\'s compile threw: the warm in play links what it draws', e);
    }
  }

  /**
   * compile's work while a shadow switch's wait is on (holdShadows). Where the browser links in parallel, `plain()` for
   * the plan's target first, under the switch asked (the renderer's, as it is): its programs linked now, and the warm in
   * play's main kinds wait till every program three holds is linked (programsReady, counted in flight: compileAsync's own
   * promise looks at the programs the materials hold when it looks again, which by then are the frames'). Then always
   * `plain()` for the target the frames draw into, under the switch they draw with, last: so each material holds the
   * program the frames draw it with. three looks an unlit material up for no lights change, so after a compile under the
   * switch asked alone, the frames would draw its program for that switch, still linking. Its shadow warm and the main
   * pass's are the warm in play's, as any compile's in play (warmShadowsAfter); the promise returned settles once that
   * warm is done and both compiles have, rejecting as either does.
   */
  private compileHeld<T>(plain: () => T, first: boolean): T {
    const ahead = this.parallelLinks() ? this.onPlanTarget(plain) : undefined;
    if (ahead !== undefined) {
      this.countInFlight(ahead);
      this.countInFlight(this.programsReady());
    }
    const compiled = this.withHeldShadows(() => this.drawnRoute(plain));
    this.runCompiled = true;
    this.countInFlight(compiled);
    const warmed = this.warmShadowsAfter(compiled, first);
    if (!isPromise(ahead)) return heldFor(compiled, warmed);
    const both = Promise.all([warmed, ahead]);
    both.catch(() => {}); // heard by the caller through heldFor, once the frames' compile has settled
    return heldFor(compiled, both);
  }

  /**
   * `plain()` for the plan's target, as compile's own: the canvas on the direct route; on the passes a render target,
   * the scene target, or while a swap from the direct waits the 1 x 1 scratch (any gives the same program key). The
   * renderer's target is put back, even on a throw.
   */
  private onPlanTarget<T>(plain: () => T): T {
    const r = this.renderer, before = r.getRenderTarget();
    if (this.current.route === 'passes' && this.route === 'passes' && this.target === null) this.make();
    const target = this.current.route === 'direct' ? null
      : this.route === 'direct' ? (this.scratch ??= new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false })) : this.target;
    r.setRenderTarget(target);
    try {
      return plain();
    } finally {
      r.setRenderTarget(before);
    }
  }

  /**
   * What settles once every program three holds is linked (WebGLProgram.isReady), asked every PROGRAM_POLL_MS as
   * compileAsync asks; undefined when all are (or the renderer keeps no list: a stand-in). It settles too once the
   * context is lost or restored, or the run is no longer bound: a lost context's programs never say they are linked.
   */
  private programsReady(): Promise<void> | undefined {
    const programs = (this.renderer.info as { programs?: readonly Linked[] | null }).programs;
    if (programs === null || programs === undefined || programs.every(linked)) return undefined;
    const scene = this.scene, era = this.era;
    return new Promise((go) => {
      const look = (): void => {
        if (this.lost || this.era !== era || this.scene !== scene || programs.every(linked)) go();
        else setTimeout(look, PROGRAM_POLL_MS);
      };
      setTimeout(look, PROGRAM_POLL_MS);
    });
  }

  /**
   * Ruling 2, at a frame's start: a swap waiting for its warm comes anyway once SWAP_WAIT_MS of play frames, or
   * SWAP_WAIT_FRAMES frames, have been drawn since it began to wait, counted from the first frame after the change, a
   * gap of NO_PLAY_GAP_MS or more counting no time (the paused menu's held redraws) but a frame. Its pipelines then
   * build in this frame. A shadow switch's wait (holdShadows) is one too. The frame's start and the gap before it are
   * kept (framesInPlay): before a run's first frame, none (its build's), so play starts with it.
   */
  private swapOverdue(): void {
    const now = this.now();
    this.frameGap = this.runDrawn ? now - this.drawnAt : 0;
    this.drawnAt = now;
    if (!this.waits()) return;
    if (this.pendingFrames > 0 && this.frameGap < NO_PLAY_GAP_MS) this.pendingMs += this.frameGap;
    if (this.pendingMs >= SWAP_WAIT_MS || this.pendingFrames >= SWAP_WAIT_FRAMES) this.adopt();
    this.pendingFrames++;
  }

  /**
   * Whether the frames are in play by the gap rule (NO_PLAY_GAP_MS): the last began under it ago, itself under it after
   * the one before. Not while no frame has been drawn for that long, nor after a held view's redraw (the paused menu's,
   * HELD_REDRAW_MS apart): ruling 4's slices then draw more kinds each, and on the direct route a held redraw's start
   * a batch (warmAtFrameStart, heldbatch).
   */
  private framesInPlay(): boolean {
    return this.now() - this.drawnAt < NO_PLAY_GAP_MS && this.frameGap < NO_PLAY_GAP_MS;
  }

  /**
   * The plan's passes on and the rest off. The scene target's depth is resolved only while AO reads it: three reads
   * resolveDepthBuffer at each resolve, so no remake is needed. With AO off the combine multiplies in none of it, and
   * samples the 1 x 1 white for it, and AO's buffers are freed; GTAO's next draw makes them again (R3-18).
   */
  private switchPasses(): void {
    const { ao, glow } = this.current;
    if (this.target !== null) this.target.resolveDepthBuffer = ao;
    if (this.next !== null) this.next.resolveDepthBuffer = ao;
    const c = this.chain;
    if (c === null) return;
    c.gtao.enabled = ao;
    c.bloom.enabled = glow;
    c.grade.enabled = glow;
    c.combine.material.uniforms.intensity.value = ao ? FINISH_LOOK.aoBlend : 0;
    c.combine.material.uniforms.tAO.value = ao ? c.gtao.gtaoMap : c.white;
    if (!ao) this.freeAo();
  }

  /** Frees GTAO's and the denoise's buffers, when it has drawn into them since they were last freed. */
  private freeAo(): void {
    if (!this.aoHeld || this.chain === null) return;
    this.chain.gtao.gtaoRenderTarget.dispose();
    this.chain.gtao.pdRenderTarget.dispose();
    this.aoHeld = false;
  }

  /** The drawing buffer is `width` x `height` pixels now: every target follows it, at 1 x 1 at the least, the one to come too. */
  setSize(width: number, height: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.next?.setSize(this.width, this.height);
    if (this.route === 'direct' && !this.pending) return;
    this.make(); // after a restored context, the targets are made again here or on the next draw (R2-3)
    this.target?.setSize(this.width, this.height); // none while a swap from the direct route waits
    if (this.swap !== null) {
      this.swap[0].setSize(this.width, this.height);
      this.swap[1].setSize(this.width, this.height);
      this.sizePasses();
    }
  }

  /** AO's buffers at FINISH_LOOK.aoScale of the drawing buffer, bloom's following it. */
  private sizePasses(): void {
    const c = this.chain;
    if (c === null) return;
    const scale = FINISH_LOOK.aoScale;
    c.gtao.setSize(Math.max(1, Math.round(this.width * scale)), Math.max(1, Math.round(this.height * scale)));
    c.bloom.setSize(this.width, this.height);
  }

  /**
   * The graphics context came back: every target is dropped, not disposed, as its GL objects went with the lost context.
   * The next setSize or draw makes them again, on the same route. The passes stay: three makes their buffers again and
   * compiles their materials as it finds them new. The compiles in flight went with the context (a new era): none
   * holds the warm in play back any more, as three's may never settle (compilehole item 3b). A warm in play under way
   * goes on, every kind new again, the passes' stages from the first: parked no longer, a slice asked (carryOn).
   */
  contextRestored(): void {
    this.lost = false;
    this.era++;
    this.compiling = 0;
    const job = this.playWarm;
    if (job !== null) {
      job.parked = false;
      job.passes = 0;
      job.quads.length = 0;
    }
    this.target = null;
    this.next = null; // a swap waiting is dropped too: every pipeline went with the lost context, so the plan's is taken
    this.pending = false;
    this.releaseShadows(); // and so is a shadow switch's: the switch asked is drawn from now on
    this.route = this.current.route;
    this.swap = null;
    this.scratch = null;
    this.aoHeld = false; // the passes' own buffers went with the context too
    this.shadowWarm.drop();
    this.mainWarm.drop();
    this.passesDue = true; // and the programs: the next compile builds them again
    if (job !== null) this.carryOn(job);
  }

  /**
   * Draws one frame: `drawScene()` draws the scene to wherever the renderer points now, the canvas on the direct route
   * and the scene target on the passes route, and the plan's passes and the output pass follow. However many draws it
   * takes, it is one frame (R12-8): the counts are reset once at its start (info.autoReset is off meanwhile), so
   * info.render.calls is the whole frame's afterwards, and every draw in it, the scene's and every pass's, is numbered
   * as the same frame, one more than the last (R3-12: each pass draws through a NumberedQuad). three updates geometry,
   * instance matrices and skeletons once per number. FrameStats and the bench count frames as before. Nothing carries
   * over from frame to frame (story rule 1). A step of the warm in play (a depth kind or a main kind) on the direct
   * route comes first, before the count (warmAtFrameStart); before it, a swap waiting for its warm comes once
   * SWAP_WAIT_MS of play frames, or SWAP_WAIT_FRAMES frames, have gone by (swapOverdue, ruling 2). The first frame on the passes route after a swap
   * from the direct draws the output pass's pixel on the canvas first, within the frame (outputDue). While a change of
   * the shadow switch waits for its warm (holdShadows, looked at after ruling 2's check and before the warm's step), the
   * scene is drawn with the switch held, the renderer's and the caster's, and both are put back as asked after, whatever
   * happens; nothing is made for it. The game's word that this frame is one of play (gfx/inPlay: tookPlayFrame) is
   * taken at its start, every frame, so a held redraw's batch (warmAtFrameStart, heldbatch) never hears a stale one.
   */
  draw(drawScene: () => void): void {
    this.swapOverdue();
    this.holdShadows();
    this.warmAtFrameStart(tookPlayFrame());
    const r = this.renderer, info = r.info; // read each frame: a restored context makes a new one
    const autoReset = info.autoReset;
    this.frame = info.render.frame + 1;
    this.runDrawn = this.scene !== null; // a bound run plays from its first frame
    const held = this.heldShadows, c = this.caster, asked = c !== null && r.shadowMap.enabled, cast = c !== null && c.castShadow;
    if (c !== null) this.drawnShadows = held ?? asked;
    info.autoReset = false;
    info.reset();
    try {
      if (this.outputDue) {
        this.outputDue = false; // once, the first frame on the passes route after a swap from the direct
        if (this.route === 'passes' && this.target !== null) this.warmOutputOnCanvas(this.target);
      }
      if (held !== null && c !== null) {
        r.shadowMap.enabled = held;
        c.castShadow = held;
      }
      this.drawFrame(drawScene);
      this.opaque();
    } finally {
      if (held !== null && c !== null) {
        r.shadowMap.enabled = asked;
        c.castShadow = cast;
      }
      info.render.frame = this.frame;
      info.autoReset = autoReset;
    }
  }

  private drawFrame(drawScene: () => void): void {
    if (this.route === 'direct') {
      this.numbered();
      drawScene();
      return;
    }
    if (this.target === null) this.make();
    const r = this.renderer;
    const target = this.target!;
    const ao = this.aoShare();
    target.resolveDepthBuffer = ao > 0; // three reads it at the scene's resolve: no depth blit where GTAO reads none
    r.setRenderTarget(target);
    let shown = target;
    try {
      this.numbered();
      drawScene();
      if (this.swap !== null) shown = this.finishOn(target, this.swap, false, ao);
    } catch (e) {
      r.setRenderTarget(null); // or whatever draws next would draw into a target unawares
      throw e;
    }
    const output = this.output!;
    output.renderToScreen = true;
    output.render(r, shown, shown, 0, false); // to the screen: the write buffer is not used
  }

  /**
   * The frame's last step, on the screen: the drawing buffer's alpha is set to 1 and its colour left alone. three always
   * makes the context with an alpha channel (`alpha: false` is only a clear to alpha 1), and a cut-out card drawn with
   * alpha-to-coverage leaves its partial alpha at its edge, which the page then composites over its own background: a
   * one-pixel fringe on every leaf and ivy card. A colour-masked clear is no draw call and no program.
   *
   * three's cached state stays true to the context: the mask is set true through its own cache first, so the cache and
   * the context agree (true) before the mask is narrowed behind its back, and the context's mask is put back to true
   * after, whatever happens (finally); the clear colour is set through its cache (setClear), which then holds the
   * (0, 0, 0, 1) the context has, and the next frame's background clear sends the scene's colour as it always does. The
   * cache is never invalidated (reset), so nothing is sent twice but those two calls. The scissor test, which a clear
   * respects, is switched off through three's own setter and on again after; and the screen is bound, whatever the
   * scene's draw left bound.
   */
  private opaque(): void {
    const r = this.renderer;
    if (r.getRenderTarget() !== null) r.setRenderTarget(null);
    const gl = r.getContext();
    const color = r.state.buffers.color;
    const scissor = r.getScissorTest();
    color.setMask(true);
    color.setClear(0, 0, 0, 1, false);
    if (scissor) r.setScissorTest(false);
    try {
      gl.colorMask(false, false, false, true);
      gl.clear(gl.COLOR_BUFFER_BIT);
    } finally {
      gl.colorMask(true, true, true, true);
      if (scissor) r.setScissorTest(true);
    }
  }

  /** The AO this frame takes: as much as the bound light share asks (aoFor, R3-19) while the plan has AO, else none. */
  private aoShare(): number {
    return this.chain !== null && this.chain.gtao.enabled ? aoFor(this.light ?? FULL_LIGHT) : 0;
  }

  /**
   * Runs the finishing passes on the scene drawn into `target`, and returns the target holding the finished picture:
   * GTAO from the scene target's depth (only where the frame takes some AO, `ao` from aoShare), the combine into `a`
   * (whenever AO or bloom runs: bloom must not read the multisampled scene target, nor add itself into it), `ao` of
   * the AO multiplied in, or the 1 x 1 white at none, bloom added onto `a`, then the grade from `a` into `b`, its
   * vignette from the light share as it is now. With none to run, `target` itself. `all` runs every pass whatever the
   * plan and the light, with the combine's AO as the plan left it (compile's warm-up).
   */
  private finishOn(
    target: THREE.WebGLRenderTarget, swap: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget], all: boolean, ao = 0,
  ): THREE.WebGLRenderTarget {
    const r = this.renderer;
    const c = this.chain!; // made with the swap targets
    const a = swap[0], b = swap[1]; // indexed, not destructured: no iterator made each frame
    const gtao = all || ao > 0, bloom = all || c.bloom.enabled, grade = all || c.grade.enabled;
    if (!gtao && !bloom && !grade) return target;
    if (gtao) {
      c.gtao.render(r, a, target, 0, false); // into its own buffers: the write and read buffers are not used
      this.aoHeld = true;
    }
    if (!all) { // a frame: none at night, at dusk or in a story's dark, and the white then, not a skipped map (fix 2)
      c.combine.material.uniforms.intensity.value = ao;
      c.combine.material.uniforms.tAO.value = ao > 0 ? c.gtao.gtaoMap : c.white;
    }
    c.combine.render(r, a, target);
    let shown = a;
    if (bloom) c.bloom.render(r, a, a, 0, false); // adds itself onto its read buffer
    if (grade) {
      c.grade.material.uniforms.vignette.value = vignetteFor(this.light ?? FULL_LIGHT);
      c.grade.render(r, b, a);
      shown = b;
    }
    return shown;
  }

  /** The next draw is numbered as this frame: three counts one more at each render, before it updates anything. */
  private numbered(): void {
    this.renderer.info.render.frame = this.frame - 1;
  }

  /**
   * Compiles for the target the scene is drawn into: `plain()` compiles the scene's materials for wherever the renderer
   * points now (the scene target on the passes route), within the call, and what it returns comes back as it is
   * (compileAsync's promise, say). A throw from it escapes, the render target put back.
   *
   * The passes' warm-up, on the passes route, at a run's first compile, the first after a restored context and the
   * first after the passes are made (passesDue): every finishing pass runs once, whatever the plan, into its own
   * buffers and the two swap targets, and the output pass draws once into a 1 x 1 scratch target. So each pass's
   * program is built before play, a later step turns a pass on without a stall, and nothing reaches the canvas; with
   * AO off, its buffers are freed again after (R3-18). Its draws are numbered as one frame. A later compile skips it:
   * the programs are built, and Medium's AO buffers are neither made nor freed again (fix 2). In play (after the run's
   * first frame) it is never within the call: the warm in play stages it, as compileSteps does (switchfix Fix 3).
   *
   * The shadow pass's warm draw (gfx/shadowWarm, R3-15), on either route while the shadows are on: one offscreen draw
   * of the meshes not warmed before that may cast now (jtidy item 9), each casting, so each kind's depth program is
   * built here, not mid-play. At a run's first compile it runs within the call, in NightFlow.warmUp's window. A later
   * compile (the people's kit, a menu change) starts it once `plain()`'s promise resolves, so it never waits on
   * programs still compiling; at once when `plain()` returns no promise; never when it rejects, or once the run is over
   * (fix 2). It counts a frame. In play (after the run's first frame) it is staged, a depth kind a step, and the main
   * pass's warm draw follows it, a kind a step too (afterInPlay); the compile's promise, the one returned, settles only
   * once both are done, rejecting as `plain()`'s does: the people's hold waits on it, so nobody is drawn before their
   * last kind is warm (jtidy). Before the first frame, or with no promise, `plain()`'s is returned.
   *
   * A compile before the bound run's first draw is its build's (Game's, and the people's kit's when it is in by then,
   * in a microtask of the same task): it asks for the build's warms at the end of that task (warmBuild), so the
   * systems the build makes after its compile are in them, and no frame is drawn between (jank-yard).
   *
   * While the Finish is lent (lend), a compile is the run's, and compiles for it alone (compileLent, R6-7).
   *
   * While a swap of route waits (switchfix Fix 2), the frames draw on the route drawn till then: `plain()` compiles for
   * it first (drawnRoute), then for the plan's, both counted in flight and the promise returned held on both. A change
   * that turns the shadows on or off moves the drawn route's program keys too (three's reads the shadow map's switch
   * and the lights casting), so without it the frames would build those programs at their draws (review 1, Important
   * 1: a phone's Low, shadows off, to or from any preset; Custom Shadows while a swap waits). Where nothing moved,
   * three finds each program built, and the compile is a traversal.
   *
   * While a change of the shadow switch waits for its warm (holdShadows, shadowswitch), `plain()` compiles for the frames'
   * target under the switch they draw with, last, and before it, where the browser links in parallel, for the plan's
   * target under the switch asked (compileHeld).
   *
   * Whatever promise it returns is raced against a lost context (raced, compilehole item 3a): should the context be
   * lost before it settles, or be lost already, it rejects with ContextLost, as three's own never settles then.
   */
  compile<T>(plain: () => T): T {
    return this.raced(this.compileNow(plain));
  }

  /**
   * `compiled` when it is no promise; else a promise that settles as it does, or rejects with ContextLost should the
   * graphics context be lost first, at once when it is lost now (compilehole item 3a). Nothing else waits on a loss:
   * three's own promise is left to settle, or not, and its settling then is heard by nobody.
   */
  private raced<T>(compiled: T): T {
    if (!isPromise(compiled)) return compiled;
    return new Promise((go, no) => {
      if (this.lost) return no(new ContextLost());
      this.losing.add(no);
      compiled.then((v) => {
        this.losing.delete(no);
        go(v);
      }, (e: unknown) => {
        this.losing.delete(no);
        no(e);
      });
    }) as T;
  }

  /** compile's work: what it returns, not yet raced against a lost context. */
  private compileNow<T>(plain: () => T): T {
    if (this.lent !== null) return this.compileLent(plain, this.lent);
    const first = !this.runCompiled;
    if (!this.runDrawn) this.warmBuild();
    if (this.holdShadows()) return this.compileHeld(plain, first);
    const drawn = this.pending && this.route !== this.current.route ? this.drawnRoute(plain) : undefined;
    if (drawn !== undefined) this.countInFlight(drawn);
    const held = (warmed: PromiseLike<unknown> | undefined): PromiseLike<unknown> | undefined => {
      if (!isPromise(drawn)) return warmed;
      const both = Promise.all([warmed, drawn]);
      both.catch(() => {}); // heard by the caller through heldFor, once the plan's has settled: never unhandled meanwhile
      return both;
    };
    if (this.current.route === 'direct') {
      const compiled = plain();
      this.runCompiled = true;
      if (this.runDrawn) this.countInFlight(compiled);
      const warmed = this.warmShadowsAfter(compiled, first);
      return this.runDrawn ? heldFor(compiled, held(warmed)) : compiled;
    }
    const r = this.renderer;
    if (this.route === 'passes' && this.target === null) this.make();
    // While a swap from the direct route waits, the 1 x 1 scratch: any render target gives the same program key
    // (compileLent's), and the target to come is not made for it.
    const target = this.route === 'direct' ? (this.scratch ??= new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false })) : this.target!;
    const before = r.getRenderTarget();
    r.setRenderTarget(target);
    try {
      const compiled = plain();
      this.runCompiled = true;
      if (this.runDrawn) this.countInFlight(compiled);
      const warmed = this.warmShadowsAfter(compiled, first); // it draws into a target of its own, and puts the scene target back
      // In play the warm in play stages it (stepPlayWarm): drawn here, its first draws would wait on the links just sent.
      if (this.passesDue && !this.runDrawn) this.warmPasses();
      return this.runDrawn ? heldFor(compiled, held(warmed)) : compiled;
    } finally {
      r.setRenderTarget(before);
    }
  }

  /**
   * compile's `plain()` for the route the frames draw while a swap of route waits (or a shadow switch's: compileHeld):
   * the canvas bound on the direct, the scene target drawn into on the passes; the renderer's target put back, even on a
   * throw.
   */
  private drawnRoute<T>(plain: () => T): T {
    const r = this.renderer, before = r.getRenderTarget();
    r.setRenderTarget(this.route === 'direct' ? null : this.target);
    try {
      return plain();
    } finally {
      r.setRenderTarget(before);
    }
  }

  /**
   * A graphics change applied to the bound run in play (the scene kit's applyGraphics, once its aware things have heard
   * the values, jtidy fix round 2): the warm in play (afterInPlay) starts, or the one under way goes on, when some kind
   * is new for the values now. No compile is needed for it. A change that lets a caster cast (the people's bodies on a
   * switch to High from Medium, by Custom shadows or keep-smooth's undo back up, or from Low on a device that draws every
   * preset direct) needs no new main program, so nothing compiles after it; one that does (the shadows turned on or off,
   * a new route) compiles too, and that compile joins this warm. Nothing when no kind is new (a same-tier change: Texture
   * quality, say): no step, no slice asked, nothing made, undefined returned. Before the run's first frame the build's
   * warms draw it all; while the Finish is lent the scene is the drawer's, not the run's (the graphics test sets its
   * record once it has given the Finish back). Returns what settles once the warm is done, as afterInPlay's. A change
   * while a compile in play is in flight (the people's kit landing late on a slow device) warms the depth kinds at
   * once, and the main kinds only once that compile has settled (stepPlayWarm, jtidy item 10). A change that turns the
   * shadows on or off, with the run's caster bound, waits for this warm before the frames draw it (holdShadows,
   * shadowswitch).
   */
  warmAfterChange(): Promise<void> | undefined {
    const scene = this.scene, camera = this.camera;
    if (scene === null || camera === null || !this.runDrawn || this.lent !== null) return undefined;
    this.holdShadows(); // the shadows turned on or off: the frames keep the switch they draw with till it is warm (shadowswitch)
    const r = this.renderer;
    if (this.playWarm === null && !this.waits() && this.shadowWarm.kinds(r, scene).length === 0 && this.mainWarm.kinds(r, scene, camera, this.warmInto()).length === 0) return undefined;
    return this.afterInPlay(scene, camera);
  }

  /**
   * A compile while the Finish is lent (lend, R6-7): the run's, whose kit came in meanwhile (the people's figures). Its
   * materials compile as the run draws them: for a render target on its passes route (any: a program's key reads only
   * whether it draws into one), for the canvas on its direct route, and with the shadow map switched as the run had it,
   * whatever the drawer has set. Nothing is drawn: the shadow warm draw is the run's scene's, at restore, never the
   * drawer's scene's, and the passes are the drawer's to warm meanwhile. A run lent in play: its promise, the one
   * returned, settles once the run's warms after restore are done (lentHold), so the people stay held through the lend.
   */
  private compileLent<T>(plain: () => T, held: FinishHold): T {
    const r = this.renderer;
    const before = r.getRenderTarget();
    const shadows = r.shadowMap.enabled;
    if (held.plan.route === 'direct') r.setRenderTarget(null);
    else r.setRenderTarget(this.scratch ??= new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }));
    r.shadowMap.enabled = held.shadows;
    try {
      const compiled = plain();
      if (held.runDrawn) this.countInFlight(compiled);
      this.lentCompiles.push(compiled);
      return held.runDrawn ? heldFor(compiled, this.heldTillRestore()) : compiled; // in play: its warm after restore is staged
    } finally {
      r.shadowMap.enabled = shadows;
      r.setRenderTarget(before);
    }
  }

  /**
   * compile's work for the binding in force, as steps, for a drawer that must keep the page painting meanwhile (the
   * graphics test on the title, R6-7): run them in order, each in a task of its own (an idle slice), awaiting what each
   * returns; the frames drawn after them compile nothing. The steps:
   * 1. `plain()` (compileAsync: the programs build off the page where the browser can) for the target the scene is drawn into.
   * 2. On the passes route while the passes are due: every pass's and the output pass's programs, through compileAsync
   *    too (compileQuads: the warm-up, every quad compiling and none drawing), noting each draw it stood for.
   * 3. Then each of those draws alone, a material into a kind of target once, in their order, one per idle slice
   *    (`slice`; the first in the step's own): its first draw, which on a cold driver builds its pipeline (warmQuad).
   *    Then, in one slice more, the warm-up itself (compile's), whose draws find all that built. It resolves once the
   *    warm-up is drawn, or once the Finish's lending has changed meanwhile (the drawer let it go, or a run took it):
   *    then it stops, and the passes stay due for the next compile.
   * 4. The shadow pass's warm draw of the bound scene, its main-pass programs ready by then: a kind of depth program a
   *    draw, one per slice, the first in the step's own (warmShadowsStaged); within the call where one kind is new.
   * A step finds the state as it is when it runs: one whose work is done meanwhile does nothing.
   */
  compileSteps(plain: () => Promise<unknown>, slice: () => Promise<void> = idleSlice): readonly (() => Promise<unknown> | void)[] {
    const r = this.renderer;
    const passesDue = (): boolean => this.current.route === 'passes' && this.passesDue;
    const seen: QuadDraw[] = [];
    return [
      () => {
        const before = r.getRenderTarget();
        if (this.current.route === 'passes') {
          if (this.target === null) this.make();
          r.setRenderTarget(this.target);
        }
        try {
          const compiled = plain();
          this.runCompiled = true;
          return compiled;
        } finally {
          r.setRenderTarget(before);
        }
      },
      () => (passesDue() ? this.compilePasses(seen) : undefined),
      () => (passesDue() ? this.warmPassesStaged(seen.splice(0), slice) : undefined),
      () => {
        this.runCompiled = true;
        return this.warmShadowsStaged(slice);
      },
    ];
  }

  /**
   * compileSteps' last step: the shadow pass's warm draw of the bound scene, a kind of depth program (depthKind) a draw,
   * the first now and each after in the next `slice`, so no slice builds more than one kind's (a link, then its
   * pipeline, at its first draw). With one kind new, or none, it is all done within the call, as ever, and returns
   * nothing. The later kinds stop once the lending is not the one it began under, or the binding has changed.
   */
  private warmShadowsStaged(slice: () => Promise<void>): Promise<void> | undefined {
    const r = this.renderer, scene = this.scene, camera = this.camera;
    if (scene === null || camera === null) return undefined;
    const kinds = this.shadowWarm.kinds(r, scene);
    if (kinds.length <= 1) {
      this.shadowWarm.warm(r, scene, camera);
      return undefined;
    }
    const lent = this.lent;
    this.shadowWarm.warm(r, scene, camera, kinds[0]);
    return (async () => {
      for (const kind of kinds.slice(1)) {
        await slice();
        if (this.lent !== lent || this.scene !== scene || this.camera !== camera) return;
        this.shadowWarm.warm(r, scene, camera, kind);
      }
    })();
  }

  /** The warm-up's programs, through compileAsync, none drawn, each draw noted in `seen` (compileSteps' second step). */
  private compilePasses(seen: QuadDraw[]): Promise<unknown> {
    const r = this.renderer;
    const before = r.getRenderTarget();
    try {
      return compileQuads(r, () => this.runWarmUp(), seen);
    } finally {
      r.setRenderTarget(before);
    }
  }

  /**
   * compileSteps' third step: each of `seen`'s draws alone, a material into a kind of target once, the first now and
   * each after in the next `slice`, then the warm-up in one slice more (see compileSteps). Stops, the passes still due,
   * once the lending is not the one it began under, the passes are no longer due, or `still` says no (the warm in play's
   * run is over); the 1 x 1 targets are freed.
   */
  private async warmPassesStaged(seen: readonly QuadDraw[], slice: () => Promise<void>, still: () => boolean = () => true): Promise<void> {
    const r = this.renderer;
    const lent = this.lent;
    const goOn = (): boolean => this.lent === lent && this.current.route === 'passes' && this.passesDue && still();
    const twins = new Map<string, THREE.WebGLRenderTarget>();
    const done = new Set<string>();
    let first = true;
    try {
      for (const d of seen) {
        if (d.target === null) continue;
        const key = `${d.material.uuid} ${targetKind(d.target)}`;
        if (done.has(key)) continue;
        done.add(key);
        if (!first) await slice();
        first = false;
        if (!goOn()) return;
        warmQuad(r, d, twins);
      }
      if (!first) await slice();
      if (!goOn()) return;
      const before = r.getRenderTarget();
      try {
        this.warmPasses();
      } finally {
        r.setRenderTarget(before);
      }
    } finally {
      for (const t of twins.values()) t.dispose();
    }
  }

  /** compile's warm-up of the passes and the output pass, into targets of their own (see compile). */
  private warmPasses(): void {
    this.frame = this.renderer.info.render.frame + 1;
    this.runWarmUp();
    if (!this.current.ao) this.freeAo(); // warmed, but unused: Medium never needs AO's buffers
    this.passesDue = false;
  }

  /**
   * Every pass once, whatever the plan, on the scene target (the one to come while a swap waits), and the output pass
   * into the 1 x 1 scratch.
   */
  private runWarmUp(): void {
    if (this.next === null && this.target === null) this.make();
    const target = this.next ?? this.target!;
    this.scratch ??= new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    const shown = this.swap !== null ? this.finishOn(target, this.swap, true) : target;
    const output = this.output!;
    output.renderToScreen = false;
    output.render(this.renderer, this.scratch, shown, 0, false);
  }

  /**
   * The build's warms (jank-yard), asked for by a compile before the bound run's first draw: at the end of the task in
   * progress (a microtask, so the rest of the build is in the scene, and no frame between), the shadow warm draw of what
   * is new since the compile's own (the systems built after it, the people's kit), then the main pass's warm draw
   * (gfx/mainWarm) of every kind not drawn yet: into a twin of the scene target on the passes route, one pixel of the
   * canvas on the direct; on the passes route, then, the output pass's first draw to the canvas (warmOutputOnCanvas).
   * compileAsync's programs still linking are waited on there, in the build. One ask a task; none
   * when the run has ended, another is bound or the Finish is lent by then. A throw (a context lost meanwhile) has no
   * one to hear it: the warms only build ahead, and a restored context builds its programs again as they are drawn. The
   * dev server warns of it, as it could be a bug in a warm.
   * None either once the run has drawn meanwhile: its frames are play, and a later compile's shadow warm is as before.
   */
  private warmBuild(): void {
    if (this.buildWarmAsked) return;
    const scene = this.scene, camera = this.camera;
    if (scene === null || camera === null) return;
    this.buildWarmAsked = true;
    queueMicrotask(() => {
      this.buildWarmAsked = false;
      if (this.scene !== scene || this.camera !== camera || this.lent !== null || this.runDrawn) return;
      const into = this.current.route === 'direct' ? null : this.target;
      try {
        this.shadowWarm.warm(this.renderer, scene, camera);
        if (this.current.route === 'direct' || into !== null) this.mainWarm.warm(this.renderer, scene, camera, into);
        if (into !== null) this.warmOutputOnCanvas(into);
      } catch (e) {
        // As warmShadowsAfter's: nothing to do. But a bug in a warm would bring the cold first frame back unseen, so
        // the dev server says so (jank-yard review, Minor 6); a production build says nothing.
        if (import.meta.env.DEV) console.warn('[shiftwall] the build\'s warm draw threw: its programs build at their first draw', e);
      }
    });
  }

  /**
   * The output pass's draw to the canvas, at the build's end on the passes route (warmBuild; jtidy review 1, Important 3):
   * compile's warm-up draws it into the 1 x 1 scratch, a target of another format than the canvas, so its pipeline for
   * the canvas was built at the run's first frame. One pixel of the canvas, scissored, as the direct route's main warm
   * draws its own (the first frame draws the canvas whole after it), of `shown`, the scene target; a round trip after,
   * as MainWarm's; the scissor, its test, the viewport, the render target and the pass's own switch put back, whatever
   * happens.
   */
  private warmOutputOnCanvas(shown: THREE.WebGLRenderTarget): void {
    const r = this.renderer, output = this.output;
    if (output === null) return;
    const before = r.getRenderTarget(), toScreen = output.renderToScreen, scissorTest = r.getScissorTest();
    const scissor = r.getScissor(new THREE.Vector4()), viewport = r.getViewport(new THREE.Vector4());
    try {
      r.setRenderTarget(null);
      r.setScissor(0, 0, 1, 1);
      r.setScissorTest(true);
      output.renderToScreen = true;
      output.render(r, shown, shown, 0, false);
      r.getContext().getError(); // the GPU process has built what the draw needed
    } finally {
      output.renderToScreen = toScreen;
      r.setScissor(scissor);
      r.setScissorTest(scissorTest);
      r.setViewport(viewport);
      r.setRenderTarget(before);
    }
  }

  /**
   * The shadow pass's warm draw of the bound scene, while the shadows are on (R3-15): `now` (a run's first compile) or
   * when `compiled` is no promise, within the call; else once it resolves, if the same run is still bound (fix 2), or
   * at restore if it resolved while that run had the Finish lent (fix round 1, I-1). In play it is not drawn here but
   * staged with the main pass's, a kind a step (afterInPlay, jtidy item 8). Returns what settles once those are done
   * (never rejecting), or undefined when there are none to wait on.
   */
  private warmShadowsAfter(compiled: unknown, now: boolean): PromiseLike<unknown> | undefined {
    const scene = this.scene, camera = this.camera;
    if (scene === null || camera === null) return undefined;
    if (now || !isPromise(compiled)) return this.warmShadowsNow(scene, camera);
    return compiled
      .then(() => {
        if (this.scene === scene && this.camera === camera) return this.warmShadowsNow(scene, camera);
        // In flight when the Finish was lent (the people's kit, as Test again begins): the run's, warmed at restore.
        if (this.lent?.bound?.scene === scene && this.lent.bound.camera === camera) {
          this.lentCompiles.push(true);
          return this.heldTillRestore();
        }
        return undefined;
      }, () => {}) // a rejection is the caller's to hear (its fallback compiles again, plainly): this one is handled
      // A throw from the warm draw itself (a context lost between the compile and the warm) has no one to hear it: the
      // warm only builds programs ahead, and a restored context builds its programs again as they are drawn.
      .then(undefined, () => {}); // (a PromiseLike: no catch)
  }

  /**
   * warmShadowsAfter's warms for the bound `scene` and `camera`: before the run's first frame, the shadow pass's warm
   * draw of every new kind, within the call; in play, the warm in play (afterInPlay), which stages it.
   */
  private warmShadowsNow(scene: THREE.Scene, camera: THREE.PerspectiveCamera): Promise<void> | undefined {
    if (!this.runDrawn) this.shadowWarm.warm(this.renderer, scene, camera);
    return this.afterInPlay(scene, camera, true);
  }

  /**
   * After a compile of the bound run's in play, its programs built (the people's kit landing after the first frame, C8;
   * a menu's change; before the first frame the build's warm draws it, warmBuild), or a graphics change that no compile
   * follows (warmAfterChange): the shadow pass's warm draw
   * (gfx/shadowWarm) of each depth kind not drawn yet, while the shadows are on, then on the passes route while the
   * passes are due (passesDue: a new route, a restored context) their warm-up as compileSteps stages it, once no compile
   * is in flight (their compile in a step, then each of its draws alone a slice, then the warm-up in a slice more:
   * switchfix Fix 3), then the main pass's (gfx/mainWarm) of
   * each kind not drawn yet, one kind a step (ShadowWarm.warm's and MainWarm.warm's `kind`), so no step builds more than
   * one kind's program and pipeline, several landing together never stack in one, and a person's first frame builds
   * none at its draw (jtidy, item 8). The depth draws go to ShadowWarm's own target. On the passes route a step is an idle slice
   * (idleSlice's, as warmShadowsStaged's), drawn into the scene target's twin; out of play a slice takes up to 4 steps
   * (askSlice, ruling 4). On the direct route it is the start of a frame drawn (warmAtFrameStart; a held redraw's takes
   * a batch of steps, heldbatch), before the frame's own draw: its pixel is the canvas's, and between frames a frame
   * the frame-rate limit or a held view skips would show the canvas cleared but for that pixel; within the frame, the
   * frame then draws the canvas whole. Each step draws the first kind still new then, so a kind is drawn once, and one
   * new since (a second compile in play joins the warm under way) is drawn too. Returns what settles once no kind is
   * left (compile's promise waits on it, and the people's hold on that), or the warm is dropped: a run ended or another
   * bound, or a warm that throws (its programs then build at their first draw, as the build's). While the Finish is lent
   * it waits; restore carries it on, in a slice. Undefined before the run's first frame.
   *
   * A compile awaited while no frame is drawn (the look pages between a show and its shots, a hidden tab, a run stopped)
   * settles all the same (compilehole item 1). `waited`: a compile waits on what it returns (warmShadowsNow). On the
   * direct route an idle slice is then kept asked (askSlice), which takes nothing while the frames come, and once they
   * have stopped (quietOnDirect) takes the depth kinds, up to 4 a slice, and lets the waiters go once only the canvas's
   * main kinds are left (letGo): those a frame's start alone may draw, as before. On the direct route a
   * job with nothing to do (no kind new, no swap waiting) is never made: undefined, at once.
   */
  private afterInPlay(scene: THREE.Scene, camera: THREE.PerspectiveCamera, waited = false): Promise<void> | undefined {
    if (!this.runDrawn) return undefined;
    let job = this.playWarm;
    if (job === null || job.scene !== scene || job.camera !== camera) {
      this.endPlayWarm();
      if (this.idleOnDirect(scene, camera)) return undefined;
      job = { scene, camera, sliceAsked: false, parked: false, passes: 0, quads: [], done: deferred(), waited: false, quiet: null };
      this.playWarm = job;
    }
    job.parked = false; // what joins may bring a depth kind new: the next step looks again
    if (waited) job.waited = true;
    this.carryOn(job);
    return job.done.settled;
  }

  /**
   * Whether a warm in play on the direct route would have nothing to do (compilehole, the trace's fix ii): no swap
   * waits, and no depth kind nor main kind is new. Its compile then waits on no frame.
   */
  private idleOnDirect(scene: THREE.Scene, camera: THREE.Camera): boolean {
    return this.current.route === 'direct' && !this.waits() && this.shadowWarm.kinds(this.renderer, scene).length === 0
      && this.mainWarm.kinds(this.renderer, scene, camera, null).length === 0;
  }

  /**
   * `job`'s next step asked for in an idle slice (askSlice): on the passes route, and on the direct route while a compile
   * waits on it (its watch); else the next frame's start takes it. None while the Finish is lent: restore asks.
   */
  private carryOn(job: PlayWarm): void {
    if (this.lent === null && (this.current.route === 'passes' || job.waited)) this.askSlice(job);
  }

  /**
   * The next steps of `job` in the page's next idle slice, once. Ruling 4 (switchfix): a slice takes PLAY_KINDS_A_SLICE
   * kinds while the frames are in play (framesInPlay), else up to IDLE_KINDS_A_SLICE, none more once less than
   * SLICE_LEFT_MS of it is left; then it asks for the next. On the direct route a frame's start takes each kind, and in
   * play a slice takes none and draws nothing (a swap's alone: stepPlayWarm); while a compile waits on the job (its
   * watch) it asks again, WATCH_POLL_MS on at the soonest where the browser has no idle callbacks, so once the frames
   * have stopped (quietOnDirect) a slice takes the depth kinds, up to 4, and lets the waiters go (compilehole item 1).
   * Till then, with no swap waiting, it looks at nothing but the clock: no traversal a frame for the watch.
   */
  private askSlice(job: PlayWarm, poll = 0): void {
    if (job.sliceAsked) return;
    job.sliceAsked = true;
    void idleDeadline(poll).then((slice) => {
      job.sliceAsked = false;
      const inPlay = this.framesInPlay();
      // On the direct route a slice works only once the frames have stopped (quietOnDirect): one slow frame or long task
      // in play is play still, and letting the compile go then would draw a person cold. The passes route keeps ruling
      // 4's whole rule.
      const idle = this.current.route === 'direct' ? this.quietOnDirect(job) : !inPlay;
      if (idle || this.current.route === 'passes' || this.waits()) {
        const most = inPlay ? PLAY_KINDS_A_SLICE : IDLE_KINDS_A_SLICE;
        for (let n = 1; this.stepPlayWarm(job, true, idle); n++) {
          if (n >= most || (slice !== undefined && slice.timeRemaining() < SLICE_LEFT_MS)) return this.askSlice(job);
        }
      }
      const watched = this.playWarm === job && job.waited && !job.parked && this.lent === null && this.current.route === 'direct';
      if (watched) this.askSlice(job, WATCH_POLL_MS);
    });
  }

  /**
   * Whether the frames have stopped, for the watch on the direct route (compilehole item 1; review 1, I1): a slice found
   * no frame begun for NO_PLAY_GAP_MS, and this one, QUIET_CONFIRM_MS or more after it, finds none begun since. The
   * gap alone is not enough: a frame that ran long (its start is drawnAt), or a long task after one, opens it in play,
   * and the next frame begins before the confirm. The look page, a stopped run and a hidden tab draw none: there it
   * holds.
   */
  private quietOnDirect(job: PlayWarm): boolean {
    const now = this.now();
    if (now - this.drawnAt < NO_PLAY_GAP_MS) {
      job.quiet = null;
      return false;
    }
    if (job.quiet === null || job.quiet.from !== this.drawnAt) {
      job.quiet = { at: now, from: this.drawnAt }; // seen once: a frame may begin yet
      return false;
    }
    return now - job.quiet.at >= QUIET_CONFIRM_MS;
  }

  /**
   * A frame's start (draw): on the direct route, the warm in play's next step, within the frame; on the passes route,
   * its next idle slice asked for, should none be (after a lend, or a route changed). Nothing when no warm is under way.
   *
   * heldbatch (follow-up #83): on the direct route a held redraw's start (the paused menu's, every HELD_REDRAW_MS: no
   * frame of play by the gap rule, framesInPlay) takes steps in a loop, each within the frame as one is, till
   * HELD_KINDS_A_FRAME are taken or its warm has run HELD_FRAME_BUDGET_MS on the Finish's clock (now), whichever comes
   * first: High to Low's 97 canvas kinds in about 7 redraws, not 97. A frame of play takes one, as ever, and so does one
   * the game says is of play (`play`: gfx/inPlay's word), whatever its gap: the first after Resume can come 200 ms or
   * more after the last held redraw, and the gap alone reads it as another (switchfix review 1, M2). Nothing is made
   * for it.
   */
  private warmAtFrameStart(play: boolean): void {
    const job = this.playWarm;
    if (job === null || this.lent !== null || job.parked) return;
    if (this.current.route !== 'direct') {
      this.askSlice(job);
      return;
    }
    if (play || this.framesInPlay()) {
      this.stepPlayWarm(job, false);
      return;
    }
    const from = this.now();
    for (let n = 0; n < HELD_KINDS_A_FRAME; n++) {
      if (!this.stepPlayWarm(job, false) || this.now() - from >= HELD_FRAME_BUDGET_MS) return;
    }
  }

  /**
   * One step of the warm in play (afterInPlay): the first depth kind still new, else a stage of the passes' warm-up
   * while they are due (passesStaged), else the first main kind still new, then the next step asked for, or the end once
   * none is left. While a compile in play is in flight (compiling), no pass and no main kind is drawn: its draw would
   * wait on a program still compiling. The job waits instead (parked), asking nothing, and the last compile to settle
   * carries it on (countInFlight). The passes' compile and their staged draws count as in flight too, so the main kinds
   * wait for them. Depth kinds still step: the async compile never builds them (jtidy item 10).
   *
   * The kinds are those the plan draws: a swap waiting (apply) is warmed for, its main kinds into a twin of the target
   * to come, or the canvas. Once none is left and no compile is in flight, the swap (adopt) comes in that slice; on the
   * direct route, whose steps are a frame's start's (`inSlice` false), in a slice asked for it, never in a frame; and
   * then the job ends. On the direct route a slice takes no main kind, its pixel being the canvas's; once the frames have
   * stopped (`idle`: quietOnDirect) it takes the depth kinds, which draw into ShadowWarm's own target, and once only main kinds are
   * left lets the waiters go (letGo, compilehole item 1). True when, in a slice or at a frame's start on the direct
   * route, a kind was drawn and another is new still: the slice's caller takes the next step or asks for the next slice
   * (askSlice, ruling 4); a held redraw's start takes the next, and a frame of play's none (warmAtFrameStart, heldbatch).
   */
  private stepPlayWarm(job: PlayWarm, inSlice: boolean, idle = false): boolean {
    if (this.playWarm !== job || this.lent !== null) return false;
    if (this.scene !== job.scene || this.camera !== job.camera) {
      this.endPlayWarm();
      return false;
    }
    const r = this.renderer, { scene, camera } = job;
    const draws = !inSlice || this.current.route === 'passes'; // a step may draw a kind here
    const depth = this.shadowWarm.kinds(r, scene);
    let more: boolean; // a kind still new after this step's
    try {
      if (depth.length > 0) {
        if (!draws && !idle) return false;
        this.shadowWarm.warm(r, scene, camera, depth[0]);
        more = depth.length > 1 || this.passesStaged(job) || this.mainWarm.kinds(r, scene, camera, this.warmInto()).length > 0;
      } else if (this.passesStaged(job) && (this.compiling > 0 || this.stagePasses(job))) {
        job.parked = true; // a compile or its stage is in flight: once it settles, the job goes on
        return false;
      } else { // the main kinds: a stage that threw at once (stagePasses false) is passed over in this step (review 1, Minor 1)
        const into = this.warmInto();
        const kinds = this.mainWarm.kinds(r, scene, camera, into);
        if (kinds.length > 0 && !draws) {
          if (idle) this.letGo(job); // no frame comes to draw them: what waits goes on, and the frames take them as they come
          return false;
        }
        if (kinds.length > 0 && this.compiling > 0) {
          job.parked = true; // a compile in flight may still be building them: the last to settle carries the job on
          return false;
        }
        more = kinds.length > 1;
        if (kinds.length > 0) {
          // In play one kind runs per frame or slice. Waiting on each draw stalls the page on every cold pipeline.
          // The final draw's round trip covers them all before the swap. Held redraws and idle batches still wait
          // per kind so their time budgets include driver work.
          const wait = !more || !this.framesInPlay();
          // A held shadow switch needs unlit programs looked up under the new lights (compileHeld).
          this.mainWarm.warm(r, scene, camera, into, kinds[0], this.heldShadows !== null, wait);
        }
      }
      // The last outstanding kind can disappear between steps (a scene edit or a change back to a warm target).
      if (!more) this.mainWarm.waitForDraws(r);
    } catch (e) {
      if (import.meta.env.DEV) console.warn('[shiftwall] a warm draw in play threw: its programs build at their first draw', e);
      this.endPlayWarm();
      return false;
    }
    if (more) {
      if (inSlice || this.current.route === 'direct') return true; // a held redraw's start takes the next (warmAtFrameStart)
      this.askSlice(job);
      return false;
    }
    if (this.waits() && this.compiling > 0) {
      job.parked = true; // the plan's frames need the programs still compiling: the last to settle carries the job on
      return false;
    }
    if (this.waits() && !inSlice) {
      this.askSlice(job); // the swap in a slice of its own, never in a frame
      return false;
    }
    this.adopt();
    this.endPlayWarm();
    return false;
  }

  /** Whether `job` has a stage of the passes' warm-up still to take: on the passes route, while they are due (Fix 3). */
  private passesStaged(job: PlayWarm): boolean {
    return this.current.route === 'passes' && this.passesDue && job.passes < 2;
  }

  /**
   * `job`'s next stage of the passes' warm-up, counted in flight (countInFlight) so the job waits on it: their programs'
   * compile (compilePasses: compileAsync, none drawn), or once that has settled each of its draws alone, the first in
   * this slice and one a slice after, then the warm-up in a slice more (warmPassesStaged), while `job` is the warm in
   * play still. A throw from either is a step's: the passes stay due, and the job goes on to the main kinds. True when
   * the stage is in flight (the job then waits on it); false when it threw at once, so nothing would carry the job on.
   */
  private stagePasses(job: PlayWarm): boolean {
    const staged = (): boolean => this.playWarm === job && this.scene === job.scene;
    const said = (e: unknown): void => {
      if (import.meta.env.DEV) console.warn('[shiftwall] the passes\' warm in play threw: their programs build at their first draw', e);
    };
    try {
      const stage = job.passes === 0 ? this.compilePasses(job.quads) : this.warmPassesStaged(job.quads.splice(0), idleSlice, staged);
      job.passes = job.passes === 0 ? 1 : 2;
      this.countInFlight(Promise.resolve(stage).then(undefined, said));
      return true;
    } catch (e) {
      job.passes = 2;
      said(e);
      return false;
    }
  }

  /**
   * What the warm in play's main kinds are drawn for (MainWarm.warm's `into`, whose kind its record is kept by): the
   * plan's, a swap waiting or not: the canvas on the direct route, else the scene target to come (next), or the one
   * drawn, made if missing.
   */
  private warmInto(): THREE.WebGLRenderTarget | null {
    if (this.current.route === 'direct') return null;
    if (this.next !== null) return this.next;
    if (this.target === null) this.make();
    return this.target;
  }

  /**
   * Counts `compiled`, a compile's in play, while it is in flight (compiling), when it is a promise. Whether it
   * resolves or rejects, it is counted out once, and the last to settle carries on a warm in play that waits for it
   * (parked): on the passes route at the next idle slice, on the direct route at the next frame's start, or its watch's
   * slice while a compile waits on it (carryOn). One counted before a restored context counts out of nothing (era).
   */
  private countInFlight(compiled: unknown): void {
    if (!isPromise(compiled)) return;
    this.compiling++;
    const era = this.era;
    const settled = (): void => {
      if (era !== this.era || --this.compiling > 0) return; // one of a lost context's counts out of nothing (contextRestored)
      const job = this.playWarm;
      if (job === null || !job.parked) return;
      job.parked = false;
      this.carryOn(job);
    };
    compiled.then(settled, settled);
  }

  /** The warm in play is over, or dropped: what waits on it goes on. */
  private endPlayWarm(): void {
    const job = this.playWarm;
    if (job === null) return;
    this.playWarm = null;
    job.done.settle();
  }

  /**
   * What waits on `job` goes on, and the job is kept for the frames (compilehole item 1): on the direct route once the
   * frames have stopped (quietOnDirect), only the canvas's main kinds are left, which a frame's start alone may draw.
   * What joins it after waits on a new `done`.
   */
  private letGo(job: PlayWarm): void {
    job.done.settle();
    job.done = deferred();
    job.waited = false;
  }

  /** What a compile of the run's while lent waits on (lentHold). */
  private heldTillRestore(): Promise<void> {
    return (this.lentHold ??= deferred()).settled;
  }

  /** The lending is over without the run's warms after restore: what waits on it goes on. */
  private endLentHold(): void {
    const hold = this.lentHold;
    this.lentHold = null;
    hold?.settle();
  }

  /**
   * Makes what the passes route needs and is missing: the scene target (again, when its samples or type no longer match
   * the plan; while a swap waits, the one drawn is kept: stage makes the one to come), the passes' two targets and the
   * output pass.
   */
  private make(): void {
    // The passes route is half-float only since R4-A2: a device without half-float targets draws direct (finishPlan), so
    // make never runs for it, and there is no 8-bit scene target.
    if (this.chain === null) {
      this.chain = this.makeChain();
      this.passesDue = true; // new programs: the next compile builds them
    }
    const t = this.target;
    if (!this.pending && (t === null || t.samples !== this.current.samples || t.texture.type !== THREE.HalfFloatType)) {
      t?.dispose(); // its depth texture too: three frees the one a target owns
      this.target = this.sceneTargetOf(this.current);
      // GTAO rebuilds the normals from the depth (no normal texture): it never draws the scene itself (R3-2).
      this.chain.gtao.setGBuffer(this.target.depthTexture!);
    }
    if (this.swap === null) {
      this.swap = [this.single(), this.single()];
      this.sizePasses();
    }
    if (this.output === null) {
      this.output = numberDraws(new OutputPass(), () => this.numbered());
      this.passesDue = true;
    }
  }

  /**
   * The finishing passes, each drawing through a NumberedQuad (R3-12). GTAO holds the bound run's scene and camera, or
   * else a stand-in (unbind puts it back): it reads only the camera, at each draw. It is made reading a depth texture (a
   * stand-in until make() hands it the scene target's), so it never makes buffers to draw the scene's normals and depth
   * into.
   */
  private makeChain(): Chain {
    const number = (): void => this.numbered();
    const depth = { depthTexture: new THREE.DepthTexture(1, 1) };
    const gtao = numberDraws(new GTAOPass(this.scene ?? this.standIn.scene, this.camera ?? this.standIn.camera, 1, 1, depth), number);
    gtao.output = GTAOPass.OUTPUT.Off; // the combine pass multiplies it in
    gtao.updateGtaoMaterial(FINISH_LOOK.ao);
    gtao.updatePdMaterial(FINISH_LOOK.denoise);
    seedPdNoise(gtao, SEED); // C30: the same noise every load
    const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    white.needsUpdate = true;
    const combine = combinePass(white, number);
    const { strength, radius, threshold } = FINISH_LOOK.bloom;
    const bloom = numberDraws(new UnrealBloomPass(new THREE.Vector2(1, 1), strength, radius, threshold), number);
    const grade = gradePass(number);
    return { gtao, combine, bloom, grade, white, shown: { ao: gtao, bloom, grade } };
  }

  /**
   * A scene target for `plan`: half-float, its samples, with a depth texture, which GTAO reads (R3-2), resolved from the
   * samples only while AO runs (switchPasses).
   */
  private sceneTargetOf(plan: FinishPlan): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.HalfFloatType, samples: plan.samples, depthBuffer: true, depthTexture: new THREE.DepthTexture(this.width, this.height),
      resolveDepthBuffer: plan.ao, colorSpace: THREE.NoColorSpace,
    });
  }

  private single(): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(this.width, this.height, { type: THREE.HalfFloatType, depthBuffer: false });
  }

  /** Frees every render target; the passes and the output pass stay. */
  private free(): void {
    this.target?.dispose();
    this.target = null;
    this.freeSwap();
    this.scratch?.dispose();
    this.scratch = null;
  }

  /** Frees the swap targets and the passes' own buffers (three makes those again if a pass runs once more). */
  private freeSwap(): void {
    this.swap?.[0].dispose();
    this.swap?.[1].dispose();
    this.swap = null;
    const c = this.chain;
    if (c === null) return;
    c.gtao.gtaoRenderTarget.dispose();
    c.gtao.pdRenderTarget.dispose();
    this.aoHeld = false;
    const bloom = c.bloom;
    for (const t of [bloom.renderTargetBright, ...bloom.renderTargetsHorizontal, ...bloom.renderTargetsVertical]) t.dispose();
  }
}

/**
 * idleSlice's slice (gfx/startup), under its rules, resolved with its deadline: the page's next idle slice with
 * WARM_STEP_MIN_IDLE_MS left, at the latest IDLE_SLICE_WAIT_MS from the asking, or a task `poll` ms on, with none, where
 * the browser has no idle callbacks (the watch's WATCH_POLL_MS: askSlice). The warm in play reads how much of it is
 * left (askSlice, ruling 4).
 */
function idleDeadline(poll = 0): Promise<IdleSlice | undefined> {
  return new Promise((go) => {
    if (typeof requestIdleCallback !== 'function') {
      setTimeout(() => go(undefined), poll);
      return;
    }
    const asked = performance.now();
    const wait = (): void => {
      const timeout = Math.max(1, IDLE_SLICE_WAIT_MS - (performance.now() - asked));
      requestIdleCallback((d) => (d.didTimeout || d.timeRemaining() >= WARM_STEP_MIN_IDLE_MS ? go(d) : wait()), { timeout });
    };
    wait();
  });
}
