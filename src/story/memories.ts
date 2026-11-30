import { CELL_COUNT, N, cellXY } from '../core/grid';
import { rngFor } from '../core/rng';
import { SECTORS, SECTOR_OF_CELL, ringDist } from '../core/sectors';
import type { World } from '../core/world';
import { npcDef } from '../people/cast';
import { memoryId, type MemoryId, type MemoryNpc } from './ids';
import type { MissionDef } from './missions';
import { barredCells } from './sites';

// The memory missions (stage 5, spec 5.4 and 6.2): each of the 19 others lost a memory in the maze, one keepsake near a
// landmark their card names. The table, its graph rows, Hollis's old camp, the Every name feat, and where each fragment
// lies. Pure data and placement: the beats (beats/memories, beats/oldcamp) act on it. Imports only the MissionDef type
// from missions.ts, which spreads these rows into its graph, so there is no runtime cycle.

export type KeepsakeShape = 'small' | 'long' | 'flat' | 'bulky';
/** What a remembered skill becomes: a later stage's system (a gate), a live perk now, a promise in words, or nothing. */
export type SkillKind = 'system' | 'perk' | 'promise' | 'none';

export interface MemoryDef {
  npc: MemoryNpc;
  id: MemoryId;
  title: string;
  thing: string;
  /** SECTORS index, A = 0. */
  zone: number;
  /** Which landmark ring it lies by: ★★ inner, ★★★ middle, ★★★★ outer. */
  stars: 2 | 3 | 4;
  shape: KeepsakeShape;
  /** What they say when they ask. */
  ask: string;
  /** What they say when it is given back. */
  back: string;
  /** What they remember, as the card's reward and the give's toast say it. */
  gain: string;
  skill: SkillKind;
}

type Row = Omit<MemoryDef, 'id'>;

