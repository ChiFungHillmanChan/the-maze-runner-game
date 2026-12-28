# The beta build: the script

Companion to `2026-12-01-beta-build-design.md` (§ numbers refer to it). Every player-facing string of the beta's story lives here with a stable id. Code copies these strings exactly; any change goes through this file first.

## S1 Conventions
- **Banned words:** `tests/ip-names.test.ts` bans "cage(s)", "runner(s)", "shiftwall", "three rules", "The Box"/"the Box", keeper(s), Glade, "The Creators", Thomas, Ben (and more) in player-facing strings. In this script the design's "cage" is always **the lift**. Code identifiers may keep `cage`.
- **Stages:** `b` Bot (Humanity 0–4), `o` Odd bot (5–9), `s` Suspicion (10–14), `k` Knows (15+). A line block with stage keys picks the player's current stage; if a stage is missing, use the nearest lower one.
- **Markup inside dev lines** (the caption typer, §17.1):
  - `{p}` pause 600 ms; `{p2}` 1200 ms.
  - `{del:N}` backspace the last N characters (typed then deleted, ~40 ms each).
  - `{name}`, `{n}`, `{day}`, `{zone}`, `{husk}`, `{person}`: filled by code.
  - `…` pauses 300 ms on its own.
- **Pools:** where a block lists several lines for one slot, pick one not used in the last 3 picks of that slot (seeded by the run).
- Patch-note tags are exactly: `FIXED`, `ADDED`, `REMOVED`, `KNOWN`, `NEXT`, `EMPTIED`, `ERROR`, `RESTORED`.
- The dev never says "she" or "he" about the player. Before the dev knows, the player is "the bot" or "it"; after, "you".

---

## S2 The opening

| id | When | Line |
|---|---|---|
| open.black | Black screen, first run | `Test #{n} started.` (white mono, typed) |
| open.wake | Waking, day 1 12:00 (mouth full, fork glyph) | "…OK.{p} Bot, get up." |
| open.moved | First input within 10 s | "Good. It moves." |
| open.moved_late | First input after 30 s | "There we go.{p} Thought I'd have to restart it." |
| open.people | You ask Rook for the people (2026-12-26) | "The bot went to meet the neighbours.{p} I've been meaning to do that myself. Since March." |
| open.button | You ask Rook for the button (2026-12-26) | "The bot went to see about a button.{p} I'd have gone too." |
| open.board_hint | 12:15 if the board not yet read | "There's a list on the board.{p} The bot could do the list. Or something more interesting." |
| open.backtowork | 12:30 | "Back to work." |
| open.idle2 | Second No Response, on waking | "Again?" |
| open.idle3 | Third No Response, on waking | "Fine. I'm writing it down." (the Today card gains "Get up" at the top, typed in pen) |
| open.dusk1 | Day 1 18:00, first words at the editor | "OK. I'm home. Let me read the log…" |
| open.build1 | Day 1 21:00, before the first build | "First build. Let's see if it breaks." |

---

## S3 Lunch (12:30–13:30, days 2–7)
Lunch plays: one opener, one or two morning reactions (from the log since 06:00, highest priority first, §S4.0), one closer. Fork glyph on all.

### S3.1 Openers
| stage | pool |
|---|---|
| b | "Lunch. Let's see what the bot did." / "Rice again. OK. Log." / "Five minutes. Log." |
| o | "Let's see what the bot did this morning.{p} …Huh." / "The bot's log is longer than mine today." / "Lunch. And the log. In that order.{p} No, the log first." |
| s | "OK. Log.{p} …What are you doing." / "I've been thinking about this log all morning." / "I skipped the queue at the noodle place to read this." |
| k | "Hi.{p} It's lunch. Are you eating? Can you eat?" / "Back. Tell me what you did.{p} I mean, I'll read it." / "I got iced lemon tea. Less sweet.{p} Don't know why I'm telling you." |

### S3.2 Morning reactions
| id | Morning log | b | o | s | k |
|---|---|---|---|---|---|
| lunch.base | Stayed in the base all morning | "It's been in the base all morning. Fine." | "Still in the base. Is it… shy?" | "You haven't left the base." | "Staying in today? That's fine." |
| lunch.out | Went into the maze | "It went into the maze. In daylight. OK." | "Out in the maze again. Mapping, I guess." | "Where are you going out there?" | "Be back before the gates close." |
| lunch.wall | At or on a wall | "It's at the wall again." | "Why is it always at the wall." | "You really want to get up there." | "Is the view good? I never went up." |
| lunch.talk | Talked to one person 3+ times | "It talked to {person} {n} times. Testing, sure." | "{person}, {n} times. Bots don't have favourites." | "You like {person}." | "{person} likes you too, I think." |
| lunch.cut | Was in `_cut/` | "It's in _cut/?{p2} How." | "How does it keep getting into _cut/." | "What are you doing down there." | "Please be careful down there." |
| lunch.axe | Picked up an axe | "It's holding an axe I can't see.{p} The texture's missing. Whose axe is that?" | "That axe again." | "Bram's axe. I forgot I made that." | "Bram would've liked you." |
| lunch.room | Placed something in the room | "It moved furniture." | "It's decorating.{p} Bots don't decorate." | "Your room looks nicer than mine." | "Nice room." |
| lunch.sleep | Slept most of the morning | "It's asleep. In the daytime." | "Sleeping again." | "Are you tired?{p} Can you be tired?" | "Sleep if you need to." |
| lunch.none | Nothing notable | "Nothing much. Good." | "Quiet morning." | "Quiet.{p} Too quiet, for you." | "Quiet morning. Me too." |

### S3.3 Closers
| stage | pool |
|---|---|
| b | "Back to work." / "OK. Work." |
| o | "Back to work. Don't get stuck." / "Work. Try not to break anything." |
| s | "Back to work.{p} I'll be thinking about it." / "Gotta go. Behave." |
| k | "I have to go. Be careful out there." / "Back at six. Wait for me." |

---

## S4 Dusk: the dev reads the log (18:00–21:00)
Dusk plays: an opener (S4.1), up to two event reactions (S4.2, by priority S4.0), one editing remark (S4.3), and the build call (S4.4). The first reaction is always about something the player did today; if nothing qualifies, `dusk.none`.

### S4.0 Priority (highest first)
rescue, delete, cutdown_first, swap_console_seen, chain2, chain1, glass, shaft, door, gray_return, climb, sunset, stack, callright, callwrong, caught, fell, vault, breakdoor, truck, hithusk, shortcut, texture, talkmany, room, walkback, sleep, todo_fast, talks, longwalk, jumps, todo_none, none.

### S4.1 Openers
| stage | pool |
|---|---|
| b | "OK. I'm home. Log." / "Editor's open. Let's see." / "Long day. Let's see what the bot did." |
| o | "Home. OK, what did it do today." / "Log first, dinner later." / "Opened the editor.{p} Opened the log first, actually." |
| s | "I've been waiting all day to read this." / "OK. Let's see what you did." / "I'm home.{p} I know you can't hear me. Probably." |
| k | "I'm home. Hi." / "Hey. Long day?" / "Back. I missed this place.{p} Weird thing to say about a level." |

