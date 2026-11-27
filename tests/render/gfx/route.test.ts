import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { routeRenderer, type RouteTarget } from '../../../src/render/gfx/route';

const cam = new THREE.PerspectiveCamera();
const sceneA = new THREE.Scene();
const sceneB = new THREE.Scene();
const other = new THREE.Scene();

/**
 * The parts of a WebGLRenderer the route touches, recording what its own render and compile were asked: each render
 * counts a frame and, with autoReset on, resets the counts, as three's does.
 */
function fake() {
  const renders: { scene: THREE.Object3D; camera: THREE.Camera; self: boolean }[] = [];
  const compiles: { scene: THREE.Object3D; camera: THREE.Camera; into: THREE.Scene | null; self: boolean }[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  const info = {
    autoReset: true,
    resets: 0,
    reset() { info.resets++; },
    render: { frame: 10 },
  };
  const compiled = new Set<THREE.Material>();
  const r = {
    info,
    getRenderTarget: () => target,
    render(this: unknown, scene: THREE.Object3D, camera: THREE.Camera) {
      info.render.frame++;
      if (info.autoReset) info.reset();
      renders.push({ scene, camera, self: this === r });
    },
    compile(this: unknown, scene: THREE.Object3D, camera: THREE.Camera, into: THREE.Scene | null = null) {
      compiles.push({ scene, camera, into, self: this === r });
      return compiled;
    },
  };
  return {
    r: r as unknown as THREE.WebGLRenderer, info, renders, compiles, compiled,
    setTarget: (t: THREE.WebGLRenderTarget | null) => { target = t; },
  };
}

/** A route target that draws and compiles as it is handed, counting each; `inside` runs within each draw. */
function to(inside: () => void = () => {}) {
  const t = {
    draws: 0,
    compiles: 0,
    draw(direct: () => void) {
      t.draws++;
      direct();
      inside();
    },
    compile(plain: () => Set<THREE.Material>) {
      t.compiles++;
      return plain();
    },
  };
  return t satisfies RouteTarget;
}

describe('the draw route', () => {
  test('only the routed scene, drawn to the canvas, goes through the target', () => {
    const { r, renders, setTarget } = fake();
    const a = to();
    routeRenderer(r, sceneA, a);
    r.render(sceneA, cam);
    expect(a.draws).toBe(1);
    expect(renders).toEqual([{ scene: sceneA, camera: cam, self: true }]); // direct() drew the scene with the call's camera
    r.render(other, cam); // another scene: the renderer's own render
    expect(a.draws).toBe(1);
    expect(renders.at(-1)?.scene).toBe(other);
    setTarget(new THREE.WebGLRenderTarget(4, 4)); // a render target set: the renderer's own render
    r.render(sceneA, cam);
    expect(a.draws).toBe(1);
    expect(renders).toHaveLength(3);
  });

  test('a render from inside a routed draw goes straight through', () => {
    const { r, renders } = fake();
    const quad = new THREE.Mesh();
    let r2: THREE.WebGLRenderer | null = null;
    const a = to(() => {
      r2!.render(sceneA, cam); // the routed scene again, from inside: straight through, not drawn twice through the target
      r2!.render(quad, cam);
    });
    r2 = r;
    routeRenderer(r, sceneA, a);
    r.render(sceneA, cam);
    expect(a.draws).toBe(1);
    expect(renders.map((x) => x.scene)).toEqual([sceneA, sceneA, quad]);
    expect(renders.every((x) => x.self)).toBe(true);
  });

  test('compile of the routed scene goes through the target; compileAsync-style `this.compile` does too', () => {
    const { r, compiles, compiled } = fake();
    const a = to();
    routeRenderer(r, sceneA, a);
    expect(r.compile(sceneA, cam)).toBe(compiled);
    expect(a.compiles).toBe(1);
    expect(compiles).toEqual([{ scene: sceneA, camera: cam, into: null, self: true }]);
    r.compile(other, cam);
    expect(a.compiles).toBe(1); // another scene: the renderer's own
    expect(compiles).toHaveLength(2);
    // three's compileAsync calls this.compile, which is the routed one.
    const compileAsync = function (this: THREE.WebGLRenderer, s: THREE.Object3D, c: THREE.Camera) {
      return this.compile(s, c);
    };
    compileAsync.call(r, sceneA, cam);
    expect(a.compiles).toBe(2);
  });

  test('a routed frame reads as one frame: info.render.frame +1, autoReset off, reset once', () => {
    const { r, info, renders } = fake();
    const quad = new THREE.Mesh();
    let r2: THREE.WebGLRenderer | null = null;
    const seen: boolean[] = [];
    const a = to(() => {
      seen.push(info.autoReset);
      r2!.render(quad, cam); // a pass draws to the canvas: a second render of the renderer's own
    });
    r2 = r;
    routeRenderer(r, sceneA, a);
    r.render(sceneA, cam);
    expect(renders).toHaveLength(2);
    expect(seen).toEqual([false]);
    expect(info.resets).toBe(1);
    expect(info.render.frame).toBe(11);
    expect(info.autoReset).toBe(true);
    r.render(sceneA, cam);
    expect(info.render.frame).toBe(12);
    expect(info.resets).toBe(2);
  });
});

describe('routes form a stack per renderer (R2-1)', () => {
  test('route A, then B: only B is active; undo B and A is again; undo A and the renderer is its own', () => {
    const { r, renders } = fake();
    const own = r.render, ownCompile = r.compile;
    const a = to(), b = to();
    const undoA = routeRenderer(r, sceneA, a);
    const undoB = routeRenderer(r, sceneB, b);
    r.render(sceneA, cam);
    expect(a.draws).toBe(0);
    expect(renders.at(-1)?.scene).toBe(sceneA); // drawn, by the renderer's own render
    r.render(sceneB, cam);
    expect(b.draws).toBe(1);
    undoB();
    r.render(sceneA, cam);
    expect(a.draws).toBe(1);
    r.render(sceneB, cam);
    expect(b.draws).toBe(1);
    undoA();
    expect(r.render).toBe(own);
    expect(r.compile).toBe(ownCompile);
    expect(r.info.autoReset).toBe(true);
  });

  test('route A, then B, then undo A first: B is still active; undo B and the renderer is its own', () => {
    const { r } = fake();
    const own = r.render, ownCompile = r.compile;
    const a = to(), b = to();
    const undoA = routeRenderer(r, sceneA, a);
    const undoB = routeRenderer(r, sceneB, b);
    undoA();
    r.render(sceneB, cam);
    expect(b.draws).toBe(1);
    r.render(sceneA, cam);
    expect(a.draws).toBe(0);
    undoB();
    expect(r.render).toBe(own);
    expect(r.compile).toBe(ownCompile);
  });

  test('undo twice is harmless', () => {
    const { r } = fake();
    const own = r.render;
    const a = to(), b = to();
    const undoA = routeRenderer(r, sceneA, a);
    const undoB = routeRenderer(r, sceneB, b);
    undoA();
    undoA();
    r.render(sceneB, cam);
    expect(b.draws).toBe(1); // B's route is untouched
    undoB();
    undoB();
    expect(r.render).toBe(own);
    const c = to();
    const undoC = routeRenderer(r, sceneA, c); // a route made after the list emptied
    undoA(); // an old undo does nothing to it
    r.render(sceneA, cam);
    expect(c.draws).toBe(1);
    undoC();
    expect(r.render).toBe(own);
  });
});
