import type { NpcId } from '../people/cast';

// The story's vocabulary (Phase 4): the names every later part of it codes against. Ids, flags and what each person's
// script must offer. Pure data: nothing here reads the game. (It imports nothing of endings.ts, which reaches the
// script's data: src/people imports this file, and must not reach the story chunk; tests/build/chunks.test.ts.)

/**
 * The twenty endings' ids (beta spec §12), by group: up, down, out, stay, dev. story/endings holds their table (names,
 * groups, kinds, what comes after, links, cards and keepsakes); story/script holds their lines.
 */
export const ENDING_IDS = [
  'nowall', 'sunset', 'crash',
  'write', 'swap', 'double', 'bin',
  'out', 'stay', 'first', 'white',
  'ship', 'all', 'coop', 'strike', 'clear',
  'idle', 'axed', 'scare', 'dc',
] as const;
export type EndingId = (typeof ENDING_IDS)[number];

/** What the endings book can hold: the twenty, and the egg A Week Late (§12.8), a secret page and not one of the twenty. */
export const BOOK_IDS = [...ENDING_IDS, 'late'] as const;
export type BookId = (typeof BOOK_IDS)[number];

/** Every scene, in the order the story plays them. */
export const SCENE_IDS = [
  // Act 1
  'found', 'firstNight', 'gate1', 'gate2', 'gate3', 'gate4', 'testIntro', 'testPass', 'nameFlash', 'welcome', 'firstRun',
  // Act 2
  'rescueFound', 'cacheSettle', 'dawnSafe', 'dawnLost', 'rescueHome',
  // Acts 3 and 4
  'huskBurns', 'coreDoor', 'council', 'finalStart', 'ending',
  // The box
  'boxSet', 'boxOpen',
  // The stolen gun
  'wrongCode', 'gunTaken',
  // The personal stories
  'storyEwan', 'storyFen', 'storySol',
  // The old twenty endings' movies (stage 10): retired with their endings, kept as films for the dev tools (story/oldMovies)
  'end1', 'end2', 'end3', 'end4', 'end5', 'end6', 'end7', 'end8', 'end9', 'end10', 'end11', 'end12', 'end13', 'end14', 'end15', 'end16', 'end17',
  'end18', 'end19', 'end20',
  // Beta stage 07: a ride down and up the lift's shaft, and the shaft climbed.
  'liftDown', 'liftUp', 'liftClimb',
  // Beta stage 11: No Walls' flat morning, and White after "Let me go" (its other line) (story/scenes/endingsA)
  'nowall.morning', 'end.white.go',
  // The endings' scenes (beta stage 01: a placeholder card scene each, story/scenes/endingCards), BOOK_IDS' order
  'end.nowall', 'end.sunset', 'end.crash', 'end.write', 'end.swap', 'end.double', 'end.bin', 'end.out', 'end.stay', 'end.first',
  'end.white', 'end.ship', 'end.all', 'end.coop', 'end.strike', 'end.clear', 'end.idle', 'end.axed', 'end.scare', 'end.dc',
  'end.late',
] as const;
export type SceneId = (typeof SCENE_IDS)[number];

/** Sounds a scene or a beat can ask for: the story's own, then the engine's. */
export const STORY_SOUNDS = [
  'chains', 'breath', 'hatch', 'flash', 'cry', 'slab', 'fire', 'blaze', 'burn', 'coreHum', 'timber', 'crowd', 'swing', 'glow',
  'shot',
  // Beta 15d: night 2's ten things waking under the base centre.
  'stir',
  'scream', 'bell', 'horn', 'cageLift', 'doorOpen', 'murmur', 'liftDoors',
] as const;
export type StorySound = (typeof STORY_SOUNDS)[number];

/** The motions a figure can be given: render/characters' `Motion` names, copied, since pure code cannot import render. */
export const SCENE_MOTIONS = [
  'idle', 'walk', 'jog', 'crouchWalk', 'talk', 'chop', 'dig', 'sit', 'lie', 'hurt', 'pickUp',
  'tend', 'gather', 'bench', 'pound', 'scan', 'ring', 'chart',
] as const;
export type SceneMotion = (typeof SCENE_MOTIONS)[number];

