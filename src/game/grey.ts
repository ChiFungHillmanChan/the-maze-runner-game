import type { TimePoint } from '../core/clock';
import type { SceneSite } from '../story/beat';
import type { LogKind } from '../story/devlog';
import {
  FIVE, GREY_ENTRY, SIT_REACH, firstReached, greyBoxList, greyBoxesNear, greySite, greyWorld, heroSpot, homeSpot, isGray, newTrip,
  runSeconds, shutsAt, sitBeside, sixthShown, tripStep, visitStep, type GreyFrom, type GreyShape, type GreyTrip,
} from '../story/grey';
import type { BookId } from '../story/ids';
import type { StorySave } from '../story/state';
import { CLIMB_UI } from '../story/script/s18';
import type { WallBox } from './collision';
import type { Interaction, UseAnchor } from './interact';
import type { PlayerState } from './player';
import type { RunSystem, StepFrame } from './system';

// The grey zone in the run (beta stage 09, spec §10.1, §12.3): the system that puts you out there and watches what you
// do. Stage 08 calls enterGrey(from) as you go through an open outer-wall hole or a door-tool door on the outer wall;
// you stand on the grey's floor, the wall behind you, the opening in it. From then on, each step:
// - through the opening while it is open: home, back at the spot you left from (the dev's log has `gray`);
// - the opening shutting while you stand within 30 m of the wall, or coming back to the wall once it is shut: Off the
//   Map (logged `gray` too: S4.0's gray_return answers it at the next dusk, after the rollback);
// - walking into one of the five worlds sees it (the run's save, story/greySave); all five seen and none sat with, the
//   sixth is there; three steps through MAZE!! is The First Game; Use beside a protagonist is Sit: Keep Them Company.
// Game swaps in the zone's collision (`boxes`), light and look while you are in it (isGray). The rules are pure
// (story/grey); this holds only the trip and the latch that keeps an ending from being reached twice.

/** What the zone's look is told each drawn frame: where the eye is, and the zone's shape (render/grey GreyView). */
export interface GreyLook {
  update(eye: Readonly<{ x: number; y: number; z: number }>, shape: Readonly<GreyShape>, seconds: number): void;
  dispose(): void;
}

export interface GreyDeps {
  player: PlayerState;
  timePoint(): TimePoint;
  /** The run's story block: its `grey` block is the worlds seen (read and written each step). */
  story: StorySave;
  /** The dev's log (BetaLog.logEvent). */
  log(kind: LogKind, subject?: string, place?: string): void;
  /** An ending reached out here, and where its scene is filmed (Game.reachEnding). */
  reachEnding(id: BookId, site: SceneSite): void;
  /** Where this frame is drawn from (the camera), for the look. */
  eye(): Readonly<{ x: number; y: number; z: number }>;
  /** The zone's look; none in a test or before the scene is made. */
  look: GreyLook | null;
}

/** Sit, as S18 words it (`climb.sit`), offered as a story use this system answers before the story's own. */
const SIT: Interaction = Object.freeze({ kind: 'story', use: 'greySit', ...CLIMB_UI.sit });
/** A protagonist's Sit is offered from this near: well past its reach, so it is in the anchors before you are there. */
const OFFER_NEAR = 20;
const SIT_PRIORITY = 3;
const NONE: readonly UseAnchor[] = Object.freeze([]);
/** The shape with no trip (a reload, a dev's jump out): the hole shut, as the wall stands after a hotfix. */
const SHUT: GreyShape = Object.freeze({ way: 'hole', shut: true, sixth: false });

export class GreySystem implements RunSystem {
  private tripNow: GreyTrip | null = null;
  /** An ending was reached out here: nothing more is, until you are back in the maze. */
  private ended = false;
  private seconds = 0;
  /** The zone's boxes for the shape they were made for (its key): made again only when the shape changes. */
  private list: WallBox[] = [];
  private listKey = '';

  constructor(private readonly deps: GreyDeps) {}

  /** The trip under way (null when you are not out, or came out with none). */
  get trip(): Readonly<GreyTrip> | null {
    return this.tripNow;
  }

  /** You are out in the grey now. */
  get inside(): boolean {
    return isGray(this.deps.player.x, this.deps.player.z);
  }

