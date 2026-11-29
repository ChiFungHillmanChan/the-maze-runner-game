import { mazeView } from './corridor';

// The composed corridor (stage 3 Task 11) from the mockup's view up to the wall tops (its VIEWS.tops): from
// [1.2, 1.7, 8.8] at the corridor's south end, 0.12 rad left and 0.5 up, to the copings, the hanging curtains under them
// and the strip of sky between the walls.

export default mazeView('walltops', [1.2, 1.7, 8.8], 0.12, 0.5, 20);
