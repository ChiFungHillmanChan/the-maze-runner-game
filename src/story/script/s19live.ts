// S19, the live lines (owner 2026-12-05: "make it like Stanley Parable … fun, interact like how people prompt AI or bot,
// and questioning itself"; design docs/superpowers/specs/2026-12-05-live-dev-narrator-design.md). Not from the beta
// script: written for the spoken dev, and reviewed by the owner in play. What the dev says *while* you act, where S2–S16
// are what it says at fixed times. Five kinds:
//   LIVE        reactions to what the bot does, three tiers (the 1st time this pass, the 2nd, the 3rd and on);
//   PROMPTS     each TODO said as a prompt to the bot, then the ignore ladder (again, rephrase, lower the bar, give up),
//               and the replies when it is done (on time, or late); `request` is the Knows stage's, which never nags;
//   NIGHT_LIFE  the dev's own night, said like a tired person and not to the bot (and noticing the bot is still up);
//   FIX_LINES   what the dev says it is fixing, one per patch rule, as a night build runs;
//   DOUBT       the dev questioning itself.
// A pool per Humanity stage (b Bot, o Odd bot, s Suspicion, k Knows); a stage left out takes the nearest lower one's
// (S1). Fills: {person} only (the voice cuts there); {p} and {p2} are pauses. Pure data.

import type { HumanityStage } from '../humanity';
import type { TodoId } from '../todos';

/** A pool per stage; `b` always, the rest when they differ. */
export type LivePools = Readonly<{ b: readonly string[] } & Partial<Record<Exclude<HumanityStage, 'b'>, readonly string[]>>>;
/** A line per stage; `b` always. */
export type LiveLine = Readonly<{ b: string } & Partial<Record<Exclude<HumanityStage, 'b'>, string>>>;

/** What the dev reacts to live (the narrator maps the dev log's kinds onto these). */
export const LIVE_TRIGGERS = [
  'climbStart', 'climbTop', 'fell', 'jump', 'jumpgap', 'maze', 'duty', 'talk', 'breakdoor', 'hithusk', 'truck', 'stack',
  'shortcut', 'sunset', 'walkback', 'still', 'map', 'journal', 'axe', 'door', 'vault', 'cutdown', 'callright', 'callwrong',
  'message', 'offscript', 'lastTime',
] as const;
export type LiveTrigger = (typeof LIVE_TRIGGERS)[number];

