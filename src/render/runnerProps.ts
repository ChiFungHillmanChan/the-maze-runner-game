import * as THREE from 'three';
import { CONFIG } from '../config';
import { BASE_PROPS, BASE_WALL_FACE, toWorld } from '../core/baseLayout';
import { COURSE } from '../people/runnerPlaces';
import { propYaw } from './base';
import { part, partsMaterial, partsMesh, type Part } from './props';

// The runner test's course and the Chart House board (spec §7 beat 5, §8), drawn where people/runnerPlaces lays them
// out: the start post, a chalked start line, a pair of posts either side of the line at each flag, a pale band on the
// east wall where the line meets it, and the board on the Chart House's east face behind CHART_BOARD (where the house
// itself has no window; its front keeps its own map board). One merged mesh, one draw, and none of it is solid: the
// collision never hears of it.

const T = CONFIG.RUNNER_TEST;

const TIMBER_DARK = 0x4e3826;
const PALE = 0xe4ddc8;
const CLOTH = 0xc0472f;
const PARCHMENT = 0xd8c9a0;
const INK = 0x3a3026;

/** A course post: POST_W square and POST_H tall, with a cloth CLOTH_H deep tied round it under its top. */
const POST_W = 0.12;
const POST_H = 1.5;
const CLOTH_H = 0.3;
/** The start post stands START_H tall, a SIGN_W × SIGN_H plank across its head. */
const START_H = 1.9;
const SIGN_W = 0.7;
const SIGN_H = 0.32;
/** The start line: LINE_W wide, LINE_H high, halfWidth either side of the course's line (the yard's mask keeps grass off it). */
export const LINE_W = 0.15;
const LINE_H = 0.02;
/** The band on the east wall: BAND_LO to BAND_HI up it, BAND_OUT proud of its face and sunk BAND_IN into it. */
const BAND_LO = 0.9;
const BAND_HI = 1.6;
const BAND_OUT = 0.04;
const BAND_IN = 0.01;
/** The board: a frame BOARD_W across the face and BOARD_H tall, centred BOARD_Y up, with the sheet inside it. */
const BOARD_W = 1.7;
const BOARD_H = 1.2;
const BOARD_Y = 1.75;
const FRAME_PROUD = 0.06;
const SHEET_PROUD = 0.09;
const SHEET_INSET = 0.1;
/** The rota ruled on the sheet: a heading and a row for each zone, and the column of letters down its left. */
const ROWS = 6;
const RULE = 0.025;

const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);

/** A post standing at (x, z), `h` tall, with a cloth round it under its top. */
function post(parts: Part[], x: number, z: number, h: number): void {
  parts.push(part(box(POST_W, h, POST_W), TIMBER_DARK, [x, h / 2, z]));
  parts.push(part(box(POST_W + 0.03, CLOTH_H, POST_W + 0.03), CLOTH, [x, h - CLOTH_H / 2 - 0.08, z]));
}

/**
 * The board's parts, built in the Chart House's frame (x along its front, +z out of it) on its right end, the east face
 * CHART_BOARD stands out from (people/runnerPlaces), and turned into place as render/base turns the house.
 */
function board(parts: Part[]): void {
  const house = BASE_PROPS.find((p) => p.kind === 'chartHouse')!;
  const yaw = propYaw(house), face = house.w / 2;
  /** A slab `w` across the east face and `h` tall, centred `u` along it toward the front and `y` up, `proud` out of it. */
  const slab = (u: number, y: number, w: number, h: number, proud: number, color: number): void => {
    const at = toWorld(house, face + proud / 2, u);
    parts.push(part(box(proud, h, w), color, [at.x, y, at.z], [0, yaw, 0]));
  };
  slab(0, BOARD_Y, BOARD_W, BOARD_H, FRAME_PROUD, TIMBER_DARK);
  const sw = BOARD_W - 2 * SHEET_INSET, sh = BOARD_H - 2 * SHEET_INSET;
  slab(0, BOARD_Y, sw, sh, SHEET_PROUD, PARCHMENT);
  const top = BOARD_Y + sh / 2, row = sh / (ROWS + 1);
  for (let i = 1; i <= ROWS; i++) slab(0, top - i * row, sw - 0.1, RULE, SHEET_PROUD + 0.01, INK);
  // Seen from outside the east end, the house's front (+z in its frame) is on the left.
  slab(sw / 2 - 0.25, BOARD_Y - row / 2, RULE, sh - row - 0.05, SHEET_PROUD + 0.01, INK);
}

/** The course's posts, its start line and the band at the finish, and the Chart House board: one mesh, one draw. */
export function runnerProps(): THREE.Mesh {
  const parts: Part[] = [];
  const { line, startX, flags } = COURSE;
  post(parts, COURSE.post.x, COURSE.post.z, START_H);
  // The plank stands across the course, its faces looking along it.
  parts.push(part(box(SIGN_W, SIGN_H, 0.05), PALE, [COURSE.post.x, START_H + SIGN_H / 2, COURSE.post.z], [0, Math.PI / 2, 0]));
  parts.push(part(box(LINE_W, LINE_H, 2 * T.halfWidth), PALE, [startX, LINE_H / 2, line]));
  for (const x of flags) for (const side of [-1, 1]) post(parts, x, line + side * T.halfWidth, POST_H);
  const band = BAND_OUT + BAND_IN, bandX = BASE_WALL_FACE + BAND_IN - band / 2;
  parts.push(part(box(band, BAND_HI - BAND_LO, 2 * T.halfWidth), PALE, [bandX, (BAND_LO + BAND_HI) / 2, line]));
  board(parts);
  const mesh = partsMesh('runnerProps', parts, partsMaterial());
  mesh.castShadow = false; // flat things on walls and the ground, and thin posts: their shadows are not worth a draw
  return mesh;
}
