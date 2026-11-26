import type { Object3D, WebGLRenderer } from 'three';
import type { AudioEngine } from '../audio/audio';
import { Soundscape, type SoundFrame } from '../audio/soundscape';
import { CONFIG } from '../config';
import { GameClock, type ClockEvent } from '../core/clock';
import { YARD_CENTRE, worldToCell } from '../core/grid';
import { MapMemory } from '../core/mapMemory';
import { exitUnlocked, newRun, type RunState } from '../core/rules';
import type { Stroke } from '../core/mapMarks';
import { clearSlot, loadSlotMarks, saveSlot, saveSlotMarks, type KV, type SaveData, type Settings } from '../core/save';
import { coreDoorPoseAt, wallsAt } from '../core/timeline';
import { createWorld, type World } from '../core/world';
import { buildLandmarks } from '../render/landmarks';
import { WallDust, applyPoses, applyVaultGlyphs, buildMazeMeshes, type MazeMeshes } from '../render/maze';
import { buildBase, type BaseProps } from '../render/base';
import { buildBurrows, buildExit, buildHideSpots, buildHideVeil, buildPage, type ExitProp } from '../render/props';
import { RenderScale, settingTier, type Tier } from '../render/quality';
import { createScene, disposeObjects, shakeAmplitude, type SceneKit } from '../render/scene';
import { applySky, skyAt } from '../render/sky';
import { makeTextures } from '../render/textures';
import { DEBUG_CONTROLS, debugRequested } from '../ui/controls';
import { DebugOverlay, FrameStats, nextDawnCycle, nextWaveJump } from '../ui/debug';
import { hudDay } from '../ui/hud';
import type { RunSummary } from '../ui/menus';
import { penExit } from '../ui/pen';
import { liveBoxSource, type BoxSource } from './collision';
import { GameUi } from './gameUi';
import { Input } from './input';
import { findInteraction, type Interaction } from './interact';
import { NightFlow } from './nightFlow';
import { HeldRedraw, LockWait, PauseWatch, runLocked, type PauseReason } from './pause';
import { LOOK_RATE, newPlayer, stepPlayer, type PlayerState } from './player';
import {
  DEATH_CAPTION, SaveWarning, continueSpot, continueTime, dawnCrossed, runFlow, startSave, trappedAt, type FlowAction, type FlowEvent,
} from './runFlow';
import { debugScream, screamPlan } from './scream';
import { controlsShown, engagedAfter } from './touch';

/** Longest logic step. A tab switch or GC pause can hand one frame several seconds (Review Focus 1). */
export const clampDt = (dt: number): number => Math.min(dt, 0.1);

/** Real seconds the exit door takes to sink once the code is right. */
const DOOR_OPEN_SECONDS = 2;
/** Real seconds to fade to black when falling asleep, and when caught; then wake (or reload) under the black. */
const SLEEP_FADE_OUT = 1.2;
const CAUGHT_FADE_OUT = 1.5;
/** A hidden player is locked in place and skips collision: no wall slides through a hide spot. */
const NO_BOXES: BoxSource = () => [];

const smoothstep = (u: number): number => u * u * (3 - 2 * u);

/** What the session (main.ts) hears from a run, and the things a run asks of it. */
export interface GameHooks {
  /** True while a menu of the session's is over the run (settings). */
  menuOpen(): boolean;
  /** The pause reason changed; null means running again. */
  onPause(reason: PauseReason | null): void;
  /** The run was won or lost. Called once. */
  onEnd(summary: RunSummary): void;
  /**
   * The player died and the screen is black: the session starts the run again from `last`, the run's own latest save
   * (its last dawn's, or the New Game's) as held here whether or not storage took it, with the map's `marks` as drawn
   * (spec §9; deathSave). That ends this run. Called once, mid-frame; nothing more of this frame runs after it.
   */
  onDeath(last: SaveData, marks: Stroke[]): void;
}

