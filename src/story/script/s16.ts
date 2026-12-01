// The beta script's S16 (meta reactions: what happens outside the game world, said at the next lunch or dusk, at low
// priority, once a run each), from docs/superpowers/specs/2026-12-01-beta-build-script.md. The script is the source:
// every string here is copied from it exactly. The script gives a Bot and a Knows line: Odd bot and Suspicion take the
// nearest lower stage's, the Bot's (S1). What triggers each is story/devlog META_TRIGGERS. Pure data.

import type { StageLines } from './s3';

export const META_LINES = {
  'meta.pause': { b: "The bot keeps pausing. Bots don't pause.", k: 'Take breaks. Good.' },
  'meta.gfx_down': { b: '…Did the bot just turn the shadows down?', k: 'Is my game slow on your computer? Sorry.' },
  'meta.gfx_up': { b: 'It turned everything up. Even the grass.', k: 'Looks better, right? I worked on that grass.' },
  'meta.view_first': { b: 'First person. Fine. I never finished the hands.', k: 'First person. The hands are bad, I know.' },
  'meta.view_third': { b: 'Third person. I never finished the back of your head.', k: 'You can see yourself now. Do you look OK?' },
  'meta.journal': { b: 'It reads its journal a lot.', k: 'You write a lot down. Me too.' },
  'meta.quit': { b: 'It logged off. Came back.', k: 'You came back.' },
  'meta.map': { b: "It keeps checking the map. Pell's map.", k: 'Pell would be proud.' },
  'meta.touch': { b: 'Is the bot on a phone?', k: "You're on a phone? On the bus?" },
  'meta.fullscreen': { b: 'Fullscreen, not fullscreen, fullscreen.', k: 'Pick one.' },
} as const satisfies Record<string, StageLines>;

export type MetaLineId = keyof typeof META_LINES;
