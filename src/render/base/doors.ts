import * as THREE from 'three';
import { WALKIN_HOUSES } from '../../core/baseLayout';
import { faceFrame, doorHang, IRON, shuttersOf, shutterLeaves, SHUTTER, SHUTTER_OUT, SHUTTER_T } from './houses';
import { OAK, PLANK_BAND } from './materials';
import { Solid, frameOf } from './solid';

// The walk-in houses' door leaves and shutters (base detail parts 6.3 and 6.4): hinged plank leaves, every one an instance
// of one mesh (one draw and one shadow call), and the shutters likewise. A leaf swings 100° inward, eased over 0.5 s,
// when you or one of the people comes within 2.0 m of its doorway heading toward it, and swings shut 1.5 s after nobody
// is within 2.0 m. It has no collision: open, it lies along the inner wall. A broken or burnt door (people/breakables)
// shows the breakables' look and no leaf. The shutters of today's houses stand open by day and, for the cookhouse,
// healer and Chart House (the only houses with any), all night too (part 6.4). Nothing here allocates per frame.

/** How far a leaf swings in, in radians, how long it takes, and how long after the last one leaves it waits to shut. */
export const SWING = 100 * (Math.PI / 180);
export const SWING_S = 0.5;
export const SHUT_AFTER_S = 1.5;
/** How near its doorway someone opens a door (m), and how near they keep it open without heading toward it. */
export const DOOR_NEAR = 2.0;
const DOOR_AT = 1.1;
/** The leaves' size they are built at; each instance is scaled to its door. */
const LEAF_W = 1.1;
const LEAF_H = 2.17;
const LEAF_T = 0.08;
/** How far the hinge stands in from the opening's edge (so the leaf turns clear of the reveal; its far edge runs into the latch jamb). */
const HINGE_IN = 0.03;
/** The shutters' size they are built at. */
const SH_W = 0.3;
const SH_H = 1.0;

/** Which of a leaf's parts it shows: every leaf's (0), a single door's alone (1), a double door's alone (2). */
type Part = 0 | 1 | 2;

/**
 * A leaf as built: upright planks from its hinge (x 0) to LEAF_W, foot to LEAF_H, inside face at z 0 and outside at
 * LEAF_T. Inside, every leaf has two ledges and a brace rising from the hinge; outside, a single door has iron straps and
 * a ring, a double door's leaf ledges and a brace and an iron handle (the same both sides, so the second leaf of a pair
 * is the first turned half round).
 */
function leafGeometry(): THREE.BufferGeometry {
  const parts: [Solid, Part][] = [[new Solid(), 0], [new Solid(), 1], [new Solid(), 2]];
  const [all, one, two] = parts.map(([s]) => s);
  const n = 5, pw = LEAF_W / n;
  // Cut each board from a different plank in the timber set. The foot has taken up moisture
  // unevenly, with a little extra at the hinge and a paler edge on the side people grasp.
  for (let i = 0; i < n; i++) {
    const v = .4 * ((i * 3) % n);
    all.box('wood', (i + .5) * pw, 0, LEAF_T / 2 - (i % 2) * .004, pw, LEAF_H, LEAF_T - (i % 2) * .008, {
      band: [.03 + v, .32 + v],
      tint: (p, c) => {
        if (p.y < .01) c.multiplyScalar(.54 + .32 * (p.x / LEAF_W) + .055 * (i % 2));
      },
    });
  }
  const ledges = (s: Solid, z0: number, z1: number): void => {
    const yb = 0.35, yt = LEAF_H - 0.45;
    for (const y of [yb, yt]) s.box('wood', LEAF_W / 2, y, (z0 + z1) / 2, LEAF_W - 0.12, 0.14, z1 - z0, { color: OAK, band: PLANK_BAND });
    const x0 = 0.12, x1 = LEAF_W - 0.12, y0 = yb + 0.14, len = Math.hypot(x1 - x0, yt - y0);
    s.box('wood', (x0 + x1) / 2, (y0 + yt) / 2 - 0.07, (z0 + z1) / 2, len, 0.14, (z1 - z0) * 0.9, { color: OAK, band: PLANK_BAND, rot: [0, 0, Math.atan2(yt - y0, x1 - x0)] });
  };
  ledges(all, -0.035, 0);
  for (const y of [.45, LEAF_H - .45]) {
    one.box('stone', .03 + LEAF_W * .36, y - .03, LEAF_T + .002, LEAF_W * .72, .06, .022, { color: IRON });
    const z = LEAF_T + .017;
    for (const x of [.11, .55, .77]) {
      one.quad('stone', [{ x: x - .022, y, z }, { x, y: y - .022, z }, { x: x + .022, y, z }, { x, y: y + .022, z }],
        { color: 0xf2dda7 });
    }
  }
  one.cyl('stone', LEAF_W * 0.8, LEAF_H * 0.47, LEAF_T + 0.012, 0.055, 0.016, 10, { color: IRON, rot: [Math.PI / 2, 0, 0] });
  one.box('stone', LEAF_W * 0.8, LEAF_H * 0.47 + 0.05, LEAF_T + 0.01, 0.03, 0.06, 0.02, { color: IRON });
  ledges(two, LEAF_T, LEAF_T + 0.035);
  two.box('stone', LEAF_W - 0.18, LEAF_H * 0.47, LEAF_T + 0.04, 0.06, 0.1, 0.03, { color: IRON });
  // The second leaf of a pair is the first turned half round: its outside is this inside, so it gets a handle there too.
  two.box('stone', LEAF_W - 0.18, LEAF_H * 0.47, -0.065, 0.06, 0.1, 0.03, { color: IRON });
  return merge(parts.map(([s, part]) => [s, part]));
}

