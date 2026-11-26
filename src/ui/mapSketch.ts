import { CONFIG } from '../config';
import { MID, cellIdx, cellXY, edgeCells, toGrid, type Dir } from '../core/grid';
import type { MapMemory } from '../core/mapMemory';
import type { RunState } from '../core/rules';
import { SECTORS } from '../core/sectors';
import type { World } from '../core/world';
import type { PlayerState } from '../game/player';
import type { MapStage } from '../people/runnerTypes';
import { PAD, clampView, mapScale, viewCells, type MapView } from './pen';

// The pencil sketch of the maze as the player knows it, shared by the journal's map and the corner mini map, with the
// small rules about what the map shows: where a zone's letter stands, the mini map's window, and the pen's refusal
// while there is no map.

/** The square ring (sectors ringDist) the zone letters stand on, along each wedge's middle bearing. */
export const ZONE_LABEL_RING = 45;

/** The zone letters' size on the journal's map, in CSS px at every zoom. */
const ZONE_LETTER_PX = 64;

/** The mini map's lines are drawn this much thinner than the journal's. */
const MINI_LINE_SCALE = 0.7;

/** Stale cells: their walls and wash are drawn at this opacity, under diagonal hatching. */
const STALE_ALPHA = 0.4;
const GRAPHITE = '38, 33, 28';
const RED_PENCIL = '#a33a2c';

/** What the sketch draws from: the run's world, what the map knows, and the player. */
export interface SketchArgs {
  world: World;
  memory: MapMemory;
  run: RunState;
  player: PlayerState;
  stateIndex: number;
}

/**
 * How the sketch is drawn: on a canvas `size` CSS px square at `dpr` device px each. `mini` is the corner map: thinner
 * lines, no labels and no margin. `sealedShown` (stage 3) adds the sealed block's outline, and on the journal its name.
 */
export interface SketchStyle {
  size: number;
  dpr: number;
  mini: boolean;
  sealedShown: boolean;
}

/**
 * Where zone `zone`'s letter stands, in grid units (cell i spans [i, i + 1)): on the square ring ZONE_LABEL_RING out
 * from the middle cell, along the wedge's middle bearing (zone A due north, then clockwise).
 */
export function zoneLabelPoint(zone: number): { x: number; y: number } {
  const bearing = (zone * 2 * Math.PI) / SECTORS.length;
  const dx = Math.sin(bearing), dy = -Math.cos(bearing); // north is up
  const out = ZONE_LABEL_RING / Math.max(Math.abs(dx), Math.abs(dy));
  return { x: MID + 0.5 + dx * out, y: MID + 0.5 + dy * out };
}

/**
 * The mini map's window: `span` cells across, centred on the player at world (`px`, `pz`) metres, and moved as little
 * as it takes to stay on the grid.
 */
export function miniView(px: number, pz: number, span: number = CONFIG.MAP.mini.span): MapView {
  return clampView({ cx: toGrid(px), cy: toGrid(pz), span });
}

/** What M says when there is no pen to take up: there is no map at all before the runner test (stage 0). */
export function penRefusal(stage: MapStage): string | null {
  return stage === 0 ? 'You have no map yet.' : null;
}

/** The margin round the sketch's window, in CSS px: the journal's PAD, and none on the mini map. */
const windowPad = (mini: boolean): number => (mini ? 0 : PAD);

/** Clips what follows to the map's window: the canvas inside its margin. */
export function clipToWindow(g: CanvasRenderingContext2D, size: number, pad = PAD): void {
  g.beginPath();
  g.rect(pad, pad, size - 2 * pad, size - 2 * pad);
  g.clip();
}

/**
 * The pencil sketch of the maze as the player knows it, onto a map canvas `style.size` CSS px square showing `view`.
 * Only the cells in view are drawn (viewCells), clipped to the window, so the cost follows the zoom, not the grid.
 */
