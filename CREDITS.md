# Credits

Third-party work used in Shiftwall, with its authors and licences. Everything not listed here (the maze, the Husks,
the base's buildings and props, the textures, every sound but the base's four pieces of music, and all the writing)
is made for the game, in code.

## People

**Ultimate Animated Character Pack** by Quaternius, released under
[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) (public domain).
Source: https://quaternius.com/packs/ultimatedanimatedcharacter.html

Sixteen bodies: Casual, Casual2, Casual3, Worker, Doctor (the young pair), Chef, Suit and OldClassy, each Male and
Female, with the pack's 17 animations. Repacked to GLB by `scripts/pack-characters.mjs` into `public/characters/`
(one file per body, about 7 MB in all); clips stored once, in `anims.glb`; OldClassy's top hats left out. The game
tints each figure per person and paints the eyes and brows dark; crouch-walk and other missing motions are built in
code from the pack's clips. CC0 asks for no credit; it is given here anyway, with thanks.

## Music

The base's music is four recordings, each released under
[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) (CC0 1.0, public domain), from OpenGameArt.
CC0 asks for no credit; it is given here anyway, with thanks. Each was levelled to one loudness and encoded as AAC by
`scripts/level-music.mjs`, into `src/audio/music/`. Every other sound is made in code. The CC0 licence on each
piece's own page was read on 2026-11-29.

- **Etirwer** by Kistol. CC0 1.0 (public domain). Source: https://opengameart.org/content/etirwer. Levelled; kept whole.
- **Wooden Inn** by Indieteur. CC0 1.0 (public domain). Source: https://opengameart.org/content/wooden-inn. Trimmed to
  about two minutes (with a short fade-out) and levelled.
- **Balance** (from the album "It's time for adventure 2") by Loyalty Freak Music (Komiku). CC0 1.0 (public domain).
  Source: https://opengameart.org/content/balance-0. Trimmed to about two minutes (with a short fade-out) and
  levelled.
- **Sunset Plains** by Yoiyami. CC0 1.0 (public domain). Source: https://opengameart.org/content/sunset-plains.
  Trimmed to about two minutes (with a short fade-out) and levelled.

## Fonts

**EB Garamond** by Georg Duffner and Octavio Pardo, and **Figtree** by Erik Kennedy, both released under the
[SIL Open Font License 1.1](https://openfontlicense.org/). Sources: https://github.com/octaviopardo/EBGaramond12 and
https://github.com/erikdkennedy/figtree

EB Garamond sets the headings, names and the journal; Figtree sets the rest of the UI. Each is the Latin subset of the
variable font (weights 400 to 700), as Google Fonts serves it, in `src/ui/fonts/`, unmodified, with the licence and
copyright notices beside them in `src/ui/fonts/OFL.txt`.

## Code

**three.js** by the three.js authors, released under the [MIT License](https://github.com/mrdoob/three.js/blob/dev/LICENSE).
Source: https://threejs.org/

The game's 3D rendering, and the glTF loader, skeleton cloning and animation system that bring in the people. It is
the one library the game ships with; the build tools (Vite, TypeScript, Vitest) are used only to build and test it.
