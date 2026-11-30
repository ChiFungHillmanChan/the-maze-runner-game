# Third-Person View Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Third person as the standard view: a start pick (man or woman, third or first person), a chase camera behind and above your own figure that walls cut, a right-button orbit, and the story's scenes in third person. First person stays exactly as it is today.

**Architecture:**
- **Data:** the body rides on the save (`SaveData.body`), and the view is a setting (`Settings.view`).
- **Pick:** a new `StartPick` card runs between the graphics card's Play and `enterRun`.
- **Camera:** the maths lives in a pure `src/game/chase.ts`, with no three.js. It works on poses and `WallBox`es, and `Game` hands its result to the scene kit's existing `placeCamera`.
- **Body:** `src/render/playerFigure.ts` builds one more figure the way `PeopleView` builds a near person.
- **Scenes:** a scene frame gains a "you" pose and an optional camera of its own. The trailer and the arrival get hand-made third-person tracks; every other scene pushes its first-person key back the way the chase does.

**Tech Stack:** three.js 0.187, TypeScript 7.0.2, Vite 8.3.8, vitest 5.1.0. `npm test` runs vitest. `npm run typecheck` checks both the app and the tests.

**Spec:** `docs/superpowers/specs/2026-11-30-third-person-design.md`

## Global Constraints

- **Chase camera:** 3.2 m back, measured flat; 0.9 m over a 1.75 m head top; 13° down; looks at the pivot. The pitch clamp on the camera's down-angle is −10°…+65°.
- **Walls:** 0.3 m clearance. The arm is at least 0.5 m, and the body is hidden below 0.7 m.
- **Eases:** the arm comes in at once and goes out at 4 m/s at most; the orbit returns in 0.35 s; the scene hand-back blends over 0.6 s.
- **Turning:** the body turns at 12 rad/s at most.
- **Palette:** skin `0xc89a72`, hair `0x2a1a10`, shirt `0x4e6070`, trousers `0x3e3a34`, accent `0x3a2a1e`, iris `0x3a2414`.
- **Bodies:** Man is `Casual_Male` and Woman is `Casual_Female`.
- **Lantern (third person):** 0.25 m right, 1.0 m up and 0.15 m ahead, by the body's facing. In first person it stays on the camera, and it is always in the scene.
- **Talk framing:** an arm of 1.8 m, the camera 0.55 m right of a pivot at eye height, looking at the partner's eyes.
- **First person exactly as today:** with `view: 'first'`, every frame is as it is today. The existing first-person and scene tests stay green unchanged. Settings fixtures gain the new field; that is the only edit to them.
- **No per-frame allocation:** the camera rig and the body allocate nothing per frame.
- **Public repo leak scan:** every commit step runs `git diff --cached | grep -cE '^\+.*(/Us[e]rs/|/priv[a]te/tmp|scr[a]tchpad|hillm[a]n)'` and it must print `0`. Stage files by name only. Never commit keys, `.env` files, local paths or usernames.
- **Commit trailers:** every commit message ends with these two lines:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01ERkp74iUqC1Bnj8jXgrad2
  ```
- **Hands off:** don't touch `enterRun`'s body in `src/main.ts`, `src/ui/graphicsFlow.ts`, `src/ui/graphicsCard.ts` or `src/render/gfx/probe.ts`. The graphics session owns them.
- **Pick order (graphics session, binding):** the start pick shows **after** the graphics card's Play, inside `flow.firstStart`'s callback, never over the card. The card's Play must still stop Auto's measuring. The chain is `flow.firstStart(() => showPick(() => enterRun(() => startRun(...))))`. Continue on a save without a body works the same way: the pick comes before `enterRun`, and `enterRun` stays intact.
- **enterRun's gesture (graphics session, binding):** `titleMusic(false); flow.stopMeasuring();` stay inside enterRun's gesture, before `buildRun`. Don't move them, and add no path that reaches `buildRun` without them.
- **Branch:** work on `feat/third-person`. Never push or merge to `main`, which auto-deploys. Open a PR only when the owner asks.
- **Browser runs:**
  - Never use save slots 1–2; use a throwaway Chrome profile; never port 5391.
  - Wrap node and Chrome commands in `arch -arm64`. Never use `/usr/local/bin/timeout`.
  - Before any GPU shot, run `pgrep -il 'hearthstone|battle.net|steam'`. If a game is running, skip the GPU step and report it as skipped.
- **Temporary files:** pictures and scripts go in `<tmp>` (the session's temporary folder), never in the repo.

## Review Focus

1. **A shift wall or gate that moves across the arm.** The camera must never pass through a moving wall or a closing gate. The arm comes in on the frame the box crosses it and eases out at ≤ 4 m/s once the box has gone. *(Task 3: `a moving wall sweeping across the arm brings it in every frame it crosses`.)*
2. **Right mouse held while sprinting or crouched, and touch.**
   - **Sprinting:** you stop and the sprint ends, so stamina refills, and letting go of right resumes the walk.
   - **Crouched:** you stay crouched, held still in crouchWalk.
   - **Touch:** touch has no right button, so nothing orbits.

   *(Task 5: `right held stops you: sprint off, crouch kept, movement and look ignored`; input test `right pressed while not locked never orbits (touch mode, menus), and the left button never does`.)*
3. **Settings flipped mid-scene.**
   - **To first:** the next frame is the scene's own key, and the hand-back has no blend.
   - **To third:** the next frame is third person, and the hand-back blends.

   *(Task 6: `a view flip mid-scene applies on the next frame, and a scene ended in first person hands back with no blend`.)*
4. **An old v4 save with no body.** It still loads. Continue shows the pick once and writes the body, so a second Continue goes straight in. A save with a bad body still loads, without the body. *(Task 1: `readSave keeps a valid body and drops anything else without refusing the save`; Task 2: `a save without a body asks once`.)*
5. **A talk that starts while a wall has pulled the camera in.** The talk frames over the shoulder on its own arm, and `meetEyes` aims from the eye. Afterwards the chase eases out from where it was rather than jumping. *(Task 3: `a talk leaves the pulled-in chase arm as it was`; Task 5: `in third person a talk frames over the shoulder and its look is measured from the eye`.)*

---

### Task 1: The body on the save, the view in Settings

**Files:**
- Modify: `src/core/save.ts` (`SaveData` :45, `readSave` :187, `Settings` :97, `defaultSettings`/`loadSettings`/`saveSettings` :335-370)
- Modify: `src/config.ts:376` (`CONFIG.SETTINGS`)
- Modify: `src/game/runFlow.ts:179-215` (`startSave`, `dawnSave`, `finalSave`)
- Modify: `src/game/Game.ts` (`GameOptions`; :287 start save; :801 `rewriteStart`; the dawn save at :935; `writeFinal`)
- Modify: `src/ui/menus.ts:644-653` (a "Third person" box after Guide trail)
- Test: `tests/core/save.test.ts`, `tests/game/runFlow.test.ts`, `tests/game/game.test.ts`, `tests/ui/uiGallery.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces:
  ```ts
  // src/core/save.ts
  export type PlayerBody = 'man' | 'woman';
  export type ViewSetting = 'first' | 'third';
  export const isBody: (v: unknown) => v is PlayerBody;
  interface SaveData { /* … */ body?: PlayerBody }            // optional, like story?: no version bump
  interface Settings { /* … */ view: ViewSetting }
  export function saveBody(kv: KV | null, slot: number, save: SaveData, body: PlayerBody): SaveData;
  // src/game/runFlow.ts
  export function startSave(seed: number, body?: PlayerBody): SaveData;
  export function dawnSave(seed, cycle, run, player, seen, people, runner, story?, body?: PlayerBody): SaveData;
  export function finalSave(seed, day, run, spot, memory, people, runner, story, body?: PlayerBody): SaveData;
  // src/game/Game.ts
  interface GameOptions { /* … */ body?: PlayerBody }
  class Game { readonly body: PlayerBody }                     // save.body ?? opts.body ?? 'man'
  ```

