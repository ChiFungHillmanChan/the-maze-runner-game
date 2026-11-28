import type { Exhibit } from '../exhibit';
import { MOCKUP_REACH, corridorWith, standHusks, standPerson, type V3 } from '../huskExhibit';
import { mazeView } from './corridor';

// The Husk mockup (option C)'s lineup (its VIEWS.lineup, husks-lineup-all.jpg): a look C Husk beside a person, the
// corridor wall at their side, seen from a person's eye height at fov 50. The person (huskExhibit's standPerson) joins
// when the people's kit is in, and settled() holds the page's first shot until then.

const EYE: V3 = [0, 1.45, -0.9];

/** The last build's person: in, or failed (and said so). */
let loading: Promise<unknown> = Promise.resolve();

const exhibit: Exhibit = {
  ...mazeView('husklineup', EYE, 0, 0.06, MOCKUP_REACH, corridorWith((root) => {
    standHusks(root, EYE, [{ x: 0.62, z: -6.2, extra: -0.12 }]);
    loading = standPerson(root, EYE, -0.62, -6.1, 0);
  })),
  fov: 50,
  settled: () => loading,
};
export default exhibit;
