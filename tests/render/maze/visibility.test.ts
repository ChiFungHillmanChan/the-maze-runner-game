import { expect, test, vi } from 'vitest';
import { DirectionalLight, Group, InstancedMesh, Mesh, PerspectiveCamera, PointLight, Scene, Vector3 } from 'three';
import { CONFIG } from '../../../src/config';
import { N, EDGE_COUNT, MID, cellCenter, cellIdx, edgeBetween, edgeOfSide } from '../../../src/core/grid';
import { chunkOfCell } from '../../../src/render/chunks';
import type { MazeMeshes } from '../../../src/render/maze';
import { cachePlacement, MazeVisibility, PortalMask } from '../../../src/render/maze/visibility';

test('stationary roots reuse world matrices, explicit rises and moving children still draw in their new positions', () => {
  const scene = new Scene(), group = new Group(), wall = new Mesh(), door = new Mesh();
  scene.add(group);
  group.add(wall, door);
  wall.position.x = 3;
  for (const o of [scene, group, wall]) cachePlacement(o);
  const world = vi.spyOn(wall.matrixWorld, 'multiplyMatrices');
  scene.updateMatrixWorld();
  door.position.y = 4;
  scene.updateMatrixWorld();
  expect(world).toHaveBeenCalledTimes(1);
  expect(door.matrixWorld.elements[13]).toBe(4);
  wall.position.y = -12;
  wall.updateMatrix();
  scene.updateMatrixWorld();
  expect(wall.matrixWorld.elements[13]).toBe(-12);
  group.position.x = 8;
  group.updateMatrix();
  scene.updateMatrixWorld();
  expect(wall.matrixWorld.elements[12]).toBe(11);
});

function fixture() {
  const sun = new DirectionalLight(), fixed = new Uint8Array(EDGE_COUNT).fill(1);
  const maze = { fixed: [new Group()], boundary: [], ivy: [], grooves: [], shift: { meshes: [] },
    finished: { raised: false }, exitDoorway: { visible: false } } as unknown as MazeMeshes;
  const yard = new Group(), house = new Mesh(), light = new PointLight(), sign = new Mesh();
  sign.layers.set(3);
  yard.add(house, light, sign);
  const carving = new Mesh(), landmarks = new Group();
  carving.userData.mazeCell = cellIdx(MID + 1, MID);
  landmarks.add(carving);
  const view = new MazeVisibility(maze, fixed, sun, [landmarks]);
  view.trackYard(yard);
  const camera = new PerspectiveCamera(65, 1.7, 0.1, 150);
  const update = (walls = fixed, bypass = false) => view.update(camera.position, walls, bypass, camera);
  return { sun, fixed, maze, house, light, sign, carving, camera, update };
}

test('a landmark behind a solid wall in the same chunk still casts, then reappears through a cut', () => {
  const { camera, update, fixed, carving, sun } = fixture();
  camera.position.set(0, 2, 0);
  update();
  expect(carving.layers.test(camera.layers)).toBe(false);
  expect(carving.layers.test(sun.shadow.camera.layers)).toBe(true);
  const cut = fixed.slice();
  cut[edgeOfSide(cellIdx(MID, MID), 'E')] = 0;
  update(cut);
  expect(carving.layers.test(camera.layers)).toBe(true);
});

test('a turn at any gate changes yard visibility without waiting for a cell change or hiding lights and shadows', () => {
  for (const side of ['N', 'E', 'S', 'W'] as const) {
    const { update, fixed, camera, sun, house, light, sign } = fixture();
    const { YARD_MIN: lo, YARD_MAX: hi } = CONFIG;
    const inside = cellIdx(side === 'E' ? hi : side === 'W' ? lo : MID, side === 'N' ? lo : side === 'S' ? hi : MID);
    fixed[edgeOfSide(inside, side)] = 0;
    const { x, z } = cellCenter(inside);
    camera.position.set(x + Math.sign(x) * CONFIG.CELL, 2, z + Math.sign(z) * CONFIG.CELL);
    camera.lookAt(2 * x, 2, 2 * z);
    update();
    expect(house.layers.test(camera.layers)).toBe(false);
    expect(house.layers.test(sun.shadow.camera.layers)).toBe(true);
    expect(light.layers.test(camera.layers)).toBe(true);
    expect(sign.layers.isEnabled(3)).toBe(true);
    camera.lookAt(0, 1, 0);
    update();
    expect(house.layers.test(camera.layers)).toBe(true);
  }
});

test('a non-gate opening, a flat day, a story shot, and a view from above restore the yard', () => {
  const { camera, fixed, maze, update, house } = fixture();
  const { x, z } = cellCenter(cellIdx(MID + 3, CONFIG.YARD_MIN - 1));
  camera.position.set(x, 2, z);
  camera.lookAt(x, 2, 0);
  update();
  expect(house.layers.test(camera.layers)).toBe(false);
  const cut = fixed.slice();
  cut[edgeOfSide(cellIdx(MID + 3, CONFIG.YARD_MIN), 'N')] = 0;
  update(cut);
  expect(house.layers.test(camera.layers)).toBe(true);
  update();
  expect(house.layers.test(camera.layers)).toBe(false);
  update(fixed, true);
  expect(house.layers.test(camera.layers)).toBe(true);
  update();
  maze.fixed[0].position.y = -2;
  update();
  expect(house.layers.test(camera.layers)).toBe(true);
  maze.fixed[0].position.y = 0;
  update();
  expect(house.layers.test(camera.layers)).toBe(false);
  camera.position.y = CONFIG.WALL_H;
  update();
  expect(house.layers.test(camera.layers)).toBe(true);
});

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

test('only tagged recesses, vines and burrows share the wall mask and cache local placement', () => {
  const sun = new DirectionalLight(), walls = new Uint8Array(EDGE_COUNT).fill(1);
  const maze = { fixed: [new Group()], boundary: [], ivy: [], grooves: [], shift: { meshes: [] },
    finished: { raised: false }, exitDoorway: { visible: false } } as unknown as MazeMeshes;
  const props = new Group(), far = new InstancedMesh(undefined, undefined, 1);
  const near = new InstancedMesh(undefined, undefined, 1), other = new Group(), mid = Math.floor(N / 2);
  props.add(far, near, other);
  far.userData.mazeChunk = 0;
  far.visible = false;
  near.userData.mazeChunk = chunkOfCell(cellIdx(mid, mid));
  near.position.x = 2;
  other.layers.set(3);
  const view = new MazeVisibility(maze, walls, sun, [props]);
  const eye = new Vector3(0, 2, 0);
  view.update(eye, walls, false);
  expect(far.layers.isEnabled(0)).toBe(false);
  expect(sun.shadow.camera.layers.test(far.layers)).toBe(true);
  expect(near.layers.isEnabled(0)).toBe(true);
  expect(near.matrixAutoUpdate).toBe(false);
  props.position.x = 3;
  props.updateMatrixWorld();
  expect(near.matrixWorld.elements[12]).toBe(5);
  view.update(eye, walls, true);
  expect(far.layers.isEnabled(0)).toBe(true);
  expect(far.visible).toBe(false);
  expect(other.layers.isEnabled(3)).toBe(true);
  expect(other.matrixAutoUpdate).toBe(true);
});