export interface GameOptions {
  uiRoot: HTMLElement;
  /** Shared by every run of the session. */
  renderer: WebGLRenderer;
  audio: AudioEngine;
  seed: number;
  /**
   * Continue (or a reload after a death): start at its cycle's dawn with its pages, map, counts and core door. Its seed
   * wins over `seed`. None is a New Game, which first writes its own start save (startSave) to `slot`.
   */
  save?: SaveData | null;
  /** The save slot (1..SLOTS) the run's dawn autosaves and marks go to. */
  slot: number;
  /**
   * A reload after a death (R10): the run starts under the death fade's black, its caption still up, and fades in at
   * the reloaded dawn with a wake's hold and fade back in. Time stands still until it has.
   */
  reloaded?: boolean;
  /** The map's marks, when the session holds them (a reload): they come through even if storage refused them. */
  marks?: Stroke[];
  /** A reload after a death whose run has already said storage refused a save (M5): it says so once a run. */
  saveWarned?: boolean;
  /** Where the slot is kept; null when storage is blocked. */
  kv: KV | null;
  /** Read every frame, so a change applies at once. */
  settings: Settings;
  hooks: GameHooks;
  /** Touch mode: the touch controls instead of the pointer lock. It can also come on later (setTouch). */
  touch: boolean;
  /**
   * Auto graphics' tier: the one this device got at load (tierFor, from touch mode then and the screen's short side).
   * Touch mode coming on later does not change it.
   */
  autoTier: Tier;
}

/** One run, from its first frame to dispose(). */
export class Game {
  readonly seed: number;
  readonly world: World;
  readonly player: PlayerState;
  readonly view: SceneKit;
  readonly input: Input;
  readonly maze: MazeMeshes;
  readonly clock: GameClock;
  readonly run: RunState = newRun();
  readonly memory: MapMemory;
  /** The Husks, hiding, breath and the lantern. */
  readonly night: NightFlow;
  readonly ui: GameUi;
  /** Game seconds per real second. The debug keys 1/2/3 set it. */
  timeScale = 1;
  /** Present with ?debug=1. */
  readonly debug: DebugOverlay | null;
  readonly audio: AudioEngine;
  private readonly soundscape: Soundscape;
  /** The soundscape's frame: the live player, Husks and moving pieces, with the rest refreshed in place each frame. */
  private readonly sound: SoundFrame;
  private readonly dust = new WallDust();
  /** Indexed by page - 1. */
  private readonly pageProps: Object3D[];
  private readonly exitProp: ExitProp;
  /** The base's buildings, fields, forest and campfire. */
  private readonly base: BaseProps;
  private readonly doc: Document;
  /** 0..1 while the exit door sinks; -1 until the right code is entered. */
  private doorOpen = -1;
  /** The viewSeconds at which the core door was opened in this session, null before; corePose() reads it. */
  private coreDoorOpenedAt: number | null = null;
  /** Why the run is paused (null while it runs), and whether the sound is suspended for it. */
  private readonly pause = new PauseWatch();
  /** A pointer lock asked for and not yet answered: the run waits for it without the pause menu (M3). */
  private readonly lockWait = new LockWait();
  /** The scene costs a full render; held still under a menu it is redrawn only now and then (M16). */
  private readonly redraw = new HeldRedraw();
  private readonly stats = import.meta.env.DEV ? new FrameStats() : null;
  /** Trims the resolution to hold the frame rate; fed only frames of play. */
  private readonly renderScale = new RenderScale();
  private raf = 0;
  private last = -1;
  /** Real seconds of play, for what the view animates on its own (glyph pulse, fire, shake); still while paused. */
  private viewSeconds = 0;
  /** Touch mode: see the getter. */
  private touchMode = false;
  /** Touch mode held upright: the rotate card is up, and nothing engages the run until it is sideways again. */
  private upright = false;
  /** See lastSave. */
  private latest: SaveData;
  /** The run's one toast for a save storage refused (M5). */
  private readonly saveWarning: SaveWarning;

