# Endless Overtime and the Hiding Breath Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two changes.
- After night 7 the run goes on without a time limit. The Yard gates stay open, a catch is death, and both vaults
  open every night.
- Hiding runs on an automatic 12 s air / 1.5 s breath cycle, shown by a timer.

**Architecture:**
- **Overtime is a rule question.** Code asks `isOvertime(day)`, which is `day > CONFIG.DAYS`. `CONFIG.DAYS` (7) now
  means "the nights the gates still close".
- **Wall states are generated on demand,** deterministically from the seed. Any code that indexes `layout.states`
  first calls `planThrough(layout, night)`.
- **The breath cycle is a pure core rule** in `src/core/hiding.ts`. `NightFlow` drives it.

**Tech Stack:** TypeScript, Three.js (render only), Vitest. The project lives in `~/Desktop/maze-runner` on branch
`feat/shiftwall`.

**Spec:** `docs/superpowers/specs/2026-11-25-endless-overtime-design.md` (parts 1 and 2, both approved).

## Global Constraints

- `src/core/**` stays pure: no `three`, no DOM, and randomness only through `rngFor`. Same seed and same night means
  the same walls, every time.
- `CONFIG.DAYS` stays 7. Nights 1..7 keep today's rules except for the end of the run. Day 8 and later is overtime.
- **Overtime values:**
  - Husks per night: the last value of `CONFIG.HUSKS_PER_NIGHT`, which is 6.
  - Sectors shifted per night: the last value of `CONFIG.SHIFT_SECTORS`, which is 3.
  - Vault timing: unchanged.
- **Hide values:** `CONFIG.HIDE = { air: 12, breathe: 1.5 }`. It replaces `CONFIG.BREATH`, and `CONFIG.HUSK.sniffGrace`
  is removed.
- **Exact copy:**
  - `'The gates will close one last time.'`
  - `'The gates have failed. The Yard is no longer safe.'`
  - `'The gates stay open.'`
  - the page 4 and page 5 texts in Task 3
  - the meter text `air 12s` / `breathing`
  - the HUD day text `Day 3 / 7` up to day 7, then `Day 8`
- **Saves:** the key stays `shiftwall.save.v1` and the format stays `v: 1`. Saves written before this change must
  still load.
- **Green after every task:**
  - `npx vitest run`
  - `npx tsc --noEmit`
  - `npx tsc --noEmit -p tsconfig.test.json`
  - `npm run build`
