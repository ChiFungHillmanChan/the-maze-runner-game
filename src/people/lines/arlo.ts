import { mission } from '../../story/ids';
import type { Cond, Effect, Reply, Script } from '../talk';

// Arlo, the herder's hand, a stranger the maze swallows, found at the west gate at dawn (spec 5.2; `came.arlo`, by day
// 34 at the latest): anxious, apologetic and careful, afraid of losing what he has only just learned. The newcomer
// greets him, as with Tove. His day lines start the day he comes, `came.arlo`, four in place of the six. His story starts with the pebbles he moves from one pocket to the
// other each night, one for every name and face he is afraid to lose (ruling P2-R45: a keepsake, nothing written on his
// skin, and no tally of days, which is Rook's). Steps 2 to 4 are openers, said unprompted once he trusts you and a day
// has passed: the first name he lost (it was yours), the stone he forgot the reason for, and why he stays. His lines
// for the acts and the rescue lead in his everyday, from the day he comes.

const met: Effect[] = [{ flag: 'met.arlo' }, { trust: 'intro' }];
/** The flag of the day he comes: found at a gate at dawn (people/lives cameFlag). */
const CAME = 'came.arlo';
/** From the day he comes. */
const came: Cond = { flag: CAME };
/** The rescue's end in the days before he heard of it: its mission done within five days, once he has come. */
const ended = (outcome: 'home' | 'lost' | 'left'): Cond => ({ flag: CAME, rescue: [outcome], within: { flag: mission('rescue'), days: 5 } });
/** His first days here, after a rescue that ended before he came: he hears of it then. */
const firstDays = (outcome: 'home' | 'lost' | 'left'): Cond => ({ flag: CAME, within: { flag: CAME, days: 4 }, rescue: [outcome] });
/** A reaction, said in the days after the rescue ends or in his first days up, whichever comes later. */
const reaction = (text: string, outcome: 'home' | 'lost' | 'left') => [{ text, when: ended(outcome) }, { text, when: firstDays(outcome) }];
const step = (n: number): Effect[] => [{ flag: `story.arlo.${n}` }, { trust: 'storyStep' }];
const step1 = step(1);
const greeted: Effect[] = [{ flag: 'arlo.greeted' }];
const meal: Reply = { text: 'I brought you something to eat.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] };
// Two days after you meet him, so there have been nights to move the pebbles over (ruling P2-R34).
const story: Reply = {
  text: 'Why do you keep pebbles in your pockets?',
  when: { notFlag: 'story.arlo.1', since: { flag: 'met.arlo', days: 2 } },
  next: 'pebbles',
};

export const ARLO: Script = {
  npc: 'arlo',
  openers: [
    { when: { notFlag: 'met.arlo' }, node: 'intro' },
    // You are named by the time he comes: he says it once, and asks to hear it again.
    { when: { flag: 'name', notFlag: 'arlo.greeted' }, node: 'greet' },
    // His story, a step a day at the soonest.
    { when: { trust: [1, 3], flag: 'story.arlo.1', notFlag: 'story.arlo.2', since: { flag: 'story.arlo.1', days: 1 } }, node: 'storyFirst' },
    { when: { trust: [1, 3], flag: 'story.arlo.2', notFlag: 'story.arlo.3', since: { flag: 'story.arlo.2', days: 1 } }, node: 'storyForgot' },
    { when: { trust: [2, 3], flag: 'story.arlo.3', notFlag: 'story.arlo.4', since: { flag: 'story.arlo.3', days: 2 } }, node: 'storyStay' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        'Sorry, what day is it? Someone told me, and it went straight out of my head.',
        "I'm Arlo. They say you were found out there yourself, not long ago. You don't look it. You look like you know where everything is.",
      ],
      replies: [
        { text: "You'll learn it all quickly.", next: 'end', effects: met },
        { text: "It's the same day it was this morning.", next: 'today', effects: met },
        { text: 'What do you remember?', next: 'remember', effects: met },
      ],
    },
    today: {
      lines: ["Right. Yes. Good. I'll hang on to that."],
      replies: [
        { text: 'Good idea.', next: 'end' },
        { text: "You're welcome.", next: 'end' },
      ],
    },
    remember: {
      lines: ["A smell like rain on hot stone. That's all. Is that strange?"],
      replies: [
        { text: 'Not strange at all.', next: 'end' },
        { text: "It's more than I had.", next: 'end' },
      ],
    },
    // Once, as soon as you have a name.
    greet: {
      lines: ["{name}. Yes. I've got it. Good.", 'Say it to me again some time, would you? Not now. Some time when I might have lost it.'],
      replies: [
        { text: "I'll say it whenever you like.", next: 'end', effects: greeted },
        { text: "You've got it now. That's what matters.", next: 'end', effects: greeted },
        { text: 'It was yours to ask for.', next: 'end', effects: greeted },
      ],
    },
    evening: {
      lines: ['Is it still the same day? It feels like it ought to be tomorrow by now.'],
      replies: [
        { text: 'Still today, for a little while.', next: 'end' },
        { text: 'Get some sleep, Arlo.', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["Sorry, Fen's watching. I'm meant to be counting the goats."],
      replies: [
        { text: 'How many are there?', next: 'goats' },
        { text: "I'll leave you to it.", next: 'end' },
        meal,
      ],
    },
    known: {
      lines: ["Oh, good. Someone who knows what they're doing."],
      replies: [
        { text: "I'm not sure I do.", next: 'notSure' },
        { text: "How's Fen treating you?", next: 'fen' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["You don't mind me asking things twice. Most people do. They're polite about it, but they do."],
      replies: [
        { text: 'Ask as often as you like.', next: 'end' },
        { text: 'Why do you ask twice?', next: 'twice' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["There's a pebble in my left pocket for you now. So I don't lose you. I hope that's all right."],
      replies: [
        { text: 'Of course it is.', next: 'end' },
        { text: "I'm not going anywhere.", next: 'end' },
        story,
        meal,
      ],
    },
    goats: {
      lines: ['Five. I think. They keep moving.'],
      replies: [
        { text: 'Start again from the gate.', next: 'end' },
        { text: 'Good luck.', next: 'end' },
      ],
    },
    notSure: {
      lines: ["You look like you do. That's half of it, isn't it?"],
      replies: [
        { text: 'Maybe it is.', next: 'end' },
        { text: "Then we'll both look like it.", next: 'end' },
      ],
    },
    fen: {
      lines: ["She's said nine words to me. I counted. Three of them were 'not like that'."],
      replies: [
        { text: "She'll warm up.", next: 'end' },
        { text: 'She was the same with me, at first.', next: 'end' },
      ],
    },
    twice: {
      lines: ["In case the answer's changed. Things change here. Haven't you noticed?"],
      replies: [
        { text: 'I have.', next: 'end' },
        { text: 'Not the important things.', next: 'end' },
      ],
    },
    fed: {
      lines: ['Is this supper? Have I had supper? Thank you, either way.'],
      replies: [
        { text: 'This is supper.', next: 'end' },
        { text: "Eat it and you'll know.", next: 'end' },
      ],
    },
    pebbles: {
      lines: [
        'These? Please don\'t laugh. One for every name and face I\'m afraid of losing. They start in my left pocket.',
        "The day they found me, someone told me their name, and it was gone before they'd finished. So I picked a stone up off the path and said the name over it, and it stayed.",
        "Every night I take them out one at a time, say what each one is for, and move it to the other pocket. If I can't say, it's only a stone, and I've lost whatever it was.",
        "If I lose the names, I think I'll lose the rest of me with them. Whatever's left. It isn't much of a plan. It's the only one I've got.",
      ],
      replies: [
        { text: "It's a good plan.", next: 'end', effects: step1 },
        { text: 'Ask me whenever you forget.', next: 'end', effects: step1 },
      ],
    },
    // Step 2: the first name he lost.
    storyFirst: {
      lines: [
        "I've worked out whose name it was. The first one I lost, I mean. The one I picked the first stone up for.",
        "It was yours. Everyone was saying it the day they found me. I heard it a dozen times, and by supper it had gone.",
        "I asked Kit at dusk. She said it back as if she'd been waiting all day to be asked. I put it on a flat stone from the pen path.",
        "I'm telling you so you know you were first. I think that's worth knowing.",
      ],
      replies: [
        { text: "I'm honoured. I'll say it again whenever.", next: 'end', effects: step(2) },
        { text: "You've kept it since. That matters more.", next: 'end', effects: step(2) },
      ],
    },
    // Step 3: what he forgot, and Fen's way with it.
    storyForgot: {
      lines: [
        'One night I took them all out and one was only a stone. I could not remember what it was for.',
        'I sat on the pen path until Fen found me. She asked what I was doing. I told her. She did not laugh.',
        "She took the stone, looked at it for a long time, and said, 'A goat, probably.' Then she gave it back and told me to go to bed.",
        "I keep it on the left of the others now, as the goat one. I still don't know who it was really for. But I know where to put it.",
      ],
      replies: [
        { text: 'A goat is as good a name as any.', next: 'end', effects: step(3) },
        { text: 'Fen was kind. In her way.', next: 'end', effects: step(3) },
      ],
    },
    // Step 4: why he stays.
    storyStay: {
      lines: [
        'I used to think the plan was to hold every name myself, so nothing could be taken.',
        "It was a bad plan. I can't hold them. What's kept me here isn't the stones. It's that someone says them back. Kit at dusk. Fen at the pen, crossly. You.",
        "So I've decided to stay with all of you, whatever comes. I'd rather forget in company than remember alone.",
        "There are fewer stones in my left pocket now. I put some on the pen wall, where Fen can see them. If I lose a name, they'll still be there for someone to find.",
      ],
      replies: [
        { text: "You're not alone, Arlo.", next: 'end', effects: step(4) },
        { text: "I'll say them back to you, always.", next: 'end', effects: step(4) },
      ],
    },
  },
  // From the day he comes: four, in place of the six. The day itself has the one that needs no night here behind it
  // (ruling P2-R34), whichever day that is; then the first pair, in turn by day, until his first week is out.
  everyday: [
    // The rescue (it may have ended before he comes, or end after): in the five days after it ends, or in his first
    // days here if it ended before he came, whichever act that is. Each line is said under both gates. He may or
    // may not have known Ivo, but he has a stone for every name he is told.
    ...reaction("Everyone says Ivo's name with a smile. That's an easy one to keep. I've a stone for it already.", 'home'),
    ...reaction("They say you went out after Ivo. I've put a stone aside for that. It's yours, not his.", 'home'),
    ...reaction("They say Ivo was hurt out there, badly. I've a stone for him, so he's kept while he mends. I hope that's all right.", 'lost'),
    ...reaction('They say Ivo lay out a whole night on that leg. I say his name over his stone at night, quietly. Is that all right?', 'lost'),
    ...reaction("People stop talking when I ask how Ivo got hurt. I've a stone for him anyway. Somebody should keep it.", 'left'),
    ...reaction("I don't know what happened out there, and I'm not going to ask. I keep Ivo's name while he mends, in case it helps.", 'left'),
    // The acts.
    { text: "Everyone's gone quiet near the gate. I don't know why. I've learned not to ask twice. Mostly.", when: { ...came, act: [2] } },
    { text: "Fen says the wayfinders all look tired. She'd know, she says. I think she wants to be one.", when: { ...came, act: [2] } },
    { text: "People keep their voices low now, and their eyes on the forest. I notice. Nobody expects me to.", when: { ...came, act: [3] } },
    { text: "Fen says to keep the goats off the straw by the workshop. I forgot why. It stuck anyway.", when: { ...came, act: [3] } },
    { text: "Everyone's saying each other's names more. I think that's a good sign. Is it?", when: { ...came, act: [4] } },
    { text: "Fen says if the pen gets crowded, I'm to stay beside her. I've put a stone in my pocket for that.", when: { ...came, act: [4] } },
    // The day he comes: the one line that needs no night here.
    { text: "What day is it? Don't tell me. I had it a moment ago. It's in one of my pockets.", when: { ...came, within: { flag: CAME, days: 0 } } },
    { text: 'The goats know me now. One does, anyway. It bit me, but I think kindly.', when: { ...came, within: { flag: CAME, days: 6 } } },
    { text: "What day is it? Don't tell me. I had it a moment ago. It's in one of my pockets.", when: { ...came, within: { flag: CAME, days: 6 } } },
    { text: 'Fen let me feed the goats on my own today. She watched the whole time, but still.', when: { since: { flag: CAME, days: 7 } } },
    { text: "I've stopped asking the day quite so often. Every other hour now. That's progress.", when: { since: { flag: CAME, days: 7 } } },
  ],
  storyTopics: [
    { step: 2, topic: 'the first name he lost' },
    { step: 3, topic: 'what he forgot' },
    { step: 4, topic: 'staying' },
  ],
};
