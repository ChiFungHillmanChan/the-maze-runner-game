import * as THREE from 'three';
import { CONFIG } from '../../config';
import { WALL_FACE } from '../../core/grid';
import { mulberry32 } from '../../core/rng';
import { BURROW_WALL_H as H, burrowCells, burrowWalls } from '../../story/burrow';
import { tube } from '../propTube';
import { Batch } from './batch';
import { huskMask } from './cutHusk';
import { bays, WINDOW, type Bay } from './shell';

const IRON = 0x273139, SEAL = 0x12191d, STEEL = 0x8d9a99, COPPER = 0xa95c3b, GOLD = 0xdba74c;
const ICE = 0x87ffff, GREEN = 0x6cff99, RED = 0xff3319, BONE = 0x93a99d;
const RING = new THREE.CylinderGeometry(1, 1, 1, 16);
const GLASS = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true);
const STONE = new THREE.IcosahedronGeometry(1);
const BACKLIGHT = 0x3baca1;

/** Stencil numerals on black enamel. Each digit is a subset of the same seven segments. */
function serial(b: Batch, n: number): void {
  const segments = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111];
  for (const i of [0, 1]) {
    const code = segments[i ? n % 10 : Math.floor(n / 10)];
    const x = 0.76 + i * 0.205;
    for (const [j, dx, dy] of [[0, 0, 2], [1, 1, 1], [2, 1, -1], [3, 0, -2], [4, -1, -1], [5, -1, 1], [6, 0, 0]]) {
      if (code & (1 << j)) b.card(ICE, [x + dx * 0.073, 2.24 + dy * 0.073, 0.051], dx ? 0.023 : 0.128, dx ? 0.126 : 0.023);
    }
  }
}

/** A suspended, unfinished Husk. Some chambers hold only the spinal rig or a severed feed line. */
function cast(b: Batch, n: number, z: number): void {
  const root = 0x392f2a, split = n % 4 === 0;
  const drop = Math.sin(n * 4) * 0.11;
  for (const s of [-1, 1]) {
    b.line(SEAL, 0.026, [s * 0.43, 2.87, z], [s * 0.42, 2.38, z + 0.06], [s * 0.3, 1.89, z], [0, 1.54, z]);
    b.line(COPPER, 0.019, [s * 0.19, 2.75, z + 0.2], [s * 0.32, 2.36, z + 0.28], [s * 0.25, 2.14, z + 0.22], [0, 1.8, z]);
  }
  if (n % 6 === 0) return;
  const y = 1.69 + drop;
  b.line(root, 0.073, [0, 0.98, z], [0, y - 0.21, z - 0.08], [0, y + 0.42, z + 0.06]);
  b.add(STONE, IRON, [0, y, z], [0.255, 0.37, 0.14]);
  b.add(STONE, GREEN, [0, y + 0.02, z + 0.144], [0.094, 0.116, 0.082]);
  for (const p of huskMask([0, 0, 0], -0.52, drop * 2.6)) {
    b.add(p.geo, p.color, [0.035, y + 0.5, z + 0.094], [1.14, 1.14, 1.14], [0, Math.PI, 0]);
  }
  for (const s of [-1, 1]) {
    b.add(STONE, BONE, [s * 0.275, y + 0.188, z], [0.115, 0.086, 0.138]);
    for (let i = 0; i < 4; i++) {
      const a = y + 0.165 - i * 0.102;
      b.line(BONE, 0.033, [0, a, z - 0.115], [s * (0.25 - i * 0.023), a, z + 0.038], [0.093 * s, a - 0.042, z + 0.148]);
    }
    b.line(root, 0.025, [0, y, z], [s * 0.18, 1.05, z], [s * 0.34, 0.88 + s * drop, z + 0.21], [s * 0.42, 0.33, z]);
    if (split) continue;
    const reach = 0.35 * s, hand = y - 0.73 + drop * s;
    b.line(BONE, 0.052, [0.28 * s, y + 0.19, z], [s * 0.39, y - 0.23, z], [reach, hand, z + 0.12]);
    b.add(STONE, BONE, [reach, hand, z + 0.12], [0.08, 0.111, 0.065]);
    for (let f = -1; f <= 1; f++) {
      const x = reach + 0.045 * f;
      b.line(BONE, 0.012, [x, hand, z + 0.12], [x + 0.021 * f, hand - 0.18, z + 0.16], [x, hand - 0.235, z + 0.11]);
    }
    b.add(STONE, STEEL, [s * 0.09, 1.176, z], [0.16, 0.125, 0.15]);
    b.line(BONE, 0.068, [s * 0.11, 1.21, z], [s * 0.144, 0.83, z + s * 0.133], [s * 0.1, 0.42, z]);
  }
}

