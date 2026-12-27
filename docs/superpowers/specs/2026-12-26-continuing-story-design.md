# A story that goes on: no repeated talk, one thread to the ending, and a first ten minutes that explain the game

Date: 2026-12-26. Branch: `feat/continuing-story`. Status: **approved by the owner on 2026-12-26**: the English
lines as written, rule P5 kept, and "the exit was never built" kept for night 7.

## Why

The owner played the game and could not follow it. A test with 815 simulated first-time players and 4 blind
play-throughs agreed. The owner approved the improvement plan that came out of it and added one rule (2026-12-26):

> "ensure AI shouldnt always repeat what it says unless user re-stsarted a brand new game. the talks should be good and
> continues like a story leading to ending."

What the 163 players who played the full week (90 minutes) heard:

| Day | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|
| Captions from the dev, per player | 41 | 35 | 31 | 33 | 30 | 26 | 11 |
| Already heard in this game | 13% | 17% | 22% | 33% | 40% | 29% | 45% |

- The dev repeats itself more as the ending gets closer. Every one of these players heard some line three times or more.
- "Retraining. Apparently my TODOs are optional." was repeated 494 times across 156 of the 163.
- The people in camp do it too. In a scripted walk (two talks a day for a week, every person), 40% of talks opened
  with words the player had already heard in full.
- Taking every repeat away still leaves about 36, 29, 24, 22, 18, 19 and 6 captions a day. So the fix is mostly silence
  and a thread, not hundreds of new lines.

### Where the repeats come from

1. `LADDER` in `script/s19live.ts` is shared by every TODO, but the memory is kept by slot id (`prompt.giveUp.1a.0`,
   `prompt.giveUp.2a.0`), so the same words count as new each day.
2. `FIX_LINES` has one line per patch rule and says it at every build where the rule fires.
3. `pickPool` keeps out only the last three picks. Most pools hold one to three lines, so they come round at once.
4. `reinstallSave` starts the dev's memory empty, so everything starts again after most endings.
5. The dawn autosave is the only copy of what was said. Quit at noon, press Continue, and the morning is said again.
6. A person's everyday line is chosen by day number (`inTurn`), so two talks on one day open the same way, and a group of
   two or three lines comes round within the week.

## Goals

1. In one game, no dev line is said twice. No person opens a talk with words the player has already heard in full.
2. Only **New Game** starts the talk again. A catch, a rollback, Continue, Back to Day 1 and a Reinstall do not.
3. The dev tells one story over the seven days, in order, and each day hands a question to the next. It arrives at the
   ending the player is heading for.
4. A new player can say what the place is, what they are and why it matters inside the first minute, and sees the game
   change because of something they did by the second morning: about 12 minutes of play at today's pace, under 10 for
   one who sleeps through the first night.
5. Nothing scolds a player for a thing they did not do wrong, and days 3 and 7 can be finished.

## Non-goals

- Shortening the tasks of days 4, 5 and 6, and filling the maze's dead ends. That is the next document.
- New tools in the hand, new people, new endings, runtime AI, or a change to Humanity's rules.
- Rewriting the lines that already work. The keep list from the report stands.

## Anti-goals

- **A dev who sounds like a counter.** "You did X. Again. Again." is the thing we are removing.
- **Silence where the player needs to know something.** Tasks, hints and controls live on the screen, never only in speech.
- **Giving away the night 7 talk.** The first game at fifteen, the mother's "that's it?", Juno waiting at the door, that
  the exit was never built and why: these are that talk's. The thread may lean toward them and never says them.

## Approaches

### For the repeats
| | What | Trade-off |
|---|---|---|
| A. Write more lines | Five times the pool sizes | Repeats come later, not never. Hundreds of lines, voices and translations |
| **B. Remember by words, else say nothing** | One memory of every line heard in this game. A moment picks an unheard line or passes | Late in a long game the dev goes quiet. That suits the character, and the thread fills the quiet |
| C. Write lines at run time with AI | A model improvises | Breaks the no-runtime-AI rule and the recorded voice |

**Pick: B.**