- **Commits:** every commit ends with these lines:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01FhFR5RyQNZaz7tUzS5mz77
  ```
  Never push.

## Review Focus

1. **Continue into overtime.** A save from the dawn of cycle 7 or later must rebuild the same walls as an unbroken
   run, keep the map's stale marks right, and show the "gates have failed" warning once. The same goes for a sleep
   or a catch that wakes the player past the dawn of day 7 without the clock's own dawn event.
   - Tests: Task 1, "lazy equals up-front" and "loads a day-20 save"; Task 3, `overtimeEntered`.
2. **A save written before this change** (cycle ≤ 6, seen ≤ 18) still loads. Test: Task 1, save test.
3. **Very long runs (day 30 and later):** no state index out of range, no 16-bit overflow, and the per-night tables
   are defined.
   - Tests: Task 1, `wallsAt` on night 30 and a map cell seen at state 90; Task 2, `husksOnNight(50)`.
4. **Breathing out beside a Husk.** A Husk mid-sniff, or one looking your way, finds you during the 1.5 s. Your slip
   back in is then flushed. Tests: Task 4, the husk and nightFlow tests.
5. **Input during the breath.** Moving cancels the way back. E-hide restarts the 12 s. A catch, flush or wake during
   the breath clears it, so the meter never goes stale. Tests: Task 4, nightFlow; Task 5, meter.

---

### Task 1: Endless wall plan, map memory and save bounds

**Files:**
- Modify: `src/core/shiftWalls.ts` (`planNights`, new `extendNights`, `shiftSectorCount`)
- Modify: `src/core/layout.ts` (new `planThrough`; the `states` doc comment no longer says "Length 22")
- Modify: `src/core/timeline.ts` (`shiftPoseAt` and `wallsAt` plan ahead)
- Modify: `src/core/mapMemory.ts` (`Int32Array`; `LAST_STATE` removed; the stale masks grow)
- Modify: `src/core/save.ts` (`loadGame` bounds)
- Test: `tests/core/shiftWalls.test.ts`, `tests/core/timeline.test.ts`, `tests/core/mapMemory.test.ts`,
  `tests/core/save.test.ts`

**Interfaces:**
- Produces:
  - `shiftSectorCount(night: number): number`. It returns `CONFIG.SHIFT_SECTORS[Math.min(night, CONFIG.SHIFT_SECTORS.length) - 1]`.
  - `planNights(seed: number, parts: WallParts, throughNight: number = CONFIG.DAYS): NightPlan`.
  - `extendNights(seed: number, parts: WallParts, plan: NightPlan, throughNight: number): void`. It appends nights
    the plan lacks, up to `throughNight`, and does nothing when they are already planned.
  - `planThrough(layout: Layout, night: number): void` (in `layout.ts`). It calls
    `extendNights(layout.seed, layout, layout, night)`.
  - **Rule:** every function that indexes `layout.states` calls `planThrough` first. For state `k`, the night it
    needs is `Math.ceil(k / CONFIG.WAVE_TIMES.length)`; for a time point, it is `tp.day`.
- Consumes: nothing new.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/core/shiftWalls.test.ts
test('planning nights on demand gives exactly the states planned up front', () => {
  const parts = /* WallParts of buildLayout(seed), as the file's other tests get them */;
  const upFront = planNights(seed, parts, 12);
  const lazy = planNights(seed, parts);            // nights 1..7
  expect(lazy.states).toHaveLength(22);
  extendNights(seed, parts, lazy, 9);
  extendNights(seed, parts, lazy, 12);
  extendNights(seed, parts, lazy, 10);             // already planned: no change
  expect(upFront.states).toHaveLength(12 * 3 + 1);
  expect(lazy.states).toEqual(upFront.states);
  expect(lazy.shiftedSectors).toEqual(upFront.shiftedSectors);
  expect(lazy.fallbacks).toBe(upFront.fallbacks);
});

test('overtime nights shift the last SHIFT_SECTORS count', () => {
  expect([1, 4, 7, 8, 30].map(shiftSectorCount)).toEqual([2, 3, 3, 3, 3]);
});

test('every overtime wall state keeps every non-vault cell reachable from the Yard', () => {
  // seeds 1 and 2; nights 8..15; walls from wallsForState(parts, state, { gatesClosed: false, openVaults: [] });
  // bfsDistances(walls, [YARD_CENTRE]) >= 0 for every cell not in a vault.
});

// tests/core/timeline.test.ts
test('wallsAt plans the walls it needs, however late the night', () => {
  const w = createWorld(7);
  const walls = wallsAt(w, { day: 30, phase: 'night', t: 80 });
  expect(walls).toHaveLength(EDGE_COUNT);
  expect(w.states.length).toBeGreaterThanOrEqual(30 * 3 + 1);
});

// tests/core/mapMemory.test.ts
test('a cell seen at state 90 (night 30) is kept and judged against later waves', () => {
  const w = createWorld(7);
  const saved = new Array(CELL_COUNT).fill(-1); saved[100] = 90;
  const m = new MapMemory(saved);
  expect(m.seen[100]).toBe(90);
  expect(() => m.isStale(w, 100, 96)).not.toThrow();
  expect(() => m.knownWalls(w, 96)).not.toThrow();
});

// tests/core/save.test.ts
test('loads a save from day 20 of overtime', () => { /* cycle 20, seen max 60 → loads */ });
test('rejects a seen index beyond its own dawn', () => { /* cycle 3, one seen of 10 → null */ });
test('a save written before overtime still loads', () => { /* cycle 6, seen values -1..18 → loads, same data */ });
```

