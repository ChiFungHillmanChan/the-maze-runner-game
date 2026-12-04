import { CONFIG } from '../../config';
import type { NpcId } from '../../people/cast';
import { GATE_PAIRS, GATE_SCENES, type SceneId } from '../ids';
import { atFace, readFor, type ActorMark, type At, type CamKey, type Scene, type SceneCue, type SubLine } from '../scene';

// Act 1's scenes (Phase 4, beats 3 to 6): the first night, the four gate blocks, the runner test's intro and pass, the name's
// flash, the welcome and the first run. Every position is an `At` from the place Act 1's beats (beats/act1.ts) cue the scene at,
// so one scene fits every seed: the gate scenes and the first run at the gate's opening facing out (the `gate` anchor), the
// test's two at Phase 3's start post (`site`), the welcome with the Yard's people as its crowd, the rest at the player.
// Nothing here is a metre of the base. They import from `../scene` only, never from `./index`.
//
// The tone is the pages': plain, anxious, human. Nobody here makes a speech to a crowd, nobody is shoved, tested by a mob or
// called a name, and nothing is told that a later act owns (the whisperers, the pages, the rescue, the sealed zone).

const HALF_TURN = Math.PI;

const player = (over: Omit<At, 'ref'> = {}): At => ({ ref: 'player', ...over });
const gate = (fwd: number, right = 0): At => ({ ref: 'gate', fwd, right });
/** A spot from the beat's `site` point, along its facing: the test's post, or the course's finish for the welcome. */
const post = (fwd = 0, right = 0): At => ({ ref: 'site', fwd, right });

/** The lines as sequence: each starts `LINE_GAP` s after the last one ends, the first at `from`. */
const LINE_GAP = 0.25;
function say(from: number, spoken: readonly (readonly [SubLine['who'], string])[]): SubLine[] {
  let t = from;
  return spoken.map(([who, text]) => {
    const line: SubLine = { t, who, text };
    t += readFor(text) + LINE_GAP;
    return line;
  });
}
const endOf = (l: SubLine): number => l.t + (l.for ?? readFor(l.text));

/** Whoever of `who` speaks talks while they do, and stands easy between: a mark at each line's start and end. */
function talking(lines: readonly SubLine[], who: readonly NpcId[]): ActorMark[] {
  return lines.flatMap((l): ActorMark[] =>
    typeof l.who === 'string' && l.who !== 'you' && who.includes(l.who)
      ? [{ who: l.who, t: l.t, motion: 'talk' }, { who: l.who, t: endOf(l), motion: 'idle' }]
      : [],
  );
}

// --- The first night (beat 3) ------------------------------------------------------------------------------------------
// Cued at the Husks' rise on day 1 with no site: the player stands wherever they were, so the camera never leaves their eye,
// and the people stay where the night found them, frozen. Mara explains from where she is; Rook has the last word.

const NIGHT_LENGTH = 32;
const SCREAM_AT = 0.4;
const NIGHT_LINES = say(2.4, [
  ['you', 'What was that?'],
  ['mara', "Stay still. Don't talk. Wait until it stops."],
  ['mara', 'Those are the Husks. They live out in the maze.'],
  ['mara', 'They only come out at night, when the walls have finished moving.'],
  ['mara', "Anyone caught out there when they rise doesn't come back."],
  ['kit', 'I never get used to it.'],
  ['you', "So that's why the gates shut."],
  ['mara', 'Yes. So you never go out. Not for anything.'],
  ['rook', "The gates are shut and the walls hold. We're safe in here."],
]);
const MARA_FROM = NIGHT_LINES[1].t;
/** A cut, from the player's eye a hand's width to the side, to whoever speaks next, just before they do. */
const cutTo = (who: NpcId, line: SubLine): CamKey => ({ t: line.t - 0.2, eye: player({ right: 0.4 }), look: atFace({ ref: { npc: who } }), cut: true });

