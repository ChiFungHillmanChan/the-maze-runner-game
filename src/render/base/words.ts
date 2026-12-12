import * as THREE from 'three';
import { SECTORS } from '../../core/sectors';
import { dutyBoardWords, type DutyBoardWords } from '../../people/dutyBoard';
import { BOARD_TABS } from '../../story/script/s18';
import { makeAware } from '../gfx/aware';
import { DESIGN_H, DESIGN_W, WordPainter, type Mark, type Page, type Rose, type Sheet, type Stroke, type WordsEnv } from '../gfx/wordPainter';
import { MAP_LINES, MAP_SHEET, PARCHMENT, chartSheet } from './houses';
import type { Quad } from './vec3';
import { BOARD_SHEET, boardSheet } from './yard';

/**
 * The duty board's and the Chart House map's page (base detail, part 2): where each paper, word and stroke sits on the
 * one shared canvas (the WordPainter's, 1024 x 512 design px), and what each says. The board takes 640 x 400 px of it, for
 * the sheet's 2.04 x 1.275 m (313.7 px a metre); the Chart House's parchment takes 380 x 260 px beside it (a 4 px gutter between,
 * so filtering at one region's edge never reads the other), for its 1.9 x 1.3 m (`MAP_SHEET`). Pure: a page is data, and the painter draws it.
 */

/** The board's face on the canvas, in design px. */
export const BOARD_REGION = { x: 0, y: 0, w: 640, h: 400 } as const;
/** The Chart House parchment's face on the canvas, in design px. */
export const CHART_REGION = { x: 644, y: 0, w: 380, h: 260 } as const;

/** The header band's height in design px: the sheet's header (metres) at the board's own px a metre, as its papers are scaled. */
export const HEADER_PX = Math.round((BOARD_SHEET.header * BOARD_REGION.w) / (BOARD_SHEET.x1 - BOARD_SHEET.x0));

/** A point on the parchment (metres from its middle, `sx` right, `sy` up) in design px. */
export function chartPx(sx: number, sy: number): { x: number; y: number } {
  return {
    x: CHART_REGION.x + CHART_REGION.w / 2 + (sx * CHART_REGION.w) / MAP_SHEET.w,
    y: CHART_REGION.y + CHART_REGION.h / 2 - (sy * CHART_REGION.h) / MAP_SHEET.h,
  };
}

/** The ink of the map's strokes and words, the colour the 3D ink boxes were. */
const CHART_INK = '#3a3026';
/** Cream paint, the header's letters on the dark stain. */
const CREAM = '#fff3cd';

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/**
 * The zone letters' radii on the parchment, in metres. The x-radius is 0.70 (not the 0.62 that fits the sheet's looks)
 * so B and C, E and F clear the map's strokes at x = +-0.5.
 */
const LETTER_RX = 0.7;
const LETTER_RY = 0.36;

/** The header, the board's papers and the parchment, in the order they are painted; `notice` is today's notice's lines. */
function boardSheets(notice: readonly string[], words: DutyBoardWords): Sheet[] {
  const standing = (i: number, x: number, y: number, w: number, h: number, tone: string, tilt: number, torn: boolean, nails: 1 | 2): Sheet => ({
    x, y, w, h, tone, tilt, torn, nails, pad: 13, fold: 9,
    lines: (words.standing[i] ?? []).map((text) => ({ text, em: 16, hand: true })),
  });
  return [
    // The header board's dark stain, with its faint grain; its word is a mark.
    { x: BOARD_REGION.x, y: BOARD_REGION.y, w: BOARD_REGION.w, h: HEADER_PX, tone: '#3a2d22', nails: 0, lines: [] },
    {
      x: 12, y: 106, w: 280, h: 282, tone: '#fff6dc', ink: '#211811', tilt: -0.012, nails: 2, pad: 16, fold: 15,
      lines: notice.map((text, i) => (i === 0 ? { text, em: 37, bold: true } : { text, em: 29 })),
    },
    {
      x: 305, y: 115, w: 157, h: 258, tone: '#e9dfc4', tilt: 0.008, nails: 2, pad: 13, fold: 11,
      // The roster's paper, under the mission board's tag for it (story/dutyBoard paintedRoster).
      lines: [{ text: BOARD_TABS.roster, em: 22, bold: true, centre: true }, ...words.roster.map((text) => ({ text, em: 17 }))],
    },
    // The old notice: the board's one torn paper, darker with age.
    standing(0, 475, 108, 151, 132, '#d6c49a', 0.035, true, 1),
    standing(1, 477, 252, 148, 128, '#e0cfaa', -0.02, false, 2),
    { ...CHART_REGION, tone: hex(PARCHMENT), tilt: 0, nails: 4, pad: 0, lines: [] },
  ];
}

/** The chart's words: its title, the zone letters at their bearings (A at the top, clockwise) and the compass's N. */
function chartMarks(): Mark[] {
  const at = (sx: number, sy: number, text: string, em: number): Mark => ({ text, ...chartPx(sx, sy), em, ink: CHART_INK, bold: true });
  return [
    at(0, 0.575, 'THE CHART', 20),
    ...SECTORS.map((s) => {
      const b = (s.id * 60 * Math.PI) / 180;
      return at(LETTER_RX * Math.sin(b), LETTER_RY * Math.cos(b), s.letter, 26);
    }),
    at(-0.72, -0.575, 'N', 14),
  ];
}

