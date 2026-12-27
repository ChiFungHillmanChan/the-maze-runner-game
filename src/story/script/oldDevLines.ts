import type { HumanityStage } from '../humanity';

// The journal stores the line id, stage and fills. Keep only S19 and S20 slots whose old wording
// changed or whose pool index vanished. A string applies to all stages, an object to the named stages only.
type OldLine = string | Partial<Record<HumanityStage, string>>;
const early = (text: string, later?: string) => ({ b: text, o: text, s: later, k: later });
const beforeKnows = (text: string, k?: string) => ({ ...early(text), s: text, k });

const done = beforeKnows("And the bot completed its task, and the developer was quietly pleased. Good bot.", "Thanks. Really. That helped.");
const doneAgain = beforeKnows("Done. That was fast.{p} Too fast? No. Just good. Good bot.");
const late = "And at last, the bot did as it was asked. Eventually. In its own time.";
const lateAgain = "Oh. Now it listens. Fine. I'll take it. I'm not proud.";

const OLD_LINES: Readonly<Record<string, OldLine>> = {
  'open.board_hint': "Talk to everyone. It's on the board.{p} I did put it on the board, right?",
  'live.climbStart.1.0': { b: "The bot looked up at the wall, and thought, as bots do, of nothing at all.{next}…It's climbing. Of course it's climbing. There is no climb button.{next}I built that wall over a whole weekend in April. It's a very good wall.", k: "Careful up there. I never wrote fall damage properly.{next}It's on the TODO list. Everything's on the TODO list." },
  'live.climbStart.1.1': { b: "Our hero, a humble test bot, kept to the path laid out for it.{next}…It is not on the path. It is on the wall. Going up.{next}Fine. Bug four hundred and twelve: the bot has ambition." },
  'live.climbTop.1.0': beforeKnows("At last the bot stood atop the great maze, and beheld the world below.{next}…The world below is grey. I never textured up there.{next}Please don't look at the grey. Nobody was ever meant to see the grey."),
  'live.climbTop.1.1': beforeKnows("From the top of the maze, the bot could see everything.{next}Including the bits I haven't built. That's most of the back half.{next}It's a demo. Demos are allowed a back half."),
  'live.jump.1.0': beforeKnows("The bot, who had never been taught to jump, jumped.{next}…Did it just jump? I never gave it a jump.{next}I should read my own code. I wrote most of it on the MTR, standing up."),
  'live.jump.1.1': beforeKnows("And the bot hopped, lightly, like something with somewhere to be.{next}I don't remember adding jumping. I don't remember most of March."),
  'live.jump.3.0': "Every gap. It jumps every single gap. I've stopped flinching.",
  'live.jump.3.1': "The bot jumped again. The developer sipped a lemon tea and said nothing.",
  'live.maze.1.0': { b: "Leaving the safety of the base, the bot set out into the maze, alone and unafraid.{next}…That's the maze. In daylight. It just walked out.{next}It takes me twenty minutes to leave the flat in the morning. Look at it go." },
  'live.maze.1.1': { b: "And the bot went out into the maze, to see what the developer had made.{next}Mostly corridors. Long grey corridors. I made those on the MTR. It shows." },
  'live.duty.1.0': early("And the bot set to work beside {person}, as good bots do.{next}…Nobody asked it to. It just picked up the job.{next}That's more than I did in today's meeting."),
  'live.duty.1.1': early("The bot worked with {person}, and the work went well.{next}Suspiciously well. I don't trust a bot that helps without a ticket."),
  'live.talk.1.0': beforeKnows("The bot said hello to {person}, exactly as the dialogue test intended.{next}Good. Lovely. Now say something normal. Please be normal."),
  'live.talk.1.1': beforeKnows("And the bot stopped to talk with {person}, because that is what the button does.{next}I wrote those lines on my lunch break. I hope they hold up."),
  'live.talk.2.0': "{person} again. The bot was testing the same lines twice, as thorough bots do. Fine.",
  'live.talk.3.0': "It really likes {person}. That's not in the data. I'd know. I am the data.",
  'live.walkback.1.1': "And the bot went the wrong way.{p} No. It meant that.{p} Did it mean that?",
  'live.still.1.0': { b: "And the bot stood quite still, as if listening for something.{next}…Bot?{p} Hello?{next}Did it crash? Did I crash? I've been staring at this for ten minutes." },
  'live.still.1.1': { b: "The bot stopped. And the developer, out of habit, stopped too.{next}It's not moving. I'm not moving. We're both just here." },
  'live.journal.1.0': { b: "And at the end of each small adventure, the bot wrote in its journal.{next}…It writes things down? What does a bot write?{next}I keep a list too. It's mostly TODOs. Some of them are from March." },
  'live.cutdown.1.0': early("The bot found a stair that went down, and the developer said, very calmly, no.{next}…Don't go down there.{p} That folder isn't for testing.{next}That's where I put the ones I cut. I don't go down there either."),
  'live.cutdown.1.1': early("Beneath the maze lay a quiet place, and the bot, being curious, went down.{next}Wait. Not there. Please. Come back up."),
  'live.offscript.1.0': beforeKnows("And the bot did exactly as it was asked.{p2} …No. It didn't. Not even slightly.{next}I gave it a TODO. A very clear TODO. With a number on it."),

  'prompt.ask.7a.0': "And on the last night, after the build, the bot was to walk into the sealed zone.{next}It's the end of the demo. The last test. Then I send it off.",
  'prompt.ask.7a.1': "Last task. After the build, the sealed zone. That's the ending. That's all I have.",
  'prompt.again.1a.0': "Talk. To. Everyone. Once.{p} Please. It's the only task today.",
  'prompt.done.1a.0': done,
  'prompt.done.1a.1': doneAgain,
  'prompt.late.1a.0': late,
  'prompt.late.1a.1': lateAgain,
  'prompt.ask.1a.0': "And the bot read its very first task, which was to say hello to everyone, once.{next}A dialogue test. Every person, one hello. Easy. Even I could manage that.",
  'prompt.ask.1a.1': "Task one. The bot was to speak to every character, once each.{next}Just once. That's all I ask. That's all anyone asks.",
  'prompt.lower.1a.0': "OK. Not everyone. Anyone. One hello. I'd count one hello.",
  'prompt.rephrase.2b.0': "Middle of the base. At nine. Just stand. I do it on MTR platforms every day.",
  'prompt.ask.2b.0': "And when the build began, the bot was to stand in the middle of the base, very still.{next}I want to see the build from there. I've never seen it from the inside.",
  'prompt.ask.2b.1': "At nine, the build. The bot, in the centre of the base. Not moving. Like a statue.",
  'prompt.request.2b': { k: "At nine, would you stand in the middle? I want to see the build from where you are." },
  'prompt.done.6a.0': done,
  'prompt.done.6a.1': doneAgain,
  'prompt.late.6a.0': late,
  'prompt.late.6a.1': lateAgain,
  'prompt.ask.6a.0': "And the bot was given a hard task, which was to cut one character from the game.{next}Pick one. Remove them. We're testing the remove feature.{next}It's just a feature. It's a feature.",

  'fix.P7': "New TODO: get up. It slept all day. I'd like to do that one day. Just once.",
  'fix.P21': early("Retraining. The bot ignores its TODOs, so tonight it learns to listen.", "Retraining. Or maybe I just write bad TODOs. My feedback form says I'm \"unclear\"."),

  'piece.doors.seal.0': beforeKnows("And behind the bot, the other door quietly… was never there.{next}Patched live. Nobody saw that."),
  'piece.button.near.0': {
    ...beforeKnows("A button. It'll leave it.{p} It's a bot.{next}Bots don't wonder about things.{p} Do they.", "There's a button. It does nothing.{next}I'm telling you so you don't waste your afternoon. Like I did building it."),
    b: "Here the bot will find the Button.{next}Every good game has one button that does nothing. The wise bot reads the sign and walks on.",
  },
  'piece.button.near.1': { b: "This is the Button.{p} It says DO NOT PRESS on it.{next}In the story, the bot respects the sign." },
  'piece.button.press1.0': beforeKnows("And the bot pressed it.{p} …Once. Fine. Curiosity."),
  'piece.button.press1.1': beforeKnows("Please don't."),
  'piece.button.press2.0': beforeKnows("Twice. It's still the button that does nothing.", "Two."),
  'piece.button.press2.1': beforeKnows("Two. I'm not counting.{p} Two."),
  'piece.button.press3.0': "Three presses.{p} You know, there is a button like this at my day job.{next}It's called \"feedback\".{p} Nothing happens when you press that one either.",
  'piece.button.press3.1': "Three.{p} Is this a bug or a personality?{next}At work they'd call it \"engagement\".",
  'piece.button.press4.0': "OK.{p} What do you think it does?",
  'piece.button.press4.1': "Four.{p} Maybe it does do something.{p} I built it at midnight. Anything's possible.",
  'piece.button.press5.0': beforeKnows("It does nothing.{p} I made it do nothing.{next}I just wanted one thing in here that didn't need fixing.", "It does nothing.{p} I think you knew that.{next}I think you just liked that I answered."),
  'piece.button.press5.1': beforeKnows("Five. Still nothing.{next}Like a lot of my work, honestly.{p} You keep pressing anyway."),
  'piece.button.thanks.0': beforeKnows("And the bot read the sign, and walked on.{p} …Huh.{next}Thank you. Nobody ever does that.", "Thanks.{p} Really."),
  'piece.button.thanks.1': beforeKnows("…You left it alone.{p} Thank you."),
  'piece.button.again.0': beforeKnows("The Button, again.{p} It still does nothing.{p} It's very good at it."),
  'piece.button.again.1': beforeKnows("The bot met its old friend, the Button."),
  'piece.button.lastTime.0': "Last time the bot pressed this a lot.{next}I put it in the patch notes. My manager would be proud.",
  'piece.button.lastTime.1': "This button and the bot have history.",
  'piece.button.removed.0': beforeKnows("There is nothing there.{p} There was never a button.", "I took the button away.{p} I miss it too."),
  'piece.button.removed.1': beforeKnows("A post.{p} Just a post.{next}Buttons are a privilege. The bot abused it."),
  'piece.corridor.lap3.0': beforeKnows("Third lap.{p} OK. Confession.{next}I built this on a Tuesday and never noticed it was a loop.{next}Office, MTR, desk, bed, office.{p} I think I'd stopped noticing loops."),
  'piece.corridor.lap3.1': beforeKnows("Fine. It's a loop.{p} I'll put it in the patch notes.{next}Funny. I go round one every day and nobody patches that."),
  'piece.corridor.lastTime.0': "Last time the bot walked this loop three times.{next}So did I, this week. Office, MTR, desk, bed.",
  'piece.floatWall.landed.0': { b: "And the bot found itself on a wall that wasn't finished.{next}Because it isn't. Please don't stand on unfinished things." },
  'piece.floatWall.landed.1': { b: "How.{p} That wall is a placeholder.{next}It's held up by a TODO and good intentions." },
  'piece.floatWall.note.0': beforeKnows("Do not read the note. The note is not part of the story.{next}\"TODO: art.\" Since March.{p} There's a lot of TODO in my life, honestly.{next}This one's just the only one you can stand on.", "TODO: art.{p} Yeah.{next}I have a list like that for everything. Laundry. Mum. This."),
  'piece.floatWall.lastTime.0': "Last time the bot found this too.{next}And I still didn't finish it. Some TODOs just… stay.",
};

