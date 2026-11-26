import type { Effect, Script } from '../talk';

// Ewan, the builder (spec §6.2): practical, few words; every line he says is 60 characters at most. He makes your
// tools. The common set, plus the once he tells you he has sharpened them (from level 2, when his special does it:
// ruling C11). His story starts with something under a cloth in the workshop that he won't show you yet.

const met: Effect[] = [{ flag: 'met.ewan' }, { trust: 'intro' }];
const tools: Effect[] = [{ flag: 'ewan.tools' }];
const step1: Effect[] = [{ flag: 'story.ewan.1' }, { trust: 'storyStep' }];
const meal = { text: 'I brought you something to eat.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: "What's under the cloth in the workshop?", when: { notFlag: 'story.ewan.1' }, next: 'cloth' };

export const EWAN: Script = {
  npc: 'ewan',
  openers: [
    { when: { notFlag: 'met.ewan' }, node: 'intro' },
    { when: { trust: [2, 3], notFlag: 'ewan.tools' }, node: 'sharpened' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: ['Ewan. I build things. Mend them, mostly.', "You'll break something soon. Bring it to me."],
      replies: [
        { text: 'What do you build?', next: 'build', effects: met },
        { text: "I'm not that clumsy.", next: 'clumsy', effects: met },
        { text: 'Thanks, Ewan.', next: 'end', effects: met },
      ],
    },
    build: {
      lines: ["Doors. Beds. Handles. Whatever's broken."],
      replies: [
        { text: 'Sounds like a lot.', next: 'end' },
        { text: "I'll try not to add to it.", next: 'end' },
      ],
    },
    clumsy: {
      lines: ['Everyone is, here. The tools are old.'],
      replies: [
        { text: 'Fair enough.', next: 'end' },
        { text: "I'll be careful with them.", next: 'end' },
      ],
    },
    // Once: his special has made every job take fewer strokes.
    sharpened: {
      lines: ['Your tools. I sharpened them.', "Less work for you now. Don't thank me."],
      replies: [
        { text: 'Thank you.', next: 'thanked', effects: tools },
        { text: 'When did you do that?', next: 'when', effects: tools },
        { text: "I'll look after them.", next: 'end', effects: tools },
      ],
    },
    thanked: {
      lines: ['I said not to.'],
      replies: [
        { text: 'Too late.', next: 'end' },
        { text: 'Sorry.', next: 'end' },
      ],
    },
    when: {
      lines: ["While you slept. I don't, much."],
      replies: [
        { text: 'You should try it some time.', next: 'end' },
        { text: "I'm glad you did.", next: 'end' },
      ],
    },
    evening: {
      lines: ["Sit. Don't talk. Fire's good tonight."],
      replies: [
        { text: 'Fine by me.', next: 'end' },
        { text: 'It is.', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ['Busy. Make it quick.'],
      replies: [
        { text: 'Never mind.', next: 'end' },
        { text: 'Can I help?', next: 'help' },
        meal,
      ],
    },
    known: {
      lines: ['You again. Something broken?'],
      replies: [
        { text: 'Just saying hello.', next: 'end' },
        { text: 'What are you making?', next: 'making' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ['You work clean. I like that.'],
      replies: [
        { text: 'Thanks, Ewan.', next: 'end' },
        { text: 'Teach me something?', next: 'teach' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["Sit, if you want. You don't have to talk."],
      replies: [
        { text: "I won't, then.", next: 'end' },
        { text: 'You talk more than you used to.', next: 'more' },
        story,
        meal,
      ],
    },
    help: {
      lines: ['Hold this. Steady. Good. That helped.'],
      replies: [
        { text: 'Anything else?', next: 'end' },
        { text: 'Any time.', next: 'end' },
      ],
    },
    making: {
      lines: ['Something useful. Ask me when it works.'],
      replies: [
        { text: 'I will.', next: 'end' },
        { text: 'Fair.', next: 'end' },
      ],
    },
    teach: {
      lines: ['Measure twice. Cut once. That covers most of it.'],
      replies: [
        { text: 'And the rest?', next: 'end' },
        { text: "I'll remember.", next: 'end' },
      ],
    },
    more: {
      lines: ['Only to you.'],
      replies: [
        { text: "I'll take that.", next: 'end' },
        { text: 'Lucky me.', next: 'end' },
      ],
    },
    fed: {
      lines: ['Hm. Thanks. Forgot to eat.'],
      replies: [
        { text: 'I could tell.', next: 'end' },
        { text: 'Eat, then.', next: 'end' },
      ],
    },
    cloth: {
      lines: [
        'Nothing. Leave it.',
        "It's not finished. That's all.",
        'I work on it at night. A bit at a time.',
        'When it is done, you can see it. Not before.',
      ],
      replies: [
        { text: 'I can wait.', next: 'end', effects: step1 },
        { text: "I won't look. I promise.", next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    { text: "With me today. Hold it steady. Don't talk.", when: { dutyToday: true } },
    { text: 'Mind the door. It sticks.', when: { days: [1, 3] } },
    { text: "New hands. Soft. That'll change.", when: { days: [1, 3] } },
    { text: 'You have calluses now. Good.', when: { days: [4, 8] } },
    { text: 'You lift with your legs now. Good.', when: { days: [4, 8] } },
    { text: "You're one of the ones who stays. I can tell.", when: { days: [9, Infinity] } },
    { text: 'Still good timber in the forest. Not for ever.', when: { days: [9, Infinity] } },
  ],
  storyTopics: [
    { step: 2, topic: 'what it is' },
    { step: 3, topic: 'who it was for' },
    { step: 4, topic: 'finishing it' },
  ],
};
