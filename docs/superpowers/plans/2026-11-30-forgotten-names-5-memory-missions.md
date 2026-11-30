# The Maze of Forgotten Names, stage 5: memory missions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give each of the 19 other people a memory to find and bring back.
- **The fragments are story props.** Each person's memory lies in the maze as one keepsake, near a landmark the card names. You pick it up with Use and give it to its owner with Use, as Ivo's map tube works. There is no general pick-up system.
- **19 memory missions as request cards.** A person asks you after a talk, once you are a wayfinder. Their card names who, what, where and what they will remember. At most three request cards are open at a time, and nobody asks while Mend fences is up.
- **Remembered skills.**
  - Lio, Bram, Cass, Kit, Fen and Pell remember a skill that a later stage turns into a system. Stage 5 records the memory and gives the gate those stages read (`remembers`).
  - Tamsin, Bram, Arlo, Juno and Tove get live perks now.
  - Everyone else makes a promise, shown in the People tab.
- **Hollis's mission.** Once Hollis has his memory back, he remembers an old camp. The bundle he left there is ending 12.
- **The Every name feat:** all 19 memories brought back.

The truck's driving (stage 9), the axes breaking things (stage 8), the climb, the tracking and Pell's path to the heart (stage 10) are later stages; they read `remembers`.

**Hot files this stage touches:** only `src/story/missions.ts` (Task 1: one import line and two spread rows). It touches none of `Game.ts`, `main.ts`, `menus.ts`, `config.ts`, `journal.ts` or `cast.ts`.

**Shared files it edits, in small hunks:**
- Task 1: `src/story/ids.ts`, `src/story/beat.ts`, `src/story/beats/index.ts`, `src/story/sites.ts` (one `export`), `src/game/storyHost.ts`, `src/game/story.ts` and `src/game/people.ts`;
- Task 3: `src/render/storyProps.ts`;
- Task 4: `src/people/tasks.ts`, `src/game/duties.ts` and `src/ui/peopleTab.ts`.

**Architecture:**
- **Pure, in `src/story`:**
  - `memories.ts`: the 19 memories as data (thing, zone, stars, shape, the lines, what each remembers), their graph rows, Hollis's old camp row, the Every name row, and where each fragment lies;
  - `beats/memories.ts`: asking, finding, giving back, Tove's straight way, and Every name;
  - `beats/oldcamp.ts`: Hollis's bundle, and ending 12;
  - `ids.ts`: the memory ids and `remembers`.
- **Pure, in `src/people`:** `perks.ts`, the live perks as numbers.
- **The run:**
  - `storyHost.ts` hands the beats the endings book;
  - `people.ts` and `story.ts` raise the `talkClosed` input, which the story rig already sends;
  - `duties.ts` scales the healer's tasks.
- **Render:** `storyProps.ts` draws the keepsake.
- **UI:** the People tab shows what each person remembers.

