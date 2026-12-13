# Sustained performance on real devices

Use a fresh private tab on each phone, iPad or laptop. For the closest comparison, serve the same local production build on a trusted network with `npm run build` and `npx vite preview --host`. Add `?profile=1` to the printed Network address. Use normal play, the same seed and the same route for each comparison. The profiler leaves save handling and graphics choices alone.

## Run a session

1. Start on Auto. A phone goes straight to Low at a 30 fps limit. An iPad or laptop may measure several presets. The manual graphics test is available in Settings.
2. Play for at least 20 minutes. Include a crowded meal, a walk around the buildings, a sprint through the maze and the transition to night. Return to a previous view for a fair comparison. Record device, browser, power mode, whether plugged in and any warmth, dimming or stutters.
3. Pause and choose **Download profile** before quitting, reloading or ending the run. The button appears after the first complete five-second sample. The JSON contains the latest 360 samples for this run, about 30 minutes. Data stays in memory until download. Nothing is uploaded.
4. If performance slips, let the device cool. Repeat the route using Low. On a tablet or laptop also compare the 30 fps limit. Keep other conditions unchanged. Use a real device to judge heat and battery use.

## Read the measurements

- The overlay updates every five seconds of active play. It shows frames drawn per second, the change from the first sample, display callbacks per second, the 95th percentile of draw intervals, time spent in game callbacks and resolution scale. A 120 Hz display can deliver 120 callbacks while the game draws 30 frames.
- Held menus, hidden tabs and deliberately frozen frames are excluded. Scenes and conversations count while they animate. The phase, preset, scale, frame limit, lowered settings and drawing buffer dimensions describe the end of each sample.
- `slow50` counts intervals of at least 50 ms. `p95Ms` and `p99Ms` round to whole milliseconds and top out at 1,000. `worstMs` has no ceiling. At steady 30 fps the usual interval is about 33 ms, and at 60 fps about 17 ms.
- `busyPercent` estimates the share of elapsed time in game callbacks, including waits on the graphics driver. `drawMs` covers scene preparation and submission. `otherMs` covers the remaining callback work, including skipped updates. Both are averages per drawn frame. `calls` and `triangles` are also per drawn frame. These measurements cannot establish GPU time, battery drain or device temperature.
- Compare early and late minute-long stretches of the same scene. Look for a rising p95, more slow intervals or falling resolution at the same target rate. Note graphics changes and one-off loading stalls separately. A slower scene alone does not establish thermal throttling.
