import * as THREE from 'three';
import { fakeGl } from './fakeGl';

/**
 * The smallest stand-in for a WebGLRenderer that createScene and the Finish run on in Node: a canvas (domElement) with
 * a `parent` container and its event listeners, the pixel ratio and size (and the drawing buffer they make), the shadow
 * map's switch, the render target in use, and a render, compile and compileAsync that record what they were asked. A
 * render counts a frame and, with autoReset on, resets the counts (and counts one draw call), as three's does; compileAsync compiles at once
 * through `this.compile` and resolves with the scene, as three 0.187's does. The clear colour, alpha and autoClear are
 * kept for three's passes (gfx/finish), and each clear is recorded. `float`: whether the device can draw into
 * half-float targets (EXT_color_buffer_float). Its GL context and three's own WebGLState on it (getContext, state,
 * `glFake`: see fakeGl) are made the first time one is asked for, and the scissor test is three's setScissorTest.
 */
export function fakeRenderer(opts: { parent?: unknown; float?: boolean } = {}) {
  const float = opts.float ?? true;
  let ratio = 1;
  let width = 300, height = 150; // a canvas's size before anything sizes it
  let target: THREE.WebGLRenderTarget | null = null;
  /** Each setPixelRatio, and each setSize as [width, height] in CSS px. */
  const sets: number[] = [];
  const sizes: Array<[number, number]> = [];
  /**
   * Each render: what was drawn with which camera, into which target (null: the canvas), as which info.render.frame;
   * and for a mesh (a pass's full-screen quad), its material and its uniforms' values as they were at that draw.
   */
  const draws: {
    scene: THREE.Object3D; camera: THREE.Camera; target: THREE.WebGLRenderTarget | null; frame: number;
    material?: THREE.Material; uniforms?: Record<string, unknown>;
  }[] = [];
  /** Each compile: the target in use while it ran. */
  const compiles: (THREE.WebGLRenderTarget | null)[] = [];
  /** Each compileAsync: the target in use when it was called, and in compileAsyncOf what it was asked to compile. */
  const compileAsyncs: (THREE.WebGLRenderTarget | null)[] = [];
  const compileAsyncOf: THREE.Object3D[] = [];
  /** Each clear: the target in use (null: the canvas). */
  const clears: (THREE.WebGLRenderTarget | null)[] = [];
  const clearColor = new THREE.Color(0x000000);
  let clearAlpha = 1;
  let scissorTest = false;
  /** The scissor box and the viewport, in CSS px, as three's setters keep them; and at each render, the scissor box when the test is on. */
  const scissor = new THREE.Vector4(0, 0, 300, 150), viewport = new THREE.Vector4(0, 0, 300, 150);
  const scissors: (number[] | null)[] = [];
  const box = (v: THREE.Vector4, x: number | THREE.Vector4, y?: number, w?: number, h?: number): void => {
    if (typeof x === 'number') v.set(x, y!, w!, h!);
    else v.copy(x);
  };
  let glMade: ReturnType<typeof fakeGl> | null = null;
  const glFake = (): ReturnType<typeof fakeGl> => glMade ??= fakeGl(() => target, () => draws.length);
  const listeners = new Map<string, Set<() => void>>();
  const info = { autoReset: true, resets: 0, reset() { info.resets++; info.render.calls = 0; }, render: { frame: 0, calls: 0, triangles: 0 } };
  const renderer = {
    domElement: {
      parentElement: opts.parent ?? null,
      addEventListener: (type: string, fn: () => void) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: () => void) => { listeners.get(type)?.delete(fn); },
    },
    getPixelRatio: () => ratio,
    setPixelRatio: (r: number) => { ratio = r; sets.push(r); },
    setSize: (w: number, h: number) => { width = w; height = h; sizes.push([w, h]); },
    getDrawingBufferSize: (v: THREE.Vector2) => v.set(width * ratio, height * ratio).floor(),
    shadowMap: { enabled: false },
    extensions: { has: (name: string) => float && name === 'EXT_color_buffer_float' },
    info,
    getContext: () => glFake().gl,
    get state() { return glFake().state; },
    getScissorTest: () => scissorTest,
    setScissorTest: (on: boolean) => { scissorTest = on; glFake().state.setScissorTest(on); },
    getScissor: (v: THREE.Vector4) => v.copy(scissor),
    setScissor: (x: number | THREE.Vector4, y?: number, w?: number, h?: number) => box(scissor, x, y, w, h),
    getViewport: (v: THREE.Vector4) => v.copy(viewport),
    setViewport: (x: number | THREE.Vector4, y?: number, w?: number, h?: number) => box(viewport, x, y, w, h),
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => { target = t; },
    render(scene: THREE.Object3D, camera: THREE.Camera) {
      info.render.frame++;
      if (info.autoReset) info.reset();
      info.render.calls++; // one draw call a render: the counts a frame's reset starts again
      const material = (scene as Partial<THREE.Mesh>).material as THREE.Material | undefined;
      const own = (material as Partial<THREE.ShaderMaterial> | undefined)?.uniforms;
      const uniforms = own && Object.fromEntries(Object.entries(own).map(([k, u]) => [k, u.value]));
      draws.push({ scene, camera, target, frame: info.render.frame, material, uniforms });
      scissors.push(scissorTest ? scissor.toArray() : null);
    },
    compile(_scene: THREE.Object3D, _camera: THREE.Camera) {
      compiles.push(target);
      return new Set<THREE.Material>();
    },
    compileAsync(scene: THREE.Object3D, camera: THREE.Camera): Promise<unknown> {
      compileAsyncs.push(target);
      compileAsyncOf.push(scene);
      this.compile(scene, camera); // at once, before the promise: a throw escapes, as from three's
      return Promise.resolve(scene);
    },
    clear() { clears.push(target); },
    /** The clear colour and alpha, and autoClear: three's passes save and put them back around their draws. */
    autoClear: true,
    getClearColor: (c: THREE.Color) => c.copy(clearColor),
    setClearColor: (c: THREE.ColorRepresentation, a?: number) => {
      clearColor.set(c);
      if (a !== undefined) clearAlpha = a;
    },
    getClearAlpha: () => clearAlpha,
    setClearAlpha: (a: number) => { clearAlpha = a; },
    outputColorSpace: THREE.SRGBColorSpace,
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 1,
  };
  return {
    renderer: renderer as unknown as THREE.WebGLRenderer,
    ratio: () => ratio,
    sets, sizes, draws, compiles, compileAsyncs, compileAsyncOf, clears, scissors,
    /** The scissor test, its box and the viewport now. */
    view: () => ({ scissorTest, scissor: scissor.toArray(), viewport: viewport.toArray() }),
    /** The fake GL context, three's state on it, and every call made on it: see fakeGl. */
    glFake,
    /** Fires the canvas's listeners for `type` (webglcontextrestored, say); how many are listening. */
    fire: (type: string): number => {
      const fns = listeners.get(type) ?? new Set();
      for (const fn of fns) fn();
      return fns.size;
    },
  };
}
