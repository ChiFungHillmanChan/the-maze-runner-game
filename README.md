# Shiftwall

An original first-person maze game that runs in the browser. You climb out of a cage hatch into the base, a walled clearing in the middle of a huge stone maze. By day you explore. At dusk the base gates close, the walls grind along their rails into new routes, and the Husks come out of their burrows to hunt.

Find the six pages hidden in the maze. Together they spell the code that opens the way out.

Shiftwall plays on a desktop with keyboard and mouse, and on phones and iPads with touch, held sideways.

## The world

- **The maze** is 155 cells across, 620 m from side to side, and its walls stand 30 m high. Sunlight reaches the corridor floors only around midday, so mornings and evenings out there are dim. From a base gate to the outer wall is about three minutes at a walk.
- **The base** sits in the middle, 140 m across, with a gate in each of its four walls. It holds the cage hatch, fields, an animal pen, a forest in one corner, huts and workshops, a bell tower, a campfire, and the shelter where your bedroll lies. Husks never come into the base.
- **Six zones, A to F,** divide the maze around the base. Each is a wedge of the compass, clockwise from zone A in the north, with its own stone colour, its own moss and three landmarks. The pages use the zones and landmarks to say where things are.
- **The sealed zone** is a block of 20 × 20 cells in one corner of the maze, behind a single door, the sealed door. No runner has ever been inside. The way out is in there, and the door answers only once you hold all six pages.

## Days and nights

The days never end. There is no last night: the gates close every dusk, for as long as you last.

| Phase | Length | What happens |
|---|---|---|
| Day | 10 min | The gates are open. Explore. |
| Dusk | 1 min | A horn sounds. The gates close over the last 15 seconds. |
| Night | 2 min 30 s | At nightfall the zones that move tonight grind into new routes. Once the walls stop, the Husks rise and scream. Two smaller moves settle the maze later in the night. |
| Dawn | 15 s | Light returns, the Husks sink away and the gates open. |

Once the Husks have screamed you can sleep on your bedroll in the shelter, and wake at dawn.

## How to play

- **Explore by day.** Your journal's map sketches every cell you have seen. Zoom out to see the whole maze. Pages give hints toward the next page and, later, toward the way out.
- **Get back before dark, or hide.** You can stay out at night and hide behind the vines set into the walls, but you can only hold your breath for 12 seconds at a time. A Husk that sees you slip back in drags you out.
- **Vaults.** Two vaults, dead ends behind doors, each hold a page. Each one opens only on certain nights, so going in means staying out after dark.
- **Mark your map.** Press M, or tap Draw on the map, to draw on the journal map. Time stands still while you draw. Your marks stay where you put them when the walls move.
- **Getting caught.** A Husk that catches you, or a vault that shuts with you inside, kills you. You wake at your last dawn save, so you lose at most a day.
- **Escape.** With all six pages, open the sealed door, find the exit door inside the sealed zone, and enter the six glyphs on its panel, in page order.

## Saving

There are three save slots. A New Game saves its start in the slot you pick, and the game saves again at every dawn. Continue picks up from that slot's last save, and a death reloads it. New Game or Import over a filled slot needs a second tap, so a long game is never replaced by accident. A slot whose save can't be read says so, and is never emptied on its own: it too needs the second tap.

Export save, in the pause menu, downloads the run as a file, and Import on the title screen brings it back, so a browser clearing its storage can't wipe a long game. If the browser refuses to save (a private window, or full storage), the game says so once, so you can export the run instead. Escaping empties the slot. Saves from before the bigger maze can't be continued.

## Controls

| Desktop | Touch | What it does |
|---|---|---|
| Click | Tap | Start, or resume after a pause |
| Mouse | Drag on the right half | Look around |
| W A S D | Thumb on the left half | Move |
| Shift (hold) | Push the stick to the edge | Sprint while the stamina bar lasts |
| E | Use | Take a page, hide or step out, sleep, open the sealed door or the exit panel |
| F | Lantern | Lantern on or off (dusk and night). You see further, but Husks see you from further too |
| Tab | Journal | Open or close the journal (Map, Pages, Code). The game keeps running while it is open |
| Q | Tap a tab | Next journal tab |
| M | Draw (on the Map tab) | Draw on the map, with time stopped |
| Wheel | Pinch, or + and − beside the map | Zoom the map |
| R | Centre on the map | Centre the map on you |
| Right-drag (while drawing) | Drag (two fingers while drawing) | Move the map |
| Esc | Pause | Pause |

Settings lists every control, and has volume, look sensitivity, invert Y and a Graphics setting (Auto, High or Low).

## Run it yourself

You need [Node.js](https://nodejs.org/) 22 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
```

### On a phone or iPad on the same Wi-Fi

```bash
npm run dev:lan
```

Open the "Network" address it prints on the phone, and turn the phone sideways. On iPhone, Add to Home Screen opens the game full screen.

### Other commands

```bash
npm test           # unit tests (Vitest)
npm run typecheck  # TypeScript, game and tests
npm run build      # production build into dist/
```

### Test switches

Add these to the address:

- `?debug=1` turns on the debug overlay and its keys: 1, 2 and 3 set time to ×1, ×10 or ×60, N jumps to the next wall wave, Alt+D to the next dawn, P grants every page, O opens the sealed door, Alt+R shows the pages, the exit and the vaults on the overlay, Alt+M reveals the journal map, G is god mode, H brings a Husk out of the nearest burrow, K plays a Husk scream, and Alt+V mutes the sound. Settings lists them too.
- `?touch=1` uses the touch controls on a desktop.

## How it is built

- [Three.js](https://threejs.org/), TypeScript and Vite. There is no game engine and there are no asset files: every model is built in code and every sound is synthesised with Web Audio.
- Each run comes from a seed, so the same seed gives the same maze and the same wall moves, night after night.
- The maze is drawn in chunks, so walls out of view cost nothing, and only the Husks near you are simulated.
- The rules that can be tested without a browser live in `src/core` and `src/game`, and are covered by `tests/`. Rendering is in `src/render`, sound in `src/audio`, and menus, the HUD and the journal in `src/ui`.
- Phones and tablets get lighter graphics. The game also lowers the picture sharpness a little if the frame rate drops.
- `docs/superpowers` holds the design notes and build plans for each feature.

## About the name

Shiftwall is an original game. Its world, names and creatures are its own. It is not affiliated with, or endorsed by, the *Maze Runner* books or films.

## Credits

See [CREDITS.md](CREDITS.md).

## License

[MIT](LICENSE)
