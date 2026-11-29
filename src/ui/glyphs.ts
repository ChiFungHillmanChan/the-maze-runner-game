/**
 * The 12 glyphs of the exit code: original abstract marks, drawn as strokes in a 0..100 viewBox.
 * Index = glyph id, as used by `World.code`.
 */
export const GLYPHS: readonly string[] = [
  'M50 88 L50 12 M30 32 L50 12 L70 32', // spire
  'M50 90 L50 14 M50 60 L24 36 M50 42 L74 20', // branch
  'M20 50 A30 30 0 1 0 80 50 A30 30 0 1 0 20 50 M50 8 L50 92', // ring and bar
  'M12 58 Q31 18 50 50 Q69 82 88 42', // wave
  'M10 50 Q50 10 90 50 Q50 90 10 50 Z M50 38 L50 62', // lens
  'M34 12 L34 88 M66 12 L66 88 M34 32 L66 32 M34 50 L66 50 M34 68 L66 68', // ladder
  'M32 14 L32 66 Q32 88 50 88 Q68 88 68 66 L68 52', // hook
  'M14 86 L50 14 L86 86 Z M50 50 L50 70', // peak
  'M20 20 L80 20 L80 80 L20 80 Z M20 20 L80 80', // crossed box
  'M62 10 L34 52 L64 52 L38 90', // bolt
  'M64 14 A36 36 0 0 0 64 86 A50 50 0 0 1 64 14 Z', // crescent
  'M22 88 L22 40 Q50 4 78 40 L78 88 M40 88 L40 62 L60 62 L60 88', // gate
];

/** Stroke width in viewBox units. */
const STROKE = 7;

/**
 * The paper's inks for a canvas, which cannot read a CSS custom property each frame for free: the hex values of
 * tokens.css's --c-ink, --c-pencil and --c-pen (tests/ui/mapSketch.test.ts holds them to the tokens).
 */
export const PAPER_INKS = { ink: '#2a1d12', pencil: '#a33a2c', pen: '#2a4d9c' } as const;

/** Glyph `id` stroked onto a new size × size canvas, or null where there is no DOM (Node). */
export function glyphCanvas(id: number, size: number, color: string = PAPER_INKS.ink): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  if (!g) return canvas;
  g.scale(size / 100, size / 100);
  g.lineWidth = STROKE;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = color;
  g.stroke(new Path2D(GLYPHS[id]));
  return canvas;
}
