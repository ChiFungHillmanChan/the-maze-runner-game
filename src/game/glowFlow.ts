import type * as THREE from 'three';
import type { TimePoint } from '../core/clock';
import type { Husk } from '../core/husk';
import { glowLevel, type GlowFigure } from '../core/glow';
import { huskLook } from '../people/husks';
import { rootGlow, type HuskGlowLayer } from '../render/husk/glowLayer';
import type { StorySound } from '../story/ids';
import type { GlowView } from '../ui/glowMarks';
import type { RunSystem } from './system';

// The glow in the run (spec 7.2, stage 4 Task 8): each drawn frame, the glow's level from the seed and the clock drives
// every part of it at once: the green bodies through the walls (render/husk/glowLayer), the roots' pulse on the ivy, the
// HUD's line and the map marks (GameUi.glow), and its low sound, once a glow. Nothing of it is drawn while a scene films.
// It allocates nothing after its first frame: the figures and the view handed to the UI are reused.

/** What the glow reads from the run, and what it drives. */
export interface GlowParts {
  seed: number;
  timePoint(): TimePoint;
  husks(): readonly Pick<Husk, 'id' | 'x' | 'z' | 'heading'>[];
  layer: Pick<HuskGlowLayer, 'set'>;
  ivy: readonly THREE.Mesh[];
  eye(): { x: number; y: number; z: number };
  ui: { glow: GlowView | null };
  audio: { story(id: StorySound): void };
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
  /** The day whose glow has played its sound; -1 for none yet. */
  private soundedDay = -1;

  constructor(private readonly p: GlowParts) {}

  draw(_dt: number, _realDt: number): void {
    const p = this.p, tp = p.timePoint();
    const level = p.filming() ? 0 : glowLevel(p.seed, tp);
    const husks = p.husks(), figures = this.figures;
    figures.length = husks.length;
    for (let i = 0; i < husks.length; i++) {
      const h = husks[i];
      const f = (this.store[i] ??= { x: 0, z: 0, heading: 0, size: 1 });
      f.x = h.x;
      f.z = h.z;
      f.heading = h.heading;
      f.size = huskLook(h.id).size;
      figures[i] = f;
    }
    p.layer.set(level, figures, p.eye());
    rootGlow(p.ivy, level, p.seconds());
    if (level > 0) {
      const v = this.view;
      v.level = level;
      v.onMap = p.hasMap();
      p.ui.glow = v;
      if (this.soundedDay !== tp.day) {
        this.soundedDay = tp.day;
        p.audio.story('glow');
      }
    } else p.ui.glow = null;
  }

  dispose(): void {
    const p = this.p;
    p.layer.set(0, [], p.eye());
    rootGlow(p.ivy, 0, 0);
    p.ui.glow = null;
  }
}
