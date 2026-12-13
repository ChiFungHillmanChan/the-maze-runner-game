import * as THREE from 'three';
import { frontOf, toWorld, type BaseProp } from '../../core/baseLayout';
import type { Dir } from '../../core/grid';
import type { Vec3 } from './vec3';

// The solid kit: shapes in metres, placed in a prop's frame and merged into one mesh per material slot. The whole base's
// houses and yard things are built with it, so the base stays at a handful of draw calls. This module does not import
// render/base.ts (the old base); its frame is the same one, pinned by a test.

export type Slot = 'plaster' | 'wood' | 'tile' | 'thatch' | 'stone' | 'glass';
export const SLOTS: readonly Slot[] = ['plaster', 'wood', 'tile', 'thatch', 'stone', 'glass'];

export interface ShapeOpts {
  /** The vertex colour, 0xRRGGBB as written (sRGB). White when omitted. */
  color?: number;
  /** Tint the linear colour once at build time. Both arguments are scratch values. The point is in the current frame after the shape's turn. */
  tint?: (point: Vec3, colour: THREE.Color) => void;
  /** A turn about the shape's own vertical axis, radians, after `rot`. */
  turnY?: number;
  /** For a face's short side to map into v0..v1 (its long side stays in metres): a beam cut from one plank. Ignored on `cyl`. */
  band?: readonly [number, number];
  /** Euler angles (XYZ order), radians, about the shape's centre, applied before the frame: a lying log of radius r and length h rests on the ground at y = r - h/2. */
  rot?: readonly [number, number, number];
  /**
   * For a box cut from a bigger one (a piece of a wall round its openings, a plinth's ring), that box as x0, x1, y0, y1,
   * z0, z1 in the same frame: each face's uvs are the bigger box's on that face, so the pieces wear one unbroken texture
   * (not with `band`, `rot` or `turnY`).
   */
  uvOf?: readonly [number, number, number, number, number, number];
  /** Omit only box faces entirely buried against another piece, in the box's own frame before rotation. */
  buried?: { back?: boolean; left?: boolean; right?: boolean; top?: boolean; bottom?: boolean };
}

/** The turn of each front, as render/base.ts's propYaw gives it. */
const YAW: Record<Dir, number> = { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 };

const UP = new THREE.Vector3(0, 1, 0);

/** Prop `p`'s frame in the world: x along its front, +z out of it, at its centre on the ground. */
export function frameOf(p: BaseProp): THREE.Matrix4 {
  const c = toWorld(p, 0, 0);
  return new THREE.Matrix4().compose(new THREE.Vector3(c.x, 0, c.z), new THREE.Quaternion().setFromAxisAngle(UP, YAW[frontOf(p)]), new THREE.Vector3(1, 1, 1));
}

/** A slot's growing buffers. */
interface Buf { pos: number[]; nor: number[]; uv: number[]; col: number[]; idx: number[]; tag: number[] }

const GABLE_OVER = 0.35;
const ROOF_THICK = 0.14;
const ROOF_OVER = 0.5;
const NO_BAND: readonly [number, number] | undefined = undefined;

// Scratch values (the kit builds at load, never per frame, but there is no reason to churn).
const _p = new THREE.Vector3(), _n = new THREE.Vector3(), _b = new THREE.Vector3();
const _a = new THREE.Vector3(), _c = new THREE.Vector3(), _u = new THREE.Vector3(), _v = new THREE.Vector3();
const _e = new THREE.Euler(), _q = new THREE.Quaternion();
const _tint = new THREE.Color();

export class Solid {
  private readonly bufs: Record<Slot, Buf> = Object.fromEntries(SLOTS.map((s) => [s, { pos: [], nor: [], uv: [], col: [], idx: [], tag: [] } as Buf])) as Record<Slot, Buf>;
  private readonly frame = new THREE.Matrix4();
  private readonly propInv = new THREE.Matrix4();
  private readonly toProp = new THREE.Matrix4();
  private bound: number[] = [];
  private tris = 0;
  /**
   * The number written with every vertex from now on (the glass's `aHouse`: which walk-in house a pane lights from, −1
   * for a door's lamp). 0 until set.
   */
  tag = 0;

