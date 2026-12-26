import { cjkFaces, tr } from '../core/i18n';
import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { MID, N, cellIdx, edgeCells, edgeIsVertical, toGrid, type Dir } from '../core/grid';
import type { CellArea, MapMemory } from '../core/mapMemory';
import type { RunState } from '../core/rules';
import { SECTORS } from '../core/sectors';
import { activeShift, shiftingIds } from '../core/timeline';
import type { World } from '../core/world';
import type { PlayerState } from '../game/player';
import type { MapStage } from '../people/runnerTypes';
import type { GlowView } from './glowMarks';
import type { SurveyChart } from './mapSurvey';
import { PAPER_INKS } from './glyphs';
import { PAD, mapScale, viewCells, type MapView } from './pen';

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
/** The board's lock marks: a bar this many CSS px wide along a passage locked now... */
const LOCK_BAR_PX = 3.5;
/** ...and a cross of strokes this wide on a passage the coming night newly locks, reaching this share of a cell each way. */
const LOCK_CROSS_PX = 2;
const LOCK_CROSS_SIZE = 0.3;
/** Either mark reaches at least this many CSS px each way from the passage's middle, so it reads on the whole-grid map. */
const LOCK_MARK_MIN_PX = 3;
const GRAPHITE = '38, 33, 28';
const RED_PENCIL = PAPER_INKS.pencil;

// The sketch's inks and dashes, made once: the mini map redraws four times a second for the whole run.
const WASH = `rgba(${GRAPHITE}, 0.09)`;
const PENCIL = `rgb(${GRAPHITE})`;
const ZONE_LETTER_INK = `rgba(${GRAPHITE}, 0.2)`;
const ZONE_LETTER_FONT = `bold ${ZONE_LETTER_PX}px Georgia, 'Times New Roman', serif`;
const BASE_LINE = `rgba(${GRAPHITE}, 0.55)`;
const BASE_LABEL = `rgba(${GRAPHITE}, 0.6)`;
const NORTH_LABEL = `rgba(${GRAPHITE}, 0.7)`;
const WALL_PASSES = [`rgba(${GRAPHITE}, 0.85)`, `rgba(${GRAPHITE}, 0.35)`] as const;
const BASE_DASH = [4, 4];
const SHIFT_DASH = [2, 2];
const SEALED_DASH = [6, 4];
const NO_DASH: number[] = [];
/** Where the exit's label sits, in cells from the exit cell's middle: inside the maze, clear of the boundary wall. */
const EXIT_LABEL_AT: Readonly<Record<Dir, readonly [number, number]>> = { N: [0, 1], S: [0, -1], E: [-1.6, 0], W: [1.6, 0] };

/** A cell's column and row, as cellXY gives them, without making a pair. */
const colOf = (c: number): number => c % N;
const rowOf = (c: number): number => Math.floor(c / N);

/** Whether cell `c` is in `area`. */
function inArea(area: CellArea, c: number): boolean {
  const x = colOf(c), y = rowOf(c);
  return x >= area.x0 && x <= area.x1 && y >= area.y0 && y <= area.y1;
}

/** One axis of the mini map's window: the centre that keeps `span` cells on the grid, as pen's clampView keeps it. */
const clampCentre = (c: number, span: number): number => (span >= N ? N / 2 : Math.min(N - span / 2, Math.max(span / 2, c)));

