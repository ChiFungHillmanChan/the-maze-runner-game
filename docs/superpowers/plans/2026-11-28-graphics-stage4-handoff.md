# Graphics stage 4: hand-off (the people)

Stage 4 rebuilt the eighteen people to the approved option 4: smooth bodies grown to stand 1.75 m, smaller heads and fists, cloth, skin, hair and leather from one painted texture set, and a face on everyone near, which blinks and fades in by distance. The story session ran the plan (`2026-11-28-graphics-stage4-people.md`, next to this file) and the graphics session reviewed every hunk in its files.

- **Where it is:** four batches on the integration branch `lane/gfx4`, each handed to the graphics session to merge into `gfx/real-world`:
  - batch 1 (Tasks 3, 4, 5, 7) as d546f15;
  - batch 2 (Tasks 2, 6, 9) as 62f0dfa;
  - batch 3 (Tasks 1, 8) as a76653b;
  - batch 4 (Task 10 and Task 11's camera re-aim) at 20be9bf, merged as c7caa86.
- **Batch 5 is the last.** It carries:
  - Task 10's follow-up, c0a70f7 on `lane/gfx4-t10`;
  - Task 11's two lanes, both from 20be9bf: six commits on `lane/gfx4-t11a` (6225df0, 7dcd6c7, 9044bf8, 9b21881, 4600c39, f5411ab), and the device rows (16f988b) and this hand-off on `lane/gfx4-t11b`.
  - It lands after the graphics session's terminator fix (318c868, below), so it takes both changes to `bodyMaterial.ts`.
- **Gate:** both tsc configs, the tests and the build, every run green, with no chunk over 1000 kB (the kit's 3,758.50 kB is an asset):
  - on `lane/gfx4` with batch 5 merged (f18e00d), 3593 tests pass and 1 is skipped;
  - after the final review's fix wave on `lane/gfx4-fw` (the face layer's fix, d6ab8f1, and the device rows), 3595 pass and 1 is skipped: the two new tests are the face layer's. The build has index at 769.27 kB and three at 665.68 kB.
  - Before batch 5: 3539 at 20be9bf, and 3547 on `lane/gfx4-t11a`'s head (f5411ab).
- **Reviews:** every task had a task review, and the graphics session reviewed every hunk in its files.
  - Each task's findings were fixed in at most one fix round.
  - The one left open, the acne on the heads, is now fixed on the bodies (see Carried).
  - Task 11a's six commits reviewed clean: spec met, quality Approved, no Critical or Important findings. Its eight Minors are carried (below).
  - Task 11b's commits are docs.
  - The graphics session OK'd the two Task 11 changes in its files (the accessor and the seat test's bound) as hunks before they were committed.

## What landed

