import * as THREE from 'three';

/**
 * The smallest stand-in for a WebGLRenderer that createScene and the Finish run on in Node: a canvas (domElement) with
 * a `parent` container and its event listeners, the pixel ratio and size (and the drawing buffer they make), the shadow
 * map's switch, the render target in use, and a render, compile and compileAsync that record what they were asked. A
 * render counts a frame and, with autoReset on, resets the counts, as three's does; compileAsync compiles at once
 * through `this.compile` and resolves with the scene, as three 0.187's does. `float`: whether the device can draw into
 * half-float targets (EXT_color_buffer_float).
 */
export function fakeRenderer(opts: { parent?: unknown; float?: boolean } = {}) {
  const float = opts.float ?? true;
  let ratio = 1;
  let width = 300, height = 150; // a canvas's size before anything sizes it
  let target: THREE.WebGLRenderTarget | null = null;
  /** Each setPixelRatio, and each setSize as [width, height] in CSS px. */
  const sets: number[] = [];
  const sizes: Array<[number, number]> = [];
  /** Each render: what was drawn with which camera, into which target (null: the canvas), as which info.render.frame. */
  const draws: { scene: THREE.Object3D; camera: THREE.Camera; target: THREE.WebGLRenderTarget | null; frame: number }[] = [];
  /** Each compile: the target in use while it ran. */
  const compiles: (THREE.WebGLRenderTarget | null)[] = [];
  /** Each compileAsync: the target in use when it was called. */
  const compileAsyncs: (THREE.WebGLRenderTarget | null)[] = [];
  const listeners = new Map<string, Set<() => void>>();
  const info = { autoReset: true, resets: 0, reset() { info.resets++; }, render: { frame: 0, calls: 0, triangles: 0 } };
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
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => { target = t; },
    render(scene: THREE.Object3D, camera: THREE.Camera) {
      info.render.frame++;
      if (info.autoReset) info.reset();
      draws.push({ scene, camera, target, frame: info.render.frame });
    },
    compile(_scene: THREE.Object3D, _camera: THREE.Camera) {
      compiles.push(target);
      return new Set<THREE.Material>();
    },
    compileAsync(scene: THREE.Object3D, camera: THREE.Camera): Promise<unknown> {
      compileAsyncs.push(target);
      this.compile(scene, camera); // at once, before the promise: a throw escapes, as from three's
      return Promise.resolve(scene);
    },
    clear() {},
    outputColorSpace: THREE.SRGBColorSpace,
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 1,
  };
  return {
    renderer: renderer as unknown as THREE.WebGLRenderer,
    ratio: () => ratio,
    sets, sizes, draws, compiles, compileAsyncs,
    /** Fires the canvas's listeners for `type` (webglcontextrestored, say); how many are listening. */
    fire: (type: string): number => {
      const fns = listeners.get(type) ?? new Set();
      for (const fn of fns) fn();
      return fns.size;
    },
  };
}
