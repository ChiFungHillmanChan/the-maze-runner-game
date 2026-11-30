# The Maze of Forgotten Names, stage 7: the stolen-gun line Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The box's password becomes a story of its own.
- **The keypad.** Once the box is set at the trial, you can key a password into it at any time but night, until the exit night. Five letters, typed or tapped.
- **The known password is wrong.** Keying the one the base knows (your initial, then `MICO`) plays a short scene: you say "Wait, why is the password wrong? It shouldn't be.", the bell rings, Ivo and Mara catch you, and that is ending 9.
- **Who has the false name?** Once ending 9 is in the book, a request card opens, with three clues to Mara's real name, Lena:
  - her Husk murmurs it at night;
  - an old rescue jacket on her step has it in the collar;
  - she pauses when you call her by it.

  Two of the three are enough. The card then completes, and it tells you the password.
- **The right password opens the box early.** It works on a first play too. You take the gun, and Ivo blocks you.
- **Endings 5 and 6.**
  - Put the gun down, or empty it without a hit, and you are caught: ending 9.
  - Shoot Ivo and, with the way out known, run for the exit. Down your own Husk there and walk out alone: ending 5.
  - Shoot Ivo with no way out, or reach the door with one bullet left and your own Husk still standing: ending 6. It is never shown. The screen cuts to black, there is one gunshot, and the end screen comes up over a black that never lifts.
- **The content notice.** Before the title, once per browser, a notice declares the violence and suicide content. The title's foot can show it again.

**Architecture:**
- **Pure, in `src/story`:**
  - `keypad.ts`: what a keyed code means (`keyResult`).
  - `gunLine.ts`: where you and Ivo stand, the line's state, and what a shot does to it.
  - `falseName.ts`: the `falsename` mission row, the clues' places, words and count.
  - **The beats:**
    - `beats/gunBox.ts`: the keypad use, ending 9 and the theft;
    - `beats/gunLine.ts`: the block, the flight, the door, and endings 5, 6 and 9;
    - `beats/falseName.ts`: the three clues.
  - `scenes/gun.ts`: the scenes `wrongCode` and `gunTaken`.
- **Pure, in `src/core`:** `notice.ts`, whether this browser has seen the content notice.
- **The run, in `src/game`:**
  - `keypadPrompt.ts`: the keypad as the story opens it (it frees the mouse and lets go of every key, as the name entry does).
  - `lastBullet.ts`: ending 6's black, shot and end screen, in order.
  - `StorySystem` routes the new `keypad` and `lastBullet` cues, and `Game.ts` wires both.
- **The UI:**
  - `ui/boxKeypad.ts`: the keypad panel.
  - `ui/contentNotice.ts`: the notice layer.
  - `ui/overlays.ts`: the `Blackout` gains `cut`, `stay` and `then`.

