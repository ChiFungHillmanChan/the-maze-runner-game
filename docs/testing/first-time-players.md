# First-time players

A test that sends simulated people into the real game as if they had never seen it, and measures what they understand, do and miss. It was first run on 2026-12-26 with 815 players. Run it again after a change to the story or the first day, and compare.

Two parts:

- **The simulated players**: hundreds, by `scripts/first-time-players/`. They give numbers.
- **Four blind play-throughs**: one person or agent each, with pictures. They give reasons.

## What it can and cannot tell

It can tell whether players get to a thing at all, when, and what stands in the way: who reaches the maze, who meets three people before 18:00, which tasks nobody does, how often the dev says the same line. These come from the real game's own rules and log. It also finds crashes.

It can compare two versions of the game on understanding and mood, because the same players answer the same questions.

It cannot tell you what real people feel. Simulated players are not people. They are a language model's guess at what such a person would do. "35% can explain the story" does not mean 35 people in 100. It is a figure to hold against another run. Five real people who have never seen the game are still worth more on any question of taste.

## How a player works

1. Each player has a type (follower, messer, analyser, lost), a history with games, a reading speed, a level of English and a patience. Player 17 is the same person in every run, and gets the same maze.
2. The game of this checkout runs in headless Chrome: New Game, slot 3, a throwaway profile. Slots 1 and 2 are never used. Nothing is drawn, and the page's clock is stepped by the test, so half an hour of play takes about a minute.
3. The player gets only what the screen shows: the task box, the prompt, people and places in view, the part of a talk that fits in its box. Captions can be missed or gone before they are read. Time passes in the game while they read and decide.
4. TypeSafe's model Jev is asked what this person does next. One of the options is drawn by its chances, so players differ. The choice is carried out with keys, mouse and clicks.
5. Every 40 seconds Jev is asked how the player feels: would they quit, do they know what to do, do they know why, is it fun. At 5, 15, 30, 60 and 88 minutes there is a short quiz on the story.
6. Nobody stops early. One player in five plays 90 minutes, which can cover the whole week. The rest play 30. Who would have left is worked out afterwards.

## Running it

Run `npm ci` once. Google Chrome must be installed (`--chrome <path>` if it is not in the usual place on a Mac). Do not edit `src` during a run: use a separate worktree if you want to keep working.

### Free smoke: is the machinery sound?

```
node scripts/first-time-players/run.mjs --smoke
```

8 players, 5 minutes of play each, no key and no cost. A fixed rule for each type of player takes the place of Jev. It took about 20 seconds on an Apple silicon Mac. It ends with 1 if a player crashes, the game throws an error, its clock stops, or the dev says the same line twice in one game. It says nothing about understanding or mood.

Always do this first. To look deeper, still free:

```
node scripts/first-time-players/run.mjs --smoke --players 40 --minutes 90
```

This is the check for repeated lines: 90 minutes can cover the week. With the same 40 players, the game before the continuing story said 2,748 of 6,826 lines again (40%), and the game after it 0 of 5,373 (2026-12-27). The Prompt Mark's six instructions are the one thing the dev may say again, once both wordings are used: a line of theirs in this check is no fault. Printed patch slips are not counted. Six players for 90 minutes took one minute. If a player fails, the line names their maze: `--seed <number>` puts everybody in it.

### Small: 40 players

```
export TYPESAFE_API_KEY=...
node scripts/first-time-players/run.mjs my-change --players 40
node scripts/first-time-players/analyse.mjs my-change
```

The key is read from that variable only and is never printed. With the key in an ignored `.env` file, `node --env-file=.env scripts/...` does the same.

Not timed on its own. Worked out from the big run: about 7,000 calls, 10 million tokens and 10 to 15 minutes. Enough to see a large change, such as 23% becoming 60%. Only 8 of the 40 play the whole week, so read days 3 to 7 with care.

### Full: 1000 players

```
node scripts/first-time-players/run.mjs my-change-full --players 1000 --at-once 14
node scripts/first-time-players/analyse.mjs my-change-full
```