const firstNight: Scene = {
  id: 'firstNight',
  length: NIGHT_LENGTH,
  letterbox: true,
  cast: [{ who: 'mara', at: { ref: { npc: 'mara' } } }, { who: 'rook', at: { ref: { npc: 'rook' } } }, { who: 'kit', at: { ref: { npc: 'kit' } } }],
  // The camera stays on the player's eye (a hand's width to the side while someone talks): ahead as it screams, then cutting
  // to whoever speaks (Mara, Kit, Mara again for the player's question, and Rook for the last word), and back ahead once he
  // has said it, to hand back on the eye. It cuts rather than turns, since where each of them stands is anywhere in the base.
  camera: [
    { t: 0, eye: player(), look: player({ fwd: 6 }) },
    cutTo('mara', NIGHT_LINES[1]),
    cutTo('kit', NIGHT_LINES[5]),
    cutTo('mara', NIGHT_LINES[6]),
    cutTo('rook', NIGHT_LINES[8]),
    { t: endOf(NIGHT_LINES[8]) + 0.2, eye: player(), look: player({ fwd: 6 }), cut: true },
  ],
  // Everyone is still from the scream; Mara turns to the newcomer to speak.
  marks: [{ who: 'mara', t: MARA_FROM, face: player() }, ...talking(NIGHT_LINES, ['mara', 'kit', 'rook'])],
  lines: NIGHT_LINES,
  cues: [
    { t: SCREAM_AT, kind: 'sound', id: 'scream' },
    { t: SCREAM_AT, kind: 'lights', level: 0.6, over: 0.2 },
    { t: 3, kind: 'lights', level: 1, over: 2 },
  ],
};

// --- The gate blocks (beat 4) ------------------------------------------------------------------------------------------
// Cued when you cross a gate's trigger line (CONFIG.GATES.trigger m inside the opening) heading out, at the opening
// facing out (the `gate` anchor). The pair of `GATE_PAIRS` come in from either side to stand between you and the way out,
// say three short things, and the player is handed back `placeIn` m inside, facing in, where the beat would place them.

const GATE_LENGTH = CONFIG.SCENES.gateMax;
/** The pair start this far apart along the wall, a metre and a bit inside the opening, out of the view of a player facing the gate. */
const GATE_APART = 5;
const GATE_FROM_FWD = -1.4;
/** And stand just inside the opening, this far to either side of its middle. */
const GATE_STAND_FWD = -0.7;
const GATE_STAND_RIGHT = 1;
const GATE_STEP_AT = 0.2;
const GATE_STEP_SPEED = 3.6;
const GATE_FIRST_LINE = 1.4;
/** The hand-back: where the beat's `place` cue puts the player, facing in. */
const gateEnd: At = { ...gate(-CONFIG.GATES.placeIn), turn: HALF_TURN };

function gateScene(id: SceneId, pair: readonly [NpcId, NpcId], spoken: readonly (readonly [NpcId, string])[]): Scene {
  const lines = say(GATE_FIRST_LINE, spoken);
  const side = (who: NpcId): number => (who === pair[0] ? -GATE_STAND_RIGHT : GATE_STAND_RIGHT);
  const stand = (who: NpcId): At => gate(GATE_STAND_FWD, side(who));
  // The camera watches whoever speaks, then turns, with you, to the way back in.
  const keys: CamKey[] = [
    { t: 0, eye: player(), look: gate(5) },
    { t: 0.9, eye: player(), look: gate(GATE_STAND_FWD) },
    ...lines.map((l): CamKey => ({ t: l.t - 0.25, eye: player(), look: atFace(stand(l.who as NpcId)) })),
    { t: lines[lines.length - 1].t + 0.9, eye: gateEnd, look: gate(-CONFIG.GATES.placeIn, 6 * side(lines[lines.length - 1].who as NpcId)) },
    { t: GATE_LENGTH - 0.3, eye: gateEnd, look: gate(-12) },
  ];
  return {
    id,
    length: GATE_LENGTH,
    letterbox: true,
    cast: pair.map((who) => ({ who, at: gate(GATE_FROM_FWD, who === pair[0] ? -GATE_APART : GATE_APART) })),
    camera: keys,
    marks: [
      ...pair.map((who): ActorMark => ({ who, t: GATE_STEP_AT, to: stand(who), speed: GATE_STEP_SPEED, face: player() })),
      ...talking(lines, pair),
    ],
    lines,
    cues: [],
    endAt: gateEnd,
  };
}

const [pair1, pair2, pair3, pair4] = GATE_PAIRS;
const gate1 = gateScene(GATE_SCENES[0], pair1, [
  ['rook', 'Hold on. Not out there.'],
  ['bram', 'Rule three, friend. Never the maze.'],
  ['rook', "Come on. We'll walk you in."],
]);
const gate2 = gateScene(GATE_SCENES[1], pair2, [
  ['fen', "Oh no you don't."],
  ['kit', "We're not cross. We're scared for you."],
  ['fen', 'Go and eat something.'],
]);
// A block plays at any hour of the day or the dusk, from day 1 and before any night: no line names a meal, an hour or a night.
const gate3 = gateScene(GATE_SCENES[2], pair3, [
  ['tamsin', 'Not that way, love.'],
  ['ewan', "That wall's there for a reason."],
  ['tamsin', 'Stay in with us. Come away.'],
]);
const gate4 = gateScene(GATE_SCENES[3], pair4, [
  ['juno', "I'd rather not patch you up."],
  ['rook', 'You know the rule by now.'],
  ['juno', 'Walk back in with us.'],
]);

