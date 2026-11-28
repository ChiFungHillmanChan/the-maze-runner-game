import { expect, test } from 'vitest';
import { MAZE_TIMES, mazeViewTime, mazeViews } from '../../src/dev/mazeViews';

test('maze views are every exhibit at afternoon, dusk, night and night with the lantern lit', () => {
  expect(MAZE_TIMES).toEqual(['afternoon', 'dusk', 'night', 'nightlit']);
  expect(mazeViews(['a'], null)).toEqual(['a-afternoon', 'a-dusk', 'a-night', 'a-nightlit']);
  expect(mazeViews(['a', 'b'], 'b-nightlit,a-dusk')).toEqual(['a-dusk', 'b-nightlit']);
  expect(() => mazeViews(['a'], 'a-noon')).toThrow(/a-noon/);
});

test('nightlit is the night with the lantern', () => {
  expect(mazeViewTime('a-b-nightlit')).toEqual({ time: 'night', lantern: true });
  expect(mazeViewTime('a-dusk')).toEqual({ time: 'dusk', lantern: false });
  expect(mazeViewTime('a-night')).toEqual({ time: 'night', lantern: false });
  expect(mazeViewTime('a-afternoon')).toEqual({ time: 'afternoon', lantern: false });
});
