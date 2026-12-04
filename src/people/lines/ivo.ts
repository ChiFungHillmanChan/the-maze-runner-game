import { CONFIG } from '../../config';
import { metLate, type Cond, type Effect, type Reply, type Script } from '../talk';

// Ivo, a wayfinder (spec §6.2): warm and reckless, the wayfinder the newcomer can save (§7, beat 8). His day lines are
// jokes, one about the cookhouse. His story starts with the names he gives every stretch of the maze he runs (ruling
// P2-R33: no keepsake, nothing he hands you to keep). Phase 4 writes the rest: three more steps, the choice he puts to
// you when you find him (spec §7, beat 8: a fallen stone and an old cache, never ivy), how he talks on the way home, his
// thanks and the schedule secret he gives you for it. How the rescue ended is read from the story's flags: `rescue.home`
// is a rescue that got him in, and `rescue.alone` one that left him two dawns in the cache until he came back on his own
// (P4-X19). Left or lost, he is never dead (spec 7.1): he comes home hurt, and lies at Juno's for the day after his night out.
//
// A player who never spoke to him before the rescue meets him under the stone, with the choice put the same way; one who
// meets him late hears that he is hard to catch. The walk (checkScript) allows nine free flags, a chain counting as
// one: the ninth is the once-mark on the secret (`ivo.secret`), and the greeting's once-only mark is the chain's step 0
// (`story.ivo.0`). His act lines lead his talk by day and have an evening each at the fire, and each later step of the
// story is offered by a talk of its own.

