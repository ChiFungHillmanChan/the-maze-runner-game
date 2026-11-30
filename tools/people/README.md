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
