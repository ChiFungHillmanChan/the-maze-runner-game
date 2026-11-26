import { CONFIG } from '../config';
import { PHASE_LENGTH, type TimePoint } from '../core/clock';
import { CELL_COUNT } from '../core/grid';
import { MapMemory, viewRange, visibleCells } from '../core/mapMemory';
import { exitUnlocked, type RunState } from '../core/rules';
import { openVaultsAt, stateIndexAt, wallsAt } from '../core/timeline';
import type { World } from '../core/world';
import { npcDef } from '../people/cast';
import type { PeopleState } from '../people/state';
import { DialoguePanel } from '../ui/dialogue';
import { ExitPanel, ExitPanelModel } from '../ui/exitPanel';
import { Hud, hudDay } from '../ui/hud';
import { Journal } from '../ui/journal';
import { Blackout, Fade, PageOverlay, pageCloseHint } from '../ui/overlays';
import { peopleRows } from '../ui/peopleTab';
import { TaskHud } from '../ui/taskHud';
import { TouchSource } from '../ui/touchControls';
import type { InputFrame } from './input';
import type { Interaction } from './interact';
import type { NightFlow } from './nightFlow';
import type { PlayerState } from './player';
import { WallTick } from './wallTick';

/** Real seconds between map updates: what the player sees is taken in, and an open journal redrawn, this often. */
const MAP_TICK = 0.25;

/** What E or the Use button would do this frame: an Interaction in reach, or stepping out of the vines. */
export type UseTarget = Interaction | { kind: 'stepOut' };

/** The uses whose words never change. */
const USE: Record<Exclude<UseTarget['kind'], 'talk' | 'duty' | 'task' | 'cookhouse' | 'runnerTest'>, { prompt: string; verb: string }> = {
  page: { prompt: 'Take the page', verb: 'Take' },
  hide: { prompt: 'Hide', verb: 'Hide' },
  stepOut: { prompt: 'Step out', verb: 'Step out' },
  bedroll: { prompt: 'Sleep until dawn', verb: 'Sleep' },
  exit: { prompt: 'Use the panel', verb: 'Panel' },
  coreDoor: { prompt: 'Open the sealed door', verb: 'Open' },
  board: { prompt: 'Read the duty board', verb: 'Read' },
  chartBoard: { prompt: 'Read the Chart House board', verb: 'Read' },
};

/** The serving table's words: eating at a meal, or a bowl to give someone. */
const SERVE = { eat: { prompt: 'Eat a meal', verb: 'Eat' }, bowl: { prompt: 'Take a bowl to give someone', verb: 'Take a bowl' } } as const;

/**
 * A use's prompt, without its key hint, and its verb on the touch Use button: a talk names who it is with, a station
 * with work says what it begins, a running task's station says what its step does there, and the serving table says
 * Eat or Take a bowl.
 */
export function useText(t: UseTarget): { prompt: string; verb: string } {
  if (t.kind === 'talk') return { prompt: `Talk to ${npcDef(t.npc).name}`, verb: 'Talk' };
  if (t.kind === 'duty') return { prompt: t.prompt, verb: 'Work' };
  if (t.kind === 'task') return { prompt: t.prompt, verb: t.verb };
  if (t.kind === 'cookhouse') return t.eat ? SERVE.eat : SERVE.bowl;
  if (t.kind === 'runnerTest') return { prompt: t.again ? 'Run the course again' : 'Take the runner test', verb: 'Run' };
  return USE[t.kind];
}

/** The exit panel stays dark, and does nothing, until every page is held. */
const panelDark = (t: UseTarget, pages: boolean[]): boolean => t.kind === 'exit' && !exitUnlocked(pages);

/** The HUD prompt for `t`: 'E  Take the page' and so on. In touch mode the Use button carries the verb, so no key hint. */
export function promptText(t: UseTarget, pages: boolean[], touch: boolean): string {
  if (panelDark(t, pages)) return `The panel is dark (${pages.filter(Boolean).length}/${CONFIG.PAGES} pages)`;
  const text = useText(t).prompt;
  return touch ? text : `E  ${text}`;
}

/** The touch Use button's label for `t`, or null (dimmed) while nothing is in reach or the panel is dark. */
export function useLabel(t: UseTarget | null, pages: boolean[]): string | null {
  return t === null || panelDark(t, pages) ? null : useText(t).verb;
}

