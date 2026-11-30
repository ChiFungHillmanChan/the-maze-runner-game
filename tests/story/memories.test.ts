import { describe, expect, test } from 'vitest';
import { cellXY } from '../../src/core/grid';
import { ringDist, sectorOfCell } from '../../src/core/sectors';
import { createWorld, type World } from '../../src/core/world';
import { BREAK_RULES } from '../../src/people/breakables';
import { newPeople } from '../../src/people/state';
import { MEMORY_IDS, MEMORY_PEOPLE, mission, type MissionId } from '../../src/story/ids';
import {
  EVERY_NAME_DEF, FRAGMENT_NEAR, GIVE_REACH, KEEPSAKE_PRIORITY, landmarkOf, MEMORIES, MEMORY_DEFS, memoryDef, OLD_CAMP, TAKE_REACH,
  fragmentCell, type MemoryDef,
} from '../../src/story/memories';
import { completeMission, GRAPH, MISSIONS, missionStatus, openMissions } from '../../src/story/missions';
import { barredCells } from '../../src/story/sites';

// Stage 5, Task 1: the memory table, its graph rows, Hollis's old camp, Every name, and where each fragment lies.

/** Stage 3's scan of retired words (tests/ip-names.test.ts RETIRED), copied: a player never reads them. */
const RETIRED = /(?<![-./_\w$])(runners?|cages?|shiftwall)(?![-/_\w]|\.\w)|three rules/i;
/** Global Constraints: nothing about Hollis gives his secret away. */
const SECRET = /\b(guns?|rifle|bullets?|child|daughter|son|baby|wife|husband|partner|maker)\b/i;

const SKILL = { S: 'system', P: 'perk', Pr: 'promise', '–': 'none' } as const;

// npc: title, thing, zone, stars, shape, skill, gain (the plan's first table)
const TABLE: [string, string, string, string, number, string, keyof typeof SKILL, string][] = [
  ['rook', 'Rook: the brass bell', 'small brass bell', 'A', 3, 'small', 'Pr', "Rook can keep the peace when the base can't agree."],
  ['mara', 'Mara: the orange whistle', 'orange whistle', 'D', 4, 'small', 'Pr', 'Mara can read any path and lead a line through it.'],
  ['ivo', 'Ivo: the postbag', 'canvas postbag', 'F', 2, 'bulky', 'Pr', 'Ivo knows the short ways through the maze.'],
  ['cass', 'Cass: the scorched helmet', 'scorched yellow helmet', 'C', 3, 'bulky', 'S', 'Cass can take an axe to wooden gates and fences.'],
  ['oren', 'Oren: the night torch', 'heavy black torch', 'A', 2, 'long', 'Pr', "Oren can hear a Husk's steps before anyone else."],
  ['pell', 'Pell: the brass compass', 'brass compass', 'D', 2, 'small', 'S', "Pell's map can show a path."],
  ['juno', 'Juno: the fob watch', 'fob watch', 'C', 2, 'small', 'P', 'Healing work takes a quarter less effort.'],
  ['bram', 'Bram: the felling wedge', 'iron felling wedge', 'E', 2, 'small', 'S', "Every tree felled gives two more logs, and Bram's axe can break wooden gates and fences."],
  ['tamsin', 'Tamsin: the red sign', 'red shop sign', 'B', 2, 'flat', 'P', 'Every pot makes one more meal.'],
  ['ewan', 'Ewan: the spirit level', 'yellow spirit level', 'E', 3, 'long', 'Pr', 'Ewan can mend what breaks.'],
  ['fen', 'Fen: the hazel crook', 'hazel crook', 'B', 3, 'long', 'S', "Fen can read tracks, even a Husk's."],
  ['kit', 'Kit: the chalk bag', 'blue chalk bag', 'A', 4, 'small', 'S', 'Kit can climb what nobody else can.'],
  ['sol', 'Sol: the paper kite', 'red paper kite', 'F', 2, 'flat', '–', 'Nothing more comes back, and Sol is glad of it.'],
  ['dace', 'Dace: the microphone', 'furred microphone', 'B', 4, 'long', 'Pr', 'Dace can hear what the maze is doing.'],
  ['lio', 'Lio: the cap badge', 'enamel cap badge', 'D', 3, 'small', 'S', "Lio can drive, once there's something to drive."],
  ['wren', 'Wren: the pruning shears', 'pair of pruning shears', 'E', 4, 'long', 'Pr', 'Wren knows every root by sight.'],
  ['tove', 'Tove: the delivery bag', 'delivery bag', 'F', 3, 'bulky', 'P', 'Tove remembers where things are: the way leads straight to every memory still out there.'],
  ['arlo', 'Arlo: the stethoscope', 'battered stethoscope', 'F', 4, 'long', 'P', 'Feeding the goats gives one cloth of wool as well.'],
  ['hollis', 'Hollis: the winding key', 'brass winding key', 'C', 4, 'small', 'Pr', 'Hollis can mend anything old.'],
];

