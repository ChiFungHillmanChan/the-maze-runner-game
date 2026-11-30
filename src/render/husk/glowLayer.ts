import * as THREE from 'three';
import { GLOW_GREEN, rootPulse, type GlowFigure } from '../../core/glow';
import { huskShape } from './shape';

// The glow drawn (stage 4, spec 7.2): while the roots glow, every Husk shows through the walls as flat green light, its own
// body at its real size and place, so a far one looks small and a near one large. One instanced draw of the rest-pose body
// (the stone and the root merged, the layer's own copy of the session's shape), with no depth test, no fog, no tone mapping
// and no light; hidden, so drawing nothing, while the glow is off. A figure farther than GLOW_NEAR is drawn that far along
// the same line from the eye, shrunk by the same share: the same on screen, and inside the night's 35 m far plane. It writes
// no depth, so the Finish's AO (which reads the scene target's depth) never sees it. The roots' pulse is the ivy's emissive,
// a uniform only: no program is rebuilt.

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
    this.material = new THREE.MeshBasicMaterial({
      color: GLOW_GREEN, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
    });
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

  /** level ≤ 0 hides the mesh (no draw); else it shows min(figures, capacity) at opacity GLOW_ALPHA × level. */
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
    this.material.opacity = GLOW_ALPHA * Math.min(1, level);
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
