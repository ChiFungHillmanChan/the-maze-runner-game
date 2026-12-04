// The footsteps' recorded takes, as the build's URLs for SampleLoader: five short takes for each ground a foot can stand
// on (render/base/pure/surface), in src/audio/sfx/steps/ (mono AAC .m4a, 5–10 KB each, about 190 KB in all). Grass,
// plank and stone are Kenney's Impact Sounds (CC0); dirt and soil were made with ElevenLabs' sound-effects model (see
// CREDITS.md). Each ground's takes were levelled to one loudness by scripts/level-music.mjs --mono, the harder grounds a
// little louder, as real steps are. Vite gives each file a hashed URL in the build; nothing is fetched until a loader is
// armed.
import type { Surface } from '../render/base/pure/surface';
import dirt1 from './sfx/steps/dirt-1.m4a?url';
import dirt2 from './sfx/steps/dirt-2.m4a?url';
import dirt3 from './sfx/steps/dirt-3.m4a?url';
import dirt4 from './sfx/steps/dirt-4.m4a?url';
import dirt5 from './sfx/steps/dirt-5.m4a?url';
import grass1 from './sfx/steps/grass-1.m4a?url';
import grass2 from './sfx/steps/grass-2.m4a?url';
import grass3 from './sfx/steps/grass-3.m4a?url';
import grass4 from './sfx/steps/grass-4.m4a?url';
import grass5 from './sfx/steps/grass-5.m4a?url';
import plank1 from './sfx/steps/plank-1.m4a?url';
import plank2 from './sfx/steps/plank-2.m4a?url';
import plank3 from './sfx/steps/plank-3.m4a?url';
import plank4 from './sfx/steps/plank-4.m4a?url';
import plank5 from './sfx/steps/plank-5.m4a?url';
import soil1 from './sfx/steps/soil-1.m4a?url';
import soil2 from './sfx/steps/soil-2.m4a?url';
import soil3 from './sfx/steps/soil-3.m4a?url';
import soil4 from './sfx/steps/soil-4.m4a?url';
import soil5 from './sfx/steps/soil-5.m4a?url';
import stone1 from './sfx/steps/stone-1.m4a?url';
import stone2 from './sfx/steps/stone-2.m4a?url';
import stone3 from './sfx/steps/stone-3.m4a?url';
import stone4 from './sfx/steps/stone-4.m4a?url';
import stone5 from './sfx/steps/stone-5.m4a?url';

/** Each ground's step takes' file URLs, five a ground, in order. Nothing is fetched until a loader is armed. */
export const STEP_FILES: Readonly<Record<Surface, readonly string[]>> = {
  grass: [grass1, grass2, grass3, grass4, grass5],
  dirt: [dirt1, dirt2, dirt3, dirt4, dirt5],
  soil: [soil1, soil2, soil3, soil4, soil5],
  plank: [plank1, plank2, plank3, plank4, plank5],
  stone: [stone1, stone2, stone3, stone4, stone5],
};