- **The people views (Task 1, ruling F15):** ten views in the shots tool: breakfast (aimed so at least three faces look at the lens), day, a talk, from below, the whole cast, dusk, a sitter, night, the first night's scream, and a hatless crown (added in Task 10).
- **The attire set (Task 2, F2):** five 512 × 512 tiles (skin, hair, a plain weave, a twill, leather) painted in one 512 × 2560 image with three maps, from the mockup's painters, with each layer's painted means as its stand-in.
- **Smooth, grown bodies (Task 3, F5, F6):** each part welded and its normals recomputed in the bake; the bind pose grown 1.143 so the sixteen bodies stand 1.75 m on average; `SEAT` re-measured; `kit.bin` re-baked once.
- **The face's pure parts (Task 4, F10, F13, F14):** seeded eye colours, blinks every 2 to 6 s, and the fade band.
- **The face's shapes (Task 5, F8, F9):** eyes, lids, brows, nose and mouth in 5,152 triangles, fitted to each body by its Face part's box.
- **One body material (Task 6, F1, F3, F4, F11, F12):** one `MeshPhysicalMaterial` per person and one program for everyone; skin, hair, cloth and leather by part; cloth coordinates made in the shader from the bind pose; the model's Face, Eyes and Eyebrows folded away while a face is fully in.
- **Proportions (Task 7):** Head ×0.68 and both fists ×0.8, set after every mixer step; `EYE_LINE` measured; the talk view pinned.
- **The face layer (Task 8, F7):** every face one instance of one draw, on its Head bone, with its own colours, blink and fade.
- **Layered sets in Surfaces (Task 9):** a set's tiles as texture arrays through the bank, views of the painted bytes, resident for the session.
- **The people view (Task 10):** everyone dressed, proportioned, faced and blinking for one more draw; the 12 nearest cast shadows on High (Task 11 lifts the cap, below); nobody shows until the kit's compile settles, at most 10 s.
- **A hidden face casts no shadow (Task 10's follow-up, c0a70f7):** each body's shadow pass folds the model's Face part away as its colour pass does. Each body has its own shadow-pass material on one shared program, so programs stay 63 on High and 50 on Low. The cost is about 18 more uniform uploads a frame on High in the people views, expected to be negligible. It joins batch 5, so the numbers below, measured on 20be9bf, do not include it.
- **The story's cameras (Task 11, Step 3):** the cutscenes that frame a face aim at the eye line (`FACE_UP` in the story's scene file, pinned equal to `EYE_LINE`).
- **Tuning (Task 11, Step 1): nothing moved.** Every value in `ROLE_LOOK` and the face layer's kinds table already equals the approved mockup's: skin, cloth, whites, iris, pupil, brow (hair × 0.724), lip and `FACE_BAND`.
  - The dusk faces still read dim and flat against the reference, because the dusk light has no low key light from the side. Carried, below.
  - The iris's share of the white is face geometry, so changing it is the user's call.
- **Night, behind and below (Step 2): clean on High and Low, no fix.** By firelight the faces neither glow nor sink to black, and from below no face shows through a head or a chin.
- **The story pictures (Step 3):** the eyes are in frame in `people-scream`, `people-sit`, `people-talk` and `storyFen`.
  - `testIntro` hid Mara's head behind the start post. That is fixed (below).
  - `rescueHome` shows Ivo's back, and it stays that way by ruling.
- **`SEAT.behind` 0.255 → 0.245 (6225df0):** the fire's logs move 1 cm toward the sitters' feet, so they sit under every body's seat. The numbers are below.
- **The seat test's bound (9b21881):** a seat may float at most 1.5 cm, as the character test allows; it was 2 cm.
- **Everyone near casts a shadow on High (7dcd6c7):** the cap is now the cast's size (18), so it can't bind today. The ranking stays in the code as the lever, tested at 12, and its comment names when to take it back.
- **A talk eases the look to the talker's eyes (4600c39, remedy A):** see "Rulings made during the stage".
- **The runner test's camera beside the start post (f5411ab):** `POST_VIEW` moves 0.8 m sideways in `testIntro` and `testPass`.
  - The sight line to Mara's eyes now clears the post's axis by 0.377 m; the post's radius plus 0.2 m needs 0.306. Before, it passed 0.010 m from the axis.
  - A test checks every frame that holds on her eyes, and a second test holds the course look.
- **The attire's stand-ins through one accessor (9044bf8):** `attireStandIns()` in `peopleSets.ts` returns one frozen, typed table, made once.
  - The face layer and the faces exhibit read it with no `!` or cast.
  - The values are unchanged and pinned.
- **The device rows (16f988b):** see the last section.

## Rulings F1–F15, each with its cost if wrong

