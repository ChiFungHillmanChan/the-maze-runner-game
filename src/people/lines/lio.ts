import { CONFIG } from '../../config';
import { F } from '../../story/ids';
import type { Effect, Reply, Script } from '../talk';

// Lio, the builder's hand and one of the whisperers (spec §6.2; §7, beats 9 and 12): jumpy, tired and kind, and he
// talks too much when he's nervous, then stops himself. Caught at a meeting he apologises and hurries off (ruling
// P2-R19); caught creeping up, he is cold for two days. He never says what the three of them keep, though in Act 3 he
// is bad at hiding that he is hiding something. His story starts with the nights he can't sleep.
//
// He holds no page, so there is nothing to hand over and nothing to confront him for: his Act 3 steps (2 to 4, one a day,
// trust level 1 and then 2) tell what was in your coat, why he holds nothing, and what he wants. He greets you by
// name, once, in the days after you are named. He names nobody but himself.
//
// In the beta (beta spec §7.8) he drives the truck, and what he did before it is a blank to him: his hands reach for
// something to hold, and he cannot say whose things they were. Hollis mends.

const met: Effect[] = [{ flag: 'met.lio' }, { trust: 'intro' }];
const step1: Effect[] = [{ flag: 'story.lio.1' }, { trust: 'storyStep' }];
const meal: Reply = { text: 'I brought you something to eat.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] };
const story: Reply = { text: 'Do you ever sleep, Lio?', when: { notFlag: 'story.lio.1' }, next: 'fire' };
const step = (n: 2 | 3 | 4): Effect[] => [{ flag: `story.lio.${n}` }, { trust: 'storyStep' }];
/** Said once: either reply to the greeting marks it. */
const greeted: Effect[] = [{ flag: 'greeted.lio' }];

export const LIO: Script = {
  npc: 'lio',
  openers: [
    { when: { notFlag: 'met.lio' }, node: 'intro' },
    { when: { within: { flag: 'spied.lio', days: 2 } }, node: 'cold' },
    { when: { within: { flag: 'name', days: CONFIG.STORY.greetDays }, notFlag: 'greeted.lio' }, node: 'hello' },
    { when: { act: [3, 4], trust: [1, 3], flag: 'story.lio.1', notFlag: 'story.lio.2', since: { flag: 'story.lio.1', days: 1 } }, node: 'boards' },
    { when: { act: [3, 4], trust: [2, 3], flag: 'story.lio.2', notFlag: 'story.lio.3', since: { flag: 'story.lio.2', days: 1 } }, node: 'holds' },
    { when: { act: [3, 4], trust: [2, 3], flag: 'story.lio.3', notFlag: 'story.lio.4', since: { flag: 'story.lio.3', days: 1 } }, node: 'wants' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    intro: {
      lines: [
        "Oh! Hello. Sorry, you made me jump. I'm Lio. I drive the truck.",
        "Well. Mostly I sit in it and it goes. I'm very good at sitting.",
        "If you need anything mended, ask Hollis, not me. I'd only make it worse.",
      ],
      replies: [
        { text: 'Good to meet you, Lio.', next: 'end', effects: met },
        { text: 'You look tired.', next: 'tired', effects: met },
        { text: 'What did you do before the truck?', next: 'ewan', effects: met },
      ],
    },
    tired: {
      lines: ["Do I? I'm fine. I'm always fine. I just don't sleep much."],
      replies: [
        { text: 'You should try.', next: 'end', last: 'I do try. Then it gets dark.' },
        { text: "I'm sorry.", next: 'end', last: "Don't be. It's nice that you asked." },
      ],
    },
    // Before the truck (the node keeps its old id): a blank, where the one he worked for was cut (beta §7.6).
    ewan: {
      lines: [
        "Before the truck? I don't know. There's just a blank where it ought to be.",
        "Sometimes my hands reach for something to hold, and there's nothing there. I've stopped telling people. They look at me funny.",
      ],
      replies: [
        { text: "That's strange.", next: 'end', last: "It is, isn't it? Nobody else says so." },
        { text: "Maybe it'll come back to you.", next: 'end', last: 'Maybe. I leave the door open, just in case.' },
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
      lines: ["That's kind. No. Better not. The truck's fussy about who touches it. So am I, it turns out."],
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
    // Said once, in the days after the newcomer is named.
    hello: {
      lines: [
        "{name}! Everybody's saying it now. It suits you. Sorry, I've said it three times. I'm only glad it came back to you.",
        'I got stuck on the first letter of mine for days. I used to lie there going L, L, L.',
      ],
      replies: [
        { text: 'Thanks, Lio.', next: 'end', effects: greeted },
        { text: 'Say it as often as you like.', next: 'end', effects: greeted },
      ],
    },
    fire: {
      lines: [
        'Not much. Some nights not at all.',
        "So I lie in the hut and listen to the others breathe. Somebody always snores. I've come to like it.",
        "Even the walls settle down, late on. You'd think the quiet would help. It doesn't.",
        "If you ever hear someone moving about in the dark, it's only me. Don't shout. Please.",
      ],
      replies: [
        { text: "I'll stay up with you one night.", next: 'end', effects: step1 },
        { text: 'Try to get some rest.', next: 'end', effects: step1 },
      ],
    },
    // Step 2: what was in your coat.
    boards: {
      lines: [
        "The night they carried you in, I was sent back for your coat. It was lying in the corridor where you woke. Sorry. I wish I'd left it.",
        'In the lining, two sheets tied with string, written in a hurry, torn, both in one hand. Yours. One of the others read the first aloud, very quietly, and then nobody said anything for a long time.',
        'I think about the string. It was tied so carefully. You thought somebody would find it. You were right.',
        "I haven't slept right since. You know that. It's why I'm up at all hours.",
      ],
      replies: [
        { text: 'That must have been hard.', next: 'end', effects: step(2) },
        { text: 'Where are the sheets now?', next: 'end', effects: step(2) },
      ],
    },
    // Step 3: why he holds none of it.
    holds: {
      lines: [
        "You've noticed I never carry anything of theirs. I mean, I carry things. Just never that.",
        "I talk when I'm frightened. You've seen. I'd have told somebody by the second day, and they knew it. So I asked them to keep it from me, and they did.",
        "It's a strange thing, being trusted with the secret and not the sheet. I know when we meet. I don't know where it lives. That's the arrangement.",
        "I don't mind. I mean, I mind. But it's right. If I'm the weak part, better the weak part holds nothing.",
      ],
      replies: [
        { text: "You're not the weak part.", next: 'end', effects: step(3) },
        { text: 'That was brave, asking.', next: 'end', effects: step(3) },
      ],
    },
    // Step 4: what he wants.
    wants: {
      lines: [
        'What do I want? That one is easy, and also impossible.',
        'I want to sleep a whole night. I want to stop checking the workshop wall in the dark to see whether it has moved.',
        "I want somebody braver than me to do it, whatever it is, so I don't have to be. And I want to be there when it's done. Both. Isn't that stupid?",
        "I'll carry the lamp. I've decided. I'm telling you now so I can't change my mind later.",
      ],
      replies: [
        { text: "I'll hold you to the lamp.", next: 'end', effects: step(4) },
        { text: "It isn't stupid.", next: 'end', effects: step(4) },
      ],
    },
  },
  everyday: [
    // Act 2: how the rescue ended (the talk is told which), then the wayfinder days. Ahead of the day bands.
    { text: "Ivo's home! I mean, you know that. I sat up half the night listening for the gate. Thank you for going. Sorry. Thank you.", when: { act: [2], rescue: ['home'] } },
    { text: "I keep saying thank you. I'll stop. I'll try. No, I'm not going to.", when: { act: [2], rescue: ['home'] } },
    { text: "I'm sorry about Ivo. His leg, I mean, and for you too. I don't know what to say, so I keep saying sorry.", when: { act: [2], rescue: ['lost', 'left'] } },
    { text: "I mended his boot buckle once. He said I'd saved his life. He was joking. I'll mend whatever he needs now, if he lets me.", when: { act: [2], rescue: ['lost', 'left'] } },
    { text: "They say you're a wayfinder now. I couldn't. I'd get as far as the gate and sit down in it.", when: { act: [2] } },
    { text: 'Ewan says I hold things better than I did. From Ewan, that is a speech.', when: { act: [2] } },
    { text: "I'm not sleeping again, and it's worse than before. Don't ask. Please ask. No, don't.", when: { act: [3] } },
    { text: "If you ever think I'm hiding something, I am. Sorry. I'm very bad at it.", when: { act: [3] } },
    // Act 4: tonight or tomorrow only once Rook has called the council (rook.council); before it, he watches Rook.
    { text: "They say it's tonight or tomorrow. Either way I've packed. Twice. I unpacked it and did it again.", when: { act: [4], flag: F.council } },
    { text: 'Ewan gave me a firebrand to hold. I held it as though it was asleep.', when: { act: [4], flag: F.council } },
    { text: "Everyone keeps looking at Rook as if he's about to say something. I keep looking at him too. He's noticed.", when: { act: [4] } },
    { text: 'Ewan gave me a firebrand to hold. I held it as though it was asleep.', when: { act: [4] } },
    { text: "You'll get used to the noise at night, they tell me. I'm still waiting.", when: { days: [1, 3] } },
    { text: "Somebody used to scowl at me every morning. I miss it. I can't think who it was.", when: { days: [1, 3] } },
    { text: "You're doing well. Better than I did. I hid in the truck for a week.", when: { days: [4, 8] } },
    { text: 'I took the truck to the gate on my own today. Rook nodded at it. I nearly fell over.', when: { days: [4, 8] } },
    { text: 'I sat in the workshop last night, just to hear it go quiet. Please do not ask why.', when: { days: [9, Infinity] } },
    { text: 'Someone said I look tired. I said I always look like this. Which is true, sadly.', when: { days: [9, Infinity] } },
  ],
  caught: ['Oh. We were just going. Sorry.', "Can't stop, sorry. Work."],
  again: "Oh! Hello. I'm Lio. You didn't make me jump. Everyone makes me jump.",
  storyTopics: [
    { step: 2, topic: 'what they found' },
    { step: 3, topic: 'why they hide it' },
    { step: 4, topic: 'what he wants' },
  ],
};
