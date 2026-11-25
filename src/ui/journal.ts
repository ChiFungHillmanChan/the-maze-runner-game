import { CONFIG } from '../config';
import { CELL_COUNT, N, cellXY, edgeCells, type Dir } from '../core/grid';
import type { MapMemory } from '../core/mapMemory';
import type { RunState } from '../core/rules';
import { SECTORS } from '../core/sectors';
import type { World } from '../core/world';
import type { PlayerState } from '../game/player';
import { glyphCanvas } from './glyphs';

export type JournalTab = 'map' | 'pages' | 'code';
const TABS: readonly JournalTab[] = ['map', 'pages', 'code'];
const TAB_NAMES: Record<JournalTab, string> = { map: 'Map', pages: 'Pages', code: 'Code' };

/** Page hint text size range in CSS px: it starts large and shrinks in steps until every held page fits. */
const HINT_MAX = 13.5;
const HINT_MIN = 8;
const HINT_STEP = 0.5;
/** Map margin around the grid, in CSS px. */
const PAD = 16;
/** Stale cells: their walls and wash are drawn at this opacity, under diagonal hatching. */
const STALE_ALPHA = 0.4;
const GRAPHITE = '38, 33, 28';
const RED_PENCIL = '#a33a2c';
const MID = (N - 1) / 2;

