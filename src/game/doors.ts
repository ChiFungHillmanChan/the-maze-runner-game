import type { AudioEngine } from '../audio/audio';
import type { TimePoint } from '../core/clock';
import type { RunState } from '../core/rules';
import { coreDoorPoseAt, wallsAt } from '../core/timeline';
import type { World } from '../core/world';
import type { ExitProp } from '../render/props';
import type { NightFlow } from './nightFlow';

/** Real seconds the exit door takes to sink once the code is right. */
const DOOR_OPEN_SECONDS = 2;

const smoothstep = (u: number): number => u * u * (3 - 2 * u);

/** What the doors touch of the run. */
export interface DoorHost {
  readonly world: World;
  readonly run: RunState;
  readonly night: NightFlow;
  readonly exitProp: ExitProp;
  readonly audio: AudioEngine;
  /** Real seconds of play (Game's viewSeconds), the clock the core door sinks by. */
  viewSeconds(): number;
  /** The game time now. */
  timePoint(): TimePoint;
  notify(text: string): void;
  /** The exit door is down: the run is won. */
  won(): void;
}

/** The run's two doors: the exit door, which sinks for the escape, and the core door into the sealed block. */
export class Doors {
  /** 0..1 while the exit door sinks; -1 until the right code is entered. */
  private doorOpen = -1;
  /** The viewSeconds at which the core door was opened in this session, null before; corePose() reads it. */
  private coreDoorOpenedAt: number | null = null;

  constructor(private readonly h: DoorHost) {}

  /** True from the right code on, while the exit door sinks: the clock stands still and the run needs no input. */
  get escaping(): boolean {
    return this.doorOpen >= 0;
  }

  /**
   * The core door's pose now: shut (1) until the run opens it, then sinking over SEALED.doorTime real seconds. A run
   * whose door was opened before this session (no opening time here) has it open from the first frame.
   */
  corePose(): number {
    return this.h.run.coreDoorOpen ? coreDoorPoseAt(this.coreDoorOpenedAt ?? -Infinity, this.h.viewSeconds()) : 1;
  }

  /** The core door opens for good: the walls, the Husks' paths and the map's sight lines take it from now on. */
  openCoreDoor(): void {
    const { run, night, world } = this.h;
    if (run.coreDoorOpen) return;
    run.coreDoorOpen = true;
    this.coreDoorOpenedAt = this.h.viewSeconds();
    night.setWalls(wallsAt(world, this.h.timePoint(), run)); // the Husks path through it at once (ruling R13)
    this.h.notify('The sealed door grinds open.');
  }

  startEscape(): void {
    this.doorOpen = 0;
    this.h.audio.doorOpen(DOOR_OPEN_SECONDS);
  }

  /** Sinks the exit door; once it is down, `won` (Game: Release, until a later beta stage builds the exit's own end). */
  stepDoor(dt: number): void {
    this.doorOpen = Math.min(1, this.doorOpen + dt / DOOR_OPEN_SECONDS);
    this.h.exitProp.setOpen(smoothstep(this.doorOpen));
    if (this.doorOpen >= 1) this.h.won();
  }
}
