import { housesFrom, inFrontOf, propOf } from './houses';

// The cookhouse's front from 6 m, a little to the left of its door: the plinth and threshold, the timber frame over the
// plaster, the plank door, the lamp, the right-hand window with its flower box, and the eave above. See houses.ts.
const cook = propOf('cookhouse');
export default housesFrom('houses-cottage', inFrontOf(cook, -1.5, cook.d / 2 + 5.5, 1.7), inFrontOf(cook, 1.6, cook.d / 2, 2.0));
