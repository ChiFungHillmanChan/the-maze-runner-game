# Shiftwall: the living maze (design)

Date: 2026-11-26
Folder: `~/Desktop/maze-runner`
Builds on: `2026-11-25-maze-runner-design.md`, `2026-11-25-endless-overtime-design.md`, `2026-11-25-touch-pen-scream-design.md`.
This design **supersedes** the 7-day week, overtime and the solo framing in those documents. Everything not changed here (hiding on a 12 s breath, the lantern, Husk senses, the journal pen, touch play, graphics tiers, seeded generation) carries over.

Marks used below: **(user)** is a decision the user made in the brainstorm. *(my call)* is mine and can be revisited.

## 1. Intent

Today Shiftwall is a solo survival puzzle: wake in the Yard, find six pages, escape. The user wants it to become a **big story game set in a living community** (user):

- You arrive in a cage with no memory. You don't know who you are or where you are.
- You are not alone. The base is home to people who each have a job and a personality. Some help, some ignore you, some are hiding something.
- You earn your way into the maze. Missions set off by time and by events unlock the map, a part of the maze no runner has reached, and finally the exit.
- There is no day limit. The game ends only with the **final run**: once you have found the exit and the code, the gates do not close that dusk and everyone runs for it.

**Who it is for (user):** anyone interested. The user will deploy it online when this is done. So it needs a real first hour that teaches the game, saves that survive many sessions, and good performance on the devices people bring (desktop and touch, as today).

**Length (user):** about **10 hours** for a fast player and **24–48 hours** for someone who does everything.

**Shape (user picked option C):** a hand-written story spine of about 12 missions in four acts, a short personal story for each of about 14 NPCs, and daily systems (duties, meals, trust, runner runs, the nightly shift, the cage) that fill the days between.

## 2. Goals, non-goals, anti-goals

**Goals**
- A world 5× larger along each side, with walls 3× taller (user).
- A base big enough to live in: fields, a forest, huts, workplaces.
- About 14 named NPCs with jobs, daily routines, written conversations, trust, and a personal story each.
- In-engine short movies (cutscenes) for the key moments, all skippable.
- A story spine that a fast player finishes in about 10 hours, with every beat the user asked for (§7).
- A map that is earned: none until you are a runner, then the runners' map of zones A–F and their schedule (user).
- Endless days: the gates close every night until the final run (user).

**Non-goals (this design)**
- AI-generated NPC chat. Conversations are written (user: "written for now"). Dialogue lives in data files so AI chat can be added later without redoing the story.
- Voice acting. Dialogue is subtitled text; sound stays synthesised.
- Multiplayer.
- General combat. There is one prepared way to kill a Husk (§7.4), not a combat system.
- Deployment. It comes after this work, as a separate step.

**Anti-goals** (failure even if it technically works)
- **Recreating the Maze Runner IP.** The base rule from the first design stands and gets stricter now that there is a community and a story. None of its names, places, slang or job titles: no Glade, Gladers, Grievers, WICKED/WCKD, the Box, Greenie, Keepers, Med-jacks, Homestead, Map Room, the Changing, Griever serum, and no character name from the books or films (Thomas, Minho, Newt, Alby, Gally, Chuck, Teresa, Frypan, Winston, Zart, Ben and the rest). No scene restaged from the films or books. In particular:
  - Not **slipping through the closing doors** to save someone. The rescue (§7.3) starts inside the maze, on your run.
  - Not **crushing a monster between closing walls**. The Husk kill is a fire trap (§7.4).
  - Not **the exit being where the monsters come from**. The exit is behind a door that a Husk's core opens (§7.4).
  - Not a lab, an organisation or a "it was all a test" reveal at the end.
  - The cast is mixed, not all boys.
  - Not **faces peering down into the lift** as it opens. Our hatch opens on empty sky and you climb out alone (§7, beat 2).
  - Not **tying a hurt friend up in the wall ivy** for the night. Ivo goes into an old runners' cache (§7, beat 8).
  - Not **monsters storming the base** because the doors stayed open. In the final run the community jams the gates open on purpose and the danger is in the maze (§7, beat 14).
  The mechanics (an amnesiac arrival, jobs, runners, a shifting maze, a community with rules) are genre conventions and fine.
  **Who decides:** every beat the user asked for by name stays. Its staging is ours, and every line is written fresh. The restagings above are *(my call)*, made while the user was away; the user may revisit them (§17).
