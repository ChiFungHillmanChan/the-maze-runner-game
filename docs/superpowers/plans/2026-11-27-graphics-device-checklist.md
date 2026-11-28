# Shiftwall graphics check: the real devices

This takes about 35 minutes on the laptop and 40–45 on the iPhone or iPad. Please do the older Windows laptop first, then the iPhone or iPad. Your numbers go into the plan for stage 1, so write down what you actually see, even when it looks bad. There are no wrong answers.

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

**The people, on Low, Medium and High (about 14 minutes)**

The people now have faces, woven clothes and smaller heads. Start these steps in a **new** incognito window, so the people's textures are made from nothing, as on a player's first visit.

14. In a new incognito window, open the address with `?debug=1` again, and wait for the graphics test as in step 2. Open **Settings → Graphics**, choose **Low**, make sure **Show frame rate** is **On**, and go back to the title.
15. Click **New Game** on an empty slot, then **Play**. Through the opening scenes and the first seconds of play, watch the people's clothes and skin. They start as plain, flat colours and turn to woven cloth and skin with a fine grain once their textures are made; the game saves those textures in the browser's storage at the same time. It may happen during the opening. Write down when you saw it (during the opening, or about how many seconds into play), and whether the picture froze or jumped then.
16. At the start of the day everyone walks to the cookhouse for breakfast. It is the building with the serving table, where they stand together to eat. Follow them, and stop about 15 m (about four car lengths) from the nearest person.
    - Breakfast lasts about a minute and a half of play. If the crowd has gone before you finish step 19, they gather there again for supper near the end of the day, just before the sky turns orange. **Alt+2** runs the clock 10 times faster, so the wait for supper takes under a minute; press **Alt+1** as soon as they gather, because at that speed supper lasts only about 9 seconds.
17. Walk slowly toward one person. At about 8 m (about two car lengths) their face appears: eyes, brows, nose and mouth fade in over the last step. Write down whether it appeared at about that distance, and whether the picture hitched or the counter dropped as the first face appeared.
18. Stand among the people at the cookhouse, facing the crowd, for a minute. Write down the usual and the lowest counter readings. Low's line is 30, so note any reading under 30.
19. Walk right up to someone and press **E** to talk. With the talk panel up, write down whether their face is clear: both eyes showing, not hidden behind the panel, with no flicker and no black patches.
20. Press **F5** to reload the page in the same window, wait for the title, and start a **New Game** on another empty slot. This time the people's textures come back from the browser's storage. Write down whether the first seconds of play freeze or stutter, especially as the people come into view.
21. **Medium's memory.** Open Chrome's Task Manager (**Shift+Esc**). Right-click its column titles and turn on **GPU memory**. In the game, open **Settings → Graphics**, choose **Medium**, and go back. Start a **New Game** on another empty slot and go straight to the cookhouse.
    - Stay among the people there until breakfast ends. It ends about 100 seconds after the day starts, when they leave for work.
    - Then press **Alt+2** to run the clock 10 times faster; the wait for supper takes about 40 seconds. Press **Alt+1** as soon as they gather at the cookhouse again for supper, just before the sky turns orange: at that speed supper lasts only about 9 seconds.
    - Stay through supper (about a minute and a half), until they leave.
    - At the end, write down the game tab's **Memory footprint** and the **GPU Process** row's **GPU memory**. Also note any "Graphics restarting…" message, or a tab that crashed ("Aw, Snap!").
22. **High, first start.** Close every incognito window, because incognito windows share their storage. Then open a new one with the address and `?debug=1`, and wait for the graphics test as in step 2. Open **Settings → Graphics**, choose **High**, and go back. Click **New Game** on an empty slot, then **Play**. In the first minute of play by day, stand still and turn slowly all the way round once with the mouse, looking across the base. Write down any hitch or freeze, even a single short one, and where you were looking.
23. **Low, Continue.** Press **F5** to reload the page in the same window, and wait for the title. Open **Settings → Graphics**, choose **Low**, and go back. Click **Continue** on the slot you played in step 22. The game puts you in the base, with no opening this time.
    - Watch the people in view as the base appears. They may be missing for a moment, then all appear at once.
    - Write down whether they did, and about how long after the base showed: well under half a second, about a second, or longer.
    - If nobody was in view, write that down instead.
    - If they appeared more than about half a second late, that is a finding for the story's owner: note it in the table.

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

