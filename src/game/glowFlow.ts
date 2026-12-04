import type * as THREE from 'three';
import type { TimePoint } from '../core/clock';
import type { Husk } from '../core/husk';
import { glowLevel, type GlowFigure } from '../core/glow';
import type { NpcId } from '../people/cast';
import { huskLook } from '../people/husks';
import { rootGlow, type HuskGlowLayer } from '../render/husk/glowLayer';
import type { GlowView } from '../ui/glowMarks';
import type { RunSystem } from './system';

// The glow in the run (spec 7.2, stage 4 Task 8): each drawn frame, the glow's level from the seed and the clock drives
// every part of it at once: the green bodies through the walls (render/husk/glowLayer), the roots' pulse on the ivy, the
// HUD's line and the map marks (GameUi.glow), and its low sound, for as long as it lasts. Nothing of it is drawn while a
// scene films, and its sound is hushed with it and comes back with it. It allocates nothing after its first frame: the
// figures and the view handed to the UI are reused.

/** What the glow reads from the run, and what it drives. */
export interface GlowParts {
  seed: number;
  timePoint(): TimePoint;
  husks(): readonly Pick<Husk, 'id' | 'x' | 'z' | 'heading'>[];
  /** Those cut this run (story.husks.extra): the Husks from HUSK_COUNT are theirs, at their size (beta 15c). */
  extra(): readonly NpcId[];
  layer: Pick<HuskGlowLayer, 'set'>;
  ivy: readonly THREE.Mesh[];
  eye(): { x: number; y: number; z: number };
  ui: { glow: GlowView | null };
  /** The roots' drone (AudioEngine.glow): the glow's own level, and whether a scene hushes it. */
  audio: { glow(level: number, hushed: boolean): void };
  hasMap(): boolean;
  seconds(): number;
  filming(): boolean;
}

export class GlowFlow implements RunSystem {
  /** The night's Husks as the glow draws them, written in place each frame. */
  private readonly figures: GlowFigure[] = [];
  /** Spare figure objects, kept so a night's list is refilled without making new ones. */
  private readonly store: GlowFigure[] = [];
  /** What the UI is told while the glow lasts: one object, its fields rewritten. */
  private readonly view: GlowView = { level: 0, marks: this.figures, onMap: false };
  constructor(private readonly p: GlowParts) {}

  draw(_dt: number, _realDt: number): void {
    const p = this.p, tp = p.timePoint();
    const own = glowLevel(p.seed, tp), filming = p.filming();
    const level = filming ? 0 : own;
    const husks = p.husks(), figures = this.figures;
    figures.length = husks.length;
    for (let i = 0; i < husks.length; i++) {
      const h = husks[i];
      const f = (this.store[i] ??= { x: 0, z: 0, heading: 0, size: 1 });
      f.x = h.x;
      f.z = h.z;
      f.heading = h.heading;
      f.size = huskLook(h.id, p.extra()).size;
      figures[i] = f;
    }
    p.layer.set(level, figures, p.eye());
    rootGlow(p.ivy, level, p.seconds());
    // Its sound lasts as long as it does (spec 7.2), by the same level: a glow cut short (a sleep to dawn) takes it too.
    p.audio.glow(own, filming);
    if (level > 0) {
      const v = this.view;
      v.level = level;
      v.onMap = p.hasMap();
      p.ui.glow = v;
    } else p.ui.glow = null;
  }

  dispose(): void {
    const p = this.p;
    p.layer.set(0, [], p.eye());
    rootGlow(p.ivy, 0, 0);
    p.audio.glow(0, false);
    p.ui.glow = null;
  }
}
