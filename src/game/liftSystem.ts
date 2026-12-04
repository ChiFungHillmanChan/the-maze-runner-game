import { BASE_PROPS, footprint, type BaseBox } from '../core/baseLayout';
import type { TimePoint } from '../core/clock';
import type { RunState } from '../core/rules';
import type { HuskOwner } from '../people/husks';
import type { NameSource } from '../story/huskNames';
import type { StoryInput } from '../story/beat';
import type { DevSave, PatchNote } from '../story/devlog';
import { applyBuild, doorOpen, heldAxe, newLiftRun, type AxeId, type LiftRun, type PlateView } from '../story/lift';
import { pageSeven } from '../story/script/s14';
import type { StorySave } from '../story/state';
import { consoleView, pagesFound, takeOverOffered, terminalReply, PAGES_NEEDED } from '../story/terminal';
import type { ConsoleView } from '../story/terminal';
import type { TerminalOpen, Typed } from '../ui/scriptTerminal';
import type { BoxSource } from './collision';
import type { RunSystem } from './system';

// The lift's game side (beta stage 07, spec §8, §10.3, §10.4): what the two beats (story/beats/lift, beats/burrow) share
// with the run. It holds the session's LiftRun (the car's motion, the ride, the plate read, the bedside call), opens the
// terminal and the console for the story (their answers come back as `typed` and `takeOver` inputs), lets the player
// into the car while its door is open, carries the patches (P13's thick chain, P16's new glass) onto the lift's save at
// each build, and hands the axe to the breaks, the plate to its card, page 7 to the journal and the bedside to the call
// ring. Everything it does is the beats' word: it keeps no rule of its own.

/** A panel the story opens (ui/scriptTerminal, ui/devConsole), as this needs it. */
export interface TerminalPad {
  readonly isOpen: boolean;
  open(view: TerminalOpen, onDone: (typed: Typed | null) => void): void;
  dispose(): void;
}

export interface ConsolePad {
  readonly isOpen: boolean;
  open(view: ConsoleView, takeOver: boolean, onDone: (takeOver: boolean) => void): void;
  dispose(): void;
}

/** The dev's log as this hooks it (game/betaLog): each build's changes, chained after whoever hooked it first. */
export interface BuildHook {
  onBuild: ((note: PatchNote, changed: readonly string[]) => void) | null;
}

/** The call ring's bedside hooks (game/huskSystem HuskSystem). */
export interface BedsideRing {
  bedside: (() => { husk: number; owner: HuskOwner } | null) | null;
  onBedCall: ((husk: number, owner: HuskOwner, right: boolean) => void) | null;
}

export interface LiftParts {
  /** The run's live story block (Game.story): its `lift` save, the name and the cut people. */
  story: StorySave;
  run: Pick<RunState, 'pages'>;
  timePoint(): TimePoint;
  dev(): Readonly<DevSave>;
  log: BuildHook;
  ring: BedsideRing | null;
  /** The panels, built the first time each opens. */
  terminal(): TerminalPad;
  console(): ConsolePad;
  /** Let go of every key and touch and free the pointer as a panel opens; take them back as it closes (KeypadPrompt's). */
  release(): void;
  relock(): void;
  /** The plate card (ui/cutPlate) and the journal's page 7. */
  plate: { show(v: PlateView | null): void } | null;
  pageSeven: { setPageSeven(lines: readonly string[] | null): void } | null;
  /** Whether the journal is open on its Pages tab: page 2, read there, gives Remy's name (S10 remy.page2). */
  readingPages?(): boolean;
  /** A Husk's name learned (HuskSystem.learn). */
  learn?(source: NameSource): void;
}

/** The landing's footprint (core/baseLayout BASE_SOLIDS): the car, solid while its door is shut or it is away. */
const CAR_BOX: BaseBox = footprint(BASE_PROPS.find((p) => p.kind === 'cage')!);
const isCar = (b: BaseBox): boolean => b.minX === CAR_BOX.minX && b.maxX === CAR_BOX.maxX && b.minZ === CAR_BOX.minZ && b.maxZ === CAR_BOX.maxZ;

