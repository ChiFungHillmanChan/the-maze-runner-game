import { BOX_STAND } from '../box';
import { BLOCK_GAP } from '../gunLine';
import type { SceneId } from '../ids';
import { SELF_TALK } from '../keypad';
import { atFace, readFor, type At, type CamKey, type Scene, type SubLine } from '../scene';

// The stolen gun (stage 7, spec 8): `wrongCode`, the known password failing at the box, and `gunTaken`, the box opened
// on the right one and Ivo coming. Both are placed from the `box` anchor the beat hands them: where you stand to use the
// box, facing it, so forward is the box and back is the yard. Each ends on your own eye, turned round to the yard
// (`endAt`): `wrongCode` so ending 9's fade starts from what you see, `gunTaken` so you are left facing Ivo, who stands
// where the gun line's block has him. They never import from `./index` (the scene format is `../scene`).

/** The `box` anchor's own spot (`fwd` m ahead, `right` m to its right), at the standing eye unless `up` is given. */
const box = (fwd = 0, right = 0, up?: number): At => ({ ref: 'box', fwd, right, up });
/** Where you stand, and where the box is. */
const YOU = box();
const BOX = box(BOX_STAND);
/** You, turned round to face the yard: where both scenes hand you back. */
const TURNED: At = { ref: 'box', turn: Math.PI };

/** Whoever comes, comes at a jog. */
const COME = 2.4;
/** The camera comes round to your own eye over this long, ending this long after the last line does. */
const COMES_ROUND = 1.4;
const TAIL = 0.6;

const endOf = (l: SubLine): number => l.t + (l.for ?? readFor(l.text));
/** Over your shoulder, on the box. */
const ON_BOX: CamKey = { t: 0, eye: box(-0.6, 0.5, 1.7), look: box(BOX_STAND, 0, 0.9) };
/** A shot held to `length - COMES_ROUND`, then brought round to your own eye, looking at `look`. */
const comeRound = (length: number, held: Pick<CamKey, 'eye' | 'look'>, look: At): CamKey[] => [
  { t: length - COMES_ROUND, ...held },
  { t: length, eye: YOU, look },
];

// --- The known password (ending 9) -------------------------------------------------------------------------------------

/** Where Ivo and Mara stop: between you and the yard. */
const IVO_BY = box(-2.2, 0.9);
const MARA_BY = box(-2.4, -1.1);

const WRONG_LINES: SubLine[] = [
  { t: 0.6, who: 'you', text: SELF_TALK },
  { t: 4.4, who: 'ivo', text: 'Away from the box. Now.' },
  { t: 6.8, who: 'mara', text: "You tried to open it alone. That's the one thing we don't do." },
];
const WRONG_LENGTH = endOf(WRONG_LINES[2]) + TAIL;
/** From the box, back past you at the two as they come. */
const ON_IVO = { eye: box(0.9, 0.6, 1.5), look: atFace(IVO_BY) };

const wrongCode: Scene = {
  id: 'wrongCode',
  length: WRONG_LENGTH,
  letterbox: true,
  cast: [{ who: 'ivo', at: box(-8, 2) }, { who: 'mara', at: box(-8, -2) }],
  camera: [ON_BOX, { t: 4, ...ON_IVO, cut: true }, ...comeRound(WRONG_LENGTH, ON_IVO, atFace(box(-2.3, -0.1)))],
  marks: [
    // The bell brings them.
    { who: 'ivo', t: 3.2, to: IVO_BY, speed: COME, motion: 'jog', then: 'idle', face: YOU },
    { who: 'mara', t: 3.2, to: MARA_BY, speed: COME, motion: 'jog', then: 'idle', face: YOU },
    { who: 'mara', t: WRONG_LINES[2].t, motion: 'talk' },
    { who: 'mara', t: endOf(WRONG_LINES[2]), motion: 'idle' },
  ],
  lines: WRONG_LINES,
  cues: [{ t: 2.8, kind: 'sound', id: 'bell', at: BOX }],
  endAt: TURNED,
};

// --- The right password (the gun taken) --------------------------------------------------------------------------------

/** Where Ivo stands in your way: gunLine's `blockSpots().blocker`. */
const BLOCK = box(-BLOCK_GAP);

const TAKEN_LINES: SubLine[] = [
  { t: 2.4, who: 'ivo', text: 'What are you doing with that?' },
  { t: 4.6, who: 'ivo', text: "Put it down. You're not leaving with it." },
];
const TAKEN_LENGTH = endOf(TAKEN_LINES[1]) + TAIL;
/** From the box, toward Ivo. */
const ON_BLOCK = { eye: box(0.6, -0.4, 1.6), look: atFace(BLOCK) };

const gunTaken: Scene = {
  id: 'gunTaken',
  length: TAKEN_LENGTH,
  letterbox: true,
  cast: [{ who: 'ivo', at: box(-9, 1) }],
  camera: [ON_BOX, { t: 2, ...ON_BLOCK, cut: true }, ...comeRound(TAKEN_LENGTH, ON_BLOCK, atFace(BLOCK))],
  marks: [
    { who: 'ivo', t: 1.5, to: BLOCK, speed: COME, motion: 'jog', then: 'idle', face: YOU },
    { who: 'ivo', t: TAKEN_LINES[1].t, motion: 'talk' },
    { who: 'ivo', t: endOf(TAKEN_LINES[1]), motion: 'idle' },
  ],
  lines: TAKEN_LINES,
  cues: [
    { t: 0.4, kind: 'prop', id: 'box', state: 'open', at: BOX },
    { t: 0.4, kind: 'sound', id: 'chains', at: BOX },
  ],
  endAt: TURNED,
};

export const GUN_SCENES: Partial<Record<SceneId, Scene>> = { wrongCode, gunTaken };
