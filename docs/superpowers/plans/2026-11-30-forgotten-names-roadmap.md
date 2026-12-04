# The Maze of Forgotten Names: the master plan

**Spec:** `docs/superpowers/specs/2026-11-30-maze-of-forgotten-names-design.md` (approved by the owner on 2026-11-30).

This is the plan for the whole redesign. It builds everything in the spec in ten stages, one after another, in one run. Stage 1 has its detailed plan already, `2026-11-30-forgotten-names-1-endings-spine.md`. Each later stage's detailed plan is written just before that stage is built. The reason is that each stage builds on code the stages before it create, and a plan written against code that doesn't exist yet would be a guess.

## Execution method (owner, 2026-11-30)

The owner set this, and it replaces the usual review after each task:

- **Speed first.** Use subagents to go as fast as possible. Where tasks or stages don't depend on each other, run them at the same time (see "Waves" below).
- **No review while building.** Finish the code as quickly as possible.
- **Basic unit tests only while building.**
  - Each task writes its own unit tests and runs them, plus `npm run typecheck`, to make sure nothing broke.
  - Each stage ends with one `npm test`.
- **Test once the whole plan is finished.** After stage 10, run the end-to-end test (below).
- **Then review, and fix one by one.**
  - One whole-branch review lists every problem it finds.
  - Problems from the end-to-end test are added to that list.
  - Each problem is fixed and checked in turn, until the list is empty.

## How the run goes

- **One branch: `feat/forgotten-names`,** cut from `design/maze-of-forgotten-names`, so the spec and plans travel with it.
  - Every stage commits to it.
  - Parallel lanes work in their own worktrees, branched from it, and merge back into it in stage order.
  - The controller resolves conflicts in hot files (`Game.ts`, `main.ts`, `menus.ts`, `styles.css`, `config.ts`).
- **For each stage:**
  1. A planner subagent writes the stage's detailed plan in this folder. It works from the spec sections in the table, this file and the code as it then stands.
  2. Worker subagents build the tasks.
  3. The stage ends with `npm test` green and a commit.
- **Nothing is pushed, and no PR is opened until the end.**
  - After the review and fixes, the branch gets one PR to `main`.
  - The owner merges it; never push or merge to `main`.
- **The repo's hard rules still hold** (CLAUDE.md):
  - No migrations and no destructive git; hold those for the owner.
  - No secrets, local paths or usernames in commits.
  - No deploy.

## The ten stages

| # | Stage | What it builds (spec sections) | Needs |
|---|---|---|---|
| 1 | **Endings spine** | The 20 endings as data; the endings book (browser-wide, survives New Game, in Export); the continue rules (ordinary, exit retry, final); the ending card (full the first time, short after); death as ending 10; today's win bridged to endings 1 and 2. (7.1, 10.1–10.5) | — |
| 2 | **Mission graph and board** | Outcomes, kinds, stars, where and `ending:n` needs; pacing by progress (the day windows go); the board's view model, a plain board, the HUD pin and the Missions tab; the warnings Rest and Mend fences; hidden missions with Out all night, Never seen, Quick feet and Early out; New Game's chapter pick. (9.3–9.8, 10.1) | 1 |
| 3 | **New world and rename** | No cage: "Found", wreck supplies, and newcomers by progress or day (found at a gate at dawn). The dusk count. "Wayfinder" everywhere a player reads. Hollis joins the cast (20). Ivo `hurt` and his map tube. Chapters 1–2 of the main missions. The title, README and menus renamed; storage keys unchanged. `tests/ip-names.test.ts` also checks that the player never reads "runner" or "cage". Old-save migration. (5.1–5.3, 6.1, 6.3, 9.1, 9.2 ch. 1–2, 12, 15) | 2 |
| 4 | **Husks bound to people** | 20 Husks, one per person, each recognisable; night tuning for 20 instead of 90; your own Husk (ending 11); the 21st at the dusk count (ending 19); the glow, which shows every Husk through the walls and on the map, to scale, for 45 s on about one night in four. (7, 7.2, 10.3) | 3 |
| 5 | **Memory missions** | Fragments as story props; 19 memory missions as request cards; remembered skills (Lio, Bram, Cass, Kit, Fen, Pell) and perks; Hollis's mission (ending 12); the Every name feat. (5.4, 6.2, 9.6, 9.7) | 2, 3 |
| 6 | **Sealed zone, box and exit** | Burning the root wall (ending 15, and Wren's hint); the box and its password scene; the rule of twenty; the gun with mouse and touch aiming; the exit scene and its arithmetic (endings 1, 2, 3, 4, and 8's exit half), replacing stage 1's bridge; the council; chapters 3–4; the exit retry from the dawn before the exit. (8, 8.1, 9.1, 9.2 ch. 3–4) | 4, 5 |
| 7 | **Stolen-gun line** | The known password is wrong (ending 9); the three clues and finding the false name; endings 5 and 6 (6 is never shown); the content notice at the start of the game. (6.4, 8, 10.6) | 6 |
| 8 | **Breakables** | Scripted swaps with debris; what breaks things (you, the axes, fire, the truck); the trust cost; Ewan's repairs. (11.1) | 3 |
| 9 | **The truck** | The fix mission; Lio drives; base only; the gate trap (ending 10); learning to drive; touch controls. (6.5, 11.2) | 5, 8 |
| 10 | **Deep endings** | The burrow (13, then 7); the wall top (14); the sap (16); the newcomer (17); three nights out after Rest (18); the maker (8's movie); the true ending (20). Each ending gets its in-engine movie, and every ending's trigger is in place. (5.5, 5.7, 10.3) | 6, 7 |

**Waves.** Stages in the same wave run at the same time in parallel lanes:

1. 1
2. 2
3. 3
4. 4, 5 and 8
5. 6 and 9
6. 7
7. 10

## The end-to-end test (after stage 10)

- **The full gate:** `npm test`, `npm run typecheck` and `npm run build`.
- **The story playthrough suite,** redone against the mission graph. It walks:
  - each outcome of each main mission;
  - every failure branch, each of which must still reach the exit;
  - each ending's trigger on its own;
  - the exit arithmetic for endings 1, 2, 3, 4 and 8;
  - the unlock chains through to ending 20 (spec 17).
- **In the browser,** using a throwaway Chrome profile and **save slot 3 only.** Play through:
  - New Game;
  - ending 10 twice (the full card, then the short one);
  - the board and the HUD pin;
  - a memory mission;
  - the truck and a gate trap;
  - ending 9 and the clues;
  - the exit with the gun;
  - the endings book in the journal and on the title;
  - an export and import that keeps the book.
- **Frame rate:** in the burrow, and at the exit with 20 Husks, on Low (spec 17). Computer first; the iPad and phone after, if they don't hold things up.
- **Old saves:** a save from before the redesign loads and lands on the right mission.

## Not in this plan (the owner's)

- The trademark check on the name.
- The Steam store page and its content declaration.
- The trailer's update (a separate project).
- The Lantern & Paper look of the new screens. The plan builds plain, working screens on view models, and the owner's UI pass restyles them (spec 9.8).
