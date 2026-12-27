import { CONFIG } from '../../config';
import { mission } from '../../story/ids';
import type { Cond, Effect, Script } from '../talk';

// Mara, the lead wayfinder (spec §6.2): blunt, and she respects only speed and nerve. She is out through the north gate
// from breakfast until the wayfinders come home. The common set, plus the one question she asks everyone new: how fast
// are you? Her story starts with the stone she taps to keep time. Then the story's own: the test she sets from day 2,
// the first run she offers the day after the pass, her word on your name, and how she speaks of the rescue.
//
// In the beta (beta spec §7.8) she runs the clinic: what a beta run reaches of her talk is the clinic's, the stone keeps
// time for a pulse, and the one she trained froze at the table. Speed still matters to her, because slow people end up
// on her table. The test, the first run and the race are the 20-person line's, which no beta run reaches.

const met: Effect[] = [{ flag: 'met.mara' }, { trust: 'intro' }];
const asked: Effect[] = [{ flag: 'mara.asked' }];
const greeted: Effect[] = [{ flag: 'greeted.mara' }];
const setTest: Effect[] = [{ flag: 'mara.test' }];
const goRun: Effect[] = [{ signal: 'firstRun' }];
const step = (n: 2 | 3 | 4): Effect[] => [{ flag: `story.mara.${n}` }, { trust: 'storyStep' }];
const step1: Effect[] = [{ flag: 'story.mara.1' }, { trust: 'storyStep' }];
const meal = { text: 'I brought you a bowl.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: 'Why do you keep tapping that stone?', when: { notFlag: 'story.mara.1' }, next: 'stone' };
/** The days just after the rescue ended with Ivo hurt, in Act 2: its mission done within five days. */
const hurt = (outcome: 'lost' | 'left'): Cond => ({ act: [2], rescue: [outcome], within: { flag: mission('rescue'), days: 5 } });
/** The one day Ivo lies at Juno's after a rescue that ended this way: the day after it, and no other (beats/maptube stands him there only then). */
const abed = (outcome: 'lost' | 'left'): Cond => ({ ...hurt(outcome), since: { flag: mission('rescue'), days: 1 }, within: { flag: mission('rescue'), days: 1 } });

export const MARA: Script = {
  npc: 'mara',
  openers: [
    { when: { notFlag: 'met.mara' }, node: 'intro' },
    { when: { notFlag: 'mara.asked' }, node: 'fast' },
    // The first run: the day after the pass (the signal is hers to send that day only), while it is not done.
    // By day only: she waits at the gate in the morning, and the beat turns the run down after dark.
    { when: { since: { flag: 'm.test', days: 1 }, within: { flag: 'm.test', days: 1 }, notFlag: 'm.firstrun', phase: ['day'] }, node: 'firstRun' },
    // The test, from RUNNER_TEST.day, once you have earned a place: that many days less one after the trailer, which a new
    // game completes on day 1, so the test's day whenever she was first met. Said as days since the trailer, because a day
    // range would make the script's walk ten times longer. Hers to set; the post stays bare until she has.
    { when: { since: { flag: 'm.trailer', days: CONFIG.RUNNER_TEST.day - 1 }, flag: 'm.place', notFlag: 'mara.test' }, node: 'testOffer' },
    { when: { within: { flag: 'name', days: CONFIG.STORY.greetDays }, notFlag: 'greeted.mara' }, node: 'greeting' },
    // The personal story, in turn: offered at her next talk until it is taken up.
    { when: { trust: [2, 3], flag: 'story.mara.1', notFlag: 'story.mara.2' }, node: 'trainedOffer', everyday: true },
    { when: { trust: [2, 3], flag: 'story.mara.2', notFlag: 'story.mara.3' }, node: 'timingOffer', everyday: true },
    { when: { trust: [3, 3], allFlags: ['story.mara.3', 'm.test'], notFlag: 'story.mara.4' }, node: 'raceOffer', everyday: true },
    // A runner at the lowest trust is not told it's no: that was for those who had not run.
    { when: { trust: [0, 0], flag: 'm.test', phase: ['day', 'night', 'dawn'] }, node: 'waryRunner', everyday: true },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "I know your face. I'm Mara. I run the clinic.",
        "I don't do welcomes. Rook does those. Ask what you want to ask, and keep it short.",
      ],
      replies: [
        { text: 'What do you do at the clinic?', next: 'runners', effects: met },
        { text: 'Why so short with me?', next: 'short', effects: met },
        { text: "I'll keep out of your way.", next: 'end', effects: met },
      ],
    },
    // The clinic (the node keeps its old id).
    runners: {
      lines: [
        'Patch people up. Cuts, burns, whatever the walls did to somebody in the night. I keep them breathing, then I send them back to work.',
        'Every day. Somebody always comes in bleeding. Usually the same somebody.',
      ],
      replies: [
        { text: 'What should I know, then?', next: 'fast' },
        { text: 'Sounds like the worst job here.', next: 'end', last: 'It is. So somebody has to be good at it.' },
      ],
    },
    short: {
      lines: ["Because I don't know you yet. I'll know you when I've seen what you do when it counts."],
      replies: [
        { text: 'Fair enough.', next: 'end' },
        { text: "You'll see.", next: 'end', last: 'I expect I will.' },
      ],
    },
    // The question she asks everyone new, once.
    fast: {
      lines: [
        'How fast are you? Over a long way, I mean. Not a dash to the cookhouse.',
        "Think before you answer. Everyone I've stitched up said fast. Most of them were wrong.",
      ],
      replies: [
        { text: 'Fast. Faster than you think.', next: 'prove', effects: asked },
        { text: "I don't know yet.", next: 'honest', effects: asked },
        { text: 'Why does it matter?', next: 'matters', effects: asked },
      ],
    },
    prove: {
      lines: ["Then one day I'll find out. Until then it's just talk, and talk doesn't get anyone home."],
      replies: [
        { text: "I'll be ready.", next: 'end' },
        { text: "We'll see who's right.", next: 'end', last: 'I usually am.' },
      ],
    },
    honest: {
      lines: ["Good. That's the first honest answer I've had from someone new. Keep it."],
      replies: [
        { text: 'I will.', next: 'end' },
        { text: 'Was that a test?', next: 'end', last: 'Everything is, here. You passed.' },
      ],
    },
    matters: {
      lines: ["Out there, slow is how people don't come back. That's all it ever comes down to."],
      replies: [
        { text: 'Then I hope I never have to find out.', next: 'end', last: 'So do I.' },
        { text: "I'll remember that.", next: 'end' },
      ],
    },
    evening: {
      lines: ["Sit if you're sitting. I've been on my feet since the first bandage this morning, and I'm not getting up again."],
      replies: [
        { text: 'Long day in the clinic?', next: 'end' },
        { text: "I'll leave you be.", next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["You again. If it's a cut, sit down. If it isn't, be quick."],
      replies: [
        { text: "It's nothing.", next: 'end' },
        { text: 'Why so sharp with me?', next: 'no' },
        meal,
      ],
    },
    known: {
      lines: ["You haven't fallen apart yet. That puts you ahead of most."],
      replies: [
        { text: 'What does it take to do what you do?', next: 'takes' },
        { text: 'See you around.', next: 'end' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["You're not hopeless. Don't let it go to your head. I've been wrong about people before."],
      replies: [
        { text: 'When were you wrong?', next: 'wrong' },
        { text: "I'll take it.", next: 'end' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["If I had to pick someone to hold the lamp while I stitch, I'd pick you. Don't make me say it twice."],
      replies: [
        { text: "I'd hold it steady.", next: 'end' },
        { text: 'Was that nearly kind?', next: 'kind' },
        story,
        meal,
      ],
    },
    no: {
      lines: ["Because the clinic is never empty, and you're standing in it. Do your duty and do it well. I notice who works."],
      replies: [
        { text: 'Fair.', next: 'end' },
        { text: 'Then watch me.', next: 'end' },
      ],
    },
    takes: {
      lines: ["Steady hands, a strong stomach, and a head that stays cold when someone's screaming. Two out of three gets someone hurt."],
      replies: [
        { text: 'Which two?', next: 'end' },
        { text: "I'll work on all three.", next: 'end' },
      ],
    },
    wrong: {
      lines: ['Often enough to keep my mouth shut about who will make it.'],
      replies: [
        { text: 'That sounds like a story.', next: 'end' },
        { text: "I'll try not to prove you wrong.", next: 'end' },
      ],
    },
    kind: {
      lines: ["It was a fact. Facts are better. They don't wear off."],
      replies: [
        { text: "I'll take the fact, then.", next: 'end' },
        { text: 'Whatever you say.', next: 'end' },
      ],
    },
    fed: {
      lines: ['Food. Good. Nobody ever thinks to feed the one holding the needle.'],
      replies: [
        { text: 'Eat, then.', next: 'end' },
        { text: "There's more where that came from.", next: 'end' },
      ],
    },
    testOffer: {
      lines: [
        "You've worked beside three of us now, and nobody has complained. People say you're not hopeless. I say show me.",
        "The south wall. Three pairs of posts, and twenty-seven seconds to get through them. Sprint it. Fail and go again. I don't mind failing. I mind quitting.",
      ],
      replies: [
        { text: "I'm ready.", next: 'end', effects: setTest },
        { text: 'What happens if I pass?', next: 'testPass' },
        { text: 'Not yet.', next: 'end' },
      ],
    },
    testPass: {
      lines: [
        "Then you're a wayfinder. You go out with me, and what you see goes on the chart. That's all it is.",
        "It's also the day you can't say you didn't know what it was.",
      ],
      replies: [
        { text: "Then I'm ready.", next: 'end', effects: setTest },
        { text: 'I need a little longer.', next: 'end' },
      ],
    },
    firstRun: {
      lines: [
        'Yesterday you were a name on a list. Today you run, and I am taking you out.',
        "Zone A, to the first landmark and back before the gates close. I'll keep to your pace. Fall behind and I'll wait. Not for long.",
      ],
      replies: [
        { text: 'Ready.', next: 'end', effects: goRun },
        { text: 'What do I look for?', next: 'lookFor' },
        { text: 'Give me a minute.', next: 'end' },
      ],
    },
    lookFor: {
      lines: [
        'Whatever moved since yesterday, and whatever should have and did not. Where a corridor opens. Where it stops being a corridor.',
        "Keep an eye on your map as we go. I'll show you what matters. You'll be the one who remembers.",
      ],
      replies: [
        { text: 'Ready.', next: 'end', effects: goRun },
        { text: 'Not yet.', next: 'end' },
      ],
    },
    greeting: {
      lines: ["So that's what you're called: {name}. Good. A name is quicker to shout when something is behind you."],
      replies: [
        { text: 'Then shout it when you need to.', next: 'end', effects: greeted },
        { text: "I'd rather you never had to.", next: 'end', effects: greeted },
      ],
    },
    waryRunner: {
      lines: ["Back already. If it's about the walls, ask Cass. If it's about your legs, ask me once you've used them."],
      replies: [
        { text: 'Just checking in.', next: 'end' },
        { text: 'Any advice for out there?', next: 'advice' },
        meal,
      ],
    },
    advice: {
      lines: ['Look at the floor in front of you and the gap beyond it. Walls move. Your feet are what you have.'],
      replies: [
        { text: "I'll try that.", next: 'end' },
        { text: 'That sounds like something someone told you.', next: 'end' },
      ],
    },
    trainedOffer: {
      lines: ["You remember what I said about the stone? There's a part I left out. A name."],
      replies: [
        { text: 'Tell me.', next: 'trained' },
        { text: 'Not now.', next: 'end' },
      ],
    },
    trained: {
      lines: [
        'Ansel. I trained Ansel for most of a season. Quick hands, careful, a better stitch than mine ever was.',
        'One morning, with somebody bleeding on the table, Ansel stopped. Needle in hand. Stood there until I took it from them.',
        "I sent Ansel to rest. Ansel never held a needle again, and a fever took them before the year was out. I never asked about that morning. I think I knew.",
        "Nobody comes apart while it's happening. They come apart a day later, in the safe place.",
      ],
      replies: [
        { text: "It wasn't your doing.", next: 'end', effects: step(2) },
        { text: 'Do you still think about Ansel?', next: 'end', effects: step(2) },
      ],
    },
    timingOffer: {
      lines: ["I need something from you. It's not a favour. It's the way I'm made."],
      replies: [
        { text: 'What is it?', next: 'timing' },
        { text: 'Not now.', next: 'end' },
      ],
    },
    timing: {
      lines: [
        "I can't count past forty. You know that. The stone helps, but it doesn't tell me when the minute is up.",
        "So when you're in the clinic with me, you keep the time. Out loud, under your breath, however you like. When it's up, say so. I write it down. No argument.",
        "I've never let anyone do that. Not Ansel. Not anyone.",
      ],
      replies: [
        { text: "I'll keep it.", next: 'counted', effects: step(3) },
        { text: 'What if I lose the time?', next: 'counted', effects: step(3) },
      ],
    },
    counted: {
      lines: ['Then say so, and we count again. A slow count is better than a wrong one.'],
      replies: [
        { text: 'Fair.', next: 'end' },
        { text: "I won't lose it.", next: 'end' },
      ],
    },
    raceOffer: {
      lines: ["You've got a pace. I've watched it. Do you want to find out whose is better?"],
      replies: [
        { text: 'Yes.', next: 'race' },
        { text: 'Another day.', next: 'end' },
      ],
    },
    race: {
      lines: [
        'One race along the south wall, the posts and all, start to finish. No stone and no count. Just the clock and the two of us.',
        "If you win, I say so in front of the others. If I win, you carry the water for a week.",
        "And I'll tell you what I've told nobody. I want to lose, once, to someone who has earned it. It'd mean I could put some of this down.",
      ],
      replies: [
        { text: "You're on.", next: 'end', effects: step(4) },
        { text: "I'll beat you, and you'll like it.", next: 'end', effects: step(4) },
      ],
    },
    stone: {
      lines: [
        "To keep time. One tap, one breath. When I take someone's pulse, the count has to be right, near enough to the beat.",
        'I used to count in my head. Never lost the count, not once. Then I fell.',
        "Hit my head on the way down. When I came round my hands still knew the work. I couldn't count past forty without losing my place.",
        "So now there's a stone. The others think it's a habit. Leave them thinking it.",
      ],
      replies: [
        { text: "I won't tell anyone.", next: 'end', effects: step1 },
        { text: "It works. That's what matters.", next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    // The story's acts. After the rescue she speaks of it, in Act 2; Acts 3 and 4 have their own words. These stand ahead of
    // the day bands, so a run through the acts hears them in turn. A hurt Ivo is spoken of in the days just after, and as
    // lying at Juno's only on the day he does.
    { text: "Ivo's back, and you had a hand in it. I'll say it once, because I won't say it twice: I'd have gone out for him too.", when: { act: [2], rescue: ['home'] } },
    { text: "Ivo's complaining about the cookhouse again. Whoever kept him alive did me a kindness I can't repay.", when: { act: [2], rescue: ['home'] } },
    { text: "Ivo's at Juno's with a leg like a broken gate. I run his zone till he's up. I look at every turn he'd look at. It doesn't help.", when: abed('lost') },
    { text: "Ivo's hurt, and the maze did it, not you. Say that to yourself. I'll say it to you.", when: hurt('lost') },
    { text: "You made a call out there, and Ivo pays for it tonight, on that leg. I'd have made it too. I'd never say that out loud twice.", when: hurt('left') },
    { text: "Nobody's blaming you for Ivo's leg. If they do, send them to me, and I'll ask them where they were.", when: hurt('left') },
    { text: "You run on your own now. Wall on your left, eyes up, turn when you have to. That's all the teaching I've got.", when: { act: [2], rescue: ['none'] } },
    { text: "Learn a route, then change it. A route nobody changes is how people get found.", when: { act: [2], rescue: ['none'] } },
    // The rescue's hint, before it: it names nobody, and says nobody will go missing.
    { text: "Don't always come in with the others. Stay out in your own zone till late, now and then. The morning runs miss things.", when: { act: [2], rescue: ['none'] } },
    { text: "Nobody's sleeping. I can tell by who's slow at the gate in the morning.", when: { act: [3] } },
    { text: 'The wayfinders are jumpy. Jumpy is fine. Sloppy is what gets people hurt.', when: { act: [3] } },
    { text: "The last runs are never the hard ones. It's the ones you've stopped being afraid on.", when: { act: [4] } },
    { text: "I run better knowing who's behind me. These days I know who's behind me.", when: { act: [4] } },
    { text: "You walk like someone who's never been tired. That'll change.", when: { days: [1, 3] } },
    { text: "Stop looking at the gates. Looking doesn't get you through them.", when: { days: [1, 3] } },
    { text: "I've seen you work. You don't stop to rest as often as the others. I notice that.", when: { days: [4, 8] } },
    { text: "You still flinch when the walls grind at night. Good. The ones who don't are fools.", when: { days: [4, 8] } },
    { text: "You've lasted. That's the first test, and nobody has to set it.", when: { days: [9, Infinity] } },
    { text: "Some mornings I'm out the gate before I'm properly awake. That's when mistakes happen.", when: { days: [9, Infinity] } },
  ],
  again: "Mara. Clinic. You look like someone who's heard this already. Good. Ask.",
  storyTopics: [
    { step: 2, topic: 'the one she trained who stopped' },
    { step: 3, topic: 'timing her' },
    { step: 4, topic: 'a race' },
  ],
};
