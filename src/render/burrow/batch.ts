import * as THREE from 'three';

type XYZ = readonly [number, number, number];
const unitBox = new THREE.BoxGeometry();
const pipe = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
const unitCard = new THREE.PlaneGeometry();
const unitVector = new THREE.Vector3(0, 1, 0);

/** Copy repeated fittings straight into a single indexed mesh, in a cell or wall's local frame.
 * Keeping the primitives intact avoids making thousands of temporary geometries on the first descent. */
export class Batch {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly coords: number[] = [];
  private readonly indices: number[] = [];
  private readonly frame = new THREE.Matrix4();
  private readonly m = new THREE.Matrix4();
  private readonly n = new THREE.Matrix3();
  private readonly point = new THREE.Vector3();
  private readonly color = new THREE.Color();
  private readonly rot = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly scale = new THREE.Vector3();
  private readonly span = new THREE.Vector3();
  private readonly mid = new THREE.Vector3();

  constructor(private readonly glass = false) {}

  at(x: number, z: number, yaw = 0): void {
    this.frame.makeRotationY(yaw).setPosition(x, 0, z);
  }

  add(g: THREE.BufferGeometry, color: number, p: XYZ, size: XYZ = [1, 1, 1], turn: XYZ = [0, 0, 0]): void {
    this.rot.setFromEuler(this.euler.set(...turn, 'YXZ'));
    this.m.compose(this.point.set(...p), this.rot, this.scale.set(...size));
    this.copy(g, color);
  }

  box(color: number, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0): void {
    this.add(unitBox, color, [x, y, z], [w, h, d], [0, 0, tilt]);
  }

  line(color: number, r: number, ...points: XYZ[]): void {
    for (let i = 1; i < points.length; i++) {
      this.mid.set(...points[i - 1]);
      this.span.set(...points[i]).sub(this.mid);
      this.mid.addScaledVector(this.span, 0.5);
      this.scale.set(r, this.span.length(), r);
      this.rot.setFromUnitVectors(unitVector, this.span.normalize());
      this.m.compose(this.mid, this.rot, this.scale);
      this.copy(pipe, color);
    }
  }

  card(color: number, p: XYZ, w: number, h: number, angle = 0): void {
    this.add(unitCard, color, p, [w, h, 1], [0, angle, 0]);
  }

  slat(x: number, z: number): void {
    this.add(unitCard, 0x505758, [x, 0.012, z], [0.24, 0.069, 1], [-Math.PI / 2, 0, 0]);
  }

  private copy(g: THREE.BufferGeometry, color: number): void {
    this.m.premultiply(this.frame);
    this.n.getNormalMatrix(this.m);
    const { position, normal, uv } = g.attributes, c = this.color.setHex(color), base = this.positions.length / 3;
    const p = this.point;
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(this.m);
      this.positions.push(p.x, p.y, p.z);
      p.fromBufferAttribute(normal, i).applyMatrix3(this.n).normalize();
      this.normals.push(p.x, p.y, p.z);
      this.colors.push(c.r, c.g, c.b);
      if (this.glass) this.coords.push(uv.getX(i) + (g === unitCard ? 2 : 0), uv.getY(i));
    }
    const count = g.index?.count ?? position.count;
    for (let i = 0; i < count; i++) this.indices.push(base + (g.index ? g.index.getX(i) : i));
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    if (this.glass) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.coords, 2));
    g.setIndex(this.indices);
    return g;
  }
}
