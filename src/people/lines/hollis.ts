import { metLate, type Effect, type Reply, type Script } from '../talk';

// Hollis, the mender (spec §6.3): the one who has been in the base longest, longer than he can count. He mends the old
// things the wrecks bring in, at the workshop, where he also sleeps, and he forgets: what day it is, when he mended
// something, and what came before the bench. Quiet and practical. What he was before stays out of his mouth, because he
// does not remember it. The common set, in Fen's shape: an intro (and one for a later first meeting), the evening, four
// trust openers and story step 1, his stopped watch. Steps 2 to 4 are Phase 4's.

const met: Effect[] = [{ flag: 'met.hollis' }, { trust: 'intro' }];
const introReplies: Reply[] = [
  { text: 'How long have you been here?', next: 'long', effects: met },
  { text: 'What are you mending?', next: 'mending', effects: met },
  { text: "I'll leave you to it.", next: 'end', effects: met },
];
const step1: Effect[] = [{ flag: 'story.hollis.1' }, { trust: 'storyStep' }];
const meal = { text: 'I brought you something to eat.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: "What's the old watch on your bench?", when: { notFlag: 'story.hollis.1' }, next: 'watch' };

export const HOLLIS: Script = {
  npc: 'hollis',
  openers: [
    { when: metLate('hollis'), node: 'lateIntro' },
    { when: { notFlag: 'met.hollis' }, node: 'intro' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        'If you find my bench, mind it. Everything on it is broken, and all of it is mine to mend.',
        "Hollis. I've been here longer than anyone. Longer than I can count, if I'm honest.",
        "If it creaks, leaks or won't shut, bring it to me.",
      ],
      replies: introReplies,
    },
    lateIntro: {
      lines: [
        "There you are. I wondered when you'd come and say hello. If you find my bench, mind it. Everything on it is broken.",
        "Hollis. I've been here longer than anyone. Longer than I can count, if I'm honest.",
        "If it creaks, leaks or won't shut, bring it to me.",
      ],
      replies: introReplies,
    },
    long: {
      lines: [
        "I can't give you a day. I've tried. I go back as far as I can, and there's the bench, and before the bench there's nothing.",
        "Rook says I was here before him. I believe him. He keeps better track of things than I do.",
      ],
      replies: [
        { text: 'That sounds lonely.', next: 'end', last: "It's quiet. That isn't quite the same." },
        { text: "At least you've got the bench.", next: 'end', last: "I have. It's a good bench." },
      ],
    },
    mending: {
      lines: [
        'Whatever the wrecks bring in. A kettle with no spout. A lamp with no glass. Half a clock.',
        "Most of it was broken before it got here. I don't mind. Broken things don't ask where you've been.",
      ],
      replies: [
        { text: 'Can I watch sometime?', next: 'end', last: 'Any time. Bring something broken.' },
        { text: 'Good luck with the clock.', next: 'end', last: "It's right twice a day. I can't say the same." },
      ],
    },
    evening: {
      lines: ["Good fire tonight. I mended the bellows that started it, so I'll take a little of the credit."],
      replies: [
        { text: 'Take all of it.', next: 'end' },
        { text: 'Rest your hands, Hollis.', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["Don't touch the bench. I know where everything is, even on the days I don't know much else."],
      replies: [
        { text: "I won't touch a thing.", next: 'end' },
        { text: 'What are you working on?', next: 'mending' },
        meal,
      ],
    },
    known: {
      lines: ['Pass me that file. No, the other one. Thank you.'],
      replies: [
        { text: 'What came in on the last wreck?', next: 'mending' },
        { text: "I'll let you work.", next: 'end' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["That gate latch that kept sticking? It doesn't now. I'd tell you when I fixed it, but I'd only be guessing."],
      replies: [
        { text: 'Thank you, Hollis.', next: 'end' },
        { text: 'I noticed. It shuts like new.', next: 'end' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["Sit a minute. You're the only one who never asks me what day it is, just to see if I know."],
      replies: [
        { text: 'Do you know?', next: 'end' },
        { text: 'I like the quiet here.', next: 'end' },
        story,
        meal,
      ],
    },
    fed: {
      lines: ["Oh. I'd forgotten to eat again. I do that. Thank you."],
      replies: [
        { text: "Eat it while it's warm.", next: 'end' },
        { text: 'Any time.', next: 'end' },
      ],
    },
    // Step 1: the watch he keeps mending.
    watch: {
      lines: [
        "This? A watch. It came in on a wreck, years ago. I've mended it more often than anything else on the bench.",
        'I wind it, and it runs a day, and then it stops at the same minute. Twenty past four. Every time.',
        "I don't know whose it was. I don't know why I keep it. But when I hold it, my hands know what to do before I do.",
        "Funny, the things you hold on to when you've lost the rest.",
      ],
      replies: [
        { text: 'Maybe that minute means something.', next: 'end', effects: step1 },
        { text: 'I hope it keeps going one day.', next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    { text: 'Spare hands are welcome at the bench. Spare hands that keep still, more so.', when: { days: [1, 3] } },
    { text: "The wrecks bring more broken things than whole ones. That's why there's a mender.", when: { days: [1, 3] } },
    { text: "You've stopped flinching at the bench. Good. Nothing on it bites, except the saw.", when: { days: [4, 8] } },
    { text: 'Find anything odd out there, bring it to me. Odd things want mending most.', when: { days: [4, 8] } },
    { text: "I wrote your name on the wall by the bench, so I'll keep it. Don't take it to heart.", when: { days: [9, Infinity] } },
    { text: 'Some mornings I wake at the bench and read my own notes to know where I am.', when: { days: [9, Infinity] } },
  ],
  again: "Hollis. I mend things. You stepped over the loose board. Nobody does that on their first day.",
  storyTopics: [
    { step: 2, topic: 'the oldest thing on his bench' },
    { step: 3, topic: 'what the watch was for' },
    { step: 4, topic: 'the time he stayed behind' },
  ],
};
