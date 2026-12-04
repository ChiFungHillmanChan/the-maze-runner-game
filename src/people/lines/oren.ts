import { CONFIG } from '../../config';
import { F } from '../../story/ids';
import { metLate, type Cond, type Effect, type Reply, type Script } from '../talk';

// Oren, a wayfinder (spec §6.2): proud, competitive, and sore that a newcomer gets on so fast. While he trusts you least
// he says so after the day's line, in his level-0 node, so his day lines are heard from the first day (ruling P2-R35);
// he comes round. His story starts with the notches he cuts for his best times. Phase 4 finishes it: the time he can't
// beat, the race, and what he makes of you in the end. A fast pass on Mara's course (`test.fast`) turns him round early.
// He cares about Ivo, in his own prickly way, and has a word for the player who left him. His act lines lead his talk
// by day and have an evening each at the fire, and each later step of his story is offered by a talk of its own.

const met: Effect[] = [{ flag: 'met.oren' }, { trust: 'intro' }];
const step = (n: number): Effect[] => [{ flag: `story.oren.${n}` }, { trust: 'storyStep' }];
const step1 = step(1);
const [step2, step3, step4] = [step(2), step(3), step(4)];
/** The greeting by name, said once: the story chain's step 0 (the walk counts a chain as one flag). */
const greeted: Effect[] = [{ flag: 'story.oren.0' }];
const meal: Reply = { text: 'I brought you something to eat.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] };
const introReplies: Reply[] = [
  { text: 'Nice to meet you too.', next: 'mouth', effects: met },
  { text: 'What makes you one of the fast ones?', next: 'fast', effects: met },
  { text: "I'll keep out of your way.", next: 'end', effects: met },
];
const story: Reply = { text: 'What are all the notches on the plank by your hut?', when: { notFlag: 'story.oren.1' }, next: 'notches' };
/** What offers step `n`: step n-1 told, and him warm enough to say it (the race and what comes after want his best trust). */
const asks = (n: number, trust: Cond['trust']): Cond => ({ flag: `story.oren.${n - 1}`, notFlag: `story.oren.${n}`, trust });
/** A reaction to the rescue's ending, for `days` after it. */
const after = (flag: string, days: number): Cond => ({ flag, within: { flag, days } });

export const OREN: Script = {
  npc: 'oren',
  openers: [
    { when: metLate('oren'), node: 'lateIntro' },
    { when: { notFlag: 'met.oren' }, node: 'intro' },
    // Ivo left behind, while it is fresh. (He has nothing to say of a rescue that went well: the walk allows too few
    // flags for more endings, and a bringing home already moves his trust.)
    { when: { ...after('rescue.left', 2), since: { flag: 'rescue.left', days: 1 } }, node: 'leftHurt' },
    { when: after('rescue.left', 2), node: 'left' },
    // A fast pass on the course turns him round: his greeting by name says so when it comes after the pass (a name can
    // come before it, so the greeting needs both), he stays round at his lowest trust, and he is ready to race you a
    // level sooner.
    { when: { flag: 'test.fast', within: { flag: 'name', days: CONFIG.STORY.greetDays }, notFlag: 'story.oren.0' }, node: 'greetFast' },
    { when: { within: { flag: 'name', days: CONFIG.STORY.greetDays }, notFlag: 'story.oren.0' }, node: 'greet' },
    { when: { flag: 'test.fast', trust: [0, 0] }, node: 'soreFast', everyday: true },
    { when: asks(4, [3, 3]), node: 'askRespect' },
    { when: asks(3, [3, 3]), node: 'askRace' },
    { when: { allFlags: ['story.oren.2', 'test.fast'], notFlag: 'story.oren.3', since: { flag: 'story.oren.2', days: 1 }, trust: [2, 2] }, node: 'askRace' },
    { when: asks(2, [2, 3]), node: 'askTime' },
    // Act 4 at dusk: once Rook has called the council, then before it, when he looks about to.
    { when: { act: [4], phase: ['dusk'], flag: F.council }, node: 'duskAsked' },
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
        "So you're the newcomer everyone's on about.",
        "Oren. I'm a wayfinder. One of the fast ones, whatever anyone tells you.",
        'People turn up at the gates and everyone fusses over them. Most of them never amount to much.',
      ],
      replies: introReplies,
    },
    lateIntro: {
      lines: [
        "So you're the one everyone's been on about. Took you long enough to come and look at me.",
        "Oren. I'm a wayfinder. One of the fast ones, whatever anyone tells you.",
        'People turn up at the gates and everyone fusses over them. Most of them never amount to much.',
      ],
      replies: introReplies,
    },
    mouth: {
      lines: ["Hm. You've got a mouth on you. We'll see if you've got the legs to go with it."],
      replies: [
        { text: "We'll see.", next: 'end' },
        { text: 'Fair enough.', next: 'end' },
      ],
    },
    fast: {
      lines: ["My times. I keep them. Nobody here's beaten them, and nobody's going to."],
      replies: [
        { text: 'Maybe one day.', next: 'end' },
        { text: "I'm not here to race you.", next: 'end' },
      ],
    },
    evening: {
      lines: ['Fine. Sit. Just not on that side. That side is mine.'],
      replies: [
        { text: "I'll find another spot.", next: 'end' },
        { text: "You don't own the fire, Oren.", next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: [
        'Mara has her eye on you already. I carried water for forty days before she looked at me twice.',
        'People have been falling over themselves to be kind to you. Nobody did that for me. Not that I keep count.',
      ],
      replies: [
        { text: "I'm not after your place.", next: 'place' },
        { text: "Can't I just say hello?", next: 'hello' },
        meal,
      ],
    },
    known: {
      lines: ["Oh. Fine. I've got a minute."],
      replies: [
        { text: 'How was your run?', next: 'run' },
        { text: "I'll leave you be.", next: 'end' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["You're not as useless as I said you were. I didn't say it to your face. Mostly."],
      replies: [
        { text: 'Was that a compliment?', next: 'push' },
        { text: 'Thanks, I think.', next: 'end' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["I'll say this once. You've earned your place here. Don't make me say it again."],
      replies: [
        { text: 'Thank you, Oren.', next: 'end' },
        { text: 'What changed your mind?', next: 'mind' },
        story,
        meal,
      ],
    },
    place: {
      lines: ["Good. You couldn't have it if you were."],
      replies: [
        { text: "Then we've nothing to argue about.", next: 'end' },
        { text: "We'll see about that.", next: 'end' },
      ],
    },
    hello: {
      lines: ["You can. I don't have to say it back."],
      replies: [
        { text: 'Hello anyway.', next: 'end' },
        { text: 'Suit yourself.', next: 'end' },
      ],
    },
    run: {
      lines: ['Quick. Quicker than yesterday. Not as quick as I want.'],
      replies: [
        { text: "You'll get there.", next: 'end' },
        { text: 'It sounds tiring.', next: 'end' },
      ],
    },
    push: {
      lines: ["Careful. I can still take it back."],
      replies: [
        { text: "I won't.", next: 'end' },
        { text: "I'll take it.", next: 'end' },
      ],
    },
    mind: {
      lines: ["You kept turning up. Every day, whatever I said. That's what a wayfinder does."],
      replies: [
        { text: "I'll keep turning up.", next: 'end' },
        { text: "You weren't that bad.", next: 'end' },
      ],
    },
    fed: {
      lines: ["For me? Hm. Thanks. If Mara hears of this, I'll deny it."],
      replies: [
        { text: "I won't.", next: 'end' },
        { text: "You're welcome, Oren.", next: 'end' },
      ],
    },
    // ---- a fast pass, and a rescue that left him behind ----
    soreFast: {
      lines: [
        'Mara read your time out. Twice, because I made her.',
        "Fast. Fine. Don't think that means I like you yet. I said yet.",
      ],
      replies: [
        { text: 'Does yet mean I can say hello?', next: 'end' },
        { text: "I'd have been slower with you watching.", next: 'end' },
        meal,
      ],
    },
    left: {
      lines: [
        "You left him. I'm not shouting. If I start, I won't stop.",
        "I'd have carried him on my back. I'd have been slower than you, and I'd have come in after the gates anyway.",
      ],
      replies: [
        { text: "I couldn't get us both back.", next: 'end' },
        { text: "I know. I'm sorry.", next: 'end' },
      ],
    },
    // From the morning after: he is home hurt (spec 7.1), and Oren is no softer for it.
    leftHurt: {
      lines: [
        "You left him, and he crawled to his gate in the dark on that leg. I'm not shouting. If I start, I won't stop.",
        "I'd have carried him on my back. Slower than you, and in after the gates. He'd have had company, at least.",
      ],
      replies: [
        { text: "I couldn't get us both back.", next: 'end' },
        { text: "I know. I'm sorry.", next: 'end' },
      ],
    },

    // ---- the greeting, the later steps and the act lines ----
    greetFast: {
      lines: [
        '{name}. Fine. Mara read your time out twice, because I made her.',
        "Fast. I've held the best time on that course for a long while, and I don't enjoy being second to anyone who's only just got here.",
        "I'll get used to it. Not today.",
      ],
      replies: [
        { text: 'Run it with me, then.', next: 'end', effects: greeted },
        { text: "I'd have been slower with you watching.", next: 'end', effects: greeted },
      ],
    },
    greet: {
      lines: ["{name}. Huh. I'd been calling you 'the newcomer' like a stone in my boot. Now I have to be polite."],
      replies: [
        { text: "Polite doesn't suit you.", next: 'end', effects: greeted },
        { text: "I'll answer to either.", next: 'end', effects: greeted },
      ],
    },
    askTime: {
      lines: ['Remember I said I cut my last notch a long while ago? Sit. I might as well say the rest.'],
      replies: [
        { text: "I'm listening.", next: 'time' },
        { text: 'Another day.', next: 'end' },
        meal,
      ],
    },
    time: {
      lines: [
        'One morning everything lined up. The walls had moved my way, the air was cool, and my legs never once asked me anything. I came home before the shadow had shifted a thumb.',
        "I've run that route every day since and never got near it. I tell people the maze got harder. It didn't. It's me.",
        "And I can't even tell whether it was me that morning. Maybe the walls were kind. I'll never know.",
      ],
      replies: [
        { text: 'You were the fast one that morning.', next: 'end', effects: step2 },
        { text: 'Maybe the walls were kind. Run it again.', next: 'end', effects: step2 },
      ],
    },
    askRace: {
      lines: ["I've been thinking about Mara's course, and your legs. Come and sit. I've got an idea you won't like."],
      replies: [
        { text: "Go on, I'm listening.", next: 'race' },
        { text: "I don't like it already.", next: 'end' },
        meal,
      ],
    },
    race: {
      lines: [
        "Mara's course along the wall. You and me, side by side, no head start. Whoever's first past the last post buys the other the warm side of the fire for a week.",
        "Fair and square. I won't sulk if I lose. I'll go quiet, which is worse.",
        'Not today. Soon. When my legs say so, and not before.',
      ],
      replies: [
        { text: "You're on.", next: 'end', effects: step3 },
        { text: "Don't promise what you can't pay.", next: 'end', effects: step3 },
      ],
    },
    askRespect: {
      lines: ["I'm going to say something, and then go for a run, so you can't answer."],
      replies: [
        { text: "I'll stay put.", next: 'respect' },
        { text: 'Run, then.', next: 'end' },
        meal,
      ],
    },
    respect: {
      lines: [
        "I cut a new notch. Today. The first in a long time, and I'd have done it sooner if you hadn't made me angry enough to try.",
        "You're good. I'd rather you were awful. It would have been simpler. Now I have to be good too.",
        "Don't clap.",
      ],
      replies: [
        { text: "I won't clap.", next: 'end', effects: step4 },
        { text: 'Show me the notch.', next: 'end', effects: step4 },
      ],
    },
    duskTwo: {
      lines: ["A wayfinder now, are you. Fine. The warm side's still mine, though. Wayfinders have rules."],
      replies: [
        { text: "I'll take the shade.", next: 'end' },
        { text: 'Whose rules?', next: 'end' },
        meal,
      ],
    },
    duskThree: {
      lines: ["Everyone's gone quiet. I don't like it. Loud I can beat. Quiet's just waiting."],
      replies: [
        { text: 'Then run it off.', next: 'end' },
        { text: 'Sit with us, Oren.', next: 'end' },
        meal,
      ],
    },
    duskAsked: {
      lines: ["Rook's asked, then. Put me at the front. Somebody fast ought to be."],
      replies: [
        { text: 'You will be.', next: 'end' },
        { text: "Don't run off without us.", next: 'end' },
        meal,
      ],
    },
    duskFour: {
      lines: ["Rook's got the look of a man about to ask for something. When he does, put me at the front. Somebody fast ought to be."],
      replies: [
        { text: 'You will be.', next: 'end' },
        { text: 'What do you think he will ask?', next: 'end' },
        meal,
      ],
    },
    notches: {
      lines: [
        "Those are my times. Every notch is a new best: out through the gate, round my route and home.",
        "I mark the gate post's shadow when I leave, and again when I'm back. A shorter gap, a new notch.",
        'The first ones are close together. I was getting quicker every week back then.',
        "The last one's from a long while ago now. I haven't cut a new one since.",
      ],
      replies: [
        { text: "You'll cut another one.", next: 'end', effects: step1 },
        { text: 'Maybe your route got harder.', next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    // The acts, by day, ahead of the bands (which are Act 1's).
    { text: "So you run now. Don't get comfortable. I'm still the fast one.", when: { act: [2] } },
    { text: "You passed the test. Fine. Passing's the easy part. Just so we're clear.", when: { act: [2] } },
    { text: "Everyone's jumpy. Fine by me. Jumpy people get home quicker.", when: { act: [3] } },
    { text: "I've been running my route faster lately. Not because I'm scared. Don't.", when: { act: [3] } },
    { text: "I've been resting my legs for whatever's next. Don't tell Rook.", when: { act: [4] } },
    { text: "I'm not nervous. I just keep checking my boots.", when: { act: [4] } },
    { text: "Keep clear of the gates in the morning. Wayfinders don't stop for anyone.", when: { days: [1, 3] } },
    { text: "You look like you've never run in your life. Maybe you haven't. Who'd know?", when: { days: [1, 3] } },
    { text: "Mara's course along the wall? I still hold the best time on it. Just so you know.", when: { days: [4, 8] } },
    { text: "I hear you do your duty properly. Good. This place has no room for passengers.", when: { days: [4, 8] } },
    { text: "I don't need anyone to tell me I'm fast. I just like it when they do.", when: { days: [9, Infinity] } },
    { text: 'Beat my time one day and I might stop grumbling. Might.', when: { days: [9, Infinity] } },
  ],
  storyTopics: [
    { step: 2, topic: "the time he can't beat" },
    { step: 3, topic: 'racing you' },
    { step: 4, topic: 'grudging respect' },
  ],
};