- [ ] **Step 1: Write the failing tests**

  **`tests/core/save.test.ts`:**
  - Add `view: 'third'` to the `DEFAULTS` const (:673) and to the full settings objects at :680, :717 and :720.
  - Add these tests:
  ```ts
  test('readSave keeps a valid body and drops anything else without refusing the save', () => {
    expect(readSave({ ...V4, body: 'woman' })!.body).toBe('woman');
    const odd = readSave({ ...V4, body: 'robot' });
    expect(odd).not.toBeNull();
    expect('body' in odd!).toBe(false);
    expect('body' in readSave(V4)!).toBe(false); // an old v4 save: no body, still a save
  });
  test('a death keeps the body', () => {
    expect(deathSave(mem(), 3, { ...save, body: 'man' }, []).save.body).toBe('man');
  });
  test('saveBody writes the slot with its body and keeps its marks; a refused write still hands back the save with the body', () => {
    const kv = mem();
    saveSlot(kv, 3, save, strokes);
    expect(saveBody(kv, 3, save, 'woman').body).toBe('woman');
    expect(loadSlot(kv, 3)!.body).toBe('woman');
    expect(loadSlotMarks(kv, 3, save.seed)).toEqual(strokes);
    expect(saveBody(boomKv(), 3, save, 'man').body).toBe('man');
  });
  test('view defaults to third, survives a round trip, and a bad stored view falls back to the default', () => {
    expect(defaultSettings().view).toBe('third');
    const kv = mem();
    saveSettings(kv, { ...defaultSettings(), view: 'first' });
    expect(loadSettings(kv).view).toBe('first');
    kv.setItem(SETTINGS_KEY, JSON.stringify({ ...defaultSettings(), view: 'sideways' }));
    expect(loadSettings(kv).view).toBe('third');
  });
  ```
  - `V4` is the file's v4 data fixture (:26); `save` and `strokes` are any valid save and strokes from the file's own helpers.

  **`tests/game/runFlow.test.ts`:** add `startSave(seed, body) carries the body; without one the save has no body key` and `dawnSave and finalSave carry the body they are given`. Assert `startSave(1, 'woman').body === 'woman'` and `'body' in startSave(1) === false`. The existing `toEqual` at :125 stays as it is.

  **`tests/game/game.test.ts`:**
  - Give `SETTINGS` (:330) `view: 'first'`.
  - Give `rig()` (:375) two more options, `body?: PlayerBody` and `settings?: Settings`, passed through to `GameOptions`.
  - Add this test: `a New Game's start save and its first dawn's carry the picked body, and a Continue keeps the save's`.
    - `rig({ body: 'woman' })`: `game.lastSave.body === 'woman'`, and still `'woman'` after the first dawn. Reach the dawn the way the existing dawn-save tests do.
    - `rig({ save: { ...save, body: 'man' }, body: 'woman' })`: `game.body === 'man'`.

  **`tests/ui/uiGallery.test.ts:456`:** add `expect(text('settings-game')).toContain('Third person')`.

  **Settings pane test** (also in `uiGallery.test.ts`, with its `mount`): add `the Game pane's Third person box is there and ticked for the default view`. The checkbox in the label whose text is `Third person` has `checked === true`, because the gallery's settings are the defaults. Its `change` handler uses the same pattern as Guide trail.

- [ ] **Step 2: Run the tests and check they fail**

  Run: `npm test -- tests/core/save.test.ts tests/game/runFlow.test.ts tests/game/game.test.ts tests/ui/uiGallery.test.ts`
  Expected: FAIL. The new tests fail on the missing `body`/`view`/`saveBody`, and the settings `toEqual`s fail on `view`.

- [ ] **Step 3: Implement**

  - **save.ts:** add `PlayerBody`, `ViewSetting`, `isBody` and the two fields.
    - `readSave` copies `body` only when `isBody(s.body)`, the way it copies `story`.
    - `loadSettings` takes `view` only when it is `'first'` or `'third'`; anything else gets the default. `saveSettings` writes `view`.
    - `saveBody` returns `{ ...save, body }` after `saveSlot(kv, slot, next, loadSlotMarks(kv, slot, save.seed))`, whatever the write did.
    - `deathSave`'s spread already copies `body`.
  - **config.ts:** `CONFIG.SETTINGS.view: 'third' as ViewSetting`. If the type can't be imported there without a cycle, write it as `'third' as 'first' | 'third'`.
  - **runFlow.ts:** each function adds `body` only when it is given, so there is never a `body: undefined` key.
  - **Game.ts:**
    - `this.body = save.body ?? opts.body ?? 'man'`, where `save = opts.save ?? startSave(opts.seed, opts.body)`.
    - `rewriteStart`, the dawn save and `writeFinal` pass `this.body`.
  - **menus.ts:** a `Third person` checkbox row after Guide trail, in the same pattern as the trail's (a `sync` entry, plus a `change` that writes `settings.view` and calls `onChange`).

- [ ] **Step 4: Run the tests and typecheck, and check they pass**

  Run: `npm test && npm run typecheck`
  Expected: PASS. The suite is green, with no other test edited.

- [ ] **Step 5: Commit**

  ```bash
  git add src/core/save.ts src/config.ts src/game/runFlow.ts src/game/Game.ts src/ui/menus.ts tests/core/save.test.ts tests/game/runFlow.test.ts tests/game/game.test.ts tests/ui/uiGallery.test.ts
  git diff --cached | grep -cE '^\+.*(/Us[e]rs/|/priv[a]te/tmp|scr[a]tchpad|hillm[a]n)'   # must print 0
  git commit -F - <<'EOF'
  feat(save): the player's body on the save and the view in Settings (third person by default)

  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01ERkp74iUqC1Bnj8jXgrad2
  EOF
  ```

---

### Task 2: The start pick and the flow

