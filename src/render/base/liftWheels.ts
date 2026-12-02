import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mergeParts, part, type Part } from '../props';
import { AXLE, COIL_R, DRUM_AT, SHEAVE_AT, SHEAVE_R, turnedFrame } from './lift';

const IRON = 0x3a3c3e;
const RIM = 0x55585a;

type V3 = readonly [number, number, number];

/** A box. */
function box(w: number, h: number, d: number): THREE.BoxGeometry {
  return new THREE.BoxGeometry(w, h, d);
}

/** A cylinder along local x, `len` long, at x = `x`, with its middle `r` out from the axle at angle `a` (0 is up). */
function rod(radius: number, len: number, sides: number, x: number, r: number, a: number): Part {
  return part(new THREE.CylinderGeometry(radius, radius, len, sides), IRON, [x, r * Math.cos(a), r * Math.sin(a)], [0, 0, Math.PI / 2]);
}

/**
 * The sheave in its own frame (local x is the axle, local z the run), at rest: a rim, two groove flanges, six spokes and
 * a hub. Its outer radius is SHEAVE_R + 0.04, under the beam.
 */
function sheaveParts(): Part[] {
  const out: Part[] = [
    part(new THREE.TorusGeometry(SHEAVE_R - 0.01, 0.03, 6, 24), IRON, [0, 0, 0], [0, Math.PI / 2, 0]),
    part(new THREE.CylinderGeometry(0.07, 0.07, 0.12, 12), IRON, [0, 0, 0], [0, 0, Math.PI / 2]),
  ];
  for (const x of [-0.04, 0.04]) out.push(part(new THREE.TorusGeometry(SHEAVE_R + 0.005, 0.012, 4, 24), RIM, [x, 0, 0], [0, Math.PI / 2, 0]));
  // Six spokes, each from the hub out to the rim's middle: a box along local y, turned about x and moved out along its length.
  const from = 0.06, to = SHEAVE_R - 0.01;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, mid = (from + to) / 2;
    out.push(part(box(0.035, to - from, 0.03), IRON, [0, mid * Math.cos(a), mid * Math.sin(a)], [a, 0, 0]));
  }
  return out;
}

/**
 * The winch drum's turning parts in their own frame, at rest: a flange and six bolt heads at each end, the ratchet gear
 * outside the +x flange (its teeth under the pawl), and a handle arm on each side, one up and one down, with its handle.
 * The coil itself is the rope's, drawn with the winch frame (render/base/yard).
 */
function drumParts(): Part[] {
  const out: Part[] = [];
  for (const s of [-1, 1]) {
    out.push(part(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 20), RIM, [s * 0.24, 0, 0], [0, 0, Math.PI / 2]));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.2;
      out.push(part(box(0.02, 0.04, 0.04), IRON, [s * 0.262, 0.22 * Math.cos(a), 0.22 * Math.sin(a)], [a, 0, 0]));
    }
  }
  // The ratchet gear: between the +x flange (to 0.255) and the +x side frame (from 0.28), at most 0.02 thick.
  out.push(part(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 20), IRON, [0.267, 0, 0], [0, 0, Math.PI / 2]));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    out.push(part(box(0.02, 0.05, 0.04), IRON, [0.267, 0.22 * Math.cos(a), 0.22 * Math.sin(a)], [a, 0, 0]));
  }
  // The handle arms: out past each side frame, opposite ways, each with its handle out to |x| = 0.55.
  for (const s of [-1, 1]) {
    const a = s === 1 ? 0 : Math.PI;
    out.push(part(box(0.03, 0.28, 0.05), IRON, [s * 0.42, 0.14 * Math.cos(a), 0.14 * Math.sin(a)], [a, 0, 0]));
    out.push(rod(0.022, 0.13, 6, s * 0.485, 0.25, a));
  }
  return out;
}

/** The parts' geometry moved into the hatch frame. */
function placed(parts: Part[], at: V3): THREE.BufferGeometry {
  return mergeParts(parts).applyMatrix4(turnedFrame(at));
}

/** The vertex range of one part of the wheels' geometry. */
interface Range { readonly start: number; readonly count: number }

/** What one wheel needs to be turned: its pivot, where its vertices are, and the sphere that holds all its poses. */
interface Wheel {
  readonly range: Range;
  readonly pivot: THREE.Vector3;
}

