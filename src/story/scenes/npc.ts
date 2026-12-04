import type { NpcId } from '../../people/cast';
import type { SceneId } from '../ids';
import { FACE_UP, type CamKey, type Scene } from '../scene';

// The three personal stories' scenes (spec §11, "small scenes inside NPC stories"): Ewan finishes what is under the cloth,
// Fen's grey goat has her kid, and Sol, who has not spoken to anyone, tells where the old pages went. Each plays at the
// last step of its person's story, wherever they stand when it is told, so each is placed from the person (`{ npc }`)
// and the player and from nothing else. The person stays where they are; the camera is beside the player and never
// further, and ends on the player's own eye. They never import from `./index` (the scene format is `../scene`).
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
  // His hands at the work as the scene opens (the bench motion: hands on a surface in front, clear of the head). Hands hold
  // the tool of the job while working, and are empty otherwise: a motion a scene names is not the job's, so they are empty.
  cast: [{ who: 'ewan', at: { ref: { npc: 'ewan' } }, motion: 'bench' }],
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

// --- Fen: the kid's naming (step 4: letting you name the next kid) ---------------------------------------------------------

const FEN_LENGTH = 27.1;
/** She gets up once the name is said, and turns to the player. */
const FEN_STANDS = 14.5;

// The kid came in the night and is on her feet: the scene is the naming, not the birth. The player's own line names nothing
// (the player has no fixed name to say); Fen says the old name never, and the kid has one when the scene ends.
const storyFen: Scene = {
  id: 'storyFen',
  length: FEN_LENGTH,
  letterbox: true,
  // Down in the straw beside the kid, which is out of the shot: the scene is her face, and what she says to it.
  cast: [{ who: 'fen', at: { ref: { npc: 'fen' } }, motion: 'sit' }],
  camera: [
    beside(0, 'fen', 0.7, FACE_UP.sit),
    beside(13, 'fen', 0.5, FACE_UP.sit, 0.2),
    beside(15.5, 'fen', 0.6, 1.4),
    handBack(FEN_LENGTH - COMES_ROUND),
    handBack(FEN_LENGTH),
  ],
  marks: [facing('fen'), { who: 'fen', t: FEN_STANDS, motion: 'idle', face: { ref: 'player' } }],
  lines: [
    { t: 1.2, who: 'fen', text: 'There she is. Steady on her feet already.' },
    { t: 4.5, who: 'fen', text: "Go on. Say what you'd call her. Quietly." },
    { t: 8.0, who: 'you', text: "I know what she's called." },
    { t: 10.3, who: 'fen', text: "Don't tell me. Tell her." },
    { t: 14.5, who: 'fen', text: 'There. Now she has a name.' },
    { t: 17.0, who: 'fen', text: "Say it to her every morning. That's how you keep one." },
    { t: 21.1, who: 'fen', text: 'I should know.' },
    { t: 23.2, who: 'fen', text: "Don't tell anyone I let you do this." },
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
    beside(0, 'sol', 0.7, FACE_UP.sit),
    beside(20, 'sol', 0.45, FACE_UP.sit, 0.2),
    handBack(SOL_LENGTH - COMES_ROUND),
    handBack(SOL_LENGTH),
  ],
  marks: [facing('sol')],
  // True on every path that plays it: his story opens however the rescue ended but left (Ivo home, back alone, or lost in
  // the night), and the telling may come before any page is held or after all six, with the sealed door shut or open. So
  // he tells where the pages went, not where they are, and credits only that the player went out for Ivo. The pages are
  // the player's own (spec 5.4), written on the road in.
  lines: [
    { t: 1.2, who: 'sol', text: 'Stay there. Just there. I will say it once.' },
    { t: 4.7, who: 'sol', text: 'Six pages, in your own hand. You wrote them on the way in.' },
    { t: 8.6, who: 'sol', text: 'I watched what came out of your coat. Nobody looks at the man who never talks.' },
    { t: 13.8, who: 'sol', text: 'Two stayed in the camp, with people who go quiet when you come near.' },
    { t: 18.8, who: 'sol', text: 'Two you left shut away, in places that open only on certain nights.' },
    { t: 23.3, who: 'sol', text: 'And two past the sealed door, on the road you came in by.' },
    { t: 27.1, who: 'you', text: 'Why tell me now?' },
    { t: 29.2, who: 'sol', text: 'You went out there for one of ours. That counts.' },
    { t: 33.9, who: 'sol', text: "Don't thank me. Use it." },
  ],
  cues: [],
};

export const NPC_SCENES: Partial<Record<SceneId, Scene>> = { storyEwan, storyFen, storySol };