**Files:**
- Create: `src/ui/startPick.ts`
- Modify: `src/ui/styles/06-menus.css` (the pick's rules beside `.menu-card`)
- Modify: `src/dev/uiGalleryFixtures.ts` (a `pick` screen after `card`)
- Modify: `src/main.ts`:
  - `title.newGame` and `title.continueGame` (:211-217) and `end.newGame` (:267);
  - `startRun` (:409) and `buildRun` (:455) gain a `body` parameter;
  - `runBenchPage` and `runShotsPage` pin the view;
  - **not** `enterRun`.
- Test: `tests/ui/startPick.test.ts`, `tests/ui/uiGallery.test.ts:419` (the id list)

**Interfaces:**
- Consumes: `PlayerBody`, `ViewSetting`, `Settings`, `SaveData`, `saveBody` (Task 1).
- Produces:
  ```ts
  // src/ui/startPick.ts
  export interface PickChoice { body: PlayerBody | null; view: ViewSetting }
  export interface StartChoice { body: PlayerBody; view: ViewSetting }
  export const PICK_COPY: { title: 'Who comes up in the cage?'; man: 'Man'; woman: 'Woman'; third: 'Third person';
    first: 'First person'; note: 'You can switch the view any time in Settings → Game.'; start: 'Start' };
  export class StartPick extends Layer {          // class 'menu-card start-pick', as GraphicsCard extends Layer
    constructor(root: HTMLElement);
    show(choice: PickChoice, done: (c: StartChoice) => void): void;
  }
  export interface PickDeps {
    pick: Pick<StartPick, 'show'>;
    settings: Settings;
    keepSettings(): void;    // saveSettings(kv, settings)
    stopMeasuring(): void;   // flow.stopMeasuring
  }
  export function pickForNew(d: PickDeps, go: (body: PlayerBody) => void): void;
  export function pickForSave(d: PickDeps, save: SaveData, keep: (body: PlayerBody) => SaveData, go: (save: SaveData) => void): void;
  // src/main.ts (module-private)
  function startRun(runSlot: number, seed: number, save?: SaveData | null, reload?: DeathReload | null, body?: PlayerBody): void;
  ```

**Calls:**
- **No Back.** The pick has no Back, and Esc does nothing. The click that opens it is the card's Play, or New Game when the card is not shown, and that click stops the test's measuring through `stopMeasuring()`. A run always follows, as it does after Play today.
- **Pre-selection.** The view is pre-selected from `settings.view`, which defaults to `'third'`. No body is pre-selected, and Start stays disabled until one is picked.
- **Start writes the view.** Start writes the picked view into Settings, so the pick and Settings → Game never disagree.
- **Continue without a body.** `saveBody` writes the body to the slot at once, so the question is asked only once.
- **End-screen New Game** goes through the pick too, without the card.

- [ ] **Step 1: Write the failing tests** (`tests/ui/startPick.test.ts`, with its own small fake DOM as `tests/ui/menus.test.ts:219` builds one)

  ```ts
  test('the card asks man or woman and third or first, with the view pre-selected, no body, and Start waiting for one', () => {
    pick.show({ body: null, view: 'third' }, done);
    expect(pressed(PICK_COPY.third)).toBe('true');
    expect(pressed(PICK_COPY.first)).toBe('false');
    expect([pressed(PICK_COPY.man), pressed(PICK_COPY.woman)]).toEqual(['false', 'false']);
    expect(buttonOf(PICK_COPY.start).disabled).toBe(true);
  });
  test('Start hides the card and calls done once, inside its click, with the picked pair', () => {
    pick.show({ body: null, view: 'third' }, done);
    click(PICK_COPY.woman); click(PICK_COPY.first); click(PICK_COPY.start);
    expect(done).toHaveBeenCalledExactlyOnceWith({ body: 'woman', view: 'first' }); // synchronous: enterRun needs the click's activation
    expect(pick.isOpen).toBe(false);
    click(PICK_COPY.start);
    expect(done).toHaveBeenCalledOnce();
  });
  test('a body given is shown pressed and Start is ready at once', () => { /* show({ body: 'man', view: 'first' }): man pressed, start enabled */ });
  test('Esc does nothing: the pick has no way back', () => { /* keydown Escape on the document: still open, done not called */ });
  test('pickForNew stops the measuring before it shows; Start writes the view, keeps the settings, then goes with the body', () => {
    // log order:
    expect(log).toEqual(['stop', 'show', 'keep', 'go:woman']);
    expect(settings.view).toBe('first');
  });
  test('pickForSave: a save with a body goes at once, with no pick and no extra stop (enterRun stops it, as today)', () => {
    expect(go).toHaveBeenCalledExactlyOnceWith(saved);
    expect(show).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
  });
  test('pickForSave: a save without a body asks once, keeps the body, and goes with the kept save', () => {
    // show called with { body: null, view: settings.view }; after Start(woman): keep called with 'woman', and go gets keep's return value
  });
  ```
  In `tests/ui/uiGallery.test.ts:419`, add `'pick'` after `'card'` in the pinned id list.

- [ ] **Step 2: Run the tests and check they fail**

  Run: `npm test -- tests/ui/startPick.test.ts tests/ui/uiGallery.test.ts`
  Expected: FAIL. `startPick` doesn't exist yet, and the gallery has no `pick` screen.

- [ ] **Step 3: Implement**

  - **startPick.ts:** two button groups with `aria-pressed`, the note under the view group, and Start (a `menu-primary` button).
  - **CSS:** in `06-menus.css`, only the existing look-A tokens. The pick shares `.menu-card`'s z-index and its reduced-motion rule.
  - **Gallery:** add a `{ id: 'pick', touchToo: true, bg: 'base' }` screen that mounts `titleScreen` and then `new StartPick(root).show({ body: null, view: 'third' }, noop)`.
  - **main.ts:** build `const pick = new StartPick(ui)` and `pickDeps`, then wire the starts exactly like this:
    ```ts
    newGame: (s, text) => flow.firstStart(() => pickForNew(pickDeps, (body) => enterRun(() => startRun(s, seedFromText(text) ?? randomSeed(), null, null, body)))),
    continueGame: (s) => flow.firstStart(() => {
      const save = loadSlot(kv, s);
      if (save) pickForSave(pickDeps, save, (body) => saveBody(kv, s, save, body), (next) => enterRun(() => startRun(s, next.seed, next)));
      else title.show(hasLegacySave(kv));
    }),
    // end screen:
    newGame: () => pickForNew(pickDeps, (body) => enterRun(() => startRun(slot, seedFromText(title.seedText) ?? randomSeed(), null, null, body))),
    ```
  - **startRun/buildRun:** pass `body` through to `new Game({ …, body })`. A death reload's save already carries it.
  - **Harness pages:** `runBenchPage` and `runShotsPage` set `settings.view = 'first'` before `startRun`, and never save it. **Call:** the graphics session's bench and shots numbers must not change under it; Task 7 lets the shots page ask for third.

- [ ] **Step 4: Run the tests, typecheck and a gallery picture, and check them**

  Run: `npm test && npm run typecheck`
  Expected: PASS.

  Run: `arch -arm64 node scripts/ui-shots.mjs --out <tmp>/ui-pick --only pick`
  Expected: pictures at 1440×900 and the touch sizes. The card is readable, its two groups are clear, and nothing is clipped at 844×390.

- [ ] **Step 5: Commit**

  ```bash
  git add src/ui/startPick.ts src/ui/styles/06-menus.css src/dev/uiGalleryFixtures.ts src/main.ts tests/ui/startPick.test.ts tests/ui/uiGallery.test.ts
  git diff --cached | grep -cE '^\+.*(/Us[e]rs/|/priv[a]te/tmp|scr[a]tchpad|hillm[a]n)'   # must print 0
  git commit -F - <<'EOF'
  feat(ui): the start pick (man or woman, third or first person) after the graphics card's Play

  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01ERkp74iUqC1Bnj8jXgrad2
  EOF
  ```

---

### Task 3: The chase-camera maths (`src/game/chase.ts`, pure)

**Files:**
- Create: `src/game/chase.ts`. It imports no three.js and touches no DOM, only `config`, `core` and `story/scene`'s `FACE_UP`.
- Modify: `src/config.ts` (a new `CONFIG.CHASE` block)
- Modify: `src/core/wallBoxes.ts` (`segmentEntry`)
- Modify: `src/ui/nameTags.ts:32` (`segmentHitsBox` delegates to `segmentEntry`)
- Test: `tests/game/chase.test.ts`. The existing `tests/ui/nameTags.test.ts` stays green unchanged.

**Interfaces:**
- Consumes: `WallBox` (`src/core/wallBoxes.ts`), `CONFIG.PLAYER.eye`, `FACE_UP.stand`.
- Produces:
  ```ts
  // src/config.ts — degrees as the spec gives them
  CHASE: { back: 3.2, overHead: 0.9, headTop: 1.75, down: 13, pitchMin: -10, pitchMax: 65, clear: 0.3, minArm: 0.5,
    bodyArm: 0.7, outSpeed: 4, orbitBack: 0.35, sceneBlend: 0.6, turnRate: 12,
    lantern: { right: 0.25, up: 1.0, ahead: 0.15 }, talk: { arm: 1.8, right: 0.55 }, sceneWalk: 0.3 }
  // src/core/wallBoxes.ts
  export function segmentEntry(ax: number, az: number, bx: number, bz: number,
    b: Readonly<{ minX: number; maxX: number; minZ: number; maxZ: number }>, grow: number): number; // 0 from inside, Infinity on a miss
  // src/game/chase.ts
  export const PIVOT_Y: number;  // headTop + overHead − back·tan(down) ≈ 1.9112
  export const ARM: number;      // back / cos(down) ≈ 3.2842: the orbit's constant radius
  export interface ChaseCam { x: number; y: number; z: number; lookX: number; lookY: number; lookZ: number; fov: number } // StoryCam's shape
  export interface Spot3 { x: number; y: number; z: number }
  export interface ChaseFrom { x: number; z: number; yaw: number; pitch: number }       // a Player is one
  export interface SceneYou { x: number; y: number; z: number; yaw: number }           // y: the feet
  export function chaseDown(pitch: number): number;      // radians: clamp(down − pitch, pitchMin, pitchMax)
  export function pivotHeight(eye: number): number;      // PIVOT_Y − (CONFIG.PLAYER.eye − eye)
  export function armCut(px: number, pz: number, dirX: number, dirZ: number, reach: number, boxes: readonly WallBox[]): number; // share of reach left, 0..1
  export function easeArm(current: number, cut: number, dt: number): number;
  export function stepYaw(from: number, to: number, maxStep: number): number;  // the short way round, never past `to`
  export function handPoint(x: number, feetY: number, z: number, bodyYaw: number, out: Spot3): Spot3;
  export function blendCam(from: Readonly<ChaseCam>, to: Readonly<ChaseCam>, u: number, out: ChaseCam): ChaseCam; // smoothstep(u) on every field
  export class ChaseRig {
    constructor(fov: number);
    readonly cam: ChaseCam;    // valid after a placing call returned true
    readonly hand: Spot3;      // the lantern's point this frame
    bodyYaw: number;
    arm: number;               // the chase arm, eased
    get bodyShown(): boolean;  // the last placed arm ≥ bodyArm
    look(held: boolean, dYaw: number, dPitch: number, pitch: number): void;
    face(walking: boolean, walkYaw: number, cameraYaw: number, dt: number): void;
    follow(p: Readonly<ChaseFrom>, eye: number, boxes: readonly WallBox[], dt: number): boolean;  // false: draw first person
    talk(p: Readonly<ChaseFrom>, eye: number, partnerX: number, partnerZ: number, boxes: readonly WallBox[]): boolean;
    scene(you: Readonly<SceneYou>, key: Readonly<ChaseCam>, boxes: readonly WallBox[]): boolean;
    film(you: Readonly<SceneYou>, cam: Readonly<ChaseCam>): void;   // a hand-made scene camera, as it is
    blendFrom(from: Readonly<ChaseCam>): void;
    reset(bodyYaw: number): void;
  }
  ```

**The maths the signatures leave open:**
- **Pose.** Take `yaw` as the camera's facing and φ = `chaseDown(pitch)`.
  - The camera is the pivot plus `(−sin yaw·cos φ, sin φ, cos yaw·cos φ)·arm`, and it looks at the pivot.
  - At full arm and pitch 0, this puts the camera 3.2 m back flat and 2.65 m up.
- **Wall cut.**
  - The arm is cut on its flat line, from the pivot over `reach = ARM·cos φ`.
  - Each box is grown by `clear`. Its entry is `segmentEntry(…, clear)`.
  - If that entry is 0 (the pivot is inside the grown box), use the raw box's entry instead. If that is 0 too, skip the box.
  - The arm left is `ARM·min(entries, 1)`.
- **`easeArm`.** If `cut < current`, return `cut`. Otherwise return `min(cut, current + outSpeed·dt)`.
- **`follow`.**
  1. Step the orbit's return, if one is running.
  2. Set yaw to `p.yaw + orbitYaw`, and φ to `chaseDown(p.pitch + orbitPitch)`.
  3. Cut the arm, then ease it.
  4. If `arm < minArm`, return false. **Call:** that frame is drawn from the first-person eye with the body hidden, so the camera never sits in a wall, which a 0.5 m floor could otherwise force.
  5. Otherwise pose the camera, apply the hand-back blend if one is running, and set `hand`.
- **`look`.**
  - While right is held, `orbitYaw` grows freely, and `orbitPitch` is clamped so that `chaseDown(pitch + orbitPitch)` stays within the clamp.
  - On release, wrap `orbitYaw` to (−π, π]. Both offsets then ease to 0 over `orbitBack` by `1 − smoothstep(t/orbitBack)`.
- **`talk`.**
  - The pivot is `(p.x, eye, p.z)`, and `d` is the unit flat vector toward the partner.
  - The camera sits at the pivot `− d·1.8 + (−d.z, d.x)·0.55`, at eye height. That flat segment is cut like the arm.
  - Below `minArm` it returns false.
  - It looks at `(partnerX, FACE_UP.stand, partnerZ)` and sets `bodyYaw` toward the partner.
  - It leaves `arm` untouched.
- **`scene`.**
  - The key's yaw is `atan2(lookX − x, −(lookZ − z))`, and its pitch comes from the look's rise over its flat length.
  - The pivot is `(key.x, you.y + pivotHeight(key.y − you.y), key.z)`.
  - The arm is cut, with no ease. The fov is the key's.
- **`face`.** `bodyYaw = stepYaw(bodyYaw, walking ? walkYaw : cameraYaw, turnRate·dt)`.
- **`film`.** Copies the camera field by field, sets `hand` from `you`, and counts as a full arm, so the body is shown.
- **`reset`.** Sets `arm = ARM`, clears the orbit and any blend, and sets `bodyYaw`.
- **`handPoint`.** The hand is `(x + 0.25·cos b + 0.15·sin b, feetY + 1.0, z + 0.25·sin b − 0.15·cos b)`.

- [ ] **Step 1: Write the failing tests** (`tests/game/chase.test.ts`. `P0 = { x: 0, z: 0, yaw: 0, pitch: 0 }`. `wallAt(z)` is a box spanning x −5…5 and z…z+0.4. `dt = 1/60`.)

  ```ts
  test('the full pose: 3.2 m back flat, 2.65 m up, looking at a pivot ≈ 1.91 m up', () => {
    expect(PIVOT_Y).toBeCloseTo(2.65 - 3.2 * Math.tan((13 * Math.PI) / 180), 6);
    expect(rig.follow(P0, 1.7, [], dt)).toBe(true);
    expect([rig.cam.x, rig.cam.y, rig.cam.z]).toEqual([expect.closeTo(0, 6), expect.closeTo(2.65, 6), expect.closeTo(3.2, 6)]);
    expect(rig.cam.lookY).toBeCloseTo(PIVOT_Y, 6);
    expect(rig.cam.fov).toBe(70);
  });
  test('pitch swings the camera round the pivot at ARM, its down-angle clamped to −10°…65°', () => { /* chaseDown(0)=13°, chaseDown(−1.4)=65°, chaseDown(1.4)=−10°; |cam − pivot| = ARM at pitch −1.4, 0, 1.4 */ });
  test('a crouch lowers the pivot by the eye\'s drop', () => { expect(pivotHeight(1.0)).toBeCloseTo(PIVOT_Y - 0.7, 9); });
  test('segmentEntry gives the grown box\'s entry share, 0 from inside, Infinity on a miss; segmentHitsBox is unchanged', () => {
    const b = { minX: -1, maxX: 1, minZ: 2, maxZ: 2.4 };
    expect(segmentEntry(0, 0, 0, 4, b, 0.3)).toBeCloseTo(1.7 / 4, 9);
    expect(segmentEntry(0, 2.2, 0, 4, b, 0)).toBe(0);
    expect(segmentEntry(5, 0, 5, 4, b, 0)).toBe(Infinity);
    expect([segmentHitsBox(0, 0, 0, 4, b), segmentHitsBox(5, 0, 5, 4, b)]).toEqual([true, false]);
  });
  test('a wall behind cuts the arm 0.3 m clear of it, at once', () => {
    rig.follow(P0, 1.7, [wallAt(2)], dt);
    expect(rig.cam.z).toBeCloseTo(1.7, 6);
  });
  test('the arm eases back out at no more than 4 m/s', () => { /* after the cut, follow with [] each dt: the arm grows ≤ 4·dt a frame and reaches ARM */ });
  test('a moving wall sweeping across the arm brings it in every frame it crosses', () => {
    for (let i = 0; i <= 30; i++) {
      const z = 4 - i * 0.1;
      rig.follow(P0, 1.7, [{ ...wallAt(z), moving: true }], dt);
      if (rig.arm >= 0.5) expect(rig.cam.z).toBeLessThanOrEqual(z - 0.3 + 1e-9);
    }
  });
  test('under 0.5 m the frame is first person; from 0.5 to 0.7 m it is placed with the body hidden', () => {
    expect(fresh().follow(P0, 1.7, [wallAt(0.75)], dt)).toBe(false);
    const r = fresh(); expect(r.follow(P0, 1.7, [wallAt(0.95)], dt)).toBe(true); expect(r.bodyShown).toBe(false);
    const s = fresh(); s.follow(P0, 1.7, [wallAt(1.1)], dt); expect(s.bodyShown).toBe(true);
  });
  test('a pivot inside a grown box measures from the raw box, and one inside the raw box too ignores it', () => {
    expect(fresh().follow(P0, 1.7, [{ ...wallAt(0.2) }], dt)).toBe(false); // raw entry 0.2 m flat: under minArm
    const r = fresh(); r.follow(P0, 1.7, [{ ...wallAt(-0.1) }], dt); // the pivot inside the raw box: ignored
    expect(r.cam.z).toBeCloseTo(3.2, 6);
  });
  test('one box query at the pivot covers the whole arm', () => { expect(ARM + CONFIG.CHASE.clear).toBeLessThan(CONFIG.CELL); });
  test('right held orbits (yaw unlimited, pitch within the clamp); let go, it is back behind in 0.35 s the short way round', () => {
    // look(true, 4π + 0.5, 0, 0): the facing offset is 0.5 (mod 2π); look(true, 0, 10, 0): the down-angle is −10°.
    // Release: at 0.175 s the yaw offset is between 0 and 0.5 (never via 2π); at 0.35 s the camera is at the full pose again.
  });
  test('the body turns to the way it walks at up to 12 rad/s, never past it; standing, it eases to the camera\'s facing', () => {
    rig.reset(0); rig.face(true, Math.PI / 2, 0, 0.05); expect(rig.bodyYaw).toBeCloseTo(0.6, 9);
    expect(stepYaw(3, -3, 1)).toBeCloseTo(3 + (2 * Math.PI - 6), 9); // the short way, through π
  });
  test('the lantern hangs at the right hand: 0.25 right, 1.0 up, 0.15 ahead by the body\'s facing', () => {
    expect(handPoint(0, 0, 0, 0, out)).toEqual({ x: expect.closeTo(0.25, 9), y: 1, z: expect.closeTo(-0.15, 9) });
    expect(handPoint(0, 0.3, 0, Math.PI / 2, out)).toEqual({ x: expect.closeTo(0.15, 9), y: expect.closeTo(1.3, 9), z: expect.closeTo(0.25, 9) });
  });
  test('the talk frames over the shoulder: 1.8 m back, 0.55 m right, at eye height, on the partner\'s eyes', () => {
    expect(rig.talk(P0, 1.7, 0, -2, [])).toBe(true);
    expect([rig.cam.x, rig.cam.y, rig.cam.z]).toEqual([expect.closeTo(0.55, 9), 1.7, expect.closeTo(1.8, 9)]);
    expect([rig.cam.lookX, rig.cam.lookY, rig.cam.lookZ]).toEqual([0, FACE_UP.stand, -2]);
    expect(rig.bodyYaw).toBeCloseTo(0, 9);
  });
  test('a talk leaves the pulled-in chase arm as it was (Review Focus 5)', () => {
    rig.follow(P0, 1.7, [wallAt(1.2)], dt); const pulled = rig.arm;
    rig.talk(P0, 1.7, 0, -2, []);
    expect(rig.arm).toBe(pulled);
    rig.follow(P0, 1.7, [], dt); expect(rig.arm).toBeLessThanOrEqual(pulled + 4 * dt + 1e-9);
  });
  test('a scene key is pushed back as the chase at the key\'s fov, cut by walls, and under 0.5 m it is not placed', () => { /* key at (0,1.7,0) looking at (0,1.7,−5), fov 50: cam ≈ (0, 2.65, 3.2), fov 50 */ });
  test('film takes a hand-made camera as it is and hangs the lantern at you', () => {
    rig.film({ x: 1, y: 0, z: 2, yaw: 0 }, made);
    expect(rig.cam).toEqual(made);
    expect(rig.hand).toEqual({ x: expect.closeTo(1.25, 9), y: 1, z: expect.closeTo(1.85, 9) });
    expect(rig.bodyShown).toBe(true);
  });
  test('the hand-back blends from the scene\'s last camera to the chase over 0.6 s', () => { /* blendFrom(far); follow 0.3 s: halfway (smoothstep 0.5); at 0.6 s: exactly the chase pose */ });
  test('chase.ts imports no three and no DOM, and the rig allocates nothing per call', () => {
    // source scan between the `// ---- per call` and `// ---- end of per call` markers, as tests/render/huskMotionFor.test.ts does:
    // no `new `, no object or array literal, no spread, no closure
  });
  ```

- [ ] **Step 2: Run the tests and check they fail**

  Run: `npm test -- tests/game/chase.test.ts tests/ui/nameTags.test.ts`
  Expected: chase FAILs (no module yet); nameTags PASSes.

- [ ] **Step 3: Implement `CONFIG.CHASE`, `segmentEntry` and `src/game/chase.ts` with the interfaces above**

  - **Allocation:** the rig preallocates `cam`, `hand`, the blend's `from` and the orbit state in its constructor, and the per-call region creates nothing.
  - **`segmentHitsBox`** becomes `segmentEntry(ax, az, bx, bz, b, 0) !== Infinity`.

- [ ] **Step 4: Run the tests and check they pass**

  Run: `npm test -- tests/game/chase.test.ts tests/ui/nameTags.test.ts && npm run typecheck`
  Expected: PASS.

- [ ] **Step 5: Commit**

  ```bash
  git add src/config.ts src/core/wallBoxes.ts src/ui/nameTags.ts src/game/chase.ts tests/game/chase.test.ts
  git diff --cached | grep -cE '^\+.*(/Us[e]rs/|/priv[a]te/tmp|scr[a]tchpad|hillm[a]n)'   # must print 0
  git commit -F - <<'EOF'
  feat(game): the chase camera's maths: pose, wall cut, eases, orbit and facing (pure)

  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01ERkp74iUqC1Bnj8jXgrad2
  EOF
  ```

---

### Task 4: Your body (`src/render/playerFigure.ts`)

**Files:**
- Create: `src/render/playerFigure.ts`
- Modify: `src/render/people.ts` (export `FADE`)
- Test: `tests/render/playerFigure.test.ts`, using `synthBody`/`RIG_BONES` from `tests/render/synthBody.ts`, `prepareBody`, and `tell`/`HIGH`/`LOW` from `tests/render/drawCost.ts`

**Interfaces:**
- Consumes: `PlayerBody` (Task 1). Also, from `PeopleView.setKit`'s own calls:
  - `CharacterKit`, `makePerson`, `figureYaw`;
  - `dressPerson`, `sessionSurfaces().layers('attire')`, `castsInTurn`, `castsOn`, `DEPTH_WAIT_S`;
  - `proportionBones`, `faceAnchor`, `faceLook`, `blinkAmount`, `FaceLayer`, `setFaceHidden`, `makeAware`, `FADE`.
- Produces:
  ```ts
  export const PLAYER_PALETTE: Readonly<Palette>;   // { skin: 0xc89a72, hair: 0x2a1a10, shirt: 0x4e6070, trousers: 0x3e3a34, accent: 0x3a2a1e }
  export const PLAYER_IRIS = 0x3a2414;
  export const PLAYER_BODY: Readonly<Record<PlayerBody, BodyId>>;   // { man: 'Casual_Male', woman: 'Casual_Female' }
  export type PlayerMotion = 'idle' | 'walk' | 'jog' | 'crouchWalk';
  export function playerMotion(moving: boolean, sprinting: boolean, crouched: boolean): PlayerMotion;
  export class PlayerFigure extends THREE.Group {    // name 'you'
    readonly faces: FaceLayer;                       // FaceLayer(1)
    constructor(body: PlayerBody);
    setKit(kit: CharacterKit): void;                 // a kit without the body or its clips leaves it not ready; after dispose, nothing
    get ready(): boolean;
    update(x: number, y: number, z: number, yaw: number, motion: PlayerMotion, still: boolean, shown: boolean, dt: number): void;
    dispose(): void;
  }
  ```

**Calls:**
- **Proportions.** The player has the body's own proportions: `proportionBones` is used for the head only, and there is no `applyProportions`.
- **Clip speed.** The clips play at their own speed. The smoke in Task 7 checks for foot slide at the player's 4 and 7 m/s.

- [ ] **Step 1: Write the failing tests**

  ```ts
  test('the player\'s palette and bodies are the spec\'s, and nobody in the cast wears that palette', () => {
    expect(PLAYER_PALETTE).toEqual({ skin: 0xc89a72, hair: 0x2a1a10, shirt: 0x4e6070, trousers: 0x3e3a34, accent: 0x3a2a1e });
    expect(PLAYER_IRIS).toBe(0x3a2414);
    expect(PLAYER_BODY).toEqual({ man: 'Casual_Male', woman: 'Casual_Female' });
    expect(CAST.some((d) => JSON.stringify(paletteFor(d.id)) === JSON.stringify(PLAYER_PALETTE))).toBe(false);
  });
  test('playerMotion: idle, walk, jog while sprinting, crouchWalk while crouched', () => {
    expect([playerMotion(false, false, false), playerMotion(true, false, false), playerMotion(true, true, false), playerMotion(true, false, true), playerMotion(false, false, true)])
      .toEqual(['idle', 'walk', 'jog', 'crouchWalk', 'crouchWalk']);
  });
  test('setKit builds one dressed figure, hidden until shown, sharing the people\'s body program', () => { /* ready true; one SkinnedMesh; root hidden; material.customProgramCacheKey() equals a PeopleView figure's */ });
  test('a kit without the body leaves it not ready, and setKit after dispose builds nothing', () => {
    const lacking = new PlayerFigure('woman'); lacking.setKit(kitWith(['Casual_Male']));
    expect([lacking.ready, meshCount(lacking)]).toEqual([false, 0]);
    const gone = new PlayerFigure('man'); gone.dispose(); gone.setKit(kitWith(['Casual_Male']));
    expect([gone.ready, meshCount(gone)]).toEqual([false, 0]);
  });
  test('update places it, turns it by figureYaw, crossfades its motion over FADE, and a crouch held still stops the clip', () => {
    fig.update(1, 0.3, 2, Math.PI / 2, 'walk', false, true, 1 / 60);
    const root = rootOf(fig); // the person root setKit added (not the face layer's mesh)
    expect(root.position.toArray()).toEqual([1, 0.3, 2]);
    expect(root.rotation.y).toBeCloseTo(figureYaw(Math.PI / 2), 9);
    fig.update(1, 0.3, 2, 0, 'crouchWalk', true, true, 1 / 60);
    expect(actionOf(fig, 'crouchWalk').timeScale).toBe(0);
  });
  test('shown false hides the body and its face', () => { /* root.visible false, faces.mesh.count 0 */ });
  test('shown, its face is drawn on its face layer and the model\'s own face is folded away', () => { /* faces.mesh.count 1; the material's uFaceHidden is 1 */ });
  test('it casts on High once its depth is warm, as people do, and never on Low', () => { /* tell(fig, HIGH); updates past DEPTH_WAIT_S: castShadow true; tell(fig, LOW): false */ });
  test('update allocates nothing', () => { /* spies on Matrix4/Color/Vector3/Quaternion.prototype.clone stay at 0 over 100 updates; source scan between per-call markers, as tests/render/people.test.ts:735-800 */ });
  ```

- [ ] **Step 2: Run the tests and check they fail**

  Run: `npm test -- tests/render/playerFigure.test.ts`
  Expected: FAIL, because the module doesn't exist yet.

- [ ] **Step 3: Implement `src/render/playerFigure.ts`**

  - **Building:** mirror one figure of `PeopleView.setKit`:
    - `makePerson(template, PLAYER_PALETTE)` and `dressPerson(root, template, attire)`;
    - `mesh.receiveShadow = true`;
    - `castsInTurn` with the tier told through `makeAware`;
    - `faceLook(PLAYER_PALETTE, PLAYER_IRIS)` and a fixed blink seed.
  - **Each `update`:**
    - set the pose;
    - `setMotion` crossfades over `FADE`, and `timeScale` is `still ? 0 : 1`;
    - step the mixer by `dt`;
    - run the face layer's `begin`/`put`/`end` with fade 1;
    - `castShadow = castsOn(...)`, as the people's `shadowsAndFaces` does.
  - **Allocation:** nothing is allocated between the per-call markers.

- [ ] **Step 4: Run the tests and check they pass**

  Run: `npm test -- tests/render/playerFigure.test.ts tests/render/people.test.ts && npm run typecheck`
  Expected: PASS.

- [ ] **Step 5: Commit**

  ```bash
  git add src/render/playerFigure.ts src/render/people.ts tests/render/playerFigure.test.ts
  git diff --cached | grep -cE '^\+.*(/Us[e]rs/|/priv[a]te/tmp|scr[a]tchpad|hillm[a]n)'   # must print 0
  git commit -F - <<'EOF'
  feat(render): the player's own figure, dressed as the people are, in the player palette

  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01ERkp74iUqC1Bnj8jXgrad2
  EOF
  ```

---

### Task 5: Third person in play (Game wiring)

**Files:**
- Modify: `src/game/input.ts` (`InputFrame.orbitHeld`; listeners)
- Modify: `src/render/scene.ts` (`SceneKit.mountLantern`)
- Modify: `src/game/people.ts` (`figuresReady`, `talkSpot`, `PeopleHost.eyeY?`, `meetEyes`)
- Modify: `src/game/Game.ts` (rig, figure, update and draw paths, dispose)
- Modify: `src/ui/controls.ts` (the right-mouse row and its cap)
- Test: `tests/game/input.test.ts`, `tests/render/scene.test.ts`, `tests/game/people.test.ts`, `tests/game/game.test.ts`, `tests/ui/controls.test.ts`

**Interfaces:**
- Consumes:
  - `ChaseRig`, `ChaseCam` and `CONFIG.CHASE` (Task 3);
  - `PlayerFigure` and `playerMotion` (Task 4);
  - `Settings.view` and `Game.body` (Task 1).
- Produces:
  ```ts
  // src/game/input.ts
  interface InputFrame { /* … */ orbitHeld?: boolean }   // right button held, only while the pointer is locked
  // src/render/scene.ts
  interface SceneKit { /* … */ mountLantern(hand: Readonly<{ x: number; y: number; z: number }> | null): void } // null: back on the camera at LANTERN_AT
  // src/game/people.ts
  interface PeopleHost { /* … */ eyeY?(): number }
  class PeopleSystem { get figuresReady(): boolean; get talkSpot(): Readonly<{ x: number; z: number }> | null }
  // src/game/Game.ts
  class Game { readonly rig: ChaseRig; readonly you: PlayerFigure }
  ```

**Calls:**
- **When third person draws.** Third person is drawn only while all of these hold: `settings.view === 'third'`, `you.ready`, `peopleSystem.figuresReady`, and `night.hiddenIn < 0`. Otherwise the frame is first person: before the kit is in, after a failed kit, and while hidden.
- **Orbit input.** While orbiting, `stepPlayer` gets one reusable frame, filled field by field with no spread: `forward`, `strafe` and look are zeroed, and `sprint` and `crouch` are false. So crouched stays crouched, and a sprint ends.
- **Lantern.** `mountLantern` follows "third this frame". It runs every third-person frame, and once with `null` on the switch back. A first-person run never calls it.
- **Wall boxes.** In third person, `draw` builds the frame's `liveBoxSource(...)` itself and makes one query at the pivot. That query's array is the box source's own allocation, as `stepPlayer`'s already is.
- **Talk eye.** `eyeY` returns `this.eye` when the last frame was third person, and otherwise the camera's world y, as `meetEyes` reads it today.

- [ ] **Step 0: Capture the first-person baseline before any wiring**

  Check the owner isn't gaming (see Global Constraints), then run:
  `arch -arm64 node scripts/shots.mjs --out <tmp>/tp-base --presets low,high --only corridor-afternoon,people-talk,hide-night,shaft`
  Expected: `<tmp>/tp-base/luma.json` exists, with `calls` for each view.

- [ ] **Step 1: Write the failing tests**

  **`input.test.ts`:**
  - `right held while locked sets orbitHeld until it is released, the window blurs or the lock goes`
  - `right pressed while not locked never orbits (touch mode, menus), and the left button never does`
  - `the context menu is suppressed while locked and left alone otherwise`: `defaultPrevented` is true when locked and false when not.
  - `dispose removes the button and context-menu listeners`

  **`scene.test.ts`:** `mountLantern hangs the lantern in the scene at the hand, null puts it back on the camera at LANTERN_AT, and the light count never changes`
  - Count the scene's PointLights before and after: the counts are equal.
  - `lantern.parent === kit.scene`, and its position is the hand.
  - With `null`, the parent is `kit.camera` and the position is `LANTERN_AT`.
  - A second call with a new point doesn't re-parent.

  **`people.test.ts`:**
  - `figuresReady is false until the kit's compile settles`
  - `talkSpot is the partner's spot during a talk and null otherwise`
  - `meetEyes measures from host.eyeY when it is given`. The host has `eyeY: () => 1.0` and its camera is at y 2.65, so the look target equals `atan2(EYE_LINE.stand − 1.0, along)`.

  **`controls.test.ts`:** `the right mouse (hold) row is listed and drawn as a gesture`.

  **`game.test.ts`, a new `describe('third person')`:**
  - **Setup:**
    - Hoist `peopleKit()` (:1760) to module scope.
    - Build with `rig({ settings: { ...SETTINGS, view: 'third' }, characters: Promise.resolve(peopleKit()) })` and await a task.
    - Spy `PeopleSystem.prototype.figuresReady` (a getter) to true.
    - Add `placeCamera` and `mountLantern` spies to the fake kit with `Object.assign`, as the scene tests there do.
  - **Tests:**
  ```ts
  test('view first is as today: placeEye every frame, mountLantern never, the figure hidden', …);
  test('third person places the chase behind the player and hangs the lantern at the hand', …); // placeCamera's arg ≈ the pose of Task 3's first test from the player's spot
  test('a switch applies on the next frame, both ways', …);   // to first: placeEye, mountLantern(null) once; to third: placeCamera, the body facing the player's yaw
  test('until the figures are in, or with the kit failed, third person draws first person', …);
  test('right held stops you: sprint off, crouch kept, movement and look ignored (Review Focus 2)', () => {
    // next = { forward: 1, sprint: true, orbitHeld: true, lookDX: 100 }: x, z, yaw, pitch unchanged; player.noisy false
    // a crouched player stays crouched; released (orbitHeld false, forward 1): the player moves again
  });
  test('walking right turns the body toward the right at 12 rad/s while the player\'s yaw stays the camera\'s', …);
  test('hidden in the vines is first person with the body hidden; stepping out brings the chase back', …);
  test('in third person a talk frames over the shoulder and its look is measured from the eye (Review Focus 5)', …);
  test('touch mode: the chase is on, and nothing orbits', …);
  ```

