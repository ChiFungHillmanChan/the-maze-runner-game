import { expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { edgeCenter } from '../../../src/core/grid';
import { createWorld } from '../../../src/core/world';
import { applyPoses, brokenLift, buildMazeMeshes } from '../../../src/render/maze';
import { makeTextures } from '../../../src/render/textures';

const world = createWorld(7);
const maze = buildMazeMeshes(world, makeTextures());
const night = (t: number, broken = false) => applyPoses(maze, world, { day: 1, phase: 'night', t }, 1, false, broken);
const dusk = (t: number) => applyPoses(maze, world, { day: 1, phase: 'dusk', t }, 1);

test('only the next wave rattles in the last 1.2 s, at the current rest, even across dusk', () => {
  for (const [i, at] of CONFIG.WAVE_TIMES.entries()) {
    const before = (s: number) => at === 0 ? dusk(CONFIG.DUSK - s) : night(at - s);
    before(1.21);
    expect(maze.warnings).toHaveLength(0);
    before(1.19);
    const atRisk = world.shiftWalls.filter(w => world.states[i][w.id] !== world.states[i + 1][w.id]);
    expect(maze.warnings.map(p => p.id)).toEqual(atRisk.map(w => w.id));
    for (const p of maze.warnings) {
      expect(maze.moving).not.toContain(p);
      expect(p).toMatchObject(edgeCenter(world.shiftWalls[p.id].edges[world.states[i][p.id]]));
    }
    night(at);
    expect(maze.warnings).toHaveLength(0);
    night(at + 0.5);
    expect(maze.moving.filter(p => p.id < world.shiftWalls.length).map(p => p.id)).toEqual(atRisk.map(w => w.id));
  }
  night(CONFIG.WAVE_TIMES[1] - 0.5, true);
  expect(maze.warnings).toHaveLength(0);
});

test('an idle frame skips even reading the sliders, and a mid-wave frame visits only changing walls', () => {
  const real = maze.pieces.shift;
  let visits = 0;
  maze.pieces.shift = new Proxy(real, {
    get(list, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) visits++;
      return Reflect.get(list, key, receiver);
    },
  });
  try {
    night(30);
    visits = 0;
    night(31);
    expect(visits).toBe(0);
    const at = CONFIG.WAVE_TIMES[1];
    night(at + 1);
    visits = 0;
    night(at + 2);
    const changing = world.shiftWalls.filter(w => world.states[1][w.id] !== world.states[2][w.id]);
    expect(visits).toBeLessThanOrEqual(changing.length);
    expect(changing.length).toBeGreaterThan(0);
  } finally {
    maze.pieces.shift = real;
  }
});

test('fast-forward, broken builds and rewind resync even if the intervening rest was skipped', () => {
  night(3);
  night(CONFIG.WAVE_TIMES[2] + 1);
  night(CONFIG.WAVE_TIMES[2] + CONFIG.SHIFT_DURATION);
  for (const w of world.shiftWalls) expect(maze.pieces.shift[w.id]).toMatchObject(edgeCenter(w.edges[world.states[3][w.id]]));
  night(40, true);
  expect(maze.pieces.shift[1].y).toBe(brokenLift(1));
  night(40);
  for (const w of world.shiftWalls) expect(maze.pieces.shift[w.id]).toMatchObject({ ...edgeCenter(w.edges[world.states[1][w.id]]), y: 0 });
  dusk(30);
  for (const w of world.shiftWalls) expect(maze.pieces.shift[w.id]).toMatchObject(edgeCenter(w.edges[0]));
});