/** What the sketch draws from: the run's world, what the map knows, and the player. */
export interface SketchArgs {
  chart?: SurveyChart;
  world: World;
  memory: MapMemory;
  run: RunState;
  player: PlayerState;
  stateIndex: number;
  /** The live clock, to show the departing edge of a shift only until the wall locks. */
  tp?: TimePoint;
  /**
   * What the player has seen themselves, without the runners' charting `memory` may carry (C3): a vault is marked from
   * this alone, so a runner's chart never gives one away. Leave it out and `memory` stands for it.
   */
  own?: MapMemory;
  /**
   * The board's locks (from stage 1; chartBoard boardLocks): the edges locked `now`, drawn as a red bar across the
   * passage, and the ones the `coming` nightfall newly locks, drawn as a red cross. None without a board.
   */
  locks?: { readonly now: readonly number[]; readonly coming: readonly number[] };
  /** The glow (stage 4): the corner map draws its Husks' footprints over the sketch (glowMarks). None, or null, for none. */
  glow?: GlowView | null;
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
 * as it takes to stay on the grid (clampView's window). It is written into `into` when one is given (the mini map's
 * own, kept across ticks), else into a new view.
 */
export function miniView(px: number, pz: number, span: number = CONFIG.MAP.mini.span, into?: MapView): MapView {
  const v = into ?? { cx: 0, cy: 0, span };
  v.cx = clampCentre(toGrid(px), span);
  v.cy = clampCentre(toGrid(pz), span);
  v.span = span;
  return v;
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
 * Only the cells in view are drawn (viewCells), clipped to the window, so the cost follows the zoom, not the grid. The
 * mini map draws it four times a second, so it makes as little as it can along the way: no paths or closures (the lock marks'
 * and the vaults' edgeCells make one pair each).
 */
export function sketchMap(
  g: CanvasRenderingContext2D, { world, memory, own, run, player, stateIndex, tp, locks, chart }: SketchArgs, view: MapView,
  { size, dpr, mini, sealedShown }: SketchStyle,
): void {
  const backing = g.canvas.width;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, backing, backing);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);

  /** Line widths: the mini map's are thinner. */
  const line = mini ? MINI_LINE_SCALE : 1;
  /** CSS px per cell, and where grid (0, 0) falls on the canvas: cell (x, y)'s corner is (ox + x·cell, oy + y·cell). */
  const cell = mini ? size / view.span : mapScale(size, view);
  const ox = size / 2 - view.cx * cell;
  const oy = size / 2 - view.cy * cell;
  const area = viewCells(view);
  const { x0, y0, x1, y1 } = area;
  g.save();
  clipToWindow(g, size, windowPad(mini));

  // Seen floor: a faint wash, fresh cells full strength, stale ones faded and hatched. The hatching gathers in the
  // context's path (fillRect leaves it be) and is stroked once after.
  g.beginPath();
  g.fillStyle = WASH;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const c = cellIdx(x, y);
      if (memory.seen[c] < 0) continue;
      const stale = memory.isStale(world, c, stateIndex);
      g.globalAlpha = stale ? STALE_ALPHA : 1;
      g.fillRect(ox + x * cell, oy + y * cell, cell, cell);
      if (stale) hatchCell(g, ox + x * cell, oy + y * cell, cell);
    }
  }
  g.globalAlpha = STALE_ALPHA;
  g.strokeStyle = PENCIL;
  g.lineWidth = 0.8 * line;
  g.stroke();
  g.globalAlpha = 1;

  // The zone letters, large and faint, under the walls: they read through a fully charted maze without hiding it
  // (the journal's map only).
  if (!mini) {
    // Leave space between neighbouring destinations on a phone's overview.
    const small = chart && size < 410 && cell < 4;
    const letter = small ? Math.round(size / 10) : ZONE_LETTER_PX;
    g.font = small ? `bold ${letter}px Georgia, serif` : ZONE_LETTER_FONT;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = ZONE_LETTER_INK;
    for (const s of SECTORS) {
      const p = zoneLabelPoint(s.id);
      g.fillText(s.letter, ox + p.x * cell, oy + p.y * cell);
      if (chart && !small) {
        g.save();
        label(g, chart.zones[s.id]!.total + '/' + chart.zones[s.id]!.of, ox + p.x * cell, oy + p.y * cell + ZONE_LETTER_PX / 2, 13, BASE_LABEL);
        g.restore();
      }
    }
  }

  // The base's outline, always known: it is where every run starts. It is square, so one span serves both axes.
  const yardX = ox + CONFIG.YARD_MIN * cell, yardY = oy + CONFIG.YARD_MIN * cell;
  const yardW = (CONFIG.YARD_MAX + 1 - CONFIG.YARD_MIN) * cell;
  g.setLineDash(BASE_DASH);
  g.strokeStyle = BASE_LINE;
  g.lineWidth = line;
  g.strokeRect(yardX - 3, yardY - 3, yardW + 6, yardW + 6);
  g.setLineDash(NO_DASH);
  if (!mini && (!chart || yardW > 75)) label(g, 'the base', yardX + yardW / 2, yardY + Math.max(10, cell * 0.6), 13, BASE_LABEL);

  // Stage 3: the sealed block's outline, and its name, though nothing inside it is charted.
  if (sealedShown || chart?.sealed) {
    const s = world.base.sealed;
    const sx = ox + s.x0 * cell, sy = oy + s.y0 * cell;
    const sw = (s.x1 + 1 - s.x0) * cell, sh = (s.y1 + 1 - s.y0) * cell;
    g.setLineDash(SEALED_DASH);
    g.strokeStyle = RED_PENCIL;
    g.lineWidth = 1.2 * line;
    g.strokeRect(sx, sy, sw, sh);
    g.setLineDash(NO_DASH);
    if (!mini) label(g, 'Sealed', sx + sw / 2, sy + sh / 2, 13, RED_PENCIL);
  }

  // Walls in pencil: a heavy stroke and a lighter second pass, both a little off true.
  // The core door is drawn open once the run has opened it; vault doors stay drawn shut, the gates open.
  const walls = memory.knownWalls(world, stateIndex, run, area);
  // Lines thin out as the cells shrink, or the whole-grid view is all graphite.
  const heavy = Math.min(2, Math.max(0.9, cell * 0.16)) * line;
  for (let pass = 0; pass < 2; pass++) {
    for (let staleSet = 0; staleSet < 2; staleSet++) {
      const isStale = staleSet === 1;
      g.globalAlpha = isStale ? STALE_ALPHA : 1;
      g.strokeStyle = WALL_PASSES[pass];
      g.lineWidth = pass === 0 ? heavy : heavy / 2;
      g.lineCap = 'round';
      g.beginPath();
      for (let i = 0; i < walls.length; i++) {
        const w = walls[i];
        if (w.stale !== isStale) continue;
        const id = w.cell * 4 + 'NESW'.indexOf(w.side);
        sketchWall(g, ox + colOf(w.cell) * cell, oy + rowOf(w.cell) * cell, cell, w.side, id, pass);
      }
      g.stroke();
    }
  }
  g.globalAlpha = 1;

  // The memory holds the destination. Add the temporarily blocked edge in dashed pencil only
  // where the player has seen a side of it this wave, without changing what the map remembers.
  const sight = (own ?? memory).seen;
  if (tp && stateIndex > 0 && activeShift(tp) === stateIndex) {
    g.setLineDash(SHIFT_DASH);
    g.strokeStyle = PENCIL;
    g.lineWidth = heavy;
    g.beginPath();
    for (const id of shiftingIds(world, stateIndex)) {
      const e = world.shiftWalls[id].edges[world.states[stateIndex - 1][id]];
      const [a, b] = edgeCells(e);
      if (sight[a] !== stateIndex && sight[b] !== stateIndex) continue;
      if ((!inArea(area, a) && !inArea(area, b)) || run.edits?.open.includes(e)) continue;
      sketchWall(g, ox + colOf(a) * cell, oy + rowOf(a) * cell, cell, edgeIsVertical(e) ? 'E' : 'S', e, 0);
    }
    g.stroke();
    g.setLineDash(NO_DASH);
  }

  // The board's locks, over the walls. The board is common knowledge, so they are drawn seen or not. Both maps draw the
  // same two marks (a bar for a lock standing now, a cross for one the coming nightfall newly locks), so a mini map
  // that shows only a bar and a journal that shows only a cross are showing different locks, not different marks.
  if (locks && (locks.now.length > 0 || locks.coming.length > 0)) {
    g.strokeStyle = RED_PENCIL;
    g.lineCap = 'round';
    g.lineWidth = LOCK_BAR_PX * line;
    g.beginPath();
    for (const e of locks.now) if (edgeInArea(area, e)) lockMark(g, e, ox, oy, cell, 'bar');
    g.stroke();
    g.lineWidth = LOCK_CROSS_PX * line;
    g.beginPath();
    for (const e of locks.coming) if (edgeInArea(area, e)) lockMark(g, e, ox, oy, cell, 'cross');
    g.stroke();
  }

  // Landmarks, vaults and the exit, each once the player has laid eyes on it. Labels keep clear of their marks
  // however small the cells are drawn.
  for (const { cell: c, name } of world.landmarks) {
    if (memory.seen[c] < 0 || !inArea(area, c)) continue;
    const x = ox + (colOf(c) + 0.5) * cell, y = oy + (rowOf(c) + 0.5) * cell;
    g.strokeStyle = g.fillStyle = PENCIL;
    g.lineWidth = 1.2 * line;
    g.beginPath();
    g.arc(x, y, Math.max(4, cell * 0.28), 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(x, y, 1.6, 0, Math.PI * 2);
    g.fill();
    if (!mini && (!chart || cell >= 6)) markLabel(g, name, x, y, Math.max(12, cell * 0.8), 11, PENCIL, size);
  }
  for (const v of world.vaults) {
    if (chart) continue; // the survey gives each door its own number
    // The door is a wall of the cell in front of it, so seeing that cell is seeing the vault.
    const [a, b] = edgeCells(v.door);
    if ((sight[a] < 0 && sight[b] < 0) || !(inArea(area, a) || inArea(area, b))) continue;
    const x = ox + ((colOf(a) + colOf(b)) / 2 + 0.5) * cell, y = oy + ((rowOf(a) + rowOf(b)) / 2 + 0.5) * cell;
    g.fillStyle = RED_PENCIL;
    g.fillRect(x - 3.5, y - 3.5, 7, 7);
    if (!mini) markLabel(g, 'vault', x, y, -Math.max(10, cell * 0.55), 11, RED_PENCIL, size);
  }
  const { cell: exitCell, side: exitSide } = world.exit;
  if (memory.seen[exitCell] >= 0 && inArea(area, exitCell)) {
    const ex = ox + colOf(exitCell) * cell, ey = oy + rowOf(exitCell) * cell;
    g.strokeStyle = RED_PENCIL;
    g.lineWidth = 4 * line;
    g.beginPath();
    sideLine(g, ex, ey, cell, exitSide, 0);
    g.stroke();
    if (!mini) {
      const [ix, iy] = EXIT_LABEL_AT[exitSide];
      markLabel(g, 'way out', ex + (0.5 + ix) * cell, ey + (0.5 + iy) * cell, 0, 11, RED_PENCIL, size);
    }
  }

  // An outlined pin stays distinct from the red player arrow, even in the fog.
  if (chart) {
    g.save();
    for (const mark of chart.marks) {
      if (!inArea(area, mark.cell)) continue;
      // At the widest view keep the selected symbol, its pin, vaults and mysteries.
      // Their smaller landmarks and approach spots become distinct on zoom.
      if (!mini && size < 410 && cell < 4 && mark !== chart.focus && mark !== chart.pin &&
          (mark.id === 'base' || /^(pad|memory|land)/.test(mark.id))) continue;
      const x = ox + toGrid(mark.x) * cell, y = oy + toGrid(mark.z) * cell;
      const zoomed = !mini && cell >= 6;
      const r = mini ? 2.7 : zoomed ? 7 : 5.5;
      g.fillStyle = mark.symbol === '!' || mark.id === 'pink' ? RED_PENCIL : PAPER_INKS.ink;
      g.beginPath();
      g.arc(x, y, r, 0, 2 * Math.PI);
      g.fill();
      if (!mini) {
        g.font = 'bold ' + (zoomed ? 11 : 9) + 'px sans-serif';
        g.textBaseline = 'middle';
        g.textAlign = 'center';
        g.fillStyle = '#fff3d6';
        g.fillText(mark.symbol, x, y);
      }
    }
    for (const point of [mini ? null : chart.focus, chart.pin]) {
      if (!point) continue;
      const x = ox + toGrid(point.x) * cell, y = oy + toGrid(point.z) * cell;
      g.strokeStyle = point === chart.pin ? PAPER_INKS.pen : RED_PENCIL;
      g.lineWidth = mini ? 1.5 : 2.3;
      g.beginPath();
      g.arc(x, y, mini ? 5 : point === chart.pin ? 13 : 9, 0, 2 * Math.PI);
      g.stroke();
    }
    g.restore();
  }

  // The player: an arrow along their facing. World metres to map px; north (-z) is up.
  const px = ox + toGrid(player.x) * cell, pz = oy + toGrid(player.z) * cell;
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

  if (!mini) label(g, 'N', size - PAD, PAD / 2, 12, NORTH_LABEL);
}