// --- The runner test (beat 5) --------------------------------------------------------------------------------------------
// Both scenes are filmed at Phase 3's start post (`site`), facing east along the course; Mara stands a few steps ahead of it.
// You may be anywhere when they are cued (at her talk across the base, or at the far wall after the finish), so each goes
// through the dark: the screen fades, the camera cuts to the post, and you are handed back there, facing the course.

/** Mara's spot, ahead of the post along the course and a step toward the wall's side of it. */
const MARA_AT = post(1.6, 1.4);
/** The camera's aim at her face: `MARA_AT` itself is her mark, and keeps the standing eye. */
const MARA_FACE = atFace(MARA_AT);
/**
 * Where the camera stands to see her: back from the post and a little to its other side, so the post stands beside her in
 * the frame, not in front of her. At (-1.4, -1.2) the camera, the post and her eyes stood in a line, 1 cm off the post's
 * axis, and the post's top hid her head. Here the sight line to her eye line passes 0.38 m from it, clear of the post's
 * cloth by 0.27 m and 0.3 m under its sign.
 */
const POST_VIEW = post(-1.4, -0.4);
const DARK_OVER = 0.5;
const FADE_UP = 0.9;

/** The dark that carries you to the post: black by `at + DARK_OVER`, the camera cuts at `cutAt`, and the picture comes back. */
const throughTheDark = (at: number, cutAt: number): SceneCue[] => [
  { t: at, kind: 'fade', to: 1, over: DARK_OVER },
  { t: cutAt, kind: 'fade', to: 0, over: FADE_UP },
];

const INTRO_LINES = say(1.6, [
  ['mara', 'This is the course. Three pairs of posts along the wall.'],
  ['mara', 'Run between each pair. Finish at a sprint, into the far wall.'],
  ['mara', `You get ${CONFIG.RUNNER_TEST.limit} seconds. Fail, and you try again. As often as you like.`],
  ['you', "And if I'm fast enough?"],
  ['mara', "Then you're a wayfinder. Slow doesn't last long out there."],
  ['mara', "Stand at the post when you're ready. I'll be watching the clock."],
]);

const testIntro: Scene = {
  id: 'testIntro',
  length: 26,
  letterbox: true,
  cast: [{ who: 'mara', at: MARA_AT }],
  camera: [
    { t: 0, eye: player(), look: player({ fwd: 5 }) },
    { t: 0.6, eye: POST_VIEW, look: MARA_FACE, cut: true },
    { t: 6, eye: POST_VIEW, look: MARA_FACE },
    { t: 8, eye: POST_VIEW, look: post(12, 2) },
    { t: 10.5, eye: POST_VIEW, look: post(12, 2) },
    { t: 12, eye: POST_VIEW, look: MARA_FACE },
    { t: 20, eye: POST_VIEW, look: MARA_FACE },
    { t: 23, eye: post(), look: post(8) },
    { t: 24.5, eye: post(), look: post(8) },
  ],
  marks: [{ who: 'mara', t: 0.6, face: post() }, ...talking(INTRO_LINES, ['mara'])],
  lines: INTRO_LINES,
  cues: throughTheDark(0, 0.6),
  endAt: post(),
};

const PASS_LINES = [
  ...say(0.4, [['you', "That's the wall. I'm done."]]),
  ...say(3.8, [
    ['mara', "That's a pass. I wasn't sure you'd manage it."],
    ['mara', 'From tomorrow you run with us. Find me at the gate in the morning.'],
    ['mara', "I'll take you out the first time. Keep up, and keep quiet."],
    ['you', "I'll be there."],
  ]),
];

