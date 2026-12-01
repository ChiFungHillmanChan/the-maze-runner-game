import type { EndingId } from '../story/ids';

// The twenty keepsakes drawn small (beta spec §13, §17.10, §17.13; S12 names them): each a few flat shapes on a 48-unit
// square, in three tones (`a` the body, `b` its shade, `c` its light). The ending card fills them all one colour (a
// silhouette on its shelf), the book and the close-up in their tones. Path data only: the card, the book and the
// close-up each put it in their own SVG.

type Tone = 'a' | 'b' | 'c';
type Shape = readonly [Tone, string];

/** Each keepsake's shapes, back to front. */
export const KEEPSAKE_ART: Readonly<Record<EndingId, readonly Shape[]>> = Object.freeze({
  // A chunk of wall: a broken block, its mortar lines.
  nowall: [['a', 'M8 18 20 11 38 14 42 26 36 38 14 40 6 30Z'], ['b', 'M7 25h35v2.4H7zM18 13h2.4v13H18zM28 27h2.4v12H28z'], ['c', 'M20 11 38 14 37 17 21 15Z']],
  // A sunset photo: the print, the sky, the sun on the horizon.
  sunset: [['a', 'M7 7h34v35H7z'], ['b', 'M10.5 10.5h27v22h-27z'], ['c', 'M17 28a7 7 0 0 1 14 0z'], ['a', 'M10.5 28h27v1.6h-27z']],
  // A frozen log: its bark, its cut end and rings.
  crash: [['a', 'M7 18h30a6 9 0 0 1 0 18H7a6 9 0 0 1 0-18z'], ['c', 'M37 18a6 9 0 1 1 0 18 6 9 0 1 1 0-18z'], ['b', 'M37 22.5a2.6 4.5 0 1 1 0 9 2.6 4.5 0 1 1 0-9z'], ['b', 'M12 22h14v1.6H12zM15 29h16v1.6H15z']],
  // Your door plate, and page 7 behind it.
  write: [['c', 'M15 5h20l5 5v31H15z'], ['b', 'M19 11h14v1.6H19zM19 15h17v1.6H19z'], ['a', 'M5 22h30v13H5z'], ['b', 'M9.5 27h21v3h-21z']],
  // The dev's mug, "project #7" on its foot.
  swap: [['a', 'M10 13h22v25a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4z'], ['a', 'M32 17h4a6 6 0 0 1 0 14h-4v-4h4a2 2 0 0 0 0-6h-4z'], ['b', 'M10 13h22v4H10z'], ['c', 'M15 3.6h2v6h-2zM21 2.6h2v6h-2z']],
  // NPC_10's grey plate.
  double: [['a', 'M4 16h40v16H4z'], ['b', 'M9 22h7v4H9zM18 22h7v4h-7zM31 22h3v4h-3zM36 22h3v4h-3z']],
  // The recycle bin with one item it will not delete.
  bin: [['c', 'M18 9 29 4l4 9-11 5z'], ['a', 'M12 14h24l-3 28H15z'], ['a', 'M9 10h30v4H9zM20 6h8v4h-8z'], ['b', 'M18 18h2l1 20h-2zM28 18h2l-1 20h-2z']],
  // A tile of the grey zone's floor.
  out: [['b', 'M4 22 24 34v6L4 28z'], ['b', 'M24 34 44 22v6L24 40z'], ['a', 'M24 10 44 22 24 34 4 22z'], ['c', 'M14 16l20 12-1 .6-20-12zM34 16 14 28l-1-.6 20-12z']],
  // The glowing cube you sat in.
  stay: [['a', 'M8 16 24 24v18L8 34z'], ['b', 'M24 24 40 16v18l-16 8z'], ['c', 'M24 8 40 16 24 24 8 16z']],
  // The floppy disk labelled mzkid99.
  first: [['a', 'M8 6h28l6 6v30H8z'], ['b', 'M16 6h16v12H16z'], ['c', 'M13 25h24v15H13z'], ['a', 'M26 8.5h3.5v7H26z']],
  // A script page with no words.
  white: [['c', 'M12 6h18l8 8v28H12z'], ['b', 'M30 6v8h8z']],
  // The game box: three of the promo poses and a gap.
  ship: [['b', 'M36 8l4 3v34l-4-3z'], ['a', 'M10 8h26v34H10z'], ['c', 'M15 28a3 3 0 1 1 6 0v8h-6zM25 28a3 3 0 1 1 6 0v8h-6z'], ['c', 'M18 22a2 2 0 1 1 0 .1zM28 22a2 2 0 1 1 0 .1z'], ['b', 'M13 12h20v4H13z']],
  // The special credits, rolled at both ends.
  all: [['c', 'M11 10h26v28H11z'], ['a', 'M8 6h32a3 3 0 0 1 0 6H8a3 3 0 0 1 0-6zM8 36h32a3 3 0 0 1 0 6H8a3 3 0 0 1 0-6z'], ['b', 'M16 16h16v1.6H16zM18 21h12v1.6H18zM15 26h18v1.6H15zM19 31h10v1.6H19z']],
  // The dev's chair.
  coop: [['a', 'M15 5h18a2 2 0 0 1 2 2v14H13V7a2 2 0 0 1 2-2z'], ['a', 'M10 23h28v5H10z'], ['b', 'M22 28h4v8h-4z'], ['b', 'M11 37h26v2.4H11z'], ['c', 'M11 40a2 2 0 1 0 .1 0zM24 40a2 2 0 1 0 .1 0zM37 40a2 2 0 1 0 .1 0z']],
  // A piece of charcoal from the fire.
  strike: [['a', 'M10 24 18 14 32 12 40 22 36 34 22 38 12 34z'], ['b', 'M18 14 24 24 36 34 22 38 12 34 10 24z'], ['c', 'M18 14 32 12 30 17 21 19z']],
  // An empty name plate.
  clear: [['a', 'M4 16h40v16H4z'], ['b', 'M8 20h32v8H8z']],
  // The alarm clock by the bed.
  idle: [['a', 'M11 9a5 5 0 0 1 8-2l-9 8a5 5 0 0 1 1-6zM37 9a5 5 0 0 0-8-2l9 8a5 5 0 0 0-1-6z'], ['a', 'M24 11a15 15 0 1 1 0 30 15 15 0 1 1 0-30z'], ['c', 'M24 15a11 11 0 1 1 0 22 11 11 0 1 1 0-22z'], ['b', 'M23 18h2v8h-2zM24 25l6 4-1 1.6-6-4z'], ['a', 'M13 40l-3 4h3l3-3zM35 40l3 4h-3l-3-3z']],
  // The folder `forgotten_names_final_v3`.
  axed: [['b', 'M6 11h14l3 4h19v25H6z'], ['a', 'M6 18h36v22H6z'], ['c', 'M12 24h16v1.6H12z']],
  // A message slip with your words struck through.
  scare: [['c', 'M8 13h32v22H8z'], ['b', 'M12 18h22v1.6H12zM12 23h18v1.6H12zM12 28h20v1.6H12z'], ['a', 'M6 22.4 42 20v3L6 25.4z']],
  // A small piece of wall that floats over its own shadow.
  dc: [['b', 'M16 39a8 2 0 1 0 16 0 8 2 0 1 0-16 0z'], ['a', 'M13 12h22v16H13z'], ['b', 'M13 19h22v2H13zM22 12h2v7h-2zM28 21h2v7h-2z'], ['c', 'M13 12h22v2.4H13z']],
});

