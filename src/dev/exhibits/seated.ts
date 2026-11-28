import * as THREE from 'three';
import { BASE_PROPS } from '../../core/baseLayout';
import { BODY_IDS } from '../../people/bodies';
import { CAST, paletteFor } from '../../people/cast';
import { placeSpot } from '../../people/places';
import { KIT_URL } from '../../render/baked/kitUrl';
import { composeBase } from '../../render/base/compose';
import { applyProportions, figureYaw, makePerson, proportionBones } from '../../render/characters';
import { loadKit } from '../../render/kitLoad';
import type { Exhibit } from '../exhibit';

// The fire's seats with people on them (Task 11's sit check): the whole base (composeBase), and the sixteen bodies held in
// the SitDown clip's last frame, as the game's people sit at the fire (render/people: once, held), each on a seat of the
// fire's ring (people/places' campfire slots 0 to 15), in their own colours, with the game's proportions. Seen from
// outside the ring to the south-west, low, the afternoon sun behind the eye, across the west seats (whose sitters face
// east), so thighs, calves and seats show against the logs nearly in profile. The kit
// is fetched as the game fetches it; the sitters join when it is in, and settled() holds the first shot until then.

/** The last build's load: in, or failed (and said so). */
let loading: Promise<unknown> = Promise.resolve();

const fire = BASE_PROPS.find((p) => p.kind === 'campfire')!;

const exhibit: Exhibit = {
  name: 'seated',
  eye: [fire.x - 3.4, 1.15, fire.z + 4.6],
  target: [fire.x - 2.6, 0.45, fire.z - 0.6],
  build() {
    const root = composeBase();
    loading = loadKit(KIT_URL, BODY_IDS).then((kit) => {
      const sit = kit.clips.get('sit');
      BODY_IDS.forEach((id, i) => {
        const wearer = CAST.find((d) => d.body === id) ?? CAST[i % CAST.length];
        const person = makePerson(kit.bodies.get(id)!, paletteFor(wearer.id));
        person.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true; });
        const spot = placeSpot('campfire', i);
        person.position.set(spot.x, 0, spot.z);
        person.rotation.y = figureYaw(spot.yaw);
        if (sit) {
          // Sat down and held: the page draws them but never moves the clip on.
          const mixer = new THREE.AnimationMixer(person);
          const action = mixer.clipAction(sit).setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
          action.play();
          mixer.update(sit.duration + 1);
        }
        const bones = proportionBones(person);
        if (bones) applyProportions(bones);
        root.add(person);
      });
    }).catch((e: unknown) => console.error('[shiftwall] look: the sitters could not be loaded', e));
    return root;
  },
  settled: () => loading,
};
export default exhibit;
