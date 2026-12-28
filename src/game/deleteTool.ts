import type { SleeperTarget } from '../story/sleeperShots';
import type { TimePoint } from '../core/clock';
import { BASE_SOLIDS } from '../core/baseLayout';
import { segmentClear } from '../core/los';
import type { Walls } from '../core/grid';
import type { NpcId } from '../people/cast';
import type { HuskOwner } from '../people/husks';
import type { PeopleSave } from '../people/state';
import type { HuskView } from '../story/beat';
import {
  applyDeletions, deleteName, deletedNames, isDeleted, nobodyLeft, spendShot, type ToolSave,
} from '../story/deleteTool';
import type { LogKind } from '../story/devlog';
import { aimAt, aimRay, GUN_RANGE, rayFrom, type Ray, type ShotTarget } from '../story/gun';
import { huskName } from '../story/huskNames';
import type { BookId } from '../story/ids';
import { TOOL_UI } from '../story/script/s18tools';
import { ToolHud, type ToolView } from '../ui/toolHud';
import { setDeleted } from '../ui/scrub';
import { sightClear } from './chase';
import type { PlayerState } from './player';
import type { RunSystem, StepFrame } from './system';

// The delete tool in hand (beta stage 10, §10.6): carried while you walk, never the old gun's freeze at the exit. Once
// the box has given it (story/beats/gunBox), X (or the touch Raise) raises it and lowers it; raised, a click (or the
// touch Delete) fires: one of its twenty shots, and whatever the ring is on, within GUN_RANGE and in sight, is deleted
// for good. A person on the roster in sight (not the unnamed character, who has no name to lose) or a night Husk (its
// owner's name: Remy for NPC_10). A deletion goes on the run's tool (StorySave.tool, carried by every rollback), then on
// the people block (the roster's empty pin, the `deleted.<name>` flag: story/deleteTool applyDeletions), the night
// (that Husk sinks), the dev's log (`delete`, rule P18's patch at the build) and every text shown (ui/scrub). The tenth
// is Nobody Left. Game builds it after the cast and steps it each step of play; it is not saved but for the tool's
// block, so a reload starts with the tool lowered.

/** The run's parts the tool reads and acts on. */
export interface ToolHost {
  tool: ToolSave;
  people: PeopleSave;
  player: PlayerState;
  timePoint(): TimePoint;
  /** The night's Husks out now, their size, their sinking (NightFlow), and the walls a shot cannot pass. */
  night: { views(): readonly HuskView[]; lookOf(id: number): { size: number }; sinkAway(id: number): void; readonly walls: Walls };
  /** Whose Husk `id` is this run (HuskSystem.ownerOf). */
  ownerOf(id: number): HuskOwner | null;
  /** Beta 15e: `_cut/`'s sleepers in sight now (story/sleeperShots sleepersInSight; none above ground). */
  sleepers?(): readonly SleeperTarget[];
  /** The line through the middle of the picture last drawn, where the ring stands (none: your own eye's). */
  ring?(): Ray;
  /** The people as they stand now (PeopleSystem.poses). */
  poses(): readonly { id: NpcId; x: number; z: number }[];
  /** The unnamed character's actor (CastSystem.isUnnamed): no name of their own to delete. */
  isUnnamed(id: NpcId): boolean;
  /** The dev's log (BetaLog.logEvent). */
  log(kind: LogKind, subject: string): void;
  /** The roster changed (CastSystem.refresh): faces and the board. */
  rosterChanged(): void;
  /** The shot's sound, where the tool is. */
  sound(at: { x: number; z: number }): void;
  reachEnding(id: BookId): void;
  /** Play holds the tool down: a scene, a talk, a panel or the journal, the call ring, the keypad, the gun's stand. */
  blocked(): boolean;
  uiRoot: HTMLElement;
  touch(): boolean;
  notify(text: string): void;
}

export class ToolSystem implements RunSystem {
  /** The HUD (none on a root with no document: a test's stand-in for the run UI). */
  readonly hud: ToolHud | null;
  /** Raised now. Not saved: a reload starts with the tool lowered. */
  private up = false;
  /** Whose name the ring is on now, for the HUD. */
  private aim = '';
  private readonly targets: ShotTarget[] = [];
  /** Heard with each name deleted (who, and the names now blanked): later stages' and tests' hook. */
  onDelete: ((who: HuskOwner) => void) | null = null;

