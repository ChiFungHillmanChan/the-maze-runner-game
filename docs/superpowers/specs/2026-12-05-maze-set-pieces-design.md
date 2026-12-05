# Maze set pieces: the dev and the bot, in six places (S20)

Branch: `feat/dev-voice` (the spoken dev's test branch; not merged without the owner's yes). Follows
`2026-12-05-live-dev-narrator-design.md` (S19), which made the dev talk about whatever you do. This one gives the maze
places built to be talked about.

## Why

The owner, 2026-12-05: "when get into maze, i can do more stuff and dev talks more like how stanley parable works". The
maze today has jobs (duties, Husks, doors, vaults, mementos, the truck, stacks, shortcuts, climbing, now jumping), but no
spot made to argue with the dev: nowhere he tells you what the bot is about to do and you can prove him wrong. The point is
fun: the Stanley Parable's choice-and-narrator gag, in our register — the dev treats you as a bot he prompts, gets
contradicted, doubts himself, and patches the world to make the bot behave.

## Goals

- Six hand-made set pieces, one in each zone (A–F), each a small choice the dev comments on before, during and after.
- Obey and disobey both pay off with lines; disobeying is the funnier path, never the punished one.
- The dev changes the maze in answer (the owner's "mix A and B"): some changes happen live, in front of you; some at the
  next build, printed in its patch notes like every other fix, and gone from the world the next day.
- Every line voiced (George, as S19) and in 繁體/简体.
- In a later pass (after a rollback or Back to day 1) the pieces are back, and the dev remembers.

## Non-goals and anti-goals

- No new ending, no new tool in the hand, no new weapon (owner: "no new element" means no tools without his yes).
- Never block a TODO, an ending's route, or a duty: a set piece is always a side trip. A wall the dev moves never cuts
  a cell off (the shortcuts' rule: only edges with an always-open way round).
- No new art pipeline: props are built like the deep props (a few merged primitives, plain material, no textures), the
  "unfinished" look reuses the white-model walls (P2).
- Not on day 1 (the wake and the first run are the tutorial). From day 2.
- Not during No Walls' flat day, the sealed zone, or a vault window; a piece is skipped while a Husk chase is on it.
- Anti-goal: a set piece that feels like a chore (collect ten things) or a lecture. Each one lasts under two minutes.

## Approaches (picked)

| | What | Trade-off |
|---|---|---|
| A. Fixed set pieces | Hand-placed choice spots with written lines | Funniest, most Stanley; hand work per piece |
| B. Dev edits the maze live | Walls moved, ways shut, in answer to you | Varied each time; risk of blocking routes |
| C. Small repeatable jobs | Fetch, time trials, collecting | Replayable; not Stanley |

The owner picked **A with some B**: six set pieces, several of which the dev "fixes" by changing the maze, live or at the
build. C is out.

## The six (my proposals; the owner trusted my picks)

Each sits in its zone near one of the zone's landmarks, in a cell the seed picks (story/sites style: the same world, the
same place), reachable from the Yard without a lock, never in the sealed zone or a vault.

1. **Two Doors — A, Ashen Reach.** A dead-end cell gets two doorways side by side (two edges opened, each leading to a
   short pocket that rejoins the path). Approaching, the dev: "The bot took the door on the left." Left: "Good.{p} Exactly
   as predicted." Right: "The bot took the door on the left.{p} I'm writing left." — then **live**: the right doorway
   seals behind you (a wall edit), "There. One door. There was only ever one door." At the build: `REMOVED  Second door.`
   and next day the pocket is a single door. Second time this pass, the dev skips the prediction: "…Go on, then."
2. **The Button — B, Mossdeep.** A post with a red button and a plate: DO NOT PRESS. Each press does nothing visible but a
   click; the dev's lines climb (1: "Please don't.", 2: "That was logged.", 3: "Why does it want the button.", 4: "OK.
   What do you think it does?", 5: "It does nothing. I made it do nothing. Stop."). Leaving it alone for 20 s near it:
   "…Thank you." At the build after 3+ presses: `REMOVED  Button.` — next day only the post stands, with a sticky note
   "removed (bot)". Pressing the bare post: "There's nothing there."
3. **The Corridor — C, Sunscar.** A straight run of cells the dev "extends": walking it, the wall ahead opens and the one
   behind shuts (live wall edits, one cell ahead/behind), so you walk a long bending way that ends where you started. Dev:
   "This is a normal corridor." Lap 2: "It's a long corridor." Lap 3: "Fine. It loops. It's a feature." and it opens out.
   Turning back at any time ends it ("Or just leave. That's also fine."). At the build: `FIXED  Corridor looped.`
4. **The Floating Wall — D, Chalkfield.** A wall segment hanging 2 m in the air beside a wall top, reachable only by a
   jump (S19's jump: 8 m walking, 12 m sprinting). White-model look. On it, a sticky note: "TODO: art". Dev on the jump:
   "You're not supposed to be up there.{p} That isn't finished." Reading the note: "Don't read that." At the build:
   `REMOVED  Unfinished wall.` — gone the next day. Without the jump it is just something odd in the sky the dev denies.
5. **The Prompt Mark — E, Thornwall.** A chalk mark on the floor and a small screen on the wall. The screen types a prompt
   in the dev's voice: "STAND ON THE MARK." Stand on it: "Good." Then more prompts, one at a time, each obeyed or not:
   "FACE NORTH." "JUMP." "DON'T MOVE. 10 SECONDS." "SAY SOMETHING." (you can't: "…Right. No mic.") "LEAVE." Obeying all:
   "Perfect compliance.{p} I don't like it." Walking off mid-way: the rung lines of S19's ladder, then
   "Prompt abandoned." No world change: it is the dev testing his prompts.
6. **The Dev's Desk — F, Duskmere.** On a wall top only a sprint jump reaches, a desk, a chair, a mug, a monitor showing
   the bot's own view (the player's back, from behind — a second camera, or a still if the renderer can't afford it).
   Dev, the moment you land: "How did you get up there." Using the desk: "That's mine.{p} That's not in the build." —
   then **live**: the screen goes black and you are put down at the foot of the wall ("Out of bounds. Back you go.").
   At the build: `FIXED  Bot reached dev area. Desk moved.` — next day the pad is bare but for a sticky note "moved
   (bot)"; the dev: "It's not there any more. Stop looking." (My call: raising one stretch of wall top would need a new
   kind of top; moving the desk says the same thing.)

## How it behaves

- **A new beat**, `setPieces` (story/beats), owns the six: their props (PropView), uses (StoryUse kinds), cues (dev
  lines through DevVoice, as every beat's lines are), and the live wall edits it asks the world system for.
- **Live edits** join story/worldEdits as a fourth kind next to seals, door-tool doors and 03:00 holes; they last until
  the piece ends (or the run's next build, at the latest), and only ever touch the piece's own cells.
- **Build fixes** are patch rules P22–P26 (one per piece but the Prompt Mark, which changes nothing) with S17-style notes, fired by new dev-log kinds
  (`setpiece`, subject the piece id, place the choice); they read into the next day's world as P2/P3's do.
- **Memory**: what was done to each piece this pass is read back from the dev log, like every S19 tier; a fix lasts the
  pass. In a later pass the piece is back whole; the first line there is a "last time" line ("You took the right door
  last time. I remember.").
- **Lines** go in a new script table S20 (by Humanity stage b/o/s/k, nearest-lower fallback), voiced and translated as
  S19's were, fitting the 2×56 caption rows. At stage k the dev's lines are tired and kind, not cross.
- **Priority**: a set piece's lines are a beat's (scheduled), so they come before S19's live lines; S19's reaction to the
  same act is skipped while a piece is running.
- **Journal**: each piece found shows in the map as an unmarked "?" in its zone once seen (my call; cheap and makes them
  findable).

## Constraints

- Seeded placement, pure story code, tests as the repo's (vitest; e2e rigs for the beat).
- No change to any existing ending's route, TODO or duty; the endings play-test (21/21) must still pass.
- Props under the deep props' triangle caps; no new textures; the desk's monitor view is optional.
- Voice: new clips through scripts/dev-voice.mjs; translations through the i18n round as S19's.
- No merge to main without the owner's yes (AI voice; Steam).

## Left to the builder

Exact cells and how pockets are cut; prop geometry; whether the desk monitor is a live view or a still; the corridor's
lap length (aim ~40 m a lap); timings for each line; the patch note wording beyond the examples above.

## Calls after the builder check (mine)

1. **D and F are level with the tops, not above them.** A jump lands at most 0.3 m above its take-off, and a general
   reach-up would let white tops jump onto finished ones past the climb fixes. So the "floating" wall and the desk are
   pads at the height of the zone's finished tops (raised or not, as the ladder stands), standing on nothing: only the
   gap is the challenge (D 5–8 m from the nearest top, F 8.5–12 m). Late in a pass, when finished walls can't be
   climbed, they may be out of reach; they are optional, so that stands.
2. **Rollback keeps the fixes.** A rollback stays in the same pass and keeps the dev log, so a piece's fix lasts as every
   patch rule's does; choices made on a rolled-back day still count at that night's build. Pieces come back whole only on
   Back to day 1 (a new pass), with the lastTime line.
3. **The Corridor is a real loop the maze already has.** It is a shortcut's ring in zone C (a shortcut plus its way round,
   8–14 cells): no live wall edits at all. The dev narrates the laps (passing the ring's start cell the same way round);
   leaving ends it. At the build P24 seals one edge of the ring (the ring itself is the way round, so nothing is cut
   off): the next day it is a dead end, "Fixed."
4. **The only live wall edit is the Two Doors' seal**, and it only shuts a doorway the piece itself opened, so it can
   never cut anything off. The Desk's "back you go" is a `place` cue.
5. **Each piece runs once a day.** A later day in the same pass uses the piece's `again` lines. The Prompt Mark has no rule
   and prints no note (P22–P26 are the five others).