- [ ] **Step 2: Run them and see them fail.** Run `npx vitest run tests/core`. Expected: FAIL (`extendNights` and
  `shiftSectorCount` are not exported, there is no day-30 state, and the cycle-20 save is rejected).

- [ ] **Step 3: Implement.**
  - `planNights` becomes: make the base plan (`states[0]` all zeros), then `extendNights(..., throughNight)`.
  - `extendNights` continues from `(plan.states.length - 1) / 3 + 1` using today's per-night loop, with
    `shiftSectorCount(night)` in place of `CONFIG.SHIFT_SECTORS[night - 1]`.
  - In `timeline.ts`, `shiftPoseAt` and `wallsAt` call `planThrough(layout, tp.day)` first.
  - In `mapMemory.ts`:
    - `seen` becomes an `Int32Array`.
    - The constructor keeps any whole `k >= 0`.
    - `staleMasks` extends its cached masks when `L.states` has grown.
    - `isStale`, `knownWalls` and `mapWallsAt` plan through the night of the highest index they read.
  - In `save.ts`, `loadGame` accepts `cycle` as any whole number `>= 1`, and each `seen` entry as whole in
    `-1..cycle * CONFIG.WAVE_TIMES.length`. Update the `SaveData.cycle` doc comment.

- [ ] **Step 4: Measure the cost of planning one night.** For seeds 1, 2 and 3, time `planThrough` from night 8 to
  night 40, for example with `performance.now()` around it in a throwaway test you then delete. Put the milliseconds
  per night in your report. If any night takes more than 20 ms, report DONE_WITH_CONCERNS.

- [ ] **Step 5: Run everything.** Run the four green checks from the Global Constraints. Expected: all pass. Update
  existing tests that asserted `LAST_STATE` or the 7-night cap, so they assert the new bounds instead.

- [ ] **Step 6: Commit** with the message `feat(core): plan wall states night by night, without an end`.

---

### Task 2: The endless clock and the overtime rules

**Files:**
- Modify: `src/config.ts` (the `DAYS` doc comment: the nights whose gates close; overtime follows)
- Modify: `src/core/rules.ts` (new helpers; `caughtEndsRun`)
- Modify: `src/core/clock.ts` (no `timeUp`; days unbounded; overtime gate events)
- Modify: `src/core/timeline.ts` (`gatePoseAt`, vault nights)
- Modify: `src/game/runFlow.ts` (no `timeUp`)
- Modify: `src/core/save.ts` (`shouldAutosave`)
- Modify: `src/game/interact.ts` (`canSleep`)
- Modify: `src/game/nightFlow.ts` (`spawnHusks`)
- Modify: `src/ui/debug.ts` (`nextWaveJump`, `nextDawnCycle`)
- Modify: `src/game/Game.ts` (drop the `timeUp` branch)
- Test: `tests/core/rules.test.ts`, `clock.test.ts`, `timeline.test.ts`, `save.test.ts`,
  `tests/game/runFlow.test.ts`, `interact.test.ts`, `nightFlow.test.ts`, `tests/ui/debug.test.ts`

**Interfaces:**
- Consumes: `planThrough` (Task 1). `wallsAt` already plans ahead.
- Produces, all in `rules.ts` and importing only `CONFIG`:
  - `isOvertime(day: number): boolean`, which is `day > CONFIG.DAYS`.
  - `vaultOpensOn(nights: readonly number[], day: number): boolean`, which is
    `nights.includes(day) || isOvertime(day)`.
  - `husksOnNight(night: number): number`. It returns `CONFIG.HUSKS_PER_NIGHT[Math.min(night, length) - 1]`.
  - `caughtEndsRun(nightDay)`, which becomes `isOvertime(nightDay)`.
