import { CONFIG } from '../config';
import type { MapStage } from '../people/runnerTypes';
import { drawGlowMarks } from './glowMarks';
import { miniView, sketchMap, type SketchArgs, type SketchStyle } from './mapSketch';
import type { MapView } from './pen';

/** Whether the corner mini map is up: from stage 1 (there is no map before the runner test), with the journal shut. */
export const miniMapShown = (stage: MapStage, journalOpen: boolean): boolean => stage > 0 && !journalOpen;

/** What a tap on the mini map is weighed against: the run as the Journal button sees it. */
export interface MiniMapTapState {
  /** The touch controls are up: touch mode, with the run playing (no talk, menu or turned phone). */
  controlsUp: boolean;
  pageOpen: boolean;
  exitPanelOpen: boolean;
  /** The exit door is sinking: the run is ending. */
  escaping: boolean;
  /** The player is hidden in the vines. */
  hidden: boolean;
}

/**
 * Whether a tap on the mini map opens the journal on the map: only when the Journal button would. Only touch mode's
 * mini map takes a finger; Game refuses the journal while a page, the exit panel or the escape holds the run, and
 * from inside the vines.
 */
export const miniMapTapOpens = (s: MiniMapTapState): boolean =>
  s.controlsUp && !s.pageOpen && !s.exitPanelOpen && !s.escaping && !s.hidden;

/**
 * The corner mini map, top right under the pages chip (in the HUD's `.hud-stack-tr` when the HUD is built first, as
 * GameUi builds it; else straight into `parent`): the journal's sketch of the cells round the player, north up,
 * CONFIG.MAP.mini.span cells across, on a canvas MAP.mini.size px square (touchSize in touch mode). GameUi shows it
 * from stage 1 and redraws it at the 4 Hz map tick while the journal is shut. On a desktop it takes no pointer, so a
 * click there still reaches the view; in touch mode a tap on it calls `onTap`, on the press, as the touch buttons act.
 */
export class MiniMap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private touch = false;
  /** The sketch's style and window, kept across ticks: each render sets them in place rather than make new ones. */
  private readonly style: SketchStyle = { size: 0, dpr: 1, mini: true, sealedShown: false };
  private readonly view: MapView = { cx: 0, cy: 0, span: CONFIG.MAP.mini.span };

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
    (parent.querySelector<HTMLElement>(':scope > .hud-stack-tr') ?? parent).append(this.canvas);
  }

  show(on: boolean): void {
    this.canvas.hidden = !on;
  }

  /** Touch mode: the smaller square (MAP.mini.touchSize), and it takes taps (02-hud.css, 09-touch.css). */
  setTouch(on: boolean): void {
    if (on === this.touch) return;
    this.touch = on;
    this.fit();
  }

  /**
   * Redraws the sketch round the player. `sealedShown` (stage 3) adds the sealed block's outline. While the roots glow,
   * the Husks' footprints go over it (`a.glow`), where they stand at this tick.
   */
  render(a: SketchArgs, sealedShown = false): void {
    if (this.canvas.hidden) return;
    const style = this.style;
    style.size = this.size();
    style.dpr = this.canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1;
    style.sealedShown = sealedShown;
    const backing = Math.round(style.size * style.dpr);
    if (this.canvas.width !== backing) this.canvas.width = this.canvas.height = backing;
    sketchMap(this.ctx, a, miniView(a.player.x, a.player.z, CONFIG.MAP.mini.span, this.view), style);
    if (a.glow) drawGlowMarks(this.ctx, a.glow, style.size, this.view, true);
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
