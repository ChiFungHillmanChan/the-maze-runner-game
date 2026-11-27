import { afterEach, describe, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import type { KV, Settings } from '../../src/core/save';
import { Game, type GameOptions } from '../../src/game/Game';
import type { UiRun } from '../../src/game/gameUi';
import type { InputFrame } from '../../src/game/input';
import { RunnerSystem } from '../../src/game/runner';
import type { FlowEvent } from '../../src/game/runFlow';
import type { RunSystem, StepFrame } from '../../src/game/system';
import type { BoardView } from '../../src/people/board';
import { diedOn, isAlive } from '../../src/people/lives';
import { becomeRunner, grantForecast } from '../../src/people/runner';
import { CHART_BOARD } from '../../src/people/runnerPlaces';
import { presetValues } from '../../src/render/gfx/settings';
import { boardLines } from '../../src/ui/chartBoard';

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
    readonly exitPanel = { isOpen: false, open() {}, close() {} };
    readonly pageOverlay = { isOpen: false };
    readonly root = {};
    use: unknown = null;
    duty: string | null = null;
    runLine: string | null = null;
    readonly toasts: string[] = [];
    /** What the run gave its UI (UiRun): the map's knowledge among it. */
    constructor(_root: unknown, readonly run: UiRun) {
      Ui.last = this;
    }
    notify(text: string): void {
      this.toasts.push(text);
    }
    openBoard(view: BoardView, tp: TimePoint): void {
      this.board.open(boardLines(view, tp, this.run.world));
    }
    overlayKeys(): boolean {
      return true;
    }
    closeOverlays(): void {}
    toggleJournal(): void {}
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
    locked = true;
    next: Partial<InputFrame> = {};
    constructor() {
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
  return { Ui, Input, Control, Overlay, freed };
});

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
  return {
    ...(await orig<object>()),
    createScene: (renderer: unknown, start: unknown) => {
      const scene = new THREE.Scene();
      scene.fog = new THREE.Fog(0xffffff, 10, 100);
      scene.background = new THREE.Color();
      const camera = new THREE.PerspectiveCamera();
      scene.add(camera);
      return {
        renderer, scene, camera, lights: { hemi: new THREE.HemisphereLight(), sun: new THREE.DirectionalLight() }, sunDir: new THREE.Vector3(),
        start, quality: { tier: 'low', scale: 1 }, applyGraphics: () => false, setQuality: () => false, resize() {}, followShadow() {}, setLantern() {}, fitFarToFog() {}, setFar() {},
        placeEye() {}, dispose() {},
      };
    },
  };
});

const SETTINGS: Settings = { sensitivity: 1, invertY: false, volume: 0, quality: 'low' };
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

/** A New Game on seed 5 in slot 3, driven a frame at a time; `writes` counts what went into storage. */
function rig() {
  const store = new Map<string, string>();
  let writes = 0;
  const kv: KV = {
    getItem: (k) => store.get(k) ?? null, setItem: (k, v) => {
      writes++;
      store.set(k, v);
    }, removeItem: (k) => void store.delete(k),
  };
  const renderer = {
    capabilities: { getMaxAnisotropy: () => 1 }, domElement: { ownerDocument: {} }, compile() {}, render() {},
    info: { render: { calls: 0, triangles: 0 } }, compiled: 0,
    compileAsync(): Promise<void> {
      this.compiled++;
      return Promise.resolve();
    },
  };
  const graphics = fakeGraphics();
  const audio = new Proxy({}, { get: () => () => {} });
  const opts = {
    uiRoot: {}, renderer, audio, seed: 5, slot: 3, kv, settings: SETTINGS, touch: false, graphics, characters: new Promise(() => {}),
    hooks: { menuOpen: () => false, onPause() {}, onEnd() {}, onDeath() {} },
  } as unknown as GameOptions;
  const game = new Game(opts);
  let now = 1000;
  /** One frame `ms` real milliseconds after the last (the first frame of a run has none). */
  const tick = (ms = 1000 / 60): void => {
    now += ms;
    frames.shift()?.(now);
  };
  game.start();
  return { game, tick, writes: () => writes, ui: fakes.Ui.last, control: fakes.Control.last, input: fakes.Input.last, graphics, renderer };
}

const frames: FrameRequestCallback[] = [];
vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
vi.stubGlobal('cancelAnimationFrame', () => void frames.splice(0));
vi.stubGlobal('location', { search: '' });

afterEach(() => {
  frames.splice(0);
  fakes.freed.splice(0);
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
    const own = g.systems.map((s) => vi.spyOn(s, 'dispose')); // the people, the duties, base life, the runner test and the cutscenes
    expect(own).toHaveLength(5);
    g.systems.push(a.sys, broken, b.sys);
    expect(() => g.dispose()).toThrow('broken dispose'); // the first throw still surfaces, once all is freed
    expect(fakes.freed).toEqual(['input', 'control', 'b', 'broken', 'a', 'ui']);
    for (const d of own) expect(d).toHaveBeenCalledOnce(); // the systems before the broken one were freed too
    expect(frames).toEqual([]); // and the frames stopped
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

describe('the run follows the GraphicsController', () => {
  test('the scene starts at its values, keep-smooth hears each frame drawn, and a recompile it asks for compiles', () => {
    const r = rig(), g = r.game;
    expect((g.view as unknown as { start: unknown }).start).toBe(LOW);
    expect(r.renderer.compiled).toBe(1); // the build's own warm-up
    r.tick(0);
    r.tick(50);
    r.control.pause = 'focus';
    r.tick(50); // paused: no time played
    r.control.pause = null;
    r.graphics.recompile = true; // shadows turned on or off
    r.tick(20);
    expect(r.graphics.played.map((s) => Math.round(s * 1000))).toEqual([0, 50, 0, 20]);
    expect(r.renderer.compiled).toBe(2);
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
