import { mission } from '../../story/ids';
import type { Cond, Effect, Reply, Script } from '../talk';

// Tove, the cook's hand, a stranger the maze swallows, found at the south gate at dawn (spec 5.2; `came.tove`, by day
// 18 at the latest): curious and shaken, and brave about it. The newcomer is the one who greets her now. Her day lines
// start the day she comes, `came.tove`, four in place of the six. Her story starts with the night the walls grind again in the small hours (waves 2 and 3, night t 75 and 135, long
// after bed), which wakes everyone but her, and she is frightened that she can sleep through it. At the nightfall
// grinding and the scream she is awake at the fire, as everyone is (ruling P2-R46; ruling P2-R33: nothing brought in
// with her, no message, no "last one"). Steps 2 to 4 are openers, said unprompted once she trusts you and a day has
// passed: what frightens her instead (how quickly she got used to it), the night the small hours woke her at last, and
// settling in, afraid like everyone and all right. Never the scream. Her lines for the acts and the rescue lead in her
// everyday, from the day she comes.
//
// In the beta (beta spec §7.8, §8.1) she comes up in the lift on day 2, and her first talk opens on the beta's lead line
// (S9 tove.arrive: "Hi. I'm Tove. I think. Is that right?"), so her own first words follow it and do not say her name
// again.

