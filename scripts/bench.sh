#!/usr/bin/env bash
# The graphics benchmark (dev only). Usage: scripts/bench.sh [preset...]   (default: high medium low)
#
# Starts the dev server on port 5199 if it is not up, then for each preset opens src/dev/bench.ts's page
# (?bench=1&preset=<p>) in headless Chrome and prints one row per scene from the BENCH line the page logs, then the
# page's kit line (the people's decode steps: how many, the longest, all of them together) and its BENCH-STEP lines (each
# scene's start and end: whether a story scene or a talk held the run, and the clock's t, which moves while the run
# steps). Each scene's row has its draw calls per frame, the mean and the most, every pass counted.
# Chrome gets a fresh temporary profile each time (removed after), so the real profile and its save slots are never
# opened; the run plays in slot 3. Frames are uncapped (no vsync) and the browser is kept from throttling, so the
# intervals measure what a frame costs: the averages and p95 are read from these runs. VSYNC=1 keeps vsync and the
# frame-rate limit instead, as a player has them: an uncapped run queues frames ahead, so one slow frame reads as a
# second-long stall; the stall rule (no frame over 50 ms after the start settles) is judged from VSYNC=1 runs.
# Overrides: PORT, CHROME, SIZE (CSS px, default 1512,945), DPR (default 2), TIMEOUT (seconds per preset, default 240),
# VSYNC (1: vsync on).
set -u

PORT="${PORT:-5199}"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
SIZE="${SIZE:-1512,945}"
DPR="${DPR:-2}"
TIMEOUT="${TIMEOUT:-240}"
VSYNC="${VSYNC:-0}"
UNCAP=(--disable-gpu-vsync --disable-frame-rate-limit)
[ "$VSYNC" = 1 ] && UNCAP=()
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PRESETS=("$@")
[ ${#PRESETS[@]} -gt 0 ] || PRESETS=(high medium low)

for p in "${PRESETS[@]}"; do
  case "$p" in low | medium | high | ultra) ;; *) echo "bench: unknown preset '$p' (low, medium, high, ultra)" >&2; exit 2 ;; esac
done
[ -x "$CHROME" ] || { echo "bench: no Chrome at $CHROME (set CHROME)" >&2; exit 2; }
if [ "$PORT" = 5391 ]; then echo "bench: port 5391 belongs to another session" >&2; exit 2; fi

SERVER_PID=""
CHROME_PID=""
PROFILE=""
WORK="$(mktemp -d)"
cleanup() {
  [ -n "$CHROME_PID" ] && kill "$CHROME_PID" 2>/dev/null
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null
  [ -n "$PROFILE" ] && rm -rf "$PROFILE"
  [ -n "$WORK" ] && rm -rf "$WORK"
}
# Ctrl-C and a TERM exit (which runs cleanup once, through EXIT) rather than carry on with the next preset.
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if curl -fs -o /dev/null "http://localhost:$PORT/"; then
  echo "using the server already on $PORT"
else
  # vite itself, not npx: the pid kept is then the server's own, so cleanup stops it.
  (cd "$ROOT" && exec "$ROOT/node_modules/.bin/vite" --port "$PORT" --strictPort) >"$WORK/vite.log" 2>&1 &
  SERVER_PID=$!
  for _ in $(seq 1 60); do
    curl -fs -o /dev/null "http://localhost:$PORT/" && break
    sleep 0.5
  done
  curl -fs -o /dev/null "http://localhost:$PORT/" || { echo "bench: the dev server did not start:" >&2; cat "$WORK/vite.log" >&2; exit 1; }
fi

echo "load averages: $(uptime | sed 's/.*load averages*: //')"
if [ "$VSYNC" = 1 ]; then echo "frames: vsync on (VSYNC=1)"; else echo "frames: uncapped"; fi

