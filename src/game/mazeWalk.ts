import type * as THREE from 'three';
import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { DIRS, SIDE_UNIT, canPass, cellCenter, worldToCell, type Walls } from '../core/grid';
import { segmentClear } from '../core/los';
import { isYard } from '../core/sectors';
import type { World } from '../core/world';
import { MazeNotesView } from '../render/mazeNotes';
import type { DevSave } from '../story/devlog';
import type { Heard } from '../story/heard';
import { NoteTrail, READ_WITHIN, SEEN_WITHIN, type HungNote } from '../story/mazeNotes';
import type { LiveTrigger } from '../story/script/s19live';
import { BEHIND } from '../story/script/s22maze';
import type { RunSystem, StepFrame } from './system';

// On foot in the maze (S22; design docs/superpowers/specs/2026-12-27-maze-by-day-design.md): the notes on the walls round
// the player, read by looking at them, and what the walk comes to that the dev may say something of (a dead end, the
// same crossing again, a landmark, a hide with nobody about, a face against a wall). It tells the live narrator, which
// rations it (LiveNarrator.notice). Nothing here with a Husk near, on a wall, or while a talk or a scene has the player.

export interface MazeWalkDeps {
  scene: THREE.Object3D;
  world: World;
  player: { readonly x: number; readonly z: number; readonly yaw: number };
  /** The walls as they stand now. */
  walls(): Walls;
  dev(): Readonly<DevSave>;
  heard: Heard;
  log(kind: 'note', subject: string, place: string): void;
  notice(trigger: LiveTrigger, subject?: string): void;
  hidden(): boolean;
  /** The awake Husks. */
  husks(): readonly { readonly x: number; readonly z: number }[];
  /** On a wall, in a talk, a scene, a job: not walking the maze. */
  away(): boolean;
}

/** Looked at this long (s), a note is read. */
export const READ_FOR = 0.6;
/** How straight it must be looked at: the cosine of the angle off it. */
const READ_FACING = 0.8;
/** The same crossing this many times in this long (s) is going round in circles. */
export const ROUND_TIMES = 3;
export const ROUND_WITHIN = 240;
/** Still this long (s), this near a wall straight ahead (m from its face), is looking at the wall. */
export const NOSE_FOR = 8;
export const NOSE_NEAR = 1.1;
const NOSE_MOVE = 0.3;
/** A Husk this near (m) and nothing here is funny. */
const HUSK_NEAR = 40;

export class MazeWalk implements RunSystem {
  private readonly trail: NoteTrail;
  private readonly view: MazeNotesView;
  private up: readonly HungNote[] = [];
  private cell = -1;
  private walls: Walls | null = null;
  private now = 0;
  private look = { cell: -1, for: 0 };
  private readonly crossings = new Map<number, number[]>();
  private readonly marks: Set<number>;
  private still = { x: 0, z: 0, yaw: 0, since: 0, told: false };
  private wasHidden = false;
  private tp: TimePoint | null = null;

  constructor(private readonly d: MazeWalkDeps) {
    this.trail = new NoteTrail(d.world, d.dev(), d.heard);
    this.view = new MazeNotesView(d.scene);
    this.marks = new Set(d.world.landmarks.map((l) => l.cell));
  }

  /** The notes up now (for tests and the shots). */
  get notes(): readonly HungNote[] {
    return this.up;
  }

  step(f: StepFrame): void {
    const d = this.d, p = d.player;
    this.now += f.dt;
    this.tp = f.tp;
    const cell = worldToCell(p.x, p.z), walls = d.walls();
    const moved = cell !== this.cell;
    if (moved || walls !== this.walls) {
      this.cell = cell;
      this.walls = walls;
      this.up = this.trail.near(cell, walls);
    }
    const hidden = d.hidden(), hid = hidden && !this.wasHidden;
    this.wasHidden = hidden;
    if (f.jumped) this.crossings.clear();
    if (cell < 0 || isYard(cell) || d.away() || d.husks().some((h) => Math.hypot(h.x - p.x, h.z - p.z) < HUSK_NEAR)) {
      this.look.for = 0;
      this.still = { x: p.x, z: p.z, yaw: p.yaw, since: this.now, told: false };
      return;
    }
    if (hid) d.notice('hide');
    if (hidden) return;
    this.read(f.dt, walls);
    if (moved && !f.jumped) this.came(cell, walls);
    this.nose(cell, walls, f.target !== null);
  }

