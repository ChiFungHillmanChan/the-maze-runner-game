import { CONFIG } from '../../config';
import { F, mission } from '../../story/ids';
import type { Cond, Effect, Script } from '../talk';

// Juno, the healer (spec §6.2): calm. She will help, but you need to do something for her first (the user's words):
// until you have worked a healer's duty beside her (duty.juno) she asks for that help, at any level of trust, and the
// first time after it she is warmer. Her remedy is earned the same way: her line about it needs special.juno, which
// only that duty unlocks (ruling P2-R43). The common set, plus those lines. Her story starts with the bandages she keeps
// in ink on her wrist, and goes on to the night she ran out, what she cannot treat and the store she trusts you with.
// Phase 4 adds the greeting by name, her word on Ivo's wound once he is home (the same whoever brought him in), and a
// line or two for every act. Her wound lines name no one who brought him: a rescue that ended on his own two feet is
// still a rescue that ended with him home.

const met: Effect[] = [{ flag: 'met.juno' }, { trust: 'intro' }];
const warmed: Effect[] = [{ flag: 'juno.warm' }];
const greeted: Effect[] = [{ flag: 'juno.greeted' }];
const step = (n: 1 | 2 | 3 | 4): Effect[] => [{ flag: `story.juno.${n}` }, { trust: 'storyStep' }];
/** The step after the one before it, at this trust level or above: the later the step, the more trust it takes. */
const after = (n: 2 | 3 | 4): Cond => ({ trust: [n - 1 as 1 | 2 | 3, 3], flag: `story.juno.${n - 1}`, notFlag: `story.juno.${n}` });
/** The days just after the rescue, for the outcomes named: its mission done within five days (the rescue's end, whichever it was). */
const rescued = (...outcomes: ('home' | 'left' | 'lost')[]): Cond => ({ rescue: outcomes, within: { flag: mission('rescue'), days: 5 } });
/** The one day Ivo lies in her back room after a rescue that left him hurt: the day after it, and no other (beats/maptube stands him there only then). */
const abed: Cond = { ...rescued('left', 'lost'), since: { flag: mission('rescue'), days: 1 }, within: { flag: mission('rescue'), days: 1 } };
const meal = { text: 'I brought you something to eat.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: 'What are the ink marks on your wrist?', when: { notFlag: 'story.juno.1' }, next: 'wrist' };

export const JUNO: Script = {
  npc: 'juno',
  openers: [
    { when: { notFlag: 'met.juno' }, node: 'intro' },
    // Her greeting by name, once, in the first days after the newcomer has one.
    { when: { within: { flag: 'name', days: CONFIG.STORY.greetDays }, notFlag: 'juno.greeted' }, node: 'named' },
    // The first talk after a healer's duty worked beside her (duty.juno), once.
    { when: { flag: 'duty.juno', notFlag: 'juno.warm' }, node: 'warm' },
    // The rest of her story, as her trust allows: she brings it up herself.
    { when: after(2), node: 'ranOut' },
    { when: after(3), node: 'cannotTreat' },
    { when: after(4), node: 'theStore' },
    // Not everyone is in: while Ivo is out there, and on the evening he is left.
    { when: { phase: ['dusk'], flag: F.found, notFlag: mission('rescue') }, node: 'notAllIn' },
    { when: { phase: ['dusk'], rescue: ['left'], within: { flag: mission('rescue'), days: 0 } }, node: 'notAllIn' },
    // Left or lost, he is found hurt at his gate at dawn (spec 7.1): the evenings after, he is in her back room.
    { when: { phase: ['dusk'], rescue: ['lost', 'left'], within: { flag: mission('rescue'), days: 1 } }, node: 'tending' },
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
    notAllIn: {
      lines: ["One of ours isn't coming in tonight. I'll keep the lamp lit a while. It helps me, if nobody else."],
      replies: [
        { text: "I'm sorry, Juno.", next: 'end' },
        { text: 'Do you want company?', next: 'end' },
        meal,
      ],
    },
    tending: {
      lines: ["Ivo's in my back room, and I'm not leaving him long. He's asked for soup twice and a joke once. I've given him the soup."],
      replies: [
        { text: 'Tell him I asked after him.', next: 'end' },
        { text: 'Do you want company?', next: 'end' },
        meal,
      ],
    },
    evening: {
      lines: ["Everyone is in from the maze. That's a good day, whatever else happened in it."],
      replies: [
        { text: 'A good day, then.', next: 'end' },
        { text: 'Do you ever stop worrying?', next: 'end' },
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
      lines: ["You've stopped flinching at every sound. Good. Come and find me before a cut goes bad, not after."],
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
        'When cloth comes in off the wrecks, I wash my wrist and draw them all again.',
        "So I always know, to the half. I never want to reach for one and find there isn't one.",
      ],
      replies: [
        { text: "That's a careful way to keep count.", next: 'end', effects: step(1) },
        { text: "Then I'll help you keep the lines long.", next: 'end', effects: step(1) },
      ],
    },
    // The greeting by name, once.
    named: {
      lines: [
        "{name}. It suits you. I'd been calling you 'the new one' in my head, and it never felt kind.",
        'How is your head? A name coming back can bring a headache with it. Come here and let me look.',
      ],
      replies: [
        { text: "It's fine. Mostly.", next: 'end', effects: greeted },
        { text: 'It still feels borrowed, the name.', next: 'end', effects: greeted },
      ],
    },
    // Step 2: the night the cloth ran out, which is why every bandage is cut in half.
    ranOut: {
      lines: [
        "I told you I cut every bandage in half. I didn't tell you the night I started.",
        'The fever went round the base, and the cloth that came in off the wrecks was gone by the second night.',
        "I used my own sleeve. Then Rook's. Then whatever anyone handed me through the door, and nobody asked what for.",
        'Nobody died. But I stood in an empty store at dawn and knew how close it had been. Everything gets halved now.',
      ],
      replies: [
        { text: 'You did all anyone could.', next: 'end', effects: step(2) },
        { text: "I'll bring you every scrap of cloth I find.", next: 'end', effects: step(2) },
      ],
    },
    // Step 3: what she cannot treat.
    cannotTreat: {
      lines: [
        "You've seen me bind a wound. I'd like to tell you about the ones I can't.",
        'Some people wake in the night with nothing. No name, no face, not even a bad dream to point at. Just a hole where the before should be.',
        "I sit with them. I bring water. There's no herb for it, and I hate that more than I'd tell anyone.",
        "So I put a hand on a shoulder and say, 'You're here. You're here.' It's the only thing I've found that helps.",
      ],
      replies: [
        { text: "I'll say it to anyone who needs it.", next: 'end', effects: step(3) },
        { text: 'Then I will sit up with you, some night.', next: 'end', effects: step(3) },
      ],
    },
    // Step 4: the store, and a key she has never given anyone.
    theStore: {
      lines: [
        "Come round the back. There's something I'd like you to know.",
        'The store. Herbs on the top shelf, cloth below, and the halves in the tin. Nobody but me has ever seen it in order.',
        "If I'm not here and someone is bleeding, you take what you need. Don't ask. You'll know what to reach for.",
        "That's all. A shelf. But I've never said it to anyone before.",
      ],
      replies: [
        { text: "I'll look after it.", next: 'end', effects: step(4) },
        { text: "I won't take a thing I don't need.", next: 'end', effects: step(4) },
      ],
    },
  },
  everyday: [
    // A healer's duty with her today.
    { text: "The board sent you to me today. Good. Herbs first, then we'll see who needs binding up.", when: { dutyToday: true } },
    // Her remedy, which only a duty with her unlocks: said on the day her special does and the two after.
    { text: "I've put a remedy by for you, in case. You'll most likely never need it. That's the best kind.", when: { flag: 'special.juno', within: { flag: 'special.juno', days: 2 } } },
    // Ivo's wound, in the days after the rescue: his leg, whoever brought him home. Gated on the rescue's mission day.
    // His map tube is out where he fell only until it is handed to Pell (the mission `maptube`).
    { text: "Ivo's leg is clean, set and bound. It was stone that pinned him, and it could have been far worse. He'll limp for a while, no more.", when: rescued('home') },
    { text: "Ivo is asleep at last. He may sleep all day, I've said so, and I'll argue with anyone who says different.", when: rescued('home') },
    { text: "Ivo spent a night out there on that leg. I've set it, and I sit with him. He'll mend, slowly, if he lets himself.", when: abed },
    { text: "Ivo asks every morning for his map tube. I tell him it's out where he fell, and he goes quiet. That's how I know it hurts.", when: { ...rescued('left', 'lost'), notFlag: mission('maptube') } },
    // Help her first: until you have worked a healer's duty beside her, she asks, whatever your trust.
    { text: "I'm low on herbs. Pick the ones in the bed behind my house and bring them to me, and I'll have more time for you.", when: { notFlag: 'duty.juno' } },
    { text: 'Help me first. A basket of herbs, a bandage bound. Then ask me anything you like.', when: { notFlag: 'duty.juno' } },
    // The last act, then the whisperers' act, then the wayfinders' act: the later the act, the sooner its lines.
    { text: "Come and let me look you over before anything big. Anything at all. I want my hands on you first.", when: { act: [4] } },
    { text: "People are quiet in the way they get before something. I'd rather you were rested for it.", when: { act: [4] } },
    { text: "People are holding their cups tighter lately. I notice these things, and I don't like noticing them.", when: { act: [3, 4] } },
    { text: "If something is frightening you, tell me before it turns into a headache. It always does.", when: { act: [3, 4] } },
    { text: "You're out in the maze every day now. Drink before you go, and tell me about an ankle before it swells.", when: { act: [2] } },
    { text: 'Hands first, always. Wayfinders think of their legs. It is the palms that tear.', when: { act: [2] } },
    { text: "Drink when you're thirsty, rest when you're dizzy. Most people here manage neither.", when: { days: [1, 3] } },
    { text: "If your head aches, it's the light. Everyone's does, the first days. It passes.", when: { days: [1, 3] } },
    { text: 'You have colour in your face now. You looked like chalk when they brought you in.', when: { days: [4, 8] } },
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
