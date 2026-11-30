import * as THREE from 'three';
import type { Exhibit } from '../exhibit';
import { said, standTodaysBram } from '../humanExhibit';
import { TALK_EYE, TALK_TARGET, TODAY_X } from './human-bram';

// Today's Bram alone, where he stands in human-bram and with its camera: what the game draws for him at talking
// distance today, so human-bram's calls and triangles less these are the new Bram's.

let loading: Promise<unknown> = Promise.resolve();

const exhibit: Exhibit = {
  name: 'human-bram-today',
  eye: TALK_EYE,
  target: TALK_TARGET,
  build() {
    const root = new THREE.Group();
    loading = said(standTodaysBram(root, TODAY_X), "today's Bram");
    return root;
  },
  settled: () => loading,
};
export default exhibit;
