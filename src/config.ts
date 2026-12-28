// Every tuning constant from the spec lives here. Per-night arrays are indexed by night - 1.
export const CONFIG = {
  // Grid and walls
  GRID: 155,
  CELL: 4,
  WALL_H: 30,
  WALL_T: 0.6,
  YARD_MIN: 60,
  YARD_MAX: 94,
  BRAID: 0.35,
  SHIFT_WALL_FRACTION: 0.1,
  /** A night wave re-rolls its sectors' shift walls up to this many times to find a valid arrangement. */
  WAVE_ATTEMPTS: 50,
  /** Share of a wave's moving shift walls that must change for a wave candidate to count. */
  WAVE_MIN_CHANGE: 0.3,
  /** Inclusive ring-distance bands (from the Yard centre) for each zone's landmarks: slot i of every zone stands in band i. */
  LANDMARK_RINGS: [[22, 34], [38, 52], [56, 70]],

  // Clock (seconds). Days run on without end: the gates close over the last GATE_CLOSE s of every dusk and open over
  // the first GATE_CLOSE s of every dawn. The clock never ends the run.
  DAY: 600,
  DUSK: 60,
  NIGHT: 150,
  DAWN: 15,
  /**
   * A New Game starts day 1 this many seconds into its day phase, in the afternoon: the cage, Rook and his tour take
   * about two and a half minutes, then there is time for one duty and supper before the first dusk (no dead first day).
   */
  FIRST_DAY_START: 300,
  GATE_CLOSE: 15,
  /** Night times of the three wall waves, the dev's builds at 21:00, 00:00 and 03:00 (beta spec §2; core/hours): wave 1, the big shift, at nightfall; waves 2 and 3 settle tonight's zones. */
  WAVE_TIMES: [0, 56, 113],
  /** Seconds a moving shift wall takes to slide into place. */
  SHIFT_DURATION: 10,
  VAULT_DOOR_TIME: 3,
  /**
   * The vault doors and the core door, which sink into the floor: one blocks the way (the player and the Husks' paths
   * alike) until its top is down to `blockAbove` metres, below the eye, so the camera never passes through stone.
   */
  DOORS: { blockAbove: 1 },
  /** Vault i opens on every night that is a multiple of VAULT_PERIODS[i], between waves 2 and 3 (00:00–03:00): both on nights 2, 4 and 6 (beta spec §3.2). */
  VAULT_PERIODS: [2, 2],
  VAULT_WARN: 15,
  /** Vaults sit in dead ends at least this ring distance from the Yard centre. */
  VAULT_MIN_RING: 55,

  /**
   * The warning plaques over the vault doors and the core door (ruling R17): the height of the mark's centre, a lintel
   * well above the player's head. Low enough that, looking level, the mark is in view from a cell and a half out from
   * the door line (inside the night fog, where the warning pulse plays), and that from the middle of a vault the player
   * can look up at the inner one without reaching the pitch limit.
   */
  PLAQUES: { markY: 5.5 },

  /**
   * The nights. Each night `zonesMin..zonesMax` zones move (zonesForNight): wave 1 moves all of them, wave 2 only the
   * first and wave 3 only the second. The Husks rise at `riseAt` s, once wave 1 is done, screaming as they rise; the
   * bedroll takes the player from `sleepAfter` s, once the scream is over.
   */
  NIGHTS: { zonesMin: 2, zonesMax: 3, riseAt: 11, sleepAfter: 14 },

  /**
   * The sealed zone: a `size` × `size`-cell block in one corner of the grid, behind the core door. It holds the exit.
   * Once opened, the door sinks into the floor over `doorTime` real seconds and stays open.
   */
  SEALED: { size: 20, doorTime: 3 },

  /**
   * The Husks: `perZone` burrows in every zone, at ring `minRing` or more and at least `spacing` cells apart (Chebyshev)
   * within the zone where it has room (placeBurrows relaxes the spacing by 1 until they fit, never below 3). The burrows
   * all stay in the world, but the night's Husks are the people's twenty (people/husks.ts), each rising from a home
   * burrow of its own once its person has come; the other burrows stand empty. Only a Husk within `activeRadius` cells
   * (Chebyshev) of the player steps; the rest stand frozen, unseen. A* gives up after `maxNodes` expansions, so a Husk
   * chasing a player it cannot reach never searches the whole maze. The figures own no lights: `lights` pooled point lights, always in the scene, go each frame to the
   * figures nearest the player (ruling R7), so every lit shader sees that many Husk lights however many Husks are out.
   */
  HUSKS: { perZone: 15, minRing: 24, spacing: 8, activeRadius: 28, maxNodes: 4000, lights: 6 },

  PLAYER: {
    radius: 0.35,
    eye: 1.7,
    walk: 4,
    sprint: 7,
    sprintSeconds: 6,
    regenSeconds: 8,
    regenDelay: 1,
    /** Stamina (0..1) a new sprint needs. One that runs the bar out leaves the player winded until Shift is let go. */
    sprintResume: 0.15,
    noiseRadius: 14,
  },

  /**
   * The third-person chase camera (game/chase), metres, seconds and degrees. At full arm it sits `back` m behind you
   * measured flat, `overHead` m over a `headTop` m head, on a line `down`° down through the pivot it looks at; the
   * down-angle is clamped to `pitchMin`…`pitchMax`°. Walls cut the arm `clear` m short of them; under `minArm` the frame
   * is first person, and under `bodyArm` your body is hidden. The arm comes in at once and goes out at `outSpeed` m/s; a
   * let-go orbit returns in `orbitBack` s and a scene hands back over `sceneBlend` s. A scene filmed as written (no third
   * track, R29) whose first camera is within `sceneNear` m of your eye is eased into from the chase over `sceneBlend` s
   * too; one farther off (a cut-away) is cut to. Either ease, in or out, also needs the two cameras to look within
   * `sceneTurn`° of each other: an ease is a push in or a pull out, never a turn (R33). The body turns at `turnRate` rad/s.
   * The lantern hangs at the right hand by the body's facing. A talk is a two-shot from the side (R16): the camera
   * `talk.dist` m from the midpoint between you, `talk.angle`° off the line through you both on the side behind you, at
   * the eye, looking at the midpoint `talk.lookUp` m up. `talk.angle` is the smallest multiple of 5° at which the sight
   * line to the partner's eyes clears your real head (the kit's, hair and all, proportions on) by 0.1 m, on either side,
   * both bodies, from the nearest talk (0.8 m) to the farthest (tests/render/proportions); 2.0 m and 1.2 m keep both
   * heads in the middle 80% of a 16:9 frame and its upper 60%. A frame drawn from the chase camera leaves out anyone
   * whose axis it stands within `hidePeople` m of, flat, and no higher than a little over their head (render/people
   * HIDE_OVER_HEAD): it would be inside them (R19). In a frame drawn third person, foliage (the trees' needle and leaf
   * cards) nearer the camera than the frame's subject plus `see.past` m fades out over the `see.band` m before that
   * (R32): the camera is never moved for it. Out in the maze a wall behind you that cuts the arm under `over.from` m sends
   * the camera up it, `over.lift` m at `over.full` or less, at `over.speed` m/s, and down again at `over.fall`; tilted by
   * as much as keeps your head `over.head`° under the middle of the frame, to `over.down`° at most, all of it from
   * `over.ease` m up. The view opens by up to `over.wide`° with it, at `over.open`° a second, and closes at `over.close`.
   * The owner's pick of five on 2026-12-28, after four of four blind players disliked 2.8 m and 60° ("a wall upside and
   * the top of my hair"). With your back flat to the wall you are just under the frame; the floor before you is in it.
   */
  CHASE: {
    back: 3.2, overHead: 0.9, headTop: 1.75, down: 13, pitchMin: -10, pitchMax: 65, clear: 0.3, minArm: 0.5,
    bodyArm: 0.7, outSpeed: 4, orbitBack: 0.35, sceneBlend: 0.6, sceneNear: 1.0, sceneTurn: 45, turnRate: 12,
    lantern: { right: 0.25, up: 1.0, ahead: 0.15 }, talk: { dist: 2.0, angle: 55, lookUp: 1.2 },
    hidePeople: 0.6, thin: 0.8, see: { past: 0.4, band: 1.0 }, over: { from: 1.1, full: 0.45, lift: 1.9, down: 42, head: 26, ease: 0.6, speed: 5, fall: 2, wide: 10, open: 40, close: 20 },
  },

  HUSK: {
    /** Metres a second a patrol wanders between its random target cells: the heavy stone walk. */
    patrol: 2.0,
    /**
     * Metres a second every other walk short of a chase goes: to a noise or a lure, to each hide spot a search sniffs,
     * and round the search's centre once they are done.
     */
    investigate: 2.5,
    chase: 5.5,
    fovDeg: 100,
    sightLantern: 30,
    sightDark: 8,
    proximity: 2.5,
    catchDist: 1.0,
    loseSight: 1.5,
    searchTime: 12,
    sniffTime: 4,
    flushStun: 1.0,
    /** On spotting the player, seconds the Husk stands to scream before it chases. */
    spotHold: 1.2,
    /** Seconds a Husk takes to rise out of its burrow (from NIGHTS.riseAt); it hunts only once it is out. */
    emerge: 2,
    /** Seconds between A* repaths while chasing. */
    repath: 0.5,
    /** Patrol picks random target cells within this many cells (Chebyshev) of where it stands. */
    patrolRadius: 8,
    /** A search checks hide spots, then wanders, within this many cells (Chebyshev) of its centre. */
    searchRadius: 2,
    /** Metres from a target point that count as arriving. */
    arrive: 0.5,
    /** Random targets tried per step before giving up until the next step. */
    targetTries: 4,
  },

  /** Seconds hidden on one held breath (`air`), then out of the spot to breathe (`breathe`) before slipping back in. */
  HIDE: { air: 12, breathe: 1.5 },

  LANTERN_RANGE: 15,
  /**
   * Metres the lantern's light keeps from the wall you face (game/lanternClear holdBack): nearer, its inverse-square
   * falloff turned that wall white on screen. With no wall that close ahead the light is where the lantern is.
   */
  LANTERN_NEAR: 2.5,
  /** Metres it keeps from the walls beside you, in third person from every wall: less than a corridor's half less the hand. */
  LANTERN_SIDE: 1.3,
  /** How far the player takes in cells for the journal map: by day and dawn, and at dusk or night without the lantern. */
  SIGHT_DAY: 20,
  SIGHT_DARK: 6,
  /** Metres to where the fog hides everything: by day, and at night. The camera's far plane follows it (FAR_PLANE). */
  FOG_DAY: 110,
  FOG_NIGHT: 25,
  /**
   * The camera's far plane, past which nothing is drawn, follows the fog's end: as far past it, in proportion, as
   * `dayMargin` m is past the day fog, but always at least `minMargin` m past it. 130 m by day; 35 m under the 25 m
   * night fog, so the night spends no draw calls on what the fog hides. As the fog closes in from the day's, the sky's
   * background blends to the fog colour over its first `blend` m, and only then does the far plane come in (skyView), so
   * nothing is ever cut against a background that differs from the fog (R17, the dusk seam).
   */
  FAR_PLANE: { dayMargin: 20, minMargin: 10, blend: 20 },
  PAGES: 6,
  GLYPHS: 12,

  AUDIO: {
    /** Seconds between footsteps. */
    stepWalk: 0.5,
    stepSprint: 0.33,
    /** Each Husk clicks every clickMin..clickMax seconds. */
    clickMin: 1,
    clickMax: 3,
    /** Heartbeat: `slow` bpm at `far` metres or more from the nearest Husk, `fast` at `near` or less. */
    heartbeat: { far: 20, near: 3, slow: 60, fast: 140 },
    /** Spatial grind voices at most, on the nearest moving pieces, re-picked every `grindRepick` seconds. */
    grindVoices: 6,
    grindRepick: 0.25,
    /** Pooled breath voices: the nearest Husks within `breathRange` metres rasp, re-picked every `breathRepick` seconds. */
    breathVoices: 3,
    breathRange: 15,
    breathRepick: 0.25,
  },

  /**
   * As they rise (NIGHTS.riseAt) the Husks scream from their burrows, the `maxVoices` nearest the player only: each
   * starts 0..stagger s late, at a pitch varied by ±pitchSpread, and lasts minLength..maxLength s, so together they
   * are a ragged chorus.
   */
  SCREAM: { stagger: 1.5, pitchSpread: 0.2, minLength: 1.2, maxLength: 2, maxVoices: 8 },

  /**
   * Map marks: the strokes the player pens on the journal map. Units are grid cells, the map's own toGrid space (0..GRID).
   * maxStrokes/maxPoints bound memory and the save; minStep thins the points a stroke keeps; eraseRadius is how close
   * the eraser must pass to a stroke to take it, in cells, where no map scale is given. erasePx: the same reach on the
   * zoomable journal map, in CSS px, so it is the same on screen at every zoom (about what 0.6 cells was on the
   * 31-cell map). clearWindowMs: the pen's Clear wipes the marks only on a second tap this soon (ms) after the first.
   */
  MARKS: { maxStrokes: 300, maxPoints: 2000, minStep: 0.12, eraseRadius: 0.6, erasePx: 11, clearWindowMs: 3000 },

  /** Save slots. overwriteWindowMs: New Game on a filled slot starts only on a second tap this soon (ms) after the first. */
  SAVES: { overwriteWindowMs: 3000 },

  /**
   * Touch mode's controls. stickRadius: px from where the thumb landed to the stick's ring, which is full tilt; a push
   * inside deadZone of it (a share of the radius) is still. A thumb out past the ring, at sprintPast of the radius or
   * more and leaning forward, sprints once it has stayed out there sprintHold seconds without a break: a push to the
   * ring itself only walks (the owner, 2026-12-01: full tilt sprinting on its own was not wanted).
   * lookScale: view turn per px of drag, as a multiple of the mouse's. stickZone: the share of the screen's width, from
   * the left, where a finger takes the stick; the rest looks.
   */
  TOUCH: { stickRadius: 56, sprintPast: 1.4, sprintHold: 1.5, deadZone: 0.12, lookScale: 1.6, stickZone: 0.45 },

  /**
   * Graphics tiers and the adaptive render scale. A tier sets the smoothing (MSAA, applied at once), the
   * sharpness cap (the most device pixels per CSS pixel it draws) and the sun's shadow map size (0: no shadows). The
   * render scale multiplies the cap between minScale and 1, by `step`: after each `window` s of play, an average below
   * lowFps lowers it, and two windows in a row above highFps raise it. A step down whose next window is not at least
   * minGain (a share) faster is undone, and the scale then holds (a frame-rate cap, not the GPU). No frame counts for
   * more than maxFrame s, so one hitch (a GC pause, a shader compile) is one slow frame: it cannot make a window slow
   * at 60 fps, but at about 45-51 fps it can (a 0.25 s frame in a 2 s window reads as about 7/8 of the true frame
   * rate f, plus 0.5 fps), so KeepSmooth also leaves out frames over a second, the window after an effect step, and
   * once a check window that held a hitch; a step's gain
   * still shows on a device as slow as 1 / maxFrame (4) fps. Auto takes a touch screen whose short side is tabletShortSide
   * CSS px or more for a tablet (medium), and a smaller one for a phone (low).
   */
  QUALITY: {
    tiers: {
      high: { msaa: true, cap: 2, shadow: 2048 },
      medium: { msaa: false, cap: 1.5, shadow: 1024 },
      low: { msaa: false, cap: 1.25, shadow: 0 },
    },
    minScale: 0.7,
    step: 0.1,
    window: 2,
    lowFps: 45,
    highFps: 55,
    tabletShortSide: 700,
    minGain: 0.1,
    maxFrame: 0.25,
  },

  /**
   * The people. height: metres a person stands once drawn, head shrunk (render/characters PROPORTIONS); the bind pose
   * is PROPORTIONS.grow times this. radius: metres a person keeps from anything solid, where they stand and along every
   * walk (people/walkGraph segmentClear). How they cover ground (people/gait), in m/s: each walks at a pace of their own
   * within `pace`, the same every day; late for their next stop they go as much faster as it takes, up to `hurry` (a
   * trot); a runner runs out through their gate and back in at `run`, and can make `sprint` when late. Every walk speeds
   * up from a stand and slows to one at `ease` m/s². jitter: seconds
   * either way a routine stop's start is moved by, day by day (people/routine stopsFor). yieldMax: seconds at most a
   * walking person waits for the player on their path before walking through (ruling C2); every walk leaves twice that
   * before the next stop, so a walk is held that long at most in all (people/sim). yieldDist: metres from the player
   * inside which the route just ahead of a walker counts as blocked. talkReach: metres from someone within which E or
   * Use talks to them (game/interact talkAnchors), in the view cone as every use target is.
   * draw (render/people): nobody is drawn past `far` m or out of view; within `animate[tier]` m a figure's animation
   * steps every frame, and further out every `slowEvery`th frame on the time summed since; figures cast shadows only on
   * High and only within `shadow` m.
   */
  PEOPLE: {
    height: 1.75, radius: 0.35, pace: [1.1, 1.35], hurry: 2.2, run: 3.0, sprint: 3.4, ease: 2.5,
    jitter: 15, yieldMax: 3, yieldDist: 0.9, talkReach: 2.0,
    draw: { far: 60, animate: { high: 35, medium: 30, low: 20 }, slowEvery: 4, shadow: 25 },
  },

  /**
   * Trust (spec §6.5): each person's in the newcomer, 0..max, from their trustStart (people/cast). It reads as four
   * levels, each from one of `levels` up (people/state trustLevel). The rest is what each event moves it by
   * (people/state applyTrust): meeting them (`intro`, once ever); a talk, a duty worked beside them and a meal brought
   * to them, once a day each; a step of their story; and being caught creeping up on them (`spied`, once a day).
   * Phase 4's four: bringing Ivo home (`rescue`), leaving him out (`abandon`), breaking one of the rules (`rule`), and
   * confronting a whisperer (`confront`).
   */
  TRUST: {
    max: 100, levels: [25, 50, 75], intro: 5, talk: 1, duty: 8, meal: 6, storyStep: 10, spied: -10,
    rescue: 15, abandon: -10, rule: -4, confront: -5,
    smash: -8, // something of their place broken (people/breakables), seen or not, every time
  },

  /**
   * Conversations (spec §6.4; people/talk TalkSession). openGrace: real seconds after a talk opens in which a reply
   * pick is ignored, so the E or Use press that opened it never also chooses one (Review Focus 3). Real seconds, since
   * the talk pause holds the game clock.
   */
  TALK: { openGrace: 0.25 },

  /**
   * Duties and their mini-tasks (spec §6.5; people/tasks). `beat` s between the beats of a rhythm, a press within
   * `beatWindow` s of one counting; `hold` s held for one count of a hold, and `holdRest` s more before the next count
   * begins while it stays held (one long press works a hold step through); `reach` m from a station the task counts
   * there; `leave` m from its station the task waits for you, `wait` s, and is then dropped; `walkFor` m/s the walk minSeconds times a task by; `near` m
   * within which a person works beside you (their duty trust); `sharpTools` the counts' scale once Ewan has sharpened
   * your tools (his special, ruling C11).
   */
  DUTIES: { beat: 0.8, beatWindow: 0.25, hold: 0.8, holdRest: 0.2, reach: 2.2, leave: 12, wait: 25, walkFor: 4, near: 15, sharpTools: 0.75 },

  /** Crops (people/crops): a sown bed ripens after `growDays` dawns on which it was watered. */
  CROPS: { growDays: 3 },

  /**
   * The whisperers' meetings (ruling C4; people/cover seenBy): standing at their meeting, they see the player within
   * `notice` m unless cover is between, and break up. Low cover right by a watcher hides nothing: the last
   * `watcherClear` m of the line to them is theirs to see over.
   */
  WHISPER: { notice: 10, watcherClear: 1.5 },

  /**
   * Crouch (ruling C3; C or the Crouch button toggles it, Shift stands you up and sprints): a slower `walk` in m/s,
   * the eye lowered to `eye` m, easing there and back over `ease` s. A Husk's close sense (HUSK.proximity) shrinks to
   * `huskProximity` m, and steps play at `stepVolume`, `stepInterval` times as far apart as walking ones.
   */
  CROUCH: { walk: 1.8, eye: 1.0, ease: 0.2, huskProximity: 1.2, stepVolume: 0.35, stepInterval: 1.4 },

  /**
   * The jump (Space, or the touch Jump button). `air` is the wall-top flight. A ground hop uses game/locomotion. On the wall tops a jump is
   * long: it carries `walkCells` cells from a walk and `sprintCells` from a sprint (the owner, 2026-12-05: "jump 2 block.
   * if speed up and jump will be 3x"). On the ground (`groundHop`) it is a hop at the speed you had, so it never outruns
   * a Husk. It lands on the nearest top within `landReach` m of where you come down, from `landBelow` m under to
   * `landAbove` m over the height you jumped from; with none there you fall (beats/climb).
   */
  JUMP: { air: 1.0, walkCells: 2, sprintCells: 3, groundHop: true, landReach: 1, landBelow: 2.5, landAbove: 0.3 },

  /**
   * The cage (spec §6.6): it comes up every `every` days with `supplies` for the stores (ruling C9; people/cage
   * cageArrive), and on an arrival's day with them instead. It starts up at `riseAt` s of the day phase, its hatch opens
   * over `hatch` s and the lift takes `liftSeconds` s, so an arrival stands on the rim from riseAt + hatch +
   * liftSeconds (people/cage arriveAt).
   */
  CAGE: { every: 7, riseAt: 60, hatch: 2, liftSeconds: 8, supplies: { seeds: 6, cloth: 2, herbs: 1 } },

  /**
   * Meals (ruling C10; people/state canEat): one eaten at the cookhouse at breakfast or supper makes the next day's
   * sprint last `sprintBonus` times PLAYER.sprintSeconds, once a day.
   */
  MEALS: { sprintBonus: 1.5 },

  /**
   * The passages (Phase 3): each night's shift also raises `min` to `max` locks, passages shut until the next nightfall. Each lock
   * must force a detour of at least `minDetour` cells in the state that follows. Each lock count, from the number wanted
   * down to 1, gets `tries` draws; when none of them fits, fewer locks are planned.
   */
  LOCKS: { min: 2, max: 3, minDetour: 24, tries: 12 },

  /**
   * The runner test (spec §7, beat 5), offered from day `day`: a course east along a line `fromWall` m inside the south wall,
   * `limit` s to run it, starting `startIn` m in from the wall's west end. The player passes pairs of posts `halfWidth` m
   * either side of the line at each x of `flags` (the middle pair east of the south gate's mouth, ruling P3-X14), straying
   * no more than `stray` m, and finishes with a sprint slam into the east wall: a sprinting step that moves under
   * `slamShare` of what was intended, right after a sprinting step that moved at least `slamShare` of it. The test is armed
   * `armFor` s from the start post, which answers within `reach` m.
   */
  RUNNER_TEST: {
    day: 2, limit: 27, fromWall: 3.7, startIn: 6.7, flags: [-30, 10, 30], halfWidth: 3.5, stray: 5, armFor: 20, reach: 2.2,
    slamShare: 0.4,
  },

  /**
   * The runners' days: each NPC runner is out between `leave` and `back` s of the cycle, jogging at least `speed`
   * m/s (the slowest jog, not an average; spare time becomes stops) and never above `maxSpeed`. The chart takes the
   * latest day, within `lookBack` days, on which a runner ran a zone and came home.
   */
  RUNNERS: { leave: 60, back: 440, speed: 3.2, maxSpeed: 4.5, lookBack: 30 },

  /**
   * The Chart House map: `forecast` is how many nights past the coming one a forecast covers, Pell's (`pell`) or the
   * rescue's (`rescue`). Both cover the same nights (spec §8: "tomorrow and the two nights after"); Pell's comes later,
   * from the morning after the rescue ended without Ivo home, and without the rescue's jump in trust. The board answers
   * within `boardReach` m. The corner mini map spans `mini.span` cells and is `mini.size` px square (`mini.touchSize`
   * in touch mode).
   */
  MAP: { forecast: { pell: 3, rescue: 3 }, boardReach: 2.2, mini: { span: 24, size: 132, touchSize: 104 } },

  // Phase 4, the story: each block's starting values. The task that reads a block says there what its fields mean, and
  // tuning (the last task) moves them within what the tests pin. Times are seconds, distances metres, unless a name says cells.

  /**
   * The story's small counts. Missions open by progress (story/missions), not by day. `placePartners` people worked
   * beside settle you in; a greeting holds `greetDays` days after you are named; a pass at `fastTest` s or under is a
   * fast one (Quick feet); Early out reaches the exit door by day `earlyOut`; Mend fences goes up while the average
   * trust of the living people you have met, at least `mendMet` of them, is under `mendBelow`.
   */
  STORY: { placePartners: 3, greetDays: 3, fastTest: 23, earlyOut: 30, mendBelow: 10, mendMet: 3 },

  /** Scenes: the skip hold, the letterbox bars, subtitle reading time, the longest a scene may run, and when staged people are released. */
  SCENES: {
    skipHold: 0.5, letterbox: 0.12, barsIn: 0.4, readRate: 15, readMin: 1.5, trailerMax: 10, gateMax: 8,
    sceneMax: 90, endEye: 0.05, releaseUnseen: 0.5, releaseMax: 20,
  },

  /** The newcomer's name: its length in letters, at least `min` and at most `max` (story/names). */
  NAME: { min: 1, max: 16 },

  /** Escorts: how far behind the player a follower or the final column keeps, how long a guide waits, the player's trail, and the tour's reach. */
  ESCORT: { spacing: 1.2, columnSpacing: 1.4, guideWait: 8, trailStep: 0.25, trail: 400, tourReach: 4, tourLeave: 25 },

  /** The gate blocks: the trigger line inside the opening, and the placing time. */
  GATES: { trigger: 2, placeIn: 4 },

  /** The first run: how long Mara's offer waits, how close it is set off, and `margin` s to spare before the gates close. */
  FIRST_RUN: { waitUntil: 300, reach: 6, margin: 30 },

  /** The rescue: when it can start, the spare time to get back, how far the call and the cache are, the pace carried, and the Husks' guard and draw. */
  RESCUE: {
    minT: 420, leaveSpare: 20, ivoSteps: [6, 14], cacheSteps: [3, 8], reach: 3, cryEvery: 6, pace: 0.5,
    guard: 12, breach: 1.5, drawEvery: 30, noiseNear: 16, drawCells: 20, catch: 1.0,
  },

  /** Overhearing: how near and how long to hear a fragment, how many there are, and how many make the sense. */
  OVERHEAR: { range: 8, seconds: 10, fragments: 6, needed: 4 },

  /** The fire trap: its cost in resin and logs, the lure and how far it is heard, the blaze, and the brand's swings. */
  FIRE: {
    resin: 3, logs: 4, lureEvery: 10, hear: 30, burnRadius: 1.5, brandSwings: 6, swingReach: 3,
    repelReach: 3.5, repelSeconds: 4, swingCooldown: 2, useReach: 2,
  },

  /** The final run: the trust a person needs to join, when the column forms, what a catch and a wrong lock cost, and the brands. */
  FINAL: { trustLevel: 2, holdAt: 148, catch: 1.0, wrongLock: 3, gateIn: 4, brands: 3 },

  /** Player settings as a fresh install has them, and the range the sensitivity slider covers. */
  SETTINGS: {
    /** Mouse look speed, as a multiple of the base turn rate. */
    sensitivity: 1,
    sensitivityRange: [0.25, 3],
    invertY: false,
    /** Master volume, 0..1. */
    volume: 1,
    /** Graphics: 'auto' picks the tier by device; 'high' and 'low' force one. */
    quality: 'auto',
    /** The guide's footprint trail to the Today card's place (Settings › Game): the card shows either way. */
    guideTrail: true,
    /** The music (Settings › Sound): on or off, and its own volume, 0..1, under the master. */
    musicOn: true,
    music: 0.5,
    /** The dev's spoken lines' own volume (Settings › Sound), 0..1 under the master: 0 is typed only. */
    devVoice: 1,
    /** The view (Settings › Game): third person by default; 'first' is the first-person camera. */
    view: 'third' as 'first' | 'third',
    /** Camera effects stay on unless the player or their system prefers reduced motion. */
    reducedMotion: false,
    /** The dev's captions whole at once, untyped (Settings › Game, beta §17.1). */
    instantText: false,
    /** The language (Settings › Game) when nothing is stored and the browser names none we have: a first start picks by the browser's languages. */
    language: 'en' as 'en' | 'zh-Hant' | 'zh-Hans' | 'ja' | 'ko' | 'es' | 'pt-BR' | 'fr' | 'de' | 'ru' | 'th' | 'tr' | 'pl',
  },
} as const;
