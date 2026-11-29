import { coreDown, storyView } from '../storyCoreExhibit';

// The story's core as the player must find it at night (stage 5 Task 8, fix round 1; H13): the `loose` look, on the floor
// 10 m and 20 m down the corridor from the figures' eye and view, either side of the way so neither stands behind the
// other or under its glow. Judged by C4's disc rule on the crystal's own silhouette; each has the wall face beside it,
// level with it, for its readability.
export default storyView('storycore', [
  { core: coreDown('c10', 'loose', -0.4, 10), region: 'core10', wall: 'wall10' },
  { core: coreDown('c20', 'loose', 0.6, 20), region: 'core20', wall: 'wall20' },
], 'figures');
