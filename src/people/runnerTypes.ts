import type { Dir } from '../core/grid';
import { SECTORS } from '../core/sectors';
import { CAST } from './cast';

// The runners' shared words (Phase 3): who runs, which zone each gate opens into, and the stages the player's own
// running and the map pass through.

/**
 * The ids a runner with a gate of their own can have. Mara led them in the old game; in the beta she is the healer
 * (beta spec §7.8) and has no gate, so NPC_RUNNERS is Ivo, Cass and Oren, and a rota never names her.
 */
export type RunnerId = 'mara' | 'ivo' | 'cass' | 'oren';

/** The runners, in cast order. */
export const NPC_RUNNERS: readonly RunnerId[] = CAST.filter((d) => d.gate !== undefined).map((d) => d.id as RunnerId);

/** The zone (SECTORS index) each gate opens into. Zones B and E (1 and 4) lie between the gates and are no runner's. */
export const GATE_ZONE: Readonly<Record<Dir, number>> = { N: 0, E: 2, S: 3, W: 5 };

/** Whether the player runs: not at all, only the first time out, or as one of the runners. */
export type PlayerRun = 'none' | 'first' | 'runs';

/** How far the Chart House's map has reached, 0 (nothing) to 3. */
export type MapStage = 0 | 1 | 2 | 3;

/** The letter of zone `zone`, as the board and the journal print it. */
export const zoneLetter = (zone: number): string => SECTORS[zone].letter;
