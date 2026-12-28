import * as THREE from 'three';
import { vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { PHASE_LENGTH, type TimePoint } from '../../src/core/clock';
import { cellCenter } from '../../src/core/grid';
import type { KV, SaveData, Settings } from '../../src/core/save';
import { Game, type GameOptions } from '../../src/game/Game';
import type { Interaction } from '../../src/game/interact';
import type { InputFrame } from '../../src/game/input';
import { BODY_IDS } from '../../src/people/bodies';
import { prepareBody, type CharacterKit, type Motion } from '../../src/render/characters';
import { presetValues } from '../../src/render/gfx/settings';
import { RIG_BONES, synthBody } from '../render/synthBody';
import type { EndingsBook, ReachedEnding } from '../../src/story/book';
import { BOOK_IDS, type BookId } from '../../src/story/ids';

// The end-to-end rig for the beta (stage 14): the real Game in Node, with its real world, clock, systems and the run's
// own beats (makeBeats, unmocked), and only what needs a browser stood in for: the UI layer (GameUi), the input and
// the pointer lock (Input, RunControl), the WebGL scene kit, the soundscape and the DOM panels (the dev's caption and
// slip, the box's keypad, the terminal, the console, the editor, night 7's talk). tests/game/game.test.ts's stand-ins,
// kept apart so that suite is left as it stands. A flow builds its state the way play does and lets the frames run;
// the ending is read off GameHooks.onEnding (the run told the session), never sent as a cue.

const fakes = vi.hoisted(() => {
  /** The talk panel as Game's people drive it. */
  class Panel {
    isOpen = false;
    /** What it shows (a talk's: its lines and replies), as the last open gave it. */
    view: unknown = null;
    onChoose: (shown: number) => void = () => {};
    onClose: () => void = () => {};
    open(_name?: string, view?: unknown): void {
      this.isOpen = true;
      this.view = view ?? null;
    }
    close(): void {
      this.isOpen = false;
    }
  }
  /** The fade: it holds its callback until a test lets the black come (finish). */
  class Blackout {
    active = false;
    caption: string | null = null;
    seconds = 0;
    opts: { cut?: boolean; stay?: boolean; then?: { after: number; work: () => void } } = {};
    clears = 0;
    private done: (() => void) | null = null;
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
  /** The Chart House board's panel. */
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
  /** The duty board's panel (ui/dutyBoard): the view it shows and the buttons the cast wires (CastSystem.wireBoard). */
  class MissionBoard {
    isOpen = false;
    view: unknown = null;
    heading = '';
    onClose: () => void = () => {};
    onCut: (id: string) => void = () => {};
    onDont: () => void = () => {};
    onWait: () => void = () => {};
    onMessage: (id: string) => void = () => {};
    onPick: (choice: string) => void = () => {};
    open(view: unknown, heading: string): void {
      Object.assign(this, { isOpen: true, view, heading });
    }
    update(view: unknown): void {
      this.view = view;
    }
    close(): void {
      this.isOpen = false;
    }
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
    readonly blackout = new Blackout();
    readonly touchSource = { engaged: true, release() {}, show() {}, setUse() {}, setCrouched() {}, setDriving() {} };
    readonly journal = {
      isOpen: false, drawing: false, marks: [] as number[][], tab: 'map', setMarks() {}, onMarksChanged: (_s: unknown) => {}, close() {},
      onPenDone: (_h: unknown) => {}, onPin: (_id: unknown) => {}, setEndings(_book: unknown): void {}, setLog(): void {},
      pageSeven: null as readonly string[] | null,
      setPageSeven(lines: readonly string[] | null): void {
        this.pageSeven = lines;
      },
    };
    readonly taskHud = { show() {} };
    readonly nameTags = { update: () => {} };
    readonly exitPanel = { isOpen: false, winning: false, opened: 0, open(): void { this.isOpen = true; }, close(): void { this.isOpen = false; } };
    readonly pageOverlay = { isOpen: false };
    readonly gun = { view: null as unknown, show(v: unknown): void { this.view = v; } };
    readonly root = {};
    use: unknown = null;
    duty: string | null = null;
    runLine: string | null = null;
    storyView: unknown = null;
    mapHeld = false;
    readonly toasts: string[] = [];
    constructor(_root: unknown, readonly run: unknown, readonly panelWon: () => void, readonly panelWrong: () => void) {
      Ui.last = this;
    }
    notifyWords(text: string): void {
      this.notify(text);
    }
    notify(text: string): void {
      this.toasts.push(text);
    }
    openBoard(): void {
      this.board.open([]);
    }
    openMissionBoard(view: unknown, heading: string): void {
      this.missionBoard.open(view, heading);
    }
    overlayKeys(): boolean {
      return true;
    }
    closeOverlays(): void {}
    toggleJournal(): void {}
    holdMap(on: boolean): void {
      this.mapHeld = on;
      if (on) this.board.close();
    }
    stepMap(): void {}
    updateHud(): void {}
    endRun(): void {}
    openPage(): void {}
    setTouch(): void {}
    openPen(): void {}
    dispose(): void {}
  }
  class Input {
    static last: Input;
    locked = true;
    /** The next frame's keys (one frame), and what is held down until let go (`held`). */
    next: Partial<InputFrame> = {};
    held: Partial<InputFrame> = {};
    constructor() {
      Input.last = this;
    }
    poll(): InputFrame {
      const f: InputFrame = {
        forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false,
        journal: false, pause: false, pen: false, ...this.held, ...this.next,
      };
      this.next = {};
      return f;
    }
    flush(): void {}
    releaseAll(): void {}
    requestLock(): void {}
    dispose(): void {}
  }
  class Control {
    static last: Control;
    pause: string | null = null;
    touch = false;
    constructor(readonly host: unknown) {
      Control.last = this;
    }
    checkPause(): string | null {
      return this.pause;
    }
    drawDue(): boolean {
      return true;
    }
    freeLock(): void {}
    requestLock(): void {}
    disengage(): void {}
    setTouch(): void {}
    setUpright(): void {}
    openPen(): void {}
    dispose(): void {}
  }
  class Overlay {
    addKey(): void {}
    update(): void {}
    dispose(): void {}
  }
  /** The box's keypad (ui/boxKeypad): the code a test keys (null: Step away). */
  class Pad {
    static last: Pad | null = null;
    isOpen = false;
    private done: ((code: string | null) => void) | null = null;
    constructor() {
      Pad.last = this;
    }
    open(onDone: (code: string | null) => void): void {
      this.isOpen = true;
      this.done = onDone;
    }
    key(code: string | null): void {
      const done = this.done;
      this.done = null;
      this.isOpen = false;
      done?.(code);
    }
    dispose(): void {}
  }
  /** The script terminal (ui/scriptTerminal): what it was opened on, and a name and line typed, PRINT, then stepped away. */
  class Terminal {
    static last: Terminal | null = null;
    isOpen = false;
    view: { locked: number } | { reply(name: string, line: string): { id: string; name?: string; line?: string } } | null = null;
    private done: ((typed: { name: string; line: string } | null) => void) | null = null;
    constructor() {
      Terminal.last = this;
    }
    open(view: Terminal['view'], onDone: (typed: { name: string; line: string } | null) => void): void {
      Object.assign(this, { isOpen: true, view, done: onDone });
    }
    /**
     * The two fields typed and PRINT, then Step away, as the real panel takes them: page 7 is printed for a reply of
     * term.ok or term.rude (with the name as the reply cleaned it), and the panel's close hands it on; else nothing.
     */
    type(name: string, line: string): string | null {
      const v = this.view;
      const r = v && !('locked' in v) ? v.reply(name, line) : null;
      const took = r !== null && (r.id === 'term.ok' || r.id === 'term.rude');
      const done = this.done;
      this.isOpen = false;
      this.done = null;
      done?.(took ? { name: r!.name!, line: r!.line! } : null);
      return r?.id ?? null;
    }
    dispose(): void {}
  }
  /** The dev's console (ui/devConsole): the view and whether Take over was offered; a press (or a close). */
  class Console {
    static last: Console | null = null;
    isOpen = false;
    view: unknown = null;
    offered = false;
    private done: ((take: boolean) => void) | null = null;
    constructor() {
      Console.last = this;
    }
    open(view: unknown, takeOver: boolean, onDone: (take: boolean) => void): void {
      Object.assign(this, { isOpen: true, view, offered: takeOver, done: onDone });
    }
    press(take: boolean): void {
      const done = this.done;
      this.isOpen = false;
      this.done = null;
      done?.(take);
    }
    dispose(): void {}
  }
  /** Co-Developer's editor (ui/editorNight): the state it edits, Done and Stand up. */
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
  /** Night 7's talk on the board (ui/nightTalk): the exchange shown, and a reply pressed. */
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
  /** What the dev's caption showed: every line it was handed, in order. */
  const voice = { shown: [] as string[], system: null as string | null };
  return { Ui, Input, Control, Overlay, Pad, Terminal, Console, Editor, Talk, voice };
});

vi.mock('../../src/ui/boxKeypad', async (orig) => ({ ...(await orig<object>()), BoxKeypad: fakes.Pad }));
vi.mock('../../src/ui/scriptTerminal', async (orig) => ({ ...(await orig<object>()), ScriptTerminal: fakes.Terminal }));
vi.mock('../../src/ui/devConsole', async (orig) => ({ ...(await orig<object>()), DevConsole: fakes.Console }));
vi.mock('../../src/ui/devCaption', () => ({
  DevCaption: class {
    show(text: string): void {
      fakes.voice.shown.push(text);
    }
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
vi.mock('../../src/audio/soundscape', async (orig) => ({ ...(await orig<object>()), Soundscape: class { update(): void {} stop(): void {} } }));
vi.mock('../../src/render/scene', async (orig) => {
  const THREE = await import('three');
  const real = await orig<typeof import('../../src/render/scene')>();
  return {
    ...real,
    createScene: (renderer: { render(s: unknown, c: unknown): void; compileAsync(s: unknown, c: unknown): Promise<unknown> }, start: unknown) => {
      const scene = new THREE.Scene();
      scene.fog = new THREE.Fog(0xffffff, 10, 100);
      scene.background = new THREE.Color();
      const camera = new THREE.PerspectiveCamera();
      scene.add(camera);
      return {
        keepSkyFog() {}, showSky() {}, renderer, scene, camera, lights: { hemi: new THREE.HemisphereLight(), sun: new THREE.DirectionalLight() },
        sunDir: new THREE.Vector3(), start, quality: { tier: 'low', scale: 1 }, applyGraphics: () => false, setQuality: () => false, resize() {},
        followShadow() {}, setLantern() {}, fitFarToFog() {}, setFar() {}, dimLights() {},
        // The real kit's (render/scene), without its shake: the delete tool's ring is the middle of the picture drawn.
        placeEye: (p: { x: number; z: number; yaw: number; pitch: number }, _shake: number, _seconds: number, eye: number) => {
          camera.position.set(p.x, eye, p.z);
          camera.rotation.set(p.pitch, -p.yaw, 0, 'YXZ');
        },
        placeCamera: (c: { x: number; y: number; z: number; lookX: number; lookY: number; lookZ: number }) => {
          camera.position.set(c.x, c.y, c.z);
          camera.lookAt(c.lookX, c.lookY, c.lookZ);
        },
        mountLantern() {}, scaleLantern() {}, lanternEye: (out: { x: number; y: number; z: number }) => Object.assign(out, { x: camera.position.x, y: camera.position.y, z: camera.position.z }),
        placedFogColor: (out: InstanceType<typeof THREE.Color>) => out.copy(scene.fog!.color),
        dispose() {}, draw: () => renderer.render(scene, camera), compile: () => renderer.compileAsync(scene, camera),
      };
    },
  };
});
vi.mock('../../src/render/gfx/envLight', async (orig) => {
  const real = await orig<typeof import('../../src/render/gfx/envLight')>();
  const THREE = await import('three');
  return { ...real, pmremBaker: () => ({ bake: () => ({ texture: new THREE.Texture(), dispose() {} }), timeBake: () => 1 }) };
});

const frames: FrameRequestCallback[] = [];
vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
vi.stubGlobal('cancelAnimationFrame', () => void frames.splice(0));
vi.stubGlobal('location', { search: '' });

export { fakes };

export const SETTINGS: Settings = { sensitivity: 1, invertY: false, volume: 0, quality: 'low', guideTrail: true, musicOn: true, music: 0.5, devVoice: 0, view: 'first', reducedMotion: false, instantText: false, language: 'en' };
const LOW = presetValues('low', { touch: false, shortSide: 1080 });

/** An endings book holding `ids`, each seen once: reaching one of them again plays no movie, the black comes at once. */
export const seen = (...ids: readonly BookId[]): EndingsBook => Object.fromEntries(ids.map((id) => [id, { firstDay: 1, times: 1 }]));
/** Every ending seen: no flow waits on a movie. */
export const ALL_SEEN: EndingsBook = seen(...BOOK_IDS);

/** A storage of the rig's own (never a browser's). */
export function memoryKv(): KV {
  const store = new Map<string, string>();
  return { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) };
}

export interface RigOver {
  /** A Continue of this save (or a New Game on `seed`). */
  save?: SaveData;
  seed?: number;
  kv?: KV;
  book?: EndingsBook;
  /** Day 1's wait for the first input (the session's, beta stage 01). */
  testStart?: boolean;
  broken?: 'dc' | 'late';
  settings?: Settings;
  /** The people's figures (kit()): with them in, people can be met, talked to and aimed at. None by default. */
  characters?: Promise<CharacterKit>;
}

/**
 * A character kit for the rig (game.test's peopleKit): plain bodies and clips, so the figures come in (after a settle:
 * the kit's compile is a promise) and the people answer a talk.
 */
export function kit(): CharacterKit {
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

/** A few macrotasks: a kit handed in lands, and its compile resolves (the figures are in). */
export const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((t) => setTimeout(t, 0));
};

export type Rig = ReturnType<typeof rig>;

/**
 * A run in slot 3: a New Game on `seed` (5 by default), or a Continue of `over.save`, driven a frame at a time. It hears
 * what the session hears: each ending reached (onEnding, as it is reached), each reload a rollback asks for (onDeath)
 * and each restart (Back to day 1, Reinstall: onRestart).
 */
export function rig(over: RigOver = {}) {
  frames.splice(0);
  const kv = over.kv ?? memoryKv();
  const reached: { id: BookId; day: number }[] = [];
  const deaths: { save: SaveData; ending: ReachedEnding | null }[] = [];
  const restarts: { after: 'day1' | 'reinstall'; live: SaveData; ending: ReachedEnding | null }[] = [];
  const book: EndingsBook = over.book ?? ALL_SEEN;
  const renderer = { capabilities: { getMaxAnisotropy: () => 1 }, domElement: { ownerDocument: {} }, compile() {}, render() {}, info: { render: { calls: 0, triangles: 0 } }, compileAsync: () => Promise.resolve() };
  const graphics = { recompile: false, limit: () => true, effective: () => LOW, frame: () => false, drawDue: () => true };
  const opts = {
    uiRoot: {}, renderer, audio: new Proxy({}, { get: () => () => {} }), seed: over.seed ?? over.save?.seed ?? 5, slot: 3, kv,
    save: over.save ?? null, reload: null, testStart: over.testStart, broken: over.broken ?? null, settings: over.settings ?? SETTINGS,
    touch: false, graphics, characters: over.characters ?? new Promise(() => {}), music: { update() {}, stop() {} }, armMusic: () => true,
    hooks: {
      menuOpen: () => false, onPause() {},
      onDeath: (save: SaveData, _marks: unknown, ending: ReachedEnding | null) => void deaths.push({ save, ending }),
      onRestart: (after: 'day1' | 'reinstall', live: SaveData, _marks: unknown, ending: ReachedEnding | null) => void restarts.push({ after, live, ending }),
      onEnding: (id: BookId, day: number) => {
        reached.push({ id, day });
        return book[id] === undefined;
      },
      book: () => book,
      onFreed() {},
    },
  } as unknown as GameOptions;
  const game = new Game(opts);
  const ui = fakes.Ui.last, input = fakes.Input.last;
  // A scene films as in the browser, but its letterbox and hand-back are DOM (ui/cutscene): stood in for, as
  // tests/game/game.test.ts's filmed() does. The scenes played are kept, in order.
  const own = game as unknown as { showScene(f: unknown): void; hideScene(): void; handBackFade(level: number): void };
  vi.spyOn(own, 'showScene').mockImplementation(() => {});
  vi.spyOn(own, 'hideScene').mockImplementation(() => {});
  vi.spyOn(own, 'handBackFade').mockImplementation(() => {});
  const scenes: string[] = [];
  let now = 1000;
  /** One frame `ms` real milliseconds after the last. */
  const tick = (ms = 100): void => {
    now += ms;
    frames.shift()?.(now);
    const playing = game.cutscene.playingId;
    if (playing !== null && scenes.at(-1) !== playing) scenes.push(playing);
  };
  game.start();
  tick(0);
  tick();

  const r = {
    game, kv, ui, input, reached, deaths, restarts, book, scenes, tick,
    /** The endings reached so far, by id. */
    get ids(): BookId[] {
      return reached.map((e) => e.id);
    },
    /** Frames of `ms` until `stop` holds (or an ending is reached), at most `n` of them: whether `stop` held. */
    until(stop: () => boolean, n: number, ms = 100): boolean {
      for (let i = 0; i < n; i++) {
        if (stop()) return true;
        tick(ms);
      }
      return stop();
    },
    /** `n` frames of `ms`, stopping early at an ending. */
    run(n: number, ms = 100): void {
      for (let i = 0; i < n && reached.length === 0; i++) tick(ms);
    },
    /** The clock put at `tp` (as a debug jump: what it went past is the catch-ups'), and a frame there. */
    to(tp: TimePoint): void {
      game.clock.jumpTo(tp);
      tick();
    },
    /**
     * The night slept away to day `day`'s morning (`t` into its day), a dawn at a time: each night's end is jumped to and
     * its dawn crossed by the clock (the dawn's work and save, as the bedroll's sleep has them), then the morning.
     */
    sleepTo(day: number, t = 30): void {
      for (let guard = 0; game.clock.day < day; guard++) {
        if (guard > 2 * day + 4) throw new Error(`the clock never reached day ${day} (on day ${game.clock.day}, ${game.clock.timePoint().phase}, black ${ui.blackout.active})`);
        const d = game.clock.day;
        game.clock.jumpTo({ day: d, phase: 'night', t: PHASE_LENGTH.night - 0.05 });
        tick();
        r.until(() => game.clock.timePoint().phase === 'dawn' || reached.length > 0, 20);
        if (reached.length > 0) return;
        game.clock.jumpTo({ day: d, phase: 'dawn', t: PHASE_LENGTH.dawn - 0.05 });
        tick();
        r.until(() => game.clock.day > d || reached.length > 0, 20);
        if (reached.length > 0) return;
      }
      if (game.clock.timePoint().phase === 'day' && game.clock.t < t) r.to({ day, phase: 'day', t });
    },
    /** The player put at (x, z), facing `yaw` (kept when none). */
    at(x: number, z: number, yaw?: number): void {
      Object.assign(game.player, { x, z, ...(yaw === undefined ? {} : { yaw }) });
    },
    atCell(cell: number, yaw?: number): void {
      const c = cellCenter(cell);
      r.at(c.x, c.z, yaw);
    },
    /** Put at `from` facing `at`: the use offered there after a frame, then E pressed: what was offered. */
    useAt(at: { x: number; z: number }, from: { x: number; z: number } = at): Interaction | null {
      const dx = at.x - from.x, dz = at.z - from.z;
      Object.assign(game.player, { x: from.x, z: from.z, yaw: dx === 0 && dz === 0 ? game.player.yaw : Math.atan2(dx, -dz) });
      tick(); // the story sees where you stand in one step, and Use offers what it said in the next
      tick();
      const offered = ui.use as Interaction | null;
      input.next = { interact: true };
      tick();
      return offered;
    },
    /** E pressed where the player stands: what was offered. */
    use(): Interaction | null {
      tick();
      tick();
      const offered = ui.use as Interaction | null;
      input.next = { interact: true };
      tick();
      return offered;
    },
    /** The stick held forward, facing `yaw`, for `n` frames of `ms` (stopping at an ending). */
    walk(yaw: number, n: number, ms = 100): void {
      for (let i = 0; i < n && reached.length === 0; i++) {
        game.player.yaw = yaw;
        input.next = { forward: 1 };
        tick(ms);
      }
    },
    /** A black that is no ending's (a fall's flash, a cut) let come and go, as the browser's fade would: frames after. */
    passBlack(n = 5): void {
      for (let i = 0; i < 20 && ui.blackout.active && reached.length === 0; i++) {
        ui.blackout.finish();
        tick();
      }
      for (let i = 0; i < n; i++) tick();
    },
    /** The fade on the ending's name let come, and what the run does under it (the reload or the restart). */
    black(): string | null {
      const caption = ui.blackout.caption;
      ui.blackout.finish();
      return caption;
    },
    dispose(): void {
      game.dispose();
      frames.splice(0);
    },
  };
  return r;
}

/** A time point on `day`. */
export const tpOf = (day: number, phase: TimePoint['phase'], t: number): TimePoint => ({ day, phase, t });
/** Night `day` at the deadline's hold (night 7's last second the clock reaches). */
export const holdOf = (day: number): TimePoint => ({ day, phase: 'night', t: CONFIG.FINAL.holdAt });
