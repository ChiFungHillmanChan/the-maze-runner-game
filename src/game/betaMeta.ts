import type { ViewSetting } from '../core/save';

// The meta events the page sees, not the run (beta S16): the View setting is changed in the settings panel, which
// outlives every run, so the page tells the run's dev log of a switch. The game itself never reads the View setting
// here: only chaseWanted() and bodyComing() do.

/** What a switch is told to: the run's dev log (game/betaLog). */
export interface MetaLog {
  meta(kind: 'view_first' | 'view_third'): void;
}

/** Remembers the View setting the page last saved, and tells the run's log when it changes. */
export class ViewWatch {
  constructor(private was: ViewSetting) {}

  /** The settings were saved with view `v`: a switch from the last is view_first or view_third in `log` (none: no run). */
  saw(v: ViewSetting, log: MetaLog | null): void {
    if (v !== this.was) log?.meta(v === 'first' ? 'view_first' : 'view_third');
    this.was = v;
  }
}