/** A shutter's ledges' depth, on each face. */
const SH_LEDGE = 0.015;

/** One shutter as built: three planks from its hinge (x 0) to SH_W, foot to SH_H, SHUTTER_T thick from z 0, a ledge on each face (the same both sides, so a left one is a right one turned half round). */
function shutterGeometry(): THREE.BufferGeometry {
  const s = new Solid(), pw = SH_W / 3;
  for (let i = 0; i < 3; i++) s.box('wood', (i + 0.5) * pw, 0, SHUTTER_T / 2, pw, SH_H, SHUTTER_T - (i % 2) * 0.006, { band: [0.03 + 0.04 * i, 0.17], color: SHUTTER });
  for (const z of [-SH_LEDGE / 2, SHUTTER_T + SH_LEDGE / 2]) for (const y of [0.15, SH_H - 0.25]) s.box('wood', SH_W / 2, y, z, SH_W - 0.04, 0.1, SH_LEDGE, { color: SHUTTER, band: PLANK_BAND });
  return merge([[s, 0]]);
}

/** The Solids' wood and stone (iron) as one geometry, each vertex with its part (aPart). */
function merge(parts: readonly (readonly [Solid, Part])[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], part: number[] = [], idx: number[] = [];
  for (const [s, p] of parts) for (const slot of ['wood', 'stone'] as const) {
    const g = s.geometry(slot);
    if (!g) continue;
    const base = pos.length / 3, P = g.getAttribute('position'), N = g.getAttribute('normal'), U = g.getAttribute('uv'), C = g.getAttribute('color');
    for (let i = 0; i < P.count; i++) {
      pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i));
      // Iron wears the timber's darkest grain: it is in its colour alone.
      uv.push(slot === 'stone' ? 0.005 : U.getX(i), slot === 'stone' ? 0.005 : U.getY(i));
      col.push(C.getX(i), C.getY(i), C.getZ(i)); part.push(p);
    }
    const I = g.getIndex()!;
    for (let i = 0; i < I.count; i++) idx.push(base + I.getX(i));
    g.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  g.setIndex(idx);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** One leaf: its house, its hinge in the world and the frame it turns in, its kind, its swing. */
interface Leaf {
  readonly house: number;
  /** Its hinge's frame shut (house frame × hinge, a second leaf turned half round), its size, and its turn's sign. */
  readonly base: THREE.Matrix4;
  readonly size: THREE.Matrix4;
  readonly turn: number;
  /** The doorway's middle, in the world, where nearness is measured from, and the way out of it (unit, on the ground). */
  readonly x: number;
  readonly z: number;
  readonly ox: number;
  readonly oz: number;
  /** 0 shut, 1 open: where its swing is, and where it is going. */
  at: number;
  open: boolean;
  /** Seconds since anyone was last within DOOR_NEAR. */
  alone: number;
  broken: boolean;
}

