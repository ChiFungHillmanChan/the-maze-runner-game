# The Maze of Forgotten Names, stage 1: endings spine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the game its 20 endings as data, an endings book that outlives every run, the continue rules for each kind of ending, and an ending card. Death becomes ending 10, and today's win counts as ending 1 or 2 until stage 6 builds the real exit.

**Architecture:**
- **Pure, in `src/story`:**
  - `endings.ts`, the twenty endings as data;
  - `book.ts`, the book's read, record and merge.
- **Storage, in `src/core/save.ts`:** the book under its own key, beside the settings and never in a slot. Export and Import carry it.
- **The run, in `src/game/runFlow.ts`:** each ending becomes flow actions. Game carries them out and asks `main.ts` to write the book.
- **Screens, in `src/ui`:**
  - an ending card for ordinary endings;
  - an ending title on the end screen for exit and final endings;
  - an Endings tab in the journal;
  - an Endings button on the title screen.

**Tech Stack:** TypeScript, Vite, vitest, Three.js 0.187. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-30-maze-of-forgotten-names-design.md`, sections 7.1, 10.1–10.5. Roadmap: `docs/superpowers/plans/2026-11-30-forgotten-names-roadmap.md`.

**Branch:** `feat/forgotten-names`, the master plan's one branch, cut from `design/maze-of-forgotten-names`. Nothing is pushed until the master plan's end; never push to `main`.

**Execution method (owner, 2026-11-30; see the master plan, `2026-11-30-forgotten-names-roadmap.md`):**
- **Subagents, as fast as possible.**
  - Task 1 runs first, then Task 2.
  - Then Tasks 3, 4, 5 and 6 run in parallel. Tasks 5 and 6 both touch `menus.ts` and `styles.css`, so they merge in order: 5, then 6.
  - Task 7 runs last.
- **No review while building.**
- **Each task runs only its own unit tests and `npm run typecheck`.** The "watch it fail" step may be skipped for speed.
- **The stage ends with one `npm test`.**
- **The browser check moves to the master plan's end-to-end test,** along with the review and its fixes.

## Global Constraints

- `src/core`, `src/people` and `src/story` stay pure (`tests/purity.test.ts`): no three, no DOM, and randomness only through `rngFor`.
- Nothing that reads or writes storage throws. Blocked or throwing storage, bad JSON and wrong shapes all read as "nothing stored", which is the convention of `src/core/save.ts`.
- **Storage keys keep the `shiftwall.*` prefix.** The book's key is `shiftwall.endings.v1`.
- **The book is one per browser, kept apart from the three save slots.** A New Game, `clearSlot` or a death never clears it. It goes out with Export and comes in with Import (spec 10.2).
- **Ending kinds and continue rules (spec 10.1):**
  - ordinary endings are 9–19 and go on from the dawn before;
  - exit endings are 1, 2, 3, 4 and 8 and offer a retry;
  - final endings are 5, 6, 7 and 20 and end the run.
- **A full card the first time an ending is reached; a short card after** (spec 10.1, step 5).
- **The player reads English** (spec 12). New text never says "runner" or "cage". `tests/ip-names.test.ts` must still pass.
- **Every new screen works by tap or click.** There are no new keys.
- **Hot files:** `src/game/Game.ts`, `src/main.ts`, `src/ui/menus.ts` and `src/styles.css`. Before editing one, run `git log -3 --oneline origin/main -- <file>`. Rebase if it has moved, and keep each hunk small.
- **The repo is public.** No secrets, local paths or usernames in commits.
- **Manual checks use a throwaway Chrome profile and save slot 3 only.** Never slots 1–2.
- **The review comes after the whole master plan, not after each task** (owner, 2026-11-30).

## Review Focus

1. **Storage blocked or throwing (a private window).** Endings still play, nothing throws, and a second death in the same session gets the short card, not the full one again. Test: Task 3 (throwing KV) and Task 7 (`onEnding` answers `false` on the second call even when every write is refused).
2. **A damaged or hand-edited book in storage** has unknown numbers, bad days or huge counts. It is read leniently, and the title and journal still open. Test: Task 2 (`readBook`).
3. **Importing an older export with no book, or with a damaged one.** The save still imports, and the browser's book never loses an ending. Test: Task 3 (`importSave`) and Task 7 (the merge on import).
4. **Two tabs writing the book.** An ending one tab recorded is not wiped by the other's later write. Test: Task 3 (`saveBook` merges with what is stored).
5. **A key press or a Husk while the full card is up.** The run is held, so no catch and no clock happen under the card. Test: Task 7 (`menuOpen` is true while the card is open).

---

### Task 1: The twenty endings as data

**Files:**
- Create: `src/story/endings.ts`
- Test: `tests/story/endings.test.ts`

**Interfaces:**
- Produces:
  - `type EndingNo = 1 | 2 | … | 20`;
  - `ENDING_NOS: readonly EndingNo[]`;
  - `type EndingKind = 'standard' | 'hard' | 'bad' | 'hidden' | 'true'`;
  - `type EndingAfter = 'ordinary' | 'exit' | 'final'`;
  - `interface EndingDef { n: EndingNo; name: string; kind: EndingKind; after: EndingAfter; reveals: string; needs: readonly EndingNo[]; needsNote?: string }`;
  - `ENDINGS: readonly EndingDef[]`;
  - `endingDef(n: EndingNo): EndingDef`;
  - `isEndingNo(x: unknown): x is EndingNo`;
  - `opensFrom(n: EndingNo): EndingNo[]`;
  - `endingTitle(n: EndingNo): string`;
  - `KIND_LABELS: Record<EndingKind, string>`.

- [ ] **Step 1: Write the failing tests** in `tests/story/endings.test.ts`:
  - `numbers 1 to 20 in order`: `ENDINGS.map(e => e.n)` equals `[1, 2, …, 20]`, and `ENDING_NOS` is the same list.
  - `kinds by number`:
    - hard `[1, 8, 13, 14, 18]`;
    - standard `[2, 4, 12, 16, 17]`;
    - bad `[5, 6, 9, 10, 15]`;
    - hidden `[3, 7, 11, 19]`;
    - true `[20]`.
  - `after by number`:
    - exit `[1, 2, 3, 4, 8]`;
    - final `[5, 6, 7, 20]`;
    - ordinary `[9, 10, …, 19]`.
  - `needs follow the unlock chains`:
    - 5 → `[9]`; 6 → `[9]`; 7 → `[9, 13]`; 8 → `[7, 12]`; 19 → `[11]`;
    - 20 → `[1, …, 19]`;
    - every other ending → `[]`.
  - `needs notes`:
    - 5 and 6: `'finding the false name'`;
    - 8: `'someone stays at the exit'`;
    - no other ending has a note.
  - `names`: each name is exactly as in the table in Step 3.
  - `opensFrom`:
    - `opensFrom(9)` → `[5, 6, 7, 20]`;
    - `opensFrom(11)` → `[19, 20]`;
    - `opensFrom(20)` → `[]`.
  - `isEndingNo`: true for `1` and `20`; false for `0`, `21`, `2.5`, `'3'` and `null`.
  - `endingTitle(10)` is `'Ending 10 · Died in the Maze'`.
  - `KIND_LABELS` maps standard to `'Standard'`, hard to `'Hard'`, bad to `'Bad'`, hidden to `'Hidden'` and true to `'True ending'`.

- [ ] **Step 2: Run `npx vitest run tests/story/endings.test.ts`.** Expected: it fails, because the module isn't found.

- [ ] **Step 3: Write `src/story/endings.ts`.**
  - `ENDINGS` is one literal array built from this table. The `reveals` copy is fixed here; the writer may replace it in a later stage.

| n | name | kind | reveals |
|---|---|---|---|
| 1 | All Together | hard | what lies outside the maze |
| 2 | Someone Missing | standard | when you leave, the maze swallows a stranger to replace you |
| 3 | Not One Shot | hidden | the base's houses were built by an earlier group who stayed |
| 4 | Staying Behind | standard | Hollis once stayed behind the same way |
| 5 | Alone | bad | years have passed outside |
| 6 | The Last Bullet | bad | how the first people ended |
| 7 | The Heart | hidden | the heart holds the memory of the maker's child |
| 8 | The Maker | hard | who the maker is and whom she keeps remembering |
| 9 | Nobody Remembers You | bad | how people vanished before, and that someone uses a false name |
| 10 | Died in the Maze | bad | how Husks eat memories |
| 11 | Your Own Husk | hidden | who you were outside |
| 12 | Where the Gun Came From | standard | the first people brought the gun, and it is his |
| 13 | Following a Husk Home | hard | Husks are born inside the roots |
| 14 | The Top of the Wall | hard | the maze's shape: the garden |
| 15 | The Wrong Wall | bad | the maze feels pain |
| 16 | Forgetting | standard | the happiest people in the base have drunk it |
| 17 | The Newcomer | standard | they come from the same place as you |
| 18 | The Maze's Own | hard | the maze is looking for a new keeper |
| 19 | The Twenty-First | hidden | a Husk that remembers being human |
| 20 | Giving It Back | true | the whole truth |

  - `after`, `needs` and `needsNote` take the values the Step 1 tests pin.
  - `endingDef` reads a map built once from `ENDINGS`.
  - `opensFrom` lists, in number order, the endings whose `needs` include `n`.

- [ ] **Step 4: Run `npx vitest run tests/story/endings.test.ts`.** Expected: PASS.

- [ ] **Step 5: Commit.** `git add src/story/endings.ts tests/story/endings.test.ts`, then commit with the message "feat(story): the twenty endings as data".

### Task 2: The endings book (pure)

**Files:**
- Create: `src/story/book.ts`
- Test: `tests/story/book.test.ts`

**Interfaces:**
- Consumes:
  - `EndingNo`, `ENDINGS`, `endingDef` and `isEndingNo` (Task 1);
  - `LAST_DAY` (1001) from `src/people/state.ts`.
- Produces:
  - `interface BookEntry { firstDay: number; times: number }`;
  - `type EndingsBook = Partial<Record<EndingNo, BookEntry>>`;
  - `MAX_TIMES = 9999`;
  - `interface ReachedEnding { n: EndingNo; first: boolean }`. It lives here so that `src/game` and `src/ui` both import it from pure code;
  - `readBook(raw: unknown): EndingsBook`;
  - `recordEnding(book: EndingsBook, n: EndingNo, day: number): { book: EndingsBook; first: boolean }`;
  - `mergeBooks(a: EndingsBook, b: EndingsBook): EndingsBook`;
  - `hasEnding(book: EndingsBook, n: EndingNo): boolean`;
  - `endingOpen(book: EndingsBook, n: EndingNo): boolean`;
  - `reachedCount(book: EndingsBook): number`.

- [ ] **Step 1: Write the failing tests** in `tests/story/book.test.ts`:
  - `recordEnding`, first time: `recordEnding({}, 10, 12)` returns `{ first: true }` and a book with `10: { firstDay: 12, times: 1 }`. The input object is unchanged.
  - `recordEnding`, again on day 15: `first` is false, `times` is 2, and `firstDay` stays 12.
  - `recordEnding` with `times` at 9999 stays at 9999.
  - `readBook` returns `{}` for `null`, `[]`, `'x'` and `42`.
  - `readBook` drops:
    - the keys `'0'`, `'21'` and `'x'`;
    - an entry whose `firstDay` is `0`, `1002` or `1.5`;
    - an entry that is not an object.
  - `readBook` clamps `times` to `1..9999`, and reads a missing or non-number `times` as `1`.
  - `mergeBooks({10: {firstDay: 5, times: 2}}, {10: {firstDay: 3, times: 1}, 9: {firstDay: 7, times: 1}})` equals `{10: {firstDay: 3, times: 2}, 9: {firstDay: 7, times: 1}}`. The earliest first day and the most times win.
  - `endingOpen`:
    - false for 7 with only 9 in the book; true with 9 and 13;
    - true for 1 with an empty book;
    - true for 20 only once 1–19 are all in the book.
  - `reachedCount` of a two-entry book is 2.

- [ ] **Step 2: Run `npx vitest run tests/story/book.test.ts`.** Expected: it fails, because the module isn't found.

- [ ] **Step 3: Write `src/story/book.ts`.**
  - Every function returns a new object and never mutates its input.
  - `endingOpen` checks `needs` only. `needsNote` conditions belong to each ending's trigger in later stages.

- [ ] **Step 4: Run `npx vitest run tests/story/book.test.ts tests/purity.test.ts`.** Expected: PASS.

- [ ] **Step 5: Commit** with the message "feat(story): the endings book, read leniently and merged".

### Task 3: The book in storage, Export and Import

**Files:**
- Modify: `src/core/save.ts`. This means the settings block (around `SETTINGS_KEY`), `exportText`, `exportSlot` and `importSave`.
- Modify: every caller of the changed functions. Find them with `grep -rn "exportText\|exportSlot\|importSave" src tests`.
- Test: `tests/core/save.test.ts`

**Interfaces:**
- Consumes: `EndingsBook`, `readBook` and `mergeBooks` (Task 2).
- Produces:
  - `ENDINGS_KEY = 'shiftwall.endings.v1'`;
  - `loadBook(kv: KV | null): EndingsBook`;
  - `saveBook(kv: KV | null, book: EndingsBook): boolean`;
  - `exportText(save: SaveData, strokes: Stroke[], book?: EndingsBook): string`;
  - `importSave(text: string): { save: SaveData; marks: Stroke[]; book: EndingsBook | null } | null`.

- [ ] **Step 1: Write the failing tests**, appended to `tests/core/save.test.ts` with the file's existing fake KV:
  - `ENDINGS_KEY` is `'shiftwall.endings.v1'`.
  - `loadBook` returns `{}` for a `null` KV, a KV whose `getItem` throws, and bad JSON.
  - `saveBook` merges with what is already stored. With `{10: {firstDay: 3, times: 1}}` stored, saving `{9: {firstDay: 5, times: 1}}` leaves both in storage. It returns true.
  - `saveBook` returns false, and does not throw, when `setItem` throws.
  - The book is kept apart from the slots:
    - `saveBook` writes only `ENDINGS_KEY`;
    - `clearSlot(kv, 3)` leaves `ENDINGS_KEY` as it was.
  - Export:
    - `exportText(save, [], {10: {firstDay: 3, times: 1}})` parses to an object with that `book`;
    - `exportText(save, [])` has no `book` key.
  - Import:
    - a file with no `book` imports, with `book: null`;
    - a file whose `book` is `'junk'` still imports, with `book: {}`;
    - a good book comes back as `readBook` reads it.
  - `exportSlot(kv, 3)` includes the book stored in `kv`.

- [ ] **Step 2: Run `npx vitest run tests/core/save.test.ts`.** Expected: the new tests fail.

- [ ] **Step 3: Implement** in `src/core/save.ts`, using the file's own `read` and `write` helpers:
  - `saveBook` re-reads the stored book and writes `mergeBooks(stored, book)`.
  - A damaged `book` field never refuses the save it came with.
  - Update every caller found by the grep, so `npm run typecheck` passes.

- [ ] **Step 4: Run `npx vitest run tests/core/save.test.ts && npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** with the message "feat(save): the endings book under its own key, carried by Export and Import".