- [ ] **Step 2: Run the tests and check they fail**

  Run: `npm test -- tests/game/input.test.ts tests/render/scene.test.ts tests/game/people.test.ts tests/game/game.test.ts tests/ui/controls.test.ts`
  Expected: the new tests FAIL. Every existing test still PASSes.

- [ ] **Step 3: Implement**

  - **`input.ts`:**
    - `mousedown`/`mouseup` handle `button === 2` while locked. Blur and unlock clear it.
    - `contextmenu` calls `preventDefault()` while locked.
    - `poll()` carries `orbitHeld`.
  - **`scene.ts`:** `mountLantern` re-parents the lantern only when its mount changes, then sets its position. It allocates nothing.
  - **`people.ts`:** `meetEyes` uses `this.host.eyeY?.() ?? camera y`.
  - **`Game.ts`:**
    - Build `this.rig = new ChaseRig(VIEW_FOV)` and `this.you = new PlayerFigure(this.body)` in the scene.
    - Register `opts.characters.then((kit) => this.you.setKit(kit), () => {})` **before** `new PeopleSystem`, so the people's compile sees the figure.
    - **`update`:** after `stepPlayer`, set `walking` and `walkYaw`: `walkYaw = p.yaw + atan2(strafe, forward)`, and `walking` is false on a paused or orbiting step. Then call `rig.look(orbiting, lookDX·look, −lookDY·look, p.pitch)`.
    - **`draw`:** when not filming and in third person:
      - `rig.face(walking, walkYaw, p.yaw, dt)`;
      - then `talkSpot ? rig.talk(...) : rig.follow(p, this.eye, boxes(p.x, p.z), realDt)`;
      - if that placed the camera, `placeCamera(rig.cam)`; otherwise `placeEye` as today;
      - `followShadow(p.x, p.z)` and `mountLantern(rig.hand)`;
      - `you.update(p.x, 0, p.z, rig.bodyYaw, playerMotion(walking, p.noisy, p.crouched), p.crouched && !walking, placed && rig.bodyShown, realDt)`.
    - **Switching:** on a switch into third, `rig.reset(p.yaw)`. In first person, the figure gets `shown: false`.
    - **Dispose:** both the dispose list and the build's catch free `you`.
  - **`controls.ts`:**
    - Add the `Right mouse (hold)` row: "In third person, stop and look round at yourself. Let go and the camera comes back behind you".
    - Add a Moving-group entry for it.
    - Add `Right mouse` to the gesture cap pattern (:303).

