# Husk Roar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Husk's synthesised scream with three recorded roars (generated with ElevenLabs), keeping every cue's timing, with a deeper synth fallback that can't sound like a cackle.

**Architecture:** The roars are small mono `.m4a` files, imported with Vite `?url`, fetched and decoded once the audio graph exists, whatever the Music setting, by a `SampleLoader`. They are handed to `AudioEngine.setRoars`. `AudioEngine.scream` plays one of them through today's panner and envelope when it has them, and the retuned synth when it doesn't.

**Tech Stack:** TypeScript, Web Audio, Vite, Vitest (node environment, `tests/audio/fakeAudio.ts`), macOS `afconvert` through `scripts/level-music.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-01-base-detail-design.md`, sections "G1. Sound samples" and "Part 1. Husk roar".

## Global Constraints

- Timing is unchanged for every cue:
  - nightfall: delay 0–1.5 s, pitch 0.8–1.2, length 1.2–2 s;
  - spot hold: delay 0.35 s, pitch 1.12 ±0.06, length 1.3 s;
  - story cue and debug K: 1.6 s.
- Pitch becomes `playbackRate`. Length is shaped by today's envelope: a 0.04 s attack, hold to 60% of the length, fall to 30% by 85%, 0 at the end.
- It plays through the same HRTF `panner()` with `SCREAM_FALLOFF` (ref 8, rolloff 0.6). Its peak loudness matches today's scream within ±1.5 dB.
- Every roar clip holds usable sound for at least 2.6 s.
- The fallback synth is the old one with the waver at 0 and the voice an octave down: from 420 → 210, peak 950 → 480, sag 820 → 400, to 300 → 150.
- Samples play on `g.master` (never the music bus), load regardless of the Music setting, and every buffer source is pushed to `sourceLog`, so `hushStory` cuts a story scream.
- Credits: `CREDITS.md` gets a "Sounds" section saying the roar was generated with ElevenLabs. The two lines saying every other sound is made in code are corrected.
- No API key, no `.env` content and no local path is ever committed.

## Review Focus

1. **A scream before the roars decode** (the first nightfall can come before the fetch ends on a slow line) plays the retuned synth, never silence and never the old cackle. Pinned in Task 2.
2. **A story scream that is skipped** (`hushStory`) must stop the roar too, not let it ring on. Pinned in Task 2.
3. **Pitch 1.2 at length 2 s** must not run off the end of a clip: 2.4 s of clip is needed and each clip has ≥ 2.6 s. Pinned in Task 1 (clip lengths) and Task 2 (stop time).
4. **Music switched off** must not stop the roars loading. Pinned in Task 3.
5. **One roar file failing** to fetch or decode must leave the others working; all failing leaves the synth. Pinned in Task 3.

---

### Task 1: The roar files

Done by the controller, not a subagent: it needs the API key and the candidates in the session scratchpad. The candidates were generated on 2026-12-01 with `ELEVENLABS_API_KEY_2` (key 1 had 0 credits). The three picked by measurement (deep, low share of 5–15 Hz envelope wobble, ≥ 2.6 s usable) are `roar-b1`, `roar-f1` and `roar-f2`.

**Files:**
- Modify: `scripts/level-music.mjs` (a `--mono` flag)
- Create: `src/audio/sfx/roar-1.m4a`, `src/audio/sfx/roar-2.m4a`, `src/audio/sfx/roar-3.m4a`
- Test: `tests/scripts/levelMusicArgs.test.ts`, only if `parseArgs` can be imported without running the script; otherwise the flag is checked by Step 3's output.