### S4.2 Event reactions
| id | Log event | b | o | s | k |
|---|---|---|---|---|---|
| dusk.climb | Climbed a finished wall and walked on top (P1) | "Why can the bot climb walls?" | "It climbed again. Is it… learning?" | "A bot wouldn't keep doing that." | "You really like it up there, huh.{p} I still have to fix it. Sorry." |
| dusk.texture | Climbed a white-model wall (P2) | "It climbed the white walls. They're not even done.{p} Fine, I'll texture that bit." | "It keeps climbing the unfinished parts. Is it… helping?" | "Every wall you touch, I have to finish. Are you doing that on purpose?" | "You're finishing my map for me, one wall at a time." |
| dusk.sunset | Sat on a wall top at sunset, didn't walk (P19) | "It climbed up and… sat there.{p} Stuck?" | "It sat on the wall for the whole sunset." | "…Bots don't sit down." | "Was it nice? The sunset?" |
| dusk.sunset3 | Day 3+ of sunsets, first time (bench) | — | "I won't fix that spot.{p} It's yours." | "I won't fix that spot. It's yours." | "I won't fix that spot. It's yours.{p} I put a bench there." |
| dusk.shortcut | Same shortcut 3× (P3) | "That path shouldn't exist." | "It found a shortcut. Closed." | "You found my shortcut. Sorry, I'm closing it." | "Clever. Still closing it." |
| dusk.talkmany | Talked to one person 10+ times (P4) | "It talked to {person} {n} times. Huh. Someone likes them." | "{person} gets more lines. The bot asked for it. Kind of." | "I wrote {person} three new lines. For you." | "I wrote {person} new lines. Tell me if they're bad." |
| dusk.cut_warn | Someone at 0 interactions one day (day 2+) | "Nobody talked to {person} today." | "{person}: zero. Again." | "You didn't talk to {person} today.{p} You know what happens." | "Talk to {person} tomorrow. Please." |
| dusk.cut | A cut happens tonight (P5) | "Nobody uses this character. Cutting." | "{person}. Zero interactions, two days. Cutting." | "I'm cutting {person}.{p} You could've stopped it." | "I don't want to cut {person}.{p} The rule's the rule. I wrote the rule. …" |
| dusk.hithusk | Hit or burned a Husk (P6) | "Too easy." | "It hit a Husk. Making them faster." | "You hurt one of them. They used to be people, you know.{p} Characters. Same thing." | "Don't hit them. Please. They were mine." |
| dusk.sleep | Asleep 60%+ of the day (P7) | "Is the bot stuck?" | "It slept all day. Adding 'Get up' to the list." | "You slept all day. Bad day?" | "Rest. I'll take 'Get up' off the list tomorrow." |
| dusk.door | Used the door tool (P8) | "How does a bot have edit rights?" | "A door. A pink door. Who gave it that." | "You found the door tool. I hid that." | "You can keep the tool. The doors, though… they go at the build." |
| dusk.vault | Entered a vault (P9) | "Who went in there?" | "It got into the vault. Making it shorter." | "You got into the vault. In the middle of the night." | "Find anything good in the vault?" |
| dusk.breakdoor | Broke a house door (P10) | "Why break it?" | "It broke {person}'s door. Doors are getting stronger." | "Why did you break {person}'s door?" | "{person} was upset about the door.{p} So was I." |
| dusk.truck | Drove into a wall (P11) | "That truck isn't for that." | "Truck, wall. Again. Lowering the speed." | "You drive like my brother." | "Are you OK? The truck's fine. You?" |
| dusk.stack | 10+ items on one cell (P20) | "Why is there a pile of wood by the wall?" | "It's stacking things. Toward the top. Huh." | "It won't reach. It's 25 metres max. I did the maths." | "It won't reach. Ask Kit." |
| dusk.chain1 | Cut the lift chain (P13) | "Who went into _cut/?" | "Who cut the chain? Thicker chain." | "You went down there. You saw them." | (cannot happen: chain events before Knows only reach k if late) "You saw them. I'm sorry I put them there." |
| dusk.chain2 | Cut the thick chain (P14) | "Fine. No button." | "It cut the thick one. Removing the button." | "OK, no more button.{p} Stop going down there." | "I'm taking the button off. Not to stop you. To stop me looking." |
| dusk.glass | Broke the fire-axe glass (P16) | "Glass, broken. Replaced." | "It broke the glass to get the fire axe. Of course it did." | "Tamsin saw that, you know." | "Break glass in case of fire. Was there a fire?" |
| dusk.shaft | Climbed the shaft (P15) | "Something climbed the shaft. Adding a lid." | "It climbed up the shaft. Forty metres. Lid." | "You climbed out of there. With your hands." | "You climbed forty metres to get out. Lid's going on. Sorry." |
| dusk.cutdown_first | First time in `_cut/` | "It's been in _cut/." | "It walked past all of them. In the dark." | "You've seen the beds." | "You've seen them. Now you know what I do with characters." |
| dusk.rescue | Rescued a Husk (P17) | "…{husk}'s back?{p} I didn't do that." | "{husk} is back on the roster. How." | "You brought {husk} back." | "You brought {husk} back.{p2} Thank you." |
| dusk.delete | Deleted a name (P18) | "It used the delete tool.{p} On {husk}." | "{husk}'s gone. Really gone. It's not in any file." | "You deleted {husk}. I can't undo that. Nobody can." | "Why?" |
| dusk.callright | Called a Husk's right name | "How does it know their names?" | "It called {husk} by name. That's not in the bot's data." | "You know their names." | "You learned {husk}'s name. I almost forgot it." |
| dusk.callwrong | Called a wrong name | "It shouted the wrong name at a Husk.{p} Bug?" | "Wrong name. They hate that." | "Wrong name. They're faster when you get it wrong." | "Close. Not that one." |
| dusk.caught | Caught by a Husk (rolled back today) | "It got caught. Rolled back. Fine." | "Caught again. The log says it was {husk}." | "{husk} caught you. Again. Careful, three's a pattern." | "Are you OK? It's just a rollback. I think." |
| dusk.fell | Fell over 10 m | "Bot fell. Respawned." | "It fell off the wall. Again." | "You fell. That's a long way." | "Don't fall. I can respawn you but I don't like it." |
| dusk.gray_return | Came back from outside the outer wall (rollback) | "Where did it go? The log just stops." | "It went outside the map. There's nothing out there.{p} Is there?" | "You went outside. What's out there? I never looked." | "What did you see out there?" |
| dusk.room | Placed things in the room | "It's moving the furniture." | "It's decorating. Bots don't decorate." | "Your room's starting to look like someone lives there." | "I like what you did with the room." |
| dusk.walkback | Walked back the way it came | "It turned around. Pathfinding bug?" | "It went back. For nothing. Like it forgot something." | "You went back. Did you forget something?" | "Did you find what you went back for?" |
| dusk.todo_fast | Finished a TODO by the shortest route | "Fast. Good bot." | "Quick. Efficient. Weird today, though." | "Fast. Too fast. Like you wanted it done." | "You don't have to do those any more." |
| dusk.talks | Did no TODO, talked to 3 or more people (added 2026-12-26) | "Nothing on the list.{p} But it said hello to {n} people. I haven't said hello to {n} people since spring." | — | "Nothing on the list.{p} But you said hello to {n} people. I haven't said hello to {n} people since spring." | — |
| dusk.longwalk | Did no TODO, walked 150 or more cells of the maze (added 2026-12-26) | "It walked a long way today, and not to anywhere.{p} I do that too, when the code won't compile." | — | "You walked a long way today, and not to anywhere.{p} I do that too, when the code won't compile." | — |
| dusk.jumps | Did no TODO, jumped 15 or more times (added 2026-12-26) | "The log says it jumped {n} times.{p} Nothing to jump over. It just seemed to like the landing." | — | "The log says you jumped {n} times.{p} Nothing to jump over. You just seemed to like the landing." | — |
| dusk.todo_none | Did nothing at all today (2026-12-26: it was "no TODO") | "It did nothing on the list." | "Nothing on the list. Again." | "You skipped the list. On purpose?" | "Good. Skip them." |
| dusk.swap_console_seen | Stood at the console by day | "Why is it staring at my console?" | "It keeps looking at the console." | "That's mine." | "That's mine. …You can look." |
| dusk.none | Nothing notable | "Nothing interesting today. Good." | "Quiet day for the bot." | "Quiet day. You OK?" | "Quiet day. Those are nice too." |