  constructor(private readonly opts: GameOptions) {
    const { renderer, kv, slot } = opts;
    // A New Game writes its start save first, so a death before the first dawn reloads day 1 (Review Focus 2); its
    // marks go with it, empty, so none of the slot's old run's come back.
    const save = opts.save ?? startSave(opts.seed);
    const stored = opts.save ? true : saveSlot(kv, slot, save, []);
    this.saveWarning = new SaveWarning(opts.saveWarned);
    this.latest = save;
    this.seed = save.seed;
    this.audio = opts.audio;
    this.world = createWorld(this.seed);
    this.memory = new MapMemory(save.seen);
    const { pages, caught, nightsOutside, coreDoorOpen } = save;
    Object.assign(this.run, { pages: [...pages], caught, nightsOutside, coreDoorOpen });
    this.view = createScene(renderer, this.graphicsTier());

    const tex = makeTextures();
    const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    for (const t of Object.values(tex)) t.anisotropy = anisotropy;
    this.maze = buildMazeMeshes(this.world, tex);
    this.view.scene.add(this.maze.group, this.dust.points);
    this.pageProps = this.world.pages.map((pp) => buildPage(pp, tex));
    this.exitProp = buildExit(this.world.exit);
    this.base = buildBase(tex);
    this.view.scene.add(
      buildLandmarks(this.world), buildHideSpots(this.world.hideSpots, tex), buildBurrows(this.world.burrows, tex), this.exitProp, this.base, ...this.pageProps,
    );
    this.syncPages();
    const veil = buildHideVeil(tex);
    this.view.camera.add(veil);
    this.night = new NightFlow(this.world, this.view.scene, veil, this.run);
    this.compileAll();
    // Continue wakes at the dawn of the saved cycle, where the player stood then; a new run (cycle 0) starts at the
    // morning of day 1 at SPAWN, by the hatch. A core door opened before this session stands open from the first frame.
    // A spot inside a vault or the shut sealed block (only a hand-edited import names one) starts at SPAWN too (M6).
    const start = continueTime(save.cycle);
    this.clock = new GameClock(this.world.vaults, start);
    this.player = newPlayer(YARD_CENTRE);
    const trapped = (cell: number): boolean => trappedAt(this.world, this.run, cell);
    Object.assign(this.player, continueSpot(save.pos, liveBoxSource(this.world, start, this.corePose()), trapped));
    this.soundscape = new Soundscape(this.audio, this.world.vaults.map((vault, i) => ({ vault, door: this.maze.pieces.vaultDoors[i] })));
    this.sound = {
      // Only the Husks in range of the player: the frozen ones far off make no sound.
      dt: 0, tp: this.clock.timePoint(), player: this.player, hidden: false, silentSteps: false, husks: this.night.active, movers: this.maze.moving,
    };

    const run = { world: this.world, memory: this.memory, run: this.run, player: this.player, night: this.night };
    this.ui = new GameUi(opts.uiRoot, run, () => this.startEscape(), () => this.audio.buzz());
    const canvas = renderer.domElement;
    this.doc = canvas.ownerDocument;
    this.input = new Input(canvas, this.doc, this.ui.touchSource);
    this.setTouch(opts.touch);
    canvas.addEventListener('click', this.onCanvasClick);
    // A hidden tab stops requestAnimationFrame, so the pause (and the sound going off) cannot wait for a frame.
    this.doc.addEventListener('visibilitychange', this.onFocusChange);
    this.doc.addEventListener('pointerlockchange', this.onLockAnswer);
    this.doc.addEventListener('pointerlockerror', this.onLockAnswer);

    // The map pen: a Continue brings back the slot's marks, each finished stroke is saved, and Done or M takes the
    // mouse back (in touch mode, engages). Esc leaves it free (disengaged), so the run lands on its pause menu.
    const journal = this.ui.journal;
    journal.setMarks(opts.marks ?? (opts.save ? loadSlotMarks(kv, slot, this.seed) : []));
    journal.onMarksChanged = (strokes) => {
      saveSlotMarks(this.opts.kv, this.opts.slot, this.seed, strokes);
    };
    journal.onPenDone = (how) => {
      if (penExit(how).relock) this.requestLock();
      else if (this.touch) this.disengage('pause');
    };
    this.debug = debugRequested(location.search) ? this.createDebug(this.ui.root) : null;
    if (opts.reloaded) this.ui.blackout.start(0, () => {}, DEATH_CAPTION);
    this.warnIfRefused(stored); // blocked storage refuses even the start save: say so from the first frame
  }

  /**
   * The run's latest save as this session built it: the one it started from (a New Game's start save, a Continue's,
   * a reload's), then each dawn's, whether or not storage took it. A death reloads from it; Export save downloads it.
   */
  get lastSave(): SaveData {
    return this.latest;
  }

  /** Whether this run has said storage refused a save (M5); a death's reload carries it (GameOptions.saveWarned). */
  get saveWarned(): boolean {
    return this.saveWarning.given;
  }

  /** The run's first refused save puts up a toast pointing to Export save (M5); any other save says nothing. */
  private warnIfRefused(stored: boolean): void {
    const toast = this.saveWarning.after(stored);
    if (toast) this.ui.notify(toast);
  }

