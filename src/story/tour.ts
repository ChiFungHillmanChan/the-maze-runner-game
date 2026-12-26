import { CONFIG } from '../config';
import { placeSpot, type PlaceId } from '../people/places';
import { routeBetween } from '../people/walkGraph';
import type { Pt } from './beat';

// Rook's tour of the base (C33): five stops, one short line at each. Pure: the beat feeds it where the player and Rook
// are, and it says when a line plays and when the walk is over. The game moves Rook along `tourRoute`.

export interface TourStop {
  place: PlaceId;
  slot: number;
  line: string;
}

/** The stops, in the order Rook walks them: cookhouse, fields, healer, Chart House, campfire. Plain, tired and kind. */
export const TOUR_STOPS: readonly TourStop[] = [
  { place: 'cookhouse', slot: 0, line: 'The cookhouse. Two meals a day, and Tamsin counts the bowls. Eat what you are given.' },
  { place: 'fields', slot: 0, line: 'The fields. Seed is short, so everyone digs. You will too.' },
  { place: 'healer', slot: 0, line: "Mara's house. Hurt or sick, you come here first. Don't wait it out." },
  { place: 'chartHouse', slot: 0, line: 'The Chart House. Pell keeps the maps there, and the wayfinders bring them back.' },
  { place: 'campfire', slot: 0, line: 'And the fire. Most nights we sit round it. You can too.' },
];

/** Where Rook starts the tour from, as the graph knows it: the hatch rim, where an arrival stands. */
const START = { place: 'cage', slot: 0 } as const satisfies { place: PlaceId; slot: number };

/** How long the player must stay `tourLeave` m from Rook before he gives up on the walk, in seconds. */
export const TOUR_AWAY_SECONDS = 5;

/** What Rook says when the player has gone off. */
export const TOUR_LEFT_LINE = 'Another time, then. Come and find me.';

export interface TourState {
  /** The stop Rook is leading toward. */
  stop: number;
  /** How long the player has been `tourLeave` m or more from Rook, in seconds. */
  away: number;
  over: boolean;
}

export const newTour = (): TourState => ({ stop: 0, away: 0, over: false });

/** The way for Rook's leg toward stop `stop`: from where the last stop was (the hatch for the first), pulled taut round the buildings. */
export function tourRoute(stop: number): readonly Pt[] {
  const from = stop === 0 ? START : TOUR_STOPS[stop - 1];
  const to = TOUR_STOPS[stop];
  return routeBetween({ place: from.place, slot: from.slot }, { place: to.place, slot: to.slot }).points;
}

const near = (a: Pt, b: Pt, r: number): boolean => Math.hypot(a.x - b.x, a.z - b.z) <= r;

/**
 * One step of the tour. A stop's line plays when the player and Rook are both within `tourReach` of it, and the tour
 * ends after the last stop. It also ends, with Rook's parting line, once the player has been `tourLeave` m from him for
 * `TOUR_AWAY_SECONDS`. `rook` is null while he is not on stage: nothing counts then. Returns the line to say, if any.
 */
export function stepTour(t: TourState, player: Pt, rook: Pt | null, dt: number): string | null {
  if (t.over || rook === null) return null;
  const spot = placeSpot(TOUR_STOPS[t.stop].place, TOUR_STOPS[t.stop].slot);
  if (near(player, spot, CONFIG.ESCORT.tourReach) && near(rook, spot, CONFIG.ESCORT.tourReach)) {
    const line = TOUR_STOPS[t.stop].line;
    t.away = 0;
    t.stop++;
    if (t.stop >= TOUR_STOPS.length) t.over = true;
    return line;
  }
  t.away = near(player, rook, CONFIG.ESCORT.tourLeave) ? 0 : t.away + dt;
  if (t.away >= TOUR_AWAY_SECONDS) {
    t.over = true;
    return TOUR_LEFT_LINE;
  }
  return null;
}