- [ ] **Step 1: Add `--mono` to `scripts/level-music.mjs`.** With it, step 1 keeps one channel (the mean of the source's channels) instead of doubling to stereo, and the encode writes 1 channel. Without it, nothing changes. Add the flag to the usage line and the header comment.
- [ ] **Step 2: Level each pick.** Run `node scripts/level-music.mjs <pick>.mp3 src/audio/sfx/roar-N.m4a --mono --lufs -14 --tp -1 --max 3.4 --fade 0.3 --kbps 96 --start <lead>`, where `<lead>` trims leading silence to at most 0.02 s (b1: 0, f1: 0.07, f2: 0).
- [ ] **Step 3: Check each output.** Decode it back to WAV (`afconvert -f WAVE -d LEI16@44100 -c 1`) and run the scratchpad's `roar/analyse.mjs` on it.
  - Expected: usable ≥ 2.6 s, 1 channel, each file under 60 KB.
- [ ] **Step 4: Commit** `scripts/level-music.mjs` and the three `.m4a` files: "feat(audio): three recorded Husk roars, levelled mono [src/audio/sfx]".

### Task 2: The engine plays roars, and the fallback can't cackle

**Files:**
- Modify: `src/audio/audio.ts` (SHRIEK ~175, `scream()` ~1057, a `sample()` helper beside `noise()` ~1424, `AudioProbe` ~42)
- Test: `tests/audio/audio.test.ts` (the scream tests ~1095–1195), `tests/audio/storySounds.test.ts` (~174, ~207)

**Interfaces:**
- Produces:
  - `AudioEngine.setRoars(buffers: readonly AudioBuffer[]): void`, which replaces the set; an empty array goes back to the synth;
  - `export function roarPick(pos: SoundPos, count: number, n: number): number`, an index in `[0, n)`;
  - `AudioProbe.roars: number`, the count of roar buffers set.

- [ ] **Step 1: Write the failing tests** in `tests/audio/audio.test.ts`:
  - **`with roars set, a scream plays one of them where it stands`**, after `a.setRoars([b1, b2, b3])` (fake buffers from `lastCtx.createBuffer(1, 44100 * 3)`), with cue `{ delay: 0.7, pitch: 1.15, length: 1.8 }` at `{ x: 12, z: -30 }`:
    - exactly one node made with `buffer` set to one of b1/b2/b3, and no `sawtooth` node;
    - its `playbackRate` is 1.15;
    - its `start` is at `4 + 0.7`, and its stop is ≤ `4 + 0.7 + 1.8 + 0.05`;
    - exactly one HRTF panner, at (12, −30), with ref 8 and rolloff 0.6;
    - the gain feeding the panner peaks above 0 and settles to 0 by the end.
  - **`a story scream with roars is cut by hushStory`:** `a.story('scream', {x:0,z:0})`, then `a.hushStory()`. The roar's source gets a `stop` call at `t + MURMUR.cutStop` (as the story's own sounds do).
  - **`roarPick spreads screams over every variant`:**
    - `new Set([0..7].map(i => roarPick({x: i*3, z: -i}, i, 3)))` has size 3;
    - `roarPick` is pure: same args, same result;
    - it always returns an integer in [0, 3).
  - **`a probe counts the roars`:** `probe().roars` is 0, then 3 after `setRoars` of three buffers, then 0 after `setRoars([])`.
  - **Change `a scream is placed at its spot…`** (no roars set, so the fallback): the saws peak at `480 * cue.pitch` (was 950) and end at `150 * cue.pitch` (was 300).
  - **Add `the fallback scream has no waver`:** the gain node fed by the `sine` waver oscillator has every scheduled value 0 (no detune swing). The curve-hash test is unchanged (the shaper is the same).
- [ ] **Step 2: Run them to see them fail.** Run `npx vitest run tests/audio/audio.test.ts`. Expected: the new tests FAIL (`setRoars` is not a function; the saws still peak at 950).
- [ ] **Step 3: Implement it in `src/audio/audio.ts`.**
  - **SHRIEK:** `from: 210, peak: 480, sag: 400, to: 150, waver: 0`. Keep the rest. Rewrite the SHRIEK comment to say it is the fallback, an octave down and with no waver, so it can never cackle.
  - **`sample(ctx, buffer, rate): AudioBufferSourceNode`** next to `noise()`: not looping, `playbackRate.value = rate`, pushed to `sourceLog`.
  - **`scream()`:** with `this.roars.length > 0`, build `env` → `panner(SCREAM_FALLOFF)` exactly as now.
    - Pick `this.roars[roarPick(pos, this.screams++, n)]` and play it with `sample(ctx, buf, opts.pitch)`, started at `t` and stopped at `end + 0.05`.
    - Use today's envelope with `ROAR_LEVEL` in place of `S.level`.
    - Otherwise run today's synth body.
  - **`ROAR_LEVEL`:** a new constant, set to 0.7 for now. Task 4 calibrates it.
  - **`roarPick`:** an integer hash of `Math.round(pos.x * 10)`, `Math.round(pos.z * 10)` and `count` (FNV-1a or an imul mix), modulo n.
- [ ] **Step 4: Update the storySounds tests.** In `tests/audio/storySounds.test.ts` (~174: "2 saws"; ~207: "no curve"), keep their meaning for the fallback path (no roars set). Change only the frequencies if they are asserted.
- [ ] **Step 5: Run the audio tests.** Run `npx vitest run tests/audio`. Expected: all PASS.
- [ ] **Step 6: Typecheck.** Run `npm run typecheck`. Expected: exit 0.
- [ ] **Step 7: Commit:** "feat(audio): a Husk's scream plays a recorded roar when it has one; the synth fallback drops an octave and loses its waver [audio.ts]".

### Task 3: Load the roars once the sound is ready, music or not

**Files:**
- Create: `src/audio/sfxFiles.ts`, `src/audio/sampleLoader.ts`
- Modify: `src/main.ts:148-166` (create and arm the loader)
- Test: `tests/audio/sampleLoader.test.ts`