/** Someone who may open a door: where they are on the ground and which way they are going (unit, or 0 standing). */
export interface Comer { x: number; z: number; dx: number; dz: number }

/** What a door's swing sounds like when it starts: `open` true as it opens, false as it shuts (at the doorway's x, z). */
export type DoorSound = (open: boolean, x: number, z: number) => void;

const _m = new THREE.Matrix4();
const _r = new THREE.Matrix4();
const ease = (t: number): number => t * t * (3 - 2 * t);

/** The doors and shutters of every walk-in house: two instanced meshes, and the swing of each leaf. */
export class HouseDoors extends THREE.Group {
  readonly leaves: THREE.InstancedMesh;
  readonly shutters: THREE.InstancedMesh;
  private readonly list: Leaf[] = [];
  /** Each house's first leaf in `list`, and how many it has. */
  private readonly byHouse: { first: number; n: number }[] = [];
  /** Heard as a door starts to open or shut. */
  sound: DoorSound | null = null;

  constructor(wood: THREE.MeshStandardMaterial) {
    super();
    this.name = 'houseDoors';
    const leafMat = doorMaterial(wood);
    const shutterMat = wood.clone();
    shutterMat.name = 'shutter';
    // Every leaf: its house's door, one or two leaves.
    const specs: { house: number; base: THREE.Matrix4; size: THREE.Matrix4; turn: number; kind: number; color: number; x: number; z: number; ox: number; oz: number }[] = [];
    WALKIN_HOUSES.forEach((p, house) => {
      const d = doorHang(p), F = faceFrame(frameOf(p), 'front', 0, d.face);
      const mid = new THREE.Vector3(0, 0, 0.3).applyMatrix4(F), out = new THREE.Vector3(0, 0, 1).transformDirection(F);
      const sx = (d.leaves === 2 ? d.w / 2 : d.w) / LEAF_W, sy = d.h / LEAF_H, first = specs.length;
      // The left leaf (seen from outside): hinged at the opening's left edge, its back on the wall's face less 0.02.
      const size = new THREE.Matrix4().makeScale(sx, sy, 1);
      specs.push({ house, base: F.clone().multiply(_m.makeTranslation(-d.w / 2 + HINGE_IN, d.foot, -0.02)), size, turn: 1, kind: d.leaves - 1, color: d.color, x: mid.x, z: mid.z, ox: out.x, oz: out.z });
      if (d.leaves === 2) {
        // Its pair: hinged at the right edge, the first turned half round.
        specs.push({ house, base: F.clone().multiply(_m.makeTranslation(d.w / 2 - HINGE_IN, d.foot, -0.02 + LEAF_T)).multiply(_r.makeRotationY(Math.PI)), size, turn: -1, kind: 1, color: d.color, x: mid.x, z: mid.z, ox: out.x, oz: out.z });
      }
      this.byHouse.push({ first, n: specs.length - first });
    });
    const geo = leafGeometry();
    geo.setAttribute('aKind', new THREE.InstancedBufferAttribute(new Float32Array(specs.map((s) => s.kind)), 1));
    this.leaves = new THREE.InstancedMesh(geo, leafMat, specs.length);
    this.leaves.name = 'base:doors';
    this.leaves.castShadow = this.leaves.receiveShadow = true;
    const c = new THREE.Color();
    specs.forEach((s, i) => {
      this.list.push({ house: s.house, base: s.base, size: s.size, turn: s.turn, x: s.x, z: s.z, ox: s.ox, oz: s.oz, at: 0, open: false, alone: SHUT_AFTER_S, broken: false });
      this.leaves.setMatrixAt(i, _m.copy(s.base).multiply(s.size));
      this.leaves.setColorAt(i, c.setHex(s.color));
    });
    this.leaves.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.leaves.computeBoundingSphere();

    // The shutters, open flat to the wall either side of their windows.
    const sh: THREE.Matrix4[] = [];
    for (const p of WALKIN_HOUSES) for (const { side, W, D, win } of shuttersOf(p)) {
      const wall = faceFrame(frameOf(p), side, W, D);
      for (const l of shutterLeaves(win)) {
        const scale = _r.makeScale((2 * l.half) / SH_W, (l.y1 - l.y0) / SH_H, 1);
        // Open: lying along the wall away from the window, from its hinge (a left one turned half round).
        const m = wall.clone().multiply(_m.makeTranslation(l.hinge, l.y0, SHUTTER_OUT + SH_LEDGE + (l.side < 0 ? SHUTTER_T : 0)));
        if (l.side < 0) m.multiply(new THREE.Matrix4().makeRotationY(Math.PI));
        sh.push(m.multiply(scale));
      }
    }
    this.shutters = new THREE.InstancedMesh(shutterGeometry(), shutterMat, sh.length);
    this.shutters.name = 'base:shutters';
    this.shutters.castShadow = this.shutters.receiveShadow = true;
    sh.forEach((m, i) => this.shutters.setMatrixAt(i, m));
    this.shutters.computeBoundingSphere();
    this.add(this.leaves, this.shutters);
  }

