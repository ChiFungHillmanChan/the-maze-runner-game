import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WALL_COURSE, WALL_GRID } from '../gfx/paint/mazeSets';
import { pieceGeo } from './shapes';

type Point = [number, number, number];
type Tint = readonly [number, number, number];

/** Cast fittings in local metres. Each face is built once and mirrored on the back, including its winding.
 * Only the front, rim and bevel are exposed. The skirt ends inside the part carrying it. */
export class Fittings {
  private readonly pos: number[] = [];
  private readonly rgb: number[] = [];

  private triangle(a: Point, b: Point, c: Point, tint: Tint, shade: number): void {
    this.pos.push(...a, ...b, ...c, a[0], a[1], -a[2], c[0], c[1], -c[2], b[0], b[1], -b[2]);
    for (let i = 0; i < 6; i++) this.rgb.push(tint[0] * shade, tint[1] * shade, tint[2] * shade);
  }

  private face(a: Point, b: Point, c: Point, d: Point, tint: Tint, shade: number): void {
    this.triangle(a, b, c, tint, shade);
    this.triangle(a, c, d, tint, shade);
  }

  /** The flat of a rolled plate, with one ground edge at the top and a dark return underneath. */
  plate(x: number, y: number, width: number, height: number, back: number, front: number, bevel: number, tint: Tint): void {
    const l = x - width / 2, r = x + width / 2, b = y - height / 2, t = y + height / 2;
    const a: Point = [l + bevel, b + bevel, front], d: Point = [r - bevel, b + bevel, front];
    const e: Point = [r - bevel, t - bevel, front], f: Point = [l + bevel, t - bevel, front];
    this.face(a, d, e, f, tint, 1);
    this.face([l, b, back], [r, b, back], d, a, tint, 0.35);
    this.face([r, b, back], [r, t, back], e, d, tint, 1.34);
    this.face([r, t, back], [l, t, back], f, e, tint, 1.83);
    this.face([l, t, back], [l, b, back], a, f, tint, 1.21);
  }

  /** A hex head with a worn, turned shoulder and a shallow crown. */
  rivet(x: number, y: number, radius: number, back: number, front: number, tint: Tint, shoulder = false): void {
    const corner = (i: number, r: number, z: number): Point => {
      const angle = (i % 6 + 0.5) * Math.PI / 3;
      return [x + radius * r * Math.cos(angle), y + radius * r * Math.sin(angle), z];
    };
    for (let i = 0; i < 6; i++) {
      const land = shoulder ? front - 0.2 * (front - back) : back, r = shoulder ? 0.73 : 1;
      const a = corner(i, r, land), b = corner(i + 1, r, land);
      if (shoulder) this.face(corner(i, 1, back), corner(i + 1, 1, back), b, a, tint, i < 2 ? 1.17 : 0.48);
      this.triangle(a, b, [x, y, front], tint, i < 2 ? 1.05 : 0.89);
    }
  }

  geometry(grain: number, growth?: number): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    if (growth === undefined) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.rgb), 3));
    else {
      const rgba = new THREE.BufferAttribute(new Float32Array(this.rgb.length / 3 * 4), 4);
      for (let i = 0; i < rgba.count; i++) rgba.setXYZW(i, this.rgb[3 * i], this.rgb[3 * i + 1], this.rgb[3 * i + 2], growth);
      g.setAttribute('color', rgba);
    }
    g.computeVertexNormals();
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    const uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2);
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      const u = ax > az && ax >= ay ? p.getZ(i) : p.getX(i);
      const v = ay > az && ay > ax ? p.getZ(i) : p.getY(i);
      uv.setXY(i, u * grain, v * grain);
    }
    g.setAttribute('uv', uv);
    return g;
  }
}

/** A door's stone and the gate frames share one riding program. The fourth channel controls
 * moss coverage in the stone shader. Both brass and stone stay opaque. */
export function doorStone(length: number, thick: number, height: number): THREE.BufferGeometry {
  const g = pieceGeo(new THREE.BoxGeometry(length, height, thick).translate(0, height / 2, 0));
  return g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 4).fill(1), 4));
}

/** Start of the ironwork in the non-indexed leaf, just after the box. */
export const SLAB_VERTICES = 12 * 3;

/** Each leaf stays within the old slab. Set the stone back to leave room for iron rails and their rivets.
 * The central stiles stand on either side of a narrow seam where the two half-leaves meet. */
export function gateLeaf(length: number, thick: number, height: number): THREE.BufferGeometry {
  const h = thick / 2, w = length / 2, fittings = new Fittings();
  const iron: Tint = [0.52, 0.61, 0.72], rust: Tint = [1.75, 1.13, 0.59], worn: Tint = [2.68, 2.24, 1.48];
  for (const sign of [-1, 1]) {
    fittings.plate(sign * (w - 0.135), height / 2, 0.24, height, h - 0.06, h - 0.035, 0.018, iron);
    fittings.plate(sign * (w - 0.065), height / 2, 0.034, height, h - 0.037, h - 0.025, 0.007, worn);
  }
  for (const y of [0.24, 1.35, 2.78, 12, height - 0.25]) {
    fittings.plate(0, y, length - 0.19, 0.22, h - 0.06, h - 0.02, 0.026, iron);
    if (y < 3) {
      fittings.plate(0, y, length - 0.24, 0.104, h - 0.023, h - 0.014, 0.012, rust);
      for (const sign of [-1, 1]) {
        fittings.rivet(sign * (w - 0.205), y, 0.068, h - 0.022, h, worn);
        if (y === 1.35) fittings.rivet(sign * 0.21, y, 0.037, h - 0.016, h, worn);
      }
    }
  }
  // The horizontal clamp bears on a pair of ground shoulders when the leaves meet.
  for (const sign of [-1, 1]) fittings.plate(sign * (w - 0.067), 1.35, 0.125, 0.37, h - 0.05, h - 0.004, 0.021, rust);
  const slab = doorStone(length, thick - 0.108, height).toNonIndexed(), trim = fittings.geometry(1, 0.12);
  // The metal uses fine grain from the middle of one block, clear of every mortar line. Pull it into
  // longer streaks on the vertical stiles. All dimensions are local so the marks ride with the leaf.
  const uv = trim.getAttribute('uv'), mid = (WALL_COURSE.lo + WALL_COURSE.hi) / 2;
  const row = WALL_GRID.rows[WALL_GRID.ys.findIndex(y => y > mid) - 1];
  let left = 0, span = 0;
  for (let i = 1; i < row.xs.length; i++) {
    const size = row.xs[i] - row.xs[i - 1];
    if (size > span) { left = row.xs[i - 1]; span = size; }
  }
  for (let i = 0; i < uv.count; i++) {
    const x = uv.getX(i) / length, y = uv.getY(i) % 1;
    uv.setXY(i, left - row.off + span * (0.5 + x * 0.74), mid + (y - 0.5) * 0.33);
  }
  trim.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(uv.count), 1));
  return mergeGeometries([slab, trim])!;
}
