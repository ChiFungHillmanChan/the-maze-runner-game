// S8 of the beta script (docs/superpowers/specs/2026-12-01-beta-build-script.md): the board's messages, exactly as the
// script has them. Change a line there first. S8.1 the player's five lines, S8.2 the dev's replies by Humanity stage
// (null where the message is Too Soon instead), S8.3 the dev's notes on the Today tab once they know (`first` on the
// first day they know, else by day). Pure data.

import type { HumanityStage } from '../humanity';

/** The five messages, in the board's order. */
export const MESSAGE_IDS = ['human', 'out', 'who', 'walls', 'thanks'] as const;
export type MessageId = (typeof MESSAGE_IDS)[number];

/** S8.1: what each slip says. */
export const MESSAGES: Readonly<Record<MessageId, string>> = Object.freeze({
  human: "I'm human.",
  out: 'Let me out.',
  who: 'Who are you?',
  walls: 'Why are there walls?',
  thanks: 'Thank you.',
});

/** S8.2: the dev's reply to each message by the stage they read it at; null: Too Soon (§12), not a reply. */
export const REPLIES: Readonly<Record<MessageId, Readonly<Record<HumanityStage, string | null>>>> = Object.freeze({
  human: { b: null, o: null, s: '…I knew it.', k: 'I know.' },
  out: { b: null, o: null, s: "There's no exit yet. That's the problem.", k: "I'm working on it. Really." },
  who: { b: 'Who wrote this? Debug message?', o: "The bot's asking who I am. Funny bug.", s: "I make this game. That's all I am, lately.", k: 'Just someone who makes games badly.' },
  walls: { b: "It's a maze game.", o: 'Because it\'s a maze. Why is the bot asking?', s: "Because without walls there's no game.{p} I think.", k: "I don't know any more. Habit." },
  thanks: { b: '?', o: "Thank… who's writing these?", s: '…You\'re welcome. For what?', k: 'Thank you. For staying.' },
});

/** S8.3: the dev's handwritten note on the Today tab once they know: `first` the first day, else the day's. */
export const NOTES: Readonly<Record<'first' | 2 | 3 | 4 | 5 | 6 | 7, string>> = Object.freeze({
  first: "If there's really someone there: you don't have to do these.",
  2: "Tove's new. Be nice to her. I don't know who she is yet.",
  3: "Nobody gets cut if you talk to them. That's the rule. I'm sorry it's a rule.",
  4: "The mementos go back to the landmarks. Or don't. Your call.",
  5: "Tomorrow night I'll ask you something.",
  6: "The board says cut one. Don't.",
  7: 'Last day. Stay close to the base tonight.',
});
