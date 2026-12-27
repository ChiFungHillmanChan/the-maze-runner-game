import { CONFIG } from '../../config';
import { mission } from '../../story/ids';
import { metLate, type Cond, type Effect, type Reply, type Script } from '../talk';

// Pell, the chartmaker (spec §6.2): precise and anxious. She keeps the wayfinders' map in the Chart House and hands it,
// with its schedule, to a newcomer only once they are a wayfinder (§8). The common set, plus her word, in Act 1, that the
// map waits. Her story starts with the chart she draws again from a clean sheet every evening. Then the story's own: her
// greeting by name, the board she shows a wayfinder after the first run (a reply that sends the `board` signal; the forecast
// is Phase 3's grant, so she has no reply of her own for it), how she speaks of the rescue, and the rest of her story.
//
// In the beta (beta spec §7.8) she walks the corridors herself and draws the chart every morning; nobody brings her turns
// now. The ones who used to are a gap she cannot name: a neat hand in the chart's corners that is not hers.

const met: Effect[] = [{ flag: 'met.pell' }, { trust: 'intro' }];
const introReplies: Reply[] = [
  { text: 'Can I see the chart?', next: 'notYet', effects: met },
  { text: 'What happens if the chart is wrong?', next: 'ifWrong', effects: met },
  { text: "I'll let you work.", next: 'end', effects: met },
];
const step1: Effect[] = [{ flag: 'story.pell.1' }, { trust: 'storyStep' }];
const step = (n: 2 | 3 | 4): Effect[] => [{ flag: `story.pell.${n}` }, { trust: 'storyStep' }];
const greeted: Effect[] = [{ flag: 'greeted.pell' }];
/** The board's offer, and the way back to her ordinary talk: "just talking" leads on to her words for her trust. */
/** The board from a story offer that has not been taken up: asking for it is never shut out by an offer at the door. */
const askBoard: Reply = { text: 'Show me the board.', when: { flag: 'm.firstrun', phase: ['day'] }, next: 'end', effects: [{ signal: 'board' }] };
const boardReplies: Reply[] = [
  { text: 'Show me the board.', next: 'end', effects: [{ signal: 'board' }] },
  { text: 'Just talking.', when: { trust: [0, 0] }, next: 'wary' },
  { text: 'Just talking.', when: { trust: [1, 1] }, next: 'known' },
  { text: 'Just talking.', when: { trust: [2, 2] }, next: 'trusted' },
  { text: 'Just talking.', when: { trust: [3, 3] }, next: 'closeRunner' },
  { text: 'Later.', next: 'end' },
];
const meal = { text: 'I brought you something to eat.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: 'Why start the chart again when nothing has changed?', when: { notFlag: 'story.pell.1' }, next: 'cleanSheet' };
/**
 * Her last step, the sheet handed over: at her close level, from the morning after the rescue ended, since her
 * forecast never comes before that (people/runner pellForecastDue).
 */
const handWhen: Cond = { trust: [3, 3], allFlags: ['story.pell.3', mission('rescue')], since: { flag: mission('rescue'), days: 1 } };

export const PELL: Script = {
  npc: 'pell',
  openers: [
    { when: metLate('pell'), node: 'lateIntro' },
    { when: { notFlag: 'met.pell' }, node: 'intro' },
    { when: { within: { flag: 'name', days: CONFIG.STORY.greetDays }, notFlag: 'greeted.pell' }, node: 'greeting' },
    // The personal story, in turn: offered at her next talk until it is taken up.
    { when: { trust: [2, 3], flag: 'story.pell.1', notFlag: 'story.pell.2' }, node: 'markOffer', everyday: true },
    { when: { trust: [2, 3], flag: 'story.pell.2', notFlag: 'story.pell.3' }, node: 'checkOffer', everyday: true },
    // An Ivo brought home brought the board its forecast, and hers never comes: her sheet is one to check it by. Home on
    // his own (rescue.alone), lost or left, her forecast is the sheet itself.
    { when: { ...handWhen, rescue: ['home'], noFlags: ['story.pell.4', 'rescue.alone'] }, node: 'handOfferHome', everyday: true },
    { when: { ...handWhen, notFlag: 'story.pell.4' }, node: 'handOffer', everyday: true },
    // The board, by day, once you have been out and back: the first time, then how the rescue ended (Act 2), then the later
    // acts, and otherwise the plain offer. Each leads on to her ordinary talk. Ivo's map tube is out in the maze only until
    // it is handed to her (the mission `maptube`): after that she holds it, and gives the plain offer.
    { when: { flag: 'm.firstrun', within: { flag: 'm.firstrun', days: 1 }, phase: ['day'] }, node: 'boardFirst', everyday: true },
    { when: { flag: 'm.firstrun', act: [2], rescue: ['home'], phase: ['day'] }, node: 'boardHome', everyday: true },
    { when: { flag: 'm.firstrun', act: [2], rescue: ['lost', 'left'], phase: ['day'], notFlag: mission('maptube') }, node: 'boardGone', everyday: true },
    { when: { flag: 'm.firstrun', act: [3, 4], phase: ['day'] }, node: 'boardLate', everyday: true },
    { when: { flag: 'm.firstrun', phase: ['day'] }, node: 'board', everyday: true },
    // A runner at the close level is not told to bring her everything "when" they are one.
    { when: { trust: [3, 3], flag: 'm.test', phase: ['day', 'night', 'dawn'] }, node: 'closeRunner', everyday: true },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "Oh. You're the new one. Sorry, I wasn't expecting anyone. I'm Pell. I keep the chart.",
        "I walk the corridors and put down what I see, so nobody gets lost. That's all. It isn't very interesting.",
      ],
      replies: introReplies,
    },
    lateIntro: {
      lines: [
        "Oh. Hello. Sorry, I've been meaning to come and say so for days, and then there's always the chart. I'm Pell. I keep it.",
        "I walk the corridors and put down what I see, so nobody gets lost. That's all. It isn't very interesting.",
      ],
      replies: introReplies,
    },
    // Asked for the chart at the intro, by anyone: she does not say no, only that it is never finished (the node keeps its
    // old id); a runner back from a first run (the 20-person line's) can be shown the board.
    notYet: {
      lines: ["It isn't finished. It's never finished, really. Every morning the walls have moved, and I start again."],
      replies: [
        { text: 'All right. I understand.', next: 'end' },
        { text: 'Does anyone help you with it?', next: 'mara' },
        askBoard,
      ],
    },
    // Who else drew on the chart (the node keeps its old id): a hand she cannot name, a gap where the cut used to bring
    // her turns (beta §7.6, §8.5: never a name).
    mara: {
      lines: [
        "Nobody now. Some corners are drawn in a hand that isn't mine, small and neat. I don't know whose.",
        "I've stopped asking. Nobody knows, and they look at me as though I'm the one who's forgotten.",
      ],
      replies: [
        { text: 'Maybe it was you, on a tired day.', next: 'end', last: "I'd know my own hand. Wouldn't I?" },
        { text: 'You worry a lot, Pell.', next: 'end', last: 'Somebody has to. It might as well be me.' },
      ],
    },
    ifWrong: {
      lines: ["Then someone turns into a dead end at the wrong hour. So it isn't wrong. I check it. Then I check it again."],
      replies: [
        { text: "That's a lot to carry.", next: 'end', last: "It's only paper. That's what I tell myself." },
        { text: 'Then I trust it.', next: 'end' },
      ],
    },
    evening: {
      lines: ["I should be checking the chart again. Rook says I'm not allowed near it after supper. He's probably right."],
      replies: [
        { text: "He's right. Sit down.", next: 'end' },
        { text: "It'll still be there in the morning.", next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["Sorry, I'm halfway along a line of the chart. Can it wait? It's probably fine. It can wait."],
      replies: [
        { text: 'It can wait.', next: 'end' },
        { text: 'Are you all right?', next: 'fine' },
        meal,
      ],
    },
    known: {
      lines: ["Hello. Sorry, I was counting. I'm nearly always counting something."],
      replies: [
        { text: 'What are you counting?', next: 'counting' },
        { text: "I'll leave you to it.", next: 'end' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ['You put things back where you found them. Hardly anyone does. I notice it every time.'],
      replies: [
        { text: 'Is that a compliment?', next: 'compliment' },
        { text: 'Someone has to.', next: 'end' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["When you're out there, bring me everything. Every turn. Even the ones you think don't matter. Those most of all."],
      replies: [
        { text: 'Every turn. I promise.', next: 'end' },
        { text: "Don't you trust your own walks?", next: 'others' },
        story,
        meal,
      ],
    },
    fine: {
      lines: ["Me? I'm well. Ask anyone. They'll say Pell's well, she just counts things."],
      replies: [
        { text: "I'm asking you, not them.", next: 'end' },
        { text: 'All right. If you say so.', next: 'end' },
      ],
    },
    counting: {
      lines: ["Turns, mostly. How many from each gate to each dead end. If I know the number, I can check it. If I can check it, I can sleep."],
      replies: [
        { text: "That's a lot of numbers.", next: 'end' },
        { text: 'Do you ever get it wrong?', next: 'anyMore' },
      ],
    },
    anyMore: {
      lines: ['Not any more.'],
      replies: [
        { text: 'I see.', next: 'end' },
        { text: "I won't ask.", next: 'end' },
      ],
    },
    compliment: {
      lines: ["From me it's the best one there is. I don't have many, so I don't waste them."],
      replies: [
        { text: "I'll keep it, then.", next: 'end' },
        { text: 'Thank you, Pell.', next: 'end' },
      ],
    },
    others: {
      lines: ["I trust my feet. I check them anyway. I'll check yours too, so please don't take it personally."],
      replies: [
        { text: 'I never would.', next: 'end' },
        { text: 'Check all you like.', next: 'end' },
      ],
    },
    fed: {
      lines: ["Oh. For me? I forgot supper again, didn't I. Thank you. Really."],
      replies: [
        { text: "Eat it before it's cold.", next: 'end' },
        { text: 'Somebody has to remind you.', next: 'end' },
      ],
    },
    greeting: {
      lines: ["{name}? Is that right? I wrote it on the corner of the chart so I wouldn't forget. Sorry. Hello, {name}. There. Properly."],
      replies: [
        { text: "That's right. You did well.", next: 'end', effects: greeted },
        { text: "Don't apologise.", next: 'end', effects: greeted },
      ],
    },
    boardFirst: {
      lines: [
        "You've been out and back, so the board is yours to read now. I've never liked anyone reading it over my shoulder. You're allowed.",
      ],
      replies: boardReplies,
    },
    board: {
      lines: ["The board is current. I finished it a minute ago. Do you want to see it, or just talk?"],
      replies: boardReplies,
    },
    boardHome: {
      lines: ["Ivo's name is back on the morning list, and I could breathe again. The board is current, if you want it."],
      replies: boardReplies,
    },
    boardGone: {
      lines: ["All Ivo's marks are in his map tube, and his map tube is out in the maze. The board is current, as far as mine goes."],
      replies: boardReplies,
    },
    boardLate: {
      lines: ["The walls change faster than the chart can follow. Some days I redraw it twice. The board is current, as of an hour ago."],
      replies: boardReplies,
    },
    closeRunner: {
      lines: ["Every turn you bring me goes on the chart. Even the ones you think don't matter. Those most of all. I don't have to ask now."],
      replies: [
        { text: 'Every turn.', next: 'end' },
        { text: "Don't you trust your own walks?", next: 'others' },
        story,
        meal,
      ],
    },
    markOffer: {
      lines: ["You remember I said there was a rest to it? About the day I went to bed early. I think I can tell you now."],
      replies: [
        { text: "I'm listening.", next: 'mark' },
        { text: 'Whenever you like.', next: 'end' },
        askBoard,
      ],
    },
    mark: {
      lines: [
        "Garnet came back at dusk by the east side that day, because the chart said the east corridor was clear. I hadn't drawn it again. It had changed in the night.",
        "It had become a dead end. That's all it was. A dead end, and not enough light left to find the way out of it.",
        "Garnet didn't make it back before the gates shut. Everyone says it was the walls. It was my chart.",
      ],
      replies: [
        { text: 'It was the walls, Pell.', next: 'end', effects: step(2) },
        { text: 'Thank you for telling me.', next: 'end', effects: step(2) },
      ],
    },
    checkOffer: {
      lines: ["Could you do something for me? I hate asking. I'll understand if you'd rather not."],
      replies: [
        { text: 'What is it?', next: 'check' },
        { text: 'Not today.', next: 'end' },
        askBoard,
      ],
    },
    check: {
      lines: [
        "I can't tell any more whether the chart is right, or whether I've drawn it the same way so often that I can't see it.",
        "Pick any three turns from your runs, and tell me if they are on the chart where you walked them. Don't be kind. If I'm wrong, I need to hear it from someone who isn't afraid of me.",
        "You'd be the first allowed to. I'd like it to be you.",
      ],
      replies: [
        { text: "I'll check them.", next: 'end', effects: step(3) },
        { text: "I'll tell you the truth.", next: 'end', effects: step(3) },
      ],
    },
    handOffer: {
      lines: ["I've something for you. I don't give it to people. It's the schedule, written out."],
      replies: [
        { text: 'Go on.', next: 'handover' },
        { text: 'Another time.', next: 'end' },
        askBoard,
      ],
    },
    handover: {
      lines: [
        "Every evening I write down what the walls are likely to do: tomorrow, and the two nights after tonight. I've never given a wayfinder the sheet. I read it out and watch their faces.",
        "That's no way to trust someone. So, here: the sheet itself, as soon as it's drawn. If it's wrong, it's my fault. I want you to know that I know that.",
      ],
      replies: [
        { text: "I'll keep it safe.", next: 'end', effects: step(4) },
        { text: "I'll check it against the walls.", next: 'end', effects: step(4) },
      ],
    },
    handOfferHome: {
      lines: ["I've something for you. I don't give it to people. It's the schedule, written out."],
      replies: [
        { text: 'Go on.', next: 'handoverHome' },
        { text: 'Another time.', next: 'end' },
        askBoard,
      ],
    },
    // The board has read that far ahead since Ivo came home with you: her sheet checks it.
    handoverHome: {
      lines: [
        "Every evening I write down what the walls are likely to do: tomorrow, and the two nights after tonight. I've never given a wayfinder the sheet. I read it out and watch their faces.",
        "Your board already reads that far ahead, since Ivo came home. I check it against my sheet every evening, and so far they agree.",
        "So here: my sheet, to hold beside it. If the two ever disagree, believe the walls, and tell me. I want you to know that I'd want to know.",
      ],
      replies: [
        { text: "I'll keep it safe.", next: 'end', effects: step(4) },
        { text: "I'll check it against the walls.", next: 'end', effects: step(4) },
      ],
    },
    cleanSheet: {
      lines: [
        'Every day I draw the whole chart again from a clean sheet. Every wall, every turn, every dead end. Even when nothing moved.',
        "It takes me until supper, most days. Rook says it's a waste of good paper. He's probably right.",
        "Once, I didn't. Everyone came back and said nothing had changed, so I left the chart as it was and went to bed early.",
        "I don't want to tell you the rest. Not yet. But I don't go to bed early any more.",
      ],
      replies: [
        { text: "You don't have to tell me.", next: 'end', effects: step1 },
        { text: "When you're ready, I'll listen.", next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    // Her word on the map (Act 1 only): the second and third days after she is met, as Rook's word on the maze is
    // timed (ruling P2-R11), so it is never the day she is met and every day band below still gets its turn. Held for
    // all of Act 1 it would stand ahead of the bands for good.
    {
      text: "You keep looking at the chart when you think I'm not watching. It isn't finished. I'm sorry. It never is.",
      // Until the test is passed: a runner has the map, whatever act the story has reached.
      when: { act: [1], since: { flag: 'met.pell', days: 2 }, within: { flag: 'met.pell', days: 3 }, notFlag: 'm.test' },
    },
    { text: "Sorry. I'm not ignoring you. I'm just keeping count of something.", when: { days: [1, 3] } },
    { text: 'If you go out through a gate, could you tell me which one, and what had moved? It helps.', when: { days: [1, 3] } },
    { text: 'I counted the bowls at supper. Everyone ate. I count that too.', when: { days: [4, 8] } },
    { text: "You've been here long enough that I've stopped saying sorry every time. Nearly.", when: { days: [4, 8] } },
    { text: 'Some nights the chart and the walls agree perfectly. Those are good nights.', when: { days: [9, Infinity] } },
    { text: "I keep a corner of the chart in my head for you now. Don't worry. It's a good corner.", when: { days: [9, Infinity] } },
  ],
  again: "Oh. Hello. I'm Pell. I keep the chart. You found your way over here very quickly.",
  storyTopics: [
    { step: 2, topic: 'the mistake that cost someone' },
    { step: 3, topic: 'checking her work' },
    { step: 4, topic: 'handing over the schedule' },
  ],
};