**Tech Stack:** TypeScript, Vite, vitest and Three.js 0.187. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-30-maze-of-forgotten-names-design.md`, sections:
- 5.4 (fragments);
- 6.2 (memory missions, remembered skills, perks);
- 6.3 (the cast: each person's outside life and skill);
- 9.5 (Mend fences stops new memory missions);
- 9.6 (request cards);
- 9.7 (Every name);
- 10.3 (ending 12).

Roadmap: `docs/superpowers/plans/2026-11-30-forgotten-names-roadmap.md`. It builds on stage 1 (`…-1-endings-spine.md`), stage 2 (`…-2-mission-graph.md`) and stage 3 (`…-3-new-world.md`): Hollis is the 19th cast row, `flag:` needs, the map tube's take-and-give pattern, and the story's `ending` cue. Start only once stage 3 has merged into the branch.

**Branch:** `feat/forgotten-names`, the master plan's one branch. Nothing is pushed until the master plan's end; never push to `main`.

**Execution method (owner, 2026-11-30; see the roadmap):**
- **Subagents, as fast as possible, in three waves.** Parallel lanes work in their own worktrees branched from `feat/forgotten-names`, and merge back in the order given.
  1. **Task 1** alone. It lays the shared ground:
     - the ids;
     - the memory table and its graph rows;
     - the fragments' places;
     - the use and prop kinds;
     - the book on the beats' context and the `talkClosed` input;
     - the two beat files, registered as stubs.
  2. **Tasks 2, 3, 4 and 5** in parallel. Merge order: 2, 3, 4, 5. Each edits only the files its own task lists, so none conflicts with another.
  3. **Task 6** last: the walk through every memory, and the stage's full gate.
- **The stages beside this one.** Stages 4 (Husks) and 8 (breakables) are built at the same time in their own lanes, merged in the order 4, 5, 8.
  - Before merging Task 1, rebase on the branch, and keep each hunk in `ids.ts`, `beat.ts` and `beats/index.ts` small.
  - If stage 4 has already added `book` to `StoryCtx`, keep theirs and drop Task 1's hunk. It is the same name and type.
  - Stage 8 reads `remembers(flags, 'bram')` and `remembers(flags, 'cass')` from `src/story/ids.ts` once this stage has merged.
- **Between merges,** suites outside a task's own list may fail. Each task runs only its own tests and `npm run typecheck`. The "watch it fail" step may be skipped for speed.
- **No review while building.** The stage ends with Task 6's `npm test && npm run typecheck && npm run build`.
- **There is no manual browser step.** The browser check moves to the master plan's end-to-end test.

## Global Constraints

- **Pure layers.** `src/core`, `src/people` and `src/story` stay pure (`tests/purity.test.ts`): no three, no DOM, and randomness only through `rngFor`.
- **Flags.** A flag is lower-case letters, digits and dots, at most 40 characters. `m.<id>` stays every mission's done flag. This stage's flags are:
  - `ask.<npc>`: they asked;
  - `held.<npc>` and `held.oldcamp`: picked up;
  - `m.mem<npc>`, `m.oldcamp` and `m.everyname`.
- **Saves.**
  - No `StorySave` field is added, and the save version stays 4. Everything this stage keeps is a flag.
  - An old save or a chapter start has none of these flags and opens no memory mission.
- **One source of truth (spec 9.4).** A memory card is a graph row, and the board, the pin and the Missions tab show it as they show any request.
- **The player reads English** (spec 12).
  - No retired word: stage 3's `RETIRED` scan.
  - No name or word `tests/ip-names.test.ts` bans, so no "keeper(s)", "glade", "homestead", "crank" or capitalised "The Box".
- **Secrets stay secret** (spec 6.3).
  - Nothing Hollis says, and no card about him, matches `/\b(guns?|rifle|bullets?|child|daughter|son|baby|wife|husband|partner|maker)\b/i`.
  - No line names Mara's real name, Sol's note, or what anyone's Husk holds.
- **Every new action works by tap or click.** Picking up and giving are story uses: Use (E), or a tap on the prompt. There are no new keys.
- **No new numbers in `config.ts`.** Each lives beside its code.
- **Hot files:** before editing one, run `git log -3 --oneline -- <file>`. If it has moved since the lane branched, rebase and keep each hunk small.
- **The repo is public.** No secrets, local paths or usernames in commits.
- **The review comes after the whole master plan,** not after each task.

## Review Focus

1. **A memory is never lost or doubled, and Every name fires once.**
   - A fragment picked up and not given is back in the maze after a reload.
   - A fragment given back can't be picked up again.
   - One Use gives one memory, to the nearest person it belongs to.
   - Every name fires on the step the 19th memory comes back, never from a save that already holds 19.
   - Test: Task 2.
2. **The board stays readable, and Mend fences holds.** No ask opens a fourth request card, and nobody asks while trust is low. Test: Task 2, and Task 6's walk (never more than three open request or memory missions).
3. **Ending 12 fires once and never repeats.**
   - Giving Hollis the bundle cues one ending 12 while 12 is not in the book.
   - With 12 in the book, `oldcamp` completes by itself on the step it opens, with no prop, use or cue.
   - Test: Task 5.
4. **Each fragment lies where its card says.**
   - It is in its zone, 2 to 4 cells from the landmark the card names, and never in a barred cell.
   - All 20 places are distinct, and the same seed gives the same places.
   - Test: Task 1.
5. **A perk acts only once its person remembers, and only where it says.** Test: Task 4 (stores and step counts) and Task 2 (Tove's straight way).

## Decisions (where the spec leaves a choice; Claude's calls)

**Ids and the graph**
1. **Ids.**
   - Memory missions are `mem<npc>` (`memtamsin`), in cast order.
   - Hollis's ending mission is `oldcamp`.
   - The feat is `everyname`.
   - Graph order: the main sixteen, the two newcomer requests, the 19 memories, `oldcamp`, then the five hidden missions.
2. **A memory mission opens once its person has asked** (`needs: ['firstrun', 'flag:ask.<npc>']`). So its card appears once it is started (spec 9.6), and never before the first run.

**Asking**
3. **A person asks on the step a talk with them closes,** when all of these hold:
   - the first run is done;
   - they are alive;
   - their trust is at level 1 ("Knows you") or more;
   - Mend fences is not up (`trustLow`);
   - fewer than three request or memory missions are open (`REQUESTS_SHOWN`).
4. **The game now raises `talkClosed` when any talk ends.** The story rig already sends it, and no beat read it before this stage.

**The fragments**
5. **Each fragment lies at one fixed cell for the world.**
   - The cell is 2–4 cells (Chebyshev) from its zone's landmark in the ring its stars name: ★★ inner, ★★★ middle, ★★★★ outer.
   - It is never in a barred cell.
   - All 20 places are distinct, so nothing about them is saved.
6. **Progress is flags.** A dawn save keeps them, and a reload puts back a fragment taken that day.
7. **Giving a memory back** marks the mission done, raises trust by `storyStep` (+10), and the person says what they remember. There is no new trust event.
8. **Where the pin points:**
   - a pinned memory card points at its landmark;
   - once Tove remembers, it points at the fragment itself;
   - while the fragment is carried, it points at its owner (or at the nearest gate from the maze).
9. **One keepsake prop, in four shapes** (small, long, flat, bulky), with a warm glow. That is not 20 models. Its text names the thing.

**Skills and perks**
10. **Skills.**
    - **The spec's six system skills are gates** (`remembers`), read by the stages that build them:
      - stage 8: Bram's and Cass's axes;
      - stage 9: Lio drives;
      - stage 10: Kit climbs, Fen tracks, and Pell's map shows a path.
    - **Live perks now:**
      - Tamsin: +1 meal a pot;
      - Bram: +2 logs a tree;
      - Arlo: +1 cloth a feeding;
      - Juno: the healer's tasks ×0.75;
      - Tove: a straight way to each fragment.
    - **The rest are promises:** text only, as today's hooks.
11. **Lio's driver memory** is `m.memlio`, read through `remembers(flags, 'lio')`. Nothing drives yet.

**Hollis and the feat**
12. **Hollis.**
    - His memory mission is like the others. His line on getting it back names an old camp.
    - Ending 12 is a separate request, `oldcamp`, which opens the morning after. Giving him its bundle cues ending 12.
    - Ending 12 is ordinary, so play goes on from the dawn before (10.1). The book then carries what he remembered: with 12 in the book, `oldcamp` completes by itself, now and in every later game.
13. **Every name fires in the give** that brings back the 19th memory. A chapter start or a loaded save never earns it.

**What this stage leaves**
14. **Chapter starts mark no memory mission done.** Every memory stays to be found, in any chapter.
15. **The six pages stay pages here.** Spec 5.4's first bullet, your six pages as your own memories, goes with chapter 3's whisperers and glyphs, which stage 6 rebuilds. Their hints and the whisperers' lines would have to be rewritten together, and a word swap now would contradict both.

## The memories (the copy every task reads)

`zone` is the zone's letter, which is `SECTORS` index A=0 … F=5. The landmark is `SECTORS[zone].landmarks[stars - 2].name`. Skill: S is system, P is perk, Pr is promise, and – is none.

| npc | title | thing | zone | ★ | landmark | shape | skill | gain |
|---|---|---|---|---|---|---|---|---|
| rook | Rook: the brass bell | small brass bell | A | 3 | broken bell | small | Pr | Rook can keep the peace when the base can't agree. |
| mara | Mara: the orange whistle | orange whistle | D | 4 | carved sun | small | Pr | Mara can read any path and lead a line through it. |
| ivo | Ivo: the postbag | canvas postbag | F | 2 | stone eye | bulky | Pr | Ivo knows the short ways through the maze. |
| cass | Cass: the scorched helmet | scorched yellow helmet | C | 3 | collapsed arch | bulky | S | Cass can take an axe to wooden gates and fences. |
| oren | Oren: the night torch | heavy black torch | A | 2 | fallen statue | long | Pr | Oren can hear a Husk's steps before anyone else. |
| pell | Pell: the brass compass | brass compass | D | 2 | standing stones | small | S | Pell's map can show a path. |
| juno | Juno: the fob watch | fob watch | C | 2 | carved sun | small | P | Healing work takes a quarter less effort. |
| bram | Bram: the felling wedge | iron felling wedge | E | 2 | dead tree | small | S | Every tree felled gives two more logs, and Bram's axe can cut through wood. |
| tamsin | Tamsin: the red sign | red shop sign | B | 2 | dry fountain | flat | P | Every pot makes one more meal. |
| ewan | Ewan: the spirit level | yellow spirit level | E | 3 | collapsed arch | long | Pr | Ewan can mend what breaks. |
| fen | Fen: the hazel crook | hazel crook | B | 3 | dead tree | long | S | Fen can read tracks, even a Husk's. |
| kit | Kit: the chalk bag | blue chalk bag | A | 4 | standing stones | small | S | Kit can climb what nobody else can. |
| sol | Sol: the paper kite | red paper kite | F | 2 | stone eye | flat | – | Nothing more comes back, and Sol is glad of it. |
| dace | Dace: the microphone | furred microphone | B | 4 | stone eye | long | Pr | Dace can hear what the maze is doing. |
| lio | Lio: the cap badge | enamel cap badge | D | 3 | dry fountain | small | S | Lio can drive, once there's something to drive. |
| wren | Wren: the pruning shears | pair of pruning shears | E | 4 | broken bell | long | Pr | Wren knows every root by sight. |
| tove | Tove: the delivery bag | delivery bag | F | 3 | fallen statue | bulky | P | Tove remembers where things are: the way leads straight to every memory still out there. |
| arlo | Arlo: the stethoscope | battered stethoscope | F | 4 | dry fountain | long | P | Feeding the goats gives one cloth of wool as well. |
| hollis | Hollis: the winding key | brass winding key | C | 4 | fallen statue | small | Pr | Hollis can mend anything old. |

**What they say.** Each person says `ask` when they ask, and `back` when you give the memory back.

| npc | ask | back |
|---|---|---|
| rook | There's a bell I hear in my sleep. Small, brass, the kind you ring by hand. If you see it out there, bring it to me. | A school. I rang this in the corridor every morning for years. I ran the place. That's where the patience comes from. |
| mara | There's a whistle I can almost hear. Orange, on a cord. Don't ask me why it matters. Bring it if you find it. | Mountains. People fell, and I went up after them. A whistle like this is how they found us in the fog. |
| ivo | I keep reaching for a strap on my shoulder that isn't there. A canvas bag, heavy with something. If it's out there, I'd like it back. | I carried the post. Same streets every morning, every door. I knew every short cut in town. |
| cass | I dreamed of a helmet. Yellow, scorched at the brim. It was mine, I think. Would you look for it? | I was a firefighter. Doors, smoke, the axe. I know how to go in when everyone else is coming out. |
| oren | You want to be useful? There's a torch out there. Black, heavy, rubber grip. It's mine. Don't make a thing of it. | Nights on the door. A torch, a flask, a radio. I never once slept on the job, and I won't start here. |
| pell | I've drawn a compass in the margin of every chart this week without meaning to. Brass, with a sight on the lid. Would you look? | Land. I surveyed it: fields, roads, the line of a river. That's why the walls make sense to me. They're only ground that won't keep still. |
| juno | I keep feeling for a watch pinned to my chest. A little one, hung upside down. If you find it, bring it to me. | A hospital. Nights in the emergency ward. I can dress a wound in half the time, now I remember how. |
| bram | There's a wedge out there. Iron, split at the top from the hammer. I'd know it anywhere. I don't know how I know. | Trees. I felled them for a living, big ones. You read where a trunk wants to fall, and you let it. |
| tamsin | I dream about a red sign. Painted letters, a crack down one corner. I think it hung over my door. Find it for me? | A café. Mine. Eight tables and a queue out the door at lunch. I fed half the street from one kitchen. |
| ewan | Daft, but I want a spirit level. Yellow, with a cracked bubble. There's one out there. I can feel it, like a draught. | Building sites. Scaffolds, mud, a mixer that never stopped. I put up walls for a living. Funny, given where we are. |
| fen | Bring me a crook if you see one. Hazel, worn smooth at the hook. Don't ask. | Hills. Sheep. Weather. I could read a track a day old and tell you what made it, and how fast it was going. |
| kit | My hands keep wanting chalk. There's a bag of it out there, blue, with a belt clip. Bring it back and I'll tell you why. | Climbing. I coached it. Walls, cliffs, a whole gym of people hanging off the ceiling. A wall is only a wall. |
| sol | There's a kite out there. Red paper. I'd like to see it, that's all. It doesn't have to mean anything. | A kite on a hill. Wind. Somebody laughing. That's all it brings back, and that's all right with me. |
| dace | There's a microphone out there. Grey fur over the head, so the wind can't get in. I've heard it in my sleep, if that makes sense. | Sound. I recorded it: rain, rooms, crowds, silence. That's why the maze is so loud to me. I never stopped listening. |
| lio | I caught myself saluting nobody this morning. There's a cap badge out there. Enamel, with a number on it. I'd like it back. | A bus. I drove the night bus, end to end, till the sun came up. Give me anything with wheels and I'll get it moving. |
| wren | My shears. I keep reaching for them. Old ones, red handles. They're out there somewhere. I know they are. | Gardens. I kept them for other people: roses, hedges, old walls. I know a root by its smell. That's what's wrong with this place. |
| tove | I keep reaching behind me for a bag. Square, on my back, with a lid. If it's out there, I'd love it back. | Deliveries. A bike, a bag, a hundred doors a day. I never once forgot an address, and I won't forget where anything is now. |
| arlo | Weird one. There's a stethoscope out there, I'm sure of it. Mine. Would you look? I've a feeling I was good with it. | Vet school. Calves, dogs, a horse once. Goats I can do. Goats I understand. |
| hollis | There's a key I keep turning in my sleep. Brass, small, for winding something. Bring it, would you? I'd like to know what it winds. | Clocks. I mended clocks, and anything else old enough to be worth the trouble. There was a camp once, against the outer wall, before any of this. The rest is still dark. |

**The words around them:**
- **A card's objective:** `` `Find ${name}'s ${thing} near the ${landmark} in zone ${letter}, and bring it to ${name}.` ``
- **A card's where:** `` `Zone ${letter} · the ${landmark}` ``
- **Toasts:**
  - the ask: `` `${name} asked for your help. It's on the board.` ``;
  - the find: `` `You found ${name}'s ${thing}. Take it back to the base.` ``;
  - the give: `` `${name} remembers. ${gain}` ``.
