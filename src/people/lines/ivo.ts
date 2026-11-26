import type { Effect, Reply, Script } from '../talk';

// Ivo, a runner (spec §6.2): warm and reckless, the runner the newcomer can save (§7, beat 8). His day lines are
// jokes, one about the cookhouse. His story starts with the little stone animals he leaves on doorsteps.

const met: Effect[] = [{ flag: 'met.ivo' }, { trust: 'intro' }];
const step1: Effect[] = [{ flag: 'story.ivo.1' }, { trust: 'storyStep' }];
const meal: Reply = { text: 'I brought you a bowl from the cookhouse.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] };
const story: Reply = { text: 'What are you carving?', when: { notFlag: 'story.ivo.1' }, next: 'animals' };

export const IVO: Script = {
  npc: 'ivo',
  openers: [
    { when: { notFlag: 'met.ivo' }, node: 'intro' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "So you're the one who came up in the cage. Everyone's been pretending not to stare. I don't pretend.",
        "I'm Ivo. I'm a runner, which means I go out through the gates every morning and Rook worries until I'm back.",
        "He needn't. I always come back. Usually with all my fingers.",
      ],
      replies: [
        { text: "What's it like out there?", next: 'outThere', effects: met },
        { text: 'Do you always talk this much?', next: 'talker', effects: met },
        { text: 'Good to meet you, Ivo.', next: 'end', effects: met },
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
      lines: [
        "If anything ever happens to me out there, don't let them all go quiet and sad. Make them laugh instead.",
        "Nothing's going to happen. I'm just saying.",
      ],
      replies: [
        { text: "Nothing's going to happen to you.", next: 'end' },
        { text: 'Then be careful out there.', next: 'careful' },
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
        "There's a corner out east where the wall leans, like it's listening. I say good morning to it every time I pass.",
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
    animals: {
      lines: [
        'This? A hare. Or it will be. Some of the stone out there is soft enough to scratch with a nail, so I bring a pocketful home.',
        "I make little animals and leave them on doorsteps before anyone's up. A goat for Fen. An owl for Kit, up in her tower.",
        "Nobody's ever caught me at it. Half of them think it's Bram. I let them.",
        "You should see Fen's face when she finds one. She tries so hard to look cross.",
      ],
      replies: [
        { text: 'Is there one for me?', next: 'end', effects: step1 },
        { text: "I won't tell a soul.", next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    { text: "Rule nobody tells you: never get Bram started on turnips. You'll lose the whole morning.", when: { days: [1, 3] } },
    { text: "Nobody remembers anything when they come up. I didn't know I was funny. Still don't.", when: { days: [1, 3] } },
    { text: "Tamsin says the cookhouse stew has a secret. I think the secret is it's yesterday's.", when: { days: [4, 8] } },
    { text: "You've stopped looking at the walls like they bite. They don't. They just move. Rudely.", when: { days: [4, 8] } },
    { text: "Oren says I'm all mouth and no legs. I beat him home three days running. Mouth and legs.", when: { days: [9, Infinity] } },
    { text: 'I tried counting the stones in the gate wall. Got to forty and lost my place. Twice.', when: { days: [9, Infinity] } },
  ],
  storyTopics: [
    { step: 2, topic: 'the one for someone gone' },
    { step: 3, topic: 'asking you to keep one' },
    { step: 4, topic: 'after the rescue' },
  ],
};
