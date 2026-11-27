# Graphics stage 1a: the kit's identity summary

This is for the story session (desktop-3a) to review before stage 1a merges. From stage 1a Task 2 on, the page no longer loads the people from the GLBs. It loads one baked file, `src/render/baked/kit.bin`, which `npm run bake:kit` writes. This page shows that the file holds the same people the GLBs gave, says what changed on purpose and what didn't, and says when the kit must be baked again.

The tables come from `node scripts/kit-identity.mjs`, run on `gfx/real-world` at Task 2. "same" means the two kits print the same (`scripts/kitPrint.ts`): every own field of every object, the class of each, every number to the bit (−0 included), and every array's bytes. The two kits are the committed kit, decoded, and the kit built from `public/characters/*.glb` the way the page built it before the bake. A difference would name the first field that differs. As a check, the script was run once with one position float nudged by 0.001 and one `talk` value's sign flipped. It named both fields.

## Bodies

| Body | vertices | indices | attributes (type × item size) | bones | parts | root.scale | against the GLBs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Casual_Male | 8,804 | 19,476 (u16) | position f32×3, normal f32×3, skinIndex u8×4, skinWeight f32×4, part u8×1, color f32×3 | 23 | 6 | 0.5262974191118852 | same |
| Casual_Female | 8,958 | 19,872 (u16) | position f32×3, normal f32×3, skinIndex u8×4, skinWeight f32×4, part u8×1, color f32×3 | 23 | 6 | 0.5461342441285031 | same |
| Casual2_Male | 5,390 | 9,648 (u16) | position f32×3, normal f32×3, skinIndex u8×4, skinWeight f32×4, part u8×1, color f32×3 | 23 | 6 | 0.5460972687309351 | same |
| Casual2_Female | 9,090 | 20,256 (u16) | position f32×3, normal f32×3, skinIndex u8×4, skinWeight f32×4, part u8×1, color f32×3 | 23 | 6 | 0.5461342441285031 | same |
| Casual3_Male | 7,098 | 14,760 (u16) | position f32×3, normal f32×3, skinIndex u8×4, skinWeight f32×4, part u8×1, color f32×3 | 23 | 6 | 0.5460972687309351 | same |
| Casual3_Female | 10,758 | 25,332 (u16) | position f32×3, normal f32×3, skinIndex u8×4, skinWeight f32×4, part u8×1, color f32×3 | 23 | 6 | 0.5461342847635623 | same |
| Worker_Male | 4,620 | 7,572 (u16) | position f32×3, normal f32×3, skinIndex u8×4, skinWeight f32×4, part u8×1, color f32×3 | 23 | 6 | 0.5246533241316359 | same |
| Worker_Female | 8,374 | 17,568 (u16) | position f32×3, normal f32×3, skinIndex u8×4, skinWeight f32×4, part u8×1, color f32×3 | 23 | 7 | 0.5103883893501389 | same |
| Doctor_Male | 8,814 | 19,494 (u16) | position f32×3, normal f32×3, skinIndex u8×4, skinWeight f32×4, part u8×1, color f32×3 | 23 | 6 | 0.5262974188170668 | same |
| Doctor_Female | 10,924 | 25,590 (u16) | position f32×3, normal f32×3, skinIndex u8×4, skinWeight f32×4, part u8×1, color f32×3 | 23 | 6 | 0.5461342438110417 | same |
| Chef_Male | 8,014 | 16,356 (u16) | position f32×3, normal f32×3, skinIndex u8×4, skinWeight f32×4, part u8×1, color f32×3 | 23 | 6 | 0.5460972281013841 | same |
| Chef_Female | 11,240 | 26,304 (u16) | position f32×3, normal f32×3, skinIndex u8×4, skinWeight f32×4, part u8×1, color f32×3 | 23 | 6 | 0.5461342441285031 | same |
| Suit_Male | 8,854 | 19,554 (u16) | position f32×3, normal f32×3, skinIndex u8×4, skinWeight f32×4, part u8×1, color f32×3 | 23 | 7 | 0.5262974191118852 | same |
| Suit_Female | 9,200 | 20,430 (u16) | position f32×3, normal f32×3, skinIndex u8×4, skinWeight f32×4, part u8×1, color f32×3 | 23 | 7 | 0.5461342441285031 | same |
| OldClassy_Male | 7,519 | 15,720 (u16) | position f32×3, normal f32×3, skinIndex u8×4, skinWeight f32×4, part u8×1, color f32×3 | 23 | 7 | 0.5460972687309351 | same |
| OldClassy_Female | 9,210 | 20,448 (u16) | position f32×3, normal f32×3, skinIndex u8×4, skinWeight f32×4, part u8×1, color f32×3 | 23 | 7 | 0.5461342441285031 | same |

