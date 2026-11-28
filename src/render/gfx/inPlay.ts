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
