# Live dev narrator + jump — design

Date: 2026-12-05. Branch: `feat/dev-voice` (the spoken-dev test branch; nothing here goes to `main` without the owner's yes).

## Why

The owner heard the dev's new spoken voice (George, `public/voice/dev/`) and liked it, then asked for the game to play
"like Stanley Parable is the point": **fun, the dev interacts with you the way people prompt an AI or a bot, and the dev
questions itself.** Climbing and doing work should make the dev talk more. Today the dev speaks only at fixed clock
moments (day 1's S2 lines, 12:30 lunch, 18:00 dusk, 20:59 build, the night lines, a catch's waking, story cues): every
remark is a *recap*. Stanley's narrator talks *while you act*, tells you what you will do, and reacts when you don't.

Second ask: **jump with Space.** There is no jump; on the wall tops a junction with no wall leaves a 4 m gap nobody
crosses (story/tops), and the owner wants to jump to explore further up there.

A third ask (more to do inside the maze, with Stanley-style set pieces) is a separate design, after this one.

## Goals

1. **Live reactions (A).** The dev reacts within seconds to what the player does: climbing (start, reaching the top,
   walking the tops, falling), working a duty, finishing or ignoring a TODO, going out into the maze, breaking a door,
   hitting a Husk, standing still, walking back, opening the map/journal, etc. A reaction gets sharper with repetition in
   the same run (1st, 2nd, 3rd+): "It's climbing." → "Climbing. Again." → "Why does it keep climbing."
2. **Prompting the bot (B).** The dev talks to the player like a user prompting an AI:
   - **The prompt.** Each morning (and when a TODO comes due) the dev *says* the day's TODO as a prompt: "Bot. Task one:
     talk to every character once." TODOs already exist (story/todos, S18 TODO_LINES) and are the dev's instructions.
   - **Obeyed:** dry praise, sometimes doubting ("Done. …That was fast. Too fast?"). `todo_fast` gets its own line.
   - **Ignored:** a ladder, like a frustrated user re-prompting: re-ask → rephrase ("Let me rephrase. Go. To. The.
     Fields.") → lower the bar ("OK. Any job. Pick one.") → give up and log it ("Fine. Noted. Patch tomorrow."). The give-up
     writes a patch-note line through the existing build notes (story/patches), so the next 21:00 slip carries it.
   - **Off-script:** when the player does something no TODO asked for (climbing, the truck, breaking a door) the dev
     treats it as the bot doing something it was never prompted to do ("I didn't ask for that.").
3. **The dev questions itself.** A thread of self-doubt lines woven into A and B, weighted by Humanity stage (b/o/s/k):
   early it doubts its code ("Did I write that behaviour? …I don't remember writing that."), later it doubts the bot and
   itself ("Am I talking to a bot right now?" "Why am I saying this out loud?").
4. **Every new line is voiced** by the same pipeline (`node scripts/dev-voice.mjs`), and translated into 繁 and 簡 (the
   i18n catalog test requires it).
5. **Jump (Space).** Space jumps, on the ground and on the wall tops. A running jump on the tops crosses a 4 m gap to the
   next top. A jump that lands on no top is a fall, which keeps today's fall rule (beats/climb `fall`: you wake in your
   room, logged `fell`), and the dev reacts ("…Did it just jump off my wall?").

## Non-goals

- New maze activities or set pieces (the third ask; its own design next).
- Changing the scheduled moments (lunch, dusk, build, night) — they stay as written; live lines fit around them.
- Changing the endings, Humanity rules or the TODO list itself.
- Voice acting by a person, or voice in Chinese (Chinese players hear English with Chinese captions, as now).

## Anti-goals (fails even if it works)

- **Chatter.** A dev that never shuts up stops being funny. Live lines are rationed (see Pacing).
- **Repeating.** The same line twice in a row, or the same reaction word-for-word all run.
- **Nagging that blocks play.** The ignore ladder never stops the player doing what they want; at most it changes what
  the dev writes in the patch notes.
- **Breaking the dev's character:** never named, never gendered, tired indie dev, dry; it thinks you are its test bot
  (beta spec). Lines stay short (the caption's 56 columns × 2 rows).
- **Breaking the save:** the live lines' memory goes in the existing dev log (`said` entries), no new save format.

## Constraints

- Captions stay typed (pink, `{p}`/`{del:N}` markup), and the voice plays with them (game/devVoice + audio/devSpeech).
- The caption queue shows one line at a time; scheduled moments must not be lost behind live lines.
- All new strings go through the script tables in `src/story/script/` so the i18n inventory, the voice generator
  (scripts/devVoiceLines.ts) and devHistory (the journal's Log tab, `lineTemplate`) can find them.
- Tests: the suite stays green (≈8,175), typecheck, build, the captions smoke step.
- Save slots 1 and 2 are never touched in testing; browser checks in a throwaway profile, slot 3.

## Approaches considered

| | What | Trade-off |
|---|---|---|
| **A. Reactions** | Hook the dev log's events (story/devlog LOG_KINDS: climb, wall, maze, talk, breakdoor, hithusk, fell, todo, walkback, sunset, map, journal…) to pools of live lines with repetition tiers. | Cheap, uses what exists; but only reactive — nothing to disobey. |
| **B. Prompt and disobey** | The dev states TODOs as prompts, watches compliance, praises or climbs an ignore ladder, comments on unprompted acts. | The Stanley core and the "prompting a bot" joke; needs a compliance watcher and more writing. |
| **C. Scripted set pieces** | Hand-placed narrated scenes. | Best writing, most work, least systemic — saved for the maze design. |

**Picked: A + B** (owner, 2026-12-05: "mix of A and b"). A is the base layer every event uses; B adds the prompts, the
ladder and the off-script comments on top. Self-doubt lines ride in both.

## The design

### Narrator layer (new: `story/liveLines.ts` pure + `game/liveNarrator.ts` system)

- **Inputs:** every dev-log event as it is logged (game/betaLog `logEvent` — subscribe, don't poll), the clock, the
  Humanity stage, the TODO state (story/todos `dayTodos`, `doneOn`), and a few live states the log doesn't carry
  (standing still, on a wall top, airborne/jumped). Jump is a new event (`jump`, and `jumpgap` for a gap crossed).
- **Output:** `DevVoice.sayCue(id, text, fills)` — the same queue as story cues, so caption, voice and the Log tab work
  unchanged.
- **Lines:** a new script table (`script/s19live.ts`): for each trigger, tiers `1`, `2`, `3+`, each a small pool per
  Humanity stage (the S1 rule: a missing stage takes the nearest lower). Ids `live.<trigger>.<tier>.<i>` so `pickPool`
  (never one of the last three) and `lineTemplate` work. About 30 triggers × 3 tiers × ~3 lines ≈ 250–300 lines to write.
- **Repetition tier:** counted from `said` entries / events of that trigger this run.

### Pacing (my call; tune in play)

- At most **one live line per 40 real seconds**; a burst of events picks the highest-priority one and drops the rest.
- **Priority:** scheduled moments > story cues > B (prompt/ladder) > A (reactions) > self-doubt.
- No live line while a talk is open, a cutscene plays, the black or a card is up, or the queue already holds one.
- A trigger's tier-1 line is near-certain; tier 2 ~70 %; tier 3+ ~40 % (so habits get fewer, sharper comments).
- Self-doubt: at most one per in-game day, only in a quiet moment (no event for 60 s).

### Prompt and disobey (B)

- **Prompt:** at 06:30 the dev says the first open TODO as a prompt; when one is done, the next one is prompted.
- **Watching:** a TODO is *being ignored* when, after its prompt, the player has spent N real minutes (my call: 3) doing
  other things without progress toward it (no event of its kind; for route TODOs, no approach). Each further 3 minutes
  climbs one rung: re-ask → rephrase → lower the bar → give up. Doing it at any rung resets with a rung-aware reply
  ("Oh. Now it listens.").
- **Give up:** logs a new event `ignored` (subject: the TODO id), which the next build's notes turn into a line
  ("Bot ignores task prompts. Retraining.") via a new patch rule — reusing story/patches' registry.
- **Off-script:** events no open TODO covers (climb, truck, breakdoor, hithusk, stack, shortcut…) take an "I didn't ask
  for that" flavoured tier-1 line before the plain reaction pool.

### Jump

- **Space** = jump (keyboard); touch gets a jump button beside sprint. Hold-Space-to-skip in cutscenes is unchanged
  (cutscenes take Space first).
- A vertical offset and velocity on the player (it has none today: height comes from story rules — tops `y`, perch).
  Ground: a ~1 m hop, landing back on the ground. Tops: while airborne, `stepTop` does not clamp; on landing, a top within
  `LEVEL` under the player takes it; none → the existing fall (beats/climb `fall`). Horizontal speed is kept through the
  air, so a sprint jump carries ~4.5 m and a walk jump ~2.5 m (my numbers; tune so a gap needs a running jump).
- Logged as `jump` / `jumpgap` / `fell`, feeding the narrator.
- The third-person figure needs a jump pose (the people rig has walk/run; a simple lift + tuck is fine for the test).

### Voice

- After the lines are written: `node scripts/dev-voice.mjs` (reads every script table incl. the new one; makes only new
  clips). Add `s19live` to `scripts/devVoiceLines.ts`.

## Left to the builder

- Exact trigger list and which log kinds need a live state added; line writing (in the dev's voice; the owner reviews
  the lines); jump feel numbers; the touch button's place; tests per module.

## Calls made after the builder check (mine; the owner can overrule)

- **When a TODO is prompted, and what "ignored" means.** Each TODO is prompted when it becomes doable (06:30 for
  any-time ones; ~1 game hour before a timed one: 17:00 for "back by 18:00", 20:30 for the 21:00 build, 21:00 for the
  night ones). "Ignored" is measured inside that TODO's own window: the ladder's rungs are spread across the time left
  (at most four rungs, at least 2 real minutes apart), so the dev never gives up on a TODO the player could not yet do.
- **Duties.** A (reactions) covers duty work: working a duty beside someone (`talk`) and finishing one get live lines,
  which is the owner's "doing works should trigger more dev talking". B (prompt and ignore) covers the TODOs only. The
  "lower the bar" rung exists only for TODOs that have an easier version; others skip it.
- **Stage k (the dev knows you are human).** No commands and no ladder: the prompt becomes a request ("If you want to,
  could you… No pressure."), and an ignored one gets one soft line, no patch note.
- **Repetition tiers** count within the current pass (a Back to Day 1 starts again at tier 1). Memory of earlier passes
  is a separate small pool: on a trigger's first time in a pass 2+, a 1-in-3 chance of a "you did this last time"
  line instead (that is what the dev log's every-pass memory is for).
- **Voicing:** lines are voiced as soon as they are written (it costs about a dollar), the owner reviews them in play,
  and only edited lines are re-voiced; translations are done with the English and updated with it.
- **Log size:** jumps are not logged one by one: `jump` merges into the day's single entry (n = count), `jumpgap` likewise;
  live `said` lines are capped by the pacing (≈ 100 a day at most). MAX_LOG (4,000) stays.
- **Save loader:** the new patch rule's id is added to RULE_ID in story/devlog.

## Owner's answers (2026-12-05: "approve. do it")

1. **Jump distance:** "jump 2 block. if speed up and jump will be 3x" — read as: a jump from a walk carries **2 cells
   (8 m)**, from a sprint **3 cells (12 m)**. So sprint is allowed on the tops now (it was off). Landing is the forgiving
   kind (my pick, unanswered = accepted): the nearest top within 1 m of where you come down, from 2.5 m below to 0.3 m
   above your take-off height (stack pads count); nothing there is a fall. My call: on the **ground** a jump is a plain
   hop at the speed you had (no 8–12 m lunge, which would outrun every Husk and skip the maze); only the tops get the
   long jump. One constant each, easy to change.
2. **Night layer (owner's idea):** "at night, we can let dev talks like how he talks to human like (finally rest), wait
   bot havent sleep … and talk like fixing XXX, YYY". So:
   - **The dev's own night, aloud.** After 21:00 the dev is at home and talks like a tired person, not to the bot:
     "Finally. Rest." "Cold noodles. Again." Then, if the bot has not gone to sleep by ~22:30: "…Wait. The bot hasn't
     slept." → later "Why is it still up? Bots don't need sleep. …Do they?" When it does sleep: "Good night, bot.
     …Why did I say good night." Weighted by Humanity stage like everything else.
   - **Fixing out loud.** During each night build (21:00, 00:00, 03:00) the dev reads what it is fixing, one short line
     per patch rule in that build's notes: "Fixing the climbable walls…" "Sealing that shortcut in {zone}." "Patching
     whatever it did to {person}'s door." A new FIX_LINES table keyed by rule (P1–P21). Jumping is talked about, never
     patched (my pick, unanswered = accepted).