export class LiftSystem implements RunSystem {
  /** The session's lift state, shared with the beats (story/beats makeBeats). */
  readonly run: LiftRun = newLiftRun();
  private terminalPad: TerminalPad | null = null;
  private consolePad: ConsolePad | null = null;
  private readonly chained: BuildHook['onBuild'];
  /** Page 2 has been read this session (its name learned once). */
  private page2Read = false;

  constructor(private readonly p: LiftParts) {
    this.chained = p.log.onBuild;
    p.log.onBuild = (note, changed) => {
      this.chained?.(note, changed);
      applyBuild(p.story.lift, changed); // P13: a thick chain on the cut door; P16: the glass made whole again
    };
    if (p.ring) {
      p.ring.bedside = () => this.run.bedside;
      p.ring.onBedCall = (husk, owner, right) => void this.run.calls.push({ husk, owner, right });
    }
  }

  /** The car is open to walk into: no chain holds its door now, and it is up. */
  carOpen(): boolean {
    return this.run.motion.at === 'top' && doorOpen(this.p.story.lift, this.p.dev(), this.p.timePoint());
  }

  /** The player's collision (`live`, the maze's and the base's), less the car's box while carOpen. */
  boxes(live: BoxSource): BoxSource {
    if (!this.carOpen()) return live;
    return (x, z) => live(x, z).filter((b) => !isCar(b));
  }

  /** The axe in the player's hand (BreakHost.axe). */
  axe(): AxeId | null {
    return heldAxe(this.p.story.lift);
  }

  /** A terminal or console panel is up: time and scenes wait for it, as for a talk. */
  holding(): boolean {
    return (this.terminalPad?.isOpen ?? false) || (this.consolePad?.isOpen ?? false);
  }

  /**
   * The story's `terminal` or `console` cue (StoryParts.lift): the panel opens with the input freed, and `answer` hears
   * a `typed` input once page 7 is printed, or `takeOver` once it is pressed. Nothing when one is open already.
   */
  open(kind: 'terminal' | 'console', answer: (i: StoryInput) => void): void {
    if (this.holding()) return;
    const tp = this.p.timePoint(), dev = this.p.dev();
    this.p.release();
    if (kind === 'terminal') {
      const pad = (this.terminalPad ??= this.p.terminal());
      const found = pagesFound(this.p.run.pages);
      const extra = this.p.story.husks.extra;
      const view: TerminalOpen = found < PAGES_NEEDED ? { locked: found } : { reply: (name, line) => terminalReply(name, line, { pages: this.p.run.pages, extra }) };
      pad.open(view, (typed) => {
        this.p.relock();
        if (typed) answer({ kind: 'typed', name: typed.name, line: typed.line });
      });
      return;
    }
    const pad = (this.consolePad ??= this.p.console());
    pad.open(consoleView(tp, dev), takeOverOffered(tp, dev), (take) => {
      this.p.relock();
      if (take) answer({ kind: 'takeOver' });
    });
  }

  step(): void {
    this.p.plate?.show(this.run.plate);
    // Page 2 in your pocket (S14: the v0.2 protagonist, Remy), read in the journal: NPC_10's name (§7.2).
    if (!this.page2Read && this.p.run.pages[1] && (this.p.readingPages?.() ?? false)) {
      this.page2Read = true;
      this.p.learn?.('remy.page2');
    }
    const { lift, name } = this.p.story;
    this.p.pageSeven?.setPageSeven(lift.door && name ? pageSeven(name, lift.background ?? '') : null);
  }

  dispose(): void {
    this.p.log.onBuild = this.chained;
    if (this.p.ring) {
      this.p.ring.bedside = null;
      this.p.ring.onBedCall = null;
    }
    this.terminalPad?.dispose();
    this.consolePad?.dispose();
    this.p.plate?.show(null);
  }
}
