import * as THREE from 'three';
import { MID, cellIdx } from '../../core/grid';
import type { PagePlacement } from '../../core/pages';
import type { HideSpot } from '../../core/placements';
import { composeCorridor } from '../../render/maze/compose';
import { buildHideSpots, buildPage } from '../../render/props';
import { makeTextures } from '../../render/textures';
import { standHusks, type Stand } from '../huskExhibit';
import { CORRIDOR_EYE, CORRIDOR_PITCH, CORRIDOR_YAW, LOOK_ZONE, mazeView } from './corridor';

// The composed corridor (stage 3 Task 11) with what a player must tell apart in it (§5.9, R8-1), from the corridor view:
// a person-sized capsule 8 m and another 18 m down the corridor (1.75 m tall, a plain grey-brown MeshStandardMaterial, the
// stand-in for stage 4's people), a Husk 12 m down, a hide spot on the east wall 11 m down and a page on the west wall
// 7 m down (buildHideSpots and buildPage, on the game's own textures). Their faces are kept bare in the look's layout, as
// a run keeps them: the plinth stands back and nothing stands in front of them. None of them is the maze's, so the
// maze's mist does not cover them (M5). The Husk is look C's, a herd of one facing the eye, with the light HuskPool would
// give it (standHusks; stage 5 Task 9: a lone buildHuskMesh draws nothing now). buildFigures is this corridor with the
// Husk left to its caller, as figureshusk (stage 5 Task 7) stands it with its regions.
//
// huskExhibit.ts imports this file and this file imports standHusks from it: neither reads the other's exports while it
// loads, only when a view is built, so the look page's glob may load either first.

/** The figures, as metres down the corridor from the eye, and across it. */
export const PEOPLE_AT = [{ down: 8, x: 0.5 }, { down: 18, x: -0.3 }] as const;
export const HUSK_AT = { down: 12, x: -0.6 } as const;
/** A person's height: the capsule's, end to end. */
export const PERSON_H = 1.75;
const PERSON_R = 0.25;
const PERSON_COLOR = 0x6f6456;
/** The hide spot on the east face of the cell at z = -8, the page on the west face of the cell at z = -4. */
export const HIDE: HideSpot = { id: 0, cell: cellIdx(MID, MID - 2), side: 'E' };
export const PAGE: PagePlacement = { page: 1, cell: cellIdx(MID, MID - 1), side: 'W', vault: -1, held: false, hint: '' };

/** The figures corridor with its people, hide spot and page; `placeHusk` stands its Husk at HUSK_AT. */
export function buildFigures(placeHusk: (root: THREE.Group, at: Stand) => void): THREE.Group {
  const corridor = composeCorridor(undefined, { bare: [HIDE, PAGE], zone: LOOK_ZONE }), tex = makeTextures();
  const z = (down: number): number => CORRIDOR_EYE[2] - down;

  const body = new THREE.CapsuleGeometry(PERSON_R, PERSON_H - 2 * PERSON_R, 6, 16);
  const skin = new THREE.MeshStandardMaterial({ color: PERSON_COLOR, roughness: 0.85, metalness: 0 });
  for (const p of PEOPLE_AT) {
    const person = new THREE.Mesh(body, skin);
    person.name = `person${p.down}`;
    person.position.set(p.x, PERSON_H / 2, z(p.down));
    person.castShadow = person.receiveShadow = true;
    corridor.add(person);
  }

  placeHusk(corridor, { x: HUSK_AT.x, z: z(HUSK_AT.down) });
  corridor.add(buildHideSpots([HIDE], tex), buildPage(PAGE, tex));
  return corridor;
}

export default mazeView('figures', CORRIDOR_EYE, CORRIDOR_YAW, CORRIDOR_PITCH, 20, () => buildFigures((root, at) => {
  standHusks(root, CORRIDOR_EYE, [at]);
}));