- Changes elsewhere:
  - `ClockEvent` and `FlowEvent` lose `timeUp`.
  - `shouldAutosave(day, status)` becomes `status === 'playing'`.

- [ ] **Step 1: Write the failing tests**

```ts
// rules
expect([6, 7, 8, 40].map(caughtEndsRun)).toEqual([false, false, true, true]);
expect([1, 7, 8, 50].map(husksOnNight)).toEqual([2, 6, 6, 6]);
expect(vaultOpensOn([2, 4, 6], 7)).toBe(false);
expect(vaultOpensOn([2, 4, 6], 8)).toBe(true);

// clock: runs on past day 7 and never ends the run
const c = new GameClock(VAULT_NIGHTS, { day: 7, phase: 'dusk', t: 0 });
const ev = advanceBy(c, 3 * CYCLE);                 // CYCLE = DAY + DUSK + NIGHT + DAWN; advance in 1 s steps and
                                                    // record [event, c.day after the step] pairs, since gate and vault events carry no day
expect(c.day).toBe(10);
expect(ev.some((e) => (e.type as string) === 'timeUp')).toBe(false);
// gates: dusk of day 7 still closes, the dawn ending night 7 still reopens, and nothing after that
expect(gateEvents(ev)).toEqual([['gatesClosing', 7], ['gatesOpening', 7]]);   // day each fired on
// both vaults open, warn and close on night 8
expect(vaultEvents(ev, 8)).toEqual([['vaultOpen', 0], ['vaultOpen', 1], ['vaultWarn', 0], ['vaultWarn', 1], ['vaultClosed', 0], ['vaultClosed', 1]]);
expect(vaultEvents(ev, 7)).toEqual([]);

// timeline
expect(gatePoseAt({ day: 7, phase: 'night', t: 10 })).toBe(1);
expect(gatePoseAt({ day: 7, phase: 'dawn', t: 15 })).toBe(0);
expect(gatePoseAt({ day: 8, phase: 'dusk', t: 60 })).toBe(0);
expect(gatePoseAt({ day: 8, phase: 'night', t: 10 })).toBe(0);
// a vault whose nights are [2, 4, 6] is open at night 8, t 90, and shut at night 7, t 90
// wallsAt on night 8 leaves every gate edge open, so the Yard is reachable from outside

// runFlow
// caught on night 7 → countCaught, wake cycle 8 toYard, dawn, save cycle 8
// caught on night 8 → [countCaught, clearSave, end(false)]
// sleep on night 7 → wake 7, dawn, save 7

// save
expect(shouldAutosave(7, 'playing')).toBe(true);
expect(shouldAutosave(40, 'playing')).toBe(true);
expect(shouldAutosave(3, 'won')).toBe(false);

// interact
expect(canSleep({ day: 7, phase: 'night', t: 1 })).toBe(true);
expect(canSleep({ day: 8, phase: 'night', t: 1 })).toBe(false);
expect(canSleep({ day: 8, phase: 'dusk', t: 60 })).toBe(false);

// debug
expect(nextWaveJump({ day: 7, phase: 'dawn', t: 1 })).toEqual({ day: 8, phase: 'night', t: CONFIG.WAVE_TIMES[0] - 0.1 });
expect(nextDawnCycle({ day: 9, phase: 'day', t: 0 })).toBe(9);

// nightFlow
expect(spawnHusks(world, 9)).toHaveLength(6);
```

