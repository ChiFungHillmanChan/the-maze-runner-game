# Shiftwall: 3D Moving-Maze Game (design)

Date: 2026-11-25
Folder: `~/Desktop/maze-runner`
Working title: **Shiftwall** (my call, easy to rename)

## 1. Intent

The user wants a fully 3D game that feels like the Maze Runner games. You are trapped inside a huge maze. Time passes from day to night, and at night the maze physically moves. Notes hidden in the maze unlock the way out.

The user did not state an audience or a release goal. This is a game for them to play and enjoy. Success means a complete loop playable in one sitting:

- explore by day
- survive or hide at night
- collect notes
- escape, or run out of days

The game must feel tense and readable.

## 2. Goals, non-goals, anti-goals

**Goals**
- Fully 3D, first-person, runs in a desktop browser.
- A day/night cycle with a moving sun. Shadows sweep through the corridors as the day passes.
- A maze that visibly and audibly shifts at night. Walls grind along rails into new positions.
- Notes that hold the exit code, plus hints that lead toward the next note.
- Hiding at night is a real option (user decision), not just "get back or die".
- Night creatures that hunt the player.
- Win: enter the full code at the exit. Lose: day 7 ends and you are still inside.
  *Superseded by 2026-11-25-endless-overtime-design.md: there is no time limit and no day-7 loss; the run ends only by escaping, by a catch from night 8 on, or by quitting.*

**Non-goals (v1)**
- Multiplayer, story cutscenes, voice acting.
- Mobile or touch controls. Gamepad support.
- Hand-modelled art assets. Everything is procedural or simple primitives.
- Deploying to a public URL. It runs locally; deploying can come later.

**Anti-goals** (failure even if the game technically works)
- **Recreating the Maze Runner IP.** None of its names: Glade, Gladers, Grievers, WICKED/WCKD, Thomas, Minho or any character. No Griever look (slug body with mechanical legs and stinger). No film plot beats or lines. The mechanics are genre conventions and fine; the world, names and creatures are original.
- **An unfair maze.** No layout where a needed note or the exit becomes permanently unreachable.
- **Hiding that is pointless or too strong.** If hiding always fails, nights become "get back or die" again. If hiding never fails, nights stop being scary.
- **A muddy, unreadable look.** The player must always be able to tell walls, paths, hiding spots and creatures apart, even at night.
- **Stutter.** Below a steady 60 fps on the user's M5 Mac in Chrome.

## 3. Constraints

- Browser game built with **Three.js** (decided, see §4). Tooling is **Vite + TypeScript**, tests are **Vitest** (my call).
- Keyboard and mouse with pointer lock.
- All assets are original: procedural geometry, procedural or canvas-generated textures, and WebAudio-synthesised sound. CC0 sounds are allowed if a synthesised sound is not good enough.
- Generation is deterministic from a seed. The same seed gives the same maze, shifts, note placements and hints. This makes the game testable and shareable ("try seed 4417").
- No physics engine. Movement and collision run on the maze grid (walls are axis-aligned boxes).

## 4. Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| **Three.js browser game** | Runs from a link with nothing to install. The maze is built in code, so moving walls are just animated meshes, and I can test it directly in Chrome. The ceiling is a stylized, atmospheric look, not near-realistic, and there is no visual editor. | **Picked.** The user handed me the choice and confirmed. |
| Godot 4 | A real editor, built-in physics and navmesh. The better base if this ever becomes a full desktop game. The user would install Godot and do visual tuning in an editor I can't see. A browser export is heavier. | Not chosen. |
| Unity | Too heavy for this, and I can't drive it well from here. | Dropped. |
| Babylon.js | Roughly the same trade as Three.js. No reason to prefer it. | Dropped. |

## 5. The game

### 5.1 World layout

- The maze is a square grid of **31 × 31 cells**, each 4 m wide, about 124 m across. Walls are **10 m tall**, which feels towering at 1.7 m eye height.
- **The Yard** is the safe zone: an open 7 × 7-cell clearing in the centre. It has four **gates** (N, E, S, W) set into its walls.
- The ring of maze around the Yard is split into **8 sectors** (N, NE, E, SE, S, SW, W, NW). Each sector has its own look: a moss colour or wall tint, plus one **landmark**. Examples are a fallen statue, a dry fountain, a carved sun or a collapsed arch. Landmarks are what the note hints refer to.
- The base maze is a generated perfect maze, then **braided**: some dead ends are opened to create loops. Loops matter because they let you break line of sight with a creature.
- A **compass strip** at the top of the HUD shows N/E/S/W. Hints use directions and sector names.

### 5.2 Day/night cycle

One cycle is a day plus a night. Durations are tunable constants:

| Phase | Length | What happens |
|---|---|---|
| Day | 4:00 | Gates open. The sun arcs across the sky. The maze is stable. No creatures. |
| Dusk | 1:00 | A horn sounds at the start. The light turns red-orange. The gates grind shut over the last ~15 s. |
| Night | 2:30 | Moonlight. Creatures are out. The walls shift in **3 waves** (start, middle, near the end). |
| Dawn | 0:15 | Light returns. Creatures retreat. The gates open. |

