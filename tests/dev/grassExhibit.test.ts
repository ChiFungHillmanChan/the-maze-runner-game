import { expect, test } from 'vitest';
import grass from '../../src/dev/exhibits/grass';
import { LOOK_DEVICE } from '../../src/dev/look';
import { SPAWN } from '../../src/core/baseLayout';
import { presetValues } from '../../src/render/gfx/settings';
import { drawCost } from '../render/drawCost';

// The look page's grass exhibit, built in Node (no bank: the mask stands in as no grass), as the page shows it.

test('the grass and the paths, nothing else, from the spawn looking along the cross path', () => {
  const built = grass.build({ values: presetValues('high', LOOK_DEVICE) });
  expect(grass.name).toBe('grass');
  expect(grass.eye).toEqual([0, 1.7, 6]);
  expect([grass.eye[0], grass.eye[2]]).toEqual([SPAWN.x, SPAWN.z]);
  expect(grass.target[0]).toBe(0); // along x = 0, the north-south cross path
  expect(built.children.map((c) => c.name).sort()).toEqual(['baseGrass', 'basePaths']);
  expect(drawCost(built)).toMatchObject({ draws: 2, casting: 0 });
});