- [ ] **Step 4: Run the tests and typecheck, and check they pass**

  Run: `npm test && npm run typecheck`
  Expected: PASS. Every first-person test is unchanged.

- [ ] **Step 5: Commit**

  ```bash
  git add src/game/input.ts src/render/scene.ts src/game/people.ts src/game/Game.ts src/ui/controls.ts tests/game/input.test.ts tests/render/scene.test.ts tests/game/people.test.ts tests/game/game.test.ts tests/ui/controls.test.ts
  git diff --cached | grep -cE '^\+.*(/Us[e]rs/|/priv[a]te/tmp|scr[a]tchpad|hillm[a]n)'   # must print 0
  git commit -F - <<'EOF'
  feat(game): third person in play: the chase camera, your body, the right-button orbit and the lantern in your hand

  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01ERkp74iUqC1Bnj8jXgrad2
  EOF
  ```

---

### Task 6: Third person in scenes

**Files:**
- Modify: `src/story/scene.ts`:
  - `YouKey`, `Scene.third`;
  - `SceneFrame.you` and `SceneFrame.third`;
  - a `youAt` helper beside `cameraAt`;
  - the third-track checks in `checkScene`.
- Modify: `src/story/scenes/opening.ts` (`trailer.third`, `arrival.third`)
- Modify: `src/game/Game.ts` (the scene path in `draw`; the hand-back blend)
- Test: `tests/story/scene.test.ts`, `tests/story/opening.test.ts`, `tests/game/game.test.ts`