/** S19.1: the reactions, by trigger and tier. */
export const LIVE: Readonly<Record<LiveTrigger, Readonly<{ 1: LivePools; 2: LivePools; 3: LivePools }>>> = {
  climbStart: {
    1: { b: ["It's climbing.{p} I didn't put a climb button in.", 'Bot. That is a wall. Walls are for walking next to.'], s: ['You really want to see over, huh.'], k: ["Careful. I'm not good at fall damage."] },
    2: { b: ['Climbing. Again.', 'It found the wall again. Of course it did.'], k: ['Up again? OK. Hold on tight.'] },
    3: { b: ['Why does it keep climbing.', 'Prompt: stop climbing.{p} …It does not read prompts.'], s: ["What's up there that isn't down here?"] },
  },
  climbTop: {
    1: { b: ["It's on top of my maze.{p} Nobody is supposed to be on top of my maze.", "OK. It's up. The top isn't finished. Don't look at the top."], k: ["You made it. Nice view? I never came up here."] },
    2: { b: ['On the top again. I should really texture that.', 'Back up there. I see you.'] },
    3: { b: ['It lives up there now. Great.', 'Top of the maze. Its favourite place. Apparently.'] },
  },
  fell: {
    1: { b: ['…That was a long way down.{p} Rolling back.', "It fell. I'll call that a physics test."], k: ['Are you OK?{p} …Of course you are. I reset you.'] },
    2: { b: ['Fell again. Gravity works. Good to know.'] },
    3: { b: ["I'm adding that to the bug list. No, wait. It's doing it on purpose."] },
  },
  jump: {
    1: { b: ['Did it just jump?{p} I never gave it a jump.', 'Jump. Huh. Where did it learn that?'], k: ['You can jump? …I really should read my own code.'] },
    2: { b: ['More jumping.', 'Jumping. Bots love jumping, apparently.'] },
    3: { b: ['Every gap. Every single gap.', 'Prompt: walk.{p} Not jump. Walk.'] },
  },
  jumpgap: {
    1: { b: ['…Did it just jump off my wall?{p} And land?', 'That gap was the end of the level.{p} Was.'], k: ["Nice jump.{p} Don't tell anyone I said that."] },
    2: { b: ["It's jumping between walls now. I made a parkour game by accident."] },
    3: { b: ['Fine. The tops are a level now. Happy?'] },
  },
  maze: {
    1: { b: ["It's going into the maze. In daylight. Bold.", 'Out it goes. The maze is the other way— no, that is the maze.'], k: ['Be careful out there.'] },
    2: { b: ['Into the maze again. Mapping, I guess.'] },
    3: { b: ["It's out more than it's in. Is the base boring? Don't answer."] },
  },
  duty: {
    1: { b: ['Working with {person}. Good bot.', 'It picked up a job. Without being asked. Suspicious.'], s: ['You help {person} a lot. Why?'], k: ['{person} likes working with you.'] },
    2: { b: ['More work. Is it… happy? Bots are not happy.', 'Working again. Productive bot.'] },
    3: { b: ["It works harder than me. That's not hard, but still.", 'Third job today. Who is it trying to impress.'] },
  },
  talk: {
    1: { b: ['Talking to {person}. Dialogue test: running.', 'Say something normal to {person}, bot.'], k: ['Say hi to {person} for me.'] },
    2: { b: ['{person} again. Testing the same lines twice. Fine.'] },
    3: { b: ['It really likes {person}. That is not in the data.'] },
  },
  breakdoor: {
    1: { b: ["That was {person}'s door.{p} Was.", 'Prompt: open the door. Not: destroy the door.'], k: ["Hey. That's {person}'s house."] },
    2: { b: ['Another door. I make the doors stronger, it hits harder.'] },
    3: { b: ['It has a door problem.'] },
  },
  hithusk: {
    1: { b: ["It hit a Husk.{p} It doesn't know what those are. Right?", 'Combat. I did not prompt combat.'], s: ['…Did you know who that was?'] },
    2: { b: ['Hitting them again. They get faster, you know. I make them faster.'] },
    3: { b: ['Stop hitting my Husks.'] },
  },
  truck: {
    1: { b: ['It is driving the truck.{p} The truck is decoration.', 'Into the wall. With the truck. Physics test passed.'] },
    2: { b: ['Truck. Wall. Again.'] },
    3: { b: ["I'm taking the keys out. There are no keys. I'm adding keys."] },
  },
  stack: {
    1: { b: ["It's stacking things.{p} Why is it stacking things.", 'A pile. On one tile. I see what you are doing.'] },
    2: { b: ['The pile is bigger.'] },
    3: { b: ['If my game crashes, it is your fault.'] },
  },
  shortcut: {
    1: { b: ["It found a shortcut. I didn't put shortcuts in.", 'That is not a door. That is a gap I forgot.'] },
    2: { b: ['Same shortcut. It remembers routes. Interesting.'] },
    3: { b: ["Third time. I'm sealing that."] },
  },
  sunset: {
    1: { b: ["It stopped.{p} It's… watching the sunset?", '…Is it looking at the sky?'], k: ["Pretty, right? Took me a week."] },
    2: { b: ['Sunset again. It waits for it now.'] },
    3: { b: ["I'll leave the sunset in. Don't tell anyone."] },
  },
  walkback: {
    1: { b: ['It turned around. Forgot something?', 'Wrong way. No, it meant that. Did it?'] },
    2: { b: ['Back and forth. Thinking? Bots don\'t think.'] },
    3: { b: ['It keeps changing its mind. I do that.'] },
  },
  still: {
    1: { b: ['…Bot?{p} Hello?', "It stopped moving. Did it crash? Did I crash?"], k: ['Taking a break? Good.'] },
    2: { b: ['Standing still again. Waiting for a prompt?{p} Prompt: do something.'] },
    3: { b: ["Fine. I'll stand still too.{p2} …This is boring."] },
  },
  map: {
    1: { b: ['Checking the map. Smart bot.', 'Map open. The map is wrong, by the way. I moved things.'] },
    2: { b: ['Map again.'] },
    3: { b: ["It reads the map more than I do. I made the map."] },
  },
  journal: {
    1: { b: ['It writes things down?', 'Opening its journal. What does a bot write?'], k: ['What are you writing?'] },
    2: { b: ['Journal again.'] },
    3: { b: ["I want to read that journal. I can't. I didn't add that."] },
  },
  axe: {
    1: { b: ['It picked up an axe.{p} OK. Stay calm.', 'Axe. Prompt: put the axe down.'], k: ['Careful with that.'] },
    2: { b: ['Axe again. I see it.'] },
    3: { b: ['It really likes that axe.'] },
  },
  door: {
    1: { b: ['It made a door. In my wall. With a tool I hid.', 'That door was not there a second ago.'] },
    2: { b: ['Another door. I will remove it tonight.'] },
    3: { b: ['It keeps making doors. I keep removing them. We have a routine now.'] },
  },
  vault: {
    1: { b: ["It's in the vault.{p} How is it in the vault.", 'The vault. That was locked. Was it?'] },
    2: { b: ['Vault again. Shorter windows tonight, I promise.'] },
    3: { b: ['It lives in my vault now too.'] },
  },
  cutdown: {
    1: { b: ["…Don't go down there.", 'Wait. Not there. That folder is not for testing.'], s: ["You found _cut/. I'm sorry."] },
    2: { b: ['Down there again. Why.'] },
    3: { b: ["Stop visiting them. It doesn't help. …Does it?"] },
  },
  callright: {
    1: { b: ['It called a Husk by its name.{p} That name is not in its data.', '…How do you know that name?'] },
    2: { b: ['Another name. Right again.'] },
    3: { b: ['It remembers all of them. I forgot half.'] },
  },
  callwrong: {
    1: { b: ["Wrong name. Close, though. That's worse."] },
    2: { b: ['Wrong again.'] },
    3: { b: ['Stop guessing names.'] },
  },
  message: {
    1: { b: ['It left a message on the board.{p} For me?', "The bot wrote on my board. I'll read it later. …Now."] },
    2: { b: ['Another message.'] },
    3: { b: ["It's writing to me. Should I write back? Is that weird?"] },
  },
  offscript: {
    1: { b: ["I didn't ask for that.", 'That was not in the prompt.', 'Nobody prompted that.'], k: ['Do whatever you want. I mean it.'] },
    2: { b: ['Off script again.', 'Not the task. Never the task.'] },
    3: { b: ['I write a prompt, it does something else. Like real AI.', 'I could write anything in the TODO. It would still do this.'] },
  },
  lastTime: {
    1: { b: ['You did this last time too.', 'Again? Last time it did the same thing.', 'I remember this. It did this before the reset.'], k: ['Same as last time. You remember too, right?'] },
    2: { b: ['Last time too.'] },
    3: { b: ['Every time. Every run.'] },
  },
};

