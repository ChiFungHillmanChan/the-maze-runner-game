import * as THREE from 'three';
import { mergeParts, part, type Part } from './props';

/** Opening in the front (+Z) plate, in the shaft's local frame. The car looks towards +Z, so +X is screen left. */
export const LAB = { half: 1.16, top: -21.05, bottom: -24.35 } as const;
const SEAL = 0x151d23, STEEL = 0x73858b, EDGE = 0xa7b3ac, IRON = 0x36434a;
const OCHRE = 0xe4a344, RED = 0xa63824, COPPER = 0x985c3e, TEAL = 0x387172;
const AMBER = 0xffb055, COLD = 0x9eeaff, ALARM = 0xff3523, SIGNAL = 0x67ffcb;
const LIGHTS = new Set([AMBER, COLD, ALARM, SIGNAL]);
const RIGHT = Math.PI / 2;

type Point = [number, number, number];

/** Shortcuts for shaft-local primitives. Decals face -Z and add just two triangles each. */
function tools(parts: Part[]) {
  function box(color: number, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0) {
    parts.push(part(new THREE.BoxGeometry(w, h, d), color, [x, y, z], [0, 0, tilt]));
  }
  function print(color: number, x: number, y: number, z: number, w: number, h: number, tilt = 0) {
    parts.push(part(new THREE.PlaneGeometry(w, h).rotateY(Math.PI), color, [x, y, z], [0, 0, tilt]));
  }
  function pipe(color: number, x: number, y: number, z: number, r: number, length: number, rot: Point = [0, 0, 0]) {
    parts.push(part(new THREE.CylinderGeometry(r, r, length, 10), color, [x, y, z], rot));
  }
  function wire(color: number, r: number, path: Point[]) {
    const curve = new THREE.CatmullRomCurve3(path.map(p => new THREE.Vector3(...p)));
    parts.push(part(new THREE.TubeGeometry(curve, 12, r, 5), color, [0, 0, 0]));
  }
  return { parts, box, print, pipe, wire };
}
type Builder = ReturnType<typeof tools>;

/** Seven-segment distance plates are legible in either direction of travel. */
function markers({ box, print }: Builder) {
  const segments = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg'];
  const x = 1.46, z = 1.565;
  box(SEAL, x, -20, 1.83, 0.19, 33.9, 0.14);
  box(STEEL, x, -20, 1.744, 0.095, 33.9, 0.038);
  for (let d = 5; d <= 35; d += 5) {
    const y = -d;
    box(IRON, x, y, 1.675, 0.33, 0.32, 0.12);
    box(EDGE, x, y, z + 0.027, 0.61, 0.56, 0.054);
    print(SEAL, x, y, z - 0.002, 0.556, 0.51);
    print(d <= 10 || d >= 30 ? AMBER : COLD, x, y + 0.215, z - 0.004, 0.42, 0.025);
    for (const i of [0, 1]) {
      const cx = x + (0.5 - i) * 0.23, cy = y - 0.018;
      const lit = segments[i === 0 ? Math.floor(d / 10) : d % 10];
      for (const [s, dy] of [['a', 1], ['g', 0], ['d', -1]] as const) {
        if (lit.includes(s)) print(0xf6f1da, cx, cy + dy * 0.152, z - 0.005, 0.151, 0.033);
      }
      for (const [s, dx, dy] of [['b', -1, 1], ['c', -1, -1], ['e', 1, -1], ['f', 1, 1]] as const) {
        if (lit.includes(s)) print(0xf6f1da, cx + dx * 0.076, cy + dy * 0.076, z - 0.005, 0.034, 0.13);
      }
    }
  }
}

function band({ box, print }: Builder, y: number, z = 1.83) {
  box(SEAL, 0, y, z, 2.38, 0.28, 0.16);
  for (let i = -4; i <= 4; i++) print(OCHRE, i * 0.246, y, z - 0.084, 0.121, 0.216, -0.52);
  box(STEEL, 0, y + 0.142, z - 0.02, 2.42, 0.025, 0.21);
}

