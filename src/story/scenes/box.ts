import type { NpcId } from '../../people/cast';
import { BOX_STAND } from '../box';
import type { SceneId } from '../ids';
import { atFace, readFor, type ActorMark, type At, type CamKey, type Scene, type SubLine } from '../scene';

// The box (stage 6, spec 8): `boxSet`, the five wayfinders keying its password the evening you pass the trial, and
// `boxOpen`, the box opened once the exit is found, with the rule of twenty. Both are placed from the `box` anchor the
// beat hands them: where you stand to use the box, facing it, so the box is BOX_STAND m ahead and the Chart House's front
// just past it. Mara, Ivo, Cass and Oren stand round it; every turn is on the spot, never a walk. Each hands you back on
// that spot (`endAt`), where the scene began on its own shot. They never import from `./index` (the scene format is `../scene`).

/** The `box` anchor's own spot (`fwd` m ahead, `right` m to its right), at the standing eye unless `up` is given. */
const box = (fwd = 0, right = 0, up?: number): At => ({ ref: 'box', fwd, right, up });
/** The box itself, low on the ground. */
const BOX = box(BOX_STAND, 0, 0.6);
/** Where you stand: what the four turn to when they talk to you. */
const YOU = box();

/** Where each of the four stands: Mara and Oren either side of the box, Ivo and Cass level with you. */
const PLACE: Readonly<Record<'mara' | 'ivo' | 'cass' | 'oren', At>> = {
  mara: box(1.25, -0.8),
  oren: box(1.25, 0.8),
  ivo: box(0.35, -1.45),
  cass: box(0.35, 1.45),
};
/** What each turns to face when Mara says to turn round: away from the box. */
const AWAY: Readonly<Record<'ivo' | 'cass' | 'oren', At>> = {
  ivo: box(-3, -4),
  cass: box(-3, 4),
  oren: box(BOX_STAND, 6),
};
const FOUR = ['mara', 'ivo', 'cass', 'oren'] as const;
const THREE = ['ivo', 'cass', 'oren'] as const;

/** Seconds between one line's end and the next's start. */
const LINE_GAP = 0.3;
/** The camera comes round to your own eye this long before the scene ends. */
const COMES_ROUND = 1.6;

/** Lines said one after another from `from`, each up for its reading time. */
function say(from: number, spoken: readonly (readonly [NpcId, string])[]): SubLine[] {
  let t = from;
  return spoken.map(([who, text]) => {
    const line: SubLine = { t, who, text };
    t += readFor(text) + LINE_GAP;
    return line;
  });
}
const endOf = (l: SubLine): number => l.t + (l.for ?? readFor(l.text));

/** Whoever speaks talks while they do, and stands easy between: a mark at each line's start and end. */
const talking = (lines: readonly SubLine[]): ActorMark[] =>
  lines.flatMap((l): ActorMark[] => (typeof l.who === 'string' && l.who !== 'you' ? [{ who: l.who, t: l.t, motion: 'talk' }, { who: l.who, t: endOf(l), motion: 'idle' }] : []));

const facing = (who: NpcId, t: number, at: At): ActorMark => ({ who, t, face: at });

/** The last shots: your own eye on the anchor, looking level ahead, so control comes back without a turn. */
const handBack = (t: number): CamKey => ({ t, eye: YOU, look: box(4) });

const cast = (): Scene['cast'] => FOUR.map((who) => ({ who, at: PLACE[who] }));

// --- Setting the box (the trial's evening) ---------------------------------------------------------------------------

const SET_LINES = say(1.3, [
  ['mara', 'Before you sleep. Wayfinders keep one box, and now you are one of us.'],
  ['mara', 'What is in it comes out once, when we know the way out. Not before.'],
  ['ivo', "Five letters. One each. Nobody keys anyone else's."],
  ['cass', 'Yours first. The first letter of your name.'],
  ['mara', 'Turn round, all of you. Mine is mine.'],
  ['oren', 'She does this every time.'],
  ['mara', 'Done. It opens for the five of us, and nobody else.'],
]);
/** The three turn away as Mara's "Turn round" ends, and back as she says it is done. */
const SET_AWAY = endOf(SET_LINES[4]);
const SET_BACK = SET_LINES[6].t;
const SET_LENGTH = endOf(SET_LINES[6]) + COMES_ROUND;

