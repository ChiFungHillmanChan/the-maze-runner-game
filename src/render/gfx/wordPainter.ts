import { cjkFaces, isWide, onLangChange, tr } from '../../core/i18n';
import * as THREE from 'three';
import { SET_ANISOTROPY } from './surfaces';

/**
 * G2, words on a mesh: a painter that puts paper shapes and words onto one canvas texture, for a mesh in the world to
 * wear (the duty board's pages). Its contract:
 *  - Words are English ink on paper in EB Garamond (italic for handwriting), the faces src/ui/styles/fonts.css ships; no
 *    font is added.
 *  - The font wait: the constructor asks for both faces at once (`env.fonts`) and starts a wait of `FONT_WAIT_MS`. Until
 *    one of them ends the wait, a paint draws the papers only, because words drawn in a face that is not in yet would be
 *    drawn in the fallback and stay wrong. A face that fails, or a wait that runs out, paints the words in the fallback
 *    (Georgia, serif) so the board is never blank; a face that lands after that paints them again in EB Garamond.
 *  - A page's own letters: the wait above is for the Latin faces. Polish, Turkish or Russian words need the Latin
 *    Extended or Cyrillic subset, fetched only for their letters (`env.forText`): a page whose letters were not in yet
 *    is painted again once, when they are.
 *  - Nothing here runs per frame: a page is painted when `show` is given a page that differs from the last, when the font
 *    state changes, or when the canvas is resized, a few times a session. A paint allocates freely; a frame never calls it.
 *  - Cost: one canvas texture, 1024 x 512 (512 x 256 when Texture quality is low, by `setScale`).
 *  - Under tests (no `document`) the texture is a plain 1 x 1 `DataTexture`, and each paint records the words it would
 *    have painted (`painted`, `paints`), so a page's words can be asserted without a canvas.
 * Pages are laid out in `DESIGN_W` x `DESIGN_H` design px, and the painter scales them to its canvas. Only fills, strokes
 * and paths are used (no gradient and no pattern), so the paper's edge and grain are strokes and short lines in tones
 * a little apart, drawn from a hash of the sheet's place and never `Math.random`: a repaint paints the same paper.
 */

export const DESIGN_W = 1024;
export const DESIGN_H = 512;

/** The two faces a page can use, as `document.fonts.load` takes them. */
export const FONT_FACES = ['32px "EB Garamond"', 'italic 32px "EB Garamond"'] as const;
/** How long the painter waits for the faces before it paints the words in the fallback face. */
export const FONT_WAIT_MS = 2000;

export interface Line {
  readonly text: string;
  /** The line's height of type in design px; a line of this em takes 1.25 em of the sheet. */
  readonly em: number;
  readonly hand?: boolean;
  readonly bold?: boolean;
  readonly centre?: boolean;
}

export interface Sheet {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly tone: string;
  /** The ink of this sheet's lines. */
  readonly ink?: string;
  /** Radians, about the sheet's middle. */
  readonly tilt?: number;
  /** A jagged bottom edge and a corner missing. */
  readonly torn?: boolean;
  /** Iron nails: 1 at the top middle, 2 at the top corners, 4 at all corners. */
  readonly nails?: 0 | 1 | 2 | 4;
  /** Loose paper: turned lower corner in the margin, in design px. */
  readonly fold?: number;
  /** Space between the sheet's edge and its words; default 12. */
  readonly pad?: number;
  readonly lines: readonly Line[];
}

/** A word on the page itself (not on a sheet), centred on its point. */
export interface Mark {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly em: number;
  readonly ink: string;
  readonly bold?: boolean;
  readonly hand?: boolean;
}

export interface Stroke {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly width: number;
  readonly ink: string;
}

export interface Rose {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly ink: string;
}

export interface Page {
  readonly sheets: readonly Sheet[];
  readonly strokes?: readonly Stroke[];
  readonly roses?: readonly Rose[];
  readonly marks?: readonly Mark[];
}

