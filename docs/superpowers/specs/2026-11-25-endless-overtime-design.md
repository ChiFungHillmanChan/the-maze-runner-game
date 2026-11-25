# Shiftwall: endless overtime after night 7, and hiding on a 12-second breath (short design)

## Intent

Today the run ends at the dawn after night 7 ("The maze kept you."), and a catch on night 6 or 7 also ends it.
The player wants the game to go on: after night 7 there is no time limit, but the Yard is no longer safe, and the
player can still find every page and still win. (User request, 25 Nov 2026.)

## What the player gets

**Nights 1 to 7: the same as now, except that the run no longer ends at the end of day 7.**

- A catch on any night from 1 to 7 costs a day: the player wakes at the next dawn in the Yard. This now applies to
  nights 6 and 7 as well, since there are always more days.
- Sleeping on the bedroll works on nights 1 to 7. Night 7 is the last safe night.

**The warning.** At dusk on day 7, a toast reads: "The gates will close one last time."

**From day 8 on ("overtime"):**

- **The gates never close again.** The dusk horn still sounds, so the player knows night is coming, but the gates
  stay up.
  - At the first dawn of overtime (the dawn that starts day 8), a toast warns: "The gates have failed. The Yard is
    no longer safe."
  - At each overtime dusk, a toast reads: "The gates stay open."
- **The Yard is no longer a refuge.** Husks are free to walk in through the open gateways. Nothing is added to
  draw them there; they simply are not walled out any more.
- **No sleeping.** The bedroll gives no prompt from day 8 on. *(My call: otherwise the player could sleep through
  every night, and the danger would be pointless.)*
- **A catch is death.** Caught by a Husk on night 8 or later, the run ends with "The maze kept you." This was the
  user's choice: option A, "always die if the husk catches". The same goes for a vault door sealing with the player
  inside, since today that counts as a catch.
- **The vaults keep opening.** Both vaults open every night from night 8, on the usual timing: they open at wave 2,
  warn at night t 120 and seal at t 138. Without this, a player missing page 5 or page 6 after night 7 could never
  win. *(My call.)*
- **The walls keep shifting.** There are three waves every night, forever.
  - Each overtime night shifts `SHIFT_SECTORS`' last value (3) of its sectors.
  - New wall states come from the seed, one night at a time, so the same seed always gives the same maze on the
    same night, including after Continue.
- **Husks.** Every overtime night has 6, the night-7 number. *(My call: it stays hard without becoming hopeless.)*
- **HUD.** The day chip reads "Day 8", "Day 9" and so on, with no "/ 7".
  - From day 8 the chip turns a warning red, so overtime is visible at a glance.
  - The dial, compass and every other part of the HUD are unchanged.
- **Saving.** The autosave runs at every dawn, without limit, and Continue works on any day. A save made before
  this change still loads.
- **Winning.** This is unchanged: all 6 pages, then the code at the exit. The end screen reads "Escaped on day 12"
  or whatever the day is.

**The page texts:**

- Page 4 adds: "After the seventh night, when the gates fail, it opens every night."
- Page 5 drops "and not a night more" and says the door opens on its nights, "then every night once the gates
  have failed".

## Goals and non-goals

- **Goal:** no time-out loss. A run ends only by escaping, by a catch in overtime, or by quitting.
- **Goal:** overtime feels more dangerous than the first week, and that danger is clearly announced.
- **Non-goal:** new monsters, new Husk behaviour, or extra difficulty ramps beyond the night-7 numbers.
- **Anti-goal:** a run that can no longer be won (vaults shut for good, or the walls cutting a page off). Every
  overtime wall state must keep the same reachability guarantee the first 7 nights have.

## Approaches

1. **An explicit overtime phase from day 8, with days unbounded (chosen).** The rules ask "is this day 8 or
   later?" and the night data is generated on demand. It is endless for real, and the first week is untouched.
2. **Raise `DAYS` to a big number, such as 99.** This is the least code, but it is not endless: day 99 still times
   out. It would also pre-plan 99 nights of walls at every start and still need every overtime rule anyway.
   Rejected.
3. **Loop the 7-night week.** This reuses nights 1 to 7. The walls would jump at each loop, because night 8 would
   start from night 1's plan rather than from where night 7 left them, and the vault nights would repeat a pattern
   the pages never mention. Rejected.

## Constraints and what is left to the builder

- **The core stays pure and deterministic.** That means `src/core/**` with no `three` and no DOM, randomness only
  through `rngFor`, and every existing test still meaningful.
