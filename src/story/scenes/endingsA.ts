import { devSpan, type EndingFx } from '../endingFx';
import type { BookId, SceneId } from '../ids';
import type { At, AtRef, CamKey, Scene, SceneCue, YouKey } from '../scene';
import { S5 } from '../script/s5';

// The Up, Down and Out endings' scenes (beta stage 11; spec §12.1–§12.3, §17.10; script S5, S5.2). Each replaces its
// placeholder card scene (scenes/endingCards) under the same id, `end.<id>`; No Walls has a second, its flat morning
// (`nowall.morning`), and White a second take (`end.white.go`, after "Let me go"). The dev's lines are the dev's typed
// captions (`dev` cues, said by Game.voice; ids `end.<id>.<n>`, S5's line n), never subtitles; the special screens and
// effects are `fx` cues (story/endingFx). Every ending scene closes on its card (S5, as it is) and a fade to black, under
// which the ending goes on. Each is filmed from the anchors story/endingSites lays under its cue's site: `site` (you,
// raised on a top), `campfire`, `board`, `room`, `bed` (NPC_10's), `exit` and `beyond` (the `// TODO` door), and the crowd.
// Filmed as written in both views (no body, R29), but Write Yourself and Swap, whose third tracks show your body walking.
// They import from `../scene` only, never from `./index`.

/** The card's time and the fade after it, as the placeholders had them. */
const CARD_FOR = 3;
const FADE = 1;
/** The standing eye's height, and a seated one's. */
const EYE = 1.6;
const SAT = 1.05;

const at = (ref: AtRef, over: Omit<At, 'ref'> = {}): At => ({ ref, ...over });
const you = (over: Omit<At, 'ref'> = {}): At => at('site', over);
const cam = (t: number, eye: At, look: At, o: { fov?: number; cut?: boolean } = {}): CamKey => ({ t, eye, look, ...o });
const fx = (t: number, which: EndingFx, state: string, over?: number): SceneCue => (over === undefined ? { t, kind: 'fx', fx: which, state } : { t, kind: 'fx', fx: which, state, over });

/** Ending `id`'s line `n` (S5), as the dev types it at `t`. */
const dev = (t: number, id: BookId, n: number): SceneCue => {
  const line = S5[id].lines[n];
  if (!line) throw new Error(`S5 ${id} has no line ${n}`);
  return { t, kind: 'dev', id: `end.${id}.${n}`, text: line.text };
};
/** The seconds the dev's caption takes over ending `id`'s line `n`, typed and read. */
const span = (id: BookId, n: number): number => devSpan(S5[id].lines[n]!.text);

/** The card at `t` and the fade after it: the scene's last cues, and its length. */
function close(id: BookId, t: number): { cues: SceneCue[]; length: number } {
  return {
    cues: [{ t, kind: 'card', text: S5[id].card, for: CARD_FOR }, { t: t + CARD_FOR, kind: 'fade', to: 1, over: FADE }],
    length: t + CARD_FOR + FADE,
  };
}

/** An ending's scene: letterboxed, no cast, its camera, its cues, closed by its card at `cardAt`. */
function ending(id: BookId, cardAt: number, camera: CamKey[], cues: SceneCue[], o: Partial<Scene> = {}): Scene {
  const c = close(id, cardAt);
  return { id: `end.${id}`, length: c.length, letterbox: true, cast: [], marks: [], lines: [], camera, cues: [...cues, ...c.cues], ...o };
}

// ---- Up (§12.1)

/**
 * No Walls' flat morning (not an ending scene: it hands back to the flat day): from your eye up over the flat maze,
 * the ten outside the north gate seeing how big the world is, the dev's two lines, and back down to your eye.
 */