function strip({ box }: Builder, y: number, color: number, x = 0, z = 1.79, width = 1.66) {
  box(IRON, x, y, z + 0.045, width + 0.16, 0.21, 0.19);
  box(SEAL, x, y, z - 0.055, width + 0.04, 0.155, 0.05);
  box(color, x, y, z - 0.091, width, 0.069, 0.048);
  for (const side of [-1, 1]) box(STEEL, x + side * width * 0.4, y, z - 0.115, 0.028, 0.155, 0.035);
}

/** The fixed ladder and conduit hangers stand off the ribs. Leave the centre clear for the guide rail brackets. */
function sideServices({ parts, box, pipe }: Builder) {
  for (const z of [0.69, 1.31]) {
    box(STEEL, -1.65, -20, z, 0.082, 33.9, 0.058);
    for (let y = -3.35; y > -37; y -= 1.8) box(IRON, -1.82, y, z, 0.36, 0.064, 0.084);
  }
  for (let i = 0; i < 112; i++) box(i % 6 ? EDGE : OCHRE, -1.655, -3.25 - i * 0.3, 1, 0.041, 0.044, 0.62);

  const valveZ = 0.74;
  for (const [z, r, color] of [[0.42, 0.055, COPPER], [valveZ, 0.144, TEAL], [1.39, 0.084, STEEL]] as const) {
    pipe(color, 1.71, -20, z, r, 33.94);
    for (let y = -4.25; y > -37; y -= 3.75) {
      pipe(IRON, 1.71, y, z, r + 0.026, 0.114);
      box(SEAL, 1.85, y, z, 0.3, 0.08, 0.103);
    }
  }
  // An isolation wheel, spindle, flange, and a small dial, seen at an angle from the car.
  const y = -14, z = valveZ;
  pipe(IRON, 1.71, y, z, 0.185, 0.5);
  for (const s of [-1, 1]) pipe(EDGE, 1.71, y + s * 0.25, z, 0.207, 0.039);
  pipe(COPPER, 1.485, y, z, 0.071, 0.42, [0, 0, RIGHT]);
  parts.push(part(new THREE.TorusGeometry(0.249, 0.031, 8, 28), RED, [1.298, y, z], [0, RIGHT, 0]));
  for (let i = 0; i < 3; i++) {
    parts.push(part(new THREE.BoxGeometry(0.043, 0.031, 0.5), RED, [1.298, y, z], [Math.PI * i / 3, 0, 0]));
  }
  pipe(EDGE, 1.28, y, z, 0.063, 0.096, [0, 0, RIGHT]);
  pipe(IRON, 1.222, y, z, 0.036, 0.024, [0, 0, RIGHT]);
  const dial = y + 0.493;
  parts.push(part(new THREE.CylinderGeometry(0.14, 0.14, 0.24, 24), IRON, [1.51, dial, z], [0, 0, RIGHT]));
  parts.push(part(new THREE.CylinderGeometry(0.113, 0.113, 0.024, 24), 0xe7debf, [1.382, dial, z], [0, 0, RIGHT]));
  for (let i = -6; i <= 6; i++) {
    const a = i * 0.36;
    parts.push(part(new THREE.BoxGeometry(0.007, i % 3 ? 0.013 : 0.022, 0.007), i > 3 ? RED : SEAL,
      [1.366, dial + Math.cos(a) * 0.093, z + Math.sin(a) * 0.093], [a, 0, 0]));
  }
  parts.push(part(new THREE.BoxGeometry(0.014, 0.084, 0.01), RED, [1.364, dial + 0.028, z - 0.028], [-0.78, 0, 0]));
  pipe(SEAL, 1.356, dial, z, 0.012, 0.017, [0, 0, RIGHT]);
}

