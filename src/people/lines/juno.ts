import type { Effect, Script } from '../talk';

// Juno, the healer (spec §6.2): calm. She will help, but you need to do something for her first (the user's words):
// until you have worked a healer's duty beside her (duty.juno) she asks for that help, at any level of trust, and the
// first time after it she is warmer. Her remedy is earned the same way: her line about it needs special.juno, which
// only that duty unlocks (ruling P2-R43). The common set, plus those lines. Her story starts with the count of bandages
// she keeps in ink on her wrist.

const met: Effect[] = [{ flag: 'met.juno' }, { trust: 'intro' }];
const warmed: Effect[] = [{ flag: 'juno.warm' }];
const step1: Effect[] = [{ flag: 'story.juno.1' }, { trust: 'storyStep' }];
const meal = { text: 'I brought you something to eat.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: 'What are the ink marks on your wrist?', when: { notFlag: 'story.juno.1' }, next: 'wrist' };

export const JUNO: Script = {
  npc: 'juno',
  openers: [
    { when: { notFlag: 'met.juno' }, node: 'intro' },
    // The first talk after a healer's duty worked beside her (duty.juno), once.
    { when: { flag: 'duty.juno', notFlag: 'juno.warm' }, node: 'warm' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "Sit down a moment. No, you're not hurt. I just like to look at everyone once, when they're new.",
        "I'm Juno. I see to the cuts and the fevers and whatever else comes through that door. Breathe in for me. Good.",
      ],
      replies: [
        { text: 'Were you a healer before?', next: 'before', effects: met },
        { text: 'Can you help me remember?', next: 'remember', effects: met },
        { text: 'Thank you, Juno.', next: 'end', effects: met },
      ],
    },
    before: {
      lines: ["I don't know. None of us knows what we were. My hands seemed to know what to do, so I let them."],
      replies: [
        { text: "That's a good answer.", next: 'end' },
        { text: 'Does that frighten you?', next: 'frighten' },
      ],
    },
    frighten: {
      lines: ['It did, at first. Now I think of it as a gift someone left me. I just never met them.'],
      replies: [
        { text: "That's a kind way to see it.", next: 'end' },
        { text: "I hope I've been left something too.", next: 'end' },
      ],
    },
    remember: {
      lines: ["No. I'm sorry. I've tried, with others. There's nothing there to set or stitch. It doesn't come back."],
      replies: [
        { text: 'I had to ask.', next: 'end' },
        { text: 'Then what do we do?', next: 'what' },
      ],
    },
    what: {
      lines: ['We make new things to remember. It sounds like very little. It turns out to be quite a lot.'],
      replies: [
        { text: "I'll try.", next: 'end' },
        { text: "I'm not sure I believe that.", next: 'end' },
      ],
    },
    // Warmer, once you have helped her (duty.juno).
    warm: {
      lines: [
        "You helped, and you didn't need asking twice. Thank you. That matters more here than people think.",
        'Sit with me a minute. You had questions, I think, and now I have the time.',
      ],
      replies: [
        { text: 'Who gets hurt the most?', next: 'hurtMost', effects: warmed },
        { text: 'Do you need help again?', next: 'again', effects: warmed },
        { text: 'I was glad to help.', next: 'end', effects: warmed },
      ],
    },
    hurtMost: {
      lines: ["Anyone with a tool in their hands. Turned ankles, torn palms. And the ones who work all day in the sun and won't admit they're dizzy."],
      replies: [
        { text: "I'll admit it if I'm dizzy.", next: 'end' },
        { text: 'Sounds like Bram.', next: 'end' },
      ],
    },
    again: {
      lines: ['Always. The herb bed never stops wanting picking, and someone always needs binding up. Come whenever you can.'],
      replies: [
        { text: 'I will.', next: 'end' },
        { text: "When I'm not on another duty.", next: 'end' },
      ],
    },
    evening: {
      lines: ["Everyone is in from the maze. That's a good day, by my count, whatever else happened in it."],
      replies: [
        { text: 'A good day, then.', next: 'end' },
        { text: 'Do you ever stop counting?', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["I have a lot to do. If you're not bleeding, it will have to be quick."],
      replies: [
        { text: "I'm not bleeding.", next: 'end' },
        { text: 'Can I help?', next: 'help' },
        meal,
      ],
    },
    known: {
      lines: ["You're getting your bearings. Good. Come and find me before a cut goes bad, not after."],
      replies: [
        { text: "What's the worst you've seen here?", next: 'worst' },
        // Until a duty with her, the way out of the talk is to offer help, as at level 0.
        { text: "I'll let you work.", when: { flag: 'duty.juno' }, next: 'end' },
        { text: 'Can I help?', when: { notFlag: 'duty.juno' }, next: 'help' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["You've a steady pair of hands, I think. I could teach you to bind a wound properly, if you wanted to learn."],
      replies: [
        { text: "I'd like that.", next: 'end' },
        { text: "I'd rather nobody needed it.", when: { flag: 'duty.juno' }, next: 'end' },
        { text: 'Can I help?', when: { notFlag: 'duty.juno' }, next: 'help' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["When I'm tired, I think of the people who'd sit with me if I asked. I'd like you to be one of them."],
      replies: [
        { text: 'Ask, then. Any time.', next: 'end' },
        { text: 'Are you tired now?', when: { flag: 'duty.juno' }, next: 'tired' },
        { text: 'Can I help?', when: { notFlag: 'duty.juno' }, next: 'help' },
        story,
        meal,
      ],
    },
    help: {
      lines: ["Yes. The herb bed behind my house. Pick the herbs, bring them to me, and I'll owe you a proper talk."],
      replies: [
        { text: "I'll do it.", next: 'end' },
        { text: 'Maybe later.', next: 'end' },
      ],
    },
    worst: {
      lines: ["A fever that went round half the base. I didn't sleep for four nights. Nobody died. I'm still proud of that."],
      replies: [
        { text: 'You should be.', next: 'end' },
        { text: 'Four nights?', next: 'end' },
      ],
    },
    tired: {
      lines: ["Always a little. It's the work. But it's a good tiredness, the kind you sleep well on."],
      replies: [
        { text: 'Then sleep well tonight.', next: 'end' },
        { text: "I'll sit with you a while.", next: 'end' },
      ],
    },
    fed: {
      lines: ["You brought me food? Looking after people is my job. It's strange the other way round. Thank you."],
      replies: [
        { text: 'Get used to it.', next: 'end' },
        { text: "Eat it while it's warm.", next: 'end' },
      ],
    },
    wrist: {
      lines: [
        'Bandages. I cut every one in half before I use it. Half a bandage holds, if you bind it well.',
        'And I keep the count here, in ink. One line for every half I have left. I rub one out each time I use one.',
        'When cloth comes up in the cage, I wash my wrist and draw them all again.',
        "So I always know, to the half. I never want to reach for one and find there isn't one.",
      ],
      replies: [
        { text: "That's a careful way to keep count.", next: 'end', effects: step1 },
        { text: "Then I'll help you keep the lines long.", next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    // A healer's duty with her today.
    { text: "The board sent you to me today. Good. Herbs first, then we'll see who needs binding up.", when: { dutyToday: true } },
    // Her remedy, which only a duty with her unlocks: said on the day her special does and the two after.
    { text: "I've put a remedy by for you, in case. You'll most likely never need it. That's the best kind.", when: { flag: 'special.juno', within: { flag: 'special.juno', days: 2 } } },
    // Help her first: until you have worked a healer's duty beside her, she asks, whatever your trust.
    { text: "I'm low on herbs. Pick the ones in the bed behind my house and bring them to me, and I'll have more time for you.", when: { notFlag: 'duty.juno' } },
    { text: 'Help me first. A basket of herbs, a bandage bound. Then ask me anything you like.', when: { notFlag: 'duty.juno' } },
    { text: "Drink when you're thirsty, rest when you're dizzy. Most people here manage neither.", when: { days: [1, 3] } },
    { text: "If your head aches, it's the light. Everyone's does, the first days. It passes.", when: { days: [1, 3] } },
    { text: 'You have colour in your face now. You looked like chalk when you came up.', when: { days: [4, 8] } },
    { text: "Mind your hands when you work. Splinters are small, until they aren't.", when: { days: [4, 8] } },
    { text: "You're one of the people I don't worry about. Keep it that way.", when: { days: [9, Infinity] } },
    { text: "I sleep better when the shelves are full. Silly, but there it is.", when: { days: [9, Infinity] } },
  ],
  storyTopics: [
    { step: 2, topic: 'the night she ran out' },
    { step: 3, topic: "what she can't treat" },
    { step: 4, topic: 'trusting you with the store' },
  ],
};