// npc: ask, back (the plan's second table)
const SAYS: Record<string, [string, string]> = {
  rook: ["There's a bell I hear in my sleep. Small, brass, the kind you ring by hand. If you see it out there, bring it to me.", "A school. I rang this in the corridor every morning for years. I ran the place. That's where the patience comes from."],
  mara: ["There's a whistle I can almost hear. Orange, on a cord. Don't ask me why it matters. Bring it if you find it.", 'Mountains. People fell, and I went up after them. A whistle like this is how they found us in the fog.'],
  ivo: ["I keep reaching for a strap on my shoulder that isn't there. A canvas bag, heavy with something. If it's out there, I'd like it back.", 'I carried the post. Same streets every morning, every door. I knew every short cut in town.'],
  cass: ['I dreamed of a helmet. Yellow, scorched at the brim. It was mine, I think. Would you look for it?', 'I was a firefighter. Doors, smoke, the axe. I know how to go in when everyone else is coming out.'],
  oren: ["You want to be useful? There's a torch out there. Black, heavy, rubber grip. It's mine. Don't make a thing of it.", "Nights on the door. A torch, a flask, a radio. I never once slept on the job, and I won't start here."],
  pell: ["I've drawn a compass in the margin of every chart this week without meaning to. Brass, with a sight on the lid. Would you look?", "Land. I surveyed it: fields, roads, the line of a river. That's why the walls make sense to me. They're only ground that won't keep still."],
  juno: ['I keep feeling for a watch pinned to my chest. A little one, hung upside down. If you find it, bring it to me.', 'A hospital. Nights in the emergency ward. I can dress a wound in half the time, now I remember how.'],
  bram: ["There's a wedge out there. Iron, split at the top from the hammer. I'd know it anywhere. I don't know how I know.", 'Trees. I felled them for a living, big ones. You read where a trunk wants to fall, and you let it.'],
  tamsin: ['I dream about a red sign. Painted letters, a crack down one corner. I think it hung over my door. Find it for me?', 'A café. Mine. Eight tables and a queue out the door at lunch. I fed half the street from one kitchen.'],
  ewan: ["Daft, but I want a spirit level. Yellow, with a cracked bubble. There's one out there. I can feel it, like a draught.", 'Building sites. Scaffolds, mud, a mixer that never stopped. I put up walls for a living. Funny, given where we are.'],
  fen: ["Bring me a crook if you see one. Hazel, worn smooth at the hook. Don't ask.", 'Hills. Sheep. Weather. I could read a track a day old and tell you what made it, and how fast it was going.'],
  kit: ["My hands keep wanting chalk. There's a bag of it out there, blue, with a belt clip. Bring it back and I'll tell you why.", 'Climbing. I coached it. Walls, cliffs, a whole gym of people hanging off the ceiling. A wall is only a wall.'],
  sol: ["There's a kite out there. Red paper. I'd like to see it, that's all. It doesn't have to mean anything.", "A kite on a hill. Wind. Somebody laughing. That's all it brings back, and that's all right with me."],
  dace: ["There's a microphone out there. Grey fur over the head, so the wind can't get in. I've heard it in my sleep, if that makes sense.", "Sound. I recorded it: rain, rooms, crowds, silence. That's why the maze is so loud to me. I never stopped listening."],
  lio: ["I caught myself saluting nobody this morning. There's a cap badge out there. Enamel, with a number on it. I'd like it back.", "A bus. I drove the night bus, end to end, till the sun came up. Give me anything with wheels and I'll get it moving."],
  wren: ["My shears. I keep reaching for them. Old ones, red handles. They're out there somewhere. I know they are.", "Gardens. I kept them for other people: roses, hedges, old walls. I know a root by its smell. That's what's wrong with this place."],
  tove: ["I keep reaching behind me for a bag. Square, on my back, with a lid. If it's out there, I'd love it back.", "Deliveries. A bike, a bag, a hundred doors a day. I never once forgot an address, and I won't forget where anything is now."],
  arlo: ["Weird one. There's a stethoscope out there, I'm sure of it. Mine. Would you look? I've a feeling I was good with it.", 'Vet school. Calves, dogs, a horse once. Goats I can do. Goats I understand.'],
  hollis: ["There's a key I keep turning in my sleep. Brass, small, for winding something. Bring it, would you? I'd like to know what it winds.", 'Clocks. I mended clocks, and anything else old enough to be worth the trouble. There was a camp once, against the outer wall, before any of this. The rest is still dark.'],
};

