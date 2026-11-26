import type { Effect, Reply, Script } from '../talk';

// Oren, a runner (spec §6.2): proud, competitive, and sore that a newcomer gets on so fast. While he trusts you least
// he says so after the day's line, in his level-0 node, so his day lines are heard from the first day (ruling P2-R35);
// he comes round. His story starts with the notches he cuts for his best times.

const met: Effect[] = [{ flag: 'met.oren' }, { trust: 'intro' }];
const step1: Effect[] = [{ flag: 'story.oren.1' }, { trust: 'storyStep' }];
const meal: Reply = { text: 'I brought you something to eat.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] };
const story: Reply = { text: 'What are all the notches on the plank by your hut?', when: { notFlag: 'story.oren.1' }, next: 'notches' };

export const OREN: Script = {
  npc: 'oren',
  openers: [
    { when: { notFlag: 'met.oren' }, node: 'intro' },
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
        "Oren. I'm a runner. One of the fast ones, whatever anyone tells you.",
        'People come up in that cage and everyone fusses over them. Most of them never amount to much.',
      ],
      replies: [
        { text: 'Nice to meet you too.', next: 'mouth', effects: met },
        { text: 'What makes you one of the fast ones?', next: 'fast', effects: met },
        { text: "I'll keep out of your way.", next: 'end', effects: met },
      ],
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
        'Rook gave you the tour himself. He never did that for me. Not that I keep count.',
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
      lines: ["You kept turning up. Every day, whatever I said. That's what a runner does."],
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
    { text: "Keep clear of the gates in the morning. Runners don't stop for anyone.", when: { days: [1, 3] } },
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
