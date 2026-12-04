import type { SceneId } from '../ids';
import type { Scene } from '../scene';
import { ACT1_SCENES } from './act1';
import { ACT2_SCENES } from './act2';
import { ACT34_SCENES } from './act34';
import { BOX_SCENES } from './box';
import { ENDING_CARD_SCENES } from './endingCards';
import { ENDINGS_DEV_SCENES } from './endingsDev';
import { ENDINGS_STAY_SCENES } from './endingsStay';
import { ENDINGS_A_SCENES } from './endingsA'; // beta stage 11: the Up, Down and Out endings' own scenes, over their placeholders
import { ENDINGS_IN_SCENES } from './endingsIn';
import { ENDINGS_OUT_SCENES } from './endingsOut';
import { GUN_SCENES } from './gun';
import { LIFT_SCENES } from './lift';
import { NPC_SCENES } from './npc';
import { OPENING_SCENES } from './opening';

/**
 * Every scene, by id, merged from the acts' files. Each act's table is partial, so a missing one shows only as a hole here:
 * `sceneFor` throws on it, and a test pins that every `SceneId` is written. The act files import from `../scene`, which never imports this module, so any of
 * them may be loaded first.
 */
export const SCENES: Partial<Record<SceneId, Scene>> = {
  ...OPENING_SCENES, ...ACT1_SCENES, ...ACT2_SCENES, ...ACT34_SCENES, ...BOX_SCENES, ...GUN_SCENES, ...NPC_SCENES, ...LIFT_SCENES,
  // The old endings' movies (stage 10; retired, kept as the dev tools' films) and the beta's ending scenes (beta stage
  // 01's placeholders) are lists, one scene each: here by their ids.
  ...Object.fromEntries([...ENDINGS_OUT_SCENES, ...ENDINGS_IN_SCENES, ...ENDING_CARD_SCENES].map((s): [SceneId, Scene] => [s.id, s])),
  // Beta stage 12: the Stay and Dev endings' scenes, in place of their placeholder cards.
  ...Object.fromEntries([...ENDINGS_STAY_SCENES, ...ENDINGS_DEV_SCENES].map((s): [SceneId, Scene] => [s.id, s])),
  // Beta stage 11: the Up, Down and Out endings' scenes, in place of their placeholder cards.
  ...Object.fromEntries(ENDINGS_A_SCENES.map((s): [SceneId, Scene] => [s.id, s])),
};

/** The written scene for `id`. Every id has one; an id with none is a mistake, so it throws. */
export function sceneFor(id: SceneId): Scene {
  const scene = SCENES[id];
  if (!scene) throw new Error(`no scene is written for "${id}"`);
  return scene;
}
