"""Load the cached MakeHuman asset packs into MPFB's user data library.

Run once, from the repo root, after MPFB is installed:

  /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/people/load_packs.py

This is the scripted twin of MPFB's "Load pack from zip file" button. It reads the
zips from .cache/makehuman/ (never downloads) and then asks MPFB to rescan.
"""
import os
import sys
import zipfile

import addon_utils  # noqa: F401  (ensures the extension machinery is loaded)

ROOT = os.getcwd()
CACHE = os.path.join(ROOT, ".cache", "makehuman")
ZIPS = ["makehuman_system_assets_cc0.zip", "faceunits01.zip"]

import bl_ext.blender_org.mpfb as mpfb  # noqa: E402
from bl_ext.blender_org.mpfb.services import AssetService, LocationService  # noqa: E402

data_dir = LocationService.get_user_data()
for name in ZIPS:
    path = os.path.join(CACHE, name)
    if not os.path.isfile(path):
        sys.exit("missing " + path + " - download it once, see tools/people/README.md")
    problem = AssetService.check_asset_pack_zip(path)
    if problem is not None:
        sys.exit(name + ": " + problem)
    with zipfile.ZipFile(path) as z:
        z.extractall(data_dir)
    print("extracted", name)

AssetService.update_all_asset_lists()
AssetService.rescan_pack_metadata()
packs = AssetService.get_pack_names()
print("MPFB_PACKS", packs)
if "makehuman_system_assets" not in packs or "faceunits01" not in packs:
    sys.exit("pack missing after load")
