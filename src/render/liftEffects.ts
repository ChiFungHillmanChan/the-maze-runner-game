import * as THREE from 'three';
import { mulberry32 } from '../core/rng';
import { CHAIN_AT } from '../story/lift';
import { CHAIN_JOINTS, LINKS_PER_SIDE, chainPieces } from './liftProps';
import { mergeParts, type Part } from './props';

export type LiftImpact = 'chain' | 'blocked' | 'release' | 'glass';

const STEP = 1 / 120, SETTLE = 1.5;
const V = THREE.Vector3;
const HALF = LINKS_PER_SIDE;
const LOCK = new V(0, 0.49, 0.046);
const vertices = (p: Part): number => p.geo.index?.count ?? p.geo.getAttribute('position').count;

// Each closed chain is one static draw. During motion its replacement is also one draw, with
// rigid links rotated between joints. The middle joint is doubled so it can separate on release.
class MovingChain {
  readonly geometry: THREE.BufferGeometry;
  private readonly source: THREE.BufferAttribute;
  private readonly normals: THREE.BufferAttribute;
  private readonly position: THREE.BufferAttribute;
  private readonly normal: THREE.BufferAttribute;
  private readonly frameCount: number;
  private readonly linkCount: number;
  private readonly points = [...CHAIN_JOINTS.slice(0, HALF + 1), ...CHAIN_JOINTS.slice(HALF)].map((p) => p.clone());
  private readonly prev = this.points.map((p) => p.clone());
  private readonly lengths = CHAIN_JOINTS.slice(1).map((p, i) => p.distanceTo(CHAIN_JOINTS[i]));
  private readonly delta = new V();
  private readonly start = new V();
  private readonly end = new V();
  private readonly v = new V();
  private readonly rot = new THREE.Quaternion();
  private steps = 0;

