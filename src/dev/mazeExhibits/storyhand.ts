import figures from './figures';
import { HAND, storyView } from '../storyCoreExhibit';

// The story's core in the hand (stage 5 Task 8, fix round 1; H13): the `carried` look where the door scene shows it
// (story/scenes/act34.ts, `player(0.5)`: 0.5 m ahead of the player, at the look's own height), from the figures' eye, the
// eye on it. In play (story/beats/fire.ts) the carried core stands at the player's own x and z, under the eye and out of
// the view, so this is where it is seen. G-dominance is read on the crystal's own silhouette (reported).
export default storyView('storyhand', [{ core: { key: 'c', state: 'carried', x: figures.eye[0], z: figures.eye[2] - HAND.fwd }, region: 'core' }], 'core');
