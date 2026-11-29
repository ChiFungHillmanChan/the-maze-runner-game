# Graphics stage 0: hand-off to stage 1

Stage 0, the safety net and the Graphics settings, was merged into `design/the-living-maze` at **4185f84** on 2026-11-27, as a `--no-ff` merge of gfx/real-world cc990ef.

- **Review:** a whole-branch final review found 0 Critical and 8 Important issues. One fix wave and one scoped re-review followed, and every finding was addressed.
- **Gate:** 1513 tests, both tsc configs and the build.
- **Rulings:** every ruling made during stage 0, with its cost if wrong, is in `2026-11-26-real-world-graphics-stage0-rulings.md`, next to this file.

## Carried into stage 1

**Agreed with the story session (desktop-3a):**
- **The kit bake (first).** At build time, bake the parsed and merged bodies (`prepareBody`) and every clip, including the code clips in `render/clips.ts` (`crouchWalk` and the others). The page then does no GLTF parse, no `prepareBody` and no code-clip build.
  - Add `npm run bake:kit`, and change `"bake"` to `npm run bake:people && npm run bake:kit`.
  - Write a staleness test that rebuilds the kit and compares it with the bake: attributes, index, groups, morphs, bounds, `userData` and clip tracks.
  - A missing or corrupt bake fails loudly.
  - The story session reviews the kit-identity diff before it merges.
  - `characters.ts` and `clips.ts` belong to the graphics session.
  - Since tf6, `mergeParts` gives a plain `BufferAttribute` index.
- **Old-tier clean-up:** `SceneKit.setQuality`, the `Tier` overload of `createScene`, `CONFIG.QUALITY.tiers` and their use in `dev/lineup.ts`. Ping the story session before touching `config.ts`.
- **`render/maze.ts` (Phase 4 Task 35, not yet in design):**
  - `wallInstances(...)` now returns `{ meshes, at }`;
  - `buildMazeMeshes` builds a hidden `exitDoorway` and records `exitWall`;
  - the new `openExitWall(m, open)` shows the doorway.

  If a restyle touches `wallInstances` or the boundary walls, keep `{ meshes, at }` and the exit instance lookup, or tell the story session first.
- **Ask the story session before touching** `Game.ts`, `runControl.ts`, `interact.ts`, `player.ts`, `runFlow.ts`, `render/props.ts` or `render/storyProps.ts`: Phase 4's Tasks 12 and 35 are in them.

**Recovery and start-up:**
- **M8:** recompile the hidden materials after a context restore. Needs a hook in Game.ts; ask first.
- **M13:** a loading cover on run start that waits for `compileAsync`.
- **The `quiet` gate** before the on-load test has no timeout. A people load that stalls leaves the card on "Testing your graphics…" until Play. Players who click quickly never get the test, or the confirm re-test.
- **A run that fails to build** shows the crash copy that says "last time".
- **The card and the load bar** name the saved preset, not `presetInForce()`. A software chip with a carried-over High says "kept … High" while drawing Low.
- **Records saved before R22a** (Auto capped by device) aren't re-capped. Only the branch's own test devices can have one.

**Keep-smooth and pacing:**
- **CPU-bound detection:** no gain from resolution while the frame is busy means "not a cap", so go on to effects. Also add RenderScale's own settle window (R22r). Decide this with the device numbers.
- **`FramePace`:** after a long slow spell, `p` is learnt high, and for about 0.5 s frames are refused on jitter. Fix: when `n` is 1, let every frame through.
- **`set()` during a session drop** starts Custom from the saved values. One tap after a lost context can bring back a heavier budget.
- **`contextRestored`** clears Undo's `blocked` and the steps. Keep both.
- **The frame counter** holds its reading during a conversation, because no play time is counted.
- **Smoothing (MSAA)** is measured with the session's MSAA. Move MSAA to the composer's target in stage 1.

**Small:**
- **M11:** listen for a `resolution` media-query change.
- **M18:** Test again from the pause menu shows the test scene behind the translucent Settings panel.
- **`medianMs`** allocates each call. Use a `Float64Array` scratch, as `pace.ts` does.
- **Leftovers:**
  - the old `.fps-counter` comment in styles.css;
  - `crashedLastStart` is used only by tests;
  - crashGuard.ts:4's comment wraps late.
- **The final review's "Leave" table:**
  - keyboard Undo drops focus;
  - the menus.ts ↔ graphicsMenu.ts import cycle: move `el`/`button`/`Layer` to `ui/dom.ts`;
  - move the test orchestration out of main.ts;
  - two `?bench=` parsers;
  - chip-class strings for AMD APUs: check them against real device strings.

## The device check (before stage 1's budgets)

The checklist the user runs on the older Windows laptop and the iPhone or iPad is `2026-11-27-graphics-device-checklist.md`, next to this file. Its numbers set Low's and Medium's budgets.
- **On iPhone and iPad:** use a private tab, or press Test again, so no record from an earlier build is reused.
- **On iPad:** note whether a trackpad is attached. With one, the page may see a desktop, not a tablet.