/** The parts of a run the in-game UI reads. They live as long as the run does. */
export interface UiRun {
  world: World;
  memory: MapMemory;
  run: RunState;
  player: PlayerState;
  night: NightFlow;
  /** Who the newcomer has met and their trust: the journal's People tab. */
  people: PeopleState;
}

/**
 * One run's in-game UI: the HUD, journal, page overlay, exit panel, talk panel, task panel, fade and touch controls,
 * all built into one layer of #ui that dispose() removes. Game drives it: the journal toggle, the 4 Hz map tick, the
 * HUD each frame, and toasts. The talk panel is the people's (PeopleSystem opens and closes it), and the task panel
 * and the duty line the duties' (DutySystem fills them), so closeOverlays leaves them be.
 */
export class GameUi {
  readonly root: HTMLElement;
  readonly journal: Journal;
  readonly pageOverlay: PageOverlay;
  readonly exitPanel: ExitPanel;
  /** A conversation's lines and replies. */
  readonly dialogue: DialoguePanel;
  /** The running duty task: what it asks, and how far along it is. */
  readonly taskHud: TaskHud;
  /** Sleeping and being caught: time stands still under it. */
  readonly blackout: Blackout;
  /** The touch controls; hidden unless touch mode is on. */
  readonly touchSource: TouchSource;
  /** What E or Use would do this frame; the HUD prompt and the Use button follow it. */
  use: UseTarget | null = null;
  /** Today's duty line under the day, or null (DutySystem sets it). */
  duty: string | null = null;
  /** Touch mode (setTouch). */
  private touch = false;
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
    this.touchSource = new TouchSource(this.root);
    this.hud = new Hud(this.root);
    this.taskHud = new TaskHud(this.root);
    this.journal = new Journal(this.root);
    this.pageOverlay = new PageOverlay(this.root);
    this.exitPanel = new ExitPanel(this.root, new ExitPanelModel(r.world.code), onEscape, onWrongCode);
    this.dialogue = new DialoguePanel(this.root);
    this.fade = new Fade(this.root);
    this.blackout = new Blackout(this.fade);
  }

  /** Touch mode on or off: prompts drop their key hints, a tap closes a page, and the journal's pages scroll. */
  setTouch(on: boolean): void {
    this.touch = on;
    this.root.classList.toggle('touch-mode', on);
    this.journal.setTouch(on);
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
    const { world, memory, run, player, night, people } = this.r;
    if (!this.mapTick.due(dt, openVaultsAt(world, tp))) return;
    const k = stateIndexAt(tp);
    const walls = wallsAt(world, tp, run);
    night.setWalls(walls); // one wallsAt a tick, shared with the Husks (ruling R13)
    memory.markSeen(visibleCells(walls, player.x, player.z, viewRange(tp.phase, night.lanternOn)), k);
    if (!this.journal.isOpen) return;
    const seen = this.mapReveal ? new MapMemory(new Array<number>(CELL_COUNT).fill(k)) : memory;
    this.journal.render(world, seen, run, player, k, peopleRows(people, tp.day));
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
      prompt: this.use && this.promptFor(this.use),
      toast: this.toast,
      hide: night.hideMeter(),
      crouched: player.crouched,
      fed: player.sprintScale > 1,
      duty: this.duty,
    });
    this.toast = null;
    this.touchSource.setUse(useLabel(this.use, run.pages));
    this.touchSource.setCrouched(player.crouched);
  }

  /** The prompt for what the player could interact with. */
  promptFor(t: UseTarget): string {
    return promptText(t, this.r.run.pages, this.touch);
  }

  /** Shows a page just taken, with its glyph and hint. */
  openPage(page: number): void {
    const { world } = this.r;
    this.pageOverlay.open(page, world.code[page - 1], world.pages[page - 1].hint, pageCloseHint(this.touch));
    this.pageMoveLatch = true;
  }

  /**
   * An open page closes on E (or Use) or a fresh move, and in touch mode on a tap on it (PageOverlay's own); the exit
   * panel closes on E or Esc. Both swallow the E.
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
    this.dialogue.dispose();
    this.root.remove();
  }
}