- [ ] **Step 2: Run them and see them fail.** Run `npx vitest run tests/core tests/game tests/ui`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - **Clock** (`checkDay`, `scheduleFor`, `GameClock`):
    - `checkDay` only requires a whole day `>= 1`.
    - `scheduleFor` adds `gatesClosing` at dusk and `gatesOpening` at dawn only when `!isOvertime(day)`, and adds
      vault events when `vaultOpensOn(nights, day)`.
    - `GameClock` loses `timeUpPending`, `frozen`, `endRun` and the last-dawn check. `enterNextPhase` returns
      nothing.
  - **`timeline.ts`:**
    - `gatePoseAt` returns 0 when `isOvertime(tp.day)`.
    - `isVaultNight` uses `vaultOpensOn`.
  - **The rest:**
    - `canSleep` refuses when `isOvertime(tp.day)`, in place of `tp.day >= CONFIG.DAYS`.
    - `spawnHusks` uses `husksOnNight`.
    - The debug jumps lose their `CONFIG.DAYS` caps. They keep their `| null` return types, so the callers in `Game`
      stay as they are, but they no longer return null for a late day.
    - `Game.onClockEvent` loses its `timeUp` line.
  - Update the doc comments that say "last day", "1..DAYS" or "the loss".

- [ ] **Step 4: Run everything.** Run the four green checks. Expected: all pass. Rewrite the existing tests that
  pinned `timeUp`, the night-6 and night-7 run end, or the last-day sleep refusal, so they pin the new rules instead.

- [ ] **Step 5: Commit** with the message `feat: no time limit; from day 8 the gates stay open and a catch ends the run`.

---

### Task 3: Overtime warnings, the HUD day and the vault pages

**Files:**
- Create: `src/game/overtime.ts`
- Modify: `src/game/Game.ts` (toasts from clock events and at start)
- Modify: `src/ui/hud.ts` (`hudDay`, `dayLabel`, the `overtime` class)
- Modify: `src/ui/styles.css` (a warning red for `.overtime` on the day chip)
- Modify: `src/core/pages.ts` (pages 4 and 5)
- Test: `tests/game/overtime.test.ts`, `tests/ui/hud.test.ts`, and the test file that covers the page hints (find it
  with `grep -rln "hintFor\|I never dared" tests`)

**Interfaces:**
- Consumes: `isOvertime` (Task 2), and `ClockEvent` without `timeUp` (Task 2).
- Produces:
  - `GATES_LAST`, `GATES_FAILED`, `GATES_OPEN`: the three exact strings from the Global Constraints.
  - `overtimeToast(e: ClockEvent): string | null`. It returns:
    - `GATES_LAST` for the dusk `phase` event of day 7
    - `GATES_OPEN` for every dusk `phase` event of day 8 and later
    - null otherwise
  - `overtimeEntered(prevDay: number, day: number): boolean`. It is true when `prevDay <= CONFIG.DAYS` and
    `day > CONFIG.DAYS`. Both are HUD days (`hudDay`). The crossing is the only trigger for `GATES_FAILED`. It
    catches every route into overtime:
    - the clock's own dawn of day 7
    - a sleep or a catch that wakes past it (`wakeAtDawn` emits no phase event)
    - a debug jump
    - a Continue, since `Game` starts with `prevDay = 0`
  - `dayLabel(day: number): string`. It returns `` `Day ${day} / ${CONFIG.DAYS}` `` up to `CONFIG.DAYS`, then
    `` `Day ${day}` ``.
  - `hudDay(tp)` loses its `Math.min` cap.

- [ ] **Step 1: Write the failing tests**

