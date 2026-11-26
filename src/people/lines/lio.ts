import type { Effect, Reply, Script } from '../talk';

// Lio, the builder's hand and one of the whisperers (spec §6.2; §7, beats 9 and 12): jumpy, tired and kind, and he
// talks too much when he's nervous, then stops himself. Caught at a meeting he apologises and hurries off (ruling
// P2-R19); caught creeping up, he is cold for two days. He never says what the three of them keep. His story starts
// with the nights he can't sleep.

const met: Effect[] = [{ flag: 'met.lio' }, { trust: 'intro' }];
const step1: Effect[] = [{ flag: 'story.lio.1' }, { trust: 'storyStep' }];
const meal: Reply = { text: 'I brought you something to eat.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] };
const story: Reply = { text: 'Do you ever sleep, Lio?', when: { notFlag: 'story.lio.1' }, next: 'fire' };

export const LIO: Script = {
  npc: 'lio',
  openers: [
    { when: { notFlag: 'met.lio' }, node: 'intro' },
    { when: { within: { flag: 'spied.lio', days: 2 } }, node: 'cold' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "Oh! Hello. Sorry, you made me jump. I'm Lio. I help Ewan in the workshop.",
        "Mostly I hold things while he hits them. I'm very good at holding things.",
        "If you need anything mended, ask him, not me. I'd only make it worse.",
      ],
      replies: [
        { text: 'Good to meet you, Lio.', next: 'end', effects: met },
        { text: 'You look tired.', next: 'tired', effects: met },
        { text: 'What does Ewan make?', next: 'ewan', effects: met },
      ],
    },
    tired: {
      lines: ["Do I? I'm fine. I'm always fine. I just don't sleep much."],
      replies: [
        { text: 'You should try.', next: 'end' },
        { text: "I'm sorry.", next: 'end' },
      ],
    },
    ewan: {
      lines: ["Everything. Hinges, handles, the odd bucket. He doesn't talk while he works. I talk enough for both of us."],
      replies: [
        { text: 'I noticed.', next: 'end' },
        { text: 'Someone has to.', next: 'end' },
      ],
    },
    cold: {
      lines: ['You were creeping up on us. I saw you.', "Please don't do that. Not today."],
      replies: [
        { text: "I'm sorry, Lio.", next: 'end' },
        { text: 'What were you all talking about?', next: 'nothing' },
      ],
    },
    nothing: {
      lines: ["Nothing. Nothing you'd care about. I have to go."],
      replies: [
        { text: 'All right.', next: 'end' },
        { text: 'Lio, wait.', next: 'end' },
      ],
    },
    evening: {
      lines: ["I like it here while the fire's still going. It's later I don't like."],
      replies: [
        { text: 'Why later?', next: 'later' },
        { text: 'Goodnight, Lio.', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["Sorry, I'm in the middle of something. Lots of somethings."],
      replies: [
        { text: "I'll come back.", next: 'end' },
        { text: 'Can I help?', next: 'particular' },
        meal,
      ],
    },
    known: {
      lines: ["Oh, it's you. Good. I mean, I'm glad it isn't anyone else. I mean, hello."],
      replies: [
        { text: 'Who else would it be?', next: 'nobody' },
        { text: "I'll let you work.", next: 'end' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ["You're easy to talk to. Has anyone told you that? I talk too much around you, probably."],
      replies: [
        { text: "I don't mind.", next: 'end' },
        { text: 'Is something on your mind?', next: 'always' },
        story,
        meal,
      ],
    },
    close: {
      lines: [
        "If I ever tell you something I shouldn't, would you forget it for me? Just in case.",
        "I'm not going to. Probably. I only wanted to ask.",
      ],
      replies: [
        { text: "I'll forget it.", next: 'end' },
        { text: 'You can tell me anything.', next: 'worries' },
        story,
        meal,
      ],
    },
    later: {
      lines: ['It goes quiet. Too quiet to think about anything else.'],
      replies: [
        { text: 'Then think about something nice.', next: 'end' },
        { text: "You're not on your own.", next: 'end' },
      ],
    },
    particular: {
      lines: ["That's kind. No. Better not. Ewan likes things where he left them."],
      replies: [
        { text: 'Another time.', next: 'end' },
        { text: 'Fair enough.', next: 'end' },
      ],
    },
    nobody: {
      lines: ["Nobody! Nobody. It's just a thing I say."],
      replies: [
        { text: 'Right.', next: 'end' },
        { text: 'If you say so.', next: 'end' },
      ],
    },
    always: {
      lines: ["Always. Most of it's nothing. Some of it isn't, and I can't always tell which."],
      replies: [
        { text: 'Tell me when you can.', next: 'end' },
        { text: 'Try not to carry it alone.', next: 'end' },
      ],
    },
    worries: {
      lines: ["I know. That's what worries me."],
      replies: [
        { text: "It needn't.", next: 'end' },
        { text: "I'm here, whatever it is.", next: 'end' },
      ],
    },
    fed: {
      lines: ["For me? Oh. Thank you. I'd forgotten about supper again."],
      replies: [
        { text: "Eat it while it's warm.", next: 'end' },
        { text: "Don't forget tomorrow.", next: 'end' },
      ],
    },
    fire: {
      lines: [
        'Not much. Some nights not at all.',
        "So I lie in the hut and listen to the others breathe. Somebody always snores. I've come to like it.",
        "It's quiet then. Even the walls settle down. You'd think that would help. It doesn't.",
        "If you ever hear someone moving about in the dark, it's only me. Don't shout. Please.",
      ],
      replies: [
        { text: "I'll stay up with you one night.", next: 'end', effects: step1 },
        { text: 'Try to get some rest.', next: 'end', effects: step1 },
      ],
    },
  },
  everyday: [
    { text: "You'll get used to the noise at night, they tell me. I'm still waiting.", when: { days: [1, 3] } },
    { text: "If Ewan scowls at you, it isn't you. That's just his face. I asked.", when: { days: [1, 3] } },
    { text: "You're doing well. Better than I did. I hid in the workshop for a week.", when: { days: [4, 8] } },
    { text: 'I mended a hinge on my own today. Ewan nodded at it. I nearly fell over.', when: { days: [4, 8] } },
    { text: "I counted the nails in the workshop last night. All of them. Please don't ask why.", when: { days: [9, Infinity] } },
    { text: 'Someone said I look tired. I said I always look like this. Which is true, sadly.', when: { days: [9, Infinity] } },
  ],
  caught: ['Oh. We were just going. Sorry.', "Can't stop, sorry. Work."],
  storyTopics: [
    { step: 2, topic: 'what they found' },
    { step: 3, topic: 'why they hide it' },
    { step: 4, topic: 'what he wants' },
  ],
};
