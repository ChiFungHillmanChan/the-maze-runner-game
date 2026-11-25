import type { WebGLInfo } from 'three';
import { CONFIG } from '../config';
import { N, cellIdx } from '../core/grid';
import { wallsForState } from '../core/shiftWalls';
import { createWorld, type World } from '../core/world';
import { buildMazeMeshes, type MazeMeshes } from '../render/maze';
import { createScene, type SceneKit } from '../render/scene';
import { makeTextures } from '../render/textures';
import { staticBoxSource, type BoxSource } from './collision';
import { Input } from './input';
import { newPlayer, stepPlayer, type PlayerState } from './player';

/** Longest logic step. A tab switch or GC pause can hand one frame several seconds (Review Focus 1). */
export const clampDt = (dt: number): number => Math.min(dt, 0.1);

const YARD_CENTRE = cellIdx((N - 1) / 2, (N - 1) / 2);

export class Game {
  readonly world: World;
  readonly player: PlayerState;
  readonly view: SceneKit;
  readonly input: Input;
  readonly maze: MazeMeshes;
  private readonly boxes: BoxSource;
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

    this.boxes = staticBoxSource(wallsForState(this.world, this.world.states[0], { gatesClosed: false, openVaults: [] }));
    this.player = newPlayer(YARD_CENTRE);

    const canvas = this.view.renderer.domElement;
    this.input = new Input(canvas);
    canvas.addEventListener('click', () => this.input.requestLock());

    this.hint = document.createElement('div');
    this.hint.className = 'hint';
    this.hint.textContent = 'Click to look around · WASD to move · Shift to sprint';
    uiRoot.append(this.hint, Object.assign(document.createElement('div'), { className: 'crosshair' }));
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

    this.update(clampDt(elapsed));
    this.draw();

    this.stats?.record(now, elapsed, performance.now() - workStart, this.view.renderer.info);
  };

  private update(dt: number): void {
    const input = this.input.poll();
    stepPlayer(this.player, input, this.boxes, dt);
    this.hint.hidden = this.input.locked;
  }

  private draw(): void {
    const { camera, renderer, scene } = this.view;
    const p = this.player;
    camera.position.set(p.x, CONFIG.PLAYER.eye, p.z);
    // Player yaw grows clockwise from above; three.js turns counter-clockwise about +y.
    camera.rotation.set(p.pitch, -p.yaw, 0);
    this.view.followShadow(p.x, p.z);
    renderer.render(scene, camera);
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