const boxSet: Scene = {
  id: 'boxSet',
  length: SET_LENGTH,
  letterbox: true,
  cast: cast(),
  // From behind your shoulder on the five round the box; down on the box as yours goes in; on Mara as she keys hers.
  camera: [
    { t: 0, eye: box(-1.4, 1.9, 1.75), look: box(1.1, -0.3, 1.1) },
    { t: SET_LINES[2].t, eye: box(-1.0, 1.4, 1.7), look: box(1.1, -0.3, 1.1) },
    { t: SET_LINES[3].t, eye: YOU, look: BOX, cut: true },
    { t: SET_LINES[4].t, eye: box(0.2, 0.7), look: atFace(PLACE.mara), cut: true },
    { t: SET_BACK, eye: box(0.2, 0.7), look: atFace(PLACE.mara) },
    handBack(SET_LENGTH - COMES_ROUND),
    handBack(SET_LENGTH),
  ],
  marks: [
    ...FOUR.map((who) => facing(who, 0, YOU)),
    ...talking(SET_LINES),
    // Mara keys hers with the rest turned away.
    ...THREE.map((who) => facing(who, SET_AWAY, AWAY[who])),
    { who: 'mara', t: SET_AWAY + 0.2, face: BOX, motion: 'pickUp' },
    ...FOUR.map((who) => facing(who, SET_BACK, YOU)),
  ],
  lines: SET_LINES,
  cues: [
    // The scene is the trial's evening by the Chart House: it comes up out of black, wherever the pass's own scene ended.
    { t: 0, kind: 'fade', to: 1, over: 0 },
    { t: 0.2, kind: 'fade', to: 0, over: 0.9 },
    { t: SET_BACK - 0.4, kind: 'sound', id: 'chains', at: BOX },
  ],
  endAt: YOU,
};

// --- Opening the box (the morning after the door is found) ------------------------------------------------------------

const OPEN_KEYS = say(1.0, [
  ['mara', 'The door is found. So the box opens. That was the promise.'],
  ['ivo', 'Mine.'],
  ['cass', 'Mine.'],
  ['oren', 'Mine.'],
  ['mara', 'Turn round.'],
]);
/** Seconds Mara takes over her letter, with the three turned away, before the lid comes up. */
const MARA_KEYS = 2.4;
const OPEN_LINES = [...OPEN_KEYS, ...say(endOf(OPEN_KEYS[4]) + MARA_KEYS, [
  ['mara', 'Twenty bullets. There are twenty of us, and twenty of them.'],
  ['mara', 'Every Husk you hit lets one of us go. Miss once, and somebody stays.'],
  ['oren', 'And if you hit one of us?'],
  ['mara', 'Then we are one fewer, and the maze takes a stranger to make up the count.'],
  ['mara', 'It goes back in the box until the night we leave.'],
])];
const OPEN_AWAY = endOf(OPEN_LINES[4]);
const OPEN_BACK = OPEN_LINES[5].t;
const OPEN_LENGTH = endOf(OPEN_LINES[9]) + COMES_ROUND;

const boxOpen: Scene = {
  id: 'boxOpen',
  length: OPEN_LENGTH,
  letterbox: true,
  cast: cast(),
  // From your other shoulder; close on the box as each letter goes in; then on Mara, and on Oren for his question.
  camera: [
    { t: 0, eye: box(-1.2, -1.8, 1.75), look: box(1.1, 0.3, 1.1) },
    { t: OPEN_LINES[1].t, eye: box(0.3, 0.5, 1.5), look: BOX, cut: true },
    { t: OPEN_BACK, eye: box(0.2, 0.7), look: atFace(PLACE.mara), cut: true },
    { t: OPEN_LINES[7].t, eye: box(0.2, -0.6), look: atFace(PLACE.oren), cut: true },
    { t: OPEN_LINES[8].t, eye: box(0.2, 0.7), look: atFace(PLACE.mara), cut: true },
    handBack(OPEN_LENGTH - COMES_ROUND),
    handBack(OPEN_LENGTH),
  ],
  marks: [
    ...FOUR.map((who) => facing(who, 0, YOU)),
    ...talking(OPEN_LINES),
    // Each of the three turns to the box to key their letter, and back.
    ...THREE.flatMap((who, i) => [facing(who, OPEN_LINES[i + 1].t, BOX), facing(who, endOf(OPEN_LINES[i + 1]), YOU)]),
    ...THREE.map((who) => facing(who, OPEN_AWAY, AWAY[who])),
    { who: 'mara', t: OPEN_AWAY + 0.2, face: BOX, motion: 'pickUp' },
    ...FOUR.map((who) => facing(who, OPEN_BACK, YOU)),
  ],
  lines: OPEN_LINES,
  cues: [{ t: OPEN_BACK - 0.4, kind: 'sound', id: 'chains', at: BOX }],
  endAt: YOU,
};

export const BOX_SCENES: Partial<Record<SceneId, Scene>> = { boxSet, boxOpen };
