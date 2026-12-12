import * as THREE from 'three';
import { LANDING, LOW_DECK, TOP_DECK, deckHeight } from '../../story/liftRide';
import type { Spot } from '../../people/places';
import { PROJECT_UV_KEY, projectUvPatch } from '../gfx/projectUv';
import { sessionSurfaces } from '../gfx/surfaces';
import { holdWith } from '../gfx/unlit';
import { mergeParts, part, type Part } from '../props';
import { SHAFT_SET } from './shaftLook';

const IRON = 0x343b40, SEAM = 0x171c21, EDGE = 0x82867e, BRASS = 0xbb8040;
const AMBER = 0xe99c35, IVORY = 0xc7bea4, PAINT = 0xbe7f31;
const RIGHT = Math.PI / 2;

function box(p: Part[], c: number, x: number, y: number, z: number, w: number, h: number, d: number, a = 0) {
  p.push(part(new THREE.BoxGeometry(w, h, d), c, [x, y, z], [0, 0, a]));
}
function disc(p: Part[], c: number, x: number, y: number, z: number, r: number, d: number) {
  p.push(part(new THREE.CylinderGeometry(r, r, d, r < 0.02 ? 6 : 32), c, [x, y, z], [RIGHT, 0, 0]));
}
function arrow(p: Part[], x: number, y: number, z: number, up: boolean, c: number) {
  const dir = up ? 1 : -1;
  box(p, c, x, y, z, 0.014, 0.071, 0.005);
  for (const s of [-1, 1]) box(p, c, x + s * 0.014, y + dir * 0.021, z, 0.046, 0.014, 0.005, -s * dir * 0.84);
}

/** The same timber sill, black uprights and brass fittings as the surface cage, seen from inside. */
function frame(): Part[] {
  const p: Part[] = [];
  for (let i = -5; i <= 5; i++) box(p, i % 2 ? 0x755038 : 0x644331, i * 0.184, -0.048, 0, 0.181, 0.094, 2);
  for (const s of [-1, 1]) {
    box(p, IRON, s * 0.961, 1.27, 0.888, 0.11, 2.56, 0.15);
    box(p, EDGE, s * 0.91, 1.27, 0.8, 0.019, 2.56, 0.028);
    for (let i = 0; i < 4; i++) box(p, IRON, s * 0.99, 1.24, 0.31 - 0.254 * i, 0.033, 2.5, 0.033);
    for (const y of [0.21, 0.87, 2.27]) {
      box(p, IRON, s * 0.955, y, 0, 0.08, 0.076, 1.93);
      box(p, BRASS, s * 0.946, y, 0.814, 0.156, 0.138, 0.101);
      disc(p, SEAM, s * 0.946, y, 0.751, 0.029, 0.032);
    }
    box(p, IRON, s * 0.853, 2.296, 0.897, 0.119, 0.535, 0.08, s * 0.79);
    box(p, AMBER, s * 0.93, 1.98, 0.804, 0.025, 0.25, 0.024);
  }
  for (const y of [0.06, 2.46]) {
    box(p, SEAM, 0, y, 0.91, 2.03, 0.14, 0.15);
    for (let i = -8; i <= 8; i++) box(p, PAINT, i * 0.104, y, 0.831, 0.048, 0.125, 0.012, 0.52);
  }
  // Rail and a toe plate. Keep the line of sight to the inspection room clear.
  box(p, IRON, 0, 0.25, 0.943, 1.94, 0.31, 0.045);
  box(p, EDGE, 0, 0.403, 0.932, 1.94, 0.022, 0.06);
  for (let i = -3; i <= 3; i++) {
    box(p, IRON, i * 0.254, 0.59, 0.942, 0.024, 0.42, 0.024);
  }
  p.push(part(new THREE.CylinderGeometry(0.034, 0.034, 1.93, 12), BRASS, [0, 0.797, 0.923], [0, 0, RIGHT]));

  // Recessed enamel gauge, knurled bezel, independent needle and two flush call buttons.
  const x = -0.74;
  box(p, SEAM, x, 1.28, 0.876, 0.356, 0.69, 0.127);
  box(p, 0x657069, x, 1.28, 0.801, 0.329, 0.656, 0.034);
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) disc(p, BRASS, x + side * 0.135, 1.28 + end * 0.291, 0.775, 0.011, 0.018);
    disc(p, SEAM, x, 1.142 + side * 0.079, 0.773, 0.072, 0.03);
    disc(p, BRASS, x, 1.142 + side * 0.079, 0.754, 0.064, 0.017);
    disc(p, IRON, x, 1.142 + side * 0.079, 0.74, 0.051, 0.023);
    arrow(p, x, 1.142 + side * 0.079, 0.725, side === 1, EDGE);
  }
  disc(p, SEAM, x, 1.44, 0.767, 0.143, 0.042);
  disc(p, IVORY, x, 1.44, 0.739, 0.122, 0.022);
  p.push(part(new THREE.TorusGeometry(0.131, 0.011, 8, 36), BRASS, [x, 1.44, 0.737]));
  for (let i = -10; i <= 10; i++) {
    const a = 0.219 * i;
    box(p, i > 7 ? 0xa62416 : SEAM, x - Math.sin(a) * 0.106, 1.44 + Math.cos(a) * 0.106, 0.726, 0.005, i % 5 ? 0.013 : 0.026, 0.003, a);
  }
  box(p, IRON, x, 1.369, 0.725, 0.107, 0.054, 0.005);
  box(p, 0x100f10, x, 1.369, 0.721, 0.099, 0.046, 0.003);
  return p;
}

