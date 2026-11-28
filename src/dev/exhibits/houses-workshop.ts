import { housesFrom, inFrontOf, propOf } from './houses';

// The workshop's front from 10 m: plank walls under an oak frame, the braced double door and the board over it, a window
// at its end. See houses.ts.
const shop = propOf('workshop');
export default housesFrom('houses-workshop', inFrontOf(shop, 4, shop.d / 2 + 10, 1.7), inFrontOf(shop, 0, shop.d / 2, 2.2));