```ts
expect(overtimeToast({ type: 'phase', phase: 'dusk', day: 6 })).toBeNull();
expect(overtimeToast({ type: 'phase', phase: 'dusk', day: 7 })).toBe('The gates will close one last time.');
expect(overtimeToast({ type: 'phase', phase: 'dawn', day: 7 })).toBeNull();   // the crossing check shows that one
expect(overtimeToast({ type: 'phase', phase: 'dusk', day: 8 })).toBe('The gates stay open.');
expect(overtimeToast({ type: 'phase', phase: 'dusk', day: 23 })).toBe('The gates stay open.');
expect(overtimeToast({ type: 'phase', phase: 'night', day: 8 })).toBeNull();
expect(overtimeToast({ type: 'wave', day: 8, wave: 1 })).toBeNull();
expect(GATES_FAILED).toBe('The gates have failed. The Yard is no longer safe.');
expect(overtimeEntered(7, 8)).toBe(true);     // the dawn after night 7
expect(overtimeEntered(6, 8)).toBe(true);     // caught on night 6: woken straight into day 8
expect(overtimeEntered(0, 12)).toBe(true);    // Continue into day 12
expect(overtimeEntered(0, 5)).toBe(false);    // Continue into day 5
expect(overtimeEntered(8, 9)).toBe(false);    // already in overtime: once only
expect(overtimeEntered(7, 7)).toBe(false);

expect(hudDay({ day: 7, phase: 'dawn', t: 0 })).toBe(8);
expect(hudDay({ day: 30, phase: 'night', t: 0 })).toBe(30);
expect([3, 7, 8, 12].map(dayLabel)).toEqual(['Day 3 / 7', 'Day 7 / 7', 'Day 8', 'Day 12']);

// pages: hint 4 contains 'After the seventh night, when the gates fail, it opens every night.'
//        hint 5 contains ', then every night once the gates have failed.' and no longer contains 'not a night more'
```

- [ ] **Step 2: Run them and see them fail.** Run `npx vitest run tests/game/overtime.test.ts tests/ui tests/core`.
  Expected: FAIL.

- [ ] **Step 3: Implement.**
  - `Game.onClockEvent` shows `overtimeToast(e)` through `this.ui.notify` when it is not null.
  - `Game` keeps the HUD day it last saw (starting at 0). Every update, after the clock and any wake, it calls
    `overtimeEntered(last, hudDay(tp))`. On true it notifies `GATES_FAILED`. It then stores the new day.
  - The HUD writes `dayLabel(day)`. The day chip toggles the `overtime` class when `day > CONFIG.DAYS`.
  - **The page texts, exactly:**
    - Page 4: `` `There is a sealed dead end in ${spot(v.cell)}. The door only opens on ${formatNights(v.nights)}, between the second and third waves of the dark, and it closes again before dawn. After the seventh night, when the gates fail, it opens every night. A page is waiting inside. I never dared.` ``
    - Page 5: `` `A second sealed dead end lies in ${spot(v.cell)}. Its door opens on ${formatNights(v.nights)}, then every night once the gates have failed. The last page is in there. Run when the wall starts to grind.` ``
  - Check that the journal's Pages tab still fits the longer page 4. The `fitPages` path has its own tests; run
    them.

- [ ] **Step 4: Run everything.** Run the four green checks. Expected: all pass.

- [ ] **Step 5: Commit** with the message `feat: warn as the gates fail, show overtime days, vault pages say every night`.

---

### Task 4: Hiding on a 12-second breath (the rule and the night)

**Files:**
- Modify: `src/config.ts` (`HIDE` replaces `BREATH`; drop `HUSK.sniffGrace`)
- Modify: `src/core/hiding.ts` (a rewrite: the air cycle)
- Modify: `src/core/husk.ts` (`PlayerView` loses `holdingBreath`; a sniff never finds a hidden player)
- Modify: `src/game/nightFlow.ts` (drives the cycle)
- Modify: `src/game/input.ts` (drop `holdBreath`)
- Modify: `src/game/Game.ts` (the `night.step` call; the breath sound)
- Test: `tests/core/hiding.test.ts`, `tests/core/husk.test.ts`, `tests/game/nightFlow.test.ts`,
  `tests/game/input.test.ts`