/** A mechanical depth gauge with a small illuminated readout. Each segment is one pair of triangles. */
function depthDisplay(): THREE.BufferGeometry {
  const p: Part[] = [];
  const segment = (x: number, y: number, w: number, h: number) =>
    p.push(part(new THREE.PlaneGeometry(w, h), AMBER, [x, y, 0], [0, Math.PI, 0]));
  for (const x of [0.002, -0.027]) {
    for (const [u, v] of [[0, 2], [-1, 1], [-1, -1], [0, -2], [1, -1], [1, 1], [0, 0]]) {
      segment(x + u * 0.009, v * 0.0085, u ? 0.004 : 0.016, u ? 0.014 : 0.004);
    }
  }
  segment(0.03, 0, 0.017, 0.004);
  return mergeParts(p);
}

const DIGITS = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111];

/** One leaf of the stationary landing gate. Raised ribs, inset seams, catches and a worn chevron band. */
function door(side: number): Part[] {
  const p: Part[] = [];
  const panel = (c: number, x: number, y: number, w: number, h: number, z: number, d: number, a = 0) =>
    box(p, c, side * x, y, z, w, h, d, a * side);
  panel(0x464e51, 1.2, 1.45, 2.402, 3.36, 0, 0.095);
  for (let i = 0; i < 6; i++) {
    const x = 0.267 + i * 0.365;
    panel(0x566365, x, 1.47, 0.349, 3.24, -0.061, 0.036);
    panel(EDGE, x - 0.146, 1.47, 0.013, 3.24, -0.081, 0.009);
    for (const y of [0.23, 1.01, 2.36, 2.78]) disc(p, IRON, side * x, y, -0.091, 0.021, 0.026);
  }
  panel(SEAM, 1.2, 0.74, 2.4, 0.32, -0.09, 0.035);
  for (let i = 0; i < 11; i++) panel(PAINT, 0.112 + i * 0.206, 0.74, 0.098, 0.277, -0.111, 0.01, 0.65);
  panel(IRON, 0.056, 1.46, 0.11, 3.29, -0.108, 0.062);
  panel(BRASS, 0.086, 1.46, 0.016, 3.24, -0.143, 0.012);
  for (const y of [1.17, 1.87]) {
    panel(SEAM, 0.21, y, 0.147, 0.076, -0.126, 0.099);
    disc(p, EDGE, side * 0.25, y, -0.183, 0.018, 0.019);
  }
  p.push(part(new THREE.CylinderGeometry(0.026, 0.026, 0.73, 10), BRASS, [side * 0.18, 1.52, -0.172]));
  for (let i = 0; i < 6; i++) panel(SEAM, 0.636, 1.23 + 0.059 * i, 0.27, 0.03, -0.094, 0.032);
  panel(SEAM, 0.51, 2.08, 0.68, 0.137, -0.11, 0.08);
  panel(AMBER, 0.51, 2.08, 0.588, 0.043, -0.153, 0.014);
  return p;
}

