// The `_cut/` bar (beta spec §17.10, S5.2 bin.bar): Recycle Bin's bar on the tunnel's ceiling (ui/endingFx) and
// Release's in the sky (ui/endingScreens) are one piece with one look, the dev's plate (25-endings-a.css `.cut-bar`): its
// label over a thin track, the fill in missing-texture pink. Each screen gives the place class that stands it where its
// scene wants it, and fills the label and the fill's width itself.

/** The bar's parts: the plate (the screen places it), the label, and the fill whose width is the progress. */
export interface CutBarParts {
  root: HTMLElement;
  label: HTMLElement;
  fill: HTMLElement;
}

/** A new bar, its plate classed `cut-bar` and `place` (none when the screen's own box places it). */
export function cutBar(doc: Document, place = ''): CutBarParts {
  const div = (className: string): HTMLDivElement => Object.assign(doc.createElement('div'), { className });
  const root = div(place ? `cut-bar ${place}` : 'cut-bar');
  const label = root.appendChild(div('cut-bar-label'));
  const track = root.appendChild(div('cut-bar-track'));
  const fill = track.appendChild(div('cut-bar-fill'));
  return { root, label, fill };
}
