import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { DIRS, EDGE_COUNT, MID, N, SIDE_UNIT, anchorOf, cellCenter, edgeCenter, edgeIsVertical, toGrid } from '../core/grid';
import { isActive, type Husk, type HuskMode } from '../core/husk';
import type { RunWalls } from '../core/shiftWalls';
import { DOOR_BLOCKS_ABOVE, gatePoseAt, shiftPoseAt, stateIndexAt, vaultDoorPoseAt } from '../core/timeline';
import type { World } from '../core/world';
import { gateLeafCenter, shiftWallCenter } from '../core/wallBoxes';
import type { PlayerState } from '../game/player';
import type { WebGLInfo } from 'three';
import { clampView, type MapView } from './pen';

/** N lands this long before a wave, so the clock's own advance fires the wave and its events a moment later. */
const WAVE_LEAD = 0.1;

/**
 * Where the debug N key puts the clock: just before the next wave. Day and dusk lead into this cycle's night;
 * dawn and a night past its last wave lead into the next cycle's. Wave 1 opens the night at t 0, so the jump to it
 * lands at the end of dusk, and the clock's own advance then crosses nightfall. Already inside the lead, it stays put
 * rather than step back in time. The run has no last wave; the null return stays for callers written when it had.
 */
export function nextWaveJump(tp: TimePoint): TimePoint | null {
  if (tp.phase === 'night') {
    const wave = CONFIG.WAVE_TIMES.find((at) => at > tp.t);
    if (wave !== undefined) return { day: tp.day, phase: 'night', t: Math.max(tp.t, wave - WAVE_LEAD) };
  }
  const day = tp.phase === 'day' || tp.phase === 'dusk' ? tp.day : tp.day + 1;
  const lead = CONFIG.WAVE_TIMES[0] - WAVE_LEAD;
  if (lead >= 0) return { day, phase: 'night', t: lead };
  const t = CONFIG.DUSK + lead;
  return { day, phase: 'dusk', t: tp.phase === 'dusk' ? Math.max(tp.t, t) : t };
}

/** The cycle whose dawn the debug D key wakes into: this one's, or the next one's when already in dawn. */
export function nextDawnCycle(tp: TimePoint): number | null {
  return tp.phase === 'dawn' ? tp.day + 1 : tp.day;
}

interface DebugKey {
  code: string;
  alt: boolean;
  label: string;
  fn: () => void;
}

/** 'N' → KeyN, '1' → Digit1, anything else is taken as a KeyboardEvent.code. An "Alt+" prefix needs Alt (Option) held. */
function parseKey(key: string): { code: string; alt: boolean } {
  const alt = key.startsWith('Alt+');
  const k = alt ? key.slice(4) : key;
  const code = /^[A-Z]$/i.test(k) ? `Key${k.toUpperCase()}` : /^[0-9]$/.test(k) ? `Digit${k}` : k;
  return { code, alt };
}

/** The overlay's map shows this many cells across, around the player: the whole 155-cell grid is too small to read. */
export const DEBUG_SPAN = 60;

/** The window of the grid the overlay's map shows: DEBUG_SPAN cells centred on the player at (x, z) metres, kept on the grid. */
export function debugWindow(x: number, z: number): MapView {
  return clampView({ cx: toGrid(x), cy: toGrid(z), span: DEBUG_SPAN });
}

const MAP_PX_PER_M = 2;
const HALF = (N * CONFIG.CELL) / 2;
/** Canvas px per grid unit. */
const UNIT = CONFIG.CELL * MAP_PX_PER_M;
/** The fixed walls are drawn once for the whole grid; the map shows a DEBUG_SPAN window of it. */
const BASE_SIZE = N * UNIT;
const MAP_SIZE = DEBUG_SPAN * UNIT;
const MAP_HZ = 15;
/** World metres to px on the whole-grid base; the map's transform shifts that to its window. */
const toPx = (m: number): number => (m + HALF) * MAP_PX_PER_M;