function nowallMorning(): Scene {
  const l0 = 1.2, l1 = l0 + span('nowall', 0);
  const down = l1 + span('nowall', 1), length = down + 3;
  const out = (over: Omit<At, 'ref'> = {}): At => at({ place: 'outN', slot: 0 }, over);
  return {
    id: 'nowall.morning', length, letterbox: true, cast: [], marks: [], lines: [],
    crowd: { at: out({ fwd: 1.5 }), rows: 2, gap: 1.3, motion: 'idle' },
    camera: [
      cam(0, you(), you({ fwd: 6 })),
      cam(4, you({ fwd: -6, up: 22 }), you({ fwd: 60, up: 0 }), { fov: 64 }),
      cam(l1, out({ fwd: 7, up: EYE }), out({ fwd: 1.5, up: 1.5 }), { cut: true, fov: 60 }),
      cam(l1 + 2.5, out({ fwd: -2, up: 2.6 }), out({ fwd: 40, up: 1 }), { fov: 66 }),
      cam(down, you({ fwd: -6, up: 22 }), you({ fwd: 60, up: 0 }), { cut: true, fov: 64 }),
      cam(length, you(), you({ fwd: 6 })),
    ],
    cues: [dev(l0, 'nowall', 0), dev(l1, 'nowall', 1)],
  };
}

/** No Walls: the flat day's dusk. "Restoring the backup.": the walls rise out of the floor all round you, then the card. */
function nowall(): Scene {
  const said = 1.2, rise = said + span('nowall', 2) - 0.6, risen = rise + 6;
  return ending('nowall', risen + 0.6, [
    cam(0, you(), you({ fwd: 6 })),
    cam(rise, you({ fwd: -4, up: 14 }), you({ fwd: 30, up: 2 }), { fov: 66 }),
    cam(risen + 0.6 + CARD_FOR + FADE, you({ fwd: -6, up: 18 }), you({ fwd: 30, up: 4 }), { fov: 66 }),
  ], [fx(0, 'walls', 'down'), dev(said, 'nowall', 2), fx(rise, 'walls', 'rise', risen - rise)]);
}

/**
 * Sunset: on the top you sit on (the site raised), facing west; the sun holds on the horizon (a scene stops the clock),
 * the photo mode's camera icon at the screen's edge, the dev's line, and a slow pull back over your shoulder.
 */
function sunset(): Scene {
  const icon = 2.2, said = 3, back = said + span('sunset', 0);
  const card = back + 1.5;
  return ending('sunset', card, [
    cam(0, you({ up: SAT }), you({ fwd: 40, up: 0.4 }), { fov: 62 }),
    cam(said, you({ up: SAT + 0.1 }), you({ fwd: 40, up: 0.6 }), { fov: 58 }),
    cam(card + CARD_FOR + FADE, you({ fwd: -4.5, right: 1.2, up: SAT + 1.8 }), you({ fwd: 40, up: 0.4 }), { fov: 60 }),
  ], [fx(icon, 'camera', 'on'), dev(said, 'sunset', 0)]);
}

/**
 * Not Responding: the frame freezes on the play frame before it (no letterbox: the picture as it was), one buffer of
 * sound repeats, then black and `Level_01 is not responding.`, the dev's line over it, the card.
 */
function crash(): Scene {
  const black = 2.6, said = black + 1.2, card = said + span('crash', 0);
  return ending('crash', card, [cam(0, you(), you({ fwd: 4 }))], [
    fx(0, 'freeze', 'on'), fx(0, 'stuck', 'on'), fx(black, 'stuck', 'off'), fx(black, 'crash', 'on'), dev(said, 'crash', 0),
  ], { letterbox: false });
}

// ---- Down (§12.2)

/**
 * Write Yourself: the `// TODO` door, seen only by the named, open on grass and the sun (the `beyond` slope); you walk
 * out (a third track: your body, in third person), the dev's lines, you look back through the door, and a cut to the
 * ten at breakfast round the fire, who cannot see it.
 */