// A baked overhead key picks out individual facets even during a shaft blackout.
function metal(parts: Part[]): THREE.BufferGeometry {
  const g = mergeParts(parts);
  const n = g.getAttribute('normal'), col = g.getAttribute('color');
  for (let i = 0; i < col.count; i++) {
    const light = 0.36 + Math.max(0, n.getX(i) * 0.39 + n.getY(i) * 0.81 - n.getZ(i) * 0.59);
    col.setXYZ(i, col.getX(i) * light, col.getY(i) * light, col.getZ(i) * light);
  }
  return g;
}

export class LiftCabin {
  readonly root = new THREE.Group();
  private readonly steel = holdWith(new THREE.MeshBasicMaterial({
    vertexColors: true, map: sessionSurfaces().set(SHAFT_SET).map,
  }), PROJECT_UV_KEY, projectUvPatch);
  private readonly enamel = new THREE.MeshBasicMaterial({ vertexColors: true });
  private readonly shell = new THREE.Mesh(metal(frame()), this.steel);
  private readonly doors = [-1, 1].map((s) => new THREE.Mesh(metal(door(s)), this.steel));
  private readonly needle: THREE.Mesh;
  private readonly call: THREE.Mesh;
  private readonly depth = new THREE.Mesh(depthDisplay(), this.enamel);
  private metres = -1;

  constructor() {
    this.root.name = 'liftCabin';
    this.root.visible = false;
    const pin: Part[] = [], key: Part[] = [];
    box(pin, 0xa2240f, 0, 0.037, 0, 0.009, 0.115, 0.005);
    disc(pin, SEAM, 0, 0, -0.006, 0.016, 0.013);
    this.needle = new THREE.Mesh(mergeParts(pin), this.enamel);
    this.needle.position.set(-0.74, 1.44, 0.718);
    disc(key, AMBER, 0, 0, 0, 0.049, 0.012);
    arrow(key, 0, 0, -0.009, true, SEAM);
    this.call = new THREE.Mesh(mergeParts(key), this.enamel);
    this.depth.position.set(-0.74, 1.369, 0.717);
    this.root.add(this.shell, this.needle, this.call, this.depth, ...this.doors);
  }

  private readout(metres: number): void {
    if (this.metres === metres) return;
    this.metres = metres;
    const mask = DIGITS[Math.floor(metres / 10)] | (DIGITS[metres % 10] << 7) | (metres ? 1 << 14 : 0);
    const rgb = this.depth.geometry.getAttribute('color');
    for (let i = 0; i < rgb.count; i++) {
      const power = mask & (1 << Math.floor(i / 6)) ? 1 : 0.013;
      rgb.setXYZ(i, power, 0.53 * power, 0.09 * power);
    }
    rgb.needsUpdate = true;
  }

  pose(up: boolean, t: number, axis: { x: number; z: number }, end: Spot, light: number): number {
    const y = deckHeight(up, t), landed = t >= LANDING;
    const lift = (y - LOW_DECK) / (TOP_DECK - LOW_DECK);
    this.root.visible = true;
    this.root.rotation.y = landed ? Math.PI - end.yaw : 0;
    if (landed) this.root.position.set(end.x - 1.27 * Math.sin(end.yaw), 0, end.z + 1.27 * Math.cos(end.yaw));
    else this.root.position.set(axis.x, y, axis.z);
    const ambient = 0.53 + light * 0.57;
    const cool = Math.max(0, 1 - Math.abs(y + 24.25) / 4);
    const red = Math.max(0, 1 - Math.abs(y + 28.5) / 2.9);
    this.steel.color.setRGB(ambient - cool * 0.54 + red * 0.38, ambient - red * 0.37, ambient + cool * 0.33 - red * 0.31);
    this.readout(Math.round(40 * (1 - lift)));
    this.needle.rotation.z = (0.5 - lift) * 4.38;
    this.call.rotation.z = up ? 0 : Math.PI;
    this.call.position.set(-0.74, 1.142 + (up ? 0.079 : -0.079), 0.712 + 0.009 * Math.max(0, 1 - Math.abs(t - 0.39) / 0.15));
    this.call.visible = !landed;
    const u = Math.min(1, Math.max(0, (t - LANDING - 0.08) / 1.04));
    const opening = 2.54 * u * u * (3 - 2 * u);
    const height = (up ? TOP_DECK : LOW_DECK) - y;
    this.doors[0].position.set(-opening, height, 1.49);
    this.doors[1].position.set(opening, height, 1.49);
    return lift;
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const m of [this.shell, this.needle, this.call, ...this.doors]) m.geometry.dispose();
    this.steel.dispose();
    this.enamel.dispose();
  }
}
