import type { Effect, Reply, Script } from '../talk';

// Arlo, the herder's hand, who comes up in the cage on day 34 (spec §6.6, ruling C9): anxious, apologetic and
// careful, afraid of losing what he has only just learned. The newcomer greets him, as with Tove. His day lines start
// the day he comes up, four in place of the six. His story starts with the pebbles he moves from one pocket to the
// other each night, one for every name and face he is afraid to lose (ruling P2-R45: a keepsake, nothing written on his
// skin, and no tally of days, which is Rook's).

const met: Effect[] = [{ flag: 'met.arlo' }, { trust: 'intro' }];
const step1: Effect[] = [{ flag: 'story.arlo.1' }, { trust: 'storyStep' }];
const meal: Reply = { text: 'I brought you something to eat.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] };
// Two days after you meet him, so there have been nights to move the pebbles over (ruling P2-R34).
const story: Reply = {
  text: 'Why do you keep pebbles in your pockets?',
  when: { notFlag: 'story.arlo.1', since: { flag: 'met.arlo', days: 2 } },
  next: 'pebbles',
};

export const ARLO: Script = {
  npc: 'arlo',
  openers: [
    { when: { notFlag: 'met.arlo' }, node: 'intro' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        'Sorry, what day is it? Someone told me, and it went straight out of my head.',
        "I'm Arlo. They say you came up in the cage yourself, not long ago. You don't look it. You look like you know where everything is.",
      ],
      replies: [
        { text: "You'll learn it all quickly.", next: 'end', effects: met },
        { text: "It's the same day it was this morning.", next: 'today', effects: met },
        { text: 'What do you remember?', next: 'remember', effects: met },
      ],
    },
    today: {
      lines: ["Right. Yes. Good. I'll hang on to that."],
      replies: [
        { text: 'Good idea.', next: 'end' },
        { text: "You're welcome.", next: 'end' },
      ],
    },
    remember: {
      lines: ["A smell like rain on hot stone. That's all. Is that strange?"],
      replies: [
        { text: 'Not strange at all.', next: 'end' },
        { text: "It's more than I had.", next: 'end' },
      ],
    },
    evening: {
      lines: ['Is it still the same day? It feels like it ought to be tomorrow by now.'],
      replies: [
        { text: 'Still today, for a little while.', next: 'end' },
        { text: 'Get some sleep, Arlo.', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["Sorry, Fen's watching. I'm meant to be counting the goats."],
      replies: [
        { text: 'How many are there?', next: 'goats' },
        { text: "I'll leave you to it.", next: 'end' },
        meal,
      ],
    },
    known: {
      lines: ["Oh, good. Someone who knows what they're doing."],
      replies: [
        { text: "I'm not sure I do.", next: 'notSure' },
        { text: "How's Fen treating you?", next: 'fen' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["You don't mind me asking things twice. Most people do. They're polite about it, but they do."],
      replies: [
        { text: 'Ask as often as you like.', next: 'end' },
        { text: 'Why do you ask twice?', next: 'twice' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["There's a pebble in my left pocket for you now. So I don't lose you. I hope that's all right."],
      replies: [
        { text: 'Of course it is.', next: 'end' },
        { text: "I'm not going anywhere.", next: 'end' },
        story,
        meal,
      ],
    },
    goats: {
      lines: ['Five. I think. They keep moving.'],
      replies: [
        { text: 'Start again from the gate.', next: 'end' },
        { text: 'Good luck.', next: 'end' },
      ],
    },
    notSure: {
      lines: ["You look like you do. That's half of it, isn't it?"],
      replies: [
        { text: 'Maybe it is.', next: 'end' },
        { text: "Then we'll both look like it.", next: 'end' },
      ],
    },
    fen: {
      lines: ["She's said nine words to me. I counted. Three of them were 'not like that'."],
      replies: [
        { text: "She'll warm up.", next: 'end' },
        { text: 'She was the same with me, at first.', next: 'end' },
      ],
    },
    twice: {
      lines: ["In case the answer's changed. Things change here. Haven't you noticed?"],
      replies: [
        { text: 'I have.', next: 'end' },
        { text: 'Not the important things.', next: 'end' },
      ],
    },
    fed: {
      lines: ['Is this supper? Have I had supper? Thank you, either way.'],
      replies: [
        { text: 'This is supper.', next: 'end' },
        { text: "Eat it and you'll know.", next: 'end' },
      ],
    },
    pebbles: {
      lines: [
        'These? Please don\'t laugh. One for every name and face I\'m afraid of losing. They start in my left pocket.',
        "The day I came up, someone told me their name, and it was gone before they'd finished. So I picked a stone up off the path and said the name over it, and it stayed.",
        "Every night I take them out one at a time, say what each one is for, and move it to the other pocket. If I can't say, it's only a stone, and I've lost whatever it was.",
        "If I lose the names, I think I'll lose the rest of me with them. Whatever's left. It isn't much of a plan. It's the only one I've got.",
      ],
      replies: [
        { text: "It's a good plan.", next: 'end', effects: step1 },
        { text: 'Ask me whenever you forget.', next: 'end', effects: step1 },
      ],
    },
  },
  // From the day he comes up: four, in place of the six. In turn by day, day 34 takes the second of the first pair: the
  // one that needs no night here behind it (ruling P2-R34).
  everyday: [
    { text: 'The goats know me now. One does, anyway. It bit me, but I think kindly.', when: { days: [34, 40] } },
    { text: "What day is it? Don't tell me. I had it a moment ago. It's in one of my pockets.", when: { days: [34, 40] } },
    { text: 'Fen let me feed the goats on my own today. She watched the whole time, but still.', when: { days: [41, Infinity] } },
    { text: "I've stopped asking the day quite so often. Every other hour now. That's progress.", when: { days: [41, Infinity] } },
  ],
  storyTopics: [
    { step: 2, topic: 'the first name he lost' },
    { step: 3, topic: 'what he forgot' },
    { step: 4, topic: 'staying' },
  ],
};
