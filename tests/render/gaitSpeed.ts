import * as THREE from 'three';
import type { BodyId } from '../../src/people/bodies';
import { applyProportions, makePerson, proportionBones, type CharacterKit, type Motion } from '../../src/render/characters';

// A locomotion clip's natural ground speed, measured on the kit (R18): the speed the ground must pass under the figure for
// its planted foot to stand still. For tests: the figure's own numbers (render/playerFigure CLIP_SPEED) are pinned by it.

const PALETTE = { skin: 0, hair: 0, shirt: 0, trousers: 0, accent: 0 };
/** Samples over one cycle of the clip. */
const SAMPLES = 500;
/** A foot is planted while its lowest point is within this of its lowest over the cycle (m). */
const PLANTED = 0.02;
/** A foot planted for less of the cycle than this does not count: it only dips through the ground (the Run's right foot). */
const MIN_CONTACT = 0.1;

export interface FootContact {
  /** Its share of the cycle planted (the longest run of samples, round the loop). */
  share: number;
  /** How fast it travels backwards while planted, in the figure's frame (m/s). */
  speed: number;
  /** Its touch-down: where in the cycle (0–1 of the clip's duration) it met the ground on the way into that run. */
  down: number;
}

/**
 * `body` playing `motion` from its start, with the people's proportions on, standing at the origin facing +z: for each
 * foot (the skinned vertices within 0.1 m of the ground in the bind pose, by side), its longest planted run, how far its
 * middle travels backwards (−z) over it, per second, and where in the cycle it touched down for it. The clip's natural
 * speed is the mean of the feet that count.
 */
export function footContacts(kit: CharacterKit, body: BodyId, motion: Motion): FootContact[] {
  const person = makePerson(kit.bodies.get(body)!, PALETTE);
  let mesh!: THREE.SkinnedMesh;
  person.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh;
  });
  const bones = proportionBones(person)!;
  person.updateMatrixWorld(true);
  mesh.skeleton.update();
  const count = mesh.geometry.getAttribute('position').count, v = new THREE.Vector3();
  const side: number[] = [];
  for (let i = 0; i < count; i++) {
    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
    side[i] = v.y < 0.1 ? (v.x > 0 ? 0 : 1) : -1;
  }
  const clip = kit.clips.get(motion)!, mixer = new THREE.AnimationMixer(person);
  mixer.clipAction(clip).reset().play();
  const dt = clip.duration / SAMPLES, low = [[] as number[], [] as number[]], mid = [[] as number[], [] as number[]];
  for (let s = 0; s < SAMPLES; s++) {
    mixer.setTime(s * dt);
    applyProportions(bones);
    person.updateMatrixWorld(true);
    mesh.skeleton.update();
    const y = [Infinity, Infinity], z = [0, 0], n = [0, 0];
    for (let i = 0; i < count; i++) {
      const k = side[i];
      if (k < 0) continue;
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      y[k] = Math.min(y[k], v.y);
      z[k] += v.z;
      n[k]++;
    }
    for (const k of [0, 1]) {
      low[k].push(y[k]);
      mid[k].push(z[k] / n[k]);
    }
  }
  return [0, 1].map((k) => {
    const floor = Math.min(...low[k]), down = low[k].map((y) => y < floor + PLANTED);
    let start = 0, length = 0;
    for (let s = 0; s < SAMPLES; s++) {
      if (!down[s] || down[(s - 1 + SAMPLES) % SAMPLES]) continue;
      let n = 0;
      while (n < SAMPLES && down[(s + n) % SAMPLES]) n++;
      if (n > length) [start, length] = [s, n];
    }
    const from = mid[k][start], to = mid[k][(start + length - 1) % SAMPLES];
    // It touched down where it first met the ground on the way into that run: back from the run's start while the samples
    // before stand at or under the ground. The same as the run's start for a foot set down and held, but the Run's right
    // foot meets the ground and then sinks through it, its run (within PLANTED of its lowest) only the deepest of that.
    let met = start;
    for (let n = 0; n < SAMPLES && low[k][(met - 1 + SAMPLES) % SAMPLES] <= 0; n++) met = (met - 1 + SAMPLES) % SAMPLES;
    return { share: length / SAMPLES, speed: length > 1 ? (from - to) / ((length - 1) * dt) : 0, down: met / SAMPLES };
  });
}

/** The clip's natural ground speed (m/s): the mean of its feet's planted speeds, over the feet planted for MIN_CONTACT of the cycle or more. */
export function clipGroundSpeed(kit: CharacterKit, body: BodyId, motion: Motion): number {
  const feet = footContacts(kit, body, motion).filter((f) => f.share >= MIN_CONTACT);
  return feet.reduce((sum, f) => sum + f.speed, 0) / feet.length;
}
