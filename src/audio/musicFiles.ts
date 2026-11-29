// The base music's recorded pieces (spec §5.2), as the build's URLs for PieceLoader. Task 8 fills the list with `?url`
// imports of src/audio/music/base-1..4.m4a. Until then it is empty (ruling R4): the base is silent between its gaps,
// the title is silent, and the maze music, which is synthesised, plays as ever.

/** The base pieces' file URLs, in order. Nothing is fetched until the loader is armed. */
export const BASE_PIECES: readonly string[] = [];
