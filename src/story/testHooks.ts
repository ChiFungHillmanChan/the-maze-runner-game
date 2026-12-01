import { CONFIG } from '../config';
import type { TestEvent } from '../people/runnerTest';
import { F, mission, type SceneId } from './ids';

// Phase 4's part of the runner test (beat 5): when the post is offered, which scenes a pass plays, and what counts as a fast pass. The test itself (the course, the rules, the run line) is Phase 3's.

const has = (flags: Record<string, number>, flag: string): boolean => Object.hasOwn(flags, flag);

/** Whether Phase 3's post offers the test: once Mara has set it (or the mission is done by other means), and for good after. */
export function offerTest(flags: Record<string, number>): boolean {
  return has(flags, F.test) || has(flags, mission('test'));
}

/** The scenes a pass plays: testPass. The name flash and the name entry are gone (beta stage 01: the terminal names you). */
export function passScenes(): SceneId[] {
  return ['testPass'];
}

/** Whether this is a pass at STORY.fastTest seconds or under. */
export function fastPass(e: TestEvent): boolean {
  return e.kind === 'pass' && e.seconds <= CONFIG.STORY.fastTest;
}
