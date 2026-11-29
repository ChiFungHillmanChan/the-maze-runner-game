import { expect, test } from 'vitest';
import grass from '../../src/dev/exhibits/grass';
import grassfield from '../../src/dev/exhibits/grassfield';
import grassnear from '../../src/dev/exhibits/grassnear';
import { LOOK_DEVICE } from '../../src/dev/look';
import { SPAWN } from '../../src/core/baseLayout';
import { grassShare } from '../../src/render/gfx/paint/baseMask';
import { presetValues } from '../../src/render/gfx/settings';
import { drawCost } from '../render/drawCost';

// The look page's grass exhibits, built in Node (no bank: the mask stands in as no grass), as the page shows them.

test('the grass and the paths, nothing else, from the spawn looking along the cross path', () => {
  const built = grass.build({ values: presetValues('high', LOOK_DEVICE) });
  expect(grass.name).toBe('grass');
  expect(grass.eye).toEqual([0, 1.7, 6]);
  expect([grass.eye[0], grass.eye[2]]).toEqual([SPAWN.x, SPAWN.z]);
  expect(grass.target[0]).toBe(0); // along x = 0, the north-south cross path
  expect(built.children.map((c) => c.name).sort()).toEqual(['baseGrass', 'basePaths']);
  expect(drawCost(built)).toMatchObject({ draws: 2, casting: 0 });
});

test('(Minor c) in the grass: standing in the sward at 1.7 m, and a low eye at 0.5 m for Low\'s short sward at the feet', () => {
  for (const [e, y] of [[grassfield, 1.7], [grassnear, 0.5]] as const) {
    expect(e.eye[1]).toBe(y);
    // The eye stands where the yard's grass grows well, and so does all the ground for 2 m round it.
    for (let a = 0; a < 8; a++) for (const r of [0, 1, 2]) {
      const x = e.eye[0] + r * Math.cos((a * Math.PI) / 4), z = e.eye[2] + r * Math.sin((a * Math.PI) / 4);
      expect(grassShare(x, z), `${e.name} at ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeGreaterThan(0.5);
    }
    expect(e.target[1]).toBeLessThan(y); // looking a little down, across the grass
    const built = e.build({ values: presetValues('low', LOOK_DEVICE) });
    expect(built.children.map((c) => c.name).sort()).toEqual(['baseGrass', 'basePaths']);
  }
  expect(grassfield.name).toBe('grassfield');
  expect(grassnear.name).toBe('grassnear');
});