## Motions

| Motion | clip | tracks | keys | duration (s) | against the GLBs |
| --- | --- | --- | --- | --- | --- |
| idle | Idle | 69 | 6,969 | 4.166666507720947 | same |
| walk | Walk | 69 | 2,139 | 1.25 | same |
| jog | Run | 69 | 1,518 | 0.875 | same |
| crouchWalk | crouchWalk | 69 | 2,139 | 1.25 | same |
| talk | talk | 69 | 6,279 | 3 | same |
| chop | chop | 69 | 3,381 | 1.6 | same |
| dig | dig | 69 | 3,381 | 1.6 | same |
| carry | Walk_Carry | 69 | 2,139 | 1.25 | same |
| sit | SitDown | 69 | 1,656 | 0.9583333134651184 | same |
| lie | Death | 69 | 3,864 | 2.2916667461395264 | same |
| hurt | RecieveHit | 69 | 1,104 | 0.625 | same |
| pickUp | PickUp | 69 | 2,139 | 1.25 | same |

The whole kit, bodies and motions together, is also the same. That check covers what the rows can't: an array two clips share is still shared.

## Download

| | raw bytes | gzip bytes |
| --- | --- | --- |
| the 17 GLBs (gzipped one by one) | 7,650,280 | 2,519,307 |
| src/render/baked/kit.bin | 7,462,068 | 2,453,432 |
| margin | 188,212 (2.5 %) | 65,875 (2.6 %) |

The margins are thin.
- Each extra code clip adds about 109 KB raw (talk's size).
- One or two more motions, or a 17th body, could trip the raw check in `tests/render/kitBake.test.ts`.
- Both checks hold, raw and gzip. Some hosts don't gzip `application/octet-stream`, so there the player downloads the raw bytes.

## What differs on purpose

None of these changes what is drawn. The prints are the same, and the tables above show it.

- **uuids and ids.** three.js numbers every object from global counters, so they differ on every load, as they did with the GLBs. The print leaves them out (`PRINT_SKIPS`).
- **Each pack clip's arrays own their buffers.** In the GLB kit, a pack clip's `times` and `values` were views into the GLB's one buffer. Now each is its own copy (`ArrayBuffer.slice`) holding the same bytes, so the 7 MB file can be freed once it is decoded. An array two tracks shared is still one array, shared.
- **The 9 pack clips no motion uses aren't shipped:** Run_Carry, Roll, Jump, StandUp, Victory, Defeat, Punch, SwordSlash and Shoot_OneHanded. `CharacterKit.clips` is keyed by `Motion`, so nothing could reach them.
- **Safari gets Node's code clips.** crouchWalk, talk, chop and dig used to be built in each browser. They are now built once, by Node, at bake time. JavaScriptCore's `Math.sin` and `Math.cos` may differ from V8's by an ulp. So iOS's code clips may have differed from Chrome's by a float32 ulp before, and now every browser gets the same bits.
- **The Euler rule.** The decoder sets a node's quaternion only when the node's quaternion or rotation isn't a fresh one's (−0 included).
  - Setting a quaternion also sets the rotation, and (0, 0, 0, 1) gives rotation (−0, 0, −0). A mesh whose matrix was decomposed has that; a fresh Group has (0, 0, 0). The rule gives back each node's own rotation, to the bit.
  - The encoder replays the rule on every node and refuses to write a kit it doesn't hold for. One case it refuses: a node whose rotation was last set by Euler angles. The GLB kit never does that.

## APIs removed

| Before | Called from | Now |
|---|---|---|
| `loadCharacters(baseUrl, bodies)` | `main.ts`, `dev/lineup.ts` | `loadKit(KIT_URL, BODY_IDS, …)` (`src/render/kitLoad.ts`, `src/render/baked/kitUrl.ts`) |
| `buildKit`, `prepareBodyYielding`, `motionClipsYielding`, `paced`, `SLICE_MS` | `loadCharacters` only | deleted |
| `codeClipYielding`, `Turn` (`clips.ts`) | `motionClipsYielding` only | deleted |
| `prepareBodySteps`, `mergeParts`, the `codeClip` generators | `prepareBody`, `motionClips` (run to the end) | kept as they were, run by the bake and the tests only |
| `yieldToBrowser`, `YieldNow` | `loadCharacters` | moved, unchanged, to `src/render/kitLoad.ts` |
| `WARM_STEPS`, `warmWhenIdle` | `main.ts` | untouched: they warm places, the walk graph and landmarks, never the people |

`prepareBody`, `motionClips`, `CLIP_NAMES`, `HOLD_LAST`, `PART_ROLE`, `FIGURE_BOUNDS`, `SEAT` and `figureYaw` stay in `characters.ts`, as they were. `GLTFLoader` is gone from the page: the three.js chunk went from 674.72 kB to 606.28 kB (gzip from 170.23 to 152.53).

## What is unchanged

- `CharacterKit`, `BodyTemplate`, `makePerson` and `disposePerson`, signature and behaviour. A person is made from a decoded template exactly as from a GLB-built one, because the templates print the same.
- `Game`'s `characters` option is still a `Promise<CharacterKit>`, made once at page start and handed to every run. `src/game/people.ts` and every other story file are untouched.
- Ruling C8: the people never hold up the click that starts a run, and a run shows them once they are in.
- The GLBs stay in `public/characters/`. They are deployed but never fetched (moving them touches `people/bodies.ts` comments, which is left for later).

## The failure path

Whatever answers in place of the kit becomes a `KitError` that names the URL and the reason. That covers a 404, no network, a download cut off mid-way, the SPA fallback page with status 200, a Git LFS pointer, a file cut short, a kit of other bodies or motions, or a broken index. Each is a row in `tests/render/kitLoad.test.ts`. Then:

- The console shows `[shiftwall] the people could not be loaded; runs go on without them`, then the error, for example:
  `KitError: kit /assets/kit-C5s1-qUR.bin: could not be downloaded (Failed to fetch) (npm run bake:kit makes it)`.
- The title says "The people could not be loaded. Reload the page to try again." (`PEOPLE_FAILED`). If the load test then runs, its "Testing your graphics…" replaces that line, and the line comes back when the test ends.
- Runs play without figures (C8).
- The page never falls back to the GLBs, and fetches nothing else.
- It is neither a crash-guard start nor a `startFailed`. It isn't a graphics crash, and a lower preset wouldn't bring the file back.

Left for later: if the kit fails during a run, the player gets a toast once, and the title doesn't say it again on the way back (`people.ts` swallows the rejection by design, C8, and is the story session's).

