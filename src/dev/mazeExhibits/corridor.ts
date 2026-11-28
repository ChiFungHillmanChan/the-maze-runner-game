import type * as THREE from 'three';
import { composeCorridor } from '../../render/maze/compose';
import type { Exhibit, LookContext } from '../exhibit';

// The maze look page's corridor exhibit (stage 3 Task 11): the mockup's corridor composed in look C, composeCorridor and
// nothing else, on the session's texture sets, as maze.ts will build the maze. Seen from the mockup's corridor view
// (maze-afternoon.jpg, maze-dusk.jpg, maze-night.jpg, maze-night-lantern.jpg): from [0.35, 1.7, 3.2] down the corridor,
// 0.035 rad left and 0.22 up. wallbase, walltops, wave and figures are the same corridor from the mockup's other views, or
// with things in it; mossdeep is this view in the fixture's own zone. Every other exhibit stands the corridor in
// LOOK_ZONE, the mockup's warm grey, so the pictures set beside the mockup's compare like with like.

type V3 = readonly [number, number, number];

/** `d` metres from `eye` along the mockup's yaw (left of -z) and pitch (up): its camera's rotation (pitch, yaw, 0), YXZ. */
export function along(eye: V3, yaw: number, pitch: number, d: number): [number, number, number] {
  const c = Math.cos(pitch);
  return [eye[0] - Math.sin(yaw) * c * d, eye[1] + Math.sin(pitch) * d, eye[2] - Math.cos(yaw) * c * d];
}

/** The zone the look page's corridor stands in: SECTORS[0], Ashen Reach, the mockup's untinted warm grey stone. */
export const LOOK_ZONE = 0;

/**
 * The exhibit `name`: from `eye` along the mockup's `yaw` and `pitch`, the target (where the shadow is centred) `reach`
 * metres along it; it builds the composed corridor in LOOK_ZONE, or what `build` makes.
 */
export function mazeView(
  name: string, eye: V3, yaw: number, pitch: number, reach: number,
  build: (ctx: LookContext) => THREE.Object3D = () => composeCorridor(undefined, { zone: LOOK_ZONE }),
): Exhibit {
  return { name, eye, target: along(eye, yaw, pitch, reach), build };
}

/** The mockup's corridor view (its VIEWS.corridor). */
export const CORRIDOR_EYE: V3 = [0.35, 1.7, 3.2];
export const CORRIDOR_YAW = 0.035, CORRIDOR_PITCH = 0.22;

export default mazeView('corridor', CORRIDOR_EYE, CORRIDOR_YAW, CORRIDOR_PITCH, 20);