export function sketchMap(
  g: CanvasRenderingContext2D, { world, memory, run, player, stateIndex }: SketchArgs, view: MapView,
  { size, dpr, mini, sealedShown }: SketchStyle,
): void {
  const backing = g.canvas.width;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, backing, backing);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);

  const pad = windowPad(mini);
  /** Line widths: the mini map's are thinner. */
  const line = mini ? MINI_LINE_SCALE : 1;
  /** CSS px per cell, and where grid (0, 0) falls on the canvas. */
  const cell = mini ? size / view.span : mapScale(size, view);
  const ox = size / 2 - view.cx * cell;
  const oy = size / 2 - view.cy * cell;
  const cellX = (c: number): number => ox + cellXY(c)[0] * cell;
  const cellY = (c: number): number => oy + cellXY(c)[1] * cell;
  /** World metres to map px. North (-z) is up. */
  const mx = (x: number): number => ox + toGrid(x) * cell;
  const mz = (z: number): number => oy + toGrid(z) * cell;
  const area = viewCells(view);
  const { x0, y0, x1, y1 } = area;
  const inView = (c: number): boolean => {
    const [x, y] = cellXY(c);
    return x >= x0 && x <= x1 && y >= y0 && y <= y1;
  };
  g.save();
  clipToWindow(g, size, pad);

  // Seen floor: a faint wash, fresh cells full strength, stale ones faded and hatched.
  const hatch = new Path2D();
  g.fillStyle = `rgba(${GRAPHITE}, 0.09)`;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const c = cellIdx(x, y);
      if (memory.seen[c] < 0) continue;
      const stale = memory.isStale(world, c, stateIndex);
      g.globalAlpha = stale ? STALE_ALPHA : 1;
      g.fillRect(cellX(c), cellY(c), cell, cell);
      if (stale) hatchCell(hatch, cellX(c), cellY(c), cell);
    }
  }
  g.globalAlpha = STALE_ALPHA;
  g.strokeStyle = `rgb(${GRAPHITE})`;
  g.lineWidth = 0.8 * line;
  g.stroke(hatch);
  g.globalAlpha = 1;

  // The zone letters, large and faint, under the walls: they read through a fully charted maze without hiding it
  // (the journal's map only).
  if (!mini) {
    g.font = `bold ${ZONE_LETTER_PX}px Georgia, 'Times New Roman', serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = `rgba(${GRAPHITE}, 0.2)`;
    for (const s of SECTORS) {
      const p = zoneLabelPoint(s.id);
      g.fillText(s.letter, ox + p.x * cell, oy + p.y * cell);
    }
  }

  // The base's outline, always known: it is where every run starts. It is square, so one span serves both axes.
  const yardX = ox + CONFIG.YARD_MIN * cell, yardY = oy + CONFIG.YARD_MIN * cell;
  const yardW = (CONFIG.YARD_MAX + 1 - CONFIG.YARD_MIN) * cell;
  g.setLineDash([4, 4]);
  g.strokeStyle = `rgba(${GRAPHITE}, 0.55)`;
  g.lineWidth = line;
  g.strokeRect(yardX - 3, yardY - 3, yardW + 6, yardW + 6);
  g.setLineDash([]);
  if (!mini) label(g, 'the base', yardX + yardW / 2, yardY + Math.max(10, cell * 0.6), 13, `rgba(${GRAPHITE}, 0.6)`);

  // Stage 3: the sealed block's outline, and its name, though nothing inside it is charted.
  if (sealedShown) {
    const s = world.base.sealed;
    const sx = ox + s.x0 * cell, sy = oy + s.y0 * cell;
    const sw = (s.x1 + 1 - s.x0) * cell, sh = (s.y1 + 1 - s.y0) * cell;
    g.setLineDash([6, 4]);
    g.strokeStyle = RED_PENCIL;
    g.lineWidth = 1.2 * line;
    g.strokeRect(sx, sy, sw, sh);
    g.setLineDash([]);
    if (!mini) label(g, 'Sealed', sx + sw / 2, sy + sh / 2, 13, RED_PENCIL);
  }

  // Walls in pencil: a heavy stroke and a lighter second pass, both a little off true.
  // The core door is drawn open once the run has opened it; vault doors stay drawn shut, the gates open.
  const walls = memory.knownWalls(world, stateIndex, run, area);
  // Lines thin out as the cells shrink, or the whole-grid view is all graphite.
  const heavy = Math.min(2, Math.max(0.9, cell * 0.16)) * line;
  for (const pass of [0, 1]) {
    for (const isStale of [false, true]) {
      g.globalAlpha = isStale ? STALE_ALPHA : 1;
      g.strokeStyle = `rgba(${GRAPHITE}, ${pass === 0 ? 0.85 : 0.35})`;
      g.lineWidth = pass === 0 ? heavy : heavy / 2;
      g.lineCap = 'round';
      g.beginPath();
      for (const w of walls) {
        if (w.stale !== isStale) continue;
        sketchWall(g, cellX(w.cell), cellY(w.cell), cell, w.side, w.cell * 4 + 'NESW'.indexOf(w.side), pass);
      }
      g.stroke();
    }
  }
  g.globalAlpha = 1;

  // Landmarks, vaults and the exit, each once the player has laid eyes on it. Labels keep clear of their marks
  // however small the cells are drawn.
  for (const { cell: c, name } of world.landmarks) {
    if (memory.seen[c] < 0 || !inView(c)) continue;
    const x = cellX(c) + cell / 2, y = cellY(c) + cell / 2;
    g.strokeStyle = g.fillStyle = `rgb(${GRAPHITE})`;
    g.lineWidth = 1.2 * line;
    g.beginPath();
    g.arc(x, y, Math.max(4, cell * 0.28), 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(x, y, 1.6, 0, Math.PI * 2);
    g.fill();
    if (!mini) label(g, name, x, y + Math.max(12, cell * 0.8), 11, `rgb(${GRAPHITE})`);
  }
  for (const v of world.vaults) {
    // The door is a wall of the cell in front of it, so seeing that cell is seeing the vault.
    const [a, b] = edgeCells(v.door);
    if ((memory.seen[a] < 0 && memory.seen[b] < 0) || !(inView(a) || inView(b))) continue;
    const x = (cellX(a) + cellX(b)) / 2 + cell / 2, y = (cellY(a) + cellY(b)) / 2 + cell / 2;
    g.fillStyle = RED_PENCIL;
    g.fillRect(x - 3.5, y - 3.5, 7, 7);
    if (!mini) label(g, 'vault', x, y - Math.max(10, cell * 0.55), 11, RED_PENCIL);
  }
  const { cell: exitCell, side: exitSide } = world.exit;
  if (memory.seen[exitCell] >= 0 && inView(exitCell)) {
    g.strokeStyle = RED_PENCIL;
    g.lineWidth = 4 * line;
    g.beginPath();
    sideLine(g, cellX(exitCell), cellY(exitCell), cell, exitSide, 0);
    g.stroke();
    // The label sits inside the maze, clear of the boundary wall the door is cut into.
    const [ix, iy] = { N: [0, 1], S: [0, -1], E: [-1.6, 0], W: [1.6, 0] }[exitSide];
    if (!mini) label(g, 'way out', cellX(exitCell) + (0.5 + ix) * cell, cellY(exitCell) + (0.5 + iy) * cell, 11, RED_PENCIL);
  }

  // The player: an arrow along their facing.
  const px = mx(player.x), pz = mz(player.z);
  const r = Math.max(5, cell * 0.38);
  g.save();
  g.translate(px, pz);
  g.rotate(player.yaw);
  g.fillStyle = RED_PENCIL;
  g.beginPath();
  g.moveTo(0, -r);
  g.lineTo(r * 0.65, r * 0.75);
  g.lineTo(0, r * 0.35);
  g.lineTo(-r * 0.65, r * 0.75);
  g.closePath();
  g.fill();
  g.restore();
  g.restore(); // the window's clip

  if (!mini) label(g, 'N', size - PAD, PAD / 2, 12, `rgba(${GRAPHITE}, 0.7)`);
}

/** A small, stable wobble in -1..1 per (wall, salt), so the pencil lines don't shimmer between redraws. */
function wobble(n: number, salt: number): number {
  let h = Math.imul(n ^ (salt * 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 0xffffffff) * 2 - 1;
}

/** Diagonal lines across a cell, spaced so that neighbouring hatched cells join up. */
function hatchCell(p: Path2D, x: number, y: number, s: number): void {
  for (const k of [0.5, 1, 1.5]) {
    const c = k * s;
    p.moveTo(x + Math.max(0, c - s), y + Math.min(s, c));
    p.lineTo(x + Math.min(s, c), y + Math.max(0, c - s));
  }
}

/** Adds one side of the cell at (x, y) to the path, nudged off true by `jitter` px at each end. */
function sideLine(g: CanvasRenderingContext2D, x: number, y: number, s: number, side: Dir, jitter: number, seed = 0): void {
  const j = (salt: number): number => wobble(seed, salt) * jitter;
  const over = 0.6 + j(5); // pencil overshoots the corners a little
  switch (side) {
    case 'N': g.moveTo(x - over, y + j(1)); g.lineTo(x + s + over, y + j(2)); break;
    case 'S': g.moveTo(x - over, y + s + j(1)); g.lineTo(x + s + over, y + s + j(2)); break;
    case 'W': g.moveTo(x + j(1), y - over); g.lineTo(x + j(2), y + s + over); break;
    case 'E': g.moveTo(x + s + j(1), y - over); g.lineTo(x + s + j(2), y + s + over); break;
  }
}

function sketchWall(g: CanvasRenderingContext2D, x: number, y: number, s: number, side: Dir, id: number, pass: number): void {
  sideLine(g, x, y, s, side, pass === 0 ? 0.5 : 1.1, id * 2 + pass);
}

function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, color: string): void {
  g.font = `italic ${px}px Georgia, 'Times New Roman', serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(text, x, y);
}
