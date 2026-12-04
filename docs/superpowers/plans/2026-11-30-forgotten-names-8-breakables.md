# The Maze of Forgotten Names, stage 8: breakables Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Some things in the world can be broken.
- **What breaks:**
  - In the base, the pen's wooden gate, its two front fences, and the door of every house: eleven houses, so fourteen pieces.
  - In the maze, the latest swallowed wreck.
  - The big stone walls never break.
- **How a break looks:** each piece swaps from its intact look to a broken one, or a burnt one, and throws a short burst of chips. There is no physics.
- **What breaks a piece:**
  - you, by striking it with E or Use;
  - Bram's and Cass's axes, once they remember them;
  - fire from the firebrand you carry;
  - the truck, through a hook that stage 9 calls.
- **What a break costs:**
  - In the base, the people whose place it is lose trust, and anyone who sees you lose trust too.
  - Ewan mends one piece each dawn, for a log.
  - A broken wreck gives salvage to the stores.
- **Saves:** what is broken is kept in the save.

Root walls are stage 6's, and driving the truck is stage 9's.

**Architecture:**
- **Pure, in `src/people`:**
  - `breakables.ts`: the fourteen base pieces, their rules, owners, anchors and boxes, and their broken state as flags.
  - `breakRules.ts`:
    - strikes, and who sees you;
    - the trust cost and its toasts;
    - who can swing an axe;
    - what a ram hits;
    - Ewan's mend.
- **Pure, in `src/story`:** `wreckSite.ts` places the latest wreck, gives its look and adds its salvage.
- **Render, in `src/render`:**
  - `breakables.ts`: the pieces' looks, drawn on the base's own materials in a layer of their own.
  - `debris.ts`: one pooled, instanced burst of chips.
  - `breakFire.ts`: one trimmed copy of the base's fire, with no light.
  - `base/yard.ts` gives up the pen's gate and front rails to that layer, and `base/houses.ts` says where each door is.
- **The run, in `src/game`:**
  - `breaks.ts`, a `RunSystem`: uses, strikes, the axe job, the burn, Ewan at work, and the dawn's mend.
  - `ram` and `ignite` are the hooks for stages 9 and 6.
  - A new staging layer, `work`, sits under the story's and the scene's.
  - `Game.ts` builds the system.

