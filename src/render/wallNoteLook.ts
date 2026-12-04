import * as THREE from 'three';
import { part, type Part } from './props';
import type { Look } from './storyProps';

// The wall-top name note (beta 15e, spec §8.5): a folded sheet on a wall's top, a small stone on it so the wind keeps
// it. One look, its parts merged into one draw in their own colours (render/deepProps lists it in DEEP_LOOKS); no
// light, no texture, no shadow. Its frame is storyProps': the origin on the top's surface (the view's y), the sheet's
// long side along z, turned by the yaw to lie along the wall.

export type NoteKind = 'wallNote';

/** Its triangle cap: two boxes. */
export const NOTE_TRIS = { wallNote: 24 } as const;

const PAPER = 0xe8e0c8, STONE = 0x6f6a62;

function noteParts(): Part[] {
  return [
    part(new THREE.BoxGeometry(0.22, 0.012, 0.3), PAPER, [0, 0.006, 0], [0, 0.12, 0]),
    part(new THREE.BoxGeometry(0.06, 0.035, 0.05), STONE, [0.04, 0.03, -0.07]),
  ];
}

export const NOTE_LOOKS: Record<NoteKind, Record<string, Look>> = {
  wallNote: { '*': { parts: noteParts, shadow: false } },
};