/** S19.2: each TODO as a prompt, the ignore ladder, and the replies. */
export interface PromptLines {
  ask: LivePools;
  again: LivePools;
  rephrase: LivePools;
  /** Only for TODOs with an easier version: "OK. Any of them." */
  lower?: LivePools;
  giveUp: LivePools;
  done: LivePools;
  /** Done after the ladder started. */
  late: LivePools;
  /** Knows: a request, said once, never followed up. */
  request: string;
}

const LADDER = {
  again: { b: ['Bot. The task.{p} The TODO. On the board.', 'Reminder: you have a task.'] },
  rephrase: { b: ['Let me rephrase.', 'OK. Simpler words.'] },
  giveUp: { b: ['Fine. Noted. Patch tomorrow.', 'Task ignored. Logging it. Retraining tonight.'], s: ["You heard me. You just didn't."] },
  done: { b: ['Task done. Good bot.', 'Done. …That was fast. Too fast?'], k: ['Thanks.'] },
  late: { b: ['Oh. Now it listens.', 'Done. Eventually.'] },
} as const satisfies Record<string, LivePools>;

export const PROMPTS: Readonly<Partial<Record<TodoId, PromptLines>>> = {
  'todo.1.a': {
    ...LADDER,
    ask: { b: ['Bot. Task one: talk to every character once.', 'Prompt: say hello to everyone. Dialogue test.'] },
    again: { b: ['Talk. To. Everyone. Once.'] },
    rephrase: { b: ['Let me rephrase. Walk up to a person. Press talk. Repeat.'] },
    lower: { b: ['OK. Just some of them. Anyone.'] },
    request: 'If you want, could you say hi to everyone? No pressure.',
  },
  'todo.1.b': {
    ...LADDER,
    ask: { b: ['Bot. Be in your room by six.', 'Prompt: go to your room before eighteen hundred.'] },
    rephrase: { b: ['Room. Yours. The one with the bed. Six.'] },
    request: 'Be home by six? I worry. I mean, the log worries.',
  },
  'todo.2.a': {
    ...LADDER,
    ask: { b: ['Task: open and close the north gate. Five times.', 'Prompt: test the north gate. Open, close. Five.'] },
    rephrase: { b: ['North. Gate. Lever. Up, down. Five times.'] },
    lower: { b: ['OK. Once. Open it once.'] },
    request: 'Could you check the north gate? It sticks.',
  },
  'todo.2.b': {
    ...LADDER,
    ask: { b: ['At the build, stand still in the middle of the base. Do not move.', 'Prompt: during the build, centre of the base. Still.'] },
    rephrase: { b: ['Middle. Of. Base. At nine. Freeze.'] },
    request: 'At nine, stand in the middle? I want to see the build from there.',
  },
  'todo.3.a': {
    ...LADDER,
    ask: { b: ['Tonight: leave the base, get seen by a Husk, run back.', 'Prompt: go out at night. Be seen. Come back.'] },
    rephrase: { b: ['Out. Husk. Sees you. Run home. That is the whole task.'] },
    lower: { b: ['OK. Just go outside. Look at the dark.'] },
    request: "Don't go out tonight. Or do. I'll be watching.",
  },
  'todo.4.a': {
    ...LADDER,
    ask: { b: ['Task: put five mementos back at their landmarks.', 'Prompt: return the lost things. Five.'] },
    rephrase: { b: ['Find a thing. Find where it goes. Put it there. Five times.'] },
    lower: { b: ['OK. One. Return one.'] },
    request: 'If you find their things, could you put them back?',
  },
  'todo.5.a': {
    ...LADDER,
    ask: { b: ['Task: walk to the outer vault door and back.', 'Prompt: vault door. Touch it. Come home.'] },
    rephrase: { b: ['Vault. Door. Back. A walk. You love walks.'] },
    request: "Walk to the vault door? Only if you feel like it.",
  },
  'todo.6.a': {
    ...LADDER,
    ask: { b: ['Task: cut one character from the roster.', 'Prompt: pick one person. Remove them. Testing the remove feature.'] },
    again: { b: ['The roster. One name. Cut.'] },
    rephrase: { b: ['Board. Roster. Pick a name. Any name. Cut.'] },
    giveUp: { b: ["Fine. I'll pick one myself.", "It won't cut anyone. Noted."], s: ["You won't do it. …I didn't want to either."] },
    request: "I'm supposed to make you cut someone. I'm not going to ask.",
  },
  'todo.7.a': {
    ...LADDER,
    ask: { b: ['After the build, walk into the sealed zone.', 'Prompt: last test. The sealed zone, after nine.'] },
    rephrase: { b: ['Build ends. Walk. Sealed zone. In.'] },
    request: "The last task. You don't have to.",
  },
  'todo.getup': {
    ...LADDER,
    ask: { b: ['Bot. Get up.', 'Prompt: get up.'] },
    again: { b: ['Up.'] },
    rephrase: { b: ['Stand. Up. Now.'] },
    request: 'Get up when you can.',
  },
  'todo.check': {
    ...LADDER,
    ask: { b: ['Task: stand at the board for a fault check.', 'Prompt: board. Stand there. Diagnostics.'] },
    rephrase: { b: ['Go to the board. Stand. I run a check. Easy.'] },
    request: 'Could you stand by the board? I want to check something. On you.',
  },
};

