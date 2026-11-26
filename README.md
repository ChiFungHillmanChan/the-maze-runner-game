# Shiftwall

An original first-person maze game that runs in the browser. You wake in a clearing called the Yard, in the middle of a huge stone maze. By day you explore. At dusk the Yard gates close, the walls grind along their rails into new routes, and the Husks come out of their burrows to hunt.

Find the six pages hidden in the maze. Together they spell the code that opens the way out.

Shiftwall plays on a desktop with keyboard and mouse, and on phones and iPads with touch, held sideways.

## How to play

- **Explore by day.** Your journal's map sketches every cell you have seen. Pages give hints toward the next page and, later, toward the exit.
- **Get back before dark, or hide.** The maze moves at night. You can stay out and hide behind the vines set into the walls, but you can only hold your breath for 12 seconds at a time. A Husk that sees you slip back in drags you out.
- **Vaults.** Two sealed chambers each hold a page. Each one opens only on certain nights, so going in means staying out after dark.
- **Mark your map.** Press M, or tap Draw on the map, to draw on the journal map. Time stands still while you draw. Your marks stay where you put them when the walls move.
- **Getting caught.** A Husk that catches you, or a vault that seals you in, kills you: you wake at your last dawn save, so you lose at most a day. There is no last night: the gates close every dusk, however long you last.
- **Escape.** Find the exit door and enter the six glyphs on its panel, in page order.

There are three save slots. The game saves at each dawn, and Continue picks up from that slot's last save. Export save, in the pause menu, downloads it as a file, and Import on the title screen brings it back, so a browser clearing its storage can't wipe a long game. Saves from before the bigger maze can't be continued.

## Controls

| Desktop | Touch | What it does |
|---|---|---|
| Click | Tap | Start, or resume after a pause |
| Mouse | Drag on the right half | Look around |
| W A S D | Thumb on the left half | Move |
| Shift (hold) | Push the stick to the edge | Sprint while the stamina bar lasts |
| E | Use | Take a page, hide or step out, sleep, open the exit panel |
| F | Lantern | Lantern on or off (dusk and night). You see further, but Husks see you from further too |
| Tab | Journal | Open or close the journal (Map, Pages, Code). The game keeps running while it is open |
| Q | Tap a tab | Next journal tab |
| M | Draw (on the Map tab) | Draw on the map, with time stopped |
| Wheel | Pinch, or + and − on the map | Zoom the map |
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

- `?debug=1` turns on the debug overlay and debug keys: time speed, the next wall wave, revealing pages, god mode, and K to hear a Husk scream.
- `?touch=1` uses the touch controls on a desktop.

## How it is built

- [Three.js](https://threejs.org/), TypeScript and Vite. There is no game engine and there are no asset files: every model is built in code and every sound is synthesised with Web Audio.
- Each run comes from a seed, so the same seed gives the same maze and the same wall moves.
- The rules that can be tested without a browser live in `src/core` and `src/game`, and are covered by `tests/`. Rendering is in `src/render`, sound in `src/audio`, and menus, the HUD and the journal in `src/ui`.
- Phones and tablets get lighter graphics. The game also lowers the picture sharpness a little if the frame rate drops.
- `docs/superpowers` holds the design notes and build plans for each feature.

## About the name

Shiftwall is an original game. Its world, names and creatures are its own. It is not affiliated with, or endorsed by, the *Maze Runner* books or films.

## License

[MIT](LICENSE)