  get triangles(): number { return this.tris; }

  /**
   * The frame the next shapes are given in. A prop's frame (the default) also starts the bounds afresh; `sub` marks a
   * frame inside the current prop (a window's, a rafter's): its shapes still count toward the prop's bounds, in the
   * prop's own frame.
   */
  at(frame: THREE.Matrix4, sub = false): this {
    this.frame.copy(frame);
    if (sub) this.toProp.multiplyMatrices(this.propInv, frame);
    else { this.propInv.copy(frame).invert(); this.toProp.identity(); this.bound = []; }
    return this;
  }

  /** A box centred at (x, z), standing on y, `w` along x, `h` up, `d` along z. */
  box(slot: Slot, x: number, y: number, z: number, w: number, h: number, d: number, o: ShapeOpts = {}): this {
    return this.boxM(slot, x, y, z, w, h, d, spin(o, x, y + h / 2, z), o);
  }

  /** A flat or bent four-cornered face, counter-clockwise seen from outside, corners in the frame. */
  quad(slot: Slot, corners: readonly [Vec3, Vec3, Vec3, Vec3], o: ShapeOpts = {}): this {
    return this.polygon(slot, corners, o);
  }

  /** The tapered end of a bevel. Same winding and metred UVs as quad. */
  triangle(slot: Slot, corners: readonly [Vec3, Vec3, Vec3], o: ShapeOpts = {}): this {
    return this.polygon(slot, corners, o);
  }

  private polygon(slot: Slot, corners: readonly Vec3[], o: ShapeOpts): this {
    const pts = corners.map((c) => new THREE.Vector3(c.x, c.y, c.z));
    const mid = pts.reduce((s, q) => s.add(q), new THREE.Vector3()).multiplyScalar(1 / corners.length);
    this.face(slot, pts, spin(o, mid.x, mid.y, mid.z), o);
    return this;
  }

  /** A triangle end to end along x: `w` long, `d` across at its foot (on y) and `h` high at its ridge, over z. */
  gable(slot: Slot, x: number, y: number, z: number, w: number, h: number, d: number, o: ShapeOpts = {}): this {
    const m = spin(o, x, y + h / 2, z), x0 = x - w / 2, x1 = x + w / 2, zf = z + d / 2, zb = z - d / 2, V = (a: number, b: number, c: number): THREE.Vector3 => new THREE.Vector3(a, b, c);
    this.face(slot, [V(x1, y, zf), V(x1, y, zb), V(x1, y + h, z)], m, o);
    this.face(slot, [V(x0, y, zb), V(x0, y, zf), V(x0, y + h, z)], m, o);
    this.face(slot, [V(x0, y, zf), V(x1, y, zf), V(x1, y + h, z), V(x0, y + h, z)], m, o);
    this.face(slot, [V(x1, y, zb), V(x0, y, zb), V(x0, y + h, z), V(x1, y + h, z)], m, o);
    this.face(slot, [V(x0, y, zb), V(x1, y, zb), V(x1, y, zf), V(x0, y, zf)], m, o);
    return this;
  }

