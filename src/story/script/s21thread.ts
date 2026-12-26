// S21: the thread, the one story the dev tells over the seven days (design docs/superpowers/specs/
// 2026-12-26-continuing-story-design.md, Design 2; the owner approved the words on 2026-12-26). One beat at each fixed
// moment of a day: will the dev finish a game, and under it, what is the bot? The design is the source: every string is
// copied from it exactly. story/thread says which beat is due. Pure data.

/**
 * The beats by `<day>.<moment>`, some with another version after it: `.s` from Suspicion on, or what the player did. At
 * most one version of a beat is ever told.
 */
export const THREAD = {
  '1.wake': 'The bot woke up inside a maze that nobody had finished.{next}Its job was simple. Walk around. Get things wrong. At night, somebody would read about it and fix the maze.{next}The somebody was me. I have a day job. So in the daytime, it\'s mostly the bot.',
  '1.noon': "Lunch is over.{p} Seven days until the demo. I've told people about it. That was a mistake.",
  '1.dusk': 'Nobody else has ever played this.{p} So technically, the bot is my biggest fan.',
  '1.night': "This is my seventh game.{p} The other six are in a folder. We don't open the folder.",

  '2.morning.pressed': "The board says I removed a button.{p} I've never been that annoyed by a button before.",
  '2.morning': "The maze moved last night. That was me.{p} I hope the bot wasn't leaning on anything.",
  '2.noon': "I read the log twice today.{next}The first time was for bugs. I don't have a reason for the second time.",
  '2.dusk': "The test plan says the bot walks into walls for a week.{p} It doesn't say anything about good company.",
  '2.night': "Everyone out there at night used to have a name.{p} The bot can't ask me which ones. That's convenient.",

  '3.morning': "That grey thing in the maze isn't a monster.{p} It's a first draft.",
  '3.noon': "When I cut somebody, they're meant to just stop.{next}They don't. They walk around outside, saying the last thing I wrote for them.",
  '3.dusk': "I wrote twenty people for this game. It could hold ten.{p} I'm good at maths. It didn't help.",
  '3.night': 'I kept everything they were carrying.{p} I told myself it was to save time later.',

  '4.morning': 'Today the bot puts lost things back. I wrote that task at two in the morning.{p} I may have been having a feeling.',
  '4.morning.s': 'Today you put lost things back. I wrote that task at two in the morning.{p} I may have been having a feeling.',
  '4.noon': "Someone at work asked if the game has a name. I said it's full of them.{p} They laughed. I wasn't joking.",
  '4.dusk': "I drew those things for people. Then I took the people away and left the things.{p} That's the wrong way round.",
  '4.night': "I tried to work out when I last had company this late.{p} I have a spreadsheet. It doesn't go back that far.",

  '5.morning': "There's a door out there that I locked.{p} I kept the key. I don't know what I did with the reason.",
  '5.noon': "The demo form wants a picture of the exit.{p} I've sent them a very nice picture of a wall.",
  '5.dusk': "The exit's on my list.{p} It's been on there longer than the maze has.{next}I'll get to it. I say that about most things that end.",
  '5.night': "I'm very good at starting games.{next}This one has a date on it.{p} The date was meant to help.",

  '6.morning': "The roster's one name too long for the demo.{p} I keep typing a name and then going to make tea.",
  '6.noon': "I put the list under my lunch so I wouldn't look at it.{p} Now it has soy sauce on it. It's still too long.",
  '6.build': "It didn't pick anyone.{p} Good. …No. Not good. {p}Good.",
  '6.build.s': "You didn't pick anyone.{p} Good. …No. Not good. {p}Good.",
  '6.night': "Tomorrow I press Send.{next}I've written the email four times. It says “Here is the game.” I keep adding “sorry”.",

  '7.morning': 'I took the day off work. I told them I had a thing.{p} This is the thing.',
  '7.noon': "I've been looking at the Send button since breakfast.{p} Somebody should put a sign on it. “Do not press.”",
  '7.dusk': "It didn't stick to my list, and I've never had a better week.{p} There's no box for that on the form.",
  '7.dusk.done': "It did everything I asked. Every single thing.{p} I'm a bit sad about that, and there's no box for it on the form.",
  '7.dusk.s': "I don't know what's been walking around in there.{p} I know I'd miss it.",
} as const;

/** The second thread: a dusk's beat for a game whose day 1 has begun again, when that day's own was already told. By day, from day 1. */
export const THREAD_AGAIN = [
  "I'd swear I've read this log before.{p} It says Day 1 at the top.",
  "There's a wall I remember fixing.{p} The file says I never touched it.",
  'The grey ones were quiet today.{p} As if somebody had told them who was coming.',
  'I went to write a note about the bot, and there was one already. In my handwriting.{p} It said “be nice to it”.',
  "I checked the list again. The exit's still on it.{p} I was hoping it had built itself.",
  "The roster's too long again.{p} I don't think I'm meant to get good at this.",
  "If this is the second time, I'd like to do it better.{p} If it's the first, the same.",
] as const;

/** Once a game, when the dev has had nothing new to say for a while and no beat is due. */
export const THREAD_DRY = "I've run out of things to say.{p} I'll just sit here, if that's all right.";
