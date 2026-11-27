import { SECTORS, warmLandmarkZone } from '../core/sectors';
import { PLACE_SLOTS } from './places';
import { WALK_GRAPH_SLICES, advanceWalkGraph } from './walkGraph';

/**
 * The builds that are put off until first use, as short steps in the order to run them: the base's places (the spots),
 * the walk graph that joins them (WALK_GRAPH_SLICES slices), and each zone's landmark candidates. The page runs one per
 * idle slice while the title sits idle, so the click that starts a run doesn't pay for them. Each step only reads or
 * builds what the game would build on first use, and each is kept, so running a step again does nothing: running them
 * never changes a world, and the game reads the same whichever steps have run.
 */
export const WARM_STEPS: readonly (() => void)[] = [
  () => void PLACE_SLOTS.cookhouse,
  ...Array.from({ length: WALK_GRAPH_SLICES }, () => advanceWalkGraph),
  ...SECTORS.map((s) => () => warmLandmarkZone(s.id)),
];

/** Does every step now, one after another. */
export function warmStartup(): void {
  for (const step of WARM_STEPS) step();
}
