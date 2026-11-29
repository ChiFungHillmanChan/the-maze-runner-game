import * as THREE from 'three';
import { expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { edgeCells, edgeCenter } from '../../src/core/grid';
import { MapMemory } from '../../src/core/mapMemory';
import type { RunWalls } from '../../src/core/shiftWalls';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { liveBoxSource } from '../../src/game/collision';
import { NightFlow } from '../../src/game/nightFlow';
import type { PlayerState } from '../../src/game/player';
import { applyPoses, type MazeMeshes } from '../../src/render/maze';
import type { DebugOverlay } from '../../src/ui/debug';

// I3: the run's own wall state (the core door, opened for good; Phase 4 adds more) is a required argument of every
// wall query, never a default, so the type checker finds every caller that forgets it.

const W = createWorld(7);
const noon: TimePoint = { day: 1, phase: 'day', t: 100 };
const shut: RunWalls = { coreDoorOpen: false };
const open: RunWalls = { coreDoorOpen: true };

test('the type checker refuses every wall query that leaves out the run\'s walls', () => {
  // Compiled by `tsc -p tsconfig.test.json`, never run: each call is an error only because an argument is missing.
  const unrun = (m: MazeMeshes, debug: DebugOverlay, player: PlayerState): void => {
    // @ts-expect-error the run's walls are required
    wallsAt(W, noon);
    // @ts-expect-error the run's walls are required
    new MapMemory().wallsAsSeen(W, 0);
    // @ts-expect-error the run's walls are required
    new MapMemory().knownWalls(W, 0);
    // @ts-expect-error the core door's pose is required
    liveBoxSource(W, noon);
    // @ts-expect-error the core door's pose is required
    applyPoses(m, W, noon);
    // @ts-expect-error the run's walls are required
    new NightFlow(W, new THREE.Group(), new THREE.Group());
    // @ts-expect-error the run's walls are required
    debug.update(0, noon, player, 1, [], undefined);
  };
  expect(typeof unrun).toBe('function');
});

test('each wall query answers to the run: the core door shut, then open', () => {
  const door = W.base.sealed.door;
  expect(wallsAt(W, noon, shut)[door]).toBe(1);
  expect(wallsAt(W, noon, open)[door]).toBe(0);

  const m = new MapMemory();
  m.markSeen(edgeCells(door), 0);
  const drawn = (run: RunWalls) => m.knownWalls(W, 0, run).length;
  expect(drawn(open)).toBe(drawn(shut) - 1); // the door is the one wall between the two seen cells

  const dc = edgeCenter(door);
  const boxAtDoor = (pose: number) => liveBoxSource(W, noon, pose)(dc.x, dc.z)
    .some((b) => Math.abs((b.minX + b.maxX) / 2 - dc.x) < 0.01 && Math.abs((b.minZ + b.maxZ) / 2 - dc.z) < 0.01);
  expect(boxAtDoor(1)).toBe(true);
  expect(boxAtDoor(0)).toBe(false);
});

test('the Husks path through the core door once the run has opened it, read live from the run', () => {
  const run: RunWalls = { coreDoorOpen: false };
  const flow = new NightFlow(W, new THREE.Group(), new THREE.Group(), run);
  const door = W.base.sealed.door;
  const env = (flow as unknown as { env: { walls: Uint8Array } }).env;
  expect(env.walls[door]).toBe(1);
  run.coreDoorOpen = true;
  flow.sync({ day: 1, phase: 'night', t: 20 }); // tonight's Husks spawn, on the walls as the run has them now
  expect(env.walls[door]).toBe(0);
  flow.reset();
});
