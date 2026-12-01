// The climb's lines from S9 of the beta script (docs/superpowers/specs/2026-12-01-beta-build-script.md), by id, exactly
// as the script has them: Kit's line for each step of the climb ladder, Mara's gloves, and Bram at a tall stack. The
// rest of S9 is the cast's (lane 04): these are said by the climb beat (beats/climb), so they live apart. Pure data.

export const S9_CLIMB = Object.freeze({
  'kit.chalk1': 'Hey. Try my route. Eleven marks. Don\'t look down.',
  'kit.chalk2': 'They raised it. I added two marks.',
  'kit.spikes': 'Spikes now. You\'ll want gloves. Mara can sew.',
  'kit.air': 'There\'s something up top you can\'t see. Like glass. Try at night.',
  'kit.smooth': 'Finished walls have no gaps. Try the white ones out past the edge.',
  'mara.gloves_ask': 'Gloves? Bring me two cloth.',
  'mara.gloves_give': 'Here. Don\'t touch the spikes anyway.',
  'bram.enough': '…That\'s enough.',
} as const);

export type S9ClimbId = keyof typeof S9_CLIMB;