**Tech Stack:** TypeScript, Vite, vitest and Three.js 0.187, with no new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-30-maze-of-forgotten-names-design.md`, sections:
- 11.1 (what breaks, how, what breaks it, and the cost);
- 6.2 and 6.3 (Bram and Cass break wood, and Ewan builds and repairs);
- 2 and 17 (never burn weak machines);
- 14 #18 (Claude's call on how breaking works).

Roadmap: `docs/superpowers/plans/2026-11-30-forgotten-names-roadmap.md`. It builds on stage 3 (`…-3-new-world.md`): wrecks bring the stores (`people/wrecks.ts`), Hollis is cast, `arrived()` and `cellsOut()` exist, and the player reads "wayfinder".

**Branch:** `feat/forgotten-names`, the master plan's one branch. Nothing is pushed until the master plan's end; never push to `main`.

**Hot files this stage touches:**
- `src/config.ts`: Task 1 only, one key, `TRUST.smash`.
- `src/game/Game.ts`: Task 7 only, which builds the system and exposes `Game.breaks`.
- **Untouched:** `main.ts`, `menus.ts`, `journal.ts`, `cast.ts`, `story/missions.ts` and `styles.css`.

**Execution method (owner, 2026-11-30; see the roadmap):**
- **Where this stage runs:** wave 4 of the master plan, at the same time as stages 4 and 5. Its lanes branch from `feat/forgotten-names` once stage 3 has merged. The stage merges after stages 4 and 5 (order 4, 5, 8).
- **Subagents, as fast as possible, in four waves.** Each lane works in its own worktree, branched from `feat/forgotten-names`, and merges back in the order given.
  1. **Task 1** alone. It lays the shared ground, so every later lane compiles on its own:
     - the pieces;
     - `BreakLook`;
     - the `break` use;
     - the `smash` trust event;
     - the `work` staging layer.
  2. **Tasks 2, 3, 4 and 5** in parallel. Merge order: 2, 3, 4, 5.
  3. **Task 6:** the run system. It needs 2, 3 and 4.
  4. **Task 7** last: the wiring into `Game.ts`, and the full gate. It is built only after stages 4 and 5 have merged into `feat/forgotten-names`, because it imports stage 5's `remembers`. So it is the stage's merge: it merges Tasks 1–6 onto that branch, resolves the conflicts listed below, then wires `Game.ts`.
- **Hot files, one owner each:** `config.ts` is Task 1's, and `Game.ts` is Task 7's.
- **Shared files outside the hot list,** each edited by one task, in small hunks:
  - Task 1: `people/state.ts` (the `TrustEvent` union), `game/interact.ts`, `game/gameUi.ts` and `game/people.ts`.
  - Task 2: `render/base/yard.ts`, `render/base/houses.ts` and `tests/render/base/yard.test.ts`.
  - Task 4: `story/sites.ts`, adding the one word `export`.
  - Task 5: `people/lines/ewan.ts`.
- **Where stages 4 and 5 meet these files** (from their committed plans):
  - **`config.ts`:** stage 4's Task 4 edits only the `HUSKS` doc comment, and this stage only the `TRUST` line. Stage 5 doesn't touch it.
  - **`Game.ts`:** stage 4's Task 8 pushes `GlowFlow` onto `systems`. This stage's Task 7 is built after that and pushes `breaks` beside it. Stage 5 doesn't touch it.
  - **`game/gameUi.ts`:** stage 4's Task 6 adds the `glow` field, and this stage's Task 1 adds `useText`'s `break` case. Different hunks.
  - **`game/people.ts`:** stage 5's Task 1 adds `onTalkClosed`, and this stage's Task 1 adds the `work` layer. Different hunks.
  - **`story/sites.ts`:** the identical `export barredCells`.
- **Conflicts likely at the stage's merge, after stages 4 and 5:**
  - the `TRUST` line in `config.ts`, and the `TrustEvent` union;
  - Ewan's lines, and the `Interaction` union.
  - Keep both sides of each. Then:
    - run `node scripts/seeded-reference.mjs --write` if the `SEEDED` check moves;
    - run `checkScript(SCRIPTS.ewan)` again (its flag count; see Task 5).
- **Between merges,** suites outside a task's own list may fail. Each task runs only its own tests and `npm run typecheck`, and the "watch it fail" step may be skipped for speed.
- **No review while building.** The stage ends with Task 7's `npm test && npm run typecheck && npm run build`.
- **There is no manual browser step.** The browser check and the frame-rate check on Low move to the master plan's end-to-end test.

## Global Constraints

- **Pure layers.** `src/core`, `src/people` and `src/story` stay pure (`tests/purity.test.ts`): no three, no DOM, and randomness only through `rngFor`.
- **Flags.** A flag is lower-case letters, digits and dots, at most 40 characters. A piece's id is used in its flags, so every id is lower case (`door.charthouse`, not `door.chartHouse`).
- **Saves keep their shape.** What is broken lives in the people block's flags, so there is no new save field.
  - The save version stays 4.
  - The `shiftwall.*` keys are unchanged.
  - A save from before this stage reads as nothing broken.
- **Never burn weak machines** (spec 2 and 17):
  - **No new light.** The flames are the base fire's own sprites; three.js recompiles every lit program when the light count changes.
  - **No mid-run compile.** Every program is built at the run's start. Every new mesh is in the scene by the end of `Game`'s constructor, with its final material:
    - the pieces wear `baseMaterials()`, whose programs the base already built;
    - the debris is visible with `count` 0;
    - the fire is hidden and dark, as the story's trap fire is.
  - **No rebuild of the base.** The composed base is never rebuilt in play. Only the small pieces layer is, and only when a piece's look changes.
  - **Light chips.** The debris is one draw, with no shadow, and about a third of the chips at `fx: 'low'`.
- **Nothing breaks by accident.** Every break use has priority -1, below every other use, so a talk, a duty or a story use always wins the press.
- **Every new action works by tap or click,** through Use. There are no new keys. Crouch already exists on touch.
- **The player reads English** (spec 12):
  - **No retired words:** none of "runner", "cage", "three rules" or "Shiftwall" in what the player reads (stage 3's scan).
  - **No banned names:** nothing `tests/ip-names.test.ts` bans, such as "keeper(s)", "glade", "homestead" or a capitalised "The Box".
- **Hot files:** before editing one, run `git log -3 --oneline -- <file>`. If it has moved since the lane branched, rebase and keep each hunk small.
- **The repo is public.** No secrets, local paths or usernames in commits.
- **The review comes after the whole master plan,** not after each task.

## Review Focus

1. **Low stays light.**
   - **The pieces layer:** at most 4 draws with every piece broken and the wreck shown, and under 6,000 triangles. With all intact and no wreck, 1 draw.
   - **The debris:** one instanced draw that casts no shadow, 48 chips at most, and 35% of a burst at `fx: 'low'`.
   - **The fire:** it adds no light.
   - Test: Task 2 (draw cost) and Task 3 (pool, `fx: 'low'`, no light).
2. **Breaking costs trust the way 11.1 says.**
   - The owners lose `smash` (-8) at every break, seen or not.
   - Every other person who sees it loses `rule` (-4), once a day.
   - The axe-holder never pays for their own swing.
   - A wreck costs nobody.
   - Test: Task 4 (`chargeBreak`) and Task 6 (end to end).
3. **A save keeps what is broken, and Ewan mends it.**
   - **What a save keeps:** `broke.*` and `burnt.*` survive a dawn save, a load and an export. A burn still going at dawn is finished before the save.
   - **The mend:** Ewan mends the oldest piece, one a dawn, the day after it broke, for 1 log. With no logs, or with Ewan dead, nothing is mended.
   - Test: Task 5 (the save), Task 4 (the mend) and Task 6 (the dawn).
4. **Nothing breaks by accident.**
   - Strikes rank below every use.
   - A break takes 3 to 8 counted strikes at least 0.3 s apart, and the count forgets after 8 s.
   - Burning takes a crouch and a firebrand.
   - Test: Task 4 (`strike`) and Task 6 (the anchors).
5. **The hooks hold for stages 6 and 9, and nothing is drawn twice.**
   - `ram` breaks only what a truck can break, and only once.
   - `ignite` burns only what fire can burn.
   - The composed base no longer draws the pen's gate or its front rails.
   - Test: Task 6 (`ram` and `ignite`) and Task 2 (the composed pen).

## Decisions (where the spec leaves a choice; Claude's calls)

**What breaks, and how it looks**
1. **The pieces are their own layer** (`render/breakables.ts`), on the base's own materials. The composed base is never rebuilt.
2. **The pen's gate and its two front rail runs move out of the composed pen into that layer.** The posts stay in the base. The pen is solid in its whole footprint already, so collision is unchanged.
3. **A house breaks at its door.** Its broken look is a smashed doorway drawn over the house's own door:
   - a dark panel just proud of the leaf;
   - splintered planks hanging from the hinge side;
   - the leaf lying on the ground in front.
   - A burnt door is the same, charred, with soot above the lintel.
   - The shelter (open-fronted, yours) and the yard things (no door) have none.
4. **The wreck.**
   - **Where:** the latest wreck day's wreck (stage 3's `wreckDay`) lies 6–12 steps out from a seeded gate. It is placed on the walls of that day's dawn.
   - **When:** it lies there from that dawn until the next wreck day.
   - **Breaking it:** it gives 2 logs and 1 cloth once. Burnt, it gives nothing.
   - **Never mended,** and nobody owns it.
   - **Not solid,** as the story's other maze props are not.
5. **Root walls are stage 6's.** It adds rows of a kind `'root'` (fire, and Bram's axe) and calls `ignite`.
6. **The rules, by kind:**

| kind | strikes by hand | axe | fire | truck | Ewan mends |
|---|---|---|---|---|---|
| fence | 3 | yes | yes | yes | yes |
| gate | 5 | yes | yes | yes | yes |
| house (door) | 8 | no | yes | yes | yes |
| wreck | 6 | yes | yes | no | no |

**What breaks things**
7. **You strike with E or Use.**
   - A strike counts 0.3 s or more after the last counted one.
   - The count starts again on another piece, or after 8 s without a strike.
   - Each strike sounds `tool('chop')` and throws 2 chips.
   - The prompt shows the count once there is one: "Break the pen gate (2/5)".
8. **Fire is the firebrand you already carry** (`story.items.swings`):
   - Crouched, with at least one swing, Use reads "Set the pen gate alight". It spends one swing.
   - The piece burns for 6 s, then is burnt.
   - There is no new fire source and no new light.
   - Standing with a brand in hand, the strike prompt adds "(crouch to set it alight)".
9. **The axes: Bram and Cass, once each remembers.** That is stage 5's `remembers(flags, 'bram' | 'cass')` from `src/story/ids.ts`.
   - **A predicate, not an import.** The pure rule takes it as a predicate, `knows`, so Tasks 1–6 compile before stage 5 merges.
   - **Where it comes from:** the run system gets it from its host, and Task 7, built after stage 5 has merged, passes stage 5's function.
   - **What it reads:** the flags are stage 5's `m.membram` and `m.memcass`, its memory missions' done flags.
   - Before asking, the axe-holder must be:
   - on stage, and not asleep, away or hurt;
   - within 15 m of the piece's spot, with a clear straight walk to it.
   - **Then:** they say a line, walk over (`PEOPLE.walk`), chop for 3 s, and the piece breaks.
   - **No house doors.** They won't break into anyone's home.
10. **The truck is a hook only:** `BreakSystem.ram(x, z, r)`. It costs as a strike does, whoever drives.

**What it costs**
11. **Trust.**
    - **Owners:** the people who work or sleep at that place, alive and come by that day. Each loses the new event `smash` (-8) at every break, seen or not, because it is their place.
    - **Witnesses:** everyone else who sees the break loses `rule` (-4, once a day), the event for something done in sight.
    - **The axe-holder** is exempt.
    - **Maze pieces** cost nothing.
12. **Who sees:**
    - on stage, and not asleep, away or hurt;
    - seen by `people/cover`'s `seenBy`: within 10 m, unless cover is between.
    - So a break at night, with everyone abed, costs only the owners.
13. **When the cost lands:** at the decisive act. That is the last strike, the setting alight, the axe's last chop, or the ram.

**Saves and repairs**
14. **Save.**
    - **Base pieces:** `broke.<id>` holds the day the piece broke, and `burnt.<id>` is set when fire broke it.
    - **The wreck:** `broke.wreck` and `burnt.wreck` count only when they are on or after the current wreck day.
    - **Reloads:** a death reloads the dawn's flags, as everything else does.
15. **Ewan mends.**
    - **Which piece:** one per dawn, the oldest piece broken on or before the day before, for 1 log. With no logs he waits.
    - **What the dawn says:** `ewan.mended` is set to that day, with the toast "Ewan mended the pen gate overnight.", and he has one everyday line the next day.
    - **The day before:** during his work he is staged at the piece, chopping, with a hammer sound every 1.5 s within 30 m of the player. He steps on and off that spot only while unseen.
16. **A burn still going at dawn is finished at dawn,** before the save.
17. **Staging.** A third layer, `work`, sits under `story` and `scene`, for Ewan and the axe-holder. A person staged by the story or a scene stands where that layer says.
18. **The chips:**
    - one pooled `InstancedMesh` of 48;
    - a strike throws 2, a break 16, and a burn's end 10 charcoal chips;
    - `fx: 'low'` throws 35% of each burst, rounded up;
    - each chip lives 1.6 s.

## Tasks

### Task 1: The foundation: the pieces, their flags, and the shared hooks

**Files:**
- **Create:** `src/people/breakables.ts`.
- **Modify:**
  - `src/config.ts` (hot): `TRUST.smash: -8`, a key of its own;
  - `src/people/state.ts`: `TrustEvent` gains `'smash'`, which does not join `ONCE_A_DAY`;
  - `src/game/interact.ts`: the `break` interaction;
  - `src/game/gameUi.ts`: `useText` reads it;
  - `src/game/people.ts`: the `work` layer.
- **Test:**
  - create `tests/people/breakables.test.ts`;
  - modify `tests/people/state.test.ts`, `tests/game/gameUi.test.ts` and `tests/game/people.test.ts`.

**Interfaces:**
- **In `src/people/breakables.ts`:**
  ```ts
  export type BreakKind = 'fence' | 'gate' | 'house' | 'wreck';
  export type Breaker = 'you' | 'axe' | 'fire' | 'truck';
  export type BreakLook = 'intact' | 'broken' | 'burnt';
  export type BreakAct = 'strike' | 'ask' | 'burn';
  export type Flags = Readonly<Record<string, number>>;
  export interface BreakRule { strikes: number; axe: boolean; fire: boolean; truck: boolean; mend: boolean }
  export const BREAK_RULES: Readonly<Record<BreakKind, BreakRule>>; // Decision 6's table
  export interface Breakable {
    id: string;          // a flag-safe id: 'pen.gate', 'door.hut3'
    kind: BreakKind;
    prop: string;        // the BaseProp whose frame it is built in
    name: string;        // as a prompt says it: 'the pen gate'
    at: { x: number; z: number }; // the use anchor
    reach: number;
    spot: Spot;          // where a person stands to break or mend it, facing it
    box: BaseBox;        // what a ram tests against
    owners: readonly NpcId[]; // cast order: everyone whose work or hut is `prop`
  }
  /** Pinned to render/base/yard.ts's pen and render/base/houses.ts's doors by Task 2's tests. */
  export const PEN_GATE = 2.4;
  export const PEN_EDGE = 0.07;
  export const DOOR_W: Readonly<Record<'cookhouse' | 'healer' | 'workshop' | 'chartHouse' | 'hut' | 'bellTower', number>> =
    { cookhouse: 1.3, healer: 1.1, workshop: 2.6, chartHouse: 1.2, hut: 0.95, bellTower: 1.1 };
  export const BASE_BREAKABLES: readonly Breakable[];
  export function breakable(id: string): Breakable;   // RangeError for an id there is not
  export const brokeFlag = (id: string): string => `broke.${id}`;
  export const burntFlag = (id: string): string => `burnt.${id}`;
  export function lookOf(flags: Flags, id: string): BreakLook; // burnt > broken > intact
  export function setBroken(s: PeopleSave, id: string, day: number, how: 'broken' | 'burnt'): void;
  export function clearBroken(s: PeopleSave, id: string): void; // deletes both flags
  export function canBreak(kind: BreakKind, by: Breaker): boolean; // 'you' always; the rest by BREAK_RULES
  ```
- **The rows, in `BASE_PROPS` order.** The pen gives three rows (`pen.gate`, `pen.west`, `pen.east`), and each house with a door gives `door.<prop id in lower case>`.
  - **The pen's frame:** `hx = pen.w / 2 - PEN_EDGE`, `hz = pen.d / 2 - PEN_EDGE` and `g = PEN_GATE / 2`.
    - **`pen.gate`** (kind `gate`):
      - `at = toWorld(pen, 0, hz)`, reach 2.2;
      - `spot = toWorld(pen, 0, hz + 1)` facing the pen;
      - `box` spans along [-g, g] and out [hz - 0.3, hz + 0.5].
    - **`pen.west` and `pen.east`** (kind `fence`), each centred at along `∓(g + hx) / 2`:
      - half-length `(hx - g) / 2`, and reach that plus 0.5;
      - the spot is 1 m out;
      - the box spans along the run, and out [hz - 0.3, hz + 0.5].
  - **A door** (kind `house`):
    - `at = toWorld(p, 0, p.d / 2)`, reach 2.0;
    - `spot = doorStep(p)` facing the door;
    - `box` spans along [-w/2 - 0.2, w/2 + 0.2] and out [p.d/2 - 0.3, p.d/2 + 0.5], with `w = DOOR_W[p.kind]`.
  - **A spot's yaw** faces from the spot to `at`, in the people's convention: 0 faces -z, and forward is (sin yaw, -cos yaw).
- **Names:**
  - 'the pen gate', "the pen's west fence" and "the pen's east fence";
  - 'the Chart House door' and 'the bell tower door';
  - 'the door of hut N';
  - 'the cookhouse door', "the healer's door" and 'the workshop door'.
- **`interact.ts`:** `Interaction` gains `{ kind: 'break'; id: string; act: BreakAct; prompt: string; verb: string }`.
- **`gameUi.ts`:** `useText` returns `{ prompt, verb }` for `break`, as it does for `task` and `story`, and `USE`'s key list excludes `'break'`.
- **`game/people.ts`:**
  - `StageLayer = 'scene' | 'story' | 'work'`;
  - `staged` starts `{ scene: null, story: null, work: null }`;
  - `poses` lays the layers on in the order `[work, story, scene]`.

- [ ] **Step 1: Write the tests:**
  - **The ids, in order:** `BASE_BREAKABLES.map((b) => b.id)` equals `['door.charthouse', 'pen.gate', 'pen.west', 'pen.east', 'door.belltower', 'door.hut1', 'door.hut2', 'door.hut3', 'door.hut4', 'door.hut5', 'door.hut6', 'door.cookhouse', 'door.healer', 'door.workshop']`.
  - **Flag names:** `isFlagName(brokeFlag(id))` and `isFlagName(burntFlag(id))` hold for every id, and for `'wreck'`.
  - **Kinds:** `pen.gate` is `gate`, the two pen runs are `fence`, and every `door.*` is `house`.
  - **Owners:**
    - `pen.*` are `['fen', 'arlo']`;
    - `door.hut1` is `['rook', 'pell', 'kit']`, and `door.hut3` is `['ivo', 'oren', 'ewan']`;
    - `door.workshop` is `['ewan', 'lio', 'hollis']`, and `door.charthouse` is `['rook', 'pell']`;
    - `door.belltower` is `['kit']`, `door.healer` is `['juno']`, and `door.cookhouse` is `['tamsin', 'tove']`.
  - **Places** (±1e-9):
    - **`pen.gate`:** `at` is `{ x: 38, z: -12.57 }`, and `spot` is `{ x: 38, z: -11.57, yaw: 0 }`. Its box is `{ minX: 36.8, maxX: 39.2, minZ: -12.87, maxZ: -12.07 }`.
    - **`pen.west`:** `at.x` is 33.435.
    - **`door.healer`:** `at` is `{ x: -42, z: 12.5 }`, and `spot` is `{ x: -42, z: 11.3, yaw: π }`.
    - **`door.hut3`:** `at` is `{ x: 17.75, z: 48 }`, and `spot` is `{ x: 16.55, z: 48, yaw: π / 2 }`.
  - **`breakable('nope')`** throws a RangeError.
  - **`canBreak`:**
    - `('house', 'axe')` is false, and `('wreck', 'truck')` is false;
    - `('house', 'you')`, `('fence', 'fire')` and `('gate', 'truck')` are true.
  - **The flags:**
    - after `setBroken(s, 'pen.gate', 5, 'broken')`, `lookOf(flags, 'pen.gate')` is `'broken'` and `flags['broke.pen.gate']` is 5;
    - `'burnt'` also sets `burnt.pen.gate`, and `lookOf` is `'burnt'`;
    - `clearBroken` takes both away, and `lookOf` is `'intact'`.
  - **Trust** (`state.test.ts`):
    - `applyTrust(st, 'ivo', 'smash', 5)` lowers Ivo by 8, and a second call that day lowers him 8 more;
    - `CONFIG.TRUST.smash` is -8.
  - **`useText`** of `{ kind: 'break', id: 'pen.gate', act: 'strike', prompt: 'Break the pen gate', verb: 'Break' }` is `{ prompt: 'Break the pen gate', verb: 'Break' }`.
  - **The layers** (`people.test.ts`):
    - someone staged on `work` alone stands where `work` says;
    - staged on `work` and `story`, they stand where `story` says;
    - `stage('work', null)` lets them go.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/people/breakables.test.ts tests/people/state.test.ts tests/game/gameUi.test.ts tests/game/people.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(world): the base's breakable pieces, their flags, the smash trust event, the break use and the work layer".

### Task 2: The pieces' looks

**Files:**
- **Create:** `src/render/breakables.ts`.
- **Modify:**
  - `src/render/base/yard.ts`:
    - `pen()` no longer draws the gate or the two front rail runs either side of it, and keeps its posts, including the gate's two 1.3 m posts;
    - export `PEN_GATE`, `penGate` and `penRails`, lifting `rail` to a module helper.
  - `src/render/base/houses.ts`: export `doorOf`.
- **Test:**
  - create `tests/render/breakables.test.ts`;
  - modify `tests/render/base/yard.test.ts`, whose gate-brace test builds `penGate` on its own `Solid`.

**Interfaces:**
- **In `yard.ts`:**
  ```ts
  export const PEN_GATE = 2.4;
  /** The pen's gate leaf: three slats, two stiles and the brace, in the pen's frame (the caller has called s.at(frameOf(p))). */
  export function penGate(s: Solid, p: BaseProp, o?: { tint?: number }): void;
  /** The two front rails on one side of the gate (-1 west, 1 east), in the pen's frame. */
  export function penRails(s: Solid, p: BaseProp, side: -1 | 1, o?: { tint?: number }): void;
  ```
- **In `houses.ts`:**
  ```ts
  /** The door on p's front in its own frame (x along the front, +z out): its width and height, its foot, and the wall face's z. Null with no door. */
  export function doorOf(p: BaseProp): { w: number; h: number; foot: number; face: number } | null;
  ```
  Here `face` is `p.d / 2 - INSET`, `foot` is `THRESHOLD`, and `h` is `door.h ?? DOOR_H`.
- **In `render/breakables.ts`:**
  ```ts
  export interface PieceShown { id: string; look: BreakLook }
  export interface WreckShown { cell: number; look: BreakLook }
  export const CHAR = 0x2a2420;   // what a burnt piece's colours are scaled toward
  export const wreckYaw = (cell: number): number => (cell * 2.39996) % (Math.PI * 2);
  export function addPiece(s: Solid, piece: Breakable, look: BreakLook): void; // sets s.at(frameOf(prop)) itself
  export function addWreck(s: Solid, cell: number, look: BreakLook): void;
  export class BreakablesView extends THREE.Group {  // name 'breakPieces'
    constructor(materials?: BaseMaterials);           // baseMaterials() by default
    /** Rebuilds the pieces' and the wreck's meshes when anything shown differs from the last call; true when it rebuilt. */
    apply(pieces: readonly PieceShown[], wreck: WreckShown | null): boolean;
    dispose(): void;
  }
  ```
- **The looks:**
  - **An intact pen piece** is `penGate` or `penRails`, and an intact door is nothing, since the house's own door shows.
  - **A broken gate:** the leaf lies flat in front, turned 0.3 rad, with one stile hanging from the west post at 0.5 rad.
  - **A broken run:** stubs 0.3 m long at each post, and two rails lying on the ground, crossed.
  - **A broken door:**
    - a dark plaster panel (`0x0e0c0a`), `w - 0.02` × `h - 0.02` and 0.02 deep, centred at z = `face + 0.10`;
    - three planks 0.2 m wide hanging from the hinge side at 0.2–0.5 rad;
    - the leaf lying flat 0.3–2.2 m out;
    - six splinters.
  - **A burnt piece** is its broken look with every colour mixed 70% toward `CHAR`. A burnt door also has a soot quad (`0x1a1410`), 0.02 proud of the wall over the lintel, 1.2 × `w` wide.
  - **The wreck** is a swallowed handcart, 1.6 × 1.0 × 0.9 m:
    - intact: the cart on its side, two wheels, a crate, a canvas, and two roots over it;
    - broken: the planks splayed, a wheel lying, and the crate split.
- **The view keeps four meshes:**
  - two slot meshes for the base pieces (wood and plaster);
  - two for the wreck (wood and plaster).
  - **What a rebuild does:** it swaps each mesh's geometry, disposing the old.
  - **Empty or absent:** a slot with nothing is hidden, and so is the wreck's pair when there is no wreck.
  - Each mesh casts and takes shadows, as the base's do.

- [ ] **Step 1: Write the tests:**
  - **`doorOf` is the real door.** For each of the eleven props with a door, a `Solid` built with `addHouse(s, p)`, read in the prop's frame (`frameOf(p).invert()`), has wood vertices whose z lies in `[face + 0.04, face + 0.07]` and whose y lies in `(foot, foot + h)`. Their x spans `-w/2` to `w/2` (±0.02).
    - `doorOf(SHELTER)` and `doorOf(pen)` are null.
    - `DOOR_W[p.kind]` equals `doorOf(p).w` for each.
  - **The pen's frame is the registry's:**
    - `PEN_GATE` (yard) equals `PEN_GATE` (people);
    - `penGate`'s slats' front faces lie at z = `pen.d / 2 - PEN_EDGE` (±0.06).
  - **The gate is braced** (moved from `yard.test.ts`): `penGate` alone has the sloped brace spanning more than 2.2 m across.
  - **Nothing is drawn twice** (Review Focus 5). The composed pen (`addYardThing`) has no wood vertex with |x| < hx - 0.1, |z - hz| < 0.08 and y within 1e-6 of 0.545, 1.045 or 1.095.
    - `penGate` has vertices at y 1.095.
    - `penRails(s, pen, -1)` has vertices at y 1.045, all with x < -1.2.
  - **`apply`:**
    - with all intact and no wreck, `apply` returns true the first time, and false with the same arguments again;
    - `drawCost(view)` is `{ draws: 1 }` (wood), with under 2,000 triangles.
  - **A broken door:** `apply([{ id: 'door.healer', look: 'broken' }, …the rest intact], null)` returns true. The plaster mesh is shown, and its geometry's bounding box holds the dark panel's centre, world `(-42, 1.2, 12.5)`: the healer's face is at out 3.4, so the panel sits at out 3.5, which is z 12.5 on a front facing N. Its z extent is within 12.5 ± 0.03.
  - **Old geometry is freed:** each changing `apply` disposes the geometry it replaced (spy on `dispose`).
  - **The budget** (Review Focus 1). With every piece `'burnt'` and the wreck `'broken'`, `drawCost(view)` has `draws` ≤ 4 and `triangles` < 6,000.
  - **The wreck stands at its cell:** with the wreck at cell `c`, the wreck meshes' bounding box centre lies within 1 m of `cellCenter(c)` on the ground.
  - **Materials:** every mesh's material is one of the `BaseMaterials` it was given, so there is no new program.
- [ ] **Step 2: Implement.** In `yard.ts`, move code only. Keep every colour, size and band of the pen's gate and rails as it was.
- [ ] **Step 3: Run** `npx vitest run tests/render/breakables.test.ts tests/render/base && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(render): the breakable pieces' looks in a layer of their own; the pen's gate leaves the composed base".