| # | Ruling | Cost if wrong |
|---|---|---|
| F1 | One `MeshPhysicalMaterial` per person, roles read from the kit's `part` attribute through `uRoleOfPart`, one program for all eighteen. | A look that needs its own shader feature (a coat, a sheen on one part) turns it on in every person's program. Splitting by part instead costs about 110 more calls at breakfast. Measured: the bodies share one program; stage 4 added one program in all (62 to 63 on High). |
| F2 | The five surfaces are one set, `attire`, three `DataArrayTexture`s of five layers. | The set is the cache's largest record (15.7 MB), which IndexedDB copies on the page thread when it is saved and read back, and about 21 MB on the GPU for the session. A repaint uploads all five layers. |
| F3 | Cloth coordinates made in the fragment shader from the bind-pose position, four 0.25 m tiles a turn. | Sleeves and trousers can streak where the T-pose bind runs along them, and the crown samples the coarsest mip at the axis. Neither showed in Task 10's talk, line-up or crown pictures. |
| F4 | No clearcoat on leather. | Belts and shoes read a touch flatter than the mockup's. |
| F5 | Each part welded on its own and its normals recomputed, in the bake. | Every corner within a part is smooth, the cube head's and the shoes' edges too. Changing it means a re-bake, about 7 MB more history. |
| F6 | The grow baked into the bind pose; head and fist scales set absolutely after every mixer step. | A figure the mixer did not step keeps last frame's scales; any other system that writes these bones' scale is overwritten each step. |
| F7 | All faces one `InstancedMesh`, count 0 until someone is near, written in `PeopleView.update`. | Its draw is never frustum-culled, and a raycast cannot hit a face. |
| F8 | A face is at most 6,000 triangles; it is 5,152. | Eighteen faces are 92.7k triangles, about 14 % of the busiest frame (people-cast on High). A coarser face is the second Low lever (below). |
| F9 | The face's numbers fitted to each body by its Face part's box, from `FACE_REF` on `OldClassy_Male`. | The sixteen boxes agree to within 2e-7, so the fit is nearly the identity. A new body whose Face part sits elsewhere is fitted by its box and needs its own picture. |
| F10 | The face distance is People detail (8, 15, 25, 40 m); the face dithers in over the last metre, by distance alone. | No hysteresis: someone standing at the edge keeps a steady dither. In play the told value never arrives yet (see the wiring gap), so the tier's value holds. |
| F11 | Beyond the face distance a person keeps the same material, with the model's own features. | Far figures keep the model's printed features; mipmaps take the cloth to its mean colour. |
| F12 | The model's Face part folds away only while the face is fully in. | While a face dithers in, the model's features show under it for about a metre. |
| F13 | Blinks a pure function of a per-person seed and the view's own seconds: 30 ms closing, 60 ms shut, 30 ms opening. | None in state. A half-shut pupil draws smaller for one or two frames (accepted). |
| F14 | Eye colour seeded on its own stream, one of five. | None to the palettes; only five colours across eighteen people. |
| F15 | The people views in the shots tool first. | The tool carries ten people views that both sessions edit, so merges there need care. |

## Rulings made during the stage

From the stage's ledger, each with its cost if wrong:

- **People stand 1.75 m:** the grow is 1.143, measured, not 1.1. Cost: a 4 % height change and one re-bake.
- **The eye line's band is 8 cm,** and the talk view's window for the eyes is −0.5 < ndcY < 0.05 at 0.8, 1.2 and 2.0 m. Cost: Worker_Female's eyes sit 7.2 cm under `EYE_LINE.stand`; at the closest talk the five lowest faces fall at ndcY −0.57 to −0.67. Task 11 shot it: at 0.8 m the dialogue panel covers them (only Fen's cap shows above it, and even Rook, a taller body, shows only his hair and forehead). The remedy is the next ruling.
- **A talk pitches the look toward the talker's eyes (remedy A), with an ease.** When a talk opens, the pitch moves to atan2(`EYE_LINE.stand` − the camera's eye, distance − 0.2) over 0.25 s with a smoothstep, the same as the talk's open grace, on the frame's real seconds.
  - Story talks (`talkTo`) open the same way, so they ease too.
  - A talk pauses the run, so nothing else moves the pitch meanwhile.
  - Closing the talk leaves the pitch where it is.
  - The pitch moved shows on the next frame, 17 ms at 60 fps.
  - It was picked over remedy B, a 1.5 m minimum talk distance: B narrows the talk ring to 1.5–2.0 m and misses story talks.
  - Cost: a small view move as each talk opens.
  - **The `people-talk` view plays it too:** its talk opens with `talkTo`, so the view eases to about −0.13 rad at 1.8 m. Pictures of that view taken after 4600c39 frame lower than Task 10's set. That is expected, not a regression. Compare pictures or counts of that view only from the same side of 4600c39.
