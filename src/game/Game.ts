import type { Object3D, WebGLInfo } from 'three';
import { CONFIG } from '../config';
import { GameClock, PHASE_LENGTH, type ClockEvent, type TimePoint } from '../core/clock';
import { CELL_COUNT, N, cellIdx } from '../core/grid';
import { MapMemory, viewRange, visibleCells } from '../core/mapMemory';
import { exitUnlocked, newRun, type RunState } from '../core/rules';
import { stateIndexAt, wallsAt } from '../core/timeline';
import { createWorld, type World } from '../core/world';
import { buildLandmarks } from '../render/landmarks';
import { WallDust, applyPoses, buildMazeMeshes, type MazeMeshes } from '../render/maze';
import { buildExit, buildHideSpots, buildPage, buildYardProps, type ExitProp, type YardProps } from '../render/props';
import { createScene, type SceneKit } from '../render/scene';
import { applySky, skyAt } from '../render/sky';
import { makeTextures } from '../render/textures';
import { DebugOverlay, nextDawnCycle, nextWaveJump } from '../ui/debug';
import { ExitPanel, ExitPanelModel } from '../ui/exitPanel';
import { Hud } from '../ui/hud';
import { Journal } from '../ui/journal';
import { Fade, PageOverlay, showEndStub } from '../ui/overlays';
import { liveBoxSource } from './collision';
import { Input, type InputFrame } from './input';
import { findInteraction, type Interaction } from './interact';
import { newPlayer, stepPlayer, type PlayerState } from './player';

/** Longest logic step. A tab switch or GC pause can hand one frame several seconds (Review Focus 1). */
export const clampDt = (dt: number): number => Math.min(dt, 0.1);

const YARD_CENTRE = cellIdx((N - 1) / 2, (N - 1) / 2);

/** Moving walls shake the camera within this many metres. */
const SHAKE_RADIUS = 12;
/** Peak camera offset in metres, right beside a moving wall; it fades to nothing at SHAKE_RADIUS. */
const SHAKE_AMP = 0.035;

/** Real seconds the exit door takes to sink once the code is right. */
const DOOR_OPEN_SECONDS = 2;
/** Sleeping, in real seconds: fade to black, wake at dawn under the black, hold, fade back in. */
const SLEEP_FADE_OUT = 1.2;
const SLEEP_HOLD = 0.6;
const SLEEP_FADE_IN = 1.2;

/** Real seconds between map updates: what the player sees is taken in, and an open journal redrawn, this often. */
const MAP_TICK = 0.25;

const smoothstep = (u: number): number => u * u * (3 - 2 * u);

export class Game {
  readonly world: World;
  readonly player: PlayerState;
  readonly view: SceneKit;
  readonly input: Input;
  readonly maze: MazeMeshes;
  readonly clock: GameClock;
  readonly run: RunState = newRun();
  readonly memory = new MapMemory();
  /** The lantern (Task 12). While it is lit the player takes in more of the map at dusk and night. */
  lanternOn = false;
  /** Game seconds per real second. The debug keys 1/2/3 set it. */
  timeScale = 1;
  /** Present with ?debug=1. */
  readonly debug: DebugOverlay | null;
  private readonly dust = new WallDust();
  private readonly hint: HTMLElement;
  /** Indexed by page - 1. */
  private readonly pageProps: Object3D[];
  private readonly exitProp: ExitProp;
  private readonly yard: YardProps;
  private readonly hud: Hud;
  private readonly journal: Journal;
  /** This frame's interaction prompt, and a toast waiting for the next HUD update. */
  private prompt: string | null = null;
  private pendingToast: string | null = null;
  /** Real seconds to the next map update. */
  private mapTick = 0;
  /** Debug Alt+M: the journal draws every cell as seen. */
  private mapReveal = false;
  private readonly pageOverlay: PageOverlay;
  private readonly exitPanel: ExitPanel;
  private readonly fade: Fade;
  /** Set when a page opens: a movement key already held then must be let go before a press closes the page. */
  private pageMoveLatch = false;
  /** Real seconds into the sleep fade; -1 when not sleeping. */
  private sleepT = -1;
  /** 0..1 while the exit door sinks; -1 until the right code is entered. */
  private doorOpen = -1;
  private readonly stats = import.meta.env.DEV ? new FrameStats() : null;
  private raf = 0;
  private last = -1;