**Tech Stack:** TypeScript, Vite, vitest and Three.js 0.187, with no new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-30-maze-of-forgotten-names-design.md`, sections:
- 6.3 (Ivo is the first to block you on the stolen-gun line);
- 6.4 (Mara is Lena, and keyed L on purpose);
- 7.1 (people die only at the exit or on the stolen-gun line, and both end the run);
- 8 (the known password, the three clues, two of three, none on a first play, and the right password working on a first play);
- 9.5 (the failure mission "Who has the false name?");
- 10.3 (endings 5, 6 and 9; its "needs first" column is the intended path, which spec 8 says the game does not enforce);
- 10.6 (ending 6 is never shown; shooting a person is never graphic; a notice at the start declares the content).

The self-talk line is the owner's newer wording, "Wait, why is the password wrong? It shouldn't be.", in place of the spec's.

Roadmap: `docs/superpowers/plans/2026-11-30-forgotten-names-roadmap.md`. This stage builds on what came before:
- **Stage 1:** the endings, `hasEnding`, `endingActions` (9 is ordinary; 5 and 6 are final), and `Game.reachEnding`.
- **Stage 2:** the graph, `ending:n` needs, the board's request cards.
- **Stage 4:** `huskOf` (`huskOf('mara')` is 2), `OWN_HUSK` and the Husks' rags (Mara's is rescue orange).
- **Stage 5:** the `keepsake` prop, in four shapes with a warm glow, and `StoryCtx.book`.
- **Stage 6:**
  - `box.ts`: `boxPassword`, `knownPassword`, `boxIsSet`, `boxSite` and `BOX_REACH`;
  - `gun.ts`: `aimRay`, `aimAt`, `ShotTarget` and `GUN_BULLETS`;
  - `exitStand.ts`: `standLayout` and `exitSites`;
  - `beats/exit.ts`: `YOU_FREE`;
  - `StoryRules.armed`, `StoryHud.gun`, the `fire` input, the `cut`, `husks` and `huskDown` cues, `AnchorName 'box'` and the `shot` sound;
  - Game's armed step (look only, Fire, the gun HUD), and `cut` as a short blackout.
- **Stage 9:** `MISSION_IDS` at 46, with `'truck'` and `'drivelesson'` after `'oldcamp'`.

**Branch:** `feat/forgotten-names`, the master plan's one branch. Nothing is pushed until the master plan's end; never push to `main`.

**Hot files this stage touches:**
- `src/story/missions.ts`: Task 1 only, one import and one spread line (the `falsename` row).
- `src/main.ts`: Task 6 only. It builds the notice, shows it before the first title, and gives the title its `notice` action.
- `src/ui/menus.ts`: Task 6 only. `TitleActions` gains `notice()`, and the title's foot gains one button.
- `src/game/Game.ts`: Task 7 only. It adds the keypad prompt, the two story parts, `lastBullet()` and one disposer.
- **Untouched:** `config.ts`, `journal.ts`, `cast.ts` and `styles.css`.

**Execution method (owner, 2026-11-30; see the roadmap):**
- **Where this stage runs:** wave 6 of the master plan, alone. Its lanes branch from `feat/forgotten-names` once stages 6 and 9 have merged.
- **Subagents, as fast as possible, in three waves.** Each lane works in its own worktree, branched from `feat/forgotten-names`, and merges back in the order given.
  1. **Tasks 1 and 6** in parallel. Merge order: 1, 6.
     - Task 1 lays the shared ground, so every later lane compiles on its own: the ids, the beat types, the mission row, the routing, the stub beats and scenes, and `blockSpots`.
     - Task 6, the content notice, touches nothing of Task 1's.
  2. **Tasks 2, 3, 4 and 5** in parallel. Merge order: 2, 3, 4, 5. Their files don't overlap.
  3. **Task 7** last: the wiring into `Game.ts`, and the full gate.
- **Hot files, one owner each at a time:** `missions.ts` is Task 1's; `main.ts` and `menus.ts` are Task 6's; `Game.ts` is Task 7's.
- **Shared files outside the hot list.** Each is edited by one task:
  - **`story/ids.ts`, `story/beat.ts`, `game/storyHost.ts`, `game/story.ts`, `story/beats/index.ts` and `story/scenes/index.ts`:** Task 1.
  - **`ui/overlays.ts` and `ui/styles/13-name-end.css`:** Task 2.
  - **`ui/styles/06-menus.css`:** Task 6.
  - **The stubs Task 1 makes are filled by one task each:** `beats/gunBox.ts` and `scenes/gun.ts` by Task 3, `falseName.ts` and `beats/falseName.ts` by Task 4, and `gunLine.ts` and `beats/gunLine.ts` by Task 5.
- **Between merges,** suites outside a task's own list may fail. Each task runs only its own tests and `npm run typecheck`, and the "watch it fail" step may be skipped for speed.
- **No review while building.** The stage ends with Task 7's `npm test && npm run typecheck && npm run build`.
- **There is no manual browser step.** The browser check moves to the master plan's end-to-end test, which already lists "ending 9 and the clues". It gains the stolen gun (endings 5 and 6) and the notice on a fresh profile.

## Global Constraints

- **Pure layers.** `src/core`, `src/people` and `src/story` stay pure (`tests/purity.test.ts`): no three, no DOM, and randomness only through `rngFor`. This stage uses no randomness.
- **Flags.** A flag is lower-case letters, digits and dots, at most 40 characters. The new flags are `clue.husk`, `clue.jacket`, `clue.call` and `m.falsename`.
- **Saves keep their shape.**
  - The save version stays 4, and no `StorySave` field is added.
  - The line's state lives only in its beat. Every live phase holds the night and refuses sleep, so no save is ever written mid-line.
  - The notice's key, `shiftwall.notice.v1`, is a key of its own. It is not part of a save or an export.
- **Nobody dies in the save.**
  - No file under `src/story` calls `killNpc` (stage 6's scan stays).
  - A person shot on the line gets stage 6's `cut` and is hidden for the rest of the line. Every way on from there ends the run or reloads the dawn before.
- **Ending 6 is never shown** (spec 10.6).
  - It has no scene, no caption, no subtitle, no toast, no HUD line and no use.
  - It is never a choice: it follows from the line, never from a button.
  - The only place that names the subject is the content notice.
- **Shooting a person is never graphic.** It is a cut to black. They are gone when it lifts, and nobody falls.
- **Never burn weak machines.** No new mesh, light or texture.
  - The jacket is stage 5's flat keepsake.
  - Mara's Husk is stage 4's figure, and the door's one Husk is stage 6's stand.
  - The keypad and the notice are DOM.
- **Every new action works by mouse, key or tap:**
  - the keypad is typed, or clicked or tapped letter by letter;
  - keying, reading the jacket, calling Mara, putting the gun down and walking out go through E or the Use button;
  - a shot is stage 6's left button under pointer lock, or the touch Fire button.
- **The player reads English** (spec 12):
  - **No retired words:** none of "runner", "cage", "three rules" or "Shiftwall" (stage 3's scan).
  - **No banned names:** nothing `tests/ip-names.test.ts` bans. "box" is always lower case in the player's text, so "The Box" never appears.
  - **Hollis:** this stage writes no line about him.
- **Hot files:** before editing one, run `git log -3 --oneline -- <file>`. If it has moved since the lane branched, rebase and keep each hunk small.
- **The repo is public.** No secrets, local paths or usernames in commits.
- **The review comes after the whole master plan,** not after each task.

## Review Focus

1. **Ending 9 comes only from the known password, and no clue shows before it.**
   - `keyResult` is `'known'` only for your initial plus `MICO`, in any case.
   - The known code plays `wrongCode`, and its end is ending 9.
   - Without ending 9 in the book, the `falsename` card is closed, and the beat shows no jacket, no call and no Husk words.
   - Test: Task 3 (`keyResult` and the beat), Task 1 (the row's status) and Task 4 (nothing before 9).
2. **Two of the three clues identify Mara, once.**
   - Any two complete `falsename` and give exactly one found toast, naming the password.
   - A first clue gives the first-clue toast, and the third clue needs one of the others first.
   - Test: Task 4 (each pair, and the call's pause).
3. **The gun line ends only in ending 5, 6 or 9, and writes no save.**
   - The ways on are put down (9), empty with no hit (9), Ivo shot with no way out (6), Ivo shot then the door with your own Husk down (5), or one bullet left at the door with your own Husk up (6).
   - Every live phase has `holdNight` and `sleep: false`.
   - Test: Task 5 (the `fireLine` table and the beat end to end).
4. **Ending 6 is never shown.**
   - Black from the first frame, the talk ended and the overlays shut, the soundscape and music stopped.
   - Then only `shot` is heard. The black never lifts under the end screen, and there is no caption, line, toast or use.
   - Test: Task 2 (`Blackout` `cut`/`stay`/`then`, and `lastBullet`'s order), Task 5 (the trapped phase says nothing, and the copy scan) and Task 7 (the run end to end).
5. **The content notice comes first, once per browser, and can be seen again.**
   - With the notice not yet seen, it shows before the title, and Continue marks it seen.
   - Blocked storage shows it on every load, and a harness page skips it.
   - The title's 'Content notice' button shows it again.
   - Test: Task 6.

## Decisions (where the spec leaves a choice; Claude's calls)

**The keypad and ending 9**
1. **The keypad is a use at stage 6's box site,** 'Key a password into the box'. It is offered:
   - once `box.set` is set;
   - by day, dusk or dawn, never at night;
   - until the exit night (`m.final`, or `story.final.live`);
   - never while the `box` mission is open (its own Open use stands there);
   - never in a talk.
2. **The keypad is a panel** of five letter cells and an A–Z grid. It is typed, or clicked or tapped, so it works by keyboard, mouse and touch.
3. **The right password works on a first play,** and endings 5 and 6 don't check the book (spec 8: "the game does not enforce it").
4. **A code that is neither** toasts 'The box stays shut.' and costs nothing. You can try again.
5. **The known password plays `wrongCode`:** your words, the bell, then Ivo and Mara. Its end, skipped or not, is ending 9, which is ordinary: the dawn before reloads, with the box shut.

**The clues**

6. **`falsename` is a request card,** placed after `meetarlo`, so it leads the request cards on the board. It needs `test` and `ending:9`.
7. **Clue 1, the Husk:** at night, with Mara's Husk (`huskOf('mara')`, in her orange rag) within 8 m, it murmurs "Lena". It happens once.
8. **Clue 2, the jacket:** an old rescue jacket, folded on Mara's hut step (`hut2`), with LENA in the collar. It is drawn as stage 5's flat keepsake. Her step stands in for "her house", as the huts can't be entered.
9. **Clue 3, the call:** once you hold a clue, you can call Mara "Lena" by day or dusk. She stands still for 3 s, then asks where you heard it. Needing a clue first keeps it from being a blind guess.
10. **Calling her outranks her talk** (priority 1 to the talk's 0) until you have done it once.
11. **The second clue** completes `falsename` and tells the password outright. The card has no arrow and no place, so it never points at the answer.

**The gun line**

12. **Taking the gun is the `gunTaken` scene:** the box opens, and Ivo comes. You are left armed and still, facing the yard, with Ivo 4 m ahead.
13. **Only Ivo blocks** (spec 6.3). Stage 10 may add more. Ivo is always alive in play: no `killNpc` runs outside a dev key.
14. **Putting the gun down, or emptying it with no hit,** is ending 9: you are caught.
15. **Shooting Ivo is stage 6's `cut`.** He is hidden for the rest of the line, and nothing is written to the people's save.
16. **With the way out known** (`m.exit` and `m.code` done), you run for the door. The gates are held, the night is held, and there is no sleep. The exit panel opens the door (`exitLive`).
17. **At the door your own Husk stands alone** on the landing (stage 6's stand with one Husk). Down it and walk out: ending 5.
18. **Ending 6 is never a choice or a prompt.** It follows when there is no way on:
    - Ivo shot with the way out not known, 3 s after the cut lifts;
    - or at the door, when a miss leaves one bullet and your own Husk still stands.
19. **No save is written on the line.** A catch, a quit or a reload goes back to the dawn before, with the box shut.
20. **Other beats run as usual during the flight.**

**Ending 6's presentation**

21. **The sequence:**
    - a cut to black on the first frame, with no fade;
    - the talk ended and the overlays shut;
    - the soundscape and music stopped;
    - 1.5 s of silence, then the shot;
    - 2.5 s more, then the end screen over a black that never lifts.

    There is no caption. The end screen (z 50) sits over the fade (z 20), so its buttons work.
22. **A blackout already running** (a catch) wins over the last bullet.

**The content notice**

23. **Shown before the title,** once per browser, and marked seen on Continue. With storage blocked it shows on every load.
24. **The copy:** violence including people being shot; suicide, never shown on screen; and a line on talking to someone you trust, or a local helpline.
25. **The title's foot gains 'Content notice'** to see it again. Harness pages (`?bench`, `?shots`) skip it.

## Tasks

### Task 1: The foundation: ids, types, the false-name row, the routing and the stubs

**Files:**
- **Create:**
  - `src/story/falseName.ts`, holding `FALSE_NAME_DEF`, `CLUE_FLAGS` and `cluesFound` (Task 4 adds the rest);
  - `src/story/gunLine.ts`, holding `BLOCKER`, `BLOCK_GAP`, `TRAPPED_SECONDS` and `blockSpots` (Task 5 adds the rest);
  - `src/story/beats/gunBox.ts`, `src/story/beats/gunLine.ts` and `src/story/beats/falseName.ts`: stubs `gunBoxBeat()`, `gunLineBeat()` and `falseNameBeat()`, each `{ id, step() {} }` with ids `'gun.box'`, `'gun.line'` and `'false.name'`;
  - `src/story/scenes/gun.ts`: stub scenes `wrongCode` and `gunTaken` (length 1, cast `[]`, one camera key on `player()`, lines `[]`), exported as `GUN_SCENES`.
- **Modify:**
  - `src/story/ids.ts`;
  - `src/story/beat.ts`;
  - `src/story/missions.ts` (hot);
  - `src/game/storyHost.ts` and `src/game/story.ts`;
  - `src/story/beats/index.ts` and `src/story/scenes/index.ts`, to register the stubs.
- **Test:**
  - create `tests/story/gunLine.test.ts`;
  - modify `tests/story/ids.test.ts`, `tests/story/missions.test.ts`, `tests/story/missionBoard.test.ts`, `tests/story/scene.test.ts` and `tests/game/story.test.ts`;
  - modify any test that counts `MISSION_IDS` or pins a position after `'meetarlo'` (`grep -rln "MISSION_IDS\|indexOf(" tests`).

**Interfaces:**
- **`ids.ts`:**
  - **`MISSION_IDS`:** `'falsename'` goes in right after `'meetarlo'`, and the count is 47.
  - **`SCENE_IDS`:** a new line, `// The stolen gun`, with `'wrongCode', 'gunTaken'`, comes after the box's line.
  - **`F`:** gains `clueHusk: 'clue.husk'`, `clueJacket: 'clue.jacket'` and `clueCall: 'clue.call'`.
