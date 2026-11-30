import { mission } from '../../story/ids';
import { metLate, type Cond, type Effect, type Reply, type Script } from '../talk';

// Wren, the farmer's hand and one of the whisperers (spec §6.2; §7, beats 9 and 12): dry, watchful, and kinder than
// she sounds; she notices more than she says. Caught at a meeting she sends you off with one dry line (ruling P2-R19);
// caught creeping up, she is cold for two days. She never says what the three of them keep until Act 3. Her story
// starts with the jar of buttons she keeps, one for everyone the base has found. It stays a jar of buttons: nothing
// is ever written, carved or crossed out for anyone.
//
// Act 3 (C17): she holds page 2, your own, kept since the base carried you in. At trust level 2 she hands it over when you next come to her (the `page` opener);
// confronting her, with four fragments and what Sol told you or with all six, takes it at a cost of trust (a reply in the
// branch each level's second reply leads to), and `page.wren` marks it handed over either way. Her steps 2 to 4 come to
// her, one a day, in Act 3. She names nobody but herself. With eight of the walk's nine flags taken, she has no room
// for the name and a greet-once, so she greets you by name in her lines (`{name}`), with no opener of its own.

const met: Effect[] = [{ flag: 'met.wren' }, { trust: 'intro' }];
const introReplies: Reply[] = [
  { text: 'Thank you, Wren.', next: 'end', effects: met },
  { text: 'Have you been here long?', next: 'long', effects: met },
  { text: 'Can I help in the fields?', next: 'fields', effects: met },
];
const step1: Effect[] = [{ flag: 'story.wren.1' }, { trust: 'storyStep' }];
const meal: Reply = { text: 'I brought you something to eat.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] };
const story: Reply = { text: 'Someone said you keep a jar of buttons. Is that true?', when: { notFlag: 'story.wren.1' }, next: 'buttons' };
const step = (n: 2 | 3 | 4): Effect[] => [{ flag: `story.wren.${n}` }, { trust: 'storyStep' }];
/** The page is handed over, whichever way it is had; confronting her costs trust and says how it was got. */
const given: Effect[] = [{ flag: 'page.wren' }];
const taken: Effect[] = [{ flag: 'confront.wren' }, { flag: 'page.wren' }, { trust: 'confront' }];
/** Four fragments and what Sol told you, or all six: either way, the same confrontation. Both may show at once. */
const withSol: Reply = {
  text: 'Sol told me who took the sheets. I have heard the rest myself.', when: { allFlags: ['heard.4', 'sol.told'], notFlag: 'page.wren' }, next: 'found', effects: taken,
};
/** The days just after the rescue ended with Ivo hurt, in Act 2: its mission done within five days. */
const hurt: Cond = { act: [2], rescue: ['lost', 'left'], within: { flag: mission('rescue'), days: 5 } };
/** The one day Ivo lies at Juno's after a rescue that ended this way: the day after it, and no other (beats/maptube stands him there only then). */
const abed: Cond = { ...hurt, since: { flag: mission('rescue'), days: 1 }, within: { flag: mission('rescue'), days: 1 } };
const withEars: Reply = { text: 'I heard every word out there. All of it.', when: { flag: 'heard.6', notFlag: 'page.wren' }, next: 'found', effects: taken };

export const WREN: Script = {
  npc: 'wren',
  openers: [
    { when: metLate('wren'), node: 'lateIntro' },
    { when: { notFlag: 'met.wren' }, node: 'intro' },
    { when: { within: { flag: 'spied.wren', days: 2 } }, node: 'cold' },
    { when: { act: [3, 4], trust: [2, 3], notFlag: 'page.wren' }, node: 'handOver' },
    { when: { act: [3, 4], trust: [1, 3], flag: 'story.wren.1', notFlag: 'story.wren.2', since: { flag: 'story.wren.1', days: 1 } }, node: 'sheets' },
    { when: { act: [3, 4], trust: [2, 3], flag: 'story.wren.2', notFlag: 'story.wren.3', since: { flag: 'story.wren.2', days: 1 } }, node: 'why' },
    { when: { act: [3, 4], trust: [2, 3], flag: 'story.wren.3', notFlag: 'story.wren.4', since: { flag: 'story.wren.3', days: 1 } }, node: 'wants' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "So you're the new one. I'm Wren. I work the fields with Bram, and I don't talk while I'm sowing.",
        'Bram does enough talking for the both of us. And for the beans.',
        "Welcome. I do mean it, even if I don't sound it.",
      ],
      replies: introReplies,
    },
    lateIntro: {
      lines: [
        "You're the one they found by the south gate. We've not spoken, have we? I'm Wren. I work the fields with Bram, and I don't talk while I'm sowing.",
        'Bram does enough talking for the both of us. And for the beans.',
        "Welcome, late as it is. I do mean it, even if I don't sound it.",
      ],
      replies: introReplies,
    },
    long: {
      lines: ['Long enough to lose track of the days. I keep other things instead.'],
      replies: [
        { text: 'What things?', next: 'things' },
        { text: "I'm sure I'll lose count too.", next: 'end' },
      ],
    },
    things: {
      lines: ['Oh, this and that. Ask me again when I know you better.'],
      replies: [
        { text: 'I will.', next: 'end' },
        { text: 'Fair enough.', next: 'end' },
      ],
    },
    fields: {
      lines: ["If the board says so. Bram will show you. Don't step on the rows."],
      replies: [
        { text: "I'll be careful.", next: 'end' },
        { text: 'Which ones are the rows?', next: 'end' },
      ],
    },
    cold: {
      lines: ["You came up on us low and quiet. I'd sooner you'd walked over and said hello like a person."],
      replies: [
        { text: "I'm sorry, Wren.", next: 'end' },
        { text: 'Would you have said hello back?', next: 'hello' },
      ],
    },
    hello: {
      lines: ["Maybe. We'll not know now, will we?"],
      replies: [
        { text: 'I suppose not.', next: 'end' },
        { text: 'Next time, then.', next: 'end' },
      ],
    },
    evening: {
      lines: ["Pull up some grass. I'm only resting my eyes."],
      replies: [
        { text: "I'll sit.", next: 'end' },
        { text: 'Goodnight, Wren.', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["Not now. I've seeds to sort."],
      replies: [
        { text: 'Sorry.', next: 'end' },
        { text: 'Can I help sort them?', next: 'seeds' },
        meal,
      ],
    },
    known: {
      lines: ["You're settling, {name}. I can tell. You've stopped standing in the middle of the paths."],
      replies: [
        { text: "I'm trying.", next: 'end' },
        { text: 'What gave it away?', next: 'gave' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["I'll tell you something for nothing. People here notice more than they let on. Me most of all."],
      replies: [
        { text: 'What have you noticed?', next: 'noticed' },
        { text: "I'll remember that.", next: 'end' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["You're good company, {name}. I don't say that lightly, and I won't say it twice."],
      replies: [
        { text: "Then I'll remember it.", next: 'end' },
        { text: 'Are you all right, Wren?', next: 'keeping' },
        story,
        meal,
      ],
    },
    seeds: {
      lines: ["No. You'd mix them up. Everyone does, the first time."],
      replies: [
        { text: 'Another day, then.', next: 'end' },
        { text: "I'll leave you to it.", next: 'end' },
        withSol,
        withEars,
      ],
    },
    gave: {
      lines: ["You look where you're going now, instead of up at the walls."],
      replies: [
        { text: "They're hard not to look at.", next: 'end' },
        { text: "I hadn't noticed.", next: 'end' },
        withSol,
        withEars,
      ],
    },
    noticed: {
      lines: ["That you're kind when you think nobody's looking. Don't let it go to your head."],
      replies: [
        { text: "I won't.", next: 'end' },
        { text: 'You were looking, then.', next: 'end' },
        withSol,
        withEars,
      ],
    },
    keeping: {
      lines: ["Tired, that's all. Tired of keeping things. Never you mind."],
      replies: [
        { text: "I'm here if you want to put them down.", next: 'end' },
        { text: "I won't pry.", next: 'end' },
        withSol,
        withEars,
      ],
    },
    fed: {
      lines: ['Well. Somebody raised you right, wherever it was.'],
      replies: [
        { text: "Eat it while it's hot.", next: 'end' },
        { text: 'I hope so.', next: 'end' },
      ],
    },
    buttons: {
      lines: [
        'Whoever told you talks too much. But yes.',
        'One button for everyone who has been found and brought in, each off the first shirt they were given here.',
        'Yours is in there. Brown, with a chip out of the edge. I took it off your first shirt before you ever saw it.',
        "Some of them are for people who aren't here any more. I don't take those out. Somebody ought to remember them.",
      ],
      replies: [
        { text: 'Thank you for keeping mine.', next: 'end', effects: step1 },
        { text: 'Could I see the jar some day?', next: 'end', effects: step1 },
      ],
    },
    // Act 3, trust level 2: she hands over page 2 when you next come to her.
    handOver: {
      lines: [
        'Come and sit. Mind the beans.',
        "I've held a page of yours since the day they carried you in. It's in your hand, not mine, and I'd sooner it were in your pocket than in mine.",
        "Don't show it round. Don't leave it lying in the rows.",
      ],
      replies: [
        { text: "Thank you, Wren. I'll keep it safe.", next: 'end', effects: given },
        { text: 'Why now?', next: 'whyNow', effects: given },
      ],
    },
    whyNow: {
      lines: ["You've been kind when you thought nobody saw. I notice. I told you I would."],
      replies: [
        { text: "I'll try to deserve it.", next: 'end' },
        { text: 'You do notice everything.', next: 'end' },
      ],
    },
    // Confronted with what you heard: the page is taken, and she knows it.
    found: {
      lines: [
        "So that's what the crouching was. I wondered about the rows. They've been trampled lately.",
        "I'd have told you, given time. Don't look at me like that. I would.",
        "Here. It was yours all along. Don't make me sorry.",
      ],
      replies: [
        { text: "I'm sorry it came to this.", next: 'end' },
        { text: "I'll look after it.", next: 'end' },
      ],
    },
    // Step 2: what was in your coat.
    sheets: {
      lines: [
        "I'll tell you what was in your coat the day they carried you in. Not all of it. Enough.",
        'Sheets, torn at the edges, written in a hurry, in your hand. Half a map of the road you came in by, a door, and under that: the walls do not move past here.',
        'At the bottom, six glyphs in order, and the words please get out. I read that last part three times. Then I folded the sheet into my coat as though I had never seen it.',
        'I say it to myself when I sow. Please get out. It sounds like a prayer, and a prayer is a good thing to sow to.',
      ],
      replies: [
        { text: 'Is that all it says?', next: 'end', effects: step(2) },
        { text: "I'm glad you kept it.", next: 'end', effects: step(2) },
      ],
    },
    // Step 3: why it is kept quiet.
    why: {
      lines: [
        'Because Rook would read it out at the fire, and then this would be a different place.',
        "I've seen what hope does when it's handed out loose. It sends people through the gate with a lamp and a good heart.",
        "So three of us keep it, and keep it apart, and keep quiet. Not for ever. Until there's something to do with it besides hope.",
        "Don't think it's easy. Every time someone laughs at the fire, I think: they don't know. And I'm the one who knows, and I'm not saying.",
      ],
      replies: [
        { text: 'That sounds lonely.', next: 'end', effects: step(3) },
        { text: "I'd have done the same.", next: 'end', effects: step(3) },
      ],
    },
    // Step 4: what she wants: the jar, carried out whole.
    wants: {
      lines: [
        "What do I want? Nobody's asked me that in a good while.",
        "I want the jar to go out of here with us. Every button in it, the ones for people who are here and the ones who aren't.",
        "Somebody ought to remember them somewhere that has a sky. That's all. It's not much, for what it weighs.",
        "If it comes to the night we go, I'll carry it myself. Don't offer to. I'd only say no.",
      ],
      replies: [
        { text: "I'll walk beside you.", next: 'end', effects: step(4) },
        { text: "We'll take every one.", next: 'end', effects: step(4) },
      ],
    },
  },
  everyday: [
    // Act 2: how the rescue ended (the talk is told which), then the wayfinder days. Ahead of the day bands.
    { text: "Ivo's home, and you had a hand in it. That's a good week's work, {name}. Sit before you fall down.", when: { act: [2], rescue: ['home'] } },
    { text: 'You went out there for him. Not everyone would. I noticed. I always notice.', when: { act: [2], rescue: ['home'] } },
    { text: "I've taken Ivo's button out of the jar, into my pocket, till he's on his feet. Don't tell me that's soft.", when: abed },
    { text: "I'm sorry about Ivo's leg. I won't tell you what to think of it, {name}. You'll manage that well enough yourself.", when: hurt },
    { text: "Wayfinder. You've got the look: sun in your eyes and the walls in your head.", when: { act: [2] } },
    { text: 'Eat something before you go out. People forget. Then they are no use to anyone.', when: { act: [2] } },
    { text: "You've been sniffing about lately. Don't think I haven't noticed. I'm not angry. Not yet.", when: { act: [3] } },
    { text: "The beans have come up and nobody's said a word. That's how you know it's a bad time.", when: { act: [3] } },
    { text: "I've sewn the lid on the jar a good deal tighter. If we're going, it comes with me.", when: { act: [4] } },
    { text: "You've the look of someone who's decided. Good. I'd rather follow that than guess.", when: { act: [4] } },
    { text: "Walk between the rows, not on them. Bram won't tell you. I will.", when: { days: [1, 3] } },
    { text: "You'll want to sleep all the time, the first days. Let yourself.", when: { days: [1, 3] } },
    { text: "The sun's found you at last. You've gone a bit brown across the nose.", when: { days: [4, 8] } },
    { text: "Bram says you've a good hand for tilling. Don't let him make a farmer of you.", when: { days: [4, 8] } },
    { text: "The beans are up again. Every year I'm surprised. If there are years, here.", when: { days: [9, Infinity] } },
    { text: "I've lost track of the days. Rook keeps them for all of us, poor man.", when: { days: [9, Infinity] } },
  ],
  caught: ["That's enough for one day.", 'Go on with you. Nothing to see.'],
  storyTopics: [
    { step: 2, topic: 'what they found' },
    { step: 3, topic: 'why they hide it' },
    { step: 4, topic: 'what she wants' },
  ],
};
