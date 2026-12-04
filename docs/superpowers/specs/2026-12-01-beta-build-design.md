# The Maze of Forgotten Names: the beta build (測試版)

Status: approved by the owner on 2026-12-01 (design pages "測試版 全攻略" and "測試版 設計第二輪", plus three answers: 遲咗 becomes an easter egg, the axe is invisible to people, Husks may enter the base through the 03:00 hole). The owner asked for it to be built "as detailed as The Stanley Parable" with great UI/UX.

This document is the build spec. Every line the developer says, every patch note, keepsake hint and terminal reply is in the companion file `2026-12-01-beta-build-script.md`; quote it, never reword it. Section numbers here (§) are what plans cite.

Copy the mechanics of The Stanley Parable (a voice that reacts to what you do, many endings, endings that teach you other endings), never its scenes, lines, rooms or characters. Copy nothing from the Maze Runner books or films.

---

## §1 Premise

A solo developer is making a maze game called *The Maze of Forgotten Names* in their spare time. They think the thing walking around their level is a **test bot** they started. It is you.

- The game you play is their unfinished game. The maze is their level. The ten people are their characters. Husks are **characters they cut**. The exit is a `// TODO`.
- The developer cannot see you. They only read the **log** of what you did, so they always react half a day late, at lunch or at dusk.
- Over seven days the developer may notice you are not a bot (§6, Humanity). What they do then is the heart of the endings.
- The developer is never named, never shown, never gendered: always "the dev" in UI and docs, they/them in any English prose. They speak only as typed captions (§17.1). There is no voice acting.

Tone: tired, dry, a bit lonely, kind underneath. Small Hong Kong details (iced lemon tea, less sweet; eating lunch at the desk; a day job). Funny before sad. Never cruel to the player.

There is no runtime AI. Everything is rule tables and hand-written lines.

---

## §2 Time: the dev's day is the maze's day

A day stays 825 real seconds. The clock is mapped to the dev's routine:

| Part | Build seconds | Clock | The dev | The maze |
|---|---|---|---|---|
| Day | 0–600 | 06:00–18:00 (50 s per hour) | At their day job. Lunch 12:30–13:30 (day s 325–375): peeks at the log and says a few lines (§17.3). | Still. No narration except lunch. Everything you do goes into the log. People live their routines. |
| Dusk | 600–660 | 18:00–21:00 (20 s per hour) | Home, opens the editor (Kit rings the bell at 18:00). Reads the log, talks while editing (§17.4). | Small edits: walls move where they edit. Gates close in the last 15 s. |
| Night | 660–810 | 21:00–05:00 (18.75 s per hour) | Three **builds**: night s 0 (21:00), 56 (00:00), 113 (03:00). | 21:00 every zone moves; 00:00 one zone; 03:00 one zone and the 03:00 rule (§7.1). Husks come out at night s 11. |
| Dawn | 810–825 | 05:00–06:00 | Hotfix before bed. | Holes are fixed. Husks walk back to `_cut/`. Gates open. |

- 03:00–05:00 lasts 37.5 real seconds. A wall build takes 10 s.
- **Day 1 starts at 12:00** (build second 300). On day 1 the clock does not run until the player's first input ("the test has not started"). See ending No Response (§12).
- **A run is 7 days.** Night 7 is the demo deadline (§11). One run is about 90 real minutes.
- The HUD clock shows the day, the time and a countdown to the next build (§17.2).

The old chapter days (1, 8, 20, 40) are gone. The 20-person main line, its missions graph chapters and its ending movies are replaced by this spec; their systems (endings book, board, journal, breakables, climb, burrow, gun, truck, glow) are reused.

---

## §3 The map, read as a level in progress

Same maze as the build: 155 × 155 cells, 4 m each (620 m square), walls 30 m high and 0.6 m thick, generated from a seed; New Game picks a new seed. Nothing is reshaped. Everything gets a "work in progress" reading. The further from the base, the less finished:

| Ring (cells from centre) | Look | Rules |
|---|---|---|
| 0–36 | Finished: full textures | Finished walls are smooth once chalk is wiped (§9). |
| 36–54 | Missing textures: flat colours, some trees without leaves | — |
| 54+ | White model: untextured white walls with visible polygon edges | Climbable anywhere (§9). A stretch you climb gets textured that night ("Added: textures, outer ring, N stretch"). |

### §3.1 The base ("test area")
140 m square in the centre, a gate in the middle of each side.
- **NW, forest:** 180 trees. Some have no leaves (the dev never bothered). Sol knows which.
- **NE:** Chart House (Pell updates the map every morning; the delete-tool box is at its door), the bell tower (Kit rings it at 18:00 = "the dev opens the editor"), animal pens with sheep, four fields.
- **SW:** the duty board (§5), kitchen (Cass's fire axe in a "Break glass in case of fire" case), clinic, workshop (the truck parks here), the woodpile (Bram's axe), herbs.
- **SE:** the campfire, **your room**, six houses.
- **Centre:** the cage (§8).

**Your room** is the only walkable house: three walls, open front, a bed, a desk, shelves. It is the only place with edit rights: you can place things in it (+1 Humanity, once per day). Keepsakes from endings appear on its shelves (§13). After Write Yourself its door plate shows your typed name. The other six houses are solid blocks: not locked, just not made.

