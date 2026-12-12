import * as THREE from 'three';
import { makeAware } from '../gfx/aware';
import { mulberry32 } from '../gfx/paint/noise';
import { sessionSurfaces } from '../gfx/surfaces';
import type { Piece } from '../maze';
import { mixHex } from '../sky';
import { pieceDistanceSq } from './pure/contacts';
import { PLINTH_OUT } from './shapes';
import { plainWalls } from './slideIron';

const POOL = 512, GRIT = 64;
const LIFE_MIN = 1.2, LIFE_SPAN = 1;
const MAX_RATE = POOL / (LIFE_MIN + LIFE_SPAN);
const TONE = 0xb4a68e;
const REACH = 20, SOURCES = 8;
const NONE: readonly Piece[] = [];

/** Each of the nearest contacts keeps its own fraction of a puff and the previous pose for measuring speed. */
function contact() {
  return { p: null as Piece | null, warning: false, dist: 0, along: 0, height: 0, speed: 0, owed: 0 };
}

/**
 * Dust and chips share a contact point, just clear of the plinth. Only nearby walls emit. A distant wave never
 * consumes the burst budget of a piece next to the player. Both pools and all work space are built before warmup.
 */
export class WallDust {
  readonly points: THREE.Points;
  private readonly material: THREE.PointsMaterial;
  private readonly pos = new Float32Array(POOL * 3);
  private readonly rgba = new Float32Array(POOL * 4).fill(1);
  private readonly vel = new Float32Array(POOL * 3);
  private readonly life = new Float32Array(POOL);
  private readonly total = new Float32Array(POOL);
  private readonly peak = new Float32Array(POOL);
  private readonly posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
  private readonly rgbaAttr = new THREE.BufferAttribute(this.rgba, 4).setUsage(THREE.DynamicDrawUsage);
  private readonly chips = new StoneChips();
  private readonly plain = plainWalls();
  private readonly random = mulberry32(0x736c6964);
  private readonly tint = new THREE.Color();
  private current = Array.from({ length: SOURCES }, contact);
  private last = Array.from({ length: SOURCES }, contact);
  private live = 0;
  private next = 0;
  private owed = 0;
  private share = 1;

  constructor() {
    for (let i = 0; i < POOL; i++) this.rgba[i * 4 + 3] = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('color', this.rgbaAttr);
    this.material = new THREE.PointsMaterial({
      size: 0.72, map: sessionSurfaces().set('mazepuff').map, color: TONE, vertexColors: true, transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.add(this.chips.mesh);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.name = 'wallDust';
    makeAware(this.points, { graphics: (v) => {
      this.share = v.fx === 'low' ? 0.35 : 1;
      if (v.fx === 'low') this.chips.clear();
    } });
  }

  /** The eye is optional for an overview with no listener. A pause freezes the previous contacts as well as their puffs. */
  update(dt: number, moving: readonly Piece[], fogColor: number, x?: number, z?: number, warnings = NONE): void {
    this.material.color.setHex(mixHex(TONE, fogColor, 0.45));
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    if (!this.plain && x !== undefined && z !== undefined) this.nearby(dt, moving, warnings, x, z);
    else {
      if (!moving.length) this.owed = 0;
      this.owed += Math.min(moving.length * 24, MAX_RATE) * this.share * Math.min(dt, 1);
      for (; this.owed >= 1; this.owed--) this.spawn(moving[Math.floor(this.random() * moving.length)], 0, 1, false);
    }
    this.chips.update(dt);
    if (this.live) this.age(dt);
    this.points.visible = this.live > 0 || this.chips.mesh.visible;
  }

  /** Bounded insertion sort by distance to the wall's surface. No array of hundreds of movers to allocate or sort. */
  private pick(p: Piece, warning: boolean, d: number): void {
    const list = this.current, spare = list[SOURCES - 1];
    if (d >= REACH * REACH || (spare.p && d >= spare.dist)) return;
    let i = SOURCES - 1;
    while (i && (!list[i - 1].p || list[i - 1].dist > d)) {
      list[i] = list[i - 1];
      i--;
    }
    list[i] = spare;
    spare.p = p;
    spare.warning = warning;
    spare.dist = d;
  }

  private nearby(dt: number, moving: readonly Piece[], warnings: readonly Piece[], x: number, z: number): void {
    for (const c of this.current) c.p = null;
    for (const p of moving) this.pick(p, false, pieceDistanceSq(p, x, z));
    for (const p of warnings) this.pick(p, true, pieceDistanceSq(p, x, z));

    for (const c of this.current) {
      const p = c.p;
      if (!p) break;
      c.along = p.alongX ? p.x : p.z;
      c.height = p.y;
      let old;
      for (const prev of this.last) if (prev.p === p) { old = prev; break; }
      const distance = Math.sqrt(c.dist), weight = Math.min(1, (REACH - distance) / 16);
      c.speed = old ? Math.max(-1, Math.min(1, (c.along - old.along) / dt)) : 0;
      const lift = old ? (c.height - old.height) / dt : 0;
      const force = Math.min(1, Math.abs(c.speed) / 0.6 + Math.abs(lift) / 4);
      if (!c.warning && (!old || old.warning) && distance < 10) this.burst(p, c.speed, false);
      // Loose dirt shakes free before travel. Friction builds with speed, then drops away as the stone brakes.
      const rate = c.warning ? 5 : 8 + 20 * force;
      c.owed = (old?.owed ?? 0) + weight * weight * rate * this.share * Math.min(dt, 0.25);
      for (; c.owed >= 1; c.owed--) this.spawn(p, c.speed, c.warning ? 0.32 : 0.6 + 0.4 * force, false);
      if (old) old.p = null;
    }
    // A change of priority or walking away is not an impact.
    for (const c of this.last) {
      const p = c.p;
      if (p && !c.warning && pieceDistanceSq(p, x, z) < 100 && !moving.includes(p)) this.burst(p, c.speed, true);
    }
    const temp = this.last;
    this.last = this.current;
    this.current = temp;
  }

  private burst(p: Piece, speed: number, stop: boolean): void {
    const count = Math.ceil((stop ? 11 : 7) * this.share);
    for (let i = 0; i < count; i++) this.spawn(p, speed, stop ? 1.35 : 1.05, this.share === 1 && i % 2 === 0);
  }

  /** Bias loose grit toward the leading edge. A puff carries some momentum along the track as it rolls outward. */
  private spawn(p: Piece, speed: number, force: number, chip: boolean): void {
    if (this.live === POOL) return;
    while (this.life[this.next] > 0) this.next = (this.next + 1) % POOL;
    const i = this.next, k = i * 3, r = this.random;
    this.next = (i + 1) % POOL;
    this.live++;
    const lead = r() < Math.min(0.6, Math.abs(speed));
    const along = p.halfLen * (lead ? Math.sign(speed) * (0.74 + r() * 0.26) : r() * 2 - 1);
    const side = r() < 0.5 ? -1 : 1;
    const out = side * (p.halfT + PLINTH_OUT + 0.04);
    const outward = side * (0.35 + r() * 0.8) * force;
    const drift = speed * (0.5 + r()) + (r() - 0.5) * 0.35;
    this.pos[k] = p.x + (p.alongX ? along : out);
    this.pos[k + 1] = 0.09 + r() * 0.22;
    this.pos[k + 2] = p.z + (p.alongX ? out : along);
    this.vel[k] = p.alongX ? drift : outward;
    this.vel[k + 1] = (0.32 + r() * 0.65) * force;
    this.vel[k + 2] = p.alongX ? outward : drift;
    this.total[i] = this.life[i] = LIFE_MIN + r() * LIFE_SPAN;
    this.peak[i] = 0.42 * force;
    // Dry mineral dust carries a little of the local stone colour. The heavier chips keep more of it.
    const tint = this.tint.setHex(p.tone === undefined ? 0xffffff : mixHex(0xffffff, p.tone, 0.28));
    this.rgbaAttr.setXYZ(i, tint.r, tint.g, tint.b);
    if (chip) this.chips.throw(this.pos[k], this.pos[k + 2], this.vel[k], this.vel[k + 2], p.tone);
  }

  private age(dt: number): void {
    const drag = Math.exp(-1.6 * dt);
    for (let i = 0; i < POOL; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] = Math.max(0, this.life[i] - dt);
      if (this.life[i] === 0) this.live--;
      const k = i * 3;
      this.vel[k] *= drag;
      this.vel[k + 1] = this.vel[k + 1] * drag - 0.12 * dt;
      this.vel[k + 2] *= drag;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] = Math.max(0.05, this.pos[k + 1] + this.vel[k + 1] * dt);
      this.pos[k + 2] += this.vel[k + 2] * dt;
      const age = 1 - this.life[i] / this.total[i];
      this.rgba[i * 4 + 3] = this.peak[i] * Math.min(age / 0.1, (1 - age) / 0.9);
    }
    this.posAttr.needsUpdate = true;
    this.rgbaAttr.needsUpdate = true;
  }
}

