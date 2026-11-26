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
  /** Share of the shifting sectors' shift walls that must change for a wave candidate to count. */
  WAVE_MIN_CHANGE: 0.3,
  /** Inclusive ring-distance bands (from the Yard centre) for each zone's landmarks: slot i of every zone stands in band i. */
  LANDMARK_RINGS: [[22, 34], [38, 52], [56, 70]],

  // Clock (seconds)
  DAY: 240,
  DUSK: 60,
  NIGHT: 150,
  DAWN: 15,
  GATE_CLOSE: 15,
  /** The nights whose gates close at dusk, 1..DAYS. Overtime follows: from day DAYS + 1 the gates stay open, sleep is refused, a catch ends the run, every vault opens and every night has the last HUSKS_PER_NIGHT entry's Husks. The clock never ends the run. */
  DAYS: 7,
  WAVE_TIMES: [5, 75, 135],
  SHIFT_DURATION: 9,
  VAULT_DOOR_TIME: 3,
  SHIFT_SECTORS: [2, 2, 2, 3, 3, 3, 3],
  VAULT_NIGHTS: [[2, 4, 6], [3, 5, 6]],
  VAULT_WARN: 15,
  /** Vaults sit in dead ends at least this ring distance from the Yard centre. */
  VAULT_MIN_RING: 55,

  /**
   * The sealed zone: a `size` × `size`-cell block in one corner of the grid, behind the core door. It holds the exit.
   * Once opened, the door sinks into the floor over `doorTime` real seconds and stays open.
   */
  SEALED: { size: 20, doorTime: 3 },

  HUSKS_PER_NIGHT: [2, 3, 3, 4, 5, 5, 6],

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

  HUSK: {
    patrol: 2.5,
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
    /** Seconds a Husk takes to rise out of its burrow at nightfall; it hunts only once it is out. */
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
  /** How far the player takes in cells for the journal map: by day and dawn, and at dusk or night without the lantern. */
  SIGHT_DAY: 20,
  SIGHT_DARK: 6,
  FOG_DAY: 60,
  FOG_NIGHT: 25,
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
   * At nightfall every Husk screams once from its burrow: each starts 0..stagger s late, at a pitch varied by
   * ±pitchSpread, and lasts minLength..maxLength s, so together they are a ragged chorus.
   */
  SCREAM: { stagger: 1.5, pitchSpread: 0.2, minLength: 1.2, maxLength: 2 },

  /**
   * Map marks: the strokes the player pens on the journal map. Units are grid cells, the map's own toGrid space (0..GRID).
   * maxStrokes/maxPoints bound memory and the save; minStep thins the points a stroke keeps; eraseRadius is how close
   * the eraser must pass to a stroke to take it. clearWindowMs: the pen's Clear wipes the marks only on a second tap
   * this soon (ms) after the first.
   */
  MARKS: { maxStrokes: 300, maxPoints: 2000, minStep: 0.12, eraseRadius: 0.6, clearWindowMs: 3000 },

  /**
   * Touch mode's controls. stickRadius: px from where the thumb landed to the stick's ring, which is full tilt; a push
   * inside deadZone of it (a share of the radius) is still, and one at sprintAt or more that leans forward sprints.
   * lookScale: view turn per px of drag, as a multiple of the mouse's. stickZone: the share of the screen's width, from
   * the left, where a finger takes the stick; the rest looks.
   */
  TOUCH: { stickRadius: 56, sprintAt: 0.95, deadZone: 0.12, lookScale: 1.6, stickZone: 0.45 },

  /**
   * Graphics tiers and the adaptive render scale. A tier sets the smoothing (MSAA, fixed when the game loads), the
   * sharpness cap (the most device pixels per CSS pixel it draws) and the sun's shadow map size (0: no shadows). The
   * render scale multiplies the cap between minScale and 1, by `step`: after each `window` s of play, an average below
   * lowFps lowers it, and two windows in a row above highFps raise it. A step down whose next window is not at least
   * minGain (a share) faster is undone, and the scale then holds (a frame-rate cap, not the GPU). No frame counts for
   * more than maxFrame s, so one hitch (a GC pause, a shader compile) can't make a window slow; a step's gain still
   * shows on a device as slow as 1 / maxFrame (4) fps. Auto takes a touch screen whose short side is tabletShortSide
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
  },
} as const;