  constructor(container: HTMLElement, private readonly uiRoot: HTMLElement, seed: number) {
    this.world = createWorld(seed);
    this.view = createScene(container);

    const tex = makeTextures();
    const anisotropy = Math.min(8, this.view.renderer.capabilities.getMaxAnisotropy());
    for (const t of Object.values(tex)) t.anisotropy = anisotropy;
    this.maze = buildMazeMeshes(this.world, tex);
    this.view.scene.add(this.maze.group);

    this.view.scene.add(this.dust.points);

    this.pageProps = this.world.pages.map((pp) => buildPage(pp, tex));
    this.exitProp = buildExit(this.world.exit);
    this.yard = buildYardProps();
    this.view.scene.add(buildLandmarks(this.world), buildHideSpots(this.world.hideSpots, tex), this.exitProp, this.yard, ...this.pageProps);
    this.syncPages();
    this.clock = new GameClock(this.world.vaults.map((v) => v.nights));
    this.player = newPlayer(YARD_CENTRE);

    const canvas = this.view.renderer.domElement;
    this.input = new Input(canvas);
    canvas.addEventListener('click', () => this.input.requestLock());

    this.hint = document.createElement('div');
    this.hint.className = 'hint';
    this.hint.textContent = 'Click to look around · WASD to move · Shift to sprint';
    uiRoot.append(this.hint, Object.assign(document.createElement('div'), { className: 'crosshair' }));
    this.hud = new Hud(uiRoot);
    this.journal = new Journal(uiRoot);
    this.pageOverlay = new PageOverlay(uiRoot);
    this.exitPanel = new ExitPanel(uiRoot, new ExitPanelModel(this.world.code), () => this.startEscape());
    this.fade = new Fade(uiRoot);

    this.debug = new URLSearchParams(location.search).get('debug') === '1' ? this.createDebug(uiRoot) : null;
  }

  start(): void {
    if (this.raf) return;
    this.last = -1;
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const elapsed = this.last < 0 ? 0 : (now - this.last) / 1000;
    this.last = now;
    const workStart = performance.now();

    const dt = clampDt(elapsed);
    this.update(dt);
    this.draw(now, dt);
    this.updateHud();
    this.debug?.update(now, this.clock.timePoint(), this.player, this.timeScale, this.run.pages);

    this.stats?.record(now, elapsed, performance.now() - workStart, this.view.renderer.info);
  };

  private update(dt: number): void {
    const input = this.input.poll();
    const hideHint = this.input.locked || this.exitPanel.isOpen || this.run.status !== 'playing';
    if (this.hint.hidden !== hideHint) this.hint.hidden = hideHint;
    this.prompt = null;
    if (this.run.status !== 'playing') return; // the end screen is up; the scene keeps rendering
    if (this.sleepT >= 0) {
      this.stepSleep(dt); // time stands still under the fade
      return;
    }
    // The clock also stands still while the door opens, so nothing can end the run under the escape.
    if (this.doorOpen >= 0) this.stepDoor(dt);
    else for (const e of this.clock.advance(dt * this.timeScale)) this.onClockEvent(e);
    const tp = this.clock.timePoint();
    // Walls are posed for the new time first, so one that closed over the player pushes them out this step.
    const free = this.overlayKeys(input);
    stepPlayer(this.player, free ? input : { ...input, forward: 0, strafe: 0, sprint: false }, liveBoxSource(this.world, tp), dt);
    const busy = this.pageOverlay.isOpen || this.exitPanel.isOpen || this.doorOpen >= 0;
    if (input.journal && !busy) this.toggleJournal();
    this.stepMap(dt, tp);
    const target = busy ? null : findInteraction(this.player, this.world, this.run, tp);
    this.prompt = target && this.promptFor(target);
    if (target && input.interact) this.interact(target);
  }

  /** Tab opens the journal on its last tab or closes it. Time runs on either way. */
  private toggleJournal(): void {
    if (this.journal.isOpen) {
      this.journal.close();
      return;
    }
    this.journal.open(this.journal.tab);
    this.mapTick = 0; // draw it this frame
  }

