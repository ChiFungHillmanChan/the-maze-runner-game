import { mazeView } from './corridor';

// The composed corridor (stage 3 Task 11) from the mockup's close view of the wall's foot (its VIEWS.close,
// maze-close-wall-base.jpg): from [0.75, 1.15, -14.6], 0.74 rad left and 0.3 down, to the west wall's plinth, its rubble,
// tufts and ferns, near z = -17. The target, 3 m along, is at the wall's foot.

export default mazeView('wallbase', [0.75, 1.15, -14.6], 0.74, -0.3, 3);