function upper(b: Builder) {
  const { box, pipe, wire } = b;
  band(b, -3.36);
  for (const direction of [-1, 1]) {
    box(IRON, 0, -6.45 + direction * 1.54, 1.856, 0.134, 3.52, 0.12, direction * 0.68);
    for (const sign of [-1, 1]) box(STEEL, 1.08 * sign, -6.45 + direction * 1.54, 1.818, 0.12, 2.97, 0.13);
  }
  strip(b, -6.45, AMBER, 0, 1.709);
  band(b, -9.56);
  strip(b, -10.34, COLD);
  // Supply lines elbow into the plate on either side of the plant room.
  for (const [i, color] of [COPPER, STEEL, TEAL].entries()) {
    const x = 0.84 - 0.28 * i, y = -11.15 - 0.4 * i;
    pipe(color, x, (y - 17.68) / 2, 1.736, 0.084, 17.68 + y);
    wire(color, 0.084, [[x, y, 1.736], [x, y + 0.12, 1.76], [x, y + 0.21, 1.85], [x, y + 0.23, 2.025]]);
    for (const h of [-12.34, -16.39]) pipe(IRON, x, h, 1.736, 0.11, 0.125);
  }
  for (const y of [-12.34, -16.39]) box(SEAL, 0.56, y, 1.89, 1.04, 0.15, 0.22);
  box(IRON, -0.59, -14.13, 1.79, 0.93, 1.33, 0.27);
  box(TEAL, -0.59, -14.13, 1.635, 0.83, 1.22, 0.063);
  for (let i = 0; i < 5; i++) box(SEAL, -0.59, -14.29 - 0.055 * i, 1.595, 0.48, 0.033, 0.04);
  for (let i = 0; i < 3; i++) box([SIGNAL, SIGNAL, SEAL][i], -0.76 + 0.17 * i, -13.78, 1.596, 0.089, 0.06, 0.035);
  wire(SEAL, 0.031, [[-0.56, -14.6, 1.72], [-0.64, -15.42, 1.66], [-0.07, -15.77, 1.73], [0.08, -16.38, 1.77]]);
  box(SEAL, 0, -19.13, 1.842, 2.33, 2.91, 0.16);
  for (let i = 0; i < 14; i++) {
    const y = -17.87 - 0.195 * i;
    b.parts.push(part(new THREE.BoxGeometry(2.24, 0.032, 0.19), IRON, [0, y, 1.695], [-0.66, 0, 0]));
    if (i === 4 || i === 5) box(COLD, 0, y - 0.1, 1.74, 2.16, 0.038, 0.016);
  }
  for (const x of [-1.13, 0, 1.13]) box(STEEL, x, -19.13, 1.612, 0.052, 2.76, 0.103);
}

