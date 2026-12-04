import * as THREE from 'three';
import { rngFor } from '../core/rng';
import { makeAware } from './gfx/aware';

// The chips a break throws (stage 8, Decision 18): one pooled InstancedMesh of CHIP_POOL small boxes, one draw, casting and
// taking no shadow. A strike throws a few, a break a burst, and a burn's end charcoal ones. Each chip flies on a seeded
// throw (rngFor on a running count, so the same bursts make the same chips every run), spins, lands and lies flat, then
// shrinks away at CHIP_LIFE. The alive chips are packed at the front of the pool, so `count` is how many are alive and a
// dead chip swaps with the last alive one. The mesh is in the scene from the start, hidden while no chip is alive (so a
// frame binds nothing for it), and its colour buffer exists from construction, so its one program is built with the
// run's and nothing compiles in play: the run's compile walks hidden meshes too, and the warm draw shows them
// (gfx/mainWarm). At fx 'low' a burst throws LOW_SHARE of its chips, rounded up. Nothing here makes an object per frame.

/** How many chips the pool holds: never more alive. */
export const CHIP_POOL = 48;
/** How long a chip lives, in seconds. */
export const CHIP_LIFE = 1.6;
/** The share of a burst thrown at fx 'low', rounded up. */
export const LOW_SHARE = 0.35;
/** A chip's height when it lies on the ground: half its thickness, so it rests flat on the floor. */
export const CHIP_REST = 0.02;
/** m/s², down. */
export const GRAVITY = 9.8;
/** A wooden chip's colour. */
export const WOOD_CHIP = 0xb08a5a;
/** A charcoal chip's colour (a burn's end). */
export const CHAR_CHIP = 0x2a2420;

/** The throw: out along the ground and up, in m/s; the spin, in radians a second; how far round the origin a chip starts. */
const OUT_MIN = 1.5, OUT_MAX = 3;
const UP_MIN = 2, UP_MAX = 4;
const SPIN_MIN = 6, SPIN_MAX = 14;
const JITTER = 0.12;
/** A chip shrinks away over the last this many seconds of its life. */
const FADE = 0.25;

/** A chip's height t s after it was thrown from y0 upward at vy: never below CHIP_REST, where it then lies. */
export function chipHeight(y0: number, vy: number, t: number): number {
  return Math.max(CHIP_REST, y0 + vy * t - 0.5 * GRAVITY * t * t);
}

/** When a chip thrown from y0 upward at vy comes down to CHIP_REST: the later root, or 0 if it starts there or below. */
function landTime(y0: number, vy: number): number {
  const h = y0 - CHIP_REST;
  if (h <= 0 && vy <= 0) return 0;
  return (vy + Math.sqrt(Math.max(0, vy * vy + 2 * GRAVITY * h))) / GRAVITY;
}