- **Grind.** Days between story beats must have something worth doing. If a fast player spends a day with nothing new to do, the pacing is wrong.
- **Losing hours of play.** Death never costs more than one in-game day. A browser clearing its storage must not silently wipe a 20-hour save (§10).
- **An unwinnable run.** No layout, death or choice makes the exit or a needed page permanently unreachable.
- **Stutter.** Below 60 fps on the user's M5 Mac in Chrome, or below a steady 30 fps on a recent phone on the Low tier.

## 3. Constraints

- **Engine:** stays Three.js + TypeScript + Vite, tests in Vitest (user picked approach A, §4).
- **Core stays pure and seeded:** `src/core/**` has no `three` and no DOM, randomness only through `rngFor`. The same seed gives the same maze, shifts, placements, schedule and story choices of the generator.
- **People are CC0 animated character models** (user). Everything else (maze, Husks, props, base buildings) stays built in code. A `CREDITS.md` lists every CC0 source.
- **Dialogue is written** and lives in data files, one per NPC (user).
- **Touch play stays.** Every new action has a touch control; landscape only, as today.
- **Static hosting.** No server is needed to play (follows from written dialogue).

## 4. Approaches

| Approach | Trade-off | Verdict |
|---|---|---|
| **A. Grow the current game** | Keeps the tested seeded core (maze generation, shift walls, Husk AI, hiding, saves; 492 tests) and adds a chunked world, characters, a cutscene player, dialogue, a story tracker and NPC routines. Reuses the most and still runs in any browser, phones included. Things an engine gives for free (animation blending, navigation, a cutscene timeline) are built in code. | **Picked (user).** |
| B. Rewrite in Godot 4 | An editor, animation tools, navigation and a cutscene timeline built in. Throws away 10k lines and the tests; the web export is heavier and weaker on phones; tuning happens in an editor I can't see. | Rejected. |
| C. A fresh Three.js codebase reusing only the core | Cleaner structure. Rebuilds input, touch, HUD, sound and saves before anything new appears. | Rejected. |

**The people:** CC0 animated character models (for example a Quaternius pack) instead of characters built in code, so the NPCs and cutscenes have proper animation and faces. The README's "no asset files" line goes; the download grows by a few MB. **Picked (user).**

## 5. The world

### 5.1 Scale (user: 5× along each side, walls 3× taller)

| | Today | New |
|---|---|---|
| Maze grid | 31 × 31 cells, 124 m | **155 × 155 cells, 620 m** (25× the cells) |
| Base (the Yard) | 7 × 7 cells, 28 m | **35 × 35 cells, 140 m**, centred |
| Wall height | 10 m | **30 m** |
| Cell size | 4 m | 4 m (unchanged) |

- A run from the base gate to the outer wall is about 60 cells of winding corridor, about 3 minutes at a walk. A runner's day covers one or two zones and back.
- 30 m walls mean sunlight reaches the corridor floors only around midday. Mornings and evenings in the maze are dim; that is intended.
- The renderer draws the world in **chunks** so walls off screen cost nothing; three.js does not cull inside one instanced mesh. Chunk size and draw distance are the builder's.

### 5.2 Zones A–F and the sealed zone (user: zones A to F)

- The maze around the base is divided into **six zones, A to F**, each a 60° wedge clockwise from north. They replace today's eight sectors. Each zone keeps today's idea of a sector: its own wall tint, moss colour, and landmarks. With 25× the cells, each zone gets **three landmarks** *(my call)* so hints and directions still work.
- **The sealed zone** is a seventh region, a block of about 20 × 20 cells at the outer edge, reached through one door, the **core door**. No runner has ever been inside (user: "a place that runner never reach"). The exit is in it. Until the door opens, the sealed zone is not part of the reachable maze: the connectivity rule (every non-vault cell reachable from the gates) applies to it only after it opens. *(my call: placement, size and the door)*

### 5.3 The base

140 m across, walled on all four sides by the maze's 30 m walls, with four gates (N, E, S, W) as today. It holds *(my call, the layout is the builder's)*:

