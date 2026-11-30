import { CONFIG } from '../../config';
import { F, mission } from '../../story/ids';
import type { Cond, Effect, Script } from '../talk';

// Ewan, the builder (spec §6.2): practical, few words; every line he says is 60 characters at most. He makes your
// tools. The common set, plus the once he tells you he has sharpened them (from level 2, when his special does it:
// ruling C11). His story starts with something under a cloth in the workshop that he won't show you yet: a small seat,
// the child's chair he is making by hand for someone he cannot remember; its last step plays his scene (storyEwan), where
// the player holds a leg for the last joint. Before that scene no line of his says chair or child, and none carries it.
// Phase 4 adds his greeting by name, a line or two for every act, and the fire: once the whispers are heard (m.whisper)
// he tells you what a trap and a firebrand take (CONFIG.FIRE) and builds them when the stores hold it, and again later,
// at the same cost. Once told, a talk with the stores in hand opens on the offer, in any phase, after the one-shot
// talks (his sharpening, the greeting, a story step); until then the ordinary talk goes on. Both the telling and the
// offer take a meal too.

const met: Effect[] = [{ flag: 'met.ewan' }, { trust: 'intro' }];
const tools: Effect[] = [{ flag: 'ewan.tools' }];
const greeted: Effect[] = [{ flag: 'ewan.greeted' }];
const step = (n: 1 | 2 | 3 | 4, ...more: Effect[]): Effect[] => [{ flag: `story.ewan.${n}` }, { trust: 'storyStep' }, ...more];
/** The step after the one before it, at this trust level or above: the later the step, the more trust it takes. */
const after = (n: 2 | 3 | 4): Cond => ({ trust: [n - 1 as 1 | 2 | 3, 3], flag: `story.ewan.${n - 1}`, notFlag: `story.ewan.${n}` });
/** What a trap and a firebrand cost, and what he builds from it. */
const { resin, logs, brandSwings } = CONFIG.FIRE;
const stocked: Cond = { stores: { resin, logs } };
const told: Effect[] = [{ flag: F.fire }];
const build: Effect[] = [{ flag: F.fire }, { signal: 'buildTrap' }];
const meal = { text: 'I brought you something to eat.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: "What's under the cloth in the workshop?", when: { notFlag: 'story.ewan.1' }, next: 'cloth' };

export const EWAN: Script = {
  npc: 'ewan',
  openers: [
    { when: { notFlag: 'met.ewan' }, node: 'intro' },
    // The fire (Act 3, once the whispers are heard): what it takes.
    { when: { flag: mission('whisper'), notFlag: F.fire }, node: 'fire' },
    { when: { trust: [2, 3], notFlag: 'ewan.tools' }, node: 'sharpened' },
    // His greeting by name, once, in the first days after the newcomer has one.
    { when: { within: { flag: 'name', days: CONFIG.STORY.greetDays }, notFlag: 'ewan.greeted' }, node: 'named' },
    // The rest of his story, as his trust allows.
    { when: after(2), node: 'whatItIs' },
    { when: after(3), node: 'whoFor' },
    // The last at his bench, where he works some part of every day: its scene is him at the chair.
    { when: { ...after(4), at: ['workshop'] }, node: 'finished' },
    // Once told, whenever the stores hold the cost (fire.ts builds in any phase), after everything said only once.
    { when: { flag: F.fire, ...stocked }, node: 'ready' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: ['Ewan. I build things. Mend them, mostly.', "You'll break something soon. Bring it to me."],
      replies: [
        { text: 'What do you build?', next: 'build', effects: met },
        { text: "I'm not that clumsy.", next: 'clumsy', effects: met },
        { text: 'Thanks, Ewan.', next: 'end', effects: met },
      ],
    },
    build: {
      lines: ["Doors. Beds. Handles. Whatever's broken."],
      replies: [
        { text: 'Sounds like a lot.', next: 'end' },
        { text: "I'll try not to add to it.", next: 'end' },
      ],
    },
    clumsy: {
      lines: ['Everyone is, here. The tools are old.'],
      replies: [
        { text: 'Fair enough.', next: 'end' },
        { text: "I'll be careful with them.", next: 'end' },
      ],
    },
    // Once: his special has made every job take fewer strokes.
    sharpened: {
      lines: ['Your tools. I sharpened them.', "Less work for you now. Don't thank me."],
      replies: [
        { text: 'Thank you.', next: 'thanked', effects: tools },
        { text: 'When did you do that?', next: 'when', effects: tools },
        { text: "I'll look after them.", next: 'end', effects: tools },
      ],
    },
    thanked: {
      lines: ['I said not to.'],
      replies: [
        { text: 'Too late.', next: 'end' },
        { text: 'Sorry.', next: 'end' },
      ],
    },
    when: {
      lines: ['Between jobs. You were out.'],
      replies: [
        { text: 'I never noticed.', next: 'end' },
        { text: "I'm glad you did.", next: 'end' },
      ],
    },
    evening: {
      lines: ["Sit. Don't talk. Fire's good tonight."],
      replies: [
        { text: 'Fine by me.', next: 'end' },
        { text: 'It is.', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ['Busy. Make it quick.'],
      replies: [
        { text: 'Never mind.', next: 'end' },
        { text: 'Can I help?', next: 'help' },
        meal,
      ],
    },
    known: {
      lines: ['Back already. Something broken?'],
      replies: [
        { text: 'Just saying hello.', next: 'end' },
        { text: 'What are you making?', next: 'making' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ['You work clean. I like that.'],
      replies: [
        { text: 'Thanks, Ewan.', next: 'end' },
        { text: 'Teach me something?', next: 'teach' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["Sit, if you want. You don't have to talk."],
      replies: [
        { text: "I won't, then.", next: 'end' },
        { text: 'You talk more than you used to.', next: 'more' },
        story,
        meal,
      ],
    },
    help: {
      lines: ['Hold this. Steady. Good. That helped.'],
      replies: [
        { text: 'Anything else?', next: 'end' },
        { text: 'Any time.', next: 'end' },
      ],
    },
    making: {
      lines: ['Something useful. Ask me when it works.'],
      replies: [
        { text: 'I will.', next: 'end' },
        { text: 'Fair.', next: 'end' },
      ],
    },
    teach: {
      lines: ['Measure twice. Cut once. That covers most of it.'],
      replies: [
        { text: 'And the rest?', next: 'end' },
        { text: "I'll remember.", next: 'end' },
      ],
    },
    more: {
      lines: ['Only to you.'],
      replies: [
        { text: "I'll take that.", next: 'end' },
        { text: 'Lucky me.', next: 'end' },
      ],
    },
    fed: {
      lines: ['Hm. Thanks. Forgot to eat.'],
      replies: [
        { text: 'I could tell.', next: 'end' },
        { text: 'Eat, then.', next: 'end' },
      ],
    },
    cloth: {
      lines: [
        'Nothing. Leave it.',
        "It's not finished. That's all.",
        'I work on it between jobs. A bit at a time.',
        'When it is done, you can see it. Not before.',
      ],
      replies: [
        { text: 'I can wait.', next: 'end', effects: step(1) },
        { text: "I won't look. I promise.", next: 'end', effects: step(1) },
      ],
    },
    // The greeting by name, once.
    named: {
      lines: ['{name}. Fits.', 'Good name. Short. Easy to shout across the yard.'],
      replies: [
        { text: 'Thanks, Ewan.', next: 'end', effects: greeted },
        { text: 'It still feels odd.', next: 'end', effects: greeted },
      ],
    },
    // Step 2: what is under the cloth. He says only that it is small, made by hand, and not for him.
    whatItIs: {
      lines: [
        'You waited. Good. A little, then.',
        "It's small. Cut and jointed by hand.",
        'A seat. Not for me.',
        "It isn't finished. Not yet.",
      ],
      replies: [
        { text: 'Small work is slow work.', next: 'end', effects: step(2) },
        { text: 'Can I see it when it is done?', next: 'end', effects: step(2) },
      ],
    },
    // Step 3: who it was for, which he does not know.
    whoFor: {
      lines: [
        "Don't ask whose. I couldn't tell you.",
        'I never measured. My hands just knew.',
        'Somebody waited for one like it. I am sure.',
        'So I keep going. Joint by joint.',
      ],
      replies: [
        { text: 'Someone will be glad of it.', next: 'end', effects: step(3) },
        { text: 'Your hands remember more than you.', next: 'end', effects: step(3) },
      ],
    },
    // Step 4: the last joint, and his scene plays. He stays where he is; the player holds a leg.
    finished: {
      lines: [
        'Last joint left. Hold the leg for me?',
        "Steady hands. That's all it needs.",
        'Then it is finished.',
      ],
      replies: [
        { text: 'Of course.', next: 'end', effects: step(4, { scene: 'storyEwan' }) },
        { text: "I'll hold it steady.", next: 'end', effects: step(4, { scene: 'storyEwan' }) },
      ],
    },
    // The fire: root and stone, a trap and a brand, and what they take.
    fire: {
      lines: [
        'Root and stone. That is what a Husk is. Root burns.',
        'I can build a trap for one. And a brand to drive it back.',
        `${resin} resin. ${logs} logs. Then I build.`,
      ],
      replies: [
        { text: 'Here. Build it.', when: stocked, next: 'built', effects: build },
        { text: "I'll bring them.", next: 'end', effects: told },
        { text: 'How do they work?', next: 'works', effects: told },
        meal,
      ],
    },
    // The stores hold it: build it, or leave it for now.
    ready: {
      lines: ["You've got what it takes.", 'Want a trap and a brand?'],
      replies: [
        { text: 'Yes. Build it.', next: 'built', effects: build },
        { text: 'Not now.', next: 'end' },
        { text: 'How do they work?', next: 'works' },
        meal,
      ],
    },
    built: {
      lines: ['Done. A trap, and a brand.', 'Light the trap after dark. Not before.'],
      replies: [
        { text: 'Thank you.', next: 'end' },
        { text: "I'll be careful.", next: 'end' },
      ],
    },
    works: {
      lines: [
        'Set the trap in a dead end. Light it after dark.',
        'Noise draws one in. Fire does the rest.',
        `The brand drives one back. ${brandSwings} swings.`,
      ],
      replies: [
        { text: 'Got it.', next: 'end' },
        { text: 'And what is left?', next: 'core' },
      ],
    },
    core: {
      lines: ['It leaves a core. Glowing. Hard to miss.', 'The door with the empty socket. It wants one.'],
      replies: [
        { text: 'Understood.', next: 'end' },
        { text: "I'll be careful.", next: 'end' },
      ],
    },
  },
  everyday: [
    // The day after he mended a broken piece (stage 8's dawn mend sets ewan.mended), before anything else he says.
    { text: "Mended another one last night. I don't ask who broke it.", when: { within: { flag: 'ewan.mended', days: 1 } } },
    { text: "With me today. Hold it steady. Don't talk.", when: { dutyToday: true } },
    // The last act, then the whisperers' act, then the wayfinders' act.
    { text: 'Cut extra planks today. Long ones. Heavy.', when: { act: [4] } },
    { text: "Your tools are sharp. Don't thank me. Just come back.", when: { act: [4] } },
    { text: "Quiet round here lately. I don't like quiet.", when: { act: [3, 4] } },
    { text: 'Keep your tools clean. You may want them soon.', when: { act: [3, 4] } },
    { text: 'Wayfinders wear through boots fast. Bring me yours.', when: { act: [2] } },
    { text: 'Straps wear. Check them before you go out.', when: { act: [2] } },
    { text: 'Mind the door. It sticks.', when: { days: [1, 3] } },
    { text: "New hands. Soft. That'll change.", when: { days: [1, 3] } },
    { text: 'You have calluses now. Good.', when: { days: [4, 8] } },
    { text: 'You lift with your legs now. Good.', when: { days: [4, 8] } },
    { text: "You're one of the ones who stays. I can tell.", when: { days: [9, Infinity] } },
    { text: 'Still good timber in the forest. Not for ever.', when: { days: [9, Infinity] } },
  ],
  storyTopics: [
    { step: 2, topic: 'what it is' },
    { step: 3, topic: 'who it was for' },
    { step: 4, topic: 'finishing it' },
  ],
};
