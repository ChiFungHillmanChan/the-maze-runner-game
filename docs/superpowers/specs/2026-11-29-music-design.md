# Shiftwall: music (design)

Date: 2026-11-29
Amended 2026-11-30: the owner chose one piece (Etirwer) instead of four. Where this spec says four pieces, 4 to 6 MB or "never the same piece twice in a row", read it as amended below: one piece (about 1.3 MB), and the no-repeat rule applies only while another piece can play. With a lone piece (or a lone survivor of several that failed to load) a repeat is the only option, and silence for good would be worse, so the piece plays, rests its 60 to 180 s, and plays again.
Builds on: the sound as it stands (`src/audio/`: `audio.ts`, `soundscape.ts`, `storySounds.ts`), the living maze's day and night, and the settings' Sound tab (`src/ui/menus.ts`).

Marks used below: **(user)** is a decision the user made in the brainstorm. *(my call)* is mine and can be revisited.

## 1. Intent

Shiftwall has no music today. Every sound is synthesised in code with WebAudio: footsteps, wind, the tools, the cookhouse, the horn and bell, the wall grind, the Husks and the heartbeat. The user wants music for four moments (user):

1. **In the base, by day:** ordinary, easy music, there so the day is not boring. It is background and never takes the lead.
2. **Out in the maze, by day:** music that makes the player nervous.
3. **Near the end of the day, before the gates close:** the maze music speeds up, to remind the player to get home.
4. **At night:** full silence. The only rhythm is the heartbeat that already plays when a Husk is close.

Point 4 needs no new work: `Soundscape.bpm()` (`src/audio/soundscape.ts:202`) already gives a heartbeat only at night and only within `CONFIG.AUDIO.heartbeat.far` (20 m) of a Husk, or while hidden, at 60 to 140 bpm. The music's job at night is to be gone.

## 2. Goals, non-goals, anti-goals

**Goals**
- Base music in **pieces with silence between** (user, option C): a piece of about 2 minutes, then 1 to 3 minutes with no music, when the base's own sounds (tools, goats, cookhouse, wind) carry the day, then the next piece.
- Maze music that **does not stop** while the player is in the maze by day *(my call)*, because tension should not let go.
- **A version of the maze music for each of the six zones, A to F** (user, option B). A runner hears 6 to 10 minutes of it every day, so one fixed piece would turn into the boring thing too. The day's rota hands out a zone, so the player hears a different version on different days, and the music belongs to the place as the zone's stone and moss do.
- A **speed-up** that starts when the runners come home (`CONFIG.RUNNERS.back`, 440 s into the day, 7:20) and builds until the gates are shut at the end of dusk. From 7:20 to the gates closing is 2:40 of day plus 1:00 of dusk, 3:40 in all. That is longer than the roughly 3-minute walk from the outer wall to a gate, so a player who starts home when the music starts to hurry can still make it.
- **Settings (user):** in the Sound tab the player can turn music off, set the music's own volume, and still set the whole game's volume (the existing Master volume).
- Music that costs nothing to host: about 1.3 MB of files on a static host (amended 2026-11-30: one piece; it began as 4 to 6 MB), fetched after the run has started (see §5.7).

**Non-goals**
- Music at night, in any form (user).
- Ending music. The missions and endings design (`2026-11-28-missions-and-endings-design.md`) changes one ending into nine, so ending music waits for that work *(my call, agreed in the brainstorm)*.
- Music in the story's short movies (cutscenes). They keep their own story sounds; music hushes while they play *(my call, agreed)*.
- A separate effects volume. Master volume already covers the game's sounds; one more slider can come later if players ask *(my call)*.
- A music player, a track picker or a "skip track" button.

