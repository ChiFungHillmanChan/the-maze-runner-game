import type { Effect, Script } from '../talk';

// Rook, the leader (spec §6.2): fair, tired, and carrying the base. He meets the newcomer out of the cage and gives
// the three rules (§7, beat 2). The common set, plus the rules and his word on the maze.

const met: Effect[] = [{ flag: 'met.rook' }, { trust: 'intro' }];
const rules: Effect[] = [{ flag: 'rook.rules' }];
const step1: Effect[] = [{ flag: 'story.rook.1' }, { trust: 'storyStep' }];
const meal = { text: 'I brought you something to eat.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: 'What are the marks scratched on the cage rim?', when: { notFlag: 'story.rook.1' }, next: 'marks' };

export const ROOK: Script = {
  npc: 'rook',
  openers: [
    { when: { notFlag: 'met.rook' }, node: 'intro' },
    { when: { notFlag: 'rook.rules' }, node: 'rules' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        'Easy. Take a breath. Nobody here is going to hurt you.',
        "You won't remember anything from before the cage. None of us did. It doesn't get easier, but it gets quieter.",
        "I'm Rook. Most days I'm the one holding this place together.",
      ],
      replies: [
        { text: 'Where am I?', next: 'rules', effects: met },
        { text: 'Who are all of you?', next: 'rules', effects: met },
        { text: "Why can't I remember anything?", next: 'rules', effects: met },
      ],
    },
    rules: {
      lines: [
        "I'll answer what I can. The rules first, though. Everyone hears them on their first day.",
        'Be friendly to each other.',
        'Everyone has a duty. Be part of the team and work.',
        'Never go out into the maze.',
      ],
      replies: [
        { text: "I'll keep them.", next: 'end', effects: rules },
        { text: 'Why never the maze?', next: 'whyMaze', effects: rules },
        { text: 'Who made them?', next: 'whoMade', effects: rules },
      ],
    },
    whyMaze: {
      lines: [
        "You'll hear why tonight, once the gates are shut.",
        "When you do, remember you're on the right side of the wall. That's all the third rule is.",
      ],
      replies: [
        { text: 'All right.', next: 'end' },
        { text: "That isn't much of an answer.", next: 'end' },
      ],
    },
    whoMade: {
      lines: ['Everyone who came up before you, a bit at a time. Each one is there because we learned it the hard way.'],
      replies: [
        { text: 'Fair enough.', next: 'end' },
        { text: 'And if someone breaks one?', next: 'broken' },
      ],
    },
    broken: {
      lines: ["Then we sit down and talk it through, all of us, out loud. It's happened before. We're still here."],
      replies: [
        { text: 'Good.', next: 'end' },
        { text: "I'll remember that.", next: 'end' },
      ],
    },
    evening: {
      lines: ["Sit down, if you like. It's the one hour of the day nobody needs me for anything."],
      replies: [
        { text: "I'll sit a while.", next: 'end' },
        { text: 'Just passing.', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["If it's important, go on. If not, it'll have to wait. There's a lot to get through today."],
      replies: [
        { text: 'It can wait.', next: 'end' },
        { text: 'Is there anything I can do?', next: 'help' },
        meal,
      ],
    },
    known: {
      lines: ["You're still here. Good. Most people spend the first days staring at the walls."],
      replies: [
        { text: 'How are you holding up?', next: 'tired' },
        { text: "I'll let you get on.", next: 'end' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["People listen to you a bit now. I've noticed. Be careful with that. It's heavier than it looks."],
      replies: [
        { text: 'Is that how it is for you?', next: 'weight' },
        { text: "I'll be careful.", next: 'end' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["Sit with me a minute. I don't say this often: I'm glad you came up when you did."],
      replies: [
        { text: 'So am I.', next: 'end' },
        { text: "What's on your mind?", next: 'after' },
        story,
        meal,
      ],
    },
    help: {
      lines: ["Do your duty, and do it properly. That's more help than you'd think."],
      replies: [
        { text: 'I will.', next: 'end' },
        { text: "That's all?", next: 'end' },
      ],
    },
    tired: {
      lines: ["Tired. I'm always tired. Ask me again on a day when nothing breaks, and I'll tell you then."],
      replies: [
        { text: "I'll hold you to that.", next: 'end' },
        { text: 'Get some sleep, Rook.', next: 'end' },
      ],
    },
    weight: {
      lines: ["Every day. Somebody always needs something, and there's only one of me."],
      replies: [
        { text: "There's more of us than you think.", next: 'end' },
        { text: 'Then let me take something off you.', next: 'end' },
      ],
    },
    after: {
      lines: ['Who holds this place together after me, if something happens. I think about it more than I should.'],
      replies: [
        { text: "Nothing's going to happen to you.", next: 'end' },
        { text: "Whoever it is won't be doing it alone.", next: 'end' },
      ],
    },
    fed: {
      lines: ["You didn't have to. Thank you. Most days I forget to eat until it's dark."],
      replies: [
        { text: "Eat it while it's warm.", next: 'end' },
        { text: 'Someone has to remind you.', next: 'end' },
      ],
    },
    marks: {
      lines: [
        'Every morning I scratch a mark into the rim of the cage. One for each day since I came up.',
        "A while back I had a fever. Two days of it, or three. I woke up at the healer's and couldn't tell you how long I'd been gone.",
        "So somewhere in there I missed a mark, and I don't know which day it was.",
        "Every mark after it might be wrong. It's a stupid thing to lose sleep over. I lose it anyway.",
      ],
      replies: [
        { text: "One day doesn't change much.", next: 'end', effects: step1 },
        { text: "Then we'll keep the count together from now on.", next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    // His word on the maze (ruling P2-R11): the second and third days after he gave the rules, once the nights have made
    // the point for him, so never before day 3. A plain days-2-onward would hold for good, ahead of the bands, and leave
    // them nothing.
    {
      text: "You've heard them now. Anyone outside when the gates shut dies. That's the third rule.",
      when: { since: { flag: 'rook.rules', days: 2 }, within: { flag: 'rook.rules', days: 3 } },
    },
    { text: 'Drink water. People forget to in the first days, and then they fall over.', when: { days: [1, 3] } },
    { text: "If anyone gives you trouble, come to me. Don't try to sort it out yourself.", when: { days: [1, 3] } },
    { text: "You've stopped jumping at every sound. That's how I know you're settling in.", when: { days: [4, 8] } },
    { text: "I've stopped worrying about you so much. From me, that's a compliment.", when: { days: [4, 8] } },
    { text: 'Some nights I wonder how long we can keep this going. Then it gets light, and we do.', when: { days: [9, Infinity] } },
    { text: "You've been here long enough to have opinions. I'd like to hear them some time.", when: { days: [9, Infinity] } },
  ],
  storyTopics: [
    { step: 2, topic: 'the first person he lost' },
    { step: 3, topic: 'what you would change' },
    { step: 4, topic: 'standing with him at the council' },
  ],
};