function write(): Scene {
  const l0 = 1.5, walk = 4, out = l0 + span('write', 0), l1 = out + 0.4, back = l1 + span('write', 1);
  const breakfast = back + 3, card = breakfast + 3.5;
  const door = (over: Omit<At, 'ref'> = {}): At => at('exit', over), grass = (over: Omit<At, 'ref'> = {}): At => at('beyond', over);
  const fire = (over: Omit<At, 'ref'> = {}): At => at('campfire', over);
  const breakfastShot = (t: number): CamKey => cam(t, fire({ fwd: -7, up: 2.2 }), fire({ fwd: 2.2, up: 0.8 }), { cut: true, fov: 58 });
  const end = card + CARD_FOR + FADE;
  // The wall opposite the exit can be just 3.7 m away. Hold the chase camera inside that last cell until you move.
  const steps: YouKey[] = [
    { t: 0, at: door({ fwd: -1.8 }) }, { t: walk, at: door({ fwd: -1.8 }) }, { t: out, at: grass({ fwd: -1 }) },
    { t: back, at: grass({ fwd: -1, turn: Math.PI }) }, { t: end, at: grass({ fwd: -1, turn: Math.PI }) },
  ];
  return ending('write', card, [
    cam(0, door({ fwd: -3.4, up: EYE }), grass({ up: 1.2 }), { fov: 64 }),
    cam(walk, door({ fwd: -2.5, up: EYE }), grass({ up: 1.4 })),
    cam(out, grass({ fwd: -1, up: EYE }), grass({ fwd: 30, up: 3 })),
    cam(back, grass({ fwd: -1, up: EYE }), door({ up: 3.55 }), { cut: true, fov: 79 }),
    breakfastShot(breakfast),
    cam(end, fire({ fwd: -6, up: 2 }), fire({ fwd: 2.2, up: 0.8 }), { fov: 56 }),
  ], [
    { t: 0, kind: 'prop', id: 'beyond', state: 'on' }, dev(l0, 'write', 0), dev(l1, 'write', 1),
  ], {
    crowd: { at: fire({ fwd: 2.4, turn: Math.PI }), rows: 2, gap: 1.2, motion: 'sit' },
    third: {
      you: steps,
      camera: [
        cam(0, door({ fwd: -3.45, right: 0.72, up: 2.05 }), door({ fwd: 2, up: 1.3 }), { fov: 62 }),
        cam(walk, door({ fwd: -3.3, right: 0.65, up: 1.9 }), door({ fwd: 3, up: 1.45 }), { fov: 62 }),
        cam(out, grass({ fwd: -5, up: 2.4 }), grass({ fwd: 6, up: 1.4 })),
        cam(back, grass({ fwd: 4.2, right: 2.5, up: 1.9 }), door({ up: 3.1 }), { cut: true, fov: 65 }),
        breakfastShot(breakfast),
        cam(end, fire({ fwd: -6, up: 2 }), fire({ fwd: 2.2, up: 0.8 }), { fov: 56 }),
      ],
    },
  });
}

/**
 * Swap: first person at the console's monitor; the monitor's bezel comes up round the picture and you see what it
 * shows, the base from above, where the protagonist with your face walks about by itself (a third track: your body, in
 * third person); the original dev's two lines from inside; the card.
 */
function swap(): Scene {
  const bezel = 2, l0 = bezel + 1.2, l1 = l0 + span('swap', 0), card = l1 + span('swap', 1) + 0.6;
  const fire = (over: Omit<At, 'ref'> = {}): At => at('campfire', over);
  const above = (t: number, fwd: number): CamKey => cam(t, fire({ fwd: -16, up: 18 }), fire({ fwd, up: 0 }), { cut: t === bezel, fov: 48 });
  const end = card + CARD_FOR + FADE;
  const camera = [cam(0, you(), you({ fwd: 0.9, up: 1.1 }), { fov: 60 }), above(bezel, 2), above(end, 6)];
  return ending('swap', card, camera, [fx(bezel, 'monitor', 'on'), dev(l0, 'swap', 0), dev(l1, 'swap', 1)], {
    third: {
      // At the console (your end spot), then out on the monitor: walking about the fire by itself.
      you: [{ t: 0, at: you({ up: 0 }) }, { t: bezel, at: fire({ fwd: -4, right: -3 }), cut: true }, { t: bezel + 6, at: fire({ fwd: 2, right: -4 }) }, { t: end, at: fire({ fwd: 5, right: 1 }) }],
      camera,
    },
  });
}