/** Flags with every mission in `ids` done on `day`. */
const done = (day: number, ...ids: MissionId[]): Record<string, number> => Object.fromEntries(ids.map((id) => [mission(id), day]));
/** Every main mission through the first run, done on `day`. */
const throughFirstRun = (day: number): Record<string, number> =>
  done(day, 'trailer', 'arrival', 'night1', 'place', 'test', 'firstrun');

describe('the table', () => {
  test('the memories are the plan\'s two tables, joined by npc, in cast order', () => {
    expect(MEMORIES.map((m) => [m.npc, m.title, m.thing, 'ABCDEF'[m.zone], m.stars, m.shape, m.skill, m.gain, m.ask, m.back])).toEqual(
      TABLE.map(([npc, title, thing, zone, stars, shape, skill, gain]) => [npc, title, thing, zone, stars, shape, SKILL[skill], gain, ...SAYS[npc]]),
    );
    expect(MEMORIES.map((m) => m.npc)).toEqual([...MEMORY_PEOPLE]);
    expect(MEMORIES.map((m) => m.id)).toEqual([...MEMORY_IDS]);
    expect(memoryDef('juno').thing).toBe('fob watch');
  });

  test('each landmark is the one the card names', () => {
    expect(landmarkOf(memoryDef('tamsin'))).toEqual({ slot: 0, name: 'dry fountain' });
    expect(landmarkOf(memoryDef('mara'))).toEqual({ slot: 2, name: 'carved sun' });
    expect(landmarkOf(memoryDef('hollis'))).toEqual({ slot: 2, name: 'fallen statue' });
  });

  test('every line is 8 to 200 characters, no retired word, and nothing of Hollis\'s gives his secret away', () => {
    for (const m of MEMORIES) {
      for (const text of [m.ask, m.back, m.gain]) {
        expect(text.length, text).toBeGreaterThanOrEqual(8);
        expect(text.length, text).toBeLessThanOrEqual(200);
        expect(text, text).not.toMatch(RETIRED);
      }
    }
    const hollis = memoryDef('hollis');
    for (const text of [hollis.ask, hollis.back, hollis.gain, hollis.title, hollis.thing]) expect(text, text).not.toMatch(SECRET);
    const camp = GRAPH.def('oldcamp');
    for (const text of [camp.title, camp.objective, camp.where.label, camp.reward!, OLD_CAMP.thing]) expect(text, text).not.toMatch(SECRET);
  });

  test('the shared numbers', () => {
    expect([...FRAGMENT_NEAR]).toEqual([2, 4]);
    expect([TAKE_REACH, GIVE_REACH, KEEPSAKE_PRIORITY]).toEqual([1.6, 2.2, 2]);
    expect(OLD_CAMP).toEqual({ zone: 5, rings: [72, 76], thing: 'oilskin bundle', shape: 'bulky' });
  });
});

