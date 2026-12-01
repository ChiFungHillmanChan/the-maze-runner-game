// S7.1 and S7.2 of the beta script (docs/superpowers/specs/2026-12-01-beta-build-script.md): night 6's question on the
// board, its four choices, its Pin button, and the dev's pencilled reasons beside an unmet "Everyone, together.",
// exactly as the script has them. Change a line there first. `{person}`, `{day}`, `{husk}` and `{n}` are filled by
// story/nightSix. What follows a choice (S7.3 on) is stage 12's. Pure data.

export const S7 = Object.freeze({
  'n6.intro': "No build tonight.{p2} I know you're not a bot.",
  'n6.ask': 'What do you want?',
  'n6.c.all': 'Everyone, together.',
  'n6.c.coop': 'I want to help you finish it.',
  'n6.c.white': 'Let me go.',
  'n6.c.ship': 'You decide.',
  'n6.pin': 'Pin it',
  'n6.r.cut': "{person} got cut on day {day}. The roster can't take everyone back.",
  'n6.r.deleted': "You deleted {husk}. I can't undo that.",
  'n6.r.left': '_cut/ still has {n}.',
} as const);

export type S7Id = keyof typeof S7;