/** Props only the story puts in the world. The course posts are Phase 3's `runnerProps`. */
export const STORY_PROPS = [
  'shaft', 'cage', 'stone', 'slab', 'trap', 'core', 'socket', 'timber', 'beyond', 'tube', 'husk21', 'keepsake', 'roots', 'box', 'part',
  // The deep (stage 10): the burrow and its sleepers, the heart, the maker's house, the garden from above and the sap root.
  'burrow', 'sleeper', 'heart', 'house', 'garden', 'sap',
  // Kit's chalked route up the north wall (ending 14's climb, spec 10.3).
  'route',
  // Beta stage 05: a stack of logs on a cell, and the dev's sunset bench on a wall top.
  'stack', 'bench',
  // Beta stage 07: Bram's axe in its block, the fire case, the chain on the lift's door; `_cut/`'s beds, its sign, the
  // terminal and the console, and a Husk woken calmly that follows you below.
  'axe', 'fireCase', 'chain', 'bed', 'sign', 'terminal', 'console', 'follower',
  // Beta stage 11: Keep Them Company's second sitter, you, beside a protagonist in the grey.
  'sitter',
  // Beta 15d: the wheel beside the north gate (TODO 2a).
  'wheel',
  // Beta 15e: a name note on a wall top (Ivo's, Cass's, Oren's).
  'wallNote',
  // S20: the set pieces' button, floating wall, desk, screen and chalk mark (story/setPieces).
  'button', 'floatWall', 'desk', 'screen', 'mark',
] as const;
export type StoryPropId = (typeof STORY_PROPS)[number];

/** Everyone with a memory mission (spec 6.2): the 19 others, in cast order. */
export const MEMORY_PEOPLE = [
  'rook', 'mara', 'ivo', 'cass', 'oren', 'pell', 'juno', 'bram', 'tamsin', 'ewan', 'fen', 'kit', 'sol', 'dace', 'lio', 'wren', 'tove',
  'arlo', 'hollis',
] as const satisfies readonly NpcId[];
export type MemoryNpc = (typeof MEMORY_PEOPLE)[number];
/** The memory missions (stage 5), `mem<npc>`, in cast order. */
export const MEMORY_IDS = [
  'memrook', 'memmara', 'memivo', 'memcass', 'memoren', 'mempell', 'memjuno', 'membram', 'memtamsin', 'memewan', 'memfen', 'memkit',
  'memsol', 'memdace', 'memlio', 'memwren', 'memtove', 'memarlo', 'memhollis',
] as const;
export type MemoryId = (typeof MEMORY_IDS)[number];
export const memoryId = (npc: MemoryNpc): MemoryId => `mem${npc}`;
/** Set the day `npc` asked for their memory. */
export const askFlag = (npc: MemoryNpc): string => `ask.${npc}`;
/** Set the day a fragment (or the old camp's bundle) was picked up. */
export const heldFlag = (key: MemoryNpc | 'oldcamp'): string => `held.${key}`;

/**
 * The missions, in graph order: the story's seventeen, then the two newcomer requests (the false name and giving it
 * back are retired, beta stage 01), the nineteen memories and Hollis's old camp, the truck's two, then the five hidden ones. A
 * mission is done when its flag, `mission(id)`, is set; a mission with outcomes also sets `outcomeFlag(id, outcome)`
 * beside it.
 */
export const MISSION_IDS = [
  'trailer', 'arrival', 'night1', 'place', 'test', 'firstrun', 'rescue', 'maptube', 'whisper', 'ready', 'kill', 'code', 'exit',
  'box', 'council', 'final', 'end',
  // The newcomer requests: open once the newcomer has come (`flag:came.<id>`).
  'meettove', 'meetarlo',
  // The memory missions (stage 5): open once their person has asked (`flag:ask.<npc>`). Then Hollis's old camp.
  ...MEMORY_IDS, 'oldcamp',
  // The old truck (stage 9): Lio's two requests once he remembers, the parts and then the lesson.
  'truck', 'drivelesson',
  // The hidden missions (spec 9.6): never open, done the step their deed happens.
  'allnight', 'unseen', 'quickfeet', 'earlyout', 'everyname',
] as const;
export type MissionId = (typeof MISSION_IDS)[number];