/** What the overlay shows of the night: every Husk out tonight, how far they see the player, and god mode. */
export interface DebugNight {
  husks: readonly Husk[];
  sight: number;
  god: boolean;
}

const MODE_COLOR: Record<HuskMode, string> = {
  patrol: '#9be89b', investigate: '#ffd84a', chase: '#ff4a4a', search: '#ff9a3c', sniff: '#d68cff', flush: '#ff5cc8', stunned: '#7cc4ff', flee: '#4af0d8',
  called: '#ffffff', raid: '#ff5cb4', struck: '#7cc4ff', reach: '#c9a46a',
};
/** A Husk frozen out of the player's range. */
const FROZEN_COLOR = 'rgba(170, 170, 170, 0.55)';

/**
 * The ?debug=1 overlay: a top-down map of the walls and the player in a DEBUG_SPAN-cell window that follows the player
 * (debugWindow), clock readouts and FPS, and a key registry.
 * Game registers the clock keys; later tasks add theirs with addKey. With `reveal` set, the map also shows the
 * pages still to find, the exit and the vaults.
 */
export class DebugOverlay {
  reveal = false;
  private readonly root: HTMLElement;
  private readonly ctx: CanvasRenderingContext2D;
  /** Fixed walls and the boundary, drawn once. */
  private readonly base: HTMLCanvasElement;
  private readonly readout: HTMLElement;
  private readonly legend: HTMLElement;
  private readonly keys: DebugKey[] = [];
  private fps = 0;
  private frames = 0;
  private since = -1;
  private lastDraw = -Infinity;
  /** Whether a world point (metres) falls in the map's window, or a cell beyond it: set by each drawMap. */
  private inWindow: (x: number, z: number) => boolean = () => true;

  constructor(uiRoot: HTMLElement, private readonly world: World, private readonly doc: Document = uiRoot.ownerDocument) {
    this.root = doc.createElement('div');
    this.root.className = 'debug';
    const map = doc.createElement('canvas');
    map.width = map.height = MAP_SIZE;
    this.ctx = map.getContext('2d')!;
    this.base = this.drawBase();
    this.readout = doc.createElement('pre');
    this.legend = doc.createElement('pre');
    this.legend.className = 'debug-keys';
    this.root.append(map, this.readout, this.legend);
    uiRoot.append(this.root);
    // Capture on the window runs before the game's own document listeners, so a debug key never reaches them.
    doc.defaultView?.addEventListener('keydown', this.onKeyDown, true);
  }

  /** Registers a debug key: a letter or digit, optionally "Alt+" first for keys the game itself uses. */
  addKey(key: string, label: string, fn: () => void): void {
    this.keys.push({ ...parseKey(key), label, fn });
    this.legend.textContent = this.keys.map((k) => `${k.alt ? 'Alt+' : ''}${k.code.replace(/^(Key|Digit)/, '')}  ${k.label}`).join('\n');
  }

  /** Call once per frame. `now` is the rAF timestamp in ms; `pagesTaken` is indexed by page - 1. */
  update(
    now: number, tp: TimePoint, player: PlayerState, timeScale: number, pagesTaken: readonly boolean[], night: DebugNight | undefined,
    run: Readonly<RunWalls>,
  ): void {
    this.frames++;
    if (this.since < 0) this.since = now;
    if (now - this.since >= 500) {
      this.fps = (this.frames * 1000) / (now - this.since);
      this.frames = 0;
      this.since = now;
    }
    if (now - this.lastDraw < 1000 / MAP_HZ) return;
    this.lastDraw = now;
    const near = night ? night.husks.filter((h) => isActive(h, player.x, player.z)).length : 0;
    this.readout.textContent =
      `day ${tp.day}  ${tp.phase}  t ${tp.t.toFixed(1)}\n` +
      `state ${stateIndexAt(tp)}  time x${timeScale}\n` +
      (night ? `husks ${night.husks.length} (${near} near)  sight ${night.sight} m${night.god ? '  GOD' : ''}\n` : '') +
      `${this.fps.toFixed(0)} fps`;
    this.drawMap(tp, player, pagesTaken, run);
    if (night) this.drawHusks(night.husks, player);
  }