- **`beat.ts`:**
  ```ts
  export type StoryUseKind = /* today's, stage 6's */ | 'keyBox' | 'putDown' | 'leaveAlone' | 'readJacket' | 'callLena';
  // StoryInput gains:
  /** The box's keypad closed: the five letters keyed, or null when the player stepped away. */
  | { kind: 'keyed'; code: string | null }
  // StoryCue gains:
  | { kind: 'keypad' }      // open the box's keypad (StorySystem's own, as the name entry is)
  | { kind: 'lastBullet' }  // ending 6, never shown (Game.lastBullet)
  ```
- **`falseName.ts`:**
  ```ts
  export const FALSE_NAME_DEF: MissionDef = {
    id: 'falsename', kind: 'request', chapter: 2, beat: 5, title: 'Who has the false name?',
    objective: "Someone keyed a letter that isn't theirs. Look round the wayfinders' huts, and listen to the Husks by night.",
    stars: 4, where: { kind: 'anywhere', label: 'The huts, and the maze by night' }, when: null,
    outcomes: [], needs: ['test', 'ending:9'], opens: 'now', reward: "The box's real password",
  };
  export const CLUE_FLAGS = [F.clueHusk, F.clueJacket, F.clueCall] as const;
  /** How many of the three clues are found. */
  export function cluesFound(flags: Flags): number;
  ```
  It imports the `MissionDef` type only, so `missions.ts` can import it with no cycle, as `memories.ts` is imported.
- **`missions.ts`** (hot): `import { FALSE_NAME_DEF } from './falseName';`, and `FALSE_NAME_DEF,` goes in the list right after the `meetarlo` row.
- **`gunLine.ts`:**
  ```ts
  /** Who blocks you on the line (spec 6.3). */
  export const BLOCKER: NpcId = 'ivo';
  /** Metres from you to Ivo at the block. */
  export const BLOCK_GAP = 4;
  /** Seconds with no way on before the last bullet. */
  export const TRAPPED_SECONDS = 3;
  /**
   * Where you stand with the gun: boxSite().spot turned round to face the yard. And where Ivo stands in your way:
   * BLOCK_GAP m ahead of you, facing you.
   */
  export function blockSpots(): { you: Spot; blocker: Spot };
  ```
- **`storyHost.ts`:**
  ```ts
  /** The box's keypad as the story opens it (game/keypadPrompt, through Game): it frees the mouse and lets go of every key first. */
  export interface KeypadOpener {
    readonly isOpen: boolean;
    /** Shows the keypad empty; `onDone` gets the five letters keyed, or null when the player stepped away. */
    open(onDone: (code: string | null) => void): void;
  }
  // StoryParts gains:
  keypad?: KeypadOpener;
  /** Ending 6, never shown: black, one shot, the end screen (Game.lastBullet). */
  lastBullet?(): void;
  ```
  - **`runCue`:** `case 'keypad': return;` (StorySystem's own), and `case 'lastBullet': p.lastBullet?.(); return;`.
- **`game/story.ts` (`StorySystem`):**
  - **`carryOut`:** a `keypad` cue calls `openKeypad()` and goes no further.
  - **`openKeypad()`:**
    - with no `keypad` part, or one already open, it queues `{ kind: 'keyed', code: null }`;
    - otherwise `keypad.open((code) => this.queue({ kind: 'keyed', code }))`.
  - **`holding()`:** `names.isOpen || (keypad?.isOpen ?? false)`, so time stands still and scenes wait while the keypad is up.
- **`beats/index.ts`:** `makeBeats()` starts `gunLineBeat(), gunBoxBeat(), falseNameBeat(), …`, before the opening beats.
  - The line's staging (Ivo held, then hidden) and its HUD then win over every other beat's.
  - The stubs do nothing, so nothing changes until Tasks 3–5.
- **`scenes/index.ts`:** `GUN_SCENES` joins the scene table.

- [ ] **Step 1: Write the tests:**
  - **The ids:**
    - `MISSION_IDS.length` is 47, and `MISSION_IDS.indexOf('falsename')` is `MISSION_IDS.indexOf('meetarlo') + 1`;
    - `SCENE_IDS` includes `'wrongCode'` and `'gunTaken'`;
    - `isFlagName` holds for `F.clueHusk`, `F.clueJacket`, `F.clueCall` and `'m.falsename'`.
  - **The row:**
    - `GRAPH.def('falsename')` equals `FALSE_NAME_DEF`, with kind `'request'` and stars 4;
    - with flags `{ 'm.test': 6 }` on day 20, `missionStatus('falsename', flags, 20, {})` is not `'open'`, and with the book `{ 9: { firstDay: 8, times: 1 } }` it is `'open'` (Review Focus 1);
    - with flags `{}` and that book it is not `'open'`;
    - `cluesFound({})` is 0, and `cluesFound({ 'clue.husk': 9, 'clue.call': 10 })` is 2;
    - the graph's existing reachability test (spec 17) still passes with the new row.
  - **The board:** with `{ 'm.test': 6 }`, the book holding 9, and no other request open on day 20, `missionBoard`'s `more[0].id` is `'falsename'`.
  - **`blockSpots`:**
    - `you` is at `boxSite().spot`'s x and z (±1e-9), facing the other way: (sin yaw, −cos yaw) is −1 times the spot's;
    - `blocker` is 4 m from `you` (±1e-9), straight ahead of it, and faces `you`;
    - with stage 6's box site, `you` is (17.6, −8.65) and `blocker` is (17.6, −4.65), both ±1e-6;
    - `blocker` is in the yard (`isYard(worldToCell(x, z))`) and at least 0.5 m clear of every `BASE_SOLIDS` box.
  - **`StorySystem`** (the test's rig):
    - a beat pushing `{ kind: 'keypad' }` opens the rig's keypad once;
    - its answer `'SLICO'` reaches the next step's inputs as `{ kind: 'keyed', code: 'SLICO' }`, and `null` as `{ kind: 'keyed', code: null }`;
    - `holding()` is true while it is open, and false after;
    - a host with no `keypad` answers `{ kind: 'keyed', code: null }` on the next step, and doesn't throw;
    - `{ kind: 'lastBullet' }` calls the rig's `lastBullet` once, and a host lacking it doesn't throw.
  - **The stub scenes:** the existing "every `SceneId` has a scene" test passes.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/story/ids.test.ts tests/story/missions.test.ts tests/story/missionBoard.test.ts tests/story/scene.test.ts tests/story/gunLine.test.ts tests/game/story.test.ts tests/purity.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): the stolen-gun line's ids, cues and routing, and the false-name card".

### Task 2: The keypad panel, its prompt, and the last bullet's black

**Files:**
- **Create:**
  - `src/ui/boxKeypad.ts`;
  - `src/game/keypadPrompt.ts`;
  - `src/game/lastBullet.ts`.
- **Modify:**
  - `src/ui/overlays.ts` (the `Blackout`);
  - `src/ui/styles/13-name-end.css` (the keypad's rules, beside the name entry's).
- **Test:**
  - create `tests/ui/boxKeypad.test.ts`, `tests/game/keypadPrompt.test.ts` and `tests/game/lastBullet.test.ts`;
  - modify `tests/ui/overlays.test.ts`.

**Interfaces:**
```ts
// src/ui/boxKeypad.ts
export const KEYPAD_LENGTH = 5;
export const KEYPAD_TITLE = 'The box';   // lower-case b: the IP scan's phrase is `The Box`
export const KEYPAD_HINT = 'Five letters. Type them, or tap them.';
export const KEY_IT = 'Key it';
export const STEP_AWAY = 'Step away';
export const BACK = 'Back';
/**
 * One key on the open keypad, pure. A letter A–Z (either case) adds itself, upper case, while fewer than five are in.
 * Backspace drops the last. Enter submits a full code and does nothing on fewer. Escape cancels. Anything else
 * changes nothing. The panel consumes every key while open.
 */
export function keypadKey(key: string, code: string): { code: string; submit: string | null; cancel: boolean };
/**
 * The box's keypad: a menu layer (z 50) with five cells, an A–Z grid of buttons, Back, 'Key it' (enabled at five
 * letters) and 'Step away'. It owns the keyboard in the capture phase while open, as NameEntry does (its guardKeys).
 */
export class BoxKeypad {
  constructor(uiRoot: HTMLElement);
  get isOpen(): boolean;
  /** Shows the pad empty; `onDone` gets the five letters (Key it, Enter) or null (Step away, Escape), once, as it closes. */
  open(onDone: (code: string | null) => void): void;
  dispose(): void;
}

// src/game/keypadPrompt.ts
export interface KeypadPad { readonly isOpen: boolean; open(onDone: (code: string | null) => void): void; dispose(): void }
export interface KeypadHost {
  /** Let go of every key and touch, and free the pointer (as Game.namePrompt does as the name entry opens). */
  release(): void;
  /** Let go of every key and touch again, and take the pointer back (as it does as the entry closes). */
  relock(): void;
}
/** The keypad as the story opens it (storyHost KeypadOpener): the pad built on first use, the input freed around it. */
export class KeypadPrompt implements KeypadOpener {
  constructor(make: () => KeypadPad, host: KeypadHost);
  get isOpen(): boolean;                                    // false before the pad is built
  open(onDone: (code: string | null) => void): void;        // host.release(), pad.open; on close host.relock(), then onDone
  dispose(): void;                                          // the pad's, once built
}

// src/ui/overlays.ts
export interface BlackoutOpts {
  /** Black from the first frame: a cut, not a fade. */
  cut?: boolean;
  /** The black never lifts: the blackout stays active until its layer is disposed (the end screen sits over it). */
  stay?: boolean;
  /** A second piece of work, `after` seconds after the first; the hold and the fade back, when there is one, follow it. */
  then?: { after: number; work: () => void };
}
// Blackout.start(fadeOut, work, caption = null, opts: BlackoutOpts = {}): boolean — unchanged with no opts.

// src/game/lastBullet.ts
/** Seconds of black and silence before the shot, and from the shot to the end screen. */
export const SHOT_AFTER = 1.5;
export const END_AFTER = 2.5;
export interface LastBulletParts {
  blackout: Pick<Blackout, 'active' | 'start'>;
  endTalk(): void;
  closeOverlays(): void;
  /** The soundscape and the music stop. */
  silence(): void;
  /** The one gunshot (audio.story('shot')). */
  shot(): void;
  /** Ending 6 is recorded and the end screen comes up (flow { kind: 'story', n: 6 }). */
  end(): void;
}
/**
 * Ending 6, never shown (spec 10.6). False, and nothing done, when a blackout is already running. Otherwise: endTalk,
 * closeOverlays, silence, then blackout.start(SHOT_AFTER, shot, null, { cut: true, stay: true, then: { after: END_AFTER, work: end } }).
 */
export function lastBullet(p: LastBulletParts): boolean;
```
- **The keypad's DOM:** classes `box-keypad` (the layer), `box-keypad-box`, `box-keypad-title`, `box-keypad-hint`, `box-keypad-cells` (five `box-keypad-cell`), `box-keypad-letters` (26 `box-keypad-letter` buttons, A to Z, in a 7-column grid), and `box-keypad-foot` (Back, 'Key it' with `menu-primary`, 'Step away').
- **The CSS** mirrors `.name-entry`: it scrolls on a short screen, the box is `min(440px, 100%)` wide, the cells use `--font-serif`, and it uses existing tokens only.

- [ ] **Step 1: Write the tests:**
  - **`keypadKey`:**
    - `('a', '')` gives `{ code: 'A', submit: null, cancel: false }`;
    - `('Q', 'ABCD')` gives code `'ABCDQ'`, and `('x', 'ABCDE')` leaves `'ABCDE'`;
    - `('Backspace', 'AB')` gives `'A'`, and `('Backspace', '')` gives `''`;
    - `('Enter', 'SLICO')` gives `submit: 'SLICO'`, and `('Enter', 'SLI')` gives `submit: null` with code `'SLI'`;
    - `('Escape', 'AB')` gives `cancel: true`;
    - `'1'`, `'ArrowUp'`, `'é'` and `' '` change nothing.
  - **`BoxKeypad`,** on the same fake DOM as `tests/ui/nameEntry.test.ts`:
    - `open` shows the layer with five empty cells and 26 letter buttons;
    - clicking S, L, I, C and O fills the cells 'S', 'L', 'I', 'C' and 'O';
    - 'Key it' is disabled at four letters and enabled at five;
    - clicking it closes the pad and calls `onDone('SLICO')` once;
    - 'Step away' closes it with `onDone(null)`;
    - Back drops the last letter;
    - while open, a keydown `w` is consumed (its propagation stopped), and once closed it is not.
  - **`KeypadPrompt`** (a fake pad and host logging calls):
    - `isOpen` is false before any open, and `dispose()` then does nothing;
    - two opens build the pad once;
    - the log runs `release`, `pad.open`, then on the pad's close `relock`, then `onDone('SLICO')`;
    - `dispose()` after a build disposes the pad.
  - **`Blackout`'s options** (the file's fake veil):
    - **The cut and the stay:** `start(1.5, w1, null, { cut: true, stay: true, then: { after: 2.5, work: w2 } })`:
      - the veil is 1 at once;
      - after `step(1.4)` w1 hasn't run and the veil is 1;
      - after `step(0.2)` w1 has run once;
      - after `step(2.3)` w2 hasn't run, and after `step(0.2)` it has run once;
      - after `step(100)` the veil is 1, `active` is true, and a second `start` returns false.
    - **`then` without `stay`:** w2 runs at `fadeOut + after`, the veil holds 0.6 s after it, then fades back over 1.2 s, and `active` goes false.
    - **No options:** the existing tests pass unchanged.
  - **`lastBullet`** (fake parts logging calls):
    - it returns true, and the log is exactly `['endTalk', 'closeOverlays', 'silence', 'start']`;
    - `start` was given `1.5`, a function, `null` and `{ cut: true, stay: true, then: { after: 2.5, work: <fn> } }`;
    - running the first work logs `'shot'`, and the second logs `'end'`;
    - with `blackout.active` true it returns false, and the log is empty (Decision 22).
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/ui/boxKeypad.test.ts tests/game/keypadPrompt.test.ts tests/game/lastBullet.test.ts tests/ui/overlays.test.ts tests/ui/styleSplit.test.ts tests/ui/stylesheet.test.ts tests/ip-names.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(ui): the box's keypad, typed or tapped, and a blackout that cuts and stays for the last bullet".