interface RenderArgs {
  world: World;
  memory: MapMemory;
  run: RunState;
  player: PlayerState;
  stateIndex: number;
}

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/** A small, stable wobble in -1..1 per (wall, salt), so the pencil lines don't shimmer between redraws. */
function wobble(n: number, salt: number): number {
  let h = Math.imul(n ^ (salt * 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 0xffffffff) * 2 - 1;
}

/**
 * The Tab journal: a pencil sketch of the maze as the player has seen it, the collected pages in full, and the
 * code slots. It never pauses the game. Q (or a click while the pointer is free) turns to the next tab.
 */
export class Journal {
  isOpen = false;
  tab: JournalTab = 'map';
  private readonly root: HTMLElement;
  private readonly tabButtons: Record<JournalTab, HTMLButtonElement>;
  private readonly panes: Record<JournalTab, HTMLElement>;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private args: RenderArgs | null = null;
  /** run.pages as last drawn into the pages and code tabs. */
  private pagesKey = '';
  /** Pages and pane size the hint text was last fitted to. */
  private fitKey = '';

  constructor(uiRoot: HTMLElement, private readonly doc: Document = uiRoot.ownerDocument) {
    this.root = div(doc, 'journal');
    this.root.hidden = true;
    const book = this.root.appendChild(div(doc, 'journal-book'));
    const tabs = book.appendChild(div(doc, 'journal-tabs'));
    this.tabButtons = {} as Record<JournalTab, HTMLButtonElement>;
    for (const t of TABS) {
      const b = Object.assign(doc.createElement('button'), { className: 'journal-tab', textContent: TAB_NAMES[t], type: 'button' });
      b.addEventListener('click', () => {
        this.show(t);
        b.blur(); // a focused button would take the next Space or Enter as another click
      });
      tabs.append((this.tabButtons[t] = b));
    }
    this.canvas = doc.createElement('canvas');
    this.canvas.className = 'journal-map';
    this.ctx = this.canvas.getContext('2d')!;
    this.panes = { map: div(doc, 'journal-pane journal-map-pane'), pages: div(doc, 'journal-pane journal-pages'), code: div(doc, 'journal-pane journal-code') };
    this.panes.map.append(this.canvas);
    book.append(...TABS.map((t) => this.panes[t]), div(doc, 'journal-foot', 'Tab  close  ·  Q  next tab  ·  the walls keep moving while you read'));
    uiRoot.append(this.root);
    doc.addEventListener('keydown', this.onKeyDown);
  }

  open(tab: JournalTab): void {
    this.isOpen = true;
    this.root.hidden = false;
    this.show(tab);
  }

  close(): void {
    this.isOpen = false;
    this.root.hidden = true;
  }

  /** Redraws the open tab. Call when the journal opens and a few times a second while it stays open. */
  render(world: World, memory: MapMemory, run: RunState, player: PlayerState, stateIndex: number): void {
    this.args = { world, memory, run, player, stateIndex };
    this.draw();
  }

  dispose(): void {
    this.doc.removeEventListener('keydown', this.onKeyDown);
    this.root.remove();
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.isOpen || e.code !== 'KeyQ' || e.repeat) return;
    this.show(TABS[(TABS.indexOf(this.tab) + 1) % TABS.length]);
  };

  private show(tab: JournalTab): void {
    this.tab = tab;
    for (const t of TABS) {
      this.tabButtons[t].classList.toggle('active', t === tab);
      this.panes[t].hidden = t !== tab;
    }
    this.draw();
  }

  private draw(): void {
    if (!this.isOpen || !this.args) return;
    if (this.tab === 'map') this.drawMap(this.args);
    else this.drawPages(this.args);
    if (this.tab === 'pages') this.fitPages();
  }

  /**
   * Every held page must be readable in full, and nothing can scroll under pointer lock, so the hint text shrinks
   * until the pages fit the pane. Re-fitted only when the pages or the pane size change.
   */
  private fitPages(): void {
    const pane = this.panes.pages;
    const key = `${this.pagesKey}|${pane.clientWidth}x${pane.clientHeight}`;
    if (key === this.fitKey) return;
    this.fitKey = key;
    let size = HINT_MAX;
    pane.style.setProperty('--hint-size', `${size}px`);
    while (pane.scrollHeight > pane.clientHeight && size > HINT_MIN) {
      size -= HINT_STEP;
      pane.style.setProperty('--hint-size', `${size}px`);
    }
  }

  /** Pages and code change only when a page is taken, so they are rebuilt only then. */
  private drawPages({ world, run }: RenderArgs): void {
    const key = run.pages.join();
    if (key === this.pagesKey) return;
    this.pagesKey = key;
    const doc = this.doc;

    const held = world.pages.filter((p) => run.pages[p.page - 1]);
    this.panes.pages.replaceChildren(
      ...(held.length === 0 ? [div(doc, 'journal-empty', 'No pages yet. They are torn and pinned to the walls out there.')] : []),
      ...held.map((p) => {
        const card = div(doc, 'journal-page');
        const mark = div(doc, 'journal-page-glyph');
        mark.append(glyphCanvas(world.code[p.page - 1], 96)!);
        const text = div(doc, 'journal-page-text');
        text.append(div(doc, 'journal-page-title', `Page ${p.page}`), div(doc, 'journal-page-hint', p.hint));
        card.append(mark, text);
        return card;
      }),
    );

    const slots = div(doc, 'journal-slots');
    for (let i = 0; i < CONFIG.PAGES; i++) {
      const slot = div(doc, 'journal-slot');
      if (run.pages[i]) slot.append(glyphCanvas(world.code[i], 96)!);
      slot.append(div(doc, 'journal-slot-n', String(i + 1)));
      slots.append(slot);
    }
    this.panes.code.replaceChildren(
      div(doc, 'journal-code-title', 'The way out'),
      slots,
      div(doc, 'journal-empty', `Each page gives the glyph for its place. The door's panel stays dark until all ${CONFIG.PAGES} are held.`),
    );
  }

  private drawMap({ world, memory, player, stateIndex }: RenderArgs): void {
    const size = this.canvas.clientWidth;
    if (size === 0) return;
    const dpr = this.doc.defaultView?.devicePixelRatio ?? 1;
    const backing = Math.round(size * dpr);
    if (this.canvas.width !== backing) this.canvas.width = this.canvas.height = backing;
    const g = this.ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, backing, backing);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cell = (size - 2 * PAD) / N;
    const cellX = (c: number): number => PAD + cellXY(c)[0] * cell;
    const cellY = (c: number): number => PAD + cellXY(c)[1] * cell;
    /** World metres to map px. North (-z) is up. */
    const mx = (x: number): number => PAD + (x / CONFIG.CELL + MID + 0.5) * cell;
    const mz = (z: number): number => PAD + (z / CONFIG.CELL + MID + 0.5) * cell;

    // Seen floor: a faint wash, fresh cells full strength, stale ones faded and hatched.
    const hatch = new Path2D();
    g.fillStyle = `rgba(${GRAPHITE}, 0.09)`;
    for (let c = 0; c < CELL_COUNT; c++) {
      if (memory.seen[c] < 0) continue;
      const stale = memory.isStale(world, c, stateIndex);
      g.globalAlpha = stale ? STALE_ALPHA : 1;
      g.fillRect(cellX(c), cellY(c), cell, cell);
      if (stale) hatchCell(hatch, cellX(c), cellY(c), cell);
    }
    g.globalAlpha = STALE_ALPHA;
    g.strokeStyle = `rgb(${GRAPHITE})`;
    g.lineWidth = 0.8;
    g.stroke(hatch);
    g.globalAlpha = 1;

    // Yard outline, always known: it is where every run starts. The Yard is square, so one span serves both axes.
    const yard0 = PAD + CONFIG.YARD_MIN * cell, yard1 = PAD + (CONFIG.YARD_MAX + 1) * cell;
    g.setLineDash([4, 4]);
    g.strokeStyle = `rgba(${GRAPHITE}, 0.55)`;
    g.lineWidth = 1;
    g.strokeRect(yard0 - 3, yard0 - 3, yard1 - yard0 + 6, yard1 - yard0 + 6);
    g.setLineDash([]);
    label(g, 'the Yard', (yard0 + yard1) / 2, yard0 + cell * 0.6, 13, `rgba(${GRAPHITE}, 0.6)`);

    // Walls in pencil: a heavy stroke and a lighter second pass, both a little off true.
    const walls = memory.knownWalls(world, stateIndex);
    for (const pass of [0, 1]) {
      for (const isStale of [false, true]) {
        g.globalAlpha = isStale ? STALE_ALPHA : 1;
        g.strokeStyle = `rgba(${GRAPHITE}, ${pass === 0 ? 0.85 : 0.35})`;
        g.lineWidth = pass === 0 ? 2 : 1;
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

    // Landmarks, vaults and the exit, each once the player has laid eyes on it.
    SECTORS.forEach((s) => {
      const c = world.landmarks[s.id];
      if (memory.seen[c] < 0) return;
      const x = cellX(c) + cell / 2, y = cellY(c) + cell / 2;
      g.strokeStyle = g.fillStyle = `rgb(${GRAPHITE})`;
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc(x, y, cell * 0.28, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(x, y, 1.6, 0, Math.PI * 2);
      g.fill();
      label(g, s.landmark.name, x, y + cell * 0.8, 11, `rgb(${GRAPHITE})`);
    });
    for (const v of world.vaults) {
      // The door is a wall of the cell in front of it, so seeing that cell is seeing the vault.
      const [a, b] = edgeCells(v.door);
      if (memory.seen[a] < 0 && memory.seen[b] < 0) continue;
      const x = (cellX(a) + cellX(b)) / 2 + cell / 2, y = (cellY(a) + cellY(b)) / 2 + cell / 2;
      g.fillStyle = RED_PENCIL;
      g.fillRect(x - 3.5, y - 3.5, 7, 7);
      label(g, 'vault', x, y - cell * 0.55, 11, RED_PENCIL);
    }
    const { cell: exitCell, side: exitSide } = world.exit;
    if (memory.seen[exitCell] >= 0) {
      g.strokeStyle = RED_PENCIL;
      g.lineWidth = 4;
      g.beginPath();
      sideLine(g, cellX(exitCell), cellY(exitCell), cell, exitSide, 0);
      g.stroke();
      // The label sits inside the maze, clear of the boundary wall the door is cut into.
      const [ix, iy] = { N: [0, 1], S: [0, -1], E: [-1.6, 0], W: [1.6, 0] }[exitSide];
      label(g, 'way out', cellX(exitCell) + (0.5 + ix) * cell, cellY(exitCell) + (0.5 + iy) * cell, 11, RED_PENCIL);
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

    label(g, 'N', size - PAD, PAD / 2, 12, `rgba(${GRAPHITE}, 0.7)`);
  }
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