  start(): void {
    if (this.raf) return;
    this.input.flush(); // nothing pressed before the start fires after it
    this.last = -1;
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** Touch mode: the touch controls are up, prompts drop their key hints, and engagement stands in for the pointer lock. */
  get touch(): boolean {
    return this.touchMode;
  }

  /**
   * Turns touch mode on or off, mid-run too; the pointer lock and engagement never hold together after either.
   * - On (the session's first touch): a run playing under the pointer lock plays on engaged, with the mouse freed, so
   *   the Pause button (not the lock) is what pauses it.
   * - Off (a mouse press after a late first touch): engagement lets go, as it no longer stands in for the lock. A run
   *   that was playing asks for the lock in that press (a user gesture); a refusal lands on "Click to resume".
   */
  setTouch(on: boolean): void {
    if (on === this.touchMode) return;
    const playing = this.pause.reason === null;
    this.touchMode = on;
    this.ui.setTouch(on);
    if (on) {
      if (this.input.locked) this.handBackLock();
      return;
    }
    this.disengage('pause');
    if (playing) this.requestLock();
  }

  /** Touch mode with the pointer lock held: the run plays on engaged instead, and the lock goes. */
  private handBackLock(): void {
    this.requestLock();
    this.doc.exitPointerLock();
  }

  /**
   * The rotate card went up (true) or down. Up, the run lets go of the player and every finger is released, so it
   * pauses. Down, nothing changes (engagedAfter's 'landscape'): the run waits on its pause menu for the Resume tap.
   */
  setUpright(on: boolean): void {
    this.upright = on;
    if (on) this.disengage('portrait');
  }

  /**
   * Takes the run's input back; call from a click or tap. In touch mode it engages at once, unless the rotate card is
   * up (a keyboard can still press Enter or M under it). Otherwise it asks for the pointer lock, and a refusal leaves
   * the run paused on "Click to resume".
   */
  requestLock(): void {
    const touch = this.ui.touchSource;
    if (this.touch) {
      if (!this.upright) touch.engaged = engagedAfter(touch.engaged, 'resume');
      return;
    }
    this.lockWait.asked(performance.now());
    this.input.requestLock();
  }

  /** Stops the run and frees all it made: listeners, its UI layer, the scene's GPU resources and its sounds. */
  dispose(): void {
    this.stop();
    const canvas = this.view.renderer.domElement;
    canvas.removeEventListener('click', this.onCanvasClick);
    this.doc.removeEventListener('visibilitychange', this.onFocusChange);
    this.doc.removeEventListener('pointerlockchange', this.onLockAnswer);
    this.doc.removeEventListener('pointerlockerror', this.onLockAnswer);
    this.input.dispose();
    if (this.doc.pointerLockElement === canvas) this.doc.exitPointerLock();
    this.night.reset();
    this.soundscape.stop();
    this.debug?.dispose();
    this.ui.dispose();
    this.view.dispose();
    disposeObjects(...this.pageProps); // taken pages are no longer in the scene
  }

  private readonly onCanvasClick = (): void => {
    if (this.ui.journal.drawing) return; // the cursor is the pen: a lock now would leave it nothing to press Done with
    this.requestLock();
  };
  private readonly onFocusChange = (): void => {
    if (this.doc.hidden) this.disengage('hidden'); // fingers on the glass when the tab went are not on it now
    this.checkPause();
  };
  private readonly onLockAnswer = (): void => {
    this.lockWait.answered();
    // A lock asked for before touch mode came on and granted after it: engagement takes over, as in setTouch.
    if (this.touch && this.input.locked) this.handBackLock();
    this.checkPause();
  };

  /**
   * Touch mode's lost lock: the Pause button, Esc, a hidden tab or turning upright. Every finger is let go, so nothing
   * walks on.
   */
  private disengage(e: 'pause' | 'hidden' | 'portrait'): void {
    const touch = this.ui.touchSource;
    touch.engaged = engagedAfter(touch.engaged, e);
    touch.release();
  }

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const elapsed = this.last < 0 ? 0 : (now - this.last) / 1000;
    this.last = now;
    const workStart = performance.now();

    const paused = this.checkPause();
    // A paused frame still draws, but no time passes for anything that plays: logic, animation and sound timers.
    const dt = paused ? 0 : clampDt(elapsed);
    this.viewSeconds += dt;
    this.keepQuality(paused ? 0 : elapsed);
    this.update(dt, paused);
    if (!this.raf) return; // a death handed the session a reload, which disposed this run
    if (this.redraw.due(now, paused !== null)) this.draw(dt, paused !== null);
    const tp = this.clock.timePoint();
    this.ui.updateHud(tp);
    if (this.run.status === 'playing') { // not `paused`: read before update, it misses the frame that ends the run
      const sound = this.sound; // after draw, whose applyPoses lists the pieces moving this frame
      sound.dt = dt;
      sound.tp = tp;
      sound.hidden = this.night.hiddenIn >= 0;
      sound.silentSteps = this.ui.blackout.active || this.doorOpen >= 0;
      this.soundscape.update(sound);
    }
    this.debug?.update(now, tp, this.player, this.timeScale, this.run.pages, this.night, this.run);

    this.stats?.record(now, elapsed, performance.now() - workStart, this.view.renderer.info);
  };