**Interfaces:**
- Consumes:
  - `ChaseRig.scene`, `ChaseRig.film`, `ChaseRig.blendFrom` and `ChaseRig.reset`, plus `PIVOT_Y` (Task 3);
  - `PlayerFigure.update` (Task 4);
  - the third-person draw path (Task 5).
- Produces:
  ```ts
  // src/story/scene.ts
  export interface YouKey { t: number; at: At; cut?: boolean }   // at.up: the feet's height, 0 when left out
  interface Scene { /* … */ third?: { you: readonly YouKey[]; camera: readonly CamKey[] } }
  interface SceneFrame {
    /* … */
    you: { x: number; y: number; z: number; yaw: number; motion: 'idle' | 'walk' };
    third: SceneFrame['cam'] | null;   // the scene's own third-person camera, or null: push the first-person key back
  }
  ```

**How `you` is derived:**
- **With no third track.** "You" stands at the camera's ground point `(cam.x, 0, cam.z)` and faces the camera's facing.
  - **Call:** the ground point means the ground, y = 0, even for a crouched or raised key.
  - The walk/idle choice uses the camera point's flat speed, taken analytically from the key pair: `|Δflat|·6u(1−u)/Δt`. "You" walks above `CONFIG.CHASE.sceneWalk`. A cut key, or the time past the last key, gives 0.