- **The cage lift** at the centre: a hatch in the ground over a shaft. You arrive in it, supplies arrive in it.
- **Fields** (crops in rows), an **animal pen**, and a **forest** in one corner (trees to cut, resin to tap).
- **The cookhouse**, the **healer's house**, the **workshop** (builder), the **Chart House** (where the runners keep the map), the **bell tower** (lookout), **sleeping huts**, and the **campfire**.
- Paths between them, worn into the grass by the NPCs' routines.

The base stays safe at night while the gates are closed: Husks never enter it, as today.

### 5.4 The clock (user: 10 minutes of daytime; sleep only after the gates close, the maze has moved, and the Husks have screamed)

| Phase | Length | What happens |
|---|---|---|
| Day | 10:00 | Gates open. Duties, runs, missions. |
| Dusk | 1:00 | The bell (lookout) and horn. Runners come home. The gates close over the last 15 s. |
| Night | 2:30 | **Wave 1 at t 0, the big shift:** every zone that moves tonight grinds into place, about 10 s, loud even inside the base. **The Husks scream** at about t 12 s, once the wave is done. **Sleep unlocks** after the scream. Waves 2 and 3 (about t 75 and t 135) are small settling moves that only matter to someone outside. |
| Dawn | 0:15 | Light returns, Husks retreat, gates open. |

- *(my call)* Moving the big shift to the start of night is what lets "gates shut, maze moves, Husks scream, then sleep" happen in the first 15 seconds of night. When you sleep, waves 2 and 3 still happen; they are applied under the fade.
- A cycle when you sleep is about 11.5 minutes, so a 10-hour playthrough is about 50 in-game days.
- **No week, no overtime (user).** The gates close every night, forever, until the final run. Every overtime rule (gates failing on day 8, no sleep, a catch ending the run) is removed.
- Which zones move each night, and which corridors lock or unlock, comes from a **seeded schedule** known a day ahead (§8.3).

## 6. People

### 6.1 Duties (user: runner, farmer, healer, and more)

| Duty | Who | What it is in play |
|---|---|---|
| Runner | Mara and the runners | Runs an assigned zone each day and re-charts it. The player's path (§7). |
| Farmer | Bram | Till, plant, water, harvest. Crops grow over days. |
| Woodcutter | Bram | Fell trees in the base forest, split logs, tap resin. |
| Cook | Tamsin | Turns crops and meat into meals. |
| Healer | Juno | Treats the injured: bandaging, fetching herbs. |
| Builder | Ewan | Repairs, tools, and the fire trap. |
| Herder | Fen | Feeds the animals, mends the pen. |
| Lookout | Kit | Rings the dusk bell, watches the gates, sees who comes back late. |
| Chartmaker | Pell | Keeps the runners' map in the Chart House and the zone schedule. |

