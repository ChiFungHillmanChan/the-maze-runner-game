import type { TimePoint } from '../core/clock';
import { CONFIG } from '../config';
import { N, cellCenter, cellIdx, gridIndex, type Dir } from '../core/grid';
import type { RunState } from '../core/rules';
import { NO_EDITS, sameEdits, sideKey, type WallEdits } from '../core/wallEdits';
import type { World } from '../core/world';
import type { DevSave, PatchNote } from '../story/devlog';
import { flatEdits } from '../story/noWalls';
import { defaultPinkZone, inThreeAm } from '../story/patches';
import { isShortcut } from '../story/shortcuts';
import { pieceSites } from '../story/setPieces';
import type { StorySave } from '../story/state';
import type { WorldLookState, WorldLooksView } from '../render/worldLooks';
import { S18W } from '../story/script/s18w';
import { threeAmHoles } from '../story/threeAm';
import { baseHole, pinkShown, pinkStretch, texturedWalls, worldEdits } from '../story/worldEdits';
import { worldSpots } from '../story/worldSpots';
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

/** How far from the last cell's centre a step off the grid can be and still be a walk out (m): one and a half cells. */
const STEP_OUT = CONFIG.CELL * 1.5;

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
  enterGrey?: ((how: OutWay, cell: number, dir: Dir) => void) | null;
  /** What draws the world's edits (render/worldLooks), the clock it reads and the real seconds its flicker runs on. */
  view?: { looks: WorldLooksView; timePoint(): TimePoint; seconds(): number } | null;
  /** Write Yourself's door flag (lane 07): the `// TODO` cell shows its door. Never, by default. */
  written?: () => boolean;
  /** No Walls' flat day (beta stage 11, game/endingFx): every inner wall open while it says so. Never, by default. */
  flat?: () => boolean;
  /** S20: the set pieces' edits at `tp` (story/setPieces fixedEdits from day 2), and their live ones (the PieceRun). */
  pieces?: (tp: TimePoint) => { readonly open: readonly number[]; readonly closed: readonly number[] };
  live?: () => { readonly open: readonly number[]; readonly closed: readonly number[] };
}

/** The heights a wall plate hangs at: a note at eye height, the `// TODO` sign above the door. */
const NOTE_Y = 1.6, SIGN_Y = 8.75; // the sign over the old exit door's lintel (render/props: its top at 8.2 m)

/** Wall ids split into edges and sides. */
function split(ids: readonly string[]): { edges: number[]; sides: number[] } {
  const edges: number[] = [], sides: number[] = [];
  for (const id of ids) {
    const w = parseWallId(id);
    if (!w) continue;
    if ('edge' in w) edges.push(w.edge);
    else sides.push(sideKey(w.cell, w.side));
  }
  return { edges, sides };
}

