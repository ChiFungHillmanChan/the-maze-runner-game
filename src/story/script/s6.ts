// The beta script's S6 (the dev remembers), from docs/superpowers/specs/2026-12-01-beta-build-script.md. The script is the
// source: every string here is copied from it exactly (beta roadmap rule: quote, never reword). A line missing from it
// is added to the script first, marked `(added by spine)`. Pure data.

import type { EndingId } from '../ids';

/**
 * S6.1: the dev's first line of the next run or rollback after each ending, keyed by ending id. No Response has none
 * of its own: its next waking says open.idle2 or open.idle3 (S2). `{n}` is the test number.
 */
export const NEXT_LINE: Readonly<Partial<Record<EndingId | 'late', string>>> = {
  nowall: "Walls are back. Don't.",
  sunset: 'New build. I left the bench in.',
  crash: 'Restarted. Something stacked fifty things on one tile.{p} I added a limit.',
  write: 'Test #{n}. Someone left a name in my files. I kept it.',
  swap: 'I had a dream last night…{p} Never mind. Test #{n}.',
  double: "New protagonist didn't work out. Bringing the old one back. You.",
  bin: 'Something weird in the bin last night. Rolling back.',
  out: 'The bot disconnected last night. Reconnected. Huh.',
  stay: 'New install. I found an old game folder open. Weird.',
  first: "New install. Why was MAZE!! running? I haven't opened that in years.",
  white: "Rolled back. There was a door where there shouldn't be.",
  ship: 'New version. Same as last time, please.',
  all: "New project. This time… I'm keeping all of them.",
  coop: "New install. Your chair's still here.",
  strike: "Rolled back. Nobody's going to strike today. Right?",
  clear: "New install. I put everyone back. Don't.",
  axed: "…I opened it again.{p} Don't make me regret it.",
  scare: 'Was that you last time?',
  dc: "Rolled back. Don't close the game during a build.",
  late: 'Oh. You came back.',
};

/** S6.2: seeing an ending again: its second time's line, then the line for the third time and every time after. */
export const REPEAT_LINES: Readonly<Record<EndingId, readonly [string, string]>> = {
  nowall: ["No walls. Again. You're very consistent.", 'I should just make a mode with no walls.'],
  sunset: ['Again? …Yeah. Again.', "Every time. It's still good."],
  crash: ['Different seed, same pile.', "You know the limit's fifty. You know."],
  write: ["Another name. You're running out of backgrounds.", 'How many people are you?'],
  swap: ['That dream again.', 'Stop taking my chair.'],
  double: ['Cut again.', 'You keep sleeping in that bed.'],
  bin: ['You were in the bin. Again.', 'Stay out of _cut/ on night seven!'],
  out: ['Gone again.', 'Out there again. Bring me back a photo.'],
  stay: ['You went back to sit with them.', 'They like the company, I think.'],
  first: ['Played MAZE!! again?', 'It only has three steps. You know that.'],
  white: ["White. Again. You still don't have a name.", "Write yourself a name first. I'm begging."],
  ship: ['Shipped. Again. Thanks, bot.', 'We shipped it three times. Nobody bought it.'],
  all: ['Everyone. Again.', 'You always bring them all back.'],
  coop: ['Your walls are still ugly.', 'Our walls.'],
  strike: ['Another strike.', 'Fine! Fine. No build.'],
  clear: ['Again.', '…'],
  idle: ['Again?', 'Fine.'],
  axed: ['Shelved it again.', "It's always the third day."],
  scare: ['You scared me. Again.', "I'm getting used to it."],
  dc: ['Stop closing the game during a build.', "The build's fine. You're not."],
};

/** S6.3: caught (a rollback; the caption on waking), a pool per Humanity stage. `{husk}` is the Husk's name or plate. */
export const CAUGHT_LINES: Readonly<Record<'b' | 'o' | 's' | 'k', readonly string[]>> = {
  b: ['Rollback.', 'Caught. Again from this morning.'],
  o: ['Caught by {husk}. Rolling back.', 'Again from dawn.'],
  s: ["{husk} got you. You're OK. It's just this morning again."],
  k: ["You're OK. It's morning. It's morning again."],
};

/**
 * S6.3 on the chase's night, where a catch goes back to that evening and not to the morning (game/carry eveningSave), in
 * this order, at any stage. (Blind play, 2026-12-27: two of two were caught and had the whole day to do again.)
 */
export const CAUGHT_DUSK: readonly string[] = [
  "Caught. I'm putting it back at dusk.{p} I'm not making it live the whole day again.",
  "Again. Back to dusk.{p} They scream before they run. It's the only polite thing I gave them.",
  'Dusk again.{p} I could make them slower. I could.{p} No. Go on.',
];

/** S6.3: the same Husk a second time, at any stage. (A third time is Stand-In.) */
export const CAUGHT_TWICE = '{husk}. Twice now.';