- **7 days** in total. The day counter and a small sun dial are on the HUD.
  *Superseded by 2026-11-25-endless-overtime-design.md: 7 days is only the safe week; from day 8 the run goes on without end, the gates stay open and the day chip drops the "/ 7".*
- Inside the Yard at night, you can **sleep**: interact with your bedroll to fade to dawn.
- At dawn, wherever you are, you carry on. Surviving outside is rewarded with progress, not punished.

### 5.3 The moving maze

- Most walls are fixed. A share of them are **shift walls**: segments that slide along visible grooves in the floor between two or more positions. The grooves tell players which walls can move.
- Walls never move during the day. "Learn the maze by day" holds.
- Each night, **2–3 sectors** shift, rising with the day number. Each wave slides that sector's shift walls into a new arrangement over about 8–10 s, with grinding audio, dust and a slight camera shake nearby.
- A moving wall **pushes** the player out of its path. It never crushes them.
- **Connectivity rule:** after every wave, every non-vault cell must still be reachable from the Yard gates. The generator checks this with BFS and picks another arrangement if the check fails. A shift changes *routes*, never *reachability*.
- **Vaults:** 2 small sealed chambers, each holding one note. A vault's door is a shift wall that only opens during a specific night-wave window, for example between wave 2 and wave 3. Each vault opens on **at least 3 different nights** (e.g. vault A on nights 2, 4, 6 and vault B on nights 3, 5, 6), so one bad night is not fatal. This is the reason to risk staying out at night.
- **Vault closing** *(my call)*: 15 s before a vault door closes, it starts grinding and the glyph over the door pulses. If you are still inside when it shuts, you are **sealed in**, which counts as being caught (§5.6): you wake in the Yard and lose a day. You can't be trapped for good, and vault runs carry a real stake.

### 5.4 Notes and the exit code

- There are **6 notes**: torn pages left by earlier runners, numbered 1–6. Each note holds:
  - **one glyph** of the exit code, in position *n*, drawn from a set of 12 original abstract glyphs
  - a **hint**: where another page lies (sector, landmark, direction), how the walls behave, or which nights a vault opens
- Placement:
  - Page 1 is close to the Yard. It doubles as a tutorial and explains that the walls move at night.
  - Pages 2–4 sit in the outer sectors, reachable by day.
  - Pages 5–6 are in the two vaults, so night only.
- Hints are **templated text filled in from the actual seeded layout**, so they are always true. Example: "Page 3 is past the dry fountain, where the east wall bends." The tone is handwritten and anxious. All wording is original.
- Notes can be collected in any order. The page number fixes the code position.
- **The exit:** a huge carved door in the outer wall, in one sector, with a 6-glyph dial panel. You find it by exploring, and the late pages point to it.
  - **The panel stays dark until you hold all 6 pages.** *(My call: the user said the notes unlock the game. Without this rule you could guess the last one or two glyphs and skip the vaults, which would remove the reason to go out at night.)*
  - Once it lights, you enter glyphs in order. A wrong code gets a buzz and you can retry with no penalty.
- **Win:** the door opens, light floods in, and the screen shows "Escaped on day N" with stats: notes found, nights survived outside, times caught.

### 5.5 Journal (Tab)

- **Map:** a pencil-sketch top-down view of every cell you have seen.
  - When a sector shifts, walls you haven't seen since the shift are drawn **faded**. The map goes stale honestly instead of lying.
  - Your position and facing are marked. Landmarks you have seen are marked.
- **Pages:** read every collected note in full.
- **Code:** the 6 slots, filled with the glyphs you have so far.

### 5.6 Night threat: the Husks

- **Look (original):** tall, thin figures of stone and root, faceless, with a dim glowing core in the chest. They move in a jerky, stop-start way. The glow keeps them readable in the dark.
- **Count:** 2 on night 1, rising to 6 by night 7. They come out of burrows in the outer ring at nightfall and go back at dawn. They cannot enter the Yard.
- **Senses:**
  - **Sight:** a vision cone with line-of-sight checks. Its range depends on light.
  - **Sound:** sprinting makes a noise radius. Walking is quiet.
- **States:**
  - *patrol* (random waypoints)
  - *investigate* (go to the last noise)
  - *chase* (when the player is seen)
  - *search* (lost the player: sweep nearby cells and **check nearby hiding spots**)
  - back to *patrol*
- **Speed:** patrol is slower than walking. Chase is faster than walking but slower than sprinting, so stamina decides whether you can break away.
- **Pathfinding:** A* on the grid, recomputed after each wall wave.
- **Caught:** the screen goes black and you wake in the Yard. You **lose a full day**: being caught on night 3 means waking at dawn of day 5, not day 4. You keep your notes. If losing the day takes you past day 7, the game is over.
  *Superseded by 2026-11-25-endless-overtime-design.md: a catch on nights 1 to 7 still costs a day, with no "past day 7" game over; a catch on night 8 or later ends the run.*