/** Whether either cell of edge `e` is in `area`. */
function edgeInArea(area: CellArea, e: number): boolean {
  const [a, b] = edgeCells(e);
  return inArea(area, a) || inArea(area, b);
}

/** Adds a lock's mark on edge `e` to the path: a `bar` along the edge, where the lock stands, or a `cross` on its middle. */
function lockMark(g: CanvasRenderingContext2D, e: number, ox: number, oy: number, cell: number, mark: 'bar' | 'cross'): void {
  const [a, b] = edgeCells(e);
  // The edge's middle: halfway between the two cells' middles.
  const x = ox + ((colOf(a) + colOf(b)) / 2 + 0.5) * cell, y = oy + ((rowOf(a) + rowOf(b)) / 2 + 0.5) * cell;
  if (mark === 'bar') {
    const half = Math.max(LOCK_MARK_MIN_PX, cell / 2);
    // A vertical edge parts two cells side by side, so its line runs north to south.
    if (edgeIsVertical(e)) {
      g.moveTo(x, y - half);
      g.lineTo(x, y + half);
    } else {
      g.moveTo(x - half, y);
      g.lineTo(x + half, y);
    }
    return;
  }
  const r = Math.max(LOCK_MARK_MIN_PX, cell * LOCK_CROSS_SIZE);
  g.moveTo(x - r, y - r);
  g.lineTo(x + r, y + r);
  g.moveTo(x + r, y - r);
  g.lineTo(x - r, y + r);
}

