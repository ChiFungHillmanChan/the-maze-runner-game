# People tooling: MakeHuman bodies through MPFB

Every person's body is made with MakeHuman, through the MPFB add-on in Blender. This folder holds the tooling and the
asset lock. Design: `docs/superpowers/specs/2026-11-30-people-makehuman-design.md`.

## Pinned versions

| Thing | Version |
| --- | --- |
| Blender | 5.2.2 LTS, at `/Applications/Blender.app/Contents/MacOS/Blender` |
| MPFB | 2.0.18 (extensions.blender.org id `mpfb`, build info 20261010) |
| `makehuman_system_assets` | CC0, 267 MB, `makehuman_system_assets_cc0.zip` |
| `faceunits01` | CC0, 0.2 MB, `faceunits01.zip` |

The zips' sha256 are in `assets.lock.json`.

## The rule: download once, never in CI

The MakeHuman site bans clients by IP range for repeated downloads. So:

- Download each pack **once**, by hand, into `.cache/makehuman/` (gitignored). Never retry in a loop. If a download fails, stop.
- Nothing here runs in CI, and CI never downloads. The baked game assets are what is committed; the packs are not.
- Only CC0 goes into the repo (it is public). `lock.ts` refuses anything else and `tests/people/assetsLock.test.ts` checks it.

## Set up, once

Run these from the repo root (the worktree), in this order.

```sh
BLENDER=/Applications/Blender.app/Contents/MacOS/Blender

# 1. Install MPFB as an extension, enabled, so it is there in --background runs (do not use --factory-startup).
$BLENDER --command extension install -s -e mpfb

# 2. Download the two packs, once each, from MakeHuman's first mirror.
mkdir -p .cache/makehuman
curl -fL --retry 0 -o .cache/makehuman/faceunits01.zip \
  https://files.makehumancommunity.org/functional/faceunits01.zip
curl -fL --retry 0 -o .cache/makehuman/makehuman_system_assets_cc0.zip \
  https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip

# 3. Check the zips are the locked ones.
shasum -a 256 .cache/makehuman/*.zip      # must match tools/people/assets.lock.json

# 4. Load them into MPFB's library (the scripted form of "Load pack from zip file").
$BLENDER --background --python tools/people/load_packs.py
```

Pack pages (licence and mirrors):
<https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html> and
<https://static.makehumancommunity.org/assets/assetpacks/faceunits01.html>.

## Check it works

```sh
# MPFB is importable in a background run: prints ['bl_ext.blender_org.mpfb']
$BLENDER --background --python-expr "import sys; print([m for m in sys.modules if 'mpfb' in m][:1])"

# MPFB sees both packs: prints ['faceunits01', 'makehuman_system_assets'] True
$BLENDER --background --python-expr "from bl_ext.blender_org.mpfb.services import AssetService; print(AssetService.get_pack_names(), AssetService.system_assets_pack_is_installed())"
```

Where MPFB keeps the loaded packs: Blender's user extensions folder, `.user/blender_org/mpfb/data` (outside the repo).

## The asset lock

`assets.lock.json` lists everything the bodies are built from: `id`, `pack`, `file`, `sha256`, `licence` (always `CC0`) and
`source` (`makehuman` for their files, `ours` for ours). The first two entries are the two pack zips. Each asset file a
person uses (a skin, a hair, a target) gets its own entry when it is picked. `readLock()` in `lock.ts` reads the lock and
throws on any entry that is not CC0, that is listed twice, or is a MakeHuman file without its sha256.