const met: Effect[] = [{ flag: 'met.tove' }, { trust: 'intro' }];
/** The flag of the day she comes: found at a gate at dawn (people/lives cameFlag). */
const CAME = 'came.tove';
/** From the day she comes. */
const came: Cond = { flag: CAME };
/** The days after the rescue ended this way, once she has come: its mission done within five days, in whatever act that is. */
const rescued = (outcome: 'home' | 'lost' | 'left'): Cond => ({ flag: CAME, rescue: [outcome], within: { flag: mission('rescue'), days: 5 } });
/** The one day Ivo lies at Juno's after a rescue that ended this way: the day after it, and no other (beats/maptube stands him there only then). */
const abed = (outcome: 'lost' | 'left'): Cond => ({ ...rescued(outcome), since: { flag: mission('rescue'), days: 1 }, within: { flag: mission('rescue'), days: 1 } });
const step = (n: number): Effect[] => [{ flag: `story.tove.${n}` }, { trust: 'storyStep' }];
const step1 = step(1);
const greeted: Effect[] = [{ flag: 'tove.greeted' }];
const meal: Reply = { text: 'I brought you something to eat.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] };
// Two days after you meet her, so she has had nights here to tell of (ruling P2-R34).
const story: Reply = {
  text: 'How are you sleeping, with the noise at night?',
  when: { notFlag: 'story.tove.1', since: { flag: 'met.tove', days: 2 } },
  next: 'sleep',
};

export const TOVE: Script = {
  npc: 'tove',
  openers: [
    { when: { notFlag: 'met.tove' }, node: 'intro' },
    // You are named by the time she comes: she has it from the others, and says it once.
    { when: { flag: 'name', notFlag: 'tove.greeted' }, node: 'greet' },
    // Her story, a step a day at the soonest.
    { when: { trust: [1, 3], flag: 'story.tove.1', notFlag: 'story.tove.2', since: { flag: 'story.tove.1', days: 1 } }, node: 'storyUsed' },
    { when: { trust: [1, 3], flag: 'story.tove.2', notFlag: 'story.tove.3', since: { flag: 'story.tove.2', days: 1 } }, node: 'storyWoken' },
    { when: { trust: [2, 3], flag: 'story.tove.3', notFlag: 'story.tove.4', since: { flag: 'story.tove.3', days: 2 } }, node: 'storySettled' },
    { when: { phase: ['dusk'] }, node: 'evening' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 1] }, node: 'known', everyday: true },
    { when: { trust: [2, 2] }, node: 'trusted', everyday: true },
    { when: { trust: [3, 3] }, node: 'close', everyday: true },
  ],
  nodes: {
    // After the lead line that says her name (S9 tove.arrive): she does not say it twice.
    intro: {
      lines: [
        "Sorry. Everything's so bright after the dark down there. I keep wanting to sit down.",
        "You were new here not long ago too, weren't you? You've still got the look, like you're listening for something.",
      ],
      replies: [
        { text: "Sit down, then. You're safe here.", next: 'end', effects: met },
        { text: 'It gets quieter. I promise.', next: 'end', effects: met },
        { text: 'What do you remember?', next: 'remember', effects: met },
      ],
    },
    remember: {
      lines: ["A road, I think. Trees. Then walls, all at once, and somebody's hand on my arm. That's everything."],
      replies: [
        { text: "That's all any of us had.", next: 'end' },
        { text: "It's enough to start with.", next: 'end' },
      ],
    },
    // Once, as soon as you have a name: the others say it all the time.
    greet: {
      lines: [
        "{name}. Everyone says it like you've always had it. I'm still learning everyone's.",
        "Yours I've got. You're the one who spoke to me when they brought me in, and I'd like to know what to call you when I say so.",
      ],
      replies: [
        { text: "That's me.", next: 'end', effects: greeted },
        { text: "You'll be the one saying it to the next person.", next: 'end', effects: greeted },
        { text: 'Say it as often as you like.', next: 'end', effects: greeted },
      ],
    },
    evening: {
      lines: ["I like the fire. It's the first time all day nobody's asked me if I'm all right."],
      replies: [
        { text: "Then I won't ask.", next: 'end' },
        { text: 'Mind if I sit?', next: 'end' },
        meal,
      ],
    },
    wary: {
      lines: ["Sorry, Tamsin's got me on the pots. If I stop, they boil over."],
      replies: [
        { text: 'Later, then.', next: 'end' },
        { text: 'Need a hand?', next: 'pots' },
        meal,
      ],
    },
    known: {
      lines: ["Oh, it's you. Good. You're the one face here I'm sure of."],
      replies: [
        { text: 'How are you settling in?', next: 'huts' },
        { text: "I'll let you get on.", next: 'end' },
        story,
        meal,
      ],
    },
    trusted: {
      lines: ['Can I ask you something? Did it ever stop feeling like a dream? Being here?'],
      replies: [
        { text: 'It did, after a while.', next: 'end' },
        { text: 'Not yet.', next: 'notYet' },
        story,
        meal,
      ],
    },
    close: {
      lines: ["You were the first person here to talk to me properly. I won't forget that. I don't think I could."],
      replies: [
        { text: "You'd have done the same.", next: 'end' },
        { text: 'Neither will I.', next: 'end' },
        story,
        meal,
      ],
    },
    pots: {
      lines: ["Thank you, but she'd only say I was dodging."],
      replies: [
        { text: 'Fair enough.', next: 'end' },
        { text: "I'll come back.", next: 'end' },
      ],
    },
    huts: {
      lines: ['Slowly. I keep getting lost between the huts. They all look the same to me.'],
      replies: [
        { text: "You'll learn them.", next: 'end' },
        { text: 'Count them from the cookhouse.', next: 'end' },
      ],
    },
    notYet: {
      lines: ["Oh. Good. I mean, not good. But I'm glad it isn't only me."],
      replies: [
        { text: "It isn't only you.", next: 'end' },
        { text: 'We can be strange together.', next: 'end' },
      ],
    },
    fed: {
      lines: ["For me? I've carried bowls all day and nobody's handed me one."],
      replies: [
        { text: 'Sit and eat it.', next: 'end' },
        { text: "You've earned it.", next: 'end' },
      ],
    },
    sleep: {
      lines: [
        'Everyone told me the first night would be the worst. The grinding at nightfall, and then the screaming out in the maze.',
        "I sat by the fire for all of it. The others went white. I just listened, and I wasn't afraid. I felt I ought to be.",
        "Then the walls grind again in the small hours. They say it's far off and small, and it still wakes them. Every night, I sleep like a stone.",
        "It ought to be a good thing. It frightens me more than the noise would. What sort of person sleeps through that?",
      ],
      replies: [
        { text: 'Maybe someone who feels safe here.', next: 'end', effects: step1 },
        { text: "Count yourself lucky. I can't sleep through it.", next: 'end', effects: step1 },
      ],
    },
    // Step 2: what frightens her instead of the noise.
    storyUsed: {
      lines: [
        "I've worked out what frightens me instead. It isn't the noise. It's how quickly I got used to it.",
        "I like it here. The pots, the heat, Tamsin talking over me. I wake up wanting to be useful. Then I think: I came from somewhere, and I'm not missing it.",
        "Everyone else is afraid of the walls. I'm afraid I'll stop being afraid of anything and just stay.",
      ],
      replies: [
        { text: "Liking it here isn't a betrayal.", next: 'end', effects: step(2) },
        { text: 'Then keep asking yourself what you miss.', next: 'end', effects: step(2) },
      ],
    },
    // Step 3: the night the small hours woke her at last.
    storyWoken: {
      lines: [
        'It happened last night. The grinding in the small hours woke me. Every other night, nothing at all.',
        "It was far away and small, just like they say. Stone on stone, a long way off. My heart was going as if I'd run the length of the yard.",
        "And I was glad. I know that's odd. I lay in the dark so glad I was frightened, because it meant I was one of you and not something that only looked like it.",
        "Then someone in the hut whispered 'far wall, go back to sleep'. And I did. It was the first time I wasn't alone with it.",
      ],
      replies: [
        { text: 'That sounds like a good night, strangely.', next: 'end', effects: step(3) },
        { text: "I'm glad it woke you. I mean that kindly.", next: 'end', effects: step(3) },
      ],
    },
    // Step 4: settling in, afraid like everyone, and all right.
    storySettled: {
      lines: [
        "The walls have woken me again since. And again. I don't mind it. It's strange, being afraid and fine at once.",
        "I know my way between the huts without asking now. I know who snores. I know Tamsin goes quiet when she's worried, which is when to be most careful of the pots.",
        "I've stopped asking whether this is a dream. It's a place. Somewhere to be afraid and still get up in the morning.",
      ],
      replies: [
        { text: "Somewhere to get up. That's a lot.", next: 'end', effects: step(4) },
        { text: "You've settled in better than I did.", next: 'end', effects: step(4) },
      ],
    },
  },
  // From the day she comes: four, in place of the six. The day itself has the one that needs no night here behind it
  // (ruling P2-R34), whichever day that is; then the first pair, in turn by day, until her first week is out.
  everyday: [
    // The days after the rescue, whichever act they fall in, as she hears it at the cookhouse. None is said before it,
    // and none says she saw it: it may have ended before she came.
    { text: "Ivo's home, they say. People smile when they say it. It's like a room when somebody opens a window.", when: rescued('home') },
    { text: "I'd like to be brave enough to go out after someone. I'm not. I'm glad somebody was.", when: rescued('home') },
    { text: "Ivo's at Juno's, they say, with his leg bound up. He sent his bowl back with a joke in it. Tamsin says that's a good sign.", when: abed('lost') },
    { text: 'Tamsin burned the bread the morning Ivo was carried in, they say, and nobody said a thing. I believe it.', when: rescued('lost') },
    { text: "Tamsin sends Ivo's bowl over to Juno's first now. She says it'll pass. She said it without looking up.", when: abed('left') },
    { text: "Some people stop talking when you come into the cookhouse, since Ivo got hurt. I haven't. I just thought you should know.", when: rescued('left') },
    // The acts.
    { text: 'I carry the wayfinders their bowls first. They go quiet over them. I never ask.', when: { ...came, act: [2] } },
    { text: "The wayfinders smell of dust and rope. I'd like to ask where they've been. I never do.", when: { ...came, act: [2] } },
    { text: "Tamsin's let me stir the big pot. She says I'm steadier than I think.", when: { ...came, act: [3] } },
    { text: "People talk quieter by the fire these nights. I stir louder, so nobody thinks I'm listening.", when: { ...came, act: [3] } },
    { text: "Everyone's eating faster, and sleeping worse. It feels like the base is listening for something.", when: { ...came, act: [4] } },
    { text: "I've started leaving my shoes by the door. I don't know why. It just felt right.", when: { ...came, act: [4] } },
    // The day she comes: the one line that needs no night here.
    { text: "Tamsin has me on the pots. She never stops talking. I can't keep anyone's name straight.", when: { ...came, within: { flag: CAME, days: 0 } } },
    { text: 'I dreamed about the road last night. Walking and walking, and the trees closing in. Silly.', when: { ...came, within: { flag: CAME, days: 6 } } },
    { text: "Tamsin has me on the pots. She never stops talking. I can't keep anyone's name straight.", when: { ...came, within: { flag: CAME, days: 6 } } },
    { text: "I found my way to the healer's without asking today. It's the small things.", when: { since: { flag: CAME, days: 7 } } },
    { text: 'Rook counts us all in at dusk, out loud. I like being part of the count now.', when: { since: { flag: CAME, days: 7 } } },
  ],
  again: "Hi. I'm Tove. It's so bright up here. You had your hand out before I tripped. Thank you.",
  storyTopics: [
    { step: 2, topic: 'what frightens her instead' },
    { step: 3, topic: 'the night the walls in the small hours wake her' },
    { step: 4, topic: 'settling in: afraid like everyone, and all right' },
  ],
};
