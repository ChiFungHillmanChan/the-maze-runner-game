import * as THREE from 'three';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { DIRECT_PLAN, type FinishPlan } from './finishPlan';

// The frame's finish (ruling R1): our own pass runner, not EffectComposer, which multisamples both of its buffers. One
// per renderer, for the session (R9): its pass materials compile once, and a run's end frees only its render targets.
// The scene kit draws and compiles its scene through it (SceneKit.draw and compile). On the direct route (Low) it makes
// no render target at all, and the scene is drawn straight to the canvas. On the passes route the scene is drawn into
// the scene target, which alone is multisampled, with Smoothing's samples (R6: the WebGL context never is), and
// OutputPass then draws it to the canvas. Task 3's passes run between the two, on two single-sample targets made here.
// Nothing is made in a frame but a target that is missing (after a restored context).

/** Whether the device can draw into half-float targets: EXT_color_buffer_float or EXT_color_buffer_half_float. */
export function floatTargets(renderer: THREE.WebGLRenderer): boolean {
  return renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
}

const finishes = new WeakMap<THREE.WebGLRenderer, Finish>();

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
  private target: THREE.WebGLRenderTarget | null = null;
  /** The passes' two single-sample half-float targets to ping-pong on (Task 3): on the passes route, half-float only. */
  private swap: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] | null = null;
  /** 1 x 1: compile draws the output pass into it, so a compile never touches the canvas. */
  private scratch: THREE.WebGLRenderTarget | null = null;
  /** Made the first time the passes route is taken, and kept for the session (R9). */
  private output: OutputPass | null = null;
  /** The drawing buffer's size in pixels, never under 1 x 1. */
  private width = 1;
  private height = 1;
  /** The run's scene and camera, for the passes that draw the scene again (Task 3); null while unbound. */
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  /** The frame being drawn's number (info.render.frame), which every draw in it is numbered as: see draw. */
  private frame = 0;

  private constructor(private readonly renderer: THREE.WebGLRenderer) {}

  /** The plan in force: what apply was last handed. */
  get plan(): FinishPlan {
    return this.current;
  }

  /** The target the scene is drawn into; null on the direct route. */
  get sceneTarget(): THREE.WebGLRenderTarget | null {
    return this.target;
  }

  /** A run's scene and camera are drawn from now on (createScene). */
  bind(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    this.scene = scene;
    this.camera = camera;
  }

  /** The run is over: frees every render target, and keeps the pass materials and the plan for the next run. */
  unbind(): void {
    this.free();
    this.scene = null;
    this.camera = null;
  }

  /** Takes `plan` from now on, making or freeing what it needs. True when the route changed, so the shaders must be recompiled. */
  apply(plan: FinishPlan): boolean {
    const rerouted = plan.route !== this.current.route;
    this.current = plan;
    if (plan.route === 'direct') this.free();
    else this.make();
    return rerouted;
  }

  /** The drawing buffer is `width` x `height` pixels now: every target follows it, at 1 x 1 at the least. */
  setSize(width: number, height: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    if (this.current.route === 'direct') return;
    this.make(); // after a restored context, the targets are made again here or on the next draw (R2-3)
    this.target!.setSize(this.width, this.height);
    if (this.swap !== null) {
      this.swap[0].setSize(this.width, this.height);
      this.swap[1].setSize(this.width, this.height);
    }
  }

  /**
   * The graphics context came back: every target is dropped, not disposed, as its GL objects went with the lost context.
   * The next setSize or draw makes them again, on the same route. The pass materials compile again as three finds them new.
   */
  contextRestored(): void {
    this.target = null;
    this.swap = null;
    this.scratch = null;
  }

  /**
   * Draws one frame: `drawScene()` draws the scene to wherever the renderer points now, the canvas on the direct route
   * and the scene target on the passes route, and the output pass follows. However many draws it takes, it is one frame
   * (R12-8): the counts are reset once at its start (info.autoReset is off meanwhile), and every draw in it, the scene's,
   * the output pass's and any later pass's, is numbered as the same frame, one more than the last. three updates
   * geometry, instance matrices and skeletons once per number, so a pass that draws the scene again sees this frame's
   * figures, not the last one's. FrameStats and the bench count frames as before. Nothing carries over from frame to
   * frame (story rule 1).
   */
  draw(drawScene: () => void): void {
    const info = this.renderer.info; // read each frame: a restored context makes a new one
    const autoReset = info.autoReset;
    this.frame = info.render.frame + 1;
    info.autoReset = false;
    info.reset();
    try {
      this.drawFrame(drawScene);
    } finally {
      info.render.frame = this.frame;
      info.autoReset = autoReset;
    }
  }

  private drawFrame(drawScene: () => void): void {
    if (this.current.route === 'direct') {
      this.numbered();
      drawScene();
      return;
    }
    if (this.target === null) this.make();
    const r = this.renderer;
    const target = this.target!;
    r.setRenderTarget(target);
    try {
      this.numbered();
      drawScene();
    } catch (e) {
      r.setRenderTarget(null); // or whatever draws next would draw into the scene target unawares
      throw e;
    }
    const output = this.output!;
    output.renderToScreen = true;
    this.numbered();
    output.render(r, target, target, 0, false); // to the screen: the write buffer is not used
  }

  /** The next draw is numbered as this frame: three counts one more at each render, before it updates anything. */
  private numbered(): void {
    this.renderer.info.render.frame = this.frame - 1;
  }

  /**
   * Compiles for the target the scene is drawn into: `plain()` compiles the scene's materials for wherever the renderer
   * points now (the scene target on the passes route), and the output pass's program is then compiled by drawing it
   * once into a 1 x 1 scratch target, so nothing reaches the canvas. All of it runs within the call, and what `plain()`
   * returns comes back as it is: compileAsync's promise, say. A throw from it escapes, the render target put back.
   */
  compile<T>(plain: () => T): T {
    if (this.current.route === 'direct') return plain();
    if (this.target === null) this.make();
    const r = this.renderer;
    const target = this.target!;
    const before = r.getRenderTarget();
    this.scratch ??= new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    r.setRenderTarget(target);
    try {
      const compiled = plain();
      // The output pass's program, compiled by drawing it once into the scratch target: nothing reaches the canvas.
      const output = this.output!;
      output.renderToScreen = false;
      output.render(r, this.scratch, target, 0, false);
      return compiled;
    } finally {
      r.setRenderTarget(before);
    }
  }

  /**
   * Makes what the passes route needs and is missing: the scene target (again, when its samples or type no longer match
   * the plan), the passes' two targets and the output pass.
   */
  private make(): void {
    const { samples, float } = this.current;
    const type = float ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const t = this.target;
    if (t === null || t.samples !== samples || t.texture.type !== type) {
      t?.dispose();
      // A depth buffer, but no depth texture and no depth resolve: nothing reads it, and GTAO draws its own. 8-bit is
      // stored as sRGB, so the night's darks keep their steps (no banding).
      this.target = new THREE.WebGLRenderTarget(this.width, this.height, {
        type, samples, depthBuffer: true, resolveDepthBuffer: false, colorSpace: float ? THREE.NoColorSpace : THREE.SRGBColorSpace,
      });
    }
    if (float && this.swap === null) this.swap = [this.single(), this.single()];
    if (!float && this.swap !== null) this.freeSwap();
    this.output ??= new OutputPass();
  }

  private single(): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(this.width, this.height, { type: THREE.HalfFloatType, depthBuffer: false });
  }

  /** Frees every render target; the output pass stays. */
  private free(): void {
    this.target?.dispose();
    this.target = null;
    this.freeSwap();
    this.scratch?.dispose();
    this.scratch = null;
  }

  private freeSwap(): void {
    this.swap?.[0].dispose();
    this.swap?.[1].dispose();
    this.swap = null;
  }
}
