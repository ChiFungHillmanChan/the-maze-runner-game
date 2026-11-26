import type { Effect, Script } from '../talk';

// Pell, the chartmaker (spec §6.2): precise and anxious. She keeps the runners' map in the Chart House and hands it,
// with its schedule, to a newcomer only once they are a runner (§8). The common set, plus her word, in Act 1, that the
// map waits. Her story starts with the chart she draws again from a clean sheet every evening.

const met: Effect[] = [{ flag: 'met.pell' }, { trust: 'intro' }];
const step1: Effect[] = [{ flag: 'story.pell.1' }, { trust: 'storyStep' }];
const meal = { text: 'I brought you something to eat.', when: { carrying: 'meal' as const }, next: 'fed', effects: [{ giveMeal: true as const }] };
const story = { text: 'Why start the chart again when nothing has changed?', when: { notFlag: 'story.pell.1' }, next: 'cleanSheet' };

export const PELL: Script = {
  npc: 'pell',
  openers: [
    { when: { notFlag: 'met.pell' }, node: 'intro' },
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
        "The runners tell me what they've seen and I put it down, so the next ones don't get lost. That's all. It isn't very interesting.",
      ],
      replies: [
        { text: 'Can I see the chart?', next: 'notYet', effects: met },
        { text: 'What happens if the chart is wrong?', next: 'ifWrong', effects: met },
        { text: "I'll let you work.", next: 'end', effects: met },
      ],
    },
    notYet: {
      lines: ["No. Sorry. Not yet. Only the runners see it. It isn't me being difficult. It's just how it's done."],
      replies: [
        { text: 'All right. I understand.', next: 'end' },
        { text: "Who decides who's a runner?", next: 'mara' },
      ],
    },
    mara: {
      lines: ["Mara. Not me. Please don't tell her I sent you. She'll think I'm complaining, and I'm not. I'm really not."],
      replies: [
        { text: "I won't tell her.", next: 'end' },
        { text: 'You worry a lot, Pell.', next: 'end' },
      ],
    },
    ifWrong: {
      lines: ["Then someone turns into a dead end at the wrong hour. So it isn't wrong. I check it. Then I check it again."],
      replies: [
        { text: "That's a lot to carry.", next: 'end' },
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
      lines: ["Sorry, I'm in the middle of something. Can it wait? It's probably fine. It can wait."],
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
      lines: ["When you're a runner, bring me everything. Every turn. Even the ones you think don't matter. Those most of all."],
      replies: [
        { text: 'Every turn. I promise.', next: 'end' },
        { text: "Don't you trust the others?", next: 'others' },
        story,
        meal,
      ],
    },
    fine: {
      lines: ["I'm fine. I'm always fine. Ask anyone. They'll say Pell's fine, she just counts things."],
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
      lines: ["I trust them. I check them anyway. I'll check yours too, so please don't take it personally."],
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
    cleanSheet: {
      lines: [
        'Every evening I draw the whole chart again from a clean sheet. Every wall, every turn, every dead end. Even when nothing moved.',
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
      text: "You keep looking at the chart when you think I'm not watching. The map waits until you're a runner. I'm sorry. It has to.",
      when: { act: [1], since: { flag: 'met.pell', days: 2 }, within: { flag: 'met.pell', days: 3 } },
    },
    { text: "Sorry. I'm not ignoring you. I'm just keeping count of something.", when: { days: [1, 3] } },
    { text: 'If you see the runners come in, could you tell me which gate each one used? It helps.', when: { days: [1, 3] } },
    { text: 'I counted the bowls at supper. Everyone ate. I count that too.', when: { days: [4, 8] } },
    { text: "You've been here long enough that I've stopped saying sorry every time. Nearly.", when: { days: [4, 8] } },
    { text: 'Some nights the chart and the walls agree perfectly. Those are good nights.', when: { days: [9, Infinity] } },
    { text: "I've started keeping a page for you in my head. Don't worry. It's a good page.", when: { days: [9, Infinity] } },
  ],
  storyTopics: [
    { step: 2, topic: 'the mistake that cost someone' },
    { step: 3, topic: 'checking her work' },
    { step: 4, topic: 'handing over the schedule' },
  ],
};