This was checked in headless Chrome on throwaway profiles, in slot 3. On the dev server, the kit's request was failed through CDP. On a preview build, `Network.setBlockedURLs` blocked `*/assets/kit-*.bin`. Both times, the console showed the KitError with the URL, the title went "Testing your graphics…" → `PEOPLE_FAILED`, and a New Game in slot 3 started with no figures in the scene and no exceptions.

## The kit line (Step 8)

`scripts/bench.sh low` (port 5199, a fresh profile, slot 3) prints the page's kit line under the preset's rows. On the Apple M5, at load averages 7.85 3.97 3.96:

```
low     kit              29 steps, longest 1.3 ms, 9 ms in all
```

Step 0 reads the header and parses the 204 KB JSON index. It was timed on its own as well, by decoding the dev server's kit step by step in a page that runs no game code (load averages 3.57 3.72 3.86):
- cold, step 0 took 1.5 ms. It was the longest step, the next was 1.4 ms, and all 29 took 9.7 ms;
- warm, twice, step 0 took 0.6 and 0.7 ms, with 6 and 8 ms in all.

Every step is far inside the 8 ms bound, and step 0 doesn't need splitting. The device check (the device checklist) adds two lines for a real older laptop:
- "Network shows `kit-<hash>.bin` and no `.glb`." This is on the preview build, which the checklist serves.
- "Once, on `npm run dev:lan`, copy the console's `kit:` line (F12 → Console)." The line prints only on the dev server.

## When to re-bake

Run `npm run bake` (or just `npm run bake:kit`) after a change to any of these:

- `BODY_IDS` (`src/people/bodies.ts`);
- `CLIP_NAMES` (`src/render/characters.ts`);
- a GLB in `public/characters/`;
- `characters.ts`'s merge: `prepareBody`, `prepareBodySteps`, `partGeometry`, `mergeParts`, `figureMaterial`, `motionClips`;
- `src/render/clips.ts`, the code clips;
- `CONFIG.PEOPLE.height` in `src/config.ts`. It is `prepareBody`'s default height, so it sets every body's `root.scale`.

Until it is run, `npm test` is red: `src/render/baked/kit.bin is stale: run npm run bake:kit`. A deployed page whose kit doesn't hold its `BODY_IDS` and `CLIP_NAMES`, in order, fails as above rather than showing the wrong figures. Each re-bake adds about 7 MB to the git history, as a GLB change would.

The kit was baked with Node v24 (`node --version` said v24.22.1). The code clips use Node's `Math.sin` and `Math.cos`, so on a different Node major, a "stale" failure from `tests/render/kitBake.test.ts` may be the Node version, not the GLBs: re-bake with `npm run bake:kit` and compare.
