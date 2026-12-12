# Credits

Third-party work used in UNSUPERVISED, with its authors and licences, and what was made for it with AI
tools. Everything not listed here is made for the game, in code: the maze, the Husks, the base's buildings, every prop
but the hand tools and objects listed under Models (AI-generated with Tripo), the textures, every sound but the
recordings listed under Music and Sounds, and all the writing. Those recordings are the base's music, the Husks' roars
and the footsteps. The title screen's video and pictures, in `src/ui/title/`, are recorded from the game itself.

## People

**Ultimate Animated Character Pack** by Quaternius, released under
[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) (public domain).
Source: https://quaternius.com/packs/ultimatedanimatedcharacter.html

Sixteen bodies: Casual, Casual2, Casual3, Worker, Doctor (the young pair), Chef, Suit and OldClassy, each Male and
Female, with the pack's 17 animations. Repacked to GLB by `scripts/pack-characters.mjs` into `public/characters/`
(one file per body, about 7 MB in all); clips stored once, in `anims.glb`; OldClassy's top hats left out. The game
tints each figure per person and paints the eyes and brows dark; crouch-walk and other missing motions are built in
code from the pack's clips. CC0 asks for no credit; it is given here anyway, with thanks.

## Models

The hand tools and objects, in `assets/props/clean/`, were generated with Tripo AI's text-to-model
service (AI-generated) for this game: the hand tools (the hoe, the stew bowl, the seed bag, the watering can, the bucket,
the sickle, the basket, the axe, the knife, the resin pot, the ladle, the mortar, the hammer and the log), the crops in
the fields (the cabbage, the runner bean on its pole and the squash), the food and kitchenware (the basket of
vegetables, the grain sack, the cooking pot, the bread, the vegetables, the chopping board and the pan), the goat (with
its skeleton and its walk, rigged and animated by the same service), and
the rooms' furniture and household things (the tables, the bench, the stool, the chair, the cot, the chest, the shelf
of jars, the barrel, the hanging herbs, the herb rack, the basin stand, the lantern, the workbench, the tool wall, the
sawhorse, the grindstone, the coil of rope, the scroll rack, the writing desk, the pegs with clothes, the water jug, the
mug and the book). The prompts are in `scripts/props/prompts.json`. Each was cleaned with Blender by
`scripts/props/clean.mjs` (cut to its triangle budget, stood upright or turned and sized in metres, its texture shrunk,
and a few rebuilt from voxels with their colour baked back on; the goat cut down with its skin, joints and walk kept,
by `scripts/props/clean_rig.py`) and baked into `src/render/baked/props.bin` by
`npm run bake:props`.

## Music

The base's music is one recording, released under
[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) (CC0 1.0, public domain), from OpenGameArt.
CC0 asks for no credit; it is given here anyway, with thanks. It was levelled to one loudness and encoded as AAC by
`scripts/level-music.mjs`, into `src/audio/music/`. The other sounds are made in code, but for those under Sounds.
The CC0 licence on the piece's own page was read on 2026-11-29.

- **Etirwer** by Kistol. CC0 1.0 (public domain). Source: https://opengameart.org/content/etirwer. Levelled; kept whole.

## Sounds

The Husks' roars, in `src/audio/sfx/`, were generated with ElevenLabs' sound-effects model (AI-generated) for this
game: three takes kept of a dozen, trimmed, made mono, levelled to one loudness and encoded as AAC by
`scripts/level-music.mjs --mono`. If they can't load, the game falls back to a scream made in code.

The dev's spoken lines, in `public/voice/dev/` (a test on the `feat/dev-voice` branch), were generated with ElevenLabs'
text-to-speech, voice "George" (AI-generated), by `scripts/dev-voice.mjs`: one clip for each piece of a line and one for
each name or number a line fills in. Settings › Sound › Dev voice turns them down or off; the captions are typed either way.

The footsteps, in `src/audio/sfx/steps/`, five takes for each ground a foot can stand on:

- **Impact Sounds** by Kenney (www.kenney.nl), released under
  [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) (public domain). Source:
  https://kenney.nl/assets/impact-sounds. The steps on grass (`footstep_grass_000` to `004`), on planks
  (`footstep_wood_000` to `004`) and on stone (`footstep_concrete_000` to `004`). The pack's licence file says
  crediting Kenney is welcome but not required; it is given here anyway, with thanks.
- The steps on dirt paths and on tilled soil were generated with ElevenLabs' sound-effects model (AI-generated) for this
  game: five takes of each kept of a dozen.

Each was trimmed to its one footfall, made mono and encoded as AAC by `scripts/level-music.mjs --mono`, each ground's
takes levelled to one loudness, the harder grounds a little louder. Until they load, or if they can't, the game plays a
step made in code.

## Fonts

**EB Garamond** by Georg Duffner and Octavio Pardo, and **Figtree** by Erik Kennedy, both released under the
[SIL Open Font License 1.1](https://openfontlicense.org/). Sources: https://github.com/octaviopardo/EBGaramond12 and
https://github.com/erikdkennedy/figtree

EB Garamond sets the headings, names and the journal; Figtree sets the rest of the UI. Each is the Latin and Latin
Extended subsets of the variable font (weights 400 to 700), and for EB Garamond the Cyrillic subset too, as Google
Fonts serves them, in `src/ui/fonts/`, unmodified, with the licence and copyright notices beside them in
`src/ui/fonts/OFL.txt`.

**JetBrains Mono** by The JetBrains Mono Project Authors, released under the
[SIL Open Font License 1.1](https://openfontlicense.org/). Source: https://github.com/JetBrains/JetBrainsMono

JetBrains Mono sets the developer's captions, the patch slips and the clock. It is the Latin subset of the variable
font (weights 100 to 800), as Fontsource packages it, with its Latin Extended and Cyrillic subsets as Google Fonts
serves them, in `src/ui/fonts/`, unmodified; its notice is in the same `src/ui/fonts/OFL.txt`.

## Code

**three.js** by the three.js authors, released under the [MIT License](https://github.com/mrdoob/three.js/blob/dev/LICENSE).
Source: https://threejs.org/

The game's 3D rendering, and the glTF loader, skeleton cloning and animation system that bring in the people. It is
the one library the game ships with; the build tools (Vite, TypeScript, Vitest) are used only to build and test it.
