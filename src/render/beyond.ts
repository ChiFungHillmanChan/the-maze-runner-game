import * as THREE from 'three';
import { CONFIG } from '../config';
import { N, SIDE_UNIT, cellCenter } from '../core/grid';
import type { ExitPlacement } from '../core/placements';
import { STAND } from '../story/exitStand';
import { DAWN_SKY_ORDER } from './gfx/skyDome';
import { DISPLAY_GAIN } from './gfx/unlit';
import { glowMaterial } from './props';
import { slopeMaterial } from './cutscene/slopeLook';
import { dawnLandscape } from './cutscene/dawnLandscape';
import { fbm, smooth } from './gfx/paint/noise';

// What lies beyond the exit door (spec §7 beat 15): a flat landing of grass (the stand's, story/exitStand), then a long
// slope falling away from it under an open dawn sky. It is drawn nowhere until the ending turns `group.visible` on.
// Built in a frame with its origin at the maze's edge on the door's line, +z running out and away from the maze and +x
// along the wall, then turned to the door's side.
// The slope and the sun lie outside the maze, so nothing of them can show through a wall or stand in a corridor. The sky
// is a whole dome round the door, a backdrop drawn first that never writes depth, so every wall and floor covers it.

/**
 * The slope: this wide across the wall, this long out from it, in this many quads each way (5 m by 3 1/3 m). It was
 * 160 m by 80 m, and its own edge showed from beside the maker's house (BG-4): the lattice is the same under the old
 * ground, with more of it on the three outer sides.
 */
const SLOPE_WIDTH = 240;
const SLOPE_LENGTH = 120;
const SLOPE_COLS = 48;
const SLOPE_ROWS = 36;
/** The ground as it was first laid: its grass keeps its patches (the scatter's columns) and its far tint (all of it by TINT_LENGTH). */
const FIRST_COLS = 32;
const TINT_LENGTH = 80;
/**
 * The dawn's haze takes the far ground (BG-4): none of it within HAZE_FROM m of the door, all of it from HAZE_FULL m,
 * short of every outer edge, so the slope has no edge to see. The colour is the sky's own at and under the horizon
 * (HAZE), mixed in by the slope's material (cutscene/slopeLook) from each vertex's share.
 */
export const HAZE_FROM = 40;
export const HAZE_FULL = 110;
/** How steeply it falls (m per m), the rolls laid over the fall (height and wavelengths, m), and how far past the landing they build up. */
const FALL = 0.1;
const ROLL_HEIGHT = 0.6;
const ROLL_Z = 11;
const ROLL_X = 20;
const ROLL_RAMP = 10;

const GRASS_LIGHT = 0xa8af50;
const GRASS_DARK = 0x436636;
const HAZE = 0xf2d6b8;
const SKY_HIGH = 0x426eaa;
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

/** The haze's share of the ground `z` m out from the door's line and `x` m along the wall: by how far it is from the door. */
export function slopeHaze(z: number, x: number): number {
  const t = Math.min(1, Math.max(0, (Math.hypot(x, z) - HAZE_FROM) / (HAZE_FULL - HAZE_FROM)));
  return t * t * (3 - 2 * t);
}

/**
 * Where the maze's two corners on the door's side stand, along the wall from the door, in the slope's own x: the grid's
 * outer edges. The door is cut near a corner (often within 80 m, sometimes in the corner cell itself).
 */
function mazeCorners(exit: ExitPlacement): readonly [number, number] {
  const edge = (N / 2) * CONFIG.CELL, c = cellCenter(exit.cell), [nx, nz] = SIDE_UNIT[exit.side];
  const along = c.x * nz - c.z * nx; // the door's own place along its wall (the slope's +x is the world's (nz, -nx))
  return [-edge - along, edge - along];
}

/**
 * The ground: a lattice over the slope, out from the door's line (z from 0), and, past a corner of the maze within its
 * width, on back beside the maze for SLOPE_LENGTH m as well, level with the floor (BG-4): past the corner there is no
 * wall on the door's line, and the ground ended there in a straight edge against the sky. A column stands on each such
 * corner's line, so the ground beside the maze starts at the grid's edge, as the slope does on the door's side, and
 * the two meet edge to edge. Nothing of it is inside the maze.
 */