/**
 * The page for the board and the map. With `words` null the notice paper and the roster's list are blank (the words are
 * not told yet: both are the run's); the header, the roster's head, the standing notices and the chart stand as
 * `dutyBoardWords` words them.
 */
export function boardPage(words: DutyBoardWords | null): Page {
  const told = words ?? dutyBoardWords(1, [], []);
  const strokes: Stroke[] = MAP_LINES.map(([x0, y0, x1, y1]) => {
    const a = chartPx(x0, y0), b = chartPx(x1, y1);
    return { x0: a.x, y0: a.y, x1: b.x, y1: b.y, width: 3, ink: CHART_INK };
  });
  const roses: Rose[] = [{ ...chartPx(-0.82, -0.575), r: 10, ink: CHART_INK }];
  const marks: Mark[] = [{ text: 'DUTIES', x: 320, y: 47, em: 92, bold: true, ink: CREAM }, ...chartMarks()];
  return { sheets: boardSheets(words ? words.notice : [], told), strokes, roses, marks };
}

/** A quad's four corners' flat normal, from its own corners: (BR - BL) x (TL - BL), which points out as `Quad` says. */
function normalOf(q: Quad): THREE.Vector3 {
  const e1 = new THREE.Vector3(q[1].x - q[0].x, q[1].y - q[0].y, q[1].z - q[0].z);
  const e2 = new THREE.Vector3(q[3].x - q[0].x, q[3].y - q[0].y, q[3].z - q[0].z);
  return e1.cross(e2).normalize();
}

/** The geometry of the two quads, the board's then the parchment's, each mapping its region of the canvas. */
function wordsGeometry(): THREE.BufferGeometry {
  const quads: readonly (readonly [Quad, { x: number; y: number; w: number; h: number }])[] = [[boardSheet(), BOARD_REGION], [chartSheet(), CHART_REGION]];
  const position: number[] = [], normal: number[] = [], uv: number[] = [];
  for (const [q, r] of quads) {
    const n = normalOf(q);
    // Bottom-left, bottom-right, top-right, top-left, as the corners are given; v runs up from the canvas's bottom.
    const at: readonly (readonly [number, number])[] = [[r.x, r.y + r.h], [r.x + r.w, r.y + r.h], [r.x + r.w, r.y], [r.x, r.y]];
    q.forEach((c, i) => {
      position.push(c.x, c.y, c.z);
      normal.push(n.x, n.y, n.z);
      uv.push(at[i][0] / DESIGN_W, 1 - at[i][1] / DESIGN_H);
    });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * The base's words: the duty board's face and the Chart House's parchment, two quads on one canvas texture (the
 * WordPainter's), one draw casting no shadow. Its material is its own and a plain lit one (no house material is patched
 * for it); the papers are opaque and the gaps between them cut out (`alphaTest`), so the real backing shows. It paints at
 * build (the header and the chart), again when `show` is given another day's words, and when Texture quality changes the
 * canvas's size (a new texture on the same material, so no program is compiled).
 */
export class BaseWords extends THREE.Mesh {
  readonly painter: WordPainter;

  constructor(env?: WordsEnv) {
    const painter = new WordPainter(1, env);
    // Sky bounce on paper below the eaves. Reuse the ink map so the dark strokes stay dark.
    let bounce = 0.36;
    const material = new THREE.MeshStandardMaterial({
      map: painter.texture, emissiveMap: painter.texture, emissive: 0xffefd9, emissiveIntensity: bounce,
      alphaTest: 0.5, roughness: 0.9, metalness: 0,
    });
    super(wordsGeometry(), material);
    this.painter = painter;
    this.name = 'baseWords';
    this.castShadow = false;
    this.receiveShadow = true;
    painter.show(boardPage(null));
    // Never `needsUpdate` on the material: the map stays a map, so the program stays; only the texture under it changes.
    makeAware(this, {
      graphics: (v) => {
        if (painter.setScale(v.textures === 'low' ? 0.5 : 1)) material.map = material.emissiveMap = painter.texture;
      },
      sky(s) { material.emissiveIntensity = bounce = 0.36 - s.night * 0.30; },
      dim(k) { material.emissiveIntensity = bounce * k; },
    });
  }

  /** Paints the day's notice, the roster and the standing notices (a page the same as the last paints nothing). */
  show(words: DutyBoardWords): void {
    this.painter.show(boardPage(words));
  }

  /** Frees the painter's texture, the geometry and the material; a face arriving after this paints nothing. */
  dispose(): void {
    this.painter.dispose();
    this.geometry.dispose();
    (this.material as THREE.Material).dispose();
  }
}

/** The base's words mesh, painted with the header and the chart; `env` stands in for the page's canvas and fonts. */
export function buildBaseWords(env?: WordsEnv): BaseWords {
  return new BaseWords(env);
}