/**
 * What a card is (spec 9.5): the board shows main, memory, request, story and daily cards; hidden ones never show. `story`
 * (the next step of a person's story) and `daily` (a small daily ask) are view-only cards made from the people's state
 * (story/peopleCards, spec 9.6): no mission in the graph has either kind.
 */
export type MissionKind = 'main' | 'memory' | 'request' | 'story' | 'daily' | 'hidden' | 'warning';

/**
 * The view-only request cards (spec 9.6; SP-6), by what each is for: the next step of a person's story, a bowl for
 * someone, herbs for the healer, resin for the builder, and a wreck's crates hauled by truck (SP-7). Not missions: the
 * graph never opens or completes one.
 */
export const PERSON_CARDS = ['story', 'bowl', 'herbs', 'resin', 'haul'] as const;
export type PersonCardKind = (typeof PERSON_CARDS)[number];
/** The kinds whose card is one person's for good, so its id names them. */
type OwnedCardKind = Exclude<PersonCardKind, 'bowl'>;
/**
 * The bowl's card (NF-7): one id whoever the bowl is for, because that is whoever trusts you least and changes as trust
 * does, and a pin on the card must hold through it. Its text names the person.
 */
export const BOWL_CARD = 'bowl.any';
/** A person's card: what it is for, then whose it is (`story.juno`, `herbs.juno`); or the bowl's one card. */
export type PersonCardId = `${OwnedCardKind}.${NpcId}` | typeof BOWL_CARD;
export const personCardId = (kind: OwnedCardKind, npc: NpcId): PersonCardId => `${kind}.${npc}`;

/** The cast: MEMORY_PEOPLE is everyone in the base but you. */
const EVERYONE: ReadonlySet<string> = new Set<NpcId>(MEMORY_PEOPLE);

/**
 * What a person's card id says, its kind and whose it is (null for the bowl's, which its text says), or null for
 * anything that is not one (a mission's id has no dot).
 */
export function personCard(id: unknown): { kind: PersonCardKind; npc: NpcId | null } | null {
  if (typeof id !== 'string') return null;
  if (id === BOWL_CARD) return { kind: 'bowl', npc: null };
  const dot = id.indexOf('.');
  if (dot <= 0) return null;
  const what = id.slice(0, dot), npc = id.slice(dot + 1);
  const kind = PERSON_CARDS.find((k) => k === what);
  return kind !== undefined && kind !== 'bowl' && EVERYONE.has(npc) ? { kind, npc: npc as NpcId } : null;
}

/** What the player can pin (spec 9.8): a mission, or a person's card. */
export type PinId = MissionId | PersonCardId;

/** Whether `x` is a mission's id or a person's card's. */
export function isPinId(x: unknown): x is PinId {
  return isMissionId(x) || personCard(x) !== null;
}

/**
 * A saved pin: a pin's id as it is; the bowl's card under its id of before NF-7, one for each person (`bowl.fen`), as
 * the bowl's one card; null for anything else.
 */
export function readPinId(x: unknown): PinId | null {
  if (isPinId(x)) return x;
  return typeof x === 'string' && x.startsWith('bowl.') && EVERYONE.has(x.slice('bowl.'.length)) ? BOWL_CARD : null;
}

/** What a mission waits on: another mission done, one of its outcomes, an ending in the endings book, or a flag set. */
export type Need = MissionId | `${MissionId}:${string}` | `ending:${BookId}` | `flag:${string}`;

/** The flag a mission's outcome sets beside its done flag: `m.<id>.<outcome>`. */
export const outcomeFlag = (id: MissionId, outcome: string): string => `${mission(id)}.${outcome}`;