### Task 3: Debris and the burning flames

**Files:**
- **Create:** `src/render/debris.ts` and `src/render/breakFire.ts`.
- **Test:** create `tests/render/debris.test.ts` and `tests/render/breakFire.test.ts`.

**Interfaces:**
- **In `debris.ts`:**
  ```ts
  export const CHIP_POOL = 48;
  export const CHIP_LIFE = 1.6;
  export const LOW_SHARE = 0.35;
  export const CHIP_REST = 0.02;
  export const GRAVITY = 9.8;
  export const WOOD_CHIP = 0xb08a5a;
  export const CHAR_CHIP = 0x2a2420;
  /** A chip's height t s after it was thrown from y0 upward at vy: never below CHIP_REST, where it then lies. */
  export function chipHeight(y0: number, vy: number, t: number): number;
  export class Debris {
    readonly mesh: THREE.InstancedMesh; // 'breakDebris'
    constructor();
    /** Throws n chips (LOW_SHARE of them, rounded up, at fx 'low') from (x, y, z); never past CHIP_POOL alive. Returns how many it threw. */
    burst(x: number, y: number, z: number, n: number, char?: boolean): number;
    /** Ages and moves the chips, dt real seconds; makes nothing. */
    update(dt: number): void;
    get alive(): number;
    dispose(): void;
  }
  ```
