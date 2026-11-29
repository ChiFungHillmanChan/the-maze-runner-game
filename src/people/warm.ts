import { warmLandmarks } from '../core/sectors';
import { PLACE_IDS, warmPlace } from './places';
import { warmWalkGraph } from './walkGraph';

/**
 * What is put off until first use, as short steps in the order to run them. The tables themselves, the base's place
 * spots, the walk graph that joins them and each zone's landmark candidates, depend on the layout alone and are baked
 * (npm run bake:people), so there is nothing to build: a step only makes the objects the game reads from the baked data,
 * so the click that starts a run doesn't. The page runs one per idle slice while the title sits idle. Each step only
 * reads what the game would read on first use, and each is kept, so running a step again does nothing: running them
 * never changes a world, and the game reads the same whichever steps have run.
 */
export const WARM_STEPS: readonly (() => void)[] = [
  () => PLACE_IDS.forEach(warmPlace),
  warmWalkGraph,
  warmLandmarks,
];

/** Does every step now, one after another. */
export function warmStartup(): void {
  for (const step of WARM_STEPS) step();
}
