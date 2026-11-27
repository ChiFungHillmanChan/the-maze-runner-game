import type * as THREE from 'three';

// The draw route (ruling R3): while a run's scene is bound, the session's renderer sends that scene's draws and
// compiles through a route target (the Finish), for Game.ts is frozen and calls renderer.render and compileAsync
// itself. Compiles go too (R4): three keys a program by the render target it is compiled for, so a scene compiled for
// the canvas would compile again on its first frame drawn into the scene target. Routes form a stack per renderer
// (R2-1): only the newest is drawn through, an undo takes its own route out wherever it stands, and once none is left
// the renderer's own render and compile are back. Nothing here allocates per call.

export interface RouteTarget {
  /** Draws the frame; `direct()` draws the scene to wherever the renderer points now. */
  draw(direct: () => void): void;
  /** Compiles the scene's materials; `plain()` compiles them for wherever the renderer points now. */
  compile(plain: () => Set<THREE.Material>): Set<THREE.Material>;
}

interface Route {
  readonly scene: THREE.Scene;
  readonly to: RouteTarget;
}

/** A routed renderer: its own render and compile, kept to call and to put back, and its routes, the newest last. */
interface Routed {
  readonly render: THREE.WebGLRenderer['render'];
  readonly compile: THREE.WebGLRenderer['compile'];
  readonly routes: Route[];
}

const routed = new WeakMap<THREE.WebGLRenderer, Routed>();

/**
 * Sends `renderer.render(scene, …)` to the canvas, and `renderer.compile(scene, …)`, through `to`. Returns the undo.
 * A call is routed when its scene is this route's (for a compile, the scene it compiles into), no routed call is under
 * way already (the route target's own draws go straight through), and, for a render, no render target is set. A routed
 * frame reads as one frame however many draws it takes: the counts are reset once at its start (info.autoReset off
 * meanwhile) and info.render.frame ends one higher than it began, so FrameStats and the bench count as before.
 */
export function routeRenderer(renderer: THREE.WebGLRenderer, scene: THREE.Scene, to: RouteTarget): () => void {
  let state = routed.get(renderer);
  if (state === undefined) {
    state = install(renderer);
    routed.set(renderer, state);
  }
  const route: Route = { scene, to };
  const routes = state.routes;
  routes.push(route);
  const own = state;
  return () => {
    const i = routes.indexOf(route);
    if (i < 0) return; // undone already
    routes.splice(i, 1);
    if (routes.length > 0) return;
    renderer.render = own.render;
    renderer.compile = own.compile;
    routed.delete(renderer);
  };
}

/** Wraps the renderer's render and compile, routing through the newest of the routes returned. */
function install(r: THREE.WebGLRenderer): Routed {
  const render = r.render;
  const compile = r.compile;
  const routes: Route[] = [];
  /** A routed call is under way: every render and compile goes straight to the renderer's own until it ends. */
  let inside = false;
  // The routed call's arguments for direct() and plain(), which are made once, here: a frame allocates nothing.
  let scene: THREE.Object3D | null = null;
  let camera: THREE.Camera | null = null;
  let into: THREE.Scene | null = null;
  const direct = (): void => render.call(r, scene!, camera!);
  const plain = (): Set<THREE.Material> => compile.call(r, scene!, camera!, into);

  r.render = (s: THREE.Object3D, c: THREE.Camera): void => {
    const route = routes[routes.length - 1];
    if (inside || route === undefined || s !== route.scene || r.getRenderTarget() !== null) {
      render.call(r, s, c);
      return;
    }
    const info = r.info; // read each frame: a restored context makes a new one
    const autoReset = info.autoReset;
    const frame = info.render.frame;
    info.autoReset = false;
    info.reset();
    scene = s;
    camera = c;
    inside = true;
    try {
      route.to.draw(direct);
    } finally {
      inside = false;
      info.render.frame = frame + 1;
      info.autoReset = autoReset;
    }
  };
  r.compile = (s: THREE.Object3D, c: THREE.Camera, t: THREE.Scene | null = null): Set<THREE.Material> => {
    const route = routes[routes.length - 1];
    if (inside || route === undefined || (t ?? s) !== route.scene) return compile.call(r, s, c, t);
    scene = s;
    camera = c;
    into = t;
    inside = true;
    try {
      return route.to.compile(plain);
    } finally {
      inside = false;
    }
  };
  return { render, compile, routes };
}
