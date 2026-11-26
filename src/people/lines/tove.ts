import type { Effect, Reply, Script } from '../talk';

// Tove, the cook's hand, who comes up in the cage on day 18 (spec §6.6, ruling C9): curious and shaken, and brave
// about it. The newcomer is the one who greets her now. Her day lines start the day she comes up, four in place of the
// six. Her story starts with a word she woke holding and can't place.

const met: Effect[] = [{ flag: 'met.tove' }, { trust: 'intro' }];
const step1: Effect[] = [{ flag: 'story.tove.1' }, { trust: 'storyStep' }];
const meal: Reply = { text: 'I brought you something to eat.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] };
const story: Reply = { text: 'You keep mouthing something to yourself. What is it?', when: { notFlag: 'story.tove.1' }, next: 'word' };

export const TOVE: Script = {
  npc: 'tove',
  openers: [
    { when: { notFlag: 'met.tove' }, node: 'intro' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "You came up in the cage too, didn't you? Not long ago. You've still got the look, like you're listening for something.",
        "I'm Tove. Everything's so bright after the dark. I keep wanting to sit down.",
      ],
      replies: [
        { text: "Sit down, then. You're safe here.", next: 'end', effects: met },
        { text: 'It gets quieter. I promise.', next: 'end', effects: met },
        { text: 'What do you remember?', next: 'remember', effects: met },
      ],
    },
    remember: {
      lines: ["The dark. The chains. Then sky, all at once. That's everything."],
      replies: [
        { text: "That's all any of us had.", next: 'end' },
        { text: "It's enough to start with.", next: 'end' },
      ],
    },
    evening: {
      lines: ["I like the fire best. It's the one time of day nobody asks me if I'm all right."],
      replies: [
        { text: "Then I won't ask.", next: 'end' },
        { text: 'Mind if I sit?', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["Sorry, Tamsin's got me on the pots. If I stop, they boil over."],
      replies: [
        { text: 'Later, then.', next: 'end' },
        { text: 'Need a hand?', next: 'pots' },
        meal,
      ],
    },
    known: {
      lines: ["Oh, it's you. Good. You're the one face here I'm sure of."],
      replies: [
        { text: 'How are you settling in?', next: 'huts' },
        { text: "I'll let you get on.", next: 'end' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ['Can I ask you something? Did it ever stop feeling like a dream? Being here?'],
      replies: [
        { text: 'It did, after a while.', next: 'end' },
        { text: 'Not yet.', next: 'notYet' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["You were the first person here to talk to me properly. I won't forget that. I don't think I could."],
      replies: [
        { text: "You'd have done the same.", next: 'end' },
        { text: 'Neither will I.', next: 'end' },
        story,
        meal,
      ],
    },
    pots: {
      lines: ["Thank you, but she'd only say I was dodging."],
      replies: [
        { text: 'Fair enough.', next: 'end' },
        { text: "I'll come back.", next: 'end' },
      ],
    },
    huts: {
      lines: ['Slowly. I keep getting lost between the huts. They all look the same in the dark.'],
      replies: [
        { text: "You'll learn them.", next: 'end' },
        { text: 'Count them from the cookhouse.', next: 'end' },
      ],
    },
    notYet: {
      lines: ["Oh. Good. I mean, not good. But I'm glad it isn't only me."],
      replies: [
        { text: "It isn't only you.", next: 'end' },
        { text: 'We can be strange together.', next: 'end' },
      ],
    },
    fed: {
      lines: ["For me? I've carried bowls all day and nobody's handed me one."],
      replies: [
        { text: 'Sit and eat it.', next: 'end' },
        { text: "You've earned it.", next: 'end' },
      ],
    },
    word: {
      lines: [
        "You noticed. I didn't think anyone had.",
        "When the hatch opened I had a word in my mouth, like I'd been saying it over and over in the dark the whole way up.",
        "It isn't a name. I don't think it's a name. It isn't anything here either. I've listened.",
        "I say it to myself before I sleep, so I don't lose it. I'm not ready to say it out loud. It might stop being mine.",
      ],
      replies: [
        { text: 'Keep it as long as you need.', next: 'end', effects: step1 },
        { text: "When you're ready, I'll listen.", next: 'end', effects: step1 },
      ],
    },
  },
  // From the day she comes up: four, in place of the six.
  everyday: [
    { text: "Tamsin's teaching me the pots. She talks the whole time. I know everyone's business now.", when: { days: [18, 24] } },
    { text: 'I dreamed about the cage again. Going up and up, and never stopping. Silly.', when: { days: [18, 24] } },
    { text: "I found my way to the healer's without asking today. It's the small things.", when: { days: [25, Infinity] } },
    { text: 'Kit counts us all in at dusk, out loud. I like being part of the count now.', when: { days: [25, Infinity] } },
  ],
  storyTopics: [
    { step: 2, topic: 'the word' },
    { step: 3, topic: 'who greeted her' },
    { step: 4, topic: 'settling in' },
  ],
};
