import { CONFIG } from '../config';
import type { MapStage } from '../people/runnerTypes';
import { miniView, sketchMap, type SketchArgs } from './mapSketch';

/** Whether the corner mini map is up: from stage 1 (there is no map before the runner test), with the journal shut. */
export const miniMapShown = (stage: MapStage, journalOpen: boolean): boolean => stage > 0 && !journalOpen;

/**
 * Whether a tap on the mini map opens the journal on the map. Only touch mode's mini map takes a finger, and it acts
 * only while the touch controls are up (the run plays: no talk, menu or turned phone), as the Journal button does,
 * and never from inside the vines, where the journal does not open.
 */
export const miniMapTapOpens = (s: { controlsUp: boolean; hidden: boolean }): boolean => s.controlsUp && !s.hidden;

/**
 * The corner mini map, top right under the pages chip: the journal's sketch of the cells round the player, north up,
 * CONFIG.MAP.mini.span cells across, on a canvas MAP.mini.size px square (touchSize in touch mode). GameUi shows it
 * from stage 1 and redraws it at the 4 Hz map tick while the journal is shut. On a desktop it takes no pointer, so a
 * click there still reaches the view; in touch mode a tap on it calls `onTap`, on the press, as the touch buttons act.
 */
export class MiniMap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private touch = false;

  constructor(parent: HTMLElement, onTap: () => void) {
    const doc = parent.ownerDocument;
    this.canvas = Object.assign(doc.createElement('canvas'), { className: 'mini-map' });
    this.canvas.hidden = true;
    this.ctx = this.canvas.getContext('2d')!;
    this.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (e.button === 0) onTap();
    });
    // The finger's click would land on whatever the tap opened.
    const noClick = (e: TouchEvent): void => {
      if (e.cancelable) e.preventDefault();
    };
    this.canvas.addEventListener('touchstart', noClick, { passive: false });
    this.canvas.addEventListener('touchend', noClick, { passive: false });
    this.fit();
    parent.append(this.canvas);
  }

  show(on: boolean): void {
    this.canvas.hidden = !on;
  }

  /** Touch mode: the smaller square (MAP.mini.touchSize), and it takes taps (styles.css). */
  setTouch(on: boolean): void {
    if (on === this.touch) return;
    this.touch = on;
    this.fit();
  }

  /** Redraws the sketch round the player. `sealedShown` (stage 3) adds the sealed block's outline. */
  render(a: SketchArgs, sealedShown = false): void {
    if (this.canvas.hidden) return;
    const size = this.size();
    const dpr = this.canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1;
    const backing = Math.round(size * dpr);
    if (this.canvas.width !== backing) this.canvas.width = this.canvas.height = backing;
    sketchMap(this.ctx, a, miniView(a.player.x, a.player.z), { size, dpr, mini: true, sealedShown });
  }

  /** The square's size in CSS px. */
  private size(): number {
    return this.touch ? CONFIG.MAP.mini.touchSize : CONFIG.MAP.mini.size;
  }

  private fit(): void {
    const px = `${this.size()}px`;
    Object.assign(this.canvas.style, { width: px, height: px });
  }
}
