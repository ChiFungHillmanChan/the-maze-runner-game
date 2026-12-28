import type * as THREE from 'three';
import type { TimePoint } from '../core/clock';
import { ChalkTrailView } from '../render/chalkTrail';
import type { StoryHud } from '../story/beat';
import { lightOf } from './mazeWalk';
import type { RunSystem, StepFrame } from './system';

/** The floor lies in the walls' shade: chalk as white as paper would shine there. */
const DULL = 0.75;

/** Seconds between two tries to have the dev speak of the chalk, while you walk along it: they may be in the middle of something. */
const ASK_EVERY = 3;

/** Kit's chalk to the first name's thing (story/beats/lostName), on the maze's floor while the story says it is there. */
export class ChalkTrail implements RunSystem {
  private readonly view: ChalkTrailView;
  private tp: TimePoint | null = null;
  private ask = 0;

  /** `onto` is called while the player walks along the chalk to the thing, the first arrow on. */
  constructor(scene: THREE.Object3D, private readonly hud: () => StoryHud | null | undefined, private readonly onto?: () => void) {
    this.view = new ChalkTrailView(scene);
  }

  step(f: StepFrame): void {
    this.tp = f.tp;
    const lost = this.hud()?.lost;
    if (lost?.stage !== 'seek' || !lost.onChalk || !lost.chalk) return void (this.ask = 0);
    if ((this.ask -= f.dt) > 0) return;
    this.ask = ASK_EVERY;
    this.onto?.();
  }

  draw(): void {
    const lost = this.hud()?.lost;
    this.view.update(lost && lost.stage !== 'home' ? lost.chalk : null, DULL * (this.tp ? lightOf(this.tp) : 1));
  }

  dispose(): void {
    this.view.dispose();
  }
}
