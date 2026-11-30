# The Maze of Forgotten Names: the whole-game redesign (design)

Date: 2026-11-30. Status: approved by the owner on 2026-11-30. Merged the same day with the parked missions and endings design of 2026-11-28.

This document turns Shiftwall into **The Maze of Forgotten Names** (Chinese title 《忘名迷宮》). It takes in the parts of the parked missions and endings design of 2026-11-28 (`2026-11-28-missions-and-endings-design.md`) that still fit, such as the mission board, the mission graph and failure missions, and drops the rest. Section 16 lists what came across and what was dropped. It leaves the UI/UX direction (Lantern & Paper, `2026-11-29-uiux-lantern-paper-design.md`) and the graphics work as they are.

The owner and Claude designed it together over eight rounds of questions, in Cantonese, on a private design page. Every decision below says who made it:

- **(owner)** means the owner chose or accepted it.
- **(owner, 2026-11-28)** means the owner decided it for the 2026-11-28 design, and it still holds here.
- **(Claude's call)** means Claude filled a gap. The owner can change any of these; they are all listed again in section 14.

---

## 1. Intent

- **The owner wants a game that is fun and fit for Steam, and that nobody calls a Maze Runner clone (owner).** Today's Shiftwall works, but its premise, a cage, runners and a glade of boys, sits too close to the books and films.
- **The redesign keeps the engine and most of the systems, and changes what the world means.** A living maze eats memories and always keeps exactly twenty people. Twenty Husks grow from those memories. Twenty bullets are enough to free everyone, but only if not one is wasted.
- **The structure follows The Stanley Parable (owner): many endings, each set off by a designed trigger.** Each ending reveals one secret. Collecting them all unlocks the true ending.

## 2. Goals, non-goals, anti-goals

### Goals

- **The rule of twenty drives the story:** 20 people, 20 Husks, 20 bullets. How the bullets are spent decides the ending (owner).
- **There are 20 designed endings (owner).** Each has its own short movie, is recorded in an endings book that survives a New Game, and reveals one secret (owner).
- **Every one of the 20 people has a story:** who they were outside, what they can do once they remember, and what their Husk holds (owner).
- **The world feels "a bit GTA" (owner):** some things can be broken, and an old truck can be fixed and driven.
- **The tone is frightening by night and warm by day, with a little sadness running through it (owner).**
- **A mission board in the base and a pinned card on the HUD,** so a player always knows what to do next, where, and why (owner, 2026-11-28; 9.8).
- **A failure is a mission too (owner, 2026-11-28).** A failed mission opens a mission of its own instead of a dead end (9.5).
- **Hidden missions:** feats a player discovers, kept in the journal (owner, 2026-11-28; 9.7).
- **Difficulty from simple to hard,** shown as stars on each mission card (owner, 2026-11-28).

### Non-goals

- **No narrator (owner, round 1).** The story is carried by the people, missions, exploration and the endings, as the game plays today.
- **No rewind and no memory wipe (owner, round 2).** After an ending you keep playing to find more.
- **No real physics.** Breaking things is done with scripted swaps (Claude's call; see 11.1).
- **Zones only look different (owner, 2026-11-28).** There is nothing new to learn in each zone, and the controls are the same everywhere.
- **The forecast stays as it is (owner, 2026-11-28).** Pell and Ivo know how the walls will move and tell you; you never work it out yourself.
- **No hunger meter and no fatigue meter.** The owner removed hunger on 2026-11-28. Dropping the fatigue meter is Claude's call (9.5).

### Anti-goals: a failure even if everything works

- **Anything that reads as Maze Runner (owner):** its names, places or scenes, a cage, a lab or organisation that built the maze, or "it was all a test". The maker is one grieving person, never a company or a lab (owner). `tests/ip-names.test.ts` keeps guarding the names.
- **Copying The Stanley Parable.** We borrow its idea of many endings with consequences, never its scenes, lines or characters (owner).
- **Graphic self-harm** (owner; see 10.6).
- **A game that burns weak machines.** The phone and iPad budgets in today's README still apply.
- **A vague mission.** A card that does not say what to do, where, and by when is a bug (2026-11-28).
- **Waiting on the calendar.** A fast player never ends a day with nothing new on the board (2026-11-28; 9.3).
- **An unwinnable run.** No ending, failure or choice may leave the exit or a needed fragment out of reach (2026-11-28).
- **Endings that repeat at you.** Dying for the twentieth time must not replay a long movie (2026-11-28; 10.1).
- **Film scenes (2026-11-28).** No ending shows Husks storming the base, and none shows someone pushed out of a gate at dusk.

## 3. Constraints

- **Tech stays as today:** Three.js, TypeScript and Vite, with no game engine and no physics engine. It runs in the browser, on desktop with keyboard and mouse, and on phones and iPads with touch.
- **The storage keys stay `shiftwall.*` after the rename (owner, earlier).** Saves already on players' machines must keep loading.
- **The repo is public.** Never commit secrets, local paths or usernames. Never push or merge to `main` unless the owner asks. Work on a branch and open a PR. Nothing ships or deploys unless the owner starts it.
- **Steam:** the store page and the start screen must declare violence and suicide content (owner).
- **Other work is in flight.** The graphics session is restyling how the people look (see the people mockups under `2026-11-30-people-gta/`), and some files are shared hot spots, `src/ui/menus.ts` among them. Coordinate before you touch them.
- **The story code stays pure (2026-11-28).** `src/story/**` is scanned by `tests/purity.test.ts`, randomness goes only through `rngFor`, and the same seed gives the same game.
- **Who owns the story code.** In the 2026-11-28 design, the story code (`src/story/**`, `src/game/story.ts`, `storyHost.ts` and the lines) belonged to the story session. Check who owns it before the plan touches it.
- **Every new action also works by touch,** through Use (E), the journal or a tap (2026-11-28). The gun and the truck need their own touch controls (15).

## 4. Approaches

The owner talked about outcomes and left the how to Claude, so the pick below is **Claude's call**. The owner can change it.

| | Approach | Trade-off |
|---|---|---|
| **A (picked)** | **Evolve Shiftwall in place, in stages.** Keep the maze, the base, the clock, the people, trust, duties, the map and saving. Re-theme the world, then add the new systems one at a time: the endings framework, Husks bound to people, the gun box, memory missions, breakables and the truck. | It reuses months of working, tested systems, and every stage stays playable. The cost is old names and assumptions spread through the code, such as runners, the cage, 90 Husks and an endless clock, which have to be found and changed carefully. |
| B | Start a new game on the same tech. | The code would be clean, but it throws away the people, their routines, the map, saves and the performance work, and puts a long gap before anything is playable again. |
| C | Prototype the story first, as a text or 2D simulator of the endings and unlocks, then fold it into the 3D game. | It is cheap for tuning the branching, but it delays the feel, which is what the owner judges by, and the logic gets written twice. |

**Why A:** what makes the game new is the meaning of the world and the endings, not new tech. Almost every system the new design needs already exists in some form.

## 5. The world

### 5.1 The maze

- **The maze is a very old living thing (owner).** Its walls are stone wrapped round roots, and at night they grow and turn like plants. This is today's shifting walls, given a reason.
- **The scale, the zones A to F and the day and night clock stay as they are today (Claude's call).**
- **The maze lives on memories and wants 20 people (owner).** It keeps swallowing people until it has 20 (owner, round 8): you are the 18th, Tove the 19th and Arlo the 20th. Both newcomers arrive before the exit opens (9.3), so at the exit there are always 20.
- **When one is lost,** whether they leave, die or are shot, the maze swallows a stranger to make up the number. This only ever happens in ending movies, because nobody dies before the exit (7.1).
- **The heart:** the first root, planted by the maker (5.5), lies under today's sealed zone (owner, round 8). The exit door stays where it is today, in the sealed block's outer wall. The Husks' burrows lead down to the heart (Claude's call), which is how ending 13 opens the way to ending 7.

### 5.2 How you get in

- **There is no cage (owner).** The maze swallows people who are lost: on a road, in a forest, anywhere. They wake up inside with their memories eaten. They are ordinary people, not figures from history (owner).
- **You wake in the maze, and the base people find you (owner, story map).**
- **Newcomers:** the two people who arrive later, Tove and Arlo, are strangers the maze swallows. When they come is in 9.3. You can be the first to reach one, which is ending 17. Otherwise a wayfinder finds them at a gate at dawn, and you are the one who greets them (2026-11-28).
- **Supplies:** the base no longer gets a cage drop every seventh day. The maze also swallows wrecks, buses, boats and planes (owner), and some of them bring stores with them (Claude's call). This keeps today's seven-day supply rhythm.

### 5.3 The base

- **The base is built from wrecks the maze swallowed: buses, boats and planes (owner).** Its layout, fields, pen and buildings stay as today (Claude's call), re-dressed to match.
- **No "three rules" (owner, 2026-11-28).** Three rules belong to the films. Rook gives one custom of this place instead: **the dusk count.** At dusk everyone comes to the fire and is counted, and a missing name is said aloud once (2026-11-28).
  - It suits a maze of forgotten names (Claude's call). The count is always 20, the 21st figure of ending 19 appears at it, and it sets up the roll call at the exit.
  - Why nobody goes into the maze is left to Mara on the first night (2026-11-28).
- **The wayfinders keep one rule of their own:** the gun comes out only once the exit is known and it is time to leave (owner).

### 5.4 Memory fragments

- **The six pages become your own memory fragments (owner).** Together they still lead to the way out (Claude's call). What you remember is the road you came in by, and that road is the way out.
- **Each of the other 19 people has a memory fragment of their own, found on their memory mission (6.2).**

### 5.5 The secret history, revealed in pieces by the endings

1. **Long ago, a child was lost in a garden maze and died (owner).** The child's mother could not bear to forget them, so she planted the first root in that garden. The maze grew from it, and it eats other people's memories to help her remember her child. Seen from the top of the wall (ending 14), the whole maze has the shape of that garden (owner).
2. **The maker is the child's mother (owner).** She still lives in a small house outside the exit and waters the roots every day. She is not evil; she will not forget (owner).
3. **The first people were her family and friends (owner).** They came in with a gun to shoot the heart and bring her home, but the maze ate their memories, and they forgot why they came.
4. **Hollis, the 20th person, is the child's father (owner).** He is one of those first people, the gun is his, and he remembers none of it. He is the person who has been in the base longest. Once, long ago, he chose to stay behind (owner).
5. **The true ending (owner):** you and Hollis reach the heart and do not shoot. He touches his child's memory and remembers. The two of you carry that memory out and give it back to the maker. The roots slowly wither, and all 20 walk out. Not one bullet is used.

### 5.6 Tone

The days are warm, with work, meals, the evening fire and people slowly remembering. The nights are frightening, with walls moving and Husks hunting. Underneath both runs a quiet sadness: everyone here has lost something, and the maze exists because someone could not let go (owner).

### 5.7 The burrow (2026-11-28's "roots below", re-cut; Claude's call)

The 2026-11-28 design took you down in the cage to a cave of roots where Husks grow. There is no cage now, so the same place is reached the way ending 13 already says: by following a Husk home.

- **What it is:** a dark cave of roots under the maze, where Husks are born. Sleeping Husks lie in the roots, and noise and light wake them (2026-11-28).
- **How you get in:** follow a Husk back to its burrow before dawn. Doing it unseen is ending 13. Once ending 13 is in the book, the burrow leads on to the heart under the sealed zone (ending 7).
- **What you do there:** keep your lantern's oil, keep quiet, and find your way back up (2026-11-28).
- **How big:** one short playable stretch, about five minutes; the builder sets the length (2026-11-28). There is no save below. Dying there is ending 10.
- **Its cost:** it is a new playable space. It must hold the phone frame-rate budgets.

## 6. People

### 6.1 Who they are

- **There are 20 people, and that includes you: you plus 19 others (owner).** Today the game has 16 residents and 2 later arrivals. Hollis is new, which makes 20.
- **Everyone was ordinary outside: a postman, a firefighter, a nurse, a cook (owner).** As each one remembers, they can do what they used to do: farm, heal, climb, drive (owner).
- **Today's duties, trust, talk, routines and whisperers all stay (Claude's call).** The renames come from the redesign: a "runner" becomes a **wayfinder** (owner, earlier), and the cage greeting becomes "finding the newcomer".

### 6.2 Memory missions (owner)

- **Each of the 19 others has one memory mission, most of them in chapter 2.**
  1. You find their memory fragment out in the maze and bring it back.
  2. They remember what they did outside and gain that skill.
  3. They trust you more.
- **Their most important memory stays inside their Husk.** They get it back only when their Husk is shot at the exit.
- **What a remembered skill does (Claude's call).** Only a few skills become systems:
  - Lio drives;
  - Bram and Cass break wood with their axes;
  - Kit climbs;
  - Fen tracks;
  - Pell's map shows a path.

  Every other skill is a small perk or a promise, like today's six promises: Tamsin's meals go further, Juno heals faster, Ivo shows you shortcuts, Arlo looks after the goats, Tove remembers where things are. That keeps 19 skills from turning into 19 mechanics.

### 6.3 The cast, first version (owner accepted)

Names are base names. Some are linked to the ending that reveals them.

| # | Name | Role | Outside | Skill | Their Husk holds | Secret | Ending |
|---|---|---|---|---|---|---|---|
| 1 | You | newcomer, then wayfinder | Forgotten; ending 11 reveals it | learns to drive from Lio, then can drive and help | your most important memory | | 11 |
| 2 | Mara (real name Lena) | lead wayfinder | mountain rescuer | reads paths, ropework, leads the team | the last rescue, when she left a teammate behind | the false name (6.4) | 9 |
| 3 | Ivo | wayfinder | postman | knows routes, runs fast | a letter he never delivered | first to block you on the stolen-gun line | 5 |
| 4 | Cass | wayfinder | firefighter | fights fire, axes wooden gates and fences | a fire she couldn't reach in time | fears fire, goes in anyway | 15 |
| 5 | Oren | wayfinder, trusts you least | night security guard | stays awake at night, hears Husk footsteps | guarding an empty tower block alone for years | the maze wants him as its new caretaker | 18 |
| 6 | Rook | leader | head teacher | organises, makes peace | the day his school was torn down | fears nothing he knew is left outside, so secretly doesn't want to leave | 3 |
| 7 | Pell | chartmaker | surveyor | draws maps, remembers how the walls turn | the last land she surveyed | her map has a path to the heart | 7 |
| 8 | Juno | healer | A&E nurse | treats wounds | her last patient | has seen how a Husk's touch makes people forget | 10 |
| 9 | Bram | farmer and woodcutter | lumberjack | fells trees, cuts roots, opens root walls | the day his father taught him the axe | | own mission |
| 10 | Tamsin | cook | cha chaan teng cook | feeds many from little | her café's last day | | own mission |
| 11 | Ewan | builder | building-site worker | builds and repairs; fixes the truck with Lio | the first house he built | | own mission |
| 12 | Fen | herder | shepherd | reads tracks | a dog she lost | teaches you to follow a Husk unseen | 13 |
| 13 | Kit | lookout | climbing coach | climbs | her first summit | knows how to reach the 30 m wall top | 14 |
| 14 | Sol | no duty | nobody knows: he drank the root sap and forgot everything | none, but he is the happiest person in the base | what he chose to forget | left himself a note before drinking | 16 |
| 15 | Dace | woodcutter's hand | sound recordist | hears the maze (whisperer) | a recording he never played | first to notice the 21st at the dusk count | 19 |
| 16 | Lio | builder's hand, driver | bus driver | **the only one who can drive** | his last night bus | | own mission |
| 17 | Wren | farmer's hand | retired gardener | grows things, knows every root | a garden maze she once tended | it is the garden where the maker's child was lost | 20 |
| 18 | Tove | cook's hand, arrives later (9.3) | delivery rider | runs errands, remembers addresses | her last delivery | comes from the same place as you | 17 |
| 19 | Arlo | herder's hand, arrives later (9.3) | vet student | cares for and treats animals | the last exam he never finished | | own mission |
| 20 | Hollis | longest in the base (new) | the maker's partner, the child's father | repairs old things | why he brought the gun | one of the first people; owns the gun; stayed behind once | 4, 12, 20 |

### 6.4 Mara and the false name (owner)

- **Mara is not her real name.** She remembered long ago that she is Lena, a mountain rescuer who once left a teammate behind to save herself. She does not want to be that person again, so she goes by a new name (owner, round 7).
- **When the box's password was set, she keyed her real initial, L, not M,** on purpose, as a lock against thieves. That is also why she guards the gun so fiercely: she never wants anyone to leave others behind again (owner).

### 6.5 Lio and the truck

Lio, a former bus driver, is the only person who can drive. Once the truck is fixed he drives it, and later he can teach you, so you can drive and help as well. The owner set this in round 7, after rejecting the idea that the player is the driver.

## 7. Husks

- **There are 20 Husks in the whole maze, one for each person (owner).** Each one grew from that person's eaten memories and holds that person's most important memory (owner). Today's game has 15 per zone, which is 90, so this is a large change for night danger and for performance (see section 15).
- **Shooting a person's Husk frees that person:** they remember everything and can leave (owner).
- **Only the gun can kill a Husk (Claude's call).** By night Husks hunt as they do today. If one catches you, that is ending 10 (7.1).
- **The 21st figure at dusk (ending 19) is a Husk that remembers being human (owner).** I suggest it is Sol's Husk, which holds everything he chose to forget and so remembers being him (Claude's call).
- **Your own Husk is among the 20.** Letting it touch you at night is ending 11 (owner).

### 7.1 Death

- **Your death is an ending too:** ending 10, "Died in the Maze", a bad end (owner). After its movie, play goes on from the dawn before, as death does today.
- **Nobody else dies before the exit (owner, round 8).** Today's Ivo rescue stays, but if it fails he is badly hurt, not killed.
- **People die only at the exit or on the stolen-gun line.** Both of those end the run, so a replacement person never has to be simulated in play.

### 7.2 The glow (owner, 2026-11-30)

- **Now and then, for 45 seconds, you can see every Husk (owner).** Each one shows as a green light through the walls, and as a mark on the journal's map, so you can judge where they are.
- **It is rare, but not very rare (owner).**
  - It comes on about one night in four, at a random moment in the night, and at most once a night (Claude's call).
  - The chance comes from the run's seed through `rngFor`, so the same seed gives the same nights.
- **Everything is to scale (owner).**
  - Through the walls, the glow is each Husk's own body, at its real size and place, seen through the stone. A far Husk looks small and a near one large, so the glow gives distance as well as direction.
  - On the map, each mark is the Husk's footprint at the map's scale, not an icon. The marks move as the Husks do, while the glow lasts.
  - The map marks need a map, so they show only after the wayfinder trial. The glow through the walls shows from the first night.
- **How you notice it (Claude's call).** The roots pulse green, a low sound plays, and the HUD says "The roots are glowing." for as long as it lasts. It fades in over 2 seconds and out over 3, inside the 45.
- **Only at night,** when the Husks are out (Claude's call).
- **Its cost (Claude's call).** The 20 Husks are drawn once more, in flat green with no depth test, over the scene: 20 extra draws for 45 seconds, and no new lights. That keeps it inside the phone budgets.

## 8. The gun, the box and the password

- **The gun holds 20 bullets (owner).** The wayfinders keep it locked in a box somewhere safe (owner).
- **The box has a 5-letter password (owner):** the first letters of the base names of you and the 4 wayfinders. Mara's letter is really L (6.4), so the password everyone in the base knows, the one with M, is wrong (owner).
- **Typing the known password** plays a short movie of you talking to yourself: "Wait, why isn't the password right? It should be." Then the box's bell rings, you are caught, and that is ending 9 (owner).
- **After ending 9 is in the book, three clues appear (owner):**
  - Mara's Husk says her real name at night.
  - An old object in her house has her real name on it.
  - When someone calls her by her real name, she pauses.

  Two of the three are enough to be sure. None of these appear on a first play, so nobody can guess the password from the start (owner).
- **On the main line, the gun comes out only in chapter 3, once the exit is found (owner).** Stealing it early opens the stolen-gun line (10.3).
- **When the password is set (Claude's call).** The box is set the day you become a wayfinder, in a short scene: the five of you each key one letter, and Mara turns away to key hers. Your letter is the first letter of the name you typed. Before that day the box cannot be opened.
- **The right password works even on a first play (Claude's call).** A player who learned it from a guide can steal the gun; the open story is theirs to take. The "needs first" column in 10.3 describes the intended path; the game does not enforce it.
- **Reloading a save or importing an export to try another choice is allowed (Claude's call).**

### 8.1 The exit, chapter 4 (owner rules; mechanics Claude's call)

- **At the exit you hold the gun and the 20 Husks come.** Every shot is a choice.
- **What a shot does:**
  - A hit Husk frees its person, and they walk out.
  - A miss is a lost bullet.
  - Shooting a person kills them, and the maze will swallow a stranger in their place.
- **The arithmetic, which makes the endings fall out naturally:**
  - **All 20 Husks hit with no miss: ending 1.**
  - **One miss** leaves 19 bullets for 20 Husks, so someone must stay.
    - If you spend the last bullet on someone else's Husk, so that you are the one who stays: **ending 4.**
    - Otherwise someone else is stranded: **ending 2.**
  - **Everyone agrees not to fire, and you all stay: ending 3.**
  - **You leave one or more Husks unshot on purpose,** so those people stay, keep the spare bullets and carry the gun outside: **ending 8** (owner).
- **Every Husk must be easy to recognise as its person's,** for example something of theirs that it wears. Aiming must work with mouse and with touch (Claude's call).

## 9. Story structure: four chapters (owner)

The main line runs from waking up to the exit. The day ranges below come from today's acts and are only a guide (Claude's call). What actually moves the story on is what you do (9.3).

| Chapter | Days (a guide) | Today's act | What happens |
|---|---|---|---|
| 1. Waking (醒返) | days 1–8 | newcomer | You wake in the maze, the base people find you, and you learn base life, the duties and the rules. |
| 2. Remembering (記返) | days 8–20 | wayfinder | Everyone slowly remembers. You become a wayfinder, go out to find memory fragments, and run the memory missions. |
| 3. The exit (出口) | days 20–40 | sealed zone | You find the exit, the box is opened, and you learn the rule of twenty. |
| 4. The bullets (子彈) | day 40+ | final run | At the exit, you decide how the 20 are spent. |

- **Most mid-way endings fire in chapters 2 and 3.**
- **Branches are the ending triggers and unlocks (owner).** There is no separate branching system.

### 9.1 Today's story beats (owner, round 8)

**Kept:**
- The Ivo rescue, but Ivo cannot die in it (7.1). If it fails he comes home badly hurt, and his map tube is left where he fell (9.5).
- The three whisperers holding two pages, which are now two of your memory fragments.
- The six-glyph panel on the exit door, spelled by your six fragments.
- Rook's council, where the base decides to leave.

**Changed:**
- **Opening the sealed door.** Today you burn a Husk and carry its core to the socket. Only the gun can kill a Husk now, so instead you burn the right root wall. Ending 15 is burning the wrong one.
- **The final night run,** where everyone runs to the exit in a column while Husks pick people off, becomes the exit scene of 8.1.

### 9.2 The main missions (2026-11-28's list, re-cut into the four chapters; Claude's call)

Titles are working titles; the writer may rename them. ★ is difficulty.

**Chapter 1, Waking (★–★★)**
1. **Found.** You wake in a corridor, and people from the base find you and bring you in (a scene).
2. **Settle in.** Talk to Rook and hear about the dusk count (5.3). The walk round the base stays optional.
3. **The first night.** The scream, and Mara on why nobody goes out (a scene, not a card).
4. **Earn your place.** Work a duty beside three different people.
5. **The wayfinder trial.** Mara's sprint along the wall. The name flash stays (owner, 2026-11-28). Passing it ends with the box scene of 8, where the five of you key the password.

**Chapter 2, Remembering (★★–★★★)**
6. **The first run.** Out with Mara into zone A.
7. **Today's run** (daily, every wayfinder day). Run your zone and be home by dusk.
8. **Memory missions** (19 of them, as request cards; 6.2 and 9.6).
9. **Late from the maze,** the Ivo rescue. It has two outcomes, `home` and `hurt`:
   - `home`: Ivo gives his forecast (map stage 2), as today.
   - `hurt`: this opens **Ivo's map tube** (9.5).
10. **The newcomer** (a request, for Tove and later for Arlo; 5.2). Reaching one first is ending 17.
11. **The old truck** (a request). Gather the parts and fix it with Ewan and Lio (11.2).

**Chapter 3, The exit (★★★–★★★★)**
12. **The whisperers.** Overhear them, as today. You get their two fragments in one of two ways, which are the two outcomes:
    - `trust`: they give them to you, as today;
    - `confront`: you take them by confronting them, as today.
13. **Get ready.** Ewan makes a firebrand. Pell and Bram work out which root wall seals the zone.
14. **The root wall.** Burn the right one, and the sealed zone opens. Burning a wrong one is ending 15.
15. **The six glyphs** and **the exit door,** as today.
16. **The box.** With the exit found, the wayfinders open the box, and you learn the rule of twenty.

**Chapter 4, The bullets (★★★★★)**
17. **The council.** Rook's council, where the base decides to leave.
18. **The exit.** The 20 Husks come, and you spend the bullets (8.1).

### 9.3 Pacing (2026-11-28)

- **No day windows.**
  - Today's `CONFIG.STORY.windows` go: the rescue on day 15, the whisperers on day 20 and the council on day 40.
  - Phase 3's `MAP.pellDay` (day 22) goes too.
- **A main mission opens the morning after the one before it is done.** Each day still has room for runs and requests, and there is always one main card on the board.
- **Places still matter.** The rescue starts only out on your own run, and the council only in the base.
- **The newcomers arrive by progress as well as by day (Claude's call).** This keeps the count at 20 for a fast player:
  - Tove comes on day 18 or at the dawn chapter 3 opens, whichever is first.
  - Arlo comes on day 34 or at the dawn after the root wall burns, whichever is first.

  So both are in the base before the exit. The 2026-11-28 design let Arlo miss a fast run; with the rule of twenty he can't.
- **Length.** The exit comes 7–9 hours into a first run (10.1). Memory missions, requests and hidden missions fill the rest.

### 9.4 Missions as a graph (2026-11-28; the owner picked this approach then)

Today `src/story/missions.ts` is a list: each mission is done or not, opens on a day, and needs earlier missions. It becomes a **graph of missions with outcomes**.

- **Outcomes.**
  - A mission has one or more outcomes. Each is a named result with its own flag, `m.<id>.<outcome>`; for example, the rescue has `home` and `hurt`.
  - A mission is done when any of its outcomes is set.
  - `m.<id>` stays set too, so code and saves that read it keep working.
- **Needs.**
  - A mission's needs can name a mission (any outcome), or one outcome of it, such as `rescue:hurt`.
  - New here (Claude's call): a need can also name an ending in the book, such as `ending:9`. That is how the open story (10.5) reaches missions. For example, the hunt for Mara's real name needs `ending:9`.
- **Labels.** Each mission has:
  - a **kind**: `main`, `memory`, `request`, `daily`, `hidden` or `warning`;
  - **stars** from 1 to 5;
  - a **where**: a zone, a place in the base, or "anywhere".
- **One source of truth.** The board, the HUD pin, the journal and the ending triggers all read the graph and the book. Nothing else decides what is open.

### 9.5 Failure missions and warnings

A failure opens a mission instead of a dead end (owner, 2026-11-28):

| Failure | Opens | What it asks |
|---|---|---|
| The rescue goes wrong; Ivo is `hurt` | **Ivo's map tube** (★★★) | Go back by day to where he fell and bring his map tube home. Pell reads it with you, which gives the forecast (map stage 2) with no trust jump (2026-11-28). |
| Ending 9: the known password is wrong | **Who has the false name?** (★★★★; it appears only once ending 9 is in the book) | Find two of the three clues of 8. |
| Ending 15: the wrong root wall | A hint on **The root wall** card | Wren, who knows every root, points to the right one (Claude's call). |
| A night spent out in the maze | **Rest** (warning) | Sleep in the shelter tonight. |
| The base's trust in you is near the floor | **Mend fences** (warning) | Work beside people, bring meals, help with their memories. |

**The two warnings** sit at the top of the board in a warning colour (2026-11-28).

- **Rest (Claude's call; it replaces the 2026-11-28 fatigue meter).**
  - After a night out in the maze, the board says Rest. There is no fatigue number to watch.
  - Ignore it two more nights in a row and you reach ending 18, three nights in a row out. So the warning is also the hint.
  - This keeps the owner's 2026-11-28 idea of an ending for spending too much time in the maze.
- **Mend fences (2026-11-28; what it does is Claude's call).**
  - When the base's trust in you, the average across the people, falls near the floor, Rook warns you and Mend fences goes up.
  - While trust stays that low, nobody offers you a new memory mission, and ending 3 (which needs all four wayfinders' trust) is out of reach.
  - There is no judgment ending: the 2026-11-28 ending 6 is dropped (16).

### 9.6 Requests and memory missions on the board (2026-11-28)

- **Memory missions show as request cards.** Each person's memory mission (6.2) becomes a card once you have started it. So does the next step of each person's story.
- **Small daily asks become cards too:** a bowl for someone, herbs for Juno, resin for Ewan.
- **There are at most three request cards at a time,** so the board stays readable.
- **A request card names** the person, the thing, the place and the reward: trust, or the skill or perk they remember.
- **Requests ask only for what the base already makes,** plus single story props. The memory fragments are story props you find in the maze, as Ivo's map tube is. There is no general pick-up system.

### 9.7 Hidden missions (2026-11-28; the list is Claude's call)

- **They don't show until you do one.** After the first, the journal lists the rest as "???", each with a one-line hint.
- **They are feats, not endings,** and they don't count toward ending 20.
- **The list:**
  - **Out all night:** spend a whole night in the maze and see the dawn. It is the first step toward ending 18.
  - **Never seen:** get both of the whisperers' fragments without being caught listening.
  - **Quick feet:** pass the wayfinder trial well under the time limit.
  - **Early out:** reach the exit by a set day.
  - **Every name:** finish all 19 memory missions.
- **Dropped from the 2026-11-28 list:**
  - "Two in one night", because only the gun kills a Husk now;
  - "Nobody lost", because nobody dies before the exit now;
  - "Back from the roots", because the burrow (5.7) is ending 13's own.

### 9.8 What the screens must show (2026-11-28)

**How the screens reach the build (owner, 2026-11-28).** This work builds plain, working screens on pure view models, so the game can be played and tested now. Later the owner's Lantern & Paper design replaces how they look. The view models are the contract between the two: the owner's screens read them and change nothing else.

- **The mission board** stands where the duty board stands today, and is read with Use. In order, it shows:
  - the warnings, if any;
  - the one main mission: title, stars, what to do, where, and by when;
  - up to three requests: who, what, where, and the reward;
  - today's duty or run;
  - tonight: which zones move and what locks, so a player plans before going out.
- **The HUD pin** shows one card at a time, in one line, with a direction marker to its place. The main mission is pinned unless the player pins another.
- **The journal's Missions tab** shows the board's cards, then the done missions with their outcomes ("Late from the maze: hurt"), then the hidden missions.
- **The endings book** (10.2) sits in the journal and on the title screen.
- **The ending card** (10.1).

A sketch of the board's content, not its look:

```
MISSION BOARD                              Day 12 · gates close in 7:20
! Rest           You spent last night outside. Sleep in the shelter.
★★★ Main        Bring Ivo's map tube home      Zone C · the stone arch
★★ Memory       Tamsin: the café's last day    Zone B · a red shop sign
★ Request        Juno needs 3 bitterleaf        Herb bed
Today           Your run: zone D, 3 landmarks
Tonight         Zone C moves · C–D passage locks
```

## 10. Endings

### 10.1 How an ending works (owner)

1. A designed trigger fires, as in The Stanley Parable, and play goes straight to that ending.
2. The ending plays its own short movie. These are in-engine cutscenes on today's short-movie system, not pre-rendered video, to keep the download small (Claude's call).
3. The ending is written into the endings book.
4. Play then goes on according to the ending's kind:
   - **Ordinary endings (9–19)** go on from the dawn before (owner).
   - **Exit endings (1, 2, 3, 4 and 8)** offer a retry from the dawn before the exit, so one run can collect all five (owner, round 8).
   - **The other final endings (5, 6, 7 and 20)** end the run, and the next play is a New Game (owner).
   - **After your first final ending, New Game lets you pick the chapter to start in.** The endings book and what it revealed carry over (owner, round 8).

   Without the retry and the chapter pick, collecting all 20 endings would take about 60 hours, because the exit comes 7–9 hours into a run. Sorting the endings into ordinary, exit and other final is Claude's call.
5. **The movie plays in full only the first time (2026-11-28).** After that, the ending is a short card: the title, one line, and how play goes on. This matters most for ending 10.

### 10.2 The endings book (Claude's call for the form)

- **The book lists the 20 endings:** name, kind, how it was reached, the secret it revealed, what it needs first, and what it opens. Endings not yet found show as blanks.
- **It lives in the journal and on the title screen.**
- **There is one book per browser, kept apart from the three save slots,** so a New Game never clears it (owner: never cleared). It is included in Export and Import.

### 10.3 The twenty endings (owner accepted the list and the kinds)

The kinds are standard 5, hard 5, bad 5, hidden 4 and true 1. Unless an ending says otherwise, it can be reached on a first play.

| # | Name | Kind | Trigger | Reveals | Needs first |
|---|---|---|---|---|---|
| 1 | All Together (一齊走) | hard | At the exit, all 20 bullets hit Husks; nobody is left. | what lies outside the maze | |
| 2 | Someone Missing (少咗人) | standard | At the exit, a miss or a shot person leaves someone stranded. | when you leave, the maze swallows a stranger to replace you | |
| 3 | Not One Shot (一粒都唔開) | hidden | All 4 wayfinders trust you, and at the exit you ask everyone not to fire; all stay. | the base's houses were built by an earlier group who stayed | |
| 4 | Staying Behind (留低) | standard | You give your own bullet to someone else and stay. | Hollis once stayed behind the same way | |
| 5 | Alone (一個人走) | bad | With the stolen gun, you shoot whoever blocks you and leave alone. You still need the exit and your own Husk. | years have passed outside | 9, plus finding the false name |
| 6 | The Last Bullet (最後一粒) | bad | With the stolen gun, you shoot people and then yourself. Never shown: see 10.6. | how the first people ended | 9, plus finding the false name |
| 7 | The Heart (迷宮個心) | hidden | With the stolen gun, you follow a Husk home to the first root and shoot it. The maze dies, and everyone's memories die with it. | the heart holds the memory of the maker's child | 9, 13 |
| 8 | The Maker (製造者) | hard | At the exit you keep one or more bullets (someone stays), carry the gun out, and kill the maker. She does not run; she asks, "Have you seen them?" | who the maker is and whom she keeps remembering | 7, 12 |
| 9 | Nobody Remembers You (冇人記得你) | bad | You open the box with the known password; it is wrong, you are caught, and the base asks the maze to eat their memories of you. | how people vanished before; and someone uses a false name | |
| 10 | Died in the Maze (迷宮中死亡) | bad | A Husk catches you, or night falls while you are shut out of the base, for example with the truck stuck in a gate. | how Husks eat memories | |
| 11 | Your Own Husk (自己隻 Husk) | hidden | At night you find your own Husk and let it touch you. | who you were outside | |
| 12 | Where the Gun Came From (槍嘅來歷) | standard | You help Hollis remember who he is. | the first people brought the gun; it is his | |
| 13 | Following a Husk Home (跟 Husk 返竇) | hard | Before dawn you follow a Husk back to its burrow, unseen. | Husks are born inside the roots | |
| 14 | The Top of the Wall (牆頂) | hard | You climb the 30 m wall. | the maze's shape: the garden | |
| 15 | The Wrong Wall (燒錯牆) | bad | You burn the root wall outside the sealed zone, and overnight the walls grow into the base. | the maze feels pain | |
| 16 | Forgetting (忘記) | standard | You drink the root sap and choose to forget everything. | the happiest people in the base have drunk it | |
| 17 | The Newcomer (新人) | standard | You are the first to reach a newly swallowed stranger. | they come from the same place as you | |
| 18 | The Maze's Own (迷宮嘅人) | hard | You survive three nights in a row out in the maze. | the maze is looking for a new caretaker | |
| 19 | The Twenty-First (第 21 個人) | hidden | At the dusk count there is one too many, and you find out who. | a Husk that remembers being human | 11 |
| 20 | Giving It Back (還返) | true | The true ending of 5.5, step 5. | the whole truth | all other 19 |

**Ending 14 and the garden (Claude's call).**
- The garden shape is shown in the ending's movie, as a top view drawn for it. The maze generator does not change, so seeds, saves and placements stay as they are, and the whole maze is never drawn live at once.
- The climb itself is a short playable route that Kit shows you, at one fixed place on a wall.

### 10.4 Unlock chains (owner accepted)

- **The stolen-gun line:** 9 (you learn the password is wrong), then find the false name, then 5 or 6.
- **The heart:** 9 and 13, then 7.
- **The maker:** 7 and 12, then 8. At the exit, someone must also stay.
- **The 21st:** 11, then 19.
- **The truth:** all 19 others, then 20.

### 10.5 What carries into a new game, the "open story" (owner)

- **What you learned carries over (owner):** above all the password and Mara's real name. So on a new game you can sneak in early, take the gun and open the stolen-gun line.
- **In practice, the "knowledge" is the set of endings in the book plus what they revealed,** and the triggers check it (Claude's call). For example:
  - Mara's clues only appear once ending 9 is in the book.
  - The way to the heart opens once ending 13 is in the book.

### 10.6 Sensitive endings (owner)

- **Ending 6 is never shown.** The screen goes black and you hear only the gunshot. Then the movie tells how the maze swallows a stranger to take your place.
- **Shooting a person is never graphic either** (Claude's call, following the same rule).
- **The Steam page and a notice at the start of the game declare violence and suicide content.**

## 11. Open world: breaking things and the truck

### 11.1 What breaks (owner)

- **What breaks:** root walls, swallowed wrecks, the base's houses, fences and wooden gates. **The big stone walls never break.**
- **How it breaks (Claude's call):** each breakable swaps to a broken model and throws a burst of debris. There is no real physics, so weak machines and phones stay safe.
- **What breaks it:** you, Bram's and Cass's axes, fire, or the truck.
- **What breaking costs (Claude's call):** breaking something in the base lowers the trust of the person whose place it is, and Ewan repairs it over the next days. Burning the wrong root wall is ending 15.

### 11.2 The truck (owner)

- **An old truck stands in the base.** You fix it once its parts are gathered, with Ewan and Lio.
- **Who drives:** only Lio, the ex-bus driver, at first. Later he can teach you, and you can drive and help too (owner, round 7).
- **Where it can go: anywhere inside the base (owner, round 8),** which is 140 m across. It never drives the maze's corridors, which are 3.4 m wide with right-angle turns.
- **What it is for:** hauling wrecks back to build with, carrying stores, ramming through fences and wooden gates, and Lio's memory mission, in which he teaches you to drive.
- **The gate trap (owner, round 8).** Drive the truck into a base gate and it does not fit. It wedges in the gateway with you on the maze side, you can't get back into the base, and when night comes you die: the ordinary bad end, ending 10.
  - This is how Claude read the owner's answer: "we can drive into base entrance and cannot fit and die … we cannot get into the base". The owner should confirm it.
- **At night the gates are shut and Lio won't drive.**
- **This is a new driving system,** the largest single piece of new tech in the design. Keeping it inside the base keeps it contained. Plan it as its own stage.

## 12. Name

- **English: The Maze of Forgotten Names. Chinese: 《忘名迷宮》 (owner).**
  - The name ties together three things: the maze eats memories, people lose their names, and the password hangs on one false name.
  - The owner rejected One Each and The Maze Remembers.
- **A quick web search found no game with the same name.** A proper trademark check is still needed before it is used publicly.
- **Game text stays in English for now (Claude's call).** The Chinese title is there for a later Traditional Chinese version.
- **The rename touches the visible title, the README, the menus and the trailer.** The storage keys keep `shiftwall.*` (3).

## 13. What exists today and what changes

| Today (Shiftwall) | In the redesign |
|---|---|
| A cage brings you up into the base | The maze swallows you, you wake inside, and the base people find you |
| The cage every 7th day with stores, and twice with a newcomer | Swallowed wrecks bring stores; newcomers are swallowed strangers (ending 17) |
| Runners | Wayfinders |
| Rook's three rules | The dusk count: everyone at the fire, 20 names, and a missing name said aloud once |
| Missions open on set days (the rescue on day 15, the whisperers on 20, the council on 40) | A main mission opens the morning after the last one is done |
| A mission list, each mission done or not | A mission graph with outcomes, a mission board, a HUD pin, failure missions, warnings and hidden missions |
| Six pages spelling the exit code | Six memory fragments of yours, which still lead to the exit; plus 19 people's fragments |
| 90 Husks (15 per zone) | 20 Husks, one per person |
| The sealed zone, whose opening nobody knows | The place over the heart, the first root; the exit door stays in its outer wall |
| Burn a Husk and carry its core to open the sealed door | Burn the right root wall (ending 15 is the wrong one) |
| Ivo can die in the rescue | Ivo is badly hurt, never killed; nobody dies before the exit |
| The final night run in a column, with Husks picking people off | The exit scene with the 20 bullets (8.1) |
| Endless days | 4 chapters and 20 endings. The book survives New Game, exit endings can be retried, and New Game offers a chapter pick |
| Death reloads the last dawn | Death is ending 10, then play goes on from the last dawn |
| 16 people + 2 arrivals | 19 + you, with Hollis new |
| Nothing to break, no vehicle | Scripted breakables and one truck |
| The name Shiftwall | The Maze of Forgotten Names; storage keys unchanged |

## 14. Claude's calls, for the owner to check

1. Approach A: evolve Shiftwall in stages (4).
2. The scale, zones and clock stay as today (5.1).
3. The Husks' burrows lead down to the heart (5.1).
4. Swallowed wrecks bring the stores (5.2).
5. The dusk count replaces Rook's three rules (5.3). An earlier draft of this document kept the three rules, which went against the owner's 2026-11-28 decision, so that call is withdrawn.
6. Your six fragments still lead to the exit (5.4).
7. Duties, trust, talk, routines and whisperers stay (6.1).
8. Only the gun kills a Husk (7).
9. The 21st is Sol's Husk (7).
10. The exit arithmetic and the endings 1, 2, 3, 4 and 8 that fall out of it (8.1).
11. Husks must be recognisable as their person's, and aiming must work on mouse and touch (8.1).
12. The chapter day ranges (9).
13. Movies are in-engine cutscenes (10.1).
14. The sort into ordinary endings (9–19), exit endings (1–4, 8) and other final endings (5–7, 20) (10.1).
15. The endings book's form: one per browser, in the journal and the title screen, and included in Export (10.2).
16. "Knowledge" is the book plus its reveals (10.5).
17. Shooting a person is never graphic (10.6).
18. How breaking works and what it costs (11.1).
19. Game text stays in English for now (12).
20. Only a few remembered skills become systems; the rest are perks or promises (6.2).
21. The box is set the day you become a wayfinder, and before that it can't be opened (8).
22. The right password works even on a first play, and reloading to try again is allowed (8).
23. The garden shape appears only in ending 14's movie, the maze generator is unchanged, and the climb is one short playable route (10.3).
24. How the truck's gate trap reads (11.2). It is the owner's idea; how it plays out is Claude's reading of the answer.

From merging the 2026-11-28 design:

25. Its main missions re-cut into the four chapters, 18 in all (9.2).
26. The newcomers arrive by progress or by day, whichever is first (9.3).
27. A mission can need an ending in the book, such as `ending:9` (9.4).
28. Ivo's map tube is the failure mission when he comes home hurt (9.5).
29. Rest replaces the fatigue meter and leads toward ending 18 (9.5).
30. Low trust stops new memory missions and blocks ending 3; there is no judgment ending (9.5).
31. The list of hidden missions (9.7).
32. The burrow is the 2026-11-28 roots below, reached by following a Husk (5.7).
33. Dropping the false page, the three wrong codes, the cage ride and the other items in 16.
34. The glow: about one night in four, only at night, how you notice it, the fades, and how it is drawn (7.2).

## 15. Left to the builder

- **Where the work begins.** Plan in playable stages. A sensible order:
  1. the rename and the re-themed world, with no cage;
  2. the endings framework (triggers, movies, the book, continue rules);
  3. Husks bound to people, and the 20 count;
  4. memory missions;
  5. the gun box, the password and the exit;
  6. the stolen-gun line;
  7. breakables;
  8. the truck;
  9. the true ending and the maker.
- **Night danger with 20 Husks instead of 90.** How the night stays frightening is the builder's to tune (hunting range, speed, where they burrow), within the rule of one Husk per person.
- **The writing:** each memory mission, the dialogue, and the script of each ending's movie.
- **The feel:** the gun's aiming and recoil on mouse and on touch, and the truck's handling.
- **The endings book's UI,** within the Lantern & Paper direction.
- **Save migration** for runs started before the redesign. The 2026-11-28 rules are a starting point:
  - outcome flags are new flags in the same table, and `m.<id>` stays set;
  - the rescue's `rescue.home` becomes `home`, and `rescue.lost` or `rescue.left` becomes `hurt`;
  - the whisperers' `page.*` and `confront.*` flags pick `trust` or `confront`;
  - an open core door counts as the root wall burned.
- **What a chapter start gives you** (trust, missions done, stores, fields) when a New Game starts at a later chapter. Pick sensible values for each chapter.
- **The numbers:** the star ratings, the trust floor, the time for Quick feet, and the day for Early out.
- **The burrow's** layout, length and number of sleeping Husks, within the frame-rate budgets (5.7).

## 16. What came from the 2026-11-28 design

**Taken as it was:**
- The mission graph with outcomes (9.4), the owner's pick of approach on 2026-11-28.
- The mission board, the HUD pin and the journal's Missions tab, on pure view models (9.8).
- Stars for difficulty.
- Pacing by what you do, not by the day (9.3).
- The rule that a failure is a mission too, and the two warnings (9.5).
- Request cards, at most three at a time (9.6).
- Hidden missions as feats, listed as "???" (9.7).
- A full movie the first time and a short card after (10.1).
- No "three rules", but the dusk count (5.3).
- The non-goals: zones only look different, the forecast stays, and there is no hunger meter.
- The anti-goals about vague missions, the calendar, unwinnable runs, repeated endings and film scenes.
- The verification list (17).

**Changed to fit:**
- **The roots below** became the burrow, which you reach by following a Husk (5.7).
- **The main mission list** was re-cut into four chapters (9.2).
- **The rescue's outcomes** `lost` and `left` became `hurt`, and Ivo's map tube follows from it.
- **The fatigue meter and ending 5, Worn out,** became the Rest warning, which leads toward ending 18.
- **The trust floor's ending 6, Judged,** became a cost without an ending: no new memory missions and no ending 3.
- **The hidden missions** were trimmed to five and re-aimed.
- **Arlo's arrival** no longer depends on the day alone (9.3).
- **"No new pick-ups in the maze"** now allows the memory fragments as single story props.
- **The endings collection** is now included in Export (10.2).

**Dropped:**
- **The cage coming up empty, and riding it down to the roots.** There is no cage.
- **The Husk's core as the key, the fire trap, "Two in one night" and "Try the trap again".** Only the gun kills a Husk now, and the sealed zone opens by burning the right root wall.
- **The false page from confronting the whisperers, and ending 7, Betrayed.** The false name of 6.4 already carries "someone lied about the code", and does it better.
- **Three wrong codes at the panel and ending 8, The maze closes in.** Ending 15 already has the walls growing into the base.
- **The 2026-11-28 endings as a set,** nine of them, with the slot cleared on a win. They map onto the twenty:

| 2026-11-28 ending | Where it went |
|---|---|
| 1 Everyone | 1 All Together |
| 2 Most of us | 2 Someone Missing |
| 3 Alone | 5 Alone (now on the stolen-gun line) |
| 4 Taken | 10 Died in the Maze |
| 5 Worn out | the Rest warning, leading toward 18 The Maze's Own |
| 6 Judged | dropped; low trust costs memory missions and ending 3 |
| 7 Betrayed | dropped; the false name and ending 9 take its place |
| 8 The maze closes in | 15 The Wrong Wall |
| 9 Beneath the roots | the burrow (5.7): dying there is 10, and it leads on to 7 |

## 17. Verification (from 2026-11-28, extended)

- **Pure tests for the graph:**
  - every mission is reachable on every branch;
  - every failure branch still reaches the exit;
  - no mission is open with an unmet need;
  - the board shows things in the right order.
- **Each ending's trigger is tested on its own.** So are the endings book's storage, Export and Import, and the continue rule for each kind: ordinary, exit retry and New Game.
- **The exit arithmetic is tested** for each of endings 1, 2, 3, 4 and 8.
- **The story playthrough suite is redone against the graph,** walking each outcome of each main mission.
- **The old-save mapping is tested** with saves from before the redesign.
- **`tests/ip-names.test.ts` still passes** over all the new writing, plus a check that the player never reads "runner" or "cage".
- **Frame rate:** in the burrow, at the exit with 20 Husks, and during the glow (7.2), on a phone on Low.
- **The glow's nights** come out the same for the same seed, and never more than once a night.
