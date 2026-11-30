# The Maze of Forgotten Names: roadmap of build stages

**Spec:** `docs/superpowers/specs/2026-11-30-maze-of-forgotten-names-design.md` (approved by the owner on 2026-11-30).

The spec covers about ten systems that can each be built and played on their own. Each stage below gets its own plan, written when the stage before it has merged. Each plan leaves the game playable. Only stage 1 has a plan so far: `2026-11-30-forgotten-names-1-endings-spine.md`.

The order differs from the spec's section 15 in one place. The endings spine and the mission graph come before the rename and the new world, because every later stage hangs its triggers and missions on them. The rename itself is small and rides with stage 3.

| # | Stage | What it builds (spec sections) | Needs |
|---|---|---|---|
| 1 | **Endings spine** | The 20 endings as data, the endings book (browser-wide, survives New Game, in Export), the continue rules (ordinary, exit retry, final), the ending card (full the first time, short after), death as ending 10, today's win bridged to endings 1 and 2. (7.1, 10.1, 10.2, 10.3 data, 10.4, 10.5) | — |
| 2 | **Mission graph and board** | Outcomes, kinds, stars, where, `ending:n` needs; pacing by progress (the day windows go); the board view model, a plain board, the HUD pin, the Missions tab; warnings and hidden-mission scaffolding; New Game's chapter pick. (9.3–9.8, 10.1 chapter pick) | 1 |
| 3 | **New world and rename** | No cage: "Found", wreck supplies, newcomers by progress or day; the dusk count; "wayfinder" everywhere a player reads; Hollis joins the cast (20); Ivo `hurt` and his map tube; chapters 1–2 of the main missions; the title, README and menus renamed; storage keys unchanged. (5.1–5.3, 6.1, 6.3, 9.1, 9.2 ch. 1–2, 12) | 2 |
| 4 | **Husks bound to people** | 20 Husks, one per person, each recognisable; night tuning for 20 instead of 90; your own Husk (ending 11); the 21st at the dusk count (ending 19). (7, 10.3) | 3 |
| 5 | **Memory missions** | Fragments as story props, 19 memory missions as request cards, remembered skills and perks, Hollis's mission (ending 12), the Every name feat. (5.4, 6.2, 9.6, 9.7) | 2, 3 |
| 6 | **Sealed zone, box and exit** | Burning the root wall (ending 15), the box and its password scene, the rule of twenty, the gun with mouse and touch aiming, the exit arithmetic (endings 1, 2, 3, 4, 8) replacing stage 1's bridge, the council; chapters 3–4. (8, 8.1, 9.1, 9.2 ch. 3–4) | 4, 5 |
| 7 | **Stolen-gun line** | The wrong password (ending 9), the three clues and the false name, endings 5 and 6 (never shown), the content notice at start. (6.4, 8, 10.6) | 6 |
| 8 | **Breakables** | Scripted swaps with debris, what breaks it, the trust cost, Ewan's repairs. (11.1) | 3 |
| 9 | **The truck** | The fix mission, Lio drives, base only, the gate trap (ending 10), learning to drive; touch controls. (6.5, 11.2) | 5, 8 |
| 10 | **Deep endings** | The burrow (13, then 7), the wall top (14), the sap (16), the newcomer (17), three nights out with Rest (18), the maker (8), the true ending (20), and each ending's movie as its trigger lands. (5.5, 5.7, 10.3) | 6, 7 |

**Every stage:** pure logic in `src/core`, `src/people` and `src/story` with vitest tests; `npm test`, `npm run typecheck` and `npm run build` green; a short manual check in a throwaway Chrome profile on save slot 3 only. Each stage gets its own branch, cut from `origin/main` (stage 1 from `design/maze-of-forgotten-names`, so the spec travels with it), and its own PR to `main`. Never push to `main`.