### Task 4: Endings in the run's flow

**Files:**
- Modify: `src/game/runFlow.ts`. This means `DeathReload`, `deathReload`, `FlowAction`, `runFlow` and `end`.
- Test: `tests/game/runFlow.test.ts`

**Interfaces:**
- Consumes:
  - `EndingNo`, `endingDef` and `endingTitle` (Task 1);
  - `ReachedEnding` (Task 2);
  - `Ending`, the roll call, from `src/story/beat.ts`.
- Produces:
  - `DeathReload` gains `ending: ReachedEnding | null`;
  - `deathReload(stored, marks, saveWarned, ending: ReachedEnding | null)`;
  - `FlowAction` gains `{ kind: 'ending'; n: EndingNo }`, and its `'end'` variant becomes `{ kind: 'end'; won: boolean; ending?: Ending; endingNo: EndingNo; retry: boolean }`;
  - `bridgeEnding(e?: Ending): EndingNo`;
  - `endingActions(n: EndingNo, won: boolean, roll?: Ending): FlowAction[]`;
  - `reloadCaption(reload: DeathReload | null | undefined): string`.

- [ ] **Step 1: Write the failing tests:**
  - `runFlow({kind: 'caught', night: 4}, s)` equals `[{kind: 'countCaught'}, {kind: 'ending', n: 10}, {kind: 'reload'}]`.
  - `bridgeEnding`:
    - `bridgeEnding(undefined)` is 2;
    - `bridgeEnding({out: ['rook'], stayed: [], lost: []})` is 1;
    - it is 2 when `stayed` or `lost` has anyone in it.
  - `runFlow({kind: 'win', ending: roll}, s)`, with `roll` everyone out, equals `[{kind: 'ending', n: 1}, {kind: 'end', won: true, ending: roll, endingNo: 1, retry: true}]`. There is no `clearSave`: an exit ending keeps the slot for the retry.
  - `endingActions(5, false)` equals `[{kind: 'ending', n: 5}, {kind: 'clearSave'}, {kind: 'end', won: false, endingNo: 5, retry: false}]`.
  - `endingActions(15, false)` equals `[{kind: 'ending', n: 15}, {kind: 'reload'}]`.
  - `deathReload(true, [], false, {n: 10, first: true}).ending` equals `{n: 10, first: true}`.
  - `reloadCaption`:
    - with `ending` `{n: 10, first: false}`: `'Ending 10 · Died in the Maze'`;
    - with no ending: `DEATH_CAPTION`.

