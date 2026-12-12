import * as THREE from 'three';
import { mergeParts, part, type Part } from './props';
import { shaftWallMaterial } from './cutscene/shaftLook';
import { LAB, finishShaft } from './shaftDetails';

// The lift shaft under the base's hatch, drawn for the story's cutscenes (the cage rising from the dark). It is a
// separate group, hidden until a scene shows it, in the hatch's own frame: its middle on the cage's axis, y = 0 at the
// ground and the shaft going down from there. The walls are one merged mesh (the panels, ribs and the two guide rails the cage runs along) and the lamps are two (their cages and their bulbs): three draws.

/** The shaft is SHAFT_SIDE m square, measured between its wall faces (the ribs stand inside them), and SHAFT_DEPTH m deep. */
export const SHAFT_SIDE = 4;
export const SHAFT_DEPTH = 40;

const HALF = SHAFT_SIDE / 2;
const PANEL = 0x4a4c4f;
const RIB = 0x2a2b2d;
const IRON = 0x3a3c3e;
const BULB = 0xffd58a;
/** Gap between the ribs running round the walls, in metres. */
const RIB_GAP = 1.25;
/** The guide rails: they run from the floor to RAIL_TOP, their flange stands at RAIL_FLANGE, and a bracket every BRACKET_GAP m holds each to the wall. */
const RAIL_TOP = -0.1;
const RAIL_LEN = SHAFT_DEPTH + RAIL_TOP;
const RAIL_MID = -SHAFT_DEPTH + RAIL_LEN / 2;
const RAIL_FLANGE = 1.16;
const BRACKET_GAP = 2.5;
const BRACKET_LEN = HALF - RAIL_FLANGE; // the bracket reaches the wall face, so none floats
/**
 * The lamps' heights above the cage's floor, one on each of two opposite walls. They ride up with the cage but stop
 * short of the ground (the highest comes to rest LAMP_TOP_GAP m under it), so none ever shows above the shaft's top.
 */
const LAMP_LOW = 0.9;
const LAMP_HIGH = 2.6;
const LAMP_TOP_GAP = 0.3;
/** How bright the walls are with the lamps out: the shaft is never quite lost. */
const WALL_UNLIT = 0.08;

const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);

/** The observation room opens through the +Z plate. Stop its ribs at the jambs so the room has real depth in motion. */
function wallParts(): Part[] {
  const out: Part[] = [];
  const t = 0.1; // panel thickness, behind the face at ±HALF
  out.push(part(box(SHAFT_SIDE + 2 * t, t, SHAFT_SIDE + 2 * t), PANEL, [0, -SHAFT_DEPTH - t / 2, 0]));
  for (const s of [-1, 1]) {
    const cover = (top: number, bottom: number) =>
      part(box(SHAFT_SIDE + 2 * t, top - bottom, t), PANEL, [0, (top + bottom) / 2, s * (HALF + t / 2)]);
    if (s < 0) out.push(cover(0, -SHAFT_DEPTH));
    else {
      out.push(cover(0, LAB.top), cover(LAB.bottom, -SHAFT_DEPTH));
      const w = HALF + t - LAB.half;
      for (const side of [-1, 1]) {
        out.push(part(box(w, LAB.top - LAB.bottom, t), PANEL, [side * (LAB.half + w / 2), (LAB.top + LAB.bottom) / 2, HALF + t / 2]));
      }
    }
    out.push(part(box(t, SHAFT_DEPTH, SHAFT_SIDE), PANEL, [s * (HALF + t / 2), -SHAFT_DEPTH / 2, 0]));
    for (const u of [-1, 1]) out.push(part(box(0.2, SHAFT_DEPTH, 0.2), RIB, [s * (HALF - 0.1), -SHAFT_DEPTH / 2, u * (HALF - 0.1)]));
  }
  for (let y = -RIB_GAP / 2; y > -SHAFT_DEPTH; y -= RIB_GAP) {
    for (const s of [-1, 1]) {
      if (s > 0 && y > LAB.bottom && y < LAB.top) {
        const w = HALF - LAB.half;
        for (const side of [-1, 1]) out.push(part(box(w, 0.12, 0.1), RIB, [side * (LAB.half + w / 2), y, HALF - 0.05]));
      } else out.push(part(box(SHAFT_SIDE, 0.12, 0.1), RIB, [0, y, s * (HALF - 0.05)]));
      out.push(part(box(0.1, 0.12, SHAFT_SIDE), RIB, [s * (HALF - 0.05), y, 0]));
    }
  }
  // Two guide rails for the car's barred ±x sides to run along (the car is at ±1.035, so they clear it): a blade and a
  // flange on each ±x wall at z = 0, from the floor to just under the ground, held out by a bracket every BRACKET_GAP m.
  for (const s of [-1, 1]) {
    out.push(part(box(0.06, RAIL_LEN, 0.1), IRON, [s * 1.11, RAIL_MID, 0]));
    out.push(part(box(0.04, RAIL_LEN, 0.2), IRON, [s * 1.16, RAIL_MID, 0]));
    for (let y = -BRACKET_GAP / 2; y > -SHAFT_DEPTH; y -= BRACKET_GAP) {
      out.push(part(box(BRACKET_LEN, 0.06, 0.08), RIB, [s * (RAIL_FLANGE + BRACKET_LEN / 2), y, 0])); // flange to wall face
    }
  }
  return out;
}

