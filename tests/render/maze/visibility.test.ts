import { expect, test } from 'vitest';
import { DirectionalLight, InstancedMesh, Vector3 } from 'three';
import { N, EDGE_COUNT, cellIdx, edgeBetween } from '../../../src/core/grid';
import { chunkOfCell } from '../../../src/render/chunks';
import type { MazeMeshes } from '../../../src/render/maze';
import { MazeVisibility, PortalMask } from '../../../src/render/maze/visibility';

test('a cut in a wall reopens the view in all four quadrants even with moving obstacles', () => {
  const mask = new PortalMask();
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
    const origin = cellIdx(77, 77), fixed = new Uint8Array(EDGE_COUNT).fill(1);
    const far = origin + 40 * dx + 32 * dz * N;
    let c = origin;
    for (let i = 0; i < 72; i++) {
      const next = c + (i < 40 ? dx : dz * N);
      if (i !== 4) fixed[edgeBetween(c, next)] = 0;
      c = next;
    }
    const live = new Uint8Array(EDGE_COUNT).fill(1);
    mask.build(origin, fixed, live);
    expect(mask.chunks[chunkOfCell(far)]).toBe(0);
    live[edgeBetween(origin + 4 * dx, origin + 5 * dx)] = 0;
    mask.build(origin, fixed, live);
    expect(mask.chunks[chunkOfCell(far)]).toBe(1);
  }
});

test('culled chunks still cast sun shadows and come back for overhead and story views', () => {
  const sun = new DirectionalLight(), walls = new Uint8Array(EDGE_COUNT).fill(1);
  const wall = new InstancedMesh(undefined, undefined, 1);
  wall.userData.mazeChunk = 0;
  const maze = { fixed: [wall], boundary: [], ivy: [], grooves: [], shift: { meshes: [] },
    finished: { raised: false }, exitDoorway: { visible: false } } as unknown as MazeMeshes;
  const view = new MazeVisibility(maze, walls, sun);
  const eye = new Vector3(0, 2, 0);
  view.update(eye, walls, false);
  expect(wall.layers.isEnabled(0)).toBe(false);
  expect(sun.shadow.camera.layers.test(wall.layers)).toBe(true);
  view.update(eye, walls, true);
  expect(wall.layers.isEnabled(0)).toBe(true);
  view.update(eye, walls, false);
  view.update(eye.setY(31), walls, false);
  expect(wall.layers.isEnabled(0)).toBe(true);
});