  /** Four times a second: mark the cells in view as seen at the current walls, and redraw an open journal. */
  private stepMap(dt: number, tp: TimePoint): void {
    if ((this.mapTick -= dt) > 0) return;
    this.mapTick = MAP_TICK;
    const k = stateIndexAt(tp);
    const range = viewRange(tp.phase, this.lanternOn);
    this.memory.markSeen(visibleCells(wallsAt(this.world, tp), this.player.x, this.player.z, range), k);
    if (!this.journal.isOpen) return;
    const memory = this.mapReveal ? new MapMemory(new Array<number>(CELL_COUNT).fill(k)) : this.memory;
    this.journal.render(this.world, memory, this.run, this.player, k);
  }

  private updateHud(): void {
    const tp = this.clock.timePoint();
    this.hud.update({
      yaw: this.player.yaw,
      stamina: this.player.stamina,
      day: tp.day,
      phase: tp.phase,
      phaseProgress: tp.t / PHASE_LENGTH[tp.phase],
      pages: this.pagesFound(),
      prompt: this.prompt,
      toast: this.pendingToast,
    });
    this.pendingToast = null;
  }

  /**
   * An open page closes on E or a fresh movement key; the exit panel closes on E or Esc. Both swallow the E.
   * Returns false while an overlay holds the player still.
   */
  private overlayKeys(input: InputFrame): boolean {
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

  private promptFor(t: Interaction): string | null {
    switch (t.kind) {
      case 'page':
        return 'E  Take the page';
      case 'exit':
        return exitUnlocked(this.run.pages) ? 'E  Use the panel' : `The panel is dark (${this.pagesFound()}/${CONFIG.PAGES} pages)`;
      case 'bedroll':
        return 'E  Sleep until dawn';
      case 'hide':
        return null; // hiding comes with the Husks (Task 12)
    }
  }

  private interact(t: Interaction): void {
    this.journal.close();
    if (t.kind === 'page') this.takePage(t.page);
    else if (t.kind === 'exit' && exitUnlocked(this.run.pages)) this.exitPanel.open();
    else if (t.kind === 'bedroll') {
      this.sleepT = 0;
      this.prompt = null;
    }
  }

  private pagesFound(): number {
    return this.run.pages.filter(Boolean).length;
  }

  private takePage(page: number): void {
    this.run.pages[page - 1] = true;
    this.syncPages();
    this.pageOverlay.open(page, this.world.code[page - 1], this.world.pages[page - 1].hint);
    this.pageMoveLatch = true;
    this.pendingToast = `Page ${this.pagesFound()}/${CONFIG.PAGES}`;
  }

  /** Collected pages leave the world, and the exit dials light once every page is held. */
  private syncPages(): void {
    this.pageProps.forEach((o, i) => {
      if (this.run.pages[i]) o.removeFromParent();
    });
    this.exitProp.setLit(exitUnlocked(this.run.pages));
  }

  /** Fade out, wake at this cycle's dawn while the screen is black (ruling R4), then fade back in. */
  private stepSleep(dt: number): void {
    const before = this.sleepT;
    const t = (this.sleepT += dt);
    if (before < SLEEP_FADE_OUT && t >= SLEEP_FADE_OUT) {
      this.clock.wakeAtDawn(this.clock.day);
      this.onDawn();
    }
    const fadeIn = t - SLEEP_FADE_OUT - SLEEP_HOLD;
    this.fade.set(t < SLEEP_FADE_OUT ? t / SLEEP_FADE_OUT : 1 - Math.max(0, fadeIn) / SLEEP_FADE_IN);
    if (fadeIn >= SLEEP_FADE_IN) this.sleepT = -1;
  }

  private startEscape(): void {
    this.doorOpen = 0;
  }

  /** Sinks the exit door; once it is down the run is won and the end screen comes up. */
  private stepDoor(dt: number): void {
    this.doorOpen = Math.min(1, this.doorOpen + dt / DOOR_OPEN_SECONDS);
    this.exitProp.setOpen(smoothstep(this.doorOpen));
    if (this.doorOpen < 1) return;
    this.run.status = 'won';
    showEndStub(this.uiRoot, `Escaped on day ${this.clock.day}`);
  }

  private onClockEvent(e: ClockEvent): void {
    if (e.type === 'phase' && e.phase === 'dawn') this.onDawn();
  }

  /** Every dawn comes through here: the clock's own and every wakeAtDawn (ruling R4). Later tasks fill it in. */
  private onDawn(): void {}

  private draw(now: number, dt: number): void {
    const { camera, renderer, scene } = this.view;
    const tp = this.clock.timePoint();
    applyPoses(this.maze, this.world, tp);
    const sky = skyAt(tp);
    applySky(sky, this.view.lights, scene);
    this.view.sunDir.copy(sky.sunDir);
    this.dust.update(dt, this.maze.moving, sky.fogColor);
    this.yard.update(now / 1000);

    const p = this.player;
    // The grind shakes only the rendered camera; the player's own position never sees it.
    const amp = this.shakeAmplitude();
    const s = now / 1000;
    camera.position.set(
      p.x + amp * Math.sin(s * 71),
      CONFIG.PLAYER.eye + amp * Math.sin(s * 89 + 1.3),
      p.z + amp * Math.sin(s * 79 + 2.6),
    );
    // Player yaw grows clockwise from above; three.js turns counter-clockwise about +y.
    camera.rotation.set(p.pitch, -p.yaw, 0);
    this.view.followShadow(p.x, p.z);
    renderer.render(scene, camera);
  }

  /** SHAKE_AMP beside a wall that is moving right now, fading to 0 at SHAKE_RADIUS. */
  private shakeAmplitude(): number {
    let nearest = SHAKE_RADIUS;
    for (const m of this.maze.moving) nearest = Math.min(nearest, Math.hypot(m.position.x - this.player.x, m.position.z - this.player.z));
    return SHAKE_AMP * (1 - nearest / SHAKE_RADIUS);
  }

  private createDebug(uiRoot: HTMLElement): DebugOverlay {
    const debug = new DebugOverlay(uiRoot, this.world);
    debug.addKey('1', 'time x1', () => (this.timeScale = 1));
    debug.addKey('2', 'time x10', () => (this.timeScale = 10));
    debug.addKey('3', 'time x60', () => (this.timeScale = 60));
    debug.addKey('N', 'next wall wave', () => this.jumpToNextWave());
    // D alone strafes right, so the dawn jump needs Alt (Option).
    debug.addKey('Alt+D', 'next dawn', () => this.jumpToNextDawn());
    debug.addKey('P', 'grant all pages', () => {
      this.run.pages.fill(true);
      this.syncPages();
      this.pendingToast = `Page ${CONFIG.PAGES}/${CONFIG.PAGES} (debug)`;
    });
    debug.addKey('R', 'reveal pages, exit, vaults', () => (debug.reveal = !debug.reveal));
    debug.addKey('Alt+M', 'reveal the journal map', () => {
      this.mapReveal = !this.mapReveal;
      this.mapTick = 0;
    });
    return debug;
  }

  private jumpToNextWave(): void {
    const from = this.clock.timePoint();
    const to = nextWaveJump(from);
    if (!to) return;
    this.clock.jumpTo(to);
    if (from.phase === 'night' && to.day > from.day) this.onDawn(); // jumped over a dawn
  }

  private jumpToNextDawn(): void {
    const cycle = nextDawnCycle(this.clock.timePoint());
    if (cycle === null) return;
    this.clock.wakeAtDawn(cycle);
    this.onDawn();
  }
}

/** Dev-only: logs the average frame rate, frame time and render cost once a second. */
class FrameStats {
  private since = -1;
  private frames = 0;
  private frameSum = 0;
  private workSum = 0;

  record(now: number, frameSeconds: number, workMs: number, info: WebGLInfo): void {
    if (frameSeconds <= 0) return; // the first frame has no interval yet
    if (this.since < 0) this.since = now - frameSeconds * 1000;
    this.frames++;
    this.frameSum += frameSeconds * 1000;
    this.workSum += workMs;
    if (now - this.since < 1000) return;
    const fps = (this.frames * 1000) / (now - this.since);
    console.log(
      `[shiftwall] ${fps.toFixed(1)} fps | frame ${(this.frameSum / this.frames).toFixed(2)} ms | ` +
      `cpu ${(this.workSum / this.frames).toFixed(2)} ms | ${info.render.calls} draws, ${info.render.triangles} tris`,
    );
    this.since = now;
    this.frames = this.frameSum = this.workSum = 0;
  }
}
