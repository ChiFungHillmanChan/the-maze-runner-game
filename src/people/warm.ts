import { SECTORS, warmLandmarkZone } from '../core/sectors';
import { PLACE_IDS, warmPlace } from './places';
import { WALK_GRAPH_SLICES, advanceWalkGraph } from './walkGraph';

/** Places warmed in one step: a few, each a small build (the heaviest, the fire ring and the forest clearing, take about a step each). */
const PLACES_PER_STEP = 3;

/**
 * The builds that are put off until first use, as short steps in the order to run them: the base's places (the spots, a
 * few places a step), the walk graph that joins them (WALK_GRAPH_SLICES slices), and each zone's landmark candidates. The page runs one per
 * idle slice while the title sits idle, so the click that starts a run doesn't pay for them. Each step only reads or
 * builds what the game would build on first use, and each is kept, so running a step again does nothing: running them
 * never changes a world, and the game reads the same whichever steps have run.
 */
export const WARM_STEPS: readonly (() => void)[] = [
  ...Array.from({ length: Math.ceil(PLACE_IDS.length / PLACES_PER_STEP) }, (_, k) => () => {
    for (const id of PLACE_IDS.slice(k * PLACES_PER_STEP, (k + 1) * PLACES_PER_STEP)) warmPlace(id);
  }),
  ...Array.from({ length: WALK_GRAPH_SLICES }, () => advanceWalkGraph),
  ...SECTORS.map((s) => () => warmLandmarkZone(s.id)),
];

/** Does every step now, one after another. */
export function warmStartup(): void {
  for (const step of WARM_STEPS) step();
}
