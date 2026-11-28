import type { Exhibit } from '../exhibit';
import { buildFireStage } from './fire';

// The fire's stage seen from the side, looking up the chimney smoke against the wall: the smoke leaving the two posts and the
// fire's own, thinning as it rises, over the same stones and light as the `fire` exhibit.

const exhibit: Exhibit = {
  name: 'firesmoke',
  eye: [9, 1.7, 5],
  target: [13, 4.5, 14],
  build: buildFireStage,
};
export default exhibit;