**The people, on Low, Medium and High (about 20 minutes, most of it waiting for supper)**

The people now have faces, woven clothes and smaller heads. Start these steps in a **new** private tab, so the people's textures are made from nothing, as on a player's first visit.

14. Open a new private tab with the address, and wait for the graphics test as in step 3. Tap **Settings → Graphics**, choose **Low**, make sure **Show frame rate** is **On**, and go back to the title.
15. Tap **New Game** on an empty slot, then **Play**. Through the opening scenes and the first seconds of play, watch the people's clothes and skin. They start as plain, flat colours and turn to woven cloth and skin with a fine grain once their textures are made; the game saves those textures in Safari's storage at the same time. It may happen during the opening. Write down when you saw it (during the opening, or about how many seconds into play), and whether the picture froze or jumped then.
16. At the start of the day everyone walks to the cookhouse for breakfast. It is the building with the serving table, where they stand together to eat. Follow them, and stop about 15 m (about four car lengths) from the nearest person.
    - Breakfast lasts about a minute and a half of play. If the crowd has gone before you finish step 19, they gather there again for supper near the end of the day, just before the sky turns orange (about 8 minutes later).
17. Walk slowly toward one person. At about 8 m (about two car lengths) their face appears: eyes, brows, nose and mouth fade in over the last step. Write down whether it appeared at about that distance, and whether the picture hitched or the counter dropped as the first face appeared.
18. Stand among the people at the cookhouse, facing the crowd, for a minute. Write down the usual and the lowest counter readings. Low's line is 30, so note any reading under 30.
19. Walk right up to someone and tap **Talk**. With the talk panel up, write down whether their face is clear: both eyes showing, not hidden behind the panel, with no flicker and no black patches.
20. Reload the page in the same tab (the reload arrow in the address bar), wait for the title, and start a **New Game** on another empty slot. This time the people's textures come back from Safari's storage. Write down whether the first seconds of play freeze or stutter, especially as the people come into view.
21. **Medium's memory.** Tap **Settings → Graphics**, choose **Medium**, and go back. Start a **New Game** on another empty slot and go straight to the cookhouse.
    - Stay among the people there until breakfast ends. It ends about 100 seconds after the day starts, when they leave for work.
    - Keep playing in the base. Supper is about 7 minutes later: they gather at the cookhouse again just before the sky turns orange.
    - Stay through supper (about a minute and a half), until they leave.
    - Safari shows no memory figure, so write down whether the page reloaded by itself, whether Safari said "A problem repeatedly occurred", and how warm the device got.
22. **High, first start.** Close every private tab, so nothing from the earlier steps is kept and this is a true first start. Then open a new private tab with the address. Wait for the graphics test as in step 3. Tap **Settings → Graphics**, choose **High**, and go back. Tap **New Game** on an empty slot, then **Play**. In the first minute of play by day, stand still and turn slowly all the way round once with the look control, looking across the base. Write down any hitch or freeze, even a single short one, and where you were looking.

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
| People, Low, first start: when the flat colours turned to cloth (during the opening, or seconds into play); any freeze then | | |
| People, Low: did faces appear at about 8 m? Any hitch as the first face appeared | | |
| People, Low, cookhouse at breakfast: usual and lowest frame counter (Low's line is 30) | | |
| People, Low, talking close up: face clear of the panel, eyes showing, no flicker or black patches? | | |
| People, after a reload (textures from storage): any freeze in the first seconds | | |
| People, Medium, breakfast to its end (about 100 s), then supper (laptop: the tab's Memory footprint and the GPU Process's GPU memory; iPhone or iPad: a reload, or "A problem repeatedly occurred"?) | | |
| High, first start (step 22): any hitch or freeze, even a single short one, while turning all the way round in the base by day? | | |
| People, Low, Continue (laptop, step 23): did the people appear a moment after the base did? About how long (well under half a second, about a second, longer), or nobody in view? | | — |
| Anything else | | |

When you're done, press Ctrl-C in the Terminal to stop the server.
