import * as THREE from 'three';
import { MOTION_LIBRARY, type MotionKind } from '../../render/human/motions';
import type { Exhibit } from '../exhibit';
import { BRAM_SEED, FROZEN_SHARE, driveLive, freezeHuman, glintBySky, loadHumans, newBram, playMotion, said, shooting } from '../humanExhibit';

// Every motion of the library (render/human/motions' MOTION_LIBRARY), one new Bram each, in a grid: a row for each kind,
// stand at the back, then move, work and hurt to the front, each row in the library's order from the left. All of them
// play live, the one-shot motions over and over so they can be watched; with ?shots=1 each is frozen at 40 % of its clip
// (humanExhibit). The page logs the grid's order (HUMAN-MOTIONS), so a shot's people can be named.

/** The rows, back to front: each kind's motions, in the library's order. */
export const KINDS: readonly MotionKind[] = ['stand', 'move', 'work', 'hurt'];
export const GRID: readonly (readonly string[])[] = KINDS.map((k) => MOTION_LIBRARY.filter((e) => e.kind === k).map((e) => e.name));
/** Metres between the people of a row, and each row's z, back to front. */
const COLUMN = 0.95;
const ROW_Z = [-4.5, -1.5, 1.5, 4.5] as const;

/** Where the person of row `r`, column `c` stands. */
export function gridPlace(r: number, c: number): { x: number; z: number } {
  return { x: (c - (GRID[r].length - 1) / 2) * COLUMN, z: ROW_Z[r] };
}

const EYE = [0, 7.4, 10.8] as const;

let loading: Promise<unknown> = Promise.resolve();

const exhibit: Exhibit = {
  name: 'human-bram-motions',
  eye: EYE,
  target: [0, 0.4, 0.3],
  fov: 40,
  build({ values }) {
    const root = glintBySky(new THREE.Group());
    const frozen = shooting();
    console.log(`HUMAN-MOTIONS ${JSON.stringify(GRID.map((row, r) => `${KINDS[r]}: ${row.join(', ')}`))}`);
    loading = said(loadHumans().then((kit) => {
      let i = 0;
      GRID.forEach((row, r) => row.forEach((name, c) => {
        const { x, z } = gridPlace(r, c);
        const h = newBram(kit, values, root, (BRAM_SEED + 7919 * ++i) >>> 0, x, z);
        const clip = playMotion(h, kit, name, false);
        if (frozen) freezeHuman(h, FROZEN_SHARE * clip.duration, EYE);
        else driveLive(h);
      }));
    }), 'the motions');
    return root;
  },
  settled: () => loading,
};
export default exhibit;
