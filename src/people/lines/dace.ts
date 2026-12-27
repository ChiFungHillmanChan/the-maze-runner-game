import type { Effect, Reply, Script } from '../talk';

// Dace, the woodcutter's hand and one of the whisperers (spec §6.2; §7, beats 9 and 12): terse and guarded, and he
// would rather you did not follow him about. Caught at a meeting he says one curt thing and walks off (ruling P2-R19);
// caught creeping up, he is cold for two days. He never says what the three of them keep until Act 3. His story starts
// with a burn on his hand, which is not what he said it was.
//
// Act 3 (C17): he holds page 1, your own, kept since the base carried you in. At trust level 2 he hands it over when you next come to him (the `page` opener);
// confronting him, with four fragments and what Sol told you or with all six, takes it at a cost of trust (a reply in
// the branch each level's second reply leads to), and `page.dace` marks it handed over either way. His steps 2 to 4 come
// to him, one a day, in Act 3. He names nobody but himself. With eight of the walk's nine flags taken, he has no room
// for the name and a greet-once, so he greets you by name in his lines (`{name}`), with no opener of its own.
//
// In the beta (beta spec §7.8) he listens: he sits at the forest's edge and hears the walls before they move. Nobody
// fells trees now; the one he worked beside was cut, and the woodpile is a gap nobody remembers stacking.