const testPass: Scene = {
  id: 'testPass',
  length: 19,
  letterbox: true,
  cast: [{ who: 'mara', at: MARA_AT }],
  // At the wall, breathing hard, looking down at the floor of the course, and then, after the dark, at the post.
  camera: [
    { t: 0, eye: player(), look: player({ fwd: 4 }) },
    { t: 2, eye: player(), look: { ref: 'player', fwd: 2.5, up: 0.9 } },
    { t: 3.2, eye: POST_VIEW, look: MARA_FACE, cut: true },
    { t: 13, eye: POST_VIEW, look: MARA_FACE },
    { t: 15.5, eye: post(), look: post(8) },
  ],
  marks: [{ who: 'mara', t: 3.2, face: post() }, ...talking(PASS_LINES, ['mara'])],
  lines: PASS_LINES,
  cues: [{ t: 0.3, kind: 'sound', id: 'breath' }, ...throughTheDark(2.4, 3.2)],
  endAt: post(),
};

// --- Your name (beat 5) --------------------------------------------------------------------------------------------------
// Cued with no site wherever the slam happened, and the player's eye stays where it was. A memory, as sound and light alone:
// no one in it, no face, no name (the entry that follows asks for it). Captions in brackets are what is heard.

const FLASH_LENGTH = 17;
const FLASH_LINES = say(1.6, [
  [null, '[Running water. A kettle, close by.]'],
  [null, '[Someone humming. A tune you almost know.]'],
  [null, '[A voice, calling one word again and again, just out of reach.]'],
  [null, '[Then only your own breathing, and a word on the tip of your tongue.]'],
]);

const nameFlash: Scene = {
  id: 'nameFlash',
  length: FLASH_LENGTH,
  letterbox: true,
  cast: [],
  camera: [
    { t: 0, eye: player(), look: player({ fwd: 5 }), fov: 70 },
    { t: 1.6, eye: player(), look: { ref: 'player', fwd: 3, up: 0.3 }, fov: 75 },
    { t: 5, eye: player(), look: { ref: 'player', fwd: 2, up: 5 }, fov: 90 },
    { t: 10, eye: player(), look: player({ fwd: 4 }), fov: 80 },
    { t: 15, eye: player(), look: player({ fwd: 5 }), fov: 70 },
  ],
  marks: [],
  lines: FLASH_LINES,
  cues: [
    { t: 0, kind: 'sound', id: 'flash' },
    { t: 0, kind: 'flash', over: 2.2 },
    { t: 0.3, kind: 'sound', id: 'breath' },
    { t: 4, kind: 'sound', id: 'murmur' },
    { t: 4, kind: 'flash', over: 1.2 },
    { t: 7.4, kind: 'flash', over: 1.4 },
    { t: 11, kind: 'flash', over: 1.6 },
  ],
};

// --- The welcome (beat 5) --------------------------------------------------------------------------------------------------
// Cued after the name entry when the flash came with the test's pass, with `site` the course's finish (the east wall's foot, on
// the course's line, facing east) and the Yard's people (Mara excepted) as the crowd. The finish pose of the run is anywhere
// in the lane and at any heading, so nothing here is placed from the player's yaw: the crowd and Mara come up the lane from the
// west of that fixed spot and stop a few metres short of it, facing it, and you are handed back at the spot, turned to them.
// Mara comes first; each of them says your name in a line of their own, and Mara says what comes next. No one speaks for the rest.

const WELCOME_LENGTH = 22;
/** The crowd starts this far west of the finish, walks up, and stops this far off (its nearest row); it faces east. */
const CROWD_FROM = -16;
const CROWD_TO = -3.2;
const CROWD_STARTS = 0.3;
/**
 * Four rows, so the crowd of the Yard's sixteen (Hollis makes twenty in all) is four abreast, and its front row's speakers
 * stand in frame on a 4:3 screen; three rows put six abreast and the first of them out of the frame.
 */
const CROWD_ROWS = 4;
const CROWD_GAP = 1.1;
/** The middle of the crowd where it stands: its rows run from `CROWD_TO` back. */
const CROWD_MIDDLE = CROWD_TO - ((CROWD_ROWS - 1) * CROWD_GAP) / 2;
/**
 * Mara comes up from further back and stops a step in front of the crowd's front row, a little to its side away from the
 * wall (north): near the camera's line from the finish to the crowd, so she is in frame on a 4:3 screen while she speaks,
 * and between the crowd's columns, whatever its size.
 */
const MARA_WELCOME_FROM = post(-9, -2.6);
const MARA_WELCOME_TO = post(-2.0, -1.1);
const MARA_WELCOME_STARTS = 3;
const MARA_WELCOME_SPEED = 2.2;
/** A spot west of the finish, along the lane; whoever stands there faces east, toward it. */
const behind = (fwd: number): At => post(fwd);
/** The finish itself, where the player is handed back. */
const FINISH_TURN = { ref: 'site' as const, turn: HALF_TURN };

