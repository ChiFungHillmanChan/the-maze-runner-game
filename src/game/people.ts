import type * as THREE from 'three';
import type { TimePoint } from '../core/clock';
import { PeopleSim } from '../people/sim';
import type { CharacterKit } from '../render/characters';
import { PeopleView } from '../render/people';
import type { Tier } from '../render/quality';
import type { RunSystem, StepFrame } from './system';

/** What the people need of a run (Game). */
export interface PeopleHost {
  readonly seed: number;
  /** The run's scene, which the figures join, and the camera they are seen through. */
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  /** The characters, loading since the page opened (ruling C8). The figures join once they are in; a failure leaves none. */
  readonly characters: Promise<CharacterKit>;
  /** Compiles every material in the scene (Game.compileAll), so the figures' first sight doesn't stall. */
  compile(): void;
  /** The clock's time now. */
  timePoint(): TimePoint;
  /** Game seconds per real second (Game.timeScale): a step's dt is real seconds. */
  timeScale(): number;
  /** The graphics tier the view draws at. */
  tier(): Tier;
  /** Where the player stands. */
  readonly player: { readonly x: number; readonly z: number };
}

/**
 * The people as a run system: the pure sim (people/sim) steps with the run, and the figures (render/people) draw what
 * it says. It adds no collision (ruling C2: people are not solid).
 */
export class PeopleSystem implements RunSystem {
  readonly sim: PeopleSim;
  readonly view = new PeopleView();
  private ended = false;

  constructor(private readonly host: PeopleHost) {
    this.sim = new PeopleSim(host.seed);
    host.scene.add(this.view);
    // A failed load is logged once, where it started (main.ts); the run plays on without figures.
    host.characters.then((kit) => {
      if (this.ended) return;
      this.view.setKit(kit);
      host.compile();
    }, () => {});
  }

  step(f: StepFrame): void {
    this.sim.step(f.tp, f.dt * this.host.timeScale(), f.player);
  }

  /**
   * Draws with the frame's real seconds, so the figures move even while time stands still (C1). A clock that moved
   * with no step since (a wake under the black, a debug jump while paused, the frames before the first step) is a jump
   * for the sim, so the figures always stand where the clock says.
   */
  draw(_dt: number, realDt: number): void {
    const tp = this.host.timePoint(), last = this.sim.time;
    if (!last || last.day !== tp.day || last.phase !== tp.phase || last.t !== tp.t) this.sim.step(tp, 0, this.host.player);
    this.view.update(this.sim.poses, this.host.camera, realDt, this.host.tier());
  }

  dispose(): void {
    this.ended = true;
    // Out of the scene first: the run's scene disposal frees every geometry it holds, the figures' shared buffers too.
    this.view.removeFromParent();
    this.view.dispose();
  }
}