  constructor(readonly thick: boolean) {
    const { posts, links, lock } = chainPieces(thick);
    this.frameCount = posts.reduce((n, p) => n + vertices(p), 0);
    this.linkCount = vertices(links[0]);
    this.geometry = mergeParts([...posts, ...links, ...lock]);
    this.position = (this.geometry.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    this.normal = (this.geometry.getAttribute('normal') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    this.source = this.position.clone();
    this.normals = this.normal.clone();
    this.geometry.boundingSphere = new THREE.Sphere(new V(0, 0.45, 0), 2.7);
  }

  startFall(): void {
    this.steps = 0;
    for (let j = 0; j < this.points.length; j++) {
      const p = this.points[j].copy(CHAIN_JOINTS[j > HALF ? j - 1 : j]);
      const f = 1 - Math.abs(p.x) / 1.3;
      this.prev[j].copy(p).addScaledVector(this.delta.set(j > HALF ? -1.1 : 1.1, 1.12, -2.65 * f), f * STEP);
    }
  }

  // Two strings with pinned end points. Integrate at a fixed rate so slow frames do not
  // stretch the links. Keep loose ends above the path and on the outside of the curb.
  private fallStep(): void {
    const p = this.points, d = this.delta, floor = this.thick ? 0.101 : 0.07;
    for (let j = 1; j < p.length - 1; j++) {
      const a = p[j];
      d.subVectors(a, this.prev[j]).multiplyScalar(a.y <= floor + 0.001 ? 0.68 : 0.993);
      this.prev[j].copy(a);
      a.add(d);
      a.y -= 9.81 * STEP * STEP;
    }
    for (let k = 0; k < 6; k++) {
      for (let right = 0; right < 2; right++) {
        for (let i = 0; i < HALF; i++) {
          const a = p[right ? p.length - 1 - i : i], b = p[right ? p.length - 2 - i : i + 1];
          d.subVectors(b, a);
          const scale = 1 - this.lengths[i] / Math.max(1e-6, d.length());
          if (i) a.addScaledVector(d, 0.5 * scale);
          b.addScaledVector(d, i ? -0.5 * scale : -scale);
          b.y = Math.max(floor, b.y);
          b.z = Math.max(-0.20, b.z);
        }
      }
    }
  }

  private move(first: number, end: number, from: THREE.Vector3, to: THREE.Vector3): void {
    for (let j = first; j < end; j++) {
      const v = this.v.fromBufferAttribute(this.source, j).sub(from).applyQuaternion(this.rot).add(to);
      this.position.setXYZ(j, v.x, v.y, v.z);
      v.fromBufferAttribute(this.normals, j).applyQuaternion(this.rot);
      this.normal.setXYZ(j, v.x, v.y, v.z);
    }
  }

  pose(action: Exclude<LiftImpact, 'glass'>, t: number): void {
    const release = action === 'release', blocked = action === 'blocked';
    const amplitude = blocked ? 0.018 : this.thick ? 0.095 : 0.13;
    const swing = amplitude * Math.exp(-(blocked ? 13 : 6) * t) * Math.cos((blocked ? 78 : 28) * t);
    if (release) {
      // An exact quarter second made of fifteen 60 Hz frames can land just below tick 30.
      const target = Math.floor((t + 1e-9) / STEP);
      while (this.steps < target) { this.fallStep(); this.steps++; }
    } else {
      for (let j = 0; j < this.points.length; j++) {
        const p = this.points[j].copy(CHAIN_JOINTS[j > HALF ? j - 1 : j]);
        const offset = swing * Math.cos(Math.PI * p.x / 2.6);
        p.z -= offset;
        p.y -= 0.42 * offset;
      }
    }
    let first = this.frameCount;
    const { start, end, delta, points } = this;
    for (let i = 0; i < this.lengths.length; i++) {
      const j = i >= HALF ? i + 1 : i;
      this.rot.setFromUnitVectors(start.subVectors(CHAIN_JOINTS[i + 1], CHAIN_JOINTS[i]).normalize(), end.subVectors(points[j + 1], points[j]).normalize());
      start.lerpVectors(CHAIN_JOINTS[i], CHAIN_JOINTS[i + 1], 0.5);
      end.lerpVectors(points[j], points[j + 1], 0.5);
      this.move(first, first + this.linkCount, start, end);
      first += this.linkCount;
    }
    if (release) {
      const s = Math.min(t / 0.292, 1);
      const bounce = Math.max(0, 1 - Math.abs(t - 0.353) / 0.061);
      this.rot.setFromAxisAngle(delta.set(1, 0, 0), -s * Math.PI / 2 + bounce * 0.23);
      end.set(0.22 * s, Math.max(0.045, LOCK.y - 0.1 * t - 4.905 * t * t) + 0.04 * bounce, LOCK.z + 0.32 * s);
    } else {
      this.rot.setFromAxisAngle(delta.set(1, 0, 0), swing * 2.5);
      end.copy(LOCK).addScaledVector(delta.set(0, -0.42, -1), swing);
    }
    this.move(first, this.position.count, LOCK, end);
    this.position.needsUpdate = this.normal.needsUpdate = true;
  }
}

// One transient draw. Each splinter gets a translucent face and a narrow, light-catching bevel.
// For the sparks the same two triangles are an orange trail and its incandescent centre.
const PIECES = 30;
class Debris {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly positions = new THREE.BufferAttribute(new Float32Array(PIECES * 6 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly colours = new THREE.BufferAttribute(new Float32Array(PIECES * 6 * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly shards = Array.from({ length: PIECES }, () => ({
    points: Array.from({ length: 6 }, () => new V()), centre: new V(), speed: new V(), axis: new V(), spin: 0,
  }));
  private readonly q = new THREE.Quaternion();
  private readonly v = new V();
  private readonly at = new V();
  private glass = false;
  private age = 0;

  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.positions);
    geo.setAttribute('color', this.colours);
    geo.boundingSphere = new THREE.Sphere(new V(0, 1, 0), 2.8);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: false, forceSinglePass: true,
    }));
    this.mesh.name = 'liftDebris';
    this.mesh.visible = false;
  }

  start(cabinet?: THREE.Group): void {
    const random = mulberry32(cabinet ? 711 : 236), colour = new THREE.Color();
    this.glass = !!cabinet;
    this.age = 0;
    this.mesh.visible = true;
    this.mesh.position.set(CHAIN_AT.x, 0, CHAIN_AT.z);
    this.mesh.rotation.y = 0;
    if (cabinet) {
      this.mesh.position.copy(cabinet.position);
      this.mesh.rotation.y = cabinet.rotation.y;
    }
    this.shards.forEach((s, i) => {
      const [a, b, c, d, e, f] = s.points;
      if (cabinet) {
        // A jittered 6 by 5 distribution keeps the fragments over the whole opening, with
        // independent fracture directions and no common vanishing point at the strike.
        const angle = random() * 2 * Math.PI, length = 0.035 + random() ** 2 * 0.081;
        const breadth = 0.014 + random() * 0.048;
        this.q.setFromAxisAngle(this.v.set(0, 0, 1), angle);
        a.set(length, 0, 0).applyQuaternion(this.q);
        b.set(-length, breadth * 0.58, 0).applyQuaternion(this.q);
        c.set(-length * random(), -breadth * 0.42, 0).applyQuaternion(this.q);
        const x = 0.62 * ((i % 6 + random()) / 6 - 0.5);
        const y = 0.60 * ((Math.floor(i / 6) + random()) / 5 - 0.5);
        s.centre.set(
          Math.max(-0.31 - Math.min(a.x, b.x, c.x), Math.min(0.31 - Math.max(a.x, b.x, c.x), x)),
          Math.max(-0.30 - Math.min(a.y, b.y, c.y), Math.min(0.30 - Math.max(a.y, b.y, c.y), y)),
          0.065,
        );
        d.copy(a); e.copy(b); f.copy(b).lerp(c, 0.05 + random() * 0.06);
        s.speed.set(s.centre.x * 3 + random() - 0.5, random() * 1.5 + s.centre.y * 2, 0.84 + random() * 0.75);
        s.centre.y += 1.30;
        s.axis.set(random(), random(), random() - 0.5).normalize();
        s.spin = (i % 2 ? -1 : 1) * (5 + random() * 9);
        const base = 6 * i;
        this.colours.setXYZW(base, 0.52, 0.84, 0.92, 0.06);
        this.colours.setXYZW(base + 1, 0.42, 0.74, 0.81, 0.12 + random() * 0.17);
        this.colours.setXYZW(base + 2, 0.20, 0.48, 0.60, 0.09);
        for (let k = 3; k < 6; k++) this.colours.setXYZW(base + k, 0.85, 0.98, 1, 0.75);
      } else {
        // Keep the tapered streak broadside to a player facing the door, even near horizontal.
        const angle = random() * Math.PI * 2, speed = 1.6 + 2.7 * random();
        const x = Math.cos(angle), y = Math.sin(angle), width = 0.006 + random() * 0.007;
        s.centre.set(0, 0.60, 0.10);
        s.speed.set(speed * x, 0.8 + y * speed * 0.72, 0.25 + random() * 0.74);
        a.copy(s.speed).multiplyScalar(0.016 + random() * 0.033);
        b.set(-y * width, x * width, 0); c.copy(b).negate();
        d.copy(a); e.copy(b).multiplyScalar(0.36); f.copy(c).multiplyScalar(0.36);
        s.axis.set(0, 0, 1); s.spin = 0;
        colour.setHex(i % 3 ? 0xff8a14 : 0xffb729);
        for (let k = 0; k < 3; k++) this.colours.setXYZW(6 * i + k, colour.r, colour.g, colour.b, k ? 0.76 : 1);
        for (let k = 3; k < 6; k++) this.colours.setXYZW(6 * i + k, 1, 1, 0.78, k === 3 ? 1 : 0.58);
      }
    });
    this.colours.needsUpdate = true;
    this.step(0);
  }

  step(dt: number): void {
    if (!this.mesh.visible) return;
    const t = this.age += dt, life = this.glass ? 0.78 : 0.27;
    if (t >= life) { this.mesh.visible = false; return; }
    const fade = Math.min(1, (life - t) * 5);
    this.mesh.material.opacity = fade;
    this.shards.forEach((s, i) => {
      this.at.copy(s.centre).addScaledVector(s.speed, t);
      this.at.y -= 4.905 * t * t;
      this.q.setFromAxisAngle(s.axis, s.spin * t);
      if (this.glass) {
        const shine = 0.12 + 0.83 * Math.cos(i * 1.7 + s.spin * t) ** 4;
        for (let j = 3; j < 6; j++) this.colours.setW(6 * i + j, shine);
      }
      for (let j = 0; j < 6; j++) {
        const v = this.v.copy(s.points[j]).applyQuaternion(this.q).add(this.at);
        this.positions.setXYZ(i * 6 + j, v.x, Math.max(0.008, v.y), Math.max(0.065, v.z));
      }
    });
    this.positions.needsUpdate = true;
    if (this.glass) this.colours.needsUpdate = true;
  }
}

export class LiftEffects {
  private readonly bits = new Debris();
  private readonly links: THREE.Mesh;
  private chain?: MovingChain;
  private action: Exclude<LiftImpact, 'glass'> | null = null;
  private age = 0;