The run of 2026-12-26 logged 772 players in 78 minutes with 14 side by side: 127,170 calls and 183 million input tokens. At the price the runner used that day, 0.021 US dollars per million, that was 3.85 dollars. The other 43 players came from an earlier start that kept no count. For 1000 players expect about 170,000 calls, 250 million tokens and up to two hours. Check the price before you start.

Each player side by side needs a share of the processor. Use fewer if the machine is needed for something else, and `--yield-to <name>` to start nobody while a program of that name runs. Plug a laptop in.

All of a run is written to `output/first-time-players/<name>/`, which is not committed: `run.json` (settings, time, calls), `results.jsonl` (one player a line), `log/` (every decision) and `summary.json`. The options are listed at the top of `run.mjs`.

## Reading the numbers

`analyse` prints each measure with the range that chance alone would give (about 95%) and the number of players behind it.

| Measure | What it means | 2026-12-26 |
|---|---|---|
| Can explain the story | Could they tell it to a friend in two correct sentences? The mean of the model's answers, at 5, 30 and 90 minutes | 23%, 35%, 45% |
| Knows why | Do they see the point of what they are doing? 0 to 1, first ten minutes | 0.18 |
| Fun | 0 wants to stop, 2 neutral, 4 delighted | 2.2, falling to 1.7 |
| Still playing at 30 min | See "weak spots": the least sure number here | 69% (47% to 88%) |
| Met three people by 18:00 | On day 1 | 44% |
| First step into the maze | The middle player of those who went at all (575 of 815) | 20 min |
| Anything special | A landmark, a Husk or a set piece, by 10 and 30 minutes | 4%, 18% |
| All of a day's tasks | Days 1 and 2 by 30 minutes, the rest by 90, of the players who played that long | day 1: 0.7%, day 2: 18%, days 3, 4 and 7: 0% |
| Dev lines heard before | Of the dev's captions and patch slips on that day, how many had been shown word for word earlier in the same game. New Game starts afresh, an ending that reinstalls does not. The English text is counted | 15, 17, 22, 33, 40, 29, 45% on days 1 to 7; 25% in all |

As a yardstick, the same players were asked the same questions about a written summary of a well-known narrator game. After five minutes 70% could explain it, and "knows why" lay between 0.53 and 0.70 over the first ten minutes.

## Comparing

```
node scripts/first-time-players/compare.mjs baseline my-change
```

`baseline` is `docs/testing/first-time-players-baseline.json`, the summary of the 815 players. Two run names work as well. A `*` marks a change larger than chance would give. With some 30 measures one or two get a `*` by luck, so trust changes that agree with each other, and none that rest on fewer than about 20 players.

Compare runs with the same `--minutes`, `--long-minutes` and `--long-every`. The time of the first step into the maze depends on how many play for 90 minutes.

Make a new baseline only when the game it describes has shipped: `analyse.mjs <run> --out docs/testing/first-time-players-baseline.json`. Keep the old figures in git history.

## The four blind play-throughs

Numbers say that players do not reach the maze. A diary says why. Do these for each large change, one player at a time, by four people or four agents:

- **The follower** does what the game asks, step by step.
- **The messer** plays around, breaks things, goes where they should not.
- **The analyser** reads everything and tests theories.
- **The lost one** is 45, rarely plays, reads English slowly, and does not know the usual keys.

**What the player may be told: nothing.** Not the name of the genre, not the keys, not what the voice is, not what you changed. Say "a friend sent you this link, try it". If they ask, say you cannot answer until the end.

By hand:

1. Run `npm run dev` and open the page in a private window, so no old save or setting is there.
2. Ask them to take save slot 3, and give no other help.
3. They play 15 to 20 minutes. Every minute or so write down: the minute, what they see, what they think they are meant to do, what they tried, what happened, what confused them, fun 0 to 10, and the wish to quit 0 to 10.
4. When they would really close the page, write `QUIT POINT`, the minute and the honest reason. Then ask them to go on, and mark the rest `after quit`.

With an agent, the same, and also:

- Start it fresh, without this project's notes or memory. Forbid it to read code, documents or the web. It may only press keys, move the mouse, and look at pictures of the page.
- Keep one browser open at a time, on the whole machine: the next player starts when the last one's browser is closed. Four at once fill the owner's screen and slow every game down.
- It must open each picture. Text read out of the page is only a help: a person sees the picture.
- Freeze the game between its commands, or a day goes by while it thinks. The tool used on 2026-12-26 did this and is not part of this folder. `page-clock.js` shows how it can be done.
- Stop after 100 to 125 commands, which was 13 to 21 minutes of play.

Read the four diaries next to each other. What three of them trip over is a problem of the game.

### Results so far

Each player gave the game 0 to 10 for fun, for following the story, for knowing what to do, and for wanting to come back.

| | Round 1: the shipped game | Round 2: the continuing story | Round 3: three small batches of fixes | Round 4: the fair chase | Round 5: the story as shipped | Round 6: three branches of fixes | Round 7: call its name |
|---|---|---|---|---|---|---|---|
| Follower | 5 / 4 / 5 / 4, quit at 9.7 min | 5 / 6 / 4 / 6, quit at 11.1 | 4 / 5 / 5 / 3, quit at 11.8; 4 / 4 / 6 / 3, quit at 15.7; 6 / 7 / 5 / 7, no quit point by 20.3 | 6 / 7 / 7 by day and 4 at night / 7, no quit point by 22.2 | 7 / 6 / 5 / 8, no quit point by 18.5 | | 7 / 7 / 7 / 8, no quit point by 31.4 |
| Messer | 7 / 5 / 3 / 7, no quit point | 7 / 7 / 4 / 7, no quit point | | | 7 / 6 / 5 / 7, quit at 19.7 min: stuck on the wall, a bug | 8 / 7 / 6 / 8, no quit point by 22.7 | 8 / 7 / 5 / 8, no quit point by 35.2 |
| Analyser | 7 / 6 / 4 / 7, no quit point | 8 / 6 / 4 / 9, no quit point | | | 8 / 6 / 5 / 8, no quit point by 15.9 | | 8 / 8 / 6 / 9, no quit point by 52.2 |
| Lost one | 5 / 4 / 3 / 4, quit at 9.6 min | 7 / 6 / 6 / 8, no quit point | | 7 / 7 / 4 / 8, no quit point by 23.4 | 6 / 5 / 3 / 6, quit at 21.3 min: lost in the maze | 6 / 6 / 5 / 7, no quit point by 21.0 | 8 / 7 / 5 / 9, no quit point by 41.8 |

Round 1 was on 2026-12-26, rounds 2 to 6 on 2026-12-27, round 7 on 2026-12-27 and 28. Only the types that had left were sent again in rounds 3, 4 and 6; rounds 5 and 7 sent all four.

Four agents a round is far too few for a percentage, and each round had new agents. What it shows: the two types that left before ten minutes now stay for about twenty, they can tell the story, and "knowing what to do" is still the weakest.

What moved the follower, in order of effect: something to do on day 2 after the gate test; a first Husk that stares before it runs and a catch that costs the evening and not the day; a card whose arrow, distance and `here` are true.

Rounds 2, 3 and 4 were played on the builds of commits `6de30da4`, `c82d06c2` to `084b3de7`, and `102d6547`; round 5 on `199eb92b`, the game that is live since 2026-12-27; round 6 on `2392c84f`.

**What round 5 answered**

- Day 2's work is no longer the lowest point. The gate test took the follower half a minute, the hut door a minute and a half, and both were liked. The lowest point is now the maze on foot: the messer (fun 2 to 3, minutes 12 to 14) and the lost one (fun 3, the quit) each walked a minute or two of the same stone with nothing to find and the voice silent.
- The follower met the Husk of night 2 by walking into it during one long command, so the chase was not tested. The lost one was caught by one they never saw.
- The wall is the best place in the game for three of the four, with the button's five knocks and the jump that is answered. The card does bring people to it, but it sent the follower into the ivy on the wrong side first.

**What three or four of them tripped over, and what was done** (branch `fix/blind-round-5`)