describe('the graph rows', () => {
  test('the memory rows, in place: after the newcomer requests, the false name and giving it back, then the old camp, then the hidden five', () => {
    expect(MISSIONS.filter((m) => m.kind === 'memory').map((m) => m.id)).toEqual([...MEMORY_IDS]);
    expect(MISSIONS.slice(0, 17).every((m) => m.kind === 'main')).toBe(true);
    expect(MISSIONS.slice(17, 21).map((m) => m.kind)).toEqual(['request', 'request', 'request', 'request']);
    expect(MISSIONS.slice(21, 40).every((m) => m.kind === 'memory')).toBe(true);
    expect(MISSIONS[40]).toMatchObject({ id: 'oldcamp', kind: 'request' });
    expect(MISSIONS.slice(-5).every((m) => m.kind === 'hidden')).toBe(true);
    expect(MEMORY_DEFS.map((m) => m.id)).toEqual([...MEMORY_IDS, 'oldcamp']);
    expect(MISSIONS.at(-1)).toBe(EVERY_NAME_DEF);
  });

  test("Tamsin's card", () => {
    expect(GRAPH.def('memtamsin')).toEqual({
      id: 'memtamsin', kind: 'memory', chapter: 2, beat: 8, title: 'Tamsin: the red sign',
      objective: "Find Tamsin's red shop sign near the dry fountain in zone B, and bring it to Tamsin.", stars: 2,
      where: { kind: 'zone', label: 'Zone B · the dry fountain' }, when: null, outcomes: [], needs: ['firstrun', 'flag:ask.tamsin'],
      opens: 'now', who: 'tamsin', reward: 'Every pot makes one more meal.',
    });
  });

  test("Arlo's is chapter 3, every other memory's chapter 2", () => {
    for (const m of MEMORIES) expect(GRAPH.def(m.id).chapter, m.npc).toBe(m.npc === 'arlo' ? 3 : 2);
  });

  test("Hollis's old camp", () => {
    expect(GRAPH.def('oldcamp')).toEqual({
      id: 'oldcamp', kind: 'request', chapter: 3, beat: 8, title: 'Hollis: the old camp',
      objective: 'Find what was left at the old camp against the outer wall of zone F, and bring it to Hollis.', stars: 4,
      where: { kind: 'zone', label: 'Zone F · against the outer wall' }, when: null, outcomes: [], needs: ['memhollis'],
      opens: 'morning', who: 'hollis', reward: 'What Hollis forgot',
    });
  });

  test('Every name', () => {
    expect(GRAPH.def('everyname')).toEqual({
      id: 'everyname', kind: 'hidden', chapter: 2, beat: 8, title: 'Every name', objective: 'Bring back all nineteen memories.',
      stars: 5, where: { kind: 'anywhere', label: 'The maze' }, when: null, outcomes: [], needs: [], opens: 'now',
      hint: 'Everyone here lost something out there.',
    });
  });
});