/** What the painter needs from the page it runs in, so a test can stand in for it. */
export interface WordsEnv {
  /** A canvas of this size, or null where there is none. */
  canvas(w: number, h: number): HTMLCanvasElement | null;
  /** Settles when the faces are loaded, rejects when one cannot be. */
  fonts(): Promise<unknown>;
  /** Loads the faces `text`'s own letters need, if any are not in yet: true once some had to be (null: no fonts). */
  forText?(text: string): Promise<boolean>;
  /** Calls `fn` once, `ms` from now. */
  after(ms: number, fn: () => void): void;
}

/** No canvas at all (Node): the painter records its words and makes a plain texture. */
export const NO_CANVAS: WordsEnv = {
  canvas: () => null,
  fonts: () => Promise.resolve(),
  after: () => {},
};

/** The page's own canvas and fonts, or null where there is no `document`. */
export function domEnv(): WordsEnv | null {
  if (typeof document === 'undefined') return null;
  return {
    canvas: (w, h) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      return canvas;
    },
    fonts: () => Promise.all(FONT_FACES.map((face) => document.fonts.load(face))),
    forText: (text) => {
      const need = FONT_FACES.filter((face) => !document.fonts.check(face, text));
      return need.length === 0 ? Promise.resolve(false) : Promise.all(need.map((face) => document.fonts.load(face, text))).then(() => true);
    },
    after: (ms, fn) => void setTimeout(fn, ms),
  };
}

/** `waiting` for the faces; `in` once they are; `fallback` once the wait ended without them. */
type FontState = 'waiting' | 'in' | 'fallback';

const DEFAULT_PAD = 12;
const LINE_HEIGHT = 1.25;
/** Lines shrink together by this much of their size a step, down to `SHRINK_FLOOR` of it. */
const SHRINK_STEP = 0.05;
const SHRINK_FLOOR = 0.6;
const DEFAULT_INK = '#2b2520';

/** One wrapped piece of a line, placed in its sheet's own frame. */
interface Row {
  readonly text: string;
  readonly font: string;
  readonly em: number;
  readonly x: number;
  readonly y: number;
}

export class WordPainter {
  texture: THREE.Texture;
  private scale: number;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private state: FontState = 'waiting';
  private page: Page | null = null;
  private json = '';
  private words: readonly string[] = [];
  private count = 0;
  private gone = false;
  /** The page and its painted words whose letters were last asked for: each is asked for once, so a repaint never loops. */
  private askedFor = '';
  /** Stops repainting at a change of language. */
  private readonly offLang: () => void;

  constructor(
    scale = 1,
    private readonly env: WordsEnv = domEnv() ?? NO_CANVAS,
  ) {
    this.scale = scale;
    this.texture = this.makeTexture();
    // The words are painted in the language on now (tr), and again in a new one.
    this.offLang = onLangChange(() => {
      if (this.page && !this.gone) this.paint();
    });
    // With no canvas there is no face to wait for: a paint only records, so it records at once.
    if (!this.canvas) this.state = 'in';
    // A font call that throws at once (no `document.fonts`) is a font that failed, as a rejected load is.
    try {
      env.fonts().then(
        () => this.fontsEnded(true),
        () => this.fontsEnded(false),
      );
    } catch {
      this.fontsEnded(false);
    }
    env.after(FONT_WAIT_MS, () => this.fontsEnded(false));
  }

  get size(): { w: number; h: number } {
    return { w: Math.round(DESIGN_W * this.scale), h: Math.round(DESIGN_H * this.scale) };
  }

  /** The words of the last paint that had words: each sheet's lines in order, then the marks in order. */
  get painted(): readonly string[] {
    return this.words;
  }

  /** The paints with words so far. */
  get paints(): number {
    return this.count;
  }

  /** Paints `page`, unless it is the page already shown. */
  show(page: Page): void {
    if (this.gone) return;
    const json = JSON.stringify(page);
    if (json === this.json) return;
    this.json = json;
    this.page = page;
    this.paint();
  }

  /** True when the texture was replaced: a canvas of another size is a new texture, and the old one is freed. */
  setScale(scale: number): boolean {
    if (this.gone || scale === this.scale) return false;
    const old = this.texture;
    this.scale = scale;
    this.texture = this.makeTexture();
    old.dispose();
    this.paint();
    return true;
  }

