import * as THREE from 'three';
import { expect, test } from 'vitest';
import trees, { FELLED } from '../../src/dev/exhibits/trees';
import treesCards from '../../src/dev/exhibits/trees-cards';
import treesStump from '../../src/dev/exhibits/trees-stump';
import treesTrunk from '../../src/dev/exhibits/trees-trunk';
import { LOOK_DEVICE } from '../../src/dev/look';
import { TREES } from '../../src/core/baseLayout';
import { FELL_ORDER } from '../../src/people/duties';
import { treeKind, type Forest } from '../../src/render/base/trees';
import { presetValues } from '../../src/render/gfx/settings';

// The look page's tree exhibits, built in Node (no bank: the sets are their stand-ins).

const values = presetValues('high', LOOK_DEVICE);
const flat = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[2] - b[2]);

test('the forest from the yard\'s middle, 1.7 m up, looking north-west, the first six of FELL_ORDER felled', () => {
  expect(trees.name).toBe('trees');
  expect(trees.eye).toEqual([0, 1.7, 0]);
  const [x, , z] = trees.target;
  expect(x).toBeLessThan(0);
  expect(z).toBeLessThan(0);
  expect(Math.abs(Math.abs(x) - Math.abs(z))).toBeLessThan(1e-9);
  expect(FELLED).toBe(6);
  const root = trees.build({ values }) as Forest;
  expect(root.felled).toBe(6);
  expect((root.getObjectByName('trees:stumps') as THREE.InstancedMesh).count).toBe(6);
});

test('the close-ups: a standing broadleaf\'s cards and its trunk a few metres off, and a stump from beside it', () => {
  const standing = TREES.filter((_, i) => !FELL_ORDER.slice(0, FELLED).includes(i) && treeKind(i) === 'broadleaf');
  const near = (p: readonly number[], d: number) => standing.some((t) => Math.hypot(t.x - p[0], t.z - p[2]) < d);
  expect(near(treesCards.target, 0.01)).toBe(true); // it looks at a standing broadleaf's crown
  expect(treesCards.target[1]).toBeGreaterThan(4);
  expect(flat(treesCards.eye, treesCards.target)).toBeLessThan(10);
  const felled = FELL_ORDER.slice(0, FELLED).map((i) => TREES[i]);
  expect(felled.some((t) => Math.hypot(t.x - treesStump.target[0], t.z - treesStump.target[2]) < 0.01)).toBe(true);
  expect(flat(treesStump.eye, treesStump.target)).toBeLessThan(3);
  // A standing broadleaf's trunk from 3.5 m, its joints (0.9 m and 2.1 m up, times its scale) in sight.
  expect(near(treesTrunk.target, 0.01)).toBe(true);
  expect(treesTrunk.target[1]).toBeGreaterThan(1);
  expect(treesTrunk.target[1]).toBeLessThan(3);
  expect(flat(treesTrunk.eye, treesTrunk.target)).toBeLessThan(5);
  for (const e of [treesCards, treesStump, treesTrunk]) {
    // The eye stands clear of every trunk.
    expect(TREES.every((t) => Math.hypot(t.x - e.eye[0], t.z - e.eye[2]) > t.r + 0.5), e.name).toBe(true);
    expect((e.build({ values }) as Forest).felled, e.name).toBe(FELLED);
  }
});