  constructor(private readonly host: ToolHost) {
    this.hud = host.uiRoot.ownerDocument ? new ToolHud(host.uiRoot) : null;
    // A run that starts with names deleted (a rollback, a reload) has them blanked and off the people block at once.
    if (applyDeletions(host.people, host.tool)) host.rosterChanged();
    setDeleted(deletedNames(host.tool));
  }

  /** The tool is up. */
  get raised(): boolean {
    return this.up;
  }

  step(f: StepFrame): void {
    const h = this.host, tool = h.tool;
    // Each step: a rollback's people block, from this morning, may not have today's deletions yet.
    if (applyDeletions(h.people, tool)) h.rosterChanged();
    const taps = this.hud?.take() ?? { toggle: false, fire: false };
    const free = tool.taken && !h.blocked();
    if (!free) {
      this.up = false;
      this.aim = '';
      this.hud?.show(null);
      return;
    }
    if (f.input.tool || taps.toggle) this.up = !this.up;
    let target: ShotTarget | null = null;
    if (this.up) {
      const p = h.player;
      target = this.ringOn(p);
      if ((f.input.fire || taps.fire) && spendShot(tool)) {
        h.sound({ x: p.x, z: p.z });
        if (target) this.hit(target, f.tp.day);
        else h.notify(TOOL_UI.miss); // seventeen shots at fences and walls said nothing (blind play, round 5)
        target = this.ringOn(p);
      }
    }
    this.aim = target ? this.nameOf(target) : '';
    const view: ToolView = { raised: this.up, shots: tool.shots, aim: this.aim, touch: h.touch() };
    this.hud?.show(view);
  }

  /**
   * What the ring is on: along the line through the middle of the picture, from you on. The chase looks down from over
   * your head, so your own eye's line passed over the head of whoever stood 5 m off in the ring (blind play, round 7).
   */
  private ringOn(p: PlayerState): ShotTarget | null {
    const ring = this.host.ring?.();
    return aimAt(ring ? rayFrom(ring, p.x, p.z) : aimRay(p.x, p.z, p.yaw, p.pitch), this.inSight(p), GUN_RANGE);
  }

  /** The people and Husks a shot can meet now: named, not deleted, with no wall or building between. */
  private inSight(p: PlayerState): ShotTarget[] {
    const h = this.host, out = this.targets, walls = h.night.walls;
    out.length = 0;
    const clear = (x: number, z: number): boolean => segmentClear(walls, p.x, p.z, x, z) && sightClear(p.x, p.z, x, z, BASE_SOLIDS);
    for (const v of h.night.views()) {
      const owner = h.ownerOf(v.id);
      if (owner === null || isDeleted(h.tool, owner) || !clear(v.x, v.z)) continue;
      out.push({ kind: 'husk', id: v.id, x: v.x, z: v.z, size: h.night.lookOf(v.id).size });
    }
    for (const s of h.poses()) {
      if (h.isUnnamed(s.id) || isDeleted(h.tool, s.id) || !clear(s.x, s.z)) continue;
      out.push({ kind: 'person', id: s.id, x: s.x, z: s.z });
    }
    // Beta 15e: the sleepers below, their line through `_cut/`'s walls checked already; aimed at as a Husk standing there.
    for (const s of h.sleepers?.() ?? []) if (!isDeleted(h.tool, s.owner)) out.push({ kind: 'husk', id: s.husk, x: s.x, z: s.z, size: 1 });
    return out;
  }

  private ownerOf(t: ShotTarget): HuskOwner | null {
    return t.kind === 'person' ? t.id : this.host.ownerOf(t.id);
  }

  /** The name a target goes by: a person's, or a Husk's owner's (Remy for NPC_10). */
  private nameOf(t: ShotTarget): string {
    const who = this.ownerOf(t);
    return who === null ? '' : huskName(who);
  }

  /** A hit: the name deleted everywhere; the tenth is Nobody Left. */
  private hit(t: ShotTarget, day: number): void {
    const h = this.host, who = this.ownerOf(t);
    if (who === null || !deleteName(h.tool, who, day)) return;
    if (t.kind === 'husk') h.night.sinkAway(t.id);
    applyDeletions(h.people, h.tool);
    setDeleted(deletedNames(h.tool));
    h.log('delete', who);
    h.notify(TOOL_UI.gone.replace('{name}', huskName(who))); // it went without a word (blind play, round 7)
    h.rosterChanged();
    this.onDelete?.(who);
    if (nobodyLeft(h.tool)) h.reachEnding('clear');
  }

  dispose(): void {
    this.hud?.dispose();
    setDeleted([]);
  }
}
