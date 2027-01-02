# Brief for the recording session

Record seven clips of real play of this game, in first person, for a 58-second trailer, with its real UI and its own sound, and push them to the branch `video/jam-trailer` as `video/clips/<take>.mp4` (1920 x 1080, 30 frames a second, H.264 and AAC). Somebody else edits the trailer. Do the work yourself, without starting more agents.

## Start

1. Check that `CLAUDE_CODE_REMOTE` is `true`. If it is not, stop: no headless browser may run on anybody's own computer.
2. `git fetch origin && git checkout video/jam-trailer`. Read `CLAUDE.md` (its rules bind you), `video/README.md` (the trailer's manner, the rules for a take and the table of the takes), then `video/rec.mjs`, `video/vt.js` and `video/takes.mjs`.
3. The session-start hook sets up Node 24, `npm ci` and `CHROME`. If it failed, read `/tmp/cloud-session-start.log`. Check that a Chrome or Chromium is really there, and install one, and ffmpeg with libx264, if not. The backdrop of the `title` take is an H.264 video: check that the browser plays it, and say so if it cannot.

## How the recorder works

- Run `node video/rec.mjs --take probe --preset high` first. The recorder has never been run, only checked for syntax, so expect to debug it. It takes `scripts/smoke.mjs` up to its main part (its G and S press real keys, click and move the mouse), puts the page on its own clock, and steps the game a frame at a time, with a picture of each while the camera is on. The sound is the game's own, drawn in step with the picture.
- With no graphics card a frame may take a second or more. That does not change the picture. Use the best preset (`high`, else `medium`) that lets all of them finish in a few hours. Off camera, `rec.skip` up to 3 takes longer steps. Two or three takes at once, each on its own `--port`, is fine if it is really faster.
- `title` and `jump` in `takes.mjs` belong to an older plan: leave them, and do not record them. `steer` (the way home, followed with the mouse) is there for `night` and can serve `maze` with a slower turn. Write the takes of the README's table. The steps `newgame`, `door`, `build` and `climb` in `scripts/smoke.mjs` already get to most of these places. The dev's live lines are in `src/story/script/s19live.ts` and `s20.ts`, and `src/game/liveNarrator.ts` and `src/story/liveLines.ts` pick them. For the Husks see `src/game/nightFlow.ts` (`meet`, `debugSpawn`, the first stare).
- Run long recordings in the background and wait for their exit.

## What an earlier session found (its fixes were never pushed: make them again)

- The recorder works: picture, cutting and sound came out of the probe. At `high` a frame of the yard took about 2.3 s on its own, and far more with three browsers at once. Chrome used about one core of four.
- The game sees a software graphics chip, shows a warning about it, and does not keep the chosen preset. Hide the chip's name from the page (`UNMASKED_RENDERER_WEBGL`, in `vt.js`) so that `--preset` really applies. Check it by reading the live settings.
- Off camera there is no need to draw. Make the WebGL draw calls do nothing in `vt.js` while a flag is set, so that set-up runs fast; then draw a second or so of frames before `roll()`, so that shaders and textures are ready.
- A new game picks a random maze (`crypto.getRandomValues` in `src/main.ts`). Give the page a fixed value, so that a place found while scouting is there in the take, and change it to get the narrator's line that a take wants.
- The sound can end a few hundredths of a second before the picture: allow for it when the clip is joined.
- Mesa's software Vulkan (`mesa-vulkan-drivers`, `--use-angle=vulkan`, `VK_ICD_FILENAMES` set to `lvp_icd.json`) may draw faster than SwiftShader. It was not measured. Try it once, and keep the faster one.

## A clip passes when

- You have opened its stills in `video/out/<take>/` and looked at one for each second. What happens is in frame and large enough to read on a phone; no camera in a wall, no jerk in a turn, no black frame, nothing missing, and the HUD and captions are whole.
- It is real play from `roll()` to `cut()`: no cut, speed-up, teleport or clock jump, and no code moving the player. The trailer's claim of unedited gameplay rests on this. Setting up before the camera starts is fine.
- No debug overlay, no error, English UI, no ending and no story secret.
- It has sound (ffmpeg `volumedetect`), and each of the dev's spoken lines starts within about 0.2 s of its typed caption. Report missing sound; never put something else in its place.
- `ffprobe` shows the size, the frame rate and the README's length. A second or two more at each end is welcome.

## Limits

- **Nobody is there to approve a command, and a permission prompt stops the whole session.** The last one stopped on an `rm` with a wildcard after a `cd`. Never use a wildcard, `-r` or `-f` with `rm`: write to a new folder name instead, or delete one file by its full path. If a command is refused, go another way.
- Push the recorder's fixes as soon as the probe passes, and each clip as soon as it passes.
- Change files under `video/` only, never the game, its tests or its workflows. Work round a game bug in the take, and report it.
- No full test run or build. No push to `main`, no force-push, merge, deploy or pull request.
- No secret, local path or username in a commit. Keep `video/out/` uncommitted. Commit each finished clip to `video/clips/`, under 40 MB, with a contact sheet `video/clips/<take>.jpg` of one frame a second, and push after each one.

## Report

Write `video/clips/REPORT.md` and push it last. For each take: done or not, length, preset, what is seen second by second with the exact captions and their times, the spoken lines and their times, what was set up before the camera started, and anything wrong. Then ms per frame, total time, and each failed clip with its reason. Call no clip done unless you looked at its frames. If only some are good, push those and say so.