describe('status', () => {
  test('a memory opens once its person has asked, after the first run', () => {
    const flags = throughFirstRun(3);
    expect(missionStatus('memtamsin', flags, 9)).toBe('locked');
    expect(missionStatus('memtamsin', { ...flags, 'ask.tamsin': 9 }, 9)).toBe('open');
    expect(missionStatus('memtamsin', { ...done(3, 'trailer', 'arrival', 'night1', 'place', 'test'), 'ask.tamsin': 9 }, 9)).toBe('locked');
  });

  test('the old camp opens the morning after Hollis remembers', () => {
    const flags = { ...throughFirstRun(3), 'ask.hollis': 10, 'm.memhollis': 12 };
    expect(missionStatus('oldcamp', flags, 12)).toBe('locked');
    expect(missionStatus('oldcamp', flags, 13)).toBe('open');
    expect(missionStatus('oldcamp', throughFirstRun(3), 40)).toBe('locked');
  });

  for (const outcome of ['home', 'hurt'] as const) {
    test(`the fast walk still reaches the end, with no memory mission ever open (rescue ${outcome})`, () => {
      const st = newPeople();
      const flags = st.story.flags;
      for (let day = 1; day <= 20; day++) {
        for (let open = openMissions(flags, day); open.length > 0; open = openMissions(flags, day)) {
          for (const id of open) {
            expect(GRAPH.def(id).kind, `${id} on day ${day}`).not.toBe('memory');
            expect(id).not.toBe('oldcamp');
            expect(completeMission(st, id, day, id === 'rescue' ? outcome : id === 'whisper' ? 'trust' : undefined), id).toBe(true);
          }
        }
      }
      expect(flags[mission('end')]).toBe(8); // stage 6's box adds a morning
      for (const id of [...MEMORY_IDS, 'oldcamp', 'everyname'] as const) expect(flags[mission(id)], id).toBeUndefined();
    });
  }
});

describe('fragmentCell (Review Focus 4)', () => {
  const chebyshev = (a: number, b: number): number => {
    const [ax, ay] = cellXY(a), [bx, by] = cellXY(b);
    return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
  };
  const landmarkCell = (w: World, m: MemoryDef): number => w.landmarks.find((l) => l.zone === m.zone && l.slot === m.stars - 2)!.cell;

  for (let seed = 1; seed <= 5; seed++) {
    test(`seed ${seed}: each fragment in its zone, 2 to 4 cells from its landmark, never barred; the camp in F's outer rings; all distinct`, () => {
      const w = createWorld(seed);
      const barred = barredCells(w);
      const cells: number[] = [];
      for (const m of MEMORIES) {
        const c = fragmentCell(w, m.npc);
        cells.push(c);
        expect(sectorOfCell(c), m.npc).toBe(m.zone);
        const d = chebyshev(c, landmarkCell(w, m));
        expect(d, m.npc).toBeGreaterThanOrEqual(FRAGMENT_NEAR[0]);
        expect(d, m.npc).toBeLessThanOrEqual(FRAGMENT_NEAR[1]);
        expect(barred(c), m.npc).toBe(false);
      }
      const camp = fragmentCell(w, 'oldcamp');
      cells.push(camp);
      expect(sectorOfCell(camp)).toBe(5);
      expect(ringDist(camp)).toBeGreaterThanOrEqual(72);
      expect(ringDist(camp)).toBeLessThanOrEqual(76);
      expect(barred(camp)).toBe(false);
      expect(new Set(cells).size).toBe(20);
    });
  }

  test('the same seed gives the same places', () => {
    expect(fragmentCell(createWorld(3), 'tamsin')).toBe(fragmentCell(createWorld(3), 'tamsin'));
    expect(fragmentCell(createWorld(3), 'oldcamp')).toBe(fragmentCell(createWorld(3), 'oldcamp'));
  });
});

test("an axe-holder's card promises only what an axe breaks: gates and fences, never wood of any kind, a root wall or a door", () => {
  // What the cards may name, and what they may not (people/breakables): a root wall only burns, and no axe breaks into a home.
  expect([BREAK_RULES.gate.axe, BREAK_RULES.fence.axe]).toEqual([true, true]);
  expect([BREAK_RULES.root.axe, BREAK_RULES.house.axe]).toEqual([false, false]);
  for (const npc of ['bram', 'cass'] as const) {
    const { gain } = memoryDef(npc);
    expect(gain, npc).toMatch(/wooden gates and fences\.$/);
    expect(gain, npc).not.toMatch(/through wood|\broots?\b|\bwalls?\b|\bdoors?\b|\bhouses?\b|\banything\b/i);
  }
});
