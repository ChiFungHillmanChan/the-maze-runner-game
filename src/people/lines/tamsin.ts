import type { Effect, Script } from '../talk';

// Tamsin, the cook (spec §6.2): she trades gossip for help in the kitchen, and knows who eats with whom. Her gossip is
// earned (rulings P2-R10, P2-R13, P2-R43): it comes only once her special has unlocked (special.tamsin, which a cook
// duty beside her does) and only on a day you have cooked with her (duty.tamsin keeps its latest day, so within 0 days
// is today): one piece of news per pot. Before that, a cook's day gives the duty line. Of the three who always eat apart
// she never says why. No line of it can go stale: nobody who may die is named. Gossip tells what people do at a meal, never where they stand: everyone
// eats in their own cast slot, so a line about places would be wrong on screen. Her story starts with a dish nobody
// else remembers.

const met: Effect[] = [{ flag: 'met.tamsin' }, { trust: 'intro' }];
const step1: Effect[] = [{ flag: 'story.tamsin.1' }, { trust: 'storyStep' }];
const meal = { text: 'I brought you a bowl of your own.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: "What's the dish you make that nobody else knows?", when: { notFlag: 'story.tamsin.1' }, next: 'dish' };

/** Her gossip: from level 1, once her special has unlocked, on a day you have cooked beside her. */
const gossip = { trust: [1, 3] as [1, 3], flag: 'special.tamsin', within: { flag: 'duty.tamsin', days: 0 } };

export const TAMSIN: Script = {
  npc: 'tamsin',
  openers: [
    { when: { notFlag: 'met.tamsin' }, node: 'intro' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "Don't touch the pot. Who are you? Oh. The new one. Of course you are, you've got the look.",
        "I'm Tamsin. I cook. Everyone eats what I make, and everyone talks while they eat, so I hear everything.",
        'Everything. Remember that.',
      ],
      replies: [
        { text: 'What do you hear?', next: 'hear', effects: met },
        { text: "What's for supper?", next: 'supper', effects: met },
        { text: "I'll stay out of your way.", next: 'end', effects: met },
      ],
    },
    hear: {
      lines: ["Oh, no. Nothing's free in my kitchen. Help me with a pot or two first, and then we'll see what I've heard."],
      replies: [
        { text: "That's fair.", next: 'end' },
        { text: "I'll think about it.", next: 'end' },
      ],
    },
    supper: {
      lines: ["Whatever came out of the ground today, and whatever Bram didn't eat on the way over."],
      replies: [
        { text: 'Sounds good.', next: 'end' },
        { text: 'Does he do that a lot?', next: 'end' },
      ],
    },
    evening: {
      lines: ["Pots scrubbed, fire's lit, and not one complaint about supper. I'm suspicious."],
      replies: [
        { text: 'Maybe it was good.', next: 'end' },
        { text: 'Give it time.', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["If you're not here to work, you're in the way. Pick one."],
      replies: [
        { text: "I'll work.", next: 'work' },
        { text: "I'll go.", next: 'end' },
        meal,
      ],
    },
    known: {
      lines: ["You chop like you're angry at it. Good. Angry is fast."],
      replies: [
        // Twins: off a kitchen day she keeps her gossip back; on one she has just given you the day's.
        { text: 'Heard anything good?', when: { dutyToday: false }, next: 'notToday' },
        { text: 'Anything else going round?', when: { dutyToday: true }, next: 'thatsAll' },
        { text: "I'll leave you to it.", next: 'end' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["You're good company in a kitchen. Quiet hands, open ears. I like that in a person."],
      replies: [
        { text: 'I like your kitchen.', next: 'end' },
        { text: 'Is that why you tell me things?', next: 'why' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["I've started saving you the crusty bit from the bottom of the pot. Don't tell anyone. There'd be a riot."],
      replies: [
        { text: 'Not a word from me.', next: 'end' },
        { text: "You're kind, under all that.", next: 'kind' },
        story,
        meal,
      ],
    },
    work: {
      lines: ['Then come when the board says cook, or come anyway. I never turn down a pair of hands.'],
      replies: [
        { text: 'I will.', next: 'end' },
        { text: 'Even mine?', next: 'end' },
      ],
    },
    notToday: {
      lines: ["Not out here. Ask me on a day you're in my kitchen. I talk better over a pot."],
      replies: [
        { text: "I'll hold you to that.", next: 'end' },
        { text: 'Fine. Be like that.', next: 'end' },
      ],
    },
    thatsAll: {
      lines: ["One piece of news per pot, and one pot a day. Come back the next time the board sends you to me."],
      replies: [
        { text: "I'll hold you to that.", next: 'end' },
        { text: 'You drive a hard bargain.', next: 'end' },
      ],
    },
    why: {
      lines: ["I tell you things because you don't pass them on. Don't start."],
      replies: [
        { text: "I won't.", next: 'end' },
        { text: 'Who would I tell?', next: 'end' },
      ],
    },
    kind: {
      lines: ["Say that where anyone can hear and you'll be eating raw roots for a week."],
      replies: [
        { text: 'Understood.', next: 'end' },
        { text: 'Worth it.', next: 'end' },
      ],
    },
    fed: {
      lines: ["Feeding the cook? Nobody's ever done that. Sit down before I start liking you."],
      replies: [
        { text: 'Too late.', next: 'end' },
        { text: 'Enjoy it.', next: 'end' },
      ],
    },
    dish: {
      lines: [
        "So somebody told you. It's a stew. Roots and beans and a bitter leaf, cooked down slow, with something sweet at the end.",
        'I made it my first week here without thinking. My hands just knew it. Nobody had ever tasted anything like it.',
        'We all came up with nothing. No names, no faces, nothing. But I had that.',
        "And some nights I lie awake and think: what if it isn't mine? What if I'm remembering someone else's kitchen?",
      ],
      replies: [
        { text: "It's yours now, wherever it came from.", next: 'end', effects: step1 },
        { text: 'Would you make it for me one day?', next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    // Kitchen gossip, earned: who eats with whom.
    { text: 'Rook takes the smallest bowl and says he is full. Juno tips a ladle into it when he turns his head. He has never noticed.', when: gossip },
    { text: "Oren won't lift his spoon until Mara has lifted hers. Then he has to finish first. Every meal. She has no idea it's a race.", when: gossip },
    { text: "Dace, Lio and Wren keep to themselves at every meal. Not a word for anyone else, and only a low one for each other. Don't ask me why.", when: gossip },
    { text: "Sol eats without a word, and nobody tries to get one out of him any more. Nobody was ever told not to. They just stopped.", when: gossip },
    // A cook's day with her, before her gossip is earned.
    { text: "You're mine today. Wash your hands, then chop. Small pieces. Smaller than that.", when: { dutyToday: true } },
    { text: "You eat like you've never seen food. Slow down. It isn't going anywhere.", when: { days: [1, 3] } },
    { text: 'Everyone here has an opinion on my cooking. Have one too. Keep it to yourself.', when: { days: [1, 3] } },
    { text: 'You eat like one of us now. Elbows out, head down. Good.', when: { days: [4, 8] } },
    { text: 'Bram brought me a root that looked like a face. I cooked it anyway.', when: { days: [4, 8] } },
    { text: "I can tell who's sleeping badly from what they leave in the bowl. I won't say. Yet.", when: { days: [9, Infinity] } },
    { text: "Some days I think this kitchen's the only thing holding the place together.", when: { days: [9, Infinity] } },
  ],
  storyTopics: [
    { step: 2, topic: "the dish's name" },
    { step: 3, topic: 'who she cooks for in her head' },
    { step: 4, topic: "the last meal she'd make" },
  ],
};