/** Small pieces of flint. A ballistic arc, a short rebound, then a flat rest. One unshadowed draw while any live. */
class StoneChips {
  readonly mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 0.93 }), GRIT);
  private readonly stones = Array.from({ length: GRIT }, () =>
    ({ x: 0, z: 0, vx: 0, vz: 0, up: 0, size: 0, yaw: 0, age: 0, color: new THREE.Color() }));
  private readonly random = mulberry32(0x63686970);
  private readonly dummy = new THREE.Object3D();

  constructor() {
    this.mesh.name = 'wallChips';
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, this.stones[0].color);
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.clear();
  }

  clear(): void {
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  throw(x: number, z: number, vx: number, vz: number, tone = 0xa59b86): void {
    if (this.mesh.count >= GRIT) return;
    const s = this.stones[this.mesh.count++], r = this.random;
    s.x = x;
    s.z = z;
    s.vx = vx * 1.6;
    s.vz = vz * 1.6;
    s.up = 1.2 + r() * 1.8;
    s.size = 0.025 + r() * 0.045;
    s.yaw = r() * Math.PI * 2;
    s.color.setHex(mixHex(0xa59b86, tone, 0.62)).multiplyScalar(0.5 + r());
    s.age = 0;
  }

  update(dt: number): void {
    const mesh = this.mesh, o = this.dummy;
    if (!mesh.count) return;
    for (let i = 0; i < mesh.count;) {
      const s = this.stones[i];
      s.age += dt;
      if (s.age >= 2.1) {
        this.stones[i] = this.stones[--mesh.count];
        this.stones[mesh.count] = s;
        continue;
      }
      const first = s.up / 4.9, t = Math.min(first, s.age), bounce = Math.min(first * 0.28, s.age - t);
      const travel = t + 0.45 * bounce, size = s.size * Math.min(1, (2.1 - s.age) / 0.35);
      const y = size * 0.52 + t * (s.up - 4.9 * t) + bounce * (0.28 * s.up - 4.9 * bounce);
      o.position.set(s.x + travel * s.vx, y, s.z + travel * s.vz);
      o.rotation.set(Math.sin(t / first * Math.PI) * 4, s.yaw + 13 * travel, 0);
      o.scale.set(size, size * 0.58, size * 0.8);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      mesh.setColorAt(i++, s.color);
    }
    mesh.visible = mesh.count > 0;
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
  }
}