  draw(): void {
    this.view.update(this.up, this.tp ? lightOf(this.tp) : 1);
  }

  dispose(): void {
    this.view.dispose();
  }

  /** The note the player looks at, once they have looked long enough: it is that wall's from now on. */
  private read(dt: number, walls: Walls): void {
    const p = this.d.player, fx = Math.sin(p.yaw), fz = 0 - Math.cos(p.yaw);
    let n: HungNote | undefined;
    for (const k of this.up) {
      const dx = k.x - p.x, dz = k.z - p.z, r = Math.hypot(dx, dz), c = cellCenter(k.cell);
      if (r > SEEN_WITHIN || r <= 0.01 || (dx * fx + dz * fz) / r < READ_FACING || 0 - (dx * k.nx + dz * k.nz) <= 0.2 || !segmentClear(walls, p.x, p.z, c.x, c.z)) continue;
      this.trail.keep(k);
      if (r <= READ_WITHIN) n ??= k;
    }
    if (!n || n.cell !== this.look.cell) {
      this.look = { cell: n?.cell ?? -1, for: 0 };
      return;
    }
    const before = this.look.for;
    this.look.for += dt;
    if (before >= READ_FOR || this.look.for < READ_FOR || !this.trail.take(n)) return;
    this.d.log('note', n.id, String(n.cell));
    this.d.heard.add(n.text);
    if (n.id !== BEHIND) this.d.notice('note', n.chalk ? 'kit' : undefined);
  }

  /** What the cell just walked into is: a landmark's, a dead end, or a crossing come to again and again. */
  private came(cell: number, walls: Walls): void {
    if (this.marks.delete(cell)) return this.d.notice('landmark');
    const ways = DIRS.filter((s) => canPass(walls, cell, s)).length;
    if (ways === 1) this.d.notice('deadend');
    if (ways < 3) return;
    const times = (this.crossings.get(cell) ?? []).filter((t) => this.now - t <= ROUND_WITHIN);
    times.push(this.now);
    this.crossings.set(cell, times);
    if (times.length < ROUND_TIMES) return;
    this.crossings.clear();
    this.d.notice('circle');
  }

  /** Stood with a wall right in front, and nothing there to use or read. */
  private nose(cell: number, walls: Walls, usable: boolean): void {
    const p = this.d.player, s = this.still;
    if (Math.hypot(p.x - s.x, p.z - s.z) > NOSE_MOVE || Math.abs(Math.sin((p.yaw - s.yaw) / 2)) > 0.2 || usable || this.look.cell >= 0) {
      this.still = { x: p.x, z: p.z, yaw: p.yaw, since: this.now, told: false };
      return;
    }
    if (s.told || this.now - s.since < NOSE_FOR) return;
    const c = cellCenter(cell), fx = Math.sin(p.yaw), fz = 0 - Math.cos(p.yaw), face = (CONFIG.CELL - CONFIG.WALL_T) / 2;
    const at = DIRS.some((side) => {
      const [ux, uz] = SIDE_UNIT[side];
      return fx * ux + fz * uz > 0.7 && !canPass(walls, cell, side) && face - ((p.x - c.x) * ux + (p.z - c.z) * uz) <= NOSE_NEAR;
    });
    if (!at) return;
    s.told = true;
    this.d.notice('nose');
  }
}

/** How lit the notes are: they have no light of their own to speak of, so they go down with the day. */
export function lightOf(tp: TimePoint): number {
  const NIGHT = 0.4;
  if (tp.phase === 'day') return 1;
  if (tp.phase === 'night') return NIGHT;
  const k = Math.min(1, tp.t / (tp.phase === 'dusk' ? CONFIG.DUSK : CONFIG.DAWN));
  return tp.phase === 'dusk' ? 1 - (1 - NIGHT) * k : NIGHT + (1 - NIGHT) * k;
}