/** Keepsake `id`'s shapes as SVG paths on its 48-unit square, classed `ks-a`, `ks-b`, `ks-c` (the sheet colours them). */
export function keepsakePaths(id: EndingId): string {
  return KEEPSAKE_ART[id].map(([tone, d]) => `<path class="ks-${tone}" d="${d}"/>`).join('');
}

/** The SVG for keepsake `id`, as markup; `cls` on the svg. */
export function keepsakeSvg(id: EndingId, cls: string): string {
  return `<svg class="${cls}" viewBox="0 0 48 48" aria-hidden="true">${keepsakePaths(id)}</svg>`;
}

/**
 * The ending card's shelf (§17.10): a shelf's outline, its plank and two brackets, and keepsake `id` standing on it as a
 * silhouette (the sheet fills it in the group's colour). `arrive`: the first time, it appears on the shelf as the card
 * comes up; after that it is already there.
 */
export function shelfSvg(id: EndingId, arrive: boolean): string {
  const outline = '<path class="shelf-line" d="M6 54h148M14 54v4l10 0M146 54v4l-10 0"/>';
  return `<svg class="ending-card-shelf-art" viewBox="0 0 160 62" aria-hidden="true">${outline}` +
    `<g class="shelf-ks${arrive ? ' arrive' : ''}" transform="translate(56 6)">${keepsakePaths(id)}</g></svg>`;
}