### Task 3: The keypad at the box: ending 9, and the gun taken

**Files:**
- **Create:** `src/story/keypad.ts`.
- **Fill:** `src/story/beats/gunBox.ts` and `src/story/scenes/gun.ts`.
- **Test:** create `tests/story/keypad.test.ts` and `tests/story/gunBox.test.ts`, and modify `tests/story/scene.test.ts` if it lists scene files.

**Interfaces:**
```ts
// src/story/keypad.ts
export const KEY_PROMPT = 'Key a password into the box';
export const KEY_VERB = 'Key';
export const SHUT_TOAST = 'The box stays shut.';
/** What you say to yourself when the known password fails (owner's wording). */
export const SELF_TALK = "Wait, why is the password wrong? It shouldn't be.";
export type KeyResult = 'right' | 'known' | 'wrong';
/** A keyed code, trimmed and upper-cased: boxPassword(name) is right, knownPassword(name) is known, anything else wrong. */
export function keyResult(code: string, name: string | null): KeyResult;
/** The keypad's use is offered (Decision 1): box set, not the exit night, not night, the box mission not open, no talk. */
export function keypadOffered(c: StoryCtx): boolean;
// src/story/beats/gunBox.ts
export function gunBoxBeat(): Beat; // 'gun.box'
```
- **`gun.box`:**
  - **Its state:** `asked` (the keypad is up) and `taken` (the gun is out this session). Both are false at first. `taken` never goes back: a reload builds new beats.
  - **`uses`:** when `keypadOffered(c)`, not asked and not taken:

    `{ use: 'keyBox', x: at.x, z: at.z, reach: BOX_REACH, priority: 2, prompt: KEY_PROMPT, verb: KEY_VERB }`, where `at = boxSite().at`.
  - **On `keyBox`:** asked becomes true, and it cues `{ kind: 'keypad' }`.
  - **On `keyed`:** asked becomes false.
    - **`null`:** nothing more.
    - **`'known'`:** it cues `{ kind: 'scene', id: 'wrongCode', site: { box: boxSite().spot } }`.
    - **`'right'`:** taken becomes true, and it cues `{ kind: 'scene', id: 'gunTaken', site: { box: boxSite().spot } }`.
    - **`'wrong'`:** it cues `{ kind: 'toast', text: SHUT_TOAST }`.
  - **On `sceneDone` `wrongCode`,** skipped or not: it cues `{ kind: 'ending', n: 9 }`.
  - **No book check anywhere** (Decision 3), and no props: stage 6's box beat draws the box.
