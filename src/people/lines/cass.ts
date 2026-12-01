import { CONFIG } from '../../config';
import { mission } from '../../story/ids';
import { metLate, type Cond, type Effect, type Reply, type Script } from '../talk';

// Cass, a wayfinder (spec §6.2): quiet, steady, the best at reading the walls; she runs the far zones. Few words, and she
// listens more than she talks. Her story starts with the tune she hums, which is the walls'. Phase 4 finishes it: why
// she hums, the rhythm she teaches you once you run, and what the tune is to her now. She greets you by name, and she
// cares about the rescue's outcome, since Ivo is her friend: warm when he is brought in, quiet when he is not, and
// holding on to the one thing she can when he is lost: that somebody found him. Left or lost, he comes home hurt
// (spec 7.1): the evening he is left he is still out there; the day after, he lies at Juno's, and then he is up. Her
// talks of it last two days, so they say where he was found and who took him in, not where he lies.
// Her act lines lead her talk by day and have an evening each at the fire, and each later step of her story is offered
// by a talk of its own once the one before is told.

const met: Effect[] = [{ flag: 'met.cass' }, { trust: 'intro' }];
const step = (n: number): Effect[] => [{ flag: `story.cass.${n}` }, { trust: 'storyStep' }];
const step1 = step(1);
const [step2, step3, step4] = [step(2), step(3), step(4)];
/** The greeting by name, said once: the story chain's step 0 (the walk counts a chain as one flag). */
const greeted: Effect[] = [{ flag: 'story.cass.0' }];
const meal: Reply = { text: 'I brought you something to eat.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] };
const introReplies: Reply[] = [
  { text: "What's the far side like?", next: 'far', effects: met },
  { text: 'Why are you so quiet?', next: 'quiet', effects: met },
  { text: "I'll leave you be.", next: 'end', effects: met },
];
const story: Reply = { text: "What's that tune you hum on your way to the gate?", when: { notFlag: 'story.cass.1' }, next: 'hum' };
/** What offers step `n`: step n-1 told, and her trusting you enough to say more (the third waits for you to run). */
const asks = (n: number, extra: Cond = {}): Cond => ({ flag: `story.cass.${n - 1}`, notFlag: `story.cass.${n}`, trust: [2, 3], ...extra });
/** Ivo's word for her, when he asked you to tell her (ivo.leave), from her talk after a left or a lost Ivo. */
const passOn: Reply = { text: 'Ivo asked me to tell you something.', when: { flag: 'ivo.leave' }, next: 'grumbler' };
/** What you can answer her talk of an Ivo lost in the night, with his map tube still out there or not. */
const lostReplies: Reply[] = [
  { text: "I'm sorry, Cass.", next: 'end' },
  { text: "I'll tell you whenever you ask.", next: 'end' },
  passOn,
];
/** A reaction to the rescue's ending, for `days` after it. */
const after = (flag: string, days: number): Cond => ({ flag, within: { flag, days } });

export const CASS: Script = {
  npc: 'cass',
  openers: [
    { when: metLate('cass'), node: 'lateIntro' },
    { when: { notFlag: 'met.cass' }, node: 'intro' },
    // The rescue's ending, while it is fresh: an Ivo left, one lost in the night, one who came back alone, one brought in.
    { when: { ...after('rescue.left', 2), since: { flag: 'rescue.left', days: 1 } }, node: 'leftHurt' },
    { when: after('rescue.left', 2), node: 'left' },
    // While his map tube lies out there she speaks of it; once it is handed to Pell (the mission `maptube`), she does not.
    { when: { ...after('rescue.lost', 2), notFlag: mission('maptube') }, node: 'lost' },
    { when: after('rescue.lost', 2), node: 'lostTubeIn' },
    { when: { flag: 'rescue.alone', within: { flag: 'rescue.home', days: 1 } }, node: 'cameAlone' },
    { when: { ...after('rescue.home', 1), notFlag: 'rescue.alone' }, node: 'brought' },
    { when: { within: { flag: 'name', days: CONFIG.STORY.greetDays }, notFlag: 'story.cass.0' }, node: 'greet' },
    { when: asks(4), node: 'askMeaning' },
    { when: asks(3, { act: [2, 3, 4] }), node: 'askRhythm' },
    { when: asks(2), node: 'askVoice' },
    { when: { act: [4], phase: ['dusk'] }, node: 'duskFour' },
    { when: { act: [3], phase: ['dusk'] }, node: 'duskThree' },
    { when: { act: [2], phase: ['dusk'] }, node: 'duskTwo' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "You're the new one.",
        "I'm Cass. I run the far side, out past where the others like to go.",
        "You'll have a lot of questions. Ask them slowly. I'm not going anywhere till morning.",
      ],
      replies: introReplies,
    },
    lateIntro: {
      lines: [
        "We haven't spoken. I've heard you about the place, though. I hear most things.",
        "I'm Cass. I run the far side, out past where the others like to go.",
        "If you've questions, ask them slowly. I'm not going anywhere till morning.",
      ],
      replies: introReplies,
    },
    far: {
      lines: ['Long. The walls out there are older, I think. They move slower, and they grumble about it.'],
      replies: [
        { text: 'It sounds lonely.', next: 'end' },
        { text: "I'd like to hear them one day.", next: 'end' },
      ],
    },
    quiet: {
      lines: ["Somebody has to listen. There's plenty of talking here already."],
      replies: [
        { text: 'Fair enough.', next: 'end' },
        { text: "I'll talk less, then.", next: 'end' },
      ],
    },
    evening: {
      lines: ["Sit, if you want. Only don't talk for a bit. The walls will start soon, and I like to hear them go."],
      replies: [
        { text: "I'll sit quietly.", next: 'end' },
        { text: "Doesn't it frighten you?", next: 'frighten' },
        meal,
      ],
    },
    wary: {
      lines: ["Not now. I'm listening."],
      replies: [
        { text: 'Sorry.', next: 'end' },
        { text: 'Listening to what?', next: 'listening' },
        meal,
      ],
    },
    known: {
      lines: ["You're learning where everything is. Good. It takes most people longer."],
      replies: [
        { text: 'What should I learn next?', next: 'shadows' },
        { text: "I'll let you rest.", next: 'end' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["You can stay. You're quiet when it matters. Most people aren't."],
      replies: [
        { text: 'Thank you.', next: 'end' },
        { text: 'Is something wrong?', next: 'loud' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["I don't say this to many people. I'm glad you're here. It's easier to listen with someone beside you."],
      replies: [
        { text: "I'll listen with you.", next: 'end' },
        { text: 'What do you hear?', next: 'song' },
        story,
        meal,
      ],
    },
    frighten: {
      lines: ["Every night. That's why I listen. Better to know where it's coming from."],
      replies: [
        { text: 'I never thought of it like that.', next: 'end' },
        { text: "Then I'll listen too.", next: 'end' },
      ],
    },
    listening: {
      lines: ['The walls. Always the walls. Come back later.'],
      replies: [
        { text: 'All right.', next: 'end' },
        { text: "I'll come back.", next: 'end' },
      ],
    },
    shadows: {
      lines: ["Where the shadows fall at noon. When nothing else tells you which way you're facing, they do."],
      replies: [
        { text: "I'll watch the shadows.", next: 'end' },
        { text: 'I hope I never need to.', next: 'end' },
      ],
    },
    loud: {
      lines: ["No. The walls were loud last night, that's all. Louder than I like."],
      replies: [
        { text: "Then I'm glad you're home.", next: 'end' },
        { text: 'Get some rest, Cass.', next: 'end' },
      ],
    },
    song: {
      lines: ["Something like a song. Don't laugh. Slow, and the same every night. Nearly the same."],
      replies: [
        { text: "I'm not laughing.", next: 'end' },
        { text: 'Nearly?', next: 'end' },
      ],
    },
    fed: {
      lines: ['Oh. Thank you. I never remember to eat after a run.'],
      replies: [
        { text: "Now you won't have to.", next: 'end' },
        { text: 'Eat it slowly.', next: 'end' },
      ],
    },
    // ---- the rescue's ending ----
    brought: {
      lines: [
        "He's home. I heard the gate, and then I heard his voice, and I didn't know which to listen to first.",
        "You went back for him. I'll remember that.",
      ],
      replies: [
        { text: "He's alive. That's the main thing.", next: 'end' },
        { text: 'I would do it again.', next: 'end' },
      ],
    },
    cameAlone: {
      lines: [
        "He's back. On his own, after two dawns. He says you got him into the cache.",
        'That kept him alive. Thank you for that part.',
      ],
      replies: [
        { text: 'I should have gone back sooner.', next: 'end' },
        { text: "He's tougher than he looks.", next: 'end' },
      ],
    },
    // Lost in the night: found, by day, and gone by morning, whether you stayed out or came home; found again at his
    // gate at dawn, hurt. All she holds is the first.
    lost: {
      lines: [
        "You found him, and he's home now, mending. I keep coming back to that. Somebody found him.",
        "He left his map tube out where he fell. One day I'll want to hear all he said to you out there. Not all of it yet.",
      ],
      replies: lostReplies,
    },
    // The same, once his map tube is in Pell's hands: nothing of it lies out there now.
    lostTubeIn: {
      lines: [
        "You found him, and he's home now, mending. I keep coming back to that. Somebody found him.",
        "One day I'll want to hear all he said to you out there. Not all of it yet.",
      ],
      replies: lostReplies,
    },
    // The evening he is left: he is out there tonight.
    left: {
      lines: [
        "You came back without him. I won't ask you why.",
        "I'd have stayed out and listened for him till morning. That's all. Not now.",
      ],
      replies: [
        { text: "I couldn't carry him.", next: 'end' },
        { text: "I'm sorry, Cass.", next: 'end' },
        passOn,
      ],
    },
    // From the morning after, for two days: he dragged himself to his gate in the night, and Juno took him in.
    leftHurt: {
      lines: [
        'He got himself to his gate in the night, on that leg. We found him there at dawn. Juno took him in.',
        "I won't ask you why you came back without him. Not now.",
      ],
      replies: [
        { text: "I couldn't carry him.", next: 'end' },
        { text: "I'm sorry, Cass.", next: 'end' },
        passOn,
      ],
    },
    // Ivo's word for her, when he asked you to pass it on (as you left him: ivo.leave).
    grumbler: {
      lines: [
        'The Grumbler. Too wide.',
        "He always swung out round that stretch to hear it grumble. I told him it would cost him one day. So that's him telling me I was right. He hated that.",
        'Thank you for bringing it. He was still talking out there, then. That sounds like him.',
      ],
      replies: [
        { text: 'He was.', next: 'end' },
        { text: "I'm sorry, Cass.", next: 'end' },
      ],
    },
    // ---- the greeting, the later steps and the act lines ----
    greet: {
      lines: ["{name}. Good. A name's easier to listen for than 'the new one'."],
      replies: [
        { text: 'Thanks, Cass.', next: 'end', effects: greeted },
        { text: "I'll listen for yours too.", next: 'end', effects: greeted },
      ],
    },
    askVoice: {
      lines: ["Sit a moment. I'd like to tell you why I hum."],
      replies: [
        { text: "I'm listening.", next: 'voice' },
        { text: 'Not now.', next: 'end' },
        meal,
      ],
    },
    voice: {
      lines: [
        'The far side is a long way from anyone. Some days I run from first light to the bell and nobody hears me say a word.',
        'One evening I went to speak and nothing came. Only air. It came back after a moment, but I stood there afraid it never would.',
        "So now I hum, all day, even when nobody's near. If the tune comes out, I still have a voice. That's all it is.",
        "When you run, I'll teach you to read how the walls move, the way I do. Then you won't have to take my word for any of it.",
      ],
      replies: [
        { text: 'You still have a voice, Cass.', next: 'end', effects: step2 },
        { text: 'Hum as loud as you like.', next: 'end', effects: step2 },
      ],
    },
    askRhythm: {
      lines: ["You're running now. Come to the gate before dusk. Bring your ears."],
      replies: [
        { text: "I'm coming.", next: 'rhythm' },
        { text: 'Not tonight.', next: 'end' },
        meal,
      ],
    },
    rhythm: {
      lines: [
        "Stand at the gate when the bell has gone, and don't look. Just listen. Low, low, high, then a long one. Say it with me.",
        'The low ones are the stone waking. The high one is a corridor letting go. The long one means it has settled where it wants to be.',
        "If you're ever out there and you hear the high one with the gate still ahead of you, don't stop to be sure. Run.",
      ],
      replies: [
        { text: 'Low, low, high, long.', next: 'end', effects: step3 },
        { text: "I'll practise at the gate.", next: 'end', effects: step3 },
      ],
    },
    askMeaning: {
      lines: ["I've been wondering whether to tell you what the tune is for. I think I will."],
      replies: [
        { text: 'Tell me.', next: 'meaning' },
        { text: 'Whenever you like.', next: 'end' },
        meal,
      ],
    },
    meaning: {
      lines: [
        "I told you it was the walls' tune. That was only half of it.",
        'Every time it came out right, I knew I was still someone. That is why I kept it up. I thought it was the maze I was holding on to.',
        "It isn't the walls' any more. It's mine. I hum it when I'm glad, too, and not for the walls at all.",
        "So when you hear it from the gate at the end of a day, that's me coming home. Hum it back.",
      ],
      replies: [
        { text: "I'll hum it back.", next: 'end', effects: step4 },
        { text: "Then I'll always listen for you.", next: 'end', effects: step4 },
      ],
    },
    duskTwo: {
      lines: ["You've started listening before you speak. That's most of running."],
      replies: [
        { text: 'I had a good teacher.', next: 'end' },
        { text: 'Is it, really?', next: 'end' },
        meal,
      ],
    },
    duskThree: {
      lines: ["The fire's quiet tonight. Everyone's listening to something. I'm not sure it's the walls."],
      replies: [
        { text: 'What do you hear?', next: 'end' },
        { text: "I'll listen with you.", next: 'end' },
        meal,
      ],
    },
    duskFour: {
      lines: ["When it comes to it, I'll be at the gate. If you can't find me, hum."],
      replies: [
        { text: 'Low, low, high, long.', next: 'end' },
        { text: "I'll find you.", next: 'end' },
        meal,
      ],
    },
    hum: {
      lines: [
        "You heard that? It isn't really a tune. It's the walls.",
        'Every stretch of the maze grinds its own way when it moves. Low, low, high. A long one, then a stop.',
        "I hum it back to myself as I go. If I can hum it, I can find my way home. That's how I keep my routes.",
        "Mara thinks I hum to keep my nerve. I let her think so. It's simpler.",
      ],
      replies: [
        { text: "I won't tell Mara.", next: 'end', effects: step1 },
        { text: "I'd like to learn it one day.", next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    // How the walls sound before they move, once she trusts you a little: the third and fourth days after you met (the
    // window ruling P2-R11 gave Rook's word), since a plain level-1 line would hold from the intro on and leave the
    // bands nothing.
    {
      text: 'Stand by the gate as dusk ends. The stone gives a little tick, like ice on a pond, as the gates shut. Then the walls start to grind.',
      when: { trust: [1, 3], since: { flag: 'met.cass', days: 2 }, within: { flag: 'met.cass', days: 3 } },
    },
    // The acts, by day, ahead of the bands (which are Act 1's).
    { text: 'You run now. Listen before a corner, not after it. After is too late to be any use.', when: { act: [2] } },
    // The rescue's hint, before it: it names nobody, and says nobody will go missing.
    { text: 'The maze sounds different near the bell. Wayfinders who stay out late on their own run sometimes find what the day missed.', when: { act: [2] } },
    { text: "The nights are louder than they were. Or I'm listening harder. I can't tell which, and I don't like that.", when: { act: [3] } },
    { text: 'People have stopped humming at their work. I notice when a sound goes.', when: { act: [3] } },
    { text: 'Before we go anywhere, I want to hear the far side once more.', when: { act: [4] } },
    { text: "I've been humming louder lately. So anyone who needs to can find me.", when: { act: [4] } },
    { text: "Sit in the shade when you can. Nobody's legs work properly, the first few days.", when: { days: [1, 3] } },
    { text: "You're still finding your bearings. That's all right. We all had to, once.", when: { days: [1, 3] } },
    { text: 'You walk quieter now. I noticed.', when: { days: [4, 8] } },
    { text: 'The east wall was loud last night. Did you hear it? No? You will.', when: { days: [4, 8] } },
    { text: 'Some nights I dream the walls are still. I wake up and listen until I hear them.', when: { days: [9, Infinity] } },
    { text: "You don't fill every quiet with talk. I like that about you.", when: { days: [9, Infinity] } },
  ],
  storyTopics: [
    { step: 2, topic: "fearing she'll forget her own voice" },
    { step: 3, topic: 'teaching you the rhythm' },
    { step: 4, topic: 'what it means' },
  ],
};
