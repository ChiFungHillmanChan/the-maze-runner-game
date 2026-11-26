import type { Effect, Script } from '../talk';

// Kit, the lookout (spec §6.2): sharp eyes. She watches the gates from the bell tower, rings the dusk bell, and tells
// you of the runners' homecoming: her evening has two lines, on Ivo's grin at the gate while Ivo lives. Once the flag
// dead.ivo is set (Phase 3's debug kill) she says the other evening's two lines, which name nobody. From her first level she tells
// you, once, that three people meet most days (spec §6.3's places; never what they hide). The common set, plus those.
// Her story starts with the count she says out loud as everyone comes in.

const met: Effect[] = [{ flag: 'met.kit' }, { trust: 'intro' }];
const told: Effect[] = [{ flag: 'kit.whisperers' }];
const step1: Effect[] = [{ flag: 'story.kit.1' }, { trust: 'storyStep' }];
const meal = { text: 'I brought you something to eat.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: 'Why do you say the count out loud when they come in?', when: { notFlag: 'story.kit.1' }, next: 'count' };

export const KIT: Script = {
  npc: 'kit',
  openers: [
    { when: { notFlag: 'met.kit' }, node: 'intro' },
    { when: { trust: [1, 3], notFlag: 'kit.whisperers' }, node: 'three' },
    { when: { phase: ['dusk'], notFlag: 'dead.ivo' }, node: 'late' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        'I saw you climb out of the cage. You looked up at the sky first. Most people look at the walls.',
        "I'm Kit. I keep watch from the tower: the gates, the runners, the light. I ring the bell at dusk.",
      ],
      replies: [
        { text: 'What do you watch for?', next: 'watch', effects: met },
        { text: 'You were watching me?', next: 'watching', effects: met },
        { text: 'Good to meet you, Kit.', next: 'end', effects: met },
      ],
    },
    watch: {
      lines: ["Anyone late. Anything wrong. Mostly nothing happens, and I watch it not happen. That's the job."],
      replies: [
        { text: 'Sounds lonely.', next: 'end' },
        { text: 'Somebody has to.', next: 'end' },
      ],
    },
    watching: {
      lines: ["I watch everyone. Don't take it personally. Take it as being looked after."],
      replies: [
        { text: "I'll try.", next: 'end' },
        { text: "That's a strange comfort.", next: 'end' },
      ],
    },
    // Once: what she has seen from the tower.
    three: {
      lines: [
        'Want to know something? Three of them meet most days. Dace, Lio and Wren.',
        'Out of the way: the forest edge, behind the workshop, between the crop rows. Heads together, talking low.',
        "When anyone comes near, they split up and walk off. I've counted eleven times from the tower, and those are just the ones I saw.",
      ],
      replies: [
        { text: 'What do they talk about?', next: 'cantHear', effects: told },
        { text: 'Why tell me?', next: 'whyMe', effects: told },
        { text: 'Maybe they just like each other.', next: 'scatter', effects: told },
      ],
    },
    cantHear: {
      lines: ["No idea. I can see a long way from the tower. I can't hear a thing. If you go and look, don't let them see you."],
      replies: [
        { text: "I'll be careful.", next: 'end' },
        { text: "It's none of my business.", next: 'end' },
      ],
    },
    whyMe: {
      lines: ["Because you'd notice anyway. Better you hear it from me than think you're imagining things."],
      replies: [
        { text: 'Thanks, Kit.', next: 'end' },
        { text: 'Have you told Rook?', next: 'end' },
      ],
    },
    scatter: {
      lines: ["Maybe. People who like each other don't scatter when someone walks up."],
      replies: [
        { text: 'Fair point.', next: 'end' },
        { text: "I'll keep an eye out.", next: 'end' },
      ],
    },
    // The runners home (her special, ruling C11: a hook for now): all of them are back through their gates together, well
    // before the bell, and Ivo is the one who grins at it. Said while he lives.
    late: {
      lines: [
        'Ivo again. Back at the east gate hours before the bell, grinning, like he had beaten the walls at their own game.',
        "One day he'll cut it too close. I shout it down to him every time. He just waves up at the tower.",
      ],
      replies: [
        { text: "He's lucky you're watching.", next: 'end' },
        { text: 'Does he ever listen?', next: 'end' },
        meal,
      ],
    },
    // The other dusk, once Ivo is gone from the list: nobody is named.
    evening: {
      lines: [
        'Bell rung, gates shut. This is the part of the day I like best.',
        'From the tower I can see the whole base at once, every one of you where you ought to be. It never lasts long.',
      ],
      replies: [
        { text: "Sounds peaceful, from up there.", next: 'end' },
        { text: 'Do you ever come down for it?', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["I'm watching. Talk if you like, but I won't be looking at you."],
      replies: [
        { text: 'What are you watching for?', next: 'watch' },
        { text: 'Never mind.', next: 'end' },
        meal,
      ],
    },
    known: {
      lines: ['If you ever want to know who came in late, find me at dusk. I always know.'],
      replies: [
        { text: 'Do you see everything from up there?', next: 'see' },
        { text: "I'll let you watch.", next: 'end' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["You're easy to keep track of. You go where you say you'll go. I wish everyone did."],
      replies: [
        { text: "Who doesn't?", next: 'who' },
        { text: "I'll keep it that way.", next: 'end' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["When everyone comes in at night, I count you first now. So I know you're safe before I start."],
      replies: [
        { text: 'Thank you, Kit.', next: 'end' },
        { text: 'Who did you count first before me?', next: 'first' },
        story,
        meal,
      ],
    },
    see: {
      lines: ["Nearly. Not inside the huts. Not inside anyone's head. The rest, yes."],
      replies: [
        { text: "That's a lot.", next: 'end' },
        { text: "I'll remember that.", next: 'end' },
      ],
    },
    who: {
      lines: ['Ask me something easier.'],
      replies: [
        { text: 'All right.', next: 'end' },
        { text: "I'll find out myself.", next: 'end' },
      ],
    },
    first: {
      lines: ['Nobody. I just started with whoever came through the gate first.'],
      replies: [
        { text: "Then I'm honoured.", next: 'end' },
        { text: "I'll try to be easy to count.", next: 'end' },
      ],
    },
    fed: {
      lines: ['Someone remembered the lookout eats too. I could get used to this.'],
      replies: [
        { text: "Don't.", next: 'end' },
        { text: 'Eat while you watch.', next: 'end' },
      ],
    },
    count: {
      lines: [
        "So I'm sure. Thinking a number isn't enough. If I say it, it's counted.",
        "Every dusk, every name, while the bell rings and the gates close. Then all of us once more, when they're shut.",
        "Once I counted one more than I could see. I said the number, and I looked, and there weren't that many of us.",
        "I counted again. The right number, that time. I've never told anyone that.",
      ],
      replies: [
        { text: 'Maybe you were just tired.', next: 'end', effects: step1 },
        { text: 'I believe you.', next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    { text: "When the bell goes, get away from the gates. Don't stand there and watch them close.", when: { days: [1, 3] } },
    { text: 'You keep looking up at the tower. I can see you looking, you know.', when: { days: [1, 3] } },
    { text: 'You take the same path to the cookhouse every day. I like people who keep to habits.', when: { days: [4, 8] } },
    { text: "From up there the walls look like they're breathing. Down here you'd never know.", when: { days: [4, 8] } },
    { text: 'I know your walk now. I could pick you out from the tower in the dark.', when: { days: [9, Infinity] } },
    { text: 'Some nights I dream I ring the bell and nobody comes in.', when: { days: [9, Infinity] } },
  ],
  storyTopics: [
    { step: 2, topic: 'who the extra was' },
    { step: 3, topic: 'what she watches for' },
    { step: 4, topic: "the night someone didn't come back" },
  ],
};