function slopeGeometry(exit: ExitPlacement): THREE.BufferGeometry {
  const [lo, hi] = mazeCorners(exit), half = SLOPE_WIDTH / 2, dx = SLOPE_WIDTH / SLOPE_COLS, dz = SLOPE_LENGTH / SLOPE_ROWS;
  const xs = Array.from({ length: SLOPE_COLS + 1 }, (_, i) => (i / SLOPE_COLS - 0.5) * SLOPE_WIDTH);
  const near = [lo, hi].filter((x) => Math.abs(x) < half - 1e-6);
  for (const x of near) if (!xs.some((v) => Math.abs(v - x) < 1e-6)) xs.push(x);
  xs.sort((p, q) => p - q);
  const backRows = near.length ? SLOPE_ROWS : 0;
  const pos: number[] = [];
  const col: number[] = [];
  const haze: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color();
  const made = new Map<number, number>();
  /** The vertex at column `i`, row `j` (rows under 0 lie back beside the maze), made the first time a quad asks for it. */
  const vertex = (i: number, j: number): number => {
    const key = (j + backRows) * xs.length + i;
    let v = made.get(key);
    if (v === undefined) {
      const x = xs[i], z = j * dz;
      v = pos.length / 3;
      made.set(key, v);
      pos.push(x, slopeHeight(z, x), z + CONFIG.CELL / 2); // flush with the floor over the landing, then falling
      // The grass's patches by its place in the first lattice (160 m wide), so the ground first laid keeps them.
      c.set(GRASS_DARK).lerp(grassLight, scatter((x + (FIRST_COLS * dx) / 2) / dx, j)).lerp(hazeColor, Math.min(1, Math.max(0, z) / TINT_LENGTH) ** 2 * 0.8);
      col.push(c.r, c.g, c.b);
      haze.push(slopeHaze(z, x));
    }
    return v;
  };
  for (let j = -backRows; j < SLOPE_ROWS; j++) {
    for (let i = 0; i + 1 < xs.length; i++) {
      if (j < 0 && !(xs[i + 1] <= lo + 1e-6 || xs[i] >= hi - 1e-6)) continue; // the maze stands here
      const a = vertex(i, j), b = vertex(i + 1, j), d = vertex(i, j + 1), e = vertex(i + 1, j + 1);
      idx.push(a, d, b, b, d, e); // facing up: counter-clockwise seen from above
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aHaze', new THREE.Float32BufferAttribute(haze, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Light fades from the sun's apricot halo to blue. The high cirrus wraps around on the sphere's longitude. */
function skyGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(SKY_RADIUS, 160, 60, 0, Math.PI * 2, 0, Math.PI / 2 + SKY_BELOW);
  const p = geo.getAttribute('position');
  const col = new Float32Array(p.count * 3);
  const high = new THREE.Color(SKY_HIGH), blush = new THREE.Color(0xffaa8c);
  const cloud = new THREE.Color(0xffecd0), gold = new THREE.Color(0xffcf85);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / SKY_RADIUS;
    c.copy(hazeColor);
    if (y > 0) {
      const a = Math.atan2(p.getX(i), p.getZ(i));
      const sun = Math.cos(a - Math.atan2(SUN_AT[0], SUN_AT[2]));
      c.lerp(blush, smooth(0, 0.16, y) * 0.76).lerp(high, smooth(0.08, 0.62, y) ** 0.6);
      c.lerp(gold, Math.max(0, sun) ** 6 * smooth(0, 0.09, y) * (1 - smooth(0.11, 0.44, y)));
      const wisps = fbm(a / (Math.PI * 2), y + 0.04 * Math.sin(a * 3), 13, 14, 3, 17);
      c.lerp(cloud, smooth(0.49, 0.75, wisps) * 0.72 * smooth(0.11, 0.23, y) * (1 - smooth(0.46, 0.83, y)));
    }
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
  const slope = new THREE.Mesh(slopeGeometry(exit), slopeMaterial(HAZE)); // look C: short grass (the meadow), projected from above, ending in the sky's haze
  slope.name = 'slope';
  slope.receiveShadow = true;

  const sky = new THREE.Mesh(skyGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.name = 'dawnSky';
  sky.renderOrder = DAWN_SKY_ORDER; // after the game's sky dome, which draws after the opaque world
  sky.frustumCulled = false;

  const sunMat = glowMaterial(SUN_COLOR, 0.9);
  sunMat.fog = false;
  sunMat.defines = { [DISPLAY_GAIN]: SUN_CORE_GAIN.toFixed(3) }; // once, at build (SUN_CORE_GAIN)
  const sun = new THREE.Mesh(new THREE.PlaneGeometry(SUN_SIZE, SUN_SIZE).rotateY(Math.PI), sunMat);
  sun.name = 'dawnSun';
  sun.position.set(SUN_AT[0], SUN_AT[1], SUN_AT[2] + CONFIG.CELL / 2);

  const group = new THREE.Group();
  group.name = 'beyond';
  const landscape = dawnLandscape(slopeHeight, Math.atan2(SUN_AT[0], SUN_AT[2]));
  landscape.position.z = CONFIG.CELL / 2;
  group.add(sky, slope, sun, landscape);
  const c = cellCenter(exit.cell);
  const [nx, nz] = SIDE_UNIT[exit.side];
  group.position.set(c.x, 0, c.z);
  group.rotation.y = Math.atan2(nx, nz); // local +z runs out through the door
  group.visible = false;

  return {
    group,
    dispose: () => {
      for (const m of [slope, sky, sun, landscape]) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
    },
  };
}
