import { CONFIG } from '../config';
import { PHASE_LENGTH, type TimePoint } from '../core/clock';
import { CELL_COUNT } from '../core/grid';
import { MapMemory, viewRange, visibleCells } from '../core/mapMemory';
import { exitUnlocked, type RunState } from '../core/rules';
import { openVaultsAt, stateIndexAt, wallsAt } from '../core/timeline';
import type { World } from '../core/world';
import { ExitPanel, ExitPanelModel } from '../ui/exitPanel';
import { Hud, hudDay } from '../ui/hud';
import { Journal } from '../ui/journal';
import { Blackout, Fade, PageOverlay } from '../ui/overlays';
import type { InputFrame } from './input';
import type { Interaction } from './interact';
import type { NightFlow } from './nightFlow';
import type { PlayerState } from './player';
import { WallTick } from './wallTick';

/** Real seconds between map updates: what the player sees is taken in, and an open journal redrawn, this often. */
const MAP_TICK = 0.25;

/** The parts of a run the in-game UI reads. They live as long as the run does. */
export interface UiRun {
  world: World;
  memory: MapMemory;
  run: RunState;
  player: PlayerState;
  night: NightFlow;
}

/**
 * One run's in-game UI: the HUD, journal, page overlay, exit panel and fade, all built into one layer of #ui that
 * dispose() removes. Game drives it: the journal toggle, the 4 Hz map tick, the HUD each frame, and toasts.
 */
export class GameUi {
  readonly root: HTMLElement;
  readonly journal: Journal;
  readonly pageOverlay: PageOverlay;
  readonly exitPanel: ExitPanel;
  /** Sleeping and being caught: time stands still under it. */
  readonly blackout: Blackout;
  /** This frame's interaction prompt. */
  prompt: string | null = null;
  private readonly hud: Hud;
  private readonly fade: Fade;
  /** A toast waiting for the next HUD update. */
  private toast: string | null = null;
  /** Real seconds to the next map update. */
  private readonly mapTick = new WallTick(MAP_TICK);
  /** Debug Alt+M: the journal draws every cell as seen. */
  private mapReveal = false;
  /** Set when a page opens: a movement key already held then must be let go before a press closes the page. */
  private pageMoveLatch = false;

  constructor(uiRoot: HTMLElement, private readonly r: UiRun, onEscape: () => void, onWrongCode: () => void) {
    const doc = uiRoot.ownerDocument;
    this.root = uiRoot.appendChild(Object.assign(doc.createElement('div'), { className: 'game-ui' }));
    this.root.append(Object.assign(doc.createElement('div'), { className: 'crosshair' }));
    this.hud = new Hud(this.root);
    this.journal = new Journal(this.root);
    this.pageOverlay = new PageOverlay(this.root);
    this.exitPanel = new ExitPanel(this.root, new ExitPanelModel(r.world.code), onEscape, onWrongCode);
    this.fade = new Fade(this.root);
    this.blackout = new Blackout(this.fade);
  }

  /** A toast on the next HUD update. */
  notify(text: string): void {
    this.toast = text;
  }

  /** Tab opens the journal on its last tab or closes it. Time runs on either way. */
  toggleJournal(): void {
    if (this.journal.isOpen) {
      this.journal.close();
      return;
    }
    this.journal.open(this.journal.tab);
    this.mapTick.reset(); // draw it this frame
  }

  /** M: the journal opens on the map in draw mode, sketched this frame. Game pauses the run while it draws. */
  openPen(): void {
    this.journal.openPen();
    this.mapTick.reset(); // draw it this frame
  }

  /** Debug Alt+M. */
  toggleMapReveal(): void {
    this.mapReveal = !this.mapReveal;
    this.mapTick.reset();
  }

  /**
   * Four times a second, and on the frame a vault door starts or stops blocking: mark the cells in view as seen at
   * the current walls, give the Husks those walls, and redraw an open journal.
   */
  stepMap(dt: number, tp: TimePoint): void {
    const { world, memory, run, player, night } = this.r;
    if (!this.mapTick.due(dt, openVaultsAt(world, tp))) return;
    const k = stateIndexAt(tp);
    const walls = wallsAt(world, tp);
    night.setWalls(walls); // one wallsAt a tick, shared with the Husks (ruling R13)
    memory.markSeen(visibleCells(walls, player.x, player.z, viewRange(tp.phase, night.lanternOn)), k);
    if (!this.journal.isOpen) return;
    this.journal.render(world, this.mapReveal ? new MapMemory(new Array<number>(CELL_COUNT).fill(k)) : memory, run, player, k);
  }

  updateHud(tp: TimePoint): void {
    const { player, run, night } = this.r;
    this.hud.update({
      yaw: player.yaw,
      stamina: player.stamina,
      day: hudDay(tp),
      phase: tp.phase,
      phaseProgress: tp.t / PHASE_LENGTH[tp.phase],
      pages: run.pages.filter(Boolean).length,
      prompt: this.prompt,
      toast: this.toast,
      hide: night.hideMeter(),
    });
    this.toast = null;
  }

  /** The prompt for what the player could interact with. */
  promptFor(t: Interaction): string {
    switch (t.kind) {
      case 'page':
        return 'E  Take the page';
      case 'exit': {
        const pages = this.r.run.pages;
        return exitUnlocked(pages) ? 'E  Use the panel' : `The panel is dark (${pages.filter(Boolean).length}/${CONFIG.PAGES} pages)`;
      }
      case 'bedroll':
        return 'E  Sleep until dawn';
      case 'hide':
        return 'E  Hide';
    }
  }

  /** Shows a page just taken, with its glyph and hint. */
  openPage(page: number): void {
    const { world } = this.r;
    this.pageOverlay.open(page, world.code[page - 1], world.pages[page - 1].hint);
    this.pageMoveLatch = true;
  }

  /**
   * An open page closes on E or a fresh movement key; the exit panel closes on E or Esc. Both swallow the E.
   * Returns false while an overlay holds the player still.
   */
  overlayKeys(input: InputFrame): boolean {
    if (this.pageOverlay.isOpen) {
      const moving = input.forward !== 0 || input.strafe !== 0;
      if (!moving) this.pageMoveLatch = false;
      if (!input.interact && (!moving || this.pageMoveLatch)) return false;
      this.pageOverlay.close();
      input.interact = false;
      return true;
    }
    if (this.exitPanel.isOpen) {
      if (input.interact || input.pause) this.exitPanel.close();
      input.interact = false;
      return false;
    }
    return true;
  }

  closeOverlays(): void {
    this.pageOverlay.close();
    this.exitPanel.close();
    this.journal.close();
  }

  /** The run is over: overlays close, and a caught caption left under a black that never lifts goes. */
  endRun(): void {
    this.closeOverlays();
    this.fade.caption(null);
  }

  dispose(): void {
    this.journal.dispose();
    this.exitPanel.dispose();
    this.root.remove();
  }
}