- Each duty is a short, tactile task, 1–3 minutes, with a clear prompt: hold to chop, tap in rhythm to till, carry to deliver *(my call; exact mini-tasks are the builder's)*.
- **Act 1:** each morning the duty board gives you a duty. **From Act 2:** you are a runner; other duties become optional, done for trust, meals and side stories.

### 6.2 The cast

16 at the start, plus arrivals by cage later (§6.6). With the player there are five runners for the six zones, so one zone each day goes unrun and stays faded on the map. Names are original *(my call; the writer may rename any of them)*. The user's NPC behaviours are marked.

| Name | Duty | Personality and special |
|---|---|---|
| **Rook** | Leader | Greets you out of the cage, gives the tour and the three rules. Fair, tired, carries the base. |
| **Mara** | Lead runner | Gives the runner test, takes you on your first run. Blunt; respects only speed and nerve. |
| **Ivo** | Runner | Warm, reckless. The runner you can save (§7, beat 8). |
| **Cass** | Runner | Quiet, steady, the best at reading the walls. Runs the far zones. |
| **Oren** | Runner | Proud, competitive, sore that a newcomer got into the runners so fast. Comes round if you beat his time. |
| **Pell** | Chartmaker | Precise, anxious. Hands you the map and its schedule. |
| **Juno** | Healer | Calm. Will help if you help her first: herbs, water (user: "some are willing to help, but you need to do something first"). |
| **Bram** | Farmer and woodcutter | Friendly, talks while he works. Trust comes from working beside him. |
| **Tamsin** | Cook | Trades gossip for help in the kitchen. Knows who eats with whom. |
| **Ewan** | Builder | Practical, few words. Makes your tools and, later, the fire trap. |
| **Fen** | Herder | Dislikes newcomers until you help with the animals. |
| **Kit** | Lookout | Sharp eyes. Tells you who came back late, and sees the whisperers meet. |
| **Sol** | none | **Never talks to anyone** and ignores you (user). Opens up only after the rescue (§7.3), as the key witness to where the old pages went. |
| **Dace, Lio, Wren** | Various | **The whisperers** (user): they huddle and talk low at set times; when you come near they break apart and walk off. They are hiding pages they found (§7.5). |

### 6.3 Routines

- Every NPC has a daily schedule: wake, their duty place, meals at the cookhouse, the evening fire, sleep in their hut. Runners leave through the gates at dawn and come home before dusk.
- The whisperers' meetings are on their schedule, in places with cover nearby (the forest edge, behind the workshop, between the crop rows).
- NPCs walk between places on a walk graph of the base. Inside the maze, runner NPCs follow a route through their zone. Off-screen NPCs need only be cheap and plausible; when the player is near, they are fully animated *(my call; the method is the builder's)*.

### 6.4 Conversations (user: written)

- Walk up and press Use (E or the touch button) to talk. Conversations are written lines with two to four reply choices.
- What an NPC says depends on trust, the story act, the day, and what you have done (helped with their duty, been caught spying, the rescue).
- Each NPC has: an intro, lines for each trust level, a personal story of 3–4 steps, and short everyday lines that change with the day.
- **Ignoring NPCs (user):** Sol gives no reply at all until the rescue; a whisperer caught mid-meeting gives a curt line and walks off.

### 6.5 Trust

- Each NPC has a trust value. It goes up when you work their duty with them, help in their personal story, bring them a meal, and for big moments (the rescue). It goes down when they catch you spying, when you break a base rule in front of them, or when you abandon Ivo.
- Trust unlocks each NPC's special: a tool, a piece of gossip, a page hint, a map stage, a route.
- **Trust decides the ending:** in the final run, NPCs whose trust is high enough come with you. The rest stay behind (§7.6).

### 6.6 The cage

- Every 7 days the cage comes up with supplies: seeds, tools, cloth *(my call)*.
- Twice in a playthrough, around days 18 and 34, it brings a **new arrival** *(my call)*. You are the one who greets them now: a role reversal, and two more NPCs with their own short stories.

### 6.7 Meals and stamina

- A meal at the cookhouse gives a stamina bonus for the next day: a longer sprint *(my call)*. There is no hunger meter and no starvation. Cooking and farming matter because runners need the bonus, not because the player dies without it.

### 6.8 Crouch

- New: **crouch** (C on desktop, a touch button). Slower and quieter, and it lowers you behind crops and fences. It is how you get near the whisperers unseen, and it also lowers your noise in the maze *(my call)*.

## 7. The story spine

Days are for a fast player. A mission becomes available when its day window opens and its prerequisites are done; a later window never closes on you.

### Act 1: Newcomer (days 1–8)

1. **Trailer (user).** A 10-second skippable short movie: darkness, chains grinding, a cage rising through a shaft, flickering light, your breathing. You know nothing. It ends as the hatch opens above you.
2. **Arrival (user).** The cage stops; the hatch above it slides open on empty sky. No one is there. You climb out alone onto the grass. Across the base, people stand watching from a distance with tools in their hands, until Rook puts his down and walks over. The tour (user): what this place is, what you can do, which places in the base you can explore. Then **the three rules** (user):
   1. Be friendly to each other.
   2. Everyone has a duty. Be part of the team and work.
   3. **Never go out into the maze.**
3. **The first night (user).** At the first nightfall the scream plays. A short scene: everyone freezes, then Mara explains: those are **Husks**, they live in the maze, they only come out at night, and anyone trapped out there dies. That is why you never go in.
4. **Earn your place.** Days of duties: farming, cutting wood, cooking, helping Juno. Trust grows. **Every time you try to walk out of a gate (user),** a short scene plays: two NPCs step in front of you and turn you back. There are several versions so it doesn't repeat word for word.
5. **The runner test (user), around day 6.** Mara sets a course in the base: a sprint along the wall, timed. You must finish it to be allowed into the maze.
   **Your name (user):** you don't know your name until you hit a wall while sprinting. On the test's last stretch you slam into the wall at full speed. A short movie: a memory flash, your name comes back, and every NPC welcomes you by name. The name moment can also happen earlier, the first time you sprint into any wall in the base. *(my call: you type your own name during the flash, with a suggestion filled in.)*

### Act 2: Runner (days 8–20)

6. **First run.** Mara takes you into zone A. **Your mini map unlocks (user)**, and Pell shows you the Chart House board (§8).
7. **Runner days.** Each morning Pell assigns a zone; you run it and re-chart what moved overnight. Mara, Ivo, Cass and Oren chart four of the others; one zone each day goes unrun.
8. **The rescue (user), around day 15.** On your run, late in the afternoon, you find Ivo hurt, pinned by fallen stone, unable to run. A short movie, then a choice: **help him or leave him**.
   - **Help:** you can't both get back before the gates close. Ivo knows of an old runners' **cache** nearby: a dead end with a stone slab that can be dragged across it. You get him there, at half speed with him leaning on you, before dark *(my call)*. The cache holds one person. Then you have the night alone (user: "they now have to hide themselves or run"): hide, or run, and keep the Husks away from the cache, because noise near it draws them to him. Get him home at dawn and trust jumps across the base; Sol starts talking to you; Ivo shares the runners' **schedule secret** (map stage 2, §8).
   - If a Husk reaches the cache while you are far away, Ivo is lost, and the scene at dawn shows the open slab *(my call)*.
   - **Leave:** you get home. Ivo is lost for good. Some NPCs' trust drops; Sol stays silent; the schedule comes from Pell later and with less (§8).
   - If you die during the rescue night, you wake at that morning's save and can choose again.

### Act 3: The sealed zone (days 20–40)

9. **The whisperers.** Kit has seen them meet. Sneak close (crouch, cover) to overhear them; each overheard fragment goes into the journal. The fragments point past zones A–F, to the sealed zone and its core door, and to the fact that they are hiding something.
10. **Getting ready.** The core door has an empty socket the shape of a Husk's glowing core. Husks are root and stone, and root burns. Bram taps resin; Ewan builds a fire trap and a firebrand. *(my call: the method)*
11. **Kill a Husk (user).** A night mission: set the trap in a dead end, lure a Husk into it with noise, light it. It burns; its core falls loose. Carry the core to the socket. The core door opens and **the sealed zone** joins the maze (map stage 3, §8). This is the only way to kill a Husk; more traps can be built later at the same cost, if a player wants them.
12. **The code.** The exit door is in the sealed zone, with today's 6-glyph panel. The six pages: two hidden by the whisperers (earn their trust, or catch them out with what you overheard and what Sol tells you), two in vaults that open on scheduled nights, two in the sealed zone. *(my call: the split)*

### Act 4: The final run (day 40+)

13. **The council.** Once you have found the exit and hold all six glyphs, you tell Rook. A council scene. You choose the evening. *(my call: the player picks when, so they can prepare.)*
14. **The final run (user).** That dusk the gates don't close: the community jams them open with timber from the forest, because the exit door only answers at night *(my call: the reason)*. The night is held: no dawn comes until the run ends, so there is no clock to beat *(my call)*.
    - **Played live** *(my call)*: everyone whose trust is high enough follows you as a **column**, walking your own path a few steps behind you at your speed. They need no AI of their own in the maze.
    - The Husks hunt the column. A Husk that reaches the column takes the person at the back, with a short scream and no movie. Firebrands, made by Ewan before the run, drive a Husk back for a few seconds when you swing one at it.
    - Reaching the door, you enter the code on the panel with Husks closing in. Wrong glyphs cost time.
    - **Failing:** only your death fails the run. You wake on the evening of the council, before the gates were jammed, and can try again.
15. **Ending.** The door opens. The ending scene shows who made it out with you, who stayed behind, and who was lost. What lies beyond the door is the writer's call, within the anti-goals (no lab, no organisation, no test reveal).

**Missions are set off by time and events (user).** Each mission has a day window and prerequisites. Story moments also need the place to be right (the rescue only on your run, the council only in the base).

## 8. The map (user: no map until you are a runner)

**Before the runner test there is no map at all.** The journal has Pages and Code tabs; the Map tab is locked (user).

The runners already have a full map of zones A–F, but not the exit (user). You earn it in stages:

| Stage | Unlocked by | What the map shows |
|---|---|---|
| 1 | Passing the runner test | The **mini map** (on the HUD) and the journal map: the runners' map of zones A–F as it was last charted. Cells in zones that moved since they were last charted are drawn faded, as today's map memory does. |
| 2 | The rescue, or from Pell around day 22 (by trust) if you left Ivo | **The forecast panel:** which zones move, and which corridors lock and unlock, for tomorrow and the two nights after (user: "how it changes, what it locks and unlocks the next day"). Ivo's secret is that the moves follow a rota you can read ahead; before it, you only know tonight. |
| 3 | Opening the core door | The sealed zone appears on the map, uncharted; you chart it yourself. |

- **Charting:** a cell is re-charted when you see it (as today), or when a runner NPC who ran that zone comes home at dusk and updates the Chart House. A runner who dies doesn't chart.
- **What everyone knows (stage 1):** the Chart House board, which Pell updates every dusk, shows **tonight's** moving zones and locked corridors, and **the vault nights**. That is common knowledge in the base, so a stage-1 runner can still plan vault runs. The page hints that name vault nights stay.
- **The schedule (§5.4)** is a seeded rota: each night two or three zones move, and some corridors between zones lock for a day.
- **A corridor lock** *(my call)* is a **border passage**, one of the few open edges between two neighbouring zones, closed by a shift wall that slides across it at nightfall and stays until the next nightfall. A locked passage has a carved bar mark on both faces, so it reads as a lock and not an ordinary wall. **The connectivity rule still holds:** every cell of zones A–F stays reachable from the gates while a passage is locked. A lock never cuts anything off; it forces a detour, through another zone or back through the base. Over 155 cells and a 10-minute day, that detour is what makes the forecast worth having. Vaults and the sealed zone keep their own exceptions.
- The journal pen (map marks) carries over.

## 9. Death and danger

- **The player:** a Husk catch, or being sealed in a vault, is death. You wake at the **last dawn save**, so you lose at most one day *(my call; proposed in the brainstorm and not objected to)*. There is no other loss.
- **NPCs die for good, but only at written moments** *(my call)*: Ivo in the rescue (left behind, or a Husk reaching the cache), and anyone taken from the column in the final run. Runner NPCs are not simulated against Husks; they always come home at dusk and chart their zones. So no NPC the story needs (Mara before your first run, Ivo before the rescue, Pell, Ewan, Sol, the whisperers) can die before their part is done, and the story tests can walk every branch.
- **Husks:** spawn from burrows in each zone. Counts scale with the bigger maze so that a night out anywhere feels like today's nights 4–5. Only the Husks near the player need full simulation *(my call; numbers are for tuning)*.
- Hiding (the 12 s breath), the lantern, noise and Husk senses work as today.

## 10. Saving

- **Autosave at every dawn**, as today, now holding the whole state: story progress, trust, who is alive, crops, inventory, map stage, the charted map, the day.
- **Three save slots** *(my call)*.
- **Export and import a save as a file** from the pause menu *(my call)*, so a browser clearing its storage doesn't wipe a long game.
- Old saves (v1) don't carry over. The title screen says so and offers New Game *(my call)*.

## 11. Short movies (cutscenes)

- Played in the game engine with the real world and the real characters: scripted camera moves, character animations, subtitles, synthesised sound. Letterbox bars mark that you're in one.
- **Every movie can be skipped** (a key or a tap, held for half a second so it isn't skipped by accident).
- The list: the trailer, arrival, the first night, gate blocks (several versions), the name flash, the first run, the rescue, the Husk kill, the core door, the council, the final run's start, the ending. Plus small scenes inside NPC stories.
- Cutscenes don't run the Husks or the clock against you: time stops while one plays.

## 12. Controls

New on top of today's:

| Desktop | Touch | What it does |
|---|---|---|
| E | Use | Also: talk, do a duty task, pick up and carry |
| C | Crouch | Crouch on or off |
| Space or Esc (hold) | Hold the Skip button | Skip a short movie |
| 1–4 or click | Tap a choice | Pick a reply in a conversation |
| J | Journal button | Journal (Tab still works); now also a Missions tab and a People tab with trust |

The mini map sits in a HUD corner once unlocked. On touch it is tappable to open the journal map.

## 13. Look and sound

- The maze, Husks and base buildings stay built in code, in today's style. People are the CC0 models, given varied clothing colours and hair by tinting so 14+ characters read as different people.
- Sound stays synthesised. New: the cage lift, the dusk bell, tools (chopping, tilling), the cookhouse, voices as soft non-verbal murmurs under the subtitles *(my call)*.

## 14. Build order

This is four connected projects. Each ends in a playable game and gets its own build plan.

1. **The bigger world.** 155-cell maze, 35-cell base, 30 m walls, chunked rendering, zones A–F and the sealed zone in the layout, the new clock (big shift at nightfall, sleep after the scream), no week/overtime, death reloads the dawn save, saves v2 with slots and export. The base laid out with its buildings, still empty of people.
2. **People.** CC0 characters with animation, NPC routines, conversations, trust, duties and their mini-tasks, meals, crouch, the cage. The People tab.
3. **Runner life and the map.** The runner role, no map before it, the three map stages, the Chart House board, the seeded zone schedule, runner NPCs charting, permanent NPC deaths.
4. **The story.** The cutscene player, the trailer and every scene, the 15 beats of §7, the whisperers' overhearing, the fire trap and the core door, pages and code, the council, the final run, the endings. The writing of every conversation finishes here.

## 15. What is left to the builder

- Chunk size, draw distance, Husk simulation radius, and how far NPCs are simulated in detail.
- The base's exact layout.
- Which CC0 pack (it must be CC0, include idle, walk, run, crouch-walk, talk, work and hurt/lying animations, and stay under about 10 MB in total).
- The exact duty mini-tasks, within 1–3 minutes each and playable on touch.
- Tuning numbers: Husk counts, trust gains, crop growth time, stamina bonus, the schedule's rota.
- All dialogue and scene writing, in the tone of the existing pages: plain, anxious, human.

## 16. Verification

- Unit tests for every new rule in `src/core`: the zone wedges, the seeded schedule (known a day ahead, the same for a seed), the connectivity rule including the sealed zone before and after it opens, the mission tracker's windows and prerequisites, trust, saves v2 round-trips and export/import, death reloading the dawn save.
- Story playthrough tests: a scripted run through every mission's prerequisites, both rescue branches, so no branch can strand the player.
- Frame rate checked on the M5 Mac (60 fps) and on a phone on the Low tier (30 fps), at noon in the base and at nightfall in the maze.
- A real-device pass for touch: crouch, conversations, skipping movies, duty mini-tasks.

## 17. Calls made while the user was away

The user approved building from this design and went to sleep, so a builder check's five open questions were settled by me. Each is marked *(my call)* above. Check these first:

1. **How close the beats stay to the films:** every beat you asked for stays, restaged: the hatch opens on empty sky and you climb out alone; Ivo goes into a runners' cache, not the wall vines; in the final run the community jams the gates open on purpose and the danger is in the maze, not the base (§2, §7).
2. **The final run is played live:** the people who trust you follow you as a column on your path; a Husk that reaches it takes the person at the back; firebrands drive Husks back; the night is held until the run ends; dying sends you back to the council evening (§7, beat 14).
3. **Runners and deaths:** five runners for six zones (Cass and Oren added to the cast). Runner NPCs always come home and chart; NPCs die only at written moments (the rescue, the final run), so no one the story needs can die early (§6.2, §9).
4. **What you know of the schedule:** everyone sees tonight's moves, tonight's locks and the vault nights on the Chart House board; Ivo's secret (or Pell, later, if you left Ivo) adds the forecast for tomorrow and the two nights after (§8).
5. **Corridor locks:** a border passage between two zones closed by a marked shift wall for a day. Nothing is ever cut off; a lock forces a detour (§8).
