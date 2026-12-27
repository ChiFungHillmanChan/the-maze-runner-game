// S7.3–S7.5 of the beta script (docs/superpowers/specs/2026-12-01-beta-build-script.md): what the dev says after night
// 6's choice, night 7's long talk with "Everyone", and night 7's line before the last build without it. Copied exactly
// from the script; change a line there first. S7.1–S7.2 (the question itself) are script/s7.ts (lane 04's). Pure data.

import type { HumanityStage } from '../humanity';
import type { NightSixChoice } from '../nightSix';

/** S7.3: the dev's line after each choice is pinned, in order; `coop` adds its second line once The First Game was seen. */
export const AFTER_CHOICE: Readonly<Record<NightSixChoice, string>> = Object.freeze({
  all: '…OK. Tomorrow I won\'t build. Stay up with me?',
  coop: 'You want to… OK. Tomorrow night the editor\'s yours.',
  white: 'OK. I\'ll open the door.',
  ship: 'OK. I\'ll ship it.{p2} Sorry.',
});

/** S7.3: coop's extra line, said after its own when The First Game is in the book ("(first seen)"). */
export const AFTER_COOP_FIRST = 'I made a game with an exit once. When I was fifteen.';

/** One exchange of night 7's talk (S7.4): the dev's line, the three replies, and the dev's answer to each, in order. */
export interface TalkExchange {
  /** The exchange's heading in the script ("Why", "The day job", …): its id. */
  id: 'why' | 'job' | 'cut' | 'exit' | 'what' | 'morning';
  dev: string;
  replies: readonly [string, string, string];
  answers: readonly [string, string, string];
}

/** S7.4: the six exchanges, 21:00 to 05:00. The first answer is said again for the second reply ("(same)"). */
export const NIGHT_TALK: readonly TalkExchange[] = Object.freeze([
  {
    id: 'why',
    dev: 'Can I tell you why I make games?',
    replies: ['Tell me.', 'Why?', "You don't have to."],
    answers: [
      "When I was fifteen I made a maze with three steps. My mum played it. She said 'that's it?'{p} I've been making it longer ever since.",
      "When I was fifteen I made a maze with three steps. My mum played it. She said 'that's it?'{p} I've been making it longer ever since.",
      'I want to. Nobody asks.',
    ],
  },
  {
    id: 'job',
    dev: 'I have a job. A real one. Spreadsheets.',
    replies: ['Do you like it?', 'Quit.', 'Spreadsheets are a maze too.'],
    answers: ['It pays for the computer.', 'Ha. Then who pays for the computer.', "…OK, that's good. I'm stealing that."],
  },
  {
    id: 'cut',
    dev: "I cut nine of them before you got here. They were too many. I couldn't finish them all.",
    replies: ['They waited for you.', "You could've told me.", 'Juno was still waiting.'],
    answers: [
      'I know. Every night, at the door.',
      "I didn't know you were someone to tell.",
      "'Wait for me, I'm coming.' That was her only line. I never wrote the second one.",
    ],
  },
  {
    id: 'exit',
    dev: "I never built the exit. Did you know that? It's still a TODO.",
    replies: ['Why not?', 'Build it now.', "We don't need one."],
    answers: ["Because when it's done, it's done. Then you all just… leave.", 'Tomorrow. With a big door.', "…Maybe you don't."],
  },
  {
    id: 'what',
    dev: "What are you? You don't have to answer.",
    replies: ["I don't know.", 'A test.', 'Someone you made.'],
    answers: ['Me neither, about me.', "You're the only test that ever passed.", 'Then I made one good thing.'],
  },
  {
    id: 'morning',
    dev: "It's almost five. Hotfix time.{p} I'm not going to fix anything.",
    replies: ['Good.', 'Sleep.', 'Thank you.'],
    answers: ['Good.', 'After. I want to see this.', 'No. Thank you.'],
  },
] as const satisfies readonly TalkExchange[]);

/** S7.4, said once in place of the exchanges on a later night 7 with every answer heard. */
export const NIGHT_TALK_DONE = "We've said all of it.{p} Stay anyway?";

/** S7.5: the dev's line before night 7's last build without Everyone, by Humanity stage. */
export const LAST_NIGHT: Readonly<Record<'b' | 'o' | 's', string>> = Object.freeze({
  b: 'Last night. Build, then ship.',
  o: 'Last night. Weird week. Build, then ship.',
  s: "Last night. I don't know what you are. Shipping anyway.",
});

/** S7.5: the k line, after "You decide." on night 6. */
export const LAST_NIGHT_KNOWS = "I'm emptying _cut/ first. Don't watch.";

/** S7.5's line for a stage: k after "You decide.", else the nearest lower stage's (S1: a missing stage reads down). */
export function lastNightLine(stage: HumanityStage): string {
  return stage === 'k' ? LAST_NIGHT_KNOWS : LAST_NIGHT[stage];
}
