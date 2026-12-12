import type { AudioEngine } from '../audio/audio';
import type { StoryPropsView } from '../render/storyProps';
import { AXE_SPOT, CASE_SPOT } from '../story/beats/lift';
import { CHAIN_AT, LIFT_CONTACT, LIFT_DURATION, type LiftEvent } from '../story/lift';

/** A single presentation clock. A second use can interrupt the recovery, never cancel an accepted impact. */
export class LiftActions {
  event: LiftEvent | null = null;
  seconds = 0;

  constructor(
    private readonly props: Pick<StoryPropsView, 'holdLift' | 'liftImpact' | 'updateLift'>,
    private readonly audio: Pick<AudioEngine, 'tool'>,
    private readonly reduced: () => boolean,
  ) {}

  /** Where a stationary figure turns during the gesture. Never turn the actual player or camera. */
  get target() {
    const e = this.event;
    if (!e || e.action === 'work') return null;
    if (e.action === 'take') return e.item === 'bram' ? AXE_SPOT : CASE_SPOT;
    return e.action === 'glass' ? CASE_SPOT : CHAIN_AT;
  }

  start(event: LiftEvent): void {
    if (this.event && this.seconds < LIFT_CONTACT) this.contact(this.event);
    this.event = event;
    this.seconds = 0;
    if (event.action === 'release' || event.action === 'glass') {
      this.props.holdLift(event.action, event.action === 'release' && event.thick);
    }
  }

  update(dt: number): void {
    this.props.updateLift(dt);
    const event = this.event;
    if (!event) return;
    const before = this.seconds;
    this.seconds += dt;
    if (before < LIFT_CONTACT && this.seconds >= LIFT_CONTACT) this.contact(event);
    if (this.seconds >= LIFT_DURATION) this.event = null;
  }

  private contact(event: LiftEvent): void {
    if (event.action === 'work') return; // A breakable or tree already sounds at the work site.
    if (event.action === 'take') {
      this.audio.tool('take', event.item === 'bram' ? AXE_SPOT : CASE_SPOT);
      return;
    }
    this.props.liftImpact(event.action, 'thick' in event && event.thick, this.reduced());
    this.audio.tool(event.action, event.action === 'glass' ? CASE_SPOT : CHAIN_AT);
  }
}
