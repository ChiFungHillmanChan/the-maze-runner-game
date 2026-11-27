import { warmLandmarks } from '../core/sectors';
import { PLACE_SLOTS } from './places';
import { WALK_GRAPH } from './walkGraph';

/**
 * Does now the builds that are put off until first use, so that the click that starts a run doesn't pay for them: the
 * base's places, the walk graph that joins them, and the zones' landmark candidates. The page calls it while the title
 * sits idle. Each build is kept, so a second call does nothing, and it only reads: calling it never changes a world.
 */
export function warmStartup(): void {
  void PLACE_SLOTS.cookhouse; // the spots
  void WALK_GRAPH.nodes; // the graph over them
  warmLandmarks();
}