export class WorldSystem implements RunSystem {
  /** The player is off the grid (past the outer wall) since they last stood on it. */
  private out = false;
  /** The last cell the player stood in on the grid. */
  private lastCell = -1;
  private readonly chained: WorldLog['onBuild'];
  /** The grey zone's hook (lane 09), settable after construction. */
  enterGrey: ((how: OutWay, cell: number, dir: Dir) => void) | null;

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
    const edits = worldEdits({ world: d.world, save: d.story.world, dev: d.dev(), tp, pinkZone: this.pinkZone(), pieces: d.pieces?.(tp), live: d.live?.() });
    return d.flat?.() ? this.flatOf(edits) : edits;
  }

  /** The flat day's edits over `base` (story/noWalls), made again only when `base` changes. */
  private flatKept: { base: WallEdits; flat: WallEdits } | null = null;
  private flatOf(base: WallEdits): WallEdits {
    if (!this.flatKept || !sameEdits(base, this.flatKept.base)) this.flatKept = { base, flat: flatEdits(this.d.world.fixed, base) };
    return this.flatKept.flat;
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
    // Only a step out through the outer wall: the burrow below and the grey zone are off the grid too, but reached by a
    // move far from the last cell, never by walking out of it.
    const c = cellCenter(this.lastCell);
    if (Math.abs(p.x - c.x) > STEP_OUT || Math.abs(p.z - c.z) > STEP_OUT) return;
    const dir: Dir = gx < 0 ? 'W' : gx >= N ? 'E' : gy < 0 ? 'N' : 'S';
    this.enterGrey?.(this.wayOut(this.lastCell, dir), this.lastCell, dir);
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
      // S20: P24's corridor fix seals the ring's own edge (story/setPieces), through the same check as P3's.
      const m = /^shortcut:e(\d+)$/.exec(id);
      const e = m ? Number(m[1]) : id === 'piece:corridor' ? pieceSites(this.d.world).find((s) => s.id === 'corridor')?.seal ?? -1 : -1;
      if (e < 0) continue;
      if (isShortcut(this.d.world, w.sealed, e)) w.sealed = [...w.sealed, e].slice(-MAX_SEALS);
    }
  }

  /** P2's textured stretches, kept until the log or the notes change. */
  private textured: { key: string; ids: string[] } = { key: '', ids: [] };

  /** The ending takes over this wall. Restore the old instance before the full-height doorway takes its place. */
  private releasedSide: number | null = null;
  releaseExit(): void {
    const { cell, side } = this.d.world.exit;
    this.releasedSide = sideKey(cell, side);
    this.draw();
  }

  /** What the world shows at `tp` (render/worldLooks). */
  lookState(tp: TimePoint): WorldLookState {
    const d = this.d, dev = d.dev(), w = d.story.world, world = d.world, edits = d.run.edits ?? NO_EDITS;
    const three = inThreeAm(tp), holes = threeAmHoles(dev, tp);
    const pink = pinkStretch(world, this.pinkZone()).map((p) => sideKey(p.cell, p.side));
    const tKey = `${dev.pass}|${dev.log.length}|${dev.notes.length}`;
    if (tKey !== this.textured.key) this.textured = { key: tKey, ids: texturedWalls(dev) };
    const spots = worldSpots(world), doors = split(w.doors);
    // Piece doors have the same visible openings as hand-cut doors. A live seal overrides the standing edit.
    for (const e of [...(d.pieces?.(tp).open ?? []), ...(d.live?.().open ?? [])]) {
      if (edits.open.includes(e) && !doors.edges.includes(e)) doors.edges.push(e);
    }
    if (d.written?.()) doors.sides.push(sideKey(spots.todo.cell, spots.todo.side));
    const state: WorldLookState = {
      holes: { edges: holes.edges.filter((e) => world.fixed[e] === 1), sides: three ? [...holes.sides, ...pink] : holes.sides },
      doors,
      seals: edits.closed,
      pink: { sides: pink, on: pinkShown(dev) && !three },
      textured: split(this.textured.ids),
      plates: [
        { text: spots.juno.text, ...spots.juno.wall, y: NOTE_Y, pink: false },
        { text: spots.arlo.text, ...spots.arlo.wall, y: NOTE_Y, pink: false },
        { text: S18W['exit.todo'], ...spots.todo.wall, y: SIGN_Y, pink: true },
      ],
    };
    // Keep the other edits, including the // TODO sign, but no second wall or smaller door across the exit.
    if (this.releasedSide !== null) {
      for (const layer of [state.doors, state.holes, state.pink, state.textured]) {
        layer.sides = layer.sides.filter((side) => side !== this.releasedSide);
      }
    }
    return state;
  }

  draw(): void {
    const v = this.d.view;
    if (v) v.looks.update(this.lookState(v.timePoint()), v.seconds());
  }

  dispose(): void {
    this.d.log.onBuild = this.chained;
    this.d.run.edits = undefined;
    this.d.view?.looks.dispose();
  }
}
