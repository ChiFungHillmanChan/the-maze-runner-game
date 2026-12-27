# The maze by day: something to find, somebody to talk (S22)

Branch: `feat/maze-by-day`, on top of `fix/blind-round-5`.

## Why

Blind round 5 (`docs/testing/first-time-players.md`): the lowest point of the game is now the maze on foot. The messer
(fun 2 to 3, minutes 12 to 14) and the lost one (fun 3, the quit) each walked a minute or two of the same stone with
nothing to find and the dev silent. One stood 40 seconds with their face in a corner to be teased, and was not.

The owner approved the answer on 2026-12-26 with the improvement plan ("this is a very good design … follow what you
design"): notes at the dead ends, by the dev or by Kit, each said once; something within 60 m of every gate; then
something small every 30 to 40 m. It was not built with the rest.

## What was measured (24 mazes)

| | Median | Least |
|---|---|---|
| Dead ends in a maze | 1,482 | |
| Dead ends within 40 m of a gate | 1 | 0 |
| Dead ends within 60 m of a gate | 2 | 0 |

So notes at dead ends alone leave a gate with nothing. A note also hangs on a wall you walk straight at.

## Design

**Where (core/placements `placeNotes`, on the World as `notes`).** A face of a wall that never moves, with the way open
for two cells straight in front of it, so it is read head-on from down the path. Dead ends are taken first, then the
rest, in a seeded order, each at least 7 steps' walk (28 m) from every other. Never in the Yard or on its wall, in the sealed
zone, a vault, a landmark's cell or a burrow, nor on a wall that holds a page, a hide spot or the exit. The face is kept
bare of ivy and rubble, as a page's is.

**What (story/script/s22maze).** 40 texts, two hands: the dev's comments (`// …`, cream on near-black, as they hang
over the wall tops) and Kit's chalk. Text only, no voice. No text gives a direction, a time or a rule of the game that
could be false.

**Which where (story/mazeNotes).** The places are fixed, the words are not. A place gets the next text nobody has read
when the player comes within 9 steps of it, so the notes come in their written order whichever way the player walks. An
unread one is let go again when the player is 14 steps away. Once read, the text belongs to that place for the rest of
the game: the dev log keeps it (`note`, subject the text's id, place the cell). A text is never in two places, and
after the last one the walls are bare. The once-a-game memory (story/heard) holds the text too, so a Reinstall does not
bring it back; New Game starts again.

**Read** means: within 6 m, looking at it, for 0.6 s.

**The dev, on foot in the maze.** New triggers of the live narrator (S19), three tiers each, voiced:

| Trigger | When |
|---|---|
| `note` | a note is read |
| `deadend` | the player walks into a dead end |
| `circle` | the third time at one crossing within four minutes |
| `landmark` | a landmark of the zones seen close for the first time |
| `hide` | hidden, with no Husk near |
| `nose` | still for 8 s with a wall right in front |

`deadend`, `circle`, `landmark` and `note` are the walk's own remarks: none comes within 25 s of the dev's last live
line. `hide` and `nose` are jokes the player made, and are answered like any deed. Standing still in the maze is
noticed after 25 s, not 45.

**Behind the button.** Two of the three who opened the wall found the anticlimax: a hole to more corridor. The dev owns
it: a line on the first step through, and a comment on the wall in there. No other note hangs in that cell, or on a wall
a set piece opens.

**Drawn (render/mazeNotes).** Eight sheets, made with the run's scene, repainted when their words change (out of sight) or the
language does. They go down with the light: 40% at night, still read at 4 m.

## Not in this

- Light and sound to lead from 40 to 60 m away (the plan's fourth row).
- New props, set pieces or tools. The two looks are the ones the game has.
- Counting the notes for the player. There are enough counters.

## How we will know

- Test, every seed of 1 to 40: a note within 60 m of every gate; none on a taken or a moving wall; 7 steps apart.
- Test, a wanderer: 40 seeded walkers who turn at random, three minutes from a gate. The median meets 5 notes or more
  (measured: 7, the unluckiest 2), and its longest walk without a new one is about a minute, dead ends and all.
- Test: a text is never shown at two places, in one game or after a load.
- In the built game: a note is readable at 6 m by day, on Low. (Seen on 2026-12-27: Low in first person, Medium in third, at
  night, in English, Chinese and Thai. A walker of 150 cells from the north gate read 6 notes in under three minutes.)
- Blind round 6 asks the same four types.
