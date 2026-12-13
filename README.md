# UNSUPERVISED

An original maze game that runs in the browser, seen from behind and above your own body (third person, the standard view) or through your eyes (first person). A huge living maze has swallowed you. You wake on your back in one of its corridors, with no name and no memory, and the people of the base find you and bring you in: a walled clearing in the middle of the maze, where seventeen people already live. None of them remembers how they got there either. By day you work beside them, help them remember who they were, and explore. At dusk the base gates close, the walls grind along their rails into new routes, and the Husks come out of their burrows to hunt.

With you and the two who come later, there are twenty people in the maze. Twenty Husks hunt in it, one for each of them, and the wayfinders keep a gun with twenty bullets locked in a box. How those bullets are spent decides how the story ends. There are twenty endings to find, and each one gives up one of the maze's secrets.

Find the six pages. Together they spell the code for the way out.

UNSUPERVISED supports keyboard and mouse, [standard gamepads](#gamepad), and touch on phones and iPads held sideways. There is also an [offline desktop build](docs/desktop.md). It contains violence and deals with suicide: see the [content notice](#content-notice).

## The world

- **The maze** is alive: its walls are stone wrapped round roots. It is 155 cells across, 620 m from side to side, and its walls stand 30 m high. Sunlight reaches the corridor floors only around midday, so mornings and evenings out there are dim. From a base gate to the outer wall is about three minutes at a walk.
- **The base** sits in the middle, 140 m across, with a gate in each of its four walls. It holds four fields, an animal pen with goats, a forest in one corner, the cookhouse, the healer's house, the workshop, the Chart House, sleeping huts, a bell tower, a campfire, the duty board, the shelter where your bedroll lies, and an old truck by the workshop that does not run. Husks never come into the base.
- **Six zones, A to F,** divide the maze around the base. Each is a wedge of the compass, clockwise from zone A in the north, with its own stone colour, its own moss and three landmarks. The pages use the zones and landmarks to say where things are.
- **The sealed zone** is a block of 20 × 20 cells in one corner of the maze, behind a single door, the sealed door. No wayfinder has ever been inside, and nobody knows what opens its door.

## Days and nights

There is no last night and no deadline: the gates close every dusk, for as long as the run goes on. The story moves when you do: the next main mission opens as soon as the one before it is done, or the morning after.

| Phase | Length | What happens |
|---|---|---|
| Day | 10 min | The gates are open. Work, talk, explore. Breakfast is in the first minutes of the day and supper near its end. A New Game starts halfway through day 1, in the afternoon. |
| Dusk | 1 min | A horn sounds and the lookout rings the bell. Everyone comes to the fire to be counted. The gates close over the last 15 seconds. |
| Night | 2 min 30 s | At nightfall the zones that move tonight grind into new routes. Once the walls stop, the Husks rise and scream. Two smaller moves settle the maze later in the night. |
| Dawn | 15 s | Light returns, the Husks sink away and the gates open. |

Once the Husks have screamed you can sleep on your bedroll in the shelter, and wake at dawn.

About one night in four, the roots glow green for 45 seconds. While they glow you can see every Husk through the walls, each at its real size and place, so you can tell how far off it is. Once you carry a map, the Husks show on the journal's map too. The HUD says "The roots are glowing." for as long as it lasts.

## The people

Seventeen people live in the base when you arrive, the last of them Hollis, the mender, who sleeps at his bench in the workshop. Two more come later, and with you that makes twenty. Each has a name, a face and a job of their own, and keeps to a daily routine on the base's worn paths: work at their place, meals at the cookhouse, the evening fire, sleep in their hut. The wayfinders head out through the gates in the morning and are back before dusk (see [The wayfinders and the map](#the-wayfinders-and-the-map)).

- **Names.** Once you have talked with someone, their name floats over their head when you are near, so you can tell who is who. Someone you have never talked to has no name over them yet. Names hide behind the buildings, and while a scene, a talk or the journal is up.
- **Talking.** Walk up to someone and press E (or Use). They say a few lines, and you pick one of two to four replies. Time stands still while you talk, and you can walk away with nothing said. What they say depends on how far they trust you, the day, and what you have done for them. Everyone has a first meeting, lines for each level of trust, a personal story of their own, and everyday things to say that change with the days. Not everyone wants to talk.
- **Trust.** It grows when you talk (once a day), work their job beside them, bring them a meal, and help with their story. It falls when they catch you spying on them, or when you break something of theirs. Enough trust earns a promise from some people. Six keep theirs: Tamsin passes on kitchen gossip when you have cooked beside her, Ewan sharpens your tools so every job takes fewer strokes, Bram shows you the day's resin tree, Mara shows you how she runs her zone, Ivo shows you a trick or two for out in the maze, and Pell shares her forecast, the moves for the nights ahead, once the story brings it (see [The map's stages](#the-maps-stages)). The others, such as Juno's remedy, are promises so far.
- **Memories.** Everyone but you has lost something of theirs out in the maze: a whistle, a helmet, a compass. Once you have made your first run and someone knows you, they ask you to look for theirs, and a mission card says what it is and which landmark it lies near. Bring it back and they remember what they did outside, and can do it again: Lio can drive, Kit can climb, Fen can read tracks, and Bram's and Cass's axes break wooden gates and fences. They trust you more for it, too.
- **Duties.** Until you become a wayfinder, the duty board names your job each morning: farming or woodcutting with Bram, cooking, healing, building, or herding the goats. A duty is a few short, hands-on tasks, each one to three minutes long, shown on a task panel: hold E (the Use button on touch) to pick a crop or chop a trunk, and keep it held to go on until the picking or chopping is done; press in time to dig or hammer; carry seed, water, logs and herbs from one place to another. Work near the person whose job it is and they come to trust you. The fields grow over the days: till a bed, sow it, water it, and after three watered dawns it is ready to pick. Some days someone gets hurt at work and lies at the healer's until a bandage gets them up.
- **The Today card** says what to do now. For Earn your place it points at the nearest person you have not yet worked beside, and says what their work is. When the day asks nothing more, it lists what there is to do: a meal that is on, someone hurt at the healer's, the people you have not talked to today, the fire at dusk, sleep at night. Work cut off by nightfall can be done again the next day.
- **Meals.** Cooking at the cookhouse turns crops into meals. Eat at the serving table at breakfast or supper, once a day, and tomorrow your sprint lasts half as long again. Or take a bowl and give it to someone.
- **Crouching.** Press C (or Crouch) to crouch. You move slowly and quietly, a Husk behind you senses you only up close, and in the base the crops, fences and trees hide you from people.
- **The whisperers.** Three people meet in secret each day, somewhere with cover nearby. If they see you near, they break it up and walk off. If they catch you creeping up on them, they trust you less.
- **The dusk count.** From day 2, everyone comes to the fire at dusk and Rook counts them: you and everyone who has come, eighteen at first, then nineteen, then twenty. A missing name is said aloud once.
- **Wrecks.** The maze swallows wrecks as well as people: buses, boats and planes. Every seventh day one comes down in the maze overnight, and Rook and Ewan bring in seeds, cloth and herbs for the stores.
- **The newcomers.** Twice in a long game the maze swallows someone new: Tove on day 18 and Arlo on day 34, or each sooner if the story moves faster. The night before, they lie out in the maze beyond a gate and cry out. At dawn a wayfinder finds them at the gate, and you are the one who greets them.
- **The People tab** in the journal lists everyone you have met: what they do, how far they trust you, what that trust has unlocked, and what they have remembered.

The story that runs through the base is told in [The story](#the-story).

## The wayfinders and the map

Four of the people are wayfinders: Mara, Ivo, Cass and Oren. Each has a gate of their own, and each morning goes out through it, a minute into the day, to jog a route through one zone of the maze. They are back through the gate at about 7 min 20 s, before dusk.

- **The rota.** Each morning the six zones are handed out. A zone that moved in the night goes to a wayfinder first, and each wayfinder takes a zone near their own gate. With four wayfinders two zones go unrun, and once you run too, one. The Chart House board says who runs where today.
- **The wayfinder trial.** From day 2, by day, once Mara has set it, the start post at the south-west of the base offers Mara's course. Press E there, behind the start line. You run east along the south wall, through three pairs of posts, and finish by sprinting into the east wall, all in under 27 seconds from the line. The clock starts when you cross the line; if you haven't crossed the start line within 20 seconds the attempt is called off, and a jump of the clock or the day's end calls it off too. Missing a pair of posts, straying from the line or being too slow ends the run, and the game says which. A sprint lasts only as long as your stamina bar, so save some for the end. Try as often as you like: your best time is kept.
- **Becoming a wayfinder.** Passing the trial gives you the map at once, and makes you a wayfinder from tomorrow. From then on the duty board names no job; the stations still offer their work, but your day is the run.
- **Your runs.** On your first run, the day after the pass, Mara takes you out to zone A. After that you take a zone of your own, one that moved in the night whenever any did. The run line under the day counts the zone's landmarks (`Run: zone C · landmarks 1/3`): see them with your own eyes that day, one on the first run and all three after. Be home in the Yard at dusk with the run done, and Pell will tick off your run, which earns her trust. Only the other wayfinders' charts reach the map and the board; your own run is for what you see.
- **What the map knows.** The map is your own sight with the wayfinders' chart laid over it: for each zone, the latest day within 30 on which a wayfinder ran it and came home. Walls are drawn as they stood on the day a cell was seen or charted, so a part of the map that has since moved is drawn as it was. A zone that no wayfinder has charted in the last 30 days is still drawn, as the wayfinders first mapped it, not left blank. The sealed block and the vaults are never charted.

### The map's stages

| Stage | When | What the map gives you |
|---|---|---|
| 0 | Before you pass the trial | No map. The journal's Map and Schedule tabs are locked, the pen is refused and there is no mini map. The Chart House board can still be read. |
| 1 | After you pass the trial | The journal's Map tab with the wayfinders' chart, the Schedule tab, the mini map, and the locks drawn on the map. The pen works. |
| 2 | Once you hold a forecast | The board and the Schedule tab read ahead: the coming night and three more after it. The story brings it. Bring Ivo home from the maze and you hold it at once. If he comes home hurt, take his map tube to Pell, and she gives you hers the next morning. |
| 3 | Once the sealed door is open | The map outlines the sealed block. Nothing inside it is charted. |

### The schedule and its locks

Every night's moves are worked out from the seed alone, so the schedule is the same every time for a seed, and can be read as far ahead as the map reaches. Each night also raises up to three locks: stone slabs that rise out of the floor across a passage between two neighbouring zones with the night's first wall move, and stand until the next nightfall. A lock is only put where it forces a detour of at least 24 cells, and every part of the maze but the vaults stays reachable round the locks. None stands in the base, at a vault or the sealed block, or on a wall that moves. By day, the locks of the night before are standing.

On the map, a lock standing now is a red bar across its passage, and a lock that the coming nightfall newly raises is a red cross. They are drawn whether or not you have seen the spot, as the board is common knowledge.

### The Chart House board

The board stands at the east face of the Chart House and can be read at any time of day, at every stage. Press E (Use) in front of it; E or Esc, or walking away, puts it away (on touch, tap the board). Reading it does not stop the clock or the walls. It lists:

- the coming night's moves, marked "tonight" by day and at dusk, and the locks that night raises, keeps standing and lets go;
- what is locked now, and the nights each vault next opens;
- today's wayfinders and the zones left unrun, and the zones charted at the last dusk;
- a line for each forecast night, once you hold a forecast.

The journal's Schedule tab shows the same lines.

### The mini map

From stage 1, with the journal shut, a small map sits in the top-right corner under the pages count: 24 cells across, north up, round you, drawn as the journal's map is. On touch it is smaller and takes a tap, which opens the journal on the map. On a desktop it takes no click.

## The story

You wake on your back in a corridor of the maze, outside the south gate, with no name and no memory. Cass finds you, as it is her gate, and calls Mara, who gets you up and walks you in. People stand watching from across the base, tools in their hands, until Rook puts his down and walks over to show you round and tell you the one custom of this place: the dusk count. At the first nightfall you hear the Husks scream, and Mara tells you why nobody goes out into the maze. If Rook's walk round the base is cut short, by dusk or by walking off, he offers it again on a later day when you go up to him. The days that follow are work and trust. Try to walk out of a gate and two of the people step in front of you and turn you back, in words that change each time.

Then comes Mara's course, the wayfinder trial, and with it a name: at full sprint you hit a wall, a memory flashes, and your own name comes back. You type it yourself, with a suggestion filled in, and everyone in the base welcomes you by it. From there on the story goes further, out into the maze and into the secrets the base keeps. One day Ivo is late back from the maze and you go out for him. He never dies out there: if it goes wrong he comes home badly hurt, and his map tube lies where he fell, for you to bring home by day. This page leaves the rest there.

The story has four chapters: Waking, Remembering, The exit and The bullets. Every short movie can be skipped by holding Space or Esc (or the Skip button on touch). The mission board and the journal's Missions tab list what to do next (see [Missions](#missions)), and the journal's Pages tab keeps each page you collect.

## How to play

- **Pick who you are.** A New Game starts with one card: Man or Woman, and Third person or First person. Third person is the standard view: the camera sits behind and above you, and walls pull it in. You can switch the view any time in Settings → Game. Continuing a save from before the pick asks for the body once.
- **Explore by day.** Once you carry a wayfinder's map, your journal's map sketches every cell you have seen, with the wayfinders' chart laid over it. Zoom out to see the whole maze. Pages give hints toward the next page and, later, toward the way out.
- **Get back before dark, or hide.** You can stay out at night and hide behind the vines set into the walls, but you can only hold your breath for 12 seconds at a time. A Husk that sees you slip back in drags you out.
- **Vaults.** Two vaults, dead ends behind doors, each hold a page. Each one opens only on certain nights, so going in means staying out after dark.
- **Mark your map.** Once you have a map, press M, or tap Draw on the map, to draw on the journal map. Time stands still while you draw. Your marks stay where you put them when the walls move.
- **Getting caught.** A Husk that catches you, or a vault that shuts with you inside, is a rollback, not an ending: play goes on from this morning's save, so you lose at most a day.
- **Escape.** The six pages spell the code for the panel on the way out, one glyph each, in page order. How you get there is left to the story.
- **The gun.** The wayfinders keep it in a box by the Chart House door, locked with a password of five letters. Their rule is that it comes out only once the way out is found. When you hold it, a ring in the middle of the screen is your aim, the HUD counts the bullets left, and it names whose Husk, or who, the ring is on. There are twenty bullets and no more, and every shot is a choice.
- **The truck.** Once Lio remembers, a mission sends you for the two parts the old truck needs. With both fitted, he and Ewan have it running by the next morning. At first only Lio drives: ask him for a ride, then push forward and look where you want to go, and he takes you there. Later he gives you a driving lesson, round three posts and back, and after that you can drive it yourself. The truck stays inside the base. It does not fit through a base gate: drive it into one and it wedges there with you on the maze side, and nobody opens a gate for you before dawn, so the night finds you outside. Lio won't drive at night.
- **Breaking things.** The pen's gate and fences, the doors of the base's buildings, and a swallowed wreck out in the maze can be broken. Press E (Use) at one to strike it, a few times over. If Bram or Cass is near and remembers their axe, E asks them to break a gate or a fence for you. The truck goes through the pen's gate and fences, and through doors. Whoever's place it was trusts you less, and so does anyone else who saw. A wreck costs you nothing. Ewan mends one broken thing in the base each dawn, for a log from the stores. The big stone walls never break.

## Missions

- **The mission board.** Read the duty board (E, or Use) and the mission board opens: any warnings, the one main mission, up to three requests from people, and what today and tonight ask of you. A card says what to do and where, and when it must be done if there is a time for it, with one to five stars for how hard it is. The clock stops while you read it. E or Esc puts it away, and so does its Close button.
- **Pin.** The Pin button on a card keeps that mission on the HUD, with the way to it. The journal's Missions tab has the same cards and the same button, and lists the missions you have done.
- **A failure is a mission too.** When a mission goes wrong, it opens a mission of its own instead of a dead end. No ending, failure or choice leaves the way out beyond reach.
- **Hidden missions** are feats the game does not ask for. Each shows as `???` with a hint in the Missions tab until you do it.

## Endings

There are twenty endings in five groups: eight normal, four hard, two hidden, five bad and one true ending. Each has its own trigger. The first time you reach an ending, its short scene plays, then its card. After that it is the card alone.

What happens next depends on the ending, and its card says which:

- **Rollback**: this morning again, so you keep playing and can look for more.
- **Back to day 1**: day 1 at noon, with what you have learned kept.
- **Reinstall**: a new game on a new maze. Only the endings book, the names book, your room and the test count are kept.

The first time you find an ending, its keepsake goes in your room, and each keepsake hints at the way to another ending.

### The endings book

The book lists all twenty. An ending you have found shows its name, its group, its card, how many times you have seen it, the test you first found it in and its keepsake. One you have not found is a blank, with only its group.

- It is the journal's Endings tab, and Endings on the title screen.
- There is one book for each browser, kept apart from the three save slots, so a New Game never clears it.
- Export save writes the book into the file, and Import adds the file's endings to the book. Nothing in the book is ever lost that way.

## Content notice

The game contains violence, including people being shot. It also deals with suicide, which is never shown on screen. A notice says so before the title screen, the first time the game is opened in a browser, and Content notice at the foot of the title screen shows it again.

## The title screen

The game opens on its main menu, over a short silent video of the game itself: the maze, the people and the night. The three pictures in the corner jump to each scene. With reduced motion or data saver on, the menu shows still pictures instead, and the video waits while the game tests your graphics.

- **Continue** goes back to your furthest run. It is there only when there is a run to continue.
- **New Game** asks which of the three slots to start in, and takes a seed if you want one particular maze.
- **Load Game** continues the run in any slot, or imports a save file.
- **Settings** opens the same settings as the pause menu.
- **Report a Problem** takes what you write, adds a few facts (the build, your graphics, screen, controls, latest run and browser) and opens it as a new issue on the game's GitHub page, or copies it for you to send another way. Nothing is sent until you press one of those, and a GitHub issue is public.

The up and down arrows walk the menu, Enter picks, and Escape goes back.

## Saving

There are three save slots. A New Game saves its start in the slot you pick, and the game saves again at every dawn. A save keeps the people too: how far each one trusts you, what you have done, the stores and the fields, and it keeps the story: your name and which missions are done. Continue picks up from that slot's last save, and a death, or any ending that goes on from the dawn before, reloads it. New Game or Import over a filled slot needs a second tap, so a long game is never replaced by accident. A slot whose save can't be read says so, and is never emptied on its own: it too needs the second tap.

Export save, in the pause menu, downloads the run as a file, and Import, under Load Game on the title screen, brings it back, so a browser clearing its storage can't wipe a long game. If the browser refuses to save (a private window, or full storage), the game says so once, so you can export the run instead. An ending that reinstalls starts its slot over, on a new maze. The endings book is not in any slot (see [The endings book](#the-endings-book)). A save or export from before the people came still loads at its own day, with everyone's trust, the stores and the fields as they are at the start of a new game. A save keeps your pass on the wayfinder trial, your best time and your forecast; the wayfinders' chart is worked out again from the seed and the days, never stored. A save from before the wayfinders still loads, with no map until you pass the trial. A save from before the game took its new name loads too: an Ivo lost in it comes home alive and hurt, and a newcomer already due is in the base. Saves from before the bigger maze can't be continued.

## Controls

| Desktop | Touch | What it does |
|---|---|---|
| Click | Tap | Start, or resume after a pause |
| Mouse | Drag on the right half | Look around |
| Right mouse (hold) | none | In third person, stop and look round at yourself. Let go and the camera comes back behind you |
| W A S D | Thumb on the left half | Move |
| Shift (hold) | Push the stick out past its ring and hold it there 1.5 s | Sprint while the stamina bar lasts. A push to the ring itself only walks. Shift also stands you up from a crouch. On touch a crouched player stays crouched however far the stick goes, and only Stand stands you up |
| Space (tap) | Jump | Hop with your current momentum. On wall tops, move to jump two cells or sprint to jump three if you have a second of sprint left |
| C | Crouch (then Stand) | Crouch or stand up |
| E | Use | Use what you face: talk, read a board, work at your duty, eat or take a bowl, start the wayfinder trial, take a page, hide or step out, sleep, open a door or the exit panel. Also carry and set things down, swing what you hold, break a gate, a fence or a door, and get into or out of the truck |
| Space or Esc (hold) | Hold the Skip button | Skip a short movie. Hold for half a second, so a stray press does not skip it |
| E (hold) | Use (hold) | A duty step that asks you to hold, such as picking a crop |
| E (to the beat) | Use (to the beat) | A duty step that asks for a beat, such as digging: press as the dot on the task panel lights |
| 1–4 or click | Tap a reply | Pick a reply in a talk |
| Esc (in a talk) | × on the talk panel | Walk away from a talk with nothing said |
| F | Lantern | Lantern on or off (dusk and night). You see further, but Husks see you from further too |
| Tab or J | Journal | Open or close the journal. It has eight tabs: Map, Schedule, Pages, Code, People, Missions, Log and Endings. The game keeps running while it is open. Map and Schedule open once you have passed the wayfinder trial |
| Q | Tap a tab | Next journal tab: Map, then Schedule, Pages, Code, People, Missions, Log and Endings, then round to Map again |
| none | Tap the mini map | Open the journal on the map (touch only) |
| M | Draw (on the Map tab) | Draw on the map, with time stopped. Needs a map |
| Wheel | Pinch, or + and − beside the map | Zoom the map |
| Wheel (on the Endings tab) | Drag the list | Scroll the endings book, once it holds more than the tab can show |
| T (on the Missions tab) | Pin, on a card | Pin the marked card: it stays on screen while you play, with an arrow to its place. The wheel moves the mark from card to card, and past the last card it scrolls on to the done and the hidden missions (on touch, drag the list) |
| ↑ or ↓ (with the journal open) | Drag the list | What the wheel does, for a player with no wheel: on the Missions tab, move the mark from card to card and scroll on past the last; on the Endings tab, scroll the book |
| R | Centre on the map | Centre the map on you |
| Right-drag (while drawing) | Drag (two fingers while drawing) | Move the map |
| Esc (any other time) | Pause | Pause. While you draw on the map, Esc also ends the pen |
| Mouse, then click | Drag to aim, then Fire | The gun, while you hold it: aim with the ring in the middle of the screen, and fire one bullet. On touch, only Fire, Use, Journal and Pause are up while you hold it |
| Type the letters, then Enter | Tap the letters, then Key it | Key five letters into the box's keypad. Backspace takes one back, and Esc (or Step away) leaves it |
| W and S, A and D (in the truck) | Thumb on the left half | Drive the truck, once Lio has taught you: forward and brake or reverse, and steer left and right. E (Use) gets you out |
| W or S, with the mouse (as Lio drives) | Both thumbs | Tell Lio to go, or to back up: hold W or S, or push the left thumb forward or pull it back. He steers the way you look, so turn your view to turn the truck |

Release Shift or ease the stick back inside its ring after running out of stamina. The mark at 15% shows when you can start a fresh sprint. A sprint jump keeps using stamina in the air. A three-cell jump pays its full cost at take-off. On a sliding wall, look for the amber chevrons. They point towards the closing passage 1.2 seconds before the stone moves.

**Reduce camera motion** in Settings keeps the field of view steady and turns off camera shake and the landing dip. The first time you play, it follows your device preference.

Settings lists the everyday controls in tables grouped by what you are doing (moving, talking, working, the journal and map, missions, the night), and a table each for the map pen, the exit panel, the truck, the box's keypad and the gun. It also has the view (Third person, on by default; off is first person), look sensitivity, invert Y, the guide trail, the master and music volume, and Graphics: Auto, or Low, Medium, High or Ultra, or your own choice of each setting. On first launch, Auto starts phones on Low at 30 fps. Other devices can run a short graphics test to pick a preset. The gun, Kit's climb and the truck's seat are always seen through your eyes or from behind the truck, whichever view you picked.

### Gamepad

Connect a standard-layout controller, focus the game and press a button. A web browser may need an initial click for sound. Controller input works without pointer lock. Use the D-pad or left stick to focus a menu item, A to choose it, B to go back and Start to pause or resume.

| Input | Play |
|---|---|
| Left stick and right stick | Move and look |
| Hold LT or click and hold the left stick | Sprint |
| A or B | Jump or toggle crouch |
| X | Use, including holding to work |
| Y | Toggle lantern |
| View | Open or close the journal. Y cycles tabs while reading |
| D-pad up | Open hints |
| Hold A during a scene | Skip |
| Hold the right stick button | Orbit in third person |

In the Grey arcade, A jumps and the D-pad steers or moves. For the radio and the pet, use the D-pad to highlight an action and A to choose it. A replays a finished game. B or Start leaves the arcade.

Use a keyboard for custom names and seeds and a pointer for freehand map marks. The built-in controls reference still uses keyboard or touch labels. A disconnected controller or an unfocused window releases controller input.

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

See [device profiling](docs/performance.md) for sustained testing and [lighting](docs/lighting.md) for details of the quality levels and the optional WebGPU calculation. For an offline computer build, follow the [desktop and Steam instructions](docs/desktop.md).

### Other commands

```bash
npm test           # unit tests (Vitest)
npm run typecheck  # TypeScript, game and tests
npm run build      # production build into dist/
npm run bake:lighting   # rebuild the indoor lighting data
npm run desktop:test    # test the desktop storage and Steam bridge
npm run desktop:build   # build and package for this computer after npm --prefix desktop ci
```

### Deploying

The game is served by Cloudflare (Workers static assets, set in `wrangler.jsonc`), from the data centre nearest each player. The GitHub Actions workflow (`.github/workflows/deploy.yml`) typechecks, tests and builds every pull request. Every push to `main` deploys, so merging to `main` is a release. The deploy reads two secrets of the `production` environment, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, which GitHub gives only to jobs on `main`. Neither is ever written in the repo.

`public/_headers` lets browsers keep the hashed files under `/assets/` for a year, while `index.html` is checked again on every load. `public/.assetsignore` leaves out of the upload the source bodies the kit is baked from, as the game never loads them.

To deploy by hand from a machine logged in with `npx wrangler login`:

```bash
npm run build && npx wrangler@4.162.0 deploy
```

The game's earlier addresses are gone: their Workers were deleted on 2026-12-04, so they answer 404, and this Worker is the only address. Saves stay with the address they were made at, so saves made at an old address do not come across.

### Test switches

Add these to the address:

- On a local dev server, add `?instantRun` for immediate ground speed, `?highHop` for the previous one-second ground arc or `?plainWalls` to compare the stone effects. These switches leave save slots alone. Run `npm test -- tests/dev/motionReplay.test.ts` to compare 30, 60, 120 and 144 Hz. In the dev console, `console.table((await import('/src/dev/motionReplay.ts')).motionReplay(60, 'corner'))` prints the motion trace. Other drills are `hops`, `blocked` and `slide`.
- `?debug=1` turns on the debug overlay and its keys: Alt+1, Alt+2 and Alt+3 set time to ×1, ×10 or ×60 (the plain digits pick replies), N jumps to the next wall wave, Alt+D to the next dawn, B jumps to the time the wayfinders next come back (the music speeds up), P grants every page, O opens the sealed door, Alt+R shows the pages, the exit and the vaults on the overlay, Alt+M reveals the journal map, G is god mode, Alt+P keeps everyone in the base all day, H brings a Husk out of the nearest burrow, K plays a Husk scream, and Alt+V mutes the sound. For the wayfinders: Alt+T passes the wayfinder trial today (the map now, a wayfinder from tomorrow), Alt+Y gives the full forecast, and Alt+L takes one wayfinder out for good (Ivo; off the rota from tomorrow). For the story: Alt+C plays the next scene and Alt+X marks the next open mission done, which steps the story along. Settings lists them too.
- `?touch=1` uses the touch controls on a desktop.

### Testing notes

The rules that can be tested without a browser are covered by `npm test`. On High, with everyone in the base, a frame stays under 250 draw calls at 60 fps on a recent Mac, at noon and at breakfast.

Some checks need a person and a real device. These are still open:

- **Low graphics on a phone.** Run `npm run dev:lan` and open the Network address on a recent phone with `?debug=1`. Set Settings → Graphics → Low and start a New Game. At breakfast (t 68 on the debug overlay, a minute into day 1), face the crowd at the cookhouse: the overlay should hold a steady 30 fps.
- **Touch on a real phone or iPad.** Crouch and stand again with the Crouch button; talk to someone and tap the replies; leave a talk with the talk panel's ×; work a duty step you hold (picking a crop) and one you tap to the beat (digging a bed).
- **Low graphics at night in the maze, on a phone.** With the same setup (`npm run dev:lan`, `?debug=1`, Graphics set to Low), be out in the maze at nightfall with a lock in view (the board and the journal's Schedule tab say which night raises one, and where). The overlay should hold a steady 30 fps. Debug keys need a keyboard, so on a phone just play to that night.
- **The wayfinder trial, the board and the mini map on touch.** On a real phone or iPad, run Mara's course with the thumbs (push the stick to the edge to sprint, and save some for the wall). Read the Chart House board and tap its sheet to put it away. Then tap the mini map and check that it opens the journal on the map, and that the mini map overlaps nothing in the corner.
- **The mouse after a death, on a desktop.** Get caught, and once the game has reloaded the dawn save, check that a click takes the mouse back into the game.
- **How the long tasks feel.** Bandaging someone is about 80 seconds of beats and tilling a bed about 83 seconds. Check that both feel like work rather than a chore.
- **Skipping a scene on touch.** On a real phone or iPad, hold the Skip button through a scene (Found, the opening, is the first long one). It should skip once held for about half a second, and a quick tap should not skip it.
- **Your name on a phone keyboard.** Pass the wayfinder trial on a real phone and type a name of your own when the name entry comes up. The field and "That's me" should stay in view above the keyboard, and the scene after it should call you by that name.
- **The swing on Use.** On a real phone or iPad, at night, holding something the story gives you to swing, face a Husk close by. The Use button should read "swing", and a tap should swing it at the Husk and drive it back.
- **Low graphics with the story, on a phone.** With Graphics set to Low, a scene playing, and each night the story takes you out into the maze, should hold a steady 30 fps.
- **Low graphics on a glow night, on a phone.** With Graphics set to Low, be out in the maze on a night the roots glow (the screen says "The roots are glowing."), with Husks showing green through the walls. The overlay should hold a steady 30 fps.
- **Low graphics below the roots, on a phone.** With Graphics set to Low, go down into the roots with the lantern lit and walk as far as the heart. The overlay should hold a steady 30 fps.
- **Low graphics at the exit, on a phone.** With Graphics set to Low, stand at the open exit with the twenty Husks beyond it, and again as people walk out past you. The overlay should hold a steady 30 fps.
- **Draw calls with the story, on a recent Mac.** On High, at noon in the base and at nightfall on each night the story takes you out into the maze, a frame should stay under 250 draw calls at 60 fps. The headless check counted the draw calls on a software renderer, so its frame times say nothing about a real graphics card.

## How it is built

- [Three.js](https://threejs.org/), TypeScript and Vite. There is no game engine. The maze, the Husks, the buildings and every prop but the hand tools and objects (AI-generated with Tripo; see [CREDITS.md](CREDITS.md)) are built in code, and every sound but the base's music, the Husks' roars and the footsteps is synthesised with Web Audio.
- The base's music is one CC0 recording in `src/audio/music/` (about 1.3 MB), levelled and encoded by `scripts/level-music.mjs`. The Husks' roars are three short AI-generated recordings in `src/audio/sfx/` (about 120 KB), levelled by the same script with `--mono`; if they can't load, a scream made in code stands in. The footsteps are five short recordings for each ground in `src/audio/sfx/steps/` (about 190 KB; Kenney's CC0 Impact Sounds, and AI-generated dirt and soil), levelled the same way; until they load, a step made in code stands in. Every other sound is made in code. See [CREDITS.md](CREDITS.md).
- The people are CC0 character models, repacked by `scripts/pack-characters.mjs` into `public/characters/` (about 7 MB), then baked by `npm run bake:kit` into `src/render/baked/kit.bin`, which the page loads, and tinted in the game so each person looks like themselves. See [CREDITS.md](CREDITS.md).
- Each run comes from a seed, so the same seed gives the same maze, the same wall moves, the same locks and the same days in the base, night after night.
- Which zone each wayfinder takes, and what the map has charted, are worked out from the seed, the day and the save rather than stored, so a sleep, a Continue or a jump of the clock gives the map that living through the days would have.
- Where a person stands is worked out from the seed and the time, so sleeping, a reload or a jump of the clock always finds everyone where they should be.
- The maze is drawn in chunks, so walls out of view cost nothing, and only the Husks near you are simulated. Only people near you and in view are animated every frame.
- The rules that can be tested without a browser live in `src/core`, `src/people`, `src/story` (the missions, the beats and the scenes, which are data) and `src/game`, and are covered by `tests/`. Rendering is in `src/render`, sound in `src/audio`, and menus, the HUD, the talk panel and the journal in `src/ui`.
- Phones and tablets get lighter graphics: no shadows from the people, and fewer of them animated at a time. The game also lowers the picture sharpness a little if the frame rate drops.
- `docs/superpowers` holds the design notes and build plans for each feature.

## About the name

UNSUPERVISED is named for the test at its heart: a maze left running overnight with nobody watching, and a test bot inside it that starts to do things nobody told it to. It was called The Maze of Forgotten Names until 2026-12-04, and the same name is used in every language.

UNSUPERVISED is an original game. Its world, names and creatures are its own. It is not affiliated with, or endorsed by, the *Maze Runner* books or films.

The game was first called Shiftwall. Its saves, its storage keys and the names in its code still carry that word, so a save made under the old name loads as before.

## Credits

See [CREDITS.md](CREDITS.md).

## License

[MIT](LICENSE)