- **The scenes,** anchored on `'box'` (`boxSite().spot`, which faces the box). Forward is toward the box, and back is the yard.
  - **`wrongCode`,** 10 s, letterbox, cast Ivo and Mara:
    - **The cast:**
      - ivo at `{ ref: 'box', fwd: -8, right: 2 }`, mara at `{ ref: 'box', fwd: -8, right: -2 }`;
      - marks at t 3.2: ivo walks to `{ ref: 'box', fwd: -2.2, right: 0.9 }`, and mara to `{ ref: 'box', fwd: -2.4, right: -1.1 }`, both facing `{ ref: 'box' }`.
    - **The camera:**
      - t 0: eye `{ ref: 'box', fwd: -0.6, right: 0.5, up: 1.7 }`, look `{ ref: 'box', fwd: 1.4, up: 0.9 }`;
      - a `cut` key at t 4: eye `{ ref: 'box', fwd: 0.9, right: 0.6, up: 1.5 }`, look `atFace({ ref: 'box', fwd: -2.2, right: 0.9 })`.
    - **The cues:** t 2.8, the sound `'bell'` at `{ ref: 'box', fwd: 1.4 }`.
    - **The lines:**
      1. t 0.6, you: `SELF_TALK`;
      2. t 4.4, ivo: 'Away from the box. Now.';
      3. t 6.8, mara: "You tried to open it alone. That's the one thing we don't do."
    - **No `endAt`:** the ending's fade follows.
  - **`gunTaken`,** 7 s, letterbox, cast Ivo:
    - **The cast:**
      - ivo at `{ ref: 'box', fwd: -9, right: 1 }`;
      - a mark at t 1.5: he walks to `{ ref: 'box', fwd: -BLOCK_GAP }` and stands `'idle'`, facing `{ ref: 'box' }`.
    - **The cues:** t 0.4, the prop `box` `'open'`, and the sound `'chains'` at `{ ref: 'box', fwd: 1.4 }`.
    - **The camera:**
      - t 0: over your shoulder on the open box (eye `{ ref: 'box', fwd: -0.6, right: 0.5, up: 1.7 }`, look `{ ref: 'box', fwd: 1.4, up: 0.9 }`);
      - a `cut` key at t 2: from the box toward Ivo (eye `{ ref: 'box', fwd: 0.6, right: -0.4, up: 1.6 }`, look `atFace({ ref: 'box', fwd: -BLOCK_GAP })`).
    - **The lines:**
      1. t 2.4, ivo: 'What are you doing with that?';
      2. t 4.6, ivo: "Put it down. You're not leaving with it."
    - **`endAt`:** `{ ref: 'box', turn: Math.PI }`, which is `blockSpots().you`.

- [ ] **Step 1: Write the tests:**
  - **`keyResult`:**
    - with `'Sam'`: `'SLICO'` and `' slico '` are `'right'`, `'SMICO'` and `'smico'` are `'known'`, and `'ABCDE'`, `'SLIC'` and `''` are `'wrong'`;
    - with `null`: `'ALICO'` is right and `'AMICO'` is known;
    - for the names `'Sam'`, `'wren'`, `'  9lives'` and `null`, `keyResult(knownPassword(n), n)` is `'known'` and `keyResult(boxPassword(n), n)` is `'right'` (Review Focus 1).
  - **The use** (an `oldcamp.test.ts`-style rig, with the player at `boxSite().spot`, name `'Sam'`):
    - with `{ 'box.set': 6 }` on day 8, by day: exactly `[{ use: 'keyBox', x: at.x, z: at.z, reach: 1.6, priority: 2, prompt: 'Key a password into the box', verb: 'Key' }]`, and the book is `{}` (a first play);
    - with no `box.set`: none;
    - at night: none;
    - with `m.final` set, or `story.final.live` true: none;
    - with `m.exit` done on day 30, on day 31 (the `box` mission open): none;
    - with `talking: 'mara'`: none.
  - **The keypad:**
    - the use cues exactly `[{ kind: 'keypad' }]`, and no use is offered until `keyed` comes;
    - `keyed` null cues nothing, and the use is back.
  - **Ending 9:**
    - `keyed` `'smico'` cues exactly `[{ kind: 'scene', id: 'wrongCode', site: { box: boxSite().spot } }]`;
    - `sceneDone` `wrongCode` (skipped `true`) cues exactly `[{ kind: 'ending', n: 9 }]`.
  - **The theft:**
    - `keyed` `'SLICO'` cues exactly the `gunTaken` scene with the same site, and no ending;
    - after it, the use is never offered again by this beat.
  - **A wrong code:** `'ABCDE'` cues exactly `[{ kind: 'toast', text: 'The box stays shut.' }]`, and the use is back.
  - **The scenes:**
    - `wrongCode`'s first line is `{ who: 'you', text: "Wait, why is the password wrong? It shouldn't be." }`;
    - it has one `sound` cue, `'bell'`;
    - every speaker is `'you'` or in the scene's cast;
    - `gunTaken` has the prop cue `box` `'open'` and the sound `'chains'`;
    - **Resolved against `{ box: boxSite().spot }`** (`resolveAt`):
      - Ivo's last mark is `blockSpots().blocker` (±0.01 m);
      - `gunTaken`'s `endAt` is `blockSpots().you` (±0.01 m), facing the same way (±1e-6);
      - every cast `at` and mark `to` in both scenes is outside every `BASE_SOLIDS` box.
    - no line in either matches `/\b[Tt]he Box\b/`;
    - `tests/ip-names.test.ts` passes.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/story/keypad.test.ts tests/story/gunBox.test.ts tests/story/scene.test.ts tests/ip-names.test.ts tests/purity.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): the box's keypad: the known password is ending 9, and the right one hands you the gun".

### Task 4: Who has the false name? The three clues

**Files:**
- **Fill:** `src/story/falseName.ts` (Task 1 left the row, `CLUE_FLAGS` and `cluesFound`) and `src/story/beats/falseName.ts`.
- **Test:** create `tests/story/falseName.test.ts`.

