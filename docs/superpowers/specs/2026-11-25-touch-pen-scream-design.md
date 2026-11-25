# Shiftwall: phone and iPad play, a pen for the map, and Husks that scream at nightfall (design)

The user asked for three things on 25 Nov 2026, then said: "dive in and make the best for yourself". So every
choice below marked *(my call)* is the builder's, not the user's.

The user's words:

- "make mobile version, must be horizontal to play. and ipad. make sure the website practice works for mobile and
  ipad without rendering too muchs and speed works."
- "allow user to mark on the map so that if the maze moves, user can direct. or even make it easier. make a small
  pan [pen] to draw. when drawing, time doesnt count."
- "when the door close, make the husk screem."

## Goals, non-goals, anti-goals

- **Goal:** a full run is playable start to finish on an iPhone, an Android phone and an iPad, held sideways, with
  touch alone, at a steady frame rate.
- **Goal:** the player can draw on the journal map while time stands still, and the marks stay where they were
  drawn while the walls move.
- **Goal:** nightfall becomes a moment: as the gates shut, every Husk screams from its burrow, and you can hear where
  each one is.
- **Non-goals:**
  - public hosting (that is the user's call; testing goes over the home Wi-Fi)
  - app-store packaging
  - gamepad support
  - haptics
  - new gameplay rules
- **Anti-goals:**
  - Desktop play gets worse in any way. Keyboard, mouse, visuals and frame rate on desktop stay as they are.
  - Touch buttons cover the crosshair, the prompt or the air timer.
  - The pen gives information the player did not already have. It is a pause, like Esc, plus a pencil.

---

## Part 1: the Husks scream at nightfall

- **When:** every time the Husks rise for a night. That is the start of night, the moment the Yard gates finish
  closing. In overtime the gates stay open, but the Husks still rise and still scream. A debug jump into a night
  screams too. *(My call: "when the door close" read as the Yard gates at nightfall; the scream belongs to the Husks
  waking, so it also marks overtime nightfall.)*
- **Who and where:** each Husk screams once, from its burrow. The sound is placed in 3D and carries much further
  than its clicks, so you can hear the direction of every Husk across the maze.
- **How it sounds:**
  - It is synthesised like every other sound in the game; there are no recordings. It is a shriek of 1.2–2 s: a
    rising then falling pitch, with a fast waver, distortion and a breathy rasp.
  - Each Husk's start is staggered randomly over 0–1.5 s, and its pitch is varied by ±20%. Together they sound like
    a ragged chorus, not one blast.
- **Gameplay:** nothing changes. The Husks behave as they do now.
- **Debug:** with `?debug=1`, **K** plays one scream 6 m in front of the player, so it can be auditioned at any time.

## Part 2: a pen on the journal map

- **Into the pen:** press **M** at any time, or tap **Draw** on the journal's Map tab. The journal opens on the map
  in draw mode.
- **Time stops while drawing.** Draw mode counts as a menu: no clock, no Husk moves, stamina and air stand still,
  and the sound is held, as under the pause menu. The mouse is freed, so the cursor is the pen.
- **Tools** (a small bar on the Map tab):
  - **Pen:** blue ink, distinct from the map's own graphite and red pencil.
  - **Eraser:** removes each whole stroke it touches.
  - **Undo:** removes the last stroke.
  - **Clear:** tap once to arm it, then again within 3 s to clear. There is no browser dialog.
  - **Done:** leaves draw mode.
- **Leaving draw mode:**
  - M or Done goes straight back to play, and the mouse is captured again.
  - Esc leaves draw mode with the mouse still free, so it lands on "Click to resume", like Esc anywhere.
  - A stroke in progress is kept.
- **Where marks live:**
  - Marks are stored in maze coordinates, so they stay put when the walls move. That is the point: the player can
    write "route went here", "dead end", arrows and so on.
  - They draw on top of the map sketch.
- **Kept for the run:** *(My call.)*
  - **Saving:** marks are saved to their own store as each stroke ends, tagged with the run's seed.
  - **Continue:** restores the marks when the seed matches.
  - **New Game:** starts blank.
  - **Winning or losing:** clears them.
  - **Edge case:** drawing in a New Game, then quitting before its first dawn, replaces the old run's marks. This is
    accepted.
- **Limits:** 300 strokes, and 2000 points per stroke. Past a limit, new ink is ignored and nothing breaks.
- **Reading the journal without the pen** works as it does now: time runs.

## Part 3: phones and iPads

### Touch mode

- **When it is on:** when the device's main pointer is a finger (phones, and iPads without a trackpad), or with
  `?touch=1` for testing on a desktop.
- **Late switch-on:** once any touch is seen, touch mode turns on for the rest of the session. An iPad with a
  keyboard still gets touch controls if you touch the screen.
- **Desktop:** without touch, the game is exactly as before.

### Landscape only

- Held upright, a full-screen card reads "Turn your device sideways to play", and the run pauses.
- iPhone Safari cannot lock the orientation. So on Start and Resume the game asks for full screen and a landscape
  lock where the browser allows it (Android, iPad), and quietly skips it where it does not.
- **Add to Home Screen** opens it full screen. A web manifest sets `display: fullscreen` and
  `orientation: landscape`.

### Touch controls *(my call: the common mobile-shooter layout, no library)*

- **Move:** a floating stick in the left half. It centres where the thumb lands and moves analog. Pushing it to the
  outer ring (full tilt) sprints; the usual stamina rules apply, including "let go to get your breath back".
- **Look:** drag anywhere in the right half that is not a button. The Settings sensitivity and Invert Y apply.
- **Buttons:**
  - **Use**, large, bottom right, labelled with the action: Take, Hide, Step out, Sleep or Panel. It does nothing,
    dimmed, when nothing is in reach.
  - **Lantern**, beside Use.
  - **Journal** and **Pause**, top right, under the pages count.
- **Overlays:**
  - A page you just took closes on a tap or on Use.
  - The exit panel already works by tapping.
  - The journal's Pages tab scrolls by finger, and the journal has a close (✕) button.
- **Prompts:** the HUD prompt drops its "E  " key hint in touch mode, because the Use button carries the verb.
- **Pausing:** the Pause button, leaving the tab, or turning upright. Resume is a tap. There is no pointer lock on
  touch.
- **Three thumbs:** every finger is tracked on its own. A finger the browser cancels releases whatever it held, so
  the player never walks on by themselves.

### Layout

- The HUD, menus, Settings, journal, page overlay and exit panel all fit landscape screens from 640×360 (small
  Android phones) up to 1366×1024 (iPad Pro).
- On screens up to 500 px tall the layout is compact, and everything sits inside the safe areas: the notch and the
  home bar.
- There is no pinch zoom, no double-tap zoom, no text selection, no long-press callout and no pull-to-refresh.

### Speed *(my call)*

Three graphics tiers, chosen by device:

| Tier | Devices | Smoothing (MSAA) | Sharpness cap | Shadows |
|---|---|---|---|---|
| high | desktop, as now | on | 2× | 2048 map |
| medium | tablets | off | 1.5× | 1024 map |
| low | phones | off | 1.25× | off |

- **Adaptive render scale:** on every tier, the rendering resolution steps between 70% and 100% of the tier's cap to
  hold 45 fps or more. It does not flap: it lowers after one slow 2 s window and raises only after two fast ones.
- **Settings:** a new "Graphics: Auto / High / Low" row. Auto means by device. The sharpness cap and shadows change
  at once; smoothing is fixed when the game loads.

### Testing on the user's devices

- `npm run dev:lan` serves the game on the home network.
- The phone or iPad opens `http://<this Mac's address>:5173`, which the command prints.
