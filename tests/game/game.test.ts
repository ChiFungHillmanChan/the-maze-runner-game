import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import type { MusicFrame } from '../../src/audio/musicDirector';
import { PieceLoader, armWhenReady } from '../../src/audio/musicLoader';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { ENDINGS_KEY, loadBook, loadSlot, saveBook, saveSlot, type KV, type SaveData, type Settings } from '../../src/core/save';
import { SECTOR_OF_CELL, isYard } from '../../src/core/sectors';
import { sessionBook } from '../../src/game/endingsSession';
import { Game, MUSIC_ARM_AFTER, type GameOptions } from '../../src/game/Game';
import type { UiRun } from '../../src/game/gameUi';
import type { InputFrame } from '../../src/game/input';
import { PeopleSystem } from '../../src/game/people';
import { RunnerSystem } from '../../src/game/runner';
import { DEATH_CAPTION, endingActions, retrySave, startSave, type DeathReload, type FlowAction, type FlowEvent } from '../../src/game/runFlow';
import type { SceneGate } from '../../src/game/cutscene';
import type { RunSystem, StepFrame } from '../../src/game/system';
import type { BoardView } from '../../src/people/board';
import { diedOn, isAlive } from '../../src/people/lives';
import { placeSpot, type Spot } from '../../src/people/places';
import { becomeRunner, grantForecast } from '../../src/people/runner';
import { CHART_BOARD } from '../../src/people/runnerPlaces';
import { hasFlag, setFlag } from '../../src/people/state';
import { type Beat, type Ending, type ExitEndingNo, type PropView, type SceneSite, type StoryCue, type StoryInput, type StoryRules } from '../../src/story/beat';
import { F, MISSION_IDS, memoryId, mission, type MissionId } from '../../src/story/ids';
import { suggestName } from '../../src/story/names';
import { newStory } from '../../src/story/state';
import type { EndingsBook, ReachedEnding } from '../../src/story/book';
import { endingTitle, type EndingNo } from '../../src/story/endings';
import { HUSK_HOLDS, OWN_HUSK, huskOf, type HuskOwner } from '../../src/people/husks';
import { burntFlag } from '../../src/people/breakables';
import { BURN_SECONDS } from '../../src/game/breaks';
import { TRUCK_HOME, YARD_EDGE, jamPose, seatOf, shutOutSpot, type TruckPose } from '../../src/core/truck';
import type { Interaction } from '../../src/game/interact';
import { BARRED, CLOSING_OUT, JAMMED } from '../../src/game/truck';
import { LOOK_RATE } from '../../src/game/player';
import { END_AFTER, SHOT_AFTER } from '../../src/game/lastBullet';
import { BELOW_LIGHT } from '../../src/game/below';
import { afterMovie } from '../../src/game/endingMovies';
import { CLIMB_UP, GO_DOWN_ROOTS, OIL_OUT, SHOOT_HEART, burrowBeat } from '../../src/story/beats/burrow';
import { CLIMB, CLIMB_DOWN, GRIP, KIT_CHALK, KIT_SLIP, REACH_FOR, climbBeat } from '../../src/story/beats/climb';
import { FOOT, ROUTE, TOP, kitWatch, lookAt, perchOf } from '../../src/story/climbRoute';
import { OIL_SECONDS, burrowStart, heartSpot, isBelow, mouthAt, upSpot } from '../../src/story/burrow';
import { GARDEN_SPOT, newDeep } from '../../src/story/deep';
import { climbSite } from '../../src/story/deepSites';
import { exitSites, standLayout } from '../../src/story/exitStand';
import { makeExitBeats, REFUSED } from '../../src/story/beats/exit';
import { readFor } from '../../src/story/scene';
import { heldLine, peopleCards, peopleRows } from '../../src/ui/peopleTab';
import { catchSite, movieSite } from '../../src/story/movies';
import { canvasClickLocks } from '../../src/game/pause';
import type { StoryParts } from '../../src/game/storyHost';
import { makeBoxBeats } from '../../src/story/beats/box';
import { gunBoxBeat } from '../../src/story/beats/gunBox';
import { BELOW_FLIGHT, MARA_OBJECTIVE, gunLineBeat } from '../../src/story/beats/gunLine';
import { boxPassword, boxSite } from '../../src/story/box';
import { TRAPPED_SECONDS, blockSpots, gateSpots } from '../../src/story/gunLine';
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
import { SIDE_UNIT, anchorOf, cellCenter, worldToCell } from '../../src/core/grid';
import { BASE_PROPS, BEDROLL_ANCHOR, toWorld } from '../../src/core/baseLayout';
import type { ExitProp } from '../../src/render/props';
import { skyAt } from '../../src/render/sky';
import { WallDust } from '../../src/render/maze';
import type { RunSummary } from '../../src/ui/menus';
import { endingCardView } from '../../src/ui/endingView';
import { Blackout as RealBlackout } from '../../src/ui/overlays';
import { hudDay } from '../../src/ui/hud';
import { HUSK_POOL } from '../../src/game/nightFlow';
import { HUSK_H } from '../../src/render/husk/pure/frame';
import { HERD_NAME } from '../../src/render/husk/herd';
import { huskMaterials } from '../../src/render/husk/materials';
import { huskShape } from '../../src/render/husk/shape';
import { disposeObjects, setChosenSource, skyView } from '../../src/render/scene';
import { BODY_IDS } from '../../src/people/bodies';
import { CAST, type NpcId } from '../../src/people/cast';
import { prepareBody, type CharacterKit, type Motion } from '../../src/render/characters';
import { GraphicsController } from '../../src/render/gfx/controller';
import { Finish } from '../../src/render/gfx/finish';
import { MainWarm } from '../../src/render/gfx/mainWarm';
import { ShadowWarm } from '../../src/render/gfx/shadowWarm';
import { DEPTH_WAIT_S, type PeopleView } from '../../src/render/people';
import { fakeRenderer } from '../render/fakeRenderer';
import { RIG_BONES, synthBody } from '../render/synthBody';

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
  /** The mission board's panel (ui/missionBoard): the view and heading it was last opened on, and its two buttons. */
  class MissionBoard {
    isOpen = false;
    view: { today: string | null; tonight: string | null; pinned: string | null; main: { id: string } | null; more: { id: string }[] } | null = null;
    heading = '';
    onPin: (id: string) => void = () => {};
    onClose: () => void = () => {};
    open(view: MissionBoard['view'], heading: string): void {
      Object.assign(this, { isOpen: true, view, heading });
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
    openBoard(view: BoardView, tp: TimePoint): void {
      this.board.open(boardLines(view, tp, this.run.world));
    }
    openMissionBoard(view: MissionBoard['view'], heading: string): void {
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
  return { Ui, Input, Control, Overlay, Names, Pad, freed, story, kits, sound, black };
});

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
        renderer, scene, camera, lights: { hemi: new THREE.HemisphereLight(), sun: new THREE.DirectionalLight() }, sunDir: new THREE.Vector3(),
        start, quality: { tier: 'low', scale: 1 }, applyGraphics: () => false, setQuality: () => false, resize() {}, followShadow() {}, setLantern() {}, fitFarToFog() {}, setFar() {},
        placeEye() {},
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

const SETTINGS: Settings = { sensitivity: 1, invertY: false, volume: 0, quality: 'low', guideTrail: true, musicOn: true, music: 0.5 };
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
  armMusic?: () => boolean; reload?: DeathReload; first?: boolean; book?: EndingsBook; hooks?: Partial<GameOptions['hooks']>;
} = {}) {
  const kv = over.kv ?? memoryKv();
  /** What the session heard: each end's summary, and the save each death handed it to reload. */
  const ended: RunSummary[] = [], deaths: SaveData[] = [];
  /** Each ending the run told the session of (onEnding answers `over.first`, true by default), and each death's ending. */
  const endings: { n: EndingNo; day: number }[] = [], deathEndings: (ReachedEnding | null)[] = [];
  /** The browser's endings book: ending 9 alone, unless the test brings its own (an ending not in it plays its movie first: stage 10). */
  const book: EndingsBook = over.book ?? { 9: { firstDay: 5, times: 1 } };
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
    uiRoot: {}, renderer, audio, seed: 5, slot: 3, kv, save: over.save ?? null, reload: over.reload ?? null, settings: SETTINGS, touch: false, graphics, characters: over.characters ?? new Promise(() => {}),
    music: over.music ?? { update() {}, stop() {} }, armMusic: over.armMusic ?? (() => true),
    hooks: {
      menuOpen: () => false, onPause() {}, onEnd: (e: RunSummary) => void ended.push(e),
      onDeath: (last: SaveData, _marks: unknown, ending: ReachedEnding | null) => {
        deaths.push(last);
        deathEndings.push(ending);
      },
      onEnding: (n: EndingNo, day: number) => {
        endings.push({ n, day });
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
    game, tick, writes, kv, ui: fakes.Ui.last, control: fakes.Control.last, input: fakes.Input.last, graphics, renderer, ended, deaths, endings, deathEndings,
    book, freed,
  };
}

const frames: FrameRequestCallback[] = [];
vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
vi.stubGlobal('cancelAnimationFrame', () => void frames.splice(0));
vi.stubGlobal('location', { search: '' });

afterEach(() => {
  frames.splice(0);
  fakes.freed.splice(0);
  fakes.story.make = null;
  fakes.black.make = null;
  fakes.Names.last = null;
  fakes.Pad.last = null;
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
const seen = (...ns: EndingNo[]): EndingsBook => Object.fromEntries(ns.map((n) => [n, { firstDay: 1, times: 1 }]));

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
  expect(imported).toContain('stepPlayer'); // the imports were read
  const methods = new Set([...source.matchAll(/^ {2}(?:private |protected |public )?(?:readonly )?(\w+)\(/gm)].map((m) => m[1]));
  expect(methods).toContain('update');
  expect(imported.filter((name) => methods.has(name))).toEqual([]);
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
    const own = g.systems.map((s) => vi.spyOn(s, 'dispose')); // the people, the duties, base life, the runner test, the cutscenes, the story, the glow, the breaks and the truck
    expect(own).toHaveLength(9);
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
    const r = rig({ book: seen(10) }), g = r.game;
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
      const r = rig({ book: seen(10) }), g = r.game;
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

describe('the endings (stage 1, Task 7)', () => {
  const asRun = (g: Game) => g as unknown as { flow(e: FlowEvent): void; act(a: FlowAction): void; endRun(n: ExitEndingNo, e: Ending): void; sceneGate(): SceneGate };
  const reload = (ending: ReachedEnding | null): DeathReload => ({ marks: [], saveWarned: false, deathRefused: false, ending });

  test("the journal's Endings tab gets the browser's book from the run's start", () => {
    const r = rig();
    expect(r.ui.journal.books).toEqual([r.book]);
  });

  for (const first of [true, false]) {
    test(`a catch is ending 10: the book hears it once, then the death hands on {n: 10, first: ${first}}`, () => {
      const r = rig({ first }), g = r.game;
      r.tick(0);
      r.tick();
      const day = hudDay(g.clock.timePoint());
      asRun(g).flow({ kind: 'caught', night: g.clock.day });
      expect(r.endings).toEqual([{ n: 10, day }]);
      expect(r.deathEndings).toEqual([{ n: 10, first }]);
      expect(r.deaths).toHaveLength(1);
      expect(r.ui.journal.books.at(-1)).toBe(r.book); // the Endings tab redrawn from the book
    });
  }

  test('a reload after the first time: the full card over the black, and the run held under it until its button', () => {
    const r = rig({ save: startSave(5), reload: reload({ n: 10, first: true }) }), g = r.game;
    expect(r.ui.blackout.caption).toBe('Ending 10 · Died in the Maze');
    expect(r.ui.endingCard.isOpen).toBe(true);
    expect(r.ui.endingCard.view).toEqual(endingCardView({ n: 10, first: true }));
    expect(r.control.host.hooks.menuOpen()).toBe(true); // RunControl pauses on it: no catch and no clock under the card
    expect(asRun(g).sceneGate().menuOpen).toBe(true);
    const locks = r.control.locks;
    r.ui.endingCard.close();
    expect(r.control.host.hooks.menuOpen()).toBe(false);
    expect(asRun(g).sceneGate().menuOpen).toBe(false);
    expect(r.control.locks).toBe(locks + 1); // its button gives the run the mouse back
  });

  test('a reload after a later time: the short card over the black (the title, one line, how play goes on), and the run held under it until its button (UI-11)', () => {
    const r = rig({ save: startSave(5), reload: reload({ n: 10, first: false }) });
    expect(r.ui.blackout.caption).toBe('Ending 10 · Died in the Maze');
    expect(r.ui.endingCard.isOpen).toBe(true);
    expect(r.ui.endingCard.view).toEqual({
      heading: 'Ending 10 · Died in the Maze', kind: 'Bad', reveal: 'Revealed: how Husks eat memories.', note: null, button: 'Go on from dawn',
    });
    expect(r.control.host.hooks.menuOpen()).toBe(true);
    const locks = r.control.locks;
    r.ui.endingCard.close();
    expect(r.control.host.hooks.menuOpen()).toBe(false);
    expect(r.control.locks).toBe(locks + 1); // its button gives the run the mouse back, as the full card's does
  });

  test('a reload with no ending keeps the old caption and shows no card', () => {
    const r = rig({ save: startSave(5), reload: reload(null) });
    expect(r.ui.endingCard.isOpen).toBe(false);
    expect(r.ui.blackout.caption).toBe('The maze took you.');
  });

  test('a win is exit ending 1: in the book, on the end screen with a retry, and the slot kept', () => {
    const r = rig({ book: seen(1) }), g = r.game;
    r.tick(0);
    r.tick();
    const day = hudDay(g.clock.timePoint());
    asRun(g).endRun(1, { out: ['rook'], stayed: [], lost: [] });
    expect(r.endings).toEqual([{ n: 1, day }]);
    expect(r.ended).toHaveLength(1);
    expect(r.ended[0]).toMatchObject({ won: true, endingNo: 1, retry: true, first: true });
    expect(loadSlot(r.kv, 3)).not.toBeNull(); // no clearSave: the retry goes on from it
    expect(r.deaths).toEqual([]);
  });

  test("the story's ending 17 (stage 3, Task 6): in the book as it is reached, a fade on its title, once, then an uncounted reload", () => {
    const r = rig({ book: seen(17) }), g = r.game;
    r.tick(0);
    r.tick();
    const day = hudDay(g.clock.timePoint());
    const caught = g.run.caught;
    const reach = (n: EndingNo): void => (g as unknown as { reachEnding(n: EndingNo): void }).reachEnding(n);
    const start = vi.spyOn(r.ui.blackout, 'start');
    reach(17);
    expect(r.ui.blackout.active).toBe(true);
    expect(r.ui.blackout.caption).toBe('Ending 17 · The Newcomer');
    expect([r.endings, r.deaths]).toEqual([[{ n: 17, day }], []]); // in the book at once (a quit under the fade cannot lose it); nothing else until the screen is black
    reach(17); // a second call during the fade does nothing
    expect(start).toHaveBeenCalledTimes(1);
    r.ui.blackout.finish();
    expect(r.endings).toEqual([{ n: 17, day }]);
    expect(r.deathEndings).toEqual([{ n: 17, first: true }]);
    expect(r.deaths).toEqual([(g as unknown as { latest: SaveData }).latest]);
    expect(g.run.caught).toBe(caught);
  });

  test('a final ending clears the slot and offers no retry; a later time is no first', () => {
    const r = rig({ first: false }), g = r.game;
    r.tick(0);
    r.tick();
    expect(loadSlot(r.kv, 3)).not.toBeNull();
    for (const a of endingActions(5, false)) asRun(g).act(a);
    expect(r.endings.map((e) => e.n)).toEqual([5]);
    expect(r.ended[0]).toMatchObject({ won: false, endingNo: 5, retry: false, first: false });
    expect(loadSlot(r.kv, 3)).toBeNull();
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

  test('the map knows what the runners know (UiRun.knowledge), with the same board between ticks until what it shows changes', () => {
    const r = rig(), g = r.game;
    r.tick(0);
    r.tick();
    const know = r.ui.run.knowledge!, at = () => g.clock.timePoint();
    expect(know(at())).toMatchObject({ stage: 0, memory: g.memory }); // no map before the test: own sight only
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
    becomeRunner(g.runner, 1, CONFIG.RUNNER_TEST.limit); // a pass on day 1: day 2 is the first run, with Mara
    r.tick(0);
    r.tick();
    expect(readDutyBoard(r)).not.toBe(RUNNER_BOARD); // the pass day itself has its duty
    g.clock.jumpTo({ day: 2, phase: 'day', t: 1 });
    r.tick(); // day 2's first frame
    expect(r.ui.runLine ?? r.ui.duty).toBe('Run: zone A with Mara · landmarks 0/1'); // what GameUi.updateHud shows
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
  const asRun = (g: Game) => g as unknown as { flow(e: FlowEvent): void; endRun(n: ExitEndingNo, e: Ending): void };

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

  // SL-10. Spec 8: "Your letter is the first letter of the name you typed. Before that day the box cannot be opened."
  test('a Phase 3 save with the trial passed has no name: it is asked for one on its first day in the base (P4-X17), and its box is not keyed before that (SL-10)', () => {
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
    expect(fakes.Names.last).toBeNull(); // not at dawn: by day
    expect(keyUse()).toBe(false); // at the box with no letter of your own: nothing to key
    g.clock.jumpTo({ day: 6, phase: 'day', t: 5 });
    r.tick();
    r.tick();
    const names = fakes.Names.last as { isOpen: boolean; suggestion: string | null; type(name: string): void } | null;
    expect(names?.isOpen).toBe(true);
    expect(names?.suggestion).toBe(suggestName(5));
    expect(keyUse()).toBe(false);
    names!.type('Sable');
    r.tick();
    expect(g.story.name).toBe('Sable');
    expect(hasFlag(g.people, F.named)).toBe(true);
    r.tick();
    r.tick();
    expect(keyUse()).toBe(true); // named: the box takes a password, S first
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
    // The trailer and the arrival are done (the scenes, then Rook's rules), and the player has been named.
    setFlag(g.people, mission('trailer'), 1);
    setFlag(g.people, mission('arrival'), 1);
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
    fakes.story.make = fakes.story.real;
    const c = rig({ save: start, kv: r.kv });
    const play = vi.spyOn(c.game.cutscene, 'play');
    for (let i = 0; i < 20; i++) c.tick();
    expect(play.mock.calls.map(([call]) => call.id)).not.toContain('found');
    expect(c.game.cutscene.filming()).toBe(false);
  });

  test("Found, once seen, is in the start save though Rook's first talk was left by Esc: a death on day 1 reloads into play, not into the scene", () => {
    const r = rig(), g = r.game;
    r.tick(0);
    expect(hasFlag(loadSlot(r.kv, 3)!.people, mission('trailer'))).toBe(false);
    // Found has played to its end (the opening beat marks it), and Rook's talk was left with nothing told: no arrival.
    setFlag(g.people, mission('trailer'), 1);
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
    fakes.story.make = fakes.story.real;
    const c = rig({ save: start, kv: r.kv });
    const play = vi.spyOn(c.game.cutscene, 'play');
    for (let i = 0; i < 20; i++) c.tick();
    expect(play.mock.calls.map(([call]) => call.id)).not.toContain('found');
    expect(c.game.cutscene.filming()).toBe(false);
    expect(hasFlag(c.game.people, mission('arrival'))).toBe(false);
  });

  test("the end ends the run won and keeps the slot as it was (an exit ending's retry): no dusk save is written (stage 6)", () => {
    const r = rig({ book: seen(1) }), g = r.game;
    r.tick(0);
    g.clock.jumpTo({ day: 41, phase: 'day', t: 200 });
    r.tick();
    const slot = loadSlot(r.kv, 3);
    expect(slot).not.toBeNull();
    expect(slot!.resume).toBeUndefined();
    asRun(g).endRun(1, { out: ['rook'], stayed: [], lost: [] });
    expect(g.run.status).toBe('won');
    expect(loadSlot(r.kv, 3)).toEqual(slot); // ending 1 is an exit ending: no clearSave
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

  test('the name entry frees the mouse and lets go of every key as it opens and closes, and its name reaches the beats', () => {
    let named: string | null = null;
    const asker: Beat = {
      id: 'asker',
      step(c, inputs, out) {
        if (c.tp.t > 0 && !c.people.story.flags['probe.asked']) {
          setFlag(c.people, 'probe.asked', 1);
          out.push({ kind: 'nameEntry', suggestion: 'Ash' });
        }
        for (const i of inputs) if (i.kind === 'named') named = i.name;
      },
    };
    fakes.story.make = () => [asker];
    const r = rig(), g = r.game;
    const release = vi.spyOn(r.input, 'releaseAll'), free = vi.spyOn(r.control, 'freeLock'), lock = vi.spyOn(r.control, 'requestLock');
    r.tick(0);
    r.tick();
    const names = fakes.Names.last!;
    expect(names.isOpen).toBe(true);
    expect(names.suggestion).toBe('Ash');
    expect(release).toHaveBeenCalledOnce();
    expect(free).toHaveBeenCalled();
    expect(g.systems.some((s) => s.holding?.() ?? false)).toBe(true); // time stands still while it is open
    names.type('Sable');
    expect(release).toHaveBeenCalledTimes(2);
    expect(lock).toHaveBeenCalledOnce();
    r.tick();
    expect(named).toBe('Sable');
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
  const asRun = (g: Game) => g as unknown as { flow(e: FlowEvent): void; endRun(n: ExitEndingNo, e: Ending): void; exitProp: ExitProp };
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
    expect(r.ended).toEqual([]);
  });

  test("from a right code at the live panel to the run's end, no Husk catches the player: the won run is never lost to a reload", () => {
    /** The final run's night at the live panel, its rules held. */
    const atPanel = () => {
      const s = ruler();
      const r = rig({ book: seen(10) }), g = r.game;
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

  test("the roll call: the story's end carries its ending to the session's end screen (P4-PF8)", () => {
    const r = rig({ book: seen(2) }), g = r.game;
    r.tick(0);
    const ending: Ending = { out: ['rook', 'mara'], stayed: ['pell'], lost: ['kit'] };
    asRun(g).endRun(2, ending);
    expect(r.ended).toHaveLength(1);
    expect(r.ended[0]).toMatchObject({ won: true, ending, endingNo: 2 });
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

  /** The synthetic people's kit (tests/render/scene's): every body rigged with a face, and a clip for every motion. */
  function peopleKit(): CharacterKit {
    const motions: Motion[] = ['idle', 'walk', 'jog', 'crouchWalk', 'talk', 'chop', 'dig', 'carry', 'sit', 'lie', 'hurt', 'pickUp'];
    const clip = (name: string) => new THREE.AnimationClip(name, 1, [
      new THREE.NumberKeyframeTrack('Hips.rotation[y]', [0, 1], [0, 1]),
      ...RIG_BONES.map((b) => new THREE.VectorKeyframeTrack(`${b}.scale`, [0, 1], [1, 1, 1, 1.1, 1.1, 1.1])),
    ]);
    return {
      bodies: new Map(BODY_IDS.map((id) => [id, prepareBody(synthBody(['Skin', 'Shirt', 'Pants', 'Face'], { rig: true }))])),
      clips: new Map(motions.map((m) => [m, clip(m)])),
    };
  }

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

  test("the run's end stops the director, and no frame reaches it after; a death's reload (dispose) stops it too", () => {
    const d = director(), r = rig({ music: d, book: seen(2) }), g = r.game;
    r.tick(0);
    r.tick();
    expect(d.stops).toBe(0);
    (g as unknown as { endRun(n: ExitEndingNo, e: Ending): void }).endRun(2, { out: [], stayed: [], lost: [] }); // won: the end screen
    expect(r.ended).toHaveLength(1);
    expect(d.stops).toBe(1);
    const heard = d.frames.length;
    r.tick();
    expect(d.frames).toHaveLength(heard);
    // A run put away mid-play (a death's reload, a quit, a load from the title) stops it as it frees its sounds.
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

describe('the mission board (stage 2, Task 9; Review Focus 5)', () => {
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

  test('a pin chosen on it (or in the Missions tab) goes to the story block, and is in the next dawn\'s save', () => {
    const r = rig(), g = r.game, board = r.ui.missionBoard;
    for (const id of MISSION_IDS.slice(0, MISSION_IDS.indexOf('whisper') + 1)) setFlag(g.people, mission(id), 1);
    g.clock.jumpTo({ day: 3, phase: 'day', t: 30 }); // ready (the morning after the whisper) and code both open
    r.tick(0);
    r.tick();
    readDutyBoard(r);
    expect([board.view?.main?.id, board.view?.more.map((c) => c.id), board.view?.pinned]).toEqual(['ready', ['code'], 'ready']);
    board.onPin('code');
    expect(g.story.pin).toBe('code');
    board.clickClose();
    // The Missions tab's Pin goes the same way.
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

  test("a new game's night 3 has 18 Husks: yours and the people who have come", () => {
    const r = rig(), g = r.game;
    r.tick(0);
    g.clock.jumpTo(night(3, CONFIG.NIGHTS.riseAt + 1));
    r.tick();
    expect(g.night.husks.map((h) => h.id)).toEqual([...Array.from({ length: 17 }, (_, i) => i), 19]);
  });

  /** A run whose next night step is a catch by `catcher`, the player sprinting or not then. */
  const caughtBy = (catcher: number, noisy: boolean) => {
    const r = rig({ book: seen(10, 11) }), g = r.game;
    r.tick(0);
    r.tick();
    vi.spyOn(g.night, 'step').mockImplementationOnce(() => {
      g.night.catcher = catcher;
      g.player.noisy = noisy;
      return 'caught';
    });
    const caught = g.run.caught, day = hudDay(g.clock.timePoint());
    r.tick();
    return { r, g, caught, day };
  };

  test('your own Husk, let come at a walk, is ending 11: its title on the black, the book once, no catch counted (Review Focus 4)', () => {
    const { r, g, caught, day } = caughtBy(OWN_HUSK, false);
    expect(r.ui.blackout.active).toBe(true);
    expect(r.ui.blackout.caption).toBe(endingTitle(11));
    r.ui.blackout.finish();
    expect(r.endings).toEqual([{ n: 11, day }]);
    expect(g.run.caught).toBe(caught);
  });

  for (const [what, catcher, noisy] of [['your own Husk at a sprint', OWN_HUSK, true], ["Sol's Husk", 13, false]] as const) {
    test(`${what} is still ending 10: the death's caption, and one catch counted`, () => {
      const { r, g, caught, day } = caughtBy(catcher, noisy);
      expect(r.ui.blackout.caption).toBe(DEATH_CAPTION);
      r.ui.blackout.finish();
      expect(r.endings).toEqual([{ n: 10, day }]);
      expect(g.run.caught).toBe(caught + 1);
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

  /**
   * The exit's own beats in a run, brought to the stand: the night is tonight's, dusk finds you in the base, the door
   * opens, and the ending's scene hands you the gun. The scenes are not filmed: the test ends each by hand, as the
   * cutscene player does when one is over.
   */
  const standRig = (over: Parameters<typeof rig>[0] = {}, day = 1) => {
    fakes.story.make = () => makeExitBeats();
    const r = rig(over), g = r.game;
    filmed(r); // the lines said at the stand go up on the scene overlay's strip, which is DOM
    for (const id of ['code', 'exit', 'box', 'council'] as const) setFlag(g.people, mission(id), 1);
    g.story.final = { day, live: false, column: [], taken: [] };
    r.tick(0);
    vi.spyOn(g.cutscene, 'play').mockImplementation(() => {});
    g.clock.jumpTo({ day, phase: 'dusk', t: 1 });
    r.tick();
    expect(g.story.final.live).toBe(true);
    g.cutscene.onDone!('finalStart', false, []);
    r.tick();
    g.storySystem.panel('win');
    r.tick();
    g.cutscene.onDone!('ending', false, []);
    r.tick();
    r.tick();
    expect(g.storySystem.rules().armed).toBe(true);
    const column = g.story.final.column;
    const layout = standLayout(g.world.exit, g.seed, [OWN_HUSK, ...column.map((id) => huskOf(id))].sort((a, b) => a - b), column);
    /** One shot from the stand at Husk `id`, chest high, and the step that hears it. */
    const shoot = (id: number): void => {
      const h = layout.husks.find((q) => q.id === id)!;
      const dx = h.x - g.player.x, dz = h.z - g.player.z;
      Object.assign(g.player, { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(1.2 - CONFIG.PLAYER.eye, Math.hypot(dx, dz)) });
      r.input.next = { fire: true };
      r.tick();
      r.tick();
    };
    return { r, g, layout, shoot };
  };

  test("a Husk hit at the exit's stand reaches the session's book in that step, and its person's People card then shows what it held (SP-3)", () => {
    const kv = memoryKv();
    const session = sessionBook(kv);
    const { r, g, layout, shoot } = standRig({ kv, hooks: { book: () => session.get(), onFreed: (who) => session.freed(who) } });
    expect(g.night.standingCount).toBe(layout.husks.length);
    expect(session.get().freed).toBeUndefined();
    interface El { className: string; textContent: string; kids: El[] }
    const doc = {
      createElement: () => {
        const e: El = { className: '', textContent: '', kids: [] };
        return Object.assign(e, { setAttribute: () => {}, appendChild: (c: El) => (e.kids.push(c), c), append: (...cs: El[]) => void e.kids.push(...cs) });
      },
    } as unknown as Document;
    /** The held lines on the People tab's cards, drawn from the book the journal was last handed. */
    const held = (): string[] => {
      const book = r.ui.journal.books.at(-1) as EndingsBook;
      const cards = peopleCards(doc, peopleRows(g.people, 1), book.freed) as unknown as El[];
      return cards.flatMap((c) => c.kids.filter((k) => k.className.includes('journal-person-held')).map((k) => k.textContent));
    };
    for (const id of ['cass', 'rook'] as const) setFlag(g.people, `met.${id}`, 1);
    expect(held()).toEqual([]); // never before a Husk is shot

    shoot(huskOf('cass'));
    expect(g.night.standingCount).toBe(layout.husks.length - 1);
    expect(session.get().freed).toEqual(['cass']);
    expect(loadBook(kv).freed).toEqual(['cass']); // written through: a quit mid-stand keeps it
    expect(r.ui.journal.books.at(-1)).toBe(session.get());
    expect(held()).toEqual([heldLine('cass')]); // hers, and nobody else's

    shoot(OWN_HUSK);
    expect(session.get().freed).toEqual(['you', 'cass']);
    expect(held()).toEqual([heldLine('cass'), heldLine('you')]);
    // A New Game on the same browser: the book is the session's, so the cards still have them.
    expect(sessionBook(kv).get().freed).toEqual(['you', 'cass']);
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

  test("no glow starts while the exit's stand is up; on the same night with no stand it shows as ever (RN-6)", () => {
    // That night with no stand: the glow at full level, its line for the HUD, and its drone heard.
    const free = listen();
    fakes.story.make = () => [];
    const plain = rig({ audio: free.audio });
    expect(plain.game.seed).toBe(GLOW_SEED);
    plain.tick(0);
    plain.game.clock.jumpTo(inGlow);
    plain.tick();
    plain.tick();
    expect(glowOf(plain)?.level).toBe(1);
    expect(free.drone.at(-1)).toEqual([1, false]);

    // The same night at the stand, the twenty standing: no glow and no line of it, and its drone hushed, while one stands.
    const held = listen();
    const { r, g, layout, shoot } = standRig({ audio: held.audio }, glowDay);
    g.clock.jumpTo(inGlow);
    const from = held.drone.length;
    for (let i = 0; i < 30; i++) {
      r.tick();
      expect(glowOf(r)).toBeNull();
    }
    expect(g.night.standingCount).toBe(layout.husks.length);
    expect(held.drone.length).toBeGreaterThan(from);
    expect(held.drone.slice(from).every(([level, hushed]) => level === 0 || hushed)).toBe(true);
    expect(held.drone.at(-1)).toEqual([1, true]);
    shoot(huskOf('cass'));
    expect(g.night.standingCount).toBe(layout.husks.length - 1);
    expect(glowOf(r)).toBeNull();
    expect(held.drone.at(-1)).toEqual([1, true]);
  });

  // The stand's last lines and the wait before the ending are the stand too: with every Husk down nothing stands, and
  // a glow that came on then said "The roots are glowing." over the last line, seconds before the ending.
  test("no glow starts between the last Husk going down and the ending, nor after it (RN-6)", () => {
    const held = listen();
    const { r, g, layout, shoot } = standRig({ audio: held.audio, book: seen(1, 2) }, glowDay);
    g.clock.jumpTo(inGlow);
    r.tick();
    for (const h of layout.husks) shoot(h.id);
    expect(g.night.standingCount).toBe(0);
    expect(r.ended).toHaveLength(0);
    // The seconds until the ending, a tenth at a time: no line of the glow, and its drone hushed, in every one.
    let frames = 0;
    const from = held.drone.length;
    for (; r.ended.length === 0 && frames < 200; frames++) {
      r.tick(100);
      expect(glowOf(r), `frame ${frames}`).toBeNull();
    }
    expect(r.ended).toHaveLength(1);
    expect(frames).toBeGreaterThan(30); // seconds of it, with nobody standing
    expect(glowLevel(GLOW_SEED, g.clock.timePoint())).toBe(1); // and the night's glow was at its full level all the while
    for (let i = 0; i < 10; i++) {
      r.tick(100);
      expect(glowOf(r)).toBeNull();
    }
    expect(held.drone.length).toBeGreaterThan(from);
    expect(held.drone.slice(from).every(([level, hushed]) => level === 0 || hushed)).toBe(true);
  });

  // GM-6, the rest of it: the rise was held only while a figure stood. With the door opened before the rise and the last
  // stood Husk shot down, the night rose in the seconds the stand's last lines and the wait before the ending take, and
  // a fresh Husk could reach you there: a won exit turned into a catch. No night rises from the stand's start on.
  test("the door opened before the rise and every stood Husk brought down: the rise comes and no Husk spawns, and the ending is the exit's, not a catch (GM-6)", () => {
    const { r, g, layout, shoot } = standRig({ book: seen(1, 2) });
    expect(g.clock.timePoint().phase).toBe('dusk'); // the door opened at dusk: the night and its rise are still to come
    for (const h of layout.husks) shoot(h.id);
    expect([g.night.standingCount, g.night.husks.length, r.ended.length]).toEqual([0, 0, 0]);
    // The night comes, and its rise half a second on, while the last lines are read.
    g.clock.jumpTo(night(1, CONFIG.NIGHTS.riseAt - 0.5));
    let frames = 0;
    for (; r.ended.length === 0 && frames < 200; frames++) {
      r.tick(100);
      expect(g.night.husks, `frame ${frames}`).toHaveLength(0);
    }
    expect(frames).toBeGreaterThan(30); // seconds of it
    expect(g.clock.timePoint()).toMatchObject({ day: 1, phase: 'night' });
    expect(g.clock.timePoint().t).toBeGreaterThan(CONFIG.NIGHTS.riseAt + 2);
    expect(g.night.takeRisen()).toEqual([]);
    expect(r.ended).toHaveLength(1);
    expect(r.ended[0]).toMatchObject({ won: true, endingNo: 1 });
    expect([r.deaths, r.deathEndings]).toEqual([[], []]);
  });

  test("the same with one Husk left standing and the stand ended by Walk out: no Husk spawns then either, and the ending is the exit's (GM-6)", () => {
    const { r, g, layout, shoot } = standRig({ book: seen(1, 2) });
    const left = layout.husks.find((h) => h.id !== OWN_HUSK)!;
    for (const h of layout.husks) if (h.id !== left.id) shoot(h.id);
    expect([g.night.standingCount, g.night.husks.length, r.ended.length]).toEqual([1, 0, 0]);
    g.clock.jumpTo(night(1, CONFIG.NIGHTS.riseAt - 0.5));
    r.tick();
    expect(r.ui.use).toMatchObject({ kind: 'story', use: 'walkOut' });
    r.input.next = { interact: true };
    let frames = 0;
    for (; r.ended.length === 0 && frames < 200; frames++) {
      r.tick(100);
      expect(g.night.husks, `frame ${frames}`).toHaveLength(0);
    }
    expect(g.clock.timePoint().t).toBeGreaterThan(CONFIG.NIGHTS.riseAt + 2);
    expect(g.night.standingCount).toBe(1);
    expect(r.ended).toHaveLength(1);
    expect(r.ended[0]).toMatchObject({ won: true, endingNo: 2 });
    expect([r.deaths, r.deathEndings]).toEqual([[], []]);
  });

  // NF-3 at the stand, both halves together: the cut that ends a person takes the line being said off the strip (Game's
  // `cut`), and the exit's beat counts that line as over, so what waited behind it is said then and stands.
  test("Mara refuses at the stand and is shot while her words are up: the strip is empty at once, the next Husk down says its line then and not after her words' time, and a line that waited behind another is said at the next cut (NF-3)", () => {
    const { r, g, layout } = standRig();
    const b = r.ui.blackout;
    // The strip is the scene overlay's (DOM): what Game hands it, kept.
    type Line = { who: string | null; text: string } | null;
    const own = g as unknown as { showScene(f: { live: Line }): void; hideScene(): void };
    let live: Line = null;
    vi.spyOn(own, 'showScene').mockImplementation((f) => void (live = f.live));
    vi.spyOn(own, 'hideScene').mockImplementation(() => void (live = null));
    const person = (id: NpcId) => layout.people.find((p) => p.id === id)!;
    const husk = (id: NpcId) => layout.husks.find((h) => h.id === huskOf(id))!;
    /** One shot from the stand at `at`, chest high, and two frames of a tenth of a second: the step that hears it, and the next drawn. */
    const fire = (at: { x: number; z: number }): void => {
      const dx = at.x - g.player.x, dz = at.z - g.player.z;
      Object.assign(g.player, { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(1.2 - CONFIG.PLAYER.eye, Math.hypot(dx, dz)) });
      r.input.next = { fire: true };
      r.tick(100);
      r.tick(100);
    };
    const targets = () => (r.ui.storyView as { hud: { gun: { targets: ShotTarget[] } } }).hud.gun.targets.filter((t) => t.kind === 'person').map((t) => t.id);

    // She is asked, and refuses: her words are up, with a second and a half of their reading time still to run.
    expect(r.ui.use).toMatchObject({ kind: 'story', use: 'lowerGun' });
    r.input.next = { interact: true };
    r.tick(100);
    r.tick(100);
    expect(live).toEqual({ who: 'Mara', text: REFUSED });
    expect(readFor(REFUSED)).toBeGreaterThan(1.5);

    // Shot while they are up: the cut, and the strip is empty in the next frame drawn. It stays so as the black lifts.
    expect(targets()).toContain('mara');
    fire(person('mara'));
    expect([b.active, targets().includes('mara')]).toEqual([true, false]);
    expect(live).toBeNull();
    b.finish();
    r.tick(100);
    expect(live).toBeNull();

    // Half a second after her words went up, a Husk goes down: its line is said then, not once her time has run.
    fire(husk('ivo'));
    expect(live).toEqual({ who: 'Ivo', text: HUSK_HOLDS.ivo });
    // The next one's waits behind it. Somebody else is shot: Ivo's goes with the cut, and the one waiting is up, and stays.
    fire(husk('cass'));
    expect(live).toEqual({ who: 'Ivo', text: HUSK_HOLDS.ivo });
    fire(person('rook'));
    expect([b.active, targets().includes('rook')]).toEqual([true, false]);
    expect(live).toEqual({ who: 'Cass', text: HUSK_HOLDS.cass });
    b.finish();
    r.tick(100);
    expect(live).toEqual({ who: 'Cass', text: HUSK_HOLDS.cass });
  });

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

  test("an exit ending's retry: the slot keeps the exit day's dawn save, written once and never again (Review Focus 3)", () => {
    const kv = memoryKv();
    const dawn: SaveData = { ...startSave(5), cycle: 42, story: { ...newStory(), final: { day: 42, live: false, column: ['rook'], taken: [] } } };
    expect(saveSlot(kv, 3, dawn, [])).toBe(true);
    const r = rig({ save: loadSlot(kv, 3)!, kv });
    const written = r.writes();
    r.tick(0);
    r.tick();
    (r.game as unknown as { flow(e: FlowEvent): void }).flow({ kind: 'win', n: 2, ending: { out: [], stayed: ['rook'], lost: [] } });
    const slot = loadSlot(kv, 3);
    expect(slot?.cycle).toBe(42);
    expect(slot?.resume).toBeUndefined();
    expect(r.ended).toHaveLength(1);
    expect(r.ended[0]).toMatchObject({ won: true, endingNo: 2, retry: true });
    expect(r.writes()).toBe(written);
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

  test("her death is a catch (Review Focus 4): the death's caption on the black, then ending 10 in the book, one catch counted and the dawn's reload", () => {
    const r = rig({ book: seen(10) }), g = r.game;
    r.tick(0);
    r.tick();
    const caught = g.run.caught, day = hudDay(g.clock.timePoint());
    g.truck.host.die();
    expect(r.ui.blackout.active).toBe(true);
    expect(r.ui.blackout.caption).toBe(DEATH_CAPTION);
    r.ui.blackout.finish();
    expect(r.endings).toEqual([{ n: 10, day }]);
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

  test("the gate trap in the run (spec 11.2; Review Focus 4): she wedges in a gate with you outside, no gate lets you back in, nothing frees her, night kills you (ending 10), and the reload from the dawn before has her in her bay and every gate open", () => {
    const { r, g, sit, forward } = driver(rig({ book: seen(10) }));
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
    const caught = g.run.caught, day = hudDay(g.clock.timePoint());
    r.tick();
    expect(r.ui.blackout.active).toBe(true);
    expect(r.ui.blackout.caption).toBe(DEATH_CAPTION);
    r.ui.blackout.finish();
    expect(r.endings).toEqual([{ n: 10, day }]);
    expect(g.run.caught).toBe(caught + 1);
    // The way out is the reload: the dawn's save holds nothing of the jam or the bar.
    expect(r.deaths).toEqual([dawn]);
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

  test("the story's parts hold the keypad and the last bullet; dispose frees the pad once it was built, and builds none to free", () => {
    const first = rig().game;
    expect(partsOf(first).keypad?.isOpen).toBe(false);
    expect(typeof partsOf(first).lastBullet).toBe('function');
    first.dispose();
    expect(fakes.Pad.last).toBeNull(); // never opened: never built
    const { g, pad } = padRig();
    expect(partsOf(g).keypad?.isOpen).toBe(true);
    g.dispose();
    expect(pad.disposed).toBe(1);
  });

  /**
   * A run whose one beat sends the cues a test pushes, with an audio that listens and a music that counts. `book` is the
   * endings book (ending 9 alone by default), and `first` what the session answers when an ending is recorded.
   */
  const blackRig = (book?: EndingsBook, first?: boolean) => {
    const cues: StoryCue[] = [];
    fakes.story.make = () => [{ id: 'cues', step: (_c, _i, out) => void out.push(...cues.splice(0)) } satisfies Beat];
    const { heard, audio } = listening(), music = counting();
    const r = rig({ audio, music, book, first });
    r.tick(0);
    r.tick();
    return { r, g: r.game, cues, heard, music };
  };

  test('ending 6 is never shown (Review Focus 4), and with it already in the book it has no movie (stage 10): black from the first frame with no caption, every sound stopped for good, one shot, then the end screen over a black that never lifts', () => {
    const { r, g, cues, heard, music } = blackRig(seen(6), false);
    const b = r.ui.blackout;
    const play = vi.spyOn(g.cutscene, 'play');
    const start = vi.spyOn(b, 'start'), endTalk = vi.spyOn(g.peopleSystem, 'endTalk'), closeOverlays = vi.spyOn(r.ui, 'closeOverlays');
    const toasts = [...r.ui.toasts], day = hudDay(g.clock.timePoint());
    expect(loadSlot(r.kv, 3)).not.toBeNull();
    expect([fakes.sound.updates, music.updates].every((n) => n > 0)).toBe(true); // the run sounds, until now
    const sounded = [fakes.sound.updates, music.updates];
    cues.push({ kind: 'lastBullet' });
    r.tick();
    // The black, before anything is heard: a cut that stays, with no caption, the talk ended and the overlays shut.
    expect(b.active).toBe(true);
    expect(b.caption).toBeNull();
    expect(b.seconds).toBe(SHOT_AFTER);
    expect(b.opts).toEqual({ cut: true, stay: true, then: { after: END_AFTER, work: expect.any(Function) } });
    expect([SHOT_AFTER, END_AFTER]).toEqual([1.5, 2.5]);
    expect(endTalk).toHaveBeenCalledOnce();
    expect(closeOverlays).toHaveBeenCalledOnce();
    expect([fakes.sound.stops, music.stops]).toEqual([1, 1]);
    expect(heard).toEqual([]);
    expect(r.ui.toasts).toEqual(toasts);
    // From that first frame on nothing is told to sound again: the music's director would start afresh on a frame.
    for (let i = 0; i < 20; i++) r.tick(100);
    expect([fakes.sound.updates, music.updates]).toEqual(sounded);
    expect(r.ui.use).toBeNull();
    // A second cue while it is up starts nothing more, and stops nothing twice.
    partsOf(g).lastBullet!();
    expect(start).toHaveBeenCalledTimes(1);
    expect([fakes.sound.stops, music.stops]).toEqual([1, 1]);
    expect([r.ended, r.endings, heard]).toEqual([[], [{ n: 6, day }], []]); // in the book from the first frame, once
    b.finish(); // the 1.5 s of silence, then the 2.5 s after the shot
    expect(heard).toEqual(['shot']); // the one gunshot, and nothing else
    expect(r.endings).toEqual([{ n: 6, day }]);
    expect(r.ended).toHaveLength(1);
    expect(r.ended[0]).toMatchObject({ won: false, endingNo: 6, retry: false, first: false });
    expect(loadSlot(r.kv, 3)).toBeNull(); // a final ending: the slot is cleared
    expect(r.deaths).toEqual([]); // and nothing reloads
    expect(b.active).toBe(true); // the black never lifts under the end screen
    expect(b.caption).toBeNull();
    expect(r.ui.toasts).toEqual(toasts);
    for (let i = 0; i < 5; i++) r.tick(100);
    expect(heard).toEqual(['shot']);
    expect(music.updates).toBe(sounded[1]);
    // No movie the second time: nothing was asked of the scenes, the black was never handed over, and none plays.
    expect(play).not.toHaveBeenCalled();
    expect(b.clears).toBe(0);
    expect(g.cutscene.filming()).toBe(false);
    expect(g.storySystem.movies.pending).toBeNull();
  });

  test('a fade already up wins (a catch): the last bullet starts nothing, stops no sound and ends nothing', () => {
    const { r, g, heard, music } = blackRig(seen(10));
    (g as unknown as { onCaught(): void }).onCaught();
    expect(r.ui.blackout.caption).toBe(DEATH_CAPTION);
    const start = vi.spyOn(r.ui.blackout, 'start');
    partsOf(g).lastBullet!();
    expect(start).not.toHaveBeenCalled();
    expect([fakes.sound.stops, music.stops]).toEqual([0, 0]);
    const frames = music.updates;
    r.tick();
    expect(music.updates).toBe(frames + 1); // the run still sounds under the catch's fade
    r.ui.blackout.finish();
    expect(heard).toEqual([]);
    expect(r.endings.map((e) => e.n)).toEqual([10]); // the catch's own ending, and its reload
    expect(r.deaths).toHaveLength(1);
    expect(r.ended).toEqual([]);
  });

  test('the line end to end, on a first play: the right password hands you the gun and leaves the box open and empty; Ivo shot with no way out is 3 s of nothing, then the black, one shot, and only then (stage 10) its movie, with no frame of the world between the two blacks, and ending 6', () => {
    fakes.story.make = () => [gunLineBeat(), gunBoxBeat(), ...makeBoxBeats()];
    const { heard, audio } = listening(), music = counting();
    const r = rig({ audio, music }), g = r.game, b = r.ui.blackout;
    setFlag(g.people, F.boxSet, 1); // the five set the box; nothing else is done, and the book holds no ending 5 or 6
    g.story.name = 'Sam'; // and a set box has your letter: unnamed, it is not keyed (SL-10)
    r.tick(0);
    g.clock.jumpTo({ day: 3, phase: 'day', t: 100 });
    r.tick();
    // The scene's overlay (DOM) aside, its props go through as the game sends them: the box's lid among them.
    const screen = filmed(r);
    const lidUp = (): boolean => g.view.scene.getObjectByName('story-box-lid')?.rotation.x === -BOX_LID_OPEN;
    expect(g.view.scene.getObjectByName('story-box-lid')?.rotation.x).toBe(0); // shut, and drawn

    // At the box, by day: the keypad is the use, and the right password is keyed.
    Object.assign(g.player, boxSite().spot);
    r.tick();
    expect(r.ui.use).toMatchObject({ kind: 'story', use: 'keyBox' });
    r.input.next = { interact: true };
    r.tick();
    const pad = fakes.Pad.last!;
    expect(pad.isOpen).toBe(true);
    pad.key(boxPassword(g.story.name));
    r.tick();
    expect(g.cutscene.playingId).toBe('gunTaken');
    expect(r.ui.toasts).toEqual([]);

    // The scene, watched to its end: once the lid is up it never comes down again, on any frame, to the run's end.
    let lifted = 0, frame = 0;
    const draws = (pause: string | null, n: number, until: () => boolean = () => false): void => {
      r.control.pause = pause;
      for (let i = 0; i < n && !until(); i++, frame++) {
        r.tick(100);
        if (lifted > 0) expect(lidUp(), `frame ${frame}`).toBe(true);
        else if (lidUp()) lifted = frame;
      }
    };
    draws('scene', 400, () => !g.cutscene.filming());
    expect(g.cutscene.filming()).toBe(false);
    expect(lifted).toBeGreaterThan(0); // the scene lifts it, at its chains
    expect(heard).toEqual(['chains']);

    // The block: armed and still, turned to the yard, Ivo in your way; the box behind you stays open, and empty.
    draws(null, 3);
    expect(g.storySystem.props().filter((p) => p.id === 'box').map((p) => p.state)).toEqual(['open']);
    expect(g.storySystem.rules()).toMatchObject({ armed: true, pace: 0, holdNight: true, sleep: false });
    const { you, blocker } = blockSpots();
    expect([g.player.x, g.player.z]).toEqual([you.x, you.z]);
    expect((r.ui.storyView as { hud: { gun: { bullets: number; targets: ShotTarget[] } } }).hud.gun).toEqual({
      bullets: 20, targets: [{ kind: 'person', id: 'ivo', x: blocker.x, z: blocker.z }],
    });
    expect(r.ui.use).toMatchObject({ kind: 'story', use: 'putDown' }); // the one use: the gun put down

    // Ivo shot: a cut to black with no caption, and he is gone when it lifts. The way out is not known.
    const written = r.writes();
    r.input.next = { fire: true };
    draws(null, 1);
    expect(heard).toEqual(['chains', 'shot']);
    expect(b.active).toBe(true);
    expect([b.caption, b.opts]).toEqual([null, {}]);
    b.finish();
    expect(b.active).toBe(false);

    // A2: with no way on that is not the end of it. Mara is in your way where he stood, with the same one use; and he is
    // nowhere. She is shot as he was: the same cut, with no caption.
    draws(null, 2);
    const shown = (id: string) => g.peopleSystem.poses.find((q) => q.id === id);
    expect(shown('mara')).toMatchObject({ x: blocker.x, z: blocker.z, onStage: true });
    expect(shown('ivo')?.onStage).toBe(false);
    expect((r.ui.storyView as { hud: { objective: string; gun: { bullets: number; targets: ShotTarget[] } } }).hud).toMatchObject({
      objective: MARA_OBJECTIVE, gun: { bullets: 19, targets: [{ kind: 'person', id: 'mara', x: blocker.x, z: blocker.z }] },
    });
    expect(g.storySystem.rules()).toMatchObject({ armed: true, pace: 0, holdNight: true, sleep: false });
    expect(r.ui.use).toMatchObject({ kind: 'story', use: 'putDown' });
    g.player.pitch = 0; // the look brought down again after the first shot's kick
    r.input.next = { fire: true };
    draws(null, 1);
    expect(heard).toEqual(['chains', 'shot', 'shot']);
    expect(b.active).toBe(true);
    expect([b.caption, b.opts]).toEqual([null, {}]);
    b.finish();
    expect(b.active).toBe(false);
    draws(null, 1);
    expect([shown('mara')?.onStage, shown('ivo')?.onStage]).toEqual([false, false]);

    // No way on: nothing is said, shown or offered, for TRAPPED_SECONDS. Then the black, and nothing was chosen.
    let quiet = 0;
    for (; quiet < 60 && !b.active; quiet++) {
      draws(null, 1);
      if (b.active) break;
      expect(r.ui.use, `frame ${frame}`).toBeNull();
      const hud = (r.ui.storyView as { hud: { objective: string | null; items: string | null; gun?: unknown } }).hud;
      expect([hud.objective, hud.items, hud.gun ?? null], `frame ${frame}`).toEqual([null, null, null]);
      expect(r.ui.gun.view).toBeNull();
    }
    expect(quiet * 0.1).toBeGreaterThan(TRAPPED_SECONDS - 0.25);
    expect(quiet * 0.1).toBeLessThan(TRAPPED_SECONDS + 0.25);
    expect(b.active).toBe(true);
    expect([b.caption, b.seconds, b.opts]).toEqual([null, SHOT_AFTER, { cut: true, stay: true, then: { after: END_AFTER, work: expect.any(Function) } }]);
    expect([fakes.sound.stops, music.stops]).toEqual([1, 1]);
    expect(heard).toEqual(['chains', 'shot', 'shot']); // nothing yet
    expect(r.ui.toasts).toEqual([]);
    const sounded = music.updates;
    draws(null, 20); // under the black: no use, no sound, no save
    expect(r.ui.use).toBeNull();
    expect(music.updates).toBe(sounded);
    const day = hudDay(g.clock.timePoint());
    const play = vi.spyOn(g.cutscene, 'play');
    b.finish(); // the 1.5 s of silence and the shot, then the 2.5 s after it

    // Stage 10, the first time (spec 10.6): only now, after the one gunshot, its movie. The black is handed to it: its
    // first frame is up at once, black, before any frame is drawn, and the ending waits on it.
    expect(heard).toEqual(['chains', 'shot', 'shot', 'shot']);
    expect(play.mock.calls).toEqual([[{ id: 'end6', site: movieSite(6, g.world) }, true]]);
    expect([b.clears, b.active]).toEqual([1, false]);
    expect(g.cutscene.playingId).toBe('end6');
    expect(screen.fade).toBe(1);
    expect([r.endings, r.ended]).toEqual([[{ n: 6, day }], []]); // in the book since the cue; the end waits on the movie
    draws('scene', 400, () => !g.cutscene.filming()); // watched to its end
    expect(g.cutscene.filming()).toBe(false);
    // The movie has its own two sounds and no shot of its own; the run's sound and music never came back under it.
    expect(heard).toEqual(['chains', 'shot', 'shot', 'shot', 'fire', 'doorOpen']);
    expect([fakes.sound.stops, music.stops, music.updates]).toEqual([1, 1, sounded]);
    // Its last frame is black, and the black after it is a cut that stays, with no caption.
    expect([b.active, b.seconds, b.caption, b.opts]).toEqual([true, 0, null, { cut: true, stay: true }]);
    expect([r.endings, r.ended]).toEqual([[{ n: 6, day }], []]);
    draws(null, 3);
    b.finish();
    expect(r.endings).toEqual([{ n: 6, day }]);
    expect(r.ended).toHaveLength(1);
    expect(r.ended[0]).toMatchObject({ won: false, endingNo: 6, retry: false, first: true });
    expect(r.deaths).toEqual([]);
    expect(r.writes()).toBe(written); // the line wrote no save
    expect(loadSlot(r.kv, 3)).toBeNull();
    expect(b.active).toBe(true);
    expect(r.ui.toasts).toEqual([]);

    // No frame of the world, from the black's first frame to the end screen: every frame drawn is under the blackout or
    // the movie's own black, but for the movie's pictures, which begin half a second into it. Ivo's cut came before.
    const first = screen.frames.findIndex((f, i) => f.black && i > 0 && !screen.frames[i - 1].black && screen.frames.slice(i).every((x) => x.black || x.scene === 'end6'));
    const tail = screen.frames.slice(first);
    expect(first).toBeGreaterThan(0);
    expect(tail.filter((f) => f.scene !== 'end6').every((f) => f.black)).toBe(true);
    const opening = tail.filter((f) => f.scene === 'end6' && f.t < 0.5);
    expect(opening.length).toBeGreaterThan(2); // the movie's opening frames were drawn, the blackout gone,
    expect(opening.every((f) => !f.black && f.fade === 1)).toBe(true); // and each of them is its own black
    expect(tail.some((f) => f.scene === 'end6' && f.fade === 0)).toBe(true); // then its pictures: Hollis at the fire, and the door
    expect(tail.filter((f) => f.scene === 'end6').at(-1)!.fade).toBeCloseTo(1, 6); // and it ends black, as it began
  });

  test("stage 10: the gun and the burrow do not fight (Decision 17). With only the way down known the flight goes below, its rules holding there too (the night held, the gates held, no sleep, no save), and the shot at the heart is ending 7, its movie first", () => {
    fakes.story.make = () => {
      const deep = newDeep(), gun = gunLineBeat(deep);
      return [gun, gunBoxBeat(), ...makeBoxBeats(), burrowBeat(deep, () => gun.line())];
    };
    const { heard, audio } = listening(), music = counting();
    // Ending 13 is in the book and Pell remembers, so her map has the way down; the way out is not known.
    const r = rig({ audio, music, book: seen(13) }), g = r.game, b = r.ui.blackout;
    setFlag(g.people, F.boxSet, 1);
    g.story.name = 'Sam';
    setFlag(g.people, mission(memoryId('pell')), 1);
    r.tick(0);
    g.clock.jumpTo({ day: 3, phase: 'day', t: 100 });
    r.tick();
    const screen = filmed(r);
    const draws = (pause: string | null, n: number, until: () => boolean = () => false): void => {
      r.control.pause = pause;
      for (let i = 0; i < n && !until(); i++) r.tick(100);
    };
    const hud = () => (r.ui.storyView as { hud: { objective: string | null; items: string | null; meter: { label: string } | null; target?: { label: string } | null } }).hud;
    const use = (): void => {
      r.input.next = { interact: true };
      draws(null, 1);
    };

    // The gun, as on any first play: the right password at the box, the scene, then Ivo in your way, and shot.
    Object.assign(g.player, boxSite().spot);
    draws(null, 1);
    use();
    fakes.Pad.last!.key(boxPassword(g.story.name));
    draws(null, 1);
    draws('scene', 400, () => !g.cutscene.filming());
    draws(null, 3);
    const written = r.writes();
    r.input.next = { fire: true };
    draws(null, 1);
    b.finish(); // the cut over Ivo
    draws(null, 2);

    // The flight: not trapped, for there is a way on. It points at the mouth, with the line's rules on the run.
    const flight = { holdNight: true, gatesHeld: true, exitLive: true, sleep: false, armed: false };
    expect(g.storySystem.rules()).toMatchObject(flight);
    expect([hud().target?.label, hud().items]).toEqual(['The way down', 'Bullets 19']);

    // A2: the way to the mouth is through a gate, and Mara is in it. A cut, and you stand before her with the gun up;
    // she is shot as Ivo was, and the flight goes on.
    const gate = gateSpots('E');
    Object.assign(g.player, { x: gate.blocker.x - 3, z: gate.blocker.z });
    draws(null, 1);
    expect(b.active).toBe(true);
    b.finish();
    draws(null, 2);
    expect([g.player.x, g.player.z, g.player.yaw]).toEqual([gate.you.x, gate.you.z, gate.you.yaw]);
    expect(g.storySystem.rules()).toMatchObject({ armed: true, pace: 0, holdNight: true, gatesHeld: true, sleep: false });
    expect(hud().objective).toBe(MARA_OBJECTIVE);
    expect(g.peopleSystem.poses.find((q) => q.id === 'mara')).toMatchObject({ x: gate.blocker.x, z: gate.blocker.z, onStage: true });
    g.player.pitch = 0; // the look brought down again after the first shot's kick
    r.input.next = { fire: true };
    draws(null, 1);
    expect(b.active).toBe(true);
    b.finish(); // the cut over Mara
    draws(null, 2);
    expect(g.storySystem.rules()).toMatchObject(flight);
    expect([hud().target?.label, hud().items]).toEqual(['The way down', 'Bullets 18']);
    expect(g.peopleSystem.poses.filter((q) => q.id === 'mara' || q.id === 'ivo').map((q) => q.onStage)).toEqual([false, false]);
    const mouth = mouthAt(g.world);
    Object.assign(g.player, { x: mouth.x, z: mouth.z, yaw: mouth.yaw });
    draws(null, 1);
    expect(r.ui.use).toMatchObject({ kind: 'story', use: 'goDown', prompt: GO_DOWN_ROOTS.prompt });
    use();
    expect([g.player.x, g.player.z]).toEqual([burrowStart().x, burrowStart().z]);
    draws(null, 2);

    // Below, on the flight: both beats' rules stand together, and the heart is yours to find.
    expect(g.storySystem.rules()).toMatchObject({ ...flight, lantern: true });
    expect([hud().objective, hud().items, hud().meter?.label, hud().target ?? null]).toEqual([BELOW_FLIGHT, 'Bullets 18', 'Oil', null]);
    expect(r.ui.gun.view).toBeNull(); // the gun is not up: the shot at the heart is a use
    // The night is held there as it is above: the clock stands at 148, no dawn comes, and nothing is saved.
    const step = vi.spyOn(g.night, 'step');
    g.clock.jumpTo(night(3, 147));
    draws(null, 30);
    expect(g.clock.timePoint()).toEqual(night(3, CONFIG.FINAL.holdAt));
    expect(g.run.gatesHeld).toBe(true);
    expect(g.night.husks.length).toBeGreaterThan(0); // the night's Husks are out above,
    expect(step).not.toHaveBeenCalled(); // and none of them steps while you are below
    expect([r.writes(), b.active]).toEqual([written, false]);

    // At the heart with a bullet left: the one use is the shot. It is ending 7, and the first time its movie plays first.
    const heart = heartSpot();
    Object.assign(g.player, { x: heart.x, z: heart.z + 1.5, yaw: 0 });
    draws(null, 1);
    expect(r.ui.use).toMatchObject({ kind: 'story', use: 'shootHeart', prompt: SHOOT_HEART.prompt });
    const play = vi.spyOn(g.cutscene, 'play'), day = hudDay(g.clock.timePoint()), shots = heard.filter((id) => id === 'shot').length;
    use();
    expect(heard.filter((id) => id === 'shot')).toHaveLength(shots + 1); // the shot at the root, heard
    expect(play.mock.calls).toEqual([[{ id: 'end7', site: { heart, burrow: burrowStart() } }, true]]);
    expect([g.cutscene.playingId, b.active]).toEqual(['end7', false]);
    draws('scene', 400, () => !g.cutscene.filming());
    expect([b.active, b.seconds, b.caption, b.opts]).toEqual([true, 0, endingTitle(7), afterMovie(7)]);
    expect(afterMovie(7)).toEqual({ cut: true, stay: true }); // a final ending: the end screen sits over a black that stays
    expect([r.endings, r.ended]).toEqual([[{ n: 7, day }], []]); // in the book since the shot; the end screen still to come
    b.finish();
    expect(r.endings).toEqual([{ n: 7, day }]);
    expect(r.ended[0]).toMatchObject({ won: false, endingNo: 7, retry: false, first: true });
    expect([r.deaths, r.writes(), loadSlot(r.kv, 3), b.active]).toEqual([[], written, null, true]);
    expect(screen.frames.at(-1)!.black).toBe(true);
  });

  test("the stolen gun's road to ending 5: your own Husk, shot at the exit door, says what it held with no speaker's name, and the session's book has you among the freed, as at the exit; Ivo and Mara, shot on the way, are not in it", () => {
    fakes.story.make = () => [gunLineBeat(), gunBoxBeat(), ...makeBoxBeats()];
    const kv = memoryKv(), session = sessionBook(kv);
    const r = rig({ kv, hooks: { book: () => session.get(), onFreed: (who) => session.freed(who) } }), g = r.game, b = r.ui.blackout;
    setFlag(g.people, F.boxSet, 1);
    g.story.name = 'Sam';
    // The way out is known, and the box was opened with the others: its keypad is the use there again.
    for (const id of ['code', 'exit', 'box'] as const) setFlag(g.people, mission(id), 1);
    r.tick(0);
    g.clock.jumpTo({ day: 3, phase: 'day', t: 100 });
    r.tick();
    filmed(r);
    const draws = (pause: string | null, n: number, until: () => boolean = () => false): void => {
      r.control.pause = pause;
      for (let i = 0; i < n && !until(); i++) r.tick(100);
    };
    /** One shot along the look, brought level again after the last one's kick; a person hit is a cut, played out. */
    const shootPerson = (): void => {
      g.player.pitch = 0;
      r.input.next = { fire: true };
      draws(null, 1);
      expect(b.active).toBe(true);
      b.finish();
      draws(null, 2);
    };

    // The gun taken at the box, and Ivo shot in your way; then Mara, met in the east gate, shot as he was.
    Object.assign(g.player, boxSite().spot);
    draws(null, 1);
    r.input.next = { interact: true };
    draws(null, 1);
    fakes.Pad.last!.key(boxPassword(g.story.name));
    draws(null, 1);
    draws('scene', 400, () => !g.cutscene.filming());
    draws(null, 3);
    const say = vi.spyOn(g.cutscene, 'say');
    shootPerson();
    const gate = gateSpots('E');
    Object.assign(g.player, { x: gate.blocker.x - 3, z: gate.blocker.z });
    draws(null, 1);
    b.finish(); // the cut to her block
    draws(null, 2);
    shootPerson();
    expect(g.storySystem.rules()).toMatchObject({ holdNight: true, gatesHeld: true, exitLive: true, armed: false }); // the flight again
    // A shot person is not a Husk freed: nothing of theirs is said, and the book has heard of nobody.
    expect(say.mock.calls.filter(([who]) => who !== 'mara')).toEqual([]);
    expect([r.freed, session.get().freed]).toEqual([[], undefined]);

    // The exit door, opened: your own Husk stands alone beyond it, and you in the doorway with the gun up.
    const door = exitSites(g.world.exit).exit!;
    Object.assign(g.player, { x: door.x, z: door.z });
    g.storySystem.panel('win');
    draws(null, 2);
    const layout = standLayout(g.world.exit, g.seed, [OWN_HUSK], []);
    expect([g.player.x, g.player.z]).toEqual([layout.you.x, layout.you.z]);
    expect([g.night.standingCount, g.storySystem.rules().armed]).toEqual([1, true]);
    const own = layout.husks[0], dx = own.x - g.player.x, dz = own.z - g.player.z;
    Object.assign(g.player, { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(1.2 - CONFIG.PLAYER.eye, Math.hypot(dx, dz)) });
    r.input.next = { fire: true };
    draws(null, 2);

    // Down, and it gives back what it held: your line on the strip with no name before it, and the book has you.
    expect(g.night.standingCount).toBe(0);
    expect(say.mock.calls.filter(([who]) => who !== 'mara')).toEqual([[null, HUSK_HOLDS.you]]);
    expect(session.get().freed).toEqual(['you']);
    expect(loadBook(kv).freed).toEqual(['you']); // written through, as at the exit
    expect(r.ui.journal.books.at(-1)).toBe(session.get()); // and the journal's People tab is handed it
    expect(r.ui.use).toMatchObject({ kind: 'story', use: 'leaveAlone' });

    // The door was opened by day, and nothing stands now: however long you stay in the doorway, the night that comes
    // rises no Husk to find you there (GM-6: the story's stand is up until the run ends).
    g.clock.jumpTo(night(3, CONFIG.NIGHTS.riseAt - 0.5));
    draws(null, 30);
    expect(g.clock.timePoint()).toMatchObject({ day: 3, phase: 'night' });
    expect(g.clock.timePoint().t).toBeGreaterThan(CONFIG.NIGHTS.riseAt + 2);
    expect([g.night.husks.length, g.night.takeRisen().length, g.night.standingCount]).toEqual([0, 0, 0]);
    expect(r.ui.use).toMatchObject({ kind: 'story', use: 'leaveAlone' });
  });
});

describe("stage 10, Task 9: every ending's movie plays the first time, before its black", () => {
  type Run = { reachEnding(n: EndingNo, site?: SceneSite): void; onCaught(): void; endRun(n: ExitEndingNo, e: Ending): void };
  const asRun = (g: Game): Run => g as unknown as Run;
  const partsOf = (g: Game): StoryParts => (g.storySystem as unknown as { p: StoryParts }).p;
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
    test(`ending 13, the first time (Review Focus 1), its movie ${skipped ? 'skipped' : 'watched'}: in the book at once, the movie at the beat's site, then a cut to the black on its title, and under it the reload, as ever`, () => {
      const { r, g, b, cues, play, start } = movieRig();
      const day = hudDay(g.clock.timePoint()), caught = g.run.caught;
      cues.push({ kind: 'ending', n: 13, site: HOLE });
      r.tick();
      expect(play.mock.calls).toEqual([[{ id: 'end13', site: HOLE }, true]]); // ahead of any scene waiting
      expect(g.storySystem.movies.pending).toBe(13);
      expect(b.active).toBe(false);
      expect(start).not.toHaveBeenCalled();
      expect([r.endings, r.deaths]).toEqual([[{ n: 13, day }], []]); // in the book as it is reached; the reload waits on its movie
      g.cutscene.onDone!('end13', skipped, []);
      expect(g.storySystem.movies.pending).toBeNull();
      expect(start.mock.calls).toEqual([[0, expect.any(Function), endingTitle(13), { cut: true, stay: false }]]);
      expect(b.active).toBe(true);
      expect(r.deaths).toEqual([]);
      b.finish();
      expect(r.endings).toEqual([{ n: 13, day }]);
      expect(r.deathEndings).toEqual([{ n: 13, first: true }]);
      expect(r.deaths).toEqual([g.lastSave]);
      expect(g.run.caught).toBe(caught); // no catch counted
    });
  }

  test("ending 13 again, in the book: no movie, and today's fade on its title", () => {
    const { r, g, b, cues, play, start } = movieRig({ book: seen(13), first: false });
    const day = hudDay(g.clock.timePoint());
    cues.push({ kind: 'ending', n: 13, site: HOLE });
    r.tick();
    expect(play).not.toHaveBeenCalled();
    expect(g.storySystem.movies.pending).toBeNull();
    expect(start.mock.calls).toEqual([[1.5, expect.any(Function), endingTitle(13)]]); // CAUGHT_FADE_OUT, and no options
    expect([b.active, b.opts]).toEqual([true, {}]);
    b.finish();
    expect(r.endings).toEqual([{ n: 13, day }]);
    expect(r.deathEndings).toEqual([{ n: 13, first: false }]);
    expect(r.deaths).toHaveLength(1);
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

  test("a catch, the first time: ending 10's movie at the Husk that caught you, facing you, the catch noted once; then the death's caption on a cut to black, one catch counted and the reload", () => {
    const { r, g, b, play, start, husk, noteCaught, catchBy } = caughtRig();
    const site = catchSite(g.player, { x: husk.x, z: husk.z });
    expect([site.site!.x, site.site!.z]).toEqual([husk.x, husk.z]);
    const caught = g.run.caught, day = hudDay(g.clock.timePoint());
    catchBy(husk.id);
    r.tick();
    expect(play.mock.calls).toEqual([[{ id: 'end10', site }, true]]);
    expect(noteCaught).toHaveBeenCalledOnce();
    expect(b.active).toBe(false);
    for (let i = 0; i < 3; i++) r.tick(); // the Husks step on while the movie waits its start: nothing more comes of it
    expect(play).toHaveBeenCalledOnce();
    g.cutscene.onDone!('end10', true, []);
    expect(start.mock.calls).toEqual([[0, expect.any(Function), DEATH_CAPTION, { cut: true, stay: false }]]);
    b.finish();
    expect(r.endings).toEqual([{ n: 10, day }]);
    expect(g.run.caught).toBe(caught + 1);
    expect(r.deaths).toEqual([g.lastSave]);
  });

  test('a catch by no Husk (the truck\'s gate trap), the first time: the movie at your own spot', () => {
    const { g, play } = movieRig();
    Object.assign(g.player, { x: 3, z: -90, yaw: 0.5 });
    g.truck.host.die();
    expect(play.mock.calls).toEqual([[{ id: 'end10', site: { site: { x: 3, z: -90, yaw: 0.5 } } }, true]]);
  });

  test("your own Husk's touch, the first time: ending 11's movie at it, then its title on the cut, and no catch counted", () => {
    const { r, g, b, play, start, catchBy } = caughtRig();
    const own = g.night.husks.find((h) => h.id === OWN_HUSK)!;
    const site = catchSite(g.player, { x: own.x, z: own.z });
    const caught = g.run.caught, day = hudDay(g.clock.timePoint());
    catchBy(OWN_HUSK);
    r.tick();
    expect(play.mock.calls).toEqual([[{ id: 'end11', site }, true]]);
    g.cutscene.onDone!('end11', false, []);
    expect(start.mock.calls).toEqual([[0, expect.any(Function), endingTitle(11), { cut: true, stay: false }]]);
    b.finish();
    expect(r.endings).toEqual([{ n: 11, day }]);
    expect(g.run.caught).toBe(caught);
  });

  test("the exit, the first time: ending 2's movie at the exit, its crowd the people who walked out; then a cut to a black that stays under the end screen, the slot kept for the retry", () => {
    const { r, g, b, play, start } = movieRig();
    const roll: Ending = { out: ['mara', 'rook', 'kit'], stayed: ['pell'], lost: ['ivo'] };
    const day = hudDay(g.clock.timePoint());
    asRun(g).endRun(2, roll);
    expect(play.mock.calls).toEqual([[{ id: 'end2', site: { ...exitSites(g.world.exit), crowd: roll.out } }, true]]);
    expect([g.run.status, r.ended, b.active]).toEqual(['playing', [], false]);
    g.cutscene.onDone!('end2', false, []);
    expect(start.mock.calls).toEqual([[0, expect.any(Function), null, { cut: true, stay: true }]]);
    expect(r.ended).toEqual([]);
    b.finish();
    expect(r.endings).toEqual([{ n: 2, day }]);
    expect(r.ended).toHaveLength(1);
    expect(r.ended[0]).toMatchObject({ won: true, ending: roll, endingNo: 2, retry: true, first: true });
    expect(g.run.status).toBe('won');
    expect(b.active).toBe(true); // it never lifts under the end screen
    expect(loadSlot(r.kv, 3)).not.toBeNull();
  });

  test('no second ending while a movie is pending: an ending cue, a catch, the exit and the last bullet all start nothing, and the first ending then goes on', () => {
    const { r, g, b, cues, play, start } = movieRig();
    const noteCaught = vi.spyOn(g.night, 'noteCaught');
    cues.push({ kind: 'ending', n: 13, site: HOLE });
    r.tick();
    cues.push({ kind: 'ending', n: 9 }); // in the book: with nothing pending it would fade at once
    r.tick();
    asRun(g).onCaught();
    vi.spyOn(g.night, 'step').mockReturnValueOnce('caught');
    r.tick();
    asRun(g).endRun(2, { out: [], stayed: [], lost: [] });
    partsOf(g).lastBullet!();
    expect(play).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
    expect(noteCaught).not.toHaveBeenCalled();
    // Only the first is in the book: the four refused are not.
    expect([b.active, r.ended, r.endings.map((e) => e.n), r.deaths, g.run.status, fakes.sound.stops]).toEqual([false, [], [13], [], 'playing', 0]);
    expect(g.storySystem.movies.pending).toBe(13);
    g.cutscene.onDone!('end13', false, []);
    expect(b.caption).toBe(endingTitle(13));
    b.finish();
    expect(r.endings.map((e) => e.n)).toEqual([13]);
  });

  test('a movie never waits on a hiding spot: reached from inside the vines, the player steps out at once; an ending with no movie leaves them be, as ever', () => {
    const first = movieRig(), spot = first.g.world.hideSpots[0];
    first.g.night.hide(spot.id, first.g.player);
    expect(first.g.night.hiddenIn).toBe(spot.id);
    asRun(first.g).reachEnding(18);
    expect(first.play).toHaveBeenCalledOnce();
    expect(first.g.night.hiddenIn).toBe(-1);
    expect((first.g as unknown as { sceneGate(): SceneGate }).sceneGate().hidden).toBe(false);
    first.g.stop(); // its frames off the shared queue
    const again = movieRig({ book: seen(18) });
    again.g.night.hide(spot.id, again.g.player);
    asRun(again.g).reachEnding(18);
    expect(again.play).not.toHaveBeenCalled();
    expect([again.g.night.hiddenIn, again.b.active]).toEqual([spot.id, true]);
  });

  test("the movie itself, played by the run: it goes ahead of a scene that was waiting, films to its end, and its last frame hands to the black with no frame of the world between; nothing else starts under that black", () => {
    const { r, g, b, cues } = cueRig();
    const screen = filmed(r);
    g.cutscene.play({ id: 'nameFlash' }); // asked for first
    cues.push({ kind: 'ending', n: 13, site: HOLE });
    r.tick();
    expect(g.cutscene.playingId).toBe('end13');
    expect(r.ui.mapHeld).toBe(true);
    r.control.pause = 'scene';
    for (let i = 0; i < 400 && g.cutscene.filming(); i++) r.tick(100);
    expect(g.cutscene.filming()).toBe(false);
    expect([b.active, b.seconds, b.caption, b.opts]).toEqual([true, 0, endingTitle(13), { cut: true, stay: false }]);
    const movie = screen.frames.filter((f) => f.scene === 'end13');
    expect(movie.length).toBeGreaterThan(100); // 13 s of it, at 0.1 s a frame
    // Lit by where its eye is (Review Focus 3): above, by the day's light; from its cut below the roots, at 5.5 s, by the
    // held night's, with the night's short fog, though the player and the clock are still above in the day.
    expect(g.clock.timePoint().phase).toBe('day');
    expect(isBelow(g.player.x, g.player.z)).toBe(false);
    const dayFar = skyAt(g.clock.timePoint()).fogFar;
    expect(dayFar).toBeGreaterThan(CONFIG.FOG_NIGHT);
    expect(movie.filter((f) => f.t < 5.4).every((f) => f.fogFar === dayFar)).toBe(true);
    expect(movie.filter((f) => f.t > 5.6).every((f) => f.fogFar === CONFIG.FOG_NIGHT)).toBe(true);
    expect(movie.at(-1)!.fade).toBeGreaterThan(0.9); // its last frame is all but black, 2 s into its own fade,
    expect(screen.frames.slice(screen.frames.indexOf(movie.at(-1)!) + 1).every((f) => f.black)).toBe(true); // and every frame after is under the blackout: a cut
    r.control.pause = null;
    for (let i = 0; i < 3; i++) r.tick();
    expect(g.cutscene.filming()).toBe(false); // the scene that waited does not start under the black
    b.finish();
    expect(r.endings.map((e) => e.n)).toEqual([13]);
    expect(r.deaths).toHaveLength(1);
  });

  describe('ending 6 (spec 10.6): black, one gunshot, and only then, the first time, its movie', () => {
    /** An audio that keeps the story's sounds asked for, in order. */
    const listening = () => {
      const heard: string[] = [];
      return { heard, audio: new Proxy({}, { get: (_t, key) => (key === 'story' ? (id: string) => void heard.push(id) : () => {}) }) };
    };
    /** A run at the last bullet's cue: the black is up, and nothing has sounded. */
    const lastBulletRig = (over: Parameters<typeof rig>[0] = {}) => {
      const { heard, audio } = listening();
      const c = cueRig({ audio, ...over }), { r, g, b } = c;
      const screen = filmed(r), play = vi.spyOn(g.cutscene, 'play');
      c.cues.push({ kind: 'lastBullet' });
      r.tick();
      expect([b.active, b.caption, b.seconds]).toEqual([true, null, SHOT_AFTER]);
      expect(b.opts).toEqual({ cut: true, stay: true, then: { after: END_AFTER, work: expect.any(Function) } });
      expect([heard, play.mock.calls, fakes.sound.stops]).toEqual([[], [], 1]); // silence, and no movie before the shot
      for (let i = 0; i < 20; i++) r.tick(100);
      expect([heard, play.mock.calls, b.clears]).toEqual([[], [], 0]);
      return { ...c, heard, screen, play };
    };
    /** Whether every frame drawn so far, from the black's first on, was under the blackout or a black frame of end6. */
    const neverTheWorld = (screen: ReturnType<typeof filmed>): boolean => {
      const from = screen.frames.findIndex((f) => f.black);
      return from >= 0 && screen.frames.slice(from).every((f) => f.black || (f.scene === 'end6' && f.fade === 1) || (f.scene === 'end6' && f.t >= 0.5));
    };

    test('the first time (Review Focus 1): the shot, then the movie in the same tick, the black handed to its first, black frame; when it is done, a cut to a black that stays, and the end screen', () => {
      const { r, g, b, heard, screen, play } = lastBulletRig();
      const day = hudDay(g.clock.timePoint());
      const start = vi.spyOn(b, 'start');
      // The frame-rate limit draws nothing on the tick the shot's wait ends: the hand-over must not lean on a draw.
      const drawn = screen.frames.length;
      b.finish(); // the shot, then `end`
      expect(heard).toEqual(['shot']); // exactly the one gunshot, and it came before the movie was asked for
      expect(play.mock.calls).toEqual([[{ id: 'end6', site: movieSite(6, g.world) }, true]]);
      expect(movieSite(6, g.world)).toEqual(exitSites(g.world.exit)); // filmed at the exit door: never at your spot
      expect(b.clears).toBe(1);
      expect([b.active, g.cutscene.filming(), g.cutscene.playingId]).toEqual([false, true, 'end6']);
      expect([screen.frames.length, screen.fade]).toEqual([drawn, 1]); // nothing drawn yet, and the screen is the movie's black already
      expect([r.endings, r.ended]).toEqual([[{ n: 6, day }], []]); // in the book since the cue, and its movie plays all the same
      expect(start).not.toHaveBeenCalled();
      // Its opening frames are black; then its pictures, to its end.
      r.control.pause = 'scene';
      for (let i = 0; i < 4; i++) r.tick(100);
      expect(screen.frames.slice(drawn).every((f) => f.scene === 'end6' && !f.black && f.fade === 1)).toBe(true);
      for (let i = 0; i < 400 && g.cutscene.filming(); i++) r.tick(100);
      expect(g.cutscene.filming()).toBe(false);
      expect(neverTheWorld(screen)).toBe(true);
      expect(heard.filter((id) => id === 'shot')).toEqual(['shot']); // the movie has no shot of its own
      // The movie done: fade-out 0, no caption, a cut that stays.
      expect(start.mock.calls).toEqual([[0, expect.any(Function), null, { cut: true, stay: true }]]);
      expect([b.active, r.ended]).toEqual([true, []]);
      r.control.pause = null;
      for (let i = 0; i < 3; i++) r.tick();
      b.finish();
      expect(r.endings).toEqual([{ n: 6, day }]);
      expect(r.ended).toHaveLength(1);
      expect(r.ended[0]).toMatchObject({ won: false, endingNo: 6, retry: false, first: true });
      expect(loadSlot(r.kv, 3)).toBeNull(); // a final ending: the slot is cleared
      expect(r.deaths).toEqual([]);
      expect(b.active).toBe(true);
      expect(neverTheWorld(screen)).toBe(true);
    });

    test('a scene that was waiting under the black does not come before the movie: end6 starts, and the world never shows', () => {
      const { r, g, b, screen } = lastBulletRig();
      g.cutscene.play({ id: 'nameFlash' }); // asked for under the black, before the movie
      b.finish();
      expect(g.cutscene.playingId).toBe('end6');
      expect(screen.fade).toBe(1);
      r.control.pause = 'scene';
      for (let i = 0; i < 400 && g.cutscene.filming(); i++) r.tick(100);
      expect(b.active).toBe(true);
      expect(neverTheWorld(screen)).toBe(true);
      r.control.pause = null;
      for (let i = 0; i < 3; i++) r.tick();
      expect(g.cutscene.filming()).toBe(false); // nor after it: the black stays
    });

    test('should anything hold the movie back, the black is back at once and the ending goes on, the movie unseen: never a frame of the world', () => {
      const { r, g, b, heard, screen } = lastBulletRig();
      const gate = (g as unknown as { sceneGate(): SceneGate }).sceneGate();
      vi.spyOn(g as unknown as { sceneGate(): SceneGate }, 'sceneGate').mockReturnValue({ ...gate, blackout: false, tabHidden: true });
      const day = hudDay(g.clock.timePoint());
      b.finish();
      expect(heard).toEqual(['shot']);
      expect([g.cutscene.filming(), g.storySystem.movies.pending]).toEqual([false, null]);
      expect([b.active, b.seconds, b.caption, b.opts]).toEqual([true, 0, null, { cut: true, stay: true }]);
      for (let i = 0; i < 3; i++) r.tick();
      b.finish();
      expect(r.endings).toEqual([{ n: 6, day }]);
      expect(r.ended[0]).toMatchObject({ endingNo: 6, retry: false });
      expect(screen.frames.slice(screen.frames.findIndex((f) => f.black)).every((f) => f.black)).toBe(true);
    });

    test("again, with ending 6 in the book: stage 7's path, exactly, with no movie", () => {
      const { r, g, b, heard, screen, play } = lastBulletRig({ book: seen(6), first: false });
      const day = hudDay(g.clock.timePoint());
      b.finish();
      expect(heard).toEqual(['shot']);
      expect(r.endings).toEqual([{ n: 6, day }]);
      expect(r.ended).toHaveLength(1);
      expect(r.ended[0]).toMatchObject({ won: false, endingNo: 6, retry: false, first: false });
      expect(play).not.toHaveBeenCalled();
      expect([b.clears, b.active, b.caption]).toEqual([0, true, null]);
      expect([g.cutscene.filming(), g.storySystem.movies.pending, screen.fade]).toEqual([false, null, null]);
      for (let i = 0; i < 5; i++) r.tick(100);
      expect(heard).toEqual(['shot']);
      expect(screen.frames.slice(screen.frames.findIndex((f) => f.black)).every((f) => f.black)).toBe(true);
    });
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
    for (; n < 100 && r.ui.blackout.active; n++) r.tick(100);
    expect(r.ui.blackout.active).toBe(false);
    return n / 10;
  };
  /**
   * A run in play on the real Blackout whose one beat sends the cues a test pushes, and `atDawn`'s in the batch that
   * hears a dawn. Every ending a test reaches is in the book unless it brings its own, so none plays a movie.
   */
  const cueRig = (book: EndingsBook = seen(2, 6, 9, 10, 15, 18)) => {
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
    /** The run played on until an ending has gone on to its reload or its end screen (toItsEnd); the endings in the book. */
    const reached = (): EndingNo[] => {
      toItsEnd(r);
      expect(r.deaths.length + r.ended.length).toBe(1);
      return r.endings.map((e) => e.n);
    };
    return { r, g, b: r.ui.blackout as unknown as RealBlackout, veil, cues, atDawn, reached };
  };
  /** Frames of a tenth of a second until the run has reloaded or ended (or eight seconds on): an ending's own black done. */
  const toItsEnd = (r: ReturnType<typeof rig>): void => {
    for (let i = 0; i < 80 && r.deaths.length === 0 && r.ended.length === 0; i++) r.tick(100);
  };
  /** A movie that plays, watched to its end on the scene's own pause, a tenth of a second a frame. */
  const watch = (r: ReturnType<typeof rig>): void => {
    r.control.pause = 'scene';
    for (let i = 0; i < 600 && r.game.cutscene.filming(); i++) r.tick(100);
    expect(r.game.cutscene.filming()).toBe(false);
    r.control.pause = null;
  };

  describe('GM-1: a first exit ending keeps the dawn before the exit for its retry (spec 10.1)', () => {
    const ROLL: Ending = { out: [], stayed: ['pell'], lost: [] };
    /**
     * The exit night as its beat ends it (beats/exit): the night held through the stand, then, in one step, the `end` cue
     * and the beat's rules gone. The run is a Continue of the exit day's dawn save (cycle 42) with no exit ending in the
     * book, so the ending's movie plays first, through the run's own scene gate.
     */
    const exitRig = () => {
      realBlack();
      const exit = { end: false, over: false };
      fakes.story.make = () => [{
        id: 'exit',
        step(_c, _i, out) {
          if (!exit.end || exit.over) return;
          exit.over = true;
          out.push({ kind: 'end', n: 2, ending: ROLL });
        },
        rules: (): Partial<StoryRules> => (exit.over ? {} : { holdNight: true, sleep: false }),
      } satisfies Beat];
      const kv = memoryKv();
      expect(saveSlot(kv, 3, { ...startSave(5), cycle: 42 }, [])).toBe(true);
      const r = rig({ save: loadSlot(kv, 3)!, kv, book: {} }), g = r.game;
      r.tick(0);
      g.clock.jumpTo(night(43, CONFIG.FINAL.holdAt));
      r.tick();
      r.tick();
      expect(g.clock.timePoint()).toEqual(night(43, CONFIG.FINAL.holdAt));
      return { r, g, exit, kv, screen: filmed(r), written: r.writes() };
    };
    /** The end screen's Retry (main.ts) takes the slot's save, or the run's own last: both are the exit day's dawn. */
    const retried = (c: ReturnType<typeof exitRig>): void => {
      expect(c.r.ended).toHaveLength(1);
      expect(c.r.ended[0]).toMatchObject({ won: true, endingNo: 2, retry: true, first: true, ending: ROLL });
      expect(c.r.endings.map((e) => e.n)).toEqual([2]);
      expect([c.g.lastSave.cycle, loadSlot(c.kv, 3)?.cycle, c.r.writes()]).toEqual([42, 42, c.written]);
      c.g.stop();
      const again = rig({ save: loadSlot(c.kv, 3)!, kv: c.kv });
      expect(again.game.clock.timePoint()).toEqual({ day: 42, phase: 'dawn', t: 0 });
    };

    test('the stand ends with the journal open: the end cue shuts it and ends a talk, as every ending does, so its movie starts in that very step', () => {
      const c = exitRig(), { r, g, exit } = c;
      const endTalk = vi.spyOn(g.peopleSystem, 'endTalk');
      // The overlays shut as the game's own do (GameUi.closeOverlays): the journal among them.
      const shut = vi.spyOn(r.ui, 'closeOverlays').mockImplementation(() => void (r.ui.journal.isOpen = false));
      r.ui.journal.isOpen = true; // Tab at the stand: the journal is no pause, and a scene waits under it
      exit.end = true;
      r.tick();
      expect([endTalk.mock.calls.length, shut.mock.calls.length]).toEqual([1, 1]);
      expect([g.storySystem.movies.pending, g.cutscene.playingId]).toEqual([2, 'end2']);
      watch(r);
      r.tick(); // the movie's black, and under it the ending
      retried(c);
    });

    test('should anything still hold the movie back, the night stays held and no dawn is saved under it: the retry is the dawn before the exit', () => {
      const c = exitRig(), { r, g, exit, written } = c;
      r.ui.journal.isOpen = true; // held open here: the stand-in's closeOverlays shuts nothing
      exit.end = true;
      r.tick();
      for (let i = 0; i < 40; i++) r.tick(100); // four seconds: two past the dawn the free clock would reach
      expect(g.clock.timePoint()).toEqual(night(43, CONFIG.FINAL.holdAt));
      expect([g.storySystem.movies.pending, g.cutscene.filming(), g.run.status]).toEqual([2, false, 'playing']);
      expect([r.writes(), g.lastSave.cycle, r.ended]).toEqual([written, 42, []]);
      // Nor does a dawn brought any other way (a sleep, a debug jump) do its work or save while the ending waits.
      const flow = (e: FlowEvent): void => (g as unknown as { flow(e: FlowEvent): void }).flow(e);
      flow({ kind: 'sleep', night: 43 });
      flow({ kind: 'dawn', cycle: 43 });
      expect(g.clock.timePoint()).toEqual(night(43, CONFIG.FINAL.holdAt));
      expect([r.writes(), g.lastSave.cycle]).toEqual([written, 42]);
      r.ui.journal.isOpen = false; // put away: the movie plays, and the ending goes on
      r.tick();
      expect(g.cutscene.playingId).toBe('end2');
      watch(r);
      r.tick();
      retried(c);
    });
  });

  describe('GM-2 and SL-1: Ivo shot with the last bullet is ending 9 (spec 10.3), whatever black is up when it is cued', () => {
    /**
     * The gun line's own beats on a run with the real Blackout: the gun taken at the box by day and its scene watched, so
     * you stand armed with Ivo in your way. `batches` keeps the kinds of every batch of cues the line's beat sent.
     */
    const blockRig = (book: EndingsBook) => {
      const veil = realBlack();
      const batches: string[][] = [];
      fakes.story.make = () => {
        const line = gunLineBeat();
        const kept: Beat = {
          ...line,
          step(c, inputs, out) {
            const from = out.length;
            line.step(c, inputs, out);
            if (out.length > from) batches.push(out.slice(from).map((cue) => cue.kind));
          },
        };
        return [kept, gunBoxBeat(), ...makeBoxBeats()];
      };
      const r = rig({ book }), g = r.game;
      setFlag(g.people, F.boxSet, 1);
      g.story.name = 'Sam'; // named at the trial, as anyone the box takes a password from is (SL-10)
      r.tick(0);
      g.clock.jumpTo({ day: 3, phase: 'day', t: 100 });
      r.tick();
      const screen = filmed(r);
      Object.assign(g.player, boxSite().spot);
      r.tick();
      r.input.next = { interact: true };
      r.tick();
      fakes.Pad.last!.key(boxPassword(g.story.name));
      r.tick();
      expect(g.cutscene.playingId).toBe('gunTaken');
      watch(r);
      for (let i = 0; i < 3; i++) r.tick(100);
      expect(g.storySystem.rules()).toMatchObject({ armed: true, pace: 0, holdNight: true, sleep: false });
      const bullets = (): number | null => (r.ui.storyView as { hud: { gun?: { bullets: number } | null } }).hud.gun?.bullets ?? null;
      const shoot = (): void => {
        r.input.next = { fire: true };
        r.tick(100);
      };
      /** Nineteen shots wide of him, then the look back on Ivo: one bullet left, and nothing has come of them. */
      const emptyButOne = (): void => {
        const { yaw, pitch } = g.player;
        g.player.yaw = yaw + Math.PI / 2;
        batches.length = 0;
        for (let i = 0; i < 19; i++) shoot();
        Object.assign(g.player, { yaw, pitch });
        expect([bullets(), r.ui.blackout.active, r.endings, batches.every((b) => b.join() === 'sound')]).toEqual([1, false, [], true]);
        batches.length = 0;
      };
      return { r, g, b: r.ui.blackout as unknown as RealBlackout, veil, batches, screen, shoot, emptyButOne, written: r.writes() };
    };

    test("with ending 9 in the book: the beat sends the shot, the cut and the ending in one batch; the cut plays out, and the ending's own fade follows it, on its title, to the reload", () => {
      const { r, g, b, veil, batches, shoot, emptyButOne, written } = blockRig(seen(9));
      emptyButOne();
      const day = hudDay(g.clock.timePoint());
      shoot(); // the twentieth, into Ivo
      expect(batches).toEqual([['sound', 'cut', 'ending']]);
      expect([b.active, veil.text, r.endings, r.deaths]).toEqual([true, null, [{ n: 9, day }], []]); // the cut is up, and the ending waits for it, in the book already
      expect(b.start(1, () => {}, 'another')).toBe(false); // this Blackout refuses a second start, as the game's does
      const cut = lift(r);
      expect(cut).toBeGreaterThan(1.5); // 0.12 s to black, the hold, the fade back: about two seconds
      expect(cut).toBeLessThan(2.5);
      expect([veil.level, r.deaths]).toEqual([0, []]);
      // The first step after the cut is the ending's: its fade, on its title, before anything else of the run.
      const at = g.clock.timePoint();
      r.tick(100);
      expect([b.active, veil.text]).toEqual([true, endingTitle(9)]);
      expect(g.clock.timePoint()).toEqual(at);
      for (let i = 0; i < 30 && r.deaths.length === 0; i++) r.tick(100);
      expect(r.endings).toEqual([{ n: 9, day }]);
      expect(r.deathEndings).toEqual([{ n: 9, first: true }]);
      expect(r.deaths).toEqual([g.lastSave]); // an ordinary ending: the dawn before, with nothing written on the way
      expect([r.writes(), r.ended]).toEqual([written, []]);
    });

    test('the first time: after the cut its movie is asked for at once, and the ending follows the movie', () => {
      const { r, g, b, batches, shoot, emptyButOne } = blockRig({});
      emptyButOne();
      const play = vi.spyOn(g.cutscene, 'play');
      shoot();
      expect(batches).toEqual([['sound', 'cut', 'ending']]);
      expect([b.active, play.mock.calls, g.storySystem.movies.pending]).toEqual([true, [], null]);
      lift(r);
      r.tick(100); // the first step after the cut: the movie, ahead of any scene, and filming at once
      expect(play.mock.calls.map(([c, first]) => [c.id, first])).toEqual([['end9', true]]);
      expect([g.cutscene.playingId, g.storySystem.movies.pending, r.ui.mapHeld, r.deaths]).toEqual(['end9', 9, true, []]);
      watch(r);
      for (let i = 0; i < 30 && r.deaths.length === 0; i++) r.tick(100);
      expect(r.endings.map((e) => e.n)).toEqual([9]);
      expect(r.deathEndings).toEqual([{ n: 9, first: true }]);
    });
  });

  describe('GM-10 and SL-11: every ending comes through one gate, which keeps it for a black that lifts and refuses it only for another ending, out loud', () => {
    const ROLL: Ending = { out: [], stayed: [], lost: [] };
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

    const UNDER_CUT: [string, EndingNo, (c: ReturnType<typeof cueRig>) => void][] = [
      ["the exit's end cue", 2, (c) => void c.cues.push({ kind: 'end', n: 2, ending: ROLL })],
      ['the last bullet', 6, (c) => void c.cues.push({ kind: 'lastBullet' })],
      // The truck steps after the story: her gate trap's death in the step of a cut finds the cut's black up.
      ["the truck's gate trap, a catch", 10, (c) => void c.g.systems.push({ step: () => c.g.truck.host.die(), dispose() {} })],
    ];
    for (const [what, n, cue] of UNDER_CUT) {
      test(`${what} in the step of the story's cut waits for the cut to lift, then begins: ending ${n}`, () => {
        const c = cueRig(), { r, g, b, veil, cues, reached } = c;
        cues.push({ kind: 'cut' });
        cue(c);
        r.tick();
        g.systems.splice(g.systems.length - (n === 10 ? 1 : 0)); // the trap kills once
        expect([b.active, veil.text, r.endings.map((e) => e.n), r.ended, r.deaths, g.run.status, fakes.sound.stops]).toEqual([true, null, [n], [], [], 'playing', 0]);
        lift(r);
        expect([r.ended, r.deaths]).toEqual([[], []]); // waited for, and not yet begun
        expect(reached()).toEqual([n]);
      });
    }

    test('an ending cued in the step you lie down wins over the sleep: its own fade at once, nobody wakes at a dawn, and the reload is the dawn before, with nothing saved between', () => {
      const c = cueRig(), { r, g, b, veil, cues, reached } = c;
      toBed(c);
      const written = r.writes(), last = g.lastSave;
      r.input.next = { interact: true }; // the bedroll's Use, heard before the beats step
      cues.push({ kind: 'ending', n: 15 });
      r.tick();
      expect([b.active, veil.text]).toEqual([true, endingTitle(15)]);
      expect(reached()).toEqual([15]);
      expect(g.clock.timePoint()).toMatchObject({ day: 4, phase: 'night' });
      expect([r.writes(), g.lastSave, r.deaths]).toEqual([written, last, [last]]);
    });

    test("an ending cued at a sleep's dawn, under the sleep's black, waits for the wake and then begins: the dawn's save stands, as at the clock's own dawn", () => {
      const c = cueRig(), { r, g, b, veil, atDawn, reached } = c;
      toBed(c);
      atDawn.push({ kind: 'ending', n: 18 });
      r.input.next = { interact: true };
      r.tick();
      expect([b.active, veil.text]).toEqual([true, null]); // the sleep's fade
      lift(r);
      expect(g.clock.timePoint()).toMatchObject({ day: 4, phase: 'dawn' });
      expect([g.lastSave.cycle, r.endings.map((e) => e.n), r.deaths]).toEqual([4, [18], []]);
      r.tick(100);
      expect([b.active, veil.text]).toEqual([true, endingTitle(18)]);
      expect(reached()).toEqual([18]);
      expect(r.deaths).toEqual([g.lastSave]);
    });

    test("a second ending is refused, and the console says which and why: under an ending's movie, under an ending's own black, and while another waits on a cut", () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      onTestFinished(() => warn.mockRestore());
      const said = (): unknown[] => warn.mock.calls.splice(0).map((call) => call[0]);
      // Under ending 13's movie (the first time), asked for and not yet playing.
      const first = cueRig({});
      vi.spyOn(first.g.cutscene, 'play').mockImplementation(() => {});
      first.cues.push({ kind: 'ending', n: 13 });
      first.r.tick();
      expect([first.g.storySystem.movies.pending, said()]).toEqual([13, []]);
      first.cues.push({ kind: 'ending', n: 9 });
      first.r.tick();
      first.g.truck.host.die();
      expect(said()).toEqual([
        '[shiftwall] ending 9 was reached with ending 13 under way: it is ignored',
        '[shiftwall] ending 10 was reached with ending 13 under way: it is ignored',
      ]);
      first.g.stop(); // its frames off the shared queue
      // Under ending 15's own black, and with two endings in one batch after a cut: the first is kept, the second refused.
      const { r, cues, reached } = cueRig();
      cues.push({ kind: 'cut' }, { kind: 'ending', n: 9 }, { kind: 'ending', n: 15 });
      r.tick();
      expect(said()).toEqual(['[shiftwall] ending 15 was reached with another ending waiting on a black: it is ignored']);
      lift(r);
      r.tick(100);
      cues.push({ kind: 'lastBullet' });
      (r.game as unknown as { lastBullet(): void }).lastBullet();
      expect(said()).toEqual(['[shiftwall] ending 6 was reached with ending 9 under way: it is ignored']);
      expect(reached()).toEqual([9]);
      expect([fakes.sound.stops, said()]).toEqual([0, []]);
    });
  });

  describe("GM-5: when an ending's movie is over the ending goes on at once, whatever holds the run: the book, the reload, the cleared slot", () => {
    const ROLL: Ending = { out: [], stayed: [], lost: [] };
    const DEEP: SceneSite = { heart: heartSpot(), burrow: burrowStart() };
    /** What each kind of ending leaves once it has gone on: the book, then the reload, or the end screen and the slot. */
    const went = (r: ReturnType<typeof rig>) => ({
      book: r.endings.map((e) => e.n), reloads: r.deaths.length, end: r.ended.map((e) => [e.endingNo, e.retry, e.first]), slot: loadSlot(r.kv, 3) !== null,
    });
    /** Ending `n` reached and not yet gone on: in the book at once, and nothing else of it done. */
    const only = (n: EndingNo) => ({ book: [n], reloads: 0, end: [], slot: true });

    const KINDS: [string, EndingNo, (c: ReturnType<typeof cueRig>) => void, ReturnType<typeof went>][] = [
      ['an ordinary ending (13)', 13, (c) => void c.cues.push({ kind: 'ending', n: 13 }), { book: [13], reloads: 1, end: [], slot: true }],
      ['a catch (10)', 10, (c) => c.g.truck.host.die(), { book: [10], reloads: 1, end: [], slot: true }],
      ['an exit ending (2)', 2, (c) => void c.cues.push({ kind: 'end', n: 2, ending: ROLL }), { book: [2], reloads: 0, end: [[2, true, true]], slot: true }],
      ['a final ending (20)', 20, (c) => void c.cues.push({ kind: 'ending', n: 20, site: DEEP }), { book: [20], reloads: 0, end: [[20, false, true]], slot: false }],
    ];
    for (const [what, n, reach, after] of KINDS) {
      test(`${what}, its movie skipped with Esc, which frees the pointer: under the pause menu's very first frame the ending has gone on`, () => {
        const c = cueRig({}), { r, g, b } = c;
        vi.spyOn(g.cutscene, 'play').mockImplementation(() => {}); // the movie is ended by hand, as the player's skip ends it
        reach(c);
        r.tick();
        expect([g.storySystem.movies.pending, went(r)]).toEqual([n, only(n)]);
        g.cutscene.onDone!(`end${n}`, true, []);
        r.control.pause = 'focus'; // the lock is gone: "Click to resume", with Quit to title beside it
        expect([b.active, went(r)]).toEqual([true, only(n)]); // the movie's black is up, the ending still to come
        r.tick();
        expect(went(r)).toEqual(after);
        r.tick(); // and once only
        expect(went(r)).toEqual(after);
      });
    }

    test('the last bullet (6), its movie played by the run and skipped with Esc held: the ending is in the book and the slot cleared before the pause menu can be used', () => {
      const c = cueRig({}), { r, g, b, cues } = c;
      filmed(r);
      cues.push({ kind: 'lastBullet' });
      r.tick();
      for (let i = 0; i < 60 && g.cutscene.playingId !== 'end6'; i++) r.tick(100); // the black, the shot, then its movie
      expect([g.cutscene.playingId, went(r)]).toEqual(['end6', only(6)]);
      r.control.pause = 'scene';
      let held = 0;
      for (; held < 100 && g.cutscene.filming(); held++) {
        r.input.next = { skipHeld: true };
        r.tick(100);
      }
      expect(g.cutscene.filming()).toBe(false);
      expect(held).toBeLessThan(30); // skipped: the movie is far longer
      r.control.pause = 'focus';
      expect([b.active, went(r)]).toEqual([true, only(6)]);
      r.tick();
      expect(went(r)).toEqual({ book: [6], reloads: 0, end: [[6, false, true]], slot: false });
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
      r.ui.journal.isOpen = true; // the look still turns under it, as the walk does on any day
      const yaw = p.yaw;
      r.input.next = { lookDX: 50 };
      r.tick();
      expect(p.yaw).toBeCloseTo(yaw + 50 * LOOK_RATE * SETTINGS.sensitivity);
    });
  });

  describe('GM-4: the endings book is read from memory in play', () => {
    test("a second of play, the beats' context built each step of it and the mission board's views checked against it, makes no storage read: the session's book (sessionBook) answers from memory", () => {
      const kv = memoryKv();
      saveBook(kv, seen(9, 13));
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
      expect(session.get()).toEqual(seen(9, 13));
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

  describe("GM-8: an exit ending's Retry after a dawn save that storage refused", () => {
    test("the run's own last save is the dawn before the exit, the slot's an older one: Retry (retrySave) takes the run's, and lands on that dawn", () => {
      const kv = memoryKv();
      let full = false;
      const set = kv.setItem.bind(kv);
      kv.setItem = (k, v) => {
        if (full) throw new DOMException('full', 'QuotaExceededError');
        set(k, v);
      };
      const r = rig({ kv, book: seen(2) }), g = r.game; // no beats: the run is ended by hand
      r.tick(0);
      full = true; // from here storage refuses every write
      g.clock.jumpTo(night(3, CONFIG.NIGHT - 0.05));
      r.tick();
      r.tick(100); // the dawn of cycle 3: its save is the run's own, and storage's is still the New Game's
      expect([g.lastSave.cycle, loadSlot(kv, 3)?.cycle]).toEqual([3, 0]);
      (g as unknown as { endRun(n: ExitEndingNo, e: Ending): void }).endRun(2, { out: [], stayed: [], lost: [] });
      expect(r.ended[0]).toMatchObject({ endingNo: 2, retry: true });
      const save = retrySave(g.lastSave, () => loadSlot(kv, 3));
      expect(save).toBe(g.lastSave);
      g.stop();
      expect(rig({ save: save!, kv }).game.clock.timePoint()).toEqual({ day: 3, phase: 'dawn', t: 0 });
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

    test("with the stolen gun out the truck offers no use and no drive goes on, in every phase of its line: the trapped silence too, which holds neither the gun up nor the gates (NG-7)", () => {
      fakes.story.make = () => [gunLineBeat()];
      const r = rig(), g = r.game, b = r.ui.blackout;
      r.tick(0);
      g.clock.jumpTo({ day: 3, phase: 'day', t: 100 });
      r.tick();
      g.people.story.flags['m.drivelesson'] = 1; // you can drive
      filmed(r); // Mara's lines go up on the scene overlay's strip, which is DOM
      /** Stood down by her cab, in reach of it and facing it. */
      const byCab = (): void => void Object.assign(g.player, seatOf(g.truck.pose, 'driver'), { yaw: Math.PI / 2, pitch: 0 });
      const truckUse = (): boolean => (r.ui.use as Interaction | null)?.kind === 'truck';
      byCab();
      r.tick();
      expect(r.ui.use).toEqual(DRIVE); // before the gun is taken her cab offers the drive, as on any day

      // The gun taken: the block, with the gun up. Ivo shot with no way on, then Mara where he stood: the silence.
      g.cutscene.onDone!('gunTaken', false, []);
      r.tick();
      r.tick();
      expect(g.storySystem.rules()).toMatchObject({ armed: true, pace: 0 });
      for (const _who of ['ivo', 'mara']) {
        g.player.pitch = 0;
        r.input.next = { fire: true };
        r.tick(100);
        expect(b.active).toBe(true);
        b.finish();
        r.tick(100);
        r.tick(100);
      }
      expect(g.storySystem.rules()).toMatchObject({ armed: false, gatesHeld: false, pace: 0, holdNight: true, sleep: false });
      expect(r.endings).toEqual([]);

      // In reach of her cab through the silence: no use of hers, press as you may.
      byCab();
      for (let i = 0; i < 10; i++) {
        r.input.next = { interact: true };
        r.tick(100);
        expect([truckUse(), r.ui.use, g.truck.seated], `frame ${i}`).toEqual([false, null, false]);
      }
      // And a drive, were one going, ends where it is.
      const frame = { dt: 0, tp: g.clock.timePoint(), jumped: false, input: {}, player: g.player, target: null } as unknown as StepFrame;
      expect(g.truck.use(DRIVE, frame)).toBe(true);
      expect(g.truck.seated).toBe(true);
      r.input.next = { forward: 1 };
      r.tick(100);
      expect([g.truck.seated, g.truck.pose.speed]).toEqual([false, 0]);
      expect(b.active).toBe(false); // still the silence: the one cue has not come yet
    });

    test("a won exit is never lost to her gate trap's night death: from the right code at the live panel on, it kills nobody; before it, it is a catch as ever", () => {
      const atPanel = () => {
        const held = gates();
        const r = rig({ book: seen(10) }), g = r.game;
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
        kv, hooks: { onEnding: (n, day) => session.record(n, day), book: () => session.get(), onMovieSeen: (n) => session.movieSeen(n) },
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

    test('a final ending seen before (5), quit to the title half a second into its black: the book counts it', () => {
      const { r, b, cues, quit, stored } = bookRig(seen(5));
      cues.push({ kind: 'ending', n: 5 });
      r.tick();
      for (let i = 0; i < 5; i++) r.tick(100);
      expect([b.active, r.ended]).toEqual([true, []]); // still fading: the ending's own work has not come
      quit();
      expect(stored()[5]?.times).toBe(2);
    });

    test("the last bullet (6) the first time, quit under its black before the shot, so before its movie: it is in the book; left to run, its movie still plays, and it is counted once", () => {
      const gone = bookRig();
      gone.cues.push({ kind: 'lastBullet' });
      gone.r.tick();
      gone.r.tick(100);
      expect([gone.b.active, gone.g.storySystem.movies.pending]).toEqual([true, null]);
      gone.quit();
      expect(gone.stored()[6]).toMatchObject({ times: 1 });

      const { r, g, cues, stored, slot } = bookRig();
      filmed(r);
      cues.push({ kind: 'lastBullet' });
      r.tick();
      expect(stored()[6]).toMatchObject({ times: 1 });
      for (let i = 0; i < 60 && g.cutscene.playingId !== 'end6'; i++) r.tick(100); // the black, the shot, then its movie
      expect(g.cutscene.playingId).toBe('end6'); // the first-time rule holds: in the book already, and its movie plays
      watch(r);
      for (let i = 0; i < 10 && r.ended.length === 0; i++) r.tick(100);
      expect(r.ended.map((e) => [e.endingNo, e.first])).toEqual([[6, true]]);
      expect([stored()[6]?.times, slot()]).toEqual([1, null]);
    });

    test("an ending the story cues the first time (ordinary 13, final 20): in the book in that step, its movie pending; a quit in the movie keeps it", () => {
      for (const n of [13, 20] as const) {
        const { r, g, cues, quit, stored } = bookRig();
        vi.spyOn(g.cutscene, 'play').mockImplementation(() => {});
        cues.push({ kind: 'ending', n, site: { heart: heartSpot(), burrow: burrowStart() } });
        r.tick();
        expect([g.storySystem.movies.pending, stored()[n]?.times], `ending ${n}`).toEqual([n, 1]);
        quit();
        expect(stored()[n], `ending ${n}`).toMatchObject({ times: 1 });
      }
    });

    describe('NG-2: the movie is owed until it has ended (spec 10.1.5: "The movie plays in full only the first time")', () => {
      const SITE: SceneSite = { heart: heartSpot(), burrow: burrowStart() };
      /** Ending `n` cued in a run on `kv`'s book, and stepped until its movie plays, or two seconds on. */
      const reach = (n: 13 | 20, kv: ReturnType<typeof memoryKv>, had: EndingsBook = {}) => {
        const c = bookRig(had, kv), p = c.g.player;
        filmed(c.r);
        // Each as its own beat cues it: 13 where the ground gave (beats/home), 20 at the heart.
        c.cues.push({ kind: 'ending', n, site: n === 13 ? { site: { x: p.x, z: p.z, yaw: p.yaw }, burrow: burrowStart() } : SITE });
        c.r.tick();
        for (let i = 0; i < 20 && c.g.storySystem.movies.pending === n && c.g.cutscene.playingId !== `end${n}`; i++) c.r.tick(100);
        return c;
      };
      /** A movie watched to its end, on the scene's own pause. */
      const watched = (r: ReturnType<typeof rig>): void => {
        r.control.pause = 'scene';
        for (let i = 0; i < 600 && r.game.cutscene.filming(); i++) r.tick(100);
        expect(r.game.cutscene.filming()).toBe(false);
        r.control.pause = null;
      };
      const owed = (book: EndingsBook, n: EndingNo): boolean => book[n]?.movieOwed === true;

      for (const n of [13, 20] as const) {
        test(`ending ${n} the first time, the tab closed a second into its movie: reached again its movie plays, from its start and in full; once it has ended there is none`, () => {
          const kv = memoryKv();
          const first = reach(n, kv);
          expect(first.g.cutscene.playingId).toBe(`end${n}`);
          for (let i = 0; i < 10; i++) first.r.tick(100);
          expect(first.g.cutscene.filming()).toBe(true);
          first.quit(); // the tab closed, or killed: nothing more is written
          expect([first.stored()[n]?.times, owed(first.stored(), n)]).toEqual([1, true]);

          const again = reach(n, kv);
          expect(again.g.cutscene.playingId).toBe(`end${n}`);
          expect(again.g.cutscene.sceneTime()).toBeLessThan(0.2); // from its start
          expect([again.stored()[n]?.times, owed(again.stored(), n)]).toEqual([2, true]); // counted, and owed until it ends
          watched(again.r);
          expect([again.stored()[n]?.times, owed(again.stored(), n), 'movieOwed' in again.stored()[n]!]).toEqual([2, false, false]);
          for (let i = 0; i < 80 && again.r.deaths.length === 0 && again.r.ended.length === 0; i++) again.r.tick(100);
          // Reached and movie seen are two things: the ending goes on as one reached before does, on the end screen
          // (20) or with the reload (13), and its card is the short one.
          expect([...again.r.ended.map((e) => e.first), ...again.r.deathEndings.map((e) => e?.first)]).toEqual([false]);
          again.g.stop();

          const third = reach(n, kv);
          expect([third.g.storySystem.movies.pending, third.g.cutscene.playingId, third.stored()[n]]).toEqual([null, null, { firstDay: first.stored()[n]!.firstDay, times: 3 }]);
          third.g.stop();
        });
      }

      test('a first movie skipped is seen, as one watched is: Esc held ends it, and the book owes nothing', () => {
        const kv = memoryKv();
        const { r, g, stored } = reach(13, kv);
        expect([g.cutscene.playingId, owed(stored(), 13)]).toEqual(['end13', true]);
        r.control.pause = 'scene';
        for (let held = 0; held < 100 && g.cutscene.filming(); held++) {
          r.input.next = { skipHeld: true };
          r.tick(100);
        }
        expect(g.cutscene.filming()).toBe(false);
        expect(stored()[13]).toEqual({ firstDay: stored()[13]!.firstDay, times: 1 });
        g.stop();
        const next = reach(13, kv);
        expect([next.g.storySystem.movies.pending, next.g.cutscene.playingId]).toEqual([null, null]);
        next.g.stop();
      });

      test('an old book, from before the flag: its endings have had their movies, and are stored as they always were', () => {
        const kv = memoryKv();
        kv.setItem(ENDINGS_KEY, JSON.stringify({ 13: { firstDay: 4, times: 1 }, 20: { firstDay: 9, times: 2 } }));
        const { r, g, stored } = reach(13, kv);
        expect([g.storySystem.movies.pending, g.cutscene.playingId]).toEqual([null, null]);
        expect(stored()).toEqual({ 13: { firstDay: 4, times: 2 }, 20: { firstDay: 9, times: 2 } });
        for (let i = 0; i < 80 && r.deaths.length === 0; i++) r.tick(100);
        expect(r.deathEndings.map((e) => e?.first)).toEqual([false]); // the short card
        expect(JSON.parse(kv.getItem(ENDINGS_KEY)!)).toEqual({ 13: { firstDay: 4, times: 2 }, 20: { firstDay: 9, times: 2 } });
      });

      test("the last bullet's movie given up unplayed (it could not be placed) is still owed: the ending goes on, and the movie is for the next time", () => {
        const kv = memoryKv();
        const { r, g, cues, stored } = bookRig({}, kv);
        filmed(r);
        vi.spyOn(g.cutscene, 'startNext').mockImplementation(() => {}); // held back: it never starts
        cues.push({ kind: 'lastBullet' });
        r.tick();
        for (let i = 0; i < 80 && r.ended.length === 0; i++) r.tick(100);
        expect(r.ended.map((e) => e.endingNo)).toEqual([6]);
        expect([stored()[6]?.times, stored()[6]?.movieOwed]).toEqual([1, true]);
      });
    });

    test("an ending that waits for the story's cut to lift (the gun line's last bullet into Ivo: cut, then ending 9) is in the book while it waits", () => {
      const { r, g, b, cues, quit, stored } = bookRig(seen(9));
      cues.push({ kind: 'cut' }, { kind: 'ending', n: 9 });
      r.tick();
      r.tick(100);
      expect([b.active, g.run.status, stored()[9]?.times]).toEqual([true, 'playing', 2]);
      quit();
      expect(stored()[9]?.times).toBe(2);
    });

    test('the catch and an exit ending, seen before: counted when reached and once only, through the fade, the reload or the end screen', () => {
      const died = bookRig(seen(10));
      died.g.truck.host.die();
      expect(died.stored()[10]?.times).toBe(2);
      toItsEnd(died.r);
      expect([died.stored()[10]?.times, died.r.deaths.length]).toEqual([2, 1]);
      died.g.stop();
      const won = bookRig(seen(2));
      won.cues.push({ kind: 'end', n: 2, ending: { out: [], stayed: [], lost: [] } });
      won.r.tick();
      for (let i = 0; i < 5; i++) won.r.tick(100);
      expect([won.stored()[2]?.times, won.r.ended.map((e) => [e.endingNo, e.first])]).toEqual([2, [[2, false]]]);
    });
  });

  describe("a scene and the run's end", () => {
    test('a scene asked for in the step a run is won never starts over the end screen: not in that step, and not after it', () => {
      const filmable = () => {
        const c = cueRig(); // ending 2 is in the book: the exit's end is the end screen at once
        Object.assign(c.g.view, { placeCamera() {}, dimLights() {} });
        vi.spyOn(c.g.cutscene, 'draw').mockImplementation(() => {});
        return c;
      };
      // The scene alone starts at the end of its step. (nameFlash needs only the player's anchor, which a run always has.)
      const calm = filmable();
      calm.cues.push({ kind: 'scene', id: 'nameFlash' });
      calm.r.tick();
      expect(calm.g.cutscene.filming()).toBe(true);
      calm.g.stop(); // its frames off the shared queue
      const { r, g, cues } = filmable();
      const started = vi.fn();
      g.cutscene.onStart = started;
      cues.push({ kind: 'scene', id: 'nameFlash' }, { kind: 'end', n: 2, ending: { out: [], stayed: [], lost: [] } });
      r.tick();
      expect([g.run.status, r.ended.length]).toEqual(['won', 1]);
      expect(g.cutscene.filming()).toBe(false);
      for (let i = 0; i < 10; i++) r.tick(100);
      expect([g.cutscene.filming(), started.mock.calls.length]).toEqual([false, 0]);
    });
  });
});

describe('stage 10, Task 9: the player walks the burrow below', () => {
  /**
   * The burrow's beat alone (or `make`'s beats), on a run in play by day (100 s into `day`), with ending 13 in the book
   * and Pell's memory back, so the mouth is open. `down` goes down there with a Use, as a player does. The scene kit's
   * camera is stood in for (filmed): the truck's chase view and any scene need it.
   */
  const burrowRig = (make: () => unknown[] = () => [burrowBeat(newDeep(), () => null)], save?: SaveData, day = 3) => {
    fakes.story.make = make;
    const r = rig({ book: seen(13), save }), g = r.game;
    filmed(r);
    setFlag(g.people, mission(memoryId('pell')), 1);
    r.tick(0);
    g.clock.jumpTo({ day, phase: 'day', t: 100 });
    r.tick();
    const down = (): void => {
      const mouth = mouthAt(g.world);
      Object.assign(g.player, { x: mouth.x, z: mouth.z, yaw: mouth.yaw });
      r.tick(100);
      expect(r.ui.use).toMatchObject({ kind: 'story', use: 'goDown', prompt: GO_DOWN_ROOTS.prompt });
      r.input.next = { interact: true };
      r.tick(100);
      expect([g.player.x, g.player.z, g.player.yaw]).toEqual([burrowStart().x, burrowStart().z, burrowStart().yaw]);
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
    const { g, down, walk } = burrowRig();
    down();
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

  test('below, none of the night\'s Husks above steps, the mini map is held (once, not afresh each frame) and the night is held; climbing back up gives all three back', () => {
    const { r, g, b, down } = burrowRig();
    down();
    g.clock.jumpTo(night(3, CONFIG.NIGHTS.riseAt + 1));
    r.tick(100);
    expect(g.night.husks.length).toBeGreaterThan(0); // the night's Husks rise above, as on any night
    const step = vi.spyOn(g.night, 'step'), holds = r.ui.holds.length, written = r.writes();
    for (let i = 0; i < 30; i++) r.tick(100);
    expect(step).not.toHaveBeenCalled();
    expect([r.ui.mapHeld, r.ui.holds.length]).toEqual([true, holds]);
    expect(g.storySystem.rules()).toMatchObject({ holdNight: true, sleep: false, lantern: true });
    g.clock.jumpTo(night(3, CONFIG.FINAL.holdAt - 1));
    for (let i = 0; i < 30; i++) r.tick(100);
    expect(g.clock.timePoint()).toEqual(night(3, CONFIG.FINAL.holdAt)); // no dawn comes below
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

  test('the whole story and every system below: down at the mouth with the real beats, fifty steps by night with the stick held, and nothing throws, ends or is saved', () => {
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
    expect([b.active, r.ended, r.endings, r.deaths, r.writes()]).toEqual([false, [], [], [], written]);
    expect(g.storySystem.rules()).toMatchObject({ holdNight: true, sleep: false });
    expect(r.ui.mapHeld).toBe(true);
  });
});

// ---- ending 14's climb (review finding A1) ----

describe("ending 14's climb (A1, spec 10.3: 'The climb itself is a short playable route that Kit shows you, at one fixed place on a wall.')", () => {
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

  test('from the foot to the ending: Use at her chalk is the first reach, the eye rises mark by mark with the player held on the wall, and the reach to the rim is ending 14 with its movie at the site', () => {
    const { r, g, b, eyes, press, meter, look, up, eye } = climbRig();
    const play = vi.spyOn(g.cutscene, 'play').mockImplementation(() => {});
    const day = hudDay(g.clock.timePoint()), written = r.writes();
    expect(r.ui.use).toEqual({ kind: 'story', use: 'climbWall', ...CLIMB }); // what the prompt and the touch Use button say
    expect([eye(), meter()]).toEqual([WALKING, null]);
    press();
    expect(r.endings).toEqual([]); // the first reach, and no ending
    expect(r.ui.toasts).toEqual([KIT_CHALK]);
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
    for (let i = 0; i < 12 && r.endings.length === 0; i++) r.tick(100);
    expect(r.endings).toEqual([{ n: 14, day }]);
    expect(play.mock.calls).toEqual([[{ id: 'end14', site: { site: climbSite(), garden: GARDEN_SPOT } }, true]]); // its movie, as the one Use had it
    expect(g.storySystem.movies.pending).toBe(14);
    // The eye never topped the wall (the live maze is never looked down on), and nothing was saved or lost on it.
    expect(Math.max(...eyes)).toBeCloseTo(CONFIG.WALL_H - ROUTE.eyeUnder, 6);
    expect(Math.max(...eyes)).toBeLessThan(CONFIG.WALL_H);
    expect([r.writes(), r.deaths, r.ended]).toEqual([written, [], []]);
    // The movie over: the black on the ending's title and the reload, as every ordinary ending.
    g.cutscene.onDone!('end14', false, []);
    expect([g.storySystem.movies.pending, b.active]).toEqual([null, true]);
    b.finish();
    expect([r.deathEndings, r.deaths]).toEqual([[{ n: 14, first: true }], [g.lastSave]]);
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
    expect([r.endings, r.deaths, r.ended, r.writes(), g.run.caught, g.run.status]).toEqual([[], [], [], written, caught, 'playing']);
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
    for (const how of ['fall', 'dusk'] as const) {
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
      if (how === 'dusk') g.clock.jumpTo({ day: 3, phase: 'dusk', t: 1 });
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

  test('dusk on the wall puts you at the foot, and from the truck\'s seat there is no way onto it', () => {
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
    expect([b.active, g.player.x, g.player.z, g.storySystem.rules().perch]).toEqual([true, site.x, site.z, undefined]);
    b.finish();
    r.tick(100);
    expect([r.ui.use, r.endings, r.deaths]).toEqual([null, [], []]); // no route at dusk
  });
});