/** Whether `x` is one of MISSION_IDS. */
export function isMissionId(x: unknown): x is MissionId {
  return typeof x === 'string' && (MISSION_IDS as readonly string[]).includes(x);
}

/** What a talk can send the story: a choice that can be made again is a signal, not a flag. */
export type StorySignal = 'makeBrand' | 'firstRun' | 'board';

export type RescueOutcome = 'none' | 'home' | 'lost' | 'left';

/** The places a scene is filmed from, as a beat names them. */
export type AnchorName =
  | 'player' | 'cage' | 'campfire' | 'gate' | 'site' | 'cache' | 'trap' | 'socket' | 'exit' | 'beyond' | 'box'
  // The deep (stage 10): the burrow's start, the heart at its end, and the garden's top view off the grid.
  | 'burrow' | 'heart' | 'garden'
  // Beta stage 11 (story/endingSites): your bed in the room, the duty board, NPC_10's bed in `_cut/`.
  | 'room' | 'board' | 'bed';

/** The story's flags (people/state setFlag: each a FLAG_NAME). */
export const F = {
  // Act 1 and the test
  rules: 'rook.rules', tour: 'rook.tour', test: 'mara.test', fast: 'test.fast', named: 'name',
  // The rescue. `helped` is the key Phase 2's Sol already reads.
  help: 'ivo.help', leave: 'ivo.leave', found: 'rescue.found', helped: 'rescue', home: 'rescue.home', lost: 'rescue.lost', left: 'rescue.left',
  // Ivo came home hurt: the day of his night out.
  hurt: 'ivo.hurt',
  // The whisperers and the fire
  tip: 'kit.tip', told: 'sol.told', pageDace: 'page.dace', pageWren: 'page.wren', confrontDace: 'confront.dace', confrontWren: 'confront.wren',
  fire: 'ewan.fire', built: 'ewan.built',
  // The box: set the day you pass the trial (stage 6)
  boxSet: 'box.set',
  // The false name's three clues (stage 7): Mara's Husk says it, the jacket on her step, and the pause when you call her by it
  clueHusk: 'clue.husk', clueJacket: 'clue.jacket', clueCall: 'clue.call',
  // The deep's toasts, each given once (stage 10): Kit's chalked route, Sol's note, Fen's tip and Pell's way down
  kitChalk: 'kit.chalk', solNote: 'sol.note', fenTrack: 'fen.track', pellWay: 'pell.way',
  // The council
  council: 'rook.council', tomorrow: 'council.tomorrow',
} as const;

/** The flag for the nth overheard fragment. */
export const heard = (n: number): string => `heard.${n}`;
/** A mission's done flag. */
export const mission = (id: MissionId): string => `m.${id}`;

/** Whether `npc` has their memory back: their memory mission is done. Stages 8, 9 and 10 gate their systems on it. */
export function remembers(flags: Readonly<Record<string, number>>, npc: MemoryNpc): boolean {
  return Object.hasOwn(flags, mission(memoryId(npc)));
}

/** What each person's script must offer: a flag the talk sets, or a signal it sends. */
export const TALK_SETS: Partial<Record<NpcId, readonly (string | { signal: StorySignal })[]>> = {
  rook: [F.rules, F.tour, F.council, F.tomorrow],
  mara: [F.test, { signal: 'firstRun' }],
  ivo: [F.help, F.leave],
  kit: [F.tip],
  sol: [F.told],
  dace: [F.pageDace, F.confrontDace],
  wren: [F.pageWren, F.confrontWren],
  ewan: [F.fire, { signal: 'makeBrand' }],
  pell: [{ signal: 'board' }],
};

/** Who stands at each gate when it is crossed early, and the scene that plays. */
export const GATE_PAIRS: readonly [NpcId, NpcId][] = [['rook', 'bram'], ['kit', 'fen'], ['tamsin', 'ewan'], ['juno', 'rook']];
export const GATE_SCENES = ['gate1', 'gate2', 'gate3', 'gate4'] as const satisfies readonly SceneId[];