const WOOD = new THREE.Color(WOOD_CHIP);
const CHAR = new THREE.Color(CHAR_CHIP);
// Scratch, written and read within one call: nothing is made per frame.
const M = new THREE.Matrix4();
const P = new THREE.Vector3();
const Q = new THREE.Quaternion();
const S = new THREE.Vector3();
const AXIS = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Debris {
  readonly mesh: THREE.InstancedMesh;
  private readonly geometry = new THREE.BoxGeometry(0.16, 0.04, 0.06);
  private readonly material = new THREE.MeshStandardMaterial({ vertexColors: false, roughness: 0.9, metalness: 0 });
  // Each chip's state, by pool slot: where it started, its velocity, its spin axis (unit) and rate, its yaw at rest, its
  // age, when it lands, and whether it is charcoal.
  private readonly x0 = new Float32Array(CHIP_POOL);
  private readonly y0 = new Float32Array(CHIP_POOL);
  private readonly z0 = new Float32Array(CHIP_POOL);
  private readonly vx = new Float32Array(CHIP_POOL);
  private readonly vy = new Float32Array(CHIP_POOL);
  private readonly vz = new Float32Array(CHIP_POOL);
  private readonly ax = new Float32Array(CHIP_POOL);
  private readonly ay = new Float32Array(CHIP_POOL);
  private readonly az = new Float32Array(CHIP_POOL);
  private readonly spin = new Float32Array(CHIP_POOL);
  private readonly yaw = new Float32Array(CHIP_POOL);
  private readonly age = new Float32Array(CHIP_POOL);
  private readonly land = new Float32Array(CHIP_POOL);
  private readonly char = new Uint8Array(CHIP_POOL);
  private live = 0;
  /** Every chip ever thrown: the key of the next burst's randomness. */
  private thrown = 0;
  private low = false;

  constructor() {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, CHIP_POOL);
    mesh.name = 'breakDebris';
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    // The chips fly far from any box three would measure once; and nothing picks them.
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Every slot's colour now, so instanceColor exists from the first compile (USE_INSTANCING_COLOR is in the program).
    for (let i = 0; i < CHIP_POOL; i++) mesh.setColorAt(i, WOOD);
    mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.visible = false; // until a chip is alive
    this.mesh = makeAware(mesh, {
      graphics: (v) => {
        this.low = v.fx === 'low';
      },
    });
  }

  /** Throws n chips (LOW_SHARE of them, rounded up, at fx 'low') from (x, y, z); never past CHIP_POOL alive. Returns how many it threw. */
  burst(x: number, y: number, z: number, n: number, char = false): number {
    const want = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
    const share = this.low ? Math.ceil(want * LOW_SHARE) : want;
    const k = Math.min(share, CHIP_POOL - this.live);
    if (k <= 0 || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return 0;
    const r = rngFor(1, 'debris', this.thrown);
    this.thrown += k;
    const color = char ? CHAR : WOOD;
    for (let j = 0; j < k; j++) {
      const i = this.live++;
      const a = r.next() * Math.PI * 2;
      const out = OUT_MIN + r.next() * (OUT_MAX - OUT_MIN);
      this.x0[i] = x + (r.next() * 2 - 1) * JITTER;
      this.y0[i] = Math.max(CHIP_REST, y + (r.next() * 2 - 1) * JITTER);
      this.z0[i] = z + (r.next() * 2 - 1) * JITTER;
      this.vx[i] = Math.cos(a) * out;
      this.vz[i] = Math.sin(a) * out;
      this.vy[i] = UP_MIN + r.next() * (UP_MAX - UP_MIN);
      AXIS.set(r.next() * 2 - 1, r.next() * 2 - 1, r.next() * 2 - 1);
      if (AXIS.lengthSq() < 1e-6) AXIS.set(1, 0, 0);
      AXIS.normalize();
      this.ax[i] = AXIS.x;
      this.ay[i] = AXIS.y;
      this.az[i] = AXIS.z;
      this.spin[i] = (SPIN_MIN + r.next() * (SPIN_MAX - SPIN_MIN)) * (r.next() < 0.5 ? -1 : 1);
      this.yaw[i] = r.next() * Math.PI * 2;
      this.age[i] = 0;
      this.land[i] = landTime(this.y0[i], this.vy[i]);
      this.char[i] = char ? 1 : 0;
      this.mesh.setColorAt(i, color);
      this.place(i);
    }
    this.mesh.count = this.live;
    this.mesh.visible = true;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
    return k;
  }

  /** Ages and moves the chips, dt real seconds; makes nothing. */
  update(dt: number): void {
    if (this.live === 0) return;
    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    let recolor = false;
    for (let i = 0; i < this.live; ) {
      this.age[i] += step;
      if (this.age[i] >= CHIP_LIFE) {
        const last = --this.live;
        if (i !== last) {
          this.moveSlot(last, i);
          recolor = true;
        }
        continue; // slot i now holds what was the last alive chip: age it too
      }
      this.place(i);
      i++;
    }
    this.mesh.count = this.live;
    this.mesh.visible = this.live > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (recolor) this.mesh.instanceColor!.needsUpdate = true;
  }

  get alive(): number {
    return this.live;
  }

  dispose(): void {
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.live = 0;
    this.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }

  /** Writes chip i's matrix at its age: flying and spinning, then lying flat where it landed, shrinking at the end. */
  private place(i: number): void {
    const t = this.age[i], tl = this.land[i];
    const tf = Math.min(t, tl);
    P.set(this.x0[i] + this.vx[i] * tf, chipHeight(this.y0[i], this.vy[i], t), this.z0[i] + this.vz[i] * tf);
    if (t < tl) {
      AXIS.set(this.ax[i], this.ay[i], this.az[i]);
      Q.setFromAxisAngle(AXIS, this.spin[i] * t);
    } else {
      Q.setFromAxisAngle(UP, this.yaw[i] + this.spin[i] * tl);
    }
    const left = CHIP_LIFE - t;
    const s = left < FADE ? Math.max(0, left / FADE) : 1;
    S.set(s, s, s);
    M.compose(P, Q, S);
    this.mesh.setMatrixAt(i, M);
  }

  /** Moves the chip in slot `from` into slot `to` (a dead chip's), its state and colour. */
  private moveSlot(from: number, to: number): void {
    this.x0[to] = this.x0[from];
    this.y0[to] = this.y0[from];
    this.z0[to] = this.z0[from];
    this.vx[to] = this.vx[from];
    this.vy[to] = this.vy[from];
    this.vz[to] = this.vz[from];
    this.ax[to] = this.ax[from];
    this.ay[to] = this.ay[from];
    this.az[to] = this.az[from];
    this.spin[to] = this.spin[from];
    this.yaw[to] = this.yaw[from];
    this.age[to] = this.age[from];
    this.land[to] = this.land[from];
    this.char[to] = this.char[from];
    this.mesh.setColorAt(to, this.char[to] ? CHAR : WOOD);
  }
}
