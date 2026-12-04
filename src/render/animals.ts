import * as THREE from 'three';
import type { BaseBox } from '../core/baseLayout';
import { figureYaw } from './characters';
import { smoothed } from './base/smooth';
import { mergeParts, part, type Part } from './props';

// The goats in the pen (spec §6.1, the herder's): five, built in code as one instanced draw, each ambling round a loop
// of its own. Where a goat is comes from goatSpot, a pure function of time, so they never need saving. Look C's material:
// a smooth, matte standard material over the coat's colour, each part's normals averaged where its corners meet (smoothed),
// so the light rolls over a goat's body and head instead of breaking on the box faces they are cut from.

export const GOAT_COUNT = 5;

/** Metres a goat's middle keeps inside the pen's fence: room for its body. */
const KEEP_IN = 1.1;

/**
 * Each goat's loop, in units of the pen's half-size inside KEEP_IN: an ellipse about (cu, cv), ru across and rv deep
 * (+v toward the gate), gone round at `w` rad/s (the sign the way round) from `phase`, its pace rising and falling
 * every 2π / PACE s, down to a tenth, when it stops to graze. Laid out for the base's pen: clear of the shed in its
 * back left corner, the trough at its back and the bales by its right side, and of one another.
 */
const LOOPS: readonly { cu: number; cv: number; ru: number; rv: number; w: number; phase: number }[] = [
  { cu: -0.7, cv: 0.45, ru: 0.25, rv: 0.35, w: 0.1, phase: 0 },
  { cu: -0.05, cv: 0.05, ru: 0.2, rv: 0.3, w: -0.12, phase: 1.3 },
  { cu: 0.05, cv: 0.75, ru: 0.25, rv: 0.2, w: 0.12, phase: 2.6 },
  { cu: -0.15, cv: -0.6, ru: 0.2, rv: 0.15, w: -0.14, phase: 4 },
  { cu: 0.68, cv: 0.75, ru: 0.25, rv: 0.2, w: 0.11, phase: 5.1 },
];
const PACE = 0.4;

/** Where a goat is: its middle on the ground and the way it faces. */
export interface GoatSpot {
  x: number;
  z: number;
  yaw: number;
}

/**
 * Where goat `i` is `seconds` into the run, in pen `pen` (its footprint): its middle on the ground and the way it
 * faces, as the player's yaw (0 faces -z), always the way it is going. Pure.
 */
export function goatSpot(i: number, seconds: number, pen: BaseBox): GoatSpot {
  return goatInto(i, seconds, pen, { x: 0, z: 0, yaw: 0 });
}

/** goatSpot, written into `out` and returned: it makes nothing, for what asks every frame (game/baseLife's hooves). */
export function goatInto(i: number, seconds: number, pen: BaseBox, out: GoatSpot): GoatSpot {
  const L = LOOPS[((i % LOOPS.length) + LOOPS.length) % LOOPS.length];
  const hx = Math.max(0, (pen.maxX - pen.minX) / 2 - KEEP_IN), hz = Math.max(0, (pen.maxZ - pen.minZ) / 2 - KEEP_IN);
  const th = L.w * seconds + L.phase + ((0.9 * L.w) / PACE) * Math.sin(PACE * seconds + L.phase);
  // Along the loop the way it is gone round: the pace never falls to nothing, so it never turns back.
  const way = Math.sign(L.w), dx = -hx * L.ru * Math.sin(th) * way, dz = hz * L.rv * Math.cos(th) * way;
  out.x = (pen.minX + pen.maxX) / 2 + hx * (L.cu + L.ru * Math.cos(th));
  out.z = (pen.minZ + pen.maxZ) / 2 + hz * (L.cv + L.rv * Math.sin(th));
  out.yaw = Math.atan2(dx, -dz);
  return out;
}

const WHITE = 0xffffff;
const HORN = 0x4a4038;
const HOOF = 0x2e2a26;
/** Each goat's coat, multiplied into the white of its body. */
const COATS = [0xe8e2d4, 0x8a6a4a, 0xd8c8a8, 0x5a4a40, 0xbcb4a8];

/** One goat facing +z, standing on y = 0: body, neck and head, ears, horns, beard, legs and a tail. */
function goatParts(): Part[] {
  const box = (w: number, h: number, d: number) => smoothed(new THREE.BoxGeometry(w, h, d));
  const parts: Part[] = [
    part(box(0.38, 0.36, 0.78), WHITE, [0, 0.62, 0]),
    part(box(0.16, 0.3, 0.18), WHITE, [0, 0.8, 0.38], [-0.5, 0, 0]),
    part(box(0.19, 0.2, 0.32), WHITE, [0, 0.95, 0.52], [0.25, 0, 0]),
    part(box(0.05, 0.1, 0.06), HOOF, [0, 0.82, 0.66]), // the beard
    part(box(0.06, 0.08, 0.22), WHITE, [0, 0.84, -0.42], [0.6, 0, 0]), // the tail
  ];
  for (const s of [-1, 1]) {
    parts.push(part(box(0.14, 0.05, 0.08), WHITE, [s * 0.15, 1.0, 0.44], [0, 0, s * 0.4]));
    parts.push(part(new THREE.ConeGeometry(0.03, 0.22, 5), HORN, [s * 0.05, 1.12, 0.42], [-0.7, 0, s * 0.15]));
    for (const z of [-0.28, 0.28]) {
      parts.push(part(box(0.08, 0.4, 0.08), WHITE, [s * 0.13, 0.24, z]));
      parts.push(part(box(0.085, 0.06, 0.085), HOOF, [s * 0.13, 0.03, z]));
    }
  }
  return parts;
}

/**
 * The goats as one instanced mesh of GOAT_COUNT: update() stands each where goatSpot says. Its bounds are the pen's,
 * so it is culled with the pen however the goats wander.
 */
export class Goats extends THREE.InstancedMesh {
  private readonly o = new THREE.Object3D();

  constructor(private readonly pen: BaseBox) {
    super(mergeParts(goatParts()), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }), GOAT_COUNT);
    this.name = 'goats';
    this.castShadow = this.receiveShadow = true;
    const c = new THREE.Color();
    for (let i = 0; i < GOAT_COUNT; i++) this.setColorAt(i, c.setHex(COATS[i % COATS.length]));
    const mid = new THREE.Vector3((pen.minX + pen.maxX) / 2, 0.6, (pen.minZ + pen.maxZ) / 2);
    this.boundingSphere = new THREE.Sphere(mid, Math.hypot(pen.maxX - pen.minX, pen.maxZ - pen.minZ) / 2 + 1);
    this.update(0);
  }

  /** Every goat where it is `seconds` into the run. */
  update(seconds: number): void {
    const o = this.o;
    for (let i = 0; i < GOAT_COUNT; i++) {
      const g = goatSpot(i, seconds, this.pen);
      o.position.set(g.x, 0, g.z);
      o.rotation.set(0, figureYaw(g.yaw), 0);
      o.updateMatrix();
      this.setMatrixAt(i, o.matrix);
    }
    this.instanceMatrix.needsUpdate = true;
  }

  /** Frees its own geometry, material and instance buffers. */
  dispose(): void {
    this.geometry.dispose();
    (this.material as THREE.Material).dispose();
    super.dispose();
  }
}
