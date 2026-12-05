// S20: the maze's set pieces, the dev's lines (design docs/superpowers/specs/2026-12-05-maze-set-pieces-design.md). Six
// places, one per zone, where the dev predicts, prompts and patches the bot. Each piece's slots are pools by Humanity
// stage (b always; o, s, k fall back to the nearest lower), said as `piece.<id>.<slot>.<i>` (story/pieceIds pieceLine).
// Marks: {p} and {p2} only. At the Knows stage (k) the dev is tired and kind, not cross.

import type { PieceId } from '../pieceIds';
import type { LivePools } from './s19live';

export const S20: Readonly<Record<PieceId, Readonly<Record<string, LivePools>>>> = {
  doors: {
    predict: {
      b: ['The bot took the door on the left.', 'Two doors. The bot takes the left one.{p} It always does.'],
      o: ['The bot took the door on the left.{p} Probably.'],
      k: ['Left or right. Your call.{p} I mean it.'],
    },
    left: {
      b: ['Good.{p} Exactly as predicted.', 'Left. Like I said.{p} I love being right.'],
      o: ['Left.{p} OK. Good. That was a real choice, right?'],
      k: ['Left. Fine by me.'],
    },
    right: {
      b: ['The bot took the door on the left.{p} I\'m writing left.', 'That is the right door.{p} I said left. Out loud.'],
      o: ['Right.{p} …Did I make it want that, or did it?'],
      k: ['Right. Good. Surprise me.'],
    },
    seal: {
      b: ['There. One door.{p} There was only ever one door.', 'Patched. Live.{p} Nobody saw that.'],
      k: ['I closed it. Habit.{p} Sorry.'],
    },
    again: {
      b: ['…Go on, then.', 'The doors again.{p} I\'m not predicting anything.'],
      k: ['The doors. Take whichever.'],
    },
    lastTime: {
      b: ['You took the right door last time.{p} I remember.', 'We\'ve done the doors.{p} In another build.'],
    },
    fixed: {
      b: ['One door. As designed.', 'See? One door.{p} It was always like this.'],
      k: ['One door now.{p} I took the other away. I\'m not proud.'],
    },
  },
  button: {
    near: {
      b: ['That\'s a button. Leave it.', 'Do not press the button.{p} It says so. On the button.'],
      o: ['Don\'t press it.{p} Why do I even make these.'],
      k: ['There\'s a button. You know what to do.{p} Or not.'],
    },
    press1: { b: ['Please don\'t.', 'Hey.'], k: ['OK. One press.'] },
    press2: { b: ['That was logged.', 'Two. I\'m counting.'], k: ['Two.'] },
    press3: { b: ['Why does it want the button.', 'Three presses.{p} Is this a bug or a personality.'] },
    press4: { b: ['OK. What do you think it does?', 'Tell me what it does.{p} I built it and I don\'t know.'] },
    press5: {
      b: ['It does nothing.{p} I made it do nothing. Stop.', 'Nothing. It does nothing.{p} Like a lot of my work.'],
      k: ['It does nothing.{p} I think you knew that.'],
    },
    thanks: { b: ['…Thank you.', 'You left it alone.{p} Huh. Thank you.'], k: ['Thanks.{p} Really.'] },
    again: { b: ['The button again.', 'It\'s still a button.{p} Still don\'t.'], k: ['The button. Hi, button.'] },
    lastTime: { b: ['You pressed it last time.{p} A lot.', 'This button and I have history.'] },
    removed: {
      b: ['There\'s nothing there.', 'It\'s a post. Just a post.{p} Move on.'],
      k: ['I took the button away.{p} I miss it too.'],
    },
  },
  corridor: {
    enter: {
      b: ['This is a normal corridor.', 'Corridor. Long, straight, normal.'],
      k: ['This corridor goes round.{p} I won\'t pretend it doesn\'t.'],
    },
    lap1: { b: ['It\'s a long corridor.', 'Long corridor.{p} Nothing odd.'] },
    lap2: { b: ['It is not a loop.', 'Some corridors feel like loops.{p} This one is just long.'] },
    lap3: {
      b: ['Fine. It loops.{p} It\'s a feature.', 'OK. It\'s a loop.{p} I\'ll put it in the patch notes.'],
      k: ['Third time round.{p} Keep going if you like it.'],
    },
    leave: { b: ['Or just leave.{p} That\'s also fine.', 'You left the corridor.{p} The corridor will cope.'] },
    again: { b: ['The corridor. Still normal.', 'Back in the corridor.{p} It\'s the same length.'] },
    lastTime: { b: ['You walked this loop last time.{p} Three times.'] },
    fixed: {
      b: ['Fixed. It\'s a dead end now.', 'No more loop.{p} Look at that wall. Lovely wall.'],
      k: ['I closed the loop.{p} It\'s worse now, isn\'t it.'],
    },
  },
  floatWall: {
    landed: {
      b: ['You\'re not supposed to be up there.{p} That isn\'t finished.', 'How. That wall is placeholder.'],
      o: ['It jumped to the unfinished wall.{p} On purpose?'],
      k: ['You found my unfinished wall.{p} Don\'t look too close.'],
    },
    note: {
      b: ['Don\'t read that.', 'That note isn\'t for you.{p} It\'s for me. Later me.'],
      k: ['TODO: art.{p} Yeah. Still to do.'],
    },
    again: { b: ['Off the unfinished wall, please.', 'You again. On my placeholder.'] },
    lastTime: { b: ['You found this last time too.{p} I never finished it.'] },
    fixed: {
      b: ['There was never a wall there.', 'Nothing in the sky.{p} Nothing ever was.'],
      k: ['I deleted that wall.{p} Easier than finishing it.'],
    },
  },
  promptMark: {
    mark: { b: ['Prompt: stand on the mark.', 'New prompt.{p} Stand on the mark.'] },
    north: { b: ['Prompt: face north.', 'Now face north.'] },
    jump: { b: ['Prompt: jump.', 'Jump.'] },
    still: { b: ['Prompt: don\'t move.{p} Ten seconds.', 'Hold still. Ten seconds.'] },
    speak: { b: ['Prompt: say something.', 'Say something.{p} Anything.'] },
    noMic: { b: ['…Right. No mic.', 'It can\'t talk.{p} I knew that. I knew that.'] },
    leave: { b: ['Prompt: leave.', 'Last prompt.{p} Leave.'] },
    good: { b: ['Good.', 'Done.', 'Correct.'], k: ['Thanks.', 'Nice.'] },
    nudge: {
      b: ['The prompt is still there.', 'Rephrasing.{p} Please do the thing on the screen.'],
      k: ['No rush.'],
    },
    perfect: {
      b: ['Perfect compliance.{p} I don\'t like it.', 'Every prompt.{p} Why does that feel worse.'],
      k: ['You did all of it.{p} You didn\'t have to.'],
    },
    abandoned: {
      b: ['Prompt abandoned.', 'It walked off mid-prompt.{p} Very human.'],
      k: ['That\'s fine.{p} I\'d have walked off too.'],
    },
    again: { b: ['The screen again.{p} New prompts, same bot.', 'Testing prompts. Again.'] },
    lastTime: { b: ['You did my prompts last time.{p} Some of them.'] },
  },
  desk: {
    landed: {
      b: ['How did you get up there.', 'That is out of bounds.{p} Physically out of bounds.'],
      o: ['It jumped to my desk.{p} Why would it want my desk.'],
      k: ['You found my desk.{p} Sit. It\'s fine.'],
    },
    use: {
      b: ['That\'s mine.{p} That\'s not in the build.', 'Don\'t touch that.{p} Out of bounds. Back you go.'],
      k: ['That\'s where I sit.{p} I\'ll put you back down.'],
    },
    again: { b: ['My desk. Again.', 'You keep coming up here.'] },
    lastTime: { b: ['You found my desk last time.{p} I moved nothing. Then.'] },
    fixed: {
      b: ['It\'s not there any more.{p} Stop looking.', 'I moved my desk.{p} You\'ll never find it.'],
      k: ['I moved the desk.{p} You can visit. Just not there.'],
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