- **Wall states generated on demand.** Generating overtime nights' wall states on demand must not stall a frame
  noticeably. Generate the next night's states at dawn, or earlier. A Continue on a late day may rebuild nights 8
  to N at load; measure that.
- **The 7-day assumptions must all be updated.** They are:
  - `CONFIG.DAYS` as a hard ceiling
  - the clock's `timeUp`
  - `canSleep`'s last-day check
  - save validation (`cycle` and `LAST_STATE`)
  - `HUSKS_PER_NIGHT` and `SHIFT_SECTORS` indexing
  - `hudDay`'s cap
  - the debug "next dawn" and "next wave" limits
- **The builder decides:** the exact red of the chip, where the overtime test fixtures live, and how
  `planNights` is split up to generate nights one at a time.

The user approved part 1 ("good", 25 Nov 2026), reading "always die" as applying from day 8 on.

---

# Part 2: hiding on a 12-second breath

## Intent

Today a hidden player is safe for as long as they like. The only threat is a Husk that sniffs their spot, and
holding Space beats that. With overtime there is no bedroll after night 7, so a player could hide all night. The
user wants hiding to have a rhythm and a risk:

- A visible timer runs while hidden.
- Every 12 seconds the player steps out on their own, breathes for 1.5 seconds, and steps back in.
- During those 1.5 seconds a Husk may see or smell them.
- Getting back in before a Husk notices is fine, and the 12 seconds start again.

(User request, 25 Nov 2026.)

## What the player gets

- **In the vines, you hold your breath.** A **12 s air timer** shows at the bottom centre, as a draining bar with
  the seconds left. It replaces today's breath meter. While the timer runs, no Husk can see, sense or smell you,
  including one sniffing your spot. *(My call: this follows from "if we hide back before the Husk sees us, it's
  OK".)*
- **At 0 s you step out on your own.** You are put just outside the vines, exactly as when you press E "Step out".
  The bar reads "Breathing", refilling over **1.5 s**.
- **Breathing is exposure.** For those 1.5 s you are an ordinary player standing in the open:
  - a Husk that has you in its sight cone sees you
  - one within 2.5 m senses you ("smells" you)
  - a Husk sniffing that very spot is within 2.5 m, so it finds you
  
  Breathing makes no noise, so Husks further off do not hear it. *(My call: a noisy breath would call in every Husk
  within 14 m every 12 s.)*
- **Then you step back in on your own** and the 12 s start again.
  - If a Husk saw you during the breath, it saw you slip back in. The existing rule then applies: it walks over and
    drags you out (stunned 1 s, then the chase).
  - In overtime that chase can end the run.
- **You can still choose.** These are my calls; without them the auto-cycle could trap you:
  - **Take your breath early.** Press E to step out and E to hide again. The timer restarts, so you can breathe at a
    moment you pick, when the corridor is clear.
  - **Leave instead of going back.** Pressing any movement key while breathing cancels the step back in. You stay
    out and can run.
- **Space no longer does anything.** Holding your breath is now automatic. The controls list, the menus' one-line
  reminder and the hint text are updated to match, and the gasp is removed.
- **Day and dusk:** the timer runs the same way, which is harmless with no Husks out. It keeps the rule simple.

## Hearing Husks (unchanged, for reference)

Each Husk clicks every 1 to 3 s and makes a sniffing sound as it starts a sniff. The nearest three within 15 m rasp
as they breathe. Every Husk sound is placed in 3D, so you can tell its direction. Your heartbeat speeds from 60 to
140 bpm as the nearest Husk closes from 20 m to 3 m.

## Approaches

1. **Replace the held-breath meter with the automatic 12 s cycle (chosen).** There is one breath system, and it is
   the one the user described. The sniff loses its own breath check: it only matters when it catches your breathing
   window.
2. **Keep Space as well, to stretch the 12 s.** This gives more control, but it means two breath systems to learn,
   and it undoes the auto rhythm the user asked for. Rejected.
3. **A cooldown instead of stepping out.** For example, being allowed to hide at most 12 s per spot. It does not
   match the step-out-and-breathe picture. Rejected.

## Constraints and what is left to the builder

- **Numbers live in CONFIG:** air 12 s and breath 1.5 s. The core rule stays pure and deterministic; the
  hide/breath cycle is unit-tested in `src/core/hiding.ts`'s style.
- **Stepping out uses the same exit position and checks** as the manual "Step out". Stepping back in does not
  re-check reach or facing; you go back into the same spot.
- **The builder decides:** the bar's exact look, and whether the "Breathing" state reuses the breath voice already
  in the audio engine.
