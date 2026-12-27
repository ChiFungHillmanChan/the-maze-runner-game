// S19, the live lines (owner 2026-12-05: "make it like Stanley Parable … fun, interact like how people prompt AI or bot,
// and questioning itself"; rewritten the same day after "the sentence seems harsh, not meaningful, and no story about";
// design docs/superpowers/specs/2026-12-05-live-dev-narrator-design.md). Not from the beta script: written for the
// spoken dev, and reviewed by the owner in play. What the dev says *while* you act, where S2–S16 are what it says at
// fixed times.
//
// The style: the dev narrates the bot like a trailer voice-over (third person, past tense, polite, a little grand), and
// when the bot breaks the plan the dev cracks into their real voice: tired, honest, specific. The joke is the gap; the
// meaning is what the crack shows of the dev (a day job, the MTR, lunch alone at the desk reading the log, iced lemon
// tea less sweet, a game started in March, a demo due on night 7, a flat where nobody else talks). Funny before sad,
// never cruel to the player, the dev never gendered. Address follows the stage: b "the bot"/"it" (at most "bot" said
// to it like to a pet), o "it" with unease, s slipping toward "you", k "you", plainly. Tier 1 is the whole shape
// (story, crack, a small true thing); tier 2 shorter; tier 3 the running gag, one page.
//
// Five kinds:
//   LIVE        reactions to what the bot does, three tiers (the 1st time this pass, the 2nd, the 3rd and on);
//   PROMPTS     each TODO set like a quest, then the ignore ladder (again, rephrase, lower the bar, give up: the dev
//               bargaining, then resigned), and the replies when it is done (on time, or late); `request` is the
//               Knows stage's, which never nags;
//   NIGHT_LIFE  the dev's own night, said like a tired person and not to the bot (and noticing the bot is still up);
//   FIX_LINES   what the dev says it is fixing, one per patch rule, as a night build runs;
//   DOUBT       the dev questioning itself.
// A pool per Humanity stage (b Bot, o Odd bot, s Suspicion, k Knows); a stage left out takes the nearest lower one's
// (S1). Marks: {next} starts the next caption page (three pages at most, each two rows); {p} and {p2} are pauses;
// {person} is the only fill (the voice cuts there). Pure data.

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
  // On foot in the maze (S22, 2026-12-27; game/mazeWalk): no act of the log's, but what the walk comes to.
  'note', 'deadend', 'circle', 'landmark', 'hide', 'nose',
] as const;
export type LiveTrigger = (typeof LIVE_TRIGGERS)[number];

