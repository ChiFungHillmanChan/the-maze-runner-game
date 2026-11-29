import type { TimePoint } from '../core/clock';
import type { Layout } from '../core/layout';
import { nextNight, nightView, vaultNights, type NightView } from '../core/schedule';
import { locksOfNight } from '../core/timeline';
import type { Rota } from './rota';

// What the Chart House board shows (Phase 3): the coming night, what is locked now, as many nights past it as the
// map's stage reads ahead, the vaults' next nights, the day's runners and which zones the chart is current for. Pure
// data; the board's drawing reads it. A forecast of 0 nights is the whole of what the board shows before the map
// reaches a forecast, and nothing of the sealed block is on it at any stage.

/** How many of each vault's next open nights the board lists. */
const VAULT_NIGHTS_SHOWN = 2;

export interface BoardView {
  /** The coming night. */
  next: NightView;
  /** The passages locked now: the locks of the night before the coming one. */
  lockedNow: number[];
  /** The nights after the coming one, in order; none before the map reaches a forecast. */
  forecast: NightView[];
  vaults: { vault: number; zone: number; nights: number[] }[];
  rota: Rota;
  /** The chart's day and the zones it covers, or null while there is none to show. */
  charted: { day: number; zones: readonly number[] } | null;
}

/** The board at `tp`: `forecastNights` is how many nights past the coming one it reads ahead (0 before a forecast). */
export function boardView(world: Layout, tp: TimePoint, rota: Rota, forecastNights: number, charted: BoardView['charted']): BoardView {
  const next = nightView(world, nextNight(tp));
  return {
    next,
    lockedNow: [...locksOfNight(world, next.night - 1)],
    forecast: Array.from({ length: Math.max(0, forecastNights) }, (_, i) => nightView(world, next.night + 1 + i)),
    vaults: vaultNights(world, next.night, VAULT_NIGHTS_SHOWN),
    rota,
    charted,
  };
}
