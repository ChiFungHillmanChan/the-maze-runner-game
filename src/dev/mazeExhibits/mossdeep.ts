import { composeCorridor } from '../../render/maze/compose';
import { CORRIDOR_EYE, CORRIDOR_PITCH, CORRIDOR_YAW, mazeView } from './corridor';

// The composed corridor (stage 3 Task 11) from the mockup's corridor view in the fixture's own zone, Mossdeep (SECTORS[1]),
// where every other exhibit stands in LOOK_ZONE's warm grey: a zone's tint on the walls and its moss on the stone, as a
// run in Mossdeep has them.

export default mazeView('mossdeep', CORRIDOR_EYE, CORRIDOR_YAW, CORRIDOR_PITCH, 20, () => composeCorridor());