/** A small, stable wobble in -1..1 per (wall, salt), so the pencil lines don't shimmer between redraws. */
function wobble(n: number, salt: number): number {
  let h = Math.imul(n ^ (salt * 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 0xffffffff) * 2 - 1;
}

/** Diagonal lines across a cell, spaced so that neighbouring hatched cells join up, added to the context's path. */
function hatchCell(g: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  for (let k = 0.5; k <= 1.5; k += 0.5) {
    const c = k * s;
    g.moveTo(x + Math.max(0, c - s), y + Math.min(s, c));
    g.lineTo(x + Math.min(s, c), y + Math.max(0, c - s));
  }
}

/** Adds one side of the cell at (x, y) to the path, nudged off true by `jitter` px at each end. */
function sideLine(g: CanvasRenderingContext2D, x: number, y: number, s: number, side: Dir, jitter: number, seed = 0): void {
  const j1 = wobble(seed, 1) * jitter, j2 = wobble(seed, 2) * jitter;
  const over = 0.6 + wobble(seed, 5) * jitter; // pencil overshoots the corners a little
  switch (side) {
    case 'N': g.moveTo(x - over, y + j1); g.lineTo(x + s + over, y + j2); break;
    case 'S': g.moveTo(x - over, y + s + j1); g.lineTo(x + s + over, y + s + j2); break;
    case 'W': g.moveTo(x + j1, y - over); g.lineTo(x + j2, y + s + over); break;
    case 'E': g.moveTo(x + s + j1, y - over); g.lineTo(x + s + j2, y + s + over); break;
  }
}

function sketchWall(g: CanvasRenderingContext2D, x: number, y: number, s: number, side: Dir, id: number, pass: number): void {
  sideLine(g, x, y, s, side, pass === 0 ? 0.5 : 1.1, id * 2 + pass);
}

function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, color: string): void {
  g.font = `italic ${px}px Georgia, 'Times New Roman', ${cjkFaces()}, serif`;
  text = tr(text);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(text, x, y);
}