const met: Effect[] = [{ flag: 'met.dace' }, { trust: 'intro' }];
const step1: Effect[] = [{ flag: 'story.dace.1' }, { trust: 'storyStep' }];
const meal: Reply = { text: 'I brought you something to eat.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] };
const story: Reply = { text: 'How did you burn your hand?', when: { notFlag: 'story.dace.1' }, next: 'burn' };
const step = (n: 2 | 3 | 4): Effect[] => [{ flag: `story.dace.${n}` }, { trust: 'storyStep' }];
/** The page is handed over, whichever way it is had; confronting him costs trust and says how it was got. */
const given: Effect[] = [{ flag: 'page.dace' }];
const taken: Effect[] = [{ flag: 'confront.dace' }, { flag: 'page.dace' }, { trust: 'confront' }];
/** Four fragments and what Sol told you, or all six: either way, the same confrontation. Both may show at once. */
const withSol: Reply = {
  text: 'Sol told me what you took out of my coat. I have heard the rest.', when: { allFlags: ['heard.4', 'sol.told'], notFlag: 'page.dace' }, next: 'found', effects: taken,
};
const withEars: Reply = { text: 'I heard every word you said out there.', when: { flag: 'heard.6', notFlag: 'page.dace' }, next: 'found', effects: taken };

export const DACE: Script = {
  npc: 'dace',
  openers: [
    { when: { notFlag: 'met.dace' }, node: 'intro' },
    { when: { within: { flag: 'spied.dace', days: 2 } }, node: 'cold' },
    { when: { act: [3, 4], trust: [2, 3], notFlag: 'page.dace' }, node: 'handOver' },
    { when: { act: [3, 4], trust: [1, 3], flag: 'story.dace.1', notFlag: 'story.dace.2', since: { flag: 'story.dace.1', days: 1 } }, node: 'truth' },
    { when: { act: [3, 4], trust: [2, 3], flag: 'story.dace.2', notFlag: 'story.dace.3', since: { flag: 'story.dace.2', days: 1 } }, node: 'why' },
    { when: { act: [3, 4], trust: [2, 3], flag: 'story.dace.3', notFlag: 'story.dace.4', since: { flag: 'story.dace.3', days: 1 } }, node: 'wants' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "Dace. I sit at the forest's edge and listen.",
        "You'll want to know everyone. That's fine. Just don't follow me about.",
        "I like my own company. That's all it is.",
      ],
      replies: [
        { text: 'Good to meet you, Dace.', next: 'end', effects: met },
        { text: 'Why would I follow you?', next: 'follow', effects: met },
        { text: 'Listen to what?', next: 'trees', effects: met },
      ],
    },
    follow: {
      lines: ["People get bored here. They start watching each other. Don't."],
      replies: [
        { text: 'All right.', next: 'end' },
        { text: "I wasn't going to.", next: 'end', last: "Good. Then we'll get on." },
      ],
    },
    // What he listens to (the node keeps its old id): the walls, which he names at dusk (S9 dace.build). Said by day and at
    // dusk alike: "Ask me at dusk" was said at dusk, just after he had named them (blind round 5).
    trees: {
      lines: ['The walls. They make a sound before they move. At dusk I can tell you which.'],
      replies: [
        { text: 'Understood.', next: 'end' },
        { text: 'Fair enough.', next: 'end' },
      ],
    },
    cold: {
      lines: ["I saw you creeping about. Don't do it again."],
      replies: [
        { text: "I wasn't spying.", next: 'end' },
        { text: "It won't happen again.", next: 'end' },
      ],
    },
    evening: {
      lines: ["Fire's for sitting. Not for talking."],
      replies: [
        { text: "Then I'll sit.", next: 'end' },
        { text: 'Goodnight, Dace.', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ['Busy.'],
      replies: [
        { text: 'Sorry.', next: 'end' },
        { text: 'Doing what?', next: 'work' },
        meal,
      ],
    },
    known: {
      lines: ["You're still about, then, {name}."],
      replies: [
        { text: 'Still about.', next: 'end' },
        { text: 'What do you hear out there?', next: 'minds' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["You're all right, {name}. You don't ask too much. Keep it that way."],
      replies: [
        { text: "I'll try.", next: 'end' },
        { text: 'And if I did?', next: 'ask' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["I don't trust easily. You know that. But I'd let you sit at the edge with me and listen. That's something, from me."],
      replies: [
        { text: 'That means a lot.', next: 'end' },
        { text: 'Only to listen?', next: 'forNow' },
        story,
        meal,
      ],
    },
    work: {
      lines: ['Work. Like you should be.'],
      replies: [
        { text: "I'm going.", next: 'end' },
        { text: 'Charming.', next: 'end' },
        withSol,
        withEars,
      ],
    },
    minds: {
      lines: ["The walls, mostly. And some nights, something under the base. Like breathing. I don't tell people."],
      replies: [
        { text: "I didn't know that.", next: 'end' },
        { text: 'Breathing?', next: 'end' },
        withSol,
        withEars,
      ],
    },
    ask: {
      lines: ["I'd stop talking to you. And I've only just started."],
      replies: [
        { text: "Then I won't.", next: 'end' },
        { text: "I'll take my chances.", next: 'end' },
        withSol,
        withEars,
      ],
    },
    forNow: {
      lines: ['For now.'],
      replies: [
        { text: "I'll take it.", next: 'end' },
        { text: "Then I'll earn the rest.", next: 'end' },
        withSol,
        withEars,
      ],
    },
    fed: {
      lines: ["Hm. Thanks. I'll eat it when nobody's watching."],
      replies: [
        { text: 'Enjoy it.', next: 'end' },
        { text: "Nobody's watching.", next: 'end' },
      ],
    },
    burn: {
      lines: [
        'This? The cookhouse. I grabbed a pot by the handle after it had sat on the coals.',
        "Stupid thing to do. It doesn't hurt now. Pulls a bit when it's cold.",
        "Don't go asking Tamsin about it. She'll only fuss.",
        "That's all it is. A pot. Stop looking at it.",
      ],
      replies: [
        { text: 'If you say so.', next: 'end', effects: step1 },
        { text: 'It looks worse than a pot.', next: 'end', effects: step1 },
      ],
    },
    // Act 3, trust level 2: he hands over page 1 when you next come to him.
    handOver: {
      lines: [
        'Sit a minute. I have decided something.',
        'When we carried you in, there was a page in your coat. Torn at the edge, in your own hand.',
        "I've kept it since. I think it's time it went back to you. Don't show it round.",
      ],
      replies: [
        { text: "Thank you, Dace. I'll keep it safe.", next: 'end', effects: given },
        { text: 'Why me?', next: 'whyMe', effects: given },
      ],
    },
    whyMe: {
      lines: ["You ask less than you could. And you don't hum while you're being watched."],
      replies: [
        { text: "I'll try to deserve it.", next: 'end' },
        { text: "I didn't know I hummed.", next: 'end' },
      ],
    },
    // Confronted with what you heard: the page is taken, and he knows it.
    found: {
      lines: [
        'So you know. Crouched in the dark, listening. I should have heard you.',
        "I'd have told you in time, if you'd waited. I'm not sure that's true.",
        "Here. It was yours before it was mine. The other half isn't mine to give.",
        "Don't thank me. I'd rather you'd asked.",
      ],
      replies: [
        { text: "I'm sorry it came to this.", next: 'end' },
        { text: "I'll keep it safe.", next: 'end' },
      ],
    },
    // Step 2: the burn.
    truth: {
      lines: [
        "It wasn't a pot. The hand.",
        'A grey root grows through the outer wall at the forest edge, dead as bone. I cut a piece and put it in the coals one night, to see what it would do.',
        'It went up like straw, and hotter than any wood I have cut. I snatched it out with my bare hand, like a fool.',
        "It's the same grey as the things that come out after dark. I haven't stopped thinking about that.",
      ],
      replies: [
        { text: 'Root, all the way through?', next: 'end', effects: step(2) },
        { text: 'You should have told Tamsin.', next: 'end', effects: step(2) },
      ],
    },
    // Step 3: why it is kept quiet.
    why: {
      lines: [
        'You want to know why we keep it quiet.',
        "Rook says never go out into the maze, and he's right. If everyone knew there was a door out there, nobody would keep to that.",
        "They'd go at it with one lamp each and a lot of hope. I've heard what the walls sound like at night. I don't want to hear it again with a name to it.",
        "So we keep it until there's something to do about it. It isn't cleverness. It's being frightened, and trying to be careful about it.",
      ],
      replies: [
        { text: "That's a heavy thing to carry.", next: 'end', effects: step(3) },
        { text: 'Rook ought to know.', next: 'end', effects: step(3) },
      ],
    },
    // Step 4: what he wants.
    wants: {
      lines: [
        "What do I want? Nobody's asked me that since they found me.",
        "I want to stop looking at that grey root every time I fell a tree. I want to know it's real before I let myself hope.",
        "And if it is, I want it done properly. Fire, at night, on our terms. If you can get Ewan talking, he'd know how to build for it.",
        "When you're ready to try, I'll cut the timber and carry the resin. That's a promise. They're rare, from me.",
      ],
      replies: [
        { text: "I'll hold you to that.", next: 'end', effects: step(4) },
        { text: "We'll do it together.", next: 'end', effects: step(4) },
      ],
    },
  },
  everyday: [
    // Act 2: how the rescue ended (the talk is told which), then the wayfinder days. Ahead of the day bands.
    { text: "Ivo's home. You had a hand in that, I hear. Good. Try not to make a habit of being out there.", when: { act: [2], rescue: ['home'] } },
    { text: "Ivo's back, then. I'd have said you were mad to go out for him. I'm glad you were.", when: { act: [2], rescue: ['home'] } },
    { text: "Ivo got hurt out there. Not the first. I won't say it helps to know that.", when: { act: [2], rescue: ['lost', 'left'] } },
    { text: "Nobody's saying much about Ivo's leg. That's how we do it, here. Doesn't make it right.", when: { act: [2], rescue: ['lost', 'left'] } },
    { text: "Wayfinder now. They'll talk to you differently. Don't let it make you reckless.", when: { act: [2] } },
    { text: 'Mind where you put your feet out there. The trees are the least of what falls.', when: { act: [2] } },
    { text: "You've got quiet on your feet lately. I notice. Hm.", when: { act: [3] } },
    { text: "Sleeping badly? Everyone is, lately. Don't take it as a sign.", when: { act: [3] } },
    { text: "When it's time, {name}, I'll walk it. Don't ask me to like it.", when: { act: [4] } },
    { text: 'Axe is sharp. Timber is cut. I can do no more than that.', when: { act: [4] } },
    { text: "Somebody stacked the woodpile. Nobody remembers doing it. I've asked.", when: { days: [1, 3] } },
    { text: "You'll find your feet, or you won't. Either way, keep your voice down at the edge.", when: { days: [1, 3] } },
    { text: "You've stopped gawping at everything. Good.", when: { days: [4, 8] } },
    { text: 'Rook says you work hard. Rook says that about everyone.', when: { days: [4, 8] } },
    { text: "Long day. They're all long days.", when: { days: [9, Infinity] } },
    { text: 'Fewer trees every week. One day we run out, and then what?', when: { days: [9, Infinity] } },
  ],
  caught: ["Move along. We're done here.", "Haven't you got work to do?"],
  again: "Dace. I listen. You walk as if you know where the noise comes from.",
  storyTopics: [
    { step: 2, topic: 'what they found' },
    { step: 3, topic: 'why they hide it' },
    { step: 4, topic: 'what he wants' },
  ],
};
