# Shiftwall graphics check: the real devices

This takes 15–20 minutes per device. Please do the older Windows laptop first, then the iPhone or iPad. Your numbers go into the plan for stage 1, so write down what you actually see, even when it looks bad. There are no wrong answers.

## Before you start (on the Mac)

1. Plug the Mac in, and close other heavy apps.
2. Open Terminal, go to the repo root, and run:
   `cd .worktrees/gfx && npm run build && npx vite preview --host`
   This serves the same build players get. If it fails, `npm run dev:lan` in the same folder also works, but its numbers will be a little lower.
3. Look at the lines it prints. One starts with `Network:`, for example `http://<the Mac's address>:4173/`. That is the address to type on the other device. If there is no Network line, check the Mac is on Wi-Fi.
4. The device and the Mac must be on the same Wi-Fi network. If macOS asks whether to allow incoming connections, choose **Allow**. If the device can't open the page, a firewall on the Mac (System Settings → Network → Firewall) may be blocking it.
5. Leave the Terminal window open the whole time.

Use a private or incognito tab on each device, so old settings don't change what you see.

---

## 1. The older Windows laptop

Use Chrome, and plug the laptop in. If you also want to know how it does on battery, repeat the plays unplugged and mark them "battery" in the notes.

**Start it**
1. Open Chrome and type the address from step 3, with `?debug=1` added on the end, for example `http://<the Mac's address>:4173/?debug=1`. That adds a few keys that let you skip to night, used in step 12.
2. The title screen opens. While the game measures the laptop it says "Testing your graphics…". On an older laptop this can take a minute or two. Wait until it goes before you click anything; clicking early skips the test. If it's still there after 3 minutes, write that down.

**On the title**
3. Click **Settings**, then the **Graphics** tab.
4. Near the top, a line starts "This computer:". It shows the name of the graphics chip and the screen size. Write both down exactly.
5. The preset buttons show **Auto (…)**, for example Auto (Low), Auto (Medium), Auto (High) or Auto (Ultra). Write down which one. Also write down the line under the buttons, which starts "Auto: tested on this computer and picked …".
6. If a message says the game is drawing without the graphics card, write it down. That means Chrome isn't using the graphics card.
7. Find **Show frame rate** and turn it **On**. A small counter appears in the corner while you play.
8. Press **Back** to return to the title.

**Play, in the base by day (2 minutes)**
9. Click **New Game** on any empty slot, then **Play** on the card that appears.
10. Walk around the base and look at the trees and houses for 2 minutes. Use a stopwatch or the phone clock.
11. While you walk, watch the counter. Write down the number it usually shows, and the lowest number you see.

**Play, in the maze at night (2 minutes)**
12. Walk out of the base through one of its gates into the maze; the gates are open by day. Then skip to night:
    - Press **G** once. The game says "God mode on", so nothing can catch you during the test.
    - Press **Alt+3** to make the clock run 60 times faster. The dial in the top-left corner moves quickly through the evening.
    - When it gets dark, press **Alt+1** to put the clock back to normal speed.
    - Stay in the maze, away from the base.
13. Walk the corridors for 2 minutes, including a few turns. Again write down the usual and the lowest counter readings.

**Also note, for both plays**
- Anything that stutters or freezes, even for a second, and where it happened.
- Any message that says "Graphics: … turned down to keep the game smooth". These go away quickly, so afterwards also open Settings → Graphics. If anything was turned down, a line starting "Lowered this session…" lists it.
- Any "Graphics restarting…" or "Graphics restarted" message.
- How hot the laptop gets (cool, warm or hot), and whether the fan gets loud.
- Network shows `kit-<hash>.bin` and no `.glb`.
- Note `kit-<hash>.bin`'s transferred size in the Network panel: it shows whether the host compresses `.bin`.
- Once, on `npm run dev:lan`, copy the console's `kit:` line (F12 → Console).
- Mid-run, move the window to the other screen: the picture stays sharp, and Settings → Graphics names the new screen size.

---

## 2. The iPhone or iPad

Use Safari. For the first pass, turn **Low Power Mode off** (Settings → Battery). If you want, repeat once with it on and mark that in the notes. Hold the device sideways, and keep it plugged in or well charged.

**Start it**
1. Open Safari and type the address from step 3 (without `?debug=1`; its keys need a keyboard).
2. If a card asks you to turn the device sideways, do that.
3. The title screen opens. If "Testing your graphics…" shows, wait until it goes before you tap anything. If it's still there after 3 minutes, write that down.
   - On an iPad, write down whether a keyboard or trackpad is attached. With a trackpad, the game may treat it as a computer, not a tablet.

**On the title**
4. Tap **Settings**, then the **Graphics** tab.
5. Write down the "This computer:" line. On iPhone and iPad the chip name may be short and general.
6. Write down what **Auto (…)** says, and the line under the preset buttons.
7. Turn **Show frame rate** **On**.
8. Go back to the title.

**Play, in the base by day (2 minutes)**
9. Tap **New Game** on any empty slot, then **Play**. The game may go full screen.
10. Walk around the base for 2 minutes with the touch controls.
11. Watch the counter. Write down the usual number and the lowest.

**Play, in the maze at night (2 minutes)**
12. Without a keyboard there is no shortcut to night, so keep playing.
    - A day lasts about 10 minutes, then about 1 minute of dusk, when the sky turns orange. The dial in the top-left corner shows how far through the day you are.
    - Before dusk ends, walk out of the base through a gate into the maze. The gates close at the end of dusk.
    - Stay in the maze as night falls.
13. Walk the corridors for 2 minutes. Write down the usual and lowest counter readings again.
    - If something catches you, that's fine: note the readings you saw up to then.

**Also note, for both plays**
- Anything that stutters, freezes or looks wrong, and where.
- Any "turned down to keep the game smooth" message. Afterwards, also check Settings → Graphics for a "Lowered this session…" line.
- Whether the page reloaded by itself, or Safari said "a problem repeatedly occurred".
- How warm the device gets (cool, warm or hot).

---

## Fill in the table

Copy this table into a message and fill it in, one column per device.

| | Older Windows laptop | iPhone or iPad |
|---|---|---|
| Device name and age (iPad: keyboard or trackpad attached?) | | |
| Browser | Chrome | Safari |
| Plugged in / battery / Low Power Mode | | |
| "This computer:" line (chip and screen size) | | |
| What Auto picked (Low / Medium / High / Ultra) | | |
| "Drawing without the graphics card" message? (yes / no) | | |
| Base by day: usual frame counter | | |
| Base by day: lowest frame counter | | |
| Maze at night: usual frame counter | | |
| Maze at night: lowest frame counter | | |
| Stutters or freezes (where, how long) | | |
| "Turned down to keep smooth" messages, or the "Lowered this session…" line | | |
| "Graphics restarted" messages | | |
| How hot or loud (cool / warm / hot, fan) | | |
| Anything else | | |

When you're done, press Ctrl-C in the Terminal to stop the server.