for preset in "${PRESETS[@]}"; do
  PROFILE="$(mktemp -d)"
  LOG="$WORK/$preset.log"
  : >"$LOG"
  "$CHROME" \
    --headless=new --user-data-dir="$PROFILE" --no-first-run --no-default-browser-check \
    --use-angle=metal --enable-gpu --enable-logging=stderr --v=0 \
    --disable-renderer-backgrounding --disable-background-timer-throttling --disable-backgrounding-occluded-windows \
    ${UNCAP[@]+"${UNCAP[@]}"} \
    --window-size="$SIZE" --force-device-scale-factor="$DPR" \
    "http://localhost:$PORT/?bench=1&preset=$preset" >"$LOG" 2>&1 &
  CHROME_PID=$!

  LINE=""
  for _ in $(seq 1 "$TIMEOUT"); do
    LINE="$(grep -m1 'BENCH {' "$LOG" 2>/dev/null)" && [ -n "$LINE" ] && break
    kill -0 "$CHROME_PID" 2>/dev/null || break
    sleep 1
  done
  kill "$CHROME_PID" 2>/dev/null
  wait "$CHROME_PID" 2>/dev/null
  CHROME_PID=""
  [ -n "$PROFILE" ] && rm -rf "$PROFILE"
  PROFILE=""

  if [ -z "$LINE" ]; then
    echo "$preset: no BENCH line within ${TIMEOUT}s; last log lines:" >&2
    tail -n 8 "$LOG" >&2
    continue
  fi
  # Chrome logs the message as: ... CONSOLE(n)] "BENCH {\"preset\":...}", source: ... (n)
  printf '%s\n' "$LINE" | node -e '
    const line = require("fs").readFileSync(0, "utf8");
    const json = line.slice(line.indexOf("BENCH ") + 6).replace(/",\s*source:.*$/s, "").replace(/\\"/g, "\"");
    const r = JSON.parse(json);
    const s = r.start;
    const name = r.preset.padEnd(7);
    const ms = (v) => (v === null ? "never (60 s cap)" : v + " ms");
    console.log(`${name} start            settled ${ms(s.settledMs)} from before the build, ${ms(s.afterStartMs)} from start(); long tasks ${s.longTasks} (${s.longTaskMs} ms)`);
    console.log(`${name} scene            frames   avg_ms   p95_ms worst_ms     fps`);
    r.phases.forEach((p, i) => {
      const c = r.checks[i];
      const fps = p.avgMs > 0 ? (1000 / p.avgMs).toFixed(1) : "-";
      console.log(`${name} ${p.name.padEnd(16)} ${String(p.frames).padStart(6)} ${p.avgMs.toFixed(2).padStart(8)} ${p.p95Ms.toFixed(2).padStart(8)} ${p.worstMs.toFixed(2).padStart(8)} ${fps.padStart(7)}   drawn ${c.drawn}, ${c.megapixels} MP, ${c.husks} husks, calls ${c.calls ? `${c.calls.avg} avg ${c.calls.max} max` : "-"} | budget ${c.pixelBudget} MP, shadows ${c.shadows}, grass ${c.grass}, limit ${c.fpsLimit}, dynres ${c.dynamicRes}`);
    });
  '
  # ... CONSOLE(n)] "[shiftwall] kit: 29 steps, longest 1.2 ms, 31 ms in all", source: ... (n)
  KIT="$(grep -m1 '\[shiftwall\] kit: ' "$LOG" | sed -e 's/.*\[shiftwall\] kit: //' -e 's/", source:.*//')"
  printf '%-7s kit              %s\n' "$preset" "${KIT:-no kit line (the people did not load: the KitError is in the log)}"
  # ... CONSOLE(n)] "BENCH-STEP maze-run filming=false talking=false t=12.34", source: ... (n): each scene's timed start and end,
  # so a `t` that stands still (a story scene or a talk holding the run) shows
  grep 'BENCH-STEP ' "$LOG" | sed -e 's/.*BENCH-STEP /BENCH-STEP /' -e 's/", source:.*//' | sed "s/^/$preset /"
done
