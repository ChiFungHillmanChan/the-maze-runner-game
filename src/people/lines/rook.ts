import type { Effect, Reply, Script } from '../talk';

// Rook, the leader (spec §6.2): fair, tired, and carrying the base. He meets the newcomer once the base has found them
// and tells of the one custom the base keeps, the dusk count (spec 5.3), then offers the walk round. Its flag keeps its
// old name, `rook.rules`, for old saves. The common set, plus the count, his word on the maze, the
// story's acts (how the rescue ended; the nights turning bad), the council once the way out is found, and the choice of
// when to go. His word on how the rescue ended (Act 2) and on the nights (Act 3) is said once each, so neither stands in
// front of his own talk for the rest of its act. His flags are at the script's cap (the chains count once), so he has
// no greeting by name of his own.

const met: Effect[] = [{ flag: 'met.rook' }, { trust: 'intro' }];
/** The dusk count told: the flag keeps its old name (F.rules), for old saves. */
const counted: Effect[] = [{ flag: 'rook.rules' }];
const step1: Effect[] = [{ flag: 'story.rook.1' }, { trust: 'storyStep' }];
const step = (n: 2 | 3 | 4): Effect[] => [{ flag: `story.rook.${n}` }, { trust: 'storyStep' }];
const meal = { text: 'I brought you something to eat.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
/** The walk round, offered again from the questions asked about the count, while there is daylight for it. */
const tour = { text: 'Show me round, then.', when: { phase: ['day' as const] }, next: 'end', effects: [{ flag: 'rook.tour' }] };
const story = { text: 'What are the marks scratched on the gatepost?', when: { notFlag: 'story.rook.1' }, next: 'marks' };
/** A talk said once: every reply to it, the story's and the meal's too, sets `mark`. */
const once = (mark: string, replies: Reply[]): Reply[] => replies.map((r) => ({ ...r, effects: [...(r.effects ?? []), { flag: mark }] }));

export const ROOK: Script = {
  npc: 'rook',
  openers: [
    { when: { notFlag: 'met.rook' }, node: 'intro' },
    { when: { notFlag: 'rook.rules' }, node: 'rules' },
    // The council, from the morning after the code and the box are both done (stage 6): Act 4, which is exactly when the
    // council's mission opens (actFor reads its needs, `code` and `box`). He calls it at the evening fire, as its card
    // says: at dusk and into the night, when the four wayfinders are home to say their part. Before then he says to come
    // to the fire at dusk, and calls nothing. Read as the act rather than as the two missions and a day: a day range
    // makes the script's walk ten times longer, and two more flags are no room it has.
    { when: { act: [4], notFlag: 'rook.council', phase: ['dusk', 'night'] }, node: 'councilOffer' },
    { when: { act: [4], notFlag: 'rook.council' }, node: 'councilLater' },
    // Once it has been called: the choice of the night (tomorrow only), then the word that it is set.
    { when: { flag: 'council.tomorrow' }, node: 'settled' },
    { when: { flag: 'rook.council' }, node: 'choice' },
    // The personal story, in turn: each is offered at his next talk until it is taken up.
    { when: { trust: [2, 3], flag: 'story.rook.1', notFlag: 'story.rook.2' }, node: 'lostOffer', everyday: true },
    { when: { trust: [2, 3], flag: 'story.rook.2', notFlag: 'story.rook.3' }, node: 'changeOffer', everyday: true },
    { when: { trust: [3, 3], act: [3, 4], flag: 'story.rook.3', notFlag: 'story.rook.4' }, node: 'standOffer', everyday: true },
    // The acts: how the rescue ended, in Act 2; the nights turning, in Act 3. Level 0 keeps his wary node.
    // Each said once (`rook.ivo`, one mark for the three: the rescue ends one way only).
    { when: { act: [2], rescue: ['home'], trust: [1, 3], notFlag: 'rook.ivo' }, node: 'ivoBack', everyday: true },
    { when: { act: [2], rescue: ['lost'], trust: [1, 3], notFlag: 'rook.ivo' }, node: 'ivoLost', everyday: true },
    { when: { act: [2], rescue: ['left'], trust: [1, 3], notFlag: 'rook.ivo' }, node: 'ivoLeft', everyday: true },
    { when: { act: [3], trust: [1, 3], notFlag: 'rook.watch' }, node: 'watch', everyday: true },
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
        "You won't remember anything from before the maze. None of us did. It doesn't get easier, but it gets quieter.",
        "I'm Rook. Most days I'm the one holding this place together.",
      ],
      replies: [
        { text: 'Where am I?', next: 'rules', effects: met },
        { text: 'Who are all of you?', next: 'rules', effects: met },
        { text: "Why can't I remember anything?", next: 'rules', effects: met },
      ],
    },
    // The dusk count (spec 5.3): the one thing the base asks of everyone. Why nobody goes out is Mara's, the first night.
    // The node keeps its old id, as its flag keeps its old name.
    rules: {
      lines: [
        "I'll answer what I can. First, the one thing we ask of everyone here.",
        'At dusk, when the bell goes, come to the fire. We count heads, every one of us, every night.',
        "If a name is missing, we say it aloud, once. Then we keep a place for them.",
        "That's all. If there's light left, I'll walk you round the place: cookhouse, fields, the healer, the Chart House, the fire.",
      ],
      replies: [
        { text: "I'll be there.", next: 'end', last: "Good. I'll be counting.", effects: counted },
        { text: 'Why count?', next: 'whyCount', effects: counted },
        { text: 'Who started it?', next: 'whoStarted', effects: counted },
        // The walk round, offered with the count and only while there is daylight for it: the tour runs in the day.
        { text: 'Yes. Show me round.', when: { phase: ['day'] }, next: 'end', effects: [...counted, { flag: 'rook.tour' }] },
      ],
    },
    whyCount: {
      lines: [
        "Because the maze takes names. A name said aloud at the fire is one it hasn't got.",
        'Mara tells the rest better than I do. Ask her tonight, once the gates are shut.',
      ],
      replies: [
        { text: 'All right.', next: 'end' },
        { text: "I'll ask her.", next: 'end' },
        tour,
      ],
    },
    whoStarted: {
      lines: ["Hollis, I think, before any of us. Ask him and he'll say he can't remember. Most days I believe him."],
      replies: [
        { text: 'Fair enough.', next: 'end' },
        { text: "I'll ask him.", next: 'end' },
        tour,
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
      lines: ["Sit with me a minute. I don't say this often: I'm glad they found you when they did."],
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
    // The story's acts. Each stands in for his trust's node, with its own two replies, the story and the meal.
    ivoBack: {
      lines: ["Ivo's home. Up, complaining, and eating everything he's given. I've never been so glad to hear someone grumble."],
      replies: once('rook.ivo', [
        { text: 'Is he all right?', next: 'ivoWell' },
        { text: 'Anyone would have done it.', next: 'anyone' },
        story,
        meal,
      ]),
    },
    ivoWell: {
      lines: ["Bruised, hungry, and not to be told to rest. So: himself. Juno wants him by the fire where she can watch him."],
      replies: [
        { text: "That's a relief.", next: 'end' },
        { text: "I'll look in on him.", next: 'end' },
      ],
    },
    anyone: {
      lines: ["No. They wouldn't. Most would have stayed in and told themselves it was too late. You went. I won't forget it."],
      replies: [
        { text: 'I was frightened the whole way.', next: 'end' },
        { text: "I'd do it again.", next: 'end' },
      ],
    },
    ivoLost: {
      lines: ["They found Ivo at his gate at dawn, in a bad way. Juno took him in. For one night his name went unanswered at the count. Only the one."],
      replies: once('rook.ivo', [
        { text: "I'm sorry, Rook.", next: 'sorry' },
        { text: 'Could I have done more?', next: 'more' },
        story,
        meal,
      ]),
    },
    ivoLeft: {
      lines: ["You left Ivo out there. I'm not going to pretend I know what I'd have done. I'd like to think I'd have stayed. I don't know."],
      replies: once('rook.ivo', [
        { text: "I couldn't carry him.", next: 'sorry' },
        { text: "I've thought of nothing else.", next: 'more' },
        story,
        meal,
      ]),
    },
    sorry: {
      lines: ["Thank you. He'll say it was nobody's fault, and then complain about the cold for a week. Let him."],
      replies: [
        { text: 'He will.', next: 'end' },
        { text: "I'll hold him to it.", next: 'end' },
      ],
    },
    more: {
      lines: ["Don't go through it again. It won't change anything. I've tried it with every day I've lost, and it never has."],
      replies: [
        { text: "I'll try to stop.", next: 'end' },
        { text: "I don't think I can yet.", next: 'end' },
      ],
    },
    watch: {
      lines: ["The nights have gone wrong. Nobody says it. They just sleep badly and talk less. A base that is afraid starts to keep things from me."],
      replies: once('rook.watch', [
        { text: 'What do you want me to do?', next: 'watchDo' },
        { text: "I've noticed it too.", next: 'noticed' },
        story,
        meal,
      ]),
    },
    watchDo: {
      lines: ["Nothing rash. Watch, and tell me what you're sure of. Not what you suspect. A suspicion spreads faster than anything out there."],
      replies: [
        { text: 'Understood.', next: 'end' },
        { text: "And if I'm only half sure?", next: 'end' },
      ],
    },
    noticed: {
      lines: ["Good. Then there are two of us worried, and that's one more than I had last week."],
      replies: [
        { text: 'Worry is not a plan.', next: 'end' },
        { text: "I'll keep my eyes open.", next: 'end' },
      ],
    },
    // The personal story's later steps.
    lostOffer: {
      lines: ["Sit a moment. You asked about the marks once. There's a name that goes with them, and I never gave it you."],
      replies: [
        { text: "I'm listening.", next: 'lost' },
        { text: 'Another time.', next: 'end' },
      ],
    },
    lost: {
      lines: [
        "Hester. They found her the week they found me, and for a while she was the only other one who kept a count.",
        "She went to look at a wall that had moved, near dusk. She said she'd be back before the gates shut. I said fine.",
        "I heard them shut from the cookhouse, and I didn't run. I stood there with a bowl in my hands.",
        "I've told myself ten ways that running wouldn't have helped. I've never believed one of them.",
      ],
      replies: [
        { text: "It wasn't yours to stop.", next: 'end', effects: step(2) },
        { text: 'Did you tell anyone?', next: 'end', effects: step(2) },
      ],
    },
    changeOffer: {
      lines: ["I want to ask you something. Not as the one who gives out the duties. As someone who's heard you talk."],
      replies: [
        { text: 'Ask.', next: 'change' },
        { text: 'Not now.', next: 'end' },
      ],
    },
    change: {
      lines: [
        "The count. It keeps people alive, and I'd ask for it again tomorrow. It's the one thing here I never let anyone skip.",
        "So: if you could change one thing about how this place is run, what would it be? Say it straight. I'd rather be told than obeyed.",
      ],
      replies: [
        { text: 'Let whoever saw a thing say so before you decide.', next: 'changeHeard', effects: step(3) },
        { text: 'Let people say out loud what they are afraid of.', next: 'changeHeard', effects: step(3) },
      ],
    },
    changeHeard: {
      lines: ["Hm. I've heard worse from people who've been here years. I'll think on it. I won't promise you anything, so don't wait on one."],
      replies: [
        { text: "That's all I ask.", next: 'end' },
        { text: "Don't think too long.", next: 'end' },
      ],
    },
    standOffer: {
      lines: ["Come and sit with me. This one is heavier, and I'd rather say it once."],
      replies: [
        { text: 'Go on.', next: 'stand' },
        { text: 'Not today.', next: 'end' },
      ],
    },
    stand: {
      lines: [
        "A day will come when I have to put something in front of everyone and ask them to choose. Something that can't be undone.",
        "They'll look at me first. They always do. And I'll be tired, and I'll want to give an order and have it over.",
        "When it comes, stand next to me. Not in front, not behind. Where they can see you. If I'm wrong, say so out loud.",
      ],
      replies: [
        { text: "I'll stand there.", next: 'end', effects: step(4) },
        { text: "If you're wrong, I'll say so.", next: 'end', effects: step(4) },
      ],
    },
    // Act 4: the council, and the night to go.
    councilOffer: {
      lines: [
        'You found the door, {name}. And the box is open.',
        'Then we decide it here, all of us, at the fire.',
        'Twenty bullets, and twenty of us. It has to be all of us, or it is not leaving.',
      ],
      replies: [
        { text: 'Yes. Call them.', next: 'end', effects: [{ flag: 'rook.council' }] },
        { text: 'Why everyone?', next: 'whyAll' },
        { text: 'Not yet.', next: 'end' },
      ],
    },
    // By day, and at dawn: the wayfinders are out past the gates, or not yet up. The council waits for the evening fire.
    councilLater: {
      lines: [
        'You found the door, {name}. And the box is open.',
        'Then we decide it at the fire, all of us, with the four wayfinders home.',
        'Come to the fire at dusk, when the bell goes. I will call them then.',
      ],
      replies: [
        { text: "I'll be there.", next: 'end' },
        { text: 'At dusk, then.', next: 'end' },
      ],
    },
    whyAll: {
      lines: ["Because it's all of us who would go, or all of us who would stay. One person shouldn't hold that. Not even me."],
      replies: [
        { text: 'Then call them.', next: 'end', effects: [{ flag: 'rook.council' }] },
        { text: 'Give me a little longer.', next: 'end' },
      ],
    },
    choice: {
      lines: [
        "They've heard it all, and the fire's gone quiet. So that's what we know. What's left is when.",
        "Tomorrow night, if you're ready. Not yet is allowed, too. I'll ask again.",
      ],
      replies: [
        { text: 'Tomorrow night.', next: 'settled', effects: [{ flag: 'council.tomorrow' }] },
        { text: 'Not yet.', next: 'end' },
      ],
    },
    settled: {
      lines: ['Tomorrow night, then. At dusk we walk to the door together.', 'Sleep tonight. Nobody sleeps tomorrow.'],
      replies: [
        { text: "I'll be ready.", next: 'end' },
        { text: 'Is everyone coming?', next: 'everyone' },
      ],
    },
    everyone: {
      lines: ["Everyone who will. I won't drag anyone, and I won't leave anyone who asks to come."],
      replies: [
        { text: "That's right.", next: 'end' },
        { text: "I'm afraid too.", next: 'end' },
      ],
    },
    marks: {
      lines: [
        'Every morning I scratch a mark into the old post by the south gate. One for each day since they found me.',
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
    // His word on the maze (ruling P2-R11): the second and third days after he told of the count, once the nights have made
    // the point for him, so never before day 3. A plain days-2-onward would hold for good, ahead of the bands, and leave
    // them nothing.
    {
      text: "You've stood at the count now. Anyone outside when the gates shut dies. That's why we count before they do.",
      when: { since: { flag: 'rook.rules', days: 2 }, within: { flag: 'rook.rules', days: 3 } },
    },
    { text: 'Drink water. People forget to in the first days, and then they fall over.', when: { days: [1, 3] } },
    { text: "If anyone gives you trouble, come to me. Don't try to sort it out yourself.", when: { days: [1, 3] } },
    { text: "You've stopped jumping at every sound. That's how I know you're settling in.", when: { days: [4, 8] } },
    { text: "I've stopped worrying about you so much. From me, that's a compliment.", when: { days: [4, 8] } },
    { text: 'Some nights I wonder how long we can keep this going. Then it gets light, and we do.', when: { days: [9, Infinity] } },
    { text: "You've been here long enough to have opinions. I'd like to hear them some time.", when: { days: [9, Infinity] } },
  ],
  again: "Easy. Take a breath. I'm Rook. …Have I said that to you already? I say it to everyone.",
  storyTopics: [
    { step: 2, topic: 'the first person he lost' },
    { step: 3, topic: 'what you would change' },
    { step: 4, topic: 'standing with him at the council' },
  ],
};