const ROWS: readonly Row[] = [
  {
    npc: 'rook', title: 'Rook: the brass bell', thing: 'small brass bell', zone: 0, stars: 3, shape: 'small', skill: 'promise',
    gain: "Rook can keep the peace when the base can't agree.",
    ask: "There's a bell I hear in my sleep. Small, brass, the kind you ring by hand. If you see it out there, bring it to me.",
    back: "A school. I rang this in the corridor every morning for years. I ran the place. That's where the patience comes from.",
  },
  {
    npc: 'mara', title: 'Mara: the orange whistle', thing: 'orange whistle', zone: 3, stars: 4, shape: 'small', skill: 'promise',
    gain: 'Mara can read any path and lead a line through it.',
    ask: "There's a whistle I can almost hear. Orange, on a cord. Don't ask me why it matters. Bring it if you find it.",
    back: 'Mountains. People fell, and I went up after them. A whistle like this is how they found us in the fog.',
  },
  {
    npc: 'ivo', title: 'Ivo: the postbag', thing: 'canvas postbag', zone: 5, stars: 2, shape: 'bulky', skill: 'promise',
    gain: 'Ivo knows the short ways through the maze.',
    ask: "I keep reaching for a strap on my shoulder that isn't there. A canvas bag, heavy with something. If it's out there, I'd like it back.",
    back: 'I carried the post. Same streets every morning, every door. I knew every short cut in town.',
  },
  {
    npc: 'cass', title: 'Cass: the scorched helmet', thing: 'scorched yellow helmet', zone: 2, stars: 3, shape: 'bulky', skill: 'system',
    gain: 'Cass can take an axe to wooden gates and fences.',
    ask: 'I dreamed of a helmet. Yellow, scorched at the brim. It was mine, I think. Would you look for it?',
    back: 'I was a firefighter. Doors, smoke, the axe. I know how to go in when everyone else is coming out.',
  },
  {
    npc: 'oren', title: 'Oren: the night torch', thing: 'heavy black torch', zone: 0, stars: 2, shape: 'long', skill: 'promise',
    gain: "Oren can hear a Husk's steps before anyone else.",
    ask: "You want to be useful? There's a torch out there. Black, heavy, rubber grip. It's mine. Don't make a thing of it.",
    back: "Nights on the door. A torch, a flask, a radio. I never once slept on the job, and I won't start here.",
  },
  {
    npc: 'pell', title: 'Pell: the brass compass', thing: 'brass compass', zone: 3, stars: 2, shape: 'small', skill: 'system',
    gain: "Pell's map can show a path.",
    ask: "I've drawn a compass in the margin of every chart this week without meaning to. Brass, with a sight on the lid. Would you look?",
    back:
      "Land. I surveyed it: fields, roads, the line of a river. That's why the walls make sense to me. They're only ground that won't keep still.",
  },
  {
    npc: 'juno', title: 'Juno: the fob watch', thing: 'fob watch', zone: 2, stars: 2, shape: 'small', skill: 'perk',
    gain: 'Healing work takes a quarter less effort.',
    ask: 'I keep feeling for a watch pinned to my chest. A little one, hung upside down. If you find it, bring it to me.',
    back: 'A hospital. Nights in the emergency ward. I can dress a wound in half the time, now I remember how.',
  },
  {
    npc: 'bram', title: 'Bram: the felling wedge', thing: 'iron felling wedge', zone: 4, stars: 2, shape: 'small', skill: 'system',
    gain: "Every tree felled gives two more logs, and Bram's axe can break wooden gates and fences.",
    ask: "There's a wedge out there. Iron, split at the top from the hammer. I'd know it anywhere. I don't know how I know.",
    back: 'Trees. I felled them for a living, big ones. You read where a trunk wants to fall, and you let it.',
  },
  {
    npc: 'tamsin', title: 'Tamsin: the red sign', thing: 'red shop sign', zone: 1, stars: 2, shape: 'flat', skill: 'perk',
    gain: 'Every pot makes one more meal.',
    ask: 'I dream about a red sign. Painted letters, a crack down one corner. I think it hung over my door. Find it for me?',
    back: 'A café. Mine. Eight tables and a queue out the door at lunch. I fed half the street from one kitchen.',
  },
  {
    npc: 'ewan', title: 'Ewan: the spirit level', thing: 'yellow spirit level', zone: 4, stars: 3, shape: 'long', skill: 'promise',
    gain: 'Ewan can mend what breaks.',
    ask: "Daft, but I want a spirit level. Yellow, with a cracked bubble. There's one out there. I can feel it, like a draught.",
    back: 'Building sites. Scaffolds, mud, a mixer that never stopped. I put up walls for a living. Funny, given where we are.',
  },
  {
    npc: 'fen', title: 'Fen: the hazel crook', thing: 'hazel crook', zone: 1, stars: 3, shape: 'long', skill: 'system',
    gain: "Fen can read tracks, even a Husk's.",
    ask: "Bring me a crook if you see one. Hazel, worn smooth at the hook. Don't ask.",
    back: 'Hills. Sheep. Weather. I could read a track a day old and tell you what made it, and how fast it was going.',
  },
  {
    npc: 'kit', title: 'Kit: the chalk bag', thing: 'blue chalk bag', zone: 0, stars: 4, shape: 'small', skill: 'system',
    gain: 'Kit can climb what nobody else can.',
    ask: "My hands keep wanting chalk. There's a bag of it out there, blue, with a belt clip. Bring it back and I'll tell you why.",
    back: 'Climbing. I coached it. Walls, cliffs, a whole gym of people hanging off the ceiling. A wall is only a wall.',
  },
  {
    npc: 'sol', title: 'Sol: the paper kite', thing: 'red paper kite', zone: 5, stars: 2, shape: 'flat', skill: 'none',
    gain: 'Nothing more comes back, and Sol is glad of it.',
    ask: "There's a kite out there. Red paper. I'd like to see it, that's all. It doesn't have to mean anything.",
    back: "A kite on a hill. Wind. Somebody laughing. That's all it brings back, and that's all right with me.",
  },
  {
    npc: 'dace', title: 'Dace: the microphone', thing: 'furred microphone', zone: 1, stars: 4, shape: 'long', skill: 'promise',
    gain: 'Dace can hear what the maze is doing.',
    ask: "There's a microphone out there. Grey fur over the head, so the wind can't get in. I've heard it in my sleep, if that makes sense.",
    back: "Sound. I recorded it: rain, rooms, crowds, silence. That's why the maze is so loud to me. I never stopped listening.",
  },
  {
    npc: 'lio', title: 'Lio: the cap badge', thing: 'enamel cap badge', zone: 3, stars: 3, shape: 'small', skill: 'system',
    gain: "Lio can drive, once there's something to drive.",
    ask: "I caught myself saluting nobody this morning. There's a cap badge out there. Enamel, with a number on it. I'd like it back.",
    back: "A bus. I drove the night bus, end to end, till the sun came up. Give me anything with wheels and I'll get it moving.",
  },
  {
    npc: 'wren', title: 'Wren: the pruning shears', thing: 'pair of pruning shears', zone: 4, stars: 4, shape: 'long', skill: 'promise',
    gain: 'Wren knows every root by sight.',
    ask: "My shears. I keep reaching for them. Old ones, red handles. They're out there somewhere. I know they are.",
    back: "Gardens. I kept them for other people: roses, hedges, old walls. I know a root by its smell. That's what's wrong with this place.",
  },
  {
    npc: 'tove', title: 'Tove: the delivery bag', thing: 'delivery bag', zone: 5, stars: 3, shape: 'bulky', skill: 'perk',
    gain: 'Tove remembers where things are: the way leads straight to every memory still out there.',
    ask: "I keep reaching behind me for a bag. Square, on my back, with a lid. If it's out there, I'd love it back.",
    back: "Deliveries. A bike, a bag, a hundred doors a day. I never once forgot an address, and I won't forget where anything is now.",
  },
  {
    npc: 'arlo', title: 'Arlo: the stethoscope', thing: 'battered stethoscope', zone: 5, stars: 4, shape: 'long', skill: 'perk',
    gain: 'Feeding the goats gives one cloth of wool as well.',
    ask: "Weird one. There's a stethoscope out there, I'm sure of it. Mine. Would you look? I've a feeling I was good with it.",
    back: 'Vet school. Calves, dogs, a horse once. Goats I can do. Goats I understand.',
  },
  {
    npc: 'hollis', title: 'Hollis: the winding key', thing: 'brass winding key', zone: 2, stars: 4, shape: 'small', skill: 'promise',
    gain: 'Hollis can mend anything old.',
    ask: "There's a key I keep turning in my sleep. Brass, small, for winding something. Bring it, would you? I'd like to know what it winds.",
    back:
      'Clocks. I mended clocks, and anything else old enough to be worth the trouble. There was a camp once, against the outer wall, before any of this. The rest is still dark.',
  },
];

