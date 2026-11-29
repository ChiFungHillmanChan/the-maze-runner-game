# Stage 1b: the numbers, against stage 0

Task 10 of the stage 1b plan. Nothing was changed to meet a target: no lever was pulled.

- **A** is `9bdac8b`, the commit stage 1b started from.
- **B** is `gfx/real-world` at `08397bb`. B also carries work that is not stage 1b's: stage 1a's texture worker, stage 4's people, Task 12b's grass and pine in the graphics test, the jank lane and audio-defer. The absolute targets are judged on B as it is.
- **The machine** is the M5 MacBook (ANGLE Metal), Chrome 158, run native (every Chrome process was checked to be arm64). Other lanes shared it. Each figure carries the 1-minute load, and a run at a load of 8 or more is marked noisy.

## How it was measured

- **Caveat (added 2026-11-29, after Part B's bench smoke run).** These rows were timed with the bench from before Part B's Task B5a. A smoke run of that bench, with only B5a's step log added and on a later tree (the log did not apply to this tree), showed the opening scene still filming in every scene: `filming=true`, with the clock held at base-noon. So these rows most likely timed a paused run with the opening scene on screen, not play. They stay valid against each other, since both sides used the same bench, but must not be compared with rows from the B5a bench or later. Any new before/after re-times both sides on the current bench.

- **The bench page** (`?bench=1&preset=…`), run as `scripts/bench.sh` runs it: headless, 1512 × 945 at 2×, slot 3, the bench's fixed seed.
- **Three rounds** of High, Medium and Low, A and B in turn (A then B, B then A, A then B). Each scene's figure is the median of its three runs.
- **Averages and 95th percentiles** come from uncapped runs. **Worst frames and the start** come from runs with vsync on. This is how `bench.sh` itself says to read them.
- **One change from `bench.sh`: the page is opened once Chrome is up, not as Chrome's first page.**
  - Opened first, base-noon gets one frame of about half a second on both A and B. It came in all 18 runs with vsync (500–617 ms) and in 17 of 18 uncapped (528–758 ms).
  - **Opened once Chrome is up, the frame is gone.** Four headless runs under CDP showed it: B on Low, vsync on, every frame recorded for 15–17 s, at loads 2.1–5.0. One ran at the default scale (traced). Three ran at 2×: one with the store seeded, one with it empty, and one empty with the sound on.
  - **What those four showed:** in each, the only frame over 50 ms was the start's own first frame, which holds the build (300–367 ms, about 0.2 s in). No frame over 50 ms came after the start settled.
  - **The A/B rounds below, opened the same way,** have no frame over 16.8 ms in any of their 18 vsync runs.
  - **It isn't the sound.** Opened first, B's Low with vsync had it with the sound muted (516.6 ms) and with it on (533.3 ms).
  - So the frame goes with opening the page as Chrome's first page. What inside Chrome makes it was not traced.
  - Rounds run that way earlier are set aside. They were also run at a lowered priority by mistake.
- **A's bench was given B's `checkShaderErrors` off** (B's bench draws as played, R3-16), in a scratch copy only. Both sides then time the same thing.

## The A/B table (1512 × 945 at 2×)

Three rounds a side. Avg and p95 are medians in ms. Worst is the largest over the three rounds, uncapped and with vsync.

| preset | scene | A avg | A p95 | A worst (uncapped / vsync) | B avg | B p95 | B worst (uncapped / vsync) | B against A (avg) |
|---|---|---|---|---|---|---|---|---|
| High | base-noon | 2.17 | 4.00 | 20.6 / 16.8 | 6.31 | 9.70 | 25.6 / 16.8 | +191 % |
| High | maze-nightfall | 3.06 | 4.40 | 12.3 / 16.8 | 5.72 | 7.40 | 16.3 / 16.8 | +87 % |
| High | base-dusk | 3.22 | 4.50 | 11.6 / 16.8 | 5.03 | 6.90 | 8.6 / 16.8 | +56 % |
| Medium | base-noon | 1.84 | 3.70 | 12.4 / 16.8 | 2.42 | 5.40 | 16.2 / 16.8 | +32 % |
| Medium | maze-nightfall | 2.54 | 4.90 | 10.6 / 16.8 | 3.95 | 7.40 | 12.5 / 16.8 | +56 % |
| Medium | base-dusk | 2.55 | 5.00 | 8.9 / 16.8 | 3.32 | 6.50 | 9.7 / 16.8 | +30 % |
| Low | base-noon | 1.68 | 3.70 | 10.4 / 16.8 | 1.72 | 3.70 | 12.6 / 16.8 | +2 % |
| Low | maze-nightfall | 1.87 | 3.90 | 6.2 / 16.8 | 1.94 | 3.80 | 9.3 / 16.8 | +4 % |
| Low | base-dusk | 1.71 | 3.00 | 13.4 / 16.8 | 1.84 | 3.20 | 6.6 / 16.8 | +8 % |

- **Loads, uncapped:** 3.8–11.6. Two runs were noisy: B's High in rounds 1 (8.1) and 3 (11.6).
- **Loads, vsync:** 4.0–11.9. Two runs were noisy: B's High (11.9) and Low (8.4) in round 1.
- **The size drawn:** High 4 MP, Medium 2.2 MP, Low 1 MP.
- **B's draw calls** per frame, by scene (noon / nightfall / dusk): High 105 / 154 / 176, Medium 105 / 139 / 160, Low 87 / 123 / 144.

## At the Dell's size (3360 × 1890 at 2×)

One round a side.

| preset | scene | A avg | A p95 | A worst (uncapped / vsync) | B avg | B p95 | B worst (uncapped / vsync) | B against A (avg) |
|---|---|---|---|---|---|---|---|---|
| High | base-noon | 2.10 | 3.50 | 11.2 / 16.8 | 5.85 | 8.30 | 20.5 / 16.8 | +179 % |
| High | maze-nightfall | 2.71 | 3.40 | 6.5 / 16.8 | 9.35 | 13.70 | 35.2 / 16.8 | +245 % |
| High | base-dusk | 2.87 | 3.50 | 9.1 / 16.8 | 5.24 | 10.90 | 13.5 / 16.8 | +83 % |
| Medium | base-noon | 1.60 | 2.70 | 9.0 / 16.8 | 2.11 | 3.40 | 10.9 / 16.8 | +32 % |
| Medium | maze-nightfall | 1.96 | 3.10 | 5.1 / 16.8 | 2.77 | 3.60 | 6.0 / 16.8 | +41 % |
| Medium | base-dusk | 2.07 | 3.20 | 4.1 / 16.8 | 2.49 | 3.60 | 5.5 / 16.8 | +20 % |
| Low | base-noon | 1.89 | 4.40 | 11.8 / 16.8 | 1.57 | 2.70 | 8.7 / 16.8 | −17 % |
| Low | maze-nightfall | 1.58 | 2.60 | 4.0 / 16.8 | 1.65 | 2.70 | 4.8 / 16.8 | +4 % |
| Low | base-dusk | 1.71 | 2.90 | 4.1 / 16.8 | 1.64 | 2.60 | 3.9 / 16.8 | −4 % |

- **Loads:** 4.8–15.4. These runs were noisy: B's Medium (15.4) and Low (11.0) uncapped, B's High (9.9) and A's Low (11.8) with vsync.
- **The size drawn:** High and Medium are held to the same 4 MP and 2.2 MP as at the bench's size. Low draws 1.5 MP.

## The targets

| target | result |
|---|---|
| High: every scene's average is 16.7 ms or less, and its p95 under 20 ms | **Pass.** B's dearest scene is 6.31 ms average and 9.70 p95 at the bench's size, and 9.35 and 13.70 at the Dell's. |
| No frame over 50 ms in any scene on any preset, after the start has settled | **Pass.** Every vsync run's worst frame is 16.8 ms, in every scene on every preset, at both sizes. |
| Low costs no more than A's Low plus 10 % | **At the line: over by median, under by mean.** On nine rounds a side, base-dusk is +10.5 % by median, over the line, and −1.3 % by mean, under it. At about 1.7 ms a frame, that is within the noise. The other two scenes are under the line both ways. On the plan's three rounds Low reads +2 %, +4 % and +8 % at the bench's size, and −17 %, +4 % and −4 % at the Dell's. See "Low, nine rounds a side" below. |
| The start settles no later than A's plus 300 ms | **Pass, with vsync.** See the next table. |

### Low, nine rounds a side

Low's frames are 1.5–2.1 ms, and a single run moves by up to 15 %. An earlier set (set aside above) had read maze-nightfall at +20 %, so Low got six more alternating rounds, run as above (uncapped, loads 6.0–9.9).

| scene | A, median of 9 | B, median of 9 | B against A, by median | B against A, by mean |
|---|---|---|---|---|
| base-noon | 1.630 | 1.610 | −1.2 % | +0.6 % |
| maze-nightfall | 1.760 | 1.900 | +8.0 % | +8.1 % |
| base-dusk | 1.710 | 1.890 | +10.5 % | −1.3 % |

- **Base-dusk is over the +10 % line by median** (+10.5 %) **and under it by mean** (−1.3 %). At about 1.7 ms a frame, the gap between the two is within the noise. Maze-nightfall is under the line both ways (+8.0 %, +8.1 %).
- **The people's share,** measured as the carried ruling asks (`c62e15a^1` against `c62e15a`, the same bench, six alternating Low rounds, loads 5.6–19.8; the last seven runs noisy), is −1.6 % in base-noon, +0.3 % in maze-nightfall and +2.3 % in base-dusk.
- **So the people don't take Low over the line.** What B adds on Low beyond them is the sky, tone mapping, stage 1a's textures and 12b's work.
- **No lever applies to Low.** The plan's levers are the passes' and the live bake's, and Low draws straight to the screen with the light held.

**The start, settled from before the build** (ms; median, then each run):

| preset | A, vsync | B, vsync | B against A | A, uncapped | B, uncapped |
|---|---|---|---|---|---|
| High | 382 (366, 382, 415) | 430 (430, 397, 456) | +48 | 375 (389, 375, 362) | 1278 (1324, 1278, 1248) |
| Medium | 398 (348, 432, 398) | 428 (393, 428, 463) | +30 | 399 (399, 378, 410) | 968 (959, 968, 1042) |
| Low | 415 (398, 416, 415) | 345 (331, 345, 378) | −70 | 392 (392, 377, 439) | 929 (923, 929, 934) |

At the Dell's size, with vsync, B against A is +32 ms on High, +82 on Medium and +11 on Low.

**Why B's uncapped start settles late.** Uncapped, B settles 540–900 ms after A. The cause is one frame of 66–92 ms at about 1 s in, which stage 0 does not have.
- In a trace of it, the page's main thread is idle. The compositor thread spends 65 ms in a raster `Finish`, waiting for the GPU.
- It comes as the painted textures go up (stage 1a's texture worker). It comes again when they come from the browser's cache.
- An uncapped run keeps many frames queued ahead of the GPU, so any wait on the GPU drains that queue first. That is why `bench.sh` judges stalls from vsync runs.
- With vsync, no frame of B's start reaches 50 ms.
- **The trace puts it at the textures' upload,** not in stage 1b's passes.
- **The people's share of it, measured,** is none. This is the carried ruling's split, `c62e15a^1` against `c62e15a`, on the same bench, native, uncapped, in alternating rounds. The start settles at (median, then each run at its load):

| preset | `c62e15a^1` | `c62e15a` | difference |
|---|---|---|---|
| High | 1168 (1187 at 5.6, 1154 at 34.0, 1168 at 33.0) | 1217 (1217 at 6.7, 1231 at 6.4, 1051 at 20.0) | +49 |
| Medium | 940 (969 at 6.4, 535 at 24.6, 940 at 27.5) | 939 (944 at 6.9, 939 at 12.6, 882 at 17.9) | −1 |
| Low (six rounds a side) | 903 (782, 900, 906, 1003, 913, 743; loads 5.6–19.6) | 855 (917, 923, 545, 817, 853, 856; loads 6.8–19.8) | −49 |

- Rounds at a load of 8 or more are noisy: most of the split's rounds after the first ran there, because another lane was busy.
- `c62e15a^1` already settles 510–790 ms after A, so the people's merge doesn't cause the late start. The differences are within the runs' spread.

## What the bench doesn't see

These ran in headed Chrome, on throwaway profiles, at High, with the frame counter on. The Mac's display ran at 120 Hz, so a frame is 8.3 ms, except where it is noted as 60 Hz.

### The step drill (`?shots=1&preset=high&step=1`)

Four runs, at load 8–13 (noisy). Run 4 drew at 60 Hz. Times are the longest frame in ms.

| change | run 1 | run 2 | run 3 | run 4 |
|---|---|---|---|---|
| still (no change) | 16.6 | 9.3 | 9.0 | 17.5 |
| `ao` off | 9.3 | 9.2 | 16.7 | 17.5 |
| `glow` off | 9.2 | 9.0 | 9.1 | 17.4 |
| `undo` (both back on) | 9.0 | 9.0 | 8.8 | 17.5 |
| `route` (to Low, which recompiles; not a target) | 91.8 | 75.0 | 83.3 | 50.9 |

**Pass:** `ao`, `glow` and `undo` are all under 50 ms.

### The resolution step

Render resolution was set from 100 % to 70 % mid-run on the bench page: the canvas went from 2654 × 1506 to 1858 × 1054. Two runs, at load 10–16.

- **The frame that remakes the targets:** 8.4 ms (run 1) and 16.9 ms (run 2, at 60 Hz).
- **The longest of the next 30 frames:** 8.7 and 9.4 ms (run 1), and 17.4 and 17.4 ms (run 2).
- **Pass.**

Back up to 100 % is not a target. Run 1 had one 92 ms frame in the 30 frames after one such change, though not in the first four. The frame that remade the targets was 8.3 ms, and run 2's worst there was 17.6.

### A whole dusk on High (`?shots=1&preset=high&dusk=1`)

The `ENV` line gives each live bake's frame: the interval of the frame that baked.

| run | load | frames | worst | over 25 ms | over 50 ms | `ENV` frames in the dusk |
|---|---|---|---|---|---|---|
| 1 (120 Hz) | 15.7–21.4 | 5740 | 33.7 | 13 | 0 | 18 bakes, 7.3–16.9 ms |
| 2 (60 Hz) | 17.1–24.6 | 3601 | 17.7 | 0 | 0 | 18 bakes, 15.5–16.8 ms |
| 3 (120 Hz) | 8.0–9.5 | 6911 | 19.2 | 0 | 0 | none: the timed bake read 11.4 ms, so the light was held |

**Pass:** no `ENV` frame is over 25 ms.

- **Run 1's slow frames:** in one stretch of it, five bakes were each followed, three frames later, by a single frame of 25–34 ms. The other frames in that stretch were already running at 16.7 ms rather than 8.3, at a load of 15–21.
- **Runs 2 and 3:** none of that.
- **The run's first live bake,** at about 0.8 s, before the dusk: 35.1 and 39.2 ms.

### The JS heap over 30 s of play at High

| | used heap | collections (drops of 0.2 MB or more) | allocated (sampled) |
|---|---|---|---|
| A | 18.8–24.7 MB | 57 in 30 s | 27.4 MB/s |
| B | 21.5–26.4 MB | 63 in 30 s | 28.3 MB/s |

The heap saw-tooths on both sides alike. It is not stage 1b's.
- **70 % of what is allocated** is `edgeCenter` (`core/grid.ts`). It returns a new object, and the maze's moving-wall poses (`render/maze.ts`, `applyPoses`) call it every frame. It is the same on A.
- **Stage 1b's own share is about 1 %:** about 0.3 MB/s, from `skyLight`'s noise (`render/gfx/skyLight.ts`), which `EnvLight` runs every 100 ms.
- The finishing passes don't show among the sites that allocate.
- **Nothing was pulled.**

### `?drill=lose-context` on High

- The context was lost about 5 s into the run and given back 2.0 s later.
- At 0.6 s and at 2.1 s after it came back, the picture is lit, with a sky, its clouds and the sun's glow. The card "Graphics restarted, with your Custom graphics turned down." shows.
- The run went on drawing.
- **Pass.**

## The bake: its cost and mode

`ENV {build, timed, mode}` lines from these runs:

| preset (route) | build | timed bake | mode | load |
|---|---|---|---|---|
| High (passes) | 48.2–64.2 ms (3 runs) | 6.3–7.1 ms | live | 4.5–25 |
| High (passes), timed slow | 55.9 ms, 65.7 ms | 11.4 ms, 12.8 ms | held | 8–9.5, 28–33 |
| Medium (passes) | 56.9 ms | 6.5 ms | live | 6.6–8.4 |
| Medium (passes), timed slow | 103.7 ms | 12.9 ms | held | 25–31 |
| Low (direct) | 13.0–14.6 ms | none | held | 6–9 |

- **In a run, the live bake** is one frame every 4 s: 7.3–16.9 ms in the dusk runs above.
- **The run's first live bake** comes about 0.2 s after the build, and is dearer: 35.1, 38.3, 38.5 and 39.2 ms in four runs. It is under 50 ms, and it is not in the dusk, so it misses no target. It is the one `ENV` frame over 25 ms that was seen, and is noted as a finding.
- **In the run's start,** the build is 54–80 ms of the task. Most of that is the timed bake's read, which waits for the GPU (see "the run start" below).

## The three.js chunk

| | three.js | the game's own code | the paint worker |
|---|---|---|---|
| A | 606.28 kB (152.53 kB gzipped) | 668.60 kB | none |
| B | 666.00 kB (167.62 kB gzipped) | 797.36 kB | 37.58 kB |

- **three.js grew by 59.72 kB.** That is three's add-ons that B now imports: the sky (`Sky.js`), the AO pass (`GTAOPass`), the bloom (`UnrealBloomPass`) and the output pass.
- **No chunk is over 1000 kB,** and the build gives no size warning.
- The people's `kit` file (3,758.50 kB on B, 7,462.06 kB on A) is a binary asset, not a chunk.

## The carried checks

### Auto's pick, and whether it holds (R6-8, R6-9)

**The Mac was never idle during this task.** The load ran from 3.6 to 17, and other lanes' browsers shared the graphics chip. So R6-8's "idle M5" could not be had; each run's load is given below.

**Auto's pick on a first start: Medium in 6 of 7 starts, Low once.**
- The test measured High at 12.6–19.2 ms, and once at 46.1 ms. The verdict allows 12 ms.
- It measured Medium at 4.2–8.1 ms. The one time it measured 13.2 ms, Auto picked Low.
- As carried, Task 12b's grass is in the test, and the game won't draw it until stage 2's Task 13. This is reported, not fixed.

**R6-9's calibration, how it was run:**
- Five alternating pairs, with the same statistic on both sides: the probe's `frameMs`, the mean after a tenth is dropped off each end.
- **The game's raw frame samples:** each game run chip-timed about 1,895 frames, as 683–687 at dusk, 603–604 at noon and 606–607 at night. In ms of GPU work per frame:

| pair | load (game run) | High: frames, median, p95, worst | Medium: load, frames, median, p95, worst |
|---|---|---|---|
| 1 | 6.8 | 1895, 17.81, 22.61, 36.47 | 16.0 (noisy); 1895, 8.50, 15.60, 29.12 |
| 2 | 16.8 (noisy) | 1895, 10.56, 13.22, 21.15 | 11.6 (noisy); 1895, 8.28, 16.74, 30.43 |
| 3 | 7.7 | 1897, 11.10, 14.73, 29.55 | 5.7; 1894, 10.61, 16.44, 26.86 |
| 4 | 6.0 | 1895, 15.87, 24.17, 70.22 | 4.5; 1894, 6.23, 16.33, 26.32 |
| 5 | 5.5 | 1894, 13.92, 19.47, 25.21 | 4.5; 1894, 7.32, 11.55, 25.89 |

- **The game's side:** the bench page's three views, timed with the chip timer round `Finish.draw`, vsync on, all three views' frames pooled.
- **The test's side:** `runProbe`'s `frameMs`, the median of 3 runs.
- **The ratio** is the test's over the game's. R6-9's band is 1.0–1.3.

| pair | load (game run) | game High, by view (dusk / noon / night) | game High, all frames | test High | ratio |
|---|---|---|---|---|---|
| 1 | 6.8 | 16.94 / 18.88 / 17.81 | 17.81 | 12.95 | 0.73 |
| 2 | 16.8 (noisy) | 10.39 / 10.74 / 10.27 | 10.47 | 13.39 | 1.28 |
| 3 | 7.7 | 10.72 / 11.87 / 11.26 | 11.25 | 15.36 | 1.37 |
| 4 | 6.0 | 13.40 / 17.88 / 16.18 | 15.70 | 21.44 | 1.37 |
| 5 | 5.5 | 9.49 / 15.05 / 15.28 | 13.14 | 14.38 | 1.09 |
| **median** | | | | | **1.28** |

| pair | load (game run) | game Medium, by view (dusk / noon / night) | game Medium, all frames | test Medium | ratio |
|---|---|---|---|---|---|
| 1 | 16.0 (noisy) | 8.34 / 6.74 / 9.73 | 8.27 | 7.65 | 0.93 |
| 2 | 11.6 (noisy) | 9.00 / 6.87 / 10.27 | 8.77 | 6.15 | 0.70 |
| 3 | 5.7 | 10.84 / 9.84 / 10.98 | 10.57 | 5.76 | 0.54 |
| 4 | 4.5 | 6.29 / 7.14 / 7.84 | 6.88 | 6.56 | 0.95 |
| 5 | 4.5 | 7.63 / 5.76 / 8.63 | 7.35 | 6.84 | 0.93 |
| **median** | | | | | **0.93** |

**What the calibration says:**
- **High's median, 1.28, is inside the band.** The pairs spread from 0.73 to 1.37.
- **Medium's median, 0.93, is under the band.** The three quiet pairs give 0.54, 0.95 and 0.93.
- Under R6-9, a Medium under 1.0× means the test under-prices Medium, and the card layer goes into the test's scene before Auto ships. That is reported here, not done.

**Auto's pick holds in play.**
- On the test's own yardstick, the game's Medium is 6.9–10.6 ms, inside the 12 ms the verdict allows.
- The bench holds 60 fps on Medium, with no frame over 16.8 ms.
- The game's High on the same yardstick is 10.5–17.8 ms, over 12 ms in 3 of 5 pairs. So on this shared Mac, Medium is the safe pick, as R6-8 expected.

### M-3: the two PMREM bakes in one slice

**No task over 50 ms remains from it.**
- On a traced first start (Auto, at load 8–9), the title's warm bakes ran as three slices of 6.3, 3.1 and 3.6 ms.
- The longest task from the page's load to 10 s after the graphics test was 29 ms: the page's own script.
- No long task was recorded at all.

### The run start

The task that starts a run, from the tap to its end, at load 7–11 on B. Each part is the time inside that task, from the CPU profile.

| | title, New Game | title, Continue | shots page |
|---|---|---|---|
| **the task** | **438 ms** | **340 ms** | **472 ms** |
| the scene's compile (`compileAll`) | 136 | 168 | 176 |
| … of which the light's build (its timed bake, most of it a read that waits on the GPU) | 54 (52) | 63 (60) | 80 (63) |
| … of which the shadow warm | 62 | 61 | 46 |
| making the sound's context (`unlock`) | 101 | under 2 | 85 |
| the world, layout and maze meshes | 57 + 42 + 38 | 43 + 31 + 35 | 43 + 27 + 38 |
| the duties and beds | 18 | 32 | 38 |
| `getProgramInfoLog`, dev only (`checkShaderErrors`) | 44 | 58 | — |
| the next task: the first frame | 38 | 36 | not timed |

**At 4× CPU throttling:**

| | title, New Game | title, Continue | shots page |
|---|---|---|---|
| **the task** | **1285 ms** | **956 ms** | **1163 ms** |
| the scene's compile | 271 | 300 | 301 |
| the sound's context | 121 | under 2 | 88 |
| the world, layout and maze meshes | 162 + 119 + 136 | 146 + 102 + 116 | 165 + 116 + 134 |
| the duties and beds | 207 | 150 | 144 |
| the people (`game/people.ts`) | 86 | 71 | 82 |
| the next task (the people's first step and draw) | 128 | 97 | 150 |

- **Earlier, the start was a 420 ms task:** about 159 ms of compile and about 90 ms of sound graph.
- **The sound graph is now built in a task of its own** after the first frame: 11 ms after New Game, 7 ms after Continue.
- **What stays in the tap's task** is making the `AudioContext` itself, which has to happen inside the tap. It took 85–101 ms on New Game and on the shots page, and under 2 ms on Continue, where the same Chrome had made one a moment before the reload.
- **So the ~90 ms that was put down to the sound graph was mostly the context itself.** Moving the graph out (audio-defer) saved its 7–11 ms, not ~90. The tap's task on New Game is about as long as before.
- **The compile** is 136–176 ms. About 50–60 ms of it is the timed bake, most of which is its read waiting on the GPU.
- **No fix was made.** The run's scene compile is the story session's (hot files).

### The AO first frame at base noon (High)

**Pass.**
- At base noon on High, AO is on from the run's first frame, the one that holds the build.
- **The frames after the build:** 8.3, 24.9, then 9.2 ms or less (run 1, load 7.3, 120 Hz). In run 2 (load 8.9–11.7, 60 Hz), they were 16.5, 33.4, then 17.5 ms or less.
- **The 2 s after the noon jump:** at most 9.3 ms (run 1) and 17.7 ms (run 2).
- **The rest of the run:** no frame over 20 ms.

### The night views' frame times (High and Medium, against A)

**The −15 % night bound is brightness, and it is the night lane's** (stage 1b Task 8, R8-1 and R8-1b), as the controller ruled. Here, frame times only, as plain numbers with no target.

The bench's night scene (`maze-nightfall`, six Husks, 1512 × 945 at 2×; median of three rounds):

| preset | A avg / p95 | B avg / p95 | B against A |
|---|---|---|---|
| High | 3.06 / 4.40 ms | 5.72 / 7.40 ms | +87 % |
| Medium | 2.54 / 4.90 ms | 3.95 / 7.40 ms | +56 % |

**The shots page's night views** exist only on B (A predates the shots page), so they can't be set against A. One headless run per preset, uncapped, 1512 × 945 at 2×. Each view is timed over the last second before it is shot. Loads: High 4.5 → 6.6, Medium 6.2 → 8.4.

| view | High: frames, avg / p95 | High worst | Medium: frames, avg / p95 | Medium worst |
|---|---|---|---|---|
| base-night | 82, 12.13 / 11.8 ms | 338.3 | 247, 3.99 / 4.7 ms | 160.6 |
| corridor-night | 47, 21.11 / 12.4 ms | 631.3 | 217, 4.54 / 5.4 ms | 263.2 |
| corridor-night-lantern | 61, 16.14 / 11.2 ms | 579.8 | 206, 4.80 / 5.1 ms | 282.8 |
| hide-night | no frames in that second | — | 152, 6.45 / 5.4 ms | 455.8 |
| shaft-night | 150, 6.53 / 8.9 ms | 194.1 | 304, 3.27 / 4.3 ms | 124.2 |
| core-prop-night | 9, 110.69 / 931.5 ms | 931.5 | 100, 9.94 / 7.4 ms | 578.0 |
| vault-glyph-night | 68, 14.61 / 7.7 ms | 595.7 | 117, 8.41 / 8.2 ms | 453.4 |
| people-night | 85, 11.52 / 11.0 ms | 317.5 | 156, 6.34 / 8.5 ms | 180.2 |

- **Read the p95s, not the averages.** Before each view is shot, the page reads its pixels back to check its brightness. Uncapped, each readback waits for the whole queue of frames, so each second holds a frame of 124–932 ms (the worst column), and that frame lifts the average.
- **High's `core-prop-night`** had only 9 frames in its second, one of them 931.5 ms, so its average and p95 are that one frame. **High's `hide-night`** had no frame inside its second at all.
- With vsync, these views are held at the display's rate and say nothing about cost.

## Levers

**None pulled.** High's dearest scene is 6.31 ms on average at the bench's size (9.35 at the Dell's), against 16.7. The start is within its margin. Low is at its line, and none of the plan's levers touches Low.

## Misses and open items

- **The run's first live bake** is 35–39 ms. It is the only `ENV` frame over 25 ms seen. It comes in the start, not in a dusk.
- **Medium's calibration is under R6-9's band** (0.93×), so by R6-9 the card layer goes into the test before Auto ships.
- **The heap saw-tooths**, on A as on B. The allocation is `core/grid.ts`'s `edgeCenter`, called each frame by the maze's moving-wall poses. It is not stage 1b's, and is left to its owner.
- **Low is at its line in base-dusk:** over it by median (+10.5 % on nine rounds a side), under it by mean (−1.3 %), within the noise at about 1.7 ms. The people's share is 2.3 % or less.
- **The uncapped start** settles 540–900 ms after A's, and the people's share of it, measured, is none. It is a GPU wait as the painted textures go up (stage 1a), drained through an uncapped queue. It is not a target miss under the bench's rule, and with vsync the start is within 82 ms of A's.
- **Auto picks Medium on this Mac**, as carried (Task 12b's grass is in the test, and the game won't draw it until stage 2's Task 13). Reported, not fixed.