- **Prompts:** `` `Pick up the ${thing}` `` (verb `Pick up`) and `` `Give ${name} the ${thing}` `` (verb `Give`).
- **Hollis's old camp:**
  - the card: title `Hollis: the old camp`; objective `Find what was left at the old camp against the outer wall of zone F, and bring it to Hollis.`; where `Zone F · against the outer wall`; reward `What Hollis forgot`;
  - the thing: `oilskin bundle`;
  - `CAMP_TOAST`: `You found an oilskin bundle at the old camp. Take it back to the base.`;
  - `HOLLIS_KNOT`: `I tied this knot. I know I did. And I know what's in it.`
- **Every name:** objective `Bring back all nineteen memories.`; hint `Everyone here lost something out there.`

---

## Tasks

### Task 1: The foundation: memory ids, the table, the graph rows, the fragments' places and the shared hooks

**Files:**
- **Modify:**
  - `src/story/ids.ts`: the memory ids, `remembers`, `MISSION_IDS` and `STORY_PROPS`;
  - `src/story/beat.ts`: `StoryCtx.book` and four use kinds;
  - `src/story/missions.ts` (hot): one import and two spread rows;
  - `src/story/sites.ts`: export `barredCells`;
  - `src/story/beats/index.ts`: register the two stubs;
  - `src/game/storyHost.ts`: `buildCtx` passes the book;
  - `src/game/people.ts`: `onTalkClosed`;
  - `src/game/story.ts`: queue `talkClosed`.