  /** How many leaves there are. */
  get count(): number {
    return this.list.length;
  }

  /** Leaf `i`'s swing, 0 shut to 1 open. */
  swingOf(i: number): number {
    return this.list[i].at;
  }

  /** Fraction admitting direct sun. Double leaves share one animation. */
  openingOf(house: number): number {
    const leaf = this.list[this.byHouse[house].first];
    return leaf.broken ? 1 : ease(leaf.at);
  }

  /** Whether house `house`'s door stands open, or is on its way: anywhere but shut. */
  isOpen(house: number): boolean {
    const leaf = this.list[this.byHouse[house].first];
    return leaf.open || leaf.at > 0;
  }

  /** House `house`'s door is broken (or burnt): its leaves are gone, the breakables' look shows. Or mended: they hang again. */
  setBroken(house: number, broken: boolean): void {
    const h = this.byHouse[house];
    if (!h) return;
    for (let i = h.first; i < h.first + h.n; i++) {
      const l = this.list[i];
      if (l.broken === broken) continue;
      l.broken = broken;
      l.at = 0;
      l.open = false;
      this.place(i);
    }
  }

  /**
   * One frame: each leaf opens when one of `comers` (the first `n`) is within DOOR_NEAR of its doorway and heading
   * toward it (or within DOOR_AT, whichever way), and shuts SHUT_AFTER_S after nobody is within DOOR_NEAR. Makes nothing.
   */
  step(dt: number, comers: readonly Comer[], n: number): void {
    let moved = false;
    for (let i = 0; i < this.list.length; i++) {
      const l = this.list[i];
      if (l.broken) continue;
      let near = false, coming = false;
      for (let k = 0; k < n; k++) {
        const c = comers[k], dx = l.x - c.x, dz = l.z - c.z, d2 = dx * dx + dz * dz;
        if (d2 > DOOR_NEAR * DOOR_NEAR) continue;
        near = true;
        if (d2 < DOOR_AT * DOOR_AT || dx * c.dx + dz * c.dz > 0) coming = true;
      }
      l.alone = near ? 0 : l.alone + dt;
      const was = l.open;
      if (coming) l.open = true;
      else if (l.alone >= SHUT_AFTER_S) l.open = false;
      if (l.open !== was && this.sound && (i === 0 || this.list[i - 1].house !== l.house)) this.sound(l.open, l.x, l.z);
      const to = l.open ? 1 : 0;
      if (l.at !== to) {
        l.at = l.open ? Math.min(1, l.at + dt / SWING_S) : Math.max(0, l.at - dt / SWING_S);
        this.place(i);
        moved = true;
      }
    }
    if (moved) this.leaves.instanceMatrix.needsUpdate = true;
  }

  private place(i: number): void {
    const l = this.list[i];
    if (l.broken) _m.makeScale(0, 0, 0);
    else _m.copy(l.base).multiply(_r.makeRotationY(l.turn * SWING * ease(l.at))).multiply(l.size);
    this.leaves.setMatrixAt(i, _m);
    this.leaves.instanceMatrix.needsUpdate = true;
  }
}


/**
 * The leaves' material: the timber's, each instance's colour over it, and each leaf showing its kind's parts alone (a
 * single door's straps and ring, a double door's ledges and handle outside): a part not its leaf's is folded to a point.
 */
function doorMaterial(wood: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const m = wood.clone();
  m.name = 'doorLeaf';
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPart;\nattribute float aKind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nif (aPart > 0.5 && abs(aPart - 1.0 - aKind) > 0.5) transformed = vec3(0.0);');
  };
  m.customProgramCacheKey = () => 'doorLeaf';
  return m;
}