### §3.2 Places in the maze
- **Six zones** as in the build: Ashen Reach, Mossdeep, Sunscar, Chalkfield, Thornwall, Duskmere, each with its landmark (Ashen Reach statue, Mossdeep fountain, …) and a landmark memento.
- **Two vaults:** outer dead ends that open once, at a random time between 00:00 and 03:00, on nights 2, 4 and 6 (and the patch "vault open shorter" trims the window). Inside at 03:00 = caught (§7.3). Vault 1 holds script pages 3 and 4 and Juno's wall note. Vault 2 holds the **door tool** (§10.2).
- **The sealed zone:** 20 × 20 cells in a corner chosen by the seed. A small maze inside holds script pages 5 and 6 and the wall note `// Arlo came in too late. cut.` Its cell on the outer wall reads `// TODO`: the exit that was never built. Ways in: burn a root wall, walk through the root wall with no collision (walk into it for 3 s), come up the `_cut/` branch (it surfaces at the sealed zone's door), or on day 7 when the dev opens the door.
- **Four root walls** beside the sealed zone: roots are handholds (§9); they never get patched, only burned.
- **Hollis's old camp** against the Duskmere outer wall: the v0.1 character sheet with the nine cut names and no photos.
- **The pink stretch:** if you climbed nothing today, one stretch of the outer wall flickers pink and is listed in patch notes as a known issue. It is passable 03:00–05:00 every night.
- **The grey zone** outside the outer wall (§10.1).

---

## §4 The log and the patch table

Every action in §4.2 appends an entry to the **dev log** (day, time, kind, subject, place). The log is per run, but **a rollback never clears it** (§7.2). Reinstall clears it.

### §4.1 Nightly patch
At the 21:00 build the dev applies the patch rules below to today's log, prints **patch notes** (pinned to the duty board and shown as a slip at the build, §17.5), and changes the world. Notes use four tags: `FIXED`, `ADDED`, `REMOVED`, `KNOWN`. Every patch notes slip ends with the line `KNOWN  Things changed tonight may fail at 03:00.` The night-6 notes add `NEXT  Night 7: empty _cut/.` as their final line.

### §4.2 The patch rule table

| # | Log | Tonight's patch | Note text id |
|---|---|---|---|
| P1 | Climbed a finished wall and walked on its top or crossed it | Next step of the climb ladder (§9.2) on all finished walls | `patch.climb.N` |
| P2 | Climbed a white-model stretch | That stretch gets textures | `patch.texture` |
| P3 | Took the same shortcut 3 times | Sealed | `patch.shortcut` |
| P4 | Talked to one person 10+ times in a day | They get 3 new lines | `patch.lines` |
| P5 | A person had 0 interactions on 2 days in a row (day 3 on) | They are cut and become a Husk (§7.4) | `patch.cut` |
| P6 | Hit or burned a Husk | Husks 10% faster (stacks to +30%) | `patch.husk_speed` |
| P7 | Spent 60%+ of the day asleep in the base | TODO gets "Get up" | `patch.getup` |
| P8 | Used the door tool | Removes the door | `patch.door` |
| P9 | Entered a vault | Vault windows shorter by 20% | `patch.vault` |
| P10 | Broke someone's house door | "Doors too weak"; owner trust −8 | `patch.doors` |
| P11 | Drove the truck into a wall | Truck top speed −20% | `patch.truck` |
| P12 | Crashed the game by stacking (§12 crash) | Max 50 items per cell, for this seed forever | `patch.stack` |
| P13 | Cut the cage chain | Thick chain (§8.3) | `patch.chain` |
| P14 | Cut the thick chain | Cage button removed, and re-removed at every build | `patch.button` |
| P15 | Climbed the shaft | Lid on the shaft top | `patch.lid` |
| P16 | Broke the fire-axe glass | Glass replaced | `patch.glass` |
| P17 | Rescued a Husk | Roster change (§7.5) | `patch.restored` |
| P18 | Deleted a name with the delete tool | Name removed everywhere | `patch.deleted` |
| P19 | Sat on a wall top at sunset, no walking | Nothing. Day 3 on: a bench appears there and that spot is never patched again | (no note; dusk line only) |
| P20 | Stacked items toward a wall top (10+ on a cell) | Nothing; dusk line only | — |

The dev's dusk line for each rule, in four Humanity stages, is in the script (§S4).

---

## §5 The duty board

A board by the kitchen (SW). Walk up and press Use: a full-screen paper board (§17.6) with four tabs:

1. **Today:** the day's TODO (below). Done items are ticked by the dev's handwriting the next lunch.
2. **Patch notes:** every slip so far, newest first.
3. **Roster:** ten slots (§7.5).
4. **Message:** leave one of five lines, once per day: "I'm human." / "Let me out." / "Who are you?" / "Why are there walls?" / "Thank you." Replies come at dusk (§S8). "I'm human." or "Let me out." while Humanity < 10 triggers Too Soon (§12). At Humanity ≥ 10, "I'm human." gives +5 and the reply "…I knew it."

### §5.1 The seven TODOs (following them is "obeying")
| Day | TODO | What else happens that day |
|---|---|---|
| 1 | Talk to every character once (dialogue test). Be back in your room by 18:00. | Starts 12:00. First build at 21:00. |
| 2 | Open and close the north gate 5 times. During the 21:00 build, stand still in the centre of the base. | Tove arrives by the cage in the morning (v0.3 character, even the dev has not decided who she is). Vault night. During the build you hear ten things wake under your feet. |
| 3 | At night, leave the base, get seen by a Husk, run back. | The cut rule (P5) starts. |
| 4 | Put 5 landmark mementos back at their landmarks. | Vault night. |
| 5 | Walk to the outer vault's door and back. | Last day the dev can learn you are human in time for night 6. |
| 6 | Cut one character on the roster ("testing the remove feature"). | If the dev knows you are human, that night they ask what you want (§11.1). Vault night. Night-6 patch notes warn: `NEXT  Night 7: empty _cut/.` |
| 7 | After the 21:00 build, walk into the sealed zone. | The dev opens the sealed zone door in the morning. Demo deadline. If the dev knows you are human, there is no build: they talk all night (§11.2). |

Extra TODO lines appear by rule: "Get up" (P7 or the third No Response); "Check the bot for faults" (when Humanity first passes 4; it asks you to stand still at the board for 10 s, which costs a day's time and makes the clean Release harder).

When the dev knows you are human (§6), the Today tab becomes the dev's handwritten notes to you (§S8.3) and nothing on it is required.

---

## §6 Humanity (人味)

A hidden number. Things a bot would not do raise it; obeying like a bot lowers it.

| Action | Change |
|---|---|
| Stand still at dusk watching the sunset for 30 real seconds | +2 (once per day) |
| Call a Husk by its right name (first time per Husk) | +2 |
| Lead a chasing Husk away from a person | +2 |
| Refuse the day-6 cut (choose "Don't" on the roster) | +3 |
| Leave "I'm human." at Humanity ≥ 10 | +5 |
| Organise a strike (Strike ending) | +5 |
| First time down in `_cut/` | +2 |
| Talk to the same person 3+ times in a day | +1 (once per day) |
| Place something in your room | +1 (once per day) |
| Stay awake all night (never sleep 21:00–06:00) | +1 |
| Walk back the way you came (turn around in a corridor and retrace 3+ cells) | +1 (once per day) |
| Finish a TODO by the shortest route without stopping | −1 |

Floor 0, no cap. Stages (they choose which variant of every dev line plays):
- **0–4 Bot:** "The bot was fast today."
- **5–9 Odd bot:** "The bot stood there for ten minutes… stuck?"
- **10–14 Suspicion:** "Bots don't do that."
- **15+ Knows:** "If there's really someone there… answer me." Once reached, it never goes back: the dev stops saying "bot", the Today tab becomes notes, and on night 6 they ask what you want. The day it happened is recorded for the credits.

Humanity carries through rollbacks and Back to Day 1 (the log does). Reinstall resets it to 0, except after Too Soon, when the next run starts at 5.

---

## §7 The four global rules, and the cast

These four rules are what link the endings. None is built for one ending; each touches several.

### §7.1 Rule 1: the 03:00 build breaks tonight's patches
Everything the dev changed **tonight** has no collision from 03:00 to 05:00, until the dawn hotfix. So: a wall stretch you climbed (and walked on) becomes a hole; the thick chain hangs loose; the air wall lets you through; the cage button is back (it is re-removed at every build, so it is always "tonight's"); the shaft lid opens. Patch notes always end `KNOWN  Things changed tonight may fail at 03:00.`
- You climbed the **outer wall**: its stretch is a hole to the grey zone.
- You climbed the **base north wall**: maze things get into the base. Husks come in through the hole, smash fences and gates (they never catch anyone in the base), sheep escape. They leave at 05:00. Next morning Rook: "Something got in last night." (§S9)
- You climbed nothing: the pink stretch of the outer wall is passable.

### §7.2 Rule 2: a rollback resets the maze, never the dev's log
Rollback = back to **today's dawn (06:00)** in your bed. Walls, objects, positions, people's day, Husks: all restored to the dawn snapshot. Kept: the log, Humanity, names learned, the dev's memory of what happened, the endings book. Caught by a Husk, Strike, Disconnected, No Walls and Off the Map all roll back. So a rollback ending is never wasted: it always teaches something.

### §7.3 Caught
A Husk touching you at night is **not an ending**: the screen tears, you wake at today's dawn (rollback), and the dev's next line mentions it. Caught three times by the **same** Husk in one run, or touched once by NPC_10 while you are not sprinting, is the Stand-In ending. Being inside a vault at 03:00 counts as caught.

### §7.4 Rule 3: night 7 empties `_cut/` before release
`_cut/` is where cut characters sleep (§8.4). On night 7 at 21:00 the dev empties it before building the exit. Any Husk not rescued by then is gone for good. If you are in `_cut/` at that moment, you go too (Recycle Bin).

### §7.5 The roster: a cap of 10
The board's Roster tab has ten slots, one per character. The player does not count.
- Starting cast (the build's 19 people are cut down to these 10): **Rook, Mara, Pell, Kit, Hollis, Lio, Tamsin, Sol, Dace, Tove** (Tove's slot is empty, dashed, until day 2).
- **Cut:** from day 3, a person with 0 interactions on 2 days in a row is cut at that night's build (at most one per night: the one with the fewest total interactions). Their name plate goes grey on the board; they walk into the cage, it goes down, and they become a Husk (NPC_11, NPC_12, …) with a new bed in `_cut/`. The next morning an **unnamed character** rises in the cage: right clothes, no face, nameplate "Unnamed", every line "(unwritten)". The day-6 TODO is a deliberate cut.
- **Rescue:** a rescued Husk (§7.6) rises in the cage as their old self. If the roster has a free slot (an unnamed character or empty slot) they take it (the unnamed character steps into the cage and is gone). If the roster is full, the board asks you to cut someone, or **"Wait"**: then they are a **reserve**, sitting on the bench by the cage. Everyone needs the reserves.
- Only the Everyone ending removes the cap.

### §7.6 Husks: ten cut characters
Ten Husks at the start, NPC_01–NPC_10: the nine characters cut before the test (Ivo, Cass, Oren, Juno, Bram, Ewan, Fen, Wren, Arlo) and **NPC_10, the v0.2 protagonist: your previous version** (name: **Remy**, from script page 2). Each is grey and untextured with a grey name plate (`NPC_04`) over its head and repeats an old line (§S10). Behaviour is the build's: patrol 2 m/s, chase 5.5 m/s, search, sniff; by day they sleep in their `_cut/` beds; at night s 11 they come out through the `_cut/` branch into the maze; before 05:00 they walk home.
- They cannot enter the base, except a named one following you, or through a 03:00 hole in the base north wall (§7.1).
- **Calling a name** (§17.8): near a Husk (within 12 m), press Call and pick a name **you have learned** (no typing). Right name: it stops, its plate shows the name, and it follows you (+2 Humanity the first time). Wrong name: it chases 15% faster for the rest of the night. Calling a name to a sleeping Husk in `_cut/` while crouched next to its bed wakes it calmly; it follows.
- A following Husk walks into the cage with you; the cage rises by itself (it is a spawner) and at the top the Husk is their old self again, textured and coloured. That is a rescue (P17, §7.5).
- Each name can be learned in **two places** (§8.5). Learned names go into the **names book**, which survives Reinstall.

### §7.7 Rule 4: every ending leaves something
The endings book records every ending seen. The names book records every name learned. Each ending puts a **keepsake** on your room's shelves; picking it up shows one line that points to another ending (§13, §S12). Your room slowly becomes your own walkthrough. Endings book, names book and room survive Reinstall.

### §7.8 The ten people (what each is for)
| Name | In the base | Old drafts (v0.1 / v0.2) | Use |
|---|---|---|---|
| Rook | Camp lead, keeps the duty board | v0.1 your father; v0.2 your headmaster | Reads you the TODO each morning; warns when trust is low; at the chain: "Don't go down…" |
| Mara | Clinic | v0.1 named Lena, your sister; v0.2 your ex | Patches you up after a chase; makes gloves from 2 cloth (§9.2); the box password comes from her old name |
| Pell | Chart House, maps | v0.1 surveyor; v0.2 your old colleague | Updates the map every morning; walked the whole maze, never found the exit, because it's a TODO |
| Kit | Bell tower, rings at 18:00 | v0.2 your little brother | Finds bugs: draws a new chalk route each time the wall is fixed (§9.2) |
| Hollis | Workshop, sleeps there | v0.1 your father (clashed with Rook, changed) | Fixes things; knows where the old camp is |
| Lio | Drives the truck | v0.1 night-shift bus driver | Teaches you to drive; the truck draws Husks away |
| Tamsin | Kitchen | v0.2 your old boss | Meal times; says "Iced lemon tea, less sweet." all the time; recognises Fen |
| Sol | Fields and herbs | v0.2 Tamsin's husband | Tends fields; knows where the trees have no leaves (where the white model starts) |
| Dace | Listens | v0.1 sound recordist | Hears the builds: at dusk says which zone moves tonight; has Wren's tape |
| Tove | Arrives day 2 | none: new in v0.3, the dev has not decided | Copies you: yesterday's most frequent action kind becomes hers today (climbs, breaks doors, sits at sunset, talks to people) |

Interactions: each talk counts 1. Trust stays the build's 0–100.

---

## §8 The cage (in player text: "the lift") and `_cut/`

Player-facing text never says "cage": `tests/ip-names.test.ts` bans it (it is a Maze Runner word). Every string calls it **the lift**; code may keep `cage` identifiers. The same test bans "runner(s)", "The Box", keeper(s) and more; check it before writing any string.

The cage is the dev's **spawner** and the most important place in the beta. New characters, supplies, unnamed characters and rescued Husks all rise in it. Cut characters sleep 40 m below it, in the folder `/assets/characters/_cut/`.

### §8.1 What the cage brings (it moves by itself for these)
| When | It brings up |
|---|---|
| Day 2 morning | Tove |
| Every 7 days | Supplies: seeds 6, cloth 2, herbs 1 (the build's numbers) |
| The morning after a cut | An unnamed character |
| A named Husk steps in | That character, restored |
| Night 2, 21:00 | Nothing. But the TODO has you standing in the base centre: you hear ten things wake under your feet. |

The cage rests at the top. A spawn trip goes down and up (8 s each way, the build's `liftSeconds`); if you stand in it, you ride along and may step off at the bottom. Left at the bottom, it returns to the top after 60 s on its own.

### §8.2 Bram's axe and the chain
- **The axe:** stuck in the chopping block at the woodpile. Bram was cut, so his axe lost its owner and its texture: it is drawn in **pink-and-black missing texture**. It is not in the ten people's object table, so they cannot see it and nobody stops you taking it. Its handle is carved "BRAM".
- The axe breaks fences, gates and wrecks (the build's rules), fells trees (2 logs each), and cuts the chain. It cannot break houses, the box or root walls. Hitting a Husk with it = P6. Swinging at NPC_05 (Bram) makes it stop and reach out: "Wood…"
- **The chain:** on the cage door at the top. 5 strikes, loud. Nearby people walk over and see you swinging at air until the chain snaps by itself. Rook trust −8 and Rook says: "Don't go down there. The last one who went down… I can't remember his name." (He means NPC_10: you, last version.)
- **↓:** inside the cage. 40 m down in 8 s. The lamp goes down with the cage; the shaft wall has a rung every 1.25 m (32 rungs).

### §8.3 The dev patches the cage
1. First chain cut → P13 `FIXED  Cage chain too easy to cut.` A thick chain that Bram's axe cannot cut.
2. You need **Cass's fire axe**, in the kitchen's "Break glass in case of fire" case. Break the glass with Bram's axe (Tamsin trust −8, P16).
3. Cut the thick chain → P14 `REMOVED  Cage button.` From then on the button is removed again at every build ("(again)"), so by Rule 1 it is back from 03:00 to 05:00 every night.
4. **Stuck below?** Two ways up: walk the `_cut/` branch, which surfaces at the sealed zone's door (then walk the maze home), or climb the shaft: 32 rungs as holds, the lamps as two ledges. Climbing the shaft → P15 lid.

### §8.4 `_cut/`
The build's burrow, unchanged in shape: origin (−1000, 0) off the grid, moves `NNNNEEENNNWWWWWNNNEEEENNNNNWWNN` (32 cells), the 2 × 2 heart room at the end, the branch `EEE` from cell 24 surfacing at the sealed zone's outer cell. Entry is now **the cage's bottom** (the old entry rule of 13 endings plus Pell's memory or ending 20 is removed).
- The cage stops at a sign lit by its lamp: `/assets/characters/_cut/`.
- A root tunnel, walls 3.2 m, narrow. **Ten beds** along it, each with a grey name plate `NPC_xx` and a line "Removed: <date>". Bed cells: 3, 6, 9, 12, 15, 17, 21, 24 (beside the branch mouth), 27, and NPC_10's bed at cell 31 by the heart-room door ("as if last time it nearly made it"). Extra beds for new cuts appear at cells 18, 29, 30 (then any free cell).
- **By day** the Husks sleep in them and talk in their sleep: each says its old line (§S10). The build's STIR rule wakes them: heard at 1.5 m crouched, 3.5 m walking, 9 m sprinting, +3 m with the lantern on (90 s of oil). Woken Husks chase you, at home.
- **By night** the beds are empty (they are out in the maze) until they walk home before 05:00. NPC_10's bed has a shirt exactly like yours folded on the pillow.
- **The heart room** holds two machines: the **script terminal** (§10.3) and the **console** (§10.4).
- First time down: +2 Humanity. The dev's next dusk line: "Who went into _cut/?" (§S4). By night they are asleep at 03:00 and say nothing.
- **The player understands for the first time:** Husks are the cut characters, and they have been sleeping under the base all along.

### §8.5 The ten beds, and where each name is (two places each)
| Plate | Name | How it sleeps | Sleep talk / old line | Name source 1 | Name source 2 |
|---|---|---|---|---|---|
| NPC_01 | Ivo | Hugging a map roll | "This map's wrong…" | Ivo's map tube (a maze memento) | Wall-top note above the Chart House: `// Ivo's map: use Pell instead` |
| NPC_02 | Cass | Standing, as if queueing | "What number am I?" | Memento by the Ashen Reach statue | Wall-top note: `// Cass statue: waiting on art` |
| NPC_03 | Oren | Beside a dried-up puddle | "The water still has no sound." | Memento by the Mossdeep fountain | Wall-top note: `// Fountain: Oren's side quest cut` |
| NPC_04 | Juno | Sitting up, facing the cage, as if waiting to go up | "Wait for me, I'm coming." | Note on vault 1's wall | Crouch beside her bed for 10 s: the rest of her sleep talk, "…it's me, Juno." |
| NPC_05 | Bram | On a pile of firewood | "Not enough wood." | v0.1 character sheet at Hollis's old camp | The axe handle, carved "BRAM" |
| NPC_06 | Ewan | Hugging fence posts | "The fence… has to be fixed before dawn." | Carved on the base fence | His bedpost, carved "EWAN" |
| NPC_07 | Fen | Holding an empty cup | "Iced lemon tea, less sweet." | Chalkfield memento (Tamsin recognises it) | Say her line to Tamsin: "…Fen?" |
| NPC_08 | Wren | On her side, lips moving | (whispers, too quiet) | Dace's tape | Crouch beside her in `_cut/`: it's quiet enough down there to hear her name |
| NPC_09 | Arlo | Newest bed | "I only got here on day 34." | Sealed zone wall: `// Arlo came in too late. cut.` | The Disconnected two minutes (§12) are enough to run there |
| NPC_10 | Remy (you, v0.2) | Wearing your clothes; by night the bed is empty | Says things in your voice you have never said (§S10) | Script page 2 in your pocket | The Stand-In ending |

### §8.6 Rescue, two ways (both end in the cage)
- **Night, in the maze:** call the right name, it stops and follows; lead it into the base (it may pass the gate) to the cage. Risk: the wrong name speeds it up.
- **Day, in `_cut/`:** crouch by the bed and call the name softly; it wakes calmly and follows you into the cage. Safer, but you need the cage (axe, chain, and every chain cut gets the cage patched).
- A following Husk that steps into the cage makes it rise on its own. At the top it has its texture and colour back.

---

## §9 Climbing

The one rule: **the more finished a wall, the harder it is to climb.** Kit finds bugs, the dev fixes bugs; every time you climb, they fix. The feel is the build's climb (story/climbRoute.ts) made general.

### §9.1 Feel (the build's numbers)
- Look at the next hold and press Use to reach: 0.9 s per reach.
- Grip 20 s, drained while hanging and reaching. Standing on a ledge for 3 s refills it.
- Reaching for a wrong hold moves you nowhere and costs 2 s of grip.
- Grip at 0: you fall. Under 10 m you land. Over 10 m the screen flashes `OUT OF BOUNDS` and you respawn in your room. No death, no rollback, but the log records "bot fell" (§S4).

### §9.2 Six climbable surfaces
| Surface | How you know it | Rules |
|---|---|---|
| Kit's chalk line | Base north wall, inside, by the north gate: 11 chalk marks (first at 2.2 m), ledges at marks 3 and 7 | The entry climb. Follows the ladder below. |
| White-model wall | Outer ring (54+ cells), untextured | Climbable anywhere, in a column of holds at any spot you face. Far, and dangerous at night. The stretch you climb gets textured that night (P2). |
| Root wall | The four beside the sealed zone | Roots are holds. Never patched; only burning removes them. |
| The shaft | Under the cage, 32 rungs | Two ledges at the lamps. Patched with a lid (P15). |
| Stacking | Logs, crates and mementos on one cell, 0.5 m each | Never tall enough: 50 items make 25 m, walls are 30 m. Placing the 50th crashes the game (Not Responding). After that, the cap is 50. |
| A moving wall | During a build's 10 s | Only if you are already on top: you ride it. |

### §9.3 The climb ladder (how the dev fixes, one step per day at most)
The dev is lazy: every fix applies to every finished wall at once. Each step counts only after the previous fix, at most once per day. Five in a row is No Walls.
| Climb | You face | That night | How to beat it |
|---|---|---|---|
| 1 | Kit's 11 marks | `FIXED  North wall climbable by people. Raised 2 m.` | Follow the marks, rest on both ledges. |
| 2 | 13 marks (Kit adds two) | `FIXED  Spikes added to wall tops.` | 20 s of grip is not enough in one go: rest on the ledges. |
| 3 | Spikes: touching them drains all grip | `FIXED  Air wall added to wall tops.` | Ask Mara: she makes gloves from 2 cloth (cloth comes with the cage's supplies). |
| 4 | Air wall: by day you can't get over the top | `FIXED  Chalk removed. Finished walls are now smooth.` | Hang on the top ledge at night and wait for 03:00: the air wall is tonight's patch, so it fails for 37 s. |
| 5 | Kit: "Finished walls have no gaps." | `REMOVED  All walls.` | Climb a white-model wall or a root wall. The next morning is No Walls. |

### §9.4 On top
- Wall tops are 0.6 m wide (the build's WALL_T): a balance beam. You can only walk where tops connect; junctions leave 4 m gaps you can't jump. So the tops are a second maze.
- From up there you see the whole maze: the outer ring turning white, grey beyond the outer wall, and small glowing cubes far away (the hint for Off the Map).
- **Floating dev notes**, visible only from wall tops (§S11). Three Husk names are among them.
- Husks can't climb. A wall top is safe at night, but they wait at the foot until 05:00.
- During a build your wall may slide; you slide with it.
- **One action, two readings:** walking along the top, crossing, or climbing down the other side = a bot looking for bugs → patched tonight (P1). Sitting down facing west and not walking → not patched (P19); day 2's log says "no change"; day 3 the dev says "I won't fix that spot. It's yours." and the next build places a **bench** there. That is the Sunset route.

---

## §10 Off the map, tools and machines

### §10.1 The grey zone
Outside the outer wall: an endless grey grid floor, no sky (flat grey), no walls. Your body has **no shadow and no hands**: in third person the body is drawn as a faint outline only; in first person the hands are hidden. The game does not know how to draw you (you have no background).
- There is no time out here, but the maze does not wait for you (its clock keeps running).
- About 3 real minutes' walk (hold the distance to ~600 m) are five small glowing worlds, each a frozen diorama about 12 m across with a protagonist standing still, waiting:
  1. **Jump Bun** (platformer), last modified 2014
  2. **Night Rally** (racing), 2016
  3. **Pocket Pal** (pet raising), 2018
  4. **Last Signal** (shooter), 2020
  5. **untitled_project_5**, 2022
- Walk into one; Use next to its protagonist = **Sit** (Keep Them Company).
- Visit all five without sitting: a sixth appears furthest out, the smallest and oldest: a pixel-art 3 × 3 maze, **MAZE!!** (2009). Walk in and take three steps: The First Game.
- Returning to the outer wall after its hole has closed (or standing within 30 m of it when it closes) = Off the Map.

### §10.2 The door tool
In vault 2. Use it on any wall: a door outlined in pink appears and stays until the next build (`REMOVED  Unauthorised door.`, P8). On inner walls it makes shortcuts. On the outer wall it leads to the grey zone. On the sealed zone's `// TODO` cell it opens onto **White** (if you have no name).

### §10.3 The script terminal
In `_cut/`'s heart room. The only place in the game where you type. Needs all six script pages (§10.5). You type a name (1–16 characters) and one line of background (up to 80). Replies (§S13): one of the ten people's names → "Name already in use."; one of the cut names → "That name belongs to _cut/." (this confirms they are down here); profanity → "…Fine. I won't change it." On success it prints **script page 7** with your words, the cage rises by itself to wait for you, and on the surface the `// TODO` cell shows a door only named characters can see. Walking out: Write Yourself.

New Game no longer asks for a name (the build's name entry moves here). Until Write Yourself, the player is "Protagonist (unnamed)".

### §10.4 The console
Beside the terminal, locked; the screen reads `INPUT: developer (except 03:00–05:00)`. From 03:00 to 05:00 the dev is asleep, the log scrolls "……", and input is empty. If it is day 5 or later and Humanity ≤ 14, the console offers **Take over**. Once the dev knows you are human, the console is locked for good this run ("I know you're down there.").

### §10.5 Script pages 1–7 (the build's pages, re-written)
1. In your pocket at the start: your **v0.1 background** (mentions your sister Lena; the box password).
2. In your pocket: your **v0.2 background**, completely different, naming the v0.2 protagonist **Remy**.
3, 4. Vault 1.
5, 6. The sealed zone's small maze.
7. Printed by the terminal (Write Yourself).
Texts are in §S14.

### §10.6 The delete tool (the gun)
The dev had not made the delete tool yet, so they used a gun model as a stand-in. Its grip has a label: `delete_tool (placeholder model)`. Locked in the box at the Chart House door. The board says the password is **MICO** (Mara, Ivo, Cass, Oren); the real one is **LICO**, because Mara was Lena in v0.1 when the box was set (page 1 says so). 20 shots. A hit is a **permanent deletion**: that name disappears from every script page, keepsake, the roster and the names book for this run; it can never be rescued. Deleting 10 characters (people or Husks) = Nobody Left. A wrong password plays the build's caught line as a dev line (§S9) and locks the box until tomorrow.

---

## §11 Night 6 and night 7

### §11.1 Night 6: "What do you want?"
Only if Humanity ≥ 15 by dusk on day 6. At 21:00 there is no build; the board lights up and the dev asks. Four choices, never hidden: an unmet one is greyed with the dev's reason beside it (§S7), so the player knows how far off they are.
| Choice | Needs | Leads to |
|---|---|---|
| "Everyone, together." | Nobody cut this run, nobody deleted, all ten Husks rescued (on the roster or as reserves) | Everyone |
| "I want to help you finish it." | — | Co-Developer |
| "Let me go." | — | White |
| "You decide." | — | Release (the dev ships even knowing; "Sorry.") |
After the choice the night runs normally (builds resume at 00:00).

### §11.2 Night 7
- **Default (Release):** the day-7 TODO is "walk into the sealed zone"; the dev opened its door this morning. At 21:00 the last build: first `_cut/` is emptied (§7.4; a progress bar across the sky, "Emptying _cut/ (N items)"), then the exit is built in the `// TODO` cell. Walk out.
- **After "Everyone, together.":** no build. The dev talks all night through the board: six exchanges, each with three replies; every reply is fine, they just want to talk (§S7.3). At dawn the last patch notes: `REMOVED  Roster cap.`
- **After "I want to help you finish it.":** your room becomes the editor for one night (§12 Co-Developer).

---

## §12 The twenty endings

Grouped by where they happen. "After" is one of: **Rollback** (today's dawn, log kept), **Day 1** (day 1 at 12:00, log kept), **Reinstall** (new game, new seed; only endings book, names book and your room remain). Every ending has: a guessable action, a scene, a card line, something it teaches (the way into another ending), a keepsake. Lines and texts: §S5 (scene lines), §S6 (repeat lines), §S12 (keepsake hints). Links ("teaches → to") form a graph that flows into Everyone (§12.6).

### §12.1 Up: climbing
**No Walls** (`nowall`, hard, earliest night 5, Rollback). Needs five ladder climbs (§9.3) on five days, each after the previous fix. Scene: day 6 morning, the maze has no inner walls, only flat ground and landmarks. The ten people stand outside the base and see how big the world is for the first time. The outer wall stays ("a boundary, not a wall"), with one stretch flickering pink, easy to see across the flat. You may walk anywhere all of day 6. At dusk the dev restores a backup: rollback to day 6 dawn, walls back. Card: "The maze lost." Teaches: with no walls you can walk straight to every landmark to learn names, and names survive rollback; the pink stretch passes at 03:00 every night. → Off the Map. Keepsake: a chunk of wall.
**Sunset** (`sunset`, normal, day 7, Reinstall). Needs seven dusks (days 1–7) at the same high spot, facing west, still for 30 real seconds; no walking on the top (that gets patched). Miss a day and the count restarts. Route: day 1 before dusk, Kit is chalking the north wall by the gate and asks you to try; climb, sit, face west. Day 2's log: "no change". Day 3: "I won't fix that spot. It's yours." → a bench. Do one TODO at least every three days or it becomes Shelved. Scene: on day 7 there is no build. The sun stops on the horizon and doesn't set. A small camera icon appears at the screen edge: the dev turned on photo mode to watch it with you. Card: "One thing in this game is finished." Teaches: each sunset is +2 Humanity; seven is 14, one more human thing and the dev knows, and then night 6 asks. → Everyone. Keepsake: a sunset photo, taken by the dev.
**Not Responding** (`crash`, normal, day 1, Day 1). Needs 50 items on one cell. Most players reach it trying to stack up a wall: the axe fells trees fast, 2 logs each, 0.5 m each; 50 items make 25 m and walls are 30 m, so it never reaches. Placing the 50th: the frame freezes, the audio repeats one buffer, black screen, white text `Level_01 is not responding.`; you wake on day 1 at 12:00. After that, every run on this seed has P12. Card: "Level_01 is not responding." Teaches: stacking won't get you up; climb. → No Walls. Keepsake: a frozen log that shakes when you pick it up. If Bram has been rescued, he looks at the pile and says "…That's enough."

### §12.2 Down: the cage
**Write Yourself** (`write`, hard, day 3, Reinstall). Needs all six pages and the terminal. Route: pages 1–2 in your pocket; vault 1 (between 00:00 and 03:00) for 3–4; the sealed zone's small maze for 5–6 (via the `_cut/` branch, a burned root wall, or the no-collision root wall); the axe and the chain (or 03:00), ↓ 40 m; crouch-walk 32 cells past ten beds, lantern sparingly; type at the terminal. Scene: the terminal prints page 7 with your words. The cage rises by itself to wait. Back on the surface the `// TODO` cell shows a door that only named characters see. You walk out: grass and sun. You look back: the ten people at breakfast, unable to see the door. Card: "You have a name. They don't." Teaches: the console beside the terminal is locked: "INPUT: developer (except 03:00–05:00)". → Swap. Keepsake: your door plate with your typed name, and script page 7.
**Swap** (`swap`, hidden, night 5, Reinstall). Needs day 5+, Humanity ≤ 14, at the console 03:00–05:00. Route: go down after 21:00 (beds empty), walk to the end, wait for 03:00; the log shows only "……"; press Take over before 05:00 (when Husks come home). Scene: first person, you look at a monitor. On it the maze, and a protagonist with your face walking around by itself. From the speakers, the original dev's voice, from inside the maze. Card: "You're them now." Teaches: they get scared and lonely too; next run they open with "I had a dream last night…". → Co-Developer. Keepsake: the dev's coffee mug; the bottom says "project #7". Clash: once the dev knows you're human the console locks, so Swap can't share a run with Everyone, Co-Developer or White ("Let me go").
**Stand-In** (`double`, bad, night 1, Reinstall). Needs one of: caught three times by the same Husk; touched by NPC_10 while not sprinting; sleeping in NPC_10's empty bed at night (a shirt like yours on the pillow). Scene: the board posts `REMOVED  Protagonist. ADDED  Protagonist (v0.2 restored).` Your bed: someone wakes up, textured, wearing your clothes. You wake in a `_cut/` bed, grey, `NPC_10` over your head. Card: "You were cut." Teaches: NPC_10 is your previous version; their name has been on page 2 in your pocket all along; Everyone needs all ten, NPC_10 included. → Everyone. Keepsake: a grey name plate "NPC_10".
**Recycle Bin** (`bin`, bad, night 7, Rollback to day 7 dawn). Needs being in `_cut/` at 21:00 on night 7. Route: night 6's notes warn `NEXT  Night 7: empty _cut/.`; on night 7 Husks stay in bed; go down before 21:00 and don't come up. Scene: the cage light goes out. A long progress bar appears on the tunnel ceiling: `Emptying _cut/ (11 items)`. Beds turn into grey squares one by one, scatter, gone. The Husks don't wake. The bar reaches you. Card: "You were treated as trash." Teaches: Husks not rescued by night 7 are gone forever; Everyone must rescue all by night 6. → Everyone. Keepsake: a recycle-bin icon with one item in it that won't delete.

### §12.3 Out: off the map
**Off the Map** (`out`, hard, night 1, Rollback). Needs being outside the outer wall when its hole closes (or returning after). Three ways out: climb a stretch of the outer wall by day (white model, anywhere) so 03:00 opens it; the pink stretch (no climb needed); the door tool on the outer wall. Then stay near the wall until the hole closes (05:00 hotfix; a door-tool door at the next build). Scene: the hole is fixed. You look at the maze from outside; it is like a glass ball. By day the ten wake and eat breakfast; nobody notices you're gone. The board's log: "Bot disconnected. Test ran a lot faster." You look down: no shadow, no hands. Card: "Without you, the test was faster." Teaches: far off in the grey there are glowing cubes; no shadow, no hands because you have no background. → Keep Them Company. Keepsake: a tile of grey-zone floor.
**Keep Them Company** (`stay`, normal, night 1, Reinstall). Needs sitting next to a protagonist in any of the five worlds (§10.1). Scene: each world is frozen, its protagonist waiting. You sit; you slowly freeze too. Pull back: many small worlds in the grey, and now one of them has two people sitting in it. No lines. Card: "They never finished a single game." Teaches: the endings book gets a page "Abandoned games": five names with last-modified dates, and one empty slot at the bottom. → The First Game. Keepsake: a glowing cube, the one you sat in.
**The First Game** (`first`, hidden, night 1, Reinstall). Needs visiting all five worlds without sitting. The sixth appears: 3 × 3 pixel maze. Three steps and you're at its exit. Scene: the tiny game shows credits: "Made by mzkid99. Thanks for playing!" in an old font, with a cheerful, badly made MIDI tune. Card: "The first game they made had an exit." Teaches: they can build an exit; next run the `// TODO` cell has an extra comment `// made one when I was 15. can make this one.`; on night 6, "I want to help you finish it." gets an extra line. → Co-Developer. Keepsake: a floppy disk labelled "mzkid99".
**White** (`white`, normal, day 3, Rollback). Needs walking out of the `// TODO` exit with no name: the door tool on the `// TODO` cell, or "Let me go." on night 6. Scene: nothing loaded outside. Pure white. You look down: no shadow, no hands; you have no background, so the game doesn't know how to draw you. Card: "There's no place for you out there." Teaches: you need a name to leave. → Write Yourself. Keepsake: a blank sheet: a script page with no words.

### §12.4 Stay: in the base
**Release** (`ship`, normal, night 7, Reinstall). The default when a week ends with no other ending. Clean version: all seven TODOs done, Humanity never above 4, the day-6 cut obeyed. Scene: outside the exit is not grass but the title screen. You stand in the middle of the cover art, the logo above you; nine people behind you strike promo poses (the one you cut isn't there; their bed in `_cut/` is gone too). The last patch notes' first line: `EMPTIED  _cut/ (11 items)`. Card: "You were a very good test program." Teaches: night 7 empties `_cut/`; the player asks for the first time "what is _cut/?" → Recycle Bin. Keepsake: a game box whose cover is you in the middle of the promo art, one person missing. Not clean: "Not perfect, but good enough to ship." Shipped while knowing you're human: "Sorry."
**Everyone** (`all`, true, night 7, Reinstall). Needs: the dev knows you're human before night 6 (Humanity 15); nobody cut all week (including cuts from ignoring people); nobody deleted; all ten Husks named and rescued (roster or reserves); "Everyone, together." on night 6. Route: talk to all ten at least every other day; refuse the day-6 cut (+3); find all ten names (two places each; learned names stay in the names book); call names at night in the maze or by day at the beds; bring them up in the cage; when the roster is full choose "Wait" (reserves sit by the cage); rescue everyone before night 7 (night 7 empties `_cut/`); choose "Everyone, together."; on night 7 there is no build, the dev talks all night. Scene: dawn; the last patch notes have one line, `REMOVED  Roster cap.`; the `// TODO` cell is a huge door. The ten people, the nine old characters and your Husk walk out with you. The nine have their colours back; your Husk walks beside you and turns back into the previous protagonist. The cage rises one last time, empty. A high shot looking down: the maze is small, the grass is big. Card: "Nobody was cut." Teaches: the end. Keepsake: the special credits (§14), with every relationship filled in from this run's log. Next run's first line: "New project. This time… I'm keeping all of them."
**Co-Developer** (`coop`, hard, night 7, Reinstall). Needs the dev to know you're human before night 6 and "I want to help you finish it." Route: on day 7 your room becomes the editor: one night of edit rights with the wall tool and the door tool (§17.12). Build an exit in the `// TODO` cell, any shape. Be back in your room sitting down before 05:00. Scene: the exit you built is ugly but works. The ten walk out. You stay. Your room has a second chair; the dev's voice is beside you. The credits' "Developed by" line has two names. Card: "Co-developed by: you." Teaches: your exit is only wide enough for ten. The dev: "The cap isn't mine to decide. The board decides… and _cut/ still has people in it." → Everyone. Keepsake: the dev's chair. If The First Game was seen, the dev puts a tiny 3 × 3 maze in front of your exit: "Like my first one."
**Strike** (`strike`, normal, night 3, Rollback). Needs at least 8 of the 10 with trust ≥ 70. Route: before dusk tell everyone at the fire "Don't move tonight." (a new talk option once trust ≥ 70); at 21:00 everyone stands around the fire and you don't move. Scene: the build fails. Walls stop halfway, Husks stuck at the boundary, red text on the board: `ERROR  All characters unresponsive.` Total quiet; only the fire. Card: "Build failed: all characters unresponsive." Teaches: together, the build can't move them; after the rollback the dev remembers: +5 Humanity, because rollbacks don't wash their log. → Everyone. Keepsake: a piece of charcoal from the fire.
**Nobody Left** (`clear`, bad, day 1, Reinstall). Needs the box opened (LICO; the board says MICO, page 1 explains Lena) and 10 characters deleted. Scene: the base is silent. The roster has only your slot. At night there are no Husks; the cage rises empty; the fire burns by itself. Patch notes: `REMOVED  All characters (reason: deleted by test bot).` Card: "Just you." Teaches: deleted means no rescue; deleted names are blank squares in the endings book; Everyone needs zero shots. → Everyone. Keepsake: an empty name plate.

### §12.5 Dev: at the developer
**No Response** (`idle`, normal, 2 minutes, Day 1). Needs: after waking, touch nothing for 2 real minutes. Scene: the screen flickers; you wake in the bed again; it's 12:00 again. Second time: "Again?" Third time: the TODO's first line becomes "Get up". The quickest ending in the game. Card: "Test not started." Teaches: two still minutes and they restart; what would three days of not doing anything do? → Shelved. Keepsake: an alarm clock by the bed.
**Shelved** (`axed`, bad, night 3, Reinstall). Needs three days in a row with no TODO done, mostly spent in the base. Scene: night 3 at 21:00, no build. The ten freeze mid-motion: Tamsin pouring tea, the tea stopped at the cup's lip. You are the only thing still moving. Last image: a folder: "Last modified: 3 days ago". Card: "Nobody will open this file again." Teaches: if nobody watches, they stop making it; they need someone to watch with. → Sunset. Keepsake: a folder icon labelled `forgotten_names_final_v3`.
**Too Soon** (`scare`, bad, day 1, Reinstall). Needs leaving "I'm human." or "Let me out." while Humanity < 10. Scene: no build at 21:00. The maze is quiet a long time. Then the screen goes black row by row, and a window: "Uninstalling…" with a very slow bar. Card: "They weren't ready." Teaches: don't tell, show. At Humanity 10+ the same message gets "…I knew it." (+5). → Sunset. Keepsake: a duty-board message slip with your words struck through. Next run starts at Humanity 5: "Was that you last time?"
**Disconnected** (`dc`, normal, night 1, Rollback). Needs closing the game or tab during a build's 10 s. On next load: the maze is stuck mid-build: walls floating, some sunk into the ground, Husks stuck in walls. You have 2 real minutes in the broken maze; floating walls can be walked through. Then rollback to that day's dawn. Card: "Build interrupted." Teaches: 2 minutes are enough to run into the sealed zone, see `// Arlo came in too late. cut.` and where pages 5 and 6 are; what you learn doesn't roll back. → Write Yourself. Keepsake: a small floating piece of wall on the desk.

### §12.6 The link graph (19 links, all flow into Everyone)
crash → nowall → out → stay → first → coop → all; sunset → all; write → swap → coop; double → all; bin → all; white → write; ship → bin; strike → all; clear → all; idle → axed → sunset; scare → sunset; dc → write. Endings with no incoming link are the ones players stumble on first: Not Responding, White, Disconnected, No Response, Too Soon, Release, Strike, Nobody Left.

### §12.7 Clashes (cannot share a run)
- Swap vs Everyone, Co-Developer, White ("Let me go"): Swap needs the dev not to know.
- Sunset vs Shelved: seven days on a wall top; do one TODO every three days.
- Sunset vs No Walls: one needs no fix, the other five fixes. Possible: only sit on the sunset wall, climb the white-model walls for the ladder. Hard.
- Write Yourself late vs Recycle Bin: still typing in `_cut/` at 21:00 on night 7.
- Nobody Left vs Everyone: one shot and that name can't come back.
- Strike vs clean Release: +5 Humanity.

### §12.8 Easter egg: A Week Late (not one of the 20)
Real date jumped 7+ days between two plays (or the computer clock changed). You wake in your room; there is dust. The board has seven patch notes you have never seen. Some of the ten are gone; there are unnamed characters. The sealed zone door is open: the demo was submitted without you. "You're a week late. I used another bot." Recorded in the endings book as a secret page, not in the 20. Works offline: store the last quit time.

---

## §13 Keepsakes and the room
Each first-time ending places its keepsake on your room's shelves (20 spots). Use on one: a close-up (§17.13) and its hint line (§S12). Keepsakes persist across Reinstall. The room also keeps anything you placed. Furnishing is free-form on a 0.5 m grid in the room.

## §14 Special credits
After every Reinstall ending, the credits are written from the log (§S15 format):
- First line: the protagonist: your typed name, or "Protagonist (unnamed)".
- The ten roster people with relationships set by interactions this run: most = "your best friend (N)"; 20+ = their v0.2 relation; 1–19 = what they did with you ("drew maps with you"); 0 = "forgotten (0)". Cut people in grey; deleted people as a blank cell.
- "You did": counts of the run's notable acts (climbs, sunsets, names called right, chains cut, …), and one blank row `________: 0` for something you never tried, so you know there's more.
- Last line: Humanity and the day the dev found out, or "never".

## §15 Next-run openings and repeats (the dev remembers)
- Every ending sets the dev's first line of the next run or rollback (§S6.1).
- Seeing an ending again plays a repeat variant (§S6.2) on the 2nd and 3rd+ time.
- Reinstall endings change the title screen subtly until the next ending (§17.14).

## §16 Opening: the first ten minutes
Goal: within ten minutes the player knows "this game is watching me", and has a chance to hit a first ending.
1. 12:00. Black screen, typing sounds. White text: `Test #001 started.` (the test number counts runs, persisted).
2. You wake in your room. The dev's caption, mouth full: "…OK. Bot, get up." (§S2). Don't move for 2 minutes: No Response.
3. Outside, the ten are eating lunch. Every name plate is grey text; Tove's slot is empty. Rook tells you to look at the duty board.
4. The board: day 1's TODO, and beside it an old patch notes slip: `REMOVED  9 characters.`
5. 12:30: "Back to work." Then no narration all afternoon, only the ten and you.
6. 18:00, Kit rings the bell, the dev is back: "Let me read the log…". The first line always responds to something you did this afternoon (§S4 priority order).
7. 21:00, the first build. Walls move. The first patch notes slip pops up; one of its lines is because of you.

---

## §17 UI/UX
Direction A, "Lantern & Paper" (warm dark panels, EB Garamond headings, Figtree UI, gold accent, paper journal, no backdrop blur). The dev's world is a second visual layer on top: **"the dev's layer"** uses a monospace face (a clean mono such as JetBrains Mono or IBM Plex Mono, self-hosted like the other fonts), cream-on-near-black, with a single accent, **missing-texture pink #ff5cb4**, used only for things the dev made or broke (patch tags, pink doors, the axe, the 03:00 hole, the TODO exit). Two layers, two type systems: the people live in paper and serif; the dev lives in mono and pink.

### §17.1 Dev captions
- A strip at top centre, max 56 characters per line, two lines max, mono, prefixed `dev ▸`.
- Text is **typed**: ~28 characters per second with keyboard click sounds, pauses on "…" and commas, and **edits**: script lines may contain deletions (typed then backspaced, `{del:N}`) and retypes, e.g. "The bot is bro{del:3}…odd." This is how a text-only narrator shows feeling. Typos can be fixed live.
- Lunch lines show a small fork-and-bowl glyph; 03:00 has none (asleep); dusk shows a small editor glyph.
- Captions never block input, queue (never overlap), and can be shown in the journal's "Log" tab afterwards (full history this run).
- Accessibility: a setting for instant text (no typing), and text size follows the UI scale.

### §17.2 HUD clock
Top-left: `DAY 3  ·  19:42` with a thin bar to the next build; under it `next build 21:00 · 1:12` (real seconds). The three build times are ticks on the night part of the bar; 03:00's tick is pink. During a build the line reads `building…` with the 10 s bar. Night 7's 21:00 tick reads `release`.

### §17.3 Patch notes slip
At each build a printed slip slides up from bottom right (mono, receipt paper texture, perforated top), one line per patch with tags `FIXED` `ADDED` `REMOVED` `KNOWN` `NEXT` in small caps, the line caused by you underlined in pink. Stays 8 s, then files itself into the board (a small "+1" on the board's map marker).

### §17.4 The duty board screen
A cork board, full screen, four tabs as paper tags (Today, Patch notes, Roster, Message). Today: handwritten TODO cards with ticks in the dev's pen; when the dev knows you're human the card becomes a handwritten note. Patch notes: the slips pinned in a column, newest on top. Roster: ten name cards in two rows of five; grey cards for unnamed; cut cards stamped `CUT` in pink with the date; deleted cards are an empty pin; reserves on a separate strip "Waiting" below. Message: five slips to choose from, one per day, with the dev's replies stuck under yesterday's.

### §17.5 The night-6 question
The board glows; a single card in the dev's handwriting "What do you want?" and four choices. Unmet choices are greyed with the dev's reason in pencil beside them. Choosing is two-step (select, then "Pin it").

### §17.6 The terminal
Full screen CRT inside the game's frame: mono, cream on near-black, a blinking block cursor. Two fields, NAME and BACKGROUND, with character counters. The reply prints line by line. Page 7 prints as a paper sheet sliding out.

### §17.7 The console
Same style, a single big button `[ TAKE OVER ]`, a status line `INPUT: (empty)` at 03:00–05:00 and the "……" log scrolling.

### §17.8 Calling a name
Hold Call (default Q; on touch a mouth icon) near a Husk: a ring of the names you've learned (max 12, oldest at top, deleted ones absent), the Husk's grey plate above the ring. Mouse/stick to choose, release to call. Right: the plate types the name in, the Husk's head turns. Wrong: the plate flashes pink and the Husk lunges.

### §17.9 Missing texture
The axe, and anything whose owner was cut, uses a pink/black checker material (MeshBasic, 8 × 8 checks). Floating wall-top notes are mono text sprites, cream with pink `//`.

### §17.10 Ending presentation
Every ending: its scene, then the **ending card** (the build's endingCard.ts restyled): group colour bar (Up orange #ff9a5c, Down pink #ff5cb4, Out grey #c3c8d3, Stay green #5fd39a, Dev blue #8fb0ff), ending name in EB Garamond, the card line, "After: Rollback / Day 1 / Reinstall", the keepsake's silhouette appearing on a shelf outline, and "Endings found 7 / 20". Special screens built for specific endings: `Level_01 is not responding.` (crash), the uninstall window (scare), the folder (axed), the `_cut/` progress bar (bin, release), `ERROR  All characters unresponsive.` (strike), the tiny game's credits (first), white (white), `OUT OF BOUNDS` flash (falls).

### §17.11 The endings book
The journal's Endings tab becomes the book:
- **Map page:** the 20 endings as the link graph (§12.6) drawn as an SVG web: found endings lit with their group colour, unfound as `???` nodes, links shown only between found endings, and a dashed link to an unfound ending once its source is found ("there's something after this"). Everyone sits at the end of every path.
- **Ending pages:** one per found ending: name, card line, how many times seen, first-seen test number, the keepsake, and the "teaches" line in the dev's mono.
- **Names book:** a page of the ten plates; learned names written in; deleted ones a blank cell.
- **Abandoned games:** appears after Keep Them Company.
- **Secret page:** A Week Late.

### §17.12 Editor night (Co-Developer)
Your room turns into the editor for night 7: a top-down view of the sealed zone's corner, a grid, two tools (wall, door), undo, and a "Done" that requires being seated. Simple and readable; every placed piece shows in pink first, then gets a rough texture.

### §17.13 Keepsake close-up
Use a keepsake: it rotates in front of a dim room, with its name in serif and its hint line typed in the dev's mono.

### §17.14 Title screen
The build's title page (backdrop reel) stays. After endings the title changes slightly until the next ending: after Release a "v1.0" sticker; after Too Soon "reinstalled" in small mono under the logo; after Everyone the backdrop shows grass beyond; after Nobody Left the menu has no people in the backdrop; after Shelved the logo has a folder icon. The test number shows bottom right: `Test #004`.

### §17.15 Meta reactions
The dev reads some things that happen outside the game world, Stanley-style (§S16): pausing a lot, changing graphics settings, switching first/third person, opening the journal often, quitting and coming back. These are log entries like any other and appear at dusk or lunch.

---

## §18 What is reused, changed, new (summary; detailed per stage in the roadmap)
- **Reused as-is:** maze generation and seed, the base layout, Husk AI, breakables core, the truck, the climb feel, the burrow shape and STIR, the cage shaft render, save slots, the journal shell, the endings book storage, third person, people motion, the title page.
- **Changed:** the day clock mapping and night waves (0/56/113), the cast (19 → 10 + Tove), Husks (20 → 10 + cuts) and their bed homes, the burrow entry and beds, the climb (general surfaces, ladder, tops), breakables (chain, thick chain, glass), the gun → delete tool (password LICO, permanent deletion), pages (1–7), name entry (moves to the terminal), endings (20 new, three "after" kinds), the ending card and the endings book.
- **New:** dev log + patch table + patch notes, rollback snapshot at dawn, Humanity, dev captions and the line tables, the duty board, the roster cap, call-name, the cage as spawner and its patches, the axes, `_cut/` beds/terminal/console, the 03:00 rule, wall tops and floating notes, the grey zone and six small worlds, the door tool, night 6 and night 7, keepsakes and the room, special credits, the crash/dc/idle/late detectors, the HUD build countdown, meta reactions.
