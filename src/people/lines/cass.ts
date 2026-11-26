import type { Effect, Reply, Script } from '../talk';

// Cass, a runner (spec §6.2): quiet, steady, the best at reading the walls; she runs the far zones. Few words, and she
// listens more than she talks. Her story starts with the tune she hums, which is the walls'.

const met: Effect[] = [{ flag: 'met.cass' }, { trust: 'intro' }];
const step1: Effect[] = [{ flag: 'story.cass.1' }, { trust: 'storyStep' }];
const meal: Reply = { text: 'I brought you something to eat.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] };
const story: Reply = { text: "What's that tune you hum on your way to the gate?", when: { notFlag: 'story.cass.1' }, next: 'hum' };

export const CASS: Script = {
  npc: 'cass',
  openers: [
    { when: { notFlag: 'met.cass' }, node: 'intro' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "You're the new one.",
        "I'm Cass. I run the far side, out past where the others like to go.",
        "You'll have a lot of questions. Ask them slowly. I'm not going anywhere till morning.",
      ],
      replies: [
        { text: "What's the far side like?", next: 'far', effects: met },
        { text: 'Why are you so quiet?', next: 'quiet', effects: met },
        { text: "I'll leave you be.", next: 'end', effects: met },
      ],
    },
    far: {
      lines: ['Long. The walls out there are older, I think. They move slower, and they grumble about it.'],
      replies: [
        { text: 'It sounds lonely.', next: 'end' },
        { text: "I'd like to hear them one day.", next: 'end' },
      ],
    },
    quiet: {
      lines: ["Somebody has to listen. There's plenty of talking here already."],
      replies: [
        { text: 'Fair enough.', next: 'end' },
        { text: "I'll talk less, then.", next: 'end' },
      ],
    },
    evening: {
      lines: ["Sit, if you want. Only don't talk for a bit. The walls will start soon, and I like to hear them go."],
      replies: [
        { text: "I'll sit quietly.", next: 'end' },
        { text: "Doesn't it frighten you?", next: 'frighten' },
        meal,
      ],
    },
    wary: {
      lines: ["Not now. I'm listening."],
      replies: [
        { text: 'Sorry.', next: 'end' },
        { text: 'Listening to what?', next: 'listening' },
        meal,
      ],
    },
    known: {
      lines: ["You're learning where everything is. Good. It takes most people longer."],
      replies: [
        { text: 'What should I learn next?', next: 'shadows' },
        { text: "I'll let you rest.", next: 'end' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["You can stay. You're quiet when it matters. Most people aren't."],
      replies: [
        { text: 'Thank you.', next: 'end' },
        { text: 'Is something wrong?', next: 'loud' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["I don't say this to many people. I'm glad you're here. It's easier to listen with someone beside you."],
      replies: [
        { text: "I'll listen with you.", next: 'end' },
        { text: 'What do you hear?', next: 'song' },
        story,
        meal,
      ],
    },
    frighten: {
      lines: ["Every night. That's why I listen. Better to know where it's coming from."],
      replies: [
        { text: 'I never thought of it like that.', next: 'end' },
        { text: "Then I'll listen too.", next: 'end' },
      ],
    },
    listening: {
      lines: ['The walls. Always the walls. Come back later.'],
      replies: [
        { text: 'All right.', next: 'end' },
        { text: "I'll come back.", next: 'end' },
      ],
    },
    shadows: {
      lines: ["Where the shadows fall at noon. When nothing else tells you which way you're facing, they do."],
      replies: [
        { text: "I'll watch the shadows.", next: 'end' },
        { text: 'I hope I never need to.', next: 'end' },
      ],
    },
    loud: {
      lines: ["No. The walls were loud last night, that's all. Louder than I like."],
      replies: [
        { text: "Then I'm glad you're home.", next: 'end' },
        { text: 'Get some rest, Cass.', next: 'end' },
      ],
    },
    song: {
      lines: ["Something like a song. Don't laugh. Slow, and the same every night. Nearly the same."],
      replies: [
        { text: "I'm not laughing.", next: 'end' },
        { text: 'Nearly?', next: 'end' },
      ],
    },
    fed: {
      lines: ['Oh. Thank you. I never remember to eat after a run.'],
      replies: [
        { text: "Now you won't have to.", next: 'end' },
        { text: 'Eat it slowly.', next: 'end' },
      ],
    },
    hum: {
      lines: [
        "You heard that? It isn't really a tune. It's the walls.",
        'Every stretch of the maze grinds its own way when it moves. Low, low, high. A long one, then a stop.',
        "I hum it back to myself as I go. If I can hum it, I can find my way home. That's how I keep my routes.",
        "Mara thinks I hum to keep my nerve. I let her think so. It's simpler.",
      ],
      replies: [
        { text: "I won't tell Mara.", next: 'end', effects: step1 },
        { text: "I'd like to learn it one day.", next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    // How the walls sound before they move, once she trusts you a little: the third and fourth days after you met (the
    // window ruling P2-R11 gave Rook's word), since a plain level-1 line would hold from the intro on and leave the
    // bands nothing.
    {
      text: 'Stand by the gate as dusk ends. The stone gives a little tick, like ice on a pond, as the gates shut. Then the walls start to grind.',
      when: { trust: [1, 3], since: { flag: 'met.cass', days: 2 }, within: { flag: 'met.cass', days: 3 } },
    },
    { text: "Sit in the shade when you can. Nobody's legs work properly, the first few days.", when: { days: [1, 3] } },
    { text: "You're still finding your bearings. That's all right. We all had to, once.", when: { days: [1, 3] } },
    { text: 'You walk quieter now. I noticed.', when: { days: [4, 8] } },
    { text: 'The east wall was loud last night. Did you hear it? No? You will.', when: { days: [4, 8] } },
    { text: 'Some nights I dream the walls are still. I wake up and listen until I hear them.', when: { days: [9, Infinity] } },
    { text: "You don't fill every quiet with talk. I like that about you.", when: { days: [9, Infinity] } },
  ],
  storyTopics: [
    { step: 2, topic: "fearing she'll forget her own voice" },
    { step: 3, topic: 'teaching you the rhythm' },
    { step: 4, topic: 'what it means' },
  ],
};