/** S19.3: the dev's own night, aloud. */
export const NIGHT_LIFE = {
  rest: { b: ['Finally.{p} Rest.', 'Build is running. Cold noodles. Again.', 'OK. Nine o\'clock. My time now.'], s: ["Finally. Rest.{p} …Mostly."], k: ['Finally. Rest. You too, OK?'] },
  notAsleep: { b: ['…Wait.{p} The bot hasn\'t slept.', 'Hang on. Why is the bot still walking around?'], k: ["You're still up?"] },
  stillUp: { b: ["Why is it still up? Bots don't need sleep.{p} …Do they?", 'One in the morning. The bot is awake. I am awake. Why are we awake.'], s: ['You never sleep either.'], k: ["Can't sleep? Me neither."] },
  /** Said the morning after the bot slept the night (a sleep jumps the night, so it is said on waking). */
  goodnight: { b: ['It went to bed last night. Like a person. Huh.', 'I said good night to the bot last night.{p} Out loud.'], k: ['Morning. Did you sleep OK?'] },
  dawnUp: { b: ['It stayed up all night. So did I. Neither of us is OK.'], k: ['Morning. We both look terrible.'] },
} as const satisfies Record<string, LivePools>;
export type NightLifeId = keyof typeof NIGHT_LIFE;