| Found | Done |
|---|---|
| Kit's marks were a bird, a propeller, bricks or a toy aeroplane (4 of 4) | Each is a stone crossed out in chalk, on its face and its underside |
| The first reach: which key, and what is the grip line? (3) | The card says it while you hang, and on the top it says how to get down |
| The delete tool did nothing that could be seen (3) | A miss says there is nothing here with a name |
| "Mind the bench", with no bench near (3) | Hollis and Tamsin greet with lines that are true anywhere |
| An arrow into stone, and no footprints from the maze to a task in the camp (2, one quit) | By day the card leads to the nearest gate first, with footprints |
| Held on the wall for good when the 21:00 build raised it (1, the messer's quit) | The hold is found again on the raised wall, and the reach works |
| The button "says not to press it", and had no words (1) | It has its sign |

**And for the maze by day** (branch `feat/maze-by-day`, design in `docs/superpowers/specs/2026-12-27-maze-by-day-design.md`)

- Forty notes hang on the walls where you walk straight at them, the dev's comments and Kit's chalk: one within 60 m of every gate, and about every minute of wandering after that. Each is met once in a game.
- The dev has something to say of a dead end, the same corner a third time, a landmark, a note, a hide with nobody about, and a face held against a wall; and notices sooner that you stand still out there.
- Behind the button's wall there is a word for whoever hoped for more.

**And the smaller things one or two of them met** (branch `fix/round-5-small-snags`)

| Found | Done |
|---|---|
| "Join the others at the campfire" was up for six seconds | It was up for the whole evening, asleep: "Lie down to pass the time" ran on to 21:00. A sleep begun by day now ends at 18:00. The step is ticked once you are at the fire |
| Names beside the wrong head round the fire | A sitter's head is 0.4 m behind their feet and the name stood over the feet. It stands over the head as drawn |
| The view on the ground after the journal is shut (4 players, rounds 3 to 5) | The mouse that reads a page no longer turns the view behind it, but for whoever walks with the journal up |
| Dace says "Ask me at dusk", at dusk too, with no such question then | "At dusk I can tell you which": true at both, and he does |
| `Ashen Reach 2/4`: two of what, and where? | The map writes each zone's name under its letter, the side panel names the four things in the map's own words, and the card says "2 of 4 found" |
| `H · Hints` opens riddles about endings | It says `H · Endings` |
| "It's at the wall again", said to someone at the board | At the first stage only, it needs a wall in the hour before lunch |

**What round 6 answered**

- The two types that had left in round 5 both stayed: the messer to 22.7 minutes, the lost one to 21.0. The lost one came nearest to leaving in minutes 12 and 13 (urge 5 of 10), at the same corners in the maze.
- The maze by day is still not a place to go. "The place where the dev hides jokes and monsters, not something to solve"; "I never had a reason to go deep". Of the forty notes the messer wrote of two, and followed Kit's "Not this way. I checked." into its dead end; the lost one wrote of one, smiled, and could not say whether it was a joke or a mistake.
- Nobody found that the dev talks too much on foot. Hiding from nobody, the third time at one corner, and "more maze" behind the button's wall were all heard; that the dev notices hiding is on the messer's list of things to keep.
- The marks: both called them X marks, and nobody took them for anything else.
- The first Husk: the messer was caught once without seeing it come, and once with it between them and the gate, and then had the same evening for the third time (their lowest point).

**What they tripped over, and what was done** (branch `fix/round-6-small-snags`)

| Found | Done |
|---|---|
| The lantern burns half the screen white beside a wall, and your own back with it (both) | The light stands 1.3 m off every wall in view, and in third person passes over your head and not through you |
| E at the chest at night, and a second wrong word, got no answer (both; among the lowest moments of each) | It says "Locked. Try again tomorrow." every time. The dev's line is still said once |
| The card says `E … here` where E does nothing (lost one, four places) | The key is on the card only while the game has a prompt up |
| The arrow keys do nothing, and nothing says so (lost one) | They walk |
| The day's task changes to a door and back at every crossing of the gate line (lost one) | It stays, and out in the maze the card leads back by the gate |
| "Look down over the edge to climb down", and E sits down (lost one) | Looking a little down is enough |
| "Climb down" at the wall's end was on the ground in a blink (lost one) | A bug of `fix/blind-round-5`: the wall end over the open gate was taken for a wall that had failed. It is climbed |

**What to look at first in round 7**

- Night with the lantern lit, close to walls and in dead ends: is anything still white, or now too dark?
- A reason to go deep into the maze. Notes alone are not one: see "And a reason to go deep" below.
- The first Husk: does anybody get home on the first try now? Is a stare of 5.5 s still frightening?
- The camera that goes up the wall when your back is to it: does it help, or does it make anybody lose their way?
- Heard from one or two, and still open: a log put down beside the workbench does not count for "Fetch wood"; there is no way to sit down at the fire; the camera beside a chimney or inside a roof; what a Husk, a vault and "Face west. Stay still for 30 seconds" are.

**What was still open after round 6, and what was done** (branch `fix/round-7-open-list`)

| Found | Done |
|---|---|
| Everybody who met a Husk was caught the first time: nine of nine, rounds 3 to 6 | Measured first (below). The first one now stands and looks at you for 5.5 s in place of 3.5 s, 2 s longer for every catch that night, to 9.5 s |
| The same evening three times over | From the second catch on it begins 20 s before nightfall, and each catch gives a new tip, never one twice |
| Two texts at once; short ones gone before they are read | The dev waits while somebody else's words are up. The words a person ends a talk with stay 4.5 s or more |
| The night's patch note goes away while the dev talks | Its 8 s count only while the dev is quiet, to 24 s in all. An evening played again does not print the same note |
| "FIXED Doors" over a door still in pieces | The build puts the door back |
| With your back to a wall your body went and the screen was one stone of the wall across (the messer, four pictures) | Out in the maze the camera goes up that wall and looks down over your head |
| `air 12s` in the ivy: "why would I run out of AIR behind leaves?" | "Holding your breath · 12 s", then "Catching your breath" |

*How the chase was measured.* A simulated player walks out of the gate at 3.5 m/s along a random way, freezes when a Husk sees them, and runs home at 7 m/s. 20 mazes, 6 walks each, 120 chases, 34 m from the gate on average. Caught, by the seconds they froze:

| Stare | 1.5 s | 4.5 s | 6 s | 7.5 s |
|---|---|---|---|---|
| 3.5 s (before) | 3 | 45 | 98 | |
| 5.5 s (now, first try) | | 4 | 38 | 95 |
| 7.5 s (after one catch) | | | 4 | 5 |

It knows the way home and never takes a wrong turn, so a person does worse than this. That the Husk comes more often than it must from the side of the gate was looked for too, and is not so: it stood between player and gate in 6 or 7 of 120.

**And a reason to go deep** (branch `feat/call-its-name`, approved by the owner on 2026-12-27)

On days 3 to 5 the card offers one name to find. `NPC_03 had a name. Something of theirs is still in the maze.` Chalk arrows on the floor lead from a gate to that thing. With the name known the gates stay open that night until 01:00, the same Husk comes, and holding Q and picking the name brings a person home by the lift. It is the Husk that came on night 2. Nothing of it is one of the day's tests.

Measured before it was built, over 40 mazes and days 3 to 5: there is always a way to the thing, 13 to 101 cells from the gate and 30 in the median (about 120 m), with 7 to 72 arrows.

Found by playing it, not by the tests: a called Husk keeps 1.6 m from you, so beside you at the lift's open door it stood just out of the car's reach for good. Now it walks in by itself from 6 m, with the car up and open.

Round 7 has passed when, of the four players:

- three go more than 100 m into the maze on day 3 without being told to;
- two call the first name right before night 3 ends;
- all four can say what a Husk is.

**What round 7 answered**

| | Follower | Messer | Analyser | Lost one |
|---|---|---|---|---|
| Over 100 m into the maze on day 3 | yes | yes, 280 m | yes, about 200 m | yes, about 110 m |
| The first name called right on night 3 | not reached | no | yes, at 01:47 | yes, at 23:56 |
| Can say what a Husk is | yes | yes, not sure of it | yes | yes |

It has passed: four did the first (three needed), two the second (two needed), all four the third. Nobody would have closed the tab in 31 to 52 minutes. The two who called the name brought Fen home by the lift, and to see her at breakfast was the best moment of the game for both. "Knowing what to do" is still the weakest.

**What round 7 tripped over, and what was done** (branch `fix/blind-round-7`)

| Found | Done |
|---|---|
| The way down beside Kit's marks: a look at each stone did nothing, for over a minute (1, the strongest wish to stop of the round, 7 of 10) | It was an undrawn column, its holds left where her stones are right. It is her route now, the next stone lit |
| "Choose Wait to keep everyone", done, and somebody was cut (1). One name after another to talk to, taken for a shopping list; Rook was let go (1) | The card names all who are at risk, the hour and the cost, and at dusk that it is too late |
| Somebody brought home could be cut the evening after | Not that day |
| The delete tool shot over the head its ring was on (1) | It hits what the ring is on |
| Esc to leave a talk pauses the game. X, added for it, did too (1) | X leaves the talk and the game goes on |
| The one brought home: no way to them, no name over them, a minute's search (1) | The first step of the morning, with the footprints, and the name over them |
| At night the card's gate changed in mid-walk (1) | It is the gate the chalk started from, all night |
| Fen, brought home, does not know who called her, and cannot be told (1) | Ivo, Cass, Oren and Fen each have a first talk of their own once they are home |
| The camera jumps over your head at a wall (4 of 4) | Later, slower, and slow to come down: 43 m of travel a minute for 71 on the same walk. The fourth player had this and still said it. Then the owner picked one of five views from pictures: 1.9 m up for 2.8, tilted to 42° for 60°, and 10° wider. No blind player has had that one yet |

**Still open after round 7**

- The camera at the moment a name is called, when the wall and your own head hide who is called; and whether the new view at walls still reads as a jump.
- No one says a word of somebody the dev cut, but Rook if asked.
- A cut person still stands there after the note says REMOVED.
- What a memento, a vault and the box's code are. The memento is a small dark thing on a plate, with no word of whose it was.
- Kit, Tove and Mara are hard to tell apart; people sleep standing.

**Two traps in the seat itself.** They cost round 5 two false reports, so look for them first when a key "does nothing":

- Letters must go in as key presses. `Input.insertText` types into a field but sends no key, and the box's keypad listens for keys.
- The stand-in for the mouse lock must answer in a task of its own (`setTimeout`), as the browser does. Answered in a microtask, it comes in the middle of the very key press that asked for it: M then closed the map and opened it again, and three players wrote that M does not work.

## Weak spots of the method

- **They are a model, not people.** They forgive and give up in their own way. Use the numbers to compare, not to predict.
- **Quitting is a guess.** Taken as it comes, the model's answer empties any game within minutes. It is scaled so that 85% would stay ten minutes with the narrator game above. That 85% is itself a judgement, so the range with 70% and 95% is printed beside it.
- **The scale belongs to one model** (`jev-1.16.0`). With another model, "still playing" cannot be compared until the scale is measured again, and the other answers may shift too. Then run the old game and the new one both.
- **They do not see.** They get words for what is in view. An ugly wall, a dark corner, a camera in the roof or a prompt that needs exact aim costs them nothing. The blind play-throughs find those.
- **They walk too well.** The way to a person or a place is found for them.
- **They hear no sound.** The dev's voice reaches them as captions.
- **A run is not exactly repeatable.** People and mazes are, the model's answers are not.
- **In the first run each player had a random maze.** Now each has a fixed one. Over hundreds of players this makes no difference that matters.

## When the credits run out

The run stops by itself, says "TypeSafe credits ran out (402)", and ends with 4. Every finished player is kept. The ones in the middle of a game are lost, at most as many as `--at-once`.

Add credits and give the same command again. It goes on with the players not done yet, with the settings the run began with. The game should not have changed in between: the script warns if it has.

If there will be no more credits, analyse what is there. The first 815 of 1000 were enough: the range on a share grew from about 3.1 to 3.4 points. The players come in fours, one of each type, so a run cut short is still a fair mix.
