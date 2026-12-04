import * as THREE from 'three';
import { GLOW_GREEN, rootPulse, type GlowFigure } from '../../core/glow';
import { DISPLAY_HELD_GLSL, DISPLAY_HOLD_KEY, beforeToneMapping } from '../gfx/unlit';
import { huskShape } from './shape';

// The glow drawn (stage 4, spec 7.2): while the roots glow, every Husk shows through the walls as green light, its own
// body at its real size and place, so a far one looks small and a near one large. One instanced draw of the rest-pose body
// (the spec's 7.2 counts "20 extra draws": the 20 bodies are one draw here, the cheaper of the two), the stone and the
// root merged, the layer's own copy of the session's shape, with no depth test, no fog, no tone mapping
// and no light; hidden, so drawing nothing, while the glow is off. A figure farther than GLOW_NEAR is drawn that far along
// the same line from the eye, shrunk by the same share: the same on screen, and inside the night's 35 m far plane. It writes
// no depth, so the Finish's AO (which reads the scene target's depth) never sees it. The roots' pulse is the ivy's emissive,
// a uniform only: no program is rebuilt.
//
// What it is not (RN-7), and what each would cost:
// - The body does not follow the Husk's pose: a walking Husk wears a still green figure. The herd's joint rows cannot be
//   shared. They are by the herd's packed slot, and only for the Husks its cull keeps (in the fog's reach and the view's
//   cone), while the glow draws every Husk, in its own order, the ones past the fog most of all. A posed glow needs the
//   part mark on its geometry and the joint fetch in its vertex stage (a skinned program of its own, run on every vertex
//   of 20 bodies on Low too), and a joint texture of its own, composed and sent for all 20 each frame.
// - The green is not flat where the body crosses itself: with no depth test each part blends over the last, so an arm
//   over the torso, or a root over the stone, is brighter. No blend or depth setting mends it. The one blend that never
//   builds up keeps the brighter of the two colours, and it cannot darken: the green would be lost on every wall brighter
//   than itself, the lantern's among them, where today it tints. Painting each pixel once needs a stencil buffer (the
//   canvas and the scene target have none) or a second draw.
//
// The green on every preset (RN-8). The colour is a display colour, GLOW_GREEN at GLOW_ALPHA × level, and it carries the
// level itself: the blend adds it whole and leaves what is behind 1 − opacity of its own. On the canvas (Low) the material
// tone-maps nothing, so that is the picture's colour, by the same sum as a plain alpha blend. In the scene target (Medium
// and up) the whole picture is tone-mapped afterwards, so there the colour is held as the story's unlit pieces are
// (gfx/unlit's displayHeld: the scene colour the tone mapping shows as this one), behind the test of the program's output
// space that fogFirst and the page glows use: a constant, false on the canvas, where the compiler drops the hold, so Low
// pays nothing for it. Held at the build, so the patched program is the one the run's first compile makes. The level is in
// the colour because the hold is not linear: a held full green at 55 % is not the scene colour of a 55 % green. Over black
// the two routes then show the same green, and over a night's lit wall they stay within a tenth of each other (they were
// nearly a quarter apart): the blend is before the tone mapping on one route and after it on the other, so they cannot
// meet everywhere.

export const GLOW_NAME = 'huskGlow';
/** Metres: a figure farther than this is drawn this far along the same line from the eye, shrunk by the same share. */
export const GLOW_NEAR = 20;
export const GLOW_ALPHA = 0.55;
/** After the herd's halo (6). */
export const GLOW_ORDER = 20;
/** The ivy's emissive intensity at a full pulse. */
export const ROOT_GLOW = 0.9;
/** The height of a figure's middle above its feet, a share of its size: where its distance from the eye is taken. */
const MID_Y = 1.3;
/** GLOW_GREEN's display channels, 0..1. */
const GREEN = { r: ((GLOW_GREEN >> 16) & 255) / 255, g: ((GLOW_GREEN >> 8) & 255) / 255, b: (GLOW_GREEN & 255) / 255 } as const;

/** The glow's hold (RN-8): gfx/unlit's, only where the program's output is linear (the scene target); on the canvas a constant false. */
export const GLOW_HELD_LINE = 'if ( linearToOutputTexel( vec4( 0.5 ) ).r == 0.5 ) gl_FragColor.rgb = displayHeld( gl_FragColor.rgb ); // RN-8';
/** The glow material's program key. */
export const GLOW_KEY = `${DISPLAY_HOLD_KEY}:${GLOW_NAME}`;

