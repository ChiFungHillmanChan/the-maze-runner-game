import type { NpcId } from '../../people/cast';
import type { SceneId } from '../ids';
import type { CamKey, Scene } from '../scene';

// The three personal stories' scenes (spec §11, "small scenes inside NPC stories"): Ewan finishes what is under the cloth,
// Fen's grey goat has her kid, and Sol, who has not spoken to anyone, tells where the old pages went. Each plays at the
// last step of its person's story, wherever they stand when it is told, so each is placed from the person (`{ npc }`)
// and the player and from nothing else. The person stays where they are; the camera is beside the player and never
// further, and ends on the player's own eye. They import from `../scene` only, never from `./index`.
//
// Each person keeps their own voice (their scripts' tone): Ewan's lines are 60 characters at most, Fen is curt and then
// is not, Sol has not used his voice in a long time. The player says very little.

/** A shot from beside the player: `right` m to their right and `fwd` m ahead, looking at the person `up` m above the ground. */
const beside = (t: number, who: NpcId, right: number, up: number, fwd = 0): CamKey => ({ t, eye: { ref: 'player', right, fwd }, look: { ref: { npc: who }, up } });

/** The last shot: the player's own eye, looking the way they look, so control comes back without a turn. */
const handBack = (t: number): CamKey => ({ t, eye: { ref: 'player' }, look: { ref: 'player', fwd: 3 } });

/** The camera comes round to the player's own eye this long before the scene ends. */
const COMES_ROUND = 1.5;

const facing = (who: NpcId, t = 0): Scene['marks'][number] => ({ who, t, face: { ref: 'player' } });

// --- Ewan: what is under the cloth (step 4: finishing it) ------------------------------------------------------------

const EWAN_LENGTH = 24.5;

const storyEwan: Scene = {
  id: 'storyEwan',
  length: EWAN_LENGTH,
  letterbox: true,
  cast: [{ who: 'ewan', at: { ref: { npc: 'ewan' } }, motion: 'chop' }],
  camera: [
    beside(0, 'ewan', 0.7, 1.3),
    beside(9, 'ewan', 0.45, 0.9, 0.2),
    beside(18, 'ewan', 0.6, 1.3),
    handBack(EWAN_LENGTH - COMES_ROUND),
    handBack(EWAN_LENGTH),
  ],
  marks: [
    facing('ewan'),
    // He stops work to say it, bends to the last joint while the player holds the leg, and stands back when it is done.
    { who: 'ewan', t: 3, motion: 'idle' },
    { who: 'ewan', t: 9, motion: 'pickUp' },
    { who: 'ewan', t: 18.2, motion: 'idle' },
  ],
  lines: [
    { t: 1.0, who: 'ewan', text: 'Come closer. Quietly.' },
    { t: 3.0, who: 'ewan', text: "It's a chair. A small one. A child's." },
    { t: 6.0, who: 'ewan', text: "I don't know whose. My hands know the size." },
    { t: 9.4, who: 'you', text: 'Is it finished?' },
    { t: 11.4, who: 'ewan', text: 'Last joint. Hold the leg. Steady.' },
    { t: 14.1, who: 'you', text: 'Like this?' },
    { t: 16.1, who: 'ewan', text: "There. Don't let go yet." },
    { t: 18.5, who: 'ewan', text: 'Done. Somebody will sit in it.' },
    { t: 21.0, who: 'ewan', text: "I don't need to know who." },
  ],
  cues: [],
};

// --- Fen: the grey goat's kid (step 4: letting you name the next kid) --------------------------------------------------

const FEN_LENGTH = 26.5;
/** She gets up once the kid is on its feet, before she says it has a name. */
const FEN_STANDS = 14.9;

const storyFen: Scene = {
  id: 'storyFen',
  length: FEN_LENGTH,
  letterbox: true,
  // Down in the straw beside the goat, which is out of the shot: the scene is her face, and what she says to it.
  cast: [{ who: 'fen', at: { ref: { npc: 'fen' } }, motion: 'sit' }],
  camera: [
    beside(0, 'fen', 0.7, 0.9),
    beside(13, 'fen', 0.5, 0.9, 0.2),
    beside(15.5, 'fen', 0.6, 1.4),
    handBack(FEN_LENGTH - COMES_ROUND),
    handBack(FEN_LENGTH),
  ],
  marks: [facing('fen'), { who: 'fen', t: FEN_STANDS, motion: 'idle', face: { ref: 'player' } }],
  lines: [
    { t: 1.2, who: 'fen', text: "Quietly. She doesn't like a crowd." },
    { t: 4.0, who: 'you', text: 'Is she all right?' },
    { t: 6.0, who: 'fen', text: 'Better than all right. Look. There it is.' },
    { t: 9.3, who: 'you', text: "It's so small." },
    { t: 11.3, who: 'fen', text: 'They always are, the first hour. Then they get ideas.' },
    { t: 15.4, who: 'fen', text: 'It has a name now. Say it to the kid every morning.' },
    { t: 19.3, who: 'fen', text: "That's how you keep one. I should know." },
    { t: 22.5, who: 'fen', text: "Don't tell anyone I let you do this." },
  ],
  cues: [],
};

// --- Sol: where the old pages went (step 4) ------------------------------------------------------------------------

const SOL_LENGTH = 37;

const storySol: Scene = {
  id: 'storySol',
  length: SOL_LENGTH,
  letterbox: true,
  // He sits, as he always does, and for the first time turns to the one he is talking to. The telling names no one and no
  // place beyond the camp: the pages are told about in three pairs, and who holds which is for the player to work out.
  cast: [{ who: 'sol', at: { ref: { npc: 'sol' } }, motion: 'sit' }],
  camera: [
    beside(0, 'sol', 0.7, 1.0),
    beside(20, 'sol', 0.45, 1.0, 0.2),
    handBack(SOL_LENGTH - COMES_ROUND),
    handBack(SOL_LENGTH),
  ],
  marks: [facing('sol')],
  lines: [
    { t: 1.2, who: 'sol', text: 'Stay there. Just there. I will say it once.' },
    { t: 4.7, who: 'sol', text: 'Six pages. You have found some of them. Not all.' },
    { t: 8.6, who: 'sol', text: 'I watched where they went. Nobody looks at the man who never talks.' },
    { t: 13.7, who: 'sol', text: 'Two are still in the camp, with people who go quiet when you come near.' },
    { t: 19.1, who: 'sol', text: 'Two are shut away, and only open on certain nights.' },
    { t: 23.3, who: 'sol', text: 'And two are somewhere no runner has ever walked.' },
    { t: 27.1, who: 'you', text: 'Why tell me now?' },
    { t: 29.2, who: 'sol', text: 'You stayed out there all night, for one of ours. That counts.' },
    { t: 33.9, who: 'sol', text: "Don't thank me. Use it." },
  ],
  cues: [],
};

export const NPC_SCENES: Partial<Record<SceneId, Scene>> = { storyEwan, storyFen, storySol };
