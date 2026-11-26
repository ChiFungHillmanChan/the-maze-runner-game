import type { Effect, Reply, Script } from '../talk';

// Wren, the farmer's hand and one of the whisperers (spec §6.2; §7, beats 9 and 12): dry, watchful, and kinder than
// she sounds; she notices more than she says. Caught at a meeting she sends you off with one dry line (ruling P2-R19);
// caught creeping up, she is cold for two days. She never says what the three of them keep. Her story starts with the
// jar of buttons she keeps, one for everyone who came up in the cage.

const met: Effect[] = [{ flag: 'met.wren' }, { trust: 'intro' }];
const step1: Effect[] = [{ flag: 'story.wren.1' }, { trust: 'storyStep' }];
const meal: Reply = { text: 'I brought you something to eat.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] };
const story: Reply = { text: 'Someone said you keep a jar of buttons. Is that true?', when: { notFlag: 'story.wren.1' }, next: 'buttons' };

export const WREN: Script = {
  npc: 'wren',
  openers: [
    { when: { notFlag: 'met.wren' }, node: 'intro' },
    { when: { within: { flag: 'spied.wren', days: 2 } }, node: 'cold' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "So you're the new one. I'm Wren. I work the fields with Bram, and I don't talk while I'm sowing.",
        'Bram does enough talking for the both of us. And for the beans.',
        "Welcome. I do mean it, even if I don't sound it.",
      ],
      replies: [
        { text: 'Thank you, Wren.', next: 'end', effects: met },
        { text: 'Have you been here long?', next: 'long', effects: met },
        { text: 'Can I help in the fields?', next: 'fields', effects: met },
      ],
    },
    long: {
      lines: ['Long enough to stop counting the days. I count other things instead.'],
      replies: [
        { text: 'What things?', next: 'things' },
        { text: "I'm sure I'll lose count too.", next: 'end' },
      ],
    },
    things: {
      lines: ['Oh, this and that. Ask me again when I know you better.'],
      replies: [
        { text: 'I will.', next: 'end' },
        { text: 'Fair enough.', next: 'end' },
      ],
    },
    fields: {
      lines: ["If the board says so. Bram will show you. Don't step on the rows."],
      replies: [
        { text: "I'll be careful.", next: 'end' },
        { text: 'Which ones are the rows?', next: 'end' },
      ],
    },
    cold: {
      lines: ["You came up on us low and quiet. I'd sooner you'd walked over and said hello like a person."],
      replies: [
        { text: "I'm sorry, Wren.", next: 'end' },
        { text: 'Would you have said hello back?', next: 'hello' },
      ],
    },
    hello: {
      lines: ["Maybe. We'll not know now, will we?"],
      replies: [
        { text: 'I suppose not.', next: 'end' },
        { text: 'Next time, then.', next: 'end' },
      ],
    },
    evening: {
      lines: ["Sit, if you're sitting. I'm only resting my eyes."],
      replies: [
        { text: "I'll sit.", next: 'end' },
        { text: 'Goodnight, Wren.', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["Not now. I've seeds to sort."],
      replies: [
        { text: 'Sorry.', next: 'end' },
        { text: 'Can I help sort them?', next: 'seeds' },
        meal,
      ],
    },
    known: {
      lines: ["You're settling. I can tell. You've stopped standing in the middle of the paths."],
      replies: [
        { text: "I'm trying.", next: 'end' },
        { text: 'What gave it away?', next: 'gave' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["I'll tell you something for nothing. People here notice more than they let on. Me most of all."],
      replies: [
        { text: 'What have you noticed?', next: 'noticed' },
        { text: "I'll remember that.", next: 'end' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["You're good company. I don't say that lightly, and I won't say it twice."],
      replies: [
        { text: "Then I'll remember it.", next: 'end' },
        { text: 'Are you all right, Wren?', next: 'keeping' },
        story,
        meal,
      ],
    },
    seeds: {
      lines: ["No. You'd mix them up. Everyone does, the first time."],
      replies: [
        { text: 'Another day, then.', next: 'end' },
        { text: "I'll leave you to it.", next: 'end' },
      ],
    },
    gave: {
      lines: ["You look where you're going now, instead of up at the walls."],
      replies: [
        { text: "They're hard not to look at.", next: 'end' },
        { text: "I hadn't noticed.", next: 'end' },
      ],
    },
    noticed: {
      lines: ["That you're kind when you think nobody's looking. Don't let it go to your head."],
      replies: [
        { text: "I won't.", next: 'end' },
        { text: 'You were looking, then.', next: 'end' },
      ],
    },
    keeping: {
      lines: ["Tired, that's all. Tired of keeping things. Never you mind."],
      replies: [
        { text: "I'm here if you want to put them down.", next: 'end' },
        { text: "I won't pry.", next: 'end' },
      ],
    },
    fed: {
      lines: ['Well. Somebody raised you right, wherever it was.'],
      replies: [
        { text: "Eat it while it's hot.", next: 'end' },
        { text: 'I hope so.', next: 'end' },
      ],
    },
    buttons: {
      lines: [
        'Whoever told you talks too much. But yes.',
        'One button for everyone who has come up in the cage. I cut it off whatever came up with them. A sleeve, a cuff, a sack.',
        "Yours is in there. Brown, with a chip out of the edge. It came off the sack that rode up with you.",
        "Some of them are for people who aren't here any more. I don't take those out. Somebody ought to remember them.",
      ],
      replies: [
        { text: 'Thank you for keeping mine.', next: 'end', effects: step1 },
        { text: 'Could I see the jar some day?', next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    { text: "Walk between the rows, not on them. Bram won't tell you. I will.", when: { days: [1, 3] } },
    { text: "You'll want to sleep all the time, the first days. Let yourself.", when: { days: [1, 3] } },
    { text: "You've a bit of colour in your face now. The sun's found you.", when: { days: [4, 8] } },
    { text: "Bram says you've a good hand for tilling. Don't let him make a farmer of you.", when: { days: [4, 8] } },
    { text: "The beans are up again. Every year I'm surprised. If there are years, here.", when: { days: [9, Infinity] } },
    { text: "I've stopped counting the days. Rook counts them for all of us, poor man.", when: { days: [9, Infinity] } },
  ],
  caught: ["That's enough for one day.", 'Go on with you. Nothing to see.'],
  storyTopics: [
    { step: 2, topic: 'what they found' },
    { step: 3, topic: 'why they hide it' },
    { step: 4, topic: 'what she wants' },
  ],
};
