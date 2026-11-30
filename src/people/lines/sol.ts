import type { Effect, Reply, Script } from '../talk';

// Sol (spec §6.2, §6.4): he never talks to anyone, and gives the newcomer no reply at all until the rescue (§7, beat 8).
// Until then, walking up to him gives one line of what he does instead. After it (Ivo brought in, or found and lost in
// the night; never when Ivo was left, which sets no `rescue`), he tells his story in three steps, a day apart: his
// first words; what he saw of the one who ran before and wrote everything down; and, in Act 3 once the newcomer has
// overheard something of them, where that writing went, which sets `sol.told` and plays his scene. The last is the one
// place he names the three who keep it, so it waits on `heard.1`. No common set, and no everyday lines: he has no small
// talk to give. He says nothing of pages or a sealed zone before Act 3.

const step = (n: 2 | 3 | 4): Effect[] => [{ flag: `story.sol.${n}` }, { trust: 'storyStep' }];
const told: Effect[] = [...step(4), { flag: 'sol.told' }, { scene: 'storySol' }];
const leave: Reply = { text: "I'll come by tomorrow.", next: 'end' };

export const SOL: Script = {
  npc: 'sol',
  silent: {
    when: { notFlag: 'rescue' },
    lines: [
      'Sol looks straight through you, and says nothing.',
      'Sol keeps his eyes on the ashes. Not a word.',
      'Sol turns his shoulder to you before you can speak.',
    ],
  },
  openers: [
    { when: { flag: 'rescue.lost', notFlag: 'story.sol.2' }, node: 'firstLost' },
    { when: { flag: 'rescue', notFlag: 'story.sol.2' }, node: 'first' },
    { when: { allFlags: ['story.sol.3', 'heard.1'], notFlag: 'story.sol.4', act: [3, 4], since: { flag: 'story.sol.3', days: 1 } }, node: 'told' },
    { when: { flag: 'story.sol.2', notFlag: 'story.sol.3', since: { flag: 'story.sol.2', days: 1 } }, node: 'saw' },
    { when: { flag: 'rescue', act: [1, 2] }, node: 'sitting' },
    // Acts 3 and 4: once Kit has set you listening and he has told you of the hut (step 3), he waits to be asked;
    // before both, he sits with you as before.
    { when: { allFlags: ['rescue', 'kit.tip', 'story.sol.3'], act: [3, 4], notFlag: 'sol.told' }, node: 'waiting' },
    { when: { flag: 'rescue', act: [3, 4], notFlag: 'sol.told' }, node: 'sitting' },
    { when: { flag: 'rescue', act: [3] }, node: 'afterTelling' },
    { when: { flag: 'rescue' }, node: 'close' },
  ],
  nodes: {
    // Step 2: his first words, to the one who went out after Ivo (brought in, or home on his own from the cache).
    first: {
      lines: [
        "You went out after him, {name}. I didn't think anyone here still would.",
        "I haven't talked in a long time. It isn't that I can't. I told somebody what I'd seen once, and it did no good, so I stopped.",
        "That's the most I've said in one go for ages. It sounds strange out loud.",
      ],
      replies: [
        { text: "You don't have to say any more.", next: 'end', effects: step(2) },
        { text: 'What was it you saw?', next: 'notYet', effects: step(2) },
      ],
    },
    firstLost: {
      lines: [
        "You went out there for him, {name}, and still couldn't keep the worst of it off him. I've seen it on your face since.",
        "He'll mend, Juno says. Nobody here says anything about the rest of it. I've had practice at saying nothing. It isn't lighter.",
        "I'll tell you why I stopped talking, if you'll sit with me for it. Not today. But I will.",
      ],
      replies: [
        { text: "I'll sit with you when you're ready.", next: 'end', effects: step(2) },
        { text: "I'd like to hear it.", next: 'notYet', effects: step(2) },
      ],
    },
    notYet: {
      lines: ['Not today. One thing is enough for a first day.', "Come and find me tomorrow. I'll still be here. I always am."],
      replies: [
        { text: 'I will.', next: 'end' },
        { text: 'Thank you, Sol.', next: 'end' },
      ],
    },
    // Step 3: what he saw. Nothing here names a page or a place the newcomer has not been told of.
    saw: {
      lines: [
        "There was somebody here before Mara's time who ran every zone and wrote it all down. Every night, by a lamp, in the hut I sleep in.",
        "They didn't come home one evening. The bell went, the gates shut, and their bed stayed made. That's all anyone ever said about it.",
        'I told Rook the writing mattered, that somebody ought to look after it. He said we lose people, and I should let them rest.',
        'After that nobody wanted to hear me say anything about it. So I stopped saying anything about anything.',
      ],
      replies: [
        { text: "I'm sorry nobody listened.", next: 'end', effects: step(3) },
        { text: "I'm listening now.", next: 'end', effects: step(3) },
      ],
    },
    // Step 4: where the writing went (Act 3, a fragment heard). The one place he names them.
    told: {
      lines: [
        "You've been creeping about, listening. I can tell by how you walk now. It's all right. I'm glad someone is.",
        'The morning after the writer didn\'t come home, three people went into that hut: Dace, Lio and Wren. They came out with their coats heavy and their faces shut.',
        "Two of them took a page each. Lio took none. I think he asked them not to let him. He can't keep his mouth shut when he's frightened.",
        "I've watched them meet in corners ever since. I never stopped them. I've wondered whether I should have. Now it's yours to decide.",
      ],
      replies: [
        { text: 'Thank you for telling me.', next: 'end', effects: told },
        { text: 'What do I do with it?', next: 'toldWhat', effects: told },
      ],
    },
    toldWhat: {
      lines: ["I don't know. That's why I'm giving it to you and not keeping it.", "Go and talk to them, if you can. Just don't let it sit in you the way it sat in me."],
      replies: [
        { text: 'I will.', next: 'end' },
        { text: "I'll think about it.", next: 'end' },
      ],
    },
    // Between the steps in Acts 1 and 2.
    sitting: {
      lines: ['Sit. Warm yourself. There is no hurry in me now.', "It's odd, having somebody who will sit. Don't take it away."],
      replies: [
        { text: "I'll sit a while.", next: 'end' },
        leave,
      ],
    },
    // Act 3, after Kit's tip and before he has told it: he asks for nothing, and waits.
    waiting: {
      lines: ["There's more I could tell you about that hut. I haven't forgotten it.", "Come back when you've heard enough to know what to ask. I'll say it plain then."],
      replies: [
        { text: "I'll come back.", next: 'end' },
        { text: 'Tell me now.', next: 'notNow' },
      ],
    },
    notNow: {
      lines: ['If I say it into the dark, somebody takes it for a story. Hear them for yourself first.'],
      replies: [
        { text: "That's fair.", next: 'end' },
        { text: "I'll go and listen.", next: 'end' },
      ],
    },
    afterTelling: {
      lines: ["I've said it. The sky didn't fall. Funny.", 'Whatever you do with it, do it before the rest of us have all gone quiet like me.'],
      replies: [
        { text: "I'll be careful.", next: 'end' },
        { text: 'You helped, Sol.', next: 'end' },
      ],
    },
    close: {
      lines: ["It's close now, isn't it. I can feel it, the way you feel rain.", 'Whatever you choose, I will keep the fire. Somebody should.'],
      replies: [
        { text: "I'll tell you how it goes.", next: 'end' },
        { text: 'Keep it warm for us.', next: 'end' },
      ],
    },
  },
  everyday: [],
  storyTopics: [
    { step: 2, topic: 'his first words' },
    { step: 3, topic: 'who ran before, and what they wrote' },
    { step: 4, topic: 'where the old pages went' },
  ],
};
