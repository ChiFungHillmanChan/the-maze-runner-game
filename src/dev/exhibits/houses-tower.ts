import { housesFrom, propOf } from './houses';

// The bell tower from 30 m off its front, far enough to see over the belfry's plate: the stone shaft and its slits, the
// open belfry and the tiled spire. See houses.ts.
const tower = propOf('bellTower');
export default housesFrom('houses-tower', [tower.x - 14, 1.7, tower.z + 27], [tower.x, 7.5, tower.z]);