  dispose(): void {
    this.doc.defaultView?.removeEventListener('keydown', this.onKeyDown, true);
    this.root.remove();
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    const k = this.keys.find((key) => key.code === e.code && key.alt === e.altKey);
    if (!k) return;
    e.preventDefault();
    e.stopPropagation();
    k.fn();
  };

  private drawBase(): HTMLCanvasElement {
    const c = this.doc.createElement('canvas');
    c.width = c.height = BASE_SIZE;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(20, 18, 14, 0.85)';
    g.fillRect(0, 0, BASE_SIZE, BASE_SIZE);
    const yard0 = toPx((CONFIG.YARD_MIN - MID) * CONFIG.CELL - CONFIG.CELL / 2);
    const yard1 = toPx((CONFIG.YARD_MAX - MID) * CONFIG.CELL + CONFIG.CELL / 2);
    g.fillStyle = 'rgba(70, 100, 50, 0.6)';
    g.fillRect(yard0, yard0, yard1 - yard0, yard1 - yard0);
    g.strokeStyle = '#a49c8c';
    g.lineWidth = 1.5;
    g.beginPath();
    for (let e = 0; e < EDGE_COUNT; e++) if (this.world.fixed[e] === 1) segment(g, edgeCenter(e), edgeIsVertical(e), CONFIG.CELL);
    g.rect(0.75, 0.75, BASE_SIZE - 1.5, BASE_SIZE - 1.5);
    g.stroke();
    return c;
  }

  /** The window around the player, then the walls and doors in it. Leaves the window's transform on for drawHusks. */
  private drawMap(tp: TimePoint, p: PlayerState, pagesTaken: readonly boolean[], run: Readonly<RunWalls>): void {
    const g = this.ctx;
    const win = debugWindow(p.x, p.z);
    const reach = win.span / 2 + 1;
    this.inWindow = (x, z) => Math.abs(toGrid(x) - win.cx) <= reach && Math.abs(toGrid(z) - win.cy) <= reach;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, MAP_SIZE, MAP_SIZE);
    g.setTransform(1, 0, 0, 1, -(win.cx - win.span / 2) * UNIT, -(win.cy - win.span / 2) * UNIT);
    g.drawImage(this.base, 0, 0);
    g.lineWidth = 2;

    const shift = shiftPoseAt(this.world, tp);
    for (const sw of this.world.shiftWalls) {
      const pose = shift[sw.id];
      const c = shiftWallCenter(sw, pose);
      if (!this.inWindow(c.x, c.z)) continue;
      g.strokeStyle = pose > 0 && pose < 1 ? '#ffb040' : '#6fa8d8';
      g.beginPath();
      segment(g, c, edgeIsVertical(sw.edges[0]), CONFIG.CELL);
      g.stroke();
    }

    const gate = gatePoseAt(tp, run.gatesHeld);
    if (gate > 0) {
      g.strokeStyle = '#e0e0e0';
      g.beginPath();
      for (const d of DIRS) {
        const e = this.world.base.gateEdges[d];
        for (const side of [-1, 1] as const) segment(g, gateLeafCenter(e, side, gate), edgeIsVertical(e), CONFIG.CELL / 2);
      }
      g.stroke();
    }

    this.world.vaults.forEach((v) => {
      const c = edgeCenter(v.door);
      const open = vaultDoorPoseAt(v, tp) <= DOOR_BLOCKS_ABOVE;
      g.strokeStyle = open ? 'rgba(200, 120, 70, 0.35)' : '#c87846';
      g.beginPath();
      segment(g, c, edgeIsVertical(v.door), CONFIG.CELL);
      g.stroke();
    });

