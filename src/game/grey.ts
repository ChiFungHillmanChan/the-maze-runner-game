import { tr } from '../core/i18n';
import type { TimePoint } from '../core/clock';
import type { SceneSite } from '../story/beat';
import type { LogKind } from '../story/devlog';
import {
  FIVE, GREY_ENTRY, SIT_REACH, firstReached, greyBoxList, greyBoxesNear, greySite, greyWorld, heroSpot, homeSpot, inWorld, isGray, newTrip,
  runSeconds, shutsAt, sitBeside, sixthShown, tripStep, visitStep, type GreyFrom, type GreyGameId, type GreyShape, type GreyTrip,
} from '../story/grey';
import type { BookId } from '../story/ids';
import type { StorySave } from '../story/state';
import { GREY_TEXT } from '../story/script/s5grey';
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

export interface GreyPlay {
  draw(dt: number): void;
  dispose(): void;
}

export interface GreyDeps {
  arcade?(id: GreyGameId, owned: boolean, win: () => void, leave: () => void): GreyPlay;
  release?(): void;
  relock?(): void;
  notify?(note: string): void;
  chime?(): void;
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

/** Facing the protagonist takes precedence over optional play, as before. */
const SIT: Interaction = Object.freeze({ kind: 'story', use: 'greySit', prompt: 'Stay with them', verb: 'Stay' });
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
  private play: GreyPlay | null = null;
  private warned = false;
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
    this.warned = false;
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

  holding(): boolean {
    return this.play !== null;
  }

  /** Anywhere inside a cube you can play. The existing higher-priority offer remains at its hero. */
  anchors(): readonly UseAnchor[] {
    const p = this.deps.player;
    if (this.ended || this.play || !this.inside) return NONE;
    const out: UseAnchor[] = [];
    for (const id of FIVE) {
      const world = greyWorld(id), h = heroSpot(world)!;
      if (this.deps.arcade && inWorld(world, p)) {
        const prompt = [tr('Play'), tr(GREY_TEXT[id].name)].join(' · ');
        out.push({ x: p.x, z: p.z, reach: 1, priority: 1, target: { kind: 'story', use: 'greyPlay', prompt, verb: 'Play' } });
      }
      if (Math.hypot(p.x - h.x, p.z - h.z) <= OFFER_NEAR) out.push({ x: h.x, z: h.z, reach: SIT_REACH, priority: SIT_PRIORITY, target: SIT });
    }
    return out.length > 0 ? out : NONE;
  }

  /** Play never marks a visit or sits. Walking into the cube is enough to mark it. */
  use(t: Interaction, f: StepFrame): boolean {
    if (t.kind !== 'story' || (t.use !== 'greySit' && t.use !== 'greyPlay')) return false;
    if (this.play || this.ended || !this.inside) return true;
    if (t.use === 'greyPlay') {
      const id = FIVE.find(id => inWorld(greyWorld(id), f.player));
      if (id && this.deps.arcade) {
        const grey = this.deps.story.grey;
        this.play = this.deps.arcade(id, !!grey.memories?.includes(id), () => {
          const saved = grey.memories ??= [];
          if (!saved.includes(id)) saved.push(id);
        }, () => {
          this.play?.dispose();
          this.play = null;
          this.deps.relock?.();
        });
        this.deps.release?.();
      }
      return true;
    }
    const w = sitBeside(f.player);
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
    const visit = visitStep(g, p);
    if (visit) {
      const parts = [tr(GREY_TEXT[visit].name), [g.seen.length, FIVE.length].join('/')];
      if (sixthShown(g)) parts.push(tr('Follow the light beyond Pocket Pal.'));
      this.deps.notify?.(parts.join(' · '));
      this.deps.chime?.();
    }
    if (firstReached(g, p)) return this.end('first', greySite('first'));
    const trip = this.tripNow;
    if (!trip) return;
    // A door-tool door stands until a build that runs takes it (§10.2): at a held build (a night with no build) the doors
    // still stand, so its shut moves on to the next build (beta 15d).
    if (trip.from.way === 'door' && !trip.shut && runSeconds(f.tp) >= runSeconds(trip.shutsAt) && this.deps.story.world.doors.length > 0) {
      trip.shutsAt = shutsAt('door', f.tp);
      this.warned = false;
    }
    const left = runSeconds(trip.shutsAt) - runSeconds(f.tp);
    if (!trip.shut && !this.warned && left > 0 && left <= 20) {
      this.warned = true;
      this.deps.notify?.(tr('Closing soon. Go back through or move more than 30 m from the wall.'));
    }
    const open = !trip.shut;
    const e = tripStep(trip, p, f.tp);
    if (open && trip.shut && e === 'none') this.deps.notify?.(tr('The way back is shut. Stay away from the wall.'));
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
    this.play?.draw(realDt);
    this.seconds += realDt;
    this.deps.look?.update(this.deps.eye(), this.shape(), this.seconds);
  }

  dispose(): void {
    this.play?.dispose();
    this.play = null;
    this.deps.look?.dispose();
  }

  private end(id: 'out' | 'stay' | 'first', site: SceneSite): void {
    this.ended = true;
    this.deps.reachEnding(id, site);
  }
}
