import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { MID } from '../../src/core/grid';
import { createWorld } from '../../src/core/world';
import { floatNotes } from '../../src/story/floatNotes';
import { S11 } from '../../src/story/script/s11';

test('the floating notes: S11\'s lines over the maze, the same for a seed; the bench\'s after the bench, the TODO\'s after The First Game', () => {
  const world = createWorld(4242);
  const plain = floatNotes(world, 4242, null, false);
  expect(plain.map((n) => n.id)).toEqual(Object.keys(S11).filter((id) => id !== 'note.bench' && id !== 'note.first'));
  for (const n of plain) expect(n.text).toBe(S11[n.id]);
  expect(floatNotes(world, 4242, null, false)).toEqual(plain);
  const all = floatNotes(world, 4242, { x: 4, z: -6, y: 32 }, true);
  expect(all.map((n) => n.id)).toEqual(Object.keys(S11));
  expect(all.find((n) => n.id === 'note.bench')).toMatchObject({ x: 4, z: -6 });
  expect(all.filter((n) => n.pink).map((n) => n.id)).toEqual(['note.pink']);
  // Over the maze (the gray's past its edge: "nothing past here") and up in the air, all but the TODO cell's (at eye
  // height by the exit).
  const edge = (MID + 1) * CONFIG.CELL;
  for (const n of all) {
    const out = Math.max(Math.abs(n.x), Math.abs(n.z));
    if (n.id === 'note.gray') expect(out).toBeGreaterThan(MID * CONFIG.CELL);
    else expect(out, n.id).toBeLessThanOrEqual(edge);
    if (n.id !== 'note.first') expect(n.y, n.id).toBeGreaterThan(CONFIG.WALL_H);
  }
});