- [ ] **Step 2: Run `npx vitest run tests/game/runFlow.test.ts`.** Expected: the new tests fail.

- [ ] **Step 3: Implement.**
  - `endingActions` branches on `endingDef(n).after`:
    - `ordinary` → `ending`, then `reload`;
    - `exit` → `ending`, then `end` with `retry: true`;
    - `final` → `ending`, then `clearSave`, then `end` with `retry: false`.
  - `runFlow`'s `'caught'` case is `countCaught` followed by `endingActions(10, false)`.
  - `'win'` is `endingActions(bridgeEnding(e.ending), true, e.ending)`.
  - Mark `bridgeEnding` in its doc comment as stage 1's bridge, which stage 6's exit arithmetic replaces.
  - Fix `deathReload`'s other callers to pass `null` (`npm run typecheck` finds them).

- [ ] **Step 4: Run `npx vitest run tests/game/runFlow.test.ts && npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** with the message "feat(run): every death and win is an ending, with its continue rule".

### Task 5: The ending card and the end screen

**Files:**
- Create: `src/ui/endingCard.ts`
- Modify: `src/ui/menus.ts`. This means `RunSummary`, `endTitle`, `EndActions` and `EndScreen`.
- Modify: `src/styles.css`. Add `.ending-card` rules beside the `.menu-end` rules, using the existing menu tokens.
- Test: `tests/ui/endingCard.test.ts` and `tests/ui/menus.test.ts`

**Interfaces:**
- Consumes:
  - `ReachedEnding` (Task 2);
  - `endingDef`, `endingTitle` and `KIND_LABELS` (Task 1);
  - `Layer`, `el` and `button` from `menus.ts`.
- Produces:
  - `interface EndingCardView { heading: string; kind: string; reveal: string | null; note: string | null; button: string }`;
  - `endingCardView(r: ReachedEnding): EndingCardView`;
  - `class EndingCard extends Layer { show(view: EndingCardView, onClose: () => void): void; get isOpen(): boolean }`;
  - `RunSummary` gains `endingNo?: EndingNo; first?: boolean; retry?: boolean`;
  - `EndActions` gains `retry(): void`.

- [ ] **Step 1: Write the failing tests:**
  - `endingCardView({n: 10, first: true})` equals:
    - `heading: 'Ending 10 · Died in the Maze'`;
    - `kind: 'Bad'`;
    - `reveal: 'Revealed: how Husks eat memories.'`;
    - `note: 'Written in your endings book.'`;
    - `button: 'Go on from dawn'`.
  - With `first: false`, `reveal` and `note` are null and the rest is the same.
  - The button follows `after`: `'Go on from dawn'` for 10, `'Try the exit again'` for 1, and `'New Game'` for 5.
  - `EndingCard`, using the DOM setup the other `tests/ui` files use:
    - `show` makes `isOpen` true;
    - clicking its button calls `onClose` once and makes `isOpen` false;
    - the button has keyboard focus once shown.
  - `endTitle`:
    - `{won: true, day: 41, endingNo: 1}` gives `'Ending 1 · All Together'`;
    - without `endingNo`, the old titles stay.
  - `EndScreen.show`:
    - with `retry: true`, the primary button reads `'Try the exit again'` and calls `retry`;
    - with `retry: false`, it reads `'New Game'`;
    - with `first: true`, a line shows `'Revealed: what lies outside the maze.'`.

- [ ] **Step 2: Run `npx vitest run tests/ui/endingCard.test.ts tests/ui/menus.test.ts`.** Expected: the new tests fail.

- [ ] **Step 3: Implement.**
  - `EndingCard` is a full-screen `Layer`, built like `EndScreen`: a heading, a kind line, an optional reveal and note, and one primary button.
  - `EndScreen` reuses `endingCardView` for its heading, kind and reveal lines.
  - All text is set with `textContent`.

- [ ] **Step 4: Run `npx vitest run tests/ui && npm run typecheck`.** Expected: PASS, including `stylesheet.test.ts` and `styleSplit.test.ts`.

- [ ] **Step 5: Commit** with the message "feat(ui): the ending card, full the first time and short after".

### Task 6: The endings book on screen

**Files:**
- Create: `src/ui/endingsTab.ts`
- Modify: `src/ui/journal.ts`. This means `JournalTab`, `TABS`, `TAB_NAMES`, `tabCounts` and a new `setEndings`.
- Modify: `src/ui/menus.ts`. This means `TitleActions` and `TitleScreen`.
- Modify: `src/styles.css`.
- Test: `tests/ui/endingsTab.test.ts` and `tests/ui/journal.test.ts`

**Interfaces:**
- Consumes:
  - `EndingsBook` and `reachedCount` (Task 2);
  - `ENDINGS`, `opensFrom` and `KIND_LABELS` (Task 1).
- Produces:
  - `interface BookRow { n: EndingNo; kind: string; name: string | null; firstDay: number | null; reveal: string | null; needs: string | null; opens: string | null }`;
  - `bookRows(book: EndingsBook): BookRow[]`;
  - `endingsHtml(rows: readonly BookRow[]): string`;
  - `class EndingsBookLayer extends Layer { show(book: EndingsBook): void }`;
  - `Journal.setEndings(book: EndingsBook): void`;
  - `TabCountsOf` gains `endingsReached: number`;
  - `TitleActions` gains `endings(): void`.

- [ ] **Step 1: Write the failing tests:**
  - `bookRows({10: {firstDay: 3, times: 2}, 9: {firstDay: 5, times: 1}})` has 20 rows in number order. In it:
    - row 10 has `name: 'Died in the Maze'`, `kind: 'Bad'`, `firstDay: 3`, `reveal: 'how Husks eat memories'`, `needs: null` and `opens: null`;
    - row 9 has `opens: 'Opens: 5, 6, 7, 20'`;
    - row 7 has `name: null`, `kind: 'Hidden'` and every other field null.
  - `endingsHtml`:
    - it starts with a heading reading `'2 / 20 found'`;
    - an unreached row shows `'???'` and `'Not found yet'`;
    - a name containing `<` comes out escaped.
  - Journal:
    - `TABS` ends with `'endings'`;
    - `TAB_NAMES.endings` is `'Endings'`;
    - `tabCounts` gives `endings: '2/20'` when `endingsReached` is 2;
    - the Endings tab is never in `lockedTabs` at any map stage.
  - `TitleScreen` has an `'Endings'` button that calls `endings`.

- [ ] **Step 2: Run `npx vitest run tests/ui/endingsTab.test.ts tests/ui/journal.test.ts tests/ui/menus.test.ts`.** Expected: the new tests fail.

- [ ] **Step 3: Implement.**
  - `endingsHtml` escapes the way `missionsTab.ts` does, with its own `esc`.
  - `EndingsBookLayer` lives in `src/ui/endingsTab.ts`. It shows `endingsHtml(bookRows(book))` and a Close button.
  - The journal draws the tab from the book `setEndings` last gave it.

- [ ] **Step 4: Run `npx vitest run tests/ui && npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** with the message "feat(ui): the endings book in the journal and on the title screen".

