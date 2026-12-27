# Shiftwall: the guide, "Today" card and footprint trail (design)

Status: approved by the owner, 2026-11-29. Branch `feat/guide`, cut from design at febfeb0.

## 1. Intent

The owner played and got lost in the first duty. They chopped the tree, then step 2 said only `Take up the logs`. Nothing said the logs go from the felled tree in the NW forest to the woodpile in the SW. Nothing pointed the way, and nothing listed what came after.

Today the HUD's objective card shows something only during the rescue. The rest of the time the player has to open the Missions tab to learn what to do. The owner asked for "steps that show the mission today, and how and where we go".

## 2. What the owner decided

1. **Both a step list and a trail.**
   - A **Today card** (top left, where the objective card is) lists the current job's steps: done, now and still to come. It says how to do the step (the key), and where to go: the place's name, an arrow relative to where the player faces, and the distance.
   - A **footprint trail** of glowing prints on the ground leads from the player to that place.
   - Settings gets a toggle for the trail, which is on by default.
2. **In the maze, the trail leads only to places the player already knows:**
   - the home gate at dusk;
   - places the story has shown or named: Ivo, his cache, Mara's landmark on the first run, the core door once the whisperers have revealed it, and the exit on the final run.
   - **Never** to a page not yet found, a vault not yet seen, or a burrow.
   - **No trail in the maze to anything that stands in the Yard:** a duty task, today's duty, or a story or mission place in the Yard, such as Rook, Mara or Ewan. The true route there would show unexplored cells. From the maze, the trail leads only to places out in the maze and, under the home rule, to the gates. The card keeps its arrow, with the distance as the crow flies.
     Changed on 2026-12-27 for the day: out in the maze, a step done in the Yard points first to the nearest gate, with footprints, as at dusk. An arrow straight to the place pointed into stone, and it was the last thing a lost player followed before giving up (blind play, round 5). The route shown is the one the home rule already showed. By night, and for a pin of the player's own, nothing changed.
   - Inside the Yard, the trail always leads.

## 3. Goals, non-goals, anti-goals

- **Goals:**
  - At any moment, a new player can read the card and know what to do, how and where.
  - The trail gets them there without a map.
- **Non-goals:**
  - No change to how duties, missions or the story play.
  - No new AI.
  - No guidance to undiscovered maze secrets.
- **Anti-goals:**
  - A trail that spoils exploration.
  - A card that flickers between goals.
  - Any frame cost on weak machines.

## 4. The card: what it shows, in priority order

The first source that applies wins. Each source gives a title, steps, how, and a target or none.

1. **A story objective** (the StoryHud objective, e.g. the rescue's phases).
   - Its text is the "now" step.
   - The target is the beat's own `target` (a new optional `StoryHud.target: { x, z, label }`) when the place is known.
2. **Dusk, outside the Yard:** title `Get back inside`, step `Reach a gate before it closes`, target the nearest gate.
   - This applies from the day's last 60 s until the gates are shut. At night outside, the step is `Hide in the vines until dawn` with no target.
3. **A duty task in progress:** the title is the duty label (`Woodcutting with Bram`).
   - The steps are the task's steps, with the now step's count (`1 / 2`) and the rhythm beat dot.
   - The target is the now step's station. For a carry step, it's the place the load goes, or the place to pick it up while the player isn't carrying anything.
   - Every step's text names its place, e.g. `Carry the logs to the woodpile`.
4. **Today's duty not done:**
   - Before the board is read, the step is `Read the duty board`, with the board as target.
   - After it's read, the step is `Start work: <BEGIN prompt>` at the duty's start station, e.g. `Fell the tree` at the nearest tree with work.
   - On a run day, the steps are the run's own lines.
5. **The first open mission** (Missions tab): its title and objective, with the mission's target when the place is known.
6. **Nothing to do:** title `Free time`, step `Talk to people, eat, or rest`, no target.

How: the now step's key, shown as a keycap (`E`, `Hold E`, `E to the beat`; on touch, the Use button's verb).

Where: `↙ woodpile · 48 m`.
- The arrow is one of 8, relative to the player's facing.
- Distance is along the trail's path when there is one, otherwise straight-line, rounded to 5 m.
- Under 4 m it reads `here`.

The card replaces the objective card and the task panel as one block. `taskHud`'s data (`taskPanel()`) feeds the card's now step. It writes the DOM only when a shown value changes, like the rest of the HUD. It steps aside while a sheet is open, as the HUD's story lines do today. It's styled in look A: the `Now` label becomes `Today`, the done steps are struck, and the now step is in accent.

## 5. The trail

- **Path:**
  - Inside the Yard, along the walk graph (`people/walkGraph`).
  - In the maze, by `core/pathfind` astar over today's walls, capped by `maxNodes`.
  - Recomputed when the target changes, when the player moves into another cell, or when the walls change, at most 2 times a second.
  - No path → no trail. The card still shows the arrow.
- **Prints:**
  - Alternating left and right (±0.12 m), every 0.7 m, up to 60 prints, about 42 m ahead.
  - A gentle brightening travels toward the target.
  - Prints fade within 2 m behind the player, and the trail ends 2 m short of the target.
  - Pale gold chalk, readable at night, with no shadows.
- **Cost:**
  - One InstancedMesh, so one draw. Instance data is rewritten only when the path changes; per frame only one uniform (time) changes.
  - No per-frame allocation.
  - The material is compiled in the run's warm-up, so no program links mid-run.
  - It must stay within the bench's Low budget (within 1 ms of before).

## 6. Settings

Settings, Game tab: `Guide trail`, On or Off, default On. It's saved with the other settings. Off hides the trail; the card stays.

## 7. Ownership

- **The story session's files:** duties, tasks, missions, story beats, Game.ts, gameUi.ts and menus.ts.
  - That session (desktop-3a) left the session list on 2026-11-29. The owner made maze-runner-0f orchestrator, so this branch edits them with minimal hunks.
  - The hunks are listed in the PR for the story session to review when it returns.
- **The trail's render module** is new, and the graphics controller (maze-runner-66) reviews it and times it.

## 8. Verification

- **Pure tests:**
  - the card's source priority;
  - step text with places;
  - the arrow from a bearing and facing;
  - distance rounding;
  - the trail's print placement from a path;
  - the maze target rule (no unfound pages or unseen vaults).
- **jsdom tests:** the card's DOM writes happen only on change; hidden hides.
- **Full gate** (typecheck, vitest, build) in a quiet window; the bench's Low rows in maze-runner-66's queue.
- Pictures for the owner.