- **Create:**
  - `src/story/memories.ts`;
  - `src/story/beats/memories.ts` and `src/story/beats/oldcamp.ts`, as stubs.
- **Test:**
  - create `tests/story/memories.test.ts`;
  - modify `tests/story/missions.test.ts`, `tests/story/ids.test.ts`, `tests/story/missionBoard.test.ts` (the hidden rows), `tests/story/beats.test.ts`, `tests/game/chapterStart.test.ts`, `tests/game/people.test.ts` and `tests/game/story.test.ts`.

**Interfaces:**
- **`ids.ts`:**
  ```ts
  /** Everyone with a memory mission (spec 6.2): the 19 others, in cast order. */
  export const MEMORY_PEOPLE = ['rook', 'mara', 'ivo', 'cass', 'oren', 'pell', 'juno', 'bram', 'tamsin', 'ewan', 'fen', 'kit', 'sol', 'dace', 'lio', 'wren', 'tove', 'arlo', 'hollis'] as const satisfies readonly NpcId[];
  export type MemoryNpc = (typeof MEMORY_PEOPLE)[number];
  export const MEMORY_IDS = ['memrook', 'memmara', 'memivo', 'memcass', 'memoren', 'mempell', 'memjuno', 'membram', 'memtamsin', 'memewan', 'memfen', 'memkit', 'memsol', 'memdace', 'memlio', 'memwren', 'memtove', 'memarlo', 'memhollis'] as const;
  export type MemoryId = (typeof MEMORY_IDS)[number];
  export const memoryId = (npc: MemoryNpc): MemoryId => `mem${npc}`;
  export const askFlag = (npc: MemoryNpc): string => `ask.${npc}`;
  export const heldFlag = (key: MemoryNpc | 'oldcamp'): string => `held.${key}`;
  /** Whether `npc` has their memory back: their memory mission is done. Stages 8, 9 and 10 gate their systems on it. */
  export function remembers(flags: Readonly<Record<string, number>>, npc: MemoryNpc): boolean;
  ```
  - `MISSION_IDS` becomes, in order:
    - `…, 'meettove', 'meetarlo'`;
    - then `...MEMORY_IDS, 'oldcamp'`;
    - then `'allnight', 'unseen', 'quickfeet', 'earlyout', 'everyname'`.
  - `STORY_PROPS` gains `'keepsake'`.
- **`beat.ts`:**
  - `StoryCtx` gains `book?: EndingsBook`. Beats read `c.book ?? {}`, so rigs that leave it out still compile.
  - `StoryUseKind` gains `'memoryTake' | 'memoryGive' | 'campTake' | 'campGive'`.
- **`memories.ts`:**
  ```ts
  export type KeepsakeShape = 'small' | 'long' | 'flat' | 'bulky';
  export type SkillKind = 'system' | 'perk' | 'promise' | 'none';
  export interface MemoryDef {
    npc: MemoryNpc; id: MemoryId; title: string; thing: string;
    /** SECTORS index, A = 0. */
    zone: number;
    stars: 2 | 3 | 4; shape: KeepsakeShape; ask: string; back: string; gain: string; skill: SkillKind;
  }
  export const MEMORIES: readonly MemoryDef[];            // the table above, in cast order
  export function memoryDef(npc: MemoryNpc): MemoryDef;
  export function landmarkOf(m: Pick<MemoryDef, 'zone' | 'stars'>): { slot: number; name: string }; // slot = stars - 2
  export function memoryObjective(m: MemoryDef): string;
  export function memoryWhere(m: MemoryDef): string;
  export const OLD_CAMP: { readonly zone: 5; readonly rings: readonly [72, 76]; readonly thing: 'oilskin bundle'; readonly shape: 'bulky' };
  export const FRAGMENT_NEAR: readonly [2, 4];            // Chebyshev cells from the landmark
  export const TAKE_REACH = 1.6;
  export const GIVE_REACH = 2.2;
  export const KEEPSAKE_PRIORITY = 2;                     // the map tube's
  export const MEMORY_DEFS: readonly MissionDef[];        // the 19 memory rows, then oldcamp
  export const EVERY_NAME_DEF: MissionDef;
  /** Where a fragment (or the camp's bundle) lies in `world`: fixed for the world, all 20 distinct. */
  export function fragmentCell(world: World, key: MemoryNpc | 'oldcamp'): number;
  ```
  - `memories.ts` imports only the `MissionDef` type from `missions.ts`. There is no runtime cycle.
- **`missions.ts`:**
  - `import { EVERY_NAME_DEF, MEMORY_DEFS } from './memories';`
  - `...MEMORY_DEFS,` goes right after the `meetarlo` row, and `EVERY_NAME_DEF,` after `earlyout`.
- **`sites.ts`:** `export function barredCells(world: World): (c: number) => boolean`, unchanged but exported.
- **`storyHost.ts`:** `buildCtx` adds `book: p.book()`.
- **`game/people.ts`:**
  - `PeopleSystem.onTalkClosed: ((npc: NpcId) => void) | null = null`;
  - its private `end()` calls it once with the partner, after the panel closes.
- **`game/story.ts`:** the constructor sets `people.onTalkClosed = (npc) => this.queue({ kind: 'talkClosed', npc })`.
- **Stubs:**
  - `memoriesBeat(): Beat` (id `'memories'`) and `oldCampBeat(): Beat` (id `'oldcamp'`), each with an empty `step`;
  - `makeBeats()` puts them after `...makeFinalBeats()` and before `...makeFeatBeats()`.