const WELCOME_LINES = say(0.8, [
  ['you', '{name}. That is my name. That is mine.'],
]);
const WELCOME_MORE = say(6.6, [
  ['mara', "{name}. Fine. That's a name to put on the board."],
  [{ crowd: 0 }, 'Hello, {name}!'],
  [{ crowd: 1 }, 'Good to meet you properly, {name}.'],
  [{ crowd: 2 }, "Knew you'd make it."],
  ['mara', "You've passed. Find me at the gate in the morning."],
  ['you', 'Morning, then. I will.'],
]);
const WELCOME_ALL = [...WELCOME_LINES, ...WELCOME_MORE];

const welcome: Scene = {
  id: 'welcome',
  length: WELCOME_LENGTH,
  letterbox: true,
  cast: [{ who: 'mara', at: MARA_WELCOME_FROM }],
  crowd: { at: behind(CROWD_FROM), to: behind(CROWD_TO), t: CROWD_STARTS, rows: CROWD_ROWS, gap: CROWD_GAP, motion: 'walk' },
  // Alone at the wall, then a turn (by way of the side, so the look never passes through the eye) to the people coming up.
  camera: [
    { t: 0, eye: player(), look: player({ fwd: 5 }) },
    { t: 2.8, eye: player(), look: player({ fwd: 5 }) },
    { t: 4.2, eye: player(), look: player({ right: -6 }) },
    { t: 6, eye: post(), look: atFace(post(CROWD_MIDDLE)) },
    { t: 21, eye: post(), look: atFace(post(CROWD_MIDDLE)) },
  ],
  marks: [
    { who: 'mara', t: MARA_WELCOME_STARTS, to: MARA_WELCOME_TO, speed: MARA_WELCOME_SPEED, then: 'idle', face: post() },
    ...talking(WELCOME_ALL, ['mara']),
  ],
  lines: WELCOME_ALL,
  cues: [{ t: CROWD_STARTS, kind: 'sound', id: 'murmur' }],
  endAt: FINISH_TURN,
};

// --- The first run (beat 6) ----------------------------------------------------------------------------------------------
// Cued at the gate Mara waits at, from the opening facing out. Mara stands where the beat holds her (`MARA_BACK`, in the
// beat, is 2.5 m inside the opening, facing out) and ends there, so her walk out begins from where she stood. You stay where you
// are. The camera looks at her, then cuts out down the corridor and back.

/** Metres inside the opening where the beat holds Mara. A test pins this to the beat. */
const MARA_HELD_BACK = 2.5;
const RUN_LENGTH = 25;
const RUN_LINES = say(1, [
  ['mara', 'First time out. Listen before you move.'],
  ['mara', "Stay where you can see me. I'll wait, but not for long."],
  ['mara', "The walls move at night. Nothing out there stays where you left it."],
  ['mara', 'Watch your map. Learn how the paths join, and come straight back.'],
  ['mara', 'The gates shut at dusk. They shut for everyone.'],
  ['you', 'Ready when you are.'],
  ['mara', 'Then stay close.'],
]);
const maraHeld = gate(-MARA_HELD_BACK);
/** The camera's aim at her face; `maraHeld` is where she is placed, and keeps the standing eye. */
const maraFace = atFace(maraHeld);

const firstRun: Scene = {
  id: 'firstRun',
  length: RUN_LENGTH,
  letterbox: true,
  cast: [{ who: 'mara', at: maraHeld }],
  // Mara, then out down the corridor, cutting between them as she speaks of the maze and back as she speaks of the gates.
  camera: [
    { t: 0, eye: player(), look: maraFace },
    { t: RUN_LINES[2].t - 0.1, eye: player(), look: gate(14), cut: true },
    { t: RUN_LINES[4].t - 0.1, eye: player(), look: maraFace, cut: true },
    { t: RUN_LINES[6].t - 0.1, eye: player(), look: gate(14), cut: true },
  ],
  marks: [{ who: 'mara', t: 0.4, face: player() }, ...talking(RUN_LINES, ['mara']), { who: 'mara', t: RUN_LENGTH - 0.5, face: gate(14) }],
  lines: RUN_LINES,
  cues: [],
};

export const ACT1_SCENES: Partial<Record<SceneId, Scene>> = {
  firstNight, gate1, gate2, gate3, gate4, testIntro, testPass, nameFlash, welcome, firstRun,
};
