// The Husk's recorded roars, as the build's URLs for SampleLoader: three short sound effects in src/audio/sfx/ (mono
// AAC .m4a, about 40 KB each), made with ElevenLabs' sound-effects model and levelled to an even loudness by
// scripts/level-music.mjs --mono. Vite gives each file a hashed URL in the build; nothing is fetched until the loader
// is armed.
import roar1 from './sfx/roar-1.m4a?url';
import roar2 from './sfx/roar-2.m4a?url';
import roar3 from './sfx/roar-3.m4a?url';

/** The Husk roars' file URLs, in order: three. Nothing is fetched until the loader is armed. */
export const ROAR_FILES: readonly string[] = [roar1, roar2, roar3];