**Interfaces:**
- Produces, in `hiding.ts`:
  - `interface AirState { breathing: boolean; left: number }`. `left` is the seconds left of the current part of
    the cycle.
  - `newAir(): AirState`, which is `{ breathing: false, left: CONFIG.HIDE.air }`.
  - `type AirEvent = 'none' | 'out' | 'in'`.
  - `stepAir(s: AirState, dt: number): AirEvent`.
    - While holding, `left` falls. Reaching 0 returns `'out'`, with `breathing: true` and `left: CONFIG.HIDE.breathe`.
    - While breathing, `left` falls. Reaching 0 returns `'in'`, with `breathing: false` and `left: CONFIG.HIDE.air`.
    - At most one event per call. Leftover dt is dropped.
- Produces, in `nightFlow.ts`:
  - `readonly air: AirState`.
  - `breathingAt: number`: the hide spot being breathed out of, -1 when none.
  - `airEvent: AirEvent`: what the last step did. It replaces `gasped`.
  - `step(dt: number, moving: boolean, p: PlayerState, boxes: BoxSource): HuskEvent`.
  - `breathMeter()` keeps its name and type until Task 5. It returns `air.left / HIDE.air` while hidden,
    `1 - air.left / HIDE.breathe` while breathing out, and undefined otherwise.

- [ ] **Step 1: Write the failing tests**

```ts
// hiding
const s = newAir();
for (let i = 0; i < 119; i++) expect(stepAir(s, 0.1)).toBe('none');   // 11.9 s
expect(stepAir(s, 0.1)).toBe('out');
expect(s).toEqual({ breathing: true, left: 1.5 });
for (let i = 0; i < 14; i++) expect(stepAir(s, 0.1)).toBe('none');
expect(stepAir(s, 0.1)).toBe('in');
expect(s).toEqual({ breathing: false, left: 12 });
expect(stepAir(newAir(), 100)).toBe('out');               // one event per call, nothing carried over
// (compare floats with toBeCloseTo where the sums need it)

// husk
test('a sniff never finds a player hidden in that spot', /* hidden for the whole sniffTime → never 'flush'; mode goes back to 'search' */);
test('a player breathing out beside a sniffing Husk is spotted', /* hiddenIn -1, standing at the spot's anchor → mode 'chase' */);

// nightFlow
test('after 12 s hidden the player steps out to breathe, and 1.5 s later slips back into the same spot', /* airEvent 'out' then 'in'; breathingAt = id then -1; hiddenIn -1 then id */);
test('moving while breathing out cancels the way back', /* step(…, moving true) → breathingAt -1; 3 s more → still not hidden */);
test('E out and E back in restarts the 12 s', /* hide, 10 s, stepOut, hide, 11 s → still hidden, no 'out' */);
test('a reset or a flush during the breath clears it', /* breathingAt -1 and air back to 12 after reset(); likewise after a flush */);
test('a Husk that sees the breath tears the spot open when the player slips back in', /* Husk 3 m in front of the spot, facing it, by night: no event while hidden; spots the player at 'out'; 'flush' comes back within 3 s of the 'in' */);

// input
// InputFrame has no holdBreath; Space does nothing
```

- [ ] **Step 2: Run them and see them fail.** Run `npx vitest run tests/core tests/game`. Expected: FAIL.