- **What the debris is:**
  - **The chips:** one `BoxGeometry(0.16, 0.04, 0.06)` and one `MeshStandardMaterial` with `vertexColors: false`, roughness 0.9.
  - **Colour:** `setColorAt` is called once at construction, so `instanceColor` exists from the first compile.
  - **The mesh:** it casts and takes no shadow, `frustumCulled` is false, and it is visible from construction with `count` 0.
  - **Packing:** the alive chips are packed at the front of the pool. A chip that dies swaps with the last alive one, and `count` is the number alive.
  - **The throw:** each chip goes out at 1.5–3 m/s and up at 2–4 m/s, with a spin. The randomness is from `rngFor(1, 'debris', n)` on a running count, so it is the same every run.
  - **`fx`:** the mesh is `makeAware`, and its `graphics` handler reads `fx`.
- **In `breakFire.ts`:**
  ```ts
  export class BreakFire {
    readonly root: FireFx; // 'breakFire'
    constructor();          // buildFireFx({ fire: { x: 0, y: 0.1, z: 0 }, chimneys: [] }, undefined, { trimmed: true, flameScale: 1.2, bed: 1.2, lowFlameGain: 0.35 })
    show(x: number, z: number): void;
    hide(): void;
    get shown(): boolean;
    dispose(): void;        // its own geometry and materials; the session's textures stay
  }
  ```
  It starts hidden, with `setFireLit(root, 0)`. `show` moves it, makes it visible and lights it to 1, and `hide` undoes that.

