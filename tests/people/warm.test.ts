import { expect, test, vi } from 'vitest';

test('warmStartup does each put-off build once, and a second call does nothing', async () => {
  vi.resetModules();
  const places = await import('../../src/people/places');
  const graph = await import('../../src/people/walkGraph');
  const sectors = await import('../../src/core/sectors');
  const { warmStartup } = await import('../../src/people/warm');
  const counts = () => [places.placesBuilds(), graph.walkGraphBuilds(), sectors.landmarkBuilds()];

  // Importing builds nothing.
  expect(counts()).toEqual([0, 0, 0]);
  warmStartup();
  expect(counts()).toEqual([1, 1, 1]);
  warmStartup();
  expect(counts()).toEqual([1, 1, 1]);

  // What it built is what the game reads: later use builds nothing more.
  void graph.WALK_GRAPH.nodes;
  places.placeSpot('campfire', 0);
  sectors.placeLandmarks(1, (await import('../../src/core/sealed')).placeSealed(1));
  expect(counts()).toEqual([1, 1, 1]);
});
