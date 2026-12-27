import { CONFIG } from '../../config';
import { F, mission } from '../../story/ids';
import type { Cond, Effect, Script } from '../talk';

// Kit, the lookout (spec §6.2): sharp eyes. She watches the gates from the bell tower, rings the dusk bell, and tells
// you of the wayfinders' homecoming: her evening has two lines, on Ivo's grin at the gate while Ivo lives and comes in.
// On the evenings he is out there (found, the rescue not over, and the evening he is left) her count is one short. Left
// or lost he is never dead (spec 7.1): he is found hurt at his gate at dawn, and on the evenings he lies at Juno's she
// counts him in at her door. On the evening he is brought home, and once he is hurt (`ivo.hurt`), she says the other
// evening's two lines, which name nobody. In Act 3 her first
// talk is her tip (spec §7 beat 9): the three who meet, and how to hear them (spec §6.3's places; never what they hide);
// it sets `kit.tip`, which starts the overhearing. Nothing she says before it names them. The common set, plus those.
// Her story starts with the count she says out loud as everyone comes in, and goes on through who the extra was, what
// she watches for, and the night Ivo did not come in (steps 2 to 4 are openers, said unprompted once she trusts you and
// a day has passed; the last waits for the rescue, whichever way it went). Her lines for the acts and the rescue lead
// in her everyday.