    const core = this.world.base.sealed.door;
    g.strokeStyle = run.coreDoorOpen ? 'rgba(200, 120, 70, 0.35)' : '#c87846';
    g.beginPath();
    segment(g, edgeCenter(core), edgeIsVertical(core), CONFIG.CELL);
    g.stroke();

    if (this.reveal) this.drawReveal(pagesTaken);

    const x = toPx(p.x), z = toPx(p.z);
    g.strokeStyle = g.fillStyle = '#ff4040';
    g.beginPath();
    g.arc(x, z, 3, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(x, z);
    g.lineTo(x + Math.sin(p.yaw) * 9, z - Math.cos(p.yaw) * 9);
    g.stroke();
  }

  /**
   * Every Husk: one in the player's range as a dot coloured by its mode, with a facing tick and the mode written beside
   * it; one frozen out of range as a small grey dot.
   */
  private drawHusks(husks: readonly Husk[], p: PlayerState): void {
    const g = this.ctx;
    g.lineWidth = 1.5;
    g.font = '9px ui-monospace, Menlo, monospace';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    for (const h of husks) {
      if (!this.inWindow(h.x, h.z)) continue;
      const x = toPx(h.x), z = toPx(h.z);
      if (!isActive(h, p.x, p.z)) {
        g.fillStyle = FROZEN_COLOR;
        g.beginPath();
        g.arc(x, z, 2, 0, Math.PI * 2);
        g.fill();
        continue;
      }
      g.fillStyle = g.strokeStyle = MODE_COLOR[h.mode];
      g.beginPath();
      g.arc(x, z, 3.5, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.moveTo(x, z);
      g.lineTo(x + Math.sin(h.heading) * 8, z - Math.cos(h.heading) * 8);
      g.stroke();
      g.fillText(h.mode, x + 6, z - 6);
    }
  }

  /** Vault cells boxed in orange, the exit as a green bar on its wall, the pages still to find as numbered dots. */
  private drawReveal(pagesTaken: readonly boolean[]): void {
    const g = this.ctx;
    const cell = CONFIG.CELL * MAP_PX_PER_M;
    g.lineWidth = 1.5;
    g.strokeStyle = '#ff9a3c';
    for (const v of this.world.vaults) {
      const c = cellCenter(v.cell);
      g.strokeRect(toPx(c.x) - cell / 2 + 1, toPx(c.z) - cell / 2 + 1, cell - 2, cell - 2);
    }

    const e = this.world.exit;
    const c = cellCenter(e.cell);
    const [nx, nz] = SIDE_UNIT[e.side];
    g.lineWidth = 4;
    g.strokeStyle = '#5cff8a';
    g.beginPath();
    segment(g, { x: c.x + (nx * CONFIG.CELL) / 2, z: c.z + (nz * CONFIG.CELL) / 2 }, e.side === 'E' || e.side === 'W', CONFIG.CELL);
    g.stroke();

    g.font = 'bold 8px ui-monospace, Menlo, monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const pp of this.world.pages) {
      if (pp.held || pagesTaken[pp.page - 1]) continue; // a held page hangs on no wall
      const a = anchorOf(pp.cell, pp.side);
      g.fillStyle = '#ffd84a';
      g.beginPath();
      g.arc(toPx(a.x), toPx(a.z), 4.5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#1a1408';
      g.fillText(String(pp.page), toPx(a.x), toPx(a.z) + 0.5);
    }
  }
}

/** Adds to the path a wall of length `len` centred at `c`, along z when `alongZ`. */
function segment(g: CanvasRenderingContext2D, c: { x: number; z: number }, alongZ: boolean, len: number): void {
  const h = len / 2;
  if (alongZ) {
    g.moveTo(toPx(c.x), toPx(c.z - h));
    g.lineTo(toPx(c.x), toPx(c.z + h));
  } else {
    g.moveTo(toPx(c.x - h), toPx(c.z));
    g.lineTo(toPx(c.x + h), toPx(c.z));
  }
}

/** Dev-only: logs the average frame rate, frame time and render cost once a second. */
export class FrameStats {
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
