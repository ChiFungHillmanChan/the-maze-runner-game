import { readFileSync } from 'node:fs';
import { GATE_PAIRS, wheelSpot } from '../../src/story/northGate';
import { makeLoopBeats, northGateBeat } from '../../src/story/beats/loop';
import { mementoSpots } from '../../src/story/mementos';
import { releaseClean, variantFacts } from '../../src/story/endingVariants';
import { doneOn } from '../../src/story/todos';
import { wallsAt } from '../../src/core/timeline';
import { LEAD_FAR } from '../../src/story/lead';
import { humanityOf } from '../../src/story/humanity';
import * as THREE from 'three';
import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import type { MusicFrame } from '../../src/audio/musicDirector';
import { PieceLoader, armWhenReady } from '../../src/audio/musicLoader';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { ENDINGS_KEY, loadBook, loadSlot, saveBook, saveSlot, type KV, type PlayerBody, type SaveData, type Settings } from '../../src/core/save';
import { SECTOR_OF_CELL, isYard } from '../../src/core/sectors';
import { sessionBook } from '../../src/game/endingsSession';
import { Game, MUSIC_ARM_AFTER, type GameOptions } from '../../src/game/Game';
import type { UiRun } from '../../src/game/gameUi';
import { ARM, ChaseRig, PIVOT_Y, blendCam, handPoint, lookNearChase, wideFov } from '../../src/game/chase';
import { FOLIAGE_SEE } from '../../src/render/base/trees';
import { liveBoxSource } from '../../src/game/collision';
import type { InputFrame } from '../../src/game/input';
import { COMPILE_DEADLINE_MS, PeopleSystem } from '../../src/game/people';
import { LOOK_RATE, MAX_PITCH } from '../../src/game/player';
import { RunnerSystem } from '../../src/game/runner';
import { CHASE_TIPS, DEATH_CAPTION, NAMES_KEPT, endingActions, startSave, type DeathReload, type FlowAction, type FlowEvent } from '../../src/game/runFlow';
import { createWorld } from '../../src/core/world';
import { learnedFlag } from '../../src/story/huskNames';
import { firstLost } from '../../src/story/lostName';
import type { SceneGate } from '../../src/game/cutscene';
import type { RunSystem, StepFrame } from '../../src/game/system';
import type { BoardView } from '../../src/people/board';
import { diedOn, isAlive } from '../../src/people/lives';
import { placeSpot, type Spot } from '../../src/people/places';
import { becomeRunner, grantForecast } from '../../src/people/runner';
import { CHART_BOARD } from '../../src/people/runnerPlaces';
import { applyTrust, hasFlag, setFlag } from '../../src/people/state';
import { PHASE_START, newDev, zeroTodoDays } from '../../src/story/devlog';
import { type Beat, type PropView, type SceneSite, type StoryCue, type StoryInput, type StoryRules } from '../../src/story/beat';
import { F, MISSION_IDS, memoryId, mission, type BookId, type MissionId, type SceneId } from '../../src/story/ids';
import { suggestName } from '../../src/story/names';
import type { SceneFrame } from '../../src/story/scene';
import { SCENES, sceneFor } from '../../src/story/scenes/index';
import { WATCHERS, foundDue, makeOpeningBeats } from '../../src/story/beats/opening';
import { WOKE } from '../../src/story/beats/open';
import { newStory } from '../../src/story/state';
import { bedsOf, inBed } from '../../src/story/cutBeds';
import { noteY, wallNotes } from '../../src/story/wallNotes';
import { REMY_BY_FIRE, REMY_BY_LIFT } from '../../src/story/remy';
import { wallNotesBeat } from '../../src/story/beats/wallNotes';
import { isRaised, ladderStep } from '../../src/story/ladder';
import { testLabel, type EndingsBook, type ReachedEnding } from '../../src/story/book';
import { endingTitle } from '../../src/story/endings';
import { S5 } from '../../src/story/script/s5';
import { HUSK_COUNT, HUSK_HOLDS, OWN_HUSK, huskOf, rescuedFlag, type HuskOwner } from '../../src/people/husks';
import { breakable, burntFlag } from '../../src/people/breakables';
import { BURN_SECONDS } from '../../src/game/breaks';
import { TRUCK_HOME, YARD_EDGE, jamPose, seatOf, shutOutSpot, type TruckPose } from '../../src/core/truck';
import type { Interaction } from '../../src/game/interact';
import { BARRED, CLOSING_OUT, JAMMED } from '../../src/game/truck';
import { BELOW_LIGHT } from '../../src/game/below';
import { afterMovie } from '../../src/game/endingMovies';
import { CLIMB_UP, OIL_OUT, burrowBeat } from '../../src/story/beats/burrow';
import { CHAIN_AT, LIFT, LIFT_SPOT, newLiftRun } from '../../src/story/lift';
import { AXE_SPOT, liftBeat } from '../../src/story/beats/lift';
import { CLIMB, CLIMB_DOWN, GRIP, KIT_SLIP, REACH_FOR, climbBeat } from '../../src/story/beats/climb';
import { shiftPoseAt } from '../../src/core/timeline';
import { gapSite, nowhereSite } from '../story/jumpSites';
import { FOOT, ROUTE, TOP, kitRoute, kitWatch, lookAt, perchOf } from '../../src/story/climbRoute';
import { OIL_SECONDS, burrowBoxes, burrowStart, heartSpot, isBelow, mouthAt, pathCentre, upSpot } from '../../src/story/burrow';
import { GREY_ORIGIN, isGray } from '../../src/story/grey';
import { GREY } from '../../src/render/grey/greySky';
import { GARDEN_SPOT, newDeep } from '../../src/story/deep';
import { climbSite } from '../../src/story/deepSites';
import { exitSites, standLayout } from '../../src/story/exitStand';
import { readFor } from '../../src/story/scene';
import { heldLine, peopleCards, peopleRows } from '../../src/ui/peopleTab';
import { catchSite, movieSite } from '../../src/story/movies';
import { canvasClickLocks } from '../../src/game/pause';
import type { StoryParts } from '../../src/game/storyHost';
import { makeBoxBeats } from '../../src/story/beats/box';
import { gunBoxBeat } from '../../src/story/beats/gunBox';
import { boxPassword, boxSite } from '../../src/story/box';
import { BOX_LID_OPEN } from '../../src/render/storyProps';
import { controlsShown } from '../../src/game/touch';
import { GUN_RECOIL, type ShotTarget } from '../../src/story/gun';
import { HAUL_CARD, HAUL_CRATES, HAUL_IN, HAUL_LOADED, HAUL_STORE } from '../../src/story/truck';
import { FIRE_HINT } from '../../src/ui/gunHud';
import { GLOW_NAME } from '../../src/render/husk/glowLayer';
import { GLOW, glowLevel, glowStart } from '../../src/core/glow';
import { loadGraphics, presetValues, type Preset } from '../../src/render/gfx/settings';
import { boardLines } from '../../src/ui/chartBoard';
import { boardHeading } from '../../src/ui/missionBoard';
import type { DutyBoardView } from '../../src/story/dutyBoard';
import { MID, SIDE_UNIT, WALL_FACE, anchorOf, canPass, cellCenter, cellIdx, worldToCell } from '../../src/core/grid';
import { BASE_PROPS, BEDROLL_ANCHOR, toWorld } from '../../src/core/baseLayout';
import type { ExitProp } from '../../src/render/props';
import { skyAt } from '../../src/render/sky';
import { FootDust } from '../../src/render/footDust';
import type { FootRing } from '../../src/render/footfall';
import { ROOM_WAKE } from '../../src/core/baseLayout';
import { tpAt } from '../../src/core/hours';
import { ROSTER_START, UNNAMED_ACTORS, rosterOf } from '../../src/people/roster';
import { strikeFlag } from '../../src/story/castLines';
import { deleteName } from '../../src/story/deleteTool';
import { appendEntry } from '../../src/story/devlog';
import { B_ENDINGS } from '../../src/story/endingSites';
import { NIGHT_SEVEN } from '../../src/story/lastNights';
import { NIGHT_SIX, n6Flag } from '../../src/story/nightSix';
import { NIGHT_TALK } from '../../src/story/script/s7night';
import { worldSpots } from '../../src/story/worldSpots';
import { WallDust } from '../../src/render/maze';
import { endingCardView } from '../../src/ui/endingView';
import { Blackout as RealBlackout } from '../../src/ui/overlays';
import { hudDay } from '../../src/ui/hud';
import { HUSK_POOL, firstStare } from '../../src/game/nightFlow';
import { HUSK_H } from '../../src/render/husk/pure/frame';
import { HERD_NAME } from '../../src/render/husk/herd';
import { huskMaterials } from '../../src/render/husk/materials';
import { huskShape } from '../../src/render/husk/shape';
import { VIEW_FOV, disposeObjects, setChosenSource, skyView } from '../../src/render/scene';
import { BODY_IDS } from '../../src/people/bodies';
import { CAST, type NpcId } from '../../src/people/cast';
import { EYE_LINE, prepareBody, type CharacterKit, type Motion } from '../../src/render/characters';
import { GraphicsController } from '../../src/render/gfx/controller';
import { Finish } from '../../src/render/gfx/finish';
import { MainWarm } from '../../src/render/gfx/mainWarm';
import { ShadowWarm } from '../../src/render/gfx/shadowWarm';
import { DEPTH_WAIT_S, HIDE_OVER_HEAD, type PeopleView } from '../../src/render/people';
import { buildGrass, type GrassUniforms } from '../../src/render/base/grass';
import { Surfaces } from '../../src/render/gfx/surfaces';
import { fakeRenderer } from '../render/fakeRenderer';
import { RIG_BONES, synthBody } from '../render/synthBody';
import { day1Save, rollbackSave } from '../../src/game/carry';
import { TODO_EXTRA } from '../../src/story/script/s18';

// Game itself, on a real world, clock, night and run systems, with only what needs a browser stood in for: the UI
// layer (GameUi), the input and the pointer lock (Input, RunControl), the WebGL scene kit and the soundscape. A frame
// is driven by hand through requestAnimationFrame.

const fakes = vi.hoisted(() => {
  /** The talk panel as Game's people drive it. */
  class Panel {
    isOpen = false;
    onChoose: (shown: number) => void = () => {};
    onClose: () => void = () => {};
    open(): void {
      this.isOpen = true;
    }
    close(): void {
      this.isOpen = false;
    }
  }
  /**
   * The fade: it holds its callback until a test lets the black come (finish). With stage 7's options (BlackoutOpts) the
   * second piece of work follows the first, and a black that stays is still up after both.
   */
  class Blackout {
    active = false;
    /** The caption, the fade out's seconds and the options it was last started with. */
    caption: string | null = null;
    seconds = 0;
    opts: { cut?: boolean; stay?: boolean; then?: { after: number; work: () => void } } = {};
    /** How often it was cleared (stage 10: ending 6's black, handed to its movie). */
    clears = 0;
    private done: (() => void) | null = null;
    /** As the real one: gone at once, with none of its work left to run. */
    clear(): void {
      if (!this.active) return;
      this.clears++;
      this.active = false;
      this.done = null;
    }
    start(seconds: number, done: () => void, caption: string | null = null, opts: Blackout['opts'] = {}): boolean {
      this.active = true;
      this.done = done;
      this.caption = caption;
      this.seconds = seconds;
      this.opts = opts;
      return true;
    }
    /** Its caption's time lasts (the real one's: through the hold), for the dev's typed line over it. */
    get captioning(): boolean {
      return this.active && this.caption !== null;
    }
    step(): void {}
    finish(): void {
      const done = this.done, then = this.opts.then;
      this.done = null;
      this.active = this.opts.stay === true;
      done?.();
      then?.work();
    }
  }
  /**
   * The fade of the next runs built: the stand-in above, or what `make` builds: the real Blackout (GM-12), which refuses a
   * start while one is up and runs on the frames' seconds, for the tests of what an ending does under another black.
   */
  const black = { make: null as (() => unknown) | null };
  /** What Game's dispose frees, in the order it frees it. */
  const freed: string[] = [];
  /** The Chart House board's panel: the lines it was last opened on. */
  class Board {
    isOpen = false;
    lines: readonly string[] = [];
    open(lines: readonly string[]): void {
      this.isOpen = true;
      this.lines = lines;
    }
    close(): void {
      this.isOpen = false;
    }
  }
  /** The ending card: the view it was shown with, and a click on its button (close). */
  class Card {
    isOpen = false;
    view: unknown = null;
    private done: (() => void) | null = null;
    show(view: unknown, onClose: () => void): void {
      this.isOpen = true;
      this.view = view;
      this.done = onClose;
    }
    close(): void {
      this.isOpen = false;
      this.done?.();
    }
  }
  /**
   * The duty board's panel (ui/dutyBoard, in the mission board's place: beta stage 04): the view and heading it was last
   * opened on, its Close, and the buttons the cast wires (CastSystem.wireBoard).
   */
  class MissionBoard {
    isOpen = false;
    view: DutyBoardView | null = null;
    heading = '';
    onClose: () => void = () => {};
    onCut: (id: string) => void = () => {};
    onDont: () => void = () => {};
    onWait: () => void = () => {};
    onMessage: (id: string) => void = () => {};
    onPick: (choice: string) => void = () => {};
    open(view: DutyBoardView, heading: string): void {
      Object.assign(this, { isOpen: true, view, heading });
    }
    update(view: DutyBoardView): void {
      this.view = view;
    }
    close(): void {
      this.isOpen = false;
    }
    /** A click on Close: hidden, then onClose. */
    clickClose(): void {
      this.close();
      this.onClose();
    }
  }
  class Ui {
    static last: Ui;
    readonly endingCard = new Card();
    readonly missionBoard = new MissionBoard();
    readonly dialogue = new Panel();
    readonly board = new Board();
    readonly blackout = (black.make?.() ?? new Blackout()) as Blackout;
    readonly touchSource = {
      engaged: true, release() {}, show() {}, setUse() {}, setCrouched() {},
      /** Each call of the truck's (stage 9): seated, Crouch is hidden. */
      driving: [] as boolean[],
      setDriving(on: boolean): void {
        this.driving.push(on);
      },
    };
    readonly journal = {
      isOpen: false, drawing: false, marks: [] as number[][], tab: 'map', setMarks() {}, onMarksChanged: (_s: unknown) => {}, close() {},
      onPenDone: (_h: unknown) => {},
      onPin: (_id: unknown) => {},
      /** Each book the Endings tab was given. */
      books: [] as unknown[],
      setEndings(book: unknown): void {
        this.books.push(book);
      },
      setLog(): void {},
      /** Page 7's lines as the lift (beta stage 07) last gave them. */
      pageSeven: null as readonly string[] | null,
      setPageSeven(lines: readonly string[] | null): void {
        this.pageSeven = lines;
      },
    };
    readonly taskHud = { show() {} };
    /** The name tags: each frame's call, whether it hid them. */
    readonly tagCalls: boolean[] = [];
    readonly nameTags = { update: (_poses: unknown, _camera: unknown, hidden: boolean) => void this.tagCalls.push(hidden) };
    readonly exitPanel = {
      isOpen: false, winning: false, opened: 0,
      open(): void {
        this.opened++;
        this.isOpen = true;
      },
      close(): void {
        this.isOpen = false;
      },
    };
    readonly pageOverlay = { isOpen: false };
    /** The gun's HUD (ui/gunHud): the view it last showed, null while hidden. */
    readonly gun = { view: null as unknown, show(v: unknown): void { this.view = v; } };
    readonly root = {};
    use: unknown = null;
    duty: string | null = null;
    runLine: string | null = null;
    storyView: unknown = null;
    /** Whether a scene holds the map (GameUi.holdMap), and every change Game made to it. */
    mapHeld = false;
    readonly holds: boolean[] = [];
    readonly toasts: string[] = [];
    /** What the run gave its UI (UiRun): the map's knowledge among it; and what the exit panel calls on a right or a wrong code. */
    constructor(_root: unknown, readonly run: UiRun, readonly panelWon: () => void, readonly panelWrong: () => void) {
      Ui.last = this;
    }
    notify(text: string): void {
      this.toasts.push(text);
    }
    notifyWords(text: string): void {
      this.toasts.push(text);
    }
    /** The duty board's panel (GameUi.openDutyBoard): the words it was last opened on. */
    dutyRead: unknown = null;
    openDutyBoard(words: unknown): void {
      this.dutyRead = words;
    }
    openBoard(view: BoardView, tp: TimePoint): void {
      this.board.open(boardLines(view, tp, this.run.world));
    }
    openMissionBoard(view: DutyBoardView, heading: string): void {
      this.missionBoard.open(view, heading);
    }
    overlayKeys(): boolean {
      return true;
    }
    closeOverlays(): void {}
    toggleJournal(): void {}
    holdMap(on: boolean): void {
      if (on === this.mapHeld) return;
      this.mapHeld = on;
      this.holds.push(on);
      if (on) this.board.close();
    }
    stepMap(): void {}
    updateHud(): void {}
    endRun(): void {}
    openPage(): void {}
    setTouch(): void {}
    openPen(): void {}
    dispose(): void {
      freed.push('ui');
    }
  }
  class Input {
    static last: Input;
    /** What the next Input made throws, if anything: a build that fails as its input binds (the jtidy follow-up). */
    static fail: Error | null = null;
    locked = true;
    next: Partial<InputFrame> = {};
    constructor() {
      if (Input.fail) throw Input.fail;
      Input.last = this;
    }
    poll(): InputFrame {
      const f: InputFrame = {
        forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false,
        journal: false, pause: false, pen: false, ...this.next,
      };
      this.next = {};
      return f;
    }
    flush(): void {}
    releaseAll(): void {}
    requestLock(): void {}
    dispose(): void {
      freed.push('input');
    }
  }
  class Control {
    static last: Control;
    /** What checkPause answers: null while the run plays. */
    pause: string | null = null;
    touch = false;
    /** What Game gave it to read (ControlHost). */
    readonly host: { drawGate?: (now: number) => boolean; hooks: { menuOpen(): boolean } };
    /** How often the run asked for the pointer lock, and how often it freed the mouse. */
    locks = 0;
    frees = 0;
    constructor(host: { drawGate?: (now: number) => boolean; hooks: { menuOpen(): boolean } }) {
      this.host = host;
      Control.last = this;
    }
    checkPause(): string | null {
      return this.pause;
    }
    /** Whether a frame draws: every frame, unless a test says otherwise. */
    due: (now: number) => boolean = () => true;
    drawDue(now: number): boolean {
      return this.due(now);
    }
    freeLock(): void {
      this.frees++;
    }
    requestLock(): void {
      this.locks++;
    }
    disengage(): void {}
    setTouch(): void {}
    setUpright(): void {}
    openPen(): void {}
    dispose(): void {
      freed.push('control');
    }
  }
  /** The ?debug=1 overlay: the keys registered on it, by key. */
  class Overlay {
    static last: Overlay;
    readonly keys = new Map<string, () => void>();
    constructor() {
      Overlay.last = this;
    }
    addKey(key: string, _label: string, fn: () => void): void {
      this.keys.set(key, fn);
    }
    update(): void {}
    dispose(): void {}
  }
  /** The name entry (ui/nameEntry), which needs a DOM: what it was opened on, and the name a test types. */
  class Names {
    static last: Names | null = null;
    isOpen = false;
    suggestion: string | null = null;
    private done: ((name: string) => void) | null = null;
    constructor() {
      Names.last = this;
    }
    open(suggestion: string, onDone: (name: string) => void): void {
      this.isOpen = true;
      this.suggestion = suggestion;
      this.done = onDone;
    }
    type(name: string): void {
      this.isOpen = false;
      this.done?.(name);
    }
    dispose(): void {}
  }
  /** The box's keypad (ui/boxKeypad, stage 7), which needs a DOM: whether it is open, and the code a test keys (null: Step away or Escape). */
  class Pad {
    static last: Pad | null = null;
    isOpen = false;
    disposed = 0;
    private done: ((code: string | null) => void) | null = null;
    constructor() {
      Pad.last = this;
    }
    open(onDone: (code: string | null) => void): void {
      this.isOpen = true;
      this.done = onDone;
    }
    /** Shut first, then the caller hears, as the pad does. */
    key(code: string | null): void {
      const done = this.done;
      this.done = null;
      this.isOpen = false;
      done?.(code);
    }
    dispose(): void {
      this.disposed++;
    }
  }
  /**
   * The run's beats: none by default, so a test of the rest never plays the opening; `make` stands in the beats a test
   * wants (the story's own: `real`). `made` counts the sets built.
   */
  const story = { make: null as (() => unknown[]) | null, real: null as unknown as () => unknown[], made: 0 };
  /**
   * The scene kits made, each with how often it was disposed and what Game had freed before its first dispose; with
   * `finish` on, a kit binds the renderer's Finish as createScene does, compiles through it and unbinds it at dispose (a
   * build that throws, jtidy).
   */
  const kits = {
    made: [] as { renderer: unknown; disposed: number; freedFirst: string[] | null }[], finish: false, throwOnDispose: false, real: false,
  };
  /**
   * The soundscape's last frame, as it stood when given (Game refreshes one frame in place): null before the first; how
   * many frames it was given, and how often it was stopped.
   */
  const sound = { last: null as { silentSteps: boolean; hidden: boolean } | null, updates: 0, stops: 0 };
  /** The dev's voice's line over the opening's black, as its caption shows it (null: none up). */
  const voice = { system: null as string | null };
  /**
   * Beta stage 12's panels (they build their own DOM): Co-Developer's editor and night 7's talk, each the last one made,
   * with what it was opened with and the callbacks a test answers through.
   */
  class Editor {
    static last: Editor | null = null;
    isOpen = false;
    state: unknown = null;
    done: () => void = () => {};
    stand: () => void = () => {};
    constructor() {
      Editor.last = this;
    }
    open(state: unknown, done: () => void, stand: () => void): void {
      Object.assign(this, { isOpen: true, state, done, stand });
    }
    close(): void {
      this.isOpen = false;
    }
    step(): void {}
    dispose(): void {}
  }
  class Talk {
    static last: Talk | null = null;
    isOpen = false;
    shown: { id: string } | null = null;
    reply: (i: number) => void = () => {};
    shut: () => void = () => {};
    constructor() {
      Talk.last = this;
    }
    open(shown: { id: string }, reply: (i: number) => void, shut: () => void): void {
      Object.assign(this, { isOpen: true, shown, reply, shut });
    }
    close(): void {
      this.isOpen = false;
    }
    dispose(): void {}
  }
  return { Ui, Input, Control, Overlay, Names, Pad, freed, story, kits, sound, black, voice, Editor, Talk };
});

/**
 * The story as a New Game played it before beta stage 01: the old opening (Found, Rook's talk, the tour), which
 * makeBeats no longer has, ahead of the run's own beats. The scene, hand-back and third-person tests of the opening
 * (R15, R17, R27, R30, R33, M2, P4-PF12) still drive those systems through Found.
 */
const withFound = (): unknown[] => [...makeOpeningBeats(), ...fakes.story.real()];

vi.mock('../../src/story/beats/index', async (orig) => {
  const real = await orig<typeof import('../../src/story/beats/index')>();
  fakes.story.real = real.makeBeats;
  return {
    ...real,
    makeBeats: () => {
      fakes.story.made++;
      return fakes.story.make ? fakes.story.make() : [];
    },
  };
});
vi.mock('../../src/ui/nameEntry', async (orig) => ({ ...(await orig<object>()), NameEntry: fakes.Names }));
vi.mock('../../src/ui/boxKeypad', async (orig) => ({ ...(await orig<object>()), BoxKeypad: fakes.Pad }));
// The dev's caption and slip (beta stage 03) on the fake UI's root: what the voice types over the opening's black is kept.
vi.mock('../../src/ui/devCaption', () => ({
  DevCaption: class {
    show(): void {}
    hide(): void {}
    showSystem(text: string): void {
      fakes.voice.system = text;
    }
    hideSystem(): void {
      fakes.voice.system = null;
    }
    dispose(): void {}
  },
}));
vi.mock('../../src/ui/editorNight', () => ({ EditorPanel: fakes.Editor }));
vi.mock('../../src/ui/nightTalk', () => ({ NightTalkPanel: fakes.Talk }));
vi.mock('../../src/ui/patchSlip', () => ({ PatchSlip: class { show(): void {} step(): void {} dispose(): void {} } }));

vi.mock('../../src/game/gameUi', async (orig) => ({ ...(await orig<object>()), GameUi: fakes.Ui }));
vi.mock('../../src/game/input', async (orig) => ({ ...(await orig<object>()), Input: fakes.Input }));
vi.mock('../../src/game/runControl', () => ({ RunControl: fakes.Control }));
vi.mock('../../src/ui/debug', async (orig) => ({ ...(await orig<object>()), DebugOverlay: fakes.Overlay }));
vi.mock('../../src/audio/soundscape', async (orig) => ({
  ...(await orig<object>()),
  Soundscape: class {
    update(f: { silentSteps: boolean; hidden: boolean }): void {
      fakes.sound.last = { ...f };
      fakes.sound.updates++;
    }
    stop(): void {
      fakes.sound.stops++;
    }
  },
}));
vi.mock('../../src/render/scene', async (orig) => {
  const THREE = await import('three');
  const { Finish } = await import('../../src/render/gfx/finish');
  const real = await orig<typeof import('../../src/render/scene')>();
  return {
    ...real,
    createScene: (renderer: { render(s: unknown, c: unknown): void; compileAsync(s: unknown, c: unknown): Promise<unknown> }, start: unknown) => {
      if (fakes.kits.real) return real.createScene(renderer as unknown as THREE.WebGLRenderer, start as Parameters<typeof real.createScene>[1]);
      const scene = new THREE.Scene();
      scene.fog = new THREE.Fog(0xffffff, 10, 100);
      scene.background = new THREE.Color();
      const camera = new THREE.PerspectiveCamera();
      scene.add(camera);
      const made = { renderer, disposed: 0, freedFirst: null as string[] | null };
      fakes.kits.made.push(made);
      const finish = fakes.kits.finish ? Finish.for(renderer as unknown as THREE.WebGLRenderer) : null;
      finish?.bind(scene, camera, { night: 0, dim: 1, sun: 1 });
      return {
        keepSkyFog() {}, // the ending's switch (stage 3 Task 15): this fake's fog is the Sky's wherever it stands
        showSky() {}, // the grey zone's (beta stage 09): no sky out there
        renderer, scene, camera, lights: { hemi: new THREE.HemisphereLight(), sun: new THREE.DirectionalLight() }, sunDir: new THREE.Vector3(),
        start, quality: { tier: 'low', scale: 1 }, applyGraphics: () => false, setQuality: () => false, resize() {}, followShadow() {}, setLantern() {}, fitFarToFog() {}, setFar() {},
        placeEye() {},
        mountLantern() {},
        scaleLantern() {},
        // As the real kit's: the camera-held lantern's place in the world (LANTERN_AT, low and right of the eye).
        lanternEye: (out: { x: number; y: number; z: number }) => {
          camera.updateMatrixWorld();
          const v = new THREE.Vector3(0.25, -0.35, -0.15).applyMatrix4(camera.matrixWorld);
          return Object.assign(out, { x: v.x, y: v.y, z: v.z });
        },
        placedFogColor: (out: InstanceType<typeof THREE.Color>) => out.copy(scene.fog!.color),
        dispose() {
          made.disposed++;
          made.freedFirst ??= [...fakes.freed];
          finish?.unbind();
          if (fakes.kits.throwOnDispose) throw new Error('the kit would not go');
        },
        draw: () => renderer.render(scene, camera),
        compile: () => (finish ? finish.compile(() => renderer.compileAsync(scene, camera)) : renderer.compileAsync(scene, camera)),
      };
    },
  };
});

/** The light from the sky's baker (gfx/envLight's pmremBaker), which the real scene kit's compile bakes with: Node has no WebGL. */
vi.mock('../../src/render/gfx/envLight', async (orig) => {
  const real = await orig<typeof import('../../src/render/gfx/envLight')>();
  const THREE = await import('three');
  return { ...real, pmremBaker: () => ({ bake: () => ({ texture: new THREE.Texture(), dispose() {} }), timeBake: () => 1 }) };
});

const SETTINGS: Settings = { sensitivity: 1, invertY: false, volume: 0, quality: 'low', guideTrail: true, musicOn: true, music: 0.5, devVoice: 0, view: 'first', reducedMotion: false, instantText: false, language: 'en' };
const LOW = presetValues('low', { touch: false, shortSide: 1080 });

/**
 * The session's GraphicsController as a run uses it: the Low preset's values, the frames of play it hears, whether its
 * next frame() asks for a recompile, and the frame-rate limit's answers (every frame, unless `limit` says otherwise).
 */
function fakeGraphics() {
  return {
    played: [] as number[],
    recompile: false,
    asked: [] as number[],
    limit: (_now: number) => true,
    effective: () => LOW,
    frame(played: number): boolean {
      this.played.push(played);
      const r = this.recompile;
      this.recompile = false;
      return r;
    },
    drawDue(now: number): boolean {
      this.asked.push(now);
      return this.limit(now);
    },
  };
}

/** A storage that counts its writes. */
function memoryKv(): KV & { writes: number } {
  const store = new Map<string, string>();
  return {
    writes: 0,
    getItem: (k) => store.get(k) ?? null,
    setItem(k, v) {
      this.writes++;
      store.set(k, v);
    },
    removeItem: (k) => void store.delete(k),
  };
}

/**
 * A New Game on seed 5 in slot 3 (or a Continue of `save`, on `kv`), driven a frame at a time; `writes` counts what went
 * into storage.
 */
function rig(over: {
  save?: SaveData; kv?: KV & { writes: number }; characters?: Promise<unknown>; renderer?: object; graphics?: object; audio?: object; music?: object;
  armMusic?: () => boolean; reload?: DeathReload; first?: boolean; book?: EndingsBook; hooks?: Partial<GameOptions['hooks']>; body?: PlayerBody; settings?: Settings;
  /** The session's day-1 wait and a New Game's opening black (beta stage 01); a rig has neither unless asked. */
  testStart?: boolean; opening?: string;
  /** What a Continue opens on (beta stage 10, game/buildGuard): the broken maze or a week late. */
  broken?: 'dc' | 'late';
} = {}) {
  const kv = over.kv ?? memoryKv();
  /** What the session heard: the save each death handed it to reload. */
  const deaths: SaveData[] = [];
  /** The run as it stood at each of `deaths`: what main carries over with rollbackSave. */
  const lives: SaveData[] = [];
  /**
   * Each ending the run told the session of (onEnding answers `over.first`, true by default), and the ending each reload
   * (a death, a rollback) or restart (Back to day 1, Reinstall: game/carry) came after.
   */
  const endings: { id: BookId; day: number }[] = [], deathEndings: (ReachedEnding | null)[] = [];
  /** Back to day 1 and Reinstall, as the session heard them (game/carry; beta stage 01). */
  const restarts: { after: 'day1' | 'reinstall'; live: SaveData; ending: ReachedEnding | null }[] = [];
  /** The browser's endings book: No Response alone, unless the test brings its own (an ending not in it plays its movie first: stage 10). */
  const book: EndingsBook = over.book ?? { idle: { firstDay: 5, times: 1 } };
  /** Whose Husks the run told the session were shot at the exit (onFreed), in order. */
  const freed: HuskOwner[] = [];
  const writes = (): number => kv.writes;
  const own = {
    capabilities: { getMaxAnisotropy: () => 1 }, domElement: { ownerDocument: {} }, compile() {}, render() {},
    info: { render: { calls: 0, triangles: 0 } }, compiled: 0,
    /**
     * At each compile: whether the scene held the cage's car, a bed's mesh and the goats (the late meshes, jank-yard), and
     * the guide's trail (its root, which must be in from the first compile: guide review I2).
     */
    compiledWith: [] as { cageCar: boolean; bed: boolean; goats: boolean; trail: boolean; glow: boolean; breaks: boolean; truck: boolean }[],
    compileAsync(scene: THREE.Object3D): Promise<void> {
      this.compiled++;
      const beds = scene.getObjectByName('beds');
      this.compiledWith.push({
        cageCar: scene.getObjectByName('cageCar') !== undefined, goats: scene.getObjectByName('goats') !== undefined,
        bed: beds !== undefined && beds.children.some((o) => (o as THREE.Mesh).isMesh),
        trail: scene.getObjectByName('guideTrail') !== undefined,
        glow: scene.getObjectByName(GLOW_NAME) !== undefined, // stage 4: the glow layer, from the first compile
        // stage 8: the pieces' layer, the chips and the fire, by the last compile
        breaks: ['breakables', 'breakDebris', 'breakFire'].every((n) => scene.getObjectByName(n) !== undefined),
        // stage 9: the truck, her body and her posts (hidden), by the last compile
        truck: ['truck', 'truckBody', 'truckPosts'].every((n) => scene.getObjectByName(n) !== undefined),
      });
      return Promise.resolve();
    },
  };
  const renderer = (over.renderer ?? own) as typeof own; // tests/render's stand-in, for the real scene kit
  const graphics = (over.graphics ?? fakeGraphics()) as ReturnType<typeof fakeGraphics>; // or the session's own
  const audio = over.audio ?? new Proxy({}, { get: () => () => {} });
  const opts = {
    uiRoot: {}, renderer, audio, seed: 5, slot: 3, kv, save: over.save ?? null, reload: over.reload ?? null, body: over.body,
    testStart: over.testStart, opening: over.opening, broken: over.broken ?? null, settings: over.settings ?? SETTINGS, touch: false, graphics, characters: over.characters ?? new Promise(() => {}),
    music: over.music ?? { update() {}, stop() {} }, armMusic: over.armMusic ?? (() => true),
    hooks: {
      menuOpen: () => false, onPause() {},
      onDeath: (last: SaveData, _marks: unknown, ending: ReachedEnding | null, live: SaveData) => {
        deaths.push(last);
        lives.push(live);
        deathEndings.push(ending);
      },
      onRestart: (after: 'day1' | 'reinstall', live: SaveData, _marks: unknown, ending: ReachedEnding | null) => {
        restarts.push({ after, live, ending });
        deathEndings.push(ending);
      },
      onEnding: (id: BookId, day: number) => {
        endings.push({ id, day });
        return over.first ?? true;
      },
      book: () => book,
      onFreed: (who: HuskOwner) => void freed.push(who),
      ...over.hooks, // a test's own, in place of these (GM-4: the session's book)
    },
  } as unknown as GameOptions;
  const game = new Game(opts);
  let now = 1000;
  /** One frame `ms` real milliseconds after the last (the first frame of a run has none). */
  const tick = (ms = 1000 / 60): void => {
    now += ms;
    frames.shift()?.(now);
  };
  game.start();
  return {
    game, tick, writes, kv, ui: fakes.Ui.last, control: fakes.Control.last, input: fakes.Input.last, graphics, renderer, deaths, lives, endings, deathEndings,
    book, freed, restarts,
  };
}

const frames: FrameRequestCallback[] = [];
vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
vi.stubGlobal('cancelAnimationFrame', () => void frames.splice(0));
vi.stubGlobal('location', { search: '' });

afterEach(() => {
  // A spy retains its target, often a complete game and its scene, until it is restored.
  vi.restoreAllMocks();
  frames.splice(0);
  fakes.freed.splice(0);
  fakes.story.make = null;
  fakes.black.make = null;
  fakes.Names.last = null;
  fakes.Pad.last = null;
  fakes.Editor.last = null;
  fakes.Talk.last = null;
  fakes.kits.made.splice(0);
  fakes.kits.finish = false;
  fakes.kits.throwOnDispose = false;
  fakes.kits.real = false;
  fakes.Input.fail = null;
  fakes.sound.last = null;
  fakes.sound.updates = fakes.sound.stops = 0;
});

/**
 * What is on the screen of a run whose scenes film (stage 10). The scene kit's camera and the overlay's DOM are stood in
 * for, and every frame rendered is kept with what covered it then: the blackout up (`black`), the scene overlay's own
 * black veil (`fade`: 1 is black, null with no scene on show), the scene playing, how far into it that frame is, and
 * how far its fog reached. `fade` is the overlay as it stands now, drawn or not.
 */
function filmed(r: ReturnType<typeof rig>) {
  const g = r.game;
  const screen = { fade: null as number | null, frames: [] as { black: boolean; fade: number | null; scene: string | null; t: number; fogFar: number }[] };
  Object.assign(g.view, { placeCamera() {}, dimLights() {} });
  const own = g as unknown as { showScene(f: { fade: number; filming: boolean }): void; hideScene(): void; handBackFade(level: number): void };
  vi.spyOn(own, 'showScene').mockImplementation((f) => void (screen.fade = f.filming ? f.fade : null));
  vi.spyOn(own, 'hideScene').mockImplementation(() => void (screen.fade = null));
  vi.spyOn(own, 'handBackFade').mockImplementation(() => {});
  r.renderer.render = () => void screen.frames.push({
    black: r.ui.blackout.active, fade: screen.fade, scene: g.cutscene.playingId, t: g.cutscene.sceneTime() ?? 0, fogFar: (g.view.scene.fog as THREE.Fog).far,
  });
  return screen;
}

/** A run system that records the frames it steps on and the dawns it hears. */
function probe(log: string[], name: string, writes: () => number) {
  const steps: StepFrame[] = [];
  const sys: RunSystem = {
    step: (f) => void steps.push(f),
    onDawn: (cycle) => void log.push(`${name} ${cycle}, ${writes()} writes`),
    dispose: () => void fakes.freed.push(name),
  };
  return { sys, steps };
}

const night = (day: number, t: number): TimePoint => ({ day, phase: 'night', t });
/**
 * An endings book that holds `ns`: an ending in the book has had its movie (stage 10), so reaching it again goes
 * straight to its fade, as every ending did before the movies.
 */
const seen = (...ids: BookId[]): EndingsBook => Object.fromEntries(ids.map((id) => [id, { firstDay: 1, times: 1 }]));

/** The synthetic people's kit (tests/render/scene's): every body rigged with a face, and a clip for every motion. */
function peopleKit(): CharacterKit {
  const motions: Motion[] = ['idle', 'walk', 'jog', 'crouchWalk', 'talk', 'chop', 'dig', 'sit', 'lie', 'hurt', 'pickUp'];
  const clip = (name: string) => new THREE.AnimationClip(name, 1, [
    new THREE.NumberKeyframeTrack('Hips.rotation[y]', [0, 1], [0, 1]),
    ...RIG_BONES.map((b) => new THREE.VectorKeyframeTrack(`${b}.scale`, [0, 1], [1, 1, 1, 1.1, 1.1, 1.1])),
  ]);
  return {
    bodies: new Map(BODY_IDS.map((id) => [id, prepareBody(synthBody(['Skin', 'Shirt', 'Pants', 'Face'], { rig: true }))])),
    clips: new Map(motions.map((m) => [m, clip(m)])),
  };
}

describe('the dawn (RunSystem.onDawn)', () => {
  test("each system's onDawn, in order, inside the dawn flow and before the dawn's save, which holds what they did", () => {
    const r = rig(), g = r.game, log: string[] = [];
    r.tick(0);
    const a = probe(log, 'a', r.writes), b = probe(log, 'b', r.writes);
    g.systems.push(a.sys, b.sys);
    // Field 2 sown and watered on cycle 3, a dawn short of ripe: the people's dawn work (PeopleSystem.onDawn) ripens it.
    g.people.beds[1] = { stage: 'sown', growth: CONFIG.CROPS.growDays - 1, wateredOn: 3 };
    becomeRunner(g.runner, 2, 25); // a runner block that is not a new run's, for the save to carry
    g.clock.jumpTo(night(3, CONFIG.NIGHT - 0.05));
    r.tick();
    const before = r.writes();
    r.tick(100); // the clock's own advance into the dawn of cycle 3
    expect(g.clock.timePoint()).toMatchObject({ day: 3, phase: 'dawn' });
    expect(log).toEqual([`a 3, ${before} writes`, `b 3, ${before} writes`]); // both, in order, before the save
    expect(r.writes()).toBeGreaterThan(before);
    expect(g.lastSave.cycle).toBe(3);
    expect(g.lastSave.people.beds[1]).toMatchObject({ stage: 'ripe', growth: CONFIG.CROPS.growDays });
    // The same save carries the runner block (dawnSave's runner), a copy of the live one.
    expect(g.lastSave.runner).toEqual({ passedOn: 2, best: 25, forecast: g.runner.forecast });
    expect(g.lastSave.runner).not.toBe(g.runner);
  });

  test("a New Game's start save and its first dawn's carry the picked body, and a Continue keeps the save's", () => {
    const r = rig({ body: 'woman' }), g = r.game;
    expect(g.body).toBe('woman');
    expect(g.lastSave.body).toBe('woman');
    r.tick(0);
    g.clock.jumpTo(night(3, CONFIG.NIGHT - 0.05));
    r.tick();
    r.tick(100); // the clock's own advance into the dawn of cycle 3
    expect(g.lastSave.cycle).toBe(3);
    expect(g.lastSave.body).toBe('woman');
    expect(loadSlot(r.kv, 3)?.body).toBe('woman');
    expect(rig().game.body).toBe('man'); // no body anywhere: the man
    const old = rig({ save: { ...g.lastSave, body: 'man' }, body: 'woman' });
    expect(old.game.body).toBe('man'); // a Continue keeps the save's body
  });

  test('a sleep brings the dawn too: the wake, every onDawn, then the save', () => {
    const r = rig(), g = r.game, log: string[] = [];
    r.tick(0);
    const a = probe(log, 'a', r.writes);
    g.systems.push(a.sys);
    g.clock.jumpTo(night(4, 30));
    r.tick();
    const before = r.writes();
    (g as unknown as { flow(e: FlowEvent): void }).flow({ kind: 'sleep', night: 4 });
    expect(log).toEqual([`a 4, ${before} writes`]);
    expect(g.lastSave.cycle).toBe(4);
  });
});

describe('the dev log (beta stage 02)', () => {
  test('a Continue brings the save\'s memory back and notes the return; a sleep logs itself, and the dawn save holds the night\'s builds', () => {
    const dev = newDev(5);
    dev.log.push({ p: 0, day: 3, tp: 40, kind: 'room', subject: 'chair', n: 1 });
    const r = rig({ save: { ...startSave(5), cycle: 3, dev } }), g = r.game;
    expect(g.systems[0]).toBe(g.betaLog);
    r.tick(0);
    expect(g.betaLog.dev.log.map((e) => e.kind)).toEqual(['room', 'quit']);
    expect(g.betaLog.humanity().n).toBe(6);
    g.clock.jumpTo(night(4, 30));
    r.tick();
    (g as unknown as { flow(e: FlowEvent): void }).flow({ kind: 'sleep', night: 4 });
    expect(g.lastSave.cycle).toBe(4);
    const saved = loadSlot(r.kv, 3)!.dev!;
    expect(saved.log.map((e) => e.kind)).toEqual(['room', 'quit']); // no bedroll used: a jump to the night, then the wake
    expect(saved.notes.map((n) => [n.day, n.build])).toEqual([[4, 1], [4, 2], [4, 3]]);
    expect(saved.tonight?.day).toBe(4);
  });

  test('a talk\'s contact, a catch and a pause reach the log; the death\'s reload carries all of it', () => {
    const r = rig(), g = r.game; // a catch is a rollback with no movie: the fade alone
    r.tick(0);
    applyTrust(g.people, 'rook', 'talk', 1);
    r.tick();
    (r.control.host.hooks as unknown as { onPause(reason: string | null): void }).onPause('focus');
    (g as unknown as { onCaught(): void }).onCaught();
    r.ui.blackout.finish();
    const dev = r.deaths.at(-1)?.dev;
    expect(dev?.log.filter((e) => e.kind !== 'said').map((e) => [e.kind, e.subject])).toEqual([['talk', 'rook'], ['pause', undefined], ['caught', 'other']]);
  });
});

describe('the jump of the clock (StepFrame.jumped)', () => {
  test('worked out once a step for every system: the first step, a debug jump, a sleep; not a step of play or a dawn in play', () => {
    const r = rig(), g = r.game, log: string[] = [];
    const a = probe(log, 'a', r.writes), b = probe(log, 'b', r.writes);
    g.systems.push(a.sys, b.sys);
    const jumped = () => a.steps.map((f) => f.jumped);
    r.tick(0); // the run's first step
    r.tick();
    r.tick(100);
    expect(jumped()).toEqual([true, false, false]);
    g.timeScale = 30; // a fast clock is no jump either
    r.tick(100);
    expect(jumped().at(-1)).toBe(false);
    g.timeScale = 1;
    g.clock.jumpTo({ ...g.clock.timePoint(), t: g.clock.t + 200 }); // a debug jump
    r.tick();
    r.tick();
    expect(jumped().slice(-2)).toEqual([true, false]);
    // The dawn the clock runs into is no jump, nor the morning after it.
    g.clock.jumpTo(night(2, CONFIG.NIGHT - 0.05));
    r.tick();
    for (let i = 0; i < 4; i++) r.tick(100);
    g.clock.jumpTo({ day: 2, phase: 'dawn', t: CONFIG.DAWN - 0.05 });
    r.tick();
    r.tick(100);
    expect(g.clock.timePoint()).toMatchObject({ day: 3, phase: 'day' });
    expect(jumped().slice(-7)).toEqual([true, false, false, false, false, true, false]);
    // A sleep: the wake under the black puts the clock at dawn, and the step after it is a jump.
    g.clock.jumpTo(night(3, 30));
    r.tick();
    (g as unknown as { flow(e: FlowEvent): void }).flow({ kind: 'sleep', night: 3 });
    r.tick();
    r.tick();
    expect(jumped().slice(-2)).toEqual([true, false]);
    // Every system sees the same answer.
    expect(b.steps.map((f) => f.jumped)).toEqual(jumped());
  });
});

test("no method of Game shares a name with a function it imports, so a call to the import never reads as a recursive one", () => {
  const source = readFileSync(new URL('../../src/game/Game.ts', import.meta.url), 'utf8');
  const imported = [...source.matchAll(/^import \{([^}]*)\} from '[^']+';$/gm)]
    .flatMap((m) => m[1].split(','))
    .map((s) => s.trim())
    .filter((s) => s !== '' && !s.startsWith('type '))
    .map((s) => s.split(/\s+as\s+/).at(-1)!);
  expect(imported).toContain('Locomotion'); // the imports were read
  const methods = new Set([...source.matchAll(/^ {2}(?:private |protected |public )?(?:readonly )?(\w+)\(/gm)].map((m) => m[1]));
  expect(methods).toContain('update');
  expect(imported.filter((name) => methods.has(name))).toEqual([]);
});

test("Game's third-person placing allocates nothing of its own: placeChase, widened, filmThird, filmWritten (R29) and the foliage fade's write (R32); the box query they call is the one allocation, liveBoxSource's (M4)", () => {
  const source = readFileSync(new URL('../../src/game/Game.ts', import.meta.url), 'utf8');
  const from = source.indexOf('// ---- per call (the third-person placing, M4)'), to = source.indexOf('// ---- end of per call (the third-person placing, M4)');
  expect(from).toBeGreaterThan(0);
  expect(to).toBeGreaterThan(from);
  const code = source.slice(from, to).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const name of ['private placeChase(', 'private widened(', 'private filmThird(', 'private filmWritten(', 'private seeFoliage(', 'FOLIAGE_SEE.uSee.value = see', 'this.boxesAt(tp, p.x, p.z)']) expect(code, name).toContain(name);
  // The chase's query, and the ease into a scene filmed as written (A); a third track's camera is drawn as made (R29).
  expect(code.match(/this\.boxesAt\(/g)).toHaveLength(2);
  expect(code).not.toContain('liveBoxSource(');
  expect(code).not.toMatch(/\bnew\s|=>|\bfunction\s*\(|\bArray\s*[.(]|\.(?:slice|map|filter|concat|from|assign|push|splice|reduce|forEach|bind|clone)\(|\.\.\.|\bObject\.|`|Math\.hypot\(/);
  expect(code).not.toMatch(/\breturn\s*[[{]/);
  expect(code).not.toMatch(/[=(,:?]\s*\[/);
  expect(code).not.toMatch(/[=(,:?]\s*\{/);
  expect(code).not.toMatch(/\b(?:of|in)\s*[[{]/);
  // The helpers the frame calls outside the class: the gates' tests (R29, R30, R33) and the fade's distance (R32).
  const helpers = source.slice(source.indexOf('function atEye('), source.indexOf('const SLEEP_FADE_OUT')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const name of ['function atEye(', 'function nearEye(', 'function distTo(', 'function nearBack(']) expect(helpers, name).toContain(name);
  expect(helpers).not.toMatch(/\bnew\s|=>|\bfunction\s*\(|\bArray\s*[.(]|\.(?:slice|map|filter|concat|from|assign|push|splice|reduce|forEach|bind|clone)\(|\.\.\.|\bObject\.|`|Math\.hypot\(/);
  expect(helpers).not.toMatch(/[=(,:?]\s*[[{]/);
  // The box query is the one call out that allocates, and it is that alone: liveBoxSource at the place asked, or out in
  // the grey zone (beta stage 09) the zone's own query there, or below (beta 15c) `_cut/`'s own (story/burrow burrowBoxes),
  // each of which allocates as liveBoxSource does (its list near).
  const query = source.slice(to, source.indexOf('\n  }\n', source.indexOf('private boxesAt(', to)));
  expect(query.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').trim().split('\n').map((l) => l.trim())).toEqual([
    'private boxesAt(tp: TimePoint, x: number, z: number): readonly WallBox[] {',
    'if (isGray(x, z)) return this.grey.boxes(x, z);',
    'if (isBelow(x, z)) return burrowBoxes(x, z);',
    'return liveBoxSource(this.world, tp, this.doors.corePose(), this.held, this.run.edits)(x, z);',
  ]);
});

describe('Game.dispose', () => {
  test('frees the input and the pointer control first, then the systems last-first, and a throw on the way leaks nothing', () => {
    const r = rig(), g = r.game, log: string[] = [];
    r.tick(0);
    const a = probe(log, 'a', r.writes), b = probe(log, 'b', r.writes);
    const broken: RunSystem = {
      dispose: () => {
        fakes.freed.push('broken');
        throw new Error('broken dispose');
      },
    };
    const own = g.systems.map((s) => vi.spyOn(s, 'dispose')); // the dev log, the Husks, the people, the duties, base life, the runner test, the cutscenes, the dev's voice, the endings' effects (beta stage 11), the world's edits (beta stage 08), the grey zone (beta stage 09), your room (beta stage 13), the lift (beta stage 07), the story, the cast, the delete tool and the load window (beta stage 10), the climb's looks (beta stage 05), the glow, the breaks and the truck, and the last nights (beta stage 12); P9's vault window, the lead and the day sleep (beta 15d); the axe at a Husk and Remy (beta 15e); the live narrator (S19); the walk through the maze (S22) and Kit's chalk in it (S23)
    expect(own).toHaveLength(30);
    g.systems.push(a.sys, broken, b.sys);
    expect(() => g.dispose()).toThrow('broken dispose'); // the first throw still surfaces, once all is freed
    expect(fakes.freed).toEqual(['input', 'control', 'b', 'broken', 'a', 'ui']);
    for (const d of own) expect(d).toHaveBeenCalledOnce(); // the systems before the broken one were freed too
    expect(frames).toEqual([]); // and the frames stopped
  });

  test("frees the Husks' herd after the systems, at the night's reset, before the scene goes; the next run draws on the session's Husk materials as they were", () => {
    const m = huskMaterials(), shape = huskShape(), parts = ['stone', 'root', 'core', 'halo', 'rag'] as const;
    const mats: THREE.Material[] = [m.stone, m.root, m.core, m.halo, m.depth, m.rag];
    const maps = mats.flatMap((x) => Object.values(x).filter((v): v is THREE.Texture => (v as THREE.Texture | null)?.isTexture === true));
    expect(maps.length).toBeGreaterThan(0);
    const heard: string[] = [];
    [...mats, ...maps].forEach((x, i) => x.addEventListener('dispose', () => void heard.push(`session ${i}`)));
    const version = (): number[] => mats.map((x) => x.version);
    const before = version();
    const herdIn = (g: Game) => {
      const root = g.view.scene.getObjectByName(HERD_NAME);
      expect(root, 'the herd in the scene').toBeDefined();
      return { root: root!, meshes: parts.map((p) => root!.getObjectByName(`${HERD_NAME}:${p}`) as THREE.InstancedMesh) };
    };
    /** A run on night 1, its Husks risen. */
    const risen = () => {
      const r = rig(), g = r.game;
      r.tick(0);
      g.clock.jumpTo(night(1, CONFIG.NIGHTS.riseAt + 1));
      r.tick();
      expect(g.night.views().length).toBeGreaterThan(0);
      return { r, g };
    };

    const { g } = risen(), herd = herdIn(g), own = herd.meshes.map((x) => x.geometry);
    own.forEach((geo) => geo.addEventListener('dispose', () => void heard.push('own geometry')));
    // Game.dispose's order, as it runs: the systems, the night's reset and dispose, then the scene (scene.ts's dispose
    // frees what is left in it: disposeObjects(scene), stood in for here as the kit is).
    const order: string[] = [];
    for (const s of g.systems) vi.spyOn(s, 'dispose').mockImplementation(() => void order.push('system'));
    const reset = g.night.reset.bind(g.night), free = g.night.dispose.bind(g.night);
    vi.spyOn(g.night, 'reset').mockImplementation(() => (order.push('night.reset'), reset()));
    vi.spyOn(g.night, 'dispose').mockImplementation(() => (order.push(`night.dispose, herd ${herd.root.parent ? 'in' : 'out'}`), free()));
    vi.spyOn(g.view, 'dispose').mockImplementation(() => {
      order.push(`view.dispose, herd ${herd.root.parent ? 'in' : 'out'}`);
      disposeObjects(g.view.scene);
    });
    g.dispose();
    expect(order).toEqual([...g.systems.map(() => 'system'), 'night.reset', 'night.dispose, herd in', 'view.dispose, herd out']);
    expect(heard).toEqual(own.map(() => 'own geometry')); // the herd's own, never the session's
    expect(herd.root.parent).toBeNull();
    own.forEach((geo, k) => {
      expect(geo.index, parts[k]).toBeNull(); // the shape's index and attributes let go of before the geometry's dispose
      for (const a of Object.values(shape[parts[k]].attributes)) expect(Object.values(geo.attributes)).not.toContain(a);
    });
    // Idempotent: a second free does nothing.
    heard.length = 0;
    expect(() => g.night.dispose()).not.toThrow();
    expect(heard).toEqual([]);
    // A run put away before any Husk rose.
    const early = rig();
    early.tick(0);
    const idle = herdIn(early.game).root;
    expect(() => early.game.dispose()).not.toThrow();
    expect(idle.parent).toBeNull();

    // The next run: its herd draws on the session's materials and shape, not disposed and at the same version, so its
    // compileAll finds their programs as they were (three acquires a program anew only for a material disposed, or at a
    // new version or cache key); the shape's vertices are the same objects.
    const next = rig(), h2 = herdIn(next.game);
    next.tick(0);
    expect(h2.root).not.toBe(herd.root);
    expect(h2.meshes.map((x) => x.material)).toEqual([m.stone, m.root, m.core, m.halo, m.rag]);
    h2.meshes.forEach((x, k) => expect(x.geometry.getAttribute('position'), parts[k]).toBe(shape[parts[k]].getAttribute('position')));
    // Its compileAll as at its start (Game's constructor runs one): every figure in the herd, on the session's materials.
    let atCompile: { count: number; materials: unknown[] } | null = null;
    next.renderer.compileAsync = function (this: { compiled: number }): Promise<void> {
      this.compiled++;
      atCompile = { count: h2.meshes[0].count, materials: h2.meshes.map((x) => x.material) };
      return Promise.resolve();
    };
    void (next.game as unknown as { compileAll(): Promise<unknown> }).compileAll();
    expect(atCompile).toEqual({ count: HUSK_POOL, materials: [m.stone, m.root, m.core, m.halo, m.rag] });
    // Its Husks rise and are drawn: half a second in, the rising ones are out of the floor.
    next.game.clock.jumpTo(night(1, CONFIG.NIGHTS.riseAt + 1));
    for (let i = 0; i < 30; i++) next.tick();
    expect(next.game.night.views().length).toBeGreaterThan(0);
    next.game.view.scene.updateMatrixWorld(); // the render's sync
    type Fig = THREE.Object3D & { shown: boolean; bodyY: number };
    const shown = next.game.view.scene.children.filter((o) => o.name === 'husk' && (o as Fig).shown) as Fig[];
    // The herd's cull keeps those out of the floor; this rig's view tells no eye (its draw is renderer.render alone), so
    // distance culls none here.
    const seen = shown.filter((f) => f.bodyY + HUSK_H > 0);
    expect(seen.length).toBeGreaterThan(0);
    expect(h2.meshes[0].count).toBe(seen.length); // the figures the night shows, drawn by the next run's herd
    expect(heard).toEqual([]);
    expect(version()).toEqual(before);
    next.game.dispose();
  });
});

describe('a catch', () => {
  test('in the frame a talk opens: the talk ends, with nothing applied, so the death fade is not held under it', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    r.tick();
    const tp = g.clock.timePoint();
    const pose = g.peopleSystem.sim.poses.find((p) => p.id !== 'sol' && p.activity !== 'hurt');
    expect(pose).toBeDefined();
    const trust = g.people.trust[pose!.id];
    g.peopleSystem.use({ kind: 'talk', npc: pose!.id }, { tp } as StepFrame);
    expect(g.peopleSystem.holding()).toBe(true); // the talk is open, and holds time
    expect(r.ui.dialogue.isOpen).toBe(true);
    const taken = { ...g.people.trust };
    (g as unknown as { onCaught(): void }).onCaught();
    expect(g.peopleSystem.holding()).toBe(false);
    expect(r.ui.dialogue.isOpen).toBe(false);
    expect(r.ui.blackout.active).toBe(true);
    expect(g.people.trust).toEqual(taken); // ending it applied nothing more
    expect(g.people.trust[pose!.id]).toBe(Math.min(CONFIG.TRUST.max, trust + CONFIG.TRUST.talk)); // the opening counted, as ever
  });

  test('in the step a waiting scene would start: the catch wins, so the death fade is not held under a scene', () => {
    /** A run whose scene kit and cutscene overlay are stood in for (the fakes film nothing and have no DOM). */
    const filmable = () => {
      const r = rig(), g = r.game;
      r.tick(0);
      r.tick();
      Object.assign(g.view, { placeCamera() {}, dimLights() {} });
      vi.spyOn(g.cutscene, 'draw').mockImplementation(() => {});
      return { r, g };
    };
    // With no catch, a scene asked for starts at the end of the next step. (nameFlash needs only the player's anchor, which a run always has.)
    const calm = filmable();
    calm.g.cutscene.play({ id: 'nameFlash' });
    calm.r.tick();
    expect(calm.g.cutscene.filming()).toBe(true);
    calm.g.stop(); // its frames off the shared queue
    // A Husk catches the player in that very step: the death fade starts and the scene waits.
    const { r, g } = filmable();
    vi.spyOn(g.night, 'step').mockReturnValueOnce('caught');
    g.cutscene.play({ id: 'nameFlash' });
    r.tick();
    expect(r.ui.blackout.active).toBe(true);
    expect(g.cutscene.filming()).toBe(false);
    r.tick(); // under the fade nothing starts it either
    expect(g.cutscene.filming()).toBe(false);
    // It was never lost: once the fade is done, the next step of play starts it (in the game a death has reloaded by then).
    r.ui.blackout.finish();
    r.tick();
    expect(g.cutscene.filming()).toBe(true);
  });
});

describe('the endings (stage 1, Task 7; the beta\'s endings since beta stage 01)', () => {
  const asRun = (g: Game) => g as unknown as { flow(e: FlowEvent): void; act(a: FlowAction): void; reachEnding(id: BookId): void; sceneGate(): SceneGate };
  const reload = (ending: ReachedEnding | null): DeathReload => ({ marks: [], saveWarned: false, deathRefused: false, ending });

  test("the journal's Endings tab gets the browser's book from the run's start", () => {
    const r = rig();
    expect(r.ui.journal.books).toEqual([r.book]);
  });

  test('a catch is no ending (beta spec §7.1): the book hears nothing, and the death hands on no ending, one catch counted', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    r.tick();
    const caught = g.run.caught;
    asRun(g).flow({ kind: 'caught', night: g.clock.day });
    expect(r.endings).toEqual([]);
    expect(r.deathEndings).toEqual([null]);
    expect(r.deaths).toHaveLength(1);
    expect(g.run.caught).toBe(caught + 1);
  });

  test("a reload after an ending's first time: its card over the black, with the book's count, and the run held under it until its button", () => {
    const r = rig({ save: startSave(5), reload: reload({ id: 'crash', first: true }) }), g = r.game;
    expect(r.ui.blackout.caption).toBe('Not Responding');
    expect(r.ui.endingCard.isOpen).toBe(true);
    expect(r.ui.endingCard.view).toEqual(endingCardView({ id: 'crash', first: true }, 1));
    expect(endingCardView({ id: 'crash', first: true }, 1).keepsake).toBe('Keepsake: A frozen log (shakes)');
    expect(r.control.host.hooks.menuOpen()).toBe(true); // RunControl pauses on it: no catch and no clock under the card
    expect(asRun(g).sceneGate().menuOpen).toBe(true);
    const locks = r.control.locks;
    r.ui.endingCard.close();
    expect(r.control.host.hooks.menuOpen()).toBe(false);
    expect(asRun(g).sceneGate().menuOpen).toBe(false);
    expect(r.control.locks).toBe(locks + 1); // its button gives the run the mouse back
  });

  test('a reload after a later time: the same card with no keepsake line, and the run held under it until its button (UI-11)', () => {
    const r = rig({ save: startSave(5), reload: reload({ id: 'crash', first: false }), book: seen('idle', 'crash') });
    expect(r.ui.blackout.caption).toBe('Not Responding');
    expect(r.ui.endingCard.isOpen).toBe(true);
    expect(r.ui.endingCard.view).toEqual(endingCardView({ id: 'crash', first: false }, 2));
    expect(endingCardView({ id: 'crash', first: false }, 2).keepsake).toBeNull();
    expect(r.control.host.hooks.menuOpen()).toBe(true);
    const locks = r.control.locks;
    r.ui.endingCard.close();
    expect(r.control.host.hooks.menuOpen()).toBe(false);
    expect(r.control.locks).toBe(locks + 1); // its button gives the run the mouse back, as the first time's does
  });

  test("a reload with no ending (a catch) shows the rollback's caption and no card", () => {
    const r = rig({ save: startSave(5), reload: reload(null) });
    expect(r.ui.endingCard.isOpen).toBe(false);
    expect(r.ui.blackout.caption).toBe(DEATH_CAPTION);
    expect(DEATH_CAPTION).toBe('Rollback.');
  });

  test("a story's ending (stage 3, Task 6): in the book as it is reached, a fade on its name, once, then an uncounted reload", () => {
    const r = rig({ book: seen('clear') }), g = r.game;
    r.tick(0);
    r.tick();
    const day = hudDay(g.clock.timePoint());
    const caught = g.run.caught;
    const start = vi.spyOn(r.ui.blackout, 'start');
    asRun(g).reachEnding('clear');
    expect(r.ui.blackout.active).toBe(true);
    expect(r.ui.blackout.caption).toBe('Nobody Left');
    expect([r.endings, r.deaths]).toEqual([[{ id: 'clear', day }], []]); // in the book at once (a quit under the fade cannot lose it); nothing else until the screen is black
    asRun(g).reachEnding('clear'); // a second call during the fade does nothing
    expect(start).toHaveBeenCalledTimes(1);
    r.ui.blackout.finish();
    expect(r.endings).toEqual([{ id: 'clear', day }]);
    expect(r.deathEndings).toEqual([{ id: 'clear', first: true }]);
    // Nobody Left reinstalls: the session hears the restart with the run as it stands, not a reload of the dawn.
    expect([r.deaths, r.restarts.map((x) => [x.after, x.live.seed])]).toEqual([[], [['reinstall', 5]]]);
    expect(g.run.caught).toBe(caught);
  });

  test("an ending's actions by hand (a debug key): written in the book, then the reload with it; the slot kept; a later time is no first", () => {
    const r = rig({ first: false }), g = r.game;
    r.tick(0);
    r.tick();
    for (const a of endingActions('sunset')) asRun(g).act(a);
    expect(r.endings.map((e) => e.id)).toEqual(['sunset']);
    expect(r.deathEndings).toEqual([{ id: 'sunset', first: false }]);
    expect(loadSlot(r.kv, 3)).not.toBeNull();
  });

  test('the three after-kinds (beta stage 01): a rollback reloads with the run as it stands; Back to day 1 and Reinstall restart with it', () => {
    const live: SaveData[] = [];
    const r = rig({ hooks: { onDeath: (_l: SaveData, _m: unknown, _e: unknown, now: SaveData) => void live.push(now) } }), g = r.game;
    r.tick(0);
    r.tick();
    g.story.idles = 1; // the run's own memory, which the after-kinds carry (game/carry DAY1_CARRY)
    for (const a of endingActions('strike')) asRun(g).act(a);
    expect(live.map((s) => [s.seed, s.story?.idles])).toEqual([[5, 1]]);
    const day1 = rig(), d = day1.game;
    day1.tick(0);
    day1.tick();
    for (const a of endingActions('crash')) asRun(d).act(a);
    expect(day1.restarts.map((x) => [x.after, x.live.seed, x.ending])).toEqual([['day1', 5, { id: 'crash', first: true }]]);
    expect(day1.deaths).toEqual([]);
    const fresh = rig(), f = fresh.game;
    fresh.tick(0);
    fresh.tick();
    for (const a of endingActions('ship')) asRun(f).act(a);
    expect(fresh.restarts.map((x) => [x.after, x.ending])).toEqual([['reinstall', { id: 'ship', first: true }]]);
  });
});

describe("day 1's start (beta stage 01, task 8)", () => {
  test("a New Game opens on black, the dev's line typed over it (beta stage 03), held, then fades in; the clock stands under it", () => {
    const r = rig({ opening: 'Test #004 started.' }), g = r.game;
    const b = r.ui.blackout;
    expect([b.active, b.caption, b.seconds, b.opts.then?.after]).toEqual([true, '', 0, 2]); // black at once, its caption time held 2 s
    r.tick(0);
    for (let i = 0; i < 15; i++) r.tick(100);
    expect(fakes.voice.system).toBe(`Test #${testLabel(g.story.test)} started.`); // typed by the voice, the run's own number
    expect(g.betaLog.dev.log.at(-1)).toMatchObject({ kind: 'said', subject: 'open.black' });
    const t0 = g.clock.timePoint();
    for (let i = 0; i < 20; i++) r.tick(100);
    expect([b.active, g.clock.timePoint()]).toEqual([true, t0]);
    b.finish();
    expect(b.active).toBe(false);
    expect(rig().ui.blackout.active).toBe(false); // a run with no opening starts as ever
  });

  // Four blind players shut the journal and found themselves looking at the ground or the top of their own head: the mouse
  // that read the page had turned the view behind it (rounds 3 to 5).
  test('reading the journal, the look stands still; walking with it up, it turns as ever', () => {
    const r = rig(), g = r.game, p = g.player;
    r.tick(0);
    r.tick();
    const turn = (over: Partial<InputFrame> = {}): [number, number] => {
      const { yaw, pitch } = p;
      r.input.next = { lookDX: 40, lookDY: 30, ...over };
      r.tick();
      return [Math.abs(p.yaw - yaw), Math.abs(p.pitch - pitch)];
    };
    expect(turn()[0]).toBeGreaterThan(0.01);
    r.ui.journal.isOpen = true;
    expect(turn()).toEqual([0, 0]);
    expect(turn({ forward: 1 })[0]).toBeGreaterThan(0.01);
    r.ui.journal.isOpen = false;
    expect(turn()[0]).toBeGreaterThan(0.01);
  });

  test("day 1's clock stands until the first input, then runs; a rig that never waits runs at once", () => {
    const r = rig({ testStart: true }), g = r.game;
    r.tick(0);
    r.tick();
    const t0 = g.clock.timePoint();
    for (let i = 0; i < 50; i++) r.tick(100);
    expect(g.clock.timePoint()).toEqual(t0);
    expect(g.testStart.begun).toBe(false);
    r.input.next = { lookDX: 3 };
    r.tick(100);
    r.tick(100);
    expect(g.testStart.begun).toBe(true);
    expect(g.clock.timePoint().t).toBeGreaterThan(t0.t);
    const free = rig(), f = free.game;
    free.tick(0);
    free.tick();
    const f0 = f.clock.timePoint().t;
    for (let i = 0; i < 5; i++) free.tick(100);
    expect(f.clock.timePoint().t).toBeGreaterThan(f0);
  });

  test('on day 1 the clock waits while the journal or the Chart House board is read, not while you walk with the journal up, and on no other day', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    r.tick();
    const passes = (): boolean => {
      const t = g.clock.timePoint().t;
      for (let i = 0; i < 3; i++) r.tick(100);
      return g.clock.timePoint().t > t;
    };
    expect(passes()).toBe(true);
    r.ui.journal.isOpen = true;
    expect(passes()).toBe(false);
    r.input.next = { forward: 1 };
    expect(passes()).toBe(true);
    r.input.next = {};
    r.ui.journal.isOpen = false;
    r.ui.board.open(['No new locks.']);
    expect(passes()).toBe(false);
    r.ui.board.close();
    g.clock.jumpTo({ day: 2, phase: 'day', t: 100 });
    r.ui.journal.isOpen = true;
    expect(passes()).toBe(true);
  });

  test('two still minutes on day 1 reach No Response, whose after is Back to day 1', () => {
    const r = rig({ testStart: true }), g = r.game; // No Response in the book already: no scene, its fade
    r.tick(0);
    r.tick();
    for (let i = 0; i < 1300 && r.endings.length === 0; i++) r.tick(100);
    expect(r.endings.map((e) => e.id)).toEqual(['idle']);
    expect(g.clock.timePoint()).toMatchObject({ day: 1, phase: 'day', t: CONFIG.FIRST_DAY_START });
    r.ui.blackout.finish();
    expect(r.restarts.map((x) => [x.after, x.ending?.id])).toEqual([['day1', 'idle']]);
  });
});

describe("the guide's trail and the story's scenes (guide review I1)", () => {
  test('no prints while a scene films: hidden from its first frame to its last, shown the frame after; told on a change alone, never out of the scene', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    r.tick();
    Object.assign(g.view, { placeCamera() {}, dimLights() {} });
    vi.spyOn(g.cutscene, 'draw').mockImplementation(() => {});
    expect(g.trail.root.visible).toBe(true); // Settings has it on
    const told = vi.spyOn(g.trail, 'setEnabled');
    g.cutscene.play({ id: 'nameFlash' });
    r.tick();
    expect(g.cutscene.filming()).toBe(true);
    expect(g.trail.root.visible).toBe(false); // on the scene's first frame
    let filmed = 0;
    for (let i = 0; i < 3000 && g.cutscene.filming(); i++, filmed++) {
      r.tick();
      if (g.cutscene.filming()) expect(g.trail.root.visible).toBe(false);
    }
    expect(filmed).toBeGreaterThan(1);
    expect(g.cutscene.filming()).toBe(false);
    r.tick();
    expect(g.trail.root.visible).toBe(true); // the first frame of play after it
    expect(told.mock.calls).toEqual([[false], [true]]); // once each way: a root's visibility, nothing re-added
    expect(g.trail.root.parent).toBe(g.view.scene);
    // With Settings off it stays hidden after a scene too.
    (g as unknown as { opts: { settings: Settings } }).opts.settings = { ...SETTINGS, guideTrail: false };
    r.tick();
    expect(g.trail.root.visible).toBe(false);
    g.cutscene.play({ id: 'nameFlash' });
    for (let i = 0; i < 3000 && (i === 0 || g.cutscene.filming()); i++) r.tick();
    r.tick();
    expect(g.trail.root.visible).toBe(false);
    expect(told.mock.calls).toEqual([[false], [true], [false]]);
  });

  // BG-3: the lantern is the camera's own light, so left burning it travels with a scene's camera and lights whatever
  // the film looks at (the maker's house cream in one ending and grey in another, a head bleached beside the heart).
  test('the lantern lights no scene (BG-3): its light is off from a scene\'s first frame to its last, and back as it was on the first frame of play', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    g.clock.jumpTo(night(2, 30));
    r.tick();
    Object.assign(g.view, { placeCamera() {}, dimLights() {} });
    vi.spyOn(g.cutscene, 'draw').mockImplementation(() => {});
    const lit = vi.spyOn(g.view, 'setLantern');
    const last = (): boolean => lit.mock.calls[lit.mock.calls.length - 1][0];
    g.night.lanternOn = true;
    r.tick();
    expect(last()).toBe(true); // in play it burns
    g.cutscene.play({ id: 'nameFlash' });
    r.tick();
    expect(g.cutscene.filming()).toBe(true);
    expect(last()).toBe(false); // on the scene's first frame
    let filmed = 0;
    for (let i = 0; i < 3000 && g.cutscene.filming(); i++, filmed++) {
      r.tick();
      if (g.cutscene.filming()) expect(last()).toBe(false);
    }
    expect(filmed).toBeGreaterThan(1);
    expect(g.night.lanternOn).toBe(true); // the player never put it out: only its light was held
    r.tick();
    expect(last()).toBe(true); // the first frame of play after it
    // And a lantern that was out stays out after a scene.
    g.night.lanternOn = false;
    g.cutscene.play({ id: 'nameFlash' });
    for (let i = 0; i < 3000 && (i === 0 || g.cutscene.filming()); i++) r.tick();
    r.tick();
    expect(last()).toBe(false);
  });

  // Beta 15c: below the roots the cave has no light of its own, so a scene filmed there (Stand-In's NPC_10's bed,
  // Recycle Bin's beds) was black: its eye's lantern is lit, at the film's eye, and the player's left as it was.
  test("a scene filmed below the roots is lit by the lantern at its eye; the player's lantern is left as it was", () => {
    const r = rig(), g = r.game;
    r.tick(0);
    g.clock.jumpTo(night(2, 30));
    r.tick();
    Object.assign(g.view, { placeCamera() {}, dimLights() {} });
    vi.spyOn(g.cutscene, 'draw').mockImplementation(() => {});
    const lit = vi.spyOn(g.view, 'setLantern');
    const last = (): boolean => lit.mock.calls[lit.mock.calls.length - 1][0];
    g.night.lanternOn = false;
    g.cutscene.play({ id: 'nameFlash' });
    const advance = g.cutscene.advance.bind(g.cutscene), heart = heartSpot();
    const moved = vi.spyOn(g.cutscene, 'advance').mockImplementation((dt) => {
      const f = advance(dt);
      if (f) Object.assign(f.cam, { x: heart.x, z: heart.z, lookX: heart.x, lookZ: heart.z - 3 });
      return f;
    });
    r.tick();
    expect(g.cutscene.filming()).toBe(true);
    expect(last()).toBe(true); // the film's eye below: lit
    expect(g.night.lanternOn).toBe(false); // only its light: the player's lantern stays out
    moved.mockRestore();
    r.tick();
    if (g.cutscene.filming()) expect(last()).toBe(false); // the same scene's eye back above: held off (BG-3)
  });
});


describe('the figures under a pause', () => {
  test("they get the frame's real seconds in play and in a talk, and none while the view is held (the pause menu)", () => {
    const r = rig(), g = r.game;
    r.tick(0);
    r.tick();
    const draw = vi.spyOn(g.peopleSystem, 'draw');
    const seen = (pause: string | null) => {
      r.control.pause = pause;
      r.tick(50);
      return draw.mock.calls.at(-1)!.map((s) => Math.round(s * 1000) / 1000); // (dt, realDt), to the millisecond
    };
    expect(seen(null)).toEqual([0.05, 0.05]); // in play
    expect(seen('talk')).toEqual([0, 0.05]); // time stands still, but the partner talks
    for (const held of ['focus', 'menu', 'locking']) expect(seen(held), held).toEqual([0, 0]); // the view holds still
    expect(seen(null)).toEqual([0.05, 0.05]);
  });
});

describe("jank-yard: the run's compile takes in the meshes its build adds after the early one", () => {
  for (const [kit, characters] of [
    ['never settles', () => new Promise<never>(() => {})],
    ['rejects', () => Promise.reject(new Error('the kit failed to load'))],
  ] as const) {
    test(`a kit that ${kit}: before the first frame the run has asked to compile with the cage's car, a bed and the goats in the scene`, async () => {
      const r = rig({ characters: characters() });
      await Promise.resolve(); // the kit's answer, had it one, comes a microtask on: no second compile from the people
      // The early one, overlapping the build: the guide's trail is in it already (its program built before any frame).
      expect(r.renderer.compiledWith[0]).toEqual({ cageCar: false, bed: false, goats: false, trail: true, glow: true, breaks: false, truck: false });
      expect(r.renderer.compiledWith[0].trail).toBe(true);
      expect(r.renderer.compiledWith.every((c) => c.trail)).toBe(true);
      expect(r.renderer.compiledWith.some((c) => c.cageCar && c.bed && c.goats)).toBe(true);
      expect(frames).toHaveLength(1); // and no frame has run: the first is still asked for
    });
  }
});

describe('a build that throws (jank-yard review, Minor 1; jtidy)', () => {
  test('a throw after the scene kit is made (a late system, the story here) is rethrown as it was, the kit freed: the Finish unbound, nothing in play, and the warm the early compile asked for draws nothing over the title', async () => {
    const { Finish } = await import('../../src/render/gfx/finish');
    const { inPlay } = await import('../../src/render/gfx/inPlay');
    const { MainWarm } = await import('../../src/render/gfx/mainWarm');
    const { ShadowWarm } = await import('../../src/render/gfx/shadowWarm');
    const main = vi.spyOn(MainWarm.prototype, 'warm').mockImplementation(() => true);
    const shadow = vi.spyOn(ShadowWarm.prototype, 'warm').mockImplementation(() => true);
    const unbind = vi.spyOn(Finish.prototype, 'unbind');
    const broken = new Error('a late system threw');
    fakes.kits.finish = true;
    fakes.story.make = () => {
      throw broken;
    };
    try {
      expect(inPlay()).toBe(false);
      let thrown: unknown = null;
      try {
        rig();
      } catch (e) {
        thrown = e;
      }
      expect(thrown).toBe(broken); // unchanged
      expect(fakes.kits.made).toHaveLength(1);
      const [kit] = fakes.kits.made;
      expect(kit.disposed).toBe(1);
      expect(unbind.mock.contexts).toEqual([Finish.for(kit.renderer as THREE.WebGLRenderer)]);
      expect(inPlay()).toBe(false); // the texture bank paints on the title again
      expect(fakes.freed).toEqual(['input', 'control', 'ui']); // and the input, the pointer control and the UI (the jtidy follow-up); the other systems as they are
      const shadowsInBuild = shadow.mock.calls.length;
      await new Promise((go) => setTimeout(go, 0)); // the build's task is over: its warm, asked by the early compile
      expect(main).not.toHaveBeenCalled(); // nothing drawn over the title
      expect(shadow).toHaveBeenCalledTimes(shadowsInBuild);
      expect(frames).toEqual([]); // and no frame asked for
    } finally {
      main.mockRestore();
      shadow.mockRestore();
      unbind.mockRestore();
    }
  });
});

describe('a build that throws, and what it frees (jtidy review 1, Important 2)', () => {
  const broken = new Error('a late system threw');
  /** The build's throw, caught: what rig() threw. */
  function failedBuild(over: Parameters<typeof rig>[0] = {}): unknown {
    fakes.story.make = () => {
      throw broken;
    };
    try {
      rig(over);
    } catch (e) {
      return e;
    }
    return null;
  }

  test('a throw after the people are made ends them, before the kit: their kit landing later builds nothing and compiles nothing', async () => {
    let land!: (kit: unknown) => void;
    const characters = new Promise((go) => (land = go));
    const people = vi.spyOn(PeopleSystem.prototype, 'dispose');
    try {
      expect(failedBuild({ characters })).toBe(broken);
      expect(people).toHaveBeenCalledOnce();
      const [kit] = fakes.kits.made;
      expect(kit.disposed).toBe(1);
      const renderer = kit.renderer as { compiled: number };
      const compiles = renderer.compiled;
      land({ bodies: new Map(), clips: new Map() }); // the kit comes in: a slow connection, a weak device (C8)
      await new Promise((go) => setTimeout(go, 0));
      expect(renderer.compiled).toBe(compiles); // the dead run's scene is compiled again nowhere
    } finally {
      people.mockRestore();
    }
  });

  test("a dispose that throws on the way, the kit's, the people's or both, is swallowed: both are tried, and the build's own error is the one thrown", () => {
    for (const which of ['kit', 'people', 'both'] as const) {
      fakes.kits.made.splice(0);
      fakes.kits.throwOnDispose = which !== 'people';
      const people = vi.spyOn(PeopleSystem.prototype, 'dispose');
      if (which !== 'kit') people.mockImplementation(() => { throw new Error('the people would not go'); });
      try {
        expect(failedBuild(), which).toBe(broken);
        expect(people, which).toHaveBeenCalledOnce();
        expect(fakes.kits.made.map((k) => k.disposed), which).toEqual([1]); // the kit after the people, whatever they did
      } finally {
        people.mockRestore();
      }
    }
  });

  test("a throw after the UI, the input and the pointer control are made frees them as dispose() does: the input and the control, the people once, the UI, then the kit (the jtidy follow-up)", () => {
    const end = PeopleSystem.prototype.dispose;
    const people = vi.spyOn(PeopleSystem.prototype, 'dispose').mockImplementation(function (this: PeopleSystem) {
      fakes.freed.push('people');
      end.call(this);
    });
    try {
      expect(failedBuild()).toBe(broken);
      expect(fakes.freed).toEqual(['input', 'control', 'people', 'ui']); // GameUi's layer out of uiRoot, no listener left on the page
      expect(people).toHaveBeenCalledOnce(); // never again as one of the systems
      expect(fakes.kits.made.map((k) => [k.disposed, k.freedFirst])).toEqual([[1, ['input', 'control', 'people', 'ui']]]); // the kit last
    } finally {
      people.mockRestore();
    }
  });

  test('a throw as the input binds, before the pointer control and the people, frees the UI and the kit and nothing not made (the jtidy follow-up)', () => {
    const lost = new Error('the input would not bind');
    fakes.Input.fail = lost;
    const people = vi.spyOn(PeopleSystem.prototype, 'dispose');
    try {
      let thrown: unknown = null;
      try {
        rig();
      } catch (e) {
        thrown = e;
      }
      expect(thrown).toBe(lost); // the build's own error, not a TypeError from a part never made
      expect(fakes.freed).toEqual(['ui']);
      expect(people).not.toHaveBeenCalled();
      expect(fakes.kits.made.map((k) => k.disposed)).toEqual([1]);
    } finally {
      people.mockRestore();
    }
  });

  test("the UI's dispose throwing is swallowed too: the kit after it is still freed, and the build's own error is the one thrown (the jtidy follow-up)", () => {
    const ui = vi.spyOn(fakes.Ui.prototype, 'dispose').mockImplementation(() => {
      throw new Error('the UI would not go');
    });
    try {
      expect(failedBuild()).toBe(broken);
      expect(fakes.freed).toEqual(['input', 'control']);
      expect(fakes.kits.made.map((k) => k.disposed)).toEqual([1]);
    } finally {
      ui.mockRestore();
    }
  });
});

describe('the run follows the GraphicsController', () => {
  test('120 Hz input and movement keep their ticks at a 30 fps draw cap, the HUD and idle interaction searches follow the drawings', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    const start = g.clock.t;
    const updates = vi.spyOn(r.ui, 'updateHud');
    const queries = vi.spyOn(g.peopleSystem, 'anchors');
    const witness = probe([], 'timing', r.writes);
    g.systems.push(witness.sys);
    let n = 0;
    r.control.due = () => ++n % 4 === 0;
    for (let i = 0; i < 120; i++) {
      r.input.next = { forward: 1, interact: i === 41, crouch: i === 50 };
      r.tick(1000 / 120);
    }
    expect(witness.steps.length).toBe(120);
    expect(witness.steps.filter(f => f.input.interact)).toHaveLength(1);
    expect(g.player.crouched).toBe(true);
    expect(g.clock.t - start).toBeCloseTo(1);
    expect(updates).toHaveBeenCalledTimes(30);
    expect(queries).toHaveBeenCalledTimes(31); // the press on an undrawn callback still runs the search
  });

  test('the scene starts at its values, keep-smooth hears each frame drawn, and a recompile it asks for compiles', () => {
    const r = rig(), g = r.game;
    expect((g.view as unknown as { start: unknown }).start).toBe(LOW);
    expect(r.renderer.compiled).toBe(2); // the build's own warm-up: early, then once every system is built (jank-yard)
    r.tick(0);
    r.tick(50);
    r.control.pause = 'focus';
    r.tick(50); // paused: no time played
    r.control.pause = null;
    r.graphics.recompile = true; // shadows turned on or off
    r.tick(20);
    expect(r.graphics.played.map((s) => Math.round(s * 1000))).toEqual([0, 50, 0, 20]);
    expect(r.renderer.compiled).toBe(3);
  });

  test('keep-smooth hears only the frames drawn, each with the play since the last one drawn', () => {
    const r = rig(), g = r.game;
    const draw = vi.spyOn(g as unknown as { draw(): void }, 'draw');
    r.tick(0); // the first frame draws, with no time before it
    let n = 0;
    r.control.due = () => n++ % 2 === 1; // every other frame
    for (const ms of [10, 20, 30, 40, 15, 25]) r.tick(ms);
    expect(draw).toHaveBeenCalledTimes(4);
    expect(r.graphics.played.map((s) => Math.round(s * 1000))).toEqual([0, 30, 70, 40]);
    r.control.pause = 'focus'; // paused frames add no play
    r.tick(50);
    r.tick(50);
    r.control.pause = null;
    r.tick(10);
    r.tick(20);
    expect(r.graphics.played.map((s) => Math.round(s * 1000))).toEqual([0, 30, 70, 40, 0, 30]);
  });

  test('a frame drawn animates by the time since the last one drawn, at most one frame\'s, and a held view by none', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    const draw = vi.spyOn(g as unknown as { draw(dt: number, realDt: number, paused: boolean): void }, 'draw');
    let n = 0;
    r.control.due = () => n++ % 2 === 1; // every other frame
    const ticks = (pause: string | null, ...ms: number[]): void => {
      r.control.pause = pause;
      for (const t of ms) r.tick(t);
    };
    ticks(null, 10, 20, 30, 40); // play: the skipped frame's time goes with the next one drawn
    ticks('talk', 15, 25); // a talk: time stands still, but the partner's real seconds add up the same
    ticks(null, 60, 70); // 130 ms between draws: held to clampDt's 100, as one slow frame is
    ticks(null, 10); // skipped, then the view holds: what it had is dropped
    ticks('focus', 50); // a held view draws with no time
    ticks(null, 20, 30); // so the first frame drawn after does not jump
    const drawn = draw.mock.calls.map(([dt, realDt]) => [Math.round(dt * 1000), Math.round(realDt * 1000)]);
    expect(drawn).toEqual([[30, 30], [70, 70], [0, 40], [100, 100], [0, 0], [50, 50]]);
  });

  test("the Husk lights are the values' huskLights at the run's build: a change in the run leaves them, the next run takes it", () => {
    const huskLights = (g: Game): number => {
      let n = 0;
      g.view.scene.traverse((o) => { if ((o as THREE.PointLight).isPointLight && o.name === 'huskLight') n++; });
      return n;
    };
    expect(LOW.huskLights).toBe(3);
    const r = rig();
    expect(huskLights(r.game)).toBe(3); // Low's, from effective() at the build
    const medium = presetValues('medium', { touch: false, shortSide: 1080 });
    expect(medium.huskLights).toBe(6);
    r.graphics.effective = () => medium; // a switch to Medium in the run: every lit program's key would move with the count
    r.tick(0);
    r.tick(50);
    r.graphics.recompile = true;
    r.tick(50);
    expect(huskLights(r.game)).toBe(3); // so the count waits for the next run
    const next = rig({ graphics: { ...fakeGraphics(), effective: () => medium } });
    expect(huskLights(next.game)).toBe(6);
  });

  test("the run's draw gate is the frame-rate limit", () => {
    const r = rig();
    const gate = r.control.host.drawGate!;
    r.graphics.limit = (now) => now !== 2000;
    expect(gate(1000)).toBe(true);
    expect(gate(2000)).toBe(false);
    expect(r.graphics.asked).toEqual([1000, 2000]);
  });
});

describe('Phase 3 wired in: the map, the board and the runner days', () => {
  const runnerOf = (g: Game): RunnerSystem => g.runnerSystem;
  /** What the duty board says when read (DutySystem.use): the Today line of the mission board it opens, put away again. */
  const readDutyBoard = (r: ReturnType<typeof rig>): string | null | undefined => {
    r.game.duties.use({ kind: 'board' }, { tp: r.game.clock.timePoint() } as StepFrame);
    r.ui.missionBoard.close();
    return r.ui.missionBoard.view?.today;
  };
  const RUNNER_BOARD = 'Wayfinders run. Your zone is on the Chart House board.';

  test("the duty board's words are on the base's board from the first frames of play", () => {
    const r = rig(), g = r.game;
    r.tick(0);
    r.tick();
    const words = (g as unknown as { base: THREE.Object3D }).base.getObjectByName('baseWords') as unknown as { painter: { painted: string[] } };
    expect(words.painter.painted).toContain(`Day ${g.clock.timePoint().day}.`);
  });

  test('the beta map starts with personal sight (UiRun.knowledge), with the same board between ticks until what it shows changes', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    r.tick();
    const know = r.ui.run.knowledge!, at = () => g.clock.timePoint();
    expect(know(at())).toMatchObject({ stage: 1, memory: g.memory }); // day one, before the test: own sight only
    becomeRunner(g.runner, 1, CONFIG.RUNNER_TEST.limit);
    const k1 = know(at());
    expect(k1.stage).toBe(1);
    expect(k1.board).toBe(runnerOf(g).knowledge(at()).board);
    for (let i = 0; i < 4; i++) r.tick(250); // four map ticks with nothing changed
    const k2 = know(at());
    expect(k2.board).toBe(k1.board);
    expect(k2.memory).toBe(k1.memory);
    // The forecast nights change: a new board, and then that one, tick after tick.
    grantForecast(g.runner, 'rescue');
    const k3 = know(at());
    expect(k3.stage).toBe(2);
    expect(k3.board).not.toBe(k1.board);
    expect(k3.board!.forecast).toHaveLength(CONFIG.MAP.forecast.rescue);
    r.tick(250);
    expect(know(at()).board).toBe(k3.board);
  });

  test('the runner system is a field of the run, and one of its systems', () => {
    const g = rig().game;
    expect(g.runnerSystem).toBeInstanceOf(RunnerSystem);
    expect(g.systems).toContain(g.runnerSystem);
  });

  test('no prompt or Use label while the Chart House board or the journal is open, and none is lost once they are shut', () => {
    const r = rig(), g = r.game;
    Object.assign(g.player, { x: CHART_BOARD.x, z: CHART_BOARD.z });
    r.tick(0);
    r.tick();
    expect(r.ui.use).toEqual({ kind: 'chartBoard' }); // at the board, it is offered
    r.ui.board.open(['No new locks.']);
    r.tick();
    expect(r.ui.use).toBeNull();
    r.ui.board.close();
    r.tick();
    expect(r.ui.use).toEqual({ kind: 'chartBoard' });
    r.ui.journal.isOpen = true;
    r.tick();
    expect(r.ui.use).toBeNull();
    r.ui.journal.isOpen = false;
    r.tick();
    expect(r.ui.use).toEqual({ kind: 'chartBoard' });
  });

  test('E on the Chart House board shows no prompt on that same frame', () => {
    const r = rig(), g = r.game;
    Object.assign(g.player, { x: CHART_BOARD.x, z: CHART_BOARD.z });
    r.tick(0);
    r.tick();
    expect(r.ui.use).toEqual({ kind: 'chartBoard' });
    r.input.next = { interact: true };
    r.tick();
    expect(r.ui.board.isOpen).toBe(true);
    expect(r.ui.use).toBeNull(); // not a frame of "E Read the Chart House board" over the sheet just opened
  });

  test("reading the Chart House board opens its panel on the board's lines now", () => {
    const r = rig(), g = r.game;
    r.tick(0);
    r.tick();
    const tp = g.clock.timePoint();
    expect(runnerOf(g).use({ kind: 'chartBoard' }, { tp } as StepFrame)).toBe(true);
    expect(r.ui.board.isOpen).toBe(true);
    expect(r.ui.board.lines.length).toBeGreaterThan(0);
    expect(r.ui.board.lines).toEqual(boardLines(r.ui.run.knowledge!(tp).board!, tp, g.world));
  });

  test('the pause a lost pointer lock or Esc makes puts the Chart House board away, so the pause menu never sits over it', () => {
    const r = rig();
    r.tick(0);
    r.tick();
    r.ui.board.open(['No new locks.']);
    r.tick();
    expect(r.ui.board.isOpen).toBe(true); // reading it holds nothing still: play goes on under it
    r.control.pause = 'focus';
    r.tick();
    expect(r.ui.board.isOpen).toBe(false);
  });

  test("a runner day has no board duty from its first frame: the HUD's line is the run line, and the board sends the player to the Chart House", () => {
    const r = rig(), g = r.game;
    becomeRunner(g.runner, 1, CONFIG.RUNNER_TEST.limit); // a pass on day 1: day 2 is the first run, alone (Mara heals now)
    r.tick(0);
    r.tick();
    expect(readDutyBoard(r)).not.toBe(RUNNER_BOARD); // the pass day itself has its duty
    g.clock.jumpTo({ day: 2, phase: 'day', t: 1 });
    r.tick(); // day 2's first frame
    expect(r.ui.runLine ?? r.ui.duty).toBe('Run: zone A · landmarks 0/1'); // what GameUi.updateHud shows
    expect(r.ui.duty).toBeNull();
    expect(g.peopleSystem.dutyNpc).toBeNull(); // nobody's duty is worked with the player
    expect(readDutyBoard(r)).toBe(RUNNER_BOARD);
  });

  test('the debug keys: Alt+T passes the runner test, Alt+Y gives the full forecast and Alt+L loses Ivo, each with a toast', () => {
    vi.stubGlobal('location', { search: '?debug=1' });
    try {
      const r = rig(), g = r.game;
      r.tick(0);
      r.tick();
      const press = (key: string): string | undefined => {
        fakes.Overlay.last.keys.get(key)!();
        return r.ui.toasts.at(-1);
      };
      const day = g.clock.timePoint().day;
      expect(press('Alt+T')).toBe('Wayfinder trial passed (debug)');
      expect(g.runner).toMatchObject({ passedOn: day, best: CONFIG.RUNNER_TEST.limit });
      expect(press('Alt+Y')).toBe(`The full forecast: ${CONFIG.MAP.forecast.rescue} nights ahead (debug)`);
      expect(g.runner.forecast).toBe(CONFIG.MAP.forecast.rescue);
      expect(r.ui.run.knowledge!(g.clock.timePoint()).stage).toBe(2);
      expect(isAlive(g.people, 'ivo')).toBe(true);
      expect(press('Alt+L')).toBe('Ivo is lost for good (debug)');
      expect(diedOn(g.people, 'ivo')).toBe(day);
    } finally {
      vi.stubGlobal('location', { search: '' });
    }
  });
});

describe('the story wired in (Task 12)', () => {
  const asRun = (g: Game) => g as unknown as { flow(e: FlowEvent): void };

  test("the story is a copy of the save's; every dawn's save carries a copy of it, and a Continue gets it back", () => {
    const r = rig(), g = r.game;
    expect(g.story).toEqual(newStory());
    r.tick(0);
    g.story.name = 'Ash';
    g.clock.jumpTo(night(3, CONFIG.NIGHT - 0.05));
    r.tick();
    r.tick(100); // the clock's own dawn
    expect(g.lastSave.cycle).toBe(3);
    expect(g.lastSave.story).toEqual(g.story);
    expect(g.lastSave.story).not.toBe(g.story);
    expect(loadSlot(r.kv, 3)?.story?.name).toBe('Ash');
    g.stop();
    const c = rig({ save: g.lastSave });
    expect(c.game.story.name).toBe('Ash');
    expect(c.game.story).not.toBe(g.lastSave.story);
  });

  test('a Phase 3 save is migrated with its gaps (a core door open, no test passed), and the story plays on from it', () => {
    const old: SaveData = { ...startSave(5), cycle: 5, coreDoorOpen: true };
    delete old.story;
    fakes.story.make = fakes.story.real;
    const r = rig({ save: old }), g = r.game;
    const done = (id: MissionId) => hasFlag(g.people, mission(id));
    for (const id of ['trailer', 'arrival', 'night1', 'ready', 'kill'] as const) expect(done(id), id).toBe(true);
    for (const id of ['place', 'test'] as const) expect(done(id), id).toBe(false);
    for (let i = 0; i < 30; i++) r.tick();
    expect(g.cutscene.filming()).toBe(false); // nothing of the opening plays again
    expect(g.people.story.act).toBe(1); // no runner, whatever is marked past the gap
    const view = r.ui.storyView as { missions: { cards: { id: string }[]; done: { id: MissionId }[] } };
    expect(view.missions.cards.some((c) => c.id === 'place')).toBe(true); // open, the gap and all
    expect(view.missions.done.some((d) => d.id === 'place')).toBe(false);
    expect(view.missions.done.some((d) => d.id === 'kill')).toBe(true);
    g.clock.jumpTo(night(5, CONFIG.NIGHT - 0.05));
    r.tick();
    const writes = r.writes();
    r.tick(100); // its next dawn saves, the migrated story with it
    expect(r.writes()).toBeGreaterThan(writes);
    expect(loadSlot(r.kv, 3)?.story).toEqual(g.story);
  });

  test('a Phase 3 save with the trial passed has its box set from that first session, on the day of the pass (SE-1, GM-7)', () => {
    // readSave's migrateOutcomes ran before this mark, so migrateStory sets the box itself: the keypad needs no reload.
    const old: SaveData = { ...startSave(5), cycle: 5 };
    delete old.story;
    becomeRunner(old.runner, 3, 25);
    const g = rig({ save: old }).game;
    expect(g.people.story.flags[mission('test')]).toBe(3);
    expect(g.people.story.flags[F.boxSet]).toBe(3);
  });

  // SL-10 retired (beta stage 10): the box's code is LICO, with no letter of your own, so a nameless run keys it too.
  test('a Phase 3 save with the trial passed has no name, and is not asked for one any more (beta stage 01); its box is keyed all the same (beta stage 10)', () => {
    const old: SaveData = { ...startSave(5), cycle: 5 };
    delete old.story;
    becomeRunner(old.runner, 3, 25);
    fakes.story.make = fakes.story.real;
    fakes.Names.last = null;
    const r = rig({ save: old }), g = r.game;
    const keyUse = (): boolean => (r.ui.use as { use?: string } | null)?.use === 'keyBox';
    expect(g.story.name).toBeNull();
    expect(g.people.story.flags[F.boxSet]).toBe(3); // an old save's box counts as set the day of the pass
    Object.assign(g.player, boxSite().spot);
    r.tick(0);
    r.tick();
    g.clock.jumpTo({ day: 6, phase: 'day', t: 5 });
    r.tick();
    r.tick();
    expect(fakes.Names.last).toBeNull(); // by day in the base: still no entry
    expect(keyUse()).toBe(true); // at the box: LICO has no letter of your own
  });

  // Two runs built: 0.4 s alone, once 1.1 s cold.
  test('each run builds its own beats (makeBeats once per Game): a second run starts with fresh ones', { timeout: 15_000 }, () => {
    const made: unknown[][] = [];
    fakes.story.make = () => {
      const beats = fakes.story.real();
      made.push(beats);
      return beats;
    };
    const before = fakes.story.made;
    const a = rig();
    a.game.stop();
    const b = rig();
    b.game.stop();
    expect(fakes.story.made - before).toBe(2);
    expect(made).toHaveLength(2);
    expect(made[1]).not.toBe(made[0]);
    // The beats that keep a run's memory in their closures are new ones (the whisperers': seconds listened, pages given).
    const ids = (beats: unknown[]) => beats.map((x) => (x as Beat).id);
    expect(ids(made[1])).toEqual(ids(made[0]));
    const whisperers = (beats: unknown[]) => (beats as Beat[]).filter((x) => x.id.startsWith('whisper.'));
    expect(whisperers(made[0]).length).toBeGreaterThan(0);
    whisperers(made[0]).forEach((beat, i) => expect(whisperers(made[1])[i], beat.id).not.toBe(beat));
    expect((b.game.storySystem as unknown as { beats: unknown[] }).beats).toBe(made[1]);
  });

  test("a beat fired by a dawn that was slept through is in that dawn's save", () => {
    const dawnProbe: Beat = {
      id: 'dawnProbe',
      step(c, inputs) {
        for (const i of inputs) if (i.kind === 'dawn') setFlag(c.people, 'probe.dawn', i.cycle);
      },
    };
    fakes.story.make = () => [dawnProbe];
    const r = rig(), g = r.game;
    r.tick(0);
    g.clock.jumpTo(night(4, 30));
    r.tick();
    asRun(g).flow({ kind: 'sleep', night: 4 }); // a wake: no clock event reaches onClock
    expect(g.lastSave.cycle).toBe(4);
    expect(g.lastSave.people.story.flags['probe.dawn']).toBe(4);
    expect(loadSlot(r.kv, 3)?.people.story.flags['probe.dawn']).toBe(4);
  });

  test("once the arrival is done the New Game's start save is written again, so a day-1 Continue replays nothing (P4-PF12)", () => {
    const r = rig(), g = r.game;
    r.tick(0);
    expect(loadSlot(r.kv, 3)).toMatchObject({ cycle: 0 });
    expect(hasFlag(loadSlot(r.kv, 3)!.people, mission('trailer'))).toBe(false);
    // The trailer and the arrival are done (the scenes, then Rook's rules), and the player has been named; the beta's
    // waking was said too (beats/open WOKE), which this rig's run, with no beats, never says itself.
    setFlag(g.people, mission('trailer'), 1);
    setFlag(g.people, mission('arrival'), 1);
    setFlag(g.people, WOKE, 1);
    g.story.name = 'Ash';
    let writes = r.writes();
    r.tick();
    expect(r.writes()).toBeGreaterThan(writes);
    writes = r.writes();
    const start = loadSlot(r.kv, 3)!;
    expect(start.cycle).toBe(0);
    expect(hasFlag(start.people, mission('arrival'))).toBe(true);
    expect(start.story?.name).toBe('Ash');
    expect(g.lastSave).toMatchObject({ cycle: 0, story: { name: 'Ash' } });
    r.tick();
    r.tick();
    expect(r.writes()).toBe(writes); // once
    // A Continue of it, with the story's own beats: no Found.
    g.stop();
    fakes.story.make = withFound;
    const c = rig({ save: start, kv: r.kv });
    const play = vi.spyOn(c.game.cutscene, 'play');
    for (let i = 0; i < 20; i++) c.tick();
    expect(play.mock.calls.map(([call]) => call.id)).not.toContain('found');
    expect(c.game.cutscene.filming()).toBe(false);
  });

  test('a New Game opens on black: each frame drawn before Found starts is black, in both views; Found then starts and plays; a save past it, or one marked past it before its first frame (the dev pages), is never black (R15; adapted from the trailer to Found, the flag keeps its old name)', { timeout: 20_000 }, async () => {
    fakes.story.make = withFound; // the story as in real play
    /** What each frame drawn shows over the world: the scene overlay's fade at 1 is black, Found's own frames are its. */
    const watch = (g: Game): string[] => {
      const seen: string[] = [];
      let up: { fade: number; filming: boolean } | null = null;
      const host = g as unknown as { showScene(f: { fade: number; filming: boolean }): void; hideScene(): void; handBackFade(l: number): void };
      vi.spyOn(host, 'showScene').mockImplementation((f) => void (up = f)); // the overlay (DOM) aside: what it is told
      vi.spyOn(host, 'hideScene').mockImplementation(() => void (up = null));
      vi.spyOn(host, 'handBackFade').mockImplementation(() => {});
      Object.assign(g.view, {
        placeCamera() {}, mountLantern() {}, dimLights() {},
        draw: () => void seen.push(up === null ? 'world' : up.fade === 1 ? (up.filming ? 'scene black' : 'black') : up.filming ? 'scene' : `fade ${up.fade}`),
      });
      return seen;
    };
    for (const view of ['first', 'third'] as const) {
      // Third person with your body in (R27: a scene waits for it), first person with the kit still loading (it never waits).
      const r = rig({ settings: { ...SETTINGS, view }, characters: view === 'third' ? Promise.resolve(peopleKit()) : undefined }), g = r.game, seen = watch(g);
      if (view === 'third') {
        await new Promise((go) => setTimeout(go, 0));
        const ready = vi.spyOn(PeopleSystem.prototype, 'figuresReady', 'get').mockReturnValue(true);
        onTestFinished(() => ready.mockRestore());
      }
      // The pointer lock not yet taken (a focus pause): no step of play, so the story has cued nothing yet.
      r.control.pause = 'focus';
      r.tick(0);
      for (let i = 0; i < 9; i++) r.tick();
      expect(g.cutscene.playingId, view).toBeNull();
      expect(seen, view).toEqual(Array(10).fill('black'));
      // Play: Found is cued on the first step and starts at its end, so this frame is its first, on its own black.
      r.control.pause = null;
      r.tick();
      expect(g.cutscene.playingId, view).toBe('found');
      expect(seen.slice(10), view).toEqual(['scene black']);
      // It plays to its end, watched not skipped, the black lifting as its own fade says; then Rook's talk.
      const ended = vi.fn();
      const done = g.cutscene.onDone!;
      g.cutscene.onDone = (id, skipped, at) => {
        if (id === 'found') ended(skipped);
        done(id, skipped, at);
      };
      let n = 0, reached = 0;
      while (g.cutscene.playingId === 'found' && n++ < 4000) {
        reached = g.cutscene.sceneTime()!;
        r.tick();
      }
      expect(ended, view).toHaveBeenCalledExactlyOnceWith(false);
      expect(reached, view).toBeGreaterThan(sceneFor('found').length - 0.05);
      const filmed = seen.slice(11, 10 + n); // the last tick is the hand-back's first frame, under the black it hands back
      expect(filmed.every((s) => s.startsWith('scene')), view).toBe(true);
      expect(filmed.filter((s) => s === 'scene').length, view).toBeGreaterThan(400);
      g.stop();
    }
    // A save past Found (and past the beta's waking line, beats/open WOKE): never black, paused or playing, and nothing films.
    const past = startSave(5);
    setFlag(past.people, mission('trailer'), 1);
    setFlag(past.people, WOKE, 1);
    const c = rig({ save: past }), seenC = watch(c.game);
    c.control.pause = 'focus';
    c.tick(0);
    for (let i = 0; i < 9; i++) c.tick();
    c.control.pause = null;
    for (let i = 0; i < 30; i++) c.tick();
    expect(c.game.cutscene.filming()).toBe(false);
    expect(seenC).toEqual(Array(40).fill('world'));
    c.game.stop();
    // A New Game marked past Found before its first frame, as dev/shots' prepare and dev/bench's prepareBench do.
    const d = rig(), seenD = watch(d.game);
    setFlag(d.game.people, mission('trailer'), 1);
    setFlag(d.game.people, WOKE, 1);
    d.control.pause = 'focus';
    d.tick(0);
    for (let i = 0; i < 9; i++) d.tick();
    d.control.pause = null;
    for (let i = 0; i < 30; i++) d.tick();
    expect(d.game.cutscene.playingId).toBeNull();
    expect(seenD).toEqual(Array(40).fill('world'));
  });

  test('under the opening\'s black no panel opens and nothing is used: Tab, the pen and E at the Chart House board on the first step of a New Game leave the journal, the pen and the board shut, and Found starts; past Found the same presses open them (R17; adapted from the trailer to Found)', { timeout: 20_000 }, () => {
    fakes.story.make = withFound; // the story as in real play
    /** A run standing at the Chart House board (E there reads it), the overlay and the scene kit's camera aside. */
    const atBoard = (save?: SaveData) => {
      const r = rig(save ? { save } : {});
      vi.spyOn(r.game as unknown as { showScene(f: unknown): void }, 'showScene').mockImplementation(() => {});
      Object.assign(r.game.view, { placeCamera() {}, mountLantern() {}, dimLights() {} });
      Object.assign(r.game.player, { x: CHART_BOARD.x, z: CHART_BOARD.z });
      const toggle = vi.spyOn(r.ui, 'toggleJournal').mockImplementation(() => void (r.ui.journal.isOpen = !r.ui.journal.isOpen));
      return { r, toggle, pen: vi.spyOn(r.control, 'openPen') };
    };
    /** Frames under a focus pause (the pointer lock not yet taken: nothing steps), then the first step of play with `keys`. */
    const firstStep = (r: ReturnType<typeof rig>, keys: Parameters<typeof Object.assign>[1]) => {
      r.control.pause = 'focus';
      r.tick(0);
      r.tick();
      r.control.pause = null;
      r.input.next = keys;
      r.tick();
    };
    // Tab and the pen on the first step of play: the black is up, so neither opens, and Found starts at its end.
    const a = atBoard();
    firstStep(a.r, { journal: true, pen: true });
    expect(a.toggle).not.toHaveBeenCalled();
    expect(a.r.ui.journal.isOpen).toBe(false);
    expect(a.pen).not.toHaveBeenCalled();
    expect(a.r.game.cutscene.playingId).toBe('found');
    a.r.game.stop();
    // E at the board on the first step: nothing is offered under the black, so the board stays shut.
    const b = atBoard();
    firstStep(b.r, { interact: true });
    expect(b.r.ui.board.isOpen).toBe(false);
    expect(b.r.ui.use).toBeNull();
    expect(b.r.game.cutscene.playingId).toBe('found');
    b.r.game.stop();
    // Past Found there is no black: the same presses open the journal and the pen, and E reads the board.
    const past = startSave(5);
    setFlag(past.people, mission('trailer'), 1);
    const c = atBoard(past);
    firstStep(c.r, { journal: true, pen: true });
    expect(c.toggle).toHaveBeenCalledOnce();
    expect(c.pen).toHaveBeenCalledOnce();
    c.r.ui.journal.isOpen = false;
    c.r.input.next = { interact: true };
    c.r.tick();
    expect(c.r.ui.board.isOpen).toBe(true);
    expect(c.r.game.cutscene.filming()).toBe(false);
  });

  test("Found, once seen, is in the start save though Rook's first talk was left by Esc: a death on day 1 reloads into play, not into the scene", () => {
    const r = rig(), g = r.game;
    r.tick(0);
    expect(hasFlag(loadSlot(r.kv, 3)!.people, mission('trailer'))).toBe(false);
    // Found has played to its end (the opening beat marks it), and Rook's talk was left with nothing told: no arrival.
    // The beta's waking was said (beats/open WOKE).
    setFlag(g.people, mission('trailer'), 1);
    setFlag(g.people, WOKE, 1);
    const writes = r.writes();
    r.tick();
    expect(r.writes()).toBeGreaterThan(writes);
    const start = loadSlot(r.kv, 3)!;
    expect(start.cycle).toBe(0);
    expect(hasFlag(start.people, mission('trailer'))).toBe(true);
    expect(hasFlag(start.people, mission('arrival'))).toBe(false);
    expect(g.lastSave).toMatchObject({ cycle: 0 });
    // The reload a day-1 death makes, with the story's own beats: no Found, and Rook is still there to be heard.
    g.stop();
    fakes.story.make = withFound;
    const c = rig({ save: start, kv: r.kv });
    const play = vi.spyOn(c.game.cutscene, 'play');
    for (let i = 0; i < 20; i++) c.tick();
    expect(play.mock.calls.map(([call]) => call.id)).not.toContain('found');
    expect(c.game.cutscene.filming()).toBe(false);
    expect(hasFlag(c.game.people, mission('arrival'))).toBe(false);
  });

  test('a scene puts the board away and hides the mini map on the frame it starts, held until the first frame after it', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    r.tick();
    Object.assign(g.view, { placeCamera() {}, dimLights() {} });
    vi.spyOn(g.cutscene, 'draw').mockImplementation(() => {});
    g.cutscene.play({ id: 'nameFlash' });
    r.tick();
    expect(g.cutscene.filming()).toBe(true);
    expect(r.ui.holds).toEqual([true]); // on that very frame
    r.ui.board.open(['a sheet']); // one opened under it (a test's doing: nothing opens it in a scene) is put away
    r.ui.mapHeld = false;
    r.control.pause = 'scene'; // as RunControl pauses for it
    r.tick();
    expect(r.ui.board.isOpen).toBe(false);
    expect(r.ui.mapHeld).toBe(true);
    for (let i = 0; i < 3000 && g.cutscene.filming(); i++) r.tick(); // the scene plays out on its real seconds
    expect(g.cutscene.filming()).toBe(false);
    expect(r.ui.mapHeld).toBe(true); // held to its last frame
    r.control.pause = null;
    r.tick();
    expect(r.ui.mapHeld).toBe(false); // the first frame after: the mini map back on its next step
    expect(r.ui.holds).toEqual([true, true, false]); // the start, the test's reset under it, the end
  });

  test('the foot dust reads the frame\'s one ring after your feet and the people\'s are in it, and takes the dust\'s fog colour', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    r.tick();
    const order: string[] = [], fogs: number[] = [];
    const ring = (g as unknown as { feet: FootRing }).feet;
    vi.spyOn(g.you, 'feet').mockImplementation(() => void order.push('you'));
    vi.spyOn(g.peopleSystem.view, 'feet').mockImplementation(() => void order.push('people'));
    vi.spyOn(WallDust.prototype, 'update').mockImplementation((_dt, _moving, fog) => void fogs.push(fog));
    vi.spyOn(FootDust.prototype, 'update').mockImplementation((_dt, fed, fog) => {
      order.push(fed === ring ? 'dust' : 'other ring');
      fogs.push(fog);
    });
    r.tick();
    expect(order).toEqual(['you', 'people', 'dust']);
    expect(fogs).toHaveLength(2);
    expect(fogs[1]).toBe(fogs[0]);
  });

  describe('the wall dust takes the fog colour as it is drawn', () => {
    /** The wall dust's fog colour on each frame, and the Sky each frame was drawn under (read off the clock's time point). */
    function watch(g: Game) {
      const dust: number[] = [], skies: ReturnType<typeof skyAt>[] = [];
      vi.spyOn(WallDust.prototype, 'update').mockImplementation((_dt, _moving, fogColor) => void dust.push(fogColor));
      const timePoint = g.clock.timePoint.bind(g.clock);
      vi.spyOn(g.clock, 'timePoint').mockImplementation(() => {
        const tp = timePoint();
        skies.push(skyAt(tp));
        return tp;
      });
      return { dust, skies };
    }

    test('with no scene playing it is exactly the Sky\'s fog colour', () => {
      const r = rig(), g = r.game;
      r.tick(0);
      r.tick();
      const w = watch(g);
      r.tick();
      expect(w.dust.length).toBe(1);
      expect(w.dust[0]).toBe(w.skies[w.skies.length - 1].fogColor);
      expect(w.dust[0]).toBe((g.view.scene.fog as { color: { getHex(): number } }).color.getHex());
    });

    test('in a scene at a light level below 1 it is the dimmed fog colour dimLights wrote', () => {
      const r = rig(), g = r.game;
      r.tick(0);
      r.tick();
      const w = watch(g);
      const levels: number[] = [];
      // dimLights as the kit's does it: the fog's colour from this frame's Sky times k, never multiplied into (STORY_DARK_FLOOR is 0.05).
      Object.assign(g.view, {
        placeCamera() {},
        dimLights(level: number) {
          levels.push(level);
          const k = 0.05 + 0.95 * Math.min(1, Math.max(0, level));
          (g.view.scene.fog as THREE.Fog).color.setHex(w.skies[w.skies.length - 1].fogColor).multiplyScalar(k);
        },
      });
      vi.spyOn(g.cutscene, 'draw').mockImplementation(() => {});
      const advance = g.cutscene.advance.bind(g.cutscene);
      vi.spyOn(g.cutscene, 'advance').mockImplementation((dt) => {
        const shot = advance(dt);
        return shot && { ...shot, lights: 0.4 };
      });
      g.cutscene.play({ id: 'nameFlash' });
      r.tick();
      expect(g.cutscene.filming()).toBe(true);
      expect(levels).toEqual([0.4]);
      const fogHex = (g.view.scene.fog as THREE.Fog).color.getHex();
      expect(w.dust[w.dust.length - 1]).toBe(fogHex);
      expect(fogHex).not.toBe(w.skies[w.skies.length - 1].fogColor); // dimmed: not the undimmed Sky's
      r.tick(); // the next frame: dimLights writes the fog afresh from that frame's Sky, and the dust follows it
      expect(w.dust[w.dust.length - 1]).toBe((g.view.scene.fog as THREE.Fog).color.getHex());
    });

    test('it is the placed fog where the camera now stands, read once the camera is placed (stage 3 Task 15, SR-5)', () => {
      const r = rig(), g = r.game;
      r.tick(0);
      r.tick();
      const w = watch(g);
      const order: string[] = [];
      // The kit's placed fog: a corridor's colour, not the Sky's, from wherever the camera was last put.
      const CORRIDOR = 0x5a4f6e;
      Object.assign(g.view, {
        placeEye() {
          order.push('eye');
        },
        placeCamera() {
          order.push('camera');
        },
        dimLights() {},
        placedFogColor(out: THREE.Color) {
          order.push('fog');
          return out.setHex(CORRIDOR);
        },
      });
      r.tick();
      expect(w.dust[w.dust.length - 1]).toBe(CORRIDOR);
      expect(order).toEqual(['eye', 'fog']); // read after the eye is placed, so a cut's first frame has the new place's haze
      // In a scene, from the scene's camera.
      vi.spyOn(g.cutscene, 'draw').mockImplementation(() => {});
      g.cutscene.play({ id: 'nameFlash' });
      order.length = 0;
      r.tick();
      expect(g.cutscene.filming()).toBe(true);
      expect(order).toEqual(['camera', 'fog']);
      expect(w.dust[w.dust.length - 1]).toBe(CORRIDOR);
    });
  });

  test('a scene a talk reply cues waits for the talk to close, and the talk is not cut off by it', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    r.tick();
    Object.assign(g.view, { placeCamera() {}, dimLights() {} });
    vi.spyOn(g.cutscene, 'draw').mockImplementation(() => {});
    const tp = g.clock.timePoint();
    const pose = g.peopleSystem.poses.find((p) => p.onStage && p.activity !== 'hurt');
    expect(pose).toBeDefined();
    expect(g.peopleSystem.use({ kind: 'talk', npc: pose!.id }, { tp } as StepFrame)).toBe(true);
    g.peopleSystem.onStory!(pose!.id, ['nameFlash'], []); // as a reply that goes on talking hands its scene over (choose)
    for (let i = 0; i < 5; i++) r.tick();
    expect(r.ui.dialogue.isOpen).toBe(true); // the talk goes on
    expect(g.cutscene.filming()).toBe(false); // and the scene waits under it
    r.ui.dialogue.onClose(); // the player leaves the talk
    r.tick();
    expect(g.cutscene.filming()).toBe(true); // it plays as the talk closes
    expect(g.cutscene.playingId).toBe('nameFlash');
  });

  test('Alt+X marks the first open mission done, with a toast', () => {
    vi.stubGlobal('location', { search: '?debug=1' });
    try {
      const r = rig(), g = r.game;
      r.tick(0);
      fakes.Overlay.last.keys.get('Alt+X')!();
      expect(r.ui.toasts.at(-1)).toBe('Mission done: trailer (debug)');
      expect(hasFlag(g.people, mission('trailer'))).toBe(true);
    } finally {
      vi.stubGlobal('location', { search: '' });
    }
  });
});

describe('the final run in play (Task 35)', () => {
  const asRun = (g: Game) => g as unknown as { flow(e: FlowEvent): void; exitProp: ExitProp };
  /** A beat that bends the rules (`rules.now`) and puts out props (`props.now`) as a test says, and keeps every input it hears. */
  function ruler() {
    const heard: StoryInput[] = [];
    const rules = { now: {} as Partial<StoryRules> }, props = { now: [] as PropView[] };
    const beat: Beat = { id: 'ruler', step: (_c, inputs) => void heard.push(...inputs), rules: () => rules.now, props: () => props.now };
    fakes.story.make = () => [beat];
    return { heard, rules, props };
  }
  /** Two steps: the beats bend the rules in the first, and the run holds to them from the next. */
  const settle = (r: ReturnType<typeof rig>) => {
    r.tick();
    r.tick();
  };

  test("the story's rules reach the run: the gates held, the loud night, the pace and the sprint, and back", () => {
    const s = ruler();
    const r = rig(), g = r.game;
    r.tick(0);
    settle(r);
    const now = () => [g.run.gatesHeld === true, g.night.forceNoise, g.player.paceScale, g.player.sprintAllowed];
    expect(now()).toEqual([false, false, 1, true]);
    s.rules.now = { gatesHeld: true, noisy: true, pace: CONFIG.RESCUE.pace, sprint: false };
    settle(r);
    expect(now()).toEqual([true, true, CONFIG.RESCUE.pace, false]);
    s.rules.now = {};
    settle(r);
    expect(now()).toEqual([false, false, 1, true]);
  });

  test('the held night: the clock stands at night 148 while the story holds it, fast or not, and runs on to the dawn once it lets go', () => {
    const s = ruler();
    const r = rig(), g = r.game;
    r.tick(0);
    s.rules.now = { holdNight: true };
    settle(r);
    g.clock.jumpTo(night(41, CONFIG.FINAL.holdAt - 1));
    for (let i = 0; i < 30; i++) r.tick(100);
    expect(g.clock.timePoint()).toMatchObject({ day: 41, phase: 'night' });
    expect(g.clock.t).toBeCloseTo(CONFIG.FINAL.holdAt, 9);
    g.timeScale = 60;
    for (let i = 0; i < 10; i++) r.tick(100);
    expect(g.clock.t).toBeCloseTo(CONFIG.FINAL.holdAt, 9);
    g.timeScale = 1;
    s.rules.now = {};
    for (let i = 0; i < 40; i++) r.tick(100);
    expect(g.clock.timePoint()).toMatchObject({ day: 41, phase: 'dawn' });
  });

  test('beta 15d: the bedroll by day: Lie down, the clock ten times as fast, the veil, a key gets you up; the sleep is in the log', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    const shelter = BASE_PROPS.find((p) => p.kind === 'shelter')!;
    const c = toWorld(shelter, 0, 0);
    g.clock.jumpTo({ day: 2, phase: 'day', t: 100 });
    Object.assign(g.player, { x: c.x, z: c.z, yaw: Math.atan2(BEDROLL_ANCHOR.x - c.x, -(BEDROLL_ANCHOR.z - c.z)) });
    settle(r);
    expect(r.ui.use).toEqual({ kind: 'story', use: 'daySleep', prompt: 'Lie down', verb: 'Lie down' });
    r.input.next = { interact: true };
    r.tick();
    expect(g.timeScale).toBe(10);
    const from = g.clock.timePoint().t;
    for (let i = 0; i < 60; i++) r.tick(); // a real second
    expect(g.clock.timePoint().t - from).toBeCloseTo(10, 0);
    expect(r.ui.use).toMatchObject({ kind: 'story', use: 'getUp' });
    r.input.next = { forward: 1 };
    r.tick();
    expect(g.timeScale).toBe(1);
    const slept = g.betaLog.dev.log.filter((e) => e.kind === 'sleep' && e.place === 'base').reduce((n, e) => n + e.n, 0);
    expect(slept).toBeGreaterThanOrEqual(9);
  });

  test('no bedroll while the story forbids sleep', () => {
    const s = ruler();
    const r = rig(), g = r.game;
    r.tick(0);
    const shelter = BASE_PROPS.find((p) => p.kind === 'shelter')!;
    const c = toWorld(shelter, 0, 0);
    g.clock.jumpTo(night(4, 30));
    Object.assign(g.player, { x: c.x, z: c.z, yaw: Math.atan2(BEDROLL_ANCHOR.x - c.x, -(BEDROLL_ANCHOR.z - c.z)) });
    settle(r);
    expect(r.ui.use).toEqual({ kind: 'bedroll' });
    s.rules.now = { sleep: false };
    settle(r);
    expect(r.ui.use).toBeNull();
  });

  test('E at the exit opens the panel only while the run is live; its codes reach the beats as panel inputs, and the run ends only on the end cue (P4-PF8)', () => {
    const s = ruler();
    const r = rig(), g = r.game;
    r.tick(0);
    g.run.pages.fill(true);
    g.clock.jumpTo(night(41, 60));
    const { cell, side } = g.world.exit;
    const a = anchorOf(cell, side), c = cellCenter(cell);
    Object.assign(g.player, { x: c.x, z: c.z, yaw: Math.atan2(a.x - c.x, -(a.z - c.z)) });
    settle(r);
    expect(r.ui.use).toEqual({ kind: 'exit', cold: 'Not without the others.' });
    r.input.next = { interact: true };
    r.tick();
    expect(r.ui.exitPanel.opened).toBe(0); // a cold dial: E does nothing
    s.rules.now = { exitLive: true, holdNight: true, gatesHeld: true, noisy: true, sleep: false };
    settle(r);
    expect(r.ui.use).toEqual({ kind: 'exit' });
    r.input.next = { interact: true };
    r.tick();
    expect(r.ui.exitPanel.opened).toBe(1);
    const panel = () => s.heard.filter((i) => i.kind === 'panel');
    r.ui.panelWrong();
    r.tick();
    expect(panel()).toEqual([{ kind: 'panel', result: 'wrong' }]);
    r.ui.panelWon();
    r.tick();
    expect(panel()).toEqual([{ kind: 'panel', result: 'wrong' }, { kind: 'panel', result: 'win' }]);
    // The door is down at once, for the ending to open on; the run plays on to the story's end cue.
    expect(asRun(g).exitProp.door.visible).toBe(false);
    for (let i = 0; i < 30; i++) r.tick(100);
    expect(g.run.status).toBe('playing');
    expect(r.endings).toEqual([]);
  });

  test("from a right code at the live panel to the run's end, no Husk catches the player: the won run is never lost to a reload", () => {
    /** The final run's night at the live panel, its rules held. */
    const atPanel = () => {
      const s = ruler();
      const r = rig(), g = r.game;
      r.tick(0);
      g.clock.jumpTo(night(41, 60));
      s.rules.now = { exitLive: true, holdNight: true, gatesHeld: true, noisy: true, sleep: false };
      settle(r);
      return { r, g };
    };
    // A wrong code wins nothing: a Husk on the player still catches them.
    const wrong = atPanel();
    wrong.r.ui.panelWrong();
    vi.spyOn(wrong.g.night, 'step').mockReturnValueOnce('caught');
    wrong.r.tick();
    expect(wrong.r.ui.blackout.active).toBe(true);
    wrong.g.stop(); // its frames off the shared queue
    // The right one: in the step the beats hear it (the Husks still step in it) and every step after, no catch.
    const { r, g } = atPanel();
    r.ui.panelWon();
    const step = vi.spyOn(g.night, 'step').mockReturnValue('caught');
    for (let i = 0; i < 5; i++) r.tick();
    expect(step).toHaveBeenCalledTimes(5);
    expect(r.ui.blackout.active).toBe(false);
    expect([g.run.status, r.deaths]).toEqual(['playing', []]);
  });

  test("an old final run's dusk save (nothing writes one since stage 6) still wakes at its dusk and spot (P4-PF7)", () => {
    const r = rig(), g = r.game;
    r.tick(0);
    const spot = placeSpot('campfire', 0);
    const last: SaveData = { ...g.lastSave, cycle: 41, resume: 'dusk', pos: { x: spot.x, z: spot.z, yaw: spot.yaw } };
    g.stop();
    const c = rig({ save: last, kv: r.kv });
    expect(c.game.clock.timePoint()).toEqual({ day: 41, phase: 'dusk', t: 0 });
    expect(c.game.player.x).toBeCloseTo(spot.x, 6);
    expect(c.game.player.z).toBeCloseTo(spot.z, 6);
    expect(c.game.player.yaw).toBe(spot.yaw);
    c.tick(0);
    c.tick();
    expect(c.game.clock.timePoint()).toMatchObject({ day: 41, phase: 'dusk' });
  });

  test("the world beyond the door is seen through it from the frame the story shows it to the run's end: the door's light plane and the wall behind it make way (Task 18)", () => {
    const s = ruler();
    const r = rig(), g = r.game;
    r.tick(0);
    const exit = asRun(g).exitProp;
    exit.setOpen(1);
    settle(r);
    const daylight = exit.getObjectByName('exitDaylight')!;
    const shown = () => [daylight.visible, g.maze.exitDoorway.visible];
    expect(shown()).toEqual([true, false]);
    // Only the slope shown ('on', as the story's own latch reads it) opens the way.
    s.props.now = [{ id: 'beyond', state: 'off', x: 0, z: 0, yaw: 0 }];
    settle(r);
    expect(shown()).toEqual([true, false]);
    s.props.now = [{ id: 'beyond', state: 'on', x: 0, z: 0, yaw: 0 }];
    settle(r);
    expect(shown()).toEqual([false, true]); // the outer wall behind the door opens on the doorway
    expect(exit.getObjectByName('exitFlood')!.visible).toBe(true);
    // The ending over, its props cleared: the slope stays for the run that ends there (the story's latch), and so does the way to it.
    s.props.now = [];
    settle(r);
    expect(shown()).toEqual([false, true]);
  });

  test("a movie that bypasses the code panel opens the full exit, even over Write Yourself's smaller pink door", () => {
    const s = ruler();
    const r = rig(), g = r.game;
    r.tick(0);
    g.story.lift.door = true;
    settle(r);
    const exit = asRun(g).exitProp;
    const frame = () => g.view.scene.getObjectByName('worldDoorFrames');
    expect(exit.door.visible).toBe(true);
    expect(frame()).toBeDefined();
    s.props.now = [{ id: 'beyond', state: 'on', x: 0, z: 0, yaw: 0 }];
    settle(r);
    expect(exit.door.visible).toBe(false);
    expect(g.maze.exitDoorway.visible).toBe(true);
    expect(frame()).toBeUndefined();
    const { mesh, index } = g.maze.exitWall;
    const wall = new THREE.Matrix4();
    mesh.getMatrixAt(index, wall);
    expect(wall.determinant()).toBe(0); // no old wall restored behind the doorway
    expect(g.story.lift.door).toBe(true); // only the drawing changed
  });

  test("from the frame the slope beyond the door shows, the run is drawn in a morning's light though the clock holds the night (Task 36)", () => {
    const s = ruler();
    const r = rig(), g = r.game;
    r.tick(0);
    s.rules.now = { holdNight: true };
    settle(r);
    g.clock.jumpTo(night(41, CONFIG.FINAL.holdAt));
    settle(r);
    const fog = g.view.scene.fog as unknown as { far: number };
    const morning = skyAt({ day: 41, phase: 'day', t: 0 });
    expect(fog.far).toBe(CONFIG.FOG_NIGHT);
    s.props.now = [{ id: 'beyond', state: 'on', x: 0, z: 0, yaw: 0 }];
    settle(r);
    expect(g.clock.timePoint()).toEqual(night(41, CONFIG.FINAL.holdAt)); // the run's own clock still holds the night
    expect([fog.far, g.view.lights.sun.intensity, g.view.lights.hemi.intensity]).toEqual([morning.fogFar, morning.sunIntensity, morning.ambient]);
    // The ending over, its props cleared: the light stays with the slope, to the run's end.
    s.props.now = [];
    settle(r);
    expect(fog.far).toBe(morning.fogFar);
  });

  test("the ending's scene: the fog's switch is set from beyondShown as the light is, before the dust and the draw; on from the first frame in the ending's light (stage 3 Task 15)", () => {
    const s = ruler();
    const r = rig(), g = r.game;
    r.tick(0);
    s.rules.now = { holdNight: true };
    settle(r);
    g.clock.jumpTo(night(41, CONFIG.FINAL.holdAt));
    settle(r);
    const fog = g.view.scene.fog as unknown as { far: number };
    const held = skyAt(night(41, CONFIG.FINAL.holdAt)), morning = skyAt({ day: 41, phase: 'day', t: 0 });
    expect(held.fogFar).not.toBe(morning.fogFar); // the two lights tell apart by the fog's far
    // Each frame as the game makes it, in order: the switch, the wall dust's fog, then the draw, in the light it is drawn
    // in, with the slope shown or not.
    const made: string[][] = [[]];
    const note = (line: string): void => void made[made.length - 1].push(line);
    vi.spyOn(WallDust.prototype, 'update').mockImplementation((_dt, _moving, fogColor) => note(`dust ${fogColor.toString(16)}`));
    // The scene's overlay (DOM) aside; its props go through as the game sends them: the slope shown in its draw.
    vi.spyOn(g as unknown as { showScene(f: unknown): void }, 'showScene').mockImplementation(() => {});
    Object.assign(g.view, {
      placeCamera() {},
      dimLights() {},
      keepSkyFog(on: boolean) {
        note(`sky fog ${on}`);
      },
      draw() {
        const slope = (g as unknown as { beyondShown: boolean }).beyondShown;
        note(`draw ${fog.far === morning.fogFar ? 'ending' : 'night'}${slope ? ', slope' : ''}`);
        made.push([]);
      },
    });
    // The ending's site as the final beat gives it (exitSites): the exit door, and the grass beyond it.
    const { cell, side } = g.world.exit, [ux, uz] = SIDE_UNIT[side], c = cellCenter(cell), half = CONFIG.CELL / 2;
    const exit = { x: c.x + ux * half, z: c.z + uz * half, yaw: 0 }, beyond = { x: exit.x + ux * 20, z: exit.z + uz * 20, yaw: 0 };
    g.cutscene.play({ id: 'ending', site: { exit, beyond, crowd: [] } }); // the slope shows at the scene's 0.2 s, under its white flash
    for (let i = 0; i < 40; i++) r.tick();
    made.pop();
    expect(g.cutscene.filming()).toBe(true);
    const heldDust = `dust ${held.fogColor.toString(16)}`, before = ['sky fog false', heldDust, 'draw night'];
    const first = made.findIndex((f) => f[f.length - 1].endsWith(', slope'));
    expect(first).toBeGreaterThan(0); // part way into the scene
    expect(made.slice(0, first)).toEqual(made.slice(0, first).map(() => before));
    // The slope shows in the scene's draw (its props), after the frame's light is picked: that frame is the held night's,
    // its switch off with it, and the night's placed fog is the Sky's at the exit (scene.test.ts), so it has the Sky's fog.
    expect(made[first]).toEqual(['sky fog false', heldDust, 'draw night, slope']);
    // From the next, the ending's light, and the switch on with it, before the dust reads the fog and before the draw.
    const after = ['sky fog true', `dust ${morning.fogColor.toString(16)}`, 'draw ending, slope'];
    expect(made.length - first).toBeGreaterThan(10);
    expect(made.slice(first + 1)).toEqual(made.slice(first + 1).map(() => after));
  });

  test('the held night is no clock jump, at any speed: the column walks on at Alt+3 (Task 35)', () => {
    const s = ruler();
    const r = rig(), g = r.game;
    const steps: StepFrame[] = [];
    g.systems.push({ step: (f) => void steps.push(f), dispose: () => {} });
    r.tick(0);
    s.rules.now = { holdNight: true };
    settle(r);
    g.clock.jumpTo(night(41, CONFIG.FINAL.holdAt - 0.5));
    r.tick(); // the jump itself
    steps.length = 0;
    for (let i = 0; i < 5; i++) r.tick(100); // up to the hold, and held
    expect(g.clock.t).toBeCloseTo(CONFIG.FINAL.holdAt, 9);
    g.timeScale = 60;
    for (let i = 0; i < 10; i++) r.tick(100);
    expect(g.clock.t).toBeCloseTo(CONFIG.FINAL.holdAt, 9);
    expect(steps.length).toBeGreaterThan(10);
    expect(steps.filter((f) => f.jumped)).toEqual([]);
    // A real jump is still one.
    g.clock.jumpTo(night(42, 10));
    r.tick();
    expect(steps.at(-1)!.jumped).toBe(true);
  });
});

describe("the base's wind and fire", () => {
  test('move on the view\'s real seconds: in play, in a scene and in a talk, and hold only while the view is held', () => {
    // BaseProps.update is the one writer of WIND.uTime (the grass, the trees, the flames, sparks and smoke, the maze's
    // tufts and mist) and the campfire's flicker: frozen in a scene, the council's fire would hang mid-spark.
    const r = rig(), g = r.game;
    r.tick(0);
    r.tick();
    const update = vi.spyOn((g as unknown as { base: { update(seconds: number): void } }).base, 'update');
    const moved = (pause: string | null): number => {
      r.control.pause = pause;
      const before = update.mock.calls.at(-1)?.[0] ?? 0;
      r.tick(50);
      return Math.round((update.mock.calls.at(-1)![0] - before) * 1000) / 1000;
    };
    moved(null);
    expect(moved(null)).toBe(0.05); // in play
    expect(moved('scene')).toBe(0.05); // a scene moves
    expect(moved('talk')).toBe(0.05); // time stands still in a talk, but the yard around it does not
    for (const held of ['focus', 'menu', 'locking']) expect(moved(held), held).toBe(0); // the view holds still
    expect(moved(null)).toBe(0.05);
  });
});

describe("jtidy fix round 2: a graphics change in play that no compile follows warms what it lets the shadow pass draw (the real scene kit, Game, and the session's GraphicsController)", () => {
  const desk = { touch: false, shortSide: 1080 };
  /** An idle slice (idleSlice: Node has no requestIdleCallback). */
  const slice = (): Promise<void> => new Promise((go) => setTimeout(go, 0));
  /** The three people the player faces in realRun, 5 to 7 m off: within draw.shadow, and the nearest. */
  const NEAR = ['kit', 'rook', 'pell'] as const;

  /**
   * A New Game on the real scene kit (createScene on tests/render's stand-in renderer; `float`: its half-float targets),
   * with the session's own GraphicsController, chosen as `legacy` (Auto guessing `auto`), attached to the run's view as
   * main.ts attaches it. The people's kit is in at the build, or comes when `kit` settles. The player stands by the
   * base's west fields facing Kit, Rook and Pell (NEAR). `frame(ms)` plays one frame ms after the last (60 fps), then
   * an idle slice, and notes how many people it showed, those casting in it, and which of those no shadow warm draw
   * had drawn by its start: a frame that draws one of them builds the body depth there.
   */
  async function realRun(legacy: 'auto' | 'low' | 'high', auto: Preset, opts: { float?: boolean; kit?: Promise<CharacterKit> } = {}) {
    vi.stubGlobal('window', { devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720, addEventListener() {}, removeEventListener() {} });
    const fake = fakeRenderer({ float: opts.float ?? true });
    const renderer = Object.assign(fake.renderer, { capabilities: { getMaxAnisotropy: () => 1 } });
    Object.assign(renderer.domElement, { ownerDocument: {} });
    const kv = memoryKv();
    const graphics = new GraphicsController(kv, loadGraphics(kv, desk, legacy, auto), desk, () => auto, () => {});
    const unsetChosen = setChosenSource(() => graphics.chosen()); // as main.ts sets it
    const realShadow = ShadowWarm.prototype.warm;
    /** Every mesh a shadow warm draw has drawn as new (cast and unculled for it: ShadowWarm unculls only the new). */
    const warmed = new Set<THREE.Object3D>();
    const shadow = vi.spyOn(ShadowWarm.prototype, 'warm').mockImplementation(function (this: ShadowWarm, ...a) {
      const [r] = a, render = r.render;
      r.render = function (this: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera) {
        scene.traverse((o) => void ((o as THREE.Mesh).isMesh && o.castShadow && !o.frustumCulled && warmed.add(o)));
        return render.call(this, scene, camera);
      };
      try {
        return realShadow.apply(this, a);
      } finally {
        r.render = render;
      }
    });
    const main = vi.spyOn(MainWarm.prototype, 'warm');
    const afterChange = vi.spyOn(Finish.prototype, 'warmAfterChange');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fakes.kits.real = true;
    const r = rig({ renderer, graphics, characters: opts.kit ?? Promise.resolve(peopleKit()) });
    onTestFinished(() => {
      r.game.dispose();
      graphics.attach(null);
      unsetChosen();
      for (const spy of [shadow, main, afterChange, warn]) spy.mockRestore();
      vi.stubGlobal('window', undefined);
    });
    graphics.attach(r.game.view);
    // Day 1's morning, when Kit, Rook and Pell stand by the west fields (a New Game starts in the afternoon).
    r.game.clock.jumpTo({ day: 1, phase: 'day', t: 0 });
    Object.assign(r.game.player, { x: 16.5, z: 30, yaw: 0 });
    await slice(); // the kit in at the build (unless it comes later), and the build's warms at the end of its task
    const people = r.game.view.scene.getObjectByName('people') as PeopleView;
    const body = (id: string): THREE.Object3D | undefined => people.figure(id as (typeof CAST)[number]['id'])?.mesh;
    const frames: { shown: number; casting: string[]; unwarmed: string[] }[] = [];
    const frame = async (ms = 1000 / 60): Promise<void> => {
      const before = new Set(warmed);
      r.tick(ms);
      const casting = CAST.map((d) => d.id).filter((id) => body(id)?.castShadow === true);
      const shown = CAST.filter((d) => people.figure(d.id)?.root.visible === true).length;
      frames.push({ shown, casting, unwarmed: casting.filter((id) => !before.has(body(id)!)) });
      await slice();
    };
    /** The people's "not warmed in time" warnings (render/people's deadline) given so far. */
    const late = (): number => warn.mock.calls.filter((c) => String(c[0]).includes('was not warmed')).length;
    return { r, graphics, fake, warmed, body, frames, frame, shadow, main, afterChange, late, compiles: () => fake.compileAsyncs.length };
  }

  /** After a switch up at frame `from` of `run`: each of NEAR first casts in a frame after the warm drew it, never before. */
  function castAfterTheirWarm(run: Awaited<ReturnType<typeof realRun>>, from: number): void {
    expect(run.frames.flatMap((f) => f.unwarmed)).toEqual([]); // no frame drew a body the warm had not
    for (const id of NEAR) {
      expect(run.warmed.has(run.body(id)!), id).toBe(true);
      const first = run.frames.slice(from).findIndex((f) => f.casting.includes(id));
      expect(first, id).toBeGreaterThan(0); // not in the switch's own frame
      expect(first, id).toBeLessThan(DEPTH_WAIT_S * 60); // and well before the deadline would have let them
    }
    expect(run.late()).toBe(0); // so the deadline's warning never came
  }

  test('(h) Medium to High in the menu, in play with three people near: nothing compiles, the warm in play reaches their body depths, no frame draws one before it, and they cast after it', async () => {
    const run = await realRun('auto', 'medium');
    for (let i = 0; i < 10; i++) await run.frame();
    expect(run.graphics.effective().shadows).toBe('medium');
    expect(run.frames.flatMap((f) => f.casting)).toEqual([]); // on Medium nobody casts
    expect(NEAR.map((id) => run.warmed.has(run.body(id)!))).toEqual([false, false, false]); // nor is warmed (item 9)
    const compiles = run.compiles(), from = run.frames.length;
    run.graphics.choose('high'); // in play, with no compile after it: the shadows stay on, the route the passes
    for (let i = 0; i < 90; i++) await run.frame(); // 1.5 s
    expect(run.compiles()).toBe(compiles);
    castAfterTheirWarm(run, from);
  });

  test('(i) a same-tier change in play (Texture quality, on High): the warm runs no step and makes nothing', async () => {
    const run = await realRun('high', 'high');
    for (let i = 0; i < 5; i++) await run.frame();
    expect(run.frames.at(-1)!.casting).toEqual(expect.arrayContaining([...NEAR])); // warmed at the build: cast from the start
    const shadows = run.shadow.mock.calls.length, mains = run.main.mock.calls.length, compiles = run.compiles();
    const asked = run.afterChange.mock.calls.length;
    run.graphics.set('textures', 'low');
    expect(run.afterChange.mock.results.slice(asked)).toEqual([{ type: 'return', value: undefined }]); // asked, and no kind new
    for (let i = 0; i < 10; i++) await run.frame();
    expect([run.shadow.mock.calls.length - shadows, run.main.mock.calls.length - mains, run.compiles() - compiles]).toEqual([0, 0, 0]);
    expect(run.frames.flatMap((f) => f.unwarmed)).toEqual([]);
  });

  test("(k) keep-smooth's undo back up: on High a slow device steps Soft corner shadows (kept) then Shadows down to Medium, the people's kit lands during that step (its warm passes over their bodies), and the step, useless, is undone: nothing compiles, the warm reaches the bodies, and they cast after it", async () => {
    let land!: (kit: CharacterKit) => void;
    const run = await realRun('high', 'high', { kit: new Promise((go) => (land = go)) });
    /** A slow device whose frame rate rises with the scale squared, and 12% with Soft corner shadows off; not with the shadows. */
    const fps = (): number => (6 / run.graphics.scale ** 2) * (run.graphics.effective().ao ? 1 : 1.12);
    let landedAt = -1, droppedAt = -1, compiles = 0;
    /** Seconds of play the people counted (Game's clampDt of each frame's), from frame `i` on. */
    const seconds: number[] = [];
    const bodiesWarmed = (): number => CAST.filter((d) => run.body(d.id) && run.warmed.has(run.body(d.id)!)).length;
    for (let i = 0; i < 1500 && (droppedAt < 0 || i < droppedAt + 60); i++) {
      const ms = 1000 / fps(), warmedBefore = bodiesWarmed();
      await run.frame(ms); // its idle slice after it: a step of a warm under way
      seconds.push(Math.min(ms / 1000, 0.1));
      const shadows = run.graphics.effective().shadows;
      if (landedAt < 0 && shadows === 'medium') {
        landedAt = i;
        land(peopleKit()); // the slow device's kit, landing in play during the step down
      }
      if (landedAt >= 0 && droppedAt < 0 && shadows === 'high') {
        droppedAt = i + 1; // KeepSmooth's undo, applied in this frame: the next is the first back on High
        compiles = run.compiles();
        expect(warmedBefore).toBe(0); // the kit's warm on Medium drew no body
      }
    }
    expect(run.graphics.effective().ao).toBe(false); // the first step, kept
    expect([landedAt > 0, droppedAt > landedAt]).toEqual([true, true]);
    expect(run.frames.slice(landedAt, droppedAt).some((f) => f.shown > 0)).toBe(true); // their hold over, drawn on Medium
    expect(run.frames.slice(0, droppedAt).flatMap((f) => f.casting)).toEqual([]); // and casting nothing
    expect(run.compiles()).toBe(compiles); // nothing compiled after the undo
    expect(run.frames.flatMap((f) => f.unwarmed)).toEqual([]);
    const first = run.frames.slice(droppedAt).findIndex((f) => f.casting.length > 0);
    expect(first).toBeGreaterThan(0);
    const waited = seconds.slice(droppedAt, droppedAt + first + 1).reduce((a, b) => a + b, 0);
    expect(waited).toBeLessThan(DEPTH_WAIT_S); // cast after their warm, before the deadline
    expect(run.late()).toBe(0);
  }, 30_000);

  test("(l) a change of scale alone (keep-smooth's dynamic resolution, on High, a slow device): applied to the view, it asks for no warm: no traversal for new kinds, no step", async () => {
    const run = await realRun('high', 'high');
    for (let i = 0; i < 5; i++) await run.frame();
    const kinds = [vi.spyOn(ShadowWarm.prototype, 'kinds'), vi.spyOn(MainWarm.prototype, 'kinds')];
    const apply = vi.spyOn(run.r.game.view, 'applyGraphics');
    onTestFinished(() => {
      for (const spy of [...kinds, apply]) spy.mockRestore();
    });
    const shadows = run.shadow.mock.calls.length, mains = run.main.mock.calls.length, asked = run.afterChange.mock.calls.length;
    const scales: number[] = [];
    for (let i = 0; i < 400 && scales.length < 2; i++) {
      const before = run.graphics.scale;
      await run.frame(1000 / (20 / run.graphics.scale ** 2)); // slow at full scale, faster as the scale comes down
      if (run.graphics.scale !== before) scales.push(run.graphics.scale);
    }
    expect(scales).toEqual([0.9, 0.8]); // two steps of the scale
    expect(apply.mock.calls.map((c) => c[1])).toEqual(scales); // each applied to the view, and nothing else was
    expect(apply.mock.calls.every((c) => c[0] === run.graphics.effective() && c[2] === run.graphics.chosen())).toBe(true);
    expect(run.afterChange.mock.calls.length - asked).toBe(0); // no warm asked
    expect(kinds.map((k) => k.mock.calls.length)).toEqual([0, 0]); // so no traversal for new kinds
    expect([run.shadow.mock.calls.length - shadows, run.main.mock.calls.length - mains]).toEqual([0, 0]); // and no step
  });

  test('(j) Low to High on a device without half-float targets (every preset drawn direct): nothing compiles either, and the warm reaches them a body depth at a frame\'s start', async () => {
    const run = await realRun('low', 'low', { float: false });
    for (let i = 0; i < 10; i++) await run.frame();
    expect(run.frames.flatMap((f) => f.casting)).toEqual([]);
    const compiles = run.compiles(), from = run.frames.length;
    run.graphics.choose('high');
    for (let i = 0; i < 90; i++) await run.frame();
    expect(run.compiles()).toBe(compiles);
    castAfterTheirWarm(run, from);
  });
});

describe('the music (Task 10): the run drives the session\'s director', () => {
  /** The session's director as a run sees it: the frames it heard (copies: Game refreshes one frame in place) and its stops. */
  function director() {
    return {
      frames: [] as MusicFrame[],
      stops: 0,
      update(f: MusicFrame): void {
        this.frames.push({ ...f, tp: { ...f.tp } });
      },
      stop(): void {
        this.stops++;
      },
    };
  }
  /** The sound with an audio clock that reads `at.now`; every other call does nothing. */
  const clocked = (at: { now: number }) => new Proxy({}, { get: (_, k) => (k === 'now' ? () => at.now : () => {}) });

  test("each frame of play: the audio clock, the time, and the place by the cell stood in, the Yard by day as the base and zone 2 as the maze's zone 2", () => {
    const d = director(), at = { now: 12.5 };
    const r = rig({ music: d, audio: clocked(at) }), g = r.game;
    r.tick(0);
    r.tick();
    expect(isYard(worldToCell(g.player.x, g.player.z))).toBe(true); // a New Game wakes in the Yard, by day
    expect(d.frames.at(-1)).toEqual({ now: 12.5, tp: g.clock.timePoint(), place: 'base', zone: -1, talking: false, cutscene: false });
    expect(d.frames).toHaveLength(2); // one a frame
    // Out in zone 2, by day.
    const cell = SECTOR_OF_CELL.findIndex((zone, c) => zone === 2 && !isYard(c));
    Object.assign(g.player, cellCenter(cell));
    at.now = 13;
    r.tick();
    expect(worldToCell(g.player.x, g.player.z)).toBe(cell);
    expect(g.clock.timePoint().phase).toBe('day');
    expect(d.frames.at(-1)).toMatchObject({ now: 13, place: 'maze', zone: 2, talking: false, cutscene: false });
  });

  test('a talk open and a scene playing reach the director, which ducks the music under them', () => {
    const d = director(), r = rig({ music: d }), g = r.game;
    r.tick(0);
    r.tick();
    const pose = g.peopleSystem.sim.poses.find((p) => p.id !== 'sol' && p.activity !== 'hurt')!;
    g.peopleSystem.use({ kind: 'talk', npc: pose.id }, { tp: g.clock.timePoint() } as StepFrame);
    expect(g.peopleSystem.talkingTo).toBe(pose.id);
    r.tick();
    expect(d.frames.at(-1)).toMatchObject({ talking: true, cutscene: false });
    g.peopleSystem.endTalk();
    vi.spyOn(g.cutscene, 'playingId', 'get').mockReturnValue('found');
    r.tick();
    expect(d.frames.at(-1)).toMatchObject({ talking: false, cutscene: true });
  });

  test("a run put away stops the director (a death's or an ending's reload, a quit, a load from the title: the end screen is gone, beta stage 01)", () => {
    const d2 = director(), r2 = rig({ music: d2 });
    r2.tick(0);
    r2.tick();
    r2.game.dispose();
    expect(d2.stops).toBe(1);
  });

  test(`the base pieces' loading is armed ${MUSIC_ARM_AFTER} s after the run's first frame drawn, asked each frame until the session says it has (the sound's graph built: ruling R24), then never again`, () => {
    const answers = [false, false, true];
    const arm = vi.fn(() => answers.shift() ?? true);
    const r = rig({ armMusic: arm });
    r.control.due = () => false; // no frame drawn yet: the clock waits for the first
    r.tick(0);
    r.tick(1000);
    r.tick(MUSIC_ARM_AFTER * 1000);
    expect(arm).not.toHaveBeenCalled();
    r.control.due = () => true;
    r.tick(); // the first frame drawn
    r.tick(MUSIC_ARM_AFTER * 1000 - 50);
    expect(arm).not.toHaveBeenCalled();
    r.tick(50); // MUSIC_ARM_AFTER s after it
    expect(arm).toHaveBeenCalledTimes(1);
    r.tick();
    r.tick();
    expect(arm).toHaveBeenCalledTimes(3); // the graph built on the third ask
    for (let i = 0; i < 5; i++) r.tick();
    expect(arm).toHaveBeenCalledTimes(3);
  });

  test("a loader held at the run's start (main.ts startRun: ruling R33) fetches nothing through the build and first frames; the run's own ask lifts the hold", () => {
    const fetchBytes = vi.fn(() => new Promise<ArrayBuffer>(() => {}));
    const loader = new PieceLoader(['a.m4a'], () => new Promise<AudioBuffer>(() => {}), fetchBytes);
    loader.arm(); // the title armed it
    loader.hold(); // the run's start
    const r = rig({ armMusic: () => armWhenReady(loader, { ready: true, state: 'running' }) });
    loader.want(0); // the director asks for a piece from the run's first frame
    r.tick(0); // the first frame drawn
    r.tick(1000);
    r.tick(MUSIC_ARM_AFTER * 1000 - 1050);
    expect(fetchBytes).not.toHaveBeenCalled();
    r.tick(50);
    expect(fetchBytes).toHaveBeenCalledTimes(1);
  });

  test('the debug B key jumps to the runners back, where the speed-up begins: today\'s, else the next day\'s through its dawn', () => {
    vi.stubGlobal('location', { search: '?debug=1' });
    try {
      const r = rig(), g = r.game;
      r.tick(0);
      r.tick();
      const press = (): void => fakes.Overlay.last.keys.get('B')!();
      press();
      expect(g.clock.timePoint()).toEqual({ day: 1, phase: 'day', t: CONFIG.RUNNERS.back });
      r.tick();
      press(); // already past it: the next day's, and the dawn it crosses saves as a dawn does
      expect(g.clock.timePoint()).toEqual({ day: 2, phase: 'day', t: CONFIG.RUNNERS.back });
      expect(g.lastSave.cycle).toBe(1);
      g.clock.jumpTo({ day: 2, phase: 'dusk', t: 10 });
      press();
      expect(g.clock.timePoint()).toEqual({ day: 3, phase: 'day', t: CONFIG.RUNNERS.back });
      expect(g.lastSave.cycle).toBe(2);
    } finally {
      vi.stubGlobal('location', { search: '' });
    }
  });
});

describe('the duty board, in the mission board\'s place (stage 2, Task 9; Review Focus 5; beta stage 04)', () => {
  /** The duty board read (DutySystem.use, as E on it does): the mission board opens. */
  const readDutyBoard = (r: ReturnType<typeof rig>): void =>
    void r.game.duties.use({ kind: 'board' }, { tp: r.game.clock.timePoint() } as StepFrame);

  test('the duty board opens it over a held run with the mouse freed; Close, E and Esc each put it away and ask for the lock', () => {
    const r = rig(), g = r.game, board = r.ui.missionBoard;
    r.tick(0);
    r.tick();
    const menuOpen = (): boolean => r.control.host.hooks.menuOpen();
    expect(menuOpen()).toBe(false);
    const frees = r.control.frees, toasts = r.ui.toasts.length;
    readDutyBoard(r);
    const tp = g.clock.timePoint();
    expect(board.isOpen).toBe(true);
    expect(board.view?.today).toMatch(/^Today: \w+ with \w+\.$/); // what the duty board says, as its Today line
    expect(board.view?.tonight).toBe(boardLines(g.runnerSystem.knowledge(tp).board, tp, g.world).slice(0, 2).join(' '));
    expect(board.heading).toBe(boardHeading(tp));
    expect(r.ui.toasts).toHaveLength(toasts); // nothing toasted
    expect(menuOpen()).toBe(true); // the run is held under it, as under a menu
    expect(r.control.frees).toBe(frees + 1); // and the mouse freed for its buttons
    // Its Close button: put away, and the lock asked for in that click.
    let locks = r.control.locks;
    board.clickClose();
    expect([board.isOpen, menuOpen(), r.control.locks]).toEqual([false, false, ++locks]);
    // E, then Esc, heard while the board holds the run: each puts it away, asks for the lock, and goes no further.
    for (const key of [{ interact: true }, { pause: true }] as const) {
      readDutyBoard(r);
      expect(board.isOpen).toBe(true);
      r.control.pause = 'menu';
      r.input.next = key;
      r.tick();
      expect([board.isOpen, menuOpen(), r.control.locks], JSON.stringify(key)).toEqual([false, false, ++locks]);
      r.control.pause = null;
      r.tick();
      expect(board.isOpen).toBe(false); // the E that closed it never read the board again
    }
  });

  test('the Missions tab\'s pin goes to the story block, and is in the next dawn\'s save (the board pins no more: beta stage 04)', () => {
    const r = rig(), g = r.game;
    for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('whisper') + 1)) setFlag(g.people, mission(id), 1);
    g.clock.jumpTo({ day: 3, phase: 'day', t: 30 }); // ready (the morning after the whisper) and code both open
    r.tick(0);
    r.tick();
    r.ui.journal.onPin('ready');
    expect(g.story.pin).toBe('ready');
    r.ui.journal.onPin('code');
    r.tick();
    expect((r.ui.storyView as { board: { pinned: string } }).board.pinned).toBe('code');
    g.clock.jumpTo(night(3, CONFIG.NIGHT - 0.05));
    r.tick();
    r.tick(100); // into the dawn of cycle 3, and its save
    expect(g.lastSave.cycle).toBe(3);
    expect(g.lastSave.story?.pin).toBe('code');
  });

  test('the duty board: its four tags on the day\'s board, a message left on it, and a cut on day 6 printed at 21:00', () => {
    const r = rig(), g = r.game, board = r.ui.missionBoard;
    g.clock.jumpTo({ day: 6, phase: 'day', t: 30 });
    r.tick(0);
    r.tick();
    readDutyBoard(r);
    expect(board.view?.tabs.map((t) => t.label)).toEqual(['Today', 'Patch notes', 'Roster', 'Message']);
    expect(board.view?.todo.cards[0]).toMatchObject({ day: 6, head: 'TODO · day 6' });
    expect(board.view?.roster.canCut).toBe(true);
    board.onMessage('walls');
    expect(board.view?.message.canLeave).toBe(false); // redrawn: one a day
    board.onDont();
    expect(g.betaLog.dev.log.some((e) => e.kind === 'refuse_cut')).toBe(true);
    const card = board.view!.roster.cards.find((c) => c.cuttable)!; // the nights before may have cut some already
    board.onCut(card.id!);
    expect(board.view?.roster.cards[card.slot]).toMatchObject({ kind: 'empty', stamp: 'CUT · day 6' });
    board.clickClose();
    r.tick();
    expect(g.betaLog.dev.log.filter((e) => e.kind === 'todo').map((e) => e.subject)).toContain('todo.6.a');
    g.clock.jumpTo(night(6, CONFIG.WAVE_TIMES[0] + 0.5)); // past 21:00: the build prints the board's cut
    r.tick();
    const note = g.betaLog.dev.notes.find((n) => n.day === 6 && n.build === 1);
    expect(note?.lines.map((l) => l.text)).toContain(`REMOVED  ${card.name}. (cut from the roster)`);
    // The cut walks that night as a Husk (stage 06's NPC_11+, from the cut's `dropped.` flag).
    g.clock.jumpTo(night(6, CONFIG.NIGHTS.riseAt + 1));
    r.tick();
    const k = g.story.husks.extra.indexOf(card.id!);
    expect(k).toBeGreaterThanOrEqual(0);
    expect(g.night.husks.map((h) => h.id)).toContain(HUSK_COUNT + k);
    // TODO 6 done: the dev's todo_none skips day 6 (betaLog zeroTodoDays reads the same entries).
    expect(zeroTodoDays(g.betaLog.dev, 7)).not.toContain(6);
  });

  test("the cast's wiring to the dev's voice: tonight's cut and the warning at dusk, and the unnamed named \"Unnamed\"", () => {
    const r = rig(), g = r.game;
    g.clock.jumpTo({ day: 3, phase: 'day', t: 30 });
    r.tick(0);
    r.tick();
    const dusk = g.voice.duskExtra!(3); // nobody talked to on days 2 and 3: someone is cut tonight, someone else warned
    expect(dusk.sunset3).toBe(false);
    expect(dusk.cut).toBe(g.cast.duskExtra(3).cut);
    expect(typeof dusk.cut).toBe('string');
    expect(typeof dusk.cutWarn).toBe('string');
    expect(g.voice.nameOf!('unnamed')).toBe('Unnamed'); // the unnamed's talks are logged under "unnamed"
  });
});

describe('stage 4, Task 8: the twenty Husks, the glow and your own Husk in the run', () => {
  test('the glow layer is in the scene from the build, hidden, and at the first compile (Review Focus 2)', () => {
    const r = rig();
    const layer = r.game.view.scene.getObjectByName(GLOW_NAME);
    expect(layer).toBeDefined();
    const mesh = layer!.children[0] as THREE.InstancedMesh;
    expect(mesh.visible).toBe(false);
    expect(mesh.count).toBe(0);
    expect(r.renderer.compiledWith[0].glow).toBe(true);
  });

  test("a new game's night 3 has the ten Husks, NPC_01 to NPC_10 (beta §7.6), and the one P5 cut at its build", () => {
    const r = rig(), g = r.game;
    r.tick(0);
    g.clock.jumpTo(night(3, CONFIG.NIGHTS.riseAt + 1));
    r.tick();
    // Nobody was talked to on days 2 and 3, so the 21:00 build cut someone (beta stage 04): they walk as NPC_11.
    const cut = g.people.story.flags;
    expect(g.story.husks.extra).toHaveLength(1);
    expect(cut[`dropped.${g.story.husks.extra[0]}`]).toBe(3);
    expect(g.night.husks.map((h) => h.id)).toEqual([...Array(10).keys(), HUSK_COUNT]);
  });

  /** A run whose next night step is a catch by `catcher`, the player sprinting or not then. */
  const caughtBy = (catcher: number, noisy: boolean, before: Partial<Record<HuskOwner, number>> = {}) => {
    const r = rig({ book: seen('double') }), g = r.game;
    r.tick(0);
    r.tick();
    Object.assign(g.story.husks.catches, before);
    vi.spyOn(g.night, 'step').mockImplementationOnce(() => {
      g.night.catcher = catcher;
      g.player.noisy = noisy;
      return 'caught';
    });
    const caught = g.run.caught, day = hudDay(g.clock.timePoint());
    r.tick();
    return { r, g, caught, day };
  };

  for (const [what, catcher, noisy, before] of [
    ['your own Husk, let come at a walk,', OWN_HUSK, false, {}],
    ["Ivo's Husk's third catch, even at a sprint,", 0, true, { ivo: 2 }],
  ] as const) {
    test(`${what} is Stand-In: its name on the black, the book once, no catch counted, Remy's name learned (beta stage 06)`, () => {
      const { r, g, caught, day } = caughtBy(catcher, noisy, before);
      expect(r.ui.blackout.active).toBe(true);
      expect(r.ui.blackout.caption).toBe(endingTitle('double'));
      r.ui.blackout.finish();
      expect(r.endings).toEqual([{ id: 'double', day }]);
      expect(g.run.caught).toBe(caught);
      expect(g.husks.learned).toContain('remy');
    });
  }

  for (const [what, catcher, noisy, before] of [
    ['your own Husk at a sprint', OWN_HUSK, true, {}],
    ["Ivo's Husk's second catch", 0, false, { ivo: 1 }],
    ['a Husk no one owns (debug H)', 20, false, {}],
  ] as const) {
    test(`${what} is a plain catch: no ending, the rollback's caption, one catch counted, and the Husk's own tally`, () => {
      const { r, g, caught } = caughtBy(catcher, noisy, before);
      expect(r.ui.blackout.caption).toBe(DEATH_CAPTION);
      r.ui.blackout.finish();
      expect(r.endings).toEqual([]);
      expect(g.run.caught).toBe(caught + 1);
      const owner = g.husks.ownerOf(catcher);
      if (owner) expect(g.husks.catchesBy(owner)).toBe(((before as Partial<Record<HuskOwner, number>>)[owner] ?? 0) + 1);
      else expect(g.story.husks.catches).toEqual({});
    });
  }
});

describe('stage 8, Task 7: breakables join the run', () => {
  test('game.breaks is one of the run systems', () => {
    const g = rig().game;
    expect(g.systems).toContain(g.breaks);
  });

  test("the last compile's scene holds the pieces' layer, the chips and the fire", () => {
    const r = rig();
    expect(r.renderer.compiledWith.at(-1)!.breaks).toBe(true);
  });

  test("dispose takes 'breakables' out of the scene", () => {
    const g = rig().game;
    const scene = g.view.scene;
    expect(scene.getObjectByName('breakables')).toBeDefined();
    g.dispose();
    expect(scene.getObjectByName('breakables')).toBeUndefined();
  });

  test('a burn through game.breaks spends one of the brand\'s swings', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    g.story.items.swings = 2;
    const f = { dt: 0, tp: g.clock.timePoint(), jumped: false, input: {}, player: g.player, target: null } as unknown as StepFrame;
    expect(g.breaks.use({ kind: 'break', id: 'pen.gate', act: 'burn', prompt: 'Set the pen gate alight', verb: 'Burn' }, f)).toBe(true);
    expect(g.story.items.swings).toBe(1);
  });

  test('a house door, open as you come to it: E breaks it only while you crouch, and the dev logs it', () => {
    const r = rig(), g = r.game, hut = breakable('door.hut3');
    r.tick(0);
    g.clock.jumpTo({ day: 2, phase: 'day', t: 150 });
    vi.spyOn(g.peopleSystem, 'anchors').mockReturnValue([]); // whoever passes by is offered first
    Object.assign(g.player, { x: hut.spot.x, z: hut.spot.z, yaw: hut.spot.yaw });
    const press = (): void => {
      r.input.next = { interact: true };
      r.tick();
      for (let k = 0; k < 4; k++) r.tick(100);
    };
    const logged = () => g.betaLog.dev.log.filter((e) => e.kind === 'breakdoor').map((e) => [e.subject, e.place]);
    for (let k = 0; k < 10; k++) r.tick(100);
    expect(g.houses.doorOpen(hut.prop)).toBe(true);
    expect(r.ui.use).toBeNull();
    for (let i = 0; i < 10; i++) press();
    expect(logged()).toEqual([]);
    r.input.next = { crouch: true };
    r.tick();
    r.tick();
    expect(g.player.crouched).toBe(true);
    expect(r.ui.use).toMatchObject({ kind: 'break', id: 'door.hut3', act: 'strike', prompt: `Break ${hut.name}` });
    for (let i = 0; i < 8; i++) press();
    expect(logged()).toEqual([[hut.owners[0], 'door.hut3']]);
  });

  test("the axe gate is stage 5's: Bram once his memory mission is done, and only Bram and Cass hold axes", () => {
    const g = rig().game;
    expect(g.breaks.host.remembers('bram')).toBe(false);
    g.people.story.flags['m.membram'] = 1;
    expect(g.breaks.host.remembers('bram')).toBe(true);
    expect(g.breaks.host.remembers('cass')).toBe(false);
    g.people.story.flags['m.memivo'] = 1;
    expect(g.breaks.host.remembers('ivo')).toBe(false);
  });
});

describe('stage 6, Task 9: the root walls, the box and the stand join the run', () => {
  /** A run whose one beat sends the cues a test pushes, on its next step. */
  const cueRig = () => {
    const cues: StoryCue[] = [];
    fakes.story.make = () => [{ id: 'cues', step: (_c, _i, out) => void out.push(...cues.splice(0)) } satisfies Beat];
    const r = rig();
    r.tick(0);
    r.tick();
    return { r, g: r.game, cues };
  };

  test("the break host holds the four root walls, the right one first", () => {
    const roots = rig().game.breaks.host.roots ?? [];
    expect(roots).toHaveLength(4);
    expect(roots[0].id).toBe('root.0');
    expect(roots.map((b) => b.kind)).toEqual(['root', 'root', 'root', 'root']);
  });

  test("an ignite cue sets a root wall alight: it is burnt once BURN_SECONDS have passed", () => {
    const { r, g, cues } = cueRig();
    cues.push({ kind: 'ignite', id: 'root.1' });
    r.tick(100);
    expect(hasFlag(g.people, burntFlag('root.1'))).toBe(false); // alight, not yet burnt
    for (let i = 0; i < Math.ceil((BURN_SECONDS + 0.1) * 10); i++) r.tick(100);
    expect(hasFlag(g.people, burntFlag('root.1'))).toBe(true);
    expect(hasFlag(g.people, burntFlag('root.0'))).toBe(false);
  });

  test("a husks cue clears the night's Husks and stands the twenty; huskDown sinks one", () => {
    const { r, g, cues } = cueRig();
    g.clock.jumpTo(night(3, CONFIG.NIGHTS.riseAt + 1));
    r.tick();
    expect(g.night.husks.length).toBeGreaterThan(0);
    cues.push({ kind: 'husks', stand: Array.from({ length: 20 }, (_, id) => ({ id, x: id, z: 0, yaw: 0 })) });
    r.tick();
    expect(g.night.husks).toEqual([]);
    expect(g.night.standingCount).toBe(20);
    cues.push({ kind: 'huskDown', id: 4 });
    r.tick();
    expect(g.night.standingCount).toBe(19);
  });

  test("a freed cue tells the session whose Husk was shot at the exit, and the journal is handed the book as it then stands (SP-3)", () => {
    const { r, cues } = cueRig();
    const books = r.ui.journal.books.length;
    cues.push({ kind: 'freed', who: 'cass' }, { kind: 'freed', who: 'you' });
    r.tick();
    expect(r.freed).toEqual(['cass', 'you']);
    expect(r.ui.journal.books).toHaveLength(books + 2);
    expect(r.ui.journal.books.at(-1)).toBe(r.book);
    // Once a cue: nothing more is told on the frames after.
    r.tick();
    expect(r.freed).toEqual(['cass', 'you']);
  });

  // RN-6: the glow draws the night's Husks, and the exit's twenty are stood, not the night's: a glow at the stand said
  // "The roots are glowing." and droned while the twenty in front of you stayed dark. So none starts while any stands.
  const GLOW_SEED = 5; // the rig's
  /** The first day whose night has a glow, and a moment of that night with it at full level. */
  const glowDay = Array.from({ length: 80 }, (_, i) => i + 1).find((d) => glowStart(GLOW_SEED, d) !== null)!;
  const inGlow = night(glowDay, glowStart(GLOW_SEED, glowDay)! + GLOW.fadeIn + 1);
  /** An audio engine that keeps each frame's word to the glow's drone: its level, and whether it is hushed. */
  const listen = () => {
    const drone: [level: number, hushed: boolean][] = [];
    const audio = new Proxy({}, { get: (_t, key) => (key === 'glow' ? (level: number, hushed: boolean) => void drone.push([level, hushed]) : () => {}) });
    return { drone, audio };
  };
  const glowOf = (r: ReturnType<typeof rig>) => (r.ui as unknown as { glow: { level: number } | null }).glow;

  // The stand's last lines and the wait before the ending are the stand too: with every Husk down nothing stands, and
  // a glow that came on then said "The roots are glowing." over the last line, seconds before the ending.

  // GM-6, the rest of it: the rise was held only while a figure stood. With the door opened before the rise and the last
  // stood Husk shot down, the night rose in the seconds the stand's last lines and the wait before the ending take, and
  // a fresh Husk could reach you there: a won exit turned into a catch. No night rises from the stand's start on.

  // NF-3 at the stand, both halves together: the cut that ends a person takes the line being said off the strip (Game's
  // `cut`), and the exit's beat counts that line as over, so what waited behind it is said then and stands.

  test('a cut cue fades to black with no caption (a person shot is never shown falling)', () => {
    const { r, cues } = cueRig();
    cues.push({ kind: 'cut' });
    r.tick();
    expect(r.ui.blackout.active).toBe(true);
    expect(r.ui.blackout.caption).toBeNull();
  });

  test("a cut cue takes down the line that was being said, so nobody's words outlive the cut that ends them; a line said after the cut, in the same batch, stands (NF-3)", () => {
    const { r, g, cues } = cueRig();
    // The strip is the scene overlay's (DOM): what Game hands it, kept.
    type Line = { who: string | null; text: string } | null;
    const own = g as unknown as { showScene(f: { live: Line }): void; hideScene(): void };
    let live: Line = null;
    vi.spyOn(own, 'showScene').mockImplementation((f) => void (live = f.live));
    vi.spyOn(own, 'hideScene').mockImplementation(() => void (live = null));
    const hers = "You'd walk out alone and leave every one of us behind. Not again. Not while I'm standing.";
    cues.push({ kind: 'say', who: 'mara', text: hers });
    r.tick(100);
    r.tick(100);
    expect(live).toEqual({ who: 'Mara', text: hers }); // some six seconds to read, and a tenth of one gone
    cues.push({ kind: 'cut' });
    r.tick(100);
    expect(r.ui.blackout.active).toBe(true);
    r.tick(100);
    expect(live).toBeNull();
    r.ui.blackout.finish();
    r.tick(100);
    expect(live).toBeNull(); // and it does not come back as the black lifts
    // In one batch the cues go in order: what was said before the cut goes with it, what is said after it stands.
    cues.push({ kind: 'say', who: 'mara', text: hers }, { kind: 'cut' }, { kind: 'say', who: 'rook', text: 'Twenty.' });
    r.tick(100);
    r.tick(100);
    expect(live).toEqual({ who: 'Rook', text: 'Twenty.' });
  });

  /** A run whose one beat holds the gun up (StoryRules.armed, and the HUD's gun) while `state.armed`. */
  const armedRig = () => {
    const state = { armed: true, gun: { bullets: 20, targets: [] as ShotTarget[] } };
    fakes.story.make = () => [{
      id: 'gun', step() {},
      rules: (): Partial<StoryRules> => (state.armed ? { pace: 0, sprint: false, armed: true } : {}),
      hud: () => (state.armed ? { gun: state.gun } : {}),
    } satisfies Beat];
    const r = rig();
    r.tick(0);
    r.tick();
    return { r, g: r.game, state };
  };

  test('armed: only the look turns; a fire press is one shot along the look, the muzzle kicks up, and the HUD names the Husk', () => {
    const { r, g, state } = armedRig();
    expect(g.storySystem.rules().armed).toBe(true);
    const { x, z } = g.player;
    r.input.next = { forward: 1, strafe: 1, sprint: true };
    r.tick();
    expect([g.player.x, g.player.z]).toEqual([x, z]);
    const yaw = g.player.yaw;
    r.input.next = { lookDX: 100 };
    r.tick();
    expect(g.player.yaw).toBeCloseTo(yaw + 100 * LOOK_RATE * SETTINGS.sensitivity);
    // Cass's Husk 6 m straight ahead along the look.
    const p = g.player;
    state.gun.targets.push({ kind: 'husk', id: huskOf('cass'), x: p.x + Math.sin(p.yaw) * 6, z: p.z - Math.cos(p.yaw) * 6, size: 1 });
    const fire = vi.spyOn(g.storySystem, 'fire');
    const pitch = p.pitch;
    r.input.next = { fire: true };
    r.tick();
    expect(fire).toHaveBeenCalledTimes(1);
    expect(fire).toHaveBeenCalledWith(p.yaw, pitch);
    expect(p.pitch).toBeCloseTo(pitch + GUN_RECOIL);
    expect(r.ui.gun.view).toEqual({ bullets: 20, label: "Cass's Husk", hint: FIRE_HINT });
    r.tick();
    expect(fire).toHaveBeenCalledTimes(1); // one press, one shot
    state.armed = false;
    r.tick();
    r.tick();
    expect(r.ui.gun.view).toBeNull();
    r.input.next = { forward: 1 };
    r.tick();
    expect([p.x, p.z]).not.toEqual([x, z]); // walking again
  });

  test("armed, the touch controls show the 'aim' set (RunControl's host)", () => {
    const { r, state } = armedRig();
    const host = r.control.host as unknown as { armed(): boolean };
    expect(host.armed()).toBe(true);
    expect(controlsShown(true, null, false, host.armed())).toBe('aim');
    state.armed = false;
    r.tick();
    expect(host.armed()).toBe(false);
    expect(controlsShown(true, null, false, host.armed())).toBe('all');
  });

});

describe('stage 9, Task 7: the truck joins the run', () => {
  const DRIVE: Interaction = { kind: 'truck', act: 'drive', prompt: 'Drive the truck', verb: 'Drive' };
  const OUT: Interaction = { kind: 'truck', act: 'out', prompt: 'Get out', verb: 'Get out' };
  const truckUse = (r: ReturnType<typeof rig>): boolean => (r.ui.use as Interaction | null)?.kind === 'truck';

  /**
   * A run in play, on day 3 at 100 s of the day, whose player has learned to drive (m.drivelesson): `placeCamera` spies
   * on the view's camera for a scene or the chase, and `sit` takes the driver's seat with her at `pose` (her bay by
   * default), as a Use at her cab does.
   */
  const driver = (r = rig()) => {
    const g = r.game;
    r.tick(0);
    g.clock.jumpTo({ day: 3, phase: 'day', t: 100 });
    r.tick();
    g.people.story.flags['m.drivelesson'] = 1;
    const placeCamera = vi.fn();
    Object.assign(g.view, { placeCamera, dimLights() {} });
    const frame = (): StepFrame => ({ dt: 0, tp: g.clock.timePoint(), jumped: false, input: {}, player: g.player, target: null }) as unknown as StepFrame;
    const sit = (pose: TruckPose = TRUCK_HOME): void => {
      expect(g.truck.use(DRIVE, frame())).toBe(true);
      Object.assign(g.truck.pose, pose);
      Object.assign(g.player, seatOf(g.truck.pose, 'driver'), { yaw: pose.yaw });
    };
    /** `n` frames of play with the stick held forward. */
    const forward = (n: number, each: () => void = () => {}): void => {
      for (let i = 0; i < n; i++) {
        r.input.next = { forward: 1 };
        r.tick();
        each();
      }
    };
    return { r, g, placeCamera, frame, sit, forward };
  };

  test('game.truck is the last of the run systems, after the breaks', () => {
    const g = rig().game;
    expect(g.systems.at(-1)).toBe(g.truck);
    expect(g.systems.indexOf(g.truck)).toBeGreaterThan(g.systems.indexOf(g.breaks));
  });

  test("the last compile's scene holds the truck, her body and her posts, the posts hidden; she stands in her bay", () => {
    const r = rig();
    expect(r.renderer.compiledWith.at(-1)!.truck).toBe(true);
    expect(r.game.view.scene.getObjectByName('truckPosts')!.visible).toBe(false);
    expect(r.game.truck.pose).toEqual({ ...TRUCK_HOME, speed: 0 });
  });

  test("dispose takes 'truck' out of the scene", () => {
    const g = rig().game;
    const scene = g.view.scene;
    expect(scene.getObjectByName('truck')).toBeDefined();
    g.dispose();
    expect(scene.getObjectByName('truck')).toBeUndefined();
  });

  test("her hooks are the run's own (Review Focus 5): the ram is the breaks', the lure the night's for every Husk in reach, her words the cutscenes' strip", () => {
    const r = rig(), g = r.game;
    r.tick(0);
    const host = g.truck.host;
    const ram = vi.spyOn(g.breaks, 'ram').mockReturnValue(['pen.gate']);
    expect(host.ram(1, 2, 1.6)).toEqual(['pen.gate']);
    expect(ram).toHaveBeenCalledWith(1, 2, 1.6);
    const lure = vi.spyOn(g.night, 'lure').mockImplementation(() => {});
    host.lure(0, 72, 60);
    expect(lure).toHaveBeenCalledWith(0, 72, 60, false);
    const say = vi.spyOn(g.cutscene, 'say').mockImplementation(() => {});
    host.say('lio', 'Hold on.');
    expect(say).toHaveBeenCalledWith('lio', 'Hold on.');
    host.notify('The truck.');
    expect(r.ui.toasts.at(-1)).toBe('The truck.');
    expect(host.touch).toBe(r.ui.touchSource);
    expect(host.crowd).toBe(g.peopleSystem);
    expect(host.people).toBe(g.people);
    expect(host.timePoint()).toEqual(g.clock.timePoint());
  });

  test("her death is a catch (Review Focus 4): the rollback's caption on the black, nothing in the book, one catch counted and the dawn's reload", () => {
    const r = rig(), g = r.game;
    r.tick(0);
    r.tick();
    const caught = g.run.caught;
    g.truck.host.die();
    expect(r.ui.blackout.active).toBe(true);
    expect(r.ui.blackout.caption).toBe(DEATH_CAPTION);
    r.ui.blackout.finish();
    expect(r.endings).toEqual([]);
    expect(g.run.caught).toBe(caught + 1);
    expect(r.deaths).toEqual([g.lastSave]);
  });

  test("by her cab Use offers the drive, and takes the seat; seated, the stick is hers: nobody walks, no footsteps sound and the frame is filmed from behind her; out again, the eye's own view", () => {
    const { r, g, placeCamera, forward } = driver();
    Object.assign(g.player, { x: -34, z: 42.6, yaw: Math.PI / 2 }); // by the driver's door, facing her
    r.tick();
    expect(r.ui.use).toEqual(DRIVE);
    expect(placeCamera).not.toHaveBeenCalled(); // on foot and out of a scene: the eye's own view
    expect(fakes.sound.last?.silentSteps).toBe(false);
    r.input.next = { interact: true };
    r.tick();
    expect(g.truck.seated).toBe(true);
    expect(r.ui.touchSource.driving).toEqual([true]);
    // Seated, nobody crouches or sprints either: the walk's keys are held off the player (the look alone is theirs).
    r.input.next = { crouch: true };
    r.tick();
    r.input.next = { forward: 1, sprint: true };
    r.tick();
    expect([g.player.crouched, g.player.noisy, g.player.stamina]).toEqual([false, false, 1]);
    const drawn = placeCamera.mock.calls.length;
    forward(10);
    const seat = seatOf(g.truck.pose, 'driver');
    expect(g.truck.pose.z).toBeLessThan(TRUCK_HOME.z); // she pulled away
    expect(g.truck.pose.z).toBeGreaterThan(TRUCK_HOME.z - 0.2); // at her own pace: a walk would have gone 0.6 m
    expect([g.player.x, g.player.z]).toEqual([seat.x, seat.z]); // the player rides at the seat
    expect(r.ui.use).toEqual(OUT);
    expect(fakes.sound.last?.silentSteps).toBe(true);
    expect(placeCamera).toHaveBeenCalledTimes(drawn + 10);
    expect(placeCamera).toHaveBeenLastCalledWith(g.truck.camera());
    r.input.next = { interact: true };
    r.tick();
    expect(g.truck.seated).toBe(false);
    expect(r.ui.touchSource.driving).toEqual([true, false]);
    const after = placeCamera.mock.calls.length;
    r.tick();
    expect(placeCamera).toHaveBeenCalledTimes(after);
    expect(fakes.sound.last?.silentSteps).toBe(false);
  });

  test("her job on a wreck day (SP-7; spec 11.2): from the seat, looking at them, Use at the crates loads them and they go from the yard, Use at the store unloads them for one more of each thing and trust with Lio and Rook, and Get out is back", () => {
    const { r, g, sit } = driver();
    const LOAD: Interaction = { kind: 'truck', act: 'load', prompt: "Load the wreck's crates onto the truck", verb: 'Load' };
    const UNLOAD: Interaction = { kind: 'truck', act: 'unload', prompt: 'Unload the crates at the store', verb: 'Unload' };
    g.people.story.flags['met.lio'] = 1;
    /** Whether the board, or the Missions tab's list past it, holds the haul's card. */
    const listed = (): boolean => {
      const b = (r.ui.storyView as { board: { requests: { id: string }[]; more: { id: string }[] } }).board;
      return [...b.requests, ...b.more].some((c) => c.id === HAUL_CARD);
    };
    expect(listed()).toBe(false); // day 3: no wreck
    g.clock.jumpTo({ day: 7, phase: 'day', t: 100 });
    r.tick();
    expect(g.people.story.flags.cage).toBe(7); // the wreck's stores are in: base life brought them
    r.tick();
    expect(listed()).toBe(true);
    const crates = g.view.scene.getObjectByName('cageCrates')!;
    expect(crates.visible).toBe(true);
    // The job's place for the crates is where they are drawn, in the world (the landing's frame is turned to its front).
    crates.updateWorldMatrix(true, false);
    const mid = new THREE.Box3().setFromObject(crates).getCenter(new THREE.Vector3());
    expect(Math.hypot(mid.x - HAUL_CRATES.x, mid.z - HAUL_CRATES.z)).toBeLessThan(1);
    const stores = { ...g.people.stores }, trust = { ...g.people.trust };
    /** She stands at `pose`, you in her seat. */
    const park = (pose: TruckPose): void => {
      Object.assign(g.truck.pose, pose, { speed: 0 });
      Object.assign(g.player, seatOf(g.truck.pose, 'driver'), { yaw: pose.yaw });
      r.tick();
    };
    sit();
    r.tick();
    expect(r.ui.use).toEqual(OUT); // in her bay: nothing to load
    park({ x: HAUL_CRATES.x + 3, z: HAUL_CRATES.z + 8, yaw: 0 });
    expect(r.ui.use).toEqual(LOAD);
    r.input.next = { interact: true };
    r.tick();
    expect(g.truck.seated).toBe(true); // loading is done from the seat
    expect(g.people.story.flags[HAUL_LOADED]).toBe(7);
    expect(r.ui.toasts.at(-1)).toBe("The wreck's crates are on the truck. Take them to the store by the cookhouse.");
    r.tick();
    expect(crates.visible).toBe(false);
    expect(r.ui.use).toEqual(OUT);
    expect(g.people.stores).toEqual(stores);
    park({ x: HAUL_STORE.x + 2, z: HAUL_STORE.z + 8, yaw: 0 });
    expect(r.ui.use).toEqual(UNLOAD);
    r.input.next = { interact: true };
    r.tick();
    expect(g.people.story.flags[HAUL_IN]).toBe(7);
    expect(r.ui.toasts.at(-1)).toBe('The crates are in the store, with one more of each thing than hands could carry. Lio and Rook are glad of it.');
    expect(g.people.stores).toEqual({ ...stores, seeds: stores.seeds + 1, cloth: stores.cloth + 1, herbs: stores.herbs + 1 });
    expect([g.people.trust.lio, g.people.trust.rook]).toEqual([trust.lio + CONFIG.TRUST.storyStep, trust.rook + CONFIG.TRUST.storyStep]);
    r.tick();
    expect(g.truck.seated).toBe(true);
    expect(r.ui.use).toEqual(OUT);
    expect(crates.visible).toBe(false);
    expect(listed()).toBe(false); // the card is gone with the job
  });

  test("nothing to haul while the story holds the gun up or the gates (the stolen-gun flight, the exit night; SP-7): by the crates on a wreck day no Use loads them until the story lets go", () => {
    const state = { armed: false, gates: false };
    fakes.story.make = () => [{
      id: 'held', step() {},
      rules: (): Partial<StoryRules> => (state.armed ? { pace: 0, sprint: false, armed: true } : state.gates ? { holdNight: true, gatesHeld: true, sleep: false } : {}),
      hud: () => (state.armed ? { gun: { bullets: 20, targets: [] as ShotTarget[] } } : {}),
    } satisfies Beat];
    const { r, g } = driver();
    const LOAD: Interaction = { kind: 'truck', act: 'load', prompt: "Load the wreck's crates onto the truck", verb: 'Load' };
    g.clock.jumpTo({ day: 7, phase: 'day', t: 100 });
    r.tick();
    // She stands by the crates; you on foot two metres from them, facing them.
    Object.assign(g.truck.pose, { x: HAUL_CRATES.x + 3, z: HAUL_CRATES.z + 8, yaw: 0, speed: 0 });
    Object.assign(g.player, { x: HAUL_CRATES.x, z: HAUL_CRATES.z + 2, yaw: 0 });
    r.tick();
    expect(r.ui.use).toEqual(LOAD);
    for (const rule of ['armed', 'gates'] as const) {
      state[rule] = true;
      r.tick(); // the story's step takes the rule up
      r.tick();
      r.input.next = { interact: true };
      r.tick();
      expect([rule, truckUse(r), g.people.story.flags[HAUL_LOADED]]).toEqual([rule, false, undefined]);
      state[rule] = false;
      r.tick();
      r.tick();
      expect(r.ui.use).toEqual(LOAD);
    }
  });

  test("the gate trap in the run (spec 11.2; Review Focus 4): she wedges in a gate with you outside, no gate lets you back in, nothing frees her, night kills you (a catch), and the reload from the dawn before has her in her bay and every gate open", () => {
    const { r, g, sit, forward } = driver(rig());
    const dawn = g.lastSave;
    // The jam: driven forward through the north gate, she wedges there with you on the maze side.
    sit({ x: 0, z: -66.2, yaw: 0 });
    g.truck.pose.speed = 7;
    for (let i = 0; i < 60 && g.truck.jammed === null; i++) forward(1);
    expect(g.truck.jammed).toBe('N');
    expect(g.truck.barred).toBe(true);
    expect(g.truck.seated).toBe(false);
    expect(g.truck.pose).toEqual({ ...jamPose('N'), speed: 0 });
    const spot = shutOutSpot('N');
    expect([g.player.x, g.player.z, g.player.yaw]).toEqual([spot.x, spot.z, spot.yaw]);
    expect(r.ui.toasts).toContain(JAMMED('N'));
    // Her own gateway is plugged, and she offers no use from out here.
    forward(90, () => {
      expect(g.player.z).toBeLessThan(-YARD_EDGE);
      expect(truckUse(r)).toBe(false);
    });
    // No way back in: the east gate stands open by day, and a walk through it is refused.
    Object.assign(g.player, { x: YARD_EDGE + 3, z: 0, yaw: -Math.PI / 2 });
    r.tick();
    expect(g.player.x).toBe(YARD_EDGE + 3); // put there, not walked: a jump is no walk
    forward(90, () => expect(g.player.x).toBeGreaterThan(YARD_EDGE));
    expect(g.player.x).toBeLessThan(YARD_EDGE + 0.2); // stopped at the base's edge, not short of it
    expect(r.ui.toasts.filter((t) => t === BARRED)).toHaveLength(1);
    // Nothing frees her from outside.
    expect(g.truck.jammed).toBe('N');
    expect(g.truck.pose).toEqual({ ...jamPose('N'), speed: 0 });
    // As the gates close she is dragged in from inside; the bar holds.
    Object.assign(g.player, { x: YARD_EDGE + 6, z: 0 });
    g.clock.jumpTo({ day: 3, phase: 'dusk', t: 46 });
    r.tick();
    expect(g.truck.pose).toEqual({ ...TRUCK_HOME, speed: 0 });
    expect(g.truck.jammed).toBeNull();
    expect(g.truck.barred).toBe(true);
    expect(r.ui.toasts).toContain(CLOSING_OUT);
    // Night outside: nothing before 20 s of it, then the death's fade, once.
    g.clock.jumpTo(night(3, 19));
    r.tick();
    expect(r.ui.blackout.active).toBe(false);
    g.clock.jumpTo(night(3, 20));
    const caught = g.run.caught;
    r.tick();
    expect(r.ui.blackout.active).toBe(true);
    expect(r.ui.blackout.caption).toBe(DEATH_CAPTION);
    r.ui.blackout.finish();
    expect(r.endings).toEqual([]);
    expect(g.run.caught).toBe(caught + 1);
    // The way out is the reload: the dawn's save holds nothing of the jam or the bar.
    // The dawn before, with the dev's memory as it stood at the reload (beta stage 02): the trap's catch is in its log.
    expect(r.deaths).toEqual([{ ...dawn, dev: r.deaths[0].dev }]);
    expect(r.deaths[0].dev!.log.at(-1)).toMatchObject({ kind: 'caught', subject: 'other' });
    expect(JSON.stringify(dawn)).not.toMatch(/barred|jammed/);
    g.stop();
    const again = rig({ save: dawn, kv: r.kv }), g2 = again.game;
    expect(g2.truck.barred).toBe(false);
    expect(g2.truck.jammed).toBeNull();
    expect(g2.truck.pose).toEqual({ ...TRUCK_HOME, speed: 0 });
    again.tick(0);
    again.tick();
    Object.assign(g2.player, { x: YARD_EDGE + 3, z: 0, yaw: -Math.PI / 2 });
    for (let i = 0; i < 90; i++) {
      again.input.next = { forward: 1 };
      again.tick();
    }
    expect(g2.player.x).toBeLessThan(YARD_EDGE - 1); // walked in at the east gate
  });

  test('a dawn lifts the bar and has her back in her bay (Decision 25), and its save holds nothing of either', () => {
    const { r, g } = driver();
    Object.assign(g.truck.pose, jamPose('E'));
    g.truck.jammed = 'E';
    g.truck.barred = true;
    g.clock.jumpTo(night(3, 30));
    Object.assign(g.player, { x: 0, z: 0 }); // inside, as a scene's place would have you: nothing kills you there
    r.tick();
    expect(r.ui.blackout.active).toBe(false);
    expect(g.truck.barred).toBe(true);
    (g as unknown as { flow(e: FlowEvent): void }).flow({ kind: 'sleep', night: 3 });
    expect(g.truck.barred).toBe(false);
    expect(g.truck.jammed).toBeNull();
    expect(g.truck.pose).toEqual({ ...TRUCK_HOME, speed: 0 });
    expect(g.lastSave.cycle).toBe(3);
    expect(JSON.stringify(g.lastSave)).not.toMatch(/barred|jammed/);
  });

  test("the gun wins over the seat: once the story holds the gun up (stage 6's armed) the drive ends where it is, and the truck offers no use until the gun is down", () => {
    const state = { armed: false };
    fakes.story.make = () => [{
      id: 'gun', step() {},
      rules: (): Partial<StoryRules> => (state.armed ? { pace: 0, sprint: false, armed: true } : {}),
      hud: () => (state.armed ? { gun: { bullets: 20, targets: [] as ShotTarget[] } } : {}),
    } satisfies Beat];
    const { r, g, placeCamera, sit, forward } = driver();
    sit();
    forward(5);
    expect(g.truck.seated).toBe(true);
    state.armed = true;
    r.tick(); // the story's step takes the rule up
    const drawn = placeCamera.mock.calls.length;
    r.input.next = { fire: true, forward: 1 };
    const fire = vi.spyOn(g.storySystem, 'fire');
    r.tick(); // the first armed step: the drive ends before the gun's step
    expect(g.storySystem.rules().armed).toBe(true);
    expect(g.truck.seated).toBe(false);
    expect(g.truck.pose.speed).toBe(0);
    expect(r.ui.touchSource.driving).toEqual([true, false]);
    expect(fire).toHaveBeenCalledTimes(1); // the seat no longer holds the gun's hand
    expect(placeCamera).toHaveBeenCalledTimes(drawn); // the eye's own view again
    expect(r.ui.gun.view).not.toBeNull();
    // Stood down by her cab, in reach of it and facing it: no truck use while the gun is up.
    g.player.yaw = Math.PI / 2;
    for (let i = 0; i < 5; i++) {
      r.input.next = { interact: true };
      r.tick();
      expect(truckUse(r)).toBe(false);
      expect(g.truck.seated).toBe(false);
    }
    state.armed = false;
    r.tick();
    r.tick();
    expect(r.ui.use).toEqual(DRIVE); // the gun down: her cab offers the drive again
  });
});

describe("stage 7, Task 7: the box's keypad and the last bullet join the run", () => {
  const partsOf = (g: Game): StoryParts => (g.storySystem as unknown as { p: StoryParts }).p;
  const holding = (g: Game): boolean => g.systems.some((s) => s.holding?.() ?? false);
  /** An audio that keeps the story's sounds it was asked for, in order, and does nothing else. */
  const listening = () => {
    const heard: string[] = [];
    const audio = new Proxy({}, { get: (_t, key) => (key === 'story' ? (id: string) => void heard.push(id) : () => {}) });
    return { heard, audio };
  };
  /** A music director that counts its frames and its stops. */
  const counting = () => ({
    updates: 0, stops: 0,
    update(): void {
      this.updates++;
    },
    stop(): void {
      this.stops++;
    },
  });

  /** A run whose one beat asks for the keypad on its first step, and keeps every code it hears. */
  const padRig = () => {
    const keyed: (string | null)[] = [];
    let asked = false;
    fakes.story.make = () => [{
      id: 'asker',
      step(_c, inputs, out) {
        if (!asked) out.push({ kind: 'keypad' });
        asked = true;
        for (const i of inputs) if (i.kind === 'keyed') keyed.push(i.code);
      },
    } satisfies Beat];
    const r = rig();
    const release = vi.spyOn(r.input, 'releaseAll'), touch = vi.spyOn(r.ui.touchSource, 'release');
    r.tick(0);
    return { r, g: r.game, keyed, release, touch, pad: fakes.Pad.last! };
  };

  test('the keypad frees the mouse and lets go of every key and touch as it opens, holds time while it is up, and takes them back as it closes; its code reaches the beats', () => {
    const { r, g, keyed, release, touch, pad } = padRig();
    expect(pad.isOpen).toBe(true);
    expect(release).toHaveBeenCalledOnce();
    expect(touch).toHaveBeenCalledOnce();
    expect(r.control.frees).toBe(1);
    expect(r.control.locks).toBe(0);
    expect(holding(g)).toBe(true); // time stands still while it is open, as under the name entry
    pad.key('SLICO');
    expect(release).toHaveBeenCalledTimes(2);
    expect(touch).toHaveBeenCalledTimes(2);
    expect(r.control.locks).toBe(1);
    expect(holding(g)).toBe(false);
    expect(keyed).toEqual([]); // the beats hear it on their next step
    r.tick();
    expect(keyed).toEqual(['SLICO']);
  });

  test('the keypad left with Escape, a press the browser may refuse the lock on: the pad holds nothing more, the run waits on the lost lock, and its click takes the lock back', () => {
    const { r, g, keyed, pad } = padRig();
    r.control.pause = 'talk'; // as RunControl has it while the pad holds time
    r.tick();
    pad.key(null); // Escape, or Step away
    expect(r.control.locks).toBe(1); // asked for in that press, as any close asks
    // Refused, nothing of the pad stands in a click's way: it holds no time, so the pause is the lost lock's ('focus', the
    // pause menu's "Click to resume") and no talk's, and a click on the canvas takes the lock (canvasClickLocks).
    const host = r.control.host as unknown as { holding(): boolean };
    expect(host.holding()).toBe(false);
    expect(canvasClickLocks(false, host.holding())).toBe(true);
    r.control.pause = 'focus';
    for (let i = 0; i < 5; i++) r.tick();
    expect(keyed).toEqual([]); // held: the beats wait with the run
    expect(r.control.locks).toBe(1); // and the run asks for nothing on its own, with no press to ask in
    g.requestLock(); // the click: the pause menu's Resume (main.ts), as after any lost lock
    expect(r.control.locks).toBe(2);
    r.control.pause = null; // granted
    r.tick();
    expect(keyed).toEqual([null]); // play goes on, and the beats hear the pad was left
    expect(holding(g)).toBe(false);
  });

  test("the story's parts hold the keypad (the last bullet went with ending 6, beta stage 01); dispose frees the pad once it was built, and builds none to free", () => {
    const first = rig().game;
    expect(partsOf(first).keypad?.isOpen).toBe(false);
    expect('lastBullet' in partsOf(first)).toBe(false);
    first.dispose();
    expect(fakes.Pad.last).toBeNull(); // never opened: never built
    const { g, pad } = padRig();
    expect(partsOf(g).keypad?.isOpen).toBe(true);
    g.dispose();
    expect(pad.disposed).toBe(1);
  });

});

describe("stage 10, Task 9: every ending's movie plays the first time, before its black (the placeholder card scenes, beta stage 01)", () => {
  type Run = { reachEnding(id: BookId, site?: SceneSite): void; onCaught(): void };
  const asRun = (g: Game): Run => g as unknown as Run;
  const HOLE: SceneSite = { site: { x: 40, z: 80, yaw: 1 }, burrow: burrowStart() };

  /** A run in play whose one beat sends the cues a test pushes. */
  const cueRig = (over: Parameters<typeof rig>[0] = {}) => {
    const cues: StoryCue[] = [];
    fakes.story.make = () => [{ id: 'cues', step: (_c, _i, out) => void out.push(...cues.splice(0)) } satisfies Beat];
    const r = rig(over), g = r.game;
    r.tick(0);
    r.tick();
    return { r, g, b: r.ui.blackout, cues };
  };
  /**
   * The same, with the scenes asked for kept and none of them played: the test ends a movie by hand, as the cutscene
   * player does when one is over (onDone).
   */
  const movieRig = (over: Parameters<typeof rig>[0] = {}) => {
    const c = cueRig(over);
    const play = vi.spyOn(c.g.cutscene, 'play').mockImplementation(() => {});
    const start = vi.spyOn(c.b, 'start');
    return { ...c, play, start };
  };

  for (const skipped of [false, true]) {
    test(`an ending, the first time (Review Focus 1), its scene ${skipped ? 'skipped' : 'watched'}: in the book at once, the scene at the beat's site, then a cut to the black on its name, and under it the reload, as ever`, () => {
      const { r, g, b, cues, play, start } = movieRig();
      const day = hudDay(g.clock.timePoint()), caught = g.run.caught;
      cues.push({ kind: 'ending', id: 'write', site: HOLE });
      r.tick();
      expect(play.mock.calls).toEqual([[{ id: 'end.write', site: expect.objectContaining(HOLE) }, true]]); // ahead of any scene waiting; the run's anchors under it (beta stage 11)
      expect(g.storySystem.movies.pending).toBe('write');
      expect(b.active).toBe(false);
      expect(start).not.toHaveBeenCalled();
      expect([r.endings, r.deaths]).toEqual([[{ id: 'write', day }], []]); // in the book as it is reached; the reload waits on its scene
      g.cutscene.onDone!('end.write', skipped, []);
      expect(g.storySystem.movies.pending).toBeNull();
      expect(start.mock.calls).toEqual([[0, expect.any(Function), endingTitle('write'), { cut: true }]]);
      expect(b.active).toBe(true);
      expect(r.deaths).toEqual([]);
      b.finish();
      expect(r.endings).toEqual([{ id: 'write', day }]);
      expect(r.deathEndings).toEqual([{ id: 'write', first: true }]);
      expect([r.deaths, r.restarts.map((x) => x.after)]).toEqual([[], ['reinstall']]); // Write Yourself reinstalls
      expect(g.run.caught).toBe(caught); // no catch counted
    });
  }

  test("an ending again, in the book: no scene, and today's fade on its name", () => {
    const { r, g, b, cues, play, start } = movieRig({ book: seen('write'), first: false });
    const day = hudDay(g.clock.timePoint());
    cues.push({ kind: 'ending', id: 'write', site: HOLE });
    r.tick();
    expect(play).not.toHaveBeenCalled();
    expect(g.storySystem.movies.pending).toBeNull();
    expect(start.mock.calls).toEqual([[1.5, expect.any(Function), endingTitle('write')]]); // CAUGHT_FADE_OUT, and no options
    expect([b.active, b.opts]).toEqual([true, {}]);
    b.finish();
    expect(r.endings).toEqual([{ id: 'write', day }]);
    expect(r.deathEndings).toEqual([{ id: 'write', first: false }]);
    expect(r.restarts).toHaveLength(1);
  });

  /** A night with its Husks out: `catchBy` makes the next night step a catch by one of them. `husk` is one that is not your own. */
  const caughtRig = (over: Parameters<typeof rig>[0] = {}) => {
    const c = movieRig(over), { r, g } = c;
    g.clock.jumpTo(night(3, CONFIG.NIGHTS.riseAt + 1));
    r.tick();
    const husk = g.night.husks.find((h) => h.id !== OWN_HUSK)!;
    const noteCaught = vi.spyOn(g.night, 'noteCaught');
    const catchBy = (id: number, noisy = false): void => {
      vi.spyOn(g.night, 'step').mockImplementationOnce(() => {
        g.night.catcher = id;
        g.player.noisy = noisy;
        return 'caught';
      });
    };
    return { ...c, husk, noteCaught, catchBy };
  };

  test("a catch (beta spec §7.1): no ending and no scene, the catch noted once, the rollback's caption on the fade, one catch counted and the reload", () => {
    const { r, g, b, play, start, husk, noteCaught, catchBy } = caughtRig();
    const caught = g.run.caught;
    catchBy(husk.id);
    r.tick();
    expect(play).not.toHaveBeenCalled();
    expect(noteCaught).toHaveBeenCalledOnce();
    expect(start.mock.calls).toEqual([[1.5, expect.any(Function), DEATH_CAPTION]]);
    b.finish();
    expect(r.endings).toEqual([]);
    expect(g.run.caught).toBe(caught + 1);
    expect(r.deaths).toEqual([g.lastSave]);
    expect(r.deathEndings).toEqual([null]);
  });

  test("a catch on the chase's night goes back to that evening, with the day's work done, again and again; the next night's to its morning", () => {
    const evening = (r: ReturnType<typeof rig>, tip: string): void => {
      const g = r.game;
      expect([r.ui.blackout.active, r.ui.blackout.caption]).toEqual([true, tip]);
      r.ui.blackout.finish();
      const back = r.deaths.at(-1)!;
      expect(back).toMatchObject({ cycle: 2, resume: 'dusk', pos: { ...ROOM_WAKE } });
      expect(back.people.story.flags['test.chore']).toBe(1); // what the day did
      expect(back.people.story.flags['test.night']).toBeUndefined(); // and nothing of the night
      expect(g.lastSave.cycle === 1 || g.lastSave.resume === 'dusk').toBe(true); // the morning's save, or the evening it began from
    };
    const caught = (r: ReturnType<typeof rig>): void => {
      vi.spyOn(r.game.night, 'step').mockReturnValueOnce('caught');
      r.tick();
    };
    const r = rig({ save: { ...startSave(5), cycle: 1 } }), g = r.game;
    r.tick(0);
    setFlag(g.people, 'test.chore', 1);
    g.clock.jumpTo({ day: 2, phase: 'day', t: CONFIG.DAY - 0.05 });
    for (let i = 0; i < 40 && g.clock.timePoint().phase === 'day'; i++) r.tick();
    expect(g.clock.timePoint()).toMatchObject({ day: 2, phase: 'dusk' });
    setFlag(g.people, 'test.night', 1);
    g.clock.jumpTo(night(2, CONFIG.NIGHTS.riseAt + 1));
    r.tick();
    caught(r);
    evening(r, CHASE_TIPS[0]);
    g.stop();
    // The run it starts wakes at that dusk under the tip, and a second catch goes to the same evening.
    const again = rig({ save: rollbackSave(r.deaths.at(-1)!, r.lives.at(-1)!, null), kv: r.kv, reload: { marks: [], saveWarned: false, deathRefused: false, ending: null } });
    expect(again.game.clock.timePoint()).toEqual({ day: 2, phase: 'dusk', t: 0 });
    expect([again.game.night.catches, firstStare(1) > firstStare(0)]).toEqual([1, true]); // the next Husk stares longer
    expect(again.ui.blackout.caption).toBe(CHASE_TIPS[0]);
    again.ui.blackout.finish();
    again.game.clock.jumpTo(night(2, CONFIG.NIGHTS.riseAt + 1));
    again.tick();
    caught(again);
    evening(again, CHASE_TIPS[1]); // a tip is given once
    again.game.stop();
    // Night 3 is no chase: the morning's save, and the plain caption; with the first name known, that evening again.
    const later = caughtRig();
    later.catchBy(later.husk.id);
    later.r.tick();
    expect(later.b.caption).toBe(DEATH_CAPTION);
    later.b.finish();
    expect(later.r.deaths.at(-1)!.resume).toBeUndefined();
  });

  test('a catch on a night the first name can be called goes back to that evening too, and says the names are kept', () => {
    const r = rig({ save: { ...startSave(5), cycle: 2 } }), g = r.game;
    r.tick(0);
    setFlag(g.people, learnedFlag(firstLost(createWorld(5)).owner), 3);
    g.clock.jumpTo({ day: 3, phase: 'day', t: CONFIG.DAY - 0.05 });
    for (let i = 0; i < 40 && g.clock.timePoint().phase === 'day'; i++) r.tick();
    g.clock.jumpTo(night(3, CONFIG.NIGHTS.riseAt + 1));
    r.tick();
    vi.spyOn(g.night, 'step').mockReturnValueOnce('caught');
    r.tick();
    expect(r.ui.blackout.caption).toBe(NAMES_KEPT);
    r.ui.blackout.finish();
    expect(r.deaths.at(-1)).toMatchObject({ cycle: 3, resume: 'dusk' });
    g.stop();
    const again = rig({ save: rollbackSave(r.deaths.at(-1)!, r.lives.at(-1)!, null), kv: r.kv, reload: { marks: [], saveWarned: false, deathRefused: false, ending: null } });
    expect(again.game.clock.timePoint()).toEqual({ day: 3, phase: 'dusk', t: 0 });
    expect(again.ui.blackout.caption).toBe(NAMES_KEPT);
    again.game.stop();
  });

  test("a catch by no Husk (the truck's gate trap): no scene, the rollback's fade", () => {
    const { g, b, play } = movieRig();
    Object.assign(g.player, { x: 3, z: -90, yaw: 0.5 });
    g.truck.host.die();
    expect(play).not.toHaveBeenCalled();
    expect([b.active, b.caption]).toEqual([true, DEATH_CAPTION]);
  });

  test("your own Husk's touch, the first time: Stand-In's scene at it, then its name on the cut, and no catch counted", () => {
    const { r, g, b, play, start, catchBy } = caughtRig();
    const own = g.night.husks.find((h) => h.id === OWN_HUSK)!;
    const site = catchSite(g.player, { x: own.x, z: own.z });
    expect([site.site!.x, site.site!.z]).toEqual([own.x, own.z]);
    const caught = g.run.caught, day = hudDay(g.clock.timePoint());
    catchBy(OWN_HUSK);
    r.tick();
    expect(play.mock.calls).toEqual([[{ id: 'end.double', site: expect.objectContaining(site) }, true]]); // the run's anchors under it (beta stage 11)
    g.cutscene.onDone!('end.double', false, []);
    expect(start.mock.calls).toEqual([[0, expect.any(Function), endingTitle('double'), { cut: true }]]);
    b.finish();
    expect(r.endings).toEqual([{ id: 'double', day }]);
    expect(g.run.caught).toBe(caught);
  });

  test('no second ending while a scene is pending: an ending cue and a catch start nothing, and the first ending then goes on', () => {
    const { r, g, b, cues, play, start } = movieRig();
    const noteCaught = vi.spyOn(g.night, 'noteCaught');
    cues.push({ kind: 'ending', id: 'write', site: HOLE });
    r.tick();
    cues.push({ kind: 'ending', id: 'idle' }); // in the book: with nothing pending it would fade at once
    r.tick();
    asRun(g).onCaught();
    vi.spyOn(g.night, 'step').mockReturnValueOnce('caught');
    r.tick();
    expect(play).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
    expect(noteCaught).not.toHaveBeenCalled();
    // Only the first is in the book: the ones refused are not.
    expect([b.active, r.endings.map((e) => e.id), r.deaths, g.run.status, fakes.sound.stops]).toEqual([false, ['write'], [], 'playing', 0]);
    expect(g.storySystem.movies.pending).toBe('write');
    g.cutscene.onDone!('end.write', false, []);
    expect(b.caption).toBe(endingTitle('write'));
    b.finish();
    expect(r.endings.map((e) => e.id)).toEqual(['write']);
  });

  test('a scene never waits on a hiding spot: reached from inside the vines, the player steps out at once; an ending with no scene leaves them be, as ever', () => {
    const first = movieRig(), spot = first.g.world.hideSpots[0];
    first.g.night.hide(spot.id, first.g.player);
    expect(first.g.night.hiddenIn).toBe(spot.id);
    asRun(first.g).reachEnding('scare');
    expect(first.play).toHaveBeenCalledOnce();
    expect(first.g.night.hiddenIn).toBe(-1);
    expect((first.g as unknown as { sceneGate(): SceneGate }).sceneGate().hidden).toBe(false);
    first.g.stop(); // its frames off the shared queue
    const again = movieRig({ book: seen('scare') });
    again.g.night.hide(spot.id, again.g.player);
    asRun(again.g).reachEnding('scare');
    expect(again.play).not.toHaveBeenCalled();
    expect([again.g.night.hiddenIn, again.b.active]).toEqual([spot.id, true]);
  });

  test('the scene itself, played by the run: it goes ahead of a scene that was waiting, films to its end, and its last frame hands to the black with no frame of the world between; nothing else starts under that black', () => {
    const { r, g, b, cues } = cueRig();
    const screen = filmed(r);
    g.cutscene.play({ id: 'nameFlash' }); // asked for first
    cues.push({ kind: 'ending', id: 'write', site: HOLE });
    r.tick();
    expect(g.cutscene.playingId).toBe('end.write');
    expect(r.ui.mapHeld).toBe(true);
    r.control.pause = 'scene';
    for (let i = 0; i < 400 && g.cutscene.filming(); i++) r.tick(100);
    expect(g.cutscene.filming()).toBe(false);
    expect([b.active, b.seconds, b.caption, b.opts]).toEqual([true, 0, endingTitle('write'), { cut: true }]);
    const movie = screen.frames.filter((f) => f.scene === 'end.write');
    expect(movie.length).toBeGreaterThan(sceneFor('end.write').length * 10 - 5); // all of it, at 0.1 s a frame
    expect(movie.at(-1)!.fade).toBeGreaterThan(0.9); // its last frame is all but black, at the end of its own fade,
    expect(screen.frames.slice(screen.frames.indexOf(movie.at(-1)!) + 1).every((f) => f.black)).toBe(true); // and every frame after is under the blackout: a cut
    r.control.pause = null;
    for (let i = 0; i < 3; i++) r.tick();
    expect(g.cutscene.filming()).toBe(false); // the scene that waited does not start under the black
    b.finish();
    expect(r.endings.map((e) => e.id)).toEqual(['write']);
    expect(r.deathEndings).toHaveLength(1);
  });
});

describe("the whole-branch review's fixes to the game loop: no ending is lost, and none spoils the save it goes on from", () => {
  /**
   * The runs built from here on have the real Blackout (GM-12): it refuses a start while one is up, and its fade, work, hold
   * and fade back run on the frames' seconds. `veil` is what it shows: the black's level (0 clear, 1 black) and its caption.
   */
  const realBlack = () => {
    const veil = {
      level: 0, text: null as string | null,
      set(v: number): void {
        this.level = v;
      },
      caption(t: string | null): void {
        this.text = t;
      },
    };
    fakes.black.make = () => new RealBlackout(veil);
    return veil;
  };
  /** Frames of a tenth of a second while the black is up; the seconds it took to lift. */
  const lift = (r: ReturnType<typeof rig>): number => {
    let n = 0;
    for (; n < 300 && r.ui.blackout.active; n++) r.tick(100);
    expect(r.ui.blackout.active).toBe(false);
    return n / 10;
  };
  /**
   * A run in play on the real Blackout whose one beat sends the cues a test pushes, and `atDawn`'s in the batch that
   * hears a dawn. Every ending a test reaches is in the book unless it brings its own, so none plays a movie.
   */
  const cueRig = (book: EndingsBook = seen('ship', 'idle', 'crash', 'double', 'strike', 'scare', 'clear')) => {
    const veil = realBlack();
    const cues: StoryCue[] = [], atDawn: StoryCue[] = [];
    fakes.story.make = () => [{
      id: 'cues',
      step(_c, inputs, out) {
        out.push(...cues.splice(0));
        if (inputs.some((i) => i.kind === 'dawn')) out.push(...atDawn.splice(0));
      },
    } satisfies Beat];
    const r = rig({ book }), g = r.game;
    r.tick(0);
    r.tick();
    /** The run played on until an ending (or a catch) has gone on to its reload or restart (toItsEnd); the endings in the book. */
    const reached = (): BookId[] => {
      toItsEnd(r);
      expect(r.deathEndings.length).toBe(1);
      return r.endings.map((e) => e.id);
    };
    return { r, g, b: r.ui.blackout as unknown as RealBlackout, veil, cues, atDawn, reached };
  };
  /** Frames of a tenth of a second until the run has reloaded or restarted (or eight seconds on): an ending's own black done. */
  const toItsEnd = (r: ReturnType<typeof rig>): void => {
    for (let i = 0; i < 80 && r.deathEndings.length === 0; i++) r.tick(100);
  };
  /** A movie that plays, watched to its end on the scene's own pause, a tenth of a second a frame. */
  const watch = (r: ReturnType<typeof rig>): void => {
    r.control.pause = 'scene';
    for (let i = 0; i < 600 && r.game.cutscene.filming(); i++) r.tick(100);
    expect(r.game.cutscene.filming()).toBe(false);
    r.control.pause = null;
  };

  describe('GM-10 and SL-11: every ending comes through one gate, which keeps it for a black that lifts and refuses it only for another ending, out loud', () => {
    /** At the bedroll at night 4, 30 s in, which offers the sleep. */
    const toBed = (c: ReturnType<typeof cueRig>): void => {
      const { r, g } = c;
      const at = toWorld(BASE_PROPS.find((p) => p.kind === 'shelter')!, 0, 0);
      g.clock.jumpTo(night(4, 30));
      Object.assign(g.player, { x: at.x, z: at.z, yaw: Math.atan2(BEDROLL_ANCHOR.x - at.x, -(BEDROLL_ANCHOR.z - at.z)) });
      r.tick();
      r.tick();
      expect(r.ui.use).toEqual({ kind: 'bedroll' });
    };

    const UNDER_CUT: [string, BookId | null, (c: ReturnType<typeof cueRig>) => void][] = [
      ["a story's ending cue", 'strike', (c) => void c.cues.push({ kind: 'ending', id: 'strike' })],
      // The truck steps after the story: her gate trap's death in the step of a cut finds the cut's black up.
      ["the truck's gate trap, a catch", null, (c) => void c.g.systems.push({ step: () => c.g.truck.host.die(), dispose() {} })],
    ];
    for (const [what, id, cue] of UNDER_CUT) {
      test(`${what} in the step of the story's cut waits for the cut to lift, then begins`, () => {
        const c = cueRig(), { r, g, b, veil, cues, reached } = c;
        cues.push({ kind: 'cut' });
        cue(c);
        r.tick();
        g.systems.splice(g.systems.length - (id === null ? 1 : 0)); // the trap kills once
        const book = id === null ? [] : [id];
        expect([b.active, veil.text, r.endings.map((e) => e.id), r.deaths, g.run.status, fakes.sound.stops]).toEqual([true, null, book, [], 'playing', 0]);
        lift(r);
        expect(r.deaths).toEqual([]); // waited for, and not yet begun
        expect(reached()).toEqual(book);
      });
    }

    test('an ending cued in the step you lie down wins over the sleep: its own fade at once, nobody wakes at a dawn, and the reload is the dawn before, with nothing saved between', () => {
      const c = cueRig(), { r, g, b, veil, cues, reached } = c;
      toBed(c);
      const written = r.writes(), last = g.lastSave;
      r.input.next = { interact: true }; // the bedroll's Use, heard before the beats step
      cues.push({ kind: 'ending', id: 'strike' });
      r.tick();
      expect([b.active, veil.text]).toEqual([true, endingTitle('strike')]);
      expect(reached()).toEqual(['strike']);
      expect(g.clock.timePoint()).toMatchObject({ day: 4, phase: 'night' });
      expect([r.writes(), g.lastSave, r.deaths]).toEqual([written, last, [last]]);
    });

    test("an ending cued at a sleep's dawn, under the sleep's black, waits for the wake and then begins: the dawn's save stands, as at the clock's own dawn", () => {
      const c = cueRig(), { r, g, b, veil, atDawn, reached } = c;
      toBed(c);
      atDawn.push({ kind: 'ending', id: 'scare' });
      r.input.next = { interact: true };
      r.tick();
      expect([b.active, veil.text]).toEqual([true, '']); // the sleep's fade, with the dev's words for the night over it
      lift(r);
      expect(g.clock.timePoint()).toMatchObject({ day: 4, phase: 'dawn' });
      expect([g.lastSave.cycle, r.endings.map((e) => e.id), r.deaths]).toEqual([4, ['scare'], []]);
      r.tick(100);
      expect([b.active, veil.text]).toEqual([true, endingTitle('scare')]);
      expect(reached()).toEqual(['scare']);
      expect([r.deaths, r.restarts.map((x) => x.after)]).toEqual([[], ['reinstall']]); // Too Soon reinstalls
    });

    test("the sleep's black waits for the dev's words over it, and lifts once they are read; a night with nothing to say has the usual black", () => {
      const c = cueRig(), { r, g, veil } = c;
      for (let i = 0; i < 300; i++) r.tick(100); // day 1's own beat, told
      toBed(c);
      const sleep = (): number => {
        r.input.next = { interact: true };
        r.tick();
        return lift(r);
      };
      const told = sleep();
      expect(told).toBeGreaterThan(6);
      expect(told).toBeLessThan(26);
      expect(g.betaLog.dev.log.filter((e) => e.subject === 'thread.4.night')).toMatchObject([{ day: 4 }]);
      expect(g.clock.timePoint()).toMatchObject({ day: 4, phase: 'dawn' });
      toBed(c);
      expect(sleep()).toBeLessThan(4);
      expect(veil.text).toBeNull();
    });

    test("a second ending (or a catch) is refused, and the console says which and why: under an ending's scene, under an ending's own black, and while another waits on a cut", () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      onTestFinished(() => warn.mockRestore());
      const said = (): unknown[] => warn.mock.calls.splice(0).map((call) => call[0]);
      // Under Write Yourself's scene (the first time), asked for and not yet playing.
      const first = cueRig({});
      vi.spyOn(first.g.cutscene, 'play').mockImplementation(() => {});
      first.cues.push({ kind: 'ending', id: 'write' });
      first.r.tick();
      expect([first.g.storySystem.movies.pending, said()]).toEqual(['write', []]);
      first.cues.push({ kind: 'ending', id: 'idle' });
      first.r.tick();
      first.g.truck.host.die();
      expect(said()).toEqual([
        '[shiftwall] ending idle was reached with ending write under way: it is ignored',
        '[shiftwall] a catch was reached with ending write under way: it is ignored',
      ]);
      first.g.stop(); // its frames off the shared queue
      // With two endings in one batch after a cut: the first is kept, the second refused; then a catch under its own black.
      const { r, g, cues, reached } = cueRig();
      cues.push({ kind: 'cut' }, { kind: 'ending', id: 'idle' }, { kind: 'ending', id: 'strike' });
      r.tick();
      expect(said()).toEqual(['[shiftwall] ending strike was reached with another ending waiting on a black: it is ignored']);
      lift(r);
      r.tick(100);
      g.truck.host.die();
      expect(said()).toEqual(['[shiftwall] a catch was reached with ending idle under way: it is ignored']);
      expect(reached()).toEqual(['idle']);
      expect([fakes.sound.stops, said()]).toEqual([0, []]);
    });
  });

  describe("GM-5: when an ending's scene is over the ending goes on at once, whatever holds the run: the book and the reload", () => {
    /** What an ending leaves once it has gone on: the book, then the reload, and the slot kept. */
    const went = (r: ReturnType<typeof rig>) => ({ book: r.endings.map((e) => e.id), reloads: r.deathEndings.length, slot: loadSlot(r.kv, 3) !== null });
    /** Ending `id` reached and not yet gone on: in the book at once, and nothing else of it done. */
    const only = (id: BookId) => ({ book: [id], reloads: 0, slot: true });
    const reach = (c: ReturnType<typeof cueRig>, id: BookId): void => (c.g as unknown as { reachEnding(id: BookId): void }).reachEnding(id);

    const KINDS: [string, BookId, (c: ReturnType<typeof cueRig>) => void][] = [
      ["a story's ending (Write Yourself)", 'write', (c) => void c.cues.push({ kind: 'ending', id: 'write' })],
      ["your own Husk's (Stand-In)", 'double', (c) => reach(c, 'double')],
      ["the egg (A Week Late)", 'late', (c) => reach(c, 'late')],
    ];
    for (const [what, id, start] of KINDS) {
      test(`${what}, its scene skipped with Esc, which frees the pointer: under the pause menu's very first frame the ending has gone on`, () => {
        const c = cueRig({}), { r, g, b } = c;
        vi.spyOn(g.cutscene, 'play').mockImplementation(() => {}); // the scene is ended by hand, as the player's skip ends it
        start(c);
        r.tick();
        expect([g.storySystem.movies.pending, went(r)]).toEqual([id, only(id)]);
        g.cutscene.onDone!(`end.${id}`, true, []);
        r.control.pause = 'focus'; // the lock is gone: "Click to resume", with Quit to title beside it
        expect([b.active, went(r)]).toEqual([true, only(id)]); // the scene's black is up, the ending still to come
        r.tick();
        const after = { book: [id], reloads: 1, slot: true };
        expect(went(r)).toEqual(after);
        r.tick(); // and once only
        expect(went(r)).toEqual(after);
      });
    }

    test('a scene played by the run and skipped with Esc held: the ending is in the book and the reload done before the pause menu can be used', () => {
      const c = cueRig({}), { r, g, b, cues } = c;
      filmed(r);
      cues.push({ kind: 'ending', id: 'sunset' });
      r.tick();
      expect([g.cutscene.playingId, went(r)]).toEqual(['end.sunset', only('sunset')]);
      r.control.pause = 'scene';
      let held = 0;
      for (; held < 100 && g.cutscene.filming(); held++) {
        r.input.next = { skipHeld: true };
        r.tick(100);
      }
      expect(g.cutscene.filming()).toBe(false);
      expect(held).toBeLessThan(sceneFor('end.sunset').length * 10); // skipped: before its end
      r.control.pause = 'focus';
      expect([b.active, went(r)]).toEqual([true, only('sunset')]);
      r.tick();
      expect(went(r)).toEqual({ book: ['sunset'], reloads: 1, slot: true });
    });
  });

  describe('GM-3: with the gun up, no shot under what hides the world', () => {
    test('Fire under the open journal or the Chart House board is no shot, no bullet and no kick, as no Use is offered there; put away, the next press fires', () => {
      const gun = { bullets: 20, targets: [] as ShotTarget[] };
      fakes.story.make = () => [{
        id: 'gun', step() {}, rules: (): Partial<StoryRules> => ({ pace: 0, sprint: false, armed: true }), hud: () => ({ gun }),
      } satisfies Beat];
      const r = rig(), g = r.game, p = g.player;
      r.tick(0);
      r.tick();
      const fire = vi.spyOn(g.storySystem, 'fire');
      const press = (): number => {
        const pitch = p.pitch;
        r.input.next = { fire: true };
        r.tick();
        return p.pitch - pitch;
      };
      r.ui.journal.isOpen = true; // Tab at the stand, to check a name: the pointer stays locked, so a click is Fire
      expect([press(), fire.mock.calls.length]).toEqual([0, 0]);
      r.ui.journal.isOpen = false;
      r.ui.board.open([]);
      expect([press(), fire.mock.calls.length]).toEqual([0, 0]);
      r.ui.board.close();
      expect(press()).toBeCloseTo(GUN_RECOIL);
      expect(fire).toHaveBeenCalledTimes(1);
      r.ui.journal.isOpen = true; // nor does the look turn under it (below)
      const yaw = p.yaw;
      r.input.next = { lookDX: 50 };
      r.tick();
      expect(p.yaw).toBeCloseTo(yaw);
    });
  });

  describe('GM-4: the endings book is read from memory in play', () => {
    test("a second of play, the beats' context built each step of it and the mission board's views checked against it, makes no storage read: the session's book (sessionBook) answers from memory", () => {
      const kv = memoryKv();
      saveBook(kv, seen('idle', 'write'));
      const session = sessionBook(kv);
      let asked = 0;
      const r = rig({ kv, hooks: { book: () => (asked++, session.get()) } }), g = r.game;
      r.tick(0);
      r.tick();
      const read = vi.spyOn(kv, 'getItem');
      const books: EndingsBook[] = [];
      const board = vi.spyOn(g.storySystem, 'boardView');
      asked = 0;
      for (let i = 0; i < 60; i++) {
        r.tick();
        books.push((g.storySystem as unknown as { ctx: { book: EndingsBook } }).ctx.book);
      }
      // The book is asked for every step, for the beats' context, which the board's views are checked against too.
      expect(asked).toBeGreaterThanOrEqual(60);
      // The board itself is built only when something it reads changes (GM-11): nothing does in this second.
      expect(board.mock.calls.length).toBe(0);
      expect(books.every((b) => b === session.get())).toBe(true); // and the beats read the session's own book, not a copy a step
      expect(session.get()).toEqual(seen('idle', 'write'));
      expect(read).not.toHaveBeenCalled();
    });
  });

  describe("GM-6: the exit's stand before the night's rise", () => {
    test("a husks cue before the Husks rise (a door opened by day, or early in the night): when the clock reaches the rise, none rise around the stand", () => {
      const { r, g, cues } = cueRig();
      g.clock.jumpTo(night(3, CONFIG.NIGHTS.riseAt - 2));
      r.tick();
      expect(g.night.husks).toEqual([]);
      cues.push({ kind: 'husks', stand: Array.from({ length: 20 }, (_, id) => ({ id, x: id, z: 0, yaw: 0 })) });
      r.tick();
      expect(g.night.standingCount).toBe(20);
      for (let i = 0; i < 40; i++) r.tick(100); // four seconds: past the rise
      expect(g.clock.timePoint().t).toBeGreaterThan(CONFIG.NIGHTS.riseAt);
      expect([g.night.husks.length, g.night.standingCount]).toEqual([0, 20]);
    });
  });

  describe('GM-9 and SL-6: the truck on the exit night and on the gun flight (spec 11.2)', () => {
    const DRIVE: Interaction = { kind: 'truck', act: 'drive', prompt: 'Drive the truck', verb: 'Drive' };
    /** A beat that holds the gates as the exit night's walk and the gun line's flight do, while `held.on`. */
    const gates = () => {
      const held = { on: false };
      fakes.story.make = () => [{
        id: 'gates', step() {},
        rules: (): Partial<StoryRules> => (held.on ? { holdNight: true, gatesHeld: true, exitLive: true, sleep: false } : {}),
      } satisfies Beat];
      return held;
    };

    test('while the story holds the gates no truck is offered, and a drive ends where it is: nobody jams her in a gate on the way to the door; let go, her cab offers the drive again', () => {
      const held = gates();
      const r = rig(), g = r.game;
      r.tick(0);
      g.clock.jumpTo({ day: 3, phase: 'day', t: 100 });
      r.tick();
      g.people.story.flags['m.drivelesson'] = 1; // you can drive
      Object.assign(g.view, { placeCamera() {}, dimLights() {} });
      const frame = { dt: 0, tp: g.clock.timePoint(), jumped: false, input: {}, player: g.player, target: null } as unknown as StepFrame;
      expect(g.truck.use(DRIVE, frame)).toBe(true);
      Object.assign(g.player, seatOf(g.truck.pose, 'driver'), { yaw: TRUCK_HOME.yaw });
      for (let i = 0; i < 5; i++) {
        r.input.next = { forward: 1 };
        r.tick();
      }
      expect([g.truck.seated, g.truck.pose.speed > 0]).toEqual([true, true]);
      held.on = true;
      r.tick(); // the story's step takes the rule up
      r.input.next = { forward: 1 };
      r.tick(); // the first step under it: the drive ends before she moves
      expect([g.run.gatesHeld, g.truck.seated, g.truck.pose.speed]).toEqual([true, false, 0]);
      // Stood down by her cab, in reach of it and facing it: no use of hers, press as you may.
      g.player.yaw = Math.PI / 2;
      for (let i = 0; i < 5; i++) {
        r.input.next = { interact: true };
        r.tick();
        expect([(r.ui.use as Interaction | null)?.kind === 'truck', g.truck.seated]).toEqual([false, false]);
      }
      held.on = false;
      r.tick();
      r.tick();
      expect(r.ui.use).toEqual(DRIVE);
    });

    test("a won exit is never lost to her gate trap's night death: from the right code at the live panel on, it kills nobody; before it, it is a catch as ever", () => {
      const atPanel = () => {
        const held = gates();
        const r = rig(), g = r.game;
        r.tick(0);
        g.clock.jumpTo(night(41, CONFIG.FINAL.holdAt));
        held.on = true;
        r.tick();
        r.tick();
        return { r, g };
      };
      const lost = atPanel();
      lost.r.ui.panelWrong();
      lost.g.truck.host.die();
      expect([lost.r.ui.blackout.active, lost.r.ui.blackout.caption]).toEqual([true, DEATH_CAPTION]);
      lost.g.stop(); // its frames off the shared queue
      const { r, g } = atPanel();
      r.ui.panelWon();
      g.truck.host.die();
      for (let i = 0; i < 5; i++) r.tick();
      expect([r.ui.blackout.active, g.run.status, r.deaths, r.endings]).toEqual([false, 'playing', [], []]);
    });
  });

  describe('an ending is in the book the moment it is reached, whatever the player does next (spec 10.2)', () => {
    /** A run on the real Blackout whose endings go in the session's own book on `kv`, as main's do; `stored` reads it back from storage. */
    const bookRig = (had: EndingsBook = {}, kv = memoryKv()) => {
      saveBook(kv, had);
      const session = sessionBook(kv);
      const veil = realBlack();
      const cues: StoryCue[] = [];
      fakes.story.make = () => [{ id: 'cues', step: (_c, _i, out) => void out.push(...cues.splice(0)) } satisfies Beat];
      const r = rig({
        kv, hooks: { onEnding: (id, day) => session.record(id, day), book: () => session.get(), onMovieSeen: (id) => session.movieSeen(id) },
      }), g = r.game;
      r.tick(0);
      r.tick();
      /** Quit to title, as the pause menu's button does (main closeRun): the run is stopped and disposed of where it stands. */
      const quit = (): void => {
        g.stop();
        g.dispose();
      };
      return { r, g, b: r.ui.blackout as unknown as RealBlackout, veil, cues, quit, stored: () => loadBook(kv), slot: () => loadSlot(kv, 3) };
    };

    test('an ending seen before (Sunset), quit to the title half a second into its black: the book counts it', () => {
      const { r, b, cues, quit, stored } = bookRig(seen('sunset'));
      cues.push({ kind: 'ending', id: 'sunset' });
      r.tick();
      for (let i = 0; i < 5; i++) r.tick(100);
      expect([b.active, r.deaths]).toEqual([true, []]); // still fading: the ending's own work has not come
      quit();
      expect(stored().sunset?.times).toBe(2);
    });

    test('an ending the story cues the first time (Write Yourself, Everyone): in the book in that step, its scene pending; a quit in the scene keeps it', () => {
      for (const id of ['write', 'all'] as const) {
        const { r, g, cues, quit, stored } = bookRig();
        vi.spyOn(g.cutscene, 'play').mockImplementation(() => {});
        cues.push({ kind: 'ending', id, site: { heart: heartSpot(), burrow: burrowStart() } });
        r.tick();
        expect([g.storySystem.movies.pending, stored()[id]?.times], id).toEqual([id, 1]);
        quit();
        expect(stored()[id], id).toMatchObject({ times: 1 });
      }
    });

    describe('NG-2: the scene is owed until it has ended (spec 10.1.5: "The movie plays in full only the first time")', () => {
      /** Ending `id` cued in a run on `kv`'s book, and stepped until its scene plays, or two seconds on. */
      const reach = (id: 'write' | 'all', kv: ReturnType<typeof memoryKv>, had: EndingsBook = {}) => {
        const c = bookRig(had, kv), p = c.g.player;
        filmed(c.r);
        c.cues.push({ kind: 'ending', id, site: { site: { x: p.x, z: p.z, yaw: p.yaw } } });
        c.r.tick();
        for (let i = 0; i < 20 && c.g.storySystem.movies.pending === id && c.g.cutscene.playingId !== `end.${id}`; i++) c.r.tick(100);
        return c;
      };
      /** A scene watched to its end, on the scene's own pause. */
      const watched = (r: ReturnType<typeof rig>): void => {
        r.control.pause = 'scene';
        for (let i = 0; i < 600 && r.game.cutscene.filming(); i++) r.tick(100);
        expect(r.game.cutscene.filming()).toBe(false);
        r.control.pause = null;
      };
      const owed = (book: EndingsBook, id: BookId): boolean => book[id]?.movieOwed === true;

      for (const id of ['write', 'all'] as const) {
        test(`${id} the first time, the tab closed a second into its scene: reached again its scene plays, from its start and in full; once it has ended there is none`, () => {
          const kv = memoryKv();
          const first = reach(id, kv);
          expect(first.g.cutscene.playingId).toBe(`end.${id}`);
          for (let i = 0; i < 10; i++) first.r.tick(100);
          expect(first.g.cutscene.filming()).toBe(true);
          first.quit(); // the tab closed, or killed: nothing more is written
          expect([first.stored()[id]?.times, owed(first.stored(), id)]).toEqual([1, true]);

          const again = reach(id, kv);
          expect(again.g.cutscene.playingId).toBe(`end.${id}`);
          expect(again.g.cutscene.sceneTime()).toBeLessThan(0.2); // from its start
          expect([again.stored()[id]?.times, owed(again.stored(), id)]).toEqual([2, true]); // counted, and owed until it ends
          watched(again.r);
          expect([again.stored()[id]?.times, owed(again.stored(), id), 'movieOwed' in again.stored()[id]!]).toEqual([2, false, false]);
          for (let i = 0; i < 80 && again.r.deathEndings.length === 0; i++) again.r.tick(100);
          // Reached and scene seen are two things: the ending goes on as one reached before does, with the reload, and
          // its card is the later time's.
          expect(again.r.deathEndings.map((e) => e?.first)).toEqual([false]);
          again.g.stop();

          const third = reach(id, kv);
          expect([third.g.storySystem.movies.pending, third.g.cutscene.playingId, third.stored()[id]]).toEqual([null, null, { firstDay: first.stored()[id]!.firstDay, times: 3 }]);
          third.g.stop();
        });
      }

      test('a first scene skipped is seen, as one watched is: Esc held ends it, and the book owes nothing', () => {
        const kv = memoryKv();
        const { r, g, stored } = reach('write', kv);
        expect([g.cutscene.playingId, owed(stored(), 'write')]).toEqual(['end.write', true]);
        r.control.pause = 'scene';
        for (let held = 0; held < 100 && g.cutscene.filming(); held++) {
          r.input.next = { skipHeld: true };
          r.tick(100);
        }
        expect(g.cutscene.filming()).toBe(false);
        expect(stored().write).toEqual({ firstDay: stored().write!.firstDay, times: 1 });
        g.stop();
        const next = reach('write', kv);
        expect([next.g.storySystem.movies.pending, next.g.cutscene.playingId]).toEqual([null, null]);
        next.g.stop();
      });

      test('a book with no owed flag: its endings have had their scenes, and are stored as they always were', () => {
        const kv = memoryKv();
        kv.setItem(ENDINGS_KEY, JSON.stringify({ write: { firstDay: 4, times: 1 }, all: { firstDay: 9, times: 2 } }));
        const { r, g, stored } = reach('write', kv);
        expect([g.storySystem.movies.pending, g.cutscene.playingId]).toEqual([null, null]);
        expect(stored()).toEqual({ write: { firstDay: 4, times: 2 }, all: { firstDay: 9, times: 2 } });
        for (let i = 0; i < 80 && r.deathEndings.length === 0; i++) r.tick(100);
        expect(r.deathEndings.map((e) => e?.first)).toEqual([false]); // the later time's card
        expect(JSON.parse(kv.getItem(ENDINGS_KEY)!)).toEqual({ write: { firstDay: 4, times: 2 }, all: { firstDay: 9, times: 2 } });
      });
    });

    test("an ending that waits for the story's cut to lift is in the book while it waits", () => {
      const { r, g, b, cues, quit, stored } = bookRig(seen('idle'));
      cues.push({ kind: 'cut' }, { kind: 'ending', id: 'idle' });
      r.tick();
      r.tick(100);
      expect([b.active, g.run.status, stored().idle?.times]).toEqual([true, 'playing', 2]);
      quit();
      expect(stored().idle?.times).toBe(2);
    });

    test('a catch writes nothing in the book; an ending seen before is counted when reached and once only, through its fade and the reload', () => {
      const died = bookRig(seen('crash'));
      died.g.truck.host.die();
      toItsEnd(died.r);
      expect([died.stored(), died.r.deaths.length]).toEqual([seen('crash'), 1]);
      died.g.stop();
      const again = bookRig(seen('strike'));
      again.cues.push({ kind: 'ending', id: 'strike' });
      again.r.tick();
      expect(again.stored().strike?.times).toBe(2);
      toItsEnd(again.r);
      expect([again.stored().strike?.times, again.r.deathEndings]).toEqual([2, [{ id: 'strike', first: false }]]);
    });
  });
});

describe('stage 10, Task 9 (beta stage 07: `_cut/`): the player walks the burrow below', () => {
  /**
   * The burrow's beat alone (or `make`'s beats), on a run in play by day (100 s into `day`). `down` puts the player at
   * the lift's bottom, as the lift's ride does (its ride is beats/lift's own test), and steps until the beat has them
   * below. The scene kit's camera is stood in for (filmed): the truck's chase view and any scene need it.
   */
  const burrowRig = (make: () => unknown[] = () => [burrowBeat(newDeep(), newLiftRun())], save?: SaveData, day = 3) => {
    fakes.story.make = make;
    const r = rig({ save }), g = r.game;
    filmed(r);
    r.tick(0);
    g.clock.jumpTo({ day, phase: 'day', t: 100 });
    r.tick();
    const down = (): void => {
      const start = burrowStart();
      Object.assign(g.player, { x: start.x, z: start.z, yaw: start.yaw });
      r.tick(100);
      expect([g.player.x, g.player.z, g.player.yaw]).toEqual([start.x, start.z, start.yaw]);
      r.tick(100);
      r.tick(100); // the beat's rules are on the run from the step after
    };
    /** `n` steps of 0.1 s with the stick held forward, facing `yaw` (0 is north, -z). */
    const walk = (yaw: number, n: number): void => {
      for (let i = 0; i < n; i++) {
        g.player.yaw = yaw;
        r.input.next = { forward: 1 };
        r.tick(100);
      }
    };
    return { r, g, b: r.ui.blackout, down, walk };
  };

  test("the burrow's walls are the player's (Review Focus 4): the roots hold on every closed side of the first cell, the path north is open to its first corner, and it turns east there", () => {
    const { r, g, down, walk } = burrowRig();
    down();
    g.clock.jumpTo(night(3, 10)); // by night `_cut/`'s beds are empty (beta stage 07): nothing on the path stirs
    r.tick(100);
    const start = burrowStart(), edge = CONFIG.CELL / 2 - CONFIG.WALL_T / 2 - CONFIG.PLAYER.radius;
    walk(Math.PI, 15); // south, 6 m of walking: a wall of roots 2 m on
    expect(g.player.z).toBeGreaterThan(start.z + 1);
    expect(g.player.z).toBeLessThanOrEqual(start.z + edge + 1e-6);
    walk(Math.PI / 2, 15); // east
    expect(g.player.x).toBeGreaterThan(start.x + 1);
    expect(g.player.x).toBeLessThanOrEqual(start.x + edge + 1e-6);
    walk(-Math.PI / 2, 25); // west
    expect(g.player.x).toBeLessThan(start.x - 1);
    expect(g.player.x).toBeGreaterThanOrEqual(start.x - edge - 1e-6);
    // North is the path: four cells on, where the maze above has no such way, to the wall at its first corner.
    Object.assign(g.player, { x: start.x, z: start.z });
    walk(0, 60);
    expect(g.player.z).toBeLessThan(start.z - 4 * CONFIG.CELL);
    expect(g.player.z).toBeGreaterThanOrEqual(start.z - 4 * CONFIG.CELL - edge - 1e-6);
    expect(g.player.x).toBeCloseTo(start.x, 6);
    // And east from that corner: on into the next cell.
    Object.assign(g.player, { z: start.z - 4 * CONFIG.CELL });
    walk(Math.PI / 2, 7);
    expect(g.player.x).toBeGreaterThan(start.x + CONFIG.CELL / 2);
    expect(isBelow(g.player.x, g.player.z)).toBe(true);
  });

  test('below, none of the night\'s Husks above steps and the mini map is held (once, not afresh each frame), but time runs (beta §8.4); climbing back up gives both back', () => {
    const { r, g, b, down } = burrowRig();
    down();
    g.clock.jumpTo(night(3, CONFIG.NIGHTS.riseAt + 1));
    r.tick(100);
    expect(g.night.husks.length).toBeGreaterThan(0); // the night's Husks rise above, as on any night
    const step = vi.spyOn(g.night, 'step'), holds = r.ui.holds.length, written = r.writes();
    const before = g.clock.timePoint().t;
    for (let i = 0; i < 30; i++) r.tick(100);
    expect(step).not.toHaveBeenCalled();
    expect([r.ui.mapHeld, r.ui.holds.length]).toEqual([true, holds]);
    expect(g.storySystem.rules()).toMatchObject({ holdNight: false, sleep: false, lantern: true });
    expect(g.clock.timePoint().t).toBeGreaterThan(before); // the night goes on below: `_cut/` keeps the hours (Swap, Recycle Bin)
    expect([r.writes(), b.active, r.deaths]).toEqual([written, false, []]); // nothing saved, and nothing caught you

    // The way up, at the branch's end: back at the mouth, and the run is the night's again.
    const up = upSpot(), mouth = mouthAt(g.world);
    Object.assign(g.player, { x: up.x, z: up.z });
    r.tick(100);
    expect(r.ui.use).toMatchObject({ kind: 'story', use: 'climbUp', prompt: CLIMB_UP.prompt });
    r.input.next = { interact: true };
    r.tick(100);
    expect([g.player.x, g.player.z]).toEqual([mouth.x, mouth.z]);
    step.mockReturnValue('none'); // the Husks step again: what they do then is the night's own tests'
    r.tick(100);
    r.tick(100);
    expect(r.ui.mapHeld).toBe(false);
    expect(step).toHaveBeenCalled();
    expect(g.storySystem.rules()).toMatchObject({ holdNight: false, sleep: true });
  });

  test('the lantern below: lit at any hour while there is oil, never above by day; once dry it is out and will not light', () => {
    const { r, g, down } = burrowRig();
    const key = (): void => {
      r.input.next = { lantern: true };
      r.tick(100);
    };
    key();
    expect(g.night.lanternOn).toBe(false); // above, by day: the old rule
    down();
    expect(g.clock.timePoint().phase).toBe('day');
    key();
    expect(g.night.lanternOn).toBe(true);
    for (let i = 0; i < 5; i++) r.tick(100);
    expect(g.night.lanternOn).toBe(true); // and it stays lit: the day above does not put it out
    key();
    expect(g.night.lanternOn).toBe(false);
    key();
    expect(g.night.lanternOn).toBe(true);
    Object.assign(g.player, { x: 0, z: 0 }); // above again, by other means: the day puts it out
    r.tick(100);
    expect(g.night.lanternOn).toBe(false);
    // Down again, the oil full again, and burned dry.
    down();
    key();
    expect(g.night.lanternOn).toBe(true);
    for (let i = 0; i < OIL_SECONDS * 10 + 5; i++) r.tick(100);
    expect(r.ui.toasts).toContain(OIL_OUT);
    expect(g.storySystem.rules().lantern).toBe(false);
    expect(g.night.lanternOn).toBe(false);
    key();
    expect(g.night.lanternOn).toBe(false);
    expect(isBelow(g.player.x, g.player.z)).toBe(true);
  });

  test("the light below is the held night's, whatever the hour above (Review Focus 3): the night's lights, its 25 m fog and its short far plane while the player is below, and the day's again above", () => {
    const { r, g, down } = burrowRig();
    const setFar = vi.fn();
    Object.assign(g.view, { setFar });
    r.tick(100);
    const fog = g.view.scene.fog as THREE.Fog, lights = (): number[] => [fog.far, g.view.lights.sun.intensity, g.view.lights.hemi.intensity];
    const day = skyAt(g.clock.timePoint()), dark = skyAt(BELOW_LIGHT);
    expect(lights()).toEqual([day.fogFar, day.sunIntensity, day.ambient]);
    expect(setFar.mock.lastCall).toEqual([skyView(day).far]);
    down();
    expect(g.clock.timePoint().phase).toBe('day'); // the clock has not moved to the night: only the light has
    expect(lights()).toEqual([dark.fogFar, dark.sunIntensity, dark.ambient]);
    expect(fog.far).toBe(CONFIG.FOG_NIGHT);
    expect(setFar.mock.lastCall).toEqual([skyView(dark).far]);
    expect(skyView(dark).far).toBeLessThan(skyView(day).far);
    Object.assign(g.player, { x: 0, z: 0 });
    r.tick(100);
    const again = skyAt(g.clock.timePoint());
    expect(lights()).toEqual([again.fogFar, again.sunIntensity, again.ambient]);
    expect(setFar.mock.lastCall).toEqual([skyView(again).far]);
  });

  test('nobody is seated below (the truck and the burrow do not fight): a driver put below is out of the seat before that very step moves them, the truck stands where it stood and offers nothing, and the way down works after it', () => {
    const { r, g, down, walk } = burrowRig();
    const DRIVE: Interaction = { kind: 'truck', act: 'drive', prompt: 'Drive the truck', verb: 'Drive' };
    const frame = (): StepFrame => ({ dt: 0, tp: g.clock.timePoint(), jumped: false, input: {}, player: g.player, target: null }) as unknown as StepFrame;
    g.people.story.flags['m.drivelesson'] = 1;
    expect(g.truck.use(DRIVE, frame())).toBe(true);
    Object.assign(g.player, seatOf(g.truck.pose, 'driver'));
    r.tick(100);
    expect(g.truck.seated).toBe(true);
    const pose = { ...g.truck.pose }, start = burrowStart();
    // Put below (in play the way down is a use nobody seated is offered; a reload or a scene's hand-back is the same jump).
    Object.assign(g.player, start);
    walk(Math.PI, 1);
    expect(g.truck.seated).toBe(false);
    expect(g.player.z).toBeGreaterThan(start.z); // on foot from the first step below: the stick was never the truck's
    expect(isBelow(g.player.x, g.player.z)).toBe(true);
    expect(g.truck.pose).toEqual({ ...pose, speed: 0 });
    walk(Math.PI, 5);
    expect(g.truck.pose).toEqual({ ...pose, speed: 0 });
    expect((r.ui.use as Interaction | null)?.kind).not.toBe('truck');
    // Above again, on foot, and down by the mouth as ever: still nobody in the seat.
    Object.assign(g.player, { x: 0, z: 0 });
    r.tick(100);
    expect(g.truck.seated).toBe(false);
    down();
    expect(g.truck.seated).toBe(false);
  });

  test('the whole story and every system below: down at the lift\'s bottom with the real beats, fifty steps by night with the stick held, and nothing throws, ends or is saved', () => {
    // A run past its opening (a save of day 5, migrated: the opening's missions done), so none of its scenes plays.
    const old: SaveData = { ...startSave(5), cycle: 5 };
    delete old.story;
    const { r, g, b, down, walk } = burrowRig(() => fakes.story.real(), old, 6);
    expect(g.cutscene.filming()).toBe(false);
    down();
    g.clock.jumpTo(night(6, CONFIG.NIGHTS.riseAt + 1));
    const written = r.writes();
    walk(0, 25);
    walk(Math.PI, 25);
    expect(isBelow(g.player.x, g.player.z)).toBe(true);
    expect([b.active, r.endings, r.deaths, r.writes()]).toEqual([false, [], [], written]);
    expect(g.storySystem.rules()).toMatchObject({ holdNight: false, sleep: false });
    expect(r.ui.mapHeld).toBe(true);
  });
});

// ---- the climb (review finding A1; its ending 14 retired, beta stage 01) ----

describe("the climb (A1, spec 10.3: 'The climb itself is a short playable route that Kit shows you, at one fixed place on a wall.')", () => {
  const site = climbSite();
  const WALKING = CONFIG.PLAYER.eye;

  /** A day of a run whose one beat is the climb's, with Kit's memory back, the player at her spot; every eye height drawn is kept. */
  const climbRig = (over: Parameters<typeof rig>[0] = {}, others: Beat[] = []) => {
    fakes.story.make = () => [climbBeat(), ...others];
    const r = rig(over), g = r.game;
    filmed(r);
    setFlag(g.people, mission(memoryId('kit')), 1);
    r.tick(0);
    g.clock.jumpTo({ day: 3, phase: 'day', t: 100 });
    r.tick();
    const eyes: number[] = [];
    Object.assign(g.view, { placeEye: (_p: unknown, _shake: number, _seconds: number, eye: number) => void eyes.push(eye) });
    Object.assign(g.player, { x: site.x, z: site.z, yaw: 0, pitch: 0 });
    r.tick(100);
    r.tick(100); // the story sees you by the foot in one step, and Use offers its start in the next
    const press = (): void => {
      r.input.next = { interact: true };
      r.tick(100);
    };
    const meter = (): { label: string; value: number } | null => (r.ui.storyView as { hud: { meter: { label: string; value: number } | null } }).hud.meter;
    /**
     * The look put on place `to` from mark `at`, and frames until the route offers a use for it (the reach before has
     * run out). Two frames at least: the story sees the look in one step, and Use offers what it said in the next.
     */
    const look = (at: number, to: number): void => {
      Object.assign(g.player, lookAt(at, to));
      r.tick(100);
      r.tick(100);
      for (let i = 0; i < 30 && r.ui.use === null; i++) r.tick(100);
    };
    /** From mark `from`, hanging there, up to mark `to`: the look on each next mark, a rest on each ledge, and the reach. */
    const up = (from: number, to: number): void => {
      for (let at = from; at < to; at++) {
        look(at, at + 1);
        expect(r.ui.use, `at mark ${at}`).toEqual({ kind: 'story', use: 'wallReach', ...REACH_FOR });
        if (ROUTE.ledges.includes(at)) for (let i = 0; i < 30; i++) r.tick(100); // a rest: three seconds fill the grip
        press();
        r.tick(100); // the reach is under way: nothing to press
        expect(r.ui.use, `leaving mark ${at}`).toBeNull();
      }
    };
    return { r, g, b: r.ui.blackout, eyes, press, meter, look, up, eye: () => eyes[eyes.length - 1] };
  };

  test('from the foot to the top: Use at her chalk is the first reach, the eye rises mark by mark with the player held on the wall, and the rim puts you on the wall\'s top (beta stage 05), no ending', () => {
    const { r, g, b, eyes, press, meter, look, up, eye } = climbRig();
    const play = vi.spyOn(g.cutscene, 'play').mockImplementation(() => {});
    const day = hudDay(g.clock.timePoint()), written = r.writes();
    expect(r.ui.use).toEqual({ kind: 'story', use: 'climbWall', ...CLIMB }); // what the prompt and the touch Use button say
    expect([eye(), meter()]).toEqual([WALKING, null]);
    press();
    expect(r.endings).toEqual([]); // the first reach, and no ending
    expect(r.ui.toasts).toEqual([]); // Kit says her line now (beta stage 05): no toast
    // On the wall: held on the route's line whatever the stick does, upright, and the eye lifting through the reach.
    const from = eyes.length;
    for (let i = 0; i < 12; i++) {
      r.input.next = { forward: 1, strafe: 1, sprint: true, crouch: true };
      r.tick(100);
    }
    expect([g.player.x, g.player.z, g.player.crouched]).toEqual([site.x, site.z, false]);
    const lift = eyes.slice(from);
    expect(lift.every((y, i) => i === 0 || y >= lift[i - 1])).toBe(true);
    expect(eye()).toBeCloseTo(WALKING + perchOf(0).y, 6);
    expect(g.storySystem.rules()).toMatchObject({ pace: 0, sleep: false, perch: perchOf(0) });
    expect(meter()).toMatchObject({ label: GRIP });
    expect(meter()!.value).toBeLessThan(1);
    // Use is the route's and nothing else: the look on the wall before your face, or on Kit at the foot, offers nothing.
    expect(r.ui.use).toBeNull();
    Object.assign(g.player, { yaw: Math.atan2(kitWatch().x - site.x, -(kitWatch().z - site.z)), pitch: -0.2 });
    r.tick(100);
    expect(r.ui.use).toBeNull();
    look(0, FOOT);
    expect(r.ui.use).toEqual({ kind: 'story', use: 'wallDown', ...CLIMB_DOWN });
    // Up: eleven more reaches, a rest on each ledge, to the last mark; then the rim.
    up(0, TOP - 1);
    for (let i = 0; i < 12; i++) r.tick(100);
    expect(eye()).toBeCloseTo(WALKING + perchOf(TOP - 1).y, 6);
    expect(eye()).toBeGreaterThan(25);
    expect([r.endings, play.mock.calls, b.active]).toEqual([[], [], false]);
    up(TOP - 1, TOP);
    for (let i = 0; i < 12; i++) r.tick(100);
    // The rim is no ending (beta stage 01): it puts you on the wall's top (beta stage 05), with nothing played.
    expect([r.endings, play.mock.calls, b.active, g.storySystem.movies.pending]).toEqual([[], [], false, null]);
    expect(g.storySystem.rules().perch).toBeUndefined();
    expect(g.storySystem.rules().top).toMatchObject({ y: CONFIG.WALL_H, sit: false });
    expect(eye()).toBeCloseTo(WALKING + CONFIG.WALL_H, 6);
    // On the top you walk the strip, 0.6 m wide: a walk off its side is put back on it, and no Husk reaches you.
    const line = kitRoute().base.z - CONFIG.WALL_T / 2;
    expect(g.player.z).toBeCloseTo(line, 6);
    Object.assign(g.player, { yaw: 0, pitch: 0 });
    for (let i = 0; i < 20; i++) {
      r.input.next = { forward: 1 };
      r.tick(100);
    }
    expect(Math.abs(g.player.z - line)).toBeLessThanOrEqual(CONFIG.WALL_T / 2 + 1e-9);
    expect(eye()).toBeCloseTo(WALKING + CONFIG.WALL_H, 6);
    expect(g.night.up).toBe(true);
    expect([r.deaths, day]).toEqual([[], day]);
    void written;
  });

  test('NG-1: after a reach the look is where it was, and nothing is offered; a Use there, on the wrong mark, is heard by the story, which keeps your place and takes two seconds of grip; the mark to reach for is the lit one', () => {
    const { r, g, b, press, meter, look, up, eye } = climbRig();
    const say = vi.spyOn(g.cutscene, 'say');
    const lit = (): string => g.storySystem.props().find((p) => p.id === 'route')!.state;
    expect(lit()).toBe('chalked');
    press();
    up(0, 2);
    for (let i = 0; i < 12; i++) r.tick(100); // hanging at mark 2, the look still where it reached from
    expect([r.ui.use, lit()]).toEqual([null, 'next3']);
    expect(eye()).toBeCloseTo(WALKING + perchOf(2).y, 6);
    const grip = meter()!.value;
    say.mockClear();
    press(); // E, or a tap, with nothing offered: the look rests on the mark two up
    r.tick(100);
    expect(say.mock.calls).toEqual([['kit', KIT_SLIP]]);
    expect(meter()!.value).toBeLessThan(grip - ROUTE.fumble / ROUTE.grip + 1e-9);
    expect(meter()!.value).toBeGreaterThan(grip - (ROUTE.fumble + 0.5) / ROUTE.grip);
    for (let i = 0; i < 12; i++) r.tick(100);
    expect([g.storySystem.rules().perch, b.active, r.ui.use]).toEqual([perchOf(2), false, null]); // no slide: where you were
    expect(eye()).toBeCloseTo(WALKING + perchOf(2).y, 6);
    // The look on the bare wall: a Use is nothing, and Kit says nothing.
    Object.assign(g.player, { yaw: 0, pitch: 0 });
    r.tick(100);
    say.mockClear();
    press();
    r.tick(100);
    expect(say).not.toHaveBeenCalled();
    // Under the journal the world is covered: no Use reaches the wall.
    look(2, 4);
    r.ui.journal.isOpen = true;
    press();
    r.tick(100);
    expect(say).not.toHaveBeenCalled();
    r.ui.journal.isOpen = false;
    // A thumb's look gets the wider aim for the lit mark: 20 degrees off it is a Reach on a phone and nothing with a mouse.
    const next = lookAt(2, 3);
    Object.assign(g.player, { yaw: next.yaw, pitch: next.pitch - 0.35 });
    r.tick(100);
    r.tick(100);
    expect(r.ui.use).toBeNull();
    r.control.touch = true;
    r.tick(100);
    r.tick(100);
    expect(r.ui.use).toEqual({ kind: 'story', use: 'wallReach', ...REACH_FOR });
  });

  test('a grip run out is a fall, not a death: the story\'s cut, the ground at the foot with the eye a walker\'s again, and nothing saved, caught or ended', () => {
    const { r, g, b, press, meter, up, eye } = climbRig();
    const start = vi.spyOn(b, 'start'), written = r.writes(), caught = g.run.caught;
    press();
    up(0, 2);
    for (let i = 0; i < 12; i++) r.tick(100);
    expect(eye()).toBeCloseTo(WALKING + perchOf(2).y, 6);
    for (let i = 0; i < 260 && !b.active; i++) r.tick(100); // hanging there until the arms give
    expect(start.mock.calls).toEqual([[0, expect.any(Function), null]]); // the story's cut, black at once (NG-3), no title
    expect([g.player.x, g.player.z, g.player.pitch, g.storySystem.rules().perch]).toEqual([site.x, site.z, 0, undefined]);
    b.finish();
    r.tick(100);
    expect([eye(), meter(), r.ui.use]).toEqual([WALKING, null, null]); // on the ground, winded: the route is shut for a breath
    expect([r.endings, r.deaths, r.writes(), g.run.caught, g.run.status]).toEqual([[], [], written, caught, 'playing']);
    // And the ground is the ground again: you walk off.
    g.player.yaw = Math.PI;
    for (let i = 0; i < 10; i++) {
      r.input.next = { forward: 1 };
      r.tick(100);
    }
    expect(g.player.z).toBeGreaterThan(site.z + 1);
  });

  test("NG-4: put somewhere else by another beat while on the wall, you are back on the perch at the next step and the climb goes on: the game holds you there before the story steps, which is why the route has no check for being moved away", () => {
    const cues: StoryCue[] = [];
    const other: Beat = { id: 'other', step: (_c, _i, out) => void out.push(...cues.splice(0)) };
    const { r, g, press, up, meter, eye } = climbRig({}, [other]);
    press();
    up(0, 2);
    for (let i = 0; i < 12; i++) r.tick(100);
    const grip = meter()!.value;
    cues.push({ kind: 'place', spot: { x: site.x + 20, z: site.z + 30, yaw: 1 } });
    r.tick(100);
    expect([g.player.x, g.player.z]).toEqual([site.x + 20, site.z + 30]); // the cue's own step
    r.tick(100);
    expect([g.player.x, g.player.z, g.storySystem.rules().perch]).toEqual([site.x, site.z, perchOf(2)]); // and the perch has you again
    expect(eye()).toBeCloseTo(WALKING + perchOf(2).y, 6);
    expect(meter()!.value).toBeCloseTo(grip - 0.2 / ROUTE.grip, 6); // the climb never stopped: the grip ran on through both steps
    expect([r.endings, r.deaths, r.ui.blackout.active]).toEqual([[], [], false]);
    up(2, 3);
    for (let i = 0; i < 12; i++) r.tick(100);
    expect(eye()).toBeCloseTo(WALKING + perchOf(3).y, 6);
  });

  test('NG-3: a fall, and dusk, are under the black from their first frame: the drop to the ground is never on show, and you land at the foot looking level', () => {
    for (const how of ['fall'] as const) { // dusk no longer brings you down (beta stage 05)
      const veil = { level: 0, set(v: number): void { this.level = v; }, caption(): void {} };
      fakes.black.make = () => new RealBlackout(veil);
      const { r, g, press, up, eye } = climbRig();
      const b = r.ui.blackout as unknown as RealBlackout;
      /** Each frame drawn: how high the eye is, and how black the veil over it. */
      const shown: { eye: number; veil: number }[] = [];
      const draw = r.renderer.render;
      r.renderer.render = () => {
        draw();
        shown.push({ eye: eye(), veil: veil.level });
      };
      press();
      up(0, 2);
      for (let i = 0; i < 12; i++) r.tick(100);
      expect([eye(), b.active], how).toEqual([WALKING + perchOf(2).y, false]);
      expect(g.player.pitch, how).toBeGreaterThan(0.5); // the look is up the wall
      shown.length = 0;
      for (let i = 0; i < 260 && !b.active; i++) r.tick(100); // hanging until the arms give, or the one step dusk takes
      expect(b.active, how).toBe(true);
      // The frame the fall is in: the eye is on the ground already, and it is drawn under a veil that is fully black.
      expect(shown.at(-1), how).toEqual({ eye: WALKING, veil: 1 });
      // Until the black lifts, no frame shows the ground through a veil part-way up; when it lifts you are at the foot, level.
      const fell = shown.length - 1;
      for (let i = 0; i < 40 && veil.level === 1; i++) r.tick(1000 / 60);
      for (const f of shown.slice(fell, -1)) expect(f, how).toEqual({ eye: WALKING, veil: 1 });
      expect(shown.slice(0, fell).every((f) => f.veil === 0 && f.eye > WALKING + 1), how).toBe(true); // and none before it
      expect([g.player.x, g.player.z, g.player.yaw, g.player.pitch], how).toEqual([site.x, site.z, site.yaw, 0]);
      for (let i = 0; i < 200 && b.active; i++) r.tick(1000 / 60);
      expect([b.active, veil.level, eye()], how).toEqual([false, 0, WALKING]);
      g.stop();
    }
  });

  test('dusk on the wall is nothing to the climb (beta stage 05: the ladder\'s 03:00 needs the night), and from the truck\'s seat there is no way onto it', () => {
    const { r, g, b, press, up } = climbRig();
    // Seated at the foot: the route's start is not hers to offer.
    expect(r.ui.use).toMatchObject({ use: 'climbWall' });
    const seated = vi.spyOn(g.truck, 'seated', 'get').mockReturnValue(true);
    Object.assign(g.player, { x: site.x, z: site.z, yaw: 0 });
    r.tick(100);
    expect((r.ui.use as Interaction | null)?.kind === 'story').toBe(false);
    seated.mockRestore();
    Object.assign(g.player, { x: site.x, z: site.z, yaw: 0 }); // out of the seat, at the foot again
    r.tick(100);
    expect(r.ui.use).toMatchObject({ use: 'climbWall' });
    press();
    up(0, 1);
    g.clock.jumpTo({ day: 3, phase: 'dusk', t: 1 });
    r.tick(100);
    expect([b.active, g.player.x, g.player.z, g.storySystem.rules().perch !== undefined]).toEqual([false, site.x, site.z, true]); // still on the wall
    expect([r.endings, r.deaths]).toEqual([[], []]);
  });
});

describe('third person', () => {
  /** A camera as Game placed it: copied, since the rig writes its own in place. */
  type Cam = { x: number; y: number; z: number; lookX: number; lookY: number; lookZ: number; fov: number };
  type Hand = { x: number; y: number; z: number };
  const near = (n: number, digits = 9) => expect.closeTo(n, digits);
  /** A camera's facing, as a Player's yaw, and its down-angle, from where it is and what it looks at. */
  const yawOf = (c: Cam): number => Math.atan2(c.lookX - c.x, -(c.lookZ - c.z));
  const downOf = (c: Cam): number => Math.atan2(c.y - c.lookY, Math.hypot(c.x - c.lookX, c.z - c.lookZ));
  /** Whether the player's body is drawn: its figure's root (the group's child that is not the face layer) shown. */
  const bodyShown = (g: Game): boolean => g.you.children.some((o) => o !== g.you.faces.mesh && o.visible);

  /**
   * A New Game in `view` (third by default) with the people's kit in (or `characters`) and its figures ready (the
   * figuresReady getter, spied: `ready`), after a task for the kit to land; the scene kit's placeCamera and mountLantern
   * recorded (copies), placeEye spied. `settings` is the run's own: a test flips the view by writing it. The screen is
   * 16:9 (`aspect` to change it), where a third-person talk or scene frame keeps its own fov (R26 widens it on narrower).
   */
  async function thirdRun(over: { view?: Settings['view']; characters?: Promise<unknown>; ready?: boolean; aspect?: number; save?: SaveData } = {}) {
    const ready = vi.spyOn(PeopleSystem.prototype, 'figuresReady', 'get').mockReturnValue(over.ready ?? true);
    onTestFinished(() => ready.mockRestore());
    const settings: Settings = { ...SETTINGS, view: over.view ?? 'third' };
    const r = rig({ settings, characters: over.characters ?? Promise.resolve(peopleKit()), save: over.save });
    await new Promise((go) => setTimeout(go, 0));
    const g = r.game, cams: Cam[] = [], hands: (Hand | null)[] = [];
    g.view.camera.aspect = over.aspect ?? 16 / 9;
    const placeCamera = vi.fn((c: Cam) => void cams.push({ ...c }));
    const mountLantern = vi.fn((h: Hand | null) => void hands.push(h && { ...h }));
    Object.assign(g.view, { placeCamera, mountLantern, dimLights() {} });
    const eyes = vi.spyOn(g.view, 'placeEye');
    return { r, g, settings, cams, hands, eyes, ready };
  }

  /**
   * The middle of a Yard cell whose box query (liveBoxSource, as the chase makes it) holds nothing: no wall, door or
   * prop near enough to cut the chase's arm, or the talk's, from there whichever way it points.
   */
  function openSpot(g: Game): { x: number; z: number } {
    const boxes = liveBoxSource(g.world, g.clock.timePoint(), 0);
    const cell = SECTOR_OF_CELL.findIndex((_, c) => {
      if (!isYard(c)) return false;
      const m = cellCenter(c);
      return boxes(m.x, m.z).length === 0;
    });
    expect(cell).toBeGreaterThanOrEqual(0);
    const m = cellCenter(cell);
    return { x: m.x, z: m.z };
  }

  /** A third-person run (thirdRun) with the player at an open spot (openSpot), facing `yaw`, level. */
  async function openRun(yaw = 0, over: Parameters<typeof thirdRun>[0] = {}) {
    const run = await thirdRun(over);
    const at = openSpot(run.g);
    Object.assign(run.g.player, { x: at.x, z: at.z, yaw, pitch: 0 });
    return { ...run, at };
  }

  // fix/lantern-near-wall: a step from a maze wall at night, the lantern lit, the screen went white (first person) or a
  // white blot hung round you (third): the light sat 0.35 m from the wall, its inverse-square falloff ~70x the light at 3 m.
  test("a lit lantern half a metre from a maze wall: its light is held LANTERN_NEAR clear, first and third person; unlit, it is on the camera as ever", async () => {
    const { r, g, settings, hands } = await thirdRun({ view: 'first' });
    // The kit's eye where the player stands (the fake's placeEye moves nothing): the camera-held lantern is read off it.
    vi.spyOn(g.view, 'placeEye').mockImplementation((p: { x: number; z: number; yaw: number }) => {
      g.view.camera.position.set(p.x, 1.6, p.z);
      g.view.camera.rotation.set(0, -p.yaw, 0);
    });
    r.tick(0);
    g.clock.jumpTo(night(1, 30));
    r.tick();
    const walls = wallsAt(g.world, g.clock.timePoint(), g.run);
    const cell = SECTOR_OF_CELL.findIndex((_, c) => !isYard(c) && !canPass(walls, c, 'N') && canPass(walls, c, 'S') && canPass(walls, c + CONFIG.GRID, 'S'));
    expect(cell).toBeGreaterThanOrEqual(0);
    const m = cellCenter(cell), face = m.z - WALL_FACE;
    Object.assign(g.player, { x: m.x, z: face + 0.5, yaw: 0, pitch: 0 });
    g.night.lanternOn = true;
    for (const view of ['first', 'third'] as const) {
      settings.view = view;
      Object.assign(g.player, { x: m.x, z: face + 0.5, yaw: 0, pitch: 0 });
      r.tick();
      r.tick();
      const h = hands.at(-1)!;
      expect(h).not.toBeNull();
      // Was 0.35 m from the wall (the hand, or LANTERN_AT on the eye): now as far as LANTERN_NEAR, or dimmed for what it lacks.
      const back = h.z - face, scale = (h as unknown as { scale: number }).scale;
      expect(back).toBeGreaterThan(0.35);
      expect(scale / back ** 2).toBeLessThanOrEqual(1 / CONFIG.LANTERN_NEAR ** 2 + 1e-9);
      expect(Math.abs(h.x - m.x)).toBeLessThan(0.5); // straight back from the wall, not off to a side
    }
    // Three metres off, third person throws it down the path, short of the wall by LANTERN_SIDE.
    Object.assign(g.player, { x: m.x, z: face + 3, yaw: 0, pitch: 0 });
    r.tick();
    r.tick();
    const far = hands.at(-1)!;
    expect(far.z).toBeLessThan(g.rig.hand.z - 1);
    expect(far.z - face).toBeGreaterThanOrEqual(CONFIG.LANTERN_SIDE);
    // First person has it on the lantern itself, at its own strength, as before.
    settings.view = 'first';
    r.tick();
    r.tick();
    expect(hands.at(-1)).toMatchObject({ scale: 1 });
    expect(hands.at(-1)!.z - face).toBeGreaterThan(CONFIG.LANTERN_NEAR);
    settings.view = 'third';
    // Put out, first person: back on the camera once, and left there.
    g.night.lanternOn = false;
    settings.view = 'first';
    r.tick();
    r.tick();
    expect(hands.at(-1)).toBeNull();
    const n = hands.length;
    r.tick();
    expect(hands.length).toBe(n);
  });

  test('view first is as today: placeEye every frame, mountLantern never, the figure hidden', async () => {
    const { r, g, cams, hands, eyes, at } = await openRun(0, { view: 'first' });
    expect(g.you.ready).toBe(true); // the figure is built: first person never shows it
    expect(g.you.parent).toBe(g.view.scene);
    r.tick(0);
    for (let i = 0; i < 5; i++) r.tick();
    r.input.next = { forward: 1, orbitHeld: true, lookDX: 40 }; // right held is nothing in first person
    r.tick();
    expect(g.player.z).toBeLessThan(at.z);
    expect(g.player.yaw).toBeCloseTo(40 * LOOK_RATE, 12);
    expect(eyes).toHaveBeenCalledTimes(7);
    expect(cams).toEqual([]);
    expect(hands).toEqual([]);
    expect(bodyShown(g)).toBe(false);
    expect(g.you.faces.mesh.visible).toBe(false);
  });

  // Beta 15c: below in `_cut/` the chase's arm met no wall (Game.boxesAt asked the maze's), so where the way behind you
  // is rock (the lift's foot, the heart room's far end, a dead end) the camera stood out in it and the frame was black.
  test("below, `_cut/`'s own walls cut the chase's arm: the camera never stands past a cave wall", async () => {
    const { r, g, cams } = await thirdRun();
    const at = burrowStart(), boxes = burrowBoxes(at.x, at.z);
    const crosses = (x: number, z: number): boolean => {
      for (let i = 1; i <= 200; i++) {
        const u = i / 200, px = at.x + (x - at.x) * u, pz = at.z + (z - at.z) * u;
        if (boxes.some((b) => px > b.minX && px < b.maxX && pz > b.minZ && pz < b.maxZ)) return true;
      }
      return false;
    };
    expect(crosses(at.x, at.z + 3.2)).toBe(true); // the full arm, straight back (south), would go through the rock
    Object.assign(g.player, { x: at.x, z: at.z, yaw: at.yaw, pitch: 0 });
    r.tick(0);
    for (let i = 0; i < 5; i++) r.tick();
    expect(isBelow(g.player.x, g.player.z)).toBe(true);
    const cam = cams.at(-1)!;
    expect(cam.z).toBeGreaterThan(at.z); // behind you
    expect(crosses(cam.x, cam.z)).toBe(false);
  });

  test('the chase stays below the lab lighting and cables on the walk from the lift to the first bed', async () => {
    const { r, g, cams } = await thirdRun();
    const at = burrowStart();
    Object.assign(g.player, at, { pitch: -0.12 }); // the look from the button, carried through the ride
    r.tick(0);
    for (let i = 1; i <= 50; i++) {
      g.player.z = at.z - i * 0.25;
      r.tick();
    }
    expect(cams.length).toBe(51);
    expect(cams.at(-1)!.z).toBeCloseTo(at.z - 12.5 + ARM * Math.cos(13 * Math.PI / 180 + 0.12), 4);
    for (const cam of cams) {
      expect(cam.y).toBeLessThan(2.58);
      expect(cam.y).toBeGreaterThan(CONFIG.PLAYER.eye);
    }
  });

  test('the lift deck supports both views, the body and its hand without moving the player horizontally', async () => {
    const { r, g, settings, cams, hands, eyes } = await thirdRun();
    g.story.lift.chain = 'none';
    Object.assign(g.player, LIFT_SPOT, { yaw: 0, pitch: 0 });
    r.tick(0);
    r.tick();
    expect(g.player).toMatchObject(LIFT_SPOT);
    const root = g.you.children.find((o) => o !== g.you.faces.mesh)!;
    expect(root.position.y).toBeCloseTo(0.42);
    expect(hands.at(-1)!.y).toBeCloseTo(CONFIG.CHASE.lantern.up + 0.42);
    expect(cams.at(-1)!.lookY).toBeCloseTo(PIVOT_Y + 0.42);
    settings.view = 'first';
    r.tick();
    expect(eyes.mock.calls.at(-1)![3]).toBeCloseTo(CONFIG.PLAYER.eye + 0.42);
    g.player.z += LIFT.hatch + CONFIG.PLAYER.radius;
    r.tick();
    expect(eyes.mock.calls.at(-1)![3]).toBeCloseTo(CONFIG.PLAYER.eye);
  });

  test('third person places the chase behind the player and hangs the lantern at the hand', async () => {
    const { r, g, cams, hands, eyes, at } = await openRun();
    r.tick(0);
    r.tick();
    expect(eyes).not.toHaveBeenCalled();
    expect(cams).toHaveLength(2);
    // Task 3's first pose, from the player's spot: 3.2 m back flat, 2.65 m up, looking at the pivot over the head.
    expect(cams[1]).toEqual({ x: near(at.x), y: near(2.65), z: near(at.z + 3.2), lookX: near(at.x), lookY: near(PIVOT_Y), lookZ: near(at.z), fov: VIEW_FOV });
    // The lantern at the right hand of a body facing north: 0.25 m right, 1.0 m up, 0.15 m ahead; every frame.
    expect(hands).toHaveLength(2);
    expect(hands[1]).toEqual({ x: near(at.x + 0.25), y: near(1), z: near(at.z - 0.15) });
    // The body stands at the player's feet, shown.
    expect(bodyShown(g)).toBe(true);
    const root = g.you.children.find((o) => o !== g.you.faces.mesh)!;
    expect(root.position.toArray()).toEqual([at.x, 0, at.z]);
  });

  test('a switch applies on the next frame, both ways', async () => {
    const { r, g, settings, cams, hands, eyes, at } = await openRun();
    r.tick(0);
    r.tick();
    expect([cams.length, eyes.mock.calls.length]).toEqual([2, 0]);
    settings.view = 'first';
    r.tick();
    expect([cams.length, eyes.mock.calls.length]).toEqual([2, 1]); // the eye, on the next frame
    expect(hands.slice(2)).toEqual([null]); // the lantern back on the camera, once
    expect(bodyShown(g)).toBe(false);
    r.tick();
    r.tick();
    expect([cams.length, eyes.mock.calls.length, hands.length]).toEqual([2, 3, 3]); // and never again
    g.player.yaw = 1.2; // turned while in first person
    settings.view = 'third';
    r.tick();
    expect([cams.length, eyes.mock.calls.length]).toEqual([3, 3]);
    expect(g.rig.bodyYaw).toBeCloseTo(1.2, 12); // the body facing the player's yaw, the chase behind it
    expect(cams[2]).toMatchObject({ x: near(at.x - 3.2 * Math.sin(1.2)), y: near(2.65), z: near(at.z + 3.2 * Math.cos(1.2)) });
    expect(hands.at(-1)).not.toBeNull();
    expect(bodyShown(g)).toBe(true);
  });

  test("the yard's grass stands round you while the chase camera draws, and round the camera in first person and once the run is freed", async () => {
    const { r, g, settings, at } = await openRun();
    // The yard's grass as the base builds it, drawn from the chase camera's place: 3.2 m behind you.
    const grass = buildGrass(new Surfaces('high', null), true), eye = ((grass.material as THREE.Material).userData.grass as GrassUniforms).uEye.value;
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(at.x, 2.65, at.z + 3.2);
    cam.updateMatrixWorld(true);
    const draw = (): number[] => {
      grass.onBeforeRender({} as THREE.WebGLRenderer, new THREE.Scene(), cam, grass.geometry, grass.material as THREE.Material, null as unknown as THREE.Group);
      return [eye.x, eye.y];
    };
    const own = [cam.matrixWorld.elements[12], cam.matrixWorld.elements[14]];
    r.tick(0);
    r.tick();
    expect(draw()).toEqual([g.player.x, g.player.z]);
    g.player.x += 1.5; // you walk: the tiles go with you, frame by frame
    r.tick();
    expect(draw()).toEqual([g.player.x, g.player.z]);
    settings.view = 'first';
    r.tick();
    expect(draw()).toEqual(own); // the camera is your eye there: its own place, as it always was
    settings.view = 'third';
    r.tick();
    expect(draw()).toEqual([g.player.x, g.player.z]);
    g.dispose();
    expect(draw()).toEqual(own);
  });

  test('your feet are at a run only while you sprint (R33): the walk plays the jog clip, so the clip does not say', async () => {
    const { r, g } = await openRun();
    const feet = vi.spyOn(g.you, 'feet');
    r.tick(0);
    r.tick();
    const runs = (): unknown[] => feet.mock.calls.map((c) => c[1]);
    for (const [sprint, want] of [[false, false], [true, true], [false, false]] as const) {
      feet.mockClear();
      for (let i = 0; i < 5; i++) {
        r.input.next = { forward: 1, sprint };
        r.tick();
      }
      expect(g.player.noisy).toBe(want);
      expect(runs(), `sprint ${sprint}`).toEqual([want, want, want, want, want]);
    }
  });

  test("at a duty's work your body does the work, turned to the thing worked at; walking, a talk and first person show none, and your own facing stays the camera's", async () => {
    const { r, g, settings, at } = await openRun();
    const update = vi.spyOn(g.you, 'update');
    /** The work and its moment the figure was last given, how much it was told, and the facing. */
    const given = (): unknown[] => update.mock.calls.at(-1)!.slice(7, 9);
    const told = (): number => update.mock.calls.at(-1)!.length;
    const faced = (): number => update.mock.calls.at(-1)![3];
    r.tick(0);
    r.tick();
    expect(given()).toEqual([null, 0]); // no task: nothing, as it ever was
    expect(faced()).toBe(0);
    // Something in your hand (the duty's carried, R8), drawn there or not, is none of the figure's business (R40): you
    // walk, jog and sprint with it as with none, so the figure is told the work and its moment, and nothing past them.
    expect(told()).toBe(9);
    const carried = vi.spyOn(g.duties, 'carried', 'get').mockReturnValue('bowl');
    vi.spyOn(g.heldThings, 'has').mockImplementation((id) => id === 'bowl');
    r.tick();
    expect(told()).toBe(9);
    carried.mockReturnValue(null);
    r.tick();
    expect(told()).toBe(9);
    // A task's work heard (the duty system's own reading, stood in for): the thing worked at is 3 m east of you.
    const working = vi.spyOn(g.duties, 'working', 'get').mockReturnValue('pound');
    vi.spyOn(g.duties, 'workTime', 'get').mockReturnValue(0.5);
    const spot = vi.spyOn(g.duties, 'workSpot', 'get').mockReturnValue({ x: at.x + 3, z: at.z });
    r.tick();
    expect(given()).toEqual(['pound', 0.5]); // from the first frame
    expect(faced()).toBeGreaterThan(0); // and turning to it at the body's own rate, not at once
    expect(faced()).toBeLessThan(Math.PI / 2);
    for (let i = 0; i < 30; i++) r.tick();
    expect(faced()).toBeCloseTo(Math.PI / 2, 9); // east
    expect(g.rig.bodyYaw).toBeCloseTo(Math.PI / 2, 9);
    expect(g.player.yaw).toBe(0); // your own facing is the camera's still
    expect(bodyShown(g)).toBe(true);
    // Standing on the thing itself: no way to face, the body keeps its own.
    spot.mockReturnValue({ x: at.x + 0.1, z: at.z });
    for (let i = 0; i < 5; i++) r.tick();
    expect(given()).toEqual(['pound', 0.5]);
    expect(faced()).toBeCloseTo(Math.PI / 2, 9);
    spot.mockReturnValue({ x: at.x, z: at.z + 3 }); // south of you now
    for (let i = 0; i < 30; i++) r.tick();
    expect(Math.abs(faced())).toBeCloseTo(Math.PI, 9);
    // A work that bends to the ground, hard against something solid in the way it would face: the body bends beside it,
    // a quarter turn off, where a work done standing faces it. (The thing is north now, ahead of you: the chase is clear.)
    const way = (): number[] => [Math.sin(faced()), -Math.cos(faced())]; // the way the body faces, as (x, z)
    spot.mockReturnValue({ x: at.x, z: at.z - 3 });
    const wall = { minX: -500, maxX: 500, minZ: g.player.z - 3, maxZ: g.player.z - 0.5, line: 'x' as const, moving: false };
    const boxes = vi.spyOn(g as unknown as { boxesAt(): unknown[] }, 'boxesAt').mockReturnValue([wall]);
    for (let i = 0; i < 30; i++) r.tick();
    expect(given()[0]).toBe('pound');
    expect(way()).toEqual([near(0), near(-1)]); // pound: at the wall
    working.mockReturnValue('tend');
    for (let i = 0; i < 30; i++) r.tick();
    expect(given()[0]).toBe('tend');
    expect(Math.abs(way()[0])).toBeCloseTo(1, 9); // tend: along it
    expect(way()[1]).toBeCloseTo(0, 9);
    boxes.mockRestore();
    for (let i = 0; i < 30; i++) r.tick();
    expect(way()).toEqual([near(0), near(-1)]); // nothing in the way: to the thing itself
    working.mockReturnValue('pound');
    // Walking: the gait's frame, the body turned the way it walks.
    r.input.next = { forward: 1 };
    r.tick();
    expect(given()[0]).toBeNull();
    r.tick();
    expect(given()[0]).toBe('pound'); // standing again
    // In a talk the body is the talk's: no work shown though one is still read.
    const talk = vi.spyOn(g.peopleSystem, 'talkSpot', 'get').mockReturnValue({ x: at.x + 1.5, z: at.z });
    r.tick();
    expect(given()[0]).toBeNull();
    talk.mockReturnValue(null);
    r.tick();
    expect(given()[0]).toBe('pound');
    // First person: the figure is given none, and stays hidden.
    settings.view = 'first';
    r.tick();
    expect(given()[0]).toBeNull();
    expect(bodyShown(g)).toBe(false);
    settings.view = 'third';
    r.tick();
    expect(given()).toEqual(['pound', 0.5]);
    // The work over: the body turns back to the camera's facing, as it does standing.
    working.mockReturnValue(null);
    for (let i = 0; i < 40; i++) r.tick();
    expect(given()[0]).toBeNull();
    expect([Math.sin(faced()), Math.cos(faced())]).toEqual([near(0), near(1)]);
  });

  /** A kit that lands when `land` is called: your body's, and the people's. */
  function slowKit(): { characters: Promise<CharacterKit>; land: () => Promise<void> } {
    let go!: (k: CharacterKit) => void;
    const characters = new Promise<CharacterKit>((resolve) => (go = resolve));
    return { characters, land: async () => { go(peopleKit()); await new Promise((t) => setTimeout(t, 0)); } };
  }

  test('in third person the chase is placed from the first frame while your body loads, and the body appears once in: never a first-person frame (R27)', async () => {
    // Continue (a save past the opening) in third person, the kit still loading.
    const past = startSave(5);
    setFlag(past.people, mission('trailer'), 1);
    const kit = slowKit();
    const { r, g, cams, hands, eyes, ready } = await thirdRun({ characters: kit.characters, ready: false, save: past });
    r.tick(0);
    r.tick();
    expect(g.you.ready).toBe(false);
    expect([cams.length, eyes.mock.calls.length]).toEqual([2, 0]); // the chase from frame one, never the eye
    expect(cams[0].lookY).toBeCloseTo(PIVOT_Y, 9);
    expect(hands).toHaveLength(2); // the lantern at the hand, as third person hangs it
    expect(hands.every((h) => h !== null)).toBe(true);
    expect(bodyShown(g)).toBe(false); // no body yet
    // Your figure built, the people's compile not settled: still the chase, the body still away.
    await kit.land();
    r.tick();
    expect(g.you.ready).toBe(true);
    expect(bodyShown(g)).toBe(false);
    // In: the body appears where it stands, and the frames go on as they were.
    ready.mockReturnValue(true); // the people's compile settled
    r.tick();
    expect(bodyShown(g)).toBe(true);
    for (let i = 0; i < 5; i++) r.tick();
    expect([cams.length, eyes.mock.calls.length]).toEqual([9, 0]);
  });

  test('a failed kit, one without your body, or one not in by its deadline draws first person; a body coming after the deadline brings third person back (R27)', async () => {
    // The kit failed: first person from the first frame, for the run.
    const failed = await thirdRun({ characters: Promise.reject(new Error('the kit failed to load')) });
    failed.r.tick(0);
    for (let i = 0; i < 3; i++) failed.r.tick();
    expect(failed.g.you.ready).toBe(false);
    expect([failed.eyes.mock.calls.length, failed.cams.length, failed.hands.length]).toEqual([4, 0, 0]);
    failed.g.stop();
    // A kit that came without the player's bodies: the same.
    const bare = await thirdRun({ characters: Promise.resolve({ ...peopleKit(), bodies: new Map() }) });
    bare.r.tick(0);
    bare.r.tick();
    expect([bare.eyes.mock.calls.length, bare.cams.length]).toEqual([2, 0]);
    bare.g.stop();
    // A kit still loading: the chase until COMPILE_DEADLINE_MS of page time from the run's first frame, then first person.
    const kit = slowKit();
    const late = await thirdRun({ characters: kit.characters });
    late.r.tick(0);
    late.r.tick(COMPILE_DEADLINE_MS - 20);
    expect([late.cams.length, late.eyes.mock.calls.length]).toEqual([2, 0]);
    late.r.tick(20);
    late.r.tick();
    expect([late.cams.length, late.eyes.mock.calls.length]).toEqual([2, 2]);
    expect(late.hands.at(-1)).toBeNull(); // the lantern back on the camera
    // It lands after all: third person again, the body shown.
    await kit.land();
    late.r.tick();
    expect([late.cams.length, late.eyes.mock.calls.length]).toEqual([3, 2]);
    expect(bodyShown(late.g)).toBe(true);
  });

  test('a New Game in third person waits black for your body before an opening with a third track starts; past the deadline it starts without; in first person nothing waits; Found as written, with none, never waits (R27; adapted from the trailer: Found is lent a stand-in third track)', { timeout: 20_000 }, async () => {
    fakes.story.make = withFound; // the story as in real play: Found opens a New Game
    // The cage trailer had a third track and is gone; Found has none (R29), so it is lent one here: you where you stand,
    // the chase's camera behind you.
    const found = SCENES.found!;
    SCENES.found = { ...found, third: { you: [{ t: 0, at: { ref: 'player', up: 0 } }], camera: [{ t: 0, eye: { ref: 'player', fwd: -3.2, up: 2.65 }, look: { ref: 'player', up: PIVOT_Y } }] } };
    onTestFinished(() => void (SCENES.found = found));
    /** What each frame drawn shows over the world: the overlay's fade at 1 is black; and whether Found plays. */
    const watch = (g: Game): string[] => {
      const seen: string[] = [];
      let up: { fade: number; filming: boolean } | null = null;
      const host = g as unknown as { showScene(f: { fade: number; filming: boolean }): void; hideScene(): void; handBackFade(l: number): void };
      vi.spyOn(host, 'showScene').mockImplementation((f) => void (up = f));
      vi.spyOn(host, 'hideScene').mockImplementation(() => void (up = null));
      vi.spyOn(host, 'handBackFade').mockImplementation(() => {});
      Object.assign(g.view, { draw: () => void seen.push(up === null ? 'world' : up.fade === 1 ? (up.filming ? 'scene black' : 'black') : up.filming ? 'scene' : `fade ${up.fade}`) });
      return seen;
    };
    /** The first frames: the pointer lock not yet taken (nothing steps), then `n` frames of play `ms` apart. */
    const play = (r: ReturnType<typeof rig>, n: number, ms = 1000 / 60) => {
      r.control.pause = 'focus';
      r.tick(0);
      r.tick();
      r.control.pause = null;
      for (let i = 0; i < n; i++) r.tick(ms);
    };
    // A slow kit: Found is cued on the first step, and waits; every frame black, nothing opens under it (R17).
    const kit = slowKit();
    const slow = await thirdRun({ characters: kit.characters, ready: false }), seen = watch(slow.g);
    play(slow.r, 30);
    expect(slow.g.cutscene.playingId).toBeNull();
    expect(slow.g.cutscene.openingBlack).toBe(true);
    expect(seen).toEqual(Array(32).fill('black'));
    // The body in: Found starts on the next step, on its own black, and films you in it.
    await kit.land();
    slow.ready.mockReturnValue(true);
    slow.r.tick();
    expect(slow.g.cutscene.playingId).toBe('found');
    expect(seen.at(-1)).toBe('scene black');
    for (let i = 0; i < 5; i++) slow.r.tick();
    expect(bodyShown(slow.g)).toBe(true);
    slow.g.stop();
    // A kit that never comes: black until the deadline, then Found starts, filmed first person.
    const never = await thirdRun({ characters: new Promise(() => {}) }), seenNever = watch(never.g);
    play(never.r, 9, 1000);
    expect(never.g.cutscene.playingId).toBeNull();
    expect(seenNever.every((s) => s === 'black')).toBe(true);
    never.r.tick(1000);
    never.r.tick();
    expect(never.g.cutscene.playingId).toBe('found');
    never.r.tick();
    expect(bodyShown(never.g)).toBe(false); // filmed first person: no body
    expect(never.hands.at(-1)).toBeNull(); // the lantern back on the camera since the deadline
    never.g.stop();
    // First person with a slow kit: Found starts on the first step of play, as ever.
    const first = await thirdRun({ view: 'first', characters: new Promise(() => {}) }), seenFirst = watch(first.g);
    play(first.r, 1);
    expect(first.g.cutscene.playingId).toBe('found');
    expect(seenFirst).toEqual(['black', 'black', 'scene black']);
    first.g.stop();
    // Found as written, with no third track: in third person with a slow kit it too starts on the first step of play.
    SCENES.found = found;
    const plain = await thirdRun({ characters: new Promise(() => {}), ready: false }), seenPlain = watch(plain.g);
    play(plain.r, 1);
    expect(plain.g.cutscene.playingId).toBe('found');
    expect(seenPlain).toEqual(['black', 'black', 'scene black']);
  });

  test('right held stops you: sprint off, crouch kept, movement and look ignored (Review Focus 2)', async () => {
    const { r, g, cams } = await openRun();
    const p = g.player;
    r.tick(0);
    r.input.next = { forward: 1, sprint: true };
    r.tick();
    expect(p.noisy).toBe(true); // sprinting
    let was = { x: p.x, z: p.z, yaw: p.yaw, pitch: p.pitch };
    r.input.next = { forward: 1, sprint: true, orbitHeld: true, lookDX: 100, lookDY: -30 };
    r.tick();
    expect(p).toMatchObject({ ...was, noisy: false }); // stood still, the sprint over, the look not the player's
    // The look went to the orbit instead: the camera swung round you, and down-angle less (the drag up looks up).
    expect(yawOf(cams.at(-1)!)).toBeCloseTo(100 * LOOK_RATE, 9);
    expect(downOf(cams.at(-1)!)).toBeCloseTo((CONFIG.CHASE.down * Math.PI) / 180 - 30 * LOOK_RATE, 9);
    r.input.next = { crouch: true };
    r.tick();
    expect(p.crouched).toBe(true);
    was = { x: p.x, z: p.z, yaw: p.yaw, pitch: p.pitch };
    r.input.next = { forward: 1, sprint: true, orbitHeld: true }; // Shift would stand you up: not while right is held
    r.tick();
    expect(p).toMatchObject({ ...was, crouched: true, noisy: false });
    r.input.next = { forward: 1 }; // let go of right
    r.tick();
    expect(p.z).toBeLessThan(was.z);
    expect(p.crouched).toBe(true);
  });

  test('walking right turns the body toward the right at 12 rad/s while the player\'s yaw stays the camera\'s', async () => {
    const { r, g, cams } = await openRun(0.3);
    r.tick(0);
    r.tick();
    expect(g.rig.bodyYaw).toBeCloseTo(0.3, 12);
    r.input.next = { strafe: 1 };
    r.tick(); // 1/60 s: 0.2 rad of the quarter turn
    expect(g.rig.bodyYaw).toBeCloseTo(0.3 + 12 / 60, 9);
    expect(g.player.yaw).toBe(0.3);
    expect(yawOf(cams.at(-1)!)).toBeCloseTo(0.3, 9); // the camera stays behind the player's facing
    for (let i = 0; i < 10; i++) {
      r.input.next = { strafe: 1 };
      r.tick();
    }
    expect(g.rig.bodyYaw).toBeCloseTo(0.3 + Math.PI / 2, 9); // there, and never past it
    expect(g.player.yaw).toBe(0.3);
    for (let i = 0; i < 10; i++) r.tick(); // standing: back to the camera's facing
    expect(g.rig.bodyYaw).toBeCloseTo(0.3, 9);
  });

  test('hidden in the vines is first person with the body hidden; stepping out brings the chase back', async () => {
    const { r, g, cams, hands, eyes } = await openRun();
    r.tick(0);
    r.tick();
    expect([cams.length, eyes.mock.calls.length]).toEqual([2, 0]);
    g.night.hide(0, g.player);
    r.tick();
    expect([cams.length, eyes.mock.calls.length]).toEqual([2, 1]);
    expect(hands.at(-1)).toBeNull(); // the lantern back on the camera
    expect(bodyShown(g)).toBe(false);
    r.input.next = { orbitHeld: true, lookDX: 20 }; // no orbit in the vines: the look is the eye's, as today
    const yaw = g.player.yaw;
    r.tick();
    expect(g.player.yaw).toBeCloseTo(yaw + 20 * LOOK_RATE, 12);
    expect([cams.length, eyes.mock.calls.length, hands.length]).toEqual([2, 2, 3]);
    g.night.stepOut(g.player, () => []);
    const at = openSpot(g); // somewhere open, so nothing behind cuts the arm in
    Object.assign(g.player, { x: at.x, z: at.z });
    r.tick();
    expect([cams.length, eyes.mock.calls.length]).toEqual([3, 2]);
    expect(bodyShown(g)).toBe(true);
    expect(g.rig.bodyYaw).toBeCloseTo(g.player.yaw, 12); // the chase as new, behind you
    expect(hands.at(-1)).not.toBeNull();
  });

  /** The talk's two-shot from the side for you at (x, z) and the partner at (qx, qz): on your right (side 1) or left (−1), as R16 places it. */
  const twoShot = (x: number, z: number, qx: number, qz: number, side: 1 | -1): Cam => {
    const len = Math.hypot(qx - x, qz - z), dx = (qx - x) / len, dz = (qz - z) / len, mx = (x + qx) / 2, mz = (z + qz) / 2;
    const { dist, angle, lookUp } = CONFIG.CHASE.talk, a = (angle * Math.PI) / 180, back = dist * Math.cos(a), aside = dist * Math.sin(a) * side;
    return { x: near(mx - dx * back - dz * aside), y: CONFIG.PLAYER.eye, z: near(mz - dz * back + dx * aside), lookX: near(mx), lookY: lookUp, lookZ: near(mz), fov: VIEW_FOV };
  };
  /** Moves the open talk's partner spot (the talk's own, as it opened) to (x, z): where the framing is measured from. */
  const partnerAt = (g: Game, x: number, z: number): void => void Object.assign((g.peopleSystem as unknown as { talk: { x: number; z: number } }).talk, { x, z });

  test('in third person a talk is framed from the side and its look is measured from the eye (Review Focus 5, R16)', async () => {
    const { r, g, cams, at } = await openRun();
    r.tick(0);
    r.tick();
    const arm = g.rig.arm;
    const pose = g.peopleSystem.poses.find((p) => p.id !== 'sol' && p.activity !== 'hurt' && p.onStage)!;
    expect(g.peopleSystem.use({ kind: 'talk', npc: pose.id }, { tp: g.clock.timePoint() } as StepFrame)).toBe(true);
    r.control.pause = 'talk';
    for (let i = 0; i < 4; i++) r.tick(100); // the look's ease, on real seconds
    // From the eye (1.7 m), the centre of the fitted face 0.15 m nearer than the feet.
    const along = Math.max(Math.hypot(pose.x - at.x, pose.z - at.z) - 0.15, 0.15);
    const look = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, Math.atan2(EYE_LINE.stand - CONFIG.PLAYER.eye, along)));
    expect(g.player.pitch).toBeCloseTo(look, 9);
    // The two-shot from the side (nothing near this open spot, so on your right): 2.0 m from the midpoint between you,
    // 55° off your line behind you, at the eye, on the midpoint 1.2 m up.
    expect(cams.at(-1)).toEqual(twoShot(at.x, at.z, pose.x, pose.z, 1));
    expect(g.rig.bodyYaw).toBeCloseTo(Math.atan2(pose.x - at.x, -(pose.z - at.z)), 9); // turned to them
    expect(bodyShown(g)).toBe(true);
    expect(g.rig.arm).toBe(arm); // the chase's own arm left as it was
    g.peopleSystem.endTalk();
    r.control.pause = null;
    r.tick();
    expect(cams.at(-1)!.lookY).toBeCloseTo(PIVOT_Y, 9); // the chase again
  });

  test('a frame drawn from the chase camera hands the people\'s view its place, and first person none, so only third person passes through people, their name tags with them (R19)', async () => {
    for (const view of ['third', 'first'] as const) {
      const { r, g, at } = await openRun(0, { view });
      // The camera moved as the real kit moves it (this fake kit, and thirdRun, only record the poses): the place a frame
      // is drawn from, the chase's or the eye.
      const camera = g.view.camera;
      Object.assign(g.view, {
        placeCamera: (c: Cam) => void camera.position.set(c.x, c.y, c.z),
        placeEye: (p: { x: number; z: number; yaw: number }, _shake: number, _s: number, eye: number) =>
          void camera.position.set(p.x, eye, p.z),
      });
      const update = vi.spyOn(g.peopleSystem.view, 'update');
      g.player.pitch = 0.5; // looking up: in third person the chase swings down to its clamp, under a head's height
      r.tick(0);
      r.tick();
      const chaseAt = update.mock.calls.at(-1)![5];
      const cam = camera.position.clone();
      if (view === 'third') {
        expect(chaseAt, view).toBe(camera.position);
        expect(cam.y).toBeLessThan(CONFIG.CHASE.headTop + HIDE_OVER_HEAD);
        expect(Math.hypot(cam.x - at.x, cam.z - at.z)).toBeGreaterThan(2); // behind you
      } else {
        expect(chaseAt, view).toBeNull();
        expect(cam.toArray()).toEqual([at.x, CONFIG.PLAYER.eye, at.z]); // the eye
      }
      camera.lookAt(at.x, 1.5, at.z - 10); // facing north, over your head or from it
      // Rook where the camera stands, Kit off to the side ahead of it; both met, so both may have a name tag.
      for (const id of ['rook', 'kit'] as const) setFlag(g.people, `met.${id}`, 1);
      g.peopleSystem.stage('scene', [
        { id: 'rook', x: cam.x + 0.2, z: cam.z, yaw: 0, motion: 'idle' },
        { id: 'kit', x: cam.x + 1.5, z: cam.z - 2, yaw: 0, motion: 'idle' },
      ]);
      r.tick();
      const drawn = (id: NpcId) => g.peopleSystem.view.figure(id)!.root.visible;
      const tagged = (id: NpcId) => (g as unknown as { tagged(id: NpcId): boolean }).tagged(id);
      expect([drawn('rook'), tagged('rook')], view).toEqual(view === 'third' ? [false, false] : [true, true]);
      expect([drawn('kit'), tagged('kit')], view).toEqual([true, true]);
      g.stop();
    }
  });

  test('touch mode: the chase is on, and nothing orbits', async () => {
    const { r, g, cams, at } = await openRun();
    r.control.touch = true;
    r.tick(0);
    r.tick();
    expect(cams).toHaveLength(2);
    r.input.next = { forward: 1, orbitHeld: true, lookDX: 50 };
    r.tick();
    expect(g.player.z).toBeLessThan(at.z); // walked: nothing stopped it
    expect(g.player.yaw).toBeCloseTo(50 * LOOK_RATE, 12); // and the look turned you
    expect(yawOf(cams.at(-1)!)).toBeCloseTo(g.player.yaw, 9); // the camera behind you, not round you
  });

  // ---- Review Focus 5 and 2 at Game level, and R1 (Task 5's review)

  /** The hatch: its south face is a wall to stand in front of, facing south, so the chase's arm runs north into it. */
  const HATCH = BASE_PROPS.find((b) => b.id === 'cage')!;
  const DOWN = (CONFIG.CHASE.down * Math.PI) / 180;

  test('a talk while a wall pulls the arm in: after it the chase eases out from the arm it had, no jump (Review Focus 5)', async () => {
    const { r, g, cams } = await thirdRun();
    Object.assign(g.player, { x: HATCH.x, z: HATCH.z + HATCH.d / 2 + 1.5, yaw: Math.PI, pitch: 0 });
    r.tick(0);
    r.tick();
    const before = g.rig.arm;
    expect(before).toBeCloseTo((1.5 - CONFIG.CHASE.clear) / Math.cos(DOWN), 9); // pulled in, and placed with the body shown
    expect(bodyShown(g)).toBe(true);
    const pose = g.peopleSystem.poses.find((q) => q.id !== 'sol' && q.activity !== 'hurt' && q.onStage)!;
    expect(g.peopleSystem.use({ kind: 'talk', npc: pose.id }, { tp: g.clock.timePoint() } as StepFrame)).toBe(true);
    r.control.pause = 'talk';
    const p = g.player;
    partnerAt(g, p.x, p.z + 1.2); // 1.2 m behind you, away from the hatch: your right of them is open
    for (let i = 0; i < 4; i++) r.tick(100);
    expect(cams.at(-1)).toEqual(twoShot(p.x, p.z, p.x, p.z + 1.2, 1)); // the talk's two-shot
    expect(g.rig.arm).toBe(before);
    g.peopleSystem.endTalk();
    r.control.pause = null;
    r.tick();
    expect(cams.at(-1)!.lookY).toBeCloseTo(PIVOT_Y, 9); // the chase again
    expect(Math.abs(g.rig.arm - before)).toBeLessThanOrEqual(CONFIG.CHASE.outSpeed / 60 + 1e-9);
  });

  test('a talk walled on your right is framed on your left; walled on both sides it is drawn first person, the body hidden (R16)', async () => {
    const { r, g, cams, eyes } = await thirdRun();
    const face = HATCH.z + HATCH.d / 2; // the hatch's south face
    Object.assign(g.player, { x: HATCH.x, z: face + 1, yaw: -Math.PI / 2, pitch: 0 }); // 1 m south of it, facing west
    r.tick(0);
    r.tick();
    const pose = g.peopleSystem.poses.find((q) => q.id !== 'sol' && q.activity !== 'hurt' && q.onStage)!;
    expect(g.peopleSystem.use({ kind: 'talk', npc: pose.id }, { tp: g.clock.timePoint() } as StepFrame)).toBe(true);
    r.control.pause = 'talk';
    // The partner 1.2 m west: your right of them is north, into the hatch; your left, south, is the open Yard.
    const p = g.player;
    partnerAt(g, p.x - 1.2, p.z);
    r.tick(100);
    expect(cams.at(-1)).toEqual(twoShot(p.x, p.z, p.x - 1.2, p.z, -1));
    expect(cams.at(-1)!.z).toBeGreaterThan(p.z); // south of you: the left
    expect(bodyShown(g)).toBe(true);
    // 0.2 m off the face (no step moves you in a talk), the midpoint between you is within `clear` of it: no side is whole,
    // so the talk is drawn first person, the body hidden, and nothing is shortened.
    Object.assign(g.player, { z: face + 0.2 });
    partnerAt(g, p.x - 1.2, p.z);
    const placed = cams.length, eyed = eyes.mock.calls.length;
    r.tick(100);
    r.tick(100);
    expect(cams).toHaveLength(placed);
    expect(eyes.mock.calls.length).toBe(eyed + 2);
    expect(bodyShown(g)).toBe(false);
    g.peopleSystem.endTalk();
    r.control.pause = null;
    Object.assign(g.player, { z: face + 1 });
    r.tick();
    expect(cams.at(-1)!.lookY).toBeCloseTo(PIVOT_Y, 9); // the chase again
  });

  test('right held ends a sprint: the bar stops draining, and once the regen delay is past it fills across two orbit steps (Review Focus 2)', async () => {
    const { r, g } = await openRun();
    const p = g.player;
    r.tick(0);
    for (let i = 0; i < 20; i++) {
      r.input.next = { forward: 1, sprint: true };
      r.tick();
    }
    expect(p.noisy).toBe(true);
    expect(p.stamina).toBeLessThan(1);
    const orbit = () => {
      r.input.next = { forward: 1, sprint: true, orbitHeld: true };
      r.tick();
    };
    // No bar refills within the regen delay of a sprint (CONFIG.PLAYER.regenDelay), held or not: it only stops draining.
    let last = p.stamina;
    for (let i = 0; i < Math.ceil(CONFIG.PLAYER.regenDelay * 60) + 1; i++) {
      orbit();
      expect(p.noisy).toBe(false);
      expect(p.stamina).toBeGreaterThanOrEqual(last);
      last = p.stamina;
    }
    const s0 = p.stamina;
    orbit();
    const s1 = p.stamina;
    orbit();
    expect(s1).toBeGreaterThan(s0);
    expect(p.stamina).toBeGreaterThan(s1);
  });

  test('a wall 0.6 m behind draws first person, the body hidden and the lantern on the camera; as the arm comes back the rig is not reset (R1)', async () => {
    const { r, g, cams, hands, eyes, at } = await openRun(0);
    const p = g.player;
    r.tick(0);
    r.tick();
    r.input.next = { orbitHeld: true, lookDX: 200 };
    r.tick();
    const orbit = 200 * LOOK_RATE;
    expect(yawOf(cams.at(-1)!)).toBeCloseTo(orbit, 9);
    expect(g.rig.bodyYaw).toBe(0);
    // Faced so the orbited arm runs north into the hatch's south face 0.6 m behind: 0.3 m of it is left past the clearance.
    Object.assign(p, { x: HATCH.x, z: HATCH.z + HATCH.d / 2 + 0.6, yaw: Math.PI - orbit });
    const was = { cams: cams.length, eyes: eyes.mock.calls.length, hands: hands.length };
    r.input.next = { orbitHeld: true };
    r.tick();
    expect(g.rig.arm).toBeCloseTo(0.3 / Math.cos(DOWN), 9);
    expect([cams.length, eyes.mock.calls.length]).toEqual([was.cams, was.eyes + 1]); // the eye, not the chase
    expect(hands.slice(was.hands)).toEqual([null]); // the lantern back on the camera
    expect(bodyShown(g)).toBe(false);
    // Back in the open, the orbit still held: the arm eases out from where it was cut, first person until it reaches 0.5 m.
    Object.assign(p, { x: at.x, z: at.z });
    let frames = 0;
    while (cams.length === was.cams && frames < 30) {
      r.input.next = { orbitHeld: true };
      r.tick();
      frames++;
    }
    expect(cams.length).toBe(was.cams + 1);
    expect(frames).toBe(Math.ceil((CONFIG.CHASE.minArm - 0.3 / Math.cos(DOWN)) / (CONFIG.CHASE.outSpeed / 60))); // eased, never put back full
    expect(eyes.mock.calls.length).toBe(was.eyes + frames);
    expect(g.rig.arm).toBeLessThan(CONFIG.CHASE.bodyArm);
    expect(hands.slice(was.hands)).toEqual([null, expect.anything()]);
    // Not reset: the orbit is where it was (the camera faces the orbited way, south), and the body is still turning at
    // 12 rad/s toward the new facing, a step a frame since the wall, never snapped to it.
    expect(Math.cos(yawOf(cams.at(-1)!) - Math.PI)).toBeCloseTo(1, 9);
    expect(g.rig.bodyYaw).toBeCloseTo((frames + 1) * (CONFIG.CHASE.turnRate / 60), 9);
    expect(Math.abs(p.yaw - g.rig.bodyYaw)).toBeGreaterThan(1);
  });

  // ---- Scenes in third person (Task 6)

  /**
   * A stand-in for the cage opening's hand-on (Beat.cuesOnEnd: its trailer, then its arrival on the step after), gone with
   * it: Found opens a New Game as in real play, and nameFlash is cued on the step after Found ends.
   */
  const handOn = (): Beat[] => {
    let asked = false;
    return [{
      id: 'handOn',
      opensOnScene: (people, day) => foundDue(people, day),
      cuesOnEnd: (id) => id === 'found',
      step(c, inputs, out) {
        if (!asked && foundDue(c.people, c.tp.day)) {
          asked = true;
          out.push({ kind: 'scene', id: 'found', site: { crowd: [...WATCHERS] } });
        }
        if (inputs.some((i) => i.kind === 'sceneDone' && i.id === 'found')) out.push({ kind: 'scene', id: 'nameFlash' });
      },
    }];
  };

  /** The scene's frames as advance gives them to draw, each through `as` when given (a test's stand-in camera). */
  function filmed(g: Game, as?: (f: SceneFrame) => SceneFrame): SceneFrame[] {
    const shots: SceneFrame[] = [];
    vi.spyOn(g.cutscene, 'draw').mockImplementation(() => {}); // the overlay needs a DOM
    const advance = g.cutscene.advance.bind(g.cutscene);
    vi.spyOn(g.cutscene, 'advance').mockImplementation((dt) => {
      const f = advance(dt);
      const shot = f && (as ? as(f) : f);
      if (shot) shots.push(shot);
      return shot;
    });
    return shots;
  }
  /** Ticks until the scene playing ends: the last tick is the hand-back's first frame. */
  function playOut(r: ReturnType<typeof rig>, g: Game): number {
    let n = 0;
    do {
      r.tick();
      n++;
    } while (g.cutscene.filming() && n < 3000);
    expect(g.cutscene.filming()).toBe(false);
    return n;
  }
  /** The chase behind a player at (x, z) facing `yaw`, level and standing, with no wall near. */
  const chaseOf = (x: number, z: number, yaw: number): Cam => ({
    x: x - 3.2 * Math.sin(yaw), y: 2.65, z: z + 3.2 * Math.cos(yaw), lookX: x, lookY: PIVOT_Y, lookZ: z, fov: VIEW_FOV,
  });
  const closeCam = (c: Cam): Cam => ({
    x: near(c.x), y: near(c.y), z: near(c.z), lookX: near(c.lookX), lookY: near(c.lookY), lookZ: near(c.lookZ), fov: near(c.fov),
  });
  /**
   * A hand-made third camera, off the chase's place but within its arm (ARM) of your pivot at `at` (2.60 m), and looking
   * 38° off the chase behind you facing 0.4 (within sceneTurn), so a third track ending on it hands back with the blend
   * (R30, R33).
   */
  const farFrom = (at: { x: number; z: number }): Cam => ({ x: at.x + 1.2, y: 2.6, z: at.z + 2.2, lookX: at.x + 0.3, lookY: 1.2, lookZ: at.z - 1, fov: 55 });
  /** A frame given a stand-in third track: the hand-made camera `far`, you standing at `at` facing 0.4 (a third track has both). */
  const tracked = (far: Cam, at: { x: number; z: number }) => (f: SceneFrame): SceneFrame => ({ ...f, third: { ...far }, you: { x: at.x, y: 0, z: at.z, yaw: 0.4 } });
  const rootOf = (g: Game) => g.you.children.find((o) => o !== g.you.faces.mesh)!;

  /** How far camera `c` stands from the pivot over the player at (x, z), standing: under bodyArm it is inside your head. */
  const offPivot = (c: Cam, x: number, z: number): number => Math.hypot(c.x - x, c.y - PIVOT_Y, c.z - z);
  /**
   * Scene `id` (with `site`) played to its end from an open spot facing `yaw`, in `view`, and `after` frames of play
   * after it: each frame drawn, as the camera placed (null: the eye), the body, the lantern's calls and where you stand.
   * `shots` are the scene's frames as advance gave them; frame i < shots.length is shots[i]'s.
   */
  async function sceneRun(
    view: Settings['view'], id: SceneId, site?: SceneSite | ((at: { x: number; z: number }) => SceneSite), yaw = 0.4, after = 50,
    as?: (at: { x: number; z: number }) => (f: SceneFrame) => SceneFrame,
  ) {
    const run = await openRun(yaw, { view });
    run.r.tick(0);
    for (let i = 0; i < 5; i++) run.r.tick();
    const shots = filmed(run.g, as?.(run.at));
    const chase = run.cams.at(-1) ?? null; // the camera third person drew last, in play
    run.g.cutscene.play({ id, site: typeof site === 'function' ? site(run.at) : site });
    const frames: { cam: Cam | null; body: boolean; hands: (Hand | null)[]; x: number; z: number; t: number | null }[] = [];
    const frame = (): void => {
      const c = run.cams.length, h = run.hands.length, e = run.eyes.mock.calls.length;
      run.r.tick();
      expect(run.cams.length - c + run.eyes.mock.calls.length - e, `frame ${frames.length}`).toBe(1); // one camera placed
      const t = run.g.cutscene.sceneTime(); // the scene's own seconds as this frame drew it
      frames.push({ cam: run.cams.length > c ? run.cams.at(-1)! : null, body: bodyShown(run.g), hands: run.hands.slice(h), x: run.g.player.x, z: run.g.player.z, t });
    };
    do frame(); while (run.g.cutscene.filming() && frames.length < 4000);
    expect(run.g.cutscene.filming()).toBe(false);
    expect(run.g.cutscene.lastSkipped).toBe(false); // watched to its end
    for (let i = 0; i < after; i++) frame();
    run.g.stop();
    expect(frames.length).toBe(shots.length + 1 + after); // the scene's frames, then the hand-back's
    return { ...run, shots, chase, frames };
  }

  test('a scene with no third track is filmed as written in third person too: opening at your eye it is eased into from the chase, then each frame is the first-person one with no body; the hand-back eases out, the body shown once clear (R29)', { timeout: 20_000 }, async () => {
    const third = await sceneRun('third', 'firstNight');
    const first = await sceneRun('first', 'firstNight');
    const { shots, frames, chase } = third, S = shots.length, blend = CONFIG.CHASE.sceneBlend;
    expect(first.shots.map((f) => f.cam)).toEqual(shots.map((f) => f.cam)); // the same scene, the same frames
    expect(shots.every((f) => f.you === null && f.third === null)).toBe(true);
    // Its first camera is at your eye: the ease runs on the scene's own seconds.
    expect(Math.hypot(shots[0].cam.x - third.at.x, shots[0].cam.y - CONFIG.PLAYER.eye, shots[0].cam.z - third.at.z)).toBeLessThan(CONFIG.CHASE.sceneNear);
    expect(chase).not.toBeNull();
    const easing = (i: number): boolean => i >= 0 && frames[i].t! / blend < 1;
    let eased = 0, shownEasing = 0;
    for (let i = 0; i < S; i++) {
      const f = frames[i];
      if (easing(i)) {
        eased++;
        expect(f.cam, `frame ${i}`).toEqual(closeCam(blendCam(chase!, shots[i].cam, f.t! / blend, { ...chase! })));
        expect(f.body, `frame ${i}`).toBe(offPivot(f.cam!, f.x, f.z) >= CONFIG.CHASE.bodyArm);
        if (f.body) shownEasing++;
        expect(f.hands, `frame ${i}`).toEqual([expect.objectContaining({ y: CONFIG.CHASE.lantern.up })]); // at your hand
      } else {
        // As written: the first-person frame's camera exactly, no body, the lantern back on the camera once.
        expect(f.cam, `frame ${i}`).toEqual(first.frames[i].cam);
        expect(f.cam, `frame ${i}`).toEqual(shots[i].cam);
        expect(f.body, `frame ${i}`).toBe(false);
        expect(f.hands, `frame ${i}`).toEqual(easing(i - 1) ? [null] : []);
      }
    }
    expect(eased).toBeGreaterThanOrEqual(35); // 0.6 s of frames, the last of them short of the scene's own camera
    expect(eased).toBeLessThanOrEqual(36);
    expect(shownEasing).toBeGreaterThan(0); // out at the chase's end of the ease
    expect(frames[0].body).toBe(true);
    expect(frames[eased - 1].body).toBe(false); // in your head by its end
    // The hand-back: the chase eased out from the scene's last camera, the body shown once clear of your head, for good.
    const back = frames.slice(S);
    expect(back[0].cam).toEqual(closeCam(blendCam(shots[S - 1].cam, back.at(-1)!.cam!, 1 / 60 / blend, { ...shots[S - 1].cam })));
    expect(back[0].body).toBe(false);
    const shownAt = back.findIndex((f) => f.body);
    expect(shownAt).toBeGreaterThan(0);
    expect(back.slice(shownAt).every((f) => f.body)).toBe(true);
    expect(back.every((f) => f.hands.length === 1 && f.hands[0] !== null)).toBe(true); // the lantern at your hand again
    // Never a frame with the body shown from inside your head, in or out.
    for (const [i, f] of frames.entries()) if (f.body) expect(offPivot(f.cam!, f.x, f.z), `frame ${i}`).toBeGreaterThanOrEqual(CONFIG.CHASE.bodyArm);
    // First person as before: each scene frame its key, never the body or the lantern; then the eye.
    for (let i = 0; i < S; i++) expect(first.frames[i], `frame ${i}`).toMatchObject({ cam: shots[i].cam, body: false, hands: [] });
    expect(first.frames.slice(S).every((f) => f.cam === null && !f.body && f.hands.length === 0)).toBe(true);
  });

  test('a scene with no third track that opens on a cut-away is cut to from the chase, and filmed as written throughout (R29)', { timeout: 20_000 }, async () => {
    // The burn: its first camera at the trap, metres from you.
    const runAt = async (view: Settings['view']) => {
      const probe = await openRun(0.4, { view });
      const trap = { x: probe.at.x + 6 * Math.sin(0.4), z: probe.at.z - 6 * Math.cos(0.4), yaw: 0.4 + Math.PI };
      probe.g.stop();
      return sceneRun(view, 'huskBurns', { trap });
    };
    const third = await runAt('third'), first = await runAt('first');
    const { shots, frames } = third, S = shots.length;
    expect(S).toBeGreaterThan(600); // it played, placed
    expect(Math.hypot(shots[0].cam.x - third.at.x, shots[0].cam.y - CONFIG.PLAYER.eye, shots[0].cam.z - third.at.z)).toBeGreaterThan(CONFIG.CHASE.sceneNear);
    for (let i = 0; i < S; i++) {
      expect(frames[i].cam, `frame ${i}`).toEqual(shots[i].cam);
      expect(frames[i].cam, `frame ${i}`).toEqual(first.frames[i].cam);
      expect(frames[i].body, `frame ${i}`).toBe(false);
      expect(frames[i].hands, `frame ${i}`).toEqual(i === 0 ? [null] : []); // the lantern off your hand on the cut
    }
  });

  test('a scene with no third track queued behind another starts under the black between them (R25) and is cut to, though it opens at your eye (R29)', { timeout: 20_000 }, async () => {
    const { r, g, cams } = await openRun(0.4);
    r.tick(0);
    r.tick();
    const shots = filmed(g);
    g.cutscene.play({ id: 'nameFlash' });
    g.cutscene.play({ id: 'firstNight' }); // waiting behind it
    let n = 0;
    while (g.cutscene.playingId !== 'firstNight' && n++ < 3000) r.tick();
    expect(g.cutscene.playingId).toBe('firstNight');
    expect(g.cutscene.startedOnBlack).toBe(true);
    const first = shots.at(-1)!; // its first frame, at your eye
    expect(Math.hypot(first.cam.x - g.player.x, first.cam.y - CONFIG.PLAYER.eye, first.cam.z - g.player.z)).toBeLessThan(CONFIG.CHASE.sceneNear);
    expect(cams.at(-1)).toEqual(first.cam); // cut to, not eased from the chase the black hid
    expect(bodyShown(g)).toBe(false);
    g.stop();
  });

  test("with your back to a wall play is drawn first person, and a scene with no third track that opens at your eye is cut to, not eased: each frame its key as written, not widened, no lantern at the hand, no body (M8, R29)", async () => {
    const { r, g, cams, hands, eyes } = await thirdRun({ aspect: 4 / 3 }); // narrower than 16:9: a frame as written is not widened
    // Your back to a Yard wall, 5 cm clear of your radius: the chase's arm falls under minArm, so play draws first person.
    const boxes = liveBoxSource(g.world, g.clock.timePoint(), 0);
    const R = CONFIG.PLAYER.radius, EYE = CONFIG.PLAYER.eye;
    let spot: { x: number; z: number; yaw: number } | null = null;
    for (let c = 0; c < SECTOR_OF_CELL.length && !spot; c++) {
      if (!isYard(c)) continue;
      const m = cellCenter(c);
      for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const bx = -Math.sin(yaw), bz = Math.cos(yaw); // your back
        for (let d = 0; d < 3 && !spot; d += 0.05) {
          const x = m.x + bx * d, z = m.z + bz * d;
          const near = boxes(x, z);
          if (near.some((b) => x > b.minX - R - 0.05 && x < b.maxX + R + 0.05 && z > b.minZ - R - 0.05 && z < b.maxZ + R + 0.05)) break;
          if (!new ChaseRig(VIEW_FOV).follow({ x, z, yaw, pitch: 0 }, EYE, near, 1 / 60)) spot = { x, z, yaw };
        }
        if (spot) break;
      }
    }
    expect(spot).not.toBeNull();
    Object.assign(g.player, { x: spot!.x, z: spot!.z, yaw: spot!.yaw, pitch: 0 });
    r.tick(0);
    const eyed = eyes.mock.calls.length;
    r.tick();
    expect(eyes.mock.calls.length).toBe(eyed + 1); // the frame before the scene: first person
    const shots = filmed(g);
    const from = { cams: cams.length, hands: hands.length, eyes: eyes.mock.calls.length };
    g.cutscene.play({ id: 'nameFlash' });
    for (let i = 0; i < 120; i++) {
      r.tick();
      const shot = shots[i];
      expect([shot.you, shot.third]).toEqual([null, null]);
      expect(cams[from.cams + i], `frame ${i}`).toEqual(shot.cam); // its first frame too: at your eye, but no chase to ease from
      expect(bodyShown(g), `frame ${i}`).toBe(false);
    }
    expect(Math.hypot(shots[0].cam.x - spot!.x, shots[0].cam.y - EYE, shots[0].cam.z - spot!.z)).toBeLessThan(CONFIG.CHASE.sceneNear);
    expect(hands.length).toBe(from.hands); // the lantern never at your hand
    expect(cams.length - from.cams).toBe(120);
    expect(eyes.mock.calls.length).toBe(from.eyes); // the scene films: never the play eye
    expect(g.cutscene.filming()).toBe(true);
    g.stop();
  });

  test('on a screen narrower than 16:9 a third-person talk or scene frame widens its fov to keep the 16:9 width; the plain chase and every first-person frame keep theirs (R26)', async () => {
    const aspect = 4 / 3, wide = wideFov(VIEW_FOV, aspect);
    expect(wide).toBeGreaterThan(VIEW_FOV + 10);
    // The plain chase, then a talk framed from the side: the talk's place as on 16:9, at the widened fov.
    const { r, g, cams, eyes, at } = await openRun(0, { aspect });
    r.tick(0);
    r.tick();
    expect(cams.at(-1)!.fov).toBe(VIEW_FOV);
    const pose = g.peopleSystem.poses.find((p) => p.id !== 'sol' && p.activity !== 'hurt' && p.onStage)!;
    expect(g.peopleSystem.use({ kind: 'talk', npc: pose.id }, { tp: g.clock.timePoint() } as StepFrame)).toBe(true);
    r.control.pause = 'talk';
    r.tick(100);
    expect(cams.at(-1)).toEqual({ ...twoShot(at.x, at.z, pose.x, pose.z, 1), fov: near(wide) });
    g.peopleSystem.endTalk();
    r.control.pause = null;
    r.tick();
    expect(cams.at(-1)!.fov).toBe(VIEW_FOV); // the plain chase again, at its own fov
    // Drawn first person in play (a wall right behind): the eye places it (placeEye, always at VIEW_FOV), not a camera.
    Object.assign(g.player, { x: HATCH.x, z: HATCH.z + HATCH.d / 2 + 0.6, yaw: Math.PI, pitch: 0 });
    const was = { eyes: eyes.mock.calls.length, cams: cams.length };
    r.tick();
    expect([eyes.mock.calls.length, cams.length]).toEqual([was.eyes + 1, was.cams]);
    g.stop();
    // A scene with no third track, filmed as written: past its ease in, each frame its key at the key's own fov, never
    // widened (R29); and the hand-back from it eases to the chase at the chase's own fov.
    const third = await openRun(0.4, { aspect });
    third.r.tick(0);
    third.r.tick();
    const shots = filmed(third.g);
    const from = third.cams.length;
    third.g.cutscene.play({ id: 'nameFlash' });
    for (let i = 0; i < 90; i++) {
      third.r.tick();
      if (i >= 36) expect(third.cams[from + i], `frame ${i}`).toEqual(shots[i].cam); // at the key's own fov
      else expect(third.cams[from + i].fov, `frame ${i}`).toBeLessThanOrEqual(Math.max(VIEW_FOV, shots[i].cam.fov) + 1e-9); // eased between the two
    }
    const end = from + playOut(third.r, third.g) + 90 - 1; // the hand-back's first frame
    for (let i = 0; i < 40; i++) third.r.tick();
    const lastFov = shots.at(-1)!.cam.fov;
    expect(third.cams[end - 1].fov).toBe(lastFov);
    for (const c of third.cams.slice(end)) expect(c.fov).toBeLessThanOrEqual(Math.max(VIEW_FOV, lastFov) + 1e-9); // eased, never widened
    expect(third.cams.at(-1)!.fov).toBe(VIEW_FOV);
    third.g.stop();
    // A third track's own camera (a stand-in's: the cage trailer, which had one, is gone): as it is, at the widened fov.
    const track = await openRun(0, { aspect });
    track.r.tick(0);
    track.r.tick();
    const own = filmed(track.g, tracked(farFrom(track.at), track.at));
    const at0 = track.cams.length;
    track.g.cutscene.play({ id: 'nameFlash' });
    for (let i = 0; i < 30; i++) {
      track.r.tick();
      expect(track.cams[at0 + i], `frame ${i}`).toEqual({ ...own[i].third!, fov: wideFov(own[i].third!.fov, aspect) });
    }
    track.g.stop();
    // First person: a scene's keys as they are, never widened.
    const first = await openRun(0.4, { view: 'first', aspect });
    first.r.tick(0);
    first.r.tick();
    expect(first.cams).toEqual([]); // play first person: the eye only
    const keys = filmed(first.g);
    first.g.cutscene.play({ id: 'nameFlash' });
    for (let i = 0; i < 60; i++) {
      first.r.tick();
      expect(first.cams[i], `frame ${i}`).toEqual(keys[i].cam);
    }
  });

  /** Your body's idle, walk and jog weights in its pose (the figure's own actions): an action's effective weight while it runs. */
  const gaitWeights = (g: Game): { idle: number; walk: number; jog: number } => {
    const acts = (g.you as unknown as { built: { actions: Record<'idle' | 'walk' | 'jog', THREE.AnimationAction> } }).built.actions;
    const of = (a: THREE.AnimationAction): number => (a.isRunning() ? a.getEffectiveWeight() : 0);
    return { idle: of(acts.idle), walk: of(acts.walk), jog: of(acts.jog) };
  };

  test('the opening in third person: from Found\'s end through the hand-back into Rook\'s talk you stand, idle\'s weight 1, never a jog (M2; adapted from the trailer and the arrival)', { timeout: 60_000 }, async () => {
    fakes.story.make = withFound; // the story as in real play: Found, then Rook's talk
    for (const hz of [60, 120, 144]) {
      const { r, g } = await thirdRun();
      const host = g as unknown as { showScene(): void; hideScene(): void; handBackFade(): void };
      for (const m of ['showScene', 'hideScene', 'handBackFade'] as const) vi.spyOn(host, m).mockImplementation(() => {}); // the overlay (DOM) aside
      r.control.pause = 'focus';
      r.tick(0);
      r.tick();
      r.control.pause = null;
      r.tick();
      expect(g.cutscene.playingId).toBe('found');
      const seen: { id: string | null; t: number; shown: boolean; w: { idle: number; walk: number; jog: number }; x: number; z: number }[] = [];
      let out = -1;
      for (let n = 0; n < 40 * hz && (out < 0 || n - out < 2.4 * hz); n++) {
        r.tick(1000 / hz);
        if (out < 0 && g.cutscene.playingId === null) out = n;
        const root = g.you.children.find((o) => o !== g.you.faces.mesh)!;
        seen.push({ id: g.cutscene.playingId, t: g.cutscene.sceneTime() ?? -1, shown: bodyShown(g), w: gaitWeights(g), x: root.position.x, z: root.position.z });
      }
      expect(out, `${hz} Hz`).toBeGreaterThan(0);
      expect(g.peopleSystem.talkSpot, `${hz} Hz`).not.toBeNull(); // Rook's talk, opened on the step after Found
      // The seam: Found's last half second (filmed as written: no body), the hand-back and Rook's talk's first 2.4 s.
      const seam = seen.slice(Math.max(0, out - hz / 2));
      expect(seam.length, `${hz} Hz`).toBeGreaterThan(2.4 * hz);
      for (const [i, s] of seam.entries()) if (s.shown) expect(s.w, `${hz} Hz, seam frame ${i} (${s.id} ${s.t.toFixed(3)})`).toEqual({ idle: 1, walk: 0, jog: 0 });
      expect(seam.filter((s) => s.shown).length, `${hz} Hz`).toBeGreaterThan(2 * hz);
      g.stop();
    }
  });

  test('a scene a beat hands on to another (Beat.cuesOnEnd) hands on with every frame between black, in both views; a lone scene hands back as ever (R25; adapted from the trailer into the arrival: a stand-in beat hands Found on to nameFlash)', { timeout: 30_000 }, async () => {
    fakes.story.make = handOn; // Found opens the run, and nameFlash is cued as it ends
    for (const view of ['first', 'third'] as const) {
      const { r, g } = await thirdRun({ view });
      let up: { fade: number; filming: boolean } | null = null;
      const host = g as unknown as { showScene(f: { fade: number; filming: boolean }): void; hideScene(): void; handBackFade(l: number): void };
      vi.spyOn(host, 'showScene').mockImplementation((f) => void (up = f));
      vi.spyOn(host, 'hideScene').mockImplementation(() => void (up = null));
      vi.spyOn(host, 'handBackFade').mockImplementation(() => {});
      const seen: string[] = [];
      Object.assign(g.view, { draw: () => void seen.push(up === null ? 'play' : up.filming ? `${g.cutscene.playingId}` : up.fade === 1 ? 'black' : 'say') });
      r.control.pause = 'focus';
      r.tick(0);
      r.tick();
      r.control.pause = null;
      for (let n = 0; n < 3000 && !(g.cutscene.playingId === 'nameFlash' && g.cutscene.sceneTime()! > 0.5); n++) r.tick();
      expect(g.cutscene.playingId, view).toBe('nameFlash');
      // From the black before it, through Found, the frame between and into nameFlash: never the play view.
      const from = seen.indexOf('found'), to = seen.indexOf('nameFlash');
      expect([from, to].every((i) => i > 0), view).toBe(true);
      expect(seen.slice(0, to + 10).filter((s) => s === 'play'), view).toEqual([]);
      expect(seen.slice(from, to).filter((s) => s !== 'found'), view).toEqual(['black']); // the one frame between
      g.stop();
    }
    // A lone scene (no story to cue another): the frame it ends on is the play view, its overlay down, as ever.
    fakes.story.make = null;
    const { r, g } = await openRun();
    filmed(g);
    const hide = vi.spyOn(g as unknown as { hideScene(): void }, 'hideScene').mockImplementation(() => {});
    vi.spyOn(g as unknown as { showScene(): void }, 'showScene').mockImplementation(() => {});
    r.tick(0);
    r.tick();
    g.cutscene.play({ id: 'nameFlash' });
    playOut(r, g);
    expect(hide).toHaveBeenCalledOnce();
    expect(g.cutscene.filming()).toBe(false);
  });

  test('an Esc skip of a scene a beat hands on (Beat.cuesOnEnd), its lost pointer lock pausing the frames after it ends, keeps the black under the pause until the next starts, in both views (R25, B; adapted from the trailer into the arrival: a stand-in beat hands Found on to nameFlash)', { timeout: 20_000 }, async () => {
    fakes.story.make = handOn; // nameFlash is cued on the step after Found ends
    for (const view of ['first', 'third'] as const) {
      const { r, g } = await thirdRun({ view });
      let up: { fade: number; filming: boolean } | null = null;
      const host = g as unknown as { showScene(f: { fade: number; filming: boolean }): void; hideScene(): void; handBackFade(l: number): void };
      vi.spyOn(host, 'showScene').mockImplementation((f) => void (up = f));
      vi.spyOn(host, 'hideScene').mockImplementation(() => void (up = null));
      vi.spyOn(host, 'handBackFade').mockImplementation(() => {});
      const seen: string[] = [];
      Object.assign(g.view, { draw: () => void seen.push(up === null ? 'play' : up.filming ? `${g.cutscene.playingId}` : up.fade === 1 ? 'black' : 'say') });
      r.control.pause = 'focus';
      r.tick(0);
      r.tick();
      r.control.pause = null;
      for (let n = 0; n < 600 && g.cutscene.playingId !== 'found'; n++) r.tick();
      expect(g.cutscene.playingId, view).toBe('found');
      for (let i = 0; i < 60; i++) r.tick(); // a second in
      // Esc held to skip it: it ends on this frame, drawn black.
      let held = 0;
      while (g.cutscene.playingId === 'found' && held < 120) {
        r.input.next = { skipHeld: true };
        r.tick();
        held++;
      }
      expect([g.cutscene.playingId, g.cutscene.lastSkipped], view).toEqual([null, true]);
      const end = seen.length - 1;
      // The pointer lock lost to that Esc: the next frames are paused, so no step of play cues nameFlash.
      r.control.pause = 'focus';
      for (let i = 0; i < 10; i++) r.tick();
      r.control.pause = null;
      r.tick(); // the click back in: the step cues nameFlash, and it starts
      expect(seen.slice(end), view).toEqual([...Array(11).fill('black'), 'nameFlash']);
      g.stop();
    }
  });

  test('each frame writes the foliage fade\'s edge where it places the camera: in third person the subject\'s distance plus see.past (the chase\'s pivot, a cut arm\'s, a talk\'s farther head, your figure in a third track); every frame drawn first person 0 (R32)', { timeout: 20_000 }, async () => {
    const see = (): number => FOLIAGE_SEE.uSee.value, past = CONFIG.CHASE.see.past, EYE = CONFIG.PLAYER.eye;
    const off = (c: Cam, x: number, y: number, z: number): number => Math.hypot(c.x - x, c.y - y, c.z - z);
    const { r, g, cams, eyes, at } = await openRun(0.4);
    r.tick(0);
    r.tick();
    // The chase at its full arm: the camera to your head's pivot, plus past.
    expect(see()).toBeCloseTo(off(cams.at(-1)!, at.x, PIVOT_Y, at.z) + past, 9);
    expect(see()).toBeCloseTo(ARM + past, 9);
    // Hidden in the vines: first person, 0, the frame after a third-person one included.
    g.night.hide(0, g.player);
    r.tick();
    expect(see()).toBe(0);
    g.night.stepOut(g.player, () => []);
    Object.assign(g.player, { x: at.x, z: at.z, yaw: 0.4, pitch: 0 });
    r.tick();
    expect(see()).toBeCloseTo(ARM + past, 9);
    // A talk's two-shot: the farther of the two heads, at the eye.
    const pose = g.peopleSystem.poses.find((q) => q.id !== 'sol' && q.activity !== 'hurt' && q.onStage)!;
    expect(g.peopleSystem.use({ kind: 'talk', npc: pose.id }, { tp: g.clock.timePoint() } as StepFrame)).toBe(true);
    partnerAt(g, at.x + 0.5, at.z - 1.2); // at talking distance
    r.control.pause = 'talk';
    r.tick(100);
    const spot = g.peopleSystem.talkSpot!, two = cams.at(-1)!;
    expect(g.player.x).toBe(at.x); // the two-shot of this talk, from the open spot
    expect(two.lookY).toBeCloseTo(CONFIG.CHASE.talk.lookUp, 9);
    const heads = [off(two, g.player.x, EYE, g.player.z), off(two, spot.x, EYE, spot.z)];
    expect(Math.abs(heads[0] - heads[1])).toBeGreaterThan(0.01); // the two differ: the farther is the one taken
    expect(see()).toBeCloseTo(Math.max(...heads) + past, 9);
    g.peopleSystem.endTalk();
    r.control.pause = null;
    r.tick();
    // The arm cut short by the hatch 1.5 m behind you: the shorter distance.
    Object.assign(g.player, { x: HATCH.x, z: HATCH.z + HATCH.d / 2 + 1.5, yaw: Math.PI, pitch: 0 });
    for (let i = 0; i < 3; i++) r.tick();
    expect(g.rig.arm).toBeLessThan(ARM - 0.5);
    expect(g.rig.arm).toBeGreaterThanOrEqual(CONFIG.CHASE.minArm);
    expect(see()).toBeCloseTo(off(cams.at(-1)!, g.player.x, PIVOT_Y, g.player.z) + past, 9);
    expect(see()).toBeLessThan(ARM + past - 0.5);
    // R1's fallback: the hatch right at your back, the arm under minArm, drawn first person: 0, no stale value.
    Object.assign(g.player, { x: HATCH.x, z: HATCH.z + HATCH.d / 2 + 0.6, yaw: Math.PI, pitch: 0 });
    const eyed = eyes.mock.calls.length;
    r.tick();
    expect(eyes.mock.calls.length).toBe(eyed + 1);
    expect(see()).toBe(0);
    g.stop();
    // firstNight in third-person view, mid-scene (past its ease in): filmed as written, so 0.
    const night = await openRun(0.4);
    night.r.tick(0);
    night.r.tick();
    filmed(night.g);
    night.g.cutscene.play({ id: 'firstNight' });
    for (let i = 0; i < 20; i++) night.r.tick();
    expect(see()).toBeGreaterThan(0); // its ease in counts as third person
    for (let i = 20; i < 120; i++) night.r.tick();
    expect(night.g.cutscene.playingId).toBe('firstNight');
    expect(see()).toBe(0);
    night.g.stop();
    // A third track (a stand-in's: the cage trailer, which had one, is gone): your figure's head (its eye over its feet), plus past.
    const track = await openRun(0);
    track.r.tick(0);
    track.r.tick();
    const shots = filmed(track.g, tracked(farFrom(track.at), track.at));
    track.g.cutscene.play({ id: 'nameFlash' });
    for (let i = 0; i < 30; i++) {
      track.r.tick();
      const you = shots.at(-1)!.you!;
      expect(see(), `frame ${i}`).toBeCloseTo(off(track.cams.at(-1)!, you.x, you.y + EYE, you.z) + past, 9);
    }
    // A run stopped from a third-person frame (Settings' "Test again" stops it, and the graphics test draws the same
    // foliage) leaves no fade behind (re-review 3).
    expect(see()).toBeGreaterThan(1);
    track.g.stop();
    expect(see()).toBe(0);
    // View first: 0 every frame, whatever was left before.
    const first = await openRun(0.4, { view: 'first' });
    FOLIAGE_SEE.uSee.value = 5;
    first.r.tick(0);
    for (let i = 0; i < 3; i++) {
      first.r.tick();
      expect(see()).toBe(0);
    }
    first.g.stop();
    // A run that ends leaves no fade for the page after it (dispose stops it).
    FOLIAGE_SEE.uSee.value = 5;
    first.g.dispose();
    expect(see()).toBe(0);
  });

  test('a third track films its own camera as it is, with you shown where it has you (adapted from the trailer on the car floor: a stand-in track walks you)', async () => {
    const { r, g, cams, hands, at } = await openRun();
    r.tick(0);
    r.tick();
    const far = farFrom(at);
    let k = 0;
    const shots = filmed(g, (f) => ({ ...f, third: { ...far }, you: { x: at.x, y: 0, z: at.z - 0.01 * k++, yaw: 0.4 } }));
    const from = { cams: cams.length, hands: hands.length };
    const hand = { x: 0, y: 0, z: 0 };
    g.cutscene.play({ id: 'nameFlash' });
    for (let i = 0; i < 3000; i++) {
      r.tick();
      if (!g.cutscene.filming()) break;
      const shot = shots[i], you = shot.you!; // the stand-in third track has you
      expect(shot.third).not.toBeNull();
      expect(cams[from.cams + i], `frame ${i}`).toEqual(shot.third);
      expect(hands[from.hands + i], `frame ${i}`).toEqual(handPoint(you.x, you.y, you.z, you.yaw, hand));
      expect(bodyShown(g), `frame ${i}`).toBe(true);
      expect(rootOf(g).position.toArray(), `frame ${i}`).toEqual([you.x, you.y, you.z]);
    }
    expect(g.cutscene.filming()).toBe(false);
    expect(shots.length).toBeGreaterThan(60);
    expect(shots[0].you!.z - shots.at(-1)!.you!.z).toBeGreaterThan(0.5); // it does walk you: not a still frame
  });

  test('the hand-back blends from the scene\'s last camera to the chase over 0.6 s', async () => {
    const { r, g, cams, at } = await openRun(0.4);
    r.tick(0);
    r.tick();
    const far = farFrom(at);
    filmed(g, tracked(far, at));
    g.cutscene.play({ id: 'nameFlash' });
    playOut(r, g);
    expect(cams.at(-2)).toEqual(far); // the scene's last frame, its own camera
    const chase = chaseOf(at.x, at.z, 0.4);
    const blend = (u: number): Cam => closeCam(blendCam(far, chase, u, { ...chase }));
    expect(g.rig.bodyYaw).toBeCloseTo(0.4, 12); // the chase as new behind you, as the scene leaves you
    expect(cams.at(-1)).toEqual(blend(1 / 60 / CONFIG.CHASE.sceneBlend)); // the first frame back: a 36th of the way
    for (let i = 1; i < 18; i++) r.tick();
    expect(cams.at(-1)).toEqual(blend(0.5)); // 0.3 s: halfway
    for (let i = 18; i < 37; i++) r.tick();
    expect(cams.at(-1)).toEqual(closeCam(chase)); // 0.6 s: the chase
    r.tick();
    expect(cams.at(-1)).toEqual(closeCam(chase));
  });

  test('a scene skipped mid-way hands back with a plain cut to the chase; the same scene watched to its end blends (R8)', async () => {
    const { r, g, cams, at } = await openRun(0.4);
    r.tick(0);
    r.tick();
    const far = farFrom(at);
    filmed(g, tracked(far, at));
    const chase = chaseOf(at.x, at.z, 0.4);
    g.cutscene.play({ id: 'nameFlash' });
    for (let i = 0; i < 60; i++) r.tick(); // a second in
    expect(g.cutscene.filming()).toBe(true);
    expect(cams.at(-1)).toEqual(far);
    // Held to skip: the frame it ends on is the chase exactly, new behind you, with nothing of the scene's camera in it.
    let held = 0;
    while (g.cutscene.filming() && held < 120) {
      r.input.next = { skipHeld: true };
      r.tick();
      held++;
    }
    expect(g.cutscene.filming()).toBe(false);
    expect(held).toBeLessThanOrEqual(Math.ceil(CONFIG.SCENES.skipHold * 60) + 1); // skipped, not played out
    expect(cams.at(-2)).toEqual(far); // the last frame of the scene
    expect(g.rig.bodyYaw).toBeCloseTo(0.4, 12);
    expect(cams.at(-1)).toEqual(closeCam(chase)); // the first frame back: a cut, not a 36th of a blend
    r.tick();
    expect(cams.at(-1)).toEqual(closeCam(chase));
    // Watched to its end, the same scene still blends from its last camera over 0.6 s.
    g.cutscene.play({ id: 'nameFlash' });
    playOut(r, g);
    expect(cams.at(-2)).toEqual(far);
    expect(cams.at(-1)).toEqual(closeCam(blendCam(far, chase, 1 / 60 / CONFIG.CHASE.sceneBlend, { ...chase })));
    for (let i = 1; i < 37; i++) r.tick();
    expect(cams.at(-1)).toEqual(closeCam(chase));
  });

  test('the way out of a scene eases only from a last camera near you: one filmed as written and ending at a gate across the base cuts to the chase as a skip does; so does a third track ending past the chase\'s arm (R30; adapted from main\'s finalStart, which the redesign rewrote: a stand-in camera on nameFlash)', { timeout: 20_000 }, async () => {
    // nameFlash has no endAt: you stay where you stood; its camera here stands at a gate, 20 m off (main's finalStart did).
    const { r, g, cams, at } = await openRun(0.4);
    r.tick(0);
    r.tick();
    const EYE = CONFIG.PLAYER.eye;
    const shots = filmed(g, (f) => ({ ...f, cam: { x: at.x + 20, y: EYE, z: at.z, lookX: at.x + 25, lookY: EYE, lookZ: at.z, fov: VIEW_FOV } }));
    g.cutscene.play({ id: 'nameFlash' });
    playOut(r, g);
    expect(g.cutscene.lastSkipped).toBe(false); // watched to its end
    const last = shots.at(-1)!.cam, chase = closeCam(chaseOf(at.x, at.z, 0.4));
    expect(Math.hypot(last.x - at.x, last.y - CONFIG.PLAYER.eye, last.z - at.z)).toBeGreaterThan(15);
    expect(cams.at(-2)).toEqual(last); // the scene's last frame, at the gate
    expect(cams.at(-1)).toEqual(chase); // then the chase at once: no frame between
    expect(bodyShown(g)).toBe(true);
    r.tick();
    expect(cams.at(-1)).toEqual(chase);
    g.stop();
    // A third track whose last camera stands past the chase's full arm from your pivot cuts too; one within it blends
    // (farFrom, the hand-back tests above and below).
    const t = await openRun(0.4);
    t.r.tick(0);
    t.r.tick();
    const away: Cam = { x: t.at.x + 3, y: 4, z: t.at.z - 3, lookX: t.at.x, lookY: 1, lookZ: t.at.z, fov: 55 };
    expect(Math.hypot(away.x - t.at.x, away.y - PIVOT_Y, away.z - t.at.z)).toBeGreaterThan(ARM);
    expect(Math.hypot(farFrom(t.at).x - t.at.x, farFrom(t.at).y - PIVOT_Y, farFrom(t.at).z - t.at.z)).toBeLessThan(ARM);
    filmed(t.g, tracked(away, t.at));
    t.g.cutscene.play({ id: 'nameFlash' });
    playOut(t.r, t.g);
    expect(t.g.cutscene.lastSkipped).toBe(false);
    expect(t.cams.at(-2)).toEqual(away);
    expect(t.cams.at(-1)).toEqual(closeCam(chaseOf(t.at.x, t.at.z, 0.4)));
    t.g.stop();
  });

  test('Found watched to its end hands back into Rook\'s talk: the hand-back keeps its last key (Beat.talksOnEnd), and the talk opens on the step after, framed from the side, never the chase between (R30, R33; adapted from the arrival, whose last key was the talk\'s own two-shot: Found is filmed as written)', { timeout: 30_000 }, async () => {
    fakes.story.make = withFound; // the story as in real play: Rook's talk is cued as Found ends
    const { r, g, cams } = await thirdRun({ view: 'third' });
    const host = g as unknown as { showScene(): void; hideScene(): void; handBackFade(l: number): void };
    for (const m of ['showScene', 'hideScene', 'handBackFade'] as const) vi.spyOn(host, m).mockImplementation(() => {}); // the overlay (DOM) aside
    r.control.pause = 'focus';
    r.tick(0);
    r.tick();
    r.control.pause = null;
    for (let n = 0; n < 600 && g.cutscene.playingId !== 'found'; n++) r.tick();
    expect(g.cutscene.playingId).toBe('found');
    for (let n = 0; n < 3000 && g.cutscene.playingId === 'found'; n++) r.tick();
    expect([g.cutscene.playingId, g.cutscene.lastSkipped]).toEqual([null, false]); // watched to its end
    const last = cams.at(-2)!, back = cams.at(-1)!, p = g.player, chase = closeCam(chaseOf(p.x, p.z, p.yaw));
    expect(Math.hypot(back.x - last.x, back.y - last.y, back.z - last.z)).toBeLessThan(0.05); // a 36th of the blend from it
    // The step after: Rook's talk opens, framed from the side, with no frame of the chase between.
    r.tick();
    expect(g.peopleSystem.talkSpot).not.toBeNull();
    expect(cams.at(-1)).not.toEqual(chase);
    expect(cams.at(-1)!.lookY).toBe(CONFIG.CHASE.talk.lookUp); // Rook's two-shot
    g.stop();
  });

  /** The angle in degrees between the looks of cameras `a` and `b`, each from its place to its look point. */
  const turnOf = (a: Cam, b: Cam): number => {
    const ax = a.lookX - a.x, ay = a.lookY - a.y, az = a.lookZ - a.z, bx = b.lookX - b.x, by = b.lookY - b.y, bz = b.lookZ - b.z;
    return (Math.acos(Math.min(1, (ax * bx + ay * by + az * bz) / (Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz)))) * 180) / Math.PI;
  };

  test('an ease between the chase and a scene\'s camera is a push in or out, never a turn: a scene at your eye, entered facing away from its first shot, cuts in, and facing it within sceneTurn eases in; its last camera at your eye looking behind you cuts out, and looking your way eases out (R33; adapted from main\'s finalStart, which the redesign rewrote: a stand-in camera on nameFlash)', { timeout: 30_000 }, async () => {
    const G = -Math.PI / 2, blend = CONFIG.CHASE.sceneBlend, EYE = CONFIG.PLAYER.eye;
    // As main's finalStart filmed you at the gate you stood at: its first half at your eye looking back from the gate's
    // way (G + π), level; the rest at your eye looking the gate's way (G), level: 13° off a chase facing G.
    const half = Math.floor((sceneFor('nameFlash').length * 60) / 2);
    const atGate = (at: { x: number; z: number }) => {
      let k = 0;
      return (f: SceneFrame): SceneFrame => {
        const yaw = k++ < half ? G + Math.PI : G;
        return { ...f, cam: { x: at.x, y: EYE, z: at.z, lookX: at.x + 5 * Math.sin(yaw), lookY: EYE, lookZ: at.z - 5 * Math.cos(yaw), fov: VIEW_FOV } };
      };
    };
    // Facing the gate's way: its first shot, at your eye, looks back the other way.
    const away = await sceneRun('third', 'nameFlash', undefined, G, 2, atGate);
    const A = away.shots.length, first = away.shots[0].cam;
    expect(Math.hypot(first.x - away.at.x, first.y - EYE, first.z - away.at.z)).toBeLessThan(CONFIG.CHASE.sceneNear); // R29 alone would ease
    expect(turnOf(away.chase!, first)).toBeGreaterThan(150);
    for (let i = 0; i < A; i++) expect(away.frames[i].cam, `frame ${i}`).toEqual(away.shots[i].cam); // cut: no eased frame
    expect(away.frames[0].body).toBe(false);
    // Its last camera, at your eye, looks your way (13° off the chase): the way out eases, the blend's first frame.
    const end = away.shots[A - 1].cam, chaseA = chaseOf(away.at.x, away.at.z, G);
    expect(turnOf(end, chaseA)).toBeLessThan(CONFIG.CHASE.sceneTurn);
    expect(away.frames[A].cam).toEqual(closeCam(blendCam(end, chaseA, 1 / 60 / blend, { ...chaseA })));
    // Facing its first shot, 0.3 rad off it: eased in from the chase over 0.6 s.
    const yaw = -G + 0.3, facing = await sceneRun('third', 'nameFlash', undefined, yaw, 2, atGate);
    const F = facing.shots.length;
    expect(turnOf(facing.chase!, facing.shots[0].cam)).toBeLessThan(CONFIG.CHASE.sceneTurn);
    let eased = 0;
    for (let i = 0; i < F && facing.frames[i].t! / blend < 1; i++, eased++) {
      expect(facing.frames[i].cam, `frame ${i}`).toEqual(closeCam(blendCam(facing.chase!, facing.shots[i].cam, facing.frames[i].t! / blend, { ...facing.chase! })));
    }
    expect(eased).toBeGreaterThanOrEqual(35);
    for (let i = eased; i < F; i++) expect(facing.frames[i].cam, `frame ${i}`).toEqual(facing.shots[i].cam);
    // Its last camera is at your eye (you stood at the gate), looking behind you: the way out cuts to the chase.
    const last = facing.shots[F - 1].cam, chaseF = chaseOf(facing.at.x, facing.at.z, yaw);
    expect(Math.hypot(last.x - facing.at.x, last.y - EYE, last.z - facing.at.z)).toBeLessThan(CONFIG.CHASE.sceneNear); // R30 alone would ease
    expect(turnOf(last, chaseF)).toBeGreaterThan(150);
    expect(facing.frames[F].cam).toEqual(closeCam(chaseF));
    expect(facing.frames[F + 1].cam).toEqual(closeCam(chaseF));
  });

  test('a hand-back into a talk that may follow its scene (Beat.talksOnEnd: Rook after Found) keeps its first blend frame however turned, which the talk opening on the step after ends; with no talk open, that next frame cuts to the chase; with no talk to follow, a turned way out cuts at once (R33)', { timeout: 20_000 }, async () => {
    const yaw = 0.4, EYE = CONFIG.PLAYER.eye, u = 1 / 60 / CONFIG.CHASE.sceneBlend;
    /** Every frame of the scene at your eye, looking straight behind you. */
    const behind = (at: { x: number; z: number }) => (f: SceneFrame): SceneFrame => ({
      ...f, cam: { x: at.x, y: EYE, z: at.z, lookX: at.x - 5 * Math.sin(yaw), lookY: EYE, lookZ: at.z + 5 * Math.cos(yaw), fov: VIEW_FOV },
    });
    for (const follows of ['none', 'refused', 'talk'] as const) {
      fakes.story.make = () => [{ id: 'seam', step() {}, talksOnEnd: (id: SceneId) => follows !== 'none' && id === 'nameFlash' }];
      const { r, g, cams, at } = await openRun(yaw);
      r.tick(0);
      r.tick();
      const shots = filmed(g, behind(at));
      g.cutscene.play({ id: 'nameFlash' });
      playOut(r, g);
      const last = shots.at(-1)!.cam, chase = chaseOf(at.x, at.z, yaw);
      expect(cams.at(-2)).toEqual(last);
      expect(turnOf(last, chase)).toBeGreaterThan(160);
      if (follows === 'none') {
        expect(cams.at(-1), follows).toEqual(closeCam(chase)); // a cut, as a far camera's
        g.stop();
        continue;
      }
      expect(cams.at(-1), follows).toEqual(closeCam(blendCam(last, chase, u, { ...chase }))); // the scene's last camera, to within a 400th
      if (follows === 'talk') {
        // The talk the story opened on the step after: its framing, the blend ended (R14).
        const pose = g.peopleSystem.poses.find((q) => q.id !== 'sol' && q.activity !== 'hurt' && q.onStage)!;
        expect(g.peopleSystem.use({ kind: 'talk', npc: pose.id }, { tp: g.clock.timePoint() } as StepFrame)).toBe(true);
        partnerAt(g, at.x + 0.5, at.z - 1.2);
        r.control.pause = 'talk';
        r.tick(100);
        expect(cams.at(-1)).toEqual(twoShot(at.x, at.z, at.x + 0.5, at.z - 1.2, 1));
      } else {
        r.tick(); // no talk opened: the blend toward the chase, a turn, is ended here
        expect(cams.at(-1), follows).toEqual(closeCam(chase));
        r.tick();
        expect(cams.at(-1), follows).toEqual(closeCam(chase));
      }
      g.stop();
    }
  });

  test('a pause landing on the seam into a talk keeps the kept frame while it holds, and the talk opened on the first step after frames it, with no cut to the chase between: Found into Rook\'s talk (adapted from the arrival), the council into Rook\'s; with no talk opened on that step, it cuts then (re-review 3)', { timeout: 60_000 }, async () => {
    const dist = (a: Cam, b: Cam): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    /** Ten frames under a focus pause (the pointer lost: an Esc tap, alt-tab, the tab hidden): each the kept frame, no step. */
    const pausedTen = (r: ReturnType<typeof rig>, g: Game, cams: Cam[], kept: Cam): void => {
      r.control.pause = 'focus';
      for (let i = 0; i < 10; i++) {
        const placed = cams.length;
        r.tick();
        expect(cams.length, `paused ${i}`).toBe(placed + 1);
        expect(cams.at(-1), `paused ${i}`).toEqual(kept);
        expect(g.peopleSystem.talkSpot, `paused ${i}`).toBeNull();
      }
      r.control.pause = null;
    };
    // Found as in real play, its end handed to Rook's talk (the reviewer's probe, made on the arrival).
    fakes.story.make = withFound;
    {
      const { r, g, cams } = await thirdRun({ view: 'third' });
      const host = g as unknown as { showScene(): void; hideScene(): void; handBackFade(l: number): void };
      for (const m of ['showScene', 'hideScene', 'handBackFade'] as const) vi.spyOn(host, m).mockImplementation(() => {}); // the overlay (DOM) aside
      r.control.pause = 'focus';
      r.tick(0);
      r.tick();
      r.control.pause = null;
      for (let n = 0; n < 600 && g.cutscene.playingId !== 'found'; n++) r.tick();
      for (let n = 0; n < 3000 && g.cutscene.playingId === 'found'; n++) r.tick();
      expect([g.cutscene.playingId, g.cutscene.lastSkipped]).toEqual([null, false]);
      const last = { ...cams.at(-2)! }, kept = { ...cams.at(-1)! }, chase = closeCam(chaseOf(g.player.x, g.player.z, g.player.yaw));
      expect(turnOf(last, kept)).toBeLessThan(0.5); // the hand-back's first frame: the last key, all but
      expect(dist(last, kept)).toBeLessThan(0.05);
      pausedTen(r, g, cams, kept);
      r.tick(); // the first step: Rook's talk opens, framed from the side
      expect(g.peopleSystem.talkSpot).not.toBeNull();
      expect(cams.at(-1)).not.toEqual(chase); // never the chase between
      expect(cams.at(-1)!.lookY).toBe(CONFIG.CHASE.talk.lookUp); // Rook's two-shot
      g.stop();
    }
    // (The council's case, its end handed to Rook's talk, went with the council's beat: beta stage 01.)
    // A talk that may follow but is not opened on that first step: the kept frame holds through the pause, then cuts.
    const yaw = 0.4, EYE = CONFIG.PLAYER.eye;
    fakes.story.make = () => [{ id: 'seam', step() {}, talksOnEnd: (id: SceneId) => id === 'nameFlash' }];
    {
      const { r, g, cams, at } = await openRun(yaw);
      r.tick(0);
      r.tick();
      filmed(g, (f) => ({ ...f, cam: { x: at.x, y: EYE, z: at.z, lookX: at.x - 5 * Math.sin(yaw), lookY: EYE, lookZ: at.z + 5 * Math.cos(yaw), fov: VIEW_FOV } }));
      g.cutscene.play({ id: 'nameFlash' });
      playOut(r, g);
      const last = cams.at(-2)!, kept = { ...cams.at(-1)! }, chase = closeCam(chaseOf(at.x, at.z, yaw));
      expect(turnOf(last, chaseOf(at.x, at.z, yaw))).toBeGreaterThan(160);
      expect(kept).not.toEqual(chase);
      pausedTen(r, g, cams, kept);
      r.tick(); // the first step, no talk: the cut
      expect(cams.at(-1)).toEqual(chase);
      g.stop();
    }
  });

  test('a view flip mid-scene applies on the next frame, and a scene ended in first person hands back with no blend (Review Focus 3)', async () => {
    const { r, g, settings, cams, hands, eyes, at } = await openRun(0.4);
    r.tick(0);
    r.tick();
    const far = farFrom(at);
    const shots = filmed(g, tracked(far, at));
    const chase = closeCam(chaseOf(at.x, at.z, 0.4));
    // In third, flipped to first: the next frame is the scene's own key, the lantern back on the camera, the body hidden.
    g.cutscene.play({ id: 'nameFlash' });
    for (let i = 0; i < 30; i++) r.tick();
    expect(cams.at(-1)).toEqual(far);
    settings.view = 'first';
    r.tick();
    expect(cams.at(-1)).toEqual(shots.at(-1)!.cam);
    expect(hands.at(-1)).toBeNull();
    expect(bodyShown(g)).toBe(false);
    // Back to third: the next frame is third again.
    settings.view = 'third';
    r.tick();
    expect(cams.at(-1)).toEqual(far);
    expect(hands.at(-1)).not.toBeNull();
    expect(bodyShown(g)).toBe(true);
    // It ends in first: handed back to the eye, and a switch to third after that is the chase as new, unblended.
    settings.view = 'first';
    const eyed = eyes.mock.calls.length;
    playOut(r, g);
    expect(eyes.mock.calls.length).toBe(eyed + 1);
    settings.view = 'third';
    r.tick();
    expect(cams.at(-1)).toEqual(chase);
    // In first, flipped to third before it ends: third from the next frame, and the hand-back blends.
    for (let i = 0; i < 5; i++) r.tick();
    settings.view = 'first';
    g.cutscene.play({ id: 'nameFlash' });
    for (let i = 0; i < 30; i++) r.tick();
    expect(cams.at(-1)).toEqual(shots.at(-1)!.cam);
    settings.view = 'third';
    r.tick();
    expect(cams.at(-1)).toEqual(far);
    playOut(r, g);
    expect(cams.at(-1)).toEqual(closeCam(blendCam(far, chaseOf(at.x, at.z, 0.4), 1 / 60 / CONFIG.CHASE.sceneBlend, { ...far })));
  });
});

describe('the delete tool wired in (beta stage 10)', () => {
  test('Game.tool steps after the cast; lowered at the start, X raises it once the box has given it, and never before', () => {
    const r = rig(), g = r.game;
    expect(g.systems.indexOf(g.tool)).toBe(g.systems.indexOf(g.cast) + 1);
    r.tick(0);
    r.tick();
    r.input.next = { tool: true };
    r.tick();
    expect(g.tool.raised).toBe(false); // the box still has it
    g.story.tool.taken = true;
    r.input.next = { tool: true };
    r.tick();
    expect(g.tool.raised).toBe(true);
    r.input.next = { tool: true };
    r.tick();
    expect(g.tool.raised).toBe(false);
  });
});

describe('a broken Continue wired in (beta stage 10)', () => {
  test("Disconnected: the clock stands still, the maze is broken, and the window's end is the ending (a rollback)", () => {
    const r = rig({ save: startSave(5), broken: 'dc', book: seen('dc') }), g = r.game;
    expect(g.systems.indexOf(g.loadWindow)).toBe(g.systems.indexOf(g.tool) + 1);
    r.tick(0);
    const t = g.clock.t;
    for (let i = 0; i < 30; i++) r.tick(100);
    expect([g.loadWindow.active, g.loadWindow.broken, g.clock.t]).toEqual([true, true, t]);
    (g.loadWindow as unknown as { left: number }).left = 0.01;
    r.tick(100);
    expect(r.endings.map((e) => e.id)).toEqual(['dc']);
    expect(g.loadWindow.active).toBe(false);
  });

  test('A Week Late: the seven slips on the board; the run as saved has no window and its clock runs', () => {
    const late = rig({ save: startSave(5), broken: 'late' });
    expect(late.game.cast.pinned.map((s) => s.header).at(-1)).toBe('Patch 0.7.7');
    expect(late.game.loadWindow.broken).toBe(false);
    const r = rig({ save: startSave(5) }), g = r.game;
    r.tick(0);
    const t = g.clock.t;
    for (let i = 0; i < 10; i++) r.tick(100);
    expect([g.loadWindow.active, g.clock.t > t, g.cast.pinned]).toEqual([false, true, []]);
  });
});

describe('beta 15d: the patches that change the world', () => {
  test("P9, P10, P11 through a build: the vaults' window, the house doors' strength and the truck's top speed", () => {
    const r = rig(), g = r.game;
    g.clock.jumpTo({ day: 2, phase: 'day', t: 300 });
    r.tick(0);
    r.tick();
    g.betaLog.logEvent('vault', 'v0');
    g.betaLog.logEvent('breakdoor', 'door.hut3');
    g.betaLog.logEvent('truck');
    g.clock.jumpTo(night(2, CONFIG.WAVE_TIMES[0] + 0.5));
    r.tick();
    r.tick();
    const rules = g.betaLog.dev.notes.flatMap((n) => n.lines.map((l) => l.rule));
    expect(rules).toEqual(expect.arrayContaining(['P9', 'P10', 'P11']));
    expect(g.world.vaults.every((v) => v.window === 0.8)).toBe(true);
    const own = g as unknown as { breaks: { host: { strikesScale(kind: string): number } }; truck: { host: { topSpeed(): number } } };
    expect([own.breaks.host.strikesScale('house'), own.breaks.host.strikesScale('fence')]).toEqual([1.5, 1]);
    expect(own.truck.host.topSpeed()).toBeCloseTo(0.8);
  });

  test("TODO 2a by hand: the wheel by the north gate, five times shut and opened on day 2; the gate's walls with it", () => {
    fakes.story.make = () => [northGateBeat()]; // the loop's own beat alone: no opening scene
    const r = rig(), g = r.game;
    r.tick(0);
    g.clock.jumpTo({ day: 2, phase: 'day', t: 100 });
    const s = wheelSpot(g.world), n = g.world.base.gateEdges.N;
    Object.assign(g.player, { x: s.x, z: s.z + 1, yaw: 0 });
    r.tick();
    r.tick();
    expect(r.ui.use).toMatchObject({ kind: 'story', use: 'gateWheel', prompt: 'Turn the gate wheel' });
    for (let i = 0; i < 2 * GATE_PAIRS; i++) {
      r.input.next = { interact: true };
      r.tick();
      for (let k = 0; k < 30; k++) r.tick(100);
      expect(wallsAt(g.world, g.clock.timePoint(), g.run)[n], `turn ${i + 1}`).toBe(i % 2 === 0 ? 1 : 0);
      if (i === 1) expect(g.cast.todos.checklist(g.clock.timePoint())?.lines[0].progress).toBe('1 / 5');
    }
    expect(doneOn(g.betaLog.dev, 'todo.2.a', 2)).toBe(true);
    expect(g.betaLog.dev.log.filter((e) => e.kind === 'todo' && e.subject === 'todo.2.a')).toHaveLength(1);
  });

  test('the narrator sees a return home on the very frame the bell rings', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    r.input.next = { lookDX: 1 };
    r.tick();
    g.clock.jumpTo({ day: 1, phase: 'day', t: PHASE_START.dusk - 1 });
    Object.assign(g.player, { x: ROOM_WAKE.x, z: ROOM_WAKE.z });
    g.betaLog.logEvent('said', 'prompt.ask.1b.0');
    for (let i = 0; i < 25; i++) r.tick(100);
    const marks = g.betaLog.dev.log.filter((e) => e.subject === 'todo.1.b');
    expect(marks.map((m) => m.kind)).toEqual(['todo']);
  });

  test('TODO 4 by hand: one line each day through day 6 avoids a zero day but does not earn the clean Release', () => {
    fakes.story.make = () => makeLoopBeats(); // the wheel and the mementos; the rest of the story has no TODO
    const r = rig(), g = r.game, dev = g.betaLog.dev;
    r.tick(0);
    const ticks = (n: number, ms = 100): void => { for (let i = 0; i < n; i++) r.tick(ms); };
    const press = (): void => {
      r.input.next = { interact: true };
      r.tick();
      r.tick();
    };
    const todos = (): string[] => dev.log.filter((e) => e.kind === 'todo').map((e) => `${e.day}:${e.subject}`);
    // Day 1: in your room as 18:00 strikes.
    g.clock.jumpTo({ day: 1, phase: 'day', t: PHASE_START.dusk - 1 });
    Object.assign(g.player, { x: ROOM_WAKE.x, z: ROOM_WAKE.z });
    r.input.next = { lookDX: 1 }; // the test's start: any input
    ticks(25);
    // Day 2: the wheel, five times there and back.
    g.clock.jumpTo({ day: 2, phase: 'day', t: 100 });
    const w = wheelSpot(g.world);
    Object.assign(g.player, { x: w.x, z: w.z + 1, yaw: 0 });
    ticks(2);
    for (let i = 0; i < 2 * GATE_PAIRS; i++) {
      press();
      ticks(30);
    }
    // Night 2 too: out, seen by a Husk, back.
    g.clock.jumpTo(night(2, CONFIG.NIGHTS.riseAt + 1));
    ticks(2);
    const still = vi.spyOn(g.night, 'step').mockReturnValue('none');
    const out = cellCenter(g.world.vaults[0].cell);
    Object.assign(g.player, { x: out.x, z: out.z });
    ticks(2);
    g.night.husks[0]!.mode = 'chase';
    ticks(2);
    g.night.husks[0]!.mode = 'patrol';
    Object.assign(g.player, { x: 0, z: 4 });
    ticks(2);
    still.mockRestore();
    // Day 3: still in the base's centre through the 21:00 build.
    g.clock.jumpTo({ day: 3, phase: 'dusk', t: CONFIG.DUSK - 1 });
    Object.assign(g.player, { x: 0, z: 0 });
    ticks(100);
    // Day 4: five mementos back on their landmarks.
    g.clock.jumpTo({ day: 4, phase: 'day', t: 50 });
    ticks(2);
    const spots = mementoSpots(g.world);
    for (let i = 0; i < 5; i++) {
      const { lies, place } = spots[i];
      Object.assign(g.player, { x: lies.x, z: lies.z, yaw: Math.atan2(place.x - lies.x, -(place.z - lies.z)) });
      ticks(2);
      expect(r.ui.use, `take ${i}`).toMatchObject({ kind: 'story', use: 'mementoTake' });
      press();
      expect(r.ui.use, `put ${i}`).toMatchObject({ kind: 'story', use: 'mementoPut' });
      press();
      if (i === 3) expect(g.cast.todos.checklist(g.clock.timePoint())?.lines[0].progress).toBe('4 / 5');
    }
    // Day 5: the outer vault's door and back.
    g.clock.jumpTo({ day: 5, phase: 'day', t: 50 });
    Object.assign(g.player, { x: 0, z: 4 });
    ticks(2);
    const outer = g.world.vaults.map((v) => cellCenter(v.cell)).sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z))[0];
    Object.assign(g.player, outer);
    ticks(2);
    Object.assign(g.player, { x: 0, z: 4 });
    ticks(2);
    // Day 6: the cut on the board.
    g.clock.jumpTo({ day: 6, phase: 'day', t: 30 });
    ticks(2);
    g.duties.use({ kind: 'board' }, { tp: g.clock.timePoint() } as StepFrame);
    const board = r.ui.missionBoard;
    board.onCut(board.view!.roster.cards.find((c) => c.cuttable)!.id!);
    board.clickClose();
    ticks(2);
    expect(todos()).toEqual(['1:todo.1.b', '2:todo.2.a', '2:todo.3.a', '3:todo.2.b', '4:todo.4.a', '5:todo.5.a', '6:todo.6.a']);
    expect(zeroTodoDays(dev, 7)).toEqual([]);
    const facts = variantFacts(dev, rosterOf(g.people), null, false);
    expect(humanityOf(dev).reached.o).toBe(0);
    expect(releaseClean(facts)).toBe(false);
  });

  test('§6 lead: a chasing Husk on a person, kept chasing you till it is far from them, is a lead and +2 Humanity', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    g.clock.jumpTo(night(3, CONFIG.NIGHTS.riseAt + 1));
    r.tick();
    vi.spyOn(g.night, 'step').mockReturnValue('none'); // the Husks stand where the test puts them
    const husk = g.night.husks[0]!;
    vi.spyOn(g.peopleSystem, 'poses', 'get').mockReturnValue([{ id: 'mara', x: 40, z: 40, onStage: true } as never]);
    const before = humanityOf(g.betaLog.dev).n;
    Object.assign(husk, { x: 44, z: 40, mode: 'chase' });
    r.tick();
    Object.assign(husk, { x: 40 + LEAD_FAR + 1, z: 40 });
    r.tick();
    expect(g.betaLog.dev.log.filter((e) => e.kind === 'lead').map((e) => e.subject)).toEqual(['mara']);
    expect(humanityOf(g.betaLog.dev).n).toBe(before + 2);
  });
});

describe('No Response end to end (beta stage 10)', () => {
  test('two still minutes, three times over: the wakings say open.wake, open.wake, open.idle2, open.idle3, and the third puts "Get up." on the Today card', { timeout: 120_000 }, () => {
    fakes.story.make = fakes.story.real; // the run's own beats: the waking line is the open beat's
    let save: SaveData | undefined;
    const woke: string[] = [];
    /** The waking lines the story handed the dev's voice, from a spy set before the run's first step. */
    const wake = (spy: { mock: { calls: unknown[][] } }): string[] => spy.mock.calls.map((c) => String(c[0])).filter((id) => id.startsWith('open.'));
    const todo = (g: Game): string[] => g.cast.boardView().todo.cards.flatMap((c) => c.lines.map((l) => l.text));
    for (let pass = 0; pass < 3; pass++) {
      const r = rig({ testStart: true, save }), g = r.game, said = vi.spyOn(g.voice, 'sayCue');
      r.tick(0);
      r.tick();
      for (let i = 0; i < 1300 && r.endings.length === 0; i++) r.tick(100);
      expect(r.endings.map((e) => e.id), `pass ${pass}`).toEqual(['idle']);
      woke.push(...wake(said));
      expect(todo(g), `pass ${pass}`).not.toContain(TODO_EXTRA.getup);
      r.ui.blackout.finish();
      expect(r.restarts.map((x) => x.after)).toEqual(['day1']);
      save = day1Save(r.restarts[0].live, 'idle');
      expect(save.story!.idles).toBe(pass + 1);
      g.dispose(); // its frames stop: the rigs share one frame queue
    }
    const r = rig({ testStart: true, save }), g = r.game, said = vi.spyOn(g.voice, 'sayCue');
    r.tick(0);
    for (let i = 0; i < 100; i++) r.tick(100);
    woke.push(...wake(said));
    expect(woke).toEqual(['open.wake', 'open.wake', 'open.idle2', 'open.idle3']);
    expect(todo(g)).toContain(TODO_EXTRA.getup);
  });
});

describe('beta stage 09: out in the grey zone', () => {
  /** `n` steps of 0.1 s with the stick held forward, facing `yaw` (0 is north, -z), while `more` says so. */
  const walk = (r: ReturnType<typeof rig>, yaw: number, n: number, more: () => boolean = () => true): void => {
    for (let i = 0; i < n && more(); i++) {
      r.game.player.yaw = yaw;
      r.input.next = { forward: 1 };
      r.tick(100);
    }
  };

  test('enterGrey puts you out there in its flat grey, the sky dome hidden, the map held, the wall yours; through the opening you are home', () => {
    const r = rig(), g = r.game;
    filmed(r);
    r.tick(0);
    g.clock.jumpTo({ day: 2, phase: 'day', t: 100 });
    r.tick();
    const showSky = vi.spyOn(g.view, 'showSky'), held = vi.spyOn(r.ui, 'holdMap');
    const from = { x: g.player.x, z: g.player.z, yaw: 0.5, way: 'hole' as const };
    g.grey.enterGrey(from);
    g.view.camera.position.set(g.player.x, 1.7, g.player.z); // this kit's placeEye stands still: the eye put by hand
    r.tick(100);
    expect(isGray(g.player.x, g.player.z)).toBe(true);
    expect((g.view.scene.background as THREE.Color).getHex()).toBe(GREY);
    expect(showSky).toHaveBeenLastCalledWith(false);
    expect(held).toHaveBeenLastCalledWith(true);
    expect(g.view.scene.getObjectByName('grey')!.visible).toBe(true);
    // Beside the opening the wall holds you on its face.
    Object.assign(g.player, { x: GREY_ORIGIN.x + 10, z: GREY_ORIGIN.z - 2 });
    walk(r, Math.PI, 12);
    expect(g.player.z).toBeLessThanOrEqual(GREY_ORIGIN.z - CONFIG.WALL_T / 2 - CONFIG.PLAYER.radius + 1e-3);
    expect(isGray(g.player.x, g.player.z)).toBe(true);
    // Through the opening while it is open: home, where you left from, facing in; the grey hidden, the sky back.
    Object.assign(g.player, { x: GREY_ORIGIN.x, z: GREY_ORIGIN.z - 2 });
    walk(r, Math.PI, 12, () => isGray(g.player.x, g.player.z));
    expect([g.player.x, g.player.z, g.player.yaw]).toEqual([from.x, from.z, from.yaw + Math.PI]);
    g.view.camera.position.set(g.player.x, 1.7, g.player.z);
    r.tick(100);
    expect(g.view.scene.getObjectByName('grey')!.visible).toBe(false);
    expect(showSky).toHaveBeenLastCalledWith(true);
  });
});

describe('beta stage 12: each Stay and Dev ending, from its trigger to its card', () => {
  /** A run where every ending is new (its scene is asked for), the scenes kept and not played: a test ends each by hand. */
  const endRig = (over: Parameters<typeof rig>[0] = {}) => {
    const r = rig({ book: {}, ...over }), g = r.game;
    const play = vi.spyOn(g.cutscene, 'play').mockImplementation(() => {});
    const start = vi.spyOn(r.ui.blackout, 'start');
    const said = vi.spyOn(g.voice, 'sayCue');
    r.tick(0);
    r.tick();
    return { r, g, play, start, said };
  };
  type EndRig = ReturnType<typeof endRig>;
  /** `n` steps of 0.1 s, or until an ending is reached. */
  const until = (c: EndRig, n: number): void => {
    for (let i = 0; i < n && c.r.endings.length === 0; i++) c.r.tick(100);
  };
  /** The player put at `from` facing `at`, and E pressed there: the use offered just before. */
  const useAt = (c: EndRig, at: { x: number; z: number }, from = at): Interaction | null => {
    const dx = at.x - from.x, dz = at.z - from.z;
    Object.assign(c.g.player, { x: from.x, z: from.z, yaw: dx === 0 && dz === 0 ? c.g.player.yaw : Math.atan2(dx, -dz) });
    c.r.tick();
    const offered = c.r.ui.use as Interaction | null;
    c.r.input.next = { interact: true };
    c.r.tick();
    return offered;
  };
  /**
   * `id` reached, once: its scene asked for at its site (story/endingSites: the exit's places, your room, the hatch, the
   * gone), and after it the card (its name on the black); under the black the next run is told which ending it follows,
   * which its first line answers (S6.1 and S6.2: tests/story/endingsBScript).
   */
  const toCard = (c: EndRig, id: BookId, movie: SceneId = `end.${id}` as SceneId): SceneSite => {
    expect(c.r.endings.map((e) => e.id)).toEqual([id]);
    const asked = c.play.mock.calls.map(([q]) => q as { id: string; site?: SceneSite });
    const scene = asked.find((q) => q.id === movie);
    expect(scene, `${movie} among ${asked.map((q) => q.id)}`).toBeDefined();
    const site = scene!.site!;
    expect(site.exit).toBeDefined();
    if ((B_ENDINGS as readonly string[]).includes(id)) expect([site.site, site.cage?.x, Array.isArray(site.gone)]).toEqual([{ x: ROOM_WAKE.x, z: ROOM_WAKE.z, yaw: ROOM_WAKE.yaw }, expect.any(Number), true]);
    c.g.cutscene.onDone!(movie, false, []);
    expect(c.start.mock.calls.at(-1)![2]).toBe(endingTitle(id));
    c.r.ui.blackout.finish();
    expect(c.r.deathEndings.at(-1)).toEqual({ id, first: true });
    return site;
  };
  /** A step back into the exit cell from the `// TODO` wall, facing it. */
  const atTodo = (c: EndRig): Interaction | null => {
    const todo = worldSpots(c.g.world).todo, mid = cellCenter(todo.cell), d = Math.hypot(mid.x - todo.at.x, mid.z - todo.at.z);
    return useAt(c, todo.at, { x: todo.at.x + ((mid.x - todo.at.x) / d) * 0.8, z: todo.at.z + ((mid.z - todo.at.z) / d) * 0.8 });
  };
  const builtOn = (g: Game, day: number, build: number): boolean => g.betaLog.dev.notes.some((n) => n.day === day && n.build === build);
  const lastNight = (choice?: 'all' | 'coop' | 'white'): SaveData => {
    const save = { ...startSave(5), cycle: NIGHT_SEVEN - 1 };
    if (choice) setFlag(save.people, n6Flag(choice), NIGHT_SIX);
    return save;
  };

  test('the last night cannot be slept through into a day-eight save', () => {
    fakes.story.make = fakes.story.real;
    const c = endRig({ save: lastNight() });
    c.g.clock.jumpTo(night(NIGHT_SEVEN, 20));
    until(c, 3);
    const shelter = BASE_PROPS.find((p) => p.kind === 'shelter')!;
    expect(useAt(c, BEDROLL_ANCHOR, toWorld(shelter, 0, 0))).not.toMatchObject({ kind: 'bedroll' });
    c.g.clock.jumpTo(night(NIGHT_SEVEN, CONFIG.FINAL.holdAt - 0.1));
    until(c, 4);
    expect(c.r.endings.map((e) => e.id)).toEqual(['ship']);
    expect(c.g.clock.day).toBe(NIGHT_SEVEN);
  });

  test("Release: night 7's 21:00 has the _cut/ bar across the sky and EMPTIED on the notes; Walk out at the // TODO cell", () => {
    const c = endRig({ save: lastNight() }), g = c.g;
    g.clock.jumpTo(tpAt(NIGHT_SEVEN, '21:00'));
    c.r.tick();
    expect(g.lastNights.screenState('cutbar')).toBe('on');
    expect(g.betaLog.dev.notes.find((n) => n.day === NIGHT_SEVEN && n.build === 1)!.lines[0]!.text).toMatch(/^EMPTIED {2}_cut\/ \(\d+ items\)$/);
    expect(atTodo(c)).toMatchObject({ kind: 'story', use: 'shipOut' });
    toCard(c, 'ship');
  });

  /** Night 7 after "Everyone, together." with everyone back: the nine in reserve and Remy rescued (§11.1 met). */
  const everyoneNight = (): SaveData => {
    const save = lastNight('all');
    rosterOf(save.people).reserves.push(...UNNAMED_ACTORS);
    setFlag(save.people, rescuedFlag('you'), NIGHT_SIX);
    return save;
  };

  test("Everyone: no builds on night 7, the talk typed and answered on the board, and its dawn ahead of the deadline's Release", () => {
    fakes.story.make = fakes.story.real; // the run's own beats: the deadline would cue Release at the hold
    const c = endRig({ save: everyoneNight() }), g = c.g;
    g.clock.jumpTo(tpAt(NIGHT_SEVEN, '21:00'));
    c.r.tick();
    expect(c.said.mock.calls.map(([id]) => id)).toContain('n7.talk.why');
    const board = BASE_PROPS.find((p) => p.kind === 'board')!;
    expect(useAt(c, toWorld(board, 0, board.d / 2), toWorld(board, 0, board.d / 2 + 1))).toEqual({ kind: 'board' });
    expect([fakes.Talk.last!.isOpen, fakes.Talk.last!.shown, c.r.ui.board.isOpen, g.lastNights.holding()]).toEqual([true, NIGHT_TALK[0], false, true]);
    fakes.Talk.last!.isOpen = false;
    fakes.Talk.last!.reply(1);
    expect(c.said.mock.calls.at(-1)!.slice(0, 2)).toEqual(['n7.talk.why.1', NIGHT_TALK[0]!.answers[1]]);
    g.clock.jumpTo(night(NIGHT_SEVEN, CONFIG.FINAL.holdAt - 0.02));
    until(c, 20);
    expect([1, 2, 3].map((b) => builtOn(g, NIGHT_SEVEN, b))).toEqual([false, false, false]);
    expect(toCard(c, 'all').crowd!.length).toBeGreaterThanOrEqual(10);
  });

  test('Everyone re-read at the hold (beta 15d): someone cut on day 7 after the pick, and the dawn is Release, not Everyone', () => {
    fakes.story.make = fakes.story.real;
    const c = endRig({ save: everyoneNight() }), g = c.g;
    g.clock.jumpTo(tpAt(NIGHT_SEVEN, '10:00'));
    c.r.tick();
    expect(g.cast.cutOnBoard('kit')).toBe(true);
    g.clock.jumpTo(night(NIGHT_SEVEN, CONFIG.FINAL.holdAt - 0.02));
    until(c, 20);
    expect(c.r.endings.map((e) => e.id)).toEqual(['ship']);
  });

  test('Co-Developer: the desk in your room opens the editor and holds the night; Done is the ending', () => {
    const c = endRig({ save: lastNight('coop') }), g = c.g;
    g.clock.jumpTo(tpAt(NIGHT_SEVEN, '22:00'));
    c.r.tick();
    expect(useAt(c, ROOM_WAKE)).toMatchObject({ kind: 'story', use: 'editorSit' });
    const ed = fakes.Editor.last!;
    expect([ed.isOpen, g.lastNights.holding()]).toEqual([true, true]); // it holds the night (RunControl's talk pause)
    ed.isOpen = false;
    ed.done();
    c.r.tick();
    toCard(c, 'coop');
  });

  test('"Let me go." on night 6: Walk out at the // TODO cell is White, filmed at the door in its own take (end.white.go)', () => {
    const save = { ...startSave(5), cycle: NIGHT_SIX - 1 };
    setFlag(save.people, n6Flag('white'), NIGHT_SIX);
    const c = endRig({ save }), g = c.g;
    g.clock.jumpTo(tpAt(NIGHT_SIX, '23:00'));
    c.r.tick();
    expect(atTodo(c)).toMatchObject({ kind: 'story', use: 'letGoOut' });
    expect(toCard(c, 'white', 'end.white.go').take).toBe('go');
  });

  test('the Strike: eight told today and you still at the fire at 21:00: no build, then Strike', () => {
    const save = { ...startSave(5), cycle: 2 };
    ROSTER_START.slice(0, 8).forEach((id) => setFlag(save.people, strikeFlag(id), 3));
    const c = endRig({ save }), g = c.g;
    g.clock.jumpTo(tpAt(3, '20:59'));
    const fire = BASE_PROPS.find((p) => p.id === 'campfire')!;
    Object.assign(g.player, { x: fire.x + 2.5, z: fire.z });
    until(c, 400);
    expect(builtOn(g, 3, 1)).toBe(false);
    expect(g.betaLog.dev.log.some((e) => e.kind === 'strike' && e.day === 3)).toBe(true);
    toCard(c, 'strike');
  });

  test('Shelved: two days mostly in the base with no TODO, and a third in the base: its 21:00 has no build, and it is Shelved', () => {
    const dev = newDev();
    for (const day of [1, 2]) appendEntry(dev, { day, tp: 650, kind: 'inbase', n: 80, p: dev.pass });
    const c = endRig({ save: { ...startSave(5), cycle: 2, dev } }), g = c.g;
    g.clock.jumpTo(tpAt(3, '20:58'));
    until(c, 400);
    expect(g.betaLog.dev.log.filter((e) => e.kind === 'inbase').map((e) => [e.day, e.n])).toEqual([[1, 80], [2, 80], [3, 100]]);
    expect(builtOn(g, 3, 1)).toBe(false);
    toCard(c, 'axed');
  });

  test('Too Soon: a message left with no reply; its 21:00 has no build, and it is Too Soon', () => {
    const c = endRig({ save: { ...startSave(5), cycle: 1 } }), g = c.g;
    expect(g.cast.leaveMessage('out')).toBe(true);
    g.clock.jumpTo(tpAt(2, '20:59'));
    until(c, 400);
    expect(builtOn(g, 2, 1)).toBe(false);
    toCard(c, 'scare');
  });

  test('Nobody Left: the tenth name deleted', () => {
    const c = endRig({ save: { ...startSave(5), cycle: 1 } }), g = c.g;
    for (const who of ['ivo', 'cass', 'oren', 'juno', 'bram', 'ewan', 'fen', 'wren', 'arlo'] as const) deleteName(g.story.tool, who, 1);
    (g.tool as unknown as { hit(t: ShotTarget, day: number): void }).hit({ kind: 'person', id: 'kit', x: 0, z: 0 }, 2);
    toCard(c, 'clear');
  });

  test('No Response: two still minutes on day 1', { timeout: 60_000 }, () => {
    const c = endRig({ testStart: true });
    until(c, 1300);
    toCard(c, 'idle');
  });

  test("Disconnected: Husks stuck in the walls from the start; the window's end is the ending, the maze still broken under its scene", () => {
    const c = endRig({ save: startSave(5), broken: 'dc' }), g = c.g;
    expect(g.night.standingCount).toBe(4);
    (g.loadWindow as unknown as { left: number }).left = 0.01;
    c.r.tick(100);
    expect(g.loadWindow.broken).toBe(true);
    toCard(c, 'dc');
  });

  test('A Week Late: dust, three of the ten gone for the unnamed, the sealed door open; the window\'s end is the ending', () => {
    const c = endRig({ save: startSave(5), broken: 'late' }), g = c.g;
    expect(g.lastNights.screenState('dust')).toBe('on');
    expect(rosterOf(g.people).slots.filter((s) => s.who === 'unnamed')).toHaveLength(3);
    expect(g.run.coreDoorOpen).toBe(true);
    (g.loadWindow as unknown as { left: number }).left = 0.01;
    c.r.tick(100);
    expect(toCard(c, 'late').gone).toHaveLength(3);
  });
});

// Beta stage 11: each of the Up, Down and Out endings, from the cue its trigger sends (the beats' own tests send it:
// climbBeat for No Walls, Sunset and Not Responding; worldBeat for Write Yourself and White; burrowBeat and huskSystem
// for Swap, Stand-In and Recycle Bin; grey for Off the Map, Keep Them Company and The First Game) through the run to
// its own scene, the dev's lines typed, its card, and the black on its name.
describe('beta stage 11: the Up, Down and Out endings, from their cues to their cards', () => {
  const GREY_AT = { x: GREY_ORIGIN.x, z: GREY_ORIGIN.z - 15, yaw: Math.PI };
  const CASES: [id: BookId, site: SceneSite | undefined, scene: SceneId][] = [
    ['nowall', undefined, 'end.nowall'], ['sunset', undefined, 'end.sunset'], ['crash', undefined, 'end.crash'], ['write', undefined, 'end.write'],
    ['swap', undefined, 'end.swap'], ['double', undefined, 'end.double'], ['bin', undefined, 'end.bin'], ['out', { site: GREY_AT }, 'end.out'],
    ['stay', { site: GREY_AT }, 'end.stay'], ['first', { site: GREY_AT }, 'end.first'], ['white', undefined, 'end.white'], ['white', { take: 'go' }, 'end.white.go'],
  ];
  for (const [id, site, scene] of CASES) {
    test(`${scene}: its own scene plays, the dev types its lines, its card shows, then the black on "${endingTitle(id)}"`, () => {
      const cues: StoryCue[] = [];
      fakes.story.make = () => [{ id: 'cues', step: (_c, _i, out) => void out.push(...cues.splice(0)) } satisfies Beat];
      const r = rig({ settings: { ...SETTINGS, view: 'first' } }), g = r.game;
      r.tick(0);
      r.tick();
      Object.assign(g.view, { placeCamera() {}, dimLights() {} });
      vi.spyOn(g.cutscene, 'draw').mockImplementation(() => {}); // the overlay needs a DOM
      const said = vi.spyOn(g.voice, 'sayCue'), advance = vi.spyOn(g.cutscene, 'advance'), start = vi.spyOn(r.ui.blackout, 'start');
      cues.push({ kind: 'ending', id, ...(site ? { site } : {}) });
      r.tick();
      expect(g.cutscene.playingId).toBe(scene);
      for (let i = 0; i < 400 && g.cutscene.playingId === scene; i++) r.tick(100);
      expect(g.cutscene.playingId).toBeNull();
      const cards = advance.mock.results.map((x) => (x.value as SceneFrame | null)?.card).filter((c): c is string => typeof c === 'string');
      expect(cards.at(-1)).toBe(S5[id].card);
      const lines = (SCENES[scene]!.cues.filter((c) => c.kind === 'dev') as { id: string; text: string }[]).map((c) => [c.id, c.text]);
      expect(said.mock.calls.map((c) => [c[0], c[1]])).toEqual(lines);
      expect(start.mock.calls[0]?.[2]).toBe(endingTitle(id));
      expect(r.endings.map((e) => e.id)).toContain(id);
    });
  }

  test('Not Responding: the frame is frozen from the first frame of its scene (nothing new drawn), and drawn again after it', () => {
    const cues: StoryCue[] = [];
    fakes.story.make = () => [{ id: 'cues', step: (_c, _i, out) => void out.push(...cues.splice(0)) } satisfies Beat];
    const r = rig(), g = r.game;
    r.tick(0);
    r.tick();
    Object.assign(g.view, { placeCamera() {}, dimLights() {} });
    vi.spyOn(g.cutscene, 'draw').mockImplementation(() => {});
    const draw = vi.spyOn(g.view, 'draw');
    cues.push({ kind: 'ending', id: 'crash' });
    r.tick();
    r.tick(100);
    r.tick(100);
    expect(g.cutscene.playingId).toBe('end.crash');
    expect(draw).not.toHaveBeenCalled(); // the scene starts before the frame is drawn: the canvas keeps the play frame before it
    for (let i = 0; i < 400 && g.cutscene.playingId !== null; i++) r.tick(100);
    expect(g.cutscene.playingId).toBeNull();
    r.tick();
    expect(draw).toHaveBeenCalled(); // the effect went with the scene
  });
});

test('Use keeps the item visible in first person and releases the chain on contact', () => {
  const run = newLiftRun();
  fakes.story.make = () => [liftBeat(run)];
  const r = rig(), g = r.game;
  const say = vi.spyOn(g.cutscene, 'say').mockImplementation(() => {}); // the DOM caption is outside this rig
  r.tick(0);
  g.clock.jumpTo({ day: 3, phase: 'day', t: 100 });
  r.tick();
  const hand = g.view.scene.getObjectByName('liftHand')!;
  const use = (at: {x: number; z: number}) => {
    Object.assign(g.player, { x: at.x, z: at.z + 1, yaw: 0 });
    r.tick();
    r.input.next = { interact: true };
    r.tick();
  };
  expect(hand.visible).toBe(false);
  use(AXE_SPOT);
  expect(g.story.lift.axes).toEqual(['bram']);
  expect(hand.visible).toBe(true);
  for (let i = 0; i < 8; i++) r.tick(100);
  expect(hand.visible).toBe(true);
  for (let i = 0; i < LIFT.strikes; i++) {
    use(CHAIN_AT);
    expect(run.strikes).toBe((i + 1) % LIFT.strikes);
    if (i === LIFT.strikes - 1) break;
    for (let j = 0; j < 8; j++) r.tick(100);
  }
  expect(g.story.lift.chain).toBe('none');
  expect(say).toHaveBeenCalledWith('rook', expect.any(String));
  expect(g.view.scene.getObjectByName('liftDebris')!.visible).toBe(false);
  for (let i = 0; i < 3; i++) r.tick(100);
  expect(g.view.scene.getObjectByName('liftDebris')!.visible).toBe(true);
  expect(hand.visible).toBe(true);
  g.people.hands = 'meal';
  for (let i = 0; i < 8; i++) r.tick(100);
  expect(hand.visible).toBe(false);
});

describe('beta 15e: the axe on a Husk wired in (§8.2)', () => {
  /** A night with the Husks out and awake, the axe in hand, you 1.5 m south of Husk `id` facing it. */
  const atHusk = (id: number) => {
    const r = rig(), g = r.game;
    r.tick(0);
    g.clock.jumpTo(night(3, CONFIG.NIGHTS.riseAt + 5));
    r.tick();
    (g.night as unknown as { rising: number[] }).rising.fill(0); // risen
    g.story.lift.axes = ['bram'];
    const h = g.night.husks.find((x) => x.id === id)!;
    h.mode = 'patrol';
    Object.assign(g.player, { x: h.x, z: h.z + 1.5, yaw: 0, pitch: 0 });
    r.tick(); // it wakes with you beside it
    h.mode = 'patrol';
    Object.assign(h, { x: g.player.x, z: g.player.z - 1.5, path: [] });
    return { r, g, h };
  };

  test('Use swings it: the Husk is knocked back staggering, and the log has hithusk (P6 at the build)', () => {
    const { r, g, h } = atHusk(2);
    const from = { x: g.player.x, z: g.player.z }, before = Math.hypot(h.x - from.x, h.z - from.z);
    r.input.next = { interact: true };
    r.tick();
    expect(h.mode).toBe('struck');
    for (let i = 0; i < 10; i++) r.tick();
    expect(Math.hypot(h.x - from.x, h.z - from.z)).toBeGreaterThan(before);
    expect(g.betaLog.dev.log.filter((e) => e.kind === 'hithusk').map((e) => e.subject)).toEqual(['oren']);
    expect(g.axe.swinging).toBe(true);
  });

  test("NPC_05: the swing stops Bram's Husk, reaching out; no hithusk", () => {
    const { r, g, h } = atHusk(4);
    r.input.next = { interact: true };
    r.tick();
    expect(h.mode).toBe('reach');
    expect(g.betaLog.dev.log.some((e) => e.kind === 'hithusk')).toBe(false);
  });
});

describe("beta 15e: the delete tool on `_cut/`'s sleepers", () => {
  test('below by day, the tool raised at a sleeper in its bed: a shot deletes its name, and its bed is empty', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    g.clock.jumpTo({ day: 3, phase: 'day', t: 60 });
    r.tick();
    g.story.tool.taken = true;
    const bed = bedsOf([])[0], at = pathCentre(bed.cell);
    Object.assign(g.player, { x: at.x, z: at.z, yaw: Math.atan2(bed.spot.x - at.x, -(bed.spot.z - at.z)), pitch: 0 });
    g.view.camera.position.set(at.x, 1.7, at.z); // the ring is the drawn camera's: this rig's draws place none
    g.view.camera.rotation.set(0, 0 - g.player.yaw, 0);
    r.input.next = { tool: true };
    r.tick();
    r.input.next = { fire: true };
    r.tick();
    expect(g.story.tool.deleted.map((d) => d.who)).toEqual(['ivo']);
    expect(inBed(bed, g.people.story.flags, g.clock.timePoint())).toBe(false);
    expect(g.betaLog.dev.log.filter((e) => e.kind === 'delete').map((e) => e.subject)).toEqual(['ivo']);
  });
});

describe('beta 15e: a called Husk across a reload', () => {
  test("a Continue of a dawn that had Ivo's Husk following you: by day nobody follows; at the night it rises beside you, following", () => {
    const save = startSave(5);
    save.cycle = 2;
    save.story!.husks.called = ['ivo'];
    const r = rig({ save }), g = r.game;
    r.tick(0);
    r.tick();
    expect(g.night.following()).toEqual([]);
    const at = cellCenter(cellIdx(MID - 20, MID - 20));
    Object.assign(g.player, { x: at.x, z: at.z, yaw: 0 });
    g.clock.jumpTo(night(3, CONFIG.NIGHTS.riseAt + 1));
    r.tick();
    expect(g.night.following()).toEqual([0]);
    // The next dawn's save keeps it.
    g.night.dawn();
    g.husks.onDawn!(3);
    expect(g.story.husks.called).toEqual(['ivo']);
  });
});

describe('beta 15e: the wall-top name notes', () => {
  test("up on the top by the Ashen Reach statue, Use reads Cass's note: her name learned", () => {
    fakes.story.make = () => [wallNotesBeat()]; // the rig's story runs only the beats a test gives it
    const r = rig(), g = r.game;
    r.tick(0);
    g.clock.jumpTo({ day: 2, phase: 'day', t: 60 });
    r.tick();
    const n = wallNotes(g.world).find((k) => k.source === 'cass.note')!;
    const along = n.yaw === 0 ? { x: 0, z: 0.6 } : { x: 0.6, z: 0 };
    const at = { x: n.x + along.x, z: n.z + along.z };
    const raised = isRaised(ladderStep(g.betaLog.dev)); // the night's builds may have raised the walls already
    g.story.climb.up = { ...at, y: noteY(n, raised), sit: false }; // where the climb keeps you while you are up
    Object.assign(g.player, { ...at, yaw: Math.atan2(n.x - at.x, -(n.z - at.z)), pitch: 0 });
    r.tick();
    expect(hasFlag(g.people, 'learned.cass')).toBe(false);
    r.input.next = { interact: true };
    r.tick();
    expect(hasFlag(g.people, 'learned.cass')).toBe(true);
    expect(g.husks.learned).toContain('cass');
  });
});

describe('the jump (Space; live dev narrator, Task 2)', () => {
  /**
   * A day-2 run whose one beat is the climb's, up on a top at the start of `pick`'s jump (as a reload there puts you),
   * looking its way; every eye drawn and every height your body is drawn at kept.
   */
  const upRig = (pick: typeof gapSite) => {
    fakes.story.make = () => [climbBeat()];
    const r = rig(), g = r.game;
    // Up there before the beat's first step, as a load is: it takes the save's top then (and only then).
    const raised = isRaised(ladderStep(g.betaLog.dev)), tp = g.clock.timePoint();
    const s = pick({ layout: g.world, pose: shiftPoseAt(g.world, tp), raised, pads: [] }, 3);
    g.story.climb.up = { ...s.from, y: CONFIG.WALL_H, sit: false };
    Object.assign(g.player, { ...s.from, yaw: s.yaw, pitch: 0 });
    r.tick(0);
    r.tick();
    expect(g.storySystem.rules()).toMatchObject({ sprint: true, top: { y: CONFIG.WALL_H } });
    const eyes: number[] = [], bodies: number[] = [];
    Object.assign(g.view, { placeEye: (_p: unknown, _shake: number, _seconds: number, eye: number) => void eyes.push(eye) });
    const update = g.you.update.bind(g.you);
    vi.spyOn(g.you, 'update').mockImplementation((x, y, ...rest) => {
      bodies.push(y);
      update(x, y, ...rest);
    });
    return { r, g, s, eyes, bodies };
  };
  const logged = (g: Game): string[] => g.betaLog.dev.log.filter((e) => ['jump', 'jumpgap', 'fell'].includes(e.kind)).map((e) => `${e.kind} ${e.n}`);

  test("a walking jump at an angle off the wall's line flies on: the take-off step is the flight's, not the top's walk (a pad beside the wall)", () => {
    const { r, g } = upRig((w, n) => {
      const s = gapSite(w, n);
      return { ...s, yaw: s.yaw + 0.5 }; // 29° off the wall: the take-off step walks off its line
    });
    for (let i = 0; i < 6; i++) { // walking first, as a player does: the top's walk rides you along its line
      r.input.next = { forward: 1 };
      r.tick();
    }
    // The browser (2026-12-05): on the take-off frame the top's walk put you back on its line (2 cm), and the flight,
    // moved since its step, was over the next frame. Nothing puts you on the tops once you are in the air.
    const ride = vi.spyOn(g['topWalk'], 'step'); // private: the top's walk, watched for the take-off frame
    r.input.next = { forward: 1, jump: true };
    r.tick();
    expect(g.airborne).toBe(true);
    expect(ride).not.toHaveBeenCalled();
    r.tick();
    expect(g.airborne).toBe(true);
    for (let i = 0; i < 20; i++) r.tick();
    expect(g.airborne).toBe(true); // a second in the air (CONFIG.JUMP.air) at 60 frames
  });

  test('a sprint jump crosses a gap to the next top: Space with Shift held, 12 m through the air, the eye and your body up 1.2 m at its height, and you stand on the top across', () => {
    const { r, g, s, eyes, bodies } = upRig(gapSite);
    const y = CONFIG.WALL_H, eye = CONFIG.PLAYER.eye;
    r.input.next = { forward: 1, sprint: true, jump: true };
    r.tick();
    expect(g.airborne).toBe(true);
    for (let i = 0; i < 80 && g.airborne; i++) r.tick(); // the stick let go: a jump flies on as it left
    expect(g.airborne).toBe(false);
    expect(Math.hypot(g.player.x - s.to.x, g.player.z - s.to.z)).toBeLessThan(0.5); // the take-off step's walk and a frame's rounding
    for (let i = 0; i < 5; i++) r.tick();
    expect(g.storySystem.rules().top).toMatchObject({ y });
    expect(r.deaths).toEqual([]);
    expect(Math.max(...eyes)).toBeGreaterThan(eye + y + 1.1);
    expect(eyes.at(-1)).toBeGreaterThan(eye + y - 0.04);
    expect(eyes.at(-1)).toBeLessThan(eye + y); // the eye absorbs landing while the body already stands
    expect(bodies.at(-1)).toBeCloseTo(y, 6);
    for (let i = 0; i < 10; i++) r.tick();
    expect(eyes.at(-1)).toBeCloseTo(eye + y, 6);
    expect(Math.max(...bodies)).toBeGreaterThan(y + 1.1);
    expect(bodies.at(-1)).toBeCloseTo(y, 6);
    expect(logged(g)).toEqual(['jump 1', 'jumpgap 1']);
  });

  test('a jump to nowhere falls to your room (fell)', () => {
    const { r, g } = upRig(nowhereSite);
    r.input.next = { forward: 1, jump: true };
    r.tick();
    for (let i = 0; i < 80 && g.airborne; i++) r.tick();
    r.tick();
    expect(g.storySystem.rules().top).toBeUndefined();
    expect(Math.hypot(g.player.x - BEDROLL_ANCHOR.x, g.player.z - BEDROLL_ANCHOR.z)).toBeLessThan(0.01);
    expect(logged(g)).toEqual(['jump 1', 'fell 1']);
  });

  test('on the ground a jump is a hop where you stand: up and down in 0.72 seconds, no walk under it, one press one jump; sat on a top there is none', () => {
    fakes.story.make = () => [climbBeat()];
    const r = rig(), g = r.game;
    r.tick(0);
    g.clock.jumpTo({ day: 2, phase: 'day', t: 60 });
    r.tick();
    const eyes: number[] = [];
    Object.assign(g.view, { placeEye: (_p: unknown, _shake: number, _seconds: number, eye: number) => void eyes.push(eye) });
    const at = { x: g.player.x, z: g.player.z };
    r.input.next = { jump: true };
    r.tick();
    expect(g.airborne).toBe(true);
    let frames = 0;
    for (; frames < 120 && g.airborne; frames++) r.tick();
    expect(frames).toBeGreaterThanOrEqual(41); // 0.72 s at 60 Hz, including the take-off frame
    expect(frames).toBeLessThanOrEqual(45);
    expect([g.player.x, g.player.z]).toEqual([at.x, at.z]);
    expect(Math.max(...eyes)).toBeCloseTo(CONFIG.PLAYER.eye + 0.635, 2);
    expect(eyes.at(-1)).toBeCloseTo(CONFIG.PLAYER.eye, 6);
    expect(logged(g)).toEqual(['jump 1']);
  });
});

describe('beta 15e: Remy (NPC_10) restored', () => {
  test('brought up from _cut/ to a free slot he holds it, stands by the campfire by day, and is gone at night', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    g.clock.jumpTo({ day: 3, phase: 'day', t: 60 });
    rosterOf(g.people).slots[3] = { who: null, since: 2 };
    expect(g.cast.arrive('remy')).toBe('slot');
    r.tick();
    expect(rosterOf(g.people).slots[3].who).toBe('remy');
    expect(g.remy.standing).toEqual(REMY_BY_FIRE);
    expect(g.cast.inBase('rook')).toBe(true); // the pool's people as ever
    g.clock.jumpTo({ day: 3, phase: 'night', t: 30 });
    r.tick();
    expect(g.remy.standing).toBeNull();
  });

  test('with the roster full he waits by the lift; Wait keeps him there as a reserve', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    g.clock.jumpTo({ day: 3, phase: 'day', t: 60 });
    expect(g.cast.arrive('remy')).toBe('full');
    r.tick();
    expect(g.remy.standing).toEqual(REMY_BY_LIFT);
    g.cast.waitOnBoard();
    r.tick();
    expect(rosterOf(g.people).reserves).toContain('remy');
    expect(g.remy.standing).toEqual(REMY_BY_LIFT);
  });
});
