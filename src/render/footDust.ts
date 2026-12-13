import * as THREE from 'three';
import { surfaceAt } from './base/pure/surface';
import type { FootRing } from './footfall';
import { makeAware } from './gfx/aware';
import { GROUND_SETS } from './gfx/paint/groundSets';
import { sessionSurfaces } from './gfx/surfaces';
import { STILL_SPEED } from './playerFigure';
import { mixHex } from './sky';

// Foot dust: a puff kicked up where a foot comes down on dirt or soil, more at a run, and a bigger one as you stop short.
// One Points over a fixed pool recycled in spawn order, each puff the session's `mazepuff` sprite (as the walls' dust, in
// render/maze). The ring is the frame's touch-downs (render/footfall): yours in third person, the people's near. Nothing
// here is allocated per frame.

/** The puffs the pool holds; the oldest is recycled first. */
export const DUST_FOOT_POOL = 256;

/** Particles in a walking puff, a running puff and a stop's (3 at fx low). */
const WALK_PARTICLES = 2;
const RUN_PARTICLES = 5;
const STOP_PARTICLES = 6;
const STOP_PARTICLES_LOW = 3;
/** Each particle's most alpha: lighter for a walk's puff, fuller for a run's and a stop's. */
const WALK_ALPHA = 0.25;
const RUN_ALPHA = 0.45;
const STOP_ALPHA = 0.45;
/** How fast the particles of each puff leave the foot (m/s, at least and a span more), and how fast they rise. */
const WALK_OUT: readonly [number, number] = [0.15, 0.3];
const RUN_OUT: readonly [number, number] = [0.3, 0.6];
const STOP_OUT: readonly [number, number] = [0.5, 0.6];
const RISE_MIN = 0.1;
const RISE_SPAN = 0.3;
/** A puff lives this long (s) at least, and a span more. */
const LIFE_MIN = 0.5;
const LIFE_SPAN = 0.4;
/** Keep kicked-up dust in step with the painted ground, even before the textures load. */
function groundTone(surface: 'dirt' | 'soil'): number {
  const [r, g, b] = GROUND_SETS[surface].flat;
  return (r << 16) | (g << 8) | b;
}
/**
 * Dry dust is paler than the ground it rises from (R41): each ground's tone is mixed DRY of the way toward this pale
 * warm beige, once, before the fog's haze.
 */
export const DUST_PALE = 0xcdbb9c;
export const DRY = 0.45;
/** Each ground's dust: its tone dried toward DUST_PALE. */
const DIRT_DUST = mixHex(groundTone('dirt'), DUST_PALE, DRY);
const SOIL_DUST = mixHex(groundTone('soil'), DUST_PALE, DRY);
/** Share of the fog colour mixed into the (unlit) dust, so it darkens and cools with the light, as the walls' dust does. */
export const HAZE = 0.45;
const KIND_DIRT = 0;
const KIND_SOIL = 1;

export class FootDust {
  readonly points: THREE.Points;
  private readonly pos = new Float32Array(DUST_FOOT_POOL * 3);
  /** RGBA, written each frame a puff is alive; alpha 0 is a free slot. */
  private readonly rgba = new Float32Array(DUST_FOOT_POOL * 4).fill(1);
  private readonly vel = new Float32Array(DUST_FOOT_POOL * 3);
  /** Seconds left, 0 when free. */
  private readonly life = new Float32Array(DUST_FOOT_POOL);
  private readonly lifeTotal = new Float32Array(DUST_FOOT_POOL).fill(1);
  /** The most alpha each particle reaches. */
  private readonly peak = new Float32Array(DUST_FOOT_POOL);
  /** KIND_DIRT or KIND_SOIL: which tone each particle wears. */
  private readonly kind = new Uint8Array(DUST_FOOT_POOL);
  private readonly posAttr: THREE.BufferAttribute;
  private readonly rgbaAttr: THREE.BufferAttribute;
  /** The two dusts' tones as this frame's haze leaves them (linear, as vertex colours are). */
  private readonly dirtNow = new THREE.Color();
  private readonly soilNow = new THREE.Color();
  private next = 0;
  /** Running contacts on dirt or soil counted so far, for fx low to puff every second one. */
  private runs = 0;
  /** Whether the last frame had a puff alive: the frame one dies, the last (clear) state is still uploaded. */
  private shown = false;
  /** fx low: only running puffs, every second contact, and a stop's puff is half. */
  private low = false;

