# The beta build: roadmap

Master plan for building `docs/superpowers/specs/2026-12-01-beta-build-design.md` (§) and its script `2026-12-01-beta-build-script.md` (S). The code survey behind it is summarised in "Facts" below.

## Method (the owner's)
- Everything lands on `feat/forgotten-beta` (local only; never pushed without the owner's word; never merged to main).
- Each stage is a **lane**: branch `fb/<lane>` cut from `feat/forgotten-beta` at the wave's start, worktree `.worktrees/fb-<lane>`. The lane's agent first writes its own detailed plan, `docs/superpowers/plans/2026-12-01-beta-<NN>-<lane>.md` (tasks, files, tests, from this roadmap + the spec + the script + the code), commits it, then builds it task by task.
- Subagents as fast as possible, no review while building. Every task: unit tests + `npm run typecheck`. Every lane ends with one full test run (`nice -n 19 npx vitest run --maxWorkers=3`) and `npm run build`, all green, before its final commit.
- Waves: lanes in a wave run in parallel; the orchestrator merges them into `feat/forgotten-beta` in the listed order, runs the full gate, then cuts the next wave.
- After the last wave: end-to-end play-through (smoke rewrite), a whole-branch review, fixes one by one, a picture pass of every new screen, a report to the owner.
- Commit messages end with the session's attribution lines. Committed docs carry no local paths or usernames.

## Rules every lane keeps
1. **Quote the script.** Every player-facing string comes from the script file by id, exactly. If a needed line is missing, add it to the script file in the same commit (mark it `(added by <lane>)`) rather than inventing it in code. Lines live as data in `src/story/script/*.ts`, one file per S-section, keyed by the script ids.
2. **Banned words.** `tests/ip-names.test.ts` bans "cage(s)", "runner(s)", "shiftwall", "three rules", "The Box"/"the Box", keeper(s), Glade, "The Creators", Thomas, Ben and more in player-facing strings. The cage is "the lift" in every string. Code identifiers may keep `cage`.
3. **Purity.** `src/core`, `src/people`, `src/story` stay pure (no `Date.now`, `Math.random`, DOM, three). Real time, tab-close, idle and date checks live in `src/game` or `src/main.ts` and reach the story as data. `story` imports only story, people, core, config (chunk rule).
4. **Third person.** Keep the 12 hand-over rules in `docs/superpowers/specs/2026-11-30-third-person-design.md` (only chaseWanted() and bodyComing() read settings.view; first person frozen; a new HUD element under .game-ui joins the hide rule in 14-scene-touch.css; a new foliage material needs the uSee fade; …). Every new scene and every new body state (climbing, sitting, wall top, grey zone) must look right in both views.
5. **Hot files stay thin.** `Game.ts`, `main.ts`, `config.ts`, `render/scene.ts`, `game/gameUi.ts`, `story/beat.ts`, `ui/styles.css`, `ui/journal.ts`: add registration lines and small hooks only; put logic in new files. New CSS goes in a new numbered slice plus a `tokens-<lane>.css` (policed by `tests/ui/styleSplit.test.ts`).
6. **Size lines.** Every chunk < 1000 kB, index < 900 kB; split, never raise. Base prop or place changes need `npm run bake` and the bake freshness test.
7. **Saves.** Old saves must still load (lenient readers; pad pages 6 → 7). New persistent keys sit beside the endings book key, have lenient readers, are carried by Export/Import, and are listed in `scripts/smoke.mjs`'s storage keys.
8. **Tests that pin the old 20-person story** are rewritten to the new behaviour or deleted together with the code they pin. Never delete a third-person, save-compat, purity, chunk or ip-names test. The one expected failure (`tests/e2e/exitEndings.test.ts:76`, `test.fails` on mission pacing) goes away with the mission pacing in stage 01; say so in the commit.
9. **UI.** Lantern & Paper for people's things; the dev's layer (mono, cream on near-black, pink #ff5cb4) for the dev's things (§17). Every new screen gets a UI gallery entry (`src/dev/uiGalleryFixtures.ts`, `tests/ui/uiGallery.test.ts`) so `scripts/ui-shots.mjs` can picture it. Touch layout and the 568×320 phone size must work. Keyboard and touch both.
10. **No browser runs** in lanes unless the lane's plan needs one; if it does, read the memory file browser-testing-rules first (slot 3 only, throwaway profile).

## Facts from the code survey (feat/forgotten-names 7aae1565)
- Clock: phase lengths already fit the new hours; change `WAVE_TIMES` [0,75,135] → [0,56,113]; vaults already open wave 2→3 (= 00:00–03:00). `FIRST_DAY_START` 300 = 12:00. Days never end today (`LAST_DAY` 1001). Chapters at days 1/8/20/40 (`story/chapters.ts`).
- Rollback to dawn exists: an 'ordinary' ending reloads `Game.lastSave` (`runFlow.ts:170`, `save.ts:298 deathSave`), carrying `caught` and map marks. The dawn save is a full world snapshot.
- Player has no height: `PlayerState` {x,z,yaw,pitch}; 2D circle collision; climb is a perch with eye lift.
- Cast is a frozen 19-id union used as Records everywhere: keep the 19 as a pool, add a saved roster of 10. Renderer hides anyone not posed. `applyTrust` is the single interaction path (log `seen.<id>`). "cut" is taken (meeting cut, scene cut): name the state `dropped.<id>`.
- Husk ids are owner indexes into ['you', ...CAST], `HUSK_COUNT` 20: needs an explicit owner list and a saved id→owner map. Own Husk logic exists (ending 11). Catch → reload exists. Husks never enter the Yard (`offLimits`).
- The lift: shaft, car, `storyPose(lift,hatch)`, 'cageLift' sound exist but are hidden/unused; the cage prop is a solid 3×3 box at (0,0). Ride = fade + `place` cue + 8 s scene.
- No inventory. Axes are NPC skills (`AXE_HOLDERS`). No checker material. Gun works only while 'armed' (player frozen).
- Burrow: fixed 39 cells at (-1000,0), `isBelow`, collision swap, light, stir, oil; entry at a sunk Husk or sealed.outside.
- Saves refuse pages ≠ `CONFIG.PAGES`. New Game keeps only the endings book (`shiftwall.endings.v1`), settings, graphics, notice.
- Player's room exists: `SHELTER` at (20,12.5), 4.5×4 m, 3 walls, not solid.
- Duty board prop at (-10,10) opens the mission board (`MissionBoardPanel`). Dialogue holds ≤ 4 replies.
- Captions: `say` cue → `CutscenePlayer.say` → overlay live strip; `speakerName` takes NpcId|'you'|null.
- Tests: vitest node env, no jsdom (fakeDoc); CSS layout pinned as text; UI gallery 34 screens; `src/dev/shots.ts` world shots; `scripts/smoke.mjs` headless Chrome, slot 3.

## Stages

### Wave 1 (foundation; two lanes in parallel)

**01 `spine`: the 7-day run and the endings frame.**
- `core/hours.ts` (pure: `hourOf`, `tpAt`, `nextBuild`); `WAVE_TIMES` [0,56,113]; vault nights 2, 4, 6 (§3.2); fix every test that pins 75/135.
- Run = 7 days (§2): night 7 deadline (hold night 7 until the night-7 logic decides; default → Release). Day 1 clock waits for the first input (game side) and the 2-minute idle check feeds No Response.
- Retire the 20-person main line: chapters and chapter pick, mission graph pacing (and the expected-fail test), act1 name flow (New Game asks no name; the protagonist is "Protagonist (unnamed)"), the old 20 endings' triggers and movies, beats that only serve the old line. Keep the systems (book, board shell, journal, breakables, climb, burrow, gun, truck, glow). Remove or rewrite the tests that pin what is retired.
- New endings table (§12): 20 ids `nowall sunset crash write swap double bin out stay first white ship all coop strike clear idle axed scare dc` + egg `late`; fields: group (up/down/out/stay/dev), kind (normal/hard/hidden/bad/true), after (rollback/day1/reinstall), links (§12.6), keepsake id. Each ending gets a placeholder scene (a card with its S5 card line) so every trigger works end to end before stages 10–12 build the real scenes.
- Flow actions: rollback (today's dawn, reuse 'ordinary'), day1 (rebuild `startSave(seed)` at 12:00 and carry the log), reinstall (new seed; keep only the persistent keys).
- Persistent keys beside the endings book: names book, room (placed items + keepsakes), test number (`Test #N`, counts runs), last-played time (game side), "seen this ending N times". Lenient readers, Export/Import, smoke key list.
- The test-number black screen at the start (S2 `open.black`) and the room wake (`open.wake`) as the new opening.

**02 `log`: the dev log, Humanity and the patch engine (pure + one RunSystem).**
- `story/devlog.ts`: the log (entries: day, tp, kind, subject, place, n). Kinds cover §4.2 P1–P20, §6, S4.0, S16. Saved per slot; carried across rollback and day1; cleared on reinstall.
- `story/humanity.ts`: §6 table, stages b/o/s/k (0–4, 5–9, 10–14, 15+), sticky "knows" with the day it happened; carried like the log; reinstall resets to 0 (5 after Too Soon).
- `story/patches.ts`: the patch rule table §4.2 as data + a registry (`rule id → handler`) that other stages fill; runs at the 21:00 build over today's log; produces patch notes (S17 lines, tags, header `Patch 0.{day}.{build}`, the always-last KNOWN line, the night-6 NEXT line, the pink-stretch line) and a "patched tonight" set (ids of things changed tonight) for the 03:00 rule (§7.1). Patch notes and the patched set are saved per run.
- `game/betaLog.ts` (RunSystem): records game-side events into the log through one function (`logEvent(kind, subject?, place?)`) and exposes it to systems; feeds the interaction path (`applyTrust` → `seen.<id>`, counts per day).
- Tests: the table, stages, sticky knows, carry rules, patch note text for each rule, determinism.

### Wave 2 (four lanes)

**03 `voice`: the dev's voice, the HUD clock, patch slips, the dev's layer.**
- Dev captions (§17.1): a `'dev'` speaker style, the typer with `{p}`, `{p2}`, `{del:N}`, fills, click sounds (synthesised, `audio/`), queueing, lunch/editor glyphs, instant-text setting, the journal "Log" tab (caption history).
- Line tables: S2–S8, S16 as data in `src/story/script/`; the composer: lunch (S3: opener + reactions by priority + closer), dusk (S4: opener + up to two reactions by S4.0 priority + editing remark + build call), pools with no-repeat-in-3, stage picking, night lines (S4.5), caught lines (S6.3), next-run openers (S6.1).
- HUD clock (§17.2): `DAY n · HH:MM`, bar to next build with three ticks (03:00 pink), `next build 21:00 · m:ss`, `building…`, `release` on night 7.
- Patch notes slip (§17.3) at each build; underline lines caused by the player.
- The dev's layer tokens: mono font (self-hosted, like EB Garamond/Figtree), pink, the new CSS slices; gallery entries.

**04 `cast`: ten people, the roster, the duty board.**
- Roster of 10 (§7.5): pool of 19 kept, saved roster, `dropped.<id>` cut rule from day 3 (0 interactions 2 days, max one per night, fewest total), cut people walk to the lift and leave; unnamed character (faceless flag, "Unnamed" plate, "(unwritten)"), reserves; Tove arrives day 2 (until stage 07 lands, arrival by the existing newcomer path; stage 07 moves it to the lift). The 9 cut characters are absent from the base from day 1.
- People's beta lines (S9) and Tove's copy rule (§7.8); the "Don't move tonight." option (trust ≥ 70).
- The duty board screen (§5, §17.4): Today (7 TODOs §5.1 with completion detectors, extra lines, the dev's ticks at lunch, notes when knows S8.3), Patch notes, Roster (cut flow with confirm, "Wait", reserves strip, stamps), Message (5 lines once per day, replies at dusk S8.2, Too Soon trigger when Humanity < 10, +5 at ≥ 10). Night-6 question screen (§11.1, §17.5) with greyed reasons (S7.2) — UI only; stage 11 wires its outcomes.
- Interaction counts and the credits data model (§14) from the log.

**05 `climb`: the vertical layer and climbing.**
- Player height: `y`, on-top state, wall-top strips 0.6 m (walk only where tops connect), falls (< 10 m land, > 10 m `OUT OF BOUNDS` flash + respawn in your room + log "fell"), sitting (Use on a top: sit; facing west), saved in the run save.
- General climb sites from `climbRoute.ts`: Kit's chalk route with the 5-step ladder (§9.3: 11 → 13 marks, spikes + gloves from Mara with 2 cloth, air wall passable only 03:00–05:00, chalk wiped), white-model walls climbable at any spot (ring 54+), root walls, the shaft's 32 rungs with 2 lamp ledges (used by stage 06), a moving wall ride during builds.
- Wall raise by 2 m per instance (render), spikes and the air wall look.
- Floating dev notes (S11) visible only from tops (mono sprites).
- Sunset detector (dusk, still 30 real s, facing west, same spot as yesterday; counter; bench after day 3; no walking that day) → feeds the patch table (P19) and the Sunset ending trigger.
- Stacking (§9.2): carry logs/crates/mementos, place on a cell, 0.5 m each, climbable stack; the 50th crashes (crash ending trigger) unless P12 is in force.
- Log events for P1, P2, P15, P20 and the patch handlers for the ladder.

**06 `husks`: ten named Husks and calling names.**
- Explicit owners NPC_01–NPC_10 (§7.6, §8.5), `HUSK_COUNT` 10 + runtime additions (NPC_11+ for people cut this run), saved id→owner map; plates `NPC_xx` (§17.8 look), old lines (S10) as proximity lines with cooldown; the build's AI unchanged.
- Names learned: two sources per name (§8.5) wired as `learned.<owner>` (sources that live in later stages expose hooks: vault note, `_cut/` crouch, terminal, Disconnected); the names book (persistent) updated.
- Call (§17.8): hold Q / touch mouth → ring of learned names → right: 'called' mode, follows (exempt from `offLimits`), first time +2 Humanity; wrong: +15% speed tonight. Follow into the base; hand-off point for the lift (stage 07).
- Per-Husk catch tally carried across rollback; third catch by the same Husk → Stand-In; NPC_10 touch while not sprinting → Stand-In. Caught lines S6.3. P6 (hit or burn) handler: +10% speed stacking to +30%.
- Husks enter the base only when called, or through a 03:00 north-wall hole (stage 08 provides the hole; this stage provides the "smash fences, ignore people, leave at 05:00" mode).

### Wave 3 (four lanes)

**07 `lift`: the lift, the axes and `_cut/`.**
- Bram's axe (§8.2): pickup at the woodpile, held slot + HUD line, pink/black checker material, invisible to people (no witnesses, no trust charge, not in `hands`), fells trees (2 logs), breaks fences/gates/wrecks/chain; NPC_05 reaction. Cass's fire axe in the kitchen glass case; `glass` breakable.
- The lift (§8): the cage prop made enterable, chain (5 strikes) → thick chain → button removed (re-removed every build) per §8.3, ↓/↑ uses, rides as fade + place + 8 s scene with the shaft visible, automatic spawn trips (§8.1: Tove day 2, supplies every 7 days, unnamed after a cut, restored Husks), return to top after 60 s, riding along. Witness reactions (Rook S9 `rook.chain`). Patches P13–P16.
- `_cut/` (§8.4): entry from the lift bottom; the sign; ten beds at cells 3, 6, 9, 12, 15, 17, 21, 24, 27, 31 (+18, 29, 30 for new cuts) with plates, sleeping Husks by day and STIR, empty by night, NPC_10's bed with the shirt (Stand-In trigger), sleep talk; crouch-call rescue; branch exit to the sealed zone's door; shaft climb via stage 05's rungs.
- Rescue completion (§7.5, §8.6): a following Husk in the lift → it rises by itself → restored person (texture/colour back), roster slot or reserve; P17 notes.
- The terminal (§10.3, §17.6, S13) and the console (§10.4, §17.7) screens and logic; script pages 1–7 (§10.5, S14), save padding 6 → 7; Write Yourself's door flag; Swap's trigger.

**08 `world`: the 03:00 rule, holes, vaults, the sealed zone, the door tool.**
- The 03:00 rule (§7.1): the "patched tonight" set loses collision/effect for night t 113–150 (walls, chain, air wall, button, lid); hotfix at 05:00.
- Holes: the outer stretch you climbed (to the grey zone), the pink stretch when you climbed nothing (S17 `patch.pink`, S11 `note.pink`, flicker), the base north wall (Husks in, fences/gates smashed, sheep escape, Rook's line next morning).
- Vaults nights 2/4/6 (vault 1: pages 3–4 + Juno's note; vault 2: the door tool); inside at 03:00 = caught.
- Shortcut sealing (P3) via `RunWalls`, keeping `allReachable`.
- The sealed zone's `// TODO` exit cell (sign, Write door, White door-tool target), the Arlo wall note, the no-collision root wall, burnable root walls; the day-7 door opening; the white-model ring look (54+) and textures-after-climb (P2).
- The door tool (§10.2): pink door on any wall until the next build (P8); outer wall → grey zone; `// TODO` cell → White.

**09 `grey`: the grey zone and the six small worlds.**
- `isGray` region, its box source, light override, no sky (flat grey, fog), endless grid floor following the eye, no shadow/hands (third person: outline only; first person: hide hands), the maze's clock keeps running.
- Five frozen dioramas (§10.1: Jump Bun, Night Rally, Pocket Pal, Last Signal, untitled_project_5) with a waiting protagonist each, Sit → Keep Them Company; the sixth (MAZE!!, 3 × 3 pixel maze) after visiting all five without sitting → The First Game. Visit tracking. Off the Map trigger (back at the closed wall / within 30 m at close).
- Draw budget: each diorama a handful of draws; whole zone measured on the bench Low preset.

**10 `tools`: the delete tool, detectors, meta.**
- The delete tool (§10.6): LICO (MICO on the board), 20 shots carried while walking (a held mode, not 'armed'), label, a hit = permanent deletion of a name everywhere (talk, tags, journal, scene speaker names, dialogue plate, roster, names book this run, script pages) (P18); wrong code → dev line, locked till tomorrow; Nobody Left counter (10).
- Detectors (game side): tab-close during a build (crash-guard pattern) → Disconnected on next load (broken-maze state for 2 real minutes: floating walls passable, Husks stuck, then rollback); 2-minute idle at start (No Response, with idle2/idle3); last-played date jump ≥ 7 days → A Week Late egg.
- Meta reactions (S16): pause count, graphics preset up/down, view switch, journal opens, quit and return, map opens, touch, fullscreen toggles → log events.

### Wave 4 (three lanes)

**11 `endings-a`: Up, Down, Out (11 scenes).**
nowall (day-6 flat world, walk anywhere, dusk restore → rollback), sunset (sun stops, camera icon), crash (freeze, repeating audio buffer, black text → day1), write (page 7 print, lift waits, TODO door, grass beyond, look back at breakfast), swap (first-person monitor view, the dev's voice from inside), double (board slip, your bed wakes, you in `_cut/` grey with plate), bin (progress bar on the tunnel ceiling, beds dissolve), out (glass-ball view, breakfast, no shadow/hands), stay (freeze, pull back), first (3 steps, tiny credits with MIDI-like synth tune), white (white void, no body). Each: lines S5, card, repeat lines S6.2, next-run opener S6.1, keepsake award. Both views.

**12 `endings-b`: Stay and Dev (9 scenes) and nights 6–7.**
ship (title-screen tableau with promo poses, `EMPTIED` notes, `_cut/` emptying bar in the sky), all (night-7 talk S7.4 on the board, dawn notes, the huge door, everyone walks out incl. restored Husks and your Husk turning back, the empty lift rising, the high shot), coop (editor night §17.12 in your room, ugly exit, two chairs, credits line, First Game extra), strike (fire gathering, build fails mid-way, red error), clear (silent base, empty roster), idle (flicker, 12:00), axed (freeze mid-motion with the tea, folder), scare (black rows, uninstall window), dc (broken-maze load). Night 6 question outcomes (§11.1, S7.3) and night 7 variants (§11.2, S7.5). Release default at night 7 when nothing else fired; clean/not-clean/knows variants.

**13 `book`: the endings book, the room, credits, title.**
The book (§17.11): map page (the link web SVG, ??? nodes, dashed hints), ending pages (times seen, first test #, keepsake, teaches line), names book, abandoned games, secret page. The ending card restyle (§17.10) with group colours and the keepsake silhouette, `Endings found n / 20`. Keepsakes on the room's shelves (20 spots) + close-up (§17.13) with S12 hints; furnishing (+1 Humanity daily, P-free). Special credits (§14, S15) after Reinstall endings. Title variants (§17.14) and `Test #N`.

### Finish
- **14 `e2e`:** rewrite `scripts/smoke.mjs` steps for the beta (boot, new game opening, board, lunch/dusk captions, a build with a patch slip, climb step 1, axe + chain + ride down, `_cut/` walk, call a name, the grey zone, an ending card per group, the book's map page, `--built`); e2e tests (`tests/e2e/`) driving pure flows to each of the 20 endings' triggers.
- **15 `review`:** whole-branch review (correctness, story/script fidelity, UI/UX, third person, performance), findings fixed one by one.
- **16 `pictures`:** UI gallery shots of every new screen and world shots of every new place, both views, desktop and phone; timed bench on Low.
- **Report** to the owner (Cantonese artifact with pictures).