/**
 * Stand-In: the duty board's slip (`REMOVED  Protagonist.` / `ADDED    Protagonist (v0.2 restored).`); your bed in the
 * room, where someone wakes (a view rising from the pillow); `_cut/`, NPC_10's bed: you, grey, asleep, `NPC_10` on its
 * plate; the dev's line; the card. The cut down draws the cave and the bed itself (beta 15c): reached above (caught by
 * your own Husk, NPC_10's touch) neither is the burrow beat's to draw. Filmed from over the bed's foot, in its cell:
 * behind the pillow is the cave's wall.
 */
function double(): Scene {
  const slip = 0.8, room = 5.4, cut = 10, said = cut + 1, card = said + span('double', 0);
  const board = (over: Omit<At, 'ref'> = {}): At => at('board', over), bed = (over: Omit<At, 'ref'> = {}): At => at('room', over);
  const below = (over: Omit<At, 'ref'> = {}): At => at('bed', over);
  return ending('double', card, [
    cam(0, board({ fwd: -1.4, up: EYE }), board({ fwd: 0.6, up: 1.5 }), { fov: 56 }),
    cam(room, bed({ up: 0.3 }), bed({ fwd: 3, up: 0.9 }), { cut: true, fov: 66 }),
    cam(cut - 0.4, bed({ fwd: 0.2, up: 1.0 }), bed({ fwd: 3, up: 1.6 }), { fov: 66 }),
    cam(cut, below({ fwd: 2, right: 0.5, up: 2.4 }), below({ up: 0.3 }), { cut: true, fov: 52 }),
    cam(card + CARD_FOR + FADE, below({ fwd: 1.6, right: 0.4, up: 1.9 }), below({ up: 0.3 }), { fov: 48 }),
  ], [
    fx(slip, 'slip', 'double'), fx(room, 'slip', 'off'), { t: room, kind: 'lights', level: 0.3, over: 0 }, { t: room + 0.2, kind: 'lights', level: 1, over: 2.5 },
    { t: cut, kind: 'prop', id: 'burrow', state: 'on' }, { t: cut, kind: 'prop', id: 'bed', state: 'made', at: below() },
    { t: cut, kind: 'prop', id: 'sleeper', state: 'asleep', at: below() }, dev(said, 'double', 0),
  ]);
}

/**
 * Recycle Bin: the lift's light goes out; a long bar on the tunnel's ceiling, `Emptying _cut/ ({n} items)`; the beds go
 * grey and square one by one, the furthest first, and are gone, the Husks never waking; the bar reaches you; the dev's
 * line; the card.
 */
function bin(): Scene {
  const dark = 0.6, bar = 2, run = 12, reached = bar + run, said = reached + 0.4, card = said + span('bin', 0);
  return ending('bin', card, [
    cam(0, you(), you({ fwd: 6 })),
    cam(bar, you(), you({ fwd: 5, up: 3.2 }), { fov: 72 }),
    cam(bar + 4, you(), you({ fwd: 3, right: 5, up: 0.8 })),
    cam(bar + 9, you(), you({ fwd: -3, right: 5, up: 0.6 })),
    cam(reached, you(), you({ fwd: 0.4, up: 0 }), { fov: 66 }),
  ], [
    { t: dark, kind: 'lights', level: 0.35, over: 0.8 }, fx(bar, 'bar', 'on', run), fx(bar, 'beds', 'on', run), dev(said, 'bin', 0),
  ]);
}

// ---- Out (§12.3)

