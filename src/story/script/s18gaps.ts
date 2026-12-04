// The beta script's S18 rows of stage 15e (gaps-husks), from docs/superpowers/specs/2026-12-01-beta-build-script.md: the
// rows marked `(added by gaps-husks)` there. Kept apart so lanes that add S18 rows never edit the same lines. Pure data.

import type { Prompt } from './s18lift';

export const GAPS_UI = {
  /** S18 axe.swing: at a Husk in reach, the axe in hand. */
  swing: { prompt: 'Swing the axe', verb: 'Swing' },
} as const satisfies Record<string, Prompt>;