### Task 7: Wire the endings into the run and the session

**Files:**
- Modify: `src/game/Game.ts`. This means `GameHooks`, the constructor's reload blackout (around line 428), `act` (around line 912), `end` (around line 963) and the `menuOpen` sum (around line 754).
- Modify: `src/main.ts`. This means `buildRun`'s hooks (around line 446), the `TitleScreen` actions (around line 209) and the end screen's actions.
- Create: `src/game/endingsSession.ts`, the page's in-memory book, written through to storage.
- Test: `tests/game/game.test.ts` and `tests/game/endingsSession.test.ts`

**Interfaces:**
- Consumes: Tasks 1–6.
- Produces:
  - `GameHooks` gains:
    - `onEnding(n: EndingNo, day: number): boolean`, which answers `first`;
    - `book(): EndingsBook`;
  - `onDeath(last, marks, ending: ReachedEnding | null)`.

- [ ] **Step 1: Write the failing tests** in `tests/game/game.test.ts`, with the file's existing fake hooks.
  - A catch's flow calls `onEnding(10, <day>)` once, then `onDeath` with `ending: {n: 10, first: <what onEnding answered>}`.
  - A run started with `reload.ending = {n: 10, first: true}` opens the ending card, and `menuOpen` holds the run while the card is open. With `first: false`, there is no card, and the blackout caption is `'Ending 10 · Died in the Maze'`.
  - A `'win'` calls `onEnding(1, <day>)` and `onEnd` with `endingNo: 1` and `retry: true`, and the slot is not cleared.
  - In `tests/game/endingsSession.test.ts`: the session book, using `sessionBook(kv: KV | null)` from `src/game/endingsSession.ts`, which keeps `main.ts` thin. It loads with `loadBook`, writes with `saveBook`, and returns `{ record(n: EndingNo, day: number): boolean; get(): EndingsBook; merge(b: EndingsBook): void }`.
    - With a KV whose `setItem` always throws, `record(10, 2)` is true and `record(10, 3)` is false.
    - `merge` never removes an ending.

