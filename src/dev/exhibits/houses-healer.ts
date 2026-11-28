import { housesFrom, inFrontOf, propOf } from './houses';

// The healer's front from 8 m, a little to its left: the green door, the window and its flower box, the sign hung out by
// the door and the herbs drying under the eave. See houses.ts.
const healer = propOf('healer');
export default housesFrom('houses-healer', inFrontOf(healer, -2, healer.d / 2 + 8, 1.7), inFrontOf(healer, 0.8, healer.d / 2, 2.2));