- [ ] **Step 1: Write the tests:**
  - **`chipHeight`:** `(1, 2, 0)` is 1, `(1, 2, 0.1)` is 1.151 (±1e-9), and `(0.5, 2, 2)` is `CHIP_REST`.
  - **A new `Debris`:**
    - `mesh.count` is 0, and `mesh.visible` is true;
    - `castShadow` and `receiveShadow` are false;
    - `instanceColor` is not null.
  - **At `fx: 'high'`** (no `graphics` call yet):
    - `burst(0, 1, 0, 16)` returns 16, and `alive` and `mesh.count` are 16;
    - three bursts of 20 leave `alive` at 48.
  - **At `fx: 'low'`** (Review Focus 1): after the `graphics` handler from `awareIn(mesh)` hears `presetValues('low', <the gfx tests' device>)`, `burst(…, 16)` returns 6, and `burst(…, 2)` returns 1.
  - **The chips die:** after `update` totalling `CHIP_LIFE + 0.1` s in steps of 0.05, `alive` and `mesh.count` are 0.
  - **Positions:** no chip's matrix ever puts it below `CHIP_REST - 1e-6`.
  - **The same every run:** two `Debris` given the same bursts hold the same instance matrices.
  - **`BreakFire`:**
    - **New:** `root.visible` is false, every child's `uLit` is 0, and no `THREE.Light` is anywhere under `root` (Review Focus 1);
    - **`show(3, 4)`:** `root.position` is `(3, 0, 4)`, it is visible, `uLit` is 1, and `shown` is true;
    - **`hide()`:** back to hidden and 0;
    - **`fx`:** `awareIn(root).length` > 0.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/render/debris.test.ts tests/render/breakFire.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(render): a pooled burst of chips, light on Low, and a trimmed fire with no light for burning pieces".

### Task 4: The rules of breaking (pure), and the wreck's place

**Files:**
- **Create:** `src/people/breakRules.ts` and `src/story/wreckSite.ts`.
- **Modify:** `src/story/sites.ts`. Only the word `export` is added before `function barredCells`. Stage 5's Task 1 makes the very same one-line change, so the two hunks are identical and merge cleanly.
- **Test:** create `tests/people/breakRules.test.ts` and `tests/story/wreckSite.test.ts`.

**Interfaces:**
- **In `breakRules.ts`:**
  ```ts
  export const STRIKE_GAP = 0.3;
  export const STRIKE_FORGET = 8;
  export interface StrikeCount { id: string | null; hits: number; at: number }
  export const newStrikes = (): StrikeCount => ({ id: null, hits: 0, at: -Infinity });
  /** A strike at `id` at `now` s. It counts STRIKE_GAP or more after the last counted one; another id, or STRIKE_FORGET s without one, starts the count at 1. True on the `need`th. */
  export function strike(c: StrikeCount, id: string, now: number, need: number): boolean;

  export const UNSEEING: ReadonlySet<Activity> = new Set(['sleep', 'away', 'hurt']);
  /** Who sees the player: on stage, not UNSEEING, and seenBy (people/cover). In cast order. */
  export function witnesses(poses: readonly NpcPose[], player: { x: number; z: number; crouched: boolean }, cover: readonly Cover[]): NpcId[];

  /** A piece's owners who are alive on `day` and have arrived by it. */
  export function ownersOn(s: PeopleSave, piece: Breakable, day: number): NpcId[];
  export interface BreakNews { owners: NpcId[]; seen: NpcId[] }
  /** The trust a break costs: `smash` for each owner on the day, `rule` for each other in `seen` but `exempt`. `seen` in the news is that other set. */
  export function chargeBreak(st: PeopleState, piece: Breakable, day: number, seen: readonly NpcId[], exempt: NpcId | null): BreakNews;
  export function breakToast(piece: Breakable, by: Breaker, news: BreakNews, axe?: NpcId): string;

  export const AXE_HOLDERS: readonly NpcId[] = ['bram', 'cass'];
  export const ASK_REACH = 15;
  /** The first of AXE_HOLDERS who `knows` (stage 5's remembers, passed in), is alive, on stage, not UNSEEING, within ASK_REACH of the spot, with segmentClear from where they stand to it; else null. Null for a kind no axe breaks. */
  export function axeFor(poses: readonly NpcPose[], s: PeopleSave, piece: Breakable, day: number, knows: (id: NpcId) => boolean): NpcId | null;

  /** The unbroken base pieces a truck can break whose box the circle (x, z, r) touches, in BASE_BREAKABLES order. */
  export function ramHits(x: number, z: number, r: number, flags: Flags): Breakable[];

  export const MEND_LOGS = 1;
  export const MEND_FLAG = 'ewan.mended';
  /** The piece Ewan works on during `day`: the base piece Ewan mends, broken earliest on or before day - 1, ties in BASE_BREAKABLES order. */
  export function mendDue(s: PeopleSave, day: number): Breakable | null;
  /** At the dawn ending `cycle`: with Ewan alive and MEND_LOGS logs, mends mendDue(s, cycle), takes the log, and sets MEND_FLAG to cycle. */
  export function mendAtDawn(s: PeopleSave, cycle: number): Breakable | null;
  export const mendToast = (p: Breakable): string => `Ewan mended ${p.name} overnight.`;
  ```
- **`breakToast`'s first sentence, by breaker:**
  - `you`: `You broke ${name}.`
  - `fire`: `You set ${name} alight.`
  - `truck`: `The truck went through ${name}.`
  - `axe`: `${Axe} broke ${name} for you.`
- **Then:**
  - with owners: ` ${list} won't thank you for it.`
  - with others seen: ` ${list} saw you.`
  - A list reads "A", "A and B", or "A, B and C", with the cast's names.