- [ ] **Step 2: Run `npx vitest run tests/game/game.test.ts`.** Expected: the new tests fail.

- [ ] **Step 3: Implement.**
  - **The `'ending'` action** sets `this.reached = { n, first: hooks.onEnding(n, hudDay(tp)) }` and refreshes the journal with `ui.journal.setEndings(hooks.book())`.
  - **`'reload'`** passes `this.reached` to `onDeath`.
  - **A reload's blackout** uses `reloadCaption(opts.reload)`. When `opts.reload?.ending?.first` is set, it opens `EndingCard` with `endingCardView(...)`.
  - **`menuOpen`** adds `|| this.endingCard.isOpen`.
  - **`end`** copies `endingNo`, `first` and `retry` into `RunSummary`.
  - **In `main.ts`:**
    - keep one `sessionBook(kv)` for the page;
    - `onEnding` is `session.record`, and `book` is `session.get`;
    - `onDeath` forwards `ending` into `deathReload`;
    - `importFile` calls `session.merge(got.book)` when `got.book` is not null;
    - the title's `endings` opens `EndingsBookLayer` with `session.get()`;
    - the end screen's `retry` continues the run's slot, exactly as `continueGame` does;
    - Export passes `session.get()` to `exportText`.

- [ ] **Step 4: Run the full gate.** Run `npm test && npm run typecheck && npm run build`. Expected: all pass, including `tests/ip-names.test.ts` and `tests/purity.test.ts`.

