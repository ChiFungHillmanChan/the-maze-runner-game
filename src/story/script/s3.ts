// The beta script's S3 (lunch, 12:30–13:30 on days 2–7), from docs/superpowers/specs/2026-12-01-beta-build-script.md. The
// script is the source: every string here is copied from it exactly (beta roadmap rule: quote, never reword). Lunch plays
// one opener, one or two morning reactions (story/devlog lunchReactions, highest first) and one closer, all with the fork
// glyph (story/devLines). `{p}` is a pause, `{person}` and `{n}` are filled by code. Pure data.

import type { HumanityStage } from '../humanity';

/** A line per Humanity stage; a stage left out takes the nearest lower stage's (S1). */
export type StageLines = Readonly<Partial<Record<HumanityStage, string>>>;
/** A pool per Humanity stage (S1 Pools: never one of the last three picks of the slot). */
export type StagePools = Readonly<Record<HumanityStage, readonly string[]>>;

/** S3.1: the openers. */
export const LUNCH_OPENERS: StagePools = {
  b: ["Lunch. Let's see what the bot did.", 'Rice again. OK. Log.', 'Five minutes. Log.'],
  o: ["Let's see what the bot did this morning.{p} …Huh.", "The bot's log is longer than mine today.", 'Lunch. And the log. In that order.{p} No, the log first.'],
  s: ['OK. Log.{p} …What are you doing.', "I've been thinking about this log all morning.", 'I skipped the queue at the noodle place to read this.'],
  k: ["Hi.{p} It's lunch. Are you eating? Can you eat?", "Back. Tell me what you did.{p} I mean, I'll read it.", "I got iced lemon tea. Less sweet.{p} Don't know why I'm telling you."],
};

/** S3.2: the morning reactions, by script id (`lunch.<reaction>`, story/devlog LUNCH_PRIORITY). */
export const LUNCH_REACTIONS = {
  'lunch.base': { b: "It's been in the base all morning. Fine.", o: 'Still in the base. Is it… shy?', s: "You haven't left the base.", k: "Staying in today? That's fine." },
  'lunch.out': { b: 'It went into the maze. In daylight. OK.', o: 'Out in the maze again. Mapping, I guess.', s: 'Where are you going out there?', k: 'Be back before the gates close.' },
  'lunch.wall': { b: "It's at the wall again.", o: 'Why is it always at the wall.', s: 'You really want to get up there.', k: 'Is the view good? I never went up.' },
  'lunch.talk': { b: 'It talked to {person} {n} times. Testing, sure.', o: "{person}, {n} times. Bots don't have favourites.", s: 'You like {person}.', k: '{person} likes you too, I think.' },
  'lunch.cut': { b: "It's in _cut/?{p2} How.", o: 'How does it keep getting into _cut/.', s: 'What are you doing down there.', k: 'Please be careful down there.' },
  'lunch.axe': { b: "It's holding an axe I can't see.{p} The texture's missing. Whose axe is that?", o: 'That axe again.', s: 'Bram\'s axe. I forgot I made that.', k: "Bram would've liked you." },
  'lunch.room': { b: 'It moved furniture.', o: "It's decorating.{p} Bots don't decorate.", s: 'Your room looks nicer than mine.', k: 'Nice room.' },
  'lunch.sleep': { b: "It's asleep. In the daytime.", o: 'Sleeping again.', s: 'Are you tired?{p} Can you be tired?', k: 'Sleep if you need to.' },
  'lunch.none': { b: 'Nothing much. Good.', o: 'Quiet morning.', s: 'Quiet.{p} Too quiet, for you.', k: 'Quiet morning. Me too.' },
} as const satisfies Record<string, StageLines>;

export type LunchLineId = keyof typeof LUNCH_REACTIONS;

/** S3.3: the closers. */
export const LUNCH_CLOSERS: StagePools = {
  b: ['Back to work.', 'OK. Work.'],
  o: ["Back to work. Don't get stuck.", 'Work. Try not to break anything.'],
  s: ["Back to work.{p} I'll be thinking about it.", 'Gotta go. Behave.'],
  k: ['I have to go. Be careful out there.', 'Back at six. Wait for me.'],
};
