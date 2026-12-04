import * as THREE from 'three';
import { part, type Part } from './props';
import type { Look } from './storyProps';

// The daily loop's props (beta 15d): the wheel beside the north gate that shuts and opens it by hand (TODO 2a). Looks as
// the deep props' are (render/deepProps, which lists them in DEEP_LOOKS): a few parts merged into one draw in their own
// colours on the plain material, no light, fire or texture, within its triangle cap. Its origin is on the floor at the
// view's (x, z), turned by its yaw: the wheel faces along z, toward the gate.

export type LoopKind = 'wheel';

/** Each look's triangle cap. */
export const LOOP_TRIS = { wheel: 240 } as const;

const IRON = 0x3d3f42, RUST = 0x7a4a2c, POST = 0x5e5850;

/** A post, an axle and an iron wheel on it, six spokes and a handle on the rim, at chest height. */
function wheelParts(): Part[] {
  const hub: readonly [number, number, number] = [0, 1.15, 0.12];
  const parts: Part[] = [
    part(new THREE.BoxGeometry(0.18, 1.2, 0.18), POST, [0, 0.6, 0]),
    part(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 6), IRON, [0, 1.15, 0.04], [Math.PI / 2, 0, 0]),
    part(new THREE.TorusGeometry(0.34, 0.035, 4, 12), RUST, hub),
    part(new THREE.CylinderGeometry(0.06, 0.06, 0.06, 6), IRON, hub, [Math.PI / 2, 0, 0]),
    part(new THREE.CylinderGeometry(0.025, 0.025, 0.16, 5), IRON, [0.34, 1.15, 0.2], [Math.PI / 2, 0, 0]),
  ];
  for (let i = 0; i < 3; i++) parts.push(part(new THREE.BoxGeometry(0.66, 0.03, 0.03), IRON, hub, [0, 0, (i * Math.PI) / 3]));
  return parts;
}

/** The loop's props' looks, by state. */
export const LOOP_LOOKS: Record<LoopKind, Record<string, Look>> = {
  wheel: { '*': { parts: wheelParts } },
};
