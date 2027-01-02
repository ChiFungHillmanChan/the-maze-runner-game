# Recording the gameplay trailer

`node video/rec.mjs --take <name>` plays the real game with real keys and the mouse, and records it with its real UI and its own sound. The page runs on a clock of its own (`video/vt.js`), so a machine with no graphics card records the same play, only slower. It needs Chrome (`CHROME`) and ffmpeg with libx264. Each take writes `video/out/<take>.mp4`, 1920 x 1080 at 30 frames a second, and a still for each second in `video/out/<take>/`.

This branch is for the recording only. It is not for merging.

## The rules for a take

- While the camera is on (`rec.roll()` to `rec.cut()`), nothing is cut, sped up, staged or moved by code: only keys, clicks and the mouse's travel. The trailer says "gameplay", so it has to be.
- Before the camera starts, a take may jump the clock or put the player somewhere, as the debug keys do.
- The HUD, the prompts, the menus and the dev's typed captions stay on. No debug overlay may show.
- English, third person, save slot 3, a fresh profile.
- No ending is shown, and nothing that gives one away.

## The takes wanted

| Take | Length | What happens |
| --- | ---: | --- |
| `title` | 6 to 8 s | The title, New Game, the slot, Who are you?, Start. The pointer is drawn, as a headless page has none |
| `jump` | 11 to 14 s | Day 1 outdoors in the camp. "Bot, jump twice if you can hear me." The player jumps twice. He answers |
| `talk` | 6 to 8 s | Up to a person in the camp, E, their line, a reply picked with a number key, and their answer |
| `journal` | 5 to 7 s | Tab opens the journal, and Q turns the tabs, with the People and Missions pages held long enough to read |
| `climb` | 9 to 12 s | The last marks of Kit's route up the wall by the north gate, E for each, then the top, and the view turned over the maze |
| `button` | 5 to 7 s | Walks up to the button that says not to press it, presses it with E, and the dev answers |
| `build` | 7 to 9 s | In the maze at 21:00, a wall in view as it grinds to its new place, with the patch slip |
| `chase` | 12 to 16 s | Night in the maze. A Husk sees the player. W and Shift held, the way home steered with the mouse, the Husk behind seen at least once |