function observationBay(b: Batch, glass: Batch, bay: Bay): void {
  const z = -0.63, n = bay.number, hue = n % 6 ? ICE : RED;
  b.at(bay.x, bay.z, bay.yaw);
  glass.at(bay.x, bay.z, bay.yaw);
  // Fully enclosed steel recess. The broad diffused panel behind the body silhouettes its ribs.
  b.box(IRON, 0, H / 2, -1.36, WINDOW + 0.1, H, 0.14);
  b.box(BACKLIGHT, 0, 1.56, -1.26, 1.24, 2.54, 0.05);
  for (const s of [-1, 1]) {
    b.box(SEAL, s * WINDOW / 2, H / 2, z, 0.08, H, 1.45);
    b.box(IRON, 0, 1.58 + s * 1.39, z, WINDOW, 0.46, 1.49);
    b.box(STEEL, 0, 1.58 + s * 1.21, 0.112, 2.69, 0.076, 0.054);
    b.box(IRON, s * 0.965, 1.58, -0.345, 0.75, 2.44, 0.705);
    b.box(SEAL, s * 0.627, 1.58, 0.043, 0.056, 2.43, 0.144);
    b.box(hue, s * 0.52, 1.58, -0.89, 0.061, 2.33, 0.04);
    b.line(COPPER, 0.067, [s * 1.17, 0.22, 0.052], [s * 1.17, 2.87, 0.052]);
    for (const y of [0.52, 1.41, 2.66]) b.box(STEEL, s * 1.17, y, 0.069, 0.216, 0.061, 0.13);
    for (let i = 0; i < 8; i++) b.card(SEAL, [s * 0.858, 0.638 + i * 0.061, 0.011], 0.31, 0.037);
    for (const [r, dy, height, c] of [[0.64, 1.135, 0.2, IRON], [0.67, 1.2, 0.056, STEEL], [0.614, 1.027, 0.055, hue]]) {
      b.add(RING, c, [0, 1.58 + s * dy, z], [r, height, r]);
    }
  }
  b.box(SEAL, 0.866, 2.24, 0.022, 0.43, 0.444, 0.05);
  serial(b, n);
  b.box(SEAL, -0.86, 1.71, 0.034, 0.33, 0.76, 0.105);
  for (let i = 0; i < 6; i++) {
    const w = 0.115 + 0.071 * Math.cos(i * n);
    b.box(i < 2 ? RED : ICE, -0.97 + w / 2, 1.89 - i * 0.047, 0.09, w, 0.017, 0.014);
  }
  for (let i = -7; i <= 7; i++) b.box(GOLD, i * 0.159, 0.255, 0.125, 0.074, 0.129, 0.012, -0.48);
  cast(b, n, z);
  glass.add(GLASS, n % 6 ? 0x64eccc : 0xff381b, [0, 1.58, z], [0.598, 2.21, 0.598]);
  glass.card(n % 6 ? 0x216756 : 0x862014, [0, 1.58, 0.13], 1.9, 3.55);
  if (n % 6) glass.card(0x51c87a, [0, 1.71 + Math.sin(n * 4) * 0.11, -0.3], 0.54, 0.53);
  glass.card(n % 6 ? 0x67948f : 0xb33724, [0, 0.14, 0.53], 3.1, 1.46);
}

/** Bundles punch through the metal, then split into thin living strands above the cots. */
function infestation(b: Batch, rnd: () => number, side: number): void {
  const x = (v: number): number => v * side;
  const width = 0.6 + rnd() * 0.7;
  for (let k = 0; k < 7; k++) {
    const d = (k - 3) * 0.057, bend = rnd() * 0.2;
    const vine = tube([
      [x(1.27 + d), 0, 0.085], [x(1.36 + d), 0.56, 0.02 + bend],
      [x(1.21 + d), 1.11, 0.11], [x(1.28 + d), 1.58, 0.06 + bend],
      [x(0.99 + d), 1.92, 0.14], [x(0.85), 2.15 + d, 0.12 + bend],
      [x(width - 0.6), 2.37 + d, 0.173], [x(0.21 + d), 2.58, 0.22 + bend],
      [x(-0.87 + 1.8 * rnd()), 3.24, 0.16 + rnd() * 0.9],
    ], k < 2 ? 0.103 : 0.041, 0.02, 5);
    b.add(vine, [0x3e2524, 0x643531, 0x733d32, 0x311c22][k % 4], [0, 0, 0]);
    const a = (1 - rnd() * width) * side;
    b.add(tube([[a, 2.96, 0.09], [a - d, 2.4, 0.17], [a + d, 2.09, 0.17],
      [a + d - bend, 1.84, 0.13], [a + 2 * d, 1.71 - rnd() * 0.6, 0.04]],
      0.019 + bend * 0.05, 0.003, 4), k === 3 ? 0x54da88 : 0x432424, [0, 0, 0]);
  }
}