/** S19.4: what the dev says it is fixing as a build runs, by patch rule. */
export const FIX_LINES: Readonly<Record<string, LiveLine>> = {
  P1: { b: 'Fixing the walls. People should not be able to climb them.', k: 'Raising the walls. Sorry.' },
  P2: { b: 'Texturing the bit it climbed. It saw the grey. Embarrassing.' },
  P3: { b: 'Sealing that shortcut. It found it three times.' },
  P4: { b: 'Writing more lines for someone. The bot likes them.' },
  P5: { b: "Cutting someone nobody talked to.{p} …It's the rule.", k: "I'm cutting someone. I hate this part." },
  P6: { b: 'Husks, plus ten percent. It hit one.' },
  P7: { b: "Adding a TODO: get up. It slept all day." },
  P8: { b: 'Removing the door it made. Bad door.' },
  P9: { b: 'Shorter vault windows. It got in.' },
  P10: { b: 'Stronger doors. It broke one.' },
  P11: { b: 'Truck speed down. Into a wall again.' },
  P12: { b: 'Fifty items per tile, max. It crashed my game.' },
  P13: { b: 'Thicker chain on the lift.' },
  P14: { b: 'Removing the lift button. Again.' },
  P15: { b: 'A lid on the shaft. It climbed the shaft.' },
  P16: { b: 'New glass on the axe box.' },
  P17: { b: 'Roster change. Someone came back. How.' },
  P18: { b: 'Removing a name. Everywhere.{p} …Everywhere.' },
  P19: { b: 'Not fixing the sunset spot.{p} Leaving it.' },
  P20: { b: "Not fixing the pile. Watching it." },
  P21: { b: 'Retraining: the bot ignores prompts.', s: 'Retraining. Or maybe I just write worse prompts.' },
  // S20, the set pieces.
  P22: { b: 'Removing the second door. Choice was a mistake.', k: 'Taking a door away. I know. I know.' },
  P23: { b: 'Deleting the button. It was asking for it.' },
  P24: { b: 'Closing the corridor loop. It was never a loop.' },
  P25: { b: 'Deleting the unfinished wall. Nobody saw it.' },
  P26: { b: 'Moving my desk. Somewhere it can\'t jump to.', k: 'Moving my desk. I liked the company, a bit.' },
};

/** S19.5: the dev questioning itself. */
export const DOUBT: LivePools = {
  b: ["Did I write that behaviour?{p} …I don't remember writing that.", 'Is this a bug or a feature. Asking for me.', "I've been talking to a bot for an hour.", 'Note to self: stop narrating.'],
  o: ['Am I talking to a bot right now?', 'Why am I saying this out loud?', 'Maybe the bug is me.'],
  s: ['If it can hear me… no. It can\'t.', 'What if it is not a bot.{p} What would that make me.', 'I keep checking the log like it will answer.'],
  k: ["I talk to you more than to anyone. Is that sad?", "I don't know what you are. I'm not sure what I am either.", "Sorry I called you bot. …Bot."],
};
