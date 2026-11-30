import * as THREE from 'three';
import type { Exhibit } from '../exhibit';
import { BRAM_SEED, FROZEN_SHARE, driveLive, freezeHuman, glintBySky, loadHumans, newBram, playMotion, said, shooting, standTodaysBram } from '../humanExhibit';

// The new Bram (MakeHuman, look B: render/human) beside today's (Worker_Male in his palette, the people's body material
// and face layer), at talking distance: the new one on the left, today's on the right, 1.2 m apart, both in Idle and
// facing the eye. The new one lives (breath, weight, blink, and his eyes then head to the eye within 4 m), so he turns
// to the camera. Live in the page; frozen at 40 % of Idle with ?shots=1 (humanExhibit). human-bram-today holds today's
// alone with the same camera, so a view's calls and triangles less its own are the new Bram's.

/** The eye at talking distance, and where it looks: between the two faces. */
export const TALK_EYE = [0, 1.6, 2.2] as const;
export const TALK_TARGET = [0, 1.45, 0] as const;
/** Each Bram's x: 1.2 m apart about the middle. */
export const NEW_X = -0.6;
export const TODAY_X = 0.6;

let loading: Promise<unknown> = Promise.resolve();

const exhibit: Exhibit = {
  name: 'human-bram',
  eye: TALK_EYE,
  target: TALK_TARGET,
  build({ values }) {
    const root = glintBySky(new THREE.Group());
    const frozen = shooting();
    const bram = loadHumans().then((kit) => {
      const h = newBram(kit, values, root, BRAM_SEED, NEW_X, 0);
      const idle = playMotion(h, kit, 'idle', false);
      if (frozen) freezeHuman(h, FROZEN_SHARE * idle.duration, TALK_EYE);
      else driveLive(h);
    });
    loading = Promise.all([said(bram, 'the new Bram'), said(standTodaysBram(root, TODAY_X), "today's Bram")]);
    return root;
  },
  settled: () => loading,
};
export default exhibit;