/** A mark's label keeps this many CSS px clear of the window's edge. */
const LABEL_CLEAR = 2;
/** A mark shows in the window while its middle is no further than this outside it, in CSS px: the least a mark's ring is drawn (4), and a vault's square near enough (3.5). */
const MARK_REACH = 4;

/**
 * The label of a mark at (x, y) on the journal's map `size` px square: `dy` px under the mark (over it for a negative
 * `dy`, on it for 0). While any of the mark shows in the window its label is written whole inside it: moved sideways
 * as little as it takes to clear the window's left and right edges, and put on the mark's other side where it would
 * cross the top or the foot. The window's clip cut a name by the map's edge short ("dry founta" for the dry fountain in
 * the east, at every zoom: the whole grid's window ends at the outer wall). A mark out of the window keeps its label
 * where it was, cut with it.
 */
function markLabel(g: CanvasRenderingContext2D, text: string, x: number, y: number, dy: number, px: number, color: string, size: number): void {
  g.font = `italic ${px}px Georgia, 'Times New Roman', ${cjkFaces()}, serif`;
  text = tr(text);
  const lo = PAD + LABEL_CLEAR, hi = size - PAD - LABEL_CLEAR;
  const from = PAD - MARK_REACH, to = size - PAD + MARK_REACH;
  let lx = x, ly = y + dy;
  if (x >= from && x <= to && y >= from && y <= to) {
    const half = Math.min((hi - lo) / 2, g.measureText(text).width / 2), tall = px / 2;
    lx = Math.min(hi - half, Math.max(lo + half, x));
    if (ly + tall > hi || ly - tall < lo) ly = Math.min(hi - tall, Math.max(lo + tall, y - dy));
  }
  label(g, text, lx, ly, px, color);
}