  /**
   * Out through an opening in the outer wall (stage 08's call): you stand on the grey at GREY_ENTRY, facing away from the
   * wall, and the trip begins. `from` is the maze-side spot just inside the opening, facing out; `shutsAt`, when the
   * opening's end is known otherwise than by its way (story/grey shutsAt).
   */
  enterGrey(from: GreyFrom, shutsAt?: TimePoint): void {
    this.tripNow = newTrip(from, this.deps.timePoint(), shutsAt);
    this.ended = false;
    Object.assign(this.deps.player, { x: GREY_ENTRY.x, z: GREY_ENTRY.z, yaw: GREY_ENTRY.yaw, pitch: 0 });
  }

  /** The zone's shape now: the trip's opening (shut with none) and whether MAZE!! is there. */
  shape(): GreyShape {
    const t = this.tripNow, sixth = sixthShown(this.deps.story.grey);
    return t ? { way: t.from.way, shut: t.shut, sixth } : sixth ? { ...SHUT, sixth } : SHUT;
  }

  /** The zone's collision near (x, z) (Game's while you are in it), the shape of a BoxSource. */
  readonly boxes = (x: number, z: number): WallBox[] => {
    const s = this.shape(), key = `${s.way}${s.shut}${s.sixth}`;
    if (key !== this.listKey) {
      this.list = greyBoxList(s);
      this.listKey = key;
    }
    return greyBoxesNear(this.list, x, z);
  };

  /** Sit beside each protagonist near you. */
  anchors(): readonly UseAnchor[] {
    const p = this.deps.player;
    if (this.ended || !this.inside) return NONE;
    const out: UseAnchor[] = [];
    for (const id of FIVE) {
      const h = heroSpot(greyWorld(id))!;
      if (Math.hypot(p.x - h.x, p.z - h.z) <= OFFER_NEAR) out.push({ x: h.x, z: h.z, reach: SIT_REACH, priority: SIT_PRIORITY, target: SIT });
    }
    return out.length > 0 ? out : NONE;
  }

  /** Sit: Keep Them Company, beside the protagonist you are at. Any other use is not this system's. */
  use(t: Interaction, f: StepFrame): boolean {
    if (t.kind !== 'story' || t.use !== 'greySit') return false;
    const w = this.ended || !this.inside ? null : sitBeside(f.player);
    if (!w) return true; // offered out here only: nobody else answers it
    this.deps.story.grey.sat = true;
    this.end('stay', greySite('stay', w));
    return true;
  }

  step(f: StepFrame): void {
    const p = f.player;
    if (!isGray(p.x, p.z)) {
      // Back in the maze, or never out (a reload wakes you in your room): no trip, and the latch is off.
      this.tripNow = null;
      this.ended = false;
      return;
    }
    if (this.ended) return;
    const g = this.deps.story.grey;
    visitStep(g, p);
    if (firstReached(g, p)) return this.end('first', greySite('first'));
    const trip = this.tripNow;
    if (!trip) return;
    // A door-tool door stands until a build that runs takes it (§10.2): at a held build (a night with no build) the doors
    // still stand, so its shut moves on to the next build (beta 15d).
    if (trip.from.way === 'door' && !trip.shut && runSeconds(f.tp) >= runSeconds(trip.shutsAt) && this.deps.story.world.doors.length > 0) {
      trip.shutsAt = shutsAt('door', f.tp);
    }
    const e = tripStep(trip, p, f.tp);
    if (e === 'home') {
      this.deps.log('gray', 'home', trip.from.way);
      Object.assign(p, homeSpot(trip.from));
      this.tripNow = null;
    } else if (e === 'out') {
      this.deps.log('gray', 'out', trip.from.way);
      this.end('out', greySite('out'));
    }
  }

  draw(_dt: number, realDt: number): void {
    this.seconds += realDt;
    this.deps.look?.update(this.deps.eye(), this.shape(), this.seconds);
  }

  dispose(): void {
    this.deps.look?.dispose();
  }

  private end(id: 'out' | 'stay' | 'first', site: SceneSite): void {
    this.ended = true;
    this.deps.reachEnding(id, site);
  }
}
