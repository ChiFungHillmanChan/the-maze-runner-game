import { SECTORS } from '../../core/sectors';
import { dutyBoardWords, type DutyBoardWords } from '../../people/dutyBoard';
import type { Mark, Page, Rose, Sheet, Stroke } from '../gfx/wordPainter';
import { MAP_LINES, PARCHMENT } from './houses';

/**
 * The duty board's and the Chart House map's page (base detail, part 2): where each paper, word and stroke sits on the
 * one shared canvas (the WordPainter's, 1024 x 512 design px), and what each says. The board takes 640 x 400 px of it, for
 * the sheet's 2.04 x 1.275 m (313.7 px a metre); the Chart House's parchment takes 384 x 262 px beside it, for its
 * 1.9 x 1.3 m. Pure: a page is data, and the painter draws it.
 */

/** The board's face on the canvas, in design px. */
export const BOARD_REGION = { x: 0, y: 0, w: 640, h: 400 } as const;
/** The Chart House parchment's face on the canvas, in design px. */
export const CHART_REGION = { x: 640, y: 0, w: 384, h: 262 } as const;

/** The parchment's size in metres, the sheet the map is drawn on (houses.ts). */
const CHART_M = { w: 1.9, h: 1.3 } as const;

/** A point on the parchment (metres from its middle, `sx` right, `sy` up) in design px. */
export function chartPx(sx: number, sy: number): { x: number; y: number } {
  return {
    x: CHART_REGION.x + CHART_REGION.w / 2 + (sx * CHART_REGION.w) / CHART_M.w,
    y: CHART_REGION.y + CHART_REGION.h / 2 - (sy * CHART_REGION.h) / CHART_M.h,
  };
}

/** The ink of the map's strokes and words, the colour the 3D ink boxes were. */
const CHART_INK = '#3a3026';
/** Cream paint, the header's letters on the dark stain. */
const CREAM = '#efe4c8';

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
    x, y, w, h, tone, tilt, torn, nails, pad: 10,
    lines: (words.standing[i] ?? []).map((text) => ({ text, em: 16, hand: true })),
  });
  return [
    // The header board's dark stain, with its faint grain; its word is a mark.
    { x: 0, y: 0, w: 640, h: 94, tone: '#3a2d22', nails: 0, lines: [] },
    {
      x: 20, y: 110, w: 250, h: 272, tone: '#f2ead5', tilt: -0.012, nails: 2, pad: 16,
      lines: notice.map((text, i) => (i === 0 ? { text, em: 34, bold: true } : { text, em: 28 })),
    },
    {
      x: 284, y: 114, w: 164, h: 236, tone: '#e9dfc4', tilt: 0.008, nails: 2, pad: 12,
      lines: [{ text: 'Duties', em: 22, bold: true, centre: true }, ...words.duties.map((text) => ({ text, em: 17 }))],
    },
    // The old notice: the board's one torn paper, darker with age.
    standing(0, 462, 108, 162, 132, '#d6c49a', 0.035, true, 1),
    standing(1, 464, 252, 160, 128, '#ede4cb', -0.02, false, 2),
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
 * The page for the board and the map. With `words` null the notice paper is blank (the words are not told yet); the
 * header, the duty list, the standing notices and the chart stand as `dutyBoardWords` words them, because only the
 * notice depends on the day.
 */
export function boardPage(words: DutyBoardWords | null): Page {
  const told = words ?? dutyBoardWords(1, null, false);
  const strokes: Stroke[] = MAP_LINES.map(([x0, y0, x1, y1]) => {
    const a = chartPx(x0, y0), b = chartPx(x1, y1);
    return { x0: a.x, y0: a.y, x1: b.x, y1: b.y, width: 3, ink: CHART_INK };
  });
  const roses: Rose[] = [{ ...chartPx(-0.82, -0.575), r: 10, ink: CHART_INK }];
  const marks: Mark[] = [{ text: 'DUTIES', x: 320, y: 47, em: 84, bold: true, ink: CREAM }, ...chartMarks()];
  return { sheets: boardSheets(words ? words.notice : [], told), strokes, roses, marks };
}