/** S19.1: the reactions, by trigger and tier. */
export const LIVE: Readonly<Record<LiveTrigger, Readonly<{ 1: LivePools; 2: LivePools; 3: LivePools }>>> = {
  climbStart: {
    1: {
      b: [
        "Ah. The bot has mistaken my wall for a very steep path.",
        "That wall took me all weekend.{p} At least one of us is getting over it.",
      ],
      o: ["It's climbing again. Always the same wall.{next}Bots pick at random. I wrote the random. This isn't random."],
      s: ["It's climbing again. It wants to see over.{p} …You want to see over.{next}I take the office stairs at lunch sometimes, just to see the harbour. Same thing."],
      k: ["Careful. Fall damage is still on my TODO list."],
    },
    2: {
      b: [
        'Once again the bot approached the wall, with a look of quiet purpose.{next}It doesn\'t have a look. I never gave it a face. It still has a look.',
        'The bot climbed, and the developer pretended this was the plan all along.',
      ],
      k: ["Up again? Go on. I'll hold the camera steady."],
    },
    3: {
      b: ['And the bot climbed. Again. As foretold.', "Climbing. I've stopped logging it. It's not a bug, it's a hobby."],
      s: ["What's up there that isn't down here?{p} Apart from the sky. Fair enough."],
    },
  },
  climbTop: {
    1: {
      b: [
        "Lovely view. See that grey bit?{p} That's where I ran out of Sunday.",
        "The top of the wall is now the floor.{p} I'll have to pay it twice.",
      ],
      k: ["You made it. What's it like up there?{next}I never went up. I built it all from above and never once stood on it."],
    },
    2: {
      b: [
        'The bot returned to the rooftops, as was now its custom. I should really texture that.',
        'On top again. It looks small from up here. Everything does, at this hour.',
      ],
    },
    3: {
      b: [
        'The bot lived on the roof now. The roof did not mind. The developer minded a bit.',
        "Top of the maze. Its favourite spot. I'll put a bench there. I won't put a bench there.",
      ],
    },
  },
  fell: {
    1: {
      b: [
        'And then the bot stepped boldly into the air, which had no floor in it.{next}…That was a long way down. Rolling it back.{next}Physics test. My manager would call that "a learning".',
        "The bot fell. It fell with great dignity, for a bot.{next}It's fine. Everything resets. That's the nice thing about games.",
      ],
      k: ["Are you OK?{p} …Sorry. Stupid question. I reset you.{next}I still wanted to ask."],
    },
    2: { b: ['The bot fell again, confirming that gravity was still in the build.'] },
    3: { b: ["Fell. Again. I'd log it, but I think it's doing it for fun."] },
  },
  jump: {
    1: {
      b: [
        "There goes the bot.{p} Briefly, a bird.",
      ],
      k: ['You can jump? Huh. Nobody tells me anything.{next}…That\'s not true. You\'re telling me now.'],
    },
    2: {
      b: [
        'More jumping. The bot had discovered joy, and would not keep quiet about it.',
        "Jumping. Bots love jumping, I'm learning.",
      ],
    },
    3: { b: ['The bot jumped again. The developer sipped a lemon tea and said nothing.'] },
  },
  jumpgap: {
    1: {
      b: [
        'Between the walls lay a gap, which was where the level ended.{next}…And it jumped it. It jumped the end of my level.{next}I put that gap there so I wouldn\'t have to build the rest. Thanks, bot.',
        'The bot leapt from one wall to the next, as if the gap were only a suggestion.{next}It was a suggestion. It was a strong suggestion.',
      ],
      k: ["Nice jump.{p} Don't tell anyone I said that. I'm meant to be fixing it."],
    },
    2: { b: ["It's running along the tops now. I've made a parkour game by accident. It's better than the one I meant."] },
    3: {
      b: [
        "Fine. The rooftops are a level now. I'll call it a feature and pretend it was my idea.",
        "Every gap. It jumps every single gap. I've stopped flinching.",
      ],
    },
  },
  maze: {
    1: {
      b: [
        "And the bot set off alone.{p} Well, with me.{p} For insurance purposes, alone.",
        "First rule of my maze. Keep one hand on the wall.{p} Second rule. The walls move.",
      ],
      o: ["It went out again. Nobody told it to.{next}Bots don't go for walks. Bots go where they're sent."],
      k: ['Be careful out there. I mean it.{next}The maze is mine and I still get lost.'],
    },
    2: { b: ["Into the maze again. Mapping, I suppose. Somebody should. I didn't."] },
    3: { b: ["It's out more than it's in. Is the base boring? Don't answer. It's boring."] },
  },
  duty: {
    1: {
      b: [
        "The bot helped {person}.{p} I put that job off for three builds. Took two people.",
        "Oh, good. {person} has company.{p} I used to leave the editor open for that.",
      ],
      s: ['It helps {person} a lot.{p} You help… it helps.{next}Nobody asked it to. I would like to know why.'],
      k: ['{person} likes working with you. You can tell from the log.{next}Well. I can tell. I read the log at lunch.'],
    },
    2: {
      b: [
        "More work. The bot seemed, if a bot could seem, almost happy.{next}It can't be. I didn't write happy. I'm checking.",
        "Working again. Someone in this game has a good work ethic, and it isn't the developer.",
      ],
    },
    3: {
      b: [
        'It works harder than I do. That is not a high bar, but still.',
        'Third job today. Who is it trying to impress? Not me. I never notice. I notice.',
      ],
    },
  },
  talk: {
    1: {
      b: [
        "One hello for {person}.{p} I spent longer writing the awkward pause.",
        "Hello, {person}.{p} I do hope I remembered to write a goodbye.",
      ],
      k: ["Say hi to {person} for me.{next}I made them. I've never actually said hi."],
    },
    2: { b: ["Back to {person}.{p} How do people end a conversation?"] },
    3: { b: ["I can count visits to {person}.{p} I can't tell which one made them friends."] },
  },
  breakdoor: {
    1: {
      b: [
        "The bot knocked politely on {person}'s door.{next}…That's not knocking. That's the door. That was the door.{next}I'll make it stronger tonight. And apparently I'll apologise to a door.",
        "And the bot entered {person}'s house, by a method not covered in the tutorial.{next}It's called a door. It opens. There's a whole key for it.",
      ],
      k: ["Hey. That's {person}'s house.{next}They live there. Well. They live in my code. It's still a house."],
    },
    2: { b: ["Another door. I make them stronger, it hits them harder. We're both learning."] },
    3: { b: ['It has a door problem. Now I have a door problem too.'] },
  },
  hithusk: {
    1: {
      b: [
        "The bot met a Husk in the corridor, and greeted it with violence.{next}…It hit a Husk. It doesn't know what those are.{p} Right?{next}They're just enemies. That's all they are. That's all I let them be.",
        "And so the bot fought the creature, as heroes in trailers do.{next}I didn't write combat. I wrote one punch, for testing. It's found the one punch.",
      ],
      s: ["…Did you know who that was?{next}No. Course not. It can't.{p} …You can't."],
    },
    2: { b: ["Hitting them again. They get faster when it does that. I make them faster. I don't love that part."] },
    3: { b: ["Leave the Husks alone, bot. They've had a long day too."] },
  },
  truck: {
    1: {
      b: [
        'The bot climbed into the truck, which was decoration, and drove it.{next}…The truck has no brakes. The truck was never meant to move.{next}And there\'s the wall. Physics test passed, I suppose.',
        'And the bot drove off into the sunset, or at least towards a wall.{next}That truck is a prop. It cost me four dollars and a Saturday.',
      ],
    },
    2: { b: ["Truck. Wall. Again. It's the most reliable thing in my week."] },
    3: { b: ["I'm taking the keys away. There are no keys. I'll add keys, just to take them away."] },
  },
  stack: {
    1: {
      b: [
        "Slowly, carefully, the bot began to build something of its own.{next}…It's a pile. It's stacking things on one tile.{next}I know where this goes. Please don't. My laptop is from 2019.",
        "And the bot gathered things, one by one, and put them in a heap.{next}It's made my desk. Cups, wrappers, one fork. That's my desk.",
      ],
    },
    2: { b: ['The pile is bigger. The developer watched it grow and did nothing, as with the laundry.'] },
    3: { b: ["If the game crashes, it's the pile's fault. I'm saying it out loud so I believe it."] },
  },
  shortcut: {
    1: {
      b: [
        "The bot, seeking the proper path, found instead a gap the developer had forgotten.{next}…That's not a door. That's a hole. That's my hole. I left it there in April.",
        'And lo, the bot found a shortcut, which nobody had put there.{next}Except me. By accident. At one in the morning, I imagine.',
      ],
    },
    2: { b: ["Same shortcut. It remembers routes. That's actually quite good. I can't remember my own password."] },
    3: { b: ["Third time through that gap. I'm sealing it tonight. Sorry, bot. It's the rule."] },
  },
  sunset: {
    1: {
      b: [
        'As the sun went down, the bot stopped, and did a thing no bot does.{next}…It\'s watching the sunset.{p2} It\'s just standing there, watching.{next}That took me a whole week. Nobody\'s looked at it. Not even me.',
        "The bot paused at the end of the day, perhaps to check its memory.{next}…No. It's looking at the sky. I don't think it's checking anything.",
      ],
      o: ["It stopped at sunset again. Same spot. It waits for it.{next}I don't know what to do with that. So I'm watching too."],
      k: ["Pretty, isn't it? Took me a week.{next}I see one from the office window sometimes. Yours is better."],
    },
    2: { b: ['Sunset again. The bot waited for it now, like a bus.'] },
    3: { b: ["I'm leaving the sunset in. Don't tell anyone. It's the only thing it stops for."] },
  },
  walkback: {
    1: {
      b: [
        'The bot turned, with great resolve, and walked back the way it came.{next}Forgot something? I do that. Keys, phone, lemon tea, the reason I came in.',
        "Wrong way.{p} Sorry. I was reading my own map upside down.",
      ],
    },
    2: { b: ["Back and forth. Thinking, perhaps. Bots don't think. I keep saying that."] },
    3: { b: ['It keeps changing its mind. I do that. I did it with this whole game. Twice.'] },
  },
  still: {
    1: {
      b: [
        "The bot paused for dramatic effect.{p2} Oh, good. A speaking part for me.",
        "I can wait.{p2} That's a lie. I just checked if the clock was broken.",
      ],
      o: ["It stopped. It's just standing there, like it's thinking.{next}I never gave it anything to think with."],
      k: ["Taking a break? Good. Take a long one.{next}I'll still be here."],
    },
    2: { b: ["Standing still again. Waiting for a task, maybe. Waiting for me. Sorry. I'm slow tonight."] },
    3: { b: ["Fine. I'll stand still too.{p2} …This is how I spend lunch, actually."] },
  },
  map: {
    1: {
      b: [
        "Like any good explorer, the bot consulted its map.{next}The map's wrong, by the way. I moved half the maze on Tuesday and didn't tell the map.",
        'The bot checked the map. A sensible bot, with a sensible plan.{next}One of us should have one.',
      ],
    },
    2: { b: ["Map again. It reads that more carefully than I read emails marked \"please action\"."] },
    3: { b: ['It reads the map more than I do. I made the map. I still get lost.'] },
  },
  journal: {
    1: {
      b: [
        "A journal? Mine's mostly TODOs.{p} First one says ‘Buy a journal’.",
        "The bot opened its journal, and the developer leaned in to read it.{next}I can't. I never added a way to read it. That felt polite at the time.",
      ],
      o: ["It's writing again. I never gave it anything to write about.{next}So what's it writing?"],
      k: ["What are you writing?{next}You don't have to tell me. I just like that someone's keeping track."],
    },
    2: { b: ['Journal again. It has a lot to say. More than I do, most days.'] },
    3: { b: ["I want to read that journal. I can't. I didn't add that. I'm glad I didn't."] },
  },
  axe: {
    1: {
      b: [
        'In a glass box by the wall hung an axe, for emergencies, and the bot decided this was one.{next}…OK. It has an axe. Stay calm.{next}It\'s a fire axe. In a maze. Why did I put a fire axe in a maze.',
        'And the bot picked up the axe, carefully, the way one holds a thing one means to use.{next}Put it down. Please. Bot. Down.',
      ],
      k: ["Careful with that. I'd rather nobody got hurt.{next}Mostly you."],
    },
    2: { b: ['Axe again. I can see it. It knows I can see it.'] },
    3: { b: ["It really likes that axe. Everyone has a comfort object. Mine's a cup of lemon tea."] },
  },
  door: {
    1: {
      b: [
        "Finding no door where it wanted one, the bot simply made a door.{next}…With a tool I hid. In my wall. My nice wall.{next}I'll take it out tonight. It'll make another. I can already tell.",
        "And where there had been a wall, there was now, quite suddenly, a door.{next}That wasn't there a second ago. I don't remember much, but I'd remember that.",
      ],
    },
    2: { b: ["Another door. I'll remove it tonight. It'll be back tomorrow. Like my inbox."] },
    3: { b: ["It makes doors. I remove them. We have a routine now. It's the only routine I have."] },
  },
  vault: {
    1: {
      b: [
        "The vault was locked, and the bot, being a good bot, respected locks.{next}…It's in the vault. How is it in the vault.{next}I'm going to check that lock. I'm going to check it very hard.",
        "And the bot slipped into the vault, through a window the developer had left open.{next}Was it open? It was open. I leave everything open. Ask my landlord.",
      ],
    },
    2: { b: ['Vault again. Shorter windows tonight, I promise. I promise a lot of things at this hour.'] },
    3: { b: ['It lives in my vault now too. I should start charging rent.'] },
  },
  cutdown: {
    1: {
      b: [
        "Those are the people I cut.{p2} Who tucked them in?",
        "I took their names off the roster.{p} I still count the beds.",
      ],
      s: ["It found _cut/. You found it.{p} I'm sorry.{next}I should have deleted it. I couldn't. They were finished. I just didn't use them."],
    },
    2: { b: ["Down there again. Why. There's nothing down there but things I didn't finish."] },
    3: { b: ["Stop visiting them, bot. It doesn't help.{p} …Does it?"] },
  },
  callright: {
    1: {
      b: [
        "The bot looked at the Husk, and said a name.{next}…That name isn't in its data. I took it out. I took all of them out.{next}How does it know that name?",
        "And the bot called the creature by its name, as if it had always known.{next}…They had names first. Before I made them Husks. I'd forgotten that.",
      ],
    },
    2: { b: ["Another name. Right again. I'm writing them down as it says them. I'd lost a few."] },
    3: { b: ['It remembers all of them. I forgot half. I made them.'] },
  },
  callwrong: {
    1: { b: ['The bot called the Husk by a name. It was the wrong name.{next}Close, though. That\'s worse, somehow.'] },
    2: { b: ['Wrong again. Nice try, bot.'] },
    3: { b: ["Stop guessing names. Some of them I can't remember either."] },
  },
  message: {
    1: {
      b: [
        "The bot left a message on the board, as test bots so rarely do.{next}…For me? It wrote something. For me.{next}I'll read it later.{p} …I'm reading it now.",
        "And the bot wrote on the board, in letters it should not have.{next}Nobody writes to me. I get emails. Emails don't count.",
      ],
    },
    2: { b: ["Another message. I've started checking the board before my email."] },
    3: { b: ["It's writing to me. Should I write back? Is that weird? It's weird. I'm going to."] },
  },
  offscript: {
    1: {
      b: [
        "I gave it a TODO.{p} It's taken that as a suggestion.",
        'The bot followed the plan, step by step, as written.{next}That\'s what my design document says. The document is lying.',
        "Nobody prompted that. I'd remember prompting that. I'd be proud of it.",
      ],
      k: ["Do whatever you want. I mean it.{next}You're not here to pass my tests. I don't know what you're here for. That's fine."],
    },
    2: { b: ['Off script again. Somewhere, a design document weeps.', "Not the task. Never the task. It's like a meeting."] },
    3: {
      b: [
        "I write a TODO. It does something else. It's basically my day job.",
        'I could write anything on that board. It would still do this. I respect that.',
      ],
    },
  },
  lastTime: {
    1: {
      b: [
        "Once upon a time, before the reset, the bot did this exact thing.{next}…It did. I remember. It did this last time.{next}It's not supposed to remember. I wiped it. I wipe everything.",
        "And the bot, who had never been here before, went straight to the same spot.{next}Same as last time. That's not random. Random doesn't do that.",
        "Again? It did the same thing last run.{p} I've got the log. I read it at lunch.",
      ],
      k: ["Same as last time. You remember too, don't you?{next}Good. I'd hate to be the only one."],
    },
    2: { b: ["Last time too. Exactly the same. I'm keeping a list."] },
    3: { b: ["Every time. Every run. Like it's leaving a trail for someone."] },
  },
  note: {
    1: {
      b: ["Oh. Those are my comments.{p} They were for me. Nobody was meant to read those."],
      k: ["You're reading my comments.{p} Go on, then. It's nice to have them read."],
    },
    2: { b: ["It's reading my comments again.{p} My own colleagues have never done that."] },
    3: { b: ["If the bot finds one that says “fix this”, it's welcome to."] },
  },
  deadend: {
    1: {
      b: [
        "And here the path ended, as paths do when nobody finishes them.{p} Sorry. It's on the list.",
        "A dead end.{p} I drew that one on a train. The train stopped, so I stopped.",
      ],
      k: ["Dead end. Take your time.{p} Nobody's marking this."],
    },
    2: { b: ["Another dead end.{p} There are over a thousand. I was going through something."] },
    3: {
      b: [
        "You can just turn round, bot. That's all I ever do.",
        "That one's on purpose.{p} They're all on purpose. That's what I tell people.",
      ],
    },
  },
  circle: {
    1: { b: ["The bot passed the same corner again.{p} The corner pretended not to notice."] },
    2: { b: ["Round again. I do this with the fridge.{p} There's nothing new in there either."] },
    3: { b: ["I could tell it the way.{p} I'd be guessing. I'm nearly always guessing."] },
  },
  landmark: {
    1: { b: ["Oh, it found one.{p} I put that there so I'd know where I was. It never worked."] },
    2: { b: ["That one took me a week.{p} You can see all of it in four seconds. That's the job."] },
    3: { b: ["The bot had a look at it.{p} That's all I wanted, honestly. Somebody to look."] },
  },
  hide: {
    1: {
      b: ["The bot hid.{p} Nothing was looking for it.{next}I do that at parties."],
      k: ["You don't have to hide from me.{p} …Though I do see the appeal."],
    },
    2: { b: ["Hiding again. From what?{p} …Is it me?"] },
    3: { b: ["It's in the leaves again. I'll count to ten.{p} I have a meeting in nine."] },
  },
  nose: {
    1: { b: ["The bot examined the wall at very close range.{p} The wall had nothing to add."] },
    2: { b: ["Still the wall.{p} If it's looking for the join, so was I. All of March."] },
    3: { b: ["I've stared at that wall longer than anyone.{p} It always wins."] },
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
  again: {
    b: [
      'The bot, having read its task, now remembered it.{p} …Any moment now.',
      "Bot. The task. It's on the board. The board with the TODO on it.",
    ],
  },
  rephrase: {
    b: [
      "Let me put that another way. A nicer way. I'm good at nicer ways. I do it in emails.",
      "OK. Simpler words. I can do simpler. I'm tired too.",
    ],
  },
  giveUp: {
    b: [
      "And the bot did not do the task. It's fine. I'm logging it.{next}It gets retrained tonight. That's how it works. I don't love it either.",
      'Task ignored. Noted. Patch tonight.{p} …I really thought it would do that one.',
    ],
    s: ["You heard me. I know you did.{next}It's logged. It gets patched tonight. I'm sorry. The build doesn't ask what I think."],
  },
  done: {
    b: [
      'And the bot completed its task, and the developer was quietly pleased. Good bot.',
      'Done. That was fast.{p} Too fast? No. Just good. Good bot.',
    ],
    k: ['Thanks. Really. That helped.'],
  },
  late: {
    b: [
      'And at last, the bot did as it was asked. Eventually. In its own time.',
      "Oh. Now it listens. Fine. I'll take it. I'm not proud.",
    ],
  },
} as const satisfies Record<string, LivePools>;

export const PROMPTS: Readonly<Partial<Record<TodoId, PromptLines>>> = {
  'todo.1.a': {
    ...LADDER,
    ask: {
      b: [
        "Three hellos, bot. Rook, Kit and Dace.{p} If it gets awkward, blame me. I wrote both sides.",
      ],
    },
    rephrase: { b: ['Let me put it nicely. Walk up to a person. Press talk. Then the next person.'] },
    lower: { b: ["One hello can keep a name on the roster."] },
    done: { b: ["Three hellos.{p} That's more than I managed today."] },
    request: "If you want, could you say hi to Rook, Kit and Dace? No pressure.{next}They've been waiting a while. So have I, a bit.",
  },
  'todo.1.b': {
    ...LADDER,
    ask: {
      b: [
        'And the bot was given one more task, which was to be in its room by six.{next}Six o\'clock. It\'s a curfew test. Also, I worry.',
        'Before the light went, the bot was to go home. Its room. By six.',
      ],
    },
    rephrase: { b: ["Its room. The one with the bed in it. By six.{next}I have a bed too. I'm rarely in it."] },
    request: "Be home by six, if you can? I worry. I'm allowed to worry.",
  },
  'todo.2.a': {
    ...LADDER,
    ask: {
      b: [
        'Today, the bot was to visit the north gate, and open and close it, five times.{next}It sticks. I want to know if it sticks for someone else, or just for me.',
        "Task: the north gate. Open, close. Five times. It's for science. Mostly for me.",
      ],
    },
    rephrase: { b: ['North gate. The wheel. Open, shut. Five times. Like a lift button nobody trusts.'] },
    lower: { b: ["OK. Once. Open it once. I'll take once. Once is a start."] },
    request: "Could you check the north gate? It sticks. I've been meaning to fix it since May.",
  },
  'todo.2.b': {
    ...LADDER,
    ask: {
      b: [
        "The bot would stand in the middle tonight.{p} It's the one spot I've never had to move.",
      ],
    },
    rephrase: { b: ["Centre of the base. Nine. Eight seconds."] },
    request: 'Could you stand still in the centre of the base at nine? Just eight seconds.',
  },
  'todo.3.a': {
    ...LADDER,
    ask: {
      b: [
        "Tonight, the bot would go beyond the base, be seen by a Husk, and run home.{next}It's a chase test. It's meant to be scary. A bit scary.",
        "Tonight's task. Out. Get seen. Come home. It's a short story, really.",
      ],
    },
    rephrase: { b: ['Out the gate. A Husk sees it. It runs home. That is the whole task. Three steps.'] },
    lower: { b: ["OK. Just go outside. Look at the dark. Then come back. That's enough."] },
    // Its own word for the win, late or not: the ladder's two were spent by then, and the dev was silent (blind play, 2026-12-27).
    done: { b: [
      "The bot ran home, and the developer remembered to breathe.{next}It's a chase test. I wrote it. I know how it ends.{p} Still.",
    ] },
    late: { b: [
      "The bot ran home, and the developer remembered to breathe.{next}It's a chase test. I wrote it. I know how it ends.{p} Still.",
    ] },
    request: "Don't go out tonight.{p} Or do. I'll be watching. I'll keep the lights on.",
  },
  'todo.4.a': {
    ...LADDER,
    ask: {
      b: [
        'And the bot was asked to gather five lost things, and put each back where it belonged.{next}They\'re mementos. People leave them. I think I meant something by that.',
        "Today, five lost things, back to their landmarks. A tidy-up. I'm bad at those.",
      ],
    },
    rephrase: { b: ['Find a thing. Find where it goes. Put it there. Five times. Like laundry, but kinder.'] },
    lower: { b: ['OK. One. Return one. One lost thing, home. That would be nice.'] },
    request: "If you find their things, could you put them back?{next}They'd want them back. I would.",
  },
  'todo.5.a': {
    ...LADDER,
    ask: {
      b: [
        'Today the bot was to walk to the outer vault door, touch it, and come back.{next}A walking test. It loves walking. This should be the easy one.',
        'Task: a walk. Out to the vault door, and home again. Nice day for it.',
      ],
    },
    rephrase: { b: ["Vault door. Touch it. Come back. It's a walk. It loves walks. I've seen the log."] },
    request: "Walk to the vault door? Only if you feel like it. It's a nice walk.",
  },
  'todo.6.a': {
    ...LADDER,
    ask: {
      b: [
        "One name off the roster. Easier when they were numbers.",
        "Task six. The roster is too long for the demo, and the bot is to choose who goes.{next}I couldn't choose. So I made it a task. I'm not proud of that.",
      ],
    },
    done: { b: ["I thought if the bot picked, it wouldn't be me doing it.{p2} It was."] },
    late: { b: ["I kept asking until someone disappeared."] },
    again: { b: ["The roster. One name. Cut.{p} …Please. I can't do it either."] },
    rephrase: { b: ["The board. The roster. Pick a name. Any name. I won't watch."] },
    giveUp: {
      b: [
        "It won't cut anyone. Fine. Noted.{next}I'll pick one myself, tonight. That's my job, apparently.",
        "Task ignored. Logged. I'll do the cut in tonight's build.{p} I'll do it quickly.",
      ],
      s: ["You won't do it.{p} …I didn't want to either.{next}It's logged. I'll do it tonight. I'm sorry."],
    },
    request: "I'm supposed to make you cut someone. I'm not going to ask.{next}I'll find another way. I always do, eventually.",
  },
  'todo.7.a': {
    ...LADDER,
    ask: {
      b: [
        "At nine tonight the last wall goes up.{p} Be at the sealed door. I'd like somebody to be there.",
      ],
    },
    rephrase: { b: ["The build ends. The bot walks. The sealed zone. In. Then we're done.{p} Then we're done."] },
    request: "The last task. You don't have to.{next}I'd understand. I'd honestly understand.",
  },
  'todo.getup': {
    ...LADDER,
    ask: {
      b: [
        'And the bot, rested at last, rose to greet the day.{p} …Any minute now. Bot. Get up.',
        "Task: get up. I had to, every morning. It's only fair.",
      ],
    },
    again: { b: ['Up. Please. Up.'] },
    rephrase: { b: ['Stand. Up. I know. I know. I get up at seven for a job I don\'t even like.'] },
    request: 'Get up when you can. No rush. Some days are like that.',
  },
  'todo.check': {
    ...LADDER,
    ask: {
      b: [
        "The bot was asked to stand by the board, so the developer could run a small check.{next}Nothing serious. A fault check. It's routine.",
        "Task: stand at the board. Diagnostics. It won't hurt. I don't think it hurts.",
      ],
    },
    rephrase: { b: ['Go to the board. Stand there. I run a check. Easy. Like a health check at work.'] },
    request: "Could you stand by the board? I want to check something.{p} On you.{next}Not because something's wrong. Because I'm not sure what you are.",
  },
};

/** S19.3: the dev's own night, aloud. */
export const NIGHT_LIFE = {
  rest: {
    b: [
      "And so, at nine o'clock, the developer rested.{p} Finally.{next}Build's running. Cold noodles. The lemon tea from lunch, gone warm.",
      'Nine o\'clock. My time now. The build runs, I eat, and nobody sends me an email.',
      "Finally. The build's going. I'm just going to sit here and not be useful for a bit.",
    ],
    s: ['Finally. Rest.{p} …Mostly. I keep looking at the log.'],
    k: ["Finally. Rest. You too, OK?{next}Don't make me the only one who rests."],
  },
  notAsleep: {
    b: [
      "…Wait.{p} The bot hasn't gone to bed.",
      "Hang on. Why is the bot still walking about? It's past bedtime. Even mine.",
    ],
    k: ["You're still up?{p} Me too."],
  },
  stillUp: {
    b: [
      "One in the morning. The bot is awake. I am awake.{next}Bots don't need sleep. I do. I'm choosing not to, which is worse.",
      "Why is it still up? Bots don't need sleep.{p} …Do they?",
    ],
    s: ['It never sleeps either.{p} You never sleep either.'],
    k: ["Can't sleep? Me neither.{next}Work's in seven hours. Let's not think about that."],
  },
  /**
   * Said the morning after the bot slept the night (a sleep jumps the night, so it is said on waking). In this order, as
   * every night's lines are: the second knows of the first (blind play, 2026-12-27: the same joke on two mornings).
   */
  goodnight: {
    b: [
      'It went to bed last night. Like a person.{next}And I said goodnight to it. Out loud. In my flat. Alone. Normal.',
      "The bot went to bed again, and the developer said goodnight again.{next}Once was a slip. Twice is a habit. I've got a habit.",
    ],
    k: ['Morning. Did you sleep OK?{next}I did, for once. I think because you did.'],
  },
  dawnUp: {
    b: ["It stayed up all night. So did I.{next}Neither of us is OK. One of us has a meeting at ten."],
    k: ["Morning. We both look terrible.{next}I'll get a lemon tea on the way in. I'd get you one if I could."],
  },
} as const satisfies Record<string, LivePools>;
export type NightLifeId = keyof typeof NIGHT_LIFE;

/** S19.4: what the dev says it is fixing as a build runs, by patch rule. */
export const FIX_LINES: Readonly<Record<string, LiveLine>> = {
  P1: { b: 'Raising the walls. People keep climbing them. Well. The bot keeps climbing them.', k: "Raising the walls again. Sorry. It's not personal. It's the rules I wrote." },
  P2: { b: "Texturing the bit it climbed. It saw the grey. It's like a guest opening the fridge." },
  P3: { b: "Sealing that shortcut. Three times through it. Three strikes. I'm a fair person." },
  P4: { b: 'Writing more lines for someone. The bot keeps talking to them. They deserve better lines.' },
  P5: { b: "Cutting someone nobody talked to.{p} It's the rule. I wrote the rule. That's the worst part.", k: "I'm cutting someone tonight. I hate this part. I always hate this part." },
  P6: { b: "Husks, ten percent faster. It hit one. That's the rule. I don't make the rules. I do, actually." },
  P7: { b: "New TODO: get up.{p} That one's on my list too." },
  P8: { b: "Removing the door it made. It wasn't a bad door. It just wasn't my door." },
  P9: { b: "Shorter vault windows. It got in. I'd be impressed if I weren't the one fixing it." },
  P10: { b: "Stronger doors. It broke one. The owner isn't happy. I don't blame them." },
  P11: { b: 'Truck speed down. Into a wall again. That truck has had a harder week than me.' },
  P12: { b: 'Fifty items per tile, maximum. It crashed my game. My laptop needed a lie down.' },
  P13: { b: "Thicker chain on the lift. It cut the old one. This one's thicker. I'm sure that'll help." },
  P14: { b: "Removing the lift button. Again. I'll remove it every night if I have to." },
  P15: { b: "A lid on the shaft. It climbed the shaft. There's a lid now. Lids are underrated." },
  P16: { b: "New glass on the axe box. I'm sure it'll last. I'm not sure at all." },
  P17: { b: "Roster change. Someone came back.{p} How? I'm not complaining. I just want to know how." },
  P18: { b: 'Removing a name. Everywhere.{p} …Everywhere. Even from my notes.' },
  P19: { b: 'Not fixing the sunset spot. Leaving it. Some things should be left alone.' },
  P20: { b: "Not fixing the pile. I'm watching it. I want to see how high it goes." },
  P21: { b: "Retraining. Apparently my TODOs are optional.", s: "Maybe I just write bad TODOs." },
  // S20, the set pieces.
  P22: { b: 'Removing the second door. Choice was a mistake. One door is plenty.', k: "Taking a door away. I know. I know. I'm sorry." },
  P23: { b: "Deleting the button. It was asking to be pressed. That's on me, really." },
  P24: { b: 'Closing the corridor loop. It was never meant to be a loop. Neither was my week.' },
  P25: { b: 'Deleting the unfinished wall. Nobody saw it.{p} Nobody saw it, right?' },
  P26: { b: "Moving my desk. Somewhere it can't jump to. I'll miss the view.", k: 'Moving my desk. I liked the company, a bit.{p} More than a bit.' },
};

/** S19.5: the dev questioning itself. */
export const DOUBT: LivePools = {
  b: [
    "Did I write that behaviour?{p} …I don't remember writing that.{next}I don't remember a lot of March. It was a busy March.",
    "Is that a bug or a feature? I honestly can't tell anymore. That's not great, for a developer.",
    "I've been narrating a bot for an hour.{next}Out loud. To an empty flat. It's fine. It's a process.",
    'Note to self: stop narrating.{p} …Note to self: stop leaving notes to self.',
  ],
  o: [
    'Am I talking to a bot right now?{next}I know I am. I just wanted to hear how it sounded.',
    "Why am I saying this out loud?{p} It can't hear me. I checked. I think I checked.",
    "Maybe the bug isn't in the bot.{next}Maybe it's in me. Which is a lot harder to patch.",
  ],
  s: [
    "If it can hear me…{p} no. It can't.{p2} …Can it?",
    "What if it isn't a bot?{next}Then I've been talking to someone for a week. And they've been listening.",
    "I keep checking the log like it'll answer.{next}It never does. It just keeps walking.",
  ],
  k: [
    "I talk to you more than to anyone.{p} Is that sad?{next}Don't answer that. It's a bit sad. It's also nice.",
    "I don't know what you are.{next}I'm not sure what I am either, most days. Office person. Game person. Tired person.",
    'Sorry I called you bot.{p} …Bot. Sorry. Habit.',
  ],
};

/** One-off replies. IDs name the actual branch so a reload or the journal never has to infer the answer again. */
export const REPLIES = {
  'live.jump.listen': "Bot, jump twice if you can hear me.{p} Oh, I feel ridiculous.",
  'signal.none': "Good. It can't hear me.{p2} …Hello?",
  'signal.once': "One jump.{p} Brilliant. I've invented “maybe”.",
  'signal.twice': "Hello.{p2} Sorry. I only rehearsed the bit where you didn't answer.",
  'signal.many': "Two was hello. I haven't done the alphabet yet.",
  'nightlife.notAsleep.window': "Someone just knocked twice on my window.{p2} I'm on the eighteenth floor.",
  'nightlife.stillUp.answer': "I left the curtains shut.{p} I knocked back.",
  'nightlife.goodnight.wall': "Mum used to knock twice through the wall at bedtime.{p} It meant “still here”.",
  'live.sunset.here': "Still here.{p2} Mind if I watch with you?",
  'live.maze.button': "There's a button somewhere near here.{p} I'm not saying that to be helpful.",
  'live.maze.rollCall': "Off to say hello to everyone, starting with the walls.{p} Very sociable walls.",
  'live.walkback.rollCall': "Changed its mind.{p} Was it something the wall said?",
  'live.talk.return': "Back to {person}.{p} I asked for one hello. That one's yours.",
  'live.callright.name': "{person}.{p} I haven't said that name since I put the teeth in.",
  'live.callwrong.name': "Wrong name. They get faster when you do that.",
  'live.cutdown.wall': "Please don't knock twice down here.{p2} There are too many beds.",
  'live.kit.chalk': "That one isn't mine.{p} I never gave her any chalk.",
  'live.fell.worry': "It's just a reset.{p} Why are my hands shaking?",
  'prompt.refuse.6a.0': "I put “Don't” there to test the button.{p2} Thank God it works.",
} as const;
export type ReplyId = keyof typeof REPLIES;
