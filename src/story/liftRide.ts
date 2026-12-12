import { CONFIG } from '../config';

// The two decks, in the shaft's local metres. The top shot clears the closed hatch above it.
// Line up with the inspection window in both directions. Change sets behind the closed landing doors.
export const TOP_DECK = -3.05;
export const LOW_DECK = -39.9;
export const LANDING = CONFIG.CAGE.liftSeconds - 1.65;
export const BRAKE = LANDING - 0.25;
const INSPECTION = 3.55;
const LAB_DECK = -24.25;

/** Cubic with continuous velocity at the inspection window and a braked stop at the landing. */
export function deckHeight(up: boolean, t: number): number {
  const before = t < INSPECTION;
  const from = before ? (up ? LOW_DECK : TOP_DECK) : LAB_DECK;
  const to = before ? LAB_DECK : (up ? TOP_DECK : LOW_DECK);
  const start = before ? 0.62 : INSPECTION;
  const duration = (before ? INSPECTION : BRAKE) - start;
  const u = Math.min(1, Math.max(0, (t - start) / duration));
  const velocity = up ? 2.1 : -2.1;
  const tangent = before ? u * u * (u - 1) : u * (1 - u) * (1 - u);
  return from + (to - from) * u * u * (3 - 2 * u) + velocity * duration * tangent;
}
