import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { DIRS, EDGE_COUNT, N, edgeCenter, edgeIsVertical } from '../core/grid';
import type { Layout } from '../core/layout';
import { gatePoseAt, shiftPoseAt, stateIndexAt, vaultDoorPoseAt } from '../core/timeline';
import { gateLeafCenter, shiftWallCenter } from '../game/collision';
import type { PlayerState } from '../game/player';

/** N lands this long before a wave, so the clock's own advance fires the wave and its events a moment later. */
const WAVE_LEAD = 0.1;

/**
 * Where the debug N key puts the clock: just before the next wave. Day and dusk lead into this cycle's night;
 * dawn and a night past its last wave lead into the next cycle's. Null when no wave is left in the run.
 */
export function nextWaveJump(tp: TimePoint): TimePoint | null {
  if (tp.phase === 'night') {
    const wave = CONFIG.WAVE_TIMES.find((at) => at > tp.t);
    if (wave !== undefined) return { day: tp.day, phase: 'night', t: Math.max(tp.t, wave - WAVE_LEAD) };
  }
  const day = tp.phase === 'day' || tp.phase === 'dusk' ? tp.day : tp.day + 1;
  return day <= CONFIG.DAYS ? { day, phase: 'night', t: CONFIG.WAVE_TIMES[0] - WAVE_LEAD } : null;
}

/** The cycle whose dawn the debug D key wakes into: this one's, or the next one's when already in dawn. */
export function nextDawnCycle(tp: TimePoint): number | null {
  const cycle = tp.phase === 'dawn' ? tp.day + 1 : tp.day;
  return cycle <= CONFIG.DAYS ? cycle : null;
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

const MAP_PX_PER_M = 2;
const HALF = (N * CONFIG.CELL) / 2;
const MAP_SIZE = N * CONFIG.CELL * MAP_PX_PER_M;
const MAP_HZ = 15;
const toPx = (m: number): number => (m + HALF) * MAP_PX_PER_M;

/**
 * The ?debug=1 overlay: a top-down map of the walls and the player, clock readouts and FPS, and a key registry.
 * Game registers the clock keys; later tasks add theirs with addKey.
 */
export class DebugOverlay {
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

  constructor(uiRoot: HTMLElement, private readonly world: Layout, private readonly doc: Document = uiRoot.ownerDocument) {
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

  /** Call once per frame. `now` is the rAF timestamp in ms. */
  update(now: number, tp: TimePoint, player: PlayerState, timeScale: number): void {
    this.frames++;
    if (this.since < 0) this.since = now;
    if (now - this.since >= 500) {
      this.fps = (this.frames * 1000) / (now - this.since);
      this.frames = 0;
      this.since = now;
    }
    if (now - this.lastDraw < 1000 / MAP_HZ) return;
    this.lastDraw = now;
    this.readout.textContent =
      `day ${tp.day}  ${tp.phase}  t ${tp.t.toFixed(1)}\n` +
      `state ${stateIndexAt(tp)}  time x${timeScale}\n` +
      `${this.fps.toFixed(0)} fps`;
    this.drawMap(tp, player);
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
    c.width = c.height = MAP_SIZE;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(20, 18, 14, 0.85)';
    g.fillRect(0, 0, MAP_SIZE, MAP_SIZE);
    const yard0 = toPx((CONFIG.YARD_MIN - (N - 1) / 2) * CONFIG.CELL - CONFIG.CELL / 2);
    const yard1 = toPx((CONFIG.YARD_MAX - (N - 1) / 2) * CONFIG.CELL + CONFIG.CELL / 2);
    g.fillStyle = 'rgba(70, 100, 50, 0.6)';
    g.fillRect(yard0, yard0, yard1 - yard0, yard1 - yard0);
    g.strokeStyle = '#a49c8c';
    g.lineWidth = 1.5;
    g.beginPath();
    for (let e = 0; e < EDGE_COUNT; e++) if (this.world.fixed[e] === 1) segment(g, edgeCenter(e), edgeIsVertical(e), CONFIG.CELL);
    g.rect(0.75, 0.75, MAP_SIZE - 1.5, MAP_SIZE - 1.5);
    g.stroke();
    return c;
  }

  private drawMap(tp: TimePoint, p: PlayerState): void {
    const g = this.ctx;
    g.clearRect(0, 0, MAP_SIZE, MAP_SIZE);
    g.drawImage(this.base, 0, 0);
    g.lineWidth = 2;

    const shift = shiftPoseAt(this.world, tp);
    for (const sw of this.world.shiftWalls) {
      const pose = shift[sw.id];
      g.strokeStyle = pose > 0 && pose < 1 ? '#ffb040' : '#6fa8d8';
      g.beginPath();
      segment(g, shiftWallCenter(sw, pose), edgeIsVertical(sw.edges[0]), CONFIG.CELL);
      g.stroke();
    }

    const gate = gatePoseAt(tp);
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
      const open = vaultDoorPoseAt(v, tp) <= 0.1;
      g.strokeStyle = open ? 'rgba(200, 120, 70, 0.35)' : '#c87846';
      g.beginPath();
      segment(g, c, edgeIsVertical(v.door), CONFIG.CELL);
      g.stroke();
    });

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
