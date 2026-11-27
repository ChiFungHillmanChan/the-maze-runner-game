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

test('the warm steps do the same builds in pieces: one slice of the walk graph and one zone at a time, in the order they are run', async () => {
  vi.resetModules();
  const places = await import('../../src/people/places');
  const graph = await import('../../src/people/walkGraph');
  const sectors = await import('../../src/core/sectors');
  const { WARM_STEPS } = await import('../../src/people/warm');
  expect(WARM_STEPS).toHaveLength(1 + graph.WALK_GRAPH_SLICES + sectors.SECTORS.length);

  expect([places.placesBuilds(), graph.walkGraphBuilds(), sectors.landmarkZoneBuilds()]).toEqual([0, 0, 0]);
  const seen: string[] = [];
  WARM_STEPS.forEach((step) => {
    step();
    seen.push(`${places.placesBuilds()}${graph.walkGraphReady() ? 'R' : graph.walkGraphBuilds()}${sectors.landmarkZoneBuilds()}`);
  });
  // Places first, then the graph slice by slice (ready only at the last), then a zone per step.
  expect(seen[0]).toBe('100');
  expect(seen.slice(1, 1 + graph.WALK_GRAPH_SLICES - 1).every((t) => t === '110')).toBe(true);
  expect(seen[graph.WALK_GRAPH_SLICES]).toBe('1R0');
  expect(seen.slice(1 + graph.WALK_GRAPH_SLICES)).toEqual(sectors.SECTORS.map((_, z) => `1R${z + 1}`));

  // Running them all again does nothing.
  WARM_STEPS.forEach((step) => step());
  expect([places.placesBuilds(), graph.walkGraphBuilds(), sectors.landmarkBuilds(), sectors.landmarkZoneBuilds()]).toEqual([1, 1, 1, sectors.SECTORS.length]);
});

test('a walk graph stopped part-way and then read is the graph built at once, and the landmarks the same however they were warmed', async () => {
  vi.resetModules();
  const whole = await import('../../src/people/walkGraph');
  const all = JSON.stringify([whole.WALK_GRAPH.nodes, whole.WALK_GRAPH.adj]);
  const { WALK_GRAPH_SLICES: slices } = whole;

  for (const stop of [1, 2, 5, slices - 1]) {
    vi.resetModules();
    const part = await import('../../src/people/walkGraph');
    for (let i = 0; i < stop; i++) part.advanceWalkGraph();
    expect(part.walkGraphReady(), `after ${stop}`).toBe(false);
    expect(JSON.stringify([part.WALK_GRAPH.nodes, part.WALK_GRAPH.adj]), `read after ${stop}`).toBe(all);
    expect(part.walkGraphBuilds()).toBe(1);
  }

  // A route read part-way through is the same too.
  vi.resetModules();
  const part = await import('../../src/people/walkGraph');
  part.advanceWalkGraph();
  const a = { place: 'campfire', slot: 0 } as const, b = { place: 'workshop', slot: 1 } as const;
  expect(part.routeBetween(a, b)).toEqual(whole.routeBetween(a, b));
});
