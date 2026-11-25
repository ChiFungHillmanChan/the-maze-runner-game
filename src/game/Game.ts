import type { WebGLInfo } from 'three';
import { CONFIG } from '../config';
import { GameClock, type ClockEvent } from '../core/clock';
import { N, cellIdx } from '../core/grid';
import { createWorld, type World } from '../core/world';
import { WallDust, applyPoses, buildMazeMeshes, type MazeMeshes } from '../render/maze';
import { createScene, type SceneKit } from '../render/scene';
import { applySky, skyAt } from '../render/sky';
import { makeTextures } from '../render/textures';
import { DebugOverlay, nextDawnCycle, nextWaveJump } from '../ui/debug';
import { liveBoxSource } from './collision';
import { Input } from './input';
import { newPlayer, stepPlayer, type PlayerState } from './player';

/** Longest logic step. A tab switch or GC pause can hand one frame several seconds (Review Focus 1). */
export const clampDt = (dt: number): number => Math.min(dt, 0.1);

const YARD_CENTRE = cellIdx((N - 1) / 2, (N - 1) / 2);

/** Moving walls shake the camera within this many metres. */
const SHAKE_RADIUS = 12;
/** Peak camera offset in metres, right beside a moving wall; it fades to nothing at SHAKE_RADIUS. */
const SHAKE_AMP = 0.035;

export class Game {
  readonly world: World;
  readonly player: PlayerState;
  readonly view: SceneKit;
  readonly input: Input;
  readonly maze: MazeMeshes;
  readonly clock: GameClock;
  /** Game seconds per real second. The debug keys 1/2/3 set it. */
  timeScale = 1;
  /** Present with ?debug=1. */
  readonly debug: DebugOverlay | null;
  private readonly dust = new WallDust();
  private readonly hint: HTMLElement;
  private readonly stats = import.meta.env.DEV ? new FrameStats() : null;
  private raf = 0;
  private last = -1;

  constructor(container: HTMLElement, uiRoot: HTMLElement, seed: number) {
    this.world = createWorld(seed);
    this.view = createScene(container);

    const tex = makeTextures();
    const anisotropy = Math.min(8, this.view.renderer.capabilities.getMaxAnisotropy());
    for (const t of Object.values(tex)) t.anisotropy = anisotropy;
    this.maze = buildMazeMeshes(this.world, tex);
    this.view.scene.add(this.maze.group);

    this.view.scene.add(this.dust.points);
    this.clock = new GameClock(this.world.vaults.map((v) => v.nights));
    this.player = newPlayer(YARD_CENTRE);

    const canvas = this.view.renderer.domElement;
    this.input = new Input(canvas);
    canvas.addEventListener('click', () => this.input.requestLock());

    this.hint = document.createElement('div');
    this.hint.className = 'hint';
    this.hint.textContent = 'Click to look around · WASD to move · Shift to sprint';
    uiRoot.append(this.hint, Object.assign(document.createElement('div'), { className: 'crosshair' }));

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
    this.debug?.update(now, this.clock.timePoint(), this.player, this.timeScale);

    this.stats?.record(now, elapsed, performance.now() - workStart, this.view.renderer.info);
  };

  private update(dt: number): void {
    for (const e of this.clock.advance(dt * this.timeScale)) this.onClockEvent(e);
    // Walls are posed for the new time first, so one that closed over the player pushes them out this step.
    const input = this.input.poll();
    stepPlayer(this.player, input, liveBoxSource(this.world, this.clock.timePoint()), dt);
    this.hint.hidden = this.input.locked;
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
