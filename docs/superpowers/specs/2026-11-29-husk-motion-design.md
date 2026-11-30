# Shiftwall: the Husk's real motion (design)

Status: the motion was approved by the owner on 2026-11-29 from the moving mockup (`2026-11-29-husk-motion/mockup-motion.html`). Branch `feat/husk-motion`, cut from design at febfeb0.

## 1. Intent

The owner asked for real movement for walking, running, scaring, dying, climbing and moving: "now it just a standard weird moves". Today's Husk glides with its legs frozen. It moves in a hold-then-lunge rhythm (`render/husk.ts` `follow()`) while its arms swing at random angles. The owner chose the hybrid style:
- **Patrol:** a heavy stone statue walking.
- **Spotting you:** it stops, screams, and drops onto all fours.
- **Chase:** it crawls on all fours.
- **Losing you:** it stands back up.
- **"Climb":** it climbs out of its burrow.

## 2. What the owner decided

1. **The motion is the mockup's:** 14 states, each with its own movement:
   - rise out of the burrow;
   - patrol;
   - investigate;
   - spot and scream;
   - drop;
   - chase on all fours;
   - search, which stands back up first;
   - sniff;
   - flush;
   - stunned;
   - flee;
   - burn;
   - dawn sink;
   - caught.
   
   Feet and hands are planted: the stride is tied to the distance moved, so nothing skates.
2. **Patrol speed is 2.0 m/s,** down from 2.5. Investigate keeps the game's own speed.
3. **The scream pause:** on spotting the player, the Husk stops for about **1.2 s**. In that time it turns its head, screams, rears and drops onto all fours, then chases. The player gets a short head start.

## 3. Goals, non-goals, anti-goals

- **Goal:** the Husk reads as a heavy cracked monolith that walks, hunts, crawls and dies, in every state the sim has.
- **Non-goals:**
  - No new AI.
  - No change to sight, hearing, chase speed or catch distance, beyond the two decisions above.
- **Anti-goals:**
  - Feet that slide.
  - Any echo of a franchise creature.
  - Frame cost on weak machines.

## 4. Constraints (graphics controller, maze-runner-66)

- One program, with no defines per state: state, phase and speed travel in data, not shader variants.
- Still 4 draws (stone, root, core, halo).
- No allocation per frame; packed arrays are written in place.
- The Auto quality probe draws the same shader.
- Low stays within 1 ms of before, worst frames stay under 50 ms, and the programs linked at build are unchanged.
- holdHusk and burnHideAt still hand over at the burn scene's first flash. Rise and sink are cued by nightFlow, which the motion reads and never drives.

## 5. Parts

1. **Pose maths (pure):** `render/husk/pure/motion.ts`, ported from the mockup's POSE section with parity tests. `render/husk/pure/motionDriver.ts` holds the per-figure driver: the gait clock from distance moved, crossfades and one-shot chaining.
2. **Render:** the figure split into 13 rigid parts, posed per instance in the herd's single program. The approach is the graphics controller's call; it was proposed as per-instance joint matrices in a data texture.
3. **Sim and game wiring:**
   - The sim's HuskMode maps to motion states.
   - The scream pause is a new sim hold of `CONFIG.HUSK.spotHold = 1.2` s between spotting and the chase. During it the render plays spot then drop, time-remapped from the mockup's 2.45 s to 1.2 s: the head snap at full speed, the still beat cut short, the rear and the scream quickened.
   - `CONFIG.HUSK.patrolSpeed` goes to 2.0.
   - nightFlow's rise and sink, the catch, the flush, stunned, flee and the burn's handover drive the one-shots.

## 6. Verification

- **Pure tests:** parity with the mockup, limits, no skating, the driver's chaining and continuity, and no allocation.
- **Sim tests:** the spot hold (no movement for 1.2 s, then the chase) and patrol at 2.0 m/s.
- **Full gate** in a quiet window. The graphics controller's timing rows: maze-husks, maze-night90 and the story phase, on Low, Medium and High.
- In-game pictures for the owner.
