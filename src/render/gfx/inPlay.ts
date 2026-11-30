// Whether a scene is drawn frame by frame now: a run, from its build to its end, or the drawer the Finish is lent to
// (the graphics test). The Finish says so as a scene is bound to it and unbound (gfx/finish). The texture bank paints
// nothing on the page's thread meanwhile, so no slice of its lands in a frame of play (ledger 168, gfx/textureBank).

/** Who has a scene bound now: each Finish, while it has. */
const drawers = new Set<object>();

/** Whether some scene is bound to be drawn frame by frame: a run in play (or being built), or the graphics test. */
export function inPlay(): boolean {
  return drawers.size > 0;
}

/** `by` (a Finish) has a scene bound from now (`on`), or none. */
export function markInPlay(by: object, on: boolean): void {
  if (on) drawers.add(by);
  else drawers.delete(by);
}

// heldbatch (follow-up #83): the game's word that the frame about to be drawn is one of play, not a held view's redraw
// (the paused menu's). The graphics controller gives it at each frame drawn (its frame(): R22q's rule, time played or
// the frame-rate limit asked, which a held redraw never asks), and the Finish takes it at the frame's start: by the
// frames' gaps alone the first frame after Resume, which can come 200 ms or more after the last held redraw, reads as one
// (switchfix review 1, M2), and a held redraw's start warms a batch (gfx/finish).

/** Whether the word was given since the last frame's start took it. */
let playFrame = false;

/** The frame about to be drawn is one of play (the graphics controller's frame()). */
export function markPlayFrame(): void {
  playFrame = true;
}

/** Whether the frame starting now was said to be one of play; the word is taken, so the next frame's start hears none. */
export function tookPlayFrame(): boolean {
  const said = playFrame;
  playFrame = false;
  return said;
}