  /**
   * A pitched roof of two slabs with thickness: its eaves are at height `y` over a span `d` along z (the ridge runs along
   * x, `w` long, `rise` above `y`). Each slab overhangs its eave by `overhang` and the gable ends by 0.35 m. The slabs'
   * undersides meet at the ridge and pass through the eave line, so a `gable` of the same w, d and rise sits under them.
   * The -z slab is the +z slab turned half round the vertical through the roof's middle, so on both v runs up the slope,
   * eave to ridge, and u to the right seen from outside: tiles and thatch lie the same way up on both (P20).
   * `topGrid` splits the outer surface into columns and rows for vertex tinting, preserving the whole slab's UVs.
   */
  roof(slot: Slot, x: number, y: number, z: number, w: number, d: number, rise: number,
    o: ShapeOpts & { overhang?: number; thick?: number; topGrid?: readonly [number, number] } = {}): this {
    const over = o.overhang ?? ROOF_OVER, t = o.thick ?? ROOF_THICK, s = d / 2, hyp = Math.hypot(s, rise), a = Math.atan2(rise, s), len = hyp + over;
    const whole = spin(o, x, y + rise / 2, z);
    const cz = z + (len / 2) * (s / hyp) + (t / 2) * (rise / hyp), cy = y + rise - (len / 2) * (rise / hyp) + (t / 2) * (s / hyp);
    const tip = new THREE.Matrix4().makeTranslation(x, cy, cz).multiply(new THREE.Matrix4().makeRotationX(a)).multiply(new THREE.Matrix4().makeTranslation(-x, -cy, -cz));
    const half = new THREE.Matrix4().makeTranslation(x, 0, z).multiply(new THREE.Matrix4().makeRotationY(Math.PI)).multiply(new THREE.Matrix4().makeTranslation(-x, 0, -z));
    for (const M of [tip, half.multiply(tip)]) this.boxM(slot, x, cy - t / 2, cz, w + 2 * GABLE_OVER, t, len, whole ? whole.clone().multiply(M) : M, o, o.topGrid);
    return this;
  }

