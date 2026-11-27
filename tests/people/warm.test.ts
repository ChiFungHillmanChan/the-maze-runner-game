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
  const placeSteps = WARM_STEPS.length - graph.WALK_GRAPH_SLICES - sectors.SECTORS.length;
  expect(placeSteps).toBeGreaterThan(1); // the places take a few steps, not one

  expect([places.placeBuilds(), graph.walkGraphBuilds(), sectors.landmarkZoneBuilds()]).toEqual([0, 0, 0]);
  const seen: string[] = [];
  WARM_STEPS.forEach((step) => {
    step();
    seen.push(`${places.placeBuilds()}/${graph.walkGraphReady() ? 'R' : graph.walkGraphBuilds()}/${sectors.landmarkZoneBuilds()}`);
  });
  // The places a few at a time (more and more built, all of them at the last of these steps), then the graph slice by
  // slice (ready only at the last), then a zone per step.
  const built = seen.slice(0, placeSteps).map((t) => Number(t.split('/')[0]));
  expect(built.every((n, i) => n > (built[i - 1] ?? 0))).toBe(true);
  expect(built.at(-1)).toBe(places.PLACE_IDS.length);
  expect(seen.slice(0, placeSteps).every((t) => t.endsWith('/0/0'))).toBe(true);
  const all = places.PLACE_IDS.length;
  expect(seen.slice(placeSteps, placeSteps + graph.WALK_GRAPH_SLICES - 1).every((t) => t === `${all}/1/0`)).toBe(true);
  expect(seen[placeSteps + graph.WALK_GRAPH_SLICES - 1]).toBe(`${all}/R/0`);
  expect(seen.slice(placeSteps + graph.WALK_GRAPH_SLICES)).toEqual(sectors.SECTORS.map((_, z) => `${all}/R/${z + 1}`));

  // Running them all again does nothing.
  WARM_STEPS.forEach((step) => step());
  expect([places.placesBuilds(), graph.walkGraphBuilds(), sectors.landmarkBuilds(), sectors.landmarkZoneBuilds()]).toEqual([1, 1, 1, sectors.SECTORS.length]);
});

test('a walk graph stopped part-way and then read is the graph built at once, and the landmarks the same however they were warmed', async () => {
  vi.resetModules();
  const whole = await import('../../src/people/walkGraph');
  const all = JSON.stringify([whole.WALK_GRAPH.nodes, whole.WALK_GRAPH.adj]);
  const { WALK_GRAPH_SLICES: slices } = whole;

  for (const stop of [1, 2, 3, 4, 5, 16, 17, slices - 1]) {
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