  constructor() {
    for (let i = 0; i < DUST_FOOT_POOL; i++) this.rgba[i * 4 + 3] = 0;
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.rgbaAttr = new THREE.BufferAttribute(this.rgba, 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('color', this.rgbaAttr);
    const material = new THREE.PointsMaterial({
      size: 0.4, map: sessionSurfaces().set('mazepuff').map, vertexColors: true, transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(geo, material);
    this.points.frustumCulled = false; // the puffs move every frame; their bounds are never computed
    this.points.visible = false; // nothing alive, nothing drawn
    this.points.name = 'footDust';
    makeAware(this.points, { graphics: (v) => void (this.low = v.fx === 'low') });
  }

  /** Puffs where this frame's touch-downs landed on dirt or soil, then ages the rest. Seconds of the game's clock. */
  update(dt: number, ring: FootRing, fogColor: number): void {
    this.dirtNow.setHex(mixHex(DIRT_DUST, fogColor, HAZE));
    this.soilNow.setHex(mixHex(SOIL_DUST, fogColor, HAZE));
    for (let i = 0; i < ring.count; i++) {
      const e = ring.events[i];
      this.contact(e.x, e.z, e.run);
    }

    const drag = Math.exp(-2.2 * dt);
    let live = 0;
    for (let i = 0; i < DUST_FOOT_POOL; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] = Math.max(0, this.life[i] - dt);
      const k = i * 3, c = i * 4;
      this.vel[k] *= drag;
      this.vel[k + 1] = this.vel[k + 1] * drag - 0.05 * dt;
      this.vel[k + 2] *= drag;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] = Math.max(0.03, this.pos[k + 1] + this.vel[k + 1] * dt);
      this.pos[k + 2] += this.vel[k + 2] * dt;
      // Swell in over the first fifth of the life, thin out over the rest.
      const age = 1 - this.life[i] / this.lifeTotal[i];
      const tone = this.kind[i] === KIND_SOIL ? this.soilNow : this.dirtNow;
      this.rgba[c] = tone.r;
      this.rgba[c + 1] = tone.g;
      this.rgba[c + 2] = tone.b;
      if (this.life[i] > 0) {
        this.rgba[c + 3] = this.peak[i] * Math.min(age / 0.2, (1 - age) / 0.8);
        live++;
      } else this.rgba[c + 3] = 0;
    }
    const any = live > 0;
    if (any || this.shown) {
      this.posAttr.needsUpdate = true;
      this.rgbaAttr.needsUpdate = true;
    }
    this.shown = any;
    this.points.visible = any;
  }

  /**
   * A foot coming down at (x, z), at a run or not: a puff on dirt or soil, none on the rest. At fx low only a run puffs,
   * every second one, whole.
   */
  private contact(x: number, z: number, run: boolean): void {
    const kind = this.kindAt(x, z);
    if (kind < 0) return;
    if (this.low) {
      if (!run) return;
      if ((this.runs++ & 1) === 1) return;
    }
    if (run) this.puff(x, z, kind, RUN_PARTICLES, RUN_ALPHA, RUN_OUT);
    else this.puff(x, z, kind, WALK_PARTICLES, WALK_ALPHA, WALK_OUT);
  }

  /**
   * The puff of a stop at (x, z): 6 particles, 3 at fx low, on dirt or soil; none elsewhere. The game calls it as the
   * player's speed drops short (StopWatch).
   */
  stop(x: number, z: number): void {
    const kind = this.kindAt(x, z);
    if (kind < 0) return;
    this.puff(x, z, kind, this.low ? STOP_PARTICLES_LOW : STOP_PARTICLES, STOP_ALPHA, STOP_OUT);
  }

  /** KIND_DIRT or KIND_SOIL for the ground at (x, z), else −1 (grass, planks and stone raise none). */
  private kindAt(x: number, z: number): number {
    const s = surfaceAt(x, z);
    return s === 'dirt' ? KIND_DIRT : s === 'soil' ? KIND_SOIL : -1;
  }

  /** `n` particles at the foot, each out in its own direction at a speed in `out` (at least, and a span more) and rising. */
  private puff(x: number, z: number, kind: number, n: number, alpha: number, out: readonly [number, number]): void {
    // Cosmetic randomness, so Math.random is allowed here.
    for (let j = 0; j < n; j++) {
      const i = this.next;
      this.next = (this.next + 1) % DUST_FOOT_POOL;
      const k = i * 3, a = Math.random() * Math.PI * 2, s = out[0] + Math.random() * out[1];
      this.pos[k] = x + (Math.random() - 0.5) * 0.2;
      this.pos[k + 1] = 0.05 + Math.random() * 0.1;
      this.pos[k + 2] = z + (Math.random() - 0.5) * 0.2;
      this.vel[k] = Math.cos(a) * s;
      this.vel[k + 1] = RISE_MIN + Math.random() * RISE_SPAN;
      this.vel[k + 2] = Math.sin(a) * s;
      this.lifeTotal[i] = this.life[i] = LIFE_MIN + Math.random() * LIFE_SPAN;
      this.peak[i] = alpha;
      this.kind[i] = kind;
      this.rgba[i * 4 + 3] = 0;
    }
  }
}

/** A stop is a drop of this many m/s... */
export const STOP_DROP = 2;
/** ...within this many seconds. */
export const STOP_WITHIN = 0.25;
/** Speeds kept: at 240 frames a second they still span STOP_WITHIN. */
const STOP_SAMPLES = 64;

/**
 * Whether a body has just stopped short: its speed fell by STOP_DROP m/s or more within STOP_WITHIN s, to a stand (under
 * STILL_SPEED, R37: a sprint let go, the stamina out or a crouch mid-walk leaves it moving, and is no stop). It keeps the
 * last STOP_SAMPLES speeds with their ages in two fixed buffers, and says so once per stop: after it calls one it forgets
 * the speeds before, so the speed has to build again to make another. Pure, and it makes nothing.
 */
export class StopWatch {
  private readonly age = new Float32Array(STOP_SAMPLES).fill(Infinity);
  private readonly speed = new Float32Array(STOP_SAMPLES);
  private at = 0;

  /** Takes this frame's `speed` (m/s) after `dt` s; true when it makes a stop. A frame of no time (held) says nothing. */
  step(dt: number, speed: number): boolean {
    if (!(dt > 0)) return false;
    let top = speed;
    for (let i = 0; i < STOP_SAMPLES; i++) {
      this.age[i] += dt;
      if (this.age[i] <= STOP_WITHIN && this.speed[i] > top) top = this.speed[i];
    }
    this.age[this.at] = 0;
    this.speed[this.at] = speed;
    this.at = (this.at + 1) % STOP_SAMPLES;
    if (top - speed < STOP_DROP || speed >= STILL_SPEED) return false;
    this.reset();
    return true;
  }

  /** Forgets every speed so far: a body not shown cannot stop. */
  reset(): void {
    this.age.fill(Infinity);
  }
}