  /** The graphics tier the Graphics setting picks now: High, Low, or Auto's (the device's at load). */
  private graphicsTier(): Tier {
    return settingTier(this.opts.autoTier, this.opts.settings.quality);
  }

  /**
   * Keeps the view at the tier the Graphics setting picks (read every frame, so a change in Settings applies at once)
   * and at the render scale the frame rate calls for. A new tier starts the scale afresh. The scale hears only frames
   * of play (`played` is 0 while paused), at their true length but for CONFIG.QUALITY.maxFrame at most (RenderScale
   * caps them, not clampDt's 0.1 s, so a step's gain shows even below 10 fps while a hitch stays one slow frame).
   */
  private keepQuality(played: number): void {
    const tier = this.graphicsTier();
    this.renderScale.setTier(tier);
    const rescaled = this.renderScale.frame(played);
    if (!rescaled && tier === this.view.quality.tier) return;
    if (this.view.setQuality(tier, this.renderScale.scale)) this.compileAll(); // shadows on or off: every lit shader changed
  }

  /**
   * Compiles every material in the scene, the Husks' and the veil's too, so nightfall and the first hide never stall
   * on a shader compile.
   */
  private compileAll(): void {
    const { renderer, scene, camera } = this.view;
    this.night.warmUp(() => renderer.compile(scene, camera));
  }

  /**
   * Works out the pause reason, tells the session when it changes, suspends or resumes the sound to match, and puts the
   * touch controls up or away.
   */
  private checkPause(): PauseReason | null {
    const exitPanelOpen = this.ui.exitPanel.isOpen;
    const changed = this.pause.update({
      // The escape needs no input, so the door sinks on to the end screen with the pointer free.
      locked: runLocked(this.input.locked, this.touch, this.ui.touchSource.engaged, this.doorOpen >= 0),
      tabHidden: this.doc.hidden,
      menuOpen: exitPanelOpen || this.opts.hooks.menuOpen() || this.ui.journal.drawing, // drawing stops time
      status: this.run.status,
      exitPanelOpen,
      lockPending: this.lockWait.pending(performance.now()),
    });
    const { reason, soundOff } = this.pause;
    if (changed.reason) {
      if (reason === null) this.input.flush(); // keys pressed in a menu never reach the run (T7)
      this.opts.hooks.onPause(reason);
    }
    if (changed.sound) {
      if (soundOff) this.audio.suspend();
      else this.audio.resume();
    }
    this.ui.touchSource.show(controlsShown(this.touch, reason, this.ui.journal.drawing));
    return reason;
  }