/**
 * The sheave over the shaft and the drum's turning parts (flanges, ratchet gear, handles), as ONE mesh in the iron: one
 * draw and one shadow call. Built in the hatch's frame, at the pose of nothing paid out; turn(travel) sets each part to
 * the angle `travel` metres of rope paid out make it (lift.wheelTurns), from its rest vertices, so it is state-free: the
 * same travel gives the same vertices however it was reached, and a reload mid-rise shows the right angle. Its vertices
 * are turned on the CPU, only when the travel changes; the renderer reads its bounding sphere, which holds every pose.
 * Nothing here depends on a graphics value (no makeAware), and its shadow follows the renderer's shadow switch, as the
 * car's does.
 */
export class LiftWheels extends THREE.Mesh {
  readonly sheave: Range;
  readonly drum: Range;
  private readonly wheels: readonly Wheel[];
  /** Each wheel's radius for the rope's run over it, in the order of `wheels`: its turn is -travel / radius (lift.wheelTurns). */
  private readonly radii: readonly number[] = [SHEAVE_R, COIL_R];
  private readonly restPosition: Float32Array;
  private readonly restNormal: Float32Array;
  private readonly turning = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private readonly axle = new THREE.Vector3(AXLE[0], AXLE[1], AXLE[2]);
  private turned = Number.NaN;

  constructor(material: THREE.Material) {
    const sheave = placed(sheaveParts(), SHEAVE_AT);
    const drum = placed(drumParts(), DRUM_AT);
    const ns = sheave.getAttribute('position').count, nd = drum.getAttribute('position').count;
    const geo = mergeGeometries([sheave, drum]);
    if (!geo) throw new Error('LiftWheels: the parts do not share attributes');
    super(geo, material);
    this.name = 'cageWheels';
    this.castShadow = this.receiveShadow = true;
    this.sheave = { start: 0, count: ns };
    this.drum = { start: ns, count: nd };
    this.wheels = [
      { range: this.sheave, pivot: new THREE.Vector3(SHEAVE_AT[0], SHEAVE_AT[1], SHEAVE_AT[2]) },
      { range: this.drum, pivot: new THREE.Vector3(DRUM_AT[0], DRUM_AT[1], DRUM_AT[2]) },
    ];
    // Rewritten on every move of the car: a hint to the driver that these buffers are not static.
    (geo.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    (geo.getAttribute('normal') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    this.restPosition = (geo.getAttribute('position').array as Float32Array).slice();
    this.restNormal = (geo.getAttribute('normal').array as Float32Array).slice();
    // One sphere for every pose: a sphere per part about its pivot (a turn keeps every distance from it), merged.
    const sphere = new THREE.Sphere();
    const own = new THREE.Sphere();
    for (const [i, w] of this.wheels.entries()) {
      let r2 = 0;
      for (let j = w.range.start; j < w.range.start + w.range.count; j++) {
        r2 = Math.max(r2, this.v.fromArray(this.restPosition, j * 3).distanceToSquared(w.pivot));
      }
      own.set(w.pivot, Math.sqrt(r2) + 1e-4);
      if (i === 0) sphere.copy(own);
      else sphere.union(own);
    }
    geo.boundingSphere = sphere;
  }

  /** Sets the sheave and the drum to the angles of `travel` metres of rope paid out (≥ 0), as from the rest vertices. */
  turn(travel: number): void {
    if (travel === this.turned) return;
    this.turned = travel;
    const geo = this.geometry;
    const position = geo.getAttribute('position') as THREE.BufferAttribute, normal = geo.getAttribute('normal') as THREE.BufferAttribute;
    const pos = position.array as Float32Array, nor = normal.array as Float32Array;
    const m = this.turning, v = this.v, wheels = this.wheels;
    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      m.makeRotationAxis(this.axle, -travel / this.radii[i]); // as lift.wheelTurns: the sheave's, then the drum's
      const p = w.pivot;
      for (let j = w.range.start, end = j + w.range.count; j < end; j++) {
        const k = j * 3;
        v.fromArray(this.restPosition, k).sub(p).applyMatrix4(m).add(p).toArray(pos, k);
        v.fromArray(this.restNormal, k).transformDirection(m).toArray(nor, k);
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
    geo.boundingBox = null;
  }

  /** Frees its geometry (the material is the cage's). */
  dispose(): void {
    this.geometry.dispose();
  }
}