- [ ] **Step 1: Write the tests.**
  - **The ids:**
    - `MEMORY_PEOPLE` equals `CAST.map((d) => d.id)`;
    - `MEMORY_IDS` equals `MEMORY_PEOPLE.map(memoryId)`, and `memoryId('tamsin')` is `'memtamsin'`;
    - `askFlag('tamsin')` is `'ask.tamsin'`, and `heldFlag('oldcamp')` is `'held.oldcamp'`;
    - `remembers({}, 'lio')` is false, and `remembers({ 'm.memlio': 9 }, 'lio')` is true;
    - `MISSION_IDS` has 43 ids. `slice(18, 37)` equals `MEMORY_IDS`, `[37]` is `'oldcamp'`, and the last five are `['allnight', 'unseen', 'quickfeet', 'earlyout', 'everyname']`;
    - `STORY_PROPS` contains `'keepsake'`.
  - **The table:** `MEMORIES.map((m) => [m.npc, m.title, m.thing, 'ABCDEF'[m.zone], m.stars, m.shape, m.skill, m.gain, m.ask, m.back])` equals the two tables above, joined by npc. The skill letters are S `system`, P `perk`, Pr `promise` and – `none`.
    - `landmarkOf(memoryDef('tamsin'))` is `{ slot: 0, name: 'dry fountain' }`.
    - Every `ask`, `back` and `gain` is 8 to 200 characters, and none matches stage 3's `RETIRED`.
    - Hollis's `ask`, `back` and `gain` don't match the secret pattern in Global Constraints.
  - **The graph rows:**
    - `MISSIONS.filter((m) => m.kind === 'memory').map((m) => m.id)` equals `MEMORY_IDS`.
    - By position:
      - `slice(0, 16)` are `main`;
      - `slice(16, 18)` are `request`;
      - `slice(18, 37)` are `memory`;
      - `[37]` is `request`;
      - the last five are `hidden`.
    - `GRAPH.def('memtamsin')` equals:
      ```ts
      { id: 'memtamsin', kind: 'memory', chapter: 2, beat: 8, title: 'Tamsin: the red sign',
        objective: "Find Tamsin's red shop sign near the dry fountain in zone B, and bring it to Tamsin.", stars: 2,
        where: { kind: 'zone', label: 'Zone B · the dry fountain' }, when: null, outcomes: [], needs: ['firstrun', 'flag:ask.tamsin'],
        opens: 'now', who: 'tamsin', reward: 'Every pot makes one more meal.' }
      ```
    - `memarlo`'s chapter is 3, and every other memory's is 2.
    - `GRAPH.def('oldcamp')` equals:
      ```ts
      { id: 'oldcamp', kind: 'request', chapter: 3, beat: 8, title: 'Hollis: the old camp',
        objective: 'Find what was left at the old camp against the outer wall of zone F, and bring it to Hollis.', stars: 4,
        where: { kind: 'zone', label: 'Zone F · against the outer wall' }, when: null, outcomes: [], needs: ['memhollis'],
        opens: 'morning', who: 'hollis', reward: 'What Hollis forgot' }
      ```
    - `GRAPH.def('everyname')` is hidden, chapter 2, beat 8, ★5, titled `'Every name'`, with objective `'Bring back all nineteen memories.'`, hint `'Everyone here lost something out there.'`, where `{ kind: 'anywhere', label: 'The maze' }` and no needs.
  - **Status:**
    - with flags done through `firstrun` on day 3, `memtamsin` is `'locked'` on day 9;
    - with `ask.tamsin: 9` too, it is `'open'` on day 9;
    - with `ask.tamsin` but no `m.firstrun`, it is `'locked'`;
    - with `m.memhollis: 12`, `oldcamp` is `'locked'` on day 12 and `'open'` on 13.
  - **The fast walks** (stage 3's, both rescue outcomes) still reach `end`, and no memory mission is ever open in them, since nobody asked.
  - **The board:** with flags done through `firstrun` and `ask.rook`, `ask.mara`, `ask.ivo` and `ask.cass` set, `missionBoard(...).requests` has the ids `['memrook', 'memmara', 'memivo']`, and the first card's `who` is `'Rook'`.
  - **The Missions tab's hidden rows:** five now. `everyname` is last, as `{ id: 'everyname', title: '???', text: 'Everyone here lost something out there.', done: false }`.
  - **`fragmentCell`** (Review Focus 4). For seeds 1..5, with `w = createWorld(seed)`:
    - each memory's cell has `sectorOfCell` equal to its `zone`;
    - its Chebyshev distance from the cell of `w.landmarks.find((l) => l.zone === m.zone && l.slot === m.stars - 2)` lies in [2, 4];
    - `barredCells(w)` is false for every one of the 20 cells;
    - the camp's cell is in zone 5, with `ringDist` in [72, 76];
    - the 20 cells are distinct;
    - `fragmentCell(createWorld(3), 'tamsin')` equals the same call on a second world of seed 3.
  - **Chapter saves:** `chapterSave(n, 7)` for n = 1..4 holds no `m.everyname`, no `ask.*`, no `held.*` and no `m.mem*` flag.
  - **The beats:** `makeBeats().map((b) => b.id)` has `'memories'`, `'oldcamp'` and `'feats'` as its last three.
  - **The context** (`tests/game/story.test.ts`'s own setup):
    - `buildCtx(parts, story, 0).book` is the object `parts.book()` returns;
    - after a talk with Bram closes, the next step hands a spy beat (passed as the constructor's `beats`) the input `{ kind: 'talkClosed', npc: 'bram' }`, once.
  - **The talk's close** (`tests/game/people.test.ts`): closing a talk by its × and by its last reply each calls `onTalkClosed` once, with the partner's id.
- [ ] **Step 2: Implement.**
  - **`fragmentCell`** works out all 20 places once per world (a `WeakMap<World, Map<…, number>>`):
    - It walks `MEMORIES` in order, then the camp.
    - Each picks with `rngFor(world.seed, 'memory', key)` from its candidates, less the cells already taken.
    - **A memory's candidates:** cells of its zone, at a Chebyshev distance in `FRAGMENT_NEAR` from its landmark's cell (via `cellXY`), and not `barredCells(world)`. With none, the distance widens to [1, 8].
    - **The camp's candidates:** zone 5 cells with `ringDist` in `OLD_CAMP.rings`, not barred.
    - A key with no candidate at all throws a `RangeError`, since that is a bug.
  - **`MEMORY_DEFS`** builds each row from its `MemoryDef`:
    - `chapter`: 3 for Arlo, 2 for the rest;
    - `beat: 8`;
    - `where: { kind: 'zone', label: memoryWhere(m) }`;
    - `who: m.npc` and `reward: m.gain`.
- [ ] **Step 3: Run** `npx vitest run tests/story tests/game/chapterStart.test.ts tests/game/people.test.ts tests/game/story.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): the nineteen memory missions and Hollis's old camp as graph data, with where each fragment lies".

### Task 2: The memory beat: asking, finding, giving back, Tove's way, and Every name

**Files:**
- **Modify:** `src/story/beats/memories.ts` (fill in the stub).
- **Test:** create `tests/story/memoriesBeat.test.ts`. Build a partial `StoryCtx` the way `tests/story/whisper.test.ts` does, on `createWorld(1)`, with `book: {}`.

**Interfaces:**
```ts
/** The trust level a person asks at: "Knows you". */
export const ASK_LEVEL = 1;
export const askToast = (name: string): string => `${name} asked for your help. It's on the board.`;
export const foundToast = (name: string, thing: string): string => `You found ${name}'s ${thing}. Take it back to the base.`;
export const rememberToast = (name: string, gain: string): string => `${name} remembers. ${gain}`;
/** Whether `npc` would ask now: Decision 3. */
export function canAsk(c: StoryCtx, npc: MemoryNpc): boolean;
/** Picked up and not yet given back. */
export function carried(flags: Readonly<Record<string, number>>, npc: MemoryNpc): boolean;
export function memoriesBeat(): Beat;
```

**What `memoriesBeat()` does:**
- **Asking.** On a `talkClosed` input for an `npc` in `MEMORY_PEOPLE`, when `canAsk(c, npc)` holds:
  - it sets `ask.<npc>` to the day;
  - it pushes `{ kind: 'say', who: npc, text: m.ask }`, then `{ kind: 'toast', text: askToast(name) }`.
  - `canAsk` holds when:
    - there is no `ask.<npc>`;
    - `m.firstrun` is set;
    - `isAlive`;
    - `trustLevel(trust) >= ASK_LEVEL`;
    - `!trustLow(c.people)`;
    - fewer than `REQUESTS_SHOWN` of `openMissions(flags, day, c.book ?? {})` are `request` or `memory` missions.
- **The fragments.** For each open memory mission not `carried`:
  - **prop:** `{ id: 'keepsake', key: npc, state: m.shape, x, z, yaw: 0 }` at `cellCenter(fragmentCell(c.world, npc))`;
  - **use:** `{ use: 'memoryTake', x, z, reach: TAKE_REACH, priority: KEEPSAKE_PRIORITY, prompt: \`Pick up the ${thing}\`, verb: 'Pick up' }` there.
- **The giving.** For each `carried` memory whose person is on stage in `c.poses`, a use `{ use: 'memoryGive', x: pose.x, z: pose.z, reach: GIVE_REACH, priority: KEEPSAKE_PRIORITY, prompt: \`Give ${name} the ${thing}\`, verb: 'Give' }`.
- **Inputs:**
  - **`memoryTake`** takes the nearest open, uncarried fragment within `TAKE_REACH` of the player, if any. It sets `held.<npc>` and toasts `foundToast`.
  - **`memoryGive`** gives to the nearest on-stage person within `GIVE_REACH` whose memory is carried, if any:
    - `completeMission(c.people, memoryId(npc), day, undefined, c.book ?? {})`;
    - `applyTrust(c.people, npc, 'storyStep', day)`;
    - say `m.back` as `npc`, and toast `rememberToast(name, m.gain)`;
    - then, if every `MEMORY_IDS` mission is done, `completeMission(c.people, 'everyname', day)` and toast `featToast('Every name')`.
- **`hud`.** When `c.story.pin` is an open memory mission, a free target (no objective), made once per mission with `targetSlot(pin)`:
  - **carried:** `personTarget(c, npc, slot)`, or with none, `homeTarget(c.player.cell, slot)`;
  - **once Tove remembers:** the fragment's cell centre, labelled `` `${name}'s ${thing}` ``;
  - **otherwise:** the landmark's cell centre, labelled `` `the ${landmark}` ``.

- [ ] **Step 1: Write the tests.** Unless a test says otherwise, the rig is on day 10 at day-phase t 100, with `m.firstrun: 3` and Tamsin's trust at 30.
  - **Asking:**
    - `{ kind: 'talkClosed', npc: 'tamsin' }` sets `ask.tamsin` to 10. The cues are exactly `[{ kind: 'say', who: 'tamsin', text: memoryDef('tamsin').ask }, { kind: 'toast', text: "Tamsin asked for your help. It's on the board." }]`.
    - `missionStatus('memtamsin', flags, 10)` is then `'open'`.
    - A second close gives no cue.
  - **Nobody asks** (no `ask.tamsin` and no cue) when:
    - `m.firstrun` is unset;
    - Tamsin's trust is 24;
    - trust is low (`met.rook`, `met.bram` and `met.kit` at trust 5);
    - `ask.rook`, `ask.mara` and `ask.ivo` are set (three open);
    - `came.tove`, `ask.rook` and `ask.mara` are set (the newcomer's request makes three).

    Review Focus 2.
  - **The fragment.** With `ask.tamsin` set:
    - `props` is `[{ id: 'keepsake', key: 'tamsin', state: 'flat', x, z, yaw: 0 }]`, where `(x, z)` is `cellCenter(fragmentCell(world, 'tamsin'))`;
    - `uses` holds `{ use: 'memoryTake', x, z, reach: 1.6, priority: 2, prompt: 'Pick up the red shop sign', verb: 'Pick up' }`.
  - **Taking.** With the player at that centre, `memoryTake`:
    - sets `held.tamsin` to 10;
    - toasts exactly "You found Tamsin's red shop sign. Take it back to the base.";
    - leaves `props` and the take use empty.

    With the player 3 m off, the input does nothing.
  - **Giving.** With `held.tamsin` set and Tamsin on stage at (px, pz):
    - the uses hold `{ use: 'memoryGive', x: px, z: pz, reach: 2.2, priority: 2, prompt: 'Give Tamsin the red shop sign', verb: 'Give' }`.
    - With the player 1 m from her, the input:
      - sets `m.memtamsin` to 10 and raises her trust from 30 to 40;
      - gives the cues `[{ kind: 'say', who: 'tamsin', text: memoryDef('tamsin').back }, { kind: 'toast', text: 'Tamsin remembers. Every pot makes one more meal.' }]`;
      - makes `remembers(flags, 'tamsin')` true;
      - leaves no give use.
    - With her off stage there is no give use. With the player 3 m off, the input does nothing.
  - **The nearest gets it** (Review Focus 1): with Tamsin's and Juno's memories both carried, both on stage, and the player 1 m from Juno and 2 m from Tamsin, one `memoryGive` sets `m.memjuno` only.
  - **A reload** (Review Focus 1): a new beat over a copy of the flags from before the take (no `held.tamsin`) shows Tamsin's keepsake again. After the give, no memory use or prop for Tamsin comes back.
  - **Every name** (Review Focus 1):
    - with the other 18 `m.mem*` set and Tamsin's carried, the give sets `m.everyname` to 10 and toasts "Hidden mission: Every name" once. A further step toasts nothing more.
    - With all 19 set from the start, three steps set no `m.everyname`.
  - **The pin's way** (Review Focus 5), with `story.pin = 'memtamsin'` and the mission open:
    - not carried: `hud(c).target` is `{ x, z, label: 'the dry fountain', mission: 'memtamsin' }` at the landmark's cell centre (zone 1, slot 0);
    - with `m.memtove` set: it is at the fragment's cell centre, labelled "Tamsin's red shop sign";
    - carried, with Tamsin on stage in the Yard: it is at her pose, labelled `'Tamsin'`;
    - with `pin` null, or on a main mission: the beat gives no target.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/story/memoriesBeat.test.ts tests/story/beats.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): people ask for their memories after a talk; fragments are found in the maze and given back; Every name".

### Task 3: The keepsake, drawn

**Files:**
- **Modify:** `src/render/storyProps.ts`.
- **Test:** `tests/render/storyProps.test.ts`.

**Interfaces:**
- `Kind` gains `'keepsake'`.
- `LOOKS.keepsake = { small, long, flat, bulky }`. Every one has `glow: KEEPSAKE_GLOW`, where `const KEEPSAKE_GLOW = { size: 0.9, y: 0.3, color: 0xffd98a, opacity: 0.45 }`.
- **The parts,** each built round the origin on the floor:
  - **small:** a brass lump 0.16 × 0.1 × 0.12 m on a cloth 0.36 × 0.02 × 0.3 m;
  - **long:** a rod 0.8 m long and 0.03 m in radius, lying along x, with a darker grip at one end;
  - **flat:** a board 0.6 × 0.03 × 0.4 m, red-brown (0x8a3a2a), lying flat;
  - **bulky:** a canvas box 0.38 × 0.28 × 0.26 m (0x7a6a4a) with a strap over it.

- [ ] **Step 1: Write the tests.**
  - Four keepsakes with keys `'a'` to `'d'`, one of each shape, 3 m apart, show four bodies and four glows. Each stands where it is put, within 0.01 m.
  - Those four draw 8 times or fewer (the file's draw-cost helpers).
  - A keepsake in the state `'nope'` shows nothing.
  - The test "all props at once draw 12 times or fewer" is unchanged: `ALL` gets no keepsake.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/render/storyProps.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(render): the keepsake: a memory lying in the maze, in four shapes, with a warm glow".

### Task 4: Remembered skills: the perks, and the People tab

**Files:**
- **Create:** `src/people/perks.ts`.
- **Modify:**
  - `src/people/tasks.ts`: `DutyRunner.step` adds the perk's stores;
  - `src/game/duties.ts`: the scale a task starts at;
  - `src/ui/peopleTab.ts`: `PeopleRow.remembered` and its line on the card.
- **Test:**
  - create `tests/people/perks.test.ts`;
  - modify `tests/people/tasks.test.ts`, `tests/game/duties.test.ts` and `tests/ui/peopleTab.test.ts`.

**Interfaces:**
```ts
// src/people/perks.ts (pure). The live perks of spec 6.2, each acting once its person remembers (story/ids remembers).
export const PERK_GIVES: Readonly<Partial<Record<TaskId, { npc: MemoryNpc; gives: Partial<Stores> }>>> = {
  'cook.meal': { npc: 'tamsin', gives: { meals: 1 } },
  'wood.fell': { npc: 'bram', gives: { logs: 2 } },
  'herd.feed': { npc: 'arlo', gives: { cloth: 1 } },
};
/** Juno's: the healer's tasks take this much of their counts. */
export const HEAL_SCALE = 0.75;
export function perkGives(id: TaskId, flags: Readonly<Record<string, number>>): Partial<Stores>;
/** HEAL_SCALE for 'heal.herbs' and 'heal.bandage' once Juno remembers, else 1. */
export function perkScale(id: TaskId, flags: Readonly<Record<string, number>>): number;
```
- **`tasks.ts`:** at a task's end, `DutyRunner.step` adds `perkGives(def.id, st.story.flags)` to `def.gives`, capped at `MAX_STORE` as now.
- **`game/duties.ts`:** a task starts at `(special.ewan ? D.sharpTools : 1) * perkScale(id, st.story.flags)`.
- **`peopleTab.ts`:**
  - `PeopleRow` gains `remembered: string | null`. It is `memoryDef(id).gain` once `remembers(flags, id)`, else null.
  - `peopleCards` adds `div(doc, 'journal-person-special journal-person-memory', r.remembered)` after the special. It reuses the special's style, so there is no CSS.

- [ ] **Step 1: Write the tests.**
  - **`perkGives`:**
    - `('cook.meal', {})` is `{}`;
    - with `m.memtamsin` it is `{ meals: 1 }`;
    - `('wood.fell', { 'm.membram': 1 })` is `{ logs: 2 }`;
    - `('herd.feed', { 'm.memarlo': 1 })` is `{ cloth: 1 }`;
    - `('cook.meal', { 'm.membram': 1 })` is `{}`;
    - `('farm.harvest', <all 19 m.mem* set>)` is `{}`.
  - **`perkScale`:**
    - `('heal.bandage', {})` is 1;
    - with `m.memjuno` it is 0.75, and `('heal.herbs', …)` the same;
    - `('cook.meal', { 'm.memjuno': 1 })` is 1.
  - **`DutyRunner`**, each with the file's own way of finishing a task:
    - a finished `cook.meal` adds 4 meals, or 5 with `m.memtamsin`;
    - a finished `wood.fell` adds 4 logs, or 6 with `m.membram`;
    - a finished `herd.feed` adds no cloth, or 1 with `m.memarlo`.
  - **Duties** (Review Focus 5). With someone lying hurt and `m.memjuno` set, the bandage's first step asks for 75 (`Math.round(100 * 0.75)`). With `special.ewan` too, it asks for 56 (`Math.round(100 * 0.5625)`). Without either, it asks for 100.
  - **The People tab:**
    - every row in the file's existing `toEqual`s gains `remembered: null`;
    - with `m.memtamsin` set and Tamsin met, her row's `remembered` is `'Every pot makes one more meal.'`;
    - her card's `.journal-person-memory` reads the same.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/people/perks.test.ts tests/people/tasks.test.ts tests/game/duties.test.ts tests/ui/peopleTab.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(people): remembered skills: Tamsin's, Bram's, Arlo's and Juno's perks, and what each person remembers in the People tab".

### Task 5: Hollis's old camp, and ending 12

**Files:**
- **Modify:** `src/story/beats/oldcamp.ts` (fill in the stub).
- **Test:** create `tests/story/oldcamp.test.ts`, with Task 2's kind of rig.

**Interfaces:**
```ts
export const CAMP_TOAST = 'You found an oilskin bundle at the old camp. Take it back to the base.';
export const HOLLIS_KNOT = "I tied this knot. I know I did. And I know what's in it.";
export function oldCampBeat(): Beat;
```

**What `oldCampBeat()` does:**
- **The book carries it.** On any step where `oldcamp` is open and `hasEnding(c.book ?? {}, 12)`, it completes `oldcamp` and gives nothing else that step: no cue, prop or use.
- **While `oldcamp` is open and not held:**
  - the prop `{ id: 'keepsake', key: 'oldcamp', state: 'bulky', x, z, yaw: 0 }` at `cellCenter(fragmentCell(c.world, 'oldcamp'))`;
  - the use `campTake` there, with prompt `'Pick up the oilskin bundle'`, verb `'Pick up'`, reach `TAKE_REACH` and priority `KEEPSAKE_PRIORITY`.
- **While held, with Hollis on stage:** the use `campGive` at his pose, with prompt `'Give Hollis the oilskin bundle'`, verb `'Give'` and reach `GIVE_REACH`.
- **Inputs:**
  - **`campTake`,** within `TAKE_REACH`, sets `held.oldcamp` and toasts `CAMP_TOAST`.
  - **`campGive`,** within `GIVE_REACH` of Hollis:
    - completes `oldcamp`;
    - says `HOLLIS_KNOT` as `hollis`;
    - pushes `{ kind: 'ending', n: 12 }`. Stage 3's path fades to the card, records 12 in the book, and goes on from the dawn before.
- **`hud`,** when `c.story.pin` is `'oldcamp'` and it is open:
  - the camp's cell centre, labelled `'the old camp'`;
  - while held, Hollis (`personTarget`), or with none, `homeTarget`.

- [ ] **Step 1: Write the tests.**
  - **When it opens:**
    - With no `m.memhollis`, the beat shows nothing on any day.
    - With `m.memhollis: 12`:
      - on day 12 it shows nothing;
      - on day 13, `props` is the bulky keepsake keyed `'oldcamp'` at the camp's cell centre, and `uses` holds the take use exactly as above;
      - `missionBoard(...)` on day 13 has a request card `oldcamp` with `who: 'Hollis'` and `reward: 'What Hollis forgot'`.
  - **Taking:** `campTake` at the cell sets `held.oldcamp` to 13 and toasts `CAMP_TOAST`, and the prop goes.
  - **Giving** (Review Focus 3). With Hollis on stage and the player 1 m from him:
    - the uses hold `campGive`;
    - the input sets `m.oldcamp` to 13;
    - the cues are exactly `[{ kind: 'say', who: 'hollis', text: HOLLIS_KNOT }, { kind: 'ending', n: 12 }]`.
  - **The book carries it** (Review Focus 3). With `book: { 12: { firstDay: 5, times: 1 } }`, on day 13:
    - the first step sets `m.oldcamp` to 13 and gives no cue;
    - no step gives a prop or a use;
    - over five steps with every input (`campTake`, `campGive`), no `{ kind: 'ending', n: 12 }` comes.
  - **The pin:** with `pin: 'oldcamp'`, the target is the camp's cell centre, labelled `'the old camp'` with `mission: 'oldcamp'`. While held, it is Hollis.
  - **Secrets:** `CAMP_TOAST`, `HOLLIS_KNOT`, and the `oldcamp` card's title, objective, where and reward don't match the secret pattern in Global Constraints.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/story/oldcamp.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): Hollis's old camp: the bundle he tied is ending 12, and the book keeps what he remembered".

### Task 6: The walk through every memory, and the stage's gate

**Files:**
- **Create:** `tests/story/memoryWalk.test.ts`.
- **Modify:**
  - `tests/story/harness.ts`: `StoryRig` gains `book: EndingsBook = {}`, passed into the context it builds;
  - any suite the new beats move, as Step 3 says.

- [ ] **Step 1: Write the walk** on `StoryRig.continueFrom(1, chapterSave(4, 1))`. Everyone has come by then, and every trust is at least 25 (Review Focus 1 and 2).
  - **For each person in `MEMORY_PEOPLE` order:**
    - step 10 s frames until `r.canTalk(npc)` (at most one day of frames), then `r.talk(npc)` and step once;
    - `ask.<npc>` is then set;
    - `r.atCell(fragmentCell(r.world, npc))`, `r.use('memoryTake')`, and `held.<npc>` is set;
    - step until `r.canTalk(npc)`, stand the player 1 m from their pose in `r.staged`, `r.use('memoryGive')`, and `m.mem<npc>` is set.
  - **At every frame** of the walk, at most 3 of `openMissions(flags, r.day)` are `request` or `memory` missions.
  - **After the last:**
    - all 19 `remembers` are true;
    - `m.everyname` is set;
    - "Hidden mission: Every name" was toasted exactly once over the walk.
  - **The old camp.** Sleep to the next morning, and `oldcamp` is open. Keep `r.snapshot()`, then take the bundle at its cell and give it to Hollis. That step's cues hold `{ kind: 'ending', n: 12 }` exactly once.
  - **The book carries it.** `StoryRig.continueFrom(1, <that snapshot>)` with `book` set to `{ 12: { firstDay: r.day, times: 1 } }`:
    - after one step, `oldcamp` is done;
    - over the next day of frames, no `ending` cue comes.
- [ ] **Step 2: Run** `npx vitest run tests/story/memoryWalk.test.ts`. Expected: PASS.
- [ ] **Step 3: Run the stage's gate:** `npm test && npm run typecheck && npm run build`. Expected: all pass, including `tests/ip-names.test.ts` and `tests/purity.test.ts`, and the build writes `dist/`.
  - **Where a suite fails only because the new beats ask after talks or the graph grew, change the test's expectation, never the game.** For example:
    - an exact list of open missions in a played run;
    - a count of hidden missions;
    - the playthrough's `forks.length > MISSION_IDS.length / 2`, which becomes a comparison with the count of `main` missions.
  - Any other failure is a bug in this stage: fix it in its own file.
- [ ] **Step 4: Commit** with the message "test(story): a walk through all nineteen memories, Every name and ending 12; the stage's gate".

---

## Self-review notes

**Scope** (the stage 5 row of the roadmap):
- **Fragments as story props:** Tasks 1, 2 and 3.
- **19 memory missions as request cards:** Tasks 1 and 2.
- **Remembered skills and perks:** Tasks 2 (Tove) and 4.
- **Hollis's mission and ending 12:** Task 5.
- **Every name:** Task 2.

**Hand-offs to other stages:**
- **Stage 6:** spec 5.4's six pages as your own memories (Decision 15), with chapter 3's whisperers and glyph hints.
- **Stage 8:** the axes break wood once `remembers(flags, 'bram')` or `remembers(flags, 'cass')` holds. Ewan's repairs are stage 8's own.
- **Stage 9:** Lio drives once `remembers(flags, 'lio')` holds.
- **Stage 10:**
  - Kit's climb (ending 14) on `remembers(flags, 'kit')`;
  - Fen's tracking (ending 13) on `'fen'`;
  - Pell's path to the heart (ending 7) on `'pell'`;
  - ending 12's movie, which plays where stage 3's card path shows its card.

**Hot files:**
- Only `story/missions.ts` (Task 1), in one import and two spread rows.
- No task touches `Game.ts`, `main.ts`, `menus.ts`, `config.ts`, `journal.ts` or `cast.ts`.

**Types stay whole between waves.** Task 1 adds every union member (mission ids, use kinds, the prop id), the shared constants (`TAKE_REACH`, `GIVE_REACH`, `KEEPSAKE_PRIORITY`), `fragmentCell` and the stub beats, so each lane of wave 2 compiles on its own:
- the `talkClosed` input is raised by Task 1 and read by Task 2;
- `remembers` is defined by Task 1 and read by Tasks 2 and 4;
- the `ending` cue is pushed by Task 5 and carried out by stage 3's path.

**Old saves and chapter starts** carry none of this stage's flags. So no memory mission opens until someone asks, and nothing needs migrating.