/** A sealed observation bay, with a bench, specimen rack and a still-live monitor set back from the opening. */
function observationBay(b: Builder) {
  const { box, print, pipe, wire } = b;
  const { top, bottom, half } = LAB, h = top - bottom, y = (top + bottom) / 2;
  const porcelain = 0xbdcdc6;
  box(IRON, 0, y, 3.85, 2 * half + 0.1, h, 0.1);
  for (const edge of [bottom, top]) {
    box(STEEL, 0, edge, 2.9, 2 * half, 0.107, 1.8);
    box(SEAL, 0, edge, 1.935, 2.44, 0.23, 0.26);
    box(EDGE, 0, edge, 1.799, 2.45, 0.108, 0.091);
  }
  for (const s of [-1, 1]) {
    box(EDGE, s * half, y, 2.9, 0.108, h, 1.8);
    box(SEAL, s * half, y, 1.926, 0.17, h, 0.285);
    box(STEEL, s * half, y, 1.776, 0.089, h - 0.18, 0.067);
    box(IRON, s * 1.084, y, 2.21, 0.069, h, 0.112);
    box(COLD, s * 1.051, y + 0.045, 2.202, 0.028, 2.57, 0.046);
    // A clean wall lining with a continuous blue stripe behind the equipment.
    box(porcelain, s * 0.549, y, 3.77, 1.085, h - 0.13, 0.069);
    box(TEAL, s * 1.091, y + 0.23, 2.99, 0.036, 0.19, 1.62);
  }
  box(TEAL, 0, y + 0.23, 3.71, 2.19, 0.19, 0.053);
  strip(b, top - 0.27, COLD, 0, 2.44, 1.94);
  for (let i = -1; i <= 1; i++) {
    const x = i * 0.69;
    box(0x91a9a9, x, top - 0.53, 3.54, 0.676, 0.64, 0.39);
    box(IRON, x, top - 0.706, 3.333, 0.21, 0.04, 0.053);
    box(STEEL, x, bottom + 0.536, 3.209, 0.671, 0.926, 0.62);
    for (const offset of [0.294, 0.696]) {
      box(porcelain, x, bottom + offset, 2.884, 0.621, 0.382, 0.044);
      box(IRON, x, bottom + offset + 0.098, 2.82, 0.22, 0.037, 0.086);
    }
  }
  const bench = bottom + 1.088;
  box(SEAL, 0, bench - 0.044, 3.199, 2.18, 0.088, 0.927);
  box(EDGE, 0, bench - 0.058, 2.719, 2.16, 0.037, 0.032);
  box(COLD, 0, top - 0.878, 3.402, 1.974, 0.032, 0.063);
  box(IRON, -0.419, bench + 0.138, 3.23, 0.13, 0.29, 0.15);
  box(SEAL, -0.419, y, 3.213, 0.943, 0.612, 0.19);
  print(0x09212c, -0.419, y + 0.01, 3.116, 0.84, 0.485);
  for (let i = -2; i <= 2; i++) print(TEAL, -0.419, y + 0.09 * i, 3.113, 0.815, 0.006);
  const pulse = [[0, 0], [0.16, 0], [0.22, 0.056], [0.255, -0.081], [0.294, 0.163], [0.34, -0.057], [0.402, 0], [0.55, 0], [0.62, 0.032], [0.69, 0], [0.78, 0]];
  for (let i = 1; i < pulse.length; i++) {
    const [x1, y1] = pulse[i - 1], [x2, y2] = pulse[i];
    print(SIGNAL, -0.812 + (x1 + x2) / 2, y + (y1 + y2) / 2, 3.109,
      Math.hypot(x2 - x1, y2 - y1) + 0.007, 0.014, Math.atan2(y2 - y1, x2 - x1));
  }
  print(AMBER, -0.799, y - 0.269, 3.111, 0.055, 0.018);
  wire(SEAL, 0.019, [[-0.673, y - 0.242, 3.22], [-0.79, bench + 0.054, 3.18], [-0.7, bench + 0.011, 2.979], [-0.424, bench + 0.014, 2.961]]);
  box(IRON, -0.319, bench + 0.025, 2.929, 0.661, 0.05, 0.206);
  for (let i = -1; i <= 1; i++) print(STEEL, -0.32 + 0.167 * i, bench + 0.031, 2.823, 0.139, 0.015);

  // Collared sample chamber and a rack of colour-coded ampoules at the front edge.
  pipe(TEAL, 0.604, bench + 0.609, 3.325, 0.183, 1.105);
  for (const h of [0.142, 1.088]) pipe(IRON, 0.604, bench + h, 3.325, 0.234, 0.189);
  for (const x of [0.49, 0.718]) box(COLD, x, bench + 0.619, 3.181, 0.024, 0.781, 0.056);
  wire(IRON, 0.033, [[0.604, bench + 1.141, 3.325], [0.653, bench + 1.321, 3.325], [0.895, bench + 1.348, 3.421], [0.953, bench + 1.281, 3.768]]);
  for (const h of [0.037, 0.181]) box(STEEL, 0.513, bench + h, 2.944, 0.716, 0.051, 0.147);
  for (let i = 0; i < 5; i++) {
    const x = 0.236 + 0.137 * i;
    pipe(i === 1 ? OCHRE : 0x64b4c0, x, bench + 0.193, 2.942, 0.041, 0.286);
    pipe(SEAL, x, bench + 0.336, 2.942, 0.046, 0.045);
  }
}