Licence evidence: the MakeHuman licence page says all core assets are CC0
(<https://static.makehumancommunity.org/about/license.html>); the `makehuman_system_assets` pack page lists CC0 for every
asset; `faceunits01`'s page names no licence of its own, but every one of its 52 entries in its `packs/faceunits01.json`
says `"license": "CC0"`.

## Making a person: `make_people.py`

```sh
$BLENDER --background --python tools/people/make_people.py -- --only bram --out public/humans
```

It reads each recipe in `people.json`, builds the person with MPFB and writes `<id>.glb` to `--out` (default
`public/humans/`, dev-only: `public/.assetsignore` keeps it out of the deploy). The same recipe and packs give the same
bytes. Other options: `--update-lock` (adds lock entries for files not yet locked; it never changes an entry),
`--renders DIR` (Workbench previews: LOD0 front, three-quarter and face, LOD1 front) and `--blend PATH` (the finished
scene, to look at in Blender).

What it does, in order:

1. Builds the human from the recipe's macros and targets, with the `game_engine` rig, the skin whose tone agrees with
   the palette, the clothes, the eyes, brows and lashes, and the `male1591` proxy (LOD1's body).
2. Makes the export copy: targets baked, and the face units `eyeBlinkLeft`, `eyeBlinkRight` and `jawOpen` loaded and
   carried onto every asset. Each mesh keeps only `blink` (left + right) and `jaw` (`jawOpen` scaled to open 20°).
3. Turns the haircut into an opaque shell over the scalp it covers (no alpha cards), and makes any garment the recipe
   lists under `made` (Bram's work vest, from the shirt's body).
4. Poses the limbs to the pack's rest directions (`public/characters/Casual_Male.glb`), applies the pose as rest, puts
   the feet on the ground, then builds the pack's 23 bones (dotted names, under `CharacterArmature`, the feet under the
   lower legs) with the pack's rest orientations, and merges the rig's weights into them.
5. LOD0: the hands, ears, suit, shoes and eyes lighter, the face untouched. LOD1: the proxy body and every other part
   decimated, the lids kept so the blink still closes them.
6. Joins each LOD into one mesh with a part per role (`skin hair shirt trousers accent features eyes spare`), plain
   materials, one UV set, no images, and exports the GLB (metres, feet on y = 0, facing +z).

`tests/people/humanFile.test.ts` checks the result.

### The recipe

`people.json` is a list of people. Each has `id`, `sex`, `macros` (`gender age muscle weight height proportions african
asian caucasian`, all 0..1, the races summing to 1), `targets` (`{path, weight}`, MPFB target paths), `skin`, `clothes`
(asset ids, or ids under `made` for garments the script makes), `hair` (an asset id, or `{"shell": {...}}` for an opaque
shell made from that haircut), `eyes`, `iris` (degrees), `eyebrows`, `eyelashes`, `look` (`stubble ageLines dirt`, 0..1,
for the game's skin shader), `palette` (the preview colours by role) and `lod` (decimation ratios per part).

### Lock ids

| Id | What |
| --- | --- |
| `<asset>` | a `.mhclo` (clothes, hair, eyes, brows, lashes), `.proxy` or `.mhmat` (skin) file |
| `<asset>.obj` | that asset's mesh |
| `target:<path>` | a target: pack `mpfb` for MPFB's own (macros and details), `faceunits01` for the face units |
| `mpfb:base.obj`, `mpfb:rig.game_engine.json`, `mpfb:weights.game_engine.json` | MPFB's base mesh, rig and weights |
| `work_vest` | ours: made in `make_people.py`, so `source: "ours"` and no sha256 |

`file` is relative to MPFB's data folder (pack `mpfb`) or its user data folder (the loaded packs). The script refuses
any file whose sha256, pack or path differs from its entry.

Licence evidence for the files MPFB bundles (pack `mpfb`): `3dobjs/base.obj` says it "was explicitly released as CC0 in
september 2020" and `weights.game_engine.json` says `"license": "CC0"`. The targets and `rig.game_engine.json` carry no
licence line of their own; they are MakeHuman core assets, which the licence page cited above says are CC0. MPFB's code
is GPL-3.0, but none of it goes into the GLB. Every pack asset used (`.mhclo`, `.proxy`, `.mhmat`) carries the same
"released as CC0" header.

## The motions: the Universal Animation Library

The people's motions (`src/render/human/motions.ts`) take some clips from Quaternius' Universal Animation Library 1 and 2:
the free **Standard** downloads, CC0 1.0 (each zip's `License.txt`). Their pages:
<https://quaternius.itch.io/universal-animation-library> and <https://quaternius.itch.io/universal-animation-library-2>.
Only the free parts are used ("no payment for now"); a motion only a paid part has is left out.

As with MakeHuman's packs, download each zip **once**, by hand, never in CI or a test, and keep it under `.cache/`:

```sh
# Each zip from its page's free Standard download, saved as .cache/ual/UAL1_Standard.zip and UAL2_Standard.zip.
shasum -a 256 .cache/ual/*.zip      # must match tools/people/assets.lock.json
mkdir -p .cache/ual/x-UAL1 .cache/ual/x-UAL2
unzip -q .cache/ual/UAL1_Standard.zip -d .cache/ual/x-UAL1
unzip -q .cache/ual/UAL2_Standard.zip -d .cache/ual/x-UAL2

node scripts/pack-motions.mjs       # writes public/humans/motions/ual.glb
```

`pack-motions.mjs` reads each pack's GLB without root motion (`Unreal-Godot/UAL*_Standard.glb`, not the `_RM` one),
checks its sha256 against its lock entry (`UAL1_Standard:glb`, `UAL2_Standard:glb`), checks the two are on one skeleton,
and writes the chosen clips on that skeleton less its fingers and toes, at 30 keys a second at most. The zips are locked
as `UAL1_Standard` and `UAL2_Standard`, source `quaternius`. The tests read only the committed `ual.glb`.
