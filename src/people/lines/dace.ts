import type { Effect, Reply, Script } from '../talk';

// Dace, the woodcutter's hand and one of the whisperers (spec §6.2; §7, beats 9 and 12): terse and guarded, and he
// would rather you did not follow him about. Caught at a meeting he says one curt thing and walks off (ruling P2-R19);
// caught creeping up, he is cold for two days. He never says what the three of them keep. His story starts with a burn
// on his hand.

const met: Effect[] = [{ flag: 'met.dace' }, { trust: 'intro' }];
const step1: Effect[] = [{ flag: 'story.dace.1' }, { trust: 'storyStep' }];
const meal: Reply = { text: 'I brought you something to eat.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] };
const story: Reply = { text: 'How did you burn your hand?', when: { notFlag: 'story.dace.1' }, next: 'burn' };

export const DACE: Script = {
  npc: 'dace',
  openers: [
    { when: { notFlag: 'met.dace' }, node: 'intro' },
    { when: { within: { flag: 'spied.dace', days: 2 } }, node: 'cold' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        'Dace. I work the trees with Bram.',
        "You'll want to know everyone. That's fine. Just don't follow me about.",
        "I like my own company. That's all it is.",
      ],
      replies: [
        { text: 'Good to meet you, Dace.', next: 'end', effects: met },
        { text: 'Why would I follow you?', next: 'follow', effects: met },
        { text: 'Can I help with the trees?', next: 'trees', effects: met },
      ],
    },
    follow: {
      lines: ["People get bored here. They start watching each other. Don't."],
      replies: [
        { text: 'All right.', next: 'end' },
        { text: "I wasn't going to.", next: 'end' },
      ],
    },
    trees: {
      lines: ['Ask the board. It decides who swings an axe.'],
      replies: [
        { text: 'I will.', next: 'end' },
        { text: 'Fair enough.', next: 'end' },
      ],
    },
    cold: {
      lines: ["I saw you creeping about. Don't do it again."],
      replies: [
        { text: "I wasn't spying.", next: 'end' },
        { text: "It won't happen again.", next: 'end' },
      ],
    },
    evening: {
      lines: ["Fire's for sitting. Not for talking."],
      replies: [
        { text: "Then I'll sit.", next: 'end' },
        { text: 'Goodnight, Dace.', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ['Busy.'],
      replies: [
        { text: 'Sorry.', next: 'end' },
        { text: 'Doing what?', next: 'work' },
        meal,
      ],
    },
    known: {
      lines: ["You're still about, then."],
      replies: [
        { text: 'Still about.', next: 'end' },
        { text: 'How are the trees?', next: 'minds' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["You're all right. You don't ask too much. Keep it that way."],
      replies: [
        { text: "I'll try.", next: 'end' },
        { text: 'And if I did?', next: 'ask' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["I don't trust easily. You know that. But I'd trust you with an axe. That's something, from me."],
      replies: [
        { text: 'That means a lot.', next: 'end' },
        { text: 'Only an axe?', next: 'forNow' },
        story,
        meal,
      ],
    },
    work: {
      lines: ['Work. Like you should be.'],
      replies: [
        { text: "I'm going.", next: 'end' },
        { text: 'Charming.', next: 'end' },
      ],
    },
    minds: {
      lines: ["Standing. Bram minds every one we fell, you know. Not where you'd see it."],
      replies: [
        { text: "I didn't know that.", next: 'end' },
        { text: 'And you?', next: 'end' },
      ],
    },
    ask: {
      lines: ["I'd stop talking to you. And I've only just started."],
      replies: [
        { text: "Then I won't.", next: 'end' },
        { text: "I'll take my chances.", next: 'end' },
      ],
    },
    forNow: {
      lines: ['For now.'],
      replies: [
        { text: "I'll take it.", next: 'end' },
        { text: "Then I'll earn the rest.", next: 'end' },
      ],
    },
    fed: {
      lines: ["Hm. Thanks. I'll eat it when nobody's watching."],
      replies: [
        { text: 'Enjoy it.', next: 'end' },
        { text: "Nobody's watching.", next: 'end' },
      ],
    },
    burn: {
      lines: [
        'This? The cookhouse. I grabbed a pot by the handle after it had sat on the coals.',
        "Stupid thing to do. It doesn't hurt now. Pulls a bit when it's cold.",
        "Don't go asking Tamsin about it. She'll only fuss.",
        "That's all it is. A pot. Stop looking at it.",
      ],
      replies: [
        { text: 'If you say so.', next: 'end', effects: step1 },
        { text: 'It looks worse than a pot.', next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    { text: 'Stay out from under the trees when Bram is felling. He shouts once. Once.', when: { days: [1, 3] } },
    { text: "You'll find your feet, or you won't. Either way, mind the axe.", when: { days: [1, 3] } },
    { text: "You've stopped gawping at everything. Good.", when: { days: [4, 8] } },
    { text: 'Bram says you work hard. Bram says that about everyone.', when: { days: [4, 8] } },
    { text: "Long day. They're all long days.", when: { days: [9, Infinity] } },
    { text: 'Fewer trees every week. One day we run out, and then what?', when: { days: [9, Infinity] } },
  ],
  caught: ["Move along. We're done here.", "Haven't you got work to do?"],
  storyTopics: [
    { step: 2, topic: 'what they found' },
    { step: 3, topic: 'why they hide it' },
    { step: 4, topic: 'what he wants' },
  ],
};