- [ ] **Step 3: Implement.** `NightFlow.step` runs the air cycle before the Husks step:
  - **While hidden:** call `stepAir`. On `'out'`, remember the spot in `breathingAt` and leave it without facing
    out (`leave(p, boxes, false)`, today's manual step-out path). Leaving must not clear `breathingAt`.
  - **While breathing out:**
    - If `moving`, set `breathingAt = -1` and reset `air`.
    - Otherwise call `stepAir`. On `'in'`, call `hide(breathingAt, p)`, which sets `justHid` so a Husk that just saw
      you flushes, then set `breathingAt = -1`.
  - **Manual changes:** manual `hide`, manual `stepOut`, a flush, and `reset()` all reset `air`, set
    `breathingAt = -1`, and set `airEvent = 'none'`.
  - **Noise:** `view.noisy` is `p.noisy` alone. Breathing is silent.
  - **Game:**
    - Pass `input.forward !== 0 || input.strafe !== 0` as `moving`.
    - Call `this.audio.gasp()` when `night.airEvent === 'out'`. This is only the player's own breath sound; it
      makes no noise to the Husks.
  - **Husks:** in `husk.ts`, remove the sniff's flush line and the `holdingBreath` field. Rewrite the `noisy` doc
    comment as "sprinting".

- [ ] **Step 4: Run everything.** Run the four green checks. Expected: all pass. Delete the old `BreathState` and
  `stepBreath` tests along with the code.

- [ ] **Step 5: Commit** with the message `feat: hiding holds your breath for 12 s, then you step out for 1.5 s to breathe`.

---

### Task 5: The air timer on screen and the controls list

**Files:**
- Modify: `src/core/hiding.ts` (`HideMeter`, `hideMeter`)
- Modify: `src/game/nightFlow.ts` (`hideMeter()` replaces `breathMeter()`)
- Modify: `src/game/gameUi.ts` (`hide: night.hideMeter()`)
- Modify: `src/ui/hud.ts` (`HudState.hide` replaces `breath`; `hideMeterText`; the label shows the text)
- Modify: `src/ui/styles.css` (a different fill colour while breathing)
- Modify: `src/ui/controls.ts` (the Space row is gone; a new `E (hidden)` row)
- Test: `tests/core/hiding.test.ts`, `tests/game/nightFlow.test.ts`, `tests/ui/hud.test.ts`,
  `tests/ui/controls.test.ts`

**Interfaces:**
- Consumes: `AirState`, `newAir`, `stepAir`, and `NightFlow.breathingAt` (Task 4).
- Produces:
  - `interface HideMeter { breathing: boolean; fill: number; seconds: number }`.
  - `hideMeter(s: AirState): HideMeter`. `fill` is `left / air` while holding and `1 - left / breathe` while
    breathing. `seconds` is `Math.ceil(left)`.
  - `NightFlow.hideMeter(): HideMeter | undefined`. It is defined only while hidden or breathing out.
  - `hideMeterText(m: HideMeter): string`. It returns `'breathing'` while breathing, else `` `air ${m.seconds}s` ``.

- [ ] **Step 1: Write the failing tests**

```ts
expect(hideMeter(newAir())).toEqual({ breathing: false, fill: 1, seconds: 12 });
// after stepAir to 'out': { breathing: true, fill: 0, seconds: 2 }
expect(hideMeterText({ breathing: false, fill: 1, seconds: 12 })).toBe('air 12s');
expect(hideMeterText({ breathing: false, fill: 0.5, seconds: 6 })).toBe('air 6s');
expect(hideMeterText({ breathing: true, fill: 0.3, seconds: 2 })).toBe('breathing');
// nightFlow: hideMeter() is undefined out in the open, defined while hidden and while breathing out, undefined again after reset()
// controls:
expect(CONTROLS_LINE).toBe('WASD move · Shift sprint · E use · F lantern · Tab journal · Esc pause');
// GAME_CONTROLS keys include 'E (hidden)' and no longer 'Space (hold)'
```

- [ ] **Step 2: Run them and see them fail.** Run `npx vitest run tests/core/hiding.test.ts tests/game tests/ui`.
  Expected: FAIL.

- [ ] **Step 3: Implement.**
  - The meter is shown while `hide` is set. Its label is `hideMeterText(hide)`, its fill is `scaleX(fill)`, and it
    gets a `breathing` class while breathing.
  - The new controls row is exactly:
    `{ keys: 'E (hidden)', action: 'Step out of the vines. Hidden, you hold your breath for 12 s, then step out to breathe for 1.5 s and slip back in. Move to stay out' }`
  - The Space row is deleted. Update the controls test's key list to match.

- [ ] **Step 4: Run everything.** Run the four green checks. Expected: all pass.

- [ ] **Step 5: Commit** with the message `feat(ui): an air timer while hidden; Space leaves the controls list`.
