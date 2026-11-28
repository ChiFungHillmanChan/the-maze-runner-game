import { MOCKUP_REACH, corridorWith, standHusks, type V3 } from '../huskExhibit';
import { mazeView } from './corridor';

// The Husk mockup (option C)'s close view (its VIEWS.close, husks-C-close.jpg): a look C Husk 3 m off, turned a little so
// the lantern (nightlit) rakes its relief, at the game's fov.

const EYE: V3 = [0.25, 1.7, -2.7];

export default mazeView('huskclose', EYE, 0, 0.02, MOCKUP_REACH, corridorWith((root) => {
  standHusks(root, EYE, [{ x: 0.05, z: -5.7, extra: 0.7 }]);
}));
