import { MOCKUP_REACH, corridorWith, standHusks, type V3 } from '../huskExhibit';
import { mazeView } from './corridor';

// The Husk mockup (option C)'s corridor view (its VIEWS.corridor, husks-C-corridor-dark.jpg and -lantern.jpg): a look C
// Husk 12 m down the corridor, as a player meets one, at the game's fov.

const EYE: V3 = [0.35, 1.7, 3.2];

export default mazeView('huskcorridor', EYE, 0.02, 0.05, MOCKUP_REACH, corridorWith((root) => {
  standHusks(root, EYE, [{ x: 0.15, z: -8.8, extra: 0 }]);
}));