  private update(dt: number, paused: PauseReason | null): void {
    const input = this.input.poll(); // polled while paused too, so nothing queues up for the resume
    if (this.opts.settings.invertY) input.lookDY = -input.lookDY;
    // In touch mode Pause (or Esc) lets go, as Esc frees the pointer lock on a desktop; the next frame pauses.
    if (this.touch && input.pause) this.disengage('pause');
    this.ui.use = null;
    if (paused) {
      if (this.ui.exitPanel.isOpen) this.ui.overlayKeys(input); // E or Esc still closes the exit panel
      return;
    }
    if (this.ui.blackout.active) {
      this.ui.blackout.step(dt); // time stands still under the fade
      return;
    }
    // The clock also stands still while the door opens, so nothing can end the run under the escape.
    if (this.doorOpen >= 0) this.stepDoor(dt);
    else for (const e of this.clock.advance(dt * this.timeScale)) this.onClockEvent(e);
    if (this.run.status !== 'playing' || this.ui.blackout.active) return; // a catch, a win or a vault that sealed the run (the clock never ends it)
    const tp = this.clock.timePoint();
    const night = this.night;
    // Walls are posed for the new time first, so one that closed over the player pushes them out this step.
    const boxes = liveBoxSource(this.world, tp, this.corePose());
    const hidden = night.hiddenIn >= 0;
    const free = this.ui.overlayKeys(input) && !hidden;
    const look = LOOK_RATE * this.opts.settings.sensitivity;
    stepPlayer(this.player, free ? input : { ...input, forward: 0, strafe: 0, sprint: false }, hidden ? NO_BOXES : boxes, dt, look);
    night.holdView(this.player);
    const busy = this.ui.pageOverlay.isOpen || this.ui.exitPanel.isOpen || this.doorOpen >= 0;
    if (input.journal && !busy && !hidden) this.ui.toggleJournal(); // no journal from inside the vines
    if (input.pen && !busy && !hidden) this.openPen();
    this.ui.stepMap(dt, tp);
    if (input.lantern) night.toggleLantern(tp.phase);
    if (hidden) {
      this.ui.use = { kind: 'stepOut' };
      if (input.interact) night.stepOut(this.player, boxes);
    } else {
      const target = busy ? null : findInteraction(this.player, this.world, this.run, tp);
      this.ui.use = target;
      if (target && input.interact) this.interact(target);
    }
    if (this.doorOpen >= 0) return;
    night.sync(tp);
    const event = night.step(dt, input.forward !== 0 || input.strafe !== 0, this.player, boxes);
    // The Husks that rose this frame (once the big shift is done, or after a debug jump) scream from their burrows: the
    // nearest CONFIG.SCREAM.maxVoices of them.
    for (const c of screamPlan(night.takeRisen(), Math.random, this.player)) this.audio.scream(c.pos, c);
    if (night.airEvent === 'in') this.ui.journal.close(); // no journal from inside the vines, as with a hide by hand
    if (event === 'flush') this.ui.journal.close();
    else if (event === 'caught') this.act({ kind: 'catch' });
  }

  /** M: the pen on the journal map. The mouse is freed to be the pen; drawing pauses the run as a menu does. */
  private openPen(): void {
    this.ui.openPen();
    if (this.doc.pointerLockElement) this.doc.exitPointerLock();
  }

  private interact(t: Interaction): void {
    this.ui.journal.close();
    if (t.kind === 'page') this.takePage(t.page);
    else if (t.kind === 'exit' && exitUnlocked(this.run.pages)) this.ui.exitPanel.open(this.run.pages);
    else if (t.kind === 'hide') this.night.hide(t.spot, this.player);
    else if (t.kind === 'coreDoor') this.openCoreDoor();
    else if (t.kind === 'bedroll') {
      // Wake at this cycle's dawn while the screen is black (ruling R4). The clock jumps there, so waves 2 and 3 and
      // the vault doors are applied under the fade: the walls are read from the time.
      this.ui.blackout.start(SLEEP_FADE_OUT, () => this.flow({ kind: 'sleep', night: this.clock.day }));
      this.ui.use = null;
    }
  }

  private pagesFound(): number {
    return this.run.pages.filter(Boolean).length;
  }

  private takePage(page: number): void {
    this.run.pages[page - 1] = true;
    this.syncPages();
    this.ui.openPage(page);
    this.ui.notify(`Page ${this.pagesFound()}/${CONFIG.PAGES}`);
    this.audio.pickup();
  }

  /** Collected pages leave the world, and the exit dials light once every page is held. */
  private syncPages(): void {
    this.pageProps.forEach((o, i) => {
      if (this.run.pages[i]) o.removeFromParent();
    });
    this.exitProp.setLit(exitUnlocked(this.run.pages));
  }

  /**
   * The core door's pose now: shut (1) until the run opens it, then sinking over SEALED.doorTime real seconds. A run
   * whose door was opened before this session (no opening time here) has it open from the first frame.
   */
  private corePose(): number {
    return this.run.coreDoorOpen ? coreDoorPoseAt(this.coreDoorOpenedAt ?? -Infinity, this.viewSeconds) : 1;
  }

