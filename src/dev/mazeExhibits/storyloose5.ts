import { coreDown, storyView } from '../storyCoreExhibit';

// The story's core near, by day (stage 5 Task 8b; the story session's day view): the `loose` look on the floor 5 m down
// the corridor from the figures' eye, the eye on it, so a lever tried for the night is seen in daylight too. Its crystal
// is a mask region, as the others'.
export default storyView('storyloose5', [{ core: coreDown('c', 'loose', 0, 5), region: 'core' }], 'core');