- [ ] **Step 5: Manual check, deferred.** Done in the master plan's end-to-end test, not here.
  - Run `npm run dev`. Use a throwaway Chrome profile and New Game on **slot 3**.
  - Get caught once: the full card shows "Ending 10 · Died in the Maze", Bad, "Revealed: how Husks eat memories.", and the run is held under it.
  - Get caught again: only the short caption shows.
  - The journal's Endings tab reads 1/20.
  - Back at the title, Endings lists ending 10 with its day.
  - Export slot 3, import it into slot 3 again, and the book still holds ending 10.

- [ ] **Step 6: Commit** with the message "feat(game): endings recorded in the browser's book, the card after a death, and the retry after an exit ending".

---

## Self-review notes

- **Spec coverage.**
  - 7.1 (death is ending 10) is Tasks 4 and 7.
  - 10.1 (continue rules, full then short) is Tasks 4, 5 and 7.
  - 10.2 (the book: one per browser, never cleared, in Export) is Tasks 2, 3 and 6.
  - 10.3's table as data is Task 1.
  - 10.4's chains are Task 1's `needs` and Task 2's `endingOpen`.
  - 10.5 (knowledge is the book) is `endingOpen`, which later stages' triggers call.
  - New Game's chapter pick is stage 2, since chapters don't exist yet.
  - Each ending's movie and its real trigger come with the stage that builds it; stage 1 wires only ending 10 and the bridged 1 and 2.
- **Exit retry.** Today the slot's last save before a win is the final run's dusk save (`finalSave`). So "retry from the dawn before the exit" is, for now, Continue on that save. Stage 6 moves it to the dawn before the exit when it builds the exit scene.