- **With a third track.** "You" is eased between keys the way the camera is (smoothstep, with `cut` jumps), with the yaw taken the short way. The walk speed rule is the same.
- **Third-person camera.** `third` is `cameraAt(scene.third.camera, …)`.

**The opening's tracks** (each key's maths is in `opening.ts`, from `CONFIG.CHASE`; story never imports game):
- **`CAR_FLOOR`:** the top of the car's floor at lift 1, starting from `LEAF_Y` (0.3, `render/base.ts`). The trailer test below pins it against CageView's car; if the floor plate's top sits higher, raise the constant to match.
- **`trailer.third`:**
  - "You" keys stand at `inCar(f)`: at t 0 and `LIFT_FROM`, f = `CAR_FLOOR − SHAFT_DEPTH`; at `LIFT_TO` and the end, f = `CAR_FLOOR`. Smoothstep over the same span as the lift, so you ride the floor exactly.
  - The camera keys at the same times are eye `inCar(f + 2.6, −1.25)` and look `inCar(f + 1.0, 0.3)`: above and behind you, looking down through the car's open top, inside the shaft.
  - **Call:** the figure stands idle from the start, with no lie-and-stand. The scene is black until `LIGHT_UP`.
- **`arrival.third`:**
  - "You" keys:
    - in the car at `inCar(CAR_FLOOR)` at 0 and 2.6;
    - on the rim, `{ ref: RIM, fwd: 0.4, up: 0.5 }`, at 4.4;
    - `spawnAt()` at `ON_GRASS`;
    - turned `π/2` at `ON_GRASS + 1.2`;
    - still turned at the end.
  - `opening.ts` keeps its own `PIVOT_UP` and `CHASE_ARM`, computed from `CONFIG.CHASE` exactly as chase.ts computes `PIVOT_Y` and `ARM`.
  - Each camera key is `chaseBehind(youKey, downDeg)`. It sits `CHASE_ARM·cos(down)` back along the key's facing in the rim's frame (`fwd − r·cos turn`, `right − r·sin turn`), at `feet + PIVOT_UP + CHASE_ARM·sin(down)`, and looks at `feet + PIVOT_UP` over the "you" key.
  - `downDeg` is 35 while you are in the car, so the line of sight clears the car's 2.3 m rails, and `CONFIG.CHASE.down` from the rim on.