/** The wording between, of lines reworded a second time (2026-12-26). */
const SECOND_LINES: Readonly<Record<string, OldLine>> = {
  'prompt.ask.1a.0': "One hello each, bot. No making friends on company time.",
  'prompt.ask.1a.1': "Say hello to everyone once.{p} If it gets awkward, blame me. I wrote both sides.",
  'prompt.again.1a.0': "Everyone gets a hello. The quiet ones count too.",
  'prompt.done.1a.0': "Everyone got a hello.{p} No zeroes left in the log.",
  'prompt.late.1a.0': "Even the quiet ones.{p} Thank you.",
  'prompt.request.1a': "If you want, could you say hi to everyone? No pressure.{next}They've been waiting a while. So have I, a bit.",
  'prompt.ask.2b.0': "Centre of the base at nine. Stand still for eight seconds.{p} I'll move everything else.",
};

/** Which wording of its line a journal entry has: the first (no mark), the second or the third. */
export type Wording = '' | '2' | '3';

/** An earlier wording, as entry mark `was` says; undefined: today's. Never used to select new dialogue. */
export function oldDevLine(id: string, stage: HumanityStage, was: Wording): string | undefined {
  const read = (lines: Readonly<Record<string, OldLine>>): string | undefined => {
    const line = lines[id];
    return typeof line === 'string' ? line : line?.[stage];
  };
  return was === '3' ? undefined : (was === '' ? read(OLD_LINES) : undefined) ?? read(SECOND_LINES);
}

/** The mark a line said today is written with. */
export const wordingNow = (id: string, stage: HumanityStage): Wording =>
  oldDevLine(id, stage, '2') !== undefined ? '3' : oldDevLine(id, stage, '') !== undefined ? '2' : '';