  constructor(scene: THREE.Scene, material: THREE.Material) {
    this.links = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.links.name = 'liftLinks';
    this.links.position.set(CHAIN_AT.x, 0, CHAIN_AT.z);
    this.links.visible = false;
    this.links.castShadow = this.links.receiveShadow = true;
    scene.add(this.links, this.bits.mesh);
  }

  impact(action: LiftImpact, thick: boolean, reduced: boolean, cabinet?: THREE.Group): void {
    this.bits.mesh.visible = false;
    if (action === 'glass') {
      if (cabinet && !reduced) this.bits.start(cabinet);
      return;
    }
    if (reduced && action !== 'release') { this.action = null; return; }
    if (this.chain?.thick !== thick) {
      this.links.geometry.dispose();
      this.chain = new MovingChain(thick);
      this.links.geometry = this.chain.geometry;
    }
    this.action = action;
    this.age = reduced ? SETTLE : 0;
    if (action === 'release') this.chain.startFall();
    this.chain.pose(action, this.age);
    if (action !== 'blocked' && !reduced) this.bits.start();
  }

  step(dt: number): void {
    this.bits.step(dt);
    if (!this.action || this.age >= SETTLE) return;
    this.age = Math.min(SETTLE, this.age + dt);
    if (this.action !== 'release' && this.age >= 0.62) this.action = null;
    else this.chain!.pose(this.action, this.age);
  }

  /** Only override the closed chain during its reaction. A replaced chain retires the loose ends. */
  sync(closed: THREE.Group | undefined, present: boolean, above: boolean): void {
    if (!above && !present) this.bits.mesh.visible = false;
    if (this.action === 'release' && present) this.action = null;
    this.links.visible = this.action === 'release' ? above : !!this.action && present;
    if (closed) closed.visible = present && !this.links.visible;
  }

  dispose(): void {
    this.links.removeFromParent();
    this.links.geometry.dispose();
    this.bits.mesh.removeFromParent();
    this.bits.mesh.geometry.dispose();
    this.bits.mesh.material.dispose();
  }
}