### For the story
| | What | Trade-off |
|---|---|---|
| **A. A thread on the clock** | One written beat at fixed moments of each day. Reactions fit between | Every player gets the whole story whatever they do. Beats must not depend on what the player did |
| B. A thread on the player's acts | The next beat waits for the next deed | Closest to Stanley, but a player who does little hears no story, and that is most new players |
| C. Put the existing lines in order | Sort what there is | Cheap, but the lines were never written as one story |

**Pick: A**, with a few beats that have a version for what the player did.

## Design 1: a line is said once

**The memory.** `story/heard.ts` (pure): a set of keys, one per English template the player has been shown. The key comes
from the words, not the id, so shared lines count once. A line is heard when its caption begins.

**Where it lives.** Its own store per save slot, `shiftwall.heard.v1.slot<n>`, written when a caption begins, not at dawn. It
also counts `starts`: how many times day 1 has begun in this game (New Game sets 1; a Reinstall or Back to Day 1 adds 1).
The browser-wide test number cannot do that job, because Back to Day 1 leaves it alone.

| Event | The memory |
|---|---|
| Caught, rollback ending, Back to Day 1, Reinstall, quit and Continue | kept |
| New Game in the slot, or the slot deleted | emptied |
| Export and import of a save | goes with the file, as an optional block; without one it is filled from the log |
| A save from before this change | filled from its log's `said` entries |

**Choosing.** Every chooser takes the memory: `pickPool`, `LivePicker`, the lunch, dusk, build, night, caught, opener and
fix lines. Each returns an unheard line or null. On null the picker tries the next want; when nothing is left the dev
says nothing. `DevVoice.enqueue` refuses a heard line as a last guard. Only `opening()` goes round it, with
`Test #{n} started.`, which is the machine's line and not the dev's; it stays and is outside the rule.

**Fills.** "It talked to {person} {n} times" is one line whatever the name and number.

**Scenes seen again.** The rule holds inside scenes too, and no scene stops working because of it:
- An ending reached a second time plays its pictures, sounds and card without the lines already said. S6's lines for a
  repeated ending, already recorded, speak for it in the next test.
- Night 6's question and the dev's answer to the pick are written on the board's card; they are spoken once.
- The night 7 talk offers only the replies not picked before. The dev's side of an exchange already heard is written, not
  spoken, and each new answer is spoken. So a second visit is a new conversation. When every reply has been used:
  `We've said all of it.{p} Stay anyway?`

**Exceptions**, because the player asked for them: the Prompt Mark's instructions while that piece is in play (in words
not used yet, while there are any), and the
board's written reply to a message sent again (shown on the slip, not spoken again).

**No rule of the game may hang on a caption.** Two do today, and both move to an event of their own:
- `ignored` is logged when a TODO's window ends, whether or not its ask was spoken. The screen always shows the ask.
- P5's cut is fixed at 18:00 only if `dusk.cut` was said. It becomes fixed at 18:00 always (only talks before 18:00
  count, so no log entry is needed), and the board stamps the person's card from then until the build cuts them, so the second one cut is announced even when the dev has no new words for it.

**Lines that stop being true.** Some old lines contradict the thread after a certain beat. Each gets a `closedBy` or a
day it is closed on, listed by id in one table with a test:
- After day 2's night beat: "They're just enemies…" (`hithusk`) and "…I'd forgotten that" (`callright`).
- On day 7, a day off: the lunch pools, `DUSK_OPENERS`, and both `dawnUp` lines (a meeting, a tea "on the way in").

**Asking less.** The ignore ladder becomes: ask once, remind once with that TODO's own words, then stop. The shared `LADDER` lines remain as single lines for the whole game.

**When the dev runs out.** The first time a day has had no unheard reaction for five minutes and the thread has nothing
due, once per game: "I've run out of things to say.{p} I'll just sit here, if that's all right."