### S4.3 Editing remarks (one per dusk, pool, all stages)
"Moving this wall a bit…" / "Who put a tree here. Me. I did." / "Dace's lines need work." / "{zone} looks wrong. Fixing." / "Two more hours. Then sleep." / "I should eat." / "The sky's still a placeholder." / "This corner. I hate this corner." / "Kit's bell is too loud. Leaving it." / "Is the fountain supposed to make a sound? Note to self." / "Tamsin needs another line. Something about tea." / "Saving. Saving. Saving." / "Undo. Undo. No, redo."

### S4.4 The build call (at 20:59)
| stage | pool |
|---|---|
| b | "Building." / "Build." / "OK. Build." |
| o | "Building. Hold still." / "Build. Don't be on a wall." |
| s | "Building. Wherever you are, hold on." / "Here it goes." |
| k | "Building. Hold on to something." / "Building. See you at the other side." |

### S4.5 Night (no narration, except these)
| id | When | Line |
|---|---|---|
| night.00 | 00:00 build, stage s or k | "Midnight build. One zone." |
| night.03 | 03:00 build, any stage | (none: asleep). The log in the console shows `……` |
| night.dawn | 05:00 hotfix, stage k only | "Hotfix. Then bed. Night." |

---

## S5 Ending lines (inside each ending's scene)
| ending | lines (in order) | card |
|---|---|---|
| nowall | "Fine. No walls. Happy now?" · "…A maze game with no walls. Is it still a maze game?" · (dusk, restoring) "Restoring the backup." | "The maze lost." |
| sunset | "Three years making this.{p} First time I think it looks good." | "One thing in this game is finished." |
| crash | "Why did that happen? I need to check the log." · (next dusk) "Oh, it was you. Why stack so much wood?" | "Level_01 is not responding." |
| write | "That background…{p} I didn't write that." · "…You wrote it better than me." | "You have a name. They don't." |
| swap | (the original dev, from inside the maze) "…Who are you? Why am I in here?" · "It's cold in here." | "You're them now." |
| double | "The new protagonist works much better. Doesn't climb things." | "You were cut." |
| bin | "Huh. Why is there one more item?" | "You were treated as trash." |
| out | (asleep, no line) | "Without you, the test was faster." |
| stay | (no line) | "They never finished a single game." |
| first | (no line; the tiny game's credits) | "The first game they made had an exit." |
| white | (door tool) "How does a bot have edit rights?" · ("Let me go") "I didn't write you a background… there's nothing out there that can draw you." | "There's no place for you out there." |
| ship | "Test complete. Everything passed." · "…Thanks, bot." · (not clean) "Not perfect. Good enough to ship." · (knows) "Sorry." | "You were a very good test program." |
| all | "No cap. The game's going to be a mess." · "…Let it be a mess." | "Nobody was cut." |
| coop | "Your walls are ugly." · "…Keeping them." · (seen first) "Like my first one." | "Co-developed by: you." |
| strike | "Why isn't anyone moving?" · "…What do you all want?" | "Build failed: all characters unresponsive." |
| clear | "A game with nobody in it. Is it still a game?" · "…I'm done." | "Just you." |
| idle | "No response?" · "…I'll deal with you after lunch." | "Test not started." |
| axed | "The bot's farming…" · "Forget it." | "Nobody will open this file again." |
| scare | "…No way." · "I'm reinstalling." | "They weren't ready." |
| dc | "You disconnected. The whole build's broken." | "Build interrupted." |
| late (egg) | "You're a week late. I used another bot." | "It got done without you." |

### S5.1 Night-7 all-night line for Co-Developer's teach
coop.cap: "The cap isn't mine to decide. The board decides… and _cut/ still has people in it."

### S5.2 Ending scene texts (non-dev)
| id | Text |
|---|---|
| ship.notes | `EMPTIED  _cut/ (11 items)` (count = items actually emptied) |
| all.notes | `REMOVED  Roster cap.` |
| double.notes | `REMOVED  Protagonist.` / `ADDED    Protagonist (v0.2 restored).` |
| clear.notes | `REMOVED  All characters (reason: deleted by test bot).` |
| strike.error | `ERROR  All characters unresponsive.` |
| bin.bar | `Emptying _cut/ ({n} items)` |
| crash.text | `Level_01 is not responding.` |
| scare.window | Title `Uninstalling` · body `Removing UNSUPERVISED…` · bar label `{pct}%` (moves 1% every 1.5 s, then the card) |
| axed.folder | Folder name `forgotten_names_final_v3` · `Last modified: 3 days ago` |
| out.log | `Bot disconnected. Test ran a lot faster.` |
| first.credits | `MAZE!!` · `Made by mzkid99` · `Thanks for playing!` · `(c) 2009` |
| grey.jump | `Jump Bun` · `last modified 2014` (the label over its world in the grey zone; added by grey) |
| grey.rally | `Night Rally` · `last modified 2016` (the label over its world in the grey zone; added by grey) |
| grey.pal | `Pocket Pal` · `last modified 2018` (the label over its world in the grey zone; added by grey) |
| grey.signal | `Last Signal` · `last modified 2020` (the label over its world in the grey zone; added by grey) |
| grey.untitled | `untitled_project_5` · `last modified 2022` (the label over its world in the grey zone; added by grey) |
| grey.maze | `MAZE!!` · `last modified 2009` (the label over its world in the grey zone; added by grey) |
| coop.credits | `Developed by` · `the dev` · `{name or "Protagonist (unnamed)"}` |
| late.board | seven slips titled `Patch 0.7.1` … `Patch 0.7.7`, the last `REMOVED  Test bot (unresponsive 7 days).` |

---

## S6 The dev remembers

### S6.1 First line of the next run or rollback, after each ending
| ending | line |
|---|---|
| nowall | "Walls are back. Don't." |
| sunset | "New build. I left the bench in." |
| crash | "Restarted. Something stacked fifty things on one tile.{p} I added a limit." |
| write | "Test #{n}. Someone left a name in my files. I kept it." |
| swap | "I had a dream last night…{p} Never mind. Test #{n}." |
| double | "New protagonist didn't work out. Bringing the old one back. You." |
| bin | "Something weird in the bin last night. Rolling back." |
| out | "The bot disconnected last night. Reconnected. Huh." |
| stay | "New install. I found an old game folder open. Weird." |
| first | "New install. Why was MAZE!! running? I haven't opened that in years." |
| white | "Rolled back. There was a door where there shouldn't be." |
| ship | "New version. Same as last time, please." |
| all | "New project. This time… I'm keeping all of them." |
| coop | "New install. Your chair's still here." |
| strike | "Rolled back. Nobody's going to strike today. Right?" |
| clear | "New install. I put everyone back. Don't." |
| idle | (on the next waking) see open.idle2 / open.idle3 |
| axed | "…I opened it again.{p} Don't make me regret it." |
| scare | "Was that you last time?" |
| dc | "Rolled back. Don't close the game during a build." |
| late | "Oh. You came back." |

### S6.2 Seeing an ending again
| ending | 2nd time | 3rd+ time |
|---|---|---|
| nowall | "No walls. Again. You're very consistent." | "I should just make a mode with no walls." |
| sunset | "Again? …Yeah. Again." | "Every time. It's still good." |
| crash | "Different seed, same pile." | "You know the limit's fifty. You know." |
| write | "Another name. You're running out of backgrounds." | "How many people are you?" |
| swap | "That dream again." | "Stop taking my chair." |
| double | "Cut again." | "You keep sleeping in that bed." |
| bin | "You were in the bin. Again." | "Stay out of _cut/ on night seven!" |
| out | "Gone again." | "Out there again. Bring me back a photo." |
| stay | "You went back to sit with them." | "They like the company, I think." |
| first | "Played MAZE!! again?" | "It only has three steps. You know that." |
| white | "White. Again. You still don't have a name." | "Write yourself a name first. I'm begging." |
| ship | "Shipped. Again. Thanks, bot." | "We shipped it three times. Nobody bought it." |
| all | "Everyone. Again." | "You always bring them all back." |
| coop | "Your walls are still ugly." | "Our walls." |
| strike | "Another strike." | "Fine! Fine. No build." |
| clear | "Again." | "…" |
| idle | "Again?" | "Fine." |
| axed | "Shelved it again." | "It's always the third day." |
| scare | "You scared me. Again." | "I'm getting used to it." |
| dc | "Stop closing the game during a build." | "The build's fine. You're not." |

### S6.3 Caught (rollback; caption on waking)
| stage | pool |
|---|---|
| b | "Rollback." / "Caught. Again from this morning." |
| o | "Caught by {husk}. Rolling back." / "Again from dawn." |
| s | "{husk} got you. You're OK. It's just this morning again." |
| k | "You're OK. It's morning. It's morning again." |
Same Husk second time (any stage): "{husk}. Twice now." Third time is Stand-In.

---

## S7 Night 6 and night 7

### S7.1 The question (night 6, 21:00)
| id | Text |
|---|---|
| n6.intro | "No build tonight.{p2} I know you're not a bot." |
| n6.ask | (handwritten card) "What do you want?" |
| n6.c.all | "Everyone, together." |
| n6.c.coop | "I want to help you finish it." |
| n6.c.white | "Let me go." |
| n6.c.ship | "You decide." |
| n6.pin | "Pin it" |

### S7.2 Greyed reasons for "Everyone, together." (pencil, first that applies)
| id | Condition | Reason |
|---|---|---|
| n6.r.cut | Someone was cut | "{person} got cut on day {day}. The roster can't take everyone back." |
| n6.r.deleted | Someone was deleted | "You deleted {husk}. I can't undo that." |
| n6.r.left | Husks not rescued | "_cut/ still has {n}." |
| n6.r.none | All met (not greyed) | — |

### S7.3 After the choice
| choice | Line |
|---|---|
| all | "…OK. Tomorrow I won't build. Stay up with me?" |
| coop | "You want to… OK. Tomorrow night the editor's yours." · (first seen) "I made a game with an exit once. When I was fifteen." |
| white | "OK. I'll open the door." |
| ship | "OK. I'll ship it.{p2} Sorry." |

### S7.4 Night 7 with "Everyone": the long talk
Six exchanges, 21:00 to 05:00. Each: the dev's lines, three replies (any is fine), the dev's answer to each. Board UI, handwritten.

1. **Why**
   - Dev: "Can I tell you why I make games?"
   - Replies: "Tell me." / "Why?" / "You don't have to."
   - Answers: "When I was fifteen I made a maze with three steps. My mum played it. She said 'that's it?'{p} I've been making it longer ever since." / (same) / "I want to. Nobody asks."
2. **The day job**
   - Dev: "I have a job. A real one. Spreadsheets."
   - Replies: "Do you like it?" / "Quit." / "Spreadsheets are a maze too."
   - Answers: "It pays for the computer." / "Ha. Then who pays for the computer." / "…OK, that's good. I'm stealing that."
3. **The cut characters**
   - Dev: "I cut nine of them before you got here. They were too many. I couldn't finish them all."
   - Replies: "They waited for you." / "You could've told me." / "Juno was still waiting."
   - Answers: "I know. Every night, at the door." / "I didn't know you were someone to tell." / "'Wait for me, I'm coming.' That was her only line. I never wrote the second one."
4. **The exit**
   - Dev: "I never built the exit. Did you know that? It's still a TODO."
   - Replies: "Why not?" / "Build it now." / "We don't need one."
   - Answers: "Because when it's done, it's done. Then you all just… leave." / "Tomorrow. With a big door." / "…Maybe you don't."
5. **What you are**
   - Dev: "What are you? You don't have to answer."
   - Replies: "I don't know." / "A test." / "Someone you made."
   - Answers: "Me neither, about me." / "You're the only test that ever passed." / "Then I made one good thing."
6. **Morning**
   - Dev: "It's almost five. Hotfix time.{p} I'm not going to fix anything."
   - Replies: "Good." / "Sleep." / "Thank you."
   - Answers: "Good." / "After. I want to see this." / "No. Thank you."
- On a later night 7 of the same game only the replies whose answer was not heard are offered. With every answer heard, the dev says once, at 21:00: "We've said all of it.{p} Stay anyway?" (added 2026-12-26)
- At dawn: the last patch notes slip `REMOVED  Roster cap.` then the Everyone scene.

### S7.5 Night 7 without Everyone (Release; the dev's lines before the build)
| stage | Line |
|---|---|
| b | "Last night. Build, then ship." |
| o | "Last night. Weird week. Build, then ship." |
| s | "Last night. I don't know what you are. Shipping anyway." |
| k (chose "You decide.") | "I'm emptying _cut/ first. Don't watch." |

---

## S8 The board: messages and notes

### S8.1 The player's five messages
msg.human "I'm human." · msg.out "Let me out." · msg.who "Who are you?" · msg.walls "Why are there walls?" · msg.thanks "Thank you."

### S8.2 The dev's replies (at dusk, stuck under the slip; also spoken)
| msg | b | o | s | k |
|---|---|---|---|---|
| human | (Humanity < 10 → Too Soon) | (→ Too Soon) | "…I knew it." (+5) | "I know." |
| out | (→ Too Soon) | (→ Too Soon) | "There's no exit yet. That's the problem." | "I'm working on it. Really." |
| who | "Who wrote this? Debug message?" | "The bot's asking who I am. Funny bug." | "I make this game. That's all I am, lately." | "Just someone who makes games badly." |
| walls | "It's a maze game." | "Because it's a maze. Why is the bot asking?" | "Because without walls there's no game.{p} I think." | "I don't know any more. Habit." |
| thanks | "?" | "Thank… who's writing these?" | "…You're welcome. For what?" | "Thank you. For staying." |

### S8.3 The dev's notes (Today tab, once the dev knows)
| day | note |
|---|---|
| any first | "If there's really someone there: you don't have to do these." |
| 2 | "Tove's new. Be nice to her. I don't know who she is yet." |
| 3 | "Nobody gets cut if you talk to them. That's the rule. I'm sorry it's a rule." |
| 4 | "The mementos go back to the landmarks. Or don't. Your call." |
| 5 | "Tomorrow night I'll ask you something." |
| 6 | "The board says cut one. Don't." |
| 7 | "Last day. Stay close to the base tonight." |

---

## S9 People's lines (beta-only additions; existing routine lines stay)
| id | Who | When | Line |
|---|---|---|---|
| rook.door1 | Rook | Day 1, by your door (2026-12-26) | "The list says say hello." |
| rook.door2 | Rook | after it | "But Kit found a button in the maze, just past the north gate. It says not to press it." |
| rook.door_people | You | your first answer | "Show me the people." |
| rook.door_button | You | your second answer | "Where's the button?" |
| rook.todo | Rook | Morning, first talk | "Board's up. Today it wants: {todo}." |
| rook.todo_none | Rook | Morning, after notes replace the TODO | "Board's got a note on it, not a list. Never seen that." |
| rook.trustlow | Rook | Trust < 30 | "You've been doing things that get people hurt. Stop." |
| rook.chain | Rook | Sees the chain cut | "Don't go down there. The last one who went down… I can't remember their name." |
| rook.gotin | Rook | Morning after Husks came through the north wall | "Something got in last night. The fences are down and the sheep are everywhere." |
| rook.unnamed | Rook | Morning an unnamed character arrives | "New one in the lift. No face. Don't stare." |
| rook.strike | Rook | Asked "Don't move tonight." | "Nobody moves. Got it." |
| mara.patch | Mara | After a chase | "Sit. You're bleeding. Again." |
| mara.gloves_ask | Mara | Climb ladder step 3, you ask | "Gloves? Bring me two cloth." |
| mara.gloves_give | Mara | With 2 cloth | "Here. Don't touch the spikes anyway." |
| mara.lena | Mara | Trust ≥ 70, ask about the box | "Someone used to call me something else. I don't remember what." |
| pell.map | Pell | Morning | "Map's updated. Still no exit. I've walked every corridor." |
| pell.todo | Pell | Asked about the exit | "It's like it was never drawn." |
| kit.chalk1 | Kit | Day 1 before dusk at the north wall | "Hey. Try my route. Eleven marks. Don't look down." |
| kit.chalk2 | Kit | After step 1 | "They raised it. I added two marks." |
| kit.spikes | Kit | After step 2 | "Spikes now. You'll want gloves. Mara can sew." |
| kit.air | Kit | After step 3 | "There's something up top you can't see. Like glass. Try at night." |
| kit.smooth | Kit | After step 4 | "Finished walls have no gaps. Try the white ones out past the edge." |
| kit.bell | Kit | 18:00 | "Bell!" |
| hollis.camp | Hollis | Asked about the old camp | "There's an old camp by the Duskmere wall. Older than us. There's a list of names there." |
| lio.drive | Lio | Asked to drive | "I'll teach you. Husks come to the noise, so don't stop." |
| tamsin.tea | Tamsin | Any talk | "Iced lemon tea, less sweet." |
| tamsin.glass | Tamsin | Saw the glass broken | "That case was for fires. Was there a fire?" |
| tamsin.fen | Tamsin | You say Fen's line | "…Fen?{p} Where did you hear that?" (teaches Fen) |
| sol.leaves | Sol | Asked about trees | "Out past the third ring the trees have no leaves. Like nobody finished them." |
| dace.build | Dace | Dusk | "Tonight it's {zone}. I can hear it already." |
| dace.tape | Dace | Asked about the tape | "Found it in the maze. Someone whispering. Take it, it scares me." |
| dace.tape_ask | Talk option | Dace, while Wren's name is not learned (asks about the tape) | "What's on that tape?" (added by review-story, reworded 2026-12-27: players had not heard of a tape) |
| mara.lena_ask | Talk option | Mara, trust ≥ 70, until asked (asks about the box) | "The box's password starts with your name?" (added by gaps-loop) |
| pell.todo_ask | Talk option | Pell, until asked (asks about the exit) | "Where's the exit?" (added by gaps-loop) |
| hollis.camp_ask | Talk option | Hollis, until asked (asks about the old camp) | "Anything out there older than the base?" (added by gaps-loop) |
| lio.drive_ask | Talk option | Lio, until asked (asks to drive) | "Can you teach me to drive?" (added by gaps-loop) |
| sol.leaves_ask | Talk option | Sol, until asked (asks about trees) | "Know anything about the trees out there?" (added by gaps-loop) |
| kit.arrows_ask | Talk option | Kit, once you have stood by her chalk, until asked | "Are those your chalk arrows in the maze?" (added 2026-12-28, blind round 7, like the next five) |
| kit.arrows | Kit | Asked that | "Mine. One of them goes back to the same place every night, like it dropped something there. So I marked the way. The chalk was just in my pocket one day." |
| kit.back_ask | Talk option | Kit, once the first name is home, until told | "{who} is back." |
| kit.back | Kit | Told that | "I know. The count was one over today. I looked twice. This time there was somebody there." |
| rook.missing_ask | Talk option | Rook, once for each person cut by the rule and each lost name you know | "There was somebody called {who}." |
| rook.missing | Rook | Told that | "{who}? I don't know that one. I should. …{who}. There, said aloud, once. We keep the place." |
| tove.arrive | Tove | Day 2, out of the lift | "Hi. I'm Tove. I think. Is that right?" |
| tove.copy | Tove | Copies yesterday's top action | climb: "I tried the wall. Like you." · doors: "I broke a door. Like you." · sunset: "I sat and watched it go down. Like you." · talk: "I talked to everyone. Like you." |
| bram.wood | Bram (Husk) | Swing the axe near NPC_05 | "Wood…" |
| bram.enough | Bram (rescued) | Sees a stack of 10+ | "…That's enough." |
| unnamed.any | Unnamed character | Any talk | "(unwritten)" |
| any.strike_opt | Talk option | Trust ≥ 70, before dusk | "Don't move tonight." |
| any.strike_ok | Anyone but Rook | Asked "Don't move tonight." | "By the fire at nine. I won't move." (added by cast) |
| any.strike_end | Your reply | After their answer to "Don't move tonight." (ends the talk) | "All right." (added by cast) |
| unnamed.leave | Your reply | After "(unwritten)" (ends the talk) | "…" (added by cast) |

---

## S10 Husks
| plate | old line (repeated at night, said in sleep by day) | extra sleep talk |
|---|---|---|
| NPC_01 Ivo | "This map's wrong…" | "Left at the fountain. No. The other fountain." |
| NPC_02 Cass | "What number am I?" | "I've been here since morning." |
| NPC_03 Oren | "The water still has no sound." | "Listen. Nothing." |
| NPC_04 Juno | "Wait for me, I'm coming." | (crouch 10 s) "…it's me, Juno." |
| NPC_05 Bram | "Not enough wood." | "One more tree." |
| NPC_06 Ewan | "The fence… has to be fixed before dawn." | "Hold the post. Hold it." |
| NPC_07 Fen | "Iced lemon tea, less sweet." | "No ice. Less sweet." |
| NPC_08 Wren | (whispers, too quiet: shows as `(…)`) | (crouch, in `_cut/` only) "Wren. My name's Wren." |
| NPC_09 Arlo | "I only got here on day 34." | "Am I late? Am I late." |
| NPC_10 Remy | (in your voice, things you've never said) | "I almost made it last time." / "You're wearing my shirt." / "Don't sleep in my bed." / "Turn left. No, the other left." / "They'll fix the wall. They always fix the wall." / "Is it still a TODO?" |
| NPC_11+ (cut this run) | their own last routine line, slowed | "(…)" |

Called right, each Husk says once, softly: "…Yes." (Juno: "I'm here.", Remy: "Took you long enough.")

---

## S11 Floating dev notes (visible only from wall tops)
| id | Where | Text |
|---|---|---|
| note.cass | Above the Ashen Reach statue | `// Cass statue: waiting on art` |
| note.oren | Above the Mossdeep fountain | `// Fountain: Oren's side quest cut` |
| note.ivo | Above the Chart House | `// Ivo's map: use Pell instead` |
| note.exit | Above the sealed zone's exit cell | `// Exit: TODO` |
| note.pink | Above the pink outer stretch | `// Known issue: this stretch passes at 03:00` |
| note.sky | High over the base | `// sky: placeholder` |
| note.trees | Over the forest | `// trees: leaves later` |
| note.base | Over the north gate | `// spawn: base centre (v0.1 was the lift)` |
| note.lift | Over the lift | `// do not ship with _cut/ full` |
| note.walls | Over a random junction | `// TODO: make the walls mean something` |
| note.eat | Over the kitchen | `// remember to eat` |
| note.bench | Beside the sunset bench (after day 3) | `// left this for you` |
| note.white | Over the white ring | `// outer ring: untextured, fix before release` |
| note.gray | Facing the grey zone | `// nothing past here. don't look.` |
| note.first | On the `// TODO` cell after The First Game | `// made one when I was 15. can make this one.` |

---

## S12 Keepsakes (shelf name · hint, typed in mono on close-up)
| ending | keepsake | hint |
|---|---|---|
| nowall | A chunk of wall | "With no walls you could walk straight to every landmark. Names you learn stay learned. And the pink stretch passes at 03:00, every night." |
| sunset | A sunset photo | "Each sunset counts. Seven is fourteen. One more human thing and they'll know." |
| crash | A frozen log (shakes) | "You'll never stack your way up. Thirty metres. Climb." |
| write | Your door plate · Script page 7 | "The console next to the terminal says: developer only, except 03:00 to 05:00." |
| swap | Coffee mug, "project #7" | "They said it was cold in there. They get scared too." |
| double | Grey plate "NPC_10" | "NPC_10 was you. Their name is in your pocket. Everyone means all ten." |
| bin | Recycle-bin icon, one item | "Anyone still down there on night seven goes in the bin. Bring them up by night six." |
| out | A tile of grey floor | "Out there, far off, things are glowing." |
| stay | A glowing cube | "There's a page now: abandoned games. Five names. One empty line." |
| first | Floppy disk "mzkid99" | "They made an exit once. Ask them, on night six, if you can help." |
| white | A blank script page | "You can't leave without a name." |
| ship | A game box, one person missing | "Night seven they empty _cut/. What's _cut/?" |
| all | The special credits | "Everyone." |
| coop | The dev's chair | "Your exit fits ten. _cut/ still had people in it." |
| strike | A piece of charcoal | "Together, the build can't move you. And they remembered." |
| clear | An empty name plate | "Deleted is deleted. Everyone needs zero shots." |
| idle | An alarm clock | "Two still minutes and they restart. What would three still days do?" |
| axed | Folder "forgotten_names_final_v3" | "Nobody watching, nobody making. Watch something with them." (the name in quotes, as the floppy's: its backticks showed in the game; changed by review-ui) |
| scare | A message slip, struck through | "Don't tell them. Show them." |
| dc | A small floating piece of wall | "Two broken minutes is enough to reach the sealed zone." |

---

## S13 Terminal and console
| id | Text |
|---|---|
| term.locked | `SCRIPT TERMINAL` · `Pages found: {n}/6` · `Insert all pages to continue.` |
| term.ready | `SCRIPT TERMINAL` · `NAME:` · `BACKGROUND (one line):` |
| term.taken | `Name already in use.` |
| term.cut | `That name belongs to _cut/.` |
| term.rude | `…Fine. I won't change it.` (the dev's mono, not the terminal's) |
| term.empty | `A character needs a name.` |
| term.ok | `Writing character…` · `Done. Printing page 7.` |
| console.locked | `CONSOLE` · `INPUT: developer (except 03:00–05:00)` |
| console.open | `CONSOLE` · `INPUT: (empty)` · log `……` · button `[ TAKE OVER ]` |
| console.knows | `INPUT: developer` · `// I know you're down there.` |
| console.toolate | (after 05:00) `INPUT: developer` |

---

## S14 Script pages
1. **Page 1 (pocket): "Protagonist, v0.1"** — "Grew up by the sea with an older sister, Lena, who patched everyone up. Father ran the camp. Set the box code with the team on day one: L, I, C, O. Afraid of heights. (Cut: afraid of heights. Needs to climb.)"
2. **Page 2 (pocket): "Protagonist, v0.2 — REMY"** — "Remy. City kid. Worked for a café owner who only drank iced lemon tea. Little sister Kit, always climbing things. Was nearly out once; got cut before the last scene. (Note: Remy too similar to v0.1? Start over.)"
3. **Page 3 (vault 1): "Cast list, v0.1 (draft)"** — twenty names, nine struck through by hand: Ivo, Cass, Oren, Juno, Bram, Ewan, Fen, Wren, Arlo. Margin: "too many. cut to ten."
4. **Page 4 (vault 1): "The lift"** — "v0.1: the protagonist arrives in the lift. v0.2: no. Wake in your own room. The lift is for everyone else. Cut characters go to _cut/ under the lift. Don't let the test bot down there."
5. **Page 5 (sealed zone): "Exit"** — "// TODO. Something with a big door. Everyone walks out? Too many to animate. Revisit."
6. **Page 6 (sealed zone): "Why"** — "I keep starting games and not finishing them. This one I'll finish. Seven days to the demo. If it's not done by then I'll ship it anyway."
7. **Page 7 (terminal):** "Name: {typed name}" · "Background: {typed line}" · footer in the dev's hand: "(not mine)"

---

## S15 Special credits
| id | Format |
|---|---|
| cr.title | `Test #{n}` |
| cr.protag | `Protagonist` · `{name}` or `Protagonist (unnamed)` |
| cr.roster | `Roster` heading; rows `{person}: {relation} ({n})` |
| cr.best | `your best friend` (most interactions, ties: earliest) |
| cr.v02 | (20+) Rook `your headmaster` · Mara `your ex` · Pell `your old colleague` · Kit `your little sister` · Hollis `the one who fixed things` · Lio `your driving teacher` · Tamsin `your old boss` · Sol `your old boss's husband` · Dace `the one who listened` · Tove `the one who copied you` |
| cr.job | (1–19) Rook `read you the board` · Mara `patched you up` · Pell `drew maps with you` · Kit `showed you the wall` · Hollis `fixed things for you` · Lio `looked after the truck` · Tamsin `made your lunch` · Sol `grew your food` · Dace `heard the builds with you` · Tove `followed you around` |
| cr.zero | `forgotten (0)` |
| cr.v01 | If page 1 was read and Mara trust ≥ 70: Mara's row is `your sister (v0.1 restored)` |
| cr.cut | grey row `{person}: cut on day {day}` |
| cr.deleted | an empty row |
| cr.rescued | `{husk}: brought back on day {day}` |
| cr.did | `You did` heading; `climbed walls {n} · sunsets {n} · names called right {n} · chains cut {n} · people rescued {n}`; then one blank row `________: 0` naming an act with 0 count, shown as blanks |
| cr.human | `Humanity {n} · found you human on day {day}` or `Humanity {n} · never found out` |
| cr.dev | `Developed by` · `the dev` (+ the player after Co-Developer) |
| cr.next | `Continue` (the special credits' button, before the ending's card; added by book) |

---

## S16 Meta reactions (logged; said at the next lunch or dusk, low priority, once per run each)
| id | Trigger | b | k |
|---|---|---|---|
| meta.pause | Paused 5+ times today | "The bot keeps pausing. Bots don't pause." | "Take breaks. Good." |
| meta.gfx_down | Lowered a graphics preset | "…Did the bot just turn the shadows down?" | "Is my game slow on your computer? Sorry." |
| meta.gfx_up | Raised a graphics preset | "It turned everything up. Even the grass." | "Looks better, right? I worked on that grass." |
| meta.view_first | Switched to first person | "First person. Fine. I never finished the hands." | "First person. The hands are bad, I know." |
| meta.view_third | Switched to third person | "Third person. I never finished the back of your head." | "You can see yourself now. Do you look OK?" |
| meta.journal | Opened the journal 20+ times today | "It reads its journal a lot." | "You write a lot down. Me too." |
| meta.quit | Quit and came back | "It logged off. Came back." | "You came back." |
| meta.map | Opened the map 30+ times | "It keeps checking the map. Pell's map." | "Pell would be proud." |
| meta.touch | Playing on a touch screen | "Is the bot on a phone?" | "You're on a phone? On the bus?" |
| meta.fullscreen | Toggled fullscreen 3+ times | "Fullscreen, not fullscreen, fullscreen." | "Pick one." |

---

## S17 Patch notes text
| id | Line |
|---|---|
| patch.header | `Patch 0.{day}.{build}` (build 1 at 21:00, 2 at 00:00, 3 at 03:00) |
| patch.climb.1 | `FIXED    North wall climbable by people. Raised 2 m.` |
| patch.climb.2 | `FIXED    Spikes added to wall tops.` |
| patch.climb.3 | `FIXED    Air wall added to wall tops.` |
| patch.climb.4 | `FIXED    Chalk removed. Finished walls are now smooth.` |
| patch.climb.5 | `REMOVED  All walls.` |
| patch.texture | `ADDED    Textures, outer ring ({zone}).` |
| patch.shortcut | `FIXED    {zone} shortcut too easy. Sealed.` |
| patch.lines | `ADDED    {person}: 3 more lines. ({n} interactions)` |
| patch.cut | `REMOVED  {person}. (0 interactions, 2 days)` |
| patch.cut_late | `REMOVED  {person}. (0 interactions by 18:00, 2 days)` (they were talked to after 18:00, when the cut was already fixed; added 2026-12-28) |
| patch.cut_board | `REMOVED  {person}. (cut from the roster)` (the day-6 cut, or a cut for a waiting arrival, made on the board; added by cast) |
| patch.unnamed | `ADDED    Unnamed character ×1` |
| patch.husk_speed | `FIXED    Husks too slow. +10%.` |
| patch.getup | `ADDED    TODO: Get up.` |
| patch.door | `REMOVED  Unauthorised door.` |
| patch.vault | `FIXED    Vault open too long.` |
| patch.doors | `FIXED    Doors too easy to break.` |
| patch.truck | `FIXED    Truck top speed lowered.` |
| patch.stack | `FIXED    Max 50 items per tile.` |
| patch.chain | `FIXED    Lift chain too easy to cut.` |
| patch.button | `REMOVED  Lift button.` (then every build: `REMOVED  Lift button. (again)`) |
| patch.lid | `ADDED    Lid on the lift shaft.` |
| patch.glass | `FIXED    Fire case glass replaced.` |
| patch.restored | `RESTORED {husk} (from _cut/).` (if the roster was full: `RESTORED {husk} (reserve).`) |
| patch.deleted | `REMOVED  {husk}. (deleted)` |
| patch.known | `KNOWN    Things changed tonight may fail at 03:00.` (always last, or second-last on night 6) |
| patch.next7 | `NEXT     Night 7: empty _cut/.` (night 6 only, last line) |
| patch.bench | `ADDED    Bench, north wall top.` (the build after dusk.sunset3) |
| patch.pink | `KNOWN    Outer wall, {zone}: may pass at 03:00.` (when the player climbed nothing that day) |
| patch.first_old | `REMOVED  9 characters.` (the old slip on the board on day 1) |
| patch.empty | `Patch 0.{day}.{build}` · `No changes.` |

---

## S18 UI strings
| id | Text |
|---|---|
| todo.1 | "Say hello to Rook, Kit and Dace. (dialogue test)" · "Be back in your room by 18:00." |
| todo.2 | "Open and close the north gate 5 times." · "During the 21:00 build, stand still in the centre of the base." |
| todo.3 | "At night: leave the base, get seen by a Husk, run back." |
| todo.4 | "Return 5 mementos to their landmarks." |
| todo.5 | "Walk to the outer vault door and back." |
| todo.6 | "Cut one character on the roster. (testing the remove feature)" |
| todo.7 | "After the 21:00 build, walk into the sealed zone." |
| (2026-12-26) | The chase, `todo.3`, is on night 2, with the gates held open until 01:00; the centre test, the second line of `todo.2`, is on day 3. Their ids and words stay. |
| todo.getup | "Get up." |
| todo.check | "Stand at the board for a fault check." |
| hud.next | `next build {time} · {mm:ss}` |
| hud.building | `building…` |
| hud.release | `release` |
| hud.clock | `DAY {day} · {time}` (added by voice) |
| dev.prefix | `dev ▸` (added by voice) |
| log.tab | `Log` (the journal's tab of the dev's captions; added by voice) |
| log.day | `Day {n}` (added by voice) |
| log.empty | "Nothing in the log yet." (added by voice) |
| settings.instant | "Instant text" (Settings › Game: captions show whole, untyped; added by voice) |
| roster.full | "Roster full. Cut someone, or wait." · buttons `Cut…` `Wait` |
| roster.cut_confirm | "Cut {person}? They go to _cut/." · `Cut` `Don't` |
| roster.waiting | "Waiting" |
| roster.unnamed | `Unnamed` (the unnamed character's plate, on the board, over its head and in a talk; added by cast) |
| roster.stamp | `CUT · day {day}` (the pink stamp on a cut card; added by cast) |
| roster.pick | "Pick a card to cut." (the roster while a cut is asked for; added by cast) |
| board.tabs | `Today` · `Patch notes` · `Roster` · `Message` (the duty board's four paper tags; added by cast) |
| board.todo | `TODO · day {day}` (the head of a TODO card; added by cast) |
| call.prompt | `Hold Q to call a name` |
| call.none | "You don't know any names yet." |
| call.prompt.touch | `Hold the mouth to call a name` (added by husks) |
| call.prompt.husk | `A Husk is near. Hold Q to call it by its name` (a Husk in earshot, not a bed; added 2026-12-27) |
| call.prompt.husk.touch | `A Husk is near. Hold the mouth to call it by its name` (added 2026-12-27) |
| call.pick | `Move the mouse to a name, then let go of Q` (under the open ring, added 2026-12-27) |
| call.pick.touch | `Slide to a name, then let go` (added 2026-12-27) |
| name.learned | `A name, remembered: {name}` (added by husks) |
| name.look | `Look closer` · verb `Look` (added by husks) |
| oob | `OUT OF BOUNDS` |
| groups | Up `Climbing` · Down `The lift` · Out `Off the map` · Stay `In the base` · Dev `At the developer` |
| after | `After: Rollback` · `After: Back to day 1` · `After: Reinstall` |
| book.count | `Endings found {n} / 20` |
| card.rollback | `Back to this morning` (added by spine) |
| card.day1 | `Back to day 1` (added by spine) |
| card.reinstall | `Reinstall` (added by spine) |
| book.unfound | `Not found yet` (added by spine) |
| book.times | `Times seen: {n}` (added by spine) |
| book.test | `First seen in Test #{n}` (added by spine) |
| book.day | `First seen on day {n}` (added by spine) |
| book.keepsake | `Keepsake: {name}` (added by spine) |
| book.map | `The map` (the book's first page, the link web; added by book) |
| book.names | `Names` (the names book's page: the ten plates; added by book) |
| book.games | `Abandoned games` (the page after Keep Them Company; added by book) |
| book.secret | `Secret page` (A Week Late's page; added by book) |
| book.page | `{n} / {total}` (the page bar's count; added by book) |
| book.turn | `Previous page` · `Next page` (the page bar's two buttons, read aloud; added by book) |
| book.keys | `← → turn the page` · touch `Swipe or tap ‹ › to turn the page` (added by book) |
| room.look | `{name}` · verb `Look` (a keepsake on your room's shelf; added by book) |
| room.place | `Put it in your room` · verb `Put` (a carried log, in your room; added by book) |
| room.take | `Pick it up` · verb `Take` (a log you put in your room; added by book) |
| closeup.back | `Put it back` · keys `E · Esc` (the keepsake close-up's button and its hint; added by book) |
| title.v1 | `v1.0` (the sticker on the logo after Release; added by book) |
| title.reinstalled | `reinstalled` (under the logo after Too Soon; added by book) |
| title.test | `Test #{n}` (the title's bottom right; added by book) |
| names | Ending names: nowall `No Walls` · sunset `Sunset` · crash `Not Responding` · write `Write Yourself` · swap `Swap` · double `Stand-In` · bin `Recycle Bin` · out `Off the Map` · stay `Keep Them Company` · first `The First Game` · white `White` · ship `Release` · all `Everyone` · coop `Co-Developer` · strike `Strike` · clear `Nobody Left` · idle `No Response` · axed `Shelved` · scare `Too Soon` · dc `Disconnected` · late `A Week Late` (secret) |
| axe.label | `BRAM` (handle) |
| gun.label | `delete_tool (placeholder model)` |
| box.board | `Box code: MICO` (on the board, wrong) |
| box.key | `Key a password into the box` · verb `Key` (added by tools) |
| box.pad | `The box` · "Four letters. Type them, or tap them." (the keypad's head and hint; added by tools) |
| box.wrong | "Away from the box. Now." (the dev, when a wrong code is keyed: the build's caught line, as a dev line; the box locks till tomorrow; added by tools) |
| box.locked | "Locked. Try again tomorrow." (a Use on the box after a wrong code; added by tools) |
| tool.shots | `shots {n}` (the delete tool's HUD; added by tools) |
| tool.raise | `X · raise` · touch `Raise` (added by tools) |
| tool.lower | `X · lower` · touch `Lower` (added by tools) |
| tool.fire | `Click to delete` · touch `Delete` (added by tools) |
| tool.miss | `Nothing here has a name to delete.` (a shot that meets nobody; it is spent all the same. Since 2026-12-27) |
| tool.keys | `Raise or lower the delete tool` · `Delete what the ring is on` (the Settings key table's rows; added by tools) |
| deleted.name | `□` for each letter of a deleted name, wherever the name is shown (blank squares; added by tools) |
| sign.cut | `/assets/characters/_cut/` |
| bed.plate | `NPC_{nn}` · `Removed: day {d}` (or `Removed: before v0.3` for the first nine and NPC_10) |
| lift.axe | `Take the axe` · verb `Take` (added by lift) |
| lift.glass | `Break the glass` · verb `Break` (added by lift) |
| lift.fireaxe | `Take the fire axe` · verb `Take` (added by lift) |
| lift.case | `Break glass in case of fire` (the label on the kitchen's case; added by lift) |
| lift.chain | `Cut the chain` · verb `Cut` (added by lift) |
| lift.chained | "The lift is chained shut." (toast; added by lift) |
| lift.thick | "The axe bounces off. The chain is too thick." (toast; added by lift) |
| lift.down | `Press ↓` · verb `↓` (added by lift) |
| lift.up | `Press ↑` · verb `↑` (added by lift) |
| lift.nobutton | "There's no button." (toast; added by lift) |
| lift.shaft | `Climb the shaft` · verb `Climb` (added by lift) |
| lift.lid | "There's a lid on the shaft." (toast; added by lift) |
| lift.fell | `Fell the tree` · verb `Chop` (added by lift) |
| lift.logs | "Two logs, for the stores." (toast; added by lift) |
| lift.sleep | `Lie down in the bed` · verb `Sleep` (added by lift) |
| lift.terminal | `Use the terminal` · verb `Use` (added by lift) |
| lift.console | `Use the console` · verb `Use` (added by lift) |
| lift.print | `[ PRINT ]` (the terminal's button) (added by lift) |
| axe.swing | `Swing the axe` · verb `Swing` (added by gaps-husks) |
| hud.axe | `Bram's axe` · `Fire axe` (the axe held, on the HUD's items line; added by lift) |
| exit.todo | `// TODO` |
| climb.wall | `Climb the wall` · verb `Climb` (added by climb) |
| climb.stack | `Climb the stack` · verb `Climb` (added by climb) |
| climb.sit | `Sit` · verb `Sit` (added by climb) |
| climb.stand | `Stand up` · verb `Stand` (added by climb) |
| climb.take | `Take a log` · verb `Take` (added by climb) |
| climb.place | `Put the log down` · verb `Put` (added by climb) |
| climb.gloves | `Ask for gloves` · verb `Ask` (added by climb) |
| world.juno | `// Juno waited too long. cut.` (Juno's wall note in vault 1; added by world) |
| world.arlo | `// Arlo came in too late. cut.` (Arlo's wall note in the sealed zone, spec §3.2; added by world) |
| world.read | `Read the note` · verb `Read` (a wall note; added by world) |
| world.tool.take | `Take the door tool` · verb `Take` (vault 2; added by world) |
| world.tool.taken | "A door tool. It cuts a door in any wall." (added by world) |
| world.tool.use | `Cut a door` · verb `Door` (the door tool, facing a wall; added by world) |
| world.write.out | `Walk out` · verb `Go` (the `// TODO` cell's door, once you have a name; added by world) |
| editor.sit | `Sit at the editor` · verb `Sit` (the room's desk on night 7 after "I want to help you finish it."; added by endings-b) |
| editor.title | `Editor · sealed zone` (the editor's head, §17.12; added by endings-b) |
| editor.tools | `Wall` · `Door` · `Undo` · `Done` (the editor's two tools, undo and Done; added by endings-b) |
| editor.stand | `Stand up` (leave the desk: the editor closes; added by endings-b) |
| editor.hint | "Build an exit in the // TODO cell. Any shape." (under the grid; added by endings-b) |
| editor.noexit | "There's no exit yet." (Done with no door on the `// TODO` side; added by endings-b) |
| sleep.day | `Lie down` · verb `Lie down` (the bedroll by day and at dusk; added by gaps-loop) |
| sleep.up | `Get up` · verb `Get up` (asleep by day; added by gaps-loop) |
| sleep.veil | "Asleep. Any key or tap to get up." (the veil while asleep by day; added by gaps-loop) |
| gate.wheel | `Turn the gate wheel` · verb `Turn` (the north gate's wheel, by day; added by gaps-loop) |
| memento.take | `Take the memento` · verb `Take` (a landmark memento; added by gaps-loop) |
| memento.put | `Put the memento back` · verb `Put back` (at its landmark; added by gaps-loop) |
| memento.item | `Memento ({zone})` (the memento carried, on the HUD's items line; added by gaps-loop) |
