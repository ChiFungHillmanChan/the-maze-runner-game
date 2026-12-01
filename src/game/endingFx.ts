import type { AudioEngine } from '../audio/audio';
import type { FlatWalls } from '../render/flatWalls';
import type { PropView } from '../story/beat';
import {
  NO_SCREENS, binCount, binDress, fxProgress, fxScreens, type EndingFx, type FxActive, type FxScreens,
} from '../story/endingFx';
import type { EndingFxView } from '../ui/endingFx';
import type { FxCue } from './cutscene';
import type { RunSystem } from './system';

// The endings' effects in the run (beta stage 11): what an ending's scene turned on with its `fx` cues (story/endingFx),
// kept until it turns them off or the scene ends (CutscenePlayer: `fx(null)`), and drawn each frame: the special screens
// (ui/endingFx), the stuck buffer and MAZE!!'s tune (audio), the frame held still (Game skips its render: `frozen`), No
// Walls' walls (render/flatWalls) and Recycle Bin's beds (`dress`, over the story's props). Nothing on while no scene
// plays, but the flat day's walls, which are the story's (story/noWalls flatDay) all day 6.

export interface EndingFxDeps {
  /** The screens, or null in a run with no DOM (tests). */
  view: Pick<EndingFxView, 'show' | 'hide' | 'dispose'> | null;
  audio: Pick<AudioEngine, 'stuck' | 'tune'>;
  /** The playing scene's time, or null with none (CutscenePlayer.sceneTime). */
  sceneTime(): number | null;
  /** No Walls' walls, or null in a run with no maze drawn. */
  walls: Pick<FlatWalls, 'set'> | null;
  /** The flat day, now (story/noWalls flatDay): the walls are down. */
  flatDay(): boolean;
  /** Where you stand: the bin empties toward you. */
  player: { readonly x: number; readonly z: number };
}

export class EndingFxSystem implements RunSystem {
  private active: FxActive = {};
  private shown: FxScreens = NO_SCREENS;
  private stuckOn = false;
  private tuneOn = false;
  /** The sleepers the story showed last: Recycle Bin's count, taken as its bar goes up. */
  private sleepers = 0;
  private items = binCount(0);

  constructor(private readonly d: EndingFxDeps) {}

  /** An `fx` cue passed (the scene's time now), or null: the scene ended, every effect down. */
  cue(c: FxCue | null): void {
    if (c === null) {
      this.active = {};
      return;
    }
    if (c.fx === 'bar' && c.state !== 'off') this.items = binCount(this.sleepers);
    this.active = { ...this.active, [c.fx]: { state: c.state, at: c.t, over: c.over ?? 0 } };
  }

  private on(fx: EndingFx): boolean {
    const a = this.active[fx];
    return a !== undefined && a.state !== 'off';
  }

  /** The frame is held still: Game draws nothing new, so the canvas keeps the last frame drawn. */
  get frozen(): boolean {
    return this.on('freeze');
  }

  /** The walls are down for the player's boxes: the flat day, and No Walls' restore until its walls rise. */
  get flat(): boolean {
    return this.d.flatDay() || this.active.walls?.state === 'down';
  }

  /** The walls' level: 0 down, 1 standing, rising as the restore's cue runs. */
  private wallLevel(t: number): number {
    const w = this.active.walls;
    if (w?.state === 'down') return 0;
    if (w?.state === 'rise') return fxProgress(w, t);
    return this.d.flatDay() ? 0 : 1;
  }

  /** The story's props as the bin leaves them: its beds and sleepers going one by one, toward you. */
  dress(props: readonly PropView[]): readonly PropView[] {
    this.sleepers = 0;
    for (const p of props) if (p.id === 'sleeper') this.sleepers++;
    const beds = this.active.beds;
    if (!beds || beds.state === 'off') return props;
    return binDress(props, fxProgress(beds, this.d.sceneTime() ?? beds.at + beds.over), this.d.player);
  }

  draw(): void {
    const t = this.d.sceneTime() ?? 0;
    const s = Object.keys(this.active).length === 0 ? NO_SCREENS : fxScreens(this.active, t, { items: this.items });
    if (s !== this.shown) {
      if (s === NO_SCREENS) this.d.view?.hide();
      else this.d.view?.show(s);
      this.shown = s;
    }
    const stuck = this.on('stuck'), tune = this.on('tune');
    if (stuck !== this.stuckOn) this.d.audio.stuck((this.stuckOn = stuck));
    if (tune !== this.tuneOn) this.d.audio.tune((this.tuneOn = tune));
    this.d.walls?.set(this.wallLevel(t));
  }

  dispose(): void {
    this.active = {};
    if (this.stuckOn) this.d.audio.stuck((this.stuckOn = false));
    if (this.tuneOn) this.d.audio.tune((this.tuneOn = false));
    this.d.view?.dispose();
  }
}