**The people.** `TalkCtx` gets the same memory.
- The everyday line is the first unheard one of the group that holds, then an unheard one of any other group that holds.
- A node whose lines were all heard shows only its last line, with its replies, so a question can still be asked.
- With nothing unheard, no everyday line is added. If the talk opens with no words at all, it opens on `…` and goes
  straight to its replies. A line said in passing (over the shoulder, on the wall) is held to the same rule, and is
  marked as heard. (Since 2026-12-27: blind round 5 heard Kit's lines on the wall again.)
- After a Reinstall the people do not know you, but the player knows them. Each has one short second introduction in
  place of the first (text only), and the talk goes straight to the questions.

## Design 2: one thread, seven days

The question of the week: **will the dev finish a game?** Under it: **what is the bot?** This is already in the canon, on
script page 6 in the sealed zone, where almost nobody finds it. The thread says it aloud from day 1.

| Day | What the dev tells | What it leaves open |
|---|---|---|
| 1 | Nobody has ever played this. It is the seventh game | Will it be finished? |
| 2 | The dev reads the log twice, and has no reason for the second time | Who is out there at night? |
| 3 | The Husks are people the dev cut | What were they carrying? |
| 4 | The lost things belong to them | Why does the dev never finish? |
| 5 | The exit is still on the list | Does the dev want this to end? |
| 6 | One name too many | Will anyone be cut? |
| 7 | The Send button | The ending the player earned |

`script/s21thread.ts` holds the lines, `story/thread.ts` (pure) says which beat is due. Drafts for the owner's ear.
`(old)` is already recorded. Captions are at most 56 columns by 2 rows; `{next}` starts the next one.

**Day 1**
- 12:00 `…OK.{p} Bot, get up.` (old), then: `The bot woke up inside a maze that nobody had finished.{next}Its job was simple. Walk around. Get things wrong. At night, somebody would read about it and fix the maze.{next}The somebody was me. I have a day job. So in the daytime, it's mostly the bot.`
- 12:30 `Lunch is over.{p} Seven days until the demo. I've told people about it. That was a mistake.`
- 18:00 `OK. I'm home. Let me read the log…` (old), a reaction, then: `Nobody else has ever played this.{p} So technically, the bot is my biggest fan.`
- 20:59 `First build. Let's see if it breaks.` (old)
- 22:30 `This is my seventh game.{p} The other six are in a folder. We don't open the folder.`

**Day 2**
- 06:30, button pressed three times on day 1: `The board says I removed a button.{p} I've never been that annoyed by a button before.`
- 06:30, otherwise: `The maze moved last night. That was me.{p} I hope the bot wasn't leaning on anything.`
- 12:30 `I read the log twice today.{next}The first time was for bugs. I don't have a reason for the second time.`
- 18:00 `The test plan says the bot walks into walls for a week.{p} It doesn't say anything about good company.`
- after the chase, or at night as below: `Everyone out there at night used to have a name.{p} The bot can't ask me which ones. That's convenient.`

**Day 3**
- 06:30 `That grey thing in the maze isn't a monster.{p} It's a first draft.`
- 12:30 `When I cut somebody, they're meant to just stop.{next}They don't. They walk around outside, saying the last thing I wrote for them.`
- 18:00 `I wrote twenty people for this game. It could hold ten.{p} I'm good at maths. It didn't help.`
- 22:30 `I kept everything they were carrying.{p} I told myself it was to save time later.`

The midday beat comes before the first cut is fixed at 18:00, while a talk can still save the person the screen names.

**Day 4**
- 06:30 `Today the bot puts lost things back. I wrote that task at two in the morning.{p} I may have been having a feeling.`
  From stage s: `Today you put lost things back. I wrote that task at two in the morning.{p} I may have been having a feeling.`
- 12:30 `Someone at work asked if the game has a name. I said it's full of them.{p} They laughed. I wasn't joking.`
- 18:00 `I drew those things for people. Then I took the people away and left the things.{p} That's the wrong way round.`
- 22:30 `I tried to work out when I last had company this late.{p} I have a spreadsheet. It doesn't go back that far.`

**Day 5**
- 06:30 `There's a door out there that I locked.{p} I kept the key. I don't know what I did with the reason.`
- 12:30 `The demo form wants a picture of the exit.{p} I've sent them a very nice picture of a wall.`
- 18:00 `The exit's on my list.{p} It's been on there longer than the maze has.{next}I'll get to it. I say that about most things that end.`
- 22:30 `I'm very good at starting games.{next}This one has a date on it.{p} The date was meant to help.`

**Day 6**
- 06:30 `The roster's one name too long for the demo.{p} I keep typing a name and then going to make tea.`
- 12:30 `I put the list under my lunch so I wouldn't look at it.{p} Now it has soy sauce on it. It's still too long.`
- 20:59, nobody cut on the board and nobody cut by the rule tonight: `It didn't pick anyone.{p} Good. …No. Not good. {p}Good.` From stage s: `You didn't pick anyone.{p} Good. …No. Not good. {p}Good.`
- 20:59, someone cut: nothing. The TODO's own line has said it. (The board takes cuts until 21:00, so 18:00 is too early.)
- 22:30, below stage k: `Tomorrow I press Send.{next}I've written the email four times. It says “Here is the game.” I keep adding “sorry”.`
  At stage k the board's question (S7.1) is that night's beat.

**Day 7**
- 06:30 `I took the day off work. I told them I had a thing.{p} This is the thing.`
- 12:30 `I've been looking at the Send button since breakfast.{p} Somebody should put a sign on it. “Do not press.”`
- 18:00, every TODO of days 1 to 6 done, below stage s: `It did everything I asked. Every single thing.{p} I'm a bit sad about that, and there's no box for it on the form.`
- 18:00, otherwise, below stage s: `It didn't stick to my list, and I've never had a better week.{p} There's no box for that on the form.`
- 18:00, stage s: `I don't know what's been walking around in there.{p} I know I'd miss it.` At stage k night 6's choice has its own lines (S7.3, S7.4) and this beat is left out.
- 20:59 the last-night line for the stage (S7.5, old), then the ending's own scene.

**Timing.** A beat waits for a quiet moment. Two beats are at least 40 real seconds apart. At lunch and dusk the beat
takes the place of the closer, and at most one reaction comes with it.

**The night beat** is said at 22:30 or when the player lies down, whichever comes first. The bedroll works from 14 s into
the night and 22:30 falls at 28 s, so today a prompt sleeper would miss every one. The black of the sleep waits for the
line, as the opening's black does (`BlackoutOpts.waitWhile`; its 8 s limit is short for the longest beat and is raised
for the bedroll).

