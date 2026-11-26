import type { Effect, Script } from '../talk';

// Fen, the herder (spec §6.2): she dislikes newcomers until you help with the animals. Until you have worked a duty
// beside her she is curt, and the first time after it she thaws, once (a bandage from you counts as well, so the thaw
// does not name the goats). The common set, plus those lines. Her story starts with the one goat that is hers.

const met: Effect[] = [{ flag: 'met.fen' }, { trust: 'intro' }];
const thawed: Effect[] = [{ flag: 'fen.thaw' }];
const step1: Effect[] = [{ flag: 'story.fen.1' }, { trust: 'storyStep' }];
const meal = { text: 'I brought you something to eat.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: 'You talk to the grey goat more than the others. Why?', when: { notFlag: 'story.fen.1' }, next: 'grey' };

export const FEN: Script = {
  npc: 'fen',
  openers: [
    { when: { notFlag: 'met.fen' }, node: 'intro' },
    // The first talk after a duty worked beside her (duty.fen), once.
    { when: { flag: 'duty.fen', notFlag: 'fen.thaw' }, node: 'thaw' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "You're the new one. I can tell. You still smell of the cage.",
        "Fen. I keep the goats. Don't chase them, don't feed them, and don't give them names.",
        "And don't expect me to be nice to you because you're new. Everyone was new once.",
      ],
      replies: [
        { text: "Why don't you like newcomers?", next: 'why', effects: met },
        { text: 'Can I help with the goats?', next: 'help', effects: met },
        { text: "I'll keep my distance.", next: 'end', effects: met },
      ],
    },
    why: {
      lines: ['Newcomers leave the pen gate open. Newcomers scare the goats. Newcomers cry all night and keep everyone awake.'],
      replies: [
        { text: "I'm not like that.", next: 'end' },
        { text: 'That sounds like one newcomer.', next: 'end' },
      ],
    },
    help: {
      lines: ['You can try. Most people make it worse.'],
      replies: [
        { text: "I'll try anyway.", next: 'end' },
        { text: "I'll prove you wrong.", next: 'end' },
      ],
    },
    // Once, after you have been some use to her (duty.fen).
    thaw: {
      lines: ["All right. You've been some use. I didn't think you would be.", "Don't make me sorry I said so."],
      replies: [
        { text: 'Was that a thank-you?', next: 'push', effects: thawed },
        { text: 'Glad to help.', next: 'end', effects: thawed },
        { text: "I won't.", next: 'end', effects: thawed },
      ],
    },
    push: {
      lines: ["Don't push it."],
      replies: [
        { text: "Wouldn't dream of it.", next: 'end' },
        { text: "I'll take that as a yes.", next: 'end' },
      ],
    },
    evening: {
      lines: ["Goats are in, gate's shut, and nobody's lost a finger. I'll take it."],
      replies: [
        { text: 'A good day, then.', next: 'end' },
        { text: 'Were fingers ever lost?', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["Don't lean on the fence. It's not as strong as it looks."],
      replies: [
        { text: 'Noted.', next: 'end' },
        { text: 'What can I do to help?', next: 'help' },
        meal,
      ],
    },
    known: {
      lines: ['You can stand there if you want. Quietly. The goats are settling.'],
      replies: [
        { text: 'How many goats are there?', next: 'five' },
        { text: "I'll be quiet.", next: 'end' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["I've put some wool by for you. For the cold nights. Don't make a thing of it."],
      replies: [
        { text: 'Thank you, Fen.', next: 'end' },
        { text: "I won't make a thing of it.", next: 'end' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["You're all right. I don't say that. Ask anyone. I've never once said it."],
      replies: [
        { text: "I'll keep it to myself.", next: 'end' },
        { text: "You're all right too.", next: 'end' },
        story,
        meal,
      ],
    },
    five: {
      lines: ['Five. Every one of them cleverer than half the people here.'],
      replies: [
        { text: 'Which half?', next: 'end' },
        { text: "I'll keep that in mind.", next: 'end' },
      ],
    },
    fed: {
      lines: ['Huh. Thanks. Keep it away from the goats or they will have it off you.'],
      replies: [
        { text: "It's yours, not theirs.", next: 'end' },
        { text: "I'll stand guard.", next: 'end' },
      ],
    },
    grey: {
      lines: [
        "The grey one, with the torn ear. She's mine. The rest belong to the base.",
        "I gave her a name. I know what I said about names. She's different.",
        "It's someone's name. Someone from before. I can't see a face, only the name, and a feeling that I liked them.",
        'So I say it to her every morning. That way I keep it.',
      ],
      replies: [
        { text: "I won't tell anyone.", next: 'end', effects: step1 },
        { text: "That's a good reason to name a goat.", next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    // A herder's day with her.
    { text: "Board says you're with me. Feed first, then the fence. Don't stand behind the big one.", when: { dutyToday: true } },
    // Curt, until you have been some use to her.
    { text: "What. I'm busy.", when: { trust: [0, 0], notFlag: 'duty.fen' } },
    { text: "If you're not here to work, you're upsetting the goats.", when: { trust: [0, 0], notFlag: 'duty.fen' } },
    { text: "Shut the pen gate behind you. Every time. I'm not saying it twice.", when: { days: [1, 3] } },
    { text: "The goats don't like you. Give it time. They didn't like me either.", when: { days: [1, 3] } },
    { text: "The goats are used to you now. That's more than I can say for most.", when: { days: [4, 8] } },
    { text: "Don't flinch when they butt you. They can smell it.", when: { days: [4, 8] } },
    { text: 'Kids are due before long, I think. Hard to tell, with goats.', when: { days: [9, Infinity] } },
    { text: "You're not new any more. Don't ask me what you are instead.", when: { days: [9, Infinity] } },
  ],
  storyTopics: [
    { step: 2, topic: 'the name' },
    { step: 3, topic: 'losing a goat' },
    { step: 4, topic: 'letting you name the next kid' },
  ],
};