- [ ] **Step 1: Write the failing tests**

  **`scene.test.ts`:**
  ```ts
  test('with no third track, "you" stands at the camera\'s ground point facing its way, walking while that point moves faster than 0.3 m/s', () => {
    // two keys 3 m apart over 2 s: at t = 1, walk (2.25 m/s); at t = 0.01, idle; you.y 0; you.x/z = cam's; third null
  });
  test('a third track places "you" from its keys (feet at up, 0 when left out) and films from its own camera keys', …);
  test('checkScene: a third track\'s keys start at 0, in time order, none after the end, and the last "you" key is within endEye of the hand-back spot unless the scene ends black', …);
  ```

  **`opening.test.ts`** (with its `anchorsOf`, `storyCage` and `carFloor`):
  ```ts
  test('the trailer in third person: you stand on the car\'s floor all the way up', () => {
    const above: number[] = [];
    for (let t = 0; t <= trailer.length; t += 0.05) above.push(sceneFrame(trailer, t, A).you.y - carFloor(storyCage(trailer, t)!.lift));
    expect(Math.min(...above)).toBeGreaterThanOrEqual(-1e-6); // never under the car's bottom (carFloor is its Box3 min)
    expect(Math.max(...above)).toBeLessThan(0.1);             // on the floor plate, not floating
    expect(Math.max(...above) - Math.min(...above)).toBeLessThan(1e-3); // riding it exactly: the same smoothstep as the lift
  });
  test('the trailer\'s third camera is above and behind you inside the shaft, looking down, and under the leaves until the hatch is open', () => {
    // every t: cam.y − floor = 2.6 > CONFIG.CHASE.headTop; lookY < y; |offset from the hatch centre| ≤ SHAFT_SIDE / 2 − CONFIG.CHASE.clear (1.7)
    // while storyCage(trailer, t).hatch < 1: cam.y < the leaves' underside (read from CageView as the car-top test does)
  });
  test('the arrival in third person: each camera key is the chase behind you, and you end on the hand-back spot facing its way', () => {
    // at each third key's time from 4.4 on (between keys the turn's chord runs shorter, so only at the keys):
    // the flat distance cam→you = CONFIG.CHASE.back (±0.01), the eye 2.65 over the feet, the look point chase.ts's PIVOT_Y over the feet (±1e-6);
    // the last "you" key is within endEye of sceneEnd, and its yaw is endAt's; no third camera eye is inside BASE_SOLIDS
  });
  ```
  Also check that `checkScene` finds nothing wrong with either scene on seeds 1–5, through the file's existing check.

  **`game.test.ts` (`describe('third person')`):**
  ```ts
  test('in third person a scene draws you and films the chase of its key; in first person the scene is as today', …);
  test('the trailer films its own third camera as it is, with you shown on the car floor', …);
  test('the hand-back blends from the scene\'s last camera to the chase over 0.6 s', …);
  test('a view flip mid-scene applies on the next frame, and a scene ended in first person hands back with no blend (Review Focus 3)', …);
  ```

- [ ] **Step 2: Run the tests and check they fail**

  Run: `npm test -- tests/story tests/game/game.test.ts`
  Expected: the new tests FAIL. The existing story and cutscene tests PASS unchanged.

- [ ] **Step 3: Implement**

  - **`scene.ts`:** add the types, `youAt` and the third-track checks. Resolve every third `At` inside the probe loop, so an unplaced anchor faults as the others do.
  - **`opening.ts`:** add the two tracks and `chaseBehind`.
  - **`Game.draw`, filming in third person:**
    - `shot.third ? rig.film(shot.you, shot.third) : rig.scene(shot.you, shot.cam, boxes(shot.cam.x, shot.cam.z))` picks the camera; if `scene` returns false, use `shot.cam`.
    - Then `placeCamera`, `followShadow(you.x, you.z)` and `mountLantern(rig.hand)`.
    - Then `you.update(shot.you…, motion, false, placed && rig.bodyShown, realDt)`.
    - Copy the placed camera field by field into a preallocated `lastCam`, and remember that the scene was in third.
  - **Hand-back:** on the first frame with no shot after a third-person one, call `rig.reset(p.yaw)` and then `rig.blendFrom(lastCam)`.

- [ ] **Step 4: Run the tests and typecheck, and check they pass**

  Run: `npm test && npm run typecheck`
  Expected: PASS.

- [ ] **Step 5: Commit**

  ```bash
  git add src/story/scene.ts src/story/scenes/opening.ts src/game/Game.ts tests/story/scene.test.ts tests/story/opening.test.ts tests/game/game.test.ts
  git diff --cached | grep -cE '^\+.*(/Us[e]rs/|/priv[a]te/tmp|scr[a]tchpad|hillm[a]n)'   # must print 0
  git commit -F - <<'EOF'
  feat(story): scenes in third person: you on screen, the cage coming up and the arrival hand-made, the hand-back blended

  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01ERkp74iUqC1Bnj8jXgrad2
  EOF
  ```

---

### Task 7: Dev shots and the browser smoke

**Files:**
- Modify: `src/dev/shots.ts`:
  - `viewRequested`;
  - a `TP_VIEWS` block appended after `GUIDE_VIEWS`: `'tp-wall'`, `'tp-orbit'` and `'tp-arrival'`.
- Modify: `src/main.ts` (`runShotsPage` sets `settings.view = shots.viewRequested(location.search)`; the bench stays at `'first'`)
- Test: `tests/dev/shots.test.ts`

**Interfaces:**
- Consumes: `Game.rig` and `Game.you` (Task 5), the opening's third tracks (Task 6), `stand` and `filmScene` (`src/dev/shots.ts`).
- Produces: `export function viewRequested(search: string): ViewSetting`, which gives `'third'` only for `view=third`.

- [ ] **Step 1: Write the failing tests** (`tests/dev/shots.test.ts`)

  - `viewRequested: third only for view=third, first otherwise`
  - `the third-person views come last and each skips unless the page asked for view=third`:
    - `SHOTS.slice(-3)` equals `['tp-wall', 'tp-orbit', 'tp-arrival']`;
    - the existing block pins gain the new block.

- [ ] **Step 2: Run the tests and check they fail**

  Run: `npm test -- tests/dev/shots.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement the views**

  - **`tp-wall`:** stand the player with a wall 1.2 m behind, so the arm is cut.
  - **`tp-orbit`:** call `game.rig.look(true, 2.6, 0, 0)` every frame until its SHOT, so the orbit stays held whatever the page's own input says, and you see your face.
  - **`tp-arrival`:** film the arrival at 8.6 s (`ON_GRASS + 2`) with `filmScene`.
  - **Without `view=third`,** each view logs a SHOT-SKIPPED line with the reason "third person not asked for".

- [ ] **Step 4: Run the tests, then shoot and compare**

  Run: `npm test && npm run typecheck`
  Expected: PASS.

  Check the owner isn't gaming, then run:
  - `arch -arm64 node scripts/shots.mjs --out <tmp>/tp-first --presets low,high --only corridor-afternoon,people-talk,hide-night,shaft`
  - `arch -arm64 node scripts/shots.mjs --out <tmp>/tp-shots --presets low,high --query 'view=third' --only corridor-afternoon,people-talk,hide-night,shaft,tp-wall,tp-orbit,tp-arrival`

  Expected:
  - **First person:** `<tmp>/tp-first/luma.json` matches `<tmp>/tp-base/luma.json` from Task 5 Step 0, with equal `calls` and every mean within 1%.
  - **Third person:** the pictures show your body behind and below the view centre. The wall shot is cut 0.3 m clear, and the orbit shot shows your face. The trailer shot has you in the car with the shaft above. In `hide-night` the view is first person.
  - **Near detail:** compare `corridor-afternoon` in first and third person, and check that the near detail still reaches round the player with the camera 3.2 m out. If it falls short, note it in the report as a follow-up.

- [ ] **Step 5: The browser smoke**

  Write a throwaway-profile script in `<tmp>` on the model of `scripts/shots.mjs`: port 5199, slot 3 only, with pictures in `<tmp>/tp-smoke`. Run it with `arch -arm64 node`. It checks:
  - **A fresh profile.** New Game in slot 3 shows the graphics card, then Play shows the pick, and nothing appears over the card. Start (Woman, Third) plays the trailer with her in the car, then the arrival from behind her.
  - **In play:**
    - you walk and sprint, and the body turns;
    - holding right stops you and orbits;
    - backing into a wall pulls the camera in, and the body hides when it is close;
    - an E talk is framed over the shoulder;
    - the vines are first person;
    - inside the shelter the roof isn't seen from inside (if it is, record it as a follow-up);
    - Settings → Game unticks Third person, and the next frame is first person.
  - **An old save.** Import a v4 save with no body into slot 3, then Continue: the pick asks once. Continue again goes straight in.

  Expected: every check passes, the pictures are saved, and there are no console errors.

- [ ] **Step 6: Commit**

  ```bash
  git add src/dev/shots.ts src/main.ts tests/dev/shots.test.ts
  git diff --cached | grep -cE '^\+.*(/Us[e]rs/|/priv[a]te/tmp|scr[a]tchpad|hillm[a]n)'   # must print 0
  git commit -F - <<'EOF'
  feat(dev): third-person shots (?view=third) and the harness pages pinned to first person otherwise

  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01ERkp74iUqC1Bnj8jXgrad2
  EOF
  ```