**A missed beat** is dropped for that day and stays unheard, so it can be said on the same day if day 1 begins again. Five
are not dropped: 12:00 on day 1, 12:30 on day 3, 18:00 on days 5 and 7 (said before the next beat), and day 6's night
beat, which must come before dawn because it says "tomorrow".

**A day played again.** After a catch or a rollback, a beat already heard is silent and the day goes on without it.

**After an ending.** The dev's answer to it comes first (S6.1, old) and at once: today "Was that you last time?" comes
about 53 seconds after the restart, and the wish to quit is highest in that gap (0.29, against 0.12 before it and 0.10
after the line). When `starts` is 2 or more, a dusk whose first beat has been
heard gets one from a second thread. A player who starts again from day 3 hears these for days 1 to 3, then the first
thread from the day they had not reached:

1. `I'd swear I've read this log before.{p} It says Day 1 at the top.`
2. `There's a wall I remember fixing.{p} The file says I never touched it.`
3. `The grey ones were quiet today.{p} As if somebody had told them who was coming.`
4. `I went to write a note about the bot, and there was one already. In my handwriting.{p} It said “be nice to it”.`
5. `I checked the list again. The exit's still on it.{p} I was hoping it had built itself.`
6. `The roster's too long again.{p} I don't think I'm meant to get good at this.`
7. `If this is the second time, I'd like to do it better.{p} If it's the first, the same.`

Once both threads are used up there are only lines still unheard, and the endings.

## Design 3: the first ten minutes

1. **0:00** The opening above.
2. **0:40** Rook at the door, two lines and a choice (text only): "The list says say hello. But Kit found a button in the
   maze, just past the north gate. It says not to press it." → "Show me the people." / "Where's the button?" The dev
   answers either: `The bot went to meet the neighbours.{p} I've been meaning to do that myself. Since March.` or
   `The bot went to see about a button.{p} I'd have gone too.`