function lower(b: Builder) {
  const { box, print, wire } = b;
  const y = -26.95;
  box(SEAL, 0, y, 1.829, 2.384, 2.941, 0.171);
  for (const s of [-1, 1]) {
    box(0x624c42, s * 0.492, y, 1.711, 0.952, 2.484, 0.129);
    box(IRON, s * 1.082, y, 1.734, 0.133, 2.601, 0.289);
    box(SEAL, s * 0.491, y + 0.481, 1.634, 0.631, 0.423, 0.051);
    print(0x74261f, s * 0.491, y + 0.481, 1.604, 0.562, 0.324);
    for (let i = -1; i <= 1; i++) box(IRON, s * 0.491 + i * 0.153, y + 0.481, 1.59, 0.025, 0.397, 0.047);
    for (let i = 0; i < 3; i++) print(IRON, s * 0.492, y - 0.722 - i * 0.09, 1.643, 0.6, 0.051);
    box(OCHRE, s * 0.493, y - 0.154, 1.63, 0.931, 0.069, 0.062);
    box(SEAL, s * 0.163, y - 0.152, 1.573, 0.08, 0.402, 0.098);
  }
  strip(b, -25.595, ALARM, 0, 1.676, 0.982);
  band(b, -28.385, 1.672);
  for (const s of [-1, 1]) {
    box(IRON, s * 0.787, -30.696, 1.815, 0.22, 4.211, 0.193);
    for (let i = 0; i < 3; i++) box(i ? SEAL : COPPER, s * 0.787 + (i - 1) * 0.063, -30.699, 1.713, 0.049, 4.213, 0.076);
    for (const h of [-29.159, -31.835]) box(STEEL, s * 0.787, h, 1.696, 0.312, 0.092, 0.116);
  }
  for (let i = 0; i < 3; i++) wire(i === 1 ? COPPER : SEAL, 0.021, [
    [-0.806, -28.951, 1.72], [-0.51, -29.482 - i * 0.329, 1.62], [0.14, -29.765 - i * 0.43, 1.487],
    [0.62, -29.293 - i * 0.391, 1.616], [0.83, -28.741 - i * 0.205, 1.72],
  ]);
  strip(b, -31.945, ALARM, 0, 1.69, 0.66);
  band(b, -32.907);
  for (const s of [-1, 1]) {
    box(IRON, s * 0.551, -34.857, 1.844, 0.17, 3.548, 0.157, s * 0.298);
    box(STEEL, s * 0.551, -34.857, 1.755, 0.042, 3.548, 0.035, s * 0.298);
  }
  strip(b, -35.535, AMBER, 0, 1.67);
  band(b, -36.764);
}

/** Bake the practical lights into the same vertex buffer as the structure. Their HDR values distinguish them from
 * painted steel in shaftLook, keeping the inspection lights, signal lamps and displays on one material and draw. */
export function finishShaft(parts: Part[]): THREE.BufferGeometry {
  const b = tools(parts);
  sideServices(b);
  markers(b);
  upper(b);
  observationBay(b);
  lower(b);
  const g = mergeParts(parts), rgb = g.getAttribute('color');
  let start = 0;
  for (const p of parts) {
    const end = start + (p.geo.index?.count ?? p.geo.getAttribute('position').count);
    if (LIGHTS.has(p.color)) {
      const light = new THREE.Color(p.color).multiplyScalar(2.8);
      for (let i = start; i < end; i++) rgb.setXYZ(i, light.r, light.g, light.b);
    }
    start = end;
  }
  return g;
}
