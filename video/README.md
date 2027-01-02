# Recording the gameplay trailer

`node video/rec.mjs --take <name>` plays the real game with real keys and the mouse, and records it with its real UI and its own sound. The page runs on a clock of its own (`video/vt.js`), so a machine with no graphics card records the same play, only slower. It needs Chrome (`CHROME`) and ffmpeg with libx264. Each take writes `video/out/<take>.mp4`, 1920 x 1080 at 30 frames a second, and a still for each second in `video/out/<take>/`.

This branch is for the recording only. It is not for merging.

## The trailer

58 seconds, in the manner of a slow, narrated first-person launch trailer: black, one long quiet shot, a walk, a few things the player does that the narrator did not plan for, the dark, black again, the name. The narrator is the game's own dev, in the lines the game already has, said by the game itself in answer to what the player does. Nothing is written or voiced for the trailer, and no line, picture, music or name of any other game is used.

## The rules for a take

- **First person.** Pick it on the game's own "Who are you?" card, as a player would.
- **A calm hand.** Walk, never sprint, except in `night`. Turn slowly and ease in and out of every turn, 60 degrees a second at most. Look at one thing at a time and let it rest. No jitter, no snapping to an angle.
- While the camera is on (`rec.roll()` to `rec.cut()`), nothing is cut, sped up, staged or moved by code: only keys, clicks and the mouse's travel. The trailer says "gameplay", so it has to be.
- Before the camera starts, a take may jump the clock, choose the run's seed, or put the player somewhere, as the debug keys do.
- **The dev's lines come from the game.** Where a take wants a line, choose the seed and the moment so that the narrator says it by itself. Never play a clip by hand, and never add one afterwards. If another line of the same scene comes and is as good, keep it and say so.
- The HUD, the prompts, the menus and the dev's typed captions stay on. No debug overlay may show.
- English, save slot 3, a fresh profile.
- No ending is shown, and nothing that gives one away.

## The takes wanted, in the trailer's order

| Take | Length | What happens | The dev's line |
| --- | ---: | --- | --- |
| `wake` | 15 to 20 s | One shot from the black of a new game: `Test #001 started.`, then your room at noon, a slow look round, the door, and out into the light | "…OK. Bot, get up." and "Good. It moves." |
| `journal` | 11 to 14 s | Standing somewhere quiet in the camp, Tab opens the journal; its pages turned once or twice, each held long enough to read | "The bot opened its journal, and the developer leaned in to read it. I can't. I never added a way to read it. That felt polite at the time." |
| `maze` | 9 to 12 s | By day, out of the north gate and down the first long corridor, round one corner | "And the bot set off alone. Well, with me. For insurance purposes, alone." |
| `climb` | 9 to 12 s | Kit's route: the last marks, E for each, over the edge, and a slow turn over the whole maze | "Ah. The bot has mistaken my wall for a very steep path." |
| `button` | 9 to 12 s | A walk up to the button with the sign that says not to press it, a pause in front of the sign, then E | What he says as you come near and as you press it |
| `night` | 12 to 16 s | A dark corridor. A Husk's light at the far end, its stare, then it comes. Turn, sprint, and run for the way home | None needed: the game's own sound |
| `talk` | 7 to 9 s | Spare, last: up to a person in the camp, E, their line, a reply picked with a number key, their answer | None needed |
