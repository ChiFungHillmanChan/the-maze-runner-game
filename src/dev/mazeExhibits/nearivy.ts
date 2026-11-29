import type { Exhibit } from '../exhibit';
import near from './near';

// The near exhibit looked at the ivy (stage 3 Task 8): the same corridor and near detail, the eye across the corridor from
// the climbing ivy on the east face at z = -16 (the fixture's, slide 0.45, so its curtain runs z -16.5 to -14.6 and up to
// its climb, 3.8 m), so the leaves' crop, their tips and their tints are in view.

const exhibit: Exhibit = {
  name: 'nearivy',
  eye: [-1.1, 1.5, -12.4],
  target: [1.7, 1.4, -15.5],
  build: near.build,
};

export default exhibit;
