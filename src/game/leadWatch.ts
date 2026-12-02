import type { TimePoint } from '../core/clock';
import type { LogKind } from '../story/devlog';
import { leadStep, newLead, type LeadHusk, type LeadPerson, type LeadState } from '../story/lead';
import type { RunSystem, StepFrame } from './system';

// §6's lead (beta 15d, story/lead): each night step, the night's Husks and the people as shown (on stage only) go to the
// tracker, and each lead is logged as `lead` with the person as its subject. A new night starts the tracker afresh.

export interface LeadHost {
  /** The night's Husks as they hunt now. */
  husks(): readonly LeadHusk[];
  /** The people as shown now; `onStage: false` ones (in a bunk, out of the base) are not there to be led from. */
  poses(): readonly (LeadPerson & { readonly onStage?: boolean })[];
  log(kind: LogKind, subject?: string): void;
}

export class LeadWatch implements RunSystem {
  private state: LeadState = newLead();
  private night = -1;
  private readonly people: LeadPerson[] = [];

  constructor(private readonly host: LeadHost) {}

  step(f: StepFrame): void {
    if (f.tp.phase !== 'night') return;
    if (nightOf(f.tp) !== this.night) {
      this.night = nightOf(f.tp);
      this.state = newLead();
    }
    const husks = this.host.husks();
    if (husks.length === 0) return;
    this.people.length = 0;
    for (const p of this.host.poses()) if (p.onStage !== false) this.people.push(p);
    for (const id of leadStep(this.state, husks, this.people)) this.host.log('lead', id);
  }

  dispose(): void {}
}

const nightOf = (tp: TimePoint): number => tp.day;