- **`SEAT.height` is the old 0.22 times the grow,** not the mean of the bodies' lows, which sinks Worker_Female 3.2 cm into the log. Cost: a few millimetres of sit height.
- **Figures and faces wait for the kit's compile (the graphics session's ruling),** at most 10 s, then show and say so once. Cost: a pop-in or a compile hitch at a run's start. Measured in Task 10: the figures show about 9.5 s before the opening's first actor shot, under the black.
- **Only the 12 nearest people cast shadows on High (the graphics session's draw-call lever),** ties by id, decided afresh each frame. Cost: a shadow can pop when the ranking changes (measured below).
- **The cap lifted above the cast (graphics, Task 11).** `SHADOW_CASTERS` is `CAST.length`, so everyone within 25 m casts on High and nothing pops today. The ranking code and its test stay as the lever.
  - Calls on High: people-cast 205 → 211, base-breakfast 229, unchanged.
  - **Take it back** if base-breakfast or people-cast passes 245 calls on High after stage 2 Task 13's new base. Then take it back as hysteresis, not a hard swap: a caster leaves only 2 places past the cap, or once it is 1.5 m further. Add a fade of its foot patch over about 0.3 s.
  - Cost if wrong: Task 13's base adds about 9–10 calls on High, and the cap may be needed back. It binds in crowd cutscenes, where a hard swap would pop in a story beat.
  - If taken back, the margin is either a function of distance alone (stateless) or a ruled exception; decided then.
- **`rescueHome` stays as it is.** At t 6.4 of 11 s Ivo speaks to the crowd, so his back with their faces beyond is the beat. Cost: one shot without his face.
- **`testIntro`'s hidden face is a story bug, from before stage 4.** The camera, the start post and Mara's mark stood almost in a line. `POST_VIEW` moves sideways in `testIntro` and `testPass`, and Mara's mark is unchanged. Cost: the course look frames a little differently.
- **A non-square set is a one-map strip with no layers** (batch 2's integration). The set loop's own assertions are the rule, in place of a closed list of strips. Cost: none known; a later non-square set with more than one map would still be caught by those assertions.
- **The attire arrays stay resident for the session** (graphics). Cost: about 21 MB of GPU memory held between runs.
- **Brows are the hair colour × 0.724,** folding in the hair layer's mean albedo. Cost: brows a touch darker.
- **The pupil sinks 0.004 into the eye as the lid closes,** so it never shows through the lid. Cost: one shader line and its sweep test.
- **The story's scenes never import render:** the eye line reaches them as `FACE_UP`, pinned equal to `EYE_LINE` by a test. Cost: two constants; a drift fails the test.

## Measured

### The kit's size line (Task 3)

| | before stage 4 | after |
|---|---:|---:|
| kit, raw | 7,462,068 | 3,758,508 |
| kit, gzip | 2,453,432 | 1,838,091 |
| the GLBs it replaces, raw / gzip | 7,650,280 / 2,519,307 | the same |
| margin, raw | 188,212 (2.46 %) | 3,891,772 (50.87 %) |
| margin, gzip | 65,875 (2.61 %) | 681,216 (27.04 %) |

The weld shrinks each body's vertex arrays to 38.5 % (136,867 vertices to 52,695, the same triangles), so the kit halves. The size gate is far from tripping.

### `SEAT`, `FIGURE_BOUNDS` and `EYE_LINE`

- **`PROPORTIONS`:** grow 1.143, head 0.68, fists 0.8. Standing idle the sixteen are 1.728 to 1.780 m, 1.750 on average at Idle's first frame.
- **`SEAT`:** `{ height: 0.251, behind: 0.245 }`, from `{ 0.22, 0.22 }`.
  - Task 3 set `{ 0.251, 0.255 }`: the fire's logs rose 3.1 cm and moved 3.5 cm further behind the sitter's feet.
  - That left the Casual2 and Casual3 sitters 1.81 cm afloat on the yard's log, against the 1.5 the character test allows: their seats are lowest 7 cm ahead of the log's axis, on its sloping face.
  - `height` can't move: the character test leaves 0.2480 to 0.2528.
  - Task 11 moved `behind` to 0.245 (6225df0), measured square to the log's faces:

  | Sitters | Yard log, 0.255 | Yard log, 0.245 | Today's base log, 0.245 |
  |---|---:|---:|---:|
  | Casual2, Casual3 | 1.81 cm afloat | 1.10 | 1.40 |
  | Worker_Female, the lowest on the yard's log | | 0.64 cm sunk | |
  | The lowest overall | | | 0.34 cm sunk |

  - The calves clear the log's front by 3.53 to 4.54 cm, against the 3 cm the seat test wants. The character test is unchanged.
- **`FIGURE_BOUNDS`:** `{ y: 0.9, radius: 2.2 }`, unchanged. Its worst pose reaches 0.996 of the radius without the proportions and 0.896 with them, as they run in play. `radius: 2.3` would give back 5 % if a later clip needs it.
- **`EYE_LINE`:** `{ stand: 1.49, sit: 1.31 }`, against measured means of 1.497 and 1.310. Every body is within 7.2 cm standing and 6.9 cm sitting. The face stands 0.20–0.21 m ahead of the feet.

### Draw calls and triangles (Task 11, Step 4)

Measured on High in the shots tool at 1512 × 945, pixel ratio 2, on the development Mac in headless Chrome, on today's base (the game still draws it; the new camp is on the look page until stage 2 Task 13). Calls count every pass; the shadow column counts the draws inside the shadow pass. These numbers are from 20be9bf, before remedy A (4600c39), so `people-talk`'s are from its level view.

| View | Calls | Shadow | Faces drawn | Casters | Frame triangles | People's triangles (shadow, faces) |
|---|---:|---:|---:|---:|---:|---:|
| base-breakfast | **229** | 79 | 11 | 11 | 640.7k | 194.5k (65.5k, 56.7k) |
| people-breakfast | 216 | 77 | 10 | 10 | 602.7k | 176.1k (62.3k, 51.5k) |
| people-cast | 205 | 59 | 18 | 12 | **671.7k** | 276.9k (73.0k, 92.7k) |
| people-night | 159 | 79 | 16 | 12 | 529.2k | 251.9k (72.3k, 82.4k) |
| people-talk | 188 | 46 | 2 | 2 | 423.0k | 69.3k (10.2k, 10.3k) |

- **Breakfast is 229 calls, people on today's base,** under 250. Stage 4's own share is one draw: 228 before Task 10, 229 after.
- **After the cap's lift (7dcd6c7):** people-cast is 211 calls, because the six past twelve now cast. base-breakfast stays 229; its crowd never reaches twelve casters. people-night gains about 4, as its sixteen at the fire all cast.
- **The busiest frame is 671.7k triangles** (people-cast), under §7's 1.5 M. The six new casters add their shadow triangles to that, about 6k each (a person's share of the shadow column above), so it stays far under.
- **Programs:** 63 on High and 50 on Low in every people view.
- **Caveat (added 2026-11-29, after Part B's bench smoke run).** These rows were timed with the bench from before Part B's Task B5a. A smoke run of that bench, with only B5a's step log added and on a later tree (the log did not apply to this tree), showed the opening scene still filming in every scene: `filming=true`, with the clock held at base-noon. So these rows most likely timed a paused run with the opening scene on screen, not play. They stay valid against each other, since both sides used the same bench, but must not be compared with rows from the B5a bench or later. Any new before/after re-times both sides on the current bench.
- **The frame-time bench** (`VSYNC=1 scripts/bench.sh`; the rule is no frame over 50 ms after the start settles) ran twice. Both runs were on 20be9bf plus the device rows, which are docs only, on a quiet machine.
  - Run 1 broke the rule once, with one frame. Run 2, on a warm server, held it in every scene.

  | Run | Preset | Start settled, from before the build / from `start()` | base-noon worst | maze-nightfall worst | base-dusk worst |
  |---|---|---:|---:|---:|---:|
  | 1 (High, Medium, Low; load 1.6) | High | 2,843 / 1,929 ms | **116.6 ms** | 16.8 ms | 16.8 ms |
  | | Medium | 714 / 363 ms | 16.8 ms | 16.8 ms | 16.8 ms |
  | | Low | 1,060 / 464 ms | 16.8 ms | 16.8 ms | 16.8 ms |
  | 2 (Medium, High; load 2.3–2.4) | Medium | 379 / 33 ms | 16.8 ms | 16.8 ms | 16.8 ms |
  | | High | 379 / 25 ms | 16.8 ms | 16.8 ms | 16.8 ms |

  - **Run 1** had one frame of 116.6 ms, in High's base-noon. It came after the scene's own 2 s settle, and the scene drew 475 frames against 481.
    - The script had started its dev server cold, so High ran first, on a cold server, and its start took 2,843 ms.
  - **Run 2** put High second, after the server and its caches were warm. Each start settled in 379 ms.
    - A local logging patch, not committed, recorded each scene's wall-clock times, every frame of 33 ms or more, and every long task after the start. No frame of 33 ms or more came in any scene, and no long task after the start.
  - **Ruling: stage 4's bench passes on run 2, a ruled pass, not a clean one.** Under the agreed rule alone, run 1 fails: one frame over 50 ms at a load of 1.6. It is ruled a pass on run 2 because of where that frame came from:
    - Run 1's single 116.6 ms frame came in the first High scene of a cold dev server: its start took 2,843 ms against 379 warm.
    - It did not reproduce warm, where no long task came after the start.
    - It is recorded as not a game stall, and not explained.
    - Cost if wrong: a real hitch of about 117 ms in High's `base-noon`. The device rows on a built page must catch it, and that check is added to them.
  - Every scene holds 60 fps. Draw calls per frame are at most 197 on High (base-noon), 194 on Medium and 177 on Low.

### The faces' cost on Low (measured before any lever, on 20be9bf)

| View on Low | Faces drawn | Face triangles | Frame triangles |
|---|---:|---:|---:|
| base-breakfast | 0 (the crowd is beyond 8 m) | 0 | 518.5k |
| people-talk | 2 | 10.3k | 412.8k |
| people-cast (the most in any view) | 16 | 82.4k | 588.4k |

- **Triangles:** 5,152 a face, so eighteen are 92.7k, as estimated.
- **Time:** the face draw, timed alone between two `gl.finish` calls and less an empty bracket, takes about 0.02 ms on the development Mac at Low and at High, for 2 to 18 faces, which is at the limit of the page's timer. A whole-frame comparison with the faces shown and hidden is lost in the noise (±0.3 ms).
- **The estimate stands untested on the floor devices:** 0.3–0.5 ms on a UHD 620 and 0.2–0.4 ms on an iPhone 11, about 1–1.5 % of Low's 33 ms. The device rows check it.
- **Levers, in order, not taken:** Low's face distance 8 → 5 m (`settings.ts`, one number), then a coarser face for Low and phones (12 × 8 spheres, about 3.1k triangles, 40 % fewer; the lid's ray test re-run).

### Texture memory

| | High and Medium | Low |
|---|---:|---:|
| The people's set (`attire`), in the bank | 15.73 MB | 3.93 MB |
| The people's set on the GPU, with mips | 20.97 MB | 5.24 MB |
| Every set and the seven older textures, in the bank | 72.97 MB | 21.84 MB |
| The same on the GPU, with mips (× 4/3) | about 97 MB | about 29 MB |

- The totals are from the sets' own shapes, and the GPU rows assume every texture is mipmapped. Against the pre-flight's estimate of 70.4 / about 94 MB (High and Medium) and 21.2 / about 28 MB (Low), the bank totals are 2.6 MB and 0.6 MB over, and the GPU totals (97.3 and 29.1 MB) 3.4 MB and 0.9 MB over the estimate's own 93.9 and 28.3 MB (each bank figure × 4/3).
- **In play today Low holds the High size.** Nothing in the game applies Texture quality to the session's surfaces (only the look pages do), so a run on Low paints and holds `attire` at 512: measured in the game on Low, Medium and High alike, 19.20 MB in the bank (the attire 15.73, the older textures 3.47) and about 21 MB of the attire's on the GPU. It is part of the wiring gap below.
- **The attire record is 15.7 MB,** the largest in the cache; IndexedDB copies it on the page thread when it is saved (a first start) and read back (every start after). A device row checks both for a hitch.
- **Medium's memory is the user's call if it is tight:** the lever is the people's set at 256 on Medium.

### Shadow pops when the ranking changes

The eye walked at the player's walking speed (4 m/s) along lines through two crowds on High, and every change in who casts was logged. At a sample of changes the run froze, drew the frame with the old casters and with the new, and counted the pixels that differ.

- **Breakfast (people-breakfast's crowd): no pop from the cap.** At most twelve people stand there (sixteen on stage, four of them away on runs), so the 12-caster cap never binds: 60 changes along five lines, every one a figure leaving or entering the view. The two nearest of those changed no pixel.
- **The whole cast lined up (people-cast, afternoon): the cap binds, and a swap shows.** 21 swaps along four lines, between the 12th and 13th nearest, at 4–12 m. Four were shot: 77, 1,929, 13,310 and 13,771 pixels changed (at most 0.34 % of the frame). The larger ones are a shadow patch at a back-row person's feet that appears or goes at once. It is plain on a still before-and-after, and small: one figure's shadow among eighteen.
- **Culling a figure takes its shadow with it** (as before stage 4): with the line-up, a figure culled at 3 m left a shadow patch at the frame's corner.
- At twelve, the cap bound wherever more than twelve people were in view within 25 m: the line-up, and the night's sixteen at the fire.
  - The walk was measured on 20be9bf, before the lift; since 7dcd6c7 nobody swaps.
  - The numbers stand for the lever if it comes back, with the agreed hysteresis and fade.

## Carried

**Into stage 5 (§12.8 keeps talking mouths and rounder heads out):**
- The Husks.
- The cutscene sets' close-ups.
- The lantern and the shaft.

**To the graphics session:**
- **The acne on the heads: fixed on the bodies; the face layer follows as term-face.**
  - **The fault:** a fine cross-hatch on foreheads and cheeks at talk distance on High, where the people shadow themselves at the sun's terminator.
  - **Task 10 shipped with the hatch, accepted for now.** An inward push along the normal changed nothing up to its 6 cm bound. k = 0, 0.25, 0.5, 0.75 and 1 shadow texels (High's texel is 5.86 cm) all left the 1 m forehead hatched. 18 cm halved it, and 25 cm cleared it but darkened the whole face and fattened the leg shadows.
  - **The fix is the graphics session's receiver-side terminator change,** merged into `gfx/real-world` as 318c868.
    - The directional shadow's normal bias grows as N·L falls: `shadowNormalBias × (1 + TERMINATOR_K × (1 − sat(N·L)))`, with `TERMINATOR_K` 5 and no fade.
    - Only the body program's directional lines change; the fire's and the lantern's lines stay three's own.
    - The program key is constant, so programs are unchanged.
    - At 1 m on High the forehead hatch is gone. The brim's and hair's own shadows on the face are unchanged from k 0.
  - **k 5 over k 4, by ruling:** the chin's shadow on the neck halves. That reads less than k 4's 1 % of hatch left at talk distance. Cost: a slightly flatter neck under a low sun.
  - **What's left: the face layer's lids and nose still hatch on High,** and remedy A puts close faces mid-view more often.
    - The fix is the same line in `faceLayer.ts`, importing `TERMINATOR_K`, with a test that the shader gains only that line and no program. This is term-face.
    - The graphics session cuts it from the merged head once batch 5 is in.
  - Low has no hatch: people cast only on High.
  - The fold-only depth material (c0a70f7) works on the caster side, in the depth program, and the terminator change on the receiver side, so the two never interact.
- **The wiring gap: Texture quality and `graphics()` reach play through stage 2 Task 12,** now in progress on the graphics session's lane.
  - Nothing in the game calls the aware things' `graphics()` today. So in play the face distance follows the tier, the People detail value never arrives, and Low holds the people's set at 512.
  - Task 12 makes these changes:
    - `graphics(v)` reaches every aware thing when it is added and at each change;
    - `applyGraphicsNow` calls `sessionSurfaces().setQuality(v.textures)`;
    - `main.ts` sets the keys.
  - It carries the story session's tests:
    - `PeopleView`'s face distance follows Low → High → Low (8, 25, 8 m);
    - the trees' detail follows;
    - Low's attire drops, measured in bank bytes.
  - Its hot hunks in `scene.ts` and `main.ts` come to the story session before they merge.
- **The cap's take-back check after stage 2 Task 13:** re-shoot base-breakfast and people-cast on High on the new base. If either passes 245 calls, take the cap back as its comment says.
- **The `SEAT` re-check after stage 2 Task 13:** once Task 13 swaps `base.ts`, re-run the seat test against composeBase's logs. Both bases' fire logs moved 1 cm toward the sitters' feet in 6225df0.
- **Dusk faces and Fen's grey face: carried into stage 2 Task 15's dusk and sky pass, with no `ROLE_LOOK` change.**
  - **The dusk faces:** stage 1b's dusk is a peach fog with no low side light, and sheen shows only under grazing light. Raising the 0.18 sheen would lift the faces against the fog without giving back the reference's gold side light.
  - **Fen's face** reads cool grey at midday in her pen, where the sun is behind her and the sky alone lights it.
- **The `attireStandIns()` accessor:** done, committed 9044bf8 after the graphics session's OK. One test, in `tests/render/people.test.ts`, still reads the set's field directly with a `!` and could switch later.
- **The fold-only depth material:** done, committed c0a70f7 after the graphics session's OK, in batch 5.
- **The bench's one long frame** (run 1, High base-noon, 116.6 ms): ruled not a game stall, and not explained (above). The device checklist's High row rechecks it on a built page.
- **Medium's texture memory:** the user's call if the device rows show it tight. The lever is the people's set at 256 on Medium.
- **Task 11a's review Minors, carried (none blocks):** (1) no test of a talk opened while crouched; (2) `meetEyes` reads the last-rendered camera's height, not the game's eye; (3) a test comment names a pause a talk never reaches; (4) `LOOK_EASE` repeats `CONFIG.TALK.openGrace`, where one source would do; (5) the stand-ins table is frozen shallowly; (6) one test still reads `layerStandIns!` directly; (7) no test reopens a talk after a mid-ease close; (8) `people-talk` frames lower since 4600c39, as noted above.
- **The iris's size against the white:** face geometry, so the user's call. It matches the reference's old man; two of the reference's faces read a little larger-eyed.

**Story framings left as they are, by ruling:**
- `cacheSettle`, `storyEwan`, `arrival`, `council`, `finalStart`, `ending` and `rescueFound`;
- Fen at 1.4 after she stands, 9 cm under the stand line;
- `rescueHome`'s crowd, and its Ivo look, his back to the camera.

## For the how-to

Stage 1b's how-to (`2026-11-27-graphics-new-look-howto.md`) is not on this branch yet. These three lines are for it:
- A new body part needs a `PART_ROLE`, or the body material has no look for it.
- People's looks change in `ROLE_LOOK`, never by a second material: one program serves everyone.
- A new person needs no face work: the face is fitted from their body's Face part.

## The device check

The checklist, `2026-11-27-graphics-device-checklist.md` next to this file, now has the people's rows for the Windows laptop and the iPhone or iPad: on Low, the first start's flat colours turning to cloth, faces at about 8 m, the cookhouse crowd against Low's line of 30, a face clear of the talk panel, the textures coming back from storage after a reload, and Medium's memory over breakfast and supper. Step 22 and the table's last row check a first start on High in the base by day for a single hitch, the bench's one long frame (above). Their results are still owed.