  /** The core door opens for good: the walls, the Husks' paths and the map's sight lines take it from now on. */
  private openCoreDoor(): void {
    if (this.run.coreDoorOpen) return;
    this.run.coreDoorOpen = true;
    this.coreDoorOpenedAt = this.viewSeconds;
    this.night.setWalls(wallsAt(this.world, this.clock.timePoint(), this.run)); // the Husks path through it at once (ruling R13)
    this.ui.notify('The sealed door grinds open.');
  }

  private startEscape(): void {
    this.doorOpen = 0;
    this.audio.doorOpen(DOOR_OPEN_SECONDS);
  }

  /** Sinks the exit door; once it is down the run is won and the end screen comes up. */
  private stepDoor(dt: number): void {
    this.doorOpen = Math.min(1, this.doorOpen + dt / DOOR_OPEN_SECONDS);
    this.exitProp.setOpen(smoothstep(this.doorOpen));
    if (this.doorOpen >= 1) this.flow({ kind: 'win' });
  }

  private onClockEvent(e: ClockEvent): void {
    const tp = this.clock.timePoint();
    if (e.type === 'phase' && e.phase === 'dusk') this.audio.horn();
    else if (e.type === 'phase' && e.phase === 'night') this.night.sync(tp);
    else if (e.type === 'phase' && e.phase === 'dawn') this.flow({ kind: 'dawn', cycle: e.day });
    else if (e.type === 'wave' || e.type === 'vaultWarn' || e.type === 'vaultClosed') {
      this.night.setWalls(wallsAt(this.world, tp, this.run)); // the Husks path round the new walls at once (ruling R13)
      if (e.type === 'vaultWarn') this.ui.notify('The vault door is grinding shut.');
      if (e.type === 'vaultClosed') this.flow({ kind: 'vaultClosed', vaultCell: this.world.vaults[e.vault].cell, god: this.night.god });
    }
  }

  /**
   * Every turning point of the run comes through here: every dawn (the clock's own, every wake and the debug jumps,
   * ruling R4), a vault shutting, the end of a catch or sleep fade and the win. runFlow decides; this does.
   */
  private flow(e: FlowEvent): void {
    const s = { status: this.run.status, playerCell: worldToCell(this.player.x, this.player.z), caughtTonight: this.night.caughtTonight };
    for (const a of runFlow(e, s)) this.act(a);
  }

  private act(a: FlowAction): void {
    switch (a.kind) {
      case 'catch':
        return this.onCaught();
      case 'countCaught':
        this.run.caught++;
        return this.night.clear();
      case 'reload':
        return this.opts.hooks.onDeath(this.latest, this.ui.journal.marks.map((s) => [...s]));
      case 'wake':
        return this.clock.wakeAtDawn(a.cycle);
      case 'dawn':
        this.night.dawn();
        if (a.nightOutside) this.run.nightsOutside++;
        return;
      case 'save': {
        const { pages, caught, nightsOutside, coreDoorOpen } = this.run;
        const { x, z, yaw } = this.player;
        // The marks follow the save: a same-seed New Game that drew nothing never brings back the old run's on Continue.
        const data: SaveData = {
          v: 2, seed: this.seed, cycle: a.cycle, pages: [...pages], caught, nightsOutside, seen: this.memory.toJSON(), pos: { x, z, yaw }, coreDoorOpen,
        };
        this.latest = data; // held even if storage refuses it: a death still resumes this dawn
        this.warnIfRefused(saveSlot(this.opts.kv, this.opts.slot, data, this.ui.journal.marks));
        return;
      }
      case 'clearSave':
        return clearSlot(this.opts.kv, this.opts.slot);
      case 'end':
        return this.end(a.won);
    }
  }

  /**
   * Caught in the open, or sealed in a vault: death. Every overlay closes and the screen fades to black on "The maze
   * took you.". Under the black the run reloads its last save.
   */
  private onCaught(): void {
    if (this.ui.blackout.active) return;
    this.ui.closeOverlays();
    this.night.noteCaught();
    this.ui.blackout.start(CAUGHT_FADE_OUT, () => this.flow({ kind: 'caught', night: this.clock.day }), DEATH_CAPTION);
  }

