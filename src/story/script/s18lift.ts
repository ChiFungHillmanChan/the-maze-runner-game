// The beta script's S18 rows of stage 07 (the lift, the axes, `_cut/`), from docs/superpowers/specs/2026-12-01-beta-build-script.md.
// Kept apart from s18.ts so lanes that add S18 rows never edit the same lines. The script is the source: every string here
// is copied from it exactly; the rows marked `(added by lift)` there were added by this lane. Pure data.

/** A use prompt and its short verb (the touch button's label). */
export interface Prompt {
  readonly prompt: string;
  readonly verb: string;
}

const p = (prompt: string, verb: string): Prompt => ({ prompt, verb });

export const LIFT_UI = {
  axe: p('Take the axe', 'Take'),
  glass: p('Break the glass', 'Break'),
  fireaxe: p('Take the fire axe', 'Take'),
  chain: p('Cut the chain', 'Cut'),
  down: p('Press ↓', '↓'),
  up: p('Press ↑', '↑'),
  shaft: p('Climb the shaft', 'Climb'),
  fell: p('Fell the tree', 'Chop'),
  sleep: p('Lie down in the bed', 'Sleep'),
  terminal: p('Use the terminal', 'Use'),
  console: p('Use the console', 'Use'),
} as const;

export type LiftPromptId = keyof typeof LIFT_UI;

/** The toasts the lift needs (added by lift). */
export const LIFT_TOAST = {
  chained: 'The lift is chained shut.',
  thick: 'The axe bounces off. The chain is too thick.',
  nobutton: "There's no button.",
  lid: "There's a lid on the shaft.",
  logs: 'Two logs, for the stores.',
} as const;

/** S18 lift.print: the terminal's button (added by lift). */
export const PRINT = '[ PRINT ]';

/** S18 lift.case: the label on the kitchen's case. */
export const CASE_LABEL = 'Break glass in case of fire';
/** S18 hud.axe: the axe held, on the HUD's items line. */
export const HUD_AXE = { bram: "Bram's axe", cass: 'Fire axe' } as const;
/** S18 axe.label: carved on the handle. */
export const AXE_LABEL = 'BRAM';
/** S18 sign.cut: the sign the lift stops at. */
export const CUT_SIGN = '/assets/characters/_cut/';
/** S18 bed.plate: the plate's two lines. */
export const BED_PLATE = { name: 'NPC_{nn}', removed: 'Removed: day {d}', before: 'Removed: before v0.3' } as const;
