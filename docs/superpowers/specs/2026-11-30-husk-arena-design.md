# Husk Arena: a side game mode

Date: 2026-11-30. Status: draft for the owner's approval.

## 1. Intent

A short, replayable side game launched from the title screen, next to the story. You're dropped into a small night
maze with Husks. You have to hide, run and pick up what lies in the corridors, and you can shoot back. A round lasts
minutes, not days. It runs on the main game's own parts: the Husk AI, the vine hide spots, the sliding walls, the
heartbeat and the screams. It plays like the scariest night in the story, cut down to one arena.

Why: the owner wants "a very cool kill-Husk game", a side game. The story is a long game under redesign, so this gives
the Husks a fast loop that people can play right away and replay.

## 2. Goals, non-goals, anti-goals

Goals:
- Three modes (Survive, Hunt, Endless), each a complete round from the title and back.
- The same Husk as the story, with the same scream, sight, hearing, smell and hide-spot rules (§5), so getting good at
  one teaches the other.
- Tension from information: a prep look at the whole map, then only the heartbeat, a green glow and pings.
- It runs on weak machines as the story does (the owner's "never burn weak machines").

Non-goals:
- No story, people, base, clock, days or saves. The arena never reads or writes save slots.
- No online leaderboard. Records are local.
- No new Husk look. The arena uses today's figure.

Anti-goals (it fails if this happens, even if it works):
- **It becomes a shooter.** Hiding and running must stay the main way to survive, and the gun must cost something
  (noise, a charge).
- **It's unwinnable.** Five Husks that always know where you are would be. The hunt and breather cycle (§4.3) exists to
  prevent this.
- **The story breaks.** Every merge deploys, so the arena must not change how the story plays, except for the two Husk
  rule changes the owner asked for (§5.1, §10).

## 3. The three modes

| Mode | You win when | Husks |
|---|---|---|
| **Survive** | you're alive at 8:00 | 1 at 0:00, then +1 at 1:00, 2:00, 3:00 and 4:00, for 5 in total. None are added after that, and the last 3 minutes are "just stay alive". |
| **Hunt** | all 10 are dead | Waves of 1, 2, 3 and 4. A wave spawns the moment the last one dies, with no break, just a notice: "2 Husks spawning now". |
| **Endless** | never: the round ends when you die | 3 at 0:00, then +1 every 45 s. Your score is time survived and kills. |

0:00 is the end of the prep (§4.1). One catch kills you in every mode.

## 4. A round

### 4.1 Prep (2 minutes)

- You start in the arena at night. The map is open and shows the whole layout, where you are, every Husk's starting
  burrow, and the walls the first change will open and close.
- **My call:** you can move during prep and pick things up. "Prepare" means plan a route and grab an item or two.
  Husks are still in their burrows, so you can see the mounds.
- **My call:** a "Start now" button ends the prep early.
- At 0:00 every Husk rises and screams (today's rise and scream), and the hunt begins.

### 4.2 The walls change every minute

- After the prep, the arena's sliding walls change at 1:00, 2:00, 3:00 and so on.
- A "Maze changing" notice shows 10 s before each change, and the slide takes 10 s (today's `SHIFT_DURATION`).
- The map always shows what the next change will open (green) and close (red).
- Every change keeps every cell reachable. A wall that closes on you pushes you out, as today.

### 4.3 The hunt and breather cycle (all modes, the whole round)

The owner's rule: Husks know roughly where you are, but they back off regularly so you can breathe.

- **Hunt, 40 s:**
  - "They know where you are." Every Husk learns which **map square** you're in: the arena is cut into 5×5-cell squares,
    each 20 m across (4×4 squares). They don't learn your exact spot.
  - Each Husk walks (it doesn't run) to a random cell in that square and searches it.
  - The ping is taken once, at the start of the hunt. If you move, they search the old square.
  - A Husk that actually sees you uses the normal rules: the scream, then the run.
- **Breather, 20 s:**
  - "They're pulling back." Every Husk breaks off, even one in a chase, and walks to a corner of the arena.
  - **My call:** each one goes to its nearest corner that isn't in your quarter of the arena.
  - While pulling back, Husks ignore you, but walking into one still kills you.
- The cycle starts with a hunt at 0:00 and repeats until the round ends, even when only one Husk is out.
- **The owner chose 40 s hunt + 20 s breather.** It's a one-minute cycle in step with the wall changes. A walk at
  2.5 m/s covers about 100 m in a hunt, enough to reach your square from a corner of the 80 m arena. With 20 s it
  covered only about 50 m, so Husks would have rocked between the corners and the middle and never arrived.

### 4.4 Spawns

- Your start cell is random. Every Husk's starting burrow is at least 12 cells from you by path, about 48 m.
- **My call:** Husks that spawn later rise at least 10 cells away by path and out of your line of sight. They rise and
  scream as at 0:00.
- **My call:** Endless allows at most 12 Husks alive at once, for weak machines. At the cap, the next spawn waits until
  you kill one.

### 4.5 The end

- **You win** (Survive at 8:00, Hunt at the 10th kill): a results screen.
- **You die:** today's catch, then the results screen.
- **The results screen** shows the mode, time, kills, your best for this mode and "New record" when you beat it. Its
  buttons are Retry, Modes and Title.

## 5. The Husk (shared with the story)

### 5.1 The rules

The owner said "follow the Husk": the arena's Husk is the story's Husk.

- It patrols, hears noise (sprinting, and gunshots in the arena), sees with a 100° view (30 m with your lantern on, 8 m
  with it off), and smells you within 2.5 m (1.2 m crouched).
- When it sees you, it stands and screams for **1.2 s** (unchanged), then runs at 5.5 m/s.
  - If you break sight during that scream, it still runs to where it last saw you, as today. The owner chose this over
    a walk-back rule.
  - Once running, it gives up only after **2 s** without seeing you. The story's 1.5 s becomes 2 s, for both modes.
    That's the only change to the shared Husk's sight and chase.
- It climbs and vaults as today (the husk-motion work).

### 5.2 Hiding (today's vine hide spots, called "bushes" in talk)

- If a Husk saw you go in, it takes you out. **My call** ("follow the Husk"): this is today's flush, not a catch. You're
  thrown out of the spot, the Husk stands stunned for 1 s, then it chases. That 1 s is your only head start.
- If it didn't see you go in, it may sniff the spot, but a sniff never finds someone hidden. It walks on.
- If you step out while it's still close, its close sense catches your smell: it turns, screams and chases.
- Your held breath lasts 12 s, then you step out for a 1.5 s breath (today's air cycle).

All of this is already how the code behaves (`core/husk.ts` `flushOut`, `core/hiding.ts`). The arena adds no new hiding
rules.

### 5.3 What the arena adds to a Husk

- **HP 8.** Each hit takes 1. At 0 it sinks into the ground (today's sinking) and counts as a kill.
- **When hit:** **my call:**
  - A hit overrides everything but a stun, including a breather.
  - A Husk that isn't already chasing screams (1.2 s) and then chases.
  - Every hit tells it exactly where you stood when you fired, even if it can't see you. You can't snipe from the dark:
    while you keep firing, it keeps coming at you.
  - A stunned Husk takes hits but reacts only when the stun ends.

## 6. Pickups

- They lie at the centre of corridor cells, "the middle of the road". You pick one up by walking over it.
- They show in the world as small glowing objects at waist height, each kind with its own colour and shape. **They
  never show on the map.**
- **My call:** about 8 are on the arena at once. A taken item comes back about 20 s later, in another random corridor
  cell.

| Item | Weight | What it does |
|---|---|---|
| Speed | 40% (common) | Goes into your pocket. Used with key 1: 10 s of full sprint speed (7 m/s) with no stamina used. You're still noisy while sprinting. |
| Gun ammo | 40% (common) | +10 bullets at once. The first one gives you the gun. |
| Wall-walk | 15% (rare) | Goes into your pocket. Used with key 2: 5 s of passing through the inner walls (never the arena's outer wall). When it ends inside a wall, you're pushed to the nearest open cell. |
| Stun all | 5% (super rare) | Goes into your pocket. Used with key 3: every Husk in the arena stands stunned for 10 s. Touching a stunned Husk is safe. |

- **My call:** the pocket holds up to 3 of each kind. A pickup when you're full stays on the floor.

## 7. The gun

- **My call:**
  - A crosshair, one shot per left click, at most 2 shots a second.
  - Each shot is an instant hit along the line of sight, up to 25 m.
  - No cap on bullets.
- One pickup is 10 bullets, and a Husk has 8 HP, so one pickup is about one kill with 2 to spare.
- **Why 2 a second:** a kill takes at least 3.5 s of firing. A Husk hit at 15 m screams for 1.2 s and runs 5.5 m/s, so it
  reaches you in about 3.9 s. Closer than that, you have to back off while firing, or use a stun. The gun wins a fight
  you set up, not every fight.
- **Shots are loud.** Every Husk within 14 m (today's noise radius) comes to look, except during a breather. This is
  what keeps the arena from being a shooter.
- **Feedback:** a hit marker on the crosshair and a flicker of the Husk's core. No HP bars.
- A muzzle flash briefly lights the corridor.
- **My call:** a simple first-person gun model, shown only once you have the gun.

## 8. Seeing and hearing

- **It's always night.** The lantern switches with F, as in the story, and it's the main trade-off: you see further,
  but a Husk sees you from 30 m instead of 8 m. Fog is the story's night fog (25 m).
- **Heartbeat:** today's heartbeat, slow at 20 m from the nearest Husk and fast at 3 m.
- **Green light:** **my call:** a Husk within 15 m shows its chest core as a green glow through walls, brighter as it
  gets closer. It's drawn on top of walls in a cheap way (one sprite per near Husk, no extra pass), so weak machines
  don't pay for it.
- **Notices** (centre-top, short):
  - "Maze changing"
  - "They know where you are"
  - "They're pulling back"
  - "N Husks spawning now"
  - "Husk down (k/10)"
- **Sound:**
  - Reused: screams, the walls' grind, footsteps, the heartbeat and the Husks' clicks.
  - New: a gunshot, a hit thunk, a pickup chime and a soft tone on a ping.

## 9. Screens, HUD, controls

**Title.** One new button under the save slots: **Husk Arena**. It opens the mode screen: three cards (Survive, Hunt,
Endless), each with its goal line and your best. They follow the Lantern & Paper style.

**HUD during a round:**
- **Top centre:** the mode's goal. Survive shows "5:12 left". Hunt shows "Wave 3 · 4/10 down". Endless shows
  "6:40 · 7 kills".
- **Next to it:** the cycle state (Hunt or Breather) with its seconds left, and the time to the next wall change.
- **Bottom right:** bullets, and the pocket (1 Speed ×n, 2 Wall-walk ×n, 3 Stun ×n).
- **Corner:** the mini map, as the story's (walls, you, the next change). It never shows Husks or items.
- **Full map:** M opens it over the view. **The game doesn't pause.**

**Controls.** These are the story's, plus three:
- WASD move, Shift sprint, C crouch, F lantern, E hide or step out, M map, Esc pause.
- New: **left click** fires, **1, 2 and 3** use the pocket items.
- **Touch (my call, in v1):** a Fire button and three pocket buttons on the existing touch layer.

**Pause (Esc):** Resume, Restart, Settings and Quit to title. Quitting loses the round. Nothing is saved.

**Records:**
- Kept in the browser under their own key (`huskArena.records.v1`), and never in a save slot.
  - Survive: wins and the most kills in a win.
  - Hunt: the fastest clear.
  - Endless: the longest time and the most kills.
- The browser-testing rule that save slots 1 and 2 are never touched is safe by design.

## 10. The story gets the hunt and breather cycle too

The owner asked for the ping in the story as well ("hunt ping are working in main story also"). The story has no ping
today.

- **When:** at night, and only while you're out in the maze. The Yard stays safe: Husk routes already keep out of it.
- **Who:** only the Husks already near you (the ones the story steps, `isActive`). Husks far off in the 620 m maze stay
  as they are.
- **Hunt:** the near Husks walk to your 5×5-cell square and search it, using the same code as the arena. **My call:** the
  same 40 s hunt and 20 s breather as the arena. In the story, the squares are cut from the whole grid.
- **Breather:** **my call:** in the story it's gentler than the arena's.
  - It only stops the pings: Husks go back to their patrol.
  - It never breaks a chase, and Husks aren't blind to you.
  - A blind breather would remove half the night's danger in the story.
- **The clock:** **my call:** the cycle starts when the night's Husks rise, and runs until dawn.
- **Story scenes that steer Husks:** **my call:** the cycle holds while any story beat steers Husks. That covers the fire
  trap's lure and burn, the rescue's draw and watch, and the final run. A ping never pulls a Husk off a scripted job.
- **It ships as its own step after the arena**, so the story change can be play-tested by itself before it goes live.
  The redesign's roadmap replaces the trap scene. If that lands first, the hold covers whatever replaced it.

The 2 s give-up (§5.1) changes for both modes in the arena's first step, as it's one shared number the owner set.

## 11. Approaches considered

- **A. A new run type inside the story's `Game`,** with the base, people, story and clock switched off by flags. It
  reuses everything for free, but it threads "if arena" through the story's busiest file (`Game.ts`, about 1,050 lines,
  built around saves, the clock and the people), and every slip ships to players. **Not picked.**
- **B. A separate game type in new files, on the same base logic.** Where `Game` and `NightFlow` hold logic both need,
  it's pulled out into shared pieces rather than copied. **Picked by the owner** ("separate game type and new files …
  use the base logic … if needed, refactor the game to best design").
- **C. A separate page (`arena.html`).** It's the most isolated, but it duplicates the title, settings and audio unlock,
  and a page reload breaks the flow from the title. Dropped.

## 12. How it's built (approach B)

**New code** lives in `src/arena/`:
- **The round:** an `ArenaGame` class, the counterpart of `Game` without the story.
- **Pure rules,** unit-tested in Node as the repo does today: the mode schedules, the ping cycle, spawns, pickups, the
  gun and HP, and the wall-change schedule.
- **The arena's layout generator.**
- **The arena's UI:** the mode screen, the HUD pieces, the results and the full map.

**Shared pieces pulled out of the story's code**, so both use one copy (the "refactor to best design" the owner allowed):
1. **The frame shell:** the rAF loop, pause handling, draw pacing and graphics keep-smooth that `Game.frame` holds today.
2. **The Husk field:** `NightFlow`'s Husks, their figure pool, hiding, the air cycle, the lantern, sight and catching,
   split from its night schedule (one Husk per burrow by night, sinking at dawn). The story keeps a thin `NightFlow` on
   top of it, and the arena drives it with its own spawns.
3. **The maze renderer:** `buildMazeMeshes` takes a cell region and an optional exit and Yard, so it can draw just the
   arena. The story calls it as today, over the whole grid.
4. **Input:** fire, and the 1, 2 and 3 keys.
5. **Player movement:** `stepPlayer` gains a speed boost and a pass-through-walls flag.
6. **Husk AI** (`core/husk.ts`):
   - `loseSight` 1.5 → 2.0.
   - A ping entry, like `lureHusk` but to a square, then a search.
   - A pull-back entry: walk to a point, ignoring the player, overriding a chase.
   - HP is kept on the arena's side (id → HP), not in the shared `Husk` record.

**The arena's layout:**
- A 20×20-cell patch (80 m) of today's 155×155 grid, walled all round. The owner chose a smaller arena than the first
  draft's 25×25, so a hunt can reach you. The grid size is a constant in about 35 files,
  so a smaller grid of its own isn't worth the risk.
- **Its position:** away from the Yard cells, which have their own rules (Husk routes, music, sectors). **My call:**
  each round takes one zone's wall look, chosen at random, for variety.
- **Its maze** is generated per round from a seed, braided so there are loops to run.
- **Sliding walls:** about 15% of the inner edges can slide. Each change flips enough of them to reshape routes (at
  least 8) and keeps every cell reachable (`allReachable`).
- **Vine hide spots:** about 18, only on fixed walls, never on sliding ones.

**The scene** is held at a fixed night time for sky, light and fog.

**What stays as it is:** `Game.ts` keeps the story. It changes only where the shared pieces above are pulled out, and
the story must behave the same afterwards (the gate in §15 checks this).

## 13. Constraints

- **Merging to `main` deploys to Cloudflare.**
  - The work goes on a branch from `origin/main`, in a worktree only while the job runs, with a PR to `main`.
  - It merges only once its gate passes (§15), and only with the owner's go-ahead in that conversation.
- **Other sessions are working in parallel.** The redesign's stage 4 (Husks bound to people) and the people work will
  touch `core/husk.ts`, `nightFlow.ts` and the renderers. Keep the shared extractions small, and each one its own commit,
  so they're easy to rebase.
- **The order things reach `main` (my call):**
  1. **The behaviour-preserving refactors** (§12's shared pieces) land first, each as its own PR. Each one passes the gate
     and the story smoke, so the other sessions build on them early.
  2. **The arena merges hidden:** it's reachable only with `?arena=1`, never from the title, until all three modes pass
     §15.
  3. **A last small PR** adds the title button.
  4. **The story ping** (§10) is a separate PR after that.
- **Weak machines:**
  - At most 12 Husks alive at once.
  - The green glow is a sprite, not a render pass.
  - Use the same graphics presets as the story, and test on the Low preset.
- **No local paths, usernames or secrets** in committed files.

## 14. Who decided what

**The owner decided:**
- Three modes: Survive (8 min; 1 Husk a minute to 5, then just survive), Hunt (waves 1, 2, 3, 4 with no break, kill all
  10), and Endless.
- 2 min of prep: the whole map and the Husks' starting places.
- Night.
- The Husk spawns a set distance from you.
- **The Husk:**
  - Heartbeat and green light when near, and smell when close.
  - It screams on spotting you, then runs.
  - Follow today's Husk: the scream stays 1.2 s. Breaking sight during the scream doesn't stop the run (a later
    answer that replaced the first message's walk-back rule).
  - Once running, it stops only after 2 s out of sight.
- **Bushes:** if it saw you go in, it takes you out. If not, it walks past. If you come out near it, it smells you,
  turns and screams.
- **Walls:** change every minute, with a "maze changing" notice. The map shows what opens and closes, and it never shows
  items.
- **Pickups:** lie mid-road, and walking over one picks it up.
  - Speed and gun are the most common: 10 bullets each, and a Husk has 8 HP.
  - Wall-walk lasts 5 s and is rare.
  - Stun all for 10 s is super rare.
- **The hunt and breather cycle:**
  - Hunt: they know your square, not your exact spot. Breather: they walk to the corners.
  - It runs all the time, even with one Husk.
  - It's 40 s of hunt and 20 s of breather.
  - It also comes to the story.
- **The arena** is about 80 m across, smaller than the first draft.
- **The build:** a separate game type in new files on the base logic, with refactoring allowed.

**My calls** (listed so the owner can check them):
1. **Endless:** starts with 3, +1 every 45 s, at most 12 alive.
2. **Prep:** you can move and pick things up. Husks wait in their burrows. A "Start now" button ends it early.
3. **The cycle** starts with a hunt at 0:00. The ping is taken once per hunt.
4. **The breather:** it overrides a chase. Husks go to their nearest corner outside your quarter. They ignore you, but
   touching one still kills.
5. **Map squares** are 5×5 cells (20 m). The arena is exactly 20×20 cells, so there are 4×4 squares.
6. **Spawns:** at least 12 cells from you at the start, and 10 cells and out of sight later.
7. **Pickups:** about 8 at a time. A taken one comes back about 20 s later somewhere else. Weights are 40/40/15/5.
8. **The pocket:** speed, wall-walk and stun go into it, used with keys 1, 2 and 3, up to 3 of each.
9. **Speed** is 10 s of full sprint with no stamina, and still noisy.
10. **The gun:** a crosshair, one shot per click, at most 2 a second, 25 m, no bullet cap. Shots are loud within 14 m.
    No HP bars.
    - A hit overrides a breather. The Husk screams, then chases.
    - Every hit tells it where you fired from.
11. **The green light** is the core glowing through walls within 15 m.
12. **Wall changes:** the notice comes 10 s before, the slide takes 10 s, and no change happens during the prep.
13. **The map** doesn't pause the game. A mini map is always on.
14. **Records** are local only, under their own key.
15. **Touch** is in v1, with Fire and pocket buttons.
16. **Names:** the button is "Husk Arena", and the modes are Survive, Hunt and Endless.
17. **The arena** is a 20×20-cell patch with one zone's look per round, about 18 hide spots on fixed walls, and about
    15% of the inner edges sliding.
18. **In the story,** the cycle runs at night while you're in the maze, only for near Husks.
    - Its breather only stops the pings: they go back to patrol, are never blind and never break a chase.
    - It holds while a story beat steers Husks.
    - It ships as a separate PR.
19. **The 2 s give-up** ships with the arena's first step and applies to both modes.
20. **"It takes you out" of a bush** is today's flush: thrown out, the Husk stunned 1 s, then a chase. It's not an
    instant catch.
21. **The merge order:** shared refactors first, then the arena hidden behind `?arena=1`, then the title button, then the
    story ping.

## 15. Verification

**Unit tests** (Node, pure modules):
- Each mode's spawn schedule, and Hunt's waves on kills.
- The cycle's phases and the ping square.
- Spawn distances.
- Pickup weights over many draws, respawn and the pocket caps.
- The gun: damage, range, kill count and the noise radius.
- Every wall change keeps everything reachable.
- `loseSight` is 2 s, and a Husk that loses sight during its scream still runs to where it last saw you.
- The breather overrides a chase, and a hit overrides the breather.
- A Husk walking from any corner reaches the middle square inside one hunt.

**The gate:** `npm run typecheck`, `npm test`, `npm run build`.

**Browser smoke on desktop**, in a throwaway Chrome profile that never touches save slots 1 and 2:
- Play each mode to its end, with a debug skip for the prep and the clock.
- Shoot a Husk dead.
- Use each pocket item.
- Hide while seen, and while unseen.
- Watch a wall change and the map's preview of it.

**Story regression:** start a story run and play into the first night. Husks rise, see, chase, give up after 2 s, and
flush a seen hider. Save and continue work.

**Performance:** Endless at 12 Husks on the Low preset holds the story's frame budget.

**Screenshots** of the title button, the mode screen, the HUD, the map in prep and the results go to the owner.

## 16. Left to the builder

- The exact cuts for the shared pieces (§12), as long as the story behaves the same.
- Item and gun models, colours and sounds, within the Lantern & Paper look.
- The arena maze generator's braid amount, and the exact sliding-wall set, within §12's rules.
- Debug keys for the smoke (skip the prep, set the clock, grant items), behind `?debug=1` as today.
- Whether the arena uses the maze music or only the soundscape.
