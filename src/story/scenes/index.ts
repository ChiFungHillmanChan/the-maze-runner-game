import type { SceneId } from '../ids';
import { placeholderScene, type Scene } from '../scene';
import { ACT1_SCENES } from './act1';
import { ACT2_SCENES } from './act2';
import { ACT34_SCENES } from './act34';
import { NPC_SCENES } from './npc';
import { OPENING_SCENES } from './opening';

/**
 * Every scene, by id, merged from the acts' files. Each scene task annotates its own export. A scene not written yet is
 * absent (`sceneFor` stands one in). The act files import from `../scene`, which never imports this module, so any of
 * them may be loaded first.
 */
export const SCENES: Partial<Record<SceneId, Scene>> = { ...OPENING_SCENES, ...ACT1_SCENES, ...ACT2_SCENES, ...ACT34_SCENES, ...NPC_SCENES };

/** The written scene, or a placeholder while it is not written. */
export function sceneFor(id: SceneId): Scene {
  return SCENES[id] ?? placeholderScene(id);
}