- **In `wreckSite.ts`:**
  ```ts
  export const WRECK_ID = 'wreck';
  export const WRECK_STEPS = [6, 12] as const;
  export const WRECK_SALVAGE = { logs: 2, cloth: 1 } as const;
  export const SALVAGE_TOAST = 'Planks and canvas from the wreck: 2 logs and 1 cloth for the stores.';
  export const WRECK_BURNT_TOAST = 'The wreck burned. Nothing left worth carrying.';
  /** The latest wreck day (stage 3's wreckDay) on or before `day`, else null. */
  export function lastWreck(day: number): number | null;
  /** Where wreck day `w`'s wreck lies. */
  export function wreckCell(world: World, seed: number, w: number): number | null;
  /** 'intact' unless broke.wreck (and so burnt.wreck) is on or after `w`. */
  export function wreckLook(flags: Flags, w: number): BreakLook;
  /** Adds WRECK_SALVAGE to the stores, each held to MAX_STORE. */
  export function salvage(s: PeopleSave): void;
  ```
- **How `wreckCell` picks:**
  - **The gate:** `DIRS[rngFor(seed, 'wreckGate', w).int(4)]`.
  - **The walls:** `wallsAt(world, { day: w, phase: 'day', t: 0 }, { coreDoorOpen: false, gatesHeld: false })`.
  - **The cell:** `cellsOut(world, walls, gate, WRECK_STEPS, seed, 'wreck', w, k)` for k = 0..7, taking the first cell that is neither `barredCells(world)` nor a page's cell (`world.pages`).
    - `barredCells` already covers the Yard, the sealed block, the vaults, the hide spots, the burrows and the exit.
    - Null when all eight tries fail.

- [ ] **Step 1: Write the tests:**
  - **`strike`** with `need` 3:
    - at 0, 0.5 and 1.0 it gives false, false, true;
    - at 0, 0.1, 0.5 and 1.0 it gives false, false, false, true (the 0.1 is too soon and not counted);
    - at 0, 0.5, then another id at 0.9, then the first at 1.3, the count is 1;
    - at 0, 0.5, then 9.0, the count is 1.
  - **`witnesses`** (player at (38, -11), standing; cover `coverOf(newPeople().beds)`):
    - Cass `work` on stage at (38, -7) is seen;
    - the same `sleep`, or not on stage, is not;
    - at (38, 0) (11 m) she is not seen.
  - **`chargeBreak`** (Review Focus 2), on `livePeople(newPeople())`. Expected trust is relative to `npcDef(id).trustStart`, held to 0..100.
    - `door.hut3` on day 5, with seen `['cass', 'ivo']` and no exempt:
      - Ivo, Oren and Ewan are each 8 lower (Oren at 0);
      - Cass is 4 lower;
      - the news is `{ owners: ['ivo', 'oren', 'ewan'], seen: ['cass'] }`.
    - Then `door.cookhouse` that day with seen `['cass']`:
      - Cass is unchanged (`rule` counts once a day);
      - Tamsin is 8 lower;
      - the owners are `['tamsin']`, because Tove has not come.
    - With `came.tove: 3`, the owners are `['tamsin', 'tove']`.
    - `pen.gate` with seen `['bram']` and exempt `'bram'`: Bram is unchanged.
  - **`breakToast`:**
    - `(door.hut3, 'you', { owners: ['ivo', 'oren', 'ewan'], seen: ['cass'] })` is "You broke the door of hut 3. Ivo, Oren and Ewan won't thank you for it. Cass saw you.";
    - `(pen.gate, 'fire', { owners: ['fen'], seen: [] })` is "You set the pen gate alight. Fen won't thank you for it.";
    - `(pen.gate, 'axe', { owners: ['fen', 'arlo'], seen: [] }, 'bram')` is "Bram broke the pen gate for you. Fen and Arlo won't thank you for it.";
    - `(pen.west, 'truck', { owners: [], seen: [] })` is "The truck went through the pen's west fence."
  - **`axeFor`** (`pen.gate`, day 10):
    - Bram `work` on stage at (38, -5.57), with `knows = (id) => id === 'bram'`, gives `'bram'`;
    - with `knows = () => false`, null;
    - asleep, null;
    - at (38, 4.5) (16.07 m), null;
    - with both remembered and in reach, `'bram'`;
    - for `door.healer`, always null;
    - after `killNpc(s, 'bram', 9)`, null.
  - **`ramHits`** (Review Focus 5):
    - `(38, -12.5, 1, {})` is `[pen.gate]`, and `(-42, 12.5, 1, {})` is `[door.healer]`;
    - `(0, 0, 3, {})` is `[]`;
    - with `broke.pen.gate` set, `(38, -12.5, 1, flags)` is `[]`.
  - **The mend** (Review Focus 3):
    - with `pen.gate` broken on day 5, `mendDue(s, 5)` is null, and `mendDue(s, 6)` is `pen.gate`;
    - `mendAtDawn(s, 5)` is null;
    - `mendAtDawn(s, 6)` returns `pen.gate`, its look is `'intact'`, logs go 4 → 3, and `ewan.mended` is 6.
    - With `door.healer` and `pen.gate` both broken on day 3, two dawns mend `pen.gate` and then `door.healer`.
    - With logs 0, or after `killNpc(s, 'ewan', 2)`, `mendAtDawn` is null and changes nothing.
    - `mendToast(pen.gate)` is 'Ewan mended the pen gate overnight.'
  - **The wreck:**
    - `lastWreck` of 6 is null, of 7 is 7, of 13 is 7, and of 14 is 14;
    - for seeds 1..5, `wreckCell(createWorld(seed), seed, 7)` is a cell that is not in the Yard or the sealed block, and none of the barred cells above;
    - the same arguments give the same cell.
  - **`wreckLook`:**
    - `{}` at w 7 is `'intact'`;
    - `{ 'broke.wreck': 7 }` at 7 is `'broken'`, and at 14 is `'intact'`;
    - adding `'burnt.wreck': 7` at 7 gives `'burnt'`.
  - **`salvage`:** logs 4 → 6 and cloth 2 → 3; logs at `MAX_STORE` stay there.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/people/breakRules.test.ts tests/story/wreckSite.test.ts tests/purity.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(world): the rules of breaking: strikes, who sees, the trust cost, the axes, the ram, Ewan's mend and the wreck's place".

### Task 5: Ewan's mending line, and what a save keeps

**Files:**
- **Modify:** `src/people/lines/ewan.ts`. One everyday line goes first in `everyday`, in its own hunk.
- **Test:**
  - create `tests/core/breaksSave.test.ts`;
  - modify `tests/people/linesJunoBramTamsinEwan.test.ts`;
  - modify `tests/people/scripts.test.ts` only if its `SEEDED` rows move (`node scripts/seeded-reference.mjs --write`).

**The line, exactly:**
```ts
{ text: "Mended another one last night. I don't ask who broke it. I'd rather not know.", when: { within: { flag: 'ewan.mended', days: 1 } } },
```

- [ ] **Step 1: Write the tests:**
  - **The line:**
    - with Ewan's ordinary flags plus `ewan.mended: 6`, on day 7, the first of his talk's lines is exactly the line above;
    - on day 8 it is not;
    - with no `ewan.mended`, it never shows on days 1–60.
  - **Ewan's script:** `checkScript(SCRIPTS.ewan)` is `[]`. If the new flag takes his script past `TALK_LIMITS.flags`, drop the line's flag from the count by keying it on a flag he already names. Say so in the commit.
  - **What a save keeps** (`breaksSave.test.ts`; Review Focus 3):
    - **A dawn save and a load:** a `dawnSave` holding `broke.pen.gate: 5`, `burnt.pen.gate: 5`, `broke.wreck: 7` and `ewan.mended: 6`, put through `saveSlot` and then `loadSlot(kv, 3)`, keeps all four flags at their days.
    - **An export:** `exportText` then `importSave` keeps them too.
    - **An old save:** a v4 save with no such flags gives `lookOf(flags, id) === 'intact'` for every id in `BASE_BREAKABLES`.
    - **A bad flag:** `readPeople` of flags holding `'broke.Pen.gate': 5` drops it, and `lookOf` stays `'intact'`.
