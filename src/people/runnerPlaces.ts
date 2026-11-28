import { CONFIG } from '../config';
import { BASE_PROPS, BASE_WALL_FACE, toWorld } from '../core/baseLayout';
import type { Spot } from './places';

// Where the runner test is run (spec §7 beat 5) and where the Chart House board is read (§8), in world metres from the
// base centre; north is -z. They follow from the layout and CONFIG.RUNNER_TEST, so they are the same in every world.

/** The start post stands this far west of the start line... */
const POST_WEST = 2;
/** ...and this far north of the course's line. */
const POST_NORTH = 3;
/** The board's spot stands this far out from the middle of the Chart House's east face. */
const BOARD_OUT = 0.6;

const T = CONFIG.RUNNER_TEST;
const line = BASE_WALL_FACE - T.fromWall;
const startX = -BASE_WALL_FACE + T.startIn;

/**
 * The course, east along the south wall: the line it runs along (z), the start line (x, `startIn` in from the west wall),
 * the x of each pair of posts, the x at which a player's circle meets the east wall, and the post where it is offered,
 * facing east along it.
 */
export const COURSE: {
  readonly line: number;
  readonly startX: number;
  readonly flags: readonly number[];
  readonly wallX: number;
  readonly post: Readonly<Spot>;
} = {
  line,
  startX,
  flags: T.flags,
  wallX: BASE_WALL_FACE - CONFIG.PLAYER.radius,
  post: { x: startX - POST_WEST, z: line - POST_NORTH, yaw: Math.PI / 2 },
};
/** The start line's width across the course, in metres: drawn by render/runnerProps, kept bare by the grass mask. */
export const COURSE_LINE_W = 0.15;

const chartHouse = BASE_PROPS.find((p) => p.kind === 'chartHouse')!;
const eastFace = toWorld(chartHouse, chartHouse.w / 2, 0);
const boardAt = toWorld(chartHouse, chartHouse.w / 2 + BOARD_OUT, 0);

/** Where the Chart House board is read: BOARD_OUT m out from the middle of the house's east face, facing it. */
export const CHART_BOARD: Readonly<Spot> = {
  ...boardAt,
  yaw: Math.atan2(eastFace.x - boardAt.x, -(eastFace.z - boardAt.z)),
};
