import * as THREE from 'three';
import { fakeGl, type GlCall } from './fakeGl';

/**
 * three 0.187's own WebGLRenderer on the fake GL (fakeGl), its shader checks off: enough for three's compile and render,
 * its shadow pass too, to choose, key and build programs in Node, though nothing is drawn. As people.test.ts's, with
 * framebuffers and renderbuffers for the shadow map's target.
 */
export function threeOnFakeGl(): THREE.WebGLRenderer {
  return threeOnFakeGlCalls().renderer;
}

/**
 * threeOnFakeGl's renderer, every call three makes on its fake GL from its build on (fakeGl's GlCall), and the fake's
 * methods (a test may give one an answer: by default a program reports no active uniform, so three binds no texture).
 */
export function threeOnFakeGlCalls(): { renderer: THREE.WebGLRenderer; calls: GlCall[]; methods: Record<string, (...a: unknown[]) => unknown> } {
  const { gl, methods, calls } = fakeGl(() => null, () => 0);
  methods.getContextAttributes = () => ({ alpha: false, antialias: false, depth: true, stencil: false, premultipliedAlpha: true });
  methods.getShaderPrecisionFormat = () => ({ precision: 23, rangeMin: 127, rangeMax: 127 });
  methods.getExtension = () => null;
  for (const make of ['createProgram', 'createShader', 'createBuffer', 'createVertexArray', 'createFramebuffer', 'createRenderbuffer']) methods[make] = () => ({});
  const canvas = { addEventListener() {}, removeEventListener() {}, width: 300, height: 150, style: {} };
  const renderer = new THREE.WebGLRenderer({ canvas: canvas as unknown as HTMLCanvasElement, context: gl });
  renderer.debug.checkShaderErrors = false;
  return { renderer, calls, methods };
}