const met: Effect[] = [{ flag: 'met.ivo' }, { trust: 'intro' }];
const step = (n: number): Effect[] => [{ flag: `story.ivo.${n}` }, { trust: 'storyStep' }];
const step1 = step(1);
const [step2, step3, step4] = [step(2), step(3), step(4)];
/** The greeting by name, said once: the story chain's step 0. */
const greeted: Effect[] = [{ flag: 'story.ivo.0' }];
const meal: Reply = { text: 'I brought you a bowl from the cookhouse.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] };
const introReplies: Reply[] = [
  { text: "What's it like out there?", next: 'outThere', effects: met },
  { text: 'Do you always talk this much?', next: 'talker', effects: met },
  { text: 'Good to meet you, Ivo.', next: 'end', effects: met },
];
const story: Reply = { text: 'Do you really talk to the walls out there?', when: { notFlag: 'story.ivo.1' }, next: 'names' };
/** What offers step `n`: step n-1 told, him warm enough to tell more, and you a wayfinder (both steps speak of running). */
const asks = (n: number): Cond => ({ flag: `story.ivo.${n - 1}`, notFlag: `story.ivo.${n}`, trust: [2, 3], act: [2, 3, 4] });
/** Step 4 waits on the rescue: past the day or two he spends thanking you, and told by how it ended. */
const afterRescue = (flag: string): Cond => ({ allFlags: ['story.ivo.3', flag], notFlag: 'story.ivo.4', trust: [2, 3] });

export const IVO: Script = {
  npc: 'ivo',
  openers: [
    // Found before you ever spoke to him: the first talk is under the stone, and it puts the rescue's choice. It holds only
    // while he is pinned: every way home goes through `ivo.help`, and left or lost, the rescue is over (`rescue`).
    { when: { flag: 'rescue.found', notFlag: 'met.ivo', noFlags: ['ivo.help'], rescue: ['none'] }, node: 'underStone' },
    { when: metLate('ivo'), node: 'lateIntro' },
    { when: { notFlag: 'met.ivo' }, node: 'intro' },
    // The rescue: you find him, you choose, you get him home (flags from story/beats/rescue). He has said nothing yet
    // while only `rescue.found` is set; a choice to leave still lets you change your mind. All of it only while the
    // rescue is under way: left or lost, it is over, and he is home hurt.
    { when: { allFlags: ['rescue.found', 'ivo.leave'], notFlag: 'ivo.help', rescue: ['none'] }, node: 'stillPinned' },
    { when: { flag: 'rescue.found', notFlag: 'ivo.help', rescue: ['none'] }, node: 'pinned' },
    { when: { flag: 'ivo.help', notFlag: 'rescue.home', rescue: ['none'] }, node: 'onTheWay' },
    // Left or lost: he comes home hurt (spec 7.1), and the day after his night out he lies at Juno's, where the story
    // stands him (beats/maptube). He says so only where he lies: from the next day he is on his feet, and says no such thing.
    { when: { rescue: ['lost', 'left'], at: ['healer'] }, node: 'laidUp' },
    { when: { flag: 'rescue.alone', within: { flag: 'rescue.home', days: 1 } }, node: 'cameAlone' },
    // Told once, in the day or so after he is home (`ivo.secret`): either reply has heard it.
    { when: { flag: 'rescue.home', noFlags: ['rescue.alone', 'ivo.secret'], within: { flag: 'rescue.home', days: 1 } }, node: 'homeSecret' },
    { when: { within: { flag: 'name', days: CONFIG.STORY.greetDays }, notFlag: 'story.ivo.0' }, node: 'greet' },
    { when: afterRescue('rescue.alone'), node: 'askPlaceAlone' },
    { when: { ...afterRescue('rescue.home'), noFlags: ['rescue.alone'] }, node: 'askPlace' },
    { when: asks(3), node: 'askNamed' },
    { when: asks(2), node: 'askFirst' },
    { when: { act: [4], phase: ['dusk'] }, node: 'duskFour' },
    { when: { act: [3], phase: ['dusk'] }, node: 'duskThree' },
    { when: { act: [2], phase: ['dusk'] }, node: 'duskTwo' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "So you're the one Cass and Mara found outside the south gate. Everyone's been pretending not to stare. I don't pretend.",
        "I'm Ivo. I'm a wayfinder, which means I go out through the gates every morning and Rook worries until I'm back.",
        "He needn't. I'm quick, I'm lucky and I'm very good-looking. Two of those are true.",
      ],
      replies: introReplies,
    },
    lateIntro: {
      lines: [
        "So you're the one they found outside the south gate. You've been here days and we've never said hello. That's my fault. I'm hard to catch.",
        "I'm Ivo. I'm a wayfinder, which means I go out through the gates every morning and Rook worries until I'm back.",
        "He needn't. I'm quick, I'm lucky and I'm very good-looking. Two of those are true.",
      ],
      replies: introReplies,
    },
    underStone: {
      lines: [
        "You're the one they found by the south gate. We never did get round to saying hello. I'm Ivo. This isn't how I'd have liked to do it.",
        "A piece of wall came down on my leg. Don't look at it. I'm not looking at it either.",
        "The gates won't wait for the both of us. There's an old cache near here, a dead end with a slab you can drag across. I can't walk to it. I can lean.",
        "Or you go, now, while you can. You don't owe me a thing. We've only just met.",
      ],
      replies: [
        { text: "Lean on me. We're going.", next: 'helping', effects: [{ flag: 'ivo.help' }, ...met] },
        { text: "I can't carry you. I'm sorry.", next: 'leaving', effects: [{ flag: 'ivo.leave' }, ...met] },
        { text: 'Give me a moment.', next: 'end', effects: met },
      ],
    },
    outThere: {
      lines: ["Big. Grey. Loud when it moves. You'd hate it for a week, and then you'd never want to stop. Don't tell Rook I said that."],
      replies: [
        { text: "I won't.", next: 'end' },
        { text: "I'm not going out there.", next: 'end' },
      ],
    },
    talker: {
      lines: ["Only when I'm awake. Cass says I could talk the walls into standing still, if they had ears."],
      replies: [
        { text: "I'll get used to it.", next: 'end' },
        { text: "Don't stop on my account.", next: 'end' },
      ],
    },
    evening: {
      lines: ["Sit down before Oren takes the warm side. He thinks nobody's noticed he does it every night."],
      replies: [
        { text: "I'll take the warm side, then.", next: 'end' },
        { text: 'Not tonight, Ivo.', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["Sorry. I'm not much company today. Ask me again tomorrow, I'll be back to my usual dreadful self."],
      replies: [
        { text: 'Are you all right?', next: 'legs' },
        { text: 'Tomorrow, then.', next: 'end' },
        meal,
      ],
    },
    known: {
      lines: ['Want to hear about the maze? I tell it better every time. Ask anyone.'],
      replies: [
        { text: 'Go on, then.', next: 'tale' },
        { text: 'Maybe later.', next: 'end' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ['You laugh at my jokes. Not many people do. Oren groans, which I count as half a laugh.'],
      replies: [
        { text: 'They are terrible jokes.', next: 'end' },
        { text: "What's the worst one?", next: 'worst' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["You're the best thing the maze has brought us in a long while. Don't tell Bram. He thinks it was the turnip seed."],
      replies: [
        { text: "That's the nicest thing you've ever said.", next: 'end' },
        { text: 'Just be careful out there.', next: 'careful' },
        story,
        meal,
      ],
    },
    legs: {
      lines: ["Long run. My legs are sulking. They'll come round, they always do."],
      replies: [
        { text: 'Rest them.', next: 'end' },
        { text: "Glad it's only your legs.", next: 'end' },
      ],
    },
    tale: {
      lines: [
        "There's a corner out east I call the Eavesdropper. The wall leans in, like it's listening. I say good morning to it every time I pass.",
        "It's never said anything back. Yet.",
      ],
      replies: [
        { text: "You're making that up.", next: 'end' },
        { text: 'Say good morning from me.', next: 'end' },
      ],
    },
    worst: {
      lines: ["The one about Bram and the turnip. I've been told never to tell it again. By Bram. Twice."],
      replies: [
        { text: 'Now I want to hear it.', next: 'end' },
        { text: 'Bram is probably right.', next: 'end' },
      ],
    },
    careful: {
      lines: ["Careful's for people who walk. I run."],
      replies: [
        { text: "That's what worries me.", next: 'end' },
        { text: 'Then run home fast.', next: 'end' },
      ],
    },
    fed: {
      lines: ["For me? You're my favourite now. Don't tell Cass, she thinks it's her."],
      replies: [
        { text: 'Eat up.', next: 'end' },
        { text: 'Your secret is safe.', next: 'end' },
      ],
    },
    // ---- the rescue ----
    pinned: {
      lines: [
        "Oh, thank the walls. Come closer, but don't look at the leg. It looks worse than I'm being about it.",
        'A piece of wall came down on me an hour ago. I have been telling it jokes. It is a terrible audience.',
        "The gates won't wait for the both of us. There's an old cache near here, a dead end with a slab you can drag across. I can't walk to it. I can lean.",
        "Or you go. Now, while you can. I'd say I understand. I'd be lying a bit, but I'd understand.",
      ],
      replies: [
        { text: "Lean on me. We're going.", next: 'helping', effects: [{ flag: 'ivo.help' }] },
        { text: "I can't carry you. I'm sorry.", next: 'leaving', effects: [{ flag: 'ivo.leave' }] },
        { text: 'Give me a moment.', next: 'end' },
      ],
    },
    stillPinned: {
      lines: [
        "Still here, as you can see. The stone hasn't changed its mind either.",
        "The gates won't wait. If you're going, go. If you're not, I'd like to be somewhere with a door.",
      ],
      replies: [
        { text: "I'm taking you to the cache.", next: 'helping', effects: [{ flag: 'ivo.help' }] },
        { text: 'I have to go. Forgive me.', next: 'end' },
        { text: 'Give me a moment.', next: 'end' },
      ],
    },
    helping: {
      lines: [
        "Right. Arm round your neck, and if I swear, it's the leg, not you.",
        "The cache is close. We drag the slab across, I stay put, and you do the hard part: keeping the dark's attention off it.",
      ],
      replies: [
        { text: 'Ready when you are.', next: 'end' },
        { text: "Swear all you like. I've heard worse from Bram.", next: 'end' },
      ],
    },
    leaving: {
      lines: [
        "Go. Go on. Run for the gate and don't look back, I'll know if you do.",
        "Tell Cass I took the Grumbler too wide. She'll know what I mean. I'll be here. I'm good at being here. I've had an hour of practice.",
      ],
      replies: [
        { text: "I'm sorry, Ivo.", next: 'end' },
        { text: "I'll tell her.", next: 'end' },
      ],
    },
    onTheWay: {
      lines: [
        'Keep your voice down. The walls like gossip.',
        "Thank you for turning back. I'll say it properly when I can stand up to say it.",
      ],
      replies: [
        { text: 'Save your breath.', next: 'end' },
        { text: "We're nearly there.", next: 'end' },
      ],
    },
    homeSecret: {
      lines: [
        'Home. I keep saying the word to check it still fits. It does.',
        "Thank you. I tried to think of a joke for that and there isn't one, which tells you how I feel.",
        "I'll give you something better. I've told nobody, because nobody asked and because Mara would say I was showing off.",
        "The walls don't move on a whim. There's a rota to it, and it goes round and round. Once you can read it, you can see the next few nights before they come.",
      ],
      replies: [
        { text: 'How do you read it?', next: 'rota', effects: [{ flag: 'ivo.secret' }] },
        { text: "Tell me later. You're home, that's enough.", next: 'end', effects: [{ flag: 'ivo.secret' }] },
      ],
    },
    rota: {
      lines: [
        'Watch which stretches have moved, then which are due. After enough runs it stops looking like chaos and starts looking like a timetable with bad manners.',
        "Your map will show it to you now, a few nights ahead. It tells you the walls. It can't tell you what's in them.",
      ],
      replies: [
        { text: "I'll check it every morning.", next: 'end' },
        { text: 'Why did you tell nobody?', next: 'whyQuiet' },
      ],
    },
    whyQuiet: {
      lines: ["Because a secret I'm the only one who knows makes me interesting. Don't take it away from me. It's all I've got that Oren hasn't beaten."],
      replies: [
        { text: "I won't tell Oren.", next: 'end' },
        { text: "You're plenty interesting.", next: 'end' },
      ],
    },
    // Hurt, at Juno's: never dead (spec 7.1).
    laidUp: {
      lines: [
        "Juno says I'm to lie still. I'm lying still. Look at me, lying still. It's the hardest run I've ever done.",
        "Don't look at the leg. I've stopped looking at it, and we're both happier for it.",
      ],
      replies: [
        { text: 'Get well, Ivo.', next: 'end' },
        { text: 'Does it hurt?', next: 'end' },
        meal,
      ],
    },
    cameAlone: {
      lines: [
        'Back on my own two feet, and nobody had to carry me. That is the one good thing about it.',
        "You put me in the cache and then you didn't come. I've decided not to mind. I'm not very good at deciding it yet.",
      ],
      replies: [
        { text: 'I should have come back.', next: 'end' },
        { text: "I'm glad you're home.", next: 'end' },
      ],
    },

    // ---- the greeting, the later steps and the act lines ----
    greet: {
      lines: ["{name}. Good. It suits you. I'd have called you something worse, but I've had longer to think of it."],
      replies: [
        { text: 'Thanks, Ivo.', next: 'end', effects: greeted },
        { text: 'Worse how?', next: 'end', effects: greeted },
      ],
    },
    askFirst: {
      lines: ["I told you I name every stretch. I never said which one came first. Do you want to hear it, or shall I keep being mysterious?"],
      replies: [
        { text: 'Tell me.', next: 'first' },
        { text: 'Another time.', next: 'end' },
        meal,
      ],
    },
    first: {
      lines: [
        'The Grumbler. The first morning I ran alone, everything out there was quiet, and the quiet was worse than any wall.',
        "So I said the stretch was grumbling. Out loud, in a bad voice, to nobody. After that it wasn't the quiet any more. It was just a wall in a mood.",
        "Here's a trick, since you run now: name a corner before you leave it. If you can say where you've been, you can say where home is.",
        'Tell Mara and she will say she taught you first.',
      ],
      replies: [
        { text: "I'll name one tomorrow.", next: 'end', effects: step2 },
        { text: "You were frightened. That's all right.", next: 'end', effects: step2 },
      ],
    },
    askNamed: {
      lines: ["You've run enough corners now that some of them must have annoyed you. Come here a minute. I have a plan."],
      replies: [
        { text: "I'm listening.", next: 'named' },
        { text: 'Not another plan.', next: 'end' },
        meal,
      ],
    },
    named: {
      lines: [
        'Time you had a stretch with your name on it. I have picked the long one past the gate: the {name} Straight. Nobody has argued, because nobody has been asked.',
        "I'll shout it every time I run it, loud enough for the whole east side. Mara will pretend not to hear.",
      ],
      replies: [
        { text: 'Fine. Shout it.', next: 'end', effects: step3 },
        { text: 'Pick a worse corner. I can do better.', next: 'end', effects: step3 },
      ],
    },
    askPlace: {
      lines: ['I have been trying to name the place. Where the stone came down, and the cache. Do you want to hear what I came up with?'],
      replies: [
        { text: 'Go on.', next: 'place' },
        { text: 'Later.', next: 'end' },
        meal,
      ],
    },
    place: {
      lines: [
        "Everything I tried was a joke, and I can't use a joke for that place. So it has no name. I don't shout it when I pass. I slow down.",
        'Everywhere else out there I name things to make them smaller. That one I am leaving its size.',
        "You got me home. There's no joke big enough to say so, so I slow down, and you'll know why.",
      ],
      replies: [
        { text: 'Slowing down is a good name.', next: 'end', effects: step4 },
        { text: "I'll slow down with you.", next: 'end', effects: step4 },
      ],
    },
    askPlaceAlone: {
      lines: ['Do you want to know what I called it? The place with the cache. I had two dawns to think of something.'],
      replies: [
        { text: 'Tell me.', next: 'placeAlone' },
        { text: 'Another time.', next: 'end' },
        meal,
      ],
    },
    placeAlone: {
      lines: [
        "The Cache. Plain as a plate. I know how that slab sounds from the inside, and I'd rather you didn't.",
        "You put me in it, and I'm glad of that part. Then nobody came, and I walked, and I'm not complaining. It's a long way on one good leg.",
        "Next time a wayfinder's in a hole, you come back by morning. That's all. I'm not angry. I'm just telling you the rule.",
      ],
      replies: [
        { text: "I'm sorry I wasn't there.", next: 'end', effects: step4 },
        { text: 'You made it. That counts for a lot.', next: 'end', effects: step4 },
      ],
    },
    duskTwo: {
      lines: ["Evening, fellow wayfinder. Now you're one of us, I'm allowed to complain to you about the stew."],
      replies: [
        { text: "What's wrong with the stew?", next: 'end' },
        { text: "I'll save my complaints for the walls.", next: 'end' },
        meal,
      ],
    },
    duskThree: {
      lines: ["The fire's gone quiet lately. Everybody's got somewhere else behind their eyes. I'm trying to be funny enough for all of us."],
      replies: [
        { text: "You're doing fine. Don't stop.", next: 'end' },
        { text: 'Let them be quiet, Ivo.', next: 'end' },
        meal,
      ],
    },
    duskFour: {
      lines: ['Rook keeps counting the gates with his eyes. I name things when I am nervous. Tonight the east gate is Old Reliable, and Old Reliable had better be.'],
      replies: [
        { text: 'Old Reliable will hold.', next: 'end' },
        { text: "You're nervous?", next: 'end' },
        meal,
      ],
    },

    names: {
      lines: [
        'Talk to them? I name them. Every stretch I run has a name of mine, and the maze has never once complained.',
        "Nan's Elbow bends twice. I don't remember having a nan, but if I did, that's her elbow. Then the Grumbler, then the Bit Where I Fell Over.",
        "I shout each one as I pass it. Mara says it's a waste of breath. It's the only part of the run that's mine.",
        "When a wall moves in the night and a name stops fitting, I find it a new one. I'm never short of names.",
      ],
      replies: [
        { text: 'Save one for me to name.', next: 'end', effects: step1 },
        { text: "I'd like to hear them all one day.", next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    // The acts, by day, ahead of the bands (which are Act 1's): a wayfinder's word, the bad nights, the last days.
    { text: "You run now, so you get my real opinion of the maze: it's rude, and it has never once said sorry.", when: { act: [2] } },
    { text: "It's quiet out there. You'll have noticed, or you will. That's why I never stop talking.", when: { act: [2] } },
    { text: "Everyone's sleeping badly. I've moved my jokes to the mornings. Same jokes. Worse timing.", when: { act: [3] } },
    { text: 'My leg tells me when the weather turns. Mostly it tells me it is still annoyed with me.', when: { act: [3] } },
    { text: "Everyone's walking about like something's coming. I've decided to be cheerful about it. Somebody has to.", when: { act: [4] } },
    { text: 'I keep naming things I might not see again. Then I tell myself off, and name them anyway.', when: { act: [4] } },
    { text: "Rule nobody tells you: never get Bram started on turnips. You'll lose the whole morning.", when: { days: [1, 3] } },
    { text: "Nobody remembers anything when they're found. I didn't know I was funny. Still don't.", when: { days: [1, 3] } },
    { text: "Tamsin says the cookhouse stew has a secret. I think the secret is it's yesterday's.", when: { days: [4, 8] } },
    { text: "You've stopped looking at the walls like they bite. They don't. They just move. Rudely.", when: { days: [4, 8] } },
    { text: "Oren says I'm all mouth and no legs. I say I just have both. Mouth and legs.", when: { days: [9, Infinity] } },
    { text: 'I tried teaching a goat to say good morning. Fen says I upset it. It started it.', when: { days: [9, Infinity] } },
  ],
  storyTopics: [
    { step: 2, topic: 'the first stretch he named, and why' },
    { step: 3, topic: 'letting you name one' },
    { step: 4, topic: 'after the rescue: a name for the place it happened' },
  ],
};
