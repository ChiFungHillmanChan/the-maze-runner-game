import * as THREE from 'three';

// A small builder for the grey zone's unlit models (beta stage 09): boxes, balls, cylinders and cones, each placed,
// turned and coloured, all merged into one geometry of plain triangles with a colour per vertex, the shading baked in
// from a light from above (there is no sun out there, so nothing moves the light). One mesh, one draw, whatever it holds.
// Set-up only: nothing here runs per frame.

/** The baked light's way: from above, a little from the south-east, so tops are brightest and no side goes black. */
const LIGHT = new THREE.Vector3(0.3, 1, 0.35).normalize();
/** The share a face turned away from the light keeps, and the share the light adds at most. */
const SHADE_MIN = 0.62;
const SHADE_ADD = 0.38;

const M = new THREE.Matrix4(), N = new THREE.Matrix3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), P = new THREE.Vector3();
const V = new THREE.Vector3(), C = new THREE.Color();

/** A turn about x, y and z (radians), applied in that order's Euler (XYZ). */
export interface Turn {
  rx?: number;
  ry?: number;
  rz?: number;
}

export class Shape {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  /** Whether what is added next takes the baked light (on by default); off, its colour is as given on every face. */
  shaded = true;

  /** Triangles so far. */
  get triangles(): number {
    return this.pos.length / 9;
  }

  /**
   * `geo` (freed after) put at (x, y, z), turned by `turn` and scaled by `scale`, in colour `hex` shaded by each
   * vertex's normal against the light.
   */
  add(geo: THREE.BufferGeometry, x: number, y: number, z: number, hex: number, turn: Turn = {}, scale: readonly [number, number, number] = [1, 1, 1]): this {
    const flat = geo.index ? geo.toNonIndexed() : geo;
    if (!flat.getAttribute('normal')) flat.computeVertexNormals();
    E.set(turn.rx ?? 0, turn.ry ?? 0, turn.rz ?? 0);
    M.compose(P.set(x, y, z), Q.setFromEuler(E), S.set(scale[0], scale[1], scale[2]));
    N.getNormalMatrix(M);
    const p = flat.getAttribute('position'), n = flat.getAttribute('normal');
    const base = C.setHex(hex);
    const r = base.r, g = base.g, b = base.b;
    for (let i = 0; i < p.count; i++) {
      V.fromBufferAttribute(p, i).applyMatrix4(M);
      this.pos.push(V.x, V.y, V.z);
      V.fromBufferAttribute(n, i).applyMatrix3(N).normalize();
      const k = this.shaded ? SHADE_MIN + SHADE_ADD * Math.max(0, V.dot(LIGHT)) : 1;
      this.col.push(r * k, g * k, b * k);
    }
    if (flat !== geo) flat.dispose();
    geo.dispose();
    return this;
  }

  /** A box `sx` × `sy` × `sz` standing on y (its bottom at y), centred on (x, z). */
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, hex: number, turn?: Turn): this {
    return this.add(new THREE.BoxGeometry(sx, sy, sz), x, y + sy / 2, z, hex, turn);
  }

  /** A ball of radius `r` centred at (x, y, z), squashed to `sy` of itself on y. */
  ball(x: number, y: number, z: number, r: number, hex: number, sy = 1, segments = 12): this {
    return this.add(new THREE.SphereGeometry(r, segments, Math.max(6, segments >> 1)), x, y, z, hex, {}, [1, sy, 1]);
  }

  /** A cylinder `h` high, radii `top` and `bottom`, standing on y; or along x or z (`axis`), centred at (x, y, z). */
  cyl(x: number, y: number, z: number, top: number, bottom: number, h: number, hex: number, axis: 'x' | 'y' | 'z' = 'y', segments = 10): this {
    const geo = new THREE.CylinderGeometry(top, bottom, h, segments);
    if (axis === 'y') return this.add(geo, x, y + h / 2, z, hex);
    return this.add(geo, x, y, z, hex, axis === 'x' ? { rz: Math.PI / 2 } : { rx: Math.PI / 2 });
  }

  /** A cone `h` high of base radius `r` standing on y, with `segments` sides (4: a pyramid), turned by `turn`. */
  cone(x: number, y: number, z: number, r: number, h: number, hex: number, segments = 10, turn: Turn = {}): this {
    return this.add(new THREE.ConeGeometry(r, h, segments), x, y + h / 2, z, hex, turn);
  }

  /** The geometry made so far: positions and colours, its bounds computed. */
  build(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  }
}

/**
 * An unlit material for the grey zone: its colours its vertices' (or `hex`), fogged as the zone's fog, and not tone
 * mapped, so on the canvas route its fogged colour is the flat background's exactly (the passes route tone-maps both).
 */
export function greyBasic(opts: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ toneMapped: false, ...opts });
}

/** Marks every mesh and line under `root` as casting and taking no shadow: nothing out there has one. */
export function noShadows(root: THREE.Object3D): void {
  root.traverse((o) => {
    o.castShadow = false;
    o.receiveShadow = false;
  });
}