**Anti-goals** (failure even if it works)
- **Music that sounds like the *Maze Runner* films' score.** The living maze's IP rule covers music too: no theme, motif or style taken from the films.
- **Music that becomes the boring thing.** One loop heard five times a day, every day, is what option C exists to avoid. No base piece plays twice in a row while another piece can play (amended 2026-11-30: with one piece it repeats after its gap, so the 60 to 180 s of rest is what keeps it fresh). In the maze, the six zone versions do the same job.
- **Music that hides danger.** It must never cover the horn, the bell, the gates' grind or anything a player listens for.
- **Music that breaks the iPhone and iPad behaviour.** The device checklist's items 39 to 41 (`2026-11-27-graphics-device-checklist.md`) must still pass: no sound before the first touch, the player's own music in another app is not made quieter by the title, the game is silent with the silent switch on, and sound comes back after an app switch or a call.
- **Music that makes frames stutter.** Loading or decoding music must not break the graphics gates, in particular gate 2 (no frame over 50 ms after a run's build).
- **A licence risk.** No track whose licence forbids putting the raw file in this public, MIT-licensed repo, or forbids use in a game that might one day be sold.

## 3. Constraints

- **The split stays as it is (ruling R16):** `AudioEngine` only makes sounds; when to make them is the soundscape's job. Music follows the same split: a pure rule decides what should be playing, and the engine plays it.
- **Everything goes through the one `AudioContext`** the engine already has, behind its master gain and limiter, so Master volume, `suspend()`/`resume()`, `silence()`, the unlock in the gesture and iOS's interruption handling all apply to music without new code paths.
- **AudioParams move only by ramps or `setTargetAtTime`**, never by a `.value` write mid-play (the engine's own rule), so volume changes and crossfades never click.
- **Static hosting, no server.**
- **Saves:** the settings block is read leniently (`src/core/save.ts`). New fields default when missing or bad, so every existing settings save still loads.
- **Hot files:** `menus.ts`, `Game.ts` and `main.ts` are hot. Their hunks go to the story session, as the UI pass does (see §7).
- **Licences:** every track is **CC0** (user, option C). Each is listed in `CREDITS.md` with title, author, licence and source link, even though CC0 asks for none.
- **No ElevenLabs music in the game.** Its self-serve plans exclude "Studio Games" (games that are monetised and on more than one platform). The trailer's music stays in the trailer.

## 4. Approaches

Three ways were considered:

| Approach | Base music | Maze speed-up | Download | Trade-off |
|---|---|---|---|---|
| A. All synthesised in code, like every other sound | code | smooth, pitch unchanged | 0 MB | Melodic music made in code is hard to make sound good, and risks sounding cheap; many rounds of tuning by ear. |
| B. All recorded (CC0 or commissioned) | recordings | pre-made versions at a few tempos, crossfaded | about 6 MB | The speed-up jumps in steps instead of building smoothly; tempo versions need extra offline work. |
| **C. Hybrid (picked by the user)** | 1 CC0 recording, about 2 min (amended 2026-11-30; it began as 4) | **synthesised in code**: tempo is a number, so it builds smoothly from 7:20 to the gates closing | about 1.3 MB (it began as 4 to 6 MB), fetched after the run starts | Two systems to build, and the two must sound like one world. |

**Why C:** the base music has to be pleasant and never changes speed, which recordings do best. The maze's tension is pulse, drone and rhythm, which code does well, and the maze already sounds in code (wind, grind, heartbeat), so code-made maze music sits with it. CC0 removes the licence risk. (ElevenLabs, as used for the trailer, was ruled out: see §3.)

## 5. The design

### 5.1 What should be playing: one pure rule

A pure function, tested in node like the rest of `src/audio`'s rules, decides the music from the time and where the player stands *(my call)*:

```
musicCue(tp: TimePoint, place: 'base' | 'maze', ...) -> { kind: 'base' | 'maze' | 'none', urgency: 0..1 }
```

`place` is a small set, not a yes/no, so later places can join it without reworking the rule. The roots below the base (missions design §6) are the known one: what plays there is decided with the missions and endings work. Until then the roots are not built, and the rule knows only `base` and `maze` *(my call)*.

| Time | Player in the base | Player in the maze |
|---|---|---|
| Day, 0 to 440 s | `base` | `maze`, urgency 0 |
| Day, 440 to 600 s | `base` | `maze`, urgency rising |
| Dusk, 0 to 60 s | `base`, fading out over dusk so the horn and bell stand clear | `maze`, urgency rising to 1 as the gates shut |
| Night | `none` | `none` |
| Dawn | `none`, then `base` fades in as the day begins | `none` (a player still out at dawn hears the maze music start with the day) |

- `place` is `base` by the same test the story already uses (`storyHost.ts`: `cell >= 0 && isYard(cell)`), and `maze` otherwise.
- **Urgency** runs from 0 at `CONFIG.RUNNERS.back` (440 s of day) to 1 at the end of dusk, read from the clock, never hard-coded. Because the cue is a function of time, a debug time jump, a load or walking out of a gate mid-ramp all land on the right urgency at once.
- The curve's shape (straight, or easing in) is left to the builder's ear. It must be clearly faster by the start of dusk.

### 5.2 Base music: pieces and silence

- **One CC0 piece, Etirwer by Kistol** (amended 2026-11-30: the owner chose one piece instead of four; it began as four CC0 pieces) *(my call; the user's option C was "about 2 minutes" each)*, each about 2 minutes, warm and unhurried, in keeping with look A ("Lantern & Paper").
- A piece plays once (no loop), then 60 to 180 s of no music, then another piece. The next piece is never the one just played while another piece can play (amended 2026-11-30: with one piece, or one left that has not failed to load, it plays again after its gap). Spacing is cosmetic, so `Math.random` is allowed, as for the Husks' click spacing.
- The first piece of a day starts 5 to 20 s after the day begins *(my call)*, so dawn's quiet is felt.
- **Coming home by day, before the speed-up** (urgency 0): walking in from the maze crossfades the maze music out. If no base piece has played for over 60 s, a base piece starts at once, fading in, as a "made it home" *(my call)*. Otherwise the gap runs on.
- **Coming home during the speed-up** (from 7:20 of day to the gates' close), which is when most runners arrive: no base piece starts. Instead the maze music **resolves**: the pulse and the ticking drop out and it ends on a held chord over about 3 s. Then the horn, the bell and the gates closing are the reward *(my call)*. This is part of the synthesised maze music, so it needs no extra file. It never covers the horn, bell or gates (§2).
- **In dusk** the base music fades to silence by the gates' last 15 seconds.

### 5.3 Maze music: synthesised

- Built in `AudioEngine` from oscillators, noise and filters like the other voices, and scheduled a little ahead like the heartbeat (`HEART_LOOKAHEAD`), so it keeps time through frame hitches.
- Layers *(my call; sound left to the builder's ear)*: a low drone, a soft pulse at the tempo, a high tense pad, and a ticking layer that joins with urgency.
- **Urgency 0:** slow and spare, uneasy, not loud.
- **Urgency rising:** the tempo goes up smoothly (a start near 80 bpm and an end near 130 bpm are a guide, not a rule). Layers join in turn: the ticking at 7:20, more pulse by dusk, everything by the gates' last 15 seconds.
- **At the gates' close** (end of dusk) the maze music stops within about a second and the night is silent.
- It must not sound like a second heartbeat. The heartbeat is the night's sound alone, and the pulse should differ from it in timbre and register.

**The six zone versions** (user, option B):
- One synth, one set of instruments, one tempo curve and one urgency ramp for all six. What changes per zone is the **key, the pulse pattern and the chords** of the pad (user). The builder may add one or two more per-zone traits, such as the drone's colour, if each zone stays recognisably the same music.
- Each zone's version is plain data (a small table keyed by zone, like `SECTORS` in `src/core/sectors.ts`), so the six can be tuned without touching the synth code, and tested for being distinct.
- The version follows **the zone the player is standing in** (`sectorOfCell`), not the zone the rota handed out *(my call)*. On crossing into another zone it crossfades to that zone's version at the next bar, over a few seconds. Tempo and urgency carry straight across, so the speed-up never stalls or jumps at a zone border.
- The cue (§5.1) gains the zone as an input: `musicCue(tp, place, zone)`.

### 5.4 Moving between them

- At a gate, base and maze music crossfade over 2 to 4 s *(my call)*.
- A crossfade across the gate and back (a player stepping in and out) must not stack voices. One base piece and one maze voice exist at most.

### 5.5 Ducking

*(my call)*
- **Talking:** music dips to about half while a dialogue is open (time stands still then), and comes back on closing.
- **Cutscenes:** music fades out when a story movie starts and the cue resumes after it.
- **The horn, the bell and the gates' grind:** music dips briefly under each, so they always read.
- **Pause and the journal:** pause suspends the whole context as today. The journal (game keeps running) leaves the music alone.
- **The end of a run** (`Soundscape.stop()` and the engine's `silence()`): music stops with everything else.

### 5.6 The title screen

- The base music plays on the title, quieter than in play *(my call, agreed in the brainstorm)*.
- It starts only after the player's first tap or click on the title, which is also where the engine is unlocked. Today the engine unlocks only when a run starts, so the title needs an unlock on its first gesture. Before that tap the page makes no sound (checklist 39).

### 5.7 Files, loading and formats

- **Size:** amended 2026-11-30: one piece of about 2 min (2:10), 1.29 MB at about 77 kbit/s. It began as 4 pieces × 2 min = 8 min: at 64 kbit/s that is 8 × 0.48 MB ≈ 3.8 MB; at 96 kbit/s, ≈ 5.8 MB. The builder picks the lowest bitrate that sounds clean by ear.
- **Loading:** no music file is fetched before the run's first frames are stable (and on the title, not before the first tap). The pieces are fetched one at a time, the next one during the current piece or the gap, so the first-load download (about 2.5 MB today) does not grow.
- **Format:** AAC in `.m4a` first, which Safari, iPad and Chrome all play. The builder confirms it decodes in Chrome, Firefox and Safari; if one fails, an Opus twin is added and picked with `canPlayType`.
- **Loudness:** every piece is normalised to the same loudness offline before it is committed, then set by ear against the wind and the tools.
- **Where they live:** imported through Vite so each file is hashed under `assets/` and can be cached for a long time *(my call)*.

### 5.8 Settings

The Sound tab (`menus.ts:630`, today one slider, "Master volume") becomes *(the three controls are the user's; the layout is my call)*:

```
Sound
  Master volume   [==========------]  60%    (as today: every sound, music included)
  Music           [ On | Off ]
  Music volume    [=======---------]  45%    (greyed out while Music is Off)
```

- Two new settings fields, read leniently: `musicOn: boolean` (default `true`) and `music: number` 0..1 (default about 0.5, set by ear) *(my call)*.
- Changes apply at once, as every setting does now. Turning music off fades it out within about a second and stops fetching further pieces. Turning it on picks up the cue where the game stands.
- Effective music level = Master × Music volume, through a music gain under the master gain.

## 6. Verification

- **Unit tests (node, vitest):** `musicCue` across every phase, both sides of the gate, the 440 s threshold, urgency at 0 and 1, and debug time jumps. The base scheduler: no repeat in a row, gaps within 60 to 180 s, the "coming home" start. Settings: old saves load with defaults; bad values fall back.
- **Unit tests for the zones:** the six versions differ in key, pulse pattern or chords from each other; crossing a zone border keeps tempo and urgency continuous.
- **By ear, in Chrome on the computer first** (device testing never delays the plan): the user approves the CC0 piece from a shortlist (amended 2026-11-30: one piece, Etirwer); the maze music at urgency 0, at the 7:20 start and at the gates' close in one zone; then the six zone versions side by side, a short clip of each; and the homecoming resolve (§5.2).
- **The graphics gates** still pass with music on: gate 2 (no frame over 50 ms after a run's build), and the existing drills, with music fetching and decoding during a run.
- **Device checklist 39 to 41** on an iPhone or iPad, when one is to hand (never gating): silent before the first touch, the player's own music not made quieter by the title, silent with the silent switch on, sound back after an app switch or a call.
- **IP check:** the user listens to the shortlist with the films' score in mind; anything close is dropped.

## 7. Coordination

- `src/audio/**` (the engine's music voices, the cue rule, the scheduler) is new work in the audio files.
- `menus.ts` (the Sound tab), `Game.ts` (feeding the cue its inputs, the ducking hooks) and `main.ts` (applying the settings, the title's unlock) are hot: their hunks go to the story session to land, as in the UI pass.
- Music fetching and decoding during a run is the graphics session's concern for gate 2: tell it before the timing runs, and never run GPU timing while the owner is gaming.
- `CREDITS.md` and the README change: both say today that every sound is made in code. They should say the base music is one CC0 recording (amended 2026-11-30; it began as four) and everything else is made in code.

## 8. Left to the builder

- Finding the CC0 shortlist (about 8 to 10 candidates for the user to pick 4 from): sources whose licence is CC0 per track, with the licence checked on each track's own page. Not Pixabay: its licence is not CC0 and forbids redistributing files on their own.
- How the base pieces are played: decoded into an `AudioBuffer` (2 minutes of stereo at 48 kHz is about 46 MB decoded, so at most one piece is held, plus the next while it loads), or streamed through a media element routed into the context. Pick whichever keeps memory reasonable **and** keeps checklist items 39 to 41 true. An `<audio>` element can change how iOS treats the page's sound, so that path needs the device check before it is chosen.
- The maze music's sound: instruments, each zone's key, pulse pattern and chords, the exact tempo curve and the layer entry points, tuned by ear within §5.3.
- Exact fade times, duck depths and default levels, within the ranges above.
- Dev levers in the existing debug style, such as a readout of the cue and the urgency, and a key to jump to 7:20.