/**
 * Off the Map: from the grey, the hole fixed (the wall shut where you came out); pulled back, the walled maze in the grey
 * like a glass ball; the board's log, `Bot disconnected. Test ran a lot faster.`; you look down: no shadow, no hands.
 * No line: the dev is asleep.
 */
function out(): Scene {
  const back = 3.5, log = 9, down = 14, card = 18;
  return ending('out', card, [
    cam(0, you(), you({ fwd: 12, up: 4 }), { fov: 66 }),
    cam(back, you({ fwd: -8, up: 6 }), you({ fwd: 30, up: 6 }), { cut: true, fov: 70 }),
    cam(log, you({ fwd: -40, up: 28 }), you({ fwd: 40, up: 4 }), { fov: 70 }),
    cam(down, you(), you({ fwd: 0.5, up: 0 }), { cut: true, fov: 70 }),
    cam(card + CARD_FOR + FADE, you({ up: EYE - 0.05 }), you({ fwd: 0.4, up: 0 }), { fov: 70 }),
  ], [fx(log - 1, 'slip', 'out'), fx(down, 'slip', 'off')]);
}

/**
 * Keep Them Company: the world frozen, its protagonist waiting on the bench; you sit beside them and slowly freeze too
 * (the light going down); pulled back up, many small worlds in the grey, and one with two people sitting in it. No line.
 */
function stay(): Scene {
  const pull = 5, card = 17;
  const seat = (over: Omit<At, 'ref'> = {}): At => you({ right: 0.8, ...over });
  return ending('stay', card, [
    cam(0, seat({ up: SAT }), you({ fwd: 8, up: 1 }), { fov: 62 }),
    cam(pull, seat({ fwd: -2.5, up: 1.8 }), you({ up: 0.7 }), { cut: true, fov: 58 }),
    cam(pull + 5, you({ fwd: -18, up: 14 }), you({ up: 0.5 }), { fov: 60 }),
    cam(card + CARD_FOR + FADE, you({ fwd: -70, up: 60 }), you({ up: 0 }), { fov: 62 }),
  ], [{ t: 0.8, kind: 'lights', level: 0.55, over: 4 }, { t: pull, kind: 'prop', id: 'sitter', state: 'sat', at: seat({ up: 0 }) }]);
}

/** The First Game: three steps and its exit; the tiny game's credits in an old font, with its tune. No line. */
function first(): Scene {
  const credits = 1.2, card = 13;
  return ending('first', card, [
    cam(0, you(), you({ fwd: 4, up: 1.2 }), { fov: 66 }),
    cam(card + CARD_FOR + FADE, you({ fwd: 0.6 }), you({ fwd: 4, up: 1.2 }), { fov: 62 }),
  ], [fx(credits, 'credits', 'on', 4), fx(credits, 'tune', 'on')]);
}

/**
 * White: the door opens on nothing loaded, pure white, the dev's line, and you look down: no shadow, no hands. The
 * door tool's take says line 0; "Let me go"'s (`end.white.go`) says line 1, the white flooding in slower.
 */
function white(take: 'tool' | 'go'): Scene {
  const n = take === 'tool' ? 0 : 1, flood = take === 'tool' ? 1.5 : 4, said = 1 + flood + 0.5, down = said + span('white', n) - 1.5;
  const card = down + 2.5;
  const s = ending('white', card, [
    cam(0, you(), you({ fwd: 4 })),
    cam(down, you(), you({ fwd: 0.5, up: 0 }), { fov: 70 }),
  ], [fx(1, 'white', 'on', flood), dev(said, 'white', n)]);
  return take === 'tool' ? s : { ...s, id: 'end.white.go' satisfies SceneId };
}

/** The scenes, each replacing its placeholder (scenes/index lists them after ENDING_CARD_SCENES). */
export const ENDINGS_A_SCENES: readonly Scene[] = [
  nowallMorning(), nowall(), sunset(), crash(), write(), swap(), double(), bin(), out(), stay(), first(), white('tool'), white('go'),
];
