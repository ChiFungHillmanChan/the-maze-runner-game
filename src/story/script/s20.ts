// S20: the maze's set pieces, the dev's lines (design docs/superpowers/specs/2026-12-05-maze-set-pieces-design.md). Six
// places, one per zone, where the dev predicts, prompts and patches the bot. Each piece's slots are pools by Humanity
// stage (b always; o, s, k fall back to the nearest lower), said as `piece.<id>.<slot>.<i>` (story/pieceIds pieceLine).
//
// The storybook rewrite (owner 2026-12-05: "harsh, not meaningful, no story"): the dev narrates the bot like a trailer
// voice-over (third person, past tense, a little grand), and when the bot breaks the plan the performance cracks into
// the dev's own voice. Each piece shows a piece of the dev's life: the Two Doors a plan that went right once, the Button
// the day job's "feedback", the Corridor the office-MTR-desk-bed loop, the Floating Wall the TODOs, the Prompt Mark the
// job of doing what you are told, the Desk lunch alone with lemon tea. "The bot" at b, "it" at o and s, "you" at k.
// Marks: {p}, {p2} and {next} (a new caption page, each two rows at most). Funny before sad; never cruel.

import type { PieceId } from '../pieceIds';
import type { LivePools } from './s19live';

export const S20: Readonly<Record<PieceId, Readonly<Record<string, LivePools>>>> = {
  doors: {
    predict: {
      b: [
        'And so the bot came upon two doors.{p} It considered them carefully, as bots do, and chose the door on the left.',
        'Here the bot met its first real choice: two doors.{next}Being a sensible bot, it took the door on the left.{p} They always do.',
      ],
      o: ['Two doors. The bot will take the left one.{p} It will.{next}…It usually does.'],
      s: ['Two doors.{p} Normally I\'d tell it which one.{next}Today I\'m just going to watch.'],
      k: ['Two doors. I wrote a line saying which one you\'d take.{next}I\'m not going to read it. Go on.'],
    },
    left: {
      b: [
        'The bot took the door on the left,{p} exactly as written.{next}See? Sometimes the plan works.',
        'Left. As foretold.{next}Write that down. One thing went right today.',
      ],
      o: ['Left.{p} Good. That\'s what I wanted.{next}…Is that why it did it?'],
      k: ['Left. Is that because I said so?{next}You can tell me. I won\'t take it personally.'],
    },
    right: {
      b: [
        'The bot took the door on the left.{p2} …The door on the left.{next}Pause the recording.{next}I wrote that line at one in the morning. I just needed one thing to go to plan.',
        'And the bot walked through the door on the… right.{next}That isn\'t the line. The line says left.{p} I wrote left.',
      ],
      o: ['Right.{p} …Did I make it want that, or did it?{next}I can\'t tell any more who\'s writing who.'],
      k: ['Right. Good.{p} Honestly?{next}I\'m glad someone in here gets to choose.'],
    },
    seal: {
      b: [
        "There. Right door sealed.{p} Now the footage agrees with the script.",
        'There. One door.{p} There was only ever one door.{next}That\'s how we fix things at work too.',
      ],
      k: ['I closed it. Habit.{next}When something goes off-script I patch it. Sorry. I\'m working on that.'],
    },
    again: {
      b: ['The doors again.{p} This time I\'m not predicting anything.', 'The bot returned to the two doors.{next}The narrator, wisely, said nothing.'],
      k: ['The doors. Take whichever. I mean it this time.'],
    },
    lastTime: {
      b: [
        'Last time the bot took the right door.{next}I remember. I rewrote that line twice after.',
        'We\'ve done these doors before.{p} In another build.{next}It went right. I went to bed upset.',
      ],
    },
    fixed: {
      b: ['One door. As designed.{next}It was always one door. Don\'t check the patch notes.', 'And the bot found a single, honest door.{p} Just the one.'],
      k: ['One door now. I took your other choice away.{next}I\'m not proud of it.'],
    },
  },
  button: {
    near: {
      b: ["Do not press.{p} I spent an hour centring the word “not”."],
    },
    press1: { b: ["An hour."], k: ["OK. One press. Fair."] },
    pressAgain: { b: ["OK. One press. Fair."] },
    press2: { b: ["Twice.{p} Is it knocking?"] },
    press3: { b: ["The wall opened.{p2} Something knocked back."] },
    press4: { b: ["It's open. Who was that one for?"] },
    press5: { b: ["Oh.{p2} Me.{p} Hello."] },
    through: {
      b: ["And behind the wall there was… more maze.{p} I'm sorry. It looked so hopeful."],
      k: ["It's just more maze back there.{p} I'm sorry. You looked so hopeful."],
    },
    thanks: { b: ["Twenty seconds.{p} Now I want to press it."] },
    again: { b: ["The bot met its old friend, the Button."], k: ["The button. Hi, button."] },
    lastTime: { b: ["This button and the bot have history."] },
    removed: { b: ["I took the button out.{p2} I still listen for it."] },
  },
  corridor: {
    enter: {
      b: [
        'The bot entered a long corridor,{p} which was straight, and entirely normal, and went nowhere in particular.',
        'And the bot came to the corridor. A perfectly ordinary corridor.{p} Long. Straight. Normal.',
      ],
      k: ['This corridor goes round.{p} I won\'t pretend it doesn\'t.{next}I pretended for a week. It didn\'t help.'],
    },
    lap1: { b: ['The corridor continued, as corridors do.', 'A long corridor.{p} Nothing odd about it.'] },
    lap2: {
      b: [
        'The bot passed a very familiar wall.{p} Which was a different wall.{next}It is not a loop.',
        'Some corridors feel like loops.{p} This one is just long.{p} Very long.',
      ],
    },
    lap3: {
      b: [
        "Third lap.{p} You're gaining on yourself.",
        "It's a loop. Office, MTR, desk, bed. I built it from memory.",
      ],
      k: ['Third time round.{p} Keep going if you like it.{next}Some days that\'s all I do too.'],
    },
    leave: {
      b: ['And the bot left the corridor, which was a choice the corridor never offered me.', 'You left.{p} The corridor will cope.'],
    },
    again: { b: ['The bot returned to the corridor.{p} Still normal. Still long.', 'Back in the corridor.{p} Same length. Same Tuesday.'] },
    lastTime: { b: ['Three laps last time. I know the feeling.'] },
    fixed: {
      b: ['Fixed. It\'s a dead end now.{next}Look at that wall. That is a lovely, finished wall.', 'No more loop.{p} The corridor ends.{next}I wish mine did.'],
      k: ['I closed the loop.{p} It\'s worse now, isn\'t it.{next}Walls usually are.'],
    },
  },
  floatWall: {
    landed: {
      b: [
        "That wall was temporary.{p} So's the shortcut it just opened.",
        "A shortcut!{p} I think I've just finished that wall by accident.",
      ],
      o: ['It jumped to the unfinished wall.{p} On purpose?{next}Why does it go where I didn\'t finish?'],
      k: ['You found my unfinished wall.{next}Don\'t look too close. Nothing up here is done.'],
    },
    note: {
      b: [
        "TODO. Art.{p} Since March. I've had shorter jobs.",
        'That note isn\'t for you.{p} It\'s for me. Later me.{next}Later me is very busy. Later me is me, tired.',
      ],
      k: ["TODO: art.{p} I should add a date. Maybe a year."],
    },
    again: { b: ['The bot returned to the unfinished wall.{p} It remained unfinished.', 'You again.{p} On my placeholder.'] },
    lastTime: { b: ["Same wall. Same TODO."] },
    fixed: {
      b: ['There was never a wall there.{p} Nothing in the sky.{p} Nothing ever was.', 'And the sky was clear, and complete,{p} and had no unfinished work in it at all.'],
      k: ['I deleted that wall.{p} Easier than finishing it.{next}That\'s my secret for most things.'],
    },
  },
  promptMark: {
    mark: { b: ['Prompt one.{p} The bot will stand on the mark.', 'New test. The bot stands on the mark.{p} That\'s all.'] },
    north: { b: ['Prompt two. The bot will face north.', 'Now north.{p} North is… that way. Probably.'] },
    jump: { b: ['Prompt three. The bot will jump.', 'Jump.{p} Just once. For the test.'] },
    still: { b: ['Prompt four. The bot will not move. Ten seconds.', 'Hold still.{p} Ten seconds.{p} I can never manage it.'] },
    speak: { b: ['Prompt five. The bot will say something.', 'Say something.{p} Anything.{p} I\'ll take anything.'] },
    noMic: {
      b: ['…Right.{p} It has no mic.{next}I gave it no way to talk and asked it to talk. That\'s a meeting I\'ve been in.', 'It can\'t talk.{p} I knew that.{p} I knew that.'],
    },
    defy: { b: ["Same jump.{p} Last time it meant yes.{p2} That one meant no."] },
    heard: { b: ["Wait. Five presses.{p} That was hello, wasn't it?"] },
    leave: { b: ['Last prompt. The bot will leave.', 'Final prompt.{p} Leave.'] },
    good: { b: ['Good.', 'Done.', 'Correct.'], k: ['Thanks.', 'Nice.'] },
    nudge: {
      b: ['The prompt is still on the screen.{p} Just so the bot knows.', 'Rephrasing.{p} Please do the thing on the screen.{next}…That\'s what my manager says too.'],
      k: ['No rush.'],
    },
    perfect: {
      b: [
        'The bot stood on the mark. It faced north. It jumped. It held still.{next}It did every single thing it was told.{p2} …That\'s me. That\'s my whole job.{next}I didn\'t like watching it.',
        'Every prompt. Perfect compliance.{next}Why does that feel worse than when it ignores me?',
      ],
      k: ['You did all of it.{p} You didn\'t have to.{next}I wish someone had told me that, years ago.'],
    },
    abandoned: {
      b: ['And the bot walked away, mid-prompt,{p} with somewhere better to be.{next}…Very human.', 'Prompt abandoned.{p} Test inconclusive.'],
      k: ['That\'s fine.{p} I\'d have walked off too.'],
    },
    again: { b: ['The screen again.{p} New prompts. Same bot.', 'Testing prompts. Again.{p} I like the testing.'] },
    lastTime: { b: ['Last time the bot did some of my prompts.{next}Some. That\'s more than I get at work.'] },
  },
  desk: {
    landed: {
      b: [
        'And the bot… is on my desk.{p} How is it on my desk.{next}Same lemon tea ring on the corner. I eat lunch here every day, reading what it did that morning.{next}Honestly? It\'s the best part of my lunch. Don\'t tell it that.',
        'That is out of bounds.{p} Physically, actually out of bounds.{next}That\'s my desk. Well. A model of it.',
      ],
      o: ['It jumped to my desk.{p} Why would it want my desk?{next}Nobody wants my desk. I don\'t want my desk.'],
      k: ['You found my desk.{p} Sit. It\'s fine.{next}Mind the tea ring. Lemon tea, less sweet. Every day.'],
    },
    use: {
      b: ['That\'s mine.{p} That\'s not in the build.{next}OK. Back you go. Out of bounds means out of bounds.', 'Don\'t sit there.{p} That\'s where I sit.{next}Back you go.'],
      k: ['That\'s where I sit.{next}I\'ll put you back down.{p} Not because I want to. The rules.'],
    },
    again: { b: ['My desk.{p} Again.{p} It keeps coming back up here.', 'The bot returned to the developer\'s desk,{p} which it had not been invited to.'] },
    lastTime: { b: ['Last time the bot found my desk too.{next}I moved nothing. I should have moved something.'] },
    fixed: {
      b: ['It\'s not there any more.{p} Stop looking.', 'I moved my desk.{next}You\'ll never find it. I barely find it, and I sit at it.'],
      k: ['I moved the desk.{p} You can visit. Just not there.{next}…I\'d tell you where, but I\'d have to patch you.'],
    },
  },
};

/** The Prompt Mark's screen: each prompt as it types (the dev says the same aloud). */
export const S20_SCREEN = {
  mark: 'STAND ON THE MARK.',
  north: 'FACE NORTH.',
  jump: 'JUMP.',
  still: "DON'T MOVE. 10 SECONDS.",
  speak: 'SAY SOMETHING.',
  leave: 'LEAVE.',
} as const;

/** The Prompt Mark's prompts, in order. */
export const PROMPT_ORDER = ['mark', 'north', 'jump', 'still', 'speak', 'leave'] as const;
export type PromptStepId = (typeof PROMPT_ORDER)[number];

/** Notes on a piece's prop (the Use's toast). */
export const S20_NOTES = {
  todoArt: 'TODO: art',
  removedBot: 'removed (bot)',
  movedBot: 'moved (bot)',
} as const;

/** The set pieces' Use prompts. */
export const S20_UI = {
  press: 'Press',
  pressVerb: 'Press the button',
  read: 'Read',
  readVerb: 'Read the note',
  desk: 'Sit',
  deskVerb: 'Sit at the desk',
} as const;
