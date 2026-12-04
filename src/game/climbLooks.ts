import type * as THREE from 'three';
import type { World } from '../core/world';
import { raiseFinished, type MazeMeshes } from '../render/maze';
import { FloatNotesView } from '../render/floatNotes';
import { TopFixesView } from '../render/topFixes';
import type { StoryRules } from '../story/beat';
import { hasEnding, type EndingsBook } from '../story/book';
import type { DevSave } from '../story/devlog';
import { floatNotes } from '../story/floatNotes';
import { isRaised, ladderStep } from '../story/ladder';
import type { StorySave } from '../story/state';
import type { RunSystem } from './system';
import { liftOf } from './climb';

// The climb's looks each drawn frame (beta stage 05): the finished walls raised by the ladder's first fix, the spikes
// and the air wall round you while you are up, and the floating dev notes while you are on a top (never while a scene
// films). Game registers it as a run system; it reads the story's rules, the save and the dev's memory, and writes
// only render objects.

export interface ClimbLooksDeps {
  scene: THREE.Object3D;
  world: World;
  seed: number;
  maze: MazeMeshes;
  player: { x: number; z: number };
  story: StorySave;
  dev(): Readonly<DevSave>;
  rules(): Readonly<StoryRules>;
  book(): EndingsBook;
  /** A scene films, or the view is otherwise not the player's: no notes. */
  filming(): boolean;
}

/** Up this high the ladder's fixes on the tops are worth drawing (near the rim, or on a top). */
const NEAR_RIM = 20;

export class ClimbLooks implements RunSystem {
  private readonly notes: FloatNotesView;
  private readonly fixes: TopFixesView;
  private readonly pose: number[] = [];

  constructor(private readonly d: ClimbLooksDeps) {
    this.notes = new FloatNotesView(d.scene);
    this.fixes = new TopFixesView(d.scene);
  }

  draw(): void {
    const d = this.d, rules = d.rules(), step = ladderStep(d.dev()), raised = isRaised(step), p = d.player;
    raiseFinished(d.maze, raised);
    const bench = d.story.climbKept.bench, first = hasEnding(d.book(), 'first');
    const key = `${bench ? `${bench.x},${bench.z}` : '-'}|${first ? 1 : 0}`;
    this.notes.update(rules.top != null && !d.filming(), key, () => floatNotes(d.world, d.seed, bench, first));
    this.fixes.update(liftOf(rules) > NEAR_RIM, step, { layout: d.world, pose: this.pose, raised, pads: [] }, p.x, p.z);
  }

  dispose(): void {
    this.notes.dispose();
    this.fixes.dispose();
  }
}