/** One caged lamp on the wall at ±z, in the lamps' own frame (y = the cage's floor): an iron cage round a bulb. */
function lampParts(side: -1 | 1, y: number): { cage: Part[]; bulb: Part[] } {
  const x = side === 1 ? -1.42 : 0, z = side * (HALF - 0.26), cage: Part[] = [];
  for (const s of [-1, 1]) {
    cage.push(part(box(0.3, 0.05, 0.3), IRON, [x, y + s * 0.19, z]));
    for (const sz of [-1, 1]) cage.push(part(box(0.03, 0.38, 0.03), IRON, [x + s * 0.135, y, z + sz * 0.135]));
  }
  return { cage, bulb: [part(new THREE.SphereGeometry(0.12, 12, 8), BULB, [x, y, z])] };
}

/** A flicker between 0 and 1 for a lamp (`seed` tells lamps apart) at `t` s: pure, so the same t always gives the same. */
export function flickerAt(t: number, seed: number): number {
  const a = Math.sin(t * 13.1 + seed * 7.7);
  const b = Math.sin(t * 5.3 + seed * 3.1) * Math.sin(t * 29 + seed * 1.9);
  const sag = Math.sin(t * 2.3 + seed * 1.7) > 0.96 ? 0.35 : 1; // now and then the lamp nearly goes out
  return Math.min(1, Math.max(0, (0.8 + 0.12 * a + 0.08 * b) * sag));
}

/**
 * The shaft: hidden by default. setLift(lift) (0 at the bottom, 1 at the ground, as CageView.storyPose) carries the two
 * lamps up the walls with the cage (to just under the ground), so the ribs slide past as it rises. setLamp(level) is how bright they burn, 0..1
 * (a scene multiplies it by flickerAt); the walls take their light from it, as nothing else lights the shaft.
 */
export function createShaft(): { group: THREE.Group; setLift(lift: number): void; setLamp(level: number): void; dispose(): void } {
  const group = new THREE.Group();
  group.name = 'shaft';
  group.visible = false;
  const wallMat = shaftWallMaterial(); // look C: the shaft's plate, held at build (gfx/unlit's holdWith); its lamp pool reads the shaftLamps group by that name (cutscene/shaftLook), which shaft.test pins
  const cageMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const bulbMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const walls = new THREE.Mesh(finishShaft(wallParts()), wallMat);
  walls.name = 'shaftWalls';
  const lamps = new THREE.Group();
  lamps.name = 'shaftLamps';
  const high = lampParts(-1, LAMP_HIGH), low = lampParts(1, LAMP_LOW);
  const cages = new THREE.Mesh(mergeParts([...high.cage, ...low.cage]), cageMat);
  cages.name = 'shaftLampCages';
  const bulbs = new THREE.Mesh(mergeParts([...high.bulb, ...low.bulb]), bulbMat);
  bulbs.name = 'shaftBulbs';
  lamps.add(cages, bulbs);
  group.add(walls, lamps);
  for (const m of [walls, cages, bulbs]) m.frustumCulled = false; // the shaft is one long box: its bounds say little

  const setLift = (lift: number): void => {
    const k = Math.min(1, Math.max(0, lift));
    lamps.position.y = -SHAFT_DEPTH + (SHAFT_DEPTH - LAMP_HIGH - LAMP_TOP_GAP) * k;
  };
  const setLamp = (level: number): void => {
    const l = Math.min(1, Math.max(0, level));
    const wall = WALL_UNLIT + (1 - WALL_UNLIT) * l;
    wallMat.color.setScalar(wall);
    bulbMat.color.setScalar(0.1 + 0.9 * l);
  };
  setLift(0);
  setLamp(1);

  const dispose = (): void => {
    for (const m of [walls, cages, bulbs]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  };
  return { group, setLift, setLamp, dispose };
}