**Interfaces:**
```ts
// src/story/falseName.ts (added)
/** Metres within which Mara's Husk is heard at night. */
export const HUSK_HEAR = 8;
/** Seconds Mara stands still after she is called by her real name. */
export const CALL_PAUSE = 3;
export const JACKET_REACH = 1.6;
/** The old rescue jacket, folded on Mara's step: toWorld(hut2, 1.6, hut2.d / 2 + 0.35). */
export const JACKET_AT: Pt;
export const HUSK_WORDS = 'A Husk in an orange rag, close by, says one word over and over: "Lena."';
export const JACKET_TEXT = "An old rescue jacket, folded on Mara's step. Inside the collar, in faded marker: LENA.";
export const CALL_TEXT = 'You call out: "Lena?"';
export const PAUSE_LINE = '…Where did you hear that name?';
export const FIRST_CLUE = 'One clue to the false name. One more, and you will be sure.';
export const JACKET_USE = { prompt: 'Look at the old jacket', verb: 'Look' } as const;
export const CALL_USE = { prompt: 'Call her "Lena"', verb: 'Call' } as const;
/** The second clue's toast: `Mara's real name is Lena. She keyed L, not M: the box opens to ${boxPassword(name)}.` */
export function foundToast(name: string | null): string;
// src/story/beats/falseName.ts
export function falseNameBeat(): Beat; // 'false.name'
```
- **`JACKET_AT`:** `hut2` is `BASE_PROPS.find((p) => p.id === 'hut2')`. With its front facing W, the jacket is at (17.4, 37.6).
- **`false.name`.** Everything waits on `open(c)`: `missionStatus('falsename', flags, c.tp.day, c.book) === 'open'`. So nothing shows before ending 9, or after the card is done.
  - **Its state:** `call: { t: number; spot: Spot } | null`, Mara's pause.
  - **Clue 1, the Husk** (in `step`):
    - **When:** `clue.husk` unset, the phase is night, and `c.husks` has the Husk `huskOf('mara')` within `HUSK_HEAR` m of the player.
    - **The cues:** `{ kind: 'say', who: null, text: HUSK_WORDS }`, then `{ kind: 'sound', id: 'murmur', at: <that Husk> }`.
    - **Then:** it sets `clue.husk`, and calls `found`.
  - **Clue 2, the jacket:**
    - **`props`:** while `clue.jacket` is unset, `{ id: 'keepsake', key: 'lena', state: 'flat', x, z, yaw: 0 }` at `JACKET_AT`.
    - **`uses`:** likewise, `{ use: 'readJacket', x, z, reach: JACKET_REACH, priority: 2, ...JACKET_USE }`.
    - **On the use:** it cues `{ kind: 'say', who: null, text: JACKET_TEXT }`, sets `clue.jacket`, and calls `found`.
  - **Clue 3, the call:**
    - **`uses`:** offered with `clue.husk` or `clue.jacket` set, and `clue.call` unset, when all of these hold:
      - no call running;
      - the phase is day or dusk;
      - `c.talking` is null;
      - Mara's pose is on stage.

      The use is `{ use: 'callLena', x: mara.x, z: mara.z, reach: CONFIG.PEOPLE.talkReach, priority: 1, ...CALL_USE }`.
    - **On the use:** it cues `{ kind: 'say', who: null, text: CALL_TEXT }`. `call` becomes `{ t: 0, spot }`, where the spot is Mara's x and z, facing the player.
    - **While `call` runs:**
      - **`stage`:** `[{ id: 'mara', role: { kind: 'hold', spot, motion: 'idle' } }]`;
      - `t` grows by `c.dt` on each later step (not the use's own).

      Once `t >= CALL_PAUSE`, it cues `{ kind: 'say', who: 'mara', text: PAUSE_LINE }`, sets `clue.call`, ends the call, and calls `found`.
  - **`found(c, cues)`,** after a clue's flag is set, takes `n = cluesFound(flags)`:
    - **1:** `{ kind: 'toast', text: FIRST_CLUE }`;
    - **2:** `completeMission(c.people, 'falsename', c.tp.day, undefined, c.book)`, then `{ kind: 'toast', text: foundToast(c.story.name) }`.

    The card is then done, so no clue shows again (Review Focus 2).
  - **No `hud`.** The card has no arrow and no `at` (Decision 11).

- [ ] **Step 1: Write the tests** (an `oldcamp.test.ts`-style rig: `world = createWorld(1)`, name `'Sam'`, flags `{ 'm.test': 6 }`, the book `NINE = { 9: { firstDay: 8, times: 1 } }`, `dt` 1 a step):
  - **Nothing before ending 9** (Review Focus 1). With the book `{}`, on day 20:
    - `props` and `uses` are `[]` by the jacket;
    - at night, with Husk 2 at 1 m, no cue;
    - with Mara on stage by day, no `callLena`.
  - **The jacket:**
    - with `NINE` by day, `props` is exactly `[{ id: 'keepsake', key: 'lena', state: 'flat', x: 17.4, z: 37.6, yaw: 0 }]` (±1e-9 on x and z);
    - `uses` at `JACKET_AT` is the `readJacket` use above;
    - the use cues exactly `[{ kind: 'say', who: null, text: JACKET_TEXT }, { kind: 'toast', text: FIRST_CLUE }]`, and sets `clue.jacket` to 20;
    - after it there is no prop and no `readJacket` use.
  - **The Husk:**
    - at night with `NINE`, Husk `huskOf('mara')` at 7.9 m cues the `say` with `HUSK_WORDS`, the `murmur` sound at the Husk, and `FIRST_CLUE`;
    - at 8.1 m, no cue;
    - Husk 4 at 1 m, no cue;
    - the next step with Husk 2 still near cues nothing.
  - **The call:**
    - **Before any clue:** no `callLena` use with Mara by day.
    - **After the jacket:**
      - by day with Mara on stage, `uses` holds `{ use: 'callLena', x: mara.x, z: mara.z, reach: 2, priority: 1, prompt: 'Call her "Lena"', verb: 'Call' }`;
      - it is not offered at night, nor with `talking: 'mara'`, nor with Mara off stage.
    - **The pause:**
      - the use cues `[{ kind: 'say', who: null, text: 'You call out: "Lena?"' }]`;
      - `stage` holds Mara idle at her spot, facing the player;
      - steps at t 1 and 2 cue nothing;
      - the step reaching 3 cues exactly `[{ kind: 'say', who: 'mara', text: '…Where did you hear that name?' }, { kind: 'toast', text: "Mara's real name is Lena. She keyed L, not M: the box opens to SLICO." }]`.

      That is the found toast with no `FIRST_CLUE`, and `m.falsename` is set to 20.
  - **Any two clues** (Review Focus 2):
    - Husk then jacket completes the card, with one found toast over the whole run;
    - after it, there is no prop, no use and no cue on any later step, by day or night.
  - **`foundToast(null)`** ends with 'the box opens to ALICO.'
  - **`JACKET_AT`:**
    - it is outside `footprint(hut2)` and every `BASE_SOLIDS` box;
    - it is at least 1.2 m from `doorStep(hut2)`;
    - it is in the yard.
  - **`tests/ip-names.test.ts`** passes.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/story/falseName.test.ts tests/story/missions.test.ts tests/ip-names.test.ts tests/purity.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): who has the false name: Mara's Husk, her old jacket and her pause, two of three".

### Task 5: The gun line: the block, the flight, the door, and endings 5, 6 and 9

**Files:**
- **Fill:** `src/story/gunLine.ts` (Task 1 left `BLOCKER`, `BLOCK_GAP`, `TRAPPED_SECONDS` and `blockSpots`) and `src/story/beats/gunLine.ts`.
- **Test:** create `tests/story/gunLineBeat.test.ts`, and add to `tests/story/gunLine.test.ts`.

**Interfaces:**
```ts
// src/story/gunLine.ts (added)
/** The way out is known: the exit found and its code read (m.exit and m.code done). */
export function wayOut(flags: Flags): boolean;
export type GunPhase = 'block' | 'flight' | 'door' | 'trapped' | 'caught' | 'out' | 'done';
export interface GunLine {
  phase: GunPhase;
  bullets: number;
  /** People shot, in order: hidden for the rest of the line. */
  shot: NpcId[];
  /** Your own Husk is down (at the door). */
  ownDown: boolean;
  /** Seconds spent trapped. */
  trappedFor: number;
}
export function newGunLine(): GunLine;   // block, GUN_BULLETS, [], false, 0
/**
 * A shot, in the block or at the door with bullets left (else ignored). It spends a bullet, then:
 * - block: a person hit is shot, and the line goes to flight when `way`, else trapped; a miss leaving 0 bullets is caught;
 * - door: Husk OWN_HUSK hit sets ownDown; a miss leaving 1 bullet with ownDown false is trapped.
 */
export function fireLine(g: GunLine, hit: ShotTarget | null, way: boolean): void;
/** Block only: the gun put down is caught. */
export function putDown(g: GunLine): void;
/** Door only, with ownDown: out. */
export function leaveAlone(g: GunLine): void;
/** The block's target: Ivo where blockSpots puts him, until he is shot. */
export function blockTargets(g: GunLine): ShotTarget[];
/** The door's target: your own Husk where the layout stands it, size 1, until it is down. */
export function doorTargets(g: GunLine, layout: StandLayout): ShotTarget[];
/** The ending the line has come to: out is 5, caught is 9, else null (trapped is the last bullet, not a numbered cue). */
export function lineEnding(g: GunLine): 5 | 9 | null;