  /** Frees the texture; a face or the wait arriving after this does nothing. */
  dispose(): void {
    this.gone = true;
    this.offLang();
    this.texture.dispose();
    this.canvas = null;
    this.ctx = null;
  }

  /** The faces landed (`ok`), or failed or ran out of wait: the first ends the wait, a late landing repaints. */
  private fontsEnded(ok: boolean): void {
    if (this.gone) return;
    const was = this.state;
    if (ok) {
      if (was === 'in') return;
      this.state = 'in';
    } else {
      if (was !== 'waiting') return;
      this.state = 'fallback';
    }
    if (this.page) this.paint();
  }

  private makeTexture(): THREE.Texture {
    const { w, h } = this.size;
    this.canvas = this.env.canvas(w, h);
    this.ctx = this.canvas?.getContext('2d') ?? null;
    let tex: THREE.Texture;
    if (this.canvas && this.ctx) {
      tex = new THREE.CanvasTexture(this.canvas);
      tex.anisotropy = SET_ANISOTROPY;
      tex.generateMipmaps = true;
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
    } else {
      this.canvas = null;
      this.ctx = null;
      tex = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    }
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  private paint(): void {
    const page = this.page;
    if (!page) return;
    const withWords = this.state !== 'waiting';
    const ctx = this.ctx;
    if (ctx && this.canvas) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      for (const sheet of page.sheets) paintSheet(ctx, sheet, withWords);
      for (const stroke of page.strokes ?? []) paintStroke(ctx, stroke);
      for (const rose of page.roses ?? []) paintRose(ctx, rose);
      if (withWords) for (const mark of page.marks ?? []) paintMark(ctx, mark);
      this.texture.needsUpdate = true;
    }
    if (!withWords) return;
    this.words = [...page.sheets.flatMap((s) => s.lines.map((l) => l.text)), ...(page.marks ?? []).map((m) => m.text)];
    this.count++;
    this.askForLetters();
  }

  /** Asks for the faces this page's letters need (the words as painted, in the language on) and paints again if any were missing. */
  private askForLetters(): void {
    const forText = this.env.forText;
    if (!forText || !this.canvas) return;
    // Keyed by the words as painted, so a new language asks again for its own letters.
    const text = this.words.map((w) => tr(w)).join(' ');
    const key = `${this.json}\n${text}`;
    if (key === this.askedFor) return;
    this.askedFor = key;
    forText(text).then(
      (loaded) => {
        if (loaded && !this.gone && this.askedFor === key) this.paint();
      },
      () => {},
    );
  }
}


function fontOf(em: number, hand?: boolean, bold?: boolean): string {
  return `${hand ? 'italic ' : ''}${bold ? '700 ' : ''}${em}px "EB Garamond", Georgia, ${cjkFaces()}, serif`;
}

