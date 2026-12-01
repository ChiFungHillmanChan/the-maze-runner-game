import type { TimePoint } from '../core/clock';
import { N, cellIdx, gridIndex, type Dir } from '../core/grid';
import type { RunState } from '../core/rules';
import { sameEdits, sideKey, type WallEdits } from '../core/wallEdits';
import type { World } from '../core/world';
import type { DevSave, PatchNote } from '../story/devlog';
import { defaultPinkZone, inThreeAm } from '../story/patches';
import { isShortcut } from '../story/shortcuts';
import type { StorySave } from '../story/state';
import { baseHole, pinkStretch, worldEdits } from '../story/worldEdits';
import { MAX_SEALS, parseWallId } from '../story/worldSave';
import type { RunSystem, StepFrame } from './system';

// The world's edits in play (beta stage 08): each step the seals, the door-tool doors, the 03:00 holes and the pink
// stretch (story/worldEdits) go on the run (RunWalls.edits), so the player's boxes, the Husks' paths, the story's walls
// and the map all take them; when they change the Husks are handed the new walls at once. A 03:00 hole in the base north
// wall sends the Husks out on the raid (§7.1), once a night. At each build the doors go (P8's "until the next build") and
// P3's seals are written into the save. A step off the grid through an open outer side is the grey zone's (lane 09:
// `enterGrey`, nothing by default).

/** How the player got out past the outer wall. */
export type OutWay = 'hole' | 'pink' | 'door';

/** What the build hook needs of BetaLog: its onBuild chain, and the pink stretch's zone. */
export interface WorldLog {
  onBuild: ((note: PatchNote, changed: readonly string[]) => void) | null;
  pinkZone: (() => string | undefined) | null;
}

export interface WorldSystemDeps {
  world: World;
  seed: number;
  run: RunState;
  story: StorySave;
  dev(): Readonly<DevSave>;
  log: WorldLog;
  player: { x: number; z: number };
  /** The Husks take the walls as they stand now (Game: `night.setWalls(wallsAt(world, tp, run))`). */
  setWalls(tp: TimePoint): void;
  /** The raid (HuskSystem.raid): how many Husks went. */
  raid(): number;
  /** The player stepped out past the outer wall (lane 09's grey zone), and how; null: nothing happens here. */
  enterGrey?: ((how: OutWay) => void) | null;
}

export class WorldSystem implements RunSystem {
  /** The player is off the grid (past the outer wall) since they last stood on it. */
  private out = false;
  /** The last cell the player stood in on the grid. */
  private lastCell = -1;
  private readonly chained: WorldLog['onBuild'];
  /** The grey zone's hook (lane 09), settable after construction. */
  enterGrey: ((how: OutWay) => void) | null;

  constructor(private readonly d: WorldSystemDeps) {
    this.enterGrey = d.enterGrey ?? null;
    this.chained = d.log.onBuild;
    d.log.onBuild = (note, changed) => {
      this.chained?.(note, changed);
      this.build(changed);
    };
  }

  /** The pink stretch's zone: BetaLog's when it names one, else the seed's (as the patch note and S11's note have it). */
  pinkZone(): string {
    return this.d.log.pinkZone?.() ?? defaultPinkZone(this.d.seed);
  }

  /** The edits now (also what the render view draws). */
  edits(tp: TimePoint): WallEdits {
    const d = this.d;
    return worldEdits({ world: d.world, save: d.story.world, dev: d.dev(), tp, pinkZone: this.pinkZone() });
  }

  step(f: StepFrame): void {
    const d = this.d, tp = f.tp, edits = this.edits(tp);
    if (!sameEdits(edits, d.run.edits)) {
      d.run.edits = edits;
      d.setWalls(tp);
    }
    const w = d.story.world;
    if (inThreeAm(tp) && w.raid?.day !== tp.day && baseHole(d.world, edits) >= 0 && d.raid() > 0) w.raid = { day: tp.day, said: false };
    this.outside();
  }

  /** Off the grid through an open outer side: the grey zone's hook, once a crossing. */
  private outside(): void {
    const p = this.d.player, gx = gridIndex(p.x), gy = gridIndex(p.z);
    const on = gx >= 0 && gx < N && gy >= 0 && gy < N;
    if (on) {
      this.out = false;
      this.lastCell = cellIdx(gx, gy);
      return;
    }
    if (this.out || this.lastCell < 0) return;
    this.out = true;
    const dir: Dir = gx < 0 ? 'W' : gx >= N ? 'E' : gy < 0 ? 'N' : 'S';
    this.enterGrey?.(this.wayOut(this.lastCell, dir));
  }

  /** Which way the side `dir` of `cell` let them out: the pink stretch, a door-tool door, or a hole. */
  wayOut(cell: number, dir: Dir): OutWay {
    const key = sideKey(cell, dir);
    if (pinkStretch(this.d.world, this.pinkZone()).some((s) => sideKey(s.cell, s.side) === key)) return 'pink';
    const door = this.d.story.world.doors.some((id) => {
      const wall = parseWallId(id);
      return wall !== null && 'cell' in wall && sideKey(wall.cell, wall.side) === key;
    });
    return door ? 'door' : 'hole';
  }

  /** A build: the doors go, and P3's seals (each still a shortcut, so none cuts a cell off) go in. */
  private build(changed: readonly string[]): void {
    const w = this.d.story.world;
    w.doors = [];
    for (const id of changed) {
      const m = /^shortcut:e(\d+)$/.exec(id);
      if (!m) continue;
      const e = Number(m[1]);
      if (isShortcut(this.d.world, w.sealed, e)) w.sealed = [...w.sealed, e].slice(-MAX_SEALS);
    }
  }

  dispose(): void {
    this.d.log.onBuild = this.chained;
    this.d.run.edits = undefined;
  }
}
