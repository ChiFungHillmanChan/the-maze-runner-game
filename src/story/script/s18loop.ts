// The daily loop's strings from S18 of the beta script (docs/superpowers/specs/2026-12-01-beta-build-script.md), by id,
// exactly as the script has them, all added by gaps-loop (beta 15d): the bedroll by day, the north gate's wheel and
// the landmark mementos. Pure data.

export const LOOP_UI = Object.freeze({
  /** S18 sleep.day: the bedroll's Use by day and at dusk. */
  lieDown: { prompt: 'Lie down', verb: 'Lie down' },
  /** S18 sleep.up: the Use while asleep by day. */
  getUp: { prompt: 'Get up', verb: 'Get up' },
  /** S18 sleep.veil: the line on the veil while asleep by day. */
  veil: 'Asleep. Any key or tap to get up.',
  /** S18 gate.wheel: the north gate's wheel, by day. */
  wheel: { prompt: 'Turn the gate wheel', verb: 'Turn' },
  /** S18 memento.take / memento.put: a landmark memento taken, and put back at its place. */
  take: { prompt: 'Take the memento', verb: 'Take' },
  put: { prompt: 'Put the memento back', verb: 'Put back' },
  /** S18 memento.back: said as it goes back (not on day 4, whose card counts them). */
  back: 'Back where it belongs.',
  /** S18 memento.item: the memento carried, on the HUD's items line; `{zone}` is its zone's name. */
  item: 'Memento ({zone})',
} as const);