/** The glow material's onBeforeCompile: one function, whatever the number of layers. */
function holdGlow(shader: THREE.WebGLProgramParametersWithUniforms): void {
  beforeToneMapping(shader, DISPLAY_HELD_GLSL, GLOW_HELD_LINE);
}
const glowKey = (): string => GLOW_KEY;

/** f's instance matrix: T(eye + (feet − eye)·k) · R_y(−heading) · S(size·k), k = min(1, GLOW_NEAR / |mid − eye|), mid = feet + (0, 1.3·size, 0). */
export function glowPlace(f: GlowFigure, eye: { x: number; y: number; z: number }, out: THREE.Matrix4): THREE.Matrix4 {
  const dx = f.x - eye.x, dy = MID_Y * f.size - eye.y, dz = f.z - eye.z;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const k = d > GLOW_NEAR ? GLOW_NEAR / d : 1;
  const s = f.size * k, c = Math.cos(f.heading) * s, n = -Math.sin(f.heading) * s; // makeRotationY(−heading), scaled
  return out.set(
    c, 0, n, eye.x + (f.x - eye.x) * k,
    0, s, 0, eye.y + (0 - eye.y) * k,
    -n, 0, c, eye.z + (f.z - eye.z) * k,
    0, 0, 0, 1,
  );
}

/** The stone's and the root's positions (and indices, where they have them) in one geometry: the rest-pose body. */
function bodyGeometry(): THREE.BufferGeometry {
  const { stone, root } = huskShape(), parts = [stone, root];
  const count = parts.reduce((a, g) => a + g.getAttribute('position').count, 0);
  const pos = new Float32Array(count * 3);
  const indexed = parts.some((g) => g.index !== null);
  const idx: number[] = [];
  let at = 0;
  for (const g of parts) {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) { pos[(at + i) * 3] = p.getX(i); pos[(at + i) * 3 + 1] = p.getY(i); pos[(at + i) * 3 + 2] = p.getZ(i); }
    if (indexed) {
      if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(at + g.index.getX(i));
      else for (let i = 0; i < p.count; i++) idx.push(at + i);
    }
    at += p.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (indexed) geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

export class HuskGlowLayer {
  readonly root = new THREE.Group();
  readonly mesh: THREE.InstancedMesh;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly capacity: number;
  private readonly m = new THREE.Matrix4();

  constructor(capacity: number) {
    this.capacity = capacity;
    this.root.name = GLOW_NAME;
    // Black at opacity 0, the green at no level: set() writes both. The colour is added whole (it carries the level).
    this.material = new THREE.MeshBasicMaterial({
      color: 0x000000, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.material.onBeforeCompile = holdGlow;
    this.material.customProgramCacheKey = glowKey;
    this.mesh = new THREE.InstancedMesh(bodyGeometry(), this.material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = GLOW_ORDER;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.root.add(this.mesh);
  }

  /**
   * level ≤ 0 hides the mesh (no draw); else it shows min(figures, capacity) in GLOW_GREEN at GLOW_ALPHA × level, over
   * 1 − that of what is behind: the display colour and the opacity, two uniforms.
   */
  set(level: number, figures: readonly GlowFigure[], eye: { x: number; y: number; z: number }): void {
    const mesh = this.mesh;
    if (!(level > 0)) {
      mesh.visible = false;
      mesh.count = 0;
      return;
    }
    const n = Math.min(figures.length, this.capacity);
    for (let i = 0; i < n; i++) mesh.setMatrixAt(i, glowPlace(figures[i], eye, this.m));
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    const a = GLOW_ALPHA * Math.min(1, level);
    this.material.opacity = a;
    this.material.color.setRGB(GREEN.r * a, GREEN.g * a, GREEN.b * a, THREE.SRGBColorSpace);
    mesh.visible = n > 0;
  }
}

/** Each distinct material of `ivy`: emissive GLOW_GREEN, emissiveIntensity ROOT_GLOW × rootPulse(level, seconds). */
export function rootGlow(ivy: readonly THREE.Mesh[], level: number, seconds: number): void {
  const i = level > 0 ? ROOT_GLOW * rootPulse(level, seconds) : 0;
  for (const mesh of ivy) {
    const mat = mesh.material;
    if (Array.isArray(mat)) for (const m of mat) glowOn(m, i);
    else glowOn(mat, i);
  }
}

/** A shared material is written once per mesh that holds it: the same values each time, so no set is kept (nothing allocated). */
function glowOn(m: THREE.Material, intensity: number): void {
  const e = m as THREE.MeshStandardMaterial;
  if (!e.emissive) return;
  e.emissive.setHex(GLOW_GREEN);
  e.emissiveIntensity = intensity;
}
