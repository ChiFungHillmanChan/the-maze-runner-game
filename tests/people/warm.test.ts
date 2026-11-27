import { expect, test, vi } from 'vitest';

test('warmStartup makes each baked table\'s objects once, and a second call does nothing', async () => {
  vi.resetModules();
  const places = await import('../../src/people/places');
  const graph = await import('../../src/people/walkGraph');
  const sectors = await import('../../src/core/sectors');
  const { warmStartup } = await import('../../src/people/warm');
  const counts = () => [places.placesBuilds(), graph.walkGraphBuilds(), sectors.landmarkBuilds()];

  // Importing makes none.
  expect(counts()).toEqual([0, 0, 0]);
  warmStartup();
  expect(counts()).toEqual([1, 1, 1]);
  warmStartup();
  expect(counts()).toEqual([1, 1, 1]);

  // What it made is what the game reads: later use makes nothing more.
  void graph.WALK_GRAPH.nodes;
  places.placeSpot('campfire', 0);
  sectors.placeLandmarks(1, (await import('../../src/core/sealed')).placeSealed(1));
  expect(counts()).toEqual([1, 1, 1]);
});

test('the warm steps are few and each makes one table: the places, then the walk graph, then the landmark zones', async () => {
  vi.resetModules();
  const places = await import('../../src/people/places');
  const graph = await import('../../src/people/walkGraph');
  const sectors = await import('../../src/core/sectors');
  const { WARM_STEPS } = await import('../../src/people/warm');
  expect(WARM_STEPS.length).toBeLessThanOrEqual(3);

  const seen: string[] = [];
  WARM_STEPS.forEach((step) => {
    step();
    seen.push(`${places.placesBuilds()}/${graph.walkGraphReady() ? 1 : 0}/${sectors.landmarkBuilds()}`);
  });
  expect(seen).toEqual(['1/0/0', '1/1/0', '1/1/1']);

  // Running them all again does nothing.
  WARM_STEPS.forEach((step) => step());
  expect([places.placesBuilds(), graph.walkGraphBuilds(), sectors.landmarkBuilds(), sectors.landmarkZoneBuilds()]).toEqual([1, 1, 1, sectors.SECTORS.length]);
});

test('a table read without any warm-up is the one warmed first, whichever step ran', async () => {
  vi.resetModules();
  const cold = await import('../../src/people/walkGraph');
  const a = { place: 'campfire', slot: 0 } as const, b = { place: 'workshop', slot: 1 } as const;
  const route = cold.routeBetween(a, b);
  const all = JSON.stringify([cold.WALK_GRAPH.nodes, cold.WALK_GRAPH.adj]);

  vi.resetModules();
  const { warmStartup } = await import('../../src/people/warm');
  warmStartup();
  const warm = await import('../../src/people/walkGraph');
  expect(JSON.stringify([warm.WALK_GRAPH.nodes, warm.WALK_GRAPH.adj])).toBe(all);
  expect(warm.routeBetween(a, b)).toEqual(route);
});
