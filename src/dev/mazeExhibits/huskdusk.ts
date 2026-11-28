import { MID, cellCenter, cellIdx } from '../../core/grid';
import { buildBurrows } from '../../render/props';
import { makeTextures } from '../../render/textures';
import { MOCKUP_REACH, corridorWith, standHusks, type V3 } from '../huskExhibit';
import { mazeView } from './corridor';

// The Husk mockup (option C)'s dusk view (its VIEWS.dusk, husks-C-dusk.jpg): a look C Husk half out of the ground, at the
// centre of a burrow cell 4 m down, on today's burrow mark (H10: no mockup debris), at the game's fov.

const EYE: V3 = [0.3, 1.7, 0.6];
/** The burrow cell: the corridor's, 4 m down from its middle. */
const BURROW = cellIdx(MID, MID - 1);

export default mazeView('huskdusk', EYE, 0, -0.02, MOCKUP_REACH, corridorWith((root) => {
  const { x, z } = cellCenter(BURROW);
  root.add(buildBurrows([BURROW], makeTextures()));
  standHusks(root, EYE, [{ x, z, extra: 0.15, rise: 0.5 }]);
}));
