import type { Script } from '../talk';

// Sol (spec §6.2, §6.4): he never talks to anyone, and gives the newcomer no reply at all until the rescue (§7, beat 8).
// Until then, walking up to him gives one line of what he does instead. After it, a placeholder that Phase 4 replaces
// with his story: he is the witness to where the old pages went. No common set.

export const SOL: Script = {
  npc: 'sol',
  silent: {
    when: { notFlag: 'rescue' },
    lines: [
      'Sol looks straight through you, and says nothing.',
      'Sol keeps his eyes on the ashes. Not a word.',
      'Sol turns his shoulder to you before you can speak.',
    ],
  },
  openers: [{ when: { flag: 'rescue' }, node: 'after' }],
  nodes: {
    after: {
      lines: [
        "You stayed out there for him. I didn't think anyone here still would.",
        "Give me time. I've been quiet so long I've forgotten how to start.",
      ],
      replies: [
        { text: 'Take all the time you need.', next: 'end' },
        { text: "I'll be at the fire, whenever you're ready.", next: 'end' },
      ],
    },
  },
  everyday: [],
  storyTopics: [
    { step: 2, topic: 'his first words' },
    { step: 3, topic: 'what he saw' },
    { step: 4, topic: 'where the old pages went' },
  ],
};