/** The 19 memories, in cast order (MEMORY_PEOPLE's). */
export const MEMORIES: readonly MemoryDef[] = Object.freeze(ROWS.map((r) => Object.freeze({ ...r, id: memoryId(r.npc) })));

const BY_NPC = new Map<MemoryNpc, MemoryDef>(MEMORIES.map((m) => [m.npc, m]));

export function memoryDef(npc: MemoryNpc): MemoryDef {
  const m = BY_NPC.get(npc);
  if (!m) throw new RangeError(`no memory for ${JSON.stringify(npc)}`);
  return m;
}

/** The landmark a memory lies by: its zone's slot `stars - 2`. */
export function landmarkOf(m: Pick<MemoryDef, 'zone' | 'stars'>): { slot: number; name: string } {
  const slot = m.stars - 2;
  return { slot, name: SECTORS[m.zone].landmarks[slot].name };
}

/** The card's objective: who, what, where, and to whom. */
export function memoryObjective(m: MemoryDef): string {
  const name = npcDef(m.npc).name;
  return `Find ${name}'s ${m.thing} near the ${landmarkOf(m).name} in zone ${SECTORS[m.zone].letter}, and bring it to ${name}.`;
}

/** The card's where. */
export function memoryWhere(m: MemoryDef): string {
  return `Zone ${SECTORS[m.zone].letter} · the ${landmarkOf(m).name}`;
}

/** Hollis's old camp: against the outer wall of zone F, in the rings past the outer landmarks. */
export const OLD_CAMP = { zone: 5, rings: [72, 76], thing: 'oilskin bundle', shape: 'bulky' } as const;
/** How far a fragment lies from its landmark, in Chebyshev cells. */
export const FRAGMENT_NEAR = [2, 4] as const;
/** Metres from a keepsake to pick it up. */
export const TAKE_REACH = 1.6;
/** Metres from its owner to give it. */
export const GIVE_REACH = 2.2;
/** A keepsake's use priority: the map tube's. */
export const KEEPSAKE_PRIORITY = 2;

/** The graph row for a memory: open once its person has asked, after the first run. */
function memoryRow(m: MemoryDef): MissionDef {
  return {
    id: m.id, kind: 'memory', chapter: m.npc === 'arlo' ? 3 : 2, beat: 8, title: m.title, objective: memoryObjective(m),
    stars: m.stars, where: { kind: 'zone', label: memoryWhere(m) }, when: null, outcomes: [],
    needs: ['firstrun', `flag:ask.${m.npc}`], opens: 'now', who: m.npc, reward: m.gain,
  };
}