/** A small deterministic random run for a sheet's tearing and grain, seeded from two numbers (never `Math.random`). */
function hashed(a: number, b: number): () => number {
  let s = (Math.imul(Math.round(a * 8) | 0, 0x9e3779b1) ^ Math.imul(Math.round(b * 8) | 0, 0x85ebca6b)) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The sheet's shape in its own frame; a torn one is the same each time it is traced, for the fill and for the clip. */
function shape(ctx: CanvasRenderingContext2D, sheet: Sheet): void {
  const { w, h } = sheet;
  ctx.beginPath();
  if (!sheet.torn) {
    ctx.rect(0, 0, w, h);
    return;
  }
  const rnd = hashed(sheet.x, sheet.y);
  const cutX = 12 + rnd() * 12;
  const cutY = 10 + rnd() * 12;
  ctx.moveTo(0, 0);
  ctx.lineTo(w - cutX, 0);
  ctx.lineTo(w, cutY);
  ctx.lineTo(w, h - 4);
  const teeth = Math.max(2, Math.round(w / 9));
  for (let i = teeth - 1; i >= 0; i--) ctx.lineTo((w * i) / teeth, h - 1 - rnd() * 7);
  ctx.closePath();
}

function paintSheet(ctx: CanvasRenderingContext2D, sheet: Sheet, withWords: boolean): void {
  const { w, h } = sheet;
  ctx.save();
  ctx.translate(sheet.x + w / 2, sheet.y + h / 2);
  ctx.rotate(sheet.tilt ?? 0);
  ctx.translate(-w / 2, -h / 2);
  if (sheet.fold) {
    // A paper's shadow shares its shape and rotation. Stay above the alpha-test cutoff.
    ctx.save();
    ctx.translate(3, 5);
    shape(ctx, sheet);
    ctx.fillStyle = 'rgba(25, 17, 11, 0.78)';
    ctx.fill();
    ctx.restore();
  }
  shape(ctx, sheet);
  ctx.fillStyle = sheet.tone;
  ctx.fill();
  ctx.save();
  shape(ctx, sheet);
  ctx.clip();
  // Grain: short strokes, some lighter and some darker than the tone, where a hash of the sheet's place puts them.
  const rnd = hashed(sheet.y, sheet.x + 1);
  ctx.lineWidth = 1;
  ctx.lineCap = 'round';
  const grains = Math.min(200, Math.round((w * h) / 500));
  for (let i = 0; i < grains; i++) {
    const gx = rnd() * w;
    const gy = rnd() * h;
    const len = 3 + rnd() * 6;
    ctx.strokeStyle = rnd() < 0.5 ? 'rgba(255, 250, 235, 0.10)' : 'rgba(70, 48, 24, 0.09)';
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + len, gy + (rnd() - 0.5) * 2);
    ctx.stroke();
  }
  // The edge: a darker line along the shape, half of it clipped away so it reads as a fine rim.
  shape(ctx, sheet);
  ctx.strokeStyle = 'rgba(40, 28, 16, 0.32)';
  ctx.lineWidth = 3;
  ctx.stroke();
  if (sheet.fold) {
    const f = Math.min(sheet.fold, sheet.pad ?? DEFAULT_PAD);
    ctx.beginPath();
    ctx.moveTo(w - f, h);
    ctx.lineTo(w - f, h - f);
    ctx.lineTo(w, h - f);
    ctx.closePath();
    ctx.fillStyle = '#ddbe87';
    ctx.fill();
    ctx.strokeStyle = '#b0906f';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w - f, h);
    ctx.lineTo(w, h - f);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = '#60452a';
    ctx.fill();
  }
  paintNails(ctx, sheet);
  if (withWords) paintLines(ctx, sheet);
  ctx.restore();
  ctx.restore();
}

export function pinPositions(sheet: Sheet): [number, number][] {
  const { w, h } = sheet;
  switch (sheet.nails) {
    case 1: return [[w / 2, 8]];
    case 2: return [[9, 8], [w - 9, 8]];
    case 4: return [[9, 8], [w - 9, 8], [9, h - 8], [w - 9, h - 8]];
    default: return [];
  }
}

