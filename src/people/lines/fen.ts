import { CONFIG } from '../../config';
import { mission } from '../../story/ids';
import { metLate, type Cond, type Effect, type Reply, type Script } from '../talk';

// Fen, the herder (spec §6.2): she dislikes newcomers until you help with the animals. Until you have worked a duty
// beside her she is curt, and the first time after it she thaws, once (a bandage from you counts as well, so the thaw
// does not name the goats). The common set, plus those lines. Her story starts with the one goat that is hers, and
// goes on through its name, a goat she lost and the next kid (steps 2 to 4 are openers, said unprompted once she trusts
// you and a day has passed; the last one plays her scene). Her lines for the acts and the rescue lead in her everyday.

const met: Effect[] = [{ flag: 'met.fen' }, { trust: 'intro' }];
const introReplies: Reply[] = [
  { text: "Why don't you like newcomers?", next: 'why', effects: met },
  { text: 'Can I help with the goats?', next: 'help', effects: met },
  { text: "I'll keep my distance.", next: 'end', effects: met },
];
const thawed: Effect[] = [{ flag: 'fen.thaw' }];
const step = (n: number, more: Effect[] = []): Effect[] => [{ flag: `story.fen.${n}` }, { trust: 'storyStep' }, ...more];
const step1 = step(1);
const greeted: Effect[] = [{ flag: 'fen.greeted' }];
const meal = { text: 'I brought you something to eat.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: 'You talk to the grey goat more than the others. Why?', when: { notFlag: 'story.fen.1' }, next: 'grey' };
/** The days just after the rescue ended this way: its mission done within five days, in whatever act that is. */
const rescued = (outcome: 'home' | 'lost' | 'left'): Cond => ({ rescue: [outcome], within: { flag: mission('rescue'), days: 5 } });
/** The one day Ivo lies at Juno's after a rescue that ended this way: the day after it, and no other (beats/maptube stands him there only then). */
const abed = (outcome: 'lost' | 'left'): Cond => ({ ...rescued(outcome), since: { flag: mission('rescue'), days: 1 }, within: { flag: mission('rescue'), days: 1 } });

export const FEN: Script = {
  npc: 'fen',
  openers: [
    { when: metLate('fen'), node: 'lateIntro' },
    { when: { notFlag: 'met.fen' }, node: 'intro' },
    // Her word on the name you were given, in the days after it comes back, once.
    { when: { within: { flag: 'name', days: CONFIG.STORY.greetDays }, notFlag: 'fen.greeted' }, node: 'greet' },
    // The first talk after a duty worked beside her (duty.fen), once.
    { when: { flag: 'duty.fen', notFlag: 'fen.thaw' }, node: 'thaw' },
    // Her story, a step a day at the soonest.
    { when: { trust: [2, 3], flag: 'story.fen.1', notFlag: 'story.fen.2', since: { flag: 'story.fen.1', days: 1 } }, node: 'storyName' },
    { when: { trust: [2, 3], flag: 'story.fen.2', notFlag: 'story.fen.3', since: { flag: 'story.fen.2', days: 1 } }, node: 'storyLoss' },
    // The last at the pen, where she works some part of every day: its scene is her in the straw with the kid.
    { when: { trust: [3, 3], flag: 'story.fen.3', notFlag: 'story.fen.4', since: { flag: 'story.fen.3', days: 2 }, at: ['pen'] }, node: 'storyKid' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "You're the new one. I can tell. You walk like the ground might move.",
        "Fen. I keep the goats. Don't chase them, don't feed them, and don't give them names.",
        "And don't expect me to be nice to you because you're new. Everyone was new once.",
      ],
      replies: introReplies,
    },
    lateIntro: {
      lines: [
        "You're the one they found by the south gate. You've kept away from my pen till now. Good.",
        "Fen. I keep the goats. Don't chase them, don't feed them, and don't give them names.",
        "And don't expect me to be nice to you because we've only just met. Everyone was new once.",
      ],
      replies: introReplies,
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
    // Once, in the days after the name comes back.
    greet: {
      lines: ['{name}. So that is what you answer to.', "It'll do. I'll use it when I need you to move. Don't expect it more often than that."],
      replies: [
        { text: 'Thanks, Fen.', next: 'end', effects: greeted },
        { text: 'Use it whenever you like.', next: 'end', effects: greeted },
        { text: "Don't wear it out.", next: 'end', effects: greeted },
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
    // Step 2: the name itself.
    storyName: {
      lines: [
        "Stay a minute. I'll say this once, and not at the fence.",
        "You never asked what the name was. I noticed. That's why I'm telling you.",
        "Bryn. I've said it to a goat every morning and to nobody else. I don't know if Bryn was a brother or a friend, or just a name that stuck to me on the way up.",
        "Some days I say it and my chest goes tight. Other days it's only a word. I can't tell whether the name is fading or I am.",
      ],
      replies: [
        { text: 'Bryn.', next: 'end', effects: step(2) },
        { text: "It's still a name, whatever it feels like.", next: 'end', effects: step(2) },
      ],
    },
    // Step 3: a goat lost, and why she keeps the rest nameless.
    storyLoss: {
      lines: [
        "Sit. Not on the fence.",
        "Before they found you, the old brown nanny went down in the night. Nothing hurt her. She was just done. I sat with her till it got light.",
        "That's why the others have no names. Nameless ones I can hand back to the base like sacks of seed. You can't do that with one you've called something.",
        "I broke my own rule for the grey one. I'll lose her too, one day. I knew that when I said it. I said it anyway.",
      ],
      replies: [
        { text: "I'm sorry, Fen. That sounds hard.", next: 'end', effects: step(3) },
        { text: 'Maybe that is what a name is for.', next: 'end', effects: step(3) },
      ],
    },
    // Step 4: the next kid, and her scene at the pen.
    storyKid: {
      lines: [
        'She came in the night. A kid, brown like her grandmother, on her feet before I had dried my hands.',
        "I haven't named her. I told you what I think of names. But the grey one taught me something: a name isn't what makes the losing hurt. It's only what you say while you hold on.",
        "So you name this one, not me. Don't pick something stupid.",
        'Come out to the pen.',
      ],
      replies: [
        { text: 'Lead the way.', next: 'end', effects: step(4, [{ scene: 'storyFen' }]) },
        { text: "Are you sure? You don't give names.", next: 'end', effects: step(4, [{ scene: 'storyFen' }]) },
      ],
    },
  },
  everyday: [
    // A herder's day with her.
    { text: "Board says you're with me. Feed first, then the fence. Don't stand behind the big one.", when: { dutyToday: true } },
    // Curt, until you have been some use to her.
    { text: "What. I'm busy.", when: { trust: [0, 0], notFlag: 'duty.fen' } },
    { text: "If you're not here to work, you're upsetting the goats.", when: { trust: [0, 0], notFlag: 'duty.fen' } },
    // The days after the rescue, whichever act they fall in: Ivo, as the herder hears it. She cares for the goats, and a
    // little for the rest. Then her act lines again.
    { text: "Ivo came past the pen with the dawn still on him. Thanked the goats, not me. Typical.", when: rescued('home') },
    { text: "They say you went out after him. I won't say well done. The grey one might.", when: rescued('home') },
    { text: "They say you found him out there, and he's laid up at Juno's now. More than most would have done. Wipe your boots.", when: abed('lost') },
    { text: "The goats were off their feed the morning Ivo was carried in. They know a bad leg when they smell one.", when: rescued('lost') },
    { text: "Ivo's at Juno's, and the pen's been quiet since. Whatever you did out there, I'd rather not stir it.", when: abed('left') },
    { text: "I heard you left him, and he crawled to his gate on that leg. I'm not going to say a thing. I'm going to feed the goats.", when: rescued('left') },
    // The acts.
    { text: "Wayfinders go out past my pen every morning. I used to envy them. Now I just watch which ones come back dirty.", when: { act: [2] } },
    { text: "You've the look of someone who's been out there. Boots off, or stand at the gate.", when: { act: [2] } },
    { text: "The goats won't settle after dark lately. Something in the air, or in the people.", when: { act: [3] } },
    { text: "Whatever you're up to, keep it clear of the pen. Straw burns.", when: { act: [3] } },
    // Act 4: the kid, once she is born (step 4); before that, the pen.
    { text: "The kid's only just on her feet. If anyone's going anywhere, it can wait till she's weaned.", when: { act: [4], flag: 'story.fen.4' } },
    { text: "The kid follows me round the pen now. She answers to the name you gave her, when it suits her.", when: { act: [4], flag: 'story.fen.4' } },
    { text: "People have started looking at the pen the way you look at something you're leaving. I don't like it.", when: { act: [4] } },
    { text: "The grey one stands at the pen gate all day now, looking out. Goats know things. Or she's hungry.", when: { act: [4] } },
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
