import type { Effect, Script } from '../talk';

// Bram, the farmer and woodcutter (spec §6.2): friendly, and he talks while he works; his trust comes from working
// beside him. The common set, with three lines of work chatter for a day the board puts you with him, in place of the
// one duty line. They fit the fields and the forest alike, since he farms on odd days and fells on even ones. His
// story starts with the seed he keeps in his pocket.

const met: Effect[] = [{ flag: 'met.bram' }, { trust: 'intro' }];
const step1: Effect[] = [{ flag: 'story.bram.1' }, { trust: 'storyStep' }];
const meal = { text: 'I brought you a bowl.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: "What's that you keep in your pocket?", when: { notFlag: 'story.bram.1' }, next: 'seed' };

export const BRAM: Script = {
  npc: 'bram',
  openers: [
    { when: { notFlag: 'met.bram' }, node: 'intro' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        'Somebody new! Word goes round this place faster than smoke. Come here, let me have a look at you.',
        "Bram. I grow what we eat and I cut what we burn. If you've a strong back, you'll be seeing a lot of me.",
      ],
      replies: [
        { text: 'What do you grow?', next: 'grow', effects: met },
        { text: 'Do you need a hand?', next: 'hand', effects: met },
        { text: 'Good to meet you, Bram.', next: 'end', effects: met },
      ],
    },
    grow: {
      lines: ["Whatever comes up in the cage as seed. Beans, roots, a grain I've no name for. It all grows, if you're patient with it."],
      replies: [
        { text: "I'm patient.", next: 'end' },
        { text: "And if it doesn't grow?", next: 'doesnt' },
      ],
    },
    doesnt: {
      lines: ['Then you dig it over and try again. The ground forgives you. It always has, for me.'],
      replies: [
        { text: "That's a nice way to think.", next: 'end' },
        { text: 'I hope it forgives me too.', next: 'end' },
      ],
    },
    hand: {
      lines: ["Always. Read the duty board in the morning. Some days it'll put you with me, and I'll be glad of the company."],
      replies: [
        { text: "I'll read it every morning.", next: 'end' },
        { text: 'See you in the fields, then.', next: 'end' },
      ],
    },
    evening: {
      lines: ['Best part of the day, this. Sore hands, a warm fire, and nobody asking me to dig anything.'],
      replies: [
        { text: "You've earned it.", next: 'end' },
        { text: 'Same again tomorrow?', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["Sorry, I'm all thumbs today. Come back when I've got a minute, eh?"],
      replies: [
        { text: 'Sure.', next: 'end' },
        { text: 'Can I help?', next: 'hand' },
        meal,
      ],
    },
    known: {
      lines: ["You've got the look of someone thinking too hard. Dig something. It helps."],
      replies: [
        { text: 'Does it really help?', next: 'dig' },
        { text: 'Maybe later.', next: 'end' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["Come out to the forest edge with me some time. I'll show you which trees give the good resin."],
      replies: [
        { text: "I'd like that.", next: 'end' },
        { text: "What's resin for?", next: 'resin' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["You're the best help I've had in a long while. Don't tell the others. Actually, no, do tell them."],
      replies: [
        { text: "I'll tell everyone.", next: 'end' },
        { text: "You're easy to work with.", next: 'end' },
        story,
        meal,
      ],
    },
    dig: {
      lines: ["Every time. The ground doesn't care what you can't remember. It just wants turning."],
      replies: [
        { text: "I'll try it.", next: 'end' },
        { text: 'You make it sound simple.', next: 'end' },
      ],
    },
    resin: {
      lines: ['Burns hot and slow. Seals a leak. Sticks a handle back on. Half this place is held together with it.'],
      replies: [
        { text: 'Show me, then.', next: 'end' },
        { text: 'Only half?', next: 'end' },
      ],
    },
    fed: {
      lines: ["Oh, now that's kind. I'll not say no. I never say no, ask Tamsin."],
      replies: [
        { text: 'Eat up.', next: 'end' },
        { text: 'She did mention it.', next: 'end' },
      ],
    },
    seed: {
      lines: [
        'This? A seed. Dried out now. Here, have a look. Careful with it.',
        'It was the first thing I planted here. When it came up, the leaves were a colour I had never seen. Not green. Something like dusk.',
        "I don't remember anything from before. Nobody does. But I was sure, sure as anything, I'd never seen that colour.",
        'So I kept one of its seeds. Some days I just hold it while I work. Daft, eh?',
      ],
      replies: [
        { text: 'Not daft at all.', next: 'end', effects: step1 },
        { text: 'Have you planted another?', next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    // Work chatter, on a day the board puts you with him, in the fields or the forest.
    { text: 'Grab the other end, would you? There. See? Everything takes half as long with two.', when: { dutyToday: true } },
    { text: "I talk while I work. Can't help it. You don't have to answer. Most people don't.", when: { dutyToday: true } },
    { text: "Steady pace, that's the trick. Rush it and you're done by noon and no use to anyone by supper.", when: { dutyToday: true } },
    { text: "First days are the worst. After that it's just days. Good ones, mostly.", when: { days: [1, 3] } },
    { text: "Try the beans when they come in. Best thing we grow, and I'm not boasting. Much.", when: { days: [1, 3] } },
    { text: "You've got dirt under your nails now. Suits you. Means you belong somewhere.", when: { days: [4, 8] } },
    { text: "Rain's coming, I can smell it. Or I'm wrong. I'm wrong a lot about rain.", when: { days: [4, 8] } },
    { text: "You've been here long enough to have a favourite field. Everyone does. Mine's the far one.", when: { days: [9, Infinity] } },
    { text: "Some mornings the forest's so quiet you'd think the walls weren't there at all.", when: { days: [9, Infinity] } },
  ],
  storyTopics: [
    { step: 2, topic: 'why it matters' },
    { step: 3, topic: "the forest's oldest tree" },
    { step: 4, topic: 'resin and fire' },
  ],
};
