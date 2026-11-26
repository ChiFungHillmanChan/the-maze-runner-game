import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_PROPS, BASE_SOLIDS, BASE_WALL_FACE, footprint, type BaseBox } from '../../src/core/baseLayout';
import { MID, WALL_FACE, cellCenter, cellIdx, worldToCell } from '../../src/core/grid';
import { isYard } from '../../src/core/sectors';
import { PLACE_SLOTS, placeSpot, type PlaceId, type Spot } from '../../src/people/places';
import { CHART_BOARD, COURSE } from '../../src/people/runnerPlaces';

// The runner test's course and the Chart House board's spot (spec §7 beat 5, §8). Everything is built from CONFIG, the
// grid and the base layout; nothing here names a cell or a base metre.

const T = CONFIG.RUNNER_TEST, R = CONFIG.PLAYER.radius;
/** The board's spot keeps at least this far from where anyone stands, so a crowd never blocks it. */
const BOARD_ROOM = 2.5;

/** Metres from (x, z) to the box (0 inside it). */
const gapTo = (x: number, z: number, b: BaseBox) =>
  Math.hypot(x - Math.min(Math.max(x, b.minX), b.maxX), z - Math.min(Math.max(z, b.minZ), b.maxZ));
/** A unit step the way a spot faces: forward is (sin yaw, -cos yaw). */
const ahead = (s: Spot) => ({ x: Math.sin(s.yaw), z: -Math.cos(s.yaw) });
const chartHouse = BASE_PROPS.find((p) => p.kind === 'chartHouse')!;

describe('the runner test course', () => {
  test('BASE_WALL_FACE is the inner face of the Yard walls', () => {
    const south = cellCenter(cellIdx(MID, CONFIG.YARD_MAX)).z + WALL_FACE;
    const west = cellCenter(cellIdx(CONFIG.YARD_MIN, MID)).x - WALL_FACE;
    const east = cellCenter(cellIdx(CONFIG.YARD_MAX, MID)).x + WALL_FACE;
    expect(BASE_WALL_FACE).toBeCloseTo(south, 9);
    expect(-BASE_WALL_FACE).toBeCloseTo(west, 9);
    expect(BASE_WALL_FACE).toBeCloseTo(east, 9);
  });

  test('it runs east along the south wall, from the start line past each pair of posts to the east wall', () => {
    expect(COURSE.line).toBeCloseTo(BASE_WALL_FACE - T.fromWall, 9); // south is +z
    expect(COURSE.startX).toBeCloseTo(-BASE_WALL_FACE + T.startIn, 9);
    expect(COURSE.flags).toEqual(T.flags);
    expect(COURSE.wallX).toBeCloseTo(BASE_WALL_FACE - R, 9);
    for (const [i, x] of COURSE.flags.entries()) {
      expect(x).toBeGreaterThan(i === 0 ? COURSE.startX : COURSE.flags[i - 1]);
      expect(x).toBeLessThan(COURSE.wallX);
    }
  });

  test('the post stands 2 m west of the start and 3 m north of the line, facing east along the course', () => {
    expect(COURSE.post.x).toBeCloseTo(COURSE.startX - 2, 9);
    expect(COURSE.post.z).toBeCloseTo(COURSE.line - 3, 9);
    expect(ahead(COURSE.post).x).toBeCloseTo(1, 9);
    expect(ahead(COURSE.post).z).toBeCloseTo(0, 9);
  });

  test('the course runs clear: no solid or tree within halfWidth plus a radius of the line, start to east wall', () => {
    const half = T.halfWidth + R;
    const lane: BaseBox = { minX: COURSE.startX, maxX: BASE_WALL_FACE, minZ: COURSE.line - half, maxZ: COURSE.line + half };
    const crossing = (b: BaseBox) => b.minX < lane.maxX && lane.minX < b.maxX && b.minZ < lane.maxZ && lane.minZ < b.maxZ;
    expect(BASE_SOLIDS.length).toBeGreaterThan(BASE_PROPS.length); // the trees are in it
    expect(BASE_SOLIDS.filter(crossing)).toEqual([]);
  });

  test('no pair of posts stands in the south gate\'s mouth (ruling P3-X14)', () => {
    // The gate is the middle cell of the Yard's south row; its mouth is that cell's width, and a post keeps a body clear.
    const gateX = cellCenter(cellIdx(MID, CONFIG.YARD_MAX)).x;
    for (const x of COURSE.flags) expect(Math.abs(x - gateX), `pair at ${x}`).toBeGreaterThanOrEqual(CONFIG.CELL / 2 + 2 * R);
  });

  test('the post and the board\'s spot stand clear of the solids, inside the Yard', () => {
    for (const s of [COURSE.post, CHART_BOARD]) {
      expect(isYard(worldToCell(s.x, s.z))).toBe(true);
      expect(Math.max(Math.abs(s.x), Math.abs(s.z))).toBeLessThanOrEqual(BASE_WALL_FACE - R);
      for (const b of BASE_SOLIDS) expect(gapTo(s.x, s.z, b)).toBeGreaterThanOrEqual(R);
    }
  });
});

describe('the Chart House board', () => {
  test('its spot is 0.6 m out from the middle of the east face, facing the house', () => {
    const house = footprint(chartHouse);
    expect(CHART_BOARD.x).toBeCloseTo(house.maxX + 0.6, 9);
    expect(CHART_BOARD.z).toBeCloseTo((house.minZ + house.maxZ) / 2, 9);
    expect(CHART_BOARD.yaw).toBeCloseTo(-Math.PI / 2, 9);
    const f = ahead(CHART_BOARD);
    expect(gapTo(CHART_BOARD.x + f.x, CHART_BOARD.z + f.z, house)).toBe(0); // one step ahead is the house
  });

  test('the Chart House board\'s spot stands 2.5 m or more from every place spot', () => {
    let checked = 0;
    for (const [place, n] of Object.entries(PLACE_SLOTS) as [PlaceId, number][]) {
      for (let slot = 0; slot < n; slot++) {
        const s = placeSpot(place, slot);
        expect(Math.hypot(s.x - CHART_BOARD.x, s.z - CHART_BOARD.z), `${place} ${slot}`).toBeGreaterThanOrEqual(BOARD_ROOM);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(50);
  });
});
