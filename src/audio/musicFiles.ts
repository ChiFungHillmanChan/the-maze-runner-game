// The base music's recorded piece (spec §5.2), as the build's URL for PieceLoader: one CC0 recording in src/audio/music/
// (Etirwer by Kistol, credited in CREDITS.md), levelled to an even loudness by scripts/level-music.mjs. The owner chose
// one piece instead of four (2026-11-30). Vite gives the file a hashed URL in the build; nothing is fetched until the
// loader is armed.
import base1 from './music/base-1.m4a?url';

/** The base pieces' file URLs, in order: one. Nothing is fetched until the loader is armed. */
export const BASE_PIECES: readonly string[] = [base1];
