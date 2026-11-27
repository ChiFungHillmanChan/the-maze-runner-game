import { CONFIG } from '../config';
import type { TestEvent } from '../people/runnerTest';
import type { StoryInput } from './beat';
import { F, mission, type SceneId } from './ids';

// Phase 4's part of the runner test (beat 5): when the post is offered, when the name is asked for, which scenes a
// pass plays, and what counts as a fast pass. The test itself (the course, the rules, the run line) is Phase 3's.

const has = (flags: Record<string, number>, flag: string): boolean => Object.hasOwn(flags, flag);

/** Whether Phase 3's post offers the test: once Mara has set it (or the mission is done by other means), and for good after. */
export function offerTest(flags: Record<string, number>): boolean {
  return has(flags, F.test) || has(flags, mission('test'));
}

/**
 * Whether this step's inputs bring the name flash ahead of the test: a sprint slam in the base while you have no name.
 * A step that also holds the test's pass belongs to the pass, since the finish is itself a slam.
 */
export function earlyFlash(named: boolean, inputs: readonly StoryInput[]): boolean {
  if (named) return false;
  if (inputs.some((i) => i.kind === 'test' && i.e.kind === 'pass')) return false;
  return inputs.some((i) => i.kind === 'slam' && i.inBase);
}

/** The scenes a pass plays: with no name the flash then the welcome (the beat cues the name entry between them), else testPass. */
export function passScenes(named: boolean): SceneId[] {
  return named ? ['testPass'] : ['nameFlash', 'welcome'];
}

/** Whether this is a pass at STORY.fastTest seconds or under. */
export function fastPass(e: TestEvent): boolean {
  return e.kind === 'pass' && e.seconds <= CONFIG.STORY.fastTest;
}
