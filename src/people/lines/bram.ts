import { CONFIG } from '../../config';
import { F, mission } from '../../story/ids';
import { metLate, type Cond, type Effect, type Reply, type Script } from '../talk';

// Bram, the farmer and woodcutter (spec §6.2): friendly, and he talks while he works; his trust comes from working
// beside him. The common set, with three lines of work chatter for a day the board puts you with him, in place of the
// one duty line. They fit the fields and the forest alike, since he farms on odd days and fells on even ones. His
// story starts with the seed he keeps in his pocket, then why it matters, the tree he never cuts and why he taps resin
// every day. Phase 4 adds his greeting by name and a line or two for every act. His resin is the day's resin: one tree a
// day takes its turn, and what is tapped is carried to the workbench (the special's own deed). Before Act 3 he says
// that and no more; once the whispers are heard (m.whisper), he asks you to tap for Ewan.

const met: Effect[] = [{ flag: 'met.bram' }, { trust: 'intro' }];
const introReplies: Reply[] = [
  { text: 'What do you grow?', next: 'grow', effects: met },
  { text: 'Do you need a hand?', next: 'hand', effects: met },
  { text: 'Good to meet you, Bram.', next: 'end', effects: met },
];
const greeted: Effect[] = [{ flag: 'bram.greeted' }];
const step = (n: 1 | 2 | 3 | 4): Effect[] => [{ flag: `story.bram.${n}` }, { trust: 'storyStep' }];
/** The step after the one before it, at this trust level or above: the later the step, the more trust it takes. */
const after = (n: 2 | 3 | 4): Cond => ({ trust: [n - 1 as 1 | 2 | 3, 3], flag: `story.bram.${n - 1}`, notFlag: `story.bram.${n}` });
const meal = { text: 'I brought you a bowl.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: "What's that you keep in your pocket?", when: { notFlag: 'story.bram.1' }, next: 'seed' };

export const BRAM: Script = {
  npc: 'bram',
  openers: [
    { when: metLate('bram'), node: 'lateIntro' },
    { when: { notFlag: 'met.bram' }, node: 'intro' },
    // His greeting by name, once, in the first days after the newcomer has one.
    { when: { within: { flag: 'name', days: CONFIG.STORY.greetDays }, notFlag: 'bram.greeted' }, node: 'named' },
    // The rest of his story, as his trust allows.
    { when: after(2), node: 'whyItMatters' },
    { when: after(3), node: 'oldestTree' },
    { when: after(4), node: 'resinAndFire' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "So you're the new one! Word goes round this place faster than smoke. Come here, let me have a look at you.",
        "Bram. I grow what we eat and I cut what we burn. If you've a strong back, you'll be seeing a lot of me.",
      ],
      replies: introReplies,
    },
    lateIntro: {
      lines: [
        "There you are! I was starting to think you'd been avoiding me. Come here, let me have a look at you.",
        "Bram. I grow what we eat and I cut what we burn. If you've a strong back, you'll be seeing a lot of me.",
      ],
      replies: introReplies,
    },
    grow: {
      lines: ["Whatever comes in off the wrecks as seed. Beans, roots, a grain I've no name for. It all grows, if you're patient with it."],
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
      lines: [
        'Burns hot and slow. Seals a leak. Sticks a handle back on. Half this place is held together with it.',
        'A different tree gives it each day. You tap that one, carry what you get to the workbench, and a little goes a long way.',
      ],
      replies: [
        { text: 'Show me, then.', next: 'resinShow' },
        { text: 'Only half?', next: 'half' },
      ],
    },
    resinShow: {
      lines: [
        "Easy. Each morning one tree at the forest edge is the day's. Hold the tap till it runs, then take it to the workbench.",
        "Miss it today and it's the next tree tomorrow. The resin doesn't mind. It just waits.",
      ],
      replies: [
        { text: "I'll tap the day's tree.", next: 'end' },
        { text: 'Thanks, Bram.', next: 'end' },
      ],
    },
    half: {
      lines: ['The other half is rope, and good luck.'],
      replies: [
        { text: 'I can believe it.', next: 'end' },
        { text: 'Which half is the luck?', next: 'end' },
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
        { text: 'Not daft at all.', next: 'end', effects: step(1) },
        { text: 'Have you planted another?', next: 'end', effects: step(1) },
      ],
    },
    // The greeting by name, once.
    named: {
      lines: [
        "{name}! There you are. Good name, that. Solid. Something you could lean a ladder on.",
        "I'd have gone on calling you 'friend' till I wore the word through.",
      ],
      replies: [
        { text: 'Thanks, Bram.', next: 'end', effects: greeted },
        { text: 'It still feels odd in my own head.', next: 'end', effects: greeted },
      ],
    },
    // Step 2: why the seed matters, which is not the colour.
    whyItMatters: {
      lines: [
        "You never made fun of the seed in my pocket. Thank you for that. Most would have.",
        "It isn't the colour, you know. That's only what I tell people.",
        "Everything else here, somebody told me. Where to dig, what to call the beans. Even my name came from someone else.",
        'That plant was the first thing I met that nobody had explained. It was just there, and it was new, and it was mine to look at.',
      ],
      replies: [
        { text: 'A first thing, then.', next: 'end', effects: step(2) },
        { text: "Nobody can explain it away.", next: 'end', effects: step(2) },
      ],
    },
    // Step 3: the tree he never cuts.
    oldestTree: {
      lines: [
        "Out past the felling ground there's a tree I've never cut.",
        "It's the oldest in the forest. Hollow, half dead, and it gives no resin at all, though the rest take turns, one a day.",
        "I sit under it at noon. I couldn't say why. It was here before any of us, and it asks for nothing.",
        "Ewan says it's good timber going to waste. I told him it's the one tree I've got that's allowed to do nothing.",
      ],
      replies: [
        { text: "Then it's allowed. I'd sit there with you.", next: 'end', effects: step(3) },
        { text: 'Some things are worth leaving standing.', next: 'end', effects: step(3) },
      ],
    },
    // Step 4: why he taps resin every day (a fire that nearly went out, once).
    resinAndFire: {
      lines: [
        'Do you know why I tap the resin every single day, even when nobody asks?',
        'The first cold night, the fire was nearly out, and the wood was too damp to take.',
        'I had a lump of resin in my pocket from that morning. I threw it on. It burned all night, slow and hot, and nobody went cold.',
        "So I tap a tree a day. A little at a time. Some night we'll be glad of it, I think.",
      ],
      replies: [
        { text: "Then I'll tap it with you.", next: 'end', effects: step(4) },
        { text: 'A little each day. I will remember that.', next: 'end', effects: step(4) },
      ],
    },
  },
  everyday: [
    // Work chatter, on a day the board puts you with him, in the fields or the forest.
    { text: 'Grab the other end, would you? There. See? Everything takes half as long with two.', when: { dutyToday: true } },
    { text: "I talk while I work. Can't help it. You don't have to answer. Most people don't.", when: { dutyToday: true } },
    { text: "Steady pace, that's the trick. Rush it and you're done by noon and no use to anyone by supper.", when: { dutyToday: true } },
    // The last act, then the whisperers' act (the resin once the whispers are heard), then the wayfinders' act.
    { text: "I sowed a late row today. Sowing is a kind of promise, I think. I keep making them.", when: { act: [4] } },
    { text: "The ground still wants turning, come what may. I'll be out there, if you need a quiet hour.", when: { act: [4] } },
    // Ewan's plan is his to tell: Bram says he will until Ewan has (ewan.fire), then that he has.
    { text: "Ewan has been asking after resin. Tap the day's tree if you pass it, and take it to the workbench. One more in the pot for him.", when: { flag: mission('whisper'), notFlag: F.fire, act: [3, 4] } },
    { text: "I've felled enough logs to roof a hut. Ewan has a plan. He'll tell you, slowly, when he's ready.", when: { flag: mission('whisper'), notFlag: F.fire, act: [3, 4] } },
    { text: "Ewan has been asking after resin. Tap the day's tree if you pass it, and take it to the workbench. One more in the pot for him.", when: { flag: mission('whisper'), act: [3, 4] } },
    { text: "Ewan's told you his plan, then. He told me in about six words. The logs are stacked by the workshop.", when: { flag: mission('whisper'), act: [3, 4] } },
    { text: "Fields don't care what else is going on. I find that a comfort lately.", when: { act: [3, 4] } },
    { text: "Long days, short tempers. Mine too. Sorry if it showed.", when: { act: [3, 4] } },
    { text: "You've been out in the maze again. Eat before you dig. A wayfinder who forgets lunch forgets everything.", when: { act: [2] } },
    { text: "I envy you the running, some days. Then my back reminds me what I'm good at.", when: { act: [2] } },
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