- [ ] **Step 2: Implement,** then run `node scripts/seeded-reference.mjs --write` if `scripts.test.ts` fails on `SEEDED`.
- [ ] **Step 3: Run** `npx vitest run tests/people/linesJunoBramTamsinEwan.test.ts tests/people/scripts.test.ts tests/core/breaksSave.test.ts tests/ip-names.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(lines): Ewan on what he mended; saves keep what is broken".

### Task 6: The run system: strike, ask, burn, ram, and Ewan at work

**Files:**
- **Create:** `src/game/breaks.ts`.
- **Test:** create `tests/game/breaks.test.ts`, with a rig in the shape of `tests/game/baseLife.test.ts`'s.

**Interfaces:**
```ts
export const BURN_SECONDS = 6;
export const AXE_SECONDS = 3;
export const AXE_KNOCK = 0.8;   // s between an axe's chop sounds
export const AFTER_AXE = 2;     // s the axe-holder stands after the break
export const RELEASE_MAX = 20;  // s a staged person waits to be unseen before they go back regardless
export const MEND_KNOCK = 1.5;
export const MEND_HEAR = 30;
export const CHIPS = { strike: 2, break: 16, burnt: 10 } as const;
export const ASK_LINES: Readonly<Record<'bram' | 'cass', string>> = { bram: 'Stand back.', cass: 'Stand clear.' };

export interface BreakHost {
  readonly seed: number;
  readonly world: World;
  readonly scene: THREE.Object3D;
  readonly people: PeopleState;
  readonly player: Pick<PlayerState, 'x' | 'z' | 'crouched'>;
  /** The people system: the routine's poses (sim), everyone as shown, who is in view, and the work layer. */
  readonly crowd: {
    readonly sim: { readonly poses: readonly NpcPose[] };
    readonly poses: readonly NpcPose[];
    inView(id: NpcId): boolean;
    stage(layer: 'work', poses: readonly StagePose[] | null): void;
  };
  timePoint(): TimePoint;
  /** The firebrand's swings (story.items.swings). */
  readonly brand: { count(): number; spend(): void };
  /** Whether an axe-holder remembers their axe (stage 5's remembers; Task 7 passes it). */
  remembers(id: NpcId): boolean;
  readonly audio: Pick<AudioEngine, 'tool' | 'story'>;
  notify(text: string): void;
  journalOpen(): boolean;
}