// src/story/beats/gunLine.ts
export const BLOCK_OBJECTIVE = 'Ivo is in your way.';
export const FLIGHT_OBJECTIVE = 'Get to the exit door.';
export const DOOR_OBJECTIVE = 'Your own Husk is waiting beyond the door.';
export const OUT_OBJECTIVE = 'Walk out.';
export const PUT_DOWN = { prompt: 'Put the gun down', verb: 'Lower' } as const;
export const LEAVE_ALONE = { prompt: 'Walk out, alone', verb: 'Walk out' } as const;
export function gunLineBeat(): Beat;     // 'gun.line'
```
- **`gun.line`.** Its state is `line: GunLine | null` and `layout: StandLayout | null`. It does nothing until `sceneDone` `gunTaken`, skipped or not: then `line = newGunLine()`, and it cues `{ kind: 'place', spot: blockSpots().you }`.
- **`fire` input,** in block or door: `targets` is `blockTargets` or `doorTargets`, and `hit = aimAt(aimRay(c.player.x, c.player.z, yaw, pitch), targets)`. Then `fireLine(line, hit, wayOut(flags))`, and it cues `{ kind: 'sound', id: 'shot', at: { x: c.player.x, z: c.player.z } }`.
  - **A person:** `{ kind: 'cut' }`.
  - **Your own Husk:** `{ kind: 'huskDown', id: OWN_HUSK }`, then `{ kind: 'toast', text: YOU_FREE }` (stage 6's).
- **The uses:**
  - `putDown` calls `putDown(line)`;
  - `leaveAlone` calls `leaveAlone(line)`.
- **The flight's `panel` `win`:**
  - `layout = standLayout(c.world.exit, c.seed, [OWN_HUSK], [])`;
  - it cues `{ kind: 'husks', stand: layout.husks }`, then `{ kind: 'place', spot: layout.you }`;
  - the phase becomes door.
- **Trapped:** `trappedFor += c.dt`. Once it reaches `TRAPPED_SECONDS`, it cues `{ kind: 'lastBullet' }`, and the phase becomes done.
- **At each step's end:** `lineEnding(line)` gives 5 or 9, it cues `{ kind: 'ending', n }`, and the phase becomes done.
- **By phase:**

  | phase | `rules` | `hud` | `uses` | `stage` |
  |---|---|---|---|---|
  | block | `{ pace: 0, sprint: false, armed: true, holdNight: true, sleep: false }` | objective `BLOCK_OBJECTIVE`, `gun: { bullets, targets: blockTargets }`, items null | `putDown` at `blockSpots().you`, reach 3, priority 10 | Ivo `hold` at `blockSpots().blocker`, `'idle'` |
  | flight | `{ holdNight: true, gatesHeld: true, exitLive: true, sleep: false }` | objective `FLIGHT_OBJECTIVE`, items `` `Bullets ${bullets}` ``, gun null, target `{ x, z, label: 'The exit door' }` at `exitSites(c.world.exit).exit` | none | the shot `hidden` |
  | door | `{ pace: 0, sprint: false, armed: true, holdNight: true, gatesHeld: true, sleep: false }` | objective `DOOR_OBJECTIVE`, or `OUT_OBJECTIVE` once `ownDown`; `gun: { bullets, targets: doorTargets }`, items null | with `ownDown`, `leaveAlone` at `layout.you`, reach 3, priority 10 | the shot `hidden` |
  | trapped | `{ pace: 0, sprint: false, holdNight: true, sleep: false }` | objective null, gun null, items null | none | the shot `hidden` |
  | caught, out, done | none | none | none | the shot `hidden` |

  - **`props`:** in door, `{ id: 'beyond', state: 'on', x, z, yaw }` at `exitSites(c.world.exit).beyond`, as stage 6's exit does.
  - **The shot stay hidden:** every id in `line.shot` is `{ kind: 'hidden' }` from the cut on, until the reload or the run's end.

- [ ] **Step 1: Write the tests:**
  - **`gunLine.ts`** (Review Focus 3). `IVO` is `blockTargets(newGunLine())[0]`, and `OWN` is a Husk target with id 0.
    - **`wayOut`:** true for `{ 'm.exit': 30, 'm.code': 28 }`, false for either one alone, and false for `{}`.
    - **`newGunLine()`:** `{ phase: 'block', bullets: 20, shot: [], ownDown: false, trappedFor: 0 }`.
    - **The block:**
      - **A: Ivo hit, way known.** `fireLine(g, IVO, true)` gives flight, 19 bullets, and `shot` `['ivo']`.
      - **B: Ivo hit, no way.** `fireLine(g, IVO, false)` gives trapped.
      - **C: no hit.** 19 misses leave block with 1 bullet. The 20th gives caught with 0, and `lineEnding` is 9.
      - **D: put down.** `putDown` in block gives caught. In flight it changes nothing.
    - **The door:**
      - **E: your own Husk hit.** From `{ phase: 'door', bullets: 19, … }`, `fireLine(g, OWN, true)` sets `ownDown`, leaves 18 bullets, and stays door.
      - **F: down to one bullet.** From door with 19, 17 misses leave door with 2. The 18th gives trapped with 1.
      - **G: down to one, Husk already down.** With `ownDown` true, misses down to 1 bullet stay door.
      - **H: walking out.** `leaveAlone` with `ownDown` gives out, and `lineEnding` is 5. Without `ownDown` it changes nothing.
    - **Elsewhere:** `fireLine` in flight, trapped or done changes nothing. At 0 bullets it is ignored.
    - **The targets:**
      - `blockTargets` is `[{ kind: 'person', id: 'ivo', x: 17.6, z: -4.65 }]` (±1e-6), and `[]` once Ivo is shot;
      - `doorTargets` is `[]` once `ownDown`.
  - **The beat end to end** (an `oldcamp.test.ts`-style rig on `createWorld(1)`, seed 1, `dt` 1).
    - **Aiming:** a shot at Ivo is `{ kind: 'fire', yaw: blockSpots().you.yaw, pitch: -0.1 }` from `blockSpots().you`. A miss is the same yaw + 0.5.
    - **Before `gunTaken`:** `rules`, `hud`, `uses` and `stage` are empty or undefined, and no input cues anything.
    - **The start:**
      - `sceneDone` `gunTaken` cues exactly `[{ kind: 'place', spot: blockSpots().you }]`;
      - then `rules` is the block row's, `hud.gun` is `{ bullets: 20, targets: [IVO] }`, `uses` is `[putDown]`, and `stage` is Ivo held idle at the blocker.
    - **Ending 9, put down:** `putDown` cues exactly `[{ kind: 'ending', n: 9 }]`.
    - **Ending 9, no hit:** 20 misses cue a `shot` sound each. The 20th step also cues `{ kind: 'ending', n: 9 }`.
    - **Ending 5:**
      - with `wayOut`, a hit on Ivo cues `[shot sound, { kind: 'cut' }]`;
      - the next step has the flight row (`armed` falsy, `exitLive` true), Ivo `hidden`, items 'Bullets 19', and the target at the exit door;
      - `panel` `win` cues `[{ kind: 'husks', stand: L.husks }, { kind: 'place', spot: L.you }]`, where `L = standLayout(world.exit, 1, [0], [])`, and `props` gains `beyond` `'on'`;
      - a shot at Husk 0, aimed from `L.you` at its centre with pitch −0.05, cues `[shot sound, { kind: 'huskDown', id: 0 }, { kind: 'toast', text: YOU_FREE }]`;
      - `uses` is `[leaveAlone]`, and the use cues exactly `[{ kind: 'ending', n: 5 }]`.
    - **Ending 6, no way out:**
      - without `wayOut`, a hit on Ivo cues the shot and the cut;
      - then `rules` is the trapped row, `hud` has objective, gun and items all null, and `uses` is `[]`;
      - the steps at 1 s and 2 s cue nothing, and the step reaching 3 s cues exactly `[{ kind: 'lastBullet' }]`;
      - 10 more steps cue nothing (Review Focus 4).
    - **Ending 6, at the door:** from the door with 19 bullets, 18 misses at the sky (pitch 1.2), then 3 s, cue `lastBullet` once. No step in trapped cues a `say`, `toast` or `scene`, or offers a use.
    - **No save:** in block, flight, door and trapped, `rules.sleep` is false and `rules.holdNight` true (Review Focus 3).
  - **The copy scan** (Review Focus 4). The text of these files doesn't match `/\b(suicid\w*|self[- ]?(harm|shot|inflicted)|(shoots?|shot|kills?|killed|turns? the gun on)\s+(yourself|myself|himself|herself|themselves))\b/i`:
    - `src/story/gunLine.ts`, `src/story/keypad.ts`, `src/story/beats/gunBox.ts`, `src/story/beats/gunLine.ts`, `src/story/scenes/gun.ts` and `src/game/lastBullet.ts`;
    - comments included, so a comment says "ending 6" and "never shown", and nothing more.
  - **No `killNpc` in `src/story`:** stage 6's scan passes.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/story/gunLine.test.ts tests/story/gunLineBeat.test.ts tests/ip-names.test.ts tests/purity.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): the stolen gun: Ivo in your way, the run for the door alone, and no way on".

### Task 6: The content notice

**Files:**
- **Create:** `src/core/notice.ts` and `src/ui/contentNotice.ts`.
- **Modify:**
  - `src/main.ts` (hot);
  - `src/ui/menus.ts` (hot);
  - `src/ui/styles/06-menus.css`.
- **Test:** create `tests/core/notice.test.ts` and `tests/ui/contentNotice.test.ts`, and modify `tests/ui/menus.test.ts`.

**Interfaces:**
```ts
// src/core/notice.ts (pure)
export const NOTICE_KEY = 'shiftwall.notice.v1';
/** Whether this browser has seen the content notice: false when storage is blocked or throws. */
export function noticeSeen(kv: KV): boolean;
/** Marks it seen ('1'); never throws. */
export function markNoticeSeen(kv: KV): void;
/** Whether the notice comes before the title: not yet seen, and not a harness page. */
export function noticeFirst(seen: boolean, harness: boolean): boolean;

// src/ui/contentNotice.ts
export const CONTENT_NOTICE = {
  title: 'Before you play',
  lines: [
    'This game contains violence, including people being shot.',
    'It also deals with suicide. This is never shown on screen.',
    'If these subjects are hard for you right now, take care of yourself. Talking to someone you trust, or to a local helpline, can help.',
  ],
  continue: 'Continue',
} as const;
/** The notice over everything (z as the endings book's): the title, the lines, and Continue. */
export class ContentNotice extends Layer {
  constructor(uiRoot: HTMLElement);            // 'menu-notice'
  /** Shows it; Continue hides it, then calls `onDone` once. */
  show(onDone: () => void): void;
}

