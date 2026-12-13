# UNSUPERVISED desktop

The desktop game opens the production web build from a local archive. It works without a web server or a Steam account. Use F11 to toggle full screen. The game page handles the controls and settings.

## Build and run locally

Use Node 24 and npm. Run these from the repository root. The first install and package for each target require network access to obtain the pinned dependencies and Electron runtime. Rebuild the production game whenever its source or assets change.

```sh
npm ci
npm run build
npm --prefix desktop ci
npm --prefix desktop test
npm --prefix desktop run package
```

The last line prints a new package directory under `desktop/dist/`. Keep the entire directory together. On a Mac, launch `UNSUPERVISED.app`. Windows uses `UNSUPERVISED.exe`, Linux uses `UNSUPERVISED`. For a quick local run directly from the production `dist/`, use `npm --prefix desktop start`. The latter uses your regular standalone profile.

The packager defaults to the host platform. Target Windows x64, Linux x64 or either Mac architecture explicitly when needed. Build Mac targets on a Mac. The optional `--dist` argument accepts an absolute path to an isolated Vite production output directory.

```sh
npm --prefix desktop run package -- --platform win32 --arch x64
npm --prefix desktop run package -- --platform linux --arch x64
npm --prefix desktop run package -- --platform darwin --arch arm64
npm --prefix desktop run package -- --platform darwin --arch x64
```

These are local test builds. Mac packages get an ad hoc signature and a strict verification pass. Distribution signing, notarization, store uploads and releases are separate owner actions.

## Check a package

Pass the printed package directory containing the application to the smoke test on the corresponding OS. Replace `PACKAGE_DIRECTORY` with its absolute path.

```sh
npm --prefix desktop run smoke -- "PACKAGE_DIRECTORY"
npm --prefix desktop run smoke -- "PACKAGE_DIRECTORY" --gamepad
```

The smoke test loads the packaged entry and assets in the pinned Electron runtime, using fresh temporary profile and session directories. It refuses Steam builds. It checks that the content notice opens, starts a game in slot 3, reaches the day 1 HUD, verifies the file save and the local notice flag, reloads, and checks the Continue entry and seed. It also checks for renderer errors and accidental inclusion of developer tools, source models or dependencies. A native launch on each target is still needed to validate OS integration, graphics, controller handling and distribution signatures.

Keep the test window focused for `--gamepad`. This option supplies a virtual standard controller through the browser's Gamepad API for that page only. The game polls the D-pad and A button to navigate the notice, title, slot, graphics and player choices. The test uses Start to pause and resume on day 1 and checks that the mouse remains uncaptured. Use a physical device separately to verify pairing, mapping and stick feel.

## Save behavior

The sandboxed page receives the same three storage operations as the browser game. The main process restricts file access to twelve known keys. Each key is written to a fresh temporary file, flushed and renamed in the same directory. The game continues to validate save versions and contents. Its normal Import and Export controls are the way to move an existing browser run to desktop or between separate profiles.

The save directory is `saves/<profile>/` inside [Electron's userData directory](https://www.electronjs.org/docs/latest/api/app#appgetpathname). The app name is `UNSUPERVISED`. Standalone play uses `local`. A Steam build with a validated client uses the active account's 64-bit Steam ID. If the client cannot initialize it uses the standalone profile, so Steam slots can appear absent until the next successful Steam launch. No automatic cross-account copying occurs.

Files include three runs, three sets of map marks, the endings book, learned names, room, test record, last-played time and route discoveries. Graphics choices, all other settings, crash markers, content notice and browser caches stay on this device.

## Optional Steam integration

The standalone packager omits the Steam native module. For a private integration build only, the owner can supply the game's assigned numeric AppID in place of `APP_ID`. No API key or sign-in details belong in the repository.

```sh
npm --prefix desktop run package -- --platform win32 --arch x64 --steam-app-id APP_ID
```

The AppID and the target's [steamworks.js](https://github.com/ceifa/steamworks.js) native files are included only in that build. Native calls run in the main process. Configure these API names in the matching Steamworks app if adopting the proposed achievements. The game checks the endings book on launch and after book writes, including imported progress. An offline or unavailable achievement service cannot interrupt a save.

| Steam API name | Ending in the book |
| --- | --- |
| `END_NO_WALLS` | No Walls |
| `END_EVERYONE` | Everyone |
| `END_A_WEEK_LATE` | A Week Late |

### Steam Auto-Cloud

Follow [Valve's Auto-Cloud setup and root overrides](https://partner.steamgames.com/doc/features/cloud). Use a cross-platform rule with root `WinAppDataRoaming`, subdirectory `UNSUPERVISED/saves/{64BitSteamID}`, pattern `shiftwall.*.json`, and recursion off. For macOS override the root to `MacAppSupport` and keep the same subdirectory. For Linux override it to `LinuxHome` and prepend `.config/` for the default configuration directory. A custom `XDG_CONFIG_HOME` can fall outside that rule. Keep temporary files, the standalone profile and Chromium storage out of the sync rule.

Enable developer-only testing first. Verify a save and its marks on a second machine, per-account isolation, a disconnected run and reconnection, conflict resolution, and achievement persistence after relaunch. Real client checks require the owner-assigned AppID and configured Steamworks app. This package does not configure the partner dashboard, publish depots, or enable the Steam overlay.
