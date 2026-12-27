import { CONFIG } from '../../config';
import { metLate, type Cond, type Effect, type Reply, type Script } from '../talk';

// Tamsin, the cook (spec §6.2): she trades gossip for help in the kitchen, and knows who eats with whom. Her gossip is
// earned (rulings P2-R10, P2-R13, P2-R43): it comes only once her special has unlocked (special.tamsin, which a cook
// duty beside her does) and only on a day you have cooked with her (duty.tamsin keeps its latest day, so within 0 days
// is today): one piece of news per pot. Before that, a cook's day gives the duty line. Of the three who always eat apart
// she never says why. No line of it can go stale: nobody who may die is named. Gossip tells what people do at a meal, never where they stand: everyone
// eats in their own cast slot, so a line about places would be wrong on screen. Her story starts with a dish nobody
// else remembers, and goes on to its name, the voice she cooks for and the last meal she would make. Phase 4 adds her
// greeting by name, a line or two for every act, and a second kind of gossip for Act 3 on a day you cook beside her:
// who meets whom. It names nobody who may be gone by then (Ivo), and nobody of the three the story keeps back; it
// says what people do, never where they are.
//
// In the beta (beta spec §7.6, §8.5) the nine cut before the test are gaps at her table, never names: a ladle nobody tips,
// a spoon nobody uses, room kept for one more who never comes, and the stew's name, whose joker nobody remembers. Fen is learned from her
// only by the name option the beta adds (S9 tamsin.fen).

