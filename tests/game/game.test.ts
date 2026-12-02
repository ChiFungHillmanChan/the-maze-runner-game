import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import type { MusicFrame } from '../../src/audio/musicDirector';
import { PieceLoader, armWhenReady } from '../../src/audio/musicLoader';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { loadSlot, type KV, type PlayerBody, type SaveData, type Settings } from '../../src/core/save';
import { SECTOR_OF_CELL, isYard } from '../../src/core/sectors';
import { Game, MUSIC_ARM_AFTER, type GameOptions } from '../../src/game/Game';
import type { UiRun } from '../../src/game/gameUi';
import { ARM, ChaseRig, PIVOT_Y, blendCam, handPoint, lookNearChase, wideFov } from '../../src/game/chase';
import { FOLIAGE_SEE } from '../../src/render/base/trees';
import { liveBoxSource } from '../../src/game/collision';
import type { InputFrame } from '../../src/game/input';
import { COMPILE_DEADLINE_MS, PeopleSystem } from '../../src/game/people';
import { LOOK_RATE, MAX_PITCH } from '../../src/game/player';
import { RunnerSystem } from '../../src/game/runner';
import { startSave, type FlowEvent } from '../../src/game/runFlow';
import type { RunSystem, StepFrame } from '../../src/game/system';
import type { BoardView } from '../../src/people/board';
import { diedOn, isAlive } from '../../src/people/lives';
import { placeSpot, type Spot } from '../../src/people/places';
import { becomeRunner, grantForecast } from '../../src/people/runner';
import { CHART_BOARD } from '../../src/people/runnerPlaces';
import { hasFlag, setFlag } from '../../src/people/state';
import type { Beat, Ending, PropView, SceneSite, StoryInput, StoryRules } from '../../src/story/beat';
import { mission, type MissionId, type SceneId } from '../../src/story/ids';
import type { SceneFrame } from '../../src/story/scene';
import { sceneFor } from '../../src/story/scenes/index';
import { newStory } from '../../src/story/state';
import { loadGraphics, presetValues, type Preset } from '../../src/render/gfx/settings';
import { boardLines } from '../../src/ui/chartBoard';
import { SIDE_UNIT, anchorOf, cellCenter, worldToCell } from '../../src/core/grid';
import { BASE_PROPS, BEDROLL_ANCHOR, toWorld } from '../../src/core/baseLayout';
import type { ExitProp } from '../../src/render/props';
import { skyAt } from '../../src/render/sky';
import { FootDust } from '../../src/render/footDust';
import type { FootRing } from '../../src/render/footfall';
import { WallDust } from '../../src/render/maze';
import type { RunSummary } from '../../src/ui/menus';
import { HUSK_POOL } from '../../src/game/nightFlow';
import { HUSK_H } from '../../src/render/husk/pure/frame';
import { HERD_NAME } from '../../src/render/husk/herd';
import { huskMaterials } from '../../src/render/husk/materials';
import { huskShape } from '../../src/render/husk/shape';
import { VIEW_FOV, disposeObjects, setChosenSource } from '../../src/render/scene';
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
  /** The fade: it holds its callback until a test lets the black come (finish). */
  class Blackout {
    active = false;
    private done: (() => void) | null = null;
    start(_seconds: number, done: () => void): void {
      this.active = true;
      this.done = done;
    }
    step(): void {}
    finish(): void {
      const done = this.done;
      this.done = null;
      this.active = false;
      done?.();
    }
  }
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
  class Ui {
    static last: Ui;
    readonly dialogue = new Panel();
    readonly board = new Board();
    readonly blackout = new Blackout();
    readonly touchSource = { engaged: true, release() {}, show() {}, setUse() {}, setCrouched() {} };
    readonly journal = {
      isOpen: false, drawing: false, marks: [] as number[][], tab: 'map', setMarks() {}, onMarksChanged: (_s: unknown) => {}, close() {},
      onPenDone: (_h: unknown) => {},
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
    /** The duty board's panel (GameUi.openDutyBoard): the words it was last opened on. */
    dutyRead: unknown = null;
    openDutyBoard(words: unknown): void {
      this.dutyRead = words;
    }
    openBoard(view: BoardView, tp: TimePoint): void {
      this.board.open(boardLines(view, tp, this.run.world));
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
    readonly host: { drawGate?: (now: number) => boolean };
    constructor(host: { drawGate?: (now: number) => boolean }) {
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
    freeLock(): void {}
    requestLock(): void {}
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
  return { Ui, Input, Control, Overlay, Names, freed, story, kits };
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

vi.mock('../../src/game/gameUi', async (orig) => ({ ...(await orig<object>()), GameUi: fakes.Ui }));
vi.mock('../../src/game/input', async (orig) => ({ ...(await orig<object>()), Input: fakes.Input }));
vi.mock('../../src/game/runControl', () => ({ RunControl: fakes.Control }));
vi.mock('../../src/ui/debug', async (orig) => ({ ...(await orig<object>()), DebugOverlay: fakes.Overlay }));
vi.mock('../../src/audio/soundscape', async (orig) => ({
  ...(await orig<object>()),
  Soundscape: class { update(): void {} stop(): void {} },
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

const SETTINGS: Settings = { sensitivity: 1, invertY: false, volume: 0, quality: 'low', guideTrail: true, musicOn: true, music: 0.5, view: 'first' };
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
  armMusic?: () => boolean; body?: PlayerBody; settings?: Settings;
} = {}) {
  const kv = over.kv ?? memoryKv();
  /** What the session heard: each end's summary, and the save each death handed it to reload. */
  const ended: RunSummary[] = [], deaths: SaveData[] = [];
  const writes = (): number => kv.writes;
  const own = {
    capabilities: { getMaxAnisotropy: () => 1 }, domElement: { ownerDocument: {} }, compile() {}, render() {},
    info: { render: { calls: 0, triangles: 0 } }, compiled: 0,
    /**
     * At each compile: whether the scene held the cage's car, a bed's mesh and the goats (the late meshes, jank-yard), and
     * the guide's trail (its root, which must be in from the first compile: guide review I2).
     */
    compiledWith: [] as { cageCar: boolean; bed: boolean; goats: boolean; trail: boolean }[],
    compileAsync(scene: THREE.Object3D): Promise<void> {
      this.compiled++;
      const beds = scene.getObjectByName('beds');
      this.compiledWith.push({
        cageCar: scene.getObjectByName('cageCar') !== undefined, goats: scene.getObjectByName('goats') !== undefined,
        bed: beds !== undefined && beds.children.some((o) => (o as THREE.Mesh).isMesh),
        trail: scene.getObjectByName('guideTrail') !== undefined,
      });
      return Promise.resolve();
    },
  };
  const renderer = (over.renderer ?? own) as typeof own; // tests/render's stand-in, for the real scene kit
  const graphics = (over.graphics ?? fakeGraphics()) as ReturnType<typeof fakeGraphics>; // or the session's own
  const audio = over.audio ?? new Proxy({}, { get: () => () => {} });
  const opts = {
    uiRoot: {}, renderer, audio, seed: 5, slot: 3, kv, save: over.save ?? null, body: over.body, settings: over.settings ?? SETTINGS, touch: false, graphics, characters: over.characters ?? new Promise(() => {}),
    music: over.music ?? { update() {}, stop() {} }, armMusic: over.armMusic ?? (() => true),
    hooks: { menuOpen: () => false, onPause() {}, onEnd: (e: RunSummary) => void ended.push(e), onDeath: (last: SaveData) => void deaths.push(last) },
  } as unknown as GameOptions;
  const game = new Game(opts);
  let now = 1000;
  /** One frame `ms` real milliseconds after the last (the first frame of a run has none). */
  const tick = (ms = 1000 / 60): void => {
    now += ms;
    frames.shift()?.(now);
  };
  game.start();
  return { game, tick, writes, kv, ui: fakes.Ui.last, control: fakes.Control.last, input: fakes.Input.last, graphics, renderer, ended, deaths };
}

const frames: FrameRequestCallback[] = [];
vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
vi.stubGlobal('cancelAnimationFrame', () => void frames.splice(0));
vi.stubGlobal('location', { search: '' });

afterEach(() => {
  frames.splice(0);
  fakes.freed.splice(0);
  fakes.story.make = null;
  fakes.Names.last = null;
  fakes.kits.made.splice(0);
  fakes.kits.finish = false;
  fakes.kits.throwOnDispose = false;
  fakes.kits.real = false;
  fakes.Input.fail = null;
});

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
  // The box query is the one call out that allocates, and it is that alone: liveBoxSource at the place asked.
  const query = source.slice(to, source.indexOf('\n  }\n', source.indexOf('private boxesAt(', to)));
  expect(query.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').trim().split('\n').map((l) => l.trim())).toEqual([
    'private boxesAt(tp: TimePoint, x: number, z: number): readonly WallBox[] {',
    'return liveBoxSource(this.world, tp, this.doors.corePose(), this.held)(x, z);',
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
    const own = g.systems.map((s) => vi.spyOn(s, 'dispose')); // the people, the duties, base life, the runner test, the cutscenes and the story
    expect(own).toHaveLength(6);
    g.systems.push(a.sys, broken, b.sys);
    expect(() => g.dispose()).toThrow('broken dispose'); // the first throw still surfaces, once all is freed
    expect(fakes.freed).toEqual(['input', 'control', 'b', 'broken', 'a', 'ui']);
    for (const d of own) expect(d).toHaveBeenCalledOnce(); // the systems before the broken one were freed too
    expect(frames).toEqual([]); // and the frames stopped
  });

  test("frees the Husks' herd after the systems, at the night's reset, before the scene goes; the next run draws on the session's Husk materials as they were", () => {
    const m = huskMaterials(), shape = huskShape(), parts = ['stone', 'root', 'core', 'halo'] as const;
    const mats: THREE.Material[] = [m.stone, m.root, m.core, m.halo, m.depth];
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
    expect(h2.meshes.map((x) => x.material)).toEqual([m.stone, m.root, m.core, m.halo]);
    h2.meshes.forEach((x, k) => expect(x.geometry.getAttribute('position'), parts[k]).toBe(shape[parts[k]].getAttribute('position')));
    // Its compileAll as at its start (Game's constructor runs one): every figure in the herd, on the session's materials.
    let atCompile: { count: number; materials: unknown[] } | null = null;
    next.renderer.compileAsync = function (this: { compiled: number }): Promise<void> {
      this.compiled++;
      atCompile = { count: h2.meshes[0].count, materials: h2.meshes.map((x) => x.material) };
      return Promise.resolve();
    };
    void (next.game as unknown as { compileAll(): Promise<unknown> }).compileAll();
    expect(atCompile).toEqual({ count: HUSK_POOL, materials: [m.stone, m.root, m.core, m.halo] });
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
      expect(r.renderer.compiledWith[0]).toEqual({ cageCar: false, bed: false, goats: false, trail: true });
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
  /** What the duty board says when read (DutySystem.use): the last toast. */
  const readDutyBoard = (r: ReturnType<typeof rig>): string | undefined => {
    r.game.duties.use({ kind: 'board' }, { tp: r.game.clock.timePoint() } as StepFrame);
    return r.ui.toasts.at(-1);
  };
  const RUNNER_BOARD = 'Runners run. Your zone is on the Chart House board.';

  test("the duty board's words are on the base's board from the first frames of play", () => {
    const r = rig(), g = r.game;
    r.tick(0);
    r.tick();
    const words = (g as unknown as { base: THREE.Object3D }).base.getObjectByName('baseWords') as unknown as { painter: { painted: string[] } };
    expect(words.painter.painted).toContain(`Day ${g.clock.timePoint().day}.`);
  });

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
      expect(press('Alt+T')).toBe('Runner test passed (debug)');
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
  const asRun = (g: Game) => g as unknown as { flow(e: FlowEvent): void; writeFinal(spot: Spot): void; endRun(e: Ending): void };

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
    const view = r.ui.storyView as { missions: { id: MissionId; done: boolean }[] };
    expect(view.missions.find((m) => m.id === 'place')).toMatchObject({ done: false }); // open, the gap and all
    expect(view.missions.find((m) => m.id === 'kill')).toMatchObject({ done: true });
    g.clock.jumpTo(night(5, CONFIG.NIGHT - 0.05));
    r.tick();
    const writes = r.writes();
    r.tick(100); // its next dawn saves, the migrated story with it
    expect(r.writes()).toBeGreaterThan(writes);
    expect(loadSlot(r.kv, 3)?.story).toEqual(g.story);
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
    // A Continue of it, with the story's own beats: no trailer and no arrival.
    g.stop();
    fakes.story.make = fakes.story.real;
    const c = rig({ save: start, kv: r.kv });
    const play = vi.spyOn(c.game.cutscene, 'play');
    for (let i = 0; i < 20; i++) c.tick();
    expect(play.mock.calls.map(([call]) => call.id)).not.toContain('trailer');
    expect(play.mock.calls.map(([call]) => call.id)).not.toContain('arrival');
    expect(c.game.cutscene.filming()).toBe(false);
  });

  test('a New Game opens on black: each frame drawn before the trailer starts is black, in both views; the trailer then starts and plays; a save past it, or one marked past it before its first frame (the dev pages), is never black (R15)', { timeout: 20_000 }, async () => {
    fakes.story.make = fakes.story.real; // the story as in real play
    /** What each frame drawn shows over the world: the scene overlay's fade at 1 is black, the trailer's own frames are its. */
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
      // Play: the trailer is cued on the first step and starts at its end, so this frame is its first, on its own black.
      r.control.pause = null;
      r.tick();
      expect(g.cutscene.playingId, view).toBe('trailer');
      expect(seen.slice(10), view).toEqual(['scene black']);
      // It plays to its end, watched not skipped, the black lifting off the shaft as its own fade says; then the arrival.
      const ended = vi.fn();
      const done = g.cutscene.onDone!;
      g.cutscene.onDone = (id, skipped, at) => {
        if (id === 'trailer') ended(skipped);
        done(id, skipped, at);
      };
      let n = 0, reached = 0;
      while (g.cutscene.playingId === 'trailer' && n++ < 1200) {
        reached = g.cutscene.sceneTime()!;
        r.tick();
      }
      expect(ended, view).toHaveBeenCalledExactlyOnceWith(false);
      expect(reached, view).toBeGreaterThan(sceneFor('trailer').length - 0.05);
      const filmed = seen.slice(11, 10 + n); // the last tick is the hand-back's first frame, under the black it hands back
      expect(filmed.every((s) => s.startsWith('scene')), view).toBe(true);
      expect(filmed.filter((s) => s === 'scene').length, view).toBeGreaterThan(400);
      g.stop();
    }
    // A save past the trailer: never black, paused or playing, and nothing films.
    const past = startSave(5);
    setFlag(past.people, mission('trailer'), 1);
    const c = rig({ save: past }), seenC = watch(c.game);
    c.control.pause = 'focus';
    c.tick(0);
    for (let i = 0; i < 9; i++) c.tick();
    c.control.pause = null;
    for (let i = 0; i < 30; i++) c.tick();
    expect(c.game.cutscene.filming()).toBe(false);
    expect(seenC).toEqual(Array(40).fill('world'));
    c.game.stop();
    // A New Game marked past the trailer before its first frame, as dev/shots' prepare and dev/bench's prepareBench do.
    const d = rig(), seenD = watch(d.game);
    setFlag(d.game.people, mission('trailer'), 1);
    d.control.pause = 'focus';
    d.tick(0);
    for (let i = 0; i < 9; i++) d.tick();
    d.control.pause = null;
    for (let i = 0; i < 30; i++) d.tick();
    expect(d.game.cutscene.playingId).toBeNull();
    expect(seenD).toEqual(Array(40).fill('world'));
  });

  test('under the opening\'s black no panel opens and nothing is used: Tab, the pen and E at the Chart House board on the first step of a New Game leave the journal, the pen and the board shut, and the trailer starts; past the trailer the same presses open them (R17)', { timeout: 20_000 }, () => {
    fakes.story.make = fakes.story.real; // the story as in real play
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
    // Tab and the pen on the first step of play: the black is up, so neither opens, and the trailer starts at its end.
    const a = atBoard();
    firstStep(a.r, { journal: true, pen: true });
    expect(a.toggle).not.toHaveBeenCalled();
    expect(a.r.ui.journal.isOpen).toBe(false);
    expect(a.pen).not.toHaveBeenCalled();
    expect(a.r.game.cutscene.playingId).toBe('trailer');
    a.r.game.stop();
    // E at the board on the first step: nothing is offered under the black, so the board stays shut.
    const b = atBoard();
    firstStep(b.r, { interact: true });
    expect(b.r.ui.board.isOpen).toBe(false);
    expect(b.r.ui.use).toBeNull();
    expect(b.r.game.cutscene.playingId).toBe('trailer');
    b.r.game.stop();
    // Past the trailer there is no black: the same presses open the journal and the pen, and E reads the board.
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

  test("the final run's save goes to the slot and is the run's latest; the end clears the slot and ends the run won", () => {
    const r = rig(), g = r.game;
    r.tick(0);
    g.clock.jumpTo({ day: 41, phase: 'day', t: 200 });
    r.tick();
    const spot = placeSpot('campfire', 0);
    asRun(g).writeFinal(spot);
    expect(g.lastSave).toMatchObject({ cycle: 41, resume: 'dusk', pos: { x: spot.x, z: spot.z, yaw: spot.yaw } });
    expect(loadSlot(r.kv, 3)).toMatchObject({ cycle: 41, resume: 'dusk' });
    expect(g.lastSave.story).toEqual(g.story);
    asRun(g).endRun({ out: ['rook'], stayed: [], lost: [] });
    expect(g.run.status).toBe('won');
    expect(loadSlot(r.kv, 3)).toBeNull();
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
  const asRun = (g: Game) => g as unknown as { flow(e: FlowEvent): void; writeFinal(spot: Spot): void; endRun(e: Ending): void; exitProp: ExitProp };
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

  test("the roll call: the story's end carries its ending to the session's end screen (P4-PF8)", () => {
    const r = rig(), g = r.game;
    r.tick(0);
    const ending: Ending = { out: ['rook', 'mara'], stayed: ['pell'], lost: ['kit'] };
    asRun(g).endRun(ending);
    expect(r.ended).toHaveLength(1);
    expect(r.ended[0]).toMatchObject({ won: true, ending });
  });

  test("a death in the final run wakes on the council's evening, at the dusk and the spot the run began from (P4-PF7)", () => {
    const r = rig(), g = r.game;
    r.tick(0);
    g.clock.jumpTo({ day: 41, phase: 'dusk', t: 0.5 });
    r.tick();
    const spot = placeSpot('campfire', 0);
    asRun(g).writeFinal(spot);
    g.clock.jumpTo(night(41, 90));
    r.tick();
    asRun(g).flow({ kind: 'caught', night: 41 }); // the fade after a catch is black
    const last = r.deaths.at(-1)!;
    expect(last).toMatchObject({ cycle: 41, resume: 'dusk' });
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
    vi.spyOn(g.cutscene, 'playingId', 'get').mockReturnValue('arrival');
    r.tick();
    expect(d.frames.at(-1)).toMatchObject({ talking: false, cutscene: true });
  });

  test("the run's end stops the director, and no frame reaches it after; a death's reload (dispose) stops it too", () => {
    const d = director(), r = rig({ music: d }), g = r.game;
    r.tick(0);
    r.tick();
    expect(d.stops).toBe(0);
    (g as unknown as { endRun(e: Ending): void }).endRun({ out: [], stayed: [], lost: [] }); // won: the end screen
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
    /** The work and its moment the figure was last given, whether it carries, and the facing. */
    const given = (): unknown[] => update.mock.calls.at(-1)!.slice(7, 9);
    const carrying = (): unknown => update.mock.calls.at(-1)![9];
    const faced = (): number => update.mock.calls.at(-1)![3];
    r.tick(0);
    r.tick();
    expect(given()).toEqual([null, 0]); // no task: nothing, as it ever was
    expect(faced()).toBe(0);
    // Something in your hand (the duty's carried, R8), drawn there (R34): the figure is told, for its carry gaits; with
    // no model of it in hand (the props not in, or none of it), not; put down, not.
    expect(carrying()).toBe(false);
    const carried = vi.spyOn(g.duties, 'carried', 'get').mockReturnValue('bowl');
    r.tick();
    expect(g.heldThings.has('bowl')).toBe(false); // no props file in this run
    expect(carrying()).toBe(false);
    const has = vi.spyOn(g.heldThings, 'has').mockImplementation((id) => id === 'bowl');
    r.tick();
    expect(carrying()).toBe(true);
    expect(has).toHaveBeenLastCalledWith('bowl');
    carried.mockReturnValue('seedBag');
    r.tick();
    expect(carrying()).toBe(false);
    carried.mockReturnValue(null);
    r.tick();
    expect(carrying()).toBe(false);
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

  test('a New Game in third person waits black for your body before the trailer starts; past the deadline it starts without; in first person nothing waits (R27)', { timeout: 20_000 }, async () => {
    fakes.story.make = fakes.story.real; // the story as in real play: the trailer opens a New Game
    /** What each frame drawn shows over the world: the overlay's fade at 1 is black; and whether the trailer plays. */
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
    // A slow kit: the trailer is cued on the first step, and waits; every frame black, nothing opens under it (R17).
    const kit = slowKit();
    const slow = await thirdRun({ characters: kit.characters, ready: false }), seen = watch(slow.g);
    play(slow.r, 30);
    expect(slow.g.cutscene.playingId).toBeNull();
    expect(slow.g.cutscene.openingBlack).toBe(true);
    expect(seen).toEqual(Array(32).fill('black'));
    // The body in: the trailer starts on the next step, on its own black, and films you in it.
    await kit.land();
    slow.ready.mockReturnValue(true);
    slow.r.tick();
    expect(slow.g.cutscene.playingId).toBe('trailer');
    expect(seen.at(-1)).toBe('scene black');
    for (let i = 0; i < 5; i++) slow.r.tick();
    expect(bodyShown(slow.g)).toBe(true);
    slow.g.stop();
    // A kit that never comes: black until the deadline, then the trailer starts, filmed first person.
    const never = await thirdRun({ characters: new Promise(() => {}) }), seenNever = watch(never.g);
    play(never.r, 9, 1000);
    expect(never.g.cutscene.playingId).toBeNull();
    expect(seenNever.every((s) => s === 'black')).toBe(true);
    never.r.tick(1000);
    never.r.tick();
    expect(never.g.cutscene.playingId).toBe('trailer');
    never.r.tick();
    expect(bodyShown(never.g)).toBe(false); // filmed first person: no body
    expect(never.hands.at(-1)).toBeNull(); // the lantern back on the camera since the deadline
    never.g.stop();
    // First person with a slow kit: the trailer starts on the first step of play, as ever.
    const first = await thirdRun({ view: 'first', characters: new Promise(() => {}) }), seenFirst = watch(first.g);
    play(first.r, 1);
    expect(first.g.cutscene.playingId).toBe('trailer');
    expect(seenFirst).toEqual(['black', 'black', 'scene black']);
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
    // From the eye (1.7 m), not the camera: the talker's eyes, their face 0.2 m nearer than their feet.
    const along = Math.max(Math.hypot(pose.x - at.x, pose.z - at.z) - 0.2, 0.2);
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
  async function sceneRun(view: Settings['view'], id: SceneId, site?: SceneSite | ((at: { x: number; z: number }) => SceneSite), yaw = 0.4, after = 50) {
    const run = await openRun(yaw, { view });
    run.r.tick(0);
    for (let i = 0; i < 5; i++) run.r.tick();
    const shots = filmed(run.g);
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
    // The trailer's own third camera: as it is, at the widened fov.
    const trailer = await openRun(0, { aspect });
    trailer.r.tick(0);
    trailer.r.tick();
    const own = filmed(trailer.g);
    const at0 = trailer.cams.length;
    trailer.g.cutscene.play({ id: 'trailer' });
    for (let i = 0; i < 30; i++) {
      trailer.r.tick();
      expect(trailer.cams[at0 + i], `frame ${i}`).toEqual({ ...own[i].third!, fov: wideFov(own[i].third!.fov, aspect) });
    }
    trailer.g.stop();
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

  test('the opening in third person: from the trailer\'s end through the hand-back to the arrival\'s first steps you stand, idle\'s weight 1, never a jog (M2)', { timeout: 20_000 }, async () => {
    fakes.story.make = fakes.story.real; // the story as in real play: the trailer, then the arrival
    for (const hz of [60, 120, 144]) {
      const { r, g } = await thirdRun();
      const host = g as unknown as { showScene(): void; hideScene(): void; handBackFade(): void };
      for (const m of ['showScene', 'hideScene', 'handBackFade'] as const) vi.spyOn(host, m).mockImplementation(() => {}); // the overlay (DOM) aside
      r.control.pause = 'focus';
      r.tick(0);
      r.tick();
      r.control.pause = null;
      r.tick();
      expect(g.cutscene.playingId).toBe('trailer');
      const seen: { id: string | null; t: number; shown: boolean; w: { idle: number; walk: number; jog: number }; x: number; z: number }[] = [];
      for (let n = 0; n < 60 * hz && !(g.cutscene.playingId === 'arrival' && g.cutscene.sceneTime()! > 2.4); n++) {
        r.tick(1000 / hz);
        const root = g.you.children.find((o) => o !== g.you.faces.mesh)!;
        seen.push({ id: g.cutscene.playingId, t: g.cutscene.sceneTime() ?? -1, shown: bodyShown(g), w: gaitWeights(g), x: root.position.x, z: root.position.z });
      }
      const into = seen.findIndex((s) => s.id === 'arrival');
      expect(into, `${hz} Hz`).toBeGreaterThan(0);
      // The seam: the trailer's last half second, every frame between, and the arrival's first 2.4 s, where you stand in the car.
      const seam = seen.slice(Math.max(0, into - 1 - hz / 2)); // the trailer runs up to the hand-back before `into`
      expect(seam.length, `${hz} Hz`).toBeGreaterThan(2.4 * hz);
      for (const [i, s] of seam.entries()) if (s.shown) expect(s.w, `${hz} Hz, seam frame ${i} (${s.id} ${s.t.toFixed(3)})`).toEqual({ idle: 1, walk: 0, jog: 0 });
      expect(seam.filter((s) => s.shown).length, `${hz} Hz`).toBeGreaterThan(2 * hz);
      g.stop();
    }
  });

  test('the opening\'s trailer hands on to the arrival with every frame between black, in both views; a lone scene hands back as ever (R25)', { timeout: 20_000 }, async () => {
    fakes.story.make = fakes.story.real; // the story as in real play: the arrival is cued as the trailer ends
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
      for (let n = 0; n < 3000 && !(g.cutscene.playingId === 'arrival' && g.cutscene.sceneTime()! > 0.5); n++) r.tick();
      expect(g.cutscene.playingId, view).toBe('arrival');
      // From the black before it, through the trailer, the frame between and into the arrival: never the play view.
      const from = seen.indexOf('trailer'), to = seen.indexOf('arrival');
      expect([from, to].every((i) => i > 0), view).toBe(true);
      expect(seen.slice(0, to + 10).filter((s) => s === 'play'), view).toEqual([]);
      expect(seen.slice(from, to).filter((s) => s !== 'trailer'), view).toEqual(['black']); // the one frame between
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

  test('an Esc skip of the trailer, its lost pointer lock pausing the frames after it ends, keeps the black under the pause until the arrival starts, in both views (R25, B)', { timeout: 20_000 }, async () => {
    fakes.story.make = fakes.story.real; // the story as in real play: the arrival is cued on the step after the trailer ends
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
      for (let n = 0; n < 600 && g.cutscene.playingId !== 'trailer'; n++) r.tick();
      expect(g.cutscene.playingId, view).toBe('trailer');
      for (let i = 0; i < 60; i++) r.tick(); // a second in
      // Esc held to skip it: it ends on this frame, drawn black.
      let held = 0;
      while (g.cutscene.playingId === 'trailer' && held < 120) {
        r.input.next = { skipHeld: true };
        r.tick();
        held++;
      }
      expect([g.cutscene.playingId, g.cutscene.lastSkipped], view).toEqual([null, true]);
      const end = seen.length - 1;
      // The pointer lock lost to that Esc: the next frames are paused, so no step of play cues the arrival.
      r.control.pause = 'focus';
      for (let i = 0; i < 10; i++) r.tick();
      r.control.pause = null;
      r.tick(); // the click back in: the step cues the arrival, and it starts
      expect(seen.slice(end), view).toEqual([...Array(11).fill('black'), 'arrival']);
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
    // The trailer's third track: your figure's head (its eye over its feet), plus past.
    const trailer = await openRun(0);
    trailer.r.tick(0);
    trailer.r.tick();
    const shots = filmed(trailer.g);
    trailer.g.cutscene.play({ id: 'trailer' });
    for (let i = 0; i < 30; i++) {
      trailer.r.tick();
      const you = shots.at(-1)!.you!;
      expect(see(), `frame ${i}`).toBeCloseTo(off(trailer.cams.at(-1)!, you.x, you.y + EYE, you.z) + past, 9);
    }
    // A run stopped from a third-person frame (Settings' "Test again" stops it, and the graphics test draws the same
    // foliage) leaves no fade behind (re-review 3).
    expect(see()).toBeGreaterThan(1);
    trailer.g.stop();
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

  test('the trailer films its own third camera as it is, with you shown on the car floor', async () => {
    const { r, g, cams, hands } = await openRun();
    r.tick(0);
    r.tick();
    const shots = filmed(g);
    const from = { cams: cams.length, hands: hands.length };
    const hand = { x: 0, y: 0, z: 0 };
    g.cutscene.play({ id: 'trailer' });
    for (let i = 0; i < 3000; i++) {
      r.tick();
      if (!g.cutscene.filming()) break;
      const shot = shots[i], you = shot.you!; // the trailer's third track has you
      expect(shot.third).not.toBeNull();
      expect(cams[from.cams + i], `frame ${i}`).toEqual(shot.third);
      expect(hands[from.hands + i], `frame ${i}`).toEqual(handPoint(you.x, you.y, you.z, you.yaw, hand));
      expect(bodyShown(g), `frame ${i}`).toBe(true);
      expect(rootOf(g).position.toArray(), `frame ${i}`).toEqual([you.x, you.y, you.z]);
    }
    expect(g.cutscene.filming()).toBe(false);
    expect(shots.length).toBeGreaterThan(500);
    // You ride up from the bottom of the shaft to the ground, on the car's floor.
    expect(shots[0].you!.y).toBeLessThan(-39);
    expect(shots.at(-1)!.you!.y).toBeGreaterThan(0);
    expect(shots.at(-1)!.you!.y).toBeLessThan(0.5);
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

  test('the way out of a scene eases only from a last camera near you: finalStart, filmed as written and ending at a gate across the base, cuts to the chase as a skip does; so does a third track ending past the chase\'s arm (R30)', { timeout: 20_000 }, async () => {
    // finalStart has no endAt: you stay where you stood, and its last camera is at the gate, 20 m off.
    const { r, g, cams, at } = await openRun(0.4);
    r.tick(0);
    r.tick();
    const shots = filmed(g);
    g.cutscene.play({ id: 'finalStart', site: { gate: { x: at.x + 20, z: at.z, yaw: -Math.PI / 2 } } });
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

  test('the arrival watched to its end eases out of its last key, the talk\'s two-shot within the chase\'s arm, into Rook\'s talk: no cut (R30)', { timeout: 30_000 }, async () => {
    fakes.story.make = fakes.story.real; // the story as in real play: Rook's talk is cued as the arrival ends
    const { r, g, cams } = await thirdRun({ view: 'third' });
    const host = g as unknown as { showScene(): void; hideScene(): void; handBackFade(l: number): void };
    for (const m of ['showScene', 'hideScene', 'handBackFade'] as const) vi.spyOn(host, m).mockImplementation(() => {}); // the overlay (DOM) aside
    r.control.pause = 'focus';
    r.tick(0);
    r.tick();
    r.control.pause = null;
    for (let n = 0; n < 600 && g.cutscene.playingId !== 'trailer'; n++) r.tick();
    for (let held = 0; g.cutscene.playingId === 'trailer' && held < 120; held++) {
      r.input.next = { skipHeld: true };
      r.tick();
    }
    for (let n = 0; n < 600 && g.cutscene.playingId !== 'arrival'; n++) r.tick();
    expect(g.cutscene.playingId).toBe('arrival');
    for (let n = 0; n < 3000 && g.cutscene.playingId === 'arrival'; n++) r.tick();
    expect([g.cutscene.playingId, g.cutscene.lastSkipped]).toEqual([null, false]); // watched to its end
    const last = cams.at(-2)!, back = cams.at(-1)!, p = g.player;
    const off = Math.hypot(last.x - p.x, last.y - PIVOT_Y, last.z - p.z);
    expect(off).toBeLessThanOrEqual(ARM);
    expect(Math.hypot(last.x - p.x, last.y - CONFIG.PLAYER.eye, last.z - p.z)).toBeGreaterThan(CONFIG.CHASE.sceneNear); // a test at your eye would cut it
    expect(Math.hypot(back.x - last.x, back.y - last.y, back.z - last.z)).toBeLessThan(0.05); // a 36th of the blend from it
    expect(lookNearChase(last, p.yaw, p.pitch)).toBe(false); // 53° off the chase: kept only for the talk that follows (R33)
    // The step after: Rook's talk opens, framed from the side as the arrival's last key framed it.
    r.tick();
    expect(g.peopleSystem.talkSpot).not.toBeNull();
    const talk = cams.at(-1)!;
    expect(Math.hypot(talk.x - last.x, talk.y - last.y, talk.z - last.z)).toBeLessThan(0.05);
    g.stop();
  });

  /** The angle in degrees between the looks of cameras `a` and `b`, each from its place to its look point. */
  const turnOf = (a: Cam, b: Cam): number => {
    const ax = a.lookX - a.x, ay = a.lookY - a.y, az = a.lookZ - a.z, bx = b.lookX - b.x, by = b.lookY - b.y, bz = b.lookZ - b.z;
    return (Math.acos(Math.min(1, (ax * bx + ay * by + az * bz) / (Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz)))) * 180) / Math.PI;
  };

  test('an ease between the chase and a scene\'s camera is a push in or out, never a turn: finalStart at your eye, entered facing away from its first shot, cuts in, and facing it within sceneTurn eases in; its last camera at your eye looking behind you cuts out, and looking your way eases out (R33)', { timeout: 30_000 }, async () => {
    const G = -Math.PI / 2, blend = CONFIG.CHASE.sceneBlend, EYE = CONFIG.PLAYER.eye;
    const gate = (at: { x: number; z: number }): SceneSite => ({ gate: { x: at.x, z: at.z, yaw: G } }); // the gate where you stand
    // Facing the gate's way: its first shot, at your eye, looks back the other way.
    const away = await sceneRun('third', 'finalStart', gate, G, 2);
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
    const yaw = -G + 0.3, facing = await sceneRun('third', 'finalStart', gate, yaw, 2);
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

  test('a hand-back into a talk that may follow its scene (Beat.talksOnEnd: Rook after the arrival) keeps its first blend frame however turned, which the talk opening on the step after ends; with no talk open, that next frame cuts to the chase; with no talk to follow, a turned way out cuts at once (R33)', { timeout: 20_000 }, async () => {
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

  test('a pause landing on the seam into a talk keeps the kept frame while it holds, and the talk opened on the first step after frames it, with no cut to the chase between: the arrival into Rook\'s talk, the council into Rook\'s; with no talk opened on that step, it cuts then (re-review 3)', { timeout: 60_000 }, async () => {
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
    // The arrival as in real play, its end handed to Rook's talk (the reviewer's probe).
    fakes.story.make = fakes.story.real;
    {
      const { r, g, cams } = await thirdRun({ view: 'third' });
      const host = g as unknown as { showScene(): void; hideScene(): void; handBackFade(l: number): void };
      for (const m of ['showScene', 'hideScene', 'handBackFade'] as const) vi.spyOn(host, m).mockImplementation(() => {}); // the overlay (DOM) aside
      r.control.pause = 'focus';
      r.tick(0);
      r.tick();
      r.control.pause = null;
      for (let n = 0; n < 600 && g.cutscene.playingId !== 'trailer'; n++) r.tick();
      for (let held = 0; g.cutscene.playingId === 'trailer' && held < 120; held++) {
        r.input.next = { skipHeld: true };
        r.tick();
      }
      for (let n = 0; n < 600 && g.cutscene.playingId !== 'arrival'; n++) r.tick();
      for (let n = 0; n < 3000 && g.cutscene.playingId === 'arrival'; n++) r.tick();
      expect([g.cutscene.playingId, g.cutscene.lastSkipped]).toEqual([null, false]);
      const last = { ...cams.at(-2)! }, kept = { ...cams.at(-1)! };
      expect(turnOf(last, kept)).toBeLessThan(0.5); // the hand-back's first frame: the last key, all but
      expect(dist(last, kept)).toBeLessThan(0.05);
      pausedTen(r, g, cams, kept);
      r.tick(); // the first step: Rook's talk opens, framed as the arrival's last key framed it
      expect(g.peopleSystem.talkSpot).not.toBeNull();
      expect(turnOf(last, cams.at(-1)!)).toBeLessThan(0.01);
      expect(dist(last, cams.at(-1)!)).toBeLessThan(0.05);
      g.stop();
    }
    // The council, its end handed to Rook's talk by the council's own beat; its last camera is near and 13° off the
    // chase, so its hand-back blends as ever, and a pause holds that blend still.
    fakes.story.make = () => (fakes.story.real() as Beat[]).filter((b) => b.id === 'final.council');
    {
      const { r, g, cams, eyes } = await openRun(0.4);
      r.tick(0);
      r.tick();
      const shots = filmed(g);
      g.cutscene.play({ id: 'council', site: { crowd: [] } });
      playOut(r, g);
      expect(g.cutscene.lastSkipped).toBe(false);
      const last = shots.at(-1)!.cam, kept = { ...cams.at(-1)! }, chase = closeCam(chaseOf(g.player.x, g.player.z, g.player.yaw));
      expect(cams.at(-2)).toEqual(last);
      expect(dist(last, kept)).toBeLessThan(0.05); // the blend's first frame
      pausedTen(r, g, cams, kept);
      const eyed = eyes.mock.calls.length;
      r.tick(); // the first step: Rook's talk opens
      expect(g.peopleSystem.talkSpot).not.toBeNull();
      expect(cams.at(-1)).not.toEqual(chase); // never the chase between
      expect(eyes.mock.calls.length).toBe(eyed);
      expect(cams.at(-1)!.lookY).toBe(CONFIG.CHASE.talk.lookUp); // Rook's two-shot
      g.stop();
    }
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