3. **2:00** The Button (S20) stands near the north gate on day 1. In 40 test mazes the nearest fitting spot was 32 m
   away at the median, within 60 m in 33, within 100 m in 38. When none is within 100 m, the nearest one is used and the
   guide leads there. First step into the maze, after the usual line: `There's a button somewhere near here.{p} I'm not saying that to be helpful.`
4. **3:30** Day 1's list is three people: Rook (the place), Kit (the maze) and Dace, who hears the
   walls move and so leads into the first build. The others are there and are not homework. Sol is not on it: he says
   nothing to a newcomer. Its words change
   with it: `There's a list on the board.{p} The bot could do the list. Or something more interesting.`, `Three hellos, bot. Rook, Kit and Dace.{p} If it gets awkward, blame me. I wrote both sides.` and, when done, `Three hellos.{p} That's more than I managed today.`
5. The clock stands still while the journal or the chart board is open, on day 1 only. A talk and the duty board already
   hold it. Today the players who read most spend 123 of the first 300 seconds in the journal, and 23% of them have met
   three people by 18:00, against 81% of those who follow instructions.
6. **The first build** (six minutes on the clock, about eight of play). The view turns to the walls for a few seconds unless the player is moving. Today 28% are in the journal, a talk or their room. Three presses
   on the button bring P23, and its recorded line plays: "Deleting the button. It was asking to be pressed. That's on
   me, really."
   *As built:* the night's fog hides everything past 25 m, so from camp the turned view showed only dark. On this one
   night it lifts for the ten seconds the walls move (`render/sky` `firstBuildSky`). In the yard that shows the high
   walls and the shut gate; the walls that move stand behind them, 72 m or more from the middle, and are seen only from the maze.
7. **The second morning.** The board says `REMOVED  Button.`, the morning beat mentions it, and the button is gone.

## Design 4: the repairs

| | Change | Where |
|---|---|---|
| 1 | The dialogue box shows a whole speech on small screens | `ui/styles/04-dialogue.css` |
| 2 | "It did nothing on the list" only when the player did nothing; otherwise it names what they did (three new lines: jumps, talks, a long walk) | `story/devlog.ts` duskReactions |
| 3 | A maze with no room for a set piece skips that piece. Today it throws, and the HUD and sound stop from day 2 (7 of 991 mazes) | `story/setPieces.ts`, `ui/mapSurvey.ts` |
| 4 | An open house door cannot be broken by someone standing, only by someone crouching at it, so it is meant (P10 stays reachable); a person nearby is offered first | `game/breaks.ts`, `game/interact.ts` |
| 5 | The message buttons can be read | `ui/styles/27-field.css` |
| 6 | Day 1 shows one line: what to do now | `game/guideCoach.ts` |
| 7 | "You are here" and "you can use this" are the same distance at the gate wheel | `game/guide.ts`, `story/northGate.ts` |
| 8 | Rook calls the healer's house Mara's | `story/tour.ts` |
| 9 | The Husk chase moves to night 2, with the gates held open that night. "Stand in the centre" moves to day 3: `The bot would stand in the middle tonight.{p} It's the one spot I've never had to move.` | `story/todos`, `game/todoWatch.ts`, `RunWalls.gatesHeld` |
| 10 | Day 7 can be finished: see below. New ask, in the morning: `At nine tonight the last wall goes up.{p} Be at the sealed door. I'd like somebody to be there.` | `game/todoWatch.ts`, `story/promptWatch.ts`, `story/beats/deadline.ts` |

**Day 7's task.** Today it is asked at 21:00, when the gates have just shut, and Release comes 148 s later. The walk is
271 s at the median. So:
- It is asked at 06:30 and once more at 18:00. It counts from 20:00: standing within 4 m of the sealed door, or inside.
- For a player in camp when the gates shut, Release comes at 148 s as it does today.
- For a player out in the maze by then, Release comes 10 s after they reach the door, or at 420 s if they do not. One who comes
  back to camp is no longer waited for. The
  clock already stands still on that night; only `deadlineBeat`'s moment changes.
- At stage k the choice pinned on night 6 decides the night, and this task is not asked.

## Size and cost

