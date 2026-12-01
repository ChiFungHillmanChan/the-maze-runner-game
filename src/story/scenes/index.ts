import type { SceneId } from '../ids';
import type { Scene, ThirdScene } from '../scene';
import { ACT1_SCENES } from './act1';
import { ACT2_SCENES } from './act2';
import { ACT34_SCENES } from './act34';
import { NPC_SCENES } from './npc';
import { OPENING_SCENES } from './opening';

/**
 * Every scene, by id, merged from the acts' files. Each act's table is partial, so a missing one shows only as a hole here:
 * `sceneFor` throws on it, and a test pins that every `SceneId` is written. The act files import from `../scene`, which never imports this module, so any of
 * them may be loaded first.
 */
export const SCENES: Partial<Record<SceneId, Scene>> = { ...OPENING_SCENES, ...ACT1_SCENES, ...ACT2_SCENES, ...ACT34_SCENES, ...NPC_SCENES };

/** The written scene for `id`. Every id has one; an id with none is a mistake, so it throws. The trailer and the arrival have third tracks. */
export function sceneFor(id: 'trailer' | 'arrival'): ThirdScene;
export function sceneFor(id: SceneId): Scene;
export function sceneFor(id: SceneId): Scene {
  const scene = SCENES[id];
  if (!scene) throw new Error(`no scene is written for "${id}"`);
  return scene;
}
