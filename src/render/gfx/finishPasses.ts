import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

// The finishing passes' look and their own two shaders (gfx/finish runs them): soft corner shadows (three's GTAOPass,
// multiplied in by the combine pass), then Glow & colour (three's UnrealBloomPass, then the grade). The values are the
// mockup's look C (docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-world.html), with the contrast lifting
// only above its pivot (ruling R3-4, story rule 2: the dark is left as it is). Nothing here keeps anything from one
// frame to the next (story rule 1).

export const FINISH_LOOK = {
  /**
   * GTAOPass.updateGtaoMaterial's: radius and thickness in metres. 8 samples, and the denoise's 8, at half size (aoScale)
   * cost about 2 ms a frame on High against the mockup's 16 + 16 at full size's 8 to 11, and look almost the same (R3-14).
   */
  ao: { radius: 0.7, distanceExponent: 1, thickness: 1, scale: 1, samples: 8, distanceFallOff: 1 },
  /** GTAOPass.updatePdMaterial's: the denoise. */
  denoise: { lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 8 },
  /** How much of the AO the combine pass multiplies in. */
  aoBlend: 1,
  /** The AO buffers' share of the drawing buffer, each way. */
  aoScale: 0.5,
  /** UnrealBloomPass's: only what is brighter than the threshold (linear) glows. */
  bloom: { strength: 0.3, radius: 0.5, threshold: 2.5 },
  /** The grade: saturation round each colour's own luma, contrast round CONTRAST_PIVOT, the vignette, a warm gain. */
  grade: { saturation: 1.12, contrast: 1.1, vignette: 0.32, gain: [1.04, 1.0, 0.95] },
} as const;

/**
 * What the grade's vignette reads each frame, written afresh with no allocation (R3-17): the Sky's `night` (0 by day,
 * 1 at night) and `sun`, its light's height (sunDir.y, the sine of its elevation), which the scene's sky hook writes,
 * setting `dim` back to 1; then `dim`, the frame's dimLights level, which a story scene's dimLights writes after it.
 * Never the lights' own intensities, the ambient, the environment light or the exposure, which Task 5 re-balances.
 */
export interface LightShare {
  night: number;
  dim: number;
  sun: number;
}

/** A frame with all its light: what the vignette reads while no run is bound. */
export const FULL_LIGHT: Readonly<LightShare> = Object.freeze({ night: 0, dim: 1, sun: 1 });

/**
 * The sun's height (sunDir.y) over which the vignette comes in at dusk's start and goes at dawn's end (R3-20): none
 * with the sun 15° up or lower, so at the dusk keyframe (14° up) and all through the gloaming, dusk being gameplay, a
 * Husk at the frame's edge is as light as on Low; whole from 18° up, so every day frame (the day's sun never stands
 * under 18.5°) keeps it all. A fixed function of the Sky's sunDir.
 */
export const VIGNETTE_SUN = { none: Math.sin((15 * Math.PI) / 180), whole: Math.sin((18 * Math.PI) / 180) } as const;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/**
 * The frame's share of the full light, 0..1: (1 − night) × dim × the sun's ease, each clamped to 0..1, the ease a
 * smoothstep over VIGNETTE_SUN.
 */
export function lightShare(l: Readonly<LightShare>): number {
  const u = clamp01((l.sun - VIGNETTE_SUN.none) / (VIGNETTE_SUN.whole - VIGNETTE_SUN.none));
  return (1 - clamp01(l.night)) * clamp01(l.dim) * u * u * (3 - 2 * u);
}

/**
 * The grade's vignette for a frame of light `l` (R3-4, R3-17, R3-20): FINISH_LOOK's by day, none by night, at dusk or
 * in the story's dark, and in between by the square of the light's share, so it fades faster than the light and a dim
 * frame (a lamp-lit story scene) loses little light at its edges, where a Husk may stand. A fixed function of the
 * Sky's values and the scene's dimming, never measured from the frame.
 */