// src/ui/menus.ts
// TitleActions gains:
/** The content notice again, over the title. */
notice(): void;
// The title's foot: Settings, Endings, then button(doc, 'Content notice', () => a.notice(), 'menu-button menu-ghost'), then the seed options.
```
- **`ContentNotice`'s DOM:**
  - `menu-box notice-box`;
  - an `h2` `notice-title`;
  - one `p` `notice-line` for each line;
  - Continue (`menu-button menu-primary`), focused on show.
- **`main.ts`:**
  - **The layer:** `const contentNotice = new ContentNotice(ui);`, after the `TitleScreen`.
  - **The title's actions:** `notice: () => contentNotice.show(() => {})`.
  - **The first show:** the closing `toTitle(); if (loadNotice) notify(loadNotice);` becomes:
    ```ts
    function firstScreen(): void {
      toTitle();
      if (loadNotice) notify(loadNotice);
    }
    if (noticeFirst(noticeSeen(kv), harnessPage)) contentNotice.show(() => { markNoticeSeen(kv); firstScreen(); });
    else firstScreen();
    ```
    So the title's music starts only after Continue, which is a press, so autoplay is never refused.
- **The CSS** (`06-menus.css`):
  - `.menu.menu-notice { z-index: var(--z-settings); }`;
  - `.notice-box { width: min(520px, 100%); text-align: left; }`;
  - `.notice-line`, in the body font with existing tokens only.

- [ ] **Step 1: Write the tests:**
  - **`notice.ts`** (Review Focus 5):
    - on a map-backed KV, `noticeSeen` is false;
    - `markNoticeSeen` writes `'1'` at `'shiftwall.notice.v1'`, and `noticeSeen` is then true;
    - a KV whose `getItem` throws gives false;
    - a KV whose `setItem` throws: `markNoticeSeen` doesn't throw;
    - `noticeFirst(false, false)` is true, and `noticeFirst(true, false)` and `noticeFirst(false, true)` are false.
  - **`ContentNotice`,** on `tests/ui/menus.test.ts`'s fake DOM:
    - it is hidden at first;
    - after `show`, the `h2` reads 'Before you play', and the three `p.notice-line` read exactly `CONTENT_NOTICE.lines`;
    - the one button reads 'Continue';
    - clicking it hides the layer and calls `onDone` once;
    - a second `show` with a new `onDone` calls only the new one.
    - The lines name violence and suicide: `/violence/` and `/suicide/` each match one line.
  - **The title:**
    - the foot's buttons read `['Settings', 'Endings', 'Content notice']` in order;
    - clicking 'Content notice' calls `notice` once (the `title()` helper gains `notice`).
  - **The copy:** `tests/ip-names.test.ts` passes.
- [ ] **Step 2: Implement.** Keep `main.ts`'s hunk to the import, the layer, the title's action and the first show. Keep `menus.ts`'s to `TitleActions` and the one button.
- [ ] **Step 3: Run** `npx vitest run tests/core/notice.test.ts tests/ui/contentNotice.test.ts tests/ui/menus.test.ts tests/ui/styleSplit.test.ts tests/ui/stylesheet.test.ts tests/ip-names.test.ts tests/purity.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(ui): a content notice before the title, once per browser, and again from the title".

### Task 7: Into the run, and the stage's gate

**Files:**
- **Modify:** `src/game/Game.ts` (hot).
- **Test:** modify `tests/game/game.test.ts`.

**Interfaces:**
- **`Game.ts`:**
  - **The keypad:** a field `private readonly keypad: KeypadPrompt`, assigned in the constructor before the story system is built: `new KeypadPrompt(() => new BoxKeypad(this.opts.uiRoot), { release, relock })`.
    - **`release`:** `this.input.releaseAll(); this.ui.touchSource.release(); this.control.freeLock();`.
    - **`relock`:** `this.input.releaseAll(); this.ui.touchSource.release(); this.control.requestLock();`.

    These are exactly `namePrompt`'s steps. Build it where the lambdas can reach `this.ui` and `this.control`, which are only read when the pad opens.
  - **The story parts:** `keypad: this.keypad` and `lastBullet: () => this.lastBullet()`.
  - **The disposers:** `() => this.keypad.dispose()` goes beside the name entry's.
  - **`lastBullet()`:**
    ```ts
    /** Ending 6, never shown (spec 10.6): game/lastBullet over the run's parts. */
    private lastBullet(): void {
      lastBullet({
        blackout: this.ui.blackout,
        endTalk: () => this.peopleSystem.endTalk(),
        closeOverlays: () => this.ui.closeOverlays(),
        silence: () => { this.soundscape.stop(); this.opts.music.stop(); },
        shot: () => this.audio.story('shot'),
        end: () => this.flow({ kind: 'story', n: 6 }),
      });
    }
    ```

- [ ] **Step 1: Write the tests** (`game.test.ts`):
  - **The rig:**
    - mock `../../src/ui/boxKeypad` with a fake `Pad` like the file's `Names`: `isOpen`, `open(onDone)`, `key(code)` closing it with that answer, and `dispose`;
    - the fake `Blackout` records `opts`;
    - `finish()` runs the work, then `opts.then?.work()`;
    - `active` stays true when `opts.stay`.
  - **The keypad** (a probe beat pushing `{ kind: 'keypad' }` once and recording `keyed` inputs, as the name entry's test does):
    - after a tick the pad is open, `releaseAll` was called once, `freeLock` was called, and `g.systems.some((s) => s.holding?.() ?? false)` is true;
    - `pad.key('SLICO')` calls `releaseAll` again and `requestLock` once;
    - the next tick's inputs hold `{ kind: 'keyed', code: 'SLICO' }`.
  - **Ending 6, never shown** (Review Focus 4). A probe beat pushes `{ kind: 'lastBullet' }` once. The rig's audio is a proxy that logs `story` ids, and spies are on `music.stop` and the soundscape's `stop`.
    - **Before `finish`:**
      - `r.ui.blackout.active` is true, its caption is null, and its opts are `{ cut: true, stay: true, then: { after: 2.5, work: <fn> } }`, with the fade-out 1.5;
      - the soundscape and the music were stopped;
      - no story sound has played, and `r.ui.toasts` is unchanged.
    - **`finish()`:**
      - the played story sounds are exactly `['shot']`;
      - the last end summary has `endingNo` 6 and `retry` false;
      - `r.endings` ends with `{ n: 6, … }`;
      - the slot is cleared;
      - `r.ui.blackout.active` is still true.
    - **A second `lastBullet` cue while it is up** starts nothing more: `start` was called once.
  - **The parts:**
    - the story system's parts hold `keypad` and `lastBullet`;
    - `dispose()` disposes the pad when it was built.
- [ ] **Step 2: Implement.** Keep the `Game.ts` hunk to the imports, the field, the two parts, `lastBullet()` and the disposer.
- [ ] **Step 3: Run the stage's gate:** `npm test && npm run typecheck && npm run build`. Expected: all PASS, and the build writes `dist/`.
- [ ] **Step 4: Commit** with the message "feat(story): the stolen-gun line and the box's keypad join the run".

## Self-review notes

- **Spec coverage:**
  - **6.3, Ivo first to block you:** Tasks 1 and 5.
  - **6.4, Mara is Lena and keyed L:** Task 3 (the passwords, from stage 6) and Task 4 (the clues).
  - **7.1, people die only at the exit or on the line, and both end the run:** Task 5. The line always ends the run or reloads, and the `killNpc` scan stays.
  - **8:**
    - typing the known password, the self-talk, the bell and ending 9: Task 3;
    - the three clues, two of three, none on a first play: Tasks 1 and 4;
    - the right password on a first play: Task 3, with no book check;
    - reloading to try again: ending 9 is ordinary, and the line writes no save (Task 5).
  - **9.5, "Who has the false name?", ★★★★, only after ending 9:** Tasks 1 and 4.
  - **10.3, endings 5, 6 and 9:** Tasks 3 and 5.
  - **10.6:**
    - ending 6 is black and a gunshot only: Tasks 2, 5 and 7;
    - shooting a person is never graphic: stage 6's `cut`, Task 5;
    - the notice at the start: Task 6.
- **Stage hand-offs met:**
  - stage 6's "Stage 7's keypad uses the same site": Task 3, at `boxSite()`;
  - stage 6's gun, stand, `cut`, `husks`, `huskDown` and `YOU_FREE`: Task 5;
  - stage 4's "Mara's Husk saying her real name is `huskOf('mara')`": Task 4;
  - stage 5's keepsake: Task 4's jacket.
- **Left for later stages:**
  - **Stage 10:**
    - ending 7 on the stolen-gun line (follow a Husk home to the first root): the `gun.line` beat's flight is where it would branch;
    - more blockers than Ivo;
    - the movies after endings 5, 6 and 9: ending 6's is "how the maze swallows a stranger to take your place", and it plays after the black, never instead of it.
  - **The master plan's end-to-end test:**
    - in the browser: ending 9, the clues, the right password, endings 5 and 6, and the notice on a fresh profile;
    - whether another beat's scene during the flight casts the shot Ivo; if one does, that beat waits on `gun.line`.
  - **The owner's:** the Steam page's content declaration (roadmap, "Not in this plan").