// A cell at a time, keep the deck continuous round turns. Nothing hangs below 2.58 m
// in the passage. Transverse beams follow the route, even at the cut to the lift branch.
function corridor(b: Batch, glass: Batch): void {
  const cells = burrowCells(), rnd = mulberry32(981);
  for (const [i, cell] of cells.entries()) {
    const x = CONFIG.CELL * cell.cx, z = CONFIG.CELL * cell.cy;
    const eastWest = (i === 32 || (i > 0 && cells[i - 1].cx !== cell.cx)) && i < 35;
    const yaw = eastWest ? Math.PI / 2 : 0;
    b.at(x, z, yaw);
    glass.at(x, z, yaw);
    const alert = i % 4 === 2 || i === 31;
    // A trough with two bulbs, a cage, and a soft haze just under the diffuser.
    b.box(SEAL, 0, 3.111, 0, 1.47, 0.155, 0.53);
    b.box(STEEL, 0, 3.026, 0, 1.31, 0.026, 0.483);
    for (const s of [-1, 1]) b.box(alert ? RED : ICE, 0, 2.986, s * 0.115, 1.187, 0.059, 0.113);
    for (let j = -2; j <= 2; j++) b.box(IRON, j * 0.27, 2.946, 0, 0.024, 0.024, 0.45);
    for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      glass.card(alert ? 0xca260a : 0x39808b, [0, 2.93, 0], 3.5, 1.4, angle);
    }
    for (const s of [-1, 1]) {
      // Maintenance tracks with inset drainage slots. Painted edge lines break at each turn.
      b.box(SEAL, s * 1.016, 0.004, 0, 0.248, 0.008, 3.28);
      b.box(GOLD, s * 0.825, 0.004, 0, 0.037, 0.008, 3.41);
      for (let j = -8; j <= 8; j++) b.slat(s * 1.016, 0.185 * j);
      b.box(STEEL, s * 1.144, 0.012, 0, 0.027, 0.014, 3.28);
      // Conduits. A drooping umbilical takes a slightly different bend in each bay.
      const edge = i >= 35 ? 1.99 : 1.7;
      b.box(IRON, s * 0.97, 3.044, 0, 0.33, 0.296, 2 * edge);
      b.line(s === 1 ? COPPER : STEEL, 0.099, [s * 1.286, 2.93, -edge], [s * 1.286, 2.93, edge]);
      b.line(SEAL, 0.039, [s * 0.95, 2.931, -1.63], [s * 0.86, 2.84, -0.82],
        [s * 0.78, 2.62 + 0.18 * rnd(), 0.14], [s * 0.96, 2.81, 0.92], [s * 1.02, 2.93, 1.6]);
      if (i < 35) {
        b.box(IRON, 0, 2.968, s * 1.68, 3.42, 0.318, 0.095);
        b.box(STEEL, 0, 2.807, s * 1.68, 2.96, 0.038, 0.092);
        b.box(alert ? RED : IRON, 0, 2.831, s * 1.615, 0.69, 0.065, 0.054);
      }
    }
  }
  // Structural uprights and a network of roots breaking out of the service ducts.
  for (const wall of burrowWalls()) {
    const across = wall.line === 'x';
    for (const dir of [-1, 1]) {
      const dx = across ? 0 : dir, dz = across ? dir : 0;
      const cx = (wall.x + dx * CONFIG.CELL / 2) / CONFIG.CELL, cy = (wall.z + dz * CONFIG.CELL / 2) / CONFIG.CELL;
      if (!cells.some((c) => c.cx === cx && c.cy === cy)) continue;
      const x = cx * CONFIG.CELL - dx * WALL_FACE, z = cy * CONFIG.CELL - dz * WALL_FACE;
      b.at(x, z, Math.atan2(dx, dz));
      const pod = bays.some((bay) => bay.x === x && bay.z === z);
      for (const s of [-1, 1]) {
        b.box(IRON, s * 1.55, 1.48, 0.064, 0.21, 2.96, 0.174);
        b.box(STEEL, s * 1.55, 1.48, 0.152, 0.072, 2.92, 0.021);
        b.box(SEAL, s * 1.55, 0.28, 0.095, 0.295, 0.56, 0.216);
        b.box(RED, s * 1.55, 0.4, 0.207, 0.122, 0.055, 0.019);
      }
      b.box(IRON, 0, 2.965, 0.1, 3.49, 0.368, 0.28);
      if (pod) continue;
      b.box(IRON, 0, 0.146, 0.045, 3.33, 0.292, 0.101);
      b.box(COPPER, 0, 0.321, 0.035, 2.99, 0.054, 0.082);
      b.box(STEEL, 0, 2.52, 0.056, 3.11, 0.033, 0.105);
      const side = rnd() < 0.5 ? -1 : 1;
      if ((cx === 0 && cy === -17 && dx === -1) || (cy !== 0 && rnd() < 0.26)) {
        infestation(b, rnd, side);
        continue;
      }
      for (let k = 0; k < 3; k++) {
        const a = side * (1.33 - k * 0.11), offset = (rnd() - 0.6) * 0.42;
        b.line([0x492723, 0x2b191a, 0x753c28][k], 0.071 - k * 0.018,
          [a, 2.84, 0.13], [a - 0.29 * side, 2.46, 0.209], [a + offset, 1.73, 0.072],
          [a - offset, 1.23, 0.132], [a, 0.48, 0.082], [a - 0.47 * side, 0.04, 0.27]);
      }
    }
  }
}

export function labGeometry(): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const solid = new Batch(), glass = new Batch(true);
  corridor(solid, glass);
  for (const bay of bays) observationBay(solid, glass, bay);
  return [solid.build(), glass.build()];
}