const met: Effect[] = [{ flag: 'met.tamsin' }, { trust: 'intro' }];
const introReplies: Reply[] = [
  { text: 'What do you hear?', next: 'hear', effects: met },
  { text: "What's for supper?", next: 'supper', effects: met },
  { text: "I'll stay out of your way.", next: 'end', effects: met },
];
const greeted: Effect[] = [{ flag: 'tamsin.greeted' }];
const step = (n: 1 | 2 | 3 | 4): Effect[] => [{ flag: `story.tamsin.${n}` }, { trust: 'storyStep' }];
/** The step after the one before it, at this trust level or above: the later the step, the more trust it takes. */
const after = (n: 2 | 3 | 4): Cond => ({ trust: [n - 1 as 1 | 2 | 3, 3], flag: `story.tamsin.${n - 1}`, notFlag: `story.tamsin.${n}` });
const meal = { text: 'I brought you a bowl of your own.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: "What's the dish you make that nobody else knows?", when: { notFlag: 'story.tamsin.1' }, next: 'dish' };

/** Her gossip: from level 1, once her special has unlocked, on a day you have cooked beside her. */
const gossip = { trust: [1, 3] as [1, 3], flag: 'special.tamsin', within: { flag: 'duty.tamsin', days: 0 } };
/** The same, in Act 3 and after: who meets whom. */
const meetings: Cond = { ...gossip, act: [3, 4] };

export const TAMSIN: Script = {
  npc: 'tamsin',
  openers: [
    { when: metLate('tamsin'), node: 'lateIntro' },
    { when: { notFlag: 'met.tamsin' }, node: 'intro' },
    // Her greeting by name, once, in the first days after the newcomer has one.
    { when: { within: { flag: 'name', days: CONFIG.STORY.greetDays }, notFlag: 'tamsin.greeted' }, node: 'named' },
    // The rest of her story, as her trust allows.
    { when: after(2), node: 'dishName' },
    { when: after(3), node: 'theVoice' },
    { when: after(4), node: 'lastMeal' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "If you've been at my pot, I'll know. Who are you? Oh. You're the new one. Of course you are, you've got the look.",
        "I'm Tamsin. I cook. Everyone eats what I make, and everyone talks while they eat, so I hear everything.",
        'Everything. Remember that.',
      ],
      replies: introReplies,
    },
    lateIntro: {
      lines: [
        "If you've been at my pot, I'll know. Who are you? Oh. You. You've eaten my cooking for days and never once said hello.",
        "I'm Tamsin. I cook. Everyone eats what I make, and everyone talks while they eat, so I hear everything.",
        'Everything. Remember that.',
      ],
      replies: introReplies,
    },
    hear: {
      lines: ["Oh, no. Nothing's free in my kitchen. Help me with a pot or two first, and then we'll see what I've heard."],
      replies: [
        { text: "That's fair.", next: 'end' },
        { text: "I'll think about it.", next: 'end', last: "Don't think too long. It goes cold." },
      ],
    },
    supper: {
      lines: ["Whatever came out of the ground today, and whatever Sol didn't eat on the way over."],
      replies: [
        { text: 'Sounds good.', next: 'end' },
        { text: 'Does he do that a lot?', next: 'end', last: "Every day. I pretend I don't count." },
      ],
    },
    evening: {
      lines: ["Pots scrubbed, fire's lit, and not one complaint about supper. I'm suspicious."],
      replies: [
        { text: 'Maybe it was good.', next: 'end' },
        { text: 'Give it time.', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["If you're not here to work, you're in the way. Pick one."],
      replies: [
        { text: "I'll work.", next: 'work' },
        { text: "I'll go.", next: 'end' },
        meal,
      ],
    },
    known: {
      lines: ["You chop like you're angry at it. Good. Angry is fast."],
      replies: [
        // Twins: off a kitchen day she keeps her gossip back; on one she has just given you the day's.
        { text: 'Heard anything good?', when: { dutyToday: false }, next: 'notToday' },
        { text: 'Anything else going round?', when: { dutyToday: true }, next: 'thatsAll' },
        { text: "I'll leave you to it.", next: 'end' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["You're good company in a kitchen. Quiet hands, open ears. I like that in a person."],
      replies: [
        { text: 'I like your kitchen.', next: 'end' },
        { text: 'Is that why you tell me things?', next: 'why' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["I've started saving you the crusty bit from the bottom of the pot. Don't tell anyone. There'd be a riot."],
      replies: [
        { text: 'Not a word from me.', next: 'end' },
        { text: "You're kind, under all that.", next: 'kind' },
        story,
        meal,
      ],
    },
    work: {
      lines: ['Then come when the board says cook, or come anyway. I never turn down a pair of hands.'],
      replies: [
        { text: 'I will.', next: 'end' },
        { text: 'Even mine?', next: 'end' },
      ],
    },
    notToday: {
      lines: ["Not out here. Ask me on a day you're in my kitchen. I talk better over a pot."],
      replies: [
        { text: "I'll hold you to that.", next: 'end' },
        { text: 'Fine. Be like that.', next: 'end' },
      ],
    },
    thatsAll: {
      lines: ["One piece of news per pot, and one pot a day. Come back the next time the board sends you to me."],
      replies: [
        { text: "I'll hold you to that.", next: 'end' },
        { text: 'You drive a hard bargain.', next: 'end' },
      ],
    },
    why: {
      lines: ["I tell you things because you don't pass them on. Don't start."],
      replies: [
        { text: "I won't.", next: 'end' },
        { text: 'Who would I tell?', next: 'end' },
      ],
    },
    kind: {
      lines: ["Say that where anyone can hear and you'll be eating raw roots for a week."],
      replies: [
        { text: 'Understood.', next: 'end' },
        { text: 'Worth it.', next: 'end' },
      ],
    },
    fed: {
      lines: ["Feeding the cook? Nobody's ever done that. Sit down before I start liking you."],
      replies: [
        { text: 'Too late.', next: 'end' },
        { text: 'Enjoy it.', next: 'end' },
      ],
    },
    dish: {
      lines: [
        "So somebody told you. It's a stew. Roots and beans and a bitter leaf, cooked down slow, with something sweet at the end.",
        'I made it my first week here without thinking. My hands just knew it. Nobody had ever tasted anything like it.',
        'We all came in with nothing. No names, no faces, nothing. But I had that.',
        "And some nights I lie awake and think: what if it isn't mine? What if I'm remembering someone else's kitchen?",
      ],
      replies: [
        { text: "It's yours now, wherever it came from.", next: 'end', effects: step(1) },
        { text: 'Would you make it for me one day?', next: 'end', effects: step(1) },
      ],
    },
    // The greeting by name, once.
    named: {
      lines: [
        "{name}. Right. I've been saying 'the new one' for a while, and now I have to learn a word.",
        "Don't take that for warmth. Take it for the best I can manage before supper.",
      ],
      replies: [
        { text: "I'll try to answer to it.", next: 'end', effects: greeted },
        { text: 'Does it taste of anything?', next: 'end', effects: greeted },
      ],
    },
    // Step 2: the stew's name, somebody's joke: whose, nobody remembers (it was a cut one's, beta §7.6).
    dishName: {
      lines: [
        "You never asked what the stew is called. Nobody does. I've never said.",
        "For weeks it had no name. I'd say 'that pot' and people knew.",
        "Then somebody called it the Long One. It takes the whole afternoon, you see. A joke. I can't remember whose.",
        "It stuck. Now there's a dish here with a name, and nobody remembers giving it one. That's a strange kind of comfort.",
      ],
      replies: [
        { text: 'The Long One. I like it.', next: 'end', effects: step(2) },
        { text: 'Nobody remembers who said it?', next: 'end', effects: step(2) },
      ],
    },
    // Step 3: the voice at the table she cooks for.
    theVoice: {
      lines: [
        "When I stir, there's somebody I'm cooking for. In my head. Not anyone here.",
        "I've never seen a face. Just a voice at a table, saying 'more salt'. Or 'that's right'.",
        'I keep trying to get it right for that voice. Some days I think I am close.',
        "Don't tell me it's nobody. I know it's nobody. I know the voice anyway.",
      ],
      replies: [
        { text: "I won't say a word against the voice.", next: 'end', effects: step(3) },
        { text: 'Do they ever say it is right?', next: 'end', effects: step(3) },
      ],
    },
    // Step 4: the last meal she would make.
    lastMeal: {
      lines: [
        "I've thought about this more than I should. The last meal I'd ever cook for all of us.",
        "Not for any reason. I just think it. Everything we have in one pot, even the bitter leaf, and a pot big enough for everyone.",
        "And everyone sits, and nobody leaves early. Not even Sol. Not even the ones who keep to themselves.",
        "And one more bowl, for the voice. In case.",
      ],
      replies: [
        { text: "I'd be at that meal.", next: 'end', effects: step(4) },
        { text: 'Make it a long one.', next: 'end', effects: step(4) },
      ],
    },
  },
  everyday: [
    // Kitchen gossip in Act 3 and after, on a day you cook beside her: who meets whom.
    { text: "Mara and Pell go over tomorrow's charts together after every supper, till the lamp gutters. Cass joins them, to say they have it wrong.", when: meetings },
    { text: "Kit comes down from the bell and talks to Rook with the door pulled to. Rook comes out looking like a man handed something heavy.", when: meetings },
    { text: "Fen and Bram talk about the goats and the fields as if they were one job. Neither has noticed. Ewan has, and says nothing, which is how I know he is enjoying it.", when: meetings },
    // Kitchen gossip, earned: who eats with whom.
    { text: "Rook takes the smallest bowl and says he is full. Somebody used to tip a ladle into it when he turned his head. Nobody does now. I can't think who did.", when: gossip },
    { text: "There's a spoon by Mara's bowl that nobody uses. I set it every meal. I couldn't tell you who for, and neither can she.", when: gossip },
    { text: "Dace and Lio keep to themselves at every meal. Not a word for anyone else, and they always leave room for one more who never comes. Don't ask me why.", when: gossip },
    { text: "Sol eats without a word, and nobody tries to get one out of him any more. Nobody was ever told not to. They just stopped.", when: gossip },
    // A cook's day with her, before her gossip is earned.
    { text: "You're mine today. Wash your hands, then chop. Small pieces. Smaller than that.", when: { dutyToday: true } },
    // The last act, then the whisperers' act, then the wayfinders' act.
    { text: "I'm cooking as if nothing has changed. It's the only thing I know how to do.", when: { act: [4] } },
    { text: "Eat before you go anywhere. Anywhere at all. Don't argue.", when: { act: [4] } },
    { text: "Everyone is eating faster these days, as if the food might be taken away. It won't. I've told them.", when: { act: [3, 4] } },
    { text: "I'm hearing less. That's the part I don't like. A quiet kitchen is a kitchen somebody has told to be quiet.", when: { act: [3, 4] } },
    { text: "Wayfinders eat twice what the rest of us do. I've doubled the pot and I'm still scraping it clean.", when: { act: [2] } },
    { text: "Come in at dusk with your hands clean and your boots off. It isn't a rule. It's a cook's wish.", when: { act: [2] } },
    { text: "You eat like you've never seen food. Slow down. It isn't going anywhere.", when: { days: [1, 3] } },
    { text: 'Everyone here has an opinion on my cooking. Have one too. Keep it to yourself.', when: { days: [1, 3] } },
    { text: 'You eat like one of us now. Elbows out, head down. Good.', when: { days: [4, 8] } },
    { text: 'Sol brought me a root that looked like a face. I cooked it anyway.', when: { days: [4, 8] } },
    { text: "I can tell who's sleeping badly from what they leave in the bowl. I won't say. Yet.", when: { days: [9, Infinity] } },
    { text: "Some days I think this kitchen's the only thing holding the place together.", when: { days: [9, Infinity] } },
  ],
  again: "I'm Tamsin. I cook. You kept your hands off the pot. Somebody taught you well.",
  storyTopics: [
    { step: 2, topic: "the dish's name" },
    { step: 3, topic: 'who she cooks for in her head' },
    { step: 4, topic: "the last meal she'd make" },
  ],
};
