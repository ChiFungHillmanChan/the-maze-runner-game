import * as THREE from 'three';
import { part, type Part } from './props';
import type { Look } from './storyProps';

// The set pieces' props (S20, story/setPieces): the Button's post, the unfinished floating wall (a white slab standing on
// nothing, level with the tops, with a short wall and its "TODO: art" note), the dev's desk on its own slab, the Prompt
// Mark's wall screen and its chalk mark. Each look's parts merged into one draw in their own colours (render/deepProps
// lists them in DEEP_LOOKS); no light, no texture. The frame is storyProps': the origin at the view's (x, y, z), turned
// by its yaw, facing -z. The two slabs' tops are at the origin, so a pad's y is where you stand.

export type PieceKind = 'button' | 'floatWall' | 'desk' | 'screen' | 'mark';

/** Each look's triangle cap. */
export const PIECE_TRIS = { button: 120, floatWall: 120, desk: 400, screen: 60, mark: 24 } as const;

const POST = 0x4a4a4a, PLATE = 0xd8d0b0, RED = 0xc0282a, NOTE = 0xf2d84a, WHITE = 0xe9e9e6, WOOD = 0x6b4a32;
const DARK = 0x2a2a2e, SCREEN = 0x8fb4c8, MUG = 0xe8e2d4, CHALK = 0xeeeeea;
/** A floating slab's size (the pad's 1 m half each way) and depth. */
const SLAB = 2, SLAB_D = 0.3;

const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
const slab = (color: number): Part => part(box(SLAB, SLAB_D, SLAB), color, [0, -SLAB_D / 2, 0]);
const sticky = (at: readonly [number, number, number]): Part => part(box(0.12, 0.008, 0.12), NOTE, [...at], [0, 0.3, 0]);

function buttonParts(removed: boolean): Part[] {
  const parts = [part(box(0.12, 1, 0.12), POST, [0, 0.5, 0]), part(box(0.3, 0.04, 0.3), PLATE, [0, 1.02, 0])];
  if (removed) parts.push(sticky([0, 1.045, 0]));
  else parts.push(part(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 10), RED, [0, 1.07, 0]));
  return parts;
}

function floatWallParts(): Part[] {
  return [slab(WHITE), part(box(1.6, 1.2, 0.3), WHITE, [0, 0.6, 0.6]), part(box(0.12, 0.12, 0.008), NOTE, [0.3, 0.8, 0.445])];
}

function deskParts(moved: boolean): Part[] {
  if (moved) return [slab(DARK), sticky([0, 0.004, 0])];
  return [
    slab(DARK),
    part(box(1.2, 0.05, 0.6), WOOD, [0, 0.75, -0.3]), // the top
    part(box(0.05, 0.75, 0.55), WOOD, [-0.55, 0.375, -0.3]), part(box(0.05, 0.75, 0.55), WOOD, [0.55, 0.375, -0.3]),
    part(box(0.5, 0.32, 0.04), DARK, [0, 1.0, -0.5]), part(box(0.44, 0.26, 0.01), SCREEN, [0, 1.0, -0.475]), // the monitor
    part(box(0.06, 0.1, 0.06), DARK, [0, 0.82, -0.5]),
    part(new THREE.CylinderGeometry(0.04, 0.04, 0.1, 8), MUG, [0.4, 0.825, -0.2]),
    part(box(0.45, 0.05, 0.45), DARK, [0, 0.45, 0.25]), part(box(0.45, 0.5, 0.05), DARK, [0, 0.72, 0.47]), // the chair
    part(box(0.05, 0.45, 0.05), POST, [0, 0.225, 0.25]),
  ];
}

const screenParts = (): Part[] => [part(box(0.9, 0.6, 0.06), DARK, [0, 1.6, 0]), part(box(0.8, 0.5, 0.01), SCREEN, [0, 1.6, -0.035])];

function markParts(): Part[] {
  return [part(box(0.8, 0.004, 0.08), CHALK, [0, 0.002, 0], [0, Math.PI / 4, 0]), part(box(0.8, 0.004, 0.08), CHALK, [0, 0.003, 0], [0, -Math.PI / 4, 0])];
}

export const PIECE_LOOKS: Record<PieceKind, Record<string, Look>> = {
  button: { whole: { parts: () => buttonParts(false) }, removed: { parts: () => buttonParts(true) } },
  floatWall: { '*': { parts: floatWallParts } },
  desk: { whole: { parts: () => deskParts(false) }, moved: { parts: () => deskParts(true) } },
  screen: { '*': { parts: screenParts } },
  mark: { '*': { parts: markParts, shadow: false } },
};