function paintNails(ctx: CanvasRenderingContext2D, sheet: Sheet): void {
  for (const [nx, ny] of pinPositions(sheet)) {
    // An iron head about 4.5 px across: a soft shadow under it, the dark iron, then a highlight.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
    ctx.beginPath();
    ctx.arc(nx + 0.8, ny + 1, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3d3935';
    ctx.beginPath();
    ctx.arc(nx, ny, 2.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#b9b2a6';
    ctx.beginPath();
    ctx.arc(nx - 0.7, ny - 0.7, 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
}

function paintLines(ctx: CanvasRenderingContext2D, sheet: Sheet): void {
  if (sheet.lines.length === 0) return;
  ctx.fillStyle = sheet.ink ?? DEFAULT_INK;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  for (const row of sheetRows(ctx, sheet)) {
    ctx.font = row.font;
    ctx.fillText(row.text, row.x, row.y);
  }
}

type Measure = { font: string; measureText(t: string): { width: number } };

/** Flow the translated lines within the same inset as the tacks and folded corner. */
export function sheetRows(ctx: Measure, sheet: Sheet): Row[] {
  const pad = sheet.pad ?? DEFAULT_PAD;
  const room = sheet.w - 2 * pad;
  let rows: Row[] = [];
  for (let step = 0; ; step++) {
    const shrink = Math.max(SHRINK_FLOOR, 1 - step * SHRINK_STEP);
    let y = pad;
    rows = [];
    for (const line of sheet.lines) {
      const em = line.em * shrink;
      const font = fontOf(em, line.hand, line.bold);
      ctx.font = font;
      for (const piece of wrap(ctx, tr(line.text), room)) {
        const x = line.centre ? pad + Math.max(0, (room - ctx.measureText(piece).width) / 2) : pad;
        rows.push({ text: piece, font, x, y: y + em, em });
        y += em * LINE_HEIGHT;
      }
      // An empty line still takes its height, as a gap.
      if (!line.text.trim()) y += em * LINE_HEIGHT;
    }
    if (y <= sheet.h - pad) return rows;
    if (shrink <= SHRINK_FLOOR) break;
  }
  // Keep the full copy in the expanded panel. End a very long notice at a whole row.
  const fit = rows.filter(row => row.y + row.em * (LINE_HEIGHT - 1) <= sheet.h - pad);
  const last = fit.at(-1);
  if (last && fit.length < rows.length) {
    ctx.font = last.font;
    const chars = Array.from(last.text);
    while (chars.length && last.x + ctx.measureText(chars.join('') + '…').width > sheet.w - pad) chars.pop();
    fit[fit.length - 1] = { ...last, text: chars.join('') + '…' };
  }
  return fit;
}

/**
 * `text` split into the fewest rows (greedily) that each measure within `room`. Chinese may break
 * between characters except before closing punctuation. Only split a word wider than an entire row.
 */
export function wrap(ctx: Measure, text: string, room: number): string[] {
  const out: string[] = [];
  let row = '';
  for (const { word, space } of wrapUnits(text)) {
    const next = row ? `${row}${space ? ' ' : ''}${word}` : word;
    if (ctx.measureText(next).width <= room) { row = next; continue; }
    if (row) out.push(row);
    row = '';
    for (const ch of word) {
      if (row && ctx.measureText(row + ch).width > room) { out.push(row); row = ''; }
      row += ch;
    }
  }
  if (row) out.push(row);
  return out;
}

function paintStroke(ctx: CanvasRenderingContext2D, s: Stroke): void {
  ctx.strokeStyle = s.ink;
  ctx.lineWidth = s.width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(s.x0, s.y0);
  ctx.lineTo(s.x1, s.y1);
  ctx.stroke();
}

/** A four-point star, its points on the compass, the north one solid so the board's reader can tell which way is up. */
function paintRose(ctx: CanvasRenderingContext2D, rose: Rose): void {
  const { x, y, r } = rose;
  const waist = r * 0.28;
  ctx.strokeStyle = rose.ink;
  ctx.fillStyle = rose.ink;
  ctx.lineWidth = Math.max(1, r * 0.07);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + waist, y - waist);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x + waist, y + waist);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - waist, y + waist);
  ctx.lineTo(x - r, y);
  ctx.lineTo(x - waist, y - waist);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + waist, y - waist);
  ctx.lineTo(x, y);
  ctx.lineTo(x - waist, y - waist);
  ctx.closePath();
  ctx.fill();
}

function paintMark(ctx: CanvasRenderingContext2D, mark: Mark): void {
  ctx.font = fontOf(mark.em, mark.hand, mark.bold);
  ctx.fillStyle = mark.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tr(mark.text), mark.x, mark.y);
}

/** The pieces a line may break between: words at spaces, and each CJK character (closing punctuation kept with the one before). */
export function wrapUnits(text: string): { word: string; space: boolean }[] {
  const out: { word: string; space: boolean }[] = [];
  let word = '';
  let space = false;
  const flush = (): void => {
    if (!word) return;
    out.push({ word, space });
    word = '';
    space = false;
  };
  for (const ch of text) {
    if (/\s/.test(ch)) {
      flush();
      if (out.length > 0) space = true;
    } else if (isWide(ch)) {
      const closing = /[。，、！？；：）」』…]/.test(ch);
      if (closing && word !== '') word += ch;
      else if (closing && !space && out.length > 0) out[out.length - 1]!.word += ch;
      else {
        flush();
        out.push({ word: ch, space });
        space = false;
      }
    } else word += ch;
  }
  flush();
  return out;
}
