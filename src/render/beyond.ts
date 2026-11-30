import * as THREE from 'three';
import { CONFIG } from '../config';
import { SIDE_UNIT, cellCenter } from '../core/grid';
import type { ExitPlacement } from '../core/placements';
import { STAND } from '../story/exitStand';
import { DISPLAY_GAIN } from './gfx/unlit';
import { glowMaterial } from './props';
import { slopeMaterial } from './cutscene/slopeLook';

// What lies beyond the exit door (spec §7 beat 15): a flat landing of grass (the stand's, story/exitStand), then a long
// slope falling away from it under an open dawn sky. It is drawn nowhere until the ending turns `group.visible` on.
// Built in a frame with its origin at the maze's edge on the door's line, +z running out and away from the maze and +x
// along the wall, then turned to the door's side.
// The slope and the sun lie outside the maze, so nothing of them can show through a wall or stand in a corridor. The sky
// is a whole dome round the door, a backdrop drawn first that never writes depth, so every wall and floor covers it.

/** The slope: this wide across the wall, this long out from it, in this many quads each way. */
const SLOPE_WIDTH = 160;
const SLOPE_LENGTH = 80;
const SLOPE_COLS = 32;
const SLOPE_ROWS = 24;
/** How steeply it falls (m per m), the rolls laid over the fall (height and wavelengths, m), and how far past the landing they build up. */
const FALL = 0.1;
const ROLL_HEIGHT = 0.6;
const ROLL_Z = 11;
const ROLL_X = 20;
const ROLL_RAMP = 10;

const GRASS_LIGHT = 0x7fa24e;
const GRASS_DARK = 0x4f7a3a;
const HAZE = 0xf2d6b8;
const SKY_HIGH = 0x7fa8dc;
const SUN_COLOR = 0xffe2a8;

/**
 * The sky is a whole dome this far out round the door, reaching a little below the horizon so the slope's far end never
 * shows a gap. A half dome on the door's side ended on the wall's line, so an eye out beside the door, looking along the
 * wall, saw the scene's own sky past the wall's far end (or past a maze corner near the door).
 */
const SKY_RADIUS = 100;
const SKY_BELOW = 0.45;
/** The sun's disc: size, and where it hangs low over the horizon. */
const SUN_SIZE = 55;
const SUN_AT = [-22, 12, SKY_RADIUS * 0.9] as const;

/**
 * The sun's gain on the scene target (Task 3b, R9-4). There, on Medium and up, the sun's light is added to the sky in
 * linear light and tone-mapped with it, so it read as a soft warm glow with no core; on the canvas (Low) it is added to
 * the sky's display colour and its centre clips white. Calibrated in the browser on the ending's frame, Medium and High,
 * with the grade and the bloom on: the smallest gain tried at which the sun's centre clips white in every channel with
 * a step to spare, its halo's edge then past the brightness asked of it. Its own bloom lies on the grass below it as a
 * low sun's glare. DisplayHold carries it (gfx/unlit, DISPLAY_GAIN): set once, at build, as a define, so the sun's
 * program is keyed by it and compiled with it; changing it later would recompile in play. Low never sees it.
 */
export const SUN_CORE_GAIN = 4.5;

const hazeColor = new THREE.Color(HAZE);
const grassLight = new THREE.Color(GRASS_LIGHT);

/** A repeatable 0..1 scatter from a grid position, for the patchiness of the grass. */
const scatter = (i: number, j: number): number => {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * The slope's height `z` m out from the door's line and `x` m along the wall: flat for the landing (STAND.landing), where
 * the stand's Husks and walkers all stand on the floor's level, then falling, with soft rolls that grow in past its edge.
 */
export function slopeHeight(z: number, x: number): number {
  const d = z - STAND.landing;
  if (d <= 0) return 0;
  return -d * FALL + ROLL_HEIGHT * Math.min(1, d / ROLL_RAMP) * Math.sin((d / ROLL_Z) * 2 + x / ROLL_X);
}

function slopeGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color();
  for (let j = 0; j <= SLOPE_ROWS; j++) {
    const z = (j / SLOPE_ROWS) * SLOPE_LENGTH;
    for (let i = 0; i <= SLOPE_COLS; i++) {
      const x = (i / SLOPE_COLS - 0.5) * SLOPE_WIDTH;
      pos.push(x, slopeHeight(z, x), z + CONFIG.CELL / 2); // flush with the floor over the landing, then falling
      c.set(GRASS_DARK).lerp(grassLight, scatter(i, j)).lerp(hazeColor, (z / SLOPE_LENGTH) ** 2 * 0.8);
      col.push(c.r, c.g, c.b);
    }
  }
  const row = SLOPE_COLS + 1;
  for (let j = 0; j < SLOPE_ROWS; j++) {
    for (let i = 0; i < SLOPE_COLS; i++) {
      const a = j * row + i;
      idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1); // facing up: counter-clockwise seen from above
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** The whole dome round the door, blue overhead and pale gold at and below the horizon. */
function skyGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(SKY_RADIUS, 64, 16, 0, Math.PI * 2, 0, Math.PI / 2 + SKY_BELOW);
  const p = geo.getAttribute('position');
  const col = new Float32Array(p.count * 3);
  const high = new THREE.Color(SKY_HIGH);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    c.copy(hazeColor).lerp(high, Math.min(1, Math.max(0, p.getY(i) / SKY_RADIUS)) ** 0.6);
    c.toArray(col, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo.translate(0, 0, CONFIG.CELL / 2);
}

/**
 * The grass slope and dawn sky outside `exit`'s door, hidden until the ending. `dispose` frees its geometry and
 * materials (the soft glow texture is shared by every glow, and stays).
 */
export function createBeyond(exit: ExitPlacement): { group: THREE.Group; dispose: () => void } {
  const slope = new THREE.Mesh(slopeGeometry(), slopeMaterial()); // look C: short grass (the meadow), projected from above
  slope.name = 'slope';
  slope.receiveShadow = true;

  const sky = new THREE.Mesh(skyGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.name = 'dawnSky';
  sky.renderOrder = -1;
  sky.frustumCulled = false;

  const sunMat = glowMaterial(SUN_COLOR, 0.9);
  sunMat.fog = false;
  sunMat.defines = { [DISPLAY_GAIN]: SUN_CORE_GAIN.toFixed(3) }; // once, at build (SUN_CORE_GAIN)
  const sun = new THREE.Mesh(new THREE.PlaneGeometry(SUN_SIZE, SUN_SIZE).rotateY(Math.PI), sunMat);
  sun.name = 'dawnSun';
  sun.position.set(SUN_AT[0], SUN_AT[1], SUN_AT[2] + CONFIG.CELL / 2);

  const group = new THREE.Group();
  group.name = 'beyond';
  group.add(sky, slope, sun);
  const c = cellCenter(exit.cell);
  const [nx, nz] = SIDE_UNIT[exit.side];
  group.position.set(c.x, 0, c.z);
  group.rotation.y = Math.atan2(nx, nz); // local +z runs out through the door
  group.visible = false;

  return {
    group,
    dispose: () => {
      for (const m of [slope, sky, sun]) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
    },
  };
}
