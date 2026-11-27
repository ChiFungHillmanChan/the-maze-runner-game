import { SECTORS, ZONE_BANDS, advanceLandmarkZone } from '../core/sectors';
import { warmPlace, type PlaceId } from './places';
import { WALK_GRAPH_SLICES, advanceWalkGraph } from './walkGraph';

/**
 * The places warmed in each step, grouped by what they cost to build cold (measured in Chrome, in microseconds): the
 * cookhouse, the first place, which runs the place code cold, is a step alone (150); the fire ring (60), the first gate
 * (90) and the forest clearing, which searches for its spot (120), each stand alone or nearly; the rest, 5 to 50 each,
 * go a few to a step. Every place is in exactly one group (tests/people/warm).
 */
const PLACE_GROUPS: readonly (readonly PlaceId[])[] = [
  ['cookhouse'], ['campfire'], ['hut1', 'hut2', 'hut3'], ['hut4', 'hut5', 'hut6'],
  ['gateN'], ['gateE', 'gateS', 'gateW'], ['outN', 'outE', 'outS', 'outW'],
  ['chartHouse'], ['bellTower', 'healer', 'workshop'], ['pen', 'fields'], ['forestEdge', 'cage'],
  ['meetForest'], ['meetWorkshop', 'meetCrops'],
];

/**
 * The builds that are put off until first use, as short steps in the order to run them: the base's places (the spots, a
 * few places a step), the walk graph that joins them (WALK_GRAPH_SLICES slices), and each zone's landmark candidates
 * (ZONE_BANDS bands of rows a zone). The page runs one per idle slice while the title sits idle, so the click that
 * starts a run doesn't pay for them. Each step only reads or builds what the game would build on first use, and each is
 * kept, so running a step again does nothing: running them never changes a world, and the game reads the same whichever
 * steps have run.
 */
export const WARM_STEPS: readonly (() => void)[] = [
  ...PLACE_GROUPS.map((group) => () => {
    for (const id of group) warmPlace(id);
  }),
  ...Array.from({ length: WALK_GRAPH_SLICES }, () => advanceWalkGraph),
  ...SECTORS.flatMap((s) => Array.from({ length: ZONE_BANDS }, () => () => void advanceLandmarkZone(s.id))),
];

/** Does every step now, one after another. */
export function warmStartup(): void {
  for (const step of WARM_STEPS) step();
}
