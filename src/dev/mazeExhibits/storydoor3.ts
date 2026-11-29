import figures from './figures';
import { coreDown, storyView } from '../storyCoreExhibit';

// The story's core in its socket at the door (stage 5 Task 8, fix round 1; H13): the `socketed` look with the socket the
// door scene fills, standing in the corridor facing the eye, its crystal 3 m from the figures' eye, the eye on it.
// G-dominance is read on the crystal's own silhouette (reported).
export default storyView('storydoor3', [{ core: coreDown('c', 'socketed', figures.eye[0], 3), region: 'core' }], 'core');
