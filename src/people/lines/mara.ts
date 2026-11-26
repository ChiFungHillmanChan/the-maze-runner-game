import type { Effect, Script } from '../talk';

// Mara, the lead runner (spec §6.2): blunt, and she respects only speed and nerve. She is out through the north gate
// from breakfast until the runners come home. The common set, plus the one question she asks everyone new: how fast
// are you? Her story starts with the stone she taps to keep time.

const met: Effect[] = [{ flag: 'met.mara' }, { trust: 'intro' }];
const asked: Effect[] = [{ flag: 'mara.asked' }];
const step1: Effect[] = [{ flag: 'story.mara.1' }, { trust: 'storyStep' }];
const meal = { text: 'I brought you a bowl.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: 'Why do you keep tapping that stone?', when: { notFlag: 'story.mara.1' }, next: 'stone' };

export const MARA: Script = {
  npc: 'mara',
  openers: [
    { when: { notFlag: 'met.mara' }, node: 'intro' },
    { when: { notFlag: 'mara.asked' }, node: 'fast' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "You're the one who came up in the cage. I'm Mara. I lead the runners.",
        "I don't do welcomes. Rook does those. Ask what you want to ask, and keep it short.",
      ],
      replies: [
        { text: 'What do runners do?', next: 'runners', effects: met },
        { text: 'Why so short with me?', next: 'short', effects: met },
        { text: "I'll keep out of your way.", next: 'end', effects: met },
      ],
    },
    runners: {
      lines: [
        'We go out when the gates open. We find out what the walls did in the night, and we get back in before they shut.',
        'Every day. Nobody else here goes past the gates. Nobody.',
      ],
      replies: [
        { text: 'Could I do that?', next: 'fast' },
        { text: 'Sounds like the worst job here.', next: 'end' },
      ],
    },
    short: {
      lines: ["Because I don't know you yet. I'll know you when I've seen what you do when it counts."],
      replies: [
        { text: 'Fair enough.', next: 'end' },
        { text: "You'll see.", next: 'end' },
      ],
    },
    // The question she asks everyone new, once.
    fast: {
      lines: [
        'How fast are you? Over a long way, I mean. Not a dash to the cookhouse.',
        'Think before you answer. Everyone who comes up says fast. Most of them are wrong.',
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
        { text: "We'll see who's right.", next: 'end' },
      ],
    },
    honest: {
      lines: ["Good. That's the first honest answer I've had from someone new. Keep it."],
      replies: [
        { text: 'I will.', next: 'end' },
        { text: 'Was that a test?', next: 'end' },
      ],
    },
    matters: {
      lines: ["Out there, slow is how people don't come back. That's all it ever comes down to."],
      replies: [
        { text: 'Then I hope I never have to find out.', next: 'end' },
        { text: "I'll remember that.", next: 'end' },
      ],
    },
    evening: {
      lines: ["Sit if you're sitting. I've been on my feet since the gates opened, and I'm not getting up again."],
      replies: [
        { text: 'Long day out there?', next: 'end' },
        { text: "I'll leave you be.", next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["You again. If it's about the maze, the answer is no. If it isn't, be quick."],
      replies: [
        { text: "It's nothing.", next: 'end' },
        { text: 'Why is it always no?', next: 'no' },
        meal,
      ],
    },
    known: {
      lines: ["You haven't fallen apart yet. That puts you ahead of most."],
      replies: [
        { text: 'What does it take to be a runner?', next: 'takes' },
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
      lines: ["If I had to pick someone to run beside, I'd pick you. Don't make me say it twice."],
      replies: [
        { text: "I'd run beside you too.", next: 'end' },
        { text: 'Was that nearly kind?', next: 'kind' },
        story,
        meal,
      ],
    },
    no: {
      lines: ["Because all you've run so far is your mouth. Do your duty and do it well. I notice who works."],
      replies: [
        { text: 'Fair.', next: 'end' },
        { text: 'Then watch me.', next: 'end' },
      ],
    },
    takes: {
      lines: ['Legs, lungs, and a head that stays cold when everything around you moves. Two out of three gets you hurt.'],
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
      lines: ['Food. Good. Runners eat twice what anyone else does and still go to bed hungry.'],
      replies: [
        { text: 'Eat, then.', next: 'end' },
        { text: "There's more where that came from.", next: 'end' },
      ],
    },
    stone: {
      lines: [
        "To keep time. One tap, one breath. Out there you have to know how long you've been gone, near enough to the minute.",
        'I used to count in my head. Never lost the count, not once. Then I fell.',
        "Hit my head on the way down. When I came round I could still run. I couldn't count past forty without losing my place.",
        "So now there's a stone. The others think it's a habit. Leave them thinking it.",
      ],
      replies: [
        { text: "I won't tell anyone.", next: 'end', effects: step1 },
        { text: "It works. That's what matters.", next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    { text: "You walk like someone who's never been tired. That'll change.", when: { days: [1, 3] } },
    { text: "Stop looking at the gates. Looking doesn't get you through them.", when: { days: [1, 3] } },
    { text: "I've seen you work. You don't stop to rest as often as the others. I notice that.", when: { days: [4, 8] } },
    { text: "You still flinch when the walls grind at night. Good. The ones who don't are fools.", when: { days: [4, 8] } },
    { text: "You've lasted. That's the first test, and nobody has to set it.", when: { days: [9, Infinity] } },
    { text: "Some mornings I'm out the gate before I'm properly awake. That's when mistakes happen.", when: { days: [9, Infinity] } },
  ],
  storyTopics: [
    { step: 2, topic: 'the runner she trained who stopped' },
    { step: 3, topic: 'timing her' },
    { step: 4, topic: 'a race' },
  ],
};