/** Hollis's ending mission: the bundle at his old camp, from the morning after his memory comes back. */
const OLD_CAMP_DEF: MissionDef = {
  id: 'oldcamp', kind: 'request', chapter: 3, beat: 8, title: 'Hollis: the old camp',
  objective: 'Find what was left at the old camp against the outer wall of zone F, and bring it to Hollis.', stars: 4,
  where: { kind: 'zone', label: 'Zone F · against the outer wall' }, when: null, outcomes: [], needs: ['memhollis'],
  opens: 'morning', who: 'hollis', reward: 'What Hollis forgot',
};

/** The 19 memory rows, in cast order, then Hollis's old camp: missions.ts spreads them after the newcomer requests. */
export const MEMORY_DEFS: readonly MissionDef[] = Object.freeze([...MEMORIES.map(memoryRow), OLD_CAMP_DEF]);

/** The feat (spec 9.7): every memory brought back. Hidden; done in the give that brings back the nineteenth. */
export const EVERY_NAME_DEF: MissionDef = {
  id: 'everyname', kind: 'hidden', chapter: 2, beat: 8, title: 'Every name', objective: 'Bring back all nineteen memories.',
  stars: 5, where: { kind: 'anywhere', label: 'The maze' }, when: null, outcomes: [], needs: [], opens: 'now',
  hint: 'Everyone here lost something out there.',
};

// ---- where each fragment lies ----

type FragmentKey = MemoryNpc | 'oldcamp';

const placesByWorld = new WeakMap<World, ReadonlyMap<FragmentKey, number>>();

/** The cells of `zone` at a Chebyshev distance in [lo, hi] from `centre`, in cell order, that no site may stand in. */
function nearCells(centre: number, zone: number, lo: number, hi: number, barred: (c: number) => boolean): number[] {
  const [cx, cy] = cellXY(centre);
  const out: number[] = [];
  for (let y = Math.max(0, cy - hi); y <= Math.min(N - 1, cy + hi); y++) {
    for (let x = Math.max(0, cx - hi); x <= Math.min(N - 1, cx + hi); x++) {
      const d = Math.max(Math.abs(x - cx), Math.abs(y - cy));
      const c = y * N + x;
      if (d >= lo && d <= hi && SECTOR_OF_CELL[c] === zone && !barred(c)) out.push(c);
    }
  }
  return out;
}

/** Every fragment's place in `world` (and the camp's), worked out once: each picked by its own seeded draw, all distinct. */
function placesIn(world: World): ReadonlyMap<FragmentKey, number> {
  let places = placesByWorld.get(world);
  if (places) return places;
  const barred = barredCells(world);
  const taken = new Set<number>();
  const map = new Map<FragmentKey, number>();
  const pick = (key: FragmentKey, candidates: readonly number[]): void => {
    const free = candidates.filter((c) => !taken.has(c));
    if (free.length === 0) throw new RangeError(`nowhere for the ${key} fragment in world ${world.seed}`);
    const cell = rngFor(world.seed, 'memory', key).pick(free);
    taken.add(cell);
    map.set(key, cell);
  };
  for (const m of MEMORIES) {
    const { slot } = landmarkOf(m);
    const mark = world.landmarks.find((l) => l.zone === m.zone && l.slot === slot);
    if (!mark) throw new RangeError(`no landmark ${m.zone}/${slot} for the ${m.npc} fragment in world ${world.seed}`);
    let near = nearCells(mark.cell, m.zone, FRAGMENT_NEAR[0], FRAGMENT_NEAR[1], barred).filter((c) => !taken.has(c));
    if (near.length === 0) near = nearCells(mark.cell, m.zone, 1, 8, barred);
    pick(m.npc, near);
  }
  const [lo, hi] = OLD_CAMP.rings;
  const camp: number[] = [];
  for (let c = 0; c < CELL_COUNT; c++) {
    if (SECTOR_OF_CELL[c] !== OLD_CAMP.zone) continue;
    const r = ringDist(c);
    if (r >= lo && r <= hi && !barred(c)) camp.push(c);
  }
  pick('oldcamp', camp);
  places = map;
  placesByWorld.set(world, places);
  return places;
}

/** Where a fragment (or the camp's bundle) lies in `world`: fixed for the world, all 20 distinct. */
export function fragmentCell(world: World, key: MemoryNpc | 'oldcamp'): number {
  return placesIn(world).get(key)!;
}