A project. About 52 new recorded lines (32 in the week's thread, 7 in the second test, 13 elsewhere), 10 short text-only
introductions and one new talk, all in 12 translation files. The save format stays as it is, because the
memory is a store of its own; the export file gains one optional block.

Order of building: the memory and its tests, the repairs, the thread, the first ten minutes. Each is its own commit and can
be reviewed alone. Lines are recorded after the owner has approved the words.

## How we will know

- **Test, no repeats:** 200 seeds, three tests of seven days each, with random events, catches, rollbacks, Continue in
  the middle of a day and a Reinstall. No line of the dev's is said twice. New Game says the first line again. Every scene still reaches its end when
  all its lines have been heard.
- **Test, order:** the thread's beats come in order, and the five fixed ones are never lost, for a player who goes to
  bed as soon as the bedroll allows, one who never stands still, and one who talks all day.
- **Test, words:** every new line fits its caption, has a voice file and has 12 translations, and none uses a banned word.
- **Test, room:** all 991 mazes of the earlier check reach day 2 without a throw.
- **The same simulated players again**, against today's numbers. Not run: on 2026-12-27 the owner decided that the 815 old
  players are enough and no more credits are bought. The way to run it is kept in `docs/testing/first-time-players.md`.

| | Today | Target |
|---|---|---|
| Repeated dev lines over a week | 25% | 0% |
| Can explain the story at 30 minutes | 36% | 60% |
| Knows why they are doing it, first ten minutes (0 to 1) | 0.18 | 0.40 |
| Day 3 and day 7 tasks done | 0% | 40% |

The targets are a judgement, not a forecast. Five people who have never seen the game should play it as well.

## As built: where it differs, and what was measured (2026-12-27)

- Rook's talk at the door names Rook but does not count as the day's hello, so Rook's own introduction still comes.
- On day 1, once one of the three hellos is said, the list's card comes before the duty board's.
- A reaction to climbing a wall or stepping into the maze waits up to 25 seconds for the dev to finish a line.
- When every line of one kind has been heard, a lower kind may speak instead of nothing.
- The camera stays under the roof of your own room, so the first view is Rook and not thatch.
- The three dusk lines about the day (`dusk.talks`, `dusk.longwalk`, `dusk.jumps`) and the nine second introductions were
  written while building, after the owner had approved the words above.

The same 40 rule-driven players (not Jev), 90 minutes each, before and after:

| | Before | After |
|---|---|---|
| Dev lines said again in the same game | 2,748 of 6,826 (40%) | 0 of 5,265 |
| First step into the maze, median | 5.3 min | 2.7 min |
| Pressed the button | 0 | 11 |
| Said the three hellos of day 1 | 0 | 6 |
| On day 7 at the end | 7 | 15 |

These players follow rules and understand nothing, so this measures repeats and progress only. The rows above on
explaining the story and knowing why have not been measured on the new version: that needs the Jev players or people.

**After the second round of blind play-throughs** (four agents on the version above; scores in
`docs/testing/first-time-players.md`) these were changed as well:

- **The chase night was empty.** On 20 mazes the nearest Husk was 224 to 836 m of walk from the north gate, and the gates
  stay open about 80 s. Now, 2 s after it could rise, one patrolling Husk is met 9 to 14 cells from a player who is out of
  the camp, out of sight, and drawn toward them; again every 20 s until one gives chase (`game/nightFlow.ts` `meet`,
  `story/beats/loop.ts` `chaseMeetBeat`). Only on this night. For a player standing still 3 to 9 cells outside, a chase
  began within 23 s in all 144 cases tried (24 mazes, lantern on and off).
- **The card always has a next step.** With only an evening's test left, the day's duty comes first and the test stands
  under it. On a free night it says `Sleep in your room, or stay up.`
- **A duty is kept** for 25 s after walking away from it, with a word of warning first.
- **People stop** for up to 3 s for somebody upright who walks up to them from any side, at most twice on one walk
  (`people/sim.ts` `heeds`). A player who crouches is still creeping, and nobody stops.
- **The north gate** turns in 1.6 s and takes a press only when it stands still.
- **Calling a name:** the open ring now says how one is picked. A player had pressed 1, which does nothing.
- **Kit's route** starts for whoever faces the wall by its foot. Its shelves are no longer black from below.
- **A talk is never filmed** from inside or behind furniture as high as a face.
- **Captions and notices** keep off the journal's tabs and the duty board, whose tabs no longer move.
- **Looks:** the herb bed grows sage, lavender, mint and chamomile in place of cones; ivy keeps its leaves when the roots
  glow; names no longer show through your room's walls or lie on each other.

**After the third and fourth rounds** (five more agents, the types that had left; same day):

- **The first chase can be won.** On night 2 the first Husk to see the player stands and stares for 3.5 s, a word on screen
  says it has seen them, and footprints lead home round the corners. The card says how to light the lantern. The hint to
  stay and call a Husk's name keeps off until that test is done.
- **A catch on night 2 goes back to that dusk**, not to the morning: it costs the evening and not the gate, the chores and
  the talks of the day. On every other night a catch goes back as before. The dev says one of three new lines for it
  (`CAUGHT_DUSK`), and the black screen gives one tip. This differs from §7.1 of the beta spec, for that night only.
- **Work takes 20 to 85 seconds.** It took 1 to 3 minutes. "The tasks feel like chores" was the first complaint of the 815
  simulated players (26%). E held strikes every beat. Whoever a duty is with has a word for the work, once a game.
- **Work ends at the bell** in kind words, and no work is begun at dusk.
- **The wall is on the card.** On day 2, after the gate test and the button, free time offers Kit's marks before the chores.
  The marks are crosses of chalk: as pale squares they were taken for boxes in the wall.
- **The chase won has a line of its own.** The two lines for any finished task were spent by then, and the dev was silent.
- **The card is true.** The arrow points where the footprints lead next, the distance across the base is as the crow flies,
  and `here` for the board, a person or a station is where E answers, whichever way the player faces.
- **The open journal has the mouse:** its tabs, pin and buttons can be clicked, the view stays still, and Esc shuts it. Its
  map has a key.
- **A question that ends a first meeting gets an answer:** 23 last words, said as the talk closes.
- **The dev knows what is going on:** nobody sent out to be chased is asked why they are not in bed, nobody at work is
  told they stand still, the glass box is only the fire axe's, and the second good night follows the first.

The same 40 rule-driven players on the final version, 90 minutes each: no crash, 0 of 5,373 spoken lines said again, first
step into the maze at 3.4 min (median), 15 pressed the button, 8 said the three hellos, 11 tried the wall, 13 were on day 7
at the end. A run just before it caught one instruction of the Prompt Mark said twice in the same words; it now takes its
other wording first.

## Calls made here that the owner can overrule

On 2026-12-27 the owner accepted 8 and 9 as built, and chose to change the word and not the look of Kit: page 2 and the
credits now call Kit the "little sister".

1. The owner called the plan "a very good design", so its four open questions are taken as yes: the button on day 1, three
   people instead of nine, a stopped clock while reading on day 1, and the chase on night 2 with the gates open.
2. "A brand new game" means pressing New Game. An ending that reinstalls the game goes on with the story.
3. When there is nothing new to say, silence is better than a repeat.
4. The people in camp follow the same rule as the dev.
5. The cutting rule (P5) stays, and with it "Everyone, together." stays a hard ending, since it needs nobody cut. Today
   160 of the 163 full-week players lose somebody at the day 3 build without knowing why. Now the dev says what a cut is
   at midday on day 3, while the player can still act, and the screen names who is at risk (it already does, from day 3).
   The softer choice is to start the rule on day 4.
6. An ending seen twice plays without the lines already said, and a second night 7 talk offers only new replies.
7. The fact that the exit was never built stays with the night 7 talk. Day 5 only leans toward it.
8. The length of the chores, the catch on night 2 and the wall on day 2's card (above) change earlier rulings. They follow
   from what the blind players said, and each is a number or one condition to put back.
9. Five dev lines and thirty short lines of the camp's were written after the owner approved the words above: the three for
   a catch on night 2, the chase won, the second good night, six words of thanks, 23 last words and one line on the card.
