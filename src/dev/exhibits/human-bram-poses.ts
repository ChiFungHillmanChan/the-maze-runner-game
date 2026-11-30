import * as THREE from 'three';
import { makeHuman } from '../../render/human/prepare';
import { applyHip, restorePose, savePose } from '../../render/human/rig';
import type { Exhibit } from '../exhibit';
import { BRAM_SEED, freezeHuman, glintBySky, loadHumans, newBram, playMotion, said, type HumanKit } from '../humanExhibit';

// Four new Brams in a row at the motions' hardest poses for the merged weights (the plan's Review Focus 2: twisting at
// the wrists, shoulders and knees): Walk mid-stride, chop mid-swing, SitDown's last key (on a stool at the chair height
// his seat is measured at) and Death's last key (the pack's, dieForward). Each is turned to show the eye three-quarter
// front. They are frozen in the page as in the shots (humanExhibit's freezeHuman: life's breath as they stand).

/** The poses, left to right: a motion, played once or repeating, and when in it (a time in seconds, from its clip). */
interface Pose { readonly name: string; readonly once: boolean; at(kit: HumanKit, clip: THREE.AnimationClip): number }
export const POSES: readonly Pose[] = [
  { name: 'walk', once: false, at: (kit, clip) => widestStride(kit, clip) },
  { name: 'chop', once: false, at: (kit, clip) => fastestSwing(kit, clip) },
  { name: 'sitDown', once: true, at: (_, clip) => clip.duration },
  { name: 'dieForward', once: true, at: (_, clip) => clip.duration },
];
/** Metres between them, and each one's turn past facing the eye (about 40 degrees), so it shows three-quarter front. */
const SPACING = 1.3;
const TURN = 0.7;
/** The stool under the sitter: its top a little under the seat motions.ts measures on Bram (0.480 m), and its side. */
const STOOL_TOP = 0.465;
const STOOL_SIDE = 0.4;

const EYE = [0.6, 1.4, 5.3] as const;

/**
 * Poses a throwaway Bram at each key of `clip` (the frame's order up to applyHip) and returns the time `score` is
 * highest at, scored from the key before (null at the first) to this one.
 */
function bestKey(kit: HumanKit, clip: THREE.AnimationClip, score: (bones: ReadonlyMap<string, THREE.Bone>, before: Map<string, THREE.Vector3> | null) => number): number {
  const { person, rig } = makeHuman(kit.template);
  const mixer = new THREE.AnimationMixer(person);
  mixer.clipAction(clip).play();
  let best = 0, bestScore = -Infinity, before: Map<string, THREE.Vector3> | null = null;
  for (const time of clip.tracks[0].times) {
    restorePose(rig);
    mixer.setTime(time);
    savePose(rig);
    applyHip(rig);
    person.updateMatrixWorld(true);
    const s = score(rig.bones, before);
    if (s > bestScore) [best, bestScore] = [time, s];
    before = new Map([...rig.bones].map(([joint, b]) => [joint, b.getWorldPosition(new THREE.Vector3())]));
  }
  return best;
}

/** Walk's key where the feet are furthest apart, front to back. */
function widestStride(kit: HumanKit, clip: THREE.AnimationClip): number {
  const z = (b: THREE.Bone): number => b.getWorldPosition(new THREE.Vector3()).z;
  return bestKey(kit, clip, (bones) => Math.abs(z(bones.get('FootL')!) - z(bones.get('FootR')!)));
}

/** chop's key where the hands move fastest, both together (the axe's swing), since the key before. */
function fastestSwing(kit: HumanKit, clip: THREE.AnimationClip): number {
  return bestKey(kit, clip, (bones, before) => before === null ? -Infinity
    : ['FistL', 'FistR'].reduce((sum, joint) => sum + bones.get(joint)!.getWorldPosition(new THREE.Vector3()).distanceTo(before.get(joint)!), 0));
}

let loading: Promise<unknown> = Promise.resolve();

const exhibit: Exhibit = {
  name: 'human-bram-poses',
  eye: EYE,
  target: [0.6, 0.8, 0.3],
  fov: 45,
  build({ values }) {
    const root = glintBySky(new THREE.Group());
    loading = said(loadHumans().then((kit) => {
      POSES.forEach((p, i) => {
        const x = (i - (POSES.length - 1) / 2) * SPACING;
        const yaw = Math.atan2(EYE[0] - x, EYE[2]) + TURN; // the model faces +z
        const h = newBram(kit, values, root, (BRAM_SEED + 7919 * (i + 1)) >>> 0, x, 0, yaw);
        const clip = playMotion(h, kit, p.name, p.once);
        const at = p.at(kit, clip);
        freezeHuman(h, at, EYE);
        console.log(`HUMAN-POSES ${p.name} at ${at.toFixed(3)} s of ${clip.duration.toFixed(3)}`);
        if (p.name === 'sitDown') {
          const pelvis = h.rig.bones.get('Body')!.getWorldPosition(new THREE.Vector3());
          const stool = new THREE.Mesh(
            new THREE.BoxGeometry(STOOL_SIDE, STOOL_TOP, STOOL_SIDE),
            new THREE.MeshStandardMaterial({ color: 0x6b5a48, roughness: 0.9 }),
          );
          stool.position.set(pelvis.x, STOOL_TOP / 2, pelvis.z);
          stool.rotation.y = yaw;
          stool.castShadow = stool.receiveShadow = true;
          root.add(stool);
        }
      });
    }), 'the poses');
    return root;
  },
  settled: () => loading,
};
export default exhibit;