### 5.7 Hiding (user decision: hiding allowed)

- **Hiding spots** are crevices behind hanging vines, set into *fixed* walls so a shift never removes one. There is roughly one every few cells, more in the outer ring. The vines make them easy to recognise.
- Press **E** to slip in. The view narrows to a gap in the vines and a heartbeat plays.
- A hidden player cannot be seen, with two exceptions:
  - A Husk **saw you enter** (you were in its vision cone at that moment). It comes straight to your spot.
  - A Husk in *search* sniffs at your spot. A sniffing sound warns you. Hold **Space** to hold your breath during the sniff, about 3–5 s. The breath meter holds about 6 s and refills when you let go. If you aren't holding your breath, or the meter runs out while it is next to you, you gasp and are found.
    *Superseded by 2026-11-25-endless-overtime-design.md: Space does nothing now; hiding is a 12 s air timer, then an automatic 1.5 s step out to breathe, and a Husk can see or smell you only during that breath.*
- **Being found means being flushed out, not caught** (user decision). The Husk tears the vines open and you are forced out with about a 1 s head start, then a normal chase begins. You can still sprint away and lose it. Only a Husk reaching you in the open counts as caught (§5.6).
  - A Husk that **saw you enter** goes straight to your spot and flushes you out. Holding your breath doesn't save you here.
  - In a **sniff**, holding your breath correctly means it moves on. A gasp means you're flushed out.
- This keeps hiding strong but not free. Hiding where you were just seen is risky; slipping away first and then hiding is safe.

### 5.8 Lantern

- Press **F** to toggle a hand lantern at night.
- Lantern on: you see clearly to about 15 m, but Husks with line of sight notice your light from about 30 m.
- Lantern off: moonlight only, about 6 m of useful vision, but Husks only spot you within about 8 m.

### 5.9 Controls and HUD

- WASD to move, mouse to look.
- **Shift** to sprint (stamina bar).
- **E** to interact, pick up a note, hide or leave a hiding spot, or use the exit panel.
- **Space** to hold your breath while hidden.
  *Superseded by 2026-11-25-endless-overtime-design.md: Space is removed and the breath meter becomes the 12 s air timer; holding your breath is automatic.*
- **F** for the lantern. **Tab** for the journal. **Esc** to pause.
- The HUD is minimal: compass strip, stamina bar, day counter and sun dial, pages found (n/6). The breath meter shows only while you are hidden.
- Settings: mouse sensitivity, invert Y, master volume.

### 5.10 Look and sound

- **Look:** stylized low-poly with dramatic lighting.
  - Stone walls get vertex colour plus procedural noise textures, with ivy patches.
  - Fog: far by day, about 60 m, and close at night, about 25 m.
  - One shadow-casting directional light (sun or moon) whose shadow camera follows the player.
  - Dusk is warm red-orange and night is cold blue.
- **Sound** is all WebAudio-synthesised: footsteps, grinding stone, the dusk horn, heartbeat, Husk clicks and breathing, and wind in the maze by day.

### 5.11 Saving and menus

- A title screen with **New Game** (random seed or a typed seed) and **Continue**.
- **Autosave at each dawn** to `localStorage`: seed, day, collected pages, the explored-map state, whether you were caught, and stats. The maze state comes back from seed + day. Reads and writes are wrapped so the game still runs if storage is blocked.

### 5.12 Debug mode

Opening `?debug=1` enables:
- a top-down overlay with live Husk positions and states
- clock speed ×1/×10/×60
- god mode
- reveal pages and exit
- trigger the next wall wave now
- spawn a Husk

This is needed for testing and for tuning.

## 6. Verification

- **Unit tests (Vitest)** cover the deterministic logic:
  - maze generation and braiding
  - the connectivity rule after every wave of every night, across at least 200 seeds
  - vault windows (each vault opens on at least 3 nights)
  - every note reachable at its intended time
  - hints naming the right sector and landmark
  - clock phases
  - the caught → lose-a-day rule
  - Husk state transitions
  - save/load round trip
- **In-browser checks:** a Chrome playtest of the full loop, using debug clock speed, for:
  - picking up a note
  - surviving a night hidden
  - getting caught
  - escaping
- Frame rate holds 60 fps during a wall wave with 6 Husks active.

## 7. Left to the builder

- Module layout and file structure.
- Exact tuning numbers: speeds, ranges, timings, maze density, braid ratio, share of shift walls. The values above are starting points.
- Shift-wall geometry details: how many positions per wall, and groove layout.
- Designs for the 12 glyphs, the 8 sector themes and the landmarks.
- Note wording within the templates (original, in the voice of earlier runners).
- Sound design details.
- The Three.js version: pin an exact, current, stable release.