export class BreakSystem implements RunSystem {
  readonly root: THREE.Group;     // 'breakables': the BreakablesView, the Debris mesh and the BreakFire root, added to host.scene in the constructor
  readonly view: BreakablesView;
  readonly debris: Debris;
  readonly fire: BreakFire;
  readonly host: BreakHost;
  constructor(host: BreakHost);
  anchors(tp: TimePoint): readonly UseAnchor[];
  use(t: Interaction, f: StepFrame): boolean;
  step(f: StepFrame): void;
  onDawn(cycle: number): void;
  draw(dt: number): void;
  /** Stage 6's root walls, and any other fire: sets piece `id` alight, costing as the player's act when `blame`. False when it is broken, burning or unburnable. */
  ignite(id: string, blame?: boolean): boolean;
  /** Stage 9's truck: breaks every ramHits piece at once, each costing as a strike does (witnesses from where the player is). Returns their ids. */
  ram(x: number, z: number, radius: number): string[];
  dispose(): void;
}
```

**How it behaves:**
- **Anchors.** There are none while the journal is open. Otherwise there is one for each piece that is shown and is not broken, burning, or under an axe job:
  - the fourteen base pieces;
  - the current wreck, at `cellCenter`, reach 2.4, when `lastWreck(day)` and `wreckCell` give one.
- **Each anchor** is `{ x: at.x, z: at.z, reach, priority: -1, target: { kind: 'break', … } }`. Its act is the first of these that holds:
  1. **burn:** crouched, `brand.count() > 0`, and fire burns the kind. The prompt is `Set ${name} alight`, and the verb 'Burn'.
  2. **ask:** `axeFor` gives a holder, and the piece is in the base. The prompt is `Ask ${Name} to break ${name}`, and the verb 'Ask'.
  3. **strike:** the verb is 'Break', and the prompt is one of:
     - with hits counting on it, `Break ${name} (${hits}/${need})`;
     - else, with a brand in hand and a kind fire burns, `Break ${name} (crouch to set it alight)`;
     - else `Break ${name}`.
- **`use`** returns false unless `t.kind === 'break'`.
  - **strike:**
    - `strike(…, now, BREAK_RULES[kind].strikes)`;
    - `tool('chop', at)`;
    - `CHIPS.strike` chips from `(at.x, 1.0, at.z)`.
    - On the last strike the piece breaks.
  - **ask:** it starts the axe job and toasts `${Name}: ${ASK_LINES[id]}`.
  - **burn:**
    - `brand.spend()`;
    - the piece burns for `BURN_SECONDS`;
    - `story('fire', at)`;
    - the fire shows halfway from `at` to `spot`;
    - the trust is charged now.
- **A break,** as any breaker:
  - **The flag:** `setBroken` (`'burnt'` by fire).
  - **The sound and the chips:** `story('timber', at)`, and a burst of `CHIPS.break` chips (`CHIPS.burnt` charcoal chips by fire).
  - **A base piece,** unless fire broke it (its cost came at the lighting): `chargeBreak(…, witnesses(crowd.poses, player, coverOf(beds)), exempt)` and `breakToast`.
  - **The wreck:** no trust. It toasts `SALVAGE_TOAST` after `salvage`, or `WRECK_BURNT_TOAST` when burnt.
  - **Whatever broke it,** the view is reapplied on its next step.
- **The axe job:**
  1. The holder walks from their sim pose to the piece's spot, straight, at `CONFIG.PEOPLE.walk`, in motion `'walk'`.
  2. They chop for `AXE_SECONDS`, motion `'chop'`, with `tool('chop')` every `AXE_KNOCK`.
  3. The piece breaks by `'axe'`, with the holder exempt.
  4. They stand `'idle'` for `AFTER_AXE`.
  5. They go once `!inView`, or after `RELEASE_MAX`.
  - If the piece was broken some other way meanwhile, the job ends with no break.
- **Ewan at work.**
  - **When:** in the day phase, with Ewan's sim pose `activity === 'work'`, `stores.logs ≥ MEND_LOGS` and `mendDue(people, day)`.
  - **What:** he is staged at its spot, motion `'chop'`, facing it, with `tool('hammer', at)` every `MEND_KNOCK` while the player is within `MEND_HEAR`.
  - **Switching:** he goes onto and off that spot only while `!inView('ewan')`.
- **Every step** calls `crowd.stage('work', …)` with Ewan and the axe-holder, or null with nobody.
- **The view** is reapplied only when a counter moves. The counter moves on:
  - a break;
  - a mend;
  - a burn's start or end;
  - a new wreck day;
  - the first step.
- **`onDawn(cycle)`:**
  - every burn still going breaks now, as fire;
  - `mendAtDawn(people, cycle)`, and its toast;
  - the counter moves.
- **`draw(dt)`** calls `debris.update(dt)`.

- [ ] **Step 1: Write the tests** (on `createWorld(SEED)` and `livePeople(newPeople())`; the rig records stages, sounds and toasts):
  - **The strike** (Review Focus 4):
    - **The anchor:** the player at `pen.gate`'s spot, facing it on day 5 at noon, gets one `break` anchor with id `'pen.gate'`, act `'strike'`, prompt 'Break the pen gate', verb 'Break' and priority -1.
    - **Five strikes:** five uses 0.35 s of steps apart set `broke.pen.gate` to 5 and sound `tool('chop')` five times and `story('timber')` once. They toast exactly "You broke the pen gate. Fen won't thank you for it.", and `debris.alive` > 0.
    - **The count shows:** after two strikes, the prompt is 'Break the pen gate (2/5)'.
    - **Too fast:** five uses with no step between break nothing.
  - **Witnesses** (Review Focus 2):
    - the player at `door.hut3`'s spot on day 5, Cass `work` on stage at (12, 48), and eight strikes: Ivo, Oren and Ewan are each 8 lower, and Cass 4 lower;
    - the toast ends " Cass saw you.";
    - the same at night with Cass `sleep`: Cass is unchanged, and the toast has no "saw you".
  - **Fire** (Review Focus 4):
    - **Not standing:** standing with 6 swings, the prompt is 'Break the pen gate (crouch to set it alight)'.
    - **Crouched:** the act is `'burn'`, with prompt 'Set the pen gate alight' and verb 'Burn'.
    - **Lit:** the use leaves 5 swings, sounds `story('fire')`, and Fen's `smash` lands at once.
    - **Burning:** after 5.9 s it is not broken and `fire.shown` is true. At 6.1 s `lookOf` is `'burnt'`, `fire.shown` is false, and there is no second cost.
    - **No brand, no burn:** with 0 swings, no anchor's act is `'burn'`.
  - **The axe:**
    - **The anchor:** with the host's `remembers` true for Bram, and Bram's sim and shown pose `work` at (38, -5.57), the act is `'ask'`, with prompt 'Ask Bram to break the pen gate' and verb 'Ask'. With `remembers` false for everyone, the act is `'strike'`.
    - **Asked:** the use toasts 'Bram: Stand back.'. The work layer then holds `bram` in `'walk'`, then `'chop'` at the spot.
    - **The break:** after the walk plus 3 s it is broken, with the toast "Bram broke the pen gate for you. Fen won't thank you for it.". Bram's trust is unchanged though he stood in sight.
    - **Let go:** with `inView('bram')` false, the layer lets him go after `AFTER_AXE`.
  - **The ram** (Review Focus 5):
    - `ram(38, -12.5, 1)` is `['pen.gate']`, with Fen 8 lower;
    - a second `ram` there is `[]`;
    - `ram(-42, 12.5, 1)` is `['door.healer']`.
  - **`ignite`:**
    - `ignite('door.healer')` is true, and the door is burnt after `BURN_SECONDS`;
    - `ignite('door.healer')` again is false;
    - `ignite('nope')` is false.
  - **Ewan** (Review Focus 3):
    - **Staged:** with `pen.gate` broken on day 5, on day 6 at day-phase t 100, with Ewan's sim pose `work` and `inView('ewan')` false, the work layer holds `{ id: 'ewan', x: 38, z: -11.57, yaw: 0, motion: 'chop' }`.
    - **Hammering:** the first knock comes `MEND_KNOCK` after he is staged, not at once. So 3.1 s of steps, with the player 10 m off, give two `tool('hammer')` sounds. With the player 31 m off they give none.
    - **In view:** with `inView('ewan')` true from the first step, he is never staged.
    - **The dawn:** `onDawn(6)` toasts 'Ewan mended the pen gate overnight.'. `lookOf` is `'intact'` and logs drop by 1.
    - **No logs:** with logs 0, nothing is staged or mended.
  - **A burn at dawn:** lit, then `onDawn` at once, gives `burnt.pen.gate` before the dawn's save would be written (Review Focus 3).
  - **The wreck:**
    - **The anchor:** on day 7, the player at `wreckCell(world, SEED, 7)`'s centre gets a `break` anchor with id `'wreck'`.
    - **Broken:** six strikes add 2 logs and 1 cloth, toast `SALVAGE_TOAST`, and change nobody's trust, with Cass in sight.
    - **Gone:** on day 6 there is no wreck anchor.
  - **The journal open:** `anchors` is `[]`.
  - **The view:** `view.apply` returns true on the first step and false on a step with nothing changed. The root `'breakables'` is in `host.scene` after construction.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/game/breaks.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(game): breaking things: strike, ask an axe, set alight, the truck's ram, and Ewan mending at dawn".

### Task 7: Into the run, and the stage's gate

**Files:**
- **Modify:** `src/game/Game.ts` (hot).
- **Test:** modify `tests/game/game.test.ts`.

**Interfaces:**
- **`Game.breaks: BreakSystem`** (readonly). It is built after the story system, from:
  - `seed`, `world`, `view.scene`, `people` and `player`;
  - `crowd: this.peopleSystem`;
  - `timePoint: () => this.clock.timePoint()`;
  - `brand: { count: () => this.story.items.swings, spend: () => { this.story.items.swings = Math.max(0, this.story.items.swings - 1); } }`;
  - `remembers: (id) => (id === 'bram' || id === 'cass') && remembers(this.people.story.flags, id)`, with `remembers` from stage 5's `src/story/ids.ts`;
  - `audio`, `notify` and `journalOpen`.
- **It is pushed onto `this.systems`** after the story system, so it is stepped, drawn, dawned and freed with the rest. It is built before the constructor's last `compileAll()`.
- Stage 9 calls `game.breaks.ram`, and stage 6 calls `game.breaks.ignite`.

- [ ] **Step 1: Write the tests:**
  - **In the run:** a `rig()` run has `game.breaks` in `game.systems`.
  - **In the last compile:** the last entry of `compiledWith` has a scene holding `'breakables'`, `'breakDebris'` and `'breakFire'`. Extend the probe as it is extended for the trail.
  - **Freed:** `game.dispose()` takes `'breakables'` out of the scene.
  - **The brand:** with `story.items.swings` 2, a burn use through `game.breaks` leaves 1.
  - **The axe gate** (stage 5's flags):
    - on a new run, `game.breaks.host.remembers('bram')` is false;
    - after `game.people.story.flags['m.membram'] = 1`, it is true, and `remembers('cass')` is still false;
    - with `m.memivo` set, `remembers('ivo')` is false, because only Bram and Cass hold axes.
- [ ] **Step 2: Implement.** Keep the `Game.ts` hunk to the import, the field, the construction and the push.
- [ ] **Step 3: Run the stage's gate:** `npm test && npm run typecheck && npm run build`. Expected: all PASS, and the build writes `dist/`.
- [ ] **Step 4: Commit** with the message "feat(game): breakables join the run".

## Self-review notes

**Scope** (the stage 8 row of the roadmap, spec 11.1):
- **Scripted swaps with debris:** Tasks 2 and 3.
- **What breaks things:**
  - you: Tasks 4 and 6;
  - the axes: Tasks 4 and 6, on stage 5's `remembers`, passed in by Task 7;
  - fire: Tasks 3 and 6, from the firebrand;
  - the truck: Task 4's `ramHits` and Task 6's `ram`, a hook only.
- **The trust cost:** Task 4, carried out in Task 6.
- **Ewan's repairs:** Task 4 (the mend), Task 5 (his line) and Task 6 (at work, and the dawn).
- **Save and load:** Tasks 1 and 5. The flags need no save change.
- **The wreck:** Tasks 2, 4 and 6.
- **Left to their own stages:** root walls (stage 6, through `ignite` and a `'root'` row) and driving the truck (stage 9, through `ram`).

**Each hot file has one owner:** `config.ts` is Task 1's, and `Game.ts` is Task 7's. No task edits `main.ts`, `menus.ts`, `journal.ts`, `cast.ts`, `story/missions.ts` or `styles.css`.

**Types stay whole between waves.** Task 1 adds every new union member and the registry:
- `Interaction` `break`, `TrustEvent` `smash`, and `StageLayer` `work`;
- `BreakLook`, `BreakAct` and `Breakable`.

So each wave 2 lane compiles on its own, and Task 6 composes them.

**Low's budget, all of it:**
- the pieces: ≤ 4 draws (Task 2);
- the debris: 1 draw, no shadow (Task 3);
- the fire: 2 draws only while something burns, and no light (Task 3).

Nothing in the composed base is rebuilt in play.

**Old saves and chapter starts** have no `broke.*` flags, so everything stands intact. Stage 2's `chapterSave` needs no change.