  /** Won or lost (runFlow has cleared the save): every sound stops, the pointer is freed for the end screen's buttons. */
  private end(won: boolean): void {
    this.ui.endRun();
    this.run.status = won ? 'won' : 'lost';
    this.soundscape.stop();
    if (this.doc.pointerLockElement) this.doc.exitPointerLock();
    const { caught, nightsOutside } = this.run;
    this.opts.hooks.onEnd({ won, day: hudDay(this.clock.timePoint()), pages: this.pagesFound(), nightsOutside, caught, seed: this.seed });
  }

  /** Paused, the view still draws but holds still: no glyph pulse, fire flicker or shake. */
  private draw(dt: number, paused: boolean): void {
    const { camera, renderer, scene } = this.view;
    const tp = this.clock.timePoint();
    applyPoses(this.maze, this.world, tp, this.corePose());
    applyVaultGlyphs(this.maze, this.world, tp, this.viewSeconds);
    const sky = skyAt(tp);
    applySky(sky, this.view.lights, scene);
    this.view.fitFarToFog(sky.fogFar); // at night the 25 m fog hides all past 35 m, so none of it is drawn
    this.view.sunDir.copy(sky.sunDir);
    this.dust.update(dt, this.maze.moving, sky.fogColor);
    if (!paused) this.base.update(this.viewSeconds); // the fire's flicker has a random part, so frozen time is not enough
    this.night.animate(dt);
    this.view.setLantern(this.night.lanternOn);

    const p = this.player;
    // The grind shakes only the rendered camera; the player's own position never sees it.
    this.view.placeEye(p, paused ? 0 : shakeAmplitude(this.maze.moving, p.x, p.z), this.viewSeconds);
    this.view.followShadow(p.x, p.z);
    renderer.render(scene, camera);
  }

  private createDebug(uiRoot: HTMLElement): DebugOverlay {
    const debug = new DebugOverlay(uiRoot, this.world);
    debug.addKey('1', DEBUG_CONTROLS['1'], () => (this.timeScale = 1));
    debug.addKey('2', DEBUG_CONTROLS['2'], () => (this.timeScale = 10));
    debug.addKey('3', DEBUG_CONTROLS['3'], () => (this.timeScale = 60));
    debug.addKey('N', DEBUG_CONTROLS['N'], () => {
      const from = this.clock.timePoint(), to = nextWaveJump(from);
      if (!to) return;
      this.clock.jumpTo(to);
      const crossed = dawnCrossed(from, to); // that dawn's own cycle is the one saved (M4)
      if (crossed !== null) this.flow({ kind: 'dawn', cycle: crossed });
    });
    // D alone strafes right, so the dawn jump needs Alt (Option).
    debug.addKey('Alt+D', DEBUG_CONTROLS['Alt+D'], () => {
      const cycle = nextDawnCycle(this.clock.timePoint());
      if (cycle === null) return;
      this.clock.wakeAtDawn(cycle);
      this.flow({ kind: 'dawn', cycle });
    });
    debug.addKey('P', DEBUG_CONTROLS['P'], () => {
      this.run.pages.fill(true);
      this.syncPages();
      this.ui.notify(`Page ${CONFIG.PAGES}/${CONFIG.PAGES} (debug)`);
    });
    debug.addKey('O', DEBUG_CONTROLS['O'], () => this.openCoreDoor());
    debug.addKey('Alt+R', DEBUG_CONTROLS['Alt+R'], () => (debug.reveal = !debug.reveal)); // R centres the journal map (ruling R12)
    debug.addKey('Alt+M', DEBUG_CONTROLS['Alt+M'], () => this.ui.toggleMapReveal());
    debug.addKey('G', DEBUG_CONTROLS['G'], () => this.ui.notify(`God mode ${(this.night.god = !this.night.god) ? 'on' : 'off'}`));
    debug.addKey('H', DEBUG_CONTROLS['H'], () => this.ui.notify(this.night.debugSpawn(this.player, this.clock.timePoint())));
    debug.addKey('K', DEBUG_CONTROLS['K'], () => {
      const c = debugScream(this.player);
      this.audio.scream(c.pos, c);
    });
    let muted = false;
    debug.addKey('Alt+V', DEBUG_CONTROLS['Alt+V'], () => {
      this.audio.setMaster((muted = !muted) ? 0 : this.opts.settings.volume);
      this.ui.notify(`Sound ${muted ? 'off' : 'on'}`);
    });
    return debug;
  }
}