const met: Effect[] = [{ flag: 'met.kit' }, { trust: 'intro' }];
const told: Effect[] = [{ flag: F.tip }];
const step = (n: number): Effect[] => [{ flag: `story.kit.${n}` }, { trust: 'storyStep' }];
const step1 = step(1);
const greeted: Effect[] = [{ flag: 'kit.greeted' }];
const meal = { text: 'I brought you something to eat.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: 'Why do you say the count out loud when they come in?', when: { notFlag: 'story.kit.1' }, next: 'count' };
/** The days just after the rescue ended this way: its mission done within five days, in whatever act that is. */
const rescued = (outcome: 'home' | 'lost' | 'left'): Cond => ({ rescue: [outcome], within: { flag: mission('rescue'), days: 5 } });
/** The one day Ivo lies at Juno's after a rescue that ended this way: the day after it, and no other (beats/maptube stands him there only then). */
const abed = (outcome: 'lost' | 'left'): Cond => ({ ...rescued(outcome), since: { flag: mission('rescue'), days: 1 }, within: { flag: mission('rescue'), days: 1 } });

export const KIT: Script = {
  npc: 'kit',
  openers: [
    { when: { notFlag: 'met.kit' }, node: 'intro' },
    // Act 3's first talk, once, at any trust: the mission waits on it.
    { when: { act: [3, 4], notFlag: F.tip }, node: 'tip' },
    // Her word on the name you were given, in the days after it comes back, once.
    { when: { within: { flag: 'name', days: CONFIG.STORY.greetDays }, notFlag: 'kit.greeted' }, node: 'greet' },
    // Her story, a step a day at the soonest; the last after the rescue.
    { when: { trust: [2, 3], flag: 'story.kit.1', notFlag: 'story.kit.2', since: { flag: 'story.kit.1', days: 1 } }, node: 'storyExtra' },
    { when: { trust: [2, 3], flag: 'story.kit.2', notFlag: 'story.kit.3', since: { flag: 'story.kit.2', days: 1 } }, node: 'storyWatch' },
    {
      when: { trust: [2, 3], rescue: ['home', 'lost', 'left'], flag: 'story.kit.3', notFlag: 'story.kit.4', since: { flag: 'story.kit.3', days: 2 } },
      node: 'storyNight',
    },
    // Dusk: the one who came in early at the east gate (a gap since the beta cut them), before anyone is missing, and again
    // from the day after Ivo is home.
    { when: { phase: ['dusk'], noFlags: [F.found, F.hurt] }, node: 'late' },
    { when: { phase: ['dusk'], flag: F.home, notFlag: F.hurt, since: { flag: mission('rescue'), days: 1 } }, node: 'late' },
    // One short: while he is out there, and on the evening he is left.
    { when: { phase: ['dusk'], flag: F.found, notFlag: mission('rescue') }, node: 'short' },
    { when: { phase: ['dusk'], rescue: ['left'], within: { flag: mission('rescue'), days: 0 } }, node: 'short' },
    // Found hurt at dawn: the evenings he lies at Juno's, the count comes out right, at her door.
    { when: { phase: ['dusk'], rescue: ['lost', 'left'], within: { flag: mission('rescue'), days: 1 } }, node: 'healer' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        'I saw you come out of your door. You looked up at the sky first. Most people look at the walls.',
        "I'm Kit. I keep watch from the tower: the gates, the walls, the light. I ring the bell at dusk.",
      ],
      replies: [
        { text: 'What do you watch for?', next: 'watch', effects: met },
        { text: 'You were watching me?', next: 'watching', effects: met },
        { text: 'Good to meet you, Kit.', next: 'end', effects: met },
      ],
    },
    watch: {
      lines: ["Anyone late. Anything wrong. Mostly nothing happens, and I watch it not happen. That's the job."],
      replies: [
        { text: 'Sounds lonely.', next: 'end', last: 'Only when nobody looks up.' },
        { text: 'Somebody has to.', next: 'end', last: "That's what I say." },
      ],
    },
    watching: {
      lines: ["I watch everyone. Don't take it personally. Take it as being looked after."],
      replies: [
        { text: "I'll try.", next: 'end' },
        { text: "That's a strange comfort.", next: 'end', last: "It's the only kind I've got." },
      ],
    },
    // Once, in Act 3: what she has seen from the tower, and how to hear what she cannot.
    tip: {
      lines: [
        "There's something I'd rather tell you than have you guess. Three of them meet most days: Dace, Lio and Wren.",
        'Out of the way: the forest edge, behind the workshop, between the crop rows. Heads together, talking low. Round the middle of the day, most days.',
        'When anyone comes near, they split up and walk off. I can see every bit of it from the tower, and hear none.',
        "If you want to know what they say, crouch, keep to cover and stay out of sight of all three. Don't hurry. Stay still long enough, and you'll catch something.",
      ],
      replies: [
        { text: 'What do they talk about?', next: 'cantHear', effects: told },
        { text: 'Why tell me?', next: 'whyMe', effects: told },
        { text: 'Maybe they just like each other.', next: 'scatter', effects: told },
      ],
    },
    cantHear: {
      lines: ["No idea. I can see a long way and hear nothing, that's the whole trouble. Go and listen, if you can do it unseen."],
      replies: [
        { text: "I'll be careful.", next: 'end' },
        { text: "It's none of my business.", next: 'end' },
      ],
    },
    whyMe: {
      lines: ["Because you'd notice anyway. Better you hear it from me than think you're imagining things."],
      replies: [
        { text: 'Thanks, Kit.', next: 'end' },
        { text: 'Have you told Rook?', next: 'end' },
      ],
    },
    scatter: {
      lines: ["Maybe. People who like each other don't scatter when someone walks up."],
      replies: [
        { text: 'Fair point.', next: 'end' },
        { text: "I'll keep an eye out.", next: 'end' },
      ],
    },
    // Once, in the days after the name comes back.
    greet: {
      lines: ['{name}. So that is the word for you.', "I'll count you by it from now on. Easier to say than 'the one who looks up'."],
      replies: [
        { text: 'Count me gladly.', next: 'end', effects: greeted },
        { text: "It's good to have one.", next: 'end', effects: greeted },
        { text: 'You looked at me first. I noticed.', next: 'end', effects: greeted },
      ],
    },
    // Dusk while nobody is out there (every dusk of the beta): somebody used to come in early at the east gate and grin at
    // the bell. They were cut (beta §7.6), so she cannot say who: a gap at the gate, never a name (§8.5).
    late: {
      lines: [
        "Somebody used to come in at the east gate hours before the bell, grinning, as if they'd beaten the walls at their own game.",
        "I still look there first. I couldn't tell you who it was. I only know the east gate looks wrong without them.",
      ],
      replies: [
        { text: "Maybe they'll come back.", next: 'end' },
        { text: "You'll remember.", next: 'end' },
        meal,
      ],
    },
    // One short at dusk: names nobody, and holds whether he is out there pinned, in the cache, or left.
    short: {
      lines: [
        "Bell's rung, and the count comes out one short. I've said it three times. It doesn't change.",
        "Go and eat, if you can. I'm not hungry yet.",
      ],
      replies: [
        { text: "I'm sorry, Kit.", next: 'end' },
        { text: "Come down when you're ready.", next: 'end' },
        meal,
      ],
    },
    // Ivo at Juno's, hurt: counted in at her door.
    healer: {
      lines: [
        "Bell's rung, and the count comes out right tonight, if you count Juno's back room. I do.",
        "Ivo shouted his own name from in there. Juno told him to hush. He didn't.",
      ],
      replies: [
        { text: 'He sounds like himself.', next: 'end' },
        { text: "Come down and eat, Kit.", next: 'end' },
        meal,
      ],
    },
    // The other dusk: nobody is named.
    evening: {
      lines: [
        "Bell's rung. This is the part of the day I like best.",
        'From the tower I can see the whole base at once, every one of you where you ought to be. It never lasts long.',
      ],
      replies: [
        { text: "Sounds peaceful, from up there.", next: 'end' },
        { text: 'Do you ever come down for it?', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["I'm watching. Talk if you like, but I won't be looking at you."],
      replies: [
        { text: 'What are you watching for?', next: 'watch' },
        { text: 'Never mind.', next: 'end' },
        meal,
      ],
    },
    known: {
      lines: ['If you ever want to know who came in late, find me at dusk. I always know.'],
      replies: [
        { text: 'Do you see everything from up there?', next: 'see' },
        { text: "I'll let you watch.", next: 'end' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["You're easy to keep track of. You go where you say you'll go. I wish everyone did."],
      replies: [
        { text: "Who doesn't?", next: 'who' },
        { text: "I'll keep it that way.", next: 'end' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["When everyone comes in at night, I count you first now. So I know you're safe before I start."],
      replies: [
        { text: 'Thank you, Kit.', next: 'end' },
        { text: 'Who did you count first before me?', next: 'first' },
        story,
        meal,
      ],
    },
    see: {
      lines: ["Nearly. Not inside the huts. Not inside anyone's head. The rest, yes."],
      replies: [
        { text: "That's a lot.", next: 'end' },
        { text: "I'll remember that.", next: 'end' },
      ],
    },
    who: {
      lines: ['Ask me something easier.'],
      replies: [
        { text: 'All right.', next: 'end' },
        { text: "I'll find out myself.", next: 'end' },
      ],
    },
    first: {
      lines: ['Nobody. I just started with whoever came through the gate first.'],
      replies: [
        { text: "Then I'm honoured.", next: 'end' },
        { text: "I'll try to be easy to count.", next: 'end' },
      ],
    },
    fed: {
      lines: ['Someone remembered the lookout eats too. I could get used to this.'],
      replies: [
        { text: "Don't.", next: 'end' },
        { text: 'Eat while you watch.', next: 'end' },
      ],
    },
    count: {
      lines: [
        "So I'm sure. Thinking a number isn't enough. If I say it, it's counted.",
        "Every dusk, every name, while the bell rings and the gates close. Then all of us once more, when they're shut.",
        "Once I counted one more than I could see. I said the number, and I looked, and there weren't that many of us.",
        "I counted again. The right number, that time. I've never told anyone that.",
      ],
      replies: [
        { text: 'Maybe you were just tired.', next: 'end', effects: step1 },
        { text: 'I believe you.', next: 'end', effects: step1 },
      ],
    },
    // Step 2: who the extra was.
    storyExtra: {
      lines: [
        "You never asked who the extra was. I'm going to tell you anyway.",
        'I stood at the rail and looked for the person I had counted and could not find. Then I looked down at the yard: all of you, and nobody up there but me.',
        "The extra was me. I counted myself in the yard, because I count everyone, and forgot I was in the tower.",
        "If I ever went missing, the number I said would still come out right. I think about that most nights.",
      ],
      replies: [
        { text: "I'll count you, Kit.", next: 'end', effects: step(2) },
        { text: "That's a lot to carry up a tower.", next: 'end', effects: step(2) },
      ],
    },
    // Step 3: what she watches for.
    storyWatch: {
      lines: [
        "People think I watch for Husks. Husks are the easy part. You can see them coming.",
        "What I watch for is the gap. The breath after the last name at dusk, when everyone is in and I find out whether anyone isn't.",
        "If the breath is clean, I can stop. If it catches, I'm up till morning.",
        "Most nights it's clean. I keep watching as though it's about to catch.",
      ],
      replies: [
        { text: 'That sounds exhausting.', next: 'end', effects: step(3) },
        { text: 'Somebody should watch you for a change.', next: 'end', effects: step(3) },
      ],
    },
    // Step 4: the night Ivo did not come in, after the rescue (all three endings: it names no outcome, and nobody dies).
    storyNight: {
      lines: [
        'You know which night I mean.',
        'The night Ivo did not come in. I rang the bell on time, because that is what it is for, and the gates closed, and I stood at the rail with the number one short.',
        "I said the names without his. On purpose, to hear what the gap sounded like. It sounded like nothing, which was the worst of it.",
        'Then I said it again with his in, out into the dark, so it had somewhere to go. I do that now. I never used to.',
      ],
      replies: [
        { text: "That doesn't sound like a mistake.", next: 'end', effects: step(4) },
        { text: "I'm sorry you had to do it alone.", next: 'end', effects: step(4) },
      ],
    },
  },
  everyday: [
    // The days after the rescue, whichever act they fall in: she watched the gate. Each ending is its own; none is said
    // before the rescue.
    { text: "He came home. I say his name at dusk with the rest again, and for once the count doesn't feel like a held breath.", when: rescued('home') },
    { text: 'I shouted down at Ivo from the tower, loudly. He grinned. I let him.', when: rescued('home') },
    { text: "I shout Ivo's name down at Juno's door at dusk now, with the rest. He shouts it back. Badly.", when: abed('lost') },
    { text: "You found him out there. I watched the gate all that night and hoped, and at first light there he was. I'll remember that you went.", when: rescued('lost') },
    { text: "You came in without him. I saw it from the tower. I haven't said a word about it, and I'm not going to yet.", when: rescued('left') },
    { text: "His leg will mend, Juno says. I say his name at dusk with the rest all the same, louder. Stand under the tower and you'll hear.", when: rescued('left') },
    // The acts.
    { text: "The gates are the easy part. It's what's between the gate and the bell that I watch.", when: { act: [2] } },
    { text: "A wayfinder is a long way from the tower. I keep my eye on the gate you went out of until you're back.", when: { act: [2] } },
    { text: "Anything you hear out by the forest edge, tell me. Anything. I can't hear a thing from the tower.", when: { act: [3] } },
    { text: "Keep low out there. I can see you from the tower, and so could they.", when: { act: [3] } },
    { text: "Everyone comes in quicker at dusk now. Closer together. I like it, and I don't.", when: { act: [4] } },
    { text: "Rook's come to find me twice, asking how long the gates take to shut. He didn't say why.", when: { act: [4] } },
    { text: "When the bell goes, get away from the gates. Don't stand there and watch them close.", when: { days: [1, 3] } },
    { text: "You keep looking up at the tower. I've seen you looking, you know.", when: { days: [1, 3] } },
    { text: 'You take the same path to the cookhouse every day. I like people who keep to habits.', when: { days: [4, 8] } },
    { text: "From up there the walls look like they're breathing. Down here you'd never know.", when: { days: [4, 8] } },
    { text: 'I know your walk now. I could pick you out from the tower in the dark.', when: { days: [9, Infinity] } },
    { text: 'Some nights I dream I ring the bell and nobody comes in.', when: { days: [9, Infinity] } },
  ],
  again: "I'm Kit. I keep watch. You didn't look up at the sky this time. …This time? I don't know why I said that.",
  storyTopics: [
    { step: 2, topic: 'who the extra was' },
    { step: 3, topic: 'what she watches for' },
    { step: 4, topic: "the night someone didn't come back" },
  ],
};
