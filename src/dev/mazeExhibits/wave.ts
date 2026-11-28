import * as THREE from 'three';
import { CONFIG } from '../../config';
import { MID } from '../../core/grid';
import { SECTORS } from '../../core/sectors';
import { chunkedInstances } from '../../render/chunks';
import { composeCorridor } from '../../render/maze/compose';
import { zoneOf } from '../../render/maze/pure/layout';
import { wallGeo } from '../../render/maze/shapes';
import { LOOK_ZONE, mazeView } from './corridor';

// The composed corridor (stage 3 Task 11) mid-wave: a shift wall half-way across the side opening. The opening is the west
// side of the corridor at z = -12, into the dead end; the wall stands on its line (x = -2), slid half a cell toward the eye
// from it (its middle at z = -10), so it closes the opening's near half and the rest of it is inside the static wall at
// z = -8, as a shift wall's end is inside its neighbour's at either rest. It is the game's shift wall in look C: maze.ts's
// thinner piece (Task 14: wallGeo(VISUAL_LEN, SHIFT_T, WALL_H, true, NUDGE)), in the look's riding stone (the stone rides
// with it, M3), tinted as its zone (LOOK_ZONE's, as the corridor's), chunked as maze.ts chunks them. From the corridor view
// the opening is 15 m off at a grazing angle and the wall a strip a few pixels wide, so the eye stands 8 m nearer, in the
// corridor, looking down it and a little left: the wall's leading end in the opening, the dead end through the rest.

/** maze.ts's: a cell and a thickness, short by 3 cm; 2 cm thinner than a static wall; its cap and plinth trimmed 5 mm. */
const VISUAL_LEN = CONFIG.CELL + CONFIG.WALL_T - 0.03;
const NUDGE = 0.005;
const SHIFT_T = CONFIG.WALL_T - 4 * NUDGE;
/** Where the wall stands: on the opening's line, half a cell from the opening's middle toward the eye. */
export const WAVE_AT = { x: -CONFIG.CELL / 2, z: -3 * CONFIG.CELL + CONFIG.CELL / 2 } as const;

export default mazeView('wave', [0.9, 1.7, -4.5], 0.3, 0.12, 8, () => {
  const corridor = composeCorridor(undefined, { zone: LOOK_ZONE }), look = corridor.look;
  const wall = chunkedInstances(wallGeo(VISUAL_LEN, SHIFT_T, CONFIG.WALL_H, true, NUDGE), look.materials.riding, 1, (_, o) => {
    o.position.set(WAVE_AT.x, 0, WAVE_AT.z);
    o.rotation.y = Math.PI / 2;
  }, { name: 'shiftWalls', castShadow: true, receiveShadow: true });
  const tint = look.materials.tint(SECTORS[zoneOf(look.layout, MID - 1, MID - 3) - 1].wallColor, new THREE.Color());
  for (const m of wall.meshes) m.setColorAt(0, tint);
  corridor.add(...wall.meshes);
  return corridor;
});
