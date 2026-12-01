import * as THREE from 'three';
import { part, type Part } from './props';
import type { Look } from './storyProps';

// The Up, Down and Out endings' props (beta stage 11): Recycle Bin's grey squares, a bed and its sleeper as the bin sees
// them on their way out (story/endingFx binDress), and Keep Them Company's second sitter, you, sat beside a world's
// protagonist in the grey. Each one merged geometry, one draw, no light.

/** The bin's grey: flat, untextured, no zone's. */
const SQUARE_GREY = 0x8e8e8e;
const SITTER_GREY = 0xc9ccd2;
const SITTER_VISOR = 0x2a2c30;

/** A bed as a grey square on the floor. */
const bedSquare = (): Part[] => [part(new THREE.BoxGeometry(1.3, 0.05, 1.1), SQUARE_GREY, [0, 0.025, 0])];
/** A sleeper as a grey block on its bed. */
const sleeperSquare = (): Part[] => [part(new THREE.BoxGeometry(0.5, 0.3, 0.5), SQUARE_GREY, [0, 0.2, 0])];

/** The squares' looks: `square` for a bed and for a sleeper. */
export const BED_SQUARE: Look = { parts: bedSquare };
export const SLEEPER_SQUARE: Look = { parts: sleeperSquare };

/**
 * You, sat: the grey zone's plain capsule (the heroes' kind, story/grey's worlds), a body, a head with a dark visor,
 * the legs out in front, seated on the ground facing +z (the yaw turns it), 1.1 m tall.
 */
function sitterParts(): Part[] {
  return [
    part(new THREE.CylinderGeometry(0.2, 0.22, 0.6, 8), SITTER_GREY, [0, 0.42, 0]),
    part(new THREE.SphereGeometry(0.18, 8, 6), SITTER_GREY, [0, 0.9, 0]),
    part(new THREE.BoxGeometry(0.22, 0.07, 0.04), SITTER_VISOR, [0, 0.92, 0.16]),
    part(new THREE.BoxGeometry(0.15, 0.14, 0.5), SITTER_GREY, [-0.1, 0.1, 0.3]),
    part(new THREE.BoxGeometry(0.15, 0.14, 0.5), SITTER_GREY, [0.1, 0.1, 0.3]),
  ];
}

export type EndingKind = 'sitter';

/** Each look's triangle cap. */
export const ENDING_TRIS = { sitter: 200 } as const;

export const ENDING_LOOKS: Record<EndingKind, Record<string, Look>> = {
  sitter: { '*': { parts: sitterParts } },
};