  /** A cylinder of base radius `r` standing on y, with `sides` sides; `top` is its top radius (a cone at 0, `r` by default). UVs: u along the axis, v round it, both in metres (wood grain runs along u). */
  cyl(slot: Slot, x: number, y: number, z: number, r: number, h: number, sides: number, o: ShapeOpts & { top?: number } = {}): this {
    const n = Math.max(3, Math.floor(sides)), rt = Math.max(0, o.top ?? r), M = spin(o, x, y + h / 2, z), buf = this.bufs[slot], col = colourOf(o);
    const slant = Math.hypot(h, r - rt), nr = h / slant, ny = (r - rt) / slant, arc = (Math.PI * 2 * (r + rt) / 2) / n;
    const base = buf.pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const phi = (Math.PI * 2 * i) / n, c = Math.cos(phi), s = Math.sin(phi), v = i * arc; // grain along u: the axis, in metres
      _n.set(c * nr, ny, s * nr);
      this.vert(buf, _p.set(x + r * c, y, z + r * s), _n, M, 0, v, col, o.tint);
      this.vert(buf, _p.set(x + rt * c, y + h, z + rt * s), _n, M, slant, v, col, o.tint);
    }
    for (let i = 0; i < n; i++) {
      const b0 = base + 2 * i, t0 = b0 + 1, b1 = b0 + 2, t1 = b0 + 3;
      buf.idx.push(b1, b0, t0); this.tris++;
      if (rt > 1e-9) { buf.idx.push(b1, t0, t1); this.tris++; }
    }
    const ring = (yy: number, rr: number, reverse: boolean): THREE.Vector3[] => {
      const out: THREE.Vector3[] = [];
      for (let i = 0; i < n; i++) { const phi = (Math.PI * 2 * i) / n; out.push(new THREE.Vector3(x + rr * Math.cos(phi), yy, z + rr * Math.sin(phi))); }
      return reverse ? out.reverse() : out;
    };
    this.face(slot, ring(y, r, false), M, { ...o, band: NO_BAND });
    if (rt > 1e-9) this.face(slot, ring(y + h, rt, true), M, { ...o, band: NO_BAND });
    return this;
  }

  /** The box of every vertex under height `below` since the last prop frame was given to `at`, in that frame. */
  bounds(below: number): THREE.Box3 {
    const box = new THREE.Box3(), b = this.bound;
    for (let i = 0; i < b.length; i += 3) if (b[i + 1] < below) box.expandByPoint(_b.set(b[i], b[i + 1], b[i + 2]));
    return box;
  }

  /**
   * One slot's geometry as built (position, normal, uv, colour, and each vertex's `tag` as `aHouse`), or null when it
   * holds nothing: for a mesh of another material family (render/base/rooms).
   */
  geometry(slot: Slot): THREE.BufferGeometry | null {
    const b = this.bufs[slot];
    if (b.idx.length === 0) return null;
    const g = new THREE.BufferGeometry(), count = b.pos.length / 3;
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
    g.setAttribute('aHouse', new THREE.Float32BufferAttribute(b.tag, 1));
    g.setIndex(new THREE.BufferAttribute(count > 65535 ? new Uint32Array(b.idx) : new Uint16Array(b.idx), 1));
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }

  /** One mesh per slot in use, named `base:<slot>`. Every one casts and takes shadows except glass, which does neither. */
  meshes(materials: Readonly<Record<Slot, THREE.Material>>): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const slot of SLOTS) {
      const b = this.bufs[slot];
      if (b.idx.length === 0) continue;
      const g = new THREE.BufferGeometry(), count = b.pos.length / 3;
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      if (slot === 'glass') g.setAttribute('aHouse', new THREE.Float32BufferAttribute(b.tag, 1));
      g.setIndex(new THREE.BufferAttribute(count > 65535 ? new Uint32Array(b.idx) : new Uint16Array(b.idx), 1));
      g.computeBoundingBox(); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, materials[slot]);
      m.name = `base:${slot}`;
      m.castShadow = m.receiveShadow = slot !== 'glass';
      out.push(m);
    }
    return out;
  }

  // -------------------------------------------------------------------------------------------------------------

  /** A box with its own matrix `M` (in the frame), standing on y. */
  private boxM(slot: Slot, x: number, y: number, z: number, w: number, h: number, d: number, M: THREE.Matrix4 | null,
    o: ShapeOpts, topGrid?: readonly [number, number]): this {
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y, y1 = y + h, z0 = z - d / 2, z1 = z + d / 2, V = (a: number, b: number, c: number): THREE.Vector3 => new THREE.Vector3(a, b, c);
    const faces = (a0: number, a1: number, b0: number, b1: number, c0: number, c1: number): THREE.Vector3[][] => [
      [V(a0, b0, c1), V(a1, b0, c1), V(a1, b1, c1), V(a0, b1, c1)], // +z
      [V(a1, b0, c0), V(a0, b0, c0), V(a0, b1, c0), V(a1, b1, c0)], // -z
      [V(a1, b0, c1), V(a1, b0, c0), V(a1, b1, c0), V(a1, b1, c1)], // +x
      [V(a0, b0, c0), V(a0, b0, c1), V(a0, b1, c1), V(a0, b1, c0)], // -x
      [V(a0, b1, c1), V(a1, b1, c1), V(a1, b1, c0), V(a0, b1, c0)], // +y
      [V(a0, b0, c0), V(a1, b0, c0), V(a1, b0, c1), V(a0, b0, c1)], // -y
    ];
    const own = faces(x0, x1, y0, y1, z0, z1), u = o.uvOf, ref = u ? faces(u[0], u[1], u[2], u[3], u[4], u[5]) : null;
    const hidden = o.buried;
    for (let i = 0; i < 6; i++) {
      if (hidden && ((i === 1 && hidden.back) || (i === 2 && hidden.right) || (i === 3 && hidden.left) ||
        (i === 4 && hidden.top) || (i === 5 && hidden.bottom))) continue;
      if (i === 4 && topGrid) {
        const cols = Math.max(1, Math.round(topGrid[0])), rows = Math.max(1, Math.round(topGrid[1]));
        for (let u = 0; u < cols; u++) for (let v = 0; v < rows; v++) {
          const a = x0 + w * u / cols, b = x0 + w * (u + 1) / cols;
          const near = z1 - d * v / rows, far = z1 - d * (v + 1) / rows;
          this.face(slot, [V(a, y1, near), V(b, y1, near), V(b, y1, far), V(a, y1, far)], M, o, own[i]);
        }
      } else this.face(slot, own[i], M, o, ref ? ref[i] : null);
    }
    return this;
  }

  /**
   * A flat polygon (3 or more corners, counter-clockwise seen from outside) in the frame, turned by `M` first. Its UVs
   * are metres along its first edge and across it; with a band its short side maps into the band instead.
   */
  private face(slot: Slot, pts: readonly THREE.Vector3[], M: THREE.Matrix4 | null, o: ShapeOpts, ref: readonly THREE.Vector3[] | null = null): void {
    const buf = this.bufs[slot], col = colourOf(o), k = pts.length;
    _a.subVectors(pts[1], pts[0]); _c.subVectors(pts[2], pts[0]);
    const nrm = new THREE.Vector3().crossVectors(_a, _c);
    if (nrm.lengthSq() < 1e-18) nrm.set(0, 1, 0); else nrm.normalize();
    const ua = _a.lengthSq() < 1e-18 ? new THREE.Vector3(1, 0, 0).cross(nrm) : _a.clone();
    if (ua.lengthSq() < 1e-12) ua.set(0, 0, 1); // a face with no first edge still gets finite axes
    ua.normalize();
    const va = new THREE.Vector3().crossVectors(nrm, ua);
    const us = pts.map((p) => _b.subVectors(p, pts[0]).dot(ua)), vs = pts.map((p) => _b.subVectors(p, pts[0]).dot(va));
    const umin = Math.min(...us), umax = Math.max(...us), vmin = Math.min(...vs), vmax = Math.max(...vs), ue = umax - umin, ve = vmax - vmin;
    // A piece of a bigger box: its uvs measured from that box's face (uvOf), so the pieces join up.
    const su = ref ? umin - Math.min(...ref.map((p) => _b.subVectors(p, pts[0]).dot(ua))) : 0;
    const sv = ref ? vmin - Math.min(...ref.map((p) => _b.subVectors(p, pts[0]).dot(va))) : 0;
    const band = o.band, base = buf.pos.length / 3;
    for (let i = 0; i < k; i++) {
      let u = us[i] - umin, v = vs[i] - vmin;
      if (band) {
        const [v0, v1] = band;
        if (ue >= ve) v = v0 + (ve > 1e-12 ? v / ve : 0) * (v1 - v0);
        else { const f = ue > 1e-12 ? 1 - u / ue : 0; u = v; v = v0 + f * (v1 - v0); }
      } else {
        u += su;
        v += sv;
      }
      this.vert(buf, pts[i], nrm, M, u, v, col, o.tint);
    }
    for (let i = 1; i + 1 < k; i++) { buf.idx.push(base, base + i, base + i + 1); this.tris++; }
  }

  /** Append one vertex: `p` and `n` in the frame before `M`; `M`, then the frame, take them to the world. */
  private vert(buf: Buf, p: THREE.Vector3, n: THREE.Vector3, M: THREE.Matrix4 | null, u: number, v: number, col: THREE.Color, tint?: ShapeOpts['tint']): void {
    _v.copy(p); _u.copy(n);
    if (M) { _v.applyMatrix4(M); _u.transformDirection(M); }
    if (tint) {
      col = _tint.copy(col);
      tint(_v, col);
    }
    _b.copy(_v).applyMatrix4(this.toProp);
    this.bound.push(_b.x, _b.y, _b.z);
    _v.applyMatrix4(this.frame); _u.transformDirection(this.frame);
    buf.pos.push(_v.x, _v.y, _v.z); buf.nor.push(_u.x, _u.y, _u.z); buf.uv.push(u, v); buf.col.push(col.r, col.g, col.b); buf.tag.push(this.tag);
  }
}

const WHITE = new THREE.Color(1, 1, 1);
const colourOf = (o: ShapeOpts): THREE.Color => (o.color === undefined ? WHITE : new THREE.Color(o.color));

/** The matrix of a shape's own turn: `rot` (Euler XYZ) then `turnY`, both about (cx, cy, cz); null when it has none. */
function spin(o: ShapeOpts, cx: number, cy: number, cz: number): THREE.Matrix4 | null {
  if (!o.rot && !o.turnY) return null;
  const r = o.rot ?? [0, 0, 0];
  _q.setFromEuler(_e.set(r[0], r[1], r[2], 'XYZ'));
  if (o.turnY) _q.premultiply(new THREE.Quaternion().setFromAxisAngle(UP, o.turnY));
  return new THREE.Matrix4().makeTranslation(cx, cy, cz).multiply(new THREE.Matrix4().makeRotationFromQuaternion(_q)).multiply(new THREE.Matrix4().makeTranslation(-cx, -cy, -cz));
}