**Interfaces:**
- Consumes: `AudioEngine.setRoars`, `AudioEngine.decode`, `armWhenReady(loader, sound)` from `src/audio/musicLoader.ts`.
- Produces:
  - `export const ROAR_FILES: readonly string[]` (three `?url` imports of `./sfx/roar-N.m4a`);
  - `export class SampleLoader { constructor(urls: readonly string[], decode: (bytes: ArrayBuffer) => Promise<AudioBuffer>, loaded: (buffers: readonly AudioBuffer[]) => void, fetchBytes?: (url: string) => Promise<ArrayBuffer>); arm(): void }`.

- [ ] **Step 1: Write the failing tests** in `tests/audio/sampleLoader.test.ts`, with a fake `fetchBytes` and `decode`:
  - **`nothing is fetched until armed`:** construct, don't arm; `fetchBytes` is never called.
  - **`armed, it fetches every file once and hands over the buffers in order`:** arm twice; each URL is fetched once; `loaded` is called once with the three decoded buffers in URL order.
  - **`a file that fails is left out, the rest still load`:** the second fetch rejects; `loaded` gets the first and third buffers.
  - **`when every file fails, loaded is never called`** (the engine keeps the synth).
  - **`it arms through armWhenReady like the music`:** `armWhenReady(loader, { ready: false, state: 'suspended' })` fetches nothing; with `ready: true` it fetches.
- [ ] **Step 2: Run to fail.** Run `npx vitest run tests/audio/sampleLoader.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `SampleLoader`.**
  - It loads all files in parallel (they are about 40 KB each).
  - `fetchBytes` defaults to `fetch(url).then(r => r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status)))`.
  - Errors are swallowed per file, with one `console.warn` naming the file.
  - `ROAR_FILES` in `src/audio/sfxFiles.ts`, with a header comment saying where the files came from (ElevenLabs, levelled by `scripts/level-music.mjs --mono`).
- [ ] **Step 4: Wire it in `src/main.ts`.**
  - After `const audio = new AudioEngine()`: `const roars = new SampleLoader(ROAR_FILES, (b) => audio.decode(b), (bufs) => audio.setRoars(bufs));`
  - In `armMusic`, call `armWhenReady(roars, audio)` first, outside the bench hold and whatever the Music setting, then return the music's answer as today.
  - Update `armMusic`'s comment to say it also arms the sound effects.
  - Check in `src/game/Game.ts` (`armMusicLater`) and the title (main.ts:362) that `armMusic` is called with Music off too. If a caller skips it when Music is off, arm the roars at that call site as well.
- [ ] **Step 5: Run.** Run `npx vitest run tests/audio && npm run typecheck`. Expected: PASS, exit 0.
- [ ] **Step 6: Commit:** "feat(audio): the roars load once the sound is ready, whatever the Music setting [sampleLoader.ts, sfxFiles.ts, main.ts]".

### Task 4: Match the loudness, credit it, and check it in a browser

Done by the controller.

**Files:**
- Modify: `src/audio/audio.ts` (`ROAR_LEVEL` and its comment), `CREDITS.md`
- Test: whole suite

- [ ] **Step 1: Measure.**
  - In headless Chrome (throwaway profile, never port 5391, `arch -arm64`), on a dev page, render one fallback scream and one roar at `ROAR_LEVEL` through an `OfflineAudioContext` stand-in for `AudioContext`, with the listener at the scream's spot (inside 8 m, so the panner's distance gain is 1).
  - Measure each with `scripts/loudness.mjs` (short-term max, and sample peak).
- [ ] **Step 2: Set `ROAR_LEVEL`** so the roar's short-term max is within ±1.5 dB of the fallback's. Write both measured numbers into its comment.
- [ ] **Step 3: Credits.** In `CREDITS.md`:
  - add a "Sounds" section: "The Husks' roars were generated with ElevenLabs' sound-effects model (AI-generated), levelled and encoded for the game";
  - fix the header line and the Music section's "Every other sound is made in code" so they no longer claim every other sound is code-made.
- [ ] **Step 4: Full gate.** Run `npm run typecheck && npm test && npm run build`. Expected: exit 0; the built `dist/assets` has three roar files.
- [ ] **Step 5: Browser smoke.** On the dev server in headless Chrome:
  - load a run in save slot 3;
  - unlock audio with a click;
  - read `probe().roars === 3` through the dev read;
  - press debug K; the scream's source is an `AudioBufferSourceNode`, not oscillators (read through the probe or a console line from a dev hook).
- [ ] **Step 6: Commit and open the PR** to `main`. The PR also carries the spec and this plan. Title: "Husk roar: a real roar replaces the synthesised scream (base detail, part 1)". Then send the owner the before/after sound and ask to merge.
