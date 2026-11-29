// The probe's card switch (dev server only: gfx/probe reads it behind import.meta.env.DEV): ?probecard=painted has Auto's
// test draw its cards with the session's painted needle card in place of its own stand-in (R12b-1), on the same build, so
// the stand-in's share of the test's time can be measured against the painted card's (ledger 249's card split). Never a
// player's: a production build has no switch. Pure, so Node tests it (tests/dev/probeCard.test.ts).

/** Which needle card the probe's cards wear: its own stand-in, or the session's painted one. */
export type ProbeCard = 'own' | 'painted';

/** The card the page asked for: 'painted' for ?probecard=painted, else the probe's own. */
export function probeCardRequested(search: string): ProbeCard {
  return new URLSearchParams(search).get('probecard') === 'painted' ? 'painted' : 'own';
}