export function vignetteFor(l: Readonly<LightShare>): number {
  const s = lightShare(l);
  return FINISH_LOOK.grade.vignette * s * s;
}

/**
 * How much of the soft corner shadows (GTAO) the combine multiplies in for a frame of light `l`: FINISH_LOOK.aoBlend
 * times the square of the light's share, as the vignette (R3-19). The merged lane's night (ACES, fog first) is dark
 * enough that High's AO darkened the night views' centre half by up to 6 % against 9af4b1e, past the dark-shot rule:
 * so AO is the day's alone, and a night, a dusk or a story's dark is as light on High as on Medium and Low.
 */
export function aoFor(l: Readonly<LightShare>): number {
  const s = lightShare(l);
  return FINISH_LOOK.aoBlend * s * s;
}

/** The grade's contrast pivots on this linear value: below it, nothing changes (R3-4). */
export const CONTRAST_PIVOT = 0.18;

/**
 * The grade's contrast on one linear channel value `c` (GRADE_FRAGMENT's twin): `c` itself at and below the pivot, so a
 * night is no darker on Medium and up than on Low; above it, 0.18 x (c / 0.18)^contrast. Continuous at the pivot.
 */
export function contrastCurve(c: number, contrast: number): number {
  return c <= CONTRAST_PIVOT ? c : CONTRAST_PIVOT * Math.pow(c / CONTRAST_PIVOT, contrast);
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/**
 * The picture times the denoised AO. A NaN in the AO reads as none, and a NaN in the picture as black; the colour is
 * held to 0..64 (§5.2), so nothing the bloom blurs can spread. The AO fades out where the picture's luminance goes from 3
 * to 8, so what glows is never darkened. `intensity` is the frame's aoFor, or 0 with AO off: then this is the guard
 * alone, which bloom still needs.
 */
export const COMBINE_FRAGMENT = /* glsl */ `
uniform sampler2D tBeauty;
uniform sampler2D tAO;
uniform float intensity;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tBeauty, vUv);
  float ao = texture2D(tAO, vUv).r;
  if (isnan(ao)) ao = 1.0;
  c.rgb = any(isnan(c.rgb)) ? vec3(0.0) : max(min(c.rgb, vec3(64.0)), vec3(0.0));
  float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  float k = intensity * (1.0 - smoothstep(3.0, 8.0, l));
  gl_FragColor = vec4(c.rgb * mix(1.0, clamp(ao, 0.0, 1.0), k), c.a);
}`;

/**
 * The grade, on max(colour, 0) in linear light: the warm gain and the saturation (a mix with the colour's own luma, so
 * the luma stays), clamped at 0 again; then the contrast, which lifts only above the pivot (contrastCurve, R3-4); then
 * the vignette, darkening toward the corners by `vignette` x 1.1 at most (vignetteFor sets it from the light).
 */
export const GRADE_FRAGMENT = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float saturation;
uniform float contrast;
uniform float vignette;
uniform vec3 gain;
varying vec2 vUv;
const float PIVOT = 0.18;
void main() {
  vec4 c = texture2D(tDiffuse, vUv);
  vec3 col = max(c.rgb, 0.0);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = max(mix(vec3(l), col, saturation) * gain, 0.0);
  vec3 lifted = PIVOT * pow(col / PIVOT, vec3(contrast));
  col = mix(col, lifted, vec3(greaterThan(col, vec3(PIVOT))));
  // Expose for sunlit surfaces. Lift a little cool fill below middle grey and retain colour in
  // bright plaster and skin before ACES. The existing daylight envelope vanishes at story dusk.
  float daylight = clamp(vignette / 0.32, 0.0, 1.0);
  vec3 fill = col * vec3(0.016, 0.046, 0.088) * (1.0 - smoothstep(0.025, 0.29, l));
  float shoulder = max(0.0, l - 0.7);
  col = mix(col, (col + fill) / (1.0 + 0.115 * shoulder), daylight);
  vec2 d = vUv - 0.5;
  col *= 1.0 - vignette * dot(d, d) * 2.2;
  gl_FragColor = vec4(col, c.a);
}`;

/** A quad's draw as compileQuads saw it: the quad, the material it was to draw with, and the render target in use then. */
export interface QuadDraw {
  readonly quad: NumberedQuad;
  readonly material: THREE.Material;
  readonly target: THREE.WebGLRenderTarget | null;
}

/**
 * The renderers whose quads compile rather than draw for now (compileQuads), with the compiles they have started and,
 * when asked, the draws they stood for.
 */
const compiling = new WeakMap<THREE.WebGLRenderer, { started: Promise<unknown>[]; seen: QuadDraw[] | undefined }>();
/** FullScreenQuad's camera's like: a quad's program does not depend on it (three reads a camera only for clipping). */
const QUAD_CAMERA = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

/**
 * Runs `act`, the passes' draws, with every NumberedQuad on `renderer` compiling its material instead of drawing it:
 * through renderer.compileAsync, for the render target in use at that draw, so each program is built as that draw
 * would build it, off the page where the browser can (KHR_parallel_shader_compile). Resolves once every one is ready
 * (R6-7). The passes' own work besides runs as ever: their targets are made and cleared. `seen`, when given, gets each
 * draw it stood for, in order (warmQuad draws them one at a time).
 */
export function compileQuads(renderer: THREE.WebGLRenderer, act: () => void, seen?: QuadDraw[]): Promise<unknown> {
  const started: Promise<unknown>[] = [];
  compiling.set(renderer, { started, seen });
  try {
    act();
  } finally {
    compiling.delete(renderer);
  }
  return Promise.all(started);
}

/** What a draw's pipeline depends on of the target it draws into: its formats, samples and attachments, not its size. */
export function targetKind(t: THREE.WebGLRenderTarget): string {
  const x = t.texture, d = t.depthTexture;
  return [x.type, x.format, x.internalFormat, x.colorSpace, t.textures.length, t.samples, t.depthBuffer, t.stencilBuffer, d?.type, d?.format].join();
}

/** A 1 x 1 render target of `t`'s kind (targetKind): the same formats, samples and attachments. */
export function twinOf(t: THREE.WebGLRenderTarget): THREE.WebGLRenderTarget {
  const x = t.texture, d = t.depthTexture;
  return new THREE.WebGLRenderTarget(1, 1, {
    type: x.type, format: x.format as THREE.PixelFormat, internalFormat: x.internalFormat, colorSpace: x.colorSpace as THREE.ColorSpace,
    count: t.textures.length,
    samples: t.samples, depthBuffer: t.depthBuffer, stencilBuffer: t.stencilBuffer, generateMipmaps: false,
    depthTexture: d ? new THREE.DepthTexture(1, 1, d.type, undefined, undefined, undefined, undefined, undefined, undefined, d.format) : null,
  });
}

/**
 * Draws one of compileQuads' draws (`d`) on its own: its quad's mesh with that material, into a 1 x 1 target of the
 * kind it was to draw into (`twins` keeps one a kind, for its caller to free), never into the canvas, so a slice of its
 * own takes that draw's first cost (its pipeline, built on a cold driver at a program's first draw into a target of
 * that kind) ahead of the warm-up that draws them all. Its quad's material, the target in use and the frame count are
 * put back: the draw is no frame. False for a draw into the canvas, which it leaves.
 */
export function warmQuad(renderer: THREE.WebGLRenderer, d: QuadDraw, twins: Map<string, THREE.WebGLRenderTarget>): boolean {
  if (d.target === null) return false;
  const kind = targetKind(d.target);
  let twin = twins.get(kind);
  if (twin === undefined) {
    twin = twinOf(d.target);
    twins.set(kind, twin);
  }
  const mesh = (d.quad as unknown as { _mesh: THREE.Mesh })._mesh;
  const material = mesh.material, before = renderer.getRenderTarget(), render = renderer.info.render, frame = render.frame;
  mesh.material = d.material;
  try {
    renderer.setRenderTarget(twin);
    renderer.render(mesh, QUAD_CAMERA);
  } finally {
    mesh.material = material;
    renderer.setRenderTarget(before);
    render.frame = frame;
  }
  return true;
}

/**
 * A full-screen quad that numbers each draw as the Finish's frame before it (R3-12): `number` sets
 * info.render.frame one short of the frame, and three counts one more as the draw begins. Every pass the Finish runs
 * draws through one, three's own too (numberDraws), so no draw of a frame can see another number. Within compileQuads
 * it compiles instead, and draws nothing.
 */
export class NumberedQuad extends FullScreenQuad {
  constructor(material: THREE.Material | null, private readonly number: () => void) {
    super(material ?? undefined);
  }

  override render(renderer: THREE.WebGLRenderer): void {
    const asked = compiling.get(renderer);
    if (asked !== undefined) {
      // The mesh FullScreenQuad draws, the root of its own render, as compile takes it: the same program's key.
      const mesh = (this as unknown as { _mesh: THREE.Mesh })._mesh;
      asked.started.push(renderer.compileAsync(mesh, QUAD_CAMERA));
      asked.seen?.push({ quad: this, material: mesh.material as THREE.Material, target: renderer.getRenderTarget() });
      return;
    }
    this.number();
    super.render(renderer);
  }
}

/**
 * Gives one of three.js's passes a NumberedQuad in place of its own: GTAOPass, UnrealBloomPass and OutputPass of three
 * 0.187 draw only through their `_fsQuad`. Throws when a pass has none, so a three upgrade that renames it fails the
 * Finish's tests rather than leave a draw unnumbered.
 */
export function numberDraws<P extends Pass>(pass: P, number: () => void): P {
  const holder = pass as unknown as { _fsQuad?: unknown };
  const own = holder._fsQuad;
  if (!(own instanceof FullScreenQuad)) throw new Error(`${pass.constructor.name} has no _fsQuad to number its draws through (R3-12)`);
  holder._fsQuad = new NumberedQuad(own.material, number); // the old quad holds only the shared geometry: nothing to free
  return pass;
}

/**
 * A pass of one full-screen quad with `material`, reading the previous pass's picture as `input` and drawing into the
 * write buffer, numbered as the frame (NumberedQuad). It never clears: the quad covers the target.
 */
export class QuadPass extends Pass {
  private readonly quad: NumberedQuad;

  constructor(readonly material: THREE.ShaderMaterial, private readonly input: string, number: () => void) {
    super();
    this.quad = new NumberedQuad(material, number);
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    this.material.uniforms[this.input].value = readBuffer.texture;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(writeBuffer);
    this.quad.render(renderer);
    renderer.autoClear = autoClear;
  }

  override dispose(): void {
    this.material.dispose();
  }
}

const quadMaterial = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false, blending: THREE.NoBlending });

/** The combine pass: the picture (its read buffer) times `ao`, the denoised AO (COMBINE_FRAGMENT). */
export function combinePass(ao: THREE.Texture, number: () => void): QuadPass {
  return new QuadPass(quadMaterial(COMBINE_FRAGMENT, { tBeauty: { value: null }, tAO: { value: ao }, intensity: { value: FINISH_LOOK.aoBlend } }), 'tBeauty', number);
}

/** The grade pass (GRADE_FRAGMENT), at FINISH_LOOK.grade. */
export function gradePass(number: () => void): QuadPass {
  const { saturation, contrast, vignette, gain } = FINISH_LOOK.grade;
  return new QuadPass(quadMaterial(GRADE_FRAGMENT, {
    tDiffuse: { value: null },
    saturation: { value: saturation },
    contrast: { value: contrast },
    vignette: { value: vignette },
    gain: { value: new THREE.Vector3(...gain) },
  }), 'tDiffuse', number);
}
